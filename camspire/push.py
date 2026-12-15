"""Push-Benachrichtigungen (Web Push mit VAPID) – funktioniert in Chrome/Edge/Firefox und
auf iPhone/iPad, sobald CamSpire als App installiert ist (iOS 16.4+). Braucht HTTPS."""
from __future__ import annotations

import base64
import json
import os
import logging
import queue
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any

import httpx

from .db import Database

log = logging.getLogger("camspire.push")

SCHEMA = """
CREATE TABLE IF NOT EXISTS push_subs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    endpoint TEXT UNIQUE NOT NULL,
    p256dh TEXT NOT NULL, auth TEXT NOT NULL,
    name TEXT, prefs TEXT DEFAULT '{}',
    created REAL, last_ok REAL, last_error TEXT
);
"""

GROUP_DE = {"person": "Person", "vehicle": "Fahrzeug", "animal": "Tier"}
LABEL_DE = {"person": "Person", "car": "Auto", "truck": "LKW", "bus": "Bus", "motorcycle": "Motorrad",
            "bicycle": "Fahrrad", "dog": "Hund", "cat": "Katze", "bird": "Vogel", "horse": "Pferd"}
# VAPID verlangt eine Kontaktadresse als mailto:-Link (wird von Google/Apple/Mozilla nicht geprüft)
# Zentrales Relay für die Android-App (kennt den Firebase-Schlüssel, sieht nur verschlüsselte Meldungen).
# Mehrere Adressen: die erste erreichbare wird genommen (neue Adresse zuerst, die alte bleibt als Rückfall).
# CAMSPIRE_PUSH_RELAY setzt eine eigene Adresse, leer gesetzt = App-Push aus; eigenes Relay siehe relay/README.
DEFAULT_RELAYS = ["https://push.camspire.de", "https://camspire-push.lws88.de"]
RELAY_CACHE_S = 600
RELAY_TOKEN = os.environ.get("CAMSPIRE_PUSH_RELAY_TOKEN", "")
CONTACT = os.environ.get("CAMSPIRE_PUSH_CONTACT", "mailto:camspire-nvr@users.noreply.github.com")
DEFAULT_PREFS = {"enabled": True, "cameras": None, "groups": ["person"], "faces": "all", "cooldown": 60,
                 "quiet_from": "", "quiet_to": "",
                 "armed_only": True,      # nur, wenn CamSpire scharf geschaltet ist
                 "zones": None,           # None = überall, sonst ["kamera:zone_oder_linie", …]
                 "alerts": True,          # Linie überquert / Verweilen melden
                 "plates": "all",         # Fahrzeuge: all | unknown | known
                 "doorbell": True,        # Klingeln (auch wenn unscharf)
                 "packages": True,        # Paket abgelegt / weggenommen
                 "tamper": True,          # Sabotage-Verdacht (immer)
                 "sounds": True,          # Geräusche (Rauchmelder immer, sonst nur wenn scharf – wie Ereignisse)
                 "muted_until": 0}


class Push:
    def __init__(self, db: Database, key_dir: Path, auth, ctx) -> None:
        self.db, self.auth, self.ctx = db, auth, ctx
        self.db.conn.executescript(SCHEMA)
        self.key_file = key_dir / "vapid_private.pem"
        self.vapid = self._load_keys()
        from .fcm import Fcm
        self.fcm = Fcm(key_dir / "firebase-service-account.json")
        self._relay_active: tuple[str, float] | None = None      # (Adresse, geprüft um)
        self._codes: dict[str, tuple[int, float, str]] = {}     # Kopplungs-Code -> (Benutzer, gültig bis, Gerätename)
        self.q: "queue.Queue[tuple[float, dict]]" = queue.Queue()
        self.pool = ThreadPoolExecutor(max_workers=4, thread_name_prefix="push")
        self._last: dict[tuple, float] = {}
        self._sent: dict[str, list[tuple[dict, dict]]] = {}   # Ereignis -> gesendete Meldungen (für KI-Beschreibung)
        self.sent = 0
        self.rx: dict[int, tuple[float, str | None]] = {}   # Gerät -> (Empfang bestätigt um, Fehler in der App)
        self._rx_wait = threading.Condition()
        threading.Thread(target=self._loop, name="push", daemon=True).start()

    # ------------------------------------------------------------------ Schlüssel
    def _load_keys(self):
        from py_vapid import Vapid02
        self.key_file.parent.mkdir(parents=True, exist_ok=True)
        if self.key_file.exists():
            v = Vapid02.from_file(str(self.key_file))
        else:
            v = Vapid02()
            v.generate_keys()
            v.save_key(str(self.key_file))
            log.info("Push-Schlüssel erzeugt (%s)", self.key_file)
        return v

    @property
    def public_key(self) -> str:
        from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
        raw = self.vapid.public_key.public_bytes(Encoding.X962, PublicFormat.UncompressedPoint)
        return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()

    # ------------------------------------------------------------------ Abos
    def subscribe(self, uid: int, sub: dict, name: str, prefs: dict | None) -> int:
        keys = sub.get("keys") or {}
        if not sub.get("endpoint") or not keys.get("p256dh") or not keys.get("auth"):
            raise ValueError("Ungültiges Push-Abo")
        p = {**DEFAULT_PREFS, **(prefs or {})}
        self.db.execute(
            "INSERT INTO push_subs (user_id, endpoint, p256dh, auth, name, prefs, created) VALUES (?,?,?,?,?,?,?) "
            "ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id, p256dh=excluded.p256dh, auth=excluded.auth, "
            "name=excluded.name", (uid, sub["endpoint"], keys["p256dh"], keys["auth"], name[:80], json.dumps(p), time.time()))
        r = self.db.one("SELECT id FROM push_subs WHERE endpoint=?", (sub["endpoint"],))
        return int(r["id"])

    def list(self, uid: int) -> list[dict]:
        rows = self.db.query("SELECT id, endpoint, name, prefs, created, last_ok, last_error FROM push_subs WHERE user_id=? "
                             "ORDER BY created", (uid,))
        for r in rows:
            r["prefs"] = {**DEFAULT_PREFS, **json.loads(r["prefs"] or "{}")}
            r["kind"] = "app" if r["endpoint"].startswith("fcm:") else "web"
            if r["kind"] == "app":
                r["endpoint"] = "fcm"          # Token nicht herausgeben
                rx = self.rx.get(r["id"])
                r["last_rx"], r["rx_error"] = (rx if rx else (None, None))
        return rows

    # ------------------------------------------------------------------ Android-App (Firebase)
    def app_code(self, uid: int, name: str) -> str:
        """Einmal-Code, mit dem sich die App (die kein Anmelde-Cookie hat) für diesen Benutzer anmeldet."""
        import secrets
        now = time.time()
        self._codes = {c: v for c, v in self._codes.items() if v[1] > now}
        code = secrets.token_urlsafe(24)
        self._codes[code] = (uid, now + 600, name[:80] or "Android-App")
        return code

    def register_app(self, code: str, token: str, name: str | None) -> dict:
        import secrets
        v = self._codes.pop(code, None)
        if not v or v[1] < time.time():
            raise PermissionError("Kopplungs-Code ungültig oder abgelaufen – in der App erneut „Aktivieren“ tippen")
        if not token or len(token) > 4096:
            raise ValueError("Ungültiger Firebase-Token")
        uid, _, cname = v
        secret = secrets.token_urlsafe(24)
        # Ende-zu-Ende-Schlüssel: nur dieser Server und die App kennen ihn – das Relay sieht nur Chiffretext
        kid, key = secrets.token_hex(4), base64.b64encode(secrets.token_bytes(32)).decode()
        keyinfo = f"fcmk:{kid}:{key}"
        endpoint = f"fcm:{token}"
        old = self.db.one("SELECT id, prefs FROM push_subs WHERE endpoint=?", (endpoint,))
        if old:
            self.db.execute("UPDATE push_subs SET user_id=?, auth=?, name=?, p256dh=? WHERE id=?",
                            (uid, secret, (name or cname)[:80], keyinfo, old["id"]))
            sid = old["id"]
        else:
            self.db.execute("INSERT INTO push_subs (user_id, endpoint, p256dh, auth, name, prefs, created) VALUES (?,?,?,?,?,?,?)",
                            (uid, endpoint, keyinfo, secret, (name or cname)[:80], json.dumps(DEFAULT_PREFS), time.time()))
            sid = self.db.one("SELECT id FROM push_subs WHERE endpoint=?", (endpoint,))["id"]
        log.info("Android-App gekoppelt (%s)", name or cname)
        return {"id": int(sid), "secret": secret, "kid": kid, "key": key}

    def app_token(self, sid: int, secret: str, token: str) -> None:
        """Firebase erneuert Tokens gelegentlich – die App meldet den neuen."""
        r = self.db.one("SELECT auth, endpoint FROM push_subs WHERE id=?", (sid,))
        if not r or not r["endpoint"].startswith("fcm:") or r["auth"] != secret:
            raise PermissionError("unbekanntes Gerät")
        if r["endpoint"] != f"fcm:{token}":
            log.info("Android-App: neuer Firebase-Token übernommen (Gerät %s)", sid)
        self.db.execute("UPDATE push_subs SET endpoint=? WHERE id=?", (f"fcm:{token}", sid))

    def app_ack(self, sid: int, secret: str, error: str | None) -> None:
        """Die App bestätigt den Empfang einer Meldung (oder meldet, dass sie sie nicht öffnen konnte)."""
        r = self.db.one("SELECT auth FROM push_subs WHERE id=?", (sid,))
        if not r or r["auth"] != secret:
            raise PermissionError("unbekanntes Gerät")
        if error:
            log.warning("Android-App (Gerät %s) konnte eine Meldung nicht anzeigen: %s", sid, error)
        with self._rx_wait:
            self.rx[sid] = (time.time(), (error or None) and error[:200])
            self._rx_wait.notify_all()

    def update(self, uid: int, sid: int, prefs: dict | None, name: str | None) -> None:
        r = self.db.one("SELECT prefs FROM push_subs WHERE id=? AND user_id=?", (sid, uid))
        if not r:
            raise ValueError("Gerät nicht gefunden")
        if prefs is not None:
            p = {**DEFAULT_PREFS, **json.loads(r["prefs"] or "{}"), **prefs}
            self.db.execute("UPDATE push_subs SET prefs=? WHERE id=?", (json.dumps(p), sid))
        if name is not None:
            self.db.execute("UPDATE push_subs SET name=? WHERE id=?", (name[:80], sid))

    def delete(self, uid: int, sid: int | None = None, endpoint: str | None = None) -> None:
        if sid is not None:
            self.db.execute("DELETE FROM push_subs WHERE id=? AND user_id=?", (sid, uid))
        elif endpoint:
            self.db.execute("DELETE FROM push_subs WHERE endpoint=? AND user_id=?", (endpoint, uid))

    # ------------------------------------------------------------------ Senden
    def event(self, ev: dict) -> None:
        """Neues Ereignis: kurz warten (bestes Bild, evtl. erkanntes Gesicht/Kennzeichen), dann senden."""
        cam = self.ctx.cfg.cameras.get(ev["camera"])
        delay = 4.5 if (cam and cam.plates and ev.get("grp") == "vehicle") else 2.5
        self.q.put((time.time() + delay, ev))

    def alert(self, ev: dict, alert: dict) -> None:
        """Linie überquert / Verweilen: ersetzt die Meldung des Ereignisses (gleicher Tag)."""
        self.q.put((time.time() + 0.5, {**ev, "_alert": alert}))

    def special(self, ev: dict) -> None:
        """Klingel / Paket: sofort, unabhängig von scharf/unscharf und Pause."""
        threading.Thread(target=self._special, args=(ev,), daemon=True).start()

    def _special(self, ev: dict) -> None:
        cams = self.ctx.cfg.cameras
        cid = ev["camera"]
        cam_name = cams[cid].name if cid in cams else cid
        when = time.strftime("%H:%M:%S", time.localtime(ev["start_ts"]))
        sig = self.auth.sign(f"img:{ev['id']}", ttl=7 * 86400)
        base = {"image": f"/api/push/image/{ev['id']}?sig={sig}" if ev.get("snapshot") else None,
                "event_id": ev["id"], "ts": ev["start_ts"]}
        if ev.get("grp") == "tamper":
            pref = "tamper"
            base.update(title=f"⚠️ {cam_name}: {ev.get('sub_label') or 'Sabotage-Verdacht'}", body=f"{when} · Kamera prüfen",
                        tag=f"tamper-{cid}", url=f"/#/live?cam={cid}", channel="events")
            actions = [{"action": "open", "title": "📹 Live ansehen"}, {"action": "mute", "title": "🔕 1 Std. stumm"}]
        elif ev.get("grp") == "sound":
            pref = "sounds"
            base.update(title=f"🔊 {ev.get('sub_label') or 'Geräusch'} – {cam_name}", body=f"{when} · tippen für den Clip",
                        tag=f"sound-{cid}", url=f"/#/events?ev={ev['id']}&play=1", channel="events")
            actions = [{"action": "clip", "title": "▶ Clip ansehen"}, {"action": "mute", "title": "🔕 1 Std. stumm"}]
        elif ev["label"] == "doorbell":
            pref = "doorbell"
            base.update(title=f"🔔 Es klingelt – {cam_name}", body=f"{when} · tippen für Live-Bild",
                        tag=f"ring-{cid}", url=f"/#/live?cam={cid}&ring=1", require_interaction=True,
                        vibrate=[400, 150, 400, 150, 400, 150, 800])
            actions = [{"action": "open", "title": "📹 Live ansehen"}, {"action": "mute", "title": "🔕 1 Std. stumm"}]
        else:
            pref = "packages"
            taken = ev["label"] == "package_taken"
            who = f" – {ev['sub_label']}" if ev.get("sub_label") else ""
            base.update(title=f"📦 Paket {'weggenommen' if taken else 'abgelegt'} – {cam_name}", body=f"{when}{who}",
                        tag=f"pkg-{cid}", url=f"/#/events?ev={ev['id']}&play=1")
            actions = [{"action": "clip", "title": "▶ Clip ansehen"}, {"action": "mute", "title": "🔕 1 Std. stumm"}]
        now = time.time()
        armed = self.ctx.alarm.armed() if getattr(self.ctx, "alarm", None) else True
        for s in self.db.query("SELECT * FROM push_subs"):
            p = {**DEFAULT_PREFS, **json.loads(s["prefs"] or "{}")}
            if not p["enabled"] or not p.get(pref, True) or now < float(p.get("muted_until") or 0):
                continue
            urgent = pref == "tamper" or (pref == "sounds" and ev["label"] in ("smoke_alarm", "glass"))
            if self._quiet(p) and not urgent:
                continue
            if pref == "sounds" and p.get("armed_only") and not armed and ev["label"] != "smoke_alarm":
                continue
            if p["cameras"] is not None and cid not in p["cameras"]:
                continue
            user = self.auth.get(s["user_id"])
            if not user or not user.cam_ok(cid) or not (user.can("live") or user.can("events")):
                continue
            msig = self.auth.sign(f"mute:{s['id']}", ttl=7 * 86400)
            payload = {**base, "actions": actions, "mute": f"/api/push/mute/{s['id']}?sig={msig}"}
            self._remember(ev["id"], s, payload)
            self.pool.submit(self._send, s, payload)

    def mute(self, sid: int, seconds: int = 3600) -> None:
        r = self.db.one("SELECT prefs FROM push_subs WHERE id=?", (sid,))
        if not r:
            raise ValueError("Gerät nicht gefunden")
        p = {**DEFAULT_PREFS, **json.loads(r["prefs"] or "{}"), "muted_until": time.time() + seconds}
        self.db.execute("UPDATE push_subs SET prefs=? WHERE id=?", (json.dumps(p), sid))

    def _loop(self) -> None:
        pending: list[tuple[float, dict]] = []
        while True:
            try:
                timeout = max(0.1, min((t for t, _ in pending), default=time.time() + 1) - time.time())
                pending.append(self.q.get(timeout=timeout))
            except queue.Empty:
                pass
            now = time.time()
            due = [p for p in pending if p[0] <= now]
            pending = [p for p in pending if p[0] > now]
            for _, ev in due:
                try:
                    self._dispatch(ev)
                except Exception:
                    log.exception("Push")

    def _live_event(self, ev: dict) -> dict:
        """Aktuellen Stand holen (Gesicht kann inzwischen erkannt sein)."""
        em = getattr(self.ctx, "events", None)
        a = em.active.get(ev["id"]) if em else None
        if a is not None:
            ev = {**ev, **a.payload()}
        else:
            r = self.db.one("SELECT sub_label FROM events WHERE id=?", (ev["id"],))
            if r and r["sub_label"]:
                ev = {**ev, "sub_label": r["sub_label"]}
        return ev

    @staticmethod
    def _quiet(p: dict) -> bool:
        a, b = p.get("quiet_from") or "", p.get("quiet_to") or ""
        if not a or not b:
            return False
        now = time.strftime("%H:%M")
        return (a <= now < b) if a < b else (now >= a or now < b)

    def _dispatch(self, ev: dict) -> None:
        alert = ev.pop("_alert", None)
        ev = self._live_event(ev)
        cams = self.ctx.cfg.cameras
        cam_name = cams[ev["camera"]].name if ev["camera"] in cams else ev["camera"]
        who = ev.get("sub_label")
        what = LABEL_DE.get(ev["label"], ev["label"])
        plate = ev.get("plate")
        subject = who or (plate if plate and ev["grp"] == "vehicle" else None) or what
        if alert and alert["kind"] == "line":
            title = f"{subject} überquert {alert['name']} – {cam_name}"
        elif alert and alert["kind"] == "loiter":
            title = f"{subject} verweilt in {alert['name']} – {cam_name}"
        else:
            title = f"{subject} – {cam_name}"
        body = time.strftime("%H:%M:%S", time.localtime(alert["ts"] if alert else ev["start_ts"]))
        if plate and who:
            body += f" · {plate}"
        if alert and alert.get("seconds"):
            body += f" · seit {alert['seconds']} s"
        places = sorted(set(ev.get("zones") or []) | set(ev.get("lines") or []))
        if places and not alert:
            body += " · " + ", ".join(places)
        sig = self.auth.sign(f"img:{ev['id']}", ttl=7 * 86400)
        base = {"title": title, "body": body, "tag": f"{ev['camera']}-{ev['grp']}",
                "image": f"/api/push/image/{ev['id']}?sig={sig}", "url": f"/#/events?ev={ev['id']}&play=1",
                "event_id": ev["id"], "ts": alert["ts"] if alert else ev["start_ts"]}
        now = time.time()
        armed = self.ctx.alarm.armed() if getattr(self.ctx, "alarm", None) else True
        for s in self.db.query("SELECT * FROM push_subs"):
            p = {**DEFAULT_PREFS, **json.loads(s["prefs"] or "{}")}
            if not p["enabled"] or self._quiet(p) or now < float(p.get("muted_until") or 0):
                continue
            if p.get("armed_only") and not armed:
                continue
            if p["cameras"] is not None and ev["camera"] not in p["cameras"]:
                continue
            if p["groups"] and ev["grp"] not in p["groups"]:
                continue
            if ev["grp"] == "person" and p["faces"] == "unknown" and who:
                continue
            if ev["grp"] == "person" and p["faces"] == "known" and not who:
                continue
            if ev["grp"] == "vehicle" and p.get("plates") == "unknown" and who:
                continue
            if ev["grp"] == "vehicle" and p.get("plates") == "known" and not who:
                continue
            if p.get("zones"):
                want = set(p["zones"])
                hit = {f"{ev['camera']}:{z}" for z in ([alert["name"]] if alert else places)}
                if not (want & hit):
                    continue
            if alert and not p.get("alerts", True):
                continue
            user = self.auth.get(s["user_id"])
            if not user or not user.can("events") or not user.cam_ok(ev["camera"]):
                continue
            key = (s["id"], ev["camera"], ev["grp"], who or "")
            if not alert:
                if now - self._last.get(key, 0) < int(p.get("cooldown") or 0):
                    continue
                self._last[key] = now
            msig = self.auth.sign(f"mute:{s['id']}", ttl=7 * 86400)
            payload = {**base, "mute": f"/api/push/mute/{s['id']}?sig={msig}",
                       "actions": [{"action": "clip", "title": "▶ Clip ansehen"},
                                   {"action": "mute", "title": "🔕 1 Std. stumm"}]}
            self._remember(ev["id"], s, payload)
            self.pool.submit(self._send, s, payload)

    def _remember(self, eid: str, s: dict, payload: dict) -> None:
        self._sent.setdefault(eid, []).append((s, payload))
        while len(self._sent) > 300:
            self._sent.pop(next(iter(self._sent)))

    def describe(self, eid: str, text: str) -> int:
        """KI-Beschreibung fertig: bereits gesendete Meldung still ersetzen (gleicher Tag, kein zweiter Ton)."""
        sent = self._sent.pop(eid, [])
        for s, payload in sent:
            body = f"{text} · {payload.get('body', '')}".strip(" ·")
            self.pool.submit(self._send, s, {**payload, "body": body, "silent": True})
        return len(sent)

    def _send(self, s: dict, payload: dict) -> bool:
        if s["endpoint"].startswith("fcm:"):
            return self._send_fcm(s, payload)
        from pywebpush import WebPushException, webpush
        info = {"endpoint": s["endpoint"], "keys": {"p256dh": s["p256dh"], "auth": s["auth"]}}
        try:
            webpush(info, json.dumps(payload), vapid_private_key=self.vapid,
                    vapid_claims={"sub": CONTACT}, ttl=3600, timeout=15,
                    headers={"Urgency": "high"})
            self.db.execute("UPDATE push_subs SET last_ok=?, last_error=NULL WHERE id=?", (time.time(), s["id"]))
            self.sent += 1
            return True
        except WebPushException as e:
            code = getattr(e.response, "status_code", None)
            if code in (404, 410):
                log.info("Push-Abo abgelaufen – entfernt (%s)", s.get("name"))
                self.db.execute("DELETE FROM push_subs WHERE id=?", (s["id"],))
            else:
                self.db.execute("UPDATE push_subs SET last_error=? WHERE id=?", (f"{code}: {str(e)[:150]}", s["id"]))
                log.warning("Push fehlgeschlagen (%s): %s", code, e)
        except Exception as e:
            self.db.execute("UPDATE push_subs SET last_error=? WHERE id=?", (f"{type(e).__name__}: {str(e)[:150]}", s["id"]))
            log.warning("Push fehlgeschlagen: %s", e)
        return False

    # ------------------------------------------------------------------ App-Push: direkt oder über das Relay
    @staticmethod
    def relay_candidates() -> list[str]:
        env = os.environ.get("CAMSPIRE_PUSH_RELAY")
        if env is not None:                          # gesetzt (auch leer) = gilt genau so
            return [env.strip().rstrip("/")] if env.strip() else []
        return DEFAULT_RELAYS

    @property
    def relay(self) -> str:
        """Aktive Relay-Adresse – bei mehreren die erste, die antwortet (10 min gemerkt)."""
        cands = self.relay_candidates()
        if len(cands) <= 1:
            return cands[0] if cands else ""
        act = self._relay_active
        if act and time.time() - act[1] < RELAY_CACHE_S:
            return act[0]
        pick = cands[-1]
        for c in cands:
            try:
                r = httpx.get(f"{c}/health", timeout=4)
                if r.status_code == 200 and r.json().get("app") == "camspire-push-relay":
                    pick = c
                    break
            except Exception:
                continue
        self._relay_active = (pick, time.time())
        return pick

    @property
    def app_push_ready(self) -> bool:
        return self.fcm.enabled or bool(self.relay)

    def relay_info(self) -> dict:
        if not self.relay:
            return {"url": "", "ok": False}
        try:
            r = httpx.get(f"{self.relay}/health", timeout=6)
            d = r.json() if r.status_code == 200 else {}
            return {"url": self.relay, "ok": bool(d.get("ok")), "project_id": d.get("project_id"),
                    "error": None if d.get("ok") else (d.get("detail") or f"HTTP {r.status_code}" if r.status_code != 200
                                                       else "Relay hat keinen Firebase-Schlüssel")}
        except Exception as e:
            return {"url": self.relay, "ok": False, "error": f"nicht erreichbar ({type(e).__name__})"}

    @staticmethod
    def _seal(keyinfo: str, data: dict) -> dict | None:
        """Verschlüsselt die Meldung (AES-256-GCM) für die App. None = altes Gerät ohne Schlüssel."""
        if not keyinfo.startswith("fcmk:"):
            return None
        from cryptography.hazmat.primitives.ciphers.aead import AESGCM
        _, kid, key = keyinfo.split(":", 2)
        plain = json.dumps({k: (v if isinstance(v, str) else json.dumps(v)) for k, v in data.items() if v is not None},
                           ensure_ascii=False).encode()
        nonce = os.urandom(12)
        ct = AESGCM(base64.b64decode(key)).encrypt(nonce, plain, None)
        return {"v": "1", "k": kid, "e": base64.b64encode(nonce + ct).decode()}

    def _send_fcm(self, s: dict, payload: dict) -> bool:
        from .fcm import FcmError
        tag = payload.get("tag") or ""
        channel = payload.get("channel") or ("doorbell" if tag.startswith("ring-") else
                                              "packages" if tag.startswith("pkg-") else
                                              "test" if tag == "test" else "events")
        data = {"title": payload.get("title"), "body": payload.get("body"), "tag": tag, "url": payload.get("url") or "/",
                "image": payload.get("image"), "mute": payload.get("mute"), "channel": channel,
                "event_id": payload.get("event_id"), "ts": str(payload.get("ts") or time.time()),
                "silent": "1" if payload.get("silent") else None,
                "actions": payload.get("actions") or []}
        sealed = self._seal(s.get("p256dh") or "", data)
        ttl = 600 if channel == "doorbell" else 3600
        token = s["endpoint"][4:]
        try:
            # Stille Nachträge (KI-Beschreibung) mit normaler Priorität: wecken das Handy nicht extra auf,
            # sondern kommen mit der nächsten Gelegenheit – spart Akku
            high = not payload.get("silent")
            if self.fcm.enabled:                       # eigener Firebase-Schlüssel (nur bei selbst gebauter App)
                self.fcm.send(token, sealed or data, high=high, ttl=ttl)
            elif not self.relay:
                raise FcmError("Kein Push-Relay eingestellt (CAMSPIRE_PUSH_RELAY)")
            elif not sealed:
                raise FcmError("Bitte die App neu koppeln (Mein Konto → Benachrichtigungen → Aus/An)")
            else:
                r = httpx.post(f"{self.relay}/v1/send", timeout=15, json={"token": token, "data": sealed, "ttl": ttl,
                                     "priority": "high" if high else "normal"},
                               headers={"Authorization": f"Bearer {RELAY_TOKEN}"} if RELAY_TOKEN else None)
                if r.status_code == 410:
                    raise FcmError("Gerät abgemeldet", unregistered=True)
                if r.status_code != 200:
                    try:
                        msg = r.json().get("detail")
                    except ValueError:
                        msg = None
                    raise FcmError(f"Push-Relay: {msg or r.status_code}")
            self.db.execute("UPDATE push_subs SET last_ok=?, last_error=NULL WHERE id=?", (time.time(), s["id"]))
            self.sent += 1
            return True
        except httpx.HTTPError as e:
            self._relay_active = None                # beim nächsten Mal Adressen neu prüfen (Rückfall)
            self.db.execute("UPDATE push_subs SET last_error=? WHERE id=?", (f"Push-Relay nicht erreichbar: {type(e).__name__}", s["id"]))
            log.warning("Push-Relay nicht erreichbar: %s", e)
            return False
        except FcmError as e:
            if e.unregistered:
                log.info("App-Gerät abgemeldet – entfernt (%s)", s.get("name"))
                self.db.execute("DELETE FROM push_subs WHERE id=?", (s["id"],))
            else:
                self.db.execute("UPDATE push_subs SET last_error=? WHERE id=?", (str(e)[:200], s["id"]))
                log.warning("Firebase-Push fehlgeschlagen: %s", e)
        except Exception as e:
            self.db.execute("UPDATE push_subs SET last_error=? WHERE id=?", (f"{type(e).__name__}: {str(e)[:150]}", s["id"]))
            log.warning("Firebase-Push fehlgeschlagen: %s", e)
        return False

    def broadcast(self, payload: dict, perm: str = "events", all_cams: bool = False) -> int:
        """Hinweis an alle aktiven Geräte mit Berechtigung (z. B. Tageszusammenfassung)."""
        n, now = 0, time.time()
        for s in self.db.query("SELECT * FROM push_subs"):
            p = {**DEFAULT_PREFS, **json.loads(s["prefs"] or "{}")}
            if not p["enabled"] or self._quiet(p) or now < float(p.get("muted_until") or 0):
                continue
            user = self.auth.get(s["user_id"])
            if not user or not user.can(perm) or (all_cams and not user.is_admin and user.cameras is not None):
                continue
            self.pool.submit(self._send, s, payload)
            n += 1
        return n

    def admins(self, payload: dict) -> int:
        """Hinweis an alle Geräte von Admins (z. B. „Update verfügbar“) – unabhängig von scharf/unscharf."""
        subs = self.db.query("SELECT s.* FROM push_subs s JOIN users u ON u.id=s.user_id WHERE u.role='admin' AND u.disabled=0")
        return sum(1 for s in subs if self._send(s, payload))

    def test(self, uid: int, sid: int | None = None) -> dict[str, Any]:
        subs = self.db.query("SELECT * FROM push_subs WHERE user_id=?" + (" AND id=?" if sid else ""),
                             (uid, sid) if sid else (uid,))
        if not subs:
            return {"ok": False, "message": "Auf diesem Gerät sind keine Benachrichtigungen aktiv"}
        payload = {"title": "CamSpire NVR", "body": "Test-Benachrichtigung – alles funktioniert ✓", "tag": "test", "url": "/"}
        t0 = time.time()
        sent = [s for s in subs if self._send(s, {**payload, "channel": "test"} if s["endpoint"].startswith("fcm:") else payload)]
        ok = len(sent)
        msg = f"An {ok} von {len(subs)} Gerät(en) gesendet"
        apps = [s["id"] for s in sent if s["endpoint"].startswith("fcm:")]
        if apps:
            # auf die Empfangsbestätigung der App warten – „gesendet“ heißt nur: Firebase hat die Meldung angenommen
            got = lambda: [i for i in apps if self.rx.get(i, (0, None))[0] >= t0]
            with self._rx_wait:
                self._rx_wait.wait_for(lambda: len(got()) == len(apps), timeout=12)
            done = got()
            errs = [self.rx[i][1] for i in done if self.rx[i][1]]
            if errs:
                return {"ok": False, "message": f"{msg} – die App konnte sie nicht öffnen: {errs[0]}"}
            if len(done) < len(apps):
                return {"ok": False, "message": f"{msg}, aber das Handy hat den Empfang nicht bestätigt. App einmal öffnen; "
                                                 "hilft das nicht: Benachrichtigungen in der App aus- und wieder einschalten "
                                                 "und den Akku für CamSpire auf „Nicht eingeschränkt“ stellen."}
            msg = f"Auf {len(done)} Gerät(en) angekommen ✓" + (f", {ok - len(apps)} Browser gesendet" if ok > len(apps) else "")
        if ok < len(subs):
            errs = [r["last_error"] for r in self.db.query(
                f"SELECT last_error FROM push_subs WHERE id IN ({','.join('?' * len(subs))}) AND last_error IS NOT NULL",
                [s["id"] for s in subs])]
            if errs:
                msg += f" – Fehler: {errs[0]}"
            elif len(self.db.query("SELECT id FROM push_subs WHERE user_id=?", (uid,))) < len(subs):
                msg += " – Abo war abgelaufen und wurde entfernt, bitte Benachrichtigungen neu aktivieren"
        return {"ok": ok > 0, "message": msg}
