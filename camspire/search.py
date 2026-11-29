"""Freitextsuche über Ereignisse („roter Transporter“, „Person mit Rucksack“, „Hund im Garten“).

Jedes Ereignisbild (Ausschnitt ums Objekt) bekommt ein CLIP-Bild-Embedding (GPU). Eine Suche wird mit
einem mehrsprachigen Text-Encoder in denselben Raum übersetzt und per Kosinus verglichen.
Namen erkannter Personen und Kennzeichen werden zusätzlich als Text gefunden.
"""
from __future__ import annotations

import logging
import queue
import threading
import time
from pathlib import Path

import cv2
import numpy as np

from .db import Database
from .runtime import create_session

log = logging.getLogger("camspire.search")

SCHEMA = """
CREATE TABLE IF NOT EXISTS embeddings (
    event_id TEXT PRIMARY KEY,
    emb BLOB NOT NULL
);
"""
MEAN = np.array([0.48145466, 0.4578275, 0.40821073], np.float32)
STD = np.array([0.26862954, 0.26130258, 0.27577711], np.float32)


def available(models: Path) -> bool:
    return all((models / f).exists() for f in ("clip_vision.onnx", "clip_text.onnx", "clip_tokenizer.json"))


class Search:
    def __init__(self, models: Path, media: Path, db: Database, device: str, gpu_id: int) -> None:
        from tokenizers import Tokenizer
        self.media, self.db = media, db
        self.db.conn.executescript(SCHEMA)
        self.vision = create_session(str(models / "clip_vision.onnx"), device, gpu_id)
        self.provider = self.vision.get_providers()[0]
        self.text = create_session(str(models / "clip_text.onnx"), "cpu", 0)
        self.tok = Tokenizer.from_file(str(models / "clip_tokenizer.json"))
        self.tok.enable_truncation(64)
        self.q: "queue.Queue[str]" = queue.Queue(maxsize=2000)
        self.lock = threading.Lock()
        self._ids: list[str] = []
        self._mat = np.zeros((0, 512), np.float32)
        self._loaded = False
        self.indexed = 0
        threading.Thread(target=self._loop, name="search", daemon=True).start()
        threading.Thread(target=self._backfill_loop, name="search-backfill", daemon=True).start()

    # ------------------------------------------------------------------ Embeddings
    def _prep(self, img: np.ndarray) -> np.ndarray:
        h, w = img.shape[:2]
        s = 224 / min(h, w)
        img = cv2.resize(img, (max(224, round(w * s)), max(224, round(h * s))), interpolation=cv2.INTER_CUBIC)
        h, w = img.shape[:2]
        y, x = (h - 224) // 2, (w - 224) // 2
        img = img[y:y + 224, x:x + 224, ::-1].astype(np.float32) / 255.0
        return ((img - MEAN) / STD).transpose(2, 0, 1)

    def embed_images(self, imgs: list[np.ndarray]) -> np.ndarray:
        blob = np.stack([self._prep(i) for i in imgs]).astype(np.float32)
        return self.vision.run(None, {"pixel_values": blob})[0]

    def embed_text(self, s: str) -> np.ndarray:
        e = self.tok.encode(s)
        ids = np.array([e.ids], np.int64)
        mask = np.array([e.attention_mask], np.int64)
        v = self.text.run(None, {"input_ids": ids, "attention_mask": mask})[0][0]
        return v / max(1e-9, float(np.linalg.norm(v)))

    def submit(self, ev: dict) -> None:
        if ev.get("thumb"):
            try:
                self.q.put_nowait(ev["id"])
            except queue.Full:
                pass

    def _image_for(self, eid: str) -> np.ndarray | None:
        r = self.db.one("SELECT thumb, snapshot FROM events WHERE id=?", (eid,))
        if not r:
            return None
        for k in ("thumb", "snapshot"):
            if r.get(k):
                p = self.media / r[k]
                if p.exists():
                    img = cv2.imread(str(p))
                    if img is not None:
                        return img
        return None

    def _index(self, ids: list[str]) -> None:
        pairs = [(i, self._image_for(i)) for i in ids]
        pairs = [(i, im) for i, im in pairs if im is not None]
        if not pairs:
            return
        embs = self.embed_images([im for _, im in pairs])
        for (eid, _), e in zip(pairs, embs):
            self.db.execute("INSERT OR REPLACE INTO embeddings (event_id, emb) VALUES (?, ?)",
                            (eid, e.astype(np.float16).tobytes()))
        with self.lock:
            if self._loaded:
                known = set(self._ids)
                new = [(eid, e) for (eid, _), e in zip(pairs, embs) if eid not in known]
                if new:
                    self._ids += [n[0] for n in new]
                    self._mat = np.vstack([self._mat, np.stack([n[1] for n in new]).astype(np.float32)])
        self.indexed += len(pairs)

    def _loop(self) -> None:
        while True:
            eid = self.q.get()
            time.sleep(1.0)   # Thumbnail ist gerade erst geschrieben worden
            batch = [eid]
            while len(batch) < 16:
                try:
                    batch.append(self.q.get_nowait())
                except queue.Empty:
                    break
            try:
                self._index(batch)
            except Exception:
                log.exception("Suche: Bild-Index")

    def _backfill_loop(self) -> None:
        """Ältere Ereignisse nachträglich erfassen und Einträge gelöschter Ereignisse entfernen."""
        time.sleep(20)
        while True:
            try:
                self.db.execute("DELETE FROM embeddings WHERE event_id NOT IN (SELECT id FROM events)")
                with self.lock:
                    self._loaded = False       # beim nächsten Suchen neu laden
                total = 0
                while True:
                    rows = self.db.query("SELECT id FROM events WHERE thumb IS NOT NULL AND end_ts IS NOT NULL AND id NOT IN "
                                         "(SELECT event_id FROM embeddings) ORDER BY start_ts DESC LIMIT 32")
                    if not rows:
                        break
                    before = self.indexed
                    self._index([r["id"] for r in rows])
                    if self.indexed == before:   # Bilder fehlen – leere Einträge vermeiden Endlosschleife
                        for r in rows:
                            self.db.execute("INSERT OR IGNORE INTO embeddings (event_id, emb) VALUES (?, ?)", (r["id"], b""))
                    total += len(rows)
                    time.sleep(0.3)
                if total:
                    log.info("Suche: %d ältere Ereignisse erfasst", total)
            except Exception:
                log.exception("Suche: Nacherfassung")
            time.sleep(3600)

    def _matrix(self) -> tuple[list[str], np.ndarray]:
        with self.lock:
            if not self._loaded:
                rows = self.db.query("SELECT event_id, emb FROM embeddings WHERE length(emb)=1024")
                self._ids = [r["event_id"] for r in rows]
                self._mat = (np.stack([np.frombuffer(r["emb"], np.float16) for r in rows]).astype(np.float32)
                             if rows else np.zeros((0, 512), np.float32))
                self._loaded = True
            return self._ids, self._mat

    # ------------------------------------------------------------------ Suchen
    def search(self, q: str, allowed: set[str] | None = None, limit: int = 60) -> list[tuple[str, float]]:
        ids, mat = self._matrix()
        if not len(ids):
            return []
        v = self.embed_text(q)
        scores = mat @ v
        order = np.argsort(-scores)[: max(limit * 4, 200)]
        if not len(order):
            return []
        top = float(scores[order[0]])
        cut = max(0.15, top - 0.08)        # nur die wirklich passenden Treffer
        out: list[tuple[str, float]] = []
        for i in order:
            s = float(scores[i])
            if s < cut:
                break
            out.append((ids[i], s))
        return out

    def stats(self) -> dict:
        r = self.db.one("SELECT COUNT(*) AS n FROM embeddings WHERE length(emb)=1024")
        return {"provider": self.provider, "indexed": r["n"] if r else 0}
