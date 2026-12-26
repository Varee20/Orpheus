const { app, BrowserWindow, ipcMain, dialog, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs/promises');
const { pathToFileURL } = require('url');

app.setAppUserModelId('com.orpheus.player'); // groups Orpheus windows nicely on the Windows taskbar

const AUDIO = new Set(['.mp3', '.flac', '.m4a', '.ogg', '.opus', '.wav', '.aac', '.wma']);
let mm;
const loadMM = async () => (mm ||= await import('music-metadata'));

let mainWin = null;
let widgetWin = null;
let isPlaying = false;
// Windows reads .ico for window and taskbar icons, Linux wants a .png
const APP_ICON = path.join(__dirname, 'build', process.platform === 'win32' ? 'icon.ico' : 'logo.png');

const dataFile = () => path.join(app.getPath('userData'), 'orpheus.json');
async function readData() {
  try { return JSON.parse(await fs.readFile(dataFile(), 'utf8')); }
  catch { return { folders: [], liked: [], playlists: [], lyrics: {} }; }
}
const writeData = (d) => fs.writeFile(dataFile(), JSON.stringify(d, null, 2));

/* ---------- Library cache: only new or changed files get re-read ---------- */
const cacheFile = () => path.join(app.getPath('userData'), 'library-cache.json');
let cache = null;
async function loadCache() {
  if (cache) return cache;
  try { cache = JSON.parse(await fs.readFile(cacheFile(), 'utf8')); } catch { cache = {}; }
  return cache;
}
const saveCache = () => fs.writeFile(cacheFile(), JSON.stringify(cache));

async function walk(dir, out) {
  let entries;
  try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) await walk(p, out);
    else if (AUDIO.has(path.extname(e.name).toLowerCase())) out.push(p);
  }
}

async function readSong(m, file) {
  const base = { path: file, url: pathToFileURL(file).href };
  try {
    const meta = await m.parseFile(file, { skipCovers: true });
    return {
      ...base,
      title: meta.common.title || path.parse(file).name,
      artist: meta.common.artist || 'Unknown artist',
      album: meta.common.album || 'Unknown album',
      duration: meta.format.duration || 0,
      year: meta.common.year || 0,
    };
  } catch {
    return { ...base, title: path.parse(file).name, artist: 'Unknown artist', album: 'Unknown album', duration: 0, year: 0 };
  }
}

ipcMain.handle('library:scan', async () => {
  const d = await readData();
  const found = [];
  for (const f of d.folders) await walk(f, found);
  const files = [...new Set(found)];
  const old = await loadCache();
  const next = {};
  const m = await loadMM();
  const songs = [];
  let dirty = false;
  for (let i = 0; i < files.length; i += 24) {
    const batch = await Promise.all(files.slice(i, i + 24).map(async (file) => {
      let st;
      try { st = await fs.stat(file); } catch { return null; }
      const mt = Math.floor(st.mtimeMs);
      const hit = old[file];
      const added = Math.floor(st.birthtimeMs || mt);
      if (hit && hit.m === mt && hit.s === st.size && 'year' in hit.song) { next[file] = hit; return { ...hit.song, added }; }
      dirty = true;
      const song = await readSong(m, file);
      next[file] = { m: mt, s: st.size, song };
      return { ...song, added };
    }));
    songs.push(...batch.filter(Boolean));
  }
  if (Object.keys(next).length !== Object.keys(old).length) dirty = true;
  cache = next;
  if (dirty) await saveCache();
  return { songs, liked: d.liked, playlists: d.playlists, folders: d.folders };
});

ipcMain.handle('folder:add', async () => {
  const r = await dialog.showOpenDialog({ properties: ['openDirectory'] });
  if (r.canceled || !r.filePaths[0]) return false;
  const d = await readData();
  if (!d.folders.includes(r.filePaths[0])) d.folders.push(r.filePaths[0]);
  await writeData(d);
  return true;
});

ipcMain.handle('state:save', async (_e, { liked, playlists }) => {
  const d = await readData();
  d.liked = liked;
  d.playlists = playlists;
  await writeData(d);
});

// Your own lyrics (saved in Orpheus's data file) win over lyrics embedded in the song file
ipcMain.handle('lyrics:get', async (_e, file) => {
  const d = await readData();
  if (d.lyrics && d.lyrics[file]) return { text: d.lyrics[file], source: 'custom' };
  try {
    const m = await loadMM();
    const meta = await m.parseFile(file, { skipCovers: true });
    const parts = (meta.common.lyrics || []).map((l) => (typeof l === 'string' ? l : l.text)).filter(Boolean);
    return parts.length ? { text: parts.join('\n\n'), source: 'file' } : null;
  } catch { return null; }
});

ipcMain.handle('lyrics:set', async (_e, file, text) => {
  const d = await readData();
  d.lyrics = d.lyrics || {};
  if (text && text.trim()) d.lyrics[file] = text;
  else delete d.lyrics[file];
  await writeData(d);
});

ipcMain.handle('song:details', async (_e, file) => {
  try {
    const m = await loadMM();
    const meta = await m.parseFile(file);
    const st = await fs.stat(file);
    const pics = meta.common.picture || [];
    const pic = m.selectCover(pics) || pics[0];
    return {
      cover: pic ? 'data:' + pic.format + ';base64,' + Buffer.from(pic.data).toString('base64') : null,
      year: meta.common.year || null,
      genre: (meta.common.genre || []).join(', ') || null,
      track: (meta.common.track && meta.common.track.no) || null,
      codec: meta.format.codec || meta.format.container || null,
      bitrate: meta.format.bitrate || null,
      sampleRate: meta.format.sampleRate || null,
      duration: meta.format.duration || 0,
      size: st.size,
    };
  } catch { return null; }
});

/* ---------- Notes, chords and tabs, one sheet per song ---------- */
const songLength = async (file) => {
  try { const m = await loadMM(); return (await m.parseFile(file, { skipCovers: true })).format.duration || 0; }
  catch { return 0; }
};
const exists = (p) => fs.access(p).then(() => true, () => false);

ipcMain.handle('sheet:get', async (_e, file) => {
  const d = await readData();
  const sheets = d.sheets || {};
  if (sheets[file]) return sheets[file];
  // Renamed or moved file: adopt the sheet of a missing file with the same type and exact length
  const len = await songLength(file);
  if (!len) return null;
  const found = [];
  for (const [old, s] of Object.entries(sheets)) {
    if (path.extname(old).toLowerCase() === path.extname(file).toLowerCase() && Math.abs((s.len || 0) - len) < 0.01 && !(await exists(old))) found.push(old);
  }
  if (found.length !== 1) return null;
  sheets[file] = sheets[found[0]];
  delete sheets[found[0]];
  await writeData(d);
  return sheets[file];
});

ipcMain.handle('sheet:set', async (_e, file, sheet) => {
  const len = await songLength(file);
  const d = await readData();
  d.sheets = d.sheets || {};
  if (Object.values(sheet).some(Boolean)) d.sheets[file] = { ...sheet, len };
  else delete d.sheets[file];
  await writeData(d);
});

/* ---------- Tag editing (reads and writes the song file itself) ---------- */
ipcMain.handle('tags:read', async (_e, file) => {
  let f;
  try {
    const { File } = require('node-taglib-sharp');
    f = File.createFromPath(file);
    const t = f.tag;
    return {
      title: t.title || '',
      artist: (t.performers || []).join('; '),
      albumArtist: (t.albumArtists || []).join('; '),
      album: t.album || '',
      year: t.year || '',
      genre: (t.genres || []).join('; '),
      track: t.track || '',
    };
  } catch { return null; }
  finally { if (f) f.dispose(); }
});

ipcMain.handle('tags:write', async (_e, file, tags) => {
  let f;
  try {
    const { File } = require('node-taglib-sharp');
    const list = (s) => String(s || '').split(/\s*;\s*/).map((x) => x.trim()).filter(Boolean);
    const num = (s, lo, hi) => { const n = parseInt(s, 10); return Number.isFinite(n) && n >= lo && n <= hi ? n : 0; };
    f = File.createFromPath(file);
    const t = f.tag;
    t.title = String(tags.title || '').trim() || undefined;
    t.performers = list(tags.artist);
    t.albumArtists = list(tags.albumArtist);
    t.album = String(tags.album || '').trim() || undefined;
    t.year = num(tags.year, 1000, 9999);
    t.genres = list(tags.genre);
    t.track = num(tags.track, 1, 9999);
    f.save();
    f.dispose();
    f = null;
    const m = await loadMM();
    const st = await fs.stat(file);
    const song = await readSong(m, file);
    await loadCache();
    cache[file] = { m: Math.floor(st.mtimeMs), s: st.size, song };
    await saveCache();
    return { ok: true, song };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) };
  } finally { if (f) f.dispose(); }
});

/* ---------- Taskbar buttons (Windows): previous / play-pause / next ---------- */
function makeIcon(shapes) {
  const S = 32;
  const buf = Buffer.alloc(S * S * 4);
  const inPoly = (x, y, p) => {
    let c = false;
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      const [xi, yi] = p[i], [xj, yj] = p[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
    }
    return c;
  };
  const cover = (x, y) => {
    let n = 0;
    for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) {
      const px = x + (a + 0.5) / 3, py = y + (b + 0.5) / 3;
      if (shapes.some((s) => inPoly(px, py, s))) n++;
    }
    return n / 9;
  };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const c = cover(x, y);
    const sh = Math.max(cover(x - 1, y), cover(x + 1, y), cover(x, y - 1), cover(x, y + 1));
    const o = (y * S + x) * 4;
    if (c > 0) { const v = Math.round(255 * c); buf[o] = buf[o + 1] = buf[o + 2] = v; buf[o + 3] = v; }
    else if (sh > 0) buf[o + 3] = Math.round(140 * sh);
  }
  return nativeImage.createFromBitmap(buf, { width: S, height: S });
}
const rect = (x1, y1, x2, y2) => [[x1, y1], [x2, y1], [x2, y2], [x1, y2]];
let icons = null;
function getIcons() {
  return (icons ||= {
    prev: makeIcon([[[24, 8], [24, 24], [12, 16]], rect(7, 8, 10, 24)]),
    next: makeIcon([[[8, 8], [8, 24], [20, 16]], rect(22, 8, 25, 24)]),
    play: makeIcon([[[10, 7], [10, 25], [25, 16]]]),
    pause: makeIcon([rect(9, 7, 14, 25), rect(18, 7, 23, 25)]),
  });
}
function updateThumbar() {
  if (process.platform !== 'win32') return;
  const ic = getIcons();
  const cmd = (name) => () => { if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('widget:cmd', name); };
  const buttons = () => [
    { tooltip: 'Previous', icon: ic.prev, click: cmd('prev') },
    { tooltip: isPlaying ? 'Pause' : 'Play', icon: isPlaying ? ic.pause : ic.play, click: cmd('toggle') },
    { tooltip: 'Next', icon: ic.next, click: cmd('next') },
  ];
  for (const w of [mainWin, widgetWin]) if (w && !w.isDestroyed()) w.setThumbarButtons(buttons());
}
ipcMain.on('player:playing', (_e, v) => { isPlaying = !!v; updateThumbar(); });

/* ---------- Widget (small floating mini player) ---------- */
async function widgetPrefs() {
  const d = await readData();
  return Object.assign({ onTop: true, auto: false }, d.widget || {});
}

async function openWidget() {
  if (widgetWin) { if (widgetWin.isMinimized()) widgetWin.restore(); widgetWin.show(); widgetWin.focus(); return true; }
  const p = await widgetPrefs();
  const opts = {
    width: 340, height: 480, useContentSize: true, frame: false,
    resizable: false, maximizable: false, fullscreenable: false,
    minimizable: true, skipTaskbar: false,
    alwaysOnTop: p.onTop, backgroundColor: '#0c0b09', title: 'Orpheus',
    icon: APP_ICON,
    webPreferences: { preload: path.join(__dirname, 'widget-preload.js') },
  };
  if (Number.isFinite(p.x) && Number.isFinite(p.y)) { opts.x = p.x; opts.y = p.y; }
  widgetWin = new BrowserWindow(opts);
  widgetWin.setMenuBarVisibility(false);
  widgetWin.loadFile('widget.html');
  widgetWin.webContents.once('did-finish-load', () => {
    updateThumbar();
    if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('widget:visibility', true);
  });
  widgetWin.on('moved', async () => {
    if (!widgetWin) return;
    const [x, y] = widgetWin.getPosition();
    const d = await readData();
    d.widget = Object.assign({ onTop: true, auto: false }, d.widget || {}, { x, y });
    await writeData(d);
  });
  widgetWin.on('closed', () => {
    widgetWin = null;
    if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('widget:visibility', false);
  });
  return true;
}

ipcMain.handle('widget:open', () => openWidget());
ipcMain.handle('widget:close', () => { if (widgetWin) widgetWin.close(); return true; });
ipcMain.handle('widget:minimize', () => { if (widgetWin) widgetWin.minimize(); return true; });
// bring the main Orpheus window to the front (used by the widget's shortcut button)
ipcMain.handle('main:show', () => {
  if (!mainWin || mainWin.isDestroyed()) return false;
  if (mainWin.isMinimized()) mainWin.restore();
  mainWin.show();
  mainWin.focus();
  return true;
});
ipcMain.handle('widget:isopen', () => !!widgetWin);
ipcMain.handle('widget:prefs:get', () => widgetPrefs());
ipcMain.handle('widget:prefs:set', async (_e, patch) => {
  const clean = {};
  if (patch && 'onTop' in patch) clean.onTop = !!patch.onTop;
  if (patch && 'auto' in patch) clean.auto = !!patch.auto;
  const d = await readData();
  d.widget = Object.assign({ onTop: true, auto: false }, d.widget || {}, clean);
  await writeData(d);
  if (widgetWin && 'onTop' in clean) widgetWin.setAlwaysOnTop(clean.onTop);
  return d.widget;
});
// main window -> widget
ipcMain.on('widget:state', (_e, patch) => { if (widgetWin) widgetWin.webContents.send('widget:state', patch); });
ipcMain.on('widget:time', (_e, t) => { if (widgetWin) widgetWin.webContents.send('widget:time', t); });
// widget -> main window
ipcMain.on('widget:cmd', (_e, name, value) => {
  if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('widget:cmd', name, value);
});

app.whenReady().then(() => {
  mainWin = new BrowserWindow({
    width: 1280, height: 780, minWidth: 900, minHeight: 560,
    backgroundColor: '#0c0b09', autoHideMenuBar: true,
    icon: APP_ICON,
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  });
  mainWin.loadFile('index.html');
  mainWin.webContents.once('did-finish-load', async () => {
    updateThumbar();
    if ((await widgetPrefs()).auto) openWidget();
  });
  mainWin.on('closed', () => {
    mainWin = null;
    if (widgetWin) widgetWin.close();
  });
});
app.on('window-all-closed', () => app.quit());
