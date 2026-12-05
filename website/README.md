# CamSpire – Webseite mit Adminbereich

Responsive Produktseite für CamSpire auf Deutsch und Englisch, mit animierten Bereichen
(KI-Vorführung, Push-Mitteilungen, Design-Wechsel, Bildschirmfoto-Galerie) und einem Adminbereich,
in dem sich **alle Texte, Bilder, Listen und Unterseiten** bearbeiten lassen.

* Läuft auf jedem PHP-Webspace (PHP **8.1 oder neuer**), keine Datenbank, keine externen Dienste,
  keine Schriften oder Skripte von fremden Servern.
* Inhalte liegen als JSON in `data/content.php` – mit einer PHP-Sperre am Anfang, damit sie über das Web nicht lesbar sind.

## Hochladen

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

### nginx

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
