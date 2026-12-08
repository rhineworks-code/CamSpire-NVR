"""KI-Beschreibung von Ereignissen mit einem lokalen Bild-Sprachmodell.

Nach dem Ende eines Ereignisses wird der Snapshot an Ollama (oder einen OpenAI-kompatiblen Server, z. B.
LM Studio, vLLM, LocalAI) geschickt. Die Antwort („Paketbote in gelber Jacke legt einen Karton ab“) wird am
Ereignis gespeichert, ist durchsuchbar, geht an Home Assistant und ersetzt still die Push-Meldung.
"""
from __future__ import annotations

import base64
import logging
import queue
import re
import threading
import time

import cv2
import httpx
import numpy as np

from .config import GROUPS

log = logging.getLogger("camspire.genai")


class GenAi:
    def __init__(self, ctx) -> None:
        self.ctx = ctx
        self.q: queue.Queue = queue.Queue(maxsize=200)
        self.done = 0
        self.failed = 0
        self.last_error: str | None = None
        self.last_ms = 0
        self.vq: queue.Queue = queue.Queue(maxsize=50)
        self.verified = 0
        self.rejected = 0
        threading.Thread(target=self._loop, name="genai", daemon=True).start()
        threading.Thread(target=self._vloop, name="genai-verify", daemon=True).start()

    @property
    def cfg(self):
        return self.ctx.cfg.genai

    def wants(self, ev: dict) -> bool:
        c = self.cfg
        return bool(c.enabled and c.model and ev.get("snapshot") and (ev.get("grp") in c.groups or ev.get("label") in c.groups))

    def submit(self, ev: dict) -> None:
        if not self.wants(ev):
            return
        try:
            self.q.put_nowait(ev)
        except queue.Full:
            log.warning("KI-Beschreibung: Warteschlange voll – Ereignis %s übersprungen", ev.get("id"))

    def status(self) -> dict:
        return {"enabled": self.cfg.enabled, "queue": self.q.qsize(), "done": self.done, "failed": self.failed,
                "last_error": self.last_error, "last_ms": self.last_ms, "verified": self.verified,
                "rejected": self.rejected}

    # ------------------------------------------------------------------ Erkennung prüfen
    def wants_verify(self, ev: dict) -> bool:
        c = self.cfg
        return bool(c.enabled and c.model and c.verify and ev.get("label") in WORD)

    def verify(self, ev: dict, frame: np.ndarray, box, done) -> bool:
        """Bildausschnitt um das erkannte Objekt prüfen lassen; done(result) kommt aus dem Prüf-Thread.
        result: {"check": "ok"|"no"|"other", "seen": deutsches Wort, "label": korrigiertes Label|None} oder None bei Fehler."""
        if not self.wants_verify(ev) or frame is None:
            return False
        jpeg = crop_jpeg(frame, box)
        if jpeg is None:
            return False
        try:
            self.vq.put_nowait((ev, jpeg, done))
            return True
        except queue.Full:
            return False

    def _vloop(self) -> None:
        while True:
            ev, jpeg, done = self.vq.get()
            res = None
            try:
                res = self.check_crop(jpeg, ev["label"])
                self.verified += 1
                if res["check"] == "no":
                    self.rejected += 1
                log.info("[%s] KI-Prüfung %s: erkannt %s, KI sieht „%s“ -> %s", ev.get("camera"), ev.get("id"),
                         ev.get("label"), res["seen"], res["check"])
            except Exception as e:
                self.last_error = str(e)[:300]
                log.warning("KI-Prüfung für %s fehlgeschlagen: %s", ev.get("id"), e)
            try:
                done(res)
            except Exception:
                log.exception("KI-Prüfung weitergeben")

    def check_crop(self, jpeg: bytes, label: str) -> dict:
        c = self.cfg
        answer = self.describe_image(jpeg, VERIFY_PROMPT, cfg=c, max_tokens=6, timeout=min(c.timeout, 30))
        word = "".join(ch for ch in answer.lower().split()[0] if ch.isalpha()) if answer.split() else ""
        seen = SEEN.get(word)
        if seen is None:
            seen = next((v for k, v in SEEN.items() if k in answer.lower()), "unklar")
        expected = WORD.get(label)
        if seen == "unklar" or seen == expected:
            return {"check": "ok", "seen": seen, "label": None}
        if seen == "nichts":
            return {"check": "no", "seen": seen, "label": None}
        new = SEEN_LABEL.get(seen)
        return {"check": "other", "seen": seen, "label": new}

    # ------------------------------------------------------------------ Modell fragen
    def describe_image(self, jpeg: bytes, prompt: str | None = None, cfg=None, max_tokens: int = 80,
                       timeout: float | None = None) -> str:
        c = cfg or self.cfg
        to = timeout or c.timeout
        prompt = prompt or c.prompt
        img = base64.b64encode(jpeg).decode()
        url = c.url.rstrip("/")
        t0 = time.time()
        if c.provider == "ollama":
            body = {"model": c.model, "prompt": prompt, "images": [img], "stream": False,
                    "options": {"temperature": 0.1, "num_predict": max_tokens, "num_ctx": max(1024, c.num_ctx)},
                    "keep_alive": "30m",
                    # Modelle mit Denkmodus (z. B. Gemma 4, Qwen3) verbrauchen sonst die ganze
                    # Antwortlänge fürs „Nachdenken“ – übrig bleibt eine leere Beschreibung
                    "think": False}
            r = httpx.post(f"{url}/api/generate", timeout=to, json=body)
            if r.status_code == 400 and "think" in r.text.lower():
                body.pop("think")                      # ältere Ollama-Versionen / Modelle ohne Denkmodus
                r = httpx.post(f"{url}/api/generate", timeout=to, json=body)
            if r.status_code != 200:
                raise RuntimeError(f"Ollama {r.status_code}: {r.text[:200]}")
            data = r.json()
            text = data.get("response", "")
            if not text.strip() and data.get("thinking"):
                raise RuntimeError("Das Modell hat nur „nachgedacht“ und keine Antwort geliefert – "
                                   "bitte Ollama aktualisieren oder ein Modell ohne Denkmodus wählen")
        else:
            base = url if url.endswith("/v1") else f"{url}/v1"
            headers = {"Authorization": f"Bearer {c.api_key}"} if c.api_key else {}
            r = httpx.post(f"{base}/chat/completions", timeout=to, headers=headers, json={
                "model": c.model, "temperature": 0.1, "max_tokens": max_tokens,
                "messages": [{"role": "user", "content": [
                    {"type": "text", "text": prompt},
                    {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{img}"}}]}]})
            if r.status_code != 200:
                raise RuntimeError(f"Server {r.status_code}: {r.text[:200]}")
            text = r.json()["choices"][0]["message"]["content"]
        self.last_ms = int((time.time() - t0) * 1000)
        return clean(text)

    def _loop(self) -> None:
        while True:
            ev = self.q.get()
            try:
                self._handle(ev)
            except Exception as e:
                self.failed += 1
                self.last_error = str(e)[:300]
                log.warning("KI-Beschreibung für %s fehlgeschlagen: %s", ev.get("id"), e)

    def _handle(self, ev: dict) -> None:
        path = self.ctx.paths.media / ev["snapshot"]
        if not path.exists():
            return
        row = self.ctx.db.one("SELECT ai_check FROM events WHERE id=?", (ev["id"],))
        if row and row["ai_check"] == "no":
            return                                   # laut Prüfung nichts zu sehen – keine Beschreibung erfinden
        info = self.context(ev["id"])
        prompt = render_prompt(self.cfg.prompt, info)
        if "eindeutig" not in prompt:
            prompt += " Beschreibe nur, was eindeutig zu sehen ist; Schatten und dunkle Stellen sind keine Personen."
        text = self.describe_image(path.read_bytes(), prompt)
        if not text:
            return
        text = finalize(text, info, self.cfg)
        self.done += 1
        self.last_error = None
        db = self.ctx.db
        db.execute("UPDATE events SET description=? WHERE id=?", (text, ev["id"]))
        log.info("[%s] KI: %s", ev["camera"], text)
        row = db.one("SELECT * FROM events WHERE id=?", (ev["id"],))
        if row:
            self.ctx.hub.publish({"type": "event", "action": "end", "event": db.event_out(row)})
        if self.ctx.mqtt:
            self.ctx.mqtt.description(ev["camera"], text, ev)
            if row:
                self.ctx.mqtt.event("update", db.event_out(dict(row)))   # Automationen können die Meldung ergänzen
        push = getattr(self.ctx, "push", None)
        if push and self.cfg.push_update:
            push.describe(ev["id"], text)


    def context(self, eid: str) -> dict:
        """Was CamSpire über das Ereignis schon weiß (für die Platzhalter in der Anweisung)."""
        row = self.ctx.db.one("SELECT * FROM events WHERE id=?", (eid,)) or {}
        cams = self.ctx.cfg.cameras
        cam = cams.get(row.get("camera")) if row.get("camera") else None
        names = []
        if row.get("grp") == "person" and row.get("sub_label"):
            names.append(row["sub_label"])
        plate = row.get("plate")
        owner = row.get("sub_label") if row.get("grp") == "vehicle" else None
        return {"names": names, "camera": cam.name if cam else (row.get("camera") or ""),
                "plate": plate, "owner": owner, "ts": row.get("start_ts")}

    # ------------------------------------------------------------------ Grafikkarte
    def gpu_status(self, url: str | None = None, model: str | None = None, load: bool = False) -> dict:
        """Ist das Modell geladen und wie viel davon liegt im Grafikspeicher? (Ollama /api/ps)"""
        c = self.cfg
        url = (url or c.url).rstrip("/")
        model = model or c.model
        if c.provider != "ollama":
            return {"supported": False, "message": "Nur mit Ollama prüfbar – bei anderen Servern im Server selbst nachsehen."}
        if load:   # Modell ohne Bild laden (leere Anfrage), damit man die Verteilung sofort sieht
            r = httpx.post(f"{url}/api/generate", timeout=300, json={
                "model": model, "prompt": "", "keep_alive": "30m", "options": {"num_ctx": max(1024, c.num_ctx)}})
            if r.status_code != 200:
                raise RuntimeError(f"Ollama {r.status_code}: {r.text[:200]}")
        r = httpx.get(f"{url}/api/ps", timeout=8)
        r.raise_for_status()
        loaded = r.json().get("models", [])
        def same(n):
            a, b = n.lower(), model.lower()
            return a == b or a == f"{b}:latest" or a.split(":")[0] == b and ":" not in b
        hit = next((m for m in loaded if same(m.get("name") or m.get("model") or "")), None)
        out = {"supported": True, "model": model, "loaded": bool(hit),
               "others": [{"name": m.get("name"), "size_mb": round((m.get("size") or 0) / 2**20),
                           "vram_mb": round((m.get("size_vram") or 0) / 2**20)} for m in loaded if m is not hit]}
        if hit:
            size, vram = hit.get("size") or 0, hit.get("size_vram") or 0
            pct = round(100 * vram / size) if size else 0
            out.update(size_mb=round(size / 2**20), vram_mb=round(vram / 2**20), gpu_pct=pct,
                       context=hit.get("context_length"), expires=hit.get("expires_at"))
            if pct >= 99:
                out["verdict"], out["message"] = "gpu", "Läuft komplett auf der Grafikkarte."
            elif pct <= 0:
                out["verdict"], out["message"] = "cpu", ("Läuft nur auf dem Prozessor. Sieht der Ollama-Container die Grafikkarte? "
                                                         "Er muss mit --gpus all gestartet sein.")
            else:
                out["verdict"], out["message"] = "mixed", (f"Nur {pct} % auf der Grafikkarte, der Rest auf dem Prozessor – das macht es "
                                                           "langsam. Das Modell passt nicht in den freien Grafikspeicher: kleineres Modell "
                                                           "wählen oder andere Modelle entladen.")
        else:
            out["message"] = ("Modell ist gerade nicht geladen (wird nach 30 Minuten ohne Ereignis entladen). "
                              "„Laden & prüfen“ lädt es jetzt.")
        return out


PLACEHOLDERS = ("{personen}", "{namen}", "{kamera}", "{kennzeichen}", "{uhrzeit}")


def render_prompt(prompt: str, info: dict) -> str:
    """Platzhalter in der Anweisung füllen. {personen} ist ein ganzer Satz (leer, wenn niemand erkannt wurde)."""
    names = info.get("names") or []
    if names:
        who = " und ".join(names) if len(names) <= 2 else ", ".join(names[:-1]) + " und " + names[-1]
        ex = names[0]
        sent = (f"Die Gesichtserkennung hat auf diesem Bild erkannt: {who}. Verwende den Namen statt „eine Frau“, "
                f"„ein Mann“ oder „eine Person“ – also z. B. „{ex} steht vor dem Tor“ statt „Eine Frau steht vor dem Tor“. "
                "Andere, nicht erkannte Personen nicht benennen.")
        # Ältere/eigene Anweisungen ohne Platzhalter: die Namen trotzdem mitgeben
        if "{personen}" not in prompt and "{namen}" not in prompt:
            prompt = f"{prompt} {sent}"
    else:
        sent = "Nenne keine Namen."
    plate = info.get("plate") or ""
    if plate and info.get("owner"):
        plate = f"{plate} ({info['owner']})"
    ts = info.get("ts")
    rep = {"{personen}": sent, "{namen}": ", ".join(names) or "niemand", "{kamera}": info.get("camera") or "",
           "{kennzeichen}": plate or "unbekannt", "{uhrzeit}": time.strftime("%H:%M", time.localtime(ts)) if ts else ""}
    for k, v in rep.items():
        prompt = prompt.replace(k, v)
    return " ".join(prompt.split())


def finalize(text: str, info: dict, c) -> str:
    """Kameranamen und erkannte Personen verlässlich in die Beschreibung bringen – kleine Modelle
    vergessen solche Vorgaben aus der Anweisung oft. Ergebnis z. B. „Kamera Hoftor: Melanie öffnet das Tor.“
    oder, wenn das Modell den Namen nicht verwendet hat, „Kamera Hoftor · Melanie: Eine Frau öffnet das Tor.“"""
    t = (text or "").strip()
    if not t:
        return t
    cam = (info.get("camera") or "").strip()
    head = []
    if cam and getattr(c, "prefix_camera", True):
        # Hat das Modell den Kameranamen schon selbst vorangestellt? Dann nicht doppelt.
        low = t.lower()
        for p in (cam.lower(), cam.lower().removeprefix("kamera ").strip()):
            if p and low.startswith(p):
                t = t[len(p):].lstrip(" :–-·,").strip()
                break
        head.append(cam)
    names = [n for n in (info.get("names") or []) if n]
    if names and getattr(c, "prefix_names", True):
        if not any(n.lower() in t.lower() for n in names):
            t = name_subject(t, names)          # „Eine Frau mit Schal …“ -> „Melanie mit Schal …“
        missing = [n for n in names if n.lower() not in t.lower()]
        if missing:
            head.append(", ".join(missing))
    if not head or not t:
        return t or (" · ".join(head))
    return f"{' · '.join(head)}: {t[:1].upper() + t[1:]}"[:320]


_ADJ = r"(?:(?:junge|jüngere|ältere|erwachsene|große|kleine|schlanke|dunkel gekleidete|hell gekleidete)[rn]?\s+)?"
_ONE = re.compile(r"\b(?:[Ee]ine?|[Dd]ie|[Dd]er)\s+" + _ADJ +
                  r"(?:Frau|Mann|Person|Mensch|Dame|Herr|Fußgängerin|Fußgänger|Radfahrerin|Radfahrer|Jugendliche[r]?)\b")
_BARE = re.compile(r"^" + _ADJ +
                   r"(?:Frau|Mann|Person|Mensch|Dame|Herr|Fußgängerin|Fußgänger)\b", re.IGNORECASE)
_TWO = re.compile(r"\b(?:[Zz]wei\s+(?:Personen|Menschen|Frauen|Männer|Leute)|"
                  r"[Ee]ine?\s+(?:Frau|Mann|Person)\s+und\s+(?:eine?|ein)\s+(?:Frau|Mann|Person))\b")


def name_subject(t: str, names: list[str]) -> str:
    """Allgemeine Bezeichnung durch den erkannten Namen ersetzen – nur wenn eindeutig ist, wer gemeint ist."""
    if len(names) == 1:
        hits = _ONE.findall(t)
        if len(hits) == 1:
            return _ONE.sub(names[0], t, count=1)
        if not hits and _BARE.match(t):
            return _BARE.sub(names[0], t, count=1)
        return t
    if len(names) == 2 and len(_TWO.findall(t)) == 1 and not _ONE.search(_TWO.sub("", t)):
        return _TWO.sub(f"{names[0]} und {names[1]}", t, count=1)
    return t


def clean(text: str) -> str:
    t = " ".join((text or "").replace("*", "").split()).strip().strip('"„“').strip()
    for prefix in ("Auf dem Bild ist zu sehen, dass ", "Auf dem Bild ist zu sehen: ", "Das Bild zeigt "):
        if t.startswith(prefix):
            t = t[len(prefix):]
            t = t[:1].upper() + t[1:]
    return t[:300]


# Prüfung: kleiner Bildausschnitt, ein Wort als Antwort – schnell und robust auch für kleine Modelle
VERIFY_PROMPT = ("Bildausschnitt einer Überwachungskamera. Was ist darauf eindeutig zu erkennen? Antworte mit genau "
                 "einem Wort aus dieser Liste: Person, Hund, Katze, Vogel, Auto, Fahrrad, Motorrad, Nichts. "
                 "Schatten, Spiegelungen, Türgriffe, Pflanzen, Säcke und andere Gegenstände sind „Nichts“.")
WORD = {"person": "person", "dog": "hund", "cat": "katze", "bird": "vogel", "car": "auto", "truck": "auto",
        "bus": "auto", "bicycle": "fahrrad", "motorcycle": "motorrad"}
SEEN = {"person": "person", "mensch": "person", "mann": "person", "frau": "person", "kind": "person",
        "hund": "hund", "katze": "katze", "vogel": "vogel", "auto": "auto", "fahrzeug": "auto", "lkw": "auto",
        "wagen": "auto", "fahrrad": "fahrrad", "motorrad": "motorrad", "nichts": "nichts", "nein": "nichts",
        "schatten": "nichts", "gegenstand": "nichts", "keine": "nichts", "kein": "nichts", "leer": "nichts"}
SEEN_LABEL = {"person": "person", "hund": "dog", "katze": "cat", "vogel": "bird", "auto": "car",
              "fahrrad": "bicycle", "motorrad": "motorcycle"}


def crop_jpeg(img: np.ndarray, box, size: int = 448) -> bytes | None:
    """Quadratischer Ausschnitt um das Objekt mit etwas Umgebung."""
    try:
        H, W = img.shape[:2]
        x1, y1, x2, y2 = [float(v) for v in box]
        side = max(x2 - x1, y2 - y1) * 1.5 + 16
        cx, cy = (x1 + x2) / 2, (y1 + y2) / 2
        sx1, sy1 = int(max(0, cx - side / 2)), int(max(0, cy - side / 2))
        sx2, sy2 = int(min(W, cx + side / 2)), int(min(H, cy + side / 2))
        crop = img[sy1:sy2, sx1:sx2]
        if not crop.size:
            return None
        s = size / max(crop.shape[:2])
        if s < 1:
            crop = cv2.resize(crop, (max(1, int(crop.shape[1] * s)), max(1, int(crop.shape[0] * s))),
                              interpolation=cv2.INTER_AREA)
        ok, buf = cv2.imencode(".jpg", crop, [cv2.IMWRITE_JPEG_QUALITY, 85])
        return buf.tobytes() if ok else None
    except Exception:
        return None


def group_of(label: str) -> str:
    return GROUPS.get(label, label)
