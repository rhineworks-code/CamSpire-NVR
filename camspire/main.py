"""Einstiegspunkt: alles verdrahten und starten."""
from __future__ import annotations

import logging
import os
import signal
import threading
import time

import uvicorn

from . import __version__
from .api import Hub, create_app
from .camera import CameraWorker
from .config import Paths, load_config
from .db import Database
from .events import EventManager
from .go2rtc import Go2rtc
from .recorder import CameraRecorder, RecordingJanitor
from .runtime import available_providers
from .storage import Retention

log = logging.getLogger("camspire")


def dump_cams(cfg) -> str:
    import json
    return json.dumps({k: v.model_dump(mode="json") for k, v in cfg.cameras.items()}, sort_keys=True)


class Context:
    def __init__(self) -> None:
        self.started = time.time()
        self.paths = Paths()
        self.paths.ensure()
        from .system import apply_pending_reset, apply_pending_restore
        apply_pending_reset(self.paths.media)      # Werkseinstellungen / Sicherung vor dem Öffnen der DB übernehmen
        apply_pending_restore(self.paths.media)
        self.paths.ensure()
        self.version = __version__
        self.cfg = load_config(self.paths.config)
        self.db = Database(self.paths.db)
        from .auth import Auth
        self.auth = Auth(self.db)
        from .training import Training
        self.training = Training(self)
        self._migrate_basic_auth()
        self.push = None
        self.hub = Hub()
        self.go2rtc = Go2rtc(self.cfg)
        from .nas import Storage
        self.storage = Storage(self.paths, self.cfg.storage)
        self.codecs: dict[str, dict] = {}
        self.detector = None
        self.faces = None
        self.mqtt = None
        self.recorders: dict[str, CameraRecorder] = {}
        self.workers: dict[str, CameraWorker] = {}
        self.events: EventManager | None = None
        self.retention: Retention | None = None
        self.plates = None
        self.search = None
        self.alarm = None
        self.archive = None
        self.packages = None
        self.ptz: dict = {}
        self._last_ring: dict[str, float] = {}
        self._apply_lock = threading.RLock()

    # ------------------------------------------------------------------ Aufbau
    def build(self) -> None:
        cfg, paths = self.cfg, self.paths
        log.info("CamSpire NVR %s – %d Kamera(s) – Provider: %s", __version__, len(cfg.cameras),
                 ", ".join(available_providers()))
        self.go2rtc.start()

        self.detector = self._load_detector(cfg)

        self._load_faces(cfg)
        self._start_mqtt(cfg)

        self.events = EventManager(cfg, paths, self.db, self.hub, self.mqtt, self.faces, self.recorders)
        from .alarm import Alarm
        self.alarm = Alarm(self)
        self._wire_mqtt()
        self._load_plates(cfg)
        self._load_search(cfg)
        from .archive import Archive
        self.archive = Archive(self)
        self.events.archive = self.archive
        self._load_packages(cfg)
        try:
            from .push import Push
            self.push = Push(self.db, self.paths.config.parent, self.auth, self)
            self.events.push = self.push
        except Exception:
            log.exception("Push-Benachrichtigungen nicht verfügbar")
        from .updater import Updater
        self.updater = Updater(self)
        from .tamper import TamperMonitor
        self.tamper = TamperMonitor(self)
        from .activity import ActivityLog
        self.activity = ActivityLog(self.db)
        try:
            from .preview import PreviewStore
            self.previews = PreviewStore(self)
        except Exception:
            log.exception("Vorschau-Bilder nicht verfügbar")
            self.previews = None
        from .genai import GenAi
        self.genai = GenAi(self)
        self.events.genai = self.genai
        from .summary import Summaries
        self.summaries = Summaries(self)
        self.sounds = None
        # offene Ereignisse vom letzten Lauf abschließen
        self.db.execute("UPDATE events SET end_ts=start_ts+1 WHERE end_ts IS NULL")

        for cid, cam in cfg.cameras.items():
            self._make_camera(cid, cam, start=False)
        if not cfg.cameras:
            log.warning("Noch keine Kamera eingerichtet – http://<server>:5080/#/settings")

        self.storage.start()
        self.retention = Retention(cfg, paths, self.db, self.faces, self.storage)
        self.retention.archive = self.archive
        self.retention.measure()

    def start(self) -> None:
        time.sleep(1.5)   # go2rtc hochfahren lassen
        for r in self.recorders.values():
            r.start()
        RecordingJanitor(self.recorders).start()
        for cid, w in self.workers.items():
            w.start()
            threading.Thread(target=self._probe_codecs, args=(cid, self.cfg.cameras[cid]), daemon=True).start()
        self.retention.start()
        threading.Thread(target=self._stats_loop, name="stats", daemon=True).start()
        from .memguard import MemGuard
        self.memguard = MemGuard(self)
        threading.Thread(target=self._start_sounds, name="sounds-init", daemon=True).start()

    def _start_sounds(self) -> None:
        """Geräusch-Modell erst laden, wenn eine Kamera Geräusche erkennen soll (spart Grafikspeicher)."""
        if not any(c.sounds for c in self.cfg.cameras.values()):
            return
        try:
            if self.sounds is None:
                from .sounds import SoundEngine
                self.sounds = SoundEngine(self, self.paths.models)
            self.sounds.apply()
        except Exception:
            log.exception("Geräusch-Erkennung")

    def stop(self) -> None:
        log.info("Beende …")
        for w in self.workers.values():
            w.stop()
        if self.events:
            self.events.end_all()
        for r in self.recorders.values():
            r.stop()
        if self.mqtt:
            self.mqtt.stop()
        self.go2rtc.stop()


    def _migrate_basic_auth(self) -> None:
        """Alter Login (Benutzer/Passwort in der config.yml) wird zum ersten Admin."""
        a = self.cfg.auth
        if a.username and a.password and not self.auth.has_users():
            try:
                self.auth.create_user(a.username, a.password if len(a.password) >= 8 else a.password + "!" * (8 - len(a.password)),
                                      role="admin")
                log.warning("Bisheriger Login „%s“ wurde als Admin übernommen", a.username)
            except ValueError as e:
                log.error("Login-Übernahme fehlgeschlagen: %s", e)

    # ------------------------------------------------------------------ Bausteine
    def _load_detector(self, cfg):
        model = cfg.detector.model or str(self.paths.models / "yolo.onnx")
        if not os.path.exists(model):
            log.error("Kein YOLO-Modell unter %s – Objekterkennung deaktiviert", model)
            return None
        from .detector import Detector
        d = Detector(model, cfg.detector.device, cfg.detector.gpu_id, cfg.detector.nms_iou,
                     cache_dir=str(self.paths.config.parent / "trt-cache"))
        log.info("Objekterkennung: %s auf %s (%.1f ms Warm-up)", os.path.basename(model), d.provider, d.infer_ms)
        return d

    def _load_faces(self, cfg) -> None:
        m = self.paths.models
        if not (cfg.faces.enabled and (m / "face_det.onnx").exists() and (m / "face_rec.onnx").exists()):
            self.faces = None
            return
        from .faces import FaceEngine
        try:
            self.faces = FaceEngine(cfg.faces, self.paths, self.db, cfg.detector.device, cfg.detector.gpu_id)
            log.info("Gesichtserkennung aktiv (%d Personen bekannt)", len(self.faces.names))
        except Exception:
            log.exception("Gesichtserkennung konnte nicht geladen werden")
            self.faces = None

    def _start_mqtt(self, cfg) -> None:
        self.mqtt = None
        if cfg.mqtt.enabled and cfg.mqtt.host:
            from .mqtt import Mqtt
            self.mqtt = Mqtt(cfg, self.set_detect)
            self._wire_mqtt()
            self.mqtt.start()

    def _wire_mqtt(self) -> None:
        if self.mqtt and self.alarm:
            self.mqtt.on_arm = lambda on: threading.Thread(target=self.alarm.set, args=(on,), daemon=True).start()
            self.mqtt.armed_now = self.alarm.armed
        if self.mqtt:
            self.mqtt.on_ring = lambda cid: threading.Thread(target=self.ring, args=(cid, "mqtt"), daemon=True).start()

    # ------------------------------------------------------------------ Türklingel
    def ring(self, cid: str, source: str = "api") -> dict:
        cam = self.cfg.cameras.get(cid)
        if not cam:
            raise KeyError(cid)
        now = time.time()
        if now - self._last_ring.get(cid, 0) < 10:
            return {"ok": True, "ignored": "kurz zuvor schon geklingelt"}
        self._last_ring[cid] = now
        w = self.workers.get(cid)
        frame = w.latest_frame() if w else None
        log.info("[%s] Es klingelt (%s)", cid, source)
        self.hub.publish({"type": "ring", "camera": cid, "ts": now})
        ev = self.events.special(cid, "doorbell", "doorbell", frame, now, duration=20)
        if self.mqtt:
            self.mqtt.ring(cid, ev)
        return {"ok": True, "event_id": ev["id"]}

    # ------------------------------------------------------------------ Pakete
    def _load_packages(self, cfg) -> None:
        wants = any(z.packages for c in cfg.cameras.values() for z in c.zones.values())
        if wants and self.packages is None:
            if self.search is None:
                log.warning("Paket-Erkennung braucht die Freitextsuche (KI-Bildbeschreibung) – bitte einschalten")
            from .packages import PackageWatcher
            self.packages = PackageWatcher(self)
        for cid, w in self.workers.items():
            cam = cfg.cameras.get(cid)
            w.packages = self.packages if (cam and any(z.packages for z in cam.zones.values())) else None

    def _load_plates(self, cfg) -> None:
        m = self.paths.models
        if not any(c.plates for c in cfg.cameras.values()):
            self.plates = None
        elif self.plates is None:
            if (m / "plate_det.onnx").exists() and (m / "plate_ocr.onnx").exists():
                try:
                    from .plates import PlateReader
                    self.plates = PlateReader(m, cfg.detector.device, cfg.detector.gpu_id, cfg.plates)
                    log.info("Kennzeichenerkennung aktiv (%s)", self.plates.provider)
                except Exception:
                    log.exception("Kennzeichenerkennung konnte nicht geladen werden")
            else:
                log.warning("Kennzeichen-Modelle fehlen in %s – Kennzeichenerkennung aus", m)
        if self.plates:
            self.plates.cfg = cfg.plates
        for w in self.workers.values():
            w.plates = self.plates

    def _load_search(self, cfg) -> None:
        from . import search as _search
        if not cfg.search.enabled:
            self.search = None
        elif self.search is None:
            if _search.available(self.paths.models):
                try:
                    self.search = _search.Search(self.paths.models, self.paths.media, self.db,
                                                 cfg.detector.device, cfg.detector.gpu_id)
                    log.info("Freitextsuche aktiv (%s)", self.search.provider)
                except Exception:
                    log.exception("Freitextsuche konnte nicht geladen werden")
            else:
                log.warning("Such-Modelle fehlen in %s – Freitextsuche aus", self.paths.models)
        if self.events:
            self.events.search = self.search

    def _make_camera(self, cid, cam, start: bool = True) -> None:
        cfg = self.cfg
        if cam.record_mode_effective(cfg.record) != "off":
            rec = CameraRecorder(cfg, cam, self.paths, self.db, self.storage)
            self.recorders[cid] = rec
            if start:
                rec.start()
        w = CameraWorker(cfg, cam, self.detector, self.events, self.faces, cfg.detector.gpu_id)
        w.plates = self.plates
        w.packages = self.packages if any(z.packages for z in cam.zones.values()) else None
        old = self.ptz.pop(cid, None)
        if old:
            old.stop_all()
        if cam.ptz.enabled:
            from .ptz import PtzController
            self.ptz[cid] = PtzController(cam)
        w.ptz = self.ptz.get(cid)
        w.activity = getattr(self, "activity", None)
        w.previews = getattr(self, "previews", None)
        if getattr(self, "tamper", None):
            self.tamper.watches.pop(cid, None)       # Kamera neu eingerichtet -> Szene neu lernen
            w.tamper = self.tamper.watch(cid)
        self.workers[cid] = w
        if start:
            w.start()
            threading.Thread(target=self._probe_codecs, args=(cid, cam), daemon=True).start()

    def _probe_codecs(self, cid, cam) -> None:
        """Codec und Keyframe-Abstand von Haupt- und Substream ermitteln (fürs Live-Bild und als Hinweis)."""
        import json as _json
        import subprocess
        time.sleep(3)
        out = {}
        for key, stream in (("main", cid), ("sub", f"{cid}_sub" if cam.sub else None)):
            if not stream:
                continue
            for _ in range(3):
                try:
                    r = subprocess.run(["ffprobe", "-v", "error", "-rtsp_transport", "tcp", "-timeout", "8000000",
                                        "-select_streams", "v:0", "-read_intervals", "%+12",
                                        "-show_entries", "stream=codec_name,width,height,avg_frame_rate:packet=pts_time,flags",
                                        "-of", "json", f"rtsp://127.0.0.1:8554/{stream}"],
                                       capture_output=True, text=True, timeout=30)
                    d = _json.loads(r.stdout or "{}")
                    st = (d.get("streams") or [{}])[0]
                    if st.get("codec_name"):
                        keys = [float(p["pts_time"]) for p in d.get("packets", []) if "K" in p.get("flags", "") and p.get("pts_time")]
                        gop = round((keys[-1] - keys[0]) / (len(keys) - 1), 1) if len(keys) >= 2 else None
                        out[key] = {"codec": st["codec_name"], "width": st.get("width"), "height": st.get("height"), "gop": gop}
                        break
                except Exception:
                    pass
                time.sleep(5)
        if self.workers.get(cid) is not None:
            self.codecs[cid] = out
            self.hub.publish({"type": "codecs", "camera": cid, "codecs": out})
            slow = [f"{k} {v['gop']} s" for k, v in out.items() if v.get("gop") and v["gop"] > 2.5]
            if slow:
                log.info("[%s] Keyframe-Abstand groß (%s) – an der Kamera I-Frame-Intervall = Bildrate einstellen "
                         "für schnelleren Bildaufbau", cid, ", ".join(slow))

    def _drop_camera(self, cid) -> None:
        p = self.ptz.pop(cid, None)
        if p:
            p.stop_all()
        w = self.workers.pop(cid, None)
        if w:
            w.stop()
        if self.events:
            self.events.end_camera(cid)
        r = self.recorders.pop(cid, None)
        if r:
            r.stop()

    # ------------------------------------------------------------------ Einstellungen live übernehmen
    def apply_config(self, new) -> dict:
        """Übernimmt eine neue Konfiguration ohne Container-Neustart. Nur Betroffenes wird neu gestartet."""
        import json
        from .config import save_config
        from .go2rtc import build_config
        with self._apply_lock:
            old = self.cfg
            dump = lambda m: json.dumps(m.model_dump(mode="json"), sort_keys=True)  # noqa: E731
            changed: list[str] = []
            save_config(self.paths.config, new)
            self.cfg = new

            # go2rtc
            g_old, g_new = build_config(old), build_config(new)
            if {k: v for k, v in g_old.items() if k != "streams"} != {k: v for k, v in g_new.items() if k != "streams"}:
                self.go2rtc.restart(new)
                changed.append("go2rtc")
            elif g_old["streams"] != g_new["streams"]:
                exec_changed = any(src and src[0].startswith("exec:")
                                   for name in set(g_old["streams"]) | set(g_new["streams"])
                                   for src in (g_old["streams"].get(name), g_new["streams"].get(name))
                                   if g_old["streams"].get(name) != g_new["streams"].get(name))
                if exec_changed:
                    # Privatsphäre-Streams (exec:) lassen sich nicht über die go2rtc-API anlegen -> kurz neu starten
                    self.go2rtc.restart(new)
                    changed.append("go2rtc (Privatsphäre-Masken)")
                else:
                    self.go2rtc.write(new)
                    self.go2rtc.update_streams(g_old["streams"], g_new["streams"])
                    changed.append("Streams")

            # Objekterkennung
            if dump(old.detector) != dump(new.detector):
                det = self._load_detector(new)
                self.detector = det
                changed.append("Objekterkennung")

            # Gesichter
            if old.faces.enabled != new.faces.enabled or old.detector.device != new.detector.device:
                self._load_faces(new)
                changed.append("Gesichtserkennung")
            elif self.faces:
                self.faces.cfg = new.faces
            # MQTT
            removed = set(old.cameras) - set(new.cameras)
            if self.mqtt and removed:
                for cid in removed:
                    self.mqtt.remove_camera(cid, old.cameras[cid])
            if dump(old.mqtt) != dump(new.mqtt):
                if self.mqtt:
                    self.mqtt.stop()
                self._start_mqtt(new)
                changed.append("MQTT")
            elif self.mqtt:
                self.mqtt.cfg = new
                if dump_cams(old) != dump_cams(new) or old.faces.enabled != new.faces.enabled:
                    self.mqtt._discovery()

            # Ereignis-Verwaltung & Aufräumen
            self.events.cfg = new
            self.events.mqtt = self.mqtt
            self.events.faces = self.faces
            if self.retention:
                self.retention.cfg = new
            if dump(old.storage) != dump(new.storage):
                self.storage.apply(new.storage)
                changed.append("Speicherort")
                self.retention.faces = self.faces

            # Kameras: nur geänderte neu starten
            global_changed = (dump(old.objects) != dump(new.objects) or dump(old.record) != dump(new.record)
                              or old.detector.min_score != new.detector.min_score)
            for cid in removed:
                self._drop_camera(cid)
                changed.append(f"Kamera {cid} entfernt")
            for cid, cam in new.cameras.items():
                o = old.cameras.get(cid)
                if o is None or global_changed or dump(o) != dump(cam):
                    self._drop_camera(cid)
                    self._make_camera(cid, cam)
                    changed.append(f"Kamera {cam.name}")
                else:
                    w = self.workers.get(cid)
                    if w:
                        w.cfg, w.cam = new, cam
                        w.detector, w.faces = self.detector, self.faces
                    r = self.recorders.get(cid)
                    if r:
                        r.cfg, r.cam, r.rc = new, cam, new.record
            # Schwellwerte für Gesichter / Detektor in laufenden Workern aktualisieren
            for w in self.workers.values():
                w.detector, w.faces = self.detector, self.faces
            self._load_plates(new)
            self._load_search(new)
            self._load_packages(new)
            if self.sounds:
                for cid, cam in new.cameras.items():      # geänderte Kamera -> Ton neu verbinden
                    o = old.cameras.get(cid)
                    if cid in self.sounds.listeners and (o is None or dump(o) != dump(cam)):
                        self.sounds.listeners.pop(cid).stop()
                self.sounds.apply()
            if any(c.sounds for c in new.cameras.values()) and self.sounds is None:
                threading.Thread(target=self._start_sounds, daemon=True).start()
            if self.alarm:
                self.alarm._changed()
            log.info("Einstellungen übernommen: %s", ", ".join(changed) or "keine laufenden Dienste betroffen")
            self.hub.publish({"type": "config", "changed": changed})
            return {"changed": changed}

    def reload_cameras(self) -> list[str]:
        """Alle Kameras und go2rtc neu verbinden (z. B. nach Kamera-Neustart oder hängendem Bild)."""
        with self._apply_lock:
            self.go2rtc.restart(self.cfg)
            names = []
            for cid, cam in self.cfg.cameras.items():
                self._drop_camera(cid)
                self._make_camera(cid, cam)
                names.append(cam.name)
            log.info("Kameras neu geladen: %s", ", ".join(names))
            self.hub.publish({"type": "config", "changed": ["Kameras neu geladen"]})
            return names

    # ------------------------------------------------------------------ Laufzeit
    def set_detect(self, cid: str, on: bool) -> None:
        w = self.workers.get(cid)
        if w:
            w.enabled = on
            log.info("[%s] Erkennung %s", cid, "an" if on else "aus")
            if self.mqtt:
                self.mqtt.detect_state(cid, on)
            self.hub.publish({"type": "detect", "camera": cid, "enabled": on})

    def stats(self, gpu=None) -> dict:
        d = self.detector
        return {
            "version": __version__, "uptime": int(time.time() - self.started),
            "detector": {"provider": d.provider if d else None, "infer_ms": round(d.infer_ms, 2) if d else None,
                         "input": d.size if d else None, "calls": d.calls if d else 0},
            "faces": {"enabled": bool(self.faces), "provider": self.faces.provider if self.faces else None,
                      "known": len(self.faces.names) if self.faces else 0,
                      "processed": self.faces.processed if self.faces else 0,
                      "dropped": self.faces.dropped if self.faces else 0},
            "cameras": {cid: w.stats() for cid, w in self.workers.items()},
            "recording": {cid: {"last_segment": r.last_segment_ts, "restarts": r.restarts, "mode": r.mode,
                                "recording": r.mode == "continuous" or r.window is not None}
                          for cid, r in self.recorders.items()},
            "codecs": self.codecs,
            "storage": self.retention.usage if self.retention else {},
            "mqtt": {"enabled": self.cfg.mqtt.enabled, "connected": bool(self.mqtt and self.mqtt.connected)},
            "go2rtc": bool(self.go2rtc.proc and self.go2rtc.proc.poll() is None),
            "active_events": len(self.events.active) if self.events else 0,
            "plates": {"enabled": bool(self.plates), "provider": self.plates.provider if self.plates else None,
                       "reads": self.plates.reads if self.plates else 0},
            "search": self.search.stats() if self.search else {"provider": None, "indexed": 0},
            "alarm": self.alarm.state() if self.alarm else None,
            "gpu": gpu,
            "memory": self.memguard.status() if getattr(self, "memguard", None) else None,
        }

    def _stats_loop(self) -> None:
        while True:
            time.sleep(5)
            s = self.stats()
            self.hub.publish({"type": "stats", "stats": s})
            if self.mqtt and int(time.time()) % 60 < 5:
                self.mqtt.stats({k: s[k] for k in ("uptime", "detector", "cameras", "active_events")})


def main() -> None:
    logging.basicConfig(level=os.environ.get("LOG_LEVEL", "INFO"),
                        format="%(asctime)s %(levelname)-7s %(name)s: %(message)s", datefmt="%H:%M:%S")
    from .system import install_log_buffer
    install_log_buffer()
    ctx = Context()
    ctx.build()
    ctx.start()
    app = create_app(ctx)
    server = uvicorn.Server(uvicorn.Config(app, host="0.0.0.0", port=int(os.environ.get("CAMSPIRE_PORT") or os.environ.get("ARGUS_PORT") or 5080),
                                           log_level="warning", proxy_headers=True, forwarded_allow_ips="*"))

    def _sig(*_):
        server.should_exit = True
    signal.signal(signal.SIGTERM, _sig)
    signal.signal(signal.SIGINT, _sig)
    try:
        server.run()
    finally:
        ctx.stop()


if __name__ == "__main__":
    main()
