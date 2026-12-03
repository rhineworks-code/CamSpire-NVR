"""System-Werkzeuge: Protokoll im Speicher, Neustart, Kameras neu laden, Sicherung, Werkseinstellungen."""
from __future__ import annotations

import io
import logging
import os
import shutil
import sqlite3
import threading
import time
import zipfile
from collections import deque
from pathlib import Path

log = logging.getLogger("camspire.system")


class LogBuffer(logging.Handler):
    """Hält die letzten Protokollzeilen für die Anzeige in der App (inkl. go2rtc-Meldungen)."""

    def __init__(self, size: int = 5000) -> None:
        super().__init__(logging.DEBUG)
        self.lines: deque[dict] = deque(maxlen=size)
        self.seq = 0
        self._mu = threading.Lock()

    def emit(self, record: logging.LogRecord) -> None:
        try:
            msg = record.getMessage()
            if record.exc_info:
                msg += "\n" + logging.Formatter().formatException(record.exc_info)
        except Exception:
            msg = str(record.msg)
        with self._mu:
            self.seq += 1
            self.lines.append({"seq": self.seq, "ts": record.created, "level": record.levelname,
                               "name": record.name.replace("camspire.", ""), "msg": msg[:4000]})

    def query(self, after: int = 0, level: str = "", q: str = "", limit: int = 1000) -> list[dict]:
        order = {"DEBUG": 10, "INFO": 20, "WARNING": 30, "ERROR": 40, "CRITICAL": 50}
        minlvl = order.get(level.upper(), 0)
        q = q.lower().strip()
        with self._mu:
            rows = [r for r in self.lines if r["seq"] > after and order.get(r["level"], 0) >= minlvl
                    and (not q or q in r["msg"].lower() or q in r["name"].lower())]
        return rows[-limit:]


BUFFER = LogBuffer()


def install_log_buffer() -> None:
    root = logging.getLogger()
    if BUFFER not in root.handlers:
        root.addHandler(BUFFER)


def restart_process(delay: float = 1.0) -> None:
    """Beendet den Prozess; Docker startet den Container neu (restart: unless-stopped)."""
    def _go():
        time.sleep(delay)
        log.warning("Neustart auf Wunsch")
        os.kill(os.getpid(), 15)
        time.sleep(15)
        os._exit(1)
    threading.Thread(target=_go, daemon=True).start()


def backup_zip(ctx, with_faces: bool = True) -> bytes:
    """Komplett-Sicherung: Einstellungen, Datenbank (Ereignisse, Gesichter, Benutzer, Kennzeichen) und Gesichtsbilder.
    Aufnahmen und Snapshots sind nicht enthalten (zu groß)."""
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        cfgp = Path(ctx.paths.config)
        if cfgp.exists():
            z.write(cfgp, "config.yml")
        # konsistente Kopie der laufenden Datenbank
        tmp = Path(ctx.paths.cache) / f"backup-{int(time.time())}.db"
        try:
            src = sqlite3.connect(str(ctx.db.path))
            dst = sqlite3.connect(str(tmp))
            src.backup(dst)
            dst.close()
            src.close()
            z.write(tmp, "camspire.db")
        finally:
            tmp.unlink(missing_ok=True)
        if with_faces:
            fdir = Path(ctx.paths.media) / "faces"
            if fdir.is_dir():
                for p in fdir.rglob("*"):
                    if p.is_file():
                        z.write(p, f"faces/{p.relative_to(fdir)}")
        z.writestr("CAMSPIRE_BACKUP", f"version={getattr(ctx, 'version', '')}\ncreated={int(time.time())}\n")
    return buf.getvalue()


def restore_zip(ctx, data: bytes) -> list[str]:
    """Spielt eine Sicherung ein. Danach ist ein Neustart nötig (wird vom Aufrufer ausgelöst)."""
    z = zipfile.ZipFile(io.BytesIO(data))
    names = set(z.namelist())
    if "CAMSPIRE_BACKUP" not in names and "config.yml" not in names:
        raise ValueError("Keine CamSpire-Sicherung")
    done = []
    if "config.yml" in names:
        import yaml
        from .config import Config
        Config.model_validate(yaml.safe_load(z.read("config.yml")) or {})      # prüfen, bevor etwas überschrieben wird
        Path(ctx.paths.config).write_bytes(z.read("config.yml"))
        done.append("Einstellungen")
    if "camspire.db" in names:
        # beim nächsten Start übernehmen (laufende Datenbank nicht unter dem Prozess austauschen)
        (Path(ctx.paths.media) / "camspire.db.restore").write_bytes(z.read("camspire.db"))
        done.append("Datenbank")
    faces = [n for n in names if n.startswith("faces/") and not n.endswith("/")]
    if faces:
        fdir = Path(ctx.paths.media) / "faces"
        for n in faces:
            out = (fdir / n[len("faces/"):]).resolve()
            if fdir.resolve() not in out.parents:
                continue
            out.parent.mkdir(parents=True, exist_ok=True)
            out.write_bytes(z.read(n))
        done.append(f"{len(faces)} Gesichtsbilder")
    return done


def apply_pending_restore(media: Path) -> None:
    """Beim Start: eine eingespielte Datenbank übernehmen (vor dem Öffnen der DB aufrufen)."""
    pend = Path(media) / "camspire.db.restore"
    if pend.exists():
        db = Path(media) / "camspire.db"
        for suf in ("-wal", "-shm"):
            Path(str(db) + suf).unlink(missing_ok=True)
        shutil.move(str(pend), str(db))
        logging.getLogger("camspire").warning("Datenbank aus Sicherung übernommen")


def factory_reset(ctx, keep_recordings: bool = True) -> None:
    """Werkseinstellungen: Einstellungen, Datenbank, Gesichter (und optional Aufnahmen) löschen. Neustart folgt."""
    media = Path(ctx.paths.media)
    (media / "camspire.db.reset").write_text("1")
    cfgp = Path(ctx.paths.config)
    if cfgp.exists():
        shutil.copy(cfgp, cfgp.with_suffix(".yml.before-reset"))
        cfgp.unlink()
    if not keep_recordings:
        (media / "camspire.media.reset").write_text("1")


def apply_pending_reset(media: Path) -> None:
    media = Path(media)
    if (media / "camspire.db.reset").exists():
        for n in ("camspire.db", "camspire.db-wal", "camspire.db-shm"):
            (media / n).unlink(missing_ok=True)
        shutil.rmtree(media / "faces", ignore_errors=True)
        shutil.rmtree(media / "training", ignore_errors=True)
        (media / "camspire.db.reset").unlink(missing_ok=True)
        if (media / "camspire.media.reset").exists():
            for d in ("recordings", "snapshots", "clips", "previews", "exports"):
                shutil.rmtree(media / d, ignore_errors=True)
            (media / "camspire.media.reset").unlink(missing_ok=True)
        logging.getLogger("camspire").warning("Auf Werkseinstellungen zurückgesetzt")
