"""Ereignis-Verwaltung: aus bestätigten Tracks werden Ereignisse mit Snapshot, Clip und Gesicht."""
from __future__ import annotations

import logging
import threading
import time
import uuid
from typing import Any

import cv2
import numpy as np

from .config import GROUPS, GROUP_NAMES, Config, Paths
from .db import Database
from .plates import match_known
from .tracker import Track

log = logging.getLogger("camspire.events")


class ActiveEvent:
    def __init__(self, eid: str, cam: str, track: Track) -> None:
        self.id = eid
        self.camera = cam
        self.track = track
        self.start_ts = track.first_ts
        self.best_val = 0.0
        self.best_frame: np.ndarray | None = None
        self.best_box = track.box
        self.snap_ts = track.first_ts      # Zeitpunkt des Snapshots (bestes Bild) – für die Tageszusammenfassung
        self.top_score = track.max_score
        self.zones: set[str] = set()
        self.last_pub = 0.0
        self.sub_label: str | None = None
        self.lines: set[str] = set()
        self.alerts: list[dict] = []
        self.plate: str | None = None
        self.ai_label: str | None = None     # von der KI-Prüfung korrigiert (z. B. Hund -> Person)

    def payload(self, end_ts: float | None = None) -> dict[str, Any]:
        t = self.track
        label = self.ai_label or t.label
        grp = GROUPS.get(label, t.group) if self.ai_label else t.group
        return {"id": self.id, "camera": self.camera, "label": label, "grp": grp,
                "start_ts": self.start_ts, "end_ts": end_ts, "top_score": round(self.top_score, 3),
                "score": round(t.score, 3), "box": [round(v, 1) for v in self.best_box],
                "zones": sorted(self.zones), "current_zones": sorted(t.current_zones),
                "stationary": t.stationary, "sub_label": self.sub_label,
                "sub_score": round(t.face.score, 3) if (t.face and t.face.person_id) else
                (round(t.plate_score, 3) if self.plate and t.plate_name else None),
                "lines": sorted(self.lines), "alerts": self.alerts, "plate": self.plate, "snap_ts": self.snap_ts}


class EventManager:
    def __init__(self, cfg: Config, paths: Paths, db: Database, hub, mqtt, faces, recorders: dict) -> None:
        self.cfg, self.paths, self.db = cfg, paths, db
        self.hub, self.mqtt, self.faces, self.recorders = hub, mqtt, faces, recorders
        self.active: dict[str, ActiveEvent] = {}
        self.lock = threading.RLock()
        self.counts: dict[str, dict[str, int]] = {}
        self.push = None
        self.search = None
        self.genai = None

    # ------------------------------------------------------------------ pro Frame
    def process(self, cam: str, tracks: list[Track], ended: list[Track], frame: np.ndarray, ts: float) -> None:
        with self.lock:
            for t in tracks:
                if not t.confirmed:
                    continue
                if t.event_id is None and not t.stationary and t.eligible:
                    self._start(cam, t, frame, ts)
                elif t.event_id is not None:
                    ev = self.active.get(t.event_id)
                    if ev is None:
                        continue
                    if t.stationary:
                        self._end(ev, ts)
                        continue
                    self._update(ev, frame, ts)
            for t in ended:
                if t.event_id and t.event_id in self.active:
                    self._end(self.active[t.event_id], t.last_ts)
        self._publish_counts(cam, tracks)

    def _start(self, cam: str, t: Track, frame: np.ndarray, ts: float, notify: bool = True) -> None:
        eid = f"{int(ts)}-{uuid.uuid4().hex[:6]}"
        t.event_id = eid
        ev = ActiveEvent(eid, cam, t)
        ev.zones |= t.current_zones
        self._plate(ev)
        self.active[eid] = ev
        self._snapshot(ev, frame, force=True)
        if cam in self.recorders:
            self.recorders[cam].event_started(eid, ev.start_ts)
        p = ev.payload()
        self.db.upsert_event(p)
        log.info("[%s] Ereignis %s: %s (%.2f)", cam, eid, t.label, t.score)
        self.hub.publish({"type": "event", "action": "new", "event": p})
        if self.mqtt:
            self.mqtt.event("new", p)
            self.mqtt.snapshot(cam, t.group, ev.best_frame, ev.best_box)
        held = False
        if self.genai is not None and self.genai.wants_verify(p):
            held = self._verify(ev, p, notify)
        if self.push and notify and not held:
            self.push.event(p)
        for n in sorted(t.lines):
            self._add_alert(ev, "line", n, ts)

    def _verify(self, ev: ActiveEvent, p: dict, notify: bool) -> bool:
        """KI prüft den Ausschnitt. Gibt True zurück, wenn die Push-Meldung bis zum Ergebnis zurückgehalten wird."""
        g = self.cfg.genai
        hold = bool(self.push and notify and g.verify_push)
        state = {"sent": False}
        lock = threading.Lock()

        def send(label: str | None = None) -> None:
            with lock:
                if state["sent"]:
                    return
                state["sent"] = True
            if hold:
                q = dict(p)
                if label:
                    q.update(label=label, grp=GROUPS.get(label, q["grp"]))
                self.push.event(q)

        def done(res: dict | None) -> None:
            if not res:
                send()
                return
            label = res.get("label")
            if res["check"] == "other" and label:
                if ev.id in self.active:
                    ev.ai_label = label
                self.db.execute("UPDATE events SET label=?, grp=? WHERE id=?", (label, GROUPS.get(label, p["grp"]), ev.id))
            self.db.execute("UPDATE events SET ai_check=?, ai_seen=? WHERE id=?", (res["check"], res["seen"], ev.id))
            row = self.db.one("SELECT * FROM events WHERE id=?", (ev.id,))
            if row:
                self.hub.publish({"type": "event", "action": "update", "event": self.db.event_out(row)})
            if res["check"] == "no":
                with lock:
                    state["sent"] = True             # Fehlalarm: keine Push-Meldung
                return
            send(label if res["check"] == "other" else None)

        if not self.genai.verify(p, ev.best_frame, ev.best_box, done):
            return False
        if hold:
            threading.Timer(max(2, g.verify_wait), send).start()   # Modell zu langsam -> trotzdem melden
        return hold

    def _update(self, ev: ActiveEvent, frame: np.ndarray, ts: float) -> None:
        t = ev.track
        changed = False
        ev.top_score = max(ev.top_score, t.score)
        new_z = t.current_zones - ev.zones
        if new_z:
            ev.zones |= new_z
            changed = True
        if self._snapshot(ev, frame):
            changed = True
        for n in sorted(t.lines - ev.lines):
            self._add_alert(ev, "line", n, ts)
        if self._plate(ev):
            changed = True
        name = t.face.name if (t.face and t.face.person_id) else None
        if name and name != ev.sub_label:
            ev.sub_label = name
            changed = True
            log.info("[%s] Gesicht erkannt: %s (%.2f)", ev.camera, name, t.face.score)
            if self.mqtt:
                self.mqtt.face(ev.camera, name, t.face.score, ev.id)
        if changed and ts - ev.last_pub > 2:
            ev.last_pub = ts
            p = ev.payload()
            self.hub.publish({"type": "event", "action": "update", "event": p})
            if self.mqtt:
                self.mqtt.event("update", p)
                self.mqtt.snapshot(ev.camera, t.group, ev.best_frame, ev.best_box)

    def _end(self, ev: ActiveEvent, ts: float) -> None:
        self.active.pop(ev.id, None)
        t = ev.track
        t.event_id = None   # bleibt das Objekt stehen, entsteht erst bei neuer Bewegung ein neues Ereignis
        end_ts = max(ts, ev.start_ts + 0.5)
        p = ev.payload(end_ts)
        snap, thumb = self._save_snapshot(ev)
        p.update(snapshot=snap, thumb=thumb)
        if self.faces and t.group == "person" and t.face is not None:
            try:
                p.update(self.faces.finalize(t.face, ev.id, ev.camera))
            except Exception:
                log.exception("Gesicht abschließen")
            t.face = None
        self.db.upsert_event(p)
        if self.search:
            self.search.submit(p)
        if self.genai:
            self.genai.submit(p)
        if ev.camera in self.recorders:
            self.recorders[ev.camera].event_ended(ev.id, end_ts)
        self.hub.publish({"type": "event", "action": "end", "event": p})
        if self.mqtt:
            self.mqtt.event("end", p)

    # ------------------------------------------------------------------ Kennzeichen / Alarme
    def _plate(self, ev: ActiveEvent) -> bool:
        t = ev.track
        if not t.plate or t.plate == ev.plate:
            return False
        ev.plate = t.plate
        t.plate_name = match_known(t.plate, self.cfg.plates.known)
        if t.plate_name:
            ev.sub_label = t.plate_name
        log.info("[%s] Kennzeichen %s%s (%.2f)", ev.camera, t.plate, f" = {t.plate_name}" if t.plate_name else "", t.plate_score)
        if self.mqtt:
            self.mqtt.plate(ev.camera, t.plate, t.plate_name, t.plate_score, ev.id)
        return True

    def alert(self, cam: str, t: Track, kind: str, name: str, frame: np.ndarray, ts: float, seconds: int = 0) -> None:
        """Besonderes Vorkommnis (Verweilen in einer Zone) – startet bei Bedarf ein Ereignis."""
        with self.lock:
            ev = self.active.get(t.event_id) if t.event_id else None
            if ev is None:
                self._start(cam, t, frame, ts, notify=False)
                ev = self.active[t.event_id]
            self._add_alert(ev, kind, name, ts, seconds)

    def _add_alert(self, ev: ActiveEvent, kind: str, name: str, ts: float, seconds: int = 0) -> None:
        a = {"kind": kind, "name": name, "ts": round(ts, 1)}
        if seconds:
            a["seconds"] = seconds
        if kind == "line":
            if name in ev.lines:
                return
            ev.lines.add(name)
        ev.alerts.append(a)
        p = ev.payload()
        self.db.upsert_event(p)
        self.hub.publish({"type": "event", "action": "update", "event": p})
        if self.mqtt:
            self.mqtt.alert(ev.camera, a, p)
        if self.push:
            self.push.alert(p, a)
        if getattr(self, "archive", None):
            self.archive.auto(kind, ev.id)

    # ------------------------------------------------------------------ Snapshots
    def _snapshot(self, ev: ActiveEvent, frame: np.ndarray, force: bool = False) -> bool:
        t = ev.track
        x1, y1, x2, y2 = t.box
        H, W = frame.shape[:2]
        # Bewertung: Sicherheit * Größe, Abzug wenn die Box am Bildrand abgeschnitten ist
        edge = 0.7 if (x1 < 3 or y1 < 3 or x2 > W - 3 or y2 > H - 3) else 1.0
        val = t.score * np.sqrt(max(1.0, t.area)) * edge
        if t.face and t.face.best_face is not None:
            val *= 1 + t.face.best_face.quality * 0.5
        if force or val > ev.best_val * 1.05:
            ev.best_val = val
            ev.best_frame = frame.copy()
            ev.best_box = t.box
            ev.snap_ts = t.last_ts or ev.snap_ts
            return True
        return False

    def _save_snapshot(self, ev: ActiveEvent) -> tuple[str | None, str | None]:
        if ev.best_frame is None:
            return None, None
        res = self._write_snapshot(ev.camera, ev.id, ev.start_ts, ev.best_frame, ev.best_box)
        ev.best_frame = None   # RAM freigeben
        return res

    def _write_snapshot(self, camera: str, eid: str, ts: float, img: np.ndarray, box) -> tuple[str, str]:
        day = time.strftime("%Y-%m-%d", time.localtime(ts))
        d = self.paths.snapshots / camera / day
        d.mkdir(parents=True, exist_ok=True)
        H, W = img.shape[:2]
        mw = self.cfg.snapshots.max_width
        q = [cv2.IMWRITE_JPEG_QUALITY, self.cfg.snapshots.quality]
        full = img if W <= mw else cv2.resize(img, (mw, int(H * mw / W)), interpolation=cv2.INTER_AREA)
        cv2.imwrite(str(d / f"{eid}.jpg"), full, q)
        x1, y1, x2, y2 = [int(v) for v in box]
        bw, bh = x2 - x1, y2 - y1
        side = int(max(bw, bh) * 1.3) + 10
        cx, cy = (x1 + x2) // 2, (y1 + y2) // 2
        sx1, sy1 = max(0, cx - side // 2), max(0, cy - side // 2)
        crop = img[sy1:min(H, sy1 + side), sx1:min(W, sx1 + side)]
        if crop.size:
            s = 320 / max(crop.shape[:2])
            crop = cv2.resize(crop, (max(1, int(crop.shape[1] * s)), max(1, int(crop.shape[0] * s))),
                              interpolation=cv2.INTER_AREA)
            cv2.imwrite(str(d / f"{eid}_t.jpg"), crop, [cv2.IMWRITE_JPEG_QUALITY, 70])
        rel = f"snapshots/{camera}/{day}/{eid}"
        return rel + ".jpg", rel + "_t.jpg"

    # ------------------------------------------------------------------ Sonder-Ereignisse (Klingel, Paket)
    def special(self, cam: str, label: str, grp: str, frame: np.ndarray | None, ts: float, box=None,
                duration: float = 12.0, sub_label: str | None = None, alerts: list | None = None) -> dict:
        eid = f"{int(ts)}-{uuid.uuid4().hex[:6]}"
        snap = thumb = None
        if frame is not None:
            H, W = frame.shape[:2]
            box = box or (W * 0.2, H * 0.1, W * 0.8, H * 0.9)
            snap, thumb = self._write_snapshot(cam, eid, ts, frame, box)
        p = {"id": eid, "camera": cam, "label": label, "grp": grp, "start_ts": ts, "end_ts": ts + duration,
             "top_score": 1.0, "score": 1.0, "box": [round(float(v), 1) for v in (box or (0, 0, 0, 0))],
             "zones": [], "sub_label": sub_label, "sub_score": None, "lines": [], "alerts": alerts or [],
             "plate": None, "snapshot": snap, "thumb": thumb, "snap_ts": ts}
        self.db.upsert_event(p)
        rec = self.recorders.get(cam)
        if rec:
            rec.event_started(eid, ts)
            threading.Timer(duration, rec.event_ended, args=(eid, ts + duration)).start()
        log.info("[%s] %s (%s)", cam, label, eid)
        self.hub.publish({"type": "event", "action": "new", "event": {**p, "end_ts": None}})
        self.hub.publish({"type": "event", "action": "end", "event": p})
        if self.mqtt:
            self.mqtt.event("new", {**p, "end_ts": None})   # wie normale Ereignisse: erst Start, dann Ende
            self.mqtt.event("end", p)
        if self.search and thumb:
            self.search.submit(p)
        if self.genai and grp not in ("tamper",):
            self.genai.submit(p)
        if self.push:
            self.push.special(p)
        if getattr(self, "archive", None):
            self.archive.auto(label if label in ("doorbell",) else grp, eid)
        return p

    # ------------------------------------------------------------------ Zähler / HA
    def _publish_counts(self, cam: str, tracks: list[Track]) -> None:
        conf = [t for t in tracks if t.confirmed]
        counts = {g: sum(1 for t in conf if t.group == g) for g in GROUP_NAMES}
        cam_cfg = self.cfg.cameras.get(cam)
        for zname in (cam_cfg.zones if cam_cfg else {}):
            for g in GROUP_NAMES:
                counts[f"{zname}/{g}"] = sum(1 for t in conf if t.group == g and zname in t.current_zones)
        prev = self.counts.get(cam)
        if prev != counts:
            self.counts[cam] = counts
            self.hub.publish({"type": "counts", "camera": cam, "counts": counts})
            if self.mqtt:
                self.mqtt.counts(cam, counts, prev or {})

    def end_camera(self, cam: str) -> None:
        with self.lock:
            for ev in [e for e in self.active.values() if e.camera == cam]:
                self._end(ev, time.time())
        self.counts.pop(cam, None)

    def end_all(self) -> None:
        with self.lock:
            for ev in list(self.active.values()):
                self._end(ev, time.time())
