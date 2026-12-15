// CamSpire NVR – Sprache: Die Oberfläche ist auf Deutsch geschrieben. Für andere Sprachen werden sichtbare Texte
// (Textknoten, title, placeholder) über eine Wörterliste ersetzt – auch Inhalte, die später nachgeladen werden.
const KEY = 'cs-lang';
export const LANGS = [['de', 'Deutsch'], ['en', 'English']];

const EN = {
  // Navigation & Seiten
  Live: 'Live', Verlauf: 'History', Ereignisse: 'Events', Gesichter: 'Faces', System: 'System', Optionen: 'Settings', Einstellungen: 'Settings',
  'Mein Konto': 'My account', Abmelden: 'Sign out', Scharf: 'Armed', Unscharf: 'Disarmed', Kameras: 'Cameras', Kamera: 'Camera',
  'Alle Kameras': 'All cameras', Alle: 'All', LIVE: 'LIVE', '● Live': '● Live', Überblick: 'Overview', 'Tag im Überblick': 'Day overview',
  // Allgemein
  Speichern: 'Save', Abbrechen: 'Cancel', Verwerfen: 'Discard', Löschen: 'Delete', Entfernen: 'Remove', Bearbeiten: 'Edit', Umbenennen: 'Rename',
  Schließen: 'Close', Testen: 'Test', Kopieren: 'Copy', Exportieren: 'Export', Importieren: 'Import', Aktiv: 'Active', aktiv: 'active', Aus: 'Off', aus: 'off',
  Automatisch: 'Automatic', automatisch: 'automatic', Status: 'Status', Name: 'Name', Datum: 'Date', Uhrzeit: 'Time', Beginn: 'Start', Dauer: 'Duration',
  Sicherheit: 'Confidence', Version: 'Version', Laufzeit: 'Uptime', Fehler: 'Errors', Pause: 'Pause', Weiter: 'Continue', Offen: 'Open', Bestätigt: 'Verified',
  'Ungespeicherte Änderungen': 'Unsaved changes', 'Nicht gespeichert': 'Not saved', 'lädt …': 'loading …', 'Keine Einträge.': 'No entries.',
  Neu: 'New', 'Neu laden': 'Reload', 'Neu starten': 'Restart', Einschalten: 'Turn on', Ausschalten: 'Turn off', Zuordnen: 'Assign', Teilen: 'Share',
  Tage: 'days', bis: 'to', oder: 'or', Für: 'For', Bei: 'At', Modus: 'Mode', Qualität: 'Quality', Port: 'Port', Adresse: 'Address', Ordner: 'Folder',
  // Ereignisse
  Person: 'Person', Personen: 'People', Fahrzeuge: 'Vehicles', Tiere: 'Animals', Auto: 'Car', LKW: 'Truck', Bus: 'Bus', Motorrad: 'Motorcycle',
  Fahrrad: 'Bicycle', Hund: 'Dog', Katze: 'Cat', Vogel: 'Bird', Pferd: 'Horse', Paket: 'Package', 'Paket abgelegt': 'Package delivered',
  'Paket weggenommen': 'Package taken', Klingel: 'Doorbell', Kennzeichen: 'License plate', Geräusche: 'Sounds', 'Sabotage-Verdacht': 'Tamper alert',
  Fehlalarm: 'False alarm', Fehlalarme: 'False alarms', Schützen: 'Protect', Geschützt: 'Protected', 'Im Verlauf ansehen': 'View in history',
  '⬇ Bild': '⬇ Image', '⬇ Video (MP4)': '⬇ Video (MP4)', 'Keine Ereignisse in diesem Zeitraum': 'No events in this period', 'Ältere laden': 'Load older',
  'Alle Personen': 'All people', 'Alle Gesichter': 'All faces', 'Alle Fahrzeuge': 'All vehicles', 'KI: Fehlalarm?': 'AI: false alarm?',
  'Erkanntes Gesicht': 'Recognized face', 'Kein Gesicht erfasst': 'No face captured', Grund: 'Reason', Zonen: 'Zones', Linien: 'Lines',
  'Suche nach Bildinhalt': 'Search by image content', Freitextsuche: 'Free-text search', 'Suche starten': 'Search',
  // Verlauf
  'Mehrere Kameras gleichzeitig (bis zu 4, synchron)': 'Several cameras at once (up to 4, in sync)', 'keine Aufnahme': 'no recording',
  'Nächste Aufnahme': 'Next recording',
  // Gesichter
  'Bekannte Personen': 'Known people', 'Noch keine Referenzbilder': 'No reference images yet', Gesicht: 'Face', Gelernt: 'Learned',
  'Die Gesichtserkennung ist ausgeschaltet.': 'Face recognition is turned off.',
  // System
  Speicher: 'Storage', GPU: 'GPU', Leistung: 'Performance', Dienste: 'Services', Temperatur: 'Temperature', 'Video-Decoder': 'Video decoder',
  Auflösung: 'Resolution', Dekodierung: 'Decoding', 'Bilder/s': 'Frames/s', 'KI/s': 'AI/s', Bewegung: 'Motion', Aufnahme: 'Recording',
  'Speicher aufräumen': 'Clean up storage', Warteschlange: 'Queue', Inferenzen: 'Inferences', 'Aktive Ereignisse': 'Active events',
  'Letzte Ereignisse': 'Recent events', 'Älteste Aufnahme': 'Oldest recording', 'Frei lokal': 'Free (local)', 'Version & Updates': 'Version & updates', 'Versionsgeschichte': 'Version history', 'Tipp: Kameras einfach per Drag & Drop auf einen anderen Platz ziehen – am Handy lange drücken und ziehen.': 'Tip: simply drag & drop cameras to another spot – on a phone, press and hold, then drag.', 'Neu verfügbar': 'New version available', 'noch nicht installiert': 'not installed yet', 'neu – noch nicht installiert': 'new – not installed yet', 'installiert': 'installed', 'Ältere Versionen anzeigen': 'Show older versions', 'Updates': 'Updates', 'Änderung': 'change', 'Änderungen': 'changes',
  'Nach Updates suchen': 'Check for updates', '✓ Neueste Version installiert': '✓ Latest version installed',
  // Einstellungs-Reiter
  Erkennung: 'Detection', 'Alarm & Kennzeichen': 'Alarm & plates', 'Aufnahme & Speicher': 'Recording & storage', 'Home Assistant': 'Home Assistant',
  Netzwerk: 'Network', Benutzer: 'Users', Darstellung: 'Appearance', Trainingsdaten: 'Training data', Sprache: 'Language', Design: 'Design',
  // Kameras
  'Seitenleiste einklappen': 'Collapse sidebar', 'Seitenleiste ausklappen': 'Expand sidebar', 'Einklappen': 'Collapse',
  'Kamera hinzufügen': 'Add camera', 'Kameras im Netzwerk suchen': 'Search network for cameras', 'Im Netzwerk suchen (ONVIF)': 'Search network (ONVIF)',
  Hauptstream: 'Main stream', Substream: 'Sub stream', 'Erkennung aktiv': 'Detection enabled', 'Erkennungs-Stream': 'Detection stream',
  'Bilder pro Sekunde': 'Frames per second', 'GPU-Dekodierung (NVDEC)': 'GPU decoding (NVDEC)', Objekte: 'Objects', Gesichtserkennung: 'Face recognition',
  'Gesichter-Empfindlichkeit': 'Face sensitivity', Kennzeichenerkennung: 'License plate recognition', Bewegungsempfindlichkeit: 'Motion sensitivity',
  'Mindestgröße Bewegung': 'Minimum motion size', 'Zonen, Linien & Masken': 'Zones, lines & masks', Privatsphäre: 'Privacy', Türklingel: 'Doorbell',
  'Ist eine Türklingel': 'Is a doorbell', 'Schwenken & Zoomen (PTZ)': 'Pan & zoom (PTZ)', 'Sabotage & Geräusche': 'Tamper & sounds', 'Live-Bild': 'Live view',
  'globale Auswahl verwenden': 'use global selection',
  // Erkennung
  'Objekterkennung (YOLO)': 'Object detection (YOLO)', Recheneinheit: 'Compute device', 'Mindest-Sicherheit': 'Minimum confidence',
  'Welche Objekte erkennen?': 'Which objects to detect?', 'Feinabstimmung pro Objekt': 'Fine-tuning per object', 'KI-Beschreibung': 'AI description',
  'KI-Beschreibung (lokales Sprachmodell)': 'AI description (local language model)', Anweisung: 'Prompt', Modell: 'Model', 'Modelle laden': 'Load models',
  'Mit aktuellem Kamerabild testen': 'Test with current camera image', 'Erkennung prüfen': 'Verify detections', 'Push erst nach Prüfung': 'Push only after verification',
  'Push-Meldung ergänzen': 'Update push notification', 'Geräusch-Erkennung': 'Sound detection', 'Sabotage-Erkennung': 'Tamper detection', Pakete: 'Packages',
  // Gesichter-Einstellungen
  'Gesichtserkennung je Kamera': 'Face recognition per camera', 'Erkennungs-Schwelle': 'Recognition threshold', Lernen: 'Learning',
  'Automatisch dazulernen': 'Learn automatically', 'Schwelle fürs Lernen': 'Learning threshold', 'Max. Referenzen pro Person': 'Max. references per person',
  'Gruppierung Unbekannter': 'Grouping of unknowns', 'Auswertung je Kamera': 'Statistics per camera', 'Personen zu klein': 'People too small',
  'Bilder geprüft': 'Images checked', '· kein Gesicht gefunden': '· no face found', '· Gesicht zu klein': '· face too small',
  '· zu unscharf/seitlich': '· too blurry/sideways', '· brauchbar': '· usable', 'Zählt seit dem letzten Neustart.': 'Counted since the last restart.',
  // Alarm
  'Scharf / unscharf': 'Armed / disarmed', 'Immer scharf': 'Always armed', 'Nach Zeitplan': 'By schedule', 'Per Schalter': 'By switch', Zeitplan: 'Schedule',
  'Bekannte Kennzeichen': 'Known license plates', 'Noch keine bekannten Kennzeichen': 'No known license plates yet',
  // Aufnahme
  Aufnahmemodus: 'Recording mode', 'Nur Ereignisse': 'Events only', Daueraufnahme: 'Continuous recording', Vorlauf: 'Pre-roll', Nachlauf: 'Post-roll',
  'Ereignisse behalten': 'Keep events', 'Daueraufnahme behalten': 'Keep continuous recording', 'Speicher-Obergrenze': 'Storage limit',
  Speicherort: 'Storage location', 'Speicherort der Aufnahmen': 'Recording storage location', Lokal: 'Local', NAS: 'NAS',
  'Geschützte Ereignisse': 'Protected events', 'Keine Kopie': 'No copy', Snapshots: 'Snapshots', 'JPEG-Qualität': 'JPEG quality', 'Max. Breite': 'Max. width',
  // HA / Netzwerk
  'MQTT / Home Assistant': 'MQTT / Home Assistant', 'MQTT aktiv': 'MQTT enabled', 'MQTT-Broker': 'MQTT broker', Benutzername: 'Username', Passwort: 'Password',
  'Verbindung testen': 'Test connection', 'Was in Home Assistant erscheint': 'What appears in Home Assistant',
  'WebRTC (Live-Bild mit minimaler Verzögerung)': 'WebRTC (live view with minimal delay)',
  // Konto
  Profil: 'Profile', Anzeigename: 'Display name', 'Passwort ändern': 'Change password', 'Passwort wiederholen': 'Repeat password', Passkeys: 'Passkeys',
  'Passkey auf diesem Gerät hinzufügen': 'Add passkey on this device', 'Noch kein Passkey eingerichtet.': 'No passkey set up yet.',
  Benachrichtigungen: 'Notifications', 'Auf diesem Gerät aktivieren': 'Enable on this device', 'Auf diesem Gerät ausschalten': 'Disable on this device',
  'Test senden': 'Send test', 'App-Sperre': 'App lock', 'Angemeldete Geräte': 'Signed-in devices', 'API-Tokens (z. B. für Home Assistant)': 'API tokens (e.g. for Home Assistant)',
  'Token erstellen': 'Create token', Rolle: 'Role', Rechte: 'Permissions', Admin: 'Admin', 'App auf Updates prüfen': 'Check app for updates',
  'Jetzt sperren': 'Lock now', PIN: 'PIN', Muster: 'Pattern', 'Fingerabdruck / Gesicht': 'Fingerprint / face', 'CamSpire gesperrt': 'CamSpire locked',
  'Anmelden mit Fingerabdruck / Face ID': 'Sign in with fingerprint / Face ID', 'Angemeldet bleiben': 'Stay signed in', 'oder mit Passwort': 'or with password',
  'Willkommen bei CamSpire': 'Welcome to CamSpire',
  // System-Reiter
  Wartung: 'Maintenance', 'Kameras neu laden': 'Reload cameras', 'CamSpire neu starten': 'Restart CamSpire', Sicherung: 'Backup',
  'Komplett-Sicherung': 'Full backup', '⬇ Sicherung herunterladen': '⬇ Download backup', 'Sicherung einspielen': 'Restore backup', '⬆ Datei wählen': '⬆ Choose file',
  'Nur Einstellungen': 'Settings only', '⬇ Export (YAML)': '⬇ Export (YAML)', '⬆ Import': '⬆ Import', Protokoll: 'Log', 'Warnungen+': 'Warnings+', 'Info+': 'Info+',
  Werkseinstellungen: 'Factory reset', 'Aufnahmen behalten': 'Keep recordings', Bestätigung: 'Confirmation',
  'Auf Werkseinstellungen zurücksetzen': 'Reset to factory settings',
  // Darstellung
  Standard: 'Default', 'Sprache der Oberfläche': 'Interface language',
  // Training
  'Objekte einrahmen': 'Annotate objects', '＋ Rahmen': '＋ Box', Schwierig: 'Difficult', '✓ Bestätigen': '✓ Verify', 'Bild entfernen': 'Remove image',
  '＋ Zum Training': '＋ Add to training', '⬇ Datensatz (YOLO)': '⬇ Dataset (YOLO)', '+ Aktuelles Kamerabild …': '+ Current camera image …',
  'Noch keine Bilder in dieser Ansicht.': 'No images in this view yet.', Tastenkürzel: 'Keyboard shortcuts',
  // Platzhalter
  'Suchen …': 'Search …', 'ZURÜCKSETZEN eintippen': 'type ZURÜCKSETZEN',
};
const DICTS = { en: EN };

export function currentLang() {
  try { return localStorage.getItem(KEY) || 'de'; } catch { return 'de'; }
}

let dict = null;
const ATTRS = ['title', 'placeholder', 'aria-label'];

function tr(s) {
  if (!dict || !s) return null;
  const t = s.trim();
  if (!t) return null;
  const hit = dict[t];
  return hit === undefined ? null : s.replace(t, hit);
}
function walk(root) {
  if (root.nodeType === 3) { const v = tr(root.nodeValue); if (v !== null && v !== root.nodeValue) root.nodeValue = v; return; }
  if (root.nodeType !== 1) return;
  if (root.closest?.('.log-view, input, textarea, [data-no-i18n]')) return;
  ATTRS.forEach((a) => { if (root.hasAttribute?.(a)) { const v = tr(root.getAttribute(a)); if (v !== null) root.setAttribute(a, v); } });
  const it = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let n = it.nextNode();
  while (n) {
    if (n.nodeType === 3) { const v = tr(n.nodeValue); if (v !== null && v !== n.nodeValue) n.nodeValue = v; }
    else ATTRS.forEach((a) => { if (n.hasAttribute(a)) { const v = tr(n.getAttribute(a)); if (v !== null) n.setAttribute(a, v); } });
    n = it.nextNode();
  }
}

export function initI18n() {
  const lang = currentLang();
  document.documentElement.lang = lang;
  dict = DICTS[lang] || null;
  if (!dict) return;
  walk(document.body);
  new MutationObserver((muts) => {
    for (const m of muts) {
      if (m.type === 'characterData') walk(m.target);
      else if (m.type === 'attributes') walk(m.target);
      else m.addedNodes.forEach(walk);
    }
  }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
}

export function setLang(l) {
  try { localStorage.setItem(KEY, l); } catch {}
  location.reload();
}
