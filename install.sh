#!/usr/bin/env bash
# CamSpire NVR einrichten (Linux): Systemcheck -> Empfehlung -> Auswahl -> Download -> Start.
#
#   ./install.sh                     geführte Einrichtung (auch zum Wechseln der Variante)
#   ./install.sh --check             nur prüfen und empfehlen, nichts ändern
#   ./install.sh --variant cpu       ohne Rückfrage: gpu | cpu | lite
#   ./install.sh --variant gpu --ki  zusätzlich lokale KI (Ollama) einrichten
#
# Später aktualisieren: in der App (Einstellungen -> Updates) oder ./update.sh
set -uo pipefail
cd "$(dirname "$0")"

IMAGE=ghcr.io/rhineworks-code/camspire-nvr
CHECK=0; VARIANT=""; KI=""
while [ $# -gt 0 ]; do
  case "$1" in
    --check) CHECK=1 ;;
    --variant) VARIANT="${2:-}"; shift ;;
    --ki) KI=yes ;;
    --no-ki) KI=no ;;
    -h|--help) sed -n 2,10p "$0"; exit 0 ;;
    *) echo "Unbekannte Option: $1"; exit 1 ;;
  esac; shift
done
case "$VARIANT" in ""|gpu|cpu|lite) ;; *) echo "--variant muss gpu, cpu oder lite sein"; exit 1 ;; esac

if [ -t 1 ]; then C=$'\e[36m'; G=$'\e[32m'; Y=$'\e[33m'; R=$'\e[31m'; B=$'\e[1m'; N=$'\e[0m'; else C= G= Y= R= B= N=; fi
info() { echo "${C}==>${N} $*"; }
ok()   { echo "    ${G}OK${N}  $*"; }
warn() { echo "    ${Y}!!${N}  $*"; }
die()  { echo; echo "${R}ABBRUCH:${N} $*"; exit 1; }
ask()  {  # Frage über das Terminal (klappt auch bei "curl … | bash"); ohne Terminal gilt der Standardwert
  local a=""
  if { exec 3</dev/tty; } 2>/dev/null; then read -r -u 3 -p "$1" a || a=""; exec 3<&-; else echo "$1$2" >&2; fi
  echo "${a:-$2}"
}
envget() { [ -f .env ] && grep -m1 "^$1=" .env | cut -d= -f2- || true; }
envset() {  # envset KEY VALUE [Kommentar]
  touch .env
  if grep -q "^$1=" .env; then sed -i "s|^$1=.*|$1=$2|" .env
  else { [ -n "${3:-}" ] && printf '\n# %s\n' "$3"; echo "$1=$2"; } >> .env; fi
}

echo
echo "  ${B}CamSpire NVR – Einrichtung${N}"
echo

# ---------------------------------------------------------------- 1. Systemcheck
info "Systemcheck"
ARCH=$(uname -m)
[ "$ARCH" = x86_64 ] || die "CamSpire gibt es nur für 64-Bit-PCs (x86_64), dieses System ist $ARCH."

command -v docker >/dev/null || die "Docker fehlt. Installieren: curl -fsSL https://get.docker.com | sh"
docker info >/dev/null 2>&1 || die "Docker läuft nicht oder dieser Benutzer darf es nicht nutzen (sudo ./install.sh oder Benutzer zur Gruppe docker hinzufügen)."
CV=$(docker compose version --short 2>/dev/null | sed 's/^v//')
[ -n "$CV" ] || die "Docker Compose fehlt (Paket docker-compose-plugin installieren)."
ok "Docker $(docker version -f '{{.Server.Version}}' 2>/dev/null), Compose $CV"
compose_new=1
if [ "$(printf '%s\n2.24.0\n' "$CV" | sort -V | head -1)" != "2.24.0" ]; then compose_new=0; fi

CORES=$(nproc)
CPU=$(grep -m1 'model name' /proc/cpuinfo | cut -d: -f2- | sed 's/^ *//;s/  */ /g')
RAM=$(( $(awk '/MemTotal/ {print $2}' /proc/meminfo) / 1024 / 1024 ))
ok "Prozessor: ${CPU:-unbekannt} ($CORES Kerne)"
ok "Arbeitsspeicher: $RAM GB"

ROOT=$(docker info -f '{{.DockerRootDir}}' 2>/dev/null || echo /var/lib/docker)
FREE_IMG=$(df -BG --output=avail "$ROOT" 2>/dev/null | tail -1 | tr -dc 0-9); FREE_IMG=${FREE_IMG:-0}
FREE_MEDIA=$(df -BG --output=avail . | tail -1 | tr -dc 0-9)
ok "Freier Platz: $FREE_IMG GB für Images ($ROOT), $FREE_MEDIA GB für Aufnahmen (hier)"

GPU=""; VRAM=0; GPU_OK=0; DRV=""
if command -v nvidia-smi >/dev/null && q=$(nvidia-smi --query-gpu=name,memory.total,driver_version --format=csv,noheader,nounits 2>/dev/null | head -1) && [ -n "$q" ]; then
  GPU=$(echo "$q" | cut -d, -f1 | sed 's/^ *//'); VRAM=$(echo "$q" | cut -d, -f2 | tr -dc 0-9); DRV=$(echo "$q" | cut -d, -f3 | tr -d ' ')
  ok "Grafikkarte: $GPU, $((VRAM / 1024)) GB Grafikspeicher, Treiber $DRV"
  [ "${DRV%%.*}" -ge 525 ] 2>/dev/null || warn "Treiber zu alt (mindestens 525) – bitte aktualisieren."
  info "Grafikkarte im Container testen (kleines Test-Image, ca. 50 MB)"
  PY="import ctypes;c=ctypes.CDLL('libcuda.so.1');n=ctypes.c_int();r=c.cuInit(0);c.cuDeviceGetCount(ctypes.byref(n));print('CUDA',r,n.value)"
  t=$(docker run --rm --gpus all python:3.12-slim python3 -c "$PY" 2>&1 | tail -3)
  if echo "$t" | grep -q 'CUDA 0 [1-9]'; then GPU_OK=1; ok "Container kann die Grafikkarte nutzen"
  else
    warn "Die Grafikkarte ist im Container NICHT nutzbar:"
    echo "$t" | sed 's/^/        /'
    warn "Meist fehlt das NVIDIA Container Toolkit: https://docs.nvidia.com/datacenter/cloud-native/container-toolkit/latest/install-guide.html"
    warn "Danach: sudo nvidia-ctk runtime configure --runtime=docker && sudo systemctl restart docker – und dieses Skript erneut starten."
  fi
else
  warn "Keine NVIDIA-Grafikkarte gefunden – CamSpire läuft dann auf dem Prozessor."
fi

CUR=$(envget CAMSPIRE_VARIANT)
if [ -z "$VARIANT" ] || [ $CHECK -eq 1 ]; then
  CAMS=$(ask "    Wie viele Kameras möchtest du ungefähr anschließen? [4] " 4); CAMS=$(echo "$CAMS" | tr -dc 0-9); CAMS=${CAMS:-4}
else CAMS=4; fi

# ---------------------------------------------------------------- 2. Empfehlung
REC=lite; WHY=()
if [ $GPU_OK -eq 1 ]; then
  REC=gpu; WHY+=("NVIDIA-Grafikkarte ist nutzbar: Erkennung und Video-Dekodierung laufen dort – der Prozessor bleibt frei.")
  [ "$VRAM" -lt 3000 ] && WHY+=("Mit $((VRAM / 1024)) GB Grafikspeicher wird es knapp – lokale KI-Beschreibungen eher nicht.")
elif [ "$RAM" -ge 8 ] && [ "$CORES" -ge 4 ]; then
  REC=cpu; WHY+=("Keine nutzbare Grafikkarte, aber genug Leistung ($CORES Kerne, $RAM GB) für alle Funktionen auf dem Prozessor.")
else
  WHY+=("Keine nutzbare Grafikkarte und eher wenig Leistung ($CORES Kerne, $RAM GB): die schlanke Variante schont das System.")
fi
if [ $GPU_OK -eq 0 ] && [ "$CAMS" -gt 6 ]; then
  WHY+=("$CAMS Kameras ohne Grafikkarte: Erkennung nur bei Bewegung (Standard) und Erkennung pro Kamera mit niedriger Bildrate einstellen.")
  [ "$REC" = cpu ] && [ "$CORES" -lt 8 ] && { REC=lite; WHY+=("Für so viele Kameras auf $CORES Kernen ist Lite die bessere Wahl."); }
fi
size() { case $1 in gpu) echo 9;; cpu) echo 3;; lite) echo 2;; esac; }
if [ "$FREE_IMG" -lt $(( $(size "$REC") + 5 )) ]; then
  WHY+=("Nur $FREE_IMG GB frei für Images – das reicht knapp. Erst Platz schaffen (docker system prune).")
  [ "$REC" = gpu ] && [ "$FREE_IMG" -ge 8 ] && { REC=cpu; WHY+=("Deshalb empfohlen: Prozessor-Variante."); }
fi
[ "$FREE_MEDIA" -lt $(( CAMS * 20 )) ] && WHY+=("Für Aufnahmen von $CAMS Kameras sind $FREE_MEDIA GB wenig – später ein NAS unter Einstellungen -> Speicher einbinden.")

echo
echo "  ${B}Varianten${N} (Größe auf der Festplatte, ca.)"
line() {  # line key nr titel text
  local m="   "; [ "$1" = "$REC" ] && m="${G} * ${N}"
  local cur=""; [ "$1" = "$CUR" ] && cur=" ${C}(installiert)${N}"
  printf '%s%s) %-24s %s%s\n' "$m" "$2" "$3" "$4" "$cur"
}
line gpu  1 "Grafikkarte   ~9 GB" "alle Funktionen, KI + Video auf der NVIDIA-Karte"
line cpu  2 "Prozessor     ~3 GB" "alle Funktionen, KI auf dem Prozessor (ohne CUDA)"
line lite 3 "Lite          ~2 GB" "Objekte, Gesichter, Kennzeichen; ohne Bildsuche + Geräusche"
echo
echo "  ${B}Empfehlung: ${G}$(case $REC in gpu) echo Grafikkarte;; cpu) echo Prozessor;; lite) echo Lite;; esac)${N}"
for w in "${WHY[@]}"; do echo "   - $w"; done
echo

if [ $CHECK -eq 1 ]; then echo "  Nur geprüft – nichts geändert. Einrichten: ./install.sh"; exit 0; fi

if [ -z "$VARIANT" ]; then
  def=1; case "$REC" in cpu) def=2;; lite) def=3;; esac
  a=$(ask "  Welche Variante installieren? [1/2/3, Enter = $def] " $def)
  case "$a" in 1) VARIANT=gpu;; 2) VARIANT=cpu;; 3) VARIANT=lite;; *) VARIANT=$REC;; esac
fi
if [ "$VARIANT" = gpu ] && [ $GPU_OK -eq 0 ]; then
  warn "Die Grafikkarten-Variante braucht eine im Container nutzbare NVIDIA-Karte – nehme stattdessen „Prozessor“."
  VARIANT=cpu
fi
if [ "$VARIANT" != gpu ] && [ $compose_new -eq 0 ]; then
  die "Für den Betrieb ohne Grafikkarte wird Docker Compose 2.24 oder neuer gebraucht (installiert: $CV). Docker aktualisieren und erneut starten."
fi

# ---------------------------------------------------------------- 3. Zusatz: lokale KI (Ollama)
MODEL=""
OTHER_OLLAMA=$(docker ps -a --format '{{.Names}}' | grep -i ollama | grep -v '^camspire-ollama$' | head -1 || true)
if [ "$VARIANT" = gpu ]; then
  if [ "$VRAM" -ge 10000 ]; then MODEL=qwen3-vl:8b-instruct; elif [ "$VRAM" -ge 6000 ]; then MODEL=qwen3-vl:4b-instruct; else MODEL=qwen3-vl:2b-instruct; fi
  if [ -z "$KI" ]; then
    echo
    echo "  ${B}Zusatz: lokale KI-Beschreibungen${N} (optional)"
    echo "   Beschreibt Ereignisse in einem Satz („Person mit Paket am Vordereingang“) und filtert Fehlalarme."
    echo "   Läuft komplett lokal auf der Grafikkarte. Empfohlenes Modell für $((VRAM / 1024)) GB: $MODEL"
    [ -n "$OTHER_OLLAMA" ] && echo "   Hinweis: Es gibt schon einen Ollama-Container ($OTHER_OLLAMA) – den kannst du auch in den Einstellungen eintragen."
    d=n; [ -z "$OTHER_OLLAMA" ] && [ "$VRAM" -ge 6000 ] && d=j
    a=$(ask "   Einrichten? [j/n, Enter = $d] " $d)
    case "$a" in j|J|y|Y|ja) KI=yes;; *) KI=no;; esac
  fi
else
  [ "$KI" = yes ] && warn "Lokale KI gibt es nur mit der Grafikkarten-Variante (auf dem Prozessor viel zu langsam) – übersprungen."
  KI=no
fi

# ---------------------------------------------------------------- 4. Einstellungen (.env)
info "Einstellungen schreiben (.env)"
touch .env
if ! grep -q '^UPDATE_TOKEN=..' .env; then
  envset UPDATE_TOKEN "$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')" "Geheimes Token für den Updater (Update aus der App)"
  ok "Updater-Token erzeugt"
fi
case $VARIANT in gpu) TAG=latest MS=full;; cpu) TAG=cpu MS=full;; lite) TAG=lite MS=lite;; esac
envset CAMSPIRE_VARIANT "$VARIANT" "Image-Variante (gesetzt von install.sh): gpu | cpu | lite"
envset CAMSPIRE_IMAGE_TAG "$TAG"
envset CAMSPIRE_MODELSET "$MS"
if [ "$VARIANT" = gpu ]; then envset COMPOSE_FILE docker-compose.yml
else envset COMPOSE_FILE docker-compose.yml:docker-compose.cpu.yml; fi
if [ "$KI" = yes ]; then envset COMPOSE_PROFILES ki "Zusätze: ki = lokale KI (Ollama)"
elif grep -q '^COMPOSE_PROFILES=' .env; then sed -i 's/^COMPOSE_PROFILES=.*/COMPOSE_PROFILES=/' .env; fi
ok "Variante: $VARIANT (Image :$TAG)$([ "$KI" = yes ] && echo ", mit lokaler KI")"

# Heimnetz für die Kamerasuche (im Docker-Bridge-Netz sieht CamSpire es nicht selbst)
if [ -z "$(envget CAMSPIRE_LAN)" ] && command -v ip >/dev/null; then
  DEV=$(ip route show default 2>/dev/null | awk '{for(i=1;i<=NF;i++) if($i=="dev"){print $(i+1); exit}}')
  LAN=$([ -n "$DEV" ] && ip -4 route show dev "$DEV" scope link 2>/dev/null | awk '$1 ~ /\// {print $1; exit}')
  case "$LAN" in */2[2-9]|*/3[0-2]) envset CAMSPIRE_LAN "$LAN" "Heimnetz für die Kamerasuche (gesetzt von install.sh)"; ok "Heimnetz für die Kamerasuche: $LAN";; esac
fi

# Arbeitsspeicher begrenzen, damit CamSpire nie den ganzen Rechner volllaufen lässt
if [ -z "$(envget CAMSPIRE_MEM_LIMIT)" ]; then
  ML=$(( RAM * 6 / 10 )); [ "$ML" -lt 3 ] && ML=$(( RAM > 3 ? 3 : 2 ))
  envset CAMSPIRE_MEM_LIMIT "${ML}g" "Obergrenze Arbeitsspeicher für CamSpire (0 = keine)"
  ok "Arbeitsspeicher-Grenze: ${ML} GB (von $RAM GB) – änderbar in .env (CAMSPIRE_MEM_LIMIT)"
fi

mkdir -p config media
if [ "$KI" = yes ] && [ ! -s config/config.yml ]; then
  printf 'genai:\n  enabled: true\n  url: http://ollama:11434\n  model: %s\n' "$MODEL" > config/config.yml
  ok "KI-Beschreibung vorkonfiguriert ($MODEL)"
fi

# ---------------------------------------------------------------- 5. Laden + Starten
info "Images laden (beim ersten Mal ca. $(size "$VARIANT") GB – bitte warten)"
docker compose pull || die "Images konnten nicht geladen werden (Internetverbindung?)."
info "CamSpire starten"
docker compose up -d --remove-orphans || die "Start fehlgeschlagen. Details: docker compose logs camspire"
docker image prune -f >/dev/null

if [ "$KI" = yes ]; then
  info "KI-Modell $MODEL laden"
  for i in $(seq 1 20); do docker exec camspire-ollama ollama list >/dev/null 2>&1 && break; sleep 2; done
  if docker exec camspire-ollama ollama pull "$MODEL"; then ok "Modell bereit"
  else warn "Modell konnte nicht geladen werden – später: docker exec camspire-ollama ollama pull $MODEL"; fi
  grep -q "model: $MODEL" config/config.yml 2>/dev/null || \
    warn "In CamSpire unter Einstellungen -> KI einschalten: Adresse http://ollama:11434, Modell $MODEL"
fi

PORT=$(envget CAMSPIRE_WEB_PORT); PORT=${PORT:-5080}
IP=$(hostname -I 2>/dev/null | awk '{print $1}')
echo
echo "  ${G}${B}Fertig! CamSpire läuft.${N}"
echo "  Im Browser:  http://${IP:-localhost}:$PORT"
echo "  Variante wechseln: ./install.sh erneut starten · Updates: in der App oder ./update.sh"
echo
