import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { LayoutDashboard, FileText, Menu, Bell, Mail, Sun, Moon } from 'lucide-react';
import ChatGptSidebar from '../common/ChatGptSidebar';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import InfraNotificationDrawer from './InfraNotificationDrawer';
import InfraMailboxDrawer from './InfraMailboxDrawer';

/**
 * Shell for the Infra Manager with top operations bar,
 * live Notification Center, and Real Webmail Client Sidebar.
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
  const { user, logout, token } = useAuth();
  const { isDarkMode, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const [isSidebarPinned, setIsSidebarPinned] = useState(() => localStorage.getItem('sidebar_pinned') === 'true');
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  // Drawers state
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [isMailboxOpen, setIsMailboxOpen] = useState(false);
  const [unreadNotifCount, setUnreadNotifCount] = useState(0);
  const [unreadMailCount, setUnreadMailCount] = useState(1);

  // Mailbox initial recipient data
  const [mailboxRecipient, setMailboxRecipient] = useState(null);
  const [mailboxSubject, setMailboxSubject] = useState('');
  const [mailboxMessage, setMailboxMessage] = useState('');

  // Fetch quick unread counts
  const fetchCounts = useCallback(async () => {
    if (!token) return;
    try {
      const res = await fetch('/api/infra/notifications', {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (res.ok) {
        setUnreadNotifCount(data.unreadCount || 0);
      }
    } catch {
      // quiet fallback
    }
  }, [token]);

  useEffect(() => {
    fetchCounts();
    const interval = setInterval(fetchCounts, 60000);
    return () => clearInterval(interval);
  }, [fetchCounts]);

  // Listen for global event to open mailbox directly with client context
  useEffect(() => {
    const handleOpenMail = (e) => {
      if (e.detail) {
        setMailboxRecipient(e.detail.recipient || null);
        setMailboxSubject(e.detail.subject || '');
        setMailboxMessage(e.detail.message || '');
      }
      setIsMailboxOpen(true);
    };

    window.addEventListener('open-infra-mailbox', handleOpenMail);
    return () => window.removeEventListener('open-infra-mailbox', handleOpenMail);
  }, []);

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  return (
    <div className="flex h-dvh relative overflow-hidden selection:bg-brand-500/30">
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

      <div className={`flex-1 flex flex-col min-w-0 transition-[padding-left] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${isSidebarPinned ? 'lg:pl-[284px]' : 'lg:pl-[80px]'}`}>
        {/* Top Operations Header Bar with Notification Center & Email Sidebar */}
        <header className="sticky top-3 z-30 mx-3 sm:mx-4 lg:ml-0 lg:mr-4 mt-3 mb-2 px-4 sm:px-6 py-2.5 flex items-center justify-between rounded-2xl border border-surface-200/70 dark:border-surface-800/80 bg-white/70 dark:bg-surface-900/70 backdrop-blur-md shadow-lg shadow-black/5 dark:shadow-black/25">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setIsMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-xl text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 dropdown-btn-glass flex items-center justify-center h-9 w-9 shadow-xs"
              aria-label="Open navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="hidden sm:block">
              <span className="text-xs font-black uppercase tracking-wider text-surface-500 dark:text-surface-400">
                Infra Operations
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5">
            {/* Email Side Bar Toggle Button */}
            <button
              type="button"
              onClick={() => setIsMailboxOpen(true)}
              className="px-3 py-1.5 rounded-xl border border-surface-200 dark:border-surface-700 hover:border-brand-400 bg-white dark:bg-surface-800 shadow-xs flex items-center gap-2 text-xs font-bold text-surface-800 dark:text-surface-200 hover:text-brand-600 dark:hover:text-purple-300 transition-all cursor-pointer group"
              title="Open Infra Mailbox & Client Communications"
            >
              <div className="relative">
                <Mail className="w-4 h-4 text-brand-600 dark:text-brand-400 group-hover:scale-110 transition-transform" />
                {unreadMailCount > 0 && (
                  <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-brand-600" />
                )}
              </div>
              <span className="hidden sm:inline">Mailbox</span>
              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-brand-50 dark:bg-surface-700 text-brand-700 dark:text-purple-300 font-bold hidden md:inline">
                Real Email
              </span>
            </button>

            {/* Notification Center Button */}
            <button
              type="button"
              onClick={() => setIsNotificationsOpen(true)}
              className="p-2 rounded-xl border border-surface-200 dark:border-surface-700 hover:border-brand-400 bg-white dark:bg-surface-800 shadow-xs flex items-center justify-center text-surface-700 dark:text-surface-300 hover:text-brand-600 dark:hover:text-purple-300 transition-all cursor-pointer relative"
              title="Open Notification Center"
            >
              <Bell className="w-4 h-4" />
              {unreadNotifCount > 0 && (
                <span className="absolute -top-1 -right-1 px-1.5 py-0.5 rounded-full text-[9px] font-black bg-rose-500 text-white min-w-[16px] text-center shadow-xs">
                  {unreadNotifCount}
                </span>
              )}
            </button>

            {/* Dark Mode Toggle */}
            <button
              type="button"
              onClick={toggleTheme}
              className="p-2 rounded-xl border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 text-surface-600 dark:text-surface-300 hover:text-brand-600 transition-colors shadow-xs cursor-pointer"
              title={isDarkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            >
              {isDarkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-slate-600" />}
            </button>
          </div>
        </header>

        <main className="flex-1 min-h-0 min-w-0 overflow-y-auto p-4 sm:p-6 custom-scrollbar relative">
          <div className="w-full max-w-[1400px] mx-auto">{children}</div>
        </main>
      </div>

      {/* Slide-over Notification Center Drawer */}
      <InfraNotificationDrawer
        isOpen={isNotificationsOpen}
        onClose={() => {
          setIsNotificationsOpen(false);
          fetchCounts();
        }}
        token={token}
      />

      {/* Real Webmail Sidebar Drawer */}
      <InfraMailboxDrawer
        isOpen={isMailboxOpen}
        onClose={() => {
          setIsMailboxOpen(false);
          setMailboxRecipient(null);
        }}
        token={token}
        user={user}
        initialRecipient={mailboxRecipient}
        initialSubject={mailboxSubject}
        initialMessage={mailboxMessage}
      />

      <div className="fixed bottom-2 left-2 z-10 pointer-events-none select-none text-[11px] text-stone-400/70 dark:text-stone-500/50 tracking-wide">
        Built by @marslab
      </div>
    </div>
  );
}
