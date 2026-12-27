/* ---------- Tabs, sync, tunings, tuner and practice tools ---------- */
(() => {
  const S = window.Sheet;
  if (!S) return;
  const $ = (s) => document.querySelector(s);
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };

  const fmtT = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
  const button = (text, onclick, cls = 'btn outline small') => {
    const b = el('button', cls, text);
    b.onclick = (e) => { e.stopPropagation(); onclick(b); };
    return b;
  };

  /* Sync: an empty clock stores the current time, a set one jumps there, right-click clears */
  function follow() {
    let best = null;
    const all = [...document.querySelectorAll('#shBody [data-t]')];
    all.forEach((n) => { if (+n.dataset.t <= audio.currentTime + 0.1 && (!best || +n.dataset.t >= +best.dataset.t)) best = n; });
    all.forEach((n) => n.classList.toggle('now', n === best));
  }
  function clock(t, set) {
    const b = button(t == null ? '⏱' : fmtT(t), () => { if (t == null) set(audio.currentTime); else audio.currentTime = t; }, 'clock');
    b.title = t == null ? 'Set to the current time' : 'Jump here (right-click clears)';
    b.oncontextmenu = (e) => { e.preventDefault(); set(null); };
    return b;
  }
  S.line = (row, l) => {
    const lrc = /\[(\d+):([\d.]+)\]/.exec($('#lyricsText').textContent.split('\n')[l] || '');
    const t = S.data.times?.[l] ?? (lrc ? +lrc[1] * 60 + +lrc[2] : null);
    if (t != null) row.dataset.t = t;
    row.prepend(clock(t, (v) => {
      S.data.times = S.data.times || {};
      if (v == null) delete S.data.times[l]; else S.data.times[l] = v;
      S.persist();
      S.show();
    }));
  };

  /* Tunings */
  const PRESETS = {
    Standard: 'E2 A2 D3 G3 B3 E4', 'Drop D': 'D2 A2 D3 G3 B3 E4', 'Half step down': 'Eb2 Ab2 Db3 Gb3 Bb3 Eb4',
    'D Standard': 'D2 G2 C3 F3 A3 D4', 'Drop C': 'C2 G2 C3 F3 A3 D4', 'Open G': 'D2 G2 D3 G3 B3 D4',
    'Open D': 'D2 A2 D3 F#3 A3 D4', DADGAD: 'D2 A2 D3 G3 A3 D4',
  };
  const NAMES = { C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11 };
  const freq = (n) => {
    const m = /^([A-G][#b]?)(\d)$/.exec(n);
    return m && m[1] in NAMES ? 440 * 2 ** (((+m[2] + 1) * 12 + NAMES[m[1]] - 69) / 12) : 0;
  };
  let loose = PRESETS.Standard; // used while no song is loaded
  let host = null; // the phone shows the tuner on its own page, not as a tab
  const redraw = () => {
    if (!host) return S.show();
    host.replaceChildren();
    S.views.tuner(host);
  };
  const tuning = () => (S.song ? S.data.tuning || PRESETS.Standard : loose);
  function setTuning(v) {
    locked = null;
    if (S.song) { S.data.tuning = v; S.persist(); } else loose = v;
    redraw();
  }

  /* Tabs, in sections that can each have a time */
  let timer;
  S.views.tabs = (body) => {
    if (!S.song) { body.textContent = 'Play a song first.'; return; }
    const owner = S.song;
    const data = S.data;
    const list = Array.isArray(data.tabs) ? data.tabs : (data.tabs = []);
    list.forEach((sec, i) => {
      const box = el('div', 'sec');
      if (sec.t != null) box.dataset.t = sec.t;
      const head = el('div', 'sec-head');
      head.append(clock(sec.t ?? null, (v) => { sec.t = v; S.persist(); S.show(); }), button('Delete', (b) => {
        if (b.textContent === 'Delete') { b.textContent = 'Sure?'; return; }
        list.splice(i, 1); S.persist(); S.show();
      }, 'clock'));
      const area = el('textarea', 'tabarea');
      area.value = sec.v;
      area.wrap = 'off';
      area.spellcheck = false;
      area.rows = Math.max(7, sec.v.split('\n').length);
      area.oninput = () => {
        sec.v = area.value;
        clearTimeout(timer);
        timer = setTimeout(() => S.write(owner, data), 600);
      };
      box.append(head, area);
      body.append(box);
    });
    body.append(button('+ Add tab section', () => {
      const v = tuning().split(' ').reverse().map((n) => n.slice(0, -1).padEnd(2) + '|------------------------|').join('\n');
      list.push({ t: null, v });
      S.persist();
      S.show();
    }));
  };

  /* Tuner: reference tones plus the microphone */
  let ctx, stream, loop, locked = null;
  const audioCtx = () => (ctx = ctx || new AudioContext({ sampleRate: 48000 })); // very high rates lose the low strings

  function pluck(f) {
    const c = audioCtx();
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = 'triangle';
    o.frequency.value = f;
    g.gain.setValueAtTime(0.4, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 2.5);
    o.connect(g).connect(c.destination);
    o.start();
    o.stop(c.currentTime + 2.5);
  }

  // YIN pitch detection: the first strong dip in the difference function is the period
  function pitch(buf, rate) {
    const size = 2048;
    const max = Math.floor(rate / 55);
    if (Math.sqrt(buf.reduce((a, v) => a + v * v, 0) / buf.length) < 0.0015) return 0;
    const d = [1];
    let sum = 0;
    for (let tau = 1; tau <= max; tau++) {
      let diff = 0;
      for (let i = 0; i < size; i++) diff += (buf[i] - buf[i + tau]) ** 2;
      sum += diff;
      d[tau] = (diff * tau) / sum || 1;
    }
    // Take the shortest period that fits nearly as well as the best one, so overtones don't win
    const min = Math.floor(rate / 1000);
    let low = min;
    for (let t = min; t < max; t++) if (d[t] < d[low]) low = t;
    if (d[low] > 0.35) return 0;
    const limit = Math.max(0.1, d[low] + 0.05);
    let t = min;
    while (t < max && d[t] >= limit) t++;
    while (t + 1 < max && d[t + 1] < d[t]) t++;
    const [a, b, c] = [d[t - 1], d[t], d[t + 1] ?? d[t]];
    return rate / (t + (a - c) / (2 * (a - 2 * b + c) || 1));
  }

  function stopMic() {
    clearInterval(loop);
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
  }

  async function startMic() {
    try {
      const clean = { echoCancellation: false, noiseSuppression: false, autoGainControl: true };
      const id = localStorage.getItem('orpheus-mic'); // picked in Settings
      const open = (audio) => navigator.mediaDevices.getUserMedia({ audio });
      // if the chosen mic is unplugged, fall back to the Windows default
      stream = id ? await open({ ...clean, deviceId: { exact: id } }).catch(() => open(clean)) : await open(clean);
    } catch (e) {
      $('#tnRead').textContent = `Could not open the microphone (${e.name}). Check the microphone permission.`;
      return;
    }
    audio.pause(); // otherwise the tuner hears the song
    const c = audioCtx();
    await c.resume();
    const an = c.createAnalyser();
    an.fftSize = 4096;
    c.createMediaStreamSource(stream).connect(an);
    const buf = new Float32Array(an.fftSize);
    let heard = 0; // when a note was last recognised
    let recent = []; // the last few readings, to ignore one-off wrong guesses
    loop = setInterval(() => {
      an.getFloatTimeDomainData(buf);
      const level = Math.sqrt(buf.reduce((a, v) => a + v * v, 0) / buf.length);
      const raw = pitch(buf, c.sampleRate);
      const out = $('#tnRead');
      if (!out) return;
      $('#tnLevel').value = Math.min(1, level * 12);
      if (!raw) {
        if (Date.now() - heard > 1500) out.textContent = level < 0.0015 ? 'Hearing nothing. Try another mic or turn its volume up.' : 'I hear sound but no clear note. Pluck one string, closer to the mic.';
        return;
      }
      if (Date.now() - heard > 500) recent = [];
      heard = Date.now();
      recent = [...recent, raw].slice(-5);
      const f = [...recent].sort((x, y) => x - y)[Math.floor(recent.length / 2)];
      const midi = Math.round(69 + 12 * Math.log2(f / 440));
      const note = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][midi % 12] + (Math.floor(midi / 12) - 1);
      const strings = tuning().split(' ');
      const cents = (n) => 1200 * Math.log2(f / freq(n));
      const target = strings.reduce((a, b) => (Math.abs(cents(b)) < Math.abs(cents(a)) ? b : a));
      const off = Math.round(cents(target));
      out.textContent = `Heard ${note} · ${target} string: ` + (Math.abs(off) <= 5 ? 'in tune ✓' : off < 0 ? `flat ${-off} cents, tighten` : `sharp ${off} cents, loosen`);
      out.classList.toggle('ok', Math.abs(off) <= 5);
      // square root so small errors still move the needle visibly; the ends are 2 semitones off
      $('#tnNeedle').style.left = `${50 + Math.sign(off) * Math.min(50, 50 * Math.sqrt(Math.abs(off) / 200))}%`;
    }, 120);
    redraw();
  }

  S.views.tuner = (body) => {
    const chips = el('div', 'chips');
    Object.entries(PRESETS).forEach(([name, v]) => chips.append(button(name, () => setTuning(v), 'chip' + (tuning() === v ? ' on' : ''))));
    const custom = el('input', 'field');
    custom.value = tuning();
    custom.title = 'Custom tuning: six notes, low to high, then Enter';
    custom.onchange = () => {
      const notes = custom.value.trim().split(/\s+/);
      if (notes.length === 6 && notes.every(freq)) setTuning(notes.join(' '));
      else custom.value = tuning();
    };
    const strings = el('div', 'chips');
    tuning().split(' ').forEach((n) => strings.append(button(n, () => pluck(freq(n)), 'chip')));
    const read = el('div', null, stream ? `Listening on ${stream.getAudioTracks()[0].label || 'your mic'}. Play a string…` : 'Tap a string to hear it.');
    read.id = 'tnRead';
    const meter = el('div', 'meter');
    const needle = el('i');
    needle.id = 'tnNeedle';
    meter.append(needle);
    const mic = button(stream ? 'Stop mic' : 'Start mic tuner', () => { if (stream) { stopMic(); redraw(); } else startMic(); });
    const level = el('meter', 'level');
    level.id = 'tnLevel';
    level.title = 'How loud the mic is hearing you';
    body.append(chips, custom, strings, meter, read, level, mic);
  };

  /* Practice: speed, A-B loop, tempo and key */
  const bar = el('div', 'practice');
  $('#songsheet').prepend(bar);
  let a = null, b = null, taps = [];
  const speeds = [0.5, 0.75, 0.9, 1].map((r) => button(`${r * 100}%`, () => speed(r), 'chip'));
  function speed(r) {
    audio.preservesPitch = true;
    audio.defaultPlaybackRate = audio.playbackRate = r;
    speeds.forEach((s) => s.classList.toggle('on', s.textContent === `${r * 100}%`));
  }
  const aBtn = button('A', () => { a = audio.currentTime; if (b <= a) b = null; paint(); }, 'chip');
  const bBtn = button('B', () => { if (a != null && audio.currentTime > a) b = audio.currentTime; paint(); }, 'chip');
  function paint() {
    aBtn.textContent = a == null ? 'A' : `A ${fmtT(a)}`;
    bBtn.textContent = b == null ? 'B' : `B ${fmtT(b)}`;
  }
  const field = (name, key) => {
    const i = el('input', 'field short');
    i.placeholder = name;
    i.onchange = () => { if (!S.song) return; S.data[key] = i.value.trim() || undefined; S.persist(); };
    return i;
  };
  const bpm = field('BPM', 'bpm');
  const key = field('Key', 'key');
  const tap = button('Tap', () => {
    const now = performance.now();
    if (now - taps[taps.length - 1] > 2000) taps = [];
    taps.push(now);
    taps = taps.slice(-8);
    if (taps.length > 1) { bpm.value = Math.round((60000 * (taps.length - 1)) / (now - taps[0])); bpm.onchange(); }
  }, 'chip');
  const row = (...kids) => { const r = el('div', 'chips'); r.append(...kids); return r; };
  bar.append(row(...speeds), row(aBtn, bBtn, button('Clear loop', () => { a = b = null; paint(); }, 'chip')), row(bpm, tap, key));
  setInterval(() => { if (b != null && !audio.paused && audio.currentTime >= b) audio.currentTime = a; }, 50);

  /* Strumming pattern, at the top of the Chords tab */
  const STROKES = {
    d: ['↓', 'Down'], u: ['↑', 'Up'], D: ['⇓', 'Accented down'], U: ['⇑', 'Accented up'],
    x: ['✕', 'Muted chuck'], p: ['↓PM', 'Palm-muted down'], r: ['–', 'Silence'],
  };
  const strum = el('div', 'strum');
  $('#shBody').before(strum);
  function paintStrum(tab) {
    strum.replaceChildren();
    strum.hidden = tab !== 'chords' || !S.song;
    if (strum.hidden) return;
    const list = S.data.strum || [];
    const set = (next) => { S.data.strum = next; paintStrum(tab); S.persist(); };
    const add = el('div', 'chips');
    add.append(el('b', null, 'Strumming'));
    Object.entries(STROKES).forEach(([id, [sym, name]]) => {
      const btn = button(sym, () => set([...(S.data.strum || []), id]), 'chip');
      btn.title = name;
      add.append(btn);
    });
    const pattern = el('div', 'chips');
    list.forEach((id, i) => {
      const cell = button(STROKES[id][0], () => set(list.filter((_, n) => n !== i)), 'stroke');
      cell.title = STROKES[id][1] + ' (click to remove)';
      cell.append(el('small', null, i % 2 ? '&' : String((i / 2) % 4 + 1)));
      pattern.append(cell);
    });
    if (list.length) pattern.append(button('Clear', () => set([]), 'clock'));
    strum.append(add, pattern);
  }

  S.onShow = (tab) => {
    paintStrum(tab);
    if (tab !== 'tuner' && !host) stopMic();
    bpm.value = S.data.bpm || '';
    key.value = S.data.key || '';
    setTimeout(follow);
  };
  audio.addEventListener('timeupdate', follow);
  audio.addEventListener('loadstart', () => { a = b = locked = null; paint(); speed(1); });

  if (window.sheetStore) {
    // phone: the bottom toolbar opens and closes the tuner
    S.tuner = {
      open: (box) => { host = el('div', 'tunerpage'); box.append(host); redraw(); },
      close: () => { if (host) { host = null; stopMic(); } },
    };
  } else {
    const tunerTab = el('button', 'sh-tab', 'Tuner');
    tunerTab.dataset.sh = 'tuner';
    $('.sh-head').append(tunerTab);
    S.bindTab(tunerTab);
  }
  speed(1);
  S.show();

  /* The practice window (desktop). It stops above the player bar so play and seek stay usable. */
  const win = $('#practiceWin');
  if (!win) return;
  const title = () => { $('#pwinTitle').textContent = current ? `Practice: ${current.title}` : 'Practice'; };
  const closeWin = () => { win.hidden = true; stopMic(); };
  $('#practiceBtn').onclick = () => {
    win.style.bottom = `${$('#bar').offsetHeight}px`;
    win.hidden = false;
    title();
    S.show(); // redraw now that the window has a real width, for the staves
  };
  $('#pwinClose').onclick = closeWin;
  win.onmousedown = (e) => { if (e.target === win) closeWin(); };
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !win.hidden && e.target.tagName !== 'INPUT') closeWin(); });
  audio.addEventListener('loadstart', title);
})();
