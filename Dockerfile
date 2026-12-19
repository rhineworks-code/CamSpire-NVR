# syntax=docker/dockerfile:1
# ---------------------------------------------------------------------------
# CamSpire NVR – ein Container: go2rtc + ffmpeg (NVDEC) + YOLO/Gesichter auf CUDA
# ---------------------------------------------------------------------------

# Image-Varianten (Auswahl im Installer, siehe README):
#   gpu  – alles, mit NVIDIA-Grafikkarte (CUDA-Bibliotheken im Image, ~9 GB)   -> Tag :latest
#   cpu  – alles, nur Prozessor (ohne CUDA, deutlich kleiner)                   -> Tag :cpu
#   lite – Prozessor, Objekte/Gesichter/Kennzeichen, ohne Bildsuche + Geräusche -> Tag :lite
ARG VARIANT=gpu
ARG MODELSET=full

# ---------- Stage 1: Modelle bauen (wird verworfen, landet nicht im Image) ----
FROM python:3.12-slim AS models
ARG YOLO_MODEL=yolo11m
ARG YOLO_IMGSZ=640
RUN apt-get update && apt-get install -y --no-install-recommends \
        curl unzip libgl1 libglib2.0-0 && rm -rf /var/lib/apt/lists/*
RUN pip install --no-cache-dir torch --index-url https://download.pytorch.org/whl/cpu \
 && pip install --no-cache-dir ultralytics onnx onnxslim
WORKDIR /models
# Objekt-Erkennung: YOLO -> ONNX (Personen, Fahrzeuge, Tiere aus COCO)
RUN yolo export model=${YOLO_MODEL}.pt format=onnx imgsz=${YOLO_IMGSZ} opset=17 simplify=True \
 && mv ${YOLO_MODEL}.onnx yolo.onnx && rm -f *.pt
# Gesichter: SCRFD (Detektion + Landmarken) und ArcFace (512-d Embedding)
RUN curl -fsSL -o buffalo_l.zip https://github.com/deepinsight/insightface/releases/download/v0.7/buffalo_l.zip \
 && unzip -q buffalo_l.zip -d buffalo \
 && find buffalo -name det_10g.onnx -exec mv {} face_det.onnx \; \
 && find buffalo -name w600k_r50.onnx -exec mv {} face_rec.onnx \; \
 && rm -rf buffalo buffalo_l.zip
# Kennzeichen: Detektor (open-image-models) + Texterkennung Europa (fast-plate-ocr)
RUN curl -fsSL -o plate_det.onnx https://github.com/ankandrew/open-image-models/releases/download/assets/yolo-v9-t-384-license-plates-end2end.onnx \
 && curl -fsSL -o plate_ocr.onnx https://github.com/ankandrew/cnn-ocr-lp/releases/download/arg-plates/european_mobile_vit_v2_ocr.onnx

# ---------- Stage 1b: Freitextsuche – CLIP-Bild-Encoder + mehrsprachiger Text-Encoder -> ONNX -------
# eigener Stage ohne ultralytics/torchvision (Versionskonflikte)
FROM python:3.12-slim AS clip
RUN pip install --no-cache-dir torch --index-url https://download.pytorch.org/whl/cpu \
 && pip install --no-cache-dir "transformers>=4.44,<5" "sentence-transformers>=3,<6" onnx onnxruntime \
 && pip uninstall -y torchvision || true
WORKDIR /clip
COPY tools/export_clip.py /tmp/export_clip.py
RUN python /tmp/export_clip.py /clip \
 && mv /clip/clip_tok/tokenizer.json /clip/clip_tokenizer.json \
 && rm -rf /clip/clip_tok /clip/clip_text_fp32* /root/.cache && ls -la

# ---------- Stage 1c: Geräusch-Erkennung – PANNs Cnn14 (AudioSet) -> ONNX ------------------------------
# Schlägt der Export fehl (z. B. Zenodo nicht erreichbar), läuft CamSpire ohne Geräusch-Erkennung weiter.
FROM python:3.12-slim AS audio
RUN pip install --no-cache-dir torch --index-url https://download.pytorch.org/whl/cpu \
 && pip install --no-cache-dir panns-inference onnx onnxruntime
COPY tools/export_audio.py /tmp/export_audio.py
RUN mkdir -p /audio/audio && (python /tmp/export_audio.py /audio || echo "WARNUNG: Geräusch-Modell nicht gebaut") \
 && rm -rf /root/.cache && ls -la /audio/audio

# Leere Platzhalter für Varianten ohne Bildsuche/Geräusche (werden nur gebaut, wenn gebraucht)
FROM python:3.12-slim AS nomodels
RUN mkdir -p /clip /audio
FROM clip AS clip-full
FROM nomodels AS clip-lite
FROM audio AS audio-full
FROM nomodels AS audio-lite
FROM clip-${MODELSET} AS clipsel
FROM audio-${MODELSET} AS audiosel

# ---------- Stage 2: Laufzeit-Image ----------------------------------------
FROM python:3.12-slim
ARG VARIANT
ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    MALLOC_ARENA_MAX=2 \
    MALLOC_TRIM_THRESHOLD_=131072 \
    NVIDIA_VISIBLE_DEVICES=all \
    NVIDIA_DRIVER_CAPABILITIES=compute,video,utility \
    CAMSPIRE_CONFIG=/config/config.yml \
    CAMSPIRE_MEDIA=/media/camspire \
    CAMSPIRE_CACHE=/tmp/cache \
    CAMSPIRE_MODELS=/models

# ffmpeg mit NVDEC/CUDA (BtbN-Build) + go2rtc
RUN apt-get update && apt-get install -y --no-install-recommends \
        ca-certificates curl xz-utils tzdata libgl1 libglib2.0-0 cifs-utils nfs-common fonts-dejavu-core \
 && curl -fsSL https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-linux64-gpl.tar.xz \
      | tar -xJ -C /tmp \
 && mv /tmp/ffmpeg-*/bin/ffmpeg /tmp/ffmpeg-*/bin/ffprobe /usr/local/bin/ && rm -rf /tmp/ffmpeg-* \
 && curl -fsSL -o /usr/local/bin/go2rtc https://github.com/AlexxIT/go2rtc/releases/latest/download/go2rtc_linux_amd64 \
 && chmod +x /usr/local/bin/go2rtc \
 && apt-get purge -y xz-utils && apt-get autoremove -y && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt requirements-gpu.txt requirements-cpu.txt ./
RUN pip install --no-cache-dir -r requirements.txt
# ONNX Runtime: mit CUDA (groß) nur in der Grafikkarten-Variante
RUN if [ "$VARIANT" = "gpu" ]; then pip install --no-cache-dir -r requirements-gpu.txt; \
    else pip install --no-cache-dir -r requirements-cpu.txt; fi

# --link: Schichten unabhängig vom Unterbau -> bei Code-Änderungen muss der Build das große Image nicht erst laden
COPY --link --from=models /models /models
COPY --link --from=clipsel /clip /models
COPY --link --from=audiosel /audio /models
COPY --link camspire /app/camspire

EXPOSE 5080 1984 8554 8555/tcp 8555/udp
# Version (setzt GitHub Actions) – für „Nach Updates suchen“ in der App
ARG GIT_SHA=dev
ARG BUILD_DATE=
ENV CAMSPIRE_SHA=$GIT_SHA CAMSPIRE_BUILD_DATE=$BUILD_DATE CAMSPIRE_VARIANT=$VARIANT

HEALTHCHECK --interval=30s --timeout=5s --start-period=60s \
  CMD curl -fs http://127.0.0.1:5080/api/health || exit 1
CMD ["python", "-m", "camspire.main"]
