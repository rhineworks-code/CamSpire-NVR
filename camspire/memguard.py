"""Arbeitsspeicher im Blick behalten – damit CamSpire nicht den ganzen Rechner volllaufen lässt.

Grenze: die Docker-Grenze des Containers (cgroup, z. B. CAMSPIRE_MEM_LIMIT in .env) und/oder die eigene
Grenze aus den Einstellungen (memory.limit_mb). Ohne beides gilt der freie Speicher des Rechners.

Stufen:
  ab 80 %  knapp     – Python-Speicher aufräumen und an das System zurückgeben, Vorschau-Puffer leeren
  ab 92 %  kritisch  – zusätzlich Warteschlangen (KI-Beschreibung, Bildsuche) leeren, größten ffmpeg neu
                        starten, wenn er auffällig viel belegt; Admins bekommen höchstens stündlich eine Meldung
Gezählt wird wie bei „docker stats“: belegter Speicher ohne Dateicache (der wird vom System von selbst frei).
"""
from __future__ import annotations

import ctypes
import gc
import logging
import os
import queue
import signal
import threading
import time
from pathlib import Path

log = logging.getLogger("camspire.memory")

WARN, CRIT = 0.80, 0.92
INTERVAL = 5.0
NOTIFY_EVERY = 3600


def _read(path: str) -> str:
    try:
        return Path(path).read_text().strip()
    except OSError:
        return ""


def _malloc_trim() -> None:
    try:
        ctypes.CDLL("libc.so.6").malloc_trim(0)
    except (OSError, AttributeError):
        pass


def cgroup_usage() -> tuple[int | None, int | None]:
    """(belegt ohne Dateicache, Grenze) in Byte – None, wenn unbekannt bzw. unbegrenzt."""
    cur, mx = _read("/sys/fs/cgroup/memory.current"), _read("/sys/fs/cgroup/memory.max")
    stat_file = "/sys/fs/cgroup/memory.stat"
    if not cur:                                              # cgroup v1
        cur = _read("/sys/fs/cgroup/memory/memory.usage_in_bytes")
        mx = _read("/sys/fs/cgroup/memory/memory.limit_in_bytes")
        stat_file = "/sys/fs/cgroup/memory/memory.stat"
    if not cur:
        return None, None
    used = int(cur)
    stat = dict(line.split() for line in _read(stat_file).splitlines() if len(line.split()) == 2)
    inactive = int(stat.get("inactive_file") or stat.get("total_inactive_file") or 0)
    used = max(0, used - inactive)
    limit = int(mx) if mx.isdigit() else None
    if limit and limit >= 1 << 60:                           # v1 meldet „unbegrenzt“ als Riesenzahl
        limit = None
    return used, limit


def host_memory() -> tuple[int, int]:
    """(gesamt, verfügbar) des Rechners in Byte."""
    info = {}
    for line in _read("/proc/meminfo").splitlines():
        k, _, v = line.partition(":")
        try:
            info[k] = int(v.split()[0]) * 1024
        except (ValueError, IndexError):
            pass
    return info.get("MemTotal", 0), info.get("MemAvailable", 0)


def top_processes(n: int = 6) -> list[dict]:
    """Größte Prozesse im Container nach belegtem Speicher (RSS)."""
    out = []
    for p in Path("/proc").iterdir():
        if not p.name.isdigit():
            continue
        try:
            st = (p / "status").read_text()
        except OSError:
            continue
        name, rss = "", 0
        for line in st.splitlines():
            if line.startswith("Name:"):
                name = line.split(None, 1)[1].strip() if len(line.split()) > 1 else ""
            elif line.startswith("VmRSS:"):
                rss = int(line.split()[1]) * 1024
        if rss:
            try:
                cmd = (p / "cmdline").read_bytes().replace(b"\0", b" ").decode(errors="replace").strip()
            except OSError:
                cmd = ""
            out.append({"pid": int(p.name), "name": name, "rss": rss, "cmd": cmd[:200]})
    out.sort(key=lambda x: -x["rss"])
    return out[:n]


def _label(p: dict) -> str:
    """Verständlicher Name für einen Prozess (ohne Zugangsdaten aus der Kommandozeile)."""
    n, cmd = p["name"], p["cmd"]
    if n.startswith("python") or "camspire" in cmd:
        return "CamSpire (Erkennung, Web, Aufnahme-Steuerung)"
    if n == "go2rtc":
        return "Live-Streams (go2rtc)"
    if n == "ffmpeg":
        if "/recordings" in cmd or "segment" in cmd:
            return "ffmpeg – Aufnahme"
        return "ffmpeg – Bild für die Erkennung"
    return n


class MemGuard:
    def __init__(self, ctx) -> None:
        self.ctx = ctx
        self.level = "ok"
        self.peak = 0
        self.actions = 0
        self.last_action = ""
        self._last_notify = 0.0
        self._last_trim = 0.0
        self._last_kill = 0.0
        self._state: dict = {}
        threading.Thread(target=self._loop, name="memguard", daemon=True).start()

    # ------------------------------------------------------------------ Messen
    def measure(self) -> dict:
        used, cg_limit = cgroup_usage()
        total, avail = host_memory()
        soft = int(getattr(getattr(self.ctx.cfg, "memory", None), "limit_mb", 0) or 0) * 1024 * 1024
        limits = [x for x in (cg_limit, soft or None) if x]
        limit = min(limits) if limits else None
        source = ("docker" if cg_limit and limit == cg_limit else "einstellung") if limit else "rechner"
        if used is None:                                     # außerhalb eines Containers
            used = sum(p["rss"] for p in top_processes(50))
        if limit:
            pct = used / limit
        else:                                                # keine Grenze: am freien Speicher des Rechners messen
            pct = (1 - avail / total) if total else 0.0
        self.peak = max(self.peak, used)
        return {"used": used, "limit": limit, "source": source, "pct": round(pct * 100, 1),
                "host_total": total, "host_available": avail, "peak": self.peak,
                "docker_limit": cg_limit, "soft_limit": soft or None}

    def status(self) -> dict:
        s = dict(self._state)
        s.update({"level": self.level, "actions": self.actions, "last_action": self.last_action,
                  "processes": [{"label": _label(p), "name": p["name"], "pid": p["pid"], "rss": p["rss"]}
                                for p in top_processes()]})
        return s

    # ------------------------------------------------------------------ Eingreifen
    def _trim(self) -> None:
        gc.collect()
        _malloc_trim()
        self._last_trim = time.time()

    @staticmethod
    def _drain(q) -> int:
        n = 0
        while q is not None:
            try:
                q.get_nowait()
                n += 1
            except (queue.Empty, AttributeError):
                break
        return n

    def _shed(self, critical: bool) -> list[str]:
        done = []
        prev = getattr(self.ctx, "previews", None)
        if prev is not None and self._drain(getattr(prev, "q", None)):
            done.append("Vorschau-Puffer geleert")
        if critical:
            g = getattr(self.ctx, "genai", None)
            n = self._drain(getattr(g, "q", None)) + self._drain(getattr(g, "vq", None)) if g else 0
            if n:
                done.append(f"{n} KI-Beschreibungen übersprungen")
            s = getattr(self.ctx, "search", None)
            n = self._drain(getattr(s, "q", None)) if s else 0
            if n:
                done.append(f"{n} Bilder für die Suche zurückgestellt")
            procs = top_processes(20)
            used = self._state.get("used") or 1
            big = next((p for p in procs if p["name"] == "ffmpeg" and p["rss"] > max(400 << 20, used * 0.25)), None)
            if big and time.time() - self._last_kill > 600:   # höchstens alle 10 min, sonst Neustart-Schleife
                self._last_kill = time.time()
                try:
                    os.kill(big["pid"], signal.SIGTERM)       # die Kamera verbindet sich von selbst neu
                    done.append(f"ffmpeg mit {big['rss'] >> 20} MB neu gestartet")
                except OSError:
                    pass
        return done

    def _notify(self, m: dict) -> None:
        if time.time() - self._last_notify < NOTIFY_EVERY:
            return
        self._last_notify = time.time()
        push = getattr(self.ctx, "push", None)
        if push is None:
            return
        lim = f"{m['limit'] >> 20} MB" if m["limit"] else "Rechner"
        try:
            push.admins({"title": "⚠️ CamSpire: Arbeitsspeicher knapp",
                         "body": f"{m['used'] >> 20} MB belegt ({m['pct']} % von {lim}). Einstellungen → System zeigt, wer den Speicher braucht.",
                         "url": "/#/settings", "tag": "memory", "channel": "test"})
        except Exception:
            pass

    def _loop(self) -> None:
        time.sleep(20)
        while True:
            try:
                m = self.measure()
                self._state = m
                pct = m["pct"] / 100
                lvl = "kritisch" if pct >= CRIT else "knapp" if pct >= WARN else "ok"
                if lvl != "ok":
                    self._trim()
                    done = self._shed(lvl == "kritisch")
                    after = self.measure()
                    self._state = after
                    self.actions += 1
                    self.last_action = time.strftime("%H:%M:%S") + " – " + (", ".join(["aufgeräumt"] + done))
                    if lvl != self.level or done:
                        log.warning("Arbeitsspeicher %s: %d MB (%.0f %%) → nach Aufräumen %d MB (%.0f %%)%s",
                                    lvl, m["used"] >> 20, m["pct"], after["used"] >> 20, after["pct"],
                                    " · " + ", ".join(done) if done else "")
                    if lvl == "kritisch":
                        self._notify(after)
                elif self.level != "ok":
                    log.info("Arbeitsspeicher wieder im grünen Bereich (%.0f %%)", m["pct"])
                elif time.time() - self._last_trim > 120:   # regelmäßig zurückgeben, das hält den Speicher klein
                    self._trim()
                self.level = lvl
            except Exception as e:                          # der Wächter darf nie selbst abstürzen
                log.debug("Speicher-Wächter: %s", e)
            time.sleep(INTERVAL)
