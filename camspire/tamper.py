"""Sabotage-Erkennung: merkt, wenn eine Kamera blind ist.

* verdeckt / zugesprüht / dunkel: Bild plötzlich fast einfarbig (vorher strukturiert)
* unscharf: Schärfe fällt weit unter den gelernten Normalwert (Linse beschlagen, beschmiert, Fokus verstellt)
* verdreht: Kanten-Bild passt nicht mehr zur gelernten Szene (Kamera bewegt oder Sicht zugestellt)
* offline: Kamera liefert keine Bilder mehr
* Aufnahme-Lücke: Aufnahme schreibt keine Segmente mehr, obwohl sie laufen sollte

Gearbeitet wird auf kleinen Graustufenbildern, einmal pro Sekunde – kostet praktisch nichts.
"""
from __future__ import annotations

import logging
import threading
import time
from collections import deque

import cv2
import numpy as np

log = logging.getLogger("camspire.tamper")

REASONS = {
    "covered": "verdeckt oder dunkel",
    "blur": "unscharf (Linse verschmutzt/beschlagen?)",
    "moved": "Bild stark verändert (verdreht oder zugestellt?)",
    "offline": "nicht erreichbar",
    "gap": "Aufnahme läuft nicht",
}
LEARN = 120            # s Lernphase nach dem Start
SWITCH_GRACE = 180     # s nach einem Tag/Nacht-Wechsel keine „verdreht“-Meldung


def _features(frame: np.ndarray) -> tuple[float, float, float, np.ndarray]:
    small = cv2.resize(frame, (320, 180), interpolation=cv2.INTER_AREA)
    g = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY) if small.ndim == 3 else small
    mean, std = float(g.mean()), float(g.std())
    sharp = float(cv2.Laplacian(g, cv2.CV_32F).var())
    gx = cv2.Sobel(g, cv2.CV_32F, 1, 0, ksize=3)
    gy = cv2.Sobel(g, cv2.CV_32F, 0, 1, ksize=3)
    mag = cv2.resize(cv2.magnitude(gx, gy), (64, 36), interpolation=cv2.INTER_AREA)
    mag = (mag - mag.mean()) / (mag.std() + 1e-6)
    return mean, std, sharp, mag


def _saturation(frame: np.ndarray) -> float:
    """Mittlere Farbsättigung – im Infrarot-/Nachtmodus liefert die Kamera (fast) Graustufen."""
    if frame.ndim != 3:
        return 0.0
    small = cv2.resize(frame, (80, 45), interpolation=cv2.INTER_AREA)
    return float(cv2.cvtColor(small, cv2.COLOR_BGR2HSV)[:, :, 1].mean())


MODE_STABLE = 20       # s: neuer Modus muss so lange anliegen, bevor umgeschaltet wird (kein Flattern)


class TamperWatch:
    """Pro Kamera; wird vom Kamera-Worker mit Bildern gefüttert."""

    def __init__(self, cid: str, ctx) -> None:
        self.cid, self.ctx = cid, ctx
        self.started = time.time()
        self.last = 0.0
        self.base_std: float | None = None
        self.base_sharp: float | None = None
        # Gelernte Szene getrennt für Tag (Farbe) und Nacht (Infrarot, Graustufen) – beim Umschalten
        # der Kamera sieht das Kantenbild ganz anders aus, ohne dass jemand etwas verdreht hat.
        self.refs: dict[str, np.ndarray] = {}
        self.mode: str | None = None
        self.mode_since = 0.0
        self.mode_cand: tuple[str, float] | None = None
        self.since: dict[str, float] = {}       # Zustand -> seit wann
        self.active: dict[str, float] = {}      # gemeldete Zustände -> seit wann
        self.clear_since: dict[str, float] = {}
        self.corr = 1.0
        self.std = self.sharp = 0.0
        self.hist: deque[float] = deque(maxlen=90)   # Kontrast der letzten 90 s

    @property
    def cfg(self):
        return self.ctx.cfg.tamper

    def enabled(self) -> bool:
        cam = self.ctx.cfg.cameras.get(self.cid)
        return bool(self.cfg.enabled and cam and cam.tamper)

    def feed(self, frame: np.ndarray, ts: float, motion: bool) -> None:
        if ts - self.last < 1.0 or not self.enabled():
            return
        self.last = ts
        mean, std, sharp, mag = _features(frame)
        self.std, self.sharp = std, sharp
        sat = _saturation(frame)
        # Schwellen mit Abstand (Hysterese): Dämmerung/Mischlicht schaltet nicht ständig hin und her
        seen = self.mode or ("night" if sat < 12 else "day")
        if self.mode == "day" and sat < 9:
            seen = "night"
        elif self.mode == "night" and sat > 18:
            seen = "day"
        if self.mode is None:
            self.mode, self.mode_since = seen, ts
        elif seen != self.mode:
            if not self.mode_cand or self.mode_cand[0] != seen:
                self.mode_cand = (seen, ts)
            elif ts - self.mode_cand[1] >= MODE_STABLE:
                log.info("[%s] Kamera wechselt in den %smodus", self.cid, "Nacht" if seen == "night" else "Tag")
                self.since.pop("moved", None)
                self.mode, self.mode_since, self.mode_cand = seen, ts, None
        else:
            self.mode_cand = None
        mode = self.mode
        ref = self.refs.get(mode)
        # Mit allen gelernten Ansichten vergleichen: wirklich verdreht passt zu keiner davon
        corr = max((float((mag * r).mean()) for r in self.refs.values()), default=1.0)
        self.corr = corr
        switching = ts - self.mode_since < SWITCH_GRACE and len(self.refs) > 0 and self.mode_since > self.started
        learning = ts - self.started < LEARN or self.base_std is None
        conds = set()
        before = self.hist[-60] if len(self.hist) >= 60 else None
        self.hist.append(std)
        if not learning:
            # verdeckt: Kontrast PLÖTZLICH weg (innerhalb einer Minute) – langsame Dämmerung zählt nicht
            sudden = before is not None and before > max(22.0, std * 3)
            holding = "covered" in self.since or "covered" in self.active
            if std < 8 and (sudden or holding):
                conds.add("covered")
            elif self.base_sharp and self.base_sharp > 15 and sharp < self.base_sharp * 0.15 and std >= 8:
                conds.add("blur")
            # verdreht: nur bei genug Bildstruktur (nachts ohne Licht ist das Kantenbild nur Rauschen)
            if corr < 0.35 and std >= 10 and "covered" not in conds and ref is not None and not switching:
                conds.add("moved")
        # Normalwerte nur im unauffälligen Zustand nachlernen (langsam)
        if not conds and not self.active:
            a = 0.2 if learning else 0.01
            self.base_std = std if self.base_std is None else self.base_std * (1 - a) + std * a
            self.base_sharp = sharp if self.base_sharp is None else self.base_sharp * (1 - a) + sharp * a
            if std < 10:
                pass
            elif ref is None:
                if not switching or ts - self.mode_since > 20:     # erst nach dem Einregeln der Belichtung
                    self.refs[mode] = mag
            elif switching:
                self.refs[mode] = ref * 0.9 + mag * 0.1           # nach dem Umschalten zügig nachlernen
            elif float((mag * ref).mean()) > 0.6:
                self.refs[mode] = ref * (1 - a) + mag * a
        self._update(conds, ts, frame)

    def _update(self, conds: set[str], ts: float, frame: np.ndarray | None) -> None:
        hold = {"moved": max(30, self.cfg.seconds)}
        for c in conds:
            self.since.setdefault(c, ts)
            self.clear_since.pop(c, None)
            if c not in self.active and ts - self.since[c] >= hold.get(c, self.cfg.seconds):
                self.active[c] = ts
                self._report(c, ts, frame)
        for c in list(self.since):
            if c not in conds:
                self.since.pop(c, None)
        for c in list(self.active):
            if c in conds:
                continue
            first = self.clear_since.setdefault(c, ts)
            if ts - first >= 15:
                self.active.pop(c, None)
                self.clear_since.pop(c, None)
                log.info("[%s] Sabotage-Zustand beendet: %s", self.cid, REASONS[c])
                self._publish()
        if "moved" in self.active and ts - self.active["moved"] > 60 and frame is not None:
            # neue Ansicht übernehmen, damit nur einmal gemeldet wird
            _, _, _, mag = _features(frame)
            self.refs = {self.mode or "day": mag}
            self.active.pop("moved", None)
            self.since.pop("moved", None)
            self._publish()

    def external(self, cond: str, on: bool, ts: float) -> None:
        """offline / Aufnahme-Lücke – vom Monitor gemeldet."""
        if on and cond not in self.active:
            self.active[cond] = ts
            frame = None
            w = self.ctx.workers.get(self.cid) if hasattr(self.ctx, "workers") else None
            if w is not None:
                frame = w.latest_frame()
            self._report(cond, ts, frame)
        elif not on and cond in self.active:
            self.active.pop(cond, None)
            log.info("[%s] %s – wieder in Ordnung", self.cid, REASONS[cond])
            self._publish()

    def _report(self, cond: str, ts: float, frame: np.ndarray | None) -> None:
        log.warning("[%s] Sabotage-Verdacht: %s", self.cid, REASONS[cond])
        try:
            self.ctx.events.special(self.cid, "tamper", "tamper", frame, ts, duration=10.0,
                                    sub_label=REASONS[cond], alerts=[{"kind": "tamper", "name": cond, "ts": round(ts, 1)}])
        except Exception:
            log.exception("Sabotage-Ereignis")
        self._publish()

    def _publish(self) -> None:
        mqtt = getattr(self.ctx, "mqtt", None)
        if mqtt and hasattr(mqtt, "tamper"):
            try:
                mqtt.tamper(self.cid, sorted(self.active))
            except Exception:
                log.debug("MQTT Sabotage", exc_info=True)
        hub = getattr(self.ctx, "hub", None)
        if hub:
            hub.publish({"type": "tamper", "camera": self.cid, "active": sorted(self.active)})

    def status(self) -> dict:
        return {"active": {c: REASONS[c] for c in self.active}, "learning": time.time() - self.started < LEARN,
                "similarity": round(self.corr, 2), "contrast": round(self.std, 1), "sharpness": round(self.sharp, 1)}


class TamperMonitor:
    """Prüft alle 10 s: Kamera offline? Aufnahme ohne neue Segmente?"""

    def __init__(self, ctx) -> None:
        self.ctx = ctx
        self.watches: dict[str, TamperWatch] = {}
        self.offline_since: dict[str, float] = {}
        threading.Thread(target=self._loop, name="tamper", daemon=True).start()

    def watch(self, cid: str) -> TamperWatch:
        w = self.watches.get(cid)
        if w is None:
            w = self.watches[cid] = TamperWatch(cid, self.ctx)
        return w

    def _loop(self) -> None:
        time.sleep(60)
        while True:
            try:
                self._check()
            except Exception:
                log.exception("Sabotage-Monitor")
            time.sleep(10)

    def _check(self) -> None:
        cfg = self.ctx.cfg
        now = time.time()
        for cid in list(self.watches):
            if cid not in cfg.cameras:
                self.watches.pop(cid, None)
        for cid, cam in cfg.cameras.items():
            w = self.watch(cid)
            if not w.enabled():
                continue
            worker = self.ctx.workers.get(cid)
            down = worker is not None and worker.status in ("offline", "stalled", "connecting")
            if down:
                self.offline_since.setdefault(cid, now)
            else:
                self.offline_since.pop(cid, None)
            w.external("offline", down and now - self.offline_since[cid] >= cfg.tamper.offline_seconds, now)
            rec = self.ctx.recorders.get(cid)
            gap = False
            if rec is not None and rec.mode != "off" and not down and rec.running:
                last = rec.last_segment_ts or getattr(rec, "started_ts", 0) or 0
                gap = last > 0 and now - last >= cfg.tamper.gap_seconds
            w.external("gap", gap, now)
