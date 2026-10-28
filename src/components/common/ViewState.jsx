import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { RotateCcw, Check } from 'lucide-react';
import { springEasing } from '../../lib/useTableMotion';

/*
 * ViewState — the states of a data view (loading, empty, no results, error, offline, no access, success) as ONE
 * component that transforms, instead of seven separate screens.
 *
 *  · The state's colour means something and travels through the whole block (halo, icon, button): brand for
 *    neutral (loading, empty), amber for a warning (no results, offline), rose for a failure (error, no access)
 *    and emerald for success.
 *  · The icon is a stroke morph: up to six strokes that move from one shape to the next (the open box becomes the
 *    magnifier, the cross, the cracked cloud or the lock). Each stroke is sampled into points and interpolated on a
 *    spring; a stroke that is no longer needed folds back to where it started, a new one draws from its start.
 *    At rest the exact SVG path is restored. Loading is the ring spinning; success draws a check.
 *  · Title, text and actions rise in staggered on a spring each time the state changes. The primary action can
 *    turn into a ✓ confirmation (doneText), e.g. "Request access" → "Request sent".
 *  · Accessibility follows the state: neutral states are announced politely (role="status"); failures interrupt
 *    (role="alert"). With reduced motion everything changes at once.
 *
 *   <ViewState kind="error" title="…" description="…" actionText="Retry" onAction={…} />
 *   kind: loading · empty · no-results · error · offline · no-access · success
 */

const N = 72;                                     // points per stroke while morphing
const CIRC = 'M96 60A36 36 0 1 1 24 60A36 36 0 1 1 96 60Z';
// up to six strokes in a 120 × 120 box; the first carries the soft fill
const ICONS = {
  none: [null, null, null, null, null, null],
  loading: [CIRC, null, null, null, null, null],
  empty: [
    'M28 56V86Q28 92 34 92H86Q92 92 92 86V56',          // the body, open at the top
    'M28 56L18 38H46L56 56', 'M92 56L102 38H74L64 56',   // the two flaps
    'M60 10V24', 'M80 18L74 29', 'M40 18L46 29',         // three dashes: "nothing in here"
  ],
  'no-results': ['M78 52A26 26 0 1 1 26 52A26 26 0 1 1 78 52Z', 'M71 71L96 96', 'M42 52H62', null, null, null],
  error: [CIRC, 'M47 47L73 73', 'M73 47L47 73', null, null, null],
  offline: ['M34 88A18 18 0 0 1 30 52A28 28 0 0 1 84 46A22 22 0 0 1 88 88Z', 'M64 29L56 50L68 58L58 88', null, null, null, null],
  'no-access': ['M30 60Q30 54 36 54H84Q90 54 90 60V90Q90 96 84 96H36Q30 96 30 90Z', 'M44 54V40A16 16 0 0 1 76 40V54', 'M60 68V82', null, null, null],
  success: [CIRC, 'M44 61L55 72L77 49', null, null, null, null],
};
const ACCENT = { loading: 'brand', empty: 'brand', 'no-results': 'amber', error: 'rose', offline: 'amber', 'no-access': 'rose', success: 'emerald' };
const ALERT = new Set(['error', 'offline', 'no-access']);
const FILLED_ACCENT = new Set(['error', 'success', 'loading']);   // first stroke in the state colour (otherwise ink)
const DEFAULTS = {
  loading: ['Loading…', 'Fetching the latest data.'],
  empty: ['Nothing here yet', 'When something is added it will appear here.'],
  'no-results': ['No matches', 'Try another word or remove a filter.'],
  error: ['Something went wrong', 'It failed on our side, not yours. You can try again.'],
  offline: ['You’re offline', 'Check your connection. We’ll load this as soon as you’re back online.'],
  'no-access': ['You don’t have access', 'Ask an administrator for permission to see this.'],
  success: ['All done', ''],
};
const reduced = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const TEXT_SPRING = springEasing(230, 18);

/* ── the stroke morph ── */
const shapes = {};
function sample(measure, d) {
  measure.setAttribute('d', d);
  const L = measure.getTotalLength(), pts = new Float32Array(2 * N);
  for (let i = 0; i < N; i++) { const p = measure.getPointAtLength((L * i) / (N - 1)); pts[2 * i] = p.x; pts[2 * i + 1] = p.y; }
  return { d, pts, closed: /z\s*$/i.test(d) };
}
function ensureShapes(measure) {
  if (shapes.empty) return;
  Object.entries(ICONS).forEach(([k, list]) => { shapes[k] = list.map(d => (d ? sample(measure, d) : null)); });
}
const repeat = (x, y) => { const a = new Float32Array(2 * N); for (let i = 0; i < N; i++) { a[2 * i] = x; a[2 * i + 1] = y; } return a; };
// rotate and, if it helps, reverse the target points so each point travels as little as possible
function align(a, b) {
  const P = b.pts, closed = b.closed, M = closed ? N - 1 : 1;
  let best = Infinity, rev = false, sh = 0;
  for (let r = 0; r < 2; r++) {
    for (let s = 0; s < M; s++) {
      let c = 0;
      for (let i = 0; i < N; i += 2) {
        let j = r ? N - 1 - i : i;
        if (closed) j = (j + s) % (N - 1);
        const dx = a[2 * i] - P[2 * j], dy = a[2 * i + 1] - P[2 * j + 1];
        c += dx * dx + dy * dy;
      }
      if (c < best) { best = c; rev = !!r; sh = s; }
    }
  }
  const out = new Float32Array(2 * N);
  for (let i = 0; i < N; i++) {
    let j = rev ? N - 1 - i : i;
    if (closed) j = (j + sh) % (N - 1);
    out[2 * i] = P[2 * j]; out[2 * i + 1] = P[2 * j + 1];
  }
  return out;
}
const toPath = (pts) => {
  let d = `M${pts[0].toFixed(2)} ${pts[1].toFixed(2)}`;
  for (let i = 1; i < N; i++) d += `L${pts[2 * i].toFixed(2)} ${pts[2 * i + 1].toFixed(2)}`;
  return d;
};

function MorphIcon({ kind }) {
  const svgRef = useRef(null), measureRef = useRef(null);
  const state = useRef({ name: null, from: null, to: null, cur: [], u: { x: 1, v: 0 }, raf: 0 });

  useLayoutEffect(() => {
    const pieces = Array.from(svgRef.current.querySelectorAll('[data-pz]'));
    ensureShapes(measureRef.current);
    const s = state.current;
    const target = shapes[kind] || shapes.none;
    const rest = (name) => pieces.forEach((el, k) => {
      const f = shapes[name][k];
      el.setAttribute('d', f ? f.d : ''); el.style.opacity = f ? 1 : 0;
      s.cur[k] = f ? { pts: f.pts, a: 1 } : { pts: null, a: 0 };
    });
    if (s.name === null || reduced()) { s.name = kind; rest(kind); return undefined; }
    if (s.name === kind) return undefined;
    // from where every stroke is right now to the new shape
    const from = [], to = [];
    pieces.forEach((_, k) => {
      const f = s.cur[k] || { pts: null, a: 0 }, t = target[k], has = f.pts && f.a > 0.02;
      if (t && has) { from[k] = { pts: f.pts, a: f.a }; to[k] = { pts: align(f.pts, t), a: 1 }; }
      else if (t) { from[k] = { pts: repeat(t.pts[0], t.pts[1]), a: 0 }; to[k] = { pts: t.pts, a: 1 }; }   // grows from its start
      else if (has) { from[k] = { pts: f.pts, a: f.a }; to[k] = { pts: repeat(f.pts[0], f.pts[1]), a: 0 }; } // folds back to its start
      else { from[k] = to[k] = { pts: null, a: 0 }; }
    });
    s.name = kind; s.from = from; s.to = to; s.u = { x: 0, v: 0 };
    cancelAnimationFrame(s.raf);
    let last = 0;
    const frame = (ms) => {
      const dt = last ? Math.min(0.05, (ms - last) / 1000) : 1 / 60;
      last = ms;
      for (let t = dt; t > 0; t -= 1 / 240) { const h = Math.min(t, 1 / 240); s.u.v += (120 * (1 - s.u.x) - 14 * s.u.v) * h; s.u.x += s.u.v * h; }
      const u = s.u.x, done = Math.abs(1 - u) < 0.001 && Math.abs(s.u.v) < 0.02;
      if (done) { rest(kind); return; }
      pieces.forEach((el, k) => {
        const f = s.from[k], t = s.to[k];
        if (!f.pts) { el.style.opacity = 0; s.cur[k] = { pts: null, a: 0 }; return; }
        const pts = new Float32Array(2 * N);
        for (let i = 0; i < 2 * N; i++) pts[i] = f.pts[i] + (t.pts[i] - f.pts[i]) * u;
        const a = Math.max(0, Math.min(1, f.a + (t.a - f.a) * Math.max(0, Math.min(1, u))));
        el.setAttribute('d', toPath(pts)); el.style.opacity = a.toFixed(3);
        s.cur[k] = { pts, a };
      });
      s.raf = requestAnimationFrame(frame);
    };
    s.raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(s.raf);
  }, [kind]);

  return (
    <svg ref={svgRef} viewBox="0 0 120 120" className="vs-svg">
      <defs><path ref={measureRef} d="M0 0" /></defs>
      {[0, 1, 2, 3, 4, 5].map(k => <path key={k} data-pz={k} className={`vs-pz ${k === 0 ? 'vs-pz0' : ''}`} />)}
    </svg>
  );
}

export default function ViewState({
  kind = 'empty',
  title,
  description,
  action = null,
  actionText,
  onAction,
  doneText,
  secondaryText,
  onSecondary,
  icon: Icon,
  compact = false,
  className = '',
}) {
  const [done, setDone] = useState(false);
  const [entering, setEntering] = useState(false);
  const firstRef = useRef(true);
  const [heading, text] = [title ?? DEFAULTS[kind]?.[0], description ?? DEFAULTS[kind]?.[1]];
  const alert = ALERT.has(kind);
  const accent = ACCENT[kind] || 'brand';

  // a new state rises in; the action's ✓ belongs to the state it was clicked in
  useEffect(() => {
    setDone(false);
    if (firstRef.current) { firstRef.current = false; return undefined; }
    if (reduced()) return undefined;
    setEntering(true);
    const t = setTimeout(() => setEntering(false), 1200);
    return () => clearTimeout(t);
  }, [kind, heading]);

  const runAction = async () => {
    const result = await onAction?.();
    if (doneText && result !== false) setDone(true);
  };

  return (
    <div
      className={`vs ${compact ? 'vs-compact' : ''} ${className}`}
      data-accent={accent}
      data-kind={kind}
      aria-busy={kind === 'loading' || undefined}
      style={{ '--vs-spring': TEXT_SPRING }}
    >
      <div className={`vs-icon ${FILLED_ACCENT.has(kind) ? 'is-accent0' : ''}`} aria-hidden="true">
        <i className="vs-halo" />
        {Icon && kind === 'empty' ? <span className="vs-own"><Icon /></span> : <MorphIcon kind={kind} />}
      </div>
      {/* the text and actions; failures interrupt (alert), everything else is polite (status) */}
      <div key={`${kind}|${heading}`} className={`vs-copy ${entering ? 'is-entering' : ''}`} role={alert ? 'alert' : 'status'}>
        {heading && <h3 className="vs-title" style={{ '--i': 0 }}>{heading}</h3>}
        {text && <p className="vs-text" style={{ '--i': 1 }}>{text}</p>}
        {kind !== 'loading' && (action || (actionText && onAction) || (secondaryText && onSecondary)) && (
          <div className="vs-actions" style={{ '--i': 2 }}>
            {action}
            {!action && actionText && onAction && (
              <button type="button" className={`vs-btn ${done ? 'is-done' : ''}`} onClick={runAction} disabled={done}>
                {done ? <Check className="vs-btn-ok" aria-hidden="true" /> : (kind === 'error' || kind === 'offline') && <RotateCcw aria-hidden="true" />}
                <span>{done ? doneText : actionText}</span>
              </button>
            )}
            {secondaryText && onSecondary && <button type="button" className="vs-sec" onClick={onSecondary}>{secondaryText}</button>}
          </div>
        )}
      </div>
    </div>
  );
}
