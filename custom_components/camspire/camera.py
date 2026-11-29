"""Kameras: Standbild aus CamSpire, Live-Stream über CamSpires RTSP (geht nicht zusätzlich auf die Kamera)."""
from __future__ import annotations

from homeassistant.components.camera import Camera, CameraEntityFeature
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from .api import CamSpireError
from .const import CONF_RTSP, CONF_RTSP_HOST, CONF_RTSP_PORT, DEFAULT_RTSP_PORT
from .entity import CamSpireEntity


async def async_setup_entry(hass: HomeAssistant, entry, async_add_entities: AddEntitiesCallback) -> None:
    c = entry.runtime_data
    async_add_entities(CamSpireCamera(c, cam["id"]) for cam in c.data.get("cameras", []))


class CamSpireCamera(CamSpireEntity, Camera):
    _attr_name = None          # = Gerätename „CamSpire <Kamera>“

    def __init__(self, coordinator, cid: str) -> None:
        CamSpireEntity.__init__(self, coordinator, cid, "camera")
        Camera.__init__(self)
        o = coordinator.entry.options
        self._rtsp = o.get(CONF_RTSP, True)
        self._host = o.get(CONF_RTSP_HOST) or ""
        self._port = o.get(CONF_RTSP_PORT, DEFAULT_RTSP_PORT)
        if self._rtsp and self._host:
            self._attr_supported_features = CameraEntityFeature.STREAM

    @property
    def extra_state_attributes(self) -> dict:
        cam = self.cam
        last = cam.get("last_event") or {}
        return {"camspire_id": self.cid, "camspire_entry": self.coordinator.entry.entry_id,
                "doorbell": cam.get("doorbell"), "ptz": cam.get("ptz"),
                "last_event": last.get("label"), "last_event_id": last.get("id")}

    @property
    def is_recording(self) -> bool:
        return True

    @property
    def motion_detection_enabled(self) -> bool:
        return bool(self.cam.get("detect"))

    async def stream_source(self) -> str | None:
        if not (self._rtsp and self._host):
            return None
        return f"rtsp://{self._host}:{self._port}/{self.cid}_live"

    async def async_camera_image(self, width: int | None = None, height: int | None = None) -> bytes | None:
        try:
            return await self.coordinator.api.image(f"/api/cameras/{self.cid}/frame.jpg", w=width or 1280)
        except CamSpireError:
            return None
