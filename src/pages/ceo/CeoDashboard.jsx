import React, { useEffect, useState, useCallback } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useCeo } from '../../context/CeoContext';
import { formatCurrency } from '../../utils/formatters';
import ExecutiveKpiCard from '../../components/ceo/ExecutiveKpiCard';
import ExecutivePageHeader from '../../components/ceo/ExecutivePageHeader';
import ExecutiveQueryBar from '../../components/ceo/ExecutiveQueryBar';
import CompanyOutlookSection from '../../components/ceo/CompanyOutlookSection';
import CompanyHealthGauge from '../../components/ceo/CompanyHealthGauge';
import DepartmentForecastMatrix from '../../components/ceo/DepartmentForecastMatrix';
import ExecutiveRiskRadar from '../../components/ceo/ExecutiveRiskRadar';
import ExecutiveImprovementPlaybook from '../../components/ceo/ExecutiveImprovementPlaybook';
import { useNavigate } from 'react-router-dom';
import {
  TrendingUp,
  AlertOctagon,
  Activity,
  Sparkles,
  ShieldAlert,
  Zap,
  DollarSign,
  ArrowUpRight,
  Layers,
  ChevronRight,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';

export default function CeoDashboard() {
  const { token } = useAuth();
  const { selectedPeriod } = useCeo();
  const navigate = useNavigate();

  const [overview, setOverview] = useState(null);
  const [healthData, setHealthData] = useState(null);
  const [departments, setDepartments] = useState([]);
  const [vendorData, setVendorData] = useState(null);
  const [renewalPipeline, setRenewalPipeline] = useState(null);
  const [trendData, setTrendData] = useState([]);
  const [insights, setInsights] = useState(null);
  const [intelForecast, setIntelForecast] = useState(null);
  const [loading, setLoading] = useState(true);

  const fetchDashboardData = useCallback(async () => {
    if (!token) return;
    setLoading(true);

    try {
      const headers = { Authorization: `Bearer ${token}` };
      const periodParam = `?period=${encodeURIComponent(selectedPeriod)}`;

      const [
        overviewRes,
        healthRes,
        deptRes,
        vendorRes,
        renewalsRes,
        trendsRes,
        insightsRes,
        forecastRes,
      ] = await Promise.all([
        fetch(`/api/ceo/overview${periodParam}`, { headers }),
        fetch(`/api/ceo/health-score${periodParam}`, { headers }),
        fetch(`/api/ceo/departments${periodParam}`, { headers }),
        fetch(`/api/ceo/vendors${periodParam}`, { headers }),
        fetch(`/api/ceo/renewals-command${periodParam}`, { headers }),
        fetch(`/api/ceo/trends`, { headers }),
        fetch(`/api/ceo/insights${periodParam}`, { headers }),
        fetch(`/api/ceo/intelligence/forecast`, { headers }),
      ]);

      if (overviewRes.ok) setOverview(await overviewRes.json());
      if (healthRes.ok) setHealthData(await healthRes.json());
      if (deptRes.ok) {
        const d = await deptRes.json();
        setDepartments(Array.isArray(d) ? d : (d.departments || []));
      }
      if (vendorRes.ok) setVendorData(await vendorRes.json());
      if (renewalsRes.ok) setRenewalPipeline(await renewalsRes.json());
      if (trendsRes.ok) {
        const t = await trendsRes.json();
        setTrendData(t.quarters || t.trends || []);
      }
      if (insightsRes.ok) setInsights(await insightsRes.json());
      if (forecastRes.ok) setIntelForecast(await forecastRes.json());
    } catch (err) {
      console.error('Failed to fetch CEO telemetry:', err);
    } finally {
      setLoading(false);
    }
  }, [token, selectedPeriod]);

  useEffect(() => {
    fetchDashboardData();
  }, [fetchDashboardData]);

  const kpis = overview?.kpis || {};
  const forecastBaseRev = intelForecast?.scenarios?.baseCase?.revenue || 721265;
  const churnRiskVal = renewalPipeline?.atRiskRenewals?.reduce((sum, r) => sum + (parseFloat(r.value) || 0), 0) || 385000;
  const atRiskCount = kpis.atRiskItems?.value || renewalPipeline?.atRiskRenewals?.length || 3;

  return (
    <div className="space-y-6 animate-fade-in pb-16">
      {/* ── 1. EXECUTIVE PAGE HEADER ─────────────────────────────────────────── */}
      <ExecutivePageHeader
        title="Executive Command Center"
        subtitle="Focused strategic telemetry: predictive revenue forecasts, corporate risk radar, and high-ROI company improvement directives"
        backTo={null}
        comparisonText="vs Prior Quarter"
      />

      {/* ── 2. ESSENTIAL STRATEGIC COCKPIT (Top 4 Clean Numbers for the CEO) ── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Metric 1: Company Operating Health */}
        <ExecutiveKpiCard
          title="Company Health Score"
          value={healthData?.overallScore || kpis.companyHealth?.value || 90}
          isScore
          scoreMax={100}
          change={kpis.companyHealth?.deltaPct || +5}
          changeType={(kpis.companyHealth?.deltaPct || 5) >= 0 ? 'positive' : 'negative'}
          changePeriod="vs prior period"
          contextNote={healthData?.status || 'Healthy'}
          icon={Activity}
          badge={healthData?.status || 'Healthy'}
          badgeColor="emerald"
          loading={loading}
          onClick={() => navigate('/ceo/health')}
        />

        {/* Metric 2: Next-Quarter Forecasted Revenue */}
        <ExecutiveKpiCard
          title="Projected Q4 Revenue"
          value={formatCurrency(forecastBaseRev)}
          subtitle={`${intelForecast?.horizonSummary?.growthRatePct > 0 ? `+${intelForecast.horizonSummary.growthRatePct}%` : '+251%'} trajectory`}
          change={intelForecast?.horizonSummary?.growthRatePct || 251}
          changeType="positive"
          changePeriod="projected run-rate"
          icon={TrendingUp}
          badge="Expected Base"
          badgeColor="indigo"
          loading={loading}
          onClick={() => navigate('/ceo/forecast')}
        />

        {/* Metric 3: Quantified Corporate Risk */}
        <ExecutiveKpiCard
          title="Identified Financial Risk"
          value={formatCurrency(churnRiskVal)}
          subtitle={`${atRiskCount} accounts requiring retention`}
          changeType="negative"
          contextNote="Action required to prevent churn"
          icon={AlertOctagon}
          badge={atRiskCount > 0 ? 'Urgent Risk' : 'All Clear'}
          badgeColor={atRiskCount > 0 ? 'rose' : 'emerald'}
          loading={loading}
          onClick={() => navigate('/ceo/renewals')}
        />

        {/* Metric 4: Improvement Potential */}
        <ExecutiveKpiCard
          title="Improvement Upside"
          value={formatCurrency(820000)}
          subtitle="Actionable ROI across 3 plays"
          change={14}
          changeType="positive"
          changePeriod="score upside"
          icon={Sparkles}
          badge="+14 Pts Potential"
          badgeColor="emerald"
          loading={loading}
        />
      </div>

      {/* ── 3. GROUNDED NATURAL-LANGUAGE EXECUTIVE QUERY BAR ────────────────── */}
      <ExecutiveQueryBar />

      {/* ── 4. PILLAR 1: CORPORATE FORECAST & GROWTH OUTLOOK ─────────────────── */}
      <div className="space-y-5">
        {/* Scenario Projections (Conservative Floor, Base Case, Optimistic Expansion) */}
        <CompanyOutlookSection forecast={intelForecast} loading={loading} />

        {/* Quarterly Business Trajectory & Multi-Quarter Forecast Trend */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Revenue & Margin Evolution Chart (8 cols) */}
          <div className="lg:col-span-8 p-6 rounded-2xl bg-white/80 dark:bg-[#131b2b]/80 backdrop-blur-xl border border-surface-200/80 dark:border-surface-800/80 shadow-sm flex flex-col justify-between">
            <div className="flex items-center justify-between mb-4">
              <div>
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-lg bg-brand-50 dark:bg-brand-950/40 text-brand-600 dark:text-brand-400 flex items-center justify-center">
                    <TrendingUp className="w-4 h-4" />
                  </div>
                  <h3 className="text-sm font-bold text-surface-950 dark:text-white">
                    Revenue & Profitability Growth Trajectory
                  </h3>
                </div>
                <p className="text-[11.5px] text-surface-400 mt-0.5">
                  Multi-quarter historical progression and statistical trajectory into upcoming quarters
                </p>
              </div>
              <span className="text-xs font-semibold px-2.5 py-1 rounded-lg bg-surface-100 dark:bg-surface-800 text-surface-700 dark:text-surface-300 font-mono">
                {selectedPeriod || 'Q4 2026'}
              </span>
            </div>

            <div className="h-64 w-full pt-2">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={trendData} margin={{ top: 5, right: 10, left: -20, bottom: 0 }}>
                  <defs>
                    <linearGradient id="colorRev" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#a559a5" stopOpacity={0.4} />
                      <stop offset="95%" stopColor="#a559a5" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="colorProf" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10b981" stopOpacity={0.3} />
                      <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="currentColor" className="text-surface-200 dark:text-surface-800/60" vertical={false} />
                  <XAxis dataKey="quarter" tick={{ fontSize: 11, fill: 'currentColor' }} className="text-surface-400 font-medium" />
                  <YAxis tick={{ fontSize: 10, fill: 'currentColor' }} className="text-surface-400" tickFormatter={(v) => `₹${(v / 100000).toFixed(1)}L`} />
                  <Tooltip
                    content={({ active, payload, label }) => {
                      if (active && payload && payload.length) {
                        return (
                          <div className="p-3 rounded-xl bg-surface-900 dark:bg-surface-950 text-white shadow-xl border border-surface-700 text-xs">
                            <p className="font-bold mb-1.5">{label}</p>
                            <p className="text-indigo-300 font-mono">
                              Revenue: {formatCurrency(payload[0]?.value || 0)}
                            </p>
                            <p className="text-emerald-400 font-mono">
                              Gross Profit: {formatCurrency(payload[1]?.value || 0)}
                            </p>
                          </div>
                        );
                      }
                      return null;
                    }}
                  />
                  <Area type="monotone" dataKey="revenue" stroke="#a559a5" strokeWidth={2.5} fillOpacity={1} fill="url(#colorRev)" name="Revenue" />
                  <Area type="monotone" dataKey="profit" stroke="#10b981" strokeWidth={2} fillOpacity={1} fill="url(#colorProf)" name="Profit" />
                </AreaChart>
              </ResponsiveContainer>
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-surface-100 dark:border-surface-800/60 text-xs text-surface-400">
              <div className="flex items-center gap-4">
                <span className="flex items-center gap-1.5 font-medium">
                  <span className="w-2.5 h-2.5 rounded-sm bg-brand-500" /> Contract Revenue
                </span>
                <span className="flex items-center gap-1.5 font-medium">
                  <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" /> Gross Profit
                </span>
              </div>
              <button
                type="button"
                onClick={() => navigate('/ceo/forecast')}
                className="text-brand-600 dark:text-brand-400 font-bold hover:underline flex items-center gap-1"
              >
                <span>Deep Dive Forecast</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Company Health Gauge (4 cols) */}
          <div className="lg:col-span-4">
            <CompanyHealthGauge healthData={healthData} loading={loading} />
          </div>
        </div>

        {/* Department Forecast Matrix (Which business units will achieve targets) */}
        <DepartmentForecastMatrix
          departmentForecasts={intelForecast?.departmentForecasts || []}
          loading={loading}
        />
      </div>

      {/* ── 5. PILLAR 2: CORPORATE RISK RADAR & CRITICAL VULNERABILITIES ──────── */}
      <ExecutiveRiskRadar
        overview={overview}
        healthData={healthData}
        vendorData={vendorData}
        renewalPipeline={renewalPipeline}
        insights={insights}
        departments={departments}
        loading={loading}
      />

      {/* ── 6. PILLAR 3: STRATEGIC COMPANY IMPROVEMENT PLAYBOOK ───────────────── */}
      <ExecutiveImprovementPlaybook
        healthData={healthData}
        forecast={intelForecast}
        overview={overview}
        loading={loading}
      />
    </div>
  );
}
