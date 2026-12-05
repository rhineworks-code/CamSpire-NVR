"""MQTT + Home-Assistant-Discovery.

Entitäten pro Kamera (Gerät "CamSpire <Kamera>"):
  binary_sensor  Person / Fahrzeug / Tier erkannt (+ pro Zone)
  sensor         Anzahl Personen / Fahrzeuge / Tiere, zuletzt erkanntes Gesicht
  camera         letzter Snapshot pro Gruppe
  switch         Erkennung an/aus
  event          Linie überquert / Verweilen in Zone
  sensor         letztes Kennzeichen
Global (Gerät "CamSpire NVR"): switch Scharf/unscharf.
Topic camspire/events liefert jedes Ereignis als JSON (new/update/end) für Automationen.
"""
from __future__ import annotations

import json
import logging
import threading
import time
from typing import Any, Callable

import cv2
import numpy as np

from .config import Config

log = logging.getLogger("camspire.mqtt")

GROUP_DE = {"person": "Person", "vehicle": "Fahrzeug", "animal": "Tier"}
ICONS = {"person": "mdi:account", "vehicle": "mdi:car", "animal": "mdi:paw"}


class Mqtt:
    def __init__(self, cfg: Config, on_detect_switch: Callable[[str, bool], None]) -> None:
        import paho.mqtt.client as mqtt
        self.cfg = cfg
        self.m = cfg.mqtt
        self.p = self.m.topic_prefix
        self.on_detect_switch = on_detect_switch
        self.on_arm: Callable[[bool], None] | None = None
        self.armed_now: Callable[[], bool] | None = None
        self.on_ring: Callable[[str], None] | None = None
        self.client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id=f"camspire-{int(time.time())}")
        if self.m.username:
            self.client.username_pw_set(self.m.username, self.m.password)
        self.client.will_set(f"{self.p}/available", "offline", retain=True)
        self.client.on_connect = self._on_connect
        self.client.on_message = self._on_message
        self.connected = False
        self._snap_ts: dict[str, float] = {}
        self.lock = threading.Lock()

    def start(self) -> None:
        self.client.reconnect_delay_set(1, 60)
        self.client.connect_async(self.m.host, self.m.port, keepalive=30)
        self.client.loop_start()

    def stop(self) -> None:
        try:
            self.client.publish(f"{self.p}/available", "offline", retain=True).wait_for_publish(2)
            self.client.loop_stop()
            self.client.disconnect()
        except Exception:
            pass

    def _pub(self, topic: str, payload: Any, retain: bool = False) -> None:
        if isinstance(payload, (dict, list)):
            payload = json.dumps(payload)
        self.client.publish(topic, payload, qos=0, retain=retain)

    # ------------------------------------------------------------------ Verbindung
    def _on_connect(self, client, userdata, flags, rc, props=None) -> None:
        if rc != 0:
            log.warning("MQTT-Verbindung abgelehnt: %s", rc)
            return
        self.connected = True
        log.info("MQTT verbunden mit %s:%s", self.m.host, self.m.port)
        self._pub(f"{self.p}/available", "online", retain=True)
        client.subscribe(f"{self.p}/+/detect/set")
        client.subscribe(f"{self.p}/armed/set")
        client.subscribe(f"{self.p}/+/ring")
        client.subscribe(f"{self.m.discovery_prefix}/status")
        self._remove_legacy()
        self._discovery()

    def _remove_legacy(self) -> None:
        """Entitäten aus der Zeit vor der Umbenennung (argus_*) aus Home Assistant entfernen."""
        for cid, cam in self.cfg.cameras.items():
            for topic, _ in self.discovery_items(cid, cam, all_zones=True):
                self.client.publish(topic.replace("/camspire_", "/argus_"), b"", retain=True)
        self.client.publish("argus/available", b"", retain=True)

    def _on_message(self, client, userdata, msg) -> None:
        payload = msg.payload.decode(errors="ignore").strip()
        if msg.topic == f"{self.m.discovery_prefix}/status" and payload == "online":
            self._discovery()   # HA neu gestartet
            return
        if msg.topic == f"{self.p}/armed/set":
            if self.on_arm:
                self.on_arm(payload.upper() in ("ON", "1", "TRUE", "ARMED"))
            return
        parts = msg.topic.split("/")
        if len(parts) == 3 and parts[2] == "ring" and self.on_ring:
            if payload.upper() not in ("OFF", "0", "FALSE", ""):
                self.on_ring(parts[1])
            return
        if len(parts) == 4 and parts[2] == "detect" and parts[3] == "set":
            on = payload.upper() == "ON"
            self.on_detect_switch(parts[1], on)
            self.detect_state(parts[1], on)

    # ------------------------------------------------------------------ Discovery
    def _discovery(self) -> None:
        dp = self.m.discovery_prefix
        self._pub(f"{dp}/switch/camspire_armed/config", {
            "name": "Scharf", "unique_id": "camspire_armed", "availability": [{"topic": f"{self.p}/available"}],
            "device": {"identifiers": ["camspire_nvr"], "name": "CamSpire NVR", "manufacturer": "CamSpire NVR", "model": "NVR"},
            "command_topic": f"{self.p}/armed/set", "state_topic": f"{self.p}/armed/state", "icon": "mdi:shield-home"}, retain=True)
        if self.armed_now:
            self.armed_state(self.armed_now())
        for cid, cam in self.cfg.cameras.items():
            for topic, payload in self.discovery_items(cid, cam):
                self._pub(topic, payload, retain=True)
            self.detect_state(cid, cam.detect.enabled)

    def remove_camera(self, cid: str, cam) -> None:
        """Entitäten einer gelöschten/umbenannten Kamera aus Home Assistant entfernen."""
        for topic, _ in self.discovery_items(cid, cam, all_zones=True):
            self.client.publish(topic, b"", retain=True)

    def discovery_items(self, cid: str, cam, all_zones: bool = False) -> list[tuple[str, dict]]:
        dp = self.m.discovery_prefix
        avail = [{"topic": f"{self.p}/available"}]
        dev = {"identifiers": [f"camspire_{cid}"], "name": f"CamSpire {cam.name}", "manufacturer": "CamSpire NVR",
               "model": "Kamera"}
        items: list[tuple[str, dict]] = []
        for g in ("person", "vehicle", "animal"):
            uid = f"camspire_{cid}_{g}"
            items.append((f"{dp}/binary_sensor/{uid}/config", {
                "name": f"{GROUP_DE[g]} erkannt", "unique_id": uid, "device": dev, "availability": avail,
                "state_topic": f"{self.p}/{cid}/{g}", "device_class": "occupancy",
                "value_template": "{{ 'ON' if value|int(0) > 0 else 'OFF' }}", "icon": ICONS[g]}))
            items.append((f"{dp}/sensor/{uid}_count/config", {
                "name": f"Anzahl {GROUP_DE[g]}", "unique_id": f"{uid}_count", "device": dev, "availability": avail,
                "state_topic": f"{self.p}/{cid}/{g}", "state_class": "measurement", "icon": ICONS[g]}))
            items.append((f"{dp}/camera/{uid}_snapshot/config", {
                "name": f"Letzte {GROUP_DE[g]}", "unique_id": f"{uid}_snapshot", "device": dev,
                "availability": avail, "topic": f"{self.p}/{cid}/{g}/snapshot"}))
            for z in cam.zones:
                zuid = f"camspire_{cid}_{z}_{g}"
                items.append((f"{dp}/binary_sensor/{zuid}/config", {
                    "name": f"{GROUP_DE[g]} in {z}", "unique_id": zuid, "device": dev, "availability": avail,
                    "state_topic": f"{self.p}/{cid}/zone/{z}/{g}", "device_class": "occupancy",
                    "value_template": "{{ 'ON' if value|int(0) > 0 else 'OFF' }}", "icon": ICONS[g]}))
        if all_zones or (cam.faces and self.cfg.faces.enabled):
            items.append((f"{dp}/sensor/camspire_{cid}_face/config", {
                "name": "Erkanntes Gesicht", "unique_id": f"camspire_{cid}_face", "device": dev,
                "availability": avail, "state_topic": f"{self.p}/{cid}/face",
                "json_attributes_topic": f"{self.p}/{cid}/face/attributes", "icon": "mdi:face-recognition"}))
        for n in cam.lines:
            luid = f"camspire_{cid}_line_{n}"
            items.append((f"{dp}/event/{luid}/config", {
                "name": f"Linie {n}", "unique_id": luid, "device": dev, "availability": avail,
                "state_topic": f"{self.p}/{cid}/line/{n}", "event_types": ["person", "vehicle", "animal"],
                "icon": "mdi:vector-line"}))
        for z, zc in cam.zones.items():
            if zc.loiter_seconds or all_zones:
                vuid = f"camspire_{cid}_{z}_loiter"
                items.append((f"{dp}/event/{vuid}/config", {
                    "name": f"Verweilen in {z}", "unique_id": vuid, "device": dev, "availability": avail,
                    "state_topic": f"{self.p}/{cid}/loiter/{z}", "event_types": ["person", "vehicle", "animal"],
                    "icon": "mdi:timer-sand"}))
        if cam.doorbell or all_zones:
            items.append((f"{dp}/event/camspire_{cid}_doorbell/config", {
                "name": "Klingel", "unique_id": f"camspire_{cid}_doorbell", "device": dev, "availability": avail,
                "state_topic": f"{self.p}/{cid}/doorbell", "event_types": ["ring"], "device_class": "doorbell",
                "icon": "mdi:doorbell"}))
        for z, zc in cam.zones.items():
            if zc.packages or all_zones:
                puid = f"camspire_{cid}_{z}_package"
                items.append((f"{dp}/binary_sensor/{puid}/config", {
                    "name": f"Paket in {z}", "unique_id": puid, "device": dev, "availability": avail,
                    "state_topic": f"{self.p}/{cid}/package/{z}", "icon": "mdi:package-variant-closed"}))
                items.append((f"{dp}/event/{puid}_event/config", {
                    "name": f"Paket {z}", "unique_id": f"{puid}_event", "device": dev, "availability": avail,
                    "state_topic": f"{self.p}/{cid}/package/{z}/event", "event_types": ["delivered", "taken"],
                    "icon": "mdi:package-variant"}))
        if cam.plates or all_zones:
            items.append((f"{dp}/sensor/camspire_{cid}_plate/config", {
                "name": "Letztes Kennzeichen", "unique_id": f"camspire_{cid}_plate", "device": dev,
                "availability": avail, "state_topic": f"{self.p}/{cid}/plate",
                "json_attributes_topic": f"{self.p}/{cid}/plate/attributes", "icon": "mdi:card-text-outline"}))
        if cam.tamper or all_zones:
            items.append((f"{dp}/binary_sensor/camspire_{cid}_tamper/config", {
                "name": "Sabotage", "unique_id": f"camspire_{cid}_tamper", "device": dev, "availability": avail,
                "state_topic": f"{self.p}/{cid}/tamper", "device_class": "tamper",
                "json_attributes_topic": f"{self.p}/{cid}/tamper/attributes", "icon": "mdi:cctv-off"}))
        if cam.sounds or all_zones:
            from .config import SOUND_NAMES
            items.append((f"{dp}/event/camspire_{cid}_sound/config", {
                "name": "Geräusch", "unique_id": f"camspire_{cid}_sound", "device": dev, "availability": avail,
                "state_topic": f"{self.p}/{cid}/sound", "event_types": list(SOUND_NAMES), "icon": "mdi:waveform"}))
        items.append((f"{dp}/sensor/camspire_{cid}_description/config", {
            "name": "Letzte KI-Beschreibung", "unique_id": f"camspire_{cid}_description", "device": dev,
            "availability": avail, "state_topic": f"{self.p}/{cid}/description",
            "json_attributes_topic": f"{self.p}/{cid}/description/attributes", "icon": "mdi:text-box-outline"}))
        items.append((f"{dp}/switch/camspire_{cid}_detect/config", {
            "name": "Erkennung", "unique_id": f"camspire_{cid}_detect", "device": dev, "availability": avail,
            "command_topic": f"{self.p}/{cid}/detect/set", "state_topic": f"{self.p}/{cid}/detect/state",
            "icon": "mdi:motion-sensor"}))
        return items

    # ------------------------------------------------------------------ Zustände
    def counts(self, cam: str, counts: dict[str, int], prev: dict[str, int]) -> None:
        for k, v in counts.items():
            if prev.get(k) != v:
                if "/" in k:
                    z, g = k.split("/", 1)
                    self._pub(f"{self.p}/{cam}/zone/{z}/{g}", str(v), retain=True)
                else:
                    self._pub(f"{self.p}/{cam}/{k}", str(v), retain=True)

    def event(self, action: str, ev: dict) -> None:
        cam = self.cfg.cameras.get(ev.get("camera") or "")
        self._pub(f"{self.p}/events", {"type": action, **ev, "camera_name": cam.name if cam else ev.get("camera")})

    def face(self, cam: str, name: str, score: float, event_id: str) -> None:
        self._pub(f"{self.p}/{cam}/face", name, retain=True)
        self._pub(f"{self.p}/{cam}/face/attributes",
                  {"score": round(score, 3), "event_id": event_id, "time": time.strftime("%Y-%m-%dT%H:%M:%S")},
                  retain=True)

    def snapshot(self, cam: str, group: str, frame: np.ndarray | None, box) -> None:
        if frame is None:
            return
        key = f"{cam}/{group}"
        now = time.time()
        if now - self._snap_ts.get(key, 0) < 2:
            return
        self._snap_ts[key] = now
        img = frame
        if img.shape[1] > 960:
            img = cv2.resize(img, (960, int(img.shape[0] * 960 / img.shape[1])), interpolation=cv2.INTER_AREA)
            s = 960 / frame.shape[1]
            box = [v * s for v in box]
        img = img.copy()
        x1, y1, x2, y2 = [int(v) for v in box]
        cv2.rectangle(img, (x1, y1), (x2, y2), (80, 200, 255), 2)
        ok, buf = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, 75])
        if ok:
            self.client.publish(f"{self.p}/{cam}/{group}/snapshot", buf.tobytes(), retain=True)

    def alert(self, cam: str, alert: dict, ev: dict) -> None:
        topic = "line" if alert["kind"] == "line" else "loiter"
        self._pub(f"{self.p}/{cam}/{topic}/{alert['name']}", {
            "event_type": ev.get("grp", "person"), "label": ev.get("label"), "event_id": ev.get("id"),
            "name": ev.get("sub_label"), "plate": ev.get("plate"), "seconds": alert.get("seconds")})

    def plate(self, cam: str, plate: str, name: str | None, score: float, event_id: str) -> None:
        self._pub(f"{self.p}/{cam}/plate", plate, retain=True)
        self._pub(f"{self.p}/{cam}/plate/attributes", {"name": name, "known": bool(name), "score": round(score, 3),
                                                       "event_id": event_id, "time": time.strftime("%Y-%m-%dT%H:%M:%S")},
                  retain=True)

    def ring(self, cam: str, ev: dict) -> None:
        self._pub(f"{self.p}/{cam}/doorbell", {"event_type": "ring", "event_id": ev.get("id")})

    def package(self, cam: str, zone: str, label: str, present: bool, ev: dict) -> None:
        self._pub(f"{self.p}/{cam}/package/{zone}", "ON" if present else "OFF", retain=True)
        self._pub(f"{self.p}/{cam}/package/{zone}/event", {
            "event_type": "delivered" if label == "package" else "taken", "event_id": ev.get("id"),
            "name": ev.get("sub_label")})

    def tamper(self, cam: str, active: list[str]) -> None:
        from .tamper import REASONS
        self._pub(f"{self.p}/{cam}/tamper", "ON" if active else "OFF", retain=True)
        self._pub(f"{self.p}/{cam}/tamper/attributes", {"reasons": [REASONS[a] for a in active], "codes": active}, retain=True)

    def sound(self, cam: str, kind: str, score: float, ev: dict) -> None:
        self._pub(f"{self.p}/{cam}/sound", {"event_type": kind, "score": round(score, 3), "event_id": ev.get("id")})

    def description(self, cam: str, text: str, ev: dict) -> None:
        self._pub(f"{self.p}/{cam}/description", text[:250], retain=True)
        self._pub(f"{self.p}/{cam}/description/attributes", {"event_id": ev.get("id"), "label": ev.get("label"),
                                                              "time": time.strftime("%Y-%m-%dT%H:%M:%S")}, retain=True)

    def armed_state(self, on: bool) -> None:
        self._pub(f"{self.p}/armed/state", "ON" if on else "OFF", retain=True)

    def detect_state(self, cam: str, on: bool) -> None:
        self._pub(f"{self.p}/{cam}/detect/state", "ON" if on else "OFF", retain=True)

    def stats(self, data: dict) -> None:
        self._pub(f"{self.p}/stats", data)


def test_connection(host: str, port: int, username: str = "", password: str = "", timeout: float = 6) -> tuple[bool, str]:
    """Kurzer Verbindungstest für die Einstellungsseite."""
    import paho.mqtt.client as mqtt
    result: dict[str, Any] = {}
    done = threading.Event()
    c = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id=f"camspire-test-{int(time.time())}")
    if username:
        c.username_pw_set(username, password)

    def on_connect(client, userdata, flags, rc, props=None):
        result["rc"] = rc
        done.set()
    c.on_connect = on_connect
    try:
        c.connect(host, int(port), keepalive=10)
    except Exception as e:
        return False, f"Server nicht erreichbar: {e}"
    c.loop_start()
    done.wait(timeout)
    c.loop_stop()
    try:
        c.disconnect()
    except Exception:
        pass
    if "rc" not in result:
        return False, "Keine Antwort vom Broker (Zeitüberschreitung)"
    rc = result["rc"]
    if rc == 0:
        return True, "Verbindung erfolgreich"
    msg = str(rc)
    if "auth" in msg.lower() or "credential" in msg.lower() or getattr(rc, "value", 0) in (4, 5, 134, 135):
        return False, "Benutzername oder Passwort falsch"
    return False, f"Broker lehnt ab: {msg}"
