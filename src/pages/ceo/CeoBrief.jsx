import React from 'react';
import ExecutivePageHeader from '../../components/ceo/ExecutivePageHeader';
import ExecutiveSummary from '../../components/intel/ExecutiveSummary';

// The same management summary the admins get, read-only for the CEO. Drill-downs open the CEO's own renewals view.
export default function CeoBrief() {
  return (
    <div className="space-y-5">
      <ExecutivePageHeader title="Executive Brief" subtitle="What needs attention, why, and what to do first" />
      <ExecutiveSummary base="/ceo/renewals" canEdit={false} linkable={false} />
    </div>
  );
}
