// Orpheus look & feel (Customize tab), widget settings, and the Settings page itself.
// Loaded before renderer.js; functions here use renderer.js globals (el, S, pref, store, ...) when they run.

const FONTS_UI = {
  manrope: { label: 'Manrope', css: '"Manrope"' },
  inter: { label: 'Inter', css: '"Inter"' },
  outfit: { label: 'Outfit', css: '"Outfit"' },
  grotesk: { label: 'Space Grotesk', css: '"Space Grotesk"' },
  segoe: { label: 'Segoe UI (system)', css: '"Segoe UI"' },
  bahn: { label: 'Bahnschrift (system)', css: '"Bahnschrift"' },
};
const FONTS_DISPLAY = {
  cinzel: { label: 'Cinzel', css: '"Cinzel"' },
  playfair: { label: 'Playfair Display', css: '"Playfair Display"' },
  cormorant: { label: 'Cormorant', css: '"Cormorant"' },
  orbitron: { label: 'Orbitron', css: '"Orbitron"' },
  match: { label: 'Same as interface', css: null },
};
const ZOOMS = [['Compact', 0.9], ['Normal', 1], ['Comfortable', 1.1], ['Large', 1.25]];

const look = Object.assign({ ui: 'manrope', display: 'cinzel', zoom: 1, spin: true, effects: true }, (() => {
  try { return JSON.parse(localStorage.getItem('orpheus-look')) || {}; } catch (e) { return {}; }
})());
const saveLook = () => { try { localStorage.setItem('orpheus-look', JSON.stringify(look)); } catch (e) {} };

const uiStack = () => (FONTS_UI[look.ui] || FONTS_UI.manrope).css + ',"Segoe UI",Tahoma,system-ui,sans-serif';
const displayStack = () => {
  const f = FONTS_DISPLAY[look.display];
  return !f || !f.css ? uiStack() : f.css + ',Georgia,serif';
};
const fontStack = () => ({ ui: uiStack(), display: displayStack() });

function applyLook() {
  const s = document.documentElement.style;
  s.setProperty('--ui', uiStack());
  s.setProperty('--display', displayStack());
  document.body.classList.toggle('nospin', !look.spin);
  document.body.classList.toggle('noeffects', !look.effects);
  window.orpheus.setZoom(look.zoom);
  if (typeof pushWidget === 'function') pushWidget({ fonts: fontStack(), spin: look.spin });
}

// theme.js calls this whenever the theme changes
function onThemeChange() {
  if (typeof pushWidget !== 'function') return;
  const t = getTheme();
  pushWidget({ theme: themeVars(t.id, t.custom) });
}

function toggleWidget() { widgetOpen ? window.orpheus.widgetClose() : window.orpheus.widgetOpen(); }

/* ---------- Settings page ---------- */
let settingsTab = 'customize';
let settingsToken = 0;

function toggleRow(label, hint, checked, fn) {
  const row = el('label', 'toggle-row');
  const t = el('div');
  t.append(el('span', null, label));
  if (hint) t.append(el('small', null, hint));
  const sw = el('input', 'switch');
  sw.type = 'checkbox';
  sw.checked = checked;
  sw.onchange = () => fn(sw.checked);
  row.append(t, sw);
  return row;
}

function fontGrid(map, active, set) {
  const g = el('div', 'font-grid');
  Object.keys(map).forEach((id) => {
    const f = map[id];
    const c = el('button', 'font-card' + (active === id ? ' on' : ''));
    const aa = el('div', 'aa', 'Aa');
    aa.style.fontFamily = f.css ? f.css + ',sans-serif' : uiStack();
    c.append(aa, el('div', 'fn', f.label));
    c.onclick = () => { set(id); saveLook(); applyLook(); renderSettings(); };
    g.append(c);
  });
  return g;
}

function customizeTab(sec) {
  const th = sec('Themes');
  const mode = el('div', 'seg');
  mode.style.marginBottom = '14px';
  [['dark', 'Dark'], ['light', 'Light']].forEach(([id, label]) => {
    const b = el('button', getMode() === id ? 'on' : '', label);
    b.onclick = () => { setMode(id); renderSettings(); };
    mode.append(b);
  });
  th.append(mode);
  const grid = el('div', 'theme-grid');
  const active = getTheme();
  ORDER.forEach((id) => {
    const c = el('button', 'theme-card' + (active.id === id ? ' on' : ''));
    const p = el('div', 'prev');
    p.style.background = gradOf(themeVars(id).g);
    const n = el('div', 'nm');
    n.append(el('span', null, THEMES[id].label));
    if (active.id === id) n.append(ico('check'));
    c.append(p, n);
    c.onclick = () => { applyTheme(id); renderSettings(); };
    grid.append(c);
  });
  const cc = el('label', 'theme-card' + (active.id === 'custom' ? ' on' : ''));
  const cp = el('div', 'prev');
  cp.style.background = gradOf(themeVars('custom', active.custom).g);
  const cn = el('div', 'nm');
  cn.append(el('span', null, 'Custom colour'));
  if (active.id === 'custom') cn.append(ico('check'));
  const inp = el('input');
  inp.type = 'color';
  inp.value = active.custom;
  inp.oninput = () => { applyTheme('custom', inp.value); cp.style.background = gradOf(themeVars('custom', inp.value).g); };
  inp.onchange = () => renderSettings();
  cc.append(cp, cn, inp);
  grid.append(cc);
  th.append(grid);

  const fs = sec('Fonts');
  fs.append(el('div', 'sub-h', 'Interface font'));
  fs.append(fontGrid(FONTS_UI, look.ui, (id) => { look.ui = id; }));
  fs.append(el('div', 'sub-h', 'Heading font (logo and page titles)'));
  fs.append(fontGrid(FONTS_DISPLAY, look.display, (id) => { look.display = id; }));

  const sz = sec('Interface size');
  const seg = el('div', 'seg');
  ZOOMS.forEach(([label, z]) => {
    const b = el('button', look.zoom === z ? 'on' : '', label);
    b.onclick = () => { look.zoom = z; saveLook(); applyLook(); renderSettings(); };
    seg.append(b);
  });
  sz.append(seg);

  const fx = sec('Effects');
  fx.append(toggleRow('Spinning disc', 'The vinyl in Now Playing and in the widget turns while music plays', look.spin,
    (v) => { look.spin = v; saveLook(); applyLook(); }));
  fx.append(toggleRow('Background glow and grid', 'The soft light and faint grid behind everything', look.effects,
    (v) => { look.effects = v; saveLook(); applyLook(); }));
  const sp = el('div', 'seg');
  [['off', 'Off'], ['slow', 'Slow'], ['normal', 'Normal'], ['fast', 'Fast']].forEach(([id, label]) => {
    const b = el('button', getAnimSpeed() === id ? 'on' : '', label);
    b.onclick = () => { setAnimSpeed(id); renderSettings(); };
    sp.append(b);
  });
  fx.append(el('div', 'sub-h', 'Animation speed'), sp);
}

async function widgetTab(sec, my) {
  const p = await window.orpheus.widgetPrefs();
  if (my !== settingsToken) return;
  const s = sec('Mini player');
  const card = el('div', 'widget-card');
  const info = el('div');
  info.append(el('b', null, 'Widget'), el('p', null, 'A small floating window with the spinning disc, the song info and playback buttons, so you can control your music while you use other apps.'));
  const btn = el('button', 'btn ' + (widgetOpen ? 'outline' : 'fill'));
  btn.append(ico(widgetOpen ? 'x' : 'disc'), document.createTextNode(widgetOpen ? 'Close widget' : 'Open widget'));
  btn.onclick = toggleWidget;
  card.append(info, btn);
  s.append(card);
  s.append(toggleRow('Keep on top of other windows', 'You can also pin or unpin it from the widget itself', p.onTop,
    (v) => window.orpheus.setWidgetPrefs({ onTop: v })));
  s.append(toggleRow('Open the widget when Orpheus starts', '', p.auto, (v) => window.orpheus.setWidgetPrefs({ auto: v })));
  s.append(el('p', 'hint', 'Tip: press W to show or hide the widget. Drag it by its top bar, and Orpheus remembers where you left it.'));
}

function generalTab(sec) {
  const pb = sec('Playback');
  pb.append(toggleRow('Open the Now Playing panel when a song starts', '', pref.openOnPlay,
    (v) => { pref.openOnPlay = v; store('orpheus-openpanel', v ? '1' : '0'); }));

  const ks = sec('Keyboard shortcuts');
  const keys = el('div', 'keys');
  [
    ['Space', 'Play / pause'], ['Shift + Right', 'Next song'], ['Shift + Left', 'Previous song'],
    ['N', 'Next song'], ['P', 'Previous song'], ['Right', 'Forward 5 seconds'], ['Left', 'Back 5 seconds'],
    ['Up', 'Volume up'], ['Down', 'Volume down'], ['M', 'Mute'], ['L', 'Like current song'],
    ['S', 'Shuffle'], ['R', 'Repeat (off, all, one)'], ['I', 'Now Playing panel'], ['Y', 'Lyrics panel'],
    ['W', 'Show / hide the widget'], ['Ctrl + F  or  /', 'Search your music'],
  ].forEach(([k, d]) => {
    const r = el('div');
    r.append(el('span', null, d), el('kbd', null, k));
    keys.append(r);
  });
  ks.append(keys);

  const mc = sec('Microphone (guitar tuner)');
  micList(mc);

  const lib = sec('Library');
  const fl = el('div', 'folder-list');
  if (!S.folders.length) fl.append(el('div', null, 'No folders added yet'));
  S.folders.forEach((f) => fl.append(el('div', null, f)));
  const add = el('button', 'btn outline');
  add.append(ico('folder'), document.createTextNode('Add music folder'));
  add.onclick = addFolder;
  lib.append(fl, add);
}

async function micList(box) {
  const inputs = async () => (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput');
  let mics = await inputs();
  if (mics.length && !mics[0].label) { // names stay hidden until the mic has been opened once
    try { (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach((t) => t.stop()); mics = await inputs(); } catch (e) {}
  }
  const chosen = localStorage.getItem('orpheus-mic') || '';
  const choices = [['', 'Windows default'], ...mics.filter((d) => d.deviceId !== 'default' && d.deviceId !== 'communications').map((d, i) => [d.deviceId, d.label || 'Microphone ' + (i + 1)])];
  choices.forEach(([id, label]) => {
    const b = el('button', 'btn small ' + (id === chosen ? 'fill' : 'outline'), label);
    b.style.margin = '0 8px 8px 0';
    b.onclick = () => { store('orpheus-mic', id); renderSettings(); };
    box.append(b);
  });
}

function renderSettings() {
  const my = ++settingsToken;
  const box = $('#settings');
  box.replaceChildren();
  const tabs = el('div', 'stabs');
  [['customize', 'Customize', 'palette'], ['widget', 'Widget', 'disc'], ['general', 'General', 'settings']].forEach(([id, label, icon]) => {
    const b = el('button', 'stab' + (settingsTab === id ? ' on' : ''));
    b.append(ico(icon), document.createTextNode(label));
    b.onclick = () => { settingsTab = id; renderSettings(); };
    tabs.append(b);
  });
  box.append(tabs);
  const sec = (title) => { const s = el('section', 'set-sec'); s.append(el('h3', null, title)); box.append(s); return s; };
  if (settingsTab === 'customize') customizeTab(sec);
  else if (settingsTab === 'widget') widgetTab(sec, my);
  else generalTab(sec);
}
