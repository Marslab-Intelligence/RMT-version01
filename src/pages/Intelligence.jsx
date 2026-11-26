import useResource from '../lib/useResource';
import ResourceError from '../components/common/ResourceError';
import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Gauge, Radar, ShieldAlert, ListChecks, SlidersHorizontal, RefreshCw, Search, Loader2, Lightbulb } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import PageHeader from '../components/common/PageHeader';
import ExecutiveSummary from '../components/intel/ExecutiveSummary';
import { useIntelApi, TierChip, TIER, SEVERITY, PRIORITY, OWNER_ROLE, STATUS_LABEL, dueLabel } from '../components/intel/intelUi';
import AppSelect from '../components/AppSelect';

const inputCls = 'text-xs rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-brand-400';
const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const WEIGHT_LABELS = { engagement: 'Client engagement', history: 'Renewal history', quotation: 'Quotation status', payment: 'Payment health', market: 'Service & market', time: 'Time to renewal' };

function Tile({ label, value, sub, tone }) {
  return <div className="card p-3"><div className={`text-2xl font-extrabold ${tone || 'text-slate-900 dark:text-white'}`}>{value}</div><div className="text-xs text-slate-500">{label}</div>{sub && <div className="text-[11px] text-slate-400 mt-0.5">{sub}</div>}</div>;
}

export default function Intelligence() {
  const api = useIntelApi();
  const nav = useNavigate();
  const { user } = useAuth();
  const isAdmin = user?.role === 'super_admin' || user?.role === 'dept_admin';
  const isOwner = user?.role === 'super_admin';
  const [tab, setTab] = useState(() => new URLSearchParams(window.location.search).get('tab') || (['super_admin', 'dept_admin'].includes(user?.role) ? 'executive' : 'risk'));
  const [busy, setBusy] = useState(false);

  const getSummary = useCallback((signal) => api('/intel/summary', { signal }), [api]);
  const { data: summary, error: summaryError, reload: loadSummary } = useResource(getSummary);
  const recalc = async () => { setBusy(true); try { const r = await api('/risk/recalculate-all', { method: 'POST' }); toast.success(`Re-scored ${r.scored} renewals in ${r.ms} ms`); loadSummary(); setTab(t => t + ''); } catch (e) { toast.error(e.message); } finally { setBusy(false); } };

  const tiers = useMemo(() => Object.fromEntries((summary?.tiers || []).map(t => [t.tier, t])), [summary]);
  const sev = useMemo(() => Object.fromEntries((summary?.anomalies || []).map(t => [t.severity, t.n])), [summary]);
  const atRiskValue = (tiers.high?.value || 0) + (tiers.critical?.value || 0);
  const tabs = [...(isAdmin ? [['executive', 'Executive summary', Gauge]] : []), ['risk', 'Renewal risk', Radar], ['anomalies', 'Anomalies', ShieldAlert], ['actions', 'Actions', ListChecks], ...(isOwner ? [['settings', 'Settings', SlidersHorizontal]] : [])];

  return (
    <div className="space-y-5">
      <PageHeader title="Renewal Intelligence" subtitle="Explainable risk, anomaly checks and the next best action for every renewal" actions={isAdmin ? <button onClick={recalc} disabled={busy} className="btn-secondary text-xs py-1.5 px-3 flex items-center gap-1.5">{busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />} Recalculate now</button> : null} />
      {summaryError && <ResourceError error={summaryError} onRetry={loadSummary} />}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <Tile label="Critical risk" value={tiers.critical?.n || 0} tone="text-rose-600 dark:text-rose-400" sub={inr(tiers.critical?.value)} />
        <Tile label="High risk" value={tiers.high?.n || 0} tone="text-orange-600 dark:text-orange-400" sub={inr(tiers.high?.value)} />
        <Tile label="Revenue at risk (high + critical)" value={inr(atRiskValue)} />
        <Tile label="Open anomalies" value={Object.values(sev).reduce((a, b) => a + b, 0)} tone="text-amber-600 dark:text-amber-400" sub={`${sev.critical || 0} critical · ${sev.high || 0} high`} />
        <Tile label="Actions due" value={(summary?.actions?.overdue || 0) + (summary?.actions?.today || 0)} sub={`${summary?.actions?.overdue || 0} overdue · ${summary?.actions?.pending || 0} pending`} tone="text-brand-600 dark:text-brand-300" />
      </div>
      <div className="flex flex-wrap gap-1 border-b border-slate-200 dark:border-white/10">
        {tabs.map(([k, l, Icon]) => <button key={k} onClick={() => setTab(k)} className={`px-3 py-2 text-xs font-semibold flex items-center gap-1.5 border-b-2 -mb-px ${tab === k ? 'border-brand-500 text-brand-600 dark:text-brand-300' : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'}`}><Icon className="w-3.5 h-3.5" />{l}</button>)}
      </div>
      {tab === 'executive' && isAdmin && <ExecutiveSummary canEdit={isOwner} />}
      {tab === 'risk' && <RiskTab api={api} nav={nav} />}
      {tab === 'anomalies' && <AnomalyTab api={api} nav={nav} onChange={loadSummary} />}
      {tab === 'actions' && <ActionsTab api={api} nav={nav} isAdmin={isAdmin} onChange={loadSummary} />}
      {tab === 'settings' && isOwner && <SettingsTab api={api} onSaved={loadSummary} />}
    </div>
  );
}

function RiskTab({ api, nav }) {
  const [tier, setTier] = useState('');
  const [q, setQ] = useState('');
  const getData = useCallback((signal) => api(`/intel/risk-list?limit=100${tier ? `&tier=${tier}` : ''}${q ? `&q=${encodeURIComponent(q)}` : ''}`, { signal }), [api, tier, q]);
  const { data, error, reload: load } = useResource(getData, 250);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {['', 'critical', 'high', 'medium', 'low'].map(t => <button key={t || 'all'} onClick={() => setTier(t)} className={`px-3 py-1 rounded-full text-xs font-semibold border ${tier === t ? 'bg-brand-500 text-white border-brand-500' : 'border-slate-300 dark:border-white/15 text-slate-600 dark:text-slate-300'}`}>{t ? TIER[t].label : 'All open'}</button>)}
        <div className="relative ml-auto"><Search className="w-3.5 h-3.5 absolute left-2.5 top-2 text-slate-400" /><input className={`${inputCls} pl-8 w-56`} placeholder="Search client or service" value={q} onChange={e => setQ(e.target.value)} /></div>
      </div>
      {error ? <ResourceError error={error} onRetry={load} /> : !data ? <p className="text-xs text-slate-500">Loading…</p> : data.rows.length === 0 ? <p className="text-sm text-slate-500 py-8 text-center">No renewals in this view.</p> : (
        <div className="card overflow-hidden">
          <table className="w-full text-xs">
            <thead className="bg-black/[0.04] dark:bg-white/5 text-left text-slate-500"><tr><th className="px-3 py-2">Client</th><th className="px-3 py-2">Risk</th><th className="px-3 py-2">What is driving it</th><th className="px-3 py-2">Next action</th><th className="px-3 py-2 text-right">Value</th></tr></thead>
            <tbody>
              {data.rows.map(r => (
                <tr key={r.id} onClick={() => nav(`/renewals/${r.id}`)} className="border-t border-slate-100 dark:border-white/5 hover:bg-brand-50/50 dark:hover:bg-white/5 cursor-pointer align-top">
                  <td className="px-3 py-2"><p className="font-semibold text-slate-800 dark:text-slate-100">{r.client_name}</p><p className="text-slate-500">{r.service} · {String(r.renewal_date).slice(0, 10)}</p></td>
                  <td className="px-3 py-2 whitespace-nowrap"><TierChip tier={r.tier} score={r.score} />{r.open_anomalies > 0 && <p className="text-[10px] text-amber-600 mt-1">{r.open_anomalies} anomal{r.open_anomalies === 1 ? 'y' : 'ies'}</p>}</td>
                  <td className="px-3 py-2 text-slate-600 dark:text-slate-300 max-w-[360px]">{(r.top || []).slice(0, 3).map(f => f.value).join(' · ')}</td>
                  <td className="px-3 py-2 text-slate-600 dark:text-slate-300 max-w-[220px]">{r.next_action || '—'}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{inr(r.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="px-3 py-2 text-[11px] text-slate-400">Showing {data.rows.length} of {data.total}. Click a row for the full explanation.</p>
        </div>
      )}
    </div>
  );
}

function AnomalyTab({ api, nav, onChange }) {
  const [f, setF] = useState({ severity: '', type: '', status: 'active' });
  const [rev, setRev] = useState(null);
  const [note, setNote] = useState('');
  const getData = useCallback((signal) => api(`/${f.type ? `anomalies/${f.type}` : 'anomalies'}?limit=100&status=${f.status}${f.severity ? `&severity=${f.severity}` : ''}`, { signal }), [api, f]);
  const { data, error, reload: load } = useResource(getData);
  const save = async () => { try { await api(`/anomalies/${rev.id}/status`, { method: 'PUT', json: { status: rev.status, notes: note } }); toast.success('Review saved.'); setRev(null); setNote(''); load(); onChange(); } catch (e) { toast.error(e.message); } };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <AppSelect value={f.severity} onChange={e => setF({ ...f, severity: e.target.value })} size="sm"><option value="">All severities</option>{Object.keys(SEVERITY).map(s => <option key={s} value={s}>{SEVERITY[s].label}</option>)}</AppSelect>
        <AppSelect value={f.type} onChange={e => setF({ ...f, type: e.target.value })} size="sm"><option value="">All types</option>{Object.entries(data?.types || {}).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</AppSelect>
        <AppSelect value={f.status} onChange={e => setF({ ...f, status: e.target.value })} size="sm"><option value="active">Needs attention</option><option value="approved">Approved</option><option value="action_taken">Action taken</option><option value="all">Everything</option></AppSelect>
      </div>
      {error ? <ResourceError error={error} onRetry={load} /> : !data ? <p className="text-xs text-slate-500">Loading…</p> : data.rows.length === 0 ? <p className="text-sm text-slate-500 py-8 text-center">No anomalies here — nothing unusual detected.</p> : (
        <ul className="space-y-2">
          {data.rows.map(a => (
            <li key={a.id} className="card p-3 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${SEVERITY[a.severity].chip}`}>{SEVERITY[a.severity].label}</span>
                <span className="text-slate-400">{data.types[a.type]}</span>
                <button onClick={() => nav(`/renewals/${a.renewal_id}`)} className="font-semibold text-slate-800 dark:text-slate-100 hover:underline">{a.client_name}</button>
                <span className="text-slate-500">{a.service} · {a.unique_id}</span>
                <span className="ml-auto text-slate-400">{STATUS_LABEL[a.status]}</span>
              </div>
              <p className="mt-1 text-slate-700 dark:text-slate-200">{a.title}</p>
              <p className="text-slate-500 flex items-start gap-1 mt-0.5"><Lightbulb className="w-3 h-3 mt-0.5 flex-shrink-0" />{a.recommendation}</p>
              {a.details?.previous !== undefined && <p className="text-slate-500 mt-0.5">Before ₹{Number(a.details.previous).toLocaleString('en-IN')} → now ₹{Number(a.details.current).toLocaleString('en-IN')}</p>}
              {a.notes && <p className="text-slate-400 mt-0.5">Note: {a.notes}</p>}
              {['open', 'needs_review'].includes(a.status) && (rev?.id === a.id ? (
                <div className="mt-2 flex flex-wrap gap-2 items-center"><input className={`${inputCls} flex-1 min-w-[180px]`} placeholder="Investigation note (optional)" value={note} onChange={e => setNote(e.target.value)} /><button onClick={save} className="btn-primary text-xs py-1 px-3">Save “{STATUS_LABEL[rev.status]}”</button><button onClick={() => setRev(null)} className="text-slate-400 px-1">Cancel</button></div>
              ) : (
                <div className="flex flex-wrap gap-2 mt-2">{[['approved', 'Reviewed – approved'], ['action_taken', 'Reviewed – action taken'], ['needs_review', 'Needs review']].map(([s, l]) => <button key={s} onClick={() => setRev({ id: a.id, status: s })} className="btn-secondary text-[11px] py-1 px-2.5">{l}</button>)}</div>
              ))}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ActionsTab({ api, nav, isAdmin, onChange }) {
  const [scope, setScope] = useState(isAdmin ? 'team' : 'mine');
  const [due, setDue] = useState('');
  const [people, setPeople] = useState([]);
  const getData = useCallback((signal) => api(`/actions?scope=${scope}&limit=150${due ? `&due=${due}` : ''}`, { signal }), [api, scope, due]);
  const { data, error, reload: load } = useResource(getData);
  useEffect(() => {
    if (!isAdmin) return;
    const controller = new AbortController();
    api('/intel/assignees', { signal: controller.signal }).then(result => {
      if (!controller.signal.aborted) setPeople(result);
    }).catch(() => {});
    return () => controller.abort();
  }, [api, isAdmin]);
  const done = async (a) => { try { await api(`/renewals/${a.renewal_id}/action-history`, { method: 'POST', json: {} }); toast.success('Marked done.'); load(); onChange(); } catch (e) { toast.error(e.message); } };
  const assign = async (a, uid) => { if (!uid) return; try { await api('/actions/assign', { method: 'POST', json: { action_id: a.id, owner_user_id: uid } }); toast.success('Assigned.'); load(); } catch (e) { toast.error(e.message); } };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2 items-center">
        {isAdmin && <AppSelect value={scope} onChange={e => setScope(e.target.value)} size="sm"><option value="team">Whole team</option><option value="mine">Assigned to me</option></AppSelect>}
        <AppSelect value={due} onChange={e => setDue(e.target.value)} size="sm"><option value="">All pending</option><option value="today">Due today or earlier</option><option value="overdue">Overdue</option></AppSelect>
      </div>
      {error ? <ResourceError error={error} onRetry={load} /> : !data ? <p className="text-xs text-slate-500">Loading…</p> : data.rows.length === 0 ? <p className="text-sm text-slate-500 py-8 text-center">No pending actions.</p> : (
        <ul className="space-y-2">
          {data.rows.map(a => { const d = dueLabel(a.due_date); return (
            <li key={a.id} className="card p-3 text-xs flex flex-wrap items-center gap-x-4 gap-y-2">
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${PRIORITY[a.priority].chip}`}>{PRIORITY[a.priority].label}</span>
              <div className="min-w-[220px] flex-1"><p className="font-semibold text-slate-800 dark:text-slate-100">{a.title}</p><button onClick={() => nav(`/renewals/${a.renewal_id}`)} className="text-slate-500 hover:underline">{a.client_name} · {a.service}</button><p className="text-slate-400 mt-0.5">{a.reason}</p></div>
              <div className="text-slate-600 dark:text-slate-300 w-40"><p>{a.owner_name || OWNER_ROLE[a.owner_role]}</p><p className={d.tone}>{d.text}</p></div>
              {isAdmin && <AppSelect className={`${inputCls} w-36`} value="" onChange={e => assign(a, e.target.value)}><option value="">Reassign…</option>{people.map(p => <option key={p.id} value={p.id}>{p.full_name}</option>)}</AppSelect>}
              <button onClick={() => done(a)} className="btn-primary text-xs py-1 px-3">Done</button>
            </li>); })}
        </ul>
      )}
    </div>
  );
}

function SettingsTab({ api, onSaved }) {
  const getConfig = useCallback((signal) => api('/risk-config', { signal }), [api]);
  const { data, error, reload: load } = useResource(getConfig);
  const [edited, setEdited] = useState(null);
  const cfg = edited ?? data;
  const setCfg = (update) => setEdited(current => update(current ?? data));
  const [saving, setSaving] = useState(false);
  if (error) return <ResourceError error={error} onRetry={load} />;
  if (!cfg) return <p className="text-xs text-slate-500">Loading…</p>;
  const setRisk = (part, k, v) => setCfg(c => ({ ...c, risk: { ...c.risk, [part]: { ...c.risk[part], [k]: v } } }));
  const setAnom = (k, v) => setCfg(c => ({ ...c, anomaly: { ...c.anomaly, [k]: v } }));
  const total = Object.values(cfg.risk.weights).reduce((a, b) => a + Number(b), 0) || 1;
  const save = async () => {
    setSaving(true);
    try {
      await api('/risk-config', { method: 'PUT', json: { industry: cfg.industry, applyTemplate: false, weights: cfg.risk.weights, thresholds: cfg.risk.thresholds, params: cfg.risk.params } });
      const r = await api('/anomaly-config', { method: 'PUT', json: { industry: cfg.industry, applyTemplate: false, ...cfg.anomaly } });
      setCfg(c => ({ ...c, ...r })); await api('/risk/recalculate-all', { method: 'POST' }); toast.success('Saved and re-scored all renewals.'); onSaved();
    } catch (e) { toast.error(e.message); } finally { setSaving(false); }
  };
  const pickIndustry = async (industry) => { try { const r = await api('/risk-config', { method: 'PUT', json: { industry, applyTemplate: true } }); setCfg(c => ({ ...c, ...r })); toast.success(`${cfg.industries[industry].label} template applied.`); } catch (e) { toast.error(e.message); } };
  const num = (k, v, onChange, w = 'w-20') => <input type="number" className={`${inputCls} ${w}`} value={v} onChange={e => onChange(k, e.target.value === '' ? '' : Number(e.target.value))} />;
  return (
    <div className="grid lg:grid-cols-2 gap-5">
      <div className="card p-4 space-y-4">
        <div><p className="text-sm font-bold text-slate-800 dark:text-slate-100">Industry template</p><p className="text-xs text-slate-500 mb-2">Presets the risk weights and margin baseline for your kind of business.</p>
          <AppSelect className={inputCls} value={cfg.industry} onChange={e => pickIndustry(e.target.value)}>{Object.entries(cfg.industries).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</AppSelect></div>
        <div><p className="text-sm font-bold text-slate-800 dark:text-slate-100 mb-2">Risk weights</p>
          {Object.entries(cfg.risk.weights).map(([k, w]) => <div key={k} className="flex items-center gap-2 text-xs mb-1.5"><span className="w-40 text-slate-600 dark:text-slate-300">{WEIGHT_LABELS[k]}</span><input type="range" min="0" max="50" value={w} onChange={e => setRisk('weights', k, Number(e.target.value))} className="flex-1" /><span className="w-14 text-right tabular-nums text-slate-500">{Math.round(w / total * 100)}%</span></div>)}
          <p className="text-[11px] text-slate-400">Weights are shown as a share of the total, so they always add up to 100%.</p></div>
        <div><p className="text-sm font-bold text-slate-800 dark:text-slate-100 mb-2">Risk bands (score from)</p>
          <div className="flex gap-3 text-xs flex-wrap">{[['medium', 'Medium'], ['high', 'High'], ['critical', 'Critical']].map(([k, l]) => <label key={k} className="flex items-center gap-1.5">{l} {num(k, cfg.risk.thresholds[k], (kk, v) => setRisk('thresholds', kk, v), 'w-16')}</label>)}</div></div>
        <div><p className="text-sm font-bold text-slate-800 dark:text-slate-100 mb-2">Risk rules</p>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <label>No-contact limit (days) {num('noContactDays', cfg.risk.params.noContactDays, (k, v) => setRisk('params', k, v))}</label>
            <label>Late invoice after (days) {num('lateInvoiceDays', cfg.risk.params.lateInvoiceDays, (k, v) => setRisk('params', k, v))}</label>
            <label>Quote lead time (days) {num('quoteLeadDays', cfg.risk.params.quoteLeadDays, (k, v) => setRisk('params', k, v))}</label>
            <label>High-value from (₹) {num('highValue', cfg.risk.params.highValue, (k, v) => setRisk('params', k, v), 'w-28')}</label>
          </div></div>
      </div>
      <div className="card p-4 space-y-4">
        <p className="text-sm font-bold text-slate-800 dark:text-slate-100">Anomaly rules</p>
        <div className="grid grid-cols-2 gap-2 text-xs">
          <label>Value change flag (%) {num('valueChangePct', cfg.anomaly.valueChangePct, setAnom)}</label>
          <label>Discount flag (%) {num('discountPct', cfg.anomaly.discountPct, setAnom)}</label>
          <label>Margin baseline (%) {num('marginBaselinePct', cfg.anomaly.marginBaselinePct, setAnom)}</label>
          <label>Margin tolerance (pts) {num('marginTolerancePts', cfg.anomaly.marginTolerancePts, setAnom)}</label>
          <label>Duplicate window (days) {num('duplicateWindowDays', cfg.anomaly.duplicateWindowDays, setAnom)}</label>
          <label>Payment overdue after (days) {num('paymentOverdueDays', cfg.anomaly.paymentOverdueDays, setAnom)}</label>
          <label>Outlier multiple (×) {num('outlierMultiple', cfg.anomaly.outlierMultiple, setAnom)}</label>
        </div>
        <div><p className="text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">Checks switched on</p>
          <div className="grid grid-cols-2 gap-1.5 text-xs">{Object.entries(cfg.anomalyTypes).map(([k, l]) => <label key={k} className="flex items-center gap-1.5"><input type="checkbox" checked={cfg.anomaly.enabled[k] !== false} onChange={e => setCfg(c => ({ ...c, anomaly: { ...c.anomaly, enabled: { ...c.anomaly.enabled, [k]: e.target.checked } } }))} />{l}</label>)}</div></div>
        <button onClick={save} disabled={saving} className="btn-primary text-xs py-2 px-4 flex items-center gap-1.5">{saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Save and re-score everything</button>
      </div>
    </div>
  );
}
