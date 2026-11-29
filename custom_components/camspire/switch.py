"""Schalter: Scharf/unscharf, Erkennung je Kamera, automatisches Verfolgen (PTZ)."""
from __future__ import annotations

from typing import Any

from homeassistant.components.switch import SwitchEntity
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from .api import CamSpireError
from .entity import CamSpireEntity


async def async_setup_entry(hass: HomeAssistant, entry, async_add_entities: AddEntitiesCallback) -> None:
    c = entry.runtime_data
    ents: list = [Armed(c)]
    for cam in c.data.get("cameras", []):
        ents.append(Detect(c, cam["id"]))
        if cam.get("ptz"):
            ents.append(Autotrack(c, cam["id"]))
    async_add_entities(ents)


class _Base(CamSpireEntity, SwitchEntity):
    async def _do(self, coro) -> None:
        try:
            await coro
        except CamSpireError as err:
            raise HomeAssistantError(str(err)) from err
        await self.coordinator.async_request_refresh()


class Armed(_Base):
    _attr_name = "Scharf"
    _attr_icon = "mdi:shield-home"

    def __init__(self, c) -> None:
        super().__init__(c, None, "armed")

    @property
    def is_on(self) -> bool:
        return bool(((self.coordinator.data or {}).get("alarm") or {}).get("armed"))

    @property
    def extra_state_attributes(self) -> dict:
        return {"mode": ((self.coordinator.data or {}).get("alarm") or {}).get("mode")}

    async def async_turn_on(self, **kw: Any) -> None:
        await self._do(self.coordinator.api.put("/api/alarm", {"armed": True}))

    async def async_turn_off(self, **kw: Any) -> None:
        await self._do(self.coordinator.api.put("/api/alarm", {"armed": False}))


class Detect(_Base):
    _attr_name = "Erkennung"
    _attr_icon = "mdi:motion-sensor"

    def __init__(self, c, cid: str) -> None:
        super().__init__(c, cid, "detect")

    @property
    def is_on(self) -> bool:
        return bool(self.cam.get("detect"))

    async def async_turn_on(self, **kw: Any) -> None:
        await self._do(self.coordinator.api.post(f"/api/cameras/{self.cid}/detect", {"enabled": True}))

    async def async_turn_off(self, **kw: Any) -> None:
        await self._do(self.coordinator.api.post(f"/api/cameras/{self.cid}/detect", {"enabled": False}))


class Autotrack(_Base):
    _attr_name = "Automatisch verfolgen"
    _attr_icon = "mdi:target-account"

    def __init__(self, c, cid: str) -> None:
        super().__init__(c, cid, "autotrack")

    @property
    def is_on(self) -> bool:
        return bool(self.cam.get("autotrack"))

    async def async_turn_on(self, **kw: Any) -> None:
        await self._do(self.coordinator.api.post(f"/api/cameras/{self.cid}/ptz/autotrack", {"enabled": True}))

    async def async_turn_off(self, **kw: Any) -> None:
        await self._do(self.coordinator.api.post(f"/api/cameras/{self.cid}/ptz/autotrack", {"enabled": False}))
