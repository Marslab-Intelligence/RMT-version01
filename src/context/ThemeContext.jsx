import React, { createContext, useContext, useLayoutEffect, useState, useCallback } from 'react';

const ThemeContext = createContext(null);

function readInitialTheme() {
  if (typeof document === 'undefined') return false;
  try {
    return (
      localStorage.theme === 'dark' ||
      (!('theme' in localStorage) && window.matchMedia('(prefers-color-scheme: dark)').matches)
    );
  } catch {
    return document.documentElement.classList.contains('dark');
  }
}

function applyThemeClass(isDark) {
  const root = document.documentElement;
  if (isDark) {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
}

/**
 * Single source of truth for light/dark theme, shared by every layout
 * (Layout, CeoLayout) and any component that needs to read or toggle it.
 *
 * The `.dark` class on <html> is applied synchronously in useLayoutEffect —
 * before the browser paints — so the DOM class and this state are always in
 * lockstep. Previously each layout kept its own local `isDarkMode` state and
 * mutated `classList`/`localStorage` independently, which let Tailwind's
 * CSS-driven `dark:` styles (instant) drift out of sync with React-state-driven
 * inline styles (delayed by a render) by a frame or more — the visible
 * flicker/washed-out frame on toggle.
 */
export function ThemeProvider({ children }) {
  const [isDarkMode, setIsDarkMode] = useState(readInitialTheme);

  // useLayoutEffect (not useEffect) so the class is set before paint —
  // both on mount and on every toggle — eliminating any flash of the
  // previous theme.
  useLayoutEffect(() => {
    applyThemeClass(isDarkMode);
    try {
      localStorage.theme = isDarkMode ? 'dark' : 'light';
    } catch {
      // ignore storage errors (private browsing, quota, etc.)
    }
  }, [isDarkMode]);

  const toggleTheme = useCallback(() => {
    setIsDarkMode((prev) => {
      const next = !prev;
      const apply = () => applyThemeClass(next);
      // Use the View Transitions API for a native cross-fade when available;
      // the class is still applied synchronously by the effect above either way.
      if (typeof document.startViewTransition === 'function') {
        const transition = document.startViewTransition(apply);
        // A transition started while a previous one is still running (e.g.
        // rapid double-clicks, or our own regression test's back-to-back
        // toggles) gets skipped by the browser, which rejects `ready`/
        // `finished` with an AbortError. That's expected/benign — swallow
        // it so it doesn't surface as an unhandled rejection / page error.
        transition.ready?.catch(() => {});
        transition.finished?.catch(() => {});
        transition.updateCallbackDone?.catch(() => {});
      }
      return next;
    });
  }, []);

  const setTheme = useCallback((next) => {
    setIsDarkMode(Boolean(next));
  }, []);

  return (
    <ThemeContext.Provider value={{ isDarkMode, toggleTheme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return ctx;
}
