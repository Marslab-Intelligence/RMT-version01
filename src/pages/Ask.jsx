import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowDown, BrainCircuit, Check, ChevronDown, ChevronUp, Clock3, Copy,
  Link2, Menu, MessageSquare, Plus, Search, Send, ShieldCheck, Sparkles, ThumbsDown,
  ThumbsUp, Trash2, X, Zap,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import ActionCard from '../components/common/ActionCard';
import RemiPresence from '../components/assistant/RemiPresence';
import RemiVoiceButton from '../components/assistant/RemiVoiceButton';
import NotificationBell from '../components/common/NotificationBell';
import './Ask.css';

const STARTERS = [
  { text: 'What needs my approval?', icon: ShieldCheck, tone: 'violet' },
  { text: 'Which renewals are at high risk?', icon: Zap, tone: 'rose' },
  { text: 'What is due in the next 30 days?', icon: Clock3, tone: 'amber' },
  { text: 'Think and analyze system health', icon: BrainCircuit, tone: 'blue' },
];

const timeAgo = (value) => {
  if (!value) return '';
  const seconds = Math.floor((Date.now() - new Date(value).getTime()) / 1000);
  if (seconds < 60) return 'now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`;
  if (seconds < 604800) return `${Math.floor(seconds / 86400)}d`;
  return new Date(value).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};

function FormattedText({ text }) {
  if (!text) return null;
  const lines = String(text).split('\n');
  return lines.map((line, lineIndex) => (
    <React.Fragment key={`${line}-${lineIndex}`}>
      {line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).filter(Boolean).map((part, partIndex) => {
        if (part.startsWith('**') && part.endsWith('**')) return <strong key={partIndex}>{part.slice(2, -2)}</strong>;
        if (part.startsWith('`') && part.endsWith('`')) return <code key={partIndex}>{part.slice(1, -1)}</code>;
        return <React.Fragment key={partIndex}>{part}</React.Fragment>;
      })}
      {lineIndex < lines.length - 1 && <br />}
    </React.Fragment>
  ));
}

function HistoryPanel({ sessions, activeId, onSelect, onDelete, onNew, onClose }) {
  const [search, setSearch] = useState('');
  const filtered = useMemo(() => sessions.filter((session) => session.title?.toLowerCase().includes(search.toLowerCase())), [sessions, search]);

  return (
    <aside className="remi-history" aria-label="Conversation history">
      <div className="remi-history__head">
        <div><span className="remi-eyebrow">Workspace</span><h2>Conversations</h2></div>
        <button type="button" className="remi-icon-button remi-history__close" onClick={onClose} aria-label="Close history"><X /></button>
      </div>
      <button type="button" className="remi-new-chat" onClick={onNew}><Plus /> New conversation</button>
      <label className="remi-history__search">
        <Search aria-hidden="true" />
        <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search conversations" />
      </label>
      <div className="remi-history__list custom-scrollbar">
        {filtered.length === 0 ? (
          <div className="remi-history__empty"><MessageSquare /><p>{search ? 'No matching conversations' : 'Your conversations will live here.'}</p></div>
        ) : filtered.map((session) => (
          <div
            key={session.id}
            role="button"
            tabIndex={0}
            className={`remi-history__item ${activeId === session.id ? 'is-active' : ''}`}
            onClick={() => onSelect(session)}
            onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onSelect(session); } }}
          >
            <span className="remi-history__glyph"><MessageSquare /></span>
            <span className="remi-history__copy"><strong>{session.title}</strong><small>{timeAgo(session.lastUpdated)}</small></span>
            <span
              role="button" tabIndex={0} className="remi-history__delete" aria-label={`Delete ${session.title}`}
              onClick={(event) => { event.stopPropagation(); onDelete(session.id); }}
              onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); onDelete(session.id); } }}
            ><Trash2 /></span>
          </div>
        ))}
      </div>
      <div className="remi-history__foot"><span className="remi-status-dot" /> Remi is connected to live RMT data</div>
    </aside>
  );
}

function DataTable({ message, send }) {
  if (!message.table?.rows?.length) return null;
  return (
    <div className="remi-table-wrap">
      <table>
        <thead><tr>{message.table.columns.map((column) => <th key={column}>{column}</th>)}{message.intent === 'pending_approvals' && <th>Action</th>}</tr></thead>
        <tbody>{message.table.rows.map((row, rowIndex) => (
          <tr key={rowIndex}>
            {row.map((cell, cellIndex) => <td key={cellIndex}>{String(cell)}</td>)}
            {message.intent === 'pending_approvals' && <td><div className="remi-table-actions"><button onClick={() => send(`approve step ${row[0]}`)}>Approve</button><button onClick={() => send(`reject step ${row[0]}`)}>Reject</button></div></td>}
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

export default function Ask() {
  const { token, getValidToken, user } = useAuth();
  const navigate = useNavigate();
  const [sessions, setSessions] = useState(() => {
    try { return JSON.parse(localStorage.getItem('rmt_ask_chat_sessions')) || []; } catch { return []; }
  });
  const [activeId, setActiveId] = useState(() => localStorage.getItem('rmt_ask_active_session_id') || `session-${Date.now()}`);
  const [messages, setMessages] = useState(() => {
    try {
      const stored = JSON.parse(localStorage.getItem('rmt_ask_chat_sessions')) || [];
      const current = stored.find((session) => session.id === localStorage.getItem('rmt_ask_active_session_id'));
      return current?.messages || [];
    } catch { return []; }
  });
  const [context, setContext] = useState(() => {
    try {
      const stored = JSON.parse(localStorage.getItem('rmt_ask_chat_sessions')) || [];
      return stored.find((session) => session.id === localStorage.getItem('rmt_ask_active_session_id'))?.context || {};
    } catch { return {}; }
  });
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(() => window.innerWidth >= 900);
  const [expanded, setExpanded] = useState({});
  const [feedback, setFeedback] = useState({});
  const [copied, setCopied] = useState(null);
  const [showJump, setShowJump] = useState(false);
  const threadRef = useRef(null);
  const inputRef = useRef(null);
  const canOpenEvidence = user?.role !== 'ceo';

  useEffect(() => {
    localStorage.setItem('rmt_ask_active_session_id', activeId);
    if (!messages.length) return;
    setSessions((previous) => {
      const first = messages.find((message) => message.role === 'user')?.text || 'New conversation';
      const title = first.length > 44 ? `${first.slice(0, 44)}…` : first;
      const nextSession = { id: activeId, title, lastUpdated: Date.now(), messages, context };
      const next = [nextSession, ...previous.filter((session) => session.id !== activeId)].slice(0, 30);
      localStorage.setItem('rmt_ask_chat_sessions', JSON.stringify(next));
      return next;
    });
  }, [messages, activeId, context]);

  const scrollToEnd = useCallback((behavior = 'smooth') => {
    const thread = threadRef.current;
    if (thread) thread.scrollTo({ top: thread.scrollHeight, behavior });
  }, []);

  useEffect(() => { scrollToEnd(messages.length < 2 ? 'auto' : 'smooth'); }, [messages, busy, scrollToEnd]);

  const newChat = () => {
    setActiveId(`session-${Date.now()}`); setMessages([]); setContext({}); setExpanded({}); setFeedback({}); setInput('');
    if (window.innerWidth < 900) setHistoryOpen(false);
    window.setTimeout(() => inputRef.current?.focus(), 80);
  };

  const selectSession = (session) => {
    setActiveId(session.id); setMessages(session.messages || []); setContext(session.context || {}); setExpanded({});
    if (window.innerWidth < 900) setHistoryOpen(false);
  };

  const deleteSession = (sessionId) => {
    const next = sessions.filter((session) => session.id !== sessionId);
    setSessions(next); localStorage.setItem('rmt_ask_chat_sessions', JSON.stringify(next));
    if (sessionId === activeId) newChat();
  };

  const send = useCallback(async (value) => {
    const question = (value ?? input).trim();
    if (!question || busy) return;
    setInput('');
    setMessages((current) => [...current, { id: `user-${Date.now()}`, role: 'user', text: question, createdAt: Date.now() }]);
    setBusy(true);
    try {
      const authToken = (await getValidToken?.()) || token;
      const response = await fetch('/api/assistant/ask', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({ question, context }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Remi could not complete that request.');
      const id = `remi-${Date.now()}`;
      setContext(data.context || {});
      setMessages((current) => [...current, { id, role: 'assistant', query: question, createdAt: Date.now(), ...data }]);
      if (data.thinking?.steps?.length) setExpanded((current) => ({ ...current, [id]: true }));
    } catch (error) {
      setMessages((current) => [...current, { id: `error-${Date.now()}`, role: 'assistant', answer: error.message, error: true, createdAt: Date.now() }]);
    } finally {
      setBusy(false); window.setTimeout(() => inputRef.current?.focus(), 80);
    }
  }, [input, busy, context, getValidToken, token]);

  const rate = async (message, positive) => {
    if (!message.query || feedback[message.id]) return;
    setFeedback((current) => ({ ...current, [message.id]: positive ? 'up' : 'down' }));
    try {
      const authToken = (await getValidToken?.()) || token;
      await fetch('/api/assistant/feedback', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` }, body: JSON.stringify({ question: message.query, isPositive: positive }) });
    } catch { /* Feedback is intentionally non-blocking. */ }
  };

  const copyAnswer = async (message) => {
    await navigator.clipboard.writeText(message.answer || ''); setCopied(message.id);
    window.setTimeout(() => setCopied(null), 1600);
  };

  const onThreadScroll = (event) => {
    const element = event.currentTarget;
    setShowJump(element.scrollHeight - element.scrollTop - element.clientHeight > 180);
  };

  const onInput = (event) => {
    setInput(event.target.value);
    event.target.style.height = 'auto';
    event.target.style.height = `${Math.min(event.target.scrollHeight, 144)}px`;
  };

  return (
    <div className="remi-page">
      {historyOpen && <><div className="remi-history-scrim" onClick={() => setHistoryOpen(false)} aria-hidden="true" /><HistoryPanel sessions={sessions} activeId={activeId} onSelect={selectSession} onDelete={deleteSession} onNew={newChat} onClose={() => setHistoryOpen(false)} /></>}
      <main className="remi-chat">
        <header className="remi-chat__header">
          <div className="remi-chat__identity">
            <button type="button" className="remi-icon-button" onClick={() => setHistoryOpen((open) => !open)} aria-label="Toggle conversation history"><Menu /></button>
            <RemiPresence mode={busy ? 'thinking' : 'idle'} size="mini" interactive={false} />
            <div><div className="remi-chat__title"><h1>Remi</h1><span className="remi-live"><i /> Live</span></div><p>{busy ? 'Thinking through your RMT data…' : 'Your renewal intelligence partner'}</p></div>
          </div>
          <div className="remi-chat__tools">
            <RemiVoiceButton />
            <NotificationBell />
            <button type="button" className="remi-header-new" onClick={newChat}><Plus /> <span>New chat</span></button>
          </div>
        </header>

        <section className="remi-thread custom-scrollbar" ref={threadRef} onScroll={onThreadScroll} aria-live="polite">
          <div className="remi-thread__inner">
            {messages.length === 0 ? (
              <div className="remi-welcome">
                <RemiPresence mode="idle" label="Remi is ready. Select to change expression." />
                <span className="remi-eyebrow">Renewal intelligence, with personality</span>
                <h2>Hi {user?.name?.split(' ')[0] || 'there'}, what should we solve?</h2>
                <p>Ask naturally. Remi can investigate risk, explain portfolio changes, prepare actions, and keep the evidence attached.</p>
                <div className="remi-starters">
                  {STARTERS.map(({ text, icon: Icon, tone }) => <button key={text} type="button" data-tone={tone} onClick={() => send(text)}><span><Icon /></span><strong>{text}</strong><em>Ask Remi</em></button>)}
                </div>
              </div>
            ) : messages.map((message) => message.role === 'user' ? (
              <article key={message.id} className="remi-message remi-message--user"><div className="remi-user-bubble">{message.text}</div><small>You · {new Date(message.createdAt || Date.now()).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</small></article>
            ) : (
              <article key={message.id} className={`remi-message remi-message--assistant ${message.error ? 'is-error' : ''}`}>
                <RemiPresence mode={message.error ? 'error' : 'speaking'} size="mini" interactive={false} />
                <div className="remi-answer">
                  <div className="remi-answer__meta"><strong>Remi</strong><span>{message.error ? 'Needs attention' : 'Answer'}</span></div>
                  <div className="remi-answer__body"><FormattedText text={message.answer} /></div>
                  {message.thinking?.steps?.length > 0 && <div className="remi-reasoning"><button type="button" onClick={() => setExpanded((current) => ({ ...current, [message.id]: !current[message.id] }))}><span><BrainCircuit /> How Remi reasoned {message.thinking.durationMs ? `· ${message.thinking.durationMs}ms` : ''}</span>{expanded[message.id] ? <ChevronUp /> : <ChevronDown />}</button>{expanded[message.id] && <ol>{message.thinking.steps.map((step, index) => <li key={index}><span>{index + 1}</span>{step}</li>)}</ol>}</div>}
                  {message.actionCard && <div className="remi-action-card"><ActionCard card={message.actionCard} /></div>}
                  <DataTable message={message} send={send} />
                  {canOpenEvidence && message.evidence?.length > 0 && <div className="remi-evidence"><span><Link2 /> Sources</span>{message.evidence.slice(0, 6).map((item) => <button key={item.id} type="button" onClick={() => navigate(`/renewals/${item.id}`)}>{item.label}</button>)}</div>}
                  <div className="remi-answer__tools">
                    <button type="button" onClick={() => copyAnswer(message)}>{copied === message.id ? <Check /> : <Copy />}<span>{copied === message.id ? 'Copied' : 'Copy'}</span></button>
                    {message.query && <><button type="button" className={feedback[message.id] === 'up' ? 'is-selected' : ''} onClick={() => rate(message, true)} aria-label="Helpful"><ThumbsUp /></button><button type="button" className={feedback[message.id] === 'down' ? 'is-selected' : ''} onClick={() => rate(message, false)} aria-label="Not helpful"><ThumbsDown /></button></>}
                  </div>
                  {message.followUps?.length > 0 && <div className="remi-followups">{message.followUps.map((followUp) => <button key={followUp} type="button" onClick={() => send(followUp)}>{followUp}</button>)}</div>}
                </div>
              </article>
            ))}
            {busy && <article className="remi-message remi-message--assistant remi-message--thinking"><RemiPresence mode="thinking" size="mini" interactive={false} /><div className="remi-thinking"><span /><span /><span /><p>Connecting the dots</p></div></article>}
          </div>
          <button type="button" className={`remi-jump ${showJump ? 'is-visible' : ''}`} onClick={() => scrollToEnd()}><ArrowDown /> Newest</button>
        </section>

        <footer className="remi-composer-wrap">
          <form className="remi-composer" onSubmit={(event) => { event.preventDefault(); send(); }}>
            <textarea ref={inputRef} rows="1" value={input} onChange={onInput} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); send(); } }} placeholder="Ask Remi anything about renewals…" aria-label="Message Remi" maxLength={1000} />
            <div className="remi-composer__bottom"><span><Sparkles /> Live RMT context</span><div><small>{input.length ? `${input.length}/1000` : 'Enter to send · Shift + Enter for a new line'}</small><button type="submit" disabled={!input.trim() || busy} aria-label="Send message"><Send /></button></div></div>
          </form>
          <p className="remi-disclaimer">Remi can make mistakes. Review important financial and renewal actions.</p>
        </footer>
      </main>
    </div>
  );
}
