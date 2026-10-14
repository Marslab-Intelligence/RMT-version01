import React, { useRef, useEffect } from 'react';

/**
 * Six single-digit boxes for an authenticator code. Supports typing, backspace, arrow keys and pasting a
 * whole code. Calls onChange(digits) on every edit and onComplete(digits) when all six are filled.
 */
export default function CodeInput({ value, onChange, onComplete, disabled = false, autoFocus = true, dark = true }) {
  const refs = useRef([]);
  const digits = String(value || '').replace(/\D/g, '').slice(0, 6).split('');

  useEffect(() => { if (autoFocus) refs.current[0]?.focus(); }, [autoFocus]);

  const set = (next) => {
    const clean = next.replace(/\D/g, '').slice(0, 6);
    onChange(clean);
    if (clean.length === 6) onComplete?.(clean);
  };

  const onKeyDown = (i, e) => {
    if (e.key === 'Backspace') {
      e.preventDefault();
      if (digits[i]) set(digits.slice(0, i).concat(digits.slice(i + 1)).join(''));
      else if (i > 0) { set(digits.slice(0, i - 1).concat(digits.slice(i)).join('')); refs.current[i - 1]?.focus(); }
    } else if (e.key === 'ArrowLeft' && i > 0) refs.current[i - 1]?.focus();
    else if (e.key === 'ArrowRight' && i < 5) refs.current[i + 1]?.focus();
  };

  const onInput = (i, e) => {
    const typed = e.target.value.replace(/\D/g, '');
    if (!typed) return;
    const next = digits.slice(0, i).concat(typed.split('')).concat(digits.slice(i + 1)).join('').slice(0, 6);
    set(next);
    refs.current[Math.min(i + typed.length, 5)]?.focus();
  };

  const onPaste = (e) => {
    const text = (e.clipboardData.getData('text') || '').replace(/\D/g, '');
    if (!text) return;
    e.preventDefault();
    set(text);
    refs.current[Math.min(text.length, 5)]?.focus();
  };

  return (
    <div className="flex justify-center gap-2" onPaste={onPaste}>
      {Array.from({ length: 6 }).map((_, i) => (
        <input
          key={i}
          ref={(el) => (refs.current[i] = el)}
          type="text"
          inputMode="numeric"
          autoComplete={i === 0 ? 'one-time-code' : 'off'}
          maxLength={6}
          disabled={disabled}
          value={digits[i] || ''}
          onChange={(e) => onInput(i, e)}
          onKeyDown={(e) => onKeyDown(i, e)}
          onFocus={(e) => e.target.select()}
          aria-label={`Digit ${i + 1}`}
          className={`w-11 h-13 sm:w-12 text-center text-xl font-mono font-bold rounded-xl border focus:outline-none focus:ring-2 focus:ring-purple-500/50 focus:border-purple-500/70 transition disabled:opacity-50 ${
            dark
              ? 'bg-black/60 border-zinc-700 text-white'
              : 'bg-white border-surface-300 text-surface-900'
          }`}
          style={{ height: 52 }}
        />
      ))}
    </div>
  );
}
