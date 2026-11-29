"""Gemeinsame Basis: ein Gerät pro Kamera plus ein Gerät für den Server."""
from __future__ import annotations

from homeassistant.helpers.device_registry import DeviceInfo
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from .const import CONF_URL, DOMAIN
from .coordinator import CamSpireCoordinator


def hub_device(c: CamSpireCoordinator) -> DeviceInfo:
    return DeviceInfo(identifiers={(DOMAIN, c.entry.entry_id)}, name="CamSpire NVR", manufacturer="CamSpire",
                      model="NVR", sw_version=(c.data or {}).get("version"), configuration_url=c.entry.data[CONF_URL])


class CamSpireEntity(CoordinatorEntity[CamSpireCoordinator]):
    _attr_has_entity_name = True

    def __init__(self, coordinator: CamSpireCoordinator, cid: str | None, key: str) -> None:
        super().__init__(coordinator)
        self.cid = cid
        eid = coordinator.entry.entry_id
        self._attr_unique_id = f"{eid}_{cid}_{key}" if cid else f"{eid}_{key}"
        if cid:
            cam = coordinator.camera(cid) or {"name": cid}
            self._attr_device_info = DeviceInfo(
                identifiers={(DOMAIN, f"{eid}_{cid}")}, name=f"CamSpire {cam['name']}", manufacturer="CamSpire",
                model="Kamera", via_device=(DOMAIN, eid),
                configuration_url=f"{coordinator.entry.data[CONF_URL]}/#/live?cam={cid}")
        else:
            self._attr_device_info = hub_device(coordinator)

    @property
    def cam(self) -> dict:
        return self.coordinator.camera(self.cid) or {}

    @property
    def available(self) -> bool:
        return super().available and (self.cid is None or bool(self.coordinator.camera(self.cid)))
