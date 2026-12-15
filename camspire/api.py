"""REST-API, WebSocket-Push, go2rtc-Proxy und Auslieferung der Web-Oberfläche."""
from __future__ import annotations

import asyncio
import base64
import json
import logging
import os
import subprocess
import threading
import time
from pathlib import Path
from typing import Any

import httpx
from fastapi import FastAPI, File, HTTPException, Request, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, JSONResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from starlette.background import BackgroundTask

from . import __version__

log = logging.getLogger("camspire.api")
WEB = Path(__file__).resolve().parent / "web"
GO2RTC = "127.0.0.1:1984"
HOP = {"connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "te", "trailers",
       "transfer-encoding", "upgrade", "host", "content-length", "content-encoding", "authorization", "cookie"}


class Hub:
    """Thread-sicherer Push an alle verbundenen Browser."""

    def __init__(self) -> None:
        self.loop: asyncio.AbstractEventLoop | None = None
        self.clients: set[asyncio.Queue] = set()

    def publish(self, msg: dict) -> None:
        if self.loop and self.clients:
            self.loop.call_soon_threadsafe(self._fanout, msg)

    def _fanout(self, msg: dict) -> None:
        for q in list(self.clients):
            if q.qsize() < 200:
                q.put_nowait(msg)


class TrainSave(BaseModel):
    boxes: list[dict]
    verified: bool = True


class LabelBody(BaseModel):
    title: str


class ResetBody(BaseModel):
    confirm: str
    keep_recordings: bool = True


class FaceAssign(BaseModel):
    person_id: int | None = None
    name: str | None = None


class DetectToggle(BaseModel):
    enabled: bool


class PersonIn(BaseModel):
    name: str


class StreamTest(BaseModel):
    url: str


class MqttTest(BaseModel):
    host: str
    port: int = 1883
    username: str = ""
    password: str = ""


def create_app(ctx) -> FastAPI:
    app = FastAPI(title="CamSpire NVR", version=__version__, docs_url="/api/docs", openapi_url="/api/openapi.json")
    paths, db = ctx.paths, ctx.db
    http = httpx.AsyncClient(timeout=httpx.Timeout(30.0, read=None))
    gpu_cache: dict[str, Any] = {"ts": 0, "data": None}

    # ------------------------------------------------------------------ Anmeldung & Rechte
    auth = ctx.auth
    PUBLIC = ("/api/health", "/api/auth/", "/static/", "/manifest.webmanifest", "/sw.js", "/favicon.ico",
              "/api/push/image/", "/api/push/mute/", "/api/push/app/register",
              "/api/push/app/token", "/api/push/app/ack", "/api/app/", "/.well-known/")
    import re as _re
    R_CAM = _re.compile(r"^/api/cameras/([a-z0-9_]+)/")
    R_EVENT = _re.compile(r"^/api/events/([^/]+)(/.*)?$")

    def _token_from(headers, cookies, query) -> str | None:
        h = headers.get("authorization", "")
        if h.lower().startswith("bearer "):
            return h[7:].strip()
        return query.get("token")

    def user_from(headers, cookies, query):
        u = auth.from_session(cookies.get("camspire_session"))
        if u is None:
            u = auth.from_token(_token_from(headers, cookies, query))
        return u

    def stream_cam(src: str | None) -> str | None:
        if not src:
            return None
        for suf in ("_sub_h264", "_h264", "_sub", "_live"):
            if src.endswith(suf):
                return src[: -len(suf)]
        return src

    def rule(method: str, path: str, query) -> tuple[list[str] | None, str | None, bool]:
        """(benötigte Rechte – eines davon reicht, Kamera, nur Admin)"""
        cam = query.get("camera")
        m = R_CAM.match(path)
        if m:
            cam = m.group(1)
        if path.startswith(("/api/users", "/api/update", "/api/system/")):
            return None, None, True
        if path.startswith(("/api/settings", "/api/storage", "/api/archive", "/api/ptz/test", "/api/genai", "/api/training")):
            return ["settings"], None, False
        if path.startswith("/api/summaries"):
            return ["events"], None, False
        if path.startswith("/api/extras"):
            return ["system", "settings"], None, False
        if path.startswith("/api/alarm"):
            return (None if method == "GET" else ["arm"]), None, False
        if path.startswith("/api/search"):
            return ["events"], None, False
        if path.startswith("/api/faces"):
            return (["events", "faces"] if method == "GET" else ["faces"]), None, False
        if path.endswith(("/clip.mp4", "/export.mp4")) or path.startswith("/api/clips/"):
            perm = ["download"]
        elif path.startswith("/api/events"):
            perm = ["events"] if method == "GET" else ["events_manage"]
        elif path.startswith("/api/timeline"):
            perm = ["history"]
        elif path.startswith("/api/segments/") or path.endswith("/vod.m3u8"):
            perm = ["history", "events"]        # Ereignis-Clips laufen ebenfalls über HLS
        elif m and path.endswith("/detect"):
            perm = ["detect_toggle"]
        elif m and path.endswith("/ring"):
            perm = ["live", "events"]
        elif m and "/ptz" in path:
            perm = ["ptz"] if method != "GET" else ["ptz", "live"]
        elif m and path.endswith((".jpg",)):
            perm = ["live", "events", "history", "settings"]
        elif path.startswith("/media/"):
            perm = ["events", "faces"]
            parts = path.split("/")
            if len(parts) > 3 and parts[2] == "snapshots":
                cam = parts[3]
        elif path.startswith("/go2rtc/"):
            tail = path[len("/go2rtc/"):]
            if not (tail.endswith(".js") or tail.startswith("api/ws") or tail.startswith("api/webrtc")):
                return None, None, True
            perm = ["live", "history"]
            cam = stream_cam(query.get("src")) if not tail.endswith(".js") else None
        else:
            perm = None
        me = R_EVENT.match(path)
        if me and me.group(1) not in ("summary",):
            r = db.one("SELECT camera FROM events WHERE id=?", (me.group(1),))
            cam = r["camera"] if r else cam
        if path.startswith("/api/segments/"):
            sid = path.rsplit("/", 1)[-1].split(".")[0]
            r = db.one("SELECT camera FROM segments WHERE id=?", (sid,)) if sid.isdigit() else None
            cam = r["camera"] if r else cam
        if path.startswith("/api/clips/"):
            r = db.one("SELECT camera FROM clips WHERE id=?", (path.rsplit("/", 1)[-1].split(".")[0],))
            cam = r["camera"] if r else cam
        return perm, cam, False

    def allowed_cams(request) -> list[str] | None:
        u = request.state.user
        return None if u.is_admin or u.cameras is None else list(u.cameras)

    def _fail(status: int, msg: str, setup: bool = False):
        return JSONResponse({"detail": msg, "setup": setup}, status_code=status)

    @app.middleware("http")
    async def auth_mw(request: Request, call_next):
        path = request.url.path
        request.state.user = None
        if path == "/" or path.startswith(PUBLIC):
            u = user_from(request.headers, request.cookies, request.query_params)
            request.state.user = u
            return await call_next(request)
        u = user_from(request.headers, request.cookies, request.query_params)
        if u is None:
            return _fail(401, "Nicht angemeldet", setup=not auth.has_users())
        request.state.user = u
        if path.startswith("/go2rtc/") and "_raw" in (request.query_params.get("src") or request.url.query or ""):
            return _fail(403, "Ungeschwärzte Rohstreams sind gesperrt (Privatsphäre-Masken)")
        perm, cam, admin_only = rule(request.method, path, request.query_params)
        if admin_only and not u.is_admin:
            return _fail(403, "Nur für Admins")
        if perm and not any(u.can(p) for p in perm):
            return _fail(403, "Dafür fehlt dir die Berechtigung")
        if cam and not u.cam_ok(cam):
            return _fail(403, "Kein Zugriff auf diese Kamera")
        return await call_next(request)

    @app.on_event("startup")
    async def _startup() -> None:
        ctx.hub.loop = asyncio.get_running_loop()

    # ------------------------------------------------------------------ Basis
    @app.get("/api/health")
    def health():
        upd = getattr(ctx, "updater", None)
        return {"ok": True, "app": "camspire", "version": __version__, "sha": upd.current["sha"] if upd else None}

    # ------------------------------------------------------------------ Update aus der App (nur Admin)
    @app.get("/api/update")
    def update_status():
        return ctx.updater.status()

    @app.get("/api/update/history")
    def update_history():
        # Versionsgeschichte – wird beim Image-Build aus der Git-Historie erzeugt (tools/changelog.py)
        f = Path(__file__).resolve().parent / "changelog.json"
        try:
            versions = json.loads(f.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            versions = []
        return {"current": __version__, "versions": versions}

    @app.post("/api/update/check")
    def update_check():
        return ctx.updater.check()

    @app.post("/api/update/apply")
    def update_apply():
        from .updater import UpdateError
        try:
            return ctx.updater.apply()
        except UpdateError as e:
            raise HTTPException(e.status, str(e))

    def _cam_info(cid: str) -> dict:
        cam = ctx.cfg.cameras[cid]
        w = ctx.workers.get(cid)
        mode = cam.record_mode_effective(ctx.cfg.record)
        tc = cam.live_transcode
        return {"id": cid, "name": cam.name, "has_sub": bool(cam.sub), "faces": cam.faces and bool(ctx.faces),
                "record": mode != "off", "record_mode": mode,
                "zones": {n: z.points for n, z in cam.zones.items()},
                "lines": list(cam.lines), "plates": cam.plates and bool(ctx.plates),
                "doorbell": cam.doorbell, "ptz": cam.ptz.enabled, "autotrack": cam.ptz.autotrack,
                "packages": [n for n, z in cam.zones.items() if z.packages],
                "sounds": list(cam.sounds), "tamper": cam.tamper, "privacy": bool(cam.privacy),
                "tamper_active": sorted(ctx.tamper.watches[cid].active) if getattr(ctx, "tamper", None) and cid in ctx.tamper.watches else [],
                "live_stream": f"{cid}_sub" if cam.sub else cid, "main_stream": cid,
                # H.264-Varianten (Umwandlung auf der GPU), falls der Browser H.265 nicht kann
                "live_stream_h264": (f"{cid}_sub_h264" if cam.sub else f"{cid}_h264") if tc != "off" else None,
                "main_stream_h264": f"{cid}_h264" if tc != "off" else None,
                "live_fast": f"{cid}_live" if tc != "off" else None,
                "transcode": tc, "codecs": ctx.codecs.get(cid, {}),
                "stats": w.stats() if w else None, "counts": ctx.events.counts.get(cid, {})}

    def _cams_for(request) -> list[str]:
        u = request.state.user
        return [c for c in ctx.cfg.cameras if u.cam_ok(c)]

    @app.get("/api/config")
    def config(request: Request):
        return {"version": __version__, "cameras": [_cam_info(c) for c in _cams_for(request)],
                "me": request.state.user.public(), "setup": False,
                "record": ctx.cfg.record.model_dump(), "faces": ctx.cfg.faces.model_dump(), "faces_active": bool(ctx.faces),
                "objects": ctx.cfg.objects.track, "mqtt": {"enabled": ctx.cfg.mqtt.enabled, "prefix": ctx.cfg.mqtt.topic_prefix}}

    @app.get("/api/cameras")
    def cameras(request: Request):
        return [_cam_info(c) for c in _cams_for(request)]

    @app.get("/api/cameras/{cid}/latest.jpg")
    def latest(cid: str, boxes: int = 1, w: int = 960):
        wk = ctx.workers.get(cid)
        if not wk:
            raise HTTPException(404)
        data = wk.latest_jpeg(annotate=bool(boxes), max_w=max(160, min(w, 1920)))
        if data is None:
            raise HTTPException(503, "Noch kein Bild")
        return Response(data, media_type="image/jpeg", headers={"Cache-Control": "no-store"})

    # ------------------------------------------------------------------ Türklingel
    @app.api_route("/api/cameras/{cid}/ring", methods=["GET", "POST"])
    def ring(cid: str):
        """Klingeln auslösen – z. B. aus Home Assistant, Node-RED oder direkt von der Klingel (HTTP-Aufruf)."""
        if not ctx.cfg.cameras.get(cid):
            raise HTTPException(404)
        if not ctx.cfg.cameras[cid].doorbell:
            raise HTTPException(400, "Für diese Kamera ist „Türklingel“ nicht eingeschaltet")
        return ctx.ring(cid, "http")

    # ------------------------------------------------------------------ PTZ
    def _ptz(cid: str):
        p = ctx.ptz.get(cid)
        if not p:
            raise HTTPException(404, "PTZ ist für diese Kamera nicht eingeschaltet")
        return p

    def _ptz_call(fn):
        from .onvif import OnvifError
        try:
            return fn()
        except OnvifError as e:
            raise HTTPException(502, str(e))

    @app.get("/api/cameras/{cid}/ptz")
    async def ptz_status(cid: str):
        p = _ptz(cid)
        presets = []
        try:
            presets = await asyncio.to_thread(p.presets)
        except Exception:
            pass
        return {**p.status(), "presets": presets}

    @app.post("/api/cameras/{cid}/ptz/move")
    async def ptz_move(cid: str, request: Request):
        b = await request.json()
        p = _ptz(cid)
        await asyncio.to_thread(_ptz_call, lambda: p.move(float(b.get("pan", 0)), float(b.get("tilt", 0)), float(b.get("zoom", 0))))
        return {"ok": True}

    @app.post("/api/cameras/{cid}/ptz/stop")
    async def ptz_stop(cid: str):
        p = _ptz(cid)
        await asyncio.to_thread(_ptz_call, p.stop)
        return {"ok": True}

    @app.post("/api/cameras/{cid}/ptz/goto")
    async def ptz_goto(cid: str, request: Request):
        b = await request.json()
        p = _ptz(cid)
        await asyncio.to_thread(_ptz_call, lambda: p.goto(str(b["token"])))
        return {"ok": True}

    @app.post("/api/cameras/{cid}/ptz/presets")
    async def ptz_set_preset(cid: str, request: Request):
        b = await request.json()
        name = str(b.get("name") or "").strip()[:40]
        if not name:
            raise HTTPException(400, "Name fehlt")
        p = _ptz(cid)
        tok = await asyncio.to_thread(_ptz_call, lambda: p.set_preset(name))
        return {"token": tok, "presets": await asyncio.to_thread(_ptz_call, lambda: p.presets(True))}

    @app.delete("/api/cameras/{cid}/ptz/presets/{token}")
    async def ptz_del_preset(cid: str, token: str):
        p = _ptz(cid)
        await asyncio.to_thread(_ptz_call, lambda: p.remove_preset(token))
        return {"presets": await asyncio.to_thread(_ptz_call, lambda: p.presets(True))}

    @app.post("/api/cameras/{cid}/ptz/autotrack")
    async def ptz_autotrack(cid: str, request: Request):
        b = await request.json()
        p = _ptz(cid)
        p.autotrack = bool(b.get("enabled"))
        if cid in ctx.cfg.cameras:
            ctx.cfg.cameras[cid].ptz.autotrack = p.autotrack     # ohne Kamera-Neustart übernehmen
            from .config import save_config
            await asyncio.to_thread(save_config, paths.config, ctx.cfg)
        return p.status()

    @app.post("/api/cameras/{cid}/ptz/calibrate")
    async def ptz_calibrate(cid: str):
        """Richtung prüfen: kurz rechts/oben schwenken und am Bildversatz messen, wohin die Kamera wirklich fährt."""
        from .onvif import OnvifError
        p = ctx.ptz.get(cid)
        wk = ctx.workers.get(cid)
        if not p or not wk:
            raise HTTPException(409, "PTZ ist für diese Kamera nicht aktiv – erst einschalten und speichern")
        try:
            r = await asyncio.to_thread(p.calibrate, wk.latest_frame)
        except OnvifError as e:
            raise HTTPException(502, str(e))
        return r

    @app.post("/api/ptz/test")
    async def ptz_test(request: Request):
        """Einstellungen → Kamera → PTZ „Testen“."""
        from .config import CameraCfg
        from .onvif import Onvif, OnvifError
        from .ptz import credentials
        raw = await request.json()
        cid = raw.pop("_id", "")
        old = ctx.cfg.cameras.get(cid)
        ptz = raw.get("ptz") or {}
        if ptz.get("password") == "********":
            ptz["password"] = old.ptz.password if old else ""
        cam = CameraCfg.model_validate({**raw, "ptz": ptz})
        host, port, user, pw = credentials(cam)
        if not host:
            return {"ok": False, "message": "Keine Adresse – Stream-URL oder PTZ-Adresse eintragen"}

        def run():
            c = Onvif(host, port, user, pw)
            try:
                info = c.connect()
                pr = c.presets()
                return {"ok": True, "message": f"Verbunden – {len(pr)} Presets", "presets": pr, **info}
            except OnvifError as e:
                return {"ok": False, "message": str(e)}
        return await asyncio.to_thread(run)

    # ------------------------------------------------------------------ Geschützte Ereignisse
    @app.post("/api/events/{eid}/protect")
    async def protect_event(eid: str, request: Request):
        b = await request.json()
        try:
            return await asyncio.to_thread(ctx.archive.protect, eid, bool(b.get("protected", True)))
        except KeyError:
            raise HTTPException(404)

    @app.post("/api/archive/test")
    async def archive_test(request: Request):
        from .config import SECRET, ArchiveCfg
        raw = await request.json()
        if raw.get("password") == SECRET:
            raw["password"] = ctx.cfg.archive.password
        return await asyncio.to_thread(ctx.archive.test, ArchiveCfg.model_validate(raw))

    @app.post("/api/cameras/{cid}/detect")
    def toggle_detect(cid: str, body: DetectToggle):
        if cid not in ctx.workers:
            raise HTTPException(404)
        ctx.set_detect(cid, body.enabled)
        return {"enabled": body.enabled}

    # ------------------------------------------------------------------ Aufnahmen / Zeitachse
    from .recorder import SEG_MAX, export_mp4, hls_playlist, merge_ranges, query_segments

    def _export(cid: str, start: float, end: float, name: str):
        if end <= start or end - start > 3 * 3600:
            raise HTTPException(400, "Ungültiger Zeitraum (max. 3 h)")
        segs = query_segments(db, cid, start, end)
        if not segs:
            raise HTTPException(404, "Keine Aufnahme in diesem Zeitraum")
        out = paths.cache / f"export_{cid}_{int(start)}_{int(time.time() * 1000) % 100000}.mp4"
        res = export_mp4(segs, ctx.storage.resolve, out)
        if not res:
            raise HTTPException(500, "Export fehlgeschlagen")
        return FileResponse(res, media_type="video/mp4", filename=name,
                            background=BackgroundTask(res.unlink, missing_ok=True))

    @app.get("/api/cameras/{cid}/export.mp4")
    def export(cid: str, start: float, end: float):
        t = time.strftime("%Y-%m-%d_%H-%M", time.localtime(start))
        return _export(cid, start, end, f"{cid}_{t}.mp4")

    @app.get("/api/timeline")
    def timeline(camera: str, start: float, end: float):
        segs = db.query("SELECT start_ts, end_ts, event FROM segments WHERE camera=? AND start_ts>? AND start_ts<? AND end_ts>? "
                        "ORDER BY start_ts", (camera, start - SEG_MAX, end, start))
        evs = db.query("SELECT id, label, grp, start_ts, end_ts, sub_label, top_score, thumb FROM events "
                       "WHERE camera=? AND COALESCE(end_ts, ?)>? AND start_ts<? ORDER BY start_ts",
                       (camera, time.time(), start, end))
        for e in evs:
            e["thumb_url"] = f"/media/{e['thumb']}" if e.get("thumb") else None
        first = db.one("SELECT MIN(start_ts) AS t FROM segments WHERE camera=?", (camera,))
        act = getattr(ctx, "activity", None)
        step = max(10, (end - start) / 4000)                 # höchstens ~4000 Werte
        return {"ranges": merge_ranges(segs), "events": evs, "first": first["t"] if first else None,
                "now": time.time(), "pre_roll": ctx.cfg.record.pre_roll,
                "activity": act.query(camera, start, end, step) if act else [], "activity_step": max(10, int(step // 10 * 10))}

    # Vorschau-Bilder für das Ziehen der Zeitmarke: Stunden-Videos + Einzelbilder der laufenden Stunde
    @app.get("/api/cameras/{cid}/previews")
    def previews(cid: str, start: float, end: float):
        pv = getattr(ctx, "previews", None)
        return {"hours": pv.query(cid, start, min(end, start + 12 * 3600)) if pv else []}

    @app.get("/api/cameras/{cid}/preview/{h}.mp4")
    def preview_video(cid: str, h: int):
        pv = getattr(ctx, "previews", None)
        p = pv.file(cid, f"{h}.mp4") if pv else None
        if not p:
            raise HTTPException(404)
        return FileResponse(p, media_type="video/mp4", headers={"Cache-Control": "private, max-age=86400"})

    @app.get("/api/cameras/{cid}/preview/{h}/{ms}.jpg")
    def preview_image(cid: str, h: int, ms: int):
        pv = getattr(ctx, "previews", None)
        p = pv.file(cid, f"{h}/{ms}.jpg") if pv else None
        if not p:
            raise HTTPException(404)
        return FileResponse(p, media_type="image/jpeg", headers={"Cache-Control": "private, max-age=86400"})

    # Vorschaubild zu einem beliebigen Zeitpunkt (für das Ziehen der Zeitmarke im Verlauf)
    _frame_cache: dict = {}
    _frame_sem = threading.Semaphore(2)

    @app.get("/api/cameras/{cid}/frame_at.jpg")
    def frame_at(cid: str, t: float, w: int = 480):
        w = max(160, min(int(w), 1280))
        key = (cid, round(t * 2) / 2, w)
        hit = _frame_cache.get(key)
        if hit:
            return Response(hit, media_type="image/jpeg", headers={"Cache-Control": "private, max-age=3600"})
        s = db.one("SELECT root, path, start_ts, end_ts FROM segments WHERE camera=? AND start_ts>? AND start_ts<=? AND end_ts>? "
                   "ORDER BY start_ts DESC LIMIT 1", (cid, t - SEG_MAX, t, t))
        if not s:
            raise HTTPException(404, "Keine Aufnahme zu dieser Zeit")
        p = ctx.storage.resolve(s["root"], s["path"])
        if not p.exists():
            raise HTTPException(404, "Segment nicht gefunden")
        # Segmente sind nur ~2 s lang: das erste Schlüsselbild genügt als Vorschau und ist ohne Dekodieren
        # der übrigen Bilder sofort da. Höchstens zwei gleichzeitig, damit Ziehen den Server nicht blockiert.
        if not _frame_sem.acquire(timeout=2):
            raise HTTPException(503, "Beschäftigt")
        try:
            r = subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-nostdin", "-skip_frame", "nokey",
                                "-i", str(p), "-frames:v", "1", "-vf", f"scale={w}:-2", "-q:v", "6", "-f", "mjpeg", "pipe:1"],
                               capture_output=True, timeout=10)
        finally:
            _frame_sem.release()
        if r.returncode != 0 or not r.stdout:
            raise HTTPException(500, "Bild konnte nicht gelesen werden")
        if len(_frame_cache) > 400:
            for k in list(_frame_cache)[:100]:
                _frame_cache.pop(k, None)
        _frame_cache[key] = r.stdout
        return Response(r.stdout, media_type="image/jpeg", headers={"Cache-Control": "private, max-age=3600"})

    @app.get("/api/cameras/{cid}/vod.m3u8")
    def vod(cid: str, start: float, end: float):
        segs = query_segments(db, cid, start, min(end, start + 6 * 3600), limit=12000)
        if not segs:
            raise HTTPException(404, "Keine Aufnahme in diesem Zeitraum")
        body = hls_playlist(segs, lambda s: f"/api/segments/{s['id']}.ts")
        return Response(body, media_type="application/vnd.apple.mpegurl", headers={"Cache-Control": "no-store"})

    @app.get("/api/segments/{sid}.ts")
    def segment(sid: int):
        s = db.one("SELECT root, path FROM segments WHERE id=?", (sid,))
        if not s:
            raise HTTPException(404)
        p = ctx.storage.resolve(s["root"], s["path"])
        if not p.exists():
            raise HTTPException(404, "Segment nicht gefunden (Speicherort erreichbar?)")
        return FileResponse(p, media_type="video/mp2t", headers={"Cache-Control": "public, max-age=86400"})

    # ------------------------------------------------------------------ Ereignisse
    def _clip_for(ev: dict) -> dict | None:
        return db.one("SELECT id, start_ts, end_ts, bytes FROM clips WHERE camera=? AND start_ts<=? AND end_ts>=? "
                      "ORDER BY start_ts DESC LIMIT 1", (ev["camera"], ev["start_ts"] + 2, ev["start_ts"]))

    def _event_range(ev: dict) -> tuple[float, float]:
        rc = ctx.cfg.record
        return ev["start_ts"] - rc.pre_roll, (ev.get("end_ts") or time.time()) + rc.post_roll

    def _event_out(ev: dict) -> dict:
        ev = db.event_out(ev)
        ev["clip"] = None
        if ev.get("end_ts"):
            a, b = _event_range(ev)
            seg = db.one("SELECT MIN(start_ts) AS s FROM segments WHERE camera=? AND start_ts>? AND start_ts<? AND end_ts>?",
                         (ev["camera"], a - SEG_MAX, b, a))
            if seg and seg["s"] is not None:
                ev["clip"] = {"hls": f"/api/cameras/{ev['camera']}/vod.m3u8?start={a:.1f}&end={b:.1f}",
                              "url": f"/api/events/{ev['id']}/clip.mp4", "start": seg["s"],
                              "offset": max(0.0, ev["start_ts"] - seg["s"] - 2)}
            else:
                clip = _clip_for(ev)      # MP4-Clips aus älteren Versionen
                if clip:
                    ev["clip"] = {"id": clip["id"], "url": f"/api/clips/{clip['id']}.mp4", "hls": None,
                                  "offset": max(0.0, ev["start_ts"] - clip["start_ts"] - 2)}
        for k in ("snapshot", "thumb", "face_thumb"):
            ev[k + "_url"] = f"/media/{ev[k]}" if ev.get(k) else None
        ev["active"] = ev.get("end_ts") is None
        return ev

    def _cam_sql(request, col: str = "camera") -> tuple[str, list]:
        cams = allowed_cams(request)
        if cams is None:
            return "", []
        if not cams:
            return " AND 0", []
        return f" AND {col} IN ({','.join('?' * len(cams))})", cams

    @app.get("/api/events")
    def events(request: Request, camera: str | None = None, grp: str | None = None, label: str | None = None,
               person: str | None = None, before: float | None = None, after: float | None = None,
               plate: str | None = None, protected: bool = False, limit: int = 60):
        sql, args = "SELECT * FROM events WHERE 1=1", []
        cs, ca = _cam_sql(request)
        sql += cs
        args += ca
        for col, val in (("camera", camera), ("grp", grp), ("label", label)):
            if val:
                vals = val.split(",")
                sql += f" AND {col} IN ({','.join('?' * len(vals))})"
                args += vals
        if person == "__known__":
            sql += " AND sub_label IS NOT NULL"
        elif person == "__unknown__":
            sql += " AND grp='person' AND sub_label IS NULL AND face_thumb IS NOT NULL"
        elif person:
            sql += " AND sub_label=?"
            args.append(person)
        if protected:
            sql += " AND protected=1"
        if plate == "__any__":
            sql += " AND plate IS NOT NULL"
        elif plate:
            sql += " AND plate LIKE ?"
            args.append("%" + "".join(c for c in plate.upper() if c.isalnum()) + "%")
        if before:
            sql += " AND start_ts<?"
            args.append(before)
        if after:
            sql += " AND start_ts>?"
            args.append(after)
        sql += " ORDER BY start_ts DESC LIMIT ?"
        args.append(max(1, min(limit, 500)))
        return [_event_out(e) for e in db.query(sql, args)]

    @app.get("/api/search")
    async def search(request: Request, q: str = "", camera: str | None = None, grp: str | None = None,
                     limit: int = 60):
        """Freitextsuche: Bildinhalt (KI) + Namen + Kennzeichen."""
        q = q.strip()
        if not q:
            return {"results": [], "enabled": bool(ctx.search)}
        limit = max(1, min(limit, 200))
        cams = allowed_cams(request)
        out: dict[str, float] = {}
        # Text-Treffer: erkannte Person / bekanntes Kennzeichen / Kennzeichen-Text
        norm = "".join(c for c in q.upper() if c.isalnum())
        txt = db.query("SELECT id FROM events WHERE sub_label LIKE ? COLLATE NOCASE" + (" OR plate LIKE ?" if len(norm) >= 3 else "")
                       + " ORDER BY start_ts DESC LIMIT 200", (f"%{q}%", f"%{norm}%") if len(norm) >= 3 else (f"%{q}%",))
        for r in txt:
            out[r["id"]] = 1.0
        # KI-Beschreibungen: alle Suchwörter müssen vorkommen
        words = [w for w in q.split() if len(w) >= 3][:6]
        if words:
            for r in db.query("SELECT id FROM events WHERE " + " AND ".join(["description LIKE ? COLLATE NOCASE"] * len(words))
                              + " ORDER BY start_ts DESC LIMIT 200", [f"%{w}%" for w in words]):
                out[r["id"]] = max(out.get(r["id"], 0), 0.95)
        if ctx.search:
            hits = await asyncio.to_thread(ctx.search.search, q, None, limit)
            for eid, sc in hits:
                out.setdefault(eid, sc)
        if not out:
            return {"results": [], "enabled": bool(ctx.search)}
        ids = list(out)
        rows = []
        for i in range(0, len(ids), 500):
            chunk = ids[i:i + 500]
            rows += db.query(f"SELECT * FROM events WHERE id IN ({','.join('?' * len(chunk))})", chunk)
        res = []
        for e in rows:
            if cams is not None and e["camera"] not in cams:
                continue
            if camera and e["camera"] not in camera.split(","):
                continue
            if grp and e["grp"] not in grp.split(","):
                continue
            e = _event_out(e)
            e["match"] = round(out[e["id"]], 3)
            res.append(e)
        res.sort(key=lambda e: (-e["match"], -e["start_ts"]))
        return {"results": res[:limit], "enabled": bool(ctx.search)}

    # ------------------------------------------------------------------ Home-Assistant-Integration
    @app.get("/api/ha/state")
    def ha_state(request: Request):
        """Kompakter Gesamtzustand für die HACS-Integration (alle 15 s abgefragt, dazu Live-Ereignisse per WebSocket)."""
        cams_ok = allowed_cams(request)
        pk = ctx.packages.status() if ctx.packages else {}
        cams = []
        for cid, cam in ctx.cfg.cameras.items():
            if cams_ok is not None and cid not in cams_ok:
                continue
            w = ctx.workers.get(cid)
            st = w.stats() if w else {}
            last = db.one("SELECT id, label, grp, start_ts, sub_label, plate FROM events WHERE camera=? "
                          "ORDER BY start_ts DESC LIMIT 1", (cid,))
            cams.append({"id": cid, "name": cam.name, "detect": cam.detect.enabled and (st or {}).get("enabled", True),
                         "status": (st or {}).get("status"), "counts": ctx.events.counts.get(cid, {}),
                         "doorbell": cam.doorbell, "ptz": cam.ptz.enabled, "autotrack": cam.ptz.autotrack,
                         "plates": cam.plates, "lines": list(cam.lines),
                         "packages": {z: bool(pk.get(cid, {}).get(z)) for z, zc in cam.zones.items() if zc.packages},
                         "last_event": last})
        persons = db.query("""SELECT p.id, p.name,
              (SELECT MAX(start_ts) FROM events e WHERE e.person_id=p.id) AS last_seen,
              (SELECT camera FROM events e WHERE e.person_id=p.id ORDER BY start_ts DESC LIMIT 1) AS last_camera
            FROM persons p ORDER BY p.name COLLATE NOCASE""")
        today = time.mktime(time.localtime()[:3] + (0, 0, 0, 0, 0, -1))
        n_today = db.one("SELECT COUNT(*) AS n FROM events WHERE start_ts>=?", (today,))["n"]
        return {"version": __version__, "alarm": ctx.alarm.state() if ctx.alarm else None, "cameras": cams,
                "persons": persons, "events_today": n_today}

    @app.get("/api/alarm")
    def alarm_get():
        return ctx.alarm.state() if ctx.alarm else {"armed": True, "mode": "always"}

    @app.put("/api/alarm")
    async def alarm_put(request: Request):
        body = await request.json()
        return await asyncio.to_thread(ctx.alarm.set, bool(body.get("armed")))

    @app.get("/api/events/summary")
    def events_summary(request: Request, days: int = 7):
        since = time.time() - days * 86400
        cs, ca = _cam_sql(request)
        rows = db.query(f"SELECT camera, grp, COUNT(*) AS n FROM events WHERE start_ts>?{cs} GROUP BY camera, grp", (since, *ca))
        hours = db.query("SELECT CAST(strftime('%H', start_ts, 'unixepoch', 'localtime') AS INTEGER) AS h, "
                         f"COUNT(*) AS n FROM events WHERE start_ts>?{cs} GROUP BY h", (since, *ca))
        people = db.query("SELECT sub_label AS name, COUNT(*) AS n, MAX(start_ts) AS last FROM events "
                          f"WHERE start_ts>?{cs} AND sub_label IS NOT NULL GROUP BY sub_label ORDER BY n DESC", (since, *ca))
        return {"by_camera": rows, "by_hour": hours, "people": people}

    @app.get("/api/events/{eid}")
    def event(eid: str):
        ev = db.one("SELECT * FROM events WHERE id=?", (eid,))
        if not ev:
            raise HTTPException(404)
        return _event_out(ev)

    @app.delete("/api/events/{eid}")
    def delete_event(eid: str):
        ev = db.one("SELECT * FROM events WHERE id=?", (eid,))
        if not ev:
            raise HTTPException(404)
        if ev.get("protected"):
            raise HTTPException(409, "Ereignis ist geschützt – erst den Schutz aufheben")
        for k in ("snapshot", "thumb"):
            if ev.get(k):
                (paths.media / ev[k]).unlink(missing_ok=True)
        db.execute("DELETE FROM events WHERE id=?", (eid,))
        for s in db.query("SELECT id, path FROM face_samples WHERE event_id=? AND source IN ('event','unknown')", (eid,)):
            (paths.faces / s["path"]).unlink(missing_ok=True)
            db.execute("DELETE FROM face_samples WHERE id=?", (s["id"],))
        # Aufnahme dieses Ereignisses freigeben, wenn kein anderes Ereignis sie braucht
        if ev.get("end_ts"):
            a, b = _event_range(ev)
            rc = ctx.cfg.record
            others = db.one("SELECT COUNT(*) AS n FROM events WHERE camera=? AND start_ts-?<? AND COALESCE(end_ts,?)+?>?",
                            (ev["camera"], rc.pre_roll, b, time.time(), rc.post_roll, a))
            if others and others["n"] == 0:
                cam = ctx.cfg.cameras.get(ev["camera"])
                mode = cam.record_mode_effective(rc) if cam else "events"
                rows = db.query("SELECT id, root, path, bytes FROM segments WHERE camera=? AND start_ts>? AND start_ts<? AND end_ts>? "
                                "AND event=1", (ev["camera"], a - SEG_MAX, b, a))
                if mode == "continuous":
                    for r in rows:
                        db.execute("UPDATE segments SET event=0 WHERE id=?", (r["id"],))
                elif ctx.retention:
                    ctx.retention._delete_segments(rows)
        if ev.get("end_ts"):
            clip = _clip_for(ev)
            if clip:
                others = db.one("SELECT COUNT(*) AS n FROM events WHERE camera=? AND start_ts BETWEEN ? AND ?",
                                (ev["camera"], clip["start_ts"] - 1, clip["end_ts"]))
                if others and others["n"] == 0:
                    c = db.one("SELECT path FROM clips WHERE id=?", (clip["id"],))
                    if c:
                        (paths.media / c["path"]).unlink(missing_ok=True)
                    db.execute("DELETE FROM clips WHERE id=?", (clip["id"],))
        return {"ok": True}

    @app.get("/api/events/{eid}/clip.mp4")
    def event_clip(eid: str):
        ev = db.one("SELECT * FROM events WHERE id=?", (eid,))
        if not ev:
            raise HTTPException(404)
        a, b = _event_range(ev)
        t = time.strftime("%Y-%m-%d_%H-%M-%S", time.localtime(ev["start_ts"]))
        return _export(ev["camera"], a, b, f"{ev['camera']}_{t}_{ev['label']}.mp4")

    @app.post("/api/events/{eid}/face")
    def correct_face(eid: str, body: FaceAssign):
        if not ctx.faces:
            raise HTTPException(400, "Gesichtserkennung ist deaktiviert")
        pid = ctx.faces.person_id_for(body.person_id, body.name)
        return ctx.faces.correct_event(eid, pid)

    @app.get("/api/clips/{cid}.mp4")
    def clip(cid: str):
        c = db.one("SELECT path FROM clips WHERE id=?", (cid,))
        if not c:
            raise HTTPException(404)
        p = paths.media / c["path"]
        if not p.exists():
            raise HTTPException(404)
        return FileResponse(p, media_type="video/mp4")

    @app.get("/media/{rel:path}")
    def media(rel: str):
        p = (paths.media / rel).resolve()
        if paths.media.resolve() not in p.parents or not p.is_file() or p.suffix.lower() not in (".jpg", ".jpeg", ".png"):
            raise HTTPException(404)
        return FileResponse(p, headers={"Cache-Control": "public, max-age=86400"})

    # ------------------------------------------------------------------ Gesichter
    def _faces():
        if not ctx.faces:
            raise HTTPException(400, "Gesichtserkennung ist deaktiviert")
        return ctx.faces

    @app.get("/api/faces/stats")
    def face_stats():
        """Warum Gesichter verworfen werden – pro Kamera, mit Erkennungsauflösung."""
        if not ctx.faces:
            return {"cameras": []}
        out = []
        for cid, cam in ctx.cfg.cameras.items():
            if not cam.faces:
                continue
            w = ctx.workers.get(cid)
            res = getattr(w, "detect_res", None) if w else None
            out.append({"id": cid, "name": cam.name, "stream": cam.detect.stream if cam.sub else "main", "level": cam.face_level,
                        "res": res, **ctx.faces.stats.get(cid, {})})
        return {"cameras": out}

    @app.get("/api/faces/persons")
    def persons():
        rows = db.query("""
            SELECT p.id, p.name, p.created,
              (SELECT COUNT(*) FROM face_samples s WHERE s.person_id=p.id AND s.source IN ('manual','auto','confirmed')) AS samples,
              (SELECT COUNT(*) FROM face_samples s WHERE s.person_id=p.id AND s.source='auto') AS learned,
              (SELECT path FROM face_samples s WHERE s.person_id=p.id ORDER BY quality DESC LIMIT 1) AS cover,
              (SELECT MAX(start_ts) FROM events e WHERE e.person_id=p.id) AS last_seen,
              (SELECT COUNT(*) FROM events e WHERE e.person_id=p.id) AS events
            FROM persons p ORDER BY p.name COLLATE NOCASE""")
        for r in rows:
            r["cover_url"] = f"/media/faces/{r['cover']}" if r["cover"] else None
        return rows

    @app.post("/api/faces/persons")
    def create_person(body: PersonIn):
        pid = _faces().person_id_for(None, body.name)
        return {"id": pid}

    @app.patch("/api/faces/persons/{pid}")
    def rename_person(pid: int, body: PersonIn):
        _faces().rename_person(pid, body.name)
        return {"ok": True}

    @app.delete("/api/faces/persons/{pid}")
    def delete_person(pid: int):
        _faces().delete_person(pid)
        return {"ok": True}

    @app.get("/api/faces/persons/{pid}/samples")
    def person_samples(pid: int):
        rows = db.query("SELECT id, quality, path, source, event_id, camera, created FROM face_samples "
                        "WHERE person_id=? AND source IN ('manual','auto','confirmed') ORDER BY created DESC", (pid,))
        for r in rows:
            r["url"] = f"/media/faces/{r['path']}"
        return rows

    @app.post("/api/faces/persons/{pid}/upload")
    async def upload(pid: int, files: list[UploadFile] = File(...)):
        f = _faces()
        ok = 0
        for up in files:
            data = await up.read()
            if await asyncio.to_thread(f.enroll_image, data, pid):
                ok += 1
        return {"added": ok, "total": len(files)}

    @app.post("/api/faces/samples/{sid}/assign")
    def assign_sample(sid: int, body: FaceAssign):
        f = _faces()
        f.assign_sample(sid, f.person_id_for(body.person_id, body.name))
        return {"ok": True}

    @app.delete("/api/faces/samples/{sid}")
    def delete_sample(sid: int):
        _faces().assign_sample(sid, None)
        return {"ok": True}

    @app.get("/api/faces/clusters")
    def clusters():
        rows = db.query("SELECT id, count, first_seen, last_seen FROM face_clusters ORDER BY last_seen DESC LIMIT 200")
        out = []
        for c in rows:
            s = db.query("SELECT id, path, quality, event_id, camera, created FROM face_samples WHERE cluster_id=? "
                         "ORDER BY quality DESC LIMIT 8", (c["id"],))
            if not s:
                continue
            for x in s:
                x["url"] = f"/media/faces/{x['path']}"
            suggestion = None
            if ctx.faces:
                import numpy as np
                cen = db.one("SELECT centroid FROM face_clusters WHERE id=?", (c["id"],))
                m = ctx.faces.match(np.frombuffer(cen["centroid"], np.float32))
                if m and m[0][1] >= ctx.cfg.faces.recognition_threshold * 0.75:
                    suggestion = {"person_id": m[0][0], "name": ctx.faces.names.get(m[0][0]), "score": round(m[0][1], 2)}
            out.append({**c, "samples": s, "suggestion": suggestion})
        return out

    @app.post("/api/faces/clusters/{cid}/assign")
    def assign_cluster(cid: int, body: FaceAssign):
        f = _faces()
        pid = f.person_id_for(body.person_id, body.name)
        if pid is None:
            raise HTTPException(400, "Name oder Person fehlt")
        n = f.assign_cluster(cid, pid)
        return {"assigned": n, "person_id": pid}

    @app.delete("/api/faces/clusters/{cid}")
    def delete_cluster(cid: int):
        _faces().delete_cluster(cid)
        return {"ok": True}

    # ------------------------------------------------------------------ System
    def _gpu() -> list[dict] | None:
        if time.time() - gpu_cache["ts"] < 5:
            return gpu_cache["data"]
        data = None
        try:
            out = subprocess.run(["nvidia-smi", "--query-gpu=name,utilization.gpu,utilization.decoder,memory.used,"
                                  "memory.total,temperature.gpu,power.draw", "--format=csv,noheader,nounits"],
                                 capture_output=True, text=True, timeout=3).stdout.strip()
            data = []
            for line in out.splitlines():
                p = [x.strip() for x in line.split(",")]
                num = lambda v: float(v) if v.replace(".", "", 1).isdigit() else None  # noqa: E731
                data.append({"name": p[0], "util": num(p[1]), "decoder": num(p[2]), "mem_used": num(p[3]),
                             "mem_total": num(p[4]), "temp": num(p[5]), "power": num(p[6]) if len(p) > 6 else None})
        except Exception:
            data = None
        gpu_cache.update(ts=time.time(), data=data)
        return data

    # ------------------------------------------------------------------ Sabotage / Geräusche / KI / Zusammenfassung
    @app.get("/api/extras")
    def extras(request: Request):
        u = request.state.user
        tam = getattr(ctx, "tamper", None)
        snd = getattr(ctx, "sounds", None)
        return {
            "tamper": {cid: w.status() for cid, w in (tam.watches.items() if tam else []) if u.cam_ok(cid)},
            "sounds": snd.status() if snd else {"ready": False, "error": None if not any(c.sounds for c in ctx.cfg.cameras.values())
                                                else "wird geladen …", "cameras": {}},
            "genai": ctx.genai.status() if getattr(ctx, "genai", None) else None,
            "summary": ctx.summaries.status() if getattr(ctx, "summaries", None) else None,
        }

    @app.post("/api/genai/test")
    async def genai_test(request: Request):
        """Einstellungen ausprobieren: aktuelles Bild einer Kamera beschreiben lassen."""
        from .config import SECRET, GenAiCfg
        raw = await request.json()
        cam = raw.pop("camera", None) or next(iter(ctx.workers), None)
        example = [n for n in (raw.pop("example_names", None) or []) if isinstance(n, str) and n.strip()][:3]
        if raw.get("api_key") == SECRET:
            raw["api_key"] = ctx.cfg.genai.api_key
        c = GenAiCfg.model_validate({**ctx.cfg.genai.model_dump(), **raw})
        c.timeout = max(c.timeout, 240)      # Test: Modell wird evtl. gerade erst geladen
        wk = ctx.workers.get(cam) if cam else None
        jpeg = wk.latest_jpeg(annotate=False, max_w=1280, quality=85) if wk else None
        if not jpeg:
            raise HTTPException(400, "Kein Kamerabild verfügbar")
        # Platzhalter: zum Ausprobieren mit Beispiel-Namen füllen, damit man die Wirkung sieht
        from .genai import render_prompt
        cam_name = ctx.cfg.cameras[cam].name if cam in ctx.cfg.cameras else cam
        prompt = render_prompt(c.prompt, {"names": example, "camera": cam_name, "ts": time.time()})
        t0 = time.time()
        try:
            text = await asyncio.to_thread(ctx.genai.describe_image, jpeg, prompt, c)
        except httpx.TimeoutException:
            raise HTTPException(504, "Keine Antwort nach 4 Minuten – das Modell ist vermutlich zu groß für den freien "
                                     "Grafikspeicher und läuft auf dem Prozessor. Kleineres Modell wählen (z. B. qwen2.5vl:3b).")
        except httpx.ConnectError:
            raise HTTPException(502, "Server nicht erreichbar – Adresse prüfen (vom CamSpire-Container aus, z. B. http://IP:11434)")
        except Exception as e:
            raise HTTPException(502, f"{type(e).__name__}: {e}")
        from .genai import finalize
        text = finalize(text, {"names": example, "camera": cam_name}, c)
        if not text:
            raise HTTPException(502, "Das Modell hat eine leere Antwort geliefert. Unterstützt es Bilder (vision)? "
                                     "Ggf. Ollama aktualisieren oder ein anderes Modell wählen.")
        gpu = None
        try:
            gpu = await asyncio.to_thread(ctx.genai.gpu_status, c.url, c.model)
        except Exception:
            pass
        return {"text": text, "ms": int((time.time() - t0) * 1000), "camera": cam, "prompt": prompt, "gpu": gpu}

    @app.get("/api/genai/gpu")
    async def genai_gpu(url: str = "", model: str = "", load: bool = False):
        """Liegt das Modell im Grafikspeicher? Dazu der Speicher der Grafikkarte."""
        try:
            st = await asyncio.to_thread(ctx.genai.gpu_status, url or None, model or None, load)
        except httpx.ConnectError:
            raise HTTPException(502, "Ollama nicht erreichbar – Adresse prüfen")
        except httpx.TimeoutException:
            raise HTTPException(504, "Laden dauert zu lange – das Modell ist vermutlich zu groß")
        except Exception as e:
            raise HTTPException(502, f"{type(e).__name__}: {e}")
        g = _gpu()
        if g:
            st["gpu"] = [{"name": x["name"], "used_mb": x["mem_used"], "total_mb": x["mem_total"]} for x in g]
        return st

    @app.get("/api/genai/models")
    async def genai_models(url: str = "", provider: str = "ollama"):
        """Verfügbare Modelle des Ollama-Servers (für die Auswahl)."""
        url = (url or ctx.cfg.genai.url).rstrip("/")
        try:
            async with httpx.AsyncClient(timeout=8) as http:
                if provider == "ollama":
                    r = await http.get(f"{url}/api/tags")
                    return {"models": [m["name"] for m in r.json().get("models", [])]}
                r = await http.get(f"{url if url.endswith('/v1') else url + '/v1'}/models")
                return {"models": [m["id"] for m in r.json().get("data", [])]}
        except Exception as e:
            raise HTTPException(502, f"Server nicht erreichbar: {e}")

    def _summary_ok(request: Request) -> None:
        u = request.state.user
        if not u.is_admin and u.cameras is not None:
            raise HTTPException(403, "Die Tageszusammenfassung zeigt alle Kameras – nur für Benutzer mit Zugriff auf alle")

    @app.get("/api/summaries")
    def summaries(request: Request):
        _summary_ok(request)
        return {"items": ctx.summaries.list(), **ctx.summaries.status(), "enabled": ctx.cfg.summary.enabled,
                "time": ctx.cfg.summary.time}

    @app.post("/api/summaries")
    async def summary_build(request: Request):
        _summary_ok(request)
        body = await request.json() if request.headers.get("content-length") not in (None, "0") else {}
        day = str(body.get("day") or time.strftime("%Y-%m-%d"))
        try:
            time.strptime(day, "%Y-%m-%d")
        except ValueError:
            raise HTTPException(400, "Ungültiges Datum")
        if not ctx.summaries.start(day):
            raise HTTPException(409, f"Es wird gerade eine Zusammenfassung erstellt ({ctx.summaries.busy})")
        return {"started": True, "day": day}

    @app.get("/api/summaries/{day}.mp4")
    def summary_video(day: str, request: Request):
        _summary_ok(request)
        p = ctx.summaries.path(day)
        if not p.exists():
            raise HTTPException(404)
        return FileResponse(p, media_type="video/mp4")

    @app.get("/api/summaries/{day}.jpg")
    def summary_poster(day: str, request: Request):
        _summary_ok(request)
        p = ctx.summaries.path(day).with_suffix(".jpg")
        if not p.exists():
            raise HTTPException(404)
        return FileResponse(p, media_type="image/jpeg")

    @app.get("/api/stats")
    def stats(request: Request):
        st = ctx.stats(gpu=_gpu())
        u = request.state.user
        if not u.is_admin:
            for k in ("cameras", "recording", "codecs"):
                st[k] = {c: v for c, v in (st.get(k) or {}).items() if u.cam_ok(c)}
            if not u.can("system"):
                st.pop("storage", None)
                st.pop("gpu", None)
        return st

    @app.post("/api/storage/cleanup")
    async def storage_cleanup():
        await asyncio.to_thread(ctx.retention.cleanup)
        return ctx.retention.usage

    # ------------------------------------------------------------------ Einstellungen
    from .config import COCO, GROUPS, SECRET, Config, dump_config, merge_secrets, public_config

    def _validation_msg(e: Exception) -> str:
        errs = getattr(e, "errors", None)
        if callable(errs):
            out = []
            for er in errs()[:6]:
                loc = ".".join(str(x) for x in er.get("loc", ()))
                out.append(f"{loc}: {er.get('msg')}")
            return "; ".join(out)
        return str(e)

    @app.get("/api/settings")
    def get_settings():
        from .runtime import available_providers
        return {
            "config": public_config(ctx.cfg),
            "meta": {
                "labels": [l for l in COCO if l in GROUPS], "groups": GROUPS,
                "providers": available_providers(),
                "variant": os.environ.get("CAMSPIRE_VARIANT") or "gpu",
                "first_run": not paths.config.exists() or not ctx.cfg.cameras,
                "config_path": str(paths.config),
                "models": {"yolo": (paths.models / "yolo.onnx").exists(),
                           "faces": (paths.models / "face_det.onnx").exists(),
                           "plates": (paths.models / "plate_det.onnx").exists(),
                           "search": (paths.models / "clip_vision.onnx").exists(),
                           "audio": (paths.models / "audio" / "audio.onnx").exists()},
                "sound_names": __import__("camspire.config", fromlist=["SOUND_NAMES"]).SOUND_NAMES,
                "go2rtc": ctx.go2rtc.available,
                "storage": ctx.storage.status(),
            },
        }

    @app.put("/api/settings")
    async def put_settings(request: Request):
        raw = await request.json()
        raw = merge_secrets(raw, ctx.cfg)
        try:
            new = Config.model_validate(raw)
        except Exception as e:
            raise HTTPException(422, _validation_msg(e))
        result = await asyncio.to_thread(ctx.apply_config, new)
        return {"ok": True, **result, "config": public_config(ctx.cfg)}

    @app.get("/api/settings/export")
    def export_settings():
        import yaml
        data = yaml.safe_dump(dump_config(ctx.cfg), sort_keys=False, allow_unicode=True)
        return Response(data, media_type="application/x-yaml",
                        headers={"Content-Disposition": 'attachment; filename="camspire-config.yml"'})

    @app.post("/api/settings/import")
    async def import_settings(file: UploadFile = File(...)):
        import yaml
        try:
            new = Config.model_validate(yaml.safe_load(await file.read()) or {})
        except Exception as e:
            raise HTTPException(422, _validation_msg(e))
        result = await asyncio.to_thread(ctx.apply_config, new)
        return {"ok": True, **result}

    # ------------------------------------------------------------------ Trainingsdaten
    @app.get("/api/training")
    def training_list(camera: str | None = None, state: str = "all"):
        tr = ctx.training
        return {"images": tr.list(camera, state), "stats": tr.stats(), "labels": tr.labels(), "label_info": tr.label_info()}

    @app.get("/api/training/labels")
    def training_labels():
        return ctx.training.label_info()

    @app.post("/api/training/labels")
    def training_label_add(body: LabelBody):
        try:
            return ctx.training.add_label(body.title)
        except ValueError as e:
            raise HTTPException(400, str(e))

    @app.put("/api/training/labels/{key}")
    def training_label_rename(key: str, body: LabelBody):
        try:
            return ctx.training.rename_label(key, body.title)
        except ValueError as e:
            raise HTTPException(400, str(e))

    @app.delete("/api/training/labels/{key}")
    def training_label_delete(key: str, move_to: str | None = None):
        try:
            return ctx.training.delete_label(key, move_to)
        except ValueError as e:
            raise HTTPException(400, str(e))

    @app.post("/api/training/from-event/{eid}")
    async def training_from_event(eid: str):
        try:
            return await asyncio.to_thread(ctx.training.add_from_event, eid)
        except ValueError as e:
            raise HTTPException(400, str(e))

    @app.post("/api/training/from-camera/{cid}")
    async def training_from_camera(cid: str):
        try:
            return await asyncio.to_thread(ctx.training.add_from_camera, cid)
        except ValueError as e:
            raise HTTPException(400, str(e))

    @app.get("/api/training/images/{tid}.jpg")
    def training_image(tid: str):
        p = ctx.training.file(tid)
        if not p:
            raise HTTPException(404)
        return FileResponse(p, media_type="image/jpeg")

    @app.get("/api/training/export")
    def training_export():
        data = ctx.training.export_yolo()
        return Response(data, media_type="application/zip",
                        headers={"Content-Disposition": f'attachment; filename="camspire-trainingsdaten-{time.strftime("%Y-%m-%d")}.zip"'})

    @app.put("/api/training/{tid}")
    def training_save(tid: str, body: TrainSave):
        r = ctx.training.save(tid, body.boxes, body.verified)
        if not r:
            raise HTTPException(404)
        return r

    @app.delete("/api/training/{tid}")
    def training_delete(tid: str):
        ctx.training.delete(tid)
        return {"ok": True}

    # ------------------------------------------------------------------ System-Werkzeuge (nur Admin)
    @app.get("/api/system/logs")
    def system_logs(after: int = 0, level: str = "", q: str = "", limit: int = 1000):
        from .system import BUFFER
        return {"lines": BUFFER.query(after, level, q, max(1, min(limit, 5000))), "seq": BUFFER.seq}

    @app.get("/api/system/logs/download")
    def system_logs_download():
        from .system import BUFFER
        import datetime as _dt
        txt = "\n".join(f"{_dt.datetime.fromtimestamp(r['ts']).strftime('%Y-%m-%d %H:%M:%S')} {r['level']:<7} {r['name']}: {r['msg']}"
                        for r in BUFFER.query(limit=5000))
        return Response(txt, media_type="text/plain; charset=utf-8",
                        headers={"Content-Disposition": f'attachment; filename="camspire-log-{int(time.time())}.txt"'})

    @app.post("/api/system/restart")
    def system_restart():
        from .system import restart_process
        restart_process()
        return {"ok": True, "message": "CamSpire startet neu …"}

    @app.post("/api/system/reload-cameras")
    async def system_reload_cameras():
        names = await asyncio.to_thread(ctx.reload_cameras)
        return {"ok": True, "cameras": names}

    @app.get("/api/system/backup")
    def system_backup(faces: bool = True):
        from .system import backup_zip
        data = backup_zip(ctx, faces)
        stamp = time.strftime("%Y-%m-%d")
        return Response(data, media_type="application/zip",
                        headers={"Content-Disposition": f'attachment; filename="camspire-sicherung-{stamp}.zip"'})

    @app.post("/api/system/restore")
    async def system_restore(file: UploadFile = File(...)):
        from .system import restore_zip, restart_process
        try:
            done = await asyncio.to_thread(restore_zip, ctx, await file.read())
        except Exception as e:
            raise HTTPException(422, f"Sicherung ungültig: {e}")
        restart_process(1.5)
        return {"ok": True, "restored": done}

    @app.post("/api/system/factory-reset")
    def system_factory_reset(body: ResetBody):
        if body.confirm.strip().upper() != "ZURÜCKSETZEN":
            raise HTTPException(400, "Bitte zur Bestätigung ZURÜCKSETZEN eintippen")
        from .system import factory_reset, restart_process
        factory_reset(ctx, body.keep_recordings)
        restart_process(1.5)
        return {"ok": True}

    @app.post("/api/settings/test-stream")
    def test_stream(body: StreamTest):
        import uuid as _uuid
        url = body.url.strip()
        if not url:
            raise HTTPException(400, "Keine Adresse angegeben")
        name = f"__camspire_test_{_uuid.uuid4().hex[:6]}"
        via = url
        used = False
        if ctx.go2rtc.available and ctx.go2rtc.proc and ctx.go2rtc.proc.poll() is None:
            used = ctx.go2rtc.put_stream(name, url)
            if used:
                via = f"rtsp://127.0.0.1:8554/{name}"
        rtsp = ["-rtsp_transport", "tcp", "-timeout", "10000000"] if via.startswith("rtsp") else []
        try:
            pr = subprocess.run(["ffprobe", "-v", "error", *rtsp, "-show_entries",
                                 "stream=codec_type,codec_name,width,height,avg_frame_rate", "-of", "json", via],
                                capture_output=True, text=True, timeout=25)
            if pr.returncode != 0:
                err = (pr.stderr or "").strip().splitlines()
                msg = err[-1] if err else "Stream nicht erreichbar"
                if "401" in msg or "Unauthorized" in msg:
                    msg = "Zugangsdaten falsch (401 Unauthorized)"
                elif "404" in msg or "Not Found" in msg:
                    msg = "Pfad nicht gefunden (404) – Stream-Adresse prüfen"
                elif "timed out" in msg.lower() or "Connection refused" in msg:
                    msg = "Kamera nicht erreichbar – IP/Port prüfen"
                return {"ok": False, "error": msg}
            streams = json.loads(pr.stdout or "{}").get("streams", [])
            v = next((x for x in streams if x.get("codec_type") == "video"), None)
            a = next((x for x in streams if x.get("codec_type") == "audio"), None)
            if not v:
                return {"ok": False, "error": "Kein Videostream gefunden"}
            fps = None
            try:
                n, d = (v.get("avg_frame_rate") or "0/1").split("/")
                fps = round(int(n) / int(d), 1) if int(d) else None
            except Exception:
                pass
            img = None
            sn = subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", *rtsp, "-i", via, "-frames:v", "1",
                                 "-vf", "scale=960:-2", "-f", "image2", "-c:v", "mjpeg", "-q:v", "5", "pipe:1"],
                                capture_output=True, timeout=25)
            if sn.returncode == 0 and sn.stdout:
                img = "data:image/jpeg;base64," + base64.b64encode(sn.stdout).decode()
            return {"ok": True, "codec": v.get("codec_name"), "width": v.get("width"), "height": v.get("height"),
                    "fps": fps, "audio": a.get("codec_name") if a else None, "image": img}
        except subprocess.TimeoutExpired:
            return {"ok": False, "error": "Zeitüberschreitung – Kamera antwortet nicht"}
        finally:
            if used:
                ctx.go2rtc.delete_stream(name)

    @app.post("/api/settings/test-mqtt")
    def test_mqtt(body: MqttTest):
        from .mqtt import test_connection
        pw = ctx.cfg.mqtt.password if body.password == SECRET else body.password
        ok, msg = test_connection(body.host, body.port, body.username, pw)
        return {"ok": ok, "message": msg}

    @app.post("/api/settings/test-storage")
    async def test_storage(request: Request):
        from .config import StorageCfg
        from .nas import Storage
        raw = await request.json()
        if raw.get("password") == SECRET:
            raw["password"] = ctx.cfg.storage.password
        try:
            sc = StorageCfg.model_validate(raw)
        except Exception as e:
            raise HTTPException(422, _validation_msg(e))
        return await asyncio.to_thread(Storage.test, sc)

    @app.get("/api/settings/onvif/scan")
    async def onvif_scan(net: str = ""):
        """Gründliche Kamerasuche: WS-Discovery (Multicast + Unicast) und Scan der ONVIF-/RTSP-Ports."""
        from . import discovery
        guessed = discovery.guess_networks(ctx.cfg)
        try:
            nets = discovery.parse_networks(net) if net.strip() else discovery.parse_networks(",".join(guessed))
        except ValueError as e:
            raise HTTPException(422, str(e))
        if not nets:
            return {"networks": [], "guessed": guessed, "need_network": True, "devices": [], "rtsp": []}
        r = await discovery.scan(nets, discovery.known_hosts(ctx.cfg), discovery.own_hosts(ctx.cfg))
        r["guessed"] = guessed
        return r

    @app.get("/api/settings/onvif")
    async def onvif(src: str | None = None):
        try:
            r = await http.get(f"http://{GO2RTC}/go2rtc/api/onvif", params={"src": src} if src else None, timeout=20)
        except httpx.HTTPError:
            raise HTTPException(502, "go2rtc nicht erreichbar")
        if r.status_code == 404:
            return {"sources": []}
        if r.status_code >= 400:
            raise HTTPException(400, r.text.strip() or "ONVIF-Abfrage fehlgeschlagen")
        return r.json()

    @app.get("/api/cameras/{cid}/frame.jpg")
    def raw_frame(cid: str, w: int = 1280):
        """Unbearbeitetes Bild (für den Zonen-Editor)."""
        wk = ctx.workers.get(cid)
        if not wk:
            raise HTTPException(404)
        data = wk.latest_jpeg(annotate=False, max_w=max(160, min(w, 1920)), quality=80)
        if data is None:
            raise HTTPException(503, "Noch kein Bild")
        return Response(data, media_type="image/jpeg", headers={"Cache-Control": "no-store"})

    # ------------------------------------------------------------------ WebSocket Push
    def _ws_visible(u, msg: dict) -> dict | None:
        cam = msg.get("camera") or (msg.get("event") or {}).get("camera") or (msg.get("clip") or {}).get("camera")
        if cam and not u.cam_ok(cam):
            return None
        if msg.get("type") == "event" and not u.can("events"):
            return None
        if msg.get("type") == "stats" and not u.is_admin:
            st = dict(msg["stats"])
            for k in ("cameras", "recording", "codecs"):
                st[k] = {c: v for c, v in (st.get(k) or {}).items() if u.cam_ok(c)}
            if not u.can("system"):
                st.pop("storage", None)
                st.pop("gpu", None)
            return {**msg, "stats": st}
        return msg

    @app.websocket("/api/ws")
    async def ws(sock: WebSocket):
        u = user_from(sock.headers, sock.cookies, sock.query_params)
        if u is None:
            await sock.close(code=4401)
            return
        await sock.accept()
        q: asyncio.Queue = asyncio.Queue()
        ctx.hub.clients.add(q)
        try:
            await sock.send_json({"type": "hello", "version": __version__})
            while True:
                msg = _ws_visible(u, await q.get())
                if msg is not None:
                    await sock.send_text(json.dumps(msg, default=str))
        except (WebSocketDisconnect, RuntimeError):
            pass
        finally:
            ctx.hub.clients.discard(q)

    # ------------------------------------------------------------------ go2rtc Proxy (ein Port für alles)
    @app.websocket("/go2rtc/{path:path}")
    async def go2rtc_ws(sock: WebSocket, path: str):
        u = user_from(sock.headers, sock.cookies, sock.query_params)
        cam = stream_cam(sock.query_params.get("src"))
        # Privatsphäre: ungeschwärzte Rohstreams sind für niemanden abrufbar (auch nicht für Admins)
        if "_raw" in (sock.query_params.get("src") or ""):
            await sock.close(code=4403)
            return
        if u is None or not (u.can("live") or u.can("history")) or not path.startswith("api/ws") \
                or (cam and not u.cam_ok(cam)) or (cam and cam not in ctx.cfg.cameras and not u.is_admin):
            await sock.close(code=4401)
            return
        import websockets
        await sock.accept()
        url = f"ws://{GO2RTC}/go2rtc/{path}" + (f"?{sock.url.query}" if sock.url.query else "")
        try:
            async with websockets.connect(url, max_size=None, ping_interval=None) as up:
                async def c2u():
                    while True:
                        m = await sock.receive()
                        if m["type"] == "websocket.disconnect":
                            return
                        if m.get("text") is not None:
                            await up.send(m["text"])
                        elif m.get("bytes") is not None:
                            await up.send(m["bytes"])

                async def u2c():
                    async for m in up:
                        if isinstance(m, str):
                            await sock.send_text(m)
                        else:
                            await sock.send_bytes(m)

                tasks = [asyncio.create_task(c2u()), asyncio.create_task(u2c())]
                _, pending = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
                for t in pending:
                    t.cancel()
        except Exception as e:
            log.debug("go2rtc ws: %s", e)
        finally:
            try:
                await sock.close()
            except Exception:
                pass

    @app.api_route("/go2rtc/{path:path}", methods=["GET", "POST", "PUT", "PATCH", "DELETE"])
    async def go2rtc_http(path: str, request: Request):
        url = f"http://{GO2RTC}/go2rtc/{path}"
        headers = {k: v for k, v in request.headers.items() if k.lower() not in HOP}
        try:
            req = http.build_request(request.method, url, params=request.query_params, headers=headers,
                                     content=await request.body())
            r = await http.send(req, stream=True)
        except httpx.HTTPError:
            return JSONResponse({"error": "go2rtc nicht erreichbar"}, status_code=502)
        out_headers = {k: v for k, v in r.headers.items() if k.lower() not in HOP}
        return StreamingResponse(r.aiter_raw(), status_code=r.status_code, headers=out_headers,
                                 background=BackgroundTask(r.aclose))

    # ------------------------------------------------------------------ Web-UI
    app.mount("/static", StaticFiles(directory=WEB), name="static")

    @app.get("/")
    def index():
        return FileResponse(WEB / "index.html", headers={"Cache-Control": "no-cache"})

    @app.get("/manifest.webmanifest")
    def manifest():
        icons = [{"src": "/static/icons/icon-192.png", "sizes": "192x192", "type": "image/png", "purpose": "any"},
                 {"src": "/static/icons/icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any"},
                 {"src": "/static/icons/maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable"},
                 {"src": "/static/icon.svg", "sizes": "any", "type": "image/svg+xml"}]
        return JSONResponse({"id": "/", "name": "CamSpire NVR", "short_name": "CamSpire", "start_url": "/",
                             "scope": "/", "display": "standalone", "orientation": "any", "lang": "de",
                             "description": "Videoüberwachung mit KI-Erkennung",
                             "background_color": "#0a0e1a", "theme_color": "#0a0e1a", "icons": icons,
                             "shortcuts": [{"name": "Live", "url": "/#/live"}, {"name": "Ereignisse", "url": "/#/events"},
                                           {"name": "Verlauf", "url": "/#/history"}]},
                            media_type="application/manifest+json")

    @app.get("/sw.js")
    def service_worker():
        return FileResponse(WEB / "sw.js", media_type="text/javascript",
                            headers={"Cache-Control": "no-cache", "Service-Worker-Allowed": "/"})

    from .api_auth import register as _register_auth
    _register_auth(app, ctx, paths, db)
    return app
