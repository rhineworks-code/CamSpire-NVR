"""Konfiguration (YAML -> pydantic)."""
from __future__ import annotations

import os
import re
from pathlib import Path
from typing import Any, Literal

import yaml
from pydantic import BaseModel, Field, field_validator

# COCO-Klassen -> Gruppe
GROUPS: dict[str, str] = {
    "person": "person",
    "bicycle": "vehicle", "car": "vehicle", "motorcycle": "vehicle", "bus": "vehicle",
    "truck": "vehicle", "boat": "vehicle", "train": "vehicle", "airplane": "vehicle",
    "bird": "animal", "cat": "animal", "dog": "animal", "horse": "animal", "sheep": "animal",
    "cow": "animal", "elephant": "animal", "bear": "animal", "zebra": "animal", "giraffe": "animal",
}
GROUP_NAMES = ["person", "vehicle", "animal"]

COCO = [
    "person", "bicycle", "car", "motorcycle", "airplane", "bus", "train", "truck", "boat",
    "traffic light", "fire hydrant", "stop sign", "parking meter", "bench", "bird", "cat", "dog",
    "horse", "sheep", "cow", "elephant", "bear", "zebra", "giraffe", "backpack", "umbrella",
    "handbag", "tie", "suitcase", "frisbee", "skis", "snowboard", "sports ball", "kite",
    "baseball bat", "baseball glove", "skateboard", "surfboard", "tennis racket", "bottle",
    "wine glass", "cup", "fork", "knife", "spoon", "bowl", "banana", "apple", "sandwich", "orange",
    "broccoli", "carrot", "hot dog", "pizza", "donut", "cake", "chair", "couch", "potted plant",
    "bed", "dining table", "toilet", "tv", "laptop", "mouse", "remote", "keyboard", "cell phone",
    "microwave", "oven", "toaster", "sink", "refrigerator", "book", "clock", "vase", "scissors",
    "teddy bear", "hair drier", "toothbrush",
]

Point = tuple[float, float]


class AuthCfg(BaseModel):
    username: str = ""
    password: str = ""


class MqttCfg(BaseModel):
    enabled: bool = False
    host: str = "localhost"
    port: int = 1883
    username: str = ""
    password: str = ""
    topic_prefix: str = "camspire"
    discovery_prefix: str = "homeassistant"


class DetectorCfg(BaseModel):
    device: Literal["auto", "cuda", "tensorrt", "cpu"] = "auto"
    gpu_id: int = 0
    model: str = ""
    min_score: float = 0.45
    nms_iou: float = 0.45


class ObjectFilter(BaseModel):
    min_score: float = 0.5
    min_area: int = 0          # Pixel im Erkennungsbild
    max_area: int = 10**9


class ObjectsCfg(BaseModel):
    track: list[str] = Field(default_factory=lambda: ["person", "car", "truck", "bus", "motorcycle",
                                                      "bicycle", "dog", "cat", "bird"])
    filters: dict[str, ObjectFilter] = Field(default_factory=dict)
    min_hits: int = 3             # so viele Treffer, bevor ein Ereignis entsteht
    require_movement: bool = True # Ereignis erst, wenn sich das Objekt bewegt hat (Türknauf, Statue, Poster …)
    stationary_seconds: int = 30  # unbewegt länger als das -> Ereignis endet (geparktes Auto)

    def filter_for(self, label: str) -> ObjectFilter:
        return self.filters.get(label, ObjectFilter())


class FacesCfg(BaseModel):
    enabled: bool = True
    recognition_threshold: float = 0.42
    auto_learn: bool = True
    auto_learn_threshold: float = 0.55
    max_samples_per_person: int = 40
    unknown_cluster_threshold: float = 0.45
    min_face_size: int = 32
    min_quality: float = 0.25


class RetentionCfg(BaseModel):
    events_days: int = 14
    continuous_days: int = 3
    max_storage_gb: float = 100


class RecordCfg(BaseModel):
    mode: Literal["events", "continuous", "off"] = "events"
    source: Literal["main", "sub"] = "main"
    audio: bool = False
    pre_roll: int = 5
    post_roll: int = 8
    max_clip_length: int = 300
    retention: RetentionCfg = Field(default_factory=RetentionCfg)


class StorageCfg(BaseModel):
    """Wohin Aufnahmen geschrieben werden. Datenbank, Snapshots und Gesichter bleiben lokal."""
    type: Literal["local", "smb", "nfs", "path"] = "local"
    server: str = ""            # IP/Name des NAS
    share: str = ""             # SMB: Freigabe (z. B. "surveillance" oder "video/camspire"), NFS: Export-Pfad
    username: str = ""
    password: str = ""
    domain: str = ""
    smb_version: str = "3.0"
    options: str = ""           # zusätzliche Mount-Optionen
    path: str = ""              # type=path: im Container eingebundener Ordner (z. B. /nas)
    subfolder: str = "camspire"    # Unterordner auf dem Ziel


class SnapshotCfg(BaseModel):
    quality: int = 75
    max_width: int = 1280


class WebRtcCfg(BaseModel):
    candidates: list[str] = Field(default_factory=list)


class ZoneCfg(BaseModel):
    points: list[Point]
    objects: list[str] = Field(default_factory=list)   # leer = alle
    loiter_seconds: int = 0       # > 0: Meldung, wenn ein Objekt so lange in der Zone bleibt (Herumlungern)
    packages: bool = False        # Paket-Zone: abgelegte / weggenommene Pakete melden


class PtzCfg(BaseModel):
    """Schwenken/Neigen/Zoomen über ONVIF."""
    enabled: bool = False
    host: str = ""                # leer = Adresse aus der Stream-URL
    port: int = 80                # ONVIF-Port (oft 80, 8000, 8080 oder 2020)
    username: str = ""            # leer = Zugangsdaten aus der Stream-URL
    password: str = ""
    autotrack: bool = False       # erkannte Objekte automatisch verfolgen
    track_objects: list[str] = Field(default_factory=lambda: ["person"])
    home_preset: str = ""         # Preset, zu dem nach dem Verfolgen zurückgefahren wird
    return_after: int = 20        # Sekunden ohne Ziel bis zur Rückkehr
    speed: float = 0.5            # 0.1 … 1.0
    invert_pan: bool = False      # Kamera schwenkt bei „rechts“ nach links (viele günstige Kameras / kopfüber montiert)
    invert_tilt: bool = False     # Kamera neigt bei „hoch“ nach unten
    settle: float = 1.5           # s Startwert der Bildverzögerung (wird beim Verfolgen gelernt)
    track_motion: bool = False    # auch Bewegung ohne erkanntes Objekt verfolgen (nachts hilfreich, folgt aber auch Ästen)


class LineCfg(BaseModel):
    """Virtuelle Linie (Stolperdraht). Pfeil = A→B um 90° im Uhrzeigersinn gedreht (Bildschirmkoordinaten)."""
    points: list[Point]           # genau 2 Punkte A, B (normiert)
    direction: Literal["both", "forward", "backward"] = "both"
    objects: list[str] = Field(default_factory=list)   # leer = alle


class ScheduleCfg(BaseModel):
    days: list[int] = Field(default_factory=lambda: [0, 1, 2, 3, 4, 5, 6])   # 0 = Montag
    start: str = "22:00"
    end: str = "06:00"


class AlarmCfg(BaseModel):
    """Scharf/unscharf: Push-Meldungen (die das wollen) kommen nur, wenn scharf geschaltet ist."""
    mode: Literal["always", "manual", "schedule"] = "always"
    armed: bool = True            # Zustand im Modus „manual“
    schedule: list[ScheduleCfg] = Field(default_factory=lambda: [ScheduleCfg()])


class KnownPlate(BaseModel):
    plate: str
    name: str = ""


class PlatesCfg(BaseModel):
    min_score: float = 0.6        # Mindest-Sicherheit der Texterkennung
    known: list[KnownPlate] = Field(default_factory=list)


class ArchiveCfg(BaseModel):
    """Geschützte Ereignisse: werden nie automatisch gelöscht und optional zusätzlich kopiert."""
    type: Literal["none", "path", "nas", "webdav"] = "none"
    path: str = "/archive"        # type=path: Ordner im Container
    folder: str = "camspire-archiv"   # Unterordner (NAS / WebDAV)
    url: str = ""                 # WebDAV, z. B. https://cloud.example.de/remote.php/dav/files/alex/
    username: str = ""
    password: str = ""
    auto: list[str] = Field(default_factory=list)   # automatisch schützen: doorbell, package, line, loiter


class SearchCfg(BaseModel):
    enabled: bool = True          # Freitextsuche (KI-Bildbeschreibung je Ereignis)


class TamperCfg(BaseModel):
    """Sabotage-Erkennung: Kamera verdeckt, unscharf, verdreht, ausgefallen oder Aufnahme-Lücke."""
    enabled: bool = True
    seconds: int = 20             # so lange muss der Zustand anhalten
    offline_seconds: int = 90     # Kamera nicht erreichbar
    gap_seconds: int = 120        # Aufnahme schreibt keine Segmente mehr


SOUND_NAMES = {
    "glass": "Glasbruch", "smoke_alarm": "Rauchmelder", "dog": "Hundegebell", "scream": "Schrei",
    "siren": "Sirene", "baby": "Babyweinen", "gunshot": "Schuss/Knall", "car_alarm": "Autoalarm",
    "doorbell_sound": "Klingelton", "knock": "Klopfen",
}


class SoundsCfg(BaseModel):
    """Geräusch-Erkennung (PANNs/AudioSet, auf der Grafikkarte) – je Kamera unter „sounds“ einschalten."""
    min_score: float = 0.35       # Grund-Empfindlichkeit (je Geräusch intern angepasst)
    cooldown: int = 60            # gleiches Geräusch derselben Kamera frühestens nach … s erneut


class GenAiCfg(BaseModel):
    """KI-Beschreibung von Ereignissen mit einem lokalen Bild-Sprachmodell (Ollama oder OpenAI-kompatibel)."""
    enabled: bool = False
    provider: Literal["ollama", "openai"] = "ollama"
    url: str = "http://ollama:11434"
    model: str = "qwen2.5vl:7b"
    api_key: str = ""
    prompt: str = ("Beschreibe in einem kurzen deutschen Satz (höchstens 20 Wörter), was auf diesem Bild einer "
                   "Überwachungskamera passiert. Nenne Personen, Fahrzeuge, Tiere, Kleidung, Farben und was sie tun. "
                   "Beschreibe nur, was eindeutig zu sehen ist – Schatten, Spiegelungen oder dunkle Stellen sind "
                   "keine Personen. Keine Einleitung. {personen}")
    verify: bool = True           # KI prüft jede Erkennung am Bildausschnitt (Fehlalarm? falsches Tier/Person?)
    verify_push: bool = True      # Push erst nach der Prüfung senden (höchstens verify_wait Sekunden warten)
    verify_wait: int = 10
    groups: list[str] = Field(default_factory=lambda: ["person", "vehicle", "animal", "package", "doorbell"])
    push_update: bool = True      # Push-Meldung durch die Beschreibung ersetzen, sobald sie fertig ist
    prefix_camera: bool = True    # Kameranamen vor jede Beschreibung setzen („Kamera Hoftor: …“)
    prefix_names: bool = True     # erkannte Personen immer nennen – fehlt der Name im Satz, wird er vorangestellt
    timeout: int = 120            # s – das erste Laden des Modells kann dauern
    num_ctx: int = 4096           # Kontextlänge (Ollama): klein halten, sonst passt das Modell nicht mehr in den Grafikspeicher


class SummaryCfg(BaseModel):
    """Tageszusammenfassung: Höhepunkte aller Ereignisse eines Tages als kurzer Clip."""
    enabled: bool = True
    time: str = "23:30"           # automatisch erstellen um …
    seconds: float = 4.0          # Länge je Ereignis
    max_events: int = 60
    groups: list[str] = Field(default_factory=lambda: ["person", "vehicle", "animal", "package", "doorbell", "sound", "tamper"])
    keep_days: int = 30
    push: bool = True


class IgnoreCfg(BaseModel):
    """Als Fehlalarm markierte Stelle: dort wird dieses Objekt nicht mehr erkannt."""
    label: str
    box: list[float]              # normiert x1, y1, x2, y2
    created: float = 0


class MotionCfg(BaseModel):
    threshold: int = 25
    min_area: float = 0.002


class DetectCfg(BaseModel):
    stream: Literal["main", "sub"] = "sub"
    width: int | None = None
    height: int | None = None
    fps: int = 5
    enabled: bool = True


class CameraCfg(BaseModel):
    id: str = ""
    name: str = ""
    main: str
    sub: str | None = None
    detect: DetectCfg = Field(default_factory=DetectCfg)
    hwaccel: Literal["cuda", "none"] = "cuda"
    faces: bool = True
    face_level: int = Field(3, ge=1, le=5)   # Gesichtserkennung: 1 = sehr streng … 5 = sehr empfindlich
    record: bool = True
    record_mode: Literal["default", "events", "continuous", "off"] = "default"   # default = globale Einstellung
    events_days: int | None = None        # None = global
    continuous_days: int | None = None    # None = global
    live_transcode: Literal["auto", "on", "off"] = "auto"   # H.265 -> H.264 fürs Live-Bild im Browser
    objects: list[str] | None = None
    zones: dict[str, ZoneCfg] = Field(default_factory=dict)
    lines: dict[str, LineCfg] = Field(default_factory=dict)
    require_zone: bool = False      # True = Ereignisse nur innerhalb der Zonen (oder beim Überqueren einer Linie)
    plates: bool = False            # Kennzeichenerkennung bei Fahrzeugen
    doorbell: bool = False          # Türklingel: Klingeln per HTTP/MQTT/Home Assistant
    ptz: PtzCfg = Field(default_factory=PtzCfg)
    masks: list[list[Point]] = Field(default_factory=list)
    privacy: list[list[Point]] = Field(default_factory=list)   # Privatsphäre-Masken: in Live-Bild UND Aufnahme geschwärzt
    tamper: bool = True             # Sabotage-Erkennung für diese Kamera
    sounds: list[str] = Field(default_factory=list)            # Geräusch-Erkennung (leer = aus), siehe SOUND_NAMES
    ignore: list[IgnoreCfg] = Field(default_factory=list)
    motion: MotionCfg = Field(default_factory=MotionCfg)

    @property
    def detect_stream(self) -> str:
        return f"{self.id}_sub" if (self.detect.stream == "sub" and self.sub) else self.id

    def record_mode_effective(self, glob: "RecordCfg") -> str:
        if not self.record:
            return "off"
        return glob.mode if self.record_mode == "default" else self.record_mode

    def record_stream(self, source: str) -> str:
        return f"{self.id}_sub" if (source == "sub" and self.sub) else self.id


class MemoryCfg(BaseModel):
    limit_mb: int = Field(0, ge=0)       # eigene Grenze in MB (0 = nur Docker-Grenze bzw. Rechner)


class Config(BaseModel):
    auth: AuthCfg = Field(default_factory=AuthCfg)
    mqtt: MqttCfg = Field(default_factory=MqttCfg)
    detector: DetectorCfg = Field(default_factory=DetectorCfg)
    objects: ObjectsCfg = Field(default_factory=ObjectsCfg)
    faces: FacesCfg = Field(default_factory=FacesCfg)
    record: RecordCfg = Field(default_factory=RecordCfg)
    snapshots: SnapshotCfg = Field(default_factory=SnapshotCfg)
    storage: StorageCfg = Field(default_factory=StorageCfg)
    webrtc: WebRtcCfg = Field(default_factory=WebRtcCfg)
    alarm: AlarmCfg = Field(default_factory=AlarmCfg)
    plates: PlatesCfg = Field(default_factory=PlatesCfg)
    search: SearchCfg = Field(default_factory=SearchCfg)
    archive: ArchiveCfg = Field(default_factory=ArchiveCfg)
    tamper: TamperCfg = Field(default_factory=TamperCfg)
    sounds: SoundsCfg = Field(default_factory=SoundsCfg)
    genai: GenAiCfg = Field(default_factory=GenAiCfg)
    summary: SummaryCfg = Field(default_factory=SummaryCfg)
    memory: MemoryCfg = Field(default_factory=MemoryCfg)
    cameras: dict[str, CameraCfg] = Field(default_factory=dict)
    go2rtc: dict[str, Any] = Field(default_factory=dict)

    @field_validator("cameras")
    @classmethod
    def _ids(cls, v: dict[str, CameraCfg]) -> dict[str, CameraCfg]:
        for key, cam in v.items():
            if not re.fullmatch(r"[a-z0-9_]+", key):
                raise ValueError(f"Kamera-ID '{key}' darf nur a-z, 0-9 und _ enthalten")
            cam.id = key
            cam.name = cam.name or key.replace("_", " ").title()
        return v

    def camera_objects(self, cam: CameraCfg) -> list[str]:
        return cam.objects if cam.objects else self.objects.track


def _env(name: str, default: str) -> str:
    # ARGUS_* = alter Name (vor der Umbenennung in CamSpire), weiterhin akzeptiert
    return os.environ.get(f"CAMSPIRE_{name}") or os.environ.get(f"ARGUS_{name}") or default


class Paths:
    def __init__(self) -> None:
        self.config = Path(_env("CONFIG", "/config/config.yml"))
        self.media = Path(_env("MEDIA", "/media/camspire"))
        self.cache = Path(_env("CACHE", "/tmp/cache"))
        self.models = Path(_env("MODELS", "/models"))
        self.clips = self.media / "clips"
        self.recordings = self.media / "recordings"
        self.snapshots = self.media / "snapshots"
        self.faces = self.media / "faces"
        self.db = self.media / "camspire.db"

    def ensure(self) -> None:
        for p in (self.media, self.cache, self.clips, self.recordings, self.snapshots, self.faces):
            p.mkdir(parents=True, exist_ok=True)
        # Datenbank aus der Zeit vor der Umbenennung (argus.db) übernehmen
        old = self.media / "argus.db"
        if old.exists() and not self.db.exists():
            for suffix in ("", "-wal", "-shm"):
                src = Path(str(old) + suffix)
                if src.exists():
                    src.rename(Path(str(self.db) + suffix))


def load_config(path: Path) -> Config:
    """Fehlt die Datei, startet CamSpire leer – die Einrichtung erfolgt dann in der Weboberfläche."""
    if not path.exists():
        return Config()
    raw = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    cfg = Config.model_validate(raw)
    # Umbenennung Argus -> CamSpire: altes MQTT-Präfix übernehmen
    if cfg.mqtt.topic_prefix == "argus":
        cfg.mqtt.topic_prefix = "camspire"
        save_config(path, cfg)
    return cfg


class _Dumper(yaml.SafeDumper):
    """Blöcke für Abschnitte, aber kurze Listen (Objekte, Punkte) einzeilig."""


def _repr_list(dumper, data):
    flat = all(not isinstance(x, (dict, list)) for x in data) or \
        all(isinstance(x, list) and all(not isinstance(y, (dict, list)) for y in x) for x in data)
    return dumper.represent_sequence("tag:yaml.org,2002:seq", data, flow_style=flat)


_Dumper.add_representer(list, _repr_list)

SECRET = "********"
HEADER = ("# CamSpire NVR – Konfiguration\n"
          "# Wird von der Weboberfläche (Einstellungen) geschrieben. Bearbeiten per Hand ist möglich,\n"
          "# Kommentare gehen beim nächsten Speichern aus der Oberfläche allerdings verloren.\n"
          "# Vorheriger Stand: config.yml.bak\n\n")


def dump_config(cfg: Config) -> dict[str, Any]:
    d = cfg.model_dump(mode="json")
    for cam in d.get("cameras", {}).values():
        cam.pop("id", None)
    if not d.get("go2rtc"):
        d.pop("go2rtc", None)
    return d


def save_config(path: Path, cfg: Config) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists():
        path.with_suffix(".yml.bak").write_bytes(path.read_bytes())
    tmp = path.with_suffix(".yml.tmp")
    tmp.write_text(HEADER + yaml.dump(dump_config(cfg), Dumper=_Dumper, sort_keys=False, allow_unicode=True,
                                      default_flow_style=False, width=120), encoding="utf-8")
    tmp.replace(path)


def public_config(cfg: Config) -> dict[str, Any]:
    """Für die Oberfläche: Passwörter werden nicht zurückgegeben."""
    d = dump_config(cfg)
    for sec in ("auth", "mqtt", "storage", "archive"):
        if d[sec].get("password"):
            d[sec]["password"] = SECRET
    for c in d.get("cameras", {}).values():
        if (c.get("ptz") or {}).get("password"):
            c["ptz"]["password"] = SECRET
    if (d.get("genai") or {}).get("api_key"):
        d["genai"]["api_key"] = SECRET
    return d


def merge_secrets(raw: dict[str, Any], old: Config) -> dict[str, Any]:
    for sec in ("auth", "mqtt", "storage", "archive"):
        part = raw.get(sec) or {}
        if part.get("password") == SECRET:
            part["password"] = getattr(old, sec).password
    g = raw.get("genai") or {}
    if g.get("api_key") == SECRET:
        g["api_key"] = old.genai.api_key
    for cid, c in (raw.get("cameras") or {}).items():
        ptz = (c or {}).get("ptz") or {}
        if ptz.get("password") == SECRET:
            oc = old.cameras.get(cid) or old.cameras.get(c.get("_old_id", ""))
            ptz["password"] = oc.ptz.password if oc else ""
    return raw
