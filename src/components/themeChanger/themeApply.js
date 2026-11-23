/*
 * Theme Changer — the part that actually changes the app.
 *
 * Accent: the app is coloured through Tailwind's `brand-*` ramp (see tailwind.config.js, which reads
 * `--brand-50 … --brand-950` as "r g b" triplets) plus the `--brand` / `--accent-primary` variables in
 * index.css. Picking an accent writes a small override stylesheet that rebuilds all of those from the one
 * chosen colour, separately for light and dark mode (as index.css does for the default aubergine).
 * The default accent writes nothing, so the stock look is untouched.
 *
 * Scale: index.css sizes the root font from `--app-font-scale`; everything in rem (type, spacing) follows.
 *
 * Both choices are saved in localStorage and re-applied on startup by `applySavedTheme()` (called from main.jsx),
 * so they survive a reload on every page, not only while Settings is open.
 */

export const DEFAULT_ACCENT = 'aubergine';
export const SCALE_MIN = 85;
export const SCALE_MAX = 130;

export const THEME_ACCENTS = [
  { id: 'aubergine', name: 'Aubergine (Default)', c1: '#a559a5', c2: '#c07cc0', text: '#d9a8dc' },
  { id: 'indigo', name: 'Indigo Brand', c1: '#5b5bf0', c2: '#8a8aff', text: '#a5a5ff' },
  { id: 'violeta', name: 'Royal Violet', c1: '#8e51ea', c2: '#b875ff', text: '#c895ff' },
  { id: 'esmeralda', name: 'Emerald Mint', c1: '#129e72', c2: '#3dd4a0', text: '#5de0b5' },
  { id: 'ambar', name: 'Warm Amber', c1: '#d97a06', c2: '#fbbf24', text: '#fcd34d' },
  { id: 'rosa', name: 'Vibrant Rose', c1: '#d94685', c2: '#f472b6', text: '#f9a8d4' },
  { id: 'grafito', name: 'Cosmic Slate', c1: '#64748b', c2: '#94a3b8', text: '#cbd5e1' },
];

const STYLE_ID = 'rmt-theme-accent';
const KEY_ACCENT = 'theme_accent';
const KEY_SCALE = 'theme_scale';

/* ── colour helpers ── */
const hexToRgb = (hex) => {
  const h = hex.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
};
const rgbToHsl = ([r, g, b]) => {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  if (max === min) return [0, 0, l * 100];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s * 100, l * 100];
};
const hslToRgb = (h, s, l) => {
  s /= 100; l /= 100;
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0), f(8), f(4)].map((v) => Math.round(v * 255));
};
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Tailwind-style 50…950 ramp from an accent: c1 is the 500 shade, c2 the 400 shade. */
export function buildRamp(c1, c2) {
  const [h, s, l1] = rgbToHsl(hexToRgb(c1));
  const l2 = rgbToHsl(hexToRgb(c2))[2];
  const at = (l, sat = s) => hslToRgb(h, clamp(sat, 0, 100), clamp(l, 4, 98));
  return {
    50: at(97, s * 0.7),
    100: at(94, s * 0.75),
    200: at(88, s * 0.85),
    300: at(Math.min(l2 + 12, 82)),
    400: hexToRgb(c2),
    500: hexToRgb(c1),
    600: at(l1 - 9),
    700: at(l1 - 18),
    800: at(l1 - 27),
    900: at(l1 - 34),
    950: at(l1 - 41),
  };
}

const triplet = (rgb) => rgb.join(' ');
const commas = (rgb) => rgb.join(', ');

function accentCss(accent) {
  const r = buildRamp(accent.c1, accent.c2);
  const ramp = Object.entries(r).map(([k, v]) => `--brand-${k}: ${triplet(v)};`).join(' ');
  const rgba = (rgb, a) => `rgba(${commas(rgb)}, ${a})`;
  // doubled :root keeps these above index.css's `:root` / `html.dark` rules regardless of source order
  return `
html:root { ${ramp}
  --brand: rgb(${commas(r[600])}); --brand-hover: rgb(${commas(r[700])}); --brand-rgb: ${commas(r[600])};
  --accent-primary: rgb(${commas(r[600])}); --accent-primary-hover: rgb(${commas(r[700])}); --accent-primary-rgb: ${commas(r[600])};
  --ring: ${triplet(r[600])}; --glass-tint-primary: ${rgba(r[600], 0.06)}; --glass-border-tint-primary: ${rgba(r[600], 0.2)};
  --chart-primary: rgb(${commas(r[600])}); --chart-quaternary: rgb(${commas(r[500])}); }
html.dark:root {
  --brand: rgb(${commas(r[500])}); --brand-hover: rgb(${commas(r[400])}); --brand-rgb: ${commas(r[500])};
  --accent-primary: rgb(${commas(r[500])}); --accent-primary-hover: rgb(${commas(r[400])}); --accent-primary-rgb: ${commas(r[500])};
  --ring: ${triplet(r[500])}; --glass-tint-primary: ${rgba(r[500], 0.12)}; --glass-border-tint-primary: ${rgba(r[500], 0.25)};
  --chart-primary: rgb(${commas(r[500])}); --chart-quaternary: rgb(${commas(r[400])}); }
`;
}

const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, String(v)); } catch { /* storage unavailable */ } },
  del: (k) => { try { localStorage.removeItem(k); } catch { /* storage unavailable */ } },
};

export const findAccent = (id) => THEME_ACCENTS.find((a) => a.id === id) || THEME_ACCENTS[0];

export function getSavedAccent() {
  return findAccent(store.get(KEY_ACCENT) || DEFAULT_ACCENT).id;
}

export function getSavedScale(fallback = 100) {
  const n = Number(store.get(KEY_SCALE));
  return Number.isFinite(n) && n >= SCALE_MIN && n <= SCALE_MAX ? n : fallback;
}

export function applyAccent(id, { persist = true } = {}) {
  if (typeof document === 'undefined') return;
  const accent = findAccent(id);
  const root = document.documentElement;
  // the studio's own controls (sn-*) follow the accent too (their text colour is derived from these in themeChanger.css)
  root.style.setProperty('--sn-acento', accent.c1);
  root.style.setProperty('--sn-acento-2', accent.c2);

  let el = document.getElementById(STYLE_ID);
  if (accent.id === DEFAULT_ACCENT) {
    el?.remove();
  } else {
    if (!el) { el = document.createElement('style'); el.id = STYLE_ID; document.head.appendChild(el); }
    el.textContent = accentCss(accent);
  }
  if (persist) {
    if (accent.id === DEFAULT_ACCENT) store.del(KEY_ACCENT); else store.set(KEY_ACCENT, accent.id);
  }
}

export function applyScale(percent, { persist = true } = {}) {
  if (typeof document === 'undefined') return;
  const n = clamp(Math.round(Number(percent) || 100), SCALE_MIN, SCALE_MAX);
  const root = document.documentElement;
  if (n === 100) root.style.removeProperty('--app-font-scale');
  else root.style.setProperty('--app-font-scale', String(n / 100));
  if (persist) {
    if (n === 100) store.del(KEY_SCALE); else store.set(KEY_SCALE, n);
  }
}

export function resetTheme() {
  applyAccent(DEFAULT_ACCENT);
  applyScale(100);
}

/** Re-apply what the user picked last time. Call once, before the first render. */
export function applySavedTheme() {
  applyAccent(getSavedAccent(), { persist: false });
  applyScale(getSavedScale(), { persist: false });
}
