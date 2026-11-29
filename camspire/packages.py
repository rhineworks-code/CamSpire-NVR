"""Paket-Erkennung in „Paket-Zonen“ (z. B. vor der Haustür).

Ein normales Objekt-Modell kennt keine Pakete. Deshalb:
1. Für jede Paket-Zone wird ein Referenzbild der leeren Fläche gehalten (passt sich langsam an Licht an).
2. Nachdem eine Person/ein Fahrzeug in der Nähe war, wird die Zone mit der Referenz verglichen.
   Ein neues, liegen bleibendes Objekt wird ausgeschnitten.
3. Die KI-Bildbeschreibung (CLIP, dieselbe wie für die Suche) entscheidet: Paket/Karton/Tüte – oder etwas anderes.
4. Liegt ein Paket, wird regelmäßig geprüft, ob es noch da ist → „Paket wurde weggenommen“.
"""
from __future__ import annotations

import logging
import queue
import threading
import time
from dataclasses import dataclass, field

import cv2
import numpy as np

log = logging.getLogger("camspire.packages")

POS = ["a photo of a cardboard box", "a photo of a parcel on the ground", "a photo of a delivery package",
       "a photo of a padded envelope", "a photo of a plastic shipping bag", "a photo of a shopping bag"]
NEG = ["a photo of an empty floor", "a photo of a doormat", "a photo of a front door", "a photo of a person",
       "a photo of a shadow", "a photo of grass", "a photo of a flower pot", "a photo of shoes",
       "a photo of a car", "a photo of a cat", "a photo of a dog", "a photo of paving stones", "a photo of leaves"]

CHECK_EVERY = 4.0          # Sekunden zwischen zwei Prüfungen
NEAR_WINDOW = 180.0        # so lange nach einer Person/einem Fahrzeug wird nach neuen Paketen gesucht
PRESENT_CHECK = 20.0       # liegt ein Paket: so oft prüfen, ob es noch da ist


@dataclass
class ZoneState:
    name: str
    poly: np.ndarray                      # Pixel-Polygon
    rect: tuple[int, int, int, int]       # Begrenzungsrechteck
    mask: np.ndarray                      # Maske im Rechteck
    ref: np.ndarray | None = None         # Referenz (float32, Graustufen, normiert)
    cand: tuple | None = None             # (Box, Anzahl Bestätigungen)
    not_pkg: int = 0
    package: dict | None = None           # {box, since, emb, eid}
    gone: int = 0
    last_check: float = 0.0
    last_present_check: float = 0.0
    last_near: float = 0.0
    last_near_name: str | None = None
    history: list = field(default_factory=list)


def _norm(img: np.ndarray) -> np.ndarray:
    """Weichgezeichnet, je Farbkanal auf gleiche Helligkeit gebracht (Licht schwankt)."""
    g = cv2.GaussianBlur(img, (5, 5), 0).astype(np.float32)
    return g - g.reshape(-1, g.shape[-1]).mean(0) + 128.0


def _diff(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    """Größter Unterschied über die Farbkanäle (Karton auf grauem Boden fällt in Farbe auf, nicht in Helligkeit)."""
    return np.abs(a - b).max(axis=-1)


def _iou(a, b) -> float:
    ix = max(0, min(a[2], b[2]) - max(a[0], b[0]))
    iy = max(0, min(a[3], b[3]) - max(a[1], b[1]))
    i = ix * iy
    u = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - i
    return i / u if u > 0 else 0.0


class Classifier:
    """CLIP-Nullschuss-Klassifikation: Wahrscheinlichkeit „Paket“."""

    def __init__(self, search) -> None:
        self.search = search
        self.t_pos = np.stack([search.embed_text(t) for t in POS])
        self.t_neg = np.stack([search.embed_text(t) for t in NEG])

    def embed(self, img: np.ndarray) -> np.ndarray:
        e = self.search.embed_images([img])[0]
        return e / max(1e-9, float(np.linalg.norm(e)))

    def prob(self, emb: np.ndarray) -> float:
        logits = np.concatenate([self.t_pos @ emb, self.t_neg @ emb]) * 100.0
        p = np.exp(logits - logits.max())
        p /= p.sum()
        return float(p[: len(POS)].sum())


class PackageWatcher:
    """Eine Instanz für alle Kameras; Prüfungen laufen in einem eigenen Thread."""

    def __init__(self, ctx, classifier=None) -> None:
        self.ctx = ctx
        self._clf = classifier
        self.zones: dict[str, dict[str, ZoneState]] = {}
        self.q: "queue.Queue[tuple]" = queue.Queue(maxsize=8)
        self.lock = threading.Lock()
        threading.Thread(target=self._loop, name="packages", daemon=True).start()

    @property
    def clf(self):
        if self._clf is None and self.ctx.search:
            self._clf = Classifier(self.ctx.search)
        return self._clf

    def status(self) -> dict:
        with self.lock:
            return {cid: {z: bool(st.package) for z, st in zs.items()} for cid, zs in self.zones.items()}

    # ------------------------------------------------------------------ Aufruf aus der Kamera-Pipeline
    def feed(self, worker, frame: np.ndarray, tracks, ts: float) -> None:
        cam = worker.cam
        zones = {n: z for n, z in cam.zones.items() if z.packages and len(z.points) >= 3}
        if not zones:
            return
        H, W = frame.shape[:2]
        with self.lock:
            states = self.zones.setdefault(cam.id, {})
            for n in list(states):
                if n not in zones:
                    states.pop(n)
            for n, z in zones.items():
                st = states.get(n)
                pts = np.array([[x * W, y * H] for x, y in z.points], np.float32)
                if st is None or not np.allclose(st.poly, pts):
                    x1, y1 = int(max(0, pts[:, 0].min())), int(max(0, pts[:, 1].min()))
                    x2, y2 = int(min(W, pts[:, 0].max())), int(min(H, pts[:, 1].max()))
                    mask = np.zeros((y2 - y1, x2 - x1), np.uint8)
                    cv2.fillPoly(mask, [(pts - [x1, y1]).astype(np.int32)], 255)
                    st = states[n] = ZoneState(n, pts, (x1, y1, x2, y2), mask)
        for st in states.values():
            busy = False
            x1, y1, x2, y2 = st.rect
            mx, my = (x2 - x1) * 0.5, (y2 - y1) * 0.5
            for t in tracks:
                if not t.confirmed or t.group not in ("person", "vehicle"):
                    continue
                cx, cy = (t.box[0] + t.box[2]) / 2, t.box[3]
                if x1 - mx <= cx <= x2 + mx and y1 - my <= cy <= y2 + my:
                    st.last_near = ts
                    if t.face and t.face.person_id:
                        st.last_near_name = t.face.name
                    # liegt die Person/das Fahrzeug in der Zone, gibt es nichts Sinnvolles zu vergleichen
                    bx = t.box
                    if _iou((x1, y1, x2, y2), bx) > 0 or (x1 <= cx <= x2 and y1 <= cy <= y2):
                        busy = True
            if busy:
                continue
            due = ts - st.last_check >= CHECK_EVERY
            if due:
                st.last_check = ts
                try:
                    self.q.put_nowait((worker.cam.id, st.name, frame.copy(), ts))
                except queue.Full:
                    pass

    # ------------------------------------------------------------------ Auswertung
    def _loop(self) -> None:
        while True:
            cid, zname, frame, ts = self.q.get()
            st = self.zones.get(cid, {}).get(zname)
            if st is None:
                continue
            try:
                self.check(cid, st, frame, ts)
            except Exception:
                log.exception("Paket-Erkennung")

    def _blobs(self, st: ZoneState, cur: np.ndarray) -> tuple[list, float]:
        diff = _diff(cur, st.ref)
        th = ((diff > 24) & (st.mask > 0)).astype(np.uint8) * 255
        th = cv2.morphologyEx(th, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
        th = cv2.morphologyEx(th, cv2.MORPH_CLOSE, np.ones((9, 9), np.uint8))
        area = float(st.mask.sum() / 255) or 1.0
        changed = float(th.sum() / 255) / area
        cnts, _ = cv2.findContours(th, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        blobs = []
        for c in cnts:
            a = cv2.contourArea(c)
            if a < area * 0.004 or a > area * 0.6:
                continue
            x, y, w, h = cv2.boundingRect(c)
            if w < 12 or h < 12:
                continue
            blobs.append(((x, y, x + w, y + h), a))
        blobs.sort(key=lambda b: -b[1])
        return blobs, changed

    def _crop(self, frame: np.ndarray, st: ZoneState, box, pad: float = 0.35) -> tuple[np.ndarray, tuple]:
        x1, y1 = st.rect[:2]
        bx1, by1, bx2, by2 = box
        w, h = bx2 - bx1, by2 - by1
        H, W = frame.shape[:2]
        X1, Y1 = int(max(0, x1 + bx1 - w * pad)), int(max(0, y1 + by1 - h * pad))
        X2, Y2 = int(min(W, x1 + bx2 + w * pad)), int(min(H, y1 + by2 + h * pad))
        return frame[Y1:Y2, X1:X2], (X1, Y1, X2, Y2)

    def check(self, cid: str, st: ZoneState, frame: np.ndarray, ts: float) -> None:
        x1, y1, x2, y2 = st.rect
        cur = _norm(frame[y1:y2, x1:x2])
        if st.ref is None or st.ref.shape != cur.shape:
            st.ref = cur
            return
        blobs, changed = self._blobs(st, cur)
        if st.package:
            self._check_present(cid, st, frame, cur, ts)
            return
        if changed > 0.55:                 # Licht hat sich stark geändert (Tag/Nacht, Wolke) -> neu lernen
            st.ref, st.cand = cur, None
            return
        if not blobs:
            st.ref = st.ref * 0.85 + cur * 0.15     # langsam an Licht anpassen
            st.cand, st.not_pkg = None, 0
            return
        box = blobs[0][0]
        if ts - st.last_near > NEAR_WINDOW:
            # Niemand war in der Nähe: Veränderung ohne Zusteller (Schatten, Laub) -> einlernen
            st.ref = st.ref * 0.6 + cur * 0.4
            st.cand = None
            return
        if st.cand and _iou(st.cand[0], box) > 0.4:
            st.cand = (box, st.cand[1] + 1)
        else:
            st.cand = (box, 1)
            return
        if st.cand[1] < 2:
            return
        clf = self.clf
        if clf is None:
            return
        crop, abs_box = self._crop(frame, st, box)
        if crop.size == 0:
            return
        emb = clf.embed(crop)
        p = clf.prob(emb)
        log.debug("[%s/%s] Kandidat %s – Paket %.0f %%", cid, st.name, box, p * 100)
        if p >= 0.55:
            st.package = {"box": box, "abs": abs_box, "since": ts, "emb": emb, "p": p}
            st.gone, st.cand, st.not_pkg = 0, None, 0
            st.last_present_check = ts
            self._report(cid, st, frame, ts, "package", abs_box, st.last_near_name)
        else:
            st.not_pkg += 1
            if st.not_pkg >= 3:                       # liegt da, ist aber kein Paket -> zum Hintergrund
                st.ref, st.cand, st.not_pkg = cur, None, 0

    def _check_present(self, cid: str, st: ZoneState, frame: np.ndarray, cur: np.ndarray, ts: float) -> None:
        if ts - st.last_present_check < PRESENT_CHECK and ts - st.last_near > 3:
            return
        st.last_present_check = ts
        pk = st.package
        bx1, by1, bx2, by2 = pk["box"]
        region_cur = cur[by1:by2, bx1:bx2]
        region_ref = st.ref[by1:by2, bx1:bx2]
        if region_cur.size == 0:
            return
        back_to_empty = float((_diff(region_cur, region_ref) > 24).mean()) < 0.12
        clf = self.clf
        not_pkg = False
        if clf is not None:
            crop, _ = self._crop(frame, st, pk["box"])
            if crop.size:
                e = clf.embed(crop)
                not_pkg = clf.prob(e) < 0.25 and float(e @ pk["emb"]) < 0.8
        if back_to_empty or not_pkg:
            st.gone += 1
        else:
            st.gone = 0
        if st.gone >= 2:
            who = st.last_near_name if ts - st.last_near < 120 else None
            self._report(cid, st, frame, ts, "package_taken", pk["abs"], who)
            st.package, st.gone, st.cand = None, 0, None
            if back_to_empty:
                st.ref = st.ref * 0.5 + cur * 0.5
            else:
                st.ref = cur

    def _report(self, cid: str, st: ZoneState, frame: np.ndarray, ts: float, label: str, box, who) -> None:
        log.info("[%s/%s] %s", cid, st.name, "Paket abgelegt" if label == "package" else "Paket weggenommen")
        ev = self.ctx.events.special(cid, label, "package", frame, ts, box=box, duration=10, sub_label=who,
                                     alerts=[{"kind": label, "name": st.name, "ts": round(ts, 1)}])
        if st.package and label == "package":
            st.package["eid"] = ev["id"]
        if self.ctx.mqtt:
            self.ctx.mqtt.package(cid, st.name, label, bool(st.package) if label == "package" else False, ev)
