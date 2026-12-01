"""Firebase Cloud Messaging (HTTP v1) für die Android-App.

Braucht den Dienstkonto-Schlüssel des Firebase-Projekts (JSON), der in den Einstellungen hochgeladen wird
und als `firebase-service-account.json` neben der config.yml liegt. Der OAuth-Token wird selbst signiert
(RS256 mit cryptography – keine zusätzliche Bibliothek nötig) und 50 Minuten zwischengespeichert.
"""
from __future__ import annotations

import base64
import json
import logging
import threading
import time
from pathlib import Path

import httpx

log = logging.getLogger("camspire.fcm")

SCOPE = "https://www.googleapis.com/auth/firebase.messaging"


class FcmError(Exception):
    def __init__(self, msg: str, unregistered: bool = False) -> None:
        super().__init__(msg)
        self.unregistered = unregistered


def _b64(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def validate(raw: str | bytes) -> dict:
    """Prüft einen hochgeladenen Dienstkonto-Schlüssel und gibt ihn als dict zurück."""
    try:
        sa = json.loads(raw)
    except ValueError:
        raise ValueError("Keine gültige JSON-Datei")
    if sa.get("type") != "service_account" or not sa.get("private_key") or not sa.get("client_email") or not sa.get("project_id"):
        raise ValueError("Das ist kein Dienstkonto-Schlüssel (Firebase → Projekteinstellungen → Dienstkonten → "
                         "„Neuen privaten Schlüssel generieren“)")
    return sa


class Fcm:
    def __init__(self, key_file: Path) -> None:
        self.key_file = key_file
        self._sa: dict | None = None
        self._token: tuple[str, float] | None = None
        self._lock = threading.Lock()
        self.reload()

    def reload(self) -> None:
        with self._lock:
            self._token = None
            self._sa = None
            if self.key_file.exists():
                try:
                    self._sa = validate(self.key_file.read_text())
                except Exception as e:
                    log.warning("Firebase-Schlüssel ungültig: %s", e)

    @property
    def enabled(self) -> bool:
        return self._sa is not None

    def info(self) -> dict:
        if not self._sa:
            return {"enabled": False}
        return {"enabled": True, "project_id": self._sa["project_id"], "client_email": self._sa["client_email"]}

    def save(self, raw: str | bytes) -> dict:
        sa = validate(raw)
        self.key_file.write_text(json.dumps(sa))
        try:
            self.key_file.chmod(0o600)
        except OSError:
            pass
        self.reload()
        self._access_token()          # gleich prüfen, ob Google den Schlüssel annimmt
        return self.info()

    def remove(self) -> None:
        self.key_file.unlink(missing_ok=True)
        self.reload()

    # ------------------------------------------------------------------ OAuth
    def _access_token(self) -> str:
        with self._lock:
            if self._token and self._token[1] > time.time() + 60:
                return self._token[0]
            sa = self._sa
            if not sa:
                raise FcmError("Firebase ist nicht eingerichtet")
            from cryptography.hazmat.primitives import hashes, serialization
            from cryptography.hazmat.primitives.asymmetric import padding
            now = int(time.time())
            header = _b64(json.dumps({"alg": "RS256", "typ": "JWT", "kid": sa.get("private_key_id", "")}).encode())
            claims = _b64(json.dumps({"iss": sa["client_email"], "scope": SCOPE, "aud": sa.get("token_uri") or
                                      "https://oauth2.googleapis.com/token", "iat": now, "exp": now + 3600}).encode())
            key = serialization.load_pem_private_key(sa["private_key"].encode(), password=None)
            sig = key.sign(f"{header}.{claims}".encode(), padding.PKCS1v15(), hashes.SHA256())
            jwt = f"{header}.{claims}.{_b64(sig)}"
            try:
                r = httpx.post(sa.get("token_uri") or "https://oauth2.googleapis.com/token", timeout=15,
                               data={"grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer", "assertion": jwt})
            except httpx.HTTPError as e:
                raise FcmError(f"Google nicht erreichbar: {e}")
            if r.status_code != 200:
                raise FcmError(f"Google lehnt den Schlüssel ab: {r.text[:200]}")
            d = r.json()
            self._token = (d["access_token"], time.time() + int(d.get("expires_in", 3600)))
            return self._token[0]

    # ------------------------------------------------------------------ Senden
    def send(self, token: str, data: dict, high: bool = True, ttl: int = 3600) -> None:
        """Daten-Nachricht an die App – sie baut die Benachrichtigung selbst (Bild, Knöpfe, Kanal)."""
        project = self._sa["project_id"] if self._sa else ""
        body = {"message": {
            "token": token,
            "data": {k: (v if isinstance(v, str) else json.dumps(v)) for k, v in data.items() if v is not None},
            "android": {"priority": "HIGH" if high else "NORMAL", "ttl": f"{ttl}s"},
        }}
        try:
            r = httpx.post(f"https://fcm.googleapis.com/v1/projects/{project}/messages:send", timeout=15,
                           headers={"Authorization": f"Bearer {self._access_token()}"}, json=body)
        except httpx.HTTPError as e:
            raise FcmError(f"Firebase nicht erreichbar: {e}")
        if r.status_code == 200:
            return
        try:
            err = r.json().get("error", {})
        except ValueError:
            err = {}
        status = err.get("status", "")
        codes = {d.get("errorCode") for d in err.get("details", []) if isinstance(d, dict)}
        gone = r.status_code == 404 or "UNREGISTERED" in codes or status == "NOT_FOUND"
        if r.status_code == 401:
            with self._lock:
                self._token = None
        raise FcmError(f"{r.status_code} {status}: {err.get('message', r.text[:150])}", unregistered=gone)
