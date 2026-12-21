const $ = (s) => document.querySelector(s);
const fmt = (s) => (isFinite(s) ? Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0') : '0:00');
const setIcon = (node, name, fill) => node.replaceChildren(ico(name, fill ? 'fill' : ''));
const setPct = (input, pct) => input.style.setProperty('--pct', pct + '%');
document.querySelectorAll('[data-ico]').forEach((n) => n.append(ico(n.dataset.ico, n.hasAttribute('data-fill') ? 'fill' : '')));

// Your logo, used on the disc when a song has no cover art
function logoMark() {
  const im = document.createElement('img');
  im.className = 'label-logo';
  im.src = 'build/logo.png';
  im.alt = '';
  im.onerror = () => im.replaceWith(ico('logo'));
  return im;
}

function setCover(url) {
  const label = $('#label');
  label.replaceChildren();
  if (url) { const im = document.createElement('img'); im.src = url; im.alt = ''; label.append(im); }
  else label.append(logoMark());
}
setCover(null);

// Each key of a state patch from the main window is handled here
const paintTitle = () => { document.title = $('#t').textContent + ' · ' + $('#a').textContent; };
const apply = {
  title: (v) => { $('#t').textContent = v; $('#t').dir = 'auto'; paintTitle(); },
  artist: (v) => { $('#a').textContent = v; $('#a').dir = 'auto'; paintTitle(); },
  cover: setCover,
  playing: (v) => { setIcon($('#play'), v ? 'pause' : 'play', true); document.body.classList.toggle('paused', !v); },
  liked: (v) => $('#like').classList.toggle('liked', !!v),
  shuffle: (v) => $('#shuffle').classList.toggle('on', !!v),
  repeat: (v) => { $('#repeat').classList.toggle('on', v !== 'off'); setIcon($('#repeat'), v === 'one' ? 'repeat1' : 'repeat'); },
  spin: (v) => document.body.classList.toggle('nospin', !v),
  fonts: (f) => { const s = document.documentElement.style; s.setProperty('--ui', f.ui); s.setProperty('--display', f.display); },
  theme: (t) => {
    const s = document.documentElement.style;
    s.setProperty('--g1', t.g[0]); s.setProperty('--g2', t.g[1]); s.setProperty('--g3', t.g[2]);
    s.setProperty('--bg', t.bg); s.setProperty('--panel', t.panel); s.setProperty('--glow', t.glow); s.setProperty('--line', t.line);
  },
};
window.widget.onState((patch) => { for (const k in patch) if (apply[k]) apply[k](patch[k]); });
window.widget.onTime(({ cur, dur }) => {
  $('#cur').textContent = fmt(cur);
  $('#dur').textContent = fmt(dur);
  if (dur) { const v = (cur / dur) * 1000; $('#seek').value = v; setPct($('#seek'), v / 10); }
});

const send = (name) => () => window.widget.cmd(name);
$('#play').onclick = send('toggle');
$('#next').onclick = send('next');
$('#prev').onclick = send('prev');
$('#shuffle').onclick = send('shuffle');
$('#repeat').onclick = send('repeat');
$('#like').onclick = send('like');
$('#seek').oninput = (e) => { setPct(e.target, e.target.value / 10); window.widget.cmd('seek', e.target.value / 1000); };
$('#close').onclick = () => window.widget.close();
$('#min').onclick = () => window.widget.minimize();
$('#openMain').onclick = () => window.widget.openMain();
$('#brand').onclick = () => window.widget.openMain();

// Pin = keep the widget on top of other windows
const paintPin = (onTop) => { $('#pin').classList.toggle('on', onTop); $('#pin').title = onTop ? 'Pinned on top (click to unpin)' : 'Keep on top'; };
window.widget.prefs().then((p) => paintPin(p.onTop));
$('#pin').onclick = async () => {
  const p = await window.widget.prefs();
  const next = await window.widget.setPrefs({ onTop: !p.onTop });
  paintPin(next.onTop);
};

// Space plays / pauses here too
document.addEventListener('keydown', (e) => {
  if (e.code === 'Space') { e.preventDefault(); window.widget.cmd('toggle'); }
});
document.addEventListener('keyup', (e) => { if (e.code === 'Space') e.preventDefault(); });

setPct($('#seek'), 0);
