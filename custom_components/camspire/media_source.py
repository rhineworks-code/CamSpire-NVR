"""Medien-Browser: Kameras → Tage → Ereignisse (mit Vorschaubild), dazu „Geschützt“. Abspielen als MP4."""
from __future__ import annotations

import time
from datetime import datetime

from homeassistant.components.media_player import BrowseError, MediaClass, MediaType
from homeassistant.components.media_source import BrowseMediaSource, MediaSource, MediaSourceItem, PlayMedia, Unresolvable
from homeassistant.core import HomeAssistant

from .api import CamSpireError
from .const import DOMAIN
from .sensor import LABEL_DE

DAYS = 14


async def async_get_media_source(hass: HomeAssistant) -> MediaSource:
    return CamSpireMediaSource(hass)


def _proxy(entry_id: str, path: str) -> str:
    return f"/api/camspire/{entry_id}/{path.lstrip('/')}"


def _thumb(hass: HomeAssistant, entry_id: str, path: str) -> str:
    """Vorschaubilder signieren – <img> im Medien-Browser schickt keinen Anmelde-Header mit."""
    url = _proxy(entry_id, path)
    try:
        from datetime import timedelta
        from homeassistant.components.http.auth import async_sign_path
        q = ""
        if "?" in url:
            url, q = url.split("?", 1)
        signed = async_sign_path(hass, url, timedelta(hours=2))
        return signed + (("&" if "?" in signed else "?") + q if q else "")
    except Exception:  # noqa: BLE001
        return url


class CamSpireMediaSource(MediaSource):
    name = "CamSpire"

    def __init__(self, hass: HomeAssistant) -> None:
        super().__init__(DOMAIN)
        self.hass = hass

    def _coords(self) -> dict:
        return self.hass.data.get(DOMAIN, {})

    async def async_resolve_media(self, item: MediaSourceItem) -> PlayMedia:
        parts = (item.identifier or "").split("/")
        if len(parts) == 3 and parts[1] == "ev" and parts[0] in self._coords():
            return PlayMedia(_proxy(parts[0], f"api/events/{parts[2]}/clip.mp4"), "video/mp4")
        raise Unresolvable("Unbekanntes CamSpire-Medium")

    async def async_browse_media(self, item: MediaSourceItem) -> BrowseMediaSource:
        ident = item.identifier or ""
        coords = self._coords()
        if not ident:
            if len(coords) == 1:
                return await self._cameras(next(iter(coords)), root=True)
            return self._dir("", "CamSpire", [self._dir(e, c.entry.title, [], can_expand=True) for e, c in coords.items()])
        parts = ident.split("/")
        if parts[0] not in coords:
            raise BrowseError("CamSpire-Eintrag nicht gefunden")
        if len(parts) == 1:
            return await self._cameras(parts[0])
        if len(parts) == 2:
            return self._days(parts[0], parts[1])
        return await self._events(parts[0], parts[1], parts[2])

    # ------------------------------------------------------------------ Ebenen
    def _dir(self, ident: str, title: str, children: list, can_expand: bool = True, thumb: str | None = None) -> BrowseMediaSource:
        return BrowseMediaSource(domain=DOMAIN, identifier=ident, media_class=MediaClass.DIRECTORY,
                                 media_content_type=MediaType.VIDEO, title=title, can_play=False,
                                 can_expand=can_expand, children=children, children_media_class=MediaClass.VIDEO,
                                 thumbnail=thumb)

    async def _cameras(self, entry_id: str, root: bool = False) -> BrowseMediaSource:
        c = self._coords()[entry_id]
        kids = [self._dir(f"{entry_id}/{cam['id']}", cam["name"], [],
                          thumb=_thumb(self.hass, entry_id, f"api/cameras/{cam['id']}/frame.jpg?w=320"))
                for cam in (c.data or {}).get("cameras", [])]
        kids.append(self._dir(f"{entry_id}/_protected", "🔒 Geschützte Ereignisse", []))
        return self._dir("" if root else entry_id, "CamSpire" if root else c.entry.title, kids)

    def _days(self, entry_id: str, cid: str) -> BrowseMediaSource:
        if cid == "_protected":
            return self._dir_events_placeholder(entry_id, cid)
        today = datetime.now().replace(hour=0, minute=0, second=0, microsecond=0)
        kids = []
        for i in range(DAYS):
            d = datetime.fromtimestamp(today.timestamp() - i * 86400)
            title = "Heute" if i == 0 else "Gestern" if i == 1 else d.strftime("%a, %d.%m.%Y")
            kids.append(self._dir(f"{entry_id}/{cid}/{d.strftime('%Y-%m-%d')}", title, []))
        cam = self._coords()[entry_id].camera(cid) or {"name": cid}
        return self._dir(f"{entry_id}/{cid}", cam["name"], kids)

    def _dir_events_placeholder(self, entry_id: str, cid: str) -> BrowseMediaSource:
        # „Geschützt“ hat keine Tagesebene – direkt die Ereignisse
        return self._dir(f"{entry_id}/{cid}", "Geschützte Ereignisse",
                         [self._dir(f"{entry_id}/{cid}/all", "Alle geschützten Ereignisse", [])])

    async def _events(self, entry_id: str, cid: str, day: str) -> BrowseMediaSource:
        c = self._coords()[entry_id]
        try:
            if cid == "_protected":
                evs = await c.api.get("/api/events", protected="true", limit=500)
                title = "Geschützte Ereignisse"
            else:
                start = time.mktime(time.strptime(day, "%Y-%m-%d"))
                evs = await c.api.get("/api/events", camera=cid, after=start, before=start + 86400, limit=500)
                title = day
        except CamSpireError as err:
            raise BrowseError(str(err)) from err
        cams = {x["id"]: x["name"] for x in (c.data or {}).get("cameras", [])}
        kids = []
        for e in evs:
            if not e.get("clip"):
                continue
            t = time.strftime("%H:%M:%S" if cid != "_protected" else "%d.%m. %H:%M", time.localtime(e["start_ts"]))
            what = e.get("sub_label") or LABEL_DE.get(e["label"], e["label"])
            extra = f" · {cams.get(e['camera'], e['camera'])}" if cid == "_protected" else ""
            kids.append(BrowseMediaSource(
                domain=DOMAIN, identifier=f"{entry_id}/ev/{e['id']}", media_class=MediaClass.VIDEO,
                media_content_type="video/mp4", title=f"{t} {what}{extra}", can_play=True, can_expand=False,
                thumbnail=_thumb(self.hass, entry_id, e["thumb_url"]) if e.get("thumb_url") else None))
        return self._dir(f"{entry_id}/{cid}/{day}", title, kids)
