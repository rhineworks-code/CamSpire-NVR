#!/usr/bin/env bash
# CamSpire NVR aktualisieren: neuen Stand + neuestes Image von ghcr.io holen und Container neu starten.
# Danach geht es auch bequem in der App: System → Version & Updates → „Jetzt einspielen“.
set -euo pipefail
cd "$(dirname "$0")"

# Eigene Einstellungen (Ports usw.) liegen in .env – wird von Git nicht angefasst
touch .env
# Token für den Updater (Update aus der App) einmalig erzeugen
if ! grep -q '^UPDATE_TOKEN=..' .env; then
  TOKEN=$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')
  if grep -q '^UPDATE_TOKEN=' .env; then sed -i "s/^UPDATE_TOKEN=.*/UPDATE_TOKEN=$TOKEN/" .env
  else printf '\n# Geheimes Token für den Updater (Update aus der App)\nUPDATE_TOKEN=%s\n' "$TOKEN" >> .env; fi
  echo "==> Updater-Token erzeugt"
fi

if [ -d .git ]; then
  echo "==> Repo aktualisieren"
  git fetch -q origin
  if ! git merge --ff-only -q origin/main 2>/dev/null; then
    if git diff --quiet && git diff --cached --quiet; then
      git reset -q --hard origin/main && echo "    auf den aktuellen GitHub-Stand gesetzt"
    else
      echo "Warnung: lokale Änderungen an Repo-Dateien (git status) – eigene Einstellungen gehören in .env"
    fi
  fi
fi

echo "==> Image laden"
docker compose pull

echo "==> Neustart"
docker compose up -d --remove-orphans   # entfernt auch den alten Container "argus"

echo "==> Alte Images aufräumen"
docker image prune -f >/dev/null

sleep 5
docker compose ps
echo "==> Fertig. Version: $(git rev-parse --short HEAD 2>/dev/null || echo unbekannt) · Logs: docker compose logs -f camspire"
