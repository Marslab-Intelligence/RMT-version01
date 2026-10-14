import React, { createContext, useContext, useState, useEffect } from 'react';
import { useTheme } from './ThemeContext';

export const MASTER_THEMES = {
  marslab: {
    id: 'marslab',
    name: 'MarsLab Crimson',
    gradient: 'from-red-600 via-rose-600 to-red-700',
    primary: 'from-red-600 to-rose-700',
    primaryHover: 'hover:from-red-500 hover:to-rose-600',
    activeTab: 'bg-gradient-to-r from-red-600 to-rose-600 text-white shadow-lg shadow-red-600/30',
    activeBadge: 'bg-red-950/80 text-red-200 border border-red-500/40',
    badge: 'bg-red-500/15 text-red-600 dark:text-red-400 border border-red-500/30',
    icon: 'text-red-600 dark:text-red-400',
    text: 'text-red-600 dark:text-red-400',
    textHover: 'hover:text-red-700 dark:hover:text-red-300',
    ring: 'focus:border-red-500 focus:ring-1 focus:ring-red-500/30',
    button: 'bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-500 hover:to-rose-500 text-white shadow-md shadow-red-600/25',
    buttonSecondary: 'bg-red-500/15 hover:bg-red-500/25 text-red-700 dark:text-red-300 border border-red-500/30',
    dot: 'bg-gradient-to-r from-red-500 to-red-700',
    glow: 'shadow-red-500/25',
  },
  obsidian: {
    id: 'obsidian',
    name: 'MarsLab Obsidian',
    gradient: 'from-zinc-950 via-zinc-900 to-red-950',
    primary: 'from-zinc-900 to-red-900',
    primaryHover: 'hover:from-zinc-800 hover:to-red-800',
    activeTab: 'bg-zinc-950 dark:bg-red-600 text-white shadow-lg shadow-black/40 border border-zinc-800 dark:border-red-500/40',
    activeBadge: 'bg-black text-red-400 border border-red-900/60',
    badge: 'bg-zinc-900/80 text-zinc-100 dark:bg-zinc-900 dark:text-red-400 border border-zinc-800 dark:border-red-900/50',
    icon: 'text-zinc-900 dark:text-red-500',
    text: 'text-zinc-900 dark:text-red-400',
    textHover: 'hover:text-red-600 dark:hover:text-red-300',
    ring: 'focus:border-zinc-900 focus:ring-1 focus:ring-zinc-900/30',
    button: 'bg-zinc-950 hover:bg-zinc-900 text-white shadow-md shadow-black/30',
    buttonSecondary: 'bg-zinc-100 hover:bg-zinc-200 text-zinc-900 dark:bg-zinc-900 dark:hover:bg-zinc-800 dark:text-zinc-100 border border-zinc-200 dark:border-zinc-800',
    dot: 'bg-gradient-to-r from-black via-zinc-800 to-red-600',
    glow: 'shadow-zinc-900/30',
  },
  crimson_white: {
    id: 'crimson_white',
    name: 'Crimson & White',
    gradient: 'from-red-600 via-rose-500 to-red-500',
    primary: 'from-red-600 to-rose-600',
    primaryHover: 'hover:from-red-500 hover:to-rose-500',
    activeTab: 'bg-gradient-to-r from-red-600 to-rose-600 text-white shadow-lg shadow-red-600/30',
    activeBadge: 'bg-white/90 text-red-700 dark:bg-zinc-950 dark:text-red-300 border border-red-300 dark:border-red-500/40',
    badge: 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300 border border-red-200 dark:border-red-800/40',
    icon: 'text-red-600 dark:text-red-400',
    text: 'text-red-600 dark:text-red-400',
    textHover: 'hover:text-red-700 dark:hover:text-red-300',
    ring: 'focus:border-red-600 focus:ring-1 focus:ring-red-600/30',
    button: 'bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-500 hover:to-rose-500 text-white shadow-md shadow-red-600/25',
    buttonSecondary: 'bg-red-50 hover:bg-red-100 text-red-700 dark:bg-red-950/30 dark:hover:bg-red-900/40 dark:text-red-300 border border-red-200 dark:border-red-800/40',
    dot: 'bg-gradient-to-r from-red-600 to-white',
    glow: 'shadow-red-600/20',
  },
  cyan: {
    id: 'cyan',
    name: 'Electric Ocean',
    gradient: 'from-cyan-500 via-sky-500 to-blue-600',
    primary: 'from-cyan-500 to-blue-600',
    primaryHover: 'hover:from-cyan-400 hover:to-blue-500',
    activeTab: 'bg-gradient-to-r from-cyan-600 to-blue-600 text-white shadow-lg shadow-cyan-500/25',
    activeBadge: 'bg-cyan-950/80 text-cyan-200 border border-cyan-400/30',
    badge: 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border-cyan-500/30',
    icon: 'text-cyan-600 dark:text-cyan-400',
    text: 'text-cyan-600 dark:text-cyan-400',
    textHover: 'hover:text-cyan-700 dark:hover:text-cyan-300',
    ring: 'focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500/30',
    button: 'bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 text-white shadow-md shadow-cyan-600/25',
    buttonSecondary: 'bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-700 dark:text-cyan-300 border border-cyan-500/30',
    dot: 'bg-gradient-to-r from-cyan-400 to-blue-600',
    glow: 'shadow-cyan-500/20',
  },
  emerald: {
    id: 'emerald',
    name: 'Cyber Emerald',
    gradient: 'from-emerald-500 via-teal-500 to-emerald-600',
    primary: 'from-emerald-500 to-teal-600',
    primaryHover: 'hover:from-emerald-400 hover:to-teal-500',
    activeTab: 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-lg shadow-emerald-500/25',
    activeBadge: 'bg-emerald-900/60 text-emerald-200 border border-emerald-400/30',
    badge: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
    icon: 'text-emerald-600 dark:text-emerald-400',
    text: 'text-emerald-600 dark:text-emerald-400',
    textHover: 'hover:text-emerald-700 dark:hover:text-emerald-300',
    ring: 'focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500/30',
    button: 'bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white shadow-md shadow-emerald-600/25',
    buttonSecondary: 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30',
    dot: 'bg-gradient-to-r from-emerald-400 to-teal-600',
    glow: 'shadow-emerald-500/20',
  },
};

const MasterThemeContext = createContext(null);

export function MasterThemeProvider({ children }) {
  const { isDarkMode, toggleTheme, setTheme } = useTheme();
  const [themeKey, setThemeKeyState] = useState(() => {
    try {
      const stored = localStorage.getItem('master_accent_theme');
      if (stored && MASTER_THEMES[stored] && stored !== 'cyan') return stored;
      return 'marslab';
    } catch {
      return 'marslab';
    }
  });

  const setThemeKey = (key) => {
    if (MASTER_THEMES[key]) {
      setThemeKeyState(key);
      try {
        localStorage.setItem('master_accent_theme', key);
      } catch {
        // ignore storage error
      }
    }
  };

  const currentTheme = MASTER_THEMES[themeKey] || MASTER_THEMES.marslab;

  return (
    <MasterThemeContext.Provider
      value={{
        themeKey,
        setThemeKey,
        theme: currentTheme,
        themes: MASTER_THEMES,
        isDarkMode,
        toggleTheme,
        setTheme,
      }}
    >
      {children}
    </MasterThemeContext.Provider>
  );
}

export function useMasterTheme() {
  const ctx = useContext(MasterThemeContext);
  if (!ctx) {
    // Return fallback if used outside provider
    return {
      themeKey: 'marslab',
      setThemeKey: () => {},
      theme: MASTER_THEMES.marslab,
      themes: MASTER_THEMES,
      isDarkMode: true,
      toggleTheme: () => {},
      setTheme: () => {},
    };
  }
  return ctx;
}
