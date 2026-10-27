import React, { useState, useRef, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Send, Sparkles, Loader2, Link2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import PageHeader from '../components/common/PageHeader';

const STARTERS = ['Which renewals are at high risk?', 'How much revenue is at risk?', 'What is due in the next 30 days?', 'What should I do today?', 'Any anomalies I should look at?', 'Which renewals have lapsed?'];

export default function Ask() {
  const { token, getValidToken, user } = useAuth(); const nav = useNavigate();
  const [msgs, setMsgs] = useState([]); const [q, setQ] = useState(''); const [busy, setBusy] = useState(false); const [ctx, setCtx] = useState({});
  const end = useRef(null);
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth' }); }, [msgs, busy]);
  const send = useCallback(async (text) => {
    const question = (text ?? q).trim(); if (!question || busy) return;
    setQ(''); setMsgs(m => [...m, { role: 'user', text: question }]); setBusy(true);
    try {
      const t = (await getValidToken?.()) || token;
      const r = await fetch('/api/assistant/ask', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${t}` }, body: JSON.stringify({ question, context: ctx }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Could not answer that.');
      setCtx(d.context || {}); setMsgs(m => [...m, { role: 'bot', ...d }]);
    } catch (e) { setMsgs(m => [...m, { role: 'bot', answer: e.message, followUps: [] }]); } finally { setBusy(false); }
  }, [q, busy, ctx, token, getValidToken]);
  const canOpen = user?.role !== 'ceo';
  return (
    <div className="space-y-4 max-w-4xl">
      <PageHeader title="Ask RMT" subtitle="Ask in plain English. Every answer comes from your renewal data, with the records behind it — and only what you are allowed to see." />
      <div className="card p-4 min-h-[420px] flex flex-col">
        <div className="flex-1 space-y-4 overflow-y-auto max-h-[60vh]">
          {msgs.length === 0 && <div className="py-6 text-center space-y-3"><Sparkles className="w-8 h-8 mx-auto text-brand-500" /><p className="text-sm text-slate-600 dark:text-slate-300">What would you like to know?</p><div className="flex flex-wrap justify-center gap-2">{STARTERS.map(s => <button key={s} onClick={() => send(s)} className="px-3 py-1.5 rounded-full border border-slate-300 dark:border-white/15 text-xs text-slate-600 dark:text-slate-300 hover:border-brand-400">{s}</button>)}</div></div>}
          {msgs.map((m, i) => m.role === 'user' ? (
            <div key={i} className="flex justify-end"><div className="max-w-[80%] rounded-2xl rounded-br-sm bg-brand-500 text-white px-3.5 py-2 text-sm">{m.text}</div></div>
          ) : (
            <div key={i} className="space-y-2 max-w-[95%]">
              <div className="rounded-2xl rounded-bl-sm bg-slate-100 dark:bg-white/10 px-3.5 py-2.5 text-sm text-slate-800 dark:text-slate-100">{m.answer}</div>
              {m.table && m.table.rows.length > 0 && <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-white/10"><table className="w-full text-xs"><thead className="bg-black/[0.04] dark:bg-white/5 text-left text-slate-500"><tr>{m.table.columns.map(c => <th key={c} className="px-2.5 py-1.5">{c}</th>)}</tr></thead><tbody>{m.table.rows.map((r, ri) => <tr key={ri} className="border-t border-slate-100 dark:border-white/5 align-top">{r.map((c, ci) => <td key={ci} className="px-2.5 py-1.5 text-slate-700 dark:text-slate-200">{String(c)}</td>)}</tr>)}</tbody></table></div>}
              {canOpen && m.evidence?.length > 0 && <div className="flex flex-wrap gap-1.5 items-center text-[11px] text-slate-500"><Link2 className="w-3 h-3" />Based on: {m.evidence.slice(0, 6).map(e => <button key={e.id} onClick={() => nav(`/renewals/${e.id}`)} className="px-2 py-0.5 rounded-full bg-brand-50 dark:bg-brand-500/10 text-brand-700 dark:text-brand-300 hover:underline">{e.label}</button>)}{m.evidence.length > 6 && <span>+{m.evidence.length - 6} more</span>}</div>}
              {m.followUps?.length > 0 && <div className="flex flex-wrap gap-1.5">{m.followUps.map(f => <button key={f} onClick={() => send(f)} className="px-2.5 py-1 rounded-full border border-slate-300 dark:border-white/15 text-[11px] text-slate-600 dark:text-slate-300 hover:border-brand-400">{f}</button>)}</div>}
            </div>
          ))}
          {busy && <div className="flex items-center gap-2 text-xs text-slate-500"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Looking at your data…</div>}
          <div ref={end} />
        </div>
        <form onSubmit={e => { e.preventDefault(); send(); }} className="flex gap-2 pt-3 border-t border-slate-100 dark:border-white/10 mt-3">
          <input value={q} onChange={e => setQ(e.target.value)} maxLength={500} placeholder="e.g. Why is Acme at risk?" className="flex-1 text-sm rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-brand-400" />
          <button disabled={busy || !q.trim()} className="btn-primary text-xs px-4 flex items-center gap-1.5 disabled:opacity-50"><Send className="w-3.5 h-3.5" /> Ask</button>
        </form>
      </div>
    </div>
  );
}
