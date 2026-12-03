// App-Sperre: sperrt CamSpire auf diesem Gerät beim Minimieren oder nach 5/10/30 Minuten.
// Entsperren mit PIN, Muster und optional Fingerabdruck/Gesicht (Passkey, vom Server geprüft).
// Die Einstellung gilt pro Gerät (localStorage); PIN und Muster liegen nur als PBKDF2-Hash vor.
import { requestOptions, credToJSON, logout } from './account.js';

const KEY = 'camspire_lock';
const FAIL = 'camspire_lock_fail';
const SEEN = 'camspire_lock_seen';      // zuletzt aktiv (für „nach X Minuten“)
let H;
let shown = false;

const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; } };
const save = (c) => { if (c) localStorage.setItem(KEY, JSON.stringify(c)); else localStorage.removeItem(KEY); };
export const lockConfig = () => load();
const enabled = (c = load()) => !!(c && c.mode && c.mode !== 'off' && (c.pin || c.pattern));
const timeoutMs = (c) => (c.mode === 'now' ? 0 : Number(c.mode) * 60_000);
const now = () => Date.now();
const touch = () => { try { localStorage.setItem(SEEN, String(now())); } catch {} };
const seen = () => Number(localStorage.getItem(SEEN) || 0);

// ---------------------------------------------------------------- Hash
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
async function hash(secret, salt) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 150000 }, k, 256);
  return hex(bits);
}
const newSalt = () => hex(crypto.getRandomValues(new Uint8Array(16)));
async function check(kind, secret) {
  const c = load();
  return !!(c && c[kind] && (await hash(secret, c.salt + kind)) === c[kind]);
}

// ---------------------------------------------------------------- Fehlversuche
const fails = () => { try { return JSON.parse(localStorage.getItem(FAIL) || '{"n":0,"until":0}'); } catch { return { n: 0, until: 0 }; } };
function addFail() {
  const f = fails(); f.n += 1;
  if (f.n >= 5) f.until = now() + Math.min(15 * 60_000, 30_000 * 2 ** (f.n - 5));
  localStorage.setItem(FAIL, JSON.stringify(f));
  return f;
}
const clearFails = () => localStorage.removeItem(FAIL);

// ---------------------------------------------------------------- Start / Überwachung
export function initLock(h) {
  H = h;
  if (!enabled()) { touch(); return; }
  const c = load();
  // Beim Öffnen: sperren, wenn „sofort“ oder die Zeit seit der letzten Nutzung abgelaufen ist
  if (c.mode === 'now' || now() - seen() >= timeoutMs(c)) lock();
  else touch();
  watch();
}

let watching = false;
function watch() {
  if (watching) return;
  watching = true;
  let last = 0;
  const act = () => { if (shown) return; const t = now(); if (t - last > 5000) { last = t; touch(); } };
  ['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach((e) => addEventListener(e, act, { passive: true, capture: true }));
  document.addEventListener('visibilitychange', () => {
    const c = load();
    if (!enabled(c)) return;
    if (document.hidden) {
      if (!shown) touch();
      if (c.mode === 'now') lock();            // sofort – dann zeigt auch die App-Übersicht nichts
    } else if (!shown && now() - seen() >= timeoutMs(c)) lock();
  });
  setInterval(() => { const c = load(); if (enabled(c) && !shown && c.mode !== 'now' && now() - seen() >= timeoutMs(c)) lock(); }, 15000);
}

// ---------------------------------------------------------------- Sperrbildschirm
export function lock() {
  const c = load();
  if (!enabled(c) || shown) return;
  shown = true;
  document.body.classList.add('locked');
  document.querySelectorAll('video').forEach((v) => { try { v.pause(); } catch {} });
  const el = document.createElement('div');
  el.id = 'lock';
  el.innerHTML = `<div class="lock-box">
      <img src="/static/icon.svg" alt="CamSpire" class="lock-logo">
      <h2>CamSpire gesperrt</h2>
      <p class="lock-msg" id="lk-msg">${c.method === 'pattern' && c.pattern ? 'Muster zeichnen' : 'PIN eingeben'}</p>
      <div id="lk-input"></div>
      <div class="lock-actions">
        ${c.bio ? `<button class="btn primary" id="lk-bio">${fingerprint()} Mit Fingerabdruck</button>` : ''}
        ${c.pin && c.pattern ? `<button class="btn ghost small" id="lk-switch">${c.method === 'pattern' ? 'PIN verwenden' : 'Muster verwenden'}</button>` : ''}
        <button class="btn ghost small" id="lk-out">Vergessen? Abmelden</button>
      </div></div>`;
  document.body.appendChild(el);
  let method = c.method === 'pattern' && c.pattern ? 'pattern' : 'pin';
  const msg = (t, bad) => { const m = el.querySelector('#lk-msg'); m.textContent = t; m.classList.toggle('bad', !!bad); };
  const draw = () => {
    const box = el.querySelector('#lk-input');
    const done = async (secret) => {
      const f = fails();
      if (f.until > now()) { msg(`Zu viele Versuche – bitte ${Math.ceil((f.until - now()) / 1000)} s warten`, true); return false; }
      if (await check(method, secret)) { unlock(); return true; }
      const nf = addFail();
      msg(nf.until > now() ? `Falsch – gesperrt für ${Math.ceil((nf.until - now()) / 1000)} s` : `Falsch (${nf.n}. Versuch)`, true);
      try { navigator.vibrate?.(200); } catch {}
      return false;
    };
    if (method === 'pin') pinPad(box, done); else patternPad(box, done);
    msg(method === 'pin' ? 'PIN eingeben' : 'Muster zeichnen');
  };
  draw();
  const sw = el.querySelector('#lk-switch');
  if (sw) sw.onclick = () => { method = method === 'pin' ? 'pattern' : 'pin'; sw.textContent = method === 'pattern' ? 'PIN verwenden' : 'Muster verwenden'; draw(); };
  el.querySelector('#lk-out').onclick = async () => {
    if (!confirm('Abmelden und die App-Sperre auf diesem Gerät zurücksetzen? Danach meldest du dich mit Benutzername und Passwort neu an.')) return;
    save(null); clearFails();
    await logout();
  };
  const bio = el.querySelector('#lk-bio');
  if (bio) {
    bio.onclick = () => biometric(msg);
    // automatisch anbieten, sobald die Seite sichtbar ist (abschaltbar)
    if (c.bioAuto === false) return;
    const auto = () => { if (!document.hidden && shown) { document.removeEventListener('visibilitychange', auto); biometric(msg); } };
    if (!document.hidden) setTimeout(auto, 300); else document.addEventListener('visibilitychange', auto);
  }
}

function unlock() {
  clearFails();
  touch();
  shown = false;
  document.getElementById('lock')?.remove();
  document.body.classList.remove('locked');
}

let bioBusy = false;
async function biometric(msg) {
  if (bioBusy) return;
  bioBusy = true;
  try {
    const { challenge_id, options } = await H.api('/api/me/unlock/options', { method: 'POST' });
    const cred = await navigator.credentials.get({ publicKey: requestOptions(options) });
    await H.api('/api/me/unlock/verify', { method: 'POST', json: { challenge_id, credential: credToJSON(cred) } });
    unlock();
  } catch (e) {
    if (e.name !== 'NotAllowedError' && e.name !== 'AbortError') msg(e.message, true);
  } finally { bioBusy = false; }
}

const fingerprint = () => '<svg viewBox="0 0 24 24" width="18" height="18" style="vertical-align:-4px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round"><path d="M12 11v3a7 7 0 0 1-1.5 4.4M8.5 13a3.5 3.5 0 0 1 7 0v1c0 2-.5 4-1.5 5.5M5.5 15.5A8 8 0 0 1 5 13a7 7 0 0 1 12.6-4.2M19 13v1a14 14 0 0 1-.8 4.5M4 9a9 9 0 0 1 15-4"/></svg>';

// ---------------------------------------------------------------- PIN-Feld
function pinPad(box, done, { min = 4 } = {}) {
  let v = '';
  box.innerHTML = `<div class="pin-dots"></div><div class="pin-pad">
    ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button data-n="${n}">${n}</button>`).join('')}
    <button data-k="del" aria-label="Löschen">⌫</button><button data-n="0">0</button><button data-k="ok" class="ok">OK</button></div>`;
  const dots = box.querySelector('.pin-dots');
  const paint = () => { dots.innerHTML = v.length ? v.split('').map(() => '<i></i>').join('') : '<span class="muted">&nbsp;</span>'; };
  const submit = async () => { if (v.length < min) return; const s = v; v = ''; paint(); await done(s); };
  box.querySelectorAll('button').forEach((b) => (b.onclick = () => {
    if (b.dataset.n) { if (v.length < 12) v += b.dataset.n; paint(); }
    else if (b.dataset.k === 'del') { v = v.slice(0, -1); paint(); }
    else submit();
  }));
  box.onkeydown = null;
  const key = (e) => {
    if (!box.isConnected) { removeEventListener('keydown', key); return; }
    if (/^[0-9]$/.test(e.key)) { if (v.length < 12) v += e.key; paint(); }
    else if (e.key === 'Backspace') { v = v.slice(0, -1); paint(); }
    else if (e.key === 'Enter') submit();
  };
  addEventListener('keydown', key);
  paint();
}

// ---------------------------------------------------------------- Muster (3×3)
function patternPad(box, done, { min = 4 } = {}) {
  box.innerHTML = '<svg class="pattern" viewBox="0 0 300 300"><polyline class="pt-line" points=""/>'
    + Array.from({ length: 9 }, (_, i) => `<circle class="pt" data-i="${i}" cx="${50 + (i % 3) * 100}" cy="${50 + Math.floor(i / 3) * 100}" r="14"/>`).join('')
    + '<line class="pt-live" x1="0" y1="0" x2="0" y2="0"/></svg>';
  const svg = box.querySelector('svg');
  const line = svg.querySelector('.pt-line'), live = svg.querySelector('.pt-live');
  const dots = [...svg.querySelectorAll('.pt')];
  let path = [], active = false;
  const pos = (e) => { const r = svg.getBoundingClientRect(); return [(e.clientX - r.left) * 300 / r.width, (e.clientY - r.top) * 300 / r.height]; };
  const center = (i) => [50 + (i % 3) * 100, 50 + Math.floor(i / 3) * 100];
  const paint = () => {
    line.setAttribute('points', path.map((i) => center(i).join(',')).join(' '));
    dots.forEach((d) => d.classList.toggle('on', path.includes(+d.dataset.i)));
  };
  const hit = ([x, y]) => {
    for (let i = 0; i < 9; i++) {
      const [cx, cy] = center(i);
      if (!path.includes(i) && (x - cx) ** 2 + (y - cy) ** 2 < 38 ** 2) {
        const last = path[path.length - 1];
        if (last !== undefined) {               // übersprungenen Mittelpunkt mitnehmen (wie bei Android)
          const mid = (last + i) / 2;
          if (Number.isInteger(mid) && Math.abs((last % 3) - (i % 3)) !== 1 && Math.abs(Math.floor(last / 3) - Math.floor(i / 3)) !== 1 && !path.includes(mid)) path.push(mid);
        }
        path.push(i); paint();
        try { navigator.vibrate?.(15); } catch {}
      }
    }
  };
  svg.onpointerdown = (e) => { e.preventDefault(); svg.setPointerCapture(e.pointerId); svg.classList.remove('bad'); active = true; path = []; hit(pos(e)); };
  svg.onpointermove = (e) => {
    if (!active) return;
    const p = pos(e); hit(p);
    const last = path[path.length - 1];
    if (last !== undefined) { const [cx, cy] = center(last); live.setAttribute('x1', cx); live.setAttribute('y1', cy); live.setAttribute('x2', p[0]); live.setAttribute('y2', p[1]); }
  };
  const end = async () => {
    if (!active) return;
    active = false; live.setAttribute('x2', live.getAttribute('x1')); live.setAttribute('y2', live.getAttribute('y1'));
    const p = path.slice();
    if (p.length < min) { path = []; paint(); return; }
    const ok = await done(p.join(''));
    if (ok === false) { svg.classList.add('bad'); setTimeout(() => { svg.classList.remove('bad'); path = []; paint(); }, 600); }
    else { path = []; paint(); }
  };
  svg.onpointerup = end; svg.onpointercancel = end;
}

// ---------------------------------------------------------------- Einstellungen (Mein Konto)
export function lockSettings(box) {
  const c = load() || { mode: 'off' };
  const bioPossible = !!window.PublicKeyCredential && window.isSecureContext;
  const modes = [['off', 'Aus'], ['now', 'Sofort beim Verlassen'], ['5', 'nach 5 Min.'], ['10', 'nach 10 Min.'], ['30', 'nach 30 Min.']];
  box.innerHTML = `
    <p class="muted" style="margin-top:0">Schützt CamSpire auf <b>diesem Gerät</b>, z. B. wenn jemand anderes dein Handy in der Hand hat.
      „Nach X Min.“ sperrt, wenn CamSpire so lange nicht benutzt wurde oder im Hintergrund war.</p>
    <div class="seg lock-modes">${modes.map(([v, t]) => `<button data-m="${v}" class="${(c.mode || 'off') === v ? 'on' : ''}">${t}</button>`).join('')}</div>
    <div class="list" style="margin-top:12px">
      <div class="li"><div><b>PIN</b><small>${c.pin ? 'festgelegt' : 'nicht festgelegt'}${c.pin && c.method === 'pin' ? ' · Standard' : ''}</small></div>
        <div class="row-actions">${c.pin && c.pattern && c.method !== 'pin' ? '<button class="btn small" data-def="pin">Als Standard</button>' : ''}
        <button class="btn small" id="lk-pin">${c.pin ? 'Ändern' : 'Festlegen'}</button>${c.pin ? '<button class="btn small danger" data-rm="pin">Entfernen</button>' : ''}</div></div>
      <div class="li"><div><b>Muster</b><small>${c.pattern ? 'festgelegt' : 'nicht festgelegt'}${c.pattern && c.method === 'pattern' ? ' · Standard' : ''}</small></div>
        <div class="row-actions">${c.pin && c.pattern && c.method !== 'pattern' ? '<button class="btn small" data-def="pattern">Als Standard</button>' : ''}
        <button class="btn small" id="lk-pat">${c.pattern ? 'Ändern' : 'Festlegen'}</button>${c.pattern ? '<button class="btn small danger" data-rm="pattern">Entfernen</button>' : ''}</div></div>
      <div class="li"><div><b>Fingerabdruck / Gesicht</b><small>${bioPossible ? 'über einen Passkey dieses Geräts (siehe oben „Passkey hinzufügen“) – PIN oder Muster bleiben als Ersatz' : 'nur über HTTPS bzw. in der App möglich'}</small></div>
        <button type="button" class="switch${c.bio ? ' on' : ''}" id="lk-bio" ${bioPossible ? '' : 'disabled'}></button></div>
      ${c.bio ? `<div class="li"><div><b>Fingerabdruck sofort abfragen</b><small>aus = erst nach Tippen auf „Mit Fingerabdruck“</small></div>
        <button type="button" class="switch${c.bioAuto !== false ? ' on' : ''}" id="lk-bioauto"></button></div>` : ''}
    </div>
    ${!c.pin && !c.pattern ? '<p class="muted small" style="margin:10px 0 0">Lege zuerst eine PIN oder ein Muster fest – dann wählst du oben, wann gesperrt wird.</p>' : ''}
    ${enabled(c) ? '<div class="row-actions" style="margin-top:10px"><button class="btn small" id="lk-test">Jetzt sperren</button></div>' : ''}`;
  const redraw = () => lockSettings(box);
  box.querySelectorAll('[data-m]').forEach((b) => (b.onclick = () => {
    const cur = load() || {};
    if (b.dataset.m !== 'off' && !cur.pin && !cur.pattern) { H.toast('Bitte zuerst eine PIN oder ein Muster festlegen'); return; }
    save({ ...cur, mode: b.dataset.m }); touch(); watch(); redraw();
    H.toast(b.dataset.m === 'off' ? 'App-Sperre aus' : 'App-Sperre aktiv');
  }));
  box.querySelector('#lk-pin').onclick = () => setSecret('pin', redraw);
  box.querySelector('#lk-pat').onclick = () => setSecret('pattern', redraw);
  box.querySelectorAll('[data-def]').forEach((b) => (b.onclick = () => { save({ ...load(), method: b.dataset.def }); redraw(); }));
  box.querySelectorAll('[data-rm]').forEach((b) => (b.onclick = () => {
    const cur = { ...load() }; delete cur[b.dataset.rm];
    if (!cur.pin && !cur.pattern) { cur.mode = 'off'; cur.bio = false; H.toast('App-Sperre aus – keine PIN und kein Muster mehr'); }
    else cur.method = cur.pin ? 'pin' : 'pattern';
    save(cur); redraw();
  }));
  box.querySelector('#lk-bio').onclick = async () => {
    const cur = load() || { mode: 'off' };
    const want = !cur.bio;
    if (want && !cur.pin && !cur.pattern) { H.toast('Bitte zuerst eine PIN oder ein Muster als Ersatz festlegen'); return; }
    if (want) {
      // gleich ausprobieren – so ist sicher, dass auf diesem Gerät ein passender Passkey existiert
      try {
        const { challenge_id, options } = await H.api('/api/me/unlock/options', { method: 'POST' });
        const cred = await navigator.credentials.get({ publicKey: requestOptions(options) });
        await H.api('/api/me/unlock/verify', { method: 'POST', json: { challenge_id, credential: credToJSON(cred) } });
      } catch (x) {
        H.toast(x.name === 'NotAllowedError' ? 'Abgebrochen – gibt es auf diesem Gerät schon einen Passkey? (oben „Passkey hinzufügen“)' : H.esc(x.message));
        return;
      }
    }
    save({ ...cur, bio: want }); redraw();
  };
  const ba = box.querySelector('#lk-bioauto');
  if (ba) ba.onclick = () => { const cur = load(); save({ ...cur, bioAuto: cur.bioAuto === false }); redraw(); };
  const t = box.querySelector('#lk-test');
  if (t) t.onclick = () => lock();
}

/** PIN bzw. Muster zweimal eingeben und speichern. */
function setSecret(kind, after) {
  const c = H.openModal(`<div style="padding:24px;max-width:420px;margin:0 auto;text-align:center">
    <h2 style="margin-top:0">${kind === 'pin' ? 'PIN festlegen' : 'Muster festlegen'}</h2>
    <p class="lock-msg" id="ss-msg">${kind === 'pin' ? 'Mindestens 4 Ziffern eingeben, dann OK' : 'Mindestens 4 Punkte verbinden'}</p>
    <div id="ss-in" class="lock-setup"></div>
    <button class="btn ghost small" data-close style="margin-top:12px">Abbrechen</button></div>`);
  let first = null;
  const msg = (t, bad) => { const m = c.querySelector('#ss-msg'); m.textContent = t; m.classList.toggle('bad', !!bad); };
  const done = async (secret) => {
    if (first === null) { first = secret; msg(kind === 'pin' ? 'PIN zur Bestätigung wiederholen' : 'Muster zur Bestätigung wiederholen'); return true; }
    if (secret !== first) { first = null; msg('Stimmt nicht überein – bitte neu beginnen', true); return false; }
    const cur = load() || { mode: 'off' };
    cur.salt ||= newSalt();
    cur[kind] = await hash(secret, cur.salt + kind);
    cur.method ||= kind;
    if (!cur.mode || cur.mode === 'off') cur.mode = 'now';
    save(cur); touch(); watch(); clearFails();
    H.closeModal(); H.toast(`${kind === 'pin' ? 'PIN' : 'Muster'} gespeichert – App-Sperre aktiv`);
    after();
    return true;
  };
  const box = c.querySelector('#ss-in');
  if (kind === 'pin') pinPad(box, done); else patternPad(box, done);
}
