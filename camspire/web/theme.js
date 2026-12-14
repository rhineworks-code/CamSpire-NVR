// CamSpire NVR – Designs: Farben/Formen kommen aus style.css ([data-theme]), hier die passenden Symbole
// (jedes Design hat eigene Navigations-Icons) und Effekte wie der Zeichenregen im Matrix-Design.
const KEY = 'cs-theme';
export const THEMES = [
  ['default', 'CamSpire', ['#0a0e1a', '#111729', '#5eead4', '#6366f1']],
  ['ice', 'Eisbonbon', ['#061120', '#0b1b2e', '#9be7ff', '#4fb6ff']],
  ['ios', 'iOS (Glas)', ['#1b1840', 'rgba(255,255,255,.12)', '#0a84ff', '#5e5ce6']],
  ['mac', 'macOS', ['#1c1c1e', '#262628', '#0a84ff', '#98989d']],
  ['material', 'Google (Material)', ['#111318', '#1d2024', '#a8c7fa', '#004a77']],
  ['matrix', 'Matrix', ['#000', '#020b03', '#00ff41', '#00b82e']],
  ['contrast', 'Hoher Kontrast', ['#000', '#000', '#ffd400', '#fff']],
];

// Gefüllte Symbole (iOS-/Material-Stil) – currentColor, ohne Kontur
const F = (d, extra = '') => `<svg viewBox="0 0 24 24" class="fill">${extra}<path d="${d}"/></svg>`;
const ICONS = {
  ios: {
    live: F('M3.5 6.5h10a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-10a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2zM17 10.2l4.1-2.4c.6-.3 1.4.1 1.4.8v6.8c0 .7-.8 1.1-1.4.8L17 13.8z'),
    history: F('M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm.9 5.2v4.4l3.3 2a.9.9 0 1 1-.9 1.5l-3.8-2.3a.9.9 0 0 1-.4-.8V7.2a.9.9 0 0 1 1.8 0z'),
    events: F('M4 5.2a1.4 1.4 0 1 1 0 2.8 1.4 1.4 0 0 1 0-2.8zm4 .5h12a.9.9 0 0 1 0 1.8H8a.9.9 0 0 1 0-1.8zM4 10.6a1.4 1.4 0 1 1 0 2.8 1.4 1.4 0 0 1 0-2.8zm4 .5h12a.9.9 0 0 1 0 1.8H8a.9.9 0 0 1 0-1.8zM4 16a1.4 1.4 0 1 1 0 2.8A1.4 1.4 0 0 1 4 16zm4 .5h12a.9.9 0 0 1 0 1.8H8a.9.9 0 0 1 0-1.8z'),
    faces: F('M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 4a3.6 3.6 0 1 1 0 7.2A3.6 3.6 0 0 1 12 6zm0 14a8 8 0 0 1-6.2-2.9c1.2-1.8 3.5-2.9 6.2-2.9s5 1.1 6.2 2.9A8 8 0 0 1 12 20z'),
    system: F('M12 3a9 9 0 0 0-9 9 9 9 0 0 0 2.6 6.4.9.9 0 0 0 1.3-1.3A7.2 7.2 0 1 1 19.2 12a7.2 7.2 0 0 1-2.1 5.1.9.9 0 1 0 1.3 1.3A9 9 0 0 0 12 3zm4.3 4.9-4.2 3.2a1.6 1.6 0 1 0 1.3 1.6l3.6-4a.6.6 0 0 0-.7-.8z'),
    settings: F('M13.7 2.3l.4 2.2a7.8 7.8 0 0 1 1.9 1.1l2.1-.8 1.7 3-1.7 1.4a7.7 7.7 0 0 1 0 2.2l1.7 1.4-1.7 3-2.1-.8a7.8 7.8 0 0 1-1.9 1.1l-.4 2.2h-3.4l-.4-2.2a7.8 7.8 0 0 1-1.9-1.1l-2.1.8-1.7-3 1.7-1.4a7.7 7.7 0 0 1 0-2.2L3.6 7.8l1.7-3 2.1.8a7.8 7.8 0 0 1 1.9-1.1l.4-2.2zM12 8.6a3.4 3.4 0 1 0 0 6.8 3.4 3.4 0 0 0 0-6.8z'),
  },
  material: {
    live: F('M4 6h11a1 1 0 0 1 1 1v3.5l4-3v9l-4-3V17a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1z'),
    history: F('M13 3a9 9 0 0 0-9 9H1.5l3.4 3.4.1.1L8.5 12H6a7 7 0 1 1 2.1 5l-1.4 1.4A9 9 0 1 0 13 3zm-1 5v5l4.2 2.5.8-1.3-3.5-2.1V8z'),
    events: F('M12 22a2.2 2.2 0 0 0 2.2-2.2H9.8A2.2 2.2 0 0 0 12 22zm6.5-6.3V11c0-3.1-1.6-5.6-4.5-6.3V4a2 2 0 0 0-4 0v.7C7.1 5.4 5.5 7.9 5.5 11v4.7L3.5 17.7v1h17v-1z'),
    faces: F('M9 11.8a1.2 1.2 0 1 0 0 2.5 1.2 1.2 0 0 0 0-2.5zm6 0a1.2 1.2 0 1 0 0 2.5 1.2 1.2 0 0 0 0-2.5zM12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 18a8 8 0 0 1-8-8v-.4a10 10 0 0 0 5.2-5.4A10 10 0 0 0 17.4 11c.8 0 1.6-.1 2.4-.3.1.4.2.9.2 1.3a8 8 0 0 1-8 8z'),
    system: F('M20 3H4a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h5v2H7v2h10v-2h-2v-2h5a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2zm0 13H4V5h16zM6 13h2l1.5-3 2 5 1.6-3H18v-1.5h-5.8L11.5 12 9.5 7 7 11.5H6z'),
    settings: F('M19.1 12.9a7.4 7.4 0 0 0 0-1.8l2-1.6-1.9-3.3-2.4 1a7 7 0 0 0-1.6-.9L14.9 3.7h-3.8l-.4 2.6a7 7 0 0 0-1.6.9l-2.4-1-1.9 3.3 2 1.6a7.4 7.4 0 0 0 0 1.8l-2 1.6 1.9 3.3 2.4-1c.5.4 1 .7 1.6.9l.4 2.6h3.8l.4-2.6c.6-.2 1.1-.5 1.6-.9l2.4 1 1.9-3.3zM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z'),
  },
};
// Matrix: Zeichen statt Bilder
const T = (txt) => `<svg viewBox="0 0 24 24" class="glyph"><text x="12" y="16.5" text-anchor="middle">${txt}</text></svg>`;
ICONS.matrix = { live: T('&gt;_'), history: T('&lt;&lt;'), events: T('[!]'), faces: T('(@)'), system: T('%'), settings: T('{*}') };

let original = null;
function applyIcons(theme) {
  const links = [...document.querySelectorAll('.nav a[data-page]')];
  if (!links.length) return;
  if (!original) original = Object.fromEntries(links.map((a) => [a.dataset.page, a.querySelector('svg')?.outerHTML]));
  const set = ICONS[theme];
  links.forEach((a) => {
    const svg = a.querySelector('svg');
    const html = set?.[a.dataset.page] || original[a.dataset.page];
    if (svg && html && svg.outerHTML !== html) svg.outerHTML = html;
  });
}

// Matrix: leiser Zeichenregen im Hintergrund
let rain = null;
function matrixRain(on) {
  if (!on) { rain?.stop(); rain = null; return; }
  if (rain || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const c = document.createElement('canvas'); c.className = 'matrix-rain'; document.body.prepend(c);
  const x = c.getContext('2d'); const chars = 'アイウエオカキクケコサシスセソ0123456789ABCDEF<>/=*+';
  let cols = [], fs = 16, raf = 0, last = 0;
  const size = () => { c.width = innerWidth; c.height = innerHeight; cols = Array(Math.ceil(c.width / fs)).fill(0).map(() => Math.random() * -50); };
  size(); addEventListener('resize', size);
  const step = (t) => {
    raf = requestAnimationFrame(step);
    if (t - last < 70 || document.hidden) return; last = t;
    x.fillStyle = 'rgba(0,0,0,.12)'; x.fillRect(0, 0, c.width, c.height);
    x.fillStyle = '#00ff41'; x.font = `${fs}px monospace`;
    cols.forEach((y, i) => { x.fillText(chars[(Math.random() * chars.length) | 0], i * fs, y * fs); cols[i] = y * fs > c.height && Math.random() > 0.975 ? 0 : y + 1; });
  };
  raf = requestAnimationFrame(step);
  rain = { stop: () => { cancelAnimationFrame(raf); removeEventListener('resize', size); c.remove(); } };
}

// Breite der Einstellungen (pro Gerät): 'wide' = mittig, 75 % (Standard), 'full' = gestreckt, 'normal' = schmal wie früher
// Datensparen bei mobilen Daten (pro Gerät): 'auto' = Großbild in kleiner Qualität (HD per Knopf),
// 'stills' = zusätzlich im Raster nur Standbilder, 'off' = immer volle Qualität
const DKEY = 'cs-datasaver';
export function currentSaver() { try { return localStorage.getItem(DKEY) || 'auto'; } catch { return 'auto'; } }
export function setSaver(v) { try { localStorage.setItem(DKEY, v); } catch {} }
/** Läuft das Gerät gerade über mobile Daten (oder hat der Nutzer im Browser „Datensparen“ an)? */
export function onMobileData() {
  const c = navigator.connection;
  return !!c && (c.type === 'cellular' || c.saveData === true);
}
/** Aktive Sparstufe jetzt: '' (keine), 'auto' oder 'stills' */
export function saverNow() { const m = currentSaver(); return m !== 'off' && onMobileData() ? m : ''; }

const WKEY = 'cs-set-width';
export function currentWidth() { try { return localStorage.getItem(WKEY) || 'wide'; } catch { return 'wide'; } }
export function applyWidth(w = currentWidth(), save = false) {
  if (save) { try { localStorage.setItem(WKEY, w); } catch {} }
  document.documentElement.dataset.swidth = w;
}

export function currentTheme() { try { return localStorage.getItem(KEY) || 'default'; } catch { return 'default'; } }

export function applyTheme(t = currentTheme(), save = false) {
  if (save) { try { localStorage.setItem(KEY, t); } catch {} }
  if (t === 'default') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
  applyIcons(t);
  matrixRain(t === 'matrix');
  const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', /^#[0-9a-f]{3,6}$/i.test(bg) ? bg : '#0a0e1a');
}
