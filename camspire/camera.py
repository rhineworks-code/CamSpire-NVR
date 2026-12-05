"""Kamera-Pipeline: Dekodieren (NVDEC) -> Bewegung -> YOLO (GPU) -> Tracking -> Zonen -> Ereignisse/Gesichter."""
from __future__ import annotations

import json
import logging
import subprocess
import threading
import time

import cv2
import numpy as np

from .config import CameraCfg, Config
from .detector import Detection, Detector
from .motion import MotionDetector
from .tracker import Tracker

log = logging.getLogger("camspire.camera")

COLORS = {"person": (80, 200, 255), "vehicle": (255, 170, 60), "animal": (120, 230, 120), "other": (200, 200, 200)}


def _side(a, b, p) -> float:
    return (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])


def crossing(p0, p1, a, b) -> int:
    """+1 = in Pfeilrichtung überquert, -1 = dagegen, 0 = nicht überquert.
    Pfeil = A→B um 90° im Uhrzeigersinn gedreht (Bildschirm, y nach unten) – liegt auf der Seite mit _side > 0."""
    s0, s1 = _side(a, b, p0), _side(a, b, p1)
    if s0 == 0 or s1 == 0 or (s0 > 0) == (s1 > 0):
        return 0
    # schneidet die Bewegung die Linie innerhalb der Strecke A–B?
    t0, t1 = _side(p0, p1, a), _side(p0, p1, b)
    if (t0 > 0) == (t1 > 0):
        return 0
    return 1 if s1 > 0 else -1


def probe_resolution(url: str) -> tuple[int, int] | None:
    try:
        out = subprocess.run(["ffprobe", "-v", "error", "-rtsp_transport", "tcp", "-timeout", "8000000",
                              "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "json", url],
                             capture_output=True, text=True, timeout=20).stdout
        s = json.loads(out)["streams"][0]
        return int(s["width"]), int(s["height"])
    except Exception:
        return None


class CameraWorker:
    def __init__(self, cfg: Config, cam: CameraCfg, detector: Detector | None, events, faces,
                 gpu_id: int = 0, source_url: str | None = None) -> None:
        self.cfg, self.cam, self.detector, self.events, self.faces = cfg, cam, detector, events, faces
        self.gpu_id = gpu_id
        self.url = source_url or f"rtsp://127.0.0.1:8554/{cam.detect_stream}"
        self.labels = set(cfg.camera_objects(cam))
        self.min_score = min([cfg.detector.min_score] + [cfg.objects.filter_for(l).min_score for l in self.labels])
        self.enabled = cam.detect.enabled
        self.width = self.height = 0
        self.tracker = Tracker(cfg.objects.min_hits, 5, cfg.objects.stationary_seconds)
        self.motion: MotionDetector | None = None
        self.zones_px: dict[str, np.ndarray] = {}
        self.lines_px: dict[str, tuple] = {}
        self.plates = None              # PlateReader (gesetzt vom Context)
        self.ptz = None                 # PtzController
        self.packages = None            # PackageWatcher
        self.tamper = None              # TamperWatch
        self.activity = None            # ActivityLog (gelbe Balken im Verlauf)
        self.previews = None            # PreviewStore (Vorschau beim Ziehen im Verlauf)
        self.masks_px: list[np.ndarray] = []
        self.hwaccel = cam.hwaccel == "cuda"
        self.hw_failures = 0

        self._frame: np.ndarray | None = None
        self._frame_ts = 0.0
        self._frame_seq = 0
        self._cv = threading.Condition()
        self.running = False
        self.proc: subprocess.Popen | None = None

        self.status = "starting"
        self.decode_fps = 0.0
        self.detect_fps = 0.0
        self.motion_active = False
        self.last_tracks: list = []
        self._dec_count = 0
        self._det_count = 0
        self._last_stat = time.time()

    # ------------------------------------------------------------------ Start
    def start(self) -> None:
        self.running = True
        threading.Thread(target=self._reader, name=f"read-{self.cam.id}", daemon=True).start()
        threading.Thread(target=self._loop, name=f"det-{self.cam.id}", daemon=True).start()

    def stop(self) -> None:
        self.running = False
        if self.proc and self.proc.poll() is None:
            self.proc.kill()

    def _setup_geometry(self) -> None:
        w, h = self.cam.detect.width, self.cam.detect.height
        if not (w and h):
            res = None
            for _ in range(5):
                res = probe_resolution(self.url)
                if res or not self.running:
                    break
                time.sleep(3)
            w, h = res or (1280, 720)
            if w > 1920:   # 4K-Hauptstream für die Erkennung verkleinern
                h, w = int(h * 1920 / w), 1920
        self.width, self.height = int(w) // 2 * 2, int(h) // 2 * 2
        W, H = self.width, self.height
        self.motion = MotionDetector((H, W), self.cam.motion.threshold, self.cam.motion.min_area, self.cam.masks)
        self.zones_px = {n: np.array([[x * W, y * H] for x, y in z.points], np.float32)
                         for n, z in self.cam.zones.items()}
        self.lines_px = {n: ((l.points[0][0] * W, l.points[0][1] * H), (l.points[1][0] * W, l.points[1][1] * H))
                         for n, l in self.cam.lines.items() if len(l.points) == 2}
        self.masks_px = [np.array([[x * W, y * H] for x, y in m], np.float32) for m in self.cam.masks]
        self.detect_res = f"{W}×{H}"
        log.info("[%s] Erkennung mit %dx%d @ %d fps (%s)", self.cam.id, W, H, self.cam.detect.fps,
                 "NVDEC" if self.hwaccel else "CPU-Dekodierung")

    # ------------------------------------------------------------------ Dekodierung
    def _reader(self) -> None:
        self._setup_geometry()
        size = self.width * self.height * 3
        backoff = 2
        while self.running:
            cmd = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-nostdin"]
            if self.hwaccel:
                cmd += ["-hwaccel", "cuda", "-hwaccel_device", str(self.gpu_id)]
            if self.url.startswith("rtsp"):
                cmd += ["-rtsp_transport", "tcp", "-timeout", "10000000", "-fflags", "nobuffer", "-flags", "low_delay"]
            else:   # Datei/Testquelle
                cmd += ["-re", "-stream_loop", "-1"]
            cmd += ["-i", self.url, "-an", "-vf", f"fps={self.cam.detect.fps},scale={self.width}:{self.height}",
                    "-pix_fmt", "bgr24", "-f", "rawvideo", "pipe:1"]
            got = 0
            try:
                self.proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, bufsize=size)
                self.status = "connecting"
                buf = bytearray(size)
                view = memoryview(buf)
                while self.running:
                    n = 0
                    while n < size:
                        r = self.proc.stdout.readinto(view[n:])
                        if not r:
                            raise EOFError
                        n += r
                    frame = np.frombuffer(bytes(buf), np.uint8).reshape(self.height, self.width, 3)
                    got += 1
                    self.status = "online"
                    backoff = 2
                    with self._cv:
                        self._frame, self._frame_ts = frame, time.time()
                        self._frame_seq += 1
                        self._cv.notify_all()
                    self._dec_count += 1
            except EOFError:
                pass
            except Exception as e:
                log.warning("[%s] Leser: %s", self.cam.id, e)
            err = b""
            if self.proc:
                try:
                    self.proc.kill()
                    err = self.proc.stderr.read()[-400:] if self.proc.stderr else b""
                except Exception:
                    pass
            if not self.running:
                break
            self.status = "offline"
            if got == 0 and self.hwaccel:
                self.hw_failures += 1
                if self.hw_failures >= 3:
                    log.warning("[%s] NVDEC nicht nutzbar -> CPU-Dekodierung (%s)", self.cam.id,
                                err.decode(errors="ignore").strip()[-200:])
                    self.hwaccel = False
            elif err:
                log.warning("[%s] Stream getrennt: %s", self.cam.id, err.decode(errors="ignore").strip()[-200:])
            time.sleep(backoff)
            backoff = min(30, backoff * 2)

    # ------------------------------------------------------------------ Verarbeitung
    def _loop(self) -> None:
        seq = 0
        last_detect = 0.0
        while self.running:
            with self._cv:
                self._cv.wait_for(lambda: self._frame_seq != seq or not self.running, timeout=2)
                if self._frame_seq == seq:
                    self._stats()
                    continue
                seq, frame, ts = self._frame_seq, self._frame, self._frame_ts
            try:
                self._process(frame, ts, last_detect)
                if self._did_detect:
                    last_detect = ts
            except Exception:
                log.exception("[%s] Verarbeitung", self.cam.id)
            self._stats()

    _did_detect = False

    def _process(self, frame: np.ndarray, ts: float, last_detect: float) -> None:
        self._did_detect = False
        assert self.motion is not None
        self.motion_active = self.motion.detect(frame)
        if self.activity is not None:
            moving = sum(1 for t in self.tracker.tracks if not getattr(t, "stationary", False))
            self.activity.add(self.cam.id, ts, self.motion.last_ratio if self.motion_active else 0.0, moving)
        if self.previews is not None:
            self.previews.offer(self.cam.id, frame, ts, self.motion_active)
        if self.tamper is not None:
            try:
                self.tamper.feed(frame, ts, self.motion_active)
            except Exception:
                log.exception("[%s] Sabotage-Prüfung", self.cam.id)
        if not self.enabled or self.detector is None:
            self._ptz_feed(frame, ts, None)
            if self.tracker.tracks:
                ended, self.tracker.tracks = self.tracker.tracks, []
                self.events.process(self.cam.id, [], ended, frame, ts)
            self.last_tracks = []
            return
        has_tracks = bool(self.tracker.tracks)
        ptz_on = bool(self.ptz and self.ptz.autotrack)
        run = (self.motion_active or self.tracker.has_moving() or (ptz_on and self.ptz.tracking)
               or (has_tracks and ts - last_detect > 10) or ts - last_detect > 30)
        if not run:
            self._ptz_feed(frame, ts, None)
            if self.packages:               # Pakete auch in ruhigen Phasen prüfen (wurde eins weggenommen?)
                self.packages.feed(self, frame, self.tracker.tracks, ts)
            return
        self._did_detect = True
        self._det_count += 1
        # Beim Verfolgen auch schwächere Treffer holen: sie bestätigen ein schon verfolgtes Ziel (z. B. nachts)
        from .ptz import WEAK
        low = min(self.min_score, WEAK) if ptz_on else self.min_score
        dets_all = self.detector.detect(frame, low, self.labels)
        dets = [d for d in dets_all if d.score >= self.min_score and self._keep(d)]
        tracks, ended = self.tracker.update(dets, ts)
        for t in tracks:
            cx, by = float((t.box[0] + t.box[2]) / 2), float(t.box[3])
            t.current_zones = {n for n, poly in self.zones_px.items()
                               if self._zone_ok(n, t.label) and cv2.pointPolygonTest(poly, (cx, by), False) >= 0}
            t.zones |= t.current_zones
            if t.misses == 0:
                self._lines(t, (cx, by))
                self._loiter(t, ts, frame)
            if self.plates and self.cam.plates and self.plates.wants(t, ts):
                self.plates.submit(self, t, frame, ts)
            if (self.faces and self.cam.faces and t.label == "person" and t.confirmed
                    and not t.stationary and t.misses == 0):
                self.faces.submit(t, frame, self.cam.id, self.cam.face_level)
            # require_zone: Ereignis nur, wenn das Objekt mindestens einmal in einer Zone war
            # require_movement: unbewegte „Personen“ (Türknauf, Jacke am Haken, Statue) lösen nichts aus
            t.eligible = ((not self.cam.require_zone) or bool(t.zones) or bool(t.lines)) and \
                         ((not self.cfg.objects.require_movement) or t.moved)
        self.events.process(self.cam.id, tracks, ended, frame, ts)
        if ptz_on:
            H, W = frame.shape[:2]
            strong = {id(d) for d in dets}
            want = set(self.cam.ptz.track_objects or ["person"])
            self._ptz_feed(frame, ts, [(d.label, (d.box[0] / W, d.box[1] / H, d.box[2] / W, d.box[3] / H), float(d.score), id(d) in strong)
                                       for d in dets_all if d.label in want and (id(d) in strong or self._keep(d, any_score=True))])
        if self.packages:
            self.packages.feed(self, frame, tracks, ts)
        self.last_tracks = [(t.label, t.group, t.box, t.score, t.id, t.stationary, t.confirmed,
                             t.face.name if (t.face and t.face.person_id) else (t.plate_name or t.plate)) for t in tracks]

    def _lines(self, t, pt: tuple[float, float]) -> None:
        if self.lines_px and t.prev_pt is not None:
            for n, (a, b) in self.lines_px.items():
                ln = self.cam.lines[n]
                if (ln.objects and t.label not in ln.objects) or n in t.lines:
                    continue
                d = crossing(t.prev_pt, pt, a, b)
                if d and (ln.direction == "both" or (ln.direction == "forward") == (d > 0)):
                    t.lines.add(n)
                    t.moved = True      # wer eine Linie überquert, bewegt sich
                    log.info("[%s] %s überquert Linie %s", self.cam.id, t.label, n)
        t.prev_pt = pt

    def _loiter(self, t, ts: float, frame: np.ndarray) -> None:
        for z in list(t.zone_enter):
            if z not in t.current_zones:
                t.zone_enter.pop(z, None)
        for z in t.current_zones:
            since = t.zone_enter.setdefault(z, ts)
            sec = self.cam.zones[z].loiter_seconds
            if (sec > 0 and z not in t.loitered and t.confirmed and ts - since >= sec
                    and (t.moved or not self.cfg.objects.require_movement)):
                t.loitered.add(z)
                log.info("[%s] %s verweilt seit %d s in %s", self.cam.id, t.label, int(ts - since), z)
                self.events.alert(self.cam.id, t, "loiter", z, frame, ts, int(ts - since))

    def _zone_ok(self, zone: str, label: str) -> bool:
        objs = self.cam.zones[zone].objects
        return not objs or label in objs

    def _ptz_feed(self, frame: np.ndarray, ts: float, dets: list | None) -> None:
        if self.ptz and self.ptz.autotrack:
            try:
                self.ptz.feed(frame, ts, dets)
            except Exception:
                log.exception("[%s] PTZ-Verfolgen", self.cam.id)

    def _keep(self, d: Detection, any_score: bool = False) -> bool:
        f = self.cfg.objects.filter_for(d.label)
        if (not any_score and d.score < f.min_score) or not (f.min_area <= d.area <= f.max_area):
            return False
        if self.masks_px:
            cx, by = float((d.box[0] + d.box[2]) / 2), float(d.box[3])
            if any(cv2.pointPolygonTest(m, (cx, by), False) >= 0 for m in self.masks_px):
                return False
        if self.cam.ignore and self.width:
            W, H = self.width, self.height
            nb = (d.box[0] / W, d.box[1] / H, d.box[2] / W, d.box[3] / H)
            for ig in self.cam.ignore:
                if ig.label != d.label:
                    continue
                b = ig.box
                ix = max(0.0, min(nb[2], b[2]) - max(nb[0], b[0])) * max(0.0, min(nb[3], b[3]) - max(nb[1], b[1]))
                a = max(1e-9, (nb[2] - nb[0]) * (nb[3] - nb[1]))
                if ix / a >= 0.6:                      # Erkennung liegt größtenteils in der ignorierten Stelle
                    return False
        return True

    def _stats(self) -> None:
        now = time.time()
        dt = now - self._last_stat
        if dt >= 2:
            self.decode_fps = self._dec_count / dt
            self.detect_fps = self._det_count / dt
            self._dec_count = self._det_count = 0
            self._last_stat = now
            if now - self._frame_ts > 10 and self.status == "online":
                self.status = "stalled"

    # ------------------------------------------------------------------ Vorschau
    def latest_jpeg(self, annotate: bool = True, max_w: int = 960, quality: int = 70) -> bytes | None:
        with self._cv:
            frame = self._frame
        if frame is None:
            return None
        img = frame.copy()
        if annotate:
            H, W = img.shape[:2]
            for name, poly in self.zones_px.items():
                cv2.polylines(img, [poly.astype(np.int32)], True, (255, 120, 200), 2)
                cv2.putText(img, name, tuple(poly[0].astype(int) + [4, 18]), cv2.FONT_HERSHEY_SIMPLEX, 0.6,
                            (255, 120, 200), 2)
            for name, (a, b) in self.lines_px.items():
                pa, pb = (int(a[0]), int(a[1])), (int(b[0]), int(b[1]))
                cv2.line(img, pa, pb, (80, 220, 255), 2, cv2.LINE_AA)
                mx, my = (a[0] + b[0]) / 2, (a[1] + b[1]) / 2
                dx, dy = b[0] - a[0], b[1] - a[1]
                n = max(1e-6, float(np.hypot(dx, dy)))
                nx, ny = -dy / n * 22, dx / n * 22
                d = self.cam.lines[name].direction
                if d in ("both", "forward"):
                    cv2.arrowedLine(img, (int(mx), int(my)), (int(mx + nx), int(my + ny)), (80, 220, 255), 2, tipLength=0.4)
                if d in ("both", "backward"):
                    cv2.arrowedLine(img, (int(mx), int(my)), (int(mx - nx), int(my - ny)), (80, 220, 255), 2, tipLength=0.4)
                cv2.putText(img, name, (pa[0] + 4, pa[1] - 6), cv2.FONT_HERSHEY_SIMPLEX, 0.55, (80, 220, 255), 2)
            for m in self.masks_px:
                overlay = img.copy()
                cv2.fillPoly(overlay, [m.astype(np.int32)], (40, 40, 40))
                img = cv2.addWeighted(overlay, 0.5, img, 0.5, 0)
            for ig in self.cam.ignore:
                x1, y1, x2, y2 = ig.box
                cv2.rectangle(img, (int(x1 * W), int(y1 * H)), (int(x2 * W), int(y2 * H)), (60, 140, 255), 1, cv2.LINE_4)
                cv2.putText(img, f"ignoriert: {ig.label}", (int(x1 * W) + 3, int(y2 * H) - 4), cv2.FONT_HERSHEY_SIMPLEX, 0.4,
                            (60, 140, 255), 1, cv2.LINE_AA)
            if self.motion and self.motion_active:
                for x1, y1, x2, y2 in self.motion.boxes:
                    cv2.rectangle(img, (int(x1 * W), int(y1 * H)), (int(x2 * W), int(y2 * H)), (60, 60, 230), 1)
            for label, grp, box, score, tid, stationary, confirmed, face in self.last_tracks:
                c = COLORS.get(grp, COLORS["other"])
                if not confirmed:
                    c = tuple(int(v * 0.5) for v in c)
                x1, y1, x2, y2 = [int(v) for v in box]
                cv2.rectangle(img, (x1, y1), (x2, y2), c, 2)
                txt = f"{face or label} {score:.0%}" + (" (steht)" if stationary else "")
                (tw, th), _ = cv2.getTextSize(txt, cv2.FONT_HERSHEY_SIMPLEX, 0.55, 1)
                cv2.rectangle(img, (x1, max(0, y1 - th - 8)), (x1 + tw + 8, y1), c, -1)
                cv2.putText(img, txt, (x1 + 4, y1 - 5), cv2.FONT_HERSHEY_SIMPLEX, 0.55, (20, 20, 20), 1, cv2.LINE_AA)
        if img.shape[1] > max_w:
            img = cv2.resize(img, (max_w, int(img.shape[0] * max_w / img.shape[1])), interpolation=cv2.INTER_AREA)
        ok, buf = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, quality])
        return buf.tobytes() if ok else None

    def latest_frame(self) -> np.ndarray | None:
        with self._cv:
            return self._frame

    def stats(self) -> dict:
        return {"status": self.status, "decode_fps": round(self.decode_fps, 1), "detect_fps": round(self.detect_fps, 1),
                "motion": self.motion_active, "enabled": self.enabled, "hwaccel": self.hwaccel,
                "resolution": [self.width, self.height], "tracks": len(self.last_tracks)}
