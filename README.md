<p align="center"><img src="docs/logo.png" alt="CamSpire NVR" width="560"></p>

# CamSpire NVR

Selbst gehosteter Netzwerk-Videorekorder in **einem** Docker-Container – mit KI-Erkennung auf der NVIDIA-GPU,
lernender Gesichtserkennung und Home-Assistant-Anbindung über MQTT.

| | |
|---|---|
| **Kameras** | alles, was RTSP/ONVIF/RTMP/HTTP kann – go2rtc holt jeden Stream nur **einmal** ab und verteilt ihn |
| **Dekodierung** | NVDEC auf der GPU (automatischer Rückfall auf CPU) |
| **Objekte** | YOLO11 (ONNX, CUDA): Personen, Fahrzeuge (Auto, LKW, Bus, Motorrad, Fahrrad), Tiere (Hund, Katze, Vogel, Pferd …) |
| **Gesichter** | SCRFD + ArcFace (512-d), Gruppierung unbekannter Gesichter, Auto-Lernen, Korrektur per Klick |
| **Speicher** | Aufnahme nur bei Ereignissen, ohne Neukodierung, Vorlauf aus dem RAM, harte GB-Obergrenze |
| **Live** | WebRTC / MSE im Browser, Restream per RTSP für Home Assistant |
| **HA** | MQTT-Discovery: Sensoren, Belegung pro Zone, Snapshots, erkannte Person, Erkennung an/aus |
| **Datenschutz** | Privatsphäre-Masken: Bereiche werden in Live-Bild, Aufnahme und Restream geschwärzt |
| **Sicherheit** | Sabotage-Erkennung (verdeckt, unscharf, verdreht, offline, Aufnahme-Lücke), Geräusch-Erkennung (Glasbruch, Rauchmelder …) |
| **KI** | Ereignis-Beschreibungen per lokalem Bild-Sprachmodell (Ollama), Tageszusammenfassung als Clip |

## Warum so sparsam?

* **Bewegungs-Vorfilter:** Die GPU rechnet nur, wenn sich im Bild etwas bewegt (oder ein Objekt verfolgt wird).
  Ein ruhiger Hof kostet praktisch nichts.
* **Keine Neukodierung:** Aufnahmen sind 1:1-Kopien des Kamera-Streams (`-c copy`), H.264 und H.265.
  H.265 an der Kamera einstellen halbiert den Platzbedarf nochmal.
* **Vorlauf im RAM:** Die letzten Sekunden liegen in einem tmpfs. Auf die Platte kommt nur, was zu einem Ereignis gehört.
* **Ein Clip für überlappende Ereignisse:** Laufen Person und Auto gleichzeitig durchs Bild, entsteht nur **ein** Clip.
* **Stillstand:** Ein geparktes Auto erzeugt nach 30 s kein Dauer-Ereignis mehr.
* **Aufräumen:** Tage-Limit + harte Obergrenze in GB + mind. 5 % frei auf dem Datenträger.
* Optional `record.source: sub` – dann wird nur der Substream gespeichert (etwa 1/10 der Größe).

Faustregel: 4-MP-Kamera, H.265, ~40 Ereignisse/Tag à 20 s → **etwa 150–300 MB pro Tag und Kamera**.

## Varianten: welche Installation passt?

Nicht jeder braucht alles – vor allem nicht die mehrere GB großen CUDA-Bibliotheken für die Grafikkarte. Deshalb gibt
es drei Image-Varianten. Der **Installer** (`./install.sh` unter Linux, `camspire-windows.cmd` unter Windows) macht
vorher einen **Systemcheck** (Grafikkarte im Container nutzbar? Grafikspeicher, Prozessorkerne, Arbeitsspeicher,
freier Platz, geplante Anzahl Kameras), **empfiehlt** eine Variante und lädt nur die gewählte:

| Variante | Image-Tag | Größe ca. | Enthält | Für wen |
|---|---|---|---|---|
| **Grafikkarte** | `:latest` | ~9 GB | alles; Erkennung + Video-Dekodierung auf der NVIDIA-Karte | PC/Server mit NVIDIA-Karte, viele Kameras |
| **Prozessor** | `:cpu` | ~3 GB | alles, ohne CUDA – KI läuft auf dem Prozessor | ohne NVIDIA-Karte, ab ca. 4 Kernen / 8 GB |
| **Lite** | `:lite` | ~2 GB | Objekte (kleineres Modell), Gesichter, Kennzeichen – **ohne** Bildsuche und Geräusch-Erkennung | schwache Rechner, wenige Kameras |

Optional richtet der Installer bei der Grafikkarten-Variante auch die **lokale KI-Beschreibung** (Ollama, eigener
Container `camspire-ollama`) mit einem zum Grafikspeicher passenden Modell ein. Die Variante steht danach unter
*Einstellungen → System → Version & Updates*; Updates aus der App bleiben bei der gewählten Variante. **Wechseln:**
Installer einfach erneut starten. Nur prüfen, nichts ändern: `./install.sh --check` bzw. `camspire-windows.cmd -Check`.

## Voraussetzungen (Host)

Für die Varianten *Prozessor* und *Lite* reicht Docker mit Compose ≥ 2.24. Für die Grafikkarte zusätzlich:

1. NVIDIA-Treiber **≥ 525** (`nvidia-smi` funktioniert auf dem Host)
2. [NVIDIA Container Toolkit](https://docs.nvidia.com/datacenter/cloud-native/container-toolkit/latest/install-guide.html):
   ```bash
   sudo apt install nvidia-container-toolkit
   sudo nvidia-ctk runtime configure --runtime=docker && sudo systemctl restart docker
   docker run --rm --gpus all ubuntu nvidia-smi   # Test
   ```
3. Läuft Docker in einer **Proxmox-LXC**: Die GPU-Geräte (`/dev/nvidia*`) müssen in den Container durchgereicht
   und dort derselbe Treiber (ohne Kernelmodul, `--no-kernel-module`) installiert sein. In einer VM mit PCI-Passthrough
   gilt einfach Punkt 1–2.

CUDA/cuDNN bringt das Image selbst mit (als pip-Pakete) – auf dem Host muss nichts davon installiert werden.

## Installation

GitHub Actions baut bei jedem Push auf `main` das Image `ghcr.io/rhineworks-code/camspire-nvr:latest`.
Da das Repo privat ist, braucht der Server einmalig einen Login (GitHub-Token mit `read:packages`):

```bash
echo <TOKEN> | docker login ghcr.io -u rhineworks-code --password-stdin

git clone https://github.com/rhineworks-code/CamSpire-NVR.git ~/camspire-nvr
cd ~/camspire-nvr
./install.sh                 # Systemcheck, Empfehlung, Auswahl der Variante, Start
docker compose logs -f camspire
```

`install.sh` legt `.env` an (Variante, Updater-Token, Compose-Dateien) – ohne Rückfrage geht es mit
`./install.sh --variant gpu|cpu|lite` (plus `--ki` für die lokale KI). Wer wie bisher nur
`docker compose up -d` nutzt, bekommt weiter die Grafikkarten-Variante.

Danach **http://SERVER:5080** öffnen – beim ersten Start landest du direkt in den **Einstellungen**
und richtest dort Kameras, MQTT/Home Assistant und alles Weitere ein.

**Updates:** am bequemsten **in der App**: *Einstellungen → Updates* → „Nach Updates suchen“ →
„Jetzt einspielen“ (nur Admins). CamSpire sichert vorher Datenbank und `config.yml` (nach `media/backups/`, die
letzten 5 bleiben), dann holt ein kleiner **Updater** (Watchtower, Container `camspire-updater`) das neue Image und
startet CamSpire neu. Nach etwa ein bis zwei Minuten lädt die Seite von selbst neu. Darunter zeigt die
**Versionsgeschichte** jede Version zum Aufklappen mit allen Änderungen. Gibt es eine neue Version,
bekommen Admins eine Push-Meldung und am Menüpunkt *Einstellungen* erscheint ein Punkt (Details unter *Einstellungen → System*).

Der Updater hat als Einziger Zugriff auf Docker, hat keinen Port nach außen und aktualisiert nur CamSpire. Die App
stößt ihn über das geheime `UPDATE_TOKEN` an, das `./update.sh` beim ersten Lauf in der `.env` anlegt.

* **Einmalig einrichten:** `./update.sh` ausführen – holt die neue `docker-compose.yml` mit dem Updater, legt das
  Token an und startet beides.
* `./update.sh` geht weiterhin jederzeit (holt Repo + neuestes Image, startet neu, räumt alte Images weg). Das Update
  aus der App tauscht nur das Image – ändern sich `docker-compose.yml` oder `update.sh` selbst, einmal `./update.sh`.
* Ist das Image privat, in `.env` zusätzlich `GHCR_USER=…` und `GHCR_TOKEN=…` (Token mit `read:packages`) eintragen.
* Mit `network_mode: host` erreicht CamSpire den Updater nicht unter `updater` – dann in `.env`
  `UPDATE_URL=http://127.0.0.1:8089` setzen und beim Updater `ports: ["127.0.0.1:8089:8080"]` ergänzen.

Selbst bauen statt laden (z. B. anderes YOLO-Modell): `docker compose build && docker compose up -d` – erster Build ~10 min.

Oberfläche: **http://SERVER:5080** · API-Doku: **http://SERVER:5080/api/docs**

## Installation unter Windows (Docker Desktop)

CamSpire läuft auch auf einem Windows-PC mit **Docker Desktop**. Dafür gibt es eigene Dateien, weil Windows ein paar
Besonderheiten hat:

| Problem unter Windows | Lösung |
|---|---|
| Grafikkarte nur mit **WSL 2** (nicht mit Hyper-V) | Skript prüft das und sagt, was umzustellen ist |
| Unter WSL 2 geht nur „alle Grafikkarten“ – `count: 1` aus der Linux-`docker-compose.yml` lässt den Start mit einem **Treiberfehler** scheitern | `docker-compose.windows-gpu.yml` mit `count: all` |
| NVIDIA-Treiber gehört **nur nach Windows** – ein Linux-Treiber oder das Container Toolkit im WSL-Linux stört | Skript nennt die Ursache, wenn der Test scheitert |
| Grafikkarte im Container nicht nutzbar | Skript testet CUDA im Container **vor** dem großen Download und empfiehlt sonst die kleinere Prozessor-Variante |
| Datenbank auf einem Windows-Ordner ist langsam/unzuverlässig | Aufnahmen + Datenbank in einem Docker-Volume (`camspire-media`), große Speicher per NAS |
| Live-Bild per WebRTC von Handy/Tablet | WebRTC-Adresse = IP des Windows-PCs, Firewall-Freigabe |
| `update.sh` ist ein Linux-Skript | `camspire-windows.cmd` installiert **und** aktualisiert |

**Am einfachsten: Setup-Programm.** [CamSpire-Setup.exe](https://github.com/rhineworks-code/CamSpire-NVR/releases/download/windows-setup/CamSpire-Setup.exe)
herunterladen und starten – *Weiter, Weiter, Fertig*. Fehlt Docker Desktop, lädt und installiert das Setup es samt
WSL 2 und startet den PC neu; nach der Anmeldung geht die Einrichtung von selbst weiter (Systemcheck, Empfehlung der
Variante, Start). Im Startmenü stehen danach *CamSpire öffnen*, *CamSpire einrichten oder Variante wechseln*,
*System prüfen* und *Deinstallieren* (fragt, ob Aufnahmen und Einstellungen bleiben sollen). Das Setup baut GitHub
Actions bei jeder neuen Version (`windows/camspire-setup.iss`, Inno Setup).

**Oder von Hand:**

1. [Docker Desktop](https://www.docker.com/products/docker-desktop/) installieren, *Settings → General → Use the WSL 2 based engine*
   und *Start Docker Desktop when you sign in* einschalten. Aktuellen NVIDIA-Treiber **unter Windows** installieren –
   im WSL-Linux **keinen** NVIDIA-Treiber und kein Container Toolkit installieren.
2. Repository als ZIP herunterladen (oder `git clone`) und entpacken, z. B. nach `C:\CamSpire`.
3. `camspire-windows.cmd` doppelklicken (holt sich selbst Administratorrechte für die Firewall-Freigabe).

Das Skript macht den Systemcheck (Docker, WSL 2, Grafikkarte samt CUDA-Test im Container mit einem kleinen
Test-Image, Kerne, Arbeitsspeicher, freier Platz), empfiehlt eine Variante, lädt nur diese, legt `.env` mit dem
Updater-Token an, setzt die WebRTC-Adresse und startet CamSpire. Nur prüfen ohne etwas zu ändern:
`camspire-windows.cmd -Check`, ohne Rückfrage: `camspire-windows.cmd -Variant cpu` (bzw. `gpu`/`lite`, mit `-Ki`
für die lokale KI). Danach funktionieren auch
`docker compose ps/logs` im Ordner wie gewohnt (die Dateiauswahl steht in `.env`).

**Dauerbetrieb unter Windows:** Docker Desktop startet erst nach der Windows-Anmeldung – PC sperren statt abmelden,
Energiesparmodus/Ruhezustand im Netzbetrieb abschalten. Die Kamerasuche klappt auch unter Docker Desktop: Sie fragt
jede Adresse im Heimnetz direkt ab (das Netz trägt der Installer als `CAMSPIRE_LAN` in `.env` ein). Für einen reinen NVR-Rechner ist Linux die
bessere Wahl; Windows eignet sich gut, wenn der PC ohnehin durchläuft.

## Anmeldung, Benutzer & Rechte

Beim ersten Aufruf legst du das **Admin-Konto** an. Danach ist alles nur noch mit Anmeldung erreichbar.

* **Benutzer** (Einstellungen → Benutzer): Rolle Admin oder Benutzer. Benutzer bekommen einzelne Rechte
  (Live, Verlauf, Ereignisse, Download, Ereignisse löschen, Gesichter verwalten, Erkennung schalten, System, Einstellungen)
  und optional nur **bestimmte Kameras**. Vorlagen: „Nur ansehen“, „Familie“, „Alles außer Einstellungen“.
* **Fingerabdruck / Face ID / Windows Hello** (Mein Konto → Passkey hinzufügen). Funktioniert nur über **HTTPS**
  (z. B. über Nginx Proxy Manager / Cloudflare) und gilt für genau diese Adresse.
* **Angemeldete Geräte** einsehen und abmelden, **API-Tokens** für Home Assistant & Co.
  (`/api/cameras/<id>/frame.jpg?token=csp_…` oder Header `Authorization: Bearer csp_…`).
* Schutz gegen Durchprobieren: nach 5 Fehlversuchen wird die Anmeldung zunehmend verzögert.
* Ein früher in der `config.yml` eingetragener Login wird beim Update automatisch zum ersten Admin.

## App & Push-Benachrichtigungen

CamSpire lässt sich als **App installieren** (Android/Chrome/Edge: „App installieren“, iPhone: Safari → Teilen →
„Zum Home-Bildschirm“). Unter **Mein Konto → Benachrichtigungen** pro Gerät aktivieren: Nachricht mit Bild bei
Personen/Fahrzeugen/Tieren, Filter nach Kamera, „nur unbekannte“ oder „nur bekannte“ Gesichter, Pause zwischen
Meldungen und Ruhezeit. Erkennt CamSpire ein Gesicht, steht der Name in der Nachricht („Max – Haustür“).
Voraussetzung: **HTTPS**; auf dem iPhone muss CamSpire als App installiert sein (iOS 16.4+).

## Android-App

Eine App für alle CamSpire-Server: GitHub baut bei jeder Änderung unter `android/` eine signierte APK und stellt sie
unter **Releases → „CamSpire Android-App“** bereit:
`https://github.com/rhineworks-code/CamSpire-NVR/releases/download/android/CamSpire.apk`
(auf Android-Handys auch unter Mein Konto → App installieren verlinkt).

* Beim ersten Start die **Adresse des eigenen CamSpire-Servers** eintragen (z. B. `camspire.meine-domain.de`).
  Die App prüft, ob dort CamSpire läuft, merkt sich die Adresse und öffnet CamSpire danach direkt im Vollbild –
  mit Anmeldung, Fingerabdruck/Passkeys, Push und Live-Bild. Benachrichtigungen erscheinen unter „CamSpire“.
* **Mehrere Server**: lange auf das App-Symbol drücken → „Server wechseln“. Gespeicherte Server antippen zum
  Verbinden, lange drücken zum Entfernen.
* Voraussetzung: CamSpire ist per **HTTPS mit gültigem Zertifikat** erreichbar (z. B. Nginx Proxy Manager +
  Let's Encrypt). Jeder CamSpire-Server liefert `/.well-known/assetlinks.json` mit dem Fingerabdruck der App aus
  (mit `CAMSPIRE_ANDROID_SHA256` überschreibbar) – ohne diese Bestätigung zeigt die App eine Adressleiste.
* Für die signierte APK einmalig im Repo unter *Settings → Secrets and variables → Actions* anlegen:
  `ANDROID_KEYSTORE_B64` (Signaturschlüssel, Base64) und `ANDROID_KEYSTORE_PASSWORD`. Ohne diese Secrets baut
  GitHub nur eine Test-APK (Artefakt des Laufs).
* **Updates:** In der App unter *Mein Konto → App* bzw. *Einstellungen → Updates* „App auf Updates prüfen“
  (oder lange aufs App-Symbol drücken → „Nach App-Update suchen“). Bei neuer Version lädt der Browser die APK,
  danach die Datei öffnen und „Aktualisieren“ tippen. (Die App installiert bewusst nicht selbst – das stuft
  Google Play Protect als gefährlich ein.) Zusätzlich
  prüft die App beim Start alle 12 Stunden selbst und meldet sich mit einer Benachrichtigung.

### App-Sperre

Unter **Mein Konto → App-Sperre** lässt sich CamSpire auf dem jeweiligen Gerät sperren: **sofort beim Verlassen**
(dann zeigt auch die App-Übersicht nichts) oder **nach 5, 10 bzw. 30 Minuten** ohne Benutzung. Entsperren mit
**PIN**, **Muster** und optional **Fingerabdruck/Gesicht** (über einen Passkey des Geräts, vom Server geprüft).
PIN und Muster liegen nur als Hash auf dem Gerät; nach 5 Fehlversuchen wächst die Wartezeit. „Vergessen? Abmelden“
setzt die Sperre zurück – danach ist eine normale Anmeldung mit Passwort nötig. Funktioniert in der App ebenso wie
im Browser bzw. als installierte Web-App.

### Widget & Schnellkachel

* **Widget**: Startbildschirm lange drücken → Widgets → CamSpire. Zeigt das aktuelle Bild einer Kamera (lädt bei
  jeder Meldung und alle 30 Minuten neu, ↻ zum Aktualisieren), antippen öffnet das Live-Bild.
* **Schnellkachel**: Benachrichtigungsfeld ganz aufziehen → Stift → „CamSpire“ hinzufügen. Zeigt scharf/unscharf
  und schaltet mit einem Tipp um.

Beides meldet sich über die Kopplung der Benachrichtigungen an (Mein Konto → Benachrichtigungen → aktivieren).

### Benachrichtigungen in der App

Meldungen erscheinen als **„CamSpire“** (statt „Chrome“), mit eigenen Kanälen **Klingel** (Klingelton, Vollbild über
dem Sperrbildschirm), **Ereignisse** und **Pakete**. Einzurichten ist nichts: In der App unter **Mein Konto →
Benachrichtigungen** „Auf diesem Gerät aktivieren“ tippen, die App koppelt sich selbst.

Technik: Der CamSpire-Server schickt die Meldung **Ende-zu-Ende verschlüsselt** an das zentrale CamSpire-Push-Relay
(`relay/`), das sie per Firebase an die App weiterreicht. Das Relay sieht nur verschlüsselte Daten, Bilder lädt die
App direkt von deinem Server. Standard ist `https://push.camspire.de` (Rückfall: die frühere Adresse); welche Daten
das Relay verarbeitet, steht in der Datenschutzerklärung auf camspire.de. Ein eigenes Relay geht mit `CAMSPIRE_PUSH_RELAY=https://…` in der `.env`, leer setzen
schaltet App-Push aus. Wer die App mit einem eigenen Firebase-Projekt baut (Secret `FIREBASE_GOOGLE_SERVICES_JSON`),
lädt dessen Dienstkonto-Schlüssel unter *Einstellungen → Alarm & Kennzeichen → Erweitert* hoch und sendet dann direkt.

## Verlauf (Wiedergabe mit Zeitachse)

Unter **Verlauf** läuft rechts eine Zeitachse (oben = jetzt, nach unten älter):
türkis = Aufnahme mit Ereignis, blau = Daueraufnahme, farbige Marker = Ereignisse
(gelb Person, blau Fahrzeug, grün Tier). Ziehen oder scrollen verschiebt die Zeit,
Strg + Mausrad bzw. +/− zoomt, Klick auf einen Marker springt zum Ereignis.
Abspielen mit 1×–16×, ⏮/⏭ springt zum vorigen/nächsten Ereignis, „Ausschnitt“ lädt die Stelle als MP4.
Tastatur: Leertaste = Play/Pause, ←/→ = 5 s (mit Shift 60 s).

### Mehrere Kameras gleichzeitig

Im Verlauf **„⊞ Mehrere“** antippen und bis zu vier Kameras wählen: Sie laufen **synchron** zur Hauptkamera
(gleiche Uhrzeit, auch beim Spulen, Springen und mit 2×–16×). Die Hauptkamera bestimmt Zeitachse und Ereignisliste;
eine andere Kachel antippen macht sie zur Hauptkamera – praktisch, um jemandem ums Haus zu folgen.

## Speicherort: lokal oder Netzwerkfestplatte

**Einstellungen → Aufnahme & Speicher → Speicherort**: Lokal, Netzwerkfestplatte (SMB, z. B. Synology),
NFS oder ein Ordner, der auf dem Host eingebunden ist. „Verbindung testen“ prüft Anmeldung und Schreibrechte.
Datenbank, Snapshots und Gesichter bleiben immer lokal. Fällt das NAS aus, schreibt CamSpire lokal weiter und
verbindet sich automatisch neu.

* Der Container braucht dafür `cap_add: SYS_ADMIN` (steht in `docker-compose.yml`).
* Meldet der Test „Kernelmodul fehlt“: einmalig auf dem Server `sudo modprobe cifs`
  (dauerhaft: `echo cifs | sudo tee /etc/modules-load.d/cifs.conf`).
* Läuft Docker in einer **unprivilegierten Proxmox-LXC**, klappt Einbinden im Container nicht –
  dann die Freigabe auf dem Proxmox-Host einbinden, per Bind-Mount in die LXC geben, in `docker-compose.yml`
  als Volume (z. B. `- /mnt/nas:/nas`) eintragen und als Ziel „Ordner“ `/nas` wählen.

## Aufnahme & Speicherdauer

* Modus global oder **pro Kamera**: nur Ereignisse, Daueraufnahme oder aus.
* **Speicherdauer** getrennt für Ereignisse und Daueraufnahme (global und pro Kamera überschreibbar).
  Bei Daueraufnahme bleiben die Abschnitte mit Ereignissen so lange wie Ereignisse, der Rest wird früher gelöscht.
* Harte Obergrenze in GB – die ältesten Aufnahmen werden zuerst gelöscht.

## Einstellungen in der Oberfläche

Alles lässt sich unter **Einstellungen** eintragen – Änderungen wirken sofort, ohne Container-Neustart.
Neu gestartet wird nur, was betroffen ist (z. B. nur die geänderte Kamera).

* **Kameras:** Hersteller-Vorlagen (Hikvision, Dahua, Reolink, Tapo, Axis, Foscam, Uniview, ONVIF) erzeugen die
  RTSP-Adressen aus IP/Benutzer/Passwort. „Testen“ zeigt Codec, Auflösung, fps und ein Vorschaubild.
* **Zonen & Masken** werden direkt ins Kamerabild geklickt (Punkte ziehen, Doppelklick löscht).
* **Kamerasuche** findet Kameras im Netzwerk auf drei Wegen: ONVIF-Rundruf (WS-Discovery per Multicast), dieselbe
  Anfrage direkt an jede Adresse (UDP 3702) und ein Scan der üblichen ONVIF-Ports (80, 8000, 8080, 8899, 2020, 5000,
  81, 82, 85, 88, 888, 8001, 8081, 8088, 8999, 9000, 10080, 6688, 7080, 1018, 18080, 443, 8443) mit echter
  ONVIF-Prüfung. Geräte mit offenem RTSP-Port (554, 8554, 10554, 5543) ohne ONVIF-Antwort werden extra gelistet.
  Das geht auch ohne Host-Netzwerk; das Netz wird automatisch erkannt (Netzwerk-Schnittstellen, WebRTC-Adresse,
  vorhandene Kameras, `CAMSPIRE_LAN` in `.env`) oder im Suchdialog eingetragen, z. B. `192.168.1.0/24`.
* **Erkennung, Gesichter, Aufnahme & Speicher, Home Assistant (mit Verbindungstest), Zugang & WebRTC.**
* Gespeichert wird in `config/config.yml` (vorheriger Stand als `config.yml.bak`), Export/Import oben rechts.
  Die Datei kann weiterhin per Hand bearbeitet werden – dann den Container neu starten.

Beim Start im Log prüfen:

```
Objekterkennung: yolo.onnx auf CUDAExecutionProvider (…)
[einfahrt] Erkennung mit 1280x720 @ 5 fps (NVDEC)
```

Steht dort `CPUExecutionProvider`, sieht der Container die GPU nicht (Toolkit/`deploy`-Block prüfen).

### Modellgröße wählen

In `docker-compose.yml` → `YOLO_MODEL`:

| Modell | VRAM | Zeit/Bild (Mittelklasse-GPU) | Wann |
|---|---|---|---|
| `yolo11n` | ~150 MB | ~2 ms | viele Kameras, kleine GPU |
| `yolo11s` | ~250 MB | ~3 ms | viele Kameras, mittlere GPU |
| `yolo11m` *(Standard)* | ~500 MB | ~6 ms | deutlich weniger Verwechslungen (Person/Tier, Gegenstände) |

Danach `docker compose build && docker compose up -d`.

## Kameras einrichten

* **Substream für die Erkennung**, Hauptstream für Aufnahme und Vollbild – so ist die Last minimal.
* **Für Gesichter** sollte der Erkennungsstream mind. 720p haben (oder `detect.stream: main` setzen,
  das wird automatisch auf max. 1920 px verkleinert). Gesichter brauchen ~40 px Breite.
* **I-Frame-Intervall** an der Kamera auf 1 s stellen (= Bildrate, z. B. 25 bei 25 fps) und „H.264+/H.265+/Smart Codec“
  ausschalten. Dann startet das Vollbild-Live sofort und der Vorlauf beginnt exakt. Unter **Einstellungen → System** steht pro Kamera
  der gemessene Keyframe-Abstand (rot = zu groß).
* Das **Live-Raster** nutzt einen vorgewärmten H.264-Schnellstart-Stream (vom Substream, auf der GPU umgewandelt,
  Keyframe alle 12 Bilder) – das Bild steht dadurch in unter einer Sekunde, egal wie die Kamera eingestellt ist.
  Pro Kamera abschaltbar unter „Live-Bild“.
* **Zonen und Masken** sind normierte Koordinaten (0–1). Die KI-Ansicht im Live-Bild (Knopf „KI“) zeigt
  Zonen, Masken, Bewegungsbereiche und Erkennungsrahmen – ideal zum Feinjustieren.
* `require_zone: true` → Ereignisse nur, wenn das Objekt in einer Zone war (z. B. Gehweg ignorieren).
* **Fehlalarme** (Türknauf, Jacke, Statue als „Person“): Ereignisse entstehen standardmäßig nur noch, wenn sich das
  Objekt **bewegt** hat. Bleibt trotzdem etwas hängen: im Ereignis auf **„Fehlalarm“** – CamSpire ignoriert dieses
  Objekt ab sofort an genau dieser Stelle (rückgängig unter Kamera → Ignorierte Stellen).

## Zonen, Linien & Verweilen

Im Kamera-Editor unter **Zonen, Linien & Masken**:

* **Zone**: Bereich (z. B. „tor“). Optional **„Verweilen melden nach … s“**: bleibt ein Objekt so lange in der
  Zone (Herumlungern), gibt es eine eigene Meldung. Unbewegte Dinge (Türknauf, Statue) lösen das nicht aus.
* **Linie** (Stolperdraht): zwei Punkte A und B. Gemeldet wird das **Überqueren**, wahlweise in beide Richtungen
  oder nur in bzw. gegen Pfeilrichtung (z. B. nur „rein aufs Grundstück“). Objektarten lassen sich einschränken.
* **Nur Ereignisse in Zonen**: Objekte außerhalb aller Zonen, die auch keine Linie überqueren, lösen nichts aus.

## Privatsphäre-Masken

Im Kamera-Editor unter **Zonen, Linien & Masken** → **„+ Privatsphäre“**: Der Bereich wird **schwarz** – im
Live-Bild, in allen Aufnahmen, Snapshots, Ereignisbildern und im RTSP-Restream für Home Assistant (z. B.
Nachbargrundstück, Gehweg, Fenster gegenüber). Anders als „Maske“ (blendet nur die Erkennung aus) verlässt der
Bereich die Kamera-Pipeline nie ungeschwärzt.

Technik: go2rtc holt den Originalstream als `<kamera>_raw`, CamSpire brennt die Flächen per ffmpeg ein und kodiert
auf der Grafikkarte (NVENC) neu; alles andere nutzt nur den geschwärzten Stream. Kostet pro Kamera etwas
GPU-Leistung. Der Rohstream ist über die Oberfläche für niemanden abrufbar – über den RTSP-Port (8554) im lokalen
Netz aber schon; den Port deshalb nicht ins Internet freigeben.

## Sabotage-Erkennung

Meldet per Push, als Ereignis und in Home Assistant (`binary_sensor …_sabotage`), wenn eine Kamera blind ist:

* **verdeckt / zugesprüht / dunkel** – Bild plötzlich fast einfarbig (langsame Dämmerung zählt nicht)
* **unscharf** – Schärfe weit unter dem gelernten Normalwert (Linse beschlagen, verschmiert)
* **verdreht oder zugestellt** – Szene passt nicht mehr zur gelernten Ansicht (nach 1 Minute wird die neue Ansicht übernommen)
* **offline** – Kamera liefert keine Bilder · **Aufnahme-Lücke** – Aufnahme schreibt keine Segmente mehr

Die ersten 2 Minuten nach dem Start lernt CamSpire die Szene. Einstellungen unter *Erkennung → Sabotage-Erkennung*,
pro Kamera im Kamera-Editor abschaltbar. Den aktuellen Stand zeigt **Einstellungen → System**.

## Geräusch-Erkennung

Kameras mit Mikrofon hören auf **Glasbruch, Rauchmelder, Hundegebell, Schreie, Sirenen, Babyweinen, Knall,
Autoalarm, Klingelton und Klopfen** (KI-Modell PANNs/AudioSet auf der Grafikkarte). Pro Kamera im Kamera-Editor
unter *Sabotage & Geräusche* auswählen. Erkannte Geräusche werden zu Ereignissen mit Bild und Clip, in Home Assistant
gibt es eine Ereignis-Entität „Geräusch“. **Rauchmelder** und **Glasbruch** melden sich auch in Ruhezeiten,
Rauchmelder auch unscharf. Empfindlichkeit unter *Erkennung → Geräusch-Erkennung*.

## KI-Beschreibung (lokales Sprachmodell)

Ein Bild-Sprachmodell auf deinem Server beschreibt jedes Ereignis in einem Satz („Paketbote in gelber Jacke legt einen
Karton vor die Tür“). Die Beschreibung steht am Ereignis, ist über die Suche auffindbar, geht an Home Assistant
(`sensor …_letzte_ki_beschreibung`) und ersetzt still die Push-Meldung. Es geht nichts ins Internet.

Am einfachsten mit [Ollama](https://ollama.com) – auf demselben Server mit GPU:

```bash
docker run -d --gpus all --name ollama -p 11434:11434 -v ollama:/root/.ollama --restart unless-stopped ollama/ollama
docker exec ollama ollama pull qwen2.5vl:7b      # oder gemma3:12b, llava:13b …
```

Dann unter *Einstellungen → Erkennung → KI-Beschreibung* die Adresse (z. B. `http://10.0.5.146:11434`) eintragen,
„Modelle laden“, Modell wählen und **„Mit aktuellem Kamerabild testen“**. Auch OpenAI-kompatible Server
(LM Studio, vLLM, LocalAI) gehen.

**Erkennung prüfen:** Jede neue Erkennung wird zusätzlich als Bildausschnitt an das Modell gegeben („Was ist hier
zu sehen?“). Sieht es nichts (Schatten, Türknauf, Spiegelung), wird das Ereignis als *KI: Fehlalarm?* markiert,
abgeblendet, ohne Beschreibung und ohne Push-Meldung. Erkennt es etwas anderes (Person statt Hund), wird das
Ereignis umbenannt. Mit *Push erst nach Prüfung* kommt die Meldung 1–3 s später, dafür ohne Fehlalarme (höchstens
10 s Wartezeit, dann wird ungeprüft gemeldet). Schon kleine Modelle wie `qwen3-vl:2b-instruct` reichen dafür.

## Tageszusammenfassung

Jeden Abend (Standard 23:30) entsteht ein kurzer Clip „Was war los am …?“ mit den Höhepunkten aller Ereignisse –
Titelkarte, je Ereignis ein paar Sekunden mit Uhrzeit, Kamera und ggf. KI-Beschreibung. Wichtiges (Klingel, Pakete,
Sabotage, Geräusche, bekannte Personen) kommt zuerst. Ansehen unter **Ereignisse → „Tag im Überblick“**, dort lässt
sich auch jeder andere Tag erstellen. Einstellungen unter *Erkennung → Tageszusammenfassung*.

## Scharf / unscharf & Benachrichtigungsregeln

Das **Schild-Symbol** (links unten bzw. am Handy oben rechts) schaltet CamSpire scharf oder unscharf.
Unter *Einstellungen → Alarm & Kennzeichen* wählst du den Modus: **Immer scharf**, **Per Schalter** oder
**Nach Zeitplan** (z. B. Mo–So 22–6 Uhr, Mo–Fr 8–17 Uhr). In Home Assistant gibt es dafür `switch.camspire_nvr_scharf`,
z. B. automatisch scharf, wenn niemand zu Hause ist.

Pro Gerät (*Mein Konto → Benachrichtigungen*) stellst du ein, was ankommt: Kameras, Objektarten, Gesichter
(alle/unbekannte/bekannte), Kennzeichen (alle/unbekannte/bekannte), **nur wenn scharf**, **nur in bestimmten
Zonen/Linien**, Meldungen für Linie/Verweilen, Pause und Ruhezeit. Erkennung, Aufnahme und Home Assistant laufen
unabhängig davon immer.

**Push mit Clip**: Jede Meldung hat zwei Knöpfe. **▶ Clip ansehen** öffnet das Ereignis und spielt die Aufnahme sofort
ab, **🔕 1 Std. stumm** schaltet dieses Gerät eine Stunde stumm (ohne die App zu öffnen). Überquert ein Objekt
später eine Linie, wird die Meldung durch „… überquert …“ ersetzt statt eine zweite zu schicken.

## Kennzeichenerkennung

Im Kamera-Editor **Kennzeichenerkennung** einschalten. Bei Fahrzeugen sucht CamSpire das Nummernschild
(Detektor auf der GPU) und liest es (europäisches Texterkennungs-Modell) mehrfach – erst wenn die Lesungen
übereinstimmen, gilt das Kennzeichen. Für eine gute Lesung holt CamSpire das Bild aus dem Hauptstream.
Unter *Alarm & Kennzeichen* trägst du **bekannte Kennzeichen** mit Namen ein (1 Zeichen Toleranz) – dann heißt es
„Papa – Einfahrt“ statt „Auto“. In Home Assistant: `sensor.camspire_<kamera>_letztes_kennzeichen` mit Attributen
`name`, `known`, `score`. Am besten klappt es mit einer Kamera, die die Einfahrt nah und frontal sieht.

## Freitextsuche

Oben auf der Seite **Ereignisse** einfach beschreiben, was du suchst: „roter Transporter“, „Person mit Rucksack“,
„Hund im Garten“, „Paketbote“ – auf Deutsch. Jedes Ereignisbild bekommt dafür einmal eine KI-Beschreibung (CLIP,
auf der GPU), ältere Ereignisse werden nach dem Update im Hintergrund nacherfasst. Namen erkannter Personen und
Kennzeichen findet die Suche ebenfalls. Abschaltbar unter *Einstellungen → Erkennung*.

## Paket-Erkennung

Im Kamera-Editor eine Zone um die Fläche vor der Tür legen und **„Paket-Zone“** einschalten. CamSpire merkt sich, wie
die leere Fläche aussieht. Nachdem ein Zusteller (Person/Fahrzeug) da war, wird verglichen: Liegt dort etwas Neues,
entscheidet die KI-Bildbeschreibung, ob es ein Paket, ein Karton oder eine Tüte ist. Das ergibt die Meldung
**📦 Paket abgelegt**. Wird es wieder weggenommen, gibt es **📦 Paket weggenommen**, wenn möglich mit erkanntem Gesicht.
Langsame Lichtwechsel lernt CamSpire mit. Voraussetzung ist die **Freitextsuche** (Einstellungen → Erkennung), weil
sie dasselbe KI-Modell nutzt. In Home Assistant: `binary_sensor.…_paket_in_<zone>` und ein `event`.

## Türklingel

Im Kamera-Editor **„Ist eine Türklingel“** einschalten. Ausgelöst wird das Klingeln über einen dieser Wege:
* aus **Home Assistant** (Reolink, Ring, Doorbird, Aqara … sind dort meist schon vorhanden) mit der Automation
  „Klingel gedrückt“ → `camspire.ring` (Integration) oder `mqtt.publish` auf `camspire/<kamera>/ring`
* per **HTTP**: `GET/POST https://<camspire>/api/cameras/<kamera>/ring?token=csp_…` (Shelly, Node-RED, Klingeltaster)
* per **MQTT**: beliebige Nachricht auf `camspire/<kamera>/ring`

Dann passiert Folgendes:
* Ist die App offen, erscheint sofort das **Live-Bild als Vollbild** mit Gong.
* Alle Geräte bekommen eine **Push-Meldung**, auch wenn unscharf geschaltet ist. Sie bleibt stehen, bis man sie
  wegwischt, vibriert länger und öffnet beim Antippen direkt das Live-Bild.
* Ein Ereignis „Klingel“ mit Bild und Aufnahme wird angelegt.

Hinweis: Ein Vollbild über dem Sperrbildschirm wie bei einem Anruf gibt es nur mit der Android-App und
Firebase-Push (siehe „Benachrichtigungen in der App“). Im Browser ist die Meldung so laut und dauerhaft wie möglich.

## PTZ (schwenken, neigen, zoomen)

**Verfolgen:** CamSpire hält ein sich bewegendes Objekt fließend in der Bildmitte. Die Geschwindigkeit wird
zehnmal pro Sekunde nachgeregelt – aus der Abweichung von der Mitte und dem Tempo des Objekts, vorausberechnet um die
Bildverzögerung (die Kamera fährt dorthin, wo das Objekt gleich sein wird, statt hinterherzuhinken oder zu pendeln).
Bei jedem Bild misst CamSpire am Hintergrund, wie weit sich die Kamera bewegt hat. Daraus lernt es laufend das
Schwenk-Tempo, die echte Verzögerung und ob eine Achse falsch herum reagiert (dann wird sie automatisch umgekehrt).
Das Ziel wird über die KI-Erkennung geführt (auch mit schwächeren Treffern, z. B. nachts im IR-Bild) und – wenn die
KI es kurz verliert – über die Bewegung an der erwarteten Stelle, bei der die Eigenbewegung der Kamera herausgerechnet
ist. Optional folgt die Kamera auch reiner Bewegung ohne erkanntes Objekt (*Auch reine Bewegung verfolgen*).
Viele günstige Kameras (z. B. CamHi/SV3C) haben vertauschte Richtungen: im Kamera-Editor unter PTZ einmal
**„Richtung prüfen“** und speichern.

**Sicherungen:** Jeder Fahrbefehl trägt eine Zeitbegrenzung (die Kamera stoppt nach 1,5 s selbst, falls ein Stopp
verloren geht), Befehle werden gedrosselt (höchstens ~2,5 pro Sekunde – manche Kameras sperren sonst die Anmeldung),
ein Stopp wird bis zu viermal wiederholt. Lehnt die Kamera Befehle ab, fährt sie zu lange in eine Richtung oder
scheint sie falsch herum zu reagieren, hält CamSpire sofort an und pausiert das Verfolgen.


Im Kamera-Editor **„PTZ über ONVIF“** einschalten und den ONVIF-Port eintragen (oft 80, 8000, 8080, bei Tapo 2020).
Adresse und Zugangsdaten kommen aus der Stream-Adresse, wenn die Felder leer bleiben. Mit **„Verbindung testen“** prüfen.
In der Großansicht der Kamera gibt es dann:
* ein **Steuerkreuz**: gedrückt halten bewegt die Kamera, loslassen stoppt sie
* **Zoom** sowie **Presets** anfahren und speichern
* **Verfolgen**: Die Kamera schwenkt erkannten Personen (oder Autos, Tieren) nach und fährt nach einer einstellbaren
  Zeit zur **Ausgangsposition** zurück. Wer manuell steuert, pausiert das Verfolgen für 15 Sekunden.

Zonen, Linien und Masken beziehen sich auf das Bild. Bei schwenkenden Kameras gelten sie deshalb nur in der
Ausgangsposition.

## Geschützte Ereignisse & Archiv

Im Ereignis auf **„Schützen“** tippen. Clip und Bild werden dann nie automatisch gelöscht, auch nicht von der
Speicher-Obergrenze, und lassen sich auch nicht versehentlich löschen. Unter *Einstellungen → Aufnahme & Speicher →
Geschützte Ereignisse* lässt sich zusätzlich eine **Kopie (MP4 + JPG)** anlegen:
* auf der **Netzwerkfestplatte**, also auf derselben Freigabe wie die Aufnahmen, im Unterordner `camspire-archiv`
* in einem **Ordner** im Container (Volume in `docker-compose.yml`, z. B. `- /mnt/usb/archiv:/archive`)
* in der **Cloud per WebDAV**: Nextcloud (`https://cloud…/remote.php/dav/files/NAME/`), Synology WebDAV, MagentaCLOUD …

Ein **automatischer Schutz** ist für Klingeln, Pakete, Linienüberquerungen und Verweilen einstellbar. Mit dem Filter
**„Geschützt“** in den Ereignissen erscheinen alle geschützten Ereignisse.

## Gesichtserkennung – so lernt sie

1. Unbekannte Gesichter landen unter **Gesichter → Unbekannt**, ähnliche werden automatisch gruppiert.
2. Gruppe einmal benennen (oder einer bestehenden Person zuordnen) → alle Bilder werden zur Referenz.
3. Ab dann erkennt CamSpire die Person. Bei sicheren Treffern mit **neuem** Blickwinkel/Licht lernt es selbst weitere
   Referenzen dazu (im UI mit „Auto“ markiert, max. 40 pro Person – die redundantesten fliegen zuerst raus).
4. Falsch erkannt? Im Ereignis den richtigen Namen eintragen oder „Niemand davon“ → falsch gelernte Bilder
   werden sofort entfernt.
5. Alternativ: Person anlegen und 3–5 Fotos hochladen.

Stellschrauben in `faces:` – `recognition_threshold` höher = weniger Verwechslungen, aber öfter „unbekannt“.

> Hinweis: Wenn Kameras öffentlichen Raum oder Nachbargrundstücke erfassen, ist Gesichtserkennung dort rechtlich
> heikel (DSGVO). Mit `faces: false` pro Kamera und Masken lässt sich das gezielt ausschließen.

## Live-Ansicht: Raster

Oben rechts auf der Live-Seite **„Raster“** (gilt pro Gerät):

- **Automatisch** – wählt Spalten und Reihen so, dass die Bilder am größten werden und die ganze Fläche genutzt wird
- **Vorlagen** – 1, 2 nebeneinander, 2×2, 3×2, 3×3, 4×3, 4×4, 1 groß + 2/3/5/7, 2 groß + 4
- **Eigenes Raster** – Spalten und Reihen (je 1–6) und Größe der großen Kachel frei wählen
- **Bild füllt die Kachel** – schneidet den Rand ab statt schwarzer Balken
- **Kameras anordnen / ausblenden** – Reihenfolge mit ◀ ▶ ändern, einzelne Kameras ausblenden

Die erste Kamera in der Reihenfolge bekommt bei den „groß“-Vorlagen die große Kachel.

## Trainingsdaten

*Einstellungen → Trainingsdaten* (nur Admin): Bilder deiner Kameras sammeln und alle Objekte darauf richtig
einrahmen – als Grundlage, um das Erkennungsmodell gezielt auf deine Kameras nachzutrainieren.

- **Bilder hinzufügen:** im Ereignis-Fenster „＋ Zum Training“ oder oben „+ Aktuelles Kamerabild“. Die Erkennung
  schlägt Rahmen vor (gestrichelt) – prüfen, korrigieren, Fehlendes ergänzen.
- **Bezeichnungen:** alle 80 Objekte, die das Modell kennt (Rucksack, Ball, Koffer, Topfpflanze …), plus eigene wie
  „Briefkasten“ oder „Spielzeugauto“ – anlegen, umbenennen, zusammenführen. Ein Balken zeigt, ob genug Beispiele da sind
  (bekannte Objekte ab ~50, eigene ab ~150). Im Editor: Schnellauswahl, Suche mit **L**, Tasten **1–9**.
- **Fehlalarm:** Rahmen auf etwas, das fälschlich erkannt wurde (Türknauf, Schatten) – lehrt das Modell, dass dort nichts ist.
- **Schwierig:** kaum erkennbare Objekte markieren.
- **Bestätigen:** nur bestätigte Bilder kommen in den Export. Bilder ohne Rahmen sind ausdrücklich erwünscht (Hintergrund).
- **Tastenkürzel:** `W` neuer Rahmen · `Entf` löschen · `Tab` nächster Rahmen · `S`/`Shift+S` Bezeichnung ·
  `D` schwierig · `X` Fehlalarm · Pfeile verschieben, `Shift`+Pfeile Größe · `F` nur gewählten Rahmen ·
  `Leertaste` bestätigen & weiter · `Esc` Auswahl aufheben.
- **Export:** „⬇ Datensatz (YOLO)“ – Bilder, Rahmen und `data.yaml`, direkt nutzbar zum Nachtrainieren.

## System, Sicherung & Darstellung

*Einstellungen → System* (nur Admin):

- **Kameras neu laden** – baut alle Kamera-Verbindungen neu auf (hilft bei hängendem Bild)
- **CamSpire neu starten**
- **Komplett-Sicherung** – Einstellungen, Kameras, Zonen, Benutzer, Gesichter, Kennzeichen und Ereignis-Liste
  als eine ZIP-Datei (ohne Videos); **Sicherung einspielen** stellt alles wieder her
- **Protokoll** – live, filterbar nach Stufe und Suchbegriff, als Datei herunterladbar
- **Werkseinstellungen** – alles zurücksetzen (Aufnahmen wahlweise behalten), Bestätigung per Eingabe

*Einstellungen → Darstellung* (pro Gerät): **Sprache** (Deutsch, English) und **Design**. Jedes Design ändert
nicht nur Farben, sondern auch Formen, Rahmen, Schrift, Navigation, Bedienelemente und Symbole:

| Design | Kennzeichen |
|---|---|
| CamSpire | Standard: Türkis/Indigo, abgerundete Karten |
| Eisbonbon | Frostglas mit Kristall-Verlaufsrahmen, Schneeglitzer, leuchtende Symbole |
| iOS (Glas) | durchscheinende Glasflächen, große Titel, Pillen-Knöpfe, grüne iOS-Schalter, gefüllte Symbole |
| macOS | Fenster-Look mit Ampel-Punkten, Seitenleiste, kleine Bezel-Knöpfe, Titelleiste |
| Google (Material) | Navigationsleiste mit Pillen-Markierung, Flächen statt Rahmen, Material-Schalter und -Chips, eigene Symbole |
| Matrix | Terminal: Schreibmaschinenschrift, Zeichenregen, Scanlines, eckige gestrichelte Rahmen, `[KNÖPFE]` |
| Hoher Kontrast | Schwarz/Weiß/Gelb, dicke Rahmen, größere Schrift, deutliche Fokus-Markierung |

## Handbuch

*Einstellungen → Handbuch* (für alle Benutzer): ausführliche Anleitung zu jeder Seite und jeder Einstellung,
mit Fehlerbehebung, Glossar und Tastenkürzeln. Die **Suche** oben findet Abschnitte auch mit Umlaut-Varianten,
Grundformen und Synonymen („Push“ findet „Benachrichtigung“) und markiert die Treffer im Text. Der Knopf **„Hilfe“**
oben in den Einstellungen öffnet das passende Kapitel, Direktlinks gehen über `#/handbuch/<kapitel>/<abschnitt>`.

## Home Assistant

### Home-Assistant-Integration (HACS)

Die Integration bindet CamSpire ohne MQTT ein und bringt mehr mit als MQTT:

1. HACS → ⋮ → **Benutzerdefinierte Repositories** → `https://github.com/rhineworks-code/CamSpire-NVR`, Typ **Integration**
   → hinzufügen → „CamSpire NVR“ installieren → Home Assistant neu starten.
2. *Einstellungen → Geräte & Dienste → Integration hinzufügen → CamSpire NVR*: Adresse (z. B. `http://192.168.1.20:5080`)
   und ein **API-Token** (CamSpire → Mein Konto → API-Tokens, am besten von einem Admin) eintragen.
3. Unter *Konfigurieren* den **RTSP-Port** eintragen, den `docker-compose.yml` freigibt (Standard 8554, z. B. 8564 wenn belegt).

Das bringt die Integration mit:

| | |
|---|---|
| `camera.camspire_<kamera>` | Live-Bild über CamSpires RTSP (belastet die Kamera nicht), Standbild |
| `binary_sensor` | Person / Fahrzeug / Tier erkannt, Paket liegt da |
| `sensor` | **„<Name> zuletzt gesehen“ je angelernter Person** (Zeitpunkt + Kamera), letztes Ereignis je Kamera, Ereignisse heute |
| `switch` | Scharf, Erkennung je Kamera, automatisch verfolgen (PTZ) |
| `event` | Ereignis je Kamera (person/vehicle/animal/package/package_taken), **Klingel** (Gerätetyp Türklingel) |
| Medien | *Medien → CamSpire*: Kameras → Tage → alle Clips mit Vorschaubild, plus „Geschützte Ereignisse“ |
| HA-Ereignis | `camspire_event` mit `camera`, `type`, `name`, `plate`, `event_id`, für Automationen |
| Dienste | `camspire.ring`, `camspire.protect_event`, `camspire.export_event` (MP4 nach `/media/camspire`), `camspire.ptz_preset`, `camspire.arm` |

### Lovelace-Karte

Die Integration registriert die Karte automatisch, sie erscheint als **„CamSpire“** in der Kartenauswahl:

```yaml
type: custom:camspire-card
camera: camera.camspire_einfahrt
hours: 24      # Länge der Zeitachse
events: 6      # Vorschaubilder darunter (0 = aus)
```

Die Karte zeigt oben das Live-Bild, darunter eine **Mini-Zeitachse** der letzten Stunden mit farbigen Ereignissen
(Vorschau beim Überfahren, Klick spielt den Clip ab) und die letzten Ereignisse als Vorschaubilder.

### Beispiel: Klingel aus Home Assistant

```yaml
alias: Klingel an CamSpire weitergeben
triggers:
  - trigger: state
    entity_id: binary_sensor.reolink_doorbell_besucher
    to: "on"
actions:
  - action: camspire.ring
    data:
      camera: camera.camspire_haustur
```

### MQTT (automatisch)

`mqtt.enabled: true` setzen – CamSpire legt per Discovery pro Kamera ein Gerät **„CamSpire &lt;Kamera&gt;“** an:

| Entität | Beispiel |
|---|---|
| `binary_sensor` Person/Fahrzeug/Tier erkannt | `binary_sensor.camspire_einfahrt_person_erkannt` |
| `binary_sensor` pro Zone | `binary_sensor.camspire_einfahrt_person_in_einfahrt` |
| `sensor` Anzahl | `sensor.camspire_einfahrt_anzahl_person` |
| `sensor` Erkanntes Gesicht (+ Attribute) | `sensor.camspire_einfahrt_erkanntes_gesicht` |
| `camera` letzter Snapshot pro Gruppe | `camera.camspire_einfahrt_letzte_person` |
| `switch` Erkennung an/aus | `switch.camspire_einfahrt_erkennung` |
| `event` Linie überquert (`person`/`vehicle`/`animal`) | `event.camspire_einfahrt_linie_strasse` |
| `event` Verweilen in Zone | `event.camspire_einfahrt_verweilen_in_tor` |
| `sensor` Letztes Kennzeichen (+ Name, bekannt) | `sensor.camspire_einfahrt_letztes_kennzeichen` |
| `switch` Scharf (Gerät „CamSpire NVR“) | `switch.camspire_nvr_scharf` |
| `event` Klingel | `event.camspire_haustur_klingel` |
| `binary_sensor` / `event` Paket je Paket-Zone | `binary_sensor.camspire_haustur_paket_in_tuer` |

Jedes Ereignis kommt außerdem als JSON auf `camspire/events` (`type`: `new` / `update` / `end`).

### Live-Bild in HA

CamSpire stellt jeden Stream per RTSP bereit – die Kamera wird dadurch nicht zusätzlich belastet:

* **Generische Kamera**: Stream `rtsp://SERVER:8554/einfahrt`, Standbild
  `http://SERVER:5080/api/cameras/einfahrt/latest.jpg?boxes=0`
* oder die *WebRTC Camera*-Karte mit `url: rtsp://SERVER:8554/einfahrt_sub`

### Blueprint: Benachrichtigungen aufs Handy

Fertige Automation-Vorlage (deutsch) für Meldungen über die Home-Assistant-App – mit Bild, Knöpfen und Filtern:

[![Blueprint importieren](https://my.home-assistant.io/badges/blueprint_import.svg)](https://my.home-assistant.io/redirect/blueprint_import/?blueprint_url=https%3A%2F%2Fgithub.com%2Frhineworks-code%2FCamSpire-NVR%2Fblob%2Fmain%2Fblueprints%2Fautomation%2Fcamspire%2Fbenachrichtigungen.yaml)

oder unter *Einstellungen → Automationen & Szenen → Blueprints → Blueprint importieren* die Adresse
`https://github.com/rhineworks-code/CamSpire-NVR/blob/main/blueprints/automation/camspire/benachrichtigungen.yaml`.

* **Filter:** Kameras, Objektarten (auch Klingel, Pakete, Geräusche, Sabotage), Zonen, Gesichter (nur Unbekannte/Bekannte,
  bestimmte Personen nie), Scharf-Schalter, Anwesenheit, Zeitfenster, zusätzlicher Zustand, Pause zwischen Meldungen
* **Meldung:** Titel und Text frei (Jinja mit `objekt`, `kamera_name`, `name`, `zonen_text`, `beschreibung`, `kennzeichen`,
  `uhrzeit`), Schnappschuss oder Ausschnitt als Bild, Knöpfe *Clip ansehen*, *Live*, *Stumm schalten*
* **Wird still ergänzt**, sobald Gesicht, Kennzeichen oder KI-Beschreibung da sind; wird eine ausgeschlossene Person erkannt,
  verschwindet die Meldung wieder
* **Handy:** Android-Kanal, Farbe, Gruppierung je Kamera; Klingel/Rauchmelder/Glasbruch als zeitkritisch (iPhone)
* Benötigt MQTT und einen API-Token (für Bild und Clip auf dem Handy)

### Beispiel-Automation

```yaml
alias: Unbekannte Person nachts an der Einfahrt
trigger:
  - platform: mqtt
    topic: camspire/events
condition:
  - "{{ trigger.payload_json.type == 'end' }}"
  - "{{ trigger.payload_json.label == 'person' }}"
  - "{{ trigger.payload_json.sub_label is none }}"
  - "{{ 'einfahrt' in trigger.payload_json.zones }}"
  - condition: time
    after: "22:00:00"
    before: "06:00:00"
action:
  - service: notify.mobile_app_handy
    data:
      title: "Unbekannte Person an der Einfahrt"
      message: "{{ now().strftime('%H:%M') }} Uhr"
      data:
        image: "/api/camera_proxy/camera.camspire_einfahrt_letzte_person"
```

## Aufbau

```
Kamera ──RTSP──► go2rtc ──┬──► ffmpeg (NVDEC) ► Bewegung ► YOLO (CUDA) ► Tracker ► Ereignisse ► MQTT/UI
                          │                                                   └─► Gesichter (SCRFD+ArcFace)
                          ├──► ffmpeg -c copy ► RAM-Segmente ──(bei Ereignis)──► MP4-Clip auf Platte
                          ├──► WebRTC/MSE ► Browser
                          └──► RTSP :8554 ► Home Assistant
```

| Pfad | Inhalt |
|---|---|
| `config/config.yml` | Konfiguration |
| `media/clips/<kamera>/<tag>/` | Ereignis-Clips (MP4) |
| `media/snapshots/…` | bestes Bild + Vorschau pro Ereignis |
| `media/faces/` | Gesichts-Referenzen (112×112) |
| `media/recordings/` | nur bei `record.mode: continuous` |
| `media/camspire.db` | SQLite (Ereignisse, Personen, Embeddings) |

## API (Auszug)

| | |
|---|---|
| `GET /api/events?camera=&grp=person&person=Max` | Ereignisse filtern |
| `GET /api/cameras/<id>/latest.jpg?boxes=1` | aktuelles Bild mit Erkennungsrahmen |
| `GET /api/cameras/<id>/export.mp4?start=&end=` | Export aus Daueraufnahme |
| `POST /api/cameras/<id>/detect {"enabled": false}` | Erkennung pausieren |
| `GET /api/stats` | GPU, Inferenzzeit, fps, Speicher |
| `GET /api/search?q=roter+Transporter` | Freitextsuche |
| `GET/PUT /api/alarm {"armed": true}` | scharf/unscharf |
| `GET /api/events?plate=BNAB` | Ereignisse nach Kennzeichen |
| `GET/POST /api/cameras/<id>/ring` | Türklingel auslösen |
| `POST /api/events/<id>/protect {"protected": true}` | Ereignis schützen |
| `POST /api/cameras/<id>/ptz/move {"pan":0.5,"tilt":0,"zoom":0}` | PTZ bewegen (`/stop`, `/goto`, `/presets`) |

Vollständig unter `/api/docs`.

## Arbeitsspeicher begrenzen

Damit CamSpire nie den ganzen Rechner volllaufen lässt, gibt es eine Obergrenze: `CAMSPIRE_MEM_LIMIT=6g` in der
`.env`, danach `docker compose up -d`. Der Installer setzt sie automatisch (Linux ca. 60 % des Arbeitsspeichers,
Windows 80 % dessen, was Docker Desktop hat). Unterhalb der Grenze räumt CamSpire selbst auf: ab 80 % gibt es Speicher
frei, ab 92 % leert es Warteschlangen, startet einen auffällig großen ffmpeg neu und meldet sich bei Admins.
*Einstellungen → System → Arbeitsspeicher* zeigt Belegung, Grenze und die größten Prozesse; dort lässt sich auch eine
eigene, niedrigere Grenze setzen.

## Fehlersuche

| Problem | Lösung |
|---|---|
| `CPUExecutionProvider` im Log | GPU nicht im Container: `docker run --rm --gpus all ubuntu nvidia-smi` testen |
| `NVDEC nicht nutzbar -> CPU-Dekodierung` | `NVIDIA_DRIVER_CAPABILITIES` muss `video` enthalten (ist im Image gesetzt); sonst einfach `hwaccel: none` |
| Live-Bild lädt nicht | `webrtc.candidates` auf die Server-IP setzen, Port 8555 TCP+UDP freigeben; ohne WebRTC läuft MSE über Port 5080 |
| Zu viele Fehlalarme | `objects.filters` (min_score, min_area), Masken für Bäume/Straße, `motion.threshold` erhöhen |
| Gesichter werden nicht erkannt | Erkennungsauflösung erhöhen, `faces.min_face_size` senken, mehr Referenzbilder |
| Hinter Nginx Proxy Manager | „Websockets Support“ aktivieren |
| `port is already allocated` (Port schon von einem anderen Dienst belegt) | `.env` neben `docker-compose.yml` anlegen: `CAMSPIRE_RTSP_PORT=8564` und `CAMSPIRE_WEBRTC_PORT=8565`; in den Einstellungen als WebRTC-Adresse dann `SERVER-IP:8565` eintragen |
