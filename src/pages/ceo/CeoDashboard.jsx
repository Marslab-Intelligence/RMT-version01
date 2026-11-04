import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import ExecutivePageHeader from '../../components/ceo/ExecutivePageHeader';
import CeoDashboardSections from '../../components/ceo/CeoDashboardSections';
import CeoChatHome from '../../components/ceo/CeoChatHome';

const PANEL_PREF_KEY = 'ceo_dashboard_panel_open';

/**
 * CEO home. Default: chat-first (Ask RMT) with a collapsible Dashboard side panel holding every section
 * the old full-page dashboard had. `?view=classic` keeps that original full-page layout available during
 * rollout, unchanged, as its own route state (not a fork of the code — both reuse CeoDashboardSections).
 */
export default function CeoDashboard() {
  const [searchParams, setSearchParams] = useSearchParams();
  const classic = searchParams.get('view') === 'classic';

  const [panelOpen, setPanelOpen] = useState(() => {
    try {
      const saved = localStorage.getItem(PANEL_PREF_KEY);
      if (saved !== null) return saved === 'true';
    } catch {}
    return typeof window !== 'undefined' ? window.innerWidth >= 1280 : true;
  });

  useEffect(() => {
    try { localStorage.setItem(PANEL_PREF_KEY, String(panelOpen)); } catch {}
  }, [panelOpen]);

  if (classic) {
    return (
      <div className="space-y-6 animate-fade-in pb-16">
        <ExecutivePageHeader
          title="Executive Command Center"
          subtitle="Focused strategic telemetry: predictive revenue forecasts, corporate risk radar, and high-ROI company improvement directives"
          backTo={null}
          comparisonText="vs Prior Quarter"
        />
        <button
          type="button"
          onClick={() => setSearchParams({})}
          className="text-xs font-semibold text-brand-600 dark:text-brand-400 hover:underline"
        >
          ← Back to Ask RMT home
        </button>
        <CeoDashboardSections />
      </div>
    );
  }

  return (
    <div className="flex flex-col xl:flex-row gap-5 animate-fade-in">
      <div className="flex-1 min-w-0">
        <CeoChatHome
          panelOpen={panelOpen}
          onTogglePanel={() => setPanelOpen((v) => !v)}
          onOpenClassic={() => setSearchParams({ view: 'classic' })}
        />
      </div>
      {panelOpen && (
        <aside className="w-full xl:w-[400px] shrink-0 xl:h-[calc(100vh-9rem)] xl:overflow-y-auto xl:pr-1 scrollbar-thin">
          <CeoDashboardSections compact showQueryBar={false} />
        </aside>
      )}
    </div>
  );
}
