"""Trainingsdaten: Bilder sammeln, Objekte einrahmen und benennen, als Datensatz exportieren.

Jedes Bild bekommt Rahmen (normiert 0…1) mit Bezeichnung. Ein Rahmen kann als Fehlalarm markiert werden
(„hier ist KEIN solches Objekt“) oder als schwierig (kaum zu erkennen). Nur bestätigte Bilder kommen in den
Export. Der Export ist ein YOLO-Datensatz (images/, labels/, data.yaml), mit dem sich ein eigenes Modell
nachtrainieren lässt.
"""
from __future__ import annotations

import io
import json
import logging
import time
import uuid
import zipfile
from pathlib import Path

import cv2
import numpy as np

log = logging.getLogger("camspire.training")

SCHEMA = """
CREATE TABLE IF NOT EXISTS training_images (
    id TEXT PRIMARY KEY,
    camera TEXT,
    created REAL,
    source TEXT,
    event_id TEXT,
    path TEXT,
    width INTEGER,
    height INTEGER,
    boxes TEXT DEFAULT '[]',
    verified INTEGER DEFAULT 0,
    updated REAL
);
CREATE INDEX IF NOT EXISTS idx_training_cam ON training_images(camera, created);
"""

EXTRA_LABELS = ["package", "license_plate", "face"]


class Training:
    def __init__(self, ctx) -> None:
        self.ctx = ctx
        self.dir = Path(ctx.paths.media) / "training"
        self.dir.mkdir(parents=True, exist_ok=True)
        for stmt in SCHEMA.strip().split(";"):
            if stmt.strip():
                ctx.db.execute(stmt)

    # ------------------------------------------------------------------ Bezeichnungen
    def labels(self) -> list[str]:
        track = list(self.ctx.cfg.objects.track or [])
        return track + [l for l in EXTRA_LABELS if l not in track]

    # ------------------------------------------------------------------ Bilder hinzufügen
    def _suggest(self, img: np.ndarray) -> list[dict]:
        """Vorschläge der Objekterkennung als Startpunkt (vom Menschen zu prüfen)."""
        det = getattr(self.ctx, "detector", None)
        if det is None:
            return []
        H, W = img.shape[:2]
        wanted = set(self.labels())
        try:
            dets = det.detect(img, 0.35)
        except Exception:
            log.exception("Vorschläge")
            return []
        out = []
        for d in dets:
            if d.label not in wanted:
                continue
            x1, y1, x2, y2 = d.box
            out.append({"label": d.label, "box": [round(max(0, x1) / W, 4), round(max(0, y1) / H, 4),
                                                  round(min(W, x2) / W, 4), round(min(H, y2) / H, 4)],
                        "suggested": True, "score": round(float(d.score), 2)})
        return out

    def add_image(self, img: np.ndarray, camera: str, source: str, event_id: str | None = None) -> dict:
        tid = f"{int(time.time())}-{uuid.uuid4().hex[:6]}"
        H, W = img.shape[:2]
        rel = f"training/{camera}/{tid}.jpg"
        out = Path(self.ctx.paths.media) / rel
        out.parent.mkdir(parents=True, exist_ok=True)
        cv2.imwrite(str(out), img, [cv2.IMWRITE_JPEG_QUALITY, 92])
        boxes = self._suggest(img)
        self.ctx.db.execute(
            "INSERT INTO training_images(id, camera, created, source, event_id, path, width, height, boxes, verified, updated)"
            " VALUES(?,?,?,?,?,?,?,?,?,0,?)",
            (tid, camera, time.time(), source, event_id, rel, W, H, json.dumps(boxes), time.time()))
        return self.get(tid)

    def add_from_event(self, eid: str) -> dict:
        ev = self.ctx.db.one("SELECT * FROM events WHERE id=?", (eid,))
        if not ev or not ev.get("snapshot"):
            raise ValueError("Ereignis ohne Bild")
        dup = self.ctx.db.one("SELECT id FROM training_images WHERE event_id=?", (eid,))
        if dup:
            return self.get(dup["id"])
        img = cv2.imread(str(Path(self.ctx.paths.media) / ev["snapshot"]))
        if img is None:
            raise ValueError("Bild nicht lesbar")
        return self.add_image(img, ev["camera"], "event", eid)

    def add_from_camera(self, cid: str) -> dict:
        w = self.ctx.workers.get(cid)
        frame = w.latest_frame() if w else None
        if frame is None:
            raise ValueError("Kein aktuelles Bild")
        return self.add_image(frame, cid, "camera")

    # ------------------------------------------------------------------ Lesen / Ändern
    def _out(self, r: dict) -> dict:
        r = dict(r)
        r["boxes"] = json.loads(r.get("boxes") or "[]")
        r["url"] = f"/api/training/images/{r['id']}.jpg"
        r["verified"] = bool(r.get("verified"))
        return r

    def get(self, tid: str) -> dict | None:
        r = self.ctx.db.one("SELECT * FROM training_images WHERE id=?", (tid,))
        return self._out(r) if r else None

    def list(self, camera: str | None = None, state: str = "all", limit: int = 500) -> list[dict]:
        sql, args = "SELECT * FROM training_images WHERE 1=1", []
        if camera:
            sql += " AND camera=?"
            args.append(camera)
        if state == "open":
            sql += " AND verified=0"
        elif state == "done":
            sql += " AND verified=1"
        sql += " ORDER BY created DESC LIMIT ?"
        args.append(limit)
        return [self._out(r) for r in self.ctx.db.query(sql, args)]

    def stats(self) -> dict:
        rows = self.ctx.db.query("SELECT boxes, verified FROM training_images")
        per: dict[str, int] = {}
        fp = 0
        for r in rows:
            if not r["verified"]:
                continue
            for b in json.loads(r["boxes"] or "[]"):
                if b.get("fp"):
                    fp += 1
                else:
                    per[b["label"]] = per.get(b["label"], 0) + 1
        return {"images": len(rows), "verified": sum(1 for r in rows if r["verified"]), "labels": per, "false_positives": fp}

    def save(self, tid: str, boxes: list[dict], verified: bool) -> dict:
        clean = []
        for b in boxes:
            x1, y1, x2, y2 = [min(1.0, max(0.0, float(v))) for v in b["box"]]
            if x2 - x1 < 0.003 or y2 - y1 < 0.003:
                continue
            clean.append({"label": str(b["label"]), "box": [round(min(x1, x2), 4), round(min(y1, y2), 4),
                                                             round(max(x1, x2), 4), round(max(y1, y2), 4)],
                          "fp": bool(b.get("fp")), "difficult": bool(b.get("difficult"))})
        self.ctx.db.execute("UPDATE training_images SET boxes=?, verified=?, updated=? WHERE id=?",
                            (json.dumps(clean), 1 if verified else 0, time.time(), tid))
        return self.get(tid)

    def delete(self, tid: str) -> None:
        r = self.ctx.db.one("SELECT path FROM training_images WHERE id=?", (tid,))
        if r:
            (Path(self.ctx.paths.media) / r["path"]).unlink(missing_ok=True)
        self.ctx.db.execute("DELETE FROM training_images WHERE id=?", (tid,))

    def file(self, tid: str) -> Path | None:
        r = self.ctx.db.one("SELECT path FROM training_images WHERE id=?", (tid,))
        if not r:
            return None
        p = Path(self.ctx.paths.media) / r["path"]
        return p if p.exists() else None

    # ------------------------------------------------------------------ Export
    def export_yolo(self) -> bytes:
        rows = self.ctx.db.query("SELECT * FROM training_images WHERE verified=1 ORDER BY created")
        names = self.labels()
        idx = {n: i for i, n in enumerate(names)}
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
            n = 0
            for i, r in enumerate(rows):
                p = Path(self.ctx.paths.media) / r["path"]
                if not p.exists():
                    continue
                split = "val" if i % 10 == 9 else "train"          # jedes 10. Bild zur Kontrolle
                lines = []
                for b in json.loads(r["boxes"] or "[]"):
                    if b.get("fp") or b["label"] not in idx:
                        continue                                    # Fehlalarm = Hintergrund (kein Rahmen)
                    x1, y1, x2, y2 = b["box"]
                    lines.append(f"{idx[b['label']]} {(x1 + x2) / 2:.6f} {(y1 + y2) / 2:.6f} {x2 - x1:.6f} {y2 - y1:.6f}")
                z.write(p, f"images/{split}/{r['id']}.jpg")
                z.writestr(f"labels/{split}/{r['id']}.txt", "\n".join(lines) + ("\n" if lines else ""))
                n += 1
            z.writestr("data.yaml", "path: .\ntrain: images/train\nval: images/val\nnames:\n"
                       + "".join(f"  {i}: {nm}\n" for i, nm in enumerate(names)))
            z.writestr("LIESMICH.txt",
                       f"CamSpire-Trainingsdaten – {n} bestätigte Bilder\n\n"
                       "Format: YOLO (eine .txt pro Bild: Klasse x_mitte y_mitte breite höhe, alles 0..1).\n"
                       "Bilder ohne Rahmen sind Hintergrund (enthalten nichts Gesuchtes) – sie helfen gegen Fehlalarme.\n\n"
                       "Nachtrainieren z. B. mit Ultralytics:\n"
                       "  yolo detect train data=data.yaml model=yolo11m.pt epochs=50 imgsz=640\n"
                       "  yolo export model=runs/detect/train/weights/best.pt format=onnx\n")
        return buf.getvalue()
