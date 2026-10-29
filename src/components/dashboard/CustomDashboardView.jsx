import React, { useState, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { formatCurrency, formatDate } from '../../utils/formatters';
import {
  TrendingUp,
  Target,
  ShieldAlert,
  DollarSign,
  Sparkles,
  Calendar,
  Clock,
  AlertTriangle,
  CheckCircle2,
  PhoneCall,
  Send,
  FileText,
  Sliders,
  Settings,
  RefreshCw,
  ExternalLink,
  ChevronRight,
  PieChart as PieIcon,
  BarChart3,
  Layers,
  ArrowUpRight,
  Zap,
  Info,
} from 'lucide-react';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Legend,
} from 'recharts';

import { useTheme } from '../../context/ThemeContext';
import RollingNumber from '../common/RollingNumber';

const ACCENT_COLORS = {
  brand: {
    primary: '#611c69',
    gradient: 'from-brand-600 to-indigo-600',
    border: 'border-brand-500/30',
    lightBg: 'bg-brand-500/10',
    text: 'text-brand-600 dark:text-brand-400',
  },
  indigo: {
    primary: '#4f46e5',
    gradient: 'from-indigo-600 to-blue-600',
    border: 'border-indigo-500/30',
    lightBg: 'bg-indigo-500/10',
    text: 'text-indigo-600 dark:text-indigo-400',
  },
  emerald: {
    primary: '#10b981',
    gradient: 'from-emerald-600 to-teal-600',
    border: 'border-emerald-500/30',
    lightBg: 'bg-emerald-500/10',
    text: 'text-emerald-600 dark:text-emerald-400',
  },
  amber: {
    primary: '#f59e0b',
    gradient: 'from-amber-600 to-orange-600',
    border: 'border-amber-500/30',
    lightBg: 'bg-amber-500/10',
    text: 'text-amber-600 dark:text-amber-400',
  },
  slate: {
    primary: '#64748b',
    gradient: 'from-slate-700 to-zinc-800',
    border: 'border-slate-500/30',
    lightBg: 'bg-slate-500/10',
    text: 'text-slate-600 dark:text-slate-300',
  },
};

const PIE_COLORS = ['#611c69', '#4f46e5', '#06b6d4', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6'];

export default function CustomDashboardView({ customConfig, onSwitchToStandard }) {
  const { user, token } = useAuth();
  const { isDarkMode } = useTheme();
  const navigate = useNavigate();

  const [stats, setStats] = useState(null);
  const [actionableItems, setActionableItems] = useState([]);
  const [monthlyData, setMonthlyData] = useState([]);
  const [serviceSummary, setServiceSummary] = useState([]);
  const [statusDistribution, setStatusDistribution] = useState([]);
  const [notificationCenter, setNotificationCenter] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [activePieHover, setActivePieHover] = useState(null);

  const theme = ACCENT_COLORS[customConfig?.themeAccent] || ACCENT_COLORS.brand;
  const isCompact = customConfig?.density === 'compact';
  const activeWidgets = Array.isArray(customConfig?.widgets) ? customConfig.widgets : [];

  // High-Contrast Tooltip for Product Portfolio Donut Chart (Crystal Clear in Light & Dark Theme)
  const CustomPieTooltip = ({ active, payload }) => {
    if (!active || !payload || !payload.length) return null;
    const item = payload[0];
    const totalUnits = serviceSummary.reduce((acc, curr) => acc + (curr.count || 0), 0);
    const sharePct = totalUnits > 0 ? Math.round(((item.value || 0) / totalUnits) * 100) : 0;
    return (
      <div className="px-3.5 py-2.5 rounded-xl bg-slate-900/95 dark:bg-zinc-950/95 text-white shadow-2xl border border-slate-700/80 dark:border-white/20 text-xs backdrop-blur-xl pointer-events-none z-50">
        <div className="flex items-center gap-2 mb-1">
          <span
            className="w-2.5 h-2.5 rounded-full shrink-0"
            style={{ backgroundColor: item.payload?.fill || item.color }}
          />
          <span className="font-extrabold text-white text-xs">{item.name}</span>
        </div>
        <div className="flex items-center justify-between gap-4 text-[11px] text-slate-300 font-mono">
          <span>Contracts:</span>
          <span className="font-black text-emerald-400">{item.value} ({sharePct}%)</span>
        </div>
      </div>
    );
  };

  // High-Contrast Tooltip for 12-Month Area Chart
  const CustomAreaTooltip = ({ active, payload, label }) => {
    if (!active || !payload || !payload.length) return null;
    const rev = payload.find((p) => p.dataKey === 'revenue')?.value;
    return (
      <div className="px-3.5 py-2.5 rounded-xl bg-slate-900/95 dark:bg-zinc-950/95 text-white shadow-2xl border border-slate-700/80 dark:border-white/20 text-xs backdrop-blur-xl pointer-events-none z-50 min-w-[150px]">
        <p className="font-bold text-slate-300 text-[11px] border-b border-white/10 pb-1 mb-1.5">{label}</p>
        <div className="flex items-center justify-between gap-3 text-xs">
          <span className="text-slate-400 font-medium">Revenue:</span>
          <span className="font-mono font-black text-emerald-400">
            {rev != null ? formatCurrency(rev) : '—'}
          </span>
        </div>
      </div>
    );
  };

  const fetchDashboardData = async (isManual = false) => {
    if (isManual) setRefreshing(true);
    else setLoading(true);

    try {
      const headers = { Authorization: `Bearer ${token}` };
      const [statsRes, actionRes, monthlyRes, serviceRes, statusRes, notifRes] = await Promise.all([
        fetch('/api/dashboard/stats', { headers }).then((r) => (r.ok ? r.json() : null)),
        fetch('/api/dashboard/actionable-items?limit=15', { headers }).then((r) => (r.ok ? r.json() : [])),
        fetch('/api/dashboard/charts/monthly', { headers }).then((r) => (r.ok ? r.json() : [])),
        fetch('/api/dashboard/charts/services', { headers }).then((r) => (r.ok ? r.json() : { summary: [] })),
        fetch('/api/dashboard/charts/status', { headers }).then((r) => (r.ok ? r.json() : [])),
        fetch('/api/dashboard/notification-center', { headers }).then((r) => (r.ok ? r.json() : null)),
      ]);

      if (statsRes) setStats(statsRes);
      if (actionRes) setActionableItems(actionRes);
      if (monthlyRes) setMonthlyData(monthlyRes);
      if (serviceRes?.summary) setServiceSummary(serviceRes.summary);
      if (statusRes) setStatusDistribution(statusRes);
      if (notifRes) setNotificationCenter(notifRes);
    } catch (err) {
      console.error('Failed to load custom dashboard data:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    if (token) fetchDashboardData();
  }, [token]);

  if (loading) {
    return (
      <div className="w-full space-y-6 animate-fade-in pb-16">
        <div className="h-20 bg-slate-100 dark:bg-zinc-900 rounded-3xl animate-pulse" />
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 bg-slate-100 dark:bg-zinc-900 rounded-2xl animate-pulse" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="h-80 bg-slate-100 dark:bg-zinc-900 rounded-3xl animate-pulse" />
          <div className="h-80 bg-slate-100 dark:bg-zinc-900 rounded-3xl animate-pulse" />
        </div>
      </div>
    );
  }

  return (
    <div className="w-full space-y-6 animate-fade-in pb-16">
      {/* ── TOP ACTION & TITLE BAR ─────────────────────────────────────────── */}
      <div className="card p-6 border-slate-200/80 dark:border-white/10 shadow-xl relative overflow-hidden">
        <div className="absolute top-0 right-0 w-80 h-80 bg-brand-500/5 rounded-full blur-3xl -z-10 pointer-events-none" />

        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className={`p-3 rounded-2xl shadow-sm ${theme.lightBg} ${theme.text} border ${theme.border}`}>
              <Sparkles className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight">
                  {customConfig?.customTitle || `${user?.fullName || 'User'}'s Custom Workspace`}
                </h1>
                <span className="px-2 py-0.5 text-[10px] font-black uppercase tracking-wider rounded-md bg-brand-500/10 text-brand-600 dark:text-brand-400 border border-brand-500/20">
                  {customConfig?.templateName || 'Bespoke Layout'}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-medium mt-0.5 flex items-center gap-2">
                <span>Tailored for {user?.role ? user.role.replace('_', ' ') : 'Specialist'}</span>
                <span>•</span>
                <span>{activeWidgets.length} Active Widgets</span>
                <span>•</span>
                <span className="capitalize">{customConfig?.density || 'comfortable'} density</span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              onClick={() => fetchDashboardData(true)}
              disabled={refreshing}
              className="btn-secondary text-xs px-3 py-2 flex items-center gap-1.5 cursor-pointer"
              title="Refresh live data"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>

            {onSwitchToStandard && (
              <button
                onClick={onSwitchToStandard}
                className="btn-secondary text-xs px-3.5 py-2 flex items-center gap-1.5 text-slate-600 dark:text-slate-300 font-semibold cursor-pointer"
                title="Switch to Role Standard View"
              >
                <Layers className="w-3.5 h-3.5" />
                <span>Role Standard View</span>
              </button>
            )}

            <Link
              to="/settings?tab=custom_dashboard"
              className="btn-primary text-xs px-4 py-2 flex items-center gap-1.5 shadow-md shadow-brand-500/20 font-bold"
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>Customize in Settings</span>
            </Link>
          </div>
        </div>
      </div>

      {/* ── WIDGETS SECTION ────────────────────────────────────────────────── */}
      <div className="space-y-6">
        {/* 1. REVENUE VELOCITY KPI */}
        {activeWidgets.includes('kpi_revenue_velocity') && stats && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="card p-4 sm:p-5 border-slate-200/80 dark:border-white/10 shadow-sm relative overflow-hidden group">
              <span className="text-xs font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider block">
                Scoped Revenue
              </span>
              <p className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white mt-1">
                <RollingNumber value={formatCurrency(stats.revenue || 0)} />
              </p>
              <span className="text-xs text-emerald-600 dark:text-emerald-400 font-semibold flex items-center gap-0.5 mt-1.5">
                <ArrowUpRight className="w-3.5 h-3.5" /> All active contracts
              </span>
            </div>

            <div className="card p-4 sm:p-5 border-slate-200/80 dark:border-white/10 shadow-sm relative overflow-hidden group">
              <span className="text-xs font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider block">
                This Month Revenue
              </span>
              <p className="text-xl sm:text-2xl font-black text-brand-600 dark:text-brand-400 mt-1">
                <RollingNumber value={formatCurrency(stats.revenueThisMonth || 0)} />
              </p>
              <span className="text-xs text-slate-600 dark:text-slate-300 font-medium mt-1.5 block">
                Closed in current cycle
              </span>
            </div>

            <div className="card p-4 sm:p-5 border-slate-200/80 dark:border-white/10 shadow-sm relative overflow-hidden group">
              <span className="text-xs font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider block">
                Expected Pipeline
              </span>
              <p className="text-xl sm:text-2xl font-black text-indigo-600 dark:text-indigo-400 mt-1">
                <RollingNumber value={formatCurrency(stats.expectedRevenue || 0)} />
              </p>
              <span className="text-xs text-indigo-600 dark:text-indigo-400 font-semibold mt-1.5 block">
                Pending renewal value
              </span>
            </div>

            <div className="card p-4 sm:p-5 border-slate-200/80 dark:border-white/10 shadow-sm relative overflow-hidden group">
              <span className="text-xs font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider block">
                Conversion Rate
              </span>
              <p className="text-xl sm:text-2xl font-black text-emerald-600 dark:text-emerald-400 mt-1">
                <RollingNumber value={`${stats.conversionRate || 0}%`} />
              </p>
              <span className="text-xs text-slate-600 dark:text-slate-300 font-medium mt-1.5 block">
                Renewed vs expired ratio
              </span>
            </div>
          </div>
        )}

        {/* 2. CONTRACTS SUMMARY KPI */}
        {activeWidgets.includes('kpi_contracts_summary') && stats && (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div className="p-3.5 rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 shadow-2xs">
              <span className="text-xs font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider">Total Contracts</span>
              <p className="text-lg font-black text-slate-900 dark:text-white mt-0.5">{stats.total || 0}</p>
            </div>
            <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 shadow-2xs">
              <span className="text-xs font-bold text-emerald-700 dark:text-emerald-300 uppercase tracking-wider">Active</span>
              <p className="text-lg font-black text-emerald-600 dark:text-emerald-400 mt-0.5">{stats.active || 0}</p>
            </div>
            <div className="p-3.5 rounded-2xl bg-blue-500/10 border border-blue-500/20 shadow-2xs">
              <span className="text-xs font-bold text-blue-700 dark:text-blue-300 uppercase tracking-wider">Pending Renewal</span>
              <p className="text-lg font-black text-blue-600 dark:text-blue-400 mt-0.5">{stats.pending || 0}</p>
            </div>
            <div className="p-3.5 rounded-2xl bg-indigo-500/10 border border-indigo-500/20 shadow-2xs">
              <span className="text-xs font-bold text-indigo-700 dark:text-indigo-300 uppercase tracking-wider">Renewed</span>
              <p className="text-lg font-black text-indigo-600 dark:text-indigo-400 mt-0.5">{stats.renewed || 0}</p>
            </div>
            <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/20 shadow-2xs">
              <span className="text-xs font-bold text-rose-700 dark:text-rose-300 uppercase tracking-wider">Expired</span>
              <p className="text-lg font-black text-rose-600 dark:text-rose-400 mt-0.5">{stats.expired || 0}</p>
            </div>
          </div>
        )}

        {/* 3. PRIORITY ACTION PULSE */}
        {activeWidgets.includes('kpi_priority_pulse') && stats && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="card p-5 border-2 border-amber-500/40 dark:border-amber-400/40 bg-gradient-to-br from-amber-500/10 via-amber-500/5 to-transparent dark:from-amber-950/40 dark:via-zinc-900/90 dark:to-zinc-900/70 shadow-md hover:shadow-lg hover:border-amber-500/60 transition-all rounded-2xl flex items-center justify-between group">
              <div>
                <span className="text-xs font-black text-amber-800 dark:text-amber-300 uppercase tracking-wider flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-500 animate-pulse shadow-xs shadow-amber-500/50" />
                  Due Today
                </span>
                <p className="text-3xl font-black text-slate-900 dark:text-white mt-1.5 tracking-tight"><RollingNumber value={stats.dueToday || 0} /></p>
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-200 mt-1.5 flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500 dark:bg-amber-400 shrink-0" />
                  Expires before business end
                </p>
              </div>
              <div className="w-12 h-12 rounded-2xl bg-amber-500/15 dark:bg-amber-400/20 border border-amber-500/30 dark:border-amber-400/30 flex items-center justify-center text-amber-600 dark:text-amber-300 shrink-0 shadow-xs group-hover:scale-105 transition-transform">
                <Calendar className="w-6 h-6" />
              </div>
            </div>

            <div className="card p-5 border-2 border-blue-500/40 dark:border-blue-400/40 bg-gradient-to-br from-blue-500/10 via-blue-500/5 to-transparent dark:from-blue-950/40 dark:via-zinc-900/90 dark:to-zinc-900/70 shadow-md hover:shadow-lg hover:border-blue-500/60 transition-all rounded-2xl flex items-center justify-between group">
              <div>
                <span className="text-xs font-black text-blue-800 dark:text-blue-300 uppercase tracking-wider flex items-center gap-2">
                  <Clock className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  Due This Week (7 Days)
                </span>
                <p className="text-3xl font-black text-slate-900 dark:text-white mt-1.5 tracking-tight"><RollingNumber value={stats.dueThisWeek || 0} /></p>
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-200 mt-1.5 flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-blue-500 dark:bg-blue-400 shrink-0" />
                  Upcoming renewal deadlines
                </p>
              </div>
              <div className="w-12 h-12 rounded-2xl bg-blue-500/15 dark:bg-blue-400/20 border border-blue-500/30 dark:border-blue-400/30 flex items-center justify-center text-blue-600 dark:text-blue-300 shrink-0 shadow-xs group-hover:scale-105 transition-transform">
                <Clock className="w-6 h-6" />
              </div>
            </div>

            <div className="card p-5 border-2 border-rose-500/40 dark:border-rose-400/40 bg-gradient-to-br from-rose-500/10 via-rose-500/5 to-transparent dark:from-rose-950/40 dark:via-zinc-900/90 dark:to-zinc-900/70 shadow-md hover:shadow-lg hover:border-rose-500/60 transition-all rounded-2xl flex items-center justify-between group">
              <div>
                <span className="text-xs font-black text-rose-800 dark:text-rose-300 uppercase tracking-wider flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-ping shadow-xs shadow-rose-500/50" />
                  Overdue Escalations
                </span>
                <p className="text-3xl font-black text-rose-600 dark:text-rose-400 mt-1.5 tracking-tight"><RollingNumber value={stats.overdue || 0} /></p>
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-200 mt-1.5 flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-rose-500 dark:bg-rose-400 shrink-0" />
                  Requires urgent client salvage
                </p>
              </div>
              <div className="w-12 h-12 rounded-2xl bg-rose-500/15 dark:bg-rose-400/20 border border-rose-500/30 dark:border-rose-400/30 flex items-center justify-center text-rose-600 dark:text-rose-300 shrink-0 shadow-xs group-hover:scale-105 transition-transform">
                <AlertTriangle className="w-6 h-6" />
              </div>
            </div>
          </div>
        )}

        {/* 4. PIPELINE & QUOTE HEALTH */}
        {activeWidgets.includes('kpi_pipeline_health') && stats && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="card p-5 border-2 border-slate-200/90 dark:border-zinc-700/80 bg-white/70 dark:bg-zinc-900/80 shadow-md hover:shadow-lg transition-all rounded-2xl flex items-center justify-between group">
              <div>
                <span className="text-xs font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider block">Quotes Sent</span>
                <p className="text-2xl font-black text-slate-900 dark:text-white mt-1"><RollingNumber value={stats.quotesSent || 0} /></p>
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-200 mt-1.5">Awaiting commercial confirmation</p>
              </div>
              <div className="w-12 h-12 rounded-2xl bg-brand-500/15 dark:bg-brand-400/20 border border-brand-500/30 dark:border-brand-400/30 flex items-center justify-center text-brand-600 dark:text-brand-300 shrink-0 shadow-xs group-hover:scale-105 transition-transform">
                <FileText className="w-6 h-6" />
              </div>
            </div>

            <div className="card p-5 border-2 border-indigo-500/30 dark:border-indigo-500/30 bg-indigo-500/[0.04] dark:bg-indigo-950/30 shadow-md hover:shadow-lg transition-all rounded-2xl flex items-center justify-between group">
              <div>
                <span className="text-xs font-bold text-indigo-700 dark:text-indigo-300 uppercase tracking-wider block">Client Approvals Pending</span>
                <p className="text-2xl font-black text-indigo-600 dark:text-indigo-400 mt-1">
                  <RollingNumber value={stats.pendingClientApproval || 0} />
                </p>
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-200 mt-1.5">Proposal under client review</p>
              </div>
              <div className="w-12 h-12 rounded-2xl bg-indigo-500/15 dark:bg-indigo-400/20 border border-indigo-500/30 dark:border-indigo-400/30 flex items-center justify-center text-indigo-600 dark:text-indigo-300 shrink-0 shadow-xs group-hover:scale-105 transition-transform">
                <CheckCircle2 className="w-6 h-6" />
              </div>
            </div>

            <div className="card p-5 border-2 border-amber-500/30 dark:border-amber-500/30 bg-amber-500/[0.04] dark:bg-amber-950/30 shadow-md hover:shadow-lg transition-all rounded-2xl flex items-center justify-between group">
              <div>
                <span className="text-xs font-bold text-amber-700 dark:text-amber-300 uppercase tracking-wider block">Follow-ups Required</span>
                <p className="text-2xl font-black text-amber-600 dark:text-amber-400 mt-1">
                  <RollingNumber value={stats.pendingFollowups || 0} />
                </p>
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-200 mt-1.5">Scheduled client touches</p>
              </div>
              <div className="w-12 h-12 rounded-2xl bg-amber-500/15 dark:bg-amber-400/20 border border-amber-500/30 dark:border-amber-400/30 flex items-center justify-center text-amber-600 dark:text-amber-300 shrink-0 shadow-xs group-hover:scale-105 transition-transform">
                <PhoneCall className="w-6 h-6" />
              </div>
            </div>
          </div>
        )}

        {/* 5. FINANCIAL MARGINS (STRICTLY GUARDED) */}
        {activeWidgets.includes('kpi_financial_margins') && stats?.profit !== null && stats?.profit !== undefined && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="card p-5 border-2 border-emerald-500/30 dark:border-emerald-500/30 bg-emerald-500/10 dark:bg-emerald-950/30 shadow-md rounded-2xl">
              <span className="text-xs font-bold text-emerald-700 dark:text-emerald-300 uppercase tracking-wider block">
                Net Profit Contribution
              </span>
              <p className="text-2xl sm:text-3xl font-black text-emerald-600 dark:text-emerald-400 mt-1">
                <RollingNumber value={formatCurrency(stats.profit || 0)} />
              </p>
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-200 mt-1.5">
                Authorized leadership margin insights
              </p>
            </div>

            <div className="card p-5 border-2 border-rose-500/30 dark:border-rose-500/30 bg-rose-500/10 dark:bg-rose-950/30 shadow-md rounded-2xl">
              <span className="text-xs font-bold text-rose-700 dark:text-rose-300 uppercase tracking-wider block">
                Expired Contract Value Loss
              </span>
              <p className="text-2xl sm:text-3xl font-black text-rose-600 dark:text-rose-400 mt-1">
                <RollingNumber value={formatCurrency(stats.loss || 0)} />
              </p>
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-200 mt-1.5">
                Unrecovered expired contracts
              </p>
            </div>
          </div>
        )}

        {/* 6. CHARTS ROW */}
        {(activeWidgets.includes('chart_monthly_trend') || activeWidgets.includes('chart_service_distribution') || activeWidgets.includes('chart_status_breakdown')) && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Monthly Trend Chart */}
            {activeWidgets.includes('chart_monthly_trend') && (
              <div className={`card p-6 border-slate-200/80 dark:border-white/10 shadow-xl ${activeWidgets.includes('chart_service_distribution') ? 'lg:col-span-8' : 'lg:col-span-12'}`}>
                <div className="flex items-center justify-between pb-4 mb-4 border-b border-slate-100 dark:border-white/10">
                  <div className="flex items-center gap-2">
                    <BarChart3 className="w-5 h-5 text-brand-500" />
                    <div>
                      <h3 className="text-sm font-black text-slate-900 dark:text-white">12-Month Renewals & Revenue Trajectory</h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400">Monthly contract volume and closed revenue run-rate.</p>
                    </div>
                  </div>
                </div>

                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={monthlyData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                      <defs>
                        <linearGradient id="customRevGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#611c69" stopOpacity={0.6} />
                          <stop offset="95%" stopColor="#611c69" stopOpacity={0.0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={isDarkMode ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)'} />
                      <XAxis dataKey="month" tick={{ fontSize: 11, fill: isDarkMode ? '#94a3b8' : '#64748b' }} stroke={isDarkMode ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)'} />
                      <YAxis tick={{ fontSize: 11, fill: isDarkMode ? '#94a3b8' : '#64748b' }} stroke={isDarkMode ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)'} tickFormatter={(val) => `₹${(val / 100000).toFixed(0)}L`} />
                      <RechartsTooltip content={<CustomAreaTooltip />} />
                      <Area type="monotone" dataKey="revenue" stroke="#611c69" strokeWidth={2.5} fillOpacity={1} fill="url(#customRevGrad)" />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}

            {/* Service / Product Distribution */}
            {activeWidgets.includes('chart_service_distribution') && (
              <div className="card p-6 border-slate-200/80 dark:border-white/10 shadow-xl lg:col-span-4 flex flex-col justify-between">
                <div className="flex items-center gap-2 pb-4 mb-2 border-b border-slate-100 dark:border-white/10">
                  <PieIcon className="w-5 h-5 text-indigo-500" />
                  <div>
                    <h3 className="text-sm font-black text-slate-900 dark:text-white">Product Portfolio Share</h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">Share of contracts by product tier.</p>
                  </div>
                </div>

                <div className="h-56 w-full relative flex items-center justify-center">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={serviceSummary.slice(0, 6)}
                        dataKey="count"
                        nameKey="service"
                        cx="50%"
                        cy="50%"
                        innerRadius={52}
                        outerRadius={78}
                        paddingAngle={3}
                        onMouseEnter={(_, idx) => setActivePieHover(serviceSummary.slice(0, 6)[idx])}
                        onMouseLeave={() => setActivePieHover(null)}
                      >
                        {serviceSummary.slice(0, 6).map((_, idx) => (
                          <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} className="cursor-pointer transition-opacity hover:opacity-85" />
                        ))}
                      </Pie>
                      <RechartsTooltip content={<CustomPieTooltip />} />
                    </PieChart>
                  </ResponsiveContainer>

                  {/* Central Donut Stat */}
                  <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center px-2">
                    <span className="text-[10px] font-extrabold uppercase text-slate-500 dark:text-slate-400 tracking-wider truncate max-w-[85px]">
                      {activePieHover ? activePieHover.service : 'Total'}
                    </span>
                    <p className="text-base font-black text-slate-900 dark:text-white leading-tight">
                      {activePieHover ? activePieHover.count : serviceSummary.reduce((acc, c) => acc + (c.count || 0), 0)}
                    </p>
                    <span className="text-[9px] font-semibold text-slate-400 dark:text-slate-500">
                      contracts
                    </span>
                  </div>
                </div>

                <div className="space-y-1.5 mt-3 pt-3 border-t border-slate-100 dark:border-white/10">
                  {serviceSummary.slice(0, 5).map((item, idx) => (
                    <div key={idx} className="flex items-center justify-between text-xs py-0.5">
                      <span className="flex items-center gap-2 truncate text-slate-700 dark:text-slate-200 font-medium">
                        <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: PIE_COLORS[idx % PIE_COLORS.length] }} />
                        <span className="truncate max-w-[130px]">{item.service}</span>
                      </span>
                      <span className="font-bold text-slate-900 dark:text-white font-mono">{item.count}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* 7. PRIORITY ACTION QUEUE TABLE */}
        {activeWidgets.includes('table_action_queue') && (
          <div className="card p-6 border-slate-200/80 dark:border-white/10 shadow-xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-white/10">
              <div className="flex items-center gap-2">
                <Target className="w-5 h-5 text-brand-500" />
                <div>
                  <h3 className="text-sm font-black text-slate-900 dark:text-white">Priority Action Queue</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Urgent renewal follow-ups, calls, and quote signatures.</p>
                </div>
              </div>
              <Link to="/renewals" className="text-xs font-bold text-brand-600 dark:text-brand-400 hover:underline flex items-center gap-1">
                View All Renewals <ChevronRight className="w-3.5 h-3.5" />
              </Link>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-zinc-800 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                    <th className="py-2.5 px-3">Contract / Client</th>
                    <th className="py-2.5 px-3">Product</th>
                    <th className="py-2.5 px-3">Expiry Date</th>
                    <th className="py-2.5 px-3">Value</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-zinc-800/60 text-xs">
                  {actionableItems.slice(0, isCompact ? 5 : 10).map((item) => (
                    <tr key={item.id} className="hover:bg-slate-50 dark:hover:bg-zinc-900/50 transition">
                      <td className="py-3 px-3">
                        <p className="font-bold text-slate-900 dark:text-white truncate max-w-xs">{item.client_name}</p>
                        <span className="text-[10px] font-mono text-slate-400">{item.unique_id}</span>
                      </td>
                      <td className="py-3 px-3 text-slate-600 dark:text-slate-300">{item.service}</td>
                      <td className="py-3 px-3">
                        <span className="font-medium text-slate-700 dark:text-slate-300">{formatDate(item.renewal_date)}</span>
                      </td>
                      <td className="py-3 px-3 font-bold text-slate-900 dark:text-white">
                        {formatCurrency(item.value)}
                      </td>
                      <td className="py-3 px-3">
                        <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${item.status === 'Active' ? 'bg-emerald-500/15 text-emerald-600' : item.status === 'Expired' ? 'bg-rose-500/15 text-rose-600' : 'bg-blue-500/15 text-blue-600'}`}>
                          {item.status}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-right">
                        <Link
                          to={`/renewals?search=${item.unique_id}`}
                          className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-slate-800 dark:text-zinc-200 transition"
                        >
                          Open
                        </Link>
                      </td>
                    </tr>
                  ))}
                  {actionableItems.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-400 text-xs">
                        No urgent items pending in your queue right now. Great job!
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
