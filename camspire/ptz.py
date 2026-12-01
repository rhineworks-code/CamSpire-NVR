"""PTZ-Steuerung einer Kamera: manuell (Live-Ansicht) und automatisches Verfolgen erkannter Objekte."""
from __future__ import annotations

import logging
import threading
import time
from urllib.parse import unquote, urlparse

from .onvif import Onvif, OnvifError

log = logging.getLogger("camspire.ptz")

DEAD = 0.12           # Totzone um die Bildmitte (Anteil der Bildbreite/-höhe)
MAX_STEPS = 12        # so viele Schritte ohne Erfolg -> Verfolgen kurz pausieren
THUMB = (192, 108)    # Größe der Graubilder für die Messung der Kamerabewegung
_win_cache: list = []


def _WIN():
    if not _win_cache:
        import cv2
        _win_cache.append(cv2.createHanningWindow(THUMB, cv2.CV_32F))
    return _win_cache[0]


def _thumb(frame):
    import cv2
    import numpy as np
    g = cv2.resize(frame, THUMB, interpolation=cv2.INTER_AREA)
    if g.ndim == 3:
        g = cv2.cvtColor(g, cv2.COLOR_BGR2GRAY)
    return np.float32(g)
MANUAL_HOLD = 15.0    # nach manueller Bedienung pausiert das Verfolgen so lange
REFRESH = 3.0         # manuelle Bewegung ohne Auffrischung -> Stopp (falls „Loslassen“ verloren geht)


def credentials(cam) -> tuple[str, int, str, str]:
    """Host/Port/Benutzer/Passwort: aus der PTZ-Konfiguration, sonst aus der Stream-URL."""
    p = cam.ptz
    u = urlparse(cam.main or "")
    host = p.host.strip() or (u.hostname or "")
    user = p.username or unquote(u.username or "")
    pw = p.password or unquote(u.password or "")
    return host, int(p.port or 80), user, pw


class PtzController:
    def __init__(self, cam) -> None:
        self.cam_id = cam.id
        self.cfg = cam.ptz
        self.host, self.port, self.user, self.pw = credentials(cam)
        self.client: Onvif | None = None
        self.error: str | None = None
        self.lock = threading.RLock()
        self._retry_at = 0.0
        self._running = True
        self._manual_until = 0.0
        self._manual_vel: tuple | None = None
        self._manual_ts = 0.0
        self._target: tuple | None = None       # (pan, tilt, ts)
        self._sent = (0.0, 0.0, 0.0)
        self._sent_ts = 0.0
        self._last_target = 0.0
        self._at_home = True
        self.tracking = False
        self.autotrack = cam.ptz.autotrack
        self._presets: list[dict] | None = None
        self._flip_pan = self._flip_tilt = False    # beim Verfolgen automatisch erkannte Umkehr
        self._gain: list[float | None] = [None, None]
        self._wrong = [0, 0]
        self._settle_until = 0.0
        self._pause_until = 0.0
        self._last_step: tuple | None = None
        self._steps_out = 0
        self._thumb = None
        self.notice: str | None = None
        threading.Thread(target=self._loop, name=f"ptz-{cam.id}", daemon=True).start()

    # ------------------------------------------------------------------ Verbindung
    def _client(self) -> Onvif:
        with self.lock:
            if self.client and self.client.profile:
                return self.client
            if time.time() < self._retry_at:
                raise OnvifError(self.error or "nicht verbunden")
            if not self.host:
                raise OnvifError("Keine Kamera-Adresse – im Kamera-Editor unter PTZ eintragen")
            c = Onvif(self.host, self.port, self.user, self.pw)
            try:
                c.connect()
            except OnvifError as e:
                self.error = str(e)
                self._retry_at = time.time() + 20
                raise
            self.client, self.error = c, None
            log.info("[%s] PTZ verbunden (%s:%d, Profil %s)", self.cam_id, self.host, self.port, c.profile)
            return c

    def _do(self, fn, *args):
        with self.lock:
            try:
                return fn(self._client(), *args)
            except OnvifError as e:
                self.error = str(e)
                if self.client and "erreichbar" in str(e):
                    self.client = None
                raise

    def stop_all(self) -> None:
        self._running = False

    def status(self) -> dict:
        return {"enabled": True, "connected": bool(self.client and self.client.profile), "error": self.error,
                "autotrack": self.autotrack, "tracking": self.tracking, "home_preset": self.cfg.home_preset,
                "notice": self.notice, "auto_inverted": {"pan": self._flip_pan, "tilt": self._flip_tilt}}

    # ------------------------------------------------------------------ Richtung
    def _map(self, pan: float, tilt: float) -> tuple[float, float]:
        """Richtungs-Umkehr (Einstellung bzw. beim Verfolgen automatisch erkannt) anwenden."""
        ip = self.cfg.invert_pan != self._flip_pan
        it = self.cfg.invert_tilt != self._flip_tilt
        return (-pan if ip else pan), (-tilt if it else tilt)

    # ------------------------------------------------------------------ manuell
    def move(self, pan: float, tilt: float, zoom: float) -> None:
        self._manual_until = time.time() + MANUAL_HOLD
        self._manual_ts = time.time()
        self._manual_vel = (pan, tilt, zoom)
        mp, mt = self._map(pan, tilt)
        self._do(lambda c: c.move(mp, mt, zoom))
        self._sent, self._sent_ts = (pan, tilt, zoom), time.time()
        self._at_home = False

    def stop(self) -> None:
        self._manual_vel = None
        self._manual_until = time.time() + MANUAL_HOLD
        self._do(lambda c: c.stop())
        self._sent, self._sent_ts = (0.0, 0.0, 0.0), time.time()

    def presets(self, refresh: bool = False) -> list[dict]:
        if self._presets is None or refresh:
            self._presets = self._do(lambda c: c.presets())
        return self._presets

    def goto(self, token: str) -> None:
        self._manual_until = time.time() + MANUAL_HOLD
        self._do(lambda c: c.goto(token, None))
        self._at_home = token == self.cfg.home_preset

    def set_preset(self, name: str) -> str:
        tok = self._do(lambda c: c.set_preset(name))
        self._presets = None
        return tok

    def remove_preset(self, token: str) -> None:
        self._do(lambda c: c.remove_preset(token))
        self._presets = None

    # ------------------------------------------------------------------ Verfolgen
    # Schritt-Verfahren statt Dauerdrehen: Abweichung messen -> kurzer, abgemessener Schwenk-Impuls -> Stopp ->
    # warten, bis ein Bild NACH der Bewegung da ist -> erneut messen. Die Kamera kann so nicht „durchdrehen“,
    # auch nicht bei Bildverzögerung. Aus der Wirkung jedes Schritts lernt CamSpire, wie weit die Kamera pro
    # Sekunde schwenkt – und merkt, wenn sie in die falsche Richtung reagiert (dann wird automatisch umgekehrt).
    def track(self, box, W: int, H: int, ts: float, frame=None) -> None:
        """Aus der Kamera-Pipeline: Ziel-Box für das automatische Verfolgen (ts = Zeit des Bildes).
        frame (optional): Kamerabild – daraus misst CamSpire am Hintergrund, wie sich die Kamera wirklich bewegt."""
        if not self.autotrack or box is None:
            return
        x1, y1, x2, y2 = box
        ex = (x1 + x2) / 2 / W - 0.5
        ey = (y1 + (y2 - y1) * 0.35) / H - 0.5      # Oberkörper statt Füße
        if frame is not None and (self._thumb is None or ts - self._thumb[1] > 0.3):
            self._thumb = (_thumb(frame), ts)
        self._target = (ex, ey, ts)
        self._last_target = ts

    def _pulse(self, vx: float, vy: float, dx: float, dy: float) -> None:
        """Beide Achsen gleichzeitig anfahren, jede nach ihrer Dauer stoppen."""
        mp, mt = self._map(vx if dx > 0 else 0.0, vy if dy > 0 else 0.0)
        self._do(lambda c: c.move(mp, mt, 0.0))
        t0 = time.time()
        first, second = sorted([(dx, "x"), (dy, "y")])
        if first[0] > 0 and second[0] > first[0]:
            time.sleep(first[0])
            keep_x, keep_y = (vx, 0.0) if first[1] == "y" else (0.0, vy)
            mp, mt = self._map(keep_x, keep_y)
            self._do(lambda c: c.move(mp, mt, 0.0))
        time.sleep(max(0.0, max(dx, dy) - (time.time() - t0)))
        self._do(lambda c: c.stop())

    def _learn(self, axis: int, e_before: float, e_after: float, push: float) -> None:
        """push = Geschwindigkeit × Dauer (mit Vorzeichen). Erwartet: Fehler sinkt in Schubrichtung."""
        moved = e_before - e_after                  # wie weit das Ziel Richtung Mitte gewandert ist
        if abs(push) < 1e-3 or abs(moved) < 0.02:
            return
        gain = moved / push                         # Bildanteil pro (Geschwindigkeit·Sekunde); negativ = falsche Richtung
        name = "Schwenken" if axis == 0 else "Neigen"
        if gain < 0:
            # deutlich falsch herum -> sofort umkehren, sonst nach zwei Bestätigungen
            self._wrong[axis] += 2 if moved < -0.04 else 1
            if self._wrong[axis] >= 2:
                if axis == 0:
                    self._flip_pan = not self._flip_pan
                else:
                    self._flip_tilt = not self._flip_tilt
                self._wrong[axis] = 0
                self.notice = (f"{name}: Kamera reagierte falsch herum – Richtung automatisch umgekehrt. "
                               "Bitte im Kamera-Editor „Richtung prüfen“ ausführen und speichern.")
                log.warning("[%s] PTZ %s falsch herum – Richtung umgekehrt", self.cam_id, name)
            return
        self._wrong[axis] = 0
        g = min(3.0, max(0.05, gain))
        self._gain[axis] = g if self._gain[axis] is None else self._gain[axis] * 0.6 + g * 0.4

    def _learn_shift(self, before, after, px: float, py: float) -> bool:
        """Kamerabewegung am Hintergrund messen (Phasenkorrelation). True = Messung verwertbar."""
        import cv2
        (sx, sy), resp = cv2.phaseCorrelate(before, after, _WIN())
        if resp < 0.05:
            return False
        fx, fy = sx / THUMB[0], sy / THUMB[1]
        cam_x, cam_y = -fx, fy                      # Kamera nach rechts -> Inhalt nach links; nach oben -> Inhalt nach unten
        for axis, mv, push in ((0, cam_x, px), (1, cam_y, py)):
            if abs(push) < 1e-3:
                continue
            if abs(mv) < 0.01:
                continue                              # nichts bewegt (Anschlag erreicht oder zu kleiner Schritt)
            self._learn(axis, mv, 0.0, push)          # „moved“ = gemessene Kamerabewegung
        return True

    def _step(self, now: float) -> None:
        ex, ey, ts = self._target
        ty = -ey                                    # Neigen: positiv = Ziel liegt über der Mitte = nach oben fahren
        # Lernen aus dem letzten Schritt: erstes Bild nach dem Beruhigen
        if self._last_step and ts >= self._settle_until:
            e0x, e0y, px, py, before = self._last_step
            after = self._thumb[0] if self._thumb and self._thumb[1] >= self._settle_until else None
            if before is None or after is None or not self._learn_shift(before, after, px, py):
                self._learn(0, e0x, ex, px)          # Rückfall: an der Zielposition messen
                self._learn(1, e0y, ty, py)
            self._last_step = None
        need_x, need_y = abs(ex) > DEAD, abs(ty) > DEAD * 1.4
        if not (need_x or need_y):
            self._steps_out = 0
            return
        # Sicherheitsbremse: viele Schritte, ohne dass das Ziel in die Mitte kommt -> aufhören
        self._steps_out += 1
        if self._steps_out > MAX_STEPS:
            self.notice = "Verfolgen pausiert: Ziel kam nach vielen Schritten nicht in die Bildmitte."
            log.warning("[%s] PTZ: Ziel erreicht die Mitte nicht – pausiere", self.cam_id)
            self._pause_until = now + 30
            self._steps_out = 0
            return
        s = max(0.1, min(1.0, self.cfg.speed))

        def plan(e: float, axis: int, need: bool) -> tuple[float, float]:
            if not need:
                return 0.0, 0.0
            target = (abs(e) - DEAD * 0.5) * 0.7         # 70 % des Weges – lieber zweimal kurz als einmal zu weit
            g = self._gain[axis]
            dur = target / (g * s) if g else 0.15         # noch unbekannt: kleiner Probeschritt
            return (s if e > 0 else -s), max(0.08, min(0.8, dur))

        vx, dx = plan(ex, 0, need_x)
        vy, dy = plan(ty, 1, need_y)
        self._pulse(vx, vy, dx, dy)
        self._at_home = False
        self._settle_until = time.time() + max(0.5, self.cfg.settle)
        before = self._thumb[0] if self._thumb and self._thumb[1] >= ts - 0.5 else None
        self._last_step = (ex, ty, vx * dx, vy * dy, before)

    def _loop(self) -> None:
        while self._running:
            time.sleep(0.15)
            now = time.time()
            try:
                # manuelle Bewegung ohne Auffrischung stoppen
                if self._manual_vel and now - self._manual_ts > REFRESH:
                    self._manual_vel = None
                    self._do(lambda c: c.stop())
                    self._sent = (0.0, 0.0, 0.0)
                if not self.autotrack or now < self._manual_until or now < self._pause_until:
                    self.tracking = False
                    continue
                t = self._target
                fresh = t is not None and now - t[2] < 1.5 and t[2] >= self._settle_until
                if fresh:
                    self.tracking = True
                    self._step(now)
                elif t is not None and now - t[2] < 3.0:
                    continue                          # warten auf ein Bild nach der Bewegung
                else:
                    self.tracking = False
                    self._steps_out = 0
                    home = self.cfg.home_preset
                    if home and not self._at_home and now - self._last_target > max(5, self.cfg.return_after):
                        self._do(lambda c: c.goto(home, None))
                        self._at_home = True
                        self._settle_until = time.time() + 3
                        log.info("[%s] PTZ zurück zur Ausgangsposition", self.cam_id)
            except OnvifError:
                time.sleep(2)
            except Exception:
                log.exception("[%s] PTZ", self.cam_id)
                time.sleep(2)

    # ------------------------------------------------------------------ Richtung prüfen (Bildvergleich)
    def calibrate(self, grab) -> dict:
        """Kurz nach rechts und nach oben schwenken, am Bildversatz erkennen, in welche Richtung die Kamera
        wirklich fährt, und zurückfahren. grab() liefert das aktuelle Kamerabild (BGR) oder None."""
        import cv2
        import numpy as np

        def gray(f):
            g = cv2.cvtColor(cv2.resize(f, (480, 270), interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY)
            return np.float32(g)

        def shot():
            time.sleep(max(1.2, self.cfg.settle + 0.5))
            f = grab()
            if f is None:
                raise OnvifError("Kein Kamerabild")
            return gray(f)

        self._manual_until = time.time() + 60
        win = cv2.createHanningWindow((480, 270), cv2.CV_32F)
        out: dict = {}
        for axis, vel in (("pan", (0.5, 0.0)), ("tilt", (0.0, 0.5))):
            a = shot()
            self._do(lambda c: c.move(vel[0], vel[1], 0.0))      # bewusst OHNE Umkehr: echte Kamerarichtung messen
            time.sleep(0.5)
            self._do(lambda c: c.stop())
            b = shot()
            (dx, dy), resp = cv2.phaseCorrelate(a, b, win)
            self._do(lambda c: c.move(-vel[0], -vel[1], 0.0))    # zurück
            time.sleep(0.5)
            self._do(lambda c: c.stop())
            shift = dx if axis == "pan" else dy
            ok = abs(shift) >= 4 and resp > 0.03
            # Kamera schwenkt nach rechts -> Bildinhalt wandert nach links (dx < 0); nach oben -> Inhalt nach unten (dy > 0)
            invert = (shift > 0) if axis == "pan" else (shift < 0)
            out[axis] = {"moved": ok, "shift_px": round(float(shift), 1), "invert": bool(invert) if ok else None}
        self._manual_until = time.time() + 3
        if out["pan"]["invert"] is not None:
            self._flip_pan = False
        if out["tilt"]["invert"] is not None:
            self._flip_tilt = False
        return out
