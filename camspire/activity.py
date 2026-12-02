"""Aktivitäts-Protokoll für die Zeitachse: Bewegungsstärke je Kamera in 10-Sekunden-Schritten.

Die gelben Balken im Verlauf (je breiter, desto mehr los) kommen von hier. Der Kamera-Worker meldet jedes
ausgewertete Bild; gespeichert wird je Zeitschritt der höchste Bewegungsanteil und die Zahl der Objekte.
"""
from __future__ import annotations

import logging
import threading
import time

log = logging.getLogger("camspire.activity")
BUCKET = 10          # Sekunden je Eintrag
KEEP_DAYS = 60


class ActivityLog:
    def __init__(self, db) -> None:
        self.db = db
        self.cur: dict[str, list] = {}           # Kamera -> [bucket, motion_max, objects_max]
        self.pending: list[tuple] = []
        self.lock = threading.Lock()
        db.execute("""CREATE TABLE IF NOT EXISTS activity (
            camera TEXT NOT NULL, ts INTEGER NOT NULL, motion REAL NOT NULL, objects INTEGER NOT NULL DEFAULT 0,
            PRIMARY KEY (camera, ts)) WITHOUT ROWID""")
        threading.Thread(target=self._loop, name="activity", daemon=True).start()

    def add(self, cam: str, ts: float, motion: float, objects: int) -> None:
        b = int(ts // BUCKET * BUCKET)
        with self.lock:
            c = self.cur.get(cam)
            if c is None or c[0] != b:
                if c is not None:
                    self.pending.append((cam, c[0], round(c[1], 4), c[2]))
                self.cur[cam] = [b, motion, objects]
            else:
                if motion > c[1]:
                    c[1] = motion
                if objects > c[2]:
                    c[2] = objects

    def _flush(self) -> None:
        with self.lock:
            rows, self.pending = self.pending, []
        if rows:
            self.db.executemany("INSERT OR REPLACE INTO activity (camera, ts, motion, objects) VALUES (?,?,?,?)", rows)

    def _loop(self) -> None:
        last_clean = 0.0
        while True:
            time.sleep(20)
            try:
                self._flush()
                if time.time() - last_clean > 6 * 3600:
                    last_clean = time.time()
                    self.db.execute("DELETE FROM activity WHERE ts<?", (time.time() - KEEP_DAYS * 86400,))
            except Exception:
                log.exception("Aktivität speichern")

    def query(self, cam: str, start: float, end: float, step: int) -> list[list]:
        """[[ts, motion, objects], …] – bei großen Zeiträumen zu größeren Schritten zusammengefasst."""
        step = max(BUCKET, int(step // BUCKET * BUCKET))
        rows = self.db.query("SELECT (ts / ?) * ? AS t, MAX(motion) AS m, MAX(objects) AS o FROM activity "
                             "WHERE camera=? AND ts>=? AND ts<? GROUP BY t ORDER BY t",
                             (step, step, cam, int(start) - step, int(end) + step))
        out = [[r["t"], r["m"], r["o"]] for r in rows]
        with self.lock:                                  # laufender Schritt (noch nicht gespeichert)
            c = self.cur.get(cam)
            pend = [p for p in self.pending if p[0] == cam]
        for p in pend:
            out.append([p[1] // step * step, p[2], p[3]])
        if c and start - step <= c[0] <= end + step:
            out.append([c[0] // step * step, round(c[1], 4), c[2]])
        return out
