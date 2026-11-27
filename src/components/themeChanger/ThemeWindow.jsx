import React, { useState, useEffect, useRef } from 'react';
import ThemeSaveStatus from './ThemeSaveStatus';
import './themeChanger.css';

/**
 * ThemeWindow — Full Featured Settings Window Experience
 */
export default function ThemeWindow({
  title = 'Theme Changer',
  brandIcon,
  tabs = [],
  activeTab: controlledActiveTab,
  onTabChange,
  saveStatus = 'idle', // 'idle' | 'saving' | 'saved'
  onReset,
  children,
  versionText = 'Theme Changer · RMT Engine',
  headerExtra = null,
  className = '',
}) {
  const [internalTab, setInternalTab] = useState(tabs[0]?.id || 'general');
  const activeTabId = controlledActiveTab !== undefined ? controlledActiveTab : internalTab;

  const currentTab = tabs.find((t) => t.id === activeTabId) || tabs[0];

  const navRef = useRef(null);
  const tabRefs = useRef({});
  const [resalteStyle, setResalteStyle] = useState({
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    opacity: 0,
  });

  const updateResalte = () => {
    const nav = navRef.current;
    const tabEl = tabRefs.current[activeTabId];

    if (!nav || !tabEl) {
      setResalteStyle((prev) => ({ ...prev, opacity: 0 }));
      return;
    }

    setResalteStyle({
      x: tabEl.offsetLeft,
      y: tabEl.offsetTop,
      width: tabEl.offsetWidth,
      height: tabEl.offsetHeight,
      opacity: 1,
    });
  };

  useEffect(() => {
    updateResalte();
    window.addEventListener('resize', updateResalte);
    return () => window.removeEventListener('resize', updateResalte);
  }, [activeTabId, tabs]);

  const selectTab = (id) => {
    if (controlledActiveTab === undefined) {
      setInternalTab(id);
    }
    if (onTabChange) {
      onTabChange(id);
    }
  };

  const handleKeyDown = (e, index) => {
    let nextIndex = null;
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
      nextIndex = (index + 1) % tabs.length;
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
      nextIndex = (index - 1 + tabs.length) % tabs.length;
    }

    if (nextIndex !== null) {
      e.preventDefault();
      const nextTab = tabs[nextIndex];
      selectTab(nextTab.id);
      tabRefs.current[nextTab.id]?.focus();
    }
  };

  return (
    <main className={`sn-escena ${className}`} data-sintonia>
      {/* Background radial spots & noise texture */}
      <div className="sn-fondo" aria-hidden="true">
        <i className="sn-mancha sn-m1" />
        <i className="sn-mancha sn-m2" />
        <i className="sn-mancha sn-m3" />
        <i className="sn-mancha sn-m4" />
        <i className="sn-grano" />
      </div>

      <section className="sn-ventana" aria-label={title}>
        {/* SIDEBAR NAVIGATION */}
        <aside className="sn-lateral">
          <div className="sn-marca">
            <span className="sn-marca-i" aria-hidden="true">
              {brandIcon || (
                <svg viewBox="0 0 24 24">
                  <path d="M5 8h14M5 16h14" />
                  <circle cx="9" cy="8" r="2.4" />
                  <circle cx="15" cy="16" r="2.4" />
                </svg>
              )}
            </span>
            <span className="sn-marca-t">{title}</span>
          </div>

          <nav
            ref={navRef}
            className="sn-nav"
            role="tablist"
            aria-orientation="vertical"
            aria-label="Sections"
          >
            {/* Sliding spring highlight */}
            <i
              className="sn-resalte"
              aria-hidden="true"
              style={{
                transform: `translate(${resalteStyle.x}px, ${resalteStyle.y}px)`,
                width: `${resalteStyle.width}px`,
                height: `${resalteStyle.height}px`,
                opacity: resalteStyle.opacity,
              }}
            />

            {tabs.map((tab, idx) => {
              const isSelected = tab.id === activeTabId;
              return (
                <button
                  key={tab.id}
                  ref={(el) => (tabRefs.current[tab.id] = el)}
                  className="sn-tab"
                  type="button"
                  role="tab"
                  id={`sn-tab-${tab.id}`}
                  aria-controls={`sn-panel-${tab.id}`}
                  aria-selected={isSelected}
                  tabIndex={isSelected ? 0 : -1}
                  data-sec={tab.id}
                  onClick={() => selectTab(tab.id)}
                  onKeyDown={(e) => handleKeyDown(e, idx)}
                >
                  {tab.icon}
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </nav>

          {onReset && (
            <button
              className="sn-restablece"
              type="button"
              onClick={onReset}
              title="Reset to default settings"
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M3.5 12a8.5 8.5 0 1 0 2.5-6L3.5 8" />
                <path d="M3.5 3.5v4.5H8" />
              </svg>
              <span>Reset settings</span>
            </button>
          )}

          {versionText && (
            <p className="sn-version">{versionText}</p>
          )}
        </aside>

        {/* MAIN PANEL AREA */}
        <div className="sn-principal">
          {/* Header with Title and Auto-Save Status */}
          <header className="sn-cab">
            <div>
              <h1 id="sn-section-title">{currentTab?.title || currentTab?.label}</h1>
              {currentTab?.description && (
                <p>{currentTab.description}</p>
              )}
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <ThemeSaveStatus status={saveStatus} />
              {headerExtra}
            </div>
          </header>

          {/* Panels */}
          <div className="sn-paneles">
            {children}
          </div>
        </div>
      </section>
    </main>
  );
}
