import React, { useState, useRef, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { 
  Send, 
  Sparkles, 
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
  ShieldCheck,
  MessageSquare,
  History,
  Plus,
  Trash2,
  Clock,
  CheckCircle2,
  AlertCircle,
  ArrowUpRight,
  Search,
  RotateCcw,
  ChevronRight,
  RefreshCw,
  Zap,
  ExternalLink,
  Paperclip
} from 'lucide-react';
import { motion } from 'framer-motion';
import { useAuth } from '../context/AuthContext';
import PageHeader from '../components/common/PageHeader';
import ActionCard from '../components/common/ActionCard';
import NotificationBell from '../components/common/NotificationBell';
import AnimatedIcon from '../components/common/AnimatedIcon';
import SparklesAnimated from '../components/common/icons/SparklesAnimated';

const STARTERS = [
  { label: 'Watch overdue payments above ₹5 lakh', icon: Sparkles, cat: 'Standing Agent (Dot)' },
  { label: 'What dots do I have?', icon: BrainCircuit, cat: 'Agent Standing Goals' },
  { label: 'What needs my approval?', icon: ShieldCheck, cat: 'Agent Approvals' },
  { label: 'Which renewals are at high risk?', icon: AlertCircle, cat: 'Risk Audit' },
  { label: 'Draft quote for Galaxy Computers', icon: Zap, cat: 'Autonomous Builder' },
  { label: 'Think and analyze system health', icon: BrainCircuit, cat: 'Diagnosis' },
  { label: 'What is due in the next 30 days?', icon: Clock, cat: 'Timeline' },
  { label: 'How much revenue is at risk?', icon: Database, cat: 'Finance' },
];

function formatTimeAgo(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  const now = new Date();
  const diffSec = Math.floor((now - d) / 1000);
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 604800) return `${Math.floor(diffSec / 86400)}d ago`;
  return d.toLocaleDateString('en-IN', { month: 'short', day: 'numeric' });
}

function FormattedText({ text, className = '' }) {
  if (!text) return null;
  const regex = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\n)/g;
  const parts = [];
  let lastIndex = 0;
  let match;
  let key = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(<span key={key++}>{text.substring(lastIndex, match.index)}</span>);
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(
        <strong key={key++} className="font-bold text-slate-900 dark:text-white">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      parts.push(
        <em key={key++} className="italic text-slate-700 dark:text-zinc-300">
          {token.slice(1, -1)}
        </em>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      parts.push(
        <code key={key++} className="px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-surface-700 font-mono text-xs text-brand-700 dark:text-brand-300">
          {token.slice(1, -1)}
        </code>
      );
    } else if (token === '\n') {
      parts.push(<br key={key++} />);
    }
    lastIndex = regex.lastIndex;
  }
  if (lastIndex < text.length) {
    parts.push(<span key={key++}>{text.substring(lastIndex)}</span>);
  }

  return <span className={className}>{parts}</span>;
}

export default function Ask() {
  const { token, getValidToken, user } = useAuth();
  const nav = useNavigate();
  
  // Chat History / Sessions Management (like ChatGPT)
  const [sessions, setSessions] = useState(() => {
    try {
      const saved = localStorage.getItem('rmt_ask_chat_sessions');
      return saved ? JSON.parse(saved) : [];
    } catch (_) { return []; }
  });

  const [activeSessionId, setActiveSessionId] = useState(() => {
    try {
      return localStorage.getItem('rmt_ask_active_session_id') || `session-${Date.now()}`;
    } catch (_) { return `session-${Date.now()}`; }
  });

  const [msgs, setMsgs] = useState(() => {
    try {
      const savedSessions = localStorage.getItem('rmt_ask_chat_sessions');
      const activeId = localStorage.getItem('rmt_ask_active_session_id');
      if (savedSessions && activeId) {
        const parsed = JSON.parse(savedSessions);
        const cur = parsed.find(s => s.id === activeId);
        if (cur && Array.isArray(cur.messages)) return cur.messages;
      }
    } catch (_) {}
    return [];
  });

  const [showHistory, setShowHistory] = useState(true);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [ctx, setCtx] = useState({});
  const [expandedThinking, setExpandedThinking] = useState({});
  const [feedbackState, setFeedbackState] = useState({});

  const end = useRef(null);
  const inputRef = useRef(null);

  // Sync current conversation into sessions storage
  useEffect(() => {
    try {
      localStorage.setItem('rmt_ask_active_session_id', activeSessionId);
      if (msgs.length === 0) return;

      setSessions(prev => {
        const firstUserMsg = msgs.find(m => m.role === 'user')?.text || 'New Conversation';
        const title = firstUserMsg.length > 42 ? `${firstUserMsg.slice(0, 42)}…` : firstUserMsg;
        const existingIdx = prev.findIndex(s => s.id === activeSessionId);
        
        let updated;
        if (existingIdx >= 0) {
          updated = [...prev];
          updated[existingIdx] = {
            ...updated[existingIdx],
            title: updated[existingIdx].title || title,
            lastUpdated: Date.now(),
            messages: msgs,
            context: ctx
          };
        } else {
          updated = [
            {
              id: activeSessionId,
              title,
              createdAt: Date.now(),
              lastUpdated: Date.now(),
              messages: msgs,
              context: ctx
            },
            ...prev
          ];
        }
        localStorage.setItem('rmt_ask_chat_sessions', JSON.stringify(updated.slice(0, 30)));
        return updated;
      });
    } catch (_) {}
  }, [msgs, activeSessionId, ctx]);

  useEffect(() => {
    end.current?.scrollIntoView({ behavior: 'smooth' });
  }, [msgs, busy]);

  // Start a fresh ChatGPT-style conversation
  const handleNewChat = () => {
    const newId = `session-${Date.now()}`;
    setActiveSessionId(newId);
    setMsgs([]);
    setCtx({});
    setExpandedThinking({});
    setFeedbackState({});
    setTimeout(() => inputRef.current?.focus(), 50);
  };

  // Switch to an existing past conversation
  const handleSelectSession = (session) => {
    setActiveSessionId(session.id);
    setMsgs(session.messages || []);
    setCtx(session.context || {});
    setExpandedThinking({});
  };

  // Delete a saved conversation
  const handleDeleteSession = (e, sessionId) => {
    e.stopPropagation();
    const updated = sessions.filter(s => s.id !== sessionId);
    setSessions(updated);
    try {
      localStorage.setItem('rmt_ask_chat_sessions', JSON.stringify(updated));
    } catch (_) {}
    if (activeSessionId === sessionId) {
      handleNewChat();
    }
  };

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
    } catch (e) {
      setMsgs((m) => [...m, { id: botMsgId, role: 'bot', answer: e.message, followUps: [] }]);
    } finally {
      setBusy(false);
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [q, busy, ctx, token, getValidToken]);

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
    } catch (_) {}
  };

  const toggleThinking = (msgId) => {
    setExpandedThinking((prev) => ({ ...prev, [msgId]: !prev[msgId] }));
  };

  const canOpen = user?.role !== 'ceo';

  return (
    <div className="w-full flex flex-col gap-2.5 lg:h-[calc(100dvh-48px)] min-h-[calc(100vh-135px)]">
      {/* Top Header bar with intelligence overview and right-panel controls */}
      <div className="card flex flex-wrap items-center justify-between gap-2.5 py-2 px-3.5 shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-brand-500 via-indigo-600 to-purple-600 text-white flex items-center justify-center shadow-md shadow-brand-500/30">
            <SparklesAnimated animateOnHover size={16} />
          </div>
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white leading-tight">Remi Autonomous Renewal Agent</h2>
            <span className="glass-pill-success">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
              Active
            </span>
          </div>
        </div>

        {/* Global Controls */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowHistory((v) => !v)}
            className={`px-3 py-1.5 text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-all ${
              showHistory ? 'glass-tile-primary text-brand-700 dark:text-brand-300' : 'glass-tile text-[var(--text-secondary)]'
            }`}
            title={showHistory ? 'Hide chat history' : 'Show chat history'}
          >
            <AnimatedIcon icon={History} preset="rotate" iconClassName="w-3.5 h-3.5" />
            <span className="hidden sm:inline">History</span>
          </button>
          <button
            type="button"
            onClick={handleNewChat}
            className="glass-tile-primary px-3 py-1.5 text-brand-700 dark:text-brand-300 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            title="Start fresh conversation"
          >
            <AnimatedIcon icon={Plus} preset="rotate" iconClassName="w-3.5 h-3.5" />
            <span>New Chat</span>
          </button>
          <NotificationBell />
        </div>
      </div>

      {/* Main 2-Column ChatGPT-Style Workspace */}
      <div className="flex-1 flex gap-3 min-h-0 relative">
        {/* Left Column: Chat History */}
        {showHistory && (
          <div className="card hidden sm:flex flex-col w-60 shrink-0 h-[calc(100vh-163px)] lg:h-full min-h-[360px]">
            <div className="p-3 border-b border-[var(--glass-border)] flex items-center justify-between shrink-0">
              <span className="text-xs font-bold text-[var(--text-primary)] flex items-center gap-1.5">
                <History className="w-3.5 h-3.5 text-brand-500" />
                Chat History
              </span>
              <button
                type="button"
                onClick={handleNewChat}
                className="p-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
                title="New chat"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto custom-scrollbar p-2 space-y-1">
              {sessions.length === 0 ? (
                <p className="text-[11px] text-[var(--text-muted)] text-center py-6 px-2 leading-relaxed">
                  No past conversations yet. Start chatting and it'll show up here.
                </p>
              ) : (
                sessions.map((s) => (
                  <div
                    key={s.id}
                    onClick={() => handleSelectSession(s)}
                    className={`w-full text-left p-2.5 rounded-xl flex items-start gap-2 group transition-all cursor-pointer ${
                      s.id === activeSessionId ? 'glass-tile-primary' : 'hover:bg-black/5 dark:hover:bg-white/5'
                    }`}
                  >
                    <MessageSquare className="w-3.5 h-3.5 mt-0.5 shrink-0 text-[var(--text-muted)]" />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-[var(--text-primary)] truncate">{s.title}</p>
                      <p className="text-[10px] text-[var(--text-muted)]">{formatTimeAgo(s.lastUpdated)}</p>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => handleDeleteSession(e, s.id)}
                      className="opacity-0 group-hover:opacity-100 p-1 rounded-lg hover:bg-rose-500/10 text-[var(--text-muted)] hover:text-rose-500 transition-all shrink-0 cursor-pointer"
                      title="Delete conversation"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* Right Column: ChatGPT Conversational Thread */}
        <div className="card flex-1 flex flex-col min-w-0 h-[calc(100vh-163px)] lg:h-full min-h-[360px]">
          
          {/* Thread Scrollable Area */}
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain custom-scrollbar px-4 sm:px-6 py-5">
          <div className="mx-auto w-full max-w-3xl space-y-5">
            {msgs.length === 0 ? (
              <div className="py-8 sm:py-12 flex flex-col items-center justify-center text-center space-y-4 max-w-2xl mx-auto animate-in fade-in duration-300">
                <div className="relative w-16 h-16 rounded-2xl bg-gradient-to-tr from-brand-600 via-indigo-600 to-purple-500 text-white flex items-center justify-center shadow-xl shadow-brand-500/30 ring-4 ring-brand-500/10">
                  <SparklesAnimated animateOnHover size={28} />
                  <span className="absolute -inset-2 rounded-3xl bg-gradient-to-tr from-brand-500/20 via-indigo-500/10 to-transparent blur-xl -z-10" />
                </div>
                <div>
                  <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
                    How can I assist your renewals and contracts today?
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 mt-1 max-w-md mx-auto leading-relaxed">
                    Ask anything in natural language. Remi can draft quotations, move cancelled contracts to trash, audit portfolio risk, or guide you step-by-step.
                  </p>
                </div>

                {/* Hero Composer */}
                <form
                  onSubmit={(e) => { e.preventDefault(); send(); }}
                  className="glass-tile w-full rounded-2xl p-2 focus-within:ring-2 focus-within:ring-brand-500/30 focus-within:border-brand-400 transition-all"
                >
                  <input
                    ref={inputRef}
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    maxLength={500}
                    placeholder="Ask Remi a question (e.g. Draft quote for Galaxy Computers)..."
                    className="w-full bg-transparent text-sm text-slate-800 dark:text-surface-100 placeholder-slate-400 dark:placeholder-zinc-500 focus:outline-none px-3 py-3"
                  />
                  <div className="flex items-center justify-between px-1.5 pb-1 pt-1.5 border-t border-[var(--glass-border)]">
                    <button
                      type="button"
                      disabled
                      className="p-2 rounded-lg text-[var(--text-muted)] opacity-50 cursor-not-allowed"
                      title="Attachments coming soon"
                    >
                      <Paperclip className="w-4 h-4" />
                    </button>
                    <button
                      type="submit"
                      disabled={busy || !q.trim()}
                      className="px-4 py-2 rounded-xl bg-gradient-to-br from-brand-600 via-indigo-600 to-purple-600 text-white disabled:opacity-40 disabled:pointer-events-none shadow-md hover:shadow-lg hover:shadow-brand-500/30 transition-all flex items-center gap-1.5 text-xs font-bold cursor-pointer"
                    >
                      <span>Send</span>
                      <AnimatedIcon icon={Send} preset="bounce" iconClassName="w-3.5 h-3.5" />
                    </button>
                  </div>
                </form>

                {/* Categorized Starter Prompts Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 w-full pt-4">
                  {STARTERS.map((s, idx) => {
                    const IconComp = s.icon;
                    return (
                      <button
                        key={idx}
                        onClick={() => send(s.label)}
                        className="glass-tile p-3 text-left group flex items-start gap-2.5 cursor-pointer"
                      >
                        <div className="glass-tile-primary p-1.5 text-brand-600 dark:text-brand-400 shrink-0 group-hover:scale-105 transition-transform">
                          <IconComp className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-brand-600 dark:text-brand-400 block mb-0.5">
                            {s.cat}
                          </span>
                          <span className="text-xs font-medium text-slate-800 dark:text-surface-100 group-hover:text-brand-600 dark:group-hover:text-brand-300 block truncate">
                            {s.label}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              msgs.map((m, i) =>
                m.role === 'user' ? (
                  <div key={m.id || i} className="flex justify-end animate-in fade-in duration-150">
                    <div className="max-w-[85%] sm:max-w-[75%] rounded-2xl rounded-br-xs bg-gradient-to-br from-slate-800 to-slate-950 dark:from-surface-700 dark:to-surface-900 text-white px-4 py-2.5 text-sm shadow-lg leading-relaxed">
                      {m.text}
                    </div>
                  </div>
                ) : (
                  <div key={m.id || i} className="flex items-start gap-3 animate-in fade-in duration-200">
                  <div className="w-7 h-7 mt-0.5 shrink-0 rounded-lg bg-gradient-to-br from-brand-500 via-indigo-600 to-purple-600 text-white flex items-center justify-center shadow-md shadow-brand-500/30" aria-hidden="true"><SparklesAnimated animateOnHover size={14} /></div>
                  <div className="space-y-2 min-w-0 max-w-[92%]">
                    <div className="glass-tile rounded-bl-xs px-4 py-3.5 text-sm text-slate-800 dark:text-surface-100 leading-relaxed">
                      
                      {/* Formatted Markdown Assistant Answer */}
                      <FormattedText text={m.answer} />

                      {/* Expandable Autonomous Reasoning Breakdown */}
                      {m.thinking?.steps && m.thinking.steps.length > 0 && (
                        <div className="mt-3 pt-2.5 border-t border-slate-200 dark:border-surface-700">
                          <button
                            type="button"
                            onClick={() => toggleThinking(m.id || i)}
                            className="flex items-center justify-between w-full text-xs font-bold text-brand-700 dark:text-brand-300 hover:opacity-85 cursor-pointer"
                          >
                            <span className="flex items-center gap-1.5">
                              <BrainCircuit className="w-3.5 h-3.5 text-brand-500" />
                              {m.thinking.model ? `${m.thinking.model} Reasoning` : 'Autonomous Reasoning'} ({m.thinking.durationMs}ms)
                            </span>
                            {expandedThinking[m.id || i] ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                          </button>

                          {expandedThinking[m.id || i] && (
                            <div className="mt-2 space-y-1.5 pl-3 border-l-2 border-brand-400 text-xs text-slate-600 dark:text-surface-300 animate-in fade-in duration-150">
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

                    {/* Interactive Autonomous Action Card */}
                    {m.actionCard && (
                      <div>
                        <ActionCard card={m.actionCard} />
                      </div>
                    )}

                    {/* Structured Table for Telemetry / Audits / Dots */}
                    {m.table && m.table.rows?.length > 0 && (
                      <div className="glass-tile overflow-x-auto">
                        <table className="w-full text-xs">
                          <thead className="bg-slate-50 dark:bg-surface-800 text-left text-slate-600 dark:text-surface-300 font-bold border-b border-slate-200 dark:border-surface-700">
                            <tr>
                              {m.table.columns.map((c) => (
                                <th key={c} className="px-3 py-2">{c}</th>
                              ))}
                              {m.intent === 'pending_approvals' && (
                                <th className="px-3 py-2 text-right">Actions</th>
                              )}
                            </tr>
                          </thead>
                          <tbody>
                            {m.table.rows.map((r, ri) => {
                              const stepId = m.intent === 'pending_approvals' ? r[0] : null;
                              return (
                                <tr key={ri} className="border-t border-slate-100 dark:border-surface-800/60 hover:bg-slate-50/50 dark:hover:bg-surface-800/40">
                                  {r.map((c, ci) => (
                                    <td key={ci} className="px-3 py-2 text-slate-700 dark:text-surface-200">
                                      {String(c)}
                                    </td>
                                  ))}
                                  {stepId && (
                                    <td className="px-3 py-2 text-right">
                                      <div className="flex items-center justify-end gap-1.5">
                                        <button
                                          type="button"
                                          onClick={() => send(`approve step ${stepId}`)}
                                          className="px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-600 hover:bg-emerald-700 text-white transition-colors cursor-pointer"
                                        >
                                          Approve
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => send(`reject step ${stepId}`)}
                                          className="px-2 py-0.5 rounded text-[11px] font-semibold bg-slate-200 hover:bg-rose-100 hover:text-rose-700 text-slate-700 dark:bg-surface-700 dark:text-surface-200 transition-colors cursor-pointer"
                                        >
                                          Reject
                                        </button>
                                      </div>
                                    </td>
                                  )}
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {/* Evidence Badges */}
                    {canOpen && m.evidence?.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 items-center text-xs text-slate-500 dark:text-surface-400 pt-0.5">
                        <Link2 className="w-3 h-3 text-brand-500" />
                        <span className="font-medium">Telemetric Sources:</span>
                        {m.evidence.slice(0, 6).map((e) => (
                          <button
                            key={e.id}
                            onClick={() => nav(`/renewals/${e.id}`)}
                            className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-surface-800 text-slate-700 dark:text-surface-200 hover:bg-brand-50 hover:text-brand-700 dark:hover:bg-brand-950/40 dark:hover:text-brand-300 transition-colors text-[11px] font-medium"
                          >
                            {e.label}
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Feedback Rating */}
                    {m.query && (
                      <div className="flex items-center gap-2 text-xs text-slate-400 pt-1">
                        <span>Helpful?</span>
                        <button
                          type="button"
                          onClick={() => handleFeedback(m.id || i, m.query, true)}
                          className={`p-1 rounded-md hover:bg-slate-100 dark:hover:bg-surface-800 transition-colors cursor-pointer ${
                            feedbackState[m.id || i] === 'up' ? 'text-emerald-600 font-bold bg-emerald-50 dark:bg-emerald-950/40' : ''
                          }`}
                          title="Accurate & helpful"
                        >
                          <ThumbsUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleFeedback(m.id || i, m.query, false)}
                          className={`p-1 rounded-md hover:bg-slate-100 dark:hover:bg-surface-800 transition-colors cursor-pointer ${
                            feedbackState[m.id || i] === 'down' ? 'text-rose-600 font-bold bg-rose-50 dark:bg-rose-950/40' : ''
                          }`}
                          title="Needs improvement"
                        >
                          <ThumbsDown className="w-3.5 h-3.5" />
                        </button>
                        {feedbackState[m.id || i] && (
                          <span className="text-brand-600 dark:text-brand-400 font-semibold text-[11px]">
                            Recorded for self-learning
                          </span>
                        )}
                      </div>
                    )}

                    {/* Follow-up Prompts */}
                    {m.followUps?.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {m.followUps.map((f) => (
                          <button
                            key={f}
                            onClick={() => send(f)}
                            className="px-2.5 py-1 rounded-full border border-slate-200 dark:border-surface-700 text-xs text-slate-600 dark:text-slate-300 hover:border-brand-400 hover:bg-brand-50 dark:hover:bg-brand-950/40 transition-all cursor-pointer shadow-2xs"
                          >
                            {f}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  </div>
                )
              )
            )}

            {busy && (
              <div className="flex items-start gap-3 animate-in fade-in duration-200">
                <div className="w-7 h-7 mt-0.5 shrink-0 rounded-lg bg-gradient-to-br from-brand-500 via-indigo-600 to-purple-600 text-white flex items-center justify-center shadow-md shadow-brand-500/30">
                  <SparklesAnimated loop size={14} />
                </div>
                <div className="glass-tile rounded-bl-xs px-4 py-3 flex items-center gap-2.5">
                  <div className="flex items-center gap-1">
                    {[0, 1, 2].map((d) => (
                      <motion.span
                        key={d}
                        className="w-1.5 h-1.5 rounded-full bg-brand-500"
                        animate={{ opacity: [0.3, 1, 0.3], y: [0, -3, 0] }}
                        transition={{ duration: 1.1, repeat: Infinity, delay: d * 0.15, ease: 'easeInOut' }}
                      />
                    ))}
                  </div>
                  <span className="text-xs text-[var(--text-muted)]">Interpreting intent, verifying role permissions, and compiling response…</span>
                </div>
              </div>
            )}

            <div ref={end} />
          </div>
          </div>

          {/* Bottom Chat Input Bar (ChatGPT style) — only once the conversation has started; the hero composer above handles the empty state */}
          {msgs.length > 0 && (
            <div className="p-3 sm:p-4 border-t border-[var(--glass-border)] bg-[var(--glass-surface-1)] backdrop-blur-xl">
              <form
                onSubmit={(e) => { e.preventDefault(); send(); }}
                className="glass-tile mx-auto max-w-3xl flex items-center gap-2 !rounded-full p-1.5 px-3 focus-within:ring-2 focus-within:ring-brand-500/30 focus-within:border-brand-400 transition-all"
              >
                <input
                  ref={inputRef}
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  maxLength={500}
                  placeholder="Ask anything (e.g. Draft quote for Galaxy Computers, delete DEMO-0175, analyze risk)..."
                  className="flex-1 text-sm bg-transparent text-slate-800 dark:text-surface-100 placeholder-slate-400 dark:placeholder-zinc-500 focus:outline-none py-2 px-1"
                />
                <button
                  type="submit"
                  disabled={busy || !q.trim()}
                  className="p-2 rounded-full bg-gradient-to-br from-brand-600 via-indigo-600 to-purple-600 hover:shadow-lg hover:shadow-brand-500/30 text-white disabled:opacity-40 disabled:pointer-events-none transition-all shadow-md cursor-pointer flex items-center justify-center shrink-0"
                  title="Send message"
                >
                  <AnimatedIcon icon={Send} preset="bounce" iconClassName="w-4 h-4" />
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
