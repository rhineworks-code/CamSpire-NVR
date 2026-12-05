"""PTZ-Steuerung einer Kamera: manuell (Live-Ansicht) und automatisches Verfolgen erkannter Objekte."""
from __future__ import annotations

import logging
import threading
import time
from urllib.parse import unquote, urlparse

from .onvif import Onvif, OnvifError

log = logging.getLogger("camspire.ptz")

# ---- Verfolgen
GRAY_W = 256          # Breite der Graubilder für Kamerabewegung und Bewegungsmessung
START = 0.09          # Abweichung von der Mitte (Anteil der Bildbreite), ab der nachgeführt wird
HOLD = 0.035          # … bis die Abweichung wieder darunter liegt
LOST = 2.5            # s ohne Bestätigung (KI oder Bewegung) -> Ziel verloren
T_CORR = 0.9          # s – in dieser Zeit soll eine Abweichung ausgeglichen sein
G0 = 0.6              # Startwert: Bildanteil pro Sekunde bei Geschwindigkeit 1 (wird gelernt)
WEAK = 0.25           # Mindest-Sicherheit, um ein schon verfolgtes Ziel weiter zu bestätigen
CMD_GAP = 0.4         # s Mindestabstand zwischen Fahrbefehlen (günstige Kameras sperren sonst die Anmeldung)
CMD_TIMEOUT = 1.5     # s – die Kamera stoppt nach dieser Zeit selbst, falls ein Stopp verloren geht
MAX_RUN = 8.0         # s ununterbrochen in dieselbe Richtung -> Notstopp (Ziel wird nicht erreicht)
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
        self._last_target = 0.0
        self._at_home = True
        self.tracking = False
        self.autotrack = cam.ptz.autotrack
        self._presets: list[dict] | None = None
        self._flip_pan = self._flip_tilt = False    # beim Verfolgen automatisch erkannte Umkehr
        self._pause_until = 0.0
        # Verfolgen
        self._tlock = threading.Lock()
        self._prev = None                       # (grau uint8, grau float, ts)
        self._wins: dict = {}
        self._tgt: dict | None = None           # verfolgtes Ziel (normiert, Bildkoordinaten)
        self._cand: list = []                   # Bewegungs-Kandidat zum Erfassen ohne KI (Spur der letzten Bilder)
        self._G = [G0, G0]                      # gelernt: Bildanteil/s pro Geschwindigkeit (Schwenken, Neigen)
        self._tau = max(0.2, min(3.0, cam.ptz.settle * 0.6))   # gelernt: Zeit vom Befehl bis zur sichtbaren Bewegung
        self._wrong = [0, 0]
        self._hist: list = [(0.0, 0.0, 0.0)]    # (t, c_x, c_y) – gesendete Geschwindigkeiten (stückweise konstant)
        self._cmd = (0.0, 0.0)
        self._cmd_ts = 0.0
        self._mov = [False, False]
        self._start: list = [None, None]        # Start einer Bewegung zum Messen der Verzögerung
        self._quiet_until = 0.0                 # nach Preset-Fahrten: Bilder kurz ignorieren
        self.source: str | None = None
        self._run_since: list = [None, None]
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
                "notice": self.notice, "auto_inverted": {"pan": self._flip_pan, "tilt": self._flip_tilt},
                "source": self.source, "learned": {"speed_pan": round(self._G[0], 2), "speed_tilt": round(self._G[1], 2),
                                                   "delay": round(self._tau, 2)}}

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
        self._do(lambda c: c.move(mp, mt, zoom, REFRESH))   # stoppt selbst, falls „Loslassen“ verloren geht
        self._at_home = False

    def stop(self) -> None:
        self._manual_vel = None
        self._manual_until = time.time() + MANUAL_HOLD
        self._do(lambda c: c.stop())

    def presets(self, refresh: bool = False) -> list[dict]:
        if self._presets is None or refresh:
            self._presets = self._do(lambda c: c.presets())
        return self._presets

    def goto(self, token: str) -> None:
        self._manual_until = time.time() + MANUAL_HOLD
        self._do(lambda c: c.goto(token, None))
        self._at_home = token == self.cfg.home_preset
        self._quiet_until = time.time() + 3

    def set_preset(self, name: str) -> str:
        tok = self._do(lambda c: c.set_preset(name))
        self._presets = None
        return tok

    def remove_preset(self, token: str) -> None:
        self._do(lambda c: c.remove_preset(token))
        self._presets = None

    # ------------------------------------------------------------------ Verfolgen
    # Ziel: das sich bewegende Objekt ständig in der Bildmitte halten.
    #  * feed() läuft für JEDES verarbeitete Kamerabild: misst per Phasenkorrelation, wie weit sich das Bild durch die
    #    Kamera verschoben hat, sucht Bewegung mit herausgerechneter Kamerabewegung (klappt auch nachts im IR-Bild)
    #    und führt das Ziel nach – bevorzugt über die KI-Erkennung, sonst über die Bewegung an der erwarteten Stelle.
    #  * _loop() regelt 10× pro Sekunde die Geschwindigkeit (stufenlos, kein Ruckeln): Abweichung + Tempo des Objekts,
    #    abzüglich der Bewegung, die wegen der Bildverzögerung noch nicht im Bild zu sehen ist (Vorausberechnung).
    #  * Aus der gemessenen Kamerabewegung lernt CamSpire laufend, wie schnell die Kamera schwenkt, wie groß die
    #    Verzögerung ist und ob eine Achse falsch herum reagiert.
    def track(self, box, W: int, H: int, ts: float, frame=None) -> None:
        """Kompatibilität: einzelne Ziel-Box (ältere Aufrufer)."""
        if frame is not None:
            self.feed(frame, ts, [("person", (box[0] / W, box[1] / H, box[2] / W, box[3] / H), 1.0, True)])

    def _win(self, shape):
        import cv2
        w = self._wins.get(shape)
        if w is None:
            w = self._wins[shape] = cv2.createHanningWindow((shape[1], shape[0]), cv2.CV_32F)
        return w

    def _cmd_at(self, t: float) -> tuple[float, float]:
        c = (0.0, 0.0)
        for ht, cx, cy in self._hist:
            if ht > t:
                break
            c = (cx, cy)
        return c

    def _integral(self, t0: float, t1: float) -> tuple[float, float]:
        """∫ Geschwindigkeit dt im Zeitraum [t0, t1] – je Achse."""
        if t1 <= t0:
            return 0.0, 0.0
        ix = iy = 0.0
        h = self._hist
        for i, (ht, cx, cy) in enumerate(h):
            nt = h[i + 1][0] if i + 1 < len(h) else t1
            a, b = max(t0, ht), min(t1, nt)
            if b > a:
                ix += cx * (b - a)
                iy += cy * (b - a)
        return ix, iy

    def _steady(self, t0: float, t1: float) -> bool:
        """Lief im Zeitraum dieselbe Geschwindigkeit (für saubere Messung)?"""
        vals = [self._cmd_at(t0)] + [(cx, cy) for ht, cx, cy in self._hist if t0 < ht < t1]
        return all(abs(v[0] - vals[0][0]) < 0.05 and abs(v[1] - vals[0][1]) < 0.05 for v in vals)

    def feed(self, frame, ts: float, dets: list | None = None) -> None:
        """Für jedes verarbeitete Kamerabild. dets: [(label, (x1,y1,x2,y2) normiert, score, stark)] oder None, wenn in
        diesem Bild keine KI-Erkennung lief. „stark“ = erfüllt die normalen Erkennungs-Filter."""
        if not self.autotrack:
            return
        import cv2
        import numpy as np
        if ts < self._quiet_until:
            self._prev = None
            return
        H0, W0 = frame.shape[:2]
        gh = max(16, round(GRAY_W * H0 / max(1, W0)))
        g = cv2.resize(frame, (GRAY_W, gh), interpolation=cv2.INTER_AREA)
        if g.ndim == 3:
            g = cv2.cvtColor(g, cv2.COLOR_BGR2GRAY)
        g = cv2.GaussianBlur(g, (5, 5), 0)
        gf = np.float32(g)
        with self._tlock:
            prev, self._prev = self._prev, (g, gf, ts)
            dxn = dyn = 0.0
            blobs: list = []
            if prev is not None and 0 < ts - prev[2] < 2.0:
                dt = ts - prev[2]
                ok = False
                try:
                    (sx, sy), resp = cv2.phaseCorrelate(prev[1], gf, self._win(gf.shape))
                    ok = resp > 0.06 and abs(sx) < GRAY_W * 0.4 and abs(sy) < gh * 0.4
                except cv2.error:
                    sx = sy = 0.0
                moving = any(abs(v) > 0 for v in self._cmd_at(prev[2] - self._tau)) or \
                    any(abs(v) > 0 for v in self._cmd_at(ts - self._tau))
                if not ok:                       # zu wenig Struktur (Nacht, Nebel): aus dem Bewegungsmodell schätzen
                    ix, iy = self._integral(prev[2] - self._tau, ts - self._tau)
                    sx, sy = -self._G[0] * ix * GRAY_W, -self._G[1] * iy * gh
                elif not moving and abs(sx) < 0.7 and abs(sy) < 0.7:
                    sx = sy = 0.0                # Bildrauschen, Kamera steht
                dxn, dyn = sx / GRAY_W, sy / gh
                if ok:
                    self._learn(prev[2], ts, dxn, dyn, dt)
                if ok or not moving:
                    blobs = self._blobs(prev[0], g, sx, sy)
            self._update(ts, dxn, dyn, dets, blobs)

    def _blobs(self, prev, cur, sx: float, sy: float) -> list:
        """Bewegte Bereiche nach Ausgleich der Kamerabewegung (normiert: x1, y1, x2, y2, Fläche)."""
        import cv2
        import numpy as np
        h, w = cur.shape
        M = np.float32([[1, 0, sx], [0, 1, sy]])
        warped = cv2.warpAffine(prev, M, (w, h), borderMode=cv2.BORDER_REPLICATE)
        diff = cv2.absdiff(cur, warped)
        bx, by = int(abs(sx)) + 3, int(abs(sy)) + 3       # Ränder, die neu ins Bild kommen, nicht werten
        diff[:by, :] = 0
        diff[h - by:, :] = 0
        diff[:, :bx] = 0
        diff[:, w - bx:] = 0
        thr = max(12.0, float(np.median(diff)) * 3 + 6)  # passt sich dem Rauschen an (IR-Bild nachts)
        m = (diff > thr).astype(np.uint8) * 255
        m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
        m = cv2.dilate(m, None, iterations=3)
        if np.count_nonzero(m) > m.size * 0.35:          # ganzes Bild ändert sich (Lichtwechsel, Tag/Nacht)
            return []
        out = []
        cs, _ = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        for c in cs:
            a = cv2.contourArea(c) / m.size
            if a < 0.0015:
                continue
            x, y, cw, ch = cv2.boundingRect(c)
            out.append((x / w, y / h, (x + cw) / w, (y + ch) / h, a))
        return out

    def _learn(self, t0: float, t1: float, dxn: float, dyn: float, dt: float) -> None:
        """Gemessene Kamerabewegung mit den gesendeten Befehlen vergleichen: Tempo, Verzögerung, Richtung lernen."""
        a0, a1 = t0 - self._tau, t1 - self._tau
        ix, iy = self._integral(a0, a1)
        steady = self._steady(a0 - 0.2, a1)
        for axis, shift, integ in ((0, dxn, ix), (1, dyn, iy)):
            rate = -shift / dt                              # Bildanteil/s in Befehlsrichtung
            c = integ / dt
            st = self._start[axis]
            if st is not None:                               # Verzögerung: Befehl -> erste sichtbare Bewegung
                if abs(rate) > 0.25 * self._G[axis] * abs(st[1]) and abs(rate) > 0.02:
                    self._tau = max(0.1, min(3.0, self._tau * 0.7 + (t1 - st[0]) * 0.3))
                    self._start[axis] = None
                elif t1 - st[0] > 4:
                    self._start[axis] = None
            if not steady or abs(c) < 0.08 or abs(rate) < 0.01:
                continue
            g = rate / c
            if g < -0.05:
                self._wrong[axis] += 1
                if self._wrong[axis] >= 4:
                    name = "Schwenken" if axis == 0 else "Neigen"
                    self._wrong[axis] = 0
                    self._safety(f"{name}: Kamera fuhr scheinbar falsch herum – Verfolgen pausiert. "
                                 "Bitte im Kamera-Editor „Richtung prüfen“ ausführen und speichern.", 120)
                continue
            self._wrong[axis] = 0
            self._G[axis] = max(0.05, min(3.0, self._G[axis] * 0.75 + g * 0.25))

    def _update(self, ts: float, dxn: float, dyn: float, dets: list | None, blobs: list) -> None:
        want = set(self.cfg.track_objects or ["person"])
        cands = [d for d in (dets or []) if d[0] in want]
        center = lambda b: ((b[0] + b[2]) / 2, (b[1] + b[3]) / 2)
        t = self._tgt
        if t is None:
            # Erfassen: erkanntes Objekt, das sich bewegt (oder bei „Bewegung verfolgen“ eine stetige Bewegung)
            best = None
            weak = []
            for lbl, b, sc, strong in cands:
                if not any(bl[0] < b[2] and bl[2] > b[0] and bl[1] < b[3] and bl[3] > b[1] for bl in blobs):
                    continue
                if not strong:
                    weak.append((lbl, b))
                    continue
                area = (b[2] - b[0]) * (b[3] - b[1])
                if best is None or area > best[0]:
                    best = (area, lbl, b, "KI")
            # nachts sind die Treffer oft schwach: zweimal kurz hintereinander an derselben Stelle + Bewegung genügt
            self._weak = [w for w in getattr(self, "_weak", []) if ts - w[0] < 2.0]
            for lbl, b in weak:
                c = center(b)
                if best is None and any(w[1] == lbl and abs(w[2] - c[0] + dxn) < 0.1 and abs(w[3] - c[1] + dyn) < 0.1 for w in self._weak):
                    best = ((b[2] - b[0]) * (b[3] - b[1]), lbl, b, "KI")
                self._weak.append((ts, lbl, c[0], c[1]))
            if best is None and self.cfg.track_motion and blobs:
                bl = max(blobs, key=lambda x: x[4])
                c = center(bl)
                self._cand = [x for x in self._cand if ts - x[0] < 1.5 and abs(x[1] - c[0] + dxn) < 0.12 and abs(x[2] - c[1] + dyn) < 0.12]
                self._cand.append((ts, c[0], c[1]))
                if len(self._cand) >= 3 and bl[4] >= 0.003:
                    best = (bl[4], "motion", bl[:4], "Bewegung")
            elif not blobs:
                self._cand = []
            if best:
                _, lbl, b, src = best
                cx, cy = center(b)
                self._tgt = {"cx": cx, "cy": cy, "w": b[2] - b[0], "h": b[3] - b[1], "label": lbl, "vx": 0.0, "vy": 0.0,
                             "ts": ts, "seen": ts, "src": src}
                self._cand = []
                log.info("[%s] PTZ verfolgt %s (%s)", self.cam_id, lbl, src)
            return
        dt = max(1e-3, ts - t["ts"])
        # Vorhersage: Bildverschiebung durch die Kamera + Eigenbewegung des Objekts
        bx, by = t["cx"] + dxn, t["cy"] + dyn
        px, py = bx + t["vx"] * dt, by + t["vy"] * dt
        gate = 0.12 + 0.6 * max(t["w"], t["h"])
        match = None
        for lbl, b, sc, strong in cands:                    # 1. KI-Erkennung desselben Objekttyps
            if lbl != t["label"] and t["label"] != "motion":
                continue
            if sc < WEAK:
                continue
            c = center(b)
            d = ((c[0] - px) ** 2 + (c[1] - py) ** 2) ** 0.5
            if d < gate and (match is None or d < match[0]):
                match = (d, c, b, "KI", lbl)
        if match is None:                                   # 2. Bewegung an der erwarteten Stelle
            tarea = max(0.004, t["w"] * t["h"])
            for bl in blobs:
                if bl[4] > tarea * 5 + 0.02 or bl[4] < tarea * 0.15:     # viel zu groß (Licht) oder Rauschfleck
                    continue
                c = center(bl)
                d = ((c[0] - px) ** 2 + (c[1] - py) ** 2) ** 0.5
                if d < gate and (match is None or d < match[0]):
                    match = (d, c, bl[:4], "Bewegung", t["label"])
        if match:
            _, c, b, src, lbl = match
            k = 0.85 if src == "KI" else 0.55
            nx, ny = px + (c[0] - px) * k, py + (c[1] - py) * k
            vx, vy = (nx - bx) / dt, (ny - by) / dt
            kv = 0.4 if src == "KI" else 0.25               # Bewegungsflecken sind unruhiger -> stärker glätten
            t["vx"] = max(-0.6, min(0.6, t["vx"] * (1 - kv) + vx * kv))
            t["vy"] = max(-0.4, min(0.4, t["vy"] * (1 - kv) + vy * kv))
            t["cx"], t["cy"] = nx, ny
            if src == "KI":
                t["w"], t["h"] = t["w"] * 0.5 + (b[2] - b[0]) * 0.5, t["h"] * 0.5 + (b[3] - b[1]) * 0.5
                if t["label"] == "motion":
                    t["label"] = lbl
            t["seen"], t["src"] = ts, src
        else:
            t["cx"], t["cy"] = px, py
            t["vx"] *= 0.7
            t["vy"] *= 0.7
        t["cx"] = max(-0.2, min(1.2, t["cx"]))
        t["cy"] = max(-0.2, min(1.2, t["cy"]))
        t["ts"] = ts
        if ts - t["seen"] > LOST:
            log.info("[%s] PTZ: Ziel verloren", self.cam_id)
            self._tgt = None

    def _axis(self, a: int, e: float, vobj: float) -> float:
        """Geschwindigkeit einer Achse (positiv = verringert die Abweichung)."""
        m = self._mov[a]
        start = START * (1.4 if a == 1 else 1.0)
        if not m and abs(e) > start:
            m = True
        elif m and abs(e) < HOLD:
            m = False
        self._mov[a] = m
        if not m:
            return 0.0
        G = self._G[a]
        tc = max(T_CORR, 1.6 * self._tau)               # je größer die Verzögerung, desto ruhiger nachregeln
        c = e / (G * tc) + 0.75 * vobj / G
        vmax = max(0.1, min(1.0, self.cfg.speed))
        c = max(-vmax, min(vmax, c))
        if c * e > 0 and abs(c) < 0.06:
            c = 0.06 if c > 0 else -0.06                  # manche Kameras bewegen sich darunter gar nicht
        return round(c / 0.02) * 0.02

    def _safety(self, msg: str, pause: float) -> None:
        """Sofort anhalten (mehrfach versuchen) und Verfolgen pausieren."""
        self.notice = msg
        self._pause_until = time.time() + pause
        log.warning("[%s] PTZ: %s", self.cam_id, msg)
        self._stop_hard()

    def _stop_hard(self) -> None:
        now = time.time()
        self._cmd, self._cmd_ts, self._mov = (0.0, 0.0), now, [False, False]
        self._hist.append((now, 0.0, 0.0))
        self._run_since = [None, None]
        for i in range(4):
            try:
                self._do(lambda c: c.stop())
                return
            except Exception:
                time.sleep(0.4 * (i + 1))
        log.error("[%s] PTZ: Stopp-Befehl kommt nicht an – Kamera hält über die Zeitbegrenzung an", self.cam_id)

    def _command(self, cx: float, cy: float, now: float) -> None:
        last = self._cmd
        if (cx, cy) == last and (cx, cy) == (0.0, 0.0):
            return
        # Laufzeit-Wächter: zu lange ununterbrochen in dieselbe Richtung -> Notstopp
        for axis, v in enumerate((cx, cy)):
            rs = self._run_since[axis]
            if v == 0.0 or rs is None or (rs[1] > 0) != (v > 0):
                self._run_since[axis] = (now, v) if v else None
            elif now - rs[0] > MAX_RUN:
                return self._safety("Kamera fuhr zu lange in dieselbe Richtung, ohne das Ziel zu erreichen – "
                                    "Verfolgen 30 s pausiert. Ggf. „Richtung prüfen“ ausführen.", 30)
        if (cx, cy) == (0.0, 0.0):
            self._do(lambda c: c.stop())
        elif now - self._cmd_ts < CMD_GAP:
            return                                          # drosseln: höchstens ~2,5 Befehle pro Sekunde
        elif (abs(cx - last[0]) > 0.08 or abs(cy - last[1]) > 0.08 or (cx > 0) != (last[0] > 0) or (cy > 0) != (last[1] > 0)
              or now - self._cmd_ts > CMD_TIMEOUT * 0.6):
            mp, mt = self._map(cx, -cy)                     # Neigen: positiv nach oben
            self._do(lambda c: c.move(mp, mt, 0.0, CMD_TIMEOUT))
        else:
            return
        ix, iy = self._integral(now - self._tau - 1.0, now)
        for axis, (o, n) in enumerate(zip(last, (cx, cy))):
            if o == 0.0 and n != 0.0 and (ix, iy)[axis] == 0.0:    # Kamera stand sichtbar still -> Verzögerung messbar
                self._start[axis] = (now, n)
        self._cmd, self._cmd_ts = (cx, cy), now
        self._hist.append((now, cx, cy))
        self._hist = [h for h in self._hist if now - h[0] < 15] or [(now, cx, cy)]
        self._at_home = False

    def _halt(self, now: float) -> None:
        self._mov = [False, False]
        if self._cmd != (0.0, 0.0):
            self._command(0.0, 0.0, now)

    def _loop(self) -> None:
        while self._running:
            time.sleep(0.1)
            now = time.time()
            try:
                # manuelle Bewegung ohne Auffrischung stoppen
                if self._manual_vel and now - self._manual_ts > REFRESH:
                    self._manual_vel = None
                    self._do(lambda c: c.stop())
                if not self.autotrack or now < self._manual_until or now < self._pause_until:
                    self.tracking = False
                    if self._cmd != (0.0, 0.0):
                        if now < self._manual_until:        # Hand übernimmt: deren Befehle gelten, kein Stopp dazwischen
                            self._cmd = (0.0, 0.0)
                            self._hist.append((now, 0.0, 0.0))
                        else:
                            self._stop_hard()               # Verfolgen aus/pausiert: wirklich anhalten
                    with self._tlock:
                        self._tgt = None
                    continue
                with self._tlock:
                    t = dict(self._tgt) if self._tgt else None
                if t:
                    self.tracking, self.source = True, t["src"]
                    self._last_target = now
                    # Das Bild zeigt den Stand von vor der Verzögerung, ein neuer Befehl wirkt erst danach:
                    # Objekt um diese Zeit weiterrechnen
                    age = now - t["ts"] + self._tau
                    aim_y = t["cy"] - (0.15 * t["h"] if t["label"] == "person" else 0.0)   # Oberkörper statt Mitte
                    ex = t["cx"] + t["vx"] * age - 0.5
                    ey = aim_y + t["vy"] * age - 0.5
                    # Bewegung seit dem Bild, die wegen der Verzögerung noch nicht zu sehen ist
                    ix, iy = self._integral(t["ts"] - self._tau, now)
                    ex -= self._G[0] * ix
                    ey -= self._G[1] * iy
                    self._command(self._axis(0, ex, t["vx"]), self._axis(1, ey, t["vy"]), now)
                    continue
                self.tracking, self.source = False, None
                self._halt(now)
                home = self.cfg.home_preset
                if home and not self._at_home and now - self._last_target > max(5, self.cfg.return_after):
                    self._do(lambda c: c.goto(home, None))
                    self._at_home = True
                    self._quiet_until = time.time() + 4
                    log.info("[%s] PTZ zurück zur Ausgangsposition", self.cam_id)
            except OnvifError as e:
                if self._cmd != (0.0, 0.0) or self.tracking:
                    self._safety(f"Kamera lehnt Befehle ab ({e}) – Verfolgen 60 s pausiert", 60)
                time.sleep(2)
            except Exception:
                log.exception("[%s] PTZ", self.cam_id)
                self._stop_hard()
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
            self._do(lambda c: c.move(vel[0], vel[1], 0.0, 2.0))      # bewusst OHNE Umkehr: echte Kamerarichtung messen
            time.sleep(0.5)
            self._do(lambda c: c.stop())
            b = shot()
            (dx, dy), resp = cv2.phaseCorrelate(a, b, win)
            self._do(lambda c: c.move(-vel[0], -vel[1], 0.0, 2.0))    # zurück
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
