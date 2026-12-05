"""Schlanker ONVIF-Client für PTZ (ohne zeep): Profile, Bewegen, Stoppen, Presets.

Authentifizierung per WS-Security UsernameToken (PasswordDigest) mit Ausgleich der Kamera-Uhrzeit.
"""
from __future__ import annotations

import base64
import hashlib
import logging
import os
import time
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone

import httpx

log = logging.getLogger("camspire.onvif")

NS = {
    "s": "http://www.w3.org/2003/05/soap-envelope",
    "tds": "http://www.onvif.org/ver10/device/wsdl",
    "trt": "http://www.onvif.org/ver10/media/wsdl",
    "tptz": "http://www.onvif.org/ver20/ptz/wsdl",
    "tt": "http://www.onvif.org/ver10/schema",
}
WSSE = "http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd"
WSU = "http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-utility-1.0.xsd"
DIGEST = "http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-username-token-profile-1.0#PasswordDigest"
NONCE_T = "http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-soap-message-security-1.0#Base64Binary"


class OnvifError(Exception):
    pass


def _local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def _find(el, name: str):
    """Erstes Element mit diesem lokalen Namen (Namespaces sind bei Kameras oft uneinheitlich)."""
    for e in el.iter():
        if _local(e.tag) == name:
            return e
    return None


def _findall(el, name: str):
    return [e for e in el.iter() if _local(e.tag) == name]


def _f(v: float) -> str:
    return f"{max(-1.0, min(1.0, v)):.3f}"


class Onvif:
    def __init__(self, host: str, port: int, user: str, password: str, timeout: float = 6) -> None:
        self.host, self.port, self.user, self.password = host, port, user, password
        self.device_url = f"http://{host}:{port}/onvif/device_service"
        self.media_url = self.ptz_url = None
        self.profile = None
        self.offset = timedelta(0)
        self.http = httpx.Client(timeout=timeout)
        self.info: dict = {}
        self.timeout_ok: bool | None = None    # versteht die Kamera die Zeitbegrenzung bei ContinuousMove?

    # ------------------------------------------------------------------ SOAP
    def _header(self) -> str:
        if not self.user:
            return ""
        nonce = os.urandom(16)
        created = (datetime.now(timezone.utc) + self.offset).strftime("%Y-%m-%dT%H:%M:%S.000Z")
        digest = base64.b64encode(hashlib.sha1(nonce + created.encode() + self.password.encode()).digest()).decode()
        return (f'<s:Header><wsse:Security xmlns:wsse="{WSSE}" xmlns:wsu="{WSU}" s:mustUnderstand="1">'
                f"<wsse:UsernameToken><wsse:Username>{_x(self.user)}</wsse:Username>"
                f'<wsse:Password Type="{DIGEST}">{digest}</wsse:Password>'
                f'<wsse:Nonce EncodingType="{NONCE_T}">{base64.b64encode(nonce).decode()}</wsse:Nonce>'
                f"<wsu:Created>{created}</wsu:Created></wsse:UsernameToken></wsse:Security></s:Header>")

    def call(self, url: str, body: str, auth: bool = True) -> ET.Element:
        env = (f'<?xml version="1.0" encoding="UTF-8"?><s:Envelope xmlns:s="{NS["s"]}" xmlns:tds="{NS["tds"]}" '
               f'xmlns:trt="{NS["trt"]}" xmlns:tptz="{NS["tptz"]}" xmlns:tt="{NS["tt"]}">'
               f"{self._header() if auth else ''}<s:Body>{body}</s:Body></s:Envelope>")
        try:
            r = self.http.post(url, content=env.encode(), headers={"Content-Type": "application/soap+xml; charset=utf-8"})
        except httpx.HTTPError as e:
            raise OnvifError(f"Kamera nicht erreichbar ({type(e).__name__}) – Adresse/ONVIF-Port prüfen")
        try:
            root = ET.fromstring(r.content)
        except ET.ParseError:
            if r.status_code in (401, 403):
                raise OnvifError("Anmeldung abgelehnt – ONVIF-Benutzer/Passwort prüfen")
            raise OnvifError(f"Keine ONVIF-Antwort (HTTP {r.status_code}) – ONVIF in der Kamera aktiviert? Port richtig?")
        fault = _find(root, "Fault")
        if fault is not None:
            text = " ".join(t.text.strip() for t in _findall(fault, "Text") if t.text) or "Fehler"
            sub = " ".join(_local(v.text or "") for v in _findall(fault, "Value") if v.text)
            if "NotAuthorized" in sub or "authority" in text.lower() or r.status_code in (400, 401) and "auth" in text.lower():
                raise OnvifError("Anmeldung abgelehnt – ONVIF-Benutzer/Passwort prüfen")
            raise OnvifError(f"{text} ({sub})" if sub else text)
        if r.status_code >= 400:
            raise OnvifError(f"HTTP {r.status_code}")
        return root

    # ------------------------------------------------------------------ Verbinden
    def connect(self) -> dict:
        # Uhrzeit der Kamera (ohne Anmeldung) – sonst lehnen viele Kameras den Digest ab
        try:
            root = self.call(self.device_url, "<tds:GetSystemDateAndTime/>", auth=False)
            utc = _find(root, "UTCDateTime")
            if utc is not None:
                d, t = _find(utc, "Date"), _find(utc, "Time")
                cam = datetime(int(_find(d, "Year").text), int(_find(d, "Month").text), int(_find(d, "Day").text),
                               int(_find(t, "Hour").text), int(_find(t, "Minute").text), int(_find(t, "Second").text),
                               tzinfo=timezone.utc)
                self.offset = cam - datetime.now(timezone.utc)
        except (OnvifError, AttributeError, TypeError, ValueError):
            pass
        root = self.call(self.device_url, '<tds:GetCapabilities><tds:Category>All</tds:Category></tds:GetCapabilities>')
        media, ptz = _find(root, "Media"), _find(root, "PTZ")
        self.media_url = _find(media, "XAddr").text.strip() if media is not None and _find(media, "XAddr") is not None else None
        self.ptz_url = _find(ptz, "XAddr").text.strip() if ptz is not None and _find(ptz, "XAddr") is not None else None
        if not self.media_url:
            self.media_url = self.device_url.replace("device_service", "media_service")
        self.media_url = self._fix_host(self.media_url)
        if not self.ptz_url:
            raise OnvifError("Kamera meldet keine PTZ-Funktion (kein schwenkbares Modell?)")
        self.ptz_url = self._fix_host(self.ptz_url)
        root = self.call(self.media_url, "<trt:GetProfiles/>")
        profiles = _findall(root, "Profiles")
        if not profiles:
            raise OnvifError("Keine Medien-Profile gefunden")
        with_ptz = [p for p in profiles if _find(p, "PTZConfiguration") is not None]
        self.profile = (with_ptz or profiles)[0].get("token")
        self.info = {"profile": self.profile, "profiles": len(profiles)}
        return self.info

    def _fix_host(self, url: str) -> str:
        """Manche Kameras melden interne Adressen/Ports – Host durch den konfigurierten ersetzen."""
        from urllib.parse import urlparse, urlunparse
        u = urlparse(url)
        if u.hostname and u.hostname != self.host:
            netloc = f"{self.host}:{u.port or self.port}"
            return urlunparse(u._replace(netloc=netloc))
        return url

    def _need(self) -> None:
        if not self.profile:
            self.connect()

    # ------------------------------------------------------------------ PTZ
    def move(self, pan: float = 0.0, tilt: float = 0.0, zoom: float = 0.0, timeout: float | None = None) -> None:
        """Dauerbewegung. Mit timeout stoppt die Kamera nach so vielen Sekunden selbst – Sicherung, falls ein Stopp verloren geht."""
        self._need()
        vel = ""
        if pan or tilt:
            vel += f'<tt:PanTilt x="{_f(pan)}" y="{_f(tilt)}"/>'
        if zoom:
            vel += f'<tt:Zoom x="{_f(zoom)}"/>'
        if not vel:
            return self.stop()
        tmo = f"<tptz:Timeout>PT{timeout:.1f}S</tptz:Timeout>" if timeout and self.timeout_ok is not False else ""
        body = (f"<tptz:ContinuousMove><tptz:ProfileToken>{self.profile}</tptz:ProfileToken>"
                f"<tptz:Velocity>{vel}</tptz:Velocity>{tmo}</tptz:ContinuousMove>")
        try:
            self.call(self.ptz_url, body)
            if tmo:
                self.timeout_ok = True
        except OnvifError as e:
            if not tmo or self.timeout_ok or "Anmeldung" in str(e) or "erreichbar" in str(e):
                raise
            self.timeout_ok = False          # Kamera kennt keine Zeitbegrenzung -> ohne erneut senden
            self.call(self.ptz_url, body.replace(tmo, ""))

    def stop(self) -> None:
        self._need()
        self.call(self.ptz_url, f"<tptz:Stop><tptz:ProfileToken>{self.profile}</tptz:ProfileToken>"
                                "<tptz:PanTilt>true</tptz:PanTilt><tptz:Zoom>true</tptz:Zoom></tptz:Stop>")

    def presets(self) -> list[dict]:
        self._need()
        root = self.call(self.ptz_url, f"<tptz:GetPresets><tptz:ProfileToken>{self.profile}</tptz:ProfileToken></tptz:GetPresets>")
        out = []
        for p in _findall(root, "Preset"):
            tok = p.get("token")
            n = _find(p, "Name")
            if tok:
                out.append({"token": tok, "name": (n.text if n is not None and n.text else tok)})
        return out

    def goto(self, token: str, speed: float | None = None) -> None:
        self._need()
        sp = f'<tptz:Speed><tt:PanTilt x="{_f(speed)}" y="{_f(speed)}"/><tt:Zoom x="{_f(speed)}"/></tptz:Speed>' if speed else ""
        self.call(self.ptz_url, f"<tptz:GotoPreset><tptz:ProfileToken>{self.profile}</tptz:ProfileToken>"
                                f"<tptz:PresetToken>{_x(token)}</tptz:PresetToken>{sp}</tptz:GotoPreset>")

    def set_preset(self, name: str) -> str:
        self._need()
        root = self.call(self.ptz_url, f"<tptz:SetPreset><tptz:ProfileToken>{self.profile}</tptz:ProfileToken>"
                                       f"<tptz:PresetName>{_x(name)}</tptz:PresetName></tptz:SetPreset>")
        tok = _find(root, "PresetToken")
        return tok.text if tok is not None else ""

    def remove_preset(self, token: str) -> None:
        self._need()
        self.call(self.ptz_url, f"<tptz:RemovePreset><tptz:ProfileToken>{self.profile}</tptz:ProfileToken>"
                                f"<tptz:PresetToken>{_x(token)}</tptz:PresetToken></tptz:RemovePreset>")


def _x(s: str) -> str:
    return str(s).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;")
