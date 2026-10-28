import React, { useEffect, useLayoutEffect, useRef } from 'react';

/*
 * NoticeStack — glass notifications that stack.
 *
 *  · A new notice drops in from above on a spring and pushes the others down in a cascade (each one hears about
 *    it a moment after the one above). Those that don't fit stay peeking out underneath, like a deck.
 *  · Closing one (the ×, Delete / Backspace, or a sideways swipe with mouse or finger) first shrinks it a touch
 *    (the anticipation), then flings it off to the side, tilting, while the rest move up to fill the gap.
 *  · Clicking (or Enter on) a notice opens it. Focus moves to the next notice after a keyboard close.
 *  · Every moving thing is its own damped spring stepped with the real frame time, so it runs the same at 60 or
 *    120 Hz. With reduced motion everything is placed at once.
 *
 *   <NoticeStack items={[{ id, title, text, when, icon, tone }]} onDismiss={id => …} onOpen={id => …} />
 *   icon: ok · message · cloud · alert · calendar · download · card · pin   tone: 'ok' | 'warn' | 'error'
 * Items are reconciled by id: new ids drop in, ids that disappear leave quietly (no onDismiss).
 */

const ICONS = {
  ok: '<circle cx="12" cy="12" r="8.5"/><path d="m8.4 12.3 2.5 2.5 4.8-5.2"/>',
  message: '<path d="M4.5 7.2A2.7 2.7 0 0 1 7.2 4.5h9.6a2.7 2.7 0 0 1 2.7 2.7v6.6a2.7 2.7 0 0 1-2.7 2.7h-5.3L7 19.6v-3.1h0a2.5 2.5 0 0 1-2.5-2.5z"/><path d="M8.5 9.5h7M8.5 12.5h4.5"/>',
  cloud: '<path d="M7.2 18.5h9.9a3.9 3.9 0 0 0 .5-7.8 5.6 5.6 0 0 0-10.8-.9A4.4 4.4 0 0 0 7.2 18.5z"/><path d="m9.7 14 1.8 1.8 3.2-3.4"/>',
  alert: '<path d="M10.3 5.1a2 2 0 0 1 3.4 0l6.5 11.3a2 2 0 0 1-1.7 3H5.5a2 2 0 0 1-1.7-3z"/><path d="M12 9.6v3.8M12 16.3h.01"/>',
  calendar: '<rect x="4.5" y="5.5" width="15" height="14" rx="3"/><path d="M4.5 10h15M8.5 3.8v3.4M15.5 3.8v3.4M8.5 13.5h.01M12 13.5h.01M15.5 13.5h.01M8.5 16.5h.01M12 16.5h.01"/>',
  download: '<path d="M12 4.5v10m0 0 4-4m-4 4-4-4"/><path d="M5 15.5v1.5a2.5 2.5 0 0 0 2.5 2.5h9a2.5 2.5 0 0 0 2.5-2.5v-1.5"/>',
  card: '<rect x="3.5" y="5.5" width="17" height="13" rx="3"/><path d="M3.5 9.8h17M7.2 15h3.3"/>',
  pin: '<path d="M12 20.5s6-5.4 6-10.2a6 6 0 0 0-12 0c0 4.8 6 10.2 6 10.2z"/><circle cx="12" cy="10.3" r="2.2"/>',
};
const CROSS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7 7 17"/></svg>';
const STAGGER = 0.032;     // s between one notice and the next in the cascade

const spring = (x, k, c) => ({ x, v: 0, target: x, k, c });
const step = (r, dt) => { r.v += (r.k * (r.target - r.x) - r.c * r.v) * dt; r.x += r.v * dt; };
const settled = (r) => Math.abs(r.target - r.x) < 0.05 && Math.abs(r.v) < 0.05;
const reduced = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// a spring sampled into a CSS linear() easing, for what the browser animates (the icon popping in)
function springCurve(k, c) {
  const pts = [0];
  let x = 0, v = 0, t = 0;
  while (t < 3) {
    v += (k * (1 - x) - c * v) / 240; x += v / 240; t += 1 / 240;
    pts.push(x);
    if (t > 0.15 && Math.abs(1 - x) < 0.001 && Math.abs(v) < 0.01) break;
  }
  const out = [];
  for (let i = 0; i <= 50; i++) out.push(pts[Math.round((i / 50) * (pts.length - 1))].toFixed(4));
  out[50] = '1';
  return { easing: `linear(${out.join(', ')})`, duration: Math.round(t * 1000) };
}
const POP = springCurve(320, 15);

function createStack(box, opts) {
  const o = { visible: 4, gap: 10, peek: 10, ...opts };
  let cards = [], raf = 0, before = 0, count = -1;

  const height = () => (cards.length ? cards[0].el.offsetHeight : 76);
  const live = () => cards.filter(c => !c.leaving);

  // the box grows and shrinks with what is on show (eased by CSS), so the panel never jumps
  function fitBox() {
    const n = live().length, shown = Math.min(n, o.visible), h = height();
    box.style.height = `${n ? shown * (h + o.gap) - o.gap + (n > o.visible ? 2 * o.peek : 0) : 0}px`;
    if (n !== count) { count = n; o.onCount?.(n); }
  }

  /* Order rules: the first `visible` in a column, the rest behind the last, each a little lower and smaller so
     only its edge peeks out. Here only targets are set, with a growing delay from where something changed: the
     cascade. The springs make the journey. */
  function arrange(from, pause = 0) {
    const h = height();
    let y = 0, last = 0;
    live().forEach((c, i) => {
      let t;
      if (i < o.visible) { t = { y, s: 1, o: 1, c: 1 }; last = y; y += h + o.gap; }
      else {
        const k = i - o.visible + 1;
        t = { y: last + k * o.peek, s: 1 - k * 0.05, o: k <= 2 ? 1 - k * 0.2 : 0, c: 0 };
      }
      c.z = 100 - i;
      c.pending = t;
      c.wait = i < from ? 0 : pause + (i - from) * STAGGER;
      c.el.tabIndex = i < o.visible ? 0 : -1;
      c.el.setAttribute('aria-hidden', i < o.visible ? 'false' : 'true');
    });
    fitBox();
    start();
  }

  function add(d, { quiet = false } = {}) {
    const el = document.createElement('article');
    el.className = 'ns-card';
    el.tabIndex = 0;
    el.setAttribute('role', 'button');
    el.innerHTML = `<div class="ns-content"><span class="ns-icon"${d.tone ? ` data-tone="${d.tone}"` : ''}><svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[d.icon] || ICONS.message}</svg></span>`
      + '<div class="ns-body"><strong></strong><span></span></div>'
      + `<div class="ns-side"><time></time><button class="ns-close" type="button">${CROSS}</button></div></div>`
      + '<i class="ns-shine" aria-hidden="true"></i>';
    el.querySelector('strong').textContent = d.title || '';
    el.querySelector('.ns-body span').textContent = d.text || '';
    el.querySelector('time').textContent = d.when || '';
    el.querySelector('.ns-close').setAttribute('aria-label', `Dismiss: ${d.title || 'notification'}`);
    el.setAttribute('aria-label', `${d.title || ''}. ${d.text || ''}. ${d.when || ''}`);

    const c = {
      id: d.id, el, content: el.firstChild, leaving: false, opaque: 1, clear: 1, z: 100, pending: null, wait: 0,
      y: spring(0, 250, 21), x: spring(0, 230, 25), s: spring(1, 280, 22), o: 1, c: 1, r: 0, side: 1, fly: 0,
    };
    el.querySelector('.ns-close').addEventListener('click', (e) => { e.stopPropagation(); remove(c.id, { side: 1, byUser: true }); });
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); remove(c.id, { side: 1, keyboard: true, byUser: true }); }
      else if (e.key === 'Enter' && e.target === el) { e.preventDefault(); o.onOpen?.(c.id); }
    });
    el.addEventListener('click', (e) => { if (!c.dragMoved && !e.target.closest('button')) o.onOpen?.(c.id); });
    draggable(c);
    cards.unshift(c);
    box.prepend(el);
    arrange(1, quiet ? 0 : 0.02);
    if (quiet || reduced()) {
      // already in place (on first show, or without motion)
      cards.forEach(b => { if (b.pending) { b.y.x = b.y.target = b.pending.y; b.s.x = b.s.target = b.pending.s; b.o = b.opaque = b.pending.o; b.c = b.clear = b.pending.c; b.pending = null; } paint(b); });
      if (reduced() && !quiet) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200 });
    } else {
      // the new one falls from a little higher, transparent and slightly small; its icon pops and light crosses the glass
      c.y.x = -44; c.s.x = 0.9; c.o = 0; c.wait = 0.05;
      el.querySelector('.ns-icon').animate([{ transform: 'scale(.4) rotate(-12deg)' }, { transform: 'none' }], { duration: POP.duration, easing: POP.easing, delay: 150, fill: 'backwards' });
      el.querySelector('.ns-shine').animate([{ opacity: 1, transform: 'translateX(-100%)' }, { opacity: 1, transform: 'translateX(100%)' }], { duration: 1000, delay: 180, easing: 'cubic-bezier(.4, 0, .2, 1)' });
      paint(c);
    }
  }

  /* Closing: first it shrinks and backs off a hair (the anticipation), then it shoots off sideways, tilting, and fades. */
  function remove(id, { side = 1, keyboard = false, byUser = false } = {}) {
    const c = cards.find(b => b.id === id);
    if (!c || c.leaving) return;
    const i = live().indexOf(c);
    c.leaving = true; c.side = side; c.pending = null; c.z = 200;
    c.el.style.pointerEvents = 'none';
    c.el.setAttribute('aria-hidden', 'true');
    if (keyboard || c.el.contains(document.activeElement)) {
      const rest = live();
      const next = rest[i] || rest[i - 1];
      if (next) next.el.focus({ preventScroll: true });
    }
    if (reduced()) c.fly = 1;
    else {
      c.fly = c.dragged ? 0 : -0.09;            // anticipation time (negative: not yet away)
      if (!c.dragged) { c.s.target = 0.955; c.x.target = -c.side * 10; }
    }
    arrange(i, reduced() ? 0 : 0.08);
    if (byUser) o.onDismiss?.(id);
  }

  function paint(c) {
    c.el.style.transform = `translate3d(${c.x.x.toFixed(2)}px,${c.y.x.toFixed(2)}px,0) rotate(${c.r.toFixed(3)}deg) scale(${c.s.x.toFixed(4)})`;
    c.el.style.opacity = Math.max(0, c.o).toFixed(3);
    c.content.style.opacity = c.c.toFixed(3);
    c.el.style.zIndex = c.z;
  }

  function frame(t) {
    const dt = Math.min(1 / 30, Math.max(0.001, (t - before) / 1000));
    before = t;
    const still = reduced();
    let alive = false;
    cards.forEach(c => {
      if (c.pending) {
        c.wait -= dt;
        if (c.wait <= 0 || still) { c.y.target = c.pending.y; c.s.target = c.pending.s; c.opaque = c.pending.o; c.clear = c.pending.c; c.pending = null; }
        alive = true;
      }
      if (still) {
        c.y.x = c.y.target; c.s.x = c.s.target; c.x.x = c.x.target;
        c.o = c.leaving ? 0 : c.opaque; c.c = c.clear;
      } else if (c.leaving) {
        c.fly += dt;
        if (c.fly < 0) { step(c.x, dt); step(c.s, dt); }
        else {
          // launched: it accelerates to its side, tilts and fades with the distance
          if (!c.launched) { c.launched = true; c.x.v = c.dragged ? c.x.v : c.side * 700; }
          c.x.v += c.side * 5200 * dt; c.x.x += c.x.v * dt;
          step(c.s, dt);
          c.r = c.x.x * 0.016;
          c.o = 1 - Math.abs(c.x.x) / 480;
        }
        step(c.y, dt);
      } else {
        step(c.y, dt); step(c.s, dt);
        if (!c.dragging) { step(c.x, dt); c.r += (c.x.x * 0.016 - c.r) * Math.min(1, dt * 20); }
        // opacity never bounces: it closes in exponentially
        c.o += (c.opaque - c.o) * (1 - Math.exp(-dt / 0.12));
        c.c += (c.clear - c.c) * (1 - Math.exp(-dt / 0.1));
      }
      if (c.leaving || !settled(c.y) || !settled(c.s) || !settled(c.x) || Math.abs(c.opaque - c.o) > 0.004
        || Math.abs(c.clear - c.c) > 0.004 || Math.abs(c.r) > 0.01 || c.dragging) alive = true;
      paint(c);
    });
    // the ones that finished leaving come out of the DOM
    cards = cards.filter(c => {
      if (c.leaving && c.o <= 0) { c.el.remove(); return false; }
      return true;
    });
    raf = alive ? requestAnimationFrame(frame) : 0;
  }
  function start() {
    if (raf) return;
    before = performance.now();
    raf = requestAnimationFrame(frame);
  }

  /* Sideways drag with finger or mouse: past a threshold, or with a quick flick, it goes off that side;
     otherwise it springs back. */
  function draggable(c) {
    let x0 = 0, lastX = 0, lastT = 0, vel = 0;
    c.el.addEventListener('pointerdown', (e) => {
      if (e.button || e.target.closest('button') || c.leaving) return;
      c.dragging = true; c.dragMoved = false; x0 = e.clientX - c.x.x; lastX = e.clientX; lastT = e.timeStamp; vel = 0;
      c.el.setPointerCapture(e.pointerId);
      start();
    });
    c.el.addEventListener('pointermove', (e) => {
      if (!c.dragging) return;
      const dx = e.clientX - x0;
      if (Math.abs(dx) > 3) c.dragMoved = true;
      // leftwards costs more: the natural gesture is to the right
      c.x.x = dx < 0 ? -40 * Math.log(1 - dx / 40) * 0.9 : dx; c.x.v = 0;
      c.r = c.x.x * 0.016;
      const dtm = e.timeStamp - lastT;
      if (dtm > 0) vel = (e.clientX - lastX) / dtm;
      lastX = e.clientX; lastT = e.timeStamp;
    });
    const release = () => {
      if (!c.dragging) return;
      c.dragging = false;
      if (c.dragMoved && (Math.abs(c.x.x) > 110 || Math.abs(vel) > 0.6)) {
        c.dragged = true; c.x.v = vel * 1000;
        remove(c.id, { side: Math.sign(c.x.x || vel) || 1, byUser: true });
      } else { c.x.target = 0; start(); }
      // the click that follows a drag must not open the notice
      setTimeout(() => { c.dragMoved = false; }, 0);
    };
    c.el.addEventListener('pointerup', release);
    c.el.addEventListener('pointercancel', release);
  }

  return {
    add, remove,
    ids: () => live().map(c => c.id),
    destroy: () => { cancelAnimationFrame(raf); cards.forEach(c => c.el.remove()); cards = []; },
  };
}

export default function NoticeStack({ items, visible = 4, onDismiss, onOpen, onCount, className = '' }) {
  const boxRef = useRef(null);
  const engine = useRef(null);
  const handlers = useRef({});
  handlers.current = { onDismiss, onOpen, onCount };

  useLayoutEffect(() => {
    engine.current = createStack(boxRef.current, {
      visible,
      onDismiss: (id) => handlers.current.onDismiss?.(id),
      onOpen: (id) => handlers.current.onOpen?.(id),
      onCount: (n) => handlers.current.onCount?.(n),
    });
    return () => { engine.current.destroy(); engine.current = null; };
  }, [visible]);

  // reconcile by id: the first batch is placed quietly (newest on top), later arrivals drop in
  const first = useRef(true);
  useEffect(() => {
    const e = engine.current;
    if (!e) return;
    const wanted = new Set(items.map(i => i.id));
    e.ids().forEach(id => { if (!wanted.has(id)) e.remove(id); });
    const have = new Set(e.ids());
    const fresh = items.filter(i => !have.has(i.id));
    // items arrive newest first; add oldest first so the newest ends up on top
    fresh.slice().reverse().forEach(i => e.add(i, { quiet: first.current }));
    first.current = false;
  }, [items, visible]);
  useLayoutEffect(() => { first.current = true; }, [visible]);

  return <div ref={boxRef} className={`ns-stack ${className}`} />;
}
