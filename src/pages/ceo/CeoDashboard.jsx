import React from 'react';
import { useSearchParams } from 'react-router-dom';
import ExecutivePageHeader from '../../components/ceo/ExecutivePageHeader';
import CeoDashboardSections from '../../components/ceo/CeoDashboardSections';
import CeoChatHome from '../../components/ceo/CeoChatHome';

/**
 * CEO home. Default: chat-first (Ask RMT).
 * `?view=classic` displays the original full-page Executive Command Center dashboard.
 */
export default function CeoDashboard() {
  const [searchParams, setSearchParams] = useSearchParams();
  const classic = searchParams.get('view') === 'classic';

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
          ← Back to Remi home
        </button>
        <CeoDashboardSections />
      </div>
    );
  }

  return (
    <div className="animate-fade-in">
      <CeoChatHome
        onOpenClassic={() => setSearchParams({ view: 'classic' })}
      />
    </div>
  );
}
