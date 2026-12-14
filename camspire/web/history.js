// CamSpire NVR – Verlauf: Wiedergabe mit vertikaler Zeitachse (oben = jetzt, unten = älter)
let H;
const GCOL = { person: '#ffc850', vehicle: '#3caaff', animal: '#78e678' };
const LABEL = { person: 'Person', car: 'Auto', truck: 'LKW', bus: 'Bus', motorcycle: 'Motorrad', bicycle: 'Fahrrad',
  dog: 'Hund', cat: 'Katze', bird: 'Vogel', horse: 'Pferd', package: 'Paket abgelegt', package_taken: 'Paket weggenommen', doorbell: 'Klingel' };
const SPEEDS = [1, 2, 4, 8, 16];
const pad = (n) => String(n).padStart(2, '0');
const hms = (t) => { const d = new Date(t * 1000); return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };
const hm = (t) => { const d = new Date(t * 1000); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const dayLabel = (t) => new Date(t * 1000).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' });
const now = () => Date.now() / 1000;

let HlsMod = null;
async function loadHls() {
  if (HlsMod !== null) return HlsMod;
  await new Promise((res) => {
    const s = document.createElement('script'); s.src = '/static/vendor/hls.light.min.js';
    s.onload = res; s.onerror = res; document.head.append(s);
  });
  HlsMod = window.Hls || false;
  return HlsMod;
}

// Playlist selbst lesen: Zuordnung Wanduhrzeit <-> Position im Video
function parsePlaylist(text) {
  const frags = []; let pdt = null, dur = 0, pos = 0;
  for (const line of text.split('\n')) {
    if (line.startsWith('#EXT-X-PROGRAM-DATE-TIME:')) pdt = Date.parse(line.slice(25)) / 1000;
    else if (line.startsWith('#EXTINF:')) dur = parseFloat(line.slice(8));
    else if (line && !line.startsWith('#')) { frags.push({ t: pdt, d: dur, m: pos }); pos += dur; }
  }
  return frags;
}

const mediaAt = (frags, t) => { const f = frags.find((x) => t >= x.t && t < x.t + x.d + 0.01); return f ? f.m + (t - f.t) : null; };

// Weitere Kamera, die der Hauptkamera synchron folgt (gleiche Wanduhrzeit)
function makeFollower(cam, onPick) {
  const el = document.createElement('div');
  el.className = 'hist-sub';
  el.innerHTML = `<video playsinline muted></video><div class="hist-sub-live"></div><div class="hist-sub-gap" hidden>keine Aufnahme</div>
    <div class="hist-sub-name">${H.esc(cam.name)}</div>`;
  const video = el.querySelector('video'), gapEl = el.querySelector('.hist-sub-gap'), liveEl = el.querySelector('.hist-sub-live');
  const F = { cam, el, video, hls: null, frags: [], pl: [0, 0], loading: false, tile: null, lastLoad: 0 };
  el.onclick = () => onPick(cam.id);
  F.destroyHls = () => { if (F.hls) { F.hls.destroy(); F.hls = null; } F.frags = []; F.pl = [0, 0]; video.removeAttribute('src'); };
  F.live = (on) => {
    if (on) {
      F.destroyHls(); video.hidden = true; gapEl.hidden = true;
      if (!F.tile) { F.tile = H.camTile(cam, {}); liveEl.append(F.tile); }
    } else if (F.tile) { F.tile.destroy(); F.tile = null; liveEl.innerHTML = ''; video.hidden = false; }
  };
  F.load = async (start) => {
    F.loading = true; F.lastLoad = Date.now();
    const end = Math.min(now(), start + 3600);
    const url = `/api/cameras/${cam.id}/vod.m3u8?start=${start.toFixed(1)}&end=${end.toFixed(1)}`;
    let text = '';
    try { text = await (await fetch(url)).text(); } catch {}
    F.frags = parsePlaylist(text);
    if (!F.frags.length) { F.loading = false; return; }
    const last = F.frags[F.frags.length - 1]; F.pl = [F.frags[0].t, last.t + last.d];
    if (F.hls) { F.hls.destroy(); F.hls = null; }
    const Hls = await loadHls();
    await new Promise((resolve) => {
      if (Hls && Hls.isSupported()) {
        F.hls = new Hls({ maxBufferLength: 20, backBufferLength: 20, enableWorker: true });
        F.hls.on(Hls.Events.MANIFEST_PARSED, resolve);
        F.hls.on(Hls.Events.ERROR, (_, d) => { if (d.fatal) resolve(); });
        F.hls.loadSource(url); F.hls.attachMedia(video);
      } else if (video.canPlayType('application/vnd.apple.mpegurl')) { video.src = url; video.addEventListener('loadedmetadata', resolve, { once: true }); }
      else resolve();
      setTimeout(resolve, 8000);
    });
    F.loading = false;
  };
  // Auf Wanduhrzeit t bringen; kleine Abweichungen über die Geschwindigkeit ausgleichen, große per Sprung
  F.sync = async (t, playing, speed) => {
    if (F.tile) return;
    let m = mediaAt(F.frags, t);
    if (m === null) {
      if (!F.loading && Date.now() - F.lastLoad > 3000) { await F.load(Math.max(0, t - 2)); m = mediaAt(F.frags, t); }
      if (m === null) { gapEl.hidden = false; video.pause(); return; }
    }
    gapEl.hidden = true;
    const drift = video.currentTime - m;
    if (Math.abs(drift) > 0.8 || video.readyState < 2) { try { video.currentTime = m; } catch {} }
    video.playbackRate = Math.abs(drift) > 0.15 ? Math.max(0.25, speed * (drift > 0 ? 0.9 : 1.1)) : speed;
    if (playing && video.paused) video.play().catch(() => {});
    if (!playing && !video.paused) video.pause();
  };
  F.destroy = () => { F.destroyHls(); if (F.tile) F.tile.destroy(); el.remove(); };
  return F;
}

export async function historyPage(helpers, params = {}) {
  H = helpers;
  const cams = H.state.cams.filter((c) => c.record);
  const all = cams.length ? cams : H.state.cams;
  if (!all.length) { H.main.innerHTML = `<div class="page-head"><h1>Verlauf</h1></div><div class="empty">${H.ICON.empty}Noch keine Kamera eingerichtet.</div>`; return; }
  const S = {
    cam: all.find((c) => c.id === params.cam)?.id || all[0].id,
    t: params.t ? Number(params.t) : now() - 60,
    spp: 3,                 // Sekunden pro Pixel (Zoom): 15 min ≈ 300 px
    ranges: [], events: [], win: [0, 0], first: null, pre: 5,
    playing: false, live: !params.t, speed: 1,
    hls: null, frags: [], pl: [0, 0], loading: false, seq: 0, dragging: false, liveTimer: null, raf: 0,
    multi: false, sel: [], followers: [], act: [], actStep: 10,
  };
  try { const saved = JSON.parse(localStorage.getItem('camspire_hist_multi') || 'null'); if (saved?.length > 1) { S.multi = true; S.sel = saved.filter((id) => all.some((c) => c.id === id)).slice(0, 4); } } catch {}
  if (S.multi && S.sel.length > 1) { if (params.cam && S.sel.includes(params.cam)) S.sel = [params.cam, ...S.sel.filter((x) => x !== params.cam)]; S.cam = S.sel[0]; } else { S.multi = false; S.sel = [S.cam]; }

  H.main.innerHTML = `
    <div class="page-head"><h1>Verlauf</h1></div>
    <div class="hist-bar">
      <div class="chips" id="h-cams">${all.map((c) => `<span class="chip ${S.sel.includes(c.id) ? 'on' : ''}" data-c="${c.id}">${H.esc(c.name)}</span>`).join('')}</div>
      ${all.length > 1 ? `<button class="btn small icon ${S.multi ? 'on' : ''}" id="h-multi" title="Mehrere Kameras gleichzeitig (bis zu 4, synchron)">⊞</button>` : ''}
      <input type="date" id="h-date" class="datein" title="Tag wählen"></div>
    <div class="hist">
      <div class="hist-main">
        <div class="hist-grid" id="h-grid">
        <div class="hist-player">
          <video id="h-video" playsinline muted></video>
          <div class="hist-live" id="h-live"></div>
          <div class="hist-prev" id="h-pv" hidden><video id="h-pvv" muted playsinline preload="auto"></video><img id="h-pvi" alt=""></div>
          <div class="hist-clock" id="h-clock"></div>
          <div class="hist-dragtime" id="h-dragtime" hidden></div>
          <div class="hist-gap" id="h-gap" hidden></div>
          <div class="hist-badge" id="h-badge"></div>
          <div class="hist-sub-name main" id="h-mainname"></div>
        </div>
        </div>
        <div class="hist-ctl">
          <button class="btn icon" id="h-evprev" title="Vorheriges Ereignis">⏮</button>
          <button class="btn icon" id="h-back" title="10 s zurück">−10s</button>
          <button class="btn primary icon play" id="h-play" title="Abspielen/Pause">▶</button>
          <button class="btn icon" id="h-fwd" title="10 s vor">+10s</button>
          <button class="btn icon" id="h-next" title="Nächstes Ereignis">⏭</button>
          <button class="btn icon speed" id="h-speed" title="Geschwindigkeit (antippen zum Wechseln)">1×</button>
          <span class="spacer"></span>
          <button class="btn icon" id="h-dl" title="Ausschnitt als MP4 herunterladen (30 s davor bis 90 s danach)">⬇</button>
          <button class="btn small live-btn" id="h-golive">● Live</button>
        </div>
        <div class="hist-evs" id="h-evs"></div>
      </div>
      <div class="hist-tl" id="h-tl">
        <canvas id="h-canvas"></canvas>
        <div class="tl-zoom"><button class="tl-zbtn" id="h-zin" title="Hineinzoomen"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5M8 11h6M11 8v6"/></svg></button><button class="tl-zbtn" id="h-zout" title="Herauszoomen"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5M8 11h6"/></svg></button></div>
      </div>
    </div>`;

  const video = H.$('#h-video'), cv = H.$('#h-canvas'), ctx = cv.getContext('2d'), tl = H.$('#h-tl');
  const gap = H.$('#h-gap'), clock = H.$('#h-clock'), liveBox = H.$('#h-live'), badge = H.$('#h-badge');
  const camObj = () => H.state.cams.find((c) => c.id === S.cam);
  let seekTimer = 0;

  // ---------------------------------------------------------------- Daten
  const viewSpan = () => tl.clientHeight * S.spp;
  // Immer nur eine Anfrage gleichzeitig; Wünsche während einer laufenden Anfrage werden danach einmal nachgeholt.
  const DL = { busy: false, again: false, againForce: false };
  async function ensureData(force = false) {
    if (DL.busy) { DL.again = true; DL.againForce ||= force; return DL.p; }
    const span = Math.max(viewSpan() * 2, 6 * 3600);
    // geladen werden muss, was sichtbar ist (Ansicht kann unabhängig von der Abspielposition gescrollt sein)
    const lo = Math.min(S.t, viewTop() - viewSpan()), hi = Math.max(S.t, viewTop());
    const cam = S.cam;
    // oben reicht das Fenster schon bis „jetzt“ -> Neues kommt über die regelmäßige Aktualisierung
    if (!force && S.winCam === cam && lo - span / 4 > S.win[0] && (hi + span / 8 < S.win[1] || S.win[1] >= now() - 30)) return;
    const mid = (lo + hi) / 2;
    const a = Math.min(lo, mid - span), b = Math.min(now() + 60, Math.max(hi, mid + span));
    DL.busy = true;
    let release; DL.p = new Promise((r) => (release = r));
    try {
      const r = await H.api(`/api/timeline?camera=${cam}&start=${a}&end=${b}`);
      if (cam !== S.cam) return;
      S.ranges = r.ranges; S.events = r.events; S.first = r.first; S.pre = r.pre_roll; S.win = [a, b]; S.winCam = cam;
      S.act = r.activity || []; S.actStep = r.activity_step || 10;
      renderEventStrip(); draw();
      loadPreviews(a, b, force);
    } catch {} finally {
      DL.busy = false; release();
      if (DL.again) { const f = DL.againForce; DL.again = DL.againForce = false; setTimeout(() => ensureData(f), 50); }
    }
  }
  const rangeAt = (t) => S.ranges.find(([a, b]) => t >= a - 0.5 && t < b);
  const nextRange = (t) => S.ranges.find(([a]) => a > t);
  const prevRange = (t) => [...S.ranges].reverse().find(([, b]) => b <= t);
  // Wiedergabe-Start, wenn an der Stelle nichts aufgenommen ist: nächste Aufnahme, sonst die letzte davor
  const playableFrom = (t) => { const n = nextRange(t); if (n) return n[0]; const p = prevRange(t); return p ? Math.max(p[0], p[1] - 30) : null; };

  // ---------------------------------------------------------------- Zeichnen
  // Ansicht und Abspielposition sind getrennt: S.top = Zeit am oberen Rand der Zeitachse.
  // Die rote Marke sitzt dort, wo S.t in der Ansicht liegt; Ziehen der Marke ändert die Zeit, Ziehen des
  // Hintergrunds scrollt nur die Ansicht.
  S.top = null; S.viewHold = 0;
  let pill = null;       // rote Marke wird gerade gezogen (Zeit wählen)
  const defaultTop = (h) => S.t + Math.min(h * 0.35, Math.max(26, (now() - S.t) / S.spp + 26)) * S.spp;
  const viewTop = () => (S.top ?? defaultTop(tl.clientHeight || 600));
  const playY = (h) => Math.round((viewTop() - S.t) / S.spp);
  // Marke im Blick behalten (beim Abspielen, Springen) – außer der Nutzer scrollt gerade selbst
  function follow(h) {
    if (S.top === null) return;
    if (pill || Date.now() < S.viewHold) return;
    const py = (S.top - S.t) / S.spp;
    if (py < h * 0.08 || py > h * 0.92) S.top = defaultTop(h);
  }
  function draw() {
    cancelAnimationFrame(S.raf);
    S.raf = requestAnimationFrame(() => {
      const w = tl.clientWidth, h = tl.clientHeight, dpr = devicePixelRatio || 1;
      if (cv.width !== w * dpr || cv.height !== h * dpr) { cv.width = w * dpr; cv.height = h * dpr; cv.style.width = w + 'px'; cv.style.height = h + 'px'; }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const cx = Math.round(w / 2);
      follow(h);
      if (S.top === null) S.top = defaultTop(h);
      S.top = Math.min(S.top, now() + h * 0.5 * S.spp);          // nicht beliebig weit in die Zukunft
      const top = S.top, py = Math.round((top - S.t) / S.spp);
      const yOf = (t) => (top - t) / S.spp;
      const tTop = top, tBot = top - h * S.spp;
      // ---- Zeitachse: Hintergrund-Bänder, feine Zeitstriche, gelbe Aktivitäts-Balken
      // keine Aufnahme = dunkler, Aufnahme = Grundton, Ereignis = rötlich getönt
      ctx.fillStyle = '#0a0d17'; ctx.fillRect(0, 0, w, h);
      for (const [a, b] of S.ranges) {
        const y1 = yOf(b), y2 = yOf(a); if (y2 < 0 || y1 > h) continue;
        ctx.fillStyle = '#151a2b'; ctx.fillRect(0, y1, w, Math.max(1, y2 - y1));
      }
      for (const e of S.events) {
        const y1 = yOf((e.end_ts || now()) + 2), y2 = yOf(e.start_ts - 2); if (y2 < 0 || y1 > h) continue;
        ctx.fillStyle = 'rgba(190, 60, 70, .26)'; ctx.fillRect(0, y1, w, Math.max(2, y2 - y1));
      }
      // Zukunft
      const yNow = yOf(now());
      if (yNow > 0) { ctx.fillStyle = 'rgba(255,255,255,.03)'; ctx.fillRect(0, 0, w, Math.min(h, yNow)); }
      // Zeitstriche links
      const minPx = 60 / S.spp;
      const minor = minPx >= 24 ? 15 : minPx >= 6 ? 60 : minPx >= 1.2 ? 300 : 900;
      const major = minPx >= 24 ? 300 : minPx >= 6 ? 900 : minPx >= 2 ? 1800 : minPx >= 0.5 ? 3600 : 3 * 3600;
      const tz = new Date().getTimezoneOffset() * 60;
      ctx.font = '10px Inter, system-ui, sans-serif'; ctx.textBaseline = 'middle';
      for (let t = Math.floor((tBot - tz) / minor) * minor + tz; t <= tTop; t += minor) {
        const y = Math.round(yOf(t)) + .5; const isMaj = ((t - tz) % major + major) % major === 0;
        ctx.fillStyle = isMaj ? '#6b7592' : '#3a4460';
        ctx.fillRect(0, y, isMaj ? 14 : 7, 1);
        if (isMaj) {
          const d = new Date(t * 1000);
          ctx.fillStyle = '#7f89a6';
          ctx.fillText(d.getHours() === 0 && d.getMinutes() === 0 ? dayLabel(t) : hm(t), 18, y);
        }
      }
      // gelbe Aktivitäts-Balken: je breiter, desto mehr Bewegung
      const pitch = 6, barH = 3.2, maxW = Math.min(46, w * 0.16), minW = 5;
      const binS = pitch * S.spp;
      const lvlOf = (m, o) => Math.min(1, Math.sqrt(Math.max(m, 0) / 0.06)) * 0.85 + Math.min(1, o / 3) * 0.15;
      const bins = new Map();
      const step = S.actStep || 10;
      if (binS >= step) {                         // herausgezoomt: mehrere Messwerte je Balken -> Maximum
        for (const [t, m, o] of S.act) {
          const k = Math.floor((top - t) / binS), lvl = lvlOf(m, o);
          if (lvl > (bins.get(k) ?? -1)) bins.set(k, lvl);
        }
      } else {                                    // hineingezoomt: jeder Balken nimmt den Messwert seines Zeitschritts
        const byTs = new Map(S.act.map(([t, m, o]) => [t, lvlOf(m, o)]));
        const kMax = Math.ceil(h / pitch) + 1;
        for (let k = 0; k <= kMax; k++) {
          const t = top - (k + 0.5) * binS, v = byTs.get(Math.floor(t / step) * step);
          if (v !== undefined) bins.set(k, v);
        }
      }
      const recAt = (t) => S.ranges.some(([a, b]) => t >= a && t < b);
      for (let k = 0, y = pitch / 2; y < h + pitch; k++, y += pitch) {
        const t = top - (k + 0.5) * binS;
        if (t > now()) continue;
        const lvl = bins.get(k);
        if (lvl === undefined) {
          if (recAt(t)) { ctx.fillStyle = 'rgba(234,179,8,.35)'; ctx.beginPath(); ctx.arc(cx, y, 1.3, 0, 7); ctx.fill(); }
          continue;
        }
        const bw = lvl < 0.02 ? 3 : minW + (maxW - minW) * lvl;
        ctx.fillStyle = lvl < 0.02 ? 'rgba(234,179,8,.45)' : `rgba(250,190,20,${0.65 + 0.35 * lvl})`;
        ctx.beginPath(); ctx.roundRect(cx - bw / 2, y - barH / 2, bw, barH, barH / 2); ctx.fill();
      }
      // Jetzt-Linie
      if (yNow >= 0 && yNow <= h) { ctx.setLineDash([3, 3]); ctx.strokeStyle = 'rgba(248,113,113,.55)'; ctx.beginPath(); ctx.moveTo(0, yNow); ctx.lineTo(w, yNow); ctx.stroke(); ctx.setLineDash([]); }
      // Abspielposition (rote Marke – zum Ziehen); außerhalb der Ansicht: Pfeil am Rand
      const label = hms(S.t);
      ctx.font = '700 11px Inter, system-ui, sans-serif';
      const tw = ctx.measureText(label).width + 16;
      const lx = Math.round(cx - tw / 2);
      ctx.fillStyle = '#dc2626';
      if (py >= -11 && py <= h + 11) {
        ctx.fillRect(0, py - 1, w, 2);
        S.pillBox = [lx - 10, py - 16, lx + tw + 10, py + 16];
        if (!pill) {                                  // beim Ziehen steht die Zeit groß über dem Video
          ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = 6;
          ctx.beginPath(); ctx.roundRect(lx, py - 10, tw, 20, 10); ctx.fill();
          ctx.shadowBlur = 0;
          ctx.fillStyle = '#fff'; ctx.fillText(label, lx + 8, py + 1);
        }
      } else {
        const up = py < 0, y = up ? 14 : h - 14;
        ctx.beginPath(); ctx.roundRect(lx, y - 11, tw, 22, 11); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.fillText((up ? '▲ ' : '▼ ') + label, lx + 6, y + 1);
        S.pillBox = null; S.edgeBox = [lx, y - 11, lx + tw, y + 11];
      }
      clock.textContent = `${new Date(S.t * 1000).toLocaleDateString('de-DE')} ${hms(S.t)}`;
    });
  }

  // ---------------------------------------------------------------- Wiedergabe
  function mediaFor(t) {
    const f = S.frags.find((x) => t >= x.t && t < x.t + x.d + 0.01);
    return f ? f.m + (t - f.t) : null;
  }
  function timeFor(m) {
    for (let i = S.frags.length - 1; i >= 0; i--) { const f = S.frags[i]; if (m >= f.m) return f.t + Math.min(f.d, m - f.m); }
    return null;
  }
  function stopLive() {
    S.followers.forEach((f) => f.live(false));
    S.live = false; clearInterval(S.liveTimer); if (S.tile) { S.tile.destroy(); S.tile = null; } liveBox.innerHTML = ''; liveBox.hidden = true; video.hidden = false;
    H.$('#h-golive').classList.remove('on');
    if (badge.classList.contains('live')) { badge.textContent = ''; badge.className = 'hist-badge'; }
  }
  async function goLive() {
    S.live = true; S.playing = false; destroyHls(); video.pause(); video.hidden = true; gap.hidden = true;
    S.followers.forEach((f) => f.live(true));
    H.$('#h-golive').classList.add('on'); setPlayIcon();
    const cam = camObj(); liveBox.hidden = false; liveBox.innerHTML = '';
    if (S.tile) S.tile.destroy();
    S.tile = H.camTile(cam, { big: true }); liveBox.append(S.tile);
    clearInterval(S.liveTimer);
    S.liveTimer = setInterval(() => { if (document.hidden) return; S.t = now(); draw(); }, 1000);
    S.t = now(); S.top = null; S.viewHold = 0; badge.textContent = 'LIVE'; badge.className = 'hist-badge live'; await ensureData(true); draw();
  }
  function destroyHls() { if (S.hls) { S.hls.destroy(); S.hls = null; } S.frags = []; S.pl = [0, 0]; video.removeAttribute('src'); }

  async function seek(t, play = S.playing, opts = {}) {
    clearTimeout(seekTimer);
    const token = ++S.seq;                       // nur die letzte Anfrage zählt
    if (S.live) stopLive();
    S.t = Math.min(t, now());
    { const h = tl.clientHeight, py = (viewTop() - S.t) / S.spp; if (py < 0 || py > h) { S.top = null; S.viewHold = 0; } }   // Sprung außerhalb der Ansicht -> mitnehmen
    draw();
    await ensureData();
    if (S.t < S.win[0] || S.t > S.win[1]) await ensureData(true);
    if (token !== S.seq) return;
    const r = rangeAt(S.t);
    if (!r) {
      // Abspielen gewünscht, aber hier keine Aufnahme (z. B. nur Ereignis-Aufnahme): zur nächsten springen
      if (play && !opts.noSkip) { const to = playableFrom(S.t); if (to !== null) return seek(to, true, { noSkip: true }); }
      video.pause(); video.hidden = true; S.playing = false; setPlayIcon();
      const n = nextRange(S.t), pr = prevRange(S.t);
      gap.hidden = false;
      gap.innerHTML = `<div>Keine Aufnahme um ${hms(S.t)}</div><div class="row">`
        + (pr ? `<button class="btn small" id="h-jprev">◀ ${hm(Math.max(pr[0], pr[1] - 30))}</button>` : '')
        + (n ? `<button class="btn small primary" id="h-jump">Nächste ${hm(n[0])} ▶</button>` : '') + '</div>';
      const j = H.$('#h-jump'); if (j) j.onclick = () => seek(n[0], true, { noSkip: true });
      const jp = H.$('#h-jprev'); if (jp) jp.onclick = () => seek(Math.max(pr[0], pr[1] - 30), true, { noSkip: true });
      badge.textContent = ''; badge.className = 'hist-badge';
      S.followers.forEach((f) => f.sync(S.t, false, S.speed));
      return;
    }
    gap.hidden = true; video.hidden = false;
    let m = mediaFor(S.t);
    if (m === null) {
      await loadPlaylist(Math.max(r[0], S.t - 2));
      if (token !== S.seq) return;
      m = mediaFor(S.t);
    }
    if (m !== null) { try { video.currentTime = m; } catch {} }
    badge.textContent = r[2] ? 'Ereignis' : 'Daueraufnahme'; badge.className = 'hist-badge';
    if (play) { video.playbackRate = S.speed; video.play().catch(() => {}); S.playing = true; } else video.pause();
    setPlayIcon();
    S.followers.forEach((f) => f.sync(S.t, play, S.speed));
  }

  async function loadPlaylist(start) {
    S.loading = true;
    const end = Math.min(now(), start + 3600);
    const url = `/api/cameras/${S.cam}/vod.m3u8?start=${start.toFixed(1)}&end=${end.toFixed(1)}`;
    let text;
    try { text = await (await fetch(url)).text(); } catch { S.loading = false; return; }
    S.frags = parsePlaylist(text);
    if (!S.frags.length) { S.loading = false; return; }
    const last = S.frags[S.frags.length - 1];
    S.pl = [S.frags[0].t, last.t + last.d];
    if (S.hls) { S.hls.destroy(); S.hls = null; }
    const Hls = await loadHls();
    await new Promise((resolve) => {
      if (Hls && Hls.isSupported()) {
        S.hls = new Hls({ maxBufferLength: 20, backBufferLength: 30, enableWorker: true, startPosition: -1 });
        S.hls.on(Hls.Events.MANIFEST_PARSED, resolve);
        S.hls.on(Hls.Events.ERROR, (_, d) => { if (d.fatal) { console.warn('hls', d); resolve(); } });
        S.hls.loadSource(url); S.hls.attachMedia(video);
      } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
        video.src = url; video.addEventListener('loadedmetadata', resolve, { once: true });
      } else resolve();
      setTimeout(resolve, 8000);
    });
    S.loading = false;
  }

  video.addEventListener('timeupdate', async () => {
    if (S.live || S.dragging || S.loading) return;
    const t = timeFor(video.currentTime);
    if (t === null) return;
    S.t = t; draw();
    S.followers.forEach((f) => f.sync(t, S.playing && !video.paused, S.speed));
    if (S.playing && S.pl[1] - t < 20 && S.pl[1] < now() - 5) {
      const n = S.ranges.find(([a, b]) => b > S.pl[1] + 0.5);
      if (n && !S.loading) { const keep = S.t; await loadPlaylist(Math.max(n[0], S.pl[1] - 4)); await seek(Math.max(keep, n[0]), true); }
    }
  });
  video.addEventListener('ended', async () => {
    if (S.live) return;
    const n = nextRange(S.pl[1] - 0.5);
    if (n) await seek(n[0], true); else { S.playing = false; setPlayIcon(); }
  });
  const setPlayIcon = () => { H.$('#h-play').textContent = S.playing && !S.live ? '⏸' : '▶'; };

  // ---------------------------------------------------------------- Bedienung Zeitachse
  let drag = null;       // Hintergrund ziehen = Ansicht scrollen
  let edgeRaf = 0;
  const holdView = () => { S.viewHold = Date.now() + 6000; };
  const yIn = (e) => e.clientY - cv.getBoundingClientRect().top;
  const inBox = (b, e) => { if (!b) return false; const r = cv.getBoundingClientRect(); const x = e.clientX - r.left, y = e.clientY - r.top; return x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]; };
  const onPill = (e) => {
    if (inBox(S.pillBox, e)) return true;
    const py = playY(tl.clientHeight);                   // auch die rote Linie selbst greifen (±10 px)
    return py >= 0 && py <= tl.clientHeight && Math.abs(yIn(e) - py) <= (e.pointerType === 'touch' ? 24 : 10);   // Finger: größerer Griffbereich
  };
  // Vorschau beim Ziehen: vorab abgelegte Vorschau-Bilder (sofort da); Rückfall auf ein Standbild aus der Aufnahme
  const pvBox = H.$('#h-pv'), pvVid = H.$('#h-pvv'), pvImg = H.$('#h-pvi'), dragTime = H.$('#h-dragtime');
  const PV = { cam: null, hours: new Map(), win: [0, 0], busy: false, blobs: new Map(), ct: 0 };
  async function loadPreviews(a, b, force = false) {
    if (PV.cam !== S.cam) {
      PV.cam = S.cam; PV.hours.clear(); PV.win = [0, 0]; pvVid.removeAttribute('src'); pvVid.dataset.h = '';
      PV.blobs.forEach((u) => { if (u !== 'loading') URL.revokeObjectURL(u); }); PV.blobs.clear();
    }
    const cur = Math.floor(now() / 3600);
    if (!force && a >= PV.win[0] && b <= PV.win[1]) return;
    if (PV.loading) return;
    PV.loading = true;
    try {
      const r = await H.api(`/api/cameras/${S.cam}/previews?start=${Math.floor(a)}&end=${Math.ceil(b)}`);
      if (PV.cam !== S.cam) return;
      for (const e of r.hours || []) PV.hours.set(e.h, e);
      PV.win = [a, Math.min(b, cur * 3600)];          // laufende Stunde immer wieder nachladen
    } catch {} finally { PV.loading = false; }
  }
  const findIdx = (ts, ds) => { let lo = 0, hi = ts.length - 1, r = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (ts[m] <= ds) { r = m; lo = m + 1; } else hi = m - 1; } return r; };
  function previewFrame(t) {
    let h = Math.floor(t / 3600), e = PV.hours.get(h), i = e ? findIdx(e.ts, Math.round((t - h * 3600) * 10)) : -1;
    if (e && i < 0) { const p = PV.hours.get(h - 1); if (p && p.ts.length) { e = p; h -= 1; i = p.ts.length - 1; } else i = 0; }
    if (!e && PV.hours.get(h - 1)?.ts.length && t - h * 3600 < 60) { e = PV.hours.get(h - 1); h -= 1; i = e.ts.length - 1; }
    if (!e || !e.ts.length) return null;
    const at = h * 3600 + e.ts[i] / 10;
    return Math.abs(at - t) > 600 ? null : { e, i };       // mehr als 10 min daneben -> nicht passend
  }
  let fbTimer = 0;
  const IMG = { busy: false, want: '', shown: '' };
  function showImg(url) {           // höchstens ein Bild gleichzeitig laden, das zuletzt gewünschte gewinnt
    IMG.want = url;
    if (IMG.busy || url === IMG.shown) { if (url === IMG.shown) { pvImg.hidden = false; pvVid.hidden = true; } return; }
    IMG.busy = true;
    const n = new Image();
    const done = (ok) => {
      IMG.busy = false;
      if (ok) { IMG.shown = url; if (!pvBox.hidden) { pvImg.src = url; pvImg.hidden = false; pvVid.hidden = true; } }
      if (IMG.want !== url && !pvBox.hidden) showImg(IMG.want);
    };
    n.onload = () => done(true); n.onerror = () => done(false);
    n.src = url;
  }
  function previewAt(t) {
    pvBox.hidden = false; gap.hidden = true;
    const f = previewFrame(t);
    if (f && f.e.v) {
      PV.ct = (f.i + 0.5) / f.e.fps;
      const blob = PV.blobs.get(f.e.h);
      if (blob && blob !== 'loading') {
        if (pvVid.dataset.h !== String(f.e.h)) { pvVid.dataset.h = String(f.e.h); pvVid.src = blob; }
        const go = () => { try { pvVid.currentTime = PV.ct; } catch {} };
        if (pvVid.readyState >= 1) go(); else pvVid.addEventListener('loadedmetadata', go, { once: true });
        pvVid.hidden = false; pvImg.hidden = true; return;
      }
      if (!blob) {          // Stunden-Video einmal komplett laden (klein) – dann ist jedes Bild sofort erreichbar
        PV.blobs.set(f.e.h, 'loading');
        fetch(f.e.v).then((r) => (r.ok ? r.blob() : Promise.reject())).then((b) => {
          PV.blobs.set(f.e.h, URL.createObjectURL(b));
          for (const k of [...PV.blobs.keys()].slice(0, Math.max(0, PV.blobs.size - 4))) { const u = PV.blobs.get(k); if (u && u !== 'loading') URL.revokeObjectURL(u); PV.blobs.delete(k); }
          if (pill) previewAt(S.t);
        }).catch(() => PV.blobs.delete(f.e.h));
      }
    }
    if (f && f.e.img) { showImg(f.e.img + f.e.ms[f.i] + '.jpg'); return; }
    // keine Vorschau-Bilder (z. B. ältere Aufnahmen): Standbild aus der Aufnahme, gedrosselt
    clearTimeout(fbTimer);
    if (!rangeAt(t)) return;
    fbTimer = setTimeout(() => {
      if (pill) showImg(`/api/cameras/${S.cam}/frame_at.jpg?t=${Math.round(t / 2) * 2}&w=640`);
    }, 180);
  }
  function pillTo(y) {
    const h = tl.clientHeight;
    S.t = Math.min(now(), S.top - Math.max(0, Math.min(h, y)) * S.spp);
    dragTime.textContent = hms(S.t) + (rangeAt(S.t) ? '' : ' · keine Aufnahme');
    previewAt(S.t);
    draw(); ensureData();
  }
  // Vorschau ausblenden, sobald das Video an der neuen Stelle steht
  const hidePreview = () => { pvBox.hidden = true; };
  video.addEventListener('seeked', () => { if (!pill) setTimeout(hidePreview, 60); });
  video.addEventListener('playing', () => { if (!pill) hidePreview(); });
  // Marke nahe am oberen/unteren Rand -> Zeitachse scrollt mit (schneller, je näher am Rand)
  function edgeLoop() {
    cancelAnimationFrame(edgeRaf);
    if (!pill) return;
    const h = tl.clientHeight, y = pill.y, zone = Math.min(70, h * 0.15);
    let v = 0;
    if (y < zone) v = (zone - y) / zone;
    else if (y > h - zone) v = -(y - (h - zone)) / zone;
    if (v && pill.moved) {
      S.top = Math.min(now() + h * 0.5 * S.spp, S.top + v * v * Math.sign(v) * 6 * S.spp);   // max. ~6 px pro Bild
      pillTo(y);
    }
    edgeRaf = requestAnimationFrame(edgeLoop);
  }
  const scheduleSeek = () => { clearTimeout(seekTimer); seekTimer = setTimeout(() => seek(S.t), 280); };
  cv.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) { zoom(e.deltaY > 0 ? 1.25 : 0.8, yIn(e)); return; }
    S.top = viewTop() - e.deltaY * S.spp * 0.6; holdView(); draw(); ensureData();      // nur die Ansicht scrollen
  }, { passive: false });
  cv.addEventListener('pointermove', (e) => {
    if (!pill && !drag) { cv.style.cursor = onPill(e) ? 'ns-resize' : 'grab'; }
  });
  cv.addEventListener('pointerdown', (e) => {
    cv.setPointerCapture(e.pointerId);
    S.top = viewTop();
    if (inBox(S.edgeBox, e) && !S.pillBox) { S.top = defaultTop(tl.clientHeight); draw(); return; }   // Pfeil: zur Marke springen
    if (onPill(e)) {
      pill = { y: yIn(e), y0: yIn(e), wasPlaying: S.playing, wasLive: S.live, off: yIn(e) - playY(tl.clientHeight) };
      S.dragging = true; video.pause();
      dragTime.textContent = hms(S.t); dragTime.hidden = false;
      cv.style.cursor = 'grabbing'; edgeLoop(); draw();
      return;
    }
    drag = { y: e.clientY, top: S.top, moved: false };
    cv.style.cursor = 'grabbing';
  });
  cv.addEventListener('pointermove', (e) => {
    if (pill) {
      if (!pill.moved && Math.abs(yIn(e) - pill.y0) < 4) return;       // noch kein echtes Ziehen
      if (!pill.moved) { pill.moved = true; if (S.live) stopLive(); }
      pill.y = yIn(e) - pill.off; pillTo(pill.y); return;
    }
    if (!drag) return;
    const dy = e.clientY - drag.y;
    if (Math.abs(dy) > 3) drag.moved = true;
    if (drag.moved) { S.top = drag.top + dy * S.spp; holdView(); draw(); ensureData(); }
  });
  const release = (e) => {
    cv.style.cursor = '';
    if (pill) {
      const p = pill; pill = null; S.dragging = false; cancelAnimationFrame(edgeRaf); holdView();
      dragTime.hidden = true;
      if (!p.moved) { hidePreview(); if (p.wasLive) { draw(); return; } if (p.wasPlaying) video.play().catch(() => {}); draw(); return; }
      setTimeout(hidePreview, 4000);                    // Sicherheitsnetz, falls kein „seeked“ kommt
      seek(S.t, p.wasPlaying || p.wasLive); draw(); return;
    }
    if (!drag) return;
    const d = drag; drag = null;
    if (d.moved || e.type === 'pointercancel') return;
    // Klick: auf Ereignis-Marker springen, sonst an die Stelle
    const t = S.top - yIn(e) * S.spp;
    const hit = S.events.find((ev) => Math.abs(t - ev.start_ts) < 8 * S.spp || (t >= ev.start_ts && t <= (ev.end_ts || now())));
    holdView();
    seek(Math.min(now(), hit ? hit.start_ts - S.pre : t), true);
  };
  cv.addEventListener('pointerup', release);
  cv.addEventListener('pointercancel', release);
  function zoom(f, anchorY = null) {
    const h = tl.clientHeight;
    const y = anchorY ?? Math.max(0, Math.min(h, playY(h)));     // Zoom um Mauszeiger bzw. die Marke
    const tAt = viewTop() - y * S.spp;
    S.spp = Math.min(240, Math.max(0.5, S.spp * f));
    S.top = tAt + y * S.spp;
    ensureData(); draw();
  }
  H.$('#h-zin').onclick = () => zoom(0.66);
  H.$('#h-zout').onclick = () => zoom(1.5);
  new ResizeObserver(draw).observe(tl);
  // Handy: Zeitachse füllt den Rest des Bildschirms (kein Scrollen der Seite nötig)
  const fitTl = () => {
    if (innerWidth > 860) { tl.style.height = ''; H.main.style.paddingBottom = ''; return; }
    // Seite unten nur so weit freihalten, wie die Navigationsleiste hoch ist – dann passt alles ohne Scrollen
    const nav = document.querySelector('.nav'), navH = nav ? nav.getBoundingClientRect().height : 70;
    H.main.style.paddingBottom = `${Math.round(navH + 12)}px`;
    const pad = navH + 12;
    tl.style.height = Math.max(200, Math.round(innerHeight - pad - (tl.getBoundingClientRect().top + scrollY))) + 'px';
    if (scrollY) scrollTo(0, 0);
  };
  addEventListener('resize', fitTl); requestAnimationFrame(fitTl); setTimeout(fitTl, 400);
  // Ereignis-Leiste oder Mehrfach-Ansicht ändern die Höhe darüber -> Zeitachse neu einpassen
  const fitRO = new ResizeObserver(() => fitTl());
  [H.$('#h-evs'), H.$('.hist-player')?.parentElement].filter(Boolean).forEach((x) => fitRO.observe(x));

  // ---------------------------------------------------------------- Knöpfe
  H.$('#h-play').onclick = () => {
    if (S.live) {                                   // Live -> letzte Aufnahme abspielen
      const last = S.ranges[S.ranges.length - 1];
      seek(last ? (last[1] > now() - 60 ? now() - 30 : Math.max(last[0], last[1] - 30)) : now() - 30, true);
      return;
    }
    if (S.playing) { video.pause(); S.playing = false; S.followers.forEach((f) => f.video.pause()); } else { seek(S.t, true); return; }
    setPlayIcon();
  };
  H.$('#h-back').onclick = () => seek(S.t - 10);
  H.$('#h-fwd').onclick = () => seek(S.t + 10);
  H.$('#h-evprev').onclick = () => { const e = [...S.events].reverse().find((x) => x.start_ts - S.pre < S.t - 3); if (e) seek(e.start_ts - S.pre, true); };
  H.$('#h-next').onclick = () => { const e = S.events.find((x) => x.start_ts - S.pre > S.t + 1); if (e) seek(e.start_ts - S.pre, true); else goLive(); };
  H.$('#h-speed').onclick = (e) => {
    S.speed = SPEEDS[(SPEEDS.indexOf(S.speed) + 1) % SPEEDS.length]; video.playbackRate = S.speed;
    e.currentTarget.textContent = `${S.speed}×`; e.currentTarget.classList.toggle('on', S.speed !== 1);
    S.followers.forEach((f) => { try { f.video.playbackRate = S.speed; } catch {} });
  };
  H.$('#h-golive').onclick = goLive;
  H.$('#h-dl').onclick = () => {
    const r = rangeAt(S.t); if (!r) return H.toast('An dieser Stelle gibt es keine Aufnahme');
    const a = Math.max(r[0], S.t - 30), b = Math.min(r[1] + 0, S.t + 90);
    location.href = `/api/cameras/${S.cam}/export.mp4?start=${a.toFixed(1)}&end=${b.toFixed(1)}`;
  };
  const setMain = async (id) => {
    S.cam = id; destroyHls(); S.win = [0, 0];
    if (S.multi) { S.sel = [id, ...S.sel.filter((x) => x !== id)]; }
    buildFollowers();
    if (S.live) goLive(); else { await ensureData(true); seek(S.t); }
  };
  function buildFollowers() {
    S.followers.forEach((f) => f.destroy()); S.followers = [];
    const grid = H.$('#h-grid');
    grid.classList.toggle('multi', S.multi && S.sel.length > 1);
    grid.dataset.n = String(S.multi ? S.sel.length : 1);
    H.$('#h-mainname').textContent = S.multi && S.sel.length > 1 ? (camObj()?.name || '') : '';
    if (S.multi) {
      for (const id of S.sel.slice(1)) {
        const cam = H.state.cams.find((c) => c.id === id); if (!cam) continue;
        const f = makeFollower(cam, (cid) => setMain(cid));
        grid.append(f.el); S.followers.push(f);
        if (S.live) f.live(true);
      }
    }
    H.$$('#h-cams .chip').forEach((x) => x.classList.toggle('on', S.sel.includes(x.dataset.c)));
    H.$$('#h-cams .chip').forEach((x) => x.classList.toggle('main', S.multi && x.dataset.c === S.cam));
    try { localStorage.setItem('camspire_hist_multi', JSON.stringify(S.multi ? S.sel : [])); } catch {}
  }
  H.$$('#h-cams .chip').forEach((c) => (c.onclick = async () => {
    const id = c.dataset.c;
    if (!S.multi) { S.sel = [id]; return setMain(id); }
    if (S.sel.includes(id)) {
      if (S.sel.length === 1) return;
      S.sel = S.sel.filter((x) => x !== id);
      if (id === S.cam) return setMain(S.sel[0]);
    } else {
      if (S.sel.length >= 4) { H.toast('Höchstens 4 Kameras gleichzeitig'); return; }
      S.sel.push(id);
    }
    buildFollowers();
    if (!S.live) S.followers.forEach((f) => f.sync(S.t, S.playing, S.speed));
  }));
  const mb = H.$('#h-multi');
  if (mb) mb.onclick = () => {
    S.multi = !S.multi; mb.classList.toggle('on', S.multi);
    if (S.multi && S.sel.length < 2) {
      const other = all.find((c) => c.id !== S.cam); if (other) S.sel = [S.cam, other.id];
      H.toast('Weitere Kameras oben antippen (bis zu 4) – sie laufen synchron zur Hauptkamera');
    }
    if (!S.multi) S.sel = [S.cam];
    buildFollowers();
    if (!S.live) S.followers.forEach((f) => f.sync(S.t, S.playing, S.speed));
  };
  buildFollowers();
  const dateIn = H.$('#h-date');
  const setDate = () => { const d = new Date(S.t * 1000); dateIn.value = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  setDate();
  dateIn.onchange = async () => {
    const [y, m, d] = dateIn.value.split('-').map(Number); if (!y) return;
    const end = Math.min(now(), new Date(y, m - 1, d, 23, 59, 59).getTime() / 1000);
    S.t = end; S.win = [0, 0]; await ensureData(true);
    const dayStart = new Date(y, m - 1, d).getTime() / 1000;
    const last = [...S.ranges].reverse().find(([a, b]) => a < end && b > dayStart);
    seek(last ? Math.min(last[1] - 5, end) : end);
  };

  let stripSig = '';
  function renderEventStrip() {
    const box = H.$('#h-evs');
    const evs = [...S.events].reverse().slice(0, 40);
    const sig = S.cam + ':' + evs.map((e) => e.id + (e.sub_label || '')).join(',');
    if (sig === stripSig) return;
    stripSig = sig;
    box.innerHTML = evs.length ? evs.map((e) => `<div class="hev" data-t="${e.start_ts}">
        ${e.thumb_url ? `<img src="${e.thumb_url}" loading="lazy" alt="">` : '<div class="noimg"></div>'}
        <div><b style="color:${GCOL[e.grp] || '#ccc'}">${H.esc(e.sub_label || LABEL[e.label] || e.label)}</b><span>${hms(e.start_ts)}</span></div></div>`).join('')
      : '<div class="muted" style="padding:6px 2px">Keine Ereignisse in diesem Zeitraum</div>';
    H.$$('.hev', box).forEach((el) => (el.onclick = () => seek(Number(el.dataset.t) - S.pre, true)));
  }

  // Start
  await ensureData(true);
  if (S.live) await goLive(); else await seek(S.t, true);
  const keys = (e) => {
    if (e.target.closest('input,textarea,select')) return;
    if (e.key === ' ') { e.preventDefault(); H.$('#h-play').click(); }
    if (e.key === 'ArrowLeft') seek(S.t - (e.shiftKey ? 60 : 5));
    if (e.key === 'ArrowRight') seek(S.t + (e.shiftKey ? 60 : 5));
  };
  document.addEventListener('keydown', keys);
  // App im Hintergrund: Wiedergabe anhalten (sonst dekodiert das Handy das Video weiter)
  const onHide = () => { if (document.hidden && S.playing && !S.live) H.$('#h-play')?.click(); };
  document.addEventListener('visibilitychange', onHide);
  const refresh = setInterval(() => { if (!document.hidden && S.t > now() - viewSpan()) ensureData(true); }, 15000);
  // Folger auch im Pausenzustand regelmäßig nachziehen (z. B. nach Sprüngen)
  const fsync = setInterval(() => { if (!document.hidden && !S.live && !S.playing) S.followers.forEach((f) => f.sync(S.t, false, S.speed)); }, 1500);
  return () => { removeEventListener('resize', fitTl); fitRO.disconnect(); H.main.style.paddingBottom = ''; clearInterval(fsync); S.followers.forEach((f) => f.destroy()); destroyHls(); clearInterval(S.liveTimer); clearInterval(refresh); document.removeEventListener('keydown', keys); document.removeEventListener('visibilitychange', onHide); if (S.tile) S.tile.destroy(); liveBox.innerHTML = ''; };
}
