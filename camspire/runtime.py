"""ONNX-Runtime-Sessions mit GPU-Auswahl (TensorRT -> CUDA -> CPU)."""
from __future__ import annotations

import json
import logging
import os
import threading
import time
from pathlib import Path

log = logging.getLogger("camspire.runtime")

_preloaded = False


def _preload() -> None:
    """Lädt CUDA/cuDNN aus den pip-Paketen (nvidia-*-cu12), damit kein CUDA-Base-Image nötig ist."""
    global _preloaded
    if _preloaded:
        return
    _preloaded = True
    try:
        import onnxruntime as ort
        if hasattr(ort, "preload_dlls"):
            ort.preload_dlls()
    except Exception as e:  # pragma: no cover
        log.debug("preload_dlls fehlgeschlagen: %s", e)


def available_providers() -> list[str]:
    _preload()
    import onnxruntime as ort
    return ort.get_available_providers()


def create_session(model_path: str, device: str = "auto", gpu_id: int = 0, cache_dir: str | None = None):
    _preload()
    import onnxruntime as ort

    avail = ort.get_available_providers()
    providers: list = []
    if device in ("auto", "tensorrt") and "TensorrtExecutionProvider" in avail:
        opts = {"device_id": gpu_id, "trt_fp16_enable": True}
        if cache_dir:
            os.makedirs(cache_dir, exist_ok=True)
            opts.update({"trt_engine_cache_enable": True, "trt_engine_cache_path": cache_dir})
        providers.append(("TensorrtExecutionProvider", opts))
    if device in ("auto", "cuda", "tensorrt") and "CUDAExecutionProvider" in avail:
        providers.append(("CUDAExecutionProvider", {
            "device_id": gpu_id,
            "arena_extend_strategy": "kSameAsRequested",   # VRAM sparsam
            "cudnn_conv_algo_search": "HEURISTIC",
        }))
    providers.append("CPUExecutionProvider")

    so = ort.SessionOptions()
    so.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
    so.log_severity_level = 3
    if len(providers) > 1 and _crash_loop():
        log.error("Grafikkarte ist mehrfach kurz hintereinander abgestürzt – %s läuft vorerst auf dem Prozessor. "
                  "Container neu starten, um es wieder mit der Grafikkarte zu versuchen.", os.path.basename(model_path))
        providers = ["CPUExecutionProvider"]
    try:
        sess = ort.InferenceSession(model_path, sess_options=so, providers=providers)
    except Exception as e:
        log.warning("GPU-Session für %s fehlgeschlagen (%s) – falle auf CPU zurück", model_path, e)
        sess = ort.InferenceSession(model_path, sess_options=so, providers=["CPUExecutionProvider"])
    log.info("Modell %s läuft auf %s", os.path.basename(model_path), sess.get_providers()[0])
    return SafeSession(sess, os.path.basename(model_path))


# ---------------------------------------------------------------------------------------------
# Absicherung gegen GPU-Abstürze
#
# „CUDA failure 700: illegal memory access“ (oder CUBLAS_STATUS_NOT_INITIALIZED) macht den CUDA-Kontext des
# Prozesses dauerhaft unbrauchbar – jede weitere Erkennung schlägt fehl, bis der Prozess neu startet. Ohne
# Gegenmaßnahme läuft CamSpire dann tagelang weiter, ohne etwas zu erkennen. Deshalb:
#   * Aufrufe pro Sitzung nacheinander (mehrere Kameras teilen sich ein Modell – gleichzeitige Läufe auf
#     derselben CUDA-Sitzung sind die häufigste Ursache für diesen Fehler)
#   * bei wiederholtem CUDA-Fehler: Prozess beenden, Docker startet den Container neu (restart: unless-stopped)
#   * stürzt die Grafikkarte nach einem Neustart erneut ab (3× in 30 min), laufen die Modelle auf dem Prozessor
# ---------------------------------------------------------------------------------------------
_FATAL_MARKERS = ("CUDA failure", "CUBLAS failure", "CUDNN failure", "cudaError", "illegal memory access",
                  "CUBLAS_STATUS", "CUDNN_STATUS")
_fatal_hits: list[float] = []
_fatal_lock = threading.Lock()
_crash_file = Path(os.environ.get("CAMSPIRE_CACHE", "/tmp")) / "gpu-crashes.json"


def _crash_loop(window: float = 1800, limit: int = 3) -> bool:
    try:
        ts = [t for t in json.loads(_crash_file.read_text()) if time.time() - t < window]
    except (OSError, ValueError):
        return False
    return len(ts) >= limit


def _record_crash() -> None:
    try:
        ts = json.loads(_crash_file.read_text()) if _crash_file.exists() else []
    except (OSError, ValueError):
        ts = []
    ts = [t for t in ts if time.time() - t < 3600] + [time.time()]
    try:
        _crash_file.parent.mkdir(parents=True, exist_ok=True)
        _crash_file.write_text(json.dumps(ts))
    except OSError:
        pass


def gpu_fatal(err: BaseException, where: str) -> None:
    """Nach einem schweren CUDA-Fehler aufrufen. Ab 3 Fehlern in 30 s wird der Prozess neu gestartet."""
    msg = str(err)
    if not any(m in msg for m in _FATAL_MARKERS):
        return
    with _fatal_lock:
        now = time.time()
        _fatal_hits[:] = [t for t in _fatal_hits if now - t < 30] + [now]
        if len(_fatal_hits) < 3:
            return
        _fatal_hits.clear()
    log.critical("Grafikkarte nicht mehr nutzbar (%s: %s) – CamSpire startet neu, damit die Erkennung wieder läuft.",
                 where, msg.split(";")[0][:200])
    _record_crash()
    for h in list(logging.getLogger().handlers):
        try:
            h.flush()
        except Exception:
            pass
    time.sleep(1)
    os._exit(70)


class SafeSession:
    """Hülle um eine ONNX-Sitzung: ein Lauf zur Zeit, schwere GPU-Fehler führen zum Neustart."""

    def __init__(self, sess, name: str) -> None:
        self._sess = sess
        self._name = name
        self._lock = threading.Lock()

    def run(self, *args, **kwargs):
        with self._lock:
            try:
                return self._sess.run(*args, **kwargs)
            except Exception as e:
                gpu_fatal(e, self._name)
                raise

    def __getattr__(self, item):
        return getattr(self._sess, item)
