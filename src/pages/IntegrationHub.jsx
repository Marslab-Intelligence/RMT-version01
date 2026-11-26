import useResource from '../lib/useResource';
import ResourceError from '../components/common/ResourceError';
import React, { useState, useCallback, useMemo } from 'react';
import toast from 'react-hot-toast';
import { Plug, Plus, RefreshCw, Trash2, Play, FlaskConical, X, Copy, KeyRound, Loader2, CheckCircle2, AlertTriangle, PauseCircle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import PageHeader from '../components/common/PageHeader';
import AppSelect from '../components/AppSelect';

const inputCls = 'text-xs rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-brand-400 w-full';
const STATUS = { active: ['Healthy', 'text-emerald-600', CheckCircle2], error: ['Failing', 'text-rose-600', AlertTriangle], paused: ['Paused', 'text-slate-500', PauseCircle], new: ['Not run yet', 'text-slate-500', Plug] };

function useHubApi() {
  const { authFetch } = useAuth();
  return useCallback(async (path, method = 'GET', body, signal) => {
    const r = await authFetch(`/api/integrations/hub${path}`, { method, signal, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
    const d = await r.json().catch(() => null);
    if (!r.ok) throw new Error(d?.error || 'Request failed');
    return d;
  }, [authFetch]);
}
const flatten = (o, pre = '', out = [], depth = 0) => { if (o && typeof o === 'object' && !Array.isArray(o) && depth < 3) for (const [k, v] of Object.entries(o)) flatten(v, pre ? `${pre}.${k}` : k, out, depth + 1); else if (pre) out.push(pre); return out; };
const ago = (d) => { if (!d) return 'never'; const m = Math.round((Date.now() - new Date(d)) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };

export default function IntegrationHub() {
  const api = useHubApi();
  const [edit, setEdit] = useState(null);       // connector (or {} for new)
  const [detail, setDetail] = useState(null);
  const [busy, setBusy] = useState(null);
  const getList = useCallback((signal) => api('/', 'GET', undefined, signal), [api]);
  const getProviders = useCallback((signal) => api('/providers', 'GET', undefined, signal), [api]);
  const { data: list, error, reload: load } = useResource(getList);
  const { data: prov, error: providersError, reload: retryProviders } = useResource(getProviders);
  if (providersError) return <ResourceError error={providersError} onRetry={retryProviders} />;
  const act = async (id, fn, ok) => { setBusy(id); try { const r = await fn(); if (ok) toast.success(typeof ok === 'function' ? ok(r) : ok); await load(); } catch (e) { toast.error(e.message); } finally { setBusy(null); } };
  if (error) return <ResourceError error={error} onRetry={load} />;
  if (!list || !prov) return <p className="text-sm text-slate-500 p-6">Loading…</p>;
  return (
    <div className="space-y-5">
      <PageHeader title="Integration Hub" subtitle="Connect your ERP, CRM or contract system. RMT reads, maps and syncs — and only ever writes what you've let each system own." actions={<button onClick={() => setEdit({})} className="btn-primary text-xs py-1.5 px-3 flex items-center gap-1"><Plus className="w-3.5 h-3.5" /> Add connection</button>} />
      {list.length === 0 && <div className="card p-8 text-center text-sm text-slate-500 space-y-2"><Plug className="w-8 h-8 mx-auto text-slate-300" /><p>No connections yet.</p><p className="text-xs">Start with a template for Salesforce, HubSpot, Dynamics, SAP, NetSuite, Oracle or Zoho CRM — or any REST/JSON system.</p></div>}
      <div className="grid lg:grid-cols-2 gap-4">
        {list.map(c => { const [label, tone, Icon] = STATUS[c.status] || STATUS.new; return (
          <div key={c.id} className="card p-4 space-y-2">
            <div className="flex items-start gap-2"><div className="flex-1 min-w-0"><p className="text-sm font-bold text-slate-900 dark:text-white truncate">{c.name}</p><p className="text-xs text-slate-500">{c.providerLabel} · {c.kind.toUpperCase()} · {c.config.schedule_minutes ? `every ${c.config.schedule_minutes} min` : 'manual'}</p></div><span className={`text-xs font-semibold flex items-center gap-1 ${tone}`}><Icon className="w-3.5 h-3.5" />{label}</span></div>
            <p className="text-[11px] text-slate-500">Last run {ago(c.lastRunAt)}{c.errorCount ? ` · ${c.errorCount} failure${c.errorCount === 1 ? '' : 's'} in a row` : ''}{c.circuitOpenUntil && new Date(c.circuitOpenUntil) > new Date() ? ' · paused after repeated failures' : ''}</p>
            {c.lastError && <p className="text-[11px] text-rose-600 break-words">{c.lastError}</p>}
            <div className="flex flex-wrap gap-2 pt-1">
              <button disabled={busy === c.id} onClick={() => act(c.id, () => api(`/${c.id}/sync`, 'POST'), r => r.status === 'failed' ? 'Run finished with errors' : `Synced: ${r.updated || 0} updated, ${r.created || 0} created`)} className="btn-primary text-xs py-1 px-3 flex items-center gap-1">{busy === c.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <Play className="w-3 h-3" />} Sync now</button>
              <button onClick={() => setDetail(c)} className="btn-secondary text-xs py-1 px-3">History &amp; webhook</button>
              <button onClick={() => setEdit(c)} className="btn-secondary text-xs py-1 px-3">Edit</button>
              <button onClick={() => act(c.id, () => api(`/${c.id}`, 'PUT', { isEnabled: !c.isEnabled, resetErrors: true }), c.isEnabled ? 'Paused.' : 'Resumed.')} className="text-xs text-slate-500 px-2">{c.isEnabled ? 'Pause' : 'Resume'}</button>
              <button onClick={() => window.confirm(`Remove “${c.name}”? Links to records are deleted; the records themselves stay.`) && act(c.id, () => api(`/${c.id}`, 'DELETE'), 'Removed.')} className="ml-auto text-slate-400 hover:text-rose-500"><Trash2 className="w-4 h-4" /></button>
            </div>
          </div>); })}
      </div>
      {edit && <ConnectorForm api={api} prov={prov} initial={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); }} />}
      {detail && <Detail api={api} c={detail} onClose={() => setDetail(null)} />}
    </div>
  );
}

function ConnectorForm({ api, prov, initial, onClose, onSaved }) {
  const isNew = !initial.id;
  const [f, setF] = useState(() => isNew ? { provider: 'generic', kind: 'custom', name: '', baseUrl: '', authType: 'none', credentials: {}, config: { schedule_minutes: 60, create: { enabled: false } }, fieldMappings: {} } : { provider: initial.provider, kind: initial.kind, name: initial.name, baseUrl: initial.baseUrl || '', authType: initial.authType, credentials: {}, config: initial.config, fieldMappings: initial.fieldMappings });
  const [test, setTest] = useState(null);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [secret, setSecret] = useState(null);
  const preset = prov.providers[f.provider];
  const pick = (p) => { const x = prov.providers[p]; setF(s => ({ ...s, provider: p, kind: x.kind, authType: x.auth[0], config: { ...s.config, endpoint: x.endpoint, recordsPath: x.recordsPath, pagination: x.pagination, idField: x.idField, updatedField: x.updatedField, updatedSinceParam: x.updatedSinceParam }, fieldMappings: { ...x.mappings }, baseUrl: s.baseUrl || '' })); };
  const cfg = (k, v) => setF(s => ({ ...s, config: { ...s.config, [k]: v } }));
  const body = () => ({ ...f, credentials: f.credentials });
  const save = async () => {
    setSaving(true);
    try { const r = isNew ? await api('/', 'POST', body()) : await api(`/${initial.id}`, 'PUT', body()); if (isNew && r.inboundSecret) setSecret({ secret: r.inboundSecret, path: r.webhookPath }); else onSaved(); }
    catch (e) { toast.error(e.message); } finally { setSaving(false); }
  };
  const runTest = async () => {
    if (isNew) return toast('Save the connection first, then test it.', { icon: 'ℹ️' });
    setTesting(true);
    try { await api(`/${initial.id}`, 'PUT', body()); setTest(await api(`/${initial.id}/test`, 'POST')); } catch (e) { toast.error(e.message); } finally { setTesting(false); }
  };
  const paths = useMemo(() => test?.sample?.[0] ? flatten(test.sample[0]) : Object.keys(f.fieldMappings), [test, f.fieldMappings]);
  const setMap = (path, el) => setF(s => { const m = { ...s.fieldMappings }; if (el) m[path] = el; else delete m[path]; return { ...s, fieldMappings: m }; });
  if (secret) return (
    <Modal onClose={onSaved} title="Connection saved">
      <p className="text-xs text-slate-600 dark:text-slate-300">Your system can push changes to RMT with a signed webhook. <b>Copy the secret now</b> — it is shown only once (you can rotate it later).</p>
      <p className="text-[11px] font-mono break-all bg-slate-100 dark:bg-white/10 rounded p-2 mt-2">{secret.secret}</p>
      <button onClick={() => { navigator.clipboard?.writeText(secret.secret); toast.success('Copied'); }} className="btn-secondary text-xs py-1 px-3 mt-2 flex items-center gap-1"><Copy className="w-3 h-3" /> Copy secret</button>
      <button onClick={onSaved} className="btn-primary text-xs py-1.5 px-4 mt-3">Done</button>
    </Modal>);
  return (
    <Modal onClose={onClose} title={isNew ? 'Add a connection' : `Edit ${initial.name}`} wide>
      <div className="grid md:grid-cols-2 gap-3 text-xs">
        <label>Template<AppSelect className={inputCls} value={f.provider} onChange={e => pick(e.target.value)}>{Object.entries(prov.providers).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}</AppSelect></label>
        <label>Name<input className={inputCls} value={f.name} onChange={e => setF({ ...f, name: e.target.value })} placeholder="e.g. Sales CRM" /></label>
        <label>Type of system<AppSelect className={inputCls} value={f.kind} onChange={e => setF({ ...f, kind: e.target.value })}><option value="erp">ERP</option><option value="crm">CRM</option><option value="contract">Contract repository</option><option value="custom">Other</option></AppSelect></label>
        <label>Address<input className={inputCls} value={f.baseUrl} onChange={e => setF({ ...f, baseUrl: e.target.value })} placeholder={preset?.baseUrlHint} /></label>
        <label>Sign-in<AppSelect className={inputCls} value={f.authType} onChange={e => setF({ ...f, authType: e.target.value })}>{['none', 'api_key', 'bearer', 'basic'].map(a => <option key={a} value={a}>{{ none: 'None', api_key: 'API key', bearer: 'Bearer token', basic: 'Username & password' }[a]}</option>)}</AppSelect></label>
        <div className="grid grid-cols-2 gap-2">
          {f.authType === 'api_key' && <input className={inputCls} placeholder={initial.credentialsSet?.api_key ? `API key (${initial.credentialsSet.api_key})` : 'API key'} onChange={e => setF({ ...f, credentials: { ...f.credentials, api_key: e.target.value } })} />}
          {f.authType === 'bearer' && <input className={`${inputCls} col-span-2`} placeholder={initial.credentialsSet?.token ? `Token (${initial.credentialsSet.token})` : 'Access token'} onChange={e => setF({ ...f, credentials: { ...f.credentials, token: e.target.value } })} />}
          {f.authType === 'basic' && <><input className={inputCls} placeholder="Username" onChange={e => setF({ ...f, credentials: { ...f.credentials, username: e.target.value } })} /><input type="password" className={inputCls} placeholder="Password" onChange={e => setF({ ...f, credentials: { ...f.credentials, password: e.target.value } })} /></>}
        </div>
        <label>Records endpoint<input className={inputCls} value={f.config.endpoint || ''} onChange={e => cfg('endpoint', e.target.value)} /></label>
        <label>Where the list is in the reply<input className={inputCls} value={f.config.recordsPath ?? ''} placeholder="e.g. results (blank = top level)" onChange={e => cfg('recordsPath', e.target.value)} /></label>
        <label>Record ID field<input className={inputCls} value={f.config.idField || ''} onChange={e => cfg('idField', e.target.value)} /></label>
        <label>“Last changed” field<input className={inputCls} value={f.config.updatedField || ''} onChange={e => cfg('updatedField', e.target.value)} /></label>
        <label>Sync every (minutes, blank = manual)<input type="number" className={inputCls} value={f.config.schedule_minutes ?? ''} onChange={e => cfg('schedule_minutes', e.target.value === '' ? null : Number(e.target.value))} /></label>
        <label className="flex items-center gap-2 mt-5"><input type="checkbox" checked={!!f.config.allow_private} onChange={e => cfg('allow_private', e.target.checked)} /> The system is on my private network</label>
      </div>
      {preset?.note && <p className="text-[11px] text-amber-600 mt-2">{preset.note} Templates are starting points — confirm paths with your administrator, then use Test.</p>}

      <div className="mt-4"><div className="flex items-center gap-2 mb-1"><p className="text-sm font-bold text-slate-800 dark:text-slate-100">Field mapping</p><button onClick={runTest} disabled={testing} className="btn-secondary text-xs py-1 px-3 flex items-center gap-1 ml-auto">{testing ? <Loader2 className="w-3 h-3 animate-spin" /> : <FlaskConical className="w-3 h-3" />} Test &amp; load sample</button></div>
        {test && !test.ok && <p className="text-xs text-rose-600 mb-2">{test.error}</p>}
        {test?.ok && <p className="text-xs text-emerald-600 mb-2">Read {test.recordCount} record{test.recordCount === 1 ? '' : 's'} from the first page. Nothing was changed.</p>}
        <div className="max-h-56 overflow-y-auto rounded-lg border border-slate-200 dark:border-white/10"><table className="w-full text-xs"><tbody>{paths.map(p => <tr key={p} className="border-t border-slate-100 dark:border-white/5 first:border-0"><td className="px-2 py-1 font-mono text-[11px] text-slate-600 dark:text-slate-300 w-1/2 break-all">{p}</td><td className="px-2 py-1 text-slate-400 w-1/4 truncate">{test?.sample?.[0] ? String(p.split('.').reduce((a, k) => a?.[k], test.sample[0]) ?? '').slice(0, 24) : ''}</td><td className="px-2 py-1"><AppSelect className={inputCls} value={f.fieldMappings[p] || ''} onChange={e => setMap(p, e.target.value)}><option value="">— ignore —</option>{prov.elements.map(el => <option key={el} value={el}>{el.replace(/_/g, ' ')}</option>)}</AppSelect></td></tr>)}</tbody></table></div>
        {test?.preview?.length > 0 && <div className="mt-2 text-[11px] text-slate-500"><p className="font-semibold">What would happen to the first records:</p><ul className="list-disc ml-4">{test.preview.slice(0, 5).map((p, i) => <li key={i}>{p.externalId || '?'} → {p.outcome || (p.results || []).map(r => `${r.element}: ${r.action}`).join(', ')}</li>)}</ul></div>}
      </div>

      <div className="mt-4 grid md:grid-cols-2 gap-3 text-xs">
        <div className="rounded-lg border border-slate-200 dark:border-white/10 p-3 space-y-2"><label className="flex items-center gap-2 font-semibold"><input type="checkbox" checked={!!f.config.create?.enabled} onChange={e => cfg('create', { ...(f.config.create || {}), enabled: e.target.checked })} /> Create new renewals for records RMT does not know yet</label>{f.config.create?.enabled && <div className="grid grid-cols-2 gap-2"><input className={inputCls} type="number" placeholder="Department ID" value={f.config.create.department_id || ''} onChange={e => cfg('create', { ...f.config.create, department_id: e.target.value })} /><input className={inputCls} type="number" placeholder="Service ID" value={f.config.create.category_id || ''} onChange={e => cfg('create', { ...f.config.create, category_id: e.target.value })} /></div>}</div>
        <div className="rounded-lg border border-slate-200 dark:border-white/10 p-3 space-y-2"><label className="flex items-center gap-2 font-semibold"><input type="checkbox" checked={!!f.config.push?.enabled} onChange={e => cfg('push', { ...(f.config.push || {}), enabled: e.target.checked })} /> Send renewal updates, risk and next actions to this system</label>{f.config.push?.enabled && <input className={inputCls} placeholder="Endpoint, e.g. /api/renewal-events" value={f.config.push.endpoint || ''} onChange={e => cfg('push', { ...f.config.push, endpoint: e.target.value })} />}</div>
      </div>
      <p className="text-[11px] text-slate-400 mt-2">What RMT may actually change is controlled in Business Setup → Data ownership. Anything a system does not own is blocked and logged.</p>
      <div className="flex gap-2 mt-4"><button disabled={saving || !f.name.trim()} onClick={save} className="btn-primary text-xs py-2 px-5 disabled:opacity-50">{saving ? 'Saving…' : isNew ? 'Save connection' : 'Save changes'}</button><button onClick={onClose} className="btn-secondary text-xs py-2 px-4">Cancel</button></div>
    </Modal>
  );
}

function Detail({ api, c, onClose }) {
  const getRuns = useCallback((signal) => api(`/${c.id}/runs`, 'GET', undefined, signal), [api, c.id]);
  const { data: runs, error, reload } = useResource(getRuns);
  const [secret, setSecret] = useState(null);
  const url = `${window.location.origin}${c.webhookPath}`;
  return (
    <Modal onClose={onClose} title={c.name} wide>
      <p className="text-sm font-bold text-slate-800 dark:text-slate-100 mb-1">Webhook</p>
      <p className="text-xs text-slate-500">Your system can send changes to RMT instantly. Sign each request: <code>x-rmt-signature: sha256=HMAC_SHA256(secret, timestamp + "." + body)</code>, with <code>x-rmt-timestamp</code> (Unix seconds, within 5 minutes) and an optional <code>x-rmt-event-id</code> so retries are ignored.</p>
      <p className="text-[11px] font-mono break-all bg-slate-100 dark:bg-white/10 rounded p-2 mt-2">POST {url}</p>
      <div className="flex gap-2 mt-2"><button onClick={() => { navigator.clipboard?.writeText(url); toast.success('Copied'); }} className="btn-secondary text-xs py-1 px-3 flex items-center gap-1"><Copy className="w-3 h-3" /> Copy URL</button><button onClick={async () => { if (!window.confirm('Rotate the secret? The old one stops working immediately.')) return; try { setSecret((await api(`/${c.id}/rotate-secret`, 'POST')).inboundSecret); } catch (e) { toast.error(e.message); } }} className="btn-secondary text-xs py-1 px-3 flex items-center gap-1"><KeyRound className="w-3 h-3" /> Rotate secret</button></div>
      {secret && <p className="text-[11px] font-mono break-all bg-amber-50 dark:bg-amber-500/10 rounded p-2 mt-2">New secret (shown once): {secret}</p>}
      <p className="text-sm font-bold text-slate-800 dark:text-slate-100 mt-4 mb-1">Recent runs</p>
      {error ? <ResourceError error={error} onRetry={reload} /> : !runs ? <p className="text-xs text-slate-500">Loading…</p> : runs.length === 0 ? <p className="text-xs text-slate-500">No runs yet.</p> : (
        <div className="max-h-72 overflow-y-auto rounded-lg border border-slate-200 dark:border-white/10"><table className="w-full text-xs"><thead className="bg-black/[0.04] dark:bg-white/5 text-left text-slate-500"><tr><th className="px-2 py-1.5">When</th><th>How</th><th>Result</th><th>Read</th><th>Created</th><th>Updated</th><th>Blocked</th><th>Conflicts</th></tr></thead>
          <tbody>{runs.map(r => <tr key={r.id} className="border-t border-slate-100 dark:border-white/5 align-top"><td className="px-2 py-1.5 whitespace-nowrap">{new Date(r.started_at).toLocaleString('en-IN')}</td><td>{r.trigger}</td><td className={r.status === 'ok' ? 'text-emerald-600' : r.status === 'failed' ? 'text-rose-600' : 'text-amber-600'}>{r.status}</td><td>{r.seen}</td><td>{r.created}</td><td>{r.updated}</td><td>{r.blocked}</td><td>{r.conflicts}</td></tr>)}</tbody></table>
          {runs.filter(r => r.errors?.length).slice(0, 3).map(r => <p key={r.id} className="px-2 py-1 text-[11px] text-rose-600 break-words">{r.errors[0]}</p>)}</div>)}
    </Modal>
  );
}

function Modal({ title, children, onClose, wide }) {
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 dark:bg-[#080611]/80 backdrop-blur-md">
      <div className={`modal-glass w-full ${wide ? 'max-w-3xl' : 'max-w-md'} rounded-2xl overflow-hidden flex flex-col max-h-[90vh]`}>
        <div className="modal-header-glass px-5 py-3 flex items-center"><h3 className="text-base font-bold text-slate-900 dark:text-white">{title}</h3><button onClick={onClose} className="ml-auto p-1.5 rounded-full hover:bg-black/5 dark:hover:bg-white/10 text-slate-400"><X className="w-4 h-4" /></button></div>
        <div className="p-5 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}
