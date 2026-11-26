import React, { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Check, ChevronRight, ArrowLeft, Loader2, Sparkles, CheckCircle2, Circle, Upload } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useDomain } from '../context/DomainContext';
import PageHeader from '../components/common/PageHeader';
import AppSelect from '../components/AppSelect';

const inputCls = 'text-xs rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-brand-400';
const GROUPS = [['customer', 'Client & account details', 'Names, emails, phones, addresses'], ['contract', 'Contract details', 'Renewal dates, values, products, quantities'], ['commercial', 'Quotes & costs', 'Quotation numbers, purchase and sales costs'], ['finance', 'Invoices & payments', 'Invoice numbers, amounts, payment status'], ['workflow', 'Renewal workflow & follow-ups', 'Stages, follow-up history']];
const OWNERS = [['rmt', 'RMT'], ['erp', 'Our ERP'], ['crm', 'Our CRM'], ['finance', 'Finance / accounting tool'], ['contract', 'Contract repository']];

export default function Onboarding() {
  const { authFetch } = useAuth();
  const { refresh } = useDomain();
  const nav = useNavigate();
  const [st, setSt] = useState(null);
  const [d, setD] = useState(null);
  const [view, setView] = useState(1);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [attempt, setAttempt] = useState(0);

  const api = useCallback(async (path, method = 'GET', body, signal) => {
    const r = await authFetch(`/api/onboarding${path}`, { method, signal, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => null);
    if (!r.ok || j === null) throw new Error(j?.error || 'Could not load your setup.');
    return j;
  }, [authFetch]);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setLoadError('');
    (async () => {
      try {
        const current = await api('/current', 'GET', undefined, signal);
        signal.throwIfAborted();
        const session = ['active', 'completed'].includes(current.session?.status)
          ? current.session
          : await api('/start', 'POST', undefined, signal);
        if (signal.aborted) return;
        if (!session?.data) throw new Error('Could not load your setup.');
        setSt(session);
        setD(session.data);
        setView(session.status === 'completed' ? 7 : session.step);
      } catch (error) {
        if (!signal.aborted) setLoadError(error.message);
      }
    })();
    return () => controller.abort();
  }, [api, attempt]);

  const save = async (step, extra = {}) => {
    setBusy(true);
    try { const s = await api(`/${st.id}/step`, 'PUT', { step, data: { ...d, ...extra } }); setSt(s); setD(s.data); setView(Math.min(6, step + 1)); }
    catch (e) { toast.error(e.message); } finally { setBusy(false); }
  };
  const activate = async () => {
    setBusy(true);
    try { const s = await api(`/${st.id}/complete`, 'POST', { confirmed: true }); setSt(s); setView(7); await refresh(); toast.success('Your setup is active.'); }
    catch (e) { toast.error(e.message); } finally { setBusy(false); }
  };

  if (loadError) return (
    <div className="card p-6 space-y-3" role="alert">
      <p className="text-sm text-rose-600">{loadError}</p>
      <button type="button" className="btn-secondary" onClick={() => setAttempt(x => x + 1)}>Retry</button>
    </div>
  );
  if (!st || !d) return <div className="p-8 text-sm text-slate-500 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Loading your setup…</div>;
  const tpl = st.templates[d.industry];
  const set = (patch) => setD(x => ({ ...x, ...patch }));
  const own = (g) => d.ownership?.[g] || { owner: 'rmt', twoWay: false };
  const reached = st.step;

  return (
    <div className="space-y-5 w-full">
      <PageHeader title="Setup guide" subtitle="About 15 minutes. Your answers are saved — you can leave and come back." />
      {view <= 6 && (
        <ol className="flex flex-wrap gap-1.5">
          {st.steps.map(s => (
            <li key={s.n}><button disabled={s.n > reached} onClick={() => setView(s.n)} className={`px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 border ${view === s.n ? 'bg-brand-500 text-white border-brand-500' : s.n < reached ? 'border-emerald-300 text-emerald-700 dark:text-emerald-300' : 'border-slate-300 dark:border-white/15 text-slate-500'} disabled:opacity-50`}>{s.n < reached ? <Check className="w-3 h-3" /> : <span>{s.n}</span>}{s.title}</button></li>
          ))}
        </ol>
      )}

      {view === 1 && (
        <div className="space-y-3">
          <p className="text-xs text-slate-500">{st.steps[0].help}</p>
          <div className="grid sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4">{Object.entries(st.templates).map(([k, t]) => (
            <button key={k} onClick={() => set({ industry: k })} className={`card p-5 text-left space-y-1.5 ${d.industry === k ? 'ring-2 ring-brand-400' : ''}`}>
              <p className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">{t.label}{d.industry === k && <Check className="w-4 h-4 text-brand-500" />}</p>
              <p className="text-xs text-slate-500">{t.description}</p>
              <p className="text-[11px] text-slate-400">You'll see: {t.terminology.client} · {t.terminology.renewal} · {t.terminology.service}</p>
            </button>))}</div>
          <div className="card p-3 text-xs space-y-1.5"><p className="font-semibold text-slate-700 dark:text-slate-200">What happens to my current setup?</p>
            <label className="flex items-center gap-2"><input type="radio" checked={d.applyMode === 'merge'} onChange={() => set({ applyMode: 'merge' })} /> Keep what I have and add this template (recommended)</label>
            <label className="flex items-center gap-2"><input type="radio" checked={d.applyMode === 'replace'} onChange={() => set({ applyMode: 'replace' })} /> Start from this template (old attributes, types and stages are switched off)</label></div>
          <button disabled={busy} onClick={() => save(1, { industry: d.industry, applyMode: d.applyMode })} className="btn-primary text-xs py-2 px-5 flex items-center gap-1.5">{busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Continue <ChevronRight className="w-3.5 h-3.5" /></button>
        </div>
      )}

      {view === 2 && (
        <div className="space-y-4">
          <div className="card p-4 space-y-2"><p className="text-sm font-bold text-slate-800 dark:text-slate-100">Which details must always be filled in?</p>
            <div className="grid sm:grid-cols-2 gap-1.5 text-xs">{Object.entries(st.coreFields).map(([k, l]) => { const must = st.mustRequire.includes(k); const on = d.requiredFields?.includes(k) || must; return <label key={k} className="flex items-center gap-2"><input type="checkbox" disabled={must} checked={on} onChange={e => set({ requiredFields: e.target.checked ? [...(d.requiredFields || []), k] : (d.requiredFields || []).filter(x => x !== k) })} />{l}{must && <span className="text-slate-400">(always)</span>}</label>; })}</div></div>
          <div className="card p-4 space-y-2"><p className="text-sm font-bold text-slate-800 dark:text-slate-100">Extra details for {tpl.label.toLowerCase()}</p><p className="text-xs text-slate-500">Untick anything you do not track. You can add your own later in Business Setup.</p>
            <div className="grid sm:grid-cols-2 gap-1.5 text-xs">{tpl.fields.map(f => { const keep = d.keepFields ? d.keepFields.includes(f.key) : true; return <label key={f.key} className="flex items-center gap-2"><input type="checkbox" checked={keep} onChange={e => { const base = d.keepFields || tpl.fields.map(x => x.key); set({ keepFields: e.target.checked ? [...new Set([...base, f.key])] : base.filter(x => x !== f.key) }); }} />{f.label} <span className="text-slate-400">({f.type})</span></label>; })}</div></div>
          <div className="flex gap-2"><button onClick={() => setView(1)} className="btn-secondary text-xs py-2 px-4 flex items-center gap-1"><ArrowLeft className="w-3.5 h-3.5" />Back</button><button disabled={busy} onClick={() => save(2, { requiredFields: d.requiredFields, keepFields: d.keepFields || tpl.fields.map(f => f.key) })} className="btn-primary text-xs py-2 px-5">Continue</button></div>
        </div>
      )}

      {view === 3 && (
        <div className="space-y-3">
          <p className="text-xs text-slate-500">{st.steps[2].help} RMT will never overwrite data that another system owns, and will not let outside systems overwrite data that RMT owns.</p>
          <div className="card divide-y divide-slate-100 dark:divide-white/10">{GROUPS.map(([g, l, h]) => (
            <div key={g} className="p-3 flex flex-wrap items-center gap-3 text-xs"><div className="flex-1 min-w-[200px]"><p className="font-semibold text-slate-800 dark:text-slate-100">{l}</p><p className="text-slate-500">{h}</p></div>
              <AppSelect className={inputCls} value={own(g).owner} onChange={e => set({ ownership: { ...d.ownership, [g]: { owner: e.target.value, twoWay: false } } })}>{OWNERS.map(([k, n]) => <option key={k} value={k}>{n} is the source of truth</option>)}</AppSelect>
              {own(g).owner !== 'rmt' && <label className="flex items-center gap-1.5"><input type="checkbox" checked={!!own(g).twoWay} onChange={e => set({ ownership: { ...d.ownership, [g]: { ...own(g), twoWay: e.target.checked } } })} /> RMT may also update it</label>}</div>))}</div>
          <div className="flex gap-2"><button onClick={() => setView(2)} className="btn-secondary text-xs py-2 px-4 flex items-center gap-1"><ArrowLeft className="w-3.5 h-3.5" />Back</button><button disabled={busy} onClick={() => save(3, { ownership: Object.fromEntries(GROUPS.map(([g]) => [g, own(g)])) })} className="btn-primary text-xs py-2 px-5">Continue</button></div>
        </div>
      )}

      {view === 4 && (
        <div className="space-y-3">
          <p className="text-xs text-slate-500">{st.steps[3].help} Nothing is connected yet — this just records what you plan to use and shows you what to set up next.</p>
          <div className="card p-4 grid sm:grid-cols-3 gap-3 text-xs">
            <label><span className="block font-semibold mb-1">Finance / accounting</span><AppSelect className={`${inputCls} w-full`} value={d.integrations.finance} onChange={e => set({ integrations: { ...d.integrations, finance: e.target.value } })}>{[['none', 'None'], ['zoho_books', 'Zoho Books'], ['quickbooks', 'QuickBooks'], ['xero', 'Xero'], ['erpnext', 'ERPNext'], ['custom_rest', 'Other (REST API)']].map(([k, l]) => <option key={k} value={k}>{l}</option>)}</AppSelect></label>
            <label><span className="block font-semibold mb-1">ERP</span><AppSelect className={`${inputCls} w-full`} value={d.integrations.erp} onChange={e => set({ integrations: { ...d.integrations, erp: e.target.value } })}>{[['none', 'None'], ['sap', 'SAP'], ['oracle', 'Oracle'], ['netsuite', 'NetSuite'], ['dynamics', 'Microsoft Dynamics'], ['other', 'Other']].map(([k, l]) => <option key={k} value={k}>{l}</option>)}</AppSelect></label>
            <label><span className="block font-semibold mb-1">CRM</span><AppSelect className={`${inputCls} w-full`} value={d.integrations.crm} onChange={e => set({ integrations: { ...d.integrations, crm: e.target.value } })}>{[['none', 'None'], ['salesforce', 'Salesforce'], ['hubspot', 'HubSpot'], ['zoho_crm', 'Zoho CRM'], ['dynamics', 'Microsoft Dynamics'], ['other', 'Other']].map(([k, l]) => <option key={k} value={k}>{l}</option>)}</AppSelect></label>
          </div>
          <div className="card p-4 text-xs space-y-1.5"><p className="font-semibold text-slate-700 dark:text-slate-200">Where should your team get reminders and alerts?</p><div className="flex flex-wrap gap-4">{[['email', 'Email'], ['teams', 'Microsoft Teams'], ['slack', 'Slack'], ['whatsapp', 'WhatsApp'], ['cliq', 'Zoho Cliq']].map(([k, l]) => <label key={k} className="flex items-center gap-1.5"><input type="checkbox" checked={d.integrations.channels.includes(k)} onChange={e => set({ integrations: { ...d.integrations, channels: e.target.checked ? [...d.integrations.channels, k] : d.integrations.channels.filter(x => x !== k) } })} />{l}</label>)}</div></div>
          <div className="flex gap-2"><button onClick={() => setView(3)} className="btn-secondary text-xs py-2 px-4 flex items-center gap-1"><ArrowLeft className="w-3.5 h-3.5" />Back</button><button disabled={busy} onClick={() => save(4, { integrations: d.integrations })} className="btn-primary text-xs py-2 px-5">Continue</button></div>
        </div>
      )}

      {view === 5 && (
        <div className="space-y-3">
          <p className="text-xs text-slate-500">{st.steps[4].help}</p>
          <div className="grid md:grid-cols-3 gap-3">{[['import_file', 'Upload a file', 'Excel, CSV, Word or PDF. RMT works out the columns and flags duplicates.'], ['api_later', 'Pull from my ERP / CRM', 'Connect through the Integration Hub after setup.'], ['fresh', 'Start fresh', 'Add renewals as they come.']].map(([k, t, h]) => <button key={k} onClick={() => set({ migration: { ...(d.migration || {}), method: k } })} className={`card p-4 text-left ${d.migration?.method === k ? 'ring-2 ring-brand-400' : ''}`}><p className="text-sm font-bold text-slate-900 dark:text-white">{t}</p><p className="text-xs text-slate-500 mt-1">{h}</p></button>)}</div>
          <div className="flex gap-2"><button onClick={() => setView(4)} className="btn-secondary text-xs py-2 px-4 flex items-center gap-1"><ArrowLeft className="w-3.5 h-3.5" />Back</button><button disabled={busy} onClick={() => save(5, { migration: d.migration })} className="btn-primary text-xs py-2 px-5">Continue</button></div>
        </div>
      )}

      {view === 6 && (
        <div className="space-y-3">
          <div className="card p-4 text-xs space-y-2">
            <p className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5"><Sparkles className="w-4 h-4 text-brand-500" /> Ready to activate</p>
            <p><b>Business:</b> {tpl.label} ({d.applyMode === 'replace' ? 'replacing' : 'adding to'} your setup)</p>
            <p><b>You will see:</b> {tpl.terminology.client} · {tpl.terminology.renewal} · {tpl.terminology.service}</p>
            <p><b>Workflow:</b> {tpl.stages.join(' → ')}</p>
            <p><b>Mandatory details:</b> {(d.requiredFields || []).map(f => st.coreFields[f]).join(', ')}</p>
            <p><b>Extra attributes:</b> {(d.keepFields ?? tpl.fields.map(f => f.key)).length} of {tpl.fields.length}</p>
            <p><b>Data owners:</b> {GROUPS.map(([g, l]) => `${l.split(' ')[0]}: ${OWNERS.find(o => o[0] === own(g).owner)?.[1]}`).join(' · ')}</p>
            <p><b>Connections:</b> finance {d.integrations.finance}, ERP {d.integrations.erp}, CRM {d.integrations.crm}; alerts via {d.integrations.channels.join(', ') || 'nothing yet'}</p>
            <p><b>Existing records:</b> unchanged.</p></div>
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={!!d.confirmed} onChange={e => set({ confirmed: e.target.checked })} /> I have checked this and want to activate it.</label>
          <div className="flex gap-2"><button onClick={() => setView(5)} className="btn-secondary text-xs py-2 px-4 flex items-center gap-1"><ArrowLeft className="w-3.5 h-3.5" />Back</button><button disabled={busy || !d.confirmed} onClick={activate} className="btn-primary text-xs py-2 px-5 disabled:opacity-50 flex items-center gap-1.5">{busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Activate my setup</button></div>
        </div>
      )}

      {view === 7 && (
        <div className="space-y-4">
          <div className="card p-5 text-center space-y-1"><CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" /><p className="text-lg font-extrabold text-slate-900 dark:text-white">Your setup is active</p><p className="text-xs text-slate-500">Completed in {st.minutesTaken} minute{st.minutesTaken === 1 ? '' : 's'}.</p></div>
          <div className="card p-4 space-y-2"><p className="text-sm font-bold text-slate-800 dark:text-slate-100">Next steps</p>
            {st.checklist.map(c => <button key={c.key} onClick={() => nav(c.link)} className="w-full flex items-center gap-2 text-xs text-left hover:bg-slate-50 dark:hover:bg-white/5 rounded-lg px-2 py-1.5">{c.done ? <CheckCircle2 className="w-4 h-4 text-emerald-500" /> : <Circle className="w-4 h-4 text-slate-300" />}<span className={c.done ? 'text-slate-400 line-through' : 'text-slate-700 dark:text-slate-200'}>{c.label}</span>{c.optional && <span className="text-[10px] text-slate-400">optional</span>}<ChevronRight className="w-3.5 h-3.5 ml-auto text-slate-300" /></button>)}
            {d.migration?.method === 'import_file' && <button onClick={() => nav('/renewals?import=1')} className="btn-primary text-xs py-2 px-4 flex items-center gap-1.5 mt-2"><Upload className="w-3.5 h-3.5" /> Import my renewals now</button>}</div>
        </div>
      )}
    </div>
  );
}
