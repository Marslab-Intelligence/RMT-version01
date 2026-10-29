import React, { useState } from 'react';
import {
  Plus, MoreHorizontal, Filter, Search, ChevronDown,
  Mail, CheckSquare, Square, RefreshCw, Download, FileSpreadsheet,
  Edit3, Eye, Printer, FileText, Share2, CheckCircle2, MessageSquare, Copy
} from 'lucide-react';
import toast from 'react-hot-toast';
import { formatDate } from '../../utils/formatters';

export default function ZohoAllQuotesTable({
  quotes = [],
  onSelectQuote,
  onNewQuote,
  onRefreshQuotes,
  onEditQuote,
  onMarkAgreed
}) {
  const [viewFilter, setViewFilter] = useState('all');
  const [showViewDropdown, setShowViewDropdown] = useState(false);
  const [showMoreActions, setShowMoreActions] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showSearchInput, setShowSearchInput] = useState(false);
  const [selectedIds, setSelectedIds] = useState([]);

  // Filtered quotes
  const filtered = quotes.filter(q => {
    const matchesFilter =
      viewFilter === 'all' ||
      String(q.status).toLowerCase() === viewFilter.toLowerCase();

    const matchesSearch =
      !searchQuery ||
      (q.client_name && q.client_name.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (q.quotation_number && q.quotation_number.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (q.reference_number && q.reference_number.toLowerCase().includes(searchQuery.toLowerCase()));

    return matchesFilter && matchesSearch;
  });

  const isAllSelected = filtered.length > 0 && selectedIds.length === filtered.length;

  const handleSelectAll = () => {
    if (isAllSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filtered.map(q => q.id));
    }
  };

  const handleToggleSelect = (id, e) => {
    e.stopPropagation();
    if (selectedIds.includes(id)) {
      setSelectedIds(prev => prev.filter(item => item !== id));
    } else {
      setSelectedIds(prev => [...prev, id]);
    }
  };

  const getStatusColor = (st) => {
    switch (String(st).toLowerCase()) {
      case 'invoiced':
        return 'text-emerald-700 bg-emerald-50 border-emerald-200 dark:text-emerald-300 dark:bg-emerald-500/10 dark:border-emerald-500/30';
      case 'sent':
        return 'text-blue-700 bg-blue-50 border-blue-200 dark:text-blue-300 dark:bg-blue-500/10 dark:border-blue-500/30';
      case 'accepted':
      case 'agreed':
        return 'text-emerald-700 bg-emerald-50 border-emerald-200 dark:text-emerald-300 dark:bg-emerald-500/10 dark:border-emerald-500/30';
      case 'expired':
        return 'text-slate-600 bg-slate-100 border-slate-200 dark:text-slate-300 dark:bg-white/10 dark:border-white/10';
      case 'draft':
        return 'text-amber-700 bg-amber-50 border-amber-200 dark:text-amber-300 dark:bg-amber-500/10 dark:border-amber-500/30';
      case 'declined':
      case 'disagreed':
        return 'text-surface-700 bg-surface-100 border-surface-300 dark:text-surface-300 dark:bg-surface-800';
      default:
        return 'text-slate-600 bg-slate-100 border-slate-200 dark:text-slate-300 dark:bg-white/10 dark:border-white/10';
    }
  };

  // WhatsApp Pitch & Portal Link Copy (Sales Superpower)
  const handleWhatsAppShare = (q) => {
    const portalUrl = `${window.location.origin}/quotation-response?token=${q.response_token || ''}`;
    const company = q.branding?.company_name || 'COMMERCIAL';
    const text = `*${company.toUpperCase()} QUOTATION*\n` +
      `Dear ${q.client_name},\n` +
      `Please review your commercial quotation *#${q.quotation_number}* for ₹${Number(q.grand_total || 0).toLocaleString('en-IN')}.\n` +
      `👉 *Live Approval Portal:* ${portalUrl}\n\n` +
      `Review line items, download PDF, or approve with one click!\n` +
      `Warm regards,\n${company} Sales Team`;

    navigator.clipboard.writeText(text);
    toast.success(`WhatsApp approval link for ${q.client_name} copied! Ready to paste.`, { icon: '💬' });
  };

  const handleCopyLink = (q) => {
    const portalUrl = `${window.location.origin}/quotation-response?token=${q.response_token || ''}`;
    navigator.clipboard.writeText(portalUrl);
    toast.success('Live client approval portal link copied!');
  };

  // Export to CSV
  const handleExportCSV = () => {
    const headers = ['Quote Number', 'Date', 'Branch', 'Reference Number', 'Customer Name', 'Status', 'Amount'];
    const rows = filtered.map(q => [
      q.quotation_number,
      q.quote_date || q.created_at,
      q.branch || 'Head Office',
      q.reference_number || '',
      `"${q.client_name}"`,
      q.status,
      q.grand_total
    ]);
    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `commercial_quotes_${viewFilter}_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="bg-white rounded-md border border-slate-200 shadow-xs overflow-hidden font-sans dark:bg-surface-900 dark:border-white/10">
      
      {/* ──────────────────────────────────────────────────────────
          Top Header Bar (All Quotes ▾, + New Button, More actions)
          ────────────────────────────────────────────────────────── */}
      <div className="px-6 py-4 flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 bg-white dark:border-white/10 dark:bg-surface-900">
        <div className="relative">
          <button
            onClick={() => setShowViewDropdown(!showViewDropdown)}
            className="flex items-center gap-2 text-xl font-bold text-slate-900 hover:text-slate-700 transition-colors dark:text-white dark:hover:text-slate-200"
          >
            <span>{viewFilter === 'all' ? 'All Quotes' : `${viewFilter.charAt(0).toUpperCase() + viewFilter.slice(1)} Quotes`}</span>
            <ChevronDown className="w-4 h-4 text-blue-600 dark:text-blue-400" />
          </button>

          {showViewDropdown && (
            <div className="absolute left-0 top-full mt-2 w-48 bg-white border border-slate-200 rounded shadow-xl py-1.5 z-30 text-xs dark:bg-surface-900 dark:border-white/10">
              {[
                { id: 'all', label: 'All Quotes' },
                { id: 'draft', label: 'Draft' },
                { id: 'sent', label: 'Sent' },
                { id: 'expired', label: 'Expired' },
                { id: 'invoiced', label: 'Invoiced' },
                { id: 'accepted', label: 'Accepted' },
                { id: 'declined', label: 'Declined' },
              ].map(opt => (
                <button
                  key={opt.id}
                  onClick={() => { setViewFilter(opt.id); setShowViewDropdown(false); }}
                  className={`w-full text-left px-4 py-2 hover:bg-slate-50 font-medium ${
                    viewFilter === opt.id ? 'text-brand-700 font-bold bg-brand-50/50 dark:text-brand-300 dark:bg-brand-500/15' : 'text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          {/* Prominent "+ New" Button in Application Brand Colors */}
          <button
            onClick={onNewQuote}
            className="px-4 py-2 bg-brand-600 hover:bg-brand-700 text-white font-bold rounded-xl shadow-sm text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" /> New
          </button>

          {/* More Actions Dropdown */}
          <div className="relative">
            <button
              onClick={() => setShowMoreActions(!showMoreActions)}
              className="p-2 border border-slate-300 rounded hover:bg-slate-50 text-slate-600 transition-colors dark:border-white/15 dark:hover:bg-white/5 dark:text-slate-300"
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>
            {showMoreActions && (
              <div className="absolute right-0 top-full mt-2 w-44 bg-white border border-slate-200 rounded shadow-xl py-1.5 z-30 text-xs dark:bg-surface-900 dark:border-white/10">
                <button
                  onClick={() => { onRefreshQuotes(); setShowMoreActions(false); }}
                  className="w-full text-left px-3 py-2 hover:bg-slate-50 flex items-center gap-2 text-slate-700 font-medium dark:hover:bg-white/5 dark:text-slate-200"
                >
                  <RefreshCw className="w-3.5 h-3.5 text-slate-400" /> Refresh Quotes
                </button>
                <button
                  onClick={() => { handleExportCSV(); setShowMoreActions(false); }}
                  className="w-full text-left px-3 py-2 hover:bg-slate-50 flex items-center gap-2 text-slate-700 font-medium dark:hover:bg-white/5 dark:text-slate-200"
                >
                  <Download className="w-3.5 h-3.5 text-slate-400" /> Export as CSV
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ──────────────────────────────────────────────────────────
          Table Toolbar (Search toggle, column controls)
          ────────────────────────────────────────────────────────── */}
      {showSearchInput && (
        <div className="px-6 py-2 bg-slate-50 border-b border-slate-200 flex items-center gap-3 dark:bg-white/[0.03] dark:border-white/10">
          <Search className="w-4 h-4 text-slate-400" />
          <input
            type="text"
            placeholder="Type quote#, client name, or reference..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="flex-1 px-3 py-1 bg-white border border-slate-300 rounded text-xs focus:outline-none focus:ring-1 focus:ring-blue-500 dark:bg-surface-900 dark:border-white/15"
            autoFocus
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="text-xs text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white"
            >
              Clear
            </button>
          )}
        </div>
      )}

      {/* ──────────────────────────────────────────────────────────
          Quotes Data Table (Matching Screenshot 3)
          ────────────────────────────────────────────────────────── */}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-slate-50 text-slate-500 font-bold uppercase tracking-wider border-b border-slate-200 dark:bg-white/[0.03] dark:text-slate-400 dark:border-white/10">
              <th className="py-3 px-4 w-10">
                <div className="flex items-center gap-3">
                  <Filter className="w-3.5 h-3.5 text-slate-400" />
                  <input
                    type="checkbox"
                    checked={isAllSelected}
                    onChange={handleSelectAll}
                    className="rounded text-blue-600 focus:ring-0 dark:text-blue-400"
                  />
                </div>
              </th>
              <th className="py-3 px-4 w-28">DATE</th>
              <th className="py-3 px-4 w-32">BRANCH</th>
              <th className="py-3 px-4 w-40">QUOTE NUMBER</th>
              <th className="py-3 px-4 w-40">REFERENCE NUMBER</th>
              <th className="py-3 px-4">CUSTOMER NAME</th>
              <th className="py-3 px-4 w-48">LIVE APPROVAL & DECISION</th>
              <th className="py-3 px-4 w-32 text-right">AMOUNT</th>
              <th className="py-3 px-4 w-36 text-right">ACTIONS</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-slate-800 dark:divide-white/5 dark:text-slate-100">
            {filtered.map(q => {
              const isSelected = selectedIds.includes(q.id);
              const isSent = String(q.status).toLowerCase() === 'sent';
              const isExpired = String(q.status).toLowerCase() === 'expired';

              return (
                <tr
                  key={q.id}
                  onClick={() => onSelectQuote(q)}
                  className="hover:bg-brand-50/40 dark:hover:bg-brand-950/20 cursor-pointer transition-colors group"
                >
                  {/* Checkbox */}
                  <td className="py-3 px-4" onClick={(e) => e.stopPropagation()}>
                    <div className="flex items-center gap-3">
                      <div className="w-3.5"></div>
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={(e) => handleToggleSelect(q.id, e)}
                        className="rounded text-brand-600 focus:ring-brand-500 dark:text-brand-300"
                      />
                    </div>
                  </td>

                  {/* Date */}
                  <td className="py-3 px-4 text-slate-600 font-mono dark:text-slate-300">
                    {formatDate(q.quote_date || q.created_at)}
                  </td>

                  {/* Branch */}
                  <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                    {q.branch || 'Head Office'}
                  </td>

                  {/* Quote Number (with mail indicator if sent) */}
                  <td className="py-3 px-4 font-mono font-semibold text-brand-700 dark:text-brand-300 group-hover:underline">
                    <div className="flex items-center gap-1.5">
                      <span>{q.quotation_number}</span>
                      {isSent && (
                        <Mail className="w-3 h-3 text-slate-400" title="Sent to customer" />
                      )}
                    </div>
                  </td>

                  {/* Reference Number */}
                  <td className="py-3 px-4 text-slate-500 font-mono dark:text-slate-400">
                    {q.reference_number || '-'}
                  </td>

                  {/* Customer Name */}
                  <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white">
                    {q.client_name}
                  </td>

                  {/* Live Approval Status & Decision */}
                  <td className="py-3 px-4">
                    {q.status === 'agreed' ? (
                      <div>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-300 inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3 text-emerald-600 dark:text-emerald-400" /> Approved &amp; Won
                        </span>
                        {q.responded_at ? (
                          <span className="text-[10px] text-emerald-700 dark:text-emerald-400 block font-medium mt-0.5">
                            Accepted {formatDate(q.responded_at)}
                          </span>
                        ) : (
                          <span className="text-[10px] text-emerald-700 block font-medium mt-0.5 dark:text-emerald-300">Renewals Active</span>
                        )}
                      </div>
                    ) : q.status === 'disagreed' ? (
                      <div>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-300 inline-flex items-center gap-1">
                          <MessageSquare className="w-3 h-3 text-amber-600 dark:text-amber-400" /> Revision Req.
                        </span>
                        {q.client_feedback && (
                          <span className="text-[10px] text-slate-500 italic block truncate max-w-[150px] mt-0.5 dark:text-slate-400" title={q.client_feedback}>
                            "{q.client_feedback}"
                          </span>
                        )}
                      </div>
                    ) : q.status === 'invoiced' || q.invoice_number ? (
                      <div>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-brand-100 text-brand-800 dark:bg-brand-950/60 dark:text-brand-300 border border-brand-300 inline-flex items-center gap-1">
                          <FileText className="w-3 h-3 text-brand-600 dark:text-brand-300" /> Invoiced
                        </span>
                        <span className="text-[10px] font-mono font-semibold text-slate-500 block mt-0.5 dark:text-slate-400">
                          {q.invoice_number || 'INV'} • {q.payment_status === 'paid' ? 'Paid' : 'Due'}
                        </span>
                      </div>
                    ) : q.status === 'sent' ? (
                      <div>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300 border border-blue-300 inline-flex items-center gap-1">
                          <Mail className="w-3 h-3 text-blue-600 dark:text-blue-400" /> Awaiting Client
                        </span>
                        <span className="text-[10px] text-slate-400 block mt-0.5">Portal Active</span>
                      </div>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200 dark:bg-white/10 dark:text-slate-200 dark:border-white/10">
                        Draft
                      </span>
                    )}
                  </td>

                  {/* Amount */}
                  <td className="py-3 px-4 text-right font-mono font-bold text-slate-900 dark:text-white">
                    ₹{Number(q.grand_total || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </td>

                  {/* Actions Column */}
                  <td className="py-3 px-4 text-right" onClick={(e) => e.stopPropagation()}>
                    <div className="flex items-center justify-end gap-1.5">
                      {/* WhatsApp / Portal Link Copy */}
                      <button
                        type="button"
                        onClick={() => handleWhatsAppShare(q)}
                        className="p-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 rounded-lg text-xs font-semibold flex items-center transition-colors cursor-pointer"
                        title="Copy WhatsApp Pitch & Client Approval Link"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                      </button>

                      {/* Verbal Won Quick Trigger (for sales rep who got client verbal yes on phone) */}
                      {q.status === 'sent' && onMarkAgreed && (
                        <button
                          type="button"
                          onClick={() => onMarkAgreed(q)}
                          className="px-2 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg text-[11px] flex items-center gap-1 transition-all cursor-pointer shadow-2xs"
                          title="Client verbally agreed? Click to mark Won and onboard renewals!"
                        >
                          <CheckCircle2 className="w-3 h-3" />
                          <span>Won</span>
                        </button>
                      )}

                      {onEditQuote && (
                        <button
                          type="button"
                          onClick={() => onEditQuote(q)}
                          className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-lg text-[11px] flex items-center gap-1 transition-colors cursor-pointer dark:bg-white/10 dark:hover:bg-white/15 dark:text-slate-200"
                          title="Edit Quotation"
                        >
                          <Edit3 className="w-3 h-3 text-slate-500 dark:text-slate-400" /> Edit
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => onSelectQuote(q)}
                        className="px-2 py-1 bg-brand-50 hover:bg-brand-100 text-brand-700 dark:bg-brand-950/40 dark:text-brand-300 font-semibold rounded-lg text-[11px] flex items-center gap-1 transition-colors cursor-pointer"
                        title="View Letterhead"
                      >
                        <Eye className="w-3 h-3" /> View
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}

            {filtered.length === 0 && (
              <tr>
                <td colSpan={9} className="py-12 text-center text-slate-400">
                  <div className="max-w-sm mx-auto space-y-3">
                    <FileSpreadsheet className="w-10 h-10 mx-auto text-slate-300 dark:text-slate-600" />
                    <p className="font-semibold text-slate-600 dark:text-slate-300">No quotes found</p>
                    <p className="text-xs text-slate-400">
                      Create your first quotation by clicking the "+ New" button above.
                    </p>
                    <button
                      onClick={onNewQuote}
                      className="px-4 py-2 bg-brand-600 hover:bg-brand-700 text-white rounded-xl font-bold text-xs shadow-sm transition-colors cursor-pointer"
                    >
                      + New Quote
                    </button>
                  </div>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

    </div>
  );
}
