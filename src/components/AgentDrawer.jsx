import React, { useState, useRef, useEffect, useLayoutEffect, useCallback, useId } from 'react';
import { useNavigate } from 'react-router-dom';
import { X, ArrowRight, ArrowUp, ArrowDown, Database, ThumbsUp, ThumbsDown, SquarePen, Link2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import ActionCard from './common/ActionCard';
import DotGlobe from './assistant/DotGlobe';

/*
 * Ask RMT — the assistant chat window.
 *
 *  · Messages group by sender: the name on the first, the avatar, time and the bubble's tail only on the last,
 *    and the corners that touch inside a group tighten.
 *  · Quick replies are chips: tapping one flies it into the field, and from there the text rises into your
 *    bubble (the bubble's colour fades in on the way and it lands with a little squash). Typed messages rise
 *    the same way. ✓ sent and ✓✓ read draw themselves.
 *  · While Ask RMT works, three dots wave and the header subtitle turns over like a drum ("Thinking…").
 *  · Answers arrive growing from their corner, with tables and evidence in a card below.
 *  · Hover (or Enter on) an answer to rate it: Helpful / Not helpful sends feedback and a pill lands on the bubble.
 *  · The thread never jumps: every row is measured before a change and springs to its new place (FLIP).
 *  · Keyboard: Enter sends, Shift+Enter breaks the line; ↑ ↓ move through messages, Enter rates, Esc closes.
 *  · Colours follow the app theme (light / dark). With reduced motion nothing flies; everything just appears.
 */

const DEFAULT_DRAWER_WIDTH = 500;
const DRAWER_VIEWPORT_GAP = 24;
const DRAWER_RESIZE_STEP = 24;

const reduced = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const wait = (ms) => new Promise(r => setTimeout(r, ms));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
const now = () => new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
let seq = 0;
const nextId = (p) => `${p}-${Date.now()}-${++seq}`;

/* A spring as a curve: linear() for CSS / Web Animations, and a lookup for what moves from JS (the flights). */
function springCurve(k, c) {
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
  const n = pts.length - 1;
  const f = (p) => { if (p >= 1) return 1; const i = Math.max(0, p) * n, a = Math.floor(i); return pts[a] + (pts[a + 1] - pts[a]) * (i - a); };
  return { easing: `linear(${out.join(', ')})`, duration: Math.round(t * 1000), f };
}
const SETTLE = springCurve(230, 23);   // rows moving over
const GROW = springCurve(320, 19);     // a bubble arriving: grows and overshoots a touch
const GLIDE = springCurve(260, 24);    // the path of what flies
const BOUNCE = springCurve(440, 15);   // the landing squash, the feedback pill

/* Fly an element along a spring with an arc. `to` may be a function: the target is re-read every frame. */
function fly(el, from, to, { dur, arc = 0, scale, step }) {
  return new Promise(done => {
    let t = 0, prev = 0;
    const put = (p) => {
      const b = typeof to === 'function' ? to() : to, e = GLIDE.f(p);
      const x = from[0] + (b[0] - from[0]) * e, y = from[1] + (b[1] - from[1]) * e + arc * Math.sin(Math.PI * p);
      el.style.transform = `translate3d(${x.toFixed(2)}px,${y.toFixed(2)}px,0) scale(${(scale ? scale(p) : 1).toFixed(4)})`;
      step?.(p);
    };
    put(0);
    const frame = (ms) => {
      t += prev ? Math.min(50, ms - prev) : 0;
      prev = ms;
      const p = Math.min(1, t / dur);
      put(p);
      if (p < 1) requestAnimationFrame(frame); else done();
    };
    requestAnimationFrame(frame);
  });
}
// a stand-in that flies above everything: a chip shape or a bubble shape with the same text, letter for letter
function ghost(layer, shape, text, w, h, tx, ty, width) {
  const el = document.createElement('div');
  el.className = 'ask-ghost'; el.dataset.shape = shape;
  el.style.width = `${w}px`; el.style.height = `${h}px`;
  el.innerHTML = `<i class="ask-ghost-bg"></i><span class="ask-ghost-text"></span>${shape === 'bubble' ? '<span class="ask-ghost-text is-ink"></span>' : ''}`;
  el.querySelectorAll('.ask-ghost-text').forEach(s => {
    s.textContent = text;
    s.style.transform = `translate(${tx}px,${ty}px)`;
    if (width) s.style.width = `${width}px`;
  });
  layer.appendChild(el);
  return { el, bg: el.children[0], light: el.children[1], ink: el.children[2] };
}

const SupportIcon = (props) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" {...props}><path d="M4.5 13.5V12a7.5 7.5 0 0 1 15 0v1.5" /><rect x="3.5" y="12.5" width="4" height="6" rx="2" /><rect x="16.5" y="12.5" width="4" height="6" rx="2" /><path d="M18.5 18.5c0 1.4-1.6 2.5-4 2.5h-1.5" /></svg>
);
const Ticks = () => (
  <svg className="ask-ticks" viewBox="0 0 16 12" aria-hidden="true"><path d="M1.4 6.5 4.5 9.6 10.8 2.8" pathLength="1" /><path d="M7.2 8.4 8.4 9.6 14.7 2.8" pathLength="1" /></svg>
);

/* The header subtitle turns over like a drum when it changes */
function Drum({ text }) {
  const [items, setItems] = useState([{ t: text, k: 0 }]);
  useEffect(() => {
    setItems(list => {
      const last = list[list.length - 1];
      if (last.t === text) return list;
      return [{ ...last, out: true }, { t: text, k: last.k + 1, in: true }];
    });
    const id = setTimeout(() => setItems(list => list.filter(i => !i.out)), 320);
    return () => clearTimeout(id);
  }, [text]);
  return <span className="ask-drum">{items.map(i => <span key={i.k} className={i.out ? 'is-out' : i.in ? 'is-in' : ''}>{i.t}</span>)}</span>;
}

function FormattedText({ text }) {
  if (!text) return null;
  const regex = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\n)/g;
  const parts = [];
  let lastIndex = 0;
  let match;
  let key = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(<span key={key++}>{text.substring(lastIndex, match.index)}</span>);
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(<strong key={key++} className="font-bold">{token.slice(2, -2)}</strong>);
    } else if (token.startsWith('*') && token.endsWith('*')) {
      parts.push(<em key={key++} className="italic">{token.slice(1, -1)}</em>);
    } else if (token.startsWith('`') && token.endsWith('`')) {
      parts.push(<code key={key++} className="px-1 py-0.5 rounded bg-black/10 dark:bg-white/10 font-mono text-xs">{token.slice(1, -1)}</code>);
    } else if (token === '\n') {
      parts.push(<br key={key++} />);
    }
    lastIndex = regex.lastIndex;
  }
  if (lastIndex < text.length) {
    parts.push(<span key={key++}>{text.substring(lastIndex)}</span>);
  }
  return <>{parts}</>;
}

/* One message row. Fresh answers grow from their corner (CSS); a fresh message of yours flies up from the field. */
function Row({ m, first, last, layer, onLanded, onEvidence, rate }) {
  const ref = useRef(null);
  const mine = m.role === 'user';
  useLayoutEffect(() => {
    if (!mine || !m.flyFrom || !layer || reduced()) { if (mine && m.status === 'sending') onLanded(m.id); return; }
    const bubble = ref.current.querySelector('.ask-bubble'), meta = ref.current.querySelector('.ask-meta');
    const r = bubble.getBoundingClientRect(), cs = getComputedStyle(bubble);
    const pl = parseFloat(cs.paddingLeft), pt = parseFloat(cs.paddingTop);
    const g = ghost(layer, 'bubble', m.text, r.width, r.height, pl, pt, r.width - pl - parseFloat(cs.paddingRight));
    g.bg.style.opacity = '0'; g.ink.style.opacity = '0';
    bubble.style.visibility = 'hidden';
    meta.style.opacity = '0';
    // the target is followed every frame: the row rises with the thread while the text flies to it
    fly(g.el, [m.flyFrom.x - pl, m.flyFrom.y - pt], () => { const b = bubble.getBoundingClientRect(); return [b.left, b.top]; }, {
      dur: 540, arc: -38,
      scale: (p) => 1 + 0.05 * Math.sin(Math.PI * p),
      // the colour appears early, and the ink changes over a short stretch once there is colour behind it
      step: (p) => {
        const f = smooth(clamp(p / 0.3, 0, 1)), t = smooth(clamp((p - 0.12) / 0.16, 0, 1));
        g.bg.style.opacity = f.toFixed(3); g.ink.style.opacity = t.toFixed(3); g.light.style.opacity = (1 - t).toFixed(3);
      },
    }).then(() => {
      bubble.style.visibility = '';
      g.el.remove();
      bubble.style.transformOrigin = '100% 100%';
      bubble.animate([{ transform: 'scale(1.05, .92)' }, { transform: 'none' }], { duration: BOUNCE.duration, easing: BOUNCE.easing });
      meta.style.opacity = '';
      meta.animate([{ opacity: 0, transform: 'translateY(-3px)' }, { opacity: 1, transform: 'none' }], { duration: 300, easing: 'ease-out' });
      onLanded(m.id);
    });
    // runs once, when the row appears
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const hasCard = !mine && (m.table?.rows?.length || m.evidence?.length || m.actionCard);
  return (
    <div ref={ref} className={`ask-row ${first ? 'is-first' : ''} ${last ? 'is-last' : ''} ${m.fresh && !mine ? 'is-fresh' : ''} ${m.reaction ? 'is-rated' : ''}`} data-from={mine ? 'you' : 'bot'} data-flip={m.id}>
      {!mine && <p className="ask-name" aria-hidden="true">Remi</p>}
      {!mine && <span className="ask-av" aria-hidden="true"><SupportIcon /></span>}
      <div className="ask-msg" tabIndex={-1} data-msg={m.id} data-rate={rate ? '' : undefined} aria-label={`${mine ? 'You' : 'Remi'}: ${m.text}`}>
        <div className="ask-block ask-bubble" style={{ '--b': 0 }}><span className="ask-text"><FormattedText text={m.text} /></span>
          {m.reaction && <span className="ask-pill" aria-hidden="true">{m.reaction === 'up' ? <ThumbsUp /> : <ThumbsDown />}</span>}
        </div>
        {hasCard && (
          <div className="ask-block ask-card" style={{ '--b': 1 }}>
            {m.actionCard && (
              <div className="ask-card-part">
                <ActionCard card={m.actionCard} />
              </div>
            )}
            {m.table?.rows?.length > 0 && (
              <div className="ask-card-part ask-table-wrap">
                <table className="ask-table">
                  <thead><tr>{m.table.columns.map(c => <th key={c}>{c}</th>)}</tr></thead>
                  <tbody>{m.table.rows.map((row, ri) => <tr key={ri}>{row.map((cell, ci) => <td key={ci}>{String(cell)}</td>)}</tr>)}</tbody>
                </table>
              </div>
            )}
            {m.evidence?.length > 0 && (
              <div className="ask-card-part ask-evidence">
                <span><Link2 /> Evidence</span>
                {m.evidence.slice(0, 4).map(ev => <button key={ev.id} type="button" className="ask-ev" onClick={() => onEvidence(ev.id)}>{ev.label}<ArrowRight /></button>)}
                {m.evidence.length > 4 && <em>+{m.evidence.length - 4} more</em>}
              </div>
            )}
          </div>
        )}
      </div>
      <p className={`ask-meta ${mine ? `is-${m.status}` : ''}`}><time>{m.time}</time>{mine && <Ticks />}</p>
    </div>
  );
}

export default function AgentDrawer() {
  const { user, token, getValidToken } = useAuth();
  const navigate = useNavigate();
  const firstName = (user?.name || user?.fullName || '').split(' ')[0] || 'there';
  const welcome = useCallback(() => ([
    { id: 'welcome-1', role: 'assistant', time: now(), text: `Hi ${firstName}! How can I help?` },
  ]), [firstName]);

  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [drawerWidth, setDrawerWidth] = useState(DEFAULT_DRAWER_WIDTH);
  const [viewportWidth, setViewportWidth] = useState(() => window.innerWidth);
  const [messages, setMessages] = useState(welcome);
  const [chips, setChips] = useState([]);
  const [input, setInput] = useState('');
  const [thinking, setThinking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [context, setContext] = useState({});
  const [learningStats, setLearningStats] = useState(null);
  const [newBelow, setNewBelow] = useState(false);
  const [bar, setBar] = useState(null);           // the rating bar: { id, x, y, above }
  const [announce, setAnnounce] = useState('');

  const winRef = useRef(null), threadRef = useRef(null), fieldRef = useRef(null), fieldBoxRef = useRef(null), sendRef = useRef(null), chipsRef = useRef(null);
  const resizeDrag = useRef(null);
  const chatBodyId = useId();
  const maxDrawerWidth = Math.max(DEFAULT_DRAWER_WIDTH, viewportWidth - DRAWER_VIEWPORT_GAP);
  const visibleDrawerWidth = Math.min(drawerWidth, maxDrawerWidth);
  const layerRef = useRef(null);
  const flipBefore = useRef(null), stickToEnd = useRef(false);
  const gen = useRef(0), flying = useRef(false);
  const barTimers = useRef({ open: 0, close: 0 });
  const say = (t) => { setAnnounce(''); setTimeout(() => setAnnounce(t), 30); };

  // what flies goes in a fixed layer above everything (outside the thread's clipping)
  useEffect(() => {
    const layer = document.createElement('div');
    layer.className = 'ask-flights';
    layer.setAttribute('aria-hidden', 'true');
    document.body.appendChild(layer);
    layerRef.current = layer;
    const root = document.documentElement.style;
    root.setProperty('--ask-grow', GROW.easing); root.setProperty('--ask-grow-dur', `${GROW.duration}ms`);
    root.setProperty('--ask-bounce', BOUNCE.easing);
    return () => layer.remove();
  }, []);

  // the greeting uses your name, which may arrive after the first render: refresh it while only the welcome is shown
  useEffect(() => {
    setMessages(prev => (prev.every(m => m.id.startsWith('welcome')) ? welcome() : prev));
  }, [welcome]);

  const fetchLearningStats = useCallback(async () => {
    try {
      const t = (await getValidToken?.()) || token;
      const res = await fetch('/api/assistant/learning', { headers: { Authorization: `Bearer ${t}` } });
      if (res.ok) setLearningStats(await res.json());
    } catch (_) { /* the banner is optional */ }
  }, [token, getValidToken]);

  useEffect(() => {
    if (open) fetchLearningStats();
  }, [open, fetchLearningStats]);

  /* ── the thread never jumps (FLIP) ── */
  const nearEnd = () => { const t = threadRef.current; return !t || t.scrollHeight - t.scrollTop - t.clientHeight < 56; };
  const capture = (forceEnd) => {
    const t = threadRef.current;
    if (!t) return;
    stickToEnd.current = forceEnd || nearEnd();
    flipBefore.current = reduced() ? new Map() : new Map(Array.from(t.querySelectorAll('[data-flip]')).map(el => [el.dataset.flip, el.getBoundingClientRect().top]));
  };
  useLayoutEffect(() => {
    const before = flipBefore.current, t = threadRef.current;
    if (!before || !t) return;
    flipBefore.current = null;
    if (stickToEnd.current) t.scrollTop = t.scrollHeight;
    // read everything first, then write; new rows ride along with the one above them, like a ribbon
    let prev = 0;
    const moves = [];
    t.querySelectorAll('[data-flip]').forEach(el => {
      const y = before.get(el.dataset.flip);
      const d = y === undefined ? prev : y - el.getBoundingClientRect().top;
      prev = d;
      if (el.dataset.flip === 'chips') return;
      if (Math.abs(d) > 0.5) moves.push([el, d]);
    });
    moves.forEach(([el, d]) => el.animate([{ transform: `translateY(${d.toFixed(1)}px)` }, { transform: 'none' }], { duration: SETTLE.duration, easing: SETTLE.easing }));
  });

  /* ── open / close ── */
  const show = useCallback(() => {
    setClosing(false);
    setOpen(true);
    requestAnimationFrame(() => {
      const t = threadRef.current;
      if (t) t.scrollTop = t.scrollHeight;
      fieldRef.current?.focus({ preventScroll: true });
    });
  }, []);

  const hide = useCallback(() => {
    setBar(null);
    if (reduced()) { setOpen(false); return; }
    setClosing(true);
    setTimeout(() => { setOpen(false); setClosing(false); }, 220);
  }, []);

  useEffect(() => {
    const handleOpen = () => show();
    const handleToggle = () => setOpen(prev => !prev);
    window.addEventListener('open-ask-rmt', handleOpen);
    window.addEventListener('toggle-ask-rmt', handleToggle);
    window.openAskRMT = show;
    return () => {
      window.removeEventListener('open-ask-rmt', handleOpen);
      window.removeEventListener('toggle-ask-rmt', handleToggle);
      delete window.openAskRMT;
    };
  }, [show]);

  useEffect(() => {
    if (!open) return undefined;
    const measureViewport = () => setViewportWidth(window.innerWidth);
    measureViewport();
    window.addEventListener('resize', measureViewport);
    return () => {
      window.removeEventListener('resize', measureViewport);
      resizeDrag.current = null;
    };
  }, [open]);

  const startDrawerResize = (event) => {
    if (closing || !event.isPrimary || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    resizeDrag.current = { pointerId: event.pointerId, x: event.clientX, width: visibleDrawerWidth };
    setBar(null);
  };

  const moveDrawerResize = (event) => {
    const drag = resizeDrag.current;
    if (closing || drag?.pointerId !== event.pointerId) return;
    setDrawerWidth(clamp(drag.width + drag.x - event.clientX, DEFAULT_DRAWER_WIDTH, maxDrawerWidth));
  };

  const resizeDrawerWithKey = (event) => {
    const widths = {
      ArrowLeft: visibleDrawerWidth + DRAWER_RESIZE_STEP,
      ArrowRight: visibleDrawerWidth - DRAWER_RESIZE_STEP,
      Home: DEFAULT_DRAWER_WIDTH,
      End: maxDrawerWidth,
    };
    if (closing || !Object.hasOwn(widths, event.key)) return;
    event.preventDefault();
    setBar(null);
    setDrawerWidth(clamp(widths[event.key], DEFAULT_DRAWER_WIDTH, maxDrawerWidth));
  };

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      if (bar) { setBar(null); document.querySelector(`[data-msg="${bar.id}"]`)?.focus({ preventScroll: true }); return; }
      hide();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, bar, hide]);

  /* ── the field: grows with the text (up to about five lines) ── */
  useLayoutEffect(() => {
    const f = fieldRef.current;
    if (!f) return;
    f.style.height = 'auto';
    const h = f.scrollHeight, max = 120;
    f.style.height = `${Math.min(h, max)}px`;
    f.style.overflowY = h > max ? 'auto' : 'hidden';
  }, [input, open, visibleDrawerWidth, viewportWidth]);
  const fieldOrigin = () => {
    const f = fieldRef.current, r = f.getBoundingClientRect(), cs = getComputedStyle(f);
    return { x: r.left + parseFloat(cs.paddingLeft), y: r.top + parseFloat(cs.paddingTop) - f.scrollTop };
  };
  const hush = (ms) => { fieldBoxRef.current?.classList.add('is-hushed'); setTimeout(() => fieldBoxRef.current?.classList.remove('is-hushed'), ms); };

  /* ── sending and the answer ──
     Your bubble flies up from the field; after a beat it is marked read, the dots wave for at least 650 ms
     (so a fast server doesn't flicker) and the answer grows in. */
  const send = async (raw, fromField = true) => {
    const question = String(raw ?? input).trim();
    if (!question || busy) return;
    const g = gen.current;
    const origin = fromField && fieldRef.current && !reduced() ? fieldOrigin() : null;
    setInput('');
    hush(260);
    if (sendRef.current && !reduced()) { sendRef.current.classList.remove('is-launch'); void sendRef.current.offsetWidth; sendRef.current.classList.add('is-launch'); }
    setBar(null);
    const id = nextId('you');
    capture(true);
    setChips([]);
    setMessages(prev => [...prev, { id, role: 'user', text: question, time: now(), status: 'sending', flyFrom: origin }]);
    setBusy(true);

    const request = (async () => {
      const t = (await getValidToken?.()) || token;
      const res = await fetch('/api/assistant/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${t}` },
        body: JSON.stringify({ question, context }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not process that question.');
      return data;
    })();

    await wait(320);
    if (g !== gen.current) return;
    setMessages(prev => prev.map(x => (x.id === id ? { ...x, status: 'read' } : x)));
    capture();
    setThinking(true);

    let answer;
    try {
      const [data] = await Promise.all([request, wait(650)]);
      if (g !== gen.current) return;
      setContext(data.context || {});
      answer = {
        text: data.answer,
        table: data.table, evidence: data.evidence, actionCard: data.actionCard, query: question, followUps: data.followUps,
      };
      fetchLearningStats();
    } catch (err) {
      await wait(0);
      answer = { text: err.message || 'I ran into a problem with that request. Please try again.' };
    }
    if (g !== gen.current) return;
    const below = !nearEnd();
    capture();
    setThinking(false);
    setMessages(prev => [...prev, { id: nextId('bot'), role: 'assistant', time: now(), fresh: true, ...answer }]);
    setChips(answer.followUps || []);
    setBusy(false);
    if (below) setNewBelow(true);
    say(`Remi: ${answer.text}`);
  };
  const landed = useCallback((id) => setMessages(prev => prev.map(x => (x.id === id && x.status === 'sending' ? { ...x, status: 'sent' } : x))), []);

  /* Tapping a chip: it flies into the field (its outline fading on the way, its text landing exactly on the
     field's), waits a beat and is sent like anything you typed. */
  const pickChip = async (text, btn) => {
    if (busy || flying.current) return;
    if (reduced() || !layerRef.current) { send(text, false); return; }
    flying.current = true;
    const keyboard = btn.matches(':focus-visible');
    const r = btn.getBoundingClientRect(), rt = btn.querySelector('span').getBoundingClientRect();
    const ox = rt.left - r.left, oy = rt.top - r.top;
    const g = ghost(layerRef.current, 'chip', text, r.width, r.height, ox, oy);
    btn.style.visibility = 'hidden';
    Array.from(chipsRef.current?.children || []).filter(x => x !== btn).forEach((x, i) => x.animate(
      [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.86)' }], { duration: 220, delay: i * 35, easing: 'cubic-bezier(.5, 0, .75, 0)', fill: 'forwards' }));
    setInput('');
    fieldBoxRef.current?.classList.add('is-hushed');
    await fly(g.el, [r.left, r.top], () => { const d = fieldOrigin(); return [d.x - ox, d.y - oy]; }, {
      dur: 400, arc: -30, step: (p) => { g.bg.style.opacity = (1 - smooth(clamp(p / 0.75, 0, 1))).toFixed(3); },
    });
    setInput(text);
    g.el.remove();
    if (keyboard) fieldRef.current?.focus({ preventScroll: true });
    await wait(90);
    flying.current = false;
    send(text, true);
  };

  /* ── rating an answer ── */
  const openBar = (msgEl, focus) => {
    clearTimeout(barTimers.current.close);
    const win = winRef.current, thread = threadRef.current;
    if (!msgEl?.isConnected || !win) return;
    const rw = win.getBoundingClientRect(), rm = msgEl.getBoundingClientRect(), rt = thread.getBoundingClientRect();
    const W = 92, H = 48;
    const above = rm.top - H - 8 >= rt.top + 2;
    setBar({
      id: msgEl.dataset.msg,
      x: clamp(rm.left - rw.left - 6, 8, rw.width - W - 8),
      y: above ? rm.top - rw.top - H - 8 : Math.min(rm.bottom, rt.bottom - H - 8) - rw.top + 8,
      above, focus,
    });
  };
  useEffect(() => { if (bar?.focus) winRef.current?.querySelector('.ask-rate button')?.focus(); }, [bar]);
  const rate = async (id, up) => {
    const m = messages.find(x => x.id === id);
    setBar(null);
    if (!m?.query || m.reaction) return;
    setMessages(prev => prev.map(x => (x.id === id ? { ...x, reaction: up ? 'up' : 'down' } : x)));
    say(up ? 'Marked helpful. Remi learns from this.' : 'Marked not helpful. Remi learns from this.');
    try {
      const t = (await getValidToken?.()) || token;
      await fetch('/api/assistant/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${t}` },
        body: JSON.stringify({ question: m.query, isPositive: up }),
      });
      fetchLearningStats();
    } catch (_) { /* feedback is best-effort */ }
  };
  const onThreadOver = (e) => {
    if (e.pointerType !== 'mouse') return;
    const msg = e.target.closest('[data-rate]');
    if (!msg) return;
    clearTimeout(barTimers.current.close);
    if (bar?.id === msg.dataset.msg) return;
    clearTimeout(barTimers.current.open);
    barTimers.current.open = setTimeout(() => openBar(msg), bar ? 80 : 240);
  };
  const onThreadOut = (e) => {
    if (e.pointerType !== 'mouse') return;
    const msg = e.target.closest('[data-rate]');
    if (!msg || (e.relatedTarget && msg.contains(e.relatedTarget))) return;
    clearTimeout(barTimers.current.open);
    barTimers.current.close = setTimeout(() => setBar(null), 340);
  };
  // one Tab stop for the whole thread (the last message); ↑ ↓ move, Enter rates an answer
  const onThreadKey = (e) => {
    const msg = e.target.closest?.('[data-msg]');
    if (!msg || e.target !== msg) return;
    const all = Array.from(threadRef.current.querySelectorAll('[data-msg]')), i = all.indexOf(msg);
    const j = { ArrowUp: i - 1, ArrowDown: i + 1, Home: 0, End: all.length - 1 }[e.key];
    if (j !== undefined) {
      e.preventDefault();
      const other = all[clamp(j, 0, all.length - 1)];
      all.forEach(x => { x.tabIndex = x === other ? 0 : -1; });
      other.focus(); other.scrollIntoView({ block: 'nearest' });
    } else if ((e.key === 'Enter' || e.key === ' ') && msg.hasAttribute('data-rate')) { e.preventDefault(); openBar(msg, true); }
  };
  useLayoutEffect(() => {
    const all = threadRef.current?.querySelectorAll('[data-msg]');
    if (!all?.length || threadRef.current.contains(document.activeElement)) return;
    all.forEach((x, i) => { x.tabIndex = i === all.length - 1 ? 0 : -1; });
  }, [messages, open]);

  /* ── a new conversation: what came after the welcome leaves bottom-up ── */
  const restart = async () => {
    gen.current++;
    setBar(null);
    const t = threadRef.current;
    if (t && !reduced()) {
      const going = Array.from(t.querySelectorAll('.ask-row, .ask-typing, .ask-chips')).filter(el => !el.dataset.flip?.startsWith('welcome')).reverse();
      going.forEach((el, i) => el.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(14px) scale(.96)' }], { duration: 240, delay: Math.min(i, 7) * 40, easing: 'cubic-bezier(.5, 0, .75, 0)', fill: 'forwards' }));
      await wait(250 + Math.min(Math.max(going.length - 1, 0), 7) * 40);
    }
    flipBefore.current = new Map();
    stickToEnd.current = false;
    setMessages(welcome());
    setChips([]);
    setThinking(false); setBusy(false); setContext({}); setInput(''); setNewBelow(false);
    if (t) t.scrollTop = 0;
    say('New conversation.');
  };

  if (!user) return null;
  const lastRole = messages[messages.length - 1]?.role;

  return (
    <>
      {/* Floating launcher */}
      {!open && (
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            show();
          }}
          className="ask-dock"
          aria-label="Open Remi"
        >
          <span className="ask-dock-label" aria-hidden="true">Remi</span>
          <span className="ask-dock-orb">
            <DotGlobe points={340} radius={.3} />
            <img className="ask-dock-logo ask-logo-light" src="/Marslab_RLogo_Alpha_BG.svg" alt="" /><img className="ask-dock-logo ask-logo-dark" src="/Marslab_RLogo_White.svg" alt="" />
            <i className="ask-online" />
          </span>
        </button>
      )}

      {open && <div className={`ask-scrim ${closing ? 'is-closing' : ''}`} onClick={hide} aria-hidden="true" />}

      {open && (
        <section ref={winRef} className={`ask-window ${closing ? 'is-closing' : ''}`} role="dialog" aria-label="Remi renewal agent" style={{ '--ask-drawer-width': `${visibleDrawerWidth}px` }}>
          <div
            className="ask-resize"
            role="separator"
            tabIndex={0}
            aria-label="Chat width"
            aria-orientation="vertical"
            aria-controls={chatBodyId}
            aria-valuemin={DEFAULT_DRAWER_WIDTH}
            aria-valuemax={maxDrawerWidth}
            aria-valuenow={visibleDrawerWidth}
            aria-valuetext={`${visibleDrawerWidth} pixels`}
            title="Drag to resize chat"
            onPointerDown={startDrawerResize}
            onPointerMove={moveDrawerResize}
            onLostPointerCapture={() => { resizeDrag.current = null; }}
            onKeyDown={resizeDrawerWithKey}
          />
          <header className="ask-head">
            <span className="ask-avatar" aria-hidden="true"><DotGlobe points={240} orbit={false} radius={.44} /><img className="ask-dock-logo ask-logo-light" src="/Marslab_RLogo_Alpha_BG.svg" alt="" /><img className="ask-dock-logo ask-logo-dark" src="/Marslab_RLogo_White.svg" alt="" /><i className="ask-online" /></span>
            <div className="ask-who">
              <h2>Remi</h2>
              {thinking && <p className="ask-sub"><Drum text="Thinking…" /></p>}
            </div>
            <button type="button" className="ask-icon-btn" onClick={restart} aria-label="New conversation" title="New conversation"><SquarePen /></button>
            <button type="button" className="ask-icon-btn ask-full" onClick={() => { hide(); navigate('/ask'); }} title="Open full page">Full page<ArrowRight /></button>
            <button type="button" className="ask-icon-btn" onClick={hide} aria-label="Close Remi"><X /></button>
          </header>

          <div className="ask-body" id={chatBodyId}>
            <div ref={threadRef} className="ask-thread" onPointerOver={onThreadOver} onPointerOut={onThreadOut} onKeyDown={onThreadKey}
              onScroll={() => { if (nearEnd()) setNewBelow(false); if (bar && !winRef.current?.querySelector('.ask-rate:focus-within')) setBar(null); }}>
              <div className="ask-log" role="log" aria-label="Conversation" aria-busy={thinking}>
                <div className="ask-day" role="separator" data-flip="day"><span>Today</span></div>
                {messages.map((m, i) => (
                  <Row
                    key={m.id}
                    m={m}
                    first={messages[i - 1]?.role !== m.role}
                    last={messages[i + 1]?.role !== m.role && !(thinking && i === messages.length - 1 && m.role === 'assistant')}
                    layer={layerRef.current}
                    onLanded={landed}
                    onEvidence={(rid) => { hide(); navigate(`/renewals/${rid}`); }}
                    rate={m.role === 'assistant' && !!m.query}
                  />
                ))}
              </div>
              {thinking && (
                <div className={`ask-typing ${lastRole === 'assistant' ? 'is-joined' : ''}`} data-flip="typing" aria-hidden="true">
                  <span className="ask-av"><SupportIcon /></span>
                  <div className="ask-dots"><i /><i /><i /></div>
                </div>
              )}
              {chips.length > 0 && (
                <div ref={chipsRef} key={chips.join('|')} className="ask-chips" role="group" aria-label="Suggested questions" data-flip="chips">
                  {chips.map((c, i) => (
                    <button key={c} type="button" className="ask-chip" style={{ '--i': i }} onClick={(e) => pickChip(c, e.currentTarget)} disabled={busy}><span>{c}</span></button>
                  ))}
                </div>
              )}
            </div>
            <button type="button" className={`ask-below ${newBelow ? 'is-visible' : ''}`} tabIndex={newBelow ? 0 : -1}
              onClick={() => { capture(true); setNewBelow(false); setMessages(prev => [...prev]); }}>
              <ArrowDown />New message
            </button>
            {bar && (
              <div className="ask-rate" role="toolbar" aria-label="Rate this answer" style={{ left: bar.x, top: bar.y, '--origin': bar.above ? '10% 100%' : '10% 0' }}
                onPointerEnter={() => clearTimeout(barTimers.current.close)}
                onPointerLeave={(e) => { if (e.pointerType === 'mouse') barTimers.current.close = setTimeout(() => setBar(null), 340); }}
                onKeyDown={(e) => {
                  const bs = Array.from(e.currentTarget.querySelectorAll('button')), i = bs.indexOf(document.activeElement);
                  if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); bs[(i + 1) % bs.length].focus(); }
                  else if (e.key === 'Tab') { e.preventDefault(); setBar(null); document.querySelector(`[data-msg="${bar.id}"]`)?.focus(); }
                }}>
                {[['up', ThumbsUp, 'Helpful'], ['down', ThumbsDown, 'Not helpful']].map(([k, Icon, label], i) => {
                  const m = messages.find(x => x.id === bar.id);
                  return (
                    <button key={k} type="button" style={{ '--i': i }} aria-label={label} title={label} aria-pressed={m?.reaction === k} disabled={!!m?.reaction}
                      onClick={() => rate(bar.id, k === 'up')}><Icon /></button>
                  );
                })}
              </div>
            )}
          </div>

          <form className="ask-compose" onSubmit={(e) => { e.preventDefault(); send(); }}>
            <div ref={fieldBoxRef} className="ask-field">
              <textarea
                ref={fieldRef}
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  // Enter sends; Shift+Enter breaks the line (and nothing while composing an accent or ideogram)
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) { e.preventDefault(); send(); }
                }}
                placeholder="Ask Remi anything…"
                aria-label="Message to Remi"
                enterKeyHint="send"
                maxLength={500}
              />
              <button ref={sendRef} type="submit" className="ask-send" aria-label="Send" disabled={busy || !input.trim()}><ArrowUp /></button>
            </div>
          </form>
          <p className="sr-only" aria-live="polite">{announce}</p>
        </section>
      )}
    </>
  );
}
