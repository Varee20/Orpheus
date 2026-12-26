const $ = (s) => document.querySelector(s);
const audio = $('#audio');
const S = { songs: [], liked: new Set(), playlists: [], folders: [] };
const byPath = new Map();
let view = { type: 'all' };
let queue = [];
let current = null;
let naming = false;
let shuffle = false;
let repeat = 'off'; // off | all | one
let played = new Set();
let history = [];
let rightTab = 'now';
let lyr = null;
let pref = { openOnPlay: true };
try {
  shuffle = localStorage.getItem('orpheus-shuffle') === '1';
  repeat = localStorage.getItem('orpheus-repeat') || 'off';
  pref.openOnPlay = localStorage.getItem('orpheus-openpanel') !== '0';
} catch (e) {}

function el(tag, cls, str) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (str != null) e.textContent = str;
  return e;
}
function text(tag, cls, str) { const e = el(tag, cls, str); e.dir = 'auto'; return e; }
const fmt = (s) => (isFinite(s) ? Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0') : '0:00');
const save = () => window.orpheus.save({ liked: [...S.liked], playlists: S.playlists });
const setIcon = (node, name, fill) => node.replaceChildren(ico(name, fill ? 'fill' : ''));
const setPct = (input, pct) => input.style.setProperty('--pct', pct + '%');
const hydrate = () =>
  document.querySelectorAll('[data-ico]').forEach((n) => n.append(ico(n.dataset.ico, n.hasAttribute('data-fill') ? 'fill' : '')));
const store = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };

/* ---------- Widget sync (the small floating window) ---------- */
let widgetOpen = false;
let coverUrl = null;
function widgetFull() {
  const t = getTheme();
  return {
    title: current ? current.title : 'Nothing playing',
    artist: current ? current.artist : 'Pick a song to begin',
    cover: coverUrl,
    playing: !audio.paused,
    liked: !!(current && S.liked.has(current.path)),
    shuffle, repeat,
    theme: themeVars(t.id, t.custom),
    fonts: fontStack(),
    spin: look.spin,
  };
}
function pushWidget(patch) { if (widgetOpen) window.orpheus.widgetState(patch); }

/* ---------- Search ---------- */
let query = '';
let searchTimer = 0;
const CHUNK = 150; // rows drawn at a time, so huge libraries stay fast
// Lower-case, drop accents and punctuation ("(sic)" is found by "sic"), and match Persian/Arabic look-alike letters
const norm = (s) => String(s || '').toLowerCase().normalize('NFKD')
  .replace(/[\u0300-\u036f\u064b-\u065f\u0670\u0640]/g, '')
  .replace(/[\u064a\u0649]/g, '\u06cc').replace(/\u0643/g, '\u06a9')
  .replace(/['’`]/g, '').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
function indexSong(s) { s._t = norm(s.title); s._a = norm(s.artist); s._b = norm(s.album); }
// whole word beats start of a word, which beats the middle of a word; spaces are ignored last ("acdc")
function fieldScore(field, t) {
  const words = ' ' + field + ' ';
  if (words.includes(' ' + t + ' ')) return 10;
  if (words.includes(' ' + t)) return 6;
  if (field.includes(t)) return 3;
  return field.replace(/ /g, '').includes(t) ? 2 : 0;
}
function matchScore(s, terms) {
  let total = s._t === terms.join(' ') ? 100 : 0; // the title is exactly what was typed
  for (const t of terms) {
    const sc = fieldScore(s._t, t) * 3 + fieldScore(s._a, t) * 2 + fieldScore(s._b, t);
    if (!sc) return 0; // every word must match something
    total += sc;
  }
  return total;
}
function searchFilter(list) {
  if (!query) return list;
  const terms = norm(query).split(/\s+/).filter(Boolean);
  if (!terms.length) return list;
  return list.map((s) => [s, matchScore(s, terms)]).filter((x) => x[1] > 0).sort((a, b) => b[1] - a[1]).map((x) => x[0]);
}
function updateSearchUI() {
  $('#searchClear').hidden = !query;
  $('#searchCount').textContent = query ? currentList().length + ' found' : '';
}
function applySearch() { query = $('#search').value.trim(); renderHead(); renderList(); updateSearchUI(); }
function clearSearch() { $('#search').value = ''; applySearch(); }
function focusSearch() {
  if (view.type === 'settings') { view = { type: 'all' }; render(); }
  $('#search').focus();
  $('#search').select();
}

async function load() {
  const d = await window.orpheus.scan();
  S.songs = d.songs.sort((a, b) => a.title.localeCompare(b.title));
  S.liked = new Set(d.liked);
  S.playlists = d.playlists;
  S.folders = d.folders;
  byPath.clear();
  S.songs.forEach((s) => { byPath.set(s.path, s); indexSong(s); });
  render();
}

function baseList() {
  if (view.type === 'liked') return S.songs.filter((s) => S.liked.has(s.path));
  if (view.type === 'playlist') {
    const pl = S.playlists.find((p) => p.id === view.id);
    return pl ? pl.paths.map((p) => byPath.get(p)).filter(Boolean) : [];
  }
  return S.songs;
}
/* ---------- Sorting (each list remembers its own order) ---------- */
const by = (k) => (a, b) => String(a[k]).localeCompare(String(b[k]), undefined, { numeric: true, sensitivity: 'base' });
const back = (f) => (a, b) => f(b, a);
const SORTS = {
  added: ['Latest added', (a, b) => b.added - a.added], oldest: ['Earliest added', (a, b) => a.added - b.added],
  title: ['Title A to Z', by('title')], titleZ: ['Title Z to A', back(by('title'))],
  artist: ['Artist A to Z', by('artist')], artistZ: ['Artist Z to A', back(by('artist'))],
  album: ['Album A to Z', by('album')],
  yearNew: ['Newest release year', (a, b) => (b.year || 0) - (a.year || 0)], yearOld: ['Oldest release year', (a, b) => (a.year || 9999) - (b.year || 9999)],
  long: ['Longest first', (a, b) => b.duration - a.duration], short: ['Shortest first', (a, b) => a.duration - b.duration],
};
let sorts = {};
try { sorts = JSON.parse(localStorage.getItem('orpheus-sorts')) || {}; } catch (e) {}
const sortKey = () => view.type + (view.id || '');
const sortId = () => sorts[sortKey()] || (view.type === 'playlist' ? 'manual' : 'title');
function sortList(list) { return sortId() === 'manual' ? list : [...list].sort(SORTS[sortId()][1]); }
function currentList() { return searchFilter(sortList(baseList())); }

/* ---------- Pop-up menu at the mouse ---------- */
function popup(x, y, head, items) {
  closeMenu();
  const m = el('div', 'menu ctx');
  const fill = (list) => {
    m.replaceChildren(...(head ? [text('div', 'ctx-head', head)] : []));
    list.forEach(([icon, label, fn]) => {
      const b = el('button');
      b.append(ico(icon), text('span', null, label));
      b.onclick = (e) => {
        e.stopPropagation();
        const sub = fn();
        if (sub) { fill(sub); place(); } else closeMenu();
      };
      m.append(b);
    });
  };
  const place = () => {
    m.style.left = Math.max(8, Math.min(x, innerWidth - m.offsetWidth - 8)) + 'px';
    m.style.top = Math.max(8, Math.min(y, innerHeight - m.offsetHeight - 8)) + 'px';
  };
  fill(items);
  document.body.append(m);
  place();
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });

function songMenu(path, x, y, select) {
  const s = byPath.get(path);
  const pl = view.type === 'playlist' ? S.playlists.find((p) => p.id === view.id) : null;
  popup(x, y, s.title + ' · ' + s.artist, [
    ['play', 'Play', () => { setQueue(currentList()); playSong(s); }],
    ['heart', S.liked.has(path) ? 'Unlike' : 'Like', () => toggleLike(path)],
    ['plus', 'Add to playlist', () => (S.playlists.length ? S.playlists.map((p) => ['playlist', p.name, () => { if (!p.paths.includes(path)) p.paths.push(path); save(); render(); }]) : [['plus', 'Make a playlist first', () => {}]])],
    ['pencil', 'Edit tags', () => { openTagEditor(s); }],
    ['check', 'Select', () => { select(); }],
    ...(pl ? [['x', 'Remove from playlist', () => { pl.paths = pl.paths.filter((p) => p !== path); save(); render(); }]] : []),
  ]);
}

function render() {
  $('#main').dataset.view = view.type === 'settings' ? 'settings' : 'list';
  renderNav();
  renderHead();
  if (view.type === 'settings') renderSettings(); else renderList();
  updateSearchUI();
}

/* ---------- Sidebar ---------- */
function navItem(box, icon, label, count, on, fn) {
  const b = el('button', 'nav-item' + (on ? ' on' : ''));
  b.append(ico(icon), el('span', 'lbl', label));
  if (count != null) b.append(el('span', 'cnt', String(count)));
  b.onclick = fn;
  box.append(b);
}

function renderNav() {
  const nav = $('#nav');
  nav.replaceChildren();
  navItem(nav, 'music', 'All songs', S.songs.length, view.type === 'all', () => { view = { type: 'all' }; render(); });
  navItem(nav, 'heart', 'Liked songs', S.liked.size, view.type === 'liked', () => { view = { type: 'liked' }; render(); });
  const t = el('div', 'nav-title');
  const plus = el('button', 'mini');
  plus.title = 'New playlist';
  plus.append(ico('plus'));
  plus.onclick = () => { naming = true; renderNav(); };
  t.append(el('span', null, 'Playlists'), plus);
  nav.append(t);
  if (naming) {
    const inp = el('input', 'new-pl');
    inp.placeholder = 'Playlist name';
    inp.onkeydown = (e) => {
      if (e.key === 'Escape') { naming = false; renderNav(); }
      if (e.key === 'Enter' && inp.value.trim()) {
        const pl = { id: Date.now().toString(36), name: inp.value.trim(), paths: [] };
        S.playlists.push(pl);
        naming = false;
        view = { type: 'playlist', id: pl.id };
        save();
        render();
      }
    };
    inp.onblur = () => { if (naming) { naming = false; renderNav(); } };
    nav.append(inp);
    setTimeout(() => inp.focus());
  }
  S.playlists.forEach((p) =>
    navItem(nav, 'playlist', p.name, p.paths.length, view.type === 'playlist' && view.id === p.id, () => { view = { type: 'playlist', id: p.id }; render(); })
  );
  const foot = $('#navFoot');
  foot.replaceChildren();
  navItem(foot, 'settings', 'Settings', null, view.type === 'settings', () => { view = { type: 'settings' }; render(); });
}

/* ---------- Header ---------- */
function renderHead() {
  const h = $('#head');
  h.replaceChildren();
  const box = el('div');
  const list = currentList();
  let title = 'All songs';
  let sub = query ? list.length + ' of ' + baseList().length + ' songs' : list.length + (list.length === 1 ? ' song' : ' songs');
  if (view.type === 'liked') title = 'Liked songs';
  if (view.type === 'settings') { title = 'Settings'; sub = 'Make Orpheus yours'; }
  const pl = view.type === 'playlist' ? S.playlists.find((p) => p.id === view.id) : null;
  if (pl) title = pl.name;
  const h2 = el('h2', null, title);
  h2.dir = 'auto';
  box.append(h2, el('p', null, sub));
  h.append(box);
  const actions = el('div', 'head-actions');
  if (view.type !== 'settings' && list.length) {
    const playAll = el('button', 'btn fill');
    playAll.append(ico('play', 'fill'), document.createTextNode('Play'));
    playAll.onclick = () => { setQueue(list); playSong(list[0]); };
    actions.append(playAll);
  }
  if (view.type !== 'settings') {
    const sortBtn = el('button', 'btn outline', 'Sort: ' + (sortId() === 'manual' ? 'Playlist order' : SORTS[sortId()][0]));
    sortBtn.onclick = (e) => {
      e.stopPropagation();
      const choices = Object.entries(SORTS).map(([id, [name]]) => [id, name]);
      if (view.type === 'playlist') choices.unshift(['manual', 'Playlist order']);
      const r = sortBtn.getBoundingClientRect();
      popup(r.left, r.bottom + 6, null, choices.map(([id, name]) => [id === sortId() ? 'check' : 'music', name, () => {
        sorts[sortKey()] = id;
        store('orpheus-sorts', JSON.stringify(sorts));
        renderHead();
        renderList();
      }]));
    };
    actions.append(sortBtn);
  }
  if (pl) {
    const del = el('button', 'btn danger');
    del.append(ico('trash'), document.createTextNode('Delete playlist'));
    del.onclick = () => {
      S.playlists = S.playlists.filter((p) => p.id !== pl.id);
      view = { type: 'all' };
      save();
      render();
    };
    actions.append(del);
  }
  h.append(actions);
}

/* ---------- Song list ---------- */
function eqBars() {
  const e = el('span', 'eq');
  e.append(el('i'), el('i'), el('i'));
  return e;
}

function renderList() {
  const box = $('#list');
  const scroll = box.scrollTop;
  box.onscroll = null;
  box.replaceChildren();
  const list = currentList();
  if (!list.length) {
    const e = el('div', 'empty');
    const big = el('div', 'big');
    let msg;
    if (!S.folders.length) { big.append(ico('folder')); msg = 'Orpheus plays the music already on your computer. Pick a folder to get started.'; }
    else if (query) { big.append(ico('search')); msg = 'Nothing matches “' + query + '”. Try fewer letters or another spelling.'; }
    else if (view.type === 'liked') { big.append(ico('heart')); msg = 'No liked songs yet. Tap the heart on any song.'; }
    else if (view.type === 'playlist') { big.append(ico('playlist')); msg = 'This playlist is empty. Use + on any song to add it here.'; }
    else { big.append(ico('music')); msg = 'No songs found in your folders.'; }
    e.append(big, el('p', null, msg));
    if (!S.folders.length) {
      const b = el('button', 'btn fill');
      b.append(ico('folder'), document.createTextNode('Add music folder'));
      b.onclick = addFolder;
      e.append(b);
    }
    box.append(e);
    return;
  }
  const buildRow = (s, i) => {
    const playing = current && current.path === s.path;
    const r = el('div', 'row' + (playing ? ' playing' : ''));
    r.dataset.path = s.path;
    r.dataset.i = i + 1;
    const num = el('span', 'num');
    if (playing) num.append(eqBars()); else num.textContent = String(i + 1);

    const liked = S.liked.has(s.path);
    const heart = el('button', 'ib' + (liked ? ' liked' : ''));
    heart.title = liked ? 'Unlike' : 'Like';
    heart.append(ico('heart'));
    heart.onclick = (e) => { e.stopPropagation(); toggleLike(s.path); };

    const inPl = view.type === 'playlist';
    const add = el('button', 'ib');
    add.title = inPl ? 'Remove from playlist' : 'Add to playlist';
    add.append(ico(inPl ? 'x' : 'plus'));
    add.onclick = (e) => {
      e.stopPropagation();
      if (inPl) {
        const pl = S.playlists.find((p) => p.id === view.id);
        pl.paths = pl.paths.filter((p) => p !== s.path);
        save();
        render();
      } else openMenu(e.currentTarget, s);
    };

    const edit = el('button', 'ib');
    edit.title = 'Edit tags';
    edit.append(ico('pencil'));
    edit.onclick = (e) => { e.stopPropagation(); openTagEditor(s); };
    r.append(num, text('span', 'title', s.title), text('span', 'sub', s.artist), text('span', 'sub', s.album), edit, heart, add);
    r.onclick = () => { setQueue(list); playSong(s); };
    return r;
  };
  let shown = 0;
  const more = () => {
    const end = Math.min(shown + CHUNK, list.length);
    const frag = document.createDocumentFragment();
    for (; shown < end; shown++) frag.append(buildRow(list[shown], shown));
    box.append(frag);
  };
  more();
  while (shown < list.length && box.scrollHeight < scroll + box.clientHeight + 400) more();
  box.scrollTop = scroll;
  box.onscroll = () => { if (shown < list.length && box.scrollTop + box.clientHeight > box.scrollHeight - 600) more(); };
}

function markPlaying() {
  document.querySelectorAll('#list .row').forEach((r) => {
    const on = current && r.dataset.path === current.path;
    r.classList.toggle('playing', !!on);
    const num = r.querySelector('.num');
    if (on) num.replaceChildren(eqBars()); else num.textContent = r.dataset.i;
  });
}

function toggleLike(path) {
  S.liked.has(path) ? S.liked.delete(path) : S.liked.add(path);
  pushWidget({ liked: !!(current && S.liked.has(current.path)) });
  save();
  render();
}

/* ---------- Add-to-playlist popover ---------- */
function openMenu(anchor, song) {
  closeMenu();
  const m = el('div', 'menu');
  if (!S.playlists.length) m.append(el('div', 'none', 'Make a playlist first (+ in the sidebar)'));
  S.playlists.forEach((p) => {
    const b = el('button');
    b.append(ico('playlist'), text('span', null, p.name));
    b.onclick = () => {
      if (!p.paths.includes(song.path)) p.paths.push(song.path);
      save();
      closeMenu();
      renderNav();
    };
    m.append(b);
  });
  const rc = anchor.getBoundingClientRect();
  m.style.left = Math.min(rc.left, innerWidth - 220) + 'px';
  m.style.top = Math.min(rc.bottom + 6, innerHeight - 220) + 'px';
  document.body.append(m);
}
function closeMenu() { document.querySelectorAll('.menu').forEach((m) => m.remove()); }
document.addEventListener('click', (e) => { if (!e.target.closest('.menu') && !e.target.closest('.ib')) closeMenu(); });

/* ---------- Right panel ---------- */
function setTab(tab) {
  rightTab = tab;
  document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
  $('#pane-now').hidden = tab !== 'now';
  $('#pane-lyrics').hidden = tab !== 'lyrics';
}
function updateRightBtns() {
  const open = !$('#right').hidden;
  $('#discBtn').classList.toggle('on', open && rightTab === 'now');
  $('#lyricsBtn').classList.toggle('on', open && rightTab === 'lyrics');
}
function showRight(tab) { $('#right').hidden = false; setTab(tab); updateRightBtns(); }
function toggleRight(tab) {
  const r = $('#right');
  if (!r.hidden && rightTab === tab) r.hidden = true; else { r.hidden = false; setTab(tab); }
  updateRightBtns();
}

// Your logo, used on the disc when a song has no cover art
function logoMark() {
  const im = el('img', 'label-logo');
  im.src = 'build/logo.png';
  im.alt = '';
  im.onerror = () => im.replaceWith(ico('logo'));
  return im;
}

function setCover(url) {
  const label = $('#discLabel');
  const art = $('.art');
  label.replaceChildren();
  art.replaceChildren();
  if (url) {
    [label, art].forEach((box) => { const im = el('img'); im.src = url; im.alt = ''; box.append(im); });
    art.classList.add('cover');
  } else {
    label.append(logoMark());
    art.append(ico('disc'));
    art.classList.remove('cover');
  }
}

const fmtSize = (b) => (b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.round(b / 1024) + ' KB');
function quality(d) {
  if (!d) return null;
  const p = [];
  if (d.codec) p.push(d.codec);
  if (d.bitrate) p.push(Math.round(d.bitrate / 1000) + ' kbps');
  if (d.sampleRate) p.push(d.sampleRate / 1000 + ' kHz');
  return p.join(' · ') || null;
}

function renderDetails(s, d) {
  const rows = [
    ['Album', s.album], ['Year', d && d.year], ['Genre', d && d.genre], ['Track', d && d.track],
    ['Length', d && d.duration ? fmt(d.duration) : null], ['Quality', quality(d)],
    ['Size', d && d.size ? fmtSize(d.size) : null], ['Location', s.path],
  ];
  const dl = $('#dInfo');
  dl.replaceChildren();
  rows.forEach(([k, v]) => {
    if (!v) return;
    const dd = text('dd', null, String(v));
    dd.title = String(v);
    dl.append(el('dt', null, k), dd);
  });
}

async function loadDetails(s) {
  setCover(null);
  coverUrl = null;
  renderDetails(s, null);
  const d = await window.orpheus.details(s.path);
  if (!current || current.path !== s.path) return;
  setCover(d && d.cover);
  coverUrl = d && d.cover ? d.cover : null;
  pushWidget({ cover: coverUrl });
  renderDetails(s, d);
}

/* ---------- Lyrics ---------- */
function showLyrics() {
  const pre = $('#lyricsText');
  pre.dir = 'auto';
  if (lyr) { pre.className = ''; pre.textContent = lyr.text; }
  else { pre.className = 'none'; pre.textContent = current ? 'No lyrics for this song yet. Use the button above to add your own.' : 'Play a song to see its lyrics.'; }
  $('#lyrSrc').textContent = lyr ? (lyr.source === 'custom' ? 'Your lyrics' : 'From the file') : 'No lyrics';
  const b = $('#lyrEdit');
  b.disabled = !current;
  b.replaceChildren(ico('pencil'), document.createTextNode(lyr && lyr.source === 'custom' ? 'Edit lyrics' : 'Add your own'));
}
async function loadLyrics(s) {
  closeEditor();
  const pre = $('#lyricsText');
  pre.className = 'none';
  pre.textContent = 'Looking for lyrics…';
  const r = await window.orpheus.lyrics(s.path);
  if (!current || current.path !== s.path) return;
  lyr = r;
  showLyrics();
}
function openEditor() {
  if (!current) return;
  $('#lyrArea').value = lyr ? lyr.text : '';
  $('#lyrArea').dir = 'auto';
  $('#lyrDelete').hidden = !(lyr && lyr.source === 'custom');
  $('#lyricsText').hidden = true;
  $('#lyrEditor').hidden = false;
  $('#lyrEdit').hidden = true;
  $('#lyrArea').focus();
}
function closeEditor() {
  $('#lyricsText').hidden = false;
  $('#lyrEditor').hidden = true;
  $('#lyrEdit').hidden = false;
}
async function saveLyrics(text) {
  if (!current) return;
  await window.orpheus.setLyrics(current.path, text);
  closeEditor();
  loadLyrics(current);
}

/* ---------- Tag editor ---------- */
const TAG_FIELDS = [
  ['title', 'Title', 'wide'], ['artist', 'Artist (use ; between several)', 'wide'], ['album', 'Album', 'wide'],
  ['albumArtist', 'Album artist', 'wide'], ['year', 'Year', ''], ['track', 'Track number', ''], ['genre', 'Genre', 'wide'],
];

function paintNowPlaying(s) {
  $('#npTitle').textContent = s.title;
  $('#npMeta').textContent = s.artist + ' • ' + s.album;
  $('#dTitle').textContent = s.title;
  $('#dArtist').textContent = s.artist;
  document.title = s.title + ' · ' + s.artist;
  pushWidget({ title: s.title, artist: s.artist });
}

async function openTagEditor(s) {
  closeMenu();
  if (document.querySelector('.modal')) return;
  const t = (await window.orpheus.tagsRead(s.path)) || { title: s.title, artist: s.artist, album: s.album };
  const modal = el('div', 'modal');
  const dlg = el('div', 'dialog');
  dlg.append(el('h3', null, 'Edit tags'), el('p', 'note', 'Changes are saved inside the song file itself.'));
  const fields = el('div', 'fields');
  const inputs = {};
  TAG_FIELDS.forEach(([key, label, cls]) => {
    const f = el('label', 'field ' + cls);
    const i = el('input');
    i.type = 'text';
    i.value = t[key] == null ? '' : String(t[key]);
    i.dir = 'auto';
    i.spellcheck = false;
    inputs[key] = i;
    f.append(el('span', null, label), i);
    fields.append(f);
  });
  const err = el('p', 'err');
  const cancel = el('button', 'btn outline small', 'Cancel');
  const saveBtn = el('button', 'btn fill small', 'Save tags');
  const btns = el('div', 'dlg-btns');
  btns.append(cancel, saveBtn);
  dlg.append(fields, err, btns);
  modal.append(dlg);
  document.body.append(modal);
  inputs.title.focus();
  const close = () => modal.remove();
  cancel.onclick = close;
  modal.onmousedown = (e) => { if (e.target === modal) close(); };
  modal.onkeydown = (e) => {
    if (e.key === 'Escape') close();
    if (e.key === 'Enter' && e.target.tagName === 'INPUT') saveBtn.click();
  };
  saveBtn.onclick = async () => {
    saveBtn.disabled = true;
    err.textContent = '';
    const vals = {};
    for (const k in inputs) vals[k] = inputs[k].value;
    const isCur = current && current.path === s.path;
    let pos = 0, wasPlaying = false;
    if (isCur) { // Windows will not let us write a file while it is playing, so let go of it first
      pos = audio.currentTime;
      wasPlaying = !audio.paused;
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    }
    const r = await window.orpheus.tagsWrite(s.path, vals);
    if (isCur) { audio.src = s.url; audio.currentTime = pos; if (wasPlaying) audio.play(); }
    if (!r.ok) { err.textContent = 'Could not save: ' + r.error; saveBtn.disabled = false; return; }
    Object.assign(s, { title: r.song.title, artist: r.song.artist, album: r.song.album });
    indexSong(s);
    S.songs.sort((a, b) => a.title.localeCompare(b.title));
    close();
    if (isCur) { paintNowPlaying(s); loadDetails(s); }
    render();
  };
}

/* ---------- Playback ---------- */
function setQueue(list) { queue = list; played.clear(); history = []; }

function playSong(s, auto) {
  current = s;
  audio.src = s.url;
  audio.play();
  $('#npTitle').textContent = s.title;
  $('#npTitle').dir = 'auto';
  $('#npMeta').textContent = s.artist + ' • ' + s.album;
  $('#npMeta').dir = 'auto';
  $('#dTitle').textContent = s.title;
  $('#dTitle').dir = 'auto';
  $('#dArtist').textContent = s.artist;
  $('#dArtist').dir = 'auto';
  markPlaying();
  document.title = s.title + ' · ' + s.artist;
  pushWidget({ title: s.title, artist: s.artist, liked: S.liked.has(s.path), cover: null });
  loadDetails(s);
  loadLyrics(s);
  if (!auto && pref.openOnPlay && $('#right').hidden) showRight('now');
}

function step(dir, auto) {
  if (!current || !queue.length) return;
  if (dir > 0 && auto && repeat === 'one') { audio.currentTime = 0; audio.play(); return; }
  const i = queue.findIndex((s) => s.path === current.path);
  if (dir < 0) {
    let prev = shuffle && history.length ? byPath.get(history.pop()) : null;
    if (!prev) prev = queue[(i - 1 + queue.length) % queue.length];
    return playSong(prev, true);
  }
  let next;
  if (shuffle) {
    played.add(current.path);
    let pool = queue.filter((s) => !played.has(s.path));
    if (!pool.length) {
      if (auto && repeat === 'off') { audio.pause(); return; }
      played.clear();
      played.add(current.path);
      pool = queue.filter((s) => s.path !== current.path);
      if (!pool.length) pool = queue;
    }
    next = pool[Math.floor(Math.random() * pool.length)];
  } else {
    if (i + 1 >= queue.length && auto && repeat === 'off') { audio.pause(); return; }
    next = queue[(i + 1) % queue.length];
  }
  history.push(current.path);
  playSong(next, true);
}

const togglePlay = () => { if (current) audio.paused ? audio.play() : audio.pause(); };
const seekBy = (d) => { if (audio.duration) audio.currentTime = Math.min(Math.max(audio.currentTime + d, 0), audio.duration); };
function setVolume(v) {
  v = Math.min(Math.max(v, 0), 100);
  audio.volume = v / 100;
  $('#vol').value = v;
  setPct($('#vol'), v);
  store('orpheus-vol', v);
}
function toggleMute() {
  audio.muted = !audio.muted;
  setIcon($('#muteBtn'), audio.muted ? 'mute' : 'volume');
}
function paintModes() {
  $('#shuffleBtn').classList.toggle('on', shuffle);
  const rb = $('#repeatBtn');
  rb.classList.toggle('on', repeat !== 'off');
  setIcon(rb, repeat === 'one' ? 'repeat1' : 'repeat');
  rb.title = 'Repeat: ' + repeat + ' (R)';
  pushWidget({ shuffle, repeat });
}
function toggleShuffle() { shuffle = !shuffle; played.clear(); history = []; store('orpheus-shuffle', shuffle ? '1' : '0'); paintModes(); }
function cycleRepeat() { repeat = repeat === 'off' ? 'all' : repeat === 'all' ? 'one' : 'off'; store('orpheus-repeat', repeat); paintModes(); }

async function addFolder() { if (await window.orpheus.addFolder()) load(); }

/* ---------- Wiring ---------- */
$('#addFolder').onclick = addFolder;
$('#next').onclick = () => step(1);
$('#prev').onclick = () => (audio.currentTime > 3 ? (audio.currentTime = 0) : step(-1));
$('#play').onclick = togglePlay;
$('#shuffleBtn').onclick = toggleShuffle;
$('#repeatBtn').onclick = cycleRepeat;
$('#muteBtn').onclick = toggleMute;
$('#discBtn').onclick = () => toggleRight('now');
$('#lyricsBtn').onclick = () => toggleRight('lyrics');
document.querySelectorAll('.tab').forEach((b) => (b.onclick = () => { setTab(b.dataset.tab); updateRightBtns(); }));
$('#lyrEdit').onclick = openEditor;
$('#lyrCancel').onclick = closeEditor;
$('#lyrSave').onclick = () => saveLyrics($('#lyrArea').value);
$('#lyrDelete').onclick = () => saveLyrics('');
$('#seek').oninput = (e) => {
  setPct(e.target, e.target.value / 10);
  if (audio.duration) audio.currentTime = (e.target.value / 1000) * audio.duration;
};
$('#vol').oninput = (e) => setVolume(Number(e.target.value));
audio.onplay = () => { setIcon($('#play'), 'pause', true); document.body.classList.remove('paused'); pushWidget({ playing: true }); window.orpheus.playerPlaying(true); };
audio.onpause = () => { setIcon($('#play'), 'play', true); document.body.classList.add('paused'); pushWidget({ playing: false }); window.orpheus.playerPlaying(false); };
audio.onended = () => step(1, true);
audio.ontimeupdate = () => {
  $('#cur').textContent = fmt(audio.currentTime);
  $('#dur').textContent = fmt(audio.duration);
  if (widgetOpen) window.orpheus.widgetTime({ cur: audio.currentTime, dur: audio.duration || 0 });
  if (audio.duration) {
    const v = (audio.currentTime / audio.duration) * 1000;
    $('#seek').value = v;
    setPct($('#seek'), v / 10);
  }
};

/* ---------- Search wiring ---------- */
$('#search').oninput = () => { clearTimeout(searchTimer); searchTimer = setTimeout(applySearch, 70); };
$('#search').onkeydown = (e) => {
  if (e.key === 'Escape') { if ($('#search').value) clearSearch(); else $('#search').blur(); }
  else if (e.key === 'Enter') {
    clearTimeout(searchTimer);
    applySearch();
    const list = currentList();
    if (list.length) { setQueue(list); playSong(list[0]); }
  }
};
$('#searchClear').onclick = () => { clearSearch(); $('#search').focus(); };
$('#editTags').onclick = () => { if (current) openTagEditor(current); };

// Now Playing button: open / close the widget
function paintWidgetBtn() {
  const b = $('#widgetBtn');
  b.replaceChildren(ico(widgetOpen ? 'x' : 'expand'), document.createTextNode(widgetOpen ? 'Close widget' : 'Open widget'));
}
$('#widgetBtn').onclick = toggleWidget;

/* ---------- Keyboard ---------- */
const typing = (t) => t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && !['range', 'checkbox', 'color'].includes(t.type));
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); focusSearch(); return; }
  if (document.querySelector('.modal')) return;
  if (typing(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key;
  let act;
  if (e.code === 'Space') act = togglePlay;
  else if (k === 'ArrowRight') act = e.shiftKey ? () => step(1) : () => seekBy(5);
  else if (k === 'ArrowLeft') act = e.shiftKey ? () => step(-1) : () => seekBy(-5);
  else if (k === 'ArrowUp') act = () => setVolume(Math.round(audio.volume * 100) + 5);
  else if (k === 'ArrowDown') act = () => setVolume(Math.round(audio.volume * 100) - 5);
  else {
    act = {
      n: () => step(1), p: () => step(-1), m: toggleMute, s: toggleShuffle, r: cycleRepeat,
      l: () => { if (current) toggleLike(current.path); },
      y: () => toggleRight('lyrics'), i: () => toggleRight('now'), w: toggleWidget, '/': focusSearch,
    }[k.toLowerCase()];
  }
  if (act) { e.preventDefault(); act(); }
});
// stop Space from also "clicking" a focused button when it is released
document.addEventListener('keyup', (e) => { if (e.code === 'Space' && !typing(e.target)) e.preventDefault(); });

/* ---------- Widget commands ---------- */
window.orpheus.onWidgetCmd((name, value) => {
  if (name === 'toggle') togglePlay();
  else if (name === 'next') step(1);
  else if (name === 'prev') $('#prev').click();
  else if (name === 'shuffle') toggleShuffle();
  else if (name === 'repeat') cycleRepeat();
  else if (name === 'like') { if (current) toggleLike(current.path); }
  else if (name === 'seek' && audio.duration) audio.currentTime = value * audio.duration;
});
window.orpheus.onWidgetVisibility((open) => {
  widgetOpen = open;
  paintWidgetBtn();
  if (open) window.orpheus.widgetState(widgetFull());
  if (view.type === 'settings') renderSettings();
});

/* ---------- Select (right click) and drag to reorder ---------- */
const selection = makeSelectable($('#list'), {
  key: () => view.type + (view.id || ''),
  all: () => currentList().map((s) => s.path),
  canReorder: () => view.type === 'playlist' && !query && sortId() === 'manual',
  context: songMenu,
  reorder: (moving, after, before) => {
    const pl = S.playlists.find((p) => p.id === view.id);
    pl.paths = movePaths(pl.paths, moving, after, before);
    save();
    render();
  },
  actions: () => [
    ['Play', (paths) => { const list = currentList().filter((s) => paths.includes(s.path)); setQueue(list); playSong(list[0]); }],
    ['Like', (paths) => { paths.forEach((p) => S.liked.add(p)); save(); render(); }],
    ['Add to playlist', () => S.playlists.map((pl) => [pl.name, (paths) => {
      pl.paths.push(...paths.filter((p) => !pl.paths.includes(p)));
      save();
      render();
    }])],
    ...(view.type === 'playlist' ? [['Remove from playlist', (paths) => {
      const pl = S.playlists.find((p) => p.id === view.id);
      pl.paths = pl.paths.filter((p) => !paths.includes(p));
      save();
      render();
    }]] : []),
  ],
});

animateOnChange($('#head'), $('#main'));

/* ---------- Start ---------- */
hydrate();
setCover(null);
applyLook();
paintModes();
paintWidgetBtn();
window.orpheus.widgetIsOpen().then((open) => { widgetOpen = open; paintWidgetBtn(); if (open) window.orpheus.widgetState(widgetFull()); });
let vol = 80;
try { vol = Number(localStorage.getItem('orpheus-vol') ?? 80); } catch (err) {}
setVolume(vol);
setPct($('#seek'), 0);
showLyrics();
document.body.classList.add('paused');
load();
