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
  PanelRightClose,
  PanelRightOpen,
  RefreshCw,
  Zap,
  ExternalLink
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import PageHeader from '../components/common/PageHeader';
import ActionCard from '../components/common/ActionCard';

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

  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [ctx, setCtx] = useState({});
  const [expandedThinking, setExpandedThinking] = useState({});
  const [feedbackState, setFeedbackState] = useState({});
  const [learningStats, setLearningStats] = useState(null);

  // Right Panel: Tabs, Toggle, Search, and Action Logs
  const [showSidePanel, setShowSidePanel] = useState(true);
  const [activeTab, setActiveTab] = useState('logs'); // 'history' | 'logs'
  const [historySearch, setHistorySearch] = useState('');
  const [actionLogs, setActionLogs] = useState([]);
  const [loadingLogs, setLoadingLogs] = useState(false);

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

  // Fetch learning stats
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

  // Fetch Action Logs ("what you have done")
  const fetchActionLogs = useCallback(async () => {
    setLoadingLogs(true);
    try {
      const t = (await getValidToken?.()) || token;
      const res = await fetch('/api/assistant/action-logs', {
        headers: { Authorization: `Bearer ${t}` }
      });
      if (res.ok) {
        const data = await res.json();
        setActionLogs(data);
      }
    } catch (_) {}
    finally {
      setLoadingLogs(false);
    }
  }, [token, getValidToken]);

  useEffect(() => {
    end.current?.scrollIntoView({ behavior: 'smooth' });
  }, [msgs, busy]);

  useEffect(() => {
    fetchLearningStats();
    fetchActionLogs();
  }, [fetchLearningStats, fetchActionLogs]);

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
      fetchLearningStats();
      fetchActionLogs();
    } catch (e) {
      setMsgs((m) => [...m, { id: botMsgId, role: 'bot', answer: e.message, followUps: [] }]);
    } finally {
      setBusy(false);
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [q, busy, ctx, token, getValidToken, fetchLearningStats, fetchActionLogs]);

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

  // Filtered lists for right panel
  const filteredSessions = sessions.filter(s => 
    s.title?.toLowerCase().includes(historySearch.toLowerCase())
  );

  const filteredLogs = actionLogs.filter(log => {
    const txt = `${log.action} ${log.details || ''} ${log.entity_id || ''}`.toLowerCase();
    return txt.includes(historySearch.toLowerCase());
  });

  return (
    <div className="w-full flex flex-col gap-3 min-h-[calc(100vh-135px)]">
      {/* Top Header bar with intelligence overview and right-panel controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-surface-900 border border-slate-200 dark:border-surface-800 rounded-2xl p-3 px-4 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-brand-500 to-indigo-600 text-white flex items-center justify-center shadow-xs">
            <Sparkles className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">Remi Autonomous Renewal Agent</h2>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                Active
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-zinc-400">
              Autonomous quotation drafting, contract deletion, risk telemetry, and self-learning procedures
            </p>
          </div>
        </div>

        {/* Global Stats & Controls */}
        <div className="flex items-center gap-2">
          {learningStats?.summary && (
            <div className="hidden md:flex items-center gap-3 text-xs border border-slate-200 dark:border-surface-700 rounded-xl px-3 py-1.5 bg-slate-50 dark:bg-surface-800/60">
              <span className="flex items-center gap-1.5 text-slate-600 dark:text-surface-300">
                <BrainCircuit className="w-3.5 h-3.5 text-brand-600 dark:text-brand-400" />
                <strong>{learningStats.summary.total_queries_learned || 0}</strong> questions indexed
              </span>
              <span className="text-slate-300 dark:text-surface-700">|</span>
              <span className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold">
                <ThumbsUp className="w-3 h-3" />
                {learningStats.summary.total_thumbs_up || 0} helpful
              </span>
            </div>
          )}

          <button
            type="button"
            onClick={handleNewChat}
            className="px-3 py-1.5 rounded-xl bg-brand-50 dark:bg-brand-950/40 text-brand-700 dark:text-brand-300 border border-brand-200 dark:border-brand-800 hover:bg-brand-100 dark:hover:bg-brand-900/60 text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer shadow-2xs"
            title="Start fresh conversation"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Chat</span>
          </button>

          <button
            type="button"
            onClick={() => setShowSidePanel(!showSidePanel)}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold border flex items-center gap-1.5 transition-all cursor-pointer shadow-2xs ${
              showSidePanel 
                ? 'bg-slate-900 dark:bg-surface-800 text-white border-slate-900 dark:border-surface-700' 
                : 'bg-white dark:bg-surface-900 text-slate-700 dark:text-surface-200 border-slate-200 dark:border-surface-800 hover:bg-slate-50'
            }`}
            title={showSidePanel ? "Collapse History & Logs Panel" : "Show History & Logs Panel"}
          >
            {showSidePanel ? <PanelRightClose className="w-3.5 h-3.5" /> : <PanelRightOpen className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">{showSidePanel ? 'Hide Panel' : 'History & Logs'}</span>
          </button>
        </div>
      </div>

      {/* Main 2-Column ChatGPT-Style Workspace */}
      <div className="flex-1 flex gap-3 min-h-0 relative">
        {/* Left Column: ChatGPT Conversational Thread */}
        <div className="flex-1 flex flex-col min-w-0 h-[calc(100vh-163px)] min-h-[360px] bg-white dark:bg-surface-900 border border-slate-200 dark:border-surface-800 rounded-2xl shadow-xs overflow-hidden">
          
          {/* Thread Scrollable Area */}
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain custom-scrollbar px-4 sm:px-6 py-5">
          <div className="mx-auto w-full max-w-3xl space-y-5">
            {msgs.length === 0 ? (
              <div className="py-8 sm:py-12 flex flex-col items-center justify-center text-center space-y-4 max-w-2xl mx-auto animate-in fade-in duration-300">
                <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-brand-600 via-indigo-600 to-purple-500 text-white flex items-center justify-center shadow-lg shadow-brand-500/20">
                  <Sparkles className="w-7 h-7" />
                </div>
                <div>
                  <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
                    How can I assist your renewals and contracts today?
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 mt-1 max-w-md mx-auto leading-relaxed">
                    Ask anything in natural language. Remi can draft quotations, move cancelled contracts to trash, audit portfolio risk, or guide you step-by-step.
                  </p>
                </div>

                {/* Categorized Starter Prompts Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 w-full pt-4">
                  {STARTERS.map((s, idx) => {
                    const IconComp = s.icon;
                    return (
                      <button
                        key={idx}
                        onClick={() => send(s.label)}
                        className="p-3 rounded-xl border border-slate-200 dark:border-surface-800 bg-slate-50/70 dark:bg-surface-800/40 hover:bg-brand-50/60 dark:hover:bg-brand-950/30 hover:border-brand-300 dark:hover:border-brand-700/60 text-left transition-all group flex items-start gap-2.5 cursor-pointer shadow-2xs"
                      >
                        <div className="p-1.5 rounded-lg bg-white dark:bg-surface-800 border border-slate-200 dark:border-surface-700 text-brand-600 dark:text-brand-400 shrink-0 group-hover:scale-105 transition-transform">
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
                    <div className="max-w-[85%] sm:max-w-[75%] rounded-2xl rounded-br-xs bg-slate-900 dark:bg-surface-800 text-white px-4 py-2.5 text-sm shadow-md leading-relaxed">
                      {m.text}
                    </div>
                  </div>
                ) : (
                  <div key={m.id || i} className="flex items-start gap-3 animate-in fade-in duration-200">
                  <div className="w-7 h-7 mt-0.5 shrink-0 rounded-lg bg-gradient-to-br from-brand-500 to-indigo-600 text-white flex items-center justify-center shadow-xs" aria-hidden="true"><Sparkles className="w-3.5 h-3.5" /></div>
                  <div className="space-y-2 min-w-0 max-w-[92%]">
                    <div className="rounded-2xl rounded-bl-xs bg-slate-50 dark:bg-surface-800/90 px-4 py-3.5 text-sm text-slate-800 dark:text-surface-100 border border-slate-200 dark:border-surface-700 leading-relaxed shadow-xs">
                      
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
                        <ActionCard 
                          card={m.actionCard} 
                          onActionComplete={() => {
                            fetchActionLogs();
                            fetchLearningStats();
                          }} 
                        />
                      </div>
                    )}

                    {/* Structured Table for Telemetry / Audits / Dots */}
                    {m.table && m.table.rows?.length > 0 && (
                      <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-surface-700 bg-white dark:bg-surface-900 shadow-xs">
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
              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-surface-400 p-2">
                <Loader2 className="w-4 h-4 animate-spin text-brand-500" />
                <span>Interpreting intent, verifying role permissions, and compiling response…</span>
              </div>
            )}

            <div ref={end} />
          </div>
          </div>

          {/* Bottom Chat Input Bar (ChatGPT style) */}
          <div className="p-3 sm:p-4 border-t border-slate-200 dark:border-surface-800 bg-white/80 dark:bg-surface-900/80 backdrop-blur-sm">
            <form 
              onSubmit={(e) => { e.preventDefault(); send(); }} 
              className="mx-auto max-w-3xl flex items-center gap-2 bg-slate-50 dark:bg-surface-800/80 border border-slate-200 dark:border-surface-700 rounded-2xl p-1.5 px-3 focus-within:ring-2 focus-within:ring-brand-500/30 focus-within:border-brand-500 transition-all shadow-inner"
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
                className="p-2 rounded-xl bg-gradient-to-r from-brand-600 to-indigo-600 hover:from-brand-700 hover:to-indigo-700 text-white disabled:opacity-40 disabled:pointer-events-none transition-all shadow-xs cursor-pointer flex items-center justify-center shrink-0"
                title="Send message"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
            <p className="mx-auto max-w-3xl text-[10px] text-center text-slate-400 dark:text-zinc-500 mt-2">
              Remi can execute real-time quotation drafting, soft deletion, and database operations based on your role permissions.
            </p>
          </div>
        </div>

        {/* Right Side Panel: History and Activity Logs (ChatGPT Style) */}
        {showSidePanel && (
          <aside className="w-80 xl:w-96 self-start sticky top-0 h-[calc(100vh-163px)] min-h-[360px] flex flex-col bg-white dark:bg-surface-900 border border-slate-200 dark:border-surface-800 rounded-2xl shadow-xs overflow-hidden shrink-0 animate-in slide-in-from-right-4 duration-200">
            
            {/* Tab Header */}
            <div className="shrink-0 p-3 border-b border-slate-200 dark:border-surface-800 bg-slate-50/70 dark:bg-surface-800/40">
              <div className="flex rounded-xl bg-slate-200/70 dark:bg-surface-700/60 p-0.5 text-xs font-bold">
                <button
                  type="button"
                  onClick={() => setActiveTab('logs')}
                  className={`flex-1 py-1.5 px-2 rounded-lg flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    activeTab === 'logs'
                      ? 'bg-white dark:bg-surface-800 text-slate-900 dark:text-white shadow-2xs'
                      : 'text-slate-500 dark:text-zinc-400 hover:text-slate-800 dark:hover:text-white'
                  }`}
                >
                  <History className="w-3.5 h-3.5 text-brand-600 dark:text-brand-400" />
                  <span>Action Logs</span>
                  {actionLogs.length > 0 && (
                    <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-brand-100 dark:bg-brand-950/60 text-brand-700 dark:text-brand-300">
                      {actionLogs.length}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('history')}
                  className={`flex-1 py-1.5 px-2 rounded-lg flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    activeTab === 'history'
                      ? 'bg-white dark:bg-surface-800 text-slate-900 dark:text-white shadow-2xs'
                      : 'text-slate-500 dark:text-zinc-400 hover:text-slate-800 dark:hover:text-white'
                  }`}
                >
                  <MessageSquare className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                  <span>Chat History</span>
                  {sessions.length > 0 && (
                    <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300">
                      {sessions.length}
                    </span>
                  )}
                </button>
              </div>

              {/* Filter / Search within Right Panel */}
              <div className="relative mt-2.5">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  placeholder={activeTab === 'logs' ? "Filter action logs..." : "Search past conversations..."}
                  className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-surface-700 bg-white dark:bg-surface-800 text-slate-800 dark:text-surface-100 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-brand-400"
                />
              </div>
            </div>

            {/* Tab 1: Chat History (ChatGPT Sessions) */}
            {activeTab === 'history' && (
              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain custom-scrollbar p-3 space-y-2">
                <div className="flex items-center justify-between pb-1 px-1">
                  <span className="text-[11px] font-bold text-slate-500 dark:text-zinc-400 uppercase tracking-wider">
                    Past Conversations
                  </span>
                  <button
                    type="button"
                    onClick={handleNewChat}
                    className="text-[11px] text-brand-600 dark:text-brand-400 font-bold hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" /> New
                  </button>
                </div>

                {filteredSessions.length === 0 ? (
                  <div className="text-center py-8 text-xs text-slate-400 dark:text-zinc-500">
                    <MessageSquare className="w-8 h-8 mx-auto mb-2 text-slate-300 dark:text-surface-700" />
                    <span>No saved conversations yet.</span>
                    <p className="text-[11px] mt-1 text-slate-400">Ask a question to start your first session.</p>
                  </div>
                ) : (
                  filteredSessions.map((s) => {
                    const isActive = s.id === activeSessionId;
                    return (
                      <div
                        key={s.id}
                        onClick={() => handleSelectSession(s)}
                        className={`group p-2.5 rounded-xl border text-xs cursor-pointer transition-all flex items-start justify-between gap-2 ${
                          isActive
                            ? 'bg-brand-50/80 dark:bg-brand-950/40 border-brand-300 dark:border-brand-800 text-brand-950 dark:text-brand-100 shadow-2xs'
                            : 'bg-white dark:bg-surface-800/60 border-slate-100 dark:border-surface-700/60 hover:bg-slate-50 dark:hover:bg-surface-800 text-slate-700 dark:text-surface-200'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 mb-1">
                            <MessageSquare className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-brand-600 dark:text-brand-400' : 'text-slate-400'}`} />
                            <span className="font-bold truncate block">{s.title || 'Conversation'}</span>
                          </div>
                          <div className="flex items-center gap-2 text-[10px] text-slate-400 dark:text-zinc-500">
                            <span>{s.messages?.length || 0} messages</span>
                            <span>•</span>
                            <span>{formatTimeAgo(s.lastUpdated || s.createdAt)}</span>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={(e) => handleDeleteSession(e, s.id)}
                          className="opacity-0 group-hover:opacity-100 p-1 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-all cursor-pointer"
                          title="Delete thread"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {/* Tab 2: Action Logs & What You Have Done */}
            {activeTab === 'logs' && (
              <div className="flex-1 flex flex-col min-h-0">
                <div className="flex items-center justify-between p-2.5 px-3 border-b border-slate-100 dark:border-surface-800/80 text-[11px] font-bold text-slate-500 dark:text-zinc-400">
                  <span className="uppercase tracking-wider">System & Action History</span>
                  <button
                    type="button"
                    onClick={fetchActionLogs}
                    className="hover:text-slate-800 dark:hover:text-white flex items-center gap-1 cursor-pointer"
                    title="Refresh action logs"
                  >
                    <RefreshCw className={`w-3 h-3 ${loadingLogs ? 'animate-spin text-brand-500' : ''}`} />
                    <span>Refresh</span>
                  </button>
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain custom-scrollbar p-3 space-y-2">
                  {filteredLogs.length === 0 ? (
                    <div className="text-center py-8 text-xs text-slate-400 dark:text-zinc-500">
                      <History className="w-8 h-8 mx-auto mb-2 text-slate-300 dark:text-surface-700" />
                      <span>No action logs recorded yet.</span>
                      <p className="text-[11px] mt-1 text-slate-400">Actions like deleting renewals, drafting quotes, or audits appear here.</p>
                    </div>
                  ) : (
                    filteredLogs.map((log, idx) => {
                      const isQuote = log.action === 'create_quote' || log.entity_type === 'quotation';
                      const isDelete = log.action === 'delete_soft';
                      const isRestore = log.action === 'restore';
                      const isNl = log.action === 'nl_query';

                      let badgeColor = 'bg-slate-100 text-slate-700 dark:bg-surface-700 dark:text-zinc-300';
                      let icon = <CheckCircle2 className="w-3.5 h-3.5 text-slate-500" />;
                      let label = log.action;

                      if (isQuote) {
                        badgeColor = 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/40 dark:text-purple-300 dark:border-purple-800';
                        icon = <FileText className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />;
                        label = 'Quote Drafted';
                      } else if (isDelete) {
                        badgeColor = 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800';
                        icon = <Trash2 className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />;
                        label = 'Moved to Trash';
                      } else if (isRestore) {
                        badgeColor = 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800';
                        icon = <RotateCcw className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />;
                        label = 'Restored';
                      } else if (isNl) {
                        badgeColor = 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800';
                        icon = <BrainCircuit className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />;
                        label = 'AI Query';
                      }

                      return (
                        <div
                          key={log.id || idx}
                          className="p-2.5 rounded-xl border border-slate-200/80 dark:border-surface-700/80 bg-white dark:bg-surface-800/80 hover:border-slate-300 dark:hover:border-surface-600 transition-all text-xs shadow-2xs space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-1.5">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border flex items-center gap-1 ${badgeColor}`}>
                              {icon}
                              {label}
                            </span>
                            <span className="text-[10px] text-slate-400 dark:text-zinc-500">
                              {formatTimeAgo(log.created_at)}
                            </span>
                          </div>

                          <p className="text-xs font-semibold text-slate-800 dark:text-surface-100 leading-snug">
                            {log.details || log.entity_id || 'System action executed'}
                          </p>

                          <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-zinc-400 pt-1 border-t border-slate-100 dark:border-surface-700/50">
                            <span className="truncate">
                              By: <strong className="text-slate-700 dark:text-surface-200">{log.full_name || 'Remi Autonomous'}</strong>
                            </span>

                            {isQuote && (
                              <button
                                type="button"
                                onClick={() => nav('/quotations')}
                                className="text-brand-600 dark:text-brand-400 font-bold hover:underline flex items-center gap-0.5 cursor-pointer"
                              >
                                <span>Desk</span>
                                <ExternalLink className="w-3 h-3" />
                              </button>
                            )}

                            {isDelete && (
                              <button
                                type="button"
                                onClick={() => nav('/trash')}
                                className="text-rose-600 dark:text-rose-400 font-bold hover:underline flex items-center gap-0.5 cursor-pointer"
                              >
                                <span>Trash</span>
                                <ExternalLink className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}
