"""Tageszusammenfassung: „Was war heute los?“ – die Höhepunkte aller Ereignisse eines Tages als ein Clip.

Je Ereignis ein paar Sekunden rund um den Moment des Snapshots (dazu passt die KI-Beschreibung), einheitlich
1280×720 mit Einblendung (Uhrzeit, Kamera, was, Beschreibung), davor eine Titelkarte. Mehrere Ereignisse derselben
Kamera kurz hintereinander werden zu einem zusammengefasst. Kodiert auf der Grafikkarte (NVENC), sonst auf der CPU. Automatisch abends (summary.time)
und auf Knopfdruck.
"""
from __future__ import annotations

import logging
import shutil
import subprocess
import tempfile
import textwrap
import threading
import time
from datetime import datetime, timedelta
from pathlib import Path

log = logging.getLogger("camspire.summary")

FONT = next((p for p in ("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
                         "/usr/share/fonts/TTF/DejaVuSans-Bold.ttf") if Path(p).exists()), None)
W, H, FPS = 1280, 720, 15
LABEL_DE = {"person": "Person", "car": "Auto", "truck": "LKW", "bus": "Bus", "motorcycle": "Motorrad",
            "bicycle": "Fahrrad", "dog": "Hund", "cat": "Katze", "bird": "Vogel", "doorbell": "Klingel",
            "package": "Paket abgelegt", "package_taken": "Paket weggenommen", "tamper": "Sabotage-Verdacht"}
PRIORITY = {"doorbell": 0, "package": 0, "tamper": 0, "sound": 1}


class Summaries:
    def __init__(self, ctx) -> None:
        self.ctx = ctx
        self.dir = ctx.paths.media / "summaries"
        self.dir.mkdir(parents=True, exist_ok=True)
        self.lock = threading.Lock()
        self.busy: str | None = None
        self.progress = ""
        self._encoder: list[str] | None = None
        threading.Thread(target=self._loop, name="summary", daemon=True).start()

    @property
    def cfg(self):
        return self.ctx.cfg.summary

    # ------------------------------------------------------------------ Liste / Status
    def list(self) -> list[dict]:
        return self.ctx.db.query("SELECT day, created, events, seconds, bytes, error FROM summaries ORDER BY day DESC LIMIT 60")

    def status(self) -> dict:
        return {"busy": self.busy, "progress": self.progress}

    def path(self, day: str) -> Path:
        return self.dir / f"{day}.mp4"

    # ------------------------------------------------------------------ Zeitplan
    def _loop(self) -> None:
        time.sleep(90)
        while True:
            try:
                self._tick()
            except Exception:
                log.exception("Tageszusammenfassung")
            time.sleep(30)

    def _tick(self) -> None:
        c = self.cfg
        now = datetime.now()
        day = now.strftime("%Y-%m-%d")
        if c.enabled and now.strftime("%H:%M") >= c.time:
            row = self.ctx.db.one("SELECT created FROM summaries WHERE day=?", (day,))
            hh, mm = (int(x) for x in c.time.split(":"))
            due = now.replace(hour=hh, minute=mm, second=0, microsecond=0).timestamp()
            if not row or (row["created"] or 0) < due:
                self.build(day, notify=c.push)
        # Aufräumen
        cut = (now - timedelta(days=max(1, c.keep_days))).strftime("%Y-%m-%d")
        for r in self.ctx.db.query("SELECT day FROM summaries WHERE day<?", (cut,)):
            self.path(r["day"]).unlink(missing_ok=True)
            self.path(r["day"]).with_suffix(".jpg").unlink(missing_ok=True)
            self.ctx.db.execute("DELETE FROM summaries WHERE day=?", (r["day"],))

    def start(self, day: str) -> bool:
        if self.busy:
            return False
        threading.Thread(target=self.build, args=(day,), daemon=True).start()
        return True

    # ------------------------------------------------------------------ Erstellen
    def _pick(self, day: str) -> list[dict]:
        c = self.cfg
        t0 = datetime.strptime(day, "%Y-%m-%d").timestamp()
        t1 = t0 + 86400
        rows = self.ctx.db.query("SELECT id, camera, label, grp, start_ts, end_ts, snap_ts, sub_label, description FROM events "
                                 "WHERE start_ts>=? AND start_ts<? ORDER BY start_ts", (t0, t1))
        rows = [r for r in rows if r["grp"] in c.groups or r["label"] in c.groups]
        rows = [r for r in rows if r["camera"] in self.ctx.cfg.cameras]
        rows = self._merge(rows)
        if len(rows) > c.max_events:
            # Wichtiges zuerst (Klingel, Paket, Sabotage, Geräusche, bekannte Personen), Rest gleichmäßig verteilt
            imp = [r for r in rows if r["grp"] in PRIORITY or r["label"] in PRIORITY or r["sub_label"]]
            rest = [r for r in rows if r not in imp]
            keep = imp[: c.max_events]
            free = c.max_events - len(keep)
            if free > 0 and rest:
                step = len(rest) / free
                keep += [rest[int(i * step)] for i in range(free)]
            rows = sorted(keep, key=lambda r: r["start_ts"])
        return rows

    @staticmethod
    def _rank(r: dict) -> tuple:
        return (r["grp"] in PRIORITY or r["label"] in PRIORITY, bool(r["sub_label"]), bool(r["description"]),
                (r["end_ts"] or r["start_ts"]) - r["start_ts"])

    def _merge(self, rows: list[dict]) -> list[dict]:
        """Ereignisse derselben Kamera, die sich überschneiden oder kurz aufeinander folgen (< 15 s), zeigen fast immer
        dasselbe – davon bleibt nur das aussagekräftigste (Klingel/Paket, erkannte Person, Beschreibung, Dauer)."""
        out: list[dict] = []
        last: dict[str, dict] = {}          # Kamera -> zuletzt behaltener Eintrag (mit Gruppen-Ende)
        for r in rows:
            prev = last.get(r["camera"])
            if prev and r["start_ts"] - prev["_end"] < 15:
                prev["_end"] = max(prev["_end"], r["end_ts"] or r["start_ts"])
                if self._rank(r) > self._rank(prev["_row"]):
                    out[prev["_idx"]] = r
                    prev["_row"] = r
                continue
            last[r["camera"]] = {"_end": r["end_ts"] or r["start_ts"], "_row": r, "_idx": len(out)}
            out.append(r)
        return out

    def _window(self, ev: dict) -> tuple[float, float]:
        """Ausschnitt rund um den Snapshot – das Bild, zu dem die Beschreibung und der Name gehören.
        Ältere Ereignisse ohne snap_ts: Mitte des Ereignisses (höchstens 3 s nach Beginn)."""
        n = self.cfg.seconds
        s0, s1 = ev["start_ts"], ev["end_ts"] or ev["start_ts"] + n
        anchor = ev.get("snap_ts") or (s0 + min(3.0, (s1 - s0) / 2))
        start = anchor - n * 0.45
        start = max(start, s0 - 1.0)                 # nicht weit vor dem Ereignis beginnen
        start = min(start, max(s0 - 1.0, s1 - n))    # möglichst nicht über das Ende hinaus
        start = min(start, anchor - 0.5)             # der Snapshot-Moment ist immer im Ausschnitt
        return start, start + n

    def build(self, day: str, notify: bool = False) -> dict:
        with self.lock:
            self.busy, self.progress = day, "Ereignisse sammeln …"
            try:
                return self._build(day, notify)
            except Exception as e:
                log.exception("Tageszusammenfassung %s", day)
                self.ctx.db.execute("INSERT INTO summaries (day, created, events, seconds, bytes, error) VALUES (?,?,?,?,?,?) "
                                    "ON CONFLICT(day) DO UPDATE SET created=excluded.created, error=excluded.error",
                                    (day, time.time(), 0, 0, 0, str(e)[:300]))
                return {"error": str(e)}
            finally:
                self.busy, self.progress = None, ""

    def _build(self, day: str, notify: bool) -> dict:
        from .recorder import query_segments
        evs = self._pick(day)
        tmp = Path(tempfile.mkdtemp(prefix="summary-", dir=str(self.ctx.paths.cache) if self.ctx.paths.cache.exists() else None))
        parts: list[Path] = []
        try:
            title = tmp / "title.mp4"
            when = datetime.strptime(day, "%Y-%m-%d").strftime("%d.%m.%Y")
            self._card(title, f"Was war los am {when}?", f"{len(evs)} Ereignisse" if evs else "Keine Ereignisse mit Aufnahme")
            parts.append(title)
            cams = self.ctx.cfg.cameras
            for i, ev in enumerate(evs):
                self.progress = f"Ereignis {i + 1} von {len(evs)}"
                start, end = self._window(ev)
                segs = query_segments(self.ctx.db, ev["camera"], start - 4, end + 1)
                files = [(s, self.ctx.storage.resolve(s["root"], s["path"])) for s in segs]
                files = [(s, f) for s, f in files if f.exists()]
                if not files:
                    continue
                lst = tmp / f"{i}.txt"
                lst.write_text("".join(f"file '{f.resolve()}'\n" for _, f in files))
                offset = max(0.0, start - files[0][0]["start_ts"])
                what = ev["sub_label"] or LABEL_DE.get(ev["label"], ev["label"])
                if ev["grp"] == "sound":
                    what = f"Geräusch: {ev['sub_label'] or ev['label']}"
                cam = cams[ev["camera"]].name if ev["camera"] in cams else ev["camera"]
                text = f"{time.strftime('%H:%M:%S', time.localtime(ev.get('snap_ts') or ev['start_ts']))}  ·  {cam}  ·  {what}"
                out = tmp / f"{i}.mp4"
                if self._clip(lst, offset, out, text, ev.get("description")):
                    parts.append(out)
            used = len(parts) - 1
            if used == 0 and evs:
                parts[0].unlink(missing_ok=True)
                self._card(title, f"Was war los am {when}?", "Für die Ereignisse gibt es keine Aufnahmen")
            self.progress = "Zusammenfügen …"
            final = self.path(day)
            lst = tmp / "all.txt"
            lst.write_text("".join(f"file '{p.resolve()}'\n" for p in parts))
            tmp_out = tmp / "final.mp4"
            r = subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-nostdin", "-y", "-f", "concat", "-safe", "0",
                                "-i", str(lst), "-c", "copy", "-movflags", "+faststart", str(tmp_out)],
                               capture_output=True, timeout=1800)
            if r.returncode != 0 or not tmp_out.exists():
                raise RuntimeError((r.stderr or b"").decode(errors="ignore")[-300:] or "ffmpeg fehlgeschlagen")
            shutil.move(str(tmp_out), final)
            poster = final.with_suffix(".jpg")
            subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-nostdin", "-y", "-ss", "3.5" if used else "0.5",
                            "-i", str(final), "-frames:v", "1", "-vf", "scale=480:-2", str(poster)], capture_output=True, timeout=60)
            dur = self._duration(final)
            self.ctx.db.execute("INSERT INTO summaries (day, path, created, events, seconds, bytes, error) VALUES (?,?,?,?,?,?,NULL) "
                                "ON CONFLICT(day) DO UPDATE SET path=excluded.path, created=excluded.created, events=excluded.events, "
                                "seconds=excluded.seconds, bytes=excluded.bytes, error=NULL",
                                (day, str(final), time.time(), used, dur, final.stat().st_size))
            log.info("Tageszusammenfassung %s: %d Ereignisse, %.0f s", day, used, dur)
            self.ctx.hub.publish({"type": "summary", "day": day})
            push = getattr(self.ctx, "push", None)
            if notify and push and used:
                push.broadcast({"title": f"🎬 Tageszusammenfassung {when}", "body": f"{used} Ereignisse in {int(dur)} s – tippen zum Ansehen",
                                "tag": "summary", "url": f"/#/events?summary={day}", "channel": "test"}, perm="events", all_cams=True)
            return {"day": day, "events": used, "seconds": dur}
        finally:
            shutil.rmtree(tmp, ignore_errors=True)

    # ------------------------------------------------------------------ ffmpeg
    def _enc(self) -> list[str]:
        if self._encoder is None:
            test = subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "color=s=256x144:d=0.2",
                                   "-c:v", "h264_nvenc", "-f", "null", "-"], capture_output=True, timeout=30)
            self._encoder = (["-c:v", "h264_nvenc", "-preset", "p5", "-rc", "vbr", "-cq", "26", "-g", "30", "-bf", "0"]
                             if test.returncode == 0 else
                             ["-c:v", "libx264", "-preset", "veryfast", "-crf", "26", "-g", "30", "-bf", "0"])
        return self._encoder

    @staticmethod
    def _txt(tmp: Path, name: str, text: str) -> str:
        f = tmp / name
        f.write_text(text)
        return str(f).replace(":", "\\:")

    def _draw(self, tmp: Path, name: str, text: str, y: str, size: int, box: bool = True) -> str:
        if not FONT:
            return ""
        tf = self._txt(tmp, name, text)
        b = ":box=1:boxcolor=black@0.6:boxborderw=12" if box else ""
        return f",drawtext=fontfile={FONT}:textfile={tf}:fontcolor=white:fontsize={size}:line_spacing=6:x=(w-text_w)/2:y={y}{b}"

    @staticmethod
    def _wrap(desc: str, width: int = 84, lines: int = 2) -> str:
        """Beschreibung auf wenige Zeilen umbrechen (vorher lief sie über den Bildrand hinaus)."""
        out = textwrap.wrap(" ".join(desc.split()), width)
        if len(out) > lines:
            out = out[:lines]
            out[-1] = out[-1][: width - 1].rstrip(" ,.;") + " …"
        return "\n".join(out)

    def _card(self, out: Path, title: str, sub: str) -> None:
        tmp = out.parent
        vf = "format=yuv420p" + self._draw(tmp, "t1.txt", title, "h/2-60", 48, False) + self._draw(tmp, "t2.txt", sub, "h/2+20", 30, False)
        cmd = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-nostdin", "-y", "-f", "lavfi",
               "-i", f"color=c=0x0b1020:s={W}x{H}:r={FPS}:d=3", "-vf", vf, *self._enc(), "-pix_fmt", "yuv420p", "-an", str(out)]
        r = subprocess.run(cmd, capture_output=True, timeout=120)
        if r.returncode != 0:
            raise RuntimeError("Titelkarte: " + (r.stderr or b"").decode(errors="ignore")[-200:])

    def _clip(self, lst: Path, offset: float, out: Path, text: str, desc: str | None) -> bool:
        tmp = out.parent
        vf = (f"scale={W}:{H}:force_original_aspect_ratio=decrease,pad={W}:{H}:(ow-iw)/2:(oh-ih)/2:color=0x0b1020,"
              f"fps={FPS},format=yuv420p" + self._draw(tmp, out.stem + "a.txt", text, "h-th-40", 30))
        if desc:
            # oben, damit die Person im Bild (meist untere Hälfte) frei bleibt
            vf += self._draw(tmp, out.stem + "b.txt", self._wrap(desc, 84, 2), "26", 21)
        cmd = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-nostdin", "-y", "-f", "concat", "-safe", "0", "-i", str(lst),
               "-ss", f"{offset:.2f}", "-t", f"{self.cfg.seconds:.2f}", "-vf", vf, *self._enc(), "-pix_fmt", "yuv420p", "-an", str(out)]
        r = subprocess.run(cmd, capture_output=True, timeout=300)
        if r.returncode != 0 or not out.exists() or out.stat().st_size < 1000:
            log.warning("Zusammenfassung: Clip übersprungen (%s)", (r.stderr or b"").decode(errors="ignore")[-200:])
            return False
        return True

    @staticmethod
    def _duration(p: Path) -> float:
        try:
            return float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(p)],
                                        capture_output=True, text=True, timeout=30).stdout.strip())
        except ValueError:
            return 0.0
