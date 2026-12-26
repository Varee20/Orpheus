// Multi-select + drag to reorder, shared by the desktop app and the phone app.
// Right click (PC) or press and hold (Android) starts selecting. Both arrive as "contextmenu".
function makeSelectable(box, o) {
  const picked = new Set();
  let view = o.key(), drag = null;
  const bar = document.createElement('div');
  bar.className = 'selbar';
  bar.hidden = true;
  document.body.append(bar);
  const rows = () => [...box.querySelectorAll(':scope > [data-path]')];
  const btn = (label, fn) => Object.assign(document.createElement('button'), { textContent: label, onclick: (e) => { e.stopPropagation(); fn(); } });

  function paint() {
    if (o.key() !== view) { view = o.key(); picked.clear(); }
    const on = picked.size > 0;
    const movable = on && o.canReorder();
    box.classList.toggle('selecting', on);
    for (const r of rows()) {
      r.classList.toggle('picked', picked.has(r.dataset.path));
      let grip = r.querySelector(':scope > .grip');
      if (movable && !grip) {
        grip = Object.assign(document.createElement('span'), { className: 'grip', textContent: '≡' });
        grip.onpointerdown = (e) => start(e, r);
        r.append(grip);
      } else if (!movable && grip) grip.remove();
    }
    bar.hidden = !on;
    if (on) menu();
  }

  function clear() { picked.clear(); paint(); }

  // the buttons for the selection; an action may hand back a sub-menu of [label, fn]
  function menu(sub) {
    const title = Object.assign(document.createElement('b'), { textContent: picked.size + ' selected' });
    const items = sub || [['Select all', () => { o.all().forEach((p) => picked.add(p)); paint(); }],
      ...o.actions().map(([label, fn]) => [label, () => {
        const next = fn([...picked]);
        if (next) menu(next); else clear();
      }])];
    bar.replaceChildren(title, ...items.map(([label, fn]) => btn(label, sub ? () => { fn([...picked]); clear(); } : fn)), btn('✕', clear));
  }

  function toggle(row) {
    const p = row.dataset.path;
    picked.has(p) ? picked.delete(p) : picked.add(p);
    paint();
  }

  box.addEventListener('contextmenu', (e) => {
    const row = e.target.closest('[data-path]');
    if (!row) return;
    e.preventDefault();
    if (drag) return;
    // PC: a menu at the mouse first; selecting starts from its "Select" entry
    if (o.context && !picked.size) o.context(row.dataset.path, e.clientX, e.clientY, () => toggle(row));
    else toggle(row);
  });
  // while selecting, a normal tap selects instead of playing
  box.addEventListener('click', (e) => {
    const row = e.target.closest('[data-path]');
    if (!row || !picked.size) return;
    e.preventDefault();
    e.stopPropagation();
    if (!e.target.closest('.grip')) toggle(row);
  }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && picked.size) clear(); });

  /* ---- drag: the row lifts and follows, the others slide out of its way ---- */
  function start(e, row) {
    e.preventDefault();
    const list = rows();
    const from = list.indexOf(row);
    drag = { row, list, from, to: from, y: e.clientY, pointer: e.clientY, scroll: box.scrollTop, h: row.offsetHeight };
    row.classList.add('lifted');
    box.classList.add('dragging');
    addEventListener('pointermove', move);
    addEventListener('pointerup', drop);
    addEventListener('pointercancel', drop);
    tick();
  }
  function move(e) { drag.pointer = e.clientY; place(); }
  function place() {
    const { row, list, from, h } = drag;
    const dy = drag.pointer - drag.y + box.scrollTop - drag.scroll;
    drag.to = Math.max(0, Math.min(list.length - 1, from + Math.round(dy / h)));
    row.style.transform = 'translateY(' + dy + 'px) scale(1.03)';
    list.forEach((r, i) => {
      if (r === row) return;
      const shift = i > from && i <= drag.to ? -h : i < from && i >= drag.to ? h : 0;
      r.style.transform = shift ? 'translateY(' + shift + 'px)' : '';
    });
  }
  // scroll when dragging near the top or bottom edge
  function tick() {
    if (!drag) return;
    const r = box.getBoundingClientRect();
    const speed = drag.pointer < r.top + 60 ? -8 : drag.pointer > r.bottom - 60 ? 8 : 0;
    if (speed) { box.scrollTop += speed; place(); }
    requestAnimationFrame(tick);
  }
  function drop() {
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', drop);
    removeEventListener('pointercancel', drop);
    const { row, list, from, to } = drag;
    drag = null;
    list.forEach((r) => (r.style.transform = ''));
    row.classList.remove('lifted');
    box.classList.remove('dragging');
    if (from === to) return;
    // if the dragged song is selected, every selected song moves with it
    const moving = picked.has(row.dataset.path) ? list.map((r) => r.dataset.path).filter((p) => picked.has(p)) : [row.dataset.path];
    const rest = list.map((r) => r.dataset.path).filter((p) => p !== row.dataset.path);
    const after = rest.slice(to).find((p) => !moving.includes(p));
    const before = rest.slice(0, to).reverse().find((p) => !moving.includes(p));
    o.reorder(moving, after, before);
  }

  new MutationObserver(paint).observe(box, { childList: true });
  return { clear, get active() { return picked.size > 0; } };
}

// new order of a playlist after a drop: put "moving" before "after" (or else behind "before")
function movePaths(paths, moving, after, before) {
  const rest = paths.filter((p) => !moving.includes(p));
  const at = after ? rest.indexOf(after) : rest.indexOf(before) + 1;
  rest.splice(at, 0, ...moving);
  return rest;
}
