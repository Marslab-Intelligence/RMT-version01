import useResource from '../../lib/useResource';
import ResourceError from '../common/ResourceError';
import { createPortal } from 'react-dom';
import React, { useCallback, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { Landmark, Plus, RefreshCw, Plug, Trash2, Pencil, X, CheckCircle2, AlertTriangle, Link2, Loader2, ArrowUpRight, ArrowDownLeft, Power, BookOpen } from 'lucide-react';
import AppSelect from '../AppSelect';
import { confirmDialog } from '../ConfirmHost';

const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const when = (d) => (d ? new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
const AUTH_LABELS = { bearer: 'Bearer Token', api_key: 'API Key (custom header)', basic: 'Basic Auth', oauth: 'OAuth 2.0' };
const label = 'block text-xs font-bold text-slate-700 dark:text-surface-300 mb-1';

function Toggle({ checked, onChange, title, hint }) {
  return (
    <label className="flex items-start gap-3 cursor-pointer">
      <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)}
        className={`mt-0.5 w-10 h-6 rounded-full transition-colors shrink-0 relative ${checked ? 'bg-brand-500' : 'bg-surface-300 dark:bg-surface-700'}`}>
        <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all ${checked ? 'left-[18px]' : 'left-0.5'}`} />
      </button>
      <span><span className="block text-sm font-semibold text-slate-800 dark:text-surface-100">{title}</span>{hint && <span className="block text-xs text-slate-500 dark:text-surface-400">{hint}</span>}</span>
    </label>
  );
}

function StatusPill({ i }) {
  if (!i.isEnabled) return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-surface-100 text-surface-600 dark:bg-surface-800 dark:text-surface-400">Paused</span>;
  if (i.status === 'error') return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-300 border border-red-200 dark:border-red-500/30">Error</span>;
  if (i.status === 'active') return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30">Connected</span>;
  return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300 border border-amber-200 dark:border-amber-500/30">Not tested yet</span>;
}

function IntegrationModal({ meta, existing, onClose, onSaved, call }) {
  const editing = Boolean(existing);
  const [presetId, setPresetId] = useState(editing ? (existing.provider === 'custom_rest' ? 'custom' : existing.provider) : null);
  const preset = meta.presets.find((p) => p.id === presetId);
  const provider = editing ? existing.provider : preset?.provider;
  const def = provider ? meta.providers[provider] : null;
  const [form, setForm] = useState(() => {
    if (!editing) return { name: '', authType: 'bearer', allow_private: false, push_quotations: true, pull_quotations: true, pull_invoices: true };
    const f = { name: existing.name, authType: existing.authType, base_url: existing.baseUrl || '', org_id: existing.orgId || '', ...existing.config };
    Object.entries(existing.credentials || {}).forEach(([k, v]) => { if (!v.set || v.hint.startsWith('••')) return; f[k] = v.hint; });
    return f;
  });
  const [adv, setAdv] = useState(() => ({
    endpoints: JSON.stringify(existing?.config?.endpoints || def?.defaults?.endpoints || {}, null, 2),
    quotationMap: JSON.stringify(existing?.config?.quotationMap || def?.defaults?.quotationMap || {}, null, 2),
    invoiceMap: JSON.stringify(existing?.config?.invoiceMap || def?.defaults?.invoiceMap || {}, null, 2),
    pushBody: JSON.stringify(existing?.config?.pushBody || def?.defaults?.pushBody || {}, null, 2),
  }));
  const [showAdv, setShowAdv] = useState(false);
  const [saving, setSaving] = useState(false);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  const fields = useMemo(() => {
    if (!def) return [];
    return [...def.fields, ...(def.credFieldsByAuth?.[form.authType] || [])];
  }, [def, form.authType]);

  const pick = (p) => {
    setPresetId(p.id);
    const d = meta.providers[p.provider];
    setForm((f) => ({ ...f, name: !f.name || meta.presets.some((x) => x.label === f.name) ? p.label : f.name, ...Object.fromEntries((d.fields || []).filter((x) => x.default !== undefined).map((x) => [x.key, x.default])) }));
    setAdv({ endpoints: JSON.stringify(d.defaults?.endpoints || {}, null, 2), quotationMap: JSON.stringify(d.defaults?.quotationMap || {}, null, 2), invoiceMap: JSON.stringify(d.defaults?.invoiceMap || {}, null, 2), pushBody: JSON.stringify(d.defaults?.pushBody || {}, null, 2) });
  };

  const submit = async (e) => {
    e.preventDefault();
    const body = { provider, ...form };
    if (provider === 'custom_rest') {
      try { for (const k of ['endpoints', 'quotationMap', 'invoiceMap', 'pushBody']) body[k] = JSON.parse(adv[k] || '{}'); }
      catch { toast.error('The advanced settings are not valid JSON.'); setShowAdv(true); return; }
    }
    setSaving(true);
    try {
      const saved = await call(editing ? `/integrations/${existing.id}` : '/integrations', { method: editing ? 'PUT' : 'POST', body });
      toast.success(editing ? 'Integration updated.' : 'Integration saved. Testing the connection…');
      onSaved(saved, !editing);
    } catch (err) { toast.error(err.message); } finally { setSaving(false); }
  };

  const shell = (
    <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm" onMouseDown={onClose}>
      <form onSubmit={submit} onMouseDown={(e) => e.stopPropagation()} className="modal-glass w-full max-w-5xl rounded-2xl flex flex-col">
        <div className="flex items-center justify-between px-6 py-3.5 border-b border-surface-200 dark:border-surface-700">
          <h3 className="text-base font-bold text-slate-900 dark:text-surface-100 flex items-center gap-2"><Plug className="w-5 h-5 text-brand-500" />{editing ? 'Edit Application Integration' : 'Add Application Integration'}</h3>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-surface-100 dark:hover:bg-surface-800 cursor-pointer"><X className="w-4 h-4" /></button>
        </div>

        {showAdv ? (
          <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-4">
            {[['endpoints', 'Endpoints (paths, methods, list/id paths)'], ['quotationMap', 'Quotation field mapping'], ['invoiceMap', 'Invoice field mapping'], ['pushBody', 'Body sent when posting a quotation ({{placeholders}})']].map(([k, t]) => (
              <div key={k}><label className={label}>{t}</label>
                <textarea rows={9} spellCheck={false} className="input-field w-full font-mono text-xs resize-none" value={adv[k]} onChange={(e) => setAdv((a) => ({ ...a, [k]: e.target.value }))} /></div>
            ))}
          </div>
        ) : (
          <div className={`p-6 grid gap-6 ${editing ? '' : 'lg:grid-cols-[250px_1fr]'}`}>
            {!editing && (
              <div>
                <span className={label}>Choose your finance application</span>
                <div className="grid grid-cols-2 lg:grid-cols-1 gap-1.5">
                  {meta.presets.map((p) => (
                    <button type="button" key={p.id} onClick={() => pick(p)}
                      className={`text-left px-3 py-2 rounded-xl border transition cursor-pointer ${presetId === p.id ? 'border-brand-500 bg-brand-50 dark:bg-brand-500/10' : 'border-surface-200 dark:border-surface-700 hover:border-brand-300'}`}>
                      <span className="block text-sm font-bold text-slate-900 dark:text-surface-100 leading-tight">{p.label}</span>
                      <span className="block text-[11px] text-slate-500 dark:text-surface-400">{p.auth}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="space-y-4 min-w-0">
              {!def && <div className="h-full min-h-[200px] flex items-center justify-center text-sm text-slate-500 dark:text-surface-400">Pick an application on the left to continue.</div>}
              {preset?.note && <p className="text-xs text-amber-700 dark:text-amber-300 flex gap-1.5"><AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />{preset.note}</p>}
              {def && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className={label}>Integration Name</label>
                      <input className="input-field w-full" required value={form.name || ''} onChange={(e) => set('name', e.target.value)} placeholder="e.g. Marslab Books" />
                    </div>
                    {provider === 'custom_rest' && (
                      <div>
                        <label className={label}>Authentication Method</label>
                        <AppSelect value={form.authType} onChange={(e) => set('authType', e.target.value)} size="md">
                          {def.authTypes.map((a) => <option key={a} value={a}>{AUTH_LABELS[a] || a}</option>)}
                        </AppSelect>
                      </div>
                    )}
                    {fields.map((fd) => {
                      const stored = editing && existing.credentials?.[fd.key]?.set && fd.where === 'cred';
                      return (
                        <div key={fd.key} className={fd.key === 'base_url' || fd.key === 'token_url' ? 'sm:col-span-2' : ''}>
                          <label className={label}>{fd.label}{fd.required && !stored ? ' *' : ''}</label>
                          {fd.type === 'select' ? (
                            <AppSelect value={form[fd.key] ?? fd.default ?? ''} onChange={(e) => set(fd.key, e.target.value)} size="md">
                              {fd.options.map((o) => <option key={o} value={o}>{o}</option>)}
                            </AppSelect>
                          ) : (
                            <input className="input-field w-full" type={fd.type === 'password' ? 'password' : 'text'} autoComplete="off"
                              required={fd.required && !stored} value={form[fd.key] ?? ''} placeholder={stored ? `${existing.credentials[fd.key].hint} (blank = keep)` : fd.placeholder || ''}
                              onChange={(e) => set(fd.key, e.target.value)} />
                          )}
                          {fd.help && <p className="text-[11px] text-slate-500 dark:text-surface-400 mt-1">{fd.help}</p>}
                        </div>
                      );
                    })}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 p-4 rounded-xl bg-surface-50 dark:bg-surface-800/50 border border-surface-200 dark:border-surface-700">
                    <Toggle checked={form.push_quotations !== false} onChange={(v) => set('push_quotations', v)} title="Post quotations from RMT" hint="Sent quotations are created in this application." />
                    <Toggle checked={form.pull_quotations !== false} onChange={(v) => set('pull_quotations', v)} title="Pull its quotations" hint="They appear on the RMT Quotations page." />
                    <Toggle checked={form.pull_invoices !== false} onChange={(v) => set('pull_invoices', v)} title="Read invoices & payments" hint="Matched by quotation number. RMT never creates invoices." />
                    <Toggle checked={Boolean(form.allow_private)} onChange={(v) => set('allow_private', v)} title="On-premise / private network" hint="Only if the application runs inside your network." />
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        <div className="flex items-center justify-between gap-3 px-6 py-3.5 border-t border-surface-200 dark:border-surface-700">
          {provider === 'custom_rest' ? (
            <button type="button" onClick={() => setShowAdv((v) => !v)} className="text-xs font-bold text-brand-600 dark:text-brand-400 cursor-pointer">{showAdv ? '← Back to connection details' : 'Advanced endpoints & field mapping →'}</button>
          ) : <span />}
          <div className="flex gap-3">
            <button type="button" onClick={onClose} className="btn-secondary px-4 py-2 text-sm cursor-pointer">Cancel</button>
            <button type="submit" disabled={!def || saving} className="px-5 py-2 rounded-xl text-sm font-bold bg-brand-500 hover:bg-brand-600 disabled:opacity-50 text-white cursor-pointer flex items-center gap-2">
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}{editing ? 'Save changes' : 'Save & Activate'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
  return createPortal(shell, document.body);
}

export default function FinanceIntegrationsTab({ token, onOpenManual }) {
  const [filter, setFilter] = useState('all');
  const [modal, setModal] = useState(null);   // null | 'new' | integration
  const [busy, setBusy] = useState({});

  const call = useCallback(async (path, { method = 'GET', body, signal } = {}) => {
    const res = await fetch(`/api/finance${path}`, { method, signal, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Request failed.');
    return data;
  }, [token]);

  const getMeta = useCallback((signal) => call('/providers', { signal }), [call]);
  const { data: meta, error: metaError, reload: retryMeta } = useResource(getMeta);
  const getData = useCallback(async (signal) => {
    const [items, summary, invoices, logs] = await Promise.all([
      call('/integrations', { signal }), call('/summary', { signal }),
      call(`/invoices${filter !== 'all' ? `?filter=${filter}` : ''}`, { signal }), call('/logs', { signal }),
    ]);
    return { items, summary, invoices, logs };
  }, [call, filter]);
  const { data, loading, error, reload } = useResource(getData);
  const { items = [], summary, invoices = [], logs = [] } = data ?? {};

  const run = async (id, kind, fn) => {
    setBusy((b) => ({ ...b, [id + kind]: true }));
    try { await fn(); } catch (e) { toast.error(e.message); } finally { setBusy((b) => ({ ...b, [id + kind]: false })); }
  };

  const test = (i) => run(i.id, 'test', async () => {
    const r = await call(`/integrations/${i.id}/test`, { method: 'POST' });
    r.ok ? toast.success(r.message || 'Connection works.') : toast.error(r.message || 'Connection failed.');
    reload();
  });
  const sync = (i) => run(i.id, 'sync', async () => {
    const r = await call(`/integrations/${i.id}/sync`, { method: 'POST' });
    if (r.skipped) toast(r.message);
    else if (r.errors?.length) toast.error(r.errors[0]);
    else toast.success(`Synced: ${r.invoicesSeen} invoice(s) read, ${r.renewalsUpdated} renewal(s) updated, ${r.quotationsImported} quotation(s) imported.`);
    reload();
  });
  const toggle = (i) => run(i.id, 'pw', async () => { await call(`/integrations/${i.id}`, { method: 'PUT', body: { name: i.name, isEnabled: !i.isEnabled } }); reload(); });
  const remove = async (i) => {
    if (!(await confirmDialog({ title: `Remove ${i.name}?`, message: 'RMT stops syncing with this application. Quotations and invoice data already in RMT are kept.', confirmText: 'Remove', tone: 'danger' }))) return;
    run(i.id, 'rm', async () => { await call(`/integrations/${i.id}`, { method: 'DELETE' }); toast.success('Integration removed.'); reload(); });
  };
  const [linking, setLinking] = useState(null);
  const [linkQn, setLinkQn] = useState('');
  const submitLink = async (e) => {
    e.preventDefault();
    try { const r = await call(`/invoices/${linking.id}/link`, { method: 'POST', body: { quotationNumber: linkQn.trim() } }); toast.success(`Linked. ${r.renewalsUpdated} renewal(s) updated.`); setLinking(null); setLinkQn(''); reload(); } catch (err) { toast.error(err.message); }
  };
  const link = (inv) => { setLinking(inv); setLinkQn(''); };

  if (metaError || error) return <ResourceError error={metaError || error} onRetry={metaError ? retryMeta : reload} />;
  if (!meta || (loading && !data)) return <div className="py-16 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-brand-500" /></div>;

  const kpi = [
    ['Invoiced', inr(summary?.invoiced), 'text-slate-900 dark:text-surface-100'],
    ['Paid', inr(summary?.paid), 'text-emerald-600 dark:text-emerald-400'],
    ['Outstanding', inr(summary?.outstanding), 'text-amber-600 dark:text-amber-400'],
    ['Unmatched invoices', summary?.unmatched ?? 0, summary?.unmatched ? 'text-red-600 dark:text-red-400' : 'text-slate-900 dark:text-surface-100'],
  ];

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-surface-900 rounded-3xl p-6 border border-surface-200 dark:border-surface-800 shadow-sm space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-surface-100 flex items-center gap-2"><Landmark className="w-5 h-5 text-brand-500" />Finance &amp; Accounting Applications</h3>
            <p className="text-xs text-slate-600 dark:text-surface-400 mt-1 max-w-2xl">Quotations flow both ways. Invoices are created in your finance tool, never in RMT; RMT reads their amounts and payments through the quotation number.</p>
          </div>
          <div className="flex gap-2 self-start">
            <button onClick={onOpenManual} className="btn-secondary px-3 py-2 text-xs font-bold cursor-pointer flex items-center gap-1.5"><BookOpen className="w-4 h-4" />Connection manual</button>
            <button onClick={() => setModal('new')} className="px-4 py-2 rounded-xl text-xs font-bold bg-brand-500 hover:bg-brand-600 text-white cursor-pointer flex items-center gap-1.5 shadow-md shadow-brand-500/20"><Plus className="w-4 h-4" />Add Application</button>
          </div>
        </div>

        {items.length === 0 ? (
          <div className="text-center py-10 border border-dashed border-surface-300 dark:border-surface-700 rounded-2xl">
            <Plug className="w-8 h-8 mx-auto text-surface-400" />
            <p className="mt-2 text-sm font-semibold text-slate-800 dark:text-surface-100">No finance application connected yet</p>
            <p className="text-xs text-slate-500 dark:text-surface-400">Zoho Books, QuickBooks, Xero, ERPNext, Tally, SAP or any tool with an API.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {items.map((i) => (
              <div key={i.id} className="p-4 rounded-2xl border border-surface-200 dark:border-surface-700 bg-surface-50/60 dark:bg-surface-800/40 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-bold text-sm text-slate-900 dark:text-surface-100 truncate">{i.name}</p>
                    <p className="text-[11px] text-slate-500 dark:text-surface-400">{i.providerLabel}{i.baseUrl ? ` · ${i.baseUrl}` : ''}</p>
                  </div>
                  <StatusPill i={i} />
                </div>
                <p className="text-[11px] text-slate-500 dark:text-surface-400">Last sync: {when(i.lastSyncAt)}</p>
                {i.lastError && <p className="text-[11px] text-red-600 dark:text-red-400 flex gap-1.5"><AlertTriangle className="w-3.5 h-3.5 shrink-0" />{i.lastError}</p>}
                <div className="flex flex-wrap gap-2">
                  <button disabled={busy[i.id + 'test']} onClick={() => test(i)} className="btn-secondary px-3 py-1.5 text-xs font-bold cursor-pointer flex items-center gap-1.5">{busy[i.id + 'test'] ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}Test connection</button>
                  <button disabled={busy[i.id + 'sync'] || !i.isEnabled} onClick={() => sync(i)} className="px-3 py-1.5 rounded-xl text-xs font-bold bg-brand-500 hover:bg-brand-600 disabled:opacity-50 text-white cursor-pointer flex items-center gap-1.5">{busy[i.id + 'sync'] ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}Sync now</button>
                  <button onClick={() => setModal(i)} className="btn-secondary px-3 py-1.5 text-xs font-bold cursor-pointer flex items-center gap-1.5"><Pencil className="w-3.5 h-3.5" />Edit</button>
                  <button onClick={() => toggle(i)} className="btn-secondary px-3 py-1.5 text-xs font-bold cursor-pointer flex items-center gap-1.5"><Power className="w-3.5 h-3.5" />{i.isEnabled ? 'Pause' : 'Resume'}</button>
                  <button onClick={() => remove(i)} className="px-3 py-1.5 rounded-xl text-xs font-bold text-red-600 hover:bg-red-50 dark:hover:bg-red-500/10 cursor-pointer flex items-center gap-1.5"><Trash2 className="w-3.5 h-3.5" />Remove</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {kpi.map(([t, v, c]) => (
          <div key={t} className="bg-white dark:bg-surface-900 rounded-2xl p-4 border border-surface-200 dark:border-surface-800 shadow-sm">
            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-surface-400">{t}</p>
            <p className={`text-xl font-extrabold mt-1 ${c}`}>{v}</p>
          </div>
        ))}
      </div>

      <div className="bg-white dark:bg-surface-900 rounded-3xl p-6 border border-surface-200 dark:border-surface-800 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-bold text-slate-900 dark:text-surface-100">Invoices read from your finance tool</h3>
          <div className="w-44"><AppSelect value={filter} onChange={(e) => setFilter(e.target.value)} size="sm">
            <option value="all">All invoices</option><option value="outstanding">Outstanding</option><option value="paid">Fully paid</option><option value="unmatched">Unmatched</option>
          </AppSelect></div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead><tr className="text-left text-slate-500 dark:text-surface-400 border-b border-surface-200 dark:border-surface-700">
              {['Invoice', 'Quotation', 'Client', 'Issued', 'Total', 'Paid', 'Balance', 'Status', ''].map((h) => <th key={h} className="py-2 pr-3 font-bold whitespace-nowrap">{h}</th>)}
            </tr></thead>
            <tbody>
              {invoices.length === 0 && <tr><td colSpan={9} className="py-8 text-center text-slate-500 dark:text-surface-400">No invoices yet. They appear after the first sync.</td></tr>}
              {invoices.map((v) => (
                <tr key={v.id} className="border-b border-surface-100 dark:border-surface-800">
                  <td className="py-2 pr-3 font-semibold text-slate-900 dark:text-surface-100 whitespace-nowrap">{v.invoice_number || '—'}</td>
                  <td className="py-2 pr-3 whitespace-nowrap">{v.quotation_number ? <span className="font-mono text-brand-600 dark:text-brand-400">{v.quotation_number}</span> : <button onClick={() => link(v)} className="text-red-600 dark:text-red-400 font-bold flex items-center gap-1 cursor-pointer"><Link2 className="w-3 h-3" />Link</button>}</td>
                  <td className="py-2 pr-3 max-w-[180px] truncate">{v.client_name || '—'}</td>
                  <td className="py-2 pr-3 whitespace-nowrap">{v.issue_date ? new Date(v.issue_date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'}</td>
                  <td className="py-2 pr-3 whitespace-nowrap">{inr(v.total)}</td>
                  <td className="py-2 pr-3 whitespace-nowrap text-emerald-600 dark:text-emerald-400">{inr(v.paid)}</td>
                  <td className="py-2 pr-3 whitespace-nowrap font-semibold">{inr(v.balance)}</td>
                  <td className="py-2 pr-3 capitalize whitespace-nowrap">{String(v.status).replace('_', ' ')}</td>
                  <td className="py-2 text-slate-400 whitespace-nowrap">{v.integration}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="bg-white dark:bg-surface-900 rounded-3xl p-6 border border-surface-200 dark:border-surface-800 shadow-sm space-y-3">
        <h3 className="text-sm font-bold text-slate-900 dark:text-surface-100">Sync log</h3>
        <div className="max-h-72 overflow-y-auto divide-y divide-surface-100 dark:divide-surface-800">
          {logs.length === 0 && <p className="py-6 text-center text-xs text-slate-500 dark:text-surface-400">Nothing synced yet.</p>}
          {logs.map((l) => (
            <div key={l.id} className="py-2 flex items-start gap-2 text-xs">
              {l.direction === 'push' ? <ArrowUpRight className="w-4 h-4 text-indigo-500 shrink-0" /> : l.direction === 'pull' ? <ArrowDownLeft className="w-4 h-4 text-sky-500 shrink-0" /> : <Plug className="w-4 h-4 text-slate-400 shrink-0" />}
              <div className="min-w-0 flex-1">
                <p className="text-slate-800 dark:text-surface-100"><span className="font-bold capitalize">{l.direction} {l.entity}</span>{l.local_ref ? ` · ${l.local_ref}` : ''}{l.remote_ref ? ` ↔ ${l.remote_ref}` : ''}</p>
                {l.message && <p className={l.status === 'error' ? 'text-red-600 dark:text-red-400' : 'text-slate-500 dark:text-surface-400'}>{l.message}</p>}
              </div>
              <span className="text-slate-400 whitespace-nowrap">{l.integration} · {when(l.created_at)}</span>
            </div>
          ))}
        </div>
      </div>

      {linking && createPortal(
        <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm">
          <form onSubmit={submitLink} className="modal-glass w-full max-w-sm rounded-2xl p-6 space-y-4">
            <h3 className="text-base font-bold text-slate-900 dark:text-surface-100">Link invoice {linking.invoice_number}</h3>
            <div><label className={label}>Quotation number</label>
              <input autoFocus required className="input-field w-full font-mono" placeholder="QT-2026-0007" value={linkQn} onChange={(e) => setLinkQn(e.target.value)} /></div>
            <div className="flex justify-end gap-3">
              <button type="button" onClick={() => setLinking(null)} className="btn-secondary px-4 py-2 text-sm cursor-pointer">Cancel</button>
              <button type="submit" className="px-5 py-2 rounded-xl text-sm font-bold bg-brand-500 hover:bg-brand-600 text-white cursor-pointer">Link</button>
            </div>
          </form>
        </div>, document.body)}

      {modal && (
        <IntegrationModal meta={meta} existing={modal === 'new' ? null : modal} call={call} onClose={() => setModal(null)}
          onSaved={async (saved, isNew) => { setModal(null); await reload(); if (isNew) { try { const r = await call(`/integrations/${saved.id}/test`, { method: 'POST' }); r.ok ? toast.success(r.message || 'Connection works.') : toast.error(`Saved, but the connection test failed: ${r.message}`); reload(); } catch (e) { toast.error(e.message); } } }} />
      )}
    </div>
  );
}
