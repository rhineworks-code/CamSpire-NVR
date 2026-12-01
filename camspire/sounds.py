"""Geräusch-Erkennung: Ton der Kameras (über go2rtc) mit PANNs Cnn14 (AudioSet) auf der Grafikkarte auswerten.

Je Kamera läuft ein ffmpeg, der den Ton als 16-kHz-Mono liefert. Jede Sekunde wird das letzte 2-s-Fenster
bewertet. Erkannte Geräusche (Glasbruch, Rauchmelder, Hund, Schrei, …) werden zu Ereignissen mit Bild und Clip.
"""
from __future__ import annotations

import json
import logging
import subprocess
import threading
import time
from collections import deque
from pathlib import Path

import numpy as np

from .config import SOUND_NAMES

log = logging.getLogger("camspire.sounds")

# AudioSet-Klassen je Geräusch und Grund-Schwelle (bei min_score 0.35)
CLASSES: dict[str, tuple[list[str], float]] = {
    "glass": (["Shatter", "Glass", "Breaking"], 0.25),
    "smoke_alarm": (["Smoke detector, smoke alarm", "Fire alarm"], 0.25),
    "dog": (["Bark", "Dog", "Bow-wow", "Growling", "Yip"], 0.40),
    "scream": (["Screaming", "Shout", "Yell", "Children shouting", "Battle cry"], 0.35),
    "siren": (["Siren", "Police car (siren)", "Ambulance (siren)", "Fire engine, fire truck (siren)",
               "Civil defense siren", "Emergency vehicle"], 0.40),
    "baby": (["Baby cry, infant cry", "Crying, sobbing"], 0.35),
    "gunshot": (["Gunshot, gunfire", "Explosion", "Machine gun", "Fusillade", "Burst, pop"], 0.35),
    "car_alarm": (["Car alarm"], 0.35),
    "doorbell_sound": (["Doorbell", "Ding-dong"], 0.35),
    "knock": (["Knock"], 0.40),
}
TRANSIENT = {"glass", "gunshot", "knock"}   # kurze Geräusche: ein Treffer genügt


class SoundEngine:
    def __init__(self, ctx, model_dir: Path) -> None:
        self.ctx = ctx
        self.sess = None
        self.labels: list[str] = []
        self.rate = 16000
        self.lock = threading.Lock()
        self.listeners: dict[str, CameraListener] = {}
        self.error: str | None = None
        self.calls = 0
        meta, onnx = model_dir / "audio" / "audio.json", model_dir / "audio" / "audio.onnx"
        if not (meta.exists() and onnx.exists()):
            self.error = "Geräusch-Modell fehlt im Image"
            log.warning("Geräusch-Erkennung nicht verfügbar: %s", self.error)
            return
        try:
            from .runtime import create_session
            m = json.loads(meta.read_text())
            self.labels, self.rate = m["labels"], int(m["sample_rate"])
            self.sess = create_session(str(onnx), "cuda", ctx.cfg.detector.gpu_id)
            self.provider = self.sess.get_providers()[0]
        except Exception as e:
            self.error = str(e)
            log.exception("Geräusch-Modell laden")
            return
        ix = {l: i for i, l in enumerate(self.labels)}
        self.index = {k: [ix[n] for n in names if n in ix] for k, (names, _) in CLASSES.items()}

    @property
    def ready(self) -> bool:
        return self.sess is not None

    def score(self, wave: np.ndarray) -> np.ndarray:
        with self.lock:
            self.calls += 1
            return self.sess.run(None, {"waveform": wave[None].astype(np.float32)})[0][0]

    def apply(self) -> None:
        """Listener passend zur Konfiguration starten/stoppen."""
        want = {cid: cam for cid, cam in self.ctx.cfg.cameras.items() if cam.sounds} if self.ready else {}
        for cid in list(self.listeners):
            if cid not in want:
                self.listeners.pop(cid).stop()
        for cid in want:
            if cid not in self.listeners:
                lst = CameraListener(self, cid)
                self.listeners[cid] = lst
                lst.start()

    def status(self) -> dict:
        return {"ready": self.ready, "error": self.error, "rate": self.rate,
                "cameras": {cid: l.status() for cid, l in self.listeners.items()}}


class CameraListener:
    def __init__(self, engine: SoundEngine, cid: str) -> None:
        self.e, self.cid = engine, cid
        self.running = False
        self.proc: subprocess.Popen | None = None
        self.buf: deque[np.ndarray] = deque()
        self.buf_len = 0
        self.state = "startet"
        self.level = 0.0
        self.last: dict[str, float] = {}        # Geräusch -> zuletzt gemeldet
        self.hits: dict[str, int] = {}
        self.top: list = []

    def start(self) -> None:
        self.running = True
        threading.Thread(target=self._read, name=f"snd-{self.cid}", daemon=True).start()
        threading.Thread(target=self._loop, name=f"sndai-{self.cid}", daemon=True).start()

    def stop(self) -> None:
        self.running = False
        if self.proc and self.proc.poll() is None:
            self.proc.kill()

    def status(self) -> dict:
        return {"state": self.state, "level": round(self.level, 1), "top": self.top}

    def _read(self) -> None:
        rate = self.e.rate
        while self.running:
            cmd = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-nostdin", "-rtsp_transport", "tcp",
                   "-timeout", "10000000", "-i", f"rtsp://127.0.0.1:8554/{self.cid}", "-vn", "-map", "0:a:0",
                   "-ac", "1", "-ar", str(rate), "-f", "s16le", "pipe:1"]
            got = False
            try:
                self.proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
                self.state = "verbindet"
                while self.running:
                    chunk = self.proc.stdout.read(rate // 5 * 2)     # 200 ms
                    if not chunk:
                        break
                    got = True
                    self.state = "hört zu"
                    a = np.frombuffer(chunk, np.int16).astype(np.float32) / 32768.0
                    self.buf.append(a)
                    self.buf_len += len(a)
                    while self.buf_len > rate * 3:
                        self.buf_len -= len(self.buf.popleft())
                err = (self.proc.stderr.read() or b"").decode(errors="ignore") if self.proc.stderr else ""
            except Exception as e:
                err = str(e)
            if not self.running:
                break
            if not got and ("matches no streams" in err or "does not contain any stream" in err or "Stream map" in err):
                self.state = "kein Ton im Stream"
                time.sleep(300)
            else:
                self.state = "getrennt"
                time.sleep(5)

    def _loop(self) -> None:
        rate = self.e.rate
        while self.running:
            time.sleep(1.0)
            if self.buf_len < rate * 2:
                continue
            wave = np.concatenate(list(self.buf))[-rate * 2:]
            rms = float(np.sqrt(np.mean(wave ** 2)) + 1e-9)
            self.level = 20 * np.log10(rms)
            if rms < 1e-4:          # Stille – nichts auszuwerten
                self.top = []
                continue
            try:
                scores = self.e.score(wave)
            except Exception as ex:
                log.warning("[%s] Geräusch-Auswertung: %s", self.cid, ex)
                time.sleep(5)
                continue
            self.top = [(self.e.labels[i], round(float(scores[i]), 2)) for i in np.argsort(-scores)[:3]]
            self._judge(scores)

    def _judge(self, scores: np.ndarray) -> None:
        cfg = self.e.ctx.cfg
        cam = cfg.cameras.get(self.cid)
        if not cam:
            return
        scale = cfg.sounds.min_score / 0.35
        now = time.time()
        for kind in cam.sounds:
            idx = self.e.index.get(kind)
            if not idx:
                continue
            s = float(max(scores[i] for i in idx))
            thr = min(0.95, CLASSES[kind][1] * scale)
            if s < thr:
                self.hits[kind] = 0
                continue
            self.hits[kind] = self.hits.get(kind, 0) + 1
            if kind not in TRANSIENT and self.hits[kind] < 2:
                continue
            if now - self.last.get(kind, 0) < cfg.sounds.cooldown:
                continue
            self.last[kind] = now
            self._report(kind, s, now)

    def _report(self, kind: str, score: float, ts: float) -> None:
        ctx = self.e.ctx
        name = SOUND_NAMES.get(kind, kind)
        log.info("[%s] Geräusch erkannt: %s (%.2f)", self.cid, name, score)
        w = ctx.workers.get(self.cid)
        frame = w.latest_frame() if w else None
        try:
            ev = ctx.events.special(self.cid, kind, "sound", frame, ts - 2, duration=15.0,
                                    sub_label=f"{name} ({round(score * 100)} %)",
                                    alerts=[{"kind": "sound", "name": kind, "ts": round(ts, 1), "score": round(score, 3)}])
            if ctx.mqtt:
                ctx.mqtt.sound(self.cid, kind, score, ev)
        except Exception:
            log.exception("Geräusch-Ereignis")
