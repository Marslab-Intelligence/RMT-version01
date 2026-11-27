import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { Workflow, Pencil, CheckCircle2, Clock, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useDomain } from '../../context/DomainContext';
import CustomDetails, { saveDomainDetails, useDomainDetails } from './CustomDetails';
import AppSelect from '../AppSelect';

const KIND_TONE = { open: 'bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-200', engaged: 'bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300', quote: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300', approval: 'bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300', won: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300', lost: 'bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300', cancelled: 'bg-slate-200 text-slate-600 dark:bg-white/10 dark:text-slate-300' };
const inputCls = 'text-xs rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 px-2 py-1.5 focus:outline-none focus:ring-2 focus:ring-brand-400';

export default function DomainCard({ renewalId, onChanged }) {
  const { token, user } = useAuth();
  const { config, terms, refresh } = useDomain();
  const [st, setSt] = useDomainDetails(renewalId);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(null);
  const [moving, setMoving] = useState(null);   // stage being confirmed
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const isApprover = user?.role === 'super_admin' || user?.role === 'dept_admin';

  const reload = async () => { const r = await fetch(`/api/domain/renewals/${renewalId}`, { headers: { Authorization: `Bearer ${token}` } }); if (r.ok) { const d = await r.json(); setSt(s => ({ ...s, stage: d.stage, stages: d.stages, pendingApproval: d.pendingApproval, closureReasons: d.closureReasons, ext: d.ext, value: { renewal_type_id: d.ext?.renewal_type_id || '', pricing_model: d.ext?.pricing_model || '', currency: d.ext?.currency || '', tax_percent: d.ext?.tax_percent ?? '', discount_percent: d.ext?.discount_percent ?? '', custom: d.ext?.data || {} } })); } onChanged?.(); };
  const call = async (path, body, ok) => { setBusy(true); try { const r = await fetch(`/api/domain${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body) }); const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || 'Failed'); if (d.pending) toast(`Needs approval: ${d.rule}`, { icon: '⏳' }); else if (ok) toast.success(ok); await reload(); setMoving(null); setReason(''); setNote(''); } catch (e) { toast.error(e.message); } finally { setBusy(false); } };
  const saveDetails = async () => { setBusy(true); try { await saveDomainDetails(token, renewalId, draft); toast.success('Details saved.'); setEditing(false); await reload(); } catch (e) { toast.error(e.message); } finally { setBusy(false); } };

  if (!config || st.loading) return null;
  const v = st.value;
  const type = config.types.find(t => String(t.id) === String(v.renewal_type_id));
  const fields = config.fields.filter(f => f.active);
  const shown = fields.filter(f => v.custom?.[f.key] !== undefined && v.custom?.[f.key] !== '');
  const stages = st.stages.filter(s => !['lost', 'cancelled'].includes(s.kind));
  const idx = stages.findIndex(s => s.key === st.stage?.key);
  const reasons = (st.closureReasons || []).filter(r => moving && r.kind === moving.kind);

  return (
    <div className="card p-6 space-y-4" data-testid="domain-card">
      <div className="flex items-center gap-2 border-b border-surface-150 dark:border-surface-700 pb-2">
        <Workflow className="w-4 h-4 text-brand-500" />
        <h2 className="text-base font-bold text-surface-900 dark:text-white">{terms.renewal} stage &amp; details</h2>
        {st.stage && <span className={`ml-auto px-2.5 py-0.5 rounded-full text-[11px] font-bold ${KIND_TONE[st.stage.kind]}`}>{st.stage.label}</span>}
      </div>

      {st.pendingApproval && (
        <div className="rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/25 p-3 text-xs">
          <p className="font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1.5"><Clock className="w-3.5 h-3.5" /> Waiting for approval — {st.pendingApproval.rule}</p>
          <p className="text-amber-700/80 dark:text-amber-300/80 mt-0.5">Requested {new Date(st.pendingApproval.created_at).toLocaleString('en-IN')}. The {terms.renewal.toLowerCase()} moves automatically once it is approved.</p>
          {isApprover && st.pendingApproval.requested_by !== user.id && <div className="flex gap-2 mt-2"><button disabled={busy} onClick={() => call(`/approvals/${st.pendingApproval.id}/decide`, { approve: true }, 'Approved.')} className="btn-primary text-xs py-1 px-3">Approve</button><button disabled={busy} onClick={() => call(`/approvals/${st.pendingApproval.id}/decide`, { approve: false, note: 'Rejected' }, 'Rejected.')} className="btn-secondary text-xs py-1 px-3">Reject</button></div>}
        </div>
      )}

      <div>
        <ol className="flex flex-wrap items-center gap-2">
          {stages.map((s, i) => (
            <li key={s.key}><button disabled={busy || s.key === st.stage?.key || !!st.pendingApproval} onClick={() => ['won', 'lost', 'cancelled'].includes(s.kind) ? setMoving(s) : call(`/renewals/${renewalId}/stage`, { to: s.key }, `Moved to ${s.label}.`)}
              className={`px-3 py-1.5 rounded-full text-[11px] font-semibold border transition-all ${s.key === st.stage?.key ? 'bg-brand-500 text-white border-brand-500 shadow-sm shadow-brand-500/30' : i < idx ? 'border-emerald-300 text-emerald-700 dark:text-emerald-300 bg-emerald-50/60 dark:bg-emerald-500/10' : 'border-slate-300 dark:border-white/15 text-slate-600 dark:text-slate-300 hover:border-brand-400'} disabled:cursor-default`}>{i < idx && <CheckCircle2 className="w-3 h-3 inline mr-1" />}{s.label}</button></li>
          ))}
          {st.stages.filter(s => ['lost', 'cancelled'].includes(s.kind)).map(s => (
            <li key={s.key}><button disabled={busy || s.key === st.stage?.key || !!st.pendingApproval} onClick={() => setMoving(s)} className={`px-3 py-1.5 rounded-full text-[11px] font-semibold border transition-all ${s.key === st.stage?.key ? 'bg-rose-500 text-white border-rose-500 shadow-sm shadow-rose-500/30' : 'border-rose-200 dark:border-rose-500/30 text-rose-600 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-500/10'}`}>{s.label}</button></li>
          ))}
        </ol>
        {moving && (
          <div className="mt-3 flex flex-wrap items-end gap-2 rounded-xl border border-slate-200 dark:border-white/10 p-3">
            <p className="text-xs font-semibold w-full text-slate-700 dark:text-slate-200">Move to “{moving.label}”</p>
            {reasons.length > 0 && <AppSelect value={reason} onChange={e => setReason(e.target.value)} size="sm"><option value="">{moving.kind === 'won' ? 'Outcome (optional)' : 'Reason (required)'}</option>{reasons.map(r => <option key={r.id} value={r.label}>{r.label}</option>)}</AppSelect>}
            <input className={`${inputCls} flex-1 min-w-[160px]`} placeholder="Note (optional)" value={note} onChange={e => setNote(e.target.value)} />
            <button disabled={busy || (moving.kind !== 'won' && reasons.length > 0 && !reason)} onClick={() => call(`/renewals/${renewalId}/stage`, { to: moving.key, closure_reason: reason || undefined, note }, `Moved to ${moving.label}.`)} className="btn-primary text-xs py-1.5 px-3">Confirm</button>
            <button onClick={() => setMoving(null)} className="text-slate-400"><X className="w-4 h-4" /></button>
          </div>
        )}
        {st.ext?.closure_reason && <p className="text-xs text-slate-500 mt-2">Closure reason: <b>{st.ext.closure_reason}</b></p>}
      </div>

      <div>
        <div className="flex items-center mb-2"><p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Type, pricing &amp; attributes</p>{!editing && <button onClick={() => { setDraft(v); setEditing(true); }} className="ml-auto text-xs text-brand-600 dark:text-brand-300 flex items-center gap-1 hover:underline"><Pencil className="w-3 h-3" /> Edit</button>}</div>
        {editing ? (
          <div><div className="grid grid-cols-1 md:grid-cols-2 gap-3"><CustomDetails value={draft} onChange={setDraft} compact /></div><div className="flex gap-2 mt-3"><button disabled={busy} onClick={saveDetails} className="btn-primary text-xs py-1.5 px-4">{busy ? 'Saving…' : 'Save'}</button><button onClick={() => setEditing(false)} className="btn-secondary text-xs py-1.5 px-3">Cancel</button></div></div>
        ) : (type || v.pricing_model || shown.length) ? (
          <dl className="grid grid-cols-2 md:grid-cols-3 gap-x-6 gap-y-3.5 text-xs">
            {type && <div><dt className="text-slate-500 text-[11px] uppercase tracking-wide mb-0.5">{terms.renewal} type</dt><dd className="font-semibold text-slate-800 dark:text-slate-100">{type.name}</dd></div>}
            {v.pricing_model && <div><dt className="text-slate-500 text-[11px] uppercase tracking-wide mb-0.5">Pricing model</dt><dd className="font-semibold text-slate-800 dark:text-slate-100">{config.pricingModels[v.pricing_model]}</dd></div>}
            {(v.currency || v.tax_percent !== '' || v.discount_percent !== '') && <div><dt className="text-slate-500 text-[11px] uppercase tracking-wide mb-0.5">Currency · tax · discount</dt><dd className="font-semibold text-slate-800 dark:text-slate-100">{v.currency || '—'} · {v.tax_percent !== '' && v.tax_percent !== null ? `${v.tax_percent}%` : '—'} · {v.discount_percent !== '' && v.discount_percent !== null ? `${v.discount_percent}%` : '—'}</dd></div>}
            {shown.map(f => <div key={f.key}><dt className="text-slate-500 text-[11px] uppercase tracking-wide mb-0.5">{f.label}</dt><dd className="font-semibold text-slate-800 dark:text-slate-100 break-words">{f.type === 'boolean' ? (v.custom[f.key] ? 'Yes' : 'No') : String(v.custom[f.key])}</dd></div>)}
          </dl>
        ) : <p className="text-xs text-slate-400 italic">No extra details recorded yet.</p>}
      </div>
    </div>
  );
}
