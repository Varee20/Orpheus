// Orpheus on the phone. Song names are only ever put on screen with textContent (never as HTML).
const { MusicLibrary, App } = window.Capacitor.Plugins;
const $ = (id) => document.getElementById(id);
const audio = $('audio');
const load = (k, d) => { try { return JSON.parse(localStorage.getItem('orpheus-m-' + k)) ?? d; } catch (e) { return d; } };
const save = (k, v) => { try { localStorage.setItem('orpheus-m-' + k, JSON.stringify(v)); } catch (e) {} };

let songs = [], queue = [], current = null, tab = 'songs', openList = null, limit = 150, granted = false;
const liked = new Set(load('liked', []));
const lists = load('lists', {});
const lyrics = load('lyrics', {});
const opts = Object.assign({ ui: 'Manrope', head: 'Cinzel', size: 16, spin: true, fx: true, min: 10, shuffle: false, repeat: 'off' }, load('opts', {}));

function el(tag, props, ...kids) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
}
const button = (content, onclick, className = '') => el('button', { onclick, className }, content);
const time = (s) => Math.floor((s || 0) / 60) + ':' + String(Math.floor((s || 0) % 60)).padStart(2, '0');
const artistOf = (s) => s.artist || 'Unknown artist';

// Lower-case, drop accents and punctuation ("(sic)" is found by "sic"), and match Persian/Arabic look-alike letters
const norm = (t) => t.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f\u064b-\u065f\u0640]/g, '')
  .replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/ة/g, 'ه')
  .replace(/['’`]/g, '').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
// whole word beats start of a word, which beats the middle of a word; spaces are ignored last ("acdc")
function fieldScore(field, t) {
  const words = ' ' + field + ' ';
  if (words.includes(' ' + t + ' ')) return 10;
  if (words.includes(' ' + t)) return 6;
  if (field.includes(t)) return 3;
  return field.replace(/ /g, '').includes(t) ? 2 : 0;
}

// Extra icons for the phone layout
const PATHS = {
  search: 'M11 4a7 7 0 100 14 7 7 0 000-14zM16 16l5 5', menu: 'M4 7.5a3.5 3.5 0 107 0a3.5 3.5 0 10-7 0M13 7.5a3.5 3.5 0 107 0a3.5 3.5 0 10-7 0M4 16.5a3.5 3.5 0 107 0a3.5 3.5 0 10-7 0M13 16.5a3.5 3.5 0 107 0a3.5 3.5 0 10-7 0', back: 'M15 5l-7 7 7 7',
  plus: 'M12 5v14M5 12h14', queue: 'M4 6h16M4 11h9M4 16h9M16 12v8l5-4z', words: 'M4 5h16v14H4zM8 10h8M8 14h5',
  person: 'M12 4a4 4 0 100 8 4 4 0 000-8zM5 20c1-8 13-8 14 0', clock: 'M12 4a8 8 0 100 16 8 8 0 000-16zM12 8v4l3 2',
  sort: 'M7 4v16M4 17l3 3 3-3M13 6h7M13 11h5M13 16h3',
  phones: 'M4 18v-6a8 8 0 0116 0v6M4 14h3v6H4zM17 14h3v6h-3z',
  practice: 'M12 21C8 17 4 11 4 7c0-3 4-4 8-4s8 1 8 4c0 4-4 10-8 14z',
  tuner: 'M8 3v7a4 4 0 008 0V3M12 14v7'
};
const icon = (name) => el('span', { className: 'ico', innerHTML: '<svg viewBox="0 0 24 24"><path d="' + PATHS[name] + '"/></svg>' });
const plays = load('plays', {});
const covers = new Map();
const AUTO = { recent: ['Recently added', 'clock'], most: ['Most played', 'phones'], fav: ['Favorites', 'heart'] };

// Sort orders: [name shown, compare function]
const text = (get) => (a, b) => get(a).localeCompare(get(b), undefined, { numeric: true, sensitivity: 'base' });
const num = (get) => (a, b) => get(a) - get(b);
const flip = (fn) => (a, b) => fn(b, a);
const byTitle = text((s) => s.title), byArtist = text(artistOf), byAdded = num((s) => s.added || 0);
const SORTS = {
  added: ['Latest added', flip(byAdded)], oldest: ['Earliest added', byAdded],
  title: ['Title A to Z', byTitle], titleZ: ['Title Z to A', flip(byTitle)],
  artist: ['Artist A to Z', byArtist], artistZ: ['Artist Z to A', flip(byArtist)],
  album: ['Album A to Z', text((s) => s.album || '')],
  yearNew: ['Newest release year', num((s) => -(s.year || 0))], yearOld: ['Oldest release year', num((s) => s.year || 9999)],
  long: ['Longest first', num((s) => -s.duration)], short: ['Shortest first', num((s) => s.duration)],
  played: ['Most played', num((s) => -(plays[s.path] || 0))]
};
// every song list can be sorted, and each one remembers its own order
const canSort = () => tab === 'songs' || !!openList;
const sortKey = () => (tab === 'songs' ? 'songs' : tab + ':' + openList);
const firstSort = () => (openList === '\0recent' ? 'added' : openList === '\0most' ? 'played' : isList() ? 'manual' : 'title');
const sortId = () => (opts.sorts || {})[sortKey()] || (tab === 'songs' && opts.sort) || firstSort();
function chooseSort() {
  if (!canSort()) go('songs');
  const choices = Object.entries(SORTS).map(([id, [name]]) => [id, name]);
  if (isList()) choices.unshift(['manual', 'Playlist order']);
  choose('Sort by', sortId(), choices, (id) => {
    opts.sorts = { ...opts.sorts, [sortKey()]: id };
    save('opts', opts);
    limit = 150;
    render();
  });
}
const isList = () => tab === 'lists' && Object.hasOwn(lists, openList);
const byPaths = (paths) => paths.map((p) => songs.find((s) => s.path === p)).filter(Boolean);

function collection(id) {
  if (id === 'recent') return [...songs].sort((a, b) => b.added - a.added).slice(0, 50);
  if (id === 'most') return songs.filter((s) => plays[s.path]).sort((a, b) => plays[b.path] - plays[a.path]).slice(0, 250);
  return songs.filter((s) => liked.has(s.path));
}

// Sets an <img> to the song's cover, or the logo
async function cover(img, s) {
  img.src = 'build/logo.png';
  if (!s) return;
  if (!covers.has(s.path)) covers.set(s.path, MusicLibrary.art({ path: s.path }).then((r) => r.data));
  const data = await covers.get(s.path);
  if (data) img.src = data;
}

function shown() {
  let list = songs;
  if (tab === 'artists') list = songs.filter((s) => artistOf(s) === openList);
  if (tab === 'lists') list = isList() ? byPaths(lists[openList]) : collection(openList.slice(1));
  if (canSort() && sortId() !== 'manual') list = [...list].sort((SORTS[sortId()] || SORTS.title)[1]);
  const words = norm($('search').value).split(/\s+/).filter(Boolean);
  if (!words.length) return list;
  // best matches first: an exact title, then title words, then artist and album
  const q = words.join(' ');
  const rank = (s) => {
    const title = norm(s.title), artist = norm(artistOf(s));
    return words.reduce((n, w) => n + fieldScore(title, w) * 3 + fieldScore(artist, w) * 2, title === q ? 100 : 0);
  };
  const found = list.filter((s) => words.every((w) => fieldScore(s.key, w)));
  const score = new Map(found.map((s) => [s, rank(s)]));
  return found.sort((a, b) => score.get(b) - score.get(a));
}

function render() {
  const view = $('view');
  view.replaceChildren();
  $('heading').textContent = openList ? (openList[0] === '\0' ? AUTO[openList.slice(1)][0] : openList) : { songs: 'Songs', artists: 'Artists', lists: 'Playlists', tuner: 'Tuner', settings: 'Settings' }[tab];
  [...$('tabs').children].forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
  $('sort').hidden = tab === 'settings' || !canSort();
  if (tab === 'settings') return settings(view);
  if (tab === 'tuner') return window.Sheet.tuner.open(view);
  window.Sheet?.tuner.close();
  if (!granted) return view.append(el('p', { className: 'empty' }, 'Orpheus needs permission to read the music on this phone.'), button('Allow access', allow, 'big'));
  if (tab === 'lists' && !openList) return playlists(view);
  if (tab === 'artists' && !openList) return artists(view);
  if (isList()) view.append(button('Delete playlist', () => { if (confirm('Delete ' + openList + '?')) { delete lists[openList]; save('lists', lists); openList = null; render(); } }, 'icon'));
  const list = shown();
  if (!list.length) view.append(el('p', { className: 'empty' }, 'No songs here yet.'));
  for (const s of list.slice(0, limit)) {
    const row = el('div', { className: 'item' + (s === current ? ' playing' : '') },
      button(el('span', {}, el('b', { dir: 'auto' }, s.title), el('small', { dir: 'auto' }, artistOf(s))), () => { queue = list; play(s); }),
      button(ico('heart'), () => like(s), 'icon' + (liked.has(s.path) ? ' on' : '')));
    if (isList()) row.append(button(ico('x'), () => { lists[openList] = lists[openList].filter((p) => p !== s.path); save('lists', lists); render(); }, 'icon'));
    row.dataset.path = s.path;
    view.append(row);
  }
  if (list.length > limit) view.append(button('Show more', () => { const y = view.scrollTop; limit += 150; render(); view.scrollTop = y; }, 'big'));
}

function newList() {
  const name = (prompt('Playlist name') || '').trim();
  if (name && !Object.hasOwn(lists, name)) { lists[name] = []; save('lists', lists); }
  return name;
}

function playlists(view) {
  for (const [id, [label, mark]] of Object.entries(AUTO)) {
    const m = mark === 'heart' ? ico('heart') : icon(mark);
    view.append(group(el('span', { className: 'mark' }, m), label, collection(id).length, '\0' + id));
  }
  view.append(el('h3', {}, 'Playlists', button('+ Create new', () => { newList(); render(); })));
  for (const name of Object.keys(lists)) {
    const img = el('img', { className: 'mark' });
    cover(img, byPaths(lists[name])[0]);
    view.append(group(img, name, lists[name].length, name));
  }
}

function group(mark, label, count, id) {
  const b = button(el('span', {}, el('b', { dir: 'auto' }, label), el('small', {}, count + ' songs')), () => { openList = id; limit = 150; render(); });
  if (mark) b.prepend(mark);
  return el('div', { className: 'item' }, b);
}

// Same row as group(), with its picture in front
function artists(view) {
  const all = new Map();
  for (const s of songs) all.set(artistOf(s), (all.get(artistOf(s)) || 0) + 1);
  for (const [name, count] of [...all].sort((a, b) => a[0].localeCompare(b[0]))) {
    const row = group(null, name, count, name);
    row.firstChild.prepend(el('span', { className: 'mark' }, icon('person')));
    view.append(row);
  }
}

function applyOpts() {
  const s = document.documentElement.style;
  s.setProperty('--ui', '"' + opts.ui + '"');
  s.setProperty('--head', '"' + opts.head + '"');
  s.fontSize = opts.size + 'px';
  document.body.classList.toggle('spin', !!opts.disc);
  document.body.classList.toggle('fx', opts.fx);
  save('opts', opts);
}

// Our own dropdown, so it follows the theme instead of looking like Android's
function choose(title, value, choices, onpick, isFont) {
  const close = () => { $('picker').hidden = true; };
  $('picker').replaceChildren(el('div', {}, el('h2', {}, title), ...choices.map(([v, t]) => {
    const b = button(t, () => { close(); onpick(v); }, 'choice' + (v === value ? ' on' : ''));
    if (isFont) b.style.fontFamily = '"' + v + '"';
    return b;
  })));
  $('picker').onclick = (e) => { if (e.target === $('picker')) close(); };
  $('picker').hidden = false;
}

const FONTS = ['Manrope', 'Inter', 'Outfit', 'Space Grotesk', 'Vazirmatn', 'Montserrat', 'Rubik', 'Nunito', 'Quicksand', 'Raleway'];
const HEADS = ['Cinzel', 'Playfair Display', 'Cormorant', 'Orbitron', 'Lora', 'Oswald', 'Montserrat', 'Vazirmatn'];

function settings(view) {
  const card = (name) => { const c = el('div', { className: 'card' }, el('h3', {}, name)); view.append(c); return c; };
  const pick = (box, label, value, choices, onpick, isFont) => {
    const current = (choices.find(([v]) => v === value) || choices[0])[1];
    box.append(button(el('span', {}, el('small', {}, label), el('b', {}, current)), () => choose(label, value, choices, onpick, isFont), 'setting'));
  };
  const same = (names) => names.map((n) => [n, n]);
  const set = (key) => (v) => { opts[key] = v; applyOpts(); render(); };

  const look = card('Theme');
  pick(look, 'Mode', getMode(), [['dark', 'Dark'], ['light', 'Light']], (m) => { setMode(m); render(); });
  const grid = el('div', { className: 'themes' });
  for (const id of [...ORDER, 'custom']) {
    const v = themeVars(id, getTheme().custom);
    const swatch = el('i', {});
    swatch.style.background = gradOf(v.g);
    const b = button(el('span', {}, swatch, el('small', {}, id === 'custom' ? 'Custom' : THEMES[id].label)),
      () => { applyTheme(id); render(); }, 'theme' + (getTheme().id === id ? ' on' : ''));
    b.style.background = v.bg;
    grid.append(b);
  }
  const colour = el('input', { type: 'color', value: getTheme().custom });
  colour.onchange = () => { applyTheme('custom', colour.value); render(); };
  look.append(grid, el('label', {}, 'Custom colour ', colour));

  const text = card('Text');
  pick(text, 'Font', opts.ui, same(FONTS), set('ui'), true);
  pick(text, 'Heading font', opts.head, same(HEADS), set('head'), true);
  pick(text, 'Text size', opts.size, [[14, 'Small'], [16, 'Normal'], [18, 'Large'], [20, 'Extra large']], set('size'));

  const more = card('Effects and library');
  pick(more, 'Cover style', !!opts.disc, [[false, 'Square cover'], [true, 'Spinning disc']], set('disc'));
  pick(more, 'Animation speed', getAnimSpeed(), [['off', 'Off'], ['slow', 'Slow'], ['normal', 'Normal'], ['fast', 'Fast']], (v) => { setAnimSpeed(v); render(); });
  pick(more, 'Background glow', opts.fx, [[true, 'On'], [false, 'Off']], set('fx'));
  pick(more, 'Skip audio shorter than', opts.min, [[0, 'Keep everything'], [10, '10 seconds'], [30, '30 seconds'], [60, '1 minute']], (v) => { set('min')(v); scan(); });
  more.append(button('Rescan phone', scan, 'big'));
}

// Tells Android what is playing, for the media notification and lock screen
let closed = true;
function sync() {
  if (!current || closed) return;
  MusicLibrary.playbackState({ title: current.title, artist: artistOf(current), path: current.path,
    duration: audio.duration || current.duration, position: audio.currentTime, playing: !audio.paused, shuffle: opts.shuffle });
}

function like(s) {
  liked.has(s.path) ? liked.delete(s.path) : liked.add(s.path);
  save('liked', [...liked]);
  render();
  if (current) controls();
}


async function play(s) {
  current = s;
  // encode each part, so names containing # or ? still play
  audio.src = window.Capacitor.convertFileSrc('file://' + s.path.split('/').map(encodeURIComponent).join('/'));
  $('mTitle').textContent = $('title').textContent = s.title;
  $('mArtist').textContent = $('artist').textContent = artistOf(s);
  $('lyrics').value = lyrics[s.path] || '';
  showLyrics();
  if (!lyrics[s.path]) {
    // no lyrics of your own: use the ones inside the song file
    readLyrics(audio.src).then((text) => {
      if (current !== s || lyrics[s.path] || !text) return;
      $('lyrics').value = text;
      showLyrics();
    });
  }
  $('mini').hidden = false;
  plays[s.path] = (plays[s.path] || 0) + 1;
  save('plays', plays);
  render();
  controls();
  closed = false;
  audio.play().catch(() => {});
  sync();
  cover($('thumb'), s);
  await cover($('art'), s);
  if (current === s) $('bg').style.backgroundImage = 'url("' + $('art').src + '")';
}

function step(dir, ended) {
  if (!current) return;
  if (ended && opts.repeat === 'one') return play(current);
  let i = queue.indexOf(current) + dir;
  if (opts.shuffle && queue.length > 1) do { i = Math.floor(Math.random() * queue.length); } while (queue[i] === current);
  else if (ended && opts.repeat === 'off' && i >= queue.length) return;
  play(queue[(i + queue.length) % queue.length]);
}

function toggle() {
  if (audio.paused) audio.play();
  else audio.pause();
}

// Chords, notes and tabs are saved on the phone, one sheet per song
const sheets = load('sheets', {});
window.sheetStore = {
  sheet: async (path) => sheets[path] || null,
  setSheet: async (path, sheet) => { sheets[path] = sheet; save('sheets', sheets); }
};
// notes.js reads the lyrics from this hidden element
function showLyrics() {
  const text = $('lyrics').value;
  $('lyricsText').className = text ? '' : 'none';
  $('lyricsText').textContent = text;
}

function controls() {
  const flip = (key, value) => () => { opts[key] = value; save('opts', opts); controls(); sync(); };
  const nextRepeat = { off: 'all', all: 'one', one: 'off' }[opts.repeat];
  const playIcon = () => ico(audio.paused ? 'play' : 'pause');
  $('controls').replaceChildren(
    button(ico('shuffle'), flip('shuffle', !opts.shuffle), 'icon' + (opts.shuffle ? ' on' : '')),
    button(ico('prev'), () => step(-1), 'icon'),
    button(playIcon(), toggle, 'main'),
    button(ico('next'), () => step(1), 'icon'),
    button(ico(opts.repeat === 'one' ? 'repeat1' : 'repeat'), flip('repeat', nextRepeat), 'icon' + (opts.repeat !== 'off' ? ' on' : '')));
  $('extras').replaceChildren(button(icon('plus'), addToList), button(ico('heart'), () => like(current), liked.has(current.path) ? 'on' : ''), button(icon('queue'), showQueue));
  $('mPlay').replaceChildren(playIcon());
}

function addToList() {
  const add = (name) => {
    if (name === '\n') name = newList();
    if (name && !lists[name].includes(current.path)) { lists[name].push(current.path); save('lists', lists); }
    render();
  };
  choose('Add to playlist', null, [...Object.keys(lists).map((n) => [n, n]), ['\n', 'New playlist…']], add);
}

async function scan() {
  if (!granted) return;
  try {
    const r = await MusicLibrary.scan({ minSeconds: opts.min });
    songs = r.songs.map((s) => {
      s.title = s.title || s.path.split('/').pop();
      s.key = norm(s.title + ' ' + s.artist + ' ' + s.album);
      return s;
    });
    // keep the playing song and queue pointing at the fresh objects
    const fresh = (s) => songs.find((n) => n.path === s.path) || s;
    if (current) { current = fresh(current); queue = queue.map(fresh); }
    render();
  } catch (e) { alert(e.message); }
}

async function allow() {
  granted = (await MusicLibrary.requestAccess()).granted;
  render();
  scan();
}

function go(id) { tab = id; openList = null; limit = 150; $('search').value = ''; $('search').hidden = true; render(); }
function showQueue() {
  const next = queue.slice(queue.indexOf(current), queue.indexOf(current) + 100);
  choose('Up next', current.path, next.map((s) => [s.path, s.title]), (p) => play(next.find((s) => s.path === p)));
}
for (const [id, label, mark] of [['songs', 'Songs', ico('music')], ['artists', 'Artists', icon('person')], ['lists', 'Playlists', ico('playlist')], ['tuner', 'Tuner', icon('tuner')]]) {
  const b = button(mark, () => go(id));
  b.dataset.tab = id;
  b.append(label);
  $('tabs').append(b);
}
$('search').oninput = () => { limit = 150; render(); };
$('open').onclick = () => { $('sheet').hidden = false; };
$('close').onclick = () => { $('sheet').hidden = true; };
$('mPlay').onclick = toggle;
$('lyrics').oninput = (e) => { lyrics[current.path] = e.target.value; save('lyrics', lyrics); showLyrics(); };
$('find').append(icon('search'));
$('menu').append(icon('menu'));
$('close').append(icon('back'));
$('words').append(icon('words'));
$('mPrev').append(ico('prev'));
$('mNext').append(ico('next'));
$('mQueue').append(icon('queue'));
$('lyrics').hidden = true;
$('mPrev').onclick = () => step(-1);
$('mNext').onclick = () => step(1);
$('mQueue').onclick = showQueue;
$('words').onclick = () => { $('lyrics').hidden = !$('lyrics').hidden; if (!$('lyrics').hidden) $('lyrics').scrollIntoView({ behavior: 'smooth' }); };
// The practice screen has its own play button, since it covers the player
const practiceIcon = () => $('pPlay').replaceChildren(ico(audio.paused ? 'play' : 'pause'));
$('practice').append(icon('practice'));
$('pClose').append(icon('back'));
$('practice').onclick = () => {
  $('practicePage').hidden = false;
  $('pTitle').textContent = current.title;
  practiceIcon();
  window.Sheet.show(); // redraw now that it has a real width, for the staves
};
$('pClose').onclick = () => { $('practicePage').hidden = true; };
$('pPlay').onclick = toggle;
for (const name of ['play', 'pause']) audio.addEventListener(name, practiceIcon);
audio.addEventListener('loadstart', () => { if (current) $('pTitle').textContent = current.title; });
$('find').onclick = () => {
  if (tab === 'settings' || (tab !== 'songs' && !openList)) go('songs');
  $('search').hidden = false;
  $('search').focus();
};
$('menu').onclick = () => choose('Other', null, [['sort', 'Sort songs by'], ['settings', 'Themes and settings'], ['scan', 'Rescan phone']], (v) => {
  if (v === 'settings') go('settings');
  if (v === 'scan') scan();
  if (v === 'sort') chooseSort();
});
$('sort').append(icon('sort'));
$('sort').onclick = chooseSort;
$('seek').oninput = (e) => { if (audio.duration) audio.currentTime = (e.target.value / 1000) * audio.duration; };
audio.ontimeupdate = () => {
  $('now').textContent = time(audio.currentTime);
  $('total').textContent = time(audio.duration);
  $('seek').value = (audio.currentTime / audio.duration) * 1000 || 0;
  $('ring').style.setProperty('--p', (audio.currentTime / audio.duration) * 100 || 0);
};
audio.onplay = audio.onpause = () => { document.body.classList.toggle('on-air', !audio.paused); if (current) controls(); };
audio.onended = () => step(1, true);
audio.addEventListener('play', () => { closed = false; sync(); });
for (const name of ['pause', 'seeked', 'loadedmetadata']) audio.addEventListener(name, sync);
MusicLibrary.addListener('media', ({ action, seconds }) => {
  if (!current) return;
  if (action === 'play') audio.play();
  if (action === 'pause') audio.pause();
  if (action === 'next') step(1);
  if (action === 'prev') step(-1);
  if (action === 'seek') audio.currentTime = seconds;
  if (action === 'shuffle') { opts.shuffle = !opts.shuffle; save('opts', opts); controls(); sync(); }
  if (action === 'close') { closed = true; audio.pause(); MusicLibrary.playbackStop(); }
});

App.addListener('backButton', () => {
  if (selection.active) selection.clear();
  else if (!$('picker').hidden) $('picker').hidden = true;
  else if (!$('practicePage').hidden) $('practicePage').hidden = true;
  else if (!$('sheet').hidden) $('sheet').hidden = true;
  else if (openList) { openList = null; render(); }
  else if (tab !== 'songs') { tab = 'songs'; render(); }
  else App.minimizeApp();
});

// Press and hold to select; drag the handle to reorder a playlist
const selection = makeSelectable($('view'), {
  key: () => tab + ':' + openList,
  all: () => shown().map((s) => s.path),
  canReorder: () => isList() && sortId() === 'manual' && !$('search').value,
  reorder: (moving, after, before) => { lists[openList] = movePaths(lists[openList], moving, after, before); save('lists', lists); render(); },
  actions: () => [
    ['Play', (paths) => { queue = shown().filter((s) => paths.includes(s.path)); play(queue[0]); }],
    ['Like', (paths) => { paths.forEach((p) => liked.add(p)); save('liked', [...liked]); render(); }],
    ['Add to playlist', () => [...Object.keys(lists), null].map((n) => [n || 'New playlist…', (paths) => {
      const name = n || newList();
      if (!name) return;
      lists[name].push(...paths.filter((p) => !lists[name].includes(p)));
      save('lists', lists);
      render();
    }])],
    ...(isList() ? [['Remove from playlist', (paths) => { lists[openList] = lists[openList].filter((p) => !paths.includes(p)); save('lists', lists); render(); }]] : [])
  ]
});

animateOnChange($('heading'), $('view'));
applyOpts();
render();
MusicLibrary.permissionStatus().then((r) => { granted = r.granted; render(); scan(); });
