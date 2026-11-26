import React, { useState, useRef, useEffect } from 'react';
import { CeoProvider } from '../../context/CeoContext';
import { useTheme } from '../../context/ThemeContext';
import CeoSidebar from './CeoSidebar';
import CeoHeader from './CeoHeader';
import ExecutiveDetailDrawer from './ExecutiveDetailDrawer';
import { BookOpen, ChevronRight } from 'lucide-react';

export default function CeoLayout({ children }) {
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isPinned, setIsPinned] = useState(() => {
    try {
      return localStorage.getItem('ceo_sidebar_pinned') === 'true';
    } catch {
      return false;
    }
  });

  const { isDarkMode, toggleTheme } = useTheme();

  const handleTogglePin = (val) => {
    const next = typeof val === 'boolean' ? val : !isPinned;
    setIsPinned(next);
    try {
      localStorage.setItem('ceo_sidebar_pinned', String(next));
    } catch {}
  };

  return (
    <CeoProvider>
      <div className="min-h-screen flex bg-surface-50 dark:bg-[var(--app-bg)] text-surface-900 dark:text-surface-100 antialiased selection:bg-brand-500/30 relative overflow-x-hidden">
        {/* Dedicated CEO Sidebar */}
        <CeoSidebar
          isMobileOpen={isMobileMenuOpen}
          onCloseMobile={() => setIsMobileMenuOpen(false)}
          isPinned={isPinned}
          onTogglePin={handleTogglePin}
          isDarkMode={isDarkMode}
          onToggleDarkMode={toggleTheme}
        />

        {/* Executive Viewport - Dynamically adjusts space beside the sidebar */}
        <div
          className={`flex-1 flex flex-col min-w-0 overflow-x-hidden transform-gpu transition-[padding-left] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
            isPinned ? 'lg:pl-[272px]' : 'lg:pl-[68px]'
          }`}
        >
          {/* Executive Header with Period Selector */}
          <CeoHeader onOpenMobile={() => setIsMobileMenuOpen(true)} />

          {/* Main Dashboard Space - Full-Width Executive Workspace */}
          <main className="rmt-page-shell flex-1 w-full px-4 sm:px-6 lg:px-4 xl:px-5 py-6 space-y-6">
            {children}
          </main>
        </div>

        {/* Global Executive Drill-Down Drawer */}
        <ExecutiveDetailDrawer />
      </div>
    </CeoProvider>
  );
}
