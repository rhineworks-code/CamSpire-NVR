/* CamSpire – Adminbereich: Listen, Bildauswahl, Hinweise */
(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const csrf = document.body.dataset.csrf;

  // Menü auf dem Handy
  const burger = $('#burger'), side = $('#side');
  if (burger && side) {
    burger.addEventListener('click', (e) => { e.stopPropagation(); side.classList.toggle('open'); });
    document.addEventListener('click', (e) => { if (!side.contains(e.target)) side.classList.remove('open'); });
  }

  // Rückfragen
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-confirm]');
    if (b && !confirm(b.dataset.confirm)) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);

  // Ungespeicherte Änderungen
  const form = $('[data-dirty-guard]');
  let dirty = false;
  const markDirty = () => { dirty = true; const n = $('.dirty-note'); if (n) n.hidden = false; };
  if (form) {
    form.addEventListener('input', markDirty);
    form.addEventListener('change', markDirty);
    form.addEventListener('submit', () => { dirty = false; });
    addEventListener('beforeunload', (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });
    addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); dirty = false; form.requestSubmit(); } });
  }

  // Listen: hinzufügen, verschieben, entfernen, einklappen
  let uid = Date.now();
  const updateTitle = (item) => {
    const inp = $$('.item-b input:not([type]), .item-b input[lang="de"], .item-b textarea[lang="de"]', item).find((i) => i.value.trim() && !i.closest('.img-field'));
    const t = $(':scope > .item-h .item-t', item);
    if (t && inp) t.textContent = inp.value.trim().split('\n')[0].slice(0, 70);
  };
  document.addEventListener('click', (e) => {
    const add = e.target.closest('[data-add]');
    if (add) {
      const list = add.closest('[data-list]');
      const tpl = $(':scope > template', list);
      const html = tpl.innerHTML.replaceAll('__ID__', 'n' + (uid++));
      const box = document.createElement('div'); box.innerHTML = html;
      const item = box.firstElementChild; item.classList.add('new');
      $(':scope > .items', list).append(item);
      initColors(item);
      const first = $('input, textarea', item); if (first) first.focus();
      markDirty(); return;
    }
    const item = e.target.closest('[data-item]');
    if (!item) return;
    if (e.target.closest('[data-del]')) {
      if (confirm('Diesen Eintrag entfernen?')) { item.remove(); markDirty(); }
    } else if (e.target.closest('[data-up]')) {
      const p = item.previousElementSibling; if (p) { p.before(item); markDirty(); }
    } else if (e.target.closest('[data-down]')) {
      const n = item.nextElementSibling; if (n) { n.after(item); markDirty(); }
    } else if (e.target.closest('[data-fold]')) {
      item.classList.toggle('closed');
    }
  });
  document.addEventListener('input', (e) => { const it = e.target.closest('[data-item]'); if (it) updateTitle(it); });
  // Lange Listen eingeklappt starten
  $$('[data-list]').forEach((l) => { const its = $$(':scope > .items > [data-item]', l); if (its.length > 3) its.forEach((i) => i.classList.add('closed')); });

  // Farbwähler mit Textfeld koppeln
  function initColors(root = document) {
    $$('.color', root).forEach((c) => {
      const [pick, txt] = $$('input', c);
      pick.addEventListener('input', () => { txt.value = pick.value; markDirty(); });
      txt.addEventListener('input', () => { if (/^#[0-9a-f]{6}$/i.test(txt.value)) pick.value = txt.value; });
    });
  }
  initColors();

  // Bildvorschau aktualisieren
  document.addEventListener('input', (e) => {
    const f = e.target.closest('.img-field'); if (!f || e.target.tagName !== 'INPUT') return;
    setThumb(f, e.target.value);
  });
  function setThumb(field, path) {
    const th = $('.thumb', field);
    if (/^(assets\/img|uploads)\/[\w.\-/]+$/.test(path) || /^https:\/\//.test(path)) {
      th.innerHTML = ''; const im = new Image(); im.src = /^https:/.test(path) ? path : '../' + path; th.append(im);
    }
  }

  // Bildauswahl
  const picker = $('#picker');
  let target = null;
  async function loadMedia() {
    const grid = $('.picker-grid', picker);
    grid.innerHTML = '<p class="muted">Lade …</p>';
    const r = await fetch('?a=media_json', { headers: { Accept: 'application/json' } });
    const list = await r.json();
    grid.innerHTML = '';
    for (const m of list) {
      const b = document.createElement('button'); b.type = 'button';
      const im = new Image(); im.loading = 'lazy'; im.src = '../' + m.path; im.alt = '';
      const s = document.createElement('span'); s.textContent = m.name;
      b.append(im, s);
      b.addEventListener('click', () => choose(m.path));
      grid.append(b);
    }
  }
  function choose(path) {
    if (!target) return;
    const inp = $('input', target); inp.value = path; setThumb(target, path); markDirty();
    picker.hidden = true;
  }
  if (picker) {
    document.addEventListener('click', (e) => {
      const p = e.target.closest('[data-pick]');
      if (p) { target = p.closest('.img-field'); picker.hidden = false; loadMedia(); }
    });
    picker.addEventListener('click', (e) => { if (e.target === picker || e.target.closest('[data-close]')) picker.hidden = true; });
    addEventListener('keydown', (e) => { if (e.key === 'Escape') picker.hidden = true; });
    $('input[type=file]', picker).addEventListener('change', async (e) => {
      const f = e.target.files[0]; if (!f) return;
      const fd = new FormData(); fd.append('file', f); fd.append('csrf', csrf);
      const r = await fetch('?a=upload&json=1', { method: 'POST', body: fd, headers: { Accept: 'application/json' } });
      const j = await r.json().catch(() => ({ error: 'Hochladen fehlgeschlagen.' }));
      e.target.value = '';
      if (j.error) { alert(j.error); return; }
      choose(j.path);
    });
  }

  // Pfad kopieren
  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-copy]'); if (!b) return;
    try { await navigator.clipboard.writeText(b.dataset.copy); } catch { prompt('Pfad:', b.dataset.copy); return; }
    const t = b.lastChild.textContent; b.lastChild.textContent = 'Kopiert'; setTimeout(() => { b.lastChild.textContent = t; }, 1200);
  });

  // Meldungen ausblenden
  setTimeout(() => $$('.flash.ok').forEach((f) => { f.style.transition = 'opacity .5s'; f.style.opacity = '0'; setTimeout(() => f.remove(), 500); }), 4000);
})();
