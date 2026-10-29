import React, { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Send, Target, TrendingDown, ListChecks, Gauge } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { TierChip, PRIORITY, dueLabel } from './intelUi';
import RollingNumber from '../common/RollingNumber';

const inr = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
const lakh = (n) => (n >= 1e7 ? `₹${(n / 1e7).toFixed(2)} Cr` : n >= 1e5 ? `₹${(n / 1e5).toFixed(1)} L` : inr(n));
const inputCls = 'text-xs rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 px-2 py-1 w-16 focus:outline-none focus:ring-2 focus:ring-brand-400';
const BAR = { critical: 'bg-rose-500', high: 'bg-orange-500', medium: 'bg-amber-500', low: 'bg-emerald-500' };

export default function ExecutiveSummary({ base = '/renewals', canEdit = false, linkable = true }) {
  const { token, getValidToken } = useAuth(); const navigate = useNavigate(); const nav = (p) => { if (linkable) navigate(p); };
  const [days, setDays] = useState(30); const [s, setS] = useState(null); const [edit, setEdit] = useState(null);
  const api = useCallback(async (path, method = 'GET', body) => { const t = (await getValidToken?.()) || token; const r = await fetch(`/api${path}`, { method, headers: { Authorization: `Bearer ${t}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined }); const d = await r.json().catch(() => null); if (!r.ok) throw new Error(d?.error || 'Request failed'); return d; }, [token, getValidToken]);
  useEffect(() => { api(`/intel/executive-summary?days=${days}`).then(setS).catch(e => toast.error(e.message)); }, [api, days]);
  if (!s) return <p className="text-xs text-slate-500">Building the summary…</p>;
  const ex = s.exposure, maxTier = Math.max(1, ...ex.tiers.map(t => t.value));
  const saveTargets = async () => { try { await api('/intel/executive-summary/targets', 'PUT', edit); setEdit(null); setS(await api(`/intel/executive-summary?days=${days}`)); toast.success('Targets saved.'); } catch (e) { toast.error(e.message); } };
  return (
    <div className="space-y-5">
      <div className="card p-5 space-y-2 border-l-4 border-brand-500">
        <div className="flex items-center gap-2"><p className="text-sm font-bold text-slate-900 dark:text-white">{s.headline}</p><div className="ml-auto flex gap-1">{[7, 30, 90].map(d => <button key={d} onClick={() => setDays(d)} className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border ${days === d ? 'bg-brand-500 text-white border-brand-500' : 'border-slate-300 dark:border-white/15 text-slate-500'}`}>{d} days</button>)}</div>{canEdit && <button onClick={async () => { try { const r = await api('/intel/executive-summary/send', 'POST'); toast.success(`Sent to ${r.delivered.inapp} admin(s).`); } catch (e) { toast.error(e.message); } }} className="btn-secondary text-xs py-1 px-3 flex items-center gap-1"><Send className="w-3 h-3" /> Send to admins</button>}</div>
        <ul className="list-disc ml-5 space-y-1 text-sm text-slate-700 dark:text-slate-200">{s.narrative.map((l, i) => <li key={i}>{l}</li>)}</ul>
      </div>

      <div className="grid md:grid-cols-4 gap-3">
        {[['Open value', ex.open, `${ex.openCount} contracts`], ['Due in 30 days', ex.dueIn30, `60d ${lakh(ex.dueIn60)} · 90d ${lakh(ex.dueIn90)}`], ['At high / critical risk', ex.atRisk, `${ex.atRiskPct}% of open value`], ['Already lapsed', ex.lapsed, `${ex.lapsedCount} contracts`]].map(([l, v, sub]) => <div key={l} className="card p-3"><div className="text-xl font-extrabold text-slate-900 dark:text-white"><RollingNumber value={lakh(v)} /></div><div className="text-xs text-slate-500">{l}</div><div className="text-[11px] text-slate-400 mt-0.5">{sub}</div></div>)}
      </div>

      <div className="grid lg:grid-cols-2 gap-4">
        <div className="card p-4 space-y-2"><p className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5"><Gauge className="w-4 h-4 text-brand-500" /> Exposure by risk</p>
          {['critical', 'high', 'medium', 'low'].map(t => { const x = ex.tiers.find(y => y.tier === t) || { n: 0, value: 0 }; return <button key={t} onClick={() => nav(`${base}`)} className="w-full text-left"><div className="flex items-center gap-2 text-xs"><span className="w-16"><TierChip tier={t} /></span><div className="flex-1 h-2.5 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden"><div className={`h-full ${BAR[t]}`} style={{ width: `${x.value / maxTier * 100}%` }} /></div><span className="w-24 text-right tabular-nums text-slate-600 dark:text-slate-300">{lakh(x.value)}</span><span className="w-10 text-right text-slate-400">{x.n}</span></div></button>; })}
        </div>
        <div className="card p-4 space-y-2"><p className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5"><TrendingDown className="w-4 h-4 text-rose-500" /> What is driving the risk</p>
          {s.drivers.length === 0 ? <p className="text-xs text-slate-500">Nothing is at high risk.</p> : s.drivers.map(d => <div key={d.key} className="flex items-center gap-2 text-xs"><span className="flex-1 text-slate-700 dark:text-slate-200">{d.label}</span><span className="text-slate-400">{d.renewals} renewals</span><span className="w-20 text-right tabular-nums font-semibold">{lakh(d.value)}</span></div>)}
        </div>
        <div className="card p-4 space-y-2"><p className="text-sm font-bold text-slate-800 dark:text-slate-100">What changed (last {s.changes.days} days)</p>
          <div className="grid grid-cols-2 gap-2 text-xs"><div className="rounded-lg bg-emerald-50 dark:bg-emerald-500/10 p-2"><p className="font-bold text-emerald-700 dark:text-emerald-300 text-base">{s.changes.wins.count}</p><p className="text-emerald-700/80 dark:text-emerald-300/80">won · {lakh(s.changes.wins.value)}</p></div><div className="rounded-lg bg-rose-50 dark:bg-rose-500/10 p-2"><p className="font-bold text-rose-700 dark:text-rose-300 text-base">{s.changes.losses.count}</p><p className="text-rose-700/80 dark:text-rose-300/80">lost · {lakh(s.changes.losses.value)}</p></div></div>
          {s.changes.worsened.length > 0 && <div className="text-xs"><p className="font-semibold text-slate-600 dark:text-slate-300 mb-1">Risk rose in the past week</p>{s.changes.worsened.map(w => <button key={w.id} onClick={() => nav(`/renewals/${w.id}`)} className="w-full flex items-center gap-2 py-0.5 hover:underline text-left"><span className="flex-1 truncate">{w.client_name}</span><span className="text-slate-400">{w.was_score} → {w.now_score}</span><TierChip tier={w.now_tier} /></button>)}</div>}
          <p className="text-[11px] text-slate-400">{s.anomalies.total} open anomalies ({s.anomalies.critical} critical)</p>
        </div>
        <div className="card p-4 space-y-2"><p className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5"><ListChecks className="w-4 h-4 text-brand-500" /> Do these first</p>
          {s.actions.length === 0 ? <p className="text-xs text-slate-500">No pending actions.</p> : s.actions.map(a => { const d = dueLabel(a.due_date); return <button key={a.id} onClick={() => nav(`/renewals/${a.renewal_id}`)} className="w-full text-left flex items-start gap-2 text-xs hover:bg-slate-50 dark:hover:bg-white/5 rounded-lg p-1"><span className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${PRIORITY[a.priority].chip}`}>{PRIORITY[a.priority].label}</span><span className="flex-1"><b className="text-slate-800 dark:text-slate-100">{a.title}</b><br /><span className="text-slate-500">{a.client_name} · {lakh(a.value)} · {a.owner_name || 'unassigned'}</span></span><span className={d.tone}>{d.text}</span></button>; })}
        </div>
      </div>

      <div className="card p-4"><div className="flex items-center gap-2 mb-3"><p className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5"><Target className="w-4 h-4 text-brand-500" /> KPIs against target</p>{canEdit && !edit && <button onClick={() => setEdit({ ...s.targets })} className="ml-auto text-xs text-brand-600 dark:text-brand-300 hover:underline">Edit targets</button>}</div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">{s.kpis.map(k => <div key={k.key} className={`rounded-xl border p-3 ${k.status === 'behind' ? 'border-rose-300/70 bg-rose-50/50 dark:bg-rose-500/10' : k.status === 'on_track' ? 'border-emerald-300/70 bg-emerald-50/50 dark:bg-emerald-500/10' : 'border-slate-200 dark:border-white/10'}`}><p className="text-[11px] text-slate-500">{k.label}</p><p className="text-xl font-extrabold text-slate-900 dark:text-white">{k.value === null ? '—' : `${k.value}${k.unit}`}</p><p className="text-[11px] text-slate-500">target {edit ? <input className={inputCls} type="number" value={edit[k.key]} onChange={e => setEdit({ ...edit, [k.key]: Number(e.target.value) })} /> : `${k.target}${k.unit}`} · {k.status === 'nodata' ? 'no data yet' : k.status === 'on_track' ? 'on track' : 'behind'}</p></div>)}</div>
        {edit && <div className="flex gap-2 mt-3"><button onClick={saveTargets} className="btn-primary text-xs py-1.5 px-4">Save targets</button><button onClick={() => setEdit(null)} className="btn-secondary text-xs py-1.5 px-3">Cancel</button></div>}</div>
    </div>
  );
}
