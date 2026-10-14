import React, { createContext, useContext, useLayoutEffect, useState, useCallback, useEffect } from 'react';

const ThemeContext = createContext(null);

function readInitialThemeMode() {
  if (typeof window === 'undefined') return 'system';
  try {
    const saved = localStorage.getItem('theme_mode');
    if (saved === 'light' || saved === 'dark' || saved === 'system') {
      return saved;
    }
    if (localStorage.theme === 'dark') return 'dark';
    if (localStorage.theme === 'light') return 'light';
    return 'system';
  } catch {
    return 'system';
  }
}

function resolveSystemDark() {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  } catch {
    return false;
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
 * Single source of truth for light / dark / system theme, shared across all layouts
 * and components.
 */
export function ThemeProvider({ children }) {
  const [themeMode, setThemeModeState] = useState(readInitialThemeMode);
  const [systemIsDark, setSystemIsDark] = useState(resolveSystemDark);

  // Synchronously listen to OS color scheme changes in real time
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = (e) => {
      setSystemIsDark(e.matches);
    };

    if (mediaQuery.addEventListener) {
      mediaQuery.addEventListener('change', handleChange);
      return () => mediaQuery.removeEventListener('change', handleChange);
    } else if (mediaQuery.addListener) {
      mediaQuery.addListener(handleChange);
      return () => mediaQuery.removeListener(handleChange);
    }
  }, []);

  // Compute active dark mode based on themeMode
  const isDarkMode = themeMode === 'system' ? systemIsDark : themeMode === 'dark';

  useLayoutEffect(() => {
    applyThemeClass(isDarkMode);
    try {
      localStorage.theme = isDarkMode ? 'dark' : 'light';
      localStorage.setItem('theme_mode', themeMode);
    } catch {
      // ignore storage errors
    }
  }, [isDarkMode, themeMode]);

  const setThemeMode = useCallback((target) => {
    const apply = () => {
      setThemeModeState((prev) => {
        const nextMode = typeof target === 'function' ? target(prev) : target;
        const validMode = (nextMode === 'dark' || nextMode === 'light' || nextMode === 'system') ? nextMode : 'system';
        try {
          localStorage.setItem('theme_mode', validMode);
        } catch {}
        return validMode;
      });
    };

    if (typeof document !== 'undefined' && typeof document.startViewTransition === 'function') {
      const transition = document.startViewTransition(apply);
      transition.ready?.catch(() => {});
      transition.finished?.catch(() => {});
      transition.updateCallbackDone?.catch(() => {});
    } else {
      apply();
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeMode((prev) => {
      const currentDark = prev === 'system' ? resolveSystemDark() : prev === 'dark';
      return currentDark ? 'light' : 'dark';
    });
  }, [setThemeMode]);

  const setTheme = useCallback((next) => {
    if (next === 'system' || next === 'light' || next === 'dark') {
      setThemeMode(next);
    } else {
      setThemeMode(next ? 'dark' : 'light');
    }
  }, [setThemeMode]);

  return (
    <ThemeContext.Provider value={{ isDarkMode, themeMode, setThemeMode, toggleTheme, setTheme, systemIsDark }}>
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
