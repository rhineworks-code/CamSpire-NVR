// Inhalt des eingebauten Handbuchs. Jedes Kapitel hat Abschnitte mit id, Titel (t), Suchbegriffen (k) und HTML (h).
// Kleine Helfer für einheitliche Darstellung:
const P = (s) => `<span class="mp">${s}</span>`;                       // Menüpfad
const K = (...keys) => keys.map((k) => `<kbd>${k}</kbd>`).join('+');    // Taste
const TIP = (s) => `<div class="mbox tip"><b>Tipp</b>${s}</div>`;
const NOTE = (s) => `<div class="mbox note"><b>Hinweis</b>${s}</div>`;
const WARN = (s) => `<div class="mbox warn"><b>Achtung</b>${s}</div>`;
const TABLE = (head, rows) => `<div class="mtable"><table><thead><tr>${head.map((x) => `<th>${x}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((x) => `<td>${x}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
const STEPS = (...s) => `<ol class="msteps">${s.map((x) => `<li>${x}</li>`).join('')}</ol>`;
const LIST = (...s) => `<ul>${s.map((x) => `<li>${x}</li>`).join('')}</ul>`;
const FIELDS = (rows) => `<dl class="mfields">${rows.map(([n, d]) => `<dt>${n}</dt><dd>${d}</dd>`).join('')}</dl>`;

export const MANUAL = [
// ============================================================ 1
{ id: 'start', t: 'Erste Schritte', icon: 'start', s: [
  { id: 'was', t: 'Was ist CamSpire?', k: 'überblick einführung nvr videorekorder funktionen', h: `
    <p>CamSpire ist ein Netzwerk-Videorekorder (NVR), der komplett auf deinem eigenen Server läuft. Er holt die Bilder
    deiner Überwachungskameras ab, erkennt darauf mit künstlicher Intelligenz Personen, Fahrzeuge und Tiere, nimmt
    passende Clips auf und meldet sich per Push auf dem Handy. Es geht dabei nichts in eine fremde Cloud.</p>
    <p>Die wichtigsten Funktionen im Überblick:</p>
    ${LIST('<b>Live-Ansicht</b> aller Kameras mit frei wählbarem Raster, Vollbild und PTZ-Steuerung',
      '<b>Objekterkennung</b> auf der Grafikkarte: Personen, Fahrzeuge (Auto, LKW, Bus, Motorrad, Fahrrad) und Tiere',
      '<b>Gesichtserkennung</b>, die mit jedem bestätigten Gesicht dazulernt',
      '<b>Kennzeichenerkennung</b> mit Liste bekannter Fahrzeuge',
      '<b>Aufnahme</b> nur bei Ereignissen oder dauerhaft, lokal oder auf einer Netzwerkfestplatte',
      '<b>Verlauf</b> mit Zeitachse, Vorschau beim Ziehen und bis zu vier Kameras synchron',
      '<b>Freitextsuche</b> („roter Transporter“, „Person mit Rucksack“)',
      '<b>KI-Beschreibung</b> jedes Ereignisses durch ein lokales Sprachmodell, das auch Fehlalarme aussortiert',
      '<b>Sabotage-, Geräusch-, Paket- und Klingelerkennung</b>',
      '<b>Push-Meldungen</b> mit Bild, Filtern, Ruhezeiten und Scharf/Unscharf',
      '<b>Home Assistant</b> über MQTT oder die eigene Integration',
      '<b>Benutzer mit Rechten</b>, Passkeys, App-Sperre, Sicherung und Designs')}
  ` },
  { id: 'erster-start', t: 'Erster Start und Admin-Konto', k: 'installation einrichten konto anlegen administrator login anmeldung', h: `
    <p>Beim allerersten Aufruf von <code>http://SERVER:5080</code> legst du das erste Konto an. Es wird automatisch
    <b>Administrator</b> und darf alles. Danach landest du direkt in ${P('Einstellungen → Kameras')}.</p>
    ${STEPS('Benutzername und Passwort für den Admin festlegen und „Konto anlegen“ tippen.',
      'Unter <b>Kameras</b> die erste Kamera hinzufügen (siehe Kapitel <a data-go="cameras">Kameras einrichten</a>).',
      'Optional MQTT bzw. Home Assistant eintragen.',
      'Unter <b>Mein Konto → Benachrichtigungen</b> Push auf dem Handy aktivieren.',
      'Weitere Benutzer für Familie oder Mitbewohner unter <b>Benutzer</b> anlegen.')}
    ${TIP('Alles, was du in den Einstellungen änderst, wirkt sofort. Neu gestartet wird nur, was betroffen ist, zum Beispiel nur die geänderte Kamera.')}
  ` },
  { id: 'oberflaeche', t: 'Die Oberfläche im Überblick', k: 'navigation menü seiten leiste schild scharf update punkt', h: `
    <p>Am Computer steht die Navigation links, auf dem Handy unten. Welche Punkte du siehst, hängt von deinen Rechten ab.</p>
    ${TABLE(['Bereich', 'Wofür'], [
      ['<b>Live</b>', 'alle Kameras gleichzeitig, antippen öffnet das Vollbild'],
      ['<b>Verlauf</b>', 'Aufnahmen mit Zeitachse ansehen, spulen und herunterladen'],
      ['<b>Ereignisse</b>', 'Liste aller Erkennungen mit Bild, Clip, Filtern und Suche'],
      ['<b>Gesichter</b>', 'unbekannte Gesichter benennen, Personen verwalten'],
      ['<b>Einstellungen</b>', 'alles Weitere, inklusive System, Darstellung, Mein Konto und dieses Handbuch'],
      ['<b>Schild-Symbol</b>', 'CamSpire scharf oder unscharf schalten (am Computer unten links, am Handy oben rechts)'],
    ])}
    <p>Ein <b>Punkt am Menüpunkt Einstellungen</b> zeigt Administratoren, dass ein Update bereitsteht.
    Oben rechts in jeder Einstellungsseite führt <b>„Hilfe“</b> direkt zum passenden Kapitel dieses Handbuchs.</p>
  ` },
  { id: 'app', t: 'Als App installieren', k: 'pwa web-app homebildschirm iphone android apk installieren handy', h: `
    <p>CamSpire lässt sich wie eine App auf Handy und Computer installieren. Es gibt zwei Wege:</p>
    <h4>Web-App (alle Geräte)</h4>
    ${LIST('<b>Android, Chrome, Edge:</b> im Browsermenü „App installieren“ bzw. unter Mein Konto → „Web-App installieren“',
      '<b>iPhone / iPad:</b> in Safari auf Teilen → „Zum Home-Bildschirm“. Nur so funktionieren auf dem iPhone Push-Meldungen (ab iOS 16.4).')}
    <h4>Android-App</h4>
    <p>Die Android-App gibt es als APK unter Mein Konto → App. Sie bietet zusätzlich ein Widget, eine Schnellkachel,
    eigene Benachrichtigungskanäle und bei der Klingel ein Vollbild über dem Sperrbildschirm wie bei einem Anruf.</p>
    ${STEPS('APK herunterladen und öffnen, Installation aus dieser Quelle erlauben.',
      'Beim ersten Start die Adresse deines CamSpire-Servers eintragen (z. B. <code>camspire.meine-domain.de</code>).',
      'Anmelden, danach unter Mein Konto → Benachrichtigungen „Auf diesem Gerät aktivieren“.')}
    ${NOTE('Die App braucht eine HTTPS-Adresse mit gültigem Zertifikat. Mehrere Server: lange auf das App-Symbol drücken → „Server wechseln“.')}
  ` },
  { id: 'checkliste', t: 'Checkliste für eine gute Einrichtung', k: 'empfehlung best practice schnellstart setup tipps', h: `
    ${STEPS('Für jede Kamera <b>Hauptstream und Substream</b> eintragen. Der Substream übernimmt Erkennung und Live-Raster, das spart viel Leistung.',
      'An der Kamera das <b>I-Frame-Intervall</b> auf die Bildrate stellen (z. B. 25 bei 25 fps) und „Smart Codec“/„H.264+“ ausschalten.',
      '<b>Masken</b> über Bäume, Straße und Zeitstempel legen, damit diese keine Fehlalarme auslösen.',
      '<b>Zonen</b> für wichtige Bereiche (Einfahrt, Haustür) anlegen und bei Bedarf „Nur Ereignisse in Zonen“ einschalten.',
      'Für Gesichter an der Haustür den Erkennungs-Stream auf <b>Hauptstream</b> stellen oder einen Substream mit mindestens 720p nutzen.',
      'Speicherdauer und <b>Speicher-Obergrenze</b> festlegen.',
      'Push auf allen Handys aktivieren und Filter einstellen (z. B. nur Personen, nur wenn scharf).',
      'Eine <b>Komplett-Sicherung</b> herunterladen, sobald alles passt.')}
  ` },
]},
// ============================================================ 2
{ id: 'live', t: 'Live-Ansicht', icon: 'live', s: [
  { id: 'kacheln', t: 'Kacheln und Vollbild', k: 'live bild kachel vollbild antippen großansicht', h: `
    <p>Die Live-Seite zeigt alle Kameras, für die du freigeschaltet bist. Ein Tipp auf eine Kachel öffnet die
    <b>Großansicht</b> mit dem Hauptstream in voller Auflösung, den letzten Ereignissen dieser Kamera und, wenn vorhanden,
    der PTZ-Steuerung. Das Symbol mit den vier Ecken schaltet echtes Vollbild ein.</p>
    <p>In der Großansicht blendet der Knopf <b>„Rahmen“</b> die Erkennungsrahmen, Zonen, Linien, Masken und
    Bewegungsbereiche ins Bild ein. Das ist ideal, um Zonen und Empfindlichkeit zu überprüfen.</p>
    <p>Über das Zahnrad in der Großansicht kommst du direkt zu den Einstellungen dieser Kamera (nur mit Recht „Einstellungen“).</p>
  ` },
  { id: 'raster', t: 'Raster: Vorlagen, eigenes Raster und Drag & Drop', k: 'grid layout spalten reihen anordnung vorlage große kachel aufteilung breite drag drop ziehen verschieben tauschen', h: `
    <p>Oben rechts auf der Live-Seite öffnet <b>„Raster“</b> die Auswahl. Die Einstellung gilt nur für das jeweilige Gerät,
    du kannst also am PC ein anderes Raster nutzen als auf dem Handy.</p>
    ${FIELDS([
      ['Automatisch', 'Standard. CamSpire wählt Spalten und Reihen so, dass die Bilder möglichst groß werden und die ganze Breite und Höhe genutzt wird, ohne Scrollen. Kommt eine Kamera dazu, passt sich das Raster von selbst an.'],
      ['Vorlagen', '1, 2 nebeneinander, 2×2, 3×2, 3×3, 4×3, 4×4 sowie Varianten mit großer Kachel: 1 groß + 2, 1 groß + 3, 1 groß + 5, 1 groß + 7 und 2 groß + 4.'],
      ['Eigenes Raster', 'Spalten und Reihen frei von 1 bis 6. Zusätzlich lässt sich die erste Kachel vergrößern: „Große Kachel – Breite“ und „– Höhe“ geben an, über wie viele Spalten und Reihen sie geht.'],
      ['Bild füllt die Kachel', 'Das Bild wird randlos zugeschnitten, statt schwarze Balken zu zeigen. Am Rand kann dabei etwas fehlen.'],
      ['Drag &amp; Drop', 'Eine Kachel direkt im Raster auf eine andere ziehen – die beiden tauschen ihre Plätze. Am PC mit der Maus ziehen, am Handy oder Tablet <b>kurz gedrückt halten</b>, bis die Kachel sich anhebt, dann ziehen. Die Videos laufen dabei weiter.'],
      ['Kameras anordnen / ausblenden', 'Unter jeder Kachel erscheinen ◀ und ▶ zum Verschieben sowie „ausblenden“. Ausgeblendete Kameras erscheinen nur noch blass in diesem Modus.'],
      ['Reihenfolge zurücksetzen', 'stellt Reihenfolge und Sichtbarkeit wieder auf den Ausgangszustand.'],
    ])}
    ${TIP('Bei den „groß“-Vorlagen bekommt die <b>erste</b> Kamera in der Reihenfolge die große Kachel. Zieh also die wichtigste Kamera (z. B. Haustür) einfach auf die große Kachel.')}
    ${NOTE('Auf dem Handy zeigt das Raster höchstens 2 Spalten, damit die Bilder nicht zu klein werden. Passen mehr Kameras nicht auf den Bildschirm, wird gescrollt.')}
  ` },
  { id: 'ptz-live', t: 'Kamera schwenken und zoomen (PTZ)', k: 'ptz steuerkreuz preset zoom verfolgen schwenken neigen', h: `
    <p>Ist bei einer Kamera PTZ eingerichtet, zeigt die Großansicht eine Steuerung:</p>
    ${LIST('<b>Steuerkreuz:</b> gedrückt halten bewegt die Kamera, loslassen stoppt sie.',
      '<b>Zoom + / −</b>',
      '<b>Haus-Symbol:</b> fährt zur Ausgangsposition.',
      '<b>Presets:</b> gespeicherte Positionen antippen, mit „＋ Preset“ die aktuelle Position unter einem Namen speichern.',
      '<b>Verfolgen:</b> schaltet das automatische Nachschwenken bei erkannten Personen an oder aus.')}
    <p>Wer manuell steuert, pausiert das automatische Verfolgen für 15 Sekunden. Während des Verfolgens steht unter der Steuerung,
    ob gerade ein erkanntes Objekt oder eine Bewegung verfolgt wird. Einrichtung siehe <a data-go="cameras#c-ptz">PTZ einrichten</a>.</p>
  ` },
  { id: 'bildaufbau', t: 'Wie schnell das Bild erscheint', k: 'schnellstart verzögerung latenz webrtc mse laden keyframe', h: `
    <p>Im Live-Raster nutzt CamSpire einen vorgewärmten <b>Schnellstart-Stream</b>: Der Substream wird auf der Grafikkarte
    in H.264 mit sehr kurzem Keyframe-Abstand umgewandelt. Dadurch steht das Bild meist in unter einer Sekunde,
    egal wie die Kamera eingestellt ist.</p>
    <p>Die Großansicht nutzt den Hauptstream direkt. Wie schnell sie startet, hängt vom <b>Keyframe-Abstand</b> der Kamera ab.
    Unter ${P('Einstellungen → System → Kameras')} steht der gemessene Wert, rot heißt „zu groß“. Abhilfe: an der Kamera das
    I-Frame-Intervall auf die Bildrate stellen.</p>
    <p>Übertragen wird per <b>WebRTC</b> (geringste Verzögerung) und ersatzweise per <b>MSE</b> über die normale Webadresse.</p>
  ` },
  { id: 'schwarz', t: 'Kachel bleibt schwarz oder lädt nicht', k: 'schwarzes bild kein bild lädt nicht fehler fallback diagnose', h: `
    ${STEPS('Die schwarze Kachel antippen: Ist die Kamera im Ersatzmodus, erscheint eine Meldung mit dem Grund (Diagnose).',
      'In der Großansicht prüfen, ob der Hauptstream läuft. Wenn ja, liegt es am Substream bzw. Schnellstart-Stream.',
      'Im Kamera-Editor unter <b>Live-Bild</b> „Schnellstart & H.264-Umwandlung“ testweise auf „Aus (Originalstream)“ stellen.',
      `${P('Einstellungen → System → Kameras neu laden')} antippen.`,
      'Im <b>Protokoll</b> nach dem Kameranamen filtern und auf Zeitüberschreitungen (timeout) achten.',
      'Bei Fernzugriff: unter <b>Netzwerk</b> die WebRTC-Adresse eintragen und Port 8555 freigeben.')}
    ${NOTE('Läuft ein Stream in H.265 und der Browser kann kein H.265, hilft „Immer umwandeln“.')}
  ` },
]},
// ============================================================ 3
{ id: 'history', t: 'Verlauf', icon: 'history', s: [
  { id: 'zeitachse', t: 'Die Zeitachse', k: 'timeline zeitleiste farben marker scrollen ziehen', h: `
    <p>Der Verlauf zeigt die Aufnahmen einer Kamera. Rechts (am Handy unten) läuft die <b>Zeitachse</b>: oben ist jetzt,
    nach unten wird es älter.</p>
    ${TABLE(['Farbe', 'Bedeutung'], [
      ['türkis', 'Aufnahme mit Ereignis'], ['blau', 'Daueraufnahme ohne Ereignis'],
      ['gelber Marker', 'Person'], ['blauer Marker', 'Fahrzeug'], ['grüner Marker', 'Tier'], ['leer', 'keine Aufnahme vorhanden'],
    ])}
    <p>Ziehen oder Scrollen verschiebt die Zeit. Beim Ziehen erscheint sofort ein <b>Vorschaubild</b> der jeweiligen Stelle,
    so findest du Szenen schnell, ohne abzuspielen. Ein Tipp auf einen Marker springt direkt zum Ereignis.</p>
    <p>Zoomen: ${K('Strg')} + Mausrad, die Knöpfe <b>+ / −</b> oder am Handy mit zwei Fingern.</p>
  ` },
  { id: 'abspielen', t: 'Abspielen, spulen, springen', k: 'play pause tempo geschwindigkeit 16x vorspulen tastatur', h: `
    ${FIELDS([
      ['▶ / ❚❚', 'Abspielen und Pause'],
      ['−10s / +10s', '10 Sekunden zurück bzw. vor'],
      ['⏮ / ⏭', 'zum vorigen bzw. nächsten Ereignis springen'],
      ['1× … 16×', 'Wiedergabetempo, antippen wechselt'],
      ['● Live', 'zurück zum Live-Bild'],
      ['Kalender', 'einen anderen Tag wählen'],
    ])}
    <p>Tastatur am Computer: ${K('Leertaste')} Play/Pause, ${K('←')} / ${K('→')} 5 Sekunden, mit ${K('Shift')} 60 Sekunden.</p>
    ${NOTE('Bei „Nur Ereignisse“-Aufnahme gibt es Lücken. Beim Abspielen springt CamSpire automatisch zur nächsten vorhandenen Aufnahme; „Nächste … ▶“ zeigt, wann die nächste beginnt.')}
  ` },
  { id: 'download', t: 'Ausschnitt herunterladen', k: 'export mp4 download clip speichern ausschnitt', h: `
    <p>Der Knopf <b>„Ausschnitt“</b> lädt die aktuelle Stelle als MP4 herunter, von 30 Sekunden davor bis 90 Sekunden danach.
    Einzelne Ereignis-Clips lädst du im Ereignis-Fenster herunter. Beides braucht das Recht „Download“.</p>
  ` },
  { id: 'mehrere', t: 'Mehrere Kameras gleichzeitig', k: 'multi synchron vier kameras gleichzeitig verfolgen', h: `
    <p><b>„⊞ Mehrere“</b> antippen und bis zu vier Kameras wählen. Alle laufen <b>synchron</b> zur Hauptkamera, auch beim
    Spulen, Springen und mit erhöhtem Tempo. Die Hauptkamera bestimmt Zeitachse und Ereignisliste. Eine andere Kachel
    antippen macht sie zur Hauptkamera. So kannst du jemandem ums Haus folgen.</p>
  ` },
]},
// ============================================================ 4
{ id: 'events', t: 'Ereignisse', icon: 'events', s: [
  { id: 'liste', t: 'Ereignisliste und Filter', k: 'liste filter kamera person fahrzeug tier geschützt ältere laden', h: `
    <p>Jede Erkennung wird zu einem Ereignis mit Bild und (je nach Aufnahmemodus) Clip. Oben filterst du nach:</p>
    ${LIST('<b>Kamera</b>', '<b>Art:</b> Person, Fahrzeug, Tier, Paket, Klingel, Geräusch, Sabotage (nur vorhandene Arten werden angezeigt)',
      '<b>Gesichter:</b> alle, nur bekannte, nur unbekannte oder eine bestimmte Person', '<b>Geschützt:</b> nur geschützte Ereignisse')}
    <p>„Ältere laden“ holt weitere Ereignisse. Symbole am Ereignis zeigen Besonderheiten: Schloss = geschützt,
    durchgestrichen/blass = <i>KI: Fehlalarm?</i>, Stift = von der KI-Prüfung korrigiert.</p>
  ` },
  { id: 'suche', t: 'Freitextsuche', k: 'suchen suche beschreiben roter transporter rucksack paketbote clip', h: `
    <p>Ins Suchfeld oben einfach beschreiben, was du suchst, auf Deutsch: „roter Transporter“, „Person mit Rucksack“,
    „Hund im Garten“, „Paketbote“. Auch <b>Namen</b> erkannter Personen und <b>Kennzeichen</b> werden gefunden.</p>
    <p>Dafür bekommt jedes Ereignisbild einmal eine Bildbeschreibung durch ein KI-Modell auf der Grafikkarte. Ältere
    Ereignisse werden im Hintergrund nacherfasst. Abschaltbar unter ${P('Einstellungen → Erkennung → Freitextsuche')}.</p>
    ${TIP('Die Suche kombiniert sich mit den Filtern: z. B. Kamera „Einfahrt“ + „weißes Auto“.')}
  ` },
  { id: 'fenster', t: 'Das Ereignis-Fenster', k: 'ereignis öffnen clip ansehen details download im verlauf ansehen löschen entfernen', h: `
    <p>Ein Tipp auf ein Ereignis öffnet das Fenster mit Clip, Bild und Details (Kamera, Uhrzeit, Zonen, Sicherheit,
    KI-Beschreibung, Gesicht, Kennzeichen). Darunter:</p>
    ${FIELDS([
      ['Im Verlauf ansehen', 'öffnet den Verlauf genau an dieser Stelle, mit allem davor und danach'],
      ['Herunterladen', 'Clip als MP4 und Bild als JPG'],
      ['Schützen', 'Clip und Bild werden nie automatisch gelöscht (siehe unten)'],
      ['Fehlalarm', 'dieses Objekt an genau dieser Stelle künftig ignorieren'],
      ['＋ Zum Training', 'Bild in die Trainingsdaten übernehmen (nur Admin)'],
      ['Papierkorb', 'Ereignis und Aufnahme löschen (Recht „Ereignisse löschen“)'],
    ])}
  ` },
  { id: 'korrigieren', t: 'Gesicht korrigieren', k: 'falsch erkannt korrigieren wer ist das niemand davon lernen', h: `
    <p>Ist im Ereignis ein Gesicht zu sehen, steht darunter der erkannte Name oder „Wer ist das?“.</p>
    ${LIST('Über den <b>Pfeil rechts</b> im Feld eine bekannte Person auswählen – oder einen neuen Namen eintippen. Beim Tippen wird die Liste gefiltert, mit ↑/↓ und Enter geht es auch per Tastatur.',
      '<b>„Speichern & lernen“</b>: Das Gesicht wird als Referenz für diese Person gespeichert. Ein neuer Name legt die Person automatisch an.',
      '<b>„Niemand davon“</b>: Die Zuordnung wird entfernt. Hatte CamSpire das Gesicht zuvor automatisch gelernt, werden diese falschen Referenzen sofort gelöscht.')}
  ` },
  { id: 'fehlalarm', t: 'Fehlalarm markieren', k: 'fehlalarm türknauf jacke statue schatten ignorieren ignorierte stellen', h: `
    <p><b>„Fehlalarm“</b> merkt sich Objektart und Position. Taucht an genau dieser Stelle wieder dasselbe auf, entsteht
    kein Ereignis mehr. Typisch für Türknäufe, Jacken an der Garderobe, Statuen oder Poster.</p>
    <p>Rückgängig machen: ${P('Einstellungen → Kameras → Kamera bearbeiten → Ignorierte Stellen')}.</p>
    ${TIP('Unbewegte Dinge lösen ohnehin selten etwas aus, wenn „Nur bewegte Objekte“ unter Erkennung aktiv ist (Standard).')}
  ` },
  { id: 'schuetzen', t: 'Geschützte Ereignisse', k: 'schützen schutz archiv nicht löschen kopie aufbewahren beweis', h: `
    <p>Geschützte Ereignisse werden <b>nie automatisch gelöscht</b>, weder nach Ablauf der Speicherdauer noch beim Erreichen der
    Speicher-Obergrenze, und lassen sich auch nicht versehentlich löschen. Erst „Schutz aufheben“ macht sie wieder normal.</p>
    <p>Zusätzlich kann eine Kopie (MP4 + JPG) an einem zweiten Ort angelegt werden, und bestimmte Ereignisse lassen sich
    automatisch schützen. Siehe <a data-go="record#r-archiv">Geschützte Ereignisse einrichten</a>.</p>
  ` },
  { id: 'ki-markierung', t: 'KI-Beschreibung und KI-Prüfung am Ereignis', k: 'ki beschreibung satz fehlalarm prüfung umbenannt sprachmodell', h: `
    <p>Ist die KI-Beschreibung aktiv, steht am Ereignis ein Satz wie „Paketbote in gelber Jacke legt einen Karton vor die Tür“.</p>
    <p>Mit <b>Erkennung prüfen</b> schaut die KI sich zusätzlich jede neue Erkennung im Bildausschnitt an:</p>
    ${LIST('Sieht sie nichts (Schatten, Spiegelung, Türknauf), wird das Ereignis als <b>KI: Fehlalarm?</b> markiert, blass angezeigt und nicht gemeldet.',
      'Sieht sie etwas anderes (Person statt Hund), wird das Ereignis umbenannt und markiert.')}
    <p>Einrichtung: <a data-go="detect#d-genai">KI-Beschreibung</a>.</p>
  ` },
  { id: 'tag', t: 'Tag im Überblick', k: 'tageszusammenfassung zusammenfassung tag überblick video highlights', h: `
    <p>Unter Ereignisse → <b>„Tag im Überblick“</b> gibt es für jeden Tag einen kurzen Clip mit den Höhepunkten: Titelkarte,
    dann je Ereignis ein paar Sekunden mit Uhrzeit, Kamera und ggf. KI-Beschreibung. Gezeigt wird der Moment rund um das
    beste Bild des Ereignisses – genau das Bild, zu dem Beschreibung und erkannter Name gehören. Mehrere Ereignisse derselben
    Kamera kurz hintereinander werden zu einem zusammengefasst. Wichtiges kommt zuerst
    (Klingel, Pakete, Sabotage, Geräusche, bekannte Personen).</p>
    <p>Der Clip entsteht automatisch jeden Abend. Für andere Tage: Tag wählen und „Für diesen Tag erstellen“.
    Einstellungen: <a data-go="detect#d-summary">Tageszusammenfassung</a>.</p>
  ` },
]},
// ============================================================ 5
{ id: 'faces', t: 'Gesichter', icon: 'faces', s: [
  { id: 'lernen', t: 'So lernt die Gesichtserkennung', k: 'gesichtserkennung lernen referenz auto lernen funktionsweise', h: `
    ${STEPS('Erkennt CamSpire ein Gesicht, das es nicht kennt, landet es unter <b>Gesichter → Unbekannt</b>. Ähnliche Gesichter werden automatisch zu Gruppen zusammengefasst.',
      'Du benennst eine Gruppe einmal oder ordnest sie einer bestehenden Person zu. Alle Bilder der Gruppe werden zu Referenzen.',
      'Ab jetzt erkennt CamSpire die Person. Bei sicheren Treffern aus einem <b>neuen Blickwinkel oder Licht</b> lernt es selbst weitere Referenzen dazu (markiert mit „Auto“).',
      'Pro Person werden höchstens so viele Referenzen gespeichert wie unter „Max. Referenzen pro Person“ eingestellt. Die ähnlichsten fliegen zuerst raus.')}
    ${TIP('Am Anfang lohnt es sich, ein paar Tage lang die unbekannten Gruppen zu benennen. Danach läuft es fast von allein.')}
  ` },
  { id: 'unbekannt', t: 'Unbekannte Gesichter benennen', k: 'unbekannt gruppe zuordnen vorschlag vielleicht verwerfen benennen', h: `
    <p>Jede Gruppe zeigt eine Bildleiste. Darunter:</p>
    ${FIELDS([
      ['„Vielleicht …?“ – Ja', 'CamSpire schlägt eine ähnliche bekannte Person vor. „Ja“ ordnet die Gruppe ihr zu.'],
      ['Wer ist das? – Zuordnen', 'Über den Pfeil rechts eine bekannte Person auswählen oder einen neuen Namen eintippen. Gibt es die Person schon, wird zugeordnet, sonst neu angelegt.'],
      ['Papierkorb', 'Gruppe verwerfen (z. B. Fremde, Fehlerkennungen).'],
    ])}
  ` },
  { id: 'personen', t: 'Personen verwalten', k: 'person anlegen foto hochladen umbenennen referenzbild entfernen löschen', h: `
    ${LIST('<b>Person anlegen</b> und 3–5 gute Fotos hochladen (frontal, scharf, verschiedene Lichtverhältnisse).',
      '<b>Umbenennen</b> ändert den Namen überall, auch in alten Ereignissen.',
      'Über einem Referenzbild zeigt die Maus die <b>Qualität</b>. Schlechte oder falsche Bilder mit ✕ entfernen.',
      'Bilder mit „Foto“ wurden hochgeladen, mit „Auto“ selbst gelernt.')}
    <p>Wann eine Person zuletzt gesehen wurde, erscheint auch in Home Assistant (mit der Integration).</p>
  ` },
  { id: 'stufen', t: 'Empfindlichkeit je Kamera (Stufe 1–5)', k: 'stufe empfindlichkeit level streng gesichter selten erkannt kamera', h: `
    <p>Nicht jede Kamera sieht Gesichter gleich gut. Deshalb lässt sich die Gesichtserkennung pro Kamera in fünf Stufen einstellen:
    ${P('Einstellungen → Kameras → Kamera bearbeiten → Gesichter-Empfindlichkeit')} oder gesammelt unter ${P('Einstellungen → Gesichter → Gesichtserkennung je Kamera')}.</p>
    ${TABLE(['Stufe', 'Verhalten', 'Gut für'], [
      ['1', 'sehr streng – nur große, scharfe, frontale Gesichter', 'Kamera direkt an der Tür, sehr wenige Verwechslungen'],
      ['2', 'streng', ''], ['3', 'normal', 'die meisten Kameras'],
      ['4', 'empfindlich – auch kleinere oder seitliche Gesichter', 'Hof, Einfahrt'],
      ['5', 'sehr empfindlich', 'weit entfernte Kameras, dafür mehr Fehlzuordnungen'],
    ])}
    <p>Die Stufe verändert Mindestgröße, Mindestqualität und Erkennungsschwelle gemeinsam.</p>
  ` },
  { id: 'auswertung', t: 'Auswertung: warum Gesichter fehlen', k: 'statistik auswertung zu klein kein gesicht qualität geprüft', h: `
    <p>Unter ${P('Einstellungen → Gesichter → Auswertung je Kamera')} siehst du pro Kamera, wie viele Personen geprüft wurden und
    warum kein Gesicht verwendet wurde:</p>
    ${FIELDS([
      ['Person zu klein', 'die Person ist im Erkennungsbild zu klein → Erkennungs-Stream auf Hauptstream stellen oder höhere Auflösung'],
      ['kein Gesicht', 'Person von hinten oder Gesicht verdeckt – normal'],
      ['Gesicht zu klein', 'Gesicht unter der Mindestgröße → höhere Stufe oder Hauptstream'],
      ['Qualität zu gering', 'unscharf, Bewegungsunschärfe, Gegenlicht → Belichtung/Shutter an der Kamera anpassen oder höhere Stufe'],
      ['verwendet', 'Anteil der Gesichter, die tatsächlich ausgewertet wurden'],
    ])}
  ` },
  { id: 'tipps-gesicht', t: 'Tipps für bessere Gesichtserkennung', k: 'verbessern tipps auflösung 720p hauptstream gegenlicht nacht ir', h: `
    ${LIST('Gesichter brauchen etwa <b>40 Pixel Breite</b> im Erkennungsbild. Mit Substream in 640×360 klappt das nur aus der Nähe.',
      'Erkennungs-Stream auf <b>Hauptstream</b> stellen (wird automatisch auf höchstens 1920 px verkleinert).',
      'Kamera auf Kopfhöhe und möglichst frontal ausrichten, nicht steil von oben.',
      'Gegen Gegenlicht: WDR/HLC an der Kamera einschalten.',
      'Nachts helfen kurze Belichtungszeiten gegen Bewegungsunschärfe.',
      'Falsche Zuordnungen sofort korrigieren, damit nichts Falsches dazugelernt wird.')}
    ${WARN('Erfasst eine Kamera öffentlichen Raum oder Nachbargrundstücke, ist Gesichtserkennung dort rechtlich heikel (DSGVO). Schalte sie für solche Kameras aus und nutze Privatsphäre-Masken.')}
  ` },
]},
// ============================================================ 6
{ id: 'notify', t: 'Benachrichtigungen & Alarm', icon: 'bell', s: [
  { id: 'push-an', t: 'Push-Meldungen aktivieren', k: 'push benachrichtigung aktivieren handy test senden https', h: `
    ${STEPS(`${P('Einstellungen → Mein Konto → Benachrichtigungen')} öffnen.`,
      '<b>„Auf diesem Gerät aktivieren“</b> tippen und die Nachfrage des Browsers erlauben.',
      'Mit <b>„Test senden“</b> prüfen, ob die Meldung ankommt.',
      'Filter einstellen (siehe nächster Abschnitt).')}
    <p>Jedes Gerät hat seine eigenen Einstellungen. Das Handy kann also nur Personen melden, das Tablet alles.</p>
    ${NOTE('Push im Browser braucht <b>HTTPS</b>. Auf dem iPhone muss CamSpire als Web-App auf dem Home-Bildschirm installiert sein. Die Android-App koppelt sich selbst und nutzt verschlüsselten Push.')}
  ` },
  { id: 'push-filter', t: 'Was gemeldet wird (Filter pro Gerät)', k: 'filter kameras bei gesichter kennzeichen nur wenn scharf zonen pause ruhezeit cooldown', h: `
    ${FIELDS([
      ['Aktiv', 'Meldungen für dieses Gerät an oder aus'],
      ['Kameras', '„Alle“ oder einzelne Kameras'],
      ['Bei', 'Personen, Fahrzeuge, Tiere'],
      ['Gesichter', 'alle Personen, nur Unbekannte oder nur Bekannte'],
      ['Kennzeichen', 'alle Fahrzeuge, nur unbekannte oder nur bekannte Kennzeichen'],
      ['Nur wenn scharf', 'meldet nur, solange CamSpire scharf ist'],
      ['Nur in Zonen/Linien', 'nur Ereignisse in den gewählten Zonen oder an Linien; nichts gewählt = überall'],
      ['Linie überquert / Verweilen', 'eigene Meldung, die die vorige ersetzt'],
      ['Türklingel', 'kommt immer, auch wenn unscharf'],
      ['Pakete', 'abgelegt und weggenommen'],
      ['Geräusche', 'Glasbruch, Rauchmelder usw. – Rauchmelder kommt immer'],
      ['Sabotage-Verdacht', 'Kamera verdeckt, verdreht, unscharf oder ausgefallen'],
      ['Pause zwischen Meldungen', 'Mindestabstand pro Kamera und Objektart, verhindert Meldungsfluten'],
      ['Ruhezeit', 'in diesem Zeitraum keine Meldungen (z. B. 23:00 bis 06:30)'],
    ])}
    ${NOTE('Erkennung, Aufnahme und Home Assistant laufen unabhängig von diesen Filtern immer weiter. Die Filter betreffen nur die Meldungen.')}
  ` },
  { id: 'push-knoepfe', t: 'Knöpfe in der Meldung', k: 'clip ansehen stumm 1 stunde stummschalten meldung knopf', h: `
    ${LIST('<b>▶ Clip ansehen</b> öffnet das Ereignis und spielt die Aufnahme sofort ab.',
      '<b>🔕 1 Std. stumm</b> schaltet dieses Gerät eine Stunde stumm, ohne die App zu öffnen. Unter Benachrichtigungen lässt sich das wieder aufheben.')}
    <p>Erkennt CamSpire ein Gesicht oder Kennzeichen, steht der Name in der Meldung („Max – Haustür“). Mit KI-Beschreibung
    wird der Text still durch den beschreibenden Satz ersetzt, sobald er fertig ist.</p>
  ` },
  { id: 'scharf', t: 'Scharf / unscharf und Zeitplan', k: 'scharf unscharf alarm modus zeitplan schalter schild immer scharf', h: `
    <p>Das <b>Schild-Symbol</b> schaltet CamSpire scharf oder unscharf. „Unscharf“ pausiert nur die Meldungen mit
    „nur wenn scharf“, die Aufnahme läuft weiter. Den Modus wählst du unter ${P('Einstellungen → Alarm & Kennzeichen')}:</p>
    ${FIELDS([
      ['Immer scharf', 'das Schild ist ohne Funktion, alles wird gemeldet'],
      ['Per Schalter', 'du schaltest selbst (Schild, Home Assistant, Schnellkachel der Android-App)'],
      ['Nach Zeitplan', 'scharf in festen Zeitfenstern, z. B. Mo–So 22–6 Uhr. Mit „＋ Zeitfenster“ weitere hinzufügen.'],
    ])}
    ${TIP('In Home Assistant gibt es <code>switch.camspire_nvr_scharf</code>. Damit kannst du automatisch scharf schalten, wenn niemand zu Hause ist.')}
  ` },
  { id: 'klingel', t: 'Türklingel', k: 'klingel doorbell gong klingeln vollbild ring', h: `
    <p>Im Kamera-Editor <b>„Ist eine Türklingel“</b> einschalten. Ausgelöst wird das Klingeln über:</p>
    ${LIST('<b>Home Assistant:</b> Aktion <code>camspire.ring</code> (Integration) oder <code>mqtt.publish</code> auf <code>camspire/&lt;kamera&gt;/ring</code>',
      '<b>HTTP:</b> <code>GET/POST https://&lt;camspire&gt;/api/cameras/&lt;kamera&gt;/ring?token=csp_…</code> (Shelly, Node-RED, Klingeltaster)',
      '<b>MQTT:</b> beliebige Nachricht auf <code>camspire/&lt;kamera&gt;/ring</code>')}
    <p>Dann öffnet sich in der offenen App das Live-Bild als Vollbild mit Gong, alle Geräte bekommen eine Push-Meldung
    (auch unscharf), und es entsteht ein Ereignis „Klingel“ mit Bild und Aufnahme. Mit der Android-App erscheint
    die Klingel als Vollbild über dem Sperrbildschirm.</p>
  ` },
  { id: 'pakete', t: 'Paket-Erkennung', k: 'paket karton abgelegt weggenommen zusteller paket-zone', h: `
    ${STEPS('Im Kamera-Editor eine Zone um die Fläche vor der Tür zeichnen.', 'Bei dieser Zone <b>„Paket-Zone“</b> einschalten und speichern.',
      'Die Freitextsuche muss aktiv sein (sie nutzt dasselbe KI-Modell).')}
    <p>CamSpire merkt sich, wie die leere Fläche aussieht. Nachdem ein Zusteller da war, wird verglichen. Liegt dort etwas Neues
    und die KI erkennt ein Paket, einen Karton oder eine Tüte, kommt <b>📦 Paket abgelegt</b>. Wird es wieder weggenommen,
    kommt <b>📦 Paket weggenommen</b>, wenn möglich mit erkanntem Gesicht.</p>
  ` },
  { id: 'kennzeichen', t: 'Kennzeichenerkennung', k: 'kennzeichen nummernschild auto bekannt lesen plate anpr', h: `
    <p>Im Kamera-Editor <b>„Kennzeichenerkennung“</b> einschalten. Bei Fahrzeugen sucht CamSpire das Nummernschild und liest es
    mehrfach. Erst wenn die Lesungen übereinstimmen, gilt das Kennzeichen. Dafür wird das Bild aus dem Hauptstream geholt.</p>
    <p>Unter ${P('Einstellungen → Alarm & Kennzeichen → Bekannte Kennzeichen')} trägst du Kennzeichen mit Namen ein (ein Zeichen
    Toleranz). Dann heißt es „Papa – Einfahrt“ statt „Auto“. „Mindest-Sicherheit“: niedriger liest mehr, aber auch mehr Fehllesungen.</p>
    ${TIP('Am besten klappt es mit einer Kamera, die die Einfahrt nah und frontal sieht. Nachts braucht es ausreichend IR-Licht und eine kurze Belichtungszeit.')}
  ` },
  { id: 'kein-push', t: 'Es kommen keine Meldungen an', k: 'keine push kommt nicht an problem fehler 1 von 1 benachrichtigung funktioniert nicht', h: `
    ${STEPS('Unter Mein Konto → Benachrichtigungen prüfen, ob <b>Aktiv</b> eingeschaltet ist und das Gerät nicht <b>stummgeschaltet</b> ist.',
      '<b>Ruhezeit</b> und <b>Nur wenn scharf</b> prüfen. Ist CamSpire unscharf?',
      '„Test senden“: Kommt die Testmeldung nicht an, liegt es an Gerät oder Zustellung, nicht an den Filtern.',
      'Am Handy: Benachrichtigungen für Browser bzw. App in den Systemeinstellungen erlauben, Energiesparmodus für die App abschalten.',
      'Push deaktivieren und neu aktivieren. Dabei wird das Gerät neu registriert.',
      'Läuft die <b>KI-Prüfung</b> mit „Push erst nach Prüfung“, werden als Fehlalarm erkannte Ereignisse bewusst nicht gemeldet.',
      'Im <b>Protokoll</b> nach „push“ filtern.')}
  ` },
]},
// ============================================================ 7
{ id: 'cameras', t: 'Kameras einrichten', icon: 'cam', s: [
  { id: 'c-neu', t: 'Kamera hinzufügen', k: 'kamera hinzufügen neu rtsp adresse hersteller vorlage hikvision dahua reolink tapo testen', h: `
    ${STEPS(`${P('Einstellungen → Kameras → ＋ Kamera hinzufügen')}.`, '<b>Name</b> vergeben (z. B. „Einfahrt“). Die ID wird daraus erzeugt.',
      'Unter <b>Verbindung</b> Hersteller, IP-Adresse, Benutzer und Passwort eintragen und <b>„Adressen erzeugen“</b> tippen. Vorlagen gibt es für Hikvision, Dahua, Reolink, Tapo, Axis, Foscam, Uniview und allgemein ONVIF.',
      'Bei Haupt- und Substream jeweils <b>„Testen“</b>: Es erscheinen Codec, Auflösung, Bildrate und ein Vorschaubild.',
      'Speichern. Die Kamera erscheint sofort in der Live-Ansicht.')}
    ${FIELDS([
      ['Hauptstream', 'volle Auflösung – für Aufnahme und Großansicht'],
      ['Substream', 'kleine Auflösung – für Erkennung und Live-Raster. Optional, aber dringend empfohlen.'],
      ['ID', 'für MQTT und Home Assistant (a–z, 0–9, _). Nachträglich änderbar: Aufnahmen und Ereignisse werden übernommen, in Home Assistant entstehen neue Entitäten.'],
    ])}
    ${TIP('Passt keine Vorlage, steht die RTSP-Adresse im Handbuch der Kamera. Sie sieht meist so aus: <code>rtsp://benutzer:passwort@192.168.1.50:554/…</code>')}
  ` },
  { id: 'c-onvif', t: 'Kameras im Netzwerk suchen (ONVIF)', k: 'onvif suche finden netzwerk scannen streams abrufen port ports 8899 2020 8000 rtsp ws-discovery', h: `
    <p><b>„Kameras im Netzwerk suchen“</b> findet Kameras automatisch. Gefundene Kamera wählen, Benutzer und Passwort eintragen,
    <b>„Streams abrufen“</b> und <b>„Als Kamera übernehmen“</b>.</p>
    <p>Gesucht wird auf drei Wegen gleichzeitig: ONVIF-Rundruf, dieselbe Anfrage direkt an jede Adresse im Netz und ein Scan aller üblichen ONVIF-Ports
    (80, 8000, 8080, 8899, 2020, 5000, 88, 888 und weitere) mit echter ONVIF-Prüfung. Das klappt auch, wenn CamSpire in Docker ohne Host-Netzwerk läuft (z. B. unter Windows).</p>
    ${LIST('<b>Netzwerk:</b> wird automatisch erkannt. Klappt das nicht, oben eintragen, z. B. <code>192.168.1.0/24</code> – mehrere mit Komma, auch einzelne Adressen oder Bereiche wie <code>192.168.1.20-60</code>.',
      '<b>Weitere Geräte mit RTSP:</b> antworten nicht auf ONVIF, liefern aber Video – meist ist ONVIF in der Kamera abgeschaltet. Einschalten oder mit Hersteller-Vorlage anlegen.',
      '<b>Keine Streams trotz Kamera:</b> Viele Kameras haben ein eigenes ONVIF-Konto (z. B. Tapo: „Kamerakonto“ in der App, Hikvision: ONVIF-Benutzer unter Netzwerk → Erweitert).')}
  ` },
  { id: 'c-erkennung', t: 'Erkennung pro Kamera', k: 'erkennung aktiv stream fps bilder pro sekunde auflösung nvdec objekte bewegung empfindlichkeit mindestgröße', h: `
    ${FIELDS([
      ['Erkennung aktiv', 'schaltet die KI-Erkennung für diese Kamera ein oder aus (Live und Aufnahme laufen weiter)'],
      ['Erkennungs-Stream', 'Substream (sparsam) oder Hauptstream (besser für Gesichter und kleine Objekte)'],
      ['Bilder pro Sekunde', '1–15. Mehr = schnellere Reaktion und genauere Verfolgung, aber mehr GPU-Last. 5 fps reichen meist.'],
      ['Auflösung', '„automatisch“ übernimmt die Stream-Auflösung, sonst eigene Breite × Höhe'],
      ['GPU-Dekodierung (NVDEC)', 'dekodiert auf der Grafikkarte. Bei Problemen ausschalten, dann übernimmt der Prozessor.'],
      ['Objekte', 'globale Auswahl übernehmen oder eigene Objektarten für diese Kamera'],
      ['Gesichtserkennung', 'an/aus für diese Kamera'],
      ['Gesichter-Empfindlichkeit', 'Stufe 1 (streng) bis 5 (empfindlich), siehe <a data-go="faces#stufen">Gesichter</a>'],
      ['Kennzeichenerkennung', 'liest Nummernschilder (nutzt dafür den Hauptstream)'],
      ['Bewegungsempfindlichkeit', 'kleiner = empfindlicher. Die KI rechnet nur, wenn sich etwas bewegt.'],
      ['Mindestgröße Bewegung', 'Anteil des Bildes, der sich bewegen muss. Höher stellen bei Regen, Schnee, Insekten.'],
    ])}
  ` },
  { id: 'c-zonen', t: 'Zonen, Linien, Masken und Privatsphäre', k: 'zone linie maske privatsphäre zeichnen punkte stolperdraht verweilen richtung editor schwärzen', h: `
    <p>Im Abschnitt <b>Zonen, Linien & Masken</b> wählst du links einen Eintrag und klickst dann ins Kamerabild, um Punkte zu
    setzen. Punkte lassen sich ziehen, ein Doppelklick entfernt einen Punkt.</p>
    ${FIELDS([
      ['Zone', 'ein benannter Bereich, z. B. „tor“. Ereignisse merken sich, in welchen Zonen das Objekt war. Optional <b>„Verweilen melden nach … s“</b>: bleibt ein Objekt so lange darin (Herumlungern), gibt es eine eigene Meldung. Optional <b>„Paket-Zone“</b>.'],
      ['Linie', 'ein Stolperdraht von A nach B. Gemeldet wird das Überqueren, in beide Richtungen oder nur in bzw. gegen Pfeilrichtung (z. B. nur „rein aufs Grundstück“). Objektarten lassen sich einschränken.'],
      ['Maske', 'blendet einen Bereich nur für die <b>Erkennung</b> aus (Bäume, Straße, Zeitstempel). Im Bild bleibt er sichtbar.'],
      ['Privatsphäre', 'schwärzt den Bereich <b>überall</b>: Live-Bild, Aufnahmen, Snapshots, Ereignisbilder und RTSP-Restream (Nachbargrundstück, Fenster gegenüber).'],
      ['Nur Ereignisse in Zonen', 'Objekte außerhalb aller Zonen, die auch keine Linie überqueren, lösen nichts aus'],
    ])}
    ${NOTE('Privatsphäre-Masken werden mit der Grafikkarte ins Video eingebrannt (NVENC) und kosten pro Kamera etwas GPU-Leistung. Der RTSP-Port 8554 liefert im lokalen Netz zusätzlich den ungeschwärzten Rohstream, deshalb diesen Port nie ins Internet freigeben.')}
    ${TIP('Zum Prüfen in der Großansicht den Knopf „Rahmen“ einschalten: Zonen, Linien, Masken und Bewegung werden eingeblendet.')}
  ` },
  { id: 'c-ignoriert', t: 'Ignorierte Stellen', k: 'ignoriert fehlalarm rückgängig stelle', h: `
    <p>Hier stehen alle Stellen, die per „Fehlalarm“ im Ereignis markiert wurden, mit Objektart. Mit ✕ wird eine Stelle wieder
    freigegeben.</p>
  ` },
  { id: 'c-sabotage', t: 'Sabotage und Geräusche pro Kamera', k: 'sabotage geräusche mikrofon glasbruch rauchmelder hund kamera', h: `
    ${FIELDS([
      ['Sabotage-Erkennung', 'meldet, wenn die Kamera verdeckt, unscharf, verdreht oder ausgefallen ist. Pro Kamera abschaltbar.'],
      ['Geräusche erkennen', 'Geräusche auswählen, auf die diese Kamera hören soll. Braucht ein Mikrofon und Ton im Stream.'],
    ])}
    <p>Globale Einstellungen: <a data-go="detect#d-tamper">Sabotage-Erkennung</a> und <a data-go="detect#d-sound">Geräusch-Erkennung</a>.</p>
  ` },
  { id: 'c-ptz', t: 'PTZ einrichten (schwenken, neigen, zoomen)', k: 'ptz onvif port verfolgen ausgangsposition tempo richtung umkehren bildverzögerung', h: `
    ${STEPS('<b>„PTZ über ONVIF“</b> einschalten.', '<b>ONVIF-Port</b> eintragen (oft 80, 8000, 8080, bei Tapo 2020).',
      'Adresse, Benutzer und Passwort leer lassen, dann werden sie aus der Stream-Adresse übernommen.',
      '<b>„Verbindung testen“</b>. Danach stehen die Presets zur Auswahl.')}
    ${FIELDS([
      ['Automatisch verfolgen', 'hält ein sich bewegendes Objekt fließend in der Bildmitte (siehe unten)'],
      ['Auch reine Bewegung verfolgen', 'folgt auch Bewegung, die die KI nicht als Objekt erkennt – hilft nachts, kann aber auch Ästen oder Schatten folgen'],
      ['Verfolgen', 'welche Objektarten verfolgt werden (Personen, Autos, Tiere)'],
      ['Ausgangsposition', 'Preset, zu dem die Kamera danach zurückfährt'],
      ['Zurück nach', 'Wartezeit, bevor sie zurückfährt'],
      ['Tempo', 'Schwenkgeschwindigkeit'],
      ['Richtung prüfen', 'die Kamera schwenkt kurz nach rechts und oben, CamSpire misst, ob die Richtungen stimmen'],
      ['Schwenken/Neigen umkehren', 'falls die Kamera bei „rechts“ nach links oder bei „hoch“ nach unten fährt (kopfüber montiert)'],
      ['Bildverzögerung', 'Startwert, wie spät das Bild auf einen Schwenk-Befehl reagiert. Die echte Verzögerung lernt CamSpire beim Verfolgen selbst – nur ändern, wenn die Kamera anfangs stark pendelt.'],
    ])}
    <h4>So funktioniert das Verfolgen</h4>
    ${LIST('Erfasst wird ein Objekt der gewählten Art, das sich bewegt. Die Kamera regelt ihre Geschwindigkeit zehnmal pro Sekunde nach, damit es in der Mitte bleibt – ohne Ruckeln.',
      'Die Bildverzögerung wird vorausberechnet: die Kamera fährt dorthin, wo das Objekt gleich sein wird. So hinkt sie nicht hinterher und pendelt nicht.',
      'Verliert die KI das Objekt kurz (Dunkelheit, Gegenlicht, halb verdeckt), folgt CamSpire seiner Bewegung an der erwarteten Stelle weiter. Nachts reichen dafür auch schwächere KI-Treffer.',
      'Tempo der Kamera, Verzögerung und Richtung lernt CamSpire beim Verfolgen selbst. In der Großansicht steht, ob gerade über die KI oder über die Bewegung verfolgt wird.',
      'Bleibt das Objekt länger als etwa 2,5 Sekunden unauffindbar, stoppt die Kamera und fährt nach „Zurück nach“ zur Ausgangsposition.')}
    ${TIP('Nachts hilft ausreichend IR-Licht und eine Erkennung auf dem Hauptstream. Folgt die Kamera nachts trotzdem kaum, „Auch reine Bewegung verfolgen“ einschalten und Bäume per Maske ausblenden.')}
    ${NOTE('Zonen, Linien und Masken beziehen sich auf das Bild. Bei schwenkenden Kameras gelten sie nur in der Ausgangsposition.')}
  ` },
  { id: 'c-aufnahme', t: 'Aufnahme und Live-Bild pro Kamera', k: 'aufnahmemodus kamera behalten tage schnellstart h264 umwandlung live transcode', h: `
    ${FIELDS([
      ['Aufnahmemodus', 'Global (Standard übernehmen), Nur Ereignisse, Daueraufnahme oder Aus'],
      ['Ereignisse behalten', 'Tage, leer = globaler Wert'],
      ['Daueraufnahme behalten', 'Tage, leer = globaler Wert'],
      ['Schnellstart & H.264-Umwandlung', '<b>Automatisch:</b> Live-Raster über den vorgewärmten Schnellstart-Stream. <b>Immer umwandeln:</b> auch die Großansicht wird umgewandelt (hilft bei H.265 und Browsern ohne H.265). <b>Aus:</b> Originalstream, spart GPU, startet aber langsamer.'],
    ])}
  ` },
  { id: 'c-kamera-empfehlung', t: 'Empfohlene Einstellungen an der Kamera', k: 'iframe gop keyframe h265 smart codec bitrate kamera einstellungen empfehlung', h: `
    ${TABLE(['Einstellung (an der Kamera)', 'Empfehlung', 'Warum'], [
      ['I-Frame-Intervall / GOP', 'gleich der Bildrate (z. B. 25 bei 25 fps)', 'Großansicht startet sofort, Vorlauf beginnt exakt'],
      ['H.264+ / H.265+ / Smart Codec', 'aus', 'erzeugt sehr lange Keyframe-Abstände'],
      ['Codec Hauptstream', 'H.265', 'halber Speicherplatz bei gleicher Qualität'],
      ['Substream', '640×360 bis 1280×720, H.264', 'sparsame Erkennung, schnelles Live-Raster'],
      ['Bildrate', '15–25 fps Haupt-, 5–15 fps Substream', ''],
      ['Zeitstempel im Bild', 'aus oder per Maske abdecken', 'die Ziffern ändern sich ständig = Bewegung'],
    ])}
  ` },
  { id: 'c-loeschen', t: 'Kamera löschen', k: 'kamera entfernen löschen', h: `
    <p>Im Kamera-Editor oben rechts auf den Papierkorb tippen. Die Kamera wird aus Live, Erkennung und Home Assistant entfernt.
    Vorhandene Aufnahmen bleiben bis zum Ablauf der Speicherdauer erhalten.</p>
  ` },
]},
// ============================================================ 8
{ id: 'detect', t: 'Erkennung & KI', icon: 'detect', s: [
  { id: 'd-yolo', t: 'Objekterkennung', k: 'yolo recheneinheit gpu cpu mindest-sicherheit bestätigung nur bewegte objekte stillstand objekte feinabstimmung', h: `
    <p>${P('Einstellungen → Erkennung → Objekterkennung (YOLO)')}:</p>
    ${FIELDS([
      ['Recheneinheit', 'Automatisch (GPU, wenn vorhanden), NVIDIA GPU (CUDA) oder Prozessor (CPU). Die Anzeige daneben sagt, ob eine GPU erkannt wurde.'],
      ['GPU-Nummer', 'nur bei mehreren Grafikkarten'],
      ['Mindest-Sicherheit', 'globale Untergrenze für alle Objekte. Höher = weniger Fehlalarme, aber evtl. verpasste Objekte.'],
      ['Bestätigung nach', 'so viele Treffer in Folge, bevor ein Ereignis entsteht. Filtert kurze Fehlerkennungen.'],
      ['Nur bewegte Objekte', 'Ereignis erst, wenn sich das Objekt bewegt hat. Verhindert Fehlalarme durch Türknäufe, Jacken, Statuen, Poster.'],
      ['Stillstand nach', 'z. B. geparktes Auto: danach endet das Ereignis, statt ewig weiterzulaufen'],
      ['Welche Objekte erkennen?', 'Personen, Fahrzeugarten und Tierarten auswählen'],
      ['Feinabstimmung pro Objekt', 'eigene Mindest-Sicherheit und Mindestgröße je Objektart (z. B. Katzen strenger, weil oft verwechselt)'],
    ])}
    ${TIP('Viele Fehlalarme? Zuerst Masken setzen, dann „Mindest-Sicherheit“ für die betroffene Objektart erhöhen und zuletzt die KI-Prüfung einschalten.')}
  ` },
  { id: 'd-suche', t: 'Freitextsuche', k: 'suche nach bildinhalt clip freitext', h: `
    <p><b>Suche nach Bildinhalt</b> schaltet die Freitextsuche in den Ereignissen ein. Jedes Ereignisbild wird dafür einmal von
    einem KI-Modell auf der GPU beschrieben. Die Paket-Erkennung braucht diese Funktion ebenfalls.</p>
  ` },
  { id: 'd-tamper', t: 'Sabotage-Erkennung', k: 'sabotage verdeckt unscharf verdreht offline aufnahme-lücke tag nacht umschaltung', h: `
    <p>Meldet per Push, als Ereignis und in Home Assistant, wenn eine Kamera blind ist:</p>
    ${LIST('<b>verdeckt / zugesprüht / dunkel</b> – Bild plötzlich fast einfarbig (langsame Dämmerung zählt nicht)',
      '<b>unscharf</b> – Schärfe weit unter dem gelernten Normalwert (beschlagen, verschmiert)',
      '<b>verdreht oder zugestellt</b> – Szene passt nicht mehr zur gelernten Ansicht',
      '<b>offline</b> – Kamera liefert keine Bilder', '<b>Aufnahme-Lücke</b> – Aufnahme schreibt keine Segmente mehr')}
    ${FIELDS([
      ['Aktiv', 'global an/aus (pro Kamera zusätzlich abschaltbar)'],
      ['Melden nach', 'so lange muss der Zustand anhalten (verdreht: mindestens 30 s)'],
      ['Kamera offline nach', 'Sekunden ohne Bild'],
      ['Aufnahme-Lücke nach', 'Sekunden ohne neue Aufnahmesegmente'],
    ])}
    <p>Nach dem Start lernt CamSpire die Szene etwa zwei Minuten lang. Für <b>Tag und Nacht</b> (Farbe und Infrarot) merkt es sich
    getrennte Referenzbilder, sodass die Umschaltung keinen Alarm auslöst.</p>
  ` },
  { id: 'd-sound', t: 'Geräusch-Erkennung', k: 'geräusch audio glasbruch rauchmelder hundegebell schrei sirene babyweinen knall autoalarm klopfen empfindlichkeit', h: `
    <p>Kameras mit Mikrofon hören auf Glasbruch, Rauchmelder, Hundegebell, Schreie, Sirenen, Babyweinen, Knall, Autoalarm,
    Klingelton und Klopfen. Welche Geräusche, stellst du pro Kamera ein.</p>
    ${FIELDS([
      ['Empfindlichkeit', 'kleiner = empfindlicher, aber mehr Fehlalarme'],
      ['Gleiches Geräusch erneut nach', 'Mindestabstand zwischen zwei Meldungen desselben Geräuschs'],
    ])}
    <p>Rauchmelder und Glasbruch melden sich auch in Ruhezeiten, der Rauchmelder auch unscharf.</p>
  ` },
  { id: 'd-genai', t: 'KI-Beschreibung (lokales Sprachmodell)', k: 'ki genai ollama sprachmodell beschreibung qwen gemma llava modell prüfen verify fehlalarm lm studio', h: `
    <p>Ein Bild-Sprachmodell auf deinem Server beschreibt jedes Ereignis in einem Satz und prüft Erkennungen auf Fehlalarme.
    Es geht nichts ins Internet.</p>
    <h4>Ollama einrichten</h4>
    <pre>docker run -d --gpus all --name ollama -p 11434:11434 \\
  -v ollama:/root/.ollama --restart unless-stopped ollama/ollama
docker exec ollama ollama pull qwen2.5vl:3b</pre>
    <p>Das Modell muss vollständig in den <b>freien</b> Grafikspeicher passen (CamSpire selbst braucht etwa 2 GB):
    bei 6–8 GB <code>qwen3-vl:4b-instruct</code>, <code>qwen3-vl:2b-instruct</code> oder <code>gemma3:4b</code>, ab 12 GB <code>qwen3-vl:8b-instruct</code>. Qwen3-VL braucht Ollama 0.12.7 oder neuer.
    Mit <code>docker exec ollama ollama ps</code> siehst du, ob es zu 100 % auf der GPU läuft.</p>
    ${FIELDS([
      ['Aktiv', 'KI-Beschreibung an/aus'],
      ['Server-Art', 'Ollama oder OpenAI-kompatibel (LM Studio, vLLM, LocalAI …)'],
      ['Adresse', 'vom CamSpire-Container aus erreichbar, z. B. <code>http://SERVER-IP:11434</code>'],
      ['Modell', '„Modelle laden“ zeigt die vorhandenen Modelle zur Auswahl'],
      ['API-Schlüssel', 'nur für Server, die einen verlangen'],
      ['Für', 'bei welchen Ereignissen beschrieben wird'],
      ['Push-Meldung ergänzen', 'ersetzt die Meldung still, sobald die Beschreibung fertig ist'],
      ['Kameranamen voranstellen', 'setzt den Kameranamen vor jede Beschreibung, z. B. „Kamera Hoftor: …“ – zuverlässig, auch wenn das Modell die Anweisung vergisst'],
      ['Erkannte Personen immer nennen', 'kommt der Name einer erkannten Person im Satz nicht vor, wird er vorangestellt: „Kamera Hoftor · Melanie: Eine Frau öffnet das Tor.“'],
      ['Erkennung prüfen', 'die KI schaut sich jede neue Erkennung im Bildausschnitt an: Fehlalarme werden markiert, falsche Zuordnungen (Person/Tier) korrigiert'],
      ['Push erst nach Prüfung', 'die Meldung kommt 1–3 s später, dafür ohne Fehlalarme. Wartet höchstens 10 s, dann wird ungeprüft gemeldet.'],
      ['Grafikkarte prüfen', 'zeigt, wie viel des Modells im Grafikspeicher liegt (grün = 100 %). Ist ein Teil auf dem Prozessor, wird es deutlich langsamer. „Laden &amp; prüfen“ lädt das Modell vorher.'],
      ['Kontextlänge', 'Standard 4096. Größere Werte belegen viel Grafikspeicher und drängen das Modell auf den Prozessor.'],
      ['Anweisung', 'der Text, mit dem das Modell gefragt wird. Platzhalter: <code>{personen}</code> (Satz mit den erkannten Namen, sonst „Nenne keine Namen.“), <code>{namen}</code>, <code>{kamera}</code>, <code>{kennzeichen}</code>, <code>{uhrzeit}</code>.'],
    ])}
    <p><b>„Mit aktuellem Kamerabild testen“</b> zeigt sofort, was das Modell sieht, wie lange es braucht und ob es auf der Grafikkarte läuft.
    Ins Feld daneben einen Namen eintragen, um <code>{personen}</code> auszuprobieren – CamSpire tut dann so, als wäre diese Person erkannt.</p>
    <h4>Erkannte Personen in der Beschreibung</h4>
    <p>Mit <code>{personen}</code> in der Anweisung bekommt das Modell die Namen, die die Gesichtserkennung zugeordnet hat, und schreibt z. B.
    „Max trägt einen Karton zur Haustür“. Unbekannte Personen werden nicht benannt.</p>
    ${TIP('Größere Modelle beschreiben genauer und verwechseln seltener (z. B. Person mit langen Haaren und Hund). Wenn der Grafikspeicher reicht, lohnt sich ein Schritt nach oben.')}
  ` },
  { id: 'd-summary', t: 'Tageszusammenfassung', k: 'tageszusammenfassung uhrzeit länge höchstens aufbewahren push', h: `
    ${FIELDS([
      ['Automatisch erstellen', 'jeden Abend einen Clip erzeugen'],
      ['Uhrzeit', 'wann der Clip entsteht (Standard 23:30)'],
      ['Länge je Ereignis', 'Sekunden pro Ereignis'],
      ['Höchstens', 'maximale Anzahl Ereignisse, Wichtiges zuerst'],
      ['Aufbewahren', 'wie viele Tage die Clips bleiben'],
      ['Push-Meldung', 'Meldung, sobald die Zusammenfassung fertig ist'],
    ])}
  ` },
]},
// ============================================================ 9
{ id: 'facecfg', t: 'Gesichter-Einstellungen', icon: 'faces', s: [
  { id: 'f-global', t: 'Globale Einstellungen', k: 'erkennungs-schwelle automatisch dazulernen schwelle lernen max referenzen gruppierung', h: `
    <p>${P('Einstellungen → Gesichter')}:</p>
    ${FIELDS([
      ['Aktiv', 'Gesichtserkennung insgesamt an oder aus'],
      ['Erkennungs-Schwelle', 'höher = strenger, weniger Verwechslungen, dafür öfter „unbekannt“'],
      ['Automatisch dazulernen', 'sichere Treffer aus neuem Blickwinkel werden als Referenz gespeichert'],
      ['Schwelle fürs Lernen', 'nur sehr sichere Treffer lernen. Lieber hoch lassen, sonst lernt CamSpire Fehler.'],
      ['Max. Referenzen pro Person', 'Obergrenze gespeicherter Referenzbilder'],
      ['Gruppierung Unbekannter', 'höher = feinere Gruppen (weniger Mischgruppen, aber mehr Gruppen pro Person)'],
    ])}
    <p>Darunter stehen die <b>Stufen je Kamera</b> und die <b>Auswertung je Kamera</b>, siehe Kapitel <a data-go="faces#stufen">Gesichter</a>.</p>
  ` },
]},
// ============================================================ 10
{ id: 'record', t: 'Aufnahme & Speicher', icon: 'record', s: [
  { id: 'r-modus', t: 'Aufnahmemodus und Qualität', k: 'aufnahme modus ereignisse daueraufnahme qualität substream ton vorlauf nachlauf', h: `
    ${FIELDS([
      ['Modus', '<b>Nur Ereignisse</b> spart viel Platz, <b>Daueraufnahme</b> nimmt alles auf, <b>Aus</b> nimmt nichts auf. Pro Kamera abweichend einstellbar.'],
      ['Qualität', 'Hauptstream oder Substream (etwa 1/10 der Größe)'],
      ['Ton aufnehmen', 'Ton mit speichern, wenn die Kamera ihn liefert'],
      ['Vorlauf', 'Sekunden vor dem Ereignis, aus dem RAM-Puffer – kostet keinen Plattenplatz'],
      ['Nachlauf', 'Sekunden nach dem Ende des Ereignisses'],
    ])}
    <p>Aufnahmen sind 1:1-Kopien des Kamerastreams ohne Neukodierung. Überlappende Ereignisse landen in <b>einem</b> Clip.</p>
  ` },
  { id: 'r-dauer', t: 'Speicherdauer und Obergrenze', k: 'speicherdauer tage behalten obergrenze gb löschen aufräumen platz', h: `
    ${FIELDS([
      ['Ereignisse behalten', 'Tage für Ereignis-Aufnahmen und Snapshots'],
      ['Daueraufnahme behalten', 'Tage für Aufnahmen ohne Ereignis. Abschnitte mit Ereignissen bleiben so lange wie Ereignisse.'],
      ['Speicher-Obergrenze', 'in GB. Wird sie erreicht, werden die ältesten Aufnahmen zuerst gelöscht. Zusätzlich bleiben immer mindestens 5 % des Datenträgers frei.'],
    ])}
    <p>Faustregel: 4-MP-Kamera, H.265, rund 40 Ereignisse am Tag à 20 s → etwa 150–300 MB pro Tag und Kamera.
    Daueraufnahme braucht ein Vielfaches (bei 4 Mbit/s etwa 40 GB pro Tag und Kamera).</p>
    <p>Sofort aufräumen: ${P('Einstellungen → System → Speicher aufräumen')}.</p>
  ` },
  { id: 'r-ort', t: 'Speicherort: lokal, NAS, NFS oder Ordner', k: 'speicherort nas smb synology nfs ordner netzwerkfestplatte freigabe verbindung testen cifs', h: `
    ${FIELDS([
      ['Lokal', 'im Media-Ordner des Containers'],
      ['Netzwerkfestplatte (SMB)', 'NAS-Adresse, Freigabe (bei Synology der Name des freigegebenen Ordners), Benutzer, Passwort, SMB-Version (Synology/QNAP/Windows: 3.0, FRITZ!Box: 3.0 oder 2.0)'],
      ['NFS', 'NAS-Adresse und Export-Pfad (z. B. <code>/volume1/surveillance</code>). Auf dem NAS die IP des Servers für NFS freigeben.'],
      ['Ordner', 'ein Ordner, der auf dem Host eingebunden und in <code>docker-compose.yml</code> als Volume angegeben ist (z. B. <code>/mnt/nas:/nas</code>)'],
      ['Unterordner', 'Ordner innerhalb der Freigabe'],
      ['Weitere Mount-Optionen', 'für Fortgeschrittene'],
    ])}
    <p><b>„Ziel testen“</b> prüft Anmeldung und Schreibrechte. Datenbank, Snapshots und Gesichter bleiben immer lokal.
    Fällt das NAS aus, schreibt CamSpire lokal weiter und verbindet sich automatisch neu.</p>
    ${NOTE('„Kernelmodul fehlt“: einmalig auf dem Server <code>sudo modprobe cifs</code>. In einer unprivilegierten Proxmox-LXC funktioniert das Einbinden im Container nicht – dann die Freigabe auf dem Host einbinden und „Ordner“ wählen.')}
  ` },
  { id: 'r-archiv', t: 'Geschützte Ereignisse: Kopie und Automatik', k: 'archiv kopie webdav nextcloud cloud automatisch schützen geschützt', h: `
    ${FIELDS([
      ['Kopie anlegen in', 'Keine Kopie, Netzwerkfestplatte (Unterordner auf der Aufnahme-Freigabe), Ordner im Container oder Cloud per WebDAV'],
      ['WebDAV-Adresse', 'Nextcloud: <code>https://cloud…/remote.php/dav/files/NAME/</code>, Synology: WebDAV Server (Port 5006)'],
      ['Benutzer / Passwort', 'für WebDAV am besten ein App-Passwort verwenden'],
      ['Ordner', 'Zielordner der Kopien'],
      ['Automatisch schützen', 'Klingeln, Pakete, Linienüberquerungen und Verweilen sofort schützen'],
    ])}
  ` },
  { id: 'r-snap', t: 'Snapshots', k: 'snapshot jpeg qualität breite bild', h: `
    ${FIELDS([['JPEG-Qualität', 'höher = schärfer, aber größer'], ['Max. Breite', 'größere Bilder werden verkleinert']])}
  ` },
]},
// ============================================================ 11
{ id: 'ha', t: 'Home Assistant', icon: 'ha', s: [
  { id: 'ha-wege', t: 'Zwei Wege: MQTT oder Integration', k: 'home assistant mqtt integration hacs unterschied', h: `
    <p>CamSpire lässt sich auf zwei Arten mit Home Assistant verbinden, auch gleichzeitig:</p>
    ${TABLE(['', 'MQTT', 'Integration (HACS)'], [
      ['Einrichtung', 'Broker eintragen, alles erscheint automatisch', 'über HACS installieren, API-Token'],
      ['Sensoren pro Zone, Linie, Verweilen', '✓', 'teilweise'],
      ['Live-Bild als Kamera', 'Snapshot', '✓ über RTSP'],
      ['„Zuletzt gesehen“ je Person, Medienbrowser, Lovelace-Karte, Dienste', '–', '✓'],
    ])}
  ` },
  { id: 'ha-mqtt', t: 'MQTT einrichten', k: 'mqtt broker mosquitto server port topic präfix discovery', h: `
    ${FIELDS([
      ['MQTT aktiv', 'an'], ['Server', 'IP des Brokers oder <code>core-mosquitto</code>'], ['Port', 'meist 1883'],
      ['Benutzer / Passwort', 'Zugang zum Broker'], ['Topic-Präfix', 'Standard <code>camspire</code>'],
      ['Discovery-Präfix', 'Standard in Home Assistant: <code>homeassistant</code>'],
    ])}
    <p>Mit dem Verbindungstest prüfen. Danach legt CamSpire pro Kamera ein Gerät „CamSpire &lt;Kamera&gt;“ an. Unter
    <b>„Was in Home Assistant erscheint“</b> wählst du, welche Entitäten erzeugt werden.</p>
    ${TABLE(['Entität', 'Beispiel'], [
      ['Person/Fahrzeug/Tier erkannt', '<code>binary_sensor.camspire_einfahrt_person_erkannt</code>'],
      ['Objekt in Zone', '<code>binary_sensor.camspire_einfahrt_person_in_einfahrt</code>'],
      ['Anzahl', '<code>sensor.camspire_einfahrt_anzahl_person</code>'],
      ['Erkanntes Gesicht', '<code>sensor.camspire_einfahrt_erkanntes_gesicht</code>'],
      ['Letzter Snapshot', '<code>camera.camspire_einfahrt_letzte_person</code>'],
      ['Erkennung an/aus', '<code>switch.camspire_einfahrt_erkennung</code>'],
      ['Linie überquert', '<code>event.camspire_einfahrt_linie_strasse</code>'],
      ['Verweilen', '<code>event.camspire_einfahrt_verweilen_in_tor</code>'],
      ['Letztes Kennzeichen', '<code>sensor.camspire_einfahrt_letztes_kennzeichen</code>'],
      ['Scharf', '<code>switch.camspire_nvr_scharf</code>'],
      ['Klingel', '<code>event.camspire_haustur_klingel</code>'],
      ['Paket', '<code>binary_sensor.camspire_haustur_paket_in_tuer</code>'],
      ['Sabotage', '<code>binary_sensor.camspire_…_sabotage</code>'],
      ['KI-Beschreibung', '<code>sensor.camspire_…_letzte_ki_beschreibung</code>'],
    ])}
    <p>Jedes Ereignis kommt zusätzlich als JSON auf <code>camspire/events</code> (<code>type</code>: new, update, end).</p>
  ` },
  { id: 'ha-integration', t: 'Integration über HACS', k: 'hacs integration installieren token rtsp port dienste ring protect export', h: `
    ${STEPS('HACS → ⋮ → <b>Benutzerdefinierte Repositories</b> → Repository-Adresse von CamSpire, Typ <b>Integration</b> → „CamSpire NVR“ installieren → Home Assistant neu starten.',
      `In CamSpire unter ${P('Mein Konto → API-Tokens')} einen Token erstellen (am besten als Admin).`,
      'In Home Assistant: Geräte & Dienste → Integration hinzufügen → <b>CamSpire NVR</b>: Adresse (z. B. <code>http://192.168.1.20:5080</code>) und Token eintragen.',
      'Unter <b>Konfigurieren</b> den RTSP-Port eintragen (Standard 8554).')}
    <p>Dienste: <code>camspire.ring</code>, <code>camspire.protect_event</code>, <code>camspire.export_event</code>
    (MP4 nach <code>/media/camspire</code>), <code>camspire.ptz_preset</code>, <code>camspire.arm</code>.
    Das HA-Ereignis <code>camspire_event</code> enthält <code>camera</code>, <code>type</code>, <code>name</code>, <code>plate</code> und <code>event_id</code>.</p>
  ` },
  { id: 'ha-karte', t: 'Lovelace-Karte', k: 'lovelace karte dashboard camspire-card zeitachse', h: `
    <p>Die Integration registriert die Karte automatisch, sie heißt „CamSpire“ in der Kartenauswahl:</p>
    <pre>type: custom:camspire-card
camera: camera.camspire_einfahrt
hours: 24      # Länge der Zeitachse
events: 6      # Vorschaubilder darunter (0 = aus)</pre>
    <p>Oben Live-Bild, darunter eine Mini-Zeitachse mit Vorschau beim Überfahren und die letzten Ereignisse.</p>
  ` },
  { id: 'ha-live', t: 'Live-Bild in Home Assistant', k: 'rtsp restream generische kamera webrtc camera karte stream', h: `
    <p>CamSpire stellt jeden Stream per RTSP bereit, die Kamera wird dadurch nicht zusätzlich belastet:</p>
    ${LIST('Stream: <code>rtsp://SERVER:8554/einfahrt</code> (Substream: <code>…/einfahrt_sub</code>)',
      'Standbild: <code>http://SERVER:5080/api/cameras/einfahrt/latest.jpg?boxes=0&amp;token=csp_…</code>')}
  ` },
  { id: 'ha-blueprint', t: 'Blueprint: Benachrichtigungen aufs Handy', k: 'blueprint vorlage benachrichtigung companion app handy automation import home assistant', h: `
    <p>Für Meldungen über die Home-Assistant-App gibt es eine fertige Vorlage. Import in Home Assistant unter
    ${P('Einstellungen → Automationen & Szenen → Blueprints → Blueprint importieren')} mit der Adresse:</p>
    <pre>https://github.com/rhineworks-code/CamSpire-NVR/blob/main/blueprints/automation/camspire/benachrichtigungen.yaml</pre>
    ${STEPS('In CamSpire unter Mein Konto → API-Tokens einen Token erstellen (am besten für einen eigenen Benutzer nur mit „Ereignisse ansehen“ und „Download“).',
      'Blueprint importieren und „Automation erstellen“.',
      'Kameras aus der Liste wählen (Kameras der CamSpire-Integration), Handys wählen, CamSpire-Adresse und Token eintragen. Zonen und Personennamen werden mit Komma getrennt eingetragen.',
      'Filter und Darstellung nach Wunsch einstellen, speichern.')}
    ${FIELDS([
      ['Was gemeldet wird', 'Objektarten, Zonen, Gesichter (nur Unbekannte/Bekannte, bestimmte Personen nie)'],
      ['Wann', 'nur wenn ein Schalter an ist (z. B. scharf), nur wenn bestimmte Personen weg sind, Zeitfenster, zusätzlicher Zustand, Pause'],
      ['Inhalt', 'Titel und Text frei (mit Platzhaltern wie <code>{{ name }}</code>, <code>{{ beschreibung }}</code>), Bild, Knöpfe „Clip ansehen“, „Live“, „Stumm schalten“'],
      ['Ergänzen', 'Gesicht, Kennzeichen und KI-Beschreibung werden still nachgetragen; eine ausgeschlossene Person entfernt die Meldung wieder'],
    ])}
    ${TIP('Für verschiedene Wünsche einfach mehrere Automationen aus derselben Vorlage anlegen, z. B. eine für die Klingel (dringend, immer) und eine für Personen nachts.')}
  ` },
  { id: 'ha-beispiel', t: 'Beispiel-Automationen', k: 'automation beispiel yaml klingel unbekannte person nachts', h: `
    <h4>Klingel aus Home Assistant an CamSpire</h4>
    <pre>triggers:
  - trigger: state
    entity_id: binary_sensor.reolink_doorbell_besucher
    to: "on"
actions:
  - action: camspire.ring
    data:
      camera: camera.camspire_haustur</pre>
    <h4>Unbekannte Person nachts an der Einfahrt</h4>
    <pre>triggers:
  - trigger: mqtt
    topic: camspire/events
conditions:
  - "{{ trigger.payload_json.type == 'end' }}"
  - "{{ trigger.payload_json.label == 'person' }}"
  - "{{ trigger.payload_json.sub_label is none }}"
  - condition: time
    after: "22:00:00"
    before: "06:00:00"
actions:
  - action: notify.mobile_app_handy
    data:
      message: "Unbekannte Person an der Einfahrt"</pre>
  ` },
]},
// ============================================================ 12
{ id: 'network', t: 'Netzwerk & Fernzugriff', icon: 'net', s: [
  { id: 'n-webrtc', t: 'WebRTC', k: 'webrtc adresse kandidaten port 8555 ip fernzugriff', h: `
    <p>WebRTC liefert das Live-Bild mit minimaler Verzögerung. Unter ${P('Einstellungen → Netzwerk')} trägst du die Adressen
    ein, unter denen der Server erreichbar ist. <b>„Diese Server-IP“</b> trägt die lokale IP ein. Mehrere Adressen mit Komma
    trennen, z. B. lokale IP und öffentliche Adresse.</p>
    <p>Für Zugriff von unterwegs Port <b>8555 TCP und UDP</b> im Router weiterleiten. Ohne WebRTC läuft das Bild über MSE
    auf der normalen Webadresse, mit etwas mehr Verzögerung.</p>
  ` },
  { id: 'n-https', t: 'HTTPS und Reverse-Proxy', k: 'https nginx proxy manager cloudflare zertifikat websockets reverse proxy domain', h: `
    <p>Für Push-Meldungen, Passkeys und die Android-App braucht CamSpire eine <b>HTTPS-Adresse</b>. Am einfachsten über einen
    Reverse-Proxy (z. B. Nginx Proxy Manager mit Let’s Encrypt) auf Port 5080.</p>
    ${WARN('Im Proxy unbedingt <b>„Websockets Support“</b> einschalten, sonst bleiben Live-Bild und Aktualisierungen hängen.')}
  ` },
  { id: 'n-ports', t: 'Ports', k: 'ports 5080 8554 8555 belegt port is already allocated env', h: `
    ${TABLE(['Port', 'Wofür', 'Ins Internet?'], [
      ['5080', 'Oberfläche und API', 'nur über HTTPS-Proxy'], ['8554', 'RTSP-Restream (Home Assistant)', '<b>nein</b>'],
      ['8555 TCP/UDP', 'WebRTC', 'ja, für Live-Bild unterwegs'],
    ])}
    <p>Ist ein Port schon belegt („port is already allocated“), neben <code>docker-compose.yml</code> eine <code>.env</code> mit
    <code>CAMSPIRE_RTSP_PORT=8564</code> bzw. <code>CAMSPIRE_WEBRTC_PORT=8565</code> anlegen und die WebRTC-Adresse anpassen.</p>
  ` },
]},
// ============================================================ 13
{ id: 'users', t: 'Benutzer & Sicherheit', icon: 'users', s: [
  { id: 'u-anlegen', t: 'Benutzer anlegen', k: 'benutzer anlegen rolle admin rechte vorlage familie nur ansehen kameras deaktivieren', h: `
    <p>${P('Einstellungen → Benutzer → ＋ Benutzer anlegen')} (nur Admin). Rolle <b>Admin</b> darf alles, Rolle <b>Benutzer</b>
    bekommt einzelne Rechte und optional nur <b>bestimmte Kameras</b>.</p>
    ${TABLE(['Recht', 'erlaubt'], [
      ['Live-Bild ansehen', 'Live-Ansicht'], ['Verlauf & Aufnahmen abspielen', 'Seite Verlauf'], ['Ereignisse ansehen', 'Ereignisliste und Clips'],
      ['Clips/Ausschnitte herunterladen', 'Download von Clips und Ausschnitten'],
      ['Ereignisse löschen & Gesichter korrigieren', 'löschen, schützen, Fehlalarm, Gesichter im Ereignis korrigieren'],
      ['Gesichter verwalten', 'Seite Gesichter: Personen anlegen, benennen'], ['Erkennung ein-/ausschalten', 'Erkennung je Kamera pausieren'],
      ['Scharf/unscharf schalten', 'Schild-Symbol'], ['Kameras schwenken/zoomen (PTZ)', 'PTZ-Steuerung in der Großansicht'],
      ['Systemseite ansehen', 'Einstellungen → System: Status, Protokoll, Neustart'], ['Einstellungen ändern', 'alle Einstellungen außer Benutzer und Trainingsdaten'],
    ])}
    <p>Vorlagen: <b>Nur ansehen</b> (Live, Ereignisse), <b>Familie</b> (plus Verlauf, Download, Ereignisse verwalten),
    <b>Alles außer Einstellungen</b>. Mit dem Schalter <b>Gesperrt</b> lässt sich ein Benutzer vorübergehend aussperren, ohne ihn zu löschen.</p>
  ` },
  { id: 'u-konto', t: 'Mein Konto', k: 'profil passwort ändern anzeigename abmelden', h: `
    <p>Unter ${P('Einstellungen → Mein Konto')} änderst du Anzeigenamen und Passwort, verwaltest Passkeys, angemeldete Geräte,
    API-Tokens, Benachrichtigungen, die App-Sperre und meldest dich ab.</p>
  ` },
  { id: 'u-passkey', t: 'Fingerabdruck, Face ID, Passkeys', k: 'passkey fingerabdruck face id windows hello biometrie anmelden', h: `
    <p><b>„Passkey auf diesem Gerät hinzufügen“</b> richtet die Anmeldung per Fingerabdruck, Face ID oder Windows Hello ein.
    Danach auf der Anmeldeseite „Anmelden mit Fingerabdruck / Face ID“ tippen.</p>
    ${NOTE('Passkeys funktionieren nur über HTTPS und gelten für genau die Adresse, unter der sie angelegt wurden.')}
  ` },
  { id: 'u-geraete', t: 'Angemeldete Geräte', k: 'geräte sitzungen abmelden fremdes gerät', h: `
    <p>Zeigt alle Geräte und Browser, auf denen du angemeldet bist, mit letzter Nutzung. Unbekannte Geräte mit dem Papierkorb abmelden.</p>
  ` },
  { id: 'u-token', t: 'API-Tokens', k: 'api token home assistant bearer csp schlüssel', h: `
    <p>Tokens erlauben Programmen wie Home Assistant den Zugriff ohne Passwort. <b>„Token erstellen“</b>, Namen vergeben, Token
    kopieren – er wird nur einmal angezeigt. Nutzung: <code>?token=csp_…</code> an der Adresse oder Header
    <code>Authorization: Bearer csp_…</code>. Löschen entzieht sofort den Zugriff.</p>
  ` },
  { id: 'u-sperre', t: 'App-Sperre (PIN, Muster, Fingerabdruck)', k: 'app-sperre sperre pin muster fingerabdruck sperren entsperren vergessen', h: `
    <p>Unter ${P('Mein Konto → App-Sperre')} wird CamSpire auf diesem Gerät gesperrt:</p>
    ${FIELDS([
      ['Sperren', '<b>Sofort beim Verlassen</b> (dann zeigt auch die App-Übersicht nichts) oder nach 5, 10 bzw. 30 Minuten ohne Benutzung'],
      ['PIN', 'mindestens 4 Ziffern'], ['Muster', 'mindestens 4 Punkte verbinden'],
      ['Fingerabdruck / Gesicht', 'über einen Passkey des Geräts, vom Server geprüft'],
      ['Als Standard', 'welche Methode beim Entsperren zuerst angeboten wird'], ['Jetzt sperren', 'sofort sperren'],
    ])}
    <p>PIN und Muster liegen nur als Hash auf dem Gerät. Nach 5 Fehlversuchen wächst die Wartezeit.
    <b>„Vergessen? Abmelden“</b> setzt die Sperre zurück, danach ist eine Anmeldung mit Passwort nötig.</p>
  ` },
  { id: 'u-schutz', t: 'Schutz gegen Angriffe', k: 'sicherheit brute force fehlversuche verzögerung', h: `
    <p>Nach 5 falschen Anmeldeversuchen wird die Anmeldung zunehmend verzögert. Gib CamSpire nur über HTTPS frei, gib den
    RTSP-Port nie ins Internet frei und nutze für jeden Menschen ein eigenes Konto mit passenden Rechten.</p>
  ` },
]},
// ============================================================ 14
{ id: 'system', t: 'System & Wartung', icon: 'system', s: [
  { id: 's-status', t: 'Status-Übersicht', k: 'status gpu erkennung inferenz fps speicher kameras keyframe aktivität dienste', h: `
    <p>Oben unter ${P('Einstellungen → System')} steht der aktuelle Zustand:</p>
    ${FIELDS([
      ['GPU', 'Auslastung, Speicher und Temperatur der Grafikkarte'],
      ['Erkennung', 'Recheneinheit (CUDA oder CPU) und Rechenzeit pro Bild'],
      ['Sabotage / Geräusche / KI-Beschreibung', 'ob die Funktionen laufen und was zuletzt passiert ist'],
      ['Gesichtserkennung', 'Modelle und Anzahl Personen'],
      ['Speicher', 'belegt, frei, Obergrenze; „Speicher aufräumen“ löscht sofort alles Fällige'],
      ['Kameras', 'pro Kamera Bildrate, Auflösung, Codec und <b>Keyframe-Abstand</b> (über 2,5 s rot)'],
      ['Aktivität', 'Ereignisse der letzten 7 Tage nach Uhrzeit'],
      ['Dienste', 'go2rtc, MQTT, NAS und weitere'],
    ])}
  ` },
  { id: 's-update', t: 'Updates & Versionsgeschichte', k: 'update aktualisieren version updater watchtower einspielen versionsgeschichte changelog änderungen neu', h: `
    <p>Unter <b>Einstellungen → Updates</b> (nur Admin) siehst du die installierte und die neueste Version.
    <b>„Nach Updates suchen“</b> und <b>„Jetzt einspielen“</b>: CamSpire sichert vorher Datenbank und
    <code>config.yml</code> (die letzten 5 Sicherungen bleiben), dann holt der Updater das neue Image und startet CamSpire neu.
    Nach ein bis zwei Minuten lädt die Seite von selbst neu.</p>
    <p>Alternativ auf dem Server: <code>./update.sh</code> oder <code>docker compose pull &amp;&amp; docker compose up -d</code>.</p>
    <p>Darunter steht die <b>Versionsgeschichte</b>: jede Version zum Aufklappen mit allen Änderungen. Die installierte Version ist markiert,
    ein noch nicht eingespieltes Update steht mit „neu – noch nicht installiert“ ganz oben. Was es ändert, zeigt auch die Update-Karte unter „Was ist neu“.</p>
    ${NOTE('Steht nach dem Update weiter die alte Version da: <code>docker logs camspire-updater</code> prüfen. Der Updater muss einmalig mit <code>./update.sh</code> eingerichtet sein.')}
  ` },
  { id: 's-speicher', t: 'Arbeitsspeicher begrenzen', k: 'arbeitsspeicher ram speicher voll oom killer grenze limit mem_limit camspire_mem_limit prozesse beendet absturz', h: `
    <p>Unter <i>Einstellungen → System</i> zeigt die Karte <b>Arbeitsspeicher</b>, wie viel CamSpire belegt, die Grenze und welche Teile (Erkennung, Live-Streams, ffmpeg je Kamera) wie viel brauchen.</p>
    ${LIST('<b>Feste Grenze (empfohlen):</b> in der <code>.env</code> z. B. <code>CAMSPIRE_MEM_LIMIT=6g</code> eintragen, dann <code>docker compose up -d</code>. Der Installer setzt sie automatisch auf etwa 60 % des Arbeitsspeichers (Windows: 80 % dessen, was Docker Desktop zur Verfügung steht).',
      '<b>Selbst aufräumen:</b> Ab 80 % gibt CamSpire Speicher frei, ab 92 % leert es zusätzlich Warteschlangen (KI-Beschreibung, Bildsuche), startet einen auffällig großen ffmpeg neu und schickt Admins höchstens stündlich eine Meldung.',
      '<b>Eigene Grenze:</b> unter <i>System → Arbeitsspeicher</i> – kleiner als die Docker-Grenze, damit CamSpire früher aufräumt.')}
    ${NOTE('Ohne Grenze kann bei vollem Speicher das Betriebssystem beliebige Programme beenden. Mit Grenze trifft es höchstens CamSpire selbst – der Container startet dann von allein neu.')}
  ` },
  { id: 's-neu', t: 'Kameras neu laden und Neustart', k: 'neu laden neustart restart hängt reload', h: `
    ${FIELDS([
      ['Kameras neu laden', 'baut alle Kamera-Verbindungen und go2rtc neu auf – hilft bei hängendem Bild'],
      ['CamSpire neu starten', 'startet den Dienst neu, dauert etwa 20–40 Sekunden'],
    ])}
  ` },
  { id: 's-sicherung', t: 'Sicherung und Wiederherstellung', k: 'backup sicherung wiederherstellen import export zip yaml umzug', h: `
    ${FIELDS([
      ['Komplett-Sicherung', 'Einstellungen, Kameras, Zonen, Benutzer, Gesichter, Kennzeichen und Ereignisliste als ZIP (ohne Videos)'],
      ['Sicherung einspielen', 'ersetzt alle Einstellungen und Daten, danach Neustart'],
      ['Nur Einstellungen', 'Export und Import der <code>config.yml</code>'],
    ])}
    ${TIP('Für einen Umzug auf einen neuen Server: Komplett-Sicherung herunterladen, CamSpire neu installieren, beim ersten Start ein Admin-Konto anlegen und die Sicherung einspielen.')}
  ` },
  { id: 's-log', t: 'Protokoll', k: 'log protokoll fehler logs filter stufe herunterladen', h: `
    <p>Das Protokoll läuft live mit. Filtern nach Stufe (Info, Warnung, Fehler) und Suchbegriff (z. B. Kameraname),
    „Pause“ hält die Anzeige an, der Download speichert es als Datei – ideal, um es bei Problemen weiterzugeben.</p>
  ` },
  { id: 's-reset', t: 'Werkseinstellungen', k: 'werkseinstellungen zurücksetzen reset alles löschen', h: `
    <p>Setzt alles auf den Auslieferungszustand zurück. <b>„Aufnahmen behalten“</b> lässt Videos, Snapshots und Clips auf der
    Platte. Zur Bestätigung <b>ZURÜCKSETZEN</b> eintippen.</p>
    ${WARN('Benutzer, Gesichter, Kameras und Einstellungen sind danach weg. Vorher eine Komplett-Sicherung herunterladen.')}
  ` },
]},
// ============================================================ 15
{ id: 'training', t: 'Trainingsdaten', icon: 'training', s: [
  { id: 't-wozu', t: 'Wozu Trainingsdaten?', k: 'training trainieren datensatz modell verbessern eigene kameras', h: `
    <p>Unter ${P('Einstellungen → Trainingsdaten')} (nur Admin) sammelst du Bilder deiner Kameras und rahmst alle Objekte darauf
    richtig ein. Daraus entsteht ein Datensatz, mit dem sich das Erkennungsmodell gezielt auf deine Kameras nachtrainieren lässt –
    z. B. damit der Türknauf nie wieder als Person gilt.</p>
  ` },
  { id: 't-bilder', t: 'Bilder hinzufügen und einrahmen', k: 'bilder hinzufügen rahmen einrahmen vorschlag bestätigen fehlalarm schwierig', h: `
    ${STEPS('Bilder hinzufügen: im Ereignis-Fenster „＋ Zum Training“ oder oben „+ Aktuelles Kamerabild“.',
      'Die Erkennung schlägt Rahmen vor (gestrichelt). Prüfen, korrigieren, Fehlendes ergänzen.',
      'Jedem Rahmen die richtige Bezeichnung geben: oben in der Schnellauswahl antippen oder mit <b>L</b> die Suche öffnen.',
      'Rahmen um Dinge, die fälschlich erkannt wurden, als <b>Fehlalarm</b> markieren.',
      'Kaum erkennbare Objekte als <b>schwierig</b> markieren.',
      '<b>Bestätigen</b>: Nur bestätigte Bilder kommen in den Export. Bilder ganz ohne Rahmen sind ausdrücklich erwünscht (Hintergrund).')}
  ` },
  { id: 't-labels', t: 'Bezeichnungen: 80 Objekte und eigene', k: 'bezeichnung eigene neue objekt briefkasten spielzeugauto alltagsgegenstände anlegen umbenennen zusammenführen klasse label', h: `
    <p>Unter ${P('Trainingsdaten → Bezeichnungen')} stehen alle Dinge, die du einrahmen kannst:</p>
    ${LIST('<b>80 bekannte Objekte</b>, die das Modell schon kennt – von Person und Auto über Rucksack, Koffer, Ball und Fahrrad bis Stuhl, Topfpflanze und Handy, nach Gruppen sortiert.',
      '<b>Paket, Kennzeichen, Gesicht</b>',
      '<b>Eigene Bezeichnungen</b> wie „Briefkasten“, „Spielzeugauto“ oder „Mülltonne“. Anlegen oben im Feld oder direkt im Editor: suchen und „＋ … als neue Bezeichnung anlegen“.')}
    <p>Normal angezeigt werden nur die Bezeichnungen, die du nutzt, eigene und überwachte. „alle anzeigen“ blendet den Rest ein.
    Eigene Bezeichnungen lassen sich umbenennen und löschen. Beim Löschen einer benutzten Bezeichnung kannst du ihre Rahmen in eine andere
    übernehmen (zusammenführen), z. B. „Spielzeug-Auto“ in „Spielzeugauto“.</p>
    <h4>Wie viele Beispiele?</h4>
    ${TABLE(['', 'zu wenig', 'erste Ergebnisse', 'genug', 'sehr gut'], [
      ['bekannte Objekte', 'unter 17', '17–49', 'ab 50', 'ab 100'],
      ['eigene Bezeichnungen', 'unter 50', '50–149', 'ab 150', 'ab 300'],
    ])}
    <p>Der Balken an jeder Bezeichnung zeigt den Stand. Gezählt werden Rahmen auf bestätigten Bildern.</p>
    ${TIP('Eigene Bezeichnungen lohnen sich vor allem gegen Verwechslungen: Ein Spielzeugauto, das als Auto gemeldet wird, als „Spielzeugauto“ einrahmen. Für unbewegliche Dinge wie den Briefkasten ist eine Zone meist der bessere Weg – als Bezeichnung hilft er nur, wenn er fälschlich als Person oder Paket erkannt wird.')}
    ${NOTE('Damit das Modell neue Bezeichnungen tatsächlich erkennt, muss es mit dem exportierten Datensatz nachtrainiert werden. Im Export behalten die 80 bekannten Objekte ihre Original-Nummern, eigene folgen danach.')}
  ` },
  { id: 't-tasten', t: 'Tastenkürzel im Editor', k: 'tastenkürzel shortcuts tastatur w entf tab', h: `
    ${TABLE(['Taste', 'Funktion'], [
      [K('W'), 'neuer Rahmen'], [K('Entf'), 'Rahmen löschen'], [K('Tab'), 'nächster Rahmen'],
      [K('L'), 'Bezeichnung suchen oder neu anlegen'], [`${K('1')} … ${K('9')}`, 'Bezeichnung aus der Schnellauswahl'],
      [`${K('S')} / ${K('Shift', 'S')}`, 'nächste / vorige Bezeichnung der Schnellauswahl'], [K('D'), 'schwierig'], [K('X'), 'Fehlalarm'],
      ['Pfeiltasten', 'Rahmen verschieben'], [`${K('Shift')} + Pfeile`, 'Rahmengröße ändern'], [K('F'), 'nur gewählten Rahmen zeigen'],
      [K('Leertaste'), 'bestätigen und nächstes Bild'], [K('Esc'), 'Auswahl aufheben'],
    ])}
  ` },
  { id: 't-export', t: 'Export', k: 'export yolo datensatz data.yaml herunterladen', h: `
    <p><b>„⬇ Datensatz (YOLO)“</b> lädt Bilder, Rahmen und <code>data.yaml</code> als ZIP. Der Datensatz ist direkt mit
    gängigen YOLO-Trainingswerkzeugen nutzbar. Je mehr bestätigte Bilder (auch leere Hintergründe), desto besser – sinnvoll ab
    einigen hundert Bildern.</p>
  ` },
]},
// ============================================================ 16
{ id: 'look', t: 'Darstellung', icon: 'look', s: [
  { id: 'l-design', t: 'Designs', k: 'design theme eisbonbon ios macos material google matrix hoher kontrast farben dunkel', h: `
    <p>${P('Einstellungen → Darstellung')}. Jedes Design ändert nicht nur Farben, sondern auch Formen, Rahmen, Schrift,
    Navigation, Bedienelemente und Symbole. Die Wahl gilt pro Gerät.</p>
    ${TABLE(['Design', 'Kennzeichen'], [
      ['CamSpire', 'Standard: Türkis/Indigo, abgerundete Karten'],
      ['Eisbonbon', 'Frostglas mit Kristall-Verlaufsrahmen, Schneeglitzer, leuchtende Symbole'],
      ['iOS (Glas)', 'durchscheinende Glasflächen, große Titel, Pillen-Knöpfe, grüne Schalter, gefüllte Symbole'],
      ['macOS', 'Fenster-Look mit Ampel-Punkten, Seitenleiste, kleine Knöpfe, Titelleiste'],
      ['Google (Material)', 'Navigationsleiste mit Pillen-Markierung, Flächen statt Rahmen, Material-Schalter und -Chips'],
      ['Matrix', 'Terminal: Schreibmaschinenschrift, Zeichenregen, Scanlines, [KNÖPFE]'],
      ['Hoher Kontrast', 'Schwarz/Weiß/Gelb, dicke Rahmen, größere Schrift, deutliche Fokus-Markierung'],
    ])}
  ` },
  { id: 'l-breite', t: 'Breite der Einstellungen', k: 'breite breit schmal gestreckt mittig 75 widescreen monitor ansicht spalten', h: `
    <p>Unter <b>Einstellungen → Darstellung → Breite der Einstellungen</b> legst du fest, wie breit die Einstellungen auf großen Bildschirmen sind (gilt für dieses Gerät):</p>
    ${LIST('<b>Mittig · 75 %</b> (Standard): mittig, drei Viertel der Breite – auf breiten Monitoren stehen die Karten in zwei Spalten.',
      '<b>Gestreckt:</b> ganze Bildschirmbreite, auf sehr breiten Monitoren bis zu drei Spalten.',
      '<b>Normal:</b> schmal und linksbündig wie früher.')}
    <p>Auf Laptops und Handys macht die Einstellung kaum einen Unterschied – dort wird ohnehin die verfügbare Breite genutzt.</p>` },
  { id: 'l-seitenleiste', t: 'Seitenleiste einklappen', k: 'seitenleiste menü einklappen ausklappen schmal symbole navigation strg+b', h: `
    <p>Unten in der Seitenleiste klappt <b>„Einklappen“</b> das Menü auf eine schmale Leiste mit Symbolen ein – mehr Platz für Kamerabilder und Verlauf. Der Pfeil klappt es wieder aus, die Namen stehen beim Darüberfahren als Hinweis. Tastenkürzel: <b>Strg + B</b>. Gilt pro Gerät und bleibt gespeichert; auf dem Handy gibt es stattdessen die Leiste unten.</p>` },
  { id: 'l-sprache', t: 'Sprache', k: 'sprache englisch deutsch english language', h: `
    <p><b>Sprache der Oberfläche</b>: Deutsch oder English, pro Gerät. Das Handbuch ist derzeit nur auf Deutsch verfügbar.</p>
  ` },
]},
// ============================================================ 17
{ id: 'install', t: 'Installation & Betrieb', icon: 'server', s: [
  { id: 'i-varianten', t: 'Varianten & Systemcheck', k: 'variante varianten lite cpu gpu prozessor grafikkarte größe image 9 gb systemcheck empfehlung installer install.sh ollama ki', h: `
    <p>Es gibt drei Varianten von CamSpire. Der Installer prüft vorher den Rechner (Grafikkarte im Container nutzbar, Grafikspeicher, Kerne, Arbeitsspeicher, freier Platz, Anzahl Kameras), <b>empfiehlt</b> eine Variante und lädt nur diese:</p>
    ${TABLE(['Variante', 'Größe ca.', 'Enthält'], [
      ['<b>Grafikkarte</b>', '~9 GB', 'alles; Erkennung und Video-Dekodierung auf der NVIDIA-Karte'],
      ['<b>Prozessor</b>', '~3 GB', 'alles ohne CUDA-Bibliotheken – die KI läuft auf dem Prozessor'],
      ['<b>Lite</b>', '~2 GB', 'Objekte (kleineres Modell), Gesichter, Kennzeichen – ohne Bildsuche und Geräusch-Erkennung'],
    ])}
    <p>Der größte Teil der Grafikkarten-Variante sind die NVIDIA-Bibliotheken (CUDA, cuDNN) – dafür muss auf dem Rechner nur der Grafiktreiber installiert sein. Bei der Grafikkarten-Variante kann der Installer zusätzlich die <b>lokale KI-Beschreibung</b> (Ollama) mit einem passenden Modell einrichten.</p>
    <p>Die installierte Variante steht unter <i>Einstellungen → System → Version & Updates</i>. Updates aus der App bleiben bei der Variante. <b>Wechseln:</b> Installer erneut starten. Nur prüfen: <code>./install.sh --check</code> bzw. <code>camspire-windows.cmd -Check</code>.</p>
  ` },
  { id: 'i-voraus', t: 'Voraussetzungen', k: 'voraussetzungen nvidia treiber container toolkit docker proxmox lxc gpu', h: `
    <p>Für <i>Prozessor</i> und <i>Lite</i> reicht Docker mit Compose ab 2.24. Für die Grafikkarte zusätzlich:</p>
    ${STEPS('NVIDIA-Treiber ab Version 525 (<code>nvidia-smi</code> funktioniert auf dem Host).',
      'NVIDIA Container Toolkit installieren und Docker dafür konfigurieren. Test: <code>docker run --rm --gpus all ubuntu nvidia-smi</code>',
      'In einer Proxmox-LXC müssen die GPU-Geräte durchgereicht und derselbe Treiber ohne Kernelmodul installiert sein.')}
    <p>CUDA und cuDNN bringt das Image selbst mit.</p>
  ` },
  { id: 'i-install', t: 'Installation', k: 'installieren docker compose pull up clone ghcr install.sh', h: `
    <pre>git clone &lt;Repository&gt; ~/camspire-nvr
cd ~/camspire-nvr
./install.sh
docker compose logs -f camspire</pre>
    <p><code>install.sh</code> macht den Systemcheck, empfiehlt eine Variante und startet CamSpire. Ohne Rückfrage: <code>./install.sh --variant gpu|cpu|lite</code> (mit <code>--ki</code> für die lokale KI). Danach <code>http://SERVER:5080</code> öffnen. Die API-Dokumentation steht unter <code>/api/docs</code>.</p>
  ` },
  { id: 'i-windows', t: 'Installation unter Windows', k: 'windows docker desktop wsl wsl2 grafiktreiber treiber nvidia fehler gpu count all powershell cmd', h: `
    <p>CamSpire läuft auch auf einem Windows-PC mit <b>Docker Desktop</b>. Am einfachsten mit dem <b>Setup-Programm</b> <code>CamSpire-Setup.exe</code> (GitHub, Release „windows-setup“): starten, <i>Weiter</i>, <i>Fertig</i>. Fehlt Docker Desktop, installiert das Setup es mit WSL 2 und startet den PC neu – nach der Anmeldung geht es von selbst weiter. Im Startmenü stehen dann <i>CamSpire öffnen</i>, <i>Einrichten oder Variante wechseln</i>, <i>System prüfen</i> und <i>Deinstallieren</i>.</p>
    <p>Von Hand geht es mit <code>camspire-windows.cmd</code> aus dem Repository:</p>
    ${STEPS('Docker Desktop installieren, unter <i>Settings → General</i> „Use the WSL 2 based engine“ und „Start Docker Desktop when you sign in“ einschalten.',
      'Aktuellen NVIDIA-Treiber <b>unter Windows</b> installieren. Im WSL-Linux <b>keinen</b> NVIDIA-Treiber und kein Container Toolkit installieren.',
      'Repository entpacken (z. B. nach <code>C:\\CamSpire</code>) und <code>camspire-windows.cmd</code> doppelklicken (fragt selbst nach Administratorrechten).')}
    <p>Das Skript macht den Systemcheck (Docker, WSL 2, Grafikkarte samt CUDA-Test mit einem kleinen Test-Image, Kerne, Arbeitsspeicher, Platz), empfiehlt eine Variante (siehe <i>Varianten & Systemcheck</i>) und lädt nur diese. Ist die Grafikkarte im Container nicht nutzbar, zeigt es die Meldung von Docker und die häufigsten Ursachen. Erneut starten = aktualisieren oder Variante wechseln.</p>
    ${TIP('<b>Fehler „Grafiktreiber konnte nicht geladen werden“ / „could not select device driver“:</b> Unter WSL 2 geht nur „alle Grafikkarten“. Die Linux-Datei <code>docker-compose.yml</code> fordert genau eine an und scheitert deshalb unter Windows – immer <code>camspire-windows.cmd</code> verwenden.')}
    <p>Für den Dauerbetrieb: Docker Desktop läuft erst nach der Anmeldung (PC sperren statt abmelden), Energiesparmodus im Netzbetrieb abschalten. Die Kamerasuche klappt auch unter Docker Desktop – sie fragt jede Adresse im Heimnetz direkt ab.</p>
  ` },
  { id: 'i-modell', t: 'Größe des Erkennungsmodells', k: 'yolo modell größe yolo11n yolo11s yolo11m vram', h: `
    ${TABLE(['Modell', 'Grafikspeicher', 'Zeit/Bild', 'Wann'], [
      ['yolo11n', '~150 MB', '~2 ms', 'viele Kameras, kleine GPU'], ['yolo11s', '~250 MB', '~3 ms', 'mittlere GPU'],
      ['yolo11m (Standard)', '~500 MB', '~6 ms', 'deutlich weniger Verwechslungen'],
    ])}
    <p>Einstellbar über <code>YOLO_MODEL</code> in <code>docker-compose.yml</code>, danach neu bauen.</p>
  ` },
  { id: 'i-pfade', t: 'Wo liegen die Daten?', k: 'pfade ordner config media clips snapshots datenbank', h: `
    ${TABLE(['Pfad', 'Inhalt'], [
      ['<code>config/config.yml</code>', 'Konfiguration (vorheriger Stand als <code>config.yml.bak</code>)'],
      ['<code>media/clips/&lt;kamera&gt;/&lt;tag&gt;/</code>', 'Ereignis-Clips (MP4)'], ['<code>media/snapshots/</code>', 'Ereignisbilder und Vorschauen'],
      ['<code>media/faces/</code>', 'Gesichts-Referenzen'], ['<code>media/recordings/</code>', 'Daueraufnahme'],
      ['<code>media/camspire.db</code>', 'Datenbank'], ['<code>media/backups/</code>', 'automatische Sicherungen vor Updates'],
    ])}
  ` },
  { id: 'i-sparsam', t: 'Warum CamSpire so sparsam ist', k: 'leistung ressourcen gpu last sparsam bewegung vorfilter', h: `
    ${LIST('<b>Bewegungs-Vorfilter:</b> Die GPU rechnet nur, wenn sich im Bild etwas bewegt.',
      '<b>Keine Neukodierung:</b> Aufnahmen sind 1:1-Kopien des Kamerastreams.',
      '<b>Vorlauf im RAM:</b> Auf die Platte kommt nur, was zu einem Ereignis gehört.',
      '<b>Ein Clip für überlappende Ereignisse.</b>', '<b>Stillstand:</b> Ein geparktes Auto erzeugt kein Dauer-Ereignis.')}
  ` },
]},
// ============================================================ 18
{ id: 'faq', t: 'Fehlerbehebung & FAQ', icon: 'help', s: [
  { id: 'q-fehlalarme', t: 'Zu viele Fehlalarme', k: 'fehlalarme zu viele schatten bäume regen insekten falsch erkannt', h: `
    ${STEPS('Masken über Bäume, Büsche, Straße und Zeitstempel legen.', '„Nur bewegte Objekte“ unter Erkennung eingeschaltet lassen.',
      'Mindest-Sicherheit für die betroffene Objektart unter „Feinabstimmung pro Objekt“ erhöhen.',
      'Bei Regen, Schnee und Insekten „Mindestgröße Bewegung“ erhöhen.', 'Einzelne Stellen per „Fehlalarm“ im Ereignis ignorieren.',
      'KI-Beschreibung mit „Erkennung prüfen“ und „Push erst nach Prüfung“ einschalten.', 'Hartnäckige Fälle als Trainingsdaten sammeln.')}
  ` },
  { id: 'q-tiere', t: 'Person wird als Tier erkannt (oder umgekehrt)', k: 'person hund verwechslung tier katze lange haare', h: `
    <p>Vor allem nachts und von hinten passieren Verwechslungen. Abhilfe: Erkennungs-Stream auf Hauptstream, größeres
    Erkennungsmodell, KI-Prüfung einschalten (korrigiert die Zuordnung), bei Bedarf ein größeres Sprachmodell und die
    Mindest-Sicherheit für Tiere erhöhen.</p>
  ` },
  { id: 'q-gesichter', t: 'Gesichter werden selten erkannt', k: 'gesichter selten nicht erkannt unbekannt', h: `
    <p>Zuerst die <a data-go="faces#auswertung">Auswertung je Kamera</a> ansehen: Dort steht, warum Gesichter verworfen werden.
    Dann je nach Grund Erkennungs-Stream auf Hauptstream stellen, Stufe erhöhen oder Kamera besser ausrichten.
    Siehe auch <a data-go="faces#tipps-gesicht">Tipps</a>.</p>
  ` },
  { id: 'q-sabotage-nacht', t: 'Sabotage-Meldung beim Wechsel Tag/Nacht', k: 'sabotage nachtmodus tagmodus infrarot umschalten falscher alarm', h: `
    <p>CamSpire lernt getrennte Referenzen für Farb- und Infrarotbild und wartet nach der Umschaltung, bis das Bild stabil ist.
    Tritt es dennoch auf: „Melden nach“ erhöhen, bei sehr unruhigen Kameras die Sabotage-Erkennung für diese Kamera abschalten oder
    an der Kamera die Umschaltung auf einen festen Zeitplan statt Lichtsensor stellen.</p>
  ` },
  { id: 'q-cpu', t: '„CPUExecutionProvider“ oder hohe Prozessorlast', k: 'cpu gpu nicht erkannt cuda nvdec langsam', h: `
    <p>Der Container sieht die Grafikkarte nicht. Prüfen: <code>docker run --rm --gpus all ubuntu nvidia-smi</code>,
    Container Toolkit, <code>deploy</code>-Block in <code>docker-compose.yml</code>. Meldet das Protokoll „NVDEC nicht nutzbar“,
    im Kamera-Editor die GPU-Dekodierung ausschalten.</p>
  ` },
  { id: 'q-live', t: 'Live-Bild lädt nicht oder ruckelt', k: 'live lädt nicht ruckelt hängt verzögerung', h: `
    ${LIST('Siehe <a data-go="live#schwarz">Kachel bleibt schwarz</a>.', 'Unterwegs: WebRTC-Adresse und Port 8555 prüfen.',
      'Hinter einem Reverse-Proxy „Websockets Support“ einschalten.', 'Kameras neu laden.')}
  ` },
  { id: 'q-verlauf', t: 'Verlauf spielt nicht ab', k: 'verlauf spielt nicht play geht nicht keine aufnahme', h: `
    <p>„An dieser Stelle gibt es keine Aufnahme“ heißt: Im Modus „Nur Ereignisse“ wurde dort nichts aufgenommen. Zum nächsten
    Marker springen oder ⏭ nutzen. Liegt die Aufnahme auf dem NAS, unter System → Dienste prüfen, ob das NAS verbunden ist.</p>
  ` },
  { id: 'q-speicher', t: 'Speicher läuft voll', k: 'speicher voll platte voll festplatte obergrenze', h: `
    <p>Speicher-Obergrenze in GB setzen, Speicherdauer verkürzen, „Qualität: Substream“ wählen, an der Kamera H.265 nutzen oder
    Daueraufnahme nur für wichtige Kameras aktivieren. „Speicher aufräumen“ unter System löscht sofort alles Fällige.</p>
  ` },
  { id: 'q-ki', t: 'KI-Beschreibung ist ungenau oder langsam', k: 'ki ungenau langsam ollama modell grafikspeicher cpu', h: `
    <p>Mit <code>docker exec ollama ollama ps</code> prüfen, ob das Modell zu 100 % auf der GPU läuft. Läuft es teilweise auf der CPU,
    ist es zu groß für den freien Grafikspeicher → kleineres Modell wählen. Ist es schnell, aber ungenau → größeres Modell, wenn
    der Speicher reicht. „Mit aktuellem Kamerabild testen“ zeigt Ergebnis und Dauer.</p>
  ` },
  { id: 'q-passwort', t: 'Passwort vergessen', k: 'passwort vergessen zurücksetzen ausgesperrt', h: `
    <p>Ein Admin kann unter Benutzer → Bearbeiten ein neues Passwort setzen. Ist der einzige Admin ausgesperrt, hilft eine
    Anmeldung per Passkey auf einem eingerichteten Gerät oder das Einspielen einer Sicherung.</p>
  ` },
]},
// ============================================================ 19
{ id: 'glossar', t: 'Glossar', icon: 'book', s: [
  { id: 'g-begriffe', t: 'Begriffe von A bis Z', k: 'glossar begriffe erklärung rtsp onvif mqtt webrtc nvdec keyframe', h: FIELDS([
    ['API-Token', 'geheimer Schlüssel, mit dem Programme ohne Passwort auf CamSpire zugreifen'],
    ['Bildrate (fps)', 'Bilder pro Sekunde'],
    ['Codec (H.264 / H.265)', 'Verfahren zur Videokompression; H.265 braucht etwa halb so viel Platz'],
    ['Ereignis', 'eine zusammenhängende Erkennung eines Objekts, mit Bild und Clip'],
    ['go2rtc', 'der Baustein, der die Kamerastreams einmal abholt und an alle Empfänger verteilt'],
    ['Hauptstream / Substream', 'volle bzw. reduzierte Auflösung derselben Kamera'],
    ['Keyframe / I-Frame', 'vollständiges Bild im Videostrom, ab dem die Wiedergabe beginnen kann'],
    ['Maske', 'Bereich, der für die Erkennung ausgeblendet wird'],
    ['MQTT', 'Nachrichtenprotokoll, über das CamSpire mit Home Assistant spricht'],
    ['MSE', 'Wiedergabe im Browser über die normale Webverbindung'],
    ['NVDEC / NVENC', 'Video-Dekodierer bzw. -Kodierer der NVIDIA-Grafikkarte'],
    ['ONVIF', 'Standard zum Finden und Steuern von Kameras'],
    ['Passkey', 'Anmeldung per Fingerabdruck, Gesicht oder Geräte-PIN statt Passwort'],
    ['Preset', 'gespeicherte Position einer PTZ-Kamera'],
    ['Privatsphäre-Maske', 'Bereich, der in Bild und Aufnahme geschwärzt wird'],
    ['PTZ', 'Pan-Tilt-Zoom: schwenken, neigen, zoomen'],
    ['RTSP', 'Protokoll, über das Kameras ihr Video liefern'],
    ['Scharf / unscharf', 'Alarmzustand; steuert Meldungen mit „nur wenn scharf“'],
    ['Schwelle', 'Grenzwert, ab dem eine Erkennung bzw. Gesichtszuordnung gilt'],
    ['Vorlauf / Nachlauf', 'Aufnahmezeit vor bzw. nach einem Ereignis'],
    ['WebRTC', 'Echtzeitübertragung mit sehr geringer Verzögerung'],
    ['YOLO', 'das KI-Modell zur Objekterkennung'],
    ['Zone / Linie', 'gezeichneter Bereich bzw. Stolperdraht im Kamerabild'],
  ]) },
  { id: 'g-tasten', t: 'Alle Tastenkürzel', k: 'tastenkürzel tastatur shortcuts übersicht', h: `
    <h4>Verlauf</h4>
    ${TABLE(['Taste', 'Funktion'], [[K('Leertaste'), 'Play/Pause'], [`${K('←')} / ${K('→')}`, '5 s zurück/vor'], [`${K('Shift', '←')} / ${K('Shift', '→')}`, '60 s zurück/vor'], [`${K('Strg')} + Mausrad`, 'Zeitachse zoomen']])}
    <h4>Allgemein</h4>
    ${TABLE(['Taste', 'Funktion'], [[K('Esc'), 'Fenster schließen'], [K('/'), 'im Handbuch: Suche fokussieren']])}
    <p>Tastenkürzel des Trainings-Editors: <a data-go="training#t-tasten">Trainingsdaten</a>.</p>
  ` },
]},
];

// Welches Kapitel passt zu welchem Einstellungs-Tab (für den Hilfe-Knopf)
export const TAB_CHAPTER = { cameras: 'cameras', detect: 'detect', faces: 'facecfg', alarm: 'notify#scharf', record: 'record', ha: 'ha',
  access: 'network', users: 'users', training: 'training', system: 'system', updates: 'system#s-update', look: 'look', account: 'users#u-konto' };
