<?php
/* CamSpire – Adminbereich zum Bearbeiten der Webseite. */

declare(strict_types=1);
require __DIR__ . '/../inc/core.php';

const MAX_UPLOAD = 8 * 1024 * 1024;
const IMG_EXT = ['jpg' => 'image/jpeg', 'jpeg' => 'image/jpeg', 'png' => 'image/png', 'webp' => 'image/webp', 'gif' => 'image/gif'];
const KEEP_BACKUPS = 30;
const IDLE = 7200;

header('X-Frame-Options: DENY');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: same-origin');
header('Cache-Control: no-store');
header("Content-Security-Policy: default-src 'self'; img-src 'self' https: data: blob:; style-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");

session_name('cs_admin');
session_set_cookie_params(['lifetime' => 0, 'path' => rtrim(dirname($_SERVER['SCRIPT_NAME']), '/') . '/', 'httponly' => true, 'samesite' => 'Strict', 'secure' => cs_https()]);
session_start();

/* ------------------------------------------------------------------ Hilfen */

function csrf(): string { return $_SESSION['csrf'] ??= bin2hex(random_bytes(32)); }
function csrf_field(): string { return '<input type="hidden" name="csrf" value="' . e(csrf()) . '">'; }
function check_csrf(): void
{
    $t = $_POST['csrf'] ?? $_SERVER['HTTP_X_CSRF'] ?? '';
    if (!is_string($t) || !hash_equals(csrf(), $t)) { http_response_code(400); exit('Sitzung abgelaufen – bitte Seite neu laden.'); }
}
function flash(string $msg, string $type = 'ok'): void { $_SESSION['flash'][] = [$type, $msg]; }
function go(string $q = ''): never { header('Location: ./' . ($q ? '?' . $q : '')); exit; }
function json_out($v, int $code = 200): never { http_response_code($code); header('Content-Type: application/json; charset=utf-8'); echo json_encode($v, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES); exit; }
function ip(): string { return $_SERVER['REMOTE_ADDR'] ?? '?'; }
function is_post(): bool { return ($_SERVER['REQUEST_METHOD'] ?? '') === 'POST'; }
function section_by_key(string $k): ?array { foreach (cs_schema() as $s) if ($s['key'] === $k) return $s; return null; }

function logged_in(): bool
{
    if (empty($_SESSION['uid'])) return false;
    if (time() - ($_SESSION['seen'] ?? 0) > IDLE) { $_SESSION = []; return false; }
    $auth = cs_read('auth');
    if (!$auth || ($_SESSION['ver'] ?? '') !== substr($auth['hash'], -12)) { $_SESSION = []; return false; }   // nach Passwortwechsel abmelden
    $_SESSION['seen'] = time();
    return true;
}

/* Bremse gegen Passwort-Raten: nach 5 Fehlversuchen wachsende Sperre je IP. */
function throttle_left(): int
{
    $t = cs_read('throttle', []);
    $r = $t[ip()] ?? null;
    return $r ? max(0, (int) $r['until'] - time()) : 0;
}
function throttle_fail(): void
{
    $t = cs_read('throttle', []);
    foreach ($t as $k => $r) if (($r['last'] ?? 0) < time() - 86400) unset($t[$k]);   // alte Einträge vergessen
    $r = $t[ip()] ?? ['n' => 0, 'until' => 0];
    $r['n']++;
    $r['last'] = time();
    $r['until'] = $r['n'] >= 5 ? time() + min(3600, 30 * 2 ** ($r['n'] - 5)) : 0;
    $t[ip()] = $r;
    cs_write('throttle', $t);
}
function throttle_ok(): void { $t = cs_read('throttle', []); unset($t[ip()]); cs_write('throttle', $t); }

/* ------------------------------------------------------------------ Inhalte säubern (nach Schema) */

function clean_fields(array $fields, $in): array
{
    $in = is_array($in) ? $in : [];
    $out = [];
    foreach ($fields as $f) {
        $v = $in[$f['k']] ?? null;
        $out[$f['k']] = clean_value($f, $v);
    }
    return $out;
}

function clean_value(array $f, $v)
{
    $str = fn($x) => is_string($x) ? str_replace("\r\n", "\n", trim($x)) : '';
    if ($f['type'] === 'toggle') return !empty($v);
    if ($f['type'] === 'list') {
        $items = [];
        foreach (is_array($v) ? $v : [] as $item) $items[] = clean_fields($f['fields'], $item);
        return $items;
    }
    $one = function ($x) use ($f, $str) {
        $x = $str($x);
        switch ($f['type']) {
            case 'color': return preg_match('/^#[0-9a-f]{6}$/i', $x) ? strtolower($x) : '';
            case 'image': return $x === '' ? '' : cs_img($x);
            case 'url': return mb_substr($x, 0, 500);
            case 'select': return array_key_exists($x, $f['options']) ? $x : (string) array_key_first($f['options']);
            case 'code': return mb_substr(str_replace("\r\n", "\n", is_string($x) ? $x : ''), 0, 8000);
            default: return mb_substr($x, 0, 20000);
        }
    };
    if (!empty($f['tr'])) {
        $v = is_array($v) ? $v : [];
        return ['de' => $one($v['de'] ?? ''), 'en' => $one($v['en'] ?? '')];
    }
    if ($f['type'] === 'code') return mb_substr(is_string($v) ? str_replace("\r\n", "\n", rtrim($v)) : '', 0, 8000);
    return $one($v);
}

function backup_content(): void
{
    $cur = cs_read('content');
    if (!$cur) return;
    $dir = CS_DATA . '/backups';
    if (!is_dir($dir)) mkdir($dir, 0750, true);
    cs_write('backups/content-' . date('Ymd-His'), $cur);
    $files = glob($dir . '/content-*.php') ?: [];
    rsort($files);
    foreach (array_slice($files, KEEP_BACKUPS) as $old) @unlink($old);
}

function save_content(array $content, string $note): void
{
    backup_content();
    $content['_meta'] = ['saved' => time(), 'note' => $note];
    cs_write('content', $content);
}

function list_backups(): array
{
    $files = glob(CS_DATA . '/backups/content-*.php') ?: [];
    rsort($files);
    return array_map(fn($f) => ['id' => basename($f, '.php'), 'time' => filemtime($f), 'size' => filesize($f)], $files);
}

function media_list(): array
{
    $out = [];
    foreach ([['uploads', true], ['assets/img', false]] as [$dir, $del]) {
        foreach (glob(CS_ROOT . "/$dir/*") ?: [] as $f) {
            $ext = strtolower(pathinfo($f, PATHINFO_EXTENSION));
            if (!isset(IMG_EXT[$ext]) && !($ext === 'svg' && !$del)) continue;
            $out[] = ['path' => "$dir/" . basename($f), 'name' => basename($f), 'size' => filesize($f), 'time' => filemtime($f), 'own' => $del];
        }
    }
    usort($out, fn($a, $b) => [$b['own'], $b['time']] <=> [$a['own'], $a['time']]);
    return $out;
}

function handle_upload(array $file): string
{
    if (($file['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) throw new RuntimeException('Hochladen fehlgeschlagen (Fehler ' . ($file['error'] ?? '?') . ').');
    if ($file['size'] > MAX_UPLOAD) throw new RuntimeException('Datei ist größer als 8 MB.');
    $ext = strtolower(pathinfo((string) $file['name'], PATHINFO_EXTENSION));
    if (!isset(IMG_EXT[$ext])) throw new RuntimeException('Erlaubt sind JPG, PNG, WebP und GIF.');
    $mime = (new finfo(FILEINFO_MIME_TYPE))->file($file['tmp_name']);
    if ($mime !== IMG_EXT[$ext] && !($ext === 'jpg' && $mime === 'image/jpeg')) throw new RuntimeException('Der Dateiinhalt passt nicht zur Endung.');
    if (!@getimagesize($file['tmp_name'])) throw new RuntimeException('Das ist kein gültiges Bild.');
    if (!is_dir(CS_UPLOADS)) mkdir(CS_UPLOADS, 0755, true);
    $base = preg_replace('/[^a-z0-9-]+/', '-', strtolower(pathinfo((string) $file['name'], PATHINFO_FILENAME)));
    $base = trim(substr($base, 0, 40), '-') ?: 'bild';
    $name = $base . '-' . bin2hex(random_bytes(3)) . '.' . ($ext === 'jpeg' ? 'jpg' : $ext);
    if (!move_uploaded_file($file['tmp_name'], CS_UPLOADS . '/' . $name)) throw new RuntimeException('Datei konnte nicht gespeichert werden – Schreibrechte für uploads/ prüfen.');
    @chmod(CS_UPLOADS . '/' . $name, 0644);
    return 'uploads/' . $name;
}

/* ------------------------------------------------------------------ Ablauf */

$a = $_GET['a'] ?? 'edit';
$auth = cs_read('auth');
$writable = is_writable(CS_DATA) || (!is_dir(CS_DATA) && is_writable(CS_ROOT));

// Ersteinrichtung
if (!$auth) {
    if (is_post()) {
        check_csrf();
        $u = trim((string) ($_POST['user'] ?? ''));
        $p = (string) ($_POST['pass'] ?? '');
        if ($u === '' || mb_strlen($p) < 10 || $p !== ($_POST['pass2'] ?? '')) {
            flash('Bitte Benutzername und zweimal dasselbe Passwort (mind. 10 Zeichen) eingeben.', 'err');
        } else {
            cs_write('auth', ['user' => $u, 'hash' => password_hash($p, PASSWORD_DEFAULT), 'created' => time()]);
            session_regenerate_id(true);
            $auth = cs_read('auth');
            $_SESSION = ['uid' => $u, 'seen' => time(), 'ver' => substr($auth['hash'], -12), 'csrf' => bin2hex(random_bytes(32))];
            flash('Willkommen! Dein Zugang ist eingerichtet.');
            go();
        }
    }
    render_page('Einrichten', fn() => view_setup($writable), false);
    exit;
}

if ($a === 'login' || !logged_in()) {
    if ($a === 'json' || ($_SERVER['HTTP_ACCEPT'] ?? '') === 'application/json') json_out(['error' => 'Bitte neu anmelden.'], 401);
    if (is_post() && $a === 'login') {
        check_csrf();
        $left = throttle_left();
        if ($left > 0) {
            flash("Zu viele Fehlversuche. Bitte in $left Sekunden erneut versuchen.", 'err');
        } elseif (hash_equals(mb_strtolower($auth['user']), mb_strtolower(trim((string) ($_POST['user'] ?? '')))) && password_verify((string) ($_POST['pass'] ?? ''), $auth['hash'])) {
            throttle_ok();
            if (password_needs_rehash($auth['hash'], PASSWORD_DEFAULT)) { $auth['hash'] = password_hash((string) $_POST['pass'], PASSWORD_DEFAULT); cs_write('auth', $auth); }
            session_regenerate_id(true);
            $_SESSION = ['uid' => $auth['user'], 'seen' => time(), 'ver' => substr($auth['hash'], -12), 'csrf' => bin2hex(random_bytes(32))];
            go();
        } else {
            throttle_fail();
            usleep(800000);
            flash('Benutzername oder Passwort stimmt nicht.', 'err');
        }
        go('a=login');
    }
    render_page('Anmelden', fn() => view_login(), false);
    exit;
}

// ---- ab hier angemeldet
if (is_post()) check_csrf();

try {
    switch ($a) {
        case 'logout':
            if (is_post()) { $_SESSION = []; session_destroy(); }
            go('a=login');

        case 'save':
            $sec = section_by_key((string) ($_POST['section'] ?? ''));
            if (!$sec || !is_post()) go();
            $content = cs_read('content', []) ?: cs_defaults();
            $content[$sec['key']] = clean_fields($sec['fields'], $_POST['c'] ?? []);
            save_content($content, $sec['title']);
            flash('„' . $sec['title'] . '“ gespeichert.');
            go('a=edit&s=' . urlencode($sec['key']));

        case 'reset':
            $sec = section_by_key((string) ($_POST['section'] ?? ''));
            if (!$sec || !is_post()) go();
            $content = cs_read('content', []) ?: cs_defaults();
            $content[$sec['key']] = cs_defaults()[$sec['key']];
            save_content($content, 'Zurückgesetzt: ' . $sec['title']);
            flash('„' . $sec['title'] . '“ auf den Auslieferungszustand zurückgesetzt.');
            go('a=edit&s=' . urlencode($sec['key']));

        case 'upload':
            if (!is_post()) go('a=media');
            $path = handle_upload($_FILES['file'] ?? []);
            if (($_GET['json'] ?? '') === '1') json_out(['path' => $path]);
            flash('Bild hochgeladen.');
            go('a=media');

        case 'media_json':
            json_out(media_list());

        case 'media_delete':
            if (!is_post()) go('a=media');
            $p = (string) ($_POST['path'] ?? '');
            if (preg_match('~^uploads/[\w.-]+$~', $p) && is_file(CS_ROOT . '/' . $p)) {
                $used = str_contains(json_encode(cs_read('content', []), JSON_UNESCAPED_SLASHES), $p);
                unlink(CS_ROOT . '/' . $p);
                flash('Bild gelöscht.' . ($used ? ' Achtung: Es wurde noch auf der Seite verwendet.' : ''), $used ? 'warn' : 'ok');
            }
            go('a=media');

        case 'restore':
            if (!is_post()) go('a=backups');
            $id = (string) ($_POST['id'] ?? '');
            $b = preg_match('/^content-\d{8}-\d{6}$/', $id) ? cs_read('backups/' . $id) : null;
            if (!$b) throw new RuntimeException('Sicherung nicht gefunden.');
            save_content($b, 'Wiederhergestellt: ' . $id);
            flash('Sicherung vom ' . date('d.m.Y H:i', filemtime(CS_DATA . "/backups/$id.php")) . ' wiederhergestellt.');
            go('a=backups');

        case 'export':
            $data = cs_content();
            header('Content-Type: application/json; charset=utf-8');
            header('Content-Disposition: attachment; filename="camspire-webseite-' . date('Y-m-d') . '.json"');
            echo json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
            exit;

        case 'import':
            if (!is_post()) go('a=backups');
            $f = $_FILES['file'] ?? null;
            if (!$f || $f['error'] !== UPLOAD_ERR_OK || $f['size'] > 2 * 1024 * 1024) throw new RuntimeException('Bitte eine JSON-Datei (max. 2 MB) auswählen.');
            $data = json_decode((string) file_get_contents($f['tmp_name']), true);
            if (!is_array($data) || !isset($data['site'])) throw new RuntimeException('Die Datei ist kein Export dieser Webseite.');
            $clean = [];
            foreach (cs_schema() as $sec) if (isset($data[$sec['key']])) $clean[$sec['key']] = clean_fields($sec['fields'], $data[$sec['key']]);
            save_content($clean, 'Import');
            flash('Inhalte importiert. Der vorige Stand liegt in den Sicherungen.');
            go('a=backups');

        case 'password':
            if (is_post()) {
                $auth = cs_read('auth');
                $new = (string) ($_POST['new'] ?? '');
                if (!password_verify((string) ($_POST['old'] ?? ''), $auth['hash'])) throw new RuntimeException('Das aktuelle Passwort stimmt nicht.');
                if (mb_strlen($new) < 10) throw new RuntimeException('Das neue Passwort braucht mindestens 10 Zeichen.');
                if ($new !== ($_POST['new2'] ?? '')) throw new RuntimeException('Die beiden neuen Passwörter sind nicht gleich.');
                $user = trim((string) ($_POST['user'] ?? '')) ?: $auth['user'];
                $auth = ['user' => $user, 'hash' => password_hash($new, PASSWORD_DEFAULT), 'created' => $auth['created'] ?? time()];
                cs_write('auth', $auth);
                session_regenerate_id(true);
                $_SESSION['uid'] = $user;
                $_SESSION['ver'] = substr($auth['hash'], -12);
                flash('Zugangsdaten geändert.');
                go('a=password');
            }
            render_page('Zugang', fn() => view_password());
            exit;

        case 'media':
            render_page('Bilder', fn() => view_media());
            exit;

        case 'backups':
            render_page('Sicherungen', fn() => view_backups());
            exit;

        default:
            $sec = section_by_key((string) ($_GET['s'] ?? 'site')) ?? cs_schema()[0];
            render_page($sec['title'], fn() => view_edit($sec));
            exit;
    }
} catch (RuntimeException $ex) {
    if (($_GET['json'] ?? '') === '1') json_out(['error' => $ex->getMessage()], 400);
    flash($ex->getMessage(), 'err');
    go('a=' . urlencode($a === 'import' || $a === 'restore' ? 'backups' : ($a === 'upload' ? 'media' : $a)));
}

/* ------------------------------------------------------------------ Ansichten */

function render_page(string $title, callable $body, bool $chrome = true): void
{
    global $a;
    $flash = $_SESSION['flash'] ?? [];
    unset($_SESSION['flash']);
    $cur = $_GET['s'] ?? ($a === 'edit' ? 'site' : '');
    $saved = cs_read('content')['_meta']['saved'] ?? null;
    ?>
<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title><?= e($title) ?> · Webseite bearbeiten</title>
<link rel="icon" href="../assets/img/icon.svg" type="image/svg+xml">
<link rel="stylesheet" href="admin.css?v=<?= e(substr(md5((string) @filemtime(__DIR__ . '/admin.css')), 0, 8)) ?>">
<script src="admin.js?v=<?= e(substr(md5((string) @filemtime(__DIR__ . '/admin.js')), 0, 8)) ?>" defer></script>
</head>
<body class="<?= $chrome ? 'app' : 'auth' ?>" data-csrf="<?= e(csrf()) ?>">
<?php if ($chrome): ?>
  <aside class="side" id="side">
    <a class="brand" href="./"><img src="../assets/img/icon.svg" alt="" width="30" height="30"><span><b>CamSpire</b> Webseite</span></a>
    <nav>
      <small>Inhalte</small>
      <?php foreach (cs_schema() as $s): ?>
        <a href="?a=edit&amp;s=<?= e($s['key']) ?>" class="<?= $a === 'edit' && $cur === $s['key'] ? 'on' : '' ?>"><?= icon($s['icon']) ?><?= e($s['title']) ?></a>
      <?php endforeach; ?>
      <small>Verwaltung</small>
      <a href="?a=media" class="<?= $a === 'media' ? 'on' : '' ?>"><?= icon('image') ?>Bilder</a>
      <a href="?a=backups" class="<?= $a === 'backups' ? 'on' : '' ?>"><?= icon('history') ?>Sicherungen</a>
      <a href="?a=password" class="<?= $a === 'password' ? 'on' : '' ?>"><?= icon('lock') ?>Zugang</a>
    </nav>
    <form method="post" action="?a=logout" class="side-foot"><?= csrf_field() ?>
      <span><?= icon('users') ?><?= e($_SESSION['uid'] ?? '') ?></span>
      <button class="icon-btn" title="Abmelden" aria-label="Abmelden"><?= icon('logout') ?></button>
    </form>
  </aside>
  <div class="main">
    <header class="bar">
      <button class="icon-btn burger" id="burger" aria-label="Menü"><?= icon('menu') ?></button>
      <h1><?= e($title) ?></h1>
      <span class="bar-info"><?= $saved ? 'Zuletzt gespeichert ' . e(date('d.m.Y, H:i', (int) $saved)) : 'Noch Auslieferungszustand' ?></span>
      <a class="btn ghost" href="../" target="_blank" rel="noopener"><?= icon('external') ?><span>Seite ansehen</span></a>
    </header>
    <div class="content">
<?php else: ?>
  <div class="auth-box">
    <div class="auth-brand"><img src="../assets/img/icon.svg" alt="" width="56" height="56"><div><b>CamSpire</b><span>Webseite bearbeiten</span></div></div>
<?php endif; ?>
    <?php foreach ($flash as [$t, $m]): ?><div class="flash <?= e($t) ?>" role="status"><?= e($m) ?></div><?php endforeach; ?>
    <?php $body(); ?>
<?php if ($chrome): ?>
    </div>
  </div>
  <div class="picker" id="picker" hidden>
    <div class="picker-box">
      <div class="picker-h"><h2>Bild wählen</h2>
        <label class="btn"><?= icon('upload') ?>Hochladen<input type="file" accept=".jpg,.jpeg,.png,.webp,.gif" hidden></label>
        <button class="icon-btn" data-close aria-label="Schließen"><?= icon('x') ?></button></div>
      <div class="picker-grid"></div>
    </div>
  </div>
<?php else: ?>
  </div>
<?php endif; ?>
</body>
</html>
<?php
}

function view_setup(bool $writable): void
{ ?>
    <h1>Willkommen</h1>
    <p class="muted">Lege jetzt den Zugang für den Adminbereich fest. Das geht nur ein einziges Mal – danach ist diese Seite gesperrt.</p>
    <?php if (!$writable): ?><div class="flash err">Der Ordner <code>data/</code> ist nicht beschreibbar. Bitte per FTP die Rechte auf 755 (oder 775) setzen.</div><?php endif; ?>
    <form method="post" class="stack"><?= csrf_field() ?>
      <label>Benutzername<input name="user" required autocomplete="username" value="admin"></label>
      <label>Passwort (mind. 10 Zeichen)<input type="password" name="pass" required minlength="10" autocomplete="new-password"></label>
      <label>Passwort wiederholen<input type="password" name="pass2" required minlength="10" autocomplete="new-password"></label>
      <button class="btn primary"><?= icon('check') ?>Zugang anlegen</button>
    </form>
<?php }

function view_login(): void
{ ?>
    <form method="post" action="?a=login" class="stack"><?= csrf_field() ?>
      <label>Benutzername<input name="user" required autocomplete="username" autofocus></label>
      <label>Passwort<input type="password" name="pass" required autocomplete="current-password"></label>
      <button class="btn primary"><?= icon('lock') ?>Anmelden</button>
    </form>
    <p class="muted small"><a href="../">← Zur Webseite</a></p>
<?php }

function field_label(array $f): string { return '<span class="lbl">' . e($f['label']) . '</span>'; }

function input_html(array $f, string $name, $val, string $lang = ''): string
{
    $n = e($name);
    $v = is_string($val) ? $val : '';
    $ph = $lang ? ' lang="' . $lang . '"' : '';
    switch ($f['type']) {
        case 'textarea':
        case 'md':
            $rows = max(3, min(14, substr_count($v, "\n") + 2));
            return "<textarea name=\"$n\" rows=\"$rows\"$ph>" . e($v) . '</textarea>' . ($f['type'] === 'md' ? '<small class="hint">**fett**, *kursiv*, [Linktext](https://…), Leerzeile = neuer Absatz</small>' : '');
        case 'code':
            $rows = max(4, min(18, substr_count($v, "\n") + 2));
            return "<textarea class=\"code\" name=\"$n\" rows=\"$rows\" spellcheck=\"false\">" . e($v) . '</textarea>';
        case 'color':
            return "<span class=\"color\"><input type=\"color\" value=\"" . e($v ?: '#25efda') . "\" data-sync><input name=\"$n\" value=\"" . e($v) . "\" pattern=\"#[0-9a-fA-F]{6}\" placeholder=\"#25efda\"></span>";
        case 'select':
            $h = "<select name=\"$n\">";
            foreach ($f['options'] as $k => $l) $h .= '<option value="' . e($k) . '"' . ($k === $v ? ' selected' : '') . '>' . e($l) . '</option>';
            return $h . '</select>';
        case 'image':
            $src = cs_img($v);
            return '<div class="img-field"><div class="thumb">' . ($src ? '<img src="' . e(preg_match('~^https://~', $src) ? $src : '../' . $src) . '" alt="">' : icon('image')) . "</div>"
                . "<input name=\"$n\" value=\"" . e($v) . '" placeholder="uploads/bild.jpg"><button type="button" class="btn ghost small" data-pick>' . icon('image') . 'Auswählen</button></div>';
        case 'url':
            return "<input name=\"$n\" value=\"" . e($v) . "\" placeholder=\"https://… oder #abschnitt\"$ph>";
        default:
            return "<input name=\"$n\" value=\"" . e($v) . "\"$ph>";
    }
}

function field_html(array $f, string $name, $val): string
{
    if ($f['type'] === 'toggle') {
        return '<label class="toggle"><input type="checkbox" name="' . e($name) . '" value="1"' . (!empty($val) ? ' checked' : '') . '><i></i>' . e($f['label']) . '</label>';
    }
    if ($f['type'] === 'list') return list_html($f, $name, is_array($val) ? $val : []);
    $wide = in_array($f['type'], ['textarea', 'md', 'code'], true) ? ' wide' : '';
    if (!empty($f['tr'])) {
        $val = is_array($val) ? $val : ['de' => (string) $val, 'en' => ''];
        return '<div class="field tr' . $wide . '">' . field_label($f) . '<div class="tr-row">'
            . '<div class="tr-col"><span class="flag">DE</span>' . input_html($f, $name . '[de]', $val['de'] ?? '', 'de') . '</div>'
            . '<div class="tr-col"><span class="flag">EN</span>' . input_html($f, $name . '[en]', $val['en'] ?? '', 'en') . '</div>'
            . '</div></div>';
    }
    return '<div class="field' . $wide . '">' . field_label($f) . input_html($f, $name, $val) . '</div>';
}

function item_title(array $fields, $item): string
{
    foreach ($fields as $f) {
        if (in_array($f['type'], ['text', 'textarea'], true)) {
            $v = $item[$f['k']] ?? '';
            $t = is_array($v) ? ($v['de'] ?? '') : (string) $v;
            if (trim($t) !== '') return mb_strimwidth(trim(strtok($t, "\n")), 0, 70, '…');
        }
    }
    return '';
}

function item_html(array $f, string $name, $item, string $idx): string
{
    $h = '<div class="item" data-item><div class="item-h"><button type="button" class="item-toggle" data-fold>' . icon('chevron') . '<span class="item-t">' . e(item_title($f['fields'], $item) ?: $f['item']) . '</span></button>'
        . '<span class="item-act"><button type="button" class="icon-btn" data-up title="Nach oben" aria-label="Nach oben">' . icon('up') . '</button>'
        . '<button type="button" class="icon-btn" data-down title="Nach unten" aria-label="Nach unten">' . icon('down') . '</button>'
        . '<button type="button" class="icon-btn danger" data-del title="Entfernen" aria-label="Entfernen">' . icon('trash') . '</button></span></div><div class="item-b">';
    foreach ($f['fields'] as $sf) $h .= field_html($sf, $name . "[$idx][" . $sf['k'] . ']', $item[$sf['k']] ?? null);
    return $h . '</div></div>';
}

function list_html(array $f, string $name, array $items): string
{
    $h = '<div class="field wide list" data-list>' . field_label($f) . '<div class="items">';
    foreach ($items as $i => $item) $h .= item_html($f, $name, $item, (string) $i);
    $empty = [];
    foreach ($f['fields'] as $sf) $empty[$sf['k']] = $sf['type'] === 'toggle' ? false : (!empty($sf['tr']) ? ['de' => '', 'en' => ''] : ($sf['type'] === 'list' ? [] : ''));
    $h .= '</div><template>' . item_html($f, $name, $empty, '__ID__') . '</template>';
    return $h . '<button type="button" class="btn ghost small" data-add>' . icon('plus') . e($f['item']) . ' hinzufügen</button></div>';
}

function view_edit(array $sec): void
{
    $content = cs_content();
    $val = $content[$sec['key']] ?? [];
    $anchor = ['features' => '#funktionen', 'ai' => '#ki', 'gallery' => '#einblicke', 'themes' => '#designs', 'mobile' => '#app', 'ha' => '#home-assistant',
        'privacy' => '#datenschutz', 'hardware' => '#voraussetzungen', 'install' => '#installation', 'faq' => '#faq'][$sec['key']] ?? '';
    ?>
    <form method="post" action="?a=save" class="editor" id="editor" data-dirty-guard><?= csrf_field() ?>
      <input type="hidden" name="section" value="<?= e($sec['key']) ?>">
      <?php foreach ($sec['fields'] as $f) echo field_html($f, 'c[' . $f['k'] . ']', $val[$f['k']] ?? null); ?>
      <div class="save-bar">
        <button class="btn primary"><?= icon('save') ?>Speichern</button>
        <?php if ($anchor): ?><a class="btn ghost" href="../<?= e($anchor) ?>" target="_blank" rel="noopener"><?= icon('external') ?>Abschnitt ansehen</a><?php endif; ?>
        <span class="dirty-note" hidden>Ungespeicherte Änderungen</span>
        <button class="btn ghost danger push" form="reset-form" data-confirm="„<?= e($sec['title']) ?>“ auf den Auslieferungszustand zurücksetzen? Der jetzige Stand landet in den Sicherungen."><?= icon('history') ?>Zurücksetzen</button>
      </div>
    </form>
    <form method="post" action="?a=reset" id="reset-form"><?= csrf_field() ?><input type="hidden" name="section" value="<?= e($sec['key']) ?>"></form>
<?php }

function view_media(): void
{
    $items = media_list(); ?>
    <form method="post" action="?a=upload" enctype="multipart/form-data" class="card upload"><?= csrf_field() ?>
      <?= icon('upload') ?><div><b>Bild hochladen</b><p class="muted small">JPG, PNG, WebP oder GIF, höchstens 8 MB. Animierte GIF- und WebP-Bilder bleiben animiert.</p></div>
      <input type="file" name="file" accept=".jpg,.jpeg,.png,.webp,.gif" required>
      <button class="btn primary">Hochladen</button>
    </form>
    <div class="media-grid">
      <?php foreach ($items as $m): ?>
        <figure class="media">
          <a href="../<?= e($m['path']) ?>" target="_blank" rel="noopener"><img src="../<?= e($m['path']) ?>" alt="" loading="lazy"></a>
          <figcaption><code title="<?= e($m['path']) ?>"><?= e($m['path']) ?></code><span class="muted small"><?= e(number_format($m['size'] / 1024, 0, ',', '.')) ?> KB<?= $m['own'] ? '' : ' · mitgeliefert' ?></span></figcaption>
          <div class="media-act">
            <button type="button" class="btn ghost small" data-copy="<?= e($m['path']) ?>"><?= icon('copy') ?>Pfad</button>
            <?php if ($m['own']): ?>
              <form method="post" action="?a=media_delete"><?= csrf_field() ?><input type="hidden" name="path" value="<?= e($m['path']) ?>"><button class="btn ghost small danger" data-confirm="Bild endgültig löschen?"><?= icon('trash') ?></button></form>
            <?php endif; ?>
          </div>
        </figure>
      <?php endforeach; ?>
    </div>
<?php }

function view_backups(): void
{
    $list = list_backups(); ?>
    <div class="grid2">
      <div class="card">
        <h2>Exportieren</h2>
        <p class="muted">Alle Texte und Einstellungen als JSON-Datei herunterladen – z. B. als Sicherung oder für eine zweite Installation.</p>
        <a class="btn" href="?a=export"><?= icon('save') ?>Export herunterladen</a>
      </div>
      <form class="card" method="post" action="?a=import" enctype="multipart/form-data"><?= csrf_field() ?>
        <h2>Importieren</h2>
        <p class="muted">Eine exportierte JSON-Datei einspielen. Der aktuelle Stand wird vorher gesichert.</p>
        <input type="file" name="file" accept=".json,application/json" required>
        <button class="btn" data-confirm="Inhalte durch die Datei ersetzen?"><?= icon('upload') ?>Importieren</button>
      </form>
    </div>
    <div class="card">
      <h2>Automatische Sicherungen</h2>
      <p class="muted">Vor jedem Speichern wird der vorige Stand gesichert. Die letzten <?= KEEP_BACKUPS ?> bleiben erhalten.</p>
      <?php if (!$list): ?><p class="muted">Noch keine Sicherungen – sie entstehen beim ersten Speichern.</p><?php endif; ?>
      <table class="table">
        <?php foreach ($list as $b): $meta = cs_read('backups/' . $b['id'])['_meta'] ?? []; ?>
          <tr><td><b><?= e(date('d.m.Y', $b['time'])) ?></b> <?= e(date('H:i:s', $b['time'])) ?></td><td class="muted"><?= e(($meta['note'] ?? '') ? 'vor: ' . $meta['note'] : '') ?></td><td class="muted"><?= e(number_format($b['size'] / 1024, 1, ',', '.')) ?> KB</td>
            <td class="r"><form method="post" action="?a=restore"><?= csrf_field() ?><input type="hidden" name="id" value="<?= e($b['id']) ?>"><button class="btn ghost small" data-confirm="Diesen Stand wiederherstellen?"><?= icon('history') ?>Wiederherstellen</button></form></td></tr>
        <?php endforeach; ?>
      </table>
    </div>
<?php }

function view_password(): void
{
    $auth = cs_read('auth'); ?>
    <form method="post" action="?a=password" class="card stack narrow"><?= csrf_field() ?>
      <h2>Zugangsdaten ändern</h2>
      <label>Benutzername<input name="user" value="<?= e($auth['user']) ?>" autocomplete="username"></label>
      <label>Aktuelles Passwort<input type="password" name="old" required autocomplete="current-password"></label>
      <label>Neues Passwort (mind. 10 Zeichen)<input type="password" name="new" required minlength="10" autocomplete="new-password"></label>
      <label>Neues Passwort wiederholen<input type="password" name="new2" required minlength="10" autocomplete="new-password"></label>
      <button class="btn primary"><?= icon('save') ?>Speichern</button>
      <p class="muted small">Passwort vergessen? Per FTP die Datei <code>data/auth.php</code> löschen und <code>/admin</code> neu aufrufen – dann legst du den Zugang neu an.</p>
    </form>
<?php }
