import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Trash2,
  FileCheck,
  Calendar,
  AlertTriangle,
  Lock,
  ArrowRight,
  RotateCcw,
  CheckCircle2,
  Loader2,
  ShieldAlert,
  Sparkles,
  ExternalLink,
  X,
  FileText,
  Lightbulb
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuth } from '../../context/AuthContext';

const cleanLabel = (l) => String(l || '').replace(/^[^\p{L}\p{N}]+/u, '');

export default function ActionCard({ card, onActionExecuted, onActionComplete }) {
  const { token, getValidToken } = useAuth();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [executed, setExecuted] = useState(null); // { success: true, message, quoteNumber, restorableId, uniqueId }
  const [dismissed, setDismissed] = useState(false);

  if (dismissed || !card) return null;

  const handleExecute = async (actionPayload, endpoint) => {
    setLoading(true);
    try {
      const t = (await getValidToken?.()) || token;
      const res = await fetch(endpoint || '/api/assistant/execute-action', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${t}`
        },
        body: JSON.stringify(actionPayload)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to execute action');

      setExecuted(data);
      toast.success(data.message || 'Action executed successfully.', { icon: '⚡' });
      if (onActionExecuted) onActionExecuted(data);
      if (onActionComplete) onActionComplete(data);
    } catch (err) {
      toast.error(err.message || 'Action failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleRestore = async (uniqueId, renewalId) => {
    setLoading(true);
    try {
      const t = (await getValidToken?.()) || token;
      const res = await fetch('/api/assistant/execute-action', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${t}`
        },
        body: JSON.stringify({ action: 'restore_renewal', uniqueId, renewalId })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to restore renewal');

      toast.success(data.message || 'Renewal restored successfully.', { icon: '🔄' });
      setExecuted({ success: true, message: `Contract ${uniqueId} has been restored to active renewals.` });
      if (onActionExecuted) onActionExecuted(data);
      if (onActionComplete) onActionComplete(data);
    } catch (err) {
      toast.error(err.message || 'Restore failed.');
    } finally {
      setLoading(false);
    }
  };

  // State: Action already completed
  if (executed) {
    return (
      <div className="my-3 p-4 rounded-2xl border border-emerald-300/60 dark:border-emerald-500/40 bg-gradient-to-br from-emerald-500/8 via-emerald-400/4 to-transparent dark:from-emerald-900/25 dark:to-transparent shadow-sm animate-in fade-in duration-200 backdrop-blur-xl" style={{borderTop: '1px solid rgba(16,185,129,0.35)', borderLeft: '1px solid rgba(16,185,129,0.25)', boxShadow: 'inset 0 1px 1px 0 rgba(255,255,255,0.4), 0 8px 24px -4px rgba(16,185,129,0.12), 0 3px 10px -3px rgba(0,0,0,0.04)'}}>
        <div className="flex items-center gap-2.5">
          <div className="p-1 rounded-full bg-emerald-600 text-white shrink-0">
            <CheckCircle2 className="w-4 h-4" />
          </div>
          <span className="font-bold text-xs text-emerald-950 dark:text-emerald-100">
            {executed.message}
          </span>
        </div>
        <div className="mt-3 flex items-center gap-2.5">
          {executed.quoteNumber && (
            <button
              type="button"
              onClick={() => navigate('/quotations')}
              className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-1.5 transition shadow-xs cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Open in Quotations Desk</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
          {executed.restorableId && (
            <button
              type="button"
              disabled={loading}
              onClick={() => handleRestore(executed.uniqueId, executed.restorableId)}
              className="px-3.5 py-1.5 rounded-xl bg-white dark:bg-surface-800 border border-slate-300 dark:border-surface-600 hover:bg-slate-50 dark:hover:bg-surface-700 text-slate-800 dark:text-zinc-200 font-bold text-xs flex items-center gap-1.5 transition shadow-xs cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5 text-brand-600" />
              <span>Undo / Restore Contract</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  // Type: Permission Denied
  if (card.type === 'permission_denied') {
    return (
      <div className="my-3 p-4 rounded-2xl border border-amber-300/60 dark:border-amber-500/40 bg-gradient-to-br from-amber-500/8 via-amber-400/4 to-transparent dark:from-amber-900/25 dark:to-transparent text-xs shadow-sm space-y-2 backdrop-blur-xl" style={{borderTop: '1px solid rgba(245,158,11,0.30)', borderLeft: '1px solid rgba(245,158,11,0.20)', boxShadow: 'inset 0 1px 1px 0 rgba(255,255,255,0.35), 0 8px 24px -4px rgba(245,158,11,0.10), 0 3px 10px -3px rgba(0,0,0,0.04)'}}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-bold text-amber-950 dark:text-amber-200 text-sm">
            <Lock className="w-4 h-4 text-amber-600 dark:text-amber-400" />
            <span>{card.title || 'Security Permission Restriction'}</span>
          </div>
          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-200/80 text-amber-900 dark:bg-amber-500/20 dark:text-amber-300 uppercase tracking-wider">
            Role: {card.currentRole}
          </span>
        </div>
        <p className="text-slate-800 dark:text-zinc-200 leading-relaxed font-medium text-xs">
          {card.reason}
        </p>
        <div className="text-[11px] text-slate-600 dark:text-zinc-400 pt-1 border-t border-amber-200 dark:border-amber-800/40">
          Required Privileges: <span className="font-bold text-slate-900 dark:text-zinc-100">{card.requiredRoles?.join(' or ')}</span>
        </div>
      </div>
    );
  }

  // Type: Confirm Delete Renewal
  if (card.type === 'confirm_delete_renewal') {
    return (
      <div className="my-3 rounded-2xl border border-rose-300/60 dark:border-rose-500/40 bg-gradient-to-br from-rose-500/10 via-rose-400/5 to-transparent dark:from-rose-900/30 dark:to-rose-950/15 shadow-md p-4 space-y-3 font-sans animate-in fade-in zoom-in-95 duration-150 backdrop-blur-xl" style={{borderTop: '1px solid rgba(244,63,94,0.35)', borderLeft: '1px solid rgba(244,63,94,0.25)', boxShadow: 'inset 0 1px 1px 0 rgba(255,255,255,0.5), 0 8px 24px -4px rgba(244,63,94,0.12), 0 3px 10px -3px rgba(0,0,0,0.05)'}}>
        {/* Header */}
        <div className="flex items-center justify-between pb-2 border-b border-rose-200 dark:border-rose-500/20">
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-lg bg-rose-600 text-white shadow-xs">
              <Trash2 className="w-4 h-4" />
            </div>
            <div>
              <span className="font-bold text-sm text-slate-900 dark:text-white">
                {card.title}
              </span>
              <span className="text-[11px] text-slate-500 dark:text-zinc-400 block font-normal">
                Contract ID: <strong className="font-mono text-slate-800 dark:text-zinc-200">{card.uniqueId}</strong>
              </span>
            </div>
          </div>
          <span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-rose-100 text-rose-800 border border-rose-300/70 dark:bg-rose-500/20 dark:text-rose-300 dark:border-rose-500/30 uppercase tracking-wide">
            {card.badge || 'Action Confirmation'}
          </span>
        </div>

        {/* Contract Key Specs Grid (High Contrast Light + Dark) */}
        <div className="grid grid-cols-2 gap-2.5 p-3 rounded-xl bg-white/60 dark:bg-surface-800/50 border border-rose-200/60 dark:border-rose-900/40 shadow-xs backdrop-blur-lg" style={{borderTop: '1px solid rgba(255,255,255,0.70)', borderLeft: '1px solid rgba(255,255,255,0.55)', boxShadow: 'inset 0 1px 1px 0 rgba(255,255,255,0.5)'}}>
          <div>
            <div className="text-[10px] uppercase font-bold text-slate-500 dark:text-zinc-400 tracking-wider">Client Name</div>
            <div className="text-xs font-bold text-slate-900 dark:text-white truncate mt-0.5">
              {card.clientName}
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase font-bold text-slate-500 dark:text-zinc-400 tracking-wider">Service / Product</div>
            <div className="text-xs font-bold text-slate-800 dark:text-zinc-200 truncate mt-0.5">
              {card.service || 'Subscription'}
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase font-bold text-slate-500 dark:text-zinc-400 tracking-wider">Contract Value</div>
            <div className="text-sm font-extrabold text-emerald-700 dark:text-emerald-400 mt-0.5">
              {card.value}
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase font-bold text-slate-500 dark:text-zinc-400 tracking-wider">Renewal Expiry</div>
            <div className="text-xs font-bold text-amber-800 dark:text-amber-300 mt-0.5">
              {card.renewalDate}
            </div>
          </div>
        </div>

        {/* Safety Note Alert */}
        {card.warning && (
          <div className="p-3 rounded-xl bg-rose-500/10 dark:bg-rose-900/30 border border-rose-300/60 dark:border-rose-500/30 text-rose-950 dark:text-rose-200 text-xs flex items-start gap-2.5 leading-relaxed backdrop-blur-sm" style={{boxShadow: 'inset 0 1px 1px 0 rgba(255,255,255,0.25), 0 3px 10px -2px rgba(244,63,94,0.08)'}}>
            <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            <span className="font-medium text-[11px]">{card.warning}</span>
          </div>
        )}

        {/* Action Buttons Bar */}
        <div className="flex items-center gap-2.5 pt-2 border-t border-rose-200 dark:border-rose-500/20">
          <button
            type="button"
            disabled={loading}
            onClick={() => handleExecute(card.primaryAction.payload, card.primaryAction.endpoint)}
            className="flex-1 py-2 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs shadow-md shadow-rose-600/20 flex items-center justify-center gap-2 transition hover:scale-[1.01] active:scale-[0.99] disabled:opacity-50 cursor-pointer"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
            <span>{cleanLabel(card.primaryAction.label)}</span>
          </button>
          <button
            type="button"
            onClick={() => setDismissed(true)}
            className="py-2 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-surface-800 dark:hover:bg-surface-700 dark:text-zinc-300 border border-slate-300 dark:border-surface-600 text-xs font-bold transition cursor-pointer"
          >
            Cancel
          </button>
        </div>
      </div>
    );
  }

  // Type: Confirm Build Quotation
  if (card.type === 'confirm_build_quote') {
    return (
      <div className="my-3 rounded-2xl border border-purple-300/60 dark:border-purple-500/40 bg-gradient-to-br from-purple-500/10 via-purple-400/5 to-transparent dark:from-purple-900/30 dark:to-purple-950/15 shadow-md p-4 space-y-3 font-sans animate-in fade-in zoom-in-95 duration-150 backdrop-blur-xl" style={{borderTop: '1px solid rgba(168,85,247,0.35)', borderLeft: '1px solid rgba(168,85,247,0.25)', boxShadow: 'inset 0 1px 1px 0 rgba(255,255,255,0.5), 0 8px 24px -4px rgba(168,85,247,0.12), 0 3px 10px -3px rgba(0,0,0,0.05)'}}>
        {/* Header */}
        <div className="flex items-center justify-between pb-2 border-b border-purple-200 dark:border-purple-500/20">
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-lg bg-gradient-to-r from-purple-600 to-indigo-600 text-white shadow-xs">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <span className="font-bold text-sm text-slate-900 dark:text-white">
                {card.title}
              </span>
              <span className="text-[11px] text-slate-500 dark:text-zinc-400 block font-normal">
                Auto-Quotation Preview (Zoho Books Sequence)
              </span>
            </div>
          </div>
          <span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-purple-100 text-purple-800 border border-purple-300/70 dark:bg-purple-500/20 dark:text-purple-300 dark:border-purple-500/30 uppercase tracking-wide">
            {card.badge || 'AI Smart Quote'}
          </span>
        </div>

        {/* Pricing Metrics Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <div className="p-2.5 rounded-xl bg-white/60 dark:bg-surface-800/50 border border-purple-200/60 dark:border-purple-900/40 shadow-xs backdrop-blur-sm" style={{boxShadow: 'inset 0 1px 1px 0 rgba(255,255,255,0.45), 0 2px 8px -2px rgba(168,85,247,0.06)'}}>
            <div className="text-[10px] uppercase font-bold text-slate-500 dark:text-zinc-400">Subtotal</div>
            <div className="text-xs font-bold tabular-nums text-slate-900 dark:text-white mt-0.5">{card.subtotal}</div>
          </div>
          <div className="p-2.5 rounded-xl bg-white/60 dark:bg-surface-800/50 border border-purple-200/60 dark:border-purple-900/40 shadow-xs backdrop-blur-sm" style={{boxShadow: 'inset 0 1px 1px 0 rgba(255,255,255,0.45), 0 2px 8px -2px rgba(168,85,247,0.06)'}}>
            <div className="text-[10px] uppercase font-bold text-slate-500 dark:text-zinc-400">GST (18%)</div>
            <div className="text-xs font-bold text-slate-800 dark:text-zinc-200 mt-0.5 tabular-nums">{card.gst}</div>
          </div>
          <div className="p-2.5 rounded-xl bg-white/60 dark:bg-surface-800/50 border border-purple-200/60 dark:border-purple-900/40 shadow-xs backdrop-blur-sm" style={{boxShadow: 'inset 0 1px 1px 0 rgba(255,255,255,0.45), 0 2px 8px -2px rgba(168,85,247,0.06)'}}>
            <div className="text-[10px] uppercase font-bold text-slate-500 dark:text-zinc-400">Gross Margin</div>
            <div className="text-xs font-bold text-emerald-700 dark:text-emerald-400 mt-0.5 tabular-nums">{card.margin}</div>
          </div>
          <div className="p-2.5 rounded-xl bg-white/60 dark:bg-surface-800/50 border border-purple-200/60 dark:border-purple-900/40 shadow-xs backdrop-blur-sm" style={{boxShadow: 'inset 0 1px 1px 0 rgba(255,255,255,0.45), 0 2px 8px -2px rgba(168,85,247,0.06)'}}>
            <div className="text-[10px] uppercase font-bold text-purple-700 dark:text-purple-400">Grand Total</div>
            <div className="text-xs font-extrabold text-purple-950 dark:text-purple-200 mt-0.5 tabular-nums">{card.grandTotal}</div>
          </div>
        </div>

        {/* AI Strategic Pitch Preview */}
        {card.pitchSnippet && (
          <div className="p-3 rounded-xl bg-purple-500/10 dark:bg-purple-900/30 border border-purple-300/50 dark:border-purple-800/40 text-purple-950 dark:text-purple-200 text-xs italic leading-relaxed backdrop-blur-sm" style={{boxShadow: 'inset 0 1px 1px 0 rgba(255,255,255,0.2), 0 3px 10px -2px rgba(168,85,247,0.08)'}}>
            <Lightbulb className="w-3.5 h-3.5 mr-1.5 -mt-0.5 inline text-purple-500 dark:text-purple-300" />&ldquo;{card.pitchSnippet}&rdquo;
          </div>
        )}

        {/* Action Buttons Bar */}
        <div className="flex items-center gap-2.5 pt-2 border-t border-purple-200 dark:border-purple-500/20">
          <button
            type="button"
            disabled={loading}
            onClick={() => handleExecute(card.primaryAction.payload, card.primaryAction.endpoint)}
            className="flex-1 py-2 px-4 rounded-xl bg-brand-600 hover:bg-brand-700 text-white font-bold text-xs shadow-xs flex items-center justify-center gap-2 transition hover:scale-[1.01] active:scale-[0.99] disabled:opacity-50 cursor-pointer"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            <span>{cleanLabel(card.primaryAction.label)}</span>
          </button>
          <button
            type="button"
            onClick={() => setDismissed(true)}
            className="py-2 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-surface-800 dark:hover:bg-surface-700 dark:text-zinc-300 border border-slate-300 dark:border-surface-600 text-xs font-bold transition cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      </div>
    );
  }

  // Type: Proactive Batch Quotations / Reschedule
  if (card.type === 'proactive_batch_quotes' || card.type === 'confirm_reschedule' || card.type === 'confirm_restore_renewal') {
    return (
      <div className="my-3 rounded-2xl border border-slate-300/60 dark:border-surface-700 bg-white/60 dark:bg-surface-900/60 shadow-md p-4 space-y-3 font-sans backdrop-blur-xl" style={{borderTop: '1px solid rgba(255,255,255,0.70)', borderLeft: '1px solid rgba(255,255,255,0.55)', boxShadow: 'inset 0 1px 1px 0 rgba(255,255,255,0.5), 0 8px 24px -4px rgba(61,18,64,0.10), 0 3px 10px -3px rgba(0,0,0,0.04)'}}>
        <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-surface-800">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-brand-600 dark:text-brand-400" />
            <span className="font-bold text-sm text-slate-900 dark:text-white">{card.title}</span>
          </div>
          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-surface-800 text-slate-700 dark:text-surface-300">
            {card.badge}
          </span>
        </div>

        {card.alerts && card.alerts.length > 0 && (
          <div className="space-y-1.5">
            {card.alerts.slice(0, 3).map((a) => (
              <div key={a.uniqueId} className="flex items-center justify-between p-2.5 rounded-xl bg-white/50 dark:bg-surface-800/40 border border-slate-200/60 dark:border-surface-700/60 text-xs backdrop-blur-sm" style={{boxShadow: 'inset 0 1px 1px 0 rgba(255,255,255,0.4), 0 2px 8px -2px rgba(0,0,0,0.04)'}}>
                <div>
                  <span className="font-bold text-slate-900 dark:text-white">{a.clientName}</span>
                  <span className="text-slate-500 dark:text-surface-400 text-[11px] ml-1.5">({a.service})</span>
                </div>
                <div className="text-amber-700 dark:text-amber-400 font-bold text-xs">{a.daysLeft}d left</div>
              </div>
            ))}
          </div>
        )}

        <div className="flex items-center gap-2 pt-2 border-t border-slate-200/60 dark:border-surface-800/60">
          <button
            type="button"
            disabled={loading}
            onClick={() => handleExecute(card.primaryAction.payload, card.primaryAction.endpoint)}
            className="flex-1 py-2 px-4 rounded-xl bg-brand-600 hover:bg-brand-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition shadow-xs disabled:opacity-50 cursor-pointer"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            <span>{cleanLabel(card.primaryAction.label)}</span>
          </button>
          <button
            type="button"
            onClick={() => setDismissed(true)}
            className="py-2 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-surface-800 dark:hover:bg-surface-700 dark:text-surface-300 border border-slate-300 dark:border-surface-600 text-xs font-bold transition cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      </div>
    );
  }

  return null;
}
