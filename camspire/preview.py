"""Vorschau-Bilder für den Verlauf.

Während der Erkennung fällt ohnehin jedes Bild an. Daraus wird regelmäßig ein kleines JPEG abgelegt
(alle 2 s bei Bewegung, sonst alle 8 s). Nach Ablauf jeder Stunde werden die Bilder zu einem kleinen
MP4 (2 Bilder pro Sekunde Videozeit) zusammengefasst; ein Index ordnet jedem Videobild seine Uhrzeit zu.
Der Verlauf zeigt diese Bilder beim Ziehen der Zeitmarke sofort an, ohne die Aufnahme zu öffnen.

Ablage:  previews/<kamera>/<stunde>/<ms>.jpg   (laufende Stunde)
         previews/<kamera>/<stunde>.mp4 + .json  (abgeschlossene Stunden; stunde = Unix-Zeit // 3600)
Die Bilder stammen aus dem Erkennungs-Stream – Privatsphäre-Masken sind darin bereits geschwärzt.
"""
from __future__ import annotations

import json
import logging
import queue
import shutil
import subprocess
import tempfile
import threading
import time
from pathlib import Path

import cv2
import numpy as np

log = logging.getLogger("camspire.preview")

WIDTH = 480
FPS = 2                 # Bilder pro Sekunde im Stunden-Video
IV_MOTION, IV_IDLE = 2.0, 8.0


class PreviewStore:
    def __init__(self, ctx) -> None:
        self.ctx = ctx
        self.root: Path = ctx.paths.media / "previews"
        self.root.mkdir(parents=True, exist_ok=True)
        self.q: "queue.Queue[tuple[str, np.ndarray, float]]" = queue.Queue(maxsize=64)
        self._last: dict[str, float] = {}
        self._idx: dict[tuple[str, int], list[float]] = {}
        threading.Thread(target=self._writer, name="preview-write", daemon=True).start()
        threading.Thread(target=self._packer, name="preview-pack", daemon=True).start()

    # ------------------------------------------------------------------ Aufnehmen
    def offer(self, cam: str, frame: np.ndarray, ts: float, motion: bool) -> None:
        if ts - self._last.get(cam, 0.0) < (IV_MOTION if motion else IV_IDLE):
            return
        self._last[cam] = ts
        try:
            self.q.put_nowait((cam, frame, ts))
        except queue.Full:
            pass

    def _writer(self) -> None:
        while True:
            cam, frame, ts = self.q.get()
            try:
                h, w = frame.shape[:2]
                nh = max(2, int(round(h * WIDTH / w / 2)) * 2)
                small = cv2.resize(frame, (WIDTH, nh), interpolation=cv2.INTER_AREA) if w > WIDTH else frame
                ok, buf = cv2.imencode(".jpg", small, [cv2.IMWRITE_JPEG_QUALITY, 62])
                if not ok:
                    continue
                d = self.root / cam / str(int(ts // 3600))
                d.mkdir(parents=True, exist_ok=True)
                (d / f"{int(ts * 1000)}.jpg").write_bytes(buf.tobytes())
            except Exception:
                log.exception("Vorschau speichern (%s)", cam)

    # ------------------------------------------------------------------ Stunden zusammenfassen
    def _packer(self) -> None:
        time.sleep(30)
        last_prune = 0.0
        while True:
            try:
                cur = int(time.time() // 3600)
                for camdir in [p for p in self.root.iterdir() if p.is_dir()]:
                    for hd in sorted(p for p in camdir.iterdir() if p.is_dir() and p.name.isdigit()):
                        if int(hd.name) < cur and time.time() - (int(hd.name) + 1) * 3600 > 20:
                            self._pack(camdir.name, hd)
                if time.time() - last_prune > 3600:
                    self._prune()
                    last_prune = time.time()
            except Exception:
                log.exception("Vorschau zusammenfassen")
            time.sleep(60)

    def _pack(self, cam: str, hd: Path) -> None:
        files = sorted(hd.glob("*.jpg"), key=lambda p: int(p.stem))
        if not files:
            shutil.rmtree(hd, ignore_errors=True)
            return
        out = hd.with_suffix(".mp4")
        with tempfile.TemporaryDirectory(dir=self.root) as tmp:
            for i, f in enumerate(files):
                (Path(tmp) / f"{i:06d}.jpg").symlink_to(f.resolve())
            part = Path(tmp) / "out.mp4"
            r = subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
                                "-framerate", str(FPS), "-i", str(Path(tmp) / "%06d.jpg"),
                                "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p",
                                "-c:v", "libx264", "-preset", "veryfast", "-crf", "30", "-g", str(FPS * 5),
                                "-movflags", "+faststart", "-an", str(part)], capture_output=True, timeout=600)
            if r.returncode != 0 or not part.exists():
                log.warning("Vorschau-Video %s/%s: %s", cam, hd.name, r.stderr.decode(errors="ignore")[-200:])
                return                       # Einzelbilder bleiben erhalten und werden weiter ausgeliefert
            shutil.move(str(part), out)
        base = int(hd.name) * 3600
        hd.with_suffix(".json").write_text(json.dumps([int(int(f.stem) / 100 - base * 10) for f in files]))
        shutil.rmtree(hd, ignore_errors=True)

    def _prune(self) -> None:
        g = self.ctx.cfg.record.retention
        for camdir in [p for p in self.root.iterdir() if p.is_dir()]:
            cam = self.ctx.cfg.cameras.get(camdir.name)
            days = max((cam.events_days if cam and cam.events_days else 0) or g.events_days,
                       (cam.continuous_days if cam and cam.continuous_days else 0) or g.continuous_days)
            cut = int((time.time() - days * 86400) // 3600)
            for p in camdir.iterdir():
                stem = p.name.split(".")[0]
                if stem.isdigit() and int(stem) < cut:
                    shutil.rmtree(p, ignore_errors=True) if p.is_dir() else p.unlink(missing_ok=True)

    # ------------------------------------------------------------------ Abfragen
    def query(self, cam: str, start: float, end: float) -> list[dict]:
        """Je Stunde: Video + Zeitindex (Zehntelsekunden ab Stundenbeginn) oder die Einzelbilder der laufenden Stunde."""
        out = []
        camdir = self.root / cam
        for h in range(int(start // 3600), int(end // 3600) + 1):
            mp4, js, d = camdir / f"{h}.mp4", camdir / f"{h}.json", camdir / str(h)
            if mp4.exists() and js.exists():
                idx = self._idx.get((cam, h))
                if idx is None:
                    try:
                        idx = json.loads(js.read_text())
                    except Exception:
                        continue
                    if len(self._idx) > 300:
                        self._idx.clear()
                    self._idx[(cam, h)] = idx
                out.append({"h": h, "fps": FPS, "v": f"/api/cameras/{cam}/preview/{h}.mp4", "ts": idx})
            elif d.is_dir():
                ms = sorted(int(p.stem) for p in d.glob("*.jpg") if p.stem.isdigit())
                if ms:
                    out.append({"h": h, "img": f"/api/cameras/{cam}/preview/{h}/", "ts": [m // 100 - h * 36000 for m in ms],
                                "ms": ms})
        return out

    def file(self, cam: str, name: str) -> Path | None:
        p = (self.root / cam / name).resolve()
        if self.root.resolve() not in p.parents or not p.is_file():
            return None
        return p
