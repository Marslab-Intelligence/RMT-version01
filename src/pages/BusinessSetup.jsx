import useResource from '../lib/useResource';
import ResourceError from '../components/common/ResourceError';
import React, { useState, useCallback } from 'react';
import toast from 'react-hot-toast';
import { Building2, Type, ListPlus, Layers, Workflow, ShieldCheck, Trash2, Plus, ArrowUp, ArrowDown, Check, Database, RefreshCw, Download, Upload } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useDomain } from '../context/DomainContext';
import PageHeader from '../components/common/PageHeader';
import AppSelect from '../components/AppSelect';

const inputCls = 'text-xs rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-brand-400';
const TABS = [['industry', 'Industry', Building2], ['ownership', 'Data ownership', Database], ['sync', 'Sync health', RefreshCw], ['terms', 'Terminology', Type], ['fields', 'Attributes', ListPlus], ['types', 'Types & pricing', Layers], ['workflow', 'Workflow', Workflow], ['rules', 'Approvals & escalation', ShieldCheck]];

export function useDomainApi() {
  const { authFetch } = useAuth();
  return useCallback(async (path, method = 'GET', body, signal) => {
    const r = await authFetch(`/api/domain${path}`, { method, signal, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const d = await r.json().catch(() => null);
    if (!r.ok) throw new Error(d?.error || `Request failed (${r.status})`);
    return d;
  }, [authFetch]);
}

const Row = ({ children, onDelete, dim }) => <li className={`flex flex-wrap items-center gap-2 text-xs rounded-lg border border-slate-200 dark:border-white/10 px-3 py-2 ${dim ? 'opacity-50' : ''}`}>{children}{onDelete && <button onClick={onDelete} className="ml-auto text-slate-400 hover:text-rose-500"><Trash2 className="w-3.5 h-3.5" /></button>}</li>;
const Chip = ({ children }) => <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-white/10 text-[10px] text-slate-600 dark:text-slate-300">{children}</span>;

export default function BusinessSetup() {
  const api = useDomainApi();
  const { config, error, refresh } = useDomain();
  const [tab, setTab] = useState(() => new URLSearchParams(window.location.search).get('tab') || 'industry');
  const getTemplates = useCallback((signal) => api('/templates', 'GET', undefined, signal), [api]);
  const { data: templates, error: templatesError, reload: retryTemplates } = useResource(getTemplates, 0, tab === 'industry');
  if (error) return <ResourceError error={error} onRetry={refresh} />;
  if (!config) return <p className="text-sm text-slate-500 p-6">Loading…</p>;
  const run = async (fn, ok) => { try { await fn(); if (ok) toast.success(ok); await refresh(); } catch (e) { toast.error(e.message); } };
  return (
    <div className="space-y-5">
      <PageHeader title="Business Setup" subtitle="Make RMT speak your industry: terminology, attributes, workflow, approvals and templates" />
      <div className="flex flex-wrap gap-1 border-b border-slate-200 dark:border-white/10">
        {TABS.map(([k, l, Icon]) => <button key={k} onClick={() => setTab(k)} className={`px-3 py-2 text-sm font-semibold flex items-center gap-1.5 border-b-2 -mb-px ${tab === k ? 'border-brand-500 text-brand-600 dark:text-brand-300' : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'}`}><Icon className="w-4 h-4" />{l}</button>)}
      </div>
      {tab === 'industry' && (templatesError ? <ResourceError error={templatesError} onRetry={retryTemplates} /> : <IndustryTab api={api} config={config} templates={templates} run={run} />)}
      {tab === 'ownership' && <OwnershipTab />}
      {tab === 'sync' && <SyncTab />}
      {tab === 'terms' && <TermsTab api={api} config={config} run={run} />}
      {tab === 'fields' && <FieldsTab api={api} config={config} run={run} />}
      {tab === 'types' && <TypesTab api={api} config={config} run={run} />}
      {tab === 'workflow' && <WorkflowTab api={api} config={config} run={run} />}
      {tab === 'rules' && <RulesTab api={api} config={config} run={run} />}
    </div>
  );
}

function IndustryTab({ api, config, templates, run }) {
  const [busy, setBusy] = useState(null);
  if (!templates) return <p className="text-xs text-slate-500">Loading templates…</p>;
  const apply = (key, replace) => { if (replace && !window.confirm('Replace your current attributes, types, stages and rules with this template? Existing records are not changed.')) return; setBusy(key + replace); run(() => api('/apply-template', 'POST', { key, replace }), 'Template applied.').finally(() => setBusy(null)); };
  return (
    <div className="space-y-3">
      <p className="text-xs text-slate-500">Current industry: <b className="text-slate-800 dark:text-slate-100">{templates[config.industry]?.label || config.industry}</b>. A template sets terminology, extra attributes, renewal types, workflow stages, closure reasons, approval and escalation rules and the risk/margin preset in one go. Your existing renewals are never changed.</p>
      <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-3">
        {Object.entries(templates).map(([k, t]) => (
          <div key={k} className={`card p-4 space-y-2 ${config.industry === k ? 'ring-2 ring-brand-400' : ''}`}>
            <div className="flex items-start gap-2"><div className="flex-1"><p className="text-sm font-bold text-slate-900 dark:text-white">{t.label}</p><p className="text-xs text-slate-500">{t.description}</p></div>{config.industry === k && <span className="text-[10px] font-bold text-brand-600 flex items-center gap-0.5"><Check className="w-3 h-3" />Active</span>}</div>
            <p className="text-[11px] text-slate-500"><b>Calls things:</b> {t.terminology.client} · {t.terminology.renewal} · {t.terminology.service}</p>
            <p className="text-[11px] text-slate-500"><b>Extra attributes:</b> {t.fields.map(f => f.label).join(', ')}</p>
            <p className="text-[11px] text-slate-500"><b>Workflow:</b> {t.stages.join(' → ')}</p>
            <div className="flex gap-2 pt-1"><button disabled={!!busy} onClick={() => apply(k, false)} className="btn-primary text-xs py-1.5 px-3">{busy === k + false ? 'Applying…' : 'Add to my setup'}</button><button disabled={!!busy} onClick={() => apply(k, true)} className="btn-secondary text-xs py-1.5 px-3">Replace my setup</button></div>
          </div>
        ))}
      </div>
    </div>
  );
}

function TermsTab({ api, config, run }) {
  const [t, setT] = useState(config.terminology);
  const keys = [['client', 'A client is called'], ['clients', '…plural'], ['renewal', 'A renewal is called'], ['renewals', '…plural'], ['service', 'A service is called'], ['services', '…plural'], ['owner', 'The responsible person is'], ['value', 'The value is'], ['vendor', 'The supplier is']];
  return (
    <div className="card p-6 space-y-4">
      <p className="text-xs text-slate-500">Change the words RMT uses in menus, headings and forms.</p>
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">{keys.map(([k, l]) => <label key={k} className="text-xs"><span className="block mb-1 font-semibold text-slate-600 dark:text-slate-300">{l}</span><input className={`${inputCls} w-full`} value={t[k] || ''} maxLength={40} onChange={e => setT({ ...t, [k]: e.target.value })} /></label>)}</div>
      <button onClick={() => run(() => api('/terminology', 'PUT', t), 'Terminology saved.')} className="btn-primary text-xs py-1.5 px-4">Save</button>
    </div>
  );
}

function FieldsTab({ api, config, run }) {
  const [f, setF] = useState({ label: '', type: 'text', options: '', required: false, show_in_list: false });
  const add = () => run(async () => { await api('/fields', 'POST', { ...f, options: f.options.split(',').map(x => x.trim()).filter(Boolean) }); setF({ label: '', type: 'text', options: '', required: false, show_in_list: false }); }, 'Attribute added.');
  return (
    <div className="grid lg:grid-cols-[1fr_360px] gap-5">
      <ul className="space-y-2">{config.fields.length === 0 && <p className="text-xs text-slate-500">No extra attributes yet.</p>}
        {config.fields.map(d => <Row key={d.id} dim={!d.active} onDelete={() => run(() => api(`/fields/${d.id}`, 'DELETE'), 'Attribute switched off.')}><b className="text-slate-800 dark:text-slate-100">{d.label}</b><Chip>{d.type}</Chip>{d.required && <Chip>required</Chip>}{d.show_in_list && <Chip>in list</Chip>}{d.type === 'select' && <span className="text-slate-400">{(d.options || []).join(' · ')}</span>}{!d.active && <Chip>off</Chip>}</Row>)}</ul>
      <div className="card p-4 space-y-2 self-start"><p className="text-sm font-bold text-slate-800 dark:text-slate-100">Add an attribute</p>
        <input className={`${inputCls} w-full`} placeholder="Name, e.g. Serial number" value={f.label} onChange={e => setF({ ...f, label: e.target.value })} />
        <AppSelect className={`${inputCls} w-full`} value={f.type} onChange={e => setF({ ...f, type: e.target.value })}>{['text', 'textarea', 'number', 'date', 'select', 'boolean', 'email', 'url'].map(x => <option key={x} value={x}>{x}</option>)}</AppSelect>
        {f.type === 'select' && <input className={`${inputCls} w-full`} placeholder="Options, comma separated" value={f.options} onChange={e => setF({ ...f, options: e.target.value })} />}
        <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={f.required} onChange={e => setF({ ...f, required: e.target.checked })} /> Required</label>
        <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={f.show_in_list} onChange={e => setF({ ...f, show_in_list: e.target.checked })} /> Show in lists</label>
        <button disabled={!f.label.trim()} onClick={add} className="btn-primary text-xs py-1.5 px-4 flex items-center gap-1 disabled:opacity-50"><Plus className="w-3.5 h-3.5" /> Add</button></div>
    </div>
  );
}

function TypesTab({ api, config, run }) {
  const [f, setF] = useState({ name: '', category: 'contract', pricing_model: 'subscription', notice_days: 30 });
  return (
    <div className="grid lg:grid-cols-[1fr_360px] gap-5">
      <ul className="space-y-2">{config.types.map(t => <Row key={t.id} dim={!t.active} onDelete={() => run(() => api(`/types/${t.id}`, 'DELETE'), 'Type switched off.')}><b className="text-slate-800 dark:text-slate-100">{t.name}</b><Chip>{config.pricingModels[t.pricing_model]}</Chip><Chip>{t.notice_days}d notice</Chip>{!t.active && <Chip>off</Chip>}</Row>)}</ul>
      <div className="card p-4 space-y-2 self-start"><p className="text-sm font-bold text-slate-800 dark:text-slate-100">Add a {config.terminology.renewal.toLowerCase()} type</p>
        <input className={`${inputCls} w-full`} placeholder="Name" value={f.name} onChange={e => setF({ ...f, name: e.target.value })} />
        <AppSelect className={`${inputCls} w-full`} value={f.pricing_model} onChange={e => setF({ ...f, pricing_model: e.target.value })}>{Object.entries(config.pricingModels).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</AppSelect>
        <label className="text-xs flex items-center gap-2">Notice days <input type="number" className={`${inputCls} w-20`} value={f.notice_days} onChange={e => setF({ ...f, notice_days: e.target.value })} /></label>
        <button disabled={!f.name.trim()} onClick={() => run(async () => { await api('/types', 'POST', f); setF({ ...f, name: '' }); }, 'Type added.')} className="btn-primary text-xs py-1.5 px-4 flex items-center gap-1 disabled:opacity-50"><Plus className="w-3.5 h-3.5" /> Add</button></div>
    </div>
  );
}

function WorkflowTab({ api, config, run }) {
  const [s, setS] = useState({ label: '', kind: 'engaged' });
  const [r, setR] = useState({ kind: 'lost', label: '' });
  const move = (st, dir) => { const list = config.stages.filter(x => x.active); const i = list.findIndex(x => x.id === st.id); const j = i + dir; if (j < 0 || j >= list.length) return; run(async () => { await api(`/stages/${st.id}`, 'PUT', { ...st, position: list[j].position }); await api(`/stages/${list[j].id}`, 'PUT', { ...list[j], position: st.position }); }); };
  return (
    <div className="grid lg:grid-cols-2 gap-5">
      <div className="space-y-2"><p className="text-sm font-bold text-slate-800 dark:text-slate-100">Stages</p>
        <ul className="space-y-2">{config.stages.filter(x => x.active).map((st, i, arr) => <Row key={st.id} onDelete={() => run(() => api(`/stages/${st.id}`, 'DELETE'), 'Stage removed.')}><span className="text-slate-400 w-4">{i + 1}</span><b className="text-slate-800 dark:text-slate-100">{st.label}</b><Chip>{config.stageKinds[st.kind]}</Chip><button disabled={i === 0} onClick={() => move(st, -1)} className="text-slate-400 disabled:opacity-30"><ArrowUp className="w-3.5 h-3.5" /></button><button disabled={i === arr.length - 1} onClick={() => move(st, 1)} className="text-slate-400 disabled:opacity-30"><ArrowDown className="w-3.5 h-3.5" /></button></Row>)}</ul>
        <div className="card p-3 flex flex-wrap gap-2 items-center"><input className={`${inputCls} flex-1 min-w-[140px]`} placeholder="New stage name" value={s.label} onChange={e => setS({ ...s, label: e.target.value })} /><AppSelect className={inputCls} value={s.kind} onChange={e => setS({ ...s, kind: e.target.value })}>{Object.entries(config.stageKinds).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</AppSelect><button disabled={!s.label.trim()} onClick={() => run(async () => { await api('/stages', 'POST', { ...s, position: config.stages.length + 1 }); setS({ ...s, label: '' }); }, 'Stage added.')} className="btn-primary text-xs py-1.5 px-3 disabled:opacity-50">Add</button></div>
        <p className="text-[11px] text-slate-400">The kind tells RMT how the stage behaves (reminders, risk, reports), so every custom stage still works with the rest of the product.</p></div>
      <div className="space-y-2"><p className="text-sm font-bold text-slate-800 dark:text-slate-100">Closure reasons</p>
        {['won', 'lost', 'cancelled'].map(k => <div key={k}><p className="text-[11px] font-semibold uppercase text-slate-500 mb-1">{k === 'won' ? 'Renewed' : k}</p><ul className="space-y-1">{config.closureReasons.filter(x => x.kind === k && x.active).map(x => <Row key={x.id} onDelete={() => run(() => api(`/closure-reasons/${x.id}`, 'DELETE'), 'Removed.')}>{x.label}</Row>)}</ul></div>)}
        <div className="card p-3 flex flex-wrap gap-2"><AppSelect className={inputCls} value={r.kind} onChange={e => setR({ ...r, kind: e.target.value })}><option value="won">Renewed</option><option value="lost">Lost</option><option value="cancelled">Cancelled</option></AppSelect><input className={`${inputCls} flex-1 min-w-[140px]`} placeholder="New reason" value={r.label} onChange={e => setR({ ...r, label: e.target.value })} /><button disabled={!r.label.trim()} onClick={() => run(async () => { await api('/closure-reasons', 'POST', r); setR({ ...r, label: '' }); }, 'Reason added.')} className="btn-primary text-xs py-1.5 px-3 disabled:opacity-50">Add</button></div></div>
    </div>
  );
}

function RulesTab({ api, config, run }) {
  const [a, setA] = useState({ name: '', min_value: 500000, approver_role: 'dept_admin' });
  const [e, setE] = useState({ name: '', days_before: 14, notify_role: 'dept_admin', stage_kinds: ['open', 'engaged', 'quote'], message: '' });
  return (
    <div className="grid lg:grid-cols-2 gap-5">
      <div className="space-y-2"><p className="text-sm font-bold text-slate-800 dark:text-slate-100">Approval rules</p><p className="text-xs text-slate-500">When someone below the approver moves a high-value {config.terminology.renewal.toLowerCase()} to “Renewed”, it waits for approval.</p>
        <ul className="space-y-2">{config.approvalRules.map(x => <Row key={x.id} onDelete={() => run(() => api(`/approval-rules/${x.id}`, 'DELETE'), 'Rule removed.')}><b className="text-slate-800 dark:text-slate-100">{x.name}</b><Chip>from ₹{Number(x.min_value).toLocaleString('en-IN')}</Chip><Chip>{x.approver_role === 'super_admin' ? 'Super admin' : 'Dept admin'} approves</Chip></Row>)}</ul>
        <div className="card p-3 flex flex-wrap gap-2 items-center"><input className={`${inputCls} flex-1 min-w-[140px]`} placeholder="Rule name" value={a.name} onChange={ev => setA({ ...a, name: ev.target.value })} /><input type="number" className={`${inputCls} w-28`} value={a.min_value} onChange={ev => setA({ ...a, min_value: ev.target.value })} /><AppSelect className={inputCls} value={a.approver_role} onChange={ev => setA({ ...a, approver_role: ev.target.value })}><option value="dept_admin">Dept admin</option><option value="super_admin">Super admin</option></AppSelect><button disabled={!a.name.trim()} onClick={() => run(async () => { await api('/approval-rules', 'POST', a); setA({ ...a, name: '' }); }, 'Rule added.')} className="btn-primary text-xs py-1.5 px-3 disabled:opacity-50">Add</button></div></div>
      <div className="space-y-2"><p className="text-sm font-bold text-slate-800 dark:text-slate-100">Escalation rules</p><p className="text-xs text-slate-500">Notify someone once when a {config.terminology.renewal.toLowerCase()} is close and not yet confirmed.</p>
        <ul className="space-y-2">{config.escalationRules.map(x => <Row key={x.id} onDelete={() => run(() => api(`/escalation-rules/${x.id}`, 'DELETE'), 'Rule removed.')}><b className="text-slate-800 dark:text-slate-100">{x.name}</b><Chip>{x.days_before} days before</Chip><Chip>notify {x.notify_role === 'owner' ? 'owner' : x.notify_role === 'super_admin' ? 'super admin' : 'dept admin'}</Chip></Row>)}</ul>
        <div className="card p-3 flex flex-wrap gap-2 items-center"><input className={`${inputCls} flex-1 min-w-[140px]`} placeholder="Rule name" value={e.name} onChange={ev => setE({ ...e, name: ev.target.value })} /><input type="number" className={`${inputCls} w-20`} value={e.days_before} onChange={ev => setE({ ...e, days_before: ev.target.value })} /><AppSelect className={inputCls} value={e.notify_role} onChange={ev => setE({ ...e, notify_role: ev.target.value })}><option value="dept_admin">Dept admin</option><option value="super_admin">Super admin</option><option value="owner">Owner</option></AppSelect><button disabled={!e.name.trim()} onClick={() => run(async () => { await api('/escalation-rules', 'POST', e); setE({ ...e, name: '' }); }, 'Rule added.')} className="btn-primary text-xs py-1.5 px-3 disabled:opacity-50">Add</button></div></div>
    </div>
  );
}

function useSyncApi() {
  const { authFetch } = useAuth();
  return useCallback(async (path, method = 'GET', body, signal) => {
    const r = await authFetch(`/api/config/data-sync${path}`, { method, signal, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const d = await r.json().catch(() => null);
    if (!r.ok) throw new Error(d?.error || 'Request failed');
    return d;
  }, [authFetch]);
}
const OWNER_LABEL = { rmt: 'RMT', erp: 'ERP', crm: 'CRM', finance: 'Finance tool', contract: 'Contract repository', custom: 'Other system' };
const DIR_LABEL = { none: 'No sync', inbound: 'Into RMT', outbound: 'Out of RMT', bidirectional: 'Both ways' };
const RULE_LABEL = { source_wins: 'Source wins', rmt_wins: 'RMT wins', last_write_wins: 'Latest change wins', manual: 'Ask a person' };

function OwnershipTab() {
  const api = useSyncApi();
  const [test, setTest] = useState({ source: 'finance', unique_id: '', field: 'invoice_value', value: '' });
  const [res, setRes] = useState(null);
  const getData = useCallback((signal) => api('/', 'GET', undefined, signal), [api]);
  const { data: d, error, reload: load } = useResource(getData);
  if (error) return <ResourceError error={error} onRetry={load} />;
  if (!d) return <p className="text-xs text-slate-500">Loading…</p>;
  const save = async (el, patch) => { try { await api(`/${el}`, 'PUT', patch); await load(); } catch (e) { toast.error(e.message); } };
  const groups = [...new Set(d.elements.map(e => e.group))];
  const exportJson = async () => { const j = await api('/export'); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(j, null, 2)], { type: 'application/json' })); a.download = 'rmt-data-ownership.json'; a.click(); };
  const importJson = async (f) => { try { const j = JSON.parse(await f.text()); const r = await api('/import', 'POST', j); toast.success(`${r.applied} rules imported${r.errors.length ? `, ${r.errors.length} skipped` : ''}.`); load(); } catch (e) { toast.error(e.message); } };
  const runTest = async () => { try { setRes(await api('/test', 'POST', { source: test.source, unique_id: test.unique_id, changes: { [test.field]: test.value } })); } catch (e) { toast.error(e.message); } };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2"><p className="text-xs text-slate-500 flex-1 min-w-[260px]">For every field, choose which system is the source of truth. External systems can only change fields they own, in the direction you allow — everything else is blocked and logged.</p>
        <button onClick={exportJson} className="btn-secondary text-xs py-1.5 px-3 flex items-center gap-1"><Download className="w-3.5 h-3.5" /> Export</button>
        <label className="btn-secondary text-xs py-1.5 px-3 flex items-center gap-1 cursor-pointer"><Upload className="w-3.5 h-3.5" /> Import<input type="file" accept=".json" className="hidden" onChange={e => { if (e.target.files[0]) importJson(e.target.files[0]); e.target.value = ''; }} /></label></div>
      {groups.map(g => (
        <div key={g} className="card overflow-hidden"><p className="px-3 py-2 text-xs font-bold bg-black/[0.04] dark:bg-white/5 text-slate-700 dark:text-slate-200">{g}</p>
          <table className="w-full text-xs"><tbody>{d.elements.filter(e => e.group === g).map(e => (
            <tr key={e.element} className="border-t border-slate-100 dark:border-white/5"><td className="px-3 py-1.5 w-56 font-semibold text-slate-800 dark:text-slate-100">{e.label}</td>
              <td className="px-2 py-1.5"><AppSelect className={inputCls} value={e.owner_system} onChange={ev => save(e.element, { owner_system: ev.target.value })}>{d.ownerSystems.map(o => <option key={o} value={o}>{OWNER_LABEL[o]} owns</option>)}</AppSelect></td>
              <td className="px-2 py-1.5"><AppSelect className={inputCls} value={e.direction} onChange={ev => save(e.element, { direction: ev.target.value })}>{d.directions.map(o => <option key={o} value={o}>{DIR_LABEL[o]}</option>)}</AppSelect></td>
              <td className="px-2 py-1.5"><AppSelect className={inputCls} value={e.conflict_rule} disabled={e.direction !== 'bidirectional'} onChange={ev => save(e.element, { conflict_rule: ev.target.value })}>{d.conflictRules.map(o => <option key={o} value={o}>{RULE_LABEL[o]}</option>)}</AppSelect></td></tr>))}</tbody></table></div>))}
      <div className="card p-3 text-xs space-y-2"><p className="font-bold text-slate-800 dark:text-slate-100">Try a change before connecting anything</p>
        <div className="flex flex-wrap gap-2 items-center"><AppSelect className={inputCls} value={test.source} onChange={e => setTest({ ...test, source: e.target.value })}>{d.ownerSystems.map(o => <option key={o} value={o}>{OWNER_LABEL[o]}</option>)}</AppSelect><span>wants to set</span>
          <AppSelect className={inputCls} value={test.field} onChange={e => setTest({ ...test, field: e.target.value })}>{d.elements.map(e => <option key={e.element} value={e.element}>{e.label}</option>)}</AppSelect><span>to</span><input className={`${inputCls} w-28`} value={test.value} onChange={e => setTest({ ...test, value: e.target.value })} /><span>on renewal ID</span><input className={`${inputCls} w-28`} placeholder="e.g. RMT-0042" value={test.unique_id} onChange={e => setTest({ ...test, unique_id: e.target.value })} />
          <button disabled={!test.unique_id} onClick={runTest} className="btn-primary text-xs py-1.5 px-3 disabled:opacity-50">Check</button></div>
        {res && <ul className="space-y-0.5">{res.results.map((r, i) => <li key={i} className={r.action === 'applied' ? 'text-emerald-600' : r.action === 'conflict' ? 'text-amber-600' : 'text-slate-500'}>{r.action === 'applied' ? '✓ would be applied' : r.action === 'conflict' ? '⚠ would need a person to decide' : r.action === 'unchanged' ? '= already the same' : '✕ would be blocked'} — {r.reason}</li>)}</ul>}</div>
    </div>
  );
}

function SyncTab() {
  const api = useSyncApi();
  const getSync = useCallback(async (signal) => {
    const [st, conf, aud] = await Promise.all(
      ['/status', '/conflicts', '/audit?limit=40'].map(path => api(path, 'GET', undefined, signal))
    );
    if (!st) throw new Error('Could not load sync health.');
    return { st, conf, aud };
  }, [api]);
  const { data, error, reload: load } = useResource(getSync);
  const { st, conf, aud } = data || {};
  if (error) return <ResourceError error={error} onRetry={load} />;
  if (!st) return <p className="text-xs text-slate-500">Loading…</p>;
  const tone = { healthy: 'text-emerald-600', stale: 'text-amber-600', degraded: 'text-amber-600', failing: 'text-rose-600' };
  const resolve = async (id, use) => { try { await api(`/conflicts/${id}/resolve`, 'POST', { use }); toast.success('Resolved.'); load(); } catch (e) { toast.error(e.message); } };
  return (
    <div className="space-y-4">
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {st.sources.length === 0 && <p className="text-xs text-slate-500">No connected system has synced yet.</p>}
        {st.sources.map(s => <div key={s.source} className="card p-3 text-xs space-y-1"><p className="font-bold text-slate-800 dark:text-slate-100 capitalize flex items-center">{s.source}<span className={`ml-auto font-semibold ${tone[s.health]}`}>{s.health}</span></p><p className="text-slate-500">Last success: {s.lastSuccessAt ? `${s.ageMinutes} min ago` : 'never'}</p><p className="text-slate-500">{s.recordsIn} records in · {s.recordsOut} out</p>{s.error && <p className="text-rose-600 break-words">{s.error}</p>}</div>)}
      </div>
      <div className="flex gap-4 text-xs text-slate-500">{['applied', 'blocked', 'conflict', 'override'].map(a => <span key={a}><b className="text-slate-800 dark:text-slate-100">{st.last24h[a] || 0}</b> {a} (24h)</span>)}</div>
      <div><p className="text-sm font-bold text-slate-800 dark:text-slate-100 mb-2">Conflicts waiting for a decision ({conf.length})</p>
        {conf.length === 0 ? <p className="text-xs text-slate-500">None.</p> : <ul className="space-y-2">{conf.map(c => <li key={c.id} className="card p-3 text-xs flex flex-wrap items-center gap-3"><div className="flex-1 min-w-[200px]"><p className="font-semibold text-slate-800 dark:text-slate-100">{c.client_name || c.unique_id} · {c.label}</p><p className="text-slate-500">RMT has “{c.rmt_value || '—'}”, {c.source} says “{c.external_value || '—'}”</p></div><button onClick={() => resolve(c.id, 'rmt')} className="btn-secondary text-xs py-1 px-3">Keep RMT's</button><button onClick={() => resolve(c.id, 'external')} className="btn-primary text-xs py-1 px-3">Use {c.source}'s</button></li>)}</ul>}</div>
      <div><p className="text-sm font-bold text-slate-800 dark:text-slate-100 mb-2">Recent activity</p>
        <div className="card overflow-hidden"><table className="w-full text-xs"><tbody>{aud.map(a => <tr key={a.id} className="border-t border-slate-100 dark:border-white/5 first:border-0"><td className="px-3 py-1.5 text-slate-400 whitespace-nowrap">{new Date(a.at).toLocaleString('en-IN')}</td><td className="px-2 py-1.5">{a.source}</td><td className="px-2 py-1.5">{a.unique_id}</td><td className="px-2 py-1.5">{a.element}</td><td className={`px-2 py-1.5 font-semibold ${a.action === 'applied' ? 'text-emerald-600' : a.action === 'blocked' ? 'text-slate-500' : 'text-amber-600'}`}>{a.action}</td><td className="px-2 py-1.5 text-slate-500">{a.reason}</td></tr>)}{aud.length === 0 && <tr><td className="px-3 py-3 text-slate-500">Nothing yet.</td></tr>}</tbody></table></div></div>
    </div>
  );
}
