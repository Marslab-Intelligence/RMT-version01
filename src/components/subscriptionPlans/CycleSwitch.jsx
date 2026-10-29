import React, { useLayoutEffect, useRef } from 'react';

/*
 * CycleSwitch — the Monthly / Yearly toggle.
 * The thumb is a copy of the labels in reverse colours, clipped to a pill shape. Its two edges are two springs:
 * the leading edge is stiff and quick, the trailing one softer, so while it travels the pill stretches and the
 * text under it flips colour exactly where it passes.
 */
const reduced = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export function CycleSwitch({ value, onChange, savePct }) {
  const trackRef = useRef(null), thumbRef = useRef(null), btnRefs = useRef({});
  const edges = useRef({ l: { x: 0, v: 0, t: 0 }, r: { x: 0, v: 0, t: 0 }, raf: 0, ready: false });

  const paint = () => {
    const e = edges.current, th = thumbRef.current;
    if (!th) return;
    th.style.setProperty('--sp-l', `${e.l.x.toFixed(2)}px`);
    th.style.setProperty('--sp-r', `${e.r.x.toFixed(2)}px`);
  };
  const aim = (snap) => {
    const e = edges.current, track = trackRef.current, btn = btnRefs.current[value];
    if (!track || !btn) return;
    const w = track.clientWidth - 10;
    e.l.t = btn.offsetLeft - 5;
    e.r.t = w - (btn.offsetLeft - 5 + btn.offsetWidth);
    if (snap || reduced()) { e.l.x = e.l.t; e.r.x = e.r.t; e.l.v = e.r.v = 0; paint(); return; }
    cancelAnimationFrame(e.raf);
    let last = 0;
    const frame = (ms) => {
      const dt = Math.min(0.05, last ? (ms - last) / 1000 : 1 / 60);
      last = ms;
      let moving = false;
      ['l', 'r'].forEach(k => {
        const s = e[k];
        // the edge moving away from where the pill was leads
        const leading = (k === 'l') === (s.t < s.x);
        const stiff = leading ? 520 : 170, damp = leading ? 40 : 21;
        s.v += ((s.t - s.x) * stiff - s.v * damp) * dt;
        s.x += s.v * dt;
        if (Math.abs(s.t - s.x) > 0.1 || Math.abs(s.v) > 0.5) moving = true; else { s.x = s.t; s.v = 0; }
      });
      paint();
      if (moving) e.raf = requestAnimationFrame(frame);
    };
    e.raf = requestAnimationFrame(frame);
  };

  useLayoutEffect(() => {
    aim(!edges.current.ready);
    edges.current.ready = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  useLayoutEffect(() => {
    const ro = new ResizeObserver(() => aim(true));
    ro.observe(trackRef.current);
    document.fonts?.ready?.then(() => aim(true));
    return () => { ro.disconnect(); cancelAnimationFrame(edges.current.raf); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const options = [['monthly', 'Monthly'], ['yearly', 'Yearly']];
  const label = (k, text) => (<>{text}{k === 'yearly' && savePct > 0 && <em>−{savePct}%</em>}</>);
  return (
    <div
      ref={trackRef}
      className="sp-cycle"
      role="radiogroup"
      aria-label="Billing cycle"
      onKeyDown={(e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        const next = value === 'monthly' ? 'yearly' : 'monthly';
        onChange?.(next);
        btnRefs.current[next]?.focus();
      }}
    >
      {options.map(([k, text]) => (
        <button key={k} ref={el => { btnRefs.current[k] = el; }} type="button" role="radio" aria-checked={value === k} tabIndex={value === k ? 0 : -1} onClick={() => onChange?.(k)}>
          {label(k, text)}
        </button>
      ))}
      {/* the thumb: the labels again in reverse, cut to the pill; where it passes the text flips exactly */}
      <span ref={thumbRef} className="sp-thumb" aria-hidden="true">
        {options.map(([k, text]) => <span key={k}>{label(k, text)}</span>)}
      </span>
    </div>
  );
}

export default CycleSwitch;
