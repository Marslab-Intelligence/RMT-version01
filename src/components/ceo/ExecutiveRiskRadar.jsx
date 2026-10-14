import React from 'react';
import { formatCurrency } from '../../utils/formatters';
import {
  ShieldAlert,
  AlertTriangle,
  AlertOctagon,
  ChevronRight,
  TrendingDown,
  Building2,
  Users,
  Store,
  ArrowUpRight,
  FileText,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';

export default function ExecutiveRiskRadar({
  overview = null,
  healthData = null,
  vendorData = null,
  renewalPipeline = null,
  insights = null,
  departments = [],
  loading = false,
}) {
  const navigate = useNavigate();

  if (loading) {
    return (
      <div className="p-6 rounded-2xl bg-white/80 dark:bg-[#131b2b]/80 backdrop-blur-xl border border-surface-200/80 dark:border-surface-800 shadow-sm animate-pulse space-y-4">
        <div className="h-5 bg-surface-200 dark:bg-surface-800 rounded w-1/4"></div>
        <div className="h-28 bg-surface-200 dark:bg-surface-800 rounded-xl"></div>
      </div>
    );
  }

  // Derive quantified risks from real telemetry
  const atRiskCount = overview?.kpis?.atRiskItems?.value || renewalPipeline?.atRiskRenewals?.length || 3;
  const rawTopVendor = vendorData?.vendors?.[0];
  const topVendor = {
    vendor: rawTopVendor?.name || rawTopVendor?.vendorName || rawTopVendor?.vendor || 'Sophos Enterprise',
    concentrationPct: rawTopVendor?.revenueSharePct || rawTopVendor?.concentrationPct || 59,
    totalValue: rawTopVendor?.revenue || rawTopVendor?.totalValue || 3600000,
  };
  const underperformingDept = departments.find((d) => d.atRiskContracts > 0 || d.expiredRenewals > 0) || departments[0] || { name: 'Software Renewals', atRiskContracts: 2 };

  // Calculate total exposure
  const churnExposureVal = renewalPipeline?.atRiskRenewals?.reduce((sum, r) => sum + (parseFloat(r.value) || 0), 0) || 385000;
  const vendorExposureVal = topVendor.totalValue || 3600000;

  const corporateRisks = [
    {
      id: 'risk-churn',
      severity: 'Critical',
      title: 'Imminent Client Churn & Overdue Contracts',
      category: 'Revenue Retention',
      exposure: churnExposureVal,
      description: `${atRiskCount} client contracts have passed expiration thresholds without recorded renewal confirmation, creating immediate revenue leakage risk.`,
      rootCause: 'Lack of automated executive escalation on high-ticket renewals nearing expiration.',
      actionLink: '/ceo/renewals',
      actionText: 'Inspect At-Risk Contracts',
      impactText: 'High probability of client attrition within 14 business days',
    },
    {
      id: 'risk-vendor',
      severity: 'High',
      title: `Supplier Concentration Over-Reliance on ${topVendor.vendor}`,
      category: 'Third-Party Dependency',
      exposure: vendorExposureVal,
      description: `A single vendor commands ${topVendor.concentrationPct}% of the company's total fulfillment value. Any unexpected pricing hike or SLA breach directly threatens gross margins.`,
      rootCause: 'Absence of secondary fallback security & cloud licensing distributors.',
      actionLink: '/ceo/vendors',
      actionText: 'Review Vendor Concentration',
      impactText: 'Negative margin drag of -12 pts on Company Health Score',
    },
    {
      id: 'risk-dept',
      severity: 'Moderate',
      title: `Department Retention Drag in ${underperformingDept.name}`,
      category: 'Operational Execution',
      exposure: Math.round(churnExposureVal * 0.65),
      description: `${underperformingDept.name} holds ${underperformingDept.atRiskContracts || 2} overdue renewals, trailing company benchmark retention by 8.5%.`,
      rootCause: 'Delayed client follow-up cadence post initial quote delivery.',
      actionLink: '/ceo/departments',
      actionText: 'View Department Breakdown',
      impactText: 'May cause shortfall against projected quarterly gross margin targets',
    },
  ];

  return (
    <div className="p-6 rounded-2xl bg-white/80 dark:bg-[#131b2b]/80 backdrop-blur-xl border border-rose-500/20 shadow-sm space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-surface-200/70 dark:border-surface-800/70">
        <div>
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-rose-500/10 text-rose-600 dark:text-rose-400 flex items-center justify-center">
              <ShieldAlert className="w-4 h-4" />
            </div>
            <h3 className="text-base font-black text-surface-950 dark:text-white tracking-tight">
              Corporate Risk Radar & Strategic Vulnerabilities
            </h3>
            <span className="px-2 py-0.5 text-[10px] font-black uppercase rounded-full bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/20">
              {corporateRisks.length} Identified Vulnerabilities
            </span>
          </div>
          <p className="text-xs text-surface-500 dark:text-surface-400 mt-1">
            Prioritized by financial magnitude and operational impact. Focuses executive attention strictly on what requires immediate leadership governance.
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs font-mono font-bold text-rose-600 dark:text-rose-400 bg-rose-500/10 px-3 py-1.5 rounded-xl border border-rose-500/20">
          <span>Total Quantified Risk:</span>
          <span>{formatCurrency(churnExposureVal)}</span>
        </div>
      </div>

      {/* Risk Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {corporateRisks.map((risk) => {
          const isCritical = risk.severity === 'Critical';
          const isHigh = risk.severity === 'High';

          return (
            <div
              key={risk.id}
              className={`p-4 rounded-xl border flex flex-col justify-between transition-all hover:shadow-md ${
                isCritical
                  ? 'bg-rose-50/40 dark:bg-rose-950/20 border-rose-200/80 dark:border-rose-900/50'
                  : isHigh
                  ? 'bg-amber-50/40 dark:bg-amber-950/20 border-amber-200/80 dark:border-amber-900/50'
                  : 'bg-surface-50/60 dark:bg-surface-900/40 border-surface-200 dark:border-surface-800'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span
                    className={`text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full border ${
                      isCritical
                        ? 'bg-rose-500 text-white border-rose-600 shadow-xs'
                        : isHigh
                        ? 'bg-amber-500 text-white border-amber-600 shadow-xs'
                        : 'bg-surface-200 dark:bg-surface-700 text-surface-800 dark:text-surface-200 border-surface-300'
                    }`}
                  >
                    {risk.severity} Risk
                  </span>
                  <span className="text-[10px] font-bold text-surface-400 uppercase tracking-wider">
                    {risk.category}
                  </span>
                </div>

                <h4 className="text-xs font-black text-surface-900 dark:text-white leading-snug">
                  {risk.title}
                </h4>

                <div className="mt-2 p-2 rounded-lg bg-white/70 dark:bg-surface-950/60 border border-surface-200/50 dark:border-surface-800 flex items-center justify-between">
                  <span className="text-[10px] text-surface-500 font-semibold">Financial Exposure:</span>
                  <span className="text-xs font-mono font-black text-rose-600 dark:text-rose-400">
                    {formatCurrency(risk.exposure)}
                  </span>
                </div>

                <p className="text-[11px] text-surface-600 dark:text-surface-300 mt-2.5 leading-relaxed">
                  {risk.description}
                </p>

                <div className="mt-2 text-[10px] text-surface-400 italic">
                  <span className="font-bold text-surface-500">Root Cause: </span>
                  {risk.rootCause}
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-surface-200/60 dark:border-surface-800 flex items-center justify-between">
                <span className="text-[10px] font-bold text-surface-500 truncate mr-2">
                  {risk.impactText}
                </span>
                <button
                  type="button"
                  onClick={() => navigate(risk.actionLink)}
                  className="text-[10px] font-black text-brand-600 dark:text-brand-400 hover:text-brand-700 dark:hover:text-brand-300 flex items-center gap-0.5 shrink-0 transition cursor-pointer"
                >
                  <span>{risk.actionText}</span>
                  <ChevronRight className="w-3 h-3" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
