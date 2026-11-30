"""Einrichtung über die Oberfläche: Adresse + API-Token."""
from __future__ import annotations

import ipaddress
from typing import Any
from urllib.parse import urlparse

import voluptuous as vol

from homeassistant.config_entries import ConfigEntry, ConfigFlow, ConfigFlowResult, OptionsFlow
from homeassistant.core import callback
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .api import CamSpireApi, CamSpireAuthError, CamSpireError
from .const import (CONF_RTSP, CONF_RTSP_HOST, CONF_RTSP_PORT, CONF_TOKEN, CONF_URL, CONF_VERIFY_SSL,
                    DEFAULT_RTSP_PORT, DOMAIN)


async def _validate(hass, url: str, token: str, verify: bool) -> dict:
    api = CamSpireApi(async_get_clientsession(hass, verify_ssl=verify), url, token, verify)
    health = await api.get("/api/health")
    if not health.get("ok"):
        raise CamSpireError("keine CamSpire-Antwort")
    state = await api.get("/api/ha/state")
    return {"version": health.get("version"), "cameras": len(state.get("cameras", []))}


def _is_ip(host: str | None) -> bool:
    try:
        ipaddress.ip_address(host or "")
        return True
    except ValueError:
        return False


def _norm(url: str) -> str:
    url = url.strip()
    if not url.startswith(("http://", "https://")):
        url = "http://" + url
    return url.rstrip("/")


class CamSpireConfigFlow(ConfigFlow, domain=DOMAIN):
    VERSION = 1

    async def async_step_user(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        errors: dict[str, str] = {}
        if user_input is not None:
            url = _norm(user_input[CONF_URL])
            try:
                info = await _validate(self.hass, url, user_input[CONF_TOKEN].strip(), user_input[CONF_VERIFY_SSL])
            except CamSpireAuthError:
                errors["base"] = "invalid_auth"
            except CamSpireError:
                errors["base"] = "cannot_connect"
            else:
                await self.async_set_unique_id(urlparse(url).netloc.lower())
                self._abort_if_unique_id_configured()
                host = (user_input.get(CONF_RTSP_HOST) or "").strip()
                return self.async_create_entry(
                    title=f"CamSpire ({urlparse(url).hostname})",
                    data={CONF_URL: url, CONF_TOKEN: user_input[CONF_TOKEN].strip(), CONF_VERIFY_SSL: user_input[CONF_VERIFY_SSL]},
                    options={CONF_RTSP: bool(host), CONF_RTSP_HOST: host,
                             CONF_RTSP_PORT: int(user_input.get(CONF_RTSP_PORT) or DEFAULT_RTSP_PORT)},
                    description_placeholders={"cameras": str(info["cameras"])})
        prev = user_input or {}
        guess = urlparse(_norm(prev[CONF_URL])).hostname if prev.get(CONF_URL) else ""
        schema = vol.Schema({
            vol.Required(CONF_URL, default=prev.get(CONF_URL, "http://")): str,
            vol.Required(CONF_TOKEN): str,
            vol.Optional(CONF_VERIFY_SSL, default=True): bool,
            # Live-Stream geht direkt per RTSP an den Server – eine Domain hinter einem Web-Proxy funktioniert dafür nicht
            vol.Optional(CONF_RTSP_HOST, default=prev.get(CONF_RTSP_HOST, guess if _is_ip(guess) else "")): str,
            vol.Optional(CONF_RTSP_PORT, default=prev.get(CONF_RTSP_PORT, DEFAULT_RTSP_PORT)): vol.All(vol.Coerce(int), vol.Range(min=1, max=65535)),
        })
        return self.async_show_form(step_id="user", data_schema=schema, errors=errors)

    async def async_step_reauth(self, entry_data: dict[str, Any]) -> ConfigFlowResult:
        return await self.async_step_reauth_confirm()

    async def async_step_reauth_confirm(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        errors: dict[str, str] = {}
        entry = self._get_reauth_entry()
        if user_input is not None:
            try:
                await _validate(self.hass, entry.data[CONF_URL], user_input[CONF_TOKEN].strip(), entry.data.get(CONF_VERIFY_SSL, True))
            except CamSpireAuthError:
                errors["base"] = "invalid_auth"
            except CamSpireError:
                errors["base"] = "cannot_connect"
            else:
                return self.async_update_reload_and_abort(entry, data_updates={CONF_TOKEN: user_input[CONF_TOKEN].strip()})
        return self.async_show_form(step_id="reauth_confirm", data_schema=vol.Schema({vol.Required(CONF_TOKEN): str}), errors=errors)

    @staticmethod
    @callback
    def async_get_options_flow(config_entry: ConfigEntry) -> OptionsFlow:
        return CamSpireOptionsFlow()


class CamSpireOptionsFlow(OptionsFlow):
    async def async_step_init(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        if user_input is not None:
            return self.async_create_entry(data=user_input)
        o = self.config_entry.options
        host = urlparse(self.config_entry.data[CONF_URL]).hostname
        return self.async_show_form(step_id="init", data_schema=vol.Schema({
            vol.Optional(CONF_RTSP, default=o.get(CONF_RTSP, True)): bool,
            vol.Optional(CONF_RTSP_HOST, default=o.get(CONF_RTSP_HOST, host)): str,
            vol.Optional(CONF_RTSP_PORT, default=o.get(CONF_RTSP_PORT, DEFAULT_RTSP_PORT)): vol.All(vol.Coerce(int), vol.Range(min=1, max=65535)),
        }))
