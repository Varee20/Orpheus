// Orpheus themes. Gold, Silver, Copper and Iron are hand-tuned (explicit gradient + base colours).
// The Zaal presets only need an accent colour: the gradient and dark base are worked out from it, like Zaal does.
// To add a theme: add one entry here and its id to ORDER.
const THEMES = {
  gold:   { label: 'Gold',   g: ['#f6e3a1', '#d4af37', '#8a6a1c'], bg: '#0c0b09', panel: '#15130f', glow: '#2a2518', line: '#2e2a20' },
  silver: { label: 'Silver', g: ['#f4f6fa', '#c3c8d2', '#6f7888'], bg: '#0a0b0d', panel: '#131518', glow: '#1f242c', line: '#262a31' },
  copper: { label: 'Copper', g: ['#f6b48a', '#d9743f', '#8a3f1a'], bg: '#0d0908', panel: '#171110', glow: '#2e1a12', line: '#33231d' },
  iron:   { label: 'Iron',   g: ['#b9c3d1', '#7d8898', '#394150'], bg: '#080a0d', panel: '#10141a', glow: '#1a212c', line: '#232a35' },
  bronze:   { label: 'Bronze',    accent: '#b0803c' },
  titanium: { label: 'Titanium',  accent: '#8aa0b8' },
  rosegold: { label: 'Rose Gold', accent: '#dc9aa3' },
  cobalt:   { label: 'Cobalt',    accent: '#4a85e8' },
  verdigris:{ label: 'Verdigris', accent: '#4cb8a5' },
  platinum: { label: 'Platinum',  accent: '#e8e6e1' },
  obsidian: { label: 'Obsidian',  accent: '#9b7bff', over: { bg: '#060608', panel: '#0e0d12', glow: '#1c1530', line: '#25232e' } },
};
const ORDER = ['gold', 'silver', 'copper', 'iron', 'bronze', 'titanium', 'rosegold', 'cobalt', 'verdigris', 'platinum', 'obsidian'];
const DEFAULT_CUSTOM = '#7c5cff';

function hexToRgb(hex) { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  let h = 0, s = 0;
  if (d) {
    s = d / (1 - Math.abs(2 * l - 1));
    if (max === r) h = ((g - b) / d) % 6; else if (max === g) h = (b - r) / d + 2; else h = (r - g) / d + 4;
    h = (h * 60 + 360) % 360;
  }
  return [h, s * 100, l * 100];
}
function hslToHex(h, s, l) {
  h = ((h % 360) + 360) % 360;
  s = Math.min(Math.max(s, 0), 100) / 100;
  l = Math.min(Math.max(l, 0), 100) / 100;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => { const k = (n + h / 30) % 12; return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  const x = (v) => Math.round(v * 255).toString(16).padStart(2, '0');
  return '#' + x(f(0)) + x(f(8)) + x(f(4));
}
function derive(accent) {
  const [h, s, l] = rgbToHsl(...hexToRgb(accent));
  return {
    g: [hslToHex(h + 6, s * 0.8, Math.min(l + 22, 88)), accent, hslToHex(h - 8, s * 0.7, Math.max(l - 26, 12))],
    bg: hslToHex(h, Math.min(s * 0.25, 12), 4.5),
    panel: hslToHex(h, Math.min(s * 0.25, 14), 8),
    glow: hslToHex(h, Math.min(s * 0.5, 35), 10),
    line: hslToHex(h, Math.min(s * 0.2, 12), 16),
  };
}
// A custom colour can be too dark or too bright for a dark UI, so nudge its lightness
function fitAccent(hex) { const [h, s, l] = rgbToHsl(...hexToRgb(hex)); return hslToHex(h, s, Math.min(Math.max(l, 52), 74)); }

const getMode = () => { try { return localStorage.getItem('orpheus-mode') === 'light' ? 'light' : 'dark'; } catch (e) { return 'dark'; } };
function setMode(m) {
  try { localStorage.setItem('orpheus-mode', m); } catch (e) {}
  applyTheme(getTheme().id);
}

function themeVars(id, custom) {
  const dark = darkVars(id, custom);
  if (getMode() === 'dark') return dark;
  // light mode: same hue, darker accents on a pale background
  const [h, s] = rgbToHsl(...hexToRgb(dark.g[1]));
  return {
    g: [hslToHex(h, s, 42), hslToHex(h, s, 34), hslToHex(h, s, 27)],
    bg: hslToHex(h, Math.min(s, 30), 95), panel: hslToHex(h, Math.min(s, 25), 99),
    glow: hslToHex(h, Math.min(s, 45), 87), line: hslToHex(h, Math.min(s, 18), 82),
  };
}

function darkVars(id, custom) {
  if (id === 'custom') return derive(fitAccent(custom || DEFAULT_CUSTOM));
  const t = THEMES[id];
  return t.g ? t : Object.assign(derive(t.accent), t.over || {});
}
const gradOf = (g) => 'linear-gradient(135deg,' + g[0] + ',' + g[1] + ' 55%,' + g[2] + ')';

let activeTheme = { id: 'gold', custom: DEFAULT_CUSTOM };
const getTheme = () => activeTheme;

function applyTheme(id, custom) {
  if (id !== 'custom' && !THEMES[id]) id = 'gold';
  if (!/^#[0-9a-f]{6}$/i.test(custom || '')) custom = activeTheme.custom || DEFAULT_CUSTOM;
  activeTheme = { id, custom };
  const v = themeVars(id, custom);
  const s = document.documentElement.style;
  s.setProperty('--g1', v.g[0]); s.setProperty('--g2', v.g[1]); s.setProperty('--g3', v.g[2]);
  s.setProperty('--bg', v.bg); s.setProperty('--panel', v.panel); s.setProperty('--glow', v.glow); s.setProperty('--line', v.line);
  document.documentElement.dataset.mode = getMode();
  document.documentElement.dataset.theme = id;
  if (typeof onThemeChange === 'function') onThemeChange();
  try { localStorage.setItem('orpheus-theme', id); localStorage.setItem('orpheus-custom', custom); } catch (e) {}
}

(function () {
  let id, custom;
  try { id = localStorage.getItem('orpheus-theme'); custom = localStorage.getItem('orpheus-custom'); } catch (e) {}
  applyTheme(id, custom);
})();
