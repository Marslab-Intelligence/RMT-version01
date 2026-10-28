import { useLayoutEffect, useRef } from 'react';

/*
 * Spring-driven motion for the renewals data table, ported from the Pilar column prototype.
 *
 * Column widths live in React state as *targets*; this engine owns the *displayed* width of each column
 * and eases it toward the target with a spring, writing `--rmt-w-<key>` and `--rmt-total` straight onto
 * the <table> each frame (so a 1000-row table never re-renders mid-animation). It also drives:
 *   · the resize guide — a brand line across the table with its live "184 px" readout, "min"/"max" at
 *     the limits and a dashed marker where the edge started; Esc cancels;
 *   · auto-fit — double-click a column edge to spring it to its widest cell;
 *   · show/hide — a column unfolds from 0 px or folds to 0 px before it leaves the DOM;
 *   · row waves — rows enter (and change density) one after another, staggered by --i.
 * Everything snaps instantly under prefers-reduced-motion.
 */

export const COL_MIN_WIDTH = 35;
export const COL_MAX_WIDTH = 640;

// [stiffness, damping]: follow tracks the pointer almost rigidly; settle lands with a small bounce;
// collapse closes without overshoot (a negative width doesn't exist); expand bounces open.
const MODES = { follow: [3200, 112], settle: [320, 21], collapse: [440, 42], expand: [330, 22] };
const WAVE_ROWS = 30;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const reduced = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/* A spring sampled into a CSS `linear()` easing, usable in transitions and Web Animations. */
export function springEasing(k, c) {
  const pts = [0];
  let x = 0, v = 0, t = 0;
  while (t < 3) {
    v += (k * (1 - x) - c * v) / 240; x += v / 240; t += 1 / 240;
    pts.push(x);
    if (t > 0.15 && Math.abs(1 - x) < 0.001 && Math.abs(v) < 0.01) break;
  }
  const out = [];
  for (let i = 0; i <= 40; i++) out.push(pts[Math.round((i / 40) * (pts.length - 1))].toFixed(4));
  out[40] = '1';
  return `linear(${out.join(', ')})`;
}

function createTableMotion(refs) {
  const springs = new Map();
  const entering = new Set();
  const opts = { fixedWidth: 0, minTotal: 0 };
  let frame = 0, prevT = 0, guide = null, clipping = false;
  let waveRows = [], waveTimer = 0, waveClass = '', tintTimer = 0;

  const table = () => refs.table.current;

  function aim(s, w, mode) {
    s.tgt = w;
    [s.k, s.c] = MODES[mode];
    wake();
  }

  function paint() {
    const t = table();
    if (!t) return;
    let total = opts.fixedWidth;
    springs.forEach((s, key) => {
      if (Math.abs(s.x - s.shown) > 0.01) { t.style.setProperty(`--rmt-w-${key}`, `${s.x.toFixed(2)}px`); s.shown = s.x; }
      total += s.x;
    });
    t.style.setProperty('--rmt-total', `${Math.max(opts.minTotal, total).toFixed(2)}px`);
    if (guide) placeGuide();
  }

  function wake() { if (!frame) { prevT = 0; frame = requestAnimationFrame(step); } }

  function step(now) {
    frame = 0;
    const dt = prevT ? clamp((now - prevT) / 1000, 0.001, 0.034) : 1 / 60;
    prevT = now;
    let moving = false, folding = false;
    const finished = [];
    springs.forEach(s => {
      if (reduced()) { s.x = s.tgt; s.v = 0; }
      else if (Math.abs(s.tgt - s.x) > 0.2 || Math.abs(s.v) > 2) {
        const n = Math.ceil(dt * 240), hh = dt / n;
        for (let i = 0; i < n; i++) { s.v += (s.k * (s.tgt - s.x) - s.c * s.v) * hh; s.x += s.v * hh; }
        if (s.x < 0) { s.x = 0; if (s.v < 0) s.v = 0; }
        moving = true;
      } else { s.x = s.tgt; s.v = 0; }
      if (s.folding) {
        if (s.x === s.tgt) { s.folding = false; if (s.done) { finished.push(s.done); s.done = null; } }
        else folding = true;
      }
    });
    paint();
    setClip(folding);
    finished.forEach(done => done());
    if (moving || guide) frame = requestAnimationFrame(step); else prevT = 0;
  }

  // while a column folds or unfolds, its content is clipped so it doesn't spill over its neighbours
  function setClip(on) {
    if (on === clipping) return;
    clipping = on;
    table()?.classList.toggle('rmt-clip', on);
  }

  /* ── width targets coming from React state ─────────────────────── */
  function sync(widths) {
    const t = table();
    springs.forEach((s, key) => {
      if (!(key in widths)) { springs.delete(key); t?.style.removeProperty(`--rmt-w-${key}`); }
    });
    Object.entries(widths).forEach(([key, w]) => {
      const s = springs.get(key);
      if (!s) {
        const unfold = entering.delete(key) && !reduced();
        const ns = { x: unfold ? 0 : w, v: 0, tgt: w, k: MODES.settle[0], c: MODES.settle[1], shown: -1, folding: false, done: null, dragging: false };
        springs.set(key, ns);
        if (unfold) { ns.folding = true; aim(ns, w, 'expand'); }
        return;
      }
      if (s.done || s.dragging) return;   // folding away, or under the user's pointer: keep its own target
      if (Math.abs(s.tgt - w) > 0.01) aim(s, w, 'settle');
    });
    paint();
  }

  /* ── show / hide ───────────────────────────────────────────────── */
  const isCollapsing = key => !!springs.get(key)?.done;
  function expand(key) { entering.add(key); }
  function collapse(key, done) {
    const s = springs.get(key);
    if (!s || reduced()) { done(); return; }
    s.restore = s.tgt; s.done = done; s.folding = true;
    aim(s, 0, 'collapse');
  }
  function reopen(key) {
    const s = springs.get(key);
    if (!s) return;
    s.done = null; s.folding = true;
    aim(s, s.restore, 'expand');
  }

  /* ── the resize guide ──────────────────────────────────────────── */
  function edgeX(th) {
    const wrap = refs.wrap.current;
    return th.getBoundingClientRect().right - wrap.getBoundingClientRect().left - 1;
  }
  function placeGuide() {
    const g = refs.guide.current, label = refs.label.current, s = springs.get(guide.key);
    if (!g || !s || !guide.th.isConnected) return;
    g.style.transform = `translateX(${edgeX(guide.th).toFixed(1)}px)`;
    const limit = guide.raw <= COL_MIN_WIDTH ? 'min' : guide.raw >= COL_MAX_WIDTH ? 'max' : '';
    const text = `${Math.round(s.x)} px${limit ? ` · ${limit}` : ''}`;
    if (label && label.textContent !== text) label.textContent = text;
    if (limit) g.dataset.limit = ''; else delete g.dataset.limit;
  }
  function showGuide(key, th, raw) {
    guide = { key, th, raw };
    const ghost = refs.ghost.current;
    if (ghost) { ghost.style.transform = `translateX(${edgeX(th).toFixed(1)}px)`; ghost.dataset.on = ''; }
    if (refs.guide.current) refs.guide.current.dataset.on = '';
    placeGuide();
    wake();
  }
  function hideGuide() {
    guide = null;
    if (refs.guide.current) { delete refs.guide.current.dataset.on; delete refs.guide.current.dataset.limit; }
    if (refs.ghost.current) delete refs.ghost.current.dataset.on;
  }

  // tints every cell of the column the header belongs to
  function tint(th, on) {
    const t = table();
    if (!t || !th) return;
    const idx = th.cellIndex;
    for (const row of t.rows) { const cell = row.cells[idx]; if (cell && cell.colSpan === 1) cell.classList.toggle('rmt-col-active', on); }
    th.classList.toggle('rmt-col-grabbed', on && !!guide);
  }

  function startResize(key, th, w) {
    const s = springs.get(key);
    if (!s) return;
    s.dragging = true;
    clearTimeout(tintTimer);
    showGuide(key, th, w);
    tint(th, true);
  }
  function resizeTo(key, raw) {
    const s = springs.get(key);
    const w = clamp(raw, COL_MIN_WIDTH, COL_MAX_WIDTH);
    if (!s) return w;
    if (guide) guide.raw = raw;
    aim(s, w, 'follow');
    return w;
  }
  function endResize(key, restore) {
    const s = springs.get(key);
    const th = guide?.th;
    if (s) { s.dragging = false; if (restore != null) aim(s, restore, 'settle'); }
    hideGuide();
    tint(th, false);
  }

  /* ── double-click: fit to the widest cell ──────────────────────── */
  function measure(th) {
    const t = table();
    let m = 0;
    const head = th.firstElementChild;
    if (head) m = Array.from(head.children).reduce((sum, c) => sum + c.scrollWidth, 0) + 4 * (head.children.length - 1) + 16 + 10;
    const body = t?.tBodies[0];
    if (body) {
      const idx = th.cellIndex, rows = body.rows, n = Math.min(rows.length, 200);
      let pad = null;
      for (let i = 0; i < n; i++) {
        const cell = rows[i].cells[idx];
        if (!cell || rows[i].cells.length <= 1) continue;
        if (pad == null) { const cs = getComputedStyle(cell); pad = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight); }
        let w = cell.scrollWidth;
        cell.querySelectorAll('*').forEach(el => { if (el.scrollWidth + pad > w) w = el.scrollWidth + pad; });
        if (w > m) m = w;
      }
    }
    return clamp(Math.ceil(m + 2), COL_MIN_WIDTH, COL_MAX_WIDTH);
  }
  function fitToContent(key, th) {
    const s = springs.get(key);
    const w = measure(th);
    if (!s) return w;
    aim(s, w, 'settle');
    tint(th, true);
    clearTimeout(tintTimer);
    tintTimer = setTimeout(() => { if (!guide) tint(th, false); }, 720);
    return w;
  }

  /* ── row waves: entrance after loading, and density changes ───── */
  function wave(kind) {
    const t = table(), scroller = refs.scroll.current;
    const body = t?.tBodies[0];
    if (!body || reduced()) return;
    clearWave();
    const rows = body.rows, top = scroller ? scroller.scrollTop : 0;
    let first = 0;
    while (first < rows.length && rows[first].offsetTop + rows[first].offsetHeight < top) first++;
    for (let i = 0; i < WAVE_ROWS && first + i < rows.length; i++) {
      const row = rows[first + i];
      row.style.setProperty('--i', i);
      row.dataset.wave = '';
      waveRows.push(row);
    }
    waveClass = kind === 'enter' ? 'rmt-rows-in' : 'rmt-density-wave';
    void t.offsetWidth;   // restart the animation if the same wave is already running
    t.classList.add(waveClass);
    waveTimer = setTimeout(clearWave, 700 + WAVE_ROWS * 40);
  }
  function clearWave() {
    clearTimeout(waveTimer);
    if (waveClass) table()?.classList.remove(waveClass);
    waveRows.forEach(row => { delete row.dataset.wave; row.style.removeProperty('--i'); });
    waveRows = []; waveClass = '';
  }

  function destroy() {
    cancelAnimationFrame(frame); frame = 0;
    clearTimeout(tintTimer);
    clearWave();
  }

  return { opts, sync, expand, collapse, reopen, isCollapsing, startResize, resizeTo, endResize, fitToContent, wave, destroy };
}

/**
 * @param {object} p
 * @param {React.RefObject} p.wrapRef   positioned box around the scroller; the guide is drawn inside it
 * @param {React.RefObject} p.scrollRef the element that scrolls the table
 * @param {React.RefObject} p.tableRef  the <table>
 * @param {Record<string, number>} p.widths target width of each visible column (memoise it)
 * @param {number} p.fixedWidth width of columns not managed here (the checkbox column)
 * @param {number} p.minTotal   the table never gets narrower than this
 */
export default function useTableMotion({ wrapRef, scrollRef, tableRef, widths, fixedWidth = 0, minTotal = 0 }) {
  const guideRef = useRef(null), ghostRef = useRef(null), labelRef = useRef(null);
  const motionRef = useRef(null);
  if (!motionRef.current) {
    motionRef.current = createTableMotion({ wrap: wrapRef, scroll: scrollRef, table: tableRef, guide: guideRef, ghost: ghostRef, label: labelRef });
    Object.assign(motionRef.current, { guideRef, ghostRef, labelRef });
  }
  const motion = motionRef.current;

  useLayoutEffect(() => {
    motion.opts.fixedWidth = fixedWidth;
    motion.opts.minTotal = minTotal;
    motion.sync(widths);
  }, [motion, widths, fixedWidth, minTotal]);

  useLayoutEffect(() => {
    const wrap = wrapRef.current;
    if (wrap) {
      wrap.style.setProperty('--rmt-spring', springEasing(420, 20));
      wrap.style.setProperty('--rmt-wave', springEasing(200, 17));
    }
    return () => motion.destroy();
  }, [motion, wrapRef]);

  return motion;
}
