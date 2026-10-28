import React, { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { formatDate } from '../utils/formatters';
import {
  Plus, Search, Filter, Download,
  Edit, Edit3, MailCheck, MailX, Trash2, X, Upload, Calendar,
  Columns, SlidersHorizontal, ArrowUp, ArrowDown, Send, FileSpreadsheet, Check, Tag,
  Eye, EyeOff, RotateCcw
} from 'lucide-react';
import toast from 'react-hot-toast';
import RenewalForm from '../components/RenewalForm';
import RenewActionModal from '../components/RenewActionModal';
import ClientDetailsModal from '../components/ClientDetailsModal';
import InvoiceDetailsModal from '../components/InvoiceDetailsModal';
import IndianDateInput from '../components/IndianDateInput';
import GlassSelect from '../components/GlassSelect';
import RenewalTableRow from '../components/RenewalTableRow';
import GlassDatePicker from '../components/GlassDatePicker';
import QuotationSenderModal from '../components/QuotationSenderModal';
import ViewState from '../components/common/ViewState';
import PageHeader from '../components/common/PageHeader';
import SmartImportWizard from '../components/import/SmartImportWizard';
import { useDomain } from '../context/DomainContext';
import useTableMotion from '../lib/useTableMotion';
import { runTask } from '../lib/backgroundTasks';

// Single-page fetch size. There is no Prev/Next pagination UI yet, so we pull
// a large batch in one request; if filtered results exceed this, a warning is
// surfaced (console + on-screen) so silent data loss is at least visible.
const RENEWALS_FETCH_LIMIT = 10000;

// Prevents CSV/Excel formula injection: if a field value begins with a
// character Excel/Sheets treats as a formula trigger, prefix it with a
// single quote so it is imported as literal text.
const sanitizeCsvField = (value) => {
  const str = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@]/.test(str)) {
    return `'${str}`;
  }
  return str;
};

const normalizeHeader = (h) => {
  const clean = h.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  if (clean === 'clientname') return 'client_name';
  if (clean === 'service' || clean === 'servicename' || clean === 'serviceplan') return 'service';
  if (clean === 'renewaldate') return 'renewal_date';
  if (clean === 'value' || clean === 'contractvalue' || clean.includes('contractvalue')) return 'value';
  if (clean === 'clientemail') return 'client_email';
  if (clean === 'salesemail' || clean === 'clientsecondarymail' || clean === 'secondaryemail' || clean.includes('secondarymail')) return 'sales_email';
  if (clean === 'owner' || clean === 'contactperson' || clean === 'accountmanager' || clean.includes('contactperson')) return 'owner';
  if (clean === 'contactnumber' || clean === 'phone' || clean.includes('contactnumber') || clean.includes('phone')) return 'contact_number';
  if (clean === 'referenceid' || clean === 'referenceidinvoiceno' || clean.includes('referenceid')) return 'reference_id';
  if (clean === 'invoicenumber') return 'invoice_number';
  if (clean === 'quotationnumber' || clean === 'quotationno' || clean === 'quotation') return 'quotation_number';
  if (clean === 'planperiod') return 'plan_period';
  if (clean === 'plandurationyears' || clean === 'planduration') return 'plan_duration';
  if (clean === 'product') return 'product';
  if (clean === 'vendor') return 'vendor';
  if (clean === 'description') return 'description';
  if (clean === 'entity') return 'entity';
  if (clean === 'quantity') return 'quantity';
  if (clean.includes('purchasecost')) return 'purchase_cost';
  if (clean.includes('salescost')) return 'sales_cost';
  if (clean === 'renewed') return 'renewed';
  return clean;
};

const parseCSVDate = (dateStr) => {
  if (!dateStr) return null;
  const trimmed = dateStr.trim();
  
  // Format: DD/MM/YYYY
  if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(trimmed)) {
    const [d, m, y] = trimmed.split('/');
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }
  
  // Format: YYYY-MM-DD
  if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(trimmed)) {
    return trimmed;
  }
  
  // Try standard JS Date parsing
  const d = new Date(trimmed);
  if (!isNaN(d.getTime())) {
    return d.toISOString().split('T')[0];
  }
  return null;
};

const SERVICE_OPTIONS = [
  { value: 'all', label: 'All Services' },
  ...['AWS', 'AMC', 'BDR Suite', 'Domain', 'Firewall', 'GWS', 'LSH', 'M365', 'Plesk', 'Seqrite', 'Storage', 'SSL', 'Tally', 'Untangle', 'Zoho'].map(s => ({ value: s, label: s }))
];

const DATE_OPTIONS = [
  { value: 'all', label: 'All Dates' },
  { value: 'expired', label: 'Expired' },
  { value: 'today', label: 'Due Today' },
  { value: 'next7', label: 'Next 7 Days' },
  { value: 'next30', label: 'Next 30 Days' },
  { value: 'next60', label: 'Next 60 Days' },
  { value: 'next90', label: 'Next 90 Days' },
  { isHeader: true, label: 'Monthwise' },
  { value: 'this_month', label: 'This Month' },
  { value: 'next_month', label: 'Next Month' },
  { value: 'prev_month', label: 'Previous Month' },
  { isHeader: true, label: 'By Calendar Month' },
  { value: 'm_1', label: 'January' },
  { value: 'm_2', label: 'February' },
  { value: 'm_3', label: 'March' },
  { value: 'm_4', label: 'April' },
  { value: 'm_5', label: 'May' },
  { value: 'm_6', label: 'June' },
  { value: 'm_7', label: 'July' },
  { value: 'm_8', label: 'August' },
  { value: 'm_9', label: 'September' },
  { value: 'm_10', label: 'October' },
  { value: 'm_11', label: 'November' },
  { value: 'm_12', label: 'December' },
];

const VALUE_OPTIONS = [
  { value: 'all', label: 'All Values' },
  { value: 'under50k', label: 'Under ₹50K' },
  { value: '50k-1l', label: '₹50K – ₹1L' },
  { value: '1l-5l', label: '₹1L – ₹5L' },
  { value: 'above5l', label: 'Above ₹5L' },
];

const STATUS_COL_OPTIONS = [
  { value: 'all', label: 'All Statuses' },
  { value: 'Active', label: 'Active' },
  { value: 'Pending Renewal', label: 'Pending Renewal' },
  { value: 'Expired', label: 'Expired' },
  { value: '-', label: 'Discontinued' },
];

const RENEWED_OPTIONS = [
  { value: 'all', label: 'All Options' },
  { value: 'pending', label: 'Pending' },
  { value: 'reminder_sent', label: 'Reminder Sent' },
  { value: 'quote_sent', label: 'Quote Sent' },
  { value: 'awaiting_client_approval', label: 'Awaiting Client Approval' },
  { value: 'renewed', label: 'Renewed' },
  { value: 'lost', label: 'Lost' },
  { value: 'cancelled', label: 'Cancelled' },
];

const INVOICE_OPTIONS = [
  { value: 'all', label: 'All Invoices' },
  { value: 'Sent', label: 'Sent' },
  { value: 'Not', label: 'Not Sent' },
];

const PAYMENT_OPTIONS = [
  { value: 'all', label: 'All Payments' },
  { value: 'Yes', label: 'Received' },
  { value: 'No', label: 'Pending' },
];

const DEFAULT_VISIBLE_COLS = {
  id: true,
  client: true,
  service: true,
  quotation: true,
  date: true,
  value: true,
  status: true,
  product: true,
  quantity: true,
  vendor: true,
  description: false,
  entity: false,
  plan_period: false,
  purchase_cost: false,
  total_purchase_cost: false,
  sales_cost: false,
  total_sales_cost: false,
  profit: true,
  owner: false,
  contact_number: false,
  client_email: false,
  sales_email: false,
  reference_id: false,
  invoice_number: false,
  timeline: true,
  renewed: true,
  invoice: true,
  payment: true,
  actions: true,
  approvals: true,
  bal: true
};

const DEFAULT_COL_WIDTHS = {
  id: 95,
  client: 240,
  service: 110,
  quotation: 120,
  date: 125,
  value: 95,
  status: 95,
  product: 170,
  quantity: 75,
  vendor: 140,
  description: 150,
  entity: 90,
  plan_period: 115,
  purchase_cost: 110,
  total_purchase_cost: 130,
  sales_cost: 110,
  total_sales_cost: 130,
  profit: 120,
  owner: 120,
  contact_number: 115,
  client_email: 150,
  sales_email: 150,
  reference_id: 115,
  invoice_number: 115,
  timeline: 95,
  renewed: 145,
  invoice: 80,
  payment: 80,
  actions: 80,
  approvals: 90,
  bal: 110
};

const ClientFilterDropdown = ({ value = [], onChange, clientList = [], isOpen, onToggle, filterPos, filterRef, onClose, setPage }) => {
  const [searchTerm, setSearchTerm] = useState('');
  const valueArray = useMemo(() => Array.isArray(value) ? value : (value ? [value] : []), [value]);
  const isActive = valueArray.length > 0;

  const filteredClients = useMemo(() => {
    if (!clientList || clientList.length === 0) return [];
    if (!searchTerm.trim()) return clientList;
    const tokens = searchTerm.toLowerCase().trim().split(/\s+/).filter(Boolean);
    return clientList.filter(c => {
      if (!c) return false;
      const lower = c.toLowerCase();
      return tokens.every(token => lower.includes(token));
    });
  }, [clientList, searchTerm]);

  const selectedSet = useMemo(() => new Set(valueArray), [valueArray]);

  return (
    <div className="inline-block">
      <button
        type="button"
        onMouseDown={(e) => e.stopPropagation()}
        onClick={onToggle}
        className={`ml-1.5 p-1 rounded-lg transition-all duration-200 cursor-pointer border ${
          isActive
            ? 'text-brand-600 dark:text-brand-300 font-bold bg-brand-500/15 border-brand-500/40 shadow-sm'
            : 'text-surface-400 dark:text-surface-500 hover:text-surface-900 dark:hover:text-white bg-white/40 dark:bg-white/5 border-white/40 dark:border-white/10 hover:bg-white/70 dark:hover:bg-white/10 shadow-sm'
        }`}
        title={isActive ? `Filtered by ${valueArray.length} client(s)` : 'Filter Client Info'}
      >
        <svg xmlns="http://www.w3.org/2000/svg" className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/>
        </svg>
      </button>

      {isOpen && filterPos && createPortal(
        <div 
          ref={filterRef}
          style={{ position: 'fixed', top: `${filterPos.top}px`, left: `${filterPos.left}px`, zIndex: 99999 }}
          className="dropdown-menu-glass min-w-[260px] max-w-[320px] max-h-96 overflow-hidden flex flex-col p-3 animate-in fade-in slide-in-from-top-1 duration-150"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          {/* Top Header */}
          <div className="flex items-center justify-between mb-2 pb-1 border-b border-surface-100 dark:border-surface-700">
            <span className="text-xs font-semibold text-surface-800 dark:text-surface-200">
              Filter Client Info
            </span>
            {valueArray.length > 0 && (
              <button
                type="button"
                onClick={() => { onChange([]); if (setPage) setPage(1); }}
                className="text-[11px] text-rose-500 hover:underline font-semibold cursor-pointer"
              >
                Clear All ({valueArray.length})
              </button>
            )}
          </div>

          {/* Search Box */}
          <div className="relative mb-2">
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search client name..."
              autoFocus
              className="w-full pl-8 pr-7 py-1.5 text-xs rounded-lg border border-surface-200 dark:border-surface-700 bg-surface-50 dark:bg-surface-900 text-surface-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500"
            />
            <Search className="w-3.5 h-3.5 text-surface-400 absolute left-2.5 top-2.5" />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="absolute right-2 top-2 p-0.5 text-surface-400 hover:text-surface-600 dark:hover:text-surface-200 rounded-full"
                title="Clear search"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          {/* Main List Container */}
          <div className="overflow-y-auto custom-scrollbar flex-1 max-h-60 space-y-2 pr-0.5">
            
            {/* Pinned Selected Items Section */}
            {valueArray.length > 0 && (
              <div className="bg-brand-50/80 dark:bg-brand-950/40 p-2 rounded-lg border border-brand-200/60 dark:border-brand-800/40">
                <div className="text-[10px] font-bold text-brand-700 dark:text-brand-300 uppercase tracking-wider mb-1 flex items-center justify-between">
                  <span>Selected ({valueArray.length})</span>
                  <button
                    type="button"
                    onClick={() => { onChange([]); if (setPage) setPage(1); }}
                    className="text-[10px] text-rose-600 dark:text-rose-400 hover:underline capitalize font-normal cursor-pointer"
                  >
                    Deselect All
                  </button>
                </div>
                <div className="space-y-0.5 max-h-24 overflow-y-auto custom-scrollbar">
                  {valueArray.map((clientName) => (
                    <label
                      key={`selected-${clientName}`}
                      onClick={() => {
                        const nextArr = valueArray.filter(c => c !== clientName);
                        onChange(nextArr);
                        if (setPage) setPage(1);
                      }}
                      className="w-full flex items-center gap-2 px-2 py-1 text-xs rounded bg-white dark:bg-surface-800 text-brand-700 dark:text-brand-300 font-semibold cursor-pointer shadow-sm hover:bg-brand-100/50 transition-colors"
                    >
                      <input
                        type="checkbox"
                        checked={true}
                        readOnly
                        className="rounded border-brand-400 text-brand-600 focus:ring-brand-500 h-3.5 w-3.5 cursor-pointer accent-brand-600"
                      />
                      <span className="truncate">{clientName}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            {/* Results / All Clients */}
            <div>
              <div className="flex items-center justify-between px-1 mb-1">
                <span className="text-[10px] font-bold text-surface-400 dark:text-surface-500 uppercase tracking-wider">
                  {searchTerm ? `Search Results (${filteredClients.length})` : 'All Clients'}
                </span>
                {valueArray.length === 0 && (
                  <span className="text-[10px] text-brand-600 dark:text-brand-400 font-semibold">
                    All Selected
                  </span>
                )}
              </div>

              {filteredClients.length === 0 ? (
                <div className="py-4 text-center text-xs text-surface-400 space-y-1">
                  <p>No clients match "{searchTerm}"</p>
                  <button
                    type="button"
                    onClick={() => setSearchTerm('')}
                    className="text-brand-600 hover:underline text-[11px] font-medium"
                  >
                    Clear Search
                  </button>
                </div>
              ) : (
                filteredClients.map((clientName) => {
                  const isSelected = selectedSet.has(clientName);
                  return (
                    <label
                      key={clientName}
                      onClick={() => {
                        let nextArr = [...valueArray];
                        if (isSelected) {
                          nextArr = nextArr.filter(c => c !== clientName);
                        } else {
                          nextArr.push(clientName);
                        }
                        onChange(nextArr);
                        if (setPage) setPage(1);
                      }}
                      className={`w-full flex items-center gap-2 px-2.5 py-1.5 text-xs rounded cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-brand-50/60 dark:bg-brand-900/20 text-brand-600 dark:text-brand-400 font-semibold'
                          : 'text-surface-700 dark:text-surface-300 hover:bg-surface-100 dark:hover:bg-surface-700/50'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={isSelected}
                        readOnly
                        className="rounded border-surface-300 dark:border-surface-600 text-brand-600 focus:ring-brand-500 h-3.5 w-3.5 cursor-pointer accent-brand-600"
                      />
                      <span className="truncate">{clientName}</span>
                    </label>
                  );
                })
              )}
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};

const FilterDropdown = ({ col, value = [], onChange, options = [], isOpen, onToggle, filterPos, filterRef, onClose, setPage, title = '' }) => {
  const [searchTerm, setSearchTerm] = useState('');
  const valueArray = useMemo(() => Array.isArray(value) ? value : (value && value !== 'all' ? [value] : []), [value]);
  const isActive = valueArray.length > 0;
  const selectedSet = useMemo(() => new Set(valueArray), [valueArray]);

  const filteredOptions = useMemo(() => {
    const validOpts = options.filter(opt => opt.value !== 'all');
    if (!searchTerm.trim()) return validOpts;
    const term = searchTerm.toLowerCase();
    return validOpts.filter(opt => opt.isHeader || (opt.label && opt.label.toLowerCase().includes(term)));
  }, [options, searchTerm]);

  // Lookup map for labels
  const optionLabelMap = useMemo(() => {
    const map = {};
    options.forEach(opt => {
      if (opt.value && opt.value !== 'all') {
        map[opt.value] = opt.label || opt.value;
      }
    });
    return map;
  }, [options]);

  return (
    <div className="inline-block">
      <button
        type="button"
        onMouseDown={(e) => e.stopPropagation()}
        onClick={onToggle}
        className={`ml-1.5 p-1 rounded-lg transition-all duration-200 cursor-pointer border ${
          isActive
            ? 'text-brand-600 dark:text-brand-300 font-bold bg-brand-500/15 border-brand-500/40 shadow-sm'
            : 'text-surface-400 dark:text-surface-500 hover:text-surface-900 dark:hover:text-white bg-white/40 dark:bg-white/5 border-white/40 dark:border-white/10 hover:bg-white/70 dark:hover:bg-white/10 shadow-sm'
        }`}
        title={isActive ? `Filter active (${valueArray.length})` : 'Filter'}
      >
        <svg xmlns="http://www.w3.org/2000/svg" className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/>
        </svg>
      </button>
      {isOpen && filterPos && createPortal(
        <div 
          ref={filterRef}
          style={{ position: 'fixed', top: `${filterPos.top}px`, left: `${filterPos.left}px`, zIndex: 99999 }}
          className="dropdown-menu-glass w-max min-w-[210px] max-w-[320px] max-h-96 overflow-hidden flex flex-col p-3 animate-in fade-in slide-in-from-top-1 duration-150 select-none"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between pb-1.5 border-b border-surface-100 dark:border-surface-700/60 mb-2">
            <span className="text-xs font-semibold text-surface-800 dark:text-surface-200">
              Filter {title || 'Options'}
            </span>
            {valueArray.length > 0 && (
              <button
                type="button"
                onClick={() => { onChange([]); if (setPage) setPage(1); }}
                className="text-[11px] text-rose-500 hover:underline font-semibold cursor-pointer"
              >
                Clear All ({valueArray.length})
              </button>
            )}
          </div>

          {options.length > 6 && (
            <div className="relative mb-2">
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder={`Search ${title || 'options'}...`}
                autoFocus
                className="w-full pl-7 pr-6 py-1.5 text-xs rounded-md border border-surface-200 dark:border-surface-700 bg-surface-50 dark:bg-surface-900 text-surface-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500/20"
              />
              <Search className="w-3 h-3 text-surface-400 absolute left-2 top-2.5" />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="absolute right-1.5 top-2 text-surface-400 hover:text-surface-600 dark:hover:text-surface-200"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          )}

          <div className="overflow-y-auto custom-scrollbar flex-1 max-h-60 space-y-2 pr-0.5">
            {/* Pinned Selected Items Section */}
            {valueArray.length > 0 && (
              <div className="bg-brand-50/80 dark:bg-brand-950/40 p-2 rounded-lg border border-brand-200/60 dark:border-brand-800/40">
                <div className="text-[10px] font-bold text-brand-700 dark:text-brand-300 uppercase tracking-wider mb-1 flex items-center justify-between">
                  <span>Selected ({valueArray.length})</span>
                  <button
                    type="button"
                    onClick={() => { onChange([]); if (setPage) setPage(1); }}
                    className="text-[10px] text-rose-600 dark:text-rose-400 hover:underline capitalize font-normal cursor-pointer"
                  >
                    Deselect All
                  </button>
                </div>
                <div className="space-y-0.5 max-h-24 overflow-y-auto custom-scrollbar">
                  {valueArray.map((val) => (
                    <label
                      key={`selected-${val}`}
                      onClick={() => {
                        const nextArr = valueArray.filter(v => v !== val);
                        onChange(nextArr);
                        if (setPage) setPage(1);
                      }}
                      className="w-full flex items-center gap-2 px-2 py-1 text-xs rounded bg-white dark:bg-surface-800 text-brand-700 dark:text-brand-300 font-semibold cursor-pointer shadow-sm hover:bg-brand-100/50 transition-colors"
                    >
                      <input
                        type="checkbox"
                        checked={true}
                        readOnly
                        className="rounded border-brand-400 text-brand-600 focus:ring-brand-500 h-3.5 w-3.5 cursor-pointer accent-brand-600"
                      />
                      <span className="truncate">{optionLabelMap[val] || val}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            <div>
              {filteredOptions.map((opt, i) => {
                if (opt.isHeader) {
                  return (
                    <div key={`header-${i}`} className="px-2 pt-2 pb-1 text-[10px] font-bold text-surface-400 dark:text-surface-500 uppercase tracking-wider border-t border-surface-150 dark:border-surface-700/60 first:border-0 first:pt-0 whitespace-nowrap">
                      {opt.label}
                    </div>
                  );
                }
                const isSelected = selectedSet.has(opt.value);
                return (
                  <label
                    key={opt.value}
                    onClick={() => {
                      let nextArr = [...valueArray];
                      if (isSelected) {
                        nextArr = nextArr.filter(v => v !== opt.value);
                      } else {
                        nextArr.push(opt.value);
                      }
                      onChange(nextArr);
                      if (setPage) setPage(1);
                    }}
                    className={`w-full flex items-center gap-2 px-2.5 py-1.5 text-xs whitespace-nowrap transition-colors cursor-pointer rounded ${
                      isSelected
                        ? 'bg-brand-50 dark:bg-brand-900/20 text-brand-600 dark:text-brand-400 font-semibold'
                        : 'text-surface-700 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-700/50'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={isSelected}
                      readOnly
                      className="rounded border-surface-300 dark:border-surface-600 text-brand-600 focus:ring-brand-500 h-3.5 w-3.5 cursor-pointer accent-brand-600"
                    />
                    <span>{opt.label}</span>
                  </label>
                );
              })}
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};

export default function RenewalsList() {
  const { token, user, getValidToken } = useAuth();
  const navigate = useNavigate();
  const [renewals, setRenewals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);   // { kind: 'error' | 'offline' | 'no-access', message }
  
  const [searchParams, setSearchParams] = useSearchParams();
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalRecords, setTotalRecords] = useState(0);

  // Derived filter state directly from URL searchParams (single source of truth)
  const search = searchParams.get('search') || '';
  const statusFilter = searchParams.get('status') || 'all';

  const dateRangeParam = searchParams.get('dateRange') || '';
  const dateRangeFilter = useMemo(() => {
    return !dateRangeParam || dateRangeParam === 'all' ? [] : dateRangeParam.split(',').filter(Boolean);
  }, [dateRangeParam]);

  const valueParam = searchParams.get('valueRange') || '';
  const valueFilter = useMemo(() => {
    return !valueParam || valueParam === 'all' ? [] : valueParam.split(',').filter(Boolean);
  }, [valueParam]);

  const statusColParam = searchParams.get('statusCol') || '';
  const statusColFilter = useMemo(() => {
    return !statusColParam || statusColParam === 'all' ? [] : statusColParam.split(',').filter(Boolean);
  }, [statusColParam]);

  const renewedParam = searchParams.get('renewalConfirmation') || '';
  const renewedFilter = useMemo(() => {
    return !renewedParam || renewedParam === 'all' ? [] : renewedParam.split(',').filter(Boolean);
  }, [renewedParam]);

  const invoiceParam = searchParams.get('invoiceStatus') || '';
  const invoiceFilter = useMemo(() => {
    return !invoiceParam || invoiceParam === 'all' ? [] : invoiceParam.split(',').filter(Boolean);
  }, [invoiceParam]);

  const paymentParam = searchParams.get('paymentStatus') || '';
  const paymentFilter = useMemo(() => {
    return !paymentParam || paymentParam === 'all' ? [] : paymentParam.split(',').filter(Boolean);
  }, [paymentParam]);

  const clientParam = searchParams.get('clientName') || '';
  const clientFilter = useMemo(() => {
    return !clientParam || clientParam === 'all' ? [] : clientParam.split(',').filter(Boolean);
  }, [clientParam]);

  const serviceParam = searchParams.get('serviceName') || '';
  const serviceFilter = useMemo(() => {
    return !serviceParam || serviceParam === 'all' ? [] : serviceParam.split(',').filter(Boolean);
  }, [serviceParam]);

  const vendorParam = searchParams.get('vendor') || '';
  const vendorFilter = useMemo(() => {
    return !vendorParam || vendorParam === 'all' ? [] : vendorParam.split(',').filter(Boolean);
  }, [vendorParam]);
  const [vendorOptions, setVendorOptions] = useState([]);

  const [openFilterCol, setOpenFilterCol] = useState(null); // which column dropdown is open
  const [filterPos, setFilterPos] = useState({ top: 0, left: 0 });
  const filterRef = useRef(null);

  // Unified updater for URL searchParams, preserving unrelated parameters
  const updateFilter = useCallback((key, value) => {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      if (!value || value === 'all' || (Array.isArray(value) && value.length === 0)) {
        next.delete(key);
      } else if (Array.isArray(value)) {
        next.set(key, value.join(','));
      } else {
        next.set(key, String(value));
      }
      return next;
    }, { replace: true });
    setPage(1);
  }, [setSearchParams]);

  // Setters compatible with table column filter popups and buttons
  const setDateRangeFilter = useCallback((val) => {
    updateFilter('dateRange', typeof val === 'function' ? val(dateRangeFilter) : val);
  }, [updateFilter, dateRangeFilter]);

  const setValueFilter = useCallback((val) => {
    updateFilter('valueRange', typeof val === 'function' ? val(valueFilter) : val);
  }, [updateFilter, valueFilter]);

  const setStatusColFilter = useCallback((val) => {
    updateFilter('statusCol', typeof val === 'function' ? val(statusColFilter) : val);
  }, [updateFilter, statusColFilter]);

  const setRenewedFilter = useCallback((val) => {
    updateFilter('renewalConfirmation', typeof val === 'function' ? val(renewedFilter) : val);
  }, [updateFilter, renewedFilter]);

  const setInvoiceFilter = useCallback((val) => {
    updateFilter('invoiceStatus', typeof val === 'function' ? val(invoiceFilter) : val);
  }, [updateFilter, invoiceFilter]);

  const setPaymentFilter = useCallback((val) => {
    updateFilter('paymentStatus', typeof val === 'function' ? val(paymentFilter) : val);
  }, [updateFilter, paymentFilter]);

  const setClientFilter = useCallback((val) => {
    updateFilter('clientName', typeof val === 'function' ? val(clientFilter) : val);
  }, [updateFilter, clientFilter]);

  const setServiceFilter = useCallback((val) => {
    updateFilter('serviceName', typeof val === 'function' ? val(serviceFilter) : val);
  }, [updateFilter, serviceFilter]);

  const setVendorFilter = useCallback((val) => {
    updateFilter('vendor', typeof val === 'function' ? val(vendorFilter) : val);
  }, [updateFilter, vendorFilter]);

  useEffect(() => {
    if (!token) return;
    fetch('/api/renewals/vendors', { headers: { Authorization: `Bearer ${token}` } })
      .then(r => (r.ok ? r.json() : []))
      .then(list => setVendorOptions(Array.isArray(list) ? list.map(v => ({ value: v, label: v })) : []))
      .catch(() => {});
  }, [token, renewals.length]);

  const setStatusFilter = useCallback((val) => {
    updateFilter('status', typeof val === 'function' ? val(statusFilter) : val);
  }, [updateFilter, statusFilter]);

  // Local state for smooth search bar typing, debounced into URL searchParams
  const [searchInput, setSearchInput] = useState(search);
  useEffect(() => {
    setSearchInput(search);
  }, [search]);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (searchInput !== search) {
        updateFilter('search', searchInput);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput, search, updateFilter]);

  const setSearch = useCallback((val) => {
    const cleanVal = typeof val === 'function' ? val(search) : val;
    setSearchInput(cleanVal || '');
    updateFilter('search', cleanVal || '');
  }, [search, updateFilter]);

  const clearAllFilters = useCallback(() => {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      const filterKeys = ['search', 'status', 'dateRange', 'valueRange', 'statusCol', 'renewalConfirmation', 'invoiceStatus', 'paymentStatus', 'clientName', 'serviceName', 'vendor'];
      filterKeys.forEach(k => next.delete(k));
      return next;
    }, { replace: true });
    setSearchInput('');
    setPage(1);
  }, [setSearchParams]);

  // Update URL and local state when status changes
  const handleStatusChange = (newStatus) => {
    setStatusFilter(newStatus);
    setPage(1);
  };
  
  // Modals
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [showSmartImport, setShowSmartImport] = useState(() => new URLSearchParams(window.location.search).get('import') === '1');
  const [smartImportMinimized, setSmartImportMinimized] = useState(false);
  const { terms } = useDomain();

  // Opened via the app shell's "+ Create" action (e.g. /renewals?create=1)
  useEffect(() => {
    if (searchParams.get('create') === '1') {
      setSelectedRenewalToEdit(null);
      setIsFormOpen(true);
      const next = new URLSearchParams(searchParams);
      next.delete('create');
      setSearchParams(next, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const [selectedRenewalToEdit, setSelectedRenewalToEdit] = useState(null);
  const [isRenewModalOpen, setIsRenewModalOpen] = useState(false);
  const [selectedRenewal, setSelectedRenewal] = useState(null);
  const [showRenewConfirmationModal, setShowRenewConfirmationModal] = useState(false);
  const [confirmRenewalId, setConfirmRenewalId] = useState(null);
  const [selectedInvoiceRenewal, setSelectedInvoiceRenewal] = useState(null);
  const [isInvoiceModalOpen, setIsInvoiceModalOpen] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteId, setDeleteId] = useState(null);
  const [selectedIds, setSelectedIds] = useState([]);
  const [showBatchDeleteModal, setShowBatchDeleteModal] = useState(false);
  const [showBulkStatusModal, setShowBulkStatusModal] = useState(false);
  const [bulkStatusValue, setBulkStatusValue] = useState('');
  const [bulkConfirmationValue, setBulkConfirmationValue] = useState('');

  // Dynamic reminder timeline configured by Super Admin (strictly max 5 milestones)
  const [timelineSteps, setTimelineSteps] = useState([
    { days_before: 30, label: '30 Days Before' },
    { days_before: 15, label: '15 Days Before' },
    { days_before: 7, label: '7 Days Before' },
    { days_before: 3, label: '3 Days Before' },
    { days_before: 0, label: 'Due Date' },
  ]);

  useEffect(() => {
    if (!token) return;
    const fetchActiveTimeline = async () => {
      try {
        const res = await fetch('/api/automation/timelines', {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (res.ok) {
          const data = await res.json();
          const tenantTimeline = (data.timelines || []).find((t) => t.scope_type === 'tenant' && t.is_active !== false) || data.timelines?.[0];
          const rawSteps = (tenantTimeline && Array.isArray(tenantTimeline.steps) && tenantTimeline.steps.length > 0)
            ? tenantTimeline.steps
            : (data.default_steps || []);
          if (Array.isArray(rawSteps) && rawSteps.length > 0) {
            const sorted = [...rawSteps]
              .sort((a, b) => (Number(b.days_before) || 0) - (Number(a.days_before) || 0))
              .slice(0, 5);
            setTimelineSteps(sorted);
          }
        }
      } catch (err) {
        console.warn('Failed to load active reminder timeline for renewals table', err);
      }
    };

    fetchActiveTimeline();

    const handleTimelineUpdated = (e) => {
      if (e.detail && Array.isArray(e.detail)) {
        const sorted = [...e.detail]
          .sort((a, b) => (Number(b.days_before) || 0) - (Number(a.days_before) || 0))
          .slice(0, 5);
        setTimelineSteps(sorted);
      } else {
        fetchActiveTimeline();
      }
    };

    window.addEventListener('timeline-updated', handleTimelineUpdated);
    return () => window.removeEventListener('timeline-updated', handleTimelineUpdated);
  }, [token]);

  // Column Sorting State
  const [sortCol, setSortCol] = useState('renewal_date');
  const [sortDir, setSortDir] = useState('asc');

  // Table Compact Mode State (Excel-like density)
  const [isCompact, setIsCompact] = useState(() => {
    return localStorage.getItem('rmt_table_compact') === 'true';
  });

  // Rows change height in a wave: the visible rows are stamped before the padding changes
  const setDensity = (compact) => {
    if (compact === isCompact) return;
    tableMotion.wave('density');
    setIsCompact(compact);
    localStorage.setItem('rmt_table_compact', String(compact));
  };

  // Column Widths State (Resizable Columns)
  const [colWidths, setColWidths] = useState(() => {
    const saved = localStorage.getItem('rmt_col_widths');
    if (saved) {
      try {
        return { ...DEFAULT_COL_WIDTHS, ...JSON.parse(saved) };
      } catch (e) {
        // ignore
      }
    }
    return DEFAULT_COL_WIDTHS;
  });

  // Column Visibility State (Show/Hide Columns)
  const [visibleCols, setVisibleCols] = useState(() => {
    const saved = localStorage.getItem('rmt_visible_cols');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        return {
          ...DEFAULT_VISIBLE_COLS,
          ...parsed,
          product: parsed.product !== undefined ? parsed.product : true,
          quantity: parsed.quantity !== undefined ? parsed.quantity : true,
          vendor: parsed.vendor !== undefined ? parsed.vendor : true,
          profit: parsed.profit !== undefined ? parsed.profit : true,
        };
      } catch (e) {
        // ignore
      }
    }
    return DEFAULT_VISIBLE_COLS;
  });
  const [showColumnPicker, setShowColumnPicker] = useState(false);
  const [colSearchTerm, setColSearchTerm] = useState('');
  const columnPickerRef = useRef(null);

  // Quotation Sender Modal state
  const [quotationModalOpen, setQuotationModalOpen] = useState(false);
  const [quotationClientName, setQuotationClientName] = useState('');
  const [quotationInitialRenewal, setQuotationInitialRenewal] = useState(null);

  const commitColumnVisibility = (colKey, visible) => {
    setVisibleCols(prev => {
      const next = { ...prev, [colKey]: visible };
      localStorage.setItem('rmt_visible_cols', JSON.stringify(next));
      return next;
    });
  };

  // Hiding folds the column to 0 px before it leaves the table; showing unfolds it from 0 px
  const toggleColumnVisibility = (colKey) => {
    if (tableMotion.isCollapsing(colKey)) {
      tableMotion.reopen(colKey);
    } else if (visibleCols[colKey]) {
      tableMotion.collapse(colKey, () => commitColumnVisibility(colKey, false));
    } else {
      tableMotion.expand(colKey);
      commitColumnVisibility(colKey, true);
    }
  };

  // Close column picker when clicking outside
  useEffect(() => {
    const handleColPickerClickOutside = (e) => {
      if (columnPickerRef.current && !columnPickerRef.current.contains(e.target)) {
        setShowColumnPicker(false);
      }
    };
    if (showColumnPicker) {
      document.addEventListener('mousedown', handleColPickerClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleColPickerClickOutside);
  }, [showColumnPicker]);

  const commitColWidth = (colKey, width) => {
    setColWidths(prev => {
      const next = { ...prev, [colKey]: Math.round(width) };
      localStorage.setItem('rmt_col_widths', JSON.stringify(next));
      return next;
    });
  };

  // Drag-to-resize Column Width Handler: the spring follows the pointer and the guide shows the
  // live width; state is only committed on release. Esc puts the column back.
  const handleResizeMouseDown = (colKey, e) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startWidth = colWidths[colKey] || 90;
    let width = startWidth;
    let moved = false;
    tableMotion.startResize(colKey, e.currentTarget.closest('th'), startWidth);

    const handleMouseMove = (moveEvent) => {
      const delta = moveEvent.clientX - startX;
      if (Math.abs(delta) > 1) moved = true;
      width = tableMotion.resizeTo(colKey, startWidth + delta);
    };

    const finish = (cancel) => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      window.removeEventListener('keydown', handleKeyDown);
      tableMotion.endResize(colKey, cancel ? startWidth : null);
      if (!cancel && moved) commitColWidth(colKey, width);
    };
    const handleMouseUp = () => finish(false);
    const handleKeyDown = (keyEvent) => { if (keyEvent.key === 'Escape') finish(true); };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    window.addEventListener('keydown', handleKeyDown);
  };

  // Double-click a column edge to spring it to the width of its widest cell
  const handleResizeDoubleClick = (colKey, e) => {
    e.preventDefault();
    e.stopPropagation();
    commitColWidth(colKey, tableMotion.fitToContent(colKey, e.currentTarget.closest('th')));
  };

  // Sort handler
  const handleSort = (colKey) => {
    if (sortCol === colKey) {
      setSortDir(prev => prev === 'asc' ? 'desc' : 'asc');
    } else {
      setSortCol(colKey);
      setSortDir('asc');
    }
  };

  // Priority tier helper:
  // Tier 0: Active / Pending renewals (nearest renewal dates / lowest days left on top)
  // Tier 1: Renewed / Completed / Called data
  // Tier 2: Expired renewals (past due, not cancelled)
  // Tier 3: ALL Cancelled renewals (placed at the absolute bottom / down of the table)
  const getRenewalSortTier = (r) => {
    if (!r) return 0;
    const status = (r.status || '').toLowerCase().trim();
    const confirmation = (r.renewal_confirmation || '').toLowerCase().trim();
    const followUp = (r.follow_up_status || '').toLowerCase().trim();
    const editStatus = (r.edit_status || '').toLowerCase().trim();
    const daysLeft = r.days_left;

    // Tier 3 (Very bottom of table): All Cancelled, Lost, or Discontinued renewals
    if (
      status === 'cancelled' ||
      confirmation === 'cancelled' ||
      confirmation === 'lost' ||
      confirmation === 'service_discontinued' ||
      editStatus === 'cancelled'
    ) {
      return 3;
    }

    // Tier 2: Expired renewals (past due)
    if (status === 'expired' || (daysLeft !== null && daysLeft !== undefined && daysLeft < 0)) {
      return 2;
    }

    // Tier 1: Renewed / Completed / Called data
    if (
      status === 'renewed' ||
      status === '-' ||
      confirmation === 'renewed' ||
      followUp === 'completed' ||
      followUp.includes('called') ||
      followUp.includes('completed')
    ) {
      return 1;
    }

    // Tier 0: Active / Pending renewals (top priority)
    return 0;
  };

  // Sort computation: shows active renewals with nearest renewal dates (lowest days left) on top,
  // followed by renewed/completed, then expired, and ALL cancelled renewals at the very bottom
  const sortedRenewals = React.useMemo(() => {
    if (!renewals || renewals.length === 0) return [];

    const parseDateValue = (val) => {
      if (!val) return Infinity;
      if (val instanceof Date) return val.getTime();
      if (typeof val === 'number') return val;
      const s = String(val).trim();
      const dmy = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
      if (dmy) {
        const dt = new Date(Date.UTC(+dmy[3], +dmy[2] - 1, +dmy[1]));
        return isNaN(dt.getTime()) ? Infinity : dt.getTime();
      }
      const dt = new Date(s);
      const t = dt.getTime();
      return isNaN(t) ? Infinity : t;
    };

    return [...renewals].sort((a, b) => {
      // If sorting by renewal_date (or default), sort strictly by due date chronologically
      if (!sortCol || sortCol === 'renewal_date') {
        const timeA = parseDateValue(a.renewal_date);
        const timeB = parseDateValue(b.renewal_date);
        if (timeA !== timeB) {
          if (timeA === Infinity) return 1;
          if (timeB === Infinity) return -1;
          return sortDir === 'desc' ? timeB - timeA : timeA - timeB;
        }
        // Secondary tie-breaker for same date: active renewals on top, then unique_id
        const tierA = getRenewalSortTier(a);
        const tierB = getRenewalSortTier(b);
        if (tierA !== tierB) return tierA - tierB;
        return (a.unique_id || '').localeCompare(b.unique_id || '');
      }

      const tierA = getRenewalSortTier(a);
      const tierB = getRenewalSortTier(b);

      // Tier sorting for other columns: Tier 0 on top, Tier 3 (cancelled) at the very bottom
      if (tierA !== tierB) {
        return tierA - tierB;
      }

      // Column-specific sorting within each tier
      let valA = a[sortCol];
      let valB = b[sortCol];
      if (valA === null || valA === undefined) valA = '';
      if (valB === null || valB === undefined) valB = '';

      if (['value', 'invoice_value', 'quantity', 'purchase_cost', 'total_purchase_cost', 'sales_cost', 'total_sales_cost', 'profit'].includes(sortCol)) {
        const numA = parseFloat(valA) || 0;
        const numB = parseFloat(valB) || 0;
        return sortDir === 'asc' ? numA - numB : numB - numA;
      }

      if (typeof valA === 'number' && typeof valB === 'number') {
        return sortDir === 'asc' ? valA - valB : valB - valA;
      }

      return sortDir === 'asc' 
        ? String(valA).localeCompare(String(valB)) 
        : String(valB).localeCompare(String(valA));
    });
  }, [renewals, sortCol, sortDir]);

  // Bulk Actions
  const handleExecuteBulkStatus = async () => {
    if (!selectedIds.length) return;
    try {
      const activeToken = (await getValidToken()) || token;
      const res = await fetch('/api/renewals/batch-update-status', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${activeToken}`
        },
        body: JSON.stringify({
          ids: selectedIds,
          status: bulkStatusValue || null,
          renewal_confirmation: bulkConfirmationValue || null
        })
      });
      const data = await res.json();
      if (res.ok) {
        toast.success(data.message || `Updated ${selectedIds.length} records.`);
        setSelectedIds([]);
        setShowBulkStatusModal(false);
        setBulkStatusValue('');
        setBulkConfirmationValue('');
        fetchRenewals();
      } else {
        toast.error(data.error || 'Failed to update records');
      }
    } catch (err) {
      toast.error('Error updating bulk status');
    }
  };

  const handleExecuteBulkReminder = async () => {
    if (!selectedIds.length) return;
    try {
      const activeToken = (await getValidToken()) || token;
      const res = await fetch('/api/renewals/batch-send-reminder', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${activeToken}`
        },
        body: JSON.stringify({ ids: selectedIds })
      });
      const data = await res.json();
      if (res.ok) {
        toast.success(data.message || `Sent reminder emails.`);
      } else {
        toast.error(data.error || 'Failed to send reminders.');
      }
    } catch (err) {
      toast.error('Error sending batch reminders.');
    }
  };

  // Builds the CSV as a background task in the task tray: rows are written in chunks (so it can be paused and
  // cancelled and its bar is real progress), and the finished row offers the file with a Download button.
  const exportCsvInBackground = ({ title, filename, headers, records, toRow }) => {
    runTask({
      kind: 'export',
      title,
      meta: `CSV · ${records.length.toLocaleString()} rows`,
      pausable: true,
      run: async ({ progress, checkpoint }) => {
        const lines = [headers.join(',')];
        const CHUNK = 200;
        for (let i = 0; i < records.length; i += CHUNK) {
          await checkpoint();
          records.slice(i, i + CHUNK).forEach(r => lines.push(toRow(r).join(',')));
          progress((i + CHUNK) / Math.max(records.length, 1));
        }
        const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
        const kb = blob.size / 1024;
        return {
          summary: `Ready · ${records.length.toLocaleString()} rows · ${kb < 1024 ? `${Math.max(1, Math.round(kb))} KB` : `${(kb / 1024).toFixed(1)} MB`}`,
          action: {
            label: 'Download',
            doneLabel: 'Downloaded',
            onClick: () => {
              const link = document.createElement('a');
              link.href = URL.createObjectURL(blob);
              link.setAttribute('download', filename);
              document.body.appendChild(link);
              link.click();
              document.body.removeChild(link);
              setTimeout(() => URL.revokeObjectURL(link.href), 1000);
            },
          },
        };
      },
    });
  };

  const handleExportSelected = () => {
    const selectedRecords = renewals.filter(r => selectedIds.includes(r.id));
    if (selectedRecords.length === 0) {
      toast.error('No records selected for export.');
      return;
    }
    const headers = [
      'Unique ID', 'Client Name', 'Service', 'Quotation No', 'Renewal Date', 'Value', 'Status',
      'Product', 'Quantity', 'Vendor', 'Description', 'Entity', 'Plan Period',
      'Purchase Cost', 'Total Purchase Cost', 'Sales Cost', 'Total Sales Cost', 'Profit',
      'Contact Person', 'Phone', 'Client Email', 'Secondary Email', 'Reference ID', 'Invoice No',
      'Confirmation', 'Invoice Status', 'Payment Status'
    ];
    const toRow = r => [
      r.unique_id,
      `"${sanitizeCsvField(r.client_name).replace(/"/g, '""')}"`,
      `"${sanitizeCsvField(r.service).replace(/"/g, '""')}"`,
      `"${sanitizeCsvField(r.quotation_number).replace(/"/g, '""')}"`,
      r.renewal_date ? formatDate(r.renewal_date) : '',
      r.value || 0,
      sanitizeCsvField(r.status),
      `"${sanitizeCsvField(r.product).replace(/"/g, '""')}"`,
      r.quantity !== null && r.quantity !== undefined ? r.quantity : '',
      `"${sanitizeCsvField(r.vendor).replace(/"/g, '""')}"`,
      `"${sanitizeCsvField(r.description).replace(/"/g, '""')}"`,
      `"${sanitizeCsvField(r.entity).replace(/"/g, '""')}"`,
      sanitizeCsvField(r.plan_period),
      r.purchase_cost || 0,
      r.total_purchase_cost || 0,
      r.sales_cost || 0,
      r.total_sales_cost || 0,
      r.profit || 0,
      `"${sanitizeCsvField(r.owner).replace(/"/g, '""')}"`,
      `"${sanitizeCsvField(r.contact_number).replace(/"/g, '""')}"`,
      `"${sanitizeCsvField(r.client_email).replace(/"/g, '""')}"`,
      `"${sanitizeCsvField(r.sales_email).replace(/"/g, '""')}"`,
      `"${sanitizeCsvField(r.reference_id).replace(/"/g, '""')}"`,
      `"${sanitizeCsvField(r.invoice_number).replace(/"/g, '""')}"`,
      sanitizeCsvField(r.renewal_confirmation),
      sanitizeCsvField(r.invoice_status),
      sanitizeCsvField(r.payment_status)
    ];
    exportCsvInBackground({
      title: `Export ${selectedRecords.length} selected renewal${selectedRecords.length === 1 ? '' : 's'}`,
      filename: `selected_renewals_${new Date().toISOString().split('T')[0]}.csv`,
      headers,
      records: selectedRecords,
      toRow,
    });
  };

  const handleExecuteBulkDelete = async () => {
    if (!isAdmin || !selectedIds.length) return;
    try {
      const activeToken = (await getValidToken()) || token;
      const res = await fetch('/api/renewals/batch-delete', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${activeToken}`
        },
        body: JSON.stringify({ ids: selectedIds })
      });
      const data = await res.json();
      if (res.ok) {
        toast.success(data.message || `Deleted ${selectedIds.length} records.`);
        setSelectedIds([]);
        setShowBatchDeleteModal(false);
        fetchRenewals();
      } else {
        toast.error(data.error || 'Failed to delete records');
      }
    } catch (err) {
      toast.error('Error executing batch delete');
    }
  };

  const [newRenewalDate, setNewRenewalDate] = useState('');
  const [selectedPaymentRenewal, setSelectedPaymentRenewal] = useState(null);
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [paymentAmountInput, setPaymentAmountInput] = useState('');
  const [paymentDateInput, setPaymentDateInput] = useState('');
  const datePickerRef = useRef(null);

  const tableContainerRef = useRef(null);
  const [isDragDown, setIsDragDown] = useState(false);
  const [dragStartX, setDragStartX] = useState(0);
  const [dragScrollLeft, setDragScrollLeft] = useState(0);

  const handleDragMouseDown = (e) => {
    if (e.button !== 0) return; // Only left click
    if (e.target.closest('select') || e.target.closest('button') || e.target.closest('input') || e.target.closest('a')) {
      return;
    }
    setIsDragDown(true);
    setDragStartX(e.pageX - tableContainerRef.current.offsetLeft);
    setDragScrollLeft(tableContainerRef.current.scrollLeft);
  };

  const handleDragMouseLeave = () => {
    setIsDragDown(false);
  };

  const handleDragMouseUp = () => {
    setIsDragDown(false);
  };

  const handleDragMouseMove = (e) => {
    if (!isDragDown) return;
    e.preventDefault();
    const x = e.pageX - tableContainerRef.current.offsetLeft;
    const walk = (x - dragStartX) * 1.5;
    tableContainerRef.current.scrollLeft = dragScrollLeft - walk;
  };

  const [masterClientList, setMasterClientList] = useState([]);

  useEffect(() => {
    if (renewals && renewals.length > 0) {
      setMasterClientList(prev => {
        let hasNew = false;
        const set = new Set(prev);
        renewals.forEach(r => {
          const name = r.client_name?.trim();
          if (name && !set.has(name)) {
            set.add(name);
            hasNew = true;
          }
        });
        if (!hasNew && prev.length > 0) return prev;
        return Array.from(set).sort((a, b) => a.localeCompare(b));
      });
    }
  }, [renewals]);

  const clientList = useMemo(() => {
    const set = new Set(masterClientList);
    renewals.forEach(r => {
      if (r.client_name && r.client_name.trim()) set.add(r.client_name.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [renewals, masterClientList]);

  const fetchRenewals = async (silent = false) => {
    if (!token) return;
    if (!silent) setLoading(true);
    let failure = null;   // what the table shows instead of rows when the load fails
    setSelectedIds([]); // Clear selection when fetching new dataset
    try {
      const qSent = searchParams.get('quotesSent') || '';
      const pFollow = searchParams.get('pendingFollowup') || '';
      const vendParam = Array.isArray(vendorFilter) && vendorFilter.length > 0 ? vendorFilter.join(',') : 'all';
      const servParam = Array.isArray(serviceFilter) && serviceFilter.length > 0 ? serviceFilter.join(',') : 'all';
      const statusColParam = Array.isArray(statusColFilter) && statusColFilter.length > 0 ? statusColFilter.join(',') : (statusFilter !== 'all' ? statusFilter : 'all');
      const dateParam = Array.isArray(dateRangeFilter) && dateRangeFilter.length > 0 ? dateRangeFilter.join(',') : 'all';
      const valParam = Array.isArray(valueFilter) && valueFilter.length > 0 ? valueFilter.join(',') : 'all';
      const renParam = Array.isArray(renewedFilter) && renewedFilter.length > 0 ? renewedFilter.join(',') : 'all';
      const invParam = Array.isArray(invoiceFilter) && invoiceFilter.length > 0 ? invoiceFilter.join(',') : 'all';
      const payParam = Array.isArray(paymentFilter) && paymentFilter.length > 0 ? paymentFilter.join(',') : 'all';
      const clientParam = Array.isArray(clientFilter) ? (clientFilter.length > 0 ? clientFilter.join(',') : '') : (clientFilter || '');

      const res = await fetch(`/api/renewals?page=${page}&limit=${RENEWALS_FETCH_LIMIT}&search=${encodeURIComponent(search)}&status=${encodeURIComponent(statusColParam)}&dateRange=${encodeURIComponent(dateParam)}&valueRange=${encodeURIComponent(valParam)}&renewalConfirmation=${encodeURIComponent(renParam)}&clientName=${encodeURIComponent(clientParam)}&serviceName=${encodeURIComponent(servParam)}&vendor=${encodeURIComponent(vendParam)}&invoiceStatus=${encodeURIComponent(invParam)}&paymentStatus=${encodeURIComponent(payParam)}&quotesSent=${qSent}&pendingFollowup=${pFollow}`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        const contentType = res.headers.get('content-type');
        if (contentType && contentType.includes('application/json')) {
          const data = await res.json();
          setRenewals(data.data || []);
          setLoadError(null);
          setTotalPages(data.pagination?.totalPages || 1);
          const total = data.pagination?.total || 0;
          setTotalRecords(total);
          if (total > RENEWALS_FETCH_LIMIT) {
            console.warn(`RenewalsList: ${total} records match the current filters but only the first ${RENEWALS_FETCH_LIMIT} were fetched (page size limit). Some records are not shown — narrow your filters to see everything.`);
          }
        } else {
          toast.error('Server returned invalid response format.');
          failure = { kind: 'error', message: 'The server sent a response we could not read.' };
        }
      } else {
        const contentType = res.headers.get('content-type');
        let errMsg = 'Failed to load renewals';
        if (contentType && contentType.includes('application/json')) {
          const errData = await res.json().catch(() => ({}));
          errMsg = errData.error || errMsg;
        }
        toast.error(errMsg);
        failure = { kind: res.status === 401 || res.status === 403 ? 'no-access' : 'error', message: errMsg };
      }
    } catch (err) {
      console.error('Error fetching renewals:', err);
      toast.error('Network or server connection error');
      failure = { kind: navigator.onLine === false ? 'offline' : 'error', message: 'We could not reach the server.' };
    } finally {
      if (failure) setLoadError(failure);
      if (!silent) setLoading(false);
    }
  };

  // Referentially stable refs for fetchRenewals and renewals
  const fetchRenewalsRef = useRef(fetchRenewals);
  fetchRenewalsRef.current = fetchRenewals;
  const renewalsRef = useRef(renewals);
  renewalsRef.current = renewals;

  // Real-time synchronization event listener — attaches once and always calls latest fetchRenewalsRef
  useEffect(() => {
    const handleRealTimeUpdate = () => {
      if (fetchRenewalsRef.current) {
        fetchRenewalsRef.current(true);
      }
    };

    window.addEventListener('rmt_renewals_updated', handleRealTimeUpdate);
    return () => {
      window.removeEventListener('rmt_renewals_updated', handleRealTimeUpdate);
    };
  }, []);

  useEffect(() => {
    if (!token) return;
    const delayDebounceFn = setTimeout(() => {
      fetchRenewals();
    }, 300);
    return () => clearTimeout(delayDebounceFn);
  }, [page, search, statusFilter, dateRangeFilter, valueFilter, statusColFilter, renewedFilter, invoiceFilter, paymentFilter, clientFilter, serviceFilter, vendorFilter, token]);

  // Close filter dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (filterRef.current && !filterRef.current.contains(e.target)) {
        setOpenFilterCol(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const toggleFilter = (col, e) => {
    e.stopPropagation();
    if (openFilterCol === col) {
      setOpenFilterCol(null);
    } else {
      const rect = e.currentTarget.getBoundingClientRect();
      const leftPos = Math.max(10, Math.min(window.innerWidth - 230, rect.left - 40));
      setFilterPos({
        top: rect.bottom + 4,
        left: leftPos,
      });
      setOpenFilterCol(col);
    }
  };



  const handleExportCSV = () => {
    const headers = [
      'Unique ID', 'Client', 'Service', 'Quotation No', 'Renewal Date', 'Value', 'Status', 'Days Left',
      'Product', 'Quantity', 'Vendor', 'Description', 'Entity', 'Plan Period',
      'Purchase Cost', 'Total Purchase Cost', 'Sales Cost', 'Total Sales Cost', 'Profit',
      'Contact Person', 'Phone', 'Client Email', 'Secondary Email', 'Reference ID', 'Invoice No',
      'Confirmation', 'Invoice Status', 'Payment Status'
    ];
    const toRow = r => [
      r.unique_id,
      `"${sanitizeCsvField(r.client_name).replace(/"/g, '""')}"`,
      `"${sanitizeCsvField(r.service).replace(/"/g, '""')}"`,
      `"${sanitizeCsvField(r.quotation_number).replace(/"/g, '""')}"`,
      r.renewal_date,
      r.value || 0,
      sanitizeCsvField(r.status),
      r.days_left,
      `"${sanitizeCsvField(r.product).replace(/"/g, '""')}"`,
      r.quantity !== null && r.quantity !== undefined ? r.quantity : '',
      `"${sanitizeCsvField(r.vendor).replace(/"/g, '""')}"`,
      `"${sanitizeCsvField(r.description).replace(/"/g, '""')}"`,
      `"${sanitizeCsvField(r.entity).replace(/"/g, '""')}"`,
      sanitizeCsvField(r.plan_period),
      r.purchase_cost || 0,
      r.total_purchase_cost || 0,
      r.sales_cost || 0,
      r.total_sales_cost || 0,
      r.profit || 0,
      `"${sanitizeCsvField(r.owner).replace(/"/g, '""')}"`,
      `"${sanitizeCsvField(r.contact_number).replace(/"/g, '""')}"`,
      `"${sanitizeCsvField(r.client_email).replace(/"/g, '""')}"`,
      `"${sanitizeCsvField(r.sales_email).replace(/"/g, '""')}"`,
      `"${sanitizeCsvField(r.reference_id).replace(/"/g, '""')}"`,
      `"${sanitizeCsvField(r.invoice_number).replace(/"/g, '""')}"`,
      sanitizeCsvField(r.renewal_confirmation),
      sanitizeCsvField(r.invoice_status),
      sanitizeCsvField(r.payment_status)
    ];
    exportCsvInBackground({
      title: 'Export renewals',
      filename: `renewals_export_${new Date().toISOString().split('T')[0]}.csv`,
      headers,
      records: renewals,
      toRow,
    });
  };

  const handleApproveEdit = useCallback(async (id) => {
    try {
      const res = await fetch(`/api/renewals/${id}/approve-edit`, {
        method: 'PUT',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        toast.success('Edit request approved.');
        fetchRenewalsRef.current();
      } else {
        toast.error('Failed to approve edit.');
      }
    } catch (err) {
      toast.error('Network error');
    }
  }, [token]);

  const handleDelete = useCallback((id) => {
    setDeleteId(id);
    setShowDeleteModal(true);
  }, []);

  // Stable per-row callbacks for RenewalTableRow's memo — see its file-level
  // comment for why every prop passed to it needs to be a stable reference.
  const handleNavigateToRenewal = useCallback((id) => {
    navigate(`/renewals/${id}`);
  }, [navigate]);

  const handleEditRow = useCallback((row) => {
    setSelectedRenewalToEdit(row);
    setIsFormOpen(true);
  }, []);

  const handleToggleSelectRow = useCallback((id) => {
    setSelectedIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  }, []);

  const handleOpenQuotation = useCallback((renewalOrClient) => {
    if (typeof renewalOrClient === 'string') {
      setQuotationClientName(renewalOrClient);
      setQuotationInitialRenewal(null);
    } else if (renewalOrClient && typeof renewalOrClient === 'object') {
      setQuotationClientName(renewalOrClient.client_name || '');
      setQuotationInitialRenewal(renewalOrClient);
    } else {
      setQuotationClientName('');
      setQuotationInitialRenewal(null);
    }
    setQuotationModalOpen(true);
  }, []);

  const submitDelete = async (id) => {
    try {
      const res = await fetch(`/api/renewals/${id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        toast.success('Renewal moved to trash');
        fetchRenewals();
      } else {
        toast.error('Failed to delete renewal');
      }
    } catch (err) {
      toast.error('Network error');
    }
  };

  const handleImportCSV = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Check size limit: 10MB
    const MAX_SIZE = 10 * 1024 * 1024;
    if (file.size > MAX_SIZE) {
      toast.error('File size must be within 10MB');
      e.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = async (event) => {
      const csvText = event.target?.result;
      if (typeof csvText !== 'string') {
        toast.error('Failed to read file content.');
        return;
      }

      try {
        // RFC 4180-compliant CSV parser: handles multi-line quoted fields
        const parseCSVText = (text) => {
          const rows = [];
          let row = [];
          let cell = '';
          let inQuotes = false;
          for (let i = 0; i < text.length; i++) {
            const ch = text[i];
            const next = text[i + 1];
            if (inQuotes) {
              if (ch === '"' && next === '"') { cell += '"'; i++; }
              else if (ch === '"') { inQuotes = false; }
              else { cell += ch; }
            } else {
              if (ch === '"') { inQuotes = true; }
              else if (ch === ',') { row.push(cell.trim()); cell = ''; }
              else if (ch === '\r' && next === '\n') {
                row.push(cell.trim()); rows.push(row); row = []; cell = ''; i++;
              } else if (ch === '\n') {
                row.push(cell.trim()); rows.push(row); row = []; cell = '';
              } else { cell += ch; }
            }
          }
          row.push(cell.trim());
          if (row.some(v => v)) rows.push(row);
          return rows;
        };

        const allRows = parseCSVText(csvText);
        if (allRows.length < 2) {
          toast.error('CSV file must contain a header row and at least one data row.');
          return;
        }

        const headers = allRows[0].map(h => normalizeHeader(h));

        const records = [];
        for (let i = 1; i < allRows.length; i++) {
          const rowData = allRows[i];
          if (!rowData.some(v => v)) continue;

          const record = {};
          headers.forEach((header, index) => {
            if (header) record[header] = rowData[index] || '';
          });

          // Normalize service name (e.g. MS365 -> M365)
          if (record.service) {
            record.service = record.service.trim();
            if (record.service.toUpperCase() === 'MS365') {
              record.service = 'M365';
            }
          }

          // Validate required columns
          if (!record.client_name || !record.service || !record.renewal_date || !record.owner || !record.client_email || !record.contact_number) {
            throw new Error(`Row ${i + 1}: Missing required fields (Client Name, Service, Renewal Date, Contact Person, Client Email, or Contact Number).`);
          }

          // Normalise date
          const parsedDate = parseCSVDate(record.renewal_date);
          if (!parsedDate) {
            throw new Error(`Row ${i + 1}: Invalid date value: ${record.renewal_date}. Supported formats: DD/MM/YYYY or YYYY-MM-DD.`);
          }
          record.renewal_date = parsedDate;
          record.value        = parseFloat(record.value) || 0;
          record.quantity     = parseInt(record.quantity) || 1;
          record.purchase_cost = parseFloat(record.purchase_cost) || 0;
          record.sales_cost   = parseFloat(record.sales_cost) || 0;
          record.total_purchase_cost = record.quantity * record.purchase_cost;
          record.total_sales_cost    = record.quantity * record.sales_cost;
          record.profit              = record.total_sales_cost - record.total_purchase_cost;
          record.plan_duration = parseInt(record.plan_duration) || 1;
          // Normalize entity
          if (record.entity) {
            record.entity = record.entity.trim().toUpperCase();
          }
          // Validate plan period
          const validPlans = ['monthly_plan', 'quarterly_plan', 'halfly_plan', 'yearly_plan'];
          if (record.plan_period && !validPlans.includes(record.plan_period)) {
            record.plan_period = 'yearly_plan'; // default
          }

          // Normalize renewed status
          if (record.renewed) {
            const rClean = record.renewed.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
            if (rClean.includes('remindersent') || rClean.includes('reminder') || rClean.includes('withvendor')) {
              record.renewal_confirmation = 'reminder_sent';
            } else if (rClean.includes('quotesent') || rClean.includes('quote') || rClean.includes('quotation')) {
              record.renewal_confirmation = 'quote_sent';
            } else if (rClean.includes('clientapproval') || rClean.includes('awaitingclient')) {
              record.renewal_confirmation = 'awaiting_client_approval';
            } else if (rClean === 'renewed') {
              record.renewal_confirmation = 'renewed';
            } else if (rClean.includes('lost')) {
              record.renewal_confirmation = 'lost';
            } else if (rClean.includes('discontinued') || rClean.includes('cancel')) {
              record.renewal_confirmation = 'cancelled';
            } else {
              record.renewal_confirmation = 'pending';
            }
          } else {
            record.renewal_confirmation = 'pending';
          }

          records.push(record);
        }

        if (records.length === 0) {
          toast.error('No valid records found in the CSV file.');
          return;
        }

        // Upload JSON payload
        const response = await fetch('/api/renewals/import', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`
          },
          body: JSON.stringify({ records })
        });

        if (response.ok) {
          const result = await response.json();
          toast.success(result.message || `Successfully imported ${records.length} records.`);
          fetchRenewals();
        } else {
          const errData = await response.json();
          toast.error(errData.error || 'Failed to import CSV.');
        }
      } catch (err) {
        toast.error(err.message || 'Error parsing CSV file.');
      } finally {
        e.target.value = '';
      }
    };

    reader.readAsText(file);
  };

  const isSales = user?.role === 'user';
  const isAdmin = (user?.role === 'super_admin' || user?.role === 'dept_admin');

  const allColumnDefs = useMemo(() => [
    { key: 'id', label: 'Unique ID', category: 'Core' },
    { key: 'client', label: 'Client Info', category: 'Core' },
    { key: 'service', label: 'Service', category: 'Core' },
    { key: 'quotation', label: 'Quotation No.', category: 'Commercial' },
    { key: 'date', label: 'Renewal Date', category: 'Core' },
    { key: 'value', label: 'Contract Value', category: 'Financial' },
    { key: 'status', label: 'Status', category: 'Core' },
    { key: 'product', label: 'Product', category: 'Overview' },
    { key: 'quantity', label: 'Quantity', category: 'Overview' },
    { key: 'vendor', label: 'Vendor', category: 'Overview' },
    { key: 'description', label: 'Description', category: 'Overview' },
    { key: 'entity', label: 'Entity', category: 'Overview' },
    { key: 'plan_period', label: 'Plan Period', category: 'Overview' },
    { key: 'purchase_cost', label: 'Purchase Cost', category: 'Financial' },
    { key: 'total_purchase_cost', label: 'Total Purchase Cost', category: 'Financial' },
    { key: 'sales_cost', label: 'Sales Cost', category: 'Financial' },
    { key: 'total_sales_cost', label: 'Total Sales Cost', category: 'Financial' },
    { key: 'profit', label: 'Estimated Profit', category: 'Financial' },
    { key: 'owner', label: 'Contact Person', category: 'Contact' },
    { key: 'contact_number', label: 'Phone', category: 'Contact' },
    { key: 'client_email', label: 'Client Email', category: 'Contact' },
    { key: 'sales_email', label: 'Secondary Email', category: 'Contact' },
    { key: 'reference_id', label: 'Reference ID', category: 'Commercial' },
    { key: 'invoice_number', label: 'Invoice No.', category: 'Commercial' },
    { key: 'timeline', label: 'Timeline', category: 'Status' },
    { key: 'renewed', label: 'Confirmation', category: 'Status' },
    { key: 'invoice', label: 'Invoice', category: 'Status' },
    { key: 'payment', label: 'Payment', category: 'Status' },
    { key: 'actions', label: 'Actions', category: 'Operations' },
    ...(isAdmin ? [{ key: 'approvals', label: 'Approvals', category: 'Operations' }] : []),
    { key: 'bal', label: 'Invoice / Bal', category: 'Financial' },
  ], [isAdmin]);

  const showAllColumns = () => {
    setVisibleCols(prev => {
      const next = { ...prev };
      allColumnDefs.forEach(col => { next[col.key] = true; });
      localStorage.setItem('rmt_visible_cols', JSON.stringify(next));
      return next;
    });
  };

  const hideAllColumns = () => {
    setVisibleCols(prev => {
      const next = { ...prev };
      allColumnDefs.forEach(col => { next[col.key] = false; });
      // Keep Unique ID and Client Info visible so table is never completely empty
      next.id = true;
      next.client = true;
      localStorage.setItem('rmt_visible_cols', JSON.stringify(next));
      return next;
    });
  };

  const resetDefaultColumns = () => {
    setVisibleCols(DEFAULT_VISIBLE_COLS);
    localStorage.setItem('rmt_visible_cols', JSON.stringify(DEFAULT_VISIBLE_COLS));
  };

  const handleToggleStopEmail = useCallback(async (id, currentStopEmail) => {
    try {
      const activeToken = (await getValidToken()) || token;
      const nextState = !currentStopEmail;
      const res = await fetch(`/api/renewals/${id}/stop-email`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${activeToken}`
        },
        body: JSON.stringify({ stop_email: nextState })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update email setting.');

      toast.success(data.message || `Email reminders ${nextState ? 'stopped' : 'resumed'}.`);
      setRenewals(prev => prev.map(r => r.id === id ? { ...r, stop_email: nextState } : r));
    } catch (err) {
      toast.error(err.message);
    }
  }, [token, getValidToken]);

  const handleBatchStopEmail = async (stopEmailState, customIds = null) => {
    const targetIds = customIds || selectedIds;
    if (!targetIds || targetIds.length === 0) return;
    try {
      const activeToken = (await getValidToken()) || token;
      const res = await fetch(`/api/renewals/batch-stop-email`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${activeToken}`
        },
        body: JSON.stringify({ ids: targetIds, stop_email: stopEmailState })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to batch update email settings.');

      toast.success(stopEmailState ? "Client email automation has been stopped." : "Client email automation has been resumed.");
      setRenewals(prev => prev.map(r => targetIds.includes(r.id) ? { ...r, stop_email: stopEmailState } : r));
      setSelectedIds([]);
    } catch (err) {
      toast.error(err.message);
    }
  };

  // PERF: signature changed from (id, confirmation) to (row, confirmation) —
  // it used to look the record up via renewals.find(r => r.id === id), which
  // meant this callback had to close over the `renewals` array and could
  // never be referentially stable across a data refetch (defeating
  // RenewalTableRow's memo for the whole table on every fetch, including the
  // 300ms-debounced search-driven ones). The caller (the row) already has the
  // Supports either (row, confirmation) or legacy (id, confirmation) signature
  const handleRenewalConfirmation = useCallback(async (rowOrId, confirmation) => {
    const row = (typeof rowOrId === 'object' && rowOrId !== null)
      ? rowOrId
      : (renewalsRef.current?.find(r => r.id === rowOrId) || { id: rowOrId });
    const id = row?.id || rowOrId;
    if (!id || id === 'undefined') {
      toast.error('Invalid renewal selection');
      return;
    }

    if (confirmation === 'renewed') {
      let currentFormatted = '';
      try {
        let baseDate = new Date();
        if (row?.renewal_date) {
          baseDate = new Date(row.renewal_date);
        }

        const plan = row?.plan_period;
        const duration = parseInt(row?.plan_duration || 1, 10);
        let monthsToAdd = 12; // default to yearly
        if (plan === 'monthly_plan') {
          monthsToAdd = 1;
        } else if (plan === 'quarterly_plan') {
          monthsToAdd = 3;
        } else if (plan === 'halfly_plan') {
          monthsToAdd = 6;
        } else if (plan === 'yearly_plan') {
          monthsToAdd = 12 * duration;
        }

        const newDate = new Date(baseDate);
        newDate.setMonth(newDate.getMonth() + monthsToAdd);

        if (!isNaN(newDate.getTime())) {
          const day = String(newDate.getDate()).padStart(2, '0');
          const month = String(newDate.getMonth() + 1).padStart(2, '0');
          const year = newDate.getFullYear();
          currentFormatted = `${day}/${month}/${year}`;
        }
      } catch (e) {
        currentFormatted = '';
      }
      setNewRenewalDate(currentFormatted);
      setConfirmRenewalId(id);
      setShowRenewConfirmationModal(true);
      return;
    }

    const remarks = confirmation === 'renewed_with_update'
      ? window.prompt('Enter update details / remarks:')
      : null;
    if (confirmation === 'renewed_with_update' && !remarks) return;

    try {
      const res = await fetch(`/api/renewals/${id}/confirm-renewal`, {
        method: 'PUT',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ renewal_confirmation: confirmation, remarks })
      });
      if (res.ok) {
        toast.success('Renewal status is changed');
        fetchRenewalsRef.current();
      } else {
        const data = await res.json();
        toast.error(data.error || 'Failed to update');
      }
    } catch (err) {
      toast.error('Network error');
    }
  }, [token]);

  // Supports either (row, status) or legacy (id, status) signature
  const handleInvoiceStatus = useCallback(async (rowOrId, status) => {
    const row = (typeof rowOrId === 'object' && rowOrId !== null)
      ? rowOrId
      : (renewalsRef.current?.find(r => r.id === rowOrId) || { id: rowOrId });
    const id = row?.id || rowOrId;
    if (!id || id === 'undefined') {
      toast.error('Invalid renewal selection');
      return;
    }

    if (status === 'Sent') {
      setSelectedInvoiceRenewal(row);
      setIsInvoiceModalOpen(true);
      return;
    }
    try {
      const res = await fetch(`/api/renewals/${id}/invoice`, {
        method: 'PATCH',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ invoice_status: status })
      });
      if (res.ok) {
        toast.success('Invoice status updated');
        fetchRenewalsRef.current();
      } else {
        const data = await res.json();
        toast.error(data.error || 'Failed to update invoice status');
      }
    } catch (err) {
      toast.error('Network error');
    }
  }, [token]);

  // Supports either (row, status) or legacy (id, status) signature
  const handlePaymentStatus = useCallback(async (rowOrId, status) => {
    const row = (typeof rowOrId === 'object' && rowOrId !== null)
      ? rowOrId
      : (renewalsRef.current?.find(r => r.id === rowOrId) || { id: rowOrId });
    const id = row?.id || rowOrId;
    if (!id || id === 'undefined') {
      toast.error('Invalid renewal selection');
      return;
    }

    if (status === 'Yes') {
      setSelectedPaymentRenewal(row);
      setPaymentAmountInput(row.value ? String(row.value) : '');
      setPaymentDateInput(new Date().toISOString().substring(0, 10));
      setIsPaymentModalOpen(true);
      return;
    }
    try {
      const res = await fetch(`/api/renewals/${id}/payment`, {
        method: 'PATCH',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ payment_status: 'No' })
      });
      if (res.ok) {
        toast.success('Payment status updated to No');
        fetchRenewalsRef.current();
      } else {
        const data = await res.json();
        toast.error(data.error || 'Failed to update payment status');
      }
    } catch (err) {
      toast.error('Network error');
    }
  }, [token]);

  const submitPaymentDetails = async () => {
    if (!selectedPaymentRenewal) return;
    if (!paymentAmountInput || !paymentDateInput) {
      toast.error('Payment Amount and Date are required');
      return;
    }
    try {
      const res = await fetch(`/api/renewals/${selectedPaymentRenewal.id}/payment`, {
        method: 'PATCH',
        headers: { 
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ 
          payment_status: 'Yes',
          payment_amount: paymentAmountInput,
          payment_received_date: paymentDateInput
        })
      });
      if (res.ok) {
        toast.success('Payment details recorded');
        setIsPaymentModalOpen(false);
        setSelectedPaymentRenewal(null);
        fetchRenewals();
      } else {
        const data = await res.json();
        toast.error(data.error || 'Failed to update payment details');
      }
    } catch (err) {
      toast.error('Network error');
    }
  };

  const submitRenewedConfirmation = async () => {
    if (!newRenewalDate) {
      toast.error('Please select a new renewal date.');
      return;
    }

    let dbRenewalDate = '';
    const parts = newRenewalDate.split('/');
    if (parts.length === 3) {
      const day = parts[0];
      const month = parts[1];
      const year = parts[2];
      const d = parseInt(day, 10);
      const m = parseInt(month, 10);
      const y = parseInt(year, 10);
      if (isNaN(d) || isNaN(m) || isNaN(y) || m < 1 || m > 12 || d < 1 || d > 31 || y < 1000 || y > 9999) {
        toast.error('Please enter a valid date in DD/MM/YYYY format.');
        return;
      }
      dbRenewalDate = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
    } else {
      toast.error('Please enter the date in DD/MM/YYYY format.');
      return;
    }
    
    if (!confirmRenewalId) {
      toast.error('No renewal selected.');
      return;
    }

    try {
      const res = await fetch(`/api/renewals/${confirmRenewalId}/confirm-renewal`, {
        method: 'PUT',
        headers: { 
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ 
          renewal_confirmation: 'renewed', 
          new_renewal_date: dbRenewalDate 
        })
      });
      if (res.ok) {
        toast.success('Renewal status is changed');
        setShowRenewConfirmationModal(false);
        setConfirmRenewalId(null);
        setNewRenewalDate('');
        fetchRenewals();
      } else {
        const data = await res.json();
        toast.error(data.error || 'Failed to update');
      }
    } catch (err) {
      toast.error('Network error');
    }
  };

  // getRenewalConfirmationBadge moved to components/RenewalTableRow.jsx —
  // it was pure (no closures) and only ever used by the row markup that
  // moved there with it.

  const hasActiveFilters = !!(search || statusFilter !== 'all' || clientFilter.length > 0 || serviceFilter.length > 0 || vendorFilter.length > 0 || dateRangeFilter.length > 0 || valueFilter.length > 0 || statusColFilter.length > 0 || renewedFilter.length > 0 || invoiceFilter.length > 0 || paymentFilter.length > 0 || searchParams.get('quotesSent') || searchParams.get('pendingFollowup'));
  const totalCols = 1 + Object.entries(visibleCols).filter(([k, v]) => v && (k !== 'approvals' || isAdmin)).length;
  const totalTableWidth = useMemo(() => {
    let width = 36;
    allColumnDefs.forEach(col => {
      if (visibleCols[col.key]) {
        width += (colWidths[col.key] || DEFAULT_COL_WIDTHS[col.key] || 100);
      }
    });
    return Math.max(1300, width);
  }, [allColumnDefs, visibleCols, colWidths]);

  // Target width of each visible column; useTableMotion springs the displayed widths toward these
  const columnTargets = useMemo(() => {
    const targets = {};
    allColumnDefs.forEach(col => {
      if (visibleCols[col.key]) targets[col.key] = colWidths[col.key] || DEFAULT_COL_WIDTHS[col.key] || 100;
    });
    return targets;
  }, [allColumnDefs, visibleCols, colWidths]);
  const tableWrapRef = useRef(null);
  const tableRef = useRef(null);
  const tableMotion = useTableMotion({
    wrapRef: tableWrapRef,
    scrollRef: tableContainerRef,
    tableRef,
    widths: columnTargets,
    fixedWidth: 36,
    minTotal: 1300,
  });

  // Rows rise in one after another once a load finishes
  const wasLoadingRef = useRef(loading);
  useLayoutEffect(() => {
    if (wasLoadingRef.current && !loading && sortedRenewals.length > 0) tableMotion.wave('enter');
    wasLoadingRef.current = loading;
  }, [loading, sortedRenewals.length, tableMotion]);
  const isAllEmailStopped = renewals.length > 0 && renewals.every(r => r.stop_email);

  return (
    <div className="space-y-4 sm:space-y-5 animate-fade-in pb-28 w-full">
      <PageHeader
        title={`${terms.renewal} Management`}
        badge={user?.departmentName ? user.departmentName : user?.role ? user.role.toUpperCase() : null}
        badgeColor="indigo"
      />

      {isAllEmailStopped && (
        <div className="bg-amber-500/15 border border-amber-500/30 text-amber-900 dark:text-amber-200 px-4 py-2.5 rounded-lg flex items-center justify-between shadow-sm animate-fade-in w-full">
          <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold">
            <MailX className="w-4 h-4 text-amber-600 dark:text-amber-400 flex-shrink-0" />
            <span>All client email automation has been stopped.</span>
          </div>
          {(isAdmin || isSales) && (
            <button
              onClick={() => handleBatchStopEmail(false, renewals.map(r => r.id))}
              className="px-2.5 py-1 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded transition-colors cursor-pointer flex items-center gap-1"
            >
              <MailCheck className="w-3.5 h-3.5" /> Resume All Emails
            </button>
          )}
        </div>
      )}
        
      <div className="flex flex-wrap items-center justify-between gap-3 w-full overflow-visible pb-1 sm:pb-0">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
          <span>Active filter results: <strong className="text-slate-800 dark:text-white">{totalRecords}</strong></span>
          {totalRecords > RENEWALS_FETCH_LIMIT && (
            <span className="text-amber-600 dark:text-amber-400" title={`Only the first ${RENEWALS_FETCH_LIMIT} matching records are loaded. Narrow your filters to see the rest.`}>
              ⚠️ Showing first {RENEWALS_FETCH_LIMIT} of {totalRecords} — narrow filters to see all
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto overflow-visible">
          <div className="relative flex-1 min-w-[160px] sm:w-60 sm:flex-initial">
            <input
              type="text"
              placeholder="Search client name or reference..."
              value={searchInput}
              onChange={(e) => {
                setSearchInput(e.target.value);
                setPage(1);
              }}
              className="input-field pl-8 w-full text-xs py-1.5 bg-white dark:bg-surface-800 text-zinc-900 dark:text-white"
            />
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 transform -translate-y-1/2 text-surface-400 pointer-events-none z-10" />
          </div>

          <div className="relative flex-shrink-0">
            <GlassSelect
              value={serviceFilter.length === 1 ? serviceFilter[0] : 'all'}
              onChange={(e, val) => {
                const v = val !== undefined ? val : e.target.value;
                setServiceFilter(v === 'all' ? [] : [v]);
                setPage(1);
              }}
              options={SERVICE_OPTIONS}
              icon={Tag}
              size="sm"
            />
          </div>

          <div className="relative flex-shrink-0">
            <GlassSelect
              value={statusFilter}
              onChange={(e, val) => handleStatusChange(val !== undefined ? val : e.target.value)}
              options={[
                { value: 'all', label: 'All Statuses' },
                { value: 'Active', label: 'Active' },
                { value: 'Pending Renewal', label: 'Pending Renewal' },
                { value: 'Expired', label: 'Expired' },
                { value: 'Renewed', label: 'Renewed' },
              ]}
              icon={Filter}
              size="sm"
            />
          </div>

          {/* Row density: a sliding thumb, and the rows change height in a wave */}
          <div
            className="rmt-density"
            role="radiogroup"
            aria-label="Row density"
            style={{ '--pos': isCompact ? 1 : 0 }}
            onKeyDown={(e) => {
              if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
              e.preventDefault();
              setDensity(!isCompact);
              e.currentTarget.querySelectorAll('[role="radio"]')[isCompact ? 0 : 1].focus();
            }}
          >
            <i className="rmt-density-thumb" aria-hidden="true" />
            <button type="button" role="radio" aria-checked={!isCompact} tabIndex={isCompact ? -1 : 0} onClick={() => setDensity(false)}>Comfortable</button>
            <button type="button" role="radio" aria-checked={isCompact} tabIndex={isCompact ? 0 : -1} onClick={() => setDensity(true)}>Compact</button>
          </div>

          {/* Column Visibility Popover */}
          <div className="relative" ref={columnPickerRef}>
            <button 
              onClick={() => setShowColumnPicker(prev => !prev)}
              className={`dropdown-btn-glass flex-shrink-0 flex items-center gap-1.5 py-1.5 px-2.5 text-xs ${showColumnPicker ? 'bg-white/80 dark:bg-white/20' : ''}`}
              title="Show/Hide Columns"
            >
              <Columns className="w-3.5 h-3.5 text-brand-600 dark:text-brand-400" /> Columns
            </button>
            {showColumnPicker && (() => {
              const query = (colSearchTerm || '').toLowerCase().trim();
              const filterFn = col => !query || col.label.toLowerCase().includes(query) || (col.category || '').toLowerCase().includes(query);
              const hiddenColumns = allColumnDefs.filter(col => !visibleCols[col.key]);
              const visibleColumns = allColumnDefs.filter(col => !!visibleCols[col.key]);
              const filteredHidden = hiddenColumns.filter(filterFn);
              const filteredVisible = visibleColumns.filter(filterFn);

              const getCategoryBadgeClass = (category) => {
                switch (category) {
                  case 'Overview':
                    return 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-900/30 dark:text-purple-300 dark:border-purple-800';
                  case 'Financial':
                    return 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-300 dark:border-emerald-800';
                  case 'Contact':
                    return 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-900/30 dark:text-blue-300 dark:border-blue-800';
                  case 'Commercial':
                    return 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-900/30 dark:text-indigo-300 dark:border-indigo-800';
                  case 'Status':
                    return 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-900/30 dark:text-amber-300 dark:border-amber-800';
                  default:
                    return 'bg-surface-100 text-surface-600 border-surface-200 dark:bg-surface-800 dark:text-surface-400 dark:border-surface-700';
                }
              };

              return (
                <div className="absolute right-0 mt-2 w-[600px] sm:w-[660px] max-w-[calc(100vw-2rem)] dropdown-menu-glass z-50 p-4 text-xs animate-in fade-in zoom-in-95 duration-150 shadow-2xl rounded-2xl border border-surface-200/80 dark:border-surface-700/80 bg-white/95 dark:bg-surface-800/95 backdrop-blur-xl">
                  {/* Popover Header */}
                  <div className="flex items-center justify-between pb-3 mb-2.5 border-b border-surface-100 dark:border-surface-700/80">
                    <div className="flex items-center gap-2">
                      <Columns className="w-4 h-4 text-brand-600 dark:text-brand-400" />
                      <span className="font-bold text-surface-900 dark:text-white text-sm">Show/Hide Columns</span>
                      <span className="px-2 py-0.5 text-[10px] font-semibold bg-brand-50 dark:bg-brand-900/30 text-brand-600 dark:text-brand-400 rounded-full border border-brand-200 dark:border-brand-800">
                        {visibleColumns.length} visible
                      </span>
                      {hiddenColumns.length > 0 && (
                        <span className="px-2 py-0.5 text-[10px] font-semibold bg-surface-100 dark:bg-surface-700/70 text-surface-600 dark:text-surface-300 rounded-full border border-surface-200 dark:border-surface-600/60">
                          {hiddenColumns.length} hidden
                        </span>
                      )}
                    </div>
                    <button 
                      onClick={() => setShowColumnPicker(false)} 
                      className="p-1.5 text-surface-400 hover:text-surface-600 dark:hover:text-surface-200 rounded-lg hover:bg-surface-100 dark:hover:bg-surface-700 transition-colors cursor-pointer"
                      title="Close"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Search Bar for Columns */}
                  <div className="relative mb-3">
                    <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-surface-400 pointer-events-none" />
                    <input
                      type="text"
                      value={colSearchTerm}
                      onChange={(e) => setColSearchTerm(e.target.value)}
                      placeholder="Search columns by name (e.g. product, vendor, cost, profit, contact)..."
                      className="w-full pl-8 pr-7 py-1.5 text-xs rounded-lg border border-surface-200 dark:border-surface-700 bg-surface-50 dark:bg-surface-900/60 text-surface-900 dark:text-white placeholder:text-surface-400 focus:outline-none focus:ring-1 focus:ring-brand-500"
                    />
                    {colSearchTerm && (
                      <button
                        type="button"
                        onClick={() => setColSearchTerm('')}
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-surface-400 hover:text-surface-600 rounded-full"
                        title="Clear column search"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>

                  {/* 2 Separate Boxes */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
                    {/* Left Box: Columns NOT displayed in the table */}
                    <div className="bg-surface-50/80 dark:bg-surface-900/40 border border-surface-200/70 dark:border-surface-700/60 rounded-xl p-3 flex flex-col h-80">
                      <div className="flex items-center justify-between pb-2 mb-2 border-b border-surface-200/60 dark:border-surface-700/60">
                        <div className="flex items-center gap-1.5">
                          <EyeOff className="w-3.5 h-3.5 text-surface-400 dark:text-surface-500" />
                          <span className="font-semibold text-surface-700 dark:text-surface-200 text-xs">Hidden in Table</span>
                          <span className="px-1.5 py-0.2 text-[10px] font-bold bg-surface-200/70 dark:bg-surface-700 text-surface-600 dark:text-surface-300 rounded-full">
                            {filteredHidden.length}
                          </span>
                        </div>
                        {hiddenColumns.length > 0 && (
                          <button
                            type="button"
                            onClick={showAllColumns}
                            className="text-[11px] text-brand-600 hover:text-brand-700 dark:text-brand-400 font-medium hover:underline cursor-pointer"
                          >
                            Show all
                          </button>
                        )}
                      </div>

                      <div className="flex-1 overflow-y-auto space-y-1.5 pr-1 custom-scrollbar">
                        {filteredHidden.length === 0 ? (
                          <div className="h-full flex flex-col items-center justify-center text-center p-3 text-surface-400 dark:text-surface-500">
                            <Check className="w-6 h-6 mb-1 text-emerald-500/80" />
                            <span className="text-[11px] font-semibold text-surface-700 dark:text-surface-200">
                              {colSearchTerm ? 'No hidden columns match search' : 'All columns visible'}
                            </span>
                            <span className="text-[10px] text-surface-400 dark:text-surface-500 mt-0.5">
                              {colSearchTerm ? 'Try another keyword' : 'None are hidden from the table'}
                            </span>
                          </div>
                        ) : (
                          filteredHidden.map(col => (
                            <button
                              key={col.key}
                              type="button"
                              onClick={() => toggleColumnVisibility(col.key)}
                              className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-left bg-white/80 hover:bg-brand-50/90 dark:bg-surface-800/70 dark:hover:bg-brand-900/30 border border-surface-200/70 dark:border-surface-700/60 hover:border-brand-300 dark:hover:border-brand-700 transition-all group cursor-pointer shadow-2xs"
                              title={`Click to show ${col.label} in table`}
                            >
                              <div className="flex items-center gap-1.5 min-w-0 pr-1">
                                <span className="text-surface-700 dark:text-surface-200 group-hover:text-brand-600 dark:group-hover:text-brand-400 font-medium truncate text-xs">
                                  {col.label}
                                </span>
                                {col.category && (
                                  <span className={`text-[9px] px-1 py-0.2 rounded border font-semibold flex-shrink-0 ${getCategoryBadgeClass(col.category)}`}>
                                    {col.category}
                                  </span>
                                )}
                              </div>
                              <span className="flex-shrink-0 ml-1 inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-surface-100 dark:bg-surface-700 text-surface-500 dark:text-surface-400 group-hover:bg-brand-600 group-hover:text-white transition-colors">
                                <Plus className="w-3 h-3" />
                                <span>Show</span>
                              </span>
                            </button>
                          ))
                        )}
                      </div>
                    </div>

                    {/* Right Box: Columns SHOWN in the table */}
                    <div className="bg-brand-50/20 dark:bg-surface-900/40 border border-brand-200/50 dark:border-surface-700/60 rounded-xl p-3 flex flex-col h-80">
                      <div className="flex items-center justify-between pb-2 mb-2 border-b border-surface-200/60 dark:border-surface-700/60">
                        <div className="flex items-center gap-1.5">
                          <Eye className="w-3.5 h-3.5 text-brand-600 dark:text-brand-400" />
                          <span className="font-semibold text-surface-900 dark:text-white text-xs">Shown in Table</span>
                          <span className="px-1.5 py-0.2 text-[10px] font-bold bg-brand-50 dark:bg-brand-900/40 text-brand-600 dark:text-brand-400 border border-brand-200 dark:border-brand-800 rounded-full">
                            {filteredVisible.length}
                          </span>
                        </div>
                        {visibleColumns.length > 0 && (
                          <button
                            type="button"
                            onClick={hideAllColumns}
                            className="text-[11px] text-surface-400 hover:text-rose-500 dark:text-surface-500 dark:hover:text-rose-400 font-medium hover:underline cursor-pointer"
                          >
                            Hide all
                          </button>
                        )}
                      </div>

                      <div className="flex-1 overflow-y-auto space-y-1.5 pr-1 custom-scrollbar">
                        {filteredVisible.length === 0 ? (
                          <div className="h-full flex flex-col items-center justify-center text-center p-3 text-surface-400 dark:text-surface-500">
                            <EyeOff className="w-6 h-6 mb-1 text-amber-500/80" />
                            <span className="text-[11px] font-semibold text-surface-700 dark:text-surface-200">
                              {colSearchTerm ? 'No shown columns match search' : 'No columns displayed'}
                            </span>
                            <span className="text-[10px] text-surface-400 dark:text-surface-500 mt-0.5">
                              {colSearchTerm ? 'Try another keyword' : 'Click any column on the left to show it'}
                            </span>
                          </div>
                        ) : (
                          filteredVisible.map(col => (
                            <button
                              key={col.key}
                              type="button"
                              onClick={() => toggleColumnVisibility(col.key)}
                              className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-left bg-white dark:bg-surface-800/90 hover:bg-rose-50/80 dark:hover:bg-rose-950/30 border border-surface-200/80 dark:border-surface-700/60 hover:border-rose-300 dark:hover:border-rose-700/60 shadow-2xs transition-all group cursor-pointer"
                              title={`Click to hide ${col.label} from table`}
                            >
                              <div className="flex items-center gap-1.5 min-w-0 pr-1">
                                <span className="w-1.5 h-1.5 rounded-full bg-brand-500 dark:bg-brand-400 group-hover:bg-rose-500 flex-shrink-0" />
                                <span className="text-surface-800 dark:text-surface-100 group-hover:text-rose-600 dark:group-hover:text-rose-300 font-medium truncate text-xs">
                                  {col.label}
                                </span>
                                {col.category && (
                                  <span className={`text-[9px] px-1 py-0.2 rounded border font-semibold flex-shrink-0 ${getCategoryBadgeClass(col.category)}`}>
                                    {col.category}
                                  </span>
                                )}
                              </div>
                              <span className="flex-shrink-0 ml-1 inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-surface-100 dark:bg-surface-700 text-surface-400 dark:text-surface-400 group-hover:bg-rose-500 group-hover:text-white transition-colors">
                                <X className="w-3 h-3" />
                                <span>Hide</span>
                              </span>
                            </button>
                          ))
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Popover Footer */}
                  <div className="flex items-center justify-between pt-2 border-t border-surface-100 dark:border-surface-700/80 text-[11px] text-surface-400 dark:text-surface-500">
                    <button
                      type="button"
                      onClick={resetDefaultColumns}
                      className="inline-flex items-center gap-1 text-surface-500 hover:text-brand-600 dark:text-surface-400 dark:hover:text-brand-400 font-medium transition-colors cursor-pointer"
                      title="Reset columns to default configuration"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Reset to default</span>
                    </button>
                    <span className="text-[10px] text-surface-400 dark:text-surface-500 italic">
                      Click any column to move between boxes
                    </span>
                  </div>
                </div>
              );
            })()}
          </div>



          <button 
            onClick={selectedIds.length > 0 ? handleExportSelected : handleExportCSV} 
            className="btn-secondary flex-shrink-0 flex items-center gap-1.5 py-1.5 px-2.5 text-xs whitespace-nowrap cursor-pointer"
            title={selectedIds.length > 0 ? `Export ${selectedIds.length} selected record(s) to CSV` : 'Export all records to CSV'}
          >
            <Download className="w-3.5 h-3.5" />
            <span>{selectedIds.length > 0 ? `Export (${selectedIds.length})` : 'Export'}</span>
          </button>

          {(isAdmin || isSales) && (
            <button
              onClick={() => {
                setShowSmartImport(true);
                setSmartImportMinimized(false);
              }}
              className={`btn-secondary flex-shrink-0 flex items-center gap-1.5 py-1.5 px-2.5 text-xs whitespace-nowrap transition-all ${
                smartImportMinimized
                  ? 'ring-2 ring-brand-500 bg-brand-50 dark:bg-brand-950/40 text-brand-600 dark:text-brand-300 font-bold shadow-sm'
                  : ''
              }`}
              title="Upload an Excel, CSV, Word or PDF file — RMT matches the columns automatically"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{smartImportMinimized ? 'Importing in background' : 'Import'}</span>
              {smartImportMinimized && (
                <span className="relative flex h-2 w-2 ml-0.5">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-brand-400 opacity-75" />
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-brand-500" />
                </span>
              )}
            </button>
          )}

          {/* Bulk Actions Bar */}
          {selectedIds.length > 0 && (
            <div className="flex items-center gap-1.5 flex-shrink-0 bg-brand-50 dark:bg-brand-950/40 border border-brand-200 dark:border-brand-800 rounded-md px-2 py-1">
              <span className="text-[11px] font-semibold text-brand-700 dark:text-brand-300 mr-1 whitespace-nowrap">
                {selectedIds.length} Selected
              </span>

              {(isAdmin || isSales) && (
                <button 
                  onClick={() => setShowBulkStatusModal(true)}
                  className="bg-brand-600 hover:bg-brand-700 text-white font-semibold flex items-center gap-1 py-1 px-2 text-[11px] rounded transition-colors shadow-sm cursor-pointer whitespace-nowrap"
                  title="Bulk update status or confirmation"
                >
                  <Edit3 className="w-3 h-3" /> Update Status
                </button>
              )}

              {(isAdmin || isSales) && (
                <button 
                  onClick={handleExecuteBulkReminder}
                  className="bg-blue-600 hover:bg-blue-700 text-white font-semibold flex items-center gap-1 py-1 px-2 text-[11px] rounded transition-colors shadow-sm cursor-pointer whitespace-nowrap"
                  title="Send reminder emails to selected clients"
                >
                  <Send className="w-3 h-3" /> Send Reminder
                </button>
              )}

              {(isAdmin || isSales) && (
                <>
                  <button 
                    onClick={() => handleBatchStopEmail(true)}
                    className="bg-amber-600 hover:bg-amber-700 text-white font-semibold flex items-center gap-1 py-1 px-2 text-[11px] rounded transition-colors shadow-sm cursor-pointer whitespace-nowrap"
                    title="Stop automated reminder emails for selected clients"
                  >
                    <MailX className="w-3 h-3" /> Stop Emails
                  </button>
                  <button 
                    onClick={() => handleBatchStopEmail(false)}
                    className="bg-teal-600 hover:bg-teal-700 text-white font-semibold flex items-center gap-1 py-1 px-2 text-[11px] rounded transition-colors shadow-sm cursor-pointer whitespace-nowrap"
                    title="Resume automated reminder emails for selected clients"
                  >
                    <MailCheck className="w-3 h-3" /> Resume Emails
                  </button>
                </>
              )}

              {isAdmin && (
                <button 
                  onClick={() => setShowBatchDeleteModal(true)}
                  className="bg-red-600 hover:bg-red-700 text-white font-semibold flex items-center gap-1 py-1 px-2 text-[11px] rounded transition-colors shadow-sm cursor-pointer whitespace-nowrap"
                  title="Delete selected records"
                >
                  <Trash2 className="w-3 h-3" /> Delete
                </button>
              )}
            </div>
          )}

          {(isSales || isAdmin) && (
            <button 
              onClick={() => { setSelectedRenewalToEdit(null); setIsFormOpen(true); }}
              className="btn-primary flex-shrink-0 shrink-0 min-w-max flex items-center gap-1.5 py-1.5 px-3 text-xs font-semibold whitespace-nowrap shadow-sm cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Add {terms.renewal}
            </button>
          )}
        </div>
      </div>

      {/* Active Filter Chips Bar */}
      {hasActiveFilters && (
        <div className="flex items-center justify-between gap-2 px-3.5 py-2 bg-brand-50/80 dark:bg-brand-950/40 border border-brand-200/80 dark:border-brand-800/50 rounded-xl mb-3 animate-in fade-in duration-150 shadow-sm">
          <div className="flex items-center gap-2 flex-wrap text-xs">
            <span className="font-bold text-brand-800 dark:text-brand-300 flex items-center gap-1">
              <Filter className="w-3.5 h-3.5 text-brand-600 dark:text-brand-400" /> Active Filters:
            </span>
            {search && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white dark:bg-surface-800 text-surface-800 dark:text-surface-200 border border-surface-200 dark:border-surface-700 text-[11px] shadow-sm font-medium">
                Search: "{search}"
                <button type="button" onClick={() => setSearch('')} className="hover:text-rose-500 transition-colors"><X className="w-3 h-3" /></button>
              </span>
            )}
            {statusFilter !== 'all' && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white dark:bg-surface-800 text-surface-800 dark:text-surface-200 border border-surface-200 dark:border-surface-700 text-[11px] shadow-sm font-medium">
                Status: {statusFilter}
                <button type="button" onClick={() => setStatusFilter('all')} className="hover:text-rose-500 transition-colors"><X className="w-3 h-3" /></button>
              </span>
            )}
            {clientFilter.length > 0 && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-brand-100 dark:bg-brand-900/40 text-brand-800 dark:text-brand-300 border border-brand-200 dark:border-brand-800 text-[11px] shadow-sm font-semibold">
                Clients ({clientFilter.length})
                <button type="button" onClick={() => setClientFilter([])} className="hover:text-rose-500 transition-colors"><X className="w-3 h-3" /></button>
              </span>
            )}
            {serviceFilter.length > 0 && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white dark:bg-surface-800 text-surface-800 dark:text-surface-200 border border-surface-200 dark:border-surface-700 text-[11px] shadow-sm font-medium">
                Services ({serviceFilter.length})
                <button type="button" onClick={() => setServiceFilter([])} className="hover:text-rose-500 transition-colors"><X className="w-3 h-3" /></button>
              </span>
            )}
            {vendorFilter.length > 0 && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white dark:bg-surface-800 text-surface-800 dark:text-surface-200 border border-surface-200 dark:border-surface-700 text-[11px] shadow-sm font-medium">
                Vendors ({vendorFilter.length})
                <button type="button" onClick={() => setVendorFilter([])} className="hover:text-rose-500 transition-colors"><X className="w-3 h-3" /></button>
              </span>
            )}
            {dateRangeFilter.length > 0 && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white dark:bg-surface-800 text-surface-800 dark:text-surface-200 border border-surface-200 dark:border-surface-700 text-[11px] shadow-sm font-medium">
                Date Range ({dateRangeFilter.length})
                <button type="button" onClick={() => setDateRangeFilter([])} className="hover:text-rose-500 transition-colors"><X className="w-3 h-3" /></button>
              </span>
            )}
            {valueFilter.length > 0 && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white dark:bg-surface-800 text-surface-800 dark:text-surface-200 border border-surface-200 dark:border-surface-700 text-[11px] shadow-sm font-medium">
                Value ({valueFilter.length})
                <button type="button" onClick={() => setValueFilter([])} className="hover:text-rose-500 transition-colors"><X className="w-3 h-3" /></button>
              </span>
            )}
            {renewedFilter.length > 0 && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white dark:bg-surface-800 text-surface-800 dark:text-surface-200 border border-surface-200 dark:border-surface-700 text-[11px] shadow-sm font-medium">
                Confirmation ({renewedFilter.length})
                <button type="button" onClick={() => setRenewedFilter([])} className="hover:text-rose-500 transition-colors"><X className="w-3 h-3" /></button>
              </span>
            )}
            {invoiceFilter.length > 0 && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white dark:bg-surface-800 text-surface-800 dark:text-surface-200 border border-surface-200 dark:border-surface-700 text-[11px] shadow-sm font-medium">
                Invoice ({invoiceFilter.length})
                <button type="button" onClick={() => setInvoiceFilter([])} className="hover:text-rose-500 transition-colors"><X className="w-3 h-3" /></button>
              </span>
            )}
            {paymentFilter.length > 0 && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white dark:bg-surface-800 text-surface-800 dark:text-surface-200 border border-surface-200 dark:border-surface-700 text-[11px] shadow-sm font-medium">
                Payment ({paymentFilter.length})
                <button type="button" onClick={() => setPaymentFilter([])} className="hover:text-rose-500 transition-colors"><X className="w-3 h-3" /></button>
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={clearAllFilters}
            className="text-xs font-semibold text-rose-600 dark:text-rose-400 hover:underline flex items-center gap-1 flex-shrink-0 cursor-pointer"
          >
            Clear All Filters
          </button>
        </div>
      )}

      {/* Main Table Card */}
      <div className="card overflow-hidden mt-3 sm:mt-5">
        <div ref={tableWrapRef} className="relative rmt-motion-wrap">
        {/* Resize guide: a line across the table with the live width, and a dashed mark where the edge started */}
        <div ref={tableMotion.ghostRef} className="rmt-guide-ghost" aria-hidden="true" />
        <div ref={tableMotion.guideRef} className="rmt-guide" aria-hidden="true"><b ref={tableMotion.labelRef} /></div>
        <div
          ref={tableContainerRef}
          onMouseDown={handleDragMouseDown}
          onMouseLeave={handleDragMouseLeave}
          onMouseUp={handleDragMouseUp}
          onMouseMove={handleDragMouseMove}
          className={`overflow-auto max-h-[calc(100vh-210px)] relative select-none custom-scrollbar ${isDragDown ? 'cursor-grabbing' : 'cursor-grab'}`}
        >
          <table ref={tableRef} style={{ minWidth: `var(--rmt-total, ${totalTableWidth}px)` }} className="rmt-motion-table w-full text-left text-[11px] sm:text-xs table-fixed">
            <colgroup>
              <col style={{ width: '36px' }} />
              {visibleCols.id && <col style={{ width: `var(--rmt-w-id, ${colWidths.id || 95}px)` }} />}
              {visibleCols.client && <col style={{ width: `var(--rmt-w-client, ${colWidths.client || 240}px)` }} />}
              {visibleCols.service && <col style={{ width: `var(--rmt-w-service, ${colWidths.service || 110}px)` }} />}
              {visibleCols.quotation && <col style={{ width: `var(--rmt-w-quotation, ${colWidths.quotation || 120}px)` }} />}
              {visibleCols.date && <col style={{ width: `var(--rmt-w-date, ${colWidths.date || 125}px)` }} />}
              {visibleCols.value && <col style={{ width: `var(--rmt-w-value, ${colWidths.value || 95}px)` }} />}
              {visibleCols.status && <col style={{ width: `var(--rmt-w-status, ${colWidths.status || 95}px)` }} />}
              {visibleCols.product && <col style={{ width: `var(--rmt-w-product, ${colWidths.product || 170}px)` }} />}
              {visibleCols.quantity && <col style={{ width: `var(--rmt-w-quantity, ${colWidths.quantity || 75}px)` }} />}
              {visibleCols.vendor && <col style={{ width: `var(--rmt-w-vendor, ${colWidths.vendor || 140}px)` }} />}
              {visibleCols.description && <col style={{ width: `var(--rmt-w-description, ${colWidths.description || 150}px)` }} />}
              {visibleCols.entity && <col style={{ width: `var(--rmt-w-entity, ${colWidths.entity || 90}px)` }} />}
              {visibleCols.plan_period && <col style={{ width: `var(--rmt-w-plan_period, ${colWidths.plan_period || 115}px)` }} />}
              {visibleCols.purchase_cost && <col style={{ width: `var(--rmt-w-purchase_cost, ${colWidths.purchase_cost || 110}px)` }} />}
              {visibleCols.total_purchase_cost && <col style={{ width: `var(--rmt-w-total_purchase_cost, ${colWidths.total_purchase_cost || 130}px)` }} />}
              {visibleCols.sales_cost && <col style={{ width: `var(--rmt-w-sales_cost, ${colWidths.sales_cost || 110}px)` }} />}
              {visibleCols.total_sales_cost && <col style={{ width: `var(--rmt-w-total_sales_cost, ${colWidths.total_sales_cost || 130}px)` }} />}
              {visibleCols.profit && <col style={{ width: `var(--rmt-w-profit, ${colWidths.profit || 120}px)` }} />}
              {visibleCols.owner && <col style={{ width: `var(--rmt-w-owner, ${colWidths.owner || 120}px)` }} />}
              {visibleCols.contact_number && <col style={{ width: `var(--rmt-w-contact_number, ${colWidths.contact_number || 115}px)` }} />}
              {visibleCols.client_email && <col style={{ width: `var(--rmt-w-client_email, ${colWidths.client_email || 150}px)` }} />}
              {visibleCols.sales_email && <col style={{ width: `var(--rmt-w-sales_email, ${colWidths.sales_email || 150}px)` }} />}
              {visibleCols.reference_id && <col style={{ width: `var(--rmt-w-reference_id, ${colWidths.reference_id || 115}px)` }} />}
              {visibleCols.invoice_number && <col style={{ width: `var(--rmt-w-invoice_number, ${colWidths.invoice_number || 115}px)` }} />}
              {visibleCols.timeline && <col style={{ width: `var(--rmt-w-timeline, ${colWidths.timeline || 95}px)` }} />}
              {visibleCols.renewed && <col style={{ width: `var(--rmt-w-renewed, ${colWidths.renewed || 145}px)` }} />}
              {visibleCols.invoice && <col style={{ width: `var(--rmt-w-invoice, ${colWidths.invoice || 80}px)` }} />}
              {visibleCols.payment && <col style={{ width: `var(--rmt-w-payment, ${colWidths.payment || 80}px)` }} />}
              {visibleCols.actions && <col style={{ width: `var(--rmt-w-actions, ${colWidths.actions || 80}px)` }} />}
              {isAdmin && visibleCols.approvals && <col style={{ width: `var(--rmt-w-approvals, ${colWidths.approvals || 90}px)` }} />}
              {visibleCols.bal && <col style={{ width: `var(--rmt-w-bal, ${colWidths.bal || 110}px)` }} />}
            </colgroup>
            <thead className="sticky top-0 z-20 backdrop-blur-md bg-slate-100/95 dark:bg-slate-950/95 text-slate-700 dark:text-slate-300 font-semibold border-b border-black/10 dark:border-white/10 shadow-sm">
              <tr>
                <th className="w-8 px-1 py-1.5 text-center sticky top-0 z-20 bg-slate-100/95 dark:bg-slate-950/95 backdrop-blur-md">
                  <input 
                    type="checkbox"
                    checked={renewals.length > 0 && selectedIds.length === renewals.length}
                    ref={el => {
                      if (el) {
                        el.indeterminate = selectedIds.length > 0 && selectedIds.length < renewals.length;
                      }
                    }}
                    onChange={() => {
                      if (selectedIds.length === renewals.length) {
                        setSelectedIds([]);
                      } else {
                        setSelectedIds(renewals.map(r => r.id));
                      }
                    }}
                    className="rounded border-surface-300 text-brand-600 focus:ring-brand-500 cursor-pointer w-3.5 h-3.5"
                  />
                </th>

                {/* Unique ID */}
                {visibleCols.id && (
                  <th 
                    style={{ width: `var(--rmt-w-id, ${colWidths.id || 95}px)`, minWidth: `var(--rmt-w-id, ${colWidths.id || 95}px)` }} 
                    className={`relative px-2 ${isCompact ? 'py-1' : 'py-2'} font-semibold border-r border-surface-200/50 dark:border-surface-700/50 group select-none`}
                  >
                    <div className="flex items-center gap-1 h-5">
                      <button onClick={() => handleSort('unique_id')} className="flex items-center gap-1 hover:text-brand-600 dark:hover:text-brand-400 font-semibold text-[11px] whitespace-nowrap">
                        <span>Unique ID</span>
                        {sortCol === 'unique_id' ? (sortDir === 'asc' ? <ArrowUp className="w-3 h-3 text-brand-600" /> : <ArrowDown className="w-3 h-3 text-brand-600" />) : null}
                      </button>
                    </div>
                    <div onMouseDown={(e) => handleResizeMouseDown('id', e)} onDoubleClick={(e) => handleResizeDoubleClick('id', e)} className="rmt-col-grip" title="Drag to resize · double-click to fit" aria-hidden="true" />
                  </th>
                )}

                {/* Client Info */}
                {visibleCols.client && (
                  <th 
                    style={{ width: `var(--rmt-w-client, ${colWidths.client || 240}px)`, minWidth: `var(--rmt-w-client, ${colWidths.client || 200}px)` }} 
                    className={`relative px-2 ${isCompact ? 'py-1' : 'py-2'} font-semibold border-r border-surface-200/50 dark:border-surface-700/50 group select-none`}
                  >
                    <div className="flex items-center gap-1 h-5">
                      <button onClick={() => handleSort('client_name')} className="flex items-center gap-1 hover:text-brand-600 dark:hover:text-brand-400 font-semibold text-[11px] whitespace-nowrap">
                        <span>Client Info</span>
                        {sortCol === 'client_name' ? (sortDir === 'asc' ? <ArrowUp className="w-3 h-3 text-brand-600" /> : <ArrowDown className="w-3 h-3 text-brand-600" />) : null}
                      </button>
                      <ClientFilterDropdown 
                        value={clientFilter} 
                        onChange={setClientFilter} 
                        clientList={clientList}
                        isOpen={openFilterCol === 'client'} 
                        onToggle={(e) => toggleFilter('client', e)} 
                        filterPos={filterPos} 
                        filterRef={filterRef} 
                        onClose={() => setOpenFilterCol(null)} 
                        setPage={setPage} 
                      />
                    </div>
                    <div onMouseDown={(e) => handleResizeMouseDown('client', e)} onDoubleClick={(e) => handleResizeDoubleClick('client', e)} className="rmt-col-grip" title="Drag to resize · double-click to fit" aria-hidden="true" />
                  </th>
                )}

                {/* Service */}
                {visibleCols.service && (
                  <th 
                    style={{ width: `var(--rmt-w-service, ${colWidths.service || 120}px)`, minWidth: `var(--rmt-w-service, ${colWidths.service || 120}px)` }} 
                    className={`relative px-2 ${isCompact ? 'py-1' : 'py-2'} font-semibold border-r border-surface-200/50 dark:border-surface-700/50 group select-none`}
                  >
                    <div className="flex items-center gap-1 h-5">
                      <button onClick={() => handleSort('service')} className="flex items-center gap-1 hover:text-brand-600 dark:hover:text-brand-400 font-semibold text-[11px] whitespace-nowrap">
                        <span>Service</span>
                        {sortCol === 'service' ? (sortDir === 'asc' ? <ArrowUp className="w-3 h-3 text-brand-600" /> : <ArrowDown className="w-3 h-3 text-brand-600" />) : null}
                      </button>
                      <FilterDropdown 
                        col="service" 
                        value={serviceFilter} 
                        onChange={setServiceFilter} 
                        options={SERVICE_OPTIONS} 
                        isOpen={openFilterCol === 'service'} 
                        onToggle={(e) => toggleFilter('service', e)} 
                        filterPos={filterPos} 
                        filterRef={filterRef} 
                        onClose={() => setOpenFilterCol(null)} 
                        setPage={setPage} 
                        title="Services"
                      />
                    </div>
                    <div onMouseDown={(e) => handleResizeMouseDown('service', e)} onDoubleClick={(e) => handleResizeDoubleClick('service', e)} className="rmt-col-grip" title="Drag to resize · double-click to fit" aria-hidden="true" />
                  </th>
                )}

                {/* Quotation Number */}
                {visibleCols.quotation && (
                  <th 
                    style={{ width: `var(--rmt-w-quotation, ${colWidths.quotation || 130}px)`, minWidth: `var(--rmt-w-quotation, ${colWidths.quotation || 130}px)` }} 
                    className={`relative px-2 ${isCompact ? 'py-1' : 'py-2'} font-semibold border-r border-surface-200/50 dark:border-surface-700/50 group select-none`}
                  >
                    <div className="flex items-center gap-1 h-5">
                      <button onClick={() => handleSort('quotation_number')} className="flex items-center gap-1 hover:text-brand-600 dark:hover:text-brand-400 font-semibold text-[11px] whitespace-nowrap">
                        <span>Quotation No.</span>
                        {sortCol === 'quotation_number' ? (sortDir === 'asc' ? <ArrowUp className="w-3 h-3 text-brand-600" /> : <ArrowDown className="w-3 h-3 text-brand-600" />) : null}
                      </button>
                    </div>
                    <div onMouseDown={(e) => handleResizeMouseDown('quotation', e)} onDoubleClick={(e) => handleResizeDoubleClick('quotation', e)} className="rmt-col-grip" title="Drag to resize · double-click to fit" aria-hidden="true" />
                  </th>
                )}

                {/* Renewal Date */}
                {visibleCols.date && (
                  <th 
                    style={{ width: `var(--rmt-w-date, ${colWidths.date || 130}px)`, minWidth: `var(--rmt-w-date, ${colWidths.date || 130}px)` }} 
                    className={`relative px-2 ${isCompact ? 'py-1' : 'py-2'} font-semibold border-r border-surface-200/50 dark:border-surface-700/50 group select-none`}
                  >
                    <div className="flex items-center gap-1 h-5">
                      <button onClick={() => handleSort('renewal_date')} className="flex items-center gap-1 hover:text-brand-600 dark:hover:text-brand-400 font-semibold text-[11px] whitespace-nowrap">
                        <span>Renewal Date</span>
                        {sortCol === 'renewal_date' ? (sortDir === 'asc' ? <ArrowUp className="w-3 h-3 text-brand-600" /> : <ArrowDown className="w-3 h-3 text-brand-600" />) : null}
                      </button>
                      <FilterDropdown 
                        col="date" 
                        value={dateRangeFilter} 
                        onChange={setDateRangeFilter} 
                        options={DATE_OPTIONS} 
                        isOpen={openFilterCol === 'date'} 
                        onToggle={(e) => toggleFilter('date', e)} 
                        filterPos={filterPos} 
                        filterRef={filterRef} 
                        onClose={() => setOpenFilterCol(null)} 
                        setPage={setPage} 
                        title="Dates"
                      />
                    </div>
                    <div onMouseDown={(e) => handleResizeMouseDown('date', e)} onDoubleClick={(e) => handleResizeDoubleClick('date', e)} className="rmt-col-grip" title="Drag to resize · double-click to fit" aria-hidden="true" />
                  </th>
                )}

                {/* Value */}
                {visibleCols.value && (
                  <th 
                    style={{ width: `var(--rmt-w-value, ${colWidths.value || 100}px)`, minWidth: `var(--rmt-w-value, ${colWidths.value || 100}px)` }} 
                    className={`relative px-2 ${isCompact ? 'py-1' : 'py-2'} font-semibold border-r border-surface-200/50 dark:border-surface-700/50 group select-none`}
                  >
                    <div className="flex items-center gap-1 h-5">
                      <button onClick={() => handleSort('value')} className="flex items-center gap-1 hover:text-brand-600 dark:hover:text-brand-400 font-semibold text-[11px] whitespace-nowrap">
                        <span>Value</span>
                        {sortCol === 'value' ? (sortDir === 'asc' ? <ArrowUp className="w-3 h-3 text-brand-600" /> : <ArrowDown className="w-3 h-3 text-brand-600" />) : null}
                      </button>
                      <FilterDropdown 
                        col="value" 
                        value={valueFilter} 
                        onChange={setValueFilter} 
                        options={VALUE_OPTIONS} 
                        isOpen={openFilterCol === 'value'} 
                        onToggle={(e) => toggleFilter('value', e)} 
                        filterPos={filterPos} 
                        filterRef={filterRef} 
                        onClose={() => setOpenFilterCol(null)} 
                        setPage={setPage} 
                        title="Values"
                      />
                    </div>
                    <div onMouseDown={(e) => handleResizeMouseDown('value', e)} onDoubleClick={(e) => handleResizeDoubleClick('value', e)} className="rmt-col-grip" title="Drag to resize · double-click to fit" aria-hidden="true" />
                  </th>
                )}

                {/* Status */}
                {visibleCols.status && (
                  <th 
                    style={{ width: `var(--rmt-w-status, ${colWidths.status || 100}px)`, minWidth: `var(--rmt-w-status, ${colWidths.status || 100}px)` }} 
                    className={`relative px-2 ${isCompact ? 'py-1' : 'py-2'} font-semibold text-center border-r border-surface-200/50 dark:border-surface-700/50 group select-none`}
                  >
                    <div className="flex items-center justify-center gap-1 h-5">
                      <button onClick={() => handleSort('status')} className="flex items-center gap-1 hover:text-brand-600 dark:hover:text-brand-400 font-semibold text-[11px] whitespace-nowrap">
                        <span>Status</span>
                        {sortCol === 'status' ? (sortDir === 'asc' ? <ArrowUp className="w-3 h-3 text-brand-600" /> : <ArrowDown className="w-3 h-3 text-brand-600" />) : null}
                      </button>
                      <FilterDropdown 
                        col="status" 
                        value={statusColFilter} 
                        onChange={setStatusColFilter} 
                        options={STATUS_COL_OPTIONS} 
                        isOpen={openFilterCol === 'status'} 
                        onToggle={(e) => toggleFilter('status', e)} 
                        filterPos={filterPos} 
                        filterRef={filterRef} 
                        onClose={() => setOpenFilterCol(null)} 
                        setPage={setPage} 
                        title="Statuses"
                      />
                    </div>
                    <div onMouseDown={(e) => handleResizeMouseDown('status', e)} onDoubleClick={(e) => handleResizeDoubleClick('status', e)} className="rmt-col-grip" title="Drag to resize · double-click to fit" aria-hidden="true" />
                  </th>
                )}

                {/* Product */}
                {visibleCols.product && (
                  <th 
                    style={{ width: `var(--rmt-w-product, ${colWidths.product || 170}px)`, minWidth: `var(--rmt-w-product, ${colWidths.product || 170}px)` }} 
                    className={`relative px-2 ${isCompact ? 'py-1' : 'py-2'} font-semibold border-r border-surface-200/50 dark:border-surface-700/50 group select-none`}
                  >
                    <div className="flex items-center gap-1 h-5">
                      <button onClick={() => handleSort('product')} className="flex items-center gap-1 hover:text-brand-600 dark:hover:text-brand-400 font-semibold text-[11px] whitespace-nowrap">
                        <span>Product</span>
                        {sortCol === 'product' ? (sortDir === 'asc' ? <ArrowUp className="w-3 h-3 text-brand-600" /> : <ArrowDown className="w-3 h-3 text-brand-600" />) : null}
                      </button>
                    </div>
                    <div onMouseDown={(e) => handleResizeMouseDown('product', e)} onDoubleClick={(e) => handleResizeDoubleClick('product', e)} className="rmt-col-grip" title="Drag to resize · double-click to fit" aria-hidden="true" />
                  </th>
                )}

                {/* Quantity */}
                {visibleCols.quantity && (
                  <th 
                    style={{ width: `var(--rmt-w-quantity, ${colWidths.quantity || 75}px)`, minWidth: `var(--rmt-w-quantity, ${colWidths.quantity || 75}px)` }} 
                    className={`relative px-2 ${isCompact ? 'py-1' : 'py-2'} font-semibold text-center border-r border-surface-200/50 dark:border-surface-700/50 group select-none`}
                  >
                    <div className="flex items-center justify-center gap-1 h-5">
                      <button onClick={() => handleSort('quantity')} className="flex items-center gap-1 hover:text-brand-600 dark:hover:text-brand-400 font-semibold text-[11px] whitespace-nowrap">
                        <span>Qty</span>
                        {sortCol === 'quantity' ? (sortDir === 'asc' ? <ArrowUp className="w-3 h-3 text-brand-600" /> : <ArrowDown className="w-3 h-3 text-brand-600" />) : null}
                      </button>
                    </div>
                    <div onMouseDown={(e) => handleResizeMouseDown('quantity', e)} onDoubleClick={(e) => handleResizeDoubleClick('quantity', e)} className="rmt-col-grip" title="Drag to resize · double-click to fit" aria-hidden="true" />
                  </th>
                )}

                {/* Vendor */}
                {visibleCols.vendor && (
                  <th 
                    style={{ width: `var(--rmt-w-vendor, ${colWidths.vendor || 140}px)`, minWidth: `var(--rmt-w-vendor, ${colWidths.vendor || 140}px)` }} 
                    className={`relative px-2 ${isCompact ? 'py-1' : 'py-2'} font-semibold border-r border-surface-200/50 dark:border-surface-700/50 group select-none`}
                  >
                    <div className="flex items-center gap-1 h-5">
                      <button onClick={() => handleSort('vendor')} className="flex items-center gap-1 hover:text-brand-600 dark:hover:text-brand-400 font-semibold text-[11px] whitespace-nowrap">
                        <span>Vendor</span>
                        {sortCol === 'vendor' ? (sortDir === 'asc' ? <ArrowUp className="w-3 h-3 text-brand-600" /> : <ArrowDown className="w-3 h-3 text-brand-600" />) : null}
                      </button>
                      <FilterDropdown 
                        col="vendor" 
                        value={vendorFilter} 
                        onChange={setVendorFilter} 
                        options={vendorOptions} 
                        isOpen={openFilterCol === 'vendor'} 
                        onToggle={(e) => toggleFilter('vendor', e)} 
                        filterPos={filterPos} 
                        filterRef={filterRef} 
                        onClose={() => setOpenFilterCol(null)} 
                        setPage={setPage} 
                        title="Vendors"
                      />
                    </div>
                    <div onMouseDown={(e) => handleResizeMouseDown('vendor', e)} onDoubleClick={(e) => handleResizeDoubleClick('vendor', e)} className="rmt-col-grip" title="Drag to resize · double-click to fit" aria-hidden="true" />
                  </th>
                )}

                {/* Description */}
                {visibleCols.description && (
                  <th 
                    style={{ width: `var(--rmt-w-description, ${colWidths.description || 150}px)`, minWidth: `var(--rmt-w-description, ${colWidths.description || 150}px)` }} 
                    className={`relative px-2 ${isCompact ? 'py-1' : 'py-2'} font-semibold border-r border-surface-200/50 dark:border-surface-700/50 group select-none`}
                  >
                    <div className="flex items-center gap-1 h-5">
                      <button onClick={() => handleSort('description')} className="flex items-center gap-1 hover:text-brand-600 dark:hover:text-brand-400 font-semibold text-[11px] whitespace-nowrap">
                        <span>Description</span>
                        {sortCol === 'description' ? (sortDir === 'asc' ? <ArrowUp className="w-3 h-3 text-brand-600" /> : <ArrowDown className="w-3 h-3 text-brand-600" />) : null}
                      </button>
                    </div>
                    <div onMouseDown={(e) => handleResizeMouseDown('description', e)} onDoubleClick={(e) => handleResizeDoubleClick('description', e)} className="rmt-col-grip" title="Drag to resize · double-click to fit" aria-hidden="true" />
                  </th>
                )}

                {/* Entity */}
                {visibleCols.entity && (
                  <th 
                    style={{ width: `var(--rmt-w-entity, ${colWidths.entity || 90}px)`, minWidth: `var(--rmt-w-entity, ${colWidths.entity || 90}px)` }} 
                    className={`relative px-2 ${isCompact ? 'py-1' : 'py-2'} font-semibold text-center border-r border-surface-200/50 dark:border-surface-700/50 group select-none`}
                  >
                    <div className="flex items-center justify-center gap-1 h-5">
                      <button onClick={() => handleSort('entity')} className="flex items-center gap-1 hover:text-brand-600 dark:hover:text-brand-400 font-semibold text-[11px] whitespace-nowrap">
                        <span>Entity</span>
                        {sortCol === 'entity' ? (sortDir === 'asc' ? <ArrowUp className="w-3 h-3 text-brand-600" /> : <ArrowDown className="w-3 h-3 text-brand-600" />) : null}
                      </button>
                    </div>
                    <div onMouseDown={(e) => handleResizeMouseDown('entity', e)} onDoubleClick={(e) => handleResizeDoubleClick('entity', e)} className="rmt-col-grip" title="Drag to resize · double-click to fit" aria-hidden="true" />
                  </th>
                )}

                {/* Plan Period */}
                {visibleCols.plan_period && (
                  <th 
                    style={{ width: `var(--rmt-w-plan_period, ${colWidths.plan_period || 115}px)`, minWidth: `var(--rmt-w-plan_period, ${colWidths.plan_period || 115}px)` }} 
                    className={`relative px-2 ${isCompact ? 'py-1' : 'py-2'} font-semibold border-r border-surface-200/50 dark:border-surface-700/50 group select-none`}
                  >
                    <div className="flex items-center gap-1 h-5">
                      <button onClick={() => handleSort('plan_period')} className="flex items-center gap-1 hover:text-brand-600 dark:hover:text-brand-400 font-semibold text-[11px] whitespace-nowrap">
                        <span>Plan Period</span>
                        {sortCol === 'plan_period' ? (sortDir === 'asc' ? <ArrowUp className="w-3 h-3 text-brand-600" /> : <ArrowDown className="w-3 h-3 text-brand-600" />) : null}
                      </button>
                    </div>
                    <div onMouseDown={(e) => handleResizeMouseDown('plan_period', e)} onDoubleClick={(e) => handleResizeDoubleClick('plan_period', e)} className="rmt-col-grip" title="Drag to resize · double-click to fit" aria-hidden="true" />
                  </th>
                )}

                {/* Purchase Cost */}
                {visibleCols.purchase_cost && (
                  <th 
                    style={{ width: `var(--rmt-w-purchase_cost, ${colWidths.purchase_cost || 110}px)`, minWidth: `var(--rmt-w-purchase_cost, ${colWidths.purchase_cost || 110}px)` }} 
                    className={`relative px-2 ${isCompact ? 'py-1' : 'py-2'} font-semibold text-right border-r border-surface-200/50 dark:border-surface-700/50 group select-none`}
                  >
                    <div className="flex items-center justify-end gap-1 h-5">
                      <button onClick={() => handleSort('purchase_cost')} className="flex items-center gap-1 hover:text-brand-600 dark:hover:text-brand-400 font-semibold text-[11px] whitespace-nowrap">
                        <span>Purchase Cost</span>
                        {sortCol === 'purchase_cost' ? (sortDir === 'asc' ? <ArrowUp className="w-3 h-3 text-brand-600" /> : <ArrowDown className="w-3 h-3 text-brand-600" />) : null}
                      </button>
                    </div>
                    <div onMouseDown={(e) => handleResizeMouseDown('purchase_cost', e)} onDoubleClick={(e) => handleResizeDoubleClick('purchase_cost', e)} className="rmt-col-grip" title="Drag to resize · double-click to fit" aria-hidden="true" />
                  </th>
                )}

                {/* Total Purchase Cost */}
                {visibleCols.total_purchase_cost && (
                  <th 
                    style={{ width: `var(--rmt-w-total_purchase_cost, ${colWidths.total_purchase_cost || 130}px)`, minWidth: `var(--rmt-w-total_purchase_cost, ${colWidths.total_purchase_cost || 130}px)` }} 
                    className={`relative px-2 ${isCompact ? 'py-1' : 'py-2'} font-semibold text-right border-r border-surface-200/50 dark:border-surface-700/50 group select-none`}
                  >
                    <div className="flex items-center justify-end gap-1 h-5">
                      <button onClick={() => handleSort('total_purchase_cost')} className="flex items-center gap-1 hover:text-brand-600 dark:hover:text-brand-400 font-semibold text-[11px] whitespace-nowrap">
                        <span>Total Purchase Cost</span>
                        {sortCol === 'total_purchase_cost' ? (sortDir === 'asc' ? <ArrowUp className="w-3 h-3 text-brand-600" /> : <ArrowDown className="w-3 h-3 text-brand-600" />) : null}
                      </button>
                    </div>
                    <div onMouseDown={(e) => handleResizeMouseDown('total_purchase_cost', e)} onDoubleClick={(e) => handleResizeDoubleClick('total_purchase_cost', e)} className="rmt-col-grip" title="Drag to resize · double-click to fit" aria-hidden="true" />
                  </th>
                )}

                {/* Sales Cost */}
                {visibleCols.sales_cost && (
                  <th 
                    style={{ width: `var(--rmt-w-sales_cost, ${colWidths.sales_cost || 110}px)`, minWidth: `var(--rmt-w-sales_cost, ${colWidths.sales_cost || 110}px)` }} 
                    className={`relative px-2 ${isCompact ? 'py-1' : 'py-2'} font-semibold text-right border-r border-surface-200/50 dark:border-surface-700/50 group select-none`}
                  >
                    <div className="flex items-center justify-end gap-1 h-5">
                      <button onClick={() => handleSort('sales_cost')} className="flex items-center gap-1 hover:text-brand-600 dark:hover:text-brand-400 font-semibold text-[11px] whitespace-nowrap">
                        <span>Sales Cost</span>
                        {sortCol === 'sales_cost' ? (sortDir === 'asc' ? <ArrowUp className="w-3 h-3 text-brand-600" /> : <ArrowDown className="w-3 h-3 text-brand-600" />) : null}
                      </button>
                    </div>
                    <div onMouseDown={(e) => handleResizeMouseDown('sales_cost', e)} onDoubleClick={(e) => handleResizeDoubleClick('sales_cost', e)} className="rmt-col-grip" title="Drag to resize · double-click to fit" aria-hidden="true" />
                  </th>
                )}

                {/* Total Sales Cost */}
                {visibleCols.total_sales_cost && (
                  <th 
                    style={{ width: `var(--rmt-w-total_sales_cost, ${colWidths.total_sales_cost || 130}px)`, minWidth: `var(--rmt-w-total_sales_cost, ${colWidths.total_sales_cost || 130}px)` }} 
                    className={`relative px-2 ${isCompact ? 'py-1' : 'py-2'} font-semibold text-right border-r border-surface-200/50 dark:border-surface-700/50 group select-none`}
                  >
                    <div className="flex items-center justify-end gap-1 h-5">
                      <button onClick={() => handleSort('total_sales_cost')} className="flex items-center gap-1 hover:text-brand-600 dark:hover:text-brand-400 font-semibold text-[11px] whitespace-nowrap">
                        <span>Total Sales Cost</span>
                        {sortCol === 'total_sales_cost' ? (sortDir === 'asc' ? <ArrowUp className="w-3 h-3 text-brand-600" /> : <ArrowDown className="w-3 h-3 text-brand-600" />) : null}
                      </button>
                    </div>
                    <div onMouseDown={(e) => handleResizeMouseDown('total_sales_cost', e)} onDoubleClick={(e) => handleResizeDoubleClick('total_sales_cost', e)} className="rmt-col-grip" title="Drag to resize · double-click to fit" aria-hidden="true" />
                  </th>
                )}

                {/* Estimated Profit */}
                {visibleCols.profit && (
                  <th 
                    style={{ width: `var(--rmt-w-profit, ${colWidths.profit || 120}px)`, minWidth: `var(--rmt-w-profit, ${colWidths.profit || 120}px)` }} 
                    className={`relative px-2 ${isCompact ? 'py-1' : 'py-2'} font-semibold text-right border-r border-surface-200/50 dark:border-surface-700/50 group select-none`}
                  >
                    <div className="flex items-center justify-end gap-1 h-5">
                      <button onClick={() => handleSort('profit')} className="flex items-center gap-1 hover:text-brand-600 dark:hover:text-brand-400 font-semibold text-[11px] whitespace-nowrap">
                        <span>Estimated Profit</span>
                        {sortCol === 'profit' ? (sortDir === 'asc' ? <ArrowUp className="w-3 h-3 text-brand-600" /> : <ArrowDown className="w-3 h-3 text-brand-600" />) : null}
                      </button>
                    </div>
                    <div onMouseDown={(e) => handleResizeMouseDown('profit', e)} onDoubleClick={(e) => handleResizeDoubleClick('profit', e)} className="rmt-col-grip" title="Drag to resize · double-click to fit" aria-hidden="true" />
                  </th>
                )}

                {/* Contact Person */}
                {visibleCols.owner && (
                  <th 
                    style={{ width: `var(--rmt-w-owner, ${colWidths.owner || 120}px)`, minWidth: `var(--rmt-w-owner, ${colWidths.owner || 120}px)` }} 
                    className={`relative px-2 ${isCompact ? 'py-1' : 'py-2'} font-semibold border-r border-surface-200/50 dark:border-surface-700/50 group select-none`}
                  >
                    <div className="flex items-center gap-1 h-5">
                      <button onClick={() => handleSort('owner')} className="flex items-center gap-1 hover:text-brand-600 dark:hover:text-brand-400 font-semibold text-[11px] whitespace-nowrap">
                        <span>Contact Person</span>
                        {sortCol === 'owner' ? (sortDir === 'asc' ? <ArrowUp className="w-3 h-3 text-brand-600" /> : <ArrowDown className="w-3 h-3 text-brand-600" />) : null}
                      </button>
                    </div>
                    <div onMouseDown={(e) => handleResizeMouseDown('owner', e)} onDoubleClick={(e) => handleResizeDoubleClick('owner', e)} className="rmt-col-grip" title="Drag to resize · double-click to fit" aria-hidden="true" />
                  </th>
                )}

                {/* Phone */}
                {visibleCols.contact_number && (
                  <th 
                    style={{ width: `var(--rmt-w-contact_number, ${colWidths.contact_number || 115}px)`, minWidth: `var(--rmt-w-contact_number, ${colWidths.contact_number || 115}px)` }} 
                    className={`relative px-2 ${isCompact ? 'py-1' : 'py-2'} font-semibold border-r border-surface-200/50 dark:border-surface-700/50 group select-none`}
                  >
                    <div className="flex items-center gap-1 h-5">
                      <button onClick={() => handleSort('contact_number')} className="flex items-center gap-1 hover:text-brand-600 dark:hover:text-brand-400 font-semibold text-[11px] whitespace-nowrap">
                        <span>Phone</span>
                        {sortCol === 'contact_number' ? (sortDir === 'asc' ? <ArrowUp className="w-3 h-3 text-brand-600" /> : <ArrowDown className="w-3 h-3 text-brand-600" />) : null}
                      </button>
                    </div>
                    <div onMouseDown={(e) => handleResizeMouseDown('contact_number', e)} onDoubleClick={(e) => handleResizeDoubleClick('contact_number', e)} className="rmt-col-grip" title="Drag to resize · double-click to fit" aria-hidden="true" />
                  </th>
                )}

                {/* Client Email */}
                {visibleCols.client_email && (
                  <th 
                    style={{ width: `var(--rmt-w-client_email, ${colWidths.client_email || 150}px)`, minWidth: `var(--rmt-w-client_email, ${colWidths.client_email || 150}px)` }} 
                    className={`relative px-2 ${isCompact ? 'py-1' : 'py-2'} font-semibold border-r border-surface-200/50 dark:border-surface-700/50 group select-none`}
                  >
                    <div className="flex items-center gap-1 h-5">
                      <button onClick={() => handleSort('client_email')} className="flex items-center gap-1 hover:text-brand-600 dark:hover:text-brand-400 font-semibold text-[11px] whitespace-nowrap">
                        <span>Client Email</span>
                        {sortCol === 'client_email' ? (sortDir === 'asc' ? <ArrowUp className="w-3 h-3 text-brand-600" /> : <ArrowDown className="w-3 h-3 text-brand-600" />) : null}
                      </button>
                    </div>
                    <div onMouseDown={(e) => handleResizeMouseDown('client_email', e)} onDoubleClick={(e) => handleResizeDoubleClick('client_email', e)} className="rmt-col-grip" title="Drag to resize · double-click to fit" aria-hidden="true" />
                  </th>
                )}

                {/* Secondary Email */}
                {visibleCols.sales_email && (
                  <th 
                    style={{ width: `var(--rmt-w-sales_email, ${colWidths.sales_email || 150}px)`, minWidth: `var(--rmt-w-sales_email, ${colWidths.sales_email || 150}px)` }} 
                    className={`relative px-2 ${isCompact ? 'py-1' : 'py-2'} font-semibold border-r border-surface-200/50 dark:border-surface-700/50 group select-none`}
                  >
                    <div className="flex items-center gap-1 h-5">
                      <button onClick={() => handleSort('sales_email')} className="flex items-center gap-1 hover:text-brand-600 dark:hover:text-brand-400 font-semibold text-[11px] whitespace-nowrap">
                        <span>Secondary Email</span>
                        {sortCol === 'sales_email' ? (sortDir === 'asc' ? <ArrowUp className="w-3 h-3 text-brand-600" /> : <ArrowDown className="w-3 h-3 text-brand-600" />) : null}
                      </button>
                    </div>
                    <div onMouseDown={(e) => handleResizeMouseDown('sales_email', e)} onDoubleClick={(e) => handleResizeDoubleClick('sales_email', e)} className="rmt-col-grip" title="Drag to resize · double-click to fit" aria-hidden="true" />
                  </th>
                )}

                {/* Reference ID */}
                {visibleCols.reference_id && (
                  <th 
                    style={{ width: `var(--rmt-w-reference_id, ${colWidths.reference_id || 115}px)`, minWidth: `var(--rmt-w-reference_id, ${colWidths.reference_id || 115}px)` }} 
                    className={`relative px-2 ${isCompact ? 'py-1' : 'py-2'} font-semibold border-r border-surface-200/50 dark:border-surface-700/50 group select-none`}
                  >
                    <div className="flex items-center gap-1 h-5">
                      <button onClick={() => handleSort('reference_id')} className="flex items-center gap-1 hover:text-brand-600 dark:hover:text-brand-400 font-semibold text-[11px] whitespace-nowrap">
                        <span>Reference ID</span>
                        {sortCol === 'reference_id' ? (sortDir === 'asc' ? <ArrowUp className="w-3 h-3 text-brand-600" /> : <ArrowDown className="w-3 h-3 text-brand-600" />) : null}
                      </button>
                    </div>
                    <div onMouseDown={(e) => handleResizeMouseDown('reference_id', e)} onDoubleClick={(e) => handleResizeDoubleClick('reference_id', e)} className="rmt-col-grip" title="Drag to resize · double-click to fit" aria-hidden="true" />
                  </th>
                )}

                {/* Invoice No */}
                {visibleCols.invoice_number && (
                  <th 
                    style={{ width: `var(--rmt-w-invoice_number, ${colWidths.invoice_number || 115}px)`, minWidth: `var(--rmt-w-invoice_number, ${colWidths.invoice_number || 115}px)` }} 
                    className={`relative px-2 ${isCompact ? 'py-1' : 'py-2'} font-semibold border-r border-surface-200/50 dark:border-surface-700/50 group select-none`}
                  >
                    <div className="flex items-center gap-1 h-5">
                      <button onClick={() => handleSort('invoice_number')} className="flex items-center gap-1 hover:text-brand-600 dark:hover:text-brand-400 font-semibold text-[11px] whitespace-nowrap">
                        <span>Invoice No.</span>
                        {sortCol === 'invoice_number' ? (sortDir === 'asc' ? <ArrowUp className="w-3 h-3 text-brand-600" /> : <ArrowDown className="w-3 h-3 text-brand-600" />) : null}
                      </button>
                    </div>
                    <div onMouseDown={(e) => handleResizeMouseDown('invoice_number', e)} onDoubleClick={(e) => handleResizeDoubleClick('invoice_number', e)} className="rmt-col-grip" title="Drag to resize · double-click to fit" aria-hidden="true" />
                  </th>
                )}

                {/* Timeline */}
                {visibleCols.timeline && (
                  <th 
                    style={{ width: `var(--rmt-w-timeline, ${colWidths.timeline || 100}px)`, minWidth: `var(--rmt-w-timeline, ${colWidths.timeline || 100}px)` }} 
                    className={`relative px-2 ${isCompact ? 'py-1' : 'py-2'} font-semibold text-center border-r border-surface-200/50 dark:border-surface-700/50 select-none`}
                  >
                    <div className="flex items-center justify-center h-5 whitespace-nowrap">Timeline</div>
                    <div onMouseDown={(e) => handleResizeMouseDown('timeline', e)} onDoubleClick={(e) => handleResizeDoubleClick('timeline', e)} className="rmt-col-grip" title="Drag to resize · double-click to fit" aria-hidden="true" />
                  </th>
                )}

                {/* Confirmation / Renewed */}
                {visibleCols.renewed && (
                  <th 
                    style={{ width: `var(--rmt-w-renewed, ${colWidths.renewed || 155}px)`, minWidth: `var(--rmt-w-renewed, ${colWidths.renewed || 155}px)` }} 
                    className={`relative px-2 ${isCompact ? 'py-1' : 'py-2'} font-semibold text-center border-r border-surface-200/50 dark:border-surface-700/50 group select-none`}
                  >
                    <div className="flex items-center justify-center gap-1 h-5">
                      <button onClick={() => handleSort('renewal_confirmation')} className="flex items-center gap-1 hover:text-brand-600 dark:hover:text-brand-400 font-semibold text-[11px] whitespace-nowrap">
                        <span>Confirmation</span>
                        {sortCol === 'renewal_confirmation' ? (sortDir === 'asc' ? <ArrowUp className="w-3 h-3 text-brand-600" /> : <ArrowDown className="w-3 h-3 text-brand-600" />) : null}
                      </button>
                      <FilterDropdown 
                        col="renewed" 
                        value={renewedFilter} 
                        onChange={setRenewedFilter} 
                        options={RENEWED_OPTIONS} 
                        isOpen={openFilterCol === 'renewed'} 
                        onToggle={(e) => toggleFilter('renewed', e)} 
                        filterPos={filterPos} 
                        filterRef={filterRef} 
                        onClose={() => setOpenFilterCol(null)} 
                        setPage={setPage} 
                        title="Confirmations"
                      />
                    </div>
                    <div onMouseDown={(e) => handleResizeMouseDown('renewed', e)} onDoubleClick={(e) => handleResizeDoubleClick('renewed', e)} className="rmt-col-grip" title="Drag to resize · double-click to fit" aria-hidden="true" />
                  </th>
                )}

                {/* Invoice */}
                {visibleCols.invoice && (
                  <th 
                    style={{ width: `var(--rmt-w-invoice, ${colWidths.invoice || 95}px)`, minWidth: `var(--rmt-w-invoice, ${colWidths.invoice || 95}px)` }} 
                    className={`relative px-2 ${isCompact ? 'py-1' : 'py-2'} font-semibold text-center border-r border-surface-200/50 dark:border-surface-700/50 group select-none`}
                  >
                    <div className="flex items-center justify-center gap-1 h-5">
                      <button onClick={() => handleSort('invoice_status')} className="flex items-center gap-1 hover:text-brand-600 dark:hover:text-brand-400 font-semibold text-[11px] whitespace-nowrap">
                        <span>Invoice</span>
                        {sortCol === 'invoice_status' ? (sortDir === 'asc' ? <ArrowUp className="w-3 h-3 text-brand-600" /> : <ArrowDown className="w-3 h-3 text-brand-600" />) : null}
                      </button>
                      <FilterDropdown 
                        col="invoice" 
                        value={invoiceFilter} 
                        onChange={setInvoiceFilter} 
                        options={INVOICE_OPTIONS} 
                        isOpen={openFilterCol === 'invoice'} 
                        onToggle={(e) => toggleFilter('invoice', e)} 
                        filterPos={filterPos} 
                        filterRef={filterRef} 
                        onClose={() => setOpenFilterCol(null)} 
                        setPage={setPage} 
                        title="Invoices"
                      />
                    </div>
                    <div onMouseDown={(e) => handleResizeMouseDown('invoice', e)} onDoubleClick={(e) => handleResizeDoubleClick('invoice', e)} className="rmt-col-grip" title="Drag to resize · double-click to fit" aria-hidden="true" />
                  </th>
                )}

                {/* Payment */}
                {visibleCols.payment && (
                  <th 
                    style={{ width: `var(--rmt-w-payment, ${colWidths.payment || 95}px)`, minWidth: `var(--rmt-w-payment, ${colWidths.payment || 95}px)` }} 
                    className={`relative px-2 ${isCompact ? 'py-1' : 'py-2'} font-semibold text-center border-r border-surface-200/50 dark:border-surface-700/50 group select-none`}
                  >
                    <div className="flex items-center justify-center gap-1 h-5">
                      <button onClick={() => handleSort('payment_status')} className="flex items-center gap-1 hover:text-brand-600 dark:hover:text-brand-400 font-semibold text-[11px] whitespace-nowrap">
                        <span>Payment</span>
                        {sortCol === 'payment_status' ? (sortDir === 'asc' ? <ArrowUp className="w-3 h-3 text-brand-600" /> : <ArrowDown className="w-3 h-3 text-brand-600" />) : null}
                      </button>
                      <FilterDropdown 
                        col="payment" 
                        value={paymentFilter} 
                        onChange={setPaymentFilter} 
                        options={PAYMENT_OPTIONS} 
                        isOpen={openFilterCol === 'payment'} 
                        onToggle={(e) => toggleFilter('payment', e)} 
                        filterPos={filterPos} 
                        filterRef={filterRef} 
                        onClose={() => setOpenFilterCol(null)} 
                        setPage={setPage} 
                        title="Payments"
                      />
                    </div>
                    <div onMouseDown={(e) => handleResizeMouseDown('payment', e)} onDoubleClick={(e) => handleResizeDoubleClick('payment', e)} className="rmt-col-grip" title="Drag to resize · double-click to fit" aria-hidden="true" />
                  </th>
                )}

                {/* Actions */}
                {visibleCols.actions && (
                  <th 
                    style={{ width: `var(--rmt-w-actions, ${colWidths.actions || 85}px)`, minWidth: `var(--rmt-w-actions, ${colWidths.actions || 85}px)` }} 
                    className={`relative px-2 ${isCompact ? 'py-1' : 'py-2'} font-semibold text-center border-r border-surface-200/50 dark:border-surface-700/50 select-none`}
                  >
                    <div className="flex items-center justify-center h-5 whitespace-nowrap">Actions</div>
                    <div onMouseDown={(e) => handleResizeMouseDown('actions', e)} onDoubleClick={(e) => handleResizeDoubleClick('actions', e)} className="rmt-col-grip" title="Drag to resize · double-click to fit" aria-hidden="true" />
                  </th>
                )}

                {/* Approvals (Admin) */}
                {isAdmin && visibleCols.approvals && (
                  <th 
                    style={{ width: `var(--rmt-w-approvals, ${colWidths.approvals || 95}px)`, minWidth: `var(--rmt-w-approvals, ${colWidths.approvals || 95}px)` }} 
                    className={`relative px-2 ${isCompact ? 'py-1' : 'py-2'} font-semibold text-center border-r border-surface-200/50 dark:border-surface-700/50 select-none`}
                  >
                    <div className="flex items-center justify-center h-5 whitespace-nowrap">Approvals</div>
                    <div onMouseDown={(e) => handleResizeMouseDown('approvals', e)} onDoubleClick={(e) => handleResizeDoubleClick('approvals', e)} className="rmt-col-grip" title="Drag to resize · double-click to fit" aria-hidden="true" />
                  </th>
                )}

                {/* Invoice / Bal */}
                {visibleCols.bal && (
                  <th 
                    style={{ width: `var(--rmt-w-bal, ${colWidths.bal || 115}px)`, minWidth: `var(--rmt-w-bal, ${colWidths.bal || 115}px)` }} 
                    className={`relative px-2 ${isCompact ? 'py-1' : 'py-2'} font-semibold text-right select-none`}
                  >
                    <div className="flex items-center justify-end h-5 whitespace-nowrap">Invoice / Bal</div>
                    <div onMouseDown={(e) => handleResizeMouseDown('bal', e)} onDoubleClick={(e) => handleResizeDoubleClick('bal', e)} className="rmt-col-grip" title="Drag to resize · double-click to fit" aria-hidden="true" />
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-200 dark:divide-surface-700" aria-busy={loading || undefined}>
              {loading ? (
                // Skeleton rows that shimmer in a staggered wave until the records arrive
                Array.from({ length: 8 }, (_, r) => (
                  <tr key={`skeleton-${r}`} className="rmt-skeleton-row" style={{ '--i': r }}>
                    {Array.from({ length: totalCols }, (__, c) => (
                      <td key={c} className={`px-2 ${isCompact ? 'py-2' : 'py-3'}`}>
                        {r === 0 && c === 0 && <span className="sr-only" role="status">Loading records...</span>}
                        <span className="rmt-skel" style={{ width: c === 0 ? '14px' : `${40 + ((r * 7 + c * 13) % 50)}%` }} />
                      </td>
                    ))}
                  </tr>
                ))
              ) : loadError || sortedRenewals.length === 0 ? (
                <tr>
                  <td colSpan={totalCols} className="px-6 py-6 text-center">
                    {/* one block for every non-row state: failed load, offline, no access, no matches, or nothing yet */}
                    <div className="sticky left-0 w-[min(100%,calc(100vw-4rem))]">
                      {loadError ? (
                        <ViewState
                          kind={loadError.kind}
                          title={loadError.kind === 'offline' ? 'You’re offline' : loadError.kind === 'no-access' ? 'You don’t have access to these renewals' : 'We couldn’t load the renewals'}
                          description={loadError.kind === 'offline' ? 'Check your connection, then try again.' : loadError.message}
                          actionText={loadError.kind === 'no-access' ? undefined : 'Try again'}
                          onAction={() => fetchRenewals()}
                        />
                      ) : hasActiveFilters ? (
                        <ViewState
                          kind="no-results"
                          title="No renewals match these filters"
                          description="Try another word or remove one of the filters you have set."
                          actionText="Clear filters"
                          onAction={clearAllFilters}
                        />
                      ) : (
                        <ViewState
                          kind="empty"
                          title="No renewals yet"
                          description="Add your first renewal or import a file, and it will appear here with its status and timeline."
                          actionText={(isAdmin || isSales) ? 'Add renewal' : undefined}
                          onAction={() => { setSelectedRenewalToEdit(null); setIsFormOpen(true); }}
                          secondaryText={(isAdmin || isSales) ? 'Import a file' : undefined}
                          onSecondary={() => { setShowSmartImport(true); setSmartImportMinimized(false); }}
                        />
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                sortedRenewals.map((row) => (
                  <RenewalTableRow
                    key={row.id}
                    row={row}
                    visibleCols={visibleCols}
                    isCompact={isCompact}
                    isSelected={selectedIds.includes(row.id)}
                    isAdmin={isAdmin}
                    isSales={isSales}
                    timelineSteps={timelineSteps}
                    onToggleSelect={handleToggleSelectRow}
                    onNavigate={handleNavigateToRenewal}
                    onToggleStopEmail={handleToggleStopEmail}
                    onRenewalConfirmationChange={handleRenewalConfirmation}
                    onInvoiceStatusChange={handleInvoiceStatus}
                    onPaymentStatusChange={handlePaymentStatus}
                    onEdit={handleEditRow}
                    onDelete={handleDelete}
                    onApproveEdit={handleApproveEdit}
                    onOpenQuotation={handleOpenQuotation}
                  />
                ))
              )}
            </tbody>
          </table>
        </div>
        </div>

        {/* Table Footer */}
        <div className="px-6 py-4 border-t border-surface-200 dark:border-surface-700 flex items-center justify-between bg-white dark:bg-surface-800">
          <div className="text-sm text-surface-500 dark:text-surface-400">
            Showing all <span className="font-bold text-surface-900 dark:text-white">{renewals.length}</span> renewals
          </div>
          <div className="text-xs text-surface-400 dark:text-surface-500 font-medium">
            Full List • Scroll to view all records
          </div>
        </div>
      </div>

      {showSmartImport && (
        <SmartImportWizard
          minimized={smartImportMinimized}
          onToggleMinimize={setSmartImportMinimized}
          onClose={() => {
            setShowSmartImport(false);
            setSmartImportMinimized(false);
          }}
          onDone={() => {
            setShowSmartImport(false);
            setSmartImportMinimized(false);
            fetchRenewals();
          }}
        />
      )}

      {isFormOpen && (
        <RenewalForm 
          onClose={() => { setIsFormOpen(false); setSelectedRenewalToEdit(null); }} 
          onSuccess={() => { setIsFormOpen(false); setSelectedRenewalToEdit(null); fetchRenewals(); }} 
          editData={selectedRenewalToEdit}
        />
      )}

      {isRenewModalOpen && selectedRenewal && (
        <RenewActionModal 
          renewal={selectedRenewal}
          onClose={() => { setIsRenewModalOpen(false); setSelectedRenewal(null); }}
          onSuccess={() => { setIsRenewModalOpen(false); setSelectedRenewal(null); fetchRenewals(); }}
        />
      )}


      <InvoiceDetailsModal
        isOpen={isInvoiceModalOpen}
        renewal={selectedInvoiceRenewal}
        onClose={() => { setIsInvoiceModalOpen(false); setSelectedInvoiceRenewal(null); }}
        onSuccess={() => { setIsInvoiceModalOpen(false); setSelectedInvoiceRenewal(null); fetchRenewals(); }}
      />

      {isPaymentModalOpen && selectedPaymentRenewal && createPortal(
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-surface-900/60 backdrop-blur-sm animate-fade-in">
          <div className="bg-white dark:bg-surface-800 rounded-2xl shadow-2xl w-full max-w-md overflow-hidden border border-surface-200 dark:border-surface-700 flex flex-col">
            <div className="px-6 py-4 border-b border-surface-200 dark:border-surface-700 flex justify-between items-center bg-surface-50 dark:bg-surface-900/50">
              <h2 className="text-lg font-bold text-surface-900 dark:text-white">
                Enter Payment Details
              </h2>
              <button 
                onClick={() => { setIsPaymentModalOpen(false); setSelectedPaymentRenewal(null); fetchRenewals(); }}
                className="p-1 rounded-lg text-surface-400 hover:text-surface-600 dark:hover:text-surface-200 hover:bg-surface-100 dark:hover:bg-surface-800 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            
            <div className="p-6 space-y-4 flex-1">
              <div>
                <label className="block text-xs font-semibold text-surface-500 dark:text-surface-400 uppercase tracking-wider mb-1">
                  Client Name
                </label>
                <div className="text-sm font-medium text-surface-900 dark:text-white">
                  {selectedPaymentRenewal.client_name}
                </div>
              </div>
              
              <div>
                <label className="block text-xs font-semibold text-surface-500 dark:text-surface-400 uppercase tracking-wider mb-1">
                  Service
                </label>
                <div className="text-sm font-medium text-surface-950 dark:text-surface-100">
                  {selectedPaymentRenewal.service}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-surface-500 dark:text-surface-400 uppercase tracking-wider mb-1">
                  Payment Received Amount (₹) <span className="text-red-500">*</span>
                </label>
                <input 
                  type="number"
                  placeholder="e.g. 15000"
                  value={paymentAmountInput}
                  onChange={(e) => setPaymentAmountInput(e.target.value)}
                  className="w-full px-3 py-2 border border-surface-300 dark:border-surface-600 rounded-lg bg-transparent text-surface-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500 transition-all text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-surface-500 dark:text-surface-400 uppercase tracking-wider mb-1">
                  Payment Received Date <span className="text-red-500">*</span>
                </label>
                <IndianDateInput 
                  value={paymentDateInput}
                  onChange={(e) => setPaymentDateInput(e.target.value)}
                  className="w-full px-3 py-2 border border-surface-300 dark:border-surface-600 rounded-lg bg-transparent text-surface-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500 transition-all text-sm"
                />
              </div>
            </div>

            <div className="px-6 py-4 bg-surface-50 dark:bg-surface-900/50 border-t border-surface-200 dark:border-surface-700 flex justify-end gap-3">
              <button 
                onClick={() => { setIsPaymentModalOpen(false); setSelectedPaymentRenewal(null); fetchRenewals(); }}
                className="px-4 py-2 text-sm font-semibold text-surface-600 dark:text-surface-300 hover:bg-surface-100 dark:hover:bg-surface-800 rounded-lg transition-colors border border-surface-300 dark:border-surface-700"
              >
                Cancel
              </button>
              <button 
                onClick={submitPaymentDetails}
                className="px-4 py-2 text-sm font-semibold text-white bg-brand-600 hover:bg-brand-700 active:bg-brand-800 rounded-lg transition-all shadow-md shadow-brand-500/10 flex items-center gap-1.5"
              >
                Save Details
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {showRenewConfirmationModal && createPortal(
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-surface-900/60 backdrop-blur-sm animate-fade-in">
          <div className="bg-white dark:bg-surface-800 rounded-2xl shadow-2xl w-full max-w-md overflow-hidden border border-surface-200 dark:border-surface-700 flex flex-col">
            
            <div className="px-6 py-4 border-b border-surface-200 dark:border-surface-700 flex justify-between items-center bg-surface-50 dark:bg-surface-900/50">
              <div>
                <h2 className="text-lg font-bold text-surface-900 dark:text-white">
                  Confirm Renewal
                </h2>
                <p className="text-xs text-surface-500 mt-1">Select a new renewal date for the contract cycle.</p>
              </div>
              <button 
                onClick={() => { setShowRenewConfirmationModal(false); setConfirmRenewalId(null); }} 
                className="p-2 text-surface-400 hover:text-surface-600 rounded-full hover:bg-surface-200 dark:hover:bg-surface-700 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-semibold text-surface-700 dark:text-surface-300 mb-2">
                  new renewal date
                </label>
                <GlassDatePicker 
                  placeholder="DD/MM/YYYY" 
                  required 
                  value={newRenewalDate} 
                  outputFormat="DD/MM/YYYY"
                  onChange={(e, val) => setNewRenewalDate(val !== undefined ? val : e.target.value)} 
                  className="w-full" 
                />
              </div>
              
              <div className="bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-250 dark:border-emerald-900 p-4 rounded-lg">
                <p className="text-xs text-emerald-800 dark:text-emerald-300 leading-relaxed">
                  Selecting a new renewal date will automatically update the record, reset email flags, and start the next automated reminder cycle.
                </p>
              </div>
            </div>

            <div className="px-6 py-4 border-t border-surface-200 dark:border-surface-700 bg-surface-50 dark:bg-surface-900/50 flex justify-end gap-3">
              <button 
                type="button" 
                onClick={() => { setShowRenewConfirmationModal(false); setConfirmRenewalId(null); }} 
                className="px-4 py-2 border border-surface-300 dark:border-surface-700 rounded-lg text-sm text-surface-700 dark:text-surface-300 hover:bg-surface-100 dark:hover:bg-surface-700 transition-colors"
              >
                Cancel
              </button>
              <button 
                type="button" 
                onClick={submitRenewedConfirmation}
                className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-lg text-sm font-semibold transition-colors"
              >
                Confirm Renewal
              </button>
            </div>

          </div>
        </div>,
        document.body
      )}

      {showDeleteModal && createPortal(
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-surface-900/60 backdrop-blur-sm animate-fade-in">
          <div className="bg-white dark:bg-surface-800 rounded-2xl shadow-2xl w-full max-w-md overflow-hidden border border-surface-200 dark:border-surface-700 flex flex-col">
            
            <div className="px-6 py-4 border-b border-surface-200 dark:border-surface-700 flex justify-between items-center bg-surface-50 dark:bg-surface-900/50">
              <div>
                <h2 className="text-lg font-bold text-surface-900 dark:text-white">
                  Move to Trash
                </h2>
                <p className="text-xs text-surface-500 mt-1">Confirm deletion of this renewal.</p>
              </div>
              <button 
                onClick={() => { setShowDeleteModal(false); setDeleteId(null); }} 
                className="p-2 text-surface-400 hover:text-surface-600 rounded-full hover:bg-surface-200 dark:hover:bg-surface-700 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div className="flex items-start gap-3">
                <div className="p-2 bg-red-50 dark:bg-red-950/20 text-red-600 dark:text-red-400 rounded-full">
                  <Trash2 className="w-6 h-6" />
                </div>
                <div>
                  <p className="text-sm text-surface-700 dark:text-surface-300 font-medium">
                    Are you sure you want to delete this renewal?
                  </p>
                  <p className="text-xs text-surface-500 mt-1 leading-relaxed">
                    The deleted record will be moved to the Trash bin. You can restore it later or delete it permanently from there.
                  </p>
                </div>
              </div>
            </div>

            <div className="px-6 py-4 border-t border-surface-200 dark:border-surface-700 bg-surface-50 dark:bg-surface-900/50 flex justify-end gap-3">
              <button 
                type="button" 
                onClick={() => { setShowDeleteModal(false); setDeleteId(null); }} 
                className="px-4 py-2 border border-surface-300 dark:border-surface-700 rounded-lg text-sm text-surface-700 dark:text-surface-300 hover:bg-surface-100 dark:hover:bg-surface-700 transition-colors"
              >
                Cancel
              </button>
              <button 
                type="button" 
                onClick={() => {
                  submitDelete(deleteId);
                  setShowDeleteModal(false);
                  setDeleteId(null);
                }}
                className="bg-red-600 hover:bg-red-700 text-white px-4 py-2 rounded-lg text-sm font-semibold transition-colors"
              >
                Yes, Delete
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {showBatchDeleteModal && createPortal(
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-surface-900/60 backdrop-blur-sm animate-fade-in">
          <div className="bg-white dark:bg-surface-800 rounded-2xl shadow-2xl w-full max-w-md overflow-hidden border border-surface-200 dark:border-surface-700 flex flex-col">
            
            <div className="px-6 py-4 border-b border-surface-200 dark:border-surface-700 flex justify-between items-center bg-surface-50 dark:bg-surface-900/50">
              <div>
                <h2 className="text-lg font-bold text-surface-900 dark:text-white">
                  Confirm Batch Delete
                </h2>
                <p className="text-xs text-surface-500 mt-1">Move selected renewals to trash.</p>
              </div>
              <button 
                onClick={() => setShowBatchDeleteModal(false)} 
                className="p-2 text-surface-400 hover:text-surface-600 rounded-full hover:bg-surface-200 dark:hover:bg-surface-700 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div className="flex items-start gap-3">
                <div className="p-2 bg-red-50 dark:bg-red-950/20 text-red-600 dark:text-red-400 rounded-full">
                  <Trash2 className="w-6 h-6" />
                </div>
                <div>
                  <p className="text-sm text-surface-700 dark:text-surface-300 font-medium">
                    Are you sure you want to delete {selectedIds.length} selected renewals?
                  </p>
                  <p className="text-xs text-surface-500 mt-1 leading-relaxed">
                    The selected records will be moved to the Trash bin. You can restore them later or delete them permanently from there.
                  </p>
                </div>
              </div>
            </div>

            <div className="px-6 py-4 border-t border-surface-200 dark:border-surface-700 bg-surface-50 dark:bg-surface-900/50 flex justify-end gap-3">
              <button 
                type="button" 
                onClick={() => setShowBatchDeleteModal(false)} 
                className="px-4 py-2 border border-surface-300 dark:border-surface-700 rounded-lg text-sm text-surface-700 dark:text-surface-300 hover:bg-surface-100 dark:hover:bg-surface-700 transition-colors"
              >
                Cancel
              </button>
              <button 
                type="button" 
                onClick={handleExecuteBulkDelete}
                className="bg-red-600 hover:bg-red-700 text-white px-4 py-2 rounded-lg text-sm font-semibold transition-colors"
              >
                Yes, Delete All Selected
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {showBulkStatusModal && createPortal(
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-surface-900/60 backdrop-blur-sm animate-fade-in">
          <div className="bg-white dark:bg-surface-800 rounded-2xl shadow-2xl w-full max-w-md overflow-hidden border border-surface-200 dark:border-surface-700 flex flex-col">
            <div className="px-6 py-4 border-b border-surface-200 dark:border-surface-700 flex justify-between items-center bg-surface-50 dark:bg-surface-900/50">
              <div>
                <h2 className="text-lg font-bold text-surface-900 dark:text-white flex items-center gap-2">
                  <Edit3 className="w-5 h-5 text-brand-600" /> Bulk Status Update
                </h2>
                <p className="text-xs text-surface-500 mt-0.5">Updating {selectedIds.length} selected renewal(s)</p>
              </div>
              <button onClick={() => setShowBulkStatusModal(false)} className="p-2 text-surface-400 hover:text-surface-600 rounded-full hover:bg-surface-200 dark:hover:bg-surface-700 transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-surface-700 dark:text-surface-300 mb-1">Renewal Status</label>
                <GlassSelect 
                  value={bulkStatusValue} 
                  onChange={(e, val) => setBulkStatusValue(val !== undefined ? val : e.target.value)}
                  placeholder="-- No Change --"
                  options={[
                    { value: '', label: '-- No Change --' },
                    { value: 'Active', label: 'Active' },
                    { value: 'Pending Renewal', label: 'Pending Renewal' },
                    { value: 'Renewed', label: 'Renewed' },
                    { value: 'Expired', label: 'Expired' },
                  ]}
                  className="w-full"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-surface-700 dark:text-surface-300 mb-1">Renewal Confirmation</label>
                <GlassSelect 
                  value={bulkConfirmationValue} 
                  onChange={(e, val) => setBulkConfirmationValue(val !== undefined ? val : e.target.value)}
                  placeholder="-- No Change --"
                  options={[
                    { value: '', label: '-- No Change --' },
                    { value: 'pending', label: 'Pending' },
                    { value: 'reminder_sent', label: 'Reminder Sent' },
                    { value: 'quote_sent', label: 'Quote Sent' },
                    { value: 'awaiting_client_approval', label: 'Awaiting Client Approval' },
                    { value: 'renewed', label: 'Renewed' },
                    { value: 'lost', label: 'Lost' },
                    { value: 'cancelled', label: 'Cancelled' },
                  ]}
                  className="w-full"
                />
              </div>
            </div>

            <div className="px-6 py-4 border-t border-surface-200 dark:border-surface-700 bg-surface-50 dark:bg-surface-900/50 flex justify-end gap-3">
              <button 
                type="button" 
                onClick={() => setShowBulkStatusModal(false)} 
                className="px-4 py-2 border border-surface-300 dark:border-surface-700 rounded-lg text-xs font-semibold text-surface-700 dark:text-surface-300 hover:bg-surface-100 dark:hover:bg-surface-700 transition-colors"
              >
                Cancel
              </button>
              <button 
                type="button" 
                onClick={handleExecuteBulkStatus}
                disabled={!bulkStatusValue && !bulkConfirmationValue}
                className="btn-primary px-4 py-2 text-xs font-semibold disabled:opacity-50 cursor-pointer"
              >
                Apply Bulk Update
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {quotationModalOpen && (
        <QuotationSenderModal
          isOpen={quotationModalOpen}
          onClose={() => setQuotationModalOpen(false)}
          initialClientName={quotationClientName}
          initialRenewal={quotationInitialRenewal}
          onQuotationSent={() => {
            fetchRenewals();
          }}
        />
      )}
    </div>
  );
}
