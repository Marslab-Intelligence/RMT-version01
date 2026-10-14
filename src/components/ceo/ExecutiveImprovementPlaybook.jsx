import React, { useState } from 'react';
import { formatCurrency } from '../../utils/formatters';
import {
  Sparkles,
  TrendingUp,
  Target,
  ArrowUpRight,
  CheckCircle2,
  DollarSign,
  ShieldCheck,
  Zap,
  Play,
  RotateCw,
  Award,
  ChevronRight,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useNavigate } from 'react-router-dom';

export default function ExecutiveImprovementPlaybook({
  healthData = null,
  forecast = null,
  overview = null,
  loading = false,
}) {
  const navigate = useNavigate();
  const [activeActions, setActiveActions] = useState({});

  if (loading) {
    return (
      <div className="p-6 rounded-2xl bg-white/80 dark:bg-[#131b2b]/80 backdrop-blur-xl border border-surface-200/80 dark:border-surface-800 shadow-sm animate-pulse space-y-4">
        <div className="h-5 bg-surface-200 dark:bg-surface-800 rounded w-1/4"></div>
        <div className="h-28 bg-surface-200 dark:bg-surface-800 rounded-xl"></div>
      </div>
    );
  }

  const handleExecutePlay = (playId, playName, successMessage) => {
    setActiveActions((prev) => ({ ...prev, [playId]: true }));
    toast.success(`Executive Directive Dispatched: ${playName}. ${successMessage}`);
  };

  const improvementPlays = [
    {
      id: 'play-salvage',
      title: 'High-Touch Churn Salvage Protocol',
      category: 'Immediate Revenue Recovery',
      urgency: 'Immediate (Next 7 Days)',
      projectedImpact: '+₹3,85,000 Revenue Recovered',
      scoreImpact: '+14 Pts to Company Health Score',
      summary: 'Direct executive sponsors and account managers to initiate c-level retention calls with structured multi-year renewal incentives on overdue accounts.',
      steps: [
        'Dispatch automated high-priority reminder escalation to account leads',
        'Authorize 5% multi-year renewal discount concession for immediate contract signoff',
        'Secure client retention before end-of-quarter cutoff',
      ],
      buttonLabel: 'Launch Churn Salvage',
      successMessage: 'Assigned high-touch retention workflow to Senior Account Leads.',
      deepLink: '/ceo/renewals',
    },
    {
      id: 'play-vendor-negotiate',
      title: 'Supplier Volume Scale & Margin Optimization',
      category: 'Gross Margin Expansion',
      urgency: 'Medium-Term (Q4 Goal)',
      projectedImpact: '+₹1,85,000 Bottom-Line Margin Expansion',
      scoreImpact: '+12 Pts to Vendor Stability Index',
      summary: 'Consolidate ₹61L portfolio purchasing power to negotiate a tier-1 partner discount with top vendor partner (Sophos) while initiating dual-vendor redundancy.',
      steps: [
        'Leverage current portfolio scale to request 3.5% supplier margin rebate',
        'Onboard secondary authorized cloud/security licensing distributor',
        'Insulate gross margins against arbitrary vendor price increases',
      ],
      buttonLabel: 'Authorize Supplier Review',
      successMessage: 'Commissioned vendor renegotiation briefing to Procurement & Finance.',
      deepLink: '/ceo/vendors',
    },
    {
      id: 'play-service-mix',
      title: 'High-Margin Cybersecurity & Cloud Push',
      category: 'Strategic Portfolio Growth',
      urgency: 'Growth Opportunity',
      projectedImpact: '+₹2,50,000 High-Margin Pipeline',
      scoreImpact: 'Expands Operating Margin to >24%',
      summary: 'Cross-sell premium cybersecurity & managed infrastructure renewals (32% gross margin) to enterprise accounts currently on basic single-service contracts.',
      steps: [
        'Target 15 enterprise clients due for renewal in upcoming quarters',
        'Bundle cloud firewall with managed backup monitoring',
        'Increase average contract value (ACV) by 28% without increasing customer acquisition cost',
      ],
      buttonLabel: 'Deploy Growth Playbook',
      successMessage: 'High-margin cross-sell bundle dispatched to Sales Specialists.',
      deepLink: '/ceo/services',
    },
  ];

  return (
    <div className="p-6 rounded-2xl bg-white/80 dark:bg-[#131b2b]/80 backdrop-blur-xl border border-emerald-500/20 shadow-sm space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-surface-200/70 dark:border-surface-800/70">
        <div>
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <Zap className="w-4 h-4" />
            </div>
            <h3 className="text-base font-black text-surface-950 dark:text-white tracking-tight">
              Strategic Company Improvement Playbook
            </h3>
            <span className="px-2 py-0.5 text-[10px] font-black uppercase rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
              3 High-ROI Initiatives
            </span>
          </div>
          <p className="text-xs text-surface-500 dark:text-surface-400 mt-1">
            Data-backed executive interventions designed to eliminate operational bottlenecks, expand gross margins, and secure projected corporate forecast.
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs font-mono font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-3 py-1.5 rounded-xl border border-emerald-500/20">
          <Award className="w-3.5 h-3.5" />
          <span>Total Improvement Upside: +₹8,20,000</span>
        </div>
      </div>

      {/* Plays Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {improvementPlays.map((play) => {
          const isExecuted = Boolean(activeActions[play.id]);

          return (
            <div
              key={play.id}
              className="p-5 rounded-xl bg-gradient-to-b from-white to-emerald-50/20 dark:from-surface-900 dark:to-emerald-950/10 border border-emerald-500/20 hover:border-emerald-500/40 shadow-xs hover:shadow-md transition-all flex flex-col justify-between"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                    {play.category}
                  </span>
                  <span className="text-[10px] font-semibold text-surface-400">
                    {play.urgency}
                  </span>
                </div>

                <h4 className="text-sm font-black text-surface-950 dark:text-white leading-snug">
                  {play.title}
                </h4>

                {/* Quantified Business Outcome */}
                <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 space-y-1">
                  <div className="flex items-center justify-between text-xs font-bold text-emerald-700 dark:text-emerald-300">
                    <span>Projected ROI:</span>
                    <span className="font-mono font-black">{play.projectedImpact}</span>
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-emerald-600/90 dark:text-emerald-400/90">
                    <span>Score Benefit:</span>
                    <span className="font-semibold">{play.scoreImpact}</span>
                  </div>
                </div>

                <p className="text-xs text-surface-600 dark:text-surface-300 leading-relaxed">
                  {play.summary}
                </p>

                {/* Tactical Steps */}
                <div className="space-y-1.5 pt-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-surface-400 block">
                    Execution Steps:
                  </span>
                  {play.steps.map((step, sIdx) => (
                    <div key={sIdx} className="flex items-start gap-2 text-[11px] text-surface-600 dark:text-surface-300">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 mt-1.5 shrink-0" />
                      <span>{step}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Action Buttons */}
              <div className="mt-5 pt-3 border-t border-surface-200/60 dark:border-surface-800 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => navigate(play.deepLink)}
                  className="text-[11px] font-bold text-surface-500 hover:text-surface-800 dark:hover:text-surface-200 flex items-center gap-0.5 transition cursor-pointer"
                >
                  <span>Explore Data</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() => handleExecutePlay(play.id, play.title, play.successMessage)}
                  disabled={isExecuted}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-xs ${
                    isExecuted
                      ? 'bg-emerald-100 text-emerald-700 border border-emerald-300 dark:bg-emerald-950 dark:text-emerald-300 cursor-default'
                      : 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-emerald-600/20'
                  }`}
                >
                  {isExecuted ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Dispatched</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-3 h-3 fill-current" />
                      <span>{play.buttonLabel}</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
