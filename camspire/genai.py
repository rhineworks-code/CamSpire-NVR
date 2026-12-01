"""KI-Beschreibung von Ereignissen mit einem lokalen Bild-Sprachmodell.

Nach dem Ende eines Ereignisses wird der Snapshot an Ollama (oder einen OpenAI-kompatiblen Server, z. B.
LM Studio, vLLM, LocalAI) geschickt. Die Antwort („Paketbote in gelber Jacke legt einen Karton ab“) wird am
Ereignis gespeichert, ist durchsuchbar, geht an Home Assistant und ersetzt still die Push-Meldung.
"""
from __future__ import annotations

import base64
import logging
import queue
import threading
import time

import httpx

log = logging.getLogger("camspire.genai")


class GenAi:
    def __init__(self, ctx) -> None:
        self.ctx = ctx
        self.q: queue.Queue = queue.Queue(maxsize=200)
        self.done = 0
        self.failed = 0
        self.last_error: str | None = None
        self.last_ms = 0
        threading.Thread(target=self._loop, name="genai", daemon=True).start()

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
                "last_error": self.last_error, "last_ms": self.last_ms}

    # ------------------------------------------------------------------ Modell fragen
    def describe_image(self, jpeg: bytes, prompt: str | None = None, cfg=None) -> str:
        c = cfg or self.cfg
        prompt = prompt or c.prompt
        img = base64.b64encode(jpeg).decode()
        url = c.url.rstrip("/")
        t0 = time.time()
        if c.provider == "ollama":
            r = httpx.post(f"{url}/api/generate", timeout=c.timeout, json={
                "model": c.model, "prompt": prompt, "images": [img], "stream": False,
                "options": {"temperature": 0.2, "num_predict": 80}, "keep_alive": "30m"})
            if r.status_code != 200:
                raise RuntimeError(f"Ollama {r.status_code}: {r.text[:200]}")
            text = r.json().get("response", "")
        else:
            base = url if url.endswith("/v1") else f"{url}/v1"
            headers = {"Authorization": f"Bearer {c.api_key}"} if c.api_key else {}
            r = httpx.post(f"{base}/chat/completions", timeout=c.timeout, headers=headers, json={
                "model": c.model, "temperature": 0.2, "max_tokens": 80,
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
        text = self.describe_image(path.read_bytes())
        if not text:
            return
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
        push = getattr(self.ctx, "push", None)
        if push and self.cfg.push_update:
            push.describe(ev["id"], text)


def clean(text: str) -> str:
    t = " ".join((text or "").replace("*", "").split()).strip().strip('"„“').strip()
    for prefix in ("Auf dem Bild ist zu sehen, dass ", "Auf dem Bild ist zu sehen: ", "Das Bild zeigt "):
        if t.startswith(prefix):
            t = t[len(prefix):]
            t = t[:1].upper() + t[1:]
    return t[:300]
