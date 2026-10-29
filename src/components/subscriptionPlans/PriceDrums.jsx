import React, { useEffect, useState } from 'react';

/*
 * PriceDrums — a price whose digits are drums.
 * Each digit is a 0–9 strip repeated three times: monthly reads on the second turn and yearly on the third, so a
 * change always rolls almost a full turn (down going to yearly, up coming back) and the machine shows even when a
 * digit stays the same. Drums roll left to right and card by card, staggered. Positions that only one of the two
 * prices has (a longer number, an extra comma) fold away.
 */
const STRIP = Array.from({ length: 30 }, (_, v) => v % 10);
const fmt = (n) => Math.round(Number(n) || 0).toLocaleString('en-IN');

export function PriceDrums({ monthly, yearly, cycle, index = 0, currency = '₹' }) {
  const [still, setStill] = useState(true);   // the first paint is already in place, without rolling
  useEffect(() => {
    const id = requestAnimationFrame(() => requestAnimationFrame(() => setStill(false)));
    return () => cancelAnimationFrame(id);
  }, []);

  const m = fmt(monthly), a = fmt(yearly);
  const len = Math.max(m.length, a.length);
  const pm = m.padStart(len, ' '), pa = a.padStart(len, ' ');
  const shown = cycle === 'yearly' ? pa : pm;
  const turn = cycle === 'yearly' ? 20 : 10;

  const cells = [];
  for (let i = 0; i < len; i++) {
    const cm = pm[i], ca = pa[i], cur = shown[i];
    if (/\d/.test(cm) || /\d/.test(ca)) {
      const d = /\d/.test(cur) ? +cur : 0;
      cells.push(
        <span key={`d${i}`} className={`sp-drum ${/\d/.test(cur) ? '' : 'is-empty'}`} aria-hidden="true">
          <span style={{ transform: `translateY(${-(turn + d)}em)`, '--sp-delay': `${index * 80 + i * 110}ms` }}>
            {STRIP.map((v, k) => <i key={k}>{v}</i>)}
          </span>
        </span>
      );
    }
    if (cm === ',' || ca === ',') cells.push(<span key={`c${i}`} className={`sp-comma ${cur === ',' ? '' : 'is-empty'}`} aria-hidden="true">,</span>);
  }
  return (
    <b className={`sp-drums ${still ? 'is-still' : ''}`} aria-label={`${currency}${shown.trim()} per month`}>
      <span className="sp-sign" aria-hidden="true">{currency}</span>
      {cells}
    </b>
  );
}

export default PriceDrums;
