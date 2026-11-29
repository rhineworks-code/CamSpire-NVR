"""Datenabgleich: alle 15 s Gesamtzustand, dazu Live-Nachrichten per WebSocket."""
from __future__ import annotations

import asyncio
import logging
from datetime import timedelta
from typing import Any

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ConfigEntryAuthFailed
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator, UpdateFailed

from .api import CamSpireApi, CamSpireAuthError, CamSpireError
from .const import DOMAIN, EVENT_CAMSPIRE, SCAN_INTERVAL, SIGNAL_EVENT

_LOGGER = logging.getLogger(__name__)


class CamSpireCoordinator(DataUpdateCoordinator[dict[str, Any]]):
    def __init__(self, hass: HomeAssistant, entry: ConfigEntry, api: CamSpireApi) -> None:
        super().__init__(hass, _LOGGER, name=DOMAIN, update_interval=timedelta(seconds=SCAN_INTERVAL),
                         config_entry=entry)
        self.api = api
        self.entry = entry
        self._stop = asyncio.Event()
        self._task: asyncio.Task | None = None

    async def _async_update_data(self) -> dict[str, Any]:
        try:
            return await self.api.get("/api/ha/state")
        except CamSpireAuthError as err:
            raise ConfigEntryAuthFailed("API-Token ungültig") from err
        except CamSpireError as err:
            raise UpdateFailed(str(err)) from err

    # ------------------------------------------------------------------ Hilfen
    def camera(self, cid: str) -> dict | None:
        for c in (self.data or {}).get("cameras", []):
            if c["id"] == cid:
                return c
        return None

    # ------------------------------------------------------------------ Live
    def start_listener(self) -> None:
        self._stop.clear()
        self._task = self.entry.async_create_background_task(
            self.hass, self.api.listen(self._on_message, self._stop), f"{DOMAIN}_ws")

    async def stop_listener(self) -> None:
        self._stop.set()
        if self._task:
            self._task.cancel()

    def _on_message(self, msg: dict) -> None:
        t = msg.get("type")
        data = self.data or {}
        if t == "counts":
            cam = self.camera(msg.get("camera", ""))
            if cam is not None:
                cam["counts"] = msg.get("counts", {})
                self.async_set_updated_data(data)
        elif t == "alarm":
            data["alarm"] = {"armed": msg.get("armed"), "mode": msg.get("mode")}
            self.async_set_updated_data(data)
        elif t == "event" and msg.get("action") in ("new", "end"):
            ev = msg.get("event") or {}
            kind = ev.get("label") if ev.get("grp") in ("package", "doorbell") else ev.get("grp")
            payload = {"entry_id": self.entry.entry_id, "action": msg["action"], "camera": ev.get("camera"),
                       "type": kind, "label": ev.get("label"), "event_id": ev.get("id"),
                       "name": ev.get("sub_label"), "plate": ev.get("plate"), "zones": ev.get("zones"),
                       "start": ev.get("start_ts"), "end": ev.get("end_ts")}
            self.hass.bus.async_fire(EVENT_CAMSPIRE, payload)
            if msg["action"] == "new":
                async_dispatcher_send(self.hass, SIGNAL_EVENT.format(self.entry.entry_id), payload)
            cam = self.camera(ev.get("camera", ""))
            if cam is not None and msg["action"] == "new":
                cam["last_event"] = {"id": ev.get("id"), "label": ev.get("label"), "grp": ev.get("grp"),
                                     "start_ts": ev.get("start_ts"), "sub_label": ev.get("sub_label"),
                                     "plate": ev.get("plate")}
                self.async_set_updated_data(data)
            if ev.get("grp") == "package" and msg["action"] == "end":
                self.hass.async_create_task(self.async_request_refresh())
        elif t == "ring":
            pass        # kommt zusätzlich als Ereignis „doorbell“
