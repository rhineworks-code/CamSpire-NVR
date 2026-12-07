// Eingebautes Handbuch: Startseite mit Kapiteln, Kapitelansicht mit Inhaltsverzeichnis, Volltextsuche mit Hervorhebung.
import { MANUAL, TAB_CHAPTER } from './manual-content.js';

export { TAB_CHAPTER };

const ICONS = {
  start: '<path d="M5 12l5 5L20 7"/>', live: '<rect x="3" y="4" width="8" height="7" rx="1"/><rect x="13" y="4" width="8" height="7" rx="1"/><rect x="3" y="13" width="8" height="7" rx="1"/><rect x="13" y="13" width="8" height="7" rx="1"/>',
  history: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', events: '<path d="M4 6h16M4 12h16M4 18h10"/>',
  faces: '<circle cx="12" cy="9" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>', bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  cam: '<path d="M3 7h12v10H3zM15 10l6-3v10l-6-3"/>', detect: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>',
  record: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="12" cy="12" r="3"/>', ha: '<path d="M3 11l9-7 9 7v9H3z"/><path d="M10 20v-6h4v6"/>',
  net: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2 20c1-4 4-6 7-6s6 2 7 6M16 4a3.5 3.5 0 0 1 0 7M18 14c2 1 3.5 3 4 6"/>',
  system: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>', training: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M7 8h6v6H7zM16 16l3 3"/>',
  look: '<circle cx="12" cy="12" r="9"/><path d="M12 3v18M12 3a9 9 0 0 1 0 18"/>', server: '<rect x="4" y="3" width="16" height="7" rx="1"/><rect x="4" y="14" width="16" height="7" rx="1"/><path d="M8 6.5h.01M8 17.5h.01"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17.5h.01"/>', book: '<path d="M4 4h6a3 3 0 0 1 3 3v13a2 2 0 0 0-2-2H4zM20 4h-5a2 2 0 0 0-2 2"/><path d="M20 4v14h-6"/>',
};
const ico = (k) => `<svg viewBox="0 0 24 24">${ICONS[k] || ICONS.book}</svg>`;

// ---------------------------------------------------------------- Suche
// Umlaute/ß vereinheitlichen, damit „grosse“ auch „große“ findet
const fold = (s) => s.toLowerCase().replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/ü/g, 'u').replace(/ß/g, 'ss');
const strip = (h) => h.replace(/<[^>]+>/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const SYN = [
  ['push', 'benachrichtigung', 'meldung', 'notification'], ['nas', 'netzwerkfestplatte', 'smb', 'synology'], ['ha', 'home assistant', 'hass'],
  ['kennzeichen', 'nummernschild', 'plate'], ['ptz', 'schwenken', 'zoom'], ['ki', 'genai', 'sprachmodell', 'ollama'],
  ['grid', 'raster', 'layout'], ['passwort', 'kennwort'], ['backup', 'sicherung'], ['log', 'protokoll'], ['theme', 'design'],
  ['fehlalarm', 'falsch erkannt'], ['aufnahme', 'recording', 'clip'], ['gesicht', 'face'], ['kamera', 'camera'], ['löschen', 'entfernen'],
  ['handy', 'smartphone', 'app'], ['speicher', 'festplatte', 'platz'],
].map((g) => g.map(fold));
const expand = (w) => { const out = new Set([w]); SYN.forEach((g) => { if (g.some((x) => x === w || (w.length > 2 && x.length > 2 && (x.startsWith(w) || w.startsWith(x))))) g.forEach((x) => out.add(x)); }); return [...out]; };

const INDEX = MANUAL.flatMap((ch) => ch.s.map((s) => {
  const text = strip(s.h);
  return { ch, s, text, ft: fold(s.t), fk: fold(s.k || ''), fx: fold(text), fc: fold(ch.t) };
}));

// Kurze Begriffe (≤ 3 Zeichen wie „ki“, „ha“) nur am Wortanfang, längere überall (auch in zusammengesetzten Wörtern)
const RX = new Map();
const count = (hay, a) => {
  if (a.length > 3) return hay.split(a).length - 1;
  let r = RX.get(a); if (!r) { r = new RegExp(`(^|[^a-z0-9])${a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'g'); RX.set(a, r); }
  return (hay.match(r) || []).length;
};

// Füllwörter zählen beim Sortieren mit, sind aber keine Pflicht und werden nicht markiert
const STOP = new Set('der die das den dem des ein eine einen einem einer und oder aber nicht kein keine keinen ist sind wird werden kann können geht gehen kommt kommen wie was wo wer warum wann ich du man mein meine es er sie wir ihr mit ohne fur von zu zum zur im in am an auf aus bei nach uber unter vor so auch noch nur mehr sehr da dann wenn als bis'.split(' '));

function search(q) {
  let words = fold(q).split(/[\s,.;:!?"„“]+/).filter((w) => w.length > 1);
  if (!words.length) return { hits: [], words: [] };
  const core = words.filter((w) => !STOP.has(w));
  if (core.length) words = [...core, ...words.filter((w) => STOP.has(w))];
  const need = core.length || words.length;
  // einfache Grundform: „schwarzes“ findet „schwarz“, „Kameras“ findet „Kamera“
  const stem = (w) => { const x = w.replace(/(ern|en|er|es|em|e|n|s)$/, ''); return x.length >= 4 ? x : w; };
  const terms = words.map((w) => expand(stem(w)));
  const score = (e, need) => {
    let sc = 0, matched = 0;
    for (const alts of terms) {
      let best = 0;
      for (const a of alts) {
        let v = 0;
        if (count(e.ft, a)) v += 12;
        if (count(e.fk, a)) v += 6;
        if (count(e.fc, a)) v += 3;
        const n = count(e.fx, a); if (n) v += Math.min(n, 6);
        if (a !== alts[0]) v *= 0.7;            // Synonyme etwas schwächer
        best = Math.max(best, v);
      }
      if (best) { matched++; sc += best; }
    }
    return matched >= need ? sc + matched * 4 : 0;
  };
  // Pflicht: alle Nicht-Füllwörter (die stehen vorne in terms)
  const score2 = (e, n) => { const sc = score(e, 0); if (!sc) return 0; const req = terms.slice(0, n).every((alts) => alts.some((a) => count(e.ft, a) || count(e.fk, a) || count(e.fc, a) || count(e.fx, a))); return req ? sc : 0; };
  let hits = INDEX.map((e) => ({ e, sc: score2(e, need) })).filter((x) => x.sc);
  let partial = false;
  if (!hits.length && need > 1) { hits = INDEX.map((e) => ({ e, sc: score(e, 1) })).filter((x) => x.sc); partial = true; }
  hits.sort((a, b) => b.sc - a.sc);
  return { hits: hits.slice(0, 40), words: (core.length ? terms.slice(0, core.length) : terms).flat(), partial };
}

// Regex für Hervorhebung: a findet auch ä usw.
const rxFor = (words) => {
  const cls = { a: '[aä]', o: '[oö]', u: '[uü]' };
  const parts = [...new Set(words)].filter((w) => w.length > 1).sort((a, b) => b.length - a.length)
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ss/g, '(?:ss|ß)').replace(/[aou]/g, (c) => cls[c]));
  return parts.length ? new RegExp(`(${parts.join('|')})`, 'gi') : null;
};
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function snippet(text, rx) {
  let i = -1;
  if (rx) { rx.lastIndex = 0; const m = rx.exec(text); if (m) i = m.index; }
  const from = Math.max(0, i - 70), to = Math.min(text.length, (i < 0 ? 0 : i) + 160);
  let s = (from ? '… ' : '') + text.slice(from, to) + (to < text.length ? ' …' : '');
  s = esc(s);
  return rx ? s.replace(rx, '<mark>$1</mark>') : s;
}

function markDom(root, rx) {
  if (!rx) return null;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: (n) => n.parentElement.closest('mark, script, style') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
  const nodes = []; while (walker.nextNode()) nodes.push(walker.currentNode);
  let first = null;
  nodes.forEach((n) => {
    rx.lastIndex = 0; if (!rx.test(n.data)) return;
    const frag = document.createDocumentFragment(); let last = 0; rx.lastIndex = 0; let m;
    while ((m = rx.exec(n.data))) {
      if (m.index > last) frag.append(n.data.slice(last, m.index));
      const mk = document.createElement('mark'); mk.className = 'man-hit'; mk.textContent = m[0]; frag.append(mk); first ||= mk;
      last = m.index + m[0].length; if (!m[0].length) rx.lastIndex++;
    }
    if (last < n.data.length) frag.append(n.data.slice(last));
    n.replaceWith(frag);
  });
  return first;
}

// ---------------------------------------------------------------- Ansicht
const st = { q: '', ch: null, sec: null, words: null };
try { Object.assign(st, JSON.parse(sessionStorage.getItem('cs-manual') || '{}'), { words: null }); } catch {}
const remember = () => { try { sessionStorage.setItem('cs-manual', JSON.stringify({ q: st.q, ch: st.ch })); } catch {} };

// target: 'kapitel' oder 'kapitel#abschnitt'
export function manualTab(el, H, target = null) {
  if (target != null) { const [c, s] = target.split('#'); st.ch = c; st.sec = s || null; st.q = ''; }
  el.innerHTML = `
    <div class="man" data-no-i18n>
      <div class="man-top">
        <div class="man-search">
          <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/></svg>
          <input type="search" id="man-q" placeholder="Handbuch durchsuchen … z. B. „Push kommt nicht“, „Zone“, „NAS“" autocomplete="off" spellcheck="false" value="${esc(st.q)}">
          <button class="btn icon" id="man-x" title="Suche leeren" ${st.q ? '' : 'hidden'}>✕</button>
        </div>
        <button class="btn small" id="man-home" title="Alle Kapitel">${ico('book')}<span>Inhalt</span></button>
      </div>
      <div class="man-wrap">
        <nav class="man-toc" id="man-toc"></nav>
        <article class="man-body" id="man-body"></article>
      </div>
    </div>`;
  const $ = (s) => el.querySelector(s);
  const qIn = $('#man-q'), body = $('#man-body'), toc = $('#man-toc');

  const renderToc = () => {
    toc.innerHTML = MANUAL.map((ch) => `
      <div class="man-tch ${st.ch === ch.id ? 'open' : ''}">
        <a href="#" data-ch="${ch.id}">${ico(ch.icon)}<span>${ch.t}</span></a>
        ${st.ch === ch.id ? `<div class="man-tsec">${ch.s.map((s) => `<a href="#" data-ch="${ch.id}" data-sec="${s.id}">${s.t}</a>`).join('')}</div>` : ''}
      </div>`).join('');
  };

  // Zurück an den Seitenanfang – so bleiben die Einstellungs-Reiter sichtbar. Nur scrollen,
  // wenn man schon weiter unten ist (beim ersten Öffnen springt nichts).
  const toTop = () => {
    if (el.getBoundingClientRect().top >= 0) return;
    const main = document.querySelector('main');
    if (main && main.scrollTop) main.scrollTo({ top: 0 });
    (document.scrollingElement || document.documentElement).scrollTo({ top: 0 });
  };

  const home = () => {
    st.ch = null; st.sec = null; remember(); renderToc();
    body.innerHTML = `
      <h1 class="man-h1">Handbuch</h1>
      <p class="man-lead">Alles über CamSpire – von der ersten Kamera bis zur Home-Assistant-Automation. Oben suchen oder ein Kapitel wählen.</p>
      <div class="man-cards">${MANUAL.map((ch) => `
        <a href="#" class="man-card" data-ch="${ch.id}">${ico(ch.icon)}<div><b>${ch.t}</b><small>${ch.s.slice(0, 4).map((s) => s.t).join(' · ')}${ch.s.length > 4 ? ' …' : ''}</small></div></a>`).join('')}
      </div>
      <h2 class="man-h2">Häufige Fragen</h2>
      <div class="man-quick">${[['notify', 'kein-push'], ['faq', 'q-fehlalarme'], ['live', 'schwarz'], ['faces', 'auswertung'], ['live', 'raster'], ['detect', 'd-genai'], ['record', 'r-ort'], ['faq', 'q-sabotage-nacht']]
        .map(([c, s]) => { const x = INDEX.find((e) => e.ch.id === c && e.s.id === s); return x ? `<a href="#" data-ch="${c}" data-sec="${s}">${x.s.t}</a>` : ''; }).join('')}</div>`;
    toTop();
  };

  const chapter = (id, sec = null, words = null) => {
    const i = MANUAL.findIndex((c) => c.id === id); if (i < 0) return home();
    const ch = MANUAL[i], prev = MANUAL[i - 1], next = MANUAL[i + 1];
    st.ch = id; st.sec = sec; remember(); renderToc();
    body.innerHTML = `
      <div class="man-crumb"><a href="#" data-home>Handbuch</a> › ${ch.t}</div>
      <h1 class="man-h1">${ico(ch.icon)}${ch.t}</h1>
      ${ch.s.length > 2 ? `<div class="man-intoc">${ch.s.map((s) => `<a href="#" data-ch="${ch.id}" data-sec="${s.id}">${s.t}</a>`).join('')}</div>` : ''}
      ${ch.s.map((s) => `<section class="man-sec" id="man-${ch.id}-${s.id}"><h2 class="man-h2">${s.t}<a href="#" class="man-anchor" data-copy="${ch.id}#${s.id}" title="Link zu diesem Abschnitt kopieren">#</a></h2>${s.h}</section>`).join('')}
      <div class="man-pn">
        ${prev ? `<a href="#" data-ch="${prev.id}" class="prev"><small>Zurück</small>‹ ${prev.t}</a>` : '<span></span>'}
        ${next ? `<a href="#" data-ch="${next.id}" class="next"><small>Weiter</small>${next.t} ›</a>` : ''}
      </div>`;
    let target = sec ? body.querySelector(`#man-${id}-${sec}`) : null;
    if (words) { const f = markDom(body, rxFor(words)); const inSec = target?.querySelector('mark.man-hit'); target = inSec || target || f; }
    requestAnimationFrame(() => {
      if (target) { target.scrollIntoView({ block: 'center' }); if (target.classList.contains('man-sec')) { target.classList.add('flash'); setTimeout(() => target.classList.remove('flash'), 1600); } }
      else toTop();
    });
  };

  const results = () => {
    const { hits, words, partial } = search(st.q);
    remember();
    st.words = words;
    const rx = rxFor(words);
    body.innerHTML = `
      <div class="man-crumb"><a href="#" data-home>Handbuch</a> › Suche</div>
      <h1 class="man-h1">${hits.length ? `${hits.length} Treffer` : 'Nichts gefunden'} <span class="muted">für „${esc(st.q)}“</span></h1>
      ${partial && hits.length ? '<p class="muted">Kein Abschnitt enthält alle Wörter – hier die Abschnitte mit einem Teil davon.</p>' : ''}
      ${hits.length ? `<div class="man-res">${hits.map(({ e }) => `
        <a href="#" class="man-hitrow" data-ch="${e.ch.id}" data-sec="${e.s.id}" data-hl>
          <small>${ico(e.ch.icon)}${e.ch.t}</small><b>${rx ? esc(e.s.t).replace(rx, '<mark>$1</mark>') : esc(e.s.t)}</b>
          <span>${snippet(e.text, rx)}</span></a>`).join('')}</div>`
        : `<p>Versuche andere oder weniger Wörter, z. B. nur „Push“ statt „Push kommt nicht an“. Oder stöbere im <a href="#" data-home>Inhaltsverzeichnis</a>.</p>`}`;
    renderToc();
  };

  const go = () => (st.q.trim() ? results() : st.ch ? chapter(st.ch, st.sec) : home());

  let t = 0;
  qIn.oninput = () => { st.q = qIn.value; $('#man-x').hidden = !st.q; clearTimeout(t); t = setTimeout(() => { if (!st.q.trim()) { st.ch = null; } go(); }, 160); };
  qIn.onkeydown = (e) => { if (e.key === 'Enter') { clearTimeout(t); go(); qIn.blur(); } if (e.key === 'Escape') { qIn.value = ''; qIn.oninput(); } };
  $('#man-x').onclick = () => { qIn.value = ''; qIn.oninput(); qIn.focus(); };
  $('#man-home').onclick = () => { st.q = ''; qIn.value = ''; $('#man-x').hidden = true; home(); };

  el.addEventListener('click', (e) => {
    const a = e.target.closest('a[data-ch], a[data-home], a[data-go], a[data-copy]'); if (!a) return;
    e.preventDefault();
    if (a.dataset.copy) {
      const url = `${location.origin}${location.pathname}#/handbuch/${a.dataset.copy.replace('#', '/')}`;
      navigator.clipboard?.writeText(url).then(() => H.toast('Link kopiert'), () => {}); return;
    }
    if (a.dataset.home !== undefined) { st.q = ''; qIn.value = ''; $('#man-x').hidden = true; return home(); }
    let ch = a.dataset.ch, sec = a.dataset.sec || null;
    if (a.dataset.go) [ch, sec = null] = a.dataset.go.split('#');
    const words = a.dataset.hl !== undefined ? st.words : null;
    if (!words) { st.q = ''; qIn.value = ''; $('#man-x').hidden = true; }
    chapter(ch, sec, words);
  });

  const onKey = (e) => { if (e.key === '/' && !e.target.closest('input, textarea, select') && document.body.contains(qIn)) { e.preventDefault(); qIn.focus(); qIn.select(); } };
  document.addEventListener('keydown', onKey);
  const obs = new MutationObserver(() => { if (!document.body.contains(el) || !el.contains(qIn)) { document.removeEventListener('keydown', onKey); obs.disconnect(); } });
  obs.observe(document.body, { childList: true, subtree: true });

  go();
}
