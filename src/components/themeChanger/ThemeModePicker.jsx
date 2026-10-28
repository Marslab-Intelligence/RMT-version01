import React, { useState } from 'react';
import { useTheme } from '../../context/ThemeContext';
import './themeChanger.css';

export const THEME_OPTIONS = [
  { id: 'claro', label: 'Light Mode', type: 'light' },
  { id: 'oscuro', label: 'Dark Mode', type: 'dark' },
  { id: 'auto', label: 'System Default', type: 'auto' },
];

export default function ThemeModePicker({
  value: controlledValue,
  defaultValue,
  onChange,
  label = 'Interface Theme',
  className = '',
  enableRipple = true,
}) {
  const themeContext = useTheme();
  const themeMode = themeContext?.themeMode;
  const setThemeMode = themeContext?.setThemeMode;

  // Map ThemeContext mode ('light' | 'dark' | 'system') to component id ('claro' | 'oscuro' | 'auto')
  const systemThemeId = themeMode === 'light' ? 'claro' : themeMode === 'dark' ? 'oscuro' : 'auto';

  const [internalValue, setInternalValue] = useState(defaultValue || systemThemeId);
  const currentTheme = controlledValue !== undefined ? controlledValue : (themeMode ? systemThemeId : internalValue);

  const handleSelect = (themeId, event) => {
    if (controlledValue === undefined) {
      setInternalValue(themeId);
    }

    if (enableRipple && event && typeof document !== 'undefined') {
      const root = document.querySelector('.sn-escena') || document.documentElement;
      const rect = root.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;
      const R = Math.hypot(Math.max(x, rect.width - x), Math.max(y, rect.height - y)) + 20;

      // Apply ripple effect using CSS mask or clip-path if Web Animations API is available
      if (root.animate) {
        root.animate(
          [
            { clipPath: `circle(0px at ${x}px ${y}px)` },
            { clipPath: `circle(${R}px at ${x}px ${y}px)` },
          ],
          {
            duration: 550,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          }
        );
      }
    }

    // Sync with global ThemeContext
    if (setThemeMode) {
      const mode = themeId === 'claro' ? 'light' : themeId === 'oscuro' ? 'dark' : 'system';
      setThemeMode(mode);
    }

    // Apply data-tema to document for component styling
    if (typeof document !== 'undefined') {
      const resolved = themeId === 'auto'
        ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'oscuro' : 'claro')
        : themeId;

      document.documentElement.dataset.tema = resolved;
    }

    if (onChange) {
      onChange(themeId);
    }
  };

  const handleKeyDown = (e, index) => {
    let nextIndex = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      nextIndex = (index + 1) % THEME_OPTIONS.length;
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      nextIndex = (index - 1 + THEME_OPTIONS.length) % THEME_OPTIONS.length;
    }

    if (nextIndex !== null) {
      e.preventDefault();
      handleSelect(THEME_OPTIONS[nextIndex].id, null);
    }
  };

  return (
    <div className={`sn-bloque ${className}`}>
      {label && <label className="sn-t sn-t-bloque">{label}</label>}

      <div className="sn-temas" role="radiogroup" aria-label={label}>
        {THEME_OPTIONS.map((t, idx) => {
          const isSelected = t.id === currentTheme;
          return (
            <button
              key={t.id}
              className="sn-tema"
              type="button"
              role="radio"
              aria-checked={isSelected}
              tabIndex={isSelected ? 0 : -1}
              data-t={t.id}
              onClick={(e) => handleSelect(t.id, e)}
              onKeyDown={(e) => handleKeyDown(e, idx)}
            >
              {/* Miniature Window Preview */}
              <div className={`sn-mini sn-mini-${t.id}`} aria-hidden="true">
                <i />
                <i />
                <i />
                <i />
                <i />
              </div>
              <span className="sn-tema-t">
                {t.label}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
