"""Update aus der App: prüft auf GitHub, ob ein neues Docker-Image gebaut wurde, und stößt auf Wunsch den
Updater-Container (Watchtower) an. Der zieht das Image und startet CamSpire neu."""
from __future__ import annotations

import logging
import os
import shutil
import threading
import time
from pathlib import Path

import httpx

log = logging.getLogger("camspire.update")

REPO = os.environ.get("UPDATE_REPO", "rhineworks-code/CamSpire-NVR")
WORKFLOW = os.environ.get("UPDATE_WORKFLOW", "docker.yml")
URL = os.environ.get("UPDATE_URL", "http://updater:8080").rstrip("/")
TOKEN = os.environ.get("UPDATE_TOKEN", "")
HOURS = max(1.0, float(os.environ.get("UPDATE_CHECK_HOURS", "6") or 6))


class UpdateError(Exception):
    def __init__(self, status: int, msg: str) -> None:
        super().__init__(msg)
        self.status = status


class Updater:
    def __init__(self, ctx) -> None:
        self.ctx = ctx
        self.current = {"sha": os.environ.get("CAMSPIRE_SHA") or "dev", "date": os.environ.get("CAMSPIRE_BUILD_DATE") or None,
                        "variant": os.environ.get("CAMSPIRE_VARIANT") or "gpu"}
        self.latest: dict | None = None
        self.error: str | None = None
        self._notified_file = Path(ctx.paths.config).parent / ".update-notified"
        if REPO:
            threading.Thread(target=self._loop, name="update-check", daemon=True).start()

    # ------------------------------------------------------------------ Status
    @property
    def configured(self) -> bool:
        return bool(URL and TOKEN)

    @property
    def available(self) -> bool:
        return bool(self.latest) and self.current["sha"] != "dev" and self.latest["sha"] != self.current["sha"]

    def status(self) -> dict:
        from . import __version__
        return {"current": {**self.current, "version": __version__}, "latest": self.latest, "available": self.available,
                "configured": self.configured, "error": self.error, "repo": REPO}

    # ------------------------------------------------------------------ Prüfen
    def _gh(self, path: str) -> dict:
        r = httpx.get(f"https://api.github.com/repos/{REPO}{path}", timeout=10,
                      headers={"Accept": "application/vnd.github+json", "User-Agent": "camspire-updater"})
        if r.status_code != 200:
            raise RuntimeError(f"GitHub antwortet mit {r.status_code}")
        return r.json()

    def check(self) -> dict:
        if not REPO:
            return self.status()
        try:
            # Neueste Version = letzter erfolgreicher Image-Build auf main (nicht nur der letzte Commit)
            runs = self._gh(f"/actions/workflows/{WORKFLOW}/runs?branch=main&status=success&per_page=1")
            run = (runs.get("workflow_runs") or [None])[0]
            if not run:
                raise RuntimeError("Noch kein fertiger Build gefunden")
            msg = ((run.get("head_commit") or {}).get("message") or "").split("\n")[0]
            latest = {"sha": run["head_sha"], "date": run.get("updated_at"), "message": msg, "changes": [], "behind": 0,
                      "checked_at": time.time()}
            # Versionsnummer direkt aus dem Code des neuesten Builds lesen – unabhängig davon,
            # ob sie im Commit-Text steht
            try:
                f = self._gh(f"/contents/camspire/__init__.py?ref={latest['sha']}")
                import base64, re
                m = re.search(r'__version__\s*=\s*["\']([^"\']+)', base64.b64decode(f.get("content") or "").decode())
                if m:
                    latest["version"] = m.group(1)
            except Exception:
                pass
            self.latest = latest
            if self.available:
                try:
                    cmp = self._gh(f"/compare/{self.current['sha']}...{latest['sha']}")
                    latest["behind"] = cmp.get("ahead_by") or 0
                    subjects = [c["commit"]["message"].split("\n")[0] for c in cmp.get("commits") or []]
                    # Interne Änderungen (Betreff beginnt mit „[intern]“) erscheinen nicht in „Was ist neu“
                    latest["changes"] = [m for m in subjects if not m.lower().startswith("[intern]")][::-1][:15]
                except Exception:
                    latest["changes"] = [msg] if msg else []
                self._notify(latest)
            self.error = None
        except Exception as e:
            self.error = str(e)
            log.warning("Update-Prüfung fehlgeschlagen: %s", e)
        return self.status()

    def _notify(self, latest: dict) -> None:
        try:
            if self._notified_file.exists() and self._notified_file.read_text().strip() == latest["sha"]:
                return
            self._notified_file.write_text(latest["sha"])
        except OSError:
            pass
        push = getattr(self.ctx, "push", None)
        if push:
            push.admins({"title": "⬆️ Update für CamSpire verfügbar",
                         "body": latest.get("message") or "Eine neue Version ist bereit.",
                         "url": "/#/settings", "tag": "update", "channel": "test"})

    def _loop(self) -> None:
        time.sleep(30)
        while True:
            self.check()
            time.sleep(HOURS * 3600)

    # ------------------------------------------------------------------ Einspielen
    def backup(self) -> Path:
        """Datenbank + Konfiguration sichern (die letzten 5 bleiben)."""
        db = self.ctx.db
        out = Path(db.path).parent / "backups"
        out.mkdir(parents=True, exist_ok=True)
        stamp = time.strftime("%Y%m%d-%H%M%S")
        import sqlite3
        dst = sqlite3.connect(str(out / f"camspire-{stamp}.db"))
        try:
            db.conn.backup(dst)
        finally:
            dst.close()
        cfg = Path(self.ctx.paths.config)
        if cfg.exists():
            shutil.copy2(cfg, out / f"config-{stamp}.yml")
        for pat in ("camspire-*.db", "config-*.yml"):
            for old in sorted(out.glob(pat), reverse=True)[5:]:
                old.unlink(missing_ok=True)
        return out

    def apply(self) -> dict:
        if not self.configured:
            raise UpdateError(409, "Der Updater ist noch nicht eingerichtet: einmalig ./update.sh auf dem Server ausführen.")
        try:
            self.backup()
        except Exception as e:
            raise UpdateError(500, f"Sicherung vor dem Update fehlgeschlagen: {e}")
        log.info("Starte Update %s → %s", self.current["sha"][:7], (self.latest or {}).get("sha", "?")[:7])
        headers = {"Authorization": f"Bearer {TOKEN}"}
        try:
            r = httpx.post(f"{URL}/v1/update", headers=headers, timeout=5)
            if r.status_code == 405:
                r = httpx.get(f"{URL}/v1/update", headers=headers, timeout=5)
        except httpx.TimeoutException:
            return {"started": True}            # läuft – CamSpire startet gleich neu
        except Exception as e:
            raise UpdateError(502, f"Updater nicht erreichbar ({e}). Läuft der Container camspire-updater?")
        if r.status_code == 429:                 # Updater ist schon dabei (lädt noch das Image)
            return {"started": True, "busy": True}
        if r.status_code in (401, 403):
            raise UpdateError(502, "Der Updater lehnt das Token ab (UPDATE_TOKEN in .env prüfen).")
        if r.status_code >= 400:
            raise UpdateError(502, f"Der Updater meldet Fehler {r.status_code}.")
        return {"started": True, "finished": True}
