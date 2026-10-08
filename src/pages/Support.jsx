import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { LifeBuoy, Plus, Send, CheckCircle2, Loader2, MessageSquare, BookOpen, Clock, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import AppSelect from '../components/AppSelect';
import { confirmDialog } from '../components/ConfirmHost';

const CATEGORIES = [['sign_in', 'Sign-in or password'], ['renewals', 'Renewals'], ['quotations', 'Quotations'], ['email_reminders', 'Email & reminders'], ['billing', 'Plan or billing'], ['integrations', 'WhatsApp / Teams / Finance'], ['reports', 'Reports & dashboards'], ['bug', 'Something is not working'], ['other', 'Something else']];
const PRIORITIES = [['low', 'Low: a question'], ['normal', 'Normal'], ['high', 'High: blocks my work'], ['urgent', 'Urgent: everyone is affected']];
const STATUS = {
  open: ['Open', 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30'],
  in_progress: ['Being worked on', 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30'],
  waiting_user: ['Waiting for you', 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-500/15 dark:text-purple-300 dark:border-purple-500/30'],
  resolved: ['Resolved', 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'],
  closed: ['Closed', 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-white/10 dark:text-slate-300 dark:border-white/10'],
};
const when = (d) => new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const Pill = ({ s }) => <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border whitespace-nowrap ${STATUS[s]?.[1]}`}>{STATUS[s]?.[0] || s}</span>;
const label = 'block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1';

export default function Support({ embedded = false }) {
  const { token, user } = useAuth();
  const [tickets, setTickets] = useState(null);
  const [openId, setOpenId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [composing, setComposing] = useState(false);
  const [form, setForm] = useState({ category: 'other', priority: 'normal', subject: '', description: '' });
  const [busy, setBusy] = useState(false);
  const [reply, setReply] = useState('');
  const endRef = useRef(null);

  const call = useCallback(async (path, method = 'GET', body) => {
    const res = await fetch(`/api/support${path}`, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Something went wrong.');
    return data;
  }, [token]);

  const loadList = useCallback(() => call('/tickets').then(setTickets).catch((e) => { toast.error(e.message); setTickets([]); }), [call]);
  useEffect(() => { loadList(); }, [loadList]);
  useEffect(() => { if (!openId) { setDetail(null); return; } call(`/tickets/${openId}`).then((d) => { setDetail(d); loadList(); }).catch((e) => toast.error(e.message)); }, [openId, call]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }); }, [detail?.messages?.length]);

  const submit = async (e) => {
    e.preventDefault(); setBusy(true);
    try {
      const t = await call('/tickets', 'POST', { ...form, pageUrl: document.referrer ? new URL(document.referrer).pathname : '' });
      toast.success(`Ticket ${t.ticket_no} raised. We will get back to you here.`);
      setForm({ category: 'other', priority: 'normal', subject: '', description: '' }); setComposing(false); await loadList(); setOpenId(t.id);
    } catch (err) { toast.error(err.message); } finally { setBusy(false); }
  };
  const send = async (e) => {
    e.preventDefault(); if (!reply.trim()) return; setBusy(true);
    try { await call(`/tickets/${openId}/reply`, 'POST', { body: reply }); setReply(''); setDetail(await call(`/tickets/${openId}`)); loadList(); }
    catch (err) { toast.error(err.message); } finally { setBusy(false); }
  };
  const markResolved = async () => {
    if (!(await confirmDialog({ title: 'Mark this ticket as resolved?', message: 'You can reopen it any time by writing a new message.', confirmText: 'Mark resolved' }))) return;
    try { await call(`/tickets/${openId}/close`, 'POST'); setDetail(await call(`/tickets/${openId}`)); loadList(); toast.success('Marked as resolved.'); } catch (err) { toast.error(err.message); }
  };

  const ownTickets = useMemo(() => tickets || [], [tickets]);
  const showOwner = user?.role === 'super_admin';

  return (
    <div className={embedded ? 'w-full space-y-6' : 'w-full max-w-6xl mx-auto space-y-6 animate-fade-in pb-12'}>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-brand-500/10 text-brand-600 dark:text-brand-400 rounded-xl border border-brand-500/20"><LifeBuoy className="w-6 h-6" /></div>
          <div>
            {embedded ? <h2 className="text-lg font-black text-slate-900 dark:text-white tracking-tight">Support</h2> : <h1 className="text-2xl font-black text-slate-900 dark:text-white tracking-tight">Support</h1>}
            <p className="text-xs text-slate-500 dark:text-slate-400 font-medium mt-0.5">Stuck? Tell us what happened. The RMT support team replies here.</p>
          </div>
        </div>
        <div className="flex gap-2">
          <a href="/user-manual/" target="_blank" rel="noopener noreferrer" className="btn-secondary flex items-center gap-2 text-sm"><BookOpen className="w-4 h-4" /> User manual</a>
          <button onClick={() => { setComposing(true); setOpenId(null); }} className="btn-primary flex items-center gap-2 text-sm"><Plus className="w-4 h-4" /> New ticket</button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        <div className="lg:col-span-2 card p-3 space-y-2 self-start">
          <h2 className="px-2 pt-1 text-xs font-black uppercase tracking-wider text-slate-500">{showOwner ? 'Tickets in your organisation' : 'My tickets'}</h2>
          {tickets === null && <div className="p-6 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-brand-500" /></div>}
          {tickets && ownTickets.length === 0 && <p className="p-6 text-center text-sm text-slate-500">No tickets yet. Click <b>New ticket</b> if you need a hand.</p>}
          {ownTickets.map((t) => (
            <button key={t.id} onClick={() => { setOpenId(t.id); setComposing(false); }}
              className={`w-full text-left p-3 rounded-xl border transition cursor-pointer ${openId === t.id ? 'border-brand-500 bg-brand-500/5' : 'border-slate-200/70 dark:border-white/10 hover:border-brand-400/50'}`}>
              <div className="flex items-start justify-between gap-2">
                <span className="font-mono text-[11px] font-bold text-brand-600 dark:text-brand-400">{t.ticket_no}</span>
                <span className="flex items-center gap-1.5">{t.user_unread && <span className="w-2 h-2 rounded-full bg-rose-500" title="New reply" />}<Pill s={t.status} /></span>
              </div>
              <p className="text-sm font-semibold text-slate-900 dark:text-white mt-1 line-clamp-2">{t.subject}</p>
              <p className="text-[11px] text-slate-500 mt-1 flex items-center gap-1"><Clock className="w-3 h-3" /> {when(t.updated_at)}{showOwner && t.user_name ? ` · ${t.user_name}` : ''}</p>
            </button>
          ))}
        </div>

        <div className="lg:col-span-3">
          {composing && (
            <form onSubmit={submit} className="card p-6 space-y-4">
              <div className="flex items-center justify-between"><h2 className="text-base font-black text-slate-900 dark:text-white">Raise a support ticket</h2><button type="button" onClick={() => setComposing(false)} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"><X className="w-4 h-4" /></button></div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div><label className={label}>What is it about?</label><AppSelect value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} size="md">{CATEGORIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</AppSelect></div>
                <div><label className={label}>How urgent is it?</label><AppSelect value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })} size="md">{PRIORITIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</AppSelect></div>
              </div>
              <div><label className={label}>Short title *</label><input className="input-field w-full" required minLength={4} maxLength={200} value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} placeholder="e.g. I cannot sign in with my authenticator code" /></div>
              <div><label className={label}>What happened? *</label><textarea className="input-field w-full" rows={6} required minLength={10} maxLength={5000} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Tell us what you were doing, what you expected, and what you saw instead. Mention the client or RMT-ID if it is about one renewal." /></div>
              <p className="text-[11px] text-slate-500">Never write your password in a ticket. If you are locked out, just say so: support can unlock you.</p>
              <div className="flex justify-end"><button disabled={busy} className="btn-primary flex items-center gap-2">{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Send to support</button></div>
            </form>
          )}

          {!composing && !openId && (
            <div className="card p-10 text-center space-y-2"><MessageSquare className="w-8 h-8 mx-auto text-slate-400" /><p className="font-semibold text-slate-800 dark:text-slate-100">Select a ticket, or raise a new one</p><p className="text-xs text-slate-500">Answers to most questions are also in the user manual.</p></div>
          )}

          {!composing && openId && !detail && <div className="card p-10 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-brand-500" /></div>}
          {!composing && detail && (
            <div className="card flex flex-col">
              <div className="p-5 border-b border-slate-200/60 dark:border-white/10 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="min-w-0"><span className="font-mono text-xs font-bold text-brand-600 dark:text-brand-400">{detail.ticketNo}</span><h2 className="text-base font-black text-slate-900 dark:text-white">{detail.subject}</h2><p className="text-[11px] text-slate-500 mt-0.5">Raised {when(detail.createdAt)}{detail.userName && showOwner ? ` by ${detail.userName}` : ''}</p></div>
                <div className="flex items-center gap-2"><Pill s={detail.status} />{!['resolved', 'closed'].includes(detail.status) && <button onClick={markResolved} className="btn-secondary !py-1 !px-2.5 text-xs flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5" /> Mark resolved</button>}</div>
              </div>
              <div className="p-5 space-y-3 max-h-[46vh] overflow-y-auto custom-scrollbar">
                {detail.messages.map((m) => m.author_type === 'system' ? (
                  <p key={m.id} className="text-center text-[11px] text-slate-500 italic">{m.body} · {when(m.created_at)}</p>
                ) : (
                  <div key={m.id} className={`flex ${m.author_type === 'user' ? 'justify-end' : 'justify-start'}`}>
                    <div className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm ${m.author_type === 'user' ? 'bg-brand-600 text-white rounded-br-sm' : 'bg-slate-100 dark:bg-white/10 text-slate-900 dark:text-white rounded-bl-sm'}`}>
                      <p className={`text-[10px] font-bold mb-0.5 ${m.author_type === 'user' ? 'text-white/70' : 'text-brand-600 dark:text-brand-400'}`}>{m.author_type === 'user' ? (m.author_name || 'You') : `${m.author_name || 'Support'} · RMT Support`} · {when(m.created_at)}</p>
                      <p className="whitespace-pre-wrap break-words">{m.body}</p>
                    </div>
                  </div>
                ))}
                <div ref={endRef} />
              </div>
              <form onSubmit={send} className="p-4 border-t border-slate-200/60 dark:border-white/10 flex gap-2 items-end">
                <textarea className="input-field flex-1" rows={2} value={reply} onChange={(e) => setReply(e.target.value)} placeholder={['resolved', 'closed'].includes(detail.status) ? 'Writing here will reopen the ticket…' : 'Write a reply…'} maxLength={5000} />
                <button disabled={busy || !reply.trim()} className="btn-primary flex items-center gap-1.5"><Send className="w-4 h-4" /> Send</button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
