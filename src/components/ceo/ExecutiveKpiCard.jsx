import React from 'react';
import { TrendingUp, TrendingDown, Minus, ArrowUpRight } from 'lucide-react';
import RollingNumber from '../common/RollingNumber';

export default function ExecutiveKpiCard({
  title,
  value,
  subtitle,
  change,
  changeType = 'positive', // 'positive' | 'negative' | 'neutral'
  changePeriod = 'vs prior quarter',
  contextNote,
  icon: Icon,
  badge,
  badgeColor = 'emerald',
  onClick,
  isScore = false,
  scoreMax = 100,
  loading = false,
}) {
  const getTrendIcon = () => {
    if (changeType === 'positive') return <TrendingUp className="w-3.5 h-3.5" />;
    if (changeType === 'negative') return <TrendingDown className="w-3.5 h-3.5" />;
    return <Minus className="w-3.5 h-3.5" />;
  };

  const getTrendColor = () => {
    if (changeType === 'positive') return 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/8 dark:bg-emerald-900/20 border-emerald-200/50 dark:border-emerald-800/30 backdrop-blur-sm';
    if (changeType === 'negative') return 'text-rose-600 dark:text-rose-400 bg-rose-500/8 dark:bg-rose-900/20 border-rose-200/50 dark:border-rose-800/30 backdrop-blur-sm';
    return 'text-surface-600 dark:text-surface-400 bg-surface-100/60 dark:bg-surface-800/40 border-surface-200/60 dark:border-surface-700/50 backdrop-blur-sm';
  };

  if (loading) {
    return (
      <div className="p-5 rounded-2xl bg-white/50 dark:bg-surface-900/40 backdrop-blur-xl border border-surface-200/60 dark:border-surface-800/60 shadow-sm animate-pulse min-h-[140px] flex flex-col justify-between" style={{borderTop: '1px solid rgba(255,255,255,0.65)', borderLeft: '1px solid rgba(255,255,255,0.50)', boxShadow: 'inset 0 1px 1px 0 rgba(255,255,255,0.35), 0 8px 24px -4px rgba(61,18,64,0.08)'}}>
        <div className="h-4 bg-surface-200 dark:bg-surface-800 rounded w-1/2"></div>
        <div className="h-8 bg-surface-200 dark:bg-surface-800 rounded w-3/4 my-2"></div>
        <div className="h-3 bg-surface-200 dark:bg-surface-800 rounded w-1/3"></div>
      </div>
    );
  }

  return (
    <div
      onClick={onClick}
      className={`group relative p-5 rounded-2xl transition-all duration-300 ${
        onClick ? 'cursor-pointer hover:shadow-md hover:border-brand-400/60 dark:hover:border-brand-500/40 hover:-translate-y-0.5' : ''
      } bg-white/50 dark:bg-[#131b2b]/50 backdrop-blur-xl border border-surface-200/60 dark:border-surface-800/60 shadow-sm flex flex-col justify-between`}
      style={{
        borderTop: '1px solid rgba(255,255,255,0.70)',
        borderLeft: '1px solid rgba(255,255,255,0.55)',
        boxShadow: 'inset 0 1px 1px 0 rgba(255,255,255,0.45), inset 0 0 0 0.5px rgba(255,255,255,0.12), 0 8px 24px -4px rgba(61,18,64,0.08), 0 3px 10px -3px rgba(0,0,0,0.04)',
      }}
    >
      <div>
        {/* Header line: Title, Icon & Optional Badge */}
        <div className="flex items-center justify-between gap-2 mb-2">
          <div className="flex items-center gap-2">
            {Icon && (
              <div className="w-7 h-7 rounded-lg bg-white/50 dark:bg-surface-800/40 border border-surface-200/60 dark:border-surface-700/50 flex items-center justify-center text-surface-600 dark:text-surface-300 backdrop-blur-sm" style={{boxShadow: 'inset 0 1px 1px 0 rgba(255,255,255,0.35), 0 2px 6px -1px rgba(0,0,0,0.04)'}}>
                <Icon className="w-4 h-4" />
              </div>
            )}
            <span className="text-[12.5px] font-semibold uppercase tracking-wider text-surface-500 dark:text-surface-400">
              {title}
            </span>
          </div>
          {badge && (
            <span className={`text-[10.5px] font-bold px-2 py-0.5 rounded-full border backdrop-blur-sm ${badgeColor === 'rose' ? 'bg-rose-500/10 text-rose-600 border-rose-200/60 dark:bg-rose-950/20 dark:text-rose-400 dark:border-rose-800/40' : badgeColor === 'amber' ? 'bg-amber-500/10 text-amber-600 border-amber-200/60 dark:bg-amber-950/20 dark:text-amber-400 dark:border-amber-800/40' : 'bg-emerald-500/10 text-emerald-600 border-emerald-200/60 dark:bg-emerald-950/20 dark:text-emerald-400 dark:border-emerald-800/40'}`} style={{boxShadow: 'inset 0 1px 1px 0 rgba(255,255,255,0.25)'}}>
              {badge}
            </span>
          )}
          {onClick && (
            <ArrowUpRight className="w-4 h-4 text-surface-400 opacity-0 group-hover:opacity-100 transition-opacity" />
          )}
        </div>

        {/* Primary Metric Display */}
        <div className="flex items-baseline gap-2 mt-1">
          <span className="text-2xl sm:text-3xl font-extrabold tracking-tight text-surface-950 dark:text-white font-mono">
            <RollingNumber value={value} />
          </span>
          {isScore && (
            <span className="text-sm font-semibold text-surface-400 dark:text-surface-500">
              / {scoreMax}
            </span>
          )}
          {subtitle && (
            <span className="text-xs text-surface-500 dark:text-surface-400 truncate">
              {subtitle}
            </span>
          )}
        </div>
      </div>

      {/* Footer line: Delta trend indicator & context note */}
      <div className="mt-4 pt-3 border-t border-surface-100/60 dark:border-surface-800/40 flex items-center justify-between gap-2 flex-wrap">
        {change !== undefined && change !== null && (
          <div className="flex items-center gap-1.5">
            <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold border ${getTrendColor()}`}>
              {getTrendIcon()}
              {change > 0 ? `+${change}%` : `${change}%`}
            </span>
            <span className="text-[11px] text-surface-400 dark:text-surface-500">
              {changePeriod}
            </span>
          </div>
        )}
        {contextNote && (
          <span className="text-[11px] text-surface-500 dark:text-surface-400 italic">
            {contextNote}
          </span>
        )}
      </div>
    </div>
  );
}
