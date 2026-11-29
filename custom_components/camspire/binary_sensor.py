"""Belegung je Kamera (Person/Fahrzeug/Tier erkannt) und „Paket liegt da“ je Paket-Zone."""
from __future__ import annotations

from homeassistant.components.binary_sensor import BinarySensorDeviceClass, BinarySensorEntity
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from .entity import CamSpireEntity

GROUPS = {"person": ("Person erkannt", "mdi:account"), "vehicle": ("Fahrzeug erkannt", "mdi:car"),
          "animal": ("Tier erkannt", "mdi:paw")}


async def async_setup_entry(hass: HomeAssistant, entry, async_add_entities: AddEntitiesCallback) -> None:
    c = entry.runtime_data
    ents: list = []
    for cam in c.data.get("cameras", []):
        ents += [Occupancy(c, cam["id"], g) for g in GROUPS]
        ents += [PackagePresent(c, cam["id"], z) for z in (cam.get("packages") or {})]
    async_add_entities(ents)


class Occupancy(CamSpireEntity, BinarySensorEntity):
    _attr_device_class = BinarySensorDeviceClass.OCCUPANCY

    def __init__(self, c, cid: str, grp: str) -> None:
        super().__init__(c, cid, f"occ_{grp}")
        self.grp = grp
        self._attr_name, self._attr_icon = GROUPS[grp]

    @property
    def is_on(self) -> bool:
        return int((self.cam.get("counts") or {}).get(self.grp, 0)) > 0

    @property
    def extra_state_attributes(self) -> dict:
        return {"count": int((self.cam.get("counts") or {}).get(self.grp, 0))}


class PackagePresent(CamSpireEntity, BinarySensorEntity):
    _attr_icon = "mdi:package-variant-closed"

    def __init__(self, c, cid: str, zone: str) -> None:
        super().__init__(c, cid, f"package_{zone}")
        self.zone = zone
        self._attr_name = f"Paket in {zone}"

    @property
    def is_on(self) -> bool:
        return bool((self.cam.get("packages") or {}).get(self.zone))
