import React, { useId, useMemo, useState } from 'react';
import { ArrowDown, ArrowRight, ArrowUp, BarChart2, ChevronDown, TrendingUp } from 'lucide-react';
import {
  AreaChart, Area, BarChart, Bar, XAxis, ResponsiveContainer, Tooltip as RechartsTooltip,
} from 'recharts';

const ACCENTS = {
  emerald: { stroke: '#10b981', text: 'text-emerald-600 dark:text-emerald-400' },
  rose: { stroke: '#e11d48', text: 'text-rose-600 dark:text-rose-400' },
  brand: { stroke: '#611c69', text: 'text-brand-600 dark:text-brand-400' },
  neutral: { stroke: '#94a3b8', text: 'text-slate-500 dark:text-slate-400' },
};

const SERIES_COLORS = ['#611c69', '#10b981', '#f59e0b', '#2563eb', '#e11d48'];
const REGION_W = 62; // % of the card, from the right, occupied by the background chart
const NEUTRAL_PCT = 0.5; // variation below this % reads as "flat" → neutral accent

const SIZES = {
  sm: { minH: 'min-h-[220px]', pad: 'px-5 pt-4', footer: 'px-5 py-2.5', title: 'text-sm', headline: 'text-3xl' },
  md: { minH: 'min-h-[300px]', pad: 'px-6 pt-5', footer: 'px-6 py-3', title: 'text-base', headline: 'text-5xl' },
  lg: { minH: 'min-h-[360px]', pad: 'px-8 pt-6', footer: 'px-8 py-3.5', title: 'text-lg', headline: 'text-6xl' },
};

const DEFAULT_PERIODS = [
  { label: 'Past 6 months', points: 6 },
  { label: 'Past 9 months', points: 9 },
  { label: 'Full year' },
];

const formatCompact = (n) => {
  if (n == null || Number.isNaN(n)) return '—';
  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (abs >= 1e7) return `${sign}₹${(abs / 1e7).toFixed(1)}Cr`;
  if (abs >= 1e5) return `${sign}₹${(abs / 1e5).toFixed(1)}L`;
  if (abs >= 1e3) return `${sign}₹${(abs / 1e3).toFixed(1)}K`;
  return `${sign}₹${Math.round(abs)}`;
};

const sliceWindow = (points, n) => (n && n < points.length ? points.slice(-n) : points);

function ViewToggle({ value, onChange }) {
  return (
    <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-black/5 dark:bg-white/10 pointer-events-auto">
      {[['curve', TrendingUp], ['bar', BarChart2]].map(([v, Icon]) => (
        <button
          key={v}
          type="button"
          onClick={() => onChange(v)}
          title={v === 'curve' ? 'Curve view' : 'Bar view'}
          className={`flex items-center justify-center w-6 h-6 rounded-md transition-colors cursor-pointer ${
            value === v
              ? 'bg-white dark:bg-surface-700 text-[var(--text-primary)] shadow-xs'
              : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
          }`}
        >
          <Icon className="w-3.5 h-3.5" />
        </button>
      ))}
    </div>
  );
}

function PeriodSelect({ value, options, onChange, accentText }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative pointer-events-auto">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={`flex items-center gap-1 text-xs font-semibold cursor-pointer ${accentText || 'text-[var(--text-secondary)]'}`}
      >
        {value}
        <ChevronDown className="w-3 h-3" />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} aria-hidden="true" />
          <div className="absolute right-0 mt-1.5 z-20 min-w-[150px] rounded-xl border border-[var(--glass-border)] bg-[var(--glass-surface-1)] backdrop-blur-xl shadow-lg p-1">
            {options.map((opt) => (
              <button
                key={opt.label}
                type="button"
                onClick={() => { onChange(opt); setOpen(false); }}
                className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  opt.label === value
                    ? 'bg-brand-500/10 text-brand-600 dark:text-brand-400'
                    : 'text-[var(--text-secondary)] hover:bg-black/5 dark:hover:bg-white/5'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/**
 * A big-headline "stat + background chart" card: title & controls float over a
 * dot-grid-masked area/bar chart pinned to the card's right side. Ported from a
 * TypeScript/shadcn reference design onto this app's own tokens + recharts.
 */
export default function ProgressMetricCard({
  title,
  total,
  delta,
  deltaLabel = 'this period',
  percent,
  trend,
  unit,
  period,
  periodOptions,
  onPeriodChange,
  defaultView = 'curve',
  accent,
  data,
  series,
  size = 'md',
  showStats = true,
  valueFormatter,
  dateFormatter,
  loading = false,
  className = '',
}) {
  const uid = useId().replace(/:/g, '');
  const gridId = `grid-${uid}`;
  const sz = SIZES[size] || SIZES.md;
  const shell = `relative flex ${sz.minH} w-full flex-col overflow-hidden rounded-[28px] border border-[var(--glass-border)] bg-[var(--glass-surface-1)] shadow-[0_2px_10px_rgba(0,0,0,0.06)] ${className}`;

  const periods = periodOptions && periodOptions.length ? periodOptions : DEFAULT_PERIODS;
  const [selectedLabel, setSelectedLabel] = useState(period || periods[periods.length - 1].label);
  const [view, setView] = useState(defaultView);

  const baseSeries = useMemo(
    () => (series && series.length ? series : [{ name: title, data: data || [], accent }]),
    [series, data, title, accent],
  );

  const selectedOption = periods.find((p) => p.label === selectedLabel) || periods[periods.length - 1];

  const visibleSeries = useMemo(
    () => baseSeries.map((s) => ({ ...s, data: sliceWindow(s.data || [], selectedOption?.points) })),
    [baseSeries, selectedOption],
  );

  const primary = visibleSeries[0];
  const isMulti = visibleSeries.length > 1;
  const hasData = (primary?.data?.length || 0) >= 2;

  const stats = useMemo(() => {
    const vals = (primary?.data || []).map((d) => Number(d.value) || 0);
    const sum = vals.reduce((a, b) => a + b, 0);
    const first = vals[0] ?? 0;
    const last = vals[vals.length - 1] ?? 0;
    const prev = vals[vals.length - 2] ?? first;
    const net = last - first;
    return {
      sum,
      net,
      pct: first ? (net / first) * 100 : 0,
      step: last - prev,
      peak: vals.length ? Math.max(...vals) : 0,
      low: vals.length ? Math.min(...vals) : 0,
      avg: vals.length ? sum / vals.length : 0,
    };
  }, [primary]);

  const resolvedTrend = trend || (Math.abs(stats.pct) < NEUTRAL_PCT ? 'flat' : stats.net >= 0 ? 'up' : 'down');
  const resolvedAccent = accent || (resolvedTrend === 'up' ? 'emerald' : resolvedTrend === 'down' ? 'rose' : 'neutral');
  const color = ACCENTS[resolvedAccent] || ACCENTS.brand;
  const TrendIcon = resolvedTrend === 'flat' ? ArrowRight : resolvedTrend === 'down' ? ArrowDown : ArrowUp;

  const fmtCompact = valueFormatter || formatCompact;
  const fmtFull = valueFormatter || ((n) => (Number(n) || 0).toLocaleString('en-IN') + (unit ? ` ${unit}` : ''));
  const fmtDate = dateFormatter || ((d) => d);
  const sign = (n) => (n >= 0 ? '+' : '−') + fmtCompact(Math.abs(n));

  const displayTotal = total ?? fmtCompact(stats.sum);
  const displayDelta = delta ?? sign(stats.step);
  const displayPercent = percent ?? `${Math.abs(stats.pct).toFixed(1)}%`;

  const chartSeries = visibleSeries.map((s, i) => ({
    name: s.name,
    data: s.data,
    color: s.accent ? (ACCENTS[s.accent]?.stroke || color.stroke) : (isMulti ? SERIES_COLORS[i % SERIES_COLORS.length] : color.stroke),
  }));

  const handlePeriodChange = (option) => {
    setSelectedLabel(option.label);
    onPeriodChange?.(option);
  };

  if (loading) {
    return (
      <div className={shell} aria-busy="true">
        <div className={`flex flex-1 flex-col ${sz.pad}`}>
          <div className="flex items-center justify-between">
            <div className="h-5 w-32 animate-pulse rounded bg-black/5 dark:bg-white/10" />
            <div className="h-5 w-24 animate-pulse rounded bg-black/5 dark:bg-white/10" />
          </div>
          <div className="mt-6 h-12 w-48 animate-pulse rounded-lg bg-black/5 dark:bg-white/10" />
          <div className="mt-auto h-24 w-full animate-pulse rounded-lg bg-black/5 dark:bg-white/5" />
        </div>
        <div className={`border-t border-[var(--glass-border)] ${sz.footer}`}>
          <div className="h-4 w-40 animate-pulse rounded bg-black/5 dark:bg-white/10" />
        </div>
      </div>
    );
  }

  if (!hasData) {
    return (
      <div className={shell}>
        <div className={`flex flex-1 flex-col ${sz.pad}`}>
          <h3 className={`${sz.title} font-bold tracking-tight text-[var(--text-primary)]`}>{title}</h3>
          <div className="flex flex-1 flex-col items-center justify-center gap-1 py-10 text-center">
            <p className="text-sm font-medium text-[var(--text-primary)]">No data yet</p>
            <p className="text-xs text-[var(--text-muted)]">Metrics will appear once data is available.</p>
          </div>
        </div>
      </div>
    );
  }

  const ChartTooltip = ({ active, payload, label }) => {
    if (!active || !payload || !payload.length) return null;
    return (
      <div className="px-3 py-2 rounded-xl bg-slate-900/95 dark:bg-zinc-950/95 text-white shadow-2xl border border-slate-700/80 text-xs backdrop-blur-xl min-w-[130px]">
        <p className="font-bold text-slate-300 text-[11px] border-b border-white/10 pb-1 mb-1">{fmtDate(label)}</p>
        {payload.map((p) => (
          <div key={p.dataKey + p.name} className="flex items-center justify-between gap-3">
            <span className="text-slate-400 font-medium">{p.name}:</span>
            <span className="font-mono font-black" style={{ color: p.color }}>{fmtFull(p.value)}</span>
          </div>
        ))}
      </div>
    );
  };

  return (
    <div className={shell}>
      {/* Background chart region, pinned to the right */}
      <div className="absolute inset-y-0 right-0 z-0" style={{ width: `${REGION_W}%` }}>
        <div className="absolute inset-0" style={{ background: `linear-gradient(to left, ${color.stroke}1f, transparent 75%)` }} />
        <div
          className="absolute inset-0 text-[var(--text-primary)] opacity-[0.07]"
          style={{ WebkitMaskImage: 'linear-gradient(to right, transparent, black 55%)', maskImage: 'linear-gradient(to right, transparent, black 55%)' }}
        >
          <svg className="h-full w-full" aria-hidden="true">
            <defs>
              <pattern id={gridId} width="14" height="14" patternUnits="userSpaceOnUse">
                <circle cx="1" cy="1" r="1" fill="currentColor" />
              </pattern>
            </defs>
            <rect width="100%" height="100%" fill={`url(#${gridId})`} />
          </svg>
        </div>

        <ResponsiveContainer width="100%" height="100%">
          {view === 'bar' ? (
            <BarChart data={primary.data} margin={{ top: 40, right: 8, left: 8, bottom: 8 }}>
              <XAxis dataKey="date" hide />
              <RechartsTooltip content={<ChartTooltip />} cursor={{ fill: 'rgba(148, 163, 184, 0.18)' }} />
              {chartSeries.map((s) => (
                <Bar key={s.name} dataKey="value" data={s.data} name={s.name} fill={s.color} radius={[4, 4, 0, 0]} maxBarSize={28} />
              ))}
            </BarChart>
          ) : (
            <AreaChart data={primary.data} margin={{ top: 40, right: 8, left: 8, bottom: 8 }}>
              <defs>
                {chartSeries.map((s, i) => (
                  <linearGradient key={s.name} id={`${gridId}-fill-${i}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={s.color} stopOpacity={0.45} />
                    <stop offset="95%" stopColor={s.color} stopOpacity={0} />
                  </linearGradient>
                ))}
              </defs>
              <XAxis dataKey="date" hide />
              <RechartsTooltip content={<ChartTooltip />} />
              {chartSeries.map((s, i) => (
                <Area key={s.name} type="monotone" dataKey="value" data={s.data} name={s.name} stroke={s.color} strokeWidth={2.5} fill={`url(#${gridId}-fill-${i})`} />
              ))}
            </AreaChart>
          )}
        </ResponsiveContainer>
      </div>

      {/* Foreground content */}
      <div className={`pointer-events-none relative z-10 flex flex-1 flex-col ${sz.pad}`}>
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <h3 className={`${sz.title} font-bold tracking-tight text-[var(--text-primary)]`}>{title}</h3>
            <ViewToggle value={view} onChange={setView} />
          </div>
          <div className="flex items-center gap-3.5 text-sm">
            <span className={`flex items-center gap-1 font-semibold ${color.text}`}>
              <TrendIcon className="w-4 h-4" strokeWidth={2.5} />
              {displayPercent}
            </span>
            <PeriodSelect value={selectedLabel} options={periods} onChange={handlePeriodChange} accentText={color.text} />
          </div>
        </div>

        {isMulti && (
          <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1">
            {chartSeries.map((s) => (
              <span key={s.name} className="flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                <span className="h-2 w-2 rounded-full" style={{ background: s.color }} />
                {s.name}
              </span>
            ))}
          </div>
        )}

        <div className={`mt-5 ${sz.headline} font-black leading-none tracking-tight text-[var(--text-primary)]`}>
          {displayTotal}
        </div>
      </div>

      {/* Footer: delta on the left, secondary stats on the right */}
      <div className={`relative z-10 flex items-center justify-between gap-4 border-t border-[var(--glass-border)] bg-[var(--glass-surface-1)] ${sz.footer} text-sm`}>
        <div>
          <span className={`font-semibold ${color.text}`}>{displayDelta}</span>{' '}
          <span className="text-[var(--text-muted)]">{deltaLabel}</span>
        </div>
        {showStats && (
          <div className="flex items-center gap-2.5 text-xs text-[var(--text-muted)]">
            <span><span className="font-semibold text-[var(--text-secondary)]">{fmtCompact(stats.peak)}</span> peak</span>
            <span className="opacity-40">·</span>
            <span><span className="font-semibold text-[var(--text-secondary)]">{fmtCompact(stats.low)}</span> low</span>
            <span className="opacity-40">·</span>
            <span><span className="font-semibold text-[var(--text-secondary)]">{fmtCompact(Math.round(stats.avg))}</span> avg</span>
          </div>
        )}
      </div>
    </div>
  );
}
