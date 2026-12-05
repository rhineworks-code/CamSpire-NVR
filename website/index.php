<?php
/* CamSpire – Produktseite. Inhalte kommen aus data/content.php (Adminbereich) bzw. inc/defaults.php. */

declare(strict_types=1);
require __DIR__ . '/inc/core.php';
require __DIR__ . '/inc/walker.php';

header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: strict-origin-when-cross-origin');
header("Content-Security-Policy: default-src 'self'; img-src 'self' https: data:; style-src 'self' 'unsafe-inline'; script-src 'self'; frame-ancestors 'self'; base-uri 'self'; form-action 'self'");

$C = cs_content();
$L = cs_lang();
$S = $C['site'];
$U = $C['ui'];
$other = $L === 'de' ? 'en' : 'de';

// Unterseite (Impressum, Datenschutz …)
$page = null;
if (isset($_GET['seite'])) {
    foreach ($C['pages']['items'] as $p) {
        if (($p['slug'] ?? '') === $_GET['seite']) { $page = $p; break; }
    }
    if (!$page) http_response_code(404);
}

function on(array $sec): bool { return !empty($sec['enabled']); }

function wordmark(string $name): string
{
    if (preg_match('/^CamSpire(.*)$/', $name, $m)) {
        return '<span class="wm"><b class="wm-c">C</b><b>am</b><b class="wm-s">S</b><i>pire</i></span>'
            . ($m[1] !== '' ? '<span class="wm-x">' . e(trim($m[1])) . '</span>' : '');
    }
    return '<span class="wm"><b>' . e($name) . '</b></span>';
}

function head_block(array $sec, string $cls = ''): string
{
    $h = '<div class="sec-head reveal ' . $cls . '">';
    if (t($sec['kicker'] ?? '') !== '') $h .= '<span class="kicker">' . te($sec['kicker']) . '</span>';
    $h .= '<h2>' . te($sec['title'] ?? '') . '</h2>';
    if (t($sec['text'] ?? '') !== '') $h .= '<p class="lead">' . te($sec['text']) . '</p>';
    return $h . '</div>';
}

function link_attr(string $url): string
{
    $u = cs_url($url);
    return 'href="' . e($u) . '"' . (cs_external($u) ? ' target="_blank" rel="noopener"' : '');
}

$title = $page ? t($page['title']) . ' · ' . $S['name'] : t($S['title']);
$a1 = preg_match('/^#[0-9a-f]{6}$/i', $S['accent1']) ? $S['accent1'] : '#25efda';
$a2 = preg_match('/^#[0-9a-f]{6}$/i', $S['accent2']) ? $S['accent2'] : '#1a5ce6';
$logo = cs_img($S['logo']) ?: 'assets/img/icon.svg';
?>
<!DOCTYPE html>
<html lang="<?= $L ?>">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title><?= e($title) ?></title>
<meta name="description" content="<?= te($S['description']) ?>">
<meta name="theme-color" content="#060a14">
<meta property="og:title" content="<?= e($title) ?>">
<meta property="og:description" content="<?= te($S['description']) ?>">
<meta property="og:type" content="website">
<?php if ($og = cs_img($S['og_image'])): ?><meta property="og:image" content="<?= e($og) ?>"><?php endif; ?>
<link rel="icon" href="assets/img/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="assets/img/apple-touch-icon.png">
<link rel="alternate" hreflang="de" href="<?= e(cs_self(['lang' => 'de'])) ?>">
<link rel="alternate" hreflang="en" href="<?= e(cs_self(['lang' => 'en'])) ?>">
<link rel="stylesheet" href="<?= e(cs_asset('assets/css/site.css')) ?>">
<style>:root{--a1:<?= $a1 ?>;--a2:<?= $a2 ?>}</style>
<script src="<?= e(cs_asset('assets/js/site.js')) ?>" defer></script>
</head>
<body class="<?= $page ? 'subpage' : 'home' ?>">
<a class="skip" href="#main"><?= $L === 'de' ? 'Zum Inhalt springen' : 'Skip to content' ?></a>
<div class="aurora" aria-hidden="true"><i></i><i></i><i></i></div>

<header class="top" id="top">
  <div class="wrap top-in">
    <a class="brand" href="<?= $page ? './' : '#top' ?>" aria-label="<?= e($S['name']) ?>">
      <img src="<?= e($logo) ?>" alt="" width="34" height="34"><?= wordmark($S['name']) ?>
    </a>
    <nav class="nav" id="nav" aria-label="<?= te($U['menu']) ?>">
      <?php foreach ($S['nav'] as $n): ?>
        <a <?= link_attr(($page && str_starts_with($n['url'], '#') ? './' : '') . $n['url']) ?>><?= te($n['label']) ?></a>
      <?php endforeach; ?>
    </nav>
    <div class="top-act">
      <a class="lang" href="<?= e(cs_self(['lang' => $other])) ?>" hreflang="<?= $other ?>" lang="<?= $other ?>"><?= icon('globe') ?><span><?= te($U['lang_switch']) ?></span></a>
      <?php if ($S['github']): ?><a class="btn btn-ghost btn-sm hide-s" <?= link_attr($S['github']) ?>><?= icon('github') ?><?= te($S['nav_cta']) ?></a><?php endif; ?>
      <button class="burger" id="burger" aria-controls="nav" aria-expanded="false" aria-label="<?= te($U['menu']) ?>"><?= icon('menu') ?></button>
    </div>
  </div>
</header>

<main id="main">
<?php if (isset($_GET['seite'])): ?>
  <section class="page wrap">
    <?php if ($page): ?>
      <h1><?= te($page['title']) ?></h1>
      <div class="prose"><?= md(t($page['body'])) ?></div>
    <?php else: ?>
      <h1>404</h1><p class="lead"><?= te($U['not_found']) ?></p>
    <?php endif; ?>
    <p><a class="btn btn-ghost" href="./"><?= icon('left') ?><?= te($U['back']) ?></a></p>
  </section>
<?php else: ?>

<?php $H = $C['hero']; if (on($H)): ?>
  <section class="hero">
    <div class="radar" aria-hidden="true"><span></span><span></span><span></span><span></span><b></b></div>
    <div class="wrap hero-in">
      <div class="hero-text">
        <?php if (t($H['badge'])): ?><a class="badge reveal" href="#ki"><span class="dot"></span><?= te($H['badge']) ?><?= icon('arrow') ?></a><?php endif; ?>
        <h1 class="reveal"><?= te($H['title']) ?> <span class="grad"><?= te($H['highlight']) ?></span></h1>
        <?php $rot = lines($H['rotate']); if ($rot): ?>
          <p class="rotator reveal" aria-live="off"><?= $L === 'de' ? 'Erkennt' : 'Detects' ?> <span class="rot" data-words="<?= e(json_encode($rot, JSON_UNESCAPED_UNICODE)) ?>"><?= e($rot[0]) ?></span><span class="caret"></span></p>
        <?php endif; ?>
        <p class="lead reveal"><?= te($H['text']) ?></p>
        <div class="cta-row reveal">
          <?php if (t($H['cta1'])): ?><a class="btn btn-primary" <?= link_attr($H['cta1_url']) ?>><?= te($H['cta1']) ?><?= icon('arrow') ?></a><?php endif; ?>
          <?php if (t($H['cta2'])): ?><a class="btn btn-ghost" <?= link_attr($H['cta2_url']) ?>><?= te($H['cta2']) ?></a><?php endif; ?>
        </div>
        <ul class="chips reveal"><?php foreach (lines($H['chips']) as $c): ?><li><?= icon('check') ?><?= e($c) ?></li><?php endforeach; ?></ul>
      </div>
      <div class="hero-visual reveal">
        <div class="browser tilt">
          <div class="browser-bar"><i></i><i></i><i></i><span>camspire.local</span></div>
          <?php if ($img = cs_img($H['image'])): ?><img src="<?= e($img) ?>" alt="<?= $L === 'de' ? 'CamSpire Live-Ansicht' : 'CamSpire live view' ?>" width="1440" height="900" fetchpriority="high"><?php endif; ?>
          <div class="scan" aria-hidden="true"></div>
        </div>
        <?php if ($img = cs_img($H['image_mobile'])): ?>
          <div class="phone phone-hero"><div class="phone-screen"><img src="<?= e($img) ?>" alt="" loading="lazy" width="390" height="844"></div></div>
        <?php endif; ?>
        <div class="float f1"><span class="pill-ic"><?= icon('face') ?></span><div><b>Anna</b><small><?= $L === 'de' ? 'Hoftor · erkannt' : 'Gate · recognised' ?></small></div></div>
        <div class="float f2"><span class="pill-ic"><?= icon('car') ?></span><div><b>D-CS 2026</b><small><?= $L === 'de' ? 'Kennzeichen' : 'Licence plate' ?></small></div></div>
        <div class="float f3"><span class="pill-ic"><?= icon('package') ?></span><div><b><?= $L === 'de' ? 'Paket abgelegt' : 'Parcel delivered' ?></b><small><?= $L === 'de' ? 'Haustür · gerade eben' : 'Front door · just now' ?></small></div></div>
      </div>
    </div>
  </section>
<?php endif; ?>

<?php $X = $C['stats']; if (on($X) && $X['items']): ?>
  <section class="stats wrap reveal">
    <?php foreach ($X['items'] as $s): ?>
      <div class="stat"><b><span class="count" data-to="<?= e($s['value']) ?>"><?= e($s['value']) ?></span><?= e($s['suffix']) ?></b><span><?= te($s['label']) ?></span></div>
    <?php endforeach; ?>
  </section>
<?php endif; ?>

<?php $X = $C['features']; if (on($X)): ?>
  <section class="sec" id="funktionen">
    <div class="wrap">
      <?= head_block($X) ?>
      <div class="grid features">
        <?php foreach ($X['items'] as $i => $f): ?>
          <article class="card feature reveal" style="--d:<?= ($i % 3) * 80 ?>ms">
            <div class="feat-ic"><?= icon($f['icon']) ?></div>
            <h3><?= te($f['title']) ?></h3>
            <p><?= te($f['text']) ?></p>
          </article>
        <?php endforeach; ?>
      </div>
    </div>
  </section>
<?php endif; ?>

<?php $X = $C['ai']; if (on($X)): ?>
  <section class="sec sec-alt" id="ki">
    <div class="wrap split">
      <div>
        <?= head_block($X, 'left') ?>
        <ul class="ticks reveal"><?php foreach (lines($X['points']) as $p): ?><li><?= icon('check') ?><?= e($p) ?></li><?php endforeach; ?></ul>
      </div>
      <div class="ai-demo reveal" id="ai-demo" data-desc="<?= te($X['description']) ?>">
        <div class="cam-frame">
          <svg class="cam-svg" viewBox="0 0 1280 720" role="img" aria-label="<?= $L === 'de' ? 'Animierte Vorführung der Personenerkennung' : 'Animated person detection demo' ?>">
            <?php if ($bg = cs_img($X['background'])): ?><image href="<?= e($bg) ?>" width="1280" height="720" preserveAspectRatio="xMidYMid slice"/><?php endif; ?>
            <g class="walker">
              <g class="pose pa"><?= CS_WALKER['a'] ?></g>
              <g class="pose pb"><?= CS_WALKER['b'] ?></g>
              <g class="pose ps"><?= CS_WALKER['s'] ?></g>
              <g class="det">
                <rect x="-78" y="-385" width="156" height="398" rx="6"/>
                <rect class="det-tag" x="-78" y="-424" width="236" height="36" rx="6"/>
                <text x="-66" y="-398"><?= te($X['label']) ?> <tspan class="det-score">94 %</tspan></text>
                <rect class="face-box" x="-36" y="-374" width="72" height="80" rx="8"/>
              </g>
            </g>
          </svg>
          <div class="cam-osd"><span class="rec"></span><?= e($X['cam']) ?><span class="osd-r"><?= te($U['live']) ?></span></div>
          <div class="cam-scan" aria-hidden="true"></div>
        </div>
        <div class="ai-panel">
          <div class="ai-step s1"><span class="spin"></span><span><?= te($U['detecting']) ?></span></div>
          <div class="ai-step s2"><?= icon('eye') ?><span><b><?= te($X['label']) ?></b> · 94 %</span></div>
          <div class="ai-step s3"><?= icon('face') ?><span><?= te($U['face']) ?>: <b class="who"><?= e($X['face']) ?></b></span></div>
          <div class="ai-step s4"><?= icon('sparkle') ?><div><small><?= te($U['ai_desc']) ?></small><span class="typed"></span></div></div>
        </div>
      </div>
    </div>
  </section>
<?php endif; ?>

<?php $X = $C['gallery']; if (on($X) && $X['items']): ?>
  <section class="sec" id="einblicke">
    <div class="wrap">
      <?= head_block($X) ?>
      <div class="gallery reveal" data-gallery>
        <div class="g-tabs" role="tablist">
          <?php foreach ($X['items'] as $i => $g): ?>
            <button role="tab" aria-selected="<?= $i ? 'false' : 'true' ?>" data-i="<?= $i ?>"><?= te($g['title']) ?></button>
          <?php endforeach; ?>
        </div>
        <div class="g-stage">
          <div class="browser">
            <div class="browser-bar"><i></i><i></i><i></i><span>camspire.local</span></div>
            <div class="g-slides">
              <?php foreach ($X['items'] as $i => $g): if (!($img = cs_img($g['image']))) continue; ?>
                <figure class="g-slide<?= $i ? '' : ' on' ?>" data-i="<?= $i ?>">
                  <img src="<?= e($img) ?>" alt="<?= te($g['title']) ?>" loading="lazy" width="1440" height="900" data-zoom>
                </figure>
              <?php endforeach; ?>
            </div>
          </div>
          <div class="g-caption">
            <?php foreach ($X['items'] as $i => $g): ?>
              <p class="g-cap<?= $i ? '' : ' on' ?>" data-i="<?= $i ?>"><b><?= te($g['title']) ?></b> <?= te($g['text']) ?></p>
            <?php endforeach; ?>
            <div class="g-nav"><button data-dir="-1" aria-label="<?= $L === 'de' ? 'Zurück' : 'Previous' ?>"><?= icon('left') ?></button><button data-dir="1" aria-label="<?= $L === 'de' ? 'Weiter' : 'Next' ?>"><?= icon('right') ?></button></div>
          </div>
          <div class="g-progress"><i></i></div>
        </div>
      </div>
    </div>
  </section>
<?php endif; ?>

<?php $X = $C['themes']; if (on($X) && $X['items']): ?>
  <section class="sec sec-alt" id="designs">
    <div class="wrap">
      <?= head_block($X) ?>
      <div class="themes reveal" data-themes>
        <div class="t-stage">
          <?php foreach ($X['items'] as $i => $th): if (!($img = cs_img($th['image']))) continue; ?>
            <img class="t-img<?= $i ? '' : ' on' ?>" data-i="<?= $i ?>" src="<?= e($img) ?>" alt="<?= te($th['name']) ?>" loading="lazy" width="960" height="600">
          <?php endforeach; ?>
        </div>
        <div class="t-picks">
          <?php foreach ($X['items'] as $i => $th): ?>
            <button class="<?= $i ? '' : 'on' ?>" data-i="<?= $i ?>" style="--c:<?= preg_match('/^#[0-9a-f]{6}$/i', $th['color'] ?? '') ? $th['color'] : '#5eead4' ?>"><i></i><?= te($th['name']) ?></button>
          <?php endforeach; ?>
        </div>
      </div>
    </div>
  </section>
<?php endif; ?>

<?php $X = $C['mobile']; if (on($X)): ?>
  <section class="sec" id="app">
    <div class="wrap split rev">
      <div class="phone-wrap reveal">
        <div class="phone phone-big">
          <div class="phone-screen">
            <?php if ($img = cs_img($X['screen'])): ?><img src="<?= e($img) ?>" alt="<?= $L === 'de' ? 'CamSpire auf dem Handy' : 'CamSpire on a phone' ?>" loading="lazy" width="390" height="844"><?php endif; ?>
            <div class="notes" data-notes>
              <?php foreach ($X['notifications'] as $n): ?>
                <div class="note">
                  <img class="note-app" src="assets/img/icon-192.png" alt="" width="22" height="22">
                  <div class="note-body"><div class="note-h"><b><?= te($n['title']) ?></b><span><?= te($U['now']) ?></span></div><p><?= te($n['text']) ?></p></div>
                  <?php if ($img = cs_img($n['image'])): ?><img class="note-img" src="<?= e($img) ?>" alt="" loading="lazy"><?php endif; ?>
                </div>
              <?php endforeach; ?>
            </div>
          </div>
        </div>
        <div class="pulse-ring" aria-hidden="true"></div>
      </div>
      <div>
        <?= head_block($X, 'left') ?>
        <ul class="ticks reveal"><?php foreach (lines($X['points']) as $p): ?><li><?= icon('check') ?><?= e($p) ?></li><?php endforeach; ?></ul>
        <?php if (t($X['button'])): ?><p class="reveal"><a class="btn btn-ghost" <?= link_attr($X['button_url']) ?>><?= icon('phone') ?><?= te($X['button']) ?></a></p><?php endif; ?>
      </div>
    </div>
  </section>
<?php endif; ?>

<?php $X = $C['ha']; if (on($X)): ?>
  <section class="sec sec-alt" id="home-assistant">
    <div class="wrap">
      <?= head_block($X) ?>
      <div class="split ha">
        <div class="ha-list">
          <?php foreach ($X['items'] as $i => $f): ?>
            <article class="card row-card reveal" style="--d:<?= $i * 90 ?>ms"><div class="feat-ic"><?= icon($f['icon']) ?></div><div><h3><?= te($f['title']) ?></h3><p><?= te($f['text']) ?></p></div></article>
          <?php endforeach; ?>
        </div>
        <?php if (trim($X['code'])): ?>
          <div class="code-card reveal"><div class="code-bar"><i></i><i></i><i></i><span>automations.yaml</span><button class="copy" data-copy data-ok="<?= te($U['copied']) ?>"><?= icon('copy') ?><?= te($U['copy']) ?></button></div><pre><code><?= e($X['code']) ?></code></pre></div>
        <?php endif; ?>
      </div>
    </div>
  </section>
<?php endif; ?>

<?php $X = $C['privacy']; if (on($X)): ?>
  <section class="sec" id="datenschutz">
    <div class="wrap">
      <div class="privacy card reveal">
        <div class="shield-anim" aria-hidden="true"><img src="assets/img/icon.svg" alt=""><span></span><span></span></div>
        <?= head_block($X, 'left') ?>
        <div class="grid four">
          <?php foreach ($X['items'] as $f): ?>
            <div class="mini"><?= icon($f['icon']) ?><h3><?= te($f['title']) ?></h3><p><?= te($f['text']) ?></p></div>
          <?php endforeach; ?>
        </div>
      </div>
    </div>
  </section>
<?php endif; ?>

<?php $X = $C['hardware']; if (on($X)): ?>
  <section class="sec sec-alt" id="voraussetzungen">
    <div class="wrap">
      <?= head_block($X) ?>
      <div class="grid tiers">
        <?php foreach ($X['items'] as $i => $h): ?>
          <article class="card tier<?= !empty($h['highlight']) ? ' hl' : '' ?> reveal" style="--d:<?= $i * 90 ?>ms">
            <div class="tier-h"><h3><?= te($h['title']) ?></h3><?php if (t($h['tag'])): ?><span class="tag"><?= te($h['tag']) ?></span><?php endif; ?></div>
            <ul class="ticks"><?php foreach (lines($h['lines']) as $l): ?><li><?= icon('check') ?><?= e($l) ?></li><?php endforeach; ?></ul>
          </article>
        <?php endforeach; ?>
      </div>
    </div>
  </section>
<?php endif; ?>

<?php $X = $C['install']; if (on($X)): ?>
  <section class="sec" id="installation">
    <div class="wrap">
      <?= head_block($X) ?>
      <ol class="steps">
        <?php foreach ($X['steps'] as $i => $s): ?>
          <li class="step reveal" style="--d:<?= $i * 90 ?>ms">
            <span class="num"><?= $i + 1 ?></span>
            <div class="step-b">
              <h3><?= te($s['title']) ?></h3>
              <p><?= te($s['text']) ?></p>
              <?php if (trim($s['code'] ?? '')): ?>
                <div class="term"><button class="copy" data-copy data-ok="<?= te($U['copied']) ?>" aria-label="<?= te($U['copy']) ?>"><?= icon('copy') ?></button><pre><code><?= e($s['code']) ?></code></pre></div>
              <?php endif; ?>
            </div>
          </li>
        <?php endforeach; ?>
      </ol>
    </div>
  </section>
<?php endif; ?>

<?php $X = $C['faq']; if (on($X) && $X['items']): ?>
  <section class="sec sec-alt" id="faq">
    <div class="wrap narrow">
      <?= head_block($X) ?>
      <div class="faq">
        <?php foreach ($X['items'] as $f): ?>
          <details class="reveal"><summary><?= te($f['q']) ?><?= icon('chevron') ?></summary><div class="faq-a"><?= md(t($f['a'])) ?></div></details>
        <?php endforeach; ?>
      </div>
    </div>
  </section>
<?php endif; ?>

<?php $X = $C['cta']; if (on($X)): ?>
  <section class="sec">
    <div class="wrap">
      <div class="cta-box reveal">
        <div class="cta-glow" aria-hidden="true"></div>
        <img class="cta-logo" src="assets/img/icon.svg" alt="" width="72" height="72">
        <h2><?= te($X['title']) ?></h2>
        <p class="lead"><?= te($X['text']) ?></p>
        <div class="cta-row center">
          <?php if (t($X['button'])): ?><a class="btn btn-primary" <?= link_attr($X['button_url']) ?>><?= te($X['button']) ?><?= icon('arrow') ?></a><?php endif; ?>
          <?php if (t($X['button2'])): ?><a class="btn btn-ghost" <?= link_attr($X['button2_url']) ?>><?= icon('github') ?><?= te($X['button2']) ?></a><?php endif; ?>
        </div>
      </div>
    </div>
  </section>
<?php endif; ?>

<?php endif; ?>
</main>

<?php $F = $C['footer']; ?>
<footer class="foot">
  <div class="wrap foot-in">
    <div class="foot-brand">
      <a class="brand" href="./"><img src="<?= e($logo) ?>" alt="" width="30" height="30"><?= wordmark($S['name']) ?></a>
      <p><?= te($F['text']) ?></p>
      <?php if ($S['version']): ?><span class="ver">v<?= e($S['version']) ?></span><?php endif; ?>
    </div>
    <?php foreach ($F['columns'] as $col): ?>
      <div class="foot-col">
        <h4><?= te($col['title']) ?></h4>
        <ul>
          <?php foreach (lines($col['links']) as $ln): [$lt, $lu] = array_map('trim', array_pad(explode('|', $ln, 2), 2, '#')); ?>
            <li><a <?= link_attr(($page && str_starts_with($lu, '#') ? './' : '') . $lu) ?>><?= e($lt) ?></a></li>
          <?php endforeach; ?>
        </ul>
      </div>
    <?php endforeach; ?>
  </div>
  <div class="wrap foot-bottom">
    <span><?= e(str_replace('{jahr}', date('Y'), t($F['copyright']))) ?></span>
    <a class="lang" href="<?= e(cs_self(['lang' => $other])) ?>"><?= icon('globe') ?><?= te($U['lang_switch']) ?></a>
  </div>
</footer>

<div class="lightbox" id="lightbox" hidden><button aria-label="<?= $L === 'de' ? 'Schließen' : 'Close' ?>"><?= icon('x') ?></button><img alt=""></div>
</body>
</html>
