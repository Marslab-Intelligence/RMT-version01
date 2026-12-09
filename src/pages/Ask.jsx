import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity, ArrowDown, ArrowUpRight, BrainCircuit, Check, Clock3, Command,
  Copy, FileText, Layers3, Link2, MessageSquare, PanelRight, PanelRightClose,
  Plus, Radar, Search, Send, ShieldCheck, SlidersHorizontal, Sparkles, Square,
  Trash2, Wrench, X, Zap,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuth } from '../context/AuthContext';
import { useRemiChat } from '../context/RemiChatContext';
import ActionCard from '../components/common/ActionCard';
import CopyPromptButton from '../components/assistant/CopyPromptButton';
import RemiArtifactPreview from '../components/assistant/RemiArtifactPreview';
import RemiDocumentButton from '../components/assistant/RemiDocumentButton';
import RemiPresence from '../components/assistant/RemiPresence';
import RemiResponse from '../components/assistant/RemiResponse';
import RemiVoiceButton from '../components/assistant/RemiVoiceButton';
import { RemiSettingsPanel, RemiTasksPanel } from '../components/assistant/RemiWorkspacePanels';
import NotificationBell from '../components/common/NotificationBell';
import { formatCurrency } from '../utils/formatters';
import './Ask.css';

const PLAYBOOKS = [
  {
    cmd: '/dashboard',
    title: 'Executive Pulse',
    desc: 'Live portfolio KPIs, risk mix & operational queue',
    prompt: 'Show my dashboard',
    icon: Sparkles,
    tone: 'violet',
  },
  {
    cmd: '/approvals',
    title: 'Approval Queue',
    desc: 'Pending agent steps & actions awaiting sign-off',
    prompt: 'What needs my approval?',
    icon: ShieldCheck,
    tone: 'emerald',
  },
  {
    cmd: '/risk',
    title: 'Risk Triage',
    desc: 'High & critical risk accounts needing immediate action',
    prompt: 'Which renewals are at high risk?',
    icon: Zap,
    tone: 'rose',
  },
  {
    cmd: '/due',
    title: '30-Day Horizon',
    desc: 'Contracts approaching renewal over the next 30 days',
    prompt: 'What is due in the next 30 days?',
    icon: Clock3,
    tone: 'amber',
  },
  {
    cmd: '/health',
    title: 'System Diagnostics',
    desc: 'Anomaly scan, overdue follow-ups & billing gaps',
    prompt: 'Think and analyze system health',
    icon: BrainCircuit,
    tone: 'blue',
  },
  {
    cmd: '/tools',
    title: 'Tool Arsenal',
    desc: 'Inspect autonomous capabilities & permission scope',
    prompt: 'What tools can you use?',
    icon: Wrench,
    tone: 'indigo',
  },
];

const SLASH_COMMANDS = [
  ...PLAYBOOKS,
  {
    cmd: '/combined',
    title: 'Renewals and Unpaid Invoices',
    desc: 'Review renewals due this week and download both reports in Excel',
    prompt: 'Show renewals due this week and unpaid invoices, then export the combined report as Excel',
    icon: Layers3,
    tone: 'violet',
  },
  {
    cmd: '/excel',
    title: 'Daily Snapshot in Excel',
    desc: 'Download today’s renewal snapshot as a workbook',
    prompt: 'Give me today’s RMT snapshot in Excel',
    icon: FileText,
    tone: 'emerald',
  },
  {
    cmd: '/briefing',
    title: 'Portfolio Briefing',
    desc: 'Full morning summary across active renewals & exposure',
    prompt: 'Give me a portfolio briefing',
    icon: Layers3,
    tone: 'violet',
  },
  {
    cmd: '/lapsed',
    title: 'Lapsed Contracts',
    desc: 'Expired renewals that still need closure or recovery',
    prompt: 'Which renewals have lapsed?',
    icon: Activity,
    tone: 'rose',
  },
];

const STUDIO_MODES = [
  { id: 'studio', label: 'Studio', icon: Sparkles },
  { id: 'pulse', label: 'Pulse', icon: Radar },
  { id: 'watchers', label: 'Watchers', icon: Activity },
  { id: 'tune', label: 'Tune', icon: SlidersHorizontal },
];

const getGreeting = () => {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
};

const timeAgo = (value) => {
  if (!value) return '';
  const seconds = Math.floor((Date.now() - new Date(value).getTime()) / 1000);
  if (seconds < 60) return 'now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`;
  if (seconds < 604800) return `${Math.floor(seconds / 86400)}d`;
  return new Date(value).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};

function SessionsDrawer({ open, sessions, activeId, onSelect, onDelete, onNew, onClose }) {
  const [search, setSearch] = useState('');
  const filtered = useMemo(
    () => sessions.filter((s) => s.title?.toLowerCase().includes(search.toLowerCase())),
    [sessions, search],
  );

  if (!open) return null;

  return (
    <>
      <div className="remi-drawer-scrim" onClick={onClose} aria-hidden="true" />
      <aside className="remi-drawer" aria-label="Conversation threads">
        <div className="remi-drawer__head">
          <div>
            <span className="remi-eyebrow">Memory Archive</span>
            <h2>Threads</h2>
          </div>
          <button type="button" className="remi-icon-btn" onClick={onClose} aria-label="Close threads">
            <X />
          </button>
        </div>

        <button type="button" className="remi-drawer__new" onClick={onNew}>
          <Plus /> Start fresh thread
        </button>

        <label className="remi-drawer__search">
          <Search aria-hidden="true" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter threads…"
            aria-label="Filter conversation threads"
          />
        </label>

        <div className="remi-drawer__list custom-scrollbar">
          {filtered.length === 0 ? (
            <div className="remi-drawer__empty">
              <MessageSquare />
              <p>{search ? 'No matching threads' : 'Saved briefings & investigations appear here.'}</p>
            </div>
          ) : (
            filtered.map((session) => (
              <div
                key={session.id}
                className={`remi-thread-card ${activeId === session.id ? 'is-active' : ''}`}
              >
                <button
                  type="button"
                  className="remi-thread-card__select"
                  onClick={() => onSelect(session)}
                >
                  <span className="remi-thread-card__dot" aria-hidden="true" />
                  <span className="remi-thread-card__body">
                    <strong>{session.title}</strong>
                    <small>
                      {session.messages?.length || 0} msgs · {timeAgo(session.lastUpdated)}
                    </small>
                  </span>
                </button>
                <button
                  type="button"
                  className="remi-thread-card__del"
                  aria-label={`Delete ${session.title}`}
                  onClick={() => onDelete(session.id)}
                >
                  <Trash2 />
                </button>
              </div>
            ))
          )}
        </div>

        <div className="remi-drawer__foot">
          <span className="remi-status-dot" />
          <span>Synced to live workspace telemetry</span>
        </div>
      </aside>
    </>
  );
}

function DataTable({ message, send }) {
  if (!message.table?.rows?.length) return null;
  return (
    <div className="remi-table-wrap">
      <table>
        <thead>
          <tr>
            {message.table.columns.map((column) => (
              <th key={column}>{column}</th>
            ))}
            {message.intent === 'pending_approvals' && <th>Action</th>}
          </tr>
        </thead>
        <tbody>
          {message.table.rows.map((row, rowIndex) => (
            <tr key={rowIndex}>
              {row.map((cell, cellIndex) => (
                <td key={cellIndex}>{String(cell)}</td>
              ))}
              {message.intent === 'pending_approvals' && (
                <td>
                  <div className="remi-table-actions">
                    <button type="button" onClick={() => send(`approve step ${row[0]}`)}>Approve</button>
                    <button type="button" onClick={() => send(`reject step ${row[0]}`)}>Reject</button>
                  </div>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PulseView({ alerts, loading, onRefresh, onInvestigate, onDraftQuote, draftingId, canOpenEvidence, onOpenRenewal }) {
  return (
    <section className="remi-pulse custom-scrollbar" aria-label="Live Portfolio Pulse">
      <div className="remi-pulse__inner">
        <header className="remi-pulse__hero">
          <div>
            <span className="remi-eyebrow">Proactive Intelligence Radar</span>
            <h2>Renewals requiring attention in the next 30 days</h2>
            <p>Unquoted contracts sorted by expiry urgency and risk score. Trigger Remi to investigate or auto-draft a quote directly.</p>
          </div>
          <button type="button" className="remi-pill-btn" onClick={onRefresh} disabled={loading}>
            <Radar /> {loading ? 'Scanning…' : 'Rescan Radar'}
          </button>
        </header>

        {alerts.length === 0 ? (
          <div className="remi-pulse__empty">
            <Sparkles />
            <h3>{loading ? 'Scanning live renewal portfolio…' : 'Clear horizon'}</h3>
            <p>No unquoted renewals expiring in the next 30 days.</p>
          </div>
        ) : (
          <div className="remi-pulse__grid">
            {alerts.map((alert) => (
              <article key={alert.renewalId} className="remi-alert-card" data-urgency={alert.urgency}>
                <div className="remi-alert-card__top">
                  <span className={`remi-urgency-tag is-${alert.urgency}`}>{alert.urgency}</span>
                  <span className="remi-alert-card__id">{alert.uniqueId}</span>
                </div>
                <h3>{alert.clientName}</h3>
                <p className="remi-alert-card__service">{alert.service}</p>

                <div className="remi-alert-card__stats">
                  <div>
                    <small>Due in</small>
                    <strong>{alert.daysLeft === 0 ? 'Today' : `${alert.daysLeft}d`}</strong>
                  </div>
                  <div>
                    <small>Value</small>
                    <strong>{formatCurrency(alert.value)}</strong>
                  </div>
                  <div>
                    <small>Risk</small>
                    <strong>{alert.riskScore}/100</strong>
                  </div>
                </div>

                <p className="remi-alert-card__note">{alert.recommendation}</p>

                <div className="remi-alert-card__actions">
                  <button
                    type="button"
                    className="remi-alert-btn is-primary"
                    onClick={() => onInvestigate(`Analyze ${alert.clientName} (${alert.uniqueId}) renewal risk and suggest next steps`)}
                  >
                    <Sparkles /> Ask Remi
                  </button>
                  <button
                    type="button"
                    className="remi-alert-btn"
                    disabled={draftingId === alert.renewalId}
                    onClick={() => onDraftQuote(alert)}
                  >
                    <FileText /> {draftingId === alert.renewalId ? 'Drafting…' : 'Auto-Draft Quote'}
                  </button>
                  {canOpenEvidence && (
                    <button
                      type="button"
                      className="remi-alert-btn is-ghost"
                      onClick={() => onOpenRenewal(alert.renewalId)}
                      aria-label={`Open ${alert.clientName} renewal`}
                    >
                      <ArrowUpRight />
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

function ContextRail({ open, onClose, alerts, sessionSources, activeClient, canOpenEvidence, onInvestigate, onOpenRenewal }) {
  if (!open) return null;

  return (
    <aside className="remi-rail custom-scrollbar" aria-label="Live RMT Context and Radar">
      <div className="remi-rail__head">
        <div>
          <span className="remi-eyebrow">Live Context</span>
          <h3>Intelligence Radar</h3>
        </div>
        <button type="button" className="remi-icon-btn" onClick={onClose} aria-label="Collapse radar panel">
          <X />
        </button>
      </div>

      <div className="remi-rail__section">
        <span className="remi-rail__label">Active Scope</span>
        <div className="remi-scope-card">
          <span className="remi-status-dot" />
          <div>
            <strong>{activeClient ? activeClient : 'Full Portfolio Scope'}</strong>
            <small>{activeClient ? 'Thread focused on this client' : 'Querying all accessible renewals'}</small>
          </div>
        </div>
      </div>

      <div className="remi-rail__section">
        <div className="remi-rail__section-head">
          <span className="remi-rail__label">Proactive Signals</span>
          <span className="remi-count-chip">{alerts.length}</span>
        </div>
        {alerts.length === 0 ? (
          <p className="remi-rail__muted">No urgent unquoted renewals in the 30-day window.</p>
        ) : (
          <div className="remi-rail__alerts">
            {alerts.slice(0, 4).map((alert) => (
              <button
                key={alert.renewalId}
                type="button"
                className="remi-rail__alert"
                onClick={() => onInvestigate(`Tell me about ${alert.clientName} (${alert.uniqueId})`)}
              >
                <div className="remi-rail__alert-top">
                  <span className={`remi-urgency-dot is-${alert.urgency}`} />
                  <strong>{alert.clientName}</strong>
                  <span>{alert.daysLeft === 0 ? 'Today' : `${alert.daysLeft}d`}</span>
                </div>
                <small>{alert.service} · {formatCurrency(alert.value)}</small>
              </button>
            ))}
          </div>
        )}
      </div>

      {canOpenEvidence && (
        <div className="remi-rail__section">
          <div className="remi-rail__section-head">
            <span className="remi-rail__label">Session Sources</span>
            <span className="remi-count-chip">{sessionSources.length}</span>
          </div>
          {sessionSources.length === 0 ? (
            <p className="remi-rail__muted">Records referenced by Remi in this thread will collect here.</p>
          ) : (
            <div className="remi-rail__sources">
              {sessionSources.map((src) => (
                <button
                  key={src.id}
                  type="button"
                  className="remi-source-link"
                  onClick={() => onOpenRenewal(src.id)}
                >
                  <Link2 />
                  <span>{src.label}</span>
                  <ArrowUpRight />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </aside>
  );
}

export default function Ask() {
  const { user, authFetch } = useAuth();
  const {
    sessions, activeSessionId: activeId, messages, busy, profile,
    startChat, selectChat, deleteChat, sendQuestion, stopReply,
  } = useRemiChat();
  const navigate = useNavigate();

  const [mode, setMode] = useState('studio');
  const [input, setInput] = useState('');
  const [threadsOpen, setThreadsOpen] = useState(false);
  const [railOpen, setRailOpen] = useState(() => window.innerWidth >= 1220);
  const [expanded, setExpanded] = useState({});
  const [copied, setCopied] = useState(null);
  const [showJump, setShowJump] = useState(false);
  const [alerts, setAlerts] = useState([]);
  const [alertsLoading, setAlertsLoading] = useState(false);
  const [modelOnline, setModelOnline] = useState(true);
  const [draftingId, setDraftingId] = useState(null);
  const [slashIndex, setSlashIndex] = useState(0);
  const [previewArtifact, setPreviewArtifact] = useState(null);
  const [previewExpanded, setPreviewExpanded] = useState(false);

  const threadRef = useRef(null);
  const inputRef = useRef(null);
  const canOpenEvidence = user?.role !== 'ceo';
  const firstName = user?.name?.split(' ')[0] || user?.fullName?.split(' ')[0] || 'there';

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeId),
    [sessions, activeId],
  );

  const threadArtifacts = useMemo(
    () => messages.filter((m) => m.artifact).map((m) => m.artifact),
    [messages],
  );

  const sessionSources = useMemo(() => {
    const map = new Map();
    for (const m of messages) {
      if (Array.isArray(m.evidence)) {
        for (const ev of m.evidence) {
          if (ev?.id && !map.has(ev.id)) map.set(ev.id, ev);
        }
      }
    }
    return Array.from(map.values());
  }, [messages]);

  const slashSuggestions = useMemo(() => {
    if (!input.startsWith('/')) return [];
    const needle = input.slice(1).toLowerCase().trim();
    return SLASH_COMMANDS.filter(
      (c) => !needle || c.cmd.slice(1).includes(needle) || c.title.toLowerCase().includes(needle),
    );
  }, [input]);

  const showSlashMenu = mode === 'studio' && input.startsWith('/') && slashSuggestions.length > 0 && !input.includes('\n');

  useEffect(() => {
    setSlashIndex(0);
  }, [input]);

  useEffect(() => {
    if (!threadsOpen && !previewArtifact) return undefined;
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      if (threadsOpen) setThreadsOpen(false);
      else if (previewArtifact) setPreviewArtifact(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [threadsOpen, previewArtifact]);

  const loadTelemetry = useCallback(async (signal) => {
    setAlertsLoading(true);
    try {
      const [alertsRes, healthRes] = await Promise.all([
        authFetch('/api/assistant/proactive-alerts', { signal }).catch(() => null),
        authFetch('/api/assistant/health', { signal }).catch(() => null),
      ]);
      if (alertsRes?.ok) {
        const data = await alertsRes.json();
        setAlerts(Array.isArray(data.alerts) ? data.alerts : []);
      }
      if (healthRes?.ok) {
        const h = await healthRes.json();
        setModelOnline(h.model !== 'offline');
      }
    } catch {
      // Non-blocking background radar fetch
    } finally {
      setAlertsLoading(false);
    }
  }, [authFetch]);

  useEffect(() => {
    const controller = new AbortController();
    loadTelemetry(controller.signal);
    return () => controller.abort();
  }, [loadTelemetry]);

  const scrollToEnd = useCallback((behavior = 'smooth') => {
    const thread = threadRef.current;
    if (thread) thread.scrollTo({ top: thread.scrollHeight, behavior });
  }, []);

  useEffect(() => {
    if (mode === 'studio') scrollToEnd(messages.length < 2 ? 'auto' : 'smooth');
  }, [messages, busy, mode, scrollToEnd]);

  const newChat = () => {
    startChat();
    setExpanded({});
    setInput('');
    setPreviewArtifact(null);
    setPreviewExpanded(false);
    setMode('studio');
    setThreadsOpen(false);
    inputRef.current?.focus();
  };

  const selectSession = (session) => {
    selectChat(session.id);
    setExpanded({});
    setPreviewArtifact(null);
    setPreviewExpanded(false);
    setMode('studio');
    setThreadsOpen(false);
  };

  const handleDeleteChat = (id) => {
    if (id === activeId) {
      setPreviewArtifact(null);
      setPreviewExpanded(false);
    }
    deleteChat(id);
  };

  const send = (value = input) => {
    const resolved = value.startsWith('/')
      ? (SLASH_COMMANDS.find((c) => c.cmd === value.trim().toLowerCase())?.prompt || value)
      : value;
    if (!sendQuestion(resolved)) return;
    setInput('');
    if (inputRef.current) inputRef.current.style.height = 'auto';
    setMode('studio');
    inputRef.current?.focus();
  };

  const handleDraftQuote = async (alert) => {
    setDraftingId(alert.renewalId);
    try {
      const res = await authFetch('/api/assistant/execute-action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'build_quotation', renewalId: alert.renewalId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not draft quotation.');
      toast.success(data.message || `Quotation drafted for ${alert.clientName}`);
      loadTelemetry();
    } catch (err) {
      toast.error(err.message || 'Quotation draft failed.');
    } finally {
      setDraftingId(null);
    }
  };

  const copyAnswer = async (message) => {
    await navigator.clipboard.writeText(message.text || '');
    setCopied(message.id);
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

  const handleComposerKeyDown = (event) => {
    if (showSlashMenu) {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setSlashIndex((i) => (i + 1) % slashSuggestions.length);
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        setSlashIndex((i) => (i - 1 + slashSuggestions.length) % slashSuggestions.length);
        return;
      }
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        const chosen = slashSuggestions[slashIndex];
        if (chosen) send(chosen.prompt);
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        setInput('');
        return;
      }
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      send();
    }
  };

  return (
    <div className="remi-page remi-studio">
      <div className="remi-ambient" aria-hidden="true" />

      <SessionsDrawer
        open={threadsOpen}
        sessions={sessions}
        activeId={activeId}
        onSelect={selectSession}
        onDelete={handleDeleteChat}
        onNew={newChat}
        onClose={() => setThreadsOpen(false)}
      />

      <div className="remi-shell">
        <header className="remi-topbar">
          <div className="remi-topbar__left">
            <button
              type="button"
              className={`remi-pill-btn ${threadsOpen ? 'is-active' : ''}`}
              onClick={() => setThreadsOpen((o) => !o)}
              aria-label="Toggle conversation threads"
            >
              <MessageSquare />
              <span>Threads</span>
              {sessions.length > 0 && <em className="remi-badge-num">{sessions.length}</em>}
            </button>

            <div className="remi-identity">
              <RemiPresence mode={busy ? 'thinking' : 'idle'} size="mini" />
              <div className="remi-identity__meta">
                <div className="remi-identity__row">
                  <h1>{profile.displayName}</h1>
                  <span className={`remi-live-pill ${modelOnline ? '' : 'is-offline'}`}>
                    <i /> {modelOnline ? 'Live' : 'Standby'}
                  </span>
                </div>
                <p>{busy ? 'Synthesizing live renewal telemetry…' : 'Renewal Intelligence Studio'}</p>
              </div>
            </div>
          </div>

          <nav className="remi-mode-tabs" aria-label="Remi workspace views">
            {STUDIO_MODES.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                className={`remi-mode-tab ${mode === id ? 'is-active' : ''}`}
                onClick={() => setMode(id)}
              >
                <Icon />
                <span>{label}</span>
                {id === 'pulse' && alerts.length > 0 && <em className="remi-badge-num is-hot">{alerts.length}</em>}
              </button>
            ))}
          </nav>

          <div className="remi-topbar__right">
            {mode === 'studio' && (
              <button
                type="button"
                className={`remi-icon-btn ${railOpen && !previewArtifact ? 'is-active' : ''}`}
                onClick={() => {
                  if (previewArtifact) {
                    setPreviewArtifact(null);
                    setRailOpen(true);
                  } else {
                    setRailOpen((o) => !o);
                  }
                }}
                aria-label={railOpen && !previewArtifact ? 'Hide intelligence radar' : 'Show intelligence radar'}
                title={railOpen && !previewArtifact ? 'Hide radar panel' : 'Show radar panel'}
              >
                {railOpen && !previewArtifact ? <PanelRightClose /> : <PanelRight />}
              </button>
            )}
            <RemiVoiceButton />
            <NotificationBell />
            <button type="button" className="remi-new-btn" onClick={newChat} aria-label="New thread">
              <Plus /> <span>New</span>
            </button>
          </div>
        </header>

        <div className="remi-workspace">
          {mode === 'pulse' ? (
            <PulseView
              alerts={alerts}
              loading={alertsLoading}
              onRefresh={() => loadTelemetry()}
              onInvestigate={(prompt) => send(prompt)}
              onDraftQuote={handleDraftQuote}
              draftingId={draftingId}
              canOpenEvidence={canOpenEvidence}
              onOpenRenewal={(rid) => navigate(`/renewals/${rid}`)}
            />
          ) : mode === 'watchers' ? (
            <div className="remi-panel-host">
              <RemiTasksPanel />
            </div>
          ) : mode === 'tune' ? (
            <div className="remi-panel-host">
              <RemiSettingsPanel />
            </div>
          ) : (
            <>
              <main className="remi-main">
                <section className="remi-feed custom-scrollbar" ref={threadRef} onScroll={onThreadScroll} aria-live="polite">
                  <div className="remi-feed__inner">
                    {messages.length === 0 ? (
                      <div className="remi-deck">
                        <div className="remi-hero-grid">
                          <section className="remi-hero-card">
                            <div className="remi-hero-orb">
                              <RemiPresence mode="idle" label="Remi neural core ready" />
                            </div>
                            <div className="remi-hero-copy">
                              <span className="remi-eyebrow">Command Studio</span>
                              <h2>{getGreeting()}, {firstName}.</h2>
                              <p>
                                Ask naturally or pick a playbook below. {profile.displayName} correlates live renewal risk,
                                billing gaps, approvals, and action workflows in real time.
                              </p>
                              <div className="remi-telemetry-strip">
                                <span><i className="is-emerald" /> Live RMT Data</span>
                                <span><i className={alerts.length ? 'is-amber' : 'is-emerald'} /> {alerts.length} Proactive Signal{alerts.length === 1 ? '' : 's'}</span>
                                <span><Command /> Type / for commands</span>
                              </div>
                            </div>
                          </section>

                          <aside className="remi-radar-card">
                            <div className="remi-radar-card__head">
                              <div>
                                <span className="remi-eyebrow">Live Radar</span>
                                <h3>Immediate Attention</h3>
                              </div>
                              <button type="button" className="remi-text-link" onClick={() => setMode('pulse')}>
                                Open Pulse <ArrowUpRight />
                              </button>
                            </div>
                            {alerts.length === 0 ? (
                              <div className="remi-radar-card__clear">
                                <Sparkles />
                                <p>{alertsLoading ? 'Scanning portfolio…' : 'No unquoted contracts due within 30 days.'}</p>
                              </div>
                            ) : (
                              <div className="remi-radar-card__list">
                                {alerts.slice(0, 2).map((alert) => (
                                  <button
                                    key={alert.renewalId}
                                    type="button"
                                    className="remi-radar-mini"
                                    onClick={() => send(`Analyze ${alert.clientName} (${alert.uniqueId}) renewal risk and recommend next action`)}
                                  >
                                    <div>
                                      <span className={`remi-urgency-dot is-${alert.urgency}`} />
                                      <strong>{alert.clientName}</strong>
                                    </div>
                                    <small>{alert.service} · {alert.daysLeft === 0 ? 'Due today' : `${alert.daysLeft}d left`} · {formatCurrency(alert.value)}</small>
                                  </button>
                                ))}
                              </div>
                            )}
                          </aside>
                        </div>

                        <div className="remi-playbooks-head">
                          <span className="remi-eyebrow">Intelligence Playbooks</span>
                          <small>Click any card or type its /command below</small>
                        </div>

                        <div className="remi-playbooks">
                          {PLAYBOOKS.map(({ cmd, title, desc, prompt, icon: Icon, tone }) => (
                            <button
                              key={cmd}
                              type="button"
                              className="remi-playbook"
                              data-tone={tone}
                              onClick={() => send(prompt)}
                            >
                              <div className="remi-playbook__top">
                                <span className="remi-playbook__icon"><Icon /></span>
                                <code className="remi-playbook__cmd">{cmd}</code>
                              </div>
                              <strong>{title}</strong>
                              <p>{desc}</p>
                              <span className="remi-playbook__go">Run playbook <ArrowUpRight /></span>
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <div className="remi-briefs">
                        {messages.map((message) =>
                          message.role === 'user' ? (
                            <article key={message.id} className="remi-inquiry">
                              <div className="remi-inquiry__pill">
                                <span className="remi-inquiry__who">You</span>
                                <p>{message.text}</p>
                                <time>
                                  {new Date(message.createdAt || Date.now()).toLocaleTimeString('en-IN', {
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })}
                                </time>
                                <CopyPromptButton text={message.text} />
                              </div>
                            </article>
                          ) : (
                            <article
                              key={message.id}
                              className={`remi-brief ${message.error ? 'is-error' : ''} ${message.visual?.kind === 'daily_dashboard' ? 'is-visual' : ''}`}
                            >
                              <div className="remi-brief__accent" aria-hidden="true" />
                              <div className="remi-brief__inner">
                                <header className="remi-brief__head">
                                  <div className="remi-brief__agent">
                                    <RemiPresence mode={message.error ? 'error' : 'speaking'} size="mini" />
                                    <strong>{profile.displayName}</strong>
                                    {message.error && <span className="remi-error-label">Needs attention</span>}
                                  </div>
                                  <div className="remi-brief__actions">
                                    <button
                                      type="button"
                                      className="remi-tool-btn"
                                      onClick={() => copyAnswer(message)}
                                      aria-label="Copy brief"
                                    >
                                      {copied === message.id ? <Check /> : <Copy />}
                                      <span>{copied === message.id ? 'Copied' : 'Copy'}</span>
                                    </button>
                                  </div>
                                </header>

                                <div className="remi-brief__body">
                                  <RemiResponse
                                    text={message.text}
                                    visual={message.visual}
                                    table={message.table}
                                    artifact={message.artifact}
                                    messageId={message.id}
                                    onAsk={send}
                                    busy={busy}
                                    activeArtifact={previewArtifact}
                                    onPreviewArtifact={(art) => setPreviewArtifact((cur) => (cur === art ? null : art))}
                                  />
                                </div>

                                {message.actionCard && (
                                  <div className="remi-action-card">
                                    <ActionCard message={message} />
                                  </div>
                                )}

                                <DataTable message={message} send={send} />

                                {canOpenEvidence && message.evidence?.length > 0 && (
                                  <div className="remi-evidence">
                                    <span><Link2 /> Sources</span>
                                    {(expanded[`ev-${message.id}`] ? message.evidence : message.evidence.slice(0, 6)).map((item) => (
                                      <button
                                        key={item.id}
                                        type="button"
                                        onClick={() => navigate(`/renewals/${item.id}`)}
                                      >
                                        {item.label} <ArrowUpRight />
                                      </button>
                                    ))}
                                    {message.evidence.length > 6 && (
                                      <button
                                        type="button"
                                        onClick={() => setExpanded((cur) => ({ ...cur, [`ev-${message.id}`]: !cur[`ev-${message.id}`] }))}
                                      >
                                        {expanded[`ev-${message.id}`] ? 'Show less' : `+${message.evidence.length - 6} more`}
                                      </button>
                                    )}
                                  </div>
                                )}

                                {message.followUps?.length > 0 && (
                                  <div className="remi-followups">
                                    {message.followUps.map((followUp) => (
                                      <button key={followUp} type="button" onClick={() => send(followUp)}>
                                        <ArrowUpRight /> {followUp}
                                      </button>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </article>
                          ),
                        )}

                        {busy && (
                          <article className="remi-thinking-brief" aria-label="Remi is analyzing">
                            <RemiPresence mode="thinking" size="mini" />
                            <div className="remi-thinking-brief__body">
                              <strong>Connecting live renewal signals…</strong>
                              <div className="remi-shimmer-track" aria-hidden="true"><i /></div>
                            </div>
                            <button type="button" className="remi-stop-btn" onClick={stopReply}>
                              <Square /> Stop
                            </button>
                          </article>
                        )}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    className={`remi-jump ${showJump ? 'is-visible' : ''}`}
                    onClick={() => scrollToEnd()}
                  >
                    <ArrowDown /> Latest Brief
                  </button>
                </section>

                <footer className="remi-dock-wrap">
                  <div className="remi-dock-box">
                    {showSlashMenu && (
                      <div className="remi-slash-menu" role="listbox" aria-label="Slash commands">
                        {slashSuggestions.map((item, idx) => {
                          const Icon = item.icon;
                          return (
                            <button
                              key={item.cmd}
                              type="button"
                              role="option"
                              aria-selected={idx === slashIndex}
                              className={`remi-slash-item ${idx === slashIndex ? 'is-focused' : ''}`}
                              onMouseEnter={() => setSlashIndex(idx)}
                              onClick={() => send(item.prompt)}
                            >
                              <span className="remi-slash-item__icon"><Icon /></span>
                              <div className="remi-slash-item__copy">
                                <strong>{item.cmd}</strong>
                                <small>{item.desc}</small>
                              </div>
                              <ArrowUpRight />
                            </button>
                          );
                        })}
                      </div>
                    )}

                    <form className="remi-dock" onSubmit={(e) => { e.preventDefault(); send(); }}>
                      <div className="remi-dock__input-row">
                        <button
                          type="button"
                          className="remi-slash-trigger"
                          onClick={() => {
                            setInput((prev) => (prev.startsWith('/') ? '' : '/'));
                            inputRef.current?.focus();
                          }}
                          title="Show slash commands"
                          aria-label="Toggle slash commands"
                        >
                          <Command />
                        </button>
                        <RemiDocumentButton className="remi-upload" />
                        <textarea
                          ref={inputRef}
                          rows="1"
                          value={input}
                          onChange={onInput}
                          onKeyDown={handleComposerKeyDown}
                          placeholder={`Ask ${profile.displayName} anything, or type / for playbooks…`}
                          aria-label={`Message ${profile.displayName}`}
                          maxLength={1000}
                        />
                        {busy ? (
                          <button type="button" className="remi-send-orb is-stop" onClick={stopReply} aria-label="Stop response">
                            <Square />
                          </button>
                        ) : (
                          <button type="submit" className="remi-send-orb" disabled={!input.trim()} aria-label="Send message">
                            <Send />
                          </button>
                        )}
                      </div>

                      <div className="remi-dock__meta">
                        <div className="remi-dock__chips">
                          <span className="remi-context-chip"><Sparkles /> Live RMT Context</span>
                          {activeSession?.context?.client?.name && (
                            <span className="remi-context-chip is-client">Focus: {activeSession.context.client.name}</span>
                          )}
                        </div>
                        <small>
                          {input.length ? `${input.length}/1000` : 'Enter to send · / for playbooks'}
                        </small>
                      </div>
                    </form>
                  </div>
                </footer>
              </main>

              {previewArtifact ? (
                <RemiArtifactPreview
                  artifact={previewArtifact}
                  artifacts={threadArtifacts}
                  onSelectArtifact={setPreviewArtifact}
                  isExpanded={previewExpanded}
                  onToggleExpand={() => setPreviewExpanded((v) => !v)}
                  onClose={() => {
                    setPreviewArtifact(null);
                    setPreviewExpanded(false);
                  }}
                />
              ) : (
                <ContextRail
                  open={railOpen}
                  onClose={() => setRailOpen(false)}
                  alerts={alerts}
                  sessionSources={sessionSources}
                  activeClient={activeSession?.context?.client?.name}
                  canOpenEvidence={canOpenEvidence}
                  onInvestigate={(prompt) => send(prompt)}
                  onOpenRenewal={(rid) => navigate(`/renewals/${rid}`)}
                />
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
