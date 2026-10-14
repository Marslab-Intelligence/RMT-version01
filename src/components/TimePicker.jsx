import React, { useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Clock } from 'lucide-react';

/**
 * Clock-face time picker in the app's own style (replaces the browser's native time input).
 * value / onChange use 24-hour "HH:MM" strings.
 */
const CENTER = 100;
const RADIUS = 76;

const pad = (n) => String(n).padStart(2, '0');

function parse(value) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(value || '');
  const h24 = m ? Math.min(23, parseInt(m[1], 10)) : 9;
  const min = m ? Math.min(59, parseInt(m[2], 10)) : 0;
  return { h24, min, pm: h24 >= 12, h12: h24 % 12 === 0 ? 12 : h24 % 12 };
}

export default function TimePicker({ value, onChange, disabled = false, className = '' }) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState('hour'); // 'hour' | 'minute'
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const triggerRef = useRef(null);
  const menuRef = useRef(null);

  const { h12, min, pm } = parse(value);

  const emit = useCallback((nextH12, nextMin, nextPm) => {
    const h24 = (nextH12 % 12) + (nextPm ? 12 : 0);
    onChange?.(`${pad(h24)}:${pad(nextMin)}`);
  }, [onChange]);

  const updatePosition = useCallback(() => {
    const r = triggerRef.current?.getBoundingClientRect();
    if (!r) return;
    const width = 264;
    const height = 380;
    const left = Math.max(8, Math.min(window.innerWidth - width - 8, r.left));
    const top = r.bottom + 6 + height > window.innerHeight ? Math.max(8, r.top - height - 6) : r.bottom + 6;
    setPos({ top, left });
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    updatePosition();
    const onDown = (e) => {
      if (menuRef.current?.contains(e.target) || triggerRef.current?.contains(e.target)) return;
      setOpen(false);
    };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open, updatePosition]);

  const items = mode === 'hour'
    ? Array.from({ length: 12 }, (_, i) => ({ label: String(i + 1), val: i + 1, angle: ((i + 1) % 12) * 30 }))
    : Array.from({ length: 12 }, (_, i) => ({ label: pad(i * 5), val: i * 5, angle: i * 30 }));

  const selected = mode === 'hour' ? h12 : min;
  const handAngle = mode === 'hour' ? (h12 % 12) * 30 : min * 6;
  const rad = ((handAngle - 90) * Math.PI) / 180;
  const hx = CENTER + RADIUS * Math.cos(rad);
  const hy = CENTER + RADIUS * Math.sin(rad);

  const pick = (item) => {
    if (mode === 'hour') {
      emit(item.val, min, pm);
      setMode('minute');
    } else {
      emit(h12, item.val, pm);
    }
  };

  const label = `${pad(h12)}:${pad(min)} ${pm ? 'PM' : 'AM'}`;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={() => { setMode('hour'); setOpen((o) => !o); }}
        className={`dropdown-btn-glass !flex !flex-row items-center justify-between gap-3 px-3.5 py-2 rounded-xl text-sm font-mono font-semibold ${
          open ? 'ring-2 ring-purple-500/60' : ''
        } ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'} ${className}`}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <span className="text-slate-800 dark:text-surface-100">{label}</span>
        <Clock className="w-4 h-4 text-purple-600 dark:text-purple-400" />
      </button>

      {open && createPortal(
        <div
          ref={menuRef}
          role="dialog"
          aria-label="Choose a time"
          style={{ position: 'fixed', top: pos.top, left: pos.left, width: 264, zIndex: 999999 }}
          className="dropdown-menu-glass p-4 animate-in fade-in zoom-in-95 duration-150"
          onMouseDown={(e) => e.stopPropagation()}
        >
          {/* Digital readout: click hours / minutes to switch the dial */}
          <div className="flex items-center justify-center gap-1 mb-3 select-none">
            <button
              type="button"
              onClick={() => setMode('hour')}
              className={`px-2.5 py-1 rounded-xl text-3xl font-bold font-mono transition ${mode === 'hour' ? 'bg-purple-600/15 text-purple-700 dark:text-purple-300' : 'text-slate-500 dark:text-slate-400 hover:bg-purple-500/10'}`}
            >
              {pad(h12)}
            </button>
            <span className="text-3xl font-bold text-slate-400">:</span>
            <button
              type="button"
              onClick={() => setMode('minute')}
              className={`px-2.5 py-1 rounded-xl text-3xl font-bold font-mono transition ${mode === 'minute' ? 'bg-purple-600/15 text-purple-700 dark:text-purple-300' : 'text-slate-500 dark:text-slate-400 hover:bg-purple-500/10'}`}
            >
              {pad(min)}
            </button>
            <div className="ml-2 flex flex-col gap-1">
              {['AM', 'PM'].map((p) => {
                const active = (p === 'PM') === pm;
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => emit(h12, min, p === 'PM')}
                    className={`px-2 py-0.5 rounded-lg text-[11px] font-bold transition ${active ? 'bg-purple-600 text-white' : 'text-slate-500 dark:text-slate-400 hover:bg-purple-500/10'}`}
                  >
                    {p}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Clock face */}
          <svg viewBox="0 0 200 200" className="w-full select-none">
            <circle cx={CENTER} cy={CENTER} r="96" className="fill-purple-500/5 stroke-purple-500/20" strokeWidth="1" />
            <line x1={CENTER} y1={CENTER} x2={hx} y2={hy} className="stroke-purple-600" strokeWidth="2" />
            <circle cx={CENTER} cy={CENTER} r="3.5" className="fill-purple-600" />
            {items.map((item) => {
              const a = ((item.angle - 90) * Math.PI) / 180;
              const x = CENTER + RADIUS * Math.cos(a);
              const y = CENTER + RADIUS * Math.sin(a);
              const isSel = item.val === selected;
              return (
                <g key={item.label} onClick={() => pick(item)} className="cursor-pointer">
                  <circle cx={x} cy={y} r="16" className={isSel ? 'fill-purple-600' : 'fill-transparent hover:fill-purple-500/15'} />
                  <text x={x} y={y + 4.5} textAnchor="middle" fontSize="13" fontWeight="600" className={isSel ? 'fill-white' : 'fill-slate-700 dark:fill-slate-200'}>
                    {item.label}
                  </text>
                </g>
              );
            })}
          </svg>

          {/* Fine minute control + done */}
          <div className="flex items-center justify-between mt-3">
            <div className="flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
              <span>Minute</span>
              <button type="button" onClick={() => emit(h12, (min + 59) % 60, pm)} className="w-6 h-6 rounded-lg hover:bg-purple-500/10 font-bold">−</button>
              <button type="button" onClick={() => emit(h12, (min + 1) % 60, pm)} className="w-6 h-6 rounded-lg hover:bg-purple-500/10 font-bold">+</button>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="px-4 py-1.5 rounded-xl text-xs font-bold bg-purple-600 hover:bg-purple-700 text-white cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
