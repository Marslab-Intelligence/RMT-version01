import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Maximize2 } from 'lucide-react';
import { categorizeService } from '../ServiceDistributionPieChart';
import RollingNumber from '../common/RollingNumber';

/*
 * ServiceRings — "Client Services Breakdown" as concentric rings drawn on canvas.
 *
 *  · One ring per service category (the four largest, plus "Other"); each arc is that category's share of all
 *    services, with a round cap, a conic gradient that brightens towards the tip and a soft glow.
 *  · Arcs spring to their share one ring after another; the figures roll like an odometer.
 *  · Hovering (or focusing) a legend row or a ring thickens it, dims the rest, lights the bevel ticks up to its
 *    share and shows that category in the centre. Clicking pins it; Esc lets go.
 *  · A ring that closes the full circle (one category is every service) sends out a ripple and sparks.
 *  · The loop runs only while something moves; with reduced motion everything is placed at once.
 */

const PALETTE = ['#611c69', '#10b981', '#8b5cf6', '#f59e0b', '#ec4899'];   // the app's category colours
const MAX_RINGS = 5;
const NONE = [];                                // a stable default, so the ring data is not rebuilt every render
const TAU = Math.PI * 2, TOP = -Math.PI / 2, TICKS = 90;
const reduced = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const rgbOf = (hex) => { const n = parseInt(hex.slice(1), 16); return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`; };
const lighten = (rgb, k) => rgb.split(',').map(x => Math.round(+x + (255 - +x) * k)).join(',');
const spring = (x, k, c) => ({ x, v: 0, target: x, k, c });
const step = (s, h) => { s.v += (s.k * (s.target - s.x) - s.c * s.v) * h; s.x += s.v * h; };
const still = (s) => Math.abs(s.target - s.x) < 0.0006 && Math.abs(s.v) < 0.003;

function mulberry32(seed) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* The canvas engine: arcs, highlight and fade springs per ring, bevel ticks, sparks and ripples. */
function createRings(canvas) {
  const g = canvas.getContext('2d');
  const random = mulberry32(7);
  let rings = [], size = 0, dpr = 1, width = 0, gap = 0, R0 = 0, track = 'rgba(26,15,36,.07)', tick = '26,15,36', blend = 'source-over', onComplete = null;
  const sparks = [], ripples = [];
  const radius = (i) => R0 - i * (width + gap);

  function setRings(defs) {
    rings = defs.map((d, i) => {
      const old = rings[i];
      const rgb = rgbOf(d.color);
      return old ? { ...old, rgb, tip: lighten(rgb, 0.3) } : {
        f: spring(0, 62, 12.5), hl: spring(0, 190, 21), alpha: spring(1, 120, 19), wait: 0, target: 0, done: false, rgb, tip: lighten(rgb, 0.3),
      };
    });
  }

  function measure() {
    const w = canvas.clientWidth;
    if (!w) return;
    dpr = Math.min(2, window.devicePixelRatio || 1);
    size = w;
    canvas.width = Math.round(size * dpr); canvas.height = Math.round(size * dpr);
    const dark = !!canvas.closest('.dark, .orb-on-dark');
    track = dark ? 'rgba(244,240,247,.08)' : 'rgba(26,15,36,.07)';
    tick = dark ? '244,240,247' : '26,15,36';
    blend = dark ? 'lighter' : 'source-over';
    const n = Math.max(rings.length, 3);
    gap = size * 0.02;
    width = Math.min(size * 0.052, (size * 0.36 - gap * (n - 1)) / n);
    R0 = size / 2 - size * 0.075 - width / 2;
    draw();
  }

  function burst(i) {
    const r = radius(i), x = size / 2, y = size / 2 - r, ring = rings[i];
    for (let k = 0; k < 30; k++) {
      const a = random() * TAU, v = 50 + random() * 190;
      sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 30, t: 0, life: 0.5 + random() * 0.7, r: 1.1 + random() * 2.3, rgb: random() < 0.4 ? ring.tip : ring.rgb });
    }
    ripples.push({ i, t: 0 });
  }

  function advance(h) {
    rings.forEach((ring, i) => {
      if (ring.wait > 0) { ring.wait -= h; if (ring.wait <= 0) ring.f.target = ring.target; }
      step(ring.f, h); step(ring.hl, h); step(ring.alpha, h);
      if (ring.target < 0.999) ring.done = false;
      else if (!ring.done && ring.f.x >= 0.985) { ring.done = true; if (!reduced()) burst(i); onComplete?.(i); }
    });
    for (let k = sparks.length - 1; k >= 0; k--) {
      const p = sparks[k];
      p.t += h; p.x += p.vx * h; p.y += p.vy * h; p.vy += 220 * h; p.vx *= 1 - 1.6 * h;
      if (p.t > p.life) sparks.splice(k, 1);
    }
    for (let k = ripples.length - 1; k >= 0; k--) { ripples[k].t += h / 0.9; if (ripples[k].t >= 1) ripples.splice(k, 1); }
  }
  const moving = () => sparks.length || ripples.length || rings.some(r => r.wait > 0 || !still(r.f) || !still(r.hl) || !still(r.alpha));

  function draw() {
    if (!size) return;
    const c = size / 2;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, size, size);
    g.globalCompositeOperation = 'source-over';

    // the bevel: fine ticks that light up as far as the highlighted ring reaches
    let lit = -1, hmax = 0;
    rings.forEach((r, i) => { if (r.hl.x > hmax) { hmax = r.hl.x; lit = i; } });
    const r1 = R0 + width / 2 + size * 0.03, f0 = lit >= 0 ? Math.min(1, rings[lit].f.x) : 0;
    g.lineCap = 'butt';
    g.lineWidth = 1.4;
    for (let k = 0; k < TICKS; k++) {
      const a = TOP + (k / TICKS) * TAU, len = size * (k % 5 === 0 ? 0.02 : 0.012), cos = Math.cos(a), sin = Math.sin(a);
      const on = lit >= 0 ? Math.max(0, Math.min(1, (f0 - k / TICKS) * TICKS)) * hmax : 0;
      g.strokeStyle = on > 0.01 ? `rgba(${rings[lit].rgb},${(0.18 + 0.72 * on).toFixed(3)})` : `rgba(${tick},${k % 5 === 0 ? 0.2 : 0.11})`;
      g.beginPath(); g.moveTo(c + cos * r1, c + sin * r1); g.lineTo(c + cos * (r1 + len), c + sin * (r1 + len)); g.stroke();
    }

    g.lineCap = 'round';
    rings.forEach((ring, i) => {
      const r = radius(i), lw = width * (1 + 0.2 * ring.hl.x), al = Math.max(0, ring.alpha.x);
      g.lineWidth = width; g.strokeStyle = track;
      g.beginPath(); g.arc(c, c, r, 0, TAU); g.stroke();
      const f = Math.max(0, Math.min(1, ring.f.x));
      if (f < 0.004) return;
      const end = TOP + f * TAU, closing = Math.max(0, Math.min(1, (f - 0.9) / 0.1));
      // dim at the tail, bright at the tip, dim again past the circle so the start cap doesn't catch
      const tail = `rgba(${ring.rgb},${((0.52 + 0.4 * closing) * al).toFixed(3)})`;
      const grad = g.createConicGradient ? g.createConicGradient(TOP, c, c) : null;
      if (grad) {
        grad.addColorStop(0, tail);
        grad.addColorStop(Math.min(0.9995, Math.max(0.002, f)), `rgba(${ring.tip},${al.toFixed(3)})`);
        grad.addColorStop(1, tail);
      }
      g.save();
      g.shadowColor = `rgba(${ring.rgb},${(al * (0.28 + 0.4 * ring.hl.x)).toFixed(3)})`;
      g.shadowBlur = (8 + 16 * ring.hl.x) * dpr;
      g.lineWidth = lw; g.strokeStyle = grad || `rgba(${ring.rgb},${al.toFixed(3)})`;
      g.beginPath(); g.arc(c, c, r, TOP, end); g.stroke();
      g.restore();
      // a highlight at the tip
      const tx = c + Math.cos(end) * r, ty = c + Math.sin(end) * r, br = lw * 0.8;
      const pg = g.createRadialGradient(tx, ty, 0, tx, ty, br);
      pg.addColorStop(0, `rgba(255,255,255,${(0.55 * al).toFixed(3)})`); pg.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = pg; g.beginPath(); g.arc(tx, ty, br, 0, TAU); g.fill();
    });

    ripples.forEach(rp => {
      const ring = rings[rp.i];
      if (!ring) return;
      const e = 1 - Math.pow(1 - rp.t, 3);
      g.lineWidth = width * (1 - e * 0.7); g.strokeStyle = `rgba(${ring.tip},${((1 - e) * 0.75).toFixed(3)})`;
      g.beginPath(); g.arc(c, c, radius(rp.i) + e * size * 0.085, 0, TAU); g.stroke();
    });
    g.globalCompositeOperation = blend;
    sparks.forEach(p => {
      const u = 1 - p.t / p.life;
      g.fillStyle = `rgba(${p.rgb},${(u * u).toFixed(3)})`;
      g.beginPath(); g.arc(p.x, p.y, p.r * (0.5 + 0.5 * u), 0, TAU); g.fill();
    });
    g.globalCompositeOperation = 'source-over';
  }

  // new shares: each ring starts after its own delay (seconds)
  function setShares(shares, delay = 0, stagger = 0.1) {
    shares.forEach((m, i) => {
      const ring = rings[i];
      if (!ring) return;
      ring.target = m;
      if (reduced()) { ring.f.x = ring.f.target = m; ring.f.v = 0; ring.wait = 0; ring.done = m >= 0.999; }
      else { ring.wait = delay + i * stagger; if (ring.wait <= 0) ring.f.target = m; }
      if (m < 0.999) ring.done = false;
    });
    if (reduced()) draw();
  }
  function highlight(i) {
    rings.forEach((r, k) => { r.hl.target = k === i ? 1 : 0; r.alpha.target = i < 0 || k === i ? 1 : 0.26; });
    if (reduced()) rings.forEach(r => { r.hl.x = r.hl.target; r.alpha.x = r.alpha.target; r.hl.v = r.alpha.v = 0; });
  }
  // which ring is under this point (px in the canvas)?
  function hit(x, y) {
    const d = Math.hypot(x - size / 2, y - size / 2);
    for (let i = 0; i < rings.length; i++) if (Math.abs(d - radius(i)) <= (width + gap) / 2 + 1) return i;
    return -1;
  }
  return { setRings, measure, setShares, highlight, advance, draw, moving, hit, set onComplete(fn) { onComplete = fn; } };
}

export default function ServiceRings({ rawServiceData = NONE, allRecords = NONE, onExpand, tone }) {
  const canvasRef = useRef(null), boxRef = useRef(null);
  const engine = useRef(null);
  const loop = useRef({ raf: 0, last: 0, rest: 0 });
  const [active, setActive] = useState(-1);     // highlighted ring (hover / focus)
  const [pinned, setPinned] = useState(-1);     // ring kept by a click
  const [closed, setClosed] = useState(() => new Set());

  // categories → rings: the four largest, then "Other" for the rest
  const { rings, total } = useMemo(() => {
    const records = allRecords?.length ? allRecords : rawServiceData;
    const counts = {};
    let sum = 0;
    records.forEach(r => {
      const n = r.count || 1;
      const cat = categorizeService(r.service || r.status || 'Other');
      counts[cat] = (counts[cat] || 0) + n;
      sum += n;
    });
    let list = Object.entries(counts).map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count);
    if (list.length > MAX_RINGS) {
      const rest = list.slice(MAX_RINGS - 1).reduce((s, x) => s + x.count, 0);
      list = [...list.slice(0, MAX_RINGS - 1), { label: 'Other', count: rest }];
    }
    return { rings: list.map((r, i) => ({ ...r, color: PALETTE[i % PALETTE.length], share: sum ? r.count / sum : 0 })), total: sum };
  }, [rawServiceData, allRecords]);

  const wake = useCallback(() => {
    const L = loop.current;
    if (L.raf) return;
    const frame = (ms) => {
      const e = engine.current;
      const dt = L.last ? Math.min(0.1, (ms - L.last) / 1000) : 0;
      L.last = ms;
      if (!e || !e.moving()) { L.raf = 0; L.last = 0; L.rest = 0; e?.draw(); return; }
      L.rest += dt;
      let n = 0;
      while (L.rest >= 1 / 120 && n < 24) { e.advance(1 / 120); L.rest -= 1 / 120; n++; }
      if (n === 24) L.rest = 0;
      e.draw();
      L.raf = requestAnimationFrame(frame);
    };
    L.raf = requestAnimationFrame(frame);
  }, []);

  useLayoutEffect(() => {
    const e = createRings(canvasRef.current);
    e.onComplete = (i) => setClosed(prev => new Set(prev).add(i));
    engine.current = e;
    const ro = new ResizeObserver(() => e.measure());
    ro.observe(boxRef.current);
    // the canvas reads light / dark from the page: redraw when the theme class changes
    const mo = new MutationObserver(() => e.measure());
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => { ro.disconnect(); mo.disconnect(); cancelAnimationFrame(loop.current.raf); loop.current.raf = 0; };
  }, []);

  const firstData = useRef(true);
  useLayoutEffect(() => {
    const e = engine.current;
    e.setRings(rings);
    e.measure();
    setClosed(new Set());
    e.setShares(rings.map(r => r.share), firstData.current ? 0.3 : 0);
    firstData.current = false;
    setPinned(-1); setActive(-1); e.highlight(-1);
    wake();
  }, [rings, wake]);

  const show = useCallback((i) => {
    setActive(i);
    engine.current?.highlight(i);
    wake();
  }, [wake]);
  const sel = active >= 0 ? active : pinned;
  const pin = (i) => { const next = pinned === i ? -1 : i; setPinned(next); show(next >= 0 ? next : -1); };

  const onCanvasMove = (e) => {
    if (e.pointerType !== 'mouse') return;
    const r = canvasRef.current.getBoundingClientRect(), i = engine.current.hit(e.clientX - r.left, e.clientY - r.top);
    canvasRef.current.style.cursor = i >= 0 ? 'pointer' : '';
    show(i >= 0 ? i : pinned);
  };
  const onCanvasDown = (e) => {
    const r = canvasRef.current.getBoundingClientRect(), i = engine.current.hit(e.clientX - r.left, e.clientY - r.top);
    if (i < 0) { setPinned(-1); show(-1); return; }
    pin(i);
  };
  const selected = sel >= 0 ? rings[sel] : null;

  return (
    <div className={`orb-rings-card w-full h-full flex flex-col ${tone === 'dark' ? 'orb-on-dark' : ''}`} onKeyDown={(e) => { if (e.key === 'Escape' && (pinned >= 0 || active >= 0)) { setPinned(-1); show(-1); } }}>
      <div className="flex items-center justify-between pb-2 border-b border-slate-200/80 dark:border-white/10 orb-head">
        <div>
          <h3 className="text-base font-black text-black dark:text-white leading-tight orb-title">Client Services Breakdown</h3>
          <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 orb-sub">Share of all services by category</p>
        </div>
        {onExpand && (
          <button
            onClick={onExpand}
            className="p-1.5 rounded-lg bg-brand-500/10 text-brand-600 dark:text-brand-400 hover:bg-brand-500/20 border border-brand-500/30 transition-all flex items-center gap-1 text-[11px] font-bold"
            title="Open Fullscreen & Detailed Data"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            <span>Full Screen</span>
          </button>
        )}
      </div>

      <div className="orb-rings-body">
        <div ref={boxRef} className={`orb-rings ${selected ? 'is-one' : ''}`}>
          <canvas
            ref={canvasRef}
            className="orb-canvas"
            aria-hidden="true"
            onPointerMove={onCanvasMove}
            onPointerLeave={(e) => { if (e.pointerType === 'mouse') show(pinned); }}
            onPointerDown={onCanvasDown}
          />
          <div className="orb-center" aria-hidden="true">
            <div className="orb-center-total">
              <span className="orb-caption">Total</span>
              <RollingNumber className="orb-figure-lg" value={total.toLocaleString('en-IN')} delay={300} />
              <span className="orb-center-sub">services</span>
            </div>
            <div className="orb-center-one" style={{ '--c': selected ? rgbOf(selected.color) : undefined }}>
              <span className="orb-caption"><i className="orb-dot" /><b>{selected?.label}</b></span>
              <RollingNumber className="orb-figure-lg" value={(selected?.count || 0).toLocaleString('en-IN')} />
              <span className="orb-center-sub">{selected ? `${Math.round(selected.share * 100)}% of services` : ''}</span>
            </div>
          </div>
        </div>

        <ul className={`orb-legend ${sel >= 0 ? 'is-focused' : ''}`} aria-label="Service categories">
          {rings.map((ring, i) => (
            <li key={ring.label}>
              <button
                type="button"
                className={`orb-row ${sel === i ? 'is-sel' : ''} ${closed.has(i) ? 'is-full' : ''}`}
                style={{ '--c': rgbOf(ring.color) }}
                aria-pressed={pinned === i}
                onPointerEnter={(e) => { if (e.pointerType === 'mouse') show(i); }}
                onPointerLeave={(e) => { if (e.pointerType === 'mouse') show(pinned); }}
                onFocus={() => show(i)}
                onBlur={() => show(pinned)}
                onClick={() => pin(i)}
                onKeyDown={(e) => {
                  const d = { ArrowDown: 1, ArrowUp: -1 }[e.key];
                  if (!d) return;
                  e.preventDefault();
                  e.currentTarget.closest('ul').querySelectorAll('.orb-row')[(i + d + rings.length) % rings.length]?.focus();
                }}
              >
                <span className="orb-row-name"><i className="orb-dot" aria-hidden="true" />{ring.label}</span>
                <span className="orb-row-pct"><RollingNumber value={String(Math.round(ring.share * 100))} delay={300 + i * 90} /></span>
                <span className="orb-row-count"><RollingNumber value={ring.count.toLocaleString('en-IN')} delay={340 + i * 90} /> services</span>
                <span className="orb-row-badge" aria-hidden="true">All</span>
              </button>
            </li>
          ))}
          {!rings.length && <li className="orb-empty">No services in this view</li>}
        </ul>
      </div>
    </div>
  );
}
