import React, { useState, useRef, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { 
  Bot, 
  X, 
  Send, 
  Sparkles, 
  Loader2, 
  Link2, 
  ThumbsUp, 
  ThumbsDown, 
  ChevronDown, 
  ChevronUp, 
  BrainCircuit, 
  HelpCircle, 
  FileText, 
  Mail, 
  ShieldCheck, 
  RefreshCw, 
  CheckCircle2, 
  ArrowRight,
  Database
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

const QUICK_PROMPTS = [
  { label: 'Create Quotation', query: 'How do I create a quotation?', icon: FileText },
  { label: 'Email Automation', query: 'How does email automation work and how do I stop it?', icon: Mail },
  { label: 'System Health & Diagnosis', query: 'Think and analyze system health', icon: BrainCircuit },
  { label: 'High Risk Renewals', query: 'Which renewals are at high risk?', icon: ShieldCheck },
  { label: 'What is Due Soon', query: 'What is due in the next 30 days?', icon: HelpCircle },
];

export default function AgentDrawer() {
  const { user, token, getValidToken } = useAuth();
  const navigate = useNavigate();
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState([
    {
      id: 'welcome',
      role: 'assistant',
      text: `Hello ${user?.name ? user.name.split(' ')[0] : 'there'}! I am Ask RMT — your intelligent conversational assistant and help desk.
I analyze your renewal contracts, forecast portfolio health, and guide you step-by-step through any RMT feature (quotations, email automation, security, CSV imports). How can I assist you today?`,
      intent: 'welcome',
      followUps: [
        'How do I create a quotation?',
        'Think and analyze system health',
        'Which renewals are at high risk?',
        'How does email automation work?'
      ]
    }
  ]);
  const [input, setInput] = useState('');
  const [isThinking, setIsThinking] = useState(false);
  const [thinkingStepIndex, setThinkingStepIndex] = useState(0);
  const [expandedThinking, setExpandedThinking] = useState({});
  const [feedbackState, setFeedbackState] = useState({});
  const [learningStats, setLearningStats] = useState(null);
  const [context, setContext] = useState({});
  const chatBottomRef = useRef(null);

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
    if (isOpen) {
      chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
      fetchLearningStats();
    }
  }, [isOpen, messages, isThinking, fetchLearningStats]);

  // Dynamic thinking step simulation while waiting for backend
  useEffect(() => {
    let interval;
    if (isThinking) {
      setThinkingStepIndex(0);
      interval = setInterval(() => {
        setThinkingStepIndex((prev) => (prev < 3 ? prev + 1 : prev));
      }, 500);
    }
    return () => clearInterval(interval);
  }, [isThinking]);

  const handleSend = async (queryText) => {
    const question = (queryText ?? input).trim();
    if (!question || isThinking) return;

    setInput('');
    const userMsgId = `user-${Date.now()}`;
    const botMsgId = `bot-${Date.now()}`;

    setMessages((prev) => [
      ...prev,
      { id: userMsgId, role: 'user', text: question }
    ]);
    setIsThinking(true);

    try {
      const t = (await getValidToken?.()) || token;
      const response = await fetch('/api/assistant/ask', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${t}`
        },
        body: JSON.stringify({
          question,
          context
        })
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Could not process query.');
      }

      setContext(data.context || {});
      setMessages((prev) => [
        ...prev,
        {
          id: botMsgId,
          role: 'assistant',
          text: data.answer,
          intent: data.intent,
          table: data.table,
          evidence: data.evidence,
          followUps: data.followUps,
          thinking: data.thinking,
          query: question
        }
      ]);
      // Auto-expand thinking for analytical answers
      if (data.thinking?.steps?.length > 0) {
        setExpandedThinking((prev) => ({ ...prev, [botMsgId]: true }));
      }
      fetchLearningStats();
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: botMsgId,
          role: 'assistant',
          text: err.message || 'I encountered an issue analyzing that request. Please try again.',
          followUps: ['How do I create a quotation?', 'Which renewals are at high risk?']
        }
      ]);
    } finally {
      setIsThinking(false);
    }
  };

  const handleFeedback = async (msgId, query, isPositive) => {
    if (!query || feedbackState[msgId]) return;
    setFeedbackState((prev) => ({ ...prev, [msgId]: isPositive ? 'up' : 'down' }));
    try {
      const t = (await getValidToken?.()) || token;
      await fetch('/api/assistant/feedback', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${t}`
        },
        body: JSON.stringify({ question: query, isPositive })
      });
      fetchLearningStats();
    } catch (_) {}
  };

  const toggleThinking = (msgId) => {
    setExpandedThinking((prev) => ({ ...prev, [msgId]: !prev[msgId] }));
  };

  if (!user) return null;

  return (
    <>
      {/* Floating Action Trigger Button: "Ask RMT" replacing AI Agent */}
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        className="fixed bottom-6 right-6 z-40 group flex items-center gap-2.5 px-4 py-2.5 rounded-full text-white font-bold text-xs shadow-2xl transition-all transform hover:scale-105 active:scale-95 cursor-pointer select-none"
        style={{
          background: 'linear-gradient(135deg, #611c69 0%, #4b154c 100%)',
          boxShadow: '0 8px 24px rgba(97, 28, 105, 0.45)',
        }}
        title="Open Ask RMT Chatbot & Helpdesk"
      >
        <span className="relative flex h-2.5 w-2.5">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
          <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500" />
        </span>
        <Sparkles className="w-4 h-4 text-purple-200 group-hover:rotate-12 transition-transform" />
        <span className="tracking-wider uppercase font-black text-[11px] text-white">Ask RMT</span>
      </button>

      {/* Backdrop */}
      {isOpen && (
        <div
          className="fixed inset-0 z-[9989] bg-black/40 backdrop-blur-xs transition-opacity duration-300"
          onClick={() => setIsOpen(false)}
        />
      )}

      {/* Slide-out Ask RMT Intelligent Drawer */}
      {isOpen && (
        <div
          className="fixed inset-y-0 right-0 z-[9990] w-full max-w-[480px] flex flex-col font-sans bg-white dark:bg-surface-900 shadow-2xl border-l border-slate-200 dark:border-surface-700 animate-slide-in-right"
          style={{ animation: 'slideInRight 0.28s cubic-bezier(0.16, 1, 0.3, 1)' }}
        >
          {/* Header */}
          <div className="p-4 bg-gradient-to-r from-brand-700 via-brand-800 to-purple-900 text-white flex items-center justify-between shadow-md shrink-0">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center shadow-inner">
                <BrainCircuit className="w-5 h-5 text-white" />
              </div>
              <div>
                <h3 className="font-bold text-sm tracking-tight flex items-center gap-2">
                  <span>Ask RMT</span>
                  <span className="px-1.5 py-0.5 rounded-full text-[9px] uppercase font-bold tracking-wider bg-white/20 text-white border border-white/30">
                    Self-Learning AI
                  </span>
                </h3>
                <div className="flex items-center gap-2 mt-0.5 text-[11px] text-purple-200">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                  <span>Autonomous Help Desk & Intel</span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  navigate('/ask');
                }}
                className="px-2.5 py-1 text-[11px] font-semibold text-white/80 hover:text-white bg-white/10 hover:bg-white/20 rounded-lg transition-colors flex items-center gap-1"
                title="Open full page view"
              >
                <span>Full Page</span>
                <ArrowRight className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="w-8 h-8 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center text-white/80 hover:text-white transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Persistent Learning & Intelligence Banner */}
          {learningStats?.summary && (
            <div className="px-4 py-2 bg-brand-50/70 dark:bg-surface-800/80 border-b border-brand-100 dark:border-surface-700 flex items-center justify-between text-[11px] text-slate-600 dark:text-surface-300">
              <div className="flex items-center gap-1.5">
                <Database className="w-3.5 h-3.5 text-brand-600 dark:text-brand-400" />
                <span>Learned <strong>{learningStats.summary.total_queries_learned || 0}</strong> query patterns</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold">
                  <ThumbsUp className="w-3 h-3" />
                  {learningStats.summary.total_thumbs_up || 0}
                </span>
                <span className="text-slate-400">|</span>
                <span className="text-[10px] uppercase font-bold text-slate-500">Self-Optimizing</span>
              </div>
            </div>
          )}

          {/* Chat Messages Body */}
          <div className="flex-1 p-4 overflow-y-auto space-y-4 text-xs">
            {messages.map((m) => (
              <div key={m.id} className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'} space-y-1.5`}>
                <div
                  className={`max-w-[92%] rounded-2xl px-4 py-3 leading-relaxed whitespace-pre-wrap ${
                    m.role === 'user'
                      ? 'bg-brand-600 text-white rounded-br-xs shadow-md'
                      : 'bg-slate-100 dark:bg-surface-800 text-slate-800 dark:text-surface-100 rounded-bl-xs border border-slate-200/80 dark:border-surface-700'
                  }`}
                >
                  {m.text}

                  {/* Thinking Breakdown Accordion */}
                  {m.thinking?.steps && m.thinking.steps.length > 0 && (
                    <div className="mt-3 pt-2.5 border-t border-slate-200 dark:border-surface-700/80">
                      <button
                        type="button"
                        onClick={() => toggleThinking(m.id)}
                        className="flex items-center justify-between w-full text-[11px] font-bold text-brand-700 dark:text-brand-300 hover:opacity-80 transition-opacity"
                      >
                        <span className="flex items-center gap-1.5">
                          <BrainCircuit className="w-3.5 h-3.5 text-brand-500" />
                          Autonomous Reasoning ({m.thinking.durationMs}ms)
                        </span>
                        {expandedThinking[m.id] ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                      </button>

                      {expandedThinking[m.id] && (
                        <div className="mt-2 space-y-1.5 pl-2 border-l-2 border-brand-400 dark:border-brand-500 text-[10.5px] text-slate-600 dark:text-surface-300">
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

                  {/* Structured Table */}
                  {m.table && m.table.rows?.length > 0 && (
                    <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200 dark:border-surface-700 bg-white dark:bg-surface-900/60">
                      <table className="w-full text-[11px]">
                        <thead className="bg-slate-50 dark:bg-surface-800 text-left text-slate-500 dark:text-surface-400 font-bold">
                          <tr>
                            {m.table.columns.map((c) => (
                              <th key={c} className="px-2.5 py-1.5">{c}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {m.table.rows.map((row, rIdx) => (
                            <tr key={rIdx} className="border-t border-slate-100 dark:border-surface-800">
                              {row.map((cell, cIdx) => (
                                <td key={cIdx} className="px-2.5 py-1.5 text-slate-700 dark:text-surface-200">
                                  {String(cell)}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {/* Evidence Links */}
                  {m.evidence && m.evidence.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap items-center gap-1 text-[11px] text-slate-500 dark:text-surface-400">
                      <Link2 className="w-3 h-3 text-brand-500" />
                      <span>Data Evidence:</span>
                      {m.evidence.slice(0, 4).map((ev) => (
                        <button
                          key={ev.id}
                          type="button"
                          onClick={() => {
                            setIsOpen(false);
                            navigate(`/renewals/${ev.id}`);
                          }}
                          className="px-2 py-0.5 rounded-md bg-brand-50 dark:bg-brand-950/40 text-brand-700 dark:text-brand-300 hover:underline"
                        >
                          {ev.label}
                        </button>
                      ))}
                      {m.evidence.length > 4 && <span>+{m.evidence.length - 4} more</span>}
                    </div>
                  )}
                </div>

                {/* Assistant Feedback Buttons (Self-Learning) */}
                {m.role === 'assistant' && m.query && (
                  <div className="flex items-center gap-2 px-1 text-[10px] text-slate-400">
                    <span>Helpful?</span>
                    <button
                      type="button"
                      onClick={() => handleFeedback(m.id, m.query, true)}
                      className={`p-1 rounded-md hover:bg-slate-100 dark:hover:bg-surface-800 transition-colors ${
                        feedbackState[m.id] === 'up' ? 'text-emerald-600 font-bold' : ''
                      }`}
                      title="Mark as accurate & helpful"
                    >
                      <ThumbsUp className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleFeedback(m.id, m.query, false)}
                      className={`p-1 rounded-md hover:bg-slate-100 dark:hover:bg-surface-800 transition-colors ${
                        feedbackState[m.id] === 'down' ? 'text-rose-600 font-bold' : ''
                      }`}
                      title="Mark as inaccurate"
                    >
                      <ThumbsDown className="w-3 h-3" />
                    </button>
                    {feedbackState[m.id] && (
                      <span className="text-brand-600 dark:text-brand-400 font-semibold">
                        Learned!
                      </span>
                    )}
                  </div>
                )}

                {/* Follow-up Prompts */}
                {m.followUps && m.followUps.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1 max-w-[95%]">
                    {m.followUps.map((fu, fIdx) => (
                      <button
                        key={fIdx}
                        type="button"
                        onClick={() => handleSend(fu)}
                        className="px-2.5 py-1 rounded-full text-[11px] bg-slate-100 hover:bg-brand-50 dark:bg-surface-800 dark:hover:bg-brand-950/40 text-slate-700 dark:text-surface-300 border border-slate-200 dark:border-surface-700 hover:border-brand-300 dark:hover:border-brand-700 transition-all cursor-pointer text-left"
                      >
                        {fu}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}

            {/* Dynamic Real-time Thinking Card */}
            {isThinking && (
              <div className="flex flex-col items-start space-y-1.5">
                <div className="max-w-[85%] rounded-2xl rounded-bl-xs px-4 py-3 bg-brand-50/50 dark:bg-surface-800/90 border border-brand-200/60 dark:border-surface-700 space-y-2">
                  <div className="flex items-center gap-2 text-brand-700 dark:text-brand-300 font-bold text-xs">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-brand-600" />
                    <span>Analyzing system telemetry & intelligence...</span>
                  </div>
                  <div className="space-y-1 pl-2 text-[11px] text-slate-500 dark:text-surface-400">
                    <p className={thinkingStepIndex >= 0 ? 'text-slate-800 dark:text-slate-200' : 'opacity-40'}>
                      • Deconstructing query tokens and matching helpdesk intents
                    </p>
                    <p className={thinkingStepIndex >= 1 ? 'text-slate-800 dark:text-slate-200' : 'opacity-40'}>
                      • Querying active contract database and tenant isolation rules
                    </p>
                    <p className={thinkingStepIndex >= 2 ? 'text-slate-800 dark:text-slate-200' : 'opacity-40'}>
                      • Synthesizing evidence records & reasoning step breakdown
                    </p>
                  </div>
                </div>
              </div>
            )}

            <div ref={chatBottomRef} />
          </div>

          {/* Quick Starter Chips */}
          <div className="px-3 py-2 bg-slate-50 dark:bg-surface-800/50 border-t border-slate-100 dark:border-surface-800 flex items-center gap-1.5 overflow-x-auto scrollbar-none">
            {QUICK_PROMPTS.map((qp, qIdx) => {
              const Icon = qp.icon;
              return (
                <button
                  key={qIdx}
                  type="button"
                  onClick={() => handleSend(qp.query)}
                  className="px-2.5 py-1 rounded-lg bg-white dark:bg-surface-800 border border-slate-200 dark:border-surface-700 text-[11px] font-medium text-slate-700 dark:text-surface-300 hover:text-brand-600 dark:hover:text-brand-400 hover:border-brand-300 dark:hover:border-brand-700 transition-colors shrink-0 flex items-center gap-1.5 shadow-xs"
                >
                  <Icon className="w-3 h-3 text-brand-500 shrink-0" />
                  <span>{qp.label}</span>
                </button>
              );
            })}
          </div>

          {/* Input Footer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSend();
            }}
            className="p-3 bg-white dark:bg-surface-900 border-t border-slate-200 dark:border-surface-700 flex items-center gap-2"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask anything (e.g. How to create quotation, analyze risk)..."
              maxLength={500}
              className="flex-1 text-xs rounded-xl border border-slate-300 dark:border-surface-700 bg-slate-50 dark:bg-surface-800 px-3 py-2.5 text-slate-800 dark:text-surface-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-500/50"
            />
            <button
              type="submit"
              disabled={isThinking || !input.trim()}
              className="p-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-40 text-white shadow-md transition-all cursor-pointer shrink-0"
              title="Send to Ask RMT"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      )}
    </>
  );
}
