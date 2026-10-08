import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { LayoutDashboard, FileText, Menu } from 'lucide-react';
import ChatGptSidebar from '../common/ChatGptSidebar';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';

/**
 * Shell for the Infra Manager. Same chrome as every other RMT profile (shared sidebar, background,
 * user card and logout) — just with two destinations: Dashboard and Renewals.
 */
const NAV_SECTIONS = [
  {
    label: 'Overview',
    items: [
      { name: 'Dashboard', path: '/', icon: LayoutDashboard },
      { name: 'Renewals', path: '/renewals', icon: FileText },
    ],
  },
];

export default function InfraLayout({ children }) {
  const { user, logout } = useAuth();
  const { isDarkMode, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const [isSidebarPinned, setIsSidebarPinned] = useState(() => localStorage.getItem('sidebar_pinned') === 'true');
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  return (
    <div className="flex h-screen relative overflow-hidden selection:bg-brand-500/30">
      {/* Background + ambient glow, identical to the main app */}
      <div
        className="fixed inset-0 pointer-events-none transition-colors duration-300 ease-in-out z-0"
        style={{ backgroundColor: 'var(--app-bg)', backgroundImage: 'var(--app-bg-image)', backgroundAttachment: 'fixed' }}
      />
      <div className="fixed inset-0 pointer-events-none overflow-hidden z-0">
        <div className="absolute -top-24 -left-24 w-96 h-96 rounded-full bg-brand-300/30 dark:bg-brand-700/15 blur-3xl" />
        <div className="absolute top-1/2 right-0 w-80 h-80 rounded-full bg-purple-300/20 dark:bg-purple-900/10 blur-3xl" />
        <div className="absolute -bottom-20 left-1/3 w-72 h-72 rounded-full bg-brand-200/25 dark:bg-brand-900/10 blur-3xl" />
      </div>

      <ChatGptSidebar
        sections={NAV_SECTIONS}
        user={user}
        roleBadge="Infra Manager"
        appTitle="RMT"
        homePath="/"
        isPinned={isSidebarPinned}
        onTogglePin={(pinned) => {
          setIsSidebarPinned(pinned);
          localStorage.setItem('sidebar_pinned', String(pinned));
        }}
        isMobileOpen={isMobileMenuOpen}
        onCloseMobile={() => setIsMobileMenuOpen(false)}
        onLogout={handleLogout}
        isDarkMode={isDarkMode}
        onToggleDarkMode={toggleTheme}
        settingsPath="/settings"
      />

      <div className={`flex-1 flex flex-col min-w-0 transition-[padding-left] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${isSidebarPinned ? 'lg:pl-[260px]' : 'lg:pl-14'}`}>
        <button
          onClick={() => setIsMobileMenuOpen(true)}
          className="lg:hidden fixed top-3.5 left-4 z-40 p-2 rounded-xl text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 dropdown-btn-glass flex items-center justify-center h-9 w-9 shadow-xs"
          aria-label="Open navigation menu"
        >
          <Menu className="w-5 h-5" />
        </button>

        <main className="flex-1 overflow-y-auto p-4 pt-14 sm:p-6 lg:pt-6 custom-scrollbar relative">
          <div className="w-full max-w-[1400px] mx-auto">{children}</div>
        </main>
      </div>

      <div className="fixed bottom-2 left-2 z-10 pointer-events-none select-none text-[11px] text-stone-400/70 dark:text-stone-500/50 tracking-wide">
        Built by @marslab
      </div>
    </div>
  );
}
