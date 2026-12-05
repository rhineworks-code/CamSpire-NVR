<?php
/*
 * Aufbau aller bearbeitbaren Inhalte. Der Adminbereich baut seine Formulare aus dieser Beschreibung,
 * die Webseite liest die Werte unter denselben Schlüsseln.
 *
 * Feldtypen: text, textarea, md (Absätze, **fett**, [Link](url)), url, image, toggle, color, select, code, list
 * 'tr' => true  bedeutet: Wert gibt es auf Deutsch und Englisch ({"de": "…", "en": "…"}).
 */

const CS_ICONS = [
    'eye' => 'Auge', 'shield' => 'Schild', 'face' => 'Gesicht', 'car' => 'Auto', 'sparkle' => 'KI-Funke',
    'clock' => 'Uhr / Verlauf', 'home' => 'Haus', 'bell' => 'Klingel', 'phone' => 'Handy', 'lock' => 'Schloss',
    'search' => 'Lupe', 'film' => 'Film', 'cpu' => 'Grafikkarte', 'cloud' => 'Netzwerk / NAS', 'move' => 'PTZ / Bewegung',
    'mic' => 'Mikrofon / Geräusch', 'package' => 'Paket', 'zap' => 'Blitz', 'users' => 'Benutzer', 'palette' => 'Farben',
    'book' => 'Buch', 'mask' => 'Maske', 'server' => 'Server', 'check' => 'Haken',
];

function cs_schema(): array
{
    $icons = CS_ICONS;
    $link = [['k' => 'label', 'type' => 'text', 'tr' => true, 'label' => 'Beschriftung'],
             ['k' => 'url', 'type' => 'url', 'label' => 'Ziel (URL oder #abschnitt)']];
    return [
        ['key' => 'site', 'title' => 'Allgemein', 'icon' => 'server', 'fields' => [
            ['k' => 'name', 'type' => 'text', 'label' => 'Name der Seite'],
            ['k' => 'title', 'type' => 'text', 'tr' => true, 'label' => 'Titel im Browser-Tab'],
            ['k' => 'description', 'type' => 'textarea', 'tr' => true, 'label' => 'Beschreibung für Suchmaschinen'],
            ['k' => 'logo', 'type' => 'image', 'label' => 'Logo (Kopfzeile)'],
            ['k' => 'og_image', 'type' => 'image', 'label' => 'Vorschaubild beim Teilen'],
            ['k' => 'accent1', 'type' => 'color', 'label' => 'Akzentfarbe 1'],
            ['k' => 'accent2', 'type' => 'color', 'label' => 'Akzentfarbe 2'],
            ['k' => 'github', 'type' => 'url', 'label' => 'GitHub-Adresse'],
            ['k' => 'version', 'type' => 'text', 'label' => 'Aktuelle Version (Anzeige)'],
            ['k' => 'nav', 'type' => 'list', 'label' => 'Menü', 'item' => 'Menüpunkt', 'fields' => $link],
            ['k' => 'nav_cta', 'type' => 'text', 'tr' => true, 'label' => 'Menü-Knopf'],
        ]],
        ['key' => 'hero', 'title' => 'Startbereich', 'icon' => 'zap', 'fields' => [
            ['k' => 'enabled', 'type' => 'toggle', 'label' => 'Anzeigen'],
            ['k' => 'badge', 'type' => 'text', 'tr' => true, 'label' => 'Kleiner Hinweis über der Überschrift'],
            ['k' => 'title', 'type' => 'text', 'tr' => true, 'label' => 'Überschrift'],
            ['k' => 'highlight', 'type' => 'text', 'tr' => true, 'label' => 'Hervorgehobener Teil (Farbverlauf)'],
            ['k' => 'rotate', 'type' => 'textarea', 'tr' => true, 'label' => 'Wechselnde Wörter (eins pro Zeile)'],
            ['k' => 'text', 'type' => 'textarea', 'tr' => true, 'label' => 'Text'],
            ['k' => 'cta1', 'type' => 'text', 'tr' => true, 'label' => 'Knopf 1'],
            ['k' => 'cta1_url', 'type' => 'url', 'label' => 'Knopf 1 – Ziel'],
            ['k' => 'cta2', 'type' => 'text', 'tr' => true, 'label' => 'Knopf 2'],
            ['k' => 'cta2_url', 'type' => 'url', 'label' => 'Knopf 2 – Ziel'],
            ['k' => 'image', 'type' => 'image', 'label' => 'Bildschirmfoto (groß)'],
            ['k' => 'image_mobile', 'type' => 'image', 'label' => 'Bildschirmfoto Handy'],
            ['k' => 'chips', 'type' => 'textarea', 'tr' => true, 'label' => 'Merkmale unter den Knöpfen (eins pro Zeile)'],
        ]],
        ['key' => 'stats', 'title' => 'Kennzahlen', 'icon' => 'check', 'fields' => [
            ['k' => 'enabled', 'type' => 'toggle', 'label' => 'Anzeigen'],
            ['k' => 'items', 'type' => 'list', 'label' => 'Zahlen', 'item' => 'Kennzahl', 'fields' => [
                ['k' => 'value', 'type' => 'text', 'label' => 'Wert (Zahl wird hochgezählt)'],
                ['k' => 'suffix', 'type' => 'text', 'label' => 'Zusatz (z. B. %, +)'],
                ['k' => 'label', 'type' => 'text', 'tr' => true, 'label' => 'Beschriftung'],
            ]],
        ]],
        ['key' => 'features', 'title' => 'Funktionen', 'icon' => 'sparkle', 'fields' => [
            ['k' => 'enabled', 'type' => 'toggle', 'label' => 'Anzeigen'],
            ['k' => 'kicker', 'type' => 'text', 'tr' => true, 'label' => 'Kleine Überschrift'],
            ['k' => 'title', 'type' => 'text', 'tr' => true, 'label' => 'Überschrift'],
            ['k' => 'text', 'type' => 'textarea', 'tr' => true, 'label' => 'Einleitung'],
            ['k' => 'items', 'type' => 'list', 'label' => 'Funktionen', 'item' => 'Funktion', 'fields' => [
                ['k' => 'icon', 'type' => 'select', 'options' => $icons, 'label' => 'Symbol'],
                ['k' => 'title', 'type' => 'text', 'tr' => true, 'label' => 'Titel'],
                ['k' => 'text', 'type' => 'textarea', 'tr' => true, 'label' => 'Text'],
            ]],
        ]],
        ['key' => 'ai', 'title' => 'KI-Vorführung', 'icon' => 'eye', 'fields' => [
            ['k' => 'enabled', 'type' => 'toggle', 'label' => 'Anzeigen'],
            ['k' => 'kicker', 'type' => 'text', 'tr' => true, 'label' => 'Kleine Überschrift'],
            ['k' => 'title', 'type' => 'text', 'tr' => true, 'label' => 'Überschrift'],
            ['k' => 'text', 'type' => 'textarea', 'tr' => true, 'label' => 'Text'],
            ['k' => 'points', 'type' => 'textarea', 'tr' => true, 'label' => 'Stichpunkte (einer pro Zeile)'],
            ['k' => 'background', 'type' => 'image', 'label' => 'Kamerabild ohne Person'],
            ['k' => 'cam', 'type' => 'text', 'label' => 'Kameraname in der Vorführung'],
            ['k' => 'label', 'type' => 'text', 'tr' => true, 'label' => 'Erkanntes Objekt'],
            ['k' => 'face', 'type' => 'text', 'label' => 'Erkannter Name'],
            ['k' => 'description', 'type' => 'textarea', 'tr' => true, 'label' => 'KI-Beschreibung (wird getippt)'],
        ]],
        ['key' => 'gallery', 'title' => 'Bildschirmfotos', 'icon' => 'film', 'fields' => [
            ['k' => 'enabled', 'type' => 'toggle', 'label' => 'Anzeigen'],
            ['k' => 'kicker', 'type' => 'text', 'tr' => true, 'label' => 'Kleine Überschrift'],
            ['k' => 'title', 'type' => 'text', 'tr' => true, 'label' => 'Überschrift'],
            ['k' => 'text', 'type' => 'textarea', 'tr' => true, 'label' => 'Text'],
            ['k' => 'items', 'type' => 'list', 'label' => 'Bilder', 'item' => 'Bild', 'fields' => [
                ['k' => 'image', 'type' => 'image', 'label' => 'Bild'],
                ['k' => 'title', 'type' => 'text', 'tr' => true, 'label' => 'Titel'],
                ['k' => 'text', 'type' => 'textarea', 'tr' => true, 'label' => 'Beschreibung'],
            ]],
        ]],
        ['key' => 'themes', 'title' => 'Designs', 'icon' => 'palette', 'fields' => [
            ['k' => 'enabled', 'type' => 'toggle', 'label' => 'Anzeigen'],
            ['k' => 'kicker', 'type' => 'text', 'tr' => true, 'label' => 'Kleine Überschrift'],
            ['k' => 'title', 'type' => 'text', 'tr' => true, 'label' => 'Überschrift'],
            ['k' => 'text', 'type' => 'textarea', 'tr' => true, 'label' => 'Text'],
            ['k' => 'items', 'type' => 'list', 'label' => 'Designs', 'item' => 'Design', 'fields' => [
                ['k' => 'name', 'type' => 'text', 'tr' => true, 'label' => 'Name'],
                ['k' => 'image', 'type' => 'image', 'label' => 'Bild'],
                ['k' => 'color', 'type' => 'color', 'label' => 'Farbe des Auswahlpunkts'],
            ]],
        ]],
        ['key' => 'mobile', 'title' => 'App & Push', 'icon' => 'phone', 'fields' => [
            ['k' => 'enabled', 'type' => 'toggle', 'label' => 'Anzeigen'],
            ['k' => 'kicker', 'type' => 'text', 'tr' => true, 'label' => 'Kleine Überschrift'],
            ['k' => 'title', 'type' => 'text', 'tr' => true, 'label' => 'Überschrift'],
            ['k' => 'text', 'type' => 'textarea', 'tr' => true, 'label' => 'Text'],
            ['k' => 'points', 'type' => 'textarea', 'tr' => true, 'label' => 'Stichpunkte (einer pro Zeile)'],
            ['k' => 'screen', 'type' => 'image', 'label' => 'Bildschirm im Handy'],
            ['k' => 'notifications', 'type' => 'list', 'label' => 'Animierte Mitteilungen', 'item' => 'Mitteilung', 'fields' => [
                ['k' => 'title', 'type' => 'text', 'tr' => true, 'label' => 'Titel'],
                ['k' => 'text', 'type' => 'text', 'tr' => true, 'label' => 'Text'],
                ['k' => 'image', 'type' => 'image', 'label' => 'Vorschaubild'],
            ]],
            ['k' => 'button', 'type' => 'text', 'tr' => true, 'label' => 'Knopf'],
            ['k' => 'button_url', 'type' => 'url', 'label' => 'Knopf – Ziel'],
        ]],
        ['key' => 'ha', 'title' => 'Home Assistant', 'icon' => 'home', 'fields' => [
            ['k' => 'enabled', 'type' => 'toggle', 'label' => 'Anzeigen'],
            ['k' => 'kicker', 'type' => 'text', 'tr' => true, 'label' => 'Kleine Überschrift'],
            ['k' => 'title', 'type' => 'text', 'tr' => true, 'label' => 'Überschrift'],
            ['k' => 'text', 'type' => 'textarea', 'tr' => true, 'label' => 'Text'],
            ['k' => 'items', 'type' => 'list', 'label' => 'Bausteine', 'item' => 'Baustein', 'fields' => [
                ['k' => 'icon', 'type' => 'select', 'options' => $icons, 'label' => 'Symbol'],
                ['k' => 'title', 'type' => 'text', 'tr' => true, 'label' => 'Titel'],
                ['k' => 'text', 'type' => 'textarea', 'tr' => true, 'label' => 'Text'],
            ]],
            ['k' => 'code', 'type' => 'code', 'label' => 'Beispiel-Code (YAML)'],
        ]],
        ['key' => 'privacy', 'title' => 'Datenschutz-Versprechen', 'icon' => 'lock', 'fields' => [
            ['k' => 'enabled', 'type' => 'toggle', 'label' => 'Anzeigen'],
            ['k' => 'kicker', 'type' => 'text', 'tr' => true, 'label' => 'Kleine Überschrift'],
            ['k' => 'title', 'type' => 'text', 'tr' => true, 'label' => 'Überschrift'],
            ['k' => 'text', 'type' => 'textarea', 'tr' => true, 'label' => 'Text'],
            ['k' => 'items', 'type' => 'list', 'label' => 'Punkte', 'item' => 'Punkt', 'fields' => [
                ['k' => 'icon', 'type' => 'select', 'options' => $icons, 'label' => 'Symbol'],
                ['k' => 'title', 'type' => 'text', 'tr' => true, 'label' => 'Titel'],
                ['k' => 'text', 'type' => 'textarea', 'tr' => true, 'label' => 'Text'],
            ]],
        ]],
        ['key' => 'hardware', 'title' => 'Voraussetzungen', 'icon' => 'cpu', 'fields' => [
            ['k' => 'enabled', 'type' => 'toggle', 'label' => 'Anzeigen'],
            ['k' => 'kicker', 'type' => 'text', 'tr' => true, 'label' => 'Kleine Überschrift'],
            ['k' => 'title', 'type' => 'text', 'tr' => true, 'label' => 'Überschrift'],
            ['k' => 'text', 'type' => 'textarea', 'tr' => true, 'label' => 'Text'],
            ['k' => 'items', 'type' => 'list', 'label' => 'Stufen', 'item' => 'Stufe', 'fields' => [
                ['k' => 'title', 'type' => 'text', 'tr' => true, 'label' => 'Titel'],
                ['k' => 'tag', 'type' => 'text', 'tr' => true, 'label' => 'Hinweis oben rechts'],
                ['k' => 'highlight', 'type' => 'toggle', 'label' => 'Hervorheben'],
                ['k' => 'lines', 'type' => 'textarea', 'tr' => true, 'label' => 'Zeilen (eine pro Zeile)'],
            ]],
        ]],
        ['key' => 'install', 'title' => 'Installation', 'icon' => 'server', 'fields' => [
            ['k' => 'enabled', 'type' => 'toggle', 'label' => 'Anzeigen'],
            ['k' => 'kicker', 'type' => 'text', 'tr' => true, 'label' => 'Kleine Überschrift'],
            ['k' => 'title', 'type' => 'text', 'tr' => true, 'label' => 'Überschrift'],
            ['k' => 'text', 'type' => 'textarea', 'tr' => true, 'label' => 'Text'],
            ['k' => 'steps', 'type' => 'list', 'label' => 'Schritte', 'item' => 'Schritt', 'fields' => [
                ['k' => 'title', 'type' => 'text', 'tr' => true, 'label' => 'Titel'],
                ['k' => 'text', 'type' => 'textarea', 'tr' => true, 'label' => 'Text'],
                ['k' => 'code', 'type' => 'code', 'label' => 'Befehl(e)'],
            ]],
        ]],
        ['key' => 'faq', 'title' => 'Häufige Fragen', 'icon' => 'book', 'fields' => [
            ['k' => 'enabled', 'type' => 'toggle', 'label' => 'Anzeigen'],
            ['k' => 'kicker', 'type' => 'text', 'tr' => true, 'label' => 'Kleine Überschrift'],
            ['k' => 'title', 'type' => 'text', 'tr' => true, 'label' => 'Überschrift'],
            ['k' => 'items', 'type' => 'list', 'label' => 'Fragen', 'item' => 'Frage', 'fields' => [
                ['k' => 'q', 'type' => 'text', 'tr' => true, 'label' => 'Frage'],
                ['k' => 'a', 'type' => 'md', 'tr' => true, 'label' => 'Antwort'],
            ]],
        ]],
        ['key' => 'cta', 'title' => 'Abschluss', 'icon' => 'zap', 'fields' => [
            ['k' => 'enabled', 'type' => 'toggle', 'label' => 'Anzeigen'],
            ['k' => 'title', 'type' => 'text', 'tr' => true, 'label' => 'Überschrift'],
            ['k' => 'text', 'type' => 'textarea', 'tr' => true, 'label' => 'Text'],
            ['k' => 'button', 'type' => 'text', 'tr' => true, 'label' => 'Knopf 1'],
            ['k' => 'button_url', 'type' => 'url', 'label' => 'Knopf 1 – Ziel'],
            ['k' => 'button2', 'type' => 'text', 'tr' => true, 'label' => 'Knopf 2'],
            ['k' => 'button2_url', 'type' => 'url', 'label' => 'Knopf 2 – Ziel'],
        ]],
        ['key' => 'footer', 'title' => 'Fußzeile', 'icon' => 'book', 'fields' => [
            ['k' => 'text', 'type' => 'textarea', 'tr' => true, 'label' => 'Text'],
            ['k' => 'columns', 'type' => 'list', 'label' => 'Spalten', 'item' => 'Spalte', 'fields' => [
                ['k' => 'title', 'type' => 'text', 'tr' => true, 'label' => 'Überschrift'],
                ['k' => 'links', 'type' => 'textarea', 'tr' => true, 'label' => 'Links, einer pro Zeile: Text | URL'],
            ]],
            ['k' => 'copyright', 'type' => 'text', 'tr' => true, 'label' => 'Copyright-Zeile ({jahr} = aktuelles Jahr)'],
        ]],
        ['key' => 'pages', 'title' => 'Unterseiten', 'icon' => 'book', 'fields' => [
            ['k' => 'items', 'type' => 'list', 'label' => 'Seiten (z. B. Impressum, Datenschutz)', 'item' => 'Seite', 'fields' => [
                ['k' => 'slug', 'type' => 'text', 'label' => 'Adresse (?seite=…)'],
                ['k' => 'title', 'type' => 'text', 'tr' => true, 'label' => 'Titel'],
                ['k' => 'body', 'type' => 'md', 'tr' => true, 'label' => 'Inhalt'],
            ]],
        ]],
        ['key' => 'ui', 'title' => 'Feste Texte', 'icon' => 'palette', 'fields' => [
            ['k' => 'lang_switch', 'type' => 'text', 'tr' => true, 'label' => 'Sprachumschalter (Name der anderen Sprache)'],
            ['k' => 'menu', 'type' => 'text', 'tr' => true, 'label' => 'Menü (Handy)'],
            ['k' => 'back', 'type' => 'text', 'tr' => true, 'label' => 'Zurück zur Startseite'],
            ['k' => 'copy', 'type' => 'text', 'tr' => true, 'label' => 'Kopieren'],
            ['k' => 'copied', 'type' => 'text', 'tr' => true, 'label' => 'Kopiert'],
            ['k' => 'live', 'type' => 'text', 'tr' => true, 'label' => 'Live-Anzeige'],
            ['k' => 'detecting', 'type' => 'text', 'tr' => true, 'label' => 'KI-Vorführung: Analyse läuft'],
            ['k' => 'face', 'type' => 'text', 'tr' => true, 'label' => 'KI-Vorführung: Gesicht'],
            ['k' => 'ai_desc', 'type' => 'text', 'tr' => true, 'label' => 'KI-Vorführung: KI-Beschreibung'],
            ['k' => 'now', 'type' => 'text', 'tr' => true, 'label' => 'Mitteilung: jetzt'],
            ['k' => 'not_found', 'type' => 'text', 'tr' => true, 'label' => 'Seite nicht gefunden'],
        ]],
    ];
}
