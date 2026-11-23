import React, { useState } from 'react';
import {
  X, Edit3, Send, Share2, Printer, CheckCircle2, ChevronDown,
  Paperclip, MessageSquare, MoreHorizontal, Sparkles, Plus,
  FileText, Clock, Trash2, Copy, Eye, Check, AlertCircle, Search,
  Lock
} from 'lucide-react';
import toast from 'react-hot-toast';
import ZohoQuotePaper from './ZohoQuotePaper';
import InvoiceSenderModal from './InvoiceSenderModal';
import GlassDatePicker from '../GlassDatePicker';
import AppSelect from '../AppSelect';
import { formatDate } from '../../utils/formatters';

export default function ZohoQuoteSplitView({
  quotes = [],
  selectedQuote,
  onSelectQuote,
  onClose,
  onEditQuote,
  onNewQuote,
  onRefreshQuotes,
  onMarkAgreed,
  apiToken
}) {
  const [activeTab, setActiveTab] = useState('details'); // 'details' | 'activity'
  const [viewMode, setViewMode] = useState('details'); // 'details' | 'pdf'
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [showStatusMenu, setShowStatusMenu] = useState(false);
  const [showMoreActions, setShowMoreActions] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [showRecordPayment, setShowRecordPayment] = useState(false);
  const [showInvoiceSender, setShowInvoiceSender] = useState(false);
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentMode, setPaymentMode] = useState('Bank Transfer (NEFT/RTGS)');
  const [paymentRef, setPaymentRef] = useState('');
  const [paymentDate, setPaymentDate] = useState(new Date().toISOString().split('T')[0]);

  // Handle Record Payment
  const handleRecordPayment = async (e) => {
    e.preventDefault();
    if (!selectedQuote?.id) return;
    const amt = parseFloat(paymentAmount);
    if (isNaN(amt) || amt <= 0) {
      toast.error('Please enter a valid payment amount');
      return;
    }
    setIsProcessing(true);
    try {
      const res = await fetch(`/api/quotations/${selectedQuote.id}/payments`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(apiToken ? { Authorization: `Bearer ${apiToken}` } : {})
        },
        body: JSON.stringify({
          amount: amt,
          paymentDate,
          paymentMode,
          referenceNumber: paymentRef,
          bankAccount: 'HDFC Bank - 50200081531173 (Ayanavaram)',
          notes: 'Recorded from Quotation Split View'
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to record payment');

      toast.success(data.message || 'Payment recorded successfully!');
      setShowRecordPayment(false);
      setPaymentAmount('');
      setPaymentRef('');
      if (onRefreshQuotes) onRefreshQuotes();
    } catch (err) {
      toast.error(err.message || 'Error recording payment');
    } finally {
      setIsProcessing(false);
    }
  };

  if (!selectedQuote) return null;

  // Filter left list
  const filteredQuotes = quotes.filter(q => {
    const matchesSearch = !searchQuery ||
      (q.client_name && q.client_name.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (q.quotation_number && q.quotation_number.toLowerCase().includes(searchQuery.toLowerCase()));

    const matchesStatus = statusFilter === 'all' || String(q.status).toLowerCase() === statusFilter.toLowerCase();
    return matchesSearch && matchesStatus;
  });

  // Action: Convert to Invoice
  const handleConvertToInvoice = async () => {
    if (!selectedQuote?.id) return;
    if (selectedQuote.status === 'draft' || (!['sent', 'agreed'].includes(selectedQuote.status))) {
      toast.error('The quotation must be sent to the client before converting to an invoice.');
      return;
    }
    if (selectedQuote.status === 'invoiced' || selectedQuote.invoice_number) {
      toast.error(`Quotation has already been converted to Invoice #${selectedQuote.invoice_number || 'INV'}.`);
      return;
    }
    setIsProcessing(true);
    try {
      const res = await fetch(`/api/quotations/${selectedQuote.id}/convert-to-invoice`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(apiToken ? { Authorization: `Bearer ${apiToken}` } : {})
        }
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to convert to invoice');

      toast.success(`Quote #${selectedQuote.quotation_number} converted to Invoice!`);
      if (onRefreshQuotes) onRefreshQuotes();
    } catch (err) {
      toast.error(err.message || 'Error converting to invoice');
    } finally {
      setIsProcessing(false);
    }
  };

  // Action: Update Status
  const handleUpdateStatus = async (newStatus) => {
    if (!selectedQuote?.id) return;
    setIsProcessing(true);
    try {
      const res = await fetch(`/api/quotations/${selectedQuote.id}/status`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(apiToken ? { Authorization: `Bearer ${apiToken}` } : {})
        },
        body: JSON.stringify({ status: newStatus })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update status');

      toast.success(`Quote marked as ${newStatus.toUpperCase()}`);
      setShowMoreActions(false);
      if (onRefreshQuotes) onRefreshQuotes();
    } catch (err) {
      toast.error(err.message || 'Error updating status');
    } finally {
      setIsProcessing(false);
    }
  };

  // Action: Duplicate / Clone
  const handleDuplicate = async () => {
    if (!selectedQuote?.id) return;
    setIsProcessing(true);
    try {
      const res = await fetch(`/api/quotations/${selectedQuote.id}/duplicate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(apiToken ? { Authorization: `Bearer ${apiToken}` } : {})
        }
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to clone quote');

      toast.success(data.message || 'Quote cloned successfully');
      setShowMoreActions(false);
      if (onRefreshQuotes) onRefreshQuotes();
    } catch (err) {
      toast.error(err.message || 'Error duplicating quote');
    } finally {
      setIsProcessing(false);
    }
  };

  // Action: Delete Quote
  const handleDelete = async () => {
    if (!window.confirm(`Are you sure you want to delete Quotation #${selectedQuote.quotation_number}?`)) return;
    setIsProcessing(true);
    try {
      const res = await fetch(`/api/quotations/${selectedQuote.id}`, {
        method: 'DELETE',
        headers: apiToken ? { Authorization: `Bearer ${apiToken}` } : {}
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to delete quote');

      toast.success('Quote deleted successfully');
      setShowMoreActions(false);
      if (onRefreshQuotes) onRefreshQuotes();
      if (onClose) onClose();
    } catch (err) {
      toast.error(err.message || 'Error deleting quote');
    } finally {
      setIsProcessing(false);
    }
  };

  // Action: Resend Email
  const handleResendEmail = async () => {
    if (!selectedQuote?.id) return;
    setIsProcessing(true);
    try {
      const res = await fetch(`/api/quotations/${selectedQuote.id}/resend`, {
        method: 'POST',
        headers: apiToken ? { Authorization: `Bearer ${apiToken}` } : {}
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to resend quotation');
      toast.success(`Quotation email re-sent to ${selectedQuote.client_email}!`);
    } catch (err) {
      toast.error(err.message || 'Error resending email');
    } finally {
      setIsProcessing(false);
    }
  };

  // Action: Share link
  const handleShare = () => {
    const portalUrl = `${window.location.origin}/quotation-response?token=${selectedQuote.response_token || ''}`;
    navigator.clipboard.writeText(portalUrl);
    toast.success('Quotation client approval link copied to clipboard!');
  };

  // Action: WhatsApp Pitch Copy
  const handleWhatsAppShare = () => {
    const portalUrl = `${window.location.origin}/quotation-response?token=${selectedQuote.response_token || ''}`;
    const company = selectedQuote.branding?.company_name || 'COMMERCIAL';
    const text = `*${company.toUpperCase()} QUOTATION*\n` +
      `Dear ${selectedQuote.client_name},\n` +
      `Please review quotation *#${selectedQuote.quotation_number}* for ₹${Number(selectedQuote.grand_total || 0).toLocaleString('en-IN')}.\n` +
      `👉 *Review & Approve Quotation:* ${portalUrl}\n\n` +
      `Looking forward to partnering with you!`;
    navigator.clipboard.writeText(text);
    toast.success('WhatsApp quotation pitch copied to clipboard! Ready to paste.', { icon: '💬' });
  };

  // Action: Print / PDF
  const handlePrint = () => {
    window.print();
  };

  const getStatusColor = (st) => {
    switch (String(st).toLowerCase()) {
      case 'invoiced':
        return 'text-emerald-700 bg-emerald-50 border-emerald-200';
      case 'sent':
        return 'text-blue-700 bg-blue-50 border-blue-200';
      case 'accepted':
      case 'agreed':
        return 'text-emerald-700 bg-emerald-50 border-emerald-200';
      case 'expired':
        return 'text-slate-600 bg-slate-100 border-slate-200';
      case 'draft':
        return 'text-amber-700 bg-amber-50 border-amber-200';
      case 'declined':
      case 'disagreed':
        return 'text-surface-700 bg-surface-100 border-surface-300 dark:text-surface-300 dark:bg-surface-800';
      default:
        return 'text-slate-600 bg-slate-100 border-slate-200';
    }
  };

  return (
    <div className="flex h-[calc(100vh-140px)] min-h-[600px] bg-slate-100/70 rounded-lg border border-slate-200 overflow-hidden font-sans">
      
      {/* ──────────────────────────────────────────────────────────
          LEFT PANEL: Compact Quotes List Sidebar (Zoho Books Style)
          ────────────────────────────────────────────────────────── */}
      <div className="w-80 sm:w-96 bg-white border-r border-slate-200 flex flex-col shrink-0 print:hidden">
        
        {/* Left Header */}
        <div className="p-3 border-b border-slate-200 bg-slate-50/60 flex items-center justify-between">
          <div className="relative">
            <button
              onClick={() => setShowStatusMenu(!showStatusMenu)}
              className="flex items-center gap-1.5 font-bold text-slate-800 text-sm hover:text-slate-900"
            >
              <span>{statusFilter === 'all' ? 'All Quotes' : `${statusFilter.toUpperCase()} Quotes`}</span>
              <ChevronDown className="w-4 h-4 text-slate-400" />
            </button>
            {showStatusMenu && (
              <div className="absolute top-full left-0 mt-1 w-44 bg-white border border-slate-200 rounded shadow-lg py-1 z-20 text-xs">
                {['all', 'draft', 'sent', 'expired', 'invoiced', 'accepted', 'declined'].map(st => (
                  <button
                    key={st}
                    onClick={() => { setStatusFilter(st); setShowStatusMenu(false); }}
                    className="w-full text-left px-3 py-1.5 hover:bg-slate-50 capitalize font-medium text-slate-700"
                  >
                    {st === 'all' ? 'All Quotes' : `${st} Quotes`}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              onClick={onNewQuote}
              title="Create New Quote"
              className="p-1.5 bg-brand-600 hover:bg-brand-700 text-white rounded-lg transition-colors shadow-sm cursor-pointer"
            >
              <Plus className="w-4 h-4" />
            </button>
            <button
              onClick={onRefreshQuotes}
              title="Refresh"
              className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded"
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Quick Search */}
        <div className="p-2 border-b border-slate-100">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
            <input
              type="text"
              placeholder="Search quotes or clients..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded text-xs focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
          </div>
        </div>

        {/* Quotes List Items */}
        <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
          {filteredQuotes.map(q => {
            const isSelected = q.id === selectedQuote?.id;
            return (
              <div
                key={q.id}
                onClick={() => onSelectQuote(q)}
                className={`p-3.5 cursor-pointer transition-colors text-xs ${
                  isSelected
                    ? 'bg-blue-50/70 border-l-4 border-l-blue-600'
                    : 'hover:bg-slate-50 border-l-4 border-l-transparent'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      readOnly
                      className="rounded text-blue-600 focus:ring-0"
                    />
                    <h4 className="font-bold text-slate-900 truncate max-w-[180px]">
                      {q.client_name}
                    </h4>
                  </div>
                  <span className="font-bold font-mono text-slate-900 text-xs shrink-0">
                    ₹{Number(q.grand_total || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </div>

                <div className="flex items-center justify-between mt-1 text-[11px] text-slate-500">
                  <div className="flex items-center gap-1.5 font-mono text-blue-600">
                    <span>{q.quotation_number}</span>
                    <span className="text-slate-300">•</span>
                    <span className="text-slate-500">{formatDate(q.quote_date || q.created_at)}</span>
                  </div>
                  <span className={`px-1.5 py-0.5 rounded font-bold uppercase tracking-wider text-[10px] border ${getStatusColor(q.status)}`}>
                    {q.status}
                  </span>
                </div>
              </div>
            );
          })}

          {filteredQuotes.length === 0 && (
            <div className="p-8 text-center text-slate-400 text-xs">
              No quotes match your filter.
            </div>
          )}
        </div>
      </div>

      {/* ──────────────────────────────────────────────────────────
          RIGHT PANEL: Quotation Detail & Management Toolbar
          ────────────────────────────────────────────────────────── */}
      <div className="flex-1 flex flex-col bg-slate-50 overflow-hidden">
        
        {/* Top Management Header & Action Bar */}
        <div className="bg-white border-b border-slate-200 px-6 py-3 flex flex-wrap items-center justify-between gap-3 shadow-xs print:hidden">
          <div>
            <p className="text-[11px] text-slate-500">Branch: {selectedQuote.branch || 'Head Office'}</p>
            <h1 className="text-xl font-bold font-mono text-slate-900">
              {selectedQuote.quotation_number}
            </h1>
          </div>

          {/* Action Toolbar */}
          <div className="flex items-center flex-wrap gap-1.5 text-xs font-semibold">
            <button
              onClick={() => onEditQuote(selectedQuote)}
              className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded flex items-center gap-1 transition-colors"
            >
              <Edit3 className="w-3.5 h-3.5" /> Edit
            </button>
            <button
              onClick={handleResendEmail}
              className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded flex items-center gap-1 transition-colors"
            >
              <Send className="w-3.5 h-3.5" /> Send
            </button>
            <button
              onClick={handleShare}
              className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded flex items-center gap-1 transition-colors"
            >
              <Share2 className="w-3.5 h-3.5" /> Share
            </button>
            <button
              onClick={handlePrint}
              className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded flex items-center gap-1 transition-colors"
            >
              <Printer className="w-3.5 h-3.5" /> PDF/Print
            </button>
            {selectedQuote.status === 'invoiced' || selectedQuote.invoice_number ? (
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setShowInvoiceSender(true)}
                  className="px-3 py-1.5 bg-brand-600 hover:bg-brand-700 text-white rounded-lg flex items-center gap-1 transition-colors shadow-sm font-bold cursor-pointer"
                  title="Send Invoice to Customer"
                >
                  <Send className="w-3.5 h-3.5" /> Send Invoice
                </button>
                <button
                  onClick={() => {
                    const gTotal = parseFloat(selectedQuote.grand_total) || 0;
                    const aPaid = parseFloat(selectedQuote.amount_paid) || 0;
                    setPaymentAmount(Math.max(0, gTotal - aPaid).toString());
                    setShowRecordPayment(true);
                  }}
                  className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg flex items-center gap-1 transition-colors shadow-sm font-bold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Record Payment
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                {selectedQuote.status === 'sent' && onMarkAgreed && (
                  <button
                    onClick={() => onMarkAgreed(selectedQuote)}
                    className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg flex items-center gap-1 transition-colors shadow-sm font-bold cursor-pointer"
                    title="Client verbally approved? Mark as Won!"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> Mark Won
                  </button>
                )}
                {['sent', 'agreed'].includes(selectedQuote.status) ? (
                  <button
                    onClick={handleConvertToInvoice}
                    disabled={isProcessing}
                    className="px-3 py-1.5 bg-brand-600 hover:bg-brand-700 text-white rounded-lg flex items-center gap-1 transition-colors shadow-sm font-bold cursor-pointer disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> Convert to Invoice
                  </button>
                ) : (
                  <button
                    disabled
                    className="px-3 py-1.5 bg-slate-100 text-slate-400 rounded-lg flex items-center gap-1 text-xs font-medium cursor-not-allowed border border-dashed border-slate-200"
                    title="Quotation must be sent to the client before converting to an invoice"
                  >
                    <Lock className="w-3.5 h-3.5 text-slate-400" /> Convert to Invoice (Send Quote First)
                  </button>
                )}
              </div>
            )}

            {/* More Actions Menu */}
            <div className="relative">
              <button
                onClick={() => setShowMoreActions(!showMoreActions)}
                className="p-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded transition-colors"
              >
                <MoreHorizontal className="w-4 h-4" />
              </button>
              {showMoreActions && (
                <div className="absolute right-0 top-full mt-1 w-48 bg-white border border-slate-200 rounded shadow-xl py-1 z-30 text-xs">
                  <button
                    onClick={handleDuplicate}
                    className="w-full text-left px-3 py-2 hover:bg-slate-50 flex items-center gap-2 text-slate-700"
                  >
                    <Copy className="w-3.5 h-3.5 text-slate-400" /> Clone Quote
                  </button>
                  <button
                    onClick={() => handleUpdateStatus('accepted')}
                    className="w-full text-left px-3 py-2 hover:bg-slate-50 flex items-center gap-2 text-emerald-700"
                  >
                    <Check className="w-3.5 h-3.5" /> Mark as Accepted
                  </button>
                  <button
                    onClick={() => handleUpdateStatus('declined')}
                    className="w-full text-left px-3 py-2 hover:bg-slate-50 flex items-center gap-2 text-amber-700"
                  >
                    <AlertCircle className="w-3.5 h-3.5" /> Mark as Declined
                  </button>
                  <button
                    onClick={() => handleUpdateStatus('expired')}
                    className="w-full text-left px-3 py-2 hover:bg-slate-50 flex items-center gap-2 text-slate-600"
                  >
                    <Clock className="w-3.5 h-3.5" /> Mark as Expired
                  </button>
                  <div className="border-t my-1"></div>
                  <button
                    onClick={handleDelete}
                    className="w-full text-left px-3 py-2 hover:bg-red-50 flex items-center gap-2 text-red-600"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Delete Quote
                  </button>
                </div>
              )}
            </div>

            {/* Close Split View Button */}
            <button
              onClick={onClose}
              title="Close Detail View"
              className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded ml-2"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* "LIVE APPROVAL & DEAL DESK" Contextual Banner */}
        {selectedQuote.status === 'agreed' ? (
          <div className="bg-emerald-50 border-b border-emerald-200 px-6 py-2.5 flex items-center justify-between text-xs print:hidden">
            <div className="flex items-center gap-2 text-emerald-900 font-medium">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>
                <strong>✓ CLIENT APPROVED &amp; WON!</strong> {selectedQuote.responded_at ? `Accepted on ${formatDate(selectedQuote.responded_at)}.` : 'Client accepted proposal.'} Ready for Tax Invoicing.
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={handleConvertToInvoice}
                disabled={isProcessing}
                className="px-3 py-1 bg-brand-600 hover:bg-brand-700 text-white font-bold rounded-lg text-xs transition-colors shadow-xs cursor-pointer"
              >
                Convert to Invoice
              </button>
            </div>
          </div>
        ) : selectedQuote.status === 'disagreed' ? (
          <div className="bg-amber-50 border-b border-amber-200 px-6 py-2.5 flex items-center justify-between text-xs print:hidden">
            <div className="flex items-center gap-2 text-amber-900 font-medium truncate">
              <MessageSquare className="w-4 h-4 text-amber-600 shrink-0" />
              <span className="truncate">
                <strong>REVISION REQUESTED:</strong> {selectedQuote.client_feedback ? `"${selectedQuote.client_feedback}"` : 'Client requested pricing/scope adjustments.'}
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={() => onEditQuote && onEditQuote(selectedQuote)}
                className="px-3 py-1 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-lg text-xs transition-colors shadow-xs cursor-pointer"
              >
                Edit &amp; Revise Quote
              </button>
            </div>
          </div>
        ) : selectedQuote.status === 'sent' ? (
          <div className="bg-blue-50 border-b border-blue-200 px-6 py-2.5 flex items-center justify-between text-xs print:hidden">
            <div className="flex items-center gap-2 text-blue-900 font-medium">
              <Sparkles className="w-4 h-4 text-blue-600 shrink-0" />
              <span>
                <strong>AWAITING CLIENT DECISION:</strong> Client decision link is live on email &amp; portal.
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={handleWhatsAppShare}
                className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg text-xs transition-colors shadow-xs cursor-pointer flex items-center gap-1"
                title="Copy WhatsApp Pitch"
              >
                <Share2 className="w-3 h-3" /> WhatsApp Pitch
              </button>
              {onMarkAgreed && (
                <button
                  onClick={() => onMarkAgreed(selectedQuote)}
                  className="px-2.5 py-1 bg-emerald-100 hover:bg-emerald-200 text-emerald-800 font-bold rounded-lg text-xs transition-colors cursor-pointer"
                  title="Verbal approval over phone"
                >
                  ✓ Verbal Won
                </button>
              )}
            </div>
          </div>
        ) : selectedQuote.status === 'invoiced' ? (
          <div className="bg-purple-50 border-b border-purple-200 px-6 py-2.5 flex items-center justify-between text-xs print:hidden">
            <div className="flex items-center gap-2 text-purple-900 font-medium">
              <FileText className="w-4 h-4 text-purple-600 shrink-0" />
              <span>
                <strong>OFFICIAL TAX INVOICE:</strong> {selectedQuote.invoice_number || 'INV'} • Payment Status: {selectedQuote.payment_status === 'paid' ? 'Paid in Full' : 'Pending Receipt'}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setShowInvoiceSender(true)}
                className="px-3 py-1 bg-brand-600 hover:bg-brand-700 text-white font-bold rounded-lg text-xs transition-colors shadow-xs cursor-pointer flex items-center gap-1"
              >
                <Send className="w-3 h-3" /> Send to Customer
              </button>
            </div>
          </div>
        ) : null}

        {/* Tabs: Quote Details | Activity */}
        <div className="bg-white px-6 pt-3 border-b border-slate-200 flex items-center justify-between text-xs print:hidden">
          <div className="flex items-center gap-6">
            <button
              onClick={() => setActiveTab('details')}
              className={`pb-2.5 font-bold transition-colors border-b-2 ${
                activeTab === 'details'
                  ? 'border-blue-600 text-blue-600'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              Quote Details
            </button>
            <button
              onClick={() => setActiveTab('activity')}
              className={`pb-2.5 font-bold transition-colors border-b-2 ${
                activeTab === 'activity'
                  ? 'border-blue-600 text-blue-600'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              Activity
            </button>
          </div>

          <div className="flex items-center border border-slate-200 rounded p-0.5 bg-slate-100/50 text-[11px] font-semibold">
            <button
              onClick={() => setViewMode('details')}
              className={`px-2.5 py-0.5 rounded transition-colors ${
                viewMode === 'details' ? 'bg-white shadow-xs text-slate-900' : 'text-slate-500'
              }`}
            >
              Details
            </button>
            <button
              onClick={() => setViewMode('pdf')}
              className={`px-2.5 py-0.5 rounded transition-colors ${
                viewMode === 'pdf' ? 'bg-white shadow-xs text-slate-900' : 'text-slate-500'
              }`}
            >
              PDF
            </button>
          </div>
        </div>

        {/* Scrollable Document Container */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-8">
          {activeTab === 'details' ? (
            <ZohoQuotePaper
              quote={selectedQuote}
              isInvoice={selectedQuote.status === 'invoiced' || Boolean(selectedQuote.invoice_number)}
              onConvertToInvoice={handleConvertToInvoice}
              showConvertToInvoiceBtn={(['sent', 'agreed'].includes(selectedQuote.status)) && selectedQuote.status !== 'invoiced' && !selectedQuote.invoice_number}
              onUpdateBranding={(newBranding) => {
                setSelectedQuote(prev => ({
                  ...prev,
                  branding: { ...(prev?.branding || {}), ...newBranding }
                }));
              }}
              apiToken={apiToken}
              isEditable={true}
            />
          ) : (
            /* Activity Tab */
            <div className="max-w-3xl mx-auto bg-white p-6 rounded border border-slate-200 space-y-6 text-xs text-slate-700">
              <h3 className="font-bold text-sm text-slate-900 pb-2 border-b">
                Audit Trail & Client Activity
              </h3>

              <div className="relative pl-6 space-y-6 border-l-2 border-slate-200">
                <div className="relative">
                  <div className="absolute -left-[31px] top-0.5 w-3.5 h-3.5 rounded-full bg-blue-600 border-2 border-white"></div>
                  <p className="font-bold text-slate-900">Quotation Issued</p>
                  <p className="text-slate-500 text-[11px]">
                    Quote #{selectedQuote.quotation_number} generated by {selectedQuote.salesperson || selectedQuote.sender_name || 'System Dispatch'}
                  </p>
                  <p className="text-[10px] text-slate-400 mt-0.5">
                    {formatDate(selectedQuote.quote_date || selectedQuote.created_at)}
                  </p>
                </div>

                {(selectedQuote.status === 'sent' || selectedQuote.status === 'agreed' || selectedQuote.status === 'disagreed' || selectedQuote.status === 'invoiced') && (
                  <div className="relative">
                    <div className="absolute -left-[31px] top-0.5 w-3.5 h-3.5 rounded-full bg-indigo-600 border-2 border-white"></div>
                    <p className="font-bold text-slate-900">Commercial Email Dispatched</p>
                    <p className="text-slate-500 text-[11px]">
                      Delivered to {selectedQuote.client_email} with instant acceptance link.
                    </p>
                    <p className="text-[10px] text-slate-400 mt-0.5">
                      {formatDate(selectedQuote.created_at)}
                    </p>
                  </div>
                )}

                {(selectedQuote.status === 'agreed' || selectedQuote.status === 'accepted' || (selectedQuote.status === 'invoiced' && selectedQuote.responded_at)) && (
                  <div className="relative">
                    <div className="absolute -left-[31px] top-0.5 w-3.5 h-3.5 rounded-full bg-emerald-500 border-2 border-white shadow-xs"></div>
                    <p className="font-bold text-emerald-800">✓ Client Digitally Approved Proposal</p>
                    <p className="text-slate-600 text-[11px]">
                      Official proposal agreed and accepted by {selectedQuote.client_name} ({selectedQuote.client_email}).
                    </p>
                    {selectedQuote.client_feedback && (
                      <p className="text-slate-700 italic text-[11px] mt-0.5 bg-emerald-50 p-1.5 rounded border border-emerald-200">
                        "{selectedQuote.client_feedback}"
                      </p>
                    )}
                    <p className="text-[10px] text-emerald-600 mt-0.5 font-medium">
                      {selectedQuote.responded_at ? `${formatDate(selectedQuote.responded_at)} at ${new Date(selectedQuote.responded_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'Verified via Client Portal'}
                    </p>
                  </div>
                )}

                {(selectedQuote.status === 'disagreed' || selectedQuote.status === 'rejected') && (
                  <div className="relative">
                    <div className="absolute -left-[31px] top-0.5 w-3.5 h-3.5 rounded-full bg-rose-500 border-2 border-white shadow-xs"></div>
                    <p className="font-bold text-rose-800">✕ Client Requested Revisions / Disagreed</p>
                    <p className="text-slate-600 text-[11px]">
                      Client logged objection or requested commercial/scope adjustments.
                    </p>
                    <div className="text-rose-900 italic text-[11px] mt-1 bg-rose-50 p-2 rounded border border-rose-200">
                      <strong>Client Feedback:</strong> "{selectedQuote.client_feedback || 'Client requested pricing/terms revisions.'}"
                    </div>
                    <p className="text-[10px] text-rose-500 mt-0.5 font-medium">
                      {selectedQuote.responded_at ? `${formatDate(selectedQuote.responded_at)}` : 'Logged via Response Link'}
                    </p>
                  </div>
                )}

                {selectedQuote.status === 'invoiced' && (
                  <div className="relative">
                    <div className="absolute -left-[31px] top-0.5 w-3.5 h-3.5 rounded-full bg-purple-600 border-2 border-white"></div>
                    <p className="font-bold text-purple-900">Converted to Official Invoice</p>
                    <p className="text-slate-500 text-[11px]">
                      Renewal confirmations updated. Sales Invoice generated for ₹{Number(selectedQuote.grand_total || 0).toLocaleString('en-IN')}.
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

      </div>

      {/* Record Payment Modal */}
      {showRecordPayment && (
        <div className="fixed inset-0 z-60 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full p-6 text-slate-800 space-y-4">
            <div className="flex justify-between items-center border-b pb-3">
              <h4 className="font-bold text-sm text-slate-900">
                Record Payment for {selectedQuote.invoice_number || selectedQuote.quotation_number}
              </h4>
              <button
                type="button"
                onClick={() => setShowRecordPayment(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleRecordPayment} className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Amount Received (₹) <span className="text-rose-500">*</span>
                </label>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={paymentAmount}
                  onChange={(e) => setPaymentAmount(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded font-mono font-bold text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Payment Date</label>
                  <GlassDatePicker
                    className="w-full"
                    size="sm"
                    outputFormat="YYYY-MM-DD"
                    value={paymentDate}
                    onChange={(e, val) => setPaymentDate(val !== undefined ? val : e.target.value)}
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">Mode</label>
                  <AppSelect
                    value={paymentMode}
                    onChange={(e) => setPaymentMode(e.target.value)}
                    className="w-full"
                  >
                    <option value="Bank Transfer (NEFT/RTGS)">Bank Transfer</option>
                    <option value="UPI">UPI</option>
                    <option value="Cheque">Cheque</option>
                    <option value="Card">Card</option>
                    <option value="Cash">Cash</option>
                  </AppSelect>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">UTR / Transaction Ref#</label>
                <input
                  type="text"
                  placeholder="e.g. UTR123456789"
                  value={paymentRef}
                  onChange={(e) => setPaymentRef(e.target.value)}
                  className="w-full px-3 py-1.5 border border-slate-300 rounded font-mono text-xs"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t">
                <button
                  type="button"
                  onClick={() => setShowRecordPayment(false)}
                  className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isProcessing}
                  className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded text-xs"
                >
                  Confirm Payment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Invoice Sender Modal */}
      {showInvoiceSender && (
        <InvoiceSenderModal
          invoice={selectedQuote}
          onClose={() => setShowInvoiceSender(false)}
          onSuccess={() => {
            if (onRefreshQuotes) onRefreshQuotes();
          }}
          apiToken={apiToken}
        />
      )}
    </div>
  );
}
