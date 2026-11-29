"""Gesichter als Entitäten („zuletzt gesehen“), letztes Ereignis je Kamera, Ereignisse heute."""
from __future__ import annotations

from datetime import datetime, timezone

from homeassistant.components.sensor import SensorDeviceClass, SensorEntity, SensorStateClass
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from .entity import CamSpireEntity

LABEL_DE = {"person": "Person", "car": "Auto", "truck": "LKW", "bus": "Bus", "motorcycle": "Motorrad",
            "bicycle": "Fahrrad", "dog": "Hund", "cat": "Katze", "bird": "Vogel", "doorbell": "Klingel",
            "package": "Paket abgelegt", "package_taken": "Paket weggenommen"}


def _ts(v) -> datetime | None:
    return datetime.fromtimestamp(float(v), tz=timezone.utc) if v else None


async def async_setup_entry(hass: HomeAssistant, entry, async_add_entities: AddEntitiesCallback) -> None:
    c = entry.runtime_data
    known: set[int] = set()
    ents: list = [EventsToday(c)] + [LastEvent(c, cam["id"]) for cam in c.data.get("cameras", [])]

    @callback
    def add_persons() -> None:
        new = [p for p in (c.data or {}).get("persons", []) if p["id"] not in known]
        for p in new:
            known.add(p["id"])
        if new:
            async_add_entities(PersonSeen(c, p["id"]) for p in new)

    async_add_entities(ents)
    add_persons()
    entry.async_on_unload(c.async_add_listener(add_persons))      # neu angelernte Personen erscheinen automatisch


class EventsToday(CamSpireEntity, SensorEntity):
    _attr_name = "Ereignisse heute"
    _attr_icon = "mdi:cctv"
    _attr_state_class = SensorStateClass.TOTAL

    def __init__(self, c) -> None:
        super().__init__(c, None, "events_today")

    @property
    def native_value(self) -> int:
        return int((self.coordinator.data or {}).get("events_today") or 0)


class LastEvent(CamSpireEntity, SensorEntity):
    _attr_name = "Letztes Ereignis"
    _attr_icon = "mdi:motion-sensor"

    def __init__(self, c, cid: str) -> None:
        super().__init__(c, cid, "last_event")

    @property
    def native_value(self) -> str | None:
        e = self.cam.get("last_event") or {}
        if not e:
            return None
        return e.get("sub_label") or LABEL_DE.get(e.get("label"), e.get("label"))

    @property
    def extra_state_attributes(self) -> dict:
        e = self.cam.get("last_event") or {}
        return {"label": e.get("label"), "group": e.get("grp"), "event_id": e.get("id"), "name": e.get("sub_label"),
                "plate": e.get("plate"), "time": _ts(e.get("start_ts")).isoformat() if e.get("start_ts") else None}


class PersonSeen(CamSpireEntity, SensorEntity):
    """Erkannte Person: Zeitpunkt der letzten Sichtung (Attribut: Kamera)."""

    _attr_device_class = SensorDeviceClass.TIMESTAMP
    _attr_icon = "mdi:face-recognition"

    def __init__(self, c, pid: int) -> None:
        super().__init__(c, None, f"person_{pid}")
        self.pid = pid

    @property
    def person(self) -> dict:
        return next((p for p in (self.coordinator.data or {}).get("persons", []) if p["id"] == self.pid), {})

    @property
    def name(self) -> str:
        return f"{self.person.get('name', 'Person')} zuletzt gesehen"

    @property
    def available(self) -> bool:
        return super().available and bool(self.person)

    @property
    def native_value(self) -> datetime | None:
        return _ts(self.person.get("last_seen"))

    @property
    def extra_state_attributes(self) -> dict:
        p = self.person
        cam = self.coordinator.camera(p.get("last_camera") or "") or {}
        return {"person": p.get("name"), "camera": cam.get("name") or p.get("last_camera"), "camera_id": p.get("last_camera")}
