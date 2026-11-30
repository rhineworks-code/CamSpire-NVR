"""CamSpire NVR – Home-Assistant-Integration.

Kameras (Live + Standbild), Erkennung als Sensoren, Gesichter als Entitäten, Schalter (Erkennung, Scharf,
Verfolgen), Ereignis-Entitäten (Person/Fahrzeug/Tier/Paket/Klingel), Medien-Browser mit allen Clips,
Dienste (Klingeln, Ereignis schützen/exportieren, PTZ-Preset) und die Lovelace-Karte „camspire-card“.
"""
from __future__ import annotations

import logging
import re
from datetime import timedelta
from pathlib import Path
from typing import Any

import voluptuous as vol
from aiohttp import web

from homeassistant.components import websocket_api
from homeassistant.components.http import HomeAssistantView, StaticPathConfig
from homeassistant.components.http.auth import async_sign_path
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import Platform
from homeassistant.core import HomeAssistant, ServiceCall, ServiceResponse, SupportsResponse, callback
from homeassistant.exceptions import ConfigEntryNotReady, HomeAssistantError
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .api import CamSpireApi, CamSpireError
from .const import CARD_URL, CONF_TOKEN, CONF_URL, CONF_VERIFY_SSL, DOMAIN

VERSION = "1.7.2"
from .coordinator import CamSpireCoordinator

_LOGGER = logging.getLogger(__name__)
PLATFORMS = [Platform.CAMERA, Platform.BINARY_SENSOR, Platform.SENSOR, Platform.SWITCH, Platform.EVENT]
CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)

type CamSpireConfigEntry = ConfigEntry[CamSpireCoordinator]

# Was der Proxy an CamSpire weiterreichen darf
PROXY_ALLOWED = re.compile(r"^(media/snapshots/[\w./-]+\.jpg|api/events/[\w-]+/clip\.mp4|api/cameras/[a-z0-9_]+/frame\.jpg)$")


async def async_setup(hass: HomeAssistant, config: dict) -> bool:
    hass.data.setdefault(DOMAIN, {})
    await hass.http.async_register_static_paths(
        [StaticPathConfig("/camspire_static", str(Path(__file__).parent / "frontend"), cache_headers=False)])
    hass.http.register_view(CamSpireProxyView(hass))
    websocket_api.async_register_command(hass, ws_events)
    websocket_api.async_register_command(hass, ws_cameras)
    _register_services(hass)
    return True


async def async_setup_entry(hass: HomeAssistant, entry: CamSpireConfigEntry) -> bool:
    api = CamSpireApi(async_get_clientsession(hass, verify_ssl=entry.data.get(CONF_VERIFY_SSL, True)),
                      entry.data[CONF_URL], entry.data[CONF_TOKEN], entry.data.get(CONF_VERIFY_SSL, True))
    coordinator = CamSpireCoordinator(hass, entry, api)
    try:
        await coordinator.async_config_entry_first_refresh()
    except CamSpireError as err:
        raise ConfigEntryNotReady(str(err)) from err
    entry.runtime_data = coordinator
    hass.data[DOMAIN][entry.entry_id] = coordinator
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    coordinator.start_listener()
    entry.async_on_unload(entry.add_update_listener(_reload))
    await _register_card(hass)
    return True


async def _register_card(hass: HomeAssistant) -> None:
    """Lovelace-Karte als Dashboard-Ressource eintragen (erscheint dann in der Kartenauswahl)."""
    url = f"{CARD_URL}?v={VERSION}"
    try:
        lovelace = hass.data.get("lovelace")
        resources = getattr(lovelace, "resources", None) or (lovelace.get("resources") if isinstance(lovelace, dict) else None)
        mode = getattr(lovelace, "resource_mode", None) or getattr(lovelace, "mode", None)
        if resources is not None and mode != "yaml" and hasattr(resources, "async_create_item"):
            if not getattr(resources, "loaded", True):
                await resources.async_load()
                resources.loaded = True
            existing = [r for r in resources.async_items() if "camspire-card.js" in r.get("url", "")]
            if not existing:
                await resources.async_create_item({"res_type": "module", "url": url})
                _LOGGER.info("Lovelace-Ressource %s angelegt", url)
            elif existing[0]["url"] != url:
                await resources.async_update_item(existing[0]["id"], {"res_type": "module", "url": url})
            return
    except Exception:  # noqa: BLE001
        _LOGGER.debug("Lovelace-Ressource konnte nicht angelegt werden", exc_info=True)
    # YAML-Modus oder alte Version: Karte über das Frontend nachladen
    try:
        from homeassistant.components.frontend import add_extra_js_url
        add_extra_js_url(hass, url)
    except Exception:  # noqa: BLE001
        _LOGGER.warning("Lovelace-Karte bitte als Ressource eintragen: %s (JavaScript-Modul)", url)


async def _reload(hass: HomeAssistant, entry: ConfigEntry) -> None:
    await hass.config_entries.async_reload(entry.entry_id)


async def async_unload_entry(hass: HomeAssistant, entry: CamSpireConfigEntry) -> bool:
    await entry.runtime_data.stop_listener()
    ok = await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
    if ok:
        hass.data[DOMAIN].pop(entry.entry_id, None)
    return ok


def _coordinator(hass: HomeAssistant, entry_id: str | None = None) -> CamSpireCoordinator:
    coords: dict = hass.data.get(DOMAIN, {})
    if entry_id:
        if entry_id not in coords:
            raise HomeAssistantError(f"CamSpire-Eintrag {entry_id} nicht gefunden")
        return coords[entry_id]
    if not coords:
        raise HomeAssistantError("Keine CamSpire-Instanz eingerichtet")
    return next(iter(coords.values()))


def _for_camera(hass: HomeAssistant, camera: str, entry_id: str | None = None) -> tuple[CamSpireCoordinator, str]:
    """Kamera per CamSpire-ID oder per camera.*-Entität auflösen."""
    if camera.startswith("camera."):
        st = hass.states.get(camera)
        if not st or "camspire_id" not in st.attributes:
            raise HomeAssistantError(f"{camera} ist keine CamSpire-Kamera")
        return _coordinator(hass, st.attributes.get("camspire_entry")), st.attributes["camspire_id"]
    return _coordinator(hass, entry_id), camera


# ---------------------------------------------------------------------- Dienste
def _register_services(hass: HomeAssistant) -> None:
    if hass.services.has_service(DOMAIN, "ring"):
        return
    base = {vol.Optional("config_entry_id"): cv.string}

    async def ring(call: ServiceCall) -> None:
        c, cid = _for_camera(hass, call.data["camera"], call.data.get("config_entry_id"))
        await _call(c.api.post(f"/api/cameras/{cid}/ring"))

    async def protect(call: ServiceCall) -> None:
        c = _coordinator(hass, call.data.get("config_entry_id"))
        await _call(c.api.post(f"/api/events/{call.data['event_id']}/protect", {"protected": call.data.get("protected", True)}))

    async def export(call: ServiceCall) -> ServiceResponse:
        c = _coordinator(hass, call.data.get("config_entry_id"))
        eid = call.data["event_id"]
        folder = Path(call.data.get("folder") or hass.config.path("media", "camspire"))
        if not hass.config.is_allowed_path(str(folder)):
            raise HomeAssistantError(f"Ordner {folder} ist nicht erlaubt (allowlist_external_dirs)")
        data = await _call(c.api.request("GET", f"/api/events/{eid}/clip.mp4", raw=True, timeout=300))
        name = call.data.get("filename") or f"camspire_{eid}.mp4"
        if not name.endswith(".mp4"):
            name += ".mp4"
        path = folder / name

        def write() -> None:
            folder.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
        await hass.async_add_executor_job(write)
        return {"path": str(path), "bytes": len(data)}

    async def ptz_preset(call: ServiceCall) -> None:
        c, cid = _for_camera(hass, call.data["camera"], call.data.get("config_entry_id"))
        want = str(call.data["preset"])
        st = await _call(c.api.get(f"/api/cameras/{cid}/ptz"))
        tok = next((p["token"] for p in st.get("presets", []) if want in (p["token"], p["name"])), want)
        await _call(c.api.post(f"/api/cameras/{cid}/ptz/goto", {"token": tok}))

    async def arm(call: ServiceCall) -> None:
        c = _coordinator(hass, call.data.get("config_entry_id"))
        await _call(c.api.put("/api/alarm", {"armed": call.data.get("armed", True)}))
        await c.async_request_refresh()

    hass.services.async_register(DOMAIN, "ring", ring, vol.Schema({vol.Required("camera"): cv.string, **base}))
    hass.services.async_register(DOMAIN, "protect_event", protect, vol.Schema(
        {vol.Required("event_id"): cv.string, vol.Optional("protected", default=True): cv.boolean, **base}))
    hass.services.async_register(DOMAIN, "export_event", export, vol.Schema(
        {vol.Required("event_id"): cv.string, vol.Optional("folder"): cv.string, vol.Optional("filename"): cv.string, **base}),
        supports_response=SupportsResponse.OPTIONAL)
    hass.services.async_register(DOMAIN, "ptz_preset", ptz_preset, vol.Schema(
        {vol.Required("camera"): cv.string, vol.Required("preset"): cv.string, **base}))
    hass.services.async_register(DOMAIN, "arm", arm, vol.Schema({vol.Optional("armed", default=True): cv.boolean, **base}))


async def _call(coro):
    try:
        return await coro
    except CamSpireError as err:
        raise HomeAssistantError(str(err)) from err


# ---------------------------------------------------------------------- Medien-Proxy
class CamSpireProxyView(HomeAssistantView):
    """Bilder/Clips von CamSpire über Home Assistant (mit HA-Anmeldung bzw. signierter URL)."""

    url = "/api/camspire/{entry_id}/{path:.+}"
    name = "api:camspire:proxy"
    requires_auth = True

    def __init__(self, hass: HomeAssistant) -> None:
        self.hass = hass

    async def get(self, request: web.Request, entry_id: str, path: str) -> web.StreamResponse:
        if not PROXY_ALLOWED.match(path):
            return web.Response(status=404)
        coord = self.hass.data.get(DOMAIN, {}).get(entry_id)
        if not coord:
            return web.Response(status=404)
        api = coord.api
        headers = dict(api.headers)
        if "Range" in request.headers:
            headers["Range"] = request.headers["Range"]
        params = {k: v for k, v in request.query.items() if k in ("w",)}
        async with api.session.get(f"{api.url}/{path}", params=params, headers=headers, ssl=api.ssl) as r:
            resp = web.StreamResponse(status=r.status)
            for h in ("Content-Type", "Content-Length", "Content-Range", "Accept-Ranges", "Content-Disposition"):
                if h in r.headers:
                    resp.headers[h] = r.headers[h]
            resp.headers["Cache-Control"] = "private, max-age=300"
            await resp.prepare(request)
            async for chunk in r.content.iter_chunked(65536):
                await resp.write(chunk)
            await resp.write_eof()
            return resp


def proxy_path(entry_id: str, path: str) -> str:
    return f"/api/camspire/{entry_id}/{path.lstrip('/')}"


def signed(hass: HomeAssistant, entry_id: str, path: str, refresh_token_id: str | None, minutes: int = 60) -> str:
    return async_sign_path(hass, proxy_path(entry_id, path), timedelta(minutes=minutes), refresh_token_id=refresh_token_id)


# ---------------------------------------------------------------------- WebSocket-Befehle für die Karte
@websocket_api.websocket_command({vol.Required("type"): "camspire/cameras"})
@callback
def ws_cameras(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    out = []
    for entry_id, c in hass.data.get(DOMAIN, {}).items():
        for cam in (c.data or {}).get("cameras", []):
            out.append({"entry_id": entry_id, "id": cam["id"], "name": cam["name"]})
    connection.send_result(msg["id"], out)


@websocket_api.websocket_command({
    vol.Required("type"): "camspire/events",
    vol.Required("camera"): str,
    vol.Optional("entry_id"): str,
    vol.Optional("hours", default=24): vol.All(vol.Coerce(float), vol.Range(min=1, max=24 * 31)),
    vol.Optional("limit", default=300): vol.All(vol.Coerce(int), vol.Range(min=1, max=1000)),
})
@websocket_api.async_response
async def ws_events(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    import time
    try:
        coord, cid = _for_camera(hass, msg["camera"], msg.get("entry_id"))
        evs = await coord.api.get("/api/events", camera=cid, after=time.time() - msg["hours"] * 3600, limit=msg["limit"])
    except (HomeAssistantError, CamSpireError) as err:
        connection.send_error(msg["id"], "camspire_error", str(err))
        return
    rt = connection.refresh_token_id
    eid = coord.entry.entry_id
    out = []
    for e in evs:
        out.append({
            "id": e["id"], "label": e["label"], "grp": e["grp"], "start": e["start_ts"], "end": e.get("end_ts"),
            "name": e.get("sub_label"), "plate": e.get("plate"), "zones": e.get("zones") or [],
            "protected": bool(e.get("protected")),
            "thumb": signed(hass, eid, e["thumb_url"].lstrip("/"), rt) if e.get("thumb_url") else None,
            "snapshot": signed(hass, eid, e["snapshot_url"].lstrip("/"), rt) if e.get("snapshot_url") else None,
            "clip": signed(hass, eid, f"api/events/{e['id']}/clip.mp4", rt, 180) if e.get("clip") else None,
        })
    connection.send_result(msg["id"], {"camera": cid, "events": out, "now": time.time()})
