import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  Monitor,
  Laptop,
  Tablet,
  Smartphone,
  Maximize2,
  Minimize2,
  X,
  Sparkles,
  Lock,
  RotateCw,
  Trash2,
  ArrowUp,
  ArrowDown,
  ArrowUpRight,
  TrendingUp,
  Target,
  ShieldAlert,
  DollarSign,
  Calendar,
  Clock,
  AlertTriangle,
  FileText,
  PieChart as PieIcon,
  BarChart3,
  Layers,
  CheckCircle2,
  Plus,
  PhoneCall,
  Send,
  Eye,
  Sliders,
  Palette,
  Check,
  ZoomIn,
  ZoomOut,
  SlidersHorizontal,
  Save,
  HelpCircle,
} from 'lucide-react';
import { formatCurrency, formatDate } from '../../utils/formatters';

const ACCENT_COLORS = {
  brand: {
    primary: '#611c69',
    gradient: 'from-brand-600 to-indigo-600',
    border: 'border-brand-500/30',
    lightBg: 'bg-brand-500/10',
    text: 'text-brand-600 dark:text-brand-400',
    badge: 'bg-brand-500/15 text-brand-700 dark:text-brand-300',
  },
  indigo: {
    primary: '#4f46e5',
    gradient: 'from-indigo-600 to-blue-600',
    border: 'border-indigo-500/30',
    lightBg: 'bg-indigo-500/10',
    text: 'text-indigo-600 dark:text-indigo-400',
    badge: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300',
  },
  emerald: {
    primary: '#10b981',
    gradient: 'from-emerald-600 to-teal-600',
    border: 'border-emerald-500/30',
    lightBg: 'bg-emerald-500/10',
    text: 'text-emerald-600 dark:text-emerald-400',
    badge: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  },
  amber: {
    primary: '#f59e0b',
    gradient: 'from-amber-600 to-orange-600',
    border: 'border-amber-500/30',
    lightBg: 'bg-amber-500/10',
    text: 'text-amber-600 dark:text-amber-400',
    badge: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  },
  slate: {
    primary: '#64748b',
    gradient: 'from-slate-700 to-zinc-800',
    border: 'border-slate-500/30',
    lightBg: 'bg-slate-500/10',
    text: 'text-slate-600 dark:text-slate-300',
    badge: 'bg-slate-500/15 text-slate-700 dark:text-slate-300',
  },
};

const THEME_OPTIONS = [
  { id: 'brand', label: 'Brand Violet', colorClass: 'bg-[#611c69]' },
  { id: 'indigo', label: 'Indigo Velocity', colorClass: 'bg-indigo-600' },
  { id: 'emerald', label: 'Emerald Growth', colorClass: 'bg-emerald-600' },
  { id: 'amber', label: 'Amber Warmth', colorClass: 'bg-amber-500' },
  { id: 'slate', label: 'Slate Modern', colorClass: 'bg-slate-700' },
];

export default function LiveDashboardMockupPreview({
  config,
  availableWidgets = [],
  user,
  statsData = null,
  onRemoveWidget,
  onAddWidget,
  onMoveWidget,
  onUpdateConfig,
  onSaveConfig,
  saving = false,
  onScrollToCatalog,
}) {
  const [deviceMode, setDeviceMode] = useState('desktop'); // 'desktop' | 'laptop' | 'tablet' | 'mobile'
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [interactiveMode, setInteractiveMode] = useState('design'); // 'design' | 'simulator'
  const [zoomLevel, setZoomLevel] = useState(100); // 75, 100, 125
  const [isWidgetDrawerOpen, setIsWidgetDrawerOpen] = useState(false);
  const [simulatedPulse, setSimulatedPulse] = useState(false);

  const activeWidgetIds = Array.isArray(config?.widgets) ? config.widgets : [];
  const theme = ACCENT_COLORS[config?.themeAccent] || ACCENT_COLORS.brand;
  const isCompact = config?.density === 'compact';

  // Handle ESC key to exit fullscreen smoothly
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && isFullscreen) {
        setIsFullscreen(false);
        setIsWidgetDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isFullscreen]);

  // Lock body scroll when fullscreen is active
  useEffect(() => {
    if (isFullscreen) {
      const originalOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      return () => {
        document.body.style.overflow = originalOverflow;
      };
    }
  }, [isFullscreen]);

  // Realistic sample data for fallback
  const fallbackStats = {
    revenue: 14250000,
    revenueThisMonth: 2450000,
    expectedRevenue: 5800000,
    conversionRate: '92.4',
    total: 48,
    active: 31,
    pending: 7,
    renewed: 8,
    expired: 2,
    dueToday: 2,
    dueThisWeek: 6,
    overdue: 3,
    quotesSent: 9,
    pendingClientApproval: 4,
    pendingFollowups: 5,
    profit: 4280000,
    profitMargin: '30.0',
    atRiskRevenue: 890000,
    totalReceivables: 4500000,
    invoiced: 1200000,
    overdueCollections: 650000,
  };

  const s = statsData || fallbackStats;

  // Realistic sample table items
  const sampleActionRows = [
    { client: 'Acme Enterprise Corp', service: 'AWS Cloud Infra', days: '2d left', status: 'Due Soon', value: '₹4,50,000', badgeClass: 'bg-amber-500/10 text-amber-600' },
    { client: 'TechNova Solutions', service: 'Microsoft 365 E5', days: 'Expired 3d', status: 'Overdue', value: '₹1,85,000', badgeClass: 'bg-rose-500/10 text-rose-600' },
    { client: 'Apex Logistics Ltd', service: 'Firewall & VPN Gateway', days: '4d left', status: 'Pending Approval', value: '₹8,20,000', badgeClass: 'bg-blue-500/10 text-blue-600' },
  ];

  // Simulated live refresh trigger
  const triggerSimulatedRefresh = () => {
    setSimulatedPulse(true);
    setTimeout(() => setSimulatedPulse(false), 800);
  };

  // Device width constraints for mockup container
  const getDeviceContainerClass = () => {
    switch (deviceMode) {
      case 'mobile':
        return 'max-w-[390px] w-full';
      case 'tablet':
        return 'max-w-[768px] w-full';
      case 'laptop':
        return 'max-w-[1040px] w-full';
      case 'desktop':
      default:
        return 'w-full';
    }
  };

  // Render individual widget mockup card
  const renderWidgetMockup = (wId, idx) => {
    const meta = availableWidgets.find((w) => w.id === wId);
    const widgetTitle = meta ? meta.title : wId;

    return (
      <div
        key={wId}
        className={`group relative rounded-2xl border bg-white/95 dark:bg-zinc-900/95 shadow-xs transition-all duration-200 ${
          isCompact ? 'p-3' : 'p-4'
        } ${
          interactiveMode === 'design'
            ? 'border-slate-200/90 dark:border-white/10 hover:border-brand-500/60 hover:shadow-lg'
            : 'border-slate-200/60 dark:border-white/5 hover:border-brand-500/30'
        }`}
      >
        {/* Design Mode: Floating Overlay Controls (Reorder & Remove) */}
        {interactiveMode === 'design' && (
          <div className="absolute top-2 right-2 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity z-20">
            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-slate-900/90 text-white backdrop-blur-xs shadow-xs">
              {widgetTitle}
            </span>

            {onMoveWidget && (
              <div className="flex items-center bg-slate-800 rounded-md p-0.5 shadow-xs">
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={(e) => {
                    e.stopPropagation();
                    onMoveWidget(idx, -1);
                  }}
                  className="p-1 rounded text-slate-300 hover:text-white disabled:opacity-30 transition cursor-pointer"
                  title="Move Up"
                >
                  <ArrowUp className="w-2.5 h-2.5" />
                </button>
                <button
                  type="button"
                  disabled={idx === activeWidgetIds.length - 1}
                  onClick={(e) => {
                    e.stopPropagation();
                    onMoveWidget(idx, 1);
                  }}
                  className="p-1 rounded text-slate-300 hover:text-white disabled:opacity-30 transition cursor-pointer"
                  title="Move Down"
                >
                  <ArrowDown className="w-2.5 h-2.5" />
                </button>
              </div>
            )}

            {onRemoveWidget && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onRemoveWidget(wId);
                }}
                className="p-1 rounded-md bg-rose-500 text-white hover:bg-rose-600 transition shadow-xs cursor-pointer"
                title="Remove this widget from dashboard"
              >
                <Trash2 className="w-2.5 h-2.5" />
              </button>
            )}
          </div>
        )}

        {/* 1. KPI REVENUE VELOCITY */}
        {wId === 'kpi_revenue_velocity' && (
          <div>
            <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-100 dark:border-zinc-800">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-zinc-400 flex items-center gap-1">
                <TrendingUp className="w-3 h-3 text-brand-500" /> Revenue Velocity
              </span>
              <span className="text-[9px] font-bold text-emerald-600 bg-emerald-500/10 px-1.5 py-0.5 rounded">
                +14.2% YoY
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div className="p-2 rounded-xl bg-slate-50 dark:bg-zinc-800/60 hover:bg-brand-500/5 transition">
                <span className="text-[9px] text-slate-400 font-semibold block">Scoped Revenue</span>
                <span className="text-xs font-black text-slate-900 dark:text-white">
                  {formatCurrency(s.revenue)}
                </span>
              </div>
              <div className="p-2 rounded-xl bg-brand-500/5 dark:bg-brand-500/10 hover:bg-brand-500/15 transition">
                <span className="text-[9px] text-brand-600 dark:text-brand-400 font-semibold block">This Month</span>
                <span className="text-xs font-black text-brand-600 dark:text-brand-400">
                  {formatCurrency(s.revenueThisMonth)}
                </span>
              </div>
              <div className="p-2 rounded-xl bg-indigo-500/5 dark:bg-indigo-500/10 hover:bg-indigo-500/15 transition">
                <span className="text-[9px] text-indigo-500 font-semibold block">Expected</span>
                <span className="text-xs font-black text-indigo-600 dark:text-indigo-400">
                  {formatCurrency(s.expectedRevenue)}
                </span>
              </div>
              <div className="p-2 rounded-xl bg-emerald-500/5 dark:bg-emerald-500/10 hover:bg-emerald-500/15 transition">
                <span className="text-[9px] text-emerald-600 font-semibold block">Conversion</span>
                <span className="text-xs font-black text-emerald-600">
                  {s.conversionRate}%
                </span>
              </div>
            </div>
          </div>
        )}

        {/* 2. CONTRACTS SUMMARY */}
        {wId === 'kpi_contracts_summary' && (
          <div>
            <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-100 dark:border-zinc-800">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-zinc-400 flex items-center gap-1">
                <Layers className="w-3 h-3 text-brand-500" /> Contract Portfolio
              </span>
              <span className="text-[9px] text-slate-400 font-semibold">
                {s.total} Total Records
              </span>
            </div>
            <div className="grid grid-cols-5 gap-1.5 text-center">
              <div className="p-1.5 rounded-xl bg-slate-100 dark:bg-zinc-800">
                <span className="text-[8px] text-slate-500 font-bold block">Total</span>
                <span className="text-xs font-black text-slate-900 dark:text-white">{s.total}</span>
              </div>
              <div className="p-1.5 rounded-xl bg-emerald-500/10">
                <span className="text-[8px] text-emerald-600 font-bold block">Active</span>
                <span className="text-xs font-black text-emerald-600">{s.active}</span>
              </div>
              <div className="p-1.5 rounded-xl bg-blue-500/10">
                <span className="text-[8px] text-blue-600 font-bold block">Pending</span>
                <span className="text-xs font-black text-blue-600">{s.pending}</span>
              </div>
              <div className="p-1.5 rounded-xl bg-indigo-500/10">
                <span className="text-[8px] text-indigo-600 font-bold block">Renewed</span>
                <span className="text-xs font-black text-indigo-600">{s.renewed}</span>
              </div>
              <div className="p-1.5 rounded-xl bg-rose-500/10">
                <span className="text-[8px] text-rose-600 font-bold block">Expired</span>
                <span className="text-xs font-black text-rose-600">{s.expired}</span>
              </div>
            </div>
          </div>
        )}

        {/* 3. PRIORITY PULSE */}
        {wId === 'kpi_priority_pulse' && (
          <div>
            <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-100 dark:border-zinc-800">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-zinc-400 flex items-center gap-1">
                <Target className="w-3 h-3 text-amber-500" /> Priority Pulse
              </span>
              <span className="text-[9px] text-amber-600 font-bold flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" /> Live Monitor
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div className="p-2 rounded-xl bg-amber-500/10 border border-amber-500/20">
                <span className="text-[8px] font-bold text-amber-700 dark:text-amber-400 block">Due Today</span>
                <span className="text-sm font-black text-amber-700 dark:text-amber-400">{s.dueToday}</span>
              </div>
              <div className="p-2 rounded-xl bg-blue-500/10 border border-blue-500/20">
                <span className="text-[8px] font-bold text-blue-700 dark:text-blue-400 block">Due 7 Days</span>
                <span className="text-sm font-black text-blue-700 dark:text-blue-400">{s.dueThisWeek}</span>
              </div>
              <div className="p-2 rounded-xl bg-rose-500/10 border border-rose-500/20">
                <span className="text-[8px] font-bold text-rose-700 dark:text-rose-400 block">Overdue</span>
                <span className="text-sm font-black text-rose-600 dark:text-rose-400">{s.overdue}</span>
              </div>
            </div>
          </div>
        )}

        {/* 4. PIPELINE HEALTH */}
        {wId === 'kpi_pipeline_health' && (
          <div>
            <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-100 dark:border-zinc-800">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-zinc-400 flex items-center gap-1">
                <FileText className="w-3 h-3 text-indigo-500" /> Pipeline & Quotes
              </span>
              <span className="text-[9px] text-slate-400 font-semibold">Commercial</span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div className="p-2 rounded-xl bg-slate-50 dark:bg-zinc-800/60">
                <span className="text-[8px] text-slate-400 font-bold block">Quotes Sent</span>
                <span className="text-sm font-black text-slate-900 dark:text-white">{s.quotesSent}</span>
              </div>
              <div className="p-2 rounded-xl bg-slate-50 dark:bg-zinc-800/60">
                <span className="text-[8px] text-slate-400 font-bold block">Client Approvals</span>
                <span className="text-sm font-black text-slate-900 dark:text-white">{s.pendingClientApproval}</span>
              </div>
              <div className="p-2 rounded-xl bg-slate-50 dark:bg-zinc-800/60">
                <span className="text-[8px] text-slate-400 font-bold block">Pending Followups</span>
                <span className="text-sm font-black text-slate-900 dark:text-white">{s.pendingFollowups}</span>
              </div>
            </div>
          </div>
        )}

        {/* 5. FINANCIAL MARGINS */}
        {wId === 'kpi_financial_margins' && (
          <div>
            <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-100 dark:border-zinc-800">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-zinc-400 flex items-center gap-1">
                <DollarSign className="w-3 h-3 text-emerald-500" /> Margins & Churn Risk
              </span>
              <span className="text-[9px] text-emerald-600 font-bold">Scoped</span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div className="p-2 rounded-xl bg-emerald-500/10">
                <span className="text-[8px] font-bold text-emerald-600 block">Gross Profit</span>
                <span className="text-xs font-black text-emerald-600">{formatCurrency(s.profit)}</span>
              </div>
              <div className="p-2 rounded-xl bg-blue-500/10">
                <span className="text-[8px] font-bold text-blue-600 block">Net Margin %</span>
                <span className="text-xs font-black text-blue-600">{s.profitMargin}%</span>
              </div>
              <div className="p-2 rounded-xl bg-rose-500/10">
                <span className="text-[8px] font-bold text-rose-600 block">At-Risk Churn</span>
                <span className="text-xs font-black text-rose-600">{formatCurrency(s.atRiskRevenue)}</span>
              </div>
            </div>
          </div>
        )}

        {/* 6. COLLECTIONS OVERVIEW */}
        {wId === 'kpi_collections_overview' && (
          <div>
            <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-100 dark:border-zinc-800">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-zinc-400 flex items-center gap-1">
                <ShieldAlert className="w-3 h-3 text-amber-500" /> Cashflow & Invoices
              </span>
              <span className="text-[9px] text-amber-600 font-bold">Billing</span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div className="p-2 rounded-xl bg-slate-50 dark:bg-zinc-800/60">
                <span className="text-[8px] text-slate-400 font-bold block">Receivables</span>
                <span className="text-xs font-black text-slate-900 dark:text-white">{formatCurrency(s.totalReceivables)}</span>
              </div>
              <div className="p-2 rounded-xl bg-indigo-500/10">
                <span className="text-[8px] text-indigo-600 font-bold block">Invoiced</span>
                <span className="text-xs font-black text-indigo-600">{formatCurrency(s.invoiced)}</span>
              </div>
              <div className="p-2 rounded-xl bg-rose-500/10">
                <span className="text-[8px] text-rose-600 font-bold block">Overdue Cash</span>
                <span className="text-xs font-black text-rose-600">{formatCurrency(s.overdueCollections)}</span>
              </div>
            </div>
          </div>
        )}

        {/* 7. CHART: MONTHLY TREND */}
        {wId === 'chart_monthly_trend' && (
          <div>
            <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-100 dark:border-zinc-800">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-zinc-400 flex items-center gap-1">
                <BarChart3 className="w-3 h-3 text-brand-500" /> 12-Month Revenue Velocity
              </span>
              <span className="text-[9px] font-semibold text-slate-400">Monthly</span>
            </div>
            <div className="h-20 w-full relative flex items-end justify-between gap-1 pt-4 px-1">
              <svg className="w-full h-16 overflow-visible" viewBox="0 0 300 60" preserveAspectRatio="none">
                <defs>
                  <linearGradient id="fullMiniChartGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#611c69" stopOpacity="0.4" />
                    <stop offset="100%" stopColor="#611c69" stopOpacity="0.0" />
                  </linearGradient>
                </defs>
                <path
                  d="M0,45 C40,40 60,25 100,28 C140,31 160,15 200,10 C240,6 270,18 300,5 L300,60 L0,60 Z"
                  fill="url(#fullMiniChartGrad)"
                />
                <path
                  d="M0,45 C40,40 60,25 100,28 C140,31 160,15 200,10 C240,6 270,18 300,5"
                  fill="none"
                  stroke="#611c69"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />
                <circle cx="200" cy="10" r="3" fill="#611c69" className="animate-pulse" />
                <circle cx="300" cy="5" r="3.5" fill="#4f46e5" />
              </svg>
            </div>
            <div className="flex justify-between text-[8px] text-slate-400 mt-1 font-semibold px-1">
              <span>Nov '25</span>
              <span>Jan '26</span>
              <span>Mar '26</span>
              <span>May '26</span>
              <span>Oct '26</span>
            </div>
          </div>
        )}

        {/* 8. CHART: SERVICE DISTRIBUTION */}
        {wId === 'chart_service_distribution' && (
          <div>
            <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-100 dark:border-zinc-800">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-zinc-400 flex items-center gap-1">
                <PieIcon className="w-3 h-3 text-indigo-500" /> Service Category Mix
              </span>
              <span className="text-[9px] font-semibold text-slate-400">Share</span>
            </div>
            <div className="flex items-center justify-around py-1">
              <div className="relative w-14 h-14 flex items-center justify-center">
                <svg className="w-14 h-14 -rotate-90" viewBox="0 0 36 36">
                  <path
                    className="text-brand-600"
                    strokeWidth="4"
                    strokeDasharray="45, 100"
                    stroke="currentColor"
                    fill="none"
                    d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                  />
                  <path
                    className="text-indigo-500"
                    strokeWidth="4"
                    strokeDasharray="25, 100"
                    strokeDashoffset="-45"
                    stroke="currentColor"
                    fill="none"
                    d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                  />
                  <path
                    className="text-emerald-500"
                    strokeWidth="4"
                    strokeDasharray="20, 100"
                    strokeDashoffset="-70"
                    stroke="currentColor"
                    fill="none"
                    d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                  />
                  <path
                    className="text-amber-500"
                    strokeWidth="4"
                    strokeDasharray="10, 100"
                    strokeDashoffset="-90"
                    stroke="currentColor"
                    fill="none"
                    d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                  />
                </svg>
                <span className="absolute text-[9px] font-black text-slate-800 dark:text-white">100%</span>
              </div>
              <div className="space-y-1 text-[9px]">
                <div className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-brand-600" />
                  <span className="font-semibold text-slate-600 dark:text-zinc-300">Cloud Infra (45%)</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-indigo-500" />
                  <span className="font-semibold text-slate-600 dark:text-zinc-300">SaaS Licenses (25%)</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-500" />
                  <span className="font-semibold text-slate-600 dark:text-zinc-300">Security & Firewalls (20%)</span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 9. CHART: STATUS BREAKDOWN */}
        {wId === 'chart_status_breakdown' && (
          <div>
            <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-100 dark:border-zinc-800">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-zinc-400 flex items-center gap-1">
                <CheckCircle2 className="w-3 h-3 text-emerald-500" /> Contract Lifecycle Status
              </span>
              <span className="text-[9px] font-semibold text-slate-400">Pipeline Ratio</span>
            </div>
            <div className="space-y-1.5 pt-1">
              <div>
                <div className="flex justify-between text-[8px] font-bold text-slate-600 dark:text-zinc-300 mb-0.5">
                  <span>Active & Current</span>
                  <span>65%</span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-zinc-800 overflow-hidden">
                  <div className="h-full bg-emerald-500 rounded-full" style={{ width: '65%' }} />
                </div>
              </div>
              <div>
                <div className="flex justify-between text-[8px] font-bold text-slate-600 dark:text-zinc-300 mb-0.5">
                  <span>Pending Renewal</span>
                  <span>22%</span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-zinc-800 overflow-hidden">
                  <div className="h-full bg-blue-500 rounded-full" style={{ width: '22%' }} />
                </div>
              </div>
              <div>
                <div className="flex justify-between text-[8px] font-bold text-slate-600 dark:text-zinc-300 mb-0.5">
                  <span>At Risk / Expired</span>
                  <span>13%</span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-zinc-800 overflow-hidden">
                  <div className="h-full bg-rose-500 rounded-full" style={{ width: '13%' }} />
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 10. TABLE WIDGETS */}
        {wId.startsWith('table_') && (
          <div>
            <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-100 dark:border-zinc-800">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-zinc-400 flex items-center gap-1">
                <FileText className="w-3 h-3 text-brand-500" /> {widgetTitle}
              </span>
              <span className="text-[8px] font-bold px-1.5 py-0.5 rounded bg-brand-500/10 text-brand-600">
                Live Feed
              </span>
            </div>
            <div className="space-y-1.5">
              {sampleActionRows.map((row, rIdx) => (
                <div
                  key={rIdx}
                  className="flex items-center justify-between gap-2 p-1.5 rounded-xl bg-slate-50 dark:bg-zinc-800/60 hover:bg-slate-100 dark:hover:bg-zinc-800 transition"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-[10px] font-black text-slate-900 dark:text-white truncate">
                      {row.client}
                    </p>
                    <p className="text-[8px] text-slate-400 truncate">{row.service}</p>
                  </div>
                  <div className="text-right flex items-center gap-2">
                    <span className="text-[9px] font-black text-slate-900 dark:text-white">
                      {row.value}
                    </span>
                    <span className={`text-[8px] font-bold px-1.5 py-0.5 rounded ${row.badgeClass}`}>
                      {row.status}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  };

  // Reusable core canvas inside browser chrome
  const renderDashboardCanvas = () => (
    <div
      className={`transition-all duration-300 mx-auto ${getDeviceContainerClass()}`}
      style={{
        transform: zoomLevel !== 100 ? `scale(${zoomLevel / 100})` : 'none',
        transformOrigin: 'top center',
      }}
    >
      {/* Mobile Frame Outer Shell (when in mobile mode) */}
      {deviceMode === 'mobile' && (
        <div className="h-6 bg-slate-900 rounded-t-2xl flex items-center justify-between px-6 text-[10px] text-slate-400 border-b border-slate-800 select-none">
          <span>9:41</span>
          <div className="w-14 h-3 bg-black rounded-full" />
          <span>5G 100%</span>
        </div>
      )}

      {/* Live Dashboard Header Inside Canvas */}
      <div className="rounded-2xl border border-slate-200/80 dark:border-white/10 bg-white/90 dark:bg-zinc-900/90 p-4 shadow-sm backdrop-blur-md mb-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className={`w-9 h-9 rounded-xl flex items-center justify-center font-black text-white shadow-sm bg-gradient-to-br ${theme.gradient}`}
            >
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h4 className="text-sm font-black text-slate-900 dark:text-white tracking-tight">
                  {config?.customTitle || `${user?.fullName || 'User'}'s Custom Workspace`}
                </h4>
                <span className={`px-2 py-0.5 text-[9px] font-black uppercase rounded-md ${theme.badge}`}>
                  {config?.templateName || 'Bespoke View'}
                </span>
              </div>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 font-medium mt-0.5">
                {activeWidgetIds.length} widgets active • {config?.density || 'comfortable'} density • Role: {user?.role || 'Admin'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={triggerSimulatedRefresh}
              className={`text-[10px] font-bold px-2 py-1 rounded-lg bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 border border-slate-200 dark:border-zinc-700 hover:text-brand-600 flex items-center gap-1 transition cursor-pointer ${
                simulatedPulse ? 'animate-spin text-brand-600' : ''
              }`}
              title="Trigger simulated live data refresh"
            >
              <RotateCw className="w-3 h-3" />
              <span>{simulatedPulse ? 'Syncing...' : 'Live Sync'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Widgets Grid */}
      {activeWidgetIds.length === 0 ? (
        <div className="p-8 text-center rounded-2xl border-2 border-dashed border-slate-300 dark:border-zinc-800 bg-white/40 dark:bg-zinc-900/40 space-y-3">
          <Sliders className="w-8 h-8 mx-auto text-slate-400 animate-bounce" />
          <p className="text-xs font-bold text-slate-700 dark:text-slate-300">
            No widgets selected for your dashboard yet.
          </p>
          <p className="text-[11px] text-slate-400 max-w-sm mx-auto">
            Choose widgets from the catalog or open the Manage Widgets drawer.
          </p>
          {onScrollToCatalog && (
            <button
              type="button"
              onClick={() => {
                if (isFullscreen) setIsWidgetDrawerOpen(true);
                else onScrollToCatalog();
              }}
              className="btn-primary text-xs px-3 py-1.5 inline-flex items-center gap-1.5 shadow-sm font-bold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{isFullscreen ? 'Open Widget Drawer' : 'Browse Widget Catalog'}</span>
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {activeWidgetIds.map((wId, idx) => renderWidgetMockup(wId, idx))}

          {/* Quick Add Button at Bottom of Canvas */}
          <button
            type="button"
            onClick={() => {
              if (isFullscreen) setIsWidgetDrawerOpen(true);
              else if (onScrollToCatalog) onScrollToCatalog();
            }}
            className="w-full py-2.5 rounded-2xl border border-dashed border-slate-300 dark:border-zinc-800 hover:border-brand-500/60 hover:bg-brand-500/5 text-slate-500 hover:text-brand-600 dark:text-zinc-400 dark:hover:text-brand-400 transition text-[11px] font-bold flex items-center justify-center gap-2 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{isFullscreen ? 'Manage / Add More Widgets' : 'Add More Widgets from Catalog'}</span>
          </button>
        </div>
      )}
    </div>
  );

  // ─────────────────────────────────────────────────────────────────────────────
  // 1. INLINE VIEW (Rendered inside the Settings card)
  // ─────────────────────────────────────────────────────────────────────────────
  const inlineView = (
    <div className="w-full bg-slate-900 rounded-3xl shadow-2xl border border-slate-700/60 overflow-hidden flex flex-col">
      {/* Chrome Header */}
      <div className="bg-slate-950 px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3 select-none">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-full bg-[#ff5f56] inline-block shadow-xs" />
            <span className="w-3 h-3 rounded-full bg-[#ffbd2e] inline-block shadow-xs" />
            <span className="w-3 h-3 rounded-full bg-[#27c93f] inline-block shadow-xs" />
          </div>

          <div className="hidden sm:flex items-center gap-1.5 px-3 py-1 rounded-lg bg-slate-900 border border-slate-800 text-[11px] text-slate-300">
            <Lock className="w-3 h-3 text-emerald-400" />
            <span className="text-slate-400">rms.marslab.work</span>
            <span className="text-slate-600">/</span>
            <span className="font-semibold text-white">dashboard</span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-[10px] font-bold">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
            <span>LIVE PREVIEW • REAL-TIME</span>
          </div>

          {/* Device Toggles */}
          <div className="flex items-center rounded-xl bg-slate-900 border border-slate-800 p-0.5 text-slate-400">
            <button
              type="button"
              onClick={() => setDeviceMode('desktop')}
              className={`p-1.5 rounded-lg transition cursor-pointer ${
                deviceMode === 'desktop' ? 'bg-slate-800 text-white shadow-xs' : 'hover:text-white'
              }`}
              title="Desktop Viewport"
            >
              <Monitor className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setDeviceMode('mobile')}
              className={`p-1.5 rounded-lg transition cursor-pointer ${
                deviceMode === 'mobile' ? 'bg-slate-800 text-white shadow-xs' : 'hover:text-white'
              }`}
              title="Mobile Viewport"
            >
              <Smartphone className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Fullscreen Button */}
          <button
            type="button"
            onClick={() => setIsFullscreen(true)}
            className="p-1.5 rounded-xl bg-brand-600 hover:bg-brand-500 text-white transition cursor-pointer flex items-center gap-1.5 text-xs font-bold shadow-md shadow-brand-500/20"
            title="Open Innovative Fullscreen Studio"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Fullscreen Studio</span>
          </button>
        </div>
      </div>

      {/* Inline Content Canvas */}
      <div className="bg-slate-100 dark:bg-zinc-950 p-4 sm:p-6 overflow-y-auto max-h-[580px]">
        {renderDashboardCanvas()}
      </div>
    </div>
  );

  // ─────────────────────────────────────────────────────────────────────────────
  // 2. INNOVATIVE FULLSCREEN STUDIO PORTAL (Mounted directly to document.body)
  // ─────────────────────────────────────────────────────────────────────────────
  const fullscreenPortal = isFullscreen && typeof document !== 'undefined'
    ? createPortal(
        <div className="fixed inset-0 z-[999999] bg-slate-950/90 backdrop-blur-2xl flex flex-col w-screen h-screen animate-fade-in select-none">
          {/* Top Floating Control Dock */}
          <div className="bg-slate-900/90 border-b border-white/10 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shadow-2xl backdrop-blur-md">
            {/* Left: Window Controls & Title */}
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setIsFullscreen(false)}
                  className="w-3.5 h-3.5 rounded-full bg-[#ff5f56] hover:opacity-80 transition cursor-pointer flex items-center justify-center text-[8px] text-black/60 group"
                  title="Close Fullscreen (Esc)"
                >
                  <X className="w-2.5 h-2.5 opacity-0 group-hover:opacity-100" />
                </button>
                <span className="w-3.5 h-3.5 rounded-full bg-[#ffbd2e] inline-block shadow-xs" />
                <span className="w-3.5 h-3.5 rounded-full bg-[#27c93f] inline-block shadow-xs" />
              </div>

              <div className="flex items-center gap-2 pl-2 border-l border-slate-700">
                <Sparkles className="w-4 h-4 text-brand-400" />
                <span className="text-xs font-black text-white tracking-tight">
                  Fullscreen Dashboard Studio & Live Simulator
                </span>
                <span className="px-2 py-0.5 text-[9px] font-black uppercase rounded-full bg-brand-500/20 text-brand-300 border border-brand-500/30">
                  Interactive Pro
                </span>
              </div>
            </div>

            {/* Center: Device Form Factor Switcher */}
            <div className="flex items-center rounded-xl bg-slate-800/90 border border-slate-700 p-0.5">
              {[
                { id: 'desktop', label: 'Desktop', icon: Monitor },
                { id: 'laptop', label: 'Laptop', icon: Laptop },
                { id: 'tablet', label: 'Tablet', icon: Tablet },
                { id: 'mobile', label: 'Mobile', icon: Smartphone },
              ].map((d) => {
                const Icon = d.icon;
                const isSelected = deviceMode === d.id;
                return (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => setDeviceMode(d.id)}
                    className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                      isSelected
                        ? 'bg-brand-600 text-white shadow-sm'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{d.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Right: Studio Tools (Theme, Density, Drawer, Save & Exit) */}
            <div className="flex items-center gap-2">
              {/* Zoom Controls */}
              <div className="hidden lg:flex items-center rounded-xl bg-slate-800/90 border border-slate-700 p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setZoomLevel((z) => Math.max(75, z - 25))}
                  className="p-1 rounded-lg text-slate-400 hover:text-white transition cursor-pointer"
                  title="Zoom Out"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="px-2 font-mono text-[11px] text-slate-300 font-bold">{zoomLevel}%</span>
                <button
                  type="button"
                  onClick={() => setZoomLevel((z) => Math.min(125, z + 25))}
                  className="p-1 rounded-lg text-slate-400 hover:text-white transition cursor-pointer"
                  title="Zoom In"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Mode Switcher: Design vs Simulator */}
              <div className="flex items-center rounded-xl bg-slate-800/90 border border-slate-700 p-0.5 text-xs font-bold">
                <button
                  type="button"
                  onClick={() => setInteractiveMode('design')}
                  className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                    interactiveMode === 'design' ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Design Mode
                </button>
                <button
                  type="button"
                  onClick={() => setInteractiveMode('simulator')}
                  className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                    interactiveMode === 'simulator' ? 'bg-emerald-600 text-white shadow-xs' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Live Simulator
                </button>
              </div>

              {/* Theme Selector Dropdown / Pills in Fullscreen */}
              {onUpdateConfig && (
                <div className="hidden sm:flex items-center gap-1 bg-slate-800/90 border border-slate-700 rounded-xl p-1">
                  {THEME_OPTIONS.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => onUpdateConfig({ ...config, themeAccent: t.id })}
                      className={`w-4 h-4 rounded-full ${t.colorClass} transition cursor-pointer ${
                        (config?.themeAccent || 'brand') === t.id ? 'ring-2 ring-white scale-110' : 'opacity-60 hover:opacity-100'
                      }`}
                      title={t.label}
                    />
                  ))}
                </div>
              )}

              {/* Toggle Widget Drawer */}
              <button
                type="button"
                onClick={() => setIsWidgetDrawerOpen(!isWidgetDrawerOpen)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                  isWidgetDrawerOpen
                    ? 'bg-brand-500 text-white border-brand-400 shadow-md'
                    : 'bg-slate-800 border-slate-700 text-slate-300 hover:text-white'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Widgets ({activeWidgetIds.length})</span>
              </button>

              {/* Direct Save Button */}
              {onSaveConfig && (
                <button
                  type="button"
                  onClick={() => onSaveConfig()}
                  disabled={saving}
                  className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white transition cursor-pointer shadow-md shadow-emerald-600/30"
                >
                  <Save className={`w-3.5 h-3.5 ${saving ? 'animate-spin' : ''}`} />
                  <span>{saving ? 'Saving...' : 'Save & Apply'}</span>
                </button>
              )}

              {/* Exit Fullscreen Button */}
              <button
                type="button"
                onClick={() => setIsFullscreen(false)}
                className="p-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition cursor-pointer flex items-center gap-1 text-xs font-bold"
                title="Exit Fullscreen (Esc)"
              >
                <Minimize2 className="w-4 h-4" />
                <span className="text-[10px] bg-slate-700 px-1.5 py-0.2 rounded font-mono">ESC</span>
              </button>
            </div>
          </div>

          {/* Main Workspace Body with Slide-out Widget Drawer */}
          <div className="relative flex-1 overflow-hidden flex">
            {/* Scrollable Center Canvas */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-8 bg-slate-950 flex justify-center items-start">
              <div className="w-full max-w-6xl pb-24">
                {renderDashboardCanvas()}
              </div>
            </div>

            {/* Slide-out Widget Drawer inside Fullscreen */}
            {isWidgetDrawerOpen && (
              <div className="w-80 sm:w-96 bg-slate-900 border-l border-white/10 h-full flex flex-col shadow-2xl animate-fade-in z-30">
                <div className="p-4 border-b border-slate-800 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <SlidersHorizontal className="w-4 h-4 text-brand-400" />
                    <h5 className="text-xs font-black text-white">Manage Active Widgets</h5>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsWidgetDrawerOpen(false)}
                    className="p-1 rounded-lg text-slate-400 hover:text-white transition cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="p-3 overflow-y-auto flex-1 space-y-2">
                  <p className="text-[11px] text-slate-400 mb-2">
                    Click any widget to toggle it on or off immediately. Changes sync in real time.
                  </p>
                  {availableWidgets.map((w) => {
                    const isActive = activeWidgetIds.includes(w.id);
                    return (
                      <div
                        key={w.id}
                        onClick={() => {
                          if (onAddWidget) onAddWidget(w.id);
                        }}
                        className={`p-3 rounded-xl border transition cursor-pointer flex items-center justify-between gap-3 ${
                          isActive
                            ? 'bg-brand-500/15 border-brand-500/50 text-white'
                            : 'bg-slate-800/60 border-slate-700/60 text-slate-400 hover:text-white hover:border-slate-600'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold truncate">{w.title}</p>
                          <span className="text-[9px] uppercase tracking-wider text-slate-400 block mt-0.5">
                            {w.category}
                          </span>
                        </div>
                        <div
                          className={`w-5 h-5 rounded-lg flex items-center justify-center text-xs transition ${
                            isActive ? 'bg-brand-500 text-white' : 'bg-slate-700 text-transparent'
                          }`}
                        >
                          <Check className="w-3 h-3" />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>,
        document.body
      )
    : null;

  return (
    <>
      {inlineView}
      {fullscreenPortal}
    </>
  );
}
