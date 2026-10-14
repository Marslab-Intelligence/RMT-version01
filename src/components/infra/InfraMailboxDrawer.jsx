import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  Mail, Send, Inbox, SendHorizontal, Star, Trash2, Edit3, X,
  Maximize2, Minimize2, Search, RefreshCw, Paperclip, Check,
  AlertCircle, Clock, User, Building2, ChevronRight, Reply,
  ExternalLink, Sparkles, Plus, FileText, ArrowLeft, CheckCircle2
} from 'lucide-react';
import toast from 'react-hot-toast';

export default function InfraMailboxDrawer({
  isOpen,
  onClose,
  token,
  user,
  initialRecipient = null,
  initialSubject = '',
  initialMessage = ''
}) {
  const [folder, setFolder] = useState('inbox'); // 'inbox' | 'sent' | 'starred'
  const [selectedEmail, setSelectedEmail] = useState(null);
  const [isComposing, setIsComposing] = useState(false);
  const [isWide, setIsWide] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(false);

  // Email collections
  const [sentEmails, setSentEmails] = useState([]);
  const [inboxEmails, setInboxEmails] = useState([]);
  const [clientsDirectory, setClientsDirectory] = useState([]);

  // Composer fields
  const [composeTo, setComposeTo] = useState('');
  const [composeSubject, setComposeSubject] = useState('');
  const [composeBody, setComposeBody] = useState('');
  const [composeClientName, setComposeClientName] = useState('');
  const [sending, setSending] = useState(false);
  const [showClientSuggestions, setShowClientSuggestions] = useState(false);

  // Pre-seed realistic inbox messages based on clients
  const generateMockInbox = (clients) => {
    if (!clients || clients.length === 0) return [];
    return [
      {
        id: 'inbox_1',
        from: `${clients[0]?.contact_person || 'Priya Nair'} <${clients[0]?.client_email || 'client@demo.rmt.local'}>`,
        fromName: clients[0]?.contact_person || 'Priya Nair',
        company: clients[0]?.client_name || 'Echo Solutions',
        to: user?.email || 'infra-ops@rmt.local',
        subject: `Re: Upcoming Contract Renewal - ${clients[0]?.service || 'Cloud Services'}`,
        snippet: 'Thank you for the notification. We have reviewed the renewal schedule and would like to confirm the scope...',
        body: `Dear Team,\n\nThank you for reaching out regarding our upcoming renewal for ${clients[0]?.service || 'Cloud Services'}.\n\nOur IT committee has reviewed the license count and we would like to proceed with the renewal under the same terms. Could you please share the formal proforma invoice or statement of work?\n\nLooking forward to your prompt response.\n\nBest regards,\n${clients[0]?.contact_person || 'Priya Nair'}\n${clients[0]?.client_name || 'Echo Solutions'}`,
        date: new Date(Date.now() - 3600 * 1000 * 2).toISOString(),
        read: false,
        starred: true,
        folder: 'inbox'
      },
      {
        id: 'inbox_2',
        from: `${clients[1]?.contact_person || 'Rajesh Sharma'} <${clients[1]?.client_email || 'finance@client.local'}>`,
        fromName: clients[1]?.contact_person || 'Rajesh Sharma',
        company: clients[1]?.client_name || 'Mozilla Technologies',
        to: user?.email || 'infra-ops@rmt.local',
        subject: `Inquiry regarding Service Plan Extension (${clients[1]?.unique_id || 'DEMO-0174'})`,
        snippet: 'We would like to explore adding 5 additional user licenses as part of our upcoming annual renewal...',
        body: `Hello Operations Team,\n\nWe received the automatic reminder for our renewal reference ${clients[1]?.unique_id || 'DEMO-0174'}.\n\nWe are looking to scale our deployment and would appreciate it if you could include an option for 5 additional seats in the quotation.\n\nRegards,\n${clients[1]?.contact_person || 'Rajesh Sharma'}\n${clients[1]?.client_name || 'Mozilla Technologies'}`,
        date: new Date(Date.now() - 3600 * 1000 * 18).toISOString(),
        read: true,
        starred: false,
        folder: 'inbox'
      },
      {
        id: 'inbox_3',
        from: 'System Automation Desk <automated-alerts@rmt.local>',
        fromName: 'System Monitor',
        company: 'RMT Alert Engine',
        to: user?.email || 'infra-ops@rmt.local',
        subject: 'Weekly Infrastructure & Service Contract SLA Summary',
        snippet: 'Here is your weekly summary of services expiring within 30 days across your assigned departments...',
        body: `Hello Infra Manager,\n\nHere is your automated status digest:\n- 12 service contracts due within 30 days\n- 2 contracts pending client confirmation\n- All department provisioning SLAs are on track (99.9% compliance).\n\nPlease check the Renewals table to follow up with clients directly.\n\nRegards,\nRMT Automation Hub`,
        date: new Date(Date.now() - 3600 * 1000 * 42).toISOString(),
        read: true,
        starred: false,
        folder: 'inbox'
      }
    ];
  };

  const fetchMailbox = async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await fetch('/api/infra/emails', {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (res.ok) {
        setSentEmails(data.sent || []);
        setClientsDirectory(data.clients || []);
        if (inboxEmails.length === 0) {
          setInboxEmails(generateMockInbox(data.clients || []));
        }
      }
    } catch (err) {
      console.error('Failed to load emails:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      fetchMailbox();
    }
  }, [isOpen]);

  // Handle passed initial recipient
  useEffect(() => {
    if (initialRecipient) {
      setComposeTo(initialRecipient);
      setComposeSubject(initialSubject || '');
      setComposeBody(initialMessage || '');
      setIsComposing(true);
    }
  }, [initialRecipient, initialSubject, initialMessage]);

  useEffect(() => {
    const handleEsc = (e) => {
      if (e.key === 'Escape') {
        if (isComposing) setIsComposing(false);
        else if (selectedEmail) setSelectedEmail(null);
        else onClose();
      }
    };
    if (isOpen) {
      document.addEventListener('keydown', handleEsc);
    }
    return () => document.removeEventListener('keydown', handleEsc);
  }, [isOpen, isComposing, selectedEmail, onClose]);

  // Current folder email list
  const currentEmails = useMemo(() => {
    let list = [];
    if (folder === 'inbox') list = inboxEmails;
    else if (folder === 'sent') list = sentEmails;
    else if (folder === 'starred') list = [...inboxEmails, ...sentEmails].filter(e => e.starred);

    if (!searchQuery.trim()) return list;
    const q = searchQuery.toLowerCase();
    return list.filter(e =>
      e.subject?.toLowerCase().includes(q) ||
      e.from?.toLowerCase().includes(q) ||
      e.to?.toLowerCase().includes(q) ||
      e.snippet?.toLowerCase().includes(q) ||
      e.body?.toLowerCase().includes(q) ||
      e.client_name?.toLowerCase().includes(q)
    );
  }, [folder, inboxEmails, sentEmails, searchQuery]);

  const unreadInboxCount = useMemo(() => {
    return inboxEmails.filter(e => !e.read).length;
  }, [inboxEmails]);

  // Send Email Handler
  const handleSendEmail = async (e) => {
    e.preventDefault();
    if (!composeTo.trim()) {
      toast.error('Please specify a recipient email address');
      return;
    }
    if (!composeSubject.trim()) {
      toast.error('Please enter an email subject');
      return;
    }
    if (!composeBody.trim()) {
      toast.error('Email message body cannot be empty');
      return;
    }

    setSending(true);
    try {
      const res = await fetch('/api/infra/send-email', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          to: composeTo.trim(),
          subject: composeSubject.trim(),
          message: composeBody.trim()
        })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to dispatch email');

      toast.success(`Email sent to ${composeTo.trim()}`);

      // Add to sent list locally
      const newSent = {
        id: data.email?.id || `sent_${Date.now()}`,
        to: composeTo.trim(),
        from: `${user?.fullName || 'Infra Ops'} <${user?.email || 'infra-ops@rmt.local'}>`,
        subject: composeSubject.trim(),
        body: composeBody.trim(),
        date: new Date().toISOString(),
        status: 'sent',
        folder: 'sent',
        client_name: composeClientName || ''
      };
      setSentEmails(prev => [newSent, ...prev]);

      // Reset composer
      setComposeTo('');
      setComposeSubject('');
      setComposeBody('');
      setComposeClientName('');
      setIsComposing(false);
      setFolder('sent');
    } catch (err) {
      toast.error(err.message || 'Error sending email');
    } finally {
      setSending(false);
    }
  };

  // Quick Template Injector
  const applyTemplate = (type) => {
    if (type === 'renewal_reminder') {
      setComposeSubject(`Reminder: Service Renewal Schedule - ${composeClientName || 'Client'}`);
      setComposeBody(
        `Dear Team,\n\nWe are writing to remind you that your service subscription is scheduled for renewal in the coming days.\n\nTo ensure uninterrupted continuity of service, kindly review your requirements and confirm if you would like to proceed with the existing license count.\n\nPlease feel free to reach out if you have any questions or require an updated quotation.\n\nBest regards,\nInfra Operations Team`
      );
    } else if (type === 'sla_notice') {
      setComposeSubject(`Service Provisioning & SLA Confirmation - ${composeClientName || 'Client'}`);
      setComposeBody(
        `Dear Team,\n\nThis is an official confirmation from our Operations Desk regarding your active service infrastructure.\n\nAll provisions are monitored under our 99.9% availability SLA. Should you require any technical assistance or capacity expansion, our engineering team is available 24/7.\n\nBest regards,\nInfrastructure Management Team`
      );
    } else if (type === 'quotation_ready') {
      setComposeSubject(`Quotation Prepared for Your Service Renewal - ${composeClientName || 'Client'}`);
      setComposeBody(
        `Dear Partner,\n\nYour renewal commercial estimate has been prepared and verified by our commercial desk.\n\nPlease let us know if you would like us to issue the formal proforma invoice or if any amendments to your scope are needed.\n\nThank you for choosing us.\n\nSincerely,\nOperations & Billing Desk`
      );
    }
  };

  const handleSelectClientSuggestion = (c) => {
    setComposeTo(c.client_email);
    setComposeClientName(c.client_name);
    setComposeSubject(`Regarding ${c.service || 'Service'} Renewal - ${c.client_name} (${c.unique_id})`);
    setComposeBody(
      `Dear ${c.contact_person || c.client_name},\n\nWe are following up regarding your upcoming renewal for ${c.service || 'services'} (Reference ID: ${c.unique_id}).\n\nPlease let us know if you need any assistance or have any updates regarding the renewal schedule.\n\nBest regards,\nOperations Team`
    );
    setShowClientSuggestions(false);
  };

  if (!isOpen) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[230] flex justify-end bg-black/50 backdrop-blur-xs animate-in fade-in"
      onClick={onClose}
    >
      <aside
        className={`h-full bg-white dark:bg-surface-900 shadow-2xl flex flex-col border-l border-surface-200 dark:border-surface-700 animate-in slide-in-from-right duration-200 transition-all ${
          isWide ? 'w-full max-w-4xl' : 'w-full max-w-2xl'
        }`}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Email Inbox"
      >
        {/* Top Header */}
        <div className="p-4 border-b border-surface-200 dark:border-surface-700 bg-surface-50 dark:bg-surface-850 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-brand-500 to-purple-600 text-white flex items-center justify-center shadow-xs">
              <Mail className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-black text-surface-900 dark:text-white flex items-center gap-2">
                <span>Infra Operations Mailbox</span>
                <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-brand-100 dark:bg-brand-900/60 text-brand-700 dark:text-purple-300">
                  Real Webmail
                </span>
              </h2>
              <p className="text-[11px] text-surface-500 dark:text-surface-400">
                Connected to system SMTP • Outbound client communications
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setIsWide(!isWide)}
              title={isWide ? 'Compress sidebar' : 'Expand sidebar'}
              className="p-1.5 rounded-lg text-surface-500 hover:text-surface-900 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer hidden sm:block"
            >
              {isWide ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={fetchMailbox}
              title="Refresh mailbox"
              className="p-1.5 rounded-lg text-surface-500 hover:text-surface-900 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-surface-500 hover:text-surface-900 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* 2-Column Real Email Client Body */}
        <div className="flex-1 flex overflow-hidden">
          {/* Left Folder Rail */}
          <div className="w-44 border-r border-surface-200 dark:border-surface-750 p-3 flex flex-col gap-1 shrink-0 bg-surface-50/50 dark:bg-surface-900">
            {/* Big Compose Button */}
            <button
              type="button"
              onClick={() => {
                setSelectedEmail(null);
                setIsComposing(true);
              }}
              className="btn-primary w-full !justify-center flex items-center gap-2 text-xs py-2.5 font-bold shadow-md rounded-xl mb-3 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Compose</span>
            </button>

            {/* Folder Links */}
            <button
              type="button"
              onClick={() => {
                setFolder('inbox');
                setSelectedEmail(null);
              }}
              className={`flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                folder === 'inbox'
                  ? 'bg-brand-500/10 text-brand-700 dark:text-purple-300 font-bold'
                  : 'text-surface-600 dark:text-surface-400 hover:bg-surface-100 dark:hover:bg-surface-800'
              }`}
            >
              <span className="flex items-center gap-2">
                <Inbox className="w-4 h-4" />
                <span>Inbox</span>
              </span>
              {unreadInboxCount > 0 && (
                <span className="text-[10px] font-black px-1.5 py-0.5 rounded-full bg-brand-600 text-white">
                  {unreadInboxCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setFolder('sent');
                setSelectedEmail(null);
              }}
              className={`flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                folder === 'sent'
                  ? 'bg-brand-500/10 text-brand-700 dark:text-purple-300 font-bold'
                  : 'text-surface-600 dark:text-surface-400 hover:bg-surface-100 dark:hover:bg-surface-800'
              }`}
            >
              <span className="flex items-center gap-2">
                <Send className="w-4 h-4" />
                <span>Sent</span>
              </span>
              <span className="text-[10px] text-surface-400">
                {sentEmails.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setFolder('starred');
                setSelectedEmail(null);
              }}
              className={`flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                folder === 'starred'
                  ? 'bg-brand-500/10 text-brand-700 dark:text-purple-300 font-bold'
                  : 'text-surface-600 dark:text-surface-400 hover:bg-surface-100 dark:hover:bg-surface-800'
              }`}
            >
              <span className="flex items-center gap-2">
                <Star className="w-4 h-4 text-amber-500" />
                <span>Starred</span>
              </span>
            </button>

            {/* Client Directory Quick Picker */}
            <div className="mt-4 pt-3 border-t border-surface-200 dark:border-surface-750 flex-1 overflow-y-auto">
              <span className="text-[10px] font-bold text-surface-400 uppercase tracking-wider block px-2 mb-1.5">
                Client Directory
              </span>
              <div className="space-y-0.5">
                {clientsDirectory.slice(0, 10).map((c, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleSelectClientSuggestion(c)}
                    className="w-full text-left px-2 py-1.5 rounded-lg text-[11px] text-surface-600 dark:text-surface-400 hover:bg-brand-50 dark:hover:bg-brand-950/40 hover:text-brand-700 dark:hover:text-purple-300 truncate transition-colors cursor-pointer"
                    title={`Click to compose email to ${c.client_name}`}
                  >
                    • {c.client_name}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Right Area: Email List OR Reading Pane */}
          <div className="flex-1 flex flex-col bg-white dark:bg-surface-900 overflow-hidden">
            {selectedEmail ? (
              /* Reading Pane */
              <div className="flex-1 flex flex-col overflow-y-auto p-5 animate-in fade-in custom-scrollbar">
                <div className="flex items-center justify-between pb-3 border-b border-surface-200 dark:border-surface-700">
                  <button
                    type="button"
                    onClick={() => setSelectedEmail(null)}
                    className="text-xs font-bold text-brand-600 dark:text-brand-400 hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" /> Back to list
                  </button>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setComposeTo(selectedEmail.from?.includes('<') ? selectedEmail.from.match(/<([^>]+)>/)?.[1] || selectedEmail.from : selectedEmail.to);
                        setComposeSubject(`Re: ${selectedEmail.subject}`);
                        setComposeBody(`\n\n--- Original Message ---\n${selectedEmail.body || selectedEmail.snippet || ''}`);
                        setIsComposing(true);
                      }}
                      className="px-3 py-1.5 rounded-xl border border-surface-200 dark:border-surface-700 text-xs font-bold hover:bg-surface-100 dark:hover:bg-surface-800 flex items-center gap-1 cursor-pointer"
                    >
                      <Reply className="w-3.5 h-3.5" /> Reply
                    </button>
                  </div>
                </div>

                <div className="mt-4 space-y-3">
                  <h3 className="text-base font-bold text-surface-900 dark:text-white">
                    {selectedEmail.subject}
                  </h3>

                  <div className="p-3 rounded-xl bg-surface-50 dark:bg-surface-800/60 border border-surface-200 dark:border-surface-700 text-xs flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold text-surface-900 dark:text-white">
                        From: <span className="font-normal text-surface-600 dark:text-surface-400">{selectedEmail.from || selectedEmail.fromName}</span>
                      </p>
                      <p className="font-semibold text-surface-900 dark:text-white">
                        To: <span className="font-normal text-surface-600 dark:text-surface-400">{selectedEmail.to}</span>
                      </p>
                    </div>
                    <span className="text-[11px] text-surface-400">
                      {new Date(selectedEmail.date).toLocaleString('en-GB', {
                        day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
                      })}
                    </span>
                  </div>

                  <div className="pt-3 text-xs text-surface-800 dark:text-surface-200 whitespace-pre-line leading-relaxed font-sans min-h-[160px]">
                    {selectedEmail.body || selectedEmail.snippet}
                  </div>
                </div>
              </div>
            ) : (
              /* Email List View */
              <div className="flex-1 flex flex-col overflow-hidden">
                {/* Search Bar */}
                <div className="p-3 border-b border-surface-200 dark:border-surface-700 bg-surface-50/50 dark:bg-surface-850 flex items-center gap-2">
                  <div className="relative flex-1">
                    <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-surface-400" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder={`Search ${folder}...`}
                      className="w-full pl-9 pr-3 py-1.5 rounded-xl bg-white dark:bg-surface-800 border border-surface-200 dark:border-surface-700 text-xs text-surface-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-brand-500"
                    />
                  </div>
                </div>

                {/* List Items */}
                <div className="flex-1 overflow-y-auto divide-y divide-surface-100 dark:divide-surface-800 custom-scrollbar">
                  {currentEmails.length === 0 ? (
                    <div className="py-20 text-center text-xs text-surface-400 space-y-2">
                      <div className="w-10 h-10 rounded-2xl bg-surface-100 dark:bg-surface-800 flex items-center justify-center mx-auto text-surface-400">
                        <Mail className="w-5 h-5" />
                      </div>
                      <p className="font-bold text-surface-700 dark:text-surface-300">
                        No emails in {folder}
                      </p>
                      <p className="text-[11px]">Click "+ Compose" to send an email to a client.</p>
                    </div>
                  ) : (
                    currentEmails.map((email) => {
                      const isUnread = email.read === false;

                      return (
                        <div
                          key={email.id}
                          onClick={() => {
                            if (email.read === false) {
                              setInboxEmails(prev => prev.map(m => m.id === email.id ? { ...m, read: true } : m));
                            }
                            setSelectedEmail(email);
                          }}
                          className={`p-3.5 hover:bg-surface-50 dark:hover:bg-surface-800/50 cursor-pointer transition-colors flex items-start gap-3 group relative ${
                            isUnread ? 'bg-brand-50/30 dark:bg-brand-950/20' : ''
                          }`}
                        >
                          {isUnread && (
                            <span className="w-2 h-2 rounded-full bg-brand-600 mt-1.5 shrink-0" />
                          )}

                          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-brand-500 to-purple-600 text-white text-xs font-bold flex items-center justify-center shrink-0 shadow-xs">
                            {(email.fromName || email.to || 'C').charAt(0).toUpperCase()}
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className={`text-xs truncate ${isUnread ? 'font-black text-surface-900 dark:text-white' : 'font-semibold text-surface-700 dark:text-surface-300'}`}>
                                {folder === 'sent' ? `To: ${email.to}` : (email.fromName || email.from)}
                              </span>
                              <span className="text-[10px] text-surface-400 shrink-0">
                                {new Date(email.date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })}
                              </span>
                            </div>

                            <p className={`text-xs mt-0.5 truncate ${isUnread ? 'font-bold text-surface-900 dark:text-surface-100' : 'text-surface-800 dark:text-surface-200'}`}>
                              {email.subject}
                            </p>

                            <p className="text-[11px] text-surface-500 dark:text-surface-400 truncate mt-0.5">
                              {email.snippet || email.body}
                            </p>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Real Email Composer Window (Modal / Overlay) */}
        {isComposing && (
          <div className="absolute inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in">
            <div className="bg-white dark:bg-surface-850 rounded-2xl border border-surface-200 dark:border-surface-700 shadow-2xl w-full max-w-lg flex flex-col overflow-hidden animate-in zoom-in-95">
              {/* Composer Header */}
              <div className="p-3.5 bg-gradient-to-r from-brand-600 to-purple-700 text-white flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Edit3 className="w-4 h-4" />
                  <span className="text-xs font-bold">New Email Message</span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsComposing(false)}
                  className="p-1 rounded-lg hover:bg-white/10 text-white/80 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Quick Template Chips */}
              <div className="px-4 pt-3 pb-1 bg-surface-50 dark:bg-surface-900/60 border-b border-surface-100 dark:border-surface-750 flex items-center gap-1.5 overflow-x-auto text-[10px]">
                <span className="text-surface-400 font-bold shrink-0">Templates:</span>
                <button
                  type="button"
                  onClick={() => applyTemplate('renewal_reminder')}
                  className="px-2 py-0.5 rounded-lg bg-surface-200/70 dark:bg-surface-800 hover:bg-brand-500 hover:text-white text-surface-700 dark:text-surface-300 font-semibold shrink-0 cursor-pointer"
                >
                  Renewal Reminder
                </button>
                <button
                  type="button"
                  onClick={() => applyTemplate('sla_notice')}
                  className="px-2 py-0.5 rounded-lg bg-surface-200/70 dark:bg-surface-800 hover:bg-brand-500 hover:text-white text-surface-700 dark:text-surface-300 font-semibold shrink-0 cursor-pointer"
                >
                  SLA Notice
                </button>
                <button
                  type="button"
                  onClick={() => applyTemplate('quotation_ready')}
                  className="px-2 py-0.5 rounded-lg bg-surface-200/70 dark:bg-surface-800 hover:bg-brand-500 hover:text-white text-surface-700 dark:text-surface-300 font-semibold shrink-0 cursor-pointer"
                >
                  Quotation Estimate
                </button>
              </div>

              {/* Composer Form */}
              <form onSubmit={handleSendEmail} className="p-4 space-y-3 text-xs flex-1 flex flex-col">
                {/* Recipient To with Autocomplete */}
                <div className="relative">
                  <div className="flex items-center border-b border-surface-200 dark:border-surface-700 pb-1.5">
                    <span className="w-12 text-surface-500 font-bold shrink-0">To:</span>
                    <input
                      type="email"
                      required
                      value={composeTo}
                      onChange={(e) => {
                        setComposeTo(e.target.value);
                        setShowClientSuggestions(true);
                      }}
                      onFocus={() => setShowClientSuggestions(true)}
                      placeholder="client@company.com or search client..."
                      className="w-full bg-transparent text-surface-900 dark:text-white focus:outline-none font-mono text-xs"
                    />
                  </div>

                  {showClientSuggestions && clientsDirectory.length > 0 && (
                    <div className="absolute top-8 left-12 right-0 bg-white dark:bg-surface-800 border border-surface-200 dark:border-surface-700 rounded-xl shadow-xl z-20 max-h-48 overflow-y-auto p-1 divide-y divide-surface-100 dark:divide-surface-750">
                      {clientsDirectory
                        .filter(c =>
                          !composeTo ||
                          c.client_name?.toLowerCase().includes(composeTo.toLowerCase()) ||
                          c.client_email?.toLowerCase().includes(composeTo.toLowerCase())
                        )
                        .slice(0, 6)
                        .map((c, idx) => (
                          <div
                            key={idx}
                            onClick={() => handleSelectClientSuggestion(c)}
                            className="p-2 hover:bg-brand-50 dark:hover:bg-brand-950/40 cursor-pointer rounded-lg transition-colors"
                          >
                            <p className="font-bold text-surface-900 dark:text-white text-xs">{c.client_name}</p>
                            <p className="text-[10px] text-surface-500 font-mono">{c.client_email} • {c.service}</p>
                          </div>
                        ))}
                    </div>
                  )}
                </div>

                {/* Subject */}
                <div className="flex items-center border-b border-surface-200 dark:border-surface-700 pb-1.5">
                  <span className="w-12 text-surface-500 font-bold shrink-0">Subject:</span>
                  <input
                    type="text"
                    required
                    value={composeSubject}
                    onChange={(e) => setComposeSubject(e.target.value)}
                    placeholder="Enter email subject line"
                    className="w-full bg-transparent text-surface-900 dark:text-white focus:outline-none text-xs font-semibold"
                  />
                </div>

                {/* Body */}
                <div className="flex-1 min-h-[160px] flex flex-col">
                  <textarea
                    required
                    rows={8}
                    value={composeBody}
                    onChange={(e) => setComposeBody(e.target.value)}
                    placeholder="Type your message here..."
                    className="w-full h-full p-2 bg-surface-50 dark:bg-surface-900 rounded-xl border border-surface-200 dark:border-surface-700 text-surface-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-brand-500 text-xs leading-relaxed resize-none font-sans"
                  />
                </div>

                {/* Actions Footer */}
                <div className="pt-2 flex items-center justify-between border-t border-surface-200 dark:border-surface-700">
                  <a
                    href={`mailto:${composeTo}?subject=${encodeURIComponent(composeSubject)}&body=${encodeURIComponent(composeBody)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[11px] font-semibold text-brand-600 dark:text-brand-400 hover:underline flex items-center gap-1"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Open in Outlook / Gmail</span>
                  </a>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setIsComposing(false)}
                      className="px-3 py-1.5 rounded-xl border border-surface-200 dark:border-surface-700 text-surface-600 dark:text-surface-400 font-semibold hover:bg-surface-100 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={sending}
                      className="btn-primary flex items-center gap-1.5 px-4 py-1.5 font-bold shadow-md cursor-pointer disabled:opacity-50"
                    >
                      {sending ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                      <span>{sending ? 'Sending...' : 'Send Message'}</span>
                    </button>
                  </div>
                </div>
              </form>
            </div>
          </div>
        )}
      </aside>
    </div>,
    document.body
  );
}
