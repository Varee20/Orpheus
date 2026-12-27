/* ---------- Chords and music notes dragged onto the lyrics ---------- */
(() => {
  // Own helpers: the phone app's $ and el work differently from the desktop's
  const $ = (s) => document.querySelector(s);
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };
  const store = window.sheetStore || window.orpheus; // phone or desktop

  const SCALE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const FLATS = { Db: 'C#', Eb: 'D#', Gb: 'F#', Ab: 'G#', Bb: 'A#' };
  const shiftChord = (c, n) => c.replace(/[A-G][#b]?/g, (r) => {
    const i = SCALE.indexOf(FLATS[r] || r);
    return i < 0 ? r : SCALE[(i + n + 120) % 12];
  });

  // Note shapes are drawn here; clefs, rests and accidentals come from the Windows symbol font
  const head = (x, y, open) => `<ellipse cx="${x}" cy="${y}" rx="4" ry="3" transform="rotate(-20 ${x} ${y})" ${open ? 'fill="none" stroke="currentColor" stroke-width="1.6"' : ''}/>`;
  const line = (d, w = 1.4) => `<path d="${d}" fill="none" stroke="currentColor" stroke-width="${w}"/>`;
  const SHAPES = {
    whole: head(10, 17, true),
    half: head(8, 19, true) + line('M12 18V3'),
    quarter: head(8, 19) + line('M12 18V3'),
    eighth: head(7, 19) + line('M11 18V3c0 4 7 5 5 11'),
    sixteenth: head(7, 19) + line('M11 18V3c0 4 7 4 5 9M11 8c0 4 7 4 5 9'),
    beam8: head(4, 19) + head(14, 19) + line('M8 18V4M18 18V4') + line('M8 5H18', 3),
    beam16: head(4, 19) + head(14, 19) + line('M8 18V4M18 18V4') + line('M8 5H18M8 10H18', 2.4),
  };
  const GLYPHS_CLEF = '\u{1D11E}';
  const GLYPHS = { restQ: '\u{1D13D}', rest8: '\u{1D13E}', rest16: '\u{1D13F}', sharp: '\u266F', flat: '\u266D', natural: '\u266E' };

  function symbol(id) {
    const s = el('span', 'sym', GLYPHS[id]);
    if (SHAPES[id]) s.innerHTML = `<svg viewBox="0 0 20 24" fill="currentColor">${SHAPES[id]}</svg>`;
    return s;
  }

  let tab = 'chords';
  let song = null; // path of the song the data belongs to
  let data = {};   // { chords: [{l, w, v}], notes: [{l, w, v}], shift }  l = line, w = word
  let pick = 'quarter'; // the symbol placed by a plain click
  let drag = null;

  const body = $('#shBody');
  const pre = $('#lyricsText');
  const marks = () => (Array.isArray(data[tab]) ? data[tab] : (data[tab] = []));
  const persist = () => {
    ['chords', 'notes', 'tabs', 'strum'].forEach((k) => { if (Array.isArray(data[k]) && !data[k].length) delete data[k]; });
    store.setSheet(song, data);
  };
  const change = () => { persist(); show(); };

  // What extras.js plugs into
  const bindTab = (b) => (b.onclick = () => { tab = b.dataset.sh; drag = null; show(); });
  const api = (window.Sheet = {
    views: {}, persist, show: () => show(), bindTab, write: (p, d) => store.setSheet(p, d),
    get data() { return data; },
    get song() { return song; },
  });

  function askChord(word, mark, l, w) {
    body.querySelector('.ch-input')?.remove();
    const inp = el('input', 'ch-input');
    inp.value = mark ? mark.v : '';
    inp.placeholder = 'Am';
    let done = false;
    const owner = data; // the song may change while you type
    const finish = (ok) => {
      if (done) return;
      done = true;
      const v = inp.value.trim();
      if (data !== owner) return; // the list is being redrawn anyway
      if (!ok) return inp.remove();
      inp.remove();
      if (mark && !v) data.chords = marks().filter((m) => m !== mark);
      else if (mark) mark.v = v;
      else if (v) marks().push({ l, w, v });
      else return;
      change();
    };
    inp.onkeydown = (e) => { if (e.key === 'Enter') finish(true); if (e.key === 'Escape') finish(false); };
    inp.onblur = () => finish(true);
    inp.onclick = (e) => e.stopPropagation();
    word.append(inp);
    inp.focus();
  }

  function place(word, l, w) {
    const from = drag;
    drag = null;
    if (from && from.mark) { Object.assign(from.mark, { l, w }); change(); }
    else askChord(word, null, l, w);
  }

  function draggable(node, info) {
    node.draggable = true;
    node.ondragstart = (e) => { drag = info; e.dataTransfer.setData('text/plain', 'mark'); };
  }

  // Staff positions: step 0 is the low A, 4 the bottom line, 12 the top line, 16 the high C
  const stepY = (s) => 100 - 5 * s;
  const glyph = (v, x, y) => `<text x="${x}" y="${y}" text-anchor="middle" fill="currentColor" font-family="Segoe UI Symbol" font-size="28">${GLYPHS[v]}</text>`;

  function noteSvg(m, W) {
    const x = m.x * W;
    if (/^rest/.test(m.v)) return glyph(m.v, x, 70);
    if (GLYPHS[m.v]) return glyph(m.v, x, stepY(m.s) + 6);
    const y = stepY(m.s);
    const up = m.s < 8;
    const d = up ? -1 : 1;
    const beam = m.v.startsWith('beam');
    const xs = beam ? [x - 9, x + 9] : [x];
    const end = y + 30 * d;
    let out = '';
    xs.forEach((hx) => {
      [[2, 90], [0, 100], [14, 30], [16, 20]].forEach(([s, ly]) => {
        if (s < 8 ? m.s <= s : m.s >= s) out += line(`M${hx - 8} ${ly}h16`, 1);
      });
      const open = m.v === 'whole' || m.v === 'half';
      out += `<ellipse cx="${hx}" cy="${y}" rx="5.5" ry="4" transform="rotate(-20 ${hx} ${y})" fill="${open ? 'none' : 'currentColor'}" stroke="currentColor" stroke-width="1.5"/>`;
      if (m.v !== 'whole') out += line(`M${hx - 5 * d} ${y}V${end}`);
    });
    const sx = x - 5 * d;
    if (m.v === 'eighth' || m.v === 'sixteenth') out += line(`M${sx} ${end}c0 ${-7 * d} 10 ${-8 * d} 6 ${-17 * d}`);
    if (m.v === 'sixteenth') out += line(`M${sx} ${end - 7 * d}c0 ${-7 * d} 10 ${-8 * d} 6 ${-15 * d}`);
    if (beam) out += line(`M${xs[0] - 5 * d} ${end}h18`, 4);
    if (m.v === 'beam16') out += line(`M${xs[0] - 5 * d} ${end - 7 * d}h18`, 3);
    return out + `<text x="${x}" y="128" text-anchor="middle" font-size="11" fill="currentColor">${'ABCDEFG'[m.s % 7]}</text>`;
  }

  // One five-line staff for a lyric line. Click to add, drag to move, click a note to remove.
  function staff(l) {
    const W = body.clientWidth || 300;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', `0 0 ${W} 132`);
    svg.setAttribute('class', 'staff');
    const base = [40, 50, 60, 70, 80].map((y) => line(`M0 ${y}H${W}`, 0.7)).join('') + `<text x="4" y="80" fill="currentColor" font-family="Segoe UI Symbol" font-size="44">${GLYPHS_CLEF}</text>`;
    const mine = () => marks().filter((m) => m.l === l && m.s != null);
    const draw = (ghost) => {
      svg.innerHTML = base + mine().map((m) => `<g class="n" data-i="${marks().indexOf(m)}">${noteSvg(m, W)}</g>`).join('') + (ghost ? `<g class="ghost">${noteSvg(ghost, W)}</g>` : '');
    };
    const spot = (e) => {
      const r = svg.getBoundingClientRect();
      const x = Math.min(W - 14, Math.max(42, ((e.clientX - r.left) / r.width) * W));
      const s = Math.min(16, Math.max(0, Math.round((100 - ((e.clientY - r.top) / r.height) * 132) / 5)));
      return { x: x / W, s };
    };
    const add = (e, v) => { marks().push({ l, v, ...spot(e) }); persist(); draw(); };
    let held = null;
    let skip = false; // a press on a note must not also add one

    // Adding on click (not on press) means scrolling over a staff on the phone adds nothing
    svg.onclick = (e) => { if (!skip && !e.target.closest('.n')) add(e, pick); };
    svg.addEventListener('touchstart', (e) => { if (e.target.closest('.n')) e.preventDefault(); }, { passive: false });
    svg.onpointercancel = () => { held = null; draw(); };
    svg.onpointerdown = (e) => {
      const hit = e.target.closest('.n');
      skip = !!hit;
      if (!hit) return;
      held = { mark: marks()[hit.dataset.i], x: e.clientX, y: e.clientY, moved: false };
      svg.setPointerCapture(e.pointerId);
    };
    svg.onpointermove = (e) => {
      if (!held) return e.pointerType === 'mouse' ? draw(e.target.closest('.n') ? null : { v: pick, ...spot(e) }) : undefined;
      if (Math.hypot(e.clientX - held.x, e.clientY - held.y) > 3) held.moved = true;
      if (held.moved) { Object.assign(held.mark, spot(e)); draw(); }
    };
    svg.onpointerup = () => {
      if (!held) return;
      if (!held.moved) data.notes = marks().filter((m) => m !== held.mark);
      held = null;
      persist();
      draw();
    };
    svg.onpointerleave = () => { if (!held) draw(); };
    svg.ondragover = (e) => { if (drag && drag.id) e.preventDefault(); };
    svg.ondrop = (e) => { e.preventDefault(); add(e, drag.id); drag = null; };
    draw();
    return svg;
  }

  function tools() {
    const box = $('#shTools');
    box.replaceChildren();
    if (tab === 'chords') {
      box.append(el('small', null, 'Click a word to add a chord'));
    } else if (tab === 'notes') {
      [...Object.keys(SHAPES), ...Object.keys(GLYPHS)].forEach((id) => {
        const b = el('button', 'tool' + (pick === id ? ' on' : ''));
        b.append(symbol(id));
        draggable(b, { id });
        b.onclick = () => { pick = id; tools(); };
        box.append(b);
      });
    }
  }

  function show() {
    document.querySelectorAll('.sh-tab').forEach((b) => b.classList.toggle('on', b.dataset.sh === tab));
    body.replaceChildren();
    api.onShow?.(tab);
    const view = api.views[tab];
    if (view) {
      $('#shTools').hidden = $('#shKey').hidden = true;
      body.className = '';
      view(body);
      return;
    }
    const text = pre.className === '' ? pre.textContent.replace(/\[\d+:[\d.]+\]/g, '') : '';
    const usable = tab !== 'tabs' && song && text;
    $('#shTools').hidden = !usable;
    $('#shKey').hidden = !usable || tab !== 'chords';
    $('#shShift').textContent = (data.shift > 0 ? '+' : '') + (data.shift || 0);
    body.className = usable ? '' : 'none';
    if (!usable) {
      body.textContent = tab === 'tabs' ? 'Tabs are coming in the next step.' : song ? 'Add lyrics first, then drop things on them.' : 'Play a song first.';
      return;
    }
    tools();
    text.split('\n').forEach((str, l) => {
      const row = el('div', 'ch-line');
      row.dir = /[\u0590-\u08ff]/.test(str) ? 'rtl' : 'ltr';
      if (tab === 'notes') {
        row.textContent = str;
        body.append(staff(l), row);
        return;
      }
      str.trim().split(/\s+/).forEach((token, w) => {
        const word = el('span', 'word');
        const top = el('span', 'marks'); // chords sit here
        top.dir = 'ltr';
        marks().filter((m) => m.l === l && m.w === w).forEach((m) => {
          const tag = el('span', 'mark', shiftChord(m.v, data.shift || 0));
          tag.title = 'Click to edit (empty removes it)';
          draggable(tag, { mark: m });
          tag.onclick = (e) => { e.stopPropagation(); askChord(word, m, l, w); };
          top.append(tag);
        });
        word.append(top, el('span', null, token || '\u00a0'));
        word.onclick = () => { drag = null; place(word, l, w); };
        word.ondragover = (e) => { if (drag) { e.preventDefault(); word.classList.add('over'); } };
        word.ondragleave = () => word.classList.remove('over');
        word.ondrop = (e) => { e.preventDefault(); word.classList.remove('over'); place(word, l, w); };
        row.append(word);
      });
      api.line?.(row, l);
      body.append(row);
    });
  }

  async function load() {
    const path = current && current.path;
    if (!path || path === song) return;
    song = null;
    data = {};
    show();
    const saved = await store.sheet(path);
    if (!current || current.path !== path) return;
    song = path;
    data = saved || {};
    show();
  }

  document.querySelectorAll('.sh-tab').forEach(bindTab);
  [['#shDown', -1], ['#shUp', 1]].forEach(([id, d]) => {
    $(id).onclick = () => { data.shift = ((data.shift || 0) + d) % 12; change(); };
  });
  document.addEventListener('dragend', () => { drag = null; });
  new MutationObserver(show).observe(pre, { childList: true, attributes: true, attributeFilter: ['class'] });
  audio.addEventListener('loadstart', load);
  show();
})();
