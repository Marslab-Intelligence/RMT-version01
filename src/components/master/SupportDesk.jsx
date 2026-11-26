import useVisiblePoll from '../../lib/useVisiblePoll';
import useResource from '../../lib/useResource';
import ResourceError from '../common/ResourceError';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import toast from 'react-hot-toast';
import { LifeBuoy, Search, X, Send, Loader2, UserCheck, Unlock, KeyRound, ShieldOff, UserPlus, Copy, Users, StickyNote, CheckCircle2, RefreshCw, Mail } from 'lucide-react';
import { confirmDialog } from '../ConfirmHost';
import AppSelect from '../AppSelect';

const STATUS = {
  open: ['Open', 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'],
  in_progress: ['In progress', 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30'],
  waiting_user: ['Waiting for user', 'bg-purple-500/15 text-purple-700 dark:text-purple-300 border-purple-500/30'],
  resolved: ['Resolved', 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'],
  closed: ['Closed', 'bg-zinc-500/15 text-zinc-600 dark:text-zinc-300 border-zinc-500/30'],
};
const PRIO = { urgent: 'bg-red-500 text-white', high: 'bg-orange-500/15 text-orange-700 dark:text-orange-300 border border-orange-500/30', normal: 'bg-zinc-500/10 text-zinc-600 dark:text-zinc-300 border border-zinc-500/20', low: 'bg-zinc-500/5 text-zinc-500 border border-zinc-500/10' };
const CAT = { sign_in: 'Sign-in', renewals: 'Renewals', quotations: 'Quotations', email_reminders: 'Email', billing: 'Billing', integrations: 'Integrations', reports: 'Reports', bug: 'Bug', other: 'Other' };
const when = (d) => new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const Pill = ({ s }) => <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border whitespace-nowrap ${STATUS[s]?.[1]}`}>{STATUS[s]?.[0] || s}</span>;
const inputCls = 'w-full px-3 py-2 rounded-xl text-sm bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-zinc-900 dark:text-zinc-100 outline-none focus:border-red-500/60';
const btn = 'px-3 py-1.5 rounded-xl text-xs font-semibold border transition cursor-pointer flex items-center gap-1.5 disabled:opacity-50';

function Drawer({ id, call, platformRole, onClose, onChanged }) {
  const [text, setText] = useState('');
  const [internal, setInternal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [temp, setTemp] = useState(null);
  const [newEmail, setNewEmail] = useState('');
  const endRef = useRef(null);
  const getTicket = useCallback((signal) => call(`/tickets/${id}`, 'GET', undefined, signal), [call, id]);
  const { data: d, error, reload: load } = useResource(getTicket);
  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }); }, [d?.messages?.length]);
  useEffect(() => { const k = (e) => e.key === 'Escape' && onClose(); document.addEventListener('keydown', k); return () => document.removeEventListener('keydown', k); }, [onClose]);

  const act = async (fn, ok) => { setBusy(true); try { const r = await fn(); if (ok) toast.success(typeof ok === 'function' ? ok(r) : ok); await load(); onChanged(); return r; } catch (e) { toast.error(e.message); } finally { setBusy(false); } };
  const reply = (e) => { e.preventDefault(); if (!text.trim()) return; act(async () => { await call(`/tickets/${id}/reply`, 'POST', { body: text, internal }); setText(''); }, internal ? 'Note saved.' : 'Reply sent.'); };
  const setStatus = (status) => act(() => call(`/tickets/${id}/status`, 'POST', { status }), 'Status updated.');
  const fix = async (action, title, message, tone, extra = {}) => {
    if (!(await confirmDialog({ title, message, confirmText: 'Apply fix', tone }))) return;
    const r = await act(() => call(`/tickets/${id}/fix`, 'POST', { action, ...extra }), (x) => x.message);
    if (r?.tempPassword) setTemp(r);
  };

  if (error || !d) return createPortal(
    <div className="fixed inset-0 z-[1000] flex justify-end bg-black/40">
      <div className="w-full max-w-2xl bg-white dark:bg-zinc-950 flex flex-col items-center justify-center gap-3">
        {error ? <ResourceError error={error} onRetry={load} /> : <Loader2 className="w-6 h-6 animate-spin text-red-500" />}
        <button type="button" className={btn} onClick={onClose}>Close</button>
      </div>
    </div>, document.body
  );
  const { ticket: t, messages, tenant, user } = d;
  const closed = ['resolved', 'closed'].includes(t.status);
  return createPortal(
    <div className="fixed inset-0 z-[1000] flex justify-end bg-black/40 backdrop-blur-sm" onMouseDown={onClose}>
      <aside onMouseDown={(e) => e.stopPropagation()} className="w-full max-w-2xl h-full bg-white dark:bg-zinc-950 border-l border-zinc-200 dark:border-zinc-800 flex flex-col shadow-2xl">
        <div className="p-4 border-b border-zinc-200 dark:border-zinc-800 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap"><span className="font-mono text-xs font-bold text-red-600 dark:text-red-400">{t.ticket_no}</span><Pill s={t.status} /><span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${PRIO[t.priority]}`}>{t.priority}</span><span className="text-[10px] text-zinc-500">{CAT[t.category] || t.category}</span></div>
            <h2 className="text-base font-extrabold text-zinc-900 dark:text-white mt-1">{t.subject}</h2>
            <p className="text-[11px] text-zinc-500">Raised {when(t.created_at)}{t.page_url ? ` · from ${t.page_url}` : ''}</p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"><X className="w-4 h-4" /></button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {t.source === 'system' && <div className="rounded-xl px-3 py-2 text-xs bg-sky-500/10 border border-sky-500/30 text-sky-800 dark:text-sky-200"><b>Automatic alert.</b> RMT raised this because a sensitive change happened on the account. No reply is needed unless it looks suspicious.</div>}
          {t.source === 'public' && <div className="rounded-xl px-3 py-2 text-xs bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-200"><b>Sent from the sign-in page</b> by someone who could not sign in{t.contact_ip ? ` (network ${t.contact_ip})` : ''}. <b>Verify who they are</b> (call the company on a number you already have) before changing an email or setting a password.</div>}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"><p className="text-[10px] font-bold uppercase text-zinc-500">Organisation</p><p className="font-bold text-zinc-900 dark:text-white">{tenant?.company_name || 'Not matched to an organisation'}</p><p className="text-zinc-500">{tenant ? `${tenant.plan || 'No plan'} · ${tenant.subscription_status || '—'}` : 'The email did not match exactly one account'}</p></div>
            <div className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"><p className="text-[10px] font-bold uppercase text-zinc-500">Raised by</p><p className="font-bold text-zinc-900 dark:text-white">{t.user_name}</p><p className="text-zinc-500 break-all">{t.user_email} · {String(t.user_role || '').replace('_', ' ')}</p></div>
          </div>

          {user && (
            <div className="p-3 rounded-xl border border-red-500/20 bg-red-500/5 space-y-2.5">
              <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
                <span className="uppercase text-zinc-500 mr-1">Account</span>
                <span className={`px-2 py-0.5 rounded-full border ${user.is_active ? 'text-emerald-700 dark:text-emerald-300 border-emerald-500/30 bg-emerald-500/10' : 'text-red-700 dark:text-red-300 border-red-500/30 bg-red-500/10'}`}>{user.is_active ? 'Active' : 'Deactivated'}</span>
                {user.locked && <span className="px-2 py-0.5 rounded-full border text-red-700 dark:text-red-300 border-red-500/30 bg-red-500/10">Locked</span>}
                <span className="px-2 py-0.5 rounded-full border border-zinc-300 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300">Authenticator: {user.mfaEnrolled ? 'set up' : 'not set up'}</span>
                {user.failed_login_attempts > 0 && <span className="px-2 py-0.5 rounded-full border border-amber-500/30 text-amber-700 dark:text-amber-300 bg-amber-500/10">{user.failed_login_attempts} failed sign-ins</span>}
              </div>
              <p className="text-[10px] font-bold uppercase text-zinc-500">Fix it from here</p>
              <div className="flex flex-wrap gap-2">
                <button disabled={busy} onClick={() => fix('unlock_account', 'Unlock this account?', `${t.user_name} will be able to sign in again.`)} className={`${btn} border-zinc-300 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800`}><Unlock className="w-3.5 h-3.5" /> Unlock account</button>
                <button disabled={busy} onClick={() => fix('reset_password', 'Set a temporary password?', `A new temporary password is created and emailed to ${t.user_email}. ${t.user_name} must change it at next sign-in and is signed out everywhere.`, 'danger')} className={`${btn} border-zinc-300 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800`}><KeyRound className="w-3.5 h-3.5" /> Reset password</button>
                <button disabled={busy} onClick={() => fix('reset_mfa', 'Reset the authenticator app?', `${t.user_name} loses the current authenticator and scans a new QR code at next sign-in.`, 'danger')} className={`${btn} border-zinc-300 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800`}><ShieldOff className="w-3.5 h-3.5" /> Reset authenticator</button>
                <button disabled={busy} onClick={() => fix('recover_admin', 'Recover this account?', `${t.user_name} is unlocked, signed out everywhere, and given a temporary password (emailed to ${t.user_email}) that they must change at next sign-in${alsoMfa ? '. Their authenticator app is also reset' : ''}.`, 'danger', { alsoResetMfa: alsoMfa })} className={`${btn} border-red-500/40 text-red-700 dark:text-red-300 hover:bg-red-500/10`}><KeyRound className="w-3.5 h-3.5" /> Recover account (unlock + temp password)</button>
                <label className="flex items-center gap-1.5 text-[11px] text-zinc-600 dark:text-zinc-300 cursor-pointer"><input type="checkbox" checked={alsoMfa} onChange={(e) => setAlsoMfa(e.target.checked)} /> also reset authenticator</label>
                <button disabled={busy} onClick={() => setShowEmail((v) => !v)} className={`${btn} border-zinc-300 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800`}><Mail className="w-3.5 h-3.5" /> Change sign-in email…</button>
                {!user.is_active && <button disabled={busy} onClick={() => fix('reactivate_user', 'Reactivate this account?', `${t.user_name} will be able to sign in again.`)} className={`${btn} border-zinc-300 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800`}><UserCheck className="w-3.5 h-3.5" /> Reactivate</button>}
              </div>
              {showEmail && (
                <form onSubmit={(e) => { e.preventDefault(); fix('change_email', 'Change the sign-in email?', `${user.email} becomes ${newEmail}. Both addresses are emailed, and ${t.user_name} is signed out. Only do this once you have verified who is asking.`, 'danger', { newEmail }); }} className="flex flex-wrap gap-2 items-center">
                  <input type="email" required className={`${inputCls} !w-64`} placeholder="New email address" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} />
                  <button disabled={busy || !newEmail} className={`${btn} bg-red-600 text-white border-red-600`}>Change email</button>
                  <span className="text-[11px] text-zinc-500">Verify identity first.</span>
                </form>
              )}
              {temp && (
                <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs">
                  <p className="font-bold text-amber-800 dark:text-amber-200">Temporary password (shown once, not saved in the ticket)</p>
                  <div className="flex items-center gap-2 mt-1"><code className="px-2 py-1 rounded bg-white dark:bg-zinc-900 font-mono text-sm">{temp.tempPassword}</code><button className={`${btn} border-amber-500/40`} onClick={() => { navigator.clipboard?.writeText(temp.tempPassword); toast.success('Copied'); }}><Copy className="w-3 h-3" /> Copy</button><span className="text-zinc-500">{temp.emailed ? 'Also emailed to the user.' : 'Email could not be sent: pass it on securely.'}</span></div>
                </div>
              )}
            </div>
          )}
          {!user && <p className="text-xs text-zinc-500">The user account no longer exists, so account fixes are unavailable.</p>}

          <div className="space-y-2.5">
            {messages.map((m) => m.author_type === 'system' ? (
              <p key={m.id} className="text-center text-[11px] text-zinc-500 italic">{m.body} · {when(m.created_at)}</p>
            ) : (
              <div key={m.id} className={`flex ${m.author_type === 'support' ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[88%] rounded-2xl px-3.5 py-2 text-sm ${m.is_internal ? 'bg-amber-100 dark:bg-amber-500/15 text-amber-900 dark:text-amber-100 border border-dashed border-amber-500/50' : m.author_type === 'support' ? 'bg-red-600 text-white' : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100'}`}>
                  <p className="text-[10px] font-bold opacity-75 mb-0.5">{m.is_internal ? 'Internal note · ' : ''}{m.author_name} · {when(m.created_at)}</p>
                  <p className="whitespace-pre-wrap break-words">{m.body}</p>
                </div>
              </div>
            ))}
            <div ref={endRef} />
          </div>
        </div>

        <form onSubmit={reply} className="p-4 border-t border-zinc-200 dark:border-zinc-800 space-y-2">
          <textarea className={inputCls} rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder={internal ? 'Internal note (the user will not see this)…' : 'Reply to the user…'} maxLength={5000} />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-300 cursor-pointer"><input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} /> <StickyNote className="w-3.5 h-3.5" /> Internal note</label>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy} onClick={() => act(() => call(`/tickets/${id}/assign`, 'POST', { to: t.assigned_to ? null : 'me' }), 'Assignment updated.')} className={`${btn} border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200`}>{t.assigned_to ? 'Unassign' : 'Assign to me'}</button>
              {!closed ? <button type="button" disabled={busy} onClick={() => setStatus('resolved')} className={`${btn} border-emerald-500/40 text-emerald-700 dark:text-emerald-300`}><CheckCircle2 className="w-3.5 h-3.5" /> Mark resolved</button> : <button type="button" disabled={busy} onClick={() => setStatus('open')} className={`${btn} border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200`}>Reopen</button>}
              {!closed && <button type="button" disabled={busy} onClick={() => setStatus(t.status === 'waiting_user' ? 'in_progress' : 'waiting_user')} className={`${btn} border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200`}>{t.status === 'waiting_user' ? 'Back to in progress' : 'Waiting for user'}</button>}
              <button disabled={busy || !text.trim()} className={`${btn} bg-red-600 text-white border-red-600 hover:bg-red-700`}><Send className="w-3.5 h-3.5" /> {internal ? 'Save note' : 'Send reply'}</button>
            </div>
          </div>
        </form>
      </aside>
    </div>, document.body);
}

function Agents({ call }) {
  const [list, setList] = useState([]);
  const [form, setForm] = useState({ fullName: '', email: '' });
  const [created, setCreated] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => call('/agents').then(setList).catch(() => {}), [call]);
  useEffect(() => { load(); }, [load]);
  const add = async (e) => {
    e.preventDefault(); setBusy(true);
    try { setCreated(await call('/agents', 'POST', form)); setForm({ fullName: '', email: '' }); load(); toast.success('Support agent created.'); } catch (err) { toast.error(err.message); } finally { setBusy(false); }
  };
  const toggle = async (a) => { try { await call(`/agents/${a.id}/active`, 'POST', { active: !a.is_active }); load(); } catch (err) { toast.error(err.message); } };
  return (
    <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 p-4 space-y-3">
      <div className="flex items-center gap-2"><Users className="w-4 h-4 text-red-500" /><h3 className="text-sm font-extrabold text-zinc-900 dark:text-white">Support agents</h3></div>
      <p className="text-xs text-zinc-500">Agents sign in to this console but see <b>only</b> Support Tickets and the one-click fixes. They cannot open tenants, plans, billing, onboarding or audit.</p>
      <form onSubmit={add} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <input className={inputCls} placeholder="Full name" required value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
        <input className={inputCls} type="email" placeholder="Email address" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        <button disabled={busy} className={`${btn} justify-center bg-red-600 text-white border-red-600`}><UserPlus className="w-3.5 h-3.5" /> Add agent</button>
      </form>
      {created && <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs"><b>{created.full_name}</b> can sign in with <b>{created.email}</b> and temporary password <code className="px-1.5 py-0.5 rounded bg-white dark:bg-zinc-900 font-mono">{created.tempPassword}</code> (shown once). They will be asked to set up the authenticator app at first sign-in.</div>}
      <div className="divide-y divide-zinc-200 dark:divide-zinc-800">
        {list.length === 0 && <p className="text-xs text-zinc-500 py-2">No support agents yet.</p>}
        {list.map((a) => (
          <div key={a.id} className="py-2 flex items-center justify-between gap-2 text-xs"><div><p className="font-bold text-zinc-900 dark:text-white">{a.full_name}</p><p className="text-zinc-500">{a.email}{a.last_login_at ? ` · last sign-in ${when(a.last_login_at)}` : ' · never signed in'}</p></div><button onClick={() => toggle(a)} className={`${btn} ${a.is_active ? 'border-red-500/40 text-red-600' : 'border-emerald-500/40 text-emerald-600'}`}>{a.is_active ? 'Deactivate' : 'Activate'}</button></div>
        ))}
      </div>
    </div>
  );
}

export default function SupportDesk({ token, platformRole = 'owner', onSummary }) {
  const [rows, setRows] = useState(null);
  const [summary, setSummary] = useState(null);
  const [status, setStatus] = useState('active');
  const [priority, setPriority] = useState('');
  const [search, setSearch] = useState('');
  const [mine, setMine] = useState(false);
  const [openId, setOpenId] = useState(null);
  const [showAgents, setShowAgents] = useState(false);

  const call = useCallback(async (path, method = 'GET', body, signal) => {
    const res = await fetch(`/api/platform/support${path}`, { method, signal, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Request failed.');
    return data;
  }, [token]);

  const [loadError, setLoadError] = useState(null);
  const loadTickets = useCallback(async (signal) => {
    const q = new URLSearchParams({ status });
    if (priority) q.set('priority', priority);
    if (search.trim()) q.set('search', search.trim());
    if (mine) q.set('mine', '1');
    const [tickets, overview] = await Promise.allSettled([
      call(`/tickets?${q}`, 'GET', undefined, signal),
      call('/summary', 'GET', undefined, signal),
    ]);
    if (signal.aborted) return;
    if (tickets.status === 'fulfilled') setRows(tickets.value);
    if (overview.status === 'fulfilled') {
      setSummary(overview.value);
      onSummary?.(overview.value);
    }
    setLoadError([tickets, overview].find(result => result.status === 'rejected')?.reason?.message ?? null);
  }, [call, status, priority, search, mine, onSummary]);
  const load = useVisiblePoll(loadTickets, 30000, Boolean(token), undefined, 250);

  const cards = [['Active tickets', summary?.active ?? '–', 'text-zinc-900 dark:text-white'], ['Waiting for our reply', summary?.needs_reply ?? '–', summary?.needs_reply ? 'text-amber-600 dark:text-amber-400' : 'text-zinc-900 dark:text-white'], ['High / urgent', summary?.urgent ?? '–', summary?.urgent ? 'text-red-600 dark:text-red-400' : 'text-zinc-900 dark:text-white']];
  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2"><LifeBuoy className="w-5 h-5 text-red-500" /><h2 className="text-lg font-extrabold text-zinc-900 dark:text-white">Support Tickets</h2><span className="text-xs text-zinc-500">raised by users inside their RMT workspace</span></div>
        <div className="flex gap-2">
          {platformRole !== 'support_agent' && <button onClick={() => setShowAgents((v) => !v)} className={`${btn} border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200`}><Users className="w-3.5 h-3.5" /> Support agents</button>}
          <button onClick={load} className={`${btn} border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200`}><RefreshCw className="w-3.5 h-3.5" /> Refresh</button>
        </div>
      </div>

      {loadError && <ResourceError error={loadError} onRetry={load} />}
      {showAgents && platformRole !== 'support_agent' && <Agents call={call} />}

      <div className="grid grid-cols-3 gap-3">{cards.map(([t, v, c]) => <div key={t} className="rounded-2xl border border-zinc-200 dark:border-zinc-800 p-3.5"><p className="text-[10px] font-bold uppercase text-zinc-500">{t}</p><p className={`text-2xl font-extrabold ${c}`}>{v}</p></div>)}</div>

      <div className="flex flex-wrap gap-2 items-center">
        <div className="flex rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden text-xs font-semibold">
          {[['active', 'Active'], ['resolved', 'Resolved'], ['closed', 'Closed'], ['all', 'All']].map(([k, l]) => <button key={k} onClick={() => setStatus(k)} className={`px-3 py-1.5 cursor-pointer ${status === k ? 'bg-red-600 text-white' : 'text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800'}`}>{l}</button>)}
        </div>
        <AppSelect value={priority} onChange={(e) => setPriority(e.target.value)} size="sm"><option value="">Any priority</option><option value="urgent">Urgent</option><option value="high">High</option><option value="normal">Normal</option><option value="low">Low</option></AppSelect>
        <label className="flex items-center gap-1.5 text-xs text-zinc-600 dark:text-zinc-300 cursor-pointer"><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> Assigned to me</label>
        <div className="relative flex-1 min-w-[200px]"><Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400" /><input className={`${inputCls} !pl-9`} placeholder="Search ticket no., subject, company or user…" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
      </div>

      <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 overflow-x-auto">
        <table className="w-full text-xs">
          <thead><tr className="text-left text-zinc-500 bg-zinc-50 dark:bg-zinc-900/60 border-b border-zinc-200 dark:border-zinc-800">{['Ticket', 'Subject', 'Organisation', 'Raised by', 'Priority', 'Status', 'Assigned', 'Updated'].map((h) => <th key={h} className="px-3 py-2.5 font-bold whitespace-nowrap">{h}</th>)}</tr></thead>
          <tbody>
            {rows === null && !loadError && <tr><td colSpan={8} className="py-10 text-center"><Loader2 className="w-5 h-5 animate-spin inline text-red-500" /></td></tr>}
            {rows && rows?.length === 0 && <tr><td colSpan={8} className="py-10 text-center text-zinc-500">No tickets match.</td></tr>}
            {rows?.map((t) => (
              <tr key={t.id} onClick={() => setOpenId(t.id)} className="border-b border-zinc-100 dark:border-zinc-800/70 hover:bg-zinc-50 dark:hover:bg-zinc-900/50 cursor-pointer">
                <td className="px-3 py-2.5 font-mono font-bold text-red-600 dark:text-red-400 whitespace-nowrap">{t.support_unread && <span className="inline-block w-2 h-2 rounded-full bg-red-500 mr-1.5" title="Needs a reply" />}{t.ticket_no}</td>
                <td className="px-3 py-2.5 max-w-[260px] truncate font-semibold text-zinc-900 dark:text-white" title={t.subject}>{t.subject}<span className="ml-1.5 text-[10px] text-zinc-500 font-normal">{CAT[t.category]}</span>{t.source === 'system' && <span className="ml-1.5 px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-700 dark:text-sky-300 text-[9px] font-bold">AUTO ALERT</span>}{t.source === 'public' && <span className="ml-1.5 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[9px] font-bold">FROM SIGN-IN PAGE</span>}</td>
                <td className="px-3 py-2.5 whitespace-nowrap text-zinc-700 dark:text-zinc-300">{t.company_name || <span className="text-zinc-400">not matched</span>}</td>
                <td className="px-3 py-2.5 whitespace-nowrap text-zinc-700 dark:text-zinc-300">{t.user_name}</td>
                <td className="px-3 py-2.5"><span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${PRIO[t.priority]}`}>{t.priority}</span></td>
                <td className="px-3 py-2.5"><Pill s={t.status} /></td>
                <td className="px-3 py-2.5 whitespace-nowrap text-zinc-500">{t.assigned_name || '—'}</td>
                <td className="px-3 py-2.5 whitespace-nowrap text-zinc-500">{when(t.updated_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {openId && <Drawer key={openId} id={openId} call={call} platformRole={platformRole} onClose={() => setOpenId(null)} onChanged={load} />}
    </div>
  );
}
