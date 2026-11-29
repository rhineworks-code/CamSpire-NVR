"""Ereignis-Entitäten: „Ereignis“ je Kamera (Person/Fahrzeug/Tier/Paket) und „Klingel“ für Türklingeln."""
from __future__ import annotations

from homeassistant.components.event import EventDeviceClass, EventEntity
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from .const import EVENT_TYPES, SIGNAL_EVENT
from .entity import CamSpireEntity


async def async_setup_entry(hass: HomeAssistant, entry, async_add_entities: AddEntitiesCallback) -> None:
    c = entry.runtime_data
    ents: list = []
    for cam in c.data.get("cameras", []):
        ents.append(CameraEvent(c, cam["id"]))
        if cam.get("doorbell"):
            ents.append(Doorbell(c, cam["id"]))
    async_add_entities(ents)


class _Ev(CamSpireEntity, EventEntity):
    def _accept(self, p: dict) -> str | None:
        raise NotImplementedError

    async def async_added_to_hass(self) -> None:
        await super().async_added_to_hass()
        self.async_on_remove(async_dispatcher_connect(
            self.hass, SIGNAL_EVENT.format(self.coordinator.entry.entry_id), self._handle))

    @callback
    def _handle(self, p: dict) -> None:
        if p.get("camera") != self.cid:
            return
        t = self._accept(p)
        if t:
            self._trigger_event(t, {k: p.get(k) for k in ("event_id", "label", "name", "plate", "zones")})
            self.async_write_ha_state()


class CameraEvent(_Ev):
    _attr_name = "Ereignis"
    _attr_event_types = [t for t in EVENT_TYPES if t != "doorbell"]
    _attr_icon = "mdi:cctv"

    def __init__(self, c, cid: str) -> None:
        super().__init__(c, cid, "event")

    def _accept(self, p: dict) -> str | None:
        return p.get("type") if p.get("type") in self._attr_event_types else None


class Doorbell(_Ev):
    _attr_name = "Klingel"
    _attr_device_class = EventDeviceClass.DOORBELL
    _attr_event_types = ["ring"]

    def __init__(self, c, cid: str) -> None:
        super().__init__(c, cid, "doorbell")

    def _accept(self, p: dict) -> str | None:
        return "ring" if p.get("type") == "doorbell" else None
