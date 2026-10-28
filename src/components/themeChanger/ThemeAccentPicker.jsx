import React, { useState, useEffect } from 'react';
import './themeChanger.css';

export const THEME_ACCENTS = [
  { id: 'indigo', name: 'Indigo Brand', c1: '#5b5bf0', c2: '#8a8aff', text: '#a5a5ff' },
  { id: 'violeta', name: 'Royal Violet', c1: '#8e51ea', c2: '#b875ff', text: '#c895ff' },
  { id: 'esmeralda', name: 'Emerald Mint', c1: '#129e72', c2: '#3dd4a0', text: '#5de0b5' },
  { id: 'ambar', name: 'Warm Amber', c1: '#d97a06', c2: '#fbbf24', text: '#fcd34d' },
  { id: 'rosa', name: 'Vibrant Rose', c1: '#d94685', c2: '#f472b6', text: '#f9a8d4' },
  { id: 'grafito', name: 'Cosmic Slate', c1: '#64748b', c2: '#94a3b8', text: '#cbd5e1' },
];

export const SINTONIA_ACCENTS = THEME_ACCENTS;

export default function ThemeAccentPicker({
  value: controlledValue,
  defaultValue = 'indigo',
  onChange,
  label = 'Accent Color',
  className = '',
}) {
  const [internalValue, setInternalValue] = useState(() => {
    try {
      return localStorage.getItem('theme_accent') || defaultValue;
    } catch {
      return defaultValue;
    }
  });
  const currentId = controlledValue !== undefined ? controlledValue : internalValue;

  const currentAccent = SINTONIA_ACCENTS.find((a) => a.id === currentId) || SINTONIA_ACCENTS[0];

  useEffect(() => {
    if (typeof document !== 'undefined' && currentAccent) {
      const root = document.documentElement;
      root.style.setProperty('--sn-acento', currentAccent.c1);
      root.style.setProperty('--sn-acento-2', currentAccent.c2);
      root.style.setProperty('--sn-acento-texto', currentAccent.text);
      root.style.setProperty('--accent-primary', currentAccent.c1);
      root.style.setProperty('--accent-primary-hover', currentAccent.c2);
    }
  }, [currentId]);

  const handleSelect = (accent) => {
    if (controlledValue === undefined) {
      setInternalValue(accent.id);
    }

    // Apply color variables directly to document/scene
    if (typeof document !== 'undefined') {
      const root = document.documentElement;
      root.style.setProperty('--sn-acento', accent.c1);
      root.style.setProperty('--sn-acento-2', accent.c2);
      root.style.setProperty('--sn-acento-texto', accent.text);
      root.style.setProperty('--accent-primary', accent.c1);
      root.style.setProperty('--accent-primary-hover', accent.c2);
      try {
        localStorage.setItem('theme_accent', accent.id);
      } catch (_) {}
    }

    if (onChange) {
      onChange(accent.id, accent);
    }
  };

  const handleKeyDown = (e, index) => {
    let nextIndex = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      nextIndex = (index + 1) % SINTONIA_ACCENTS.length;
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      nextIndex = (index - 1 + SINTONIA_ACCENTS.length) % SINTONIA_ACCENTS.length;
    }

    if (nextIndex !== null) {
      e.preventDefault();
      handleSelect(SINTONIA_ACCENTS[nextIndex]);
    }
  };

  return (
    <div className={`sn-bloque ${className}`}>
      {label && <label className="sn-t sn-t-bloque">{label}</label>}

      <div className="sn-acentos" role="radiogroup" aria-label={label}>
        {SINTONIA_ACCENTS.map((acc, idx) => {
          const isSelected = acc.id === currentId;
          return (
            <button
              key={acc.id}
              className="sn-ac"
              type="button"
              role="radio"
              aria-checked={isSelected}
              tabIndex={isSelected ? 0 : -1}
              aria-label={acc.name}
              data-ac={acc.id}
              style={{ '--c1': acc.c1, '--c2': acc.c2 }}
              onClick={() => handleSelect(acc)}
              onKeyDown={(e) => handleKeyDown(e, idx)}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="m6.5 12.6 3.7 3.7 7.3-7.8" pathLength="1" />
              </svg>
            </button>
          );
        })}
      </div>

      <p className="sn-nombre-ac" aria-live="polite">
        {currentAccent.name}
      </p>
    </div>
  );
}
