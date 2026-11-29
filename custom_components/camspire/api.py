"""Kleiner Client für die CamSpire-REST-API und den Live-WebSocket."""
from __future__ import annotations

import asyncio
import json
import logging
from collections.abc import Awaitable, Callable
from typing import Any

import aiohttp

_LOGGER = logging.getLogger(__name__)


class CamSpireError(Exception):
    """Allgemeiner Fehler."""


class CamSpireAuthError(CamSpireError):
    """Token ungültig / fehlende Rechte."""


class CamSpireApi:
    def __init__(self, session: aiohttp.ClientSession, url: str, token: str, verify_ssl: bool = True) -> None:
        self.session = session
        self.url = url.rstrip("/")
        self.token = token
        self.ssl = bool(verify_ssl)

    @property
    def headers(self) -> dict[str, str]:
        return {"Authorization": f"Bearer {self.token}"}

    async def request(self, method: str, path: str, *, params: dict | None = None, json_body: Any = None,
                      timeout: float = 20, raw: bool = False) -> Any:
        try:
            async with self.session.request(method, f"{self.url}{path}", params=params, json=json_body,
                                            headers=self.headers, ssl=self.ssl,
                                            timeout=aiohttp.ClientTimeout(total=timeout)) as r:
                if r.status in (401, 403):
                    raise CamSpireAuthError(f"HTTP {r.status}")
                if r.status >= 400:
                    try:
                        detail = (await r.json()).get("detail")
                    except Exception:  # noqa: BLE001
                        detail = await r.text()
                    raise CamSpireError(f"HTTP {r.status}: {detail}")
                if raw:
                    return await r.read()
                return await r.json(content_type=None)
        except (aiohttp.ClientError, asyncio.TimeoutError) as err:
            raise CamSpireError(f"CamSpire nicht erreichbar: {err}") from err

    async def get(self, path: str, **params: Any) -> Any:
        return await self.request("GET", path, params={k: v for k, v in params.items() if v is not None})

    async def post(self, path: str, body: Any = None) -> Any:
        return await self.request("POST", path, json_body=body if body is not None else {})

    async def put(self, path: str, body: Any = None) -> Any:
        return await self.request("PUT", path, json_body=body if body is not None else {})

    async def image(self, path: str, **params: Any) -> bytes:
        return await self.request("GET", path, params={k: v for k, v in params.items() if v is not None}, raw=True)

    async def listen(self, on_message: Callable[[dict], Awaitable[None] | None], stop: asyncio.Event) -> None:
        """Live-Nachrichten (Ereignisse, Zähler, Klingel …) – verbindet sich bei Abbruch neu."""
        ws_url = self.url.replace("http://", "ws://", 1).replace("https://", "wss://", 1) + "/api/ws"
        delay = 2
        while not stop.is_set():
            try:
                async with self.session.ws_connect(ws_url, headers=self.headers, ssl=self.ssl, heartbeat=30) as ws:
                    delay = 2
                    async for msg in ws:
                        if msg.type == aiohttp.WSMsgType.TEXT:
                            try:
                                data = json.loads(msg.data)
                            except ValueError:
                                continue
                            res = on_message(data)
                            if asyncio.iscoroutine(res):
                                await res
                        elif msg.type in (aiohttp.WSMsgType.CLOSED, aiohttp.WSMsgType.ERROR):
                            break
                        if stop.is_set():
                            break
            except asyncio.CancelledError:
                raise
            except Exception as err:  # noqa: BLE001
                _LOGGER.debug("CamSpire-WebSocket getrennt: %s", err)
            if stop.is_set():
                break
            try:
                await asyncio.wait_for(stop.wait(), timeout=delay)
            except asyncio.TimeoutError:
                pass
            delay = min(delay * 2, 60)
