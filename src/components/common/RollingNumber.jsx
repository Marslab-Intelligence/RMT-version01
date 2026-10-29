import React, { useEffect, useRef, useState } from 'react';
import './rollingNumber.css';

/*
 * RollingNumber — a figure whose digits are drums, the same roll as the subscription plan prices.
 *
 * Takes a number or any already-formatted text ("₹66,28,917", "92%", "14 days"). Each digit is a 0–9 strip repeated
 * three times; on first paint every drum spins up from 0, and on every change it rolls almost a full turn to the
 * new digit (down, then back up next time), so the machine shows even when a digit stays the same. Drums roll left
 * to right, staggered. Anything that is not text or a number (a React node) is rendered as-is. Screen readers get
 * the plain text.
 */
const STRIP = Array.from({ length: 30 }, (_, v) => v % 10);
const reduced = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

function Drum({ digit, version, delay }) {
  // turn 0 is where a new drum waits; changes alternate between the second and third turn of the strip
  const [turn, setTurn] = useState(() => (reduced() ? 10 : 0));
  const seen = useRef(version);
  useEffect(() => {
    if (turn === 0) {
      const id = requestAnimationFrame(() => requestAnimationFrame(() => setTurn(10)));
      return () => cancelAnimationFrame(id);
    }
    if (seen.current !== version) { seen.current = version; if (!reduced()) setTurn(t => (t === 10 ? 20 : 10)); }
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version]);
  const at = turn === 0 ? 0 : turn + digit;
  return (
    <span className="rn-drum">
      <span style={{ transform: `translateY(${-at * 1.15}em)`, transitionDelay: `${delay}ms` }}>
        {STRIP.map((v, k) => <i key={k}>{v}</i>)}
      </span>
    </span>
  );
}

export default function RollingNumber({ value, delay = 0, stagger = 90, className = '' }) {
  const text = typeof value === 'number' ? value.toLocaleString('en-IN') : value;
  const version = useRef({ text, n: 0 });
  if (version.current.text !== text) version.current = { text, n: version.current.n + 1 };
  if (typeof text !== 'string') return value ?? null;

  const chars = [...text];
  let d = 0;
  return (
    <span className={`rn ${className}`}>
      <span className="sr-only">{text}</span>
      <span className="rn-wheels" aria-hidden="true">
        {chars.map((ch, i) => {
          const key = chars.length - i;   // keyed from the right, so units stay units when the figure grows
          return ch >= '0' && ch <= '9'
            ? <Drum key={`d${key}`} digit={+ch} version={version.current.n} delay={delay + (d++) * stagger} />
            : <span key={`s${key}`} className="rn-sep">{ch}</span>;
        })}
      </span>
    </span>
  );
}

export { RollingNumber };
