#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p data
docker compose pull && docker compose up -d && docker image prune -f >/dev/null
sleep 3; curl -fsS "http://127.0.0.1:${RELAY_PORT:-8095}/health" && echo
