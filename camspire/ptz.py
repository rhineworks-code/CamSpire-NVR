"""PTZ-Steuerung einer Kamera: manuell (Live-Ansicht) und automatisches Verfolgen erkannter Objekte."""
from __future__ import annotations

import logging
import threading
import time
from urllib.parse import unquote, urlparse

from .onvif import Onvif, OnvifError

log = logging.getLogger("camspire.ptz")

DEAD = 0.10           # Totzone um die Bildmitte (Anteil der Bildbreite/-höhe)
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
                "autotrack": self.autotrack, "tracking": self.tracking, "home_preset": self.cfg.home_preset}

    # ------------------------------------------------------------------ manuell
    def move(self, pan: float, tilt: float, zoom: float) -> None:
        self._manual_until = time.time() + MANUAL_HOLD
        self._manual_ts = time.time()
        self._manual_vel = (pan, tilt, zoom)
        self._do(lambda c: c.move(pan, tilt, zoom))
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
    def track(self, box, W: int, H: int, ts: float) -> None:
        """Aus der Kamera-Pipeline: Ziel-Box (oder None) für das automatische Verfolgen."""
        if not self.autotrack:
            return
        if box is None:
            return
        x1, y1, x2, y2 = box
        ex = (x1 + x2) / 2 / W - 0.5
        ey = (y1 + (y2 - y1) * 0.35) / H - 0.5      # Oberkörper statt Füße
        s = max(0.1, min(1.0, self.cfg.speed))

        def v(e: float) -> float:
            if abs(e) < DEAD:
                return 0.0
            return max(-1.0, min(1.0, (abs(e) - DEAD) * 2.8)) * s * (1 if e > 0 else -1)

        self._target = (v(ex), -v(ey), ts)
        self._last_target = ts

    def _loop(self) -> None:
        while self._running:
            time.sleep(0.2)
            now = time.time()
            try:
                # manuelle Bewegung ohne Auffrischung stoppen
                if self._manual_vel and now - self._manual_ts > REFRESH:
                    self._manual_vel = None
                    self._do(lambda c: c.stop())
                    self._sent = (0.0, 0.0, 0.0)
                if not self.autotrack or now < self._manual_until:
                    self.tracking = False
                    continue
                t = self._target
                if t and now - t[2] < 1.2:
                    pan, tilt, _ = t
                    self.tracking = True
                    self._at_home = False
                    cur = (pan, tilt, 0.0)
                    changed = max(abs(a - b) for a, b in zip(cur, self._sent)) > 0.08
                    if changed or (any(cur) and now - self._sent_ts > 2.0):
                        if any(cur):
                            self._do(lambda c: c.move(pan, tilt, 0.0))
                        else:
                            self._do(lambda c: c.stop())
                        self._sent, self._sent_ts = cur, now
                else:
                    self.tracking = False
                    if any(self._sent):
                        self._do(lambda c: c.stop())
                        self._sent, self._sent_ts = (0.0, 0.0, 0.0), now
                    home = self.cfg.home_preset
                    if home and not self._at_home and now - self._last_target > max(5, self.cfg.return_after):
                        self._do(lambda c: c.goto(home, None))
                        self._at_home = True
                        log.info("[%s] PTZ zurück zur Ausgangsposition", self.cam_id)
            except OnvifError:
                time.sleep(2)
            except Exception:
                log.exception("[%s] PTZ", self.cam_id)
                time.sleep(2)
