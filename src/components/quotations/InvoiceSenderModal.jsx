import React, { useState } from 'react';
import { Send, X, Mail, CheckCircle2, Copy, FileText, Building, Sparkles, RefreshCw } from 'lucide-react';
import toast from 'react-hot-toast';

export default function InvoiceSenderModal({ invoice, onClose, onSuccess, apiToken }) {
  if (!invoice) return null;

  const invoiceNumber = invoice.invoice_number || `INV/${(invoice.quotation_number || '').replace('QT/', '')}`;
  const grandTotal = parseFloat(invoice.grand_total || 0);
  const amountPaid = parseFloat(invoice.amount_paid || 0);
  const balanceDue = Math.max(0, grandTotal - amountPaid);

  const brandName = invoice.branding?.company_name || 'Commercial Operations';
  const brandBank = invoice.branding?.bank_name || 'Authorized Bank';
  const brandAcc = invoice.branding?.account_number || '50200000000000';
  const brandIfsc = invoice.branding?.ifsc || 'HDFC0000001';
  const brandUpi = invoice.branding?.upi_id || 'billing@hdfcbank';

  const [toEmail, setToEmail] = useState(invoice.client_email || '');
  const [ccEmail, setCcEmail] = useState(invoice.sales_email || '');
  const [subject, setSubject] = useState(`Tax Invoice #${invoiceNumber} – ${invoice.client_name} [${brandName}]`);
  const [message, setMessage] = useState(
    `Dear ${invoice.client_name},\n\nThank you for choosing ${brandName}. Please find your official commercial Tax Invoice #${invoiceNumber} attached.\n\nKindly arrange payment of ₹${balanceDue.toLocaleString('en-IN', { minimumFractionDigits: 2 })} on or before ${invoice.due_date ? new Date(invoice.due_date).toLocaleDateString('en-IN') : 'due date'}.\n\nWarm regards,\n${brandName} Team`
  );
  const [isSending, setIsSending] = useState(false);

  // Quick message presets
  const applyPreset = (type) => {
    if (type === 'standard') {
      setMessage(`Dear ${invoice.client_name},\n\nThank you for partnering with ${brandName}. Please find your official Tax Invoice #${invoiceNumber} for ₹${grandTotal.toLocaleString('en-IN')}.\n\nPayment can be remitted via NEFT/RTGS or UPI as detailed below.\n\nBest regards,\n${brandName}`);
    } else if (type === 'reminder') {
      setMessage(`Dear ${invoice.client_name},\n\nThis is a gentle reminder regarding Tax Invoice #${invoiceNumber} with an outstanding balance of ₹${balanceDue.toLocaleString('en-IN')}.\n\nKindly process the remittance at your earliest convenience.\n\nThank you,\nFinance & Accounts, ${brandName}`);
    } else if (type === 'advance') {
      setMessage(`Dear ${invoice.client_name},\n\nPlease find your Proforma/Tax Invoice #${invoiceNumber} for upcoming services. A 50% advance remittance of ₹${(balanceDue / 2).toLocaleString('en-IN')} is requested to initialize implementation.\n\nThank you,\n${brandName} Operations`);
    }
  };

  // WhatsApp Pitch Copy (Salesperson Superpower)
  const handleCopyWhatsApp = () => {
    const text = `*COMMERCIAL TAX INVOICE*\n` +
      `Dear ${invoice.client_name},\n` +
      `Here are your invoice details:\n` +
      `📄 *Invoice No:* ${invoiceNumber}\n` +
      `🏷️ *Quote Ref:* ${invoice.quotation_number}\n` +
      `💰 *Total Amount:* ₹${grandTotal.toLocaleString('en-IN')}\n` +
      `⚠️ *Balance Due:* ₹${balanceDue.toLocaleString('en-IN')}\n` +
      `📅 *Due Date:* ${invoice.due_date ? new Date(invoice.due_date).toLocaleDateString('en-IN') : 'Net 15 Days'}\n\n` +
      `*Bank Remittance Details:*\n` +
      `• Bank: ${brandBank}\n` +
      `• A/C No: ${brandAcc}\n` +
      `• IFSC: ${brandIfsc}\n` +
      (brandUpi ? `• UPI ID: ${brandUpi}\n\n` : '\n') +
      `Please let us know once the remittance is initiated!`;

    navigator.clipboard.writeText(text);
    toast.success('WhatsApp invoice pitch copied to clipboard! Ready to paste.', { icon: '💬' });
  };

  const handleSend = async (e) => {
    e.preventDefault();
    if (!toEmail) return toast.error('Recipient email is required');

    setIsSending(true);
    try {
      const res = await fetch(`/api/quotations/${invoice.id}/send-invoice`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(apiToken ? { Authorization: `Bearer ${apiToken}` } : {})
        },
        body: JSON.stringify({
          recipientEmail: toEmail,
          ccEmail,
          customSubject: subject,
          customMessage: message
        })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to dispatch invoice');

      toast.success(data.message || 'Tax Invoice dispatched successfully!');
      if (onSuccess) onSuccess(data);
      onClose();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs font-sans animate-fade-in">
      <div className="bg-white dark:bg-surface-850 rounded-2xl shadow-2xl border border-slate-200 dark:border-surface-700 w-full max-w-2xl overflow-hidden flex flex-col max-h-[90vh]">
        
        {/* Header */}
        <div className="p-4 px-6 bg-gradient-to-r from-brand-700 to-purple-800 text-white flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-white/10 rounded-xl">
              <Mail className="w-5 h-5 text-white" />
            </div>
            <div>
              <h2 className="text-base font-bold flex items-center gap-2">
                <span>Dispatch Tax Invoice</span>
                <span className="font-mono text-xs px-2 py-0.5 rounded-full bg-white/20 border border-white/30">
                  {invoiceNumber}
                </span>
              </h2>
              <p className="text-xs text-white/80">
                Official commercial billing dispatch for {invoice.client_name}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-white/80 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleSend} className="p-6 overflow-y-auto space-y-4 flex-1">
          
          {/* Quick Invoice Financial Summary Banner */}
          <div className="p-3.5 bg-brand-50 dark:bg-brand-950/30 rounded-xl border border-brand-200/80 dark:border-brand-800/60 flex items-center justify-between text-xs">
            <div>
              <span className="text-surface-500 dark:text-surface-400 block">Total Invoiced</span>
              <span className="font-mono font-bold text-sm text-surface-900 dark:text-white">
                ₹{grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
              </span>
            </div>
            {amountPaid > 0 && (
              <div>
                <span className="text-emerald-600 block">Paid</span>
                <span className="font-mono font-bold text-sm text-emerald-700">
                  ₹{amountPaid.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                </span>
              </div>
            )}
            <div className="text-right">
              <span className="text-brand-700 dark:text-brand-300 font-semibold block">Balance Due</span>
              <span className="font-mono font-black text-base text-brand-700 dark:text-brand-300">
                ₹{balanceDue.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
              </span>
            </div>
          </div>

          {/* Email Recipients */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Recipient Email <span className="text-brand-600">*</span>
              </label>
              <input
                type="email"
                required
                value={toEmail}
                onChange={(e) => setToEmail(e.target.value)}
                placeholder="client@company.com"
                className="w-full px-3 py-2 border border-slate-300 dark:border-surface-700 rounded-lg text-xs font-medium focus:outline-none focus:ring-2 focus:ring-brand-500/30 bg-white dark:bg-surface-800 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                CC (Internal Sales / Ops)
              </label>
              <input
                type="email"
                value={ccEmail}
                onChange={(e) => setCcEmail(e.target.value)}
                placeholder="sales@enterprisesolutions.io"
                className="w-full px-3 py-2 border border-slate-300 dark:border-surface-700 rounded-lg text-xs font-medium focus:outline-none focus:ring-2 focus:ring-brand-500/30 bg-white dark:bg-surface-800 dark:text-white"
              />
            </div>
          </div>

          {/* Subject Line */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Subject Line <span className="text-brand-600">*</span>
            </label>
            <input
              type="text"
              required
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 dark:border-surface-700 rounded-lg text-xs font-medium focus:outline-none focus:ring-2 focus:ring-brand-500/30 bg-white dark:bg-surface-800 dark:text-white"
            />
          </div>

          {/* Message Presets */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Message Body
              </label>
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] text-slate-400">Presets:</span>
                <button
                  type="button"
                  onClick={() => applyPreset('standard')}
                  className="px-2 py-0.5 text-[10px] font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-surface-750 dark:hover:bg-surface-700 rounded text-slate-700 dark:text-slate-300 cursor-pointer"
                >
                  Standard
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset('reminder')}
                  className="px-2 py-0.5 text-[10px] font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-surface-750 dark:hover:bg-surface-700 rounded text-slate-700 dark:text-slate-300 cursor-pointer"
                >
                  Reminder
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset('advance')}
                  className="px-2 py-0.5 text-[10px] font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-surface-750 dark:hover:bg-surface-700 rounded text-slate-700 dark:text-slate-300 cursor-pointer"
                >
                  Advance
                </button>
              </div>
            </div>
            <textarea
              rows={5}
              required
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="w-full p-3 border border-slate-300 dark:border-surface-700 rounded-lg text-xs font-sans focus:outline-none focus:ring-2 focus:ring-brand-500/30 bg-white dark:bg-surface-800 dark:text-white leading-relaxed resize-none"
            />
          </div>

          {/* Bank Transfer Remittance Box */}
          <div className="p-3 bg-slate-50 dark:bg-surface-800 rounded-xl border border-slate-200 dark:border-surface-700 text-xs space-y-1">
            <div className="font-bold text-slate-700 dark:text-slate-200 flex items-center justify-between">
              <span>Included Bank Remittance Details:</span>
              {brandUpi && <span className="font-mono text-brand-600 font-bold">UPI: {brandUpi}</span>}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-surface-400">
              {brandBank} • Current A/C: {brandAcc} • IFSC: {brandIfsc}
            </p>
          </div>

          {/* Footer Actions */}
          <div className="pt-2 flex items-center justify-between gap-3 border-t border-slate-200 dark:border-surface-700">
            <button
              type="button"
              onClick={handleCopyWhatsApp}
              className="px-3 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 font-bold rounded-xl text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
              title="Copy formatted invoice pitch for WhatsApp"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Copy WhatsApp Pitch</span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-surface-800 rounded-xl text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSending}
                className="px-5 py-2 bg-brand-600 hover:bg-brand-700 text-white font-bold rounded-xl text-xs shadow-md shadow-brand-600/25 flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-50"
              >
                {isSending ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Sending Invoice...</span>
                  </>
                ) : (
                  <>
                    <Send className="w-3.5 h-3.5" />
                    <span>Send Invoice to Customer</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </form>

      </div>
    </div>
  );
}
