import useResource from '../../lib/useResource';
import ResourceError from '../../components/common/ResourceError';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { ResponsiveContainer, AreaChart, Area, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, Legend, Cell, LabelList } from 'recharts';
import { RotateCcw, ChevronLeft, ChevronRight, Printer, Settings2, X, Download, Loader2, Info, TrendingUp, TrendingDown, Minus, AlertTriangle, Send } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import AppSelect from '../../components/AppSelect';
import RollingNumber from '../../components/common/RollingNumber';

// ── formatting ──────────────────────────────────────────────────────────────────────────────────────────────
const inr = (n) => {
  if (n == null) return '–';
  const a = Math.abs(n);
  if (a >= 1e7) return `₹${(n / 1e7).toFixed(2)} Cr`;
  if (a >= 1e5) return `₹${(n / 1e5).toFixed(2)} L`;
  return `₹${Math.round(n).toLocaleString('en-IN')}`;
};
const fmtMeasure = (v, unit) => (v == null ? '–' : unit === '%' ? `${v}%` : unit === '₹' ? inr(v) : String(v));
const when = (d) => (d ? new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
const STATE_NOTE = { in_progress: 'in progress', upcoming: 'upcoming' };
const TONE = { good: 'text-emerald-600 dark:text-emerald-400', bad: 'text-rose-600 dark:text-rose-400', neutral: 'text-surface-600 dark:text-surface-300' };
const DOT = { good: 'bg-emerald-500', watch: 'bg-amber-500', risk: 'bg-rose-500', nodata: 'bg-surface-400' };
const MODES = [['yoy', 'Year on year'], ['qoq', 'Quarter by quarter'], ['ytd', 'Year to date']];
const MEASURES = [['rate', 'Renewal rate'], ['renewed_value', 'Renewed value'], ['lost_value', 'Lost value'], ['due', 'Contracts due'], ['collected', 'Cash collected']];
const SLICES = [['department', 'Department'], ['service', 'Service'], ['vendor', 'Vendor'], ['owner', 'Owner'], ['client', 'Client']];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const IND_HELP = { renewal_rate: 'Higher is better', margin: 'Higher is better', overdue_share: 'Lower is better', top_vendor_share: 'Lower is better', collections: 'Higher is better' };

const tipProps = (dark) => ({
  contentStyle: { borderRadius: 10, fontSize: 12, padding: '6px 10px', border: `1px solid ${dark ? 'rgba(255,255,255,0.18)' : 'rgba(0,0,0,0.12)'}`, background: dark ? '#1f1f23' : '#ffffff', color: dark ? '#f4f4f5' : '#1d1230', boxShadow: '0 6px 20px rgba(0,0,0,0.25)' },
  labelStyle: { color: dark ? '#f4f4f5' : '#1d1230', fontWeight: 700 },
  itemStyle: { color: dark ? '#e4e4e7' : '#1d1230' },
  cursor: { fill: dark ? 'rgba(255,255,255,0.07)' : 'rgba(122,42,134,0.08)' },
});

const card = 'rounded-2xl border border-surface-200/80 dark:border-white/10 bg-white/80 dark:bg-white/[0.04] backdrop-blur-xl shadow-sm';

function Delta({ c, lowerBetter }) {
  if (!c || c.delta == null) return <span className="text-[11px] text-surface-400">{c?.value == null ? `no ${c?.label || 'comparison'} data` : ''}</span>;
  const up = c.delta > 0; const flat = c.delta === 0;
  const good = flat ? null : (c.lowerBetter || lowerBetter ? !up : up);
  const Icon = flat ? Minus : up ? TrendingUp : TrendingDown;
  return (
    <span className={`inline-flex items-center gap-1 text-[11px] font-bold ${good == null ? 'text-surface-500' : good ? TONE.good : TONE.bad}`}>
      <Icon className="w-3 h-3" /> {up ? '+' : ''}{c.delta}{c.unit === 'pts' ? ' pts' : '%'} <span className="font-medium text-surface-400">vs {c.label}</span>
    </span>
  );
}

function Tile({ t, onOpen }) {
  const { isDarkMode: dk } = useTheme();
  const tp = tipProps(dk);
  const big = t.display != null ? t.display : t.money ? inr(t.value) : t.value ?? '–';
  return (
    <button type="button" onClick={() => onOpen(t.drill, t.label)} className={`${card} text-left p-4 hover:-translate-y-0.5 hover:border-brand-400/60 transition cursor-pointer`}>
      <p className="text-[11px] font-black uppercase tracking-wider text-surface-500 dark:text-surface-400">{t.label}</p>
      <p className={`mt-1 font-black tabular-nums ${t.display === 'In progress' ? 'text-lg text-amber-600 dark:text-amber-400' : 'text-2xl text-surface-950 dark:text-white'}`}>{big}</p>
      {t.money2 != null && <p className="text-[11px] font-semibold text-surface-500">{inr(t.money2)} at stake</p>}
      {t.note && <p className="text-[11px] text-surface-500 dark:text-surface-400 mt-0.5">{t.note}</p>}
      {t.compare && <div className="mt-1.5"><Delta c={t.compare} /></div>}
      {t.trend && t.trend.some((x) => x.value != null) && (
        <div className="mt-2">
          <div className="h-14 -mx-1"><ResponsiveContainer width="100%" height="100%">
            {t.key === 'overdue_no_answer' || t.key === 'pipeline' ? (
              <BarChart data={t.trend} margin={{ top: 2, right: 2, left: 2, bottom: 0 }}><XAxis dataKey="label" hide /><Tooltip {...tp} formatter={(v) => [t.key === 'pipeline' ? inr(v) : `${v} contracts`, t.key === 'pipeline' ? 'Falls due' : 'Overdue']} labelFormatter={(l) => l} /><Bar dataKey="value" radius={[3, 3, 0, 0]} fill={t.key === 'overdue_no_answer' ? '#f59e0b' : '#38bdf8'} /></BarChart>
            ) : (
              <AreaChart data={t.trend} margin={{ top: 4, right: 4, left: 4, bottom: 0 }}><defs><linearGradient id={`g-${t.key}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#c026d3" stopOpacity={0.35} /><stop offset="100%" stopColor="#c026d3" stopOpacity={0} /></linearGradient></defs><XAxis dataKey="label" hide /><Tooltip {...tp} formatter={(v) => [v == null ? 'in progress' : t.trendUnit === '%' ? `${v}%` : inr(v), 'Value']} /><Area type="monotone" dataKey="value" stroke="#c026d3" strokeWidth={2} fill={`url(#g-${t.key})`} connectNulls dot={{ r: 2 }} /></AreaChart>
            )}
          </ResponsiveContainer></div>
          <p className="text-[10px] text-surface-400">{t.trendNote}</p>
        </div>
      )}
    </button>
  );
}

function ContractsDrawer({ spec, token, onClose }) {
  const { authFetch } = useAuth();
  const q = useMemo(() => new URLSearchParams(Object.entries(spec.query).filter(([, v]) => v != null && v !== '')).toString(), [spec]);
  const getContracts = useCallback(async (signal) => {
    const response = await authFetch(`/api/ceo/compare/contracts?${q}`, { cache: 'no-store', signal });
    if (!response.ok) throw new Error('Could not load the contracts.');
    return (await response.json()).rows || [];
  }, [authFetch, q]);
  const { data: rows, error, reload } = useResource(getContracts);
  useEffect(() => { const k = (e) => e.key === 'Escape' && onClose(); document.addEventListener('keydown', k); return () => document.removeEventListener('keydown', k); }, [onClose]);
  const exportCsv = async () => {
    try {
      const r = await fetch(`/api/ceo/compare/contracts.csv?${q}`, { headers: { Authorization: `Bearer ${token}` } });
      const b = await r.blob(); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `rmt-${spec.query.metric}.csv`; a.click(); URL.revokeObjectURL(a.href);
    } catch { toast.error('Export failed.'); }
  };
  const total = rows ? rows.reduce((s, r) => s + r.value, 0) : 0;
  const OUT = { renewed: 'text-emerald-600', lost: 'text-rose-600', overdue: 'text-amber-600', open: 'text-sky-600' };
  return createPortal(
    <div className="fixed inset-0 z-[1000] flex justify-end bg-black/40 backdrop-blur-sm print:hidden" onMouseDown={onClose}>
      <aside onMouseDown={(e) => e.stopPropagation()} className="w-full max-w-3xl h-full bg-white dark:bg-surface-950 border-l border-surface-200 dark:border-white/10 flex flex-col shadow-2xl">
        <div className="p-4 border-b border-surface-200 dark:border-white/10 flex items-start justify-between gap-3">
          <div><p className="text-[11px] font-black uppercase tracking-wider text-brand-600 dark:text-brand-400">The contracts behind this number</p><h2 className="text-lg font-black text-surface-950 dark:text-white">{spec.title}</h2>
            <p className="text-xs text-surface-500">{error ? '' : rows ? `${rows.length} contract${rows.length === 1 ? '' : 's'} · ${inr(total)}` : 'Loading…'}</p></div>
          <div className="flex gap-2"><button onClick={exportCsv} disabled={!rows?.length} className="btn-secondary !py-1.5 !px-3 text-xs flex items-center gap-1.5 disabled:opacity-50"><Download className="w-3.5 h-3.5" /> Export CSV</button><button onClick={onClose} className="p-2 rounded-xl hover:bg-surface-100 dark:hover:bg-white/10 cursor-pointer" aria-label="Close"><X className="w-4 h-4" /></button></div>
        </div>
        <div className="flex-1 overflow-auto custom-scrollbar">
          {error ? <ResourceError error={error} onRetry={reload} /> : rows === null ? <div className="p-10 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-brand-500" /></div> : rows.length === 0 ? <p className="p-10 text-center text-sm text-surface-500">No contracts here.</p> : (
            <table className="w-full text-xs"><thead className="sticky top-0 bg-surface-50 dark:bg-surface-900 text-surface-500 text-left"><tr>{['RMT-ID', 'Client', 'Service', 'Vendor', 'Owner', 'Date', 'Value', 'Outcome'].map((h) => <th key={h} className="px-3 py-2 font-bold whitespace-nowrap">{h}</th>)}</tr></thead>
              <tbody className="divide-y divide-surface-100 dark:divide-white/5">{rows.map((r) => (
                <tr key={r.id} className="hover:bg-surface-50 dark:hover:bg-white/5"><td className="px-3 py-2 font-mono font-bold whitespace-nowrap">{r.rmtId}</td><td className="px-3 py-2 font-semibold max-w-[160px] truncate" title={r.client}>{r.client}</td><td className="px-3 py-2 max-w-[130px] truncate">{r.service}</td><td className="px-3 py-2">{r.vendor || '—'}</td><td className="px-3 py-2 whitespace-nowrap">{r.owner || '—'}</td><td className="px-3 py-2 whitespace-nowrap">{r.renewalDate}</td><td className="px-3 py-2 tabular-nums whitespace-nowrap">{inr(r.value)}</td><td className={`px-3 py-2 font-bold capitalize ${OUT[r.outcome]}`}>{r.outcome}{r.lossReason ? <span className="block font-normal text-[10px] text-surface-500">{r.lossReason}</span> : null}</td></tr>
              ))}</tbody></table>
          )}
        </div>
      </aside>
    </div>, document.body);
}

function SettingsDrawer({ data, token, onClose, onSaved }) {
  const [th, setTh] = useState(() => JSON.parse(JSON.stringify(data.settings.thresholds)));
  const [fy, setFy] = useState(String(data.settings.fiscalStartMonth));
  const [email, setEmail] = useState(Boolean(data.settings.monthlyEmail));
  const [busy, setBusy] = useState(false);
  const call = async (path, method, body) => { const r = await fetch(`/api/ceo/compare${path}`, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body) }); const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || 'Failed'); return d; };
  const save = async () => { setBusy(true); try { await call('/settings', 'PUT', { thresholds: th, monthlyEmail: email, fiscalYearStartMonth: undefined, fiscalStartMonth: parseInt(fy, 10) }); toast.success('Saved.'); onSaved(); onClose(); } catch (e) { toast.error(e.message); } finally { setBusy(false); } };
  const test = async () => { try { const d = await call('/send-test', 'POST', {}); toast.success(`Sent a test brief to ${d.to}.`); } catch (e) { toast.error(e.message); } };
  const set = (k, f, v) => setTh((t) => ({ ...t, [k]: { ...t[k], [f]: v === '' ? '' : Number(v) } }));
  const labels = Object.fromEntries(data.health.map((h) => [h.key, h.label]));
  return createPortal(
    <div className="fixed inset-0 z-[1000] flex justify-end bg-black/40 backdrop-blur-sm print:hidden" onMouseDown={onClose}>
      <aside onMouseDown={(e) => e.stopPropagation()} className="w-full max-w-md h-full bg-white dark:bg-surface-950 border-l border-surface-200 dark:border-white/10 flex flex-col shadow-2xl overflow-y-auto">
        <div className="p-4 border-b border-surface-200 dark:border-white/10 flex items-center justify-between"><h2 className="text-lg font-black text-surface-950 dark:text-white">Review settings</h2><button onClick={onClose} className="p-2 rounded-xl hover:bg-surface-100 dark:hover:bg-white/10 cursor-pointer"><X className="w-4 h-4" /></button></div>
        <div className="p-4 space-y-5">
          <div><h3 className="text-sm font-black text-surface-900 dark:text-white">When is a number green, amber or red?</h3><p className="text-xs text-surface-500 mb-3">Set your own lines. “Good” is the green line; “Watch” is the amber line; beyond it is red.</p>
            <div className="space-y-2.5">{Object.keys(th).map((k) => (
              <div key={k} className="grid grid-cols-[1fr_72px_72px] gap-2 items-center"><div><p className="text-xs font-bold text-surface-800 dark:text-surface-100">{labels[k] || k}</p><p className="text-[10px] text-surface-400">{IND_HELP[k]}</p></div>
                <label className="text-[10px] text-surface-500">Good %<input type="number" min="0" max="100" className="input-field w-full !py-1 text-xs" value={th[k].good} onChange={(e) => set(k, 'good', e.target.value)} /></label>
                <label className="text-[10px] text-surface-500">Watch %<input type="number" min="0" max="100" className="input-field w-full !py-1 text-xs" value={th[k].watch} onChange={(e) => set(k, 'watch', e.target.value)} /></label></div>))}</div></div>
          <div><label className="text-sm font-black text-surface-900 dark:text-white block mb-1">Financial year starts in</label><AppSelect value={fy} onChange={(e) => setFy(e.target.value)} size="md">{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</AppSelect></div>
          <div className="p-3 rounded-xl bg-surface-50 dark:bg-white/5 border border-surface-200 dark:border-white/10"><label className="flex items-start gap-3 cursor-pointer"><button type="button" role="switch" aria-checked={email} onClick={() => setEmail(!email)} className={`mt-0.5 w-10 h-6 rounded-full relative shrink-0 transition-colors ${email ? 'bg-brand-500' : 'bg-surface-300 dark:bg-surface-700'}`}><span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all ${email ? 'left-[18px]' : 'left-0.5'}`} /></button><span><span className="block text-sm font-bold text-surface-900 dark:text-white">Email me this review on the 1st of every month</span><span className="block text-xs text-surface-500">The same numbers as this page, sent to the CEO's email.</span></span></label>
            <button onClick={test} className="mt-3 btn-secondary !py-1.5 !px-3 text-xs flex items-center gap-1.5"><Send className="w-3.5 h-3.5" /> Send me a test now</button></div>
          <button onClick={save} disabled={busy} className="btn-primary w-full">{busy ? 'Saving…' : 'Save settings'}</button>
        </div>
      </aside>
    </div>, document.body);
}

export default function CeoQuarterReview({ embedded = false }) {
  const { token, authFetch } = useAuth();
  const { isDarkMode } = useTheme();
  const [params, setParams] = useSearchParams();
  const mode = params.get('mode') || 'yoy'; const measure = params.get('measure') || 'rate'; const slice = params.get('slice') || 'department';
  const dept = params.get('dept') || ''; const quarter = params.get('q') || '';
  const [tab, setTab] = useState('outcomes'); const [drill, setDrill] = useState(null); const [showSettings, setShowSettings] = useState(false); const [showHow, setShowHow] = useState(false); const [printing, setPrinting] = useState(false); const [depts, setDepts] = useState([]);

  const setParam = (k, v) => setParams((p) => { const n = new URLSearchParams(p); if (v) n.set(k, v); else n.delete(k); return n; }, { replace: true });
  const getReview = useCallback(async (signal) => {
    const query = new URLSearchParams({ mode, measure, slice });
    if (dept) query.set('dept', dept);
    if (quarter) query.set('quarter', quarter);
    const response = await authFetch(`/api/ceo/compare?${query}`, { cache: 'no-store', signal });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Could not load the review.');
    return result;
  }, [mode, measure, slice, dept, quarter, authFetch]);
  const { data, error, loading, reload: load } = useResource(getReview);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    authFetch('/api/ceo/departments', { signal }).then(r => r.json()).then(result => {
      if (signal.aborted) return;
      const departments = Array.isArray(result) ? result : result.departments || [];
      setDepts(departments.map(x => ({ id: x.id ?? x.departmentId, name: x.name ?? x.departmentName })).filter(x => x.id));
    }).catch(() => {});
    return () => controller.abort();
  }, [authFetch]);

  const openDrill = (d, title) => { if (!d) return; setDrill({ title, query: { ...d, dept, slice: d.slice, sliceValue: d.sliceValue } }); };
  const stepQuarter = (by) => { const [fy, q] = data.meta.focus.key.split('-').map(Number); const n = fy * 4 + (q - 1) + by; setParam('q', `${Math.floor(n / 4)}-${(n % 4) + 1}`); };
  const hasChanges = Boolean(params.get('mode') || params.get('measure') || params.get('slice') || params.get('dept') || params.get('q'));
  const resetAll = () => { setParams(new URLSearchParams(), { replace: true }); setTab('outcomes'); toast.success('Back to the default view.'); };
  const printPack = () => { setPrinting(true); setTimeout(() => { window.print(); setPrinting(false); }, 350); };

  const axis = isDarkMode ? '#a1a1aa' : '#6b7280'; const grid = isDarkMode ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.07)';
  const chart = data?.chart;
  const chartData = useMemo(() => {
    if (!chart) return [];
    if (chart.mode === 'qoq') return chart.series.map((s) => ({ name: s.label + (STATE_NOTE[s.state] ? ` (${STATE_NOTE[s.state]})` : ''), value: s.value, state: s.state, from: s.from, to: s.to }));
    return chart.series.map((s) => ({ name: s.label + (STATE_NOTE[s.thisState] ? ` (${STATE_NOTE[s.thisState]})` : ''), this: s.this, last: s.last, thisState: s.thisState, from: s.from, to: s.to }));
  }, [chart]);
  const unit = data?.meta.measureUnit;
  const tickFmt = (v) => (unit === '%' ? `${v}%` : unit === '₹' ? inr(v) : v);

  if (error) return <div className={`${card} p-8 text-center`}><AlertTriangle className="w-6 h-6 mx-auto text-rose-500" /><p className="mt-2 text-sm text-surface-700 dark:text-surface-200">{error}</p><button onClick={load} className="btn-primary mt-3">Try again</button></div>;
  if (!data) return <div className="py-24 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-brand-500" /></div>;
  const m = data.meta;
  const tabs = [['outcomes', 'Outcomes'], ['breakdown', 'Breakdown'], ['risk', 'Risk & cash'], ['forecast', 'Forecast']];
  const showTab = (k) => printing || tab === k;

  return (
    <div className="space-y-5 pb-12 animate-fade-in ceo-review">
      <style>{`@media print { aside, header, nav, .no-print { display: none !important; } body { background: #fff !important; } .ceo-review { padding: 0 !important; } .ceo-review * { color-adjust: exact; -webkit-print-color-adjust: exact; } main { padding: 0 !important; overflow: visible !important; } }`}</style>

      {/* Sticky controls */}
      <div className={`${embedded ? '' : 'sticky top-0 z-30 '}-mx-1 px-1 pt-1 pb-3 backdrop-blur-xl bg-surface-50/80 dark:bg-surface-950/70 border-b border-surface-200/70 dark:border-white/10 no-print`}>
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="mr-1">{embedded ? <h2 className="text-xl font-black tracking-tight text-surface-950 dark:text-white leading-tight">Quarter Review</h2> : <h1 className="text-xl font-black tracking-tight text-surface-950 dark:text-white leading-tight">Quarter Review</h1>}<p className="text-[11px] text-surface-500">Compare quarters and years, with the contracts behind every number</p></div>
          <div className="flex items-center rounded-xl border border-surface-200 dark:border-white/10 bg-white/70 dark:bg-white/5">
            <button onClick={() => stepQuarter(-1)} className="p-1.5 hover:bg-surface-100 dark:hover:bg-white/10 rounded-l-xl cursor-pointer" aria-label="Earlier quarter"><ChevronLeft className="w-4 h-4" /></button>
            <span className="px-2 text-xs font-black text-surface-900 dark:text-white whitespace-nowrap">{m.focus.label}{m.focus.state !== 'closed' ? ` · ${STATE_NOTE[m.focus.state]}` : ''}</span>
            <button onClick={() => stepQuarter(1)} className="p-1.5 hover:bg-surface-100 dark:hover:bg-white/10 rounded-r-xl cursor-pointer" aria-label="Later quarter"><ChevronRight className="w-4 h-4" /></button>
          </div>
          <div className="inline-flex p-0.5 rounded-xl border border-surface-200 dark:border-white/10 bg-white/70 dark:bg-white/5 text-xs font-bold">{MODES.map(([k, l]) => <button key={k} onClick={() => setParam('mode', k === 'yoy' ? '' : k)} className={`px-2.5 py-1.5 rounded-lg cursor-pointer ${mode === k ? 'bg-brand-600 text-white shadow' : 'text-surface-600 dark:text-surface-300'}`}>{l}</button>)}</div>
          <div className="w-40"><AppSelect value={measure} onChange={(e) => setParam('measure', e.target.value === 'rate' ? '' : e.target.value)} size="sm">{MEASURES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</AppSelect></div>
          <div className="w-40"><AppSelect value={dept} onChange={(e) => setParam('dept', e.target.value)} size="sm"><option value="">All departments</option>{depts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</AppSelect></div>
          <div className="ml-auto flex gap-2">
            <button onClick={resetAll} disabled={!hasChanges} className="btn-secondary !py-1.5 !px-3 text-xs flex items-center gap-1.5 disabled:opacity-40" title="Back to the default view"><RotateCcw className="w-3.5 h-3.5" /> Reset</button>
            <button onClick={printPack} className="btn-secondary !py-1.5 !px-3 text-xs flex items-center gap-1.5"><Printer className="w-3.5 h-3.5" /> Board pack (PDF)</button>
            <button onClick={() => setShowSettings(true)} className="btn-secondary !py-1.5 !px-2.5 text-xs" aria-label="Review settings" title="Review settings"><Settings2 className="w-4 h-4" /></button>
          </div>
        </div>
      </div>

      {printing && <div className="hidden print:block"><h1 className="text-2xl font-black">Quarter Review · {m.focus.label}</h1><p className="text-xs text-surface-500">Prepared {m.today} · {m.measureLabel}{dept ? ' · one department' : ' · all departments'}</p></div>}

      {/* Trust: data quality */}
      {data.quality.level === 'warn' || data.quality.level === 'note' ? (
        <div className={`flex items-start gap-2.5 rounded-xl px-3.5 py-2.5 text-xs border ${data.quality.level === 'warn' ? 'bg-amber-50 dark:bg-amber-500/10 border-amber-300/60 dark:border-amber-500/30 text-amber-900 dark:text-amber-200' : 'bg-surface-50 dark:bg-white/5 border-surface-200 dark:border-white/10 text-surface-600 dark:text-surface-300'}`}>
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" /><p><b>{data.quality.level === 'warn' ? 'Some numbers may be off.' : 'Minor data gaps.'}</b> {data.quality.checks.map((c) => `${c.count} ${c.label}`).join(' · ')}.</p>
        </div>
      ) : data.quality.level === 'nodata' || !m.hasHistory ? (
        <div className="flex items-start gap-2.5 rounded-xl px-3.5 py-2.5 text-xs border bg-surface-50 dark:bg-white/5 border-surface-200 dark:border-white/10 text-surface-600 dark:text-surface-300"><Info className="w-4 h-4 mt-0.5 shrink-0" /><p>There is not enough history yet to compare quarters. Figures appear as renewals are recorded.</p></div>
      ) : null}

      {/* Headline tiles */}
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">{data.tiles.map((t) => <Tile key={t.key} t={t} onOpen={openDrill} />)}</div>

      {/* Comparison chart */}
      <div className={`${card} p-4`}>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2"><h2 className="text-sm font-black text-surface-950 dark:text-white">{chart.title}</h2>{chart.note && <span className="text-[10px] text-surface-400">{chart.note}</span>}</div>
        <div className="h-64 sm:h-72"><ResponsiveContainer width="100%" height="100%">
          <BarChart data={chartData} margin={{ top: 16, right: 8, left: -8, bottom: 0 }} barGap={4}>
            <CartesianGrid stroke={grid} vertical={false} />
            <XAxis dataKey="name" tick={{ fill: axis, fontSize: 11 }} axisLine={false} tickLine={false} interval={0} />
            <YAxis tick={{ fill: axis, fontSize: 11 }} axisLine={false} tickLine={false} tickFormatter={tickFmt} width={unit === '₹' ? 62 : 40} domain={unit === '%' ? [0, 100] : undefined} />
            <Tooltip formatter={(v) => (v == null ? 'in progress' : fmtMeasure(v, unit))} {...tipProps(isDarkMode)} />
            {chart.mode === 'qoq' ? (
              <Bar dataKey="value" name={m.measureLabel} radius={[6, 6, 0, 0]} cursor="pointer" onClick={(d) => openDrill({ metric: 'due', from: d.from, to: d.to }, `${d.name} · contracts due`)}>
                {chartData.map((d, i) => <Cell key={i} fill={d.state === 'closed' ? '#c026d3' : '#f59e0b'} fillOpacity={d.state === 'closed' ? 1 : 0.55} />)}<LabelList dataKey="value" position="top" formatter={(v) => (v == null ? '' : fmtMeasure(v, unit))} style={{ fill: axis, fontSize: 10 }} />
              </Bar>
            ) : (<>
              <Legend wrapperStyle={{ fontSize: 12, color: axis }} formatter={(v) => <span style={{ color: isDarkMode ? '#e4e4e7' : '#374151' }}>{v}</span>} />
              <Bar dataKey="last" name={chart.lastName} fill={isDarkMode ? '#8b8b94' : '#94a3b8'} radius={[6, 6, 0, 0]} />
              <Bar dataKey="this" name={chart.thisName} fill="#c026d3" radius={[6, 6, 0, 0]} cursor="pointer" onClick={(d) => openDrill({ metric: 'due', from: d.from, to: d.to }, `${d.name} · contracts due`)}><LabelList dataKey="this" position="top" formatter={(v) => (v == null ? '' : fmtMeasure(v, unit))} style={{ fill: axis, fontSize: 10 }} /></Bar>
            </>)}
          </BarChart></ResponsiveContainer></div>
        <p className="text-[10px] text-surface-400 mt-1">Quarters still running show as “in progress” and carry no rate. Click a bar to see its contracts.</p>
      </div>

      {/* Five indicators */}
      <div className={`${card} p-3.5`}>
        <div className="flex items-center justify-between mb-2"><h2 className="text-xs font-black uppercase tracking-wider text-surface-500">Health at a glance</h2><button onClick={() => setShowSettings(true)} className="text-[11px] font-bold text-brand-600 dark:text-brand-400 cursor-pointer no-print">Edit thresholds</button></div>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">{data.health.map((h) => {
          const hb = h.higherBetter; const g = h.threshold.good; const w = h.threshold.watch; const v = h.value == null ? null : Math.max(0, Math.min(100, h.value));
          const lo = Math.min(g, w); const hi = Math.max(g, w);
          const zones = hb ? [['bg-rose-400/70', lo], ['bg-amber-400/70', hi - lo], ['bg-emerald-400/70', 100 - hi]] : [['bg-emerald-400/70', lo], ['bg-amber-400/70', hi - lo], ['bg-rose-400/70', 100 - hi]];
          return (
          <div key={h.key} className="rounded-xl border border-surface-200/70 dark:border-white/10 p-2.5">
            <div className="flex items-center gap-1.5"><span className={`w-2.5 h-2.5 rounded-full ${DOT[h.status]}`} /><span className="text-[11px] font-bold text-surface-600 dark:text-surface-300">{h.label}</span></div>
            <p className="text-xl font-black tabular-nums text-surface-950 dark:text-white mt-0.5"><RollingNumber value={h.display} /></p>
            <div className="relative h-2 rounded-full overflow-hidden flex mt-1.5" title={`Green ${hb ? 'from' : 'up to'} ${g}%, amber ${hb ? 'from' : 'up to'} ${w}%`}>{zones.map(([c, wd], i) => <span key={i} className={c} style={{ width: `${wd}%` }} />)}</div>
            <div className="relative h-2">{v != null && <span className="absolute -top-1.5 w-0.5 h-3 bg-surface-900 dark:bg-white rounded" style={{ left: `calc(${v}% - 1px)` }} />}</div>
            <p className="text-[10px] text-surface-400 truncate" title={h.hint}>{h.value == null ? 'no data yet' : h.status === 'good' ? 'on track' : h.status === 'watch' ? 'keep an eye' : 'needs attention'}</p>
          </div>);
        })}</div>
      </div>

      {/* What changed */}
      <div className={`${card} p-4`}>
        <h2 className="text-sm font-black text-surface-950 dark:text-white mb-2">What changed</h2>
        <ul className="space-y-2">{data.changed.map((c, i) => (
          <li key={i}><button onClick={() => { const map = { rate: { metric: 'due', from: m.focus.from, to: m.focus.to }, renewed_value: { metric: 'renewed', from: m.focus.from, to: m.focus.to }, lost_value: { metric: 'lost', from: m.focus.from, to: m.focus.to }, overdue_no_answer: { metric: 'overdue_no_answer' }, pipeline: { metric: 'pipeline' }, vendor: { metric: 'vendor', slice: 'vendor', sliceValue: data.risk.vendorConcentration.list[0]?.name } }; openDrill(map[c.metric], c.text); }} className={`text-left text-sm leading-relaxed cursor-pointer hover:underline decoration-dotted ${TONE[c.tone]}`}><span className="mr-1.5">●</span><span className="text-surface-800 dark:text-surface-100">{c.text}</span></button></li>))}</ul>
      </div>

      {/* Details, one at a time */}
      <div className="no-print flex gap-1.5 overflow-x-auto">{tabs.map(([k, l]) => <button key={k} onClick={() => setTab(k)} className={`px-3.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer ${tab === k ? 'bg-brand-600 text-white shadow' : 'border border-surface-200 dark:border-white/10 text-surface-600 dark:text-surface-300 hover:bg-brand-500/5'}`}>{l}</button>)}</div>

      {showTab('outcomes') && (
        <div className={`${card} p-4`}>
          <h2 className="text-sm font-black text-surface-950 dark:text-white mb-3">What happened to the {data.outcomes.due} contracts due in {data.outcomes.label}</h2>
          {data.outcomes.due === 0 ? <p className="text-sm text-surface-500">Nothing was due in this quarter.</p> : (<>
            <div className="flex h-5 rounded-full overflow-hidden bg-surface-200/70 dark:bg-white/10">{[['renewed', 'bg-emerald-500'], ['lost', 'bg-rose-500'], ['overdue', 'bg-amber-500'], ['open', 'bg-sky-400']].map(([k, c]) => data.outcomes[k] > 0 && <span key={k} className={c} style={{ width: `${(data.outcomes[k] / data.outcomes.due) * 100}%` }} title={`${k}: ${data.outcomes[k]}`} />)}</div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mt-3">{[['renewed', 'Renewed', 'text-emerald-600'], ['lost', 'Lost', 'text-rose-600'], ['overdue', 'Overdue', 'text-amber-600'], ['open', 'Still open', 'text-sky-600']].map(([k, l, c]) => (
              <button key={k} onClick={() => openDrill({ metric: k, from: data.outcomes.from, to: data.outcomes.to }, `${l} · ${data.outcomes.label}`)} className="text-left rounded-xl border border-surface-200/70 dark:border-white/10 p-3 hover:border-brand-400/60 cursor-pointer"><p className={`text-[11px] font-black uppercase ${c}`}>{l}</p><p className="text-xl font-black text-surface-950 dark:text-white"><RollingNumber value={data.outcomes[k]} /></p><p className="text-[11px] text-surface-500">{inr(data.outcomes.values[k])}</p></button>))}</div>
            <h3 className="text-xs font-black uppercase tracking-wider text-surface-500 mt-4 mb-1.5">Why contracts were lost</h3>
            {data.outcomes.reasons.length === 0 ? <p className="text-sm text-surface-500">No contract was lost in this quarter.</p> : <div className="space-y-1.5">{data.outcomes.reasons.map((r) => (<div key={r.reason} className="flex items-center gap-3 text-xs"><span className="w-44 shrink-0 font-semibold text-surface-800 dark:text-surface-100 truncate" title={r.reason}>{r.reason}</span><div className="flex-1 h-2.5 rounded-full bg-surface-200/70 dark:bg-white/10 overflow-hidden"><div className="h-full bg-rose-500" style={{ width: `${(r.value / data.outcomes.reasons[0].value) * 100}%` }} /></div><span className="w-28 text-right tabular-nums text-surface-600 dark:text-surface-300">{r.count} · {inr(r.value)}</span></div>))}</div>}
          </>)}
        </div>
      )}

      {showTab('breakdown') && (
        <div className={`${card} p-4`}>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3"><h2 className="text-sm font-black text-surface-950 dark:text-white">{m.measureLabel} by {SLICES.find(([k]) => k === slice)?.[1].toLowerCase()} · {m.focus.label}</h2>
            <div className="w-40 no-print"><AppSelect value={slice} onChange={(e) => setParam('slice', e.target.value === 'department' ? '' : e.target.value)} size="sm">{SLICES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</AppSelect></div></div>
          {data.breakdown.length === 0 ? <p className="text-sm text-surface-500">Nothing to rank in this quarter.</p> : (
            <div className="overflow-x-auto"><table className="w-full text-xs"><thead className="text-surface-500 text-left"><tr>{['#', m.slice[0].toUpperCase() + m.slice.slice(1), m.measureLabel, 'Last year', 'Change', 'Due'].map((h) => <th key={h} className="px-2 py-2 font-bold">{h}</th>)}</tr></thead>
              <tbody className="divide-y divide-surface-100 dark:divide-white/5">{data.breakdown.map((b) => (
                <tr key={b.name} onClick={() => openDrill({ metric: 'due', from: m.focus.from, to: m.focus.to, slice, sliceValue: b.name }, `${b.name} · ${m.focus.label}`)} className="hover:bg-surface-50 dark:hover:bg-white/5 cursor-pointer"><td className="px-2 py-2 font-black text-brand-600 dark:text-brand-400">{b.rank ?? '–'}</td><td className="px-2 py-2 font-semibold text-surface-900 dark:text-white max-w-[200px] truncate" title={b.name}>{b.name}</td><td className="px-2 py-2 tabular-nums font-bold">{fmtMeasure(b.value, m.measureUnit)}</td><td className="px-2 py-2 tabular-nums text-surface-500">{fmtMeasure(b.prev, m.measureUnit)}</td>
                  <td className="px-2 py-2">{b.change == null ? <span className="text-surface-400">–</span> : <span className={`font-bold ${(m.measure === 'lost_value' ? b.change < 0 : b.change > 0) ? TONE.good : b.change === 0 ? 'text-surface-500' : TONE.bad}`}>{b.change > 0 ? '+' : ''}{b.change}{b.changeUnit === 'pts' ? ' pts' : '%'}</span>}</td><td className="px-2 py-2 tabular-nums">{b.due}</td></tr>))}</tbody></table></div>)}
          <p className="text-[10px] text-surface-400 mt-2">Rates are shown only for groups with at least 3 contracts due in a closed quarter.</p>
        </div>
      )}

      {showTab('risk') && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {[['Vendor concentration', data.risk.vendorConcentration, 'vendor'], ['Client concentration', data.risk.clientConcentration, null]].map(([title, c, vk]) => (
            <div key={title} className={`${card} p-4`}><h3 className="text-sm font-black text-surface-950 dark:text-white mb-2">{title}</h3>{c.list.length === 0 ? <p className="text-sm text-surface-500">No data.</p> : c.list.map((x) => (
              <div key={x.name} className="flex items-center gap-2 text-xs mb-1.5"><span className="w-32 truncate font-semibold text-surface-800 dark:text-surface-100" title={x.name}>{x.name}</span><div className="flex-1 h-2.5 rounded-full bg-surface-200/70 dark:bg-white/10 overflow-hidden"><div className="h-full bg-brand-500" style={{ width: `${x.share}%` }} /></div><span className="w-24 text-right tabular-nums">{x.share}% · {inr(x.value)}</span></div>))}</div>))}
          <div className={`${card} p-4`}><h3 className="text-sm font-black text-surface-950 dark:text-white mb-2">Overdue by owner</h3>{data.risk.overdueByOwner.length === 0 ? <p className="text-sm text-surface-500">Nothing is overdue.</p> : data.risk.overdueByOwner.map((o) => <div key={o.name} className="flex justify-between text-xs py-1 border-b border-surface-100 dark:border-white/5 last:border-0"><span className="font-semibold text-surface-800 dark:text-surface-100">{o.name}</span><span className="tabular-nums text-surface-600 dark:text-surface-300">{o.count} contracts · {inr(o.value)}</span></div>)}</div>
          <div className={`${card} p-4`}><h3 className="text-sm font-black text-surface-950 dark:text-white mb-2">Invoiced vs collected</h3><p className="text-[11px] text-surface-500 mb-2">{data.risk.invoicedVsCollected.period}</p>
            <div className="flex h-4 rounded-full overflow-hidden bg-surface-200/70 dark:bg-white/10"><div className="bg-emerald-500" style={{ width: `${Math.min(100, data.risk.invoicedVsCollected.share || 0)}%` }} /></div>
            <div className="flex justify-between text-xs mt-1.5"><span>Collected <b>{inr(data.risk.invoicedVsCollected.collected)}</b></span><span>Invoiced <b>{inr(data.risk.invoicedVsCollected.invoiced)}</b></span></div>
            <p className="text-xs mt-2 text-surface-600 dark:text-surface-300">{data.risk.daysToCollect == null ? 'Days to collect: not enough paid invoices yet.' : `Clients take about ${data.risk.daysToCollect} days to pay (${data.risk.daysToCollectSample} invoices).`}</p></div>
        </div>
      )}

      {showTab('forecast') && (
        <div className={`${card} p-4`}>
          <h2 className="text-sm font-black text-surface-950 dark:text-white mb-2">What to expect from the next 90 days</h2>
          {!data.forecast.available ? <p className="text-sm text-surface-600 dark:text-surface-300">Not enough data yet. {data.forecast.reason}</p> : (<>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={[{ name: 'Falls due', v: data.forecast.openValue, c: isDarkMode ? '#71717a' : '#cbd5e1' }, { name: 'Low', v: data.forecast.low, c: '#f59e0b' }, { name: 'Expected', v: data.forecast.expected, c: '#c026d3' }, { name: 'High', v: data.forecast.high, c: '#10b981' }]} margin={{ top: 22, right: 8, left: -8, bottom: 0 }}>
                  <CartesianGrid stroke={grid} vertical={false} />
                  <XAxis dataKey="name" tick={{ fill: axis, fontSize: 12 }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fill: axis, fontSize: 11 }} axisLine={false} tickLine={false} tickFormatter={inr} width={62} />
                  <Tooltip formatter={(v) => [inr(v), 'Amount']} {...tipProps(isDarkMode)} />
                  <Bar dataKey="v" radius={[8, 8, 0, 0]}>
                    {[0, 1, 2, 3].map((i) => <Cell key={i} fill={['#94a3b8', '#f59e0b', '#c026d3', '#10b981'][i]} fillOpacity={i === 0 ? 0.55 : 1} />)}
                    <LabelList dataKey="v" position="top" formatter={inr} style={{ fill: axis, fontSize: 11, fontWeight: 700 }} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
            <p className="text-[11px] text-surface-400 mt-1">Grey is the value falling due; the other bars are what you can expect to renew (worst, expected and best recent renewal rate).</p>
            <p className="text-xs text-surface-600 dark:text-surface-300 mt-3">{data.forecast.openCount} contracts worth {inr(data.forecast.openValue)} fall due. At a renewal rate of about {data.forecast.rate}%, you can expect to renew roughly {inr(data.forecast.expected)}. Confidence: <b className="capitalize">{data.forecast.confidence}</b>.</p>
            <p className="text-[11px] text-surface-400 mt-1">Based on: {data.forecast.quartersUsed.map((q) => `${q.label} (${q.rate}%)`).join(', ')}.</p></>)}
        </div>
      )}

      {/* Trust footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-surface-500">
        <span>Last updated {when(data.quality.lastUpdated)} · {m.totalContracts} contracts · fiscal year starts in {MONTHS[m.fiscalStartMonth - 1]}</span>
        <button onClick={() => setShowHow((v) => !v)} className="inline-flex items-center gap-1 font-bold text-brand-600 dark:text-brand-400 cursor-pointer no-print"><Info className="w-3.5 h-3.5" /> How is this calculated?</button>
      </div>
      {(showHow || printing) && <ul className={`${card} p-4 text-xs text-surface-700 dark:text-surface-200 space-y-1.5 list-disc list-inside`}>{data.definitions.map((d) => <li key={d}>{d}</li>)}</ul>}
      {loading && <div className="fixed bottom-4 right-4 px-3 py-1.5 rounded-full bg-white dark:bg-surface-800 shadow border text-xs flex items-center gap-2 no-print"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Updating…</div>}

      {drill && <ContractsDrawer spec={drill} token={token} onClose={() => setDrill(null)} />}
      {showSettings && <SettingsDrawer data={data} token={token} onClose={() => setShowSettings(false)} onSaved={load} />}
    </div>
  );
}
