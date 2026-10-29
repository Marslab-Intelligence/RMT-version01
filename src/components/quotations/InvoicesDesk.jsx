import React, { useState, useEffect, useMemo } from 'react';
import {
  Receipt, DollarSign, CreditCard, CheckCircle2, Clock,
  AlertTriangle, Printer, Download, Search, Filter, Plus,
  ChevronDown, Calendar, Building2, User, Mail, ArrowRight,
  ExternalLink, FileText, RefreshCw, X, ShieldCheck, Check,
  MoreHorizontal, ChevronRight, Hash, Landmark, Send
} from 'lucide-react';
import toast from 'react-hot-toast';
import ZohoQuotePaper from './ZohoQuotePaper';
import InvoiceSenderModal from './InvoiceSenderModal';
import { formatDate } from '../../utils/formatters';
import RollingNumber from '../common/RollingNumber';

export default function InvoicesDesk({
  apiToken,
  onRefreshQuotes,
  onNewQuote
}) {
  const [invoices, setInvoices] = useState([]);
  const [invoiceToSend, setInvoiceToSend] = useState(null);
  const [stats, setStats] = useState({
    totalInvoices: 0,
    totalInvoiced: 0,
    totalPaid: 0,
    totalPending: 0,
    paidCount: 0,
    unpaidCount: 0,
    partiallyPaidCount: 0
  });
  const [loading, setLoading] = useState(true);
  const [selectedInvoice, setSelectedInvoice] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'unpaid' | 'partially_paid' | 'paid'
  
  // Record Payment Modal State
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [paymentInvoice, setPaymentInvoice] = useState(null);
  const [submittingPayment, setSubmittingPayment] = useState(false);
  const [paymentFormData, setPaymentFormData] = useState({
    amount: '',
    paymentDate: new Date().toISOString().split('T')[0],
    paymentMode: 'Bank Transfer (NEFT/RTGS)',
    referenceNumber: '',
    bankAccount: 'HDFC Bank - 50200081531173 (Ayanavaram)',
    notes: ''
  });

  // Fetch Invoices
  const fetchInvoices = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/quotations/invoices', {
        headers: apiToken ? { Authorization: `Bearer ${apiToken}` } : {}
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to fetch invoices');

      setInvoices(data.invoices || []);
      setStats(data.stats || {
        totalInvoices: (data.invoices || []).length,
        totalInvoiced: 0,
        totalPaid: 0,
        totalPending: 0,
        paidCount: 0,
        unpaidCount: 0,
        partiallyPaidCount: 0
      });

      // Keep selection if exists, else select first
      if (data.invoices && data.invoices.length > 0) {
        if (!selectedInvoice) {
          setSelectedInvoice(data.invoices[0]);
        } else {
          const matched = data.invoices.find(inv => inv.id === selectedInvoice.id);
          setSelectedInvoice(matched || data.invoices[0]);
        }
      } else {
        setSelectedInvoice(null);
      }
    } catch (err) {
      console.error('Error fetching invoices:', err);
      toast.error('Failed to load invoices ledger');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchInvoices();
  }, [apiToken]);

  // Filtered invoices
  const filteredInvoices = useMemo(() => {
    return invoices.filter(inv => {
      const matchSearch = !searchQuery ||
        (inv.invoice_number && inv.invoice_number.toLowerCase().includes(searchQuery.toLowerCase())) ||
        (inv.quotation_number && inv.quotation_number.toLowerCase().includes(searchQuery.toLowerCase())) ||
        (inv.client_name && inv.client_name.toLowerCase().includes(searchQuery.toLowerCase()));

      const st = String(inv.payment_status || 'unpaid').toLowerCase();
      const matchStatus = statusFilter === 'all' || st === statusFilter.toLowerCase();

      return matchSearch && matchStatus;
    });
  }, [invoices, searchQuery, statusFilter]);

  // Open Record Payment Modal
  const handleOpenRecordPayment = (inv) => {
    const target = inv || selectedInvoice;
    if (!target) return;
    const gTotal = parseFloat(target.grand_total) || 0;
    const aPaid = parseFloat(target.amount_paid) || 0;
    const balance = Math.max(0, gTotal - aPaid);

    setPaymentInvoice(target);
    setPaymentFormData({
      amount: balance > 0 ? balance.toString() : '',
      paymentDate: new Date().toISOString().split('T')[0],
      paymentMode: 'Bank Transfer (NEFT/RTGS)',
      referenceNumber: '',
      bankAccount: 'HDFC Bank - 50200081531173 (Ayanavaram)',
      notes: ''
    });
    setShowPaymentModal(true);
  };

  // Submit Payment
  const handleSubmitPayment = async (e) => {
    e.preventDefault();
    if (!paymentInvoice?.id) return;
    const amt = parseFloat(paymentFormData.amount);
    if (isNaN(amt) || amt <= 0) {
      toast.error('Please enter a valid positive payment amount');
      return;
    }

    setSubmittingPayment(true);
    try {
      const res = await fetch(`/api/quotations/${paymentInvoice.id}/payments`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(apiToken ? { Authorization: `Bearer ${apiToken}` } : {})
        },
        body: JSON.stringify(paymentFormData)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to record payment');

      toast.success(data.message || 'Payment recorded successfully!');
      setShowPaymentModal(false);
      fetchInvoices();
      if (onRefreshQuotes) onRefreshQuotes();
    } catch (err) {
      toast.error(err.message || 'Error recording payment');
    } finally {
      setSubmittingPayment(false);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="space-y-6 animate-fade-in font-sans">
      
      {/* ──────────────────────────────────────────────────────────
          KPI Summary Cards
          ────────────────────────────────────────────────────────── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* KPI 1: Total Invoiced */}
        <div className="bg-white dark:bg-surface-850 p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-surface-700 shadow-2xs">
          <div className="flex items-center justify-between text-slate-500 dark:text-surface-400 mb-2">
            <span className="text-xs font-bold uppercase tracking-wider">Total Invoiced</span>
            <span className="p-2 bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 rounded-xl">
              <Receipt className="w-4 h-4" />
            </span>
          </div>
          <div className="text-2xl font-black font-mono text-slate-900 dark:text-white">
            ₹{stats.totalInvoiced.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-surface-400 mt-1 flex items-center gap-1.5">
            <span className="font-semibold text-slate-700 dark:text-slate-300">{stats.totalInvoices}</span> invoices generated
          </div>
        </div>

        {/* KPI 2: Total Collected */}
        <div className="bg-white dark:bg-surface-850 p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-surface-700 shadow-2xs">
          <div className="flex items-center justify-between text-slate-500 dark:text-surface-400 mb-2">
            <span className="text-xs font-bold uppercase tracking-wider">Total Collected</span>
            <span className="p-2 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 rounded-xl">
              <CheckCircle2 className="w-4 h-4" />
            </span>
          </div>
          <div className="text-2xl font-black font-mono text-emerald-600 dark:text-emerald-400">
            ₹{stats.totalPaid.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-surface-400 mt-1 flex items-center gap-1.5">
            <span className="font-semibold text-emerald-700 dark:text-emerald-300">{stats.paidCount}</span> fully settled invoices
          </div>
        </div>

        {/* KPI 3: Outstanding Receivables */}
        <div className="bg-white dark:bg-surface-850 p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-surface-700 shadow-2xs">
          <div className="flex items-center justify-between text-slate-500 dark:text-surface-400 mb-2">
            <span className="text-xs font-bold uppercase tracking-wider">Pending Receivables</span>
            <span className="p-2 bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 rounded-xl">
              <Clock className="w-4 h-4" />
            </span>
          </div>
          <div className="text-2xl font-black font-mono text-amber-600 dark:text-amber-400">
            ₹{stats.totalPending.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-surface-400 mt-1 flex items-center gap-1.5">
            <span className="font-semibold text-amber-700 dark:text-amber-300">{stats.unpaidCount + stats.partiallyPaidCount}</span> unpaid / partial invoices
          </div>
        </div>

        {/* KPI 4: Collection Rate */}
        <div className="bg-white dark:bg-surface-850 p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-surface-700 shadow-2xs">
          <div className="flex items-center justify-between text-slate-500 dark:text-surface-400 mb-2">
            <span className="text-xs font-bold uppercase tracking-wider">Realization Rate</span>
            <span className="p-2 bg-purple-50 dark:bg-purple-950/50 text-purple-600 dark:text-purple-400 rounded-xl">
              <DollarSign className="w-4 h-4" />
            </span>
          </div>
          <div className="text-2xl font-black font-mono text-slate-900 dark:text-white">
            <RollingNumber value={`${stats.totalInvoiced > 0 ? Math.round((stats.totalPaid / stats.totalInvoiced) * 100) : 0}%`} />
          </div>
          <div className="w-full bg-slate-100 dark:bg-surface-700 h-1.5 rounded-full mt-2 overflow-hidden">
            <div
              className="bg-purple-600 h-full rounded-full transition-all"
              style={{ width: `${stats.totalInvoiced > 0 ? Math.min(100, Math.round((stats.totalPaid / stats.totalInvoiced) * 100)) : 0}%` }}
            />
          </div>
        </div>
      </div>

      {/* ──────────────────────────────────────────────────────────
          Master-Detail Workspace: Side Column + Live Tax Invoice
          ────────────────────────────────────────────────────────── */}
      <div className="bg-white dark:bg-surface-900 rounded-2xl border border-slate-200/90 dark:border-surface-750 shadow-sm overflow-hidden flex flex-col lg:flex-row min-h-[750px]">
        
        {/* LEFT PANEL: Dedicated Invoices Column & List (w-full lg:w-96) */}
        <div className="w-full lg:w-[420px] border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-surface-750 flex flex-col bg-slate-50/50 dark:bg-surface-900">
          
          {/* Column Header & Filter */}
          <div className="p-4 border-b border-slate-200 dark:border-surface-750 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="p-1.5 bg-brand-50 dark:bg-brand-950/50 text-brand-600 dark:text-brand-400 rounded-lg">
                  <Receipt className="w-4 h-4" />
                </span>
                <h3 className="font-bold text-sm text-slate-900 dark:text-white">
                  Invoices Ledger
                </h3>
              </div>
              <span className="text-xs font-mono font-bold px-2 py-0.5 rounded-full bg-slate-200 dark:bg-surface-700 text-slate-700 dark:text-surface-300">
                {filteredInvoices.length}
              </span>
            </div>

            {/* Search Input */}
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
              <input
                type="text"
                placeholder="Search invoice#, quote#, client..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-3 py-1.5 bg-white dark:bg-surface-800 border border-slate-200 dark:border-surface-700 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-brand-500/20 text-slate-800 dark:text-slate-200"
              />
            </div>

            {/* Status Pills */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs">
              {[
                { id: 'all', label: 'All' },
                { id: 'unpaid', label: 'Unpaid' },
                { id: 'partially_paid', label: 'Partial' },
                { id: 'paid', label: 'Paid' }
              ].map(tab => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-2.5 py-1 rounded-lg font-bold transition-colors cursor-pointer text-[11px] whitespace-nowrap ${
                    statusFilter === tab.id
                      ? 'bg-brand-600 text-white shadow-2xs'
                      : 'bg-white dark:bg-surface-800 text-slate-600 dark:text-surface-400 hover:text-slate-900 border border-slate-200/60 dark:border-surface-700'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {/* Invoices Scrollable List */}
          <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-surface-800 max-h-[680px]">
            {loading ? (
              <div className="p-8 text-center text-slate-400 text-xs">
                <RefreshCw className="w-5 h-5 mx-auto animate-spin mb-2" />
                Loading invoices...
              </div>
            ) : filteredInvoices.length === 0 ? (
              <div className="p-8 text-center text-slate-400 text-xs space-y-2">
                <Receipt className="w-8 h-8 mx-auto text-slate-300 dark:text-surface-600" />
                <p className="font-semibold text-slate-600 dark:text-surface-300">No invoices found</p>
                <p className="text-[11px]">Convert accepted quotations into invoices to track receivables here.</p>
              </div>
            ) : (
              filteredInvoices.map((inv) => {
                const isSelected = selectedInvoice?.id === inv.id;
                const gTotal = parseFloat(inv.grand_total) || 0;
                const aPaid = parseFloat(inv.amount_paid) || 0;
                const balance = Math.max(0, gTotal - aPaid);
                const pStatus = String(inv.payment_status || (aPaid >= gTotal ? 'paid' : (aPaid > 0 ? 'partially_paid' : 'unpaid'))).toLowerCase();

                return (
                  <div
                    key={inv.id}
                    onClick={() => setSelectedInvoice(inv)}
                    className={`p-4 transition-all cursor-pointer relative ${
                      isSelected
                        ? 'bg-brand-50/70 dark:bg-brand-950/30 border-l-4 border-brand-600'
                        : 'hover:bg-slate-100/70 dark:hover:bg-surface-800/60 border-l-4 border-transparent'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2 mb-1.5">
                      <div>
                        <span className="font-mono font-bold text-xs text-brand-700 dark:text-brand-300">
                          {inv.invoice_number || `INV/26-27/${String(inv.id).padStart(4, '0')}`}
                        </span>
                        {inv.quotation_number && (
                          <span className="text-[10px] text-slate-400 block font-mono">
                            Ref: {inv.quotation_number}
                          </span>
                        )}
                      </div>
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${
                        pStatus === 'paid' ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800' :
                        pStatus === 'partially_paid' ? 'bg-blue-100 dark:bg-blue-950/70 text-blue-800 dark:text-blue-300 border border-blue-200 dark:border-blue-800' :
                        'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800'
                      }`}>
                        {pStatus.replace('_', ' ')}
                      </span>
                    </div>

                    <p className="font-bold text-xs text-slate-900 dark:text-white truncate mb-1">
                      {inv.client_name}
                    </p>

                    <div className="flex items-center justify-between text-xs text-slate-500 dark:text-surface-400 pt-1 border-t border-slate-100 dark:border-surface-800/80">
                      <span>{formatDate(inv.invoiced_at || inv.quote_date || inv.created_at)}</span>
                      <div className="text-right">
                        <span className="font-mono font-bold text-slate-900 dark:text-white block">
                          ₹{gTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                        {balance > 0 && pStatus !== 'paid' && (
                          <span className="text-[10px] font-mono text-brand-700 dark:text-brand-300 font-semibold block">
                            Due: ₹{balance.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* RIGHT PANEL: Live Tax Invoice Document & Payment Actions */}
        <div className="flex-1 flex flex-col bg-slate-50 dark:bg-surface-950 overflow-hidden">
          {selectedInvoice ? (
            <>
              {/* Top Management Header for Selected Invoice */}
              <div className="bg-white dark:bg-surface-850 border-b border-slate-200 dark:border-surface-750 px-6 py-3.5 flex flex-wrap items-center justify-between gap-3 shadow-2xs print:hidden">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-lg font-black font-mono text-slate-900 dark:text-white">
                      {selectedInvoice.invoice_number || 'Tax Invoice'}
                    </h2>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-slate-100 dark:bg-surface-750 text-slate-600 dark:text-surface-300">
                      Branch: {selectedInvoice.branch || 'Head Office'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-surface-400 mt-0.5">
                    Client: <strong className="text-slate-800 dark:text-slate-200">{selectedInvoice.client_name}</strong>
                  </p>
                </div>

                {/* Invoice Action Toolbar */}
                <div className="flex items-center gap-2 flex-wrap text-xs font-bold">
                  {/* Send Invoice Button */}
                  <button
                    type="button"
                    onClick={() => setInvoiceToSend(selectedInvoice)}
                    className="px-3.5 py-2 bg-brand-600 hover:bg-brand-700 text-white rounded-xl flex items-center gap-1.5 transition-colors shadow-sm shadow-brand-600/25 cursor-pointer font-bold"
                    title="Send Invoice to Customer via Email & WhatsApp"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Send Invoice</span>
                  </button>

                  {/* Record Payment Button */}
                  <button
                    type="button"
                    onClick={() => handleOpenRecordPayment(selectedInvoice)}
                    className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl flex items-center gap-1.5 transition-colors shadow-sm shadow-emerald-600/25 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Record Payment</span>
                  </button>

                  {/* PDF / Print */}
                  <button
                    type="button"
                    onClick={handlePrint}
                    className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-surface-800 dark:hover:bg-surface-750 text-slate-700 dark:text-surface-200 rounded-xl flex items-center gap-1.5 transition-colors shadow-2xs cursor-pointer"
                    title="Print or Save PDF"
                  >
                    <Printer className="w-3.5 h-3.5 text-slate-500" />
                    <span>Download PDF</span>
                  </button>

                  <button
                    type="button"
                    onClick={fetchInvoices}
                    className="p-2 text-slate-500 hover:text-slate-800 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-surface-800 rounded-xl transition-colors cursor-pointer"
                    title="Refresh Ledger"
                  >
                    <RefreshCw className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Payment Status Summary Bar */}
              <div className="bg-gradient-to-r from-slate-100 via-white to-slate-100 dark:from-surface-900 dark:via-surface-850 dark:to-surface-900 border-b border-slate-200 dark:border-surface-750 px-6 py-2.5 flex flex-wrap items-center justify-between text-xs gap-3 print:hidden">
                <div className="flex items-center gap-4 flex-wrap">
                  <div className="flex items-center gap-1.5">
                    <span className="text-slate-500 dark:text-surface-400">Total Invoice:</span>
                    <span className="font-mono font-bold text-slate-900 dark:text-white">
                      ₹{parseFloat(selectedInvoice.grand_total || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                  <span className="text-slate-300 dark:text-surface-700">•</span>
                  <div className="flex items-center gap-1.5">
                    <span className="text-slate-500 dark:text-surface-400">Paid Amount:</span>
                    <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                      ₹{parseFloat(selectedInvoice.amount_paid || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                  <span className="text-slate-300 dark:text-surface-700">•</span>
                  <div className="flex items-center gap-1.5">
                    <span className="text-slate-500 dark:text-surface-400">Balance Due:</span>
                    <span className="font-mono font-bold text-brand-700 dark:text-brand-300">
                      ₹{Math.max(0, (parseFloat(selectedInvoice.grand_total || 0) - parseFloat(selectedInvoice.amount_paid || 0))).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-slate-500 dark:text-surface-400">Due Date:</span>
                  <span className="font-mono font-bold text-slate-800 dark:text-slate-200">
                    {selectedInvoice.due_date ? formatDate(selectedInvoice.due_date) : 'Net 15 Days'}
                  </span>
                </div>
              </div>

              {/* Scrollable Letterhead Paper Document */}
              <div className="flex-1 overflow-y-auto p-4 sm:p-8 flex justify-center">
                <div className="max-w-4xl w-full bg-white shadow-xl rounded-sm">
                  <ZohoQuotePaper
                    quote={selectedInvoice}
                    isInvoice={true}
                  />
                </div>
              </div>
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-slate-400 text-xs">
              <Receipt className="w-12 h-12 text-slate-300 dark:text-surface-700 mb-3" />
              <p className="font-bold text-base text-slate-700 dark:text-surface-200">Select an Invoice to View</p>
              <p className="text-slate-500 mt-1">Pick an invoice from the ledger column on the left to inspect details or log payments.</p>
            </div>
          )}
        </div>
      </div>

      {/* ──────────────────────────────────────────────────────────
          RECORD PAYMENT MODAL (Popup)
          ────────────────────────────────────────────────────────── */}
      {showPaymentModal && paymentInvoice && (
        <div className="fixed inset-0 z-60 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in duration-150 font-sans">
          <div className="bg-white dark:bg-surface-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-surface-700 max-w-lg w-full p-6 text-slate-800 dark:text-slate-200 space-y-5 animate-in zoom-in-95 duration-150">
            
            {/* Modal Header */}
            <div className="flex justify-between items-center border-b border-slate-100 dark:border-surface-800 pb-3">
              <div className="flex items-center gap-2.5">
                <span className="p-2 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 rounded-xl border border-emerald-200 dark:border-emerald-800">
                  <CreditCard className="w-5 h-5" />
                </span>
                <div>
                  <h4 className="font-bold text-base text-slate-900 dark:text-white leading-tight">
                    Record Payment Receipt
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-surface-400">
                    Invoice: <strong className="font-mono text-emerald-700 dark:text-emerald-400">{paymentInvoice.invoice_number || 'INV/26-27/0001'}</strong> ({paymentInvoice.client_name})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowPaymentModal(false)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-white p-1 rounded-full transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Form */}
            <form onSubmit={handleSubmitPayment} className="space-y-4 text-xs">
              
              {/* Balance Due Notice */}
              <div className="p-3 bg-slate-50 dark:bg-surface-800 rounded-xl border border-slate-200/80 dark:border-surface-700 flex items-center justify-between">
                <span className="text-slate-600 dark:text-surface-400">Outstanding Balance:</span>
                <span className="font-mono font-black text-brand-700 dark:text-brand-300 text-sm">
                  ₹{Math.max(0, (parseFloat(paymentInvoice.grand_total || 0) - parseFloat(paymentInvoice.amount_paid || 0))).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              </div>

              {/* Amount & Date */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Amount Received ( ₹ ) <span className="text-brand-600 dark:text-brand-400">*</span>
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    placeholder="0.00"
                    value={paymentFormData.amount}
                    onChange={(e) => setPaymentFormData(prev => ({ ...prev, amount: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-surface-700 rounded-lg font-mono font-bold text-sm focus:outline-none focus:ring-2 focus:ring-brand-500/30 bg-white dark:bg-surface-800 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Payment Date <span className="text-brand-600 dark:text-brand-400">*</span>
                  </label>
                  <input
                    type="date"
                    required
                    value={paymentFormData.paymentDate}
                    onChange={(e) => setPaymentFormData(prev => ({ ...prev, paymentDate: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-surface-700 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-500/30 bg-white dark:bg-surface-800 dark:text-white"
                  />
                </div>
              </div>

              {/* Payment Mode */}
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Payment Mode / Method
                </label>
                <select
                  value={paymentFormData.paymentMode}
                  onChange={(e) => setPaymentFormData(prev => ({ ...prev, paymentMode: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-surface-700 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-brand-500/30 bg-white dark:bg-surface-800 dark:text-white"
                >
                  <option value="Bank Transfer (NEFT/RTGS)">Bank Transfer (NEFT / RTGS / IMPS)</option>
                  <option value="UPI (GPay / PhonePe / Paytm)">UPI (Google Pay / PhonePe / BHIM)</option>
                  <option value="Cheque / DD">Cheque / Demand Draft</option>
                  <option value="Credit / Debit Card">Credit / Debit Card</option>
                  <option value="Cash Realization">Cash Realization</option>
                </select>
              </div>

              {/* UTR / Ref Number & Deposit Account */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Transaction Ref / UTR#
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. UTR1289384728"
                    value={paymentFormData.referenceNumber}
                    onChange={(e) => setPaymentFormData(prev => ({ ...prev, referenceNumber: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-surface-700 rounded-lg font-mono text-xs focus:outline-none focus:ring-2 focus:ring-brand-500/30 bg-white dark:bg-surface-800 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Deposited Bank Account
                  </label>
                  <input
                    type="text"
                    value={paymentFormData.bankAccount}
                    onChange={(e) => setPaymentFormData(prev => ({ ...prev, bankAccount: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-surface-700 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-brand-500/30 bg-white dark:bg-surface-800 dark:text-white"
                  />
                </div>
              </div>

              {/* Notes */}
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Notes / Remarks
                </label>
                <textarea
                  rows={2}
                  placeholder="e.g. Advance 50% payment received against milestone 1"
                  value={paymentFormData.notes}
                  onChange={(e) => setPaymentFormData(prev => ({ ...prev, notes: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-surface-700 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-brand-500/30 bg-white dark:bg-surface-800 dark:text-white"
                />
              </div>

              {/* Submit Buttons */}
              <div className="flex justify-end gap-3 pt-3 border-t border-slate-100 dark:border-surface-800">
                <button
                  type="button"
                  onClick={() => setShowPaymentModal(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-slate-700 dark:text-surface-300 font-semibold rounded-xl text-xs cursor-pointer transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingPayment}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs transition-colors shadow-sm shadow-emerald-600/25 flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {submittingPayment ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Recording...</span>
                    </>
                  ) : (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>Confirm & Record Receipt</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Send Invoice Modal */}
      {invoiceToSend && (
        <InvoiceSenderModal
          invoice={invoiceToSend}
          onClose={() => setInvoiceToSend(null)}
          onSuccess={() => {
            fetchInvoices();
            if (onRefreshQuotes) onRefreshQuotes();
          }}
          apiToken={apiToken}
        />
      )}

    </div>
  );
}
