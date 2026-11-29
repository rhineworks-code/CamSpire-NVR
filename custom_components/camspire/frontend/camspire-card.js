/* CamSpire-Karte für Home Assistant: Live-Bild + Mini-Zeitachse der letzten Stunden + letzte Ereignisse.
 *
 *   type: custom:camspire-card
 *   camera: camera.camspire_einfahrt
 *   hours: 24          # optional, Länge der Zeitachse
 *   events: 6          # optional, Anzahl Vorschaubilder (0 = aus)
 *   title: Einfahrt    # optional
 */
const COLORS = { person: '#5eead4', vehicle: '#818cf8', animal: '#fbbf24', package: '#f0a35e', doorbell: '#f472b6' };
const LABEL = { person: 'Person', car: 'Auto', truck: 'LKW', bus: 'Bus', motorcycle: 'Motorrad', bicycle: 'Fahrrad',
  dog: 'Hund', cat: 'Katze', bird: 'Vogel', doorbell: 'Klingel', package: 'Paket abgelegt', package_taken: 'Paket weggenommen' };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hm = (ts) => new Date(ts * 1000).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });

class CamSpireCard extends HTMLElement {
  static getStubConfig(hass) {
    const cam = Object.keys(hass.states).find((e) => e.startsWith('camera.') && hass.states[e].attributes.camspire_id);
    return { camera: cam || 'camera.camspire_kamera', hours: 24, events: 6 };
  }

  static getConfigForm() {
    return {
      schema: [
        { name: 'camera', required: true, selector: { entity: { domain: 'camera', integration: 'camspire' } } },
        { name: 'title', selector: { text: {} } },
        { type: 'grid', name: '', schema: [
          { name: 'hours', selector: { number: { min: 1, max: 168, mode: 'box', unit_of_measurement: 'h' } } },
          { name: 'events', selector: { number: { min: 0, max: 20, mode: 'box' } } }] },
      ],
      computeLabel: (s) => ({ camera: 'Kamera', title: 'Titel', hours: 'Zeitachse (Stunden)', events: 'Vorschaubilder' }[s.name]),
    };
  }

  setConfig(config) {
    if (!config.camera) throw new Error('„camera“ fehlt (z. B. camera.camspire_einfahrt)');
    this._cfg = { hours: 24, events: 6, ...config };
    this._events = []; this._loaded = false;
    if (!this.shadowRoot) this.attachShadow({ mode: 'open' });
    this._render();
  }

  set hass(hass) {
    const first = !this._hass;
    this._hass = hass;
    if (this._live) this._live.hass = hass;
    const st = hass.states[this._cfg.camera];
    const name = this.shadowRoot.querySelector('.name');
    if (name) name.textContent = this._cfg.title || st?.attributes.friendly_name?.replace(/^CamSpire /, '') || this._cfg.camera;
    if (first) this._init();
  }

  getCardSize() { return 6; }
  getGridOptions() { return { columns: 12, rows: 6, min_rows: 4 }; }

  connectedCallback() {
    if (this._hass && !this._timer) this._init();
  }

  disconnectedCallback() {
    clearInterval(this._timer); this._timer = null;
    if (this._unsub) { this._unsub.then((u) => u()).catch(() => {}); this._unsub = null; }
  }

  async _init() {
    clearInterval(this._timer);
    this._timer = setInterval(() => this._load(), 60000);
    this._load();
    if (!this._unsub) {
      this._unsub = this._hass.connection.subscribeEvents((e) => {
        const st = this._hass.states[this._cfg.camera];
        if (e.data?.camera === st?.attributes.camspire_id) setTimeout(() => this._load(), e.data.action === 'new' ? 300 : 1500);
      }, 'camspire_event');
    }
    if (!this._live) {
      try {
        const helpers = await window.loadCardHelpers();
        this._live = await helpers.createCardElement({ type: 'picture-entity', entity: this._cfg.camera, camera_view: 'live', show_name: false, show_state: false });
        this._live.hass = this._hass;
        this.shadowRoot.querySelector('.live').replaceChildren(this._live);
      } catch (e) { /* Live-Bild nicht verfügbar */ }
    }
  }

  async _load() {
    if (!this._hass) return;
    try {
      const r = await this._hass.callWS({ type: 'camspire/events', camera: this._cfg.camera, hours: Number(this._cfg.hours) || 24 });
      this._events = r.events; this._now = r.now; this._loaded = true; this._error = null;
    } catch (e) { this._error = e.message || String(e); }
    this._renderTimeline();
  }

  _render() {
    this.shadowRoot.innerHTML = `
      <style>
        :host { display: block; }
        ha-card { overflow: hidden; }
        .head { display: flex; align-items: center; gap: 8px; padding: 12px 16px 8px; }
        .name { font-size: 16px; font-weight: 600; flex: 1; }
        .badge { font-size: 12px; color: var(--secondary-text-color); }
        .live { position: relative; background: #000; aspect-ratio: 16/9; }
        .live > * { display: block; }
        .tl { padding: 10px 16px 4px; }
        .bar { position: relative; height: 28px; border-radius: 8px; background: var(--secondary-background-color, rgba(127,127,127,.12)); cursor: default; }
        .m { position: absolute; top: 4px; bottom: 4px; min-width: 4px; border-radius: 3px; cursor: pointer; transform: translateX(-2px); opacity: .9; }
        .m:hover { opacity: 1; outline: 2px solid var(--primary-text-color); z-index: 2; }
        .m.prot::after { content: ''; position: absolute; left: 50%; top: -5px; width: 5px; height: 5px; margin-left: -2.5px; border-radius: 50%; background: #fbbf24; }
        .ticks { display: flex; justify-content: space-between; font-size: 10px; color: var(--secondary-text-color); margin-top: 3px; }
        .legend { display: flex; gap: 10px; flex-wrap: wrap; font-size: 11px; color: var(--secondary-text-color); margin: 6px 0 2px; }
        .legend i { display: inline-block; width: 8px; height: 8px; border-radius: 2px; margin-right: 4px; }
        .row { display: flex; gap: 8px; overflow-x: auto; padding: 8px 16px 14px; scrollbar-width: thin; }
        .ev { flex: 0 0 auto; width: 104px; cursor: pointer; }
        .ev img { width: 104px; height: 72px; object-fit: cover; border-radius: 8px; display: block; background: #222; }
        .ev .t { font-size: 11px; margin-top: 3px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .ev .t b { font-weight: 600; }
        .empty, .err { font-size: 12px; color: var(--secondary-text-color); padding: 4px 0; }
        .err { color: var(--error-color); }
        .pop { position: absolute; inset: 0; background: rgba(0,0,0,.92); z-index: 5; display: flex; flex-direction: column; }
        .pop video, .pop img { flex: 1; min-height: 0; width: 100%; object-fit: contain; background: #000; }
        .pop .ph { display: flex; align-items: center; gap: 8px; color: #fff; padding: 8px 12px; font-size: 13px; }
        .pop .ph span { flex: 1; }
        .pop button { background: rgba(255,255,255,.15); color: #fff; border: 0; border-radius: 8px; padding: 5px 10px; cursor: pointer; font: inherit; }
        .tip { position: absolute; bottom: 34px; transform: translateX(-50%); background: var(--card-background-color, #222); color: var(--primary-text-color);
          border: 1px solid var(--divider-color); border-radius: 8px; padding: 4px; font-size: 11px; white-space: nowrap; pointer-events: none; z-index: 4; box-shadow: 0 4px 12px rgba(0,0,0,.3); }
        .tip img { display: block; width: 140px; border-radius: 6px; margin-bottom: 3px; }
      </style>
      <ha-card>
        <div class="head"><span class="name"></span><span class="badge"></span></div>
        <div style="position:relative"><div class="live"></div><div class="popwrap"></div></div>
        <div class="tl"><div class="bar"></div><div class="ticks"></div><div class="legend"></div><div class="msg"></div></div>
        <div class="row"></div>
      </ha-card>`;
  }

  _renderTimeline() {
    const root = this.shadowRoot;
    const bar = root.querySelector('.bar'), ticks = root.querySelector('.ticks'), row = root.querySelector('.row');
    if (!bar) return;
    const hours = Number(this._cfg.hours) || 24;
    const now = this._now || Date.now() / 1000, start = now - hours * 3600;
    const pos = (ts) => Math.max(0, Math.min(100, (ts - start) / (now - start) * 100));
    root.querySelector('.msg').innerHTML = this._error ? `<div class="err">${esc(this._error)}</div>`
      : this._loaded && !this._events.length ? `<div class="empty">Keine Ereignisse in den letzten ${hours} Stunden</div>` : '';
    root.querySelector('.badge').textContent = this._loaded ? `${this._events.length} Ereignisse · ${hours} h` : '';
    bar.innerHTML = this._events.map((e, i) => {
      const l = pos(e.start), w = Math.max(0.35, pos(e.end || e.start + 5) - l);
      return `<div class="m ${e.protected ? 'prot' : ''}" data-i="${i}" style="left:${l}%;width:${w}%;background:${COLORS[e.grp] || '#999'}"></div>`;
    }).join('');
    const n = hours <= 12 ? hours / 3 : 4;
    ticks.innerHTML = Array.from({ length: n + 1 }, (_, k) => `<span>${k === n ? 'jetzt' : hm(start + (now - start) * k / n)}</span>`).join('');
    const grps = [...new Set(this._events.map((e) => e.grp))];
    root.querySelector('.legend').innerHTML = grps.map((g) => `<span><i style="background:${COLORS[g] || '#999'}"></i>${{ person: 'Person', vehicle: 'Fahrzeug', animal: 'Tier', package: 'Paket', doorbell: 'Klingel' }[g] || g}</span>`).join('');
    let tip = null;
    bar.querySelectorAll('.m').forEach((m) => {
      const e = this._events[+m.dataset.i];
      m.onclick = () => this._open(e);
      m.onmouseenter = () => {
        tip?.remove(); tip = document.createElement('div'); tip.className = 'tip';
        tip.style.left = m.style.left;
        tip.innerHTML = `${e.thumb ? `<img src="${e.thumb}">` : ''}${hm(e.start)} · ${esc(e.name || LABEL[e.label] || e.label)}`;
        bar.append(tip);
      };
      m.onmouseleave = () => { tip?.remove(); tip = null; };
    });
    const k = Number(this._cfg.events);
    row.hidden = !k;
    row.innerHTML = this._events.slice(0, k).map((e, i) => `<div class="ev" data-i="${i}">
        ${e.thumb ? `<img loading="lazy" src="${e.thumb}">` : '<img>'}
        <div class="t"><b>${esc(e.name || LABEL[e.label] || e.label)}</b> · ${hm(e.start)}</div></div>`).join('');
    row.querySelectorAll('.ev').forEach((el) => (el.onclick = () => this._open(this._events[+el.dataset.i])));
  }

  _open(e) {
    const wrap = this.shadowRoot.querySelector('.popwrap');
    const when = new Date(e.start * 1000).toLocaleString('de-DE', { weekday: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    wrap.innerHTML = `<div class="pop">
      <div class="ph"><span><b>${esc(e.name || LABEL[e.label] || e.label)}</b>${e.plate ? ` · ${esc(e.plate)}` : ''} · ${when}</span>
        ${e.protected ? '<span style="flex:0">🔒</span>' : ''}<button class="x">Schließen</button></div>
      ${e.clip ? `<video src="${e.clip}" poster="${e.snapshot || ''}" controls autoplay muted playsinline></video>` : `<img src="${e.snapshot || e.thumb || ''}">`}</div>`;
    wrap.querySelector('.x').onclick = () => { wrap.querySelector('video')?.pause(); wrap.innerHTML = ''; };
  }
}

if (!customElements.get('camspire-card')) customElements.define('camspire-card', CamSpireCard);
window.customCards = window.customCards || [];
if (!window.customCards.some((c) => c.type === 'camspire-card')) window.customCards.push({ type: 'camspire-card', name: 'CamSpire', description: 'Live-Bild mit Mini-Zeitachse und letzten Ereignissen', preview: false });
console.info('%c CAMSPIRE-CARD %c 1.7.1 ', 'background:#5eead4;color:#06101a;font-weight:700', 'background:#111;color:#fff');
