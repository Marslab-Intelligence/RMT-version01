import React, { useState } from 'react';
import './themeChanger.css';
import { THEME_ACCENTS, DEFAULT_ACCENT, applyAccent, getSavedAccent } from './themeApply';

export { THEME_ACCENTS };
export const SINTONIA_ACCENTS = THEME_ACCENTS;

export default function ThemeAccentPicker({
  value: controlledValue,
  defaultValue = DEFAULT_ACCENT,
  onChange,
  label = 'Accent Color',
  className = '',
}) {
  const [internalValue, setInternalValue] = useState(() => getSavedAccent() || defaultValue);
  const currentId = controlledValue !== undefined ? controlledValue : internalValue;

  const currentAccent = SINTONIA_ACCENTS.find((a) => a.id === currentId) || SINTONIA_ACCENTS[0];

  const handleSelect = (accent) => {
    if (controlledValue === undefined) {
      setInternalValue(accent.id);
    }

    applyAccent(accent.id);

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
