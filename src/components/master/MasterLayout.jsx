import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useMasterTheme } from '../../context/MasterThemeContext';
import MasterSettings from './MasterSettings';
import {
  LogOut,
  Sun,
  Moon,
  Settings,
} from 'lucide-react';

export default function MasterLayout({ children, activeTab, setActiveTab }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { isDarkMode, toggleTheme } = useMasterTheme();
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  const handleOpenSettings = () => {
    if (setActiveTab) {
      setActiveTab('settings');
    } else {
      setIsSettingsOpen(true);
    }
  };

  return (
    <div className="master-console-container min-h-screen bg-white text-zinc-900 dark:bg-[var(--app-bg)] dark:text-zinc-100 flex flex-col font-sans transition-colors duration-200">
      {/* Top Platform Master Navigation */}
      <header className="sticky top-0 z-40 bg-white/95 dark:bg-[color-mix(in_srgb,var(--app-bg)_95%,transparent)] backdrop-blur-xl border-b border-zinc-200/80 dark:border-zinc-800/80 px-4 sm:px-6 lg:px-8 py-2.5 flex flex-wrap gap-3 items-center justify-between transition-colors duration-200 shadow-2xs">
        {/* Brand & MarsLab Identity */}
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2.5 sm:gap-3.5">
            {/* Dynamic MarsLab Brand Logo */}
            <div
              onClick={() => navigate('/master/dashboard')}
              className="flex items-center justify-center cursor-pointer group py-0.5"
              title="MarsLab Platform — Master Console"
            >
              <img
                src={isDarkMode ? '/Marslab_RName_Alpha_BG-6.png' : '/Marslab_RName_Alpha_BG.png'}
                alt="MarsLab"
                className="h-10 sm:h-12 md:h-13 w-auto max-w-[180px] sm:max-w-[230px] object-contain transition-transform duration-200 group-hover:scale-102"
              />
            </div>

            <div className="hidden sm:block h-8 w-px bg-zinc-200 dark:bg-zinc-800" />

            <div>
              <div className="flex items-center gap-2">
                <span className="font-extrabold tracking-tight text-zinc-900 dark:text-white text-sm sm:text-base">
                  Master Console
                </span>
                <span className="text-[10px] uppercase font-black px-2 py-0.5 rounded-full bg-red-500/15 text-red-600 dark:text-red-400 border border-red-500/30 tracking-wider flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-red-600 animate-pulse"></span>
                  Live
                </span>
              </div>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 font-medium hidden md:block">
                Enterprise Multi-Tenant Infrastructure & Control Center
              </p>
            </div>
          </div>
        </div>

        {/* Right Section: Elevated Executive Toolbar */}
        <div className="flex items-center gap-2 sm:gap-3">
          {/* Executive Theme Control */}
          <div className="flex items-center bg-zinc-100/90 dark:bg-zinc-900/90 p-1 rounded-2xl border border-zinc-200/90 dark:border-zinc-800 shadow-2xs backdrop-blur-md">
            {/* Theme Toggle (Light / Dark) */}
            <button
              type="button"
              onClick={toggleTheme}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold text-zinc-700 hover:text-zinc-950 hover:bg-white dark:text-zinc-300 dark:hover:text-white dark:hover:bg-zinc-800/90 transition-all cursor-pointer active:scale-95 shadow-2xs hover:shadow-xs"
              title={isDarkMode ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
              aria-label={isDarkMode ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
            >
              {isDarkMode ? (
                <>
                  <Sun className="w-3.5 h-3.5 text-amber-400 transition-transform duration-300 rotate-0 hover:rotate-90" />
                  <span className="font-semibold text-[11px]">Light</span>
                </>
              ) : (
                <>
                  <Moon className="w-3.5 h-3.5 text-red-600 transition-transform duration-300 -rotate-12 hover:rotate-0" />
                  <span className="font-semibold text-[11px]">Dark</span>
                </>
              )}
            </button>
          </div>

          {/* User Profile & Settings & Sign Out */}
          <div className="flex items-center gap-2 pl-2 sm:pl-3 border-l border-zinc-200 dark:border-zinc-800">
            <div
              onClick={handleOpenSettings}
              className="flex items-center gap-2.5 cursor-pointer group"
              title="Click to open Master Settings & Profile"
            >
              <div className="w-8 h-8 rounded-full bg-gradient-to-br from-red-600 to-rose-700 text-white flex items-center justify-center font-bold text-xs shadow-xs ring-1 ring-red-500/30 overflow-hidden group-hover:ring-red-500 transition">
                {user?.avatarUrl ? (
                  <img src={user.avatarUrl} alt={user.fullName} className="w-full h-full object-cover" />
                ) : (
                  user?.fullName?.charAt(0) || 'M'
                )}
              </div>
              <div className="hidden xl:block text-left">
                <div className="text-xs font-bold text-zinc-900 dark:text-white flex items-center gap-1.5 leading-tight group-hover:text-red-600 dark:group-hover:text-red-400 transition-colors">
                  <span>{user?.fullName || 'Sameerul Rahman'}</span>
                  <span className="text-[9px] px-1.5 py-0.2 rounded bg-red-500/15 text-red-600 dark:text-red-400 border border-red-500/30 font-mono font-bold uppercase">
                    MASTER
                  </span>
                </div>
                <p className="text-[10px] text-zinc-500 dark:text-zinc-400 font-mono leading-tight">
                  {user?.email || 'master@marslab.in'}
                </p>
              </div>
            </div>

            {/* Master Settings Button */}
            <button
              type="button"
              onClick={handleOpenSettings}
              className="p-2 rounded-xl text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:text-white dark:hover:bg-zinc-800 transition cursor-pointer active:scale-95"
              title="Master Console Profile & Security Settings"
              aria-label="Master Settings"
            >
              <Settings className="w-4 h-4" />
            </button>

            {/* Sign Out Button */}
            <button
              onClick={handleLogout}
              className="p-2 rounded-xl text-zinc-400 hover:text-red-500 hover:bg-red-500/10 transition cursor-pointer active:scale-95"
              title="Sign out of master platform"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Area - Default Edge-to-Edge Widescreen Layout */}
      <main className="flex-1 w-full mx-auto max-w-[1920px] p-4 sm:p-6 lg:p-8 xl:px-10 transition-all duration-300">
        {children}
      </main>

      {/* Standalone Master Settings Modal Dialog */}
      {isSettingsOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="relative w-full max-w-4xl max-h-[90vh] overflow-y-auto rounded-3xl shadow-2xl">
            <MasterSettings onClose={() => setIsSettingsOpen(false)} />
          </div>
        </div>
      )}
    </div>
  );
}
