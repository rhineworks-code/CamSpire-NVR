# CamSpire – Webseite mit Adminbereich

Responsive Produktseite für CamSpire auf Deutsch und Englisch, mit animierten Bereichen
(KI-Vorführung, Push-Mitteilungen, Design-Wechsel, Bildschirmfoto-Galerie) und einem Adminbereich,
in dem sich **alle Texte, Bilder, Listen und Unterseiten** bearbeiten lassen.

* Läuft auf jedem PHP-Webspace (PHP **8.1 oder neuer**), keine Datenbank, keine externen Dienste,
  keine Schriften oder Skripte von fremden Servern.
* Inhalte liegen als JSON in `data/content.php` – mit einer PHP-Sperre am Anfang, damit sie über das Web nicht lesbar sind.

## Betrieb mit Docker (empfohlen)

Die Seite gibt es als fertiges Image `ghcr.io/rhineworks-code/camspire-website` (amd64 und arm64).

```bash
mkdir -p ~/camspire-web && cd ~/camspire-web
curl -fsSLO https://raw.githubusercontent.com/rhineworks-code/CamSpire-NVR/main/website/docker-compose.yml
docker compose up -d
```

Die Seite läuft danach auf Port **8088**. Im Reverse-Proxy (Nginx Proxy Manager, Traefik, Caddy …) die Domain auf
`http://<server-ip>:8088` zeigen lassen, HTTPS dort aktivieren und dann **sofort `https://deine-domain.de/admin/`**
aufrufen, um den Zugang anzulegen.

* Inhalte, Zugang und Sicherungen liegen in `./data`, hochgeladene Bilder in `./uploads` – beides bleibt bei Updates erhalten.
* Update: `docker compose pull && docker compose up -d`
* Die echte Besucher-IP wird aus `X-Forwarded-For` übernommen (Proxy im privaten Netz), HTTPS aus `X-Forwarded-Proto`.
* Selbst bauen statt Image laden: im Ordner `website/` des Repos `docker compose up -d --build`.

Nginx-Proxy-Beispiel ohne Proxy Manager:

```nginx
server {
    server_name deine-domain.de;
    client_max_body_size 12m;
    location / {
        proxy_pass http://127.0.0.1:8088;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

## Alternativ: klassischer PHP-Webspace

### Hochladen

1. Den kompletten Ordner `website/` per FTP/SFTP auf den Webspace laden (z. B. nach `htdocs/` oder in eine Subdomain).
2. Die Ordner `data/` und `uploads/` müssen für PHP **beschreibbar** sein (meist 755, bei manchen Anbietern 775).
3. Direkt danach **`https://deine-domain.de/admin/`** aufrufen und den Zugang anlegen.
   Das geht nur ein einziges Mal – danach ist die Einrichtung gesperrt.

Die Seite funktioniert sofort mit den mitgelieferten Inhalten. Gespeichert wird erst, wenn du im Adminbereich auf *Speichern* drückst.

## Adminbereich (`/admin/`)

| Bereich | Was geht |
|---|---|
| **Inhalte** | Jeder Abschnitt der Seite: Texte Deutsch/Englisch nebeneinander, an/aus schalten, Listen (Funktionen, Bilder, FAQ, Schritte …) hinzufügen, verschieben, löschen |
| **Allgemein** | Seitenname, Logo, Akzentfarben, Menü, Suchmaschinen-Text, Vorschaubild beim Teilen |
| **Unterseiten** | Impressum, Datenschutz oder beliebige weitere Seiten (`?seite=…`) |
| **Bilder** | Hochladen (JPG, PNG, WebP, GIF – animierte bleiben animiert, max. 8 MB), Pfad kopieren, löschen |
| **Sicherungen** | Vor jedem Speichern automatisch (die letzten 30), Wiederherstellen mit einem Klick, Export/Import als JSON |
| **Zugang** | Benutzername und Passwort ändern |

Tipps: `Strg`/`Cmd` + `S` speichert, Bilder wählst du bei jedem Bildfeld über *Auswählen* (dort kannst du auch direkt hochladen).
Bitte **Impressum und Datenschutz** unter *Unterseiten* mit deinen echten Angaben füllen.

**Passwort vergessen?** Per FTP `data/auth.php` löschen und `/admin/` neu aufrufen.

## Sicherheit

* Passwörter mit `password_hash` (bcrypt/Argon2), Sitzungs-Cookie `HttpOnly` + `SameSite=Strict` (+ `Secure` bei HTTPS), Abmeldung nach 2 h Untätigkeit
* CSRF-Schutz für alle Änderungen, wachsende Sperre nach 5 falschen Anmeldungen
* Uploads: nur echte Bilder (Endung, MIME-Typ und Bildinhalt werden geprüft), zufällige Dateinamen, kein SVG,
  in `uploads/` werden keine Skripte ausgeführt
* `data/` und `inc/` sind per `.htaccess` gesperrt, die Datendateien zusätzlich durch die PHP-Sperre
* Content-Security-Policy ohne fremde Quellen, Adminbereich nicht in Frames einbettbar, `noindex`

### nginx (ohne Docker)

Apache nutzt die mitgelieferten `.htaccess`-Dateien. Bei **nginx** diese Regeln in den `server`-Block übernehmen:

```nginx
location ~ ^/(data|inc)/ { deny all; }
location ~ ^/uploads/.*\.(php\d?|phtml|phar|html?|svg|js)$ { deny all; }
location ~ /\. { deny all; }
location ~* \.(webp|png|jpe?g|gif|svg|css|js)$ { expires 30d; }
location ~ \.php$ {
    include fastcgi_params;
    fastcgi_param SCRIPT_FILENAME $document_root$fastcgi_script_name;
    fastcgi_pass unix:/run/php/php8.3-fpm.sock;
}
```

## Lokal ausprobieren

```bash
cd website
php -S 127.0.0.1:8080
# Seite: http://127.0.0.1:8080/   Admin: http://127.0.0.1:8080/admin/
```

## Aufbau

```
website/
├── index.php            Seite (alle Abschnitte + Unterseiten)
├── admin/               Adminbereich (index.php, admin.css, admin.js)
├── inc/
│   ├── schema.php       Beschreibung aller bearbeitbaren Felder (daraus baut sich der Editor)
│   ├── defaults.php     Mitgelieferte Inhalte DE/EN
│   ├── core.php         Speichern, Sprache, Markdown, Hilfen
│   ├── icons.php        Symbole
│   └── walker.php       Gezeichnete Person für die KI-Vorführung
├── assets/              CSS, JavaScript, Bilder (Bildschirmfotos, Kameraszenen, animiertes Design-Bild)
├── data/                gespeicherte Inhalte, Zugang, Sicherungen (wird angelegt)
└── uploads/             hochgeladene Bilder
```

Neue Felder oder Abschnitte: in `inc/schema.php` eintragen, Vorgabe in `inc/defaults.php` ergänzen und in `index.php` ausgeben –
der Adminbereich zeigt sie automatisch an. Bestehende gespeicherte Inhalte bekommen neue Felder mit ihrem Vorgabewert.
