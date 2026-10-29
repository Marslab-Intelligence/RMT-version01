import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '../../context/AuthContext';
import {
  X, ArrowLeft, Mail, Building2, Send, CheckCircle2, Clock, Calendar,
  ShieldCheck, AlertCircle, Copy, Check, FileText, IndianRupee,
  User, Phone, Search, ChevronRight, RefreshCw, ExternalLink, Inbox
} from 'lucide-react';
import { formatCurrency, formatDate, formatDateTime, getStatusColor } from '../../utils/formatters';
import RollingNumber from '../common/RollingNumber';

const BADGE_CONFIGS = {
  '30_day_reminder': { label: '30-Day Reminder', bg: 'bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800' },
  '20_day_reminder': { label: '20-Day Reminder', bg: 'bg-cyan-50 dark:bg-cyan-900/20 text-cyan-700 dark:text-cyan-300 border-cyan-200 dark:border-cyan-800' },
  '15_day_reminder': { label: '15-Day Reminder', bg: 'bg-indigo-50 dark:bg-indigo-900/20 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800' },
  '10_day_reminder': { label: '10-Day Reminder', bg: 'bg-purple-50 dark:bg-purple-900/20 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800' },
  '7_day_reminder': { label: '7-Day Reminder', bg: 'bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800' },
  '5_day_reminder': { label: '5-Day Reminder', bg: 'bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800' },
  '3_day_reminder': { label: '3-Day Final Call', bg: 'bg-rose-50 dark:bg-rose-900/20 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800' },
  '0_day_reminder': { label: 'Expiry Day Notice', bg: 'bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800' },
  'quotation': { label: 'Quotation Proposal', bg: 'bg-violet-50 dark:bg-violet-900/20 text-violet-700 dark:text-violet-300 border-violet-200 dark:border-violet-800' },
  'renewal_expired': { label: 'Expired Alert', bg: 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700' },
  'reminder': { label: 'Renewal Reminder', bg: 'bg-sky-50 dark:bg-sky-900/20 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800' },
};

function getEmailTypeBadge(type) {
  const norm = String(type || '').toLowerCase().replace(/-/g, '_');
  return BADGE_CONFIGS[norm] || {
    label: (type || 'Notice').replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase()),
    bg: 'bg-surface-100 dark:bg-surface-800 text-surface-700 dark:text-surface-300 border-surface-200 dark:border-surface-700',
  };
}

export default function ClientEmailFullScreenView({ clientName, initialEmailId = null, onClose }) {
  const { token } = useAuth();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState(null);
  const [activeTab, setActiveTab] = useState('emails'); // 'emails' | 'contracts'
  const [selectedEmailId, setSelectedEmailId] = useState(initialEmailId);
  const [emailSearch, setEmailSearch] = useState('');
  const [emailTypeFilter, setEmailTypeFilter] = useState('all');
  const [copiedKey, setCopiedKey] = useState(null);

  const fetchClientData = useCallback(async () => {
    if (!clientName) return;
    try {
      setLoading(true);
      const authToken = token || localStorage.getItem('rmt_token');
      const res = await fetch(`/api/dashboard/client-email-history?client_name=${encodeURIComponent(clientName)}`, {
        credentials: 'include',
        headers: { ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}) }
      });
      if (res.ok) {
        const json = await res.json();
        setData(json);
        if (json.emails?.length > 0 && !selectedEmailId) {
          setSelectedEmailId(json.emails[0].id);
        }
      }
    } catch (err) {
      console.error('Failed to load client email dossier:', err);
    } finally {
      setLoading(false);
    }
  }, [clientName, token, selectedEmailId]);

  useEffect(() => {
    fetchClientData();
  }, [fetchClientData]);

  // Lock body scroll and handle Escape key to close
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    document.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [onClose]);

  const handleCopy = (text, key) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const emails = data?.emails || [];
  const renewals = data?.renewals || [];
  const clientDetails = data?.client_details || {};

  // Email filtering
  const filteredEmails = useMemo(() => {
    return emails.filter(em => {
      if (emailTypeFilter !== 'all') {
        const norm = (em.email_type || '').toLowerCase();
        if (emailTypeFilter === 'quotation' && !norm.includes('quote')) return false;
        if (emailTypeFilter === 'reminder' && !norm.includes('reminder') && !norm.includes('day')) return false;
      }
      if (!emailSearch.trim()) return true;
      const q = emailSearch.toLowerCase();
      return (
        (em.subject || '').toLowerCase().includes(q) ||
        (em.recipient_email || '').toLowerCase().includes(q) ||
        (em.email_type || '').toLowerCase().includes(q) ||
        (em.service || '').toLowerCase().includes(q)
      );
    });
  }, [emails, emailSearch, emailTypeFilter]);

  const selectedEmail = useMemo(() => {
    if (!selectedEmailId && filteredEmails.length > 0) return filteredEmails[0];
    return emails.find(e => e.id === selectedEmailId) || filteredEmails[0] || null;
  }, [selectedEmailId, emails, filteredEmails]);

  // Distinct types for filter pills
  const typeCounts = useMemo(() => {
    const counts = { all: emails.length, reminders: 0, quotations: 0, notices: 0 };
    emails.forEach(e => {
      const norm = (e.email_type || '').toLowerCase();
      if (norm.includes('quote')) counts.quotations += 1;
      else if (norm.includes('reminder') || norm.includes('day')) counts.reminders += 1;
      else counts.notices += 1;
    });
    return counts;
  }, [emails]);

  if (!clientName) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[100050] flex flex-col w-screen h-screen bg-surface-50 dark:bg-[#070b14] text-surface-900 dark:text-surface-100 overflow-hidden animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-label={`Email dossier and details for ${clientName}`}
    >
      {/* ── Top Navigation Bar ────────────────────────────────────────────── */}
      <header className="flex-shrink-0 border-b border-surface-200 dark:border-surface-800 bg-white/95 dark:bg-surface-900/90 backdrop-blur-md px-4 sm:px-8 py-3.5 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onClose}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-surface-600 dark:text-surface-300 hover:text-brand-600 hover:bg-brand-50/70 dark:hover:bg-surface-800 transition-colors border border-surface-200 dark:border-surface-700 shrink-0 cursor-pointer shadow-2xs"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>

          <div className="h-5 w-px bg-surface-200 dark:bg-surface-700 hidden sm:block" />

          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-brand-500 to-indigo-600 text-white flex items-center justify-center font-black text-sm shrink-0 shadow-sm">
              <Building2 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-base sm:text-lg font-black tracking-tight text-surface-950 dark:text-white truncate">
                  {clientName}
                </h1>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-300 dark:bg-emerald-500/10 dark:text-emerald-400 dark:border-emerald-500/30">
                  {emails.length} Emails Sent
                </span>
                {renewals.length > 0 && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-surface-100 text-surface-700 dark:bg-surface-800 dark:text-surface-300 border border-surface-200 dark:border-surface-700">
                    {renewals.length} Contract{renewals.length > 1 ? 's' : ''}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-surface-500 dark:text-surface-400 truncate">
                Official Client Email Log, Dispatch History &amp; Renewal Dossier
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={fetchClientData}
            disabled={loading}
            className="p-2 rounded-xl text-surface-500 hover:text-surface-900 dark:hover:text-white hover:bg-surface-100 dark:hover:bg-surface-800 transition cursor-pointer"
            title="Refresh logs"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-brand-500' : ''}`} />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold text-surface-500 hover:text-surface-900 dark:hover:text-white hover:bg-surface-100 dark:hover:bg-surface-800 transition cursor-pointer"
            title="Close (Esc)"
          >
            <X className="w-4 h-4" />
            <span className="hidden sm:inline text-[11px] text-surface-400 font-mono">Esc</span>
          </button>
        </div>
      </header>

      {/* ── Key Metrics Bar ───────────────────────────────────────────────── */}
      <section className="flex-shrink-0 bg-white/60 dark:bg-surface-900/40 border-b border-surface-200/80 dark:border-surface-800/80 px-4 sm:px-8 py-3.5">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 max-w-7xl">
          {/* Total Emails Dispatched */}
          <div className="rounded-2xl bg-white dark:bg-surface-900/90 border border-surface-200 dark:border-surface-800 p-3.5 shadow-2xs flex items-center justify-between">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-surface-500 dark:text-surface-400">
                Total Emails Sent
              </p>
              <div className="flex items-baseline gap-1.5 mt-0.5">
                <span className="text-xl sm:text-2xl font-black text-brand-600 dark:text-brand-400 font-mono">
                  <RollingNumber value={emails.length} />
                </span>
                <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-0.5">
                  <CheckCircle2 className="w-3 h-3" /> {data?.sent_count || emails.length} Delivered
                </span>
              </div>
            </div>
            <div className="w-10 h-10 rounded-xl bg-brand-50 dark:bg-brand-500/10 text-brand-600 dark:text-brand-400 flex items-center justify-center">
              <Mail className="w-5 h-5" />
            </div>
          </div>

          {/* Breakdown */}
          <div className="rounded-2xl bg-white dark:bg-surface-900/90 border border-surface-200 dark:border-surface-800 p-3.5 shadow-2xs flex items-center justify-between">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-surface-500 dark:text-surface-400">
                Communication Mix
              </p>
              <p className="text-xs font-bold text-surface-900 dark:text-white mt-1">
                {typeCounts.reminders} Reminders • {typeCounts.quotations} Quotes
              </p>
              <p className="text-[11px] text-surface-500 dark:text-surface-400">
                {emails[0] ? `Last on ${formatDate(emails[0].sent_at)}` : 'No dispatches yet'}
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
              <Send className="w-5 h-5" />
            </div>
          </div>

          {/* Total Contract Value */}
          <div className="rounded-2xl bg-white dark:bg-surface-900/90 border border-surface-200 dark:border-surface-800 p-3.5 shadow-2xs flex items-center justify-between">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-surface-500 dark:text-surface-400">
                Active Contracts Value
              </p>
              <p className="text-base sm:text-lg font-black text-surface-900 dark:text-white font-mono mt-0.5">
                {formatCurrency(clientDetails.total_contract_value || 0)}
              </p>
              <p className="text-[11px] text-surface-500 dark:text-surface-400">
                Across {renewals.length} active service{renewals.length !== 1 ? 's' : ''}
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <IndianRupee className="w-5 h-5" />
            </div>
          </div>

          {/* Primary Email */}
          <div className="rounded-2xl bg-white dark:bg-surface-900/90 border border-surface-200 dark:border-surface-800 p-3.5 shadow-2xs flex items-center justify-between">
            <div className="min-w-0 pr-2">
              <p className="text-[10px] font-bold uppercase tracking-wider text-surface-500 dark:text-surface-400">
                Recipient Email
              </p>
              <div className="flex items-center gap-1.5 mt-0.5">
                <span className="text-xs font-mono font-bold text-surface-900 dark:text-white truncate" title={clientDetails.client_email}>
                  {clientDetails.client_email || 'No email on record'}
                </span>
                {clientDetails.client_email && (
                  <button
                    type="button"
                    onClick={() => handleCopy(clientDetails.client_email, 'main-email')}
                    className="p-1 rounded text-surface-400 hover:text-brand-500 transition cursor-pointer"
                    title="Copy Email"
                  >
                    {copiedKey === 'main-email' ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                )}
              </div>
              <p className="text-[10px] text-surface-500 dark:text-surface-400 truncate">
                Owner: {clientDetails.owner || 'Unassigned'}
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-purple-50 dark:bg-purple-500/10 text-purple-600 dark:text-purple-400 flex items-center justify-center shrink-0">
              <User className="w-5 h-5" />
            </div>
          </div>
        </div>

        {/* Tab navigation bar */}
        <div className="flex items-center gap-2 mt-3.5">
          <button
            type="button"
            onClick={() => setActiveTab('emails')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              activeTab === 'emails'
                ? 'bg-brand-500 text-white shadow-sm'
                : 'text-surface-600 dark:text-surface-400 hover:bg-surface-100 dark:hover:bg-surface-800'
            }`}
          >
            <Mail className="w-3.5 h-3.5" />
            <span>Sent Emails History ({emails.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('contracts')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              activeTab === 'contracts'
                ? 'bg-brand-500 text-white shadow-sm'
                : 'text-surface-600 dark:text-surface-400 hover:bg-surface-100 dark:hover:bg-surface-800'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Client &amp; Contract Details ({renewals.length})</span>
          </button>
        </div>
      </section>

      {/* ── Main Workspace ────────────────────────────────────────────────── */}
      <main className="flex-1 min-h-0 overflow-hidden flex flex-col p-4 sm:p-8">
        {loading ? (
          <div className="flex-1 flex flex-col items-center justify-center text-surface-400 gap-3">
            <RefreshCw className="w-8 h-8 animate-spin text-brand-500" />
            <p className="text-xs font-medium">Loading full email history for {clientName}...</p>
          </div>
        ) : activeTab === 'emails' ? (
          /* TAB 1: EMAILS (Split view: Left list, Right email content viewer) */
          <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-5 overflow-hidden">
            {/* Left column: List of dispatched emails (5 cols) */}
            <div className="lg:col-span-5 flex flex-col bg-white dark:bg-surface-900 rounded-3xl border border-surface-200 dark:border-surface-800 shadow-sm overflow-hidden">
              {/* Search & filter */}
              <div className="p-3.5 border-b border-surface-150 dark:border-surface-800 space-y-2.5">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-surface-400 absolute left-3 top-3" />
                  <input
                    type="text"
                    value={emailSearch}
                    onChange={(e) => setEmailSearch(e.target.value)}
                    placeholder="Search subject, type, or recipient..."
                    className="w-full pl-9 pr-3 py-2 rounded-xl bg-surface-50 dark:bg-surface-800/60 border border-surface-200 dark:border-surface-700 text-xs text-surface-900 dark:text-surface-100 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-brand-500"
                  />
                </div>

                <div className="flex items-center gap-1.5 overflow-x-auto text-[11px] pb-0.5">
                  {[
                    { id: 'all', label: `All (${emails.length})` },
                    { id: 'reminder', label: `Reminders (${typeCounts.reminders})` },
                    { id: 'quotation', label: `Quotes (${typeCounts.quotations})` },
                  ].map(pill => (
                    <button
                      key={pill.id}
                      type="button"
                      onClick={() => setEmailTypeFilter(pill.id)}
                      className={`px-2.5 py-1 rounded-lg font-bold transition cursor-pointer whitespace-nowrap ${
                        emailTypeFilter === pill.id
                          ? 'bg-brand-50 text-brand-700 dark:bg-brand-500/20 dark:text-brand-300 border border-brand-200 dark:border-brand-500/30'
                          : 'bg-surface-50 dark:bg-surface-800 text-surface-600 dark:text-surface-400 hover:bg-surface-100'
                      }`}
                    >
                      {pill.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* List items */}
              <div className="flex-1 overflow-y-auto custom-scrollbar divide-y divide-surface-100 dark:divide-surface-800/60 p-2 space-y-1">
                {filteredEmails.length === 0 ? (
                  <div className="p-8 text-center text-surface-400 text-xs">
                    <Inbox className="w-8 h-8 mx-auto mb-2 opacity-40" />
                    No emails match the search filter.
                  </div>
                ) : (
                  filteredEmails.map((em, idx) => {
                    const badge = getEmailTypeBadge(em.email_type);
                    const isSelected = selectedEmail?.id === em.id;
                    return (
                      <button
                        key={em.id || idx}
                        type="button"
                        onClick={() => setSelectedEmailId(em.id)}
                        className={`w-full text-left p-3 rounded-2xl transition-all cursor-pointer flex flex-col gap-1.5 ${
                          isSelected
                            ? 'bg-brand-50/90 dark:bg-brand-950/40 border border-brand-300 dark:border-brand-500/40 ring-1 ring-brand-500/20 shadow-xs'
                            : 'hover:bg-surface-50 dark:hover:bg-surface-800/50 border border-transparent'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${badge.bg}`}>
                            {badge.label}
                          </span>
                          <span className="text-[11px] text-surface-500 dark:text-surface-400 font-mono">
                            {formatDateTime(em.sent_at)}
                          </span>
                        </div>

                        <p className={`text-xs font-bold truncate ${isSelected ? 'text-brand-700 dark:text-brand-300' : 'text-surface-900 dark:text-white'}`}>
                          {em.subject || 'Automated Renewal Communication'}
                        </p>

                        <div className="flex items-center justify-between text-[11px] text-surface-500 dark:text-surface-400">
                          <span className="truncate font-mono">{em.recipient_email}</span>
                          <span className="font-black text-[9px] px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-400 dark:border-emerald-500/30">
                            {String(em.status || 'SENT').toUpperCase()}
                          </span>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* Right column: Full Email Inspector / Reader (7 cols) */}
            <div className="lg:col-span-7 flex flex-col bg-white dark:bg-surface-900 rounded-3xl border border-surface-200 dark:border-surface-800 shadow-sm overflow-hidden">
              {selectedEmail ? (
                <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
                  {/* Email header */}
                  <div className="p-5 border-b border-surface-150 dark:border-surface-800 bg-surface-50/50 dark:bg-surface-900/60 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold border ${getEmailTypeBadge(selectedEmail.email_type).bg}`}>
                            {getEmailTypeBadge(selectedEmail.email_type).label}
                          </span>
                          <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Dispatched Successfully
                          </span>
                        </div>
                        <h2 className="text-base sm:text-lg font-black text-surface-950 dark:text-white leading-snug break-words">
                          {selectedEmail.subject || 'Automated Renewal Communication'}
                        </h2>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs pt-2 border-t border-surface-200/60 dark:border-surface-800 text-surface-600 dark:text-surface-300">
                      <div>
                        <span className="font-bold text-surface-400">To: </span>
                        <span className="font-mono font-bold text-surface-900 dark:text-white">{selectedEmail.recipient_email}</span>
                      </div>
                      <div>
                        <span className="font-bold text-surface-400">Date: </span>
                        <span className="font-mono">{formatDateTime(selectedEmail.sent_at)}</span>
                      </div>
                      <div>
                        <span className="font-bold text-surface-400">Client: </span>
                        <span className="font-semibold text-surface-900 dark:text-white">{selectedEmail.client_name || clientName}</span>
                      </div>
                      <div>
                        <span className="font-bold text-surface-400">Service: </span>
                        <span className="font-semibold text-surface-900 dark:text-white">{selectedEmail.service || 'Subscription Renewal'}</span>
                      </div>
                    </div>
                  </div>

                  {/* Email body canvas */}
                  <div className="flex-1 overflow-y-auto custom-scrollbar p-6 bg-surface-100/40 dark:bg-[#060a13]/80">
                    {selectedEmail.message_body ? (
                      <div
                        className="bg-white dark:bg-surface-900 p-6 sm:p-8 rounded-2xl border border-surface-200 dark:border-surface-800 shadow-sm max-w-2xl mx-auto prose dark:prose-invert text-sm"
                        dangerouslySetInnerHTML={{ __html: selectedEmail.message_body }}
                      />
                    ) : (
                      /* High-fidelity simulation of the dispatched renewal notice email */
                      <div className="bg-white dark:bg-surface-900 rounded-3xl border border-surface-200 dark:border-surface-800 shadow-sm max-w-2xl mx-auto overflow-hidden">
                        {/* Email Branding Top Header */}
                        <div className="bg-gradient-to-r from-brand-600 to-indigo-600 p-6 text-white text-center">
                          <p className="text-xs uppercase tracking-widest font-black text-brand-100">
                            Official Renewal Notice
                          </p>
                          <h3 className="text-xl font-black mt-1">
                            {selectedEmail.service || 'Software Subscription Renewal'}
                          </h3>
                          <p className="text-xs text-brand-100 mt-1">
                            Dispatched to {selectedEmail.recipient_email}
                          </p>
                        </div>

                        {/* Email Content Body */}
                        <div className="p-6 sm:p-8 space-y-5 text-surface-800 dark:text-surface-200 text-sm leading-relaxed">
                          <p>
                            Dear <strong>{clientName}</strong> Team,
                          </p>
                          <p>
                            This is an automated notification regarding your subscription for{' '}
                            <strong>{selectedEmail.service || 'your service'}</strong>.
                          </p>

                          <div className="p-4 rounded-2xl bg-surface-50 dark:bg-surface-800/60 border border-surface-200 dark:border-surface-700 space-y-2 text-xs">
                            <div className="flex justify-between py-1 border-b border-surface-200 dark:border-surface-700">
                              <span className="text-surface-500 font-semibold">Account / Client:</span>
                              <span className="font-bold text-surface-900 dark:text-white">{clientName}</span>
                            </div>
                            <div className="flex justify-between py-1 border-b border-surface-200 dark:border-surface-700">
                              <span className="text-surface-500 font-semibold">Service Plan:</span>
                              <span className="font-bold text-surface-900 dark:text-white">{selectedEmail.service || 'Subscription Renewal'}</span>
                            </div>
                            <div className="flex justify-between py-1 border-b border-surface-200 dark:border-surface-700">
                              <span className="text-surface-500 font-semibold">Notification Stage:</span>
                              <span className="font-bold text-brand-600 dark:text-brand-400">
                                {getEmailTypeBadge(selectedEmail.email_type).label}
                              </span>
                            </div>
                            <div className="flex justify-between py-1">
                              <span className="text-surface-500 font-semibold">Delivery Timestamp:</span>
                              <span className="font-mono font-semibold">{formatDateTime(selectedEmail.sent_at)}</span>
                            </div>
                          </div>

                          <p className="text-xs text-surface-600 dark:text-surface-400 leading-relaxed">
                            To ensure continuous service availability without interruption, please review the renewal details or reply directly to this notice.
                          </p>

                          <div className="pt-4 border-t border-surface-200 dark:border-surface-700 text-xs text-surface-500 dark:text-surface-400">
                            <p className="font-bold text-surface-700 dark:text-surface-300">MarsLab Renewal Management Team</p>
                            <p className="text-[11px] text-surface-400 mt-0.5">Automated Enterprise Notification Engine • All reminders logged for audit compliance</p>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="flex-1 flex flex-col items-center justify-center p-8 text-surface-400 text-xs">
                  <Mail className="w-10 h-10 mb-2 opacity-40" />
                  Select an email from the left to read its full content.
                </div>
              )}
            </div>
          </div>
        ) : (
          /* TAB 2: CLIENT & CONTRACT DETAILS (Full information overview) */
          <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar space-y-6 max-w-7xl mx-auto w-full">
            {/* Contacts & Primary Profile */}
            <div className="bg-white dark:bg-surface-900 rounded-3xl p-6 border border-surface-200 dark:border-surface-800 shadow-sm space-y-4">
              <h2 className="text-sm font-bold uppercase tracking-wider text-surface-500 dark:text-surface-400 flex items-center gap-2 border-b border-surface-150 dark:border-surface-800 pb-3">
                <User className="w-4 h-4 text-brand-500" />
                Client Profile &amp; Contact Information
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-surface-500 mb-0.5">Account Name</p>
                  <p className="text-sm font-bold text-surface-900 dark:text-white">{clientName}</p>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-surface-500 mb-0.5">Primary Email</p>
                  <div className="flex items-center gap-1.5">
                    <p className="text-xs font-mono font-bold text-surface-900 dark:text-white truncate">{clientDetails.client_email || '—'}</p>
                    {clientDetails.client_email && (
                      <button type="button" onClick={() => handleCopy(clientDetails.client_email, 'tab-email')} className="text-surface-400 hover:text-brand-500 cursor-pointer">
                        {copiedKey === 'tab-email' ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                    )}
                  </div>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-surface-500 mb-0.5">Contact Phone</p>
                  <p className="text-xs font-mono font-bold text-surface-900 dark:text-white">{clientDetails.contact_number || '—'}</p>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-surface-500 mb-0.5">Account Manager / Owner</p>
                  <p className="text-xs font-semibold text-surface-900 dark:text-white">{clientDetails.owner || 'Unassigned'}</p>
                </div>
              </div>
            </div>

            {/* List of active renewals and contracts */}
            <div className="bg-white dark:bg-surface-900 rounded-3xl border border-surface-200 dark:border-surface-800 shadow-sm overflow-hidden">
              <div className="p-5 border-b border-surface-150 dark:border-surface-800 flex items-center justify-between">
                <div>
                  <h3 className="text-base font-black text-surface-900 dark:text-white flex items-center gap-2">
                    <FileText className="w-4 h-4 text-brand-500" />
                    Active Contracts &amp; Services ({renewals.length})
                  </h3>
                  <p className="text-xs text-surface-500 dark:text-surface-400 mt-0.5">
                    All renewal contracts registered under {clientName}
                  </p>
                </div>
                <span className="text-xs font-mono font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-500/10 px-3 py-1 rounded-xl border border-emerald-200 dark:border-emerald-500/30">
                  Total: {formatCurrency(clientDetails.total_contract_value || 0)}
                </span>
              </div>

              {renewals.length === 0 ? (
                <div className="p-10 text-center text-surface-400 text-xs">
                  <Building2 className="w-8 h-8 mx-auto mb-2 opacity-40" />
                  No direct renewal contracts found on file for this client.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-surface-50/75 dark:bg-surface-800/50 border-b border-surface-200 dark:border-surface-700 text-surface-500 uppercase tracking-wider font-bold text-[10px]">
                        <th className="px-4 py-3">RMT ID</th>
                        <th className="px-4 py-3">Service &amp; Product</th>
                        <th className="px-4 py-3">Vendor</th>
                        <th className="px-4 py-3">Renewal Date</th>
                        <th className="px-4 py-3">Contract Value</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3">Quotation #</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-surface-100 dark:divide-surface-800">
                      {renewals.map(r => (
                        <tr key={r.id} className="hover:bg-surface-50/50 dark:hover:bg-surface-800/30 transition-colors">
                          <td className="px-4 py-3 font-mono font-bold text-brand-600 dark:text-brand-400">
                            {r.unique_id || `#${r.id}`}
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-bold text-surface-900 dark:text-white">{r.service}</div>
                            {r.product && <div className="text-[10px] text-surface-400">{r.product}</div>}
                          </td>
                          <td className="px-4 py-3 text-surface-600 dark:text-surface-300">
                            {r.vendor || '—'}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <div className="font-bold text-surface-900 dark:text-white">{formatDate(r.renewal_date)}</div>
                            {r.days_left !== null && (
                              <span className={`text-[10px] font-semibold ${
                                r.days_left < 0 ? 'text-rose-600' : r.days_left <= 7 ? 'text-amber-600' : 'text-emerald-600'
                              }`}>
                                {r.days_left < 0 ? `Expired ${Math.abs(r.days_left)}d ago` : r.days_left === 0 ? 'Due today' : `${r.days_left}d left`}
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 font-mono font-bold text-surface-900 dark:text-white">
                            {formatCurrency(r.value)}
                          </td>
                          <td className="px-4 py-3">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${getStatusColor(r.status)}`}>
                              {r.status || 'Active'}
                            </span>
                          </td>
                          <td className="px-4 py-3 font-mono text-surface-600 dark:text-surface-400">
                            {r.quotation_number ? `#${r.quotation_number}` : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </main>
    </div>,
    document.body
  );
}
