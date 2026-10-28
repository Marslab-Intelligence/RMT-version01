import React, { useLayoutEffect, useRef } from 'react';
import { springEasing } from '../../lib/useTableMotion';

/*
 * RollingFigure — a figure whose digits roll like an odometer when it changes.
 *
 * Takes any already-formatted text ("₹66,28,917", "20 Services", "100%"): each digit is a 0–9 strip that springs
 * to its new value, staggered left to right; everything else stays put. When the figure changes length, the
 * new strips start from the digits that were there, aligned to the right. Screen readers get the plain text.
 */

const STRIP = '<b>0</b><b>1</b><b>2</b><b>3</b><b>4</b><b>5</b><b>6</b><b>7</b><b>8</b><b>9</b>';
const reduced = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
// the spring every strip rolls on (a CSS linear() curve), set once for the page
if (typeof document !== 'undefined') document.documentElement.style.setProperty('--orb-roll', springEasing(170, 17));

function createRoller(root) {
  const plain = document.createElement('span');
  const wheels = document.createElement('span');
  plain.className = 'sr-only';
  wheels.className = 'orb-wheels';
  wheels.setAttribute('aria-hidden', 'true');
  root.append(plain, wheels);
  let shape = null, strips = [], previous = '';

  function build(text, startFrom) {
    wheels.textContent = '';
    strips = [];
    const n = text.replace(/\D/g, '').length;
    for (const ch of text) {
      const cell = document.createElement('span');
      if (ch >= '0' && ch <= '9') {
        cell.className = 'orb-digit';
        const strip = document.createElement('span');
        strip.className = 'orb-strip';
        strip.innerHTML = STRIP;
        strip.style.setProperty('--d', startFrom[startFrom.length - (n - strips.length)] || '0');
        cell.appendChild(strip);
        strips.push(strip);
      } else {
        cell.className = 'orb-sep';
        cell.textContent = ch;
      }
      wheels.appendChild(cell);
    }
  }

  function set(text, delay = 0, instant = false) {
    const nextShape = text.replace(/\d/g, '#');
    plain.textContent = text;
    if (nextShape !== shape) { build(text, previous); shape = nextShape; void wheels.offsetWidth; }
    const digits = text.replace(/\D/g, '');
    strips.forEach((strip, k) => {
      if (instant) strip.style.transition = 'none';
      strip.style.transitionDelay = instant ? '0s' : `${delay + k * 40}ms`;
      strip.style.setProperty('--d', digits[k]);
    });
    if (instant) { void wheels.offsetWidth; strips.forEach(s => { s.style.transition = ''; }); }
    previous = digits;
  }

  return { set };
}

export default function RollingFigure({ value, delay = 0, className = '' }) {
  const ref = useRef(null);
  const roller = useRef(null);
  const first = useRef(true);
  const text = String(value ?? '');

  useLayoutEffect(() => {
    if (!roller.current) roller.current = createRoller(ref.current);
    if (first.current) {
      first.current = false;
      // the first figure rolls up from zero
      roller.current.set(text.replace(/\d/g, '0'), 0, true);
      if (reduced()) { roller.current.set(text, 0, true); return undefined; }
      const id = requestAnimationFrame(() => roller.current.set(text, delay));
      return () => cancelAnimationFrame(id);
    }
    roller.current.set(text, delay, reduced());
    return undefined;
  }, [text, delay]);

  return <span ref={ref} className={`orb-figure ${className}`} />;
}
