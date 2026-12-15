# CamSpire Push-Relay

Leitet Meldungen von CamSpire-Servern per Firebase Cloud Messaging an die Android-App weiter. Nur das Relay kennt den Firebase-Schlüssel des App-Projekts. Wer CamSpire betreibt,
muss dadurch nichts einrichten: App installieren, „Auf diesem Gerät aktivieren“, fertig.

* **Ende-zu-Ende verschlüsselt:** Server und App tauschen beim Koppeln einen Schlüssel aus (AES-256-GCM). Das Relay
  sieht nur den Geräte-Token und einen verschlüsselten Block und nimmt Klartext gar nicht erst an.
* **Missbrauchsschutz:** höchstens 30 Meldungen pro Minute und 2000 pro Tag je Gerät, 300 pro Minute je Server.
  Optional mit `RELAY_TOKEN` nur für eigene Server.
* Speichert nichts, außer den Zählern im Arbeitsspeicher.

## Einrichten (einmalig)

1. Firebase-Konsole → ⚙ Projekteinstellungen → **Dienstkonten** → „Neuen privaten Schlüssel generieren“.
2. Auf dem Server:
   ```bash
   mkdir -p ~/camspire-push/data && cd ~/camspire-push
   curl -fsSLO https://raw.githubusercontent.com/rhineworks-code/CamSpire-NVR/main/relay/docker-compose.yml
   curl -fsSLO https://raw.githubusercontent.com/rhineworks-code/CamSpire-NVR/main/relay/update.sh && chmod +x update.sh
   # Schlüssel-Datei hierher kopieren:
   mv ~/Downloads/*firebase-adminsdk*.json data/firebase-service-account.json
   ./update.sh
   ```
   Die Ausgabe sollte `"ok":true` und dein Projekt zeigen.
3. Im Nginx Proxy Manager einen Proxy-Host anlegen: **push.camspire.de** → `SERVER:8095`, SSL mit Let's Encrypt.
   CamSpire probiert der Reihe nach `https://push.camspire.de` und (als Rückfall für die Umstellung)
   `https://camspire-push.lws88.de` und nimmt die erste Adresse, die als Relay antwortet. Eine andere Adresse geht
   mit `CAMSPIRE_PUSH_RELAY` in der `.env` des CamSpire-Servers, leer gesetzt schaltet App-Push aus.

Update: `./update.sh`.
