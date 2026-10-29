import { useCallback } from 'react';
import { useAuth } from '../../context/AuthContext';
import RollingNumber from '../common/RollingNumber';

export const TIER = {
  low:      { label: 'Low',      chip: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300', bar: 'bg-emerald-500', hex: '#10b981' },
  medium:   { label: 'Medium',   chip: 'bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300',     bar: 'bg-amber-500',   hex: '#f59e0b' },
  high:     { label: 'High',     chip: 'bg-orange-100 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300', bar: 'bg-orange-500',  hex: '#f97316' },
  critical: { label: 'Critical', chip: 'bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300',         bar: 'bg-rose-500',    hex: '#ef4444' },
  closed:   { label: 'Closed',   chip: 'bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300',         bar: 'bg-slate-400',   hex: '#94a3b8' },
};
export const SEVERITY = { critical: TIER.critical, high: TIER.high, medium: TIER.medium, low: { ...TIER.low, label: 'Low', chip: 'bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300' } };
export const PRIORITY = { critical: TIER.critical, high: TIER.high, medium: TIER.medium, normal: { ...TIER.closed, label: 'Normal' } };
export const OWNER_ROLE = { account_owner: 'Account owner', sales: 'Sales', finance: 'Finance', manager: 'Manager', operations: 'Operations' };
export const STATUS_LABEL = { open: 'Open', approved: 'Approved', action_taken: 'Action taken', needs_review: 'Needs review', auto_cleared: 'Cleared' };

export const TierChip = ({ tier, score }) => {
  const t = TIER[tier] || TIER.closed;
  return <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold ${t.chip}`}>{t.label}{score !== undefined && tier !== 'closed' ? ` · ${score}` : ''}</span>;
};

export const dueLabel = (d) => {
  if (!d) return { text: 'No date', tone: 'text-slate-500' };
  const day = String(d).slice(0, 10);
  const today = new Date().toISOString().slice(0, 10);
  const diff = Math.round((Date.parse(day) - Date.parse(today)) / 86400000);
  if (diff < 0) return { text: `${-diff}d overdue`, tone: 'text-rose-600 dark:text-rose-400 font-bold' };
  if (diff === 0) return { text: 'Due today', tone: 'text-amber-600 dark:text-amber-400 font-bold' };
  if (diff === 1) return { text: 'Due tomorrow', tone: 'text-slate-600 dark:text-slate-300' };
  return { text: `Due in ${diff}d`, tone: 'text-slate-600 dark:text-slate-300' };
};

export function useIntelApi() {
  const { token, getValidToken } = useAuth();
  return useCallback(async (path, init = {}) => {
    const t = (await getValidToken?.()) || token;
    const res = await fetch(`/api${path}`, { ...init, headers: { Authorization: `Bearer ${t}`, ...(init.json ? { 'Content-Type': 'application/json' } : {}) }, body: init.json ? JSON.stringify(init.json) : undefined, method: init.method });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(data?.error || `Request failed (${res.status})`);
    return data;
  }, [token, getValidToken]);
}

export function RiskRing({ score, tier, size = 88 }) {
  const r = 34, c = 2 * Math.PI * r, t = TIER[tier] || TIER.closed;
  return (
    <div className="relative flex-shrink-0" style={{ width: size, height: size }}>
      <svg viewBox="0 0 80 80" width={size} height={size} className="-rotate-90">
        <circle cx="40" cy="40" r={r} fill="none" stroke="currentColor" strokeWidth="7" className="text-slate-200 dark:text-white/10" />
        <circle cx="40" cy="40" r={r} fill="none" stroke={t.hex} strokeWidth="7" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - (tier === 'closed' ? 0 : score) / 100)} style={{ transition: 'stroke-dashoffset 0.9s ease' }} />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center leading-none">
        <span className="text-xl font-extrabold text-slate-900 dark:text-white"><RollingNumber value={tier === 'closed' ? '—' : score} /></span>
        <span className="text-[9px] uppercase tracking-wide text-slate-500 mt-0.5">{t.label}</span>
      </div>
    </div>
  );
}

export function Sparkline({ points, height = 42 }) {
  if (!points || points.length < 2) return <p className="text-[11px] text-slate-400">Trend tracking starts today — check back tomorrow.</p>;
  const w = 220, max = 100, step = w / (points.length - 1);
  const xy = points.map((p, i) => [i * step, height - (p.score / max) * (height - 6) - 3]);
  const last = points[points.length - 1], first = points[0];
  const delta = last.score - first.score;
  return (
    <div>
      <svg viewBox={`0 0 ${w} ${height}`} className="w-full" style={{ height }}>
        <polyline fill="none" stroke={(TIER[last.tier] || TIER.low).hex} strokeWidth="2" points={xy.map(p => p.join(',')).join(' ')} strokeLinejoin="round" strokeLinecap="round" />
        {xy.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r={i === xy.length - 1 ? 3.5 : 2} fill={(TIER[points[i].tier] || TIER.low).hex}><title>{`${String(points[i].recorded_on).slice(0, 10)}: ${points[i].score}`}</title></circle>)}
      </svg>
      <p className="text-[11px] text-slate-500">{points.length} days tracked · {delta === 0 ? 'unchanged' : delta > 0 ? `up ${delta} pts` : `down ${-delta} pts`}</p>
    </div>
  );
}
