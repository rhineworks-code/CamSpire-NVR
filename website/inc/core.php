<?php
/* Gemeinsame Helfer für Webseite und Adminbereich. */

declare(strict_types=1);

const CS_ROOT = __DIR__ . '/..';
const CS_DATA = CS_ROOT . '/data';
const CS_UPLOADS = CS_ROOT . '/uploads';
const CS_GUARD = "<?php http_response_code(404); exit; ?>\n";   // Datendateien sind so über das Web nicht lesbar
const CS_LANGS = ['de', 'en'];

if (!ini_get('date.timezone')) date_default_timezone_set('Europe/Berlin');

require_once __DIR__ . '/schema.php';
require_once __DIR__ . '/defaults.php';
require_once __DIR__ . '/icons.php';

/* ------------------------------------------------------------------ Datendateien */

function cs_read(string $name, $fallback = null)
{
    $f = CS_DATA . "/$name.php";
    if (!is_file($f)) return $fallback;
    $raw = (string) file_get_contents($f);
    if (str_starts_with($raw, CS_GUARD)) $raw = substr($raw, strlen(CS_GUARD));
    $v = json_decode($raw, true);
    return is_array($v) ? $v : $fallback;
}

function cs_write(string $name, array $value): void
{
    if (!is_dir(CS_DATA)) mkdir(CS_DATA, 0750, true);
    $f = CS_DATA . "/$name.php";
    $tmp = $f . '.' . bin2hex(random_bytes(4)) . '.tmp';
    $json = json_encode($value, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if ($json === false || file_put_contents($tmp, CS_GUARD . $json, LOCK_EX) === false) {
        throw new RuntimeException('Datei konnte nicht geschrieben werden: data/' . $name . '.php');
    }
    @chmod($tmp, 0640);
    rename($tmp, $f);
}

/** Gespeicherte Inhalte über die Vorgaben legen – neue Felder späterer Versionen bekommen so ihren Standardwert. */
function cs_merge(array $base, array $over): array
{
    foreach ($over as $k => $v) {
        if (is_array($v) && isset($base[$k]) && is_array($base[$k]) && !array_is_list($v) && !array_is_list($base[$k])) {
            $base[$k] = cs_merge($base[$k], $v);
        } else {
            $base[$k] = $v;
        }
    }
    return $base;
}

function cs_content(): array
{
    static $c = null;
    return $c ??= cs_merge(cs_defaults(), cs_read('content', []));
}

/* ------------------------------------------------------------------ Sprache */

function cs_lang(): string
{
    static $lang = null;
    if ($lang) return $lang;
    $q = $_GET['lang'] ?? null;
    if (in_array($q, CS_LANGS, true)) {
        setcookie('cs_lang', $q, ['expires' => time() + 31536000, 'path' => '/', 'samesite' => 'Lax', 'secure' => cs_https()]);
        return $lang = $q;
    }
    $c = $_COOKIE['cs_lang'] ?? null;
    if (in_array($c, CS_LANGS, true)) return $lang = $c;
    $al = strtolower($_SERVER['HTTP_ACCEPT_LANGUAGE'] ?? '');
    return $lang = (str_starts_with($al, 'de') || !preg_match('/^[a-z]/', $al)) ? 'de' : 'en';
}

function cs_https(): bool
{
    return (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https';
}

/** Übersetzbaren Wert in der aktuellen Sprache (Rückfall Deutsch). */
function t($v): string
{
    if (is_array($v)) {
        $l = cs_lang();
        return (string) (($v[$l] ?? '') !== '' ? $v[$l] : ($v['de'] ?? ''));
    }
    return (string) ($v ?? '');
}

function e($s): string { return htmlspecialchars((string) $s, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8'); }

function te($v): string { return e(t($v)); }

/** Zeilen eines Textfelds als Liste. */
function lines($v): array { return array_values(array_filter(array_map('trim', preg_split('/\R/', t($v))), 'strlen')); }

/** Nur sichere Ziele für Links zulassen. */
function cs_url(string $u): string
{
    $u = trim($u);
    if ($u === '') return '#';
    if (preg_match('~^(https?://|mailto:|tel:|#|\?|/|\./)~i', $u) || preg_match('~^[\w./-]+$~', $u)) return $u;
    return '#';
}

/** Bildpfad: nur eigene Dateien aus assets/ oder uploads/ oder https-Adressen. */
function cs_img(string $p): string
{
    $p = trim($p);
    if (preg_match('~^https://~i', $p)) return $p;
    if (preg_match('~^(assets/img|uploads)/[\w.\-/]+$~', $p) && !str_contains($p, '..')) return $p;
    return '';
}

function cs_external(string $u): bool { return (bool) preg_match('~^https?://~i', $u); }

/** Sehr kleines, sicheres Markdown: Absätze, Zeilenumbrüche, **fett**, *kursiv*, `code`, [Text](url). */
function md(string $s): string
{
    $out = [];
    foreach (preg_split('/\R{2,}/', trim($s)) as $para) {
        $h = e($para);
        $h = preg_replace('/\*\*(.+?)\*\*/s', '<strong>$1</strong>', $h);
        $h = preg_replace('/(?<![\w*])\*(?!\s)(.+?)(?<!\s)\*(?![\w*])/s', '<em>$1</em>', $h);
        $h = preg_replace('/`([^`]+)`/', '<code>$1</code>', $h);
        $h = preg_replace_callback('/\[([^\]]+)\]\(([^)\s]+)\)/', function ($m) {
            $u = cs_url(html_entity_decode($m[2], ENT_QUOTES, 'UTF-8'));
            $ext = cs_external($u) ? ' target="_blank" rel="noopener"' : '';
            return '<a href="' . e($u) . '"' . $ext . '>' . $m[1] . '</a>';
        }, $h);
        $out[] = '<p>' . nl2br($h, false) . '</p>';
    }
    return implode("\n", $out);
}

/** Link zur selben Seite mit anderer Sprache / Unterseite. */
function cs_self(array $q = []): string
{
    $cur = array_intersect_key($_GET, ['seite' => 1]);
    $q = array_filter(array_merge($cur, $q), fn($v) => $v !== null && $v !== '');
    return '?' . http_build_query($q);
}

function cs_asset(string $p): string
{
    $f = CS_ROOT . '/' . $p;
    return $p . (is_file($f) ? '?v=' . substr(md5((string) filemtime($f)), 0, 8) : '');
}
