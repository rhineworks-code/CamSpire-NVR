"""Geschützte Ereignisse.

* Schützen markiert das Ereignis und alle Aufnahme-Segmente seines Zeitraums (`keep=1`) – die automatische
  Aufbewahrung und die Speichergrenze löschen sie dann nicht mehr.
* Optional wird der Clip (MP4) samt Bild zusätzlich kopiert: in einen Ordner, auf die Netzwerkfestplatte
  oder per WebDAV in die Cloud (Nextcloud, Synology, …).
"""
from __future__ import annotations

import logging
import queue
import shutil
import threading
import time
from pathlib import Path
from urllib.parse import quote

log = logging.getLogger("camspire.archive")


class Archive:
    def __init__(self, ctx) -> None:
        self.ctx = ctx
        self.db = ctx.db
        self.q: "queue.Queue[tuple[float, str]]" = queue.Queue()
        threading.Thread(target=self._loop, name="archive", daemon=True).start()
        threading.Thread(target=self._resume, name="archive-resume", daemon=True).start()

    @property
    def cfg(self):
        return self.ctx.cfg.archive

    # ------------------------------------------------------------------ Schützen
    def _range(self, ev: dict) -> tuple[float, float]:
        rc = self.ctx.cfg.record
        return ev["start_ts"] - rc.pre_roll, (ev.get("end_ts") or time.time() + 3600) + rc.post_roll

    def _mark_segments(self, camera: str) -> None:
        """keep-Markierung der Segmente einer Kamera aus allen geschützten Ereignissen neu berechnen."""
        from .recorder import SEG_MAX
        self.db.execute("UPDATE segments SET keep=0 WHERE camera=? AND keep=1", (camera,))
        for ev in self.db.query("SELECT start_ts, end_ts FROM events WHERE camera=? AND protected=1", (camera,)):
            a, b = self._range(ev)
            self.db.execute("UPDATE segments SET keep=1 WHERE camera=? AND start_ts>? AND start_ts<? AND end_ts>?",
                            (camera, a - SEG_MAX, b, a))

    def protect(self, eid: str, on: bool = True, reason: str = "") -> dict:
        ev = self.db.one("SELECT * FROM events WHERE id=?", (eid,))
        if not ev:
            raise KeyError(eid)
        self.db.execute("UPDATE events SET protected=? WHERE id=?", (1 if on else 0, eid))
        self._mark_segments(ev["camera"])
        if on:
            log.info("Ereignis %s geschützt%s", eid, f" ({reason})" if reason else "")
            if self.cfg.type != "none" and ev.get("archived") != "ok":
                self.db.execute("UPDATE events SET archived='pending' WHERE id=?", (eid,))
                self.q.put((self._due(ev), eid))
        st = self.status(eid)
        self.ctx.hub.publish({"type": "protect", **st})
        return st

    def status(self, eid: str) -> dict:
        r = self.db.one("SELECT protected, archived FROM events WHERE id=?", (eid,)) or {}
        return {"id": eid, "protected": bool(r.get("protected")), "archived": r.get("archived")}

    def remark_all(self) -> None:
        for r in self.db.query("SELECT DISTINCT camera FROM events WHERE protected=1"):
            self._mark_segments(r["camera"])

    def auto(self, kind: str, eid: str) -> None:
        if kind in self.cfg.auto:
            try:
                self.protect(eid, True, f"automatisch: {kind}")
            except KeyError:
                pass

    # ------------------------------------------------------------------ Kopieren
    def _due(self, ev: dict) -> float:
        if ev.get("end_ts"):
            return max(time.time(), ev["end_ts"] + self.ctx.cfg.record.post_roll + 8)
        return time.time() + 30          # läuft noch – später erneut prüfen

    def _resume(self) -> None:
        time.sleep(40)
        for r in self.db.query("SELECT id, end_ts FROM events WHERE protected=1 AND archived IN ('pending','error')"):
            self.q.put((time.time(), r["id"]))

    def _loop(self) -> None:
        while True:
            due, eid = self.q.get()
            wait = due - time.time()
            if wait > 0:
                time.sleep(min(wait, 30))
                if due - time.time() > 0:
                    self.q.put((due, eid))
                    continue
            ev = self.db.one("SELECT * FROM events WHERE id=?", (eid,))
            if not ev or not ev.get("protected") or self.cfg.type == "none":
                continue
            if not ev.get("end_ts"):
                self.q.put((time.time() + 30, eid))
                continue
            try:
                where = self._copy(ev)
                self.db.execute("UPDATE events SET archived='ok' WHERE id=?", (eid,))
                log.info("Ereignis %s archiviert: %s", eid, where)
            except Exception as e:
                log.warning("Archivieren von %s fehlgeschlagen: %s", eid, e)
                self.db.execute("UPDATE events SET archived=? WHERE id=?", (f"error: {e}"[:200], eid))
                tries = int(ev.get("archive_tries") or 0) + 1
                self.db.execute("UPDATE events SET archive_tries=? WHERE id=?", (tries, eid))
                if tries < 6:
                    self.q.put((time.time() + 300 * tries, eid))
            self.ctx.hub.publish({"type": "protect", **self.status(eid)})

    def _files(self, ev: dict) -> list[tuple[Path, str]]:
        from .recorder import export_mp4, query_segments
        a, b = self._range(ev)
        lt = time.localtime(ev["start_ts"])
        stem = f"{time.strftime('%Y-%m-%d_%H-%M-%S', lt)}_{ev['label']}" + (f"_{ev['sub_label']}" if ev.get("sub_label") else "")
        stem = "".join(c if c.isalnum() or c in "-_" else "_" for c in stem)
        out: list[tuple[Path, str]] = []
        segs = query_segments(self.db, ev["camera"], a, b)
        if segs:
            mp4 = self.ctx.paths.cache / f"archive_{ev['id']}.mp4"
            if export_mp4(segs, self.ctx.storage.resolve, mp4):
                out.append((mp4, stem + ".mp4"))
        if ev.get("snapshot"):
            snap = self.ctx.paths.media / ev["snapshot"]
            if snap.exists():
                out.append((snap, stem + ".jpg"))
        if not out:
            raise RuntimeError("keine Aufnahme gefunden")
        return out

    def _subdir(self, ev: dict) -> list[str]:
        return [ev["camera"], time.strftime("%Y-%m-%d", time.localtime(ev["start_ts"]))]

    def _copy(self, ev: dict) -> str:
        a = self.cfg
        files = self._files(ev)
        try:
            if a.type in ("path", "nas"):
                if a.type == "path":
                    base = Path(a.path)
                    if not base.exists():
                        raise RuntimeError(f"Ordner {a.path} existiert im Container nicht")
                else:
                    base = self.ctx.storage.remote_root() if self.ctx.storage else None
                    if base is None:
                        raise RuntimeError("Netzwerkfestplatte nicht verbunden (Einstellungen → Aufnahme & Speicher)")
                    base = base / (a.folder or "camspire-archiv")
                dst = base.joinpath(*self._subdir(ev))
                dst.mkdir(parents=True, exist_ok=True)
                for src, name in files:
                    shutil.copyfile(src, dst / name)
                return str(dst)
            if a.type == "webdav":
                return self._webdav(files, [p for p in (a.folder or "").strip("/").split("/") if p] + self._subdir(ev))
            raise RuntimeError(a.type)
        finally:
            for src, _ in files:
                if src.name.startswith("archive_"):
                    src.unlink(missing_ok=True)

    def _webdav(self, files: list[tuple[Path, str]], parts: list[str]) -> str:
        import httpx
        a = self.cfg
        if not a.url:
            raise RuntimeError("WebDAV-Adresse fehlt")
        base = a.url.rstrip("/")
        auth = (a.username, a.password) if a.username else None
        with httpx.Client(auth=auth, timeout=120, follow_redirects=True) as c:
            url = base
            for p in parts:
                url += "/" + quote(p)
                r = c.request("MKCOL", url + "/")
                if r.status_code not in (201, 405, 301, 302):      # 405 = gibt es schon
                    if r.status_code in (401, 403):
                        raise RuntimeError("WebDAV: Anmeldung abgelehnt")
                    raise RuntimeError(f"WebDAV: Ordner anlegen fehlgeschlagen (HTTP {r.status_code})")
            for src, name in files:
                with open(src, "rb") as fh:
                    r = c.put(f"{url}/{quote(name)}", content=fh.read())
                if r.status_code not in (200, 201, 204):
                    raise RuntimeError(f"WebDAV: Hochladen fehlgeschlagen (HTTP {r.status_code})")
        return url

    def test(self, cfg) -> dict:
        """Ziel prüfen (Einstellungen → „Testen“)."""
        old = self.ctx.cfg.archive
        try:
            self.ctx.cfg.archive = cfg
            if cfg.type == "none":
                return {"ok": True, "message": "Keine Kopie – geschützte Ereignisse bleiben nur lokal erhalten"}
            probe = self.ctx.paths.cache / "archive_test.txt"
            probe.write_text(f"CamSpire Archiv-Test {time.strftime('%Y-%m-%d %H:%M:%S')}\n")
            if cfg.type == "webdav":
                where = self._webdav([(probe, "camspire-test.txt")], [p for p in cfg.folder.strip("/").split("/") if p])
            else:
                base = Path(cfg.path) if cfg.type == "path" else (self.ctx.storage.remote_root() if self.ctx.storage else None)
                if base is None or not base.exists():
                    raise RuntimeError("Ziel nicht erreichbar" if cfg.type == "path" else "Netzwerkfestplatte nicht verbunden")
                dst = base if cfg.type == "path" else base / (cfg.folder or "camspire-archiv")
                dst.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(probe, dst / "camspire-test.txt")
                where = str(dst)
            probe.unlink(missing_ok=True)
            return {"ok": True, "message": f"Schreiben klappt: {where}"}
        except Exception as e:
            return {"ok": False, "message": str(e)}
        finally:
            self.ctx.cfg.archive = old
