import React, { useState, useRef, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { 
  Send, 
  Sparkles, 
  Loader2, 
  Link2, 
  BrainCircuit, 
  ChevronDown, 
  ChevronUp, 
  ThumbsUp, 
  ThumbsDown,
  Database,
  HelpCircle,
  FileText,
  Mail,
  ShieldCheck
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import PageHeader from '../components/common/PageHeader';

const STARTERS = [
  'Which renewals are at high risk?',
  'Think and analyze system health',
  'How do I create a quotation?',
  'How does email automation work?',
  'How much revenue is at risk?',
  'What is due in the next 30 days?',
  'What should I do today?',
  'Any anomalies I should look at?',
  'Which renewals have lapsed?'
];

export default function Ask() {
  const { token, getValidToken, user } = useAuth();
  const nav = useNavigate();
  const [msgs, setMsgs] = useState([]);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [ctx, setCtx] = useState({});
  const [expandedThinking, setExpandedThinking] = useState({});
  const [feedbackState, setFeedbackState] = useState({});
  const [learningStats, setLearningStats] = useState(null);
  const end = useRef(null);

  const fetchLearningStats = useCallback(async () => {
    try {
      const t = (await getValidToken?.()) || token;
      const res = await fetch('/api/assistant/learning', {
        headers: { Authorization: `Bearer ${t}` }
      });
      if (res.ok) {
        const data = await res.json();
        setLearningStats(data);
      }
    } catch (_) {}
  }, [token, getValidToken]);

  useEffect(() => {
    end.current?.scrollIntoView({ behavior: 'smooth' });
  }, [msgs, busy]);

  useEffect(() => {
    fetchLearningStats();
  }, [fetchLearningStats]);

  const send = useCallback(async (text) => {
    const question = (text ?? q).trim();
    if (!question || busy) return;
    setQ('');
    const userMsgId = `user-${Date.now()}`;
    const botMsgId = `bot-${Date.now()}`;
    setMsgs((m) => [...m, { id: userMsgId, role: 'user', text: question }]);
    setBusy(true);

    try {
      const t = (await getValidToken?.()) || token;
      const r = await fetch('/api/assistant/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${t}` },
        body: JSON.stringify({ question, context: ctx })
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Could not answer that.');

      setCtx(d.context || {});
      setMsgs((m) => [...m, { id: botMsgId, role: 'bot', query: question, ...d }]);
      if (d.thinking?.steps?.length > 0) {
        setExpandedThinking((prev) => ({ ...prev, [botMsgId]: true }));
      }
      fetchLearningStats();
    } catch (e) {
      setMsgs((m) => [...m, { id: botMsgId, role: 'bot', answer: e.message, followUps: [] }]);
    } finally {
      setBusy(false);
    }
  }, [q, busy, ctx, token, getValidToken, fetchLearningStats]);

  const handleFeedback = async (msgId, query, isPositive) => {
    if (!query || feedbackState[msgId]) return;
    setFeedbackState((prev) => ({ ...prev, [msgId]: isPositive ? 'up' : 'down' }));
    try {
      const t = (await getValidToken?.()) || token;
      await fetch('/api/assistant/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${t}` },
        body: JSON.stringify({ question: query, isPositive })
      });
      fetchLearningStats();
    } catch (_) {}
  };

  const toggleThinking = (msgId) => {
    setExpandedThinking((prev) => ({ ...prev, [msgId]: !prev[msgId] }));
  };

  const canOpen = user?.role !== 'ceo';

  return (
    <div className="space-y-4 max-w-4xl">
      <PageHeader 
        title="Ask RMT" 
        subtitle="Conversational Intelligence & Help Desk: Ask in plain English to inspect portfolio risk, calculate margins, or learn how any feature works." 
      />

      {/* Persistent Learning & Self-Optimization Banner */}
      {learningStats?.summary && (
        <div className="card p-3 px-4 flex items-center justify-between text-xs bg-slate-50 dark:bg-surface-800/80 border border-slate-200 dark:border-surface-700">
          <div className="flex items-center gap-2 text-slate-700 dark:text-surface-200">
            <BrainCircuit className="w-4 h-4 text-brand-600 dark:text-brand-400" />
            <span>
              Self-Learning System Active: <strong>{learningStats.summary.total_queries_learned || 0}</strong> unique questions indexed
              ({learningStats.summary.total_interactions || 0} interactions)
            </span>
          </div>
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold">
              <ThumbsUp className="w-3.5 h-3.5" />
              {learningStats.summary.total_thumbs_up || 0} Helpful
            </span>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-brand-50 dark:bg-brand-950/40 text-brand-700 dark:text-brand-300 border border-brand-200 dark:border-brand-800">
              Deterministic Mode
            </span>
          </div>
        </div>
      )}

      <div className="card p-4 min-h-[440px] flex flex-col">
        <div className="flex-1 space-y-4 overflow-y-auto max-h-[62vh]">
          {msgs.length === 0 && (
            <div className="py-6 text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-brand-50 dark:bg-brand-950/50 text-brand-600 dark:text-brand-400 flex items-center justify-center mx-auto shadow-inner">
                <Sparkles className="w-6 h-6" />
              </div>
              <h3 className="text-sm font-bold text-slate-800 dark:text-surface-100">
                What would you like to know or accomplish?
              </h3>
              <p className="text-xs text-slate-500 dark:text-surface-400 max-w-md mx-auto leading-relaxed">
                Ask about contract risks, system health analysis, or get step-by-step guidance on creating quotations and email automation.
              </p>
              <div className="flex flex-wrap justify-center gap-2 max-w-xl mx-auto pt-2">
                {STARTERS.map((s) => (
                  <button
                    key={s}
                    onClick={() => send(s)}
                    className="px-3 py-1.5 rounded-full border border-slate-300 dark:border-white/15 text-xs text-slate-600 dark:text-slate-300 hover:border-brand-400 hover:bg-brand-50 dark:hover:bg-brand-950/40 transition-colors"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}

          {msgs.map((m, i) =>
            m.role === 'user' ? (
              <div key={m.id || i} className="flex justify-end">
                <div className="max-w-[80%] rounded-2xl rounded-br-sm bg-brand-600 text-white px-4 py-2.5 text-sm shadow-md">
                  {m.text}
                </div>
              </div>
            ) : (
              <div key={m.id || i} className="space-y-2 max-w-[95%]">
                <div className="rounded-2xl rounded-bl-sm bg-slate-100 dark:bg-surface-800 px-4 py-3 text-sm text-slate-800 dark:text-surface-100 border border-slate-200/80 dark:border-surface-700 whitespace-pre-wrap leading-relaxed">
                  {m.answer}

                  {/* Reasoning Breakdown Accordion */}
                  {m.thinking?.steps && m.thinking.steps.length > 0 && (
                    <div className="mt-3 pt-2.5 border-t border-slate-200 dark:border-surface-700">
                      <button
                        type="button"
                        onClick={() => toggleThinking(m.id || i)}
                        className="flex items-center justify-between w-full text-xs font-bold text-brand-700 dark:text-brand-300 hover:opacity-85"
                      >
                        <span className="flex items-center gap-1.5">
                          <BrainCircuit className="w-3.5 h-3.5 text-brand-500" />
                          Autonomous Reasoning ({m.thinking.durationMs}ms)
                        </span>
                        {expandedThinking[m.id || i] ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                      </button>

                      {expandedThinking[m.id || i] && (
                        <div className="mt-2 space-y-1.5 pl-3 border-l-2 border-brand-400 text-xs text-slate-600 dark:text-surface-300">
                          {m.thinking.steps.map((st, sIdx) => (
                            <div key={sIdx} className="flex items-start gap-1.5">
                              <span className="text-brand-500 font-bold shrink-0">{sIdx + 1}.</span>
                              <span>{st}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Structured Table */}
                {m.table && m.table.rows?.length > 0 && (
                  <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-surface-700 bg-white dark:bg-surface-900/50">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 dark:bg-surface-800 text-left text-slate-600 dark:text-surface-300 font-bold">
                        <tr>
                          {m.table.columns.map((c) => (
                            <th key={c} className="px-3 py-2">{c}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {m.table.rows.map((r, ri) => (
                          <tr key={ri} className="border-t border-slate-100 dark:border-surface-800 align-top">
                            {r.map((c, ci) => (
                              <td key={ci} className="px-3 py-2 text-slate-700 dark:text-surface-200">
                                {String(c)}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Evidence Links */}
                {canOpen && m.evidence?.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 items-center text-xs text-slate-500 dark:text-surface-400">
                    <Link2 className="w-3 h-3 text-brand-500" />
                    <span>Based on:</span>
                    {m.evidence.slice(0, 6).map((e) => (
                      <button
                        key={e.id}
                        onClick={() => nav(`/renewals/${e.id}`)}
                        className="px-2 py-0.5 rounded-full bg-brand-50 dark:bg-brand-950/40 text-brand-700 dark:text-brand-300 hover:underline"
                      >
                        {e.label}
                      </button>
                    ))}
                    {m.evidence.length > 6 && <span>+{m.evidence.length - 6} more</span>}
                  </div>
                )}

                {/* Self-Learning Feedback Buttons */}
                {m.query && (
                  <div className="flex items-center gap-2 text-xs text-slate-400">
                    <span>Helpful?</span>
                    <button
                      type="button"
                      onClick={() => handleFeedback(m.id || i, m.query, true)}
                      className={`p-1 rounded-md hover:bg-slate-100 dark:hover:bg-surface-800 transition-colors ${
                        feedbackState[m.id || i] === 'up' ? 'text-emerald-600 font-bold' : ''
                      }`}
                      title="Accurate & helpful"
                    >
                      <ThumbsUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleFeedback(m.id || i, m.query, false)}
                      className={`p-1 rounded-md hover:bg-slate-100 dark:hover:bg-surface-800 transition-colors ${
                        feedbackState[m.id || i] === 'down' ? 'text-rose-600 font-bold' : ''
                      }`}
                      title="Needs improvement"
                    >
                      <ThumbsDown className="w-3.5 h-3.5" />
                    </button>
                    {feedbackState[m.id || i] && (
                      <span className="text-brand-600 dark:text-brand-400 font-semibold text-[11px]">
                        Feedback logged!
                      </span>
                    )}
                  </div>
                )}

                {/* Follow Ups */}
                {m.followUps?.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {m.followUps.map((f) => (
                      <button
                        key={f}
                        onClick={() => send(f)}
                        className="px-2.5 py-1 rounded-full border border-slate-300 dark:border-white/15 text-xs text-slate-600 dark:text-slate-300 hover:border-brand-400 hover:bg-brand-50 dark:hover:bg-brand-950/30 transition-all"
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )
          )}

          {busy && (
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-surface-400">
              <Loader2 className="w-4 h-4 animate-spin text-brand-500" />
              <span>Analyzing portfolio telemetry & synthesizing answer…</span>
            </div>
          )}

          <div ref={end} />
        </div>

        <form onSubmit={(e) => { e.preventDefault(); send(); }} className="flex gap-2 pt-3 border-t border-slate-100 dark:border-white/10 mt-3">
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            maxLength={500}
            placeholder="Ask anything (e.g. How to create quotation, analyze system health, which renewals are risky)..."
            className="flex-1 text-sm rounded-xl border border-slate-300 dark:border-surface-700 bg-white dark:bg-surface-800 text-slate-800 dark:text-surface-100 px-3.5 py-2.5 focus:outline-none focus:ring-2 focus:ring-brand-400"
          />
          <button
            disabled={busy || !q.trim()}
            className="btn-primary text-xs px-4 flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Ask</span>
          </button>
        </form>
      </div>
    </div>
  );
}
