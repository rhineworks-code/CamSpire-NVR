"""Kennzeichenerkennung (ANPR).

Fahrzeug-Box -> Kennzeichen-Detektor (YOLOv9-t, open-image-models) -> Texterkennung
(fast-plate-ocr, europäisches Modell) -> mehrere Lesungen pro Fahrzeug -> Mehrheitsentscheid.
Läuft in einem eigenen Thread, damit die Kamera-Pipeline nicht wartet. Ist der Erkennungs-Stream klein
(Substream), wird für die Lesung ein Bild aus dem Hauptstream geholt.
"""
from __future__ import annotations

import logging
import queue
import threading
import time
from pathlib import Path

import cv2
import numpy as np

from .runtime import create_session

log = logging.getLogger("camspire.plates")

ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_"
PAD = "_"


def normalize(s: str) -> str:
    return "".join(c for c in (s or "").upper() if c.isalnum())


def distance(a: str, b: str) -> int:
    """Levenshtein-Abstand (kurze Zeichenketten)."""
    if a == b:
        return 0
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb)))
        prev = cur
    return prev[-1]


def match_known(text: str, known) -> str | None:
    """Name eines bekannten Kennzeichens (1 Zeichen Toleranz ab 5 Zeichen)."""
    t = normalize(text)
    best, best_d = None, 99
    for k in known:
        p = normalize(k.plate)
        if not p:
            continue
        d = distance(t, p)
        if d < best_d:
            best, best_d = k, d
    if best is not None and (best_d == 0 or (best_d == 1 and len(t) >= 5)):
        return best.name or normalize(best.plate)
    return None


class PlateModels:
    def __init__(self, models: Path, device: str, gpu_id: int) -> None:
        self.det = create_session(str(models / "plate_det.onnx"), device, gpu_id)
        self.det_in = self.det.get_inputs()[0].name
        self.det_size = int(self.det.get_inputs()[0].shape[2])
        # die Texterkennung ist winzig – CPU ist schnell genug und spart GPU-Speicher
        self.ocr = create_session(str(models / "plate_ocr.onnx"), "cpu", 0)
        inp = self.ocr.get_inputs()[0]
        self.ocr_in = inp.name
        self.ocr_h, self.ocr_w = int(inp.shape[1]), int(inp.shape[2])
        self.slots = 9

    def detect(self, img: np.ndarray, min_score: float = 0.35) -> list[tuple[tuple[int, int, int, int], float]]:
        h, w = img.shape[:2]
        S = self.det_size
        r = min(S / h, S / w)
        nw, nh = int(round(w * r)), int(round(h * r))
        dw, dh = (S - nw) / 2, (S - nh) / 2
        im = cv2.resize(img, (nw, nh), interpolation=cv2.INTER_LINEAR)
        top, left = int(round(dh - 0.1)), int(round(dw - 0.1))
        im = cv2.copyMakeBorder(im, top, S - nh - top, left, S - nw - left, cv2.BORDER_CONSTANT, value=(114, 114, 114))
        blob = im[:, :, ::-1].transpose(2, 0, 1)[None].astype(np.float32) / 255.0
        out = self.det.run(None, {self.det_in: np.ascontiguousarray(blob)})[0]
        res = []
        for row in np.asarray(out).reshape(-1, 7):
            score = float(row[6])
            if score < min_score:
                continue
            x1 = int(np.clip((row[1] - dw) / r, 0, w)); y1 = int(np.clip((row[2] - dh) / r, 0, h))
            x2 = int(np.clip((row[3] - dw) / r, 0, w)); y2 = int(np.clip((row[4] - dh) / r, 0, h))
            if x2 - x1 >= 12 and y2 - y1 >= 5:
                res.append(((x1, y1, x2, y2), score))
        return sorted(res, key=lambda x: -x[1])

    def read(self, plate_bgr: np.ndarray) -> tuple[str, float]:
        g = cv2.cvtColor(plate_bgr, cv2.COLOR_BGR2GRAY) if plate_bgr.ndim == 3 else plate_bgr
        g = cv2.resize(g, (self.ocr_w, self.ocr_h), interpolation=cv2.INTER_LINEAR)
        out = self.ocr.run(None, {self.ocr_in: g[None, :, :, None].astype(np.uint8)})[0]
        probs = np.asarray(out, np.float32).reshape(-1, len(ALPHABET))
        idx = probs.argmax(1)
        conf = probs.max(1)
        chars = [ALPHABET[i] for i in idx]
        keep = [k for k, c in enumerate(chars) if c != PAD]
        text = "".join(chars[k] for k in keep)
        score = float(np.mean(conf[keep])) if keep else 0.0
        return text, score


class PlateReader:
    """Arbeitet eine Warteschlange von Fahrzeug-Lesungen ab (alle Kameras)."""

    MAX_TRIES = 15

    def __init__(self, models: Path, device: str, gpu_id: int, cfg) -> None:
        self.models = PlateModels(models, device, gpu_id)
        self.cfg = cfg
        self.provider = self.models.det.get_providers()[0]
        self.q: "queue.Queue[tuple]" = queue.Queue(maxsize=16)
        self._main: dict[str, tuple[float, np.ndarray]] = {}
        self.reads = 0
        threading.Thread(target=self._loop, name="plates", daemon=True).start()

    def wants(self, t, ts: float) -> bool:
        if t.group != "vehicle" or not t.confirmed or t.misses or t.plate_tries >= self.MAX_TRIES:
            return False
        if t.plate and t.plate_score >= 0.92:
            return False
        return ts - t.last_plate_ts >= 0.7

    def submit(self, worker, t, frame: np.ndarray, ts: float) -> None:
        t.last_plate_ts = ts
        t.plate_tries += 1
        try:
            self.q.put_nowait((worker, t, frame, tuple(t.box)))
        except queue.Full:
            pass

    # ------------------------------------------------------------------ Hochauflösendes Bild
    def _main_frame(self, worker) -> np.ndarray | None:
        cid = worker.cam.id
        now = time.time()
        hit = self._main.get(cid)
        if hit and now - hit[0] < 0.6:
            return hit[1]
        try:
            import httpx
            r = httpx.get("http://127.0.0.1:1984/go2rtc/api/frame.jpeg", params={"src": cid}, timeout=4)
            if r.status_code != 200:
                return None
            img = cv2.imdecode(np.frombuffer(r.content, np.uint8), cv2.IMREAD_COLOR)
        except Exception:
            return None
        if img is not None:
            self._main[cid] = (now, img)
        return img

    def _loop(self) -> None:
        while True:
            worker, t, frame, box = self.q.get()
            try:
                self._process(worker, t, frame, box)
            except Exception:
                log.exception("Kennzeichen")

    def _process(self, worker, t, frame: np.ndarray, box) -> None:
        img, scale = frame, 1.0
        cam = worker.cam
        if frame.shape[1] < 1600 and cam.sub and cam.detect.stream == "sub":
            big = self._main_frame(worker)
            if big is not None and big.shape[1] > frame.shape[1]:
                img, scale = big, big.shape[1] / frame.shape[1]
        H, W = img.shape[:2]
        x1, y1, x2, y2 = [v * scale for v in box]
        mx, my = (x2 - x1) * 0.12, (y2 - y1) * 0.12      # Rand, falls sich das Fahrzeug bewegt hat
        X1, Y1 = int(max(0, x1 - mx)), int(max(0, y1 - my))
        X2, Y2 = int(min(W, x2 + mx)), int(min(H, y2 + my))
        crop = img[Y1:Y2, X1:X2]
        if crop.size == 0 or min(crop.shape[:2]) < 24:
            return
        plates = self.models.detect(crop)
        if not plates:
            return
        (px1, py1, px2, py2), dscore = plates[0]
        # etwas Rand um das Kennzeichen hilft der Texterkennung
        pw, ph = px2 - px1, py2 - py1
        pc = crop[max(0, py1 - int(ph * 0.08)):py2 + int(ph * 0.08), max(0, px1 - int(pw * 0.04)):px2 + int(pw * 0.04)]
        text, score = self.models.read(pc)
        self.reads += 1
        if len(text) < 4:
            return
        t.plate_reads.append((text, score))
        self._decide(t)

    def _decide(self, t) -> None:
        good = [(s, c) for s, c in t.plate_reads if c >= self.cfg.min_score]
        if not good:
            return
        votes: dict[str, list[float]] = {}
        for s, c in good:
            votes.setdefault(s, []).append(c)
        text, cs = max(votes.items(), key=lambda kv: (len(kv[1]), max(kv[1])))
        best = max(cs)
        if len(cs) >= 2 or best >= 0.9:
            score = min(0.99, best + 0.03 * (len(cs) - 1))
            if text != t.plate or score > t.plate_score:
                t.plate, t.plate_score = text, score
