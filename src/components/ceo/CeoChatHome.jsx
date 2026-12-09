import React, { useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ChevronRight, ArrowUp, Square, ThumbsUp, ThumbsDown,
  RotateCcw, Copy, Check, Link2, LayoutGrid, Settings2,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useRemiChat } from '../../context/RemiChatContext';
import CopyPromptButton from '../assistant/CopyPromptButton';
import RemiVoiceButton from '../assistant/RemiVoiceButton';
import RemiDocumentButton from '../assistant/RemiDocumentButton';
import RemiResponse from '../assistant/RemiResponse';
import ActionCard from '../common/ActionCard';
import { RemiSettingsPanel } from '../assistant/RemiWorkspacePanels';

// The CEO chat uses the shared Remi conversation and displays each answer with its sources and follow-ups.

const STARTER_PROMPTS = [
  'How is the company doing?',
  'Which department is underperforming?',
  'What are our highest vendor risks?',
  'What is forecasted for next quarter?',
  'What renewals should I worry about?',
];

const iconBtn = 'p-1.5 rounded-lg text-surface-400 hover:bg-surface-100 dark:hover:bg-surface-800/60 hover:text-surface-700 dark:hover:text-white transition-colors cursor-pointer';
const iconBtnActive = 'text-brand-600 dark:text-brand-400 bg-brand-50 dark:bg-brand-950/40';

function ToolStepRow({ evidence, table }) {
  const count = evidence?.length || table?.rows?.length || 0;
  if (!count) return null;
  const label = evidence?.length
    ? `Searched ${count.toLocaleString('en-IN')} record${count === 1 ? '' : 's'}`
    : `Reviewed ${count.toLocaleString('en-IN')} row${count === 1 ? '' : 's'}`;
  return (
    <div className="flex items-center gap-1.5 text-[12px]">
      <ChevronRight className="w-3.5 h-3.5 shrink-0 text-surface-300 dark:text-surface-600" />
      <span className="text-surface-500 dark:text-surface-400">{label}</span>
      <span className="text-[10px] font-bold uppercase tracking-wide text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/30 px-1.5 py-0.5 rounded">Done</span>
    </div>
  );
}

function SourcesRow({ evidence, onOpen }) {
  const [expanded, setExpanded] = useState(false);
  if (!evidence?.length) return null;
  const shown = expanded ? evidence : evidence.slice(0, 4);
  return (
    <div className="flex items-center gap-2 flex-wrap text-[11px]">
      <span className="text-surface-400 font-semibold uppercase tracking-wide shrink-0">Sources</span>
      {shown.map((ev) => (
        <button
          key={ev.id}
          type="button"
          onClick={() => onOpen(ev)}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-surface-100 dark:bg-surface-800/60 text-surface-600 dark:text-surface-300 hover:bg-brand-50 dark:hover:bg-brand-950/40 hover:text-brand-600 dark:hover:text-brand-400 border border-surface-200/60 dark:border-surface-700/60 transition-colors cursor-pointer"
        >
          <Link2 className="w-3 h-3" />{ev.label}
        </button>
      ))}
      {evidence.length > 4 && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="px-2 py-0.5 rounded-full text-brand-600 dark:text-brand-400 hover:bg-brand-50 dark:hover:bg-brand-950/40 font-semibold cursor-pointer transition-colors"
        >
          {expanded ? 'Show less' : `+${evidence.length - 4} more`}
        </button>
      )}
    </div>
  );
}

function AssistantMessage({ m, onFollowUp, onEvidence, onRate, onRegenerate, isLast, busy }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(m.text); setCopied(true); setTimeout(() => setCopied(false), 1400); } catch {}
  };
  return (
    <div className="space-y-2.5 min-w-0 max-w-[720px]">
      <ToolStepRow evidence={m.evidence} table={m.table} />
      <div className="text-sm leading-relaxed text-surface-800 dark:text-surface-100"><RemiResponse text={m.text} visual={m.visual} table={m.table} artifact={m.artifact} messageId={m.id} onAsk={onFollowUp} busy={busy} /></div>

      {m.actionCard && <ActionCard message={m} />}

      {m.table?.rows?.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-surface-200/70 dark:border-surface-800">
          <table className="w-full text-[11px]">
            <thead className="bg-surface-50 dark:bg-surface-900/60">
              <tr>{m.table.columns.map((c) => <th key={c} className="text-left font-semibold text-surface-500 dark:text-surface-400 px-3 py-1.5">{c}</th>)}</tr>
            </thead>
            <tbody>
              {m.table.rows.map((row, ri) => (
                <tr key={ri} className="border-t border-surface-100 dark:border-surface-800/60">
                  {row.map((cell, ci) => <td key={ci} className="px-3 py-1.5 text-surface-700 dark:text-surface-300">{String(cell)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <SourcesRow evidence={m.evidence} onOpen={onEvidence} />

      <div className="flex items-center gap-1">
        <button type="button" className={iconBtn} onClick={copy} aria-label="Copy answer">
          {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
        </button>
        {isLast && (
          <button type="button" className={iconBtn} onClick={onRegenerate} aria-label="Regenerate answer">
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        )}
        <button type="button" className={`${iconBtn} ${m.reaction === 'up' ? iconBtnActive : ''}`} onClick={() => onRate(m.id, true)} aria-label="Helpful">
          <ThumbsUp className="w-3.5 h-3.5" />
        </button>
        <button type="button" className={`${iconBtn} ${m.reaction === 'down' ? iconBtnActive : ''}`} onClick={() => onRate(m.id, false)} aria-label="Not helpful">
          <ThumbsDown className="w-3.5 h-3.5" />
        </button>
      </div>

      {m.followUps?.length > 0 && (
        <div className="flex flex-wrap justify-end gap-2 pt-0.5">
          {m.followUps.slice(0, 3).map((f, i) => (
            <button
              key={i}
              type="button"
              onClick={() => onFollowUp(f)}
              className="px-3 py-1.5 rounded-xl border border-surface-200/70 dark:border-surface-700/60 text-surface-700 dark:text-surface-200 text-[12px] font-medium hover:bg-surface-100 dark:hover:bg-surface-800/60 transition-colors cursor-pointer"
            >
              {f}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function CeoChatHome({ onOpenClassic }) {
  const { user, token, getValidToken } = useAuth();
  const navigate = useNavigate();
  const firstName = (user?.name || user?.fullName || '').split(' ')[0] || 'there';

  const { messages, busy, sendQuestion, stopReply, rateMessage, profile } = useRemiChat();
  const agentName = profile.displayName;
  const [input, setInput] = useState('');
  const [showSettings, setShowSettings] = useState(false);
  const [briefing, setBriefing] = useState(null);   // null = not loaded yet, '' = loaded but nothing to say
  const threadRef = useRef(null);
  const fieldRef = useRef(null);

  useEffect(() => {
    const t = threadRef.current;
    if (t) t.scrollTop = t.scrollHeight;
  }, [messages, busy, showSettings]);

  // The agent's own unprompted opening read of the portfolio — fetched once, shown in place of a
  // static "hello" when it has something real to say. Never blocks the chat if it's slow or fails.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const t = (await getValidToken?.()) || token;
        const res = await fetch('/api/assistant/briefing', { headers: { Authorization: `Bearer ${t}` } });
        const data = await res.json();
        if (cancelled) return;
        setBriefing(data.text || '');
      } catch {
        if (!cancelled) setBriefing('');
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const f = fieldRef.current;
    if (!f) return;
    f.style.height = 'auto';
    f.style.height = `${Math.min(f.scrollHeight, 160)}px`;
  }, [input]);

  const ask = (question) => {
    if (sendQuestion(question)) setInput('');
  };

  const rate = (id, up) => rateMessage(id, up ? 'up' : 'down');

  const regenerate = () => {
    const lastUser = messages.at(-2);
    if (lastUser?.role === 'user' && messages.at(-1)?.role === 'assistant') {
      sendQuestion(lastUser.text, { retry: true });
    }
  };

  // nlq evidence items are { label, id } — a renewal reference. Open the renewals command view to find it.
  const openEvidence = () => navigate('/ceo/renewals');

  const onSubmit = (e) => { e.preventDefault(); ask(input); };
  const lastAssistantId = messages.at(-1)?.role === 'assistant' ? messages.at(-1).id : null;
  const empty = messages.length === 0;

  return (
    <div className="h-[calc(100vh-9rem)] min-h-[560px] flex flex-col rounded-2xl bg-white/80 dark:bg-[#0b1220]/80 backdrop-blur-xl border border-surface-200/80 dark:border-surface-800/80 shadow-sm overflow-hidden">
      <div className="flex items-center justify-between px-5 py-4 border-b border-surface-100 dark:border-surface-800/60 shrink-0">
        <div>
          <h1 className="text-sm font-bold text-surface-950 dark:text-white">{agentName}</h1>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowSettings(value => !value)}
            aria-pressed={showSettings}
            className={iconBtn}
            aria-label="Assistant settings"
          >
            <Settings2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onOpenClassic}
            className="flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1.5 rounded-lg border border-surface-200/70 dark:border-surface-700/60 text-surface-600 dark:text-surface-300 hover:bg-surface-100 dark:hover:bg-surface-800/60 transition-colors cursor-pointer"
          >
            <LayoutGrid className="w-3.5 h-3.5" /> Classic view
          </button>
        </div>
      </div>

      {showSettings ? <RemiSettingsPanel /> : (
      <>
      <div ref={threadRef} className="flex-1 overflow-y-auto px-5 py-5 space-y-6 scrollbar-thin">
        {empty && briefing && (
          <div className="max-w-[720px] mx-auto">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-surface-400 mb-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              {agentName} · noticed this on its own
            </div>
            <p className="text-sm leading-relaxed text-surface-800 dark:text-surface-100">{briefing}</p>
            <div className="mt-4 flex flex-wrap gap-2">
              {STARTER_PROMPTS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => ask(p)}
                  className="px-3 py-1.5 rounded-xl bg-surface-100 dark:bg-surface-800/60 hover:bg-brand-50 dark:hover:bg-brand-950/40 text-surface-600 dark:text-surface-300 hover:text-brand-600 dark:hover:text-brand-400 border border-surface-200/60 dark:border-surface-700/60 text-xs font-medium transition-colors cursor-pointer"
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
        )}
        {empty && !briefing && (
          <div className="h-full flex flex-col items-center justify-center text-center px-4">
            <p className="text-base font-bold text-surface-950 dark:text-white">Good to see you, {firstName}.</p>
            <p className="mt-1.5 text-xs text-surface-400 max-w-sm">
              {briefing === null ? `${agentName} is reading your portfolio...` : `Ask about revenue, risk, departments, vendors or forecasts — every number is grounded in your renewal data.`}
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2 max-w-lg">
              {STARTER_PROMPTS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => ask(p)}
                  className="px-3 py-1.5 rounded-xl bg-surface-100 dark:bg-surface-800/60 hover:bg-brand-50 dark:hover:bg-brand-950/40 text-surface-600 dark:text-surface-300 hover:text-brand-600 dark:hover:text-brand-400 border border-surface-200/60 dark:border-surface-700/60 text-xs font-medium transition-colors cursor-pointer"
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((m) => m.role === 'user' ? (
          <div key={m.id} className="text-right">
            <div className="inline-flex max-w-full items-center gap-2 text-surface-700 dark:text-surface-200">
              <p className="min-w-0 whitespace-pre-wrap break-words text-left text-sm font-medium">{m.text}</p>
              <CopyPromptButton text={m.text} />
            </div>
          </div>
        ) : (
          <AssistantMessage
            key={m.id}
            m={m}
            isLast={m.id === lastAssistantId}
            busy={busy}
            onFollowUp={ask}
            onEvidence={openEvidence}
            onRate={rate}
            onRegenerate={regenerate}
          />
        ))}

        {busy && (
          <div className="flex items-center gap-1.5 px-0.5">
            <span className="w-1.5 h-1.5 rounded-full bg-surface-400 animate-bounce [animation-delay:-0.3s]" />
            <span className="w-1.5 h-1.5 rounded-full bg-surface-400 animate-bounce [animation-delay:-0.15s]" />
            <span className="w-1.5 h-1.5 rounded-full bg-surface-400 animate-bounce" />
          </div>
        )}
      </div>

      <form onSubmit={onSubmit} className="flex items-end gap-2 p-3 border-t border-surface-100 dark:border-surface-800/60 bg-white/60 dark:bg-[#0a0f1c]/60 shrink-0">
        <RemiDocumentButton className="remi-upload" />
        <textarea
          ref={fieldRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(input); } }}
          placeholder="Ask anything"
          rows={1}
          className="flex-1 bg-transparent resize-none text-sm text-surface-900 dark:text-white placeholder-surface-400 focus:outline-none px-2 py-2 max-h-40"
        />
        <RemiVoiceButton />
        {busy ? (
          <button
            type="button"
            onClick={stopReply}
            aria-label="Stop"
            className="w-9 h-9 rounded-xl bg-surface-700 hover:bg-surface-600 text-white flex items-center justify-center shrink-0 cursor-pointer"
          >
            <Square className="w-3.5 h-3.5" />
          </button>
        ) : (
          <button
            type="submit"
            disabled={!input.trim()}
            aria-label="Send"
            className="w-9 h-9 rounded-xl bg-brand-600 hover:bg-brand-500 disabled:opacity-30 disabled:cursor-not-allowed text-white flex items-center justify-center shrink-0 cursor-pointer transition-colors"
          >
            <ArrowUp className="w-4 h-4" />
          </button>
        )}
      </form>
      </>
      )}
    </div>
  );
}
