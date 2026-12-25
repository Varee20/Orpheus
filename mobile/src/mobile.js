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

// Makes Persian and Arabic spellings of the same letter match
const norm = (t) => t.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f\u064b-\u065f\u0640]/g, '')
  .replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/ة/g, 'ه').replace(/\u200c/g, ' ');

function shown() {
  let list = songs;
  if (tab === 'liked') list = songs.filter((s) => liked.has(s.path));
  if (tab === 'lists') list = (lists[openList] || []).map((p) => songs.find((s) => s.path === p)).filter(Boolean);
  const words = norm($('search').value).split(/\s+/).filter(Boolean);
  if (!words.length) return list;
  // title matches rank first
  const rank = (s) => words.filter((w) => norm(s.title).includes(w)).length;
  return list.filter((s) => words.every((w) => s.key.includes(w))).sort((a, b) => rank(b) - rank(a));
}

function render() {
  const view = $('view');
  view.replaceChildren();
  $('heading').textContent = tab === 'lists' && openList ? openList : { songs: 'Songs', liked: 'Liked', lists: 'Playlists', settings: 'Settings' }[tab];
  $('search').hidden = tab === 'settings' || (tab === 'lists' && !openList);
  [...$('tabs').children].forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
  if (tab === 'settings') return settings(view);
  if (!granted) return view.append(el('p', { className: 'empty' }, 'Orpheus needs permission to read the music on this phone.'), button('Allow access', allow, 'big'));
  if (tab === 'lists' && !openList) return playlists(view);
  if (openList && tab === 'lists') view.append(button('Delete playlist', () => { if (confirm('Delete ' + openList + '?')) { delete lists[openList]; save('lists', lists); openList = null; render(); } }, 'icon'));
  const list = shown();
  if (!list.length) view.append(el('p', { className: 'empty' }, 'No songs here yet.'));
  for (const s of list.slice(0, limit)) {
    const row = el('div', { className: 'song' + (s === current ? ' playing' : '') },
      button(el('span', {}, el('b', { dir: 'auto' }, s.title), el('small', { dir: 'auto' }, artistOf(s))), () => { queue = list; play(s); }),
      button(ico('heart'), () => like(s), 'icon' + (liked.has(s.path) ? ' on' : '')));
    if (tab === 'lists') row.append(button(ico('x'), () => { lists[openList] = lists[openList].filter((p) => p !== s.path); save('lists', lists); render(); }, 'icon'));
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
  view.append(button('New playlist', () => { newList(); render(); }, 'big'));
  for (const name of Object.keys(lists)) {
    view.append(el('div', { className: 'item' }, button(el('b', { dir: 'auto' }, name + ' (' + lists[name].length + ')'), () => { openList = name; limit = 150; render(); })));
  }
}

function applyOpts() {
  const s = document.documentElement.style;
  s.setProperty('--ui', '"' + opts.ui + '"');
  s.setProperty('--head', '"' + opts.head + '"');
  s.fontSize = opts.size + 'px';
  document.body.classList.toggle('spin', opts.spin);
  document.body.classList.toggle('fx', opts.fx);
  save('opts', opts);
}

function settings(view) {
  const pick = (label, value, choices, onpick) => {
    const sel = el('select', {}, ...choices.map(([v, t]) => el('option', { value: v }, t)));
    sel.value = value;
    sel.onchange = () => onpick(sel.value);
    view.append(el('label', {}, label, sel));
  };
  const same = (names) => names.map((n) => [n, n]);
  const set = (key) => (v) => { opts[key] = v; applyOpts(); };
  pick('Theme', getTheme().id, [...ORDER.map((id) => [id, THEMES[id].label]), ['custom', 'Custom colour']], (id) => { applyTheme(id); render(); });
  const colour = el('input', { type: 'color', value: getTheme().custom, className: 'field' });
  colour.onchange = () => { applyTheme('custom', colour.value); render(); };
  view.append(el('label', {}, 'Custom colour', colour));
  pick('Font', opts.ui, same(['Manrope', 'Inter', 'Outfit', 'Space Grotesk']), set('ui'));
  pick('Heading font', opts.head, same(['Cinzel', 'Playfair Display', 'Cormorant', 'Orbitron']), set('head'));
  pick('Text size', opts.size, [[14, 'Small'], [16, 'Normal'], [18, 'Large'], [20, 'Extra large']], (v) => set('size')(+v));
  pick('Spinning disc', opts.spin, [[true, 'On'], [false, 'Off']], (v) => set('spin')(v === 'true'));
  pick('Background glow', opts.fx, [[true, 'On'], [false, 'Off']], (v) => set('fx')(v === 'true'));
  pick('Skip audio shorter than', opts.min, [[0, 'Keep everything'], [10, '10 seconds'], [30, '30 seconds'], [60, '1 minute']], (v) => { set('min')(+v); scan(); });
  view.append(button('Rescan phone', scan, 'big'));
}

function like(s) {
  liked.has(s.path) ? liked.delete(s.path) : liked.add(s.path);
  save('liked', [...liked]);
  render();
  if (current) controls();
}

const info = () => ({ title: current.title, artist: artistOf(current) });

async function play(s) {
  current = s;
  // encode each part, so names containing # or ? still play
  audio.src = window.Capacitor.convertFileSrc('file://' + s.path.split('/').map(encodeURIComponent).join('/'));
  $('mTitle').textContent = $('title').textContent = s.title;
  $('mArtist').textContent = $('artist').textContent = artistOf(s);
  $('lyrics').value = lyrics[s.path] || '';
  $('mini').hidden = false;
  $('art').src = 'build/logo.png';
  render();
  controls();
  audio.play().catch(() => {});
  MusicLibrary.playbackStart(info());
  const pic = await MusicLibrary.art({ path: s.path });
  if (pic.data && current === s) $('art').src = pic.data;
}

function step(dir, ended) {
  if (!current) return;
  if (ended && opts.repeat === 'one') return play(current);
  let i = queue.indexOf(current) + dir;
  if (opts.shuffle && queue.length > 1) do { i = Math.floor(Math.random() * queue.length); } while (queue[i] === current);
  else if (ended && opts.repeat === 'off' && i >= queue.length) return MusicLibrary.playbackStop();
  play(queue[(i + queue.length) % queue.length]);
}

function toggle() {
  if (audio.paused) { audio.play(); MusicLibrary.playbackStart(info()); }
  else { audio.pause(); MusicLibrary.playbackStop(); }
}

function controls() {
  const flip = (key, value) => () => { opts[key] = value; save('opts', opts); controls(); };
  const nextRepeat = { off: 'all', all: 'one', one: 'off' }[opts.repeat];
  const icon = () => ico(audio.paused ? 'play' : 'pause');
  $('controls').replaceChildren(
    button(ico('shuffle'), flip('shuffle', !opts.shuffle), 'icon' + (opts.shuffle ? ' on' : '')),
    button(ico('prev'), () => step(-1), 'icon'),
    button(icon(), toggle, 'main'),
    button(ico('next'), () => step(1), 'icon'),
    button(ico(opts.repeat === 'one' ? 'repeat1' : 'repeat'), flip('repeat', nextRepeat), 'icon' + (opts.repeat !== 'off' ? ' on' : '')),
    button(ico('heart'), () => like(current), 'icon' + (liked.has(current.path) ? ' on' : '')));
  $('mPlay').replaceChildren(icon());
  $('addTo').replaceChildren(el('option', { value: '' }, 'Add to playlist…'),
    ...Object.keys(lists).map((n) => el('option', { value: n }, n)), el('option', { value: '\n' }, 'New playlist…'));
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

for (const [id, label, icon] of [['songs', 'Songs', 'music'], ['liked', 'Liked', 'heart'], ['lists', 'Playlists', 'playlist'], ['settings', 'Settings', 'settings']]) {
  const b = button(ico(icon), () => { tab = id; openList = null; limit = 150; $('search').value = ''; render(); });
  b.dataset.tab = id;
  b.append(label);
  $('tabs').append(b);
}
$('search').oninput = () => { limit = 150; render(); };
$('open').onclick = () => { $('sheet').hidden = false; };
$('close').onclick = () => { $('sheet').hidden = true; };
$('mPlay').onclick = toggle;
$('lyrics').oninput = (e) => { lyrics[current.path] = e.target.value; save('lyrics', lyrics); };
$('addTo').onchange = (e) => {
  const name = e.target.value === '\n' ? newList() : e.target.value;
  if (name && !lists[name].includes(current.path)) { lists[name].push(current.path); save('lists', lists); }
  controls();
  render();
};
$('seek').oninput = (e) => { if (audio.duration) audio.currentTime = (e.target.value / 1000) * audio.duration; };
audio.ontimeupdate = () => {
  $('now').textContent = time(audio.currentTime);
  $('total').textContent = time(audio.duration);
  $('seek').value = (audio.currentTime / audio.duration) * 1000 || 0;
};
audio.onplay = audio.onpause = () => { document.body.classList.toggle('on-air', !audio.paused); if (current) controls(); };
audio.onended = () => step(1, true);

App.addListener('backButton', () => {
  if (!$('sheet').hidden) $('sheet').hidden = true;
  else if (openList) { openList = null; render(); }
  else if (tab !== 'songs') { tab = 'songs'; render(); }
  else App.minimizeApp();
});

applyOpts();
render();
MusicLibrary.permissionStatus().then((r) => { granted = r.granted; render(); scan(); });
