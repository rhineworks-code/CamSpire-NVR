// CamSpire NVR – Web-Oberfläche (ohne Build-Schritt, reines ES-Modul)
import { settingsPage } from './settings.js';
import { historyPage } from './history.js';
import { initAccount, logout, registerSW, renderAuthScreen, isAndroidApp, appUpdateUrl } from './account.js';
import { initLock } from './lock.js';
import { initI18n } from './i18n.js';
import { applyTheme, applyWidth, saverNow } from './theme.js';
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const main = $('#main');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const ICON = {
  clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  person: '<svg viewBox="0 0 24 24"><circle cx="12" cy="7" r="4"/><path d="M5 21c1-4 4-6 7-6s6 2 7 6"/></svg>',
  vehicle: '<svg viewBox="0 0 24 24"><path d="M5 17h14v-5l-2-5H7l-2 5zM5 12h14"/><circle cx="8" cy="17" r="2"/><circle cx="16" cy="17" r="2"/></svg>',
  animal: '<svg viewBox="0 0 24 24"><circle cx="5" cy="10" r="2"/><circle cx="9" cy="5" r="2"/><circle cx="15" cy="5" r="2"/><circle cx="19" cy="10" r="2"/><path d="M12 11c-3 0-6 4-6 7 0 2 2 3 6 3s6-1 6-3c0-3-3-7-6-7z"/></svg>',
  ai: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><rect x="7" y="9" width="6" height="6"/></svg>',
  expand: '<svg viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
  close: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>',
  upload: '<svg viewBox="0 0 24 24"><path d="M12 16V4M6 10l6-6 6 6M4 20h16"/></svg>',
  empty: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M8 15s1.5-2 4-2 4 2 4 2M9 9h.01M15 9h.01"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  sparkle: '<svg viewBox="0 0 24 24"><path d="M12 3l2 5 5 2-5 2-2 5-2-5-5-2 5-2z"/></svg>',
  shield: '<svg viewBox="0 0 24 24"><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/></svg>',
  shieldOff: '<svg viewBox="0 0 24 24"><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M4 4l16 16"/></svg>',
  search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>',
  plate: '<svg viewBox="0 0 24 24"><rect x="2" y="7" width="20" height="10" rx="2"/><path d="M6 12h3M11 12h3M16 12h2"/></svg>',
  package: '<svg viewBox="0 0 24 24"><path d="M3 8l9-5 9 5v8l-9 5-9-5z"/><path d="M3 8l9 5 9-5M12 13v8M7.5 5.5l9 5"/></svg>',
  doorbell: '<svg viewBox="0 0 24 24"><path d="M6 16V11a6 6 0 0112 0v5l2 2H4z"/><path d="M10 20a2 2 0 004 0"/></svg>',
  lock: '<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/></svg>',
  unlock: '<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 017.5-2"/></svg>',
  arrow: '<svg viewBox="0 0 24 24"><path d="M12 5l-7 8h4v6h6v-6h4z"/></svg>',
  home: '<svg viewBox="0 0 24 24"><path d="M3 11l9-7 9 7M5 10v10h14V10"/></svg>',
  target: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>',
  sound: '<svg viewBox="0 0 24 24"><path d="M4 10v4M8 7v10M12 4v16M16 8v8M20 11v2"/></svg>',
  tamper: '<svg viewBox="0 0 24 24"><path d="M12 3l9 16H3z"/><path d="M12 10v4M12 17h.01"/></svg>',
  film: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 5v14M17 5v14M3 9h4M3 15h4M17 9h4M17 15h4"/></svg>',
};
const GROUP = { person: 'Person', vehicle: 'Fahrzeug', animal: 'Tier', package: 'Paket', doorbell: 'Klingel', sound: 'Geräusch', tamper: 'Sabotage' };
const LABEL = { person: 'Person', car: 'Auto', truck: 'LKW', bus: 'Bus', motorcycle: 'Motorrad', bicycle: 'Fahrrad',
  dog: 'Hund', cat: 'Katze', bird: 'Vogel', horse: 'Pferd', sheep: 'Schaf', cow: 'Kuh', bear: 'Bär', boat: 'Boot',
  doorbell: 'Klingel', package: 'Paket abgelegt', package_taken: 'Paket weggenommen', tamper: 'Sabotage-Verdacht',
  glass: 'Glasbruch', smoke_alarm: 'Rauchmelder', scream: 'Schrei', siren: 'Sirene', baby: 'Babyweinen', gunshot: 'Knall',
  car_alarm: 'Autoalarm', doorbell_sound: 'Klingelton', knock: 'Klopfen' };

// ---------------------------------------------------------------- API
async function api(path, opts = {}) {
  const o = { ...opts, headers: { ...(opts.headers || {}) } };
  if (o.json !== undefined) { o.body = JSON.stringify(o.json); o.headers['Content-Type'] = 'application/json'; delete o.json; }
  const r = await fetch(path, o);
  if (r.status === 401 && !path.startsWith('/api/auth/') && !document.body.classList.contains('auth-mode')) {
    // Sitzung abgelaufen -> Anmeldung zeigen
    initAccount(helpers());
    renderAuthScreen(await (await fetch('/api/auth/status')).json());
  }
  if (!r.ok) { let m = r.statusText; try { m = (await r.json()).detail || m; } catch {} throw new Error(m); }
  return r.headers.get('content-type')?.includes('json') ? r.json() : r;
}

const fmtTime = (ts) => new Date(ts * 1000).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const fmtDay = (ts) => {
  const d = new Date(ts * 1000), t = new Date(); const y = new Date(); y.setDate(t.getDate() - 1);
  if (d.toDateString() === t.toDateString()) return 'Heute';
  if (d.toDateString() === y.toDateString()) return 'Gestern';
  return d.toLocaleDateString('de-DE', { weekday: 'long', day: '2-digit', month: 'long' });
};
const fmtAgo = (ts) => {
  if (!ts) return '–'; const s = Date.now() / 1000 - ts;
  if (s < 60) return 'gerade eben'; if (s < 3600) return `vor ${Math.floor(s / 60)} min`;
  if (s < 86400) return `vor ${Math.floor(s / 3600)} h`; return `vor ${Math.floor(s / 86400)} Tagen`;
};
const fmtDur = (a, b) => { if (!b) return 'läuft'; const s = Math.max(1, Math.round(b - a)); return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`; };
const fmtBytes = (b) => { if (!b) return '0 B'; const u = ['B', 'KB', 'MB', 'GB', 'TB']; const i = Math.min(4, Math.floor(Math.log(b) / Math.log(1024))); return `${(b / 1024 ** i).toFixed(i > 1 ? 1 : 0)} ${u[i]}`; };
const fmtUp = (s) => { const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60); return d ? `${d} T ${h} h` : h ? `${h} h ${m} min` : `${m} min`; };

// Meldungen unten/oben: gleiche Meldungen (key) werden zusammengefasst statt gestapelt,
// es stehen nie mehr als 3 (Handy: 2) gleichzeitig da – das Bild bleibt sichtbar.
const toastKeys = new Map();
function toast(html, onclick, ms = 6000, key = '') {
  const box = $('#toasts');
  const old = key && toastKeys.get(key);
  if (old && old.isConnected) {
    old.count = (old.count || 1) + 1;
    old.innerHTML = html + `<span class="toast-n">${old.count}×</span>`;
    clearTimeout(old.timer); old.timer = setTimeout(() => old.remove(), ms);
    return old;
  }
  const t = document.createElement('div'); t.className = 'toast'; t.innerHTML = html;
  t.onclick = () => { if (onclick) onclick(); t.remove(); };
  if (key) { t.dataset.key = key; toastKeys.set(key, t); }
  box.append(t); t.timer = setTimeout(() => t.remove(), ms);
  const max = matchMedia('(max-width: 760px)').matches ? 2 : 3;
  const all = [...box.children];
  all.slice(0, Math.max(0, all.length - max)).forEach((x) => x.remove());
  return t;
}

// ---------------------------------------------------------------- State
try {
  if (new URLSearchParams(location.search).get('app') === 'android' || document.referrer.startsWith('android-app://de.rhineworks.camspire')) localStorage.setItem('camspire_app', 'android');
} catch {}

const state = { cams: [], counts: {}, stats: null, persons: [], page: null, eventsFilter: { camera: '', grp: '', person: '', q: '' }, alarm: null, navSeq: 0 };
const listeners = new Set();
const faceToasted = new Set();
const emit = (msg) => listeners.forEach((fn) => fn(msg));

// ---------------------------------------------------------------- WebSocket
let WS = null, wsTimer = 0;
const wsAlive = () => WS && (WS.readyState === WebSocket.OPEN || WS.readyState === WebSocket.CONNECTING);
function connectWS(now = false) {
  if (now) { clearTimeout(wsTimer); if (WS && WS.readyState === WebSocket.OPEN) return; }
  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/ws`);
  ws.onopen = () => { $('#conn').classList.add('on'); $('#conn span').textContent = 'verbunden'; };
  WS = ws;
  ws.onclose = () => {
    $('#conn').classList.remove('on'); $('#conn span').textContent = 'getrennt';
    if (WS === ws) { clearTimeout(wsTimer); wsTimer = setTimeout(() => { if (!document.hidden) connectWS(); }, 2500); }
  };
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.type === 'counts') state.counts[m.camera] = m.counts;
    if (m.type === 'alarm') { state.alarm = { armed: m.armed, mode: m.mode }; renderArm(); }
    if (m.type === 'ring' && can('live')) { const c = state.cams.find((x) => x.id === m.camera); if (c) openCamera(c, { ring: true }); }
    if (m.type === 'codecs') { const c = state.cams.find((x) => x.id === m.camera); if (c) c.codecs = m.codecs; }
    if (m.type === 'stats') { state.stats = m.stats; const n = m.stats.active_events; const b = $('#nav-active'); b.hidden = !n; b.textContent = n; }
    // Im Verlauf und bei geöffneter Kamera/Ereignis-Ansicht keine Meldungen über das Bild legen
    // (neue Ereignisse erscheinen dort ohnehin in der Leiste bzw. in der Ereignisliste)
    const quiet = state.page === 'history' || !$('#modal').hidden;
    if (m.type === 'event' && m.action === 'new' && m.event.grp !== 'doorbell' && !quiet) {
      const ev = m.event; const cam = state.cams.find((c) => c.id === ev.camera);
      toast(`<span class="c-${ev.grp}">${ICON[ev.grp] || ''}</span><div><b>${esc(LABEL[ev.label] || ev.label)}</b><div style="color:var(--muted);font-size:12px">${esc(cam?.name || ev.camera)} · ${fmtTime(ev.start_ts)}</div></div>`,
        () => (location.hash = '#/events'), 5000, `ev:${ev.camera}:${ev.grp}`);
    }
    if (m.type === 'event' && m.action === 'update' && m.event.sub_label && !faceToasted.has(m.event.id)) {
      faceToasted.add(m.event.id);
      const cam = state.cams.find((c) => c.id === m.event.camera);
      if (!quiet) toast(`${ICON.sparkle}<div><b class="who">${esc(m.event.sub_label)}</b> erkannt<div style="color:var(--muted);font-size:12px">${esc(cam?.name || m.event.camera)}</div></div>`,
        null, 5000, `face:${m.event.sub_label}`);
    }
    emit(m);
  };
}

// ---------------------------------------------------------------- Live-Player (go2rtc)
let VideoRTC = null;
async function loadPlayer() {
  if (VideoRTC) return VideoRTC;
  try {
    const mod = await import('/go2rtc/video-rtc.js');
    VideoRTC = mod.VideoRTC;
    class CamSpireVideo extends VideoRTC {
      oninit() { super.oninit(); this.video.muted = true; this.video.playsInline = true; this.video.controls = false; }
      onconnect() { this.diag = this.diag || []; this.diag.push('verbinde'); return super.onconnect(); }
      onopen() {
        this.diag.push('ws offen');
        const r = super.onopen();
        // Fehlermeldungen von go2rtc mitschreiben (für die Anzeige „warum kein Live-Bild?“)
        this.onmessage.diag = (msg) => { if (msg.type === 'error') this.diag.push(`Fehler: ${String(msg.value).slice(0, 80)}`); else if (msg.type === 'mse') this.diag.push(`MSE ${String(msg.value).slice(0, 40)}`); else if (msg.type === 'webrtc/answer') this.diag.push('WebRTC-Antwort'); };
        return r;
      }
      onclose() { this.diag?.push('ws zu'); return super.onclose(); }
    }
    if (!customElements.get('camspire-video')) customElements.define('camspire-video', CamSpireVideo);
  } catch (e) { console.warn('go2rtc Player nicht verfügbar', e); VideoRTC = false; }
  return VideoRTC;
}

async function playHls(video, url, offset = 0) {
  if (!window.Hls) await new Promise((r) => { const sc = document.createElement('script'); sc.src = '/static/vendor/hls.light.min.js'; sc.onload = r; sc.onerror = r; document.head.append(sc); });
  if (window.Hls && window.Hls.isSupported()) {
    const h = new window.Hls({ startPosition: offset });
    h.loadSource(url); h.attachMedia(video);
    video._hls = h;
  } else { video.src = url; video.addEventListener('loadedmetadata', () => { video.currentTime = offset; }, { once: true }); }
}

function wsUrl(stream) { return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/go2rtc/api/ws?src=${encodeURIComponent(stream)}`; }

const HEVC_OK = (() => {
  try { return !!window.MediaSource && ['hvc1.1.6.L120.90', 'hev1.1.6.L120.90', 'hvc1.1.6.L93.B0'].some((c) => MediaSource.isTypeSupported(`video/mp4; codecs="${c}"`)); }
  catch { return false; }
})();
// Reihenfolge der Versuche: vorgewärmter Schnellstart-Stream (Raster) bzw. Originalstream (Vollbild),
// danach die umgewandelte H.264-Variante
function streamCandidates(cam, big) {
  const native = big ? cam.main_stream : cam.live_stream;
  const h264 = big ? cam.main_stream_h264 : cam.live_stream_h264;
  const codec = (big ? cam.codecs?.main : (cam.codecs?.sub || cam.codecs?.main))?.codec || '';
  const hevcBad = /hevc|h265/i.test(codec) && !HEVC_OK;
  const list = [];
  if (!big && cam.live_fast) list.push(cam.live_fast);
  if (cam.transcode === 'on' || hevcBad) { if (h264) list.push(h264); }
  else { list.push(native); if (h264) list.push(h264); }
  return [...new Set(list.filter(Boolean))];
}

const LIVE_TILES = new Set();
let hiddenAt = 0;
function resumeAll() {
  LIVE_TILES.forEach((t) => t.resume());
  // Nach längerer Pause ist die alte Verbindung auf dem Handy oft „tot“, obwohl sie offen wirkt
  if (WS && Date.now() - hiddenAt > 15000) { const old = WS; WS = null; old.onclose = null; try { old.close(); } catch {} }
  if (!wsAlive()) connectWS(true);
}
// App/Tab im Hintergrund: Live-Bilder sofort stoppen und nach einer Minute auch die Live-Verbindung
// (WebSocket) schließen – Meldungen kommen dann per Push. Spart Akku, Daten und Wärme auf dem Handy.
let wsIdle = 0;
document.addEventListener('visibilitychange', () => {
  clearTimeout(wsIdle);
  if (document.hidden) {
    hiddenAt = Date.now(); LIVE_TILES.forEach((t) => t.suspend());
    wsIdle = setTimeout(() => {
      if (!document.hidden || !WS) return;
      const old = WS; WS = null; clearTimeout(wsTimer); old.onclose = null; try { old.close(); } catch {}
      $('#conn').classList.remove('on');
    }, 60000);
  } else resumeAll();
});
// iOS: Rückkehr aus dem App-Umschalter / bfcache
window.addEventListener('pageshow', (e) => { if (e.persisted) resumeAll(); });
window.addEventListener('online', resumeAll);
// Wechsel WLAN <-> mobile Daten: Live-Kacheln mit passender Qualität neu starten
navigator.connection?.addEventListener?.('change', () => { if (!document.hidden) LIVE_TILES.forEach((t) => t.resume()); });

export function camTile(cam, { big = false, overlay = false } = {}) {
  const el = document.createElement('div');
  el.className = 'cam'; el.dataset.cam = cam.id;
  el.innerHTML = `
    <div class="view-wrap" style="width:100%;height:100%"></div>
    <div class="hud">
      <div class="row"><i class="dot ${cam.stats?.status || ''}"></i><span class="name">${esc(cam.name)}</span>
        <div class="tools">
          ${overlay ? `<button class="ai" title="Erkennungsrahmen, Zonen und Linien einblenden">${ICON.ai}<span>Rahmen</span></button>` : ''}
          ${big ? `<button class="hd" hidden title="Mobile Daten: kleine Qualität – antippen für volle Qualität (HD)">SD</button>` : ''}
          ${big ? '' : `<button class="open" title="Groß anzeigen">${ICON.expand}</button>`}
        </div></div>
      <div class="row counts"></div>
    </div>`;
  const wrap = $('.view-wrap', el);
  let mode = 'live', timer = null, player = null, watchdog = null, posterTimer = null, forceHD = false;
  // Datensparen bei mobilen Daten: Großbild aus dem kleinen Stream (HD per Knopf), im Raster ggf. nur Standbilder
  const hdBtn = $('.hd', el);
  const lowQ = () => big && !forceHD && !!saverNow() && !!cam.live_stream && cam.live_stream !== cam.main_stream;
  if (hdBtn) hdBtn.onclick = (e) => { e.stopPropagation(); forceHD = !forceHD; showLive(); };
  const diag = []; let stills = { ok: 0, err: 0 };
  const still = (w) => `/api/cameras/${cam.id}/frame.jpg?w=${w}&t=${Date.now()}`;
  const showLive = async (attempt = 0) => {
    if (!big && saverNow() === 'stills') { showStill(false, 3000); el.classList.add('saver'); return; }
    el.classList.remove('saver');
    if (hdBtn) { hdBtn.hidden = !(saverNow() && cam.live_stream && cam.live_stream !== cam.main_stream); hdBtn.textContent = forceHD ? 'HD' : 'SD'; hdBtn.classList.toggle('on', forceHD); }
    clearInterval(timer); clearTimeout(watchdog); clearInterval(posterTimer); wrap.innerHTML = ''; el.classList.remove('ready', 'fallback');
    // Sofort ein aktuelles Bild aus der Erkennung zeigen und laufend erneuern, bis das Video da ist
    const poster = document.createElement('img');
    poster.className = 'view poster'; poster.alt = '';
    wrap.append(poster);
    if (attempt === 0) diag.length = 0;
    const refresh = () => { const n = new Image(); n.onload = () => { stills.ok++; poster.src = n.src; poster.style.visibility = ''; }; n.onerror = () => stills.err++; n.src = still(big ? 1280 : 640); };
    refresh(); posterTimer = setInterval(() => { if (!el.classList.contains('ready')) refresh(); }, saverNow() ? 2500 : 1000);
    const P = await loadPlayer();
    if (!P) { showStill(); return; }
    const candidates = streamCandidates(cam, big && !lowQ());
    const stream = candidates[Math.min(attempt, candidates.length - 1)];
    player = document.createElement('camspire-video');
    player.className = 'player';
    player.background = false;
    player.mode = 'webrtc,mse,hls,mjpeg';
    wrap.append(player);
    player.src = wsUrl(stream);
    // Video läuft? (Element entsteht erst, wenn der Player im DOM hängt -> regelmäßig prüfen)
    const started = Date.now();
    timer = setInterval(() => {
      const v = player.video || player.querySelector('video');
      if (v && !v.dataset.styled) { v.style.cssText = 'width:100%;height:100%;object-fit:contain;background:transparent'; v.dataset.styled = 1; }
      if (v && v.readyState >= 2 && v.videoWidth > 0) {
        clearInterval(timer); clearInterval(posterTimer); el.classList.add('ready'); el.classList.remove('fallback');
        return;
      }
      if (document.hidden) return;
      if (Date.now() - started > 6000) {
        // Läuft nach 6 s nichts: nächste Variante probieren, zuletzt laufendes Standbild
        clearInterval(timer);
        diag.push(`${stream}: ${(player.diag || []).join(' → ') || 'keine Verbindung'} · Video ${v ? `${v.readyState}/${v.videoWidth}px` : 'fehlt'}${player.pc ? ` · WebRTC ${player.pc.connectionState}` : ''}`);
        if (attempt + 1 < candidates.length) showLive(attempt + 1);
        else showStill(true);
      }
    }, 250);
  };
  const showStill = (isFallback = false, every = 1500) => {
    clearTimeout(watchdog); clearInterval(posterTimer);
    wrap.innerHTML = `<img class="view" alt="">`;
    const img = $('img', wrap);
    const tick = () => { const n = new Image(); n.onload = () => { stills.ok++; img.src = n.src; }; n.onerror = () => stills.err++; n.src = still(big ? 1280 : 640); };
    tick(); clearInterval(timer); timer = setInterval(tick, every);
    el.classList.toggle('fallback', isFallback);
    if (isFallback) console.warn(`[${cam.id}] kein Live-Video`, diag);
  };
  const showAI = () => {
    clearTimeout(watchdog); clearInterval(posterTimer);
    wrap.innerHTML = `<img class="view" alt="">`;
    const img = $('img', wrap);
    const tick = () => { const n = new Image(); n.onload = () => (img.src = n.src); n.src = `/api/cameras/${cam.id}/latest.jpg?w=${big ? 1600 : 960}&t=${Date.now()}`; };
    tick(); clearInterval(timer); timer = setInterval(tick, big ? 400 : 700);
  };
  if ($('.ai', el)) $('.ai', el).onclick = (e) => { e.stopPropagation(); mode = mode === 'live' ? 'ai' : 'live'; $('.ai', el).classList.toggle('on', mode === 'ai'); mode === 'ai' ? showAI() : showLive(); };
  // Kein Live-Bild: Antippen zeigt, woran es lag (Hilfe bei der Fehlersuche)
  el.addEventListener('click', (e) => {
    if (!el.classList.contains('fallback') || e.target.closest('button')) return;
    e.stopPropagation();
    toast(`<div style="font-size:12px;line-height:1.45"><b>${esc(cam.name)}: kein Live-Video</b><br>${diag.map(esc).join('<br>') || '–'}<br>Standbilder: ${stills.ok} geladen, ${stills.err} Fehler<br>${navigator.userAgent.match(/Chrome\/[\d]+/)?.[0] || ''}</div>`, null, 20000);
  }, true);
  const open = $('.open', el); if (open) open.onclick = (e) => { e.stopPropagation(); openCamera(cam); };
  el.updateCounts = (c = {}) => {
    const parts = ['person', 'vehicle', 'animal'].filter((g) => c[g] > 0).map((g) => `<span class="count c-${g}">${ICON[g]} ${c[g]}</span>`);
    $('.counts', el).innerHTML = parts.join('');
    el.classList.toggle('alert', (c.person || 0) > 0);
  };
  el.updateStatus = (st) => { const d = $('.dot', el); d.className = `dot ${st?.status || ''}`; };
  el.destroy = () => { clearInterval(timer); clearInterval(posterTimer); clearTimeout(watchdog); wrap.innerHTML = ''; LIVE_TILES.delete(el); };
  // App/Tab im Hintergrund: Stream beenden (spart Akku & Daten). Zurück im Vordergrund: sofort neu verbinden.
  // Alles anhalten – auch die Vorschaubilder (posterTimer) und die Rahmen-Ansicht, die sonst im Hintergrund
  // jede Sekunde weiter Bilder geladen hätten
  el.suspend = () => { clearInterval(timer); clearInterval(posterTimer); clearTimeout(watchdog); player?.remove(); player = null; el.classList.remove('ready'); };
  el.resume = () => { if (!el.isConnected) { LIVE_TILES.delete(el); return; } if (mode === 'live') showLive(0); else showAI(); };
  LIVE_TILES.add(el);
  el.updateCounts(state.counts[cam.id] || cam.counts);
  showLive();
  return el;
}

// ---------------------------------------------------------------- Seiten
const pages = {};
let cleanup = null;

// ---------- Live: Raster-Vorlagen und eigenes Raster (pro Gerät gespeichert)
const LAYOUTS = [
  ['auto', 'Automatisch', null],
  ['1x1', '1', { c: 1, r: 1 }], ['2x1', '2 nebeneinander', { c: 2, r: 1 }], ['2x2', '2 × 2', { c: 2, r: 2 }],
  ['3x2', '3 × 2', { c: 3, r: 2 }], ['3x3', '3 × 3', { c: 3, r: 3 }], ['4x3', '4 × 3', { c: 4, r: 3 }], ['4x4', '4 × 4', { c: 4, r: 4 }],
  ['1+2', '1 groß + 2', { c: 3, r: 2, big: [2, 2] }], ['1+3', '1 groß + 3', { c: 4, r: 3, big: [3, 3] }],
  ['1+5', '1 groß + 5', { c: 3, r: 3, big: [2, 2] }], ['1+7', '1 groß + 7', { c: 4, r: 4, big: [3, 3] }],
  ['2+4', '2 groß + 4', { c: 4, r: 3, big: [2, 2], big2: true }],
  ['custom', 'Eigenes Raster', null],
];
const LV_KEY = 'cs-live-layout';
function liveCfg() {
  let v = {};
  try { v = JSON.parse(localStorage.getItem(LV_KEY) || '{}'); } catch {}
  return { layout: 'auto', cols: 3, rows: 2, bigW: 1, bigH: 1, fill: false, order: [], hidden: [], ...v };
}
function saveLiveCfg(c) { try { localStorage.setItem(LV_KEY, JSON.stringify(c)); } catch {} }
function layoutSpec(cfg) {
  if (cfg.layout === 'custom') return { c: cfg.cols, r: cfg.rows, big: cfg.bigW > 1 || cfg.bigH > 1 ? [Math.min(cfg.bigW, cfg.cols), Math.min(cfg.bigH, cfg.rows)] : null };
  return LAYOUTS.find(([k]) => k === cfg.layout)?.[2] || null;
}
// Kleine Vorschau-Grafik einer Vorlage
function layoutIcon(spec) {
  if (!spec) return '<svg viewBox="0 0 24 18" class="lv-ic"><rect x="1" y="1" width="22" height="16" rx="2"/><path d="M8 6h8M8 9h8M8 12h5" /></svg>';
  const { c, r, big, big2 } = spec, W = 22 / c, Hh = 16 / r, cells = [];
  const occ = Array.from({ length: r }, () => Array(c).fill(false));
  const place = (w, h) => { for (let y = 0; y <= r - h; y++) for (let x = 0; x <= c - w; x++) {
    let ok = true; for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) if (occ[yy][xx]) ok = false;
    if (ok) { for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) occ[yy][xx] = true; cells.push([x, y, w, h]); return true; } } return false; };
  if (big) { place(big[0], big[1]); if (big2) place(big[0], big[1]); }
  while (place(1, 1)) ;
  return `<svg viewBox="0 0 24 18" class="lv-ic">${cells.map(([x, y, w, h]) => `<rect x="${1 + x * W + .4}" y="${1 + y * Hh + .4}" width="${w * W - .8}" height="${h * Hh - .8}" rx="1"/>`).join('')}</svg>`;
}

pages.live = async () => {
  const cfg = liveCfg();
  main.innerHTML = `<div class="page-head"><h1>Live</h1><span class="sub" id="lv-sub"></span><span class="spacer"></span>
      <div class="lv-menu-wrap"><button class="btn small" id="lv-btn" title="Raster wählen">${layoutIcon(layoutSpec(cfg))}<span class="hide-sm">Raster</span></button>
      <div class="lv-menu" id="lv-menu" hidden></div></div></div>
    <div class="grid-live" id="lv-grid"></div>`;
  const grid = $('#lv-grid');
  if (!state.cams.length) { grid.innerHTML = `<div class="empty">${ICON.empty}Noch keine Kamera eingerichtet.<div style="margin-top:14px"><a class="btn primary" href="#/settings">Kamera hinzufügen</a></div></div>`; $('#lv-btn').hidden = true; return; }
  let tiles = [], arrange = false;
  const ordered = () => {
    const ids = state.cams.map((c) => c.id);
    const o = cfg.order.filter((id) => ids.includes(id));
    return [...o, ...ids.filter((id) => !o.includes(id))].map((id) => state.cams.find((c) => c.id === id));
  };
  const build = () => {
    tiles.forEach((t) => t.destroy());
    grid.innerHTML = '';
    const cams = ordered().filter((c) => arrange || !cfg.hidden.includes(c.id));
    tiles = cams.map((c, i) => {
      const t = camTile(c); t.classList.toggle('lv-hidden', cfg.hidden.includes(c.id));
      if (arrange) {
        const bar = document.createElement('div'); bar.className = 'lv-arr';
        bar.innerHTML = `<button data-a="left" title="nach vorn" ${i === 0 ? 'disabled' : ''}>◀</button>
          <button data-a="hide" title="${cfg.hidden.includes(c.id) ? 'einblenden' : 'ausblenden'}">${cfg.hidden.includes(c.id) ? '👁 einblenden' : '✕ ausblenden'}</button>
          <button data-a="right" title="nach hinten" ${i === cams.length - 1 ? 'disabled' : ''}>▶</button>`;
        bar.onclick = (e) => {
          const a = e.target.closest('button')?.dataset.a; if (!a) return;
          e.stopPropagation();
          const ids = ordered().map((x) => x.id), k = ids.indexOf(c.id);
          if (a === 'left' && k > 0) [ids[k - 1], ids[k]] = [ids[k], ids[k - 1]];
          if (a === 'right' && k < ids.length - 1) [ids[k + 1], ids[k]] = [ids[k], ids[k + 1]];
          if (a === 'hide') cfg.hidden = cfg.hidden.includes(c.id) ? cfg.hidden.filter((x) => x !== c.id) : [...cfg.hidden, c.id];
          cfg.order = ids; saveLiveCfg(cfg); build();
        };
        t.append(bar);
      }
      t.style.order = i;
      grid.append(t); return t;
    });
    const shown = state.cams.length - cfg.hidden.filter((id) => state.cams.some((c) => c.id === id)).length;
    $('#lv-sub').textContent = shown === state.cams.length ? `${state.cams.length} Kameras` : `${shown} von ${state.cams.length} Kameras`;
    fit();
  };
  // Drag & Drop: Kachel auf eine andere ziehen tauscht die beiden Plätze (Maus: ziehen, Touch: lange drücken).
  // Die Reihenfolge wird nur über CSS „order“ geändert – die Streams laufen dabei ungestört weiter.
  let drag = null, noClick = false;
  const tileAt = (x, y) => document.elementsFromPoint(x, y).map((n) => n.closest?.('#lv-grid > .cam')).find((n) => n && n !== drag?.t) || null;
  const autoScroll = (y) => {
    const sc = innerWidth <= 860 ? document.scrollingElement : main, edge = 70;
    if (y < edge) sc.scrollBy(0, -14); else if (y > innerHeight - edge) sc.scrollBy(0, 14);
  };
  const startDrag = () => {
    if (!drag) return;
    drag.on = true;
    const r = drag.t.getBoundingClientRect();
    drag.ox = r.left; drag.oy = r.top;
    drag.t.classList.add('lv-drag'); grid.classList.add('lv-dragging');
    navigator.vibrate?.(15);
  };
  const endDrag = (drop) => {
    if (!drag) return;
    clearTimeout(drag.timer);
    const { t, on, target } = drag;
    drag = null;
    grid.classList.remove('lv-dragging');
    grid.querySelectorAll('.lv-target').forEach((n) => n.classList.remove('lv-target'));
    if (!on) return;
    noClick = true; setTimeout(() => { noClick = false; }, 250);
    t.classList.remove('lv-drag');
    if (!drop || !target) { t.style.transform = ''; return; }
    // FLIP: alte Positionen merken, tauschen, sanft an den neuen Platz gleiten lassen
    const before = new Map(tiles.map((x) => [x, x.getBoundingClientRect()]));
    const ids = ordered().map((x) => x.id), a = ids.indexOf(t.dataset.cam), b = ids.indexOf(target.dataset.cam);
    [ids[a], ids[b]] = [ids[b], ids[a]];
    cfg.order = ids; saveLiveCfg(cfg);
    const ia = tiles.indexOf(t), ib = tiles.indexOf(target);
    [tiles[ia], tiles[ib]] = [tiles[ib], tiles[ia]];
    tiles.forEach((x, i) => { x.style.order = i; });
    t.style.transform = '';
    fit();
    tiles.forEach((x) => {
      const o = before.get(x), n = x.getBoundingClientRect();
      if (!o || !n.width) return;
      x.style.transition = 'none';
      x.style.transformOrigin = 'top left';
      x.style.transform = `translate(${o.left - n.left}px, ${o.top - n.top}px) scale(${o.width / n.width}, ${o.height / n.height})`;
    });
    requestAnimationFrame(() => requestAnimationFrame(() => tiles.forEach((x) => {
      x.style.transition = 'transform .28s cubic-bezier(.2,.8,.2,1)'; x.style.transform = '';
      setTimeout(() => { x.style.transition = ''; x.style.transformOrigin = ''; }, 320);
    })));
  };
  grid.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || tiles.length < 2) return;
    const t = e.target.closest('#lv-grid > .cam');
    if (!t || e.target.closest('button, a, input, .lv-arr')) return;
    const touch = e.pointerType !== 'mouse';
    drag = { t, x0: e.clientX, y0: e.clientY, on: false, touch, target: null, timer: touch ? setTimeout(startDrag, 380) : null };
  });
  const onMove = (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
    if (!drag.on) {
      if (drag.touch) { if (Math.hypot(dx, dy) > 10) endDrag(false); return; }   // Finger bewegt sich: scrollen
      if (Math.hypot(dx, dy) < 8) return;
      startDrag();
    }
    drag.t.style.transform = `translate(${dx}px, ${dy}px) scale(.96)`;
    const tg = tileAt(e.clientX, e.clientY);
    if (tg !== drag.target) {
      drag.target?.classList.remove('lv-target');
      drag.target = tg; tg?.classList.add('lv-target');
    }
    autoScroll(e.clientY);
  };
  addEventListener('pointermove', onMove);
  const onUp = () => endDrag(true), onCancel = () => endDrag(false);
  addEventListener('pointerup', onUp);
  addEventListener('pointercancel', onCancel);
  // Während des Ziehens am Handy nicht scrollen, kein Kontextmenü beim langen Drücken, kein Klick danach
  grid.addEventListener('touchmove', (e) => { if (drag?.on) e.preventDefault(); }, { passive: false });
  grid.addEventListener('contextmenu', (e) => { if (drag) e.preventDefault(); });
  grid.addEventListener('click', (e) => { if (noClick) { e.stopPropagation(); e.preventDefault(); } }, true);
  const onKey = (e) => { if (e.key === 'Escape') endDrag(false); };
  addEventListener('keydown', onKey);
  // Größe: Raster auf die freie Fläche einpassen
  const fit = () => {
    if (!grid.isConnected) return;
    const spec = layoutSpec(cfg), n = tiles.length, gap = 12;
    const mobile = innerWidth <= 860;
    const W = grid.clientWidth;
    const navH = mobile ? ($('.nav')?.getBoundingClientRect().height || 70) : 0;
    const padB = parseFloat(getComputedStyle(main).paddingBottom) || 0;
    const H = Math.max(240, innerHeight - grid.getBoundingClientRect().top - (mobile ? Math.max(padB, navH + 16) : padB) - 2);
    grid.classList.toggle('fill', cfg.fill);
    tiles.forEach((t) => { t.style.gridColumn = ''; t.style.gridRow = ''; });
    if (!spec) {
      // Automatisch: Spalten/Reihen so wählen, dass die Bilder (16:9) am größten werden – das Raster füllt dabei
      // immer die ganze Breite und Höhe; bei vielen Kameras wird gescrollt statt winzig zu werden.
      let best = { a: 0, c: 1, r: n };
      for (let c = 1; c <= Math.max(1, n); c++) {
        const r = Math.ceil(n / c);
        const cw = (W - gap * (c - 1)) / c, ch = (H - gap * (r - 1)) / r;
        const iw = Math.min(cw, ch * 16 / 9);
        if (iw > best.a + 1) best = { a: iw, c, r };
      }
      let { c, r } = best;
      const minW = mobile ? W : 300;
      if (best.a < minW) { c = Math.max(1, Math.floor((W + gap) / (minW + gap))); r = Math.ceil(n / c); }
      const rowH = Math.max(mobile ? 0 : 170, (H - gap * (r - 1)) / r);
      grid.className = `grid-live lv-fixed lv-auto${cfg.fill ? ' fill' : ''}`;
      grid.style.gridTemplateColumns = `repeat(${c}, minmax(0, 1fr))`;
      grid.style.gridAutoRows = mobile ? '' : `${Math.floor(Math.min(rowH, ((W - gap * (c - 1)) / c) * 9 / 16 * 1.6))}px`;
      if (mobile) grid.classList.remove('lv-fixed');
      // letzte, unvollständige Reihe mittig
      const rest = n % c;
      if (rest && !mobile) {
        const off = c - rest;
        tiles.slice(n - rest).forEach((t, i) => { if (off % 2 === 0) t.style.gridColumn = `${off / 2 + 1 + i}`; });
      }
      return;
    }
    let { c, r } = spec;
    if (mobile && c > 2) { c = 2; }                      // Handy: höchstens 2 Spalten
    const rows = Math.max(r, Math.ceil(n / c));
    const rowH = Math.max(mobile ? 120 : 150, (H - gap * (r - 1)) / r);
    grid.className = `grid-live lv-fixed${cfg.fill ? ' fill' : ''}`;
    grid.style.gridTemplateColumns = `repeat(${c}, minmax(0, 1fr))`;
    grid.style.gridAutoRows = `${Math.floor(rowH)}px`;
    if (spec.big && !mobile) {
      const [bw, bh] = spec.big;
      const span = (t) => { t.style.gridColumn = `span ${Math.min(bw, c)}`; t.style.gridRow = `span ${Math.min(bh, rows)}`; };
      if (tiles[0]) span(tiles[0]);
      if (spec.big2 && tiles[1]) span(tiles[1]);
    }
  };
  // Menü
  const menu = $('#lv-menu');
  const renderMenu = () => {
    const spec = layoutSpec(cfg);
    menu.innerHTML = `<div class="lv-grid">${LAYOUTS.filter(([k]) => k !== 'custom').map(([k, n, sp]) => `<button class="lv-opt ${cfg.layout === k ? 'on' : ''}" data-k="${k}" title="${n}">${layoutIcon(sp)}<span>${n}</span></button>`).join('')}</div>
      <div class="lv-sec"><button class="lv-opt wide ${cfg.layout === 'custom' ? 'on' : ''}" data-k="custom">${layoutIcon(layoutSpec({ ...cfg, layout: 'custom' }))}<span>Eigenes Raster</span></button>
        <div class="lv-custom" ${cfg.layout === 'custom' ? '' : 'hidden'}>
          ${[['cols', 'Spalten', 1, 6], ['rows', 'Reihen', 1, 6], ['bigW', 'Große Kachel – Breite', 1, 6], ['bigH', 'Große Kachel – Höhe', 1, 6]].map(([k, l, lo, hi]) => `
            <div class="lv-step"><span>${l}</span><button data-s="${k}" data-d="-1" ${cfg[k] <= lo ? 'disabled' : ''}>−</button><b>${cfg[k]}</b><button data-s="${k}" data-d="1" ${cfg[k] >= hi ? 'disabled' : ''}>+</button></div>`).join('')}
        </div></div>
      <div class="lv-sec">
        <label class="lv-row"><span>Bild füllt die Kachel</span><button type="button" class="switch ${cfg.fill ? 'on' : ''}" id="lv-fill"></button></label>
        <p class="lv-tip">Tipp: Kameras einfach per Drag &amp; Drop auf einen anderen Platz ziehen – am Handy lange drücken und ziehen.</p>
        <button class="btn small" id="lv-arrange">${arrange ? '✓ Fertig' : '⇄ Kameras anordnen / ausblenden'}</button>
        ${cfg.hidden.length || cfg.order.length ? '<button class="btn small" id="lv-reset">Reihenfolge zurücksetzen</button>' : ''}
      </div>`;
    void spec;
  };
  menu.onclick = (e) => {
    e.stopPropagation();
    const o = e.target.closest('.lv-opt'), st = e.target.closest('[data-s]');
    if (o) { cfg.layout = o.dataset.k; }
    else if (st) { const k = st.dataset.s; cfg[k] = Math.max(1, Math.min(6, cfg[k] + Number(st.dataset.d))); }
    else if (e.target.closest('#lv-fill')) cfg.fill = !cfg.fill;
    else if (e.target.closest('#lv-arrange')) { arrange = !arrange; menu.hidden = true; build(); renderMenu(); return; }
    else if (e.target.closest('#lv-reset')) { cfg.order = []; cfg.hidden = []; build(); }
    else return;
    saveLiveCfg(cfg); renderMenu(); $('#lv-btn').innerHTML = `${layoutIcon(layoutSpec(cfg))}<span class="hide-sm">Raster</span>`; fit();
  };
  $('#lv-btn').onclick = (e) => { e.stopPropagation(); renderMenu(); menu.hidden = !menu.hidden; };
  const close = () => { menu.hidden = true; };
  document.addEventListener('click', close);
  addEventListener('resize', fit);
  const ro = new ResizeObserver(() => fit()); ro.observe(main);
  build();
  const fn = (m) => {
    if (m.type === 'counts') tiles.find((t) => t.dataset.cam === m.camera)?.updateCounts(m.counts);
    if (m.type === 'stats') tiles.forEach((t) => t.updateStatus(m.stats.cameras[t.dataset.cam]));
  };
  listeners.add(fn);
  return () => {
    listeners.delete(fn); tiles.forEach((t) => t.destroy()); document.removeEventListener('click', close); removeEventListener('resize', fit); ro.disconnect();
    removeEventListener('pointermove', onMove); removeEventListener('pointerup', onUp); removeEventListener('pointercancel', onCancel); removeEventListener('keydown', onKey);
  };
};

let chimeCtx = null;
function chime() {
  try {
    chimeCtx ||= new (window.AudioContext || window.webkitAudioContext)();
    const t0 = chimeCtx.currentTime;
    [[659, 0], [523, 0.45]].forEach(([f, d]) => {
      const o = chimeCtx.createOscillator(), g = chimeCtx.createGain();
      o.type = 'sine'; o.frequency.value = f; o.connect(g); g.connect(chimeCtx.destination);
      g.gain.setValueAtTime(0.0001, t0 + d); g.gain.exponentialRampToValueAtTime(0.3, t0 + d + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 1.1);
      o.start(t0 + d); o.stop(t0 + d + 1.2);
    });
  } catch {}
  try { navigator.vibrate?.([300, 120, 300]); } catch {}
}

async function openCamera(cam, { ring = false } = {}) {
  const card = openModal(`
    ${ring ? `<div class="ring-banner">${ICON.doorbell}<b>Es klingelt</b><span>${esc(cam.name)} · ${fmtTime(Date.now() / 1000)}</span></div>` : ''}
    <div class="m-head"><h2>${esc(cam.name)}</h2><span class="spacer"></span>
      ${can('settings') ? '<button class="btn small" id="cam-edit">Einstellungen</button>' : ''}
      ${can('detect_toggle') ? `<span style="color:var(--muted)">Erkennung</span><button class="switch ${cam.stats?.enabled !== false ? 'on' : ''}" id="det"></button>` : ''}
      <button class="btn icon" data-close>${ICON.close}</button></div>
    <div class="m-body"><div class="cam-big"><div id="tile"></div>${cam.ptz && can('ptz') ? '<div class="ptz" id="ptz"></div>' : ''}</div>
      <h3 style="margin:0;font-size:15px">Letzte Ereignisse</h3><div class="grid-events" id="cam-ev"></div></div>`, true);
  card.classList.toggle('ringing', ring);
  if (ring) chime();
  const tile = camTile(cam, { big: true, overlay: true }); $('#tile', card).append(tile);
  if ($('#cam-edit', card)) $('#cam-edit', card).onclick = () => { state.editCam = cam.id; closeModal(); location.hash = '#/settings'; };
  if ($('#det', card)) $('#det', card).onclick = async (e) => {
    const b = e.currentTarget, on = !b.classList.contains('on');   // vor dem await merken: danach ist currentTarget leer
    await api(`/api/cameras/${cam.id}/detect`, { method: 'POST', json: { enabled: on } });
    b.classList.toggle('on', on);
  };
  const stopPtz = $('#ptz', card) ? ptzPanel($('#ptz', card), cam) : null;
  const evs = can('events') ? await api(`/api/events?camera=${cam.id}&limit=12`) : [];
  renderEventCards($('#cam-ev', card), evs, false);
  const fn = (m) => { if (m.type === 'counts' && m.camera === cam.id) tile.updateCounts(m.counts); };
  listeners.add(fn);
  card.onclose = () => { listeners.delete(fn); tile.destroy(); stopPtz?.(); };
}

// ---------- PTZ-Steuerung (gedrückt halten = bewegen, loslassen = stopp)
function ptzPanel(el, cam) {
  const base = `/api/cameras/${cam.id}/ptz`;
  el.innerHTML = `
    <div class="ptz-pad">
      <button data-v="0,1,0" class="up" title="Hoch">${ICON.arrow}</button>
      <button data-v="-1,0,0" class="left" title="Links">${ICON.arrow}</button>
      <button class="home" id="ptz-home" title="Ausgangsposition">${ICON.home}</button>
      <button data-v="1,0,0" class="right" title="Rechts">${ICON.arrow}</button>
      <button data-v="0,-1,0" class="down" title="Runter">${ICON.arrow}</button>
    </div>
    <div class="ptz-zoom"><button data-v="0,0,1" title="Zoom +">+</button><button data-v="0,0,-1" title="Zoom −">−</button></div>
    <div class="ptz-side">
      <select id="ptz-pre"><option value="">Preset …</option></select>
      <div class="ptz-row"><button class="btn small" id="ptz-save" title="Aktuelle Position als Preset speichern">${ICON.plus} Preset</button>
        <button class="btn small ${cam.autotrack ? 'on' : ''}" id="ptz-track" title="Erkannte Personen automatisch verfolgen">${ICON.target} Verfolgen</button></div>
      <div class="ptz-speed"><span>Tempo</span><input type="range" min="0.1" max="1" step="0.1" value="0.5" id="ptz-sp"></div>
      <div class="ptz-msg" id="ptz-msg"></div>
    </div>`;
  const msg = (t, bad = false) => { const m = $('#ptz-msg', el); m.textContent = t || ''; m.classList.toggle('bad', bad); };
  let presets = [], home = '';
  const fill = () => {
    $('#ptz-pre', el).innerHTML = '<option value="">Preset …</option>' + presets.map((p) => `<option value="${esc(p.token)}">${esc(p.name)}${p.token === home ? ' (Start)' : ''}</option>`).join('');
  };
  api(base).then((st) => {
    presets = st.presets || []; home = st.home_preset || ''; fill();
    $('#ptz-track', el).classList.toggle('on', !!st.autotrack);
    if (st.error) msg(st.error, true);
    $('#ptz-home', el).hidden = !home;
  }).catch((e) => msg(e.message, true));
  // Verfolgen-Status anzeigen (womit gerade verfolgt wird)
  const poll = setInterval(async () => {
    if (!el.isConnected) { clearInterval(poll); return; }
    if (document.hidden) return;
    try {
      const st = await api(base);
      if (st.error) return msg(st.error, true);
      msg(st.tracking ? `● Verfolgt ${st.source === 'Bewegung' ? 'per Bewegung' : 'erkanntes Objekt'}` : (st.notice || ''));
    } catch { /* still */ }
  }, 2000);
  let moving = null, repeat = null;
  const speed = () => Number($('#ptz-sp', el).value);
  const send = (v) => api(`${base}/move`, { method: 'POST', json: { pan: v[0] * speed(), tilt: v[1] * speed(), zoom: v[2] * speed() } }).then(() => msg('')).catch((e) => msg(e.message, true));
  const stop = () => {
    if (!moving) return; moving = null; clearInterval(repeat);
    api(`${base}/stop`, { method: 'POST' }).catch((e) => msg(e.message, true));
    $$('[data-v]', el).forEach((b) => b.classList.remove('on'));
  };
  $$('[data-v]', el).forEach((b) => {
    b.onpointerdown = (e) => {
      e.preventDefault(); b.setPointerCapture(e.pointerId);
      moving = b.dataset.v.split(',').map(Number); b.classList.add('on'); send(moving);
      clearInterval(repeat); repeat = setInterval(() => moving && send(moving), 1500);   // hält die Bewegung am Leben
    };
    b.onpointerup = b.onpointercancel = b.onlostpointercapture = stop;
    b.oncontextmenu = (e) => e.preventDefault();
  });
  $('#ptz-pre', el).onchange = (e) => { const t = e.target.value; if (t) api(`${base}/goto`, { method: 'POST', json: { token: t } }).then(() => msg('')).catch((x) => msg(x.message, true)); };
  $('#ptz-home', el).onclick = () => home && api(`${base}/goto`, { method: 'POST', json: { token: home } }).catch((x) => msg(x.message, true));
  $('#ptz-save', el).onclick = async () => {
    const n = prompt('Name für diese Position (z. B. Einfahrt, Haustür)'); if (!n) return;
    try { const r = await api(`${base}/presets`, { method: 'POST', json: { name: n } }); presets = r.presets; fill(); toast(`Preset „${esc(n)}“ gespeichert`); } catch (x) { msg(x.message, true); }
  };
  $('#ptz-track', el).onclick = async (e) => {
    const b = e.currentTarget, on = !b.classList.contains('on');   // vor dem await merken: danach ist currentTarget leer
    try { await api(`${base}/autotrack`, { method: 'POST', json: { enabled: on } }); b.classList.toggle('on', on); msg(''); cam.autotrack = on; toast(on ? 'Automatisches Verfolgen an' : 'Automatisches Verfolgen aus'); } catch (x) { msg(x.message, true); }
  };
  return () => { stop(); clearInterval(repeat); };
}

// ---------- Ereignisse
function eventCard(ev) {
  const el = document.createElement('div'); el.className = 'ev' + (ev.ai_check === 'no' ? ' ai-no' : ''); el.dataset.id = ev.id;
  const cam = state.cams.find((c) => c.id === ev.camera);
  const thumb = ev.thumb_url || `/api/cameras/${ev.camera}/latest.jpg?boxes=0&w=320`;
  el.innerHTML = `
    <div class="thumb"><img loading="lazy" src="${thumb}" alt="">
      <span class="tag count c-${ev.grp}">${ICON[ev.grp] || ''} ${esc(LABEL[ev.label] || ev.label)}</span>
      ${ev.active ? '<span class="live">LIVE</span>' : ''}
      ${ev.ai_check === 'no' ? '<span class="ai-tag" title="Die KI-Prüfung hat im Bildausschnitt nichts erkannt">KI: Fehlalarm?</span>'
        : ev.ai_check === 'other' ? `<span class="ai-tag" title="Von der KI-Prüfung korrigiert">KI: ${esc(ev.ai_seen || '')}</span>` : ''}
      ${ev.protected ? `<span class="prot" title="Geschützt – wird nicht automatisch gelöscht">${ICON.lock}</span>` : ''}
      ${ev.face_thumb_url ? `<img class="face" src="${ev.face_thumb_url}" alt="">` : ''}</div>
    <div class="body">
      <div class="title">${ev.sub_label ? `<span class="${ev.grp === 'sound' || ev.grp === 'tamper' ? '' : 'who'}">${esc(ev.sub_label)}</span>` : esc(LABEL[ev.label] || ev.label)}
        <span style="color:var(--muted);font-weight:400;font-size:12px;margin-left:auto">${Math.round((ev.top_score || 0) * 100)}%</span></div>
      <div class="meta"><span>${esc(cam?.name || ev.camera)}</span><span>${fmtTime(ev.start_ts)}</span><span>${fmtDur(ev.start_ts, ev.end_ts)}</span>
        ${ev.plate ? `<span class="pill plate">${esc(ev.plate)}</span>` : ''}
        ${(ev.zones || []).map((z) => `<span class="pill">${esc(z)}</span>`).join('')}
        ${(ev.alerts || []).map((a) => `<span class="pill alert">${a.kind === 'line' ? '↦ ' : '⏳ '}${esc(a.name)}</span>`).join('')}
        ${ev.match !== undefined && ev.match < 1 ? `<span class="pill match">${Math.round(ev.match * 100)}</span>` : ''}</div>
      ${ev.description ? `<div class="desc">${ICON.sparkle}<span>${esc(ev.description)}</span></div>` : ''}
    </div>`;
  el.onclick = () => openEvent(ev.id);
  return el;
}

function renderEventCards(container, evs, withDays = true, append = false) {
  if (!append) container.innerHTML = '';
  if (!evs.length && !append) { container.innerHTML = `<div class="empty">${ICON.empty}Noch keine Ereignisse</div>`; return; }
  let last = append ? container.dataset.lastDay : null;
  for (const ev of evs) {
    const d = fmtDay(ev.start_ts);
    if (withDays && d !== last) { const h = document.createElement('div'); h.className = 'day'; h.textContent = d; container.append(h); last = d; }
    container.append(eventCard(ev));
  }
  container.dataset.lastDay = last || '';
}

pages.events = async () => {
  const f = state.eventsFilter;
  main.innerHTML = `
    <div class="page-head"><h1>Ereignisse</h1><span class="spacer"></span>
      ${state.me?.is_admin || !state.me?.cameras ? `<button class="btn small" id="f-sum" title="Tag im Überblick">${ICON.film}<span>Tag im Überblick</span><span class="sm-only">Überblick</span></button>` : ''}</div>
    <form class="searchbar" id="f-search">${ICON.search}<input type="search" id="f-q" placeholder="Suchen: „roter Transporter“, „Person mit Rucksack“, Name oder Kennzeichen" enterkeyhint="search" autocomplete="off">
      <button class="btn small" type="button" id="f-qx" hidden>${ICON.close}</button></form>
    <div class="filters">
      <select id="f-cam"><option value="">Alle Kameras</option>${state.cams.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select>
      <div class="chips" id="f-grp">${['', 'person', 'vehicle', 'animal', 'package', 'doorbell', 'sound', 'tamper'].filter((g) => !['package', 'doorbell', 'sound'].includes(g) || state.cams.some((c) => (g === 'doorbell' ? c.doorbell : g === 'sound' ? c.sounds?.length : c.packages?.length))).map((g) => `<span class="chip ${f.grp === g ? 'on' : ''}" data-g="${g}">${g ? ICON[g] + GROUP[g] : 'Alle'}</span>`).join('')}
        <span class="chip ${f.protected ? 'on' : ''}" id="f-prot">${ICON.lock}Geschützt</span></div>
      <select id="f-person"><option value="">Alle Gesichter</option><option value="__known__">Nur bekannte</option><option value="__unknown__">Nur unbekannte</option>
        ${state.persons.map((p) => `<option value="${esc(p.name)}">${esc(p.name)}</option>`).join('')}</select>
    </div>
    <div class="grid-events" id="evs"><div class="empty">Lade Ereignisse …</div></div>
    <div style="text-align:center;margin-top:20px"><button class="btn" id="more" hidden>Ältere laden</button></div>`;
  $('#f-cam').value = f.camera; $('#f-person').value = f.person; $('#f-q').value = f.q;
  const grid = $('#evs'), moreBtn = $('#more'), qx = $('#f-qx'); let oldest = null;
  const q = () => new URLSearchParams(Object.entries({ camera: f.camera, grp: f.grp, person: f.person, protected: f.protected ? 1 : '', limit: 60 }).filter(([, v]) => v)).toString();
  $('#f-prot').onclick = () => { f.protected = !f.protected; $('#f-prot').classList.toggle('on', f.protected); load(); };
  const load = async (more = false) => {
    qx.hidden = !f.q;
    if (f.q) {
      grid.innerHTML = '<div class="empty">Suche läuft …</div>';
      const r = await api(`/api/search?${new URLSearchParams(Object.entries({ q: f.q, camera: f.camera, grp: f.grp, limit: 120 }).filter(([, v]) => v))}`);
      let evs = r.results;
      if (f.person && !f.person.startsWith('__')) evs = evs.filter((e) => e.sub_label === f.person);
      grid.innerHTML = '';
      const head = document.createElement('div'); head.className = 'day';
      head.textContent = evs.length ? `${evs.length} Treffer für „${f.q}“${r.enabled ? ' – die besten zuerst' : ''}` : '';
      if (evs.length) grid.append(head);
      if (!evs.length) grid.innerHTML = `<div class="empty">${ICON.empty}Nichts gefunden${r.enabled ? '' : ' – die Bildsuche ist nicht aktiv (Einstellungen → Erkennung), gesucht wurde nur nach Namen und Kennzeichen'}</div>`;
      evs.forEach((ev) => grid.append(eventCard(ev)));
      moreBtn.hidden = true;
      return;
    }
    const evs = await api(`/api/events?${q()}${more && oldest ? `&before=${oldest}` : ''}`);
    renderEventCards(grid, evs, true, more);
    if (evs.length) oldest = evs[evs.length - 1].start_ts;
    moreBtn.hidden = evs.length < 60;
  };
  $('#f-search').onsubmit = (e) => { e.preventDefault(); f.q = $('#f-q').value.trim(); $('#f-q').blur(); load(); };
  $('#f-q').oninput = (e) => { if (!e.target.value && f.q) { f.q = ''; load(); } };
  $('#f-qx').onclick = () => { f.q = ''; $('#f-q').value = ''; load(); };
  $('#f-cam').onchange = (e) => { f.camera = e.target.value; load(); };
  $('#f-person').onchange = (e) => { f.person = e.target.value; load(); };
  $$('#f-grp .chip').forEach((c) => (c.onclick = () => { f.grp = c.dataset.g; $$('#f-grp .chip').forEach((x) => x.classList.toggle('on', x === c)); load(); }));
  $('#more').onclick = () => load(true);
  if ($('#f-sum')) $('#f-sum').onclick = () => openSummaries();
  await load();
  const matches = (ev) => !f.q && !f.protected && (!f.camera || ev.camera === f.camera) && (!f.grp || ev.grp === f.grp) && (!f.person || f.person.startsWith('__') || ev.sub_label === f.person);
  const fn = (m) => {
    if (m.type !== 'event') return;
    const ev = m.event;
    const existing = grid.querySelector(`.ev[data-id="${ev.id}"]`);
    if (m.action === 'new' && matches(ev) && !existing) {
      $('.empty', grid)?.remove();
      const card = eventCard({ ...ev, active: true });
      const firstDay = grid.querySelector('.day');
      if (firstDay && firstDay.textContent === 'Heute') firstDay.after(card);
      else { const h = document.createElement('div'); h.className = 'day'; h.textContent = 'Heute'; grid.prepend(h, card); }
    } else if (existing) {
      const fresh = eventCard({ ...ev, active: m.action !== 'end', thumb_url: ev.thumb ? `/media/${ev.thumb}` : null, face_thumb_url: ev.face_thumb ? `/media/${ev.face_thumb}` : null });
      existing.replaceWith(fresh);
    }
  };
  listeners.add(fn);
  return () => listeners.delete(fn);
};

async function openEvent(id) {
  const ev = await api(`/api/events/${id}`);
  const cam = state.cams.find((c) => c.id === ev.camera);
  const media = ev.clip
    ? `<video class="m-media" id="evvideo" ${ev.clip.hls ? '' : `src="${ev.clip.url}#t=${ev.clip.offset.toFixed(1)}"`} controls autoplay muted playsinline poster="${ev.snapshot_url || ''}"></video>`
    : ev.snapshot_url ? `<img class="m-media" src="${ev.snapshot_url}">`
    : `<img class="m-media" id="livefeed" src="/api/cameras/${ev.camera}/latest.jpg?w=1280">`;
  const faceBlock = ev.grp === 'person' && state.facesEnabled && can('events_manage') ? `
    <div class="card" style="padding:14px">
      <h3>Gesicht</h3>
      ${ev.face_thumb_url ? `<img src="${ev.face_thumb_url}" style="width:96px;border-radius:14px;display:block;margin-bottom:10px">` : '<div style="color:var(--muted);margin-bottom:10px">Kein Gesicht erfasst</div>'}
      ${ev.face_thumb_url ? `
      <div style="display:flex;flex-direction:column;gap:8px">
        <label style="color:var(--muted);font-size:12px">${ev.sub_label ? 'Falsch erkannt? Korrigieren:' : 'Wer ist das?'}</label>
        <input type="text" id="who" placeholder="Name eingeben oder auswählen" value="${esc(ev.sub_label || '')}">
        <div style="display:flex;gap:8px"><button class="btn primary small" id="who-save">Speichern & lernen</button>
        ${ev.sub_label ? '<button class="btn small" id="who-none">Niemand davon</button>' : ''}</div>
      </div>` : ''}
    </div>` : '';
  const card = openModal(`
    <div class="m-head"><span class="count c-${ev.grp}">${ICON[ev.grp] || ''} ${esc(LABEL[ev.label] || ev.label)}</span>
      ${ev.ai_check === 'no' ? '<span class="ai-tag inline" title="Die KI-Prüfung hat im Bildausschnitt nichts erkannt">KI: Fehlalarm?</span>' : ''}
      <h2>${ev.sub_label ? esc(ev.sub_label) : ''}</h2><span class="spacer"></span>
      <div class="m-actions">
      ${can('events_manage') && can('settings') && !['package', 'doorbell'].includes(ev.grp) ? `<button class="btn small" id="fp" title="Diese Stelle künftig für „${esc(LABEL[ev.label] || ev.label)}“ ignorieren">Fehlalarm</button>` : ''}
      ${can('events_manage') ? `<button class="btn small prot-btn ${ev.protected ? 'on' : ''}" id="prot" title="Geschützte Ereignisse werden nie automatisch gelöscht">${ev.protected ? ICON.lock + 'Geschützt' : ICON.unlock + 'Schützen'}</button>` : ''}
      ${can('events_manage') ? `<button class="btn icon danger" id="del" title="Löschen" ${ev.protected ? 'disabled' : ''}>${ICON.trash}</button>` : ''}</div>
      <button class="btn icon m-close" data-close title="Schließen">${ICON.close}</button></div>
    <div class="m-body"><div class="m-cols">
      <div>${media}</div>
      <div style="display:flex;flex-direction:column;gap:14px">
        ${ev.description ? `<div class="card desc-card">${ICON.sparkle}<div><small>KI-Beschreibung</small>${esc(ev.description)}</div></div>` : ''}
        <div class="card" style="padding:14px"><dl class="kv">
          <dt>Kamera</dt><dd>${esc(cam?.name || ev.camera)}</dd>
          <dt>Datum</dt><dd>${new Date(ev.start_ts * 1000).toLocaleDateString('de-DE')}</dd>
          <dt>Beginn</dt><dd>${fmtTime(ev.start_ts)}</dd>
          <dt>Dauer</dt><dd>${fmtDur(ev.start_ts, ev.end_ts)}</dd>
          <dt>Sicherheit</dt><dd>${Math.round((ev.top_score || 0) * 100)}%</dd>
          ${ev.sub_label ? `<dt>${ev.grp === 'vehicle' ? 'Fahrzeug' : ev.grp === 'sound' ? 'Geräusch' : ev.grp === 'tamper' ? 'Grund' : 'Gesicht'}</dt><dd class="who">${esc(ev.sub_label)}${ev.sub_score ? ` (${Math.round(ev.sub_score * 100)}%)` : ''}</dd>` : ''}
          ${ev.plate ? `<dt>Kennzeichen</dt><dd><span class="pill plate">${esc(ev.plate)}</span></dd>` : ''}
          ${ev.zones?.length ? `<dt>Zonen</dt><dd>${ev.zones.map(esc).join(', ')}</dd>` : ''}
          ${(ev.alerts || []).filter((a) => ['line', 'loiter'].includes(a.kind)).map((a) => `<dt>${a.kind === 'line' ? 'Linie' : 'Verweilt'}</dt><dd>${esc(a.name)} · ${fmtTime(a.ts)}${a.seconds ? ` (${a.seconds} s)` : ''}</dd>`).join('')}
          ${ev.protected ? `<dt>Schutz</dt><dd id="arch">${archText(ev)}</dd>` : ''}
        </dl></div>
        ${can('history') ? `<a class="btn primary" href="#/history?cam=${ev.camera}&t=${(ev.start_ts - 5).toFixed(0)}" id="ev-hist">${ICON.clock || ''}Im Verlauf ansehen</a>` : ''}
        ${state.me?.is_admin && ev.snapshot_url ? '<button class="btn small" id="ev-train" title="Bild in die Trainingsdaten übernehmen und Objekte einrahmen">＋ Zum Training</button>' : ''}
        ${can('download') && (ev.snapshot_url || ev.clip) ? `<div class="dl-row">
          ${ev.snapshot_url ? `<a class="btn small" href="${ev.snapshot_url}" download>⬇ Bild</a>` : ''}
          ${ev.clip ? `<a class="btn small" href="${ev.clip.url}" download>⬇ Video (MP4)</a>` : ''}</div>` : ''}
        ${faceBlock}
      </div></div></div>`);
  const evv = $('#evvideo', card);
  if (evv && ev.clip?.hls) playHls(evv, ev.clip.hls, ev.clip.offset);
  const pb = $('#prot', card);
  if (pb) pb.onclick = async () => {
    try {
      const r = await api(`/api/events/${id}/protect`, { method: 'POST', json: { protected: !ev.protected } });
      ev.protected = r.protected; ev.archived = r.archived;
      pb.classList.toggle('on', ev.protected); pb.innerHTML = ev.protected ? ICON.lock + 'Geschützt' : ICON.unlock + 'Schützen';
      const d = $('#del', card); if (d) d.disabled = ev.protected;
      toast(ev.protected ? `${ICON.lock}<div><b>Geschützt</b><div style="color:var(--muted);font-size:12px">Wird nicht automatisch gelöscht${r.archived === 'pending' ? ' · Kopie wird angelegt' : ''}</div></div>` : 'Schutz aufgehoben');
      document.querySelector(`.ev[data-id="${id}"]`)?.replaceWith(eventCard({ ...ev, thumb_url: ev.thumb_url }));
    } catch (e) { toast(`<span class="bad">${esc(e.message)}</span>`); }
  };
  const fnP = (m) => { if (m.type === 'protect' && m.id === id) { const a = $('#arch', card); if (a) a.innerHTML = archText(m); } };
  listeners.add(fnP);
  const oldClose = card.onclose; card.onclose = () => { listeners.delete(fnP); oldClose?.(); };
  const eh = $('#ev-hist', card); if (eh) eh.onclick = () => closeModal();
  const et = $('#ev-train', card);
  if (et) et.onclick = async () => {
    et.disabled = true;
    try { const m = await import('/static/training.js'); await m.addEventToTraining(helpers(), ev.id); }
    catch (e) { toast(esc(e.message)); et.disabled = false; }
  };
  const lf = $('#livefeed', card);
  if (lf) { const t = setInterval(() => { if (!document.hidden) lf.src = `/api/cameras/${ev.camera}/latest.jpg?w=1280&t=${Date.now()}`; }, 500); const oc = card.onclose; card.onclose = () => { clearInterval(t); oc?.(); }; }
  if ($('#fp', card)) $('#fp', card).onclick = async () => {
    const what = LABEL[ev.label] || ev.label;
    if (!confirm(`Das ist kein(e) ${what}?\n\nCamSpire ignoriert „${what}“ ab sofort an genau dieser Stelle von „${cam?.name || ev.camera}“ und löscht dieses Ereignis.\n(Rückgängig: Einstellungen → Kamera → Ignorierte Stellen)`)) return;
    try {
      await api(`/api/events/${id}/false-positive`, { method: 'POST' });
      await api(`/api/events/${id}`, { method: 'DELETE' });
      toast(`<div>Verstanden – an dieser Stelle wird keine ${esc(what)} mehr erkannt</div>`); closeModal(); route();
    } catch (e) { toast(`<span class="bad">${esc(e.message)}</span>`); }
  };
  if ($('#del', card)) $('#del', card).onclick = async () => {
    if (!confirm('Ereignis und zugehörige Aufnahme löschen?')) return;
    await api(`/api/events/${id}`, { method: 'DELETE' }); closeModal(); route();
  };
  const save = $('#who-save', card);
  if ($('#who', card)) {
    personPicker($('#who', card));
    $('#who', card).addEventListener('keydown', (e) => { if (e.key === 'Enter') save?.click(); });
  }
  if (save) save.onclick = async () => {
    const name = $('#who', card).value.trim(); if (!name) return;
    await api(`/api/events/${id}/face`, { method: 'POST', json: { name } });
    toast(`${ICON.sparkle}<div>Gelernt: <b class="who">${esc(name)}</b></div>`); await loadPersons(); closeModal(); route();
  };
  const none = $('#who-none', card);
  if (none) none.onclick = async () => { await api(`/api/events/${id}/face`, { method: 'POST', json: {} }); closeModal(); route(); };
}

// ---------- Gesichter
function archText(ev) {
  const a = ev.archived;
  if (!a) return 'wird nicht automatisch gelöscht';
  if (a === 'ok') return 'wird nicht gelöscht · Kopie im Archiv ✓';
  if (a === 'pending') return 'wird nicht gelöscht · Kopie wird angelegt …';
  return `wird nicht gelöscht · <span class="bad">Kopie fehlgeschlagen: ${esc(a.replace(/^error: /, ''))}</span>`;
}

// Auswahlfeld für Personen: Pfeil rechts öffnet alle bekannten Personen,
// Tippen filtert die Liste, ein neuer Name legt eine neue Person an.
function personPicker(input) {
  input.removeAttribute('list');
  input.setAttribute('autocomplete', 'off');
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-expanded', 'false');
  const wrap = document.createElement('div');
  wrap.className = 'pp';
  input.parentNode.insertBefore(wrap, input);
  wrap.appendChild(input);
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'pp-btn';
  btn.title = 'Bekannte Personen anzeigen';
  btn.setAttribute('aria-label', btn.title);
  btn.innerHTML = '<svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg>';
  wrap.appendChild(btn);
  let menu = null, items = [], idx = -1, showAll = false;

  const place = () => {
    if (!menu) return;
    const r = wrap.getBoundingClientRect();
    const below = innerHeight - r.bottom - 12, above = r.top - 12;
    const up = below < 220 && above > below;
    menu.style.left = `${Math.max(8, r.left)}px`;
    menu.style.width = `${r.width}px`;
    menu.style.maxHeight = `${Math.min(300, Math.max(120, up ? above : below))}px`;
    menu.style.top = up ? '' : `${r.bottom + 6}px`;
    menu.style.bottom = up ? `${innerHeight - r.top + 6}px` : '';
  };
  const mark = () => {
    if (!menu) return;
    $$('.pp-item', menu).forEach((el, i) => el.classList.toggle('active', i === idx));
    $$('.pp-item', menu)[idx]?.scrollIntoView({ block: 'nearest' });
  };
  const render = async () => {
    if (!state.persons) await loadPersons();
    if (!menu) return;
    const list = state.persons || [];
    const raw = input.value.trim(), q = raw.toLowerCase();
    const shown = showAll || !q ? list : list.filter((p) => p.name.toLowerCase().includes(q));
    items = shown.map((p) => ({ name: p.name, p }));
    if (q && !list.some((p) => p.name.toLowerCase() === q)) items.push({ name: raw, neu: true });
    const exact = items.findIndex((it) => !it.neu && it.name.toLowerCase() === q);
    if (idx < 0 && q) idx = exact >= 0 ? exact : (showAll ? -1 : 0);
    idx = Math.min(idx, items.length - 1);
    menu.innerHTML = items.length ? items.map((it, i) => it.neu
      ? `<div class="pp-item new" role="option" data-i="${i}"><span class="pp-av">${ICON.plus}</span><span>Neue Person <b>„${esc(it.name)}“</b> anlegen</span></div>`
      : `<div class="pp-item${it.name.toLowerCase() === q ? ' sel' : ''}" role="option" data-i="${i}">${it.p.cover_url ? `<img class="pp-av" src="${it.p.cover_url}" alt="">` : `<span class="pp-av">${esc((it.name[0] || '?').toUpperCase())}</span>`}<span class="pp-n">${esc(it.name)}</span>${it.p.samples ? `<small>${it.p.samples} Bilder</small>` : ''}</div>`).join('')
      : '<div class="pp-empty">Noch keine Personen bekannt – einfach einen Namen eintippen.</div>';
    $$('.pp-item', menu).forEach((el) => {
      el.onmousedown = (e) => e.preventDefault();
      el.onclick = () => pick(items[+el.dataset.i]);
      el.onmouseenter = () => { idx = +el.dataset.i; mark(); };
    });
    mark(); place();
  };
  const open = (all) => {
    showAll = all; idx = -1;
    if (!menu) {
      menu = document.createElement('div');
      menu.className = 'pp-menu';
      menu.setAttribute('role', 'listbox');
      document.body.appendChild(menu);
      addEventListener('scroll', place, true);
      addEventListener('resize', place);
    }
    wrap.classList.add('open');
    input.setAttribute('aria-expanded', 'true');
    render();
  };
  const close = () => {
    if (!menu) return;
    menu.remove(); menu = null;
    removeEventListener('scroll', place, true);
    removeEventListener('resize', place);
    wrap.classList.remove('open');
    input.setAttribute('aria-expanded', 'false');
  };
  const pick = (it) => {
    if (!it) return;
    input.value = it.name;
    close();
    input.focus();
    input.dispatchEvent(new Event('change', { bubbles: true }));
  };
  btn.onmousedown = (e) => e.preventDefault();
  btn.onclick = () => { if (menu) close(); else { input.focus(); open(true); } };
  input.addEventListener('input', () => { if (menu) { showAll = false; idx = -1; render(); } else open(false); });
  input.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== input) close(); }, 150));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!menu) return open(true);
      idx = Math.min(idx + 1, items.length - 1); mark();
    } else if (e.key === 'ArrowUp' && menu) {
      e.preventDefault(); idx = Math.max(idx - 1, 0); mark();
    } else if (e.key === 'Escape' && menu) {
      e.preventDefault(); e.stopPropagation(); close();
    } else if (e.key === 'Enter' && menu) {
      const it = items[idx];
      close();
      if (it && it.name !== input.value) { e.preventDefault(); e.stopImmediatePropagation(); pick(it); }
    }
  });
  // Wird das Feld entfernt (z. B. Dialog geschlossen), Menü mit entfernen
  new MutationObserver((_, obs) => { if (!wrap.isConnected) { close(); obs.disconnect(); } })
    .observe(document.body, { childList: true, subtree: true });
}

async function loadPersons() { try { state.persons = await api('/api/faces/persons'); } catch { state.persons = []; } }

pages.faces = async () => {
  if (!state.facesEnabled) { main.innerHTML = `<div class="page-head"><h1>Gesichter</h1></div><div class="empty">${ICON.empty}Die Gesichtserkennung ist ausgeschaltet.${can('settings') ? '<div style="margin-top:14px"><a class="btn primary" href="#/settings" id="fc-on">Einschalten</a></div>' : ''}</div>`;
    if ($('#fc-on')) $('#fc-on').onclick = () => { state.settingsTab = 'faces'; };
    return; }
  const tab = state.facesTab || 'unknown';
  const my = state.navSeq;
  await loadPersons();
  const clusters = await api('/api/faces/clusters');
  if (my !== state.navSeq) return;   // Seite schon verlassen
  updateUnknownBadge(clusters.length);
  main.innerHTML = `
    <div class="page-head"><h1>Gesichter</h1>
      <div class="tabs"><button data-t="unknown" class="${tab === 'unknown' ? 'on' : ''}">Unbekannt (${clusters.length})</button>
        <button data-t="persons" class="${tab === 'persons' ? 'on' : ''}">Personen (${state.persons.length})</button></div>
      <span class="spacer"></span>${can('faces') ? `<button class="btn primary" id="add">${ICON.plus} Person anlegen</button>` : ''}</div>
    <div id="fc"></div>`;
  $$('.tabs button').forEach((b) => (b.onclick = () => { state.facesTab = b.dataset.t; route(); }));
  if ($('#add')) $('#add').onclick = async () => {
    const name = prompt('Name der Person'); if (!name) return;
    const r = await api('/api/faces/persons', { method: 'POST', json: { name } }); await loadPersons();
    openPerson(state.persons.find((p) => p.id === r.id));
  };
  const fc = $('#fc');
  if (tab === 'persons') {
    if (!state.persons.length) { fc.innerHTML = `<div class="empty">${ICON.empty}Noch keine Personen. Benenne unbekannte Gesichter oder lege eine Person an und lade Fotos hoch.</div>`; return; }
    fc.innerHTML = `<div class="grid-people">${state.persons.map((p) => `
      <div class="person" data-id="${p.id}">
        ${p.cover_url ? `<img class="avatar" src="${p.cover_url}">` : `<div class="avatar" style="display:grid;place-items:center">${ICON.person}</div>`}
        <div class="n">${esc(p.name)}</div>
        <div class="m">${p.samples} Referenzen${p.learned ? ` · ${p.learned} gelernt` : ''}</div>
        <div class="m">${p.last_seen ? `zuletzt ${fmtAgo(p.last_seen)}` : 'noch nicht gesehen'}</div>
      </div>`).join('')}</div>`;
    $$('.person', fc).forEach((el) => (el.onclick = () => openPerson(state.persons.find((p) => p.id === +el.dataset.id))));
  } else {
    if (!clusters.length) { fc.innerHTML = `<div class="empty">${ICON.empty}Keine unbekannten Gesichter – alles zugeordnet.</div>`; return; }
    fc.innerHTML = `<p style="color:var(--muted);margin-top:0">Ähnliche Gesichter werden automatisch gruppiert. Einmal benennen – CamSpire lernt daraus und erkennt die Person künftig selbst.</p>
      <div class="clusters">${clusters.map((c) => `
      <div class="cluster" data-id="${c.id}">
        <div class="strip">${c.samples.map((s) => `<img src="${s.url}" title="${s.camera || ''}">`).join('')}</div>
        <div style="color:var(--muted);font-size:12px">${c.count}× gesehen · zuletzt ${fmtAgo(c.last_seen)}</div>
        ${c.suggestion ? `<div class="suggest">${ICON.sparkle}<span>Vielleicht <b>${esc(c.suggestion.name)}</b>?</span><span class="spacer"></span><button class="btn small primary" data-yes="${c.suggestion.person_id}">Ja</button></div>` : ''}
        <div class="actions"><input type="text" placeholder="Wer ist das? Name eingeben oder auswählen"><button class="btn primary" data-save>Zuordnen</button>
          <button class="btn icon danger" data-del title="Verwerfen">${ICON.trash}</button></div>
      </div>`).join('')}</div>`;
    $$('.cluster', fc).forEach((el) => {
      const id = el.dataset.id;
      const done = () => { el.style.opacity = .3; setTimeout(() => el.remove(), 250); };
      $('[data-save]', el).onclick = async () => {
        const name = $('input', el).value.trim(); if (!name) return $('input', el).focus();
        const r = await api(`/api/faces/clusters/${id}/assign`, { method: 'POST', json: { name } });
        toast(`${ICON.sparkle}<div><b>${r.assigned}</b> Bilder als <b class="who">${esc(name)}</b> gelernt</div>`); done(); loadPersons();
      };
      personPicker($('input', el));
      $('input', el).addEventListener('keydown', (e) => { if (e.key === 'Enter') $('[data-save]', el).click(); });
      const yes = $('[data-yes]', el);
      if (yes) yes.onclick = async () => { await api(`/api/faces/clusters/${id}/assign`, { method: 'POST', json: { person_id: +yes.dataset.yes } }); done(); };
      $('[data-del]', el).onclick = async () => { await api(`/api/faces/clusters/${id}`, { method: 'DELETE' }); done(); };
    });
  }
};

async function openPerson(p) {
  if (!p) return;
  const card = openModal(`
    <div class="m-head"><h2>${esc(p.name)}</h2><span class="spacer"></span>
      <button class="btn small" id="ren">Umbenennen</button><button class="btn icon danger" id="pdel">${ICON.trash}</button>
      <button class="btn icon" data-close>${ICON.close}</button></div>
    <div class="m-body">
      <div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap">
        <label class="btn primary">${ICON.upload} Fotos hochladen<input type="file" accept="image/*" multiple hidden id="up"></label>
        <span style="color:var(--muted);font-size:13px">Mehrere Fotos (frontal, seitlich, mit/ohne Brille) verbessern die Erkennung. Gelernte Bilder (Auto) fügt CamSpire selbst hinzu.</span>
      </div>
      <div class="samples" id="smp"></div>
    </div>`);
  const load = async () => {
    const s = await api(`/api/faces/persons/${p.id}/samples`);
    const SRC = { manual: 'Foto', auto: 'Auto', confirmed: 'bestätigt' };
    $('#smp', card).innerHTML = s.length ? s.map((x) => `<div class="sample"><img src="${x.url}" title="Qualität ${Math.round(x.quality * 100)}%"><span class="src">${SRC[x.source] || x.source}</span><button data-id="${x.id}" title="Entfernen">${ICON.close}</button></div>`).join('')
      : `<div class="empty" style="grid-column:1/-1">Noch keine Referenzbilder</div>`;
    $$('.sample button', card).forEach((b) => (b.onclick = async () => { await api(`/api/faces/samples/${b.dataset.id}`, { method: 'DELETE' }); load(); }));
  };
  $('#up', card).onchange = async (e) => {
    const fd = new FormData(); [...e.target.files].forEach((f) => fd.append('files', f));
    const r = await api(`/api/faces/persons/${p.id}/upload`, { method: 'POST', body: fd });
    toast(`<div>${r.added} von ${r.total} Fotos übernommen${r.added < r.total ? ' (kein Gesicht gefunden)' : ''}</div>`); load();
  };
  $('#ren', card).onclick = async () => { const n = prompt('Neuer Name', p.name); if (!n) return; await api(`/api/faces/persons/${p.id}`, { method: 'PATCH', json: { name: n } }); closeModal(); route(); };
  $('#pdel', card).onclick = async () => { if (!confirm(`${p.name} und alle Referenzbilder löschen?`)) return; await api(`/api/faces/persons/${p.id}`, { method: 'DELETE' }); closeModal(); route(); };
  card.onclose = () => { if (state.page === 'faces') route(); };
  load();
}

async function updateUnknownBadge(n) {
  if (n === undefined) { if (!state.facesEnabled || !(can('events') || can('faces'))) return; try { n = (await api('/api/faces/clusters')).length; } catch { return; } }
  const b = $('#nav-unknown'); b.hidden = !n; b.textContent = n;
}

// ---------- System
// Systemzustand (GPU, Erkennung, Speicher, Kameras, Dienste) – angezeigt in Einstellungen → System
// Arbeitsspeicher: Belegung, Grenze, größte Prozesse
const mb = (b) => (b >= 1 << 30 ? `${(b / (1 << 30)).toFixed(1)} GB` : `${Math.round(b / (1 << 20))} MB`);
function memCard(m) {
  if (!m || m.used == null) return '';
  const pct = Math.min(100, m.pct || 0), cls = pct >= 92 ? 'bad' : pct >= 80 ? 'warn' : 'ok';
  const src = { docker: 'Docker-Grenze', einstellung: 'eigene Grenze', rechner: 'ohne Grenze – gemessen am freien Speicher des Rechners' }[m.source] || '';
  return `<div class="card mem-card"><h3>Arbeitsspeicher</h3>
    <div class="big">${mb(m.used)}<span style="font-size:16px;color:var(--muted)"> ${m.limit ? `von ${mb(m.limit)}` : 'belegt'}</span></div>
    <div class="mem-bar ${cls}"><i style="width:${pct}%"></i></div>
    <small class="muted">${pct} % · ${esc(src)}${m.level && m.level !== 'ok' ? ` · <b class="${cls}">${esc(m.level)}</b>` : ''}</small>
    <dl class="kv" style="margin-top:10px">${(m.processes || []).slice(0, 5).map((p) => `<dt>${esc(p.label)}</dt><dd>${mb(p.rss)}</dd>`).join('')}
      <dt>Höchstwert</dt><dd>${mb(m.peak || 0)}</dd><dt>Rechner frei</dt><dd>${mb(m.host_available || 0)} von ${mb(m.host_total || 0)}</dd>
      ${m.last_action ? `<dt>Zuletzt aufgeräumt</dt><dd>${esc(m.last_action)}</dd>` : ''}</dl>
    ${m.docker_limit ? '' : '<p class="muted" style="margin:8px 0 0;font-size:.85em">Tipp: In der <code>.env</code> eine Grenze setzen, z. B. <code>CAMSPIRE_MEM_LIMIT=6g</code>, dann <code>docker compose up -d</code>.</p>'}</div>`;
}
async function systemStatus(root) {
  root.innerHTML = `<div class="grid-sys" id="sys"></div><div id="xtra" style="margin-top:16px"></div>
    ${can('settings') ? '<div style="margin-top:12px;text-align:right"><button class="btn small" id="clean" title="Alte Aufnahmen nach den eingestellten Regeln sofort löschen">Speicher aufräumen</button></div>' : ''}`;
  const $r = (sel) => $(sel, root);
  const xtra = async () => {
    const box = $r('#xtra'); if (!box || !box.isConnected) return;
    const x = await api('/api/extras').catch(() => null); if (!x) return;
    const tam = Object.entries(x.tamper || {}), snd = x.sounds || {}, g = x.genai;
    const camName = (id) => state.cams.find((c) => c.id === id)?.name || id;
    box.innerHTML = `<div class="grid-sys">
      <div class="card"><h3>Sabotage-Erkennung</h3>${tam.length ? `<div class="list">${tam.map(([id, t]) => `<div class="li"><div><b>${esc(camName(id))}</b>
        <small>${Object.keys(t.active).length ? `<span class="bad">⚠ ${Object.values(t.active).map(esc).join(', ')}</span>` : t.learning ? 'lernt die Szene …' : '✓ in Ordnung'} · Bildähnlichkeit ${Math.round(t.similarity * 100)} % · Kontrast ${t.contrast} · Schärfe ${Math.round(t.sharpness)}</small></div></div>`).join('')}</div>` : '<div class="muted">Aus oder noch keine Kamera aktiv.</div>'}</div>
      <div class="card"><h3>Geräusch-Erkennung</h3>${snd.error ? `<div class="muted">${esc(snd.error)}</div>` : Object.keys(snd.cameras || {}).length ? `<div class="list">${Object.entries(snd.cameras).map(([id, v]) => `<div class="li"><div><b>${esc(camName(id))}</b>
        <small>${esc(v.state)} · Pegel ${v.level} dB${v.top?.length ? ' · ' + v.top.map(([l, s]) => `${esc(l)} ${Math.round(s * 100)} %`).join(', ') : ''}</small></div></div>`).join('')}</div>` : '<div class="muted">Bei keiner Kamera eingeschaltet (Kamera-Editor → Sabotage & Geräusche).</div>'}</div>
      <div class="card"><h3>KI-Beschreibung</h3>${g && g.enabled ? `<dl class="kv"><dt>Beschrieben</dt><dd>${g.done}</dd><dt>Warteschlange</dt><dd>${g.queue}</dd><dt>Dauer zuletzt</dt><dd>${g.last_ms ? (g.last_ms / 1000).toFixed(1) + ' s' : '–'}</dd>
        ${g.failed ? `<dt>Fehler</dt><dd class="bad">${g.failed}${g.last_error ? ' – ' + esc(g.last_error) : ''}</dd>` : ''}</dl>` : '<div class="muted">Aus (Einstellungen → Erkennung).</div>'}</div></div>`;
  };
  xtra(); const xt = setInterval(() => { if (!document.hidden) xtra(); }, 10000);
  const summary = await api('/api/events/summary?days=7').catch(() => null);
  const render = (s) => {
    if (!s) return;
    const g = (s.gpu || [])[0];
    const st = s.storage || {};
    const pct = (v) => st.limit ? Math.min(100, (v / st.limit) * 100) : 0;
    const hours = Array.from({ length: 24 }, (_, h) => (summary?.by_hour || []).find((x) => x.h === h)?.n || 0);
    const hmax = Math.max(1, ...hours);
    if (!root.isConnected) return;
    $r('#sys').innerHTML = `
      <div class="card"><h3>GPU</h3>${g ? `
        <div class="big">${g.util ?? '–'}<span style="font-size:16px;color:var(--muted)"> % Last</span></div>
        <dl class="kv" style="margin-top:10px"><dt>Modell</dt><dd>${esc(g.name)}</dd>
        <dt>Video-Decoder</dt><dd>${g.decoder ?? '–'} %</dd>
        <dt>VRAM</dt><dd>${g.mem_used} / ${g.mem_total} MiB</dd><dt>Temperatur</dt><dd>${g.temp ?? '–'} °C</dd>
        ${g.power != null ? `<dt>Leistung</dt><dd>${g.power} W</dd>` : ''}</dl>` : '<div style="color:var(--muted)">Keine NVIDIA-GPU sichtbar (nvidia-smi)</div>'}</div>
      ${memCard(s.memory)}
      <div class="card"><h3>Erkennung</h3>
        <div class="big">${s.detector.infer_ms ?? '–'}<span style="font-size:16px;color:var(--muted)"> ms / Bild</span></div>
        <dl class="kv" style="margin-top:10px"><dt>Backend</dt><dd><span class="pill ${String(s.detector.provider).includes('CPU') ? 'bad' : 'ok'}">${esc((s.detector.provider || 'aus').replace('ExecutionProvider', ''))}</span></dd>
        <dt>Eingabe</dt><dd>${s.detector.input || '–'} px</dd><dt>Inferenzen</dt><dd>${(s.detector.calls || 0).toLocaleString('de-DE')}</dd>
        <dt>Aktive Ereignisse</dt><dd>${s.active_events}</dd></dl></div>
      <div class="card"><h3>Gesichtserkennung</h3>
        <dl class="kv"><dt>Status</dt><dd>${s.faces.enabled ? '<span class="pill ok">aktiv</span>' : '<span class="pill">aus</span>'}</dd>
        ${s.faces.enabled ? `<dt>Backend</dt><dd>${esc((s.faces.provider || '').replace('ExecutionProvider', ''))}</dd>
        <dt>Bekannte Personen</dt><dd>${s.faces.known}</dd><dt>Analysiert</dt><dd>${s.faces.processed.toLocaleString('de-DE')}</dd>
        <dt>Übersprungen (Last)</dt><dd>${s.faces.dropped}</dd>` : ''}</dl></div>
      <div class="card"><h3>Speicher</h3>
        <div class="big">${fmtBytes(st.total)}<span style="font-size:16px;color:var(--muted)"> von ${fmtBytes(st.limit)}</span></div>
        <div class="bar"><i style="width:${pct(st.events)}%;background:var(--accent)"></i><i style="width:${pct(st.continuous)}%;background:var(--accent-2)"></i><i style="width:${pct(st.snapshots)}%;background:var(--person)"></i><i style="width:${pct(st.faces)}%;background:var(--animal)"></i></div>
        <div class="legend"><span style="--c:var(--accent)">Ereignisse ${fmtBytes(st.events)}</span><span style="--c:var(--accent-2)">Dauer ${fmtBytes(st.continuous)}</span>
          <span style="--c:var(--person)">Snapshots ${fmtBytes(st.snapshots)}</span><span style="--c:var(--animal)">Gesichter ${fmtBytes(st.faces)}</span></div>
        <dl class="kv" style="margin-top:12px">
          <dt>Speicherort</dt><dd>${!st.storage || st.storage.type === 'local' ? 'lokal' : st.storage.ok ? `<span class="pill ok">NAS</span> ${esc(st.storage.target)}` : `<span class="pill bad">NAS getrennt</span>`}</dd>
          ${st.on_nas ? `<dt>Davon auf dem NAS</dt><dd>${fmtBytes(st.on_nas)}</dd>` : ''}
          ${st.storage?.usage ? `<dt>Frei auf dem NAS</dt><dd>${fmtBytes(st.storage.usage.free)}</dd>` : ''}
          <dt>Frei lokal</dt><dd>${fmtBytes(st.disk_free)}</dd>
          ${st.oldest ? `<dt>Älteste Aufnahme</dt><dd>${new Date(st.oldest * 1000).toLocaleDateString('de-DE')}</dd>` : ''}</dl></div>
      <div class="card" style="grid-column:1/-1"><h3>Kameras</h3><div style="overflow-x:auto"><table class="cam-table">
        <tr><th>Kamera</th><th>Status</th><th>Auflösung</th><th>Codec · Keyframe</th><th>Dekodierung</th><th>Bilder/s</th><th>KI/s</th><th>Bewegung</th><th>Aufnahme</th></tr>
        ${Object.entries(s.cameras).map(([id, c]) => { const r = s.recording[id]; const cam = state.cams.find((x) => x.id === id);
          return `<tr><td data-l="Kamera">${esc(cam?.name || id)}</td><td data-l="Status"><span class="pill ${c.status === 'online' ? 'ok' : 'bad'}">${c.status}</span></td>
          <td data-l="Auflösung">${c.resolution.join('×')}</td><td data-l="Codec">${['main', 'sub'].map((k) => s.codecs?.[id]?.[k]).filter(Boolean).map((x) => `${esc(String(x.codec).toUpperCase())}${x.gop ? ` <span class="${x.gop > 2.5 ? 'bad' : 'muted'}" title="Keyframe-Abstand – über 2,5 s verzögert den Bildaufbau">· ${x.gop}s</span>` : ''}`).join(' / ') || '–'}</td><td data-l="Dekodierung">${c.hwaccel ? 'GPU (NVDEC)' : 'CPU'}</td><td data-l="Bilder/s">${c.decode_fps}</td><td data-l="KI/s">${c.enabled ? c.detect_fps : 'aus'}</td>
          <td data-l="Bewegung">${c.motion ? '●' : '–'}</td><td data-l="Aufnahme">${r ? (r.recording ? `<span class="pill bad">● ${r.mode === 'continuous' ? 'Dauer' : 'REC'}</span>` : (Date.now() / 1000 - r.last_segment < 15 ? 'bereit' : '<span class="pill bad">kein Stream</span>')) : 'aus'}</td></tr>`; }).join('')}
      </table></div></div>
      <div class="card"><h3>Aktivität (7 Tage, nach Uhrzeit)</h3><div class="hours">${hours.map((n, h) => `<i title="${h}:00 – ${n}" style="height:${(n / hmax) * 100}%"></i>`).join('')}</div>
        <div style="display:flex;justify-content:space-between;color:var(--muted);font-size:11px;margin-top:4px"><span>0</span><span>6</span><span>12</span><span>18</span><span>23</span></div>
        ${(summary?.people || []).length ? `<dl class="kv" style="margin-top:14px">${summary.people.slice(0, 6).map((p) => `<dt class="who">${esc(p.name)}</dt><dd>${p.n}×</dd>`).join('')}</dl>` : ''}</div>
      <div class="card"><h3>Dienste</h3><dl class="kv">
        <dt>Version</dt><dd>${esc(s.version)}</dd><dt>Laufzeit</dt><dd>${fmtUp(s.uptime)}</dd>
        <dt>go2rtc</dt><dd>${s.go2rtc ? '<span class="pill ok">läuft</span>' : '<span class="pill bad">aus</span>'}</dd>
        <dt>MQTT / Home Assistant</dt><dd>${!s.mqtt.enabled ? '<span class="pill">aus</span>' : s.mqtt.connected ? '<span class="pill ok">verbunden</span>' : '<span class="pill bad">getrennt</span>'}</dd>
        <dt>API-Doku</dt><dd><a href="/api/docs" target="_blank" style="color:var(--accent)">/api/docs</a></dd></dl></div>`;
  };
  render(await api('/api/stats'));
  const cl = $r('#clean');
  if (cl) cl.onclick = async () => { if (!confirm('Jetzt alles löschen, was laut Speicherdauer und Obergrenze fällig ist?')) return; cl.disabled = true; await api('/api/storage/cleanup', { method: 'POST' }); render(await api('/api/stats')); cl.disabled = false; toast('Aufgeräumt'); };
  const t = setInterval(async () => {
    if (!root.isConnected) { clearInterval(t); clearInterval(xt); return; }       // Seite/Reiter verlassen
    if (document.hidden) return;
    render(await api('/api/stats').catch(() => null));
  }, 3000);
  return () => { clearInterval(t); clearInterval(xt); };
}

// ---------- Version & Updates (nur Admin) – prüfen und per Updater einspielen
const shortSha = (s) => (s && s !== 'dev' ? s.slice(0, 7) : s || '–');
const fmtIso = (d) => (d ? new Date(d).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' }) : '');
const VARIANTS = { gpu: 'Grafikkarte (alle Funktionen)', cpu: 'Prozessor (alle Funktionen)', lite: 'Lite (ohne Bildsuche + Geräusche)' };
function updateBadge(u) { const b = $('#nav-update'); if (b) { b.hidden = !u?.available; b.title = 'Update verfügbar'; } }
async function updateCard(box, u, onChange) {
  try { u = u || await api('/api/update'); } catch (e) { box.innerHTML = ''; onChange?.(null); return; }
  updateBadge(u);
  const cur = u.current, lat = u.latest;
  box.innerHTML = `<div class="card upd-card${u.available ? ' has-update' : ''}"><h3>Version & Updates</h3>
    <dl class="kv"><dt>Installiert</dt><dd>${esc(cur.version)} · <code>${esc(shortSha(cur.sha))}</code> ${esc(fmtIso(cur.date))}</dd>
      <dt>Variante</dt><dd>${esc(VARIANTS[cur.variant] || cur.variant || '–')} <span style="color:var(--muted)">· wechseln: Installer erneut starten</span></dd>
      <dt>Neueste</dt><dd>${lat ? `${lat.version || pendingVersion(u) ? `${esc(lat.version || pendingVersion(u))} · ` : ''}<code>${esc(shortSha(lat.sha))}</code> ${esc(fmtIso(lat.date))}` : '<span style="color:var(--muted)">noch nicht geprüft</span>'}</dd></dl>
    ${u.error ? `<p style="color:var(--bad);margin:10px 0 0">Prüfung fehlgeschlagen: ${esc(u.error)}</p>` : ''}
    ${cur.sha === 'dev' ? '<p style="color:var(--muted);margin:10px 0 0">Diese Version wurde lokal gebaut – ein Vergleich ist nicht möglich.</p>' : ''}
    ${u.available ? `<p style="margin:12px 0 6px"><b>Was ist neu${lat.behind ? ` (${lat.behind} ${lat.behind === 1 ? 'Änderung' : 'Änderungen'})` : ''}:</b></p>
        <ul class="upd-changes">${pendingChanges(u).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`
      : lat && cur.sha !== 'dev' ? '<p style="color:var(--ok);margin:12px 0 0">✓ Neueste Version installiert</p>' : ''}
    ${!u.configured ? '<p style="color:var(--muted);margin:10px 0 0">Der Updater ist noch nicht eingerichtet: einmalig <code>./update.sh</code> auf dem Server ausführen.</p>' : ''}
    <div class="row" style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap">
      ${u.available ? `<button class="btn primary" id="upd-apply" ${u.configured ? '' : 'disabled'}>Jetzt einspielen</button>` : ''}
      <button class="btn" id="upd-check">Nach Updates suchen</button>
      ${isAndroidApp() ? `<a class="btn" href="${appUpdateUrl}">App auf Updates prüfen</a>` : ''}</div></div>`;
  $('#upd-check', box).onclick = async (ev) => {
    ev.currentTarget.disabled = true;
    try { const r = await api('/api/update/check', { method: 'POST' }); toast(r.error ? esc(r.error) : r.available ? 'Update verfügbar!' : 'Keine neue Version'); updateCard(box, r, onChange); }
    catch (e) { toast(esc(e.message)); updateCard(box, undefined, onChange); }
  };
  const ap = $('#upd-apply', box);
  if (ap) ap.onclick = () => applyUpdate(u);
  onChange?.(u);
}
// Einstellungen → Updates: Update-Karte und aufklappbare Versionsgeschichte
const cleanChange = (x) => String(x || '').replace(/\s*\(#\d+\)\s*$/, '').replace(/\s*\(\d+\.\d+\.\d+\)\s*$/, '');
// Versionsnummer eines noch nicht installierten Updates (steht im Betreff, z. B. „… (1.30.0) (#72)“)
const pendingVersion = (u) => { if (u?.latest?.version && u.available) return u.latest.version; for (const x of [u?.latest?.message, ...(u?.latest?.changes || [])]) { const m = String(x || '').match(/\((\d+\.\d+\.\d+)\)(?:\s*\(#\d+\))?\s*$/); if (m) return m[1]; } return ''; };
// Änderungen eines noch nicht installierten Updates, aufgeteilt wie in der Versionsgeschichte („a; b“ → zwei Punkte)
const pendingChanges = (u) => (u?.available && u.latest ? (u.latest.changes?.length ? u.latest.changes : [u.latest.message]) : [])
  .filter(Boolean).flatMap((x) => cleanChange(x).split(/;\s+/)).filter(Boolean).map((x) => x[0].toUpperCase() + x.slice(1));
async function updatesTab(root) {
  root.innerHTML = '<div id="upd"></div><div class="card" id="vhist"><h3>Versionsgeschichte</h3><p class="muted">Lade …</p></div>';
  const box = $('#upd', root);
  const [u, h] = await Promise.all([api('/api/update').catch(() => null), api('/api/update/history').catch(() => null)]);
  const list = h?.versions || [];
  const fmtD = (d) => (d ? new Date(d).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '');
  const ul = (xs) => `<ul class="upd-changes">${xs.map((x) => `<li>${esc(cleanChange(x))}</li>`).join('')}</ul>`;
  let showAll = false;
  // Versionsgeschichte – wird nach jeder Update-Prüfung neu gezeichnet, damit „Neu verfügbar“ immer stimmt
  const renderHistory = (u) => {
    const el = $('#vhist', root);
    if (!el?.isConnected) return;
    const pending = pendingChanges(u);
    let html = '';
    if (pending.length) {
      html += `<details class="vh-item vh-new" open><summary><span class="vh-ver">${pendingVersion(u) ? `Version ${esc(pendingVersion(u))}` : 'Neu verfügbar'}</span><span class="pill ok">neu – noch nicht installiert</span>
        <span class="vh-n">${pending.length} ${pending.length === 1 ? 'Änderung' : 'Änderungen'}</span><span class="vh-date">${esc(fmtD(u.latest.date))}</span></summary>${ul(pending)}</details>`;
    }
    list.forEach((v, i) => {
      const cur = v.version === h.current;
      html += `<details class="vh-item${cur ? ' vh-cur' : ''}"${(cur && !pending.length) || (!pending.length && i === 0) ? ' open' : ''}${i >= 12 && !showAll ? ' hidden' : ''}>
        <summary><span class="vh-ver">Version ${esc(v.version)}</span>${cur ? '<span class="pill ok">installiert</span>' : ''}
          <span class="vh-n">${v.changes.length} ${v.changes.length === 1 ? 'Änderung' : 'Änderungen'}</span><span class="vh-date">${esc(fmtD(v.date))}</span></summary>${ul(v.changes)}</details>`;
    });
    el.innerHTML = `<h3>Versionsgeschichte</h3>${html || '<p class="muted">Für diese Version liegt keine Versionsgeschichte vor (lokal gebaut).</p>'}
      ${list.length > 12 && !showAll ? '<button class="btn small" id="vh-all" style="margin-top:10px">Ältere Versionen anzeigen</button>' : ''}`;
    const all = $('#vh-all', el);
    if (all) all.onclick = () => { showAll = true; $$('.vh-item[hidden]', el).forEach((d) => { d.hidden = false; }); all.remove(); };
  };
  await updateCard(box, u || undefined, renderHistory);
}
async function applyUpdate(u) {
  if (!confirm('Update jetzt einspielen?\n\nVorher werden Datenbank und Einstellungen gesichert. CamSpire ist etwa ein bis zwei Minuten nicht erreichbar, Aufnahmen pausieren so lange.')) return;
  const from = u.current.sha;
  const c = openModal('<div style="padding:32px;text-align:center"><div style="font-size:40px">⬆️</div><h2>Update wird eingespielt …</h2><p id="upd-msg" style="color:var(--muted)">Sicherung wird erstellt …</p></div>');
  const msg = (t) => { const el = $('#upd-msg', c); if (el) el.textContent = t; };
  const LOAD = 'Neues Image wird geladen – je nach Größe und Internet einige Minuten. Das Fenster darf offen bleiben oder geschlossen werden, das Update läuft im Hintergrund weiter.';
  try { const r = await api('/api/update/apply', { method: 'POST' }); msg(r.busy ? `Update läuft bereits. ${LOAD}` : r.finished ? 'Updater fertig – prüfe die Version …' : LOAD); }
  catch (e) {
    if (!/Failed to fetch|NetworkError|Load failed|Bad Gateway|Gateway|Service Unavailable/.test(e.message)) { closeModal(); toast(esc(e.message)); return; }
    msg('CamSpire startet neu …');
  }
  const t0 = Date.now();
  const poll = async () => {
    try {
      const v = await fetch('/api/health', { cache: 'no-store' }).then((r) => r.json());
      if (v.sha && v.sha !== from) { msg(`Fertig – Version ${v.version}. Lade neu …`); setTimeout(() => location.reload(), 1000); return; }
    } catch { msg('CamSpire startet neu …'); }
    const min = Math.round((Date.now() - t0) / 60000);
    if (min >= 1 && min < 30) msg(`Neues Image wird geladen … (${min} min). Das Update läuft im Hintergrund weiter, auch wenn du das Fenster schließt.`);
    if (Date.now() - t0 > 1_800_000) { closeModal(); toast('Nach 30 Minuten noch keine neue Version. Details auf dem Server: docker logs camspire-updater'); return; }
    setTimeout(poll, 3000);
  };
  setTimeout(poll, 5000);
}

// ---------- Tag im Überblick (Tageszusammenfassung)
async function openSummaries(day = null) {
  const c = openModal(`<div class="m-head"><h2>${ICON.film} Tag im Überblick</h2><span class="spacer"></span><button class="btn icon" data-close>${ICON.close}</button></div>
    <div class="m-body"><div class="sum-player" id="sp"></div>
      <div class="sum-bar"><input type="date" id="sd" value="${new Date().toLocaleDateString('sv')}" max="${new Date().toLocaleDateString('sv')}">
        <button class="btn small" id="sb">Für diesen Tag erstellen</button><span id="ss" class="muted"></span></div>
      <div class="sum-list" id="sl"></div></div>`, true);
  let poll = null;
  const fmtD = (d) => new Date(d + 'T12:00').toLocaleDateString('de-DE', { weekday: 'long', day: '2-digit', month: 'long' });
  const play = (d) => {
    $('#sp', c).innerHTML = `<video src="/api/summaries/${d}.mp4" controls autoplay playsinline poster="/api/summaries/${d}.jpg"></video><div class="muted" style="margin-top:6px">${esc(fmtD(d))}</div>`;
    $$('.sum-item', c).forEach((x) => x.classList.toggle('on', x.dataset.d === d));
  };
  const load = async () => {
    const r = await api('/api/summaries');
    $('#ss', c).textContent = r.busy ? `wird erstellt (${r.busy}) – ${r.progress}` : r.enabled ? `automatisch täglich um ${r.time} Uhr` : 'automatisch: aus (Einstellungen → Erkennung)';
    $('#sb', c).disabled = !!r.busy;
    $('#sl', c).innerHTML = r.items.length ? r.items.map((s) => `<div class="sum-item" data-d="${s.day}">
        ${s.error ? `<div class="sum-err">⚠</div>` : `<img src="/api/summaries/${s.day}.jpg?v=${Math.round(s.created)}" alt="" loading="lazy">`}
        <div><b>${esc(fmtD(s.day))}</b><small>${s.error ? esc(s.error) : `${s.events} Ereignisse · ${Math.round(s.seconds)} s`}</small></div></div>`).join('')
      : '<div class="empty">Noch keine Zusammenfassung – oben einen Tag wählen und erstellen.</div>';
    $$('.sum-item', c).forEach((x) => (x.onclick = () => { if (!x.querySelector('.sum-err')) play(x.dataset.d); }));
    if (r.busy && !poll) poll = setInterval(load, 2000);
    if (!r.busy && poll) { clearInterval(poll); poll = null; }
    return r;
  };
  c.onclose = () => { if (poll) clearInterval(poll); };
  $('#sb', c).onclick = async () => {
    try { await api('/api/summaries', { method: 'POST', json: { day: $('#sd', c).value } }); toast('Zusammenfassung wird erstellt …'); load(); }
    catch (e) { toast(`<span class="bad">${esc(e.message)}</span>`); }
  };
  const r = await load();
  const first = day || r.items.find((s) => !s.error)?.day;
  if (first && r.items.some((s) => s.day === first && !s.error)) play(first);
}

// ---------------------------------------------------------------- Modal & Router
function openModal(html, wide = false) {
  const m = $('#modal'), c = $('#modal-card');
  if (c.onclose) c.onclose();
  c.onclose = null; c.className = `modal-card${wide ? ' wide' : ''}`; c.innerHTML = html; m.hidden = false;
  $$('[data-close]', c).forEach((b) => (b.onclick = closeModal));
  return c;
}
function closeModal() {
  const m = $('#modal'), c = $('#modal-card');
  $$('video', c).forEach((v) => { v.pause(); if (v._hls) v._hls.destroy(); });
  if (c.onclose) { const f = c.onclose; c.onclose = null; f(); }
  c.innerHTML = ''; m.hidden = true;
}
$('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#modal').hidden) closeModal(); });

async function route() {
  let page = (location.hash.replace(/^#\//, '') || 'live').split('?')[0];
  if (page === 'system') { state.settingsTab = 'system'; location.replace('#/settings'); return; }   // früherer Menüpunkt
  if (page === 'handbuch' || page.startsWith('handbuch/')) {   // Direktlink ins Handbuch: #/handbuch/<kapitel>/<abschnitt>
    const [, c, sec] = page.split('/'); state.manualTarget = c ? (sec ? `${c}#${sec}` : c) : ''; location.replace('#/settings'); return;
  }
  if (state.me && !pageAllowed(page)) page = ['live', 'events', 'history'].find(pageAllowed) || 'settings';
  const fn = pages[page] || pages.live;
  if (cleanup) { try { cleanup(); } catch {} cleanup = null; }
  if (!$('#modal').hidden) closeModal();
  state.page = page;
  const seq = ++state.navSeq;   // jeder Seitenwechsel bekommt eine Nummer
  $$('.nav a').forEach((a) => a.classList.toggle('active', a.dataset.page === page));
  let res = null, err = null;
  try { res = (await fn()) || null; } catch (e) { err = e; }
  if (seq !== state.navSeq) {   // inzwischen wurde weitergeblättert: Ergebnis verwerfen, nichts anzeigen
    if (typeof res === 'function') { try { res(); } catch {} }
    if (err) console.debug('Seite verlassen, bevor sie fertig geladen war:', err.message);
    return;
  }
  if (err) { main.innerHTML = `<div class="empty">Fehler: ${esc(err.message)}</div>`; console.error(err); }
  cleanup = res;
  const qs = new URLSearchParams(location.hash.split('?')[1] || '');
  const ev = qs.get('ev');
  if (page === 'events' && ev) openEvent(ev).catch(() => toast('Ereignis nicht mehr vorhanden'));
  if (page === 'events' && qs.get('summary')) openSummaries(qs.get('summary'));
  const camId = qs.get('cam');
  if (page === 'live' && camId) { const c = state.cams.find((x) => x.id === camId); if (c) openCamera(c, { ring: qs.get('ring') === '1' }); }
}
window.addEventListener('hashchange', route);

function helpers() { return { api, esc, toast, openModal, closeModal, ICON, $, $$, main, reloadConfig, camTile, state, can, systemStatus, updatesTab }; }
pages.history = () => {
  const q = new URLSearchParams(location.hash.split('?')[1] || '');
  return historyPage(helpers(), Object.fromEntries(q));
};
pages.settings = () => { const edit = state.editCam; state.editCam = null; return settingsPage(helpers(), edit); };

async function reloadConfig() {
  const cfg = await api('/api/config');
  state.cams = cfg.cameras;
  state.me = cfg.me; applyNav();
  state.facesEnabled = !!cfg.faces_active;
  cfg.cameras.forEach((c) => (state.counts[c.id] ??= c.counts));
  return cfg;
}

const can = (p) => state.me && (state.me.is_admin || state.me.perms.includes(p));
const PAGE_PERM = { live: ['live'], history: ['history'], events: ['events'], faces: ['events', 'faces'], settings: [] };
const pageAllowed = (pg) => (PAGE_PERM[pg] || []).length === 0 || PAGE_PERM[pg].some(can);

// Seitenleiste ein-/ausklappen (nur Desktop; gilt pro Gerät)
function navTitles() {
  const mini = document.documentElement.classList.contains('nav-mini');
  document.querySelectorAll('.nav > a[data-page]').forEach((a) => { const s = a.querySelector('span'); if (mini && s) a.title = s.textContent; else a.removeAttribute('title'); });
  const b = $('#nav-toggle'); if (!b) return;
  const t = mini ? 'Seitenleiste ausklappen' : 'Seitenleiste einklappen';
  b.title = t; b.setAttribute('aria-label', t); b.setAttribute('aria-expanded', String(!mini));
}
function setNavMini(mini) {
  document.documentElement.classList.toggle('nav-mini', mini);
  try { localStorage.setItem('cs-nav', mini ? 'mini' : 'full'); } catch {}
  navTitles();
}
$('#nav-toggle')?.addEventListener('click', () => setNavMini(!document.documentElement.classList.contains('nav-mini')));
document.addEventListener('keydown', (e) => {   // Strg+B wie in vielen Programmen
  if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'b' && !e.target.closest?.('input, textarea, select, [contenteditable]')) {
    e.preventDefault(); setNavMini(!document.documentElement.classList.contains('nav-mini'));
  }
});

function applyNav() {
  $$('.nav a[data-page]').forEach((a) => { a.hidden = !pageAllowed(a.dataset.page); });
  if (state.me?.is_admin && !applyNav.upd) { applyNav.upd = true; api('/api/update').then(updateBadge).catch(() => {}); }
  const st = $('.nav a[data-page="settings"] span');
  if (st) { st.textContent = can('settings') ? 'Einstellungen' : 'Konto'; st.dataset.short = can('settings') ? 'Optionen' : 'Konto'; }
  const me = state.me;
  let chip = $('#me-chip');
  if (!chip) { chip = document.createElement('div'); chip.id = 'me-chip'; chip.className = 'me-chip'; $('.nav').insertBefore(chip, $('#conn')); }
  chip.innerHTML = `<a href="#/settings" class="me-link" title="Mein Konto"><i>${esc((me.display_name || me.username).slice(0, 1).toUpperCase())}</i><span>${esc(me.display_name || me.username)}</span></a>
    <button class="btn icon small" id="me-out" title="Abmelden"><svg viewBox="0 0 24 24"><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l5-5-5-5M15 12H3"/></svg></button>`;
  $('#me-out').onclick = logout;
  if (!armEl) {
    const arm = armEl = document.createElement('button'); arm.id = 'arm-btn'; arm.className = 'arm-btn'; $('.nav').insertBefore(arm, chip); arm.onclick = toggleArm;
    // Handy: nicht schwebend über dem Inhalt, sondern in der Kopfzeile der jeweiligen Seite
    new MutationObserver(placeArm).observe(main, { childList: true });
    MOBILE.addEventListener?.('change', placeArm);
  }
  renderArm(); placeArm(); navTitles();
}

let armEl = null;   // bleibt erhalten, auch wenn die Seite (mit ihrer Kopfzeile) neu gezeichnet wird
const MOBILE = matchMedia('(max-width: 860px)');
function placeArm() {
  const arm = armEl; if (!arm) return;
  const head = MOBILE.matches ? main.querySelector(':scope > .page-head') : null;
  if (head) { if (arm.parentElement !== head) head.append(arm); arm.hidden = false; }
  else if (MOBILE.matches) arm.hidden = true;   // Seite ohne Kopfzeile (z. B. Vollbild): ausblenden
  else { arm.hidden = false; if (arm.parentElement !== $('.nav')) $('.nav').insertBefore(arm, $('#me-chip')); }
}

function renderArm() {
  const b = armEl; if (!b) return;
  const a = state.alarm;
  b.hidden = !a;
  if (!a) return;
  b.classList.toggle('armed', a.armed);
  b.disabled = !can('arm');
  const mode = { always: 'immer scharf', manual: 'per Schalter', schedule: 'nach Zeitplan' }[a.mode] || '';
  b.title = `${a.armed ? 'Scharf' : 'Unscharf'} (${mode})${can('arm') ? ' – tippen zum Umschalten' : ''}`;
  b.innerHTML = `${a.armed ? ICON.shield : ICON.shieldOff}<span>${a.armed ? 'Scharf' : 'Unscharf'}</span>`;
}

async function toggleArm() {
  const a = state.alarm; if (!a || !can('arm')) return;
  const want = !a.armed;
  if (a.mode === 'schedule' && !confirm(`Zeitplan pausieren und ${want ? 'scharf' : 'unscharf'} schalten?\n(Zurück zum Zeitplan: Einstellungen → Alarm & Kennzeichen)`)) return;
  try {
    state.alarm = await api('/api/alarm', { method: 'PUT', json: { armed: want } }); renderArm();
    toast(`${want ? ICON.shield : ICON.shieldOff}<div><b>${want ? 'Scharf geschaltet' : 'Unscharf geschaltet'}</b><div style="color:var(--muted);font-size:12px">${want ? 'Push-Meldungen sind aktiv' : 'Meldungen mit „nur wenn scharf“ pausieren – Aufnahme läuft weiter'}</div></div>`);
  } catch (e) { toast(`<span class="bad">${esc(e.message)}</span>`); }
}

(async function boot() {
  applyTheme();
  applyWidth();
  initI18n();
  registerSW();
  initAccount(helpers());
  const status = await (await fetch('/api/auth/status')).json();
  if (status.setup_required || !status.user) { renderAuthScreen(status); return; }
  initLock(helpers());                                   // App-Sperre vor allem anderen
  const cfg = await api('/api/config');
  state.me = cfg.me;
  applyNav();
  if (!cfg.cameras.length && !location.hash && can('settings')) location.hash = '#/settings';
  else if (!location.hash || !pageAllowed(location.hash.replace(/^#\//, '').split('?')[0])) {
    const first = ['live', 'events', 'history'].find(pageAllowed) || 'settings'; location.hash = `#/${first}`;
  }
  state.cams = cfg.cameras;
  state.facesEnabled = !!cfg.faces_active;
  cfg.cameras.forEach((c) => (state.counts[c.id] = c.counts));
  if (can('events') || can('faces')) await loadPersons();
  try { state.alarm = await api('/api/alarm'); renderArm(); } catch {}
  connectWS();
  route();
  updateUnknownBadge();
  setInterval(() => { if (!document.hidden) updateUnknownBadge(); }, 60000);
})();
