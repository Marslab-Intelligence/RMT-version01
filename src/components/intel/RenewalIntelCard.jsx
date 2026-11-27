import React, { useEffect, useState, useCallback } from 'react';
import toast from 'react-hot-toast';
import { Radar, ShieldAlert, CheckCircle2, Clock, UserCog, X, ChevronDown, ChevronUp, Loader2, Lightbulb } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import GlassDatePicker from '../GlassDatePicker';
import AppSelect from '../AppSelect';
import { useIntelApi, RiskRing, Sparkline, TierChip, SEVERITY, PRIORITY, OWNER_ROLE, STATUS_LABEL, dueLabel } from './intelUi';

const inputCls = 'text-xs rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 px-2 py-1.5 focus:outline-none focus:ring-2 focus:ring-brand-400';

export default function RenewalIntelCard({ renewalId }) {
  const api = useIntelApi();
  const { user } = useAuth();
  const isAdmin = user?.role === 'super_admin' || user?.role === 'dept_admin';
  const [d, setD] = useState(null);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(null);       // factor key being expanded
  const [panel, setPanel] = useState(null);     // 'done' | 'postpone' | 'dismiss' | 'reassign'
  const [note, setNote] = useState('');
  const [date, setDate] = useState('');
  const [assignee, setAssignee] = useState('');
  const [people, setPeople] = useState([]);
  const [review, setReview] = useState(null);   // { id, status }
  const [showHistory, setShowHistory] = useState(false);

  const load = useCallback(async () => { try { setD(await api(`/renewals/${renewalId}/intelligence`)); setErr(null); } catch (e) { setErr(e.message); } }, [api, renewalId]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (isAdmin) api('/intel/assignees').then(setPeople).catch(() => {}); }, [api, isAdmin]);

  const run = async (fn, ok) => { setBusy(true); try { const r = await fn(); if (r) setD(r); if (ok) toast.success(ok); setPanel(null); setNote(''); setReview(null); } catch (e) { toast.error(e.message); } finally { setBusy(false); } };
  const complete = () => run(() => api(`/renewals/${renewalId}/action-history`, { method: 'POST', json: { note } }), 'Action completed — next step updated.');
  const putAction = (body, ok) => run(() => api(`/renewals/${renewalId}/next-action`, { method: 'PUT', json: body }), ok);
  const setAnomaly = (id, status) => run(async () => { await api(`/anomalies/${id}/status`, { method: 'PUT', json: { status, notes: note } }); return await api(`/renewals/${renewalId}/intelligence`); }, 'Review saved.');

  if (err) return null;
  if (!d) return <div className="card p-6 flex items-center gap-2 text-sm text-slate-500"><Loader2 className="w-4 h-4 animate-spin" /> Analysing this renewal…</div>;
  const { risk, history, anomalies, nextAction: na, actionHistory } = d;
  const active = anomalies.filter(a => ['open', 'needs_review'].includes(a.status));
  const reviewed = anomalies.filter(a => !['open', 'needs_review'].includes(a.status));
  const due = na ? dueLabel(na.due_date) : null;

  return (
    <div className="card p-6 space-y-5" data-testid="renewal-intel">
      <div className="flex items-center gap-2 border-b border-surface-150 dark:border-surface-700 pb-2">
        <Radar className="w-4 h-4 text-brand-500" />
        <h2 className="text-base font-bold text-surface-900 dark:text-white">Renewal Intelligence</h2>
        <span className="ml-auto text-[10px] text-slate-400">Updated {risk ? new Date(risk.computedAt).toLocaleString('en-IN') : '—'}</span>
      </div>

      {risk && (
        <div className="grid lg:grid-cols-[auto_1fr_220px] gap-6 items-start">
          <RiskRing score={risk.score} tier={risk.tier} />
          <div className="min-w-0">
            <p className="text-sm text-slate-700 dark:text-slate-200 leading-snug">{risk.summary}</p>
            {risk.overrides?.length > 0 && <p className="text-[11px] text-amber-600 mt-1">{risk.overrides.join(' ')}</p>}
            {risk.tier !== 'closed' && (
              <ul className="mt-3 space-y-1">
                {risk.top.map(f => (
                  <li key={f.key} className="text-xs">
                    <button onClick={() => setOpen(open === f.key ? null : f.key)} className="w-full text-left rounded-lg px-1.5 py-1.5 -mx-1.5 transition-colors hover:bg-slate-50 dark:hover:bg-white/5">
                      <div className="flex items-center gap-2.5">
                        <span className="font-semibold text-slate-700 dark:text-slate-200 w-36 flex-shrink-0 truncate">{f.label}</span>
                        <div className="flex-1 h-2 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden"><div className="h-full rounded-full bg-gradient-to-r from-amber-400 to-rose-500" style={{ width: `${f.score}%` }} /></div>
                        <span className="w-8 text-right tabular-nums font-semibold text-slate-600 dark:text-slate-300">{f.score}</span>
                        {open === f.key ? <ChevronUp className="w-3 h-3 text-slate-400 flex-shrink-0" /> : <ChevronDown className="w-3 h-3 text-slate-400 flex-shrink-0" />}
                      </div>
                      <p className="text-slate-500 dark:text-slate-400 ml-0 mt-1">{f.value}</p>
                    </button>
                    {open === f.key && <div className="mt-1 ml-0 rounded-lg bg-slate-50 dark:bg-white/5 p-2.5 text-slate-600 dark:text-slate-300 space-y-1.5"><p>{f.why}</p><p className="flex items-start gap-1 text-brand-700 dark:text-brand-300"><Lightbulb className="w-3 h-3 mt-0.5 flex-shrink-0" />{f.action}</p><p className="text-[10px] text-slate-400">Weight {f.weight}% · adds {f.contribution} points to the score</p></div>}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="rounded-xl border border-surface-150 dark:border-surface-700 bg-slate-50/60 dark:bg-white/[0.03] p-3">
            <p className="text-[11px] font-semibold text-slate-500 mb-1.5">Risk over time</p>
            <Sparkline points={history} />
          </div>
        </div>
      )}

      {/* next best action */}
      <div className="rounded-xl border border-brand-200/70 dark:border-brand-500/25 bg-brand-50/50 dark:bg-brand-500/10 p-4 shadow-xs">
        <p className="text-[11px] font-bold uppercase tracking-wide text-brand-700 dark:text-brand-300 mb-1.5">Next best action</p>
        {na ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">{na.title}</h3>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${PRIORITY[na.priority].chip}`}>{PRIORITY[na.priority].label}</span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">{na.reason}</p>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs mt-2 text-slate-600 dark:text-slate-300">
              <span className="flex items-center gap-1"><UserCog className="w-3.5 h-3.5" /> {na.owner_name || OWNER_ROLE[na.owner_role]} <span className="text-slate-400">({OWNER_ROLE[na.owner_role]})</span></span>
              <span className={`flex items-center gap-1 ${due.tone}`}><Clock className="w-3.5 h-3.5" /> {due.text}</span>
            </div>
            {!panel && (
              <div className="flex flex-wrap gap-2 mt-3">
                <button disabled={busy} onClick={() => setPanel('done')} className="btn-primary text-xs py-1.5 px-3 flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5" /> Mark done</button>
                <button onClick={() => { setPanel('postpone'); setDate(String(na.due_date).slice(0, 10)); }} className="btn-secondary text-xs py-1.5 px-3">Postpone</button>
                {isAdmin && <button onClick={() => setPanel('reassign')} className="btn-secondary text-xs py-1.5 px-3">Reassign</button>}
                <button onClick={() => setPanel('dismiss')} className="text-xs text-slate-500 hover:text-rose-500 px-2">Not relevant</button>
              </div>
            )}
            {panel && (
              <div className="mt-3 flex flex-wrap items-end gap-2">
                {(panel === 'done' || panel === 'dismiss') && <input className={`${inputCls} flex-1 min-w-[200px]`} placeholder={panel === 'done' ? 'What happened? (optional note)' : 'Why is it not relevant? (optional)'} value={note} onChange={e => setNote(e.target.value)} />}
                {panel === 'postpone' && <GlassDatePicker size="sm" outputFormat="YYYY-MM-DD" value={date} onChange={(e, val) => setDate(val !== undefined ? val : e.target.value)} />}
                {panel === 'reassign' && <AppSelect value={assignee} onChange={e => setAssignee(e.target.value)} size="sm"><option value="">Choose a person…</option>{people.map(p => <option key={p.id} value={p.id}>{p.full_name}</option>)}</AppSelect>}
                <button disabled={busy || (panel === 'reassign' && !assignee)} onClick={() => panel === 'done' ? complete() : panel === 'dismiss' ? putAction({ op: 'dismiss', note }, 'Dismissed.') : panel === 'postpone' ? putAction({ op: 'postpone', due_date: date }, 'Postponed.') : putAction({ op: 'reassign', owner_user_id: assignee }, 'Reassigned.')} className="btn-primary text-xs py-1.5 px-3">{busy ? 'Saving…' : 'Confirm'}</button>
                <button onClick={() => setPanel(null)} className="text-xs text-slate-500 px-1">Cancel</button>
              </div>
            )}
          </>
        ) : <p className="text-xs text-slate-600 dark:text-slate-300">{risk?.tier === 'closed' ? 'This renewal is closed — nothing to do.' : 'No action is pending. The next recommendation appears after the next update.'}</p>}
        {actionHistory.length > 0 && (
          <div className="mt-3 border-t border-brand-200/50 dark:border-white/10 pt-2">
            <button onClick={() => setShowHistory(s => !s)} className="text-[11px] text-slate-500 flex items-center gap-1">{showHistory ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />} {actionHistory.length} earlier action{actionHistory.length === 1 ? '' : 's'}</button>
            {showHistory && <ul className="mt-1 space-y-0.5 text-[11px] text-slate-500">{actionHistory.map(a => <li key={a.id}>{a.status === 'done' ? '✓' : '–'} {a.title} <span className="text-slate-400">({a.status}{a.completed_at ? `, ${new Date(a.completed_at).toLocaleDateString('en-IN')}` : ''})</span>{a.completion_note ? ` — ${a.completion_note}` : ''}</li>)}</ul>}
          </div>
        )}
      </div>

      {/* anomalies */}
      <div>
        <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-2 flex items-center gap-1.5"><ShieldAlert className="w-3.5 h-3.5" /> Anomalies {active.length > 0 && <span className="px-1.5 rounded-full bg-rose-100 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300">{active.length}</span>}</p>
        {active.length === 0 && <p className="text-xs text-slate-500">Nothing unusual detected for this renewal.</p>}
        <ul className="space-y-2">
          {active.map(a => (
            <li key={a.id} className="rounded-xl border border-slate-200 dark:border-white/10 p-3 text-xs">
              <div className="flex flex-wrap items-center gap-2"><span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${SEVERITY[a.severity].chip}`}>{SEVERITY[a.severity].label}</span><b className="text-slate-800 dark:text-slate-100">{a.title}</b>{a.status === 'needs_review' && <span className="text-[10px] text-amber-600">Escalated</span>}</div>
              <p className="text-slate-500 mt-1">{a.recommendation}</p>
              {a.details?.previous !== undefined && <p className="text-slate-500 mt-1">Before: ₹{Number(a.details.previous).toLocaleString('en-IN')} → Now: ₹{Number(a.details.current).toLocaleString('en-IN')} ({a.details.changePct > 0 ? '+' : ''}{a.details.changePct}%)</p>}
              {a.details?.matches && <p className="text-slate-500 mt-1">Also: {a.details.matches.map(m => m.unique_id).join(', ')}</p>}
              {a.details?.issues && <p className="text-slate-500 mt-1">{a.details.issues.join(' · ')}</p>}
              {review?.id === a.id ? (
                <div className="mt-2 flex flex-wrap gap-2 items-center"><input className={`${inputCls} flex-1 min-w-[180px]`} placeholder="Investigation note (optional)" value={note} onChange={e => setNote(e.target.value)} /><button disabled={busy} onClick={() => setAnomaly(a.id, review.status)} className="btn-primary text-xs py-1 px-3">Save as “{STATUS_LABEL[review.status]}”</button><button onClick={() => setReview(null)} className="text-slate-400"><X className="w-3.5 h-3.5" /></button></div>
              ) : (
                <div className="flex flex-wrap gap-2 mt-2"><button onClick={() => setReview({ id: a.id, status: 'approved' })} className="btn-secondary text-[11px] py-1 px-2.5">Reviewed – approved</button><button onClick={() => setReview({ id: a.id, status: 'action_taken' })} className="btn-secondary text-[11px] py-1 px-2.5">Reviewed – action taken</button>{a.status !== 'needs_review' && <button onClick={() => setReview({ id: a.id, status: 'needs_review' })} className="btn-secondary text-[11px] py-1 px-2.5">Needs review</button>}</div>
              )}
            </li>
          ))}
        </ul>
        {reviewed.length > 0 && <ul className="mt-2 space-y-0.5 text-[11px] text-slate-400">{reviewed.map(a => <li key={a.id}>✓ {a.title} — {STATUS_LABEL[a.status]}{a.notes ? `: ${a.notes}` : ''}</li>)}</ul>}
      </div>
    </div>
  );
}
