import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { springEasing } from '../../lib/useTableMotion';

/*
 * VolumeRevenueChart — monthly revenue as bars and contract volume as a line.
 *
 *  · Bars grow from the baseline on a spring, one after another. When the series changes (another department,
 *    another range) the old bars fold away right to left and the new ones grow; when only the values change,
 *    each bar springs to its new height.
 *  · The volume line is a monotone curve (it never overshoots between two months) sampled at 80 vertices; on
 *    new data the vertices travel from the old curve to the new one on a spring instead of redrawing. The first
 *    time it draws itself in. The latest month carries a soft pulse.
 *  · Hovering, touching or using the arrow keys picks a month: its bar lights up, the others dim, a guide and a
 *    ring mark the line, and a tooltip follows. Home / End jump to the ends; the month is announced.
 */

const NONE = [];                                // a stable default, so an absent series doesn't re-run the effects
const M = 80;                                   // vertices on the line
const PAD = { left: 56, right: 34, top: 14, bottom: 22 };
const reduced = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const BAR_SPRING = springEasing(170, 17);

// a curve through the points that never overshoots them (monotone cubic interpolation)
function monotone(y) {
  const n = y.length, m = new Array(n), d = [];
  if (n < 2) return () => y[0] || 0;
  for (let i = 0; i < n - 1; i++) d[i] = (y[i + 1] - y[i]) * (n - 1);
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b;
    if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
  }
  return (t) => {
    const p = Math.min(n - 1 - 1e-9, Math.max(0, t * (n - 1))), i = Math.floor(p), u = p - i, h = 1 / (n - 1), u2 = u * u, u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * y[i] + (u3 - 2 * u2 + u) * h * m[i] + (-2 * u3 + 3 * u2) * y[i + 1] + (u3 - u2) * h * m[i + 1];
  };
}
// a round axis maximum: 1, 2, 2.5 or 5 × 10^n above the largest value
function niceMax(v) {
  if (!(v > 0)) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v))), r = v / p;
  return (r <= 1 ? 1 : r <= 2 ? 2 : r <= 2.5 ? 2.5 : r <= 5 ? 5 : 10) * p;
}

export default function VolumeRevenueChart({ data = NONE, formatMoney, formatCompact, tone, className = '' }) {
  const boxRef = useRef(null), lineRef = useRef(null), areaRef = useRef(null), tipDotRef = useRef(null), pulseRef = useRef(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [shown, setShown] = useState(data);     // the series on screen (lags `data` while old bars fold away)
  const [phase, setPhase] = useState('enter');  // 'leave' → old bars folding · 'enter' → new bars at 0 · 'grow'
  const [focus, setFocus] = useState(-1);
  const [announce, setAnnounce] = useState('');
  const curve = useRef({ from: new Float32Array(M), to: new Float32Array(M), now: new Float32Array(M), u: { x: 1, v: 0 }, raf: 0, drawn: false });

  useLayoutEffect(() => {
    const ro = new ResizeObserver(([entry]) => setSize({ w: entry.contentRect.width, h: entry.contentRect.height }));
    ro.observe(boxRef.current);
    return () => ro.disconnect();
  }, []);

  // a new series folds the old bars away first; new values on the same months just spring
  const seriesKey = (d) => d.map(x => x.month).join('|');
  useEffect(() => {
    if (seriesKey(data) === seriesKey(shown)) { setShown(data); return undefined; }
    if (reduced() || !shown.length) { setShown(data); setPhase('enter'); return undefined; }
    setPhase('leave');
    const t = setTimeout(() => { setShown(data); setPhase('enter'); }, 440);
    return () => clearTimeout(t);
  }, [data]);
  useEffect(() => {
    if (phase !== 'enter') return undefined;
    const id = requestAnimationFrame(() => requestAnimationFrame(() => setPhase('grow')));
    return () => cancelAnimationFrame(id);
  }, [phase]);

  const plotW = Math.max(0, size.w - PAD.left - PAD.right), plotH = Math.max(0, size.h - PAD.top - PAD.bottom);
  const n = shown.length;
  const band = n ? plotW / n : 0;
  const revMax = useMemo(() => niceMax(Math.max(0, ...shown.map(d => Number(d.revenue) || 0))), [shown]);
  // contract counts are whole numbers: a multiple of 4 keeps every quarter tick on an integer
  const cntMax = useMemo(() => Math.max(4, Math.ceil(niceMax(Math.max(0, ...shown.map(d => Number(d.count) || 0))) / 4) * 4), [shown]);
  const xAt = (i) => PAD.left + band * (i + 0.5);
  const yCount = (v) => PAD.top + plotH * (1 - (v / cntMax));

  /* ── the line: vertices spring from the old curve to the new one ── */
  const drawLine = useCallback(() => {
    const c = curve.current, path = lineRef.current;
    if (!path || n < 1 || !plotW) return;
    let d = '';
    const x0 = xAt(0), x1 = xAt(n - 1);
    for (let j = 0; j < M; j++) {
      const y = c.from[j] + (c.to[j] - c.from[j]) * c.u.x;
      c.now[j] = y;
      d += `${j ? 'L' : 'M'}${(x0 + (j / (M - 1)) * (x1 - x0)).toFixed(1)} ${y.toFixed(1)}`;
    }
    path.setAttribute('d', d);
    areaRef.current?.setAttribute('d', `${d}L${x1.toFixed(1)} ${PAD.top + plotH}L${x0.toFixed(1)} ${PAD.top + plotH}Z`);
    [pulseRef.current, tipDotRef.current].forEach(el => { if (el) { el.setAttribute('cx', x1.toFixed(1)); el.setAttribute('cy', c.now[M - 1].toFixed(1)); } });
  }, [n, plotW, plotH, band, cntMax]);

  useLayoutEffect(() => {
    const c = curve.current;
    if (!n || !plotW) return undefined;
    const f = monotone(shown.map(d => Number(d.count) || 0));
    const next = new Float32Array(M);
    for (let j = 0; j < M; j++) next[j] = yCount(Math.max(0, f(j / (M - 1))));
    cancelAnimationFrame(c.raf);
    if (!c.drawn || reduced()) {
      c.from = next; c.to = next; c.u = { x: 1, v: 0 };
      drawLine();
      if (!c.drawn && !reduced() && lineRef.current) {
        lineRef.current.classList.remove('is-drawing'); void lineRef.current.getBoundingClientRect(); lineRef.current.classList.add('is-drawing');
      }
      c.drawn = true;
      return undefined;
    }
    c.from = c.now.slice(); c.to = next; c.u = { x: 0, v: 0 };
    let last = 0;
    const frame = (ms) => {
      const dt = last ? Math.min(0.05, (ms - last) / 1000) : 1 / 60;
      last = ms;
      for (let t = dt; t > 0; t -= 1 / 240) { const h = Math.min(t, 1 / 240); c.u.v += (150 * (1 - c.u.x) - 17.5 * c.u.v) * h; c.u.x += c.u.v * h; }
      drawLine();
      if (Math.abs(1 - c.u.x) > 0.0006 || Math.abs(c.u.v) > 0.003) c.raf = requestAnimationFrame(frame);
      else { c.u.x = 1; drawLine(); }
    };
    c.raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(c.raf);
  }, [shown, plotW, plotH, drawLine]);

  /* ── picking a month ── */
  const pick = (i) => setFocus(n ? Math.max(0, Math.min(n - 1, i)) : -1);
  const fromPointer = (e) => {
    const r = boxRef.current.getBoundingClientRect();
    pick(Math.floor((e.clientX - r.left - PAD.left) / (band || 1)));
  };
  const onKey = (e) => {
    const d = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: 1, ArrowDown: -1 }[e.key];
    let i = -1;
    if (e.key === 'Home') i = 0; else if (e.key === 'End') i = n - 1; else if (d) i = focus < 0 ? n - 1 : focus + d; else if (e.key === 'Escape') { setFocus(-1); return; } else return;
    e.preventDefault();
    i = Math.max(0, Math.min(n - 1, i));
    setFocus(i);
    const m = shown[i];
    if (m) setAnnounce(`${m.month}: ${formatMoney(m.revenue || 0)} revenue, ${m.count || 0} contracts`);
  };
  const focused = focus >= 0 ? shown[focus] : null;
  const focusY = focus >= 0 ? (() => { const c = curve.current, p = n > 1 ? (focus / (n - 1)) * (M - 1) : 0, j = Math.floor(p), t = p - j; return c.now[j] * (1 - t) + c.now[Math.min(M - 1, j + 1)] * t; })() : 0;
  const barTop = focused ? PAD.top + plotH * (1 - (Number(focused.revenue) || 0) / revMax) : 0;
  const tipY = focused ? Math.min(barTop, focusY) : 0;
  const labelEvery = band >= 46 ? 1 : band >= 26 ? 2 : Math.ceil(46 / Math.max(band, 1));
  const ticks = [0, 0.25, 0.5, 0.75, 1];

  return (
    <div
      ref={boxRef}
      className={`orb-vr ${tone === 'dark' ? 'orb-on-dark' : ''} ${focus >= 0 ? 'is-focus' : ''} ${className}`}
      style={{ '--orb-bar-spring': BAR_SPRING }}
      tabIndex={0}
      role="group"
      aria-label="Monthly revenue and contract volume. Use the arrow keys to move between months."
      onPointerMove={fromPointer}
      onPointerDown={(e) => { if (e.pointerType !== 'mouse') fromPointer(e); }}
      onPointerLeave={() => { if (document.activeElement !== boxRef.current) setFocus(-1); }}
      onKeyDown={onKey}
      onFocus={(e) => { if (e.target === boxRef.current && e.target.matches(':focus-visible') && focus < 0) pick(n - 1); }}
      onBlur={() => setFocus(-1)}
    >
      {/* gridlines and both axes */}
      <svg className="orb-vr-svg" width={size.w} height={size.h} aria-hidden="true">
        <defs>
          <linearGradient id="orb-line-area" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#10b981" stopOpacity=".12" /><stop offset="1" stopColor="#10b981" stopOpacity="0" /></linearGradient>
        </defs>
        {ticks.map(t => {
          const y = PAD.top + plotH * (1 - t);
          return (
            <g key={t}>
              <line className="orb-vr-grid" x1={PAD.left} x2={PAD.left + plotW} y1={y} y2={y} />
              <text className="orb-vr-tick" x={PAD.left - 8} y={y + 3.5} textAnchor="end">{formatCompact(revMax * t)}</text>
              <text className="orb-vr-tick" x={PAD.left + plotW + 8} y={y + 3.5} textAnchor="start">{Math.round(cntMax * t)}</text>
            </g>
          );
        })}
        {shown.map((d, i) => (i % labelEvery === 0 || i === n - 1) && (
          <text key={d.month} className={`orb-vr-month ${focus === i ? 'is-on' : ''}`} x={xAt(i)} y={size.h - 6} textAnchor="middle">{d.month}</text>
        ))}
      </svg>

      {/* the bars: tracks with a fill that springs up (translateY, so the rounded top never squashes) */}
      <div className={`orb-bars ${phase === 'leave' ? 'is-leaving' : ''} ${focus >= 0 ? 'is-dim' : ''}`} style={{ left: PAD.left, right: PAD.right, top: PAD.top, height: plotH }}>
        {shown.map((d, i) => (
          <div key={`${d.month}-${i}`} className={`orb-bar ${focus === i ? 'is-on' : ''}`} style={{ '--i': i, '--j': n - 1 - i }}>
            <i className="orb-bar-fill" style={{ '--h': phase === 'grow' ? Math.min(1, (Number(d.revenue) || 0) / revMax).toFixed(4) : 0 }} />
          </div>
        ))}
      </div>

      {/* the volume line on top */}
      <svg className="orb-vr-svg orb-vr-line" width={size.w} height={size.h} aria-hidden="true">
        <path ref={areaRef} className="orb-line-area" fill="url(#orb-line-area)" />
        {focused && <line className="orb-guide" x1={xAt(focus)} x2={xAt(focus)} y1={PAD.top} y2={PAD.top + plotH} />}
        <path ref={lineRef} className="orb-line" pathLength="1" />
        <circle ref={pulseRef} className="orb-pulse" r="5" />
        <circle ref={tipDotRef} className="orb-tip-dot" r="4.5" />
        {focused && <circle className="orb-focus-dot" cx={xAt(focus)} cy={focusY} r="6" />}
      </svg>

      {/* the tooltip */}
      <div className={`orb-tip ${focused ? 'is-visible' : ''}`} style={{ '--x': `${focused ? xAt(focus) : 0}px`, '--y': `${tipY}px` }} aria-hidden="true">
        {focused && (
          <>
            <span className="orb-tip-month">{focused.month}</span>
            <b>{formatMoney(focused.revenue || 0)}</b>
            <span className="orb-tip-count"><i />{focused.count || 0} contract{Number(focused.count) === 1 ? '' : 's'}</span>
          </>
        )}
      </div>
      <p className="sr-only" aria-live="polite">{announce}</p>
      {!n && <p className="orb-vr-empty">No monthly data for this view</p>}
    </div>
  );
}
