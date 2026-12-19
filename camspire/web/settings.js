import { accountTab, initAccount, usersTab } from './account.js';
import { tabTraining as trainingTab } from './training.js';
import { LANGS, currentLang, setLang } from './i18n.js';
import { THEMES, applyTheme, currentTheme, applyWidth, currentWidth, currentSaver, setSaver, onMobileData } from './theme.js';
import { manualTab, TAB_CHAPTER } from './manual.js';
// CamSpire NVR – Einstellungen (Kameras, Erkennung, Gesichter, Aufnahme, Home Assistant, Zugang)
let H; // Helfer aus app.js: { api, esc, toast, openModal, closeModal, ICON, $, $$, main, reloadConfig }

const LABEL_DE = { person: 'Person', bicycle: 'Fahrrad', car: 'Auto', motorcycle: 'Motorrad', bus: 'Bus', truck: 'LKW',
  boat: 'Boot', train: 'Zug', airplane: 'Flugzeug', bird: 'Vogel', cat: 'Katze', dog: 'Hund', horse: 'Pferd',
  sheep: 'Schaf', cow: 'Kuh', elephant: 'Elefant', bear: 'Bär', zebra: 'Zebra', giraffe: 'Giraffe' };
const GROUP_DE = { person: 'Personen', vehicle: 'Fahrzeuge', animal: 'Tiere' };
const ZONE_COLORS = ['#ff78c8', '#5eead4', '#ffc850', '#3caaff', '#a78bfa', '#78e678'];

// Hersteller-Vorlagen für RTSP-Adressen
const TEMPLATES = {
  hikvision: { name: 'Hikvision / Annke / HiLook', main: 'rtsp://{u}:{p}@{ip}:554/Streaming/Channels/101', sub: 'rtsp://{u}:{p}@{ip}:554/Streaming/Channels/102' },
  dahua: { name: 'Dahua / Amcrest / Lorex', main: 'rtsp://{u}:{p}@{ip}:554/cam/realmonitor?channel=1&subtype=0', sub: 'rtsp://{u}:{p}@{ip}:554/cam/realmonitor?channel=1&subtype=1' },
  reolink: { name: 'Reolink (H.264)', main: 'rtsp://{u}:{p}@{ip}:554/h264Preview_01_main', sub: 'rtsp://{u}:{p}@{ip}:554/h264Preview_01_sub' },
  reolink265: { name: 'Reolink (H.265, 4K)', main: 'rtsp://{u}:{p}@{ip}:554/h265Preview_01_main', sub: 'rtsp://{u}:{p}@{ip}:554/h264Preview_01_sub' },
  tapo: { name: 'TP-Link Tapo / VIGI', main: 'rtsp://{u}:{p}@{ip}:554/stream1', sub: 'rtsp://{u}:{p}@{ip}:554/stream2' },
  foscam: { name: 'Foscam', main: 'rtsp://{u}:{p}@{ip}:554/videoMain', sub: 'rtsp://{u}:{p}@{ip}:554/videoSub' },
  axis: { name: 'Axis', main: 'rtsp://{u}:{p}@{ip}/axis-media/media.amp?resolution=1920x1080', sub: 'rtsp://{u}:{p}@{ip}/axis-media/media.amp?resolution=640x360' },
  uniview: { name: 'Uniview', main: 'rtsp://{u}:{p}@{ip}:554/media/video1', sub: 'rtsp://{u}:{p}@{ip}:554/media/video2' },
  camhi: { name: 'CamHi / SV3C / HiChip', main: 'rtsp://{u}:{p}@{ip}:554/11', sub: 'rtsp://{u}:{p}@{ip}:554/12' },
  onvif: { name: 'ONVIF (automatisch)', main: 'onvif://{u}:{p}@{ip}:80', sub: '' },
};

const S = { cfg: null, orig: '', meta: null, tab: 'cameras', stats: null };
// Hinweis, wenn ein Modell fehlt – in der Lite-Variante ist das gewollt
const missingHint = (what) => S.meta?.variant === 'lite'
  ? `${what} ist in der Variante „Lite“ nicht enthalten – zum Nachrüsten den Installer erneut starten und „Prozessor“ oder „Grafikkarte“ wählen`
  : 'Modell fehlt im Image';
const clone = (o) => JSON.parse(JSON.stringify(o));
const getP = (o, p) => p.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
const setP = (o, p, v) => { const ks = p.split('.'); const last = ks.pop(); const t = ks.reduce((a, k) => (a[k] ??= {}), o); t[last] = v; };
const slug = (s) => String(s || '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
  .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
const dirty = () => !!S.cfg && JSON.stringify(S.cfg) !== S.orig;
const maskUrl = (u) => String(u || '').replace(/\/\/([^:@/]+):([^@/]+)@/, '//$1:•••@');

// ---------------------------------------------------------------- Formular-Bausteine
const row = (label, control, hint = '') => `<div class="f-row"><div class="f-label">${label}${hint ? `<small>${hint}</small>` : ''}</div><div class="f-ctl">${control}</div></div>`;
const toggle = (path, obj = 'cfg') => `<button type="button" class="switch" data-bind="${path}" data-kind="bool" data-obj="${obj}"></button>`;
const text = (path, ph = '', type = 'text', obj = 'cfg') => `<input type="${type}" data-bind="${path}" data-kind="str" data-obj="${obj}" placeholder="${H.esc(ph)}" autocomplete="off" spellcheck="false">`;
const num = (path, min, max, step = 1, obj = 'cfg') => `<input type="number" data-bind="${path}" data-kind="num" data-obj="${obj}" min="${min}" max="${max}" step="${step}">`;
const range = (path, min, max, step, fmt = 'v', obj = 'cfg') => `<div class="range"><input type="range" data-bind="${path}" data-kind="num" data-obj="${obj}" min="${min}" max="${max}" step="${step}"><output data-fmt="${fmt}"></output></div>`;
const select = (path, opts, obj = 'cfg') => `<select data-bind="${path}" data-kind="str" data-obj="${obj}">${opts.map(([v, l]) => `<option value="${H.esc(v)}">${H.esc(l)}</option>`).join('')}</select>`;
const seg = (path, opts, obj = 'cfg') => `<div class="seg" data-bind="${path}" data-kind="seg" data-obj="${obj}">${opts.map(([v, l]) => `<button type="button" data-v="${H.esc(v)}">${H.esc(l)}</button>`).join('')}</div>`;
// Gesichtserkennung: 5 Stufen pro Kamera
const FACE_LEVELS = [['1', '1'], ['2', '2'], ['3', '3'], ['4', '4'], ['5', '5']];
const FACE_LEVEL_HINT = { 1: 'sehr streng – nur große, scharfe, frontale Gesichter', 2: 'streng', 3: 'normal – für die meisten Kameras',
  4: 'empfindlich – auch kleinere/seitliche Gesichter', 5: 'sehr empfindlich – für weit entfernte Kameras, mehr Fehlzuordnungen möglich' };
const fmtOut = (fmt, v) => fmt === 'pct1' ? `${(v * 100).toFixed(2).replace('.', ',')} %` : fmt === 'pct' ? `${Math.round(v * 100)} %` : fmt === 's' ? `${v} s` : fmt === 'fps' ? `${v} fps` : fmt === 'px' ? `${v} px` : String(v);

// Bindet alle [data-bind]-Elemente in root an ein Objekt (objs[name])
function bind(root, objs, onChange) {
  H.$$('[data-bind]', root).forEach((el) => {
    const o = objs[el.dataset.obj || 'cfg']; const p = el.dataset.bind; const k = el.dataset.kind;
    const out = el.parentElement.querySelector('output');
    const show = () => { if (out) out.textContent = fmtOut(out.dataset.fmt, el.value); };
    const v = getP(o, p);
    if (k === 'bool') {
      el.classList.toggle('on', !!v);
      el.onclick = () => { const nv = !getP(o, p); setP(o, p, nv); el.classList.toggle('on', nv); onChange(p, nv); };
    } else if (k === 'seg') {
      const sync = () => H.$$('button', el).forEach((b) => b.classList.toggle('on', b.dataset.v === String(getP(o, p))));
      sync();
      H.$$('button', el).forEach((b) => (b.onclick = () => { setP(o, p, b.dataset.v); sync(); onChange(p, b.dataset.v); }));
    } else {
      el.value = v ?? '';
      show();
      el.oninput = () => {
        let nv = el.value;
        if (k === 'num') nv = nv === '' ? null : Number(nv);
        setP(o, p, nv); show(); onChange(p, nv);
      };
    }
  });
}

function labelChips(selected, onToggle, labels) {
  const groups = { person: [], vehicle: [], animal: [] };
  labels.forEach((l) => groups[S.meta.groups[l]]?.push(l));
  return Object.entries(groups).map(([g, ls]) => `<div class="chipgroup"><span>${GROUP_DE[g]}</span><div class="chips">${ls.map((l) =>
    `<span class="chip ${selected.includes(l) ? 'on' : ''}" data-l="${l}">${H.esc(LABEL_DE[l] || l)}</span>`).join('')}</div></div>`).join('');
}
function bindChips(root, list, onChange) {
  H.$$('.chip[data-l]', root).forEach((c) => (c.onclick = () => {
    const l = c.dataset.l; const i = list.indexOf(l);
    if (i >= 0) list.splice(i, 1); else list.push(l);
    c.classList.toggle('on', i < 0); onChange();
  }));
}

// ---------------------------------------------------------------- Laden / Speichern
async function load() {
  const r = await H.api('/api/settings');
  S.cfg = r.config; S.meta = r.meta; S.orig = JSON.stringify(S.cfg);
}

async function save(msg) {
  const btn = H.$('#sb-save'); if (btn) btn.disabled = true;
  try {
    const r = await H.api('/api/settings', { method: 'PUT', json: S.cfg });
    S.cfg = r.config; S.orig = JSON.stringify(S.cfg); S.meta.first_run = !Object.keys(S.cfg.cameras).length;
    H.toast(`<div><b>${H.esc(msg || 'Gespeichert')}</b><div style="color:var(--muted);font-size:12px">${r.changed.length ? 'Neu gestartet: ' + H.esc(r.changed.join(', ')) : 'Sofort aktiv'}</div></div>`);
    await H.reloadConfig();
    return true;
  } catch (e) {
    H.toast(`<div style="color:var(--danger)"><b>Nicht gespeichert</b><div style="font-size:12px">${H.esc(e.message)}</div></div>`);
    return false;
  } finally { updateBar(); if (btn) btn.disabled = false; }
}

function updateBar() {
  const bar = H.$('#savebar'); if (bar) bar.hidden = !S.cfg || !dirty();
}

// ---------------------------------------------------------------- Seite
const TAB_SHORT = { manual: 'Handbuch', alarm: 'Alarm & Kennz.', record: 'Aufnahme', ha: 'Home Assistant', account: 'Mein Konto' };
const TAB_ICON = {
  manual: '<path d="M4 4h6a3 3 0 0 1 3 3v13a2 2 0 0 0-2-2H4zM20 4h-5a2 2 0 0 0-2 2"/><path d="M20 4v14h-6"/>',
  system: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  updates: '<path d="M21 12a9 9 0 1 1-2.6-6.4"/><path d="M21 4v5h-5"/><path d="M12 8v4l3 2"/>',
  look: '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 0 0 18c1.5 0 2-1 2-2s-1-1.5-1-2.5 1-1.5 2-1.5h2a4 4 0 0 0 4-4c0-4.4-4-8-9-8z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10" cy="7" r="1"/><circle cx="15" cy="7.5" r="1"/>',
  training: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M7 8h6v6H7zM16 16l3 3"/>',
  cameras: '<path d="M3 7h12v10H3zM15 10l6-3v10l-6-3"/>',
  detect: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>',
  faces: '<circle cx="12" cy="9" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
  alarm: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>',
  record: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="12" cy="12" r="3"/>',
  ha: '<path d="M3 11l9-7 9 7v9H3z"/><path d="M10 20v-6h4v6"/>',
  access: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2 20c1-4 4-6 7-6s6 2 7 6M16 4a3.5 3.5 0 0 1 0 7M18 14c2 1 3.5 3 4 6"/>',
  account: '<circle cx="12" cy="8" r="4"/><path d="M5 21c1.5-4 4-5.5 7-5.5s5.5 1.5 7 5.5"/>',
};

export async function settingsPage(helpers, editId = null) {
  H = helpers;
  initAccount(helpers);
  const me = H.state.me;
  const canCfg = me.is_admin || me.perms.includes('settings');
  const tabs = [];
  if (canCfg) tabs.push(['cameras', 'Kameras'], ['detect', 'Erkennung'], ['faces', 'Gesichter'], ['alarm', 'Alarm & Kennzeichen'], ['record', 'Aufnahme & Speicher'], ['ha', 'Home Assistant'], ['access', 'Netzwerk']);
  if (me.is_admin) tabs.push(['users', 'Benutzer'], ['training', 'Trainingsdaten']);
  if (me.is_admin || me.perms.includes('system')) tabs.push(['system', 'System']);
  if (me.is_admin) tabs.push(['updates', 'Updates']);
  tabs.push(['look', 'Darstellung'], ['account', 'Mein Konto'], ['manual', 'Handbuch']);
  const my = H.state.navSeq;
  if (canCfg) await load();
  if (my !== H.state.navSeq) return;   // Seite schon verlassen, nicht die neue überschreiben
  if (H.state?.settingsTab) { S.tab = H.state.settingsTab; H.state.settingsTab = null; }
  if (H.state?.manualTarget != null) { S.tab = 'manual'; S.manualTarget = H.state.manualTarget; H.state.manualTarget = null; }
  if (!tabs.some(([k]) => k === S.tab)) S.tab = tabs[0][0];
  if (canCfg && S.meta.first_run && !Object.keys(S.cfg.cameras).length) S.tab = 'cameras';
  H.main.innerHTML = `<div class="set-page">
    <div class="page-head"><h1>${canCfg ? 'Einstellungen' : 'Mein Konto'}</h1><span class="spacer"></span>
      <button class="btn small" id="s-help" title="Passendes Kapitel im Handbuch öffnen"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17.5h.01"/></svg><span>Hilfe</span></button>
</div>
    <div class="tabs wide" id="stabs">${tabs.map(([k, l]) => `<button data-t="${k}" class="${S.tab === k ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div class="stab-pick" id="spick">
      <button class="stab-cur" id="spick-btn" aria-haspopup="true"><span id="spick-cur"></span><svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg></button>
      <div class="stab-menu" id="spick-menu" hidden>${tabs.map(([k, l]) => `<button data-t="${k}"><svg viewBox="0 0 24 24">${TAB_ICON[k] || ''}</svg><span>${TAB_SHORT[k] || l}</span></button>`).join('')}</div>
    </div>
    <div id="stab"></div>
    <div class="savebar" id="savebar" hidden><span>Ungespeicherte Änderungen</span><span class="spacer"></span>
      <button class="btn" id="sb-reset">Verwerfen</button><button class="btn primary" id="sb-save">Speichern</button></div></div>`;
  const label = Object.fromEntries(tabs);
  const pick = (t) => {
    S.tab = t;
    H.$$('#stabs button').forEach((x) => x.classList.toggle('on', x.dataset.t === t));
    H.$$('#spick-menu button').forEach((x) => x.classList.toggle('on', x.dataset.t === t));
    H.$('#spick-cur').innerHTML = `<svg viewBox="0 0 24 24">${TAB_ICON[t] || ''}</svg>${label[t]}`;
    H.$('#spick-menu').hidden = true; H.$('#spick').classList.remove('open');
    renderTab();
  };
  H.$$('#stabs button, #spick-menu button').forEach((b) => (b.onclick = () => pick(b.dataset.t)));
  H.$('#s-help').onclick = () => { if (S.tab !== 'manual') { S.manualTarget = TAB_CHAPTER[S.tab] || null; pick('manual'); } };
  H.$('#spick-btn').onclick = (e) => { e.stopPropagation(); const m = H.$('#spick-menu'); m.hidden = !m.hidden; H.$('#spick').classList.toggle('open', !m.hidden); };
  const closePick = (e) => { if (!e.target.closest('#spick')) { const m = H.$('#spick-menu'); if (m) { m.hidden = true; H.$('#spick').classList.remove('open'); } } };
  document.addEventListener('click', closePick);
  H.$('#spick-cur').innerHTML = `<svg viewBox="0 0 24 24">${TAB_ICON[S.tab] || ''}</svg>${label[S.tab]}`;
  H.$$('#spick-menu button').forEach((x) => x.classList.toggle('on', x.dataset.t === S.tab));
  H.$('#sb-save').onclick = async () => {
    // Nach dem Speichern liefert der Server ein neues Einstellungs-Objekt -> Felder neu daran binden,
    // sonst landen weitere Änderungen im alten Objekt und die Speichern-Leiste erscheint nicht mehr.
    const sc = document.scrollingElement, main = H.$('main');
    const y = sc ? sc.scrollTop : 0, my = main ? main.scrollTop : 0;
    if (await save()) {
      renderTab();
      setTimeout(() => { if (sc) sc.scrollTop = y; if (main) main.scrollTop = my; }, 60);
    }
  };
  H.$('#sb-reset').onclick = () => { S.cfg = JSON.parse(S.orig); renderTab(); updateBar(); };
  if (H.$('#imp')) H.$('#imp').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    if (!confirm('Aktuelle Einstellungen durch die Datei ersetzen?')) return;
    const fd = new FormData(); fd.append('file', f);
    try { await H.api('/api/settings/import', { method: 'POST', body: fd }); H.toast('Konfiguration importiert'); await load(); await H.reloadConfig(); renderTab(); }
    catch (err) { H.toast(`<span style="color:var(--danger)">${H.esc(err.message)}</span>`); }
  };
  const beforeUnload = (e) => { if (dirty()) { e.preventDefault(); e.returnValue = ''; } };
  window.addEventListener('beforeunload', beforeUnload);
  if (editId && S.cfg.cameras[editId]) S.tab = 'cameras';
  renderTab();
  if (editId && S.cfg.cameras[editId]) openCameraEditor(editId);
  return () => { window.removeEventListener('beforeunload', beforeUnload); document.removeEventListener('click', closePick); };
}

function renderTab() {
  const el = H.$('#stab');
  const r = { cameras: tabCameras, detect: tabDetect, faces: tabFaces, alarm: tabAlarm, record: tabRecord, ha: tabHA, access: tabAccess,
    users: usersTab, account: accountTab, system: tabSystem, look: tabLook, training: tabTraining, updates: (e) => H.updatesTab(e),
    manual: (e) => { const t = S.manualTarget; S.manualTarget = null; manualTab(e, H, t); } }[S.tab];
  H.$('#savebar').hidden = !['cameras', 'detect', 'faces', 'alarm', 'record', 'ha', 'access'].includes(S.tab) || !dirty();
  const tab = S.tab;
  el.classList.toggle('cols', COL_TABS.includes(tab));
  if (tab !== 'system') { statusStop?.(); statusStop = null; clearInterval(logTimer); }
  Promise.resolve(r(el)).then(() => { if (S.tab === tab) foldCards(el, tab); });
}

// Formular-Reiter: auf großen Bildschirmen mehrspaltig (siehe #stab.cols im CSS)
const COL_TABS = ['detect', 'faces', 'alarm', 'record', 'ha', 'access', 'look', 'account'];

// Handy: lange Seiten als aufklappbare Abschnitte – nur der Titel ist sichtbar, ein Tipp klappt auf.
const FOLD_TABS = ['detect', 'record', 'alarm', 'ha', 'faces'];
function foldCards(el, tab) {
  if (!FOLD_TABS.includes(tab) || !matchMedia('(max-width: 860px)').matches) return;
  const cards = [...el.querySelectorAll(':scope > .card, :scope > div > .card')].filter((c) => c.querySelector(':scope > h3'));
  if (cards.length < 3) return;
  const key = `cs-open:${tab}`;
  let open;
  try { open = JSON.parse(sessionStorage.getItem(key) || 'null'); } catch { open = null; }
  if (!Array.isArray(open)) open = [cards[0].querySelector(':scope > h3').textContent];
  cards.forEach((c) => {
    const h = c.querySelector(':scope > h3');
    c.classList.add('fold');
    c.classList.toggle('open', open.includes(h.textContent));
    h.onclick = () => {
      c.classList.toggle('open');
      const now = cards.filter((x) => x.classList.contains('open')).map((x) => x.querySelector(':scope > h3').textContent);
      try { sessionStorage.setItem(key, JSON.stringify(now)); } catch {}
    };
  });
}

const onChange = () => updateBar();

// ---------------------------------------------------------------- Kameras
async function tabCameras(el) {
  const cams = Object.entries(S.cfg.cameras);
  let stats = {};
  try { stats = (await H.api('/api/stats')).cameras; } catch {}
  if (S.tab !== 'cameras' || !el.isConnected) return;
  el.innerHTML = `
    ${!cams.length ? `<div class="welcome card"><img src="/static/icon.svg" alt=""><div><h2>Willkommen bei CamSpire</h2>
      <p>Füge deine erste Kamera hinzu. Am einfachsten über eine Hersteller-Vorlage – oder lass CamSpire per ONVIF im Netzwerk suchen.</p></div></div>` : ''}
    <div class="row-actions"><button class="btn primary" id="cam-add">${H.ICON.plus} Kamera hinzufügen</button>
      <button class="btn" id="cam-scan">Kameras im Netzwerk suchen</button></div>
    <div class="cam-list">${cams.map(([id, c]) => {
      const st = { online: 'online', offline: 'offline', connecting: 'verbindet', stalled: 'hängt', starting: 'startet' }[stats[id]?.status] || 'neu';
      return `<div class="cam-row" data-id="${id}">
        <img loading="lazy" src="/api/cameras/${id}/frame.jpg?w=320" onerror="this.style.visibility='hidden'" alt="">
        <div class="info"><div class="n">${H.esc(c.name)} <span class="pill ${st === 'online' ? 'ok' : st === 'neu' ? '' : 'bad'}">${st}</span></div>
          <div class="m">${H.esc(maskUrl(c.main))}</div>
          <div class="m">${c.sub ? 'Substream ✓ · ' : ''}${c.detect.fps} fps · ${Object.keys(c.zones || {}).length} Zonen · ${Object.keys(c.lines || {}).length ? `${Object.keys(c.lines).length} Linien · ` : ''}${c.plates ? 'Kennzeichen · ' : ''}${c.faces ? 'Gesichter · ' : ''}${{ events: 'Ereignis-Aufnahme', continuous: 'Daueraufnahme', off: 'keine Aufnahme' }[!c.record ? 'off' : (c.record_mode && c.record_mode !== 'default' ? c.record_mode : S.cfg.record.mode)]}${c.detect.enabled ? '' : ' · Erkennung aus'}</div></div>
        <button class="btn small">Bearbeiten</button></div>`;
    }).join('')}</div>`;
  H.$('#cam-add', el).onclick = () => openCameraEditor(null);
  H.$('#cam-scan', el).onclick = openOnvifScan;
  H.$$('.cam-row', el).forEach((r) => (r.onclick = () => openCameraEditor(r.dataset.id)));
}

function newCamera(name = '') {
  return { name, main: '', sub: null, detect: { stream: 'sub', width: null, height: null, fps: 5, enabled: true },
    hwaccel: 'cuda', faces: true, face_level: 3, record: true, record_mode: 'default', events_days: null, continuous_days: null,
    live_transcode: 'auto', objects: null, zones: {}, lines: {}, require_zone: false, plates: false, masks: [], privacy: [], tamper: true, sounds: [],
    doorbell: false, ptz: newPtz(), motion: { threshold: 25, min_area: 0.002 } };
}
function newPtz() {
  return { enabled: false, host: '', port: 80, username: '', password: '', autotrack: false, track_motion: false, track_objects: ['person'], home_preset: '', return_after: 20, speed: 0.5, invert_pan: false, invert_tilt: false, settle: 1.5 };
}

export function openCameraEditor(id, preset = null, tplInit = null) {
  const isNew = !id;
  const cam = isNew ? Object.assign(newCamera(), preset || {}) : clone(S.cfg.cameras[id]);
  cam.ptz = { ...newPtz(), ...(cam.ptz || {}) };
  const st = { id: id || '', tpl: { brand: 'hikvision', ip: '', u: 'admin', p: '', ...(tplInit || {}) }, useGlobalObjects: !cam.objects, testImg: null,
    res: { auto: !(cam.detect.width && cam.detect.height) } };
  const card = H.openModal(`
    <div class="m-head"><h2>${isNew ? 'Neue Kamera' : H.esc(cam.name)}</h2><span class="spacer"></span>
      ${isNew ? '' : `<button class="btn icon danger" id="c-del" title="Kamera löschen">${H.ICON.trash}</button>`}
      <button class="btn icon" data-close>${H.ICON.close}</button></div>
    <div class="m-body cam-editor">
      <section><h3>Allgemein</h3>
        ${row('Name', text('name', 'z. B. Einfahrt', 'text', 'cam'))}
        ${row('ID', `<input type="text" id="c-id" value="${H.esc(st.id)}" placeholder="wird aus dem Namen erzeugt" autocapitalize="none" spellcheck="false">`, isNew ? 'für MQTT/Home Assistant, a–z 0–9 _' : 'änderbar – Aufnahmen und Ereignisse werden übernommen, in Home Assistant entstehen neue Entitäten')}
      </section>
      <section><h3>Verbindung</h3>
        <div class="tpl card">
          <div class="tpl-grid">
            <label>Hersteller${select('brand', Object.entries(TEMPLATES).map(([k, t]) => [k, t.name]), 'tpl')}</label>
            <label>IP-Adresse${text('ip', '192.168.1.50', 'text', 'tpl')}</label>
            <label>Benutzer${text('u', 'admin', 'text', 'tpl')}</label>
            <label>Passwort${text('p', '', 'password', 'tpl')}</label>
          </div>
          <button class="btn small" id="c-tpl">Adressen erzeugen</button>
        </div>
        ${row('Hauptstream', `<div class="url">${text('main', 'rtsp://benutzer:passwort@ip:554/…', 'text', 'cam')}<button class="btn small" data-test="main">Testen</button></div><div class="test" id="t-main"></div>`, 'volle Auflösung – Aufnahme & Vollbild')}
        ${row('Substream', `<div class="url"><input type="text" id="c-sub" placeholder="optional, empfohlen" spellcheck="false"><button class="btn small" data-test="sub">Testen</button></div><div class="test" id="t-sub"></div>`, 'kleine Auflösung – Erkennung & Live-Raster')}
      </section>
      <section><h3>Erkennung</h3>
        ${row('Erkennung aktiv', toggle('detect.enabled', 'cam'))}
        ${row('Erkennungs-Stream', seg('detect.stream', [['sub', 'Substream'], ['main', 'Hauptstream']], 'cam'), 'Gesichter brauchen mind. 720p')}
        ${row('Bilder pro Sekunde', range('detect.fps', 1, 15, 1, 'fps', 'cam'), 'mehr = schnellere Reaktion, mehr GPU-Last')}
        ${row('Auflösung', `${toggle('auto', 'res')} <span class="muted">automatisch</span><div class="wh" id="c-wh">${num('detect.width', 320, 3840, 2, 'cam')} × ${num('detect.height', 240, 2160, 2, 'cam')}</div>`)}
        ${row('GPU-Dekodierung (NVDEC)', `<button type="button" class="switch" id="c-hw"></button>`)}
        ${row('Objekte', `${toggle('use', 'og')} <span class="muted">globale Auswahl verwenden</span><div id="c-objs"></div>`)}
        ${row('Gesichtserkennung', toggle('faces', 'cam'))}
        ${row('Gesichter-Empfindlichkeit', `${seg('face_level', FACE_LEVELS, 'cam')}<div class="muted fl-hint" style="margin-top:6px"></div>`, '1 = streng · 5 = empfindlich')}
        ${row('Kennzeichenerkennung', toggle('plates', 'cam'), 'liest Nummernschilder von Fahrzeugen – nutzt dafür den Hauptstream; bekannte Kennzeichen unter „Alarm & Kennzeichen“')}
        ${row('Bewegungsempfindlichkeit', range('motion.threshold', 5, 80, 1, 'v', 'cam'), 'kleiner = empfindlicher')}
        ${row('Mindestgröße Bewegung', range('motion.min_area', 0.0005, 0.02, 0.0005, 'pct1', 'cam'), 'Anteil des Bildes')}
      </section>
      <section><h3>Zonen, Linien & Masken</h3>
        <p class="muted" style="margin:0 0 10px">Eintrag links auswählen, dann ins Bild klicken, um Punkte zu setzen. Punkte lassen sich ziehen, Doppelklick entfernt einen Punkt.
          <b>Zonen</b> markieren Bereiche (optional mit „Verweilen melden“), <b>Linien</b> melden das Überqueren (mit Richtung), <b>Masken</b> blenden Bereiche für die Erkennung aus (Bäume, Straße, Zeitstempel), <b>Privatsphäre</b> schwärzt Bereiche in Bild und Aufnahme.</p>
        <div class="zone-editor" id="ze"></div>
        ${row('Nur Ereignisse in Zonen', toggle('require_zone', 'cam'), 'Objekte außerhalb aller Zonen (und ohne Linienüberquerung) lösen nichts aus')}
        ${row('Ignorierte Stellen', '<div id="c-ign" style="width:100%"></div>', 'per „Fehlalarm“ im Ereignis markiert – dort wird das Objekt nicht mehr erkannt')}
      </section>
      <section><h3>Sabotage & Geräusche</h3>
        ${row('Sabotage-Erkennung', toggle('tamper', 'cam'), 'meldet, wenn die Kamera verdeckt, unscharf, verdreht oder ausgefallen ist')}
        ${row('Geräusche erkennen', '<div id="c-snd" style="width:100%"></div>', S.meta.models.audio ? 'braucht eine Kamera mit Mikrofon und Ton im Stream' : missingHint('Geräusch-Erkennung'))}
      </section>
      <section><h3>Türklingel</h3>
        ${row('Ist eine Türklingel', toggle('doorbell', 'cam'), 'Klingeln öffnet das Live-Bild in der App und schickt eine Push-Meldung (auch wenn unscharf)')}
        <div id="c-ring"></div>
      </section>
      <section><h3>Schwenken & Zoomen (PTZ)</h3>
        ${row('PTZ über ONVIF', toggle('ptz.enabled', 'cam'), 'für schwenkbare Kameras – Steuerung in der Großansicht')}
        <div id="c-ptz">
          ${row('ONVIF-Port', num('ptz.port', 1, 65535, 1, 'cam'), 'oft 80, 8000, 8080 oder 2020 (TP-Link/Tapo) – siehe Kamera-Handbuch')}
          ${row('Adresse', text('ptz.host', 'leer = aus der Stream-Adresse', 'text', 'cam'))}
          ${row('Benutzer', text('ptz.username', 'leer = aus der Stream-Adresse', 'text', 'cam'))}
          ${row('Passwort', text('ptz.password', 'leer = aus der Stream-Adresse', 'password', 'cam'))}
          ${row('', '<button class="btn small" id="c-ptz-test">Verbindung testen</button> <span id="c-ptz-res"></span>')}
          ${row('Automatisch verfolgen', toggle('ptz.autotrack', 'cam'), 'hält ein sich bewegendes, erkanntes Objekt fließend in der Bildmitte. Tempo der Kamera und Bildverzögerung lernt CamSpire beim Verfolgen selbst.')}
          ${row('Auch reine Bewegung verfolgen', toggle('ptz.track_motion', 'cam'), 'folgt auch Bewegung, die die KI nicht als Objekt erkennt – hilft nachts, kann aber auch Ästen oder Schatten folgen. Ohne diese Option bleibt ein einmal erkanntes Objekt trotzdem über seine Bewegung im Blick, wenn die KI es kurz verliert.')}
          ${row('Verfolgen', '<div id="c-ptz-objs"></div>')}
          ${row('Ausgangsposition', '<select id="c-ptz-home"><option value="">keine (bleibt stehen)</option></select>', 'Preset, zu dem die Kamera danach zurückfährt – erst „Verbindung testen“')}
          ${row('Zurück nach', range('ptz.return_after', 5, 300, 5, 's', 'cam'))}
          ${row('Tempo', range('ptz.speed', 0.1, 1, 0.1, 'pct', 'cam'))}
          ${row('Richtung', '<button class="btn small" id="c-ptz-cal">Richtung prüfen</button> <span id="c-ptz-calres" class="muted"></span>', 'Kamera schwenkt kurz nach rechts und oben – CamSpire misst am Bild, ob „rechts“ wirklich rechts ist (erst speichern)')}
          ${row('Schwenken umkehren', toggle('ptz.invert_pan', 'cam'), 'wenn die Kamera bei „rechts“ nach links fährt')}
          ${row('Neigen umkehren', toggle('ptz.invert_tilt', 'cam'), 'wenn die Kamera bei „hoch“ nach unten fährt (z. B. kopfüber montiert)')}
          ${row('Bildverzögerung', range('ptz.settle', 0.5, 4, 0.25, 's', 'cam'), 'Startwert, wie spät das Bild nach einem Schwenk-Befehl reagiert. CamSpire misst die echte Verzögerung beim Verfolgen selbst – nur ändern, wenn die Kamera anfangs stark pendelt.')}
        </div>
      </section>
      <section><h3>Aufnahme</h3>
        ${row('Aufnahmemodus', seg('record_mode', [['default', `Global (${{ events: 'Ereignisse', continuous: 'Dauer', off: 'aus' }[S.cfg.record.mode]})`], ['events', 'Nur Ereignisse'], ['continuous', 'Daueraufnahme'], ['off', 'Aus']], 'cam'))}
        ${row('Ereignisse behalten', `${num('events_days', 1, 3650, 1, 'cam')} <span class="muted">Tage – leer = global (${S.cfg.record.retention.events_days})</span>`)}
        ${row('Daueraufnahme behalten', `${num('continuous_days', 1, 3650, 1, 'cam')} <span class="muted">Tage – leer = global (${S.cfg.record.retention.continuous_days})</span>`)}
      </section>
      <section><h3>Live-Bild</h3>
        ${row('Schnellstart & H.264-Umwandlung', seg('live_transcode', [['auto', 'Automatisch'], ['on', 'Immer umwandeln'], ['off', 'Aus (Originalstream)']], 'cam'), 'Automatisch: Live-Raster über vorgewärmten H.264-Stream (Bild in unter 1 s), H.265 wird für Browser umgewandelt – auf der Grafikkarte')}
      </section>
      <div class="m-foot"><span class="spacer"></span><button class="btn" data-close>Abbrechen</button><button class="btn primary" id="c-save">Speichern</button></div>
    </div>`, true);

  const og = { use: st.useGlobalObjects };
  // Zugangsdaten aus vorhandener Adresse in die Vorlage übernehmen
  const m = /^\w+:\/\/(?:([^:@/]+)(?::([^@/]*))?@)?([^:/?#]+)/.exec(cam.main || '');
  if (m) { st.tpl.u = decodeURIComponent(m[1] || 'admin'); st.tpl.p = decodeURIComponent(m[2] || ''); st.tpl.ip = m[3]; }
  const sync = () => {
    H.$('#c-wh', card).hidden = st.res.auto;
    if (!isNew) return;
    const idEl = H.$('#c-id', card);
    if (!idEl.dataset.touched) { idEl.value = slug(cam.name); st.id = idEl.value; }
  };
  const ptzVis = () => { H.$('#c-ptz', card).hidden = !cam.ptz.enabled; };
  const ringInfo = () => {
    const box = H.$('#c-ring', card), cid = st.id || id || slug(cam.name) || 'kamera';
    box.innerHTML = cam.doorbell ? `<div class="hint-box">
      <b>So löst die Klingel aus</b> – eine der Möglichkeiten genügt:
      <ul><li><b>Home Assistant</b> (Klingel als Entität vorhanden, z. B. Reolink/Ring/Doorbird): Automation „wenn Klingel gedrückt“ → Aktion <code>mqtt.publish</code> mit Topic <code>${H.esc(S.cfg.mqtt.topic_prefix || 'camspire')}/${H.esc(cid)}/ring</code> – oder mit der CamSpire-Integration der Dienst <code>camspire.ring</code>.</li>
      <li><b>HTTP</b> (Klingel/Node-RED/Shelly): <code>${H.esc(location.origin)}/api/cameras/${H.esc(cid)}/ring?token=csp_…</code> (GET oder POST, Token unter Mein Konto → API-Tokens)</li>
      <li><b>MQTT</b> direkt: beliebige Nachricht auf <code>${H.esc(S.cfg.mqtt.topic_prefix || 'camspire')}/${H.esc(cid)}/ring</code></li></ul></div>` : '';
  };
  cam.sounds ||= []; if (cam.tamper === undefined) cam.tamper = true; cam.privacy ||= [];
  const sndBox = () => {
    const box = H.$('#c-snd', card), names = S.meta.sound_names || {};
    box.innerHTML = `<div class="chips">${Object.entries(names).map(([k, l]) => `<span class="chip ${cam.sounds.includes(k) ? 'on' : ''}" data-l="${k}">${H.esc(l)}</span>`).join('')}</div>`;
    bindChips(box, cam.sounds, () => {});
  };
  sndBox();
  const ptzObjs = () => {
    const box = H.$('#c-ptz-objs', card);
    box.innerHTML = `<div class="chips">${['person', 'car', 'dog', 'cat'].map((l) => `<span class="chip ${cam.ptz.track_objects.includes(l) ? 'on' : ''}" data-l="${l}">${LABEL_DE[l]}</span>`).join('')}</div>`;
    bindChips(box, cam.ptz.track_objects, () => {});
  };
  const fillHome = (presets) => {
    const sel = H.$('#c-ptz-home', card);
    const list = presets || (cam.ptz.home_preset ? [{ token: cam.ptz.home_preset, name: cam.ptz.home_preset }] : []);
    sel.innerHTML = '<option value="">keine (bleibt stehen)</option>' + list.map((p) => `<option value="${H.esc(p.token)}">${H.esc(p.name)}</option>`).join('');
    sel.value = cam.ptz.home_preset || '';
  };
  H.$('#c-ptz-home', card).onchange = (e) => { cam.ptz.home_preset = e.target.value; };
  H.$('#c-ptz-cal', card).onclick = async (e) => {
    const out = H.$('#c-ptz-calres', card);
    if (!id) { out.textContent = 'Kamera zuerst speichern'; return; }
    e.target.disabled = true; out.textContent = 'Kamera bewegt sich kurz … (ca. 10 s)';
    try {
      const r = await H.api(`/api/cameras/${id}/ptz/calibrate`, { method: 'POST' });
      const txt = [];
      for (const [ax, name, key] of [['pan', 'Schwenken', 'invert_pan'], ['tilt', 'Neigen', 'invert_tilt']]) {
        const v = r[ax];
        if (v.invert === null) { txt.push(`${name}: keine Bewegung erkannt`); continue; }
        cam.ptz[key] = v.invert;
        H.$(`[data-bind="ptz.${key}"]`, card)?.classList.toggle('on', v.invert);
        txt.push(`${name}: ${v.invert ? '<b style="color:var(--warn,#fbbf24)">umgekehrt</b>' : 'richtig'}`);
      }
      out.innerHTML = txt.join(' · ') + ' – mit „Speichern“ übernehmen';
    } catch (x) { out.innerHTML = `<span class="bad">${H.esc(x.message)}</span>`; }
    e.target.disabled = false;
  };
  H.$('#c-ptz-test', card).onclick = async () => {
    const out = H.$('#c-ptz-res', card); out.innerHTML = '<span class="muted">verbinde …</span>';
    try {
      const r = await H.api('/api/ptz/test', { method: 'POST', json: { ...cam, _id: id || '' } });
      out.innerHTML = `<span class="${r.ok ? 'good' : 'bad'}">${r.ok ? '✓' : '✕'} ${H.esc(r.message)}</span>`;
      if (r.ok) fillHome(r.presets);
    } catch (e) { out.innerHTML = `<span class="bad">✕ ${H.esc(e.message)}</span>`; }
  };
  ptzVis(); ringInfo(); ptzObjs(); fillHome();
  if (cam.face_level == null) cam.face_level = 3;
  const flHint = () => { const h = H.$('.fl-hint', card); if (h) h.textContent = `Stufe ${cam.face_level}: ${FACE_LEVEL_HINT[cam.face_level] || ''}`; };
  flHint();
  bind(card, { cam, tpl: st.tpl, res: st.res, og }, (p) => {
    if (p === 'face_level') { cam.face_level = Number(cam.face_level); flHint(); }
    if (p === 'ptz.enabled') ptzVis();
    if (p === 'doorbell' || p === 'name') ringInfo();
    if (p === 'auto') { if (st.res.auto) { cam.detect.width = null; cam.detect.height = null; } else { cam.detect.width ||= 1280; cam.detect.height ||= 720; bind(H.$('#c-wh', card), { cam }, () => {}); } }
    if (p === 'use') { cam.objects = og.use ? null : clone(S.cfg.objects.track); renderObjs(); }
    sync();
  });
  const idEl = H.$('#c-id', card);
  idEl.oninput = () => { idEl.dataset.touched = 1; const p = idEl.selectionStart; idEl.value = idEl.value.toLowerCase().replace(/[^a-z0-9_]/g, '_'); idEl.setSelectionRange(p, p); st.id = idEl.value; };
  idEl.onblur = () => { idEl.value = slug(idEl.value) || (isNew ? slug(cam.name) : id); st.id = idEl.value; };
  const subEl = H.$('#c-sub', card);
  subEl.value = cam.sub || ''; subEl.oninput = () => { cam.sub = subEl.value.trim() || null; };
  const hw = H.$('#c-hw', card); hw.classList.toggle('on', cam.hwaccel === 'cuda');
  hw.onclick = () => { cam.hwaccel = cam.hwaccel === 'cuda' ? 'none' : 'cuda'; hw.classList.toggle('on', cam.hwaccel === 'cuda'); };
  const renderObjs = () => {
    const box = H.$('#c-objs', card);
    if (!cam.objects) { box.innerHTML = `<div class="muted" style="margin-top:6px">${S.cfg.objects.track.map((l) => LABEL_DE[l] || l).join(', ')}</div>`; return; }
    box.innerHTML = labelChips(cam.objects, null, S.meta.labels); bindChips(box, cam.objects, () => {});
  };
  renderObjs(); sync();

  H.$('#c-tpl', card).onclick = () => {
    const t = TEMPLATES[st.tpl.brand]; if (!st.tpl.ip) return H.toast('Bitte IP-Adresse eintragen');
    const fill = (s) => s.replace('{u}', encodeURIComponent(st.tpl.u || '')).replace('{p}', encodeURIComponent(st.tpl.p || '')).replace('{ip}', st.tpl.ip.trim()).replace('//:@', '//');
    cam.main = fill(t.main); cam.sub = t.sub ? fill(t.sub) : null;
    H.$('[data-bind="main"]', card).value = cam.main; subEl.value = cam.sub || '';
    if (!cam.sub) cam.detect.stream = 'main';
    bind(H.$('[data-bind="detect.stream"]', card).parentElement, { cam }, () => {});
    H.toast('Adressen erzeugt – jetzt „Testen“');
  };

  H.$$('[data-test]', card).forEach((b) => (b.onclick = async () => {
    const which = b.dataset.test; const url = which === 'main' ? cam.main : cam.sub;
    const out = H.$(`#t-${which}`, card);
    if (!url) { out.innerHTML = '<span class="muted">Keine Adresse eingetragen</span>'; return; }
    b.disabled = true; out.innerHTML = '<span class="muted">Verbinde …</span>';
    try {
      const r = await H.api('/api/settings/test-stream', { method: 'POST', json: { url } });
      if (!r.ok) { out.innerHTML = `<span class="bad">✕ ${H.esc(r.error)}</span>`; return; }
      out.innerHTML = `<span class="good">✓ ${String(r.codec).toUpperCase()} · ${r.width}×${r.height}${r.fps ? ` · ${r.fps} fps` : ''}${r.audio ? ` · Ton (${r.audio})` : ''}</span>${r.image ? `<img src="${r.image}">` : ''}`;
      if (r.image && (which === 'sub' || !st.testImg)) { st.testImg = r.image; ze.setImage(r.image); }
      if (which === 'sub' && r.height && r.height < 700 && cam.faces && cam.detect.stream === 'sub')
        out.innerHTML += `<div class="muted" style="margin-top:6px">Hinweis: Für Gesichtserkennung ist ${r.height}p knapp – ggf. Hauptstream für die Erkennung wählen.</div>`;
    } catch (e) { out.innerHTML = `<span class="bad">✕ ${H.esc(e.message)}</span>`; } finally { b.disabled = false; }
  }));

  const ze = zoneEditor(H.$('#ze', card), cam, isNew ? null : `/api/cameras/${id}/frame.jpg?w=1280&t=${Date.now()}`);
  const renderIgn = () => {
    const box = H.$('#c-ign', card); cam.ignore = cam.ignore || [];
    box.innerHTML = cam.ignore.length ? `<div class="list">${cam.ignore.map((ig, i) => `<div class="li"><div><b>${H.esc(LABEL_DE[ig.label] || ig.label)}</b>
      <small>Bereich ${Math.round(ig.box[0] * 100)}–${Math.round(ig.box[2] * 100)} % × ${Math.round(ig.box[1] * 100)}–${Math.round(ig.box[3] * 100)} %${ig.created ? ` · seit ${new Date(ig.created * 1000).toLocaleDateString('de-DE')}` : ''}</small></div>
      <button class="btn icon small danger" data-ig="${i}">${H.ICON.trash}</button></div>`).join('')}</div>` : '<span class="muted">keine</span>';
    H.$$('[data-ig]', box).forEach((b) => (b.onclick = () => { cam.ignore.splice(+b.dataset.ig, 1); renderIgn(); }));
  };
  renderIgn();

  const del = H.$('#c-del', card);
  if (del) del.onclick = async () => {
    if (!confirm(`Kamera „${cam.name}“ löschen? Aufnahmen bleiben erhalten, bis sie ablaufen.`)) return;
    delete S.cfg.cameras[id];
    if (await save('Kamera gelöscht')) { H.closeModal(); renderTab(); }
  };
  H.$('#c-save', card).onclick = async () => {
    if (!cam.name?.trim()) return H.toast('Bitte einen Namen eingeben');
    if (!cam.main?.trim()) return H.toast('Bitte die Adresse des Hauptstreams eintragen');
    let cid = isNew ? (st.id || slug(cam.name)) : id;
    const newId = slug(H.$('#c-id', card).value);
    if (!/^[a-z0-9_]+$/.test(newId || cid)) return H.toast('Ungültige ID');
    if (isNew && S.cfg.cameras[cid]) return H.toast('Diese ID gibt es schon');
    if (!isNew && newId && newId !== id) {
      if (S.cfg.cameras[newId]) return H.toast('Diese ID gibt es schon');
      if (!confirm(`ID von „${id}“ in „${newId}“ ändern? Aufnahmen, Ereignisse und Rechte werden übernommen. In Home Assistant heißen die Entitäten danach camspire_${newId}_…`)) return;
      try {
        await H.api(`/api/settings/cameras/${id}/rename`, { method: 'POST', json: { new_id: newId } });
        const keepDirty = clone(S.cfg); delete keepDirty.cameras[id];
        await load();
        Object.assign(S.cfg, { ...keepDirty, cameras: S.cfg.cameras });
        cid = newId;
      } catch (e) { return H.toast(`<span class="bad">${H.esc(e.message)}</span>`); }
    }
    if (!cam.sub && cam.detect.stream === 'sub') cam.detect.stream = 'main';
    cam.record = true;
    if (!cam.events_days) cam.events_days = null;
    if (!cam.continuous_days) cam.continuous_days = null;
    const backup = clone(S.cfg.cameras);
    S.cfg.cameras[cid] = cam;
    if (await save(isNew ? 'Kamera hinzugefügt' : 'Kamera gespeichert')) { H.closeModal(); renderTab(); }
    else S.cfg.cameras = backup;
  };
  card.onclose = () => ze.destroy();
}

// ---------------------------------------------------------------- Zonen-Editor
const LINE_COLOR = '#50dcff';
const DIR_LABEL = { both: 'Beide Richtungen', forward: 'Nur in Pfeilrichtung', backward: 'Nur gegen Pfeilrichtung' };
function zoneEditor(root, cam, imgUrl) {
  root.innerHTML = `
    <div class="ze-side">
      <div class="ze-list"></div>
      <div class="ze-add"><button class="btn small" data-add="zone">${H.ICON.plus} Zone</button><button class="btn small" data-add="line">${H.ICON.plus} Linie</button><button class="btn small" data-add="mask">${H.ICON.plus} Maske</button><button class="btn small" data-add="privacy" title="wird in Live-Bild und Aufnahme geschwärzt">${H.ICON.plus} Privatsphäre</button></div>
    </div>
    <div class="ze-stage"><img alt=""><canvas></canvas><div class="ze-empty">Bild erscheint nach „Testen“ des Streams</div></div>`;
  const img = H.$('img', root), cv = H.$('canvas', root), ctx = cv.getContext('2d'), list = H.$('.ze-list', root);
  const empty = H.$('.ze-empty', root);
  // Arbeitsliste: Zonen (Name, Punkte, Objekte, Verweildauer), Linien (2 Punkte, Richtung) und Masken
  const items = [
    ...Object.entries(cam.zones || {}).map(([name, z]) => ({ kind: 'zone', name, points: z.points.map((p) => [...p]), objects: [...(z.objects || [])], loiter: z.loiter_seconds || 0, packages: !!z.packages })),
    ...Object.entries(cam.lines || {}).map(([name, l]) => ({ kind: 'line', name, points: l.points.map((p) => [...p]), objects: [...(l.objects || [])], direction: l.direction || 'both' })),
    ...(cam.masks || []).map((m) => ({ kind: 'mask', points: m.map((p) => [...p]) })),
    ...(cam.privacy || []).map((m) => ({ kind: 'privacy', points: m.map((p) => [...p]) })),
  ];
  let sel = items.length ? 0 : -1, drag = null;
  const commit = () => {
    cam.zones = {}; cam.masks = []; cam.lines = {}; cam.privacy = [];
    items.forEach((it) => {
      const pts = it.points.map(([x, y]) => [Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000]);
      if (it.kind === 'line') { if (pts.length === 2) cam.lines[slug(it.name) || `linie_${Object.keys(cam.lines).length + 1}`] = { points: pts, direction: it.direction, objects: it.objects }; return; }
      if (pts.length < 3) return;
      if (it.kind === 'zone') cam.zones[slug(it.name) || `zone_${Object.keys(cam.zones).length + 1}`] = { points: pts, objects: it.objects, loiter_seconds: Number(it.loiter) || 0, packages: !!it.packages };
      else if (it.kind === 'privacy') cam.privacy.push(pts);
      else cam.masks.push(pts);
    });
  };
  const color = (i) => items[i].kind === 'privacy' ? '#f87171' : items[i].kind === 'mask' ? '#9aa3b8' : items[i].kind === 'line' ? LINE_COLOR : ZONE_COLORS[items.slice(0, i).filter((x) => x.kind === 'zone').length % ZONE_COLORS.length];
  const arrow = (x1, y1, x2, y2, c) => {
    const a = Math.atan2(y2 - y1, x2 - x1);
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.strokeStyle = c; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x2, y2); ctx.lineTo(x2 - 9 * Math.cos(a - 0.5), y2 - 9 * Math.sin(a - 0.5)); ctx.lineTo(x2 - 9 * Math.cos(a + 0.5), y2 - 9 * Math.sin(a + 0.5)); ctx.closePath(); ctx.fillStyle = c; ctx.fill();
  };
  const draw = () => {
    const w = img.clientWidth, h = img.clientHeight;
    if (!w) return;
    cv.width = w * devicePixelRatio; cv.height = h * devicePixelRatio; cv.style.width = w + 'px'; cv.style.height = h + 'px';
    ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0); ctx.clearRect(0, 0, w, h);
    items.forEach((it, i) => {
      if (!it.points.length) return;
      const c = color(i);
      if (it.kind === 'line') {
        const [[ax, ay], [bx, by] = it.points[0]] = it.points;
        ctx.beginPath(); ctx.moveTo(ax * w, ay * h); ctx.lineTo(bx * w, by * h); ctx.lineWidth = i === sel ? 3.5 : 2.5; ctx.strokeStyle = c; ctx.stroke();
        if (it.points.length === 2) {
          // Pfeil = A→B im Uhrzeigersinn gedreht (wie im Server)
          const mx = (ax + bx) / 2 * w, my = (ay + by) / 2 * h, dx = (bx - ax) * w, dy = (by - ay) * h, n = Math.hypot(dx, dy) || 1;
          const nx = -dy / n * 26, ny = dx / n * 26;
          if (it.direction !== 'backward') arrow(mx, my, mx + nx, my + ny, c);
          if (it.direction !== 'forward') arrow(mx, my, mx - nx, my - ny, c);
          ctx.font = '600 12px Inter, sans-serif'; ctx.fillStyle = c; ctx.fillText('A', ax * w - 14, ay * h - 6); ctx.fillText('B', bx * w + 6, by * h - 6);
        }
        ctx.font = '600 13px Inter, sans-serif'; ctx.fillStyle = c; ctx.fillText(it.name, ax * w + 8, ay * h + 18);
      } else {
        ctx.beginPath(); it.points.forEach(([x, y], k) => (k ? ctx.lineTo(x * w, y * h) : ctx.moveTo(x * w, y * h)));
        ctx.closePath();
        ctx.fillStyle = it.kind === 'privacy' ? 'rgba(0,0,0,.92)' : it.kind === 'mask' ? 'rgba(10,14,26,.6)' : c + '33'; ctx.fill();
        ctx.lineWidth = i === sel ? 2.5 : 1.5; ctx.strokeStyle = c; ctx.setLineDash(it.kind === 'mask' || it.kind === 'privacy' ? [6, 4] : []); ctx.stroke(); ctx.setLineDash([]);
        if (it.kind === 'zone' && it.points.length) { ctx.font = '600 13px Inter, sans-serif'; ctx.fillStyle = c; ctx.fillText(it.name, it.points[0][0] * w + 8, it.points[0][1] * h + 18); }
      }
      if (i === sel) it.points.forEach(([x, y]) => { ctx.beginPath(); ctx.arc(x * w, y * h, 6, 0, 7); ctx.fillStyle = '#fff'; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = c; ctx.stroke(); });
    });
  };
  const objChips = (it) => `<div class="ze-objs"><span class="muted">Objekte (leer = alle):</span><div class="chips">${['person', 'car', 'truck', 'motorcycle', 'bicycle', 'dog', 'cat', 'bird'].map((l) => `<span class="chip ${it.objects.includes(l) ? 'on' : ''}" data-l="${l}">${LABEL_DE[l]}</span>`).join('')}</div></div>`;
  const renderList = () => {
    list.innerHTML = items.length ? items.map((it, i) => `
      <div class="ze-item ${i === sel ? 'on' : ''}" data-i="${i}">
        <div class="ze-top"><i style="background:${color(i)}"></i>
          ${it.kind === 'mask' ? '<span>Maske</span>' : it.kind === 'privacy' ? '<span>Privatsphäre</span>' : `<input type="text" value="${H.esc(it.name)}" data-name>`}
          <span class="muted">${it.kind === 'line' ? `${it.points.length}/2` : it.points.length} Pkt.</span>
          <button class="btn icon small" data-clear title="Punkte löschen">↺</button><button class="btn icon small danger" data-del title="Entfernen">${H.ICON.trash}</button></div>
        ${it.kind === 'zone' && i === sel ? `${objChips(it)}
          <label class="ze-opt"><span class="muted">Verweilen melden nach</span><input type="number" min="0" max="3600" step="5" value="${it.loiter || ''}" placeholder="aus" data-loiter><span class="muted">s</span></label>
          <label class="ze-opt"><button type="button" class="switch small ${it.packages ? 'on' : ''}" data-pkg></button><span class="muted">Paket-Zone – abgelegte und weggenommene Pakete melden</span></label>` : ''}
        ${it.kind === 'privacy' && i === sel ? '<div class="muted ze-hint">Dieser Bereich wird im Live-Bild, in Aufnahmen, Snapshots und für Home Assistant schwarz – z. B. Nachbargrundstück, Gehweg, Fenster gegenüber. Kostet etwas Grafikkarten-Leistung (Neukodierung).</div>' : ''}
        ${it.kind === 'line' && i === sel ? `<div class="muted ze-hint">Zwei Punkte setzen (A, dann B). Gemeldet wird, wenn ein Objekt die Linie überquert.</div>
          <label class="ze-opt"><select data-dir>${Object.entries(DIR_LABEL).map(([v, l]) => `<option value="${v}" ${it.direction === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
          ${objChips(it)}` : ''}
      </div>`).join('') : '<div class="muted">Noch keine Zonen – die ganze Kamera wird überwacht.</div>';
    H.$$('.ze-item', list).forEach((el) => {
      const i = +el.dataset.i, it = items[i];
      el.onclick = (e) => { if (e.target.closest('input,button,select,.chip')) return; sel = i; renderList(); draw(); };
      const n = H.$('[data-name]', el); if (n) { n.onfocus = () => { if (sel !== i) { sel = i; draw(); } }; n.oninput = () => { it.name = n.value; draw(); }; n.onblur = () => { it.name = slug(it.name) || it.kind; n.value = it.name; commit(); draw(); }; }
      H.$('[data-del]', el).onclick = () => { items.splice(i, 1); sel = Math.min(sel, items.length - 1); commit(); renderList(); draw(); };
      H.$('[data-clear]', el).onclick = () => { it.points = []; commit(); renderList(); draw(); };
      const lo = H.$('[data-loiter]', el); if (lo) lo.oninput = () => { it.loiter = Math.max(0, Number(lo.value) || 0); commit(); };
      const pk = H.$('[data-pkg]', el); if (pk) pk.onclick = () => { it.packages = !it.packages; pk.classList.toggle('on', it.packages); commit(); if (it.packages && !S.cfg.search?.enabled) H.toast('Hinweis: Die Paket-Erkennung nutzt die KI-Bildsuche – unter Erkennung → Freitextsuche einschalten'); };
      const dr = H.$('[data-dir]', el); if (dr) dr.onchange = () => { it.direction = dr.value; commit(); draw(); };
      if (it.kind !== 'mask' && it.kind !== 'privacy') bindChips(el, it.objects, commit);
    });
  };
  H.$$('[data-add]', root).forEach((b) => (b.onclick = () => {
    const kind = b.dataset.add;
    const n = items.filter((x) => x.kind === kind).length + 1;
    if (kind === 'zone') items.push({ kind, name: n === 1 ? 'zone' : `zone_${n}`, points: [], objects: [], loiter: 0 });
    else if (kind === 'line') items.push({ kind, name: n === 1 ? 'linie' : `linie_${n}`, points: [], objects: [], direction: 'both' });
    else items.push({ kind, points: [] });   // mask / privacy
    sel = items.length - 1; renderList(); draw();
  }));
  const pos = (e) => { const r = cv.getBoundingClientRect(); return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))]; };
  const near = (p) => {
    if (sel < 0) return -1; const r = cv.getBoundingClientRect();
    return items[sel].points.findIndex(([x, y]) => Math.hypot((x - p[0]) * r.width, (y - p[1]) * r.height) < 11);
  };
  cv.onpointerdown = (e) => {
    if (sel < 0) { H.toast('Zuerst links „+ Zone“, „+ Linie“, „+ Maske“ oder „+ Privatsphäre“ wählen'); return; }
    const p = pos(e); const k = near(p);
    if (k >= 0) { drag = k; cv.setPointerCapture(e.pointerId); return; }
    const it = items[sel], pts = it.points;
    if (it.kind === 'line') {
      if (pts.length >= 2) { H.toast('Linie hat schon zwei Punkte – Punkte ziehen oder ↺ zum Neusetzen'); return; }
      pts.push(p); drag = pts.length - 1; cv.setPointerCapture(e.pointerId); commit(); renderList(); draw(); return;
    }
    // Punkt in die nächstgelegene Kante einfügen (ab 3 Punkten), sonst anhängen
    let at = pts.length;
    if (pts.length >= 3) {
      let best = Infinity;
      pts.forEach((a, i) => { const b = pts[(i + 1) % pts.length]; const d = segDist(p, a, b); if (d < best) { best = d; at = i + 1; } });
      if (best > 0.03) at = pts.length;
    }
    pts.splice(at, 0, p); drag = at; cv.setPointerCapture(e.pointerId); commit(); renderList(); draw();
  };
  cv.onpointermove = (e) => { if (drag === null) { cv.style.cursor = near(pos(e)) >= 0 ? 'grab' : 'crosshair'; return; } items[sel].points[drag] = pos(e); draw(); };
  cv.onpointerup = () => { if (drag !== null) { drag = null; commit(); renderList(); } };
  cv.ondblclick = (e) => { const k = near(pos(e)); if (k >= 0) { items[sel].points.splice(k, 1); commit(); renderList(); draw(); } };
  const setImage = (src) => { if (!src) return; img.onload = () => { empty.hidden = true; draw(); }; img.src = src; };
  const ro = new ResizeObserver(draw); ro.observe(img);
  setImage(imgUrl);
  img.onerror = () => { empty.hidden = false; };
  renderList();
  return { setImage, destroy: () => ro.disconnect() };
}
function segDist(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1]; const l = dx * dx + dy * dy || 1e-9;
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

// ---------------------------------------------------------------- ONVIF-Suche
const ONVIF_NET_KEY = 'cs-onvif-net';
function openOnvifScan() {
  let saved = ''; try { saved = localStorage.getItem(ONVIF_NET_KEY) || ''; } catch {}
  const card = H.openModal(`
    <div class="m-head"><h2>Kameras im Netzwerk suchen</h2><span class="spacer"></span><button class="btn icon" data-close>${H.ICON.close}</button></div>
    <div class="m-body">
      <p class="muted" style="margin:0">Sucht gründlich: ONVIF-Rundruf, Anfrage an jede Adresse im Netz und alle üblichen ONVIF-Ports
        (80, 8000, 8080, 8899, 2020, 5000, 88, 888 u. a.) – klappt auch, wenn CamSpire in Docker ohne Host-Netzwerk läuft (z. B. unter Windows).
        Dauert je nach Netz 5–20 Sekunden.</p>
      <label class="o-net">Netzwerk<input type="text" id="o-net" value="${H.esc(saved)}" placeholder="automatisch – z. B. 192.168.1.0/24" autocapitalize="none" spellcheck="false"></label>
      <div class="muted" id="o-hint" style="font-size:.85em;margin:-4px 0 0">Leer = automatisch erkannt. Mehrere mit Komma, einzelne Adressen oder Bereiche wie 192.168.1.20-60.</div>
      <div><button class="btn primary" id="o-scan">Suche starten</button></div>
      <div id="o-res"></div>
    </div>`);
  const res = H.$('#o-res', card), netEl = H.$('#o-net', card);
  const ipKey = (ip) => ip.split('.').map((x) => x.padStart(3, '0')).join('.');
  H.$('#o-scan', card).onclick = async () => {
    const btn = H.$('#o-scan', card); btn.disabled = true;
    const net = netEl.value.trim();
    try { if (net) localStorage.setItem(ONVIF_NET_KEY, net); else localStorage.removeItem(ONVIF_NET_KEY); } catch {}
    const t0 = Date.now();
    res.innerHTML = '<span class="muted" id="o-prog">Suche läuft …</span>';
    const tick = setInterval(() => { const p = H.$('#o-prog', card); if (p) p.textContent = `Suche läuft … ${Math.round((Date.now() - t0) / 1000)} s`; }, 500);
    try {
      const r = await H.api(`/api/settings/onvif/scan${net ? `?net=${encodeURIComponent(net)}` : ''}`);
      if (r.need_network) {
        res.innerHTML = `<div class="empty">Das Heimnetz konnte nicht automatisch erkannt werden (CamSpire läuft in Docker ohne Host-Netzwerk).<br>
          Bitte oben das Netz eintragen, z. B. <code>192.168.1.0/24</code> – die ersten drei Zahlen der IP-Adresse deines PCs oder einer Kamera, dann <code>.0/24</code>.</div>`;
        netEl.focus(); return;
      }
      if (!net && r.networks?.length) netEl.placeholder = `automatisch: ${r.networks.join(', ')}`;
      const devs = r.devices || [], rtsp = r.rtsp || [];
      const head = `<p class="muted" style="margin:8px 0">${r.hosts} Adressen in ${H.esc(r.networks.join(', '))} geprüft (${r.seconds} s): 
        <b>${devs.length}</b> ONVIF-Kamera${devs.length === 1 ? '' : 's'}${rtsp.length ? `, ${rtsp.length} weitere${rtsp.length === 1 ? 's' : ''} Gerät${rtsp.length === 1 ? '' : 'e'} mit RTSP` : ''}.</p>`;
      if (!devs.length && !rtsp.length) {
        res.innerHTML = head + `<div class="empty">Keine Kameras gefunden.<br>Stimmt das Netz? Ist ONVIF in den Kameras eingeschaltet (oft unter Netzwerk → Erweitert → ONVIF bzw. „Plattformzugang“)?
          Sonst Kamera über „Kamera hinzufügen“ mit Hersteller-Vorlage anlegen.</div>`;
        return;
      }
      res.innerHTML = head + devs.map((d, i) => `<div class="card onvif" data-i="${i}">
        <div class="n">${H.esc(d.info)}${d.known ? ' <span class="chip">bereits eingerichtet</span>' : ''}</div>
        <div class="muted">${H.esc(d.ip)} · ONVIF-Port ${d.port} · gefunden per ${H.esc(d.via)}${d.ports?.length > 1 ? ` · offene Ports: ${d.ports.join(', ')}` : ''}</div>
        <div class="tpl-grid" style="margin-top:10px"><label>Benutzer<input type="text" value="admin" data-u></label><label>Passwort<input type="password" data-p></label></div>
        <button class="btn small" data-load>Streams abrufen</button><div class="o-prof"></div></div>`).join('')
        + (rtsp.length ? `<h4 style="margin:16px 0 6px">Weitere Geräte mit Videostream (RTSP), ohne ONVIF-Antwort</h4>
          <p class="muted" style="margin:0 0 8px">Meist Kameras mit abgeschaltetem ONVIF – in der Kamera einschalten oder mit Hersteller-Vorlage anlegen.</p>`
          + [...rtsp].sort((a, b) => ipKey(a.ip) < ipKey(b.ip) ? -1 : 1).map((d) => `<div class="card onvif rtsp" data-ip="${H.esc(d.ip)}">
            <div class="n">${H.esc(d.ip)}${d.known ? ' <span class="chip">bereits eingerichtet</span>' : ''}</div><div class="muted">RTSP-Port ${d.port}</div>
            <button class="btn small" data-tpl>Mit Hersteller-Vorlage anlegen</button></div>`).join('') : '');
      H.$$('.onvif.rtsp', res).forEach((el) => {
        H.$('[data-tpl]', el).onclick = () => openCameraEditor(null, { name: `Kamera ${el.dataset.ip.split('.').pop()}` }, { ip: el.dataset.ip });
      });
      H.$$('.onvif[data-i]', res).forEach((el) => {
        const d = devs[+el.dataset.i];
        H.$('[data-load]', el).onclick = async () => {
          const u = encodeURIComponent(H.$('[data-u]', el).value), p = encodeURIComponent(H.$('[data-p]', el).value);
          const src = d.url.replace('user:pass@', `${u}:${p}@`);
          const prof = H.$('.o-prof', el); prof.innerHTML = '<span class="muted">Frage Kamera ab …</span>';
          try {
            const pr = (await H.api(`/api/settings/onvif?src=${encodeURIComponent(src)}`)).sources.filter((s) => !s.url.includes('snapshot'));
            if (!pr.length) { prof.innerHTML = '<span class="bad">Keine Streams – Benutzer/Passwort richtig? Manche Kameras haben ein eigenes ONVIF-Konto.</span>'; return; }
            prof.innerHTML = `<div class="muted" style="margin:8px 0">${pr.length} Profile gefunden – meist ist das erste der Haupt-, das zweite der Substream.</div>
              <button class="btn primary small" data-take>Als Kamera übernehmen</button>`;
            H.$('[data-take]', prof).onclick = () => {
              openCameraEditor(null, { name: `Kamera ${d.ip.split('.').pop()}`, main: pr[0].url, sub: pr[1]?.url || null,
                detect: { stream: pr[1] ? 'sub' : 'main', width: null, height: null, fps: 5, enabled: true } });
            };
          } catch (e) { prof.innerHTML = `<span class="bad">✕ ${H.esc(e.message)}</span>`; }
        };
      });
    } catch (e) { res.innerHTML = `<span class="bad">✕ ${H.esc(e.message)}</span>`; }
    finally { clearInterval(tick); btn.disabled = false; }
  };
}

// ---------------------------------------------------------------- Erkennung
function tabDetect(el) {
  const c = S.cfg;
  const hasGpu = S.meta.providers.some((p) => p.includes('CUDA') || p.includes('Tensorrt'));
  el.innerHTML = `
    <div class="card form"><h3>Objekterkennung (YOLO)</h3>
      ${row('Recheneinheit', select('detector.device', [['auto', 'Automatisch (GPU wenn verfügbar)'], ['cuda', 'NVIDIA GPU (CUDA)'], ['cpu', 'Prozessor (CPU)']]), hasGpu ? 'GPU erkannt ✓' : 'Keine GPU sichtbar – läuft auf der CPU')}
      ${row('GPU-Nummer', num('detector.gpu_id', 0, 8), 'nur bei mehreren Grafikkarten')}
      ${row('Mindest-Sicherheit', range('detector.min_score', 0.2, 0.9, 0.01, 'pct'), 'globale Untergrenze für alle Objekte')}
      ${row('Bestätigung nach', range('objects.min_hits', 1, 8, 1, 'v'), 'so viele Treffer in Folge, bevor ein Ereignis entsteht')}
      ${row('Nur bewegte Objekte', toggle('objects.require_movement'), 'Ereignis erst, wenn sich das Objekt bewegt hat – verhindert Fehlalarme durch Türknäufe, Jacken, Statuen, Poster')}
      ${row('Stillstand nach', range('objects.stationary_seconds', 10, 300, 5, 's'), 'z. B. geparktes Auto – danach endet das Ereignis')}
    </div>
    <div class="card form"><h3>Freitextsuche</h3>
      ${row('Suche nach Bildinhalt', toggle('search.enabled'), S.meta.models.search ? 'z. B. „roter Transporter“, „Person mit Rucksack“ – jedes Ereignisbild wird dafür einmal von der KI beschrieben (GPU)' : missingHint('Bildsuche'))}
    </div>
    <div class="card form"><h3>Sabotage-Erkennung</h3>
      <p class="muted" style="margin-top:0">Meldet, wenn eine Kamera blind ist: verdeckt oder zugesprüht, unscharf (Linse beschlagen/verschmiert), verdreht, ausgefallen – oder wenn die Aufnahme stockt. Pro Kamera im Kamera-Editor abschaltbar.</p>
      ${row('Aktiv', toggle('tamper.enabled'))}
      ${row('Melden nach', range('tamper.seconds', 5, 120, 5, 's'), 'so lange muss der Zustand anhalten (verdreht: mind. 30 s)')}
      ${row('Kamera offline nach', range('tamper.offline_seconds', 30, 900, 30, 's'))}
      ${row('Aufnahme-Lücke nach', range('tamper.gap_seconds', 60, 900, 30, 's'))}
    </div>
    <div class="card form"><h3>Geräusch-Erkennung</h3>
      <p class="muted" style="margin-top:0">${S.meta.models.audio ? 'Hört über das Mikrofon der Kameras auf Glasbruch, Rauchmelder, Hundegebell, Schreie, Sirenen u. v. m. – KI auf der Grafikkarte. Welche Geräusche, stellst du pro Kamera im Kamera-Editor ein.' : `<span class="bad">${missingHint('Geräusch-Erkennung')}</span>`}</p>
      ${row('Empfindlichkeit', range('sounds.min_score', 0.15, 0.8, 0.05, 'pct'), 'kleiner = empfindlicher, aber mehr Fehlalarme')}
      ${row('Gleiches Geräusch erneut nach', range('sounds.cooldown', 10, 600, 10, 's'))}
      <div id="d-snd"></div>
    </div>
    <div class="card form"><h3>KI-Beschreibung (lokales Sprachmodell)</h3>
      <p class="muted" style="margin-top:0">Ein Bild-Sprachmodell auf deinem Server beschreibt jedes Ereignis in einem Satz, z. B. „Paketbote in gelber Jacke legt einen Karton vor die Tür“. Die Beschreibung erscheint am Ereignis, ist durchsuchbar, geht an Home Assistant und ersetzt still die Push-Meldung. Es geht nichts ins Internet.
        Am einfachsten mit <a href="https://ollama.com" target="_blank" style="color:var(--accent)">Ollama</a>. Das Modell muss komplett in den <b>freien</b> Grafikspeicher passen (CamSpire braucht selbst ca. 2 GB): bei 6–8 GB-Karten <code>qwen3-vl:4b-instruct</code>, <code>qwen3-vl:2b-instruct</code> oder <code>gemma3:4b</code>, ab 12 GB <code>qwen3-vl:8b-instruct</code>. Ob es wirklich auf der Grafikkarte läuft, zeigt „Grafikkarte prüfen“.</p>
      ${row('Aktiv', toggle('genai.enabled'))}
      ${row('Server-Art', seg('genai.provider', [['ollama', 'Ollama'], ['openai', 'OpenAI-kompatibel']]), 'OpenAI-kompatibel: LM Studio, vLLM, LocalAI …')}
      ${row('Adresse', text('genai.url', 'http://ollama:11434'), 'vom CamSpire-Container aus erreichbar, z. B. http://10.0.5.146:11434')}
      ${row('Modell', `<div class="url">${text('genai.model', 'qwen2.5vl:7b')}<button class="btn small" id="g-models">Modelle laden</button></div><div class="chips" id="g-mlist" style="margin-top:6px"></div>`)}
      <div id="g-key">${row('API-Schlüssel', text('genai.api_key', 'optional', 'password'))}</div>
      ${row('Für', '<div id="g-groups"></div>', 'bei welchen Ereignissen')}
      ${row('Push-Meldung ergänzen', toggle('genai.push_update'), 'ersetzt die Meldung still, sobald die Beschreibung fertig ist')}
      ${row('Kameranamen voranstellen', toggle('genai.prefix_camera'), 'z. B. „Kamera Hoftor: …“ – zuverlässig, auch wenn das Modell die Anweisung vergisst')}
      ${row('Erkannte Personen immer nennen', toggle('genai.prefix_names'), '„eine Frau“ / „ein Mann“ wird durch den erkannten Namen ersetzt – geht das nicht eindeutig, wird der Name vorangestellt')}
      ${row('Erkennung prüfen', toggle('genai.verify'), 'die KI schaut sich jede neue Erkennung im Bildausschnitt an: Fehlalarme (Schatten, Türknauf …) werden markiert, falsche Tier/Person-Zuordnungen korrigiert')}
      ${row('Push erst nach Prüfung', toggle('genai.verify_push'), 'Meldung kommt 1–3 s später, dafür ohne Fehlalarme; wartet höchstens 10 s')}
      ${row('Grafikkarte', '<button class="btn small" id="g-gpu">Grafikkarte prüfen</button> <button class="btn small" id="g-gpuload" title="Modell jetzt laden und dann prüfen">Laden &amp; prüfen</button><div id="g-gpures" style="margin-top:8px"></div>', 'zeigt, ob das Modell im Grafikspeicher liegt oder (langsam) auf dem Prozessor läuft')}
      ${row('Kontextlänge', `${num('genai.num_ctx', 1024, 32768)} <span class="muted">Token</span>`, '4096 reicht für einen Satz pro Bild. Größer kostet viel Grafikspeicher und kann das Modell auf den Prozessor drängen.')}
      ${row('Anweisung', `<textarea data-bind="genai.prompt" data-kind="str" data-obj="cfg" rows="5" style="width:100%"></textarea>
        <div class="muted" style="font-size:12px;margin-top:4px">Platzhalter: <code>{personen}</code> – Satz mit den per Gesichtserkennung erkannten Namen (sonst „Nenne keine Namen.“) ·
        <code>{namen}</code> – nur die Namen · <code>{kamera}</code> · <code>{kennzeichen}</code> · <code>{uhrzeit}</code></div>`)}
      ${row('', '<button class="btn small" id="g-test">Mit aktuellem Kamerabild testen</button> <input id="g-ex" placeholder="Beispielname, z. B. Max" style="max-width:190px" title="Zum Ausprobieren von {personen}: so tun, als wäre diese Person erkannt"> <div id="g-res" class="muted" style="margin-top:6px"></div>')}
    </div>
    <div class="card form"><h3>Tageszusammenfassung</h3>
      <p class="muted" style="margin-top:0">Jeden Abend ein kurzer Clip mit den Höhepunkten des Tages – zu finden unter Ereignisse → „Tag im Überblick“.</p>
      ${row('Automatisch erstellen', toggle('summary.enabled'))}
      ${row('Uhrzeit', `<input type="time" data-bind="summary.time" data-kind="str" data-obj="cfg">`)}
      ${row('Länge je Ereignis', range('summary.seconds', 2, 10, 0.5, 's'))}
      ${row('Höchstens', `${num('summary.max_events', 5, 300)} <span class="muted">Ereignisse (Wichtiges zuerst)</span>`)}
      ${row('Aufbewahren', `${num('summary.keep_days', 1, 365)} <span class="muted">Tage</span>`)}
      ${row('Push-Meldung', toggle('summary.push'), 'wenn die Zusammenfassung fertig ist')}
    </div>
    <div class="card form"><h3>Welche Objekte erkennen?</h3><div id="d-objs"></div></div>
    <div class="card form"><h3>Feinabstimmung pro Objekt</h3><p class="muted" style="margin-top:0">Höhere Sicherheit = weniger Fehlalarme. Mindestgröße in Pixeln (Breite × Höhe im Erkennungsbild) filtert z. B. weit entfernte Autos.</p><div id="d-filters"></div></div>`;
  bind(el, { cfg: c }, onChange);
  const renderObjs = () => {
    const box = H.$('#d-objs', el); box.innerHTML = labelChips(c.objects.track, null, S.meta.labels);
    bindChips(box, c.objects.track, () => { onChange(); renderFilters(); });
  };
  const renderFilters = () => {
    const box = H.$('#d-filters', el);
    box.innerHTML = `<table class="ftable"><tr><th>Objekt</th><th>Mindest-Sicherheit</th><th>Mindestgröße (px²)</th></tr>${c.objects.track.map((l) => {
      const f = c.objects.filters[l] || {};
      return `<tr data-l="${l}"><td class="ft-name">${H.esc(LABEL_DE[l] || l)}</td>
        <td data-label="Mindest-Sicherheit"><div class="range"><input type="range" min="0.2" max="0.95" step="0.01" value="${f.min_score ?? 0.5}" data-k="min_score"><output>${Math.round((f.min_score ?? 0.5) * 100)} %</output></div></td>
        <td data-label="Mindestgröße (px²)"><input type="number" min="0" step="100" value="${f.min_area ?? 0}" data-k="min_area" style="width:110px"></td></tr>`;
    }).join('')}</table>`;
    H.$$('tr[data-l] input', box).forEach((inp) => (inp.oninput = () => {
      const l = inp.closest('tr').dataset.l; const f = (c.objects.filters[l] ||= { min_score: 0.5, min_area: 0, max_area: 1e9 });
      f[inp.dataset.k] = Number(inp.value);
      const o = inp.parentElement.querySelector('output'); if (o) o.textContent = `${Math.round(inp.value * 100)} %`;
      onChange();
    }));
  };
  renderObjs(); renderFilters();
  // KI-Beschreibung
  const GG = [['person', 'Personen'], ['vehicle', 'Fahrzeuge'], ['animal', 'Tiere'], ['package', 'Pakete'], ['doorbell', 'Klingel'], ['sound', 'Geräusche']];
  const gbox = H.$('#g-groups', el);
  const drawG = () => {
    gbox.innerHTML = `<div class="chips">${GG.map(([k, l]) => `<span class="chip ${c.genai.groups.includes(k) ? 'on' : ''}" data-g="${k}">${l}</span>`).join('')}</div>`;
    H.$$('[data-g]', gbox).forEach((ch) => (ch.onclick = () => { const g = ch.dataset.g; const i = c.genai.groups.indexOf(g); i >= 0 ? c.genai.groups.splice(i, 1) : c.genai.groups.push(g); onChange(); drawG(); }));
  };
  drawG();
  const keyRow = () => { H.$('#g-key', el).hidden = c.genai.provider !== 'openai'; };
  keyRow(); H.$$('[data-bind="genai.provider"] button', el).forEach((b) => b.addEventListener('click', () => setTimeout(keyRow)));
  H.$('#g-models', el).onclick = async (e) => {
    e.target.disabled = true;
    try {
      const r = await H.api(`/api/genai/models?provider=${encodeURIComponent(c.genai.provider)}&url=${encodeURIComponent(c.genai.url)}`);
      const box = H.$('#g-mlist', el);
      box.innerHTML = r.models.length ? r.models.map((m) => `<span class="chip" data-m="${H.esc(m)}">${H.esc(m)}</span>`).join('') : '<span class="muted">Keine Modelle – auf dem Server z. B. <code>ollama pull qwen2.5vl:7b</code></span>';
      H.$$('[data-m]', box).forEach((ch) => (ch.onclick = () => { c.genai.model = ch.dataset.m; H.$('[data-bind="genai.model"]', el).value = ch.dataset.m; onChange(); }));
    } catch (x) { H.toast(`<span class="bad">${H.esc(x.message)}</span>`); }
    e.target.disabled = false;
  };
  // Liegt das Modell im Grafikspeicher?
  const showGpu = (st) => {
    const box = H.$('#g-gpures', el); if (!box) return;
    if (!st.supported) { box.innerHTML = `<span class="muted">${H.esc(st.message)}</span>`; return; }
    const card = (st.gpu || [])[0];
    const mem = card ? `<div class="muted" style="font-size:12px">${H.esc(card.name)}: ${Math.round(card.used_mb)} von ${Math.round(card.total_mb)} MB belegt · frei ${Math.round(card.total_mb - card.used_mb)} MB</div>` : '';
    const others = (st.others || []).length ? `<div class="muted" style="font-size:12px">Außerdem geladen: ${st.others.map((o) => `${H.esc(o.name)} (${o.vram_mb} MB GPU)`).join(', ')}</div>` : '';
    if (!st.loaded) { box.innerHTML = `<div class="g-gpu"><b>${H.esc(st.model)}</b> – nicht geladen</div><div class="muted" style="font-size:12px">${H.esc(st.message)}</div>${mem}${others}`; return; }
    const cls = st.verdict === 'gpu' ? 'ok' : st.verdict === 'cpu' ? 'bad' : 'mid';
    box.innerHTML = `<div class="g-gpu ${cls}"><b>${H.esc(st.model)}</b> · ${st.gpu_pct} % Grafikkarte${st.gpu_pct < 100 ? ` / ${100 - st.gpu_pct} % Prozessor` : ''}
        <div class="g-bar"><i style="width:${st.gpu_pct}%"></i></div>
        <small>${st.vram_mb} von ${st.size_mb} MB im Grafikspeicher${st.context ? ` · Kontext ${st.context}` : ''}</small></div>
      <div style="font-size:13px;margin-top:4px" class="${cls === 'ok' ? '' : 'bad'}">${H.esc(st.message)}</div>${mem}${others}`;
  };
  const checkGpu = async (load, btn) => {
    const box = H.$('#g-gpures', el); btn.disabled = true;
    box.innerHTML = `<span class="muted">${load ? 'lade das Modell … (kann 1–2 Minuten dauern)' : 'frage Ollama …'}</span>`;
    try { showGpu(await H.api(`/api/genai/gpu?url=${encodeURIComponent(c.genai.url)}&model=${encodeURIComponent(c.genai.model)}${load ? '&load=1' : ''}`)); }
    catch (x) { box.innerHTML = `<span class="bad">${H.esc(x.message)}</span>`; }
    btn.disabled = false;
  };
  H.$('#g-gpu', el).onclick = (e) => checkGpu(false, e.currentTarget);
  H.$('#g-gpuload', el).onclick = (e) => checkGpu(true, e.currentTarget);
  H.$('#g-test', el).onclick = async (e) => {
    const btn = e.currentTarget, res = H.$('#g-res', el); btn.disabled = true; res.textContent = 'frage das Modell … (beim ersten Mal wird es geladen – bis zu 1–2 Minuten)';
    const ex = H.$('#g-ex', el).value.trim();
    try {
      const r = await H.api('/api/genai/test', { method: 'POST', json: { ...c.genai, example_names: ex ? [ex] : [] } });
      res.innerHTML = `<b style="color:var(--text)">„${H.esc(r.text)}“</b> <span class="muted">(${(r.ms / 1000).toFixed(1)} s, ${H.esc(r.camera)})</span>
        <details style="margin-top:4px"><summary class="muted" style="cursor:pointer;font-size:12px">gesendete Anweisung</summary><div style="font-size:12px">${H.esc(r.prompt || '')}</div></details>`;
      if (r.gpu) showGpu(r.gpu);
    } catch (x) { res.innerHTML = `<span class="bad">${H.esc(x.message)}</span>`; }
    btn.disabled = false;
  };
  // Geräusch-Status
  H.api('/api/extras').then((x) => {
    const s = x.sounds || {}, box = H.$('#d-snd', el); if (!box) return;
    const cams = Object.entries(s.cameras || {});
    box.innerHTML = s.error ? `<div class="storage-status bad">${H.esc(s.error)}</div>` : cams.length
      ? `<div class="list">${cams.map(([id, v]) => `<div class="li"><div><b>${H.esc(c.cameras[id]?.name || id)}</b><small>${H.esc(v.state)}${v.top?.length ? ' · hört gerade: ' + v.top.map(([l, sc]) => `${H.esc(l)} ${Math.round(sc * 100)} %`).join(', ') : ''}</small></div></div>`).join('')}</div>` : '';
  }).catch(() => {});
}

// ---------------------------------------------------------------- Alarm & Kennzeichen
const DAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
function tabAlarm(el) {
  const c = S.cfg;
  c.alarm.schedule ||= [];
  c.plates.known ||= [];
  const plateCams = Object.values(c.cameras).filter((x) => x.plates).map((x) => x.name);
  el.innerHTML = `
    <div class="card form"><h3>Android-App: Benachrichtigungen</h3>
      <p class="muted" style="margin-top:0">Meldungen an die CamSpire-App laufen verschlüsselt über das CamSpire-Push-Relay – hier ist nichts einzurichten.
        In der App einfach unter <b>Mein Konto → Benachrichtigungen</b> „Auf diesem Gerät aktivieren“ tippen.</p>
      <div id="fb-box"></div>
    </div>
    <div class="card form"><h3>Scharf / unscharf</h3>
      <p class="muted" style="margin-top:0">Push-Meldungen mit „nur wenn scharf“ (Standard) kommen nur, wenn CamSpire scharf ist. Erkennung, Aufnahme und Home Assistant laufen immer weiter.
        Schalten geht auch oben über das Schild-Symbol, in der App oder in Home Assistant (<code>switch.camspire_nvr_scharf</code>).</p>
      ${row('Modus', seg('alarm.mode', [['always', 'Immer scharf'], ['manual', 'Per Schalter'], ['schedule', 'Nach Zeitplan']]))}
      <div id="a-manual">${row('Zustand', toggle('alarm.armed'), 'scharf = an')}</div>
      <div id="a-sched">${row('Zeitplan', '<div id="a-rows" style="width:100%"></div>', 'in diesen Zeitfenstern ist CamSpire scharf')}</div>
    </div>
    <div class="card form"><h3>Bekannte Kennzeichen</h3>
      <p class="muted" style="margin-top:0">${plateCams.length ? `Kennzeichenerkennung aktiv bei: ${plateCams.map(H.esc).join(', ')}.` : 'Noch bei keiner Kamera aktiv – im Kamera-Editor „Kennzeichenerkennung“ einschalten.'}
        Bekannte Fahrzeuge erscheinen mit Namen („Papa ist da“); in den Push-Einstellungen lassen sich „nur unbekannte“ oder „nur bekannte“ Fahrzeuge wählen.
        Am besten funktioniert es mit einer Kamera, die die Einfahrt nah und frontal sieht.</p>
      <div id="p-list"></div>
      <div class="row-actions" style="margin-top:10px"><button class="btn small" id="p-add">${H.ICON.plus} Kennzeichen</button></div>
      ${row('Mindest-Sicherheit', range('plates.min_score', 0.3, 0.95, 0.01, 'pct'), 'niedriger = liest mehr, aber auch mehr Fehllesungen')}
    </div>`;
  bind(el, { cfg: c }, (p) => { onChange(); if (p === 'alarm.mode') vis(); });
  const vis = () => { H.$('#a-manual', el).hidden = c.alarm.mode !== 'manual'; H.$('#a-sched', el).hidden = c.alarm.mode !== 'schedule'; };
  const renderRows = () => {
    const box = H.$('#a-rows', el);
    box.innerHTML = `${c.alarm.schedule.map((r, i) => `<div class="sched-row" data-i="${i}">
        <div class="chips">${DAYS.map((d, k) => `<span class="chip ${r.days.includes(k) ? 'on' : ''}" data-d="${k}">${d}</span>`).join('')}</div>
        <span><input type="time" value="${r.start}" data-k="start"> bis <input type="time" value="${r.end}" data-k="end"></span>
        <button class="btn icon small danger" data-del>${H.ICON.trash}</button></div>`).join('')}
      <button class="btn small" id="a-add">${H.ICON.plus} Zeitfenster</button>`;
    H.$$('.sched-row', box).forEach((rowEl) => {
      const r = c.alarm.schedule[+rowEl.dataset.i];
      H.$$('[data-d]', rowEl).forEach((ch) => (ch.onclick = () => { const d = +ch.dataset.d; r.days = r.days.includes(d) ? r.days.filter((x) => x !== d) : [...r.days, d].sort(); ch.classList.toggle('on'); onChange(); }));
      H.$$('input[type=time]', rowEl).forEach((t) => (t.onchange = () => { r[t.dataset.k] = t.value || '00:00'; onChange(); }));
      H.$('[data-del]', rowEl).onclick = () => { c.alarm.schedule.splice(+rowEl.dataset.i, 1); renderRows(); onChange(); };
    });
    H.$('#a-add', box).onclick = () => { c.alarm.schedule.push({ days: [0, 1, 2, 3, 4], start: '08:00', end: '17:00' }); renderRows(); onChange(); };
  };
  const renderPlates = () => {
    const box = H.$('#p-list', el);
    box.innerHTML = c.plates.known.length ? `<div class="list">${c.plates.known.map((k, i) => `<div class="li plate-row" data-i="${i}">
        <input type="text" value="${H.esc(k.plate)}" placeholder="BN-AB 123" data-k="plate" class="plate-in" autocapitalize="characters" spellcheck="false">
        <input type="text" value="${H.esc(k.name)}" placeholder="Name (z. B. Papa)" data-k="name">
        <button class="btn icon small danger" data-del>${H.ICON.trash}</button></div>`).join('')}</div>` : '<span class="muted">Noch keine bekannten Kennzeichen</span>';
    H.$$('.plate-row', box).forEach((r) => {
      const k = c.plates.known[+r.dataset.i];
      H.$$('input', r).forEach((inp) => (inp.oninput = () => { k[inp.dataset.k] = inp.dataset.k === 'plate' ? inp.value.toUpperCase() : inp.value; onChange(); }));
      H.$('[data-del]', r).onclick = () => { c.plates.known.splice(+r.dataset.i, 1); renderPlates(); onChange(); };
    });
  };
  H.$('#p-add', el).onclick = () => { c.plates.known.push({ plate: '', name: '' }); renderPlates(); onChange(); H.$$('.plate-in', el).pop()?.focus(); };
  vis(); renderRows(); renderPlates();
  firebaseCard(H.$('#fb-box', el));
}

async function firebaseCard(box) {
  const info = await H.api('/api/push/firebase').catch(() => ({ enabled: false, relay: {} }));
  const r = info.relay || {};
  const status = info.enabled
    ? `<div class="storage-status ok">✓ Eigener Firebase-Schlüssel – Projekt <b>${H.esc(info.project_id)}</b> (das Relay wird nicht benutzt)</div>`
    : !r.url ? '<div class="storage-status">App-Push ist ausgeschaltet (CAMSPIRE_PUSH_RELAY ist leer).</div>'
    : r.ok ? `<div class="storage-status ok">✓ Push-Relay erreichbar – <code>${H.esc(r.url)}</code></div>`
    : `<div class="storage-status bad">Push-Relay <code>${H.esc(r.url)}</code>: ${H.esc(r.error || 'nicht bereit')}</div>`;
  box.innerHTML = `${status}
    <details style="margin-top:12px"><summary class="muted" style="cursor:pointer">Erweitert: eigener Firebase-Schlüssel (nur für selbst gebaute Apps)</summary>
      <p class="muted">Wer die Android-App mit einem eigenen Firebase-Projekt baut, lädt hier dessen Dienstkonto-Schlüssel hoch – dann sendet CamSpire direkt an Firebase statt über das Relay.</p>
      <div class="row-actions"><label class="btn small">${info.enabled ? 'Anderen Schlüssel hochladen' : 'Schlüssel-Datei (.json) hochladen'}<input type="file" accept=".json,application/json" hidden id="fb-file"></label>
      ${info.enabled ? '<button class="btn small danger" id="fb-del">Entfernen</button>' : ''}</div></details>`;
  H.$('#fb-file', box).onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const res = await fetch('/api/push/firebase', { method: 'POST', body: await f.text(), headers: { 'Content-Type': 'application/json' } });
      const d = await res.json();
      if (!res.ok) throw new Error(d.detail || 'Fehler');
      H.toast(`Firebase eingerichtet (${H.esc(d.project_id)})`);
    } catch (x) { H.toast(`<span class="bad">${H.esc(x.message)}</span>`); }
    firebaseCard(box);
  };
  const del = H.$('#fb-del', box);
  if (del) del.onclick = async () => { if (!confirm('Eigenen Firebase-Schlüssel entfernen? Danach läuft App-Push wieder über das Relay.')) return; await H.api('/api/push/firebase', { method: 'DELETE' }); firebaseCard(box); };
}

// ---------------------------------------------------------------- Gesichter
function tabFaces(el) {
  el.innerHTML = `
    <div class="card form"><h3>Gesichtserkennung je Kamera</h3>
      <p class="muted" style="margin-top:0">1 = sehr streng (nur große, scharfe, frontale Gesichter) · 3 = normal · 5 = sehr empfindlich (auch kleine, seitliche Gesichter – mehr Fehlzuordnungen möglich)</p>
      ${Object.entries(S.cfg.cameras).map(([cid, c]) => row(`${H.esc(c.name)}<small class="fl-state">${c.faces ? '' : 'Gesichtserkennung aus'}</small>`,
        `<div class="fl-cam${c.faces ? '' : ' off'}" data-cid="${cid}">${toggle(`cameras.${cid}.faces`)}${seg(`cameras.${cid}.face_level`, FACE_LEVELS)}</div>`)).join('') || '<p class="muted">Noch keine Kamera eingerichtet.</p>'}
    </div>
    <div class="card form"><h3>Gesichtserkennung</h3>
      ${row('Aktiv', toggle('faces.enabled'), S.meta.models.faces ? '' : 'Modelle fehlen im Image')}
      ${row('Erkennungs-Schwelle', range('faces.recognition_threshold', 0.3, 0.7, 0.01, 'v'), 'höher = strenger, weniger Verwechslungen, öfter „unbekannt“')}
    </div>
    <div class="card form"><h3>Lernen</h3>
      ${row('Automatisch dazulernen', toggle('faces.auto_learn'), 'sichere Treffer aus neuem Blickwinkel werden als Referenz gespeichert')}
      ${row('Schwelle fürs Lernen', range('faces.auto_learn_threshold', 0.4, 0.8, 0.01, 'v'), 'nur sehr sichere Treffer lernen')}
      ${row('Max. Referenzen pro Person', range('faces.max_samples_per_person', 10, 100, 5, 'v'))}
      ${row('Gruppierung Unbekannter', range('faces.unknown_cluster_threshold', 0.3, 0.7, 0.01, 'v'), 'höher = feinere Gruppen')}
    </div>
    <div class="card form"><h3>Auswertung je Kamera</h3><div id="fc-stats" class="muted">lädt …</div></div>`;
  bind(el, { cfg: S.cfg }, (p, v) => {
    const m = /^cameras\.(.+)\.face_level$/.exec(p);
    if (m) S.cfg.cameras[m[1]].face_level = Number(v);
    const f = /^cameras\.(.+)\.faces$/.exec(p);
    if (f) {
      const box = el.querySelector(`.fl-cam[data-cid="${f[1]}"]`);
      box?.classList.toggle('off', !v);
      const st = box?.closest('.f-row')?.querySelector('.fl-state');
      if (st) st.textContent = v ? '' : 'Gesichtserkennung aus';
    }
    onChange(p, v);
  });
  faceStats(H.$('#fc-stats', el));
}

// Zeigt, woran es liegt, wenn Gesichter selten erkannt werden – mit konkretem Tipp je Kamera
async function faceStats(box) {
  let r;
  try { r = await H.api('/api/faces/stats'); } catch { box.textContent = 'nicht verfügbar'; return; }
  if (!r.cameras.length) { box.textContent = 'Keine Kamera mit Gesichtserkennung.'; return; }
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
  box.classList.remove('muted');
  box.innerHTML = r.cameras.map((c) => {
    const chk = c.checked || 0, use = c.usable || 0, small = (c.face_small || 0) + (c.person_small || 0);
    const tips = [];
    if (small > use && c.stream === 'sub') tips.push('Gesichter meist zu klein: bei dieser Kamera unter <b>Kameras → Erkennungs-Stream</b> auf „Hauptstream“ stellen.');
    else if (small > use && (c.level || 3) < 5) tips.push(`Gesichter meist zu klein: Empfindlichkeit oben auf Stufe ${(c.level || 3) + 1} stellen.`);
    else if (small > use) tips.push('Gesichter meist zu klein – auch auf Stufe 5. Kamera näher am Eingang oder enger ausrichten.');
    if ((c.low_quality || 0) > use && (c.level || 3) < 5) tips.push(`Viele unscharfe/seitliche Gesichter: Empfindlichkeit auf Stufe ${(c.level || 3) + 1} stellen.`);
    if ((c.no_face || 0) > chk * 0.8 && chk > 20) tips.push('Meist kein Gesicht im Bild (Personen von hinten/zu weit weg) – Kamera möglichst auf den Eingang richten, wo man frontal hineinschaut.');
    return `<div class="fs-cam"><div class="fs-h"><b>${H.esc(c.name)}</b><span class="muted">${c.res || ''}${c.stream === 'sub' ? ' · Substream' : ' · Hauptstream'} · Stufe ${c.level || 3}</span></div>
      <div class="fs-row"><span>Personen zu klein</span><b>${c.person_small || 0}</b></div>
      <div class="fs-row"><span>Bilder geprüft</span><b>${chk}</b></div>
      <div class="fs-row"><span>· kein Gesicht gefunden</span><b>${c.no_face || 0}</b></div>
      <div class="fs-row"><span>· Gesicht zu klein</span><b>${c.face_small || 0}</b></div>
      <div class="fs-row"><span>· zu unscharf/seitlich</span><b>${c.low_quality || 0}</b></div>
      <div class="fs-row"><span>· brauchbar</span><b>${use} (${pct(use, chk)} %)</b></div>
      ${tips.map((t) => `<div class="fs-tip">💡 ${t}</div>`).join('')}</div>`;
  }).join('') + '<p class="muted" style="margin:10px 0 0">Zählt seit dem letzten Neustart.</p>';
}

// ---------------------------------------------------------------- Aufnahme
function tabRecord(el) {
  const st = S.meta.storage || {};
  el.innerHTML = `
    <div class="card form"><h3>Aufnahme</h3>
      ${row('Modus (Standard für alle Kameras)', seg('record.mode', [['events', 'Nur Ereignisse'], ['continuous', 'Daueraufnahme'], ['off', 'Aus']]), 'pro Kamera abweichend einstellbar. „Nur Ereignisse“ spart am meisten Speicher')}
      ${row('Qualität', seg('record.source', [['main', 'Hauptstream (voll)'], ['sub', 'Substream (klein)']]), 'Substream ≈ 1/10 der Größe')}
      ${row('Ton aufnehmen', toggle('record.audio'))}
      ${row('Vorlauf', range('record.pre_roll', 0, 30, 1, 's'), 'aus dem RAM-Puffer – kostet keinen Plattenplatz')}
      ${row('Nachlauf', range('record.post_roll', 0, 120, 1, 's'))}
    </div>
    <div class="card form"><h3>Speicherdauer</h3>
      <p class="muted" style="margin-top:0">Bei Daueraufnahme bleiben Abschnitte mit Ereignissen so lange wie Ereignisse, der Rest wird früher gelöscht. Pro Kamera abweichend einstellbar.</p>
      ${row('Ereignisse behalten', `${num('record.retention.events_days', 1, 3650)} <span class="muted">Tage</span>`, 'Aufnahmen + Snapshots von Ereignissen')}
      ${row('Daueraufnahme behalten', `${num('record.retention.continuous_days', 1, 3650)} <span class="muted">Tage</span>`, 'Aufnahmen ohne Ereignis')}
      ${row('Speicher-Obergrenze', `${num('record.retention.max_storage_gb', 1, 100000, 1)} <span class="muted">GB</span>`, 'wird sie erreicht, werden die ältesten Aufnahmen zuerst gelöscht')}
    </div>
    <div class="card form"><h3>Speicherort der Aufnahmen</h3>
      <div class="storage-status ${st.type === 'local' ? '' : st.ok ? 'ok' : 'bad'}">
        ${st.type === 'local' ? 'Aufnahmen liegen auf der lokalen Platte des Servers.'
          : st.ok ? `✓ Verbunden – Aufnahmen gehen auf <b>${H.esc(st.target)}</b>${st.usage ? ` · frei: ${(st.usage.free / 1e9).toFixed(0)} GB von ${(st.usage.total / 1e9).toFixed(0)} GB` : ''}`
          : `✕ ${H.esc(st.error || 'nicht verbunden')} – es wird vorübergehend lokal gespeichert`}</div>
      ${row('Ziel', seg('storage.type', [['local', 'Lokal'], ['smb', 'Netzwerkfestplatte (SMB)'], ['nfs', 'NFS'], ['path', 'Ordner']]))}
      <div id="st-fields"></div>
      <p class="muted" style="margin-bottom:0">Datenbank, Snapshots und Gesichter bleiben lokal (schnell und ausfallsicher). Ist das NAS kurz weg, speichert CamSpire lokal weiter und verbindet sich automatisch neu.</p>
    </div>
    <div class="card form"><h3>Geschützte Ereignisse</h3>
      <p class="muted" style="margin-top:0">Im Ereignis auf „Schützen“ tippen: Clip und Bild werden nie automatisch gelöscht (auch nicht von der Speicher-Obergrenze). Optional legt CamSpire zusätzlich eine Kopie (MP4 + JPG) an.</p>
      ${row('Kopie anlegen in', seg('archive.type', [['none', 'Keine Kopie'], ['nas', 'Netzwerkfestplatte'], ['path', 'Ordner'], ['webdav', 'Cloud (WebDAV)']]))}
      <div id="ar-fields"></div>
      ${row('Automatisch schützen', '<div id="ar-auto"></div>', 'solche Ereignisse werden sofort geschützt')}
    </div>
    <div class="card form"><h3>Snapshots</h3>
      ${row('JPEG-Qualität', range('snapshots.quality', 40, 95, 5, 'v'))}
      ${row('Max. Breite', range('snapshots.max_width', 640, 3840, 64, 'px'))}
    </div>`;
  const fields = () => {
    const t = S.cfg.storage.type, box = H.$('#st-fields', el);
    if (t === 'local') { box.innerHTML = ''; return; }
    box.innerHTML = (t === 'smb' ? `
      ${row('NAS-Adresse', text('storage.server', '192.168.1.5'))}
      ${row('Freigabe', text('storage.share', 'z. B. surveillance oder video/camspire'), 'Synology: Name des freigegebenen Ordners')}
      ${row('Benutzer', text('storage.username', 'NAS-Benutzer'))}
      ${row('Passwort', text('storage.password', '', 'password'))}
      ${row('SMB-Version', seg('storage.smb_version', [['3.0', '3.0'], ['2.1', '2.1'], ['2.0', '2.0'], ['1.0', '1.0 (alt)']]), 'Synology/QNAP/Windows: 3.0, FRITZ!Box: 3.0 oder 2.0')}`
      : t === 'nfs' ? `
      ${row('NAS-Adresse', text('storage.server', '192.168.1.5'))}
      ${row('Export-Pfad', text('storage.share', '/volume1/surveillance'), 'auf dem NAS die IP des Servers für NFS freigeben')}`
      : `${row('Ordner im Container', text('storage.path', '/nas'), 'auf dem Host eingebunden und in docker-compose.yml als Volume angegeben (z. B. /mnt/nas:/nas)')}`) + `
      ${row('Unterordner', text('storage.subfolder', 'camspire'))}
      ${t !== 'path' ? row('Weitere Mount-Optionen', text('storage.options', 'optional, z. B. seal'), 'für Fortgeschrittene') : ''}
      ${row('', '<button class="btn small" id="st-test">Verbindung testen</button> <span id="st-res"></span>')}`;
    bind(box, { cfg: S.cfg }, onChange);
    H.$('#st-test', box).onclick = async () => {
      const out = H.$('#st-res', box); out.innerHTML = '<span class="muted">teste … (bis zu 30 s)</span>';
      try {
        const r = await H.api('/api/settings/test-storage', { method: 'POST', json: S.cfg.storage });
        out.innerHTML = `<span class="${r.ok ? 'good' : 'bad'}">${r.ok ? '✓' : '✕'} ${H.esc(r.message)}${r.usage ? ` · ${(r.usage.free / 1e9).toFixed(0)} GB frei` : ''}</span>`;
      } catch (e) { out.innerHTML = `<span class="bad">✕ ${H.esc(e.message)}</span>`; }
    };
  };
  const arFields = () => {
    const t = S.cfg.archive.type, box = H.$('#ar-fields', el);
    box.innerHTML = t === 'none' ? '' : (t === 'webdav' ? `
      ${row('WebDAV-Adresse', text('archive.url', 'https://cloud.example.de/remote.php/dav/files/NAME/'), 'Nextcloud: Einstellungen → WebDAV · Synology: WebDAV Server (Port 5006)')}
      ${row('Benutzer', text('archive.username', ''))}
      ${row('Passwort', text('archive.password', 'App-Passwort empfohlen', 'password'))}
      ${row('Ordner', text('archive.folder', 'camspire-archiv'))}`
      : t === 'path' ? row('Ordner im Container', text('archive.path', '/archive'), 'als Volume in docker-compose.yml eingebunden')
      : `${row('Ordner auf dem NAS', text('archive.folder', 'camspire-archiv'), 'nutzt die Netzwerkfestplatte von oben (Speicherort der Aufnahmen)')}`)
      + row('', '<button class="btn small" id="ar-test">Ziel testen</button> <span id="ar-res"></span>');
    bind(box, { cfg: S.cfg }, onChange);
    if (!H.$('#ar-test', box)) return;
    H.$('#ar-test', box).onclick = async () => {
      const out = H.$('#ar-res', box); out.innerHTML = '<span class="muted">teste …</span>';
      try { const r = await H.api('/api/archive/test', { method: 'POST', json: S.cfg.archive }); out.innerHTML = `<span class="${r.ok ? 'good' : 'bad'}">${r.ok ? '✓' : '✕'} ${H.esc(r.message)}</span>`; }
      catch (e) { out.innerHTML = `<span class="bad">✕ ${H.esc(e.message)}</span>`; }
    };
  };
  const arAuto = H.$('#ar-auto', el);
  S.cfg.archive.auto ||= [];
  arAuto.innerHTML = `<div class="chips">${[['doorbell', 'Klingeln'], ['package', 'Pakete'], ['line', 'Linie überquert'], ['loiter', 'Verweilen']].map(([k, l]) => `<span class="chip ${S.cfg.archive.auto.includes(k) ? 'on' : ''}" data-l="${k}">${l}</span>`).join('')}</div>`;
  bindChips(arAuto, S.cfg.archive.auto, onChange);
  bind(el, { cfg: S.cfg }, (p) => { onChange(); if (p === 'storage.type') fields(); if (p === 'archive.type') arFields(); });
  fields(); arFields();
}

// ---------------------------------------------------------------- Home Assistant / MQTT
function tabHA(el) {
  const p = () => S.cfg.mqtt.topic_prefix || 'camspire';
  el.innerHTML = `
    <div class="card form"><h3>MQTT-Broker</h3>
      ${row('MQTT aktiv', toggle('mqtt.enabled'))}
      ${row('Server', text('mqtt.host', '192.168.1.10 oder core-mosquitto'))}
      ${row('Port', num('mqtt.port', 1, 65535))}
      ${row('Benutzer', text('mqtt.username', 'optional'))}
      ${row('Passwort', text('mqtt.password', 'optional', 'password'))}
      ${row('', `<button class="btn small" id="m-test">Verbindung testen</button> <span id="m-res"></span>`)}
    </div>
    <div class="card form"><h3>Topics</h3>
      ${row('Topic-Präfix', text('mqtt.topic_prefix', 'camspire'))}
      ${row('Discovery-Präfix', text('mqtt.discovery_prefix', 'homeassistant'), 'Standard in Home Assistant: homeassistant')}
    </div>
    <div class="card"><h3>Was in Home Assistant erscheint</h3>
      <p class="muted" style="margin-top:0">Pro Kamera ein Gerät „CamSpire &lt;Name&gt;“ – automatisch per MQTT-Discovery:</p>
      <ul class="ha-list"><li><b>Person / Fahrzeug / Tier erkannt</b> – Belegungssensor, auch pro Zone</li>
        <li><b>Anzahl</b> Personen, Fahrzeuge, Tiere</li><li><b>Erkanntes Gesicht</b> – Name + Sicherheit</li>
        <li><b>Letzter Snapshot</b> als Kamera-Entität</li><li><b>Erkennung</b> an/aus als Schalter</li></ul>
      <p class="muted">Alle Ereignisse als JSON: <code id="m-topic"></code> · Live-Bild in HA: <code>rtsp://${H.esc(location.hostname)}:8554/&lt;kamera-id&gt;</code></p>
    </div>`;
  const upd = () => { H.$('#m-topic', el).textContent = `${p()}/events`; };
  bind(el, { cfg: S.cfg }, () => { onChange(); upd(); }); upd();
  H.$('#m-test', el).onclick = async () => {
    const m = S.cfg.mqtt; const out = H.$('#m-res', el); out.innerHTML = '<span class="muted">teste …</span>';
    try { const r = await H.api('/api/settings/test-mqtt', { method: 'POST', json: { host: m.host, port: m.port || 1883, username: m.username || '', password: m.password || '' } });
      out.innerHTML = `<span class="${r.ok ? 'good' : 'bad'}">${r.ok ? '✓' : '✕'} ${H.esc(r.message)}</span>`;
    } catch (e) { out.innerHTML = `<span class="bad">✕ ${H.esc(e.message)}</span>`; }
  };
}

// ---------------------------------------------------------------- Zugang & Netzwerk
function tabAccess(el) {
  const cand = { v: (S.cfg.webrtc.candidates || []).join(', ') };
  el.innerHTML = `
    <div class="card form"><h3>WebRTC (Live-Bild mit minimaler Verzögerung)</h3>
      <p class="muted" style="margin-top:0">IP und Port, unter denen der Browser den Server erreicht. Port 8555 (TCP + UDP) muss freigegeben sein. Ohne Eintrag läuft das Live-Bild über MSE (etwas mehr Verzögerung).</p>
      ${row('Adressen', `<input type="text" id="a-cand" placeholder="192.168.1.20:8555" spellcheck="false"> <button class="btn small" id="a-own">Diese Server-IP</button>`, 'mehrere mit Komma trennen')}
    </div>
    <div class="card"><h3>Konfigurationsdatei</h3>
      <p class="muted" style="margin:0">Alle Einstellungen liegen in <code>${H.esc(S.meta.config_path)}</code> (vorheriger Stand als <code>.bak</code>). Exportieren/Importieren oben rechts.</p></div>`;
  bind(el, { cfg: S.cfg }, onChange);
  const inp = H.$('#a-cand', el); inp.value = cand.v;
  const set = () => { S.cfg.webrtc.candidates = inp.value.split(',').map((x) => x.trim()).filter(Boolean); onChange(); };
  inp.oninput = set;
  H.$('#a-own', el).onclick = () => { const ip = `${location.hostname}:8555`; if (!inp.value.includes(ip)) inp.value = inp.value ? `${inp.value}, ${ip}` : ip; set(); };
}


// ---------------------------------------------------------------- System (nur Admin)
let logTimer = null;
let statusStop = null;
function tabSystem(el) {
  clearInterval(logTimer);
  statusStop?.(); statusStop = null;
  const status = document.createElement('div'); status.className = 'sys-status';
  if (!H.state.me.is_admin) {               // Benutzer mit System-Recht: nur der Zustand
    el.innerHTML = ''; el.append(status);
    H.systemStatus(status).then((stop) => { statusStop = stop; });
    return;
  }
  el.innerHTML = `
    <div class="card form"><h3>Wartung</h3>
      ${row('Kameras neu laden', '<button class="btn" id="sy-reload">Neu laden</button>', 'alle Kamera-Verbindungen und go2rtc neu aufbauen – hilft bei hängendem Bild')}
      ${row('CamSpire neu starten', '<button class="btn" id="sy-restart">Neu starten</button>', 'startet den Dienst neu, dauert etwa 20–40 Sekunden')}
    </div>
    <div class="card form"><h3>Arbeitsspeicher</h3>
      <p class="muted" style="margin-top:0">Wird es knapp, räumt CamSpire selbst auf (ab 80 % Speicher freigeben, ab 92 % zusätzlich Warteschlangen leeren und meldet sich bei Admins) – statt dass der Rechner Programme beendet. Die feste Obergrenze setzt Docker: <code>CAMSPIRE_MEM_LIMIT=6g</code> in der <code>.env</code>, dann <code>docker compose up -d</code>.</p>
      ${row('Eigene Grenze', `${num('memory.limit_mb', 0, 262144, 256)} <span class="muted">MB</span>`, '0 = Docker-Grenze bzw. freier Speicher des Rechners. Kleiner als die Docker-Grenze setzen, damit CamSpire früher aufräumt.')}
    </div>
    <div class="card form"><h3>Sicherung</h3>
      ${row('Komplett-Sicherung', '<a class="btn" href="/api/system/backup" download>⬇ Sicherung herunterladen</a>', 'Einstellungen, Kameras, Zonen, Benutzer, Gesichter, Kennzeichen und Ereignis-Liste (ohne Videos)')}
      ${row('Sicherung einspielen', '<label class="btn">⬆ Datei wählen<input type="file" accept=".zip" id="sy-restore" hidden></label>', 'ersetzt alle Einstellungen und Daten, danach Neustart')}
      ${row('Nur Einstellungen', '<a class="btn small" href="/api/settings/export">⬇ Export (YAML)</a> <label class="btn small">⬆ Import<input type="file" accept=".yml,.yaml" id="sy-import" hidden></label>', 'Konfigurationsdatei allein')}
    </div>
    <div class="card form"><h3>Protokoll</h3>
      <div class="log-bar">
        <select id="lg-level"><option value="">Alle</option><option value="INFO">Info+</option><option value="WARNING" selected>Warnungen+</option><option value="ERROR">Fehler</option></select>
        <input type="search" id="lg-q" placeholder="Suchen …">
        <button class="btn small" id="lg-pause">Pause</button>
        <a class="btn small" href="/api/system/logs/download">⬇</a>
      </div>
      <div class="log-view" id="lg-view"></div>
    </div>
    <div class="card form danger-zone"><h3>Werkseinstellungen</h3>
      <p class="muted" style="margin-top:0">Löscht alle Einstellungen, Kameras, Benutzer, Gesichter und die Ereignis-Liste. Danach startet CamSpire wie neu installiert. Vorher am besten eine Sicherung herunterladen.</p>
      ${row('Aufnahmen behalten', '<button type="button" class="switch on" id="rs-keep"></button>', 'Videos, Snapshots und Clips bleiben auf der Platte')}
      ${row('Bestätigung', '<input type="text" id="rs-confirm" placeholder="ZURÜCKSETZEN eintippen" autocomplete="off">')}
      <button class="btn danger" id="rs-go" disabled>Auf Werkseinstellungen zurücksetzen</button>
    </div>`;
  el.prepend(status);
  S.cfg.memory ||= { limit_mb: 0 };
  bind(el, { cfg: S.cfg }, onChange);
  H.systemStatus(status).then((stop) => {
    if (status.isConnected) statusStop = stop; else stop?.();
  });
  const waitBack = async () => {
    H.toast('CamSpire startet neu …');
    await new Promise((r) => setTimeout(r, 4000));
    for (let i = 0; i < 60; i++) {
      try { await fetch('/api/status', { cache: 'no-store' }); location.reload(); return; } catch { await new Promise((r) => setTimeout(r, 2000)); }
    }
  };
  H.$('#sy-reload', el).onclick = async (e) => {
    e.target.disabled = true;
    try { const r = await H.api('/api/system/reload-cameras', { method: 'POST' }); H.toast(`Neu geladen: ${r.cameras.join(', ')}`); }
    catch (x) { H.toast(H.esc(x.message)); }
    e.target.disabled = false;
  };
  H.$('#sy-restart', el).onclick = async () => {
    if (!confirm('CamSpire jetzt neu starten? Aufnahmen und Erkennung pausieren kurz.')) return;
    await H.api('/api/system/restart', { method: 'POST' }); waitBack();
  };
  H.$('#sy-restore', el).onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    if (!confirm(`„${f.name}“ einspielen? Alle aktuellen Einstellungen und Daten werden ersetzt.`)) { e.target.value = ''; return; }
    const fd = new FormData(); fd.append('file', f);
    try { const r = await H.api('/api/system/restore', { method: 'POST', body: fd }); H.toast(`Eingespielt: ${r.restored.join(', ')}`); waitBack(); }
    catch (x) { H.toast(H.esc(x.message)); }
  };
  H.$('#sy-import', el).onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    const fd = new FormData(); fd.append('file', f);
    try { await H.api('/api/settings/import', { method: 'POST', body: fd }); H.toast('Einstellungen importiert'); await load(); await H.reloadConfig(); }
    catch (x) { H.toast(H.esc(x.message)); }
    e.target.value = '';
  };
  const keep = H.$('#rs-keep', el); keep.onclick = () => keep.classList.toggle('on');
  const conf = H.$('#rs-confirm', el), go = H.$('#rs-go', el);
  conf.oninput = () => { go.disabled = conf.value.trim().toUpperCase() !== 'ZURÜCKSETZEN'; };
  go.onclick = async () => {
    if (!confirm('Wirklich alles zurücksetzen? Das lässt sich nicht rückgängig machen.')) return;
    try { await H.api('/api/system/factory-reset', { method: 'POST', json: { confirm: conf.value, keep_recordings: keep.classList.contains('on') } }); waitBack(); }
    catch (x) { H.toast(H.esc(x.message)); }
  };
  // Protokoll: live nachladen
  const view = H.$('#lg-view', el); let seq = 0, paused = false;
  const fmt = (t) => new Date(t * 1000).toLocaleTimeString('de-DE');
  const load_ = async (reset = false) => {
    if (!view.isConnected) { clearInterval(logTimer); return; }
    if (paused && !reset) return;
    if (reset) { seq = 0; view.innerHTML = ''; }
    const lv = H.$('#lg-level', el).value, q = H.$('#lg-q', el).value;
    let r; try { r = await H.api(`/api/system/logs?after=${seq}&level=${lv}&q=${encodeURIComponent(q)}&limit=800`); } catch { return; }
    const atBottom = view.scrollHeight - view.scrollTop - view.clientHeight < 40;
    const frag = document.createDocumentFragment();
    r.lines.forEach((l) => {
      const d = document.createElement('div'); d.className = `lg ${l.level.toLowerCase()}`;
      d.innerHTML = `<span class="t">${fmt(l.ts)}</span><span class="n">${H.esc(l.name)}</span><span class="m">${H.esc(l.msg)}</span>`;
      frag.append(d);
    });
    view.append(frag);
    while (view.childElementCount > 1500) view.firstChild.remove();
    seq = r.seq;
    if (!view.childElementCount) view.innerHTML = '<div class="muted">Keine Einträge.</div>';
    if (atBottom || reset) view.scrollTop = view.scrollHeight;
  };
  H.$('#lg-level', el).onchange = () => load_(true);
  let qt; H.$('#lg-q', el).oninput = () => { clearTimeout(qt); qt = setTimeout(() => load_(true), 300); };
  H.$('#lg-pause', el).onclick = (e) => { paused = !paused; e.target.textContent = paused ? 'Weiter' : 'Pause'; e.target.classList.toggle('on', paused); };
  load_(true); logTimer = setInterval(() => { if (!document.hidden) load_(); }, 3000);
}

function tabTraining(el) { return trainingTab(el, H); }

// ---------------------------------------------------------------- Darstellung (pro Gerät)
function tabLook(el) {
  const cur = currentTheme(), lang = currentLang();
  el.innerHTML = `
    <div class="card form"><h3>Design</h3>
      <p class="muted" style="margin-top:0">Gilt für dieses Gerät.</p>
      <div class="theme-grid">${THEMES.map(([k, n, c]) => `<button class="theme-opt ${k === cur ? 'on' : ''}" data-k="${k}">
        <span class="sw" style="background:${c[0]}"><i style="background:${c[1]}"></i><b><span style="background:${c[2]}"></span><span style="background:${c[3]}"></span></b></span>
        <span class="nm" data-no-i18n>${n}</span></button>`).join('')}</div>
    </div>
    <div class="card form"><h3>Mobile Daten</h3>
      ${row('Datensparen', `<div class="seg" id="lk-saver">${[['off', 'Aus'], ['auto', 'Großbild sparsam'], ['stills', 'Raster als Standbilder']].map(([k, n]) => `<button data-s="${k}" class="${currentSaver() === k ? 'on' : ''}">${n}</button>`).join('')}</div>`,
        `Gilt nur, wenn dieses Gerät über mobile Daten verbunden ist (im WLAN immer volle Qualität). „Großbild sparsam“: Einzelansicht im kleinen Stream, volle Qualität per Knopf „SD/HD“. „Raster als Standbilder“: zusätzlich zeigt das Live-Raster alle 3 Sekunden ein Bild statt Video – spart am meisten. Gerade: ${onMobileData() ? '<b>mobile Daten</b>' : 'WLAN/LAN'}.`)}
    </div>
    <div class="card form"><h3>Breite der Einstellungen</h3>
      ${row('Ansicht', `<div class="seg" id="lk-width">${[['normal', 'Normal'], ['wide', 'Mittig · 75 %'], ['full', 'Gestreckt']].map(([k, n]) => `<button data-w="${k}" class="${currentWidth() === k ? 'on' : ''}">${n}</button>`).join('')}</div>`,
        'Normal = schmal, Mittig = 75 % der Breite, Gestreckt = ganzer Bildschirm. Gilt für dieses Gerät, wirkt nur auf großen Bildschirmen.')}
    </div>
    <div class="card form"><h3>Sprache</h3>
      ${row('Sprache der Oberfläche', `<select id="lk-lang" data-no-i18n>${LANGS.map(([k, n]) => `<option value="${k}" ${k === lang ? 'selected' : ''}>${n}</option>`).join('')}</select>`)}
    </div>`;
  H.$$('.theme-opt', el).forEach((b) => (b.onclick = () => {
    applyTheme(b.dataset.k, true); H.$$('.theme-opt', el).forEach((x) => x.classList.toggle('on', x === b));
  }));
  H.$('#lk-lang', el).onchange = (e) => setLang(e.target.value);
  H.$$('#lk-saver button', el).forEach((b) => (b.onclick = () => {
    setSaver(b.dataset.s);
    H.$$('#lk-saver button', el).forEach((x) => x.classList.toggle('on', x === b));
  }));
  H.$$('#lk-width button', el).forEach((b) => (b.onclick = () => {
    applyWidth(b.dataset.w, true);
    H.$$('#lk-width button', el).forEach((x) => x.classList.toggle('on', x === b));
  }));
}
