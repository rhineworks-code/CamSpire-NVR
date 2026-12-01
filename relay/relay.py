"""CamSpire Push-Relay – leitet verschlüsselte Meldungen von CamSpire-Servern per Firebase an die Android-App weiter.

Nur das Relay kennt den Firebase-Schlüssel des App-Projekts. CamSpire-Server brauchen dadurch keinerlei Einrichtung.
Der Inhalt ist Ende-zu-Ende verschlüsselt (Schlüssel tauschen Server und App beim Koppeln aus) – das Relay sieht nur
den Geräte-Token und einen verschlüsselten Block. Klartext wird gar nicht erst angenommen.
"""
from __future__ import annotations

import logging
import os
import threading
import time
from collections import defaultdict, deque
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.concurrency import run_in_threadpool

from fcm import Fcm, FcmError

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("relay")

KEY_FILE = Path(os.environ.get("FIREBASE_KEY_FILE", "/data/firebase-service-account.json"))
RELAY_TOKEN = os.environ.get("RELAY_TOKEN", "")            # optional: nur Server mit diesem Token zulassen
PER_TOKEN_MIN = int(os.environ.get("LIMIT_PER_DEVICE_MINUTE", "30"))
PER_TOKEN_DAY = int(os.environ.get("LIMIT_PER_DEVICE_DAY", "2000"))
PER_IP_MIN = int(os.environ.get("LIMIT_PER_SERVER_MINUTE", "300"))
ALLOWED = {"v", "k", "e"}                                   # nur der verschlüsselte Umschlag

fcm = Fcm(KEY_FILE)
app = FastAPI(title="CamSpire Push-Relay", docs_url=None, redoc_url=None)
_hits: dict[str, deque] = defaultdict(deque)
_lock = threading.Lock()
stats = {"sent": 0, "failed": 0, "limited": 0, "started": time.time()}


def _limited(key: str, limit: int, window: float) -> bool:
    now = time.time()
    with _lock:
        q = _hits[key]
        while q and q[0] < now - window:
            q.popleft()
        if len(q) >= limit:
            return True
        q.append(now)
        if len(_hits) > 50000:                              # Speicher begrenzen
            for k in [k for k, v in _hits.items() if not v or v[-1] < now - 86400]:
                _hits.pop(k, None)
        return False


def _client_ip(request: Request) -> str:
    fwd = request.headers.get("x-forwarded-for")
    return (fwd.split(",")[0].strip() if fwd else request.client.host if request.client else "?")


@app.get("/")
@app.get("/health")
def health():
    if not fcm.enabled and KEY_FILE.exists():
        fcm.reload()
    info = fcm.info()
    return {"ok": fcm.enabled, "app": "camspire-push-relay", "project_id": info.get("project_id"),
            "open": not RELAY_TOKEN, "sent": stats["sent"], "uptime": int(time.time() - stats["started"])}


@app.post("/v1/send")
async def send(request: Request):
    if RELAY_TOKEN and request.headers.get("authorization") != f"Bearer {RELAY_TOKEN}":
        raise HTTPException(401, "Relay-Token fehlt oder falsch")
    if not fcm.enabled:
        fcm.reload()
        if not fcm.enabled:
            raise HTTPException(503, "Relay hat keinen Firebase-Schlüssel")
    raw = await request.body()
    if len(raw) > 6000:
        raise HTTPException(413, "Nachricht zu groß")
    try:
        b = await request.json()
    except ValueError:
        raise HTTPException(400, "Kein JSON")
    token = str(b.get("token") or "")
    data = b.get("data") or {}
    if not (20 < len(token) < 4096) or not isinstance(data, dict):
        raise HTTPException(400, "Ungültiger Geräte-Token")
    if set(data) - ALLOWED or not data.get("e") or not all(isinstance(v, str) for v in data.values()):
        raise HTTPException(400, "Nur verschlüsselte CamSpire-Meldungen werden weitergeleitet")
    ip = _client_ip(request)
    if (_limited(f"ip:{ip}", PER_IP_MIN, 60) or _limited(f"t:{token}", PER_TOKEN_MIN, 60)
            or _limited(f"d:{token}", PER_TOKEN_DAY, 86400)):
        stats["limited"] += 1
        raise HTTPException(429, "Zu viele Meldungen – bitte kurz warten")
    ttl = max(0, min(int(b.get("ttl") or 3600), 86400))
    try:
        await run_in_threadpool(fcm.send, token, data, b.get("priority") != "normal", ttl)
    except FcmError as e:
        stats["failed"] += 1
        if e.unregistered:
            raise HTTPException(410, "Gerät abgemeldet")
        log.warning("Firebase-Fehler: %s", e)
        raise HTTPException(502, str(e)[:200])
    stats["sent"] += 1
    return {"ok": True}


if __name__ == "__main__":
    import uvicorn
    if fcm.enabled:
        log.info("Firebase-Projekt: %s", fcm.info()["project_id"])
    else:
        log.warning("Noch kein Firebase-Schlüssel unter %s – Meldungen werden abgelehnt", KEY_FILE)
    uvicorn.run(app, host="0.0.0.0", port=int(os.environ.get("PORT", "8080")), proxy_headers=True,
                forwarded_allow_ips="*", access_log=False)
