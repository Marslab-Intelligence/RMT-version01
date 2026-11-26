import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Layers, CheckCircle2, Hourglass, XCircle, CalendarClock, AlertTriangle, Building2, ArrowUpRight, Loader2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import MetricCard from '../../components/common/MetricCard';
import { buildDeptColors, formatDate, daysUntil, relativeDays } from '../../components/infra/infraColors';
import RollingNumber from '../../components/common/RollingNumber';

const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
};

/** Infra Manager dashboard — same building blocks as the other profiles (MetricCard, glass cards). Counts and dates only. */
export default function InfraDashboard() {
  const { authFetch, user } = useAuth();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [upcoming, setUpcoming] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    (async () => {
      try {
        const [dash, list] = await Promise.all([
          authFetch('/api/infra/dashboard', { signal }),
          authFetch('/api/infra/renewals?status=yet_to_renew&limit=200', { signal }),
        ]);
        const dj = await dash.json();
        if (signal.aborted) return;
        if (!dash.ok) { setError(dj.error || 'Could not load the dashboard.'); return; }
        setData(dj);
        if (list.ok) {
          const lj = await list.json();
          if (signal.aborted) return;
          setUpcoming((lj.data || []).filter((r) => daysUntil(r.renewal_date) >= 0).slice(0, 6));
        }
      } catch { if (!signal.aborted) setError('Could not reach the server.'); }
    })();
    return () => controller.abort();
  }, [authFetch]);

  const colorFor = useMemo(() => buildDeptColors(data?.departments || []), [data]);

  if (error) return <div className="card p-6 text-sm text-rose-600">{error}</div>;
  if (!data) return <div className="flex items-center gap-2 text-sm text-surface-500 p-6"><Loader2 className="w-4 h-4 animate-spin" /> Loading…</div>;

  const t = data.totals;
  const pct = (n) => (t.total ? (n / t.total) * 100 : 0);

  return (
    <div className="flex flex-col gap-3 animate-fade-in lg:h-[calc(100vh-3rem)] lg:overflow-hidden">
      <div className="pb-2.5 border-b border-surface-200/80 dark:border-surface-800/80 flex flex-col sm:flex-row sm:items-end justify-between gap-2">
        <div>
          <h1 className="text-2xl font-black tracking-tight text-black dark:text-white">{greeting()}, {user?.fullName?.split(' ')[0] || 'there'}</h1>
          <p className="text-xs text-surface-500 dark:text-surface-400 font-medium mt-0.5">Here is where your renewals stand today.</p>
        </div>
        <div className="text-xs font-semibold text-surface-500 dark:text-surface-400">
          {new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
        </div>
      </div>

      {/* KPI tiles — the same MetricCard used across the app */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
        <MetricCard title="Total renewals" value={t.total} subtext="across your departments" icon={Layers} color="purple" onClick={() => navigate('/renewals')} />
        <MetricCard title="Renewed" value={t.renewed} subtext={`${Math.round(pct(t.renewed))}% of all renewals`} icon={CheckCircle2} color="emerald" onClick={() => navigate('/renewals?status=renewed')} />
        <MetricCard title="Yet to renew" value={t.yet_to_renew} subtext={`${Math.round(pct(t.yet_to_renew))}% still open`} icon={Hourglass} color="amber" onClick={() => navigate('/renewals?status=yet_to_renew')} />
        <MetricCard title="Cancelled" value={t.cancelled} subtext={`${Math.round(pct(t.cancelled))}% of all renewals`} icon={XCircle} color="rose" onClick={() => navigate('/renewals?status=cancelled')} />
        <MetricCard title="Due in 30 days" value={t.due_in_30_days} subtext="renewals coming up" icon={CalendarClock} color="blue" onClick={() => navigate('/renewals?status=yet_to_renew')} />
        <MetricCard title="Past due" value={t.overdue} subtext="not renewed yet" icon={AlertTriangle} color="fuchsia" onClick={() => navigate('/renewals?status=yet_to_renew')} />
      </div>

      {/* Overall progress */}
      <div className="card p-3.5">
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-sm font-black text-black dark:text-white">Renewal progress</h2>
          <span className="text-[11px] font-semibold text-surface-500">{t.total} renewals</span>
        </div>
        <div className="flex h-3 rounded-full overflow-hidden bg-surface-200/70 dark:bg-white/10">
          <span style={{ width: `${pct(t.renewed)}%` }} className="bg-emerald-500" />
          <span style={{ width: `${pct(t.yet_to_renew)}%` }} className="bg-amber-500" />
          <span style={{ width: `${pct(t.cancelled)}%` }} className="bg-rose-500" />
        </div>
        <div className="flex flex-wrap gap-x-5 gap-y-1 mt-3 text-[11px] font-semibold text-surface-600 dark:text-surface-300">
          <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-emerald-500" />Renewed {t.renewed}</span>
          <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-amber-500" />Yet to renew {t.yet_to_renew}</span>
          <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-rose-500" />Cancelled {t.cancelled}</span>
        </div>
      </div>

      <div className="grid xl:grid-cols-5 gap-4 flex-1 min-h-0">
        <div className="xl:col-span-3 space-y-2 min-h-0 overflow-hidden">
          <h2 className="text-[11px] font-black uppercase tracking-wider text-surface-500 flex items-center gap-2"><Building2 className="w-4 h-4" /> Departments</h2>
          {data.departments.length === 0 ? (
            <div className="card p-6 text-sm text-surface-500">No departments have been shared with you yet. Ask your Super Admin.</div>
          ) : (
            <div className="grid sm:grid-cols-2 gap-4">
              {data.departments.map((d) => {
                const c = colorFor(d.id);
                const p = (n) => (d.total ? (n / d.total) * 100 : 0);
                return (
                  <button key={d.id} onClick={() => navigate(`/renewals?dept=${d.id}`)} className="card text-left p-3 group cursor-pointer hover:-translate-y-0.5">
                    <div className="flex items-center justify-between mb-1.5">
                      <div className="flex items-center gap-2 font-bold text-sm text-black dark:text-white">
                        <span className="w-2.5 h-2.5 rounded-full" style={{ background: c.solid }} /> {d.name}
                      </div>
                      <ArrowUpRight className="w-4 h-4 text-surface-400 group-hover:text-brand-600 transition" />
                    </div>
                    <div className="flex items-baseline gap-2">
                      <span className="text-2xl font-black tabular-nums text-black dark:text-white"><RollingNumber value={d.total} /></span>
                      <span className="text-xs text-surface-500">renewals</span>
                    </div>
                    <div className="flex h-1.5 rounded-full overflow-hidden bg-surface-200/70 dark:bg-white/10 my-2">
                      <span style={{ width: `${p(d.renewed)}%` }} className="bg-emerald-500" />
                      <span style={{ width: `${p(d.yet_to_renew)}%` }} className="bg-amber-500" />
                      <span style={{ width: `${p(d.cancelled)}%` }} className="bg-rose-500" />
                    </div>
                    <div className="flex flex-wrap gap-x-3 text-[11px] font-semibold text-surface-600 dark:text-surface-300">
                      <span>{d.renewed} renewed</span><span>{d.yet_to_renew} yet to renew</span><span>{d.cancelled} cancelled</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="xl:col-span-2 space-y-2 min-h-0 overflow-hidden">
          <h2 className="text-[11px] font-black uppercase tracking-wider text-surface-500 flex items-center gap-2"><CalendarClock className="w-4 h-4" /> Coming up next</h2>
          <div className="card divide-y divide-surface-200/70 dark:divide-surface-700/60">
            {upcoming.length === 0 ? (
              <div className="p-6 text-sm text-surface-500">Nothing is due soon.</div>
            ) : upcoming.map((r) => {
              const c = colorFor(r.department_id);
              const d = daysUntil(r.renewal_date);
              return (
                <button key={r.id} onClick={() => navigate(`/renewals?q=${encodeURIComponent(r.unique_id)}`)} className="w-full flex items-center gap-3 px-4 py-2 text-left hover:bg-surface-50 dark:hover:bg-surface-700/30 transition cursor-pointer">
                  <span className="w-2 h-2 rounded-full shrink-0" style={{ background: c.solid }} title={r.department_name} />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-black dark:text-white truncate">{r.client_name}</div>
                    <div className="text-[11px] text-surface-500 truncate">{r.service}{r.vendor ? ` · ${r.vendor}` : ''}</div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-xs font-bold tabular-nums text-black dark:text-white">{formatDate(r.renewal_date)}</div>
                    <div className={`text-[10px] font-bold ${d <= 7 ? 'text-rose-600' : 'text-amber-600 dark:text-amber-400'}`}>{relativeDays(d)}</div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
