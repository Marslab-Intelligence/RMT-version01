import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  FileText, Sparkles, Send, X, Check, AlertCircle, Clock,
  Calendar, Layers, ArrowRight, ArrowLeft, RefreshCw, Eye,
  Percent, ShieldCheck, ChevronDown, CheckCircle2, XCircle,
  HelpCircle, History, GitCompare, User, Mail, DollarSign
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuth } from '../context/AuthContext';
import GlassSelect from './GlassSelect';

export default function QuotationSenderModal({
  isOpen,
  onClose,
  initialClientName = '',
  initialRenewal = null,
  onQuotationSent,
}) {
  const { user, token, getValidToken } = useAuth();

  const getAuthToken = React.useCallback(async () => {
    let t = null;
    if (getValidToken) {
      try {
        t = await getValidToken();
      } catch (e) {
        // fallback
      }
    }
    return t || token || localStorage.getItem('rmt_token');
  }, [getValidToken, token]);

  const [activeTab, setActiveTab] = useState('compose'); // 'compose' | 'preview' | 'compare' | 'history'
  
  // Clients list for dropdown
  const [clients, setClients] = useState([]);
  const [loadingClients, setLoadingClients] = useState(false);
  const [selectedClientName, setSelectedClientName] = useState(initialClientName || '');
  const [clientSearch, setClientSearch] = useState('');
  const [showClientDropdown, setShowClientDropdown] = useState(false);

  useEffect(() => {
    if (initialClientName) {
      setSelectedClientName(initialClientName);
    }
  }, [initialClientName]);

  // Client data & services
  const [loadingServices, setLoadingServices] = useState(false);
  const [clientEmail, setClientEmail] = useState('');
  const [salesEmail, setSalesEmail] = useState('');
  const [availableServices, setAvailableServices] = useState([]);
  const [selectedServiceIds, setSelectedServiceIds] = useState(new Set());
  
  // Line items state
  const [lineItems, setLineItems] = useState([]);
  const [taxPercent, setTaxPercent] = useState(18);
  const [validUntilDays, setValidUntilDays] = useState(15);

  // AI Intelligence state
  const [loadingAi, setLoadingAi] = useState(false);
  const [aiPitch, setAiPitch] = useState('');
  const [aiStrategy, setAiStrategy] = useState('');
  const [targetDiscountPct, setTargetDiscountPct] = useState(0);

  // Previous quotes & comparison
  const [quoteHistory, setQuoteHistory] = useState([]);
  const [parentQuote, setParentQuote] = useState(null);
  const [compareData, setCompareData] = useState(null);
  const [loadingCompare, setLoadingCompare] = useState(false);

  // Sending state
  const [sending, setSending] = useState(false);

  // Load clients on modal open
  useEffect(() => {
    if (!isOpen) return;

    const fetchClients = async () => {
      setLoadingClients(true);
      try {
        const activeToken = await getAuthToken();
        const res = await fetch('/api/quotations/clients', {
          headers: activeToken ? { Authorization: `Bearer ${activeToken}` } : {}
        });
        const data = await res.json();
        if (res.ok && Array.isArray(data.clients)) {
          setClients(data.clients);
        }
      } catch (err) {
        console.error('Failed to load quotation clients:', err);
      } finally {
        setLoadingClients(false);
      }
    };

    fetchClients();
  }, [isOpen]);

  // When selectedClientName changes, load client's services & previous quotes
  useEffect(() => {
    if (!selectedClientName) return;

    const fetchClientServices = async () => {
      setLoadingServices(true);
      try {
        const activeToken = await getAuthToken();
        const res = await fetch(`/api/quotations/client-services/${encodeURIComponent(selectedClientName)}`, {
          headers: activeToken ? { Authorization: `Bearer ${activeToken}` } : {}
        });
        const data = await res.json();
        if (res.ok) {
          const svcs = data.services || [];
          setAvailableServices(svcs);
          setQuoteHistory(data.quoteHistory || []);
          
          if (data.latestQuote) {
            setParentQuote(data.latestQuote);
          } else {
            setParentQuote(null);
          }

          if (svcs.length > 0) {
            setClientEmail(svcs[0].client_email || '');
            setSalesEmail(svcs[0].sales_email || '');

            // Pre-select services: if initialRenewal provided, select that one or select all active
            let initialSelected = new Set();
            if (initialRenewal && initialRenewal.client_name === selectedClientName) {
              initialSelected.add(initialRenewal.id);
            } else {
              svcs.forEach(s => initialSelected.add(s.id));
            }
            setSelectedServiceIds(initialSelected);

            // Build line items
            buildLineItems(svcs, initialSelected);
          }
        }
      } catch (err) {
        toast.error('Failed to load services for ' + selectedClientName);
      } finally {
        setLoadingServices(false);
      }
    };

    fetchClientServices();
  }, [selectedClientName]);

  // Helper to build line items from services
  const buildLineItems = (services, selectedIds, discount = targetDiscountPct) => {
    const items = services
      .filter(s => selectedIds.has(s.id))
      .map(s => {
        const baseRate = parseFloat(s.sales_cost) > 0 ? parseFloat(s.sales_cost) : (parseFloat(s.value) || 10000);
        const discountMult = discount > 0 ? (1 - discount / 100) : 1;
        const proposedRate = Math.round(baseRate * discountMult);
        const qty = s.quantity || 1;

        return {
          renewalId: s.id,
          service: s.service,
          product: s.product || '',
          description: s.description || '',
          period: s.plan_period || 'yearly_plan',
          duration: s.plan_duration || 1,
          quantity: qty,
          baseRate,
          unitPrice: proposedRate,
          totalPrice: proposedRate * qty,
          discountPct: discount,
        };
      });

    setLineItems(items);
  };

  // Toggle individual service selection
  const toggleService = (id) => {
    setSelectedServiceIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      buildLineItems(availableServices, next);
      return next;
    });
  };

  // Select / Deselect All
  const toggleSelectAll = () => {
    if (selectedServiceIds.size === availableServices.length) {
      const empty = new Set();
      setSelectedServiceIds(empty);
      buildLineItems(availableServices, empty);
    } else {
      const all = new Set(availableServices.map(s => s.id));
      setSelectedServiceIds(all);
      buildLineItems(availableServices, all);
    }
  };

  // Update a specific line item
  const updateLineItem = (index, field, value) => {
    setLineItems(prev => {
      const updated = [...prev];
      const item = { ...updated[index], [field]: value };

      if (field === 'unitPrice' || field === 'quantity') {
        const unit = parseFloat(field === 'unitPrice' ? value : item.unitPrice) || 0;
        const qty = parseInt(field === 'quantity' ? value : item.quantity) || 1;
        item.totalPrice = Math.round(unit * qty);
      }

      updated[index] = item;
      return updated;
    });
  };

  // Financial calculations
  const subtotal = useMemo(() => {
    return lineItems.reduce((acc, it) => acc + (parseFloat(it.totalPrice) || 0), 0);
  }, [lineItems]);

  const taxAmount = useMemo(() => {
    return Math.round(subtotal * (taxPercent / 100));
  }, [subtotal, taxPercent]);

  const grandTotal = useMemo(() => {
    return subtotal + taxAmount;
  }, [subtotal, taxAmount]);

  // AI Intelligence Assistant Trigger
  const handleGenerateAiPitch = async () => {
    if (!selectedClientName) {
      toast.error('Please select a client first');
      return;
    }
    if (lineItems.length === 0) {
      toast.error('Please select at least one service to quote');
      return;
    }

    setLoadingAi(true);
    try {
      const activeToken = await getAuthToken();
      const selectedSvcs = availableServices.filter(s => selectedServiceIds.has(s.id));
      const res = await fetch('/api/quotations/ai-assist', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(activeToken ? { Authorization: `Bearer ${activeToken}` } : {})
        },
        body: JSON.stringify({
          clientName: selectedClientName,
          selectedServices: selectedSvcs,
          targetDiscount: targetDiscountPct,
        })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to generate AI assist.');

      setAiPitch(data.pitch || '');
      setAiStrategy(data.strategy || '');
      if (data.suggestedDiscountPct && targetDiscountPct === 0) {
        setTargetDiscountPct(data.suggestedDiscountPct);
        buildLineItems(availableServices, selectedServiceIds, data.suggestedDiscountPct);
      }
      toast.success(data.usedAi ? '✨ AI Strategy & Pitch generated!' : 'AI Strategy & Pitch generated!');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoadingAi(false);
    }
  };

  // Compare with parent quote
  const handleLoadComparison = async (prevQuoteId) => {
    if (!prevQuoteId) return;
    setLoadingCompare(true);
    try {
      const activeToken = await getAuthToken();
      // Create a temporary mock of current quote to compare
      const res = await fetch(`/api/quotations/compare?currentId=${prevQuoteId}&previousId=${prevQuoteId}`, {
        headers: activeToken ? { Authorization: `Bearer ${activeToken}` } : {}
      });
      const data = await res.json();
      setCompareData(data);
      setActiveTab('compare');
    } catch (err) {
      toast.error('Failed to load quote comparison.');
    } finally {
      setLoadingCompare(false);
    }
  };

  // Submit Quotation & Send Email
  const handleSendQuotation = async () => {
    if (!selectedClientName || !clientEmail) {
      toast.error('Client name and email are required');
      return;
    }
    if (lineItems.length === 0) {
      toast.error('Please select at least one service');
      return;
    }

    setSending(true);
    try {
      const activeToken = await getAuthToken();
      const validUntilDate = new Date(Date.now() + validUntilDays * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

      const res = await fetch('/api/quotations/generate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(activeToken ? { Authorization: `Bearer ${activeToken}` } : {})
        },
        body: JSON.stringify({
          clientName: selectedClientName,
          clientEmail,
          salesEmail,
          items: lineItems,
          subtotal,
          taxPercent,
          taxAmount,
          grandTotal,
          validUntil: validUntilDate,
          aiPitch,
          aiStrategy,
          parentQuoteId: parentQuote ? parentQuote.id : null,
          sendEmailNow: true
        })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to send quotation.');

      toast.success(`🎉 Quotation #${data.quotation.quotation_number} sent to ${clientEmail}!`);
      if (onQuotationSent) {
        onQuotationSent(data.quotation);
      }
      onClose();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSending(false);
    }
  };

  // Filtered clients for autocomplete
  const filteredClients = useMemo(() => {
    if (!clientSearch) return clients;
    return clients.filter(c =>
      c.client_name.toLowerCase().includes(clientSearch.toLowerCase()) ||
      c.client_email.toLowerCase().includes(clientSearch.toLowerCase())
    );
  }, [clients, clientSearch]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-200">
      <div className="relative w-full max-w-5xl bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-800 rounded-3xl shadow-2xl flex flex-col max-h-[92vh] overflow-hidden">
        
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-surface-200 dark:border-surface-800 flex items-center justify-between bg-surface-50/50 dark:bg-surface-800/40">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-brand-600 to-indigo-600 text-white flex items-center justify-center shadow-lg shadow-brand-500/25">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-surface-900 dark:text-white">Commercial Quotation Hub</h2>
                {parentQuote && (
                  <span className="px-2 py-0.5 text-[10px] font-bold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/30 rounded-full">
                    Creating Revision #{ (parentQuote.version || 1) + 1 }
                  </span>
                )}
              </div>
              <p className="text-xs text-surface-500 dark:text-surface-400">
                Multi-service renewal quotation sender with AI pricing &amp; client Agree/Disagree tracking
              </p>
            </div>
          </div>

          {/* Navigation Tabs */}
          <div className="flex items-center gap-1.5 bg-surface-100 dark:bg-surface-800 p-1 rounded-xl">
            <button
              onClick={() => setActiveTab('compose')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                activeTab === 'compose'
                  ? 'bg-white dark:bg-surface-700 text-surface-900 dark:text-white shadow-xs'
                  : 'text-surface-500 hover:text-surface-800 dark:hover:text-surface-200'
              }`}
            >
              Compose Quote
            </button>
            <button
              onClick={() => setActiveTab('preview')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                activeTab === 'preview'
                  ? 'bg-white dark:bg-surface-700 text-surface-900 dark:text-white shadow-xs'
                  : 'text-surface-500 hover:text-surface-800 dark:hover:text-surface-200'
              }`}
            >
              Email Preview
            </button>
            {quoteHistory.length > 0 && (
              <button
                onClick={() => setActiveTab('compare')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer flex items-center gap-1 ${
                  activeTab === 'compare'
                    ? 'bg-white dark:bg-surface-700 text-surface-900 dark:text-white shadow-xs'
                    : 'text-surface-500 hover:text-surface-800 dark:hover:text-surface-200'
                }`}
              >
                <GitCompare className="w-3.5 h-3.5 text-indigo-500" />
                <span>Revision Diff ({quoteHistory.length})</span>
              </button>
            )}
            <button
              onClick={onClose}
              className="p-1.5 text-surface-400 hover:text-surface-600 dark:hover:text-surface-200 rounded-lg hover:bg-surface-200 dark:hover:bg-surface-700 transition-colors ml-1 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Modal Body Container */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          
          {/* TAB 1: COMPOSE QUOTE */}
          {activeTab === 'compose' && (
            <div className="space-y-6">
              
              {/* TOP ROW: Client Selection Drop-Up / Dropdown */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                {/* Client Dropdown Box */}
                <div className="relative sm:col-span-1">
                  <label className="block text-xs font-bold text-surface-700 dark:text-surface-300 mb-1.5">
                    Select Client *
                  </label>
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setShowClientDropdown(prev => !prev)}
                      className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-surface-50 dark:bg-surface-800 border border-surface-200 dark:border-surface-700 text-left text-xs font-medium text-surface-900 dark:text-white focus:ring-2 focus:ring-brand-500 cursor-pointer shadow-xs"
                    >
                      <span className="truncate">
                        {selectedClientName || 'Choose Client...'}
                      </span>
                      <ChevronDown className="w-4 h-4 text-surface-400 flex-shrink-0" />
                    </button>

                    {showClientDropdown && (
                      <div className="absolute left-0 mt-1 w-full sm:w-80 bg-white dark:bg-surface-800 border border-surface-200 dark:border-surface-700 rounded-2xl shadow-2xl z-50 p-2 text-xs animate-in fade-in zoom-in-95">
                        <input
                          type="text"
                          value={clientSearch}
                          onChange={(e) => setClientSearch(e.target.value)}
                          placeholder="Search client name..."
                          className="w-full px-3 py-2 rounded-lg bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-xs mb-2 focus:outline-none focus:ring-2 focus:ring-brand-500"
                          autoFocus
                        />
                        <div className="max-h-60 overflow-y-auto space-y-1">
                          {filteredClients.length === 0 ? (
                            <p className="text-surface-400 p-2 text-center text-[11px]">No clients found</p>
                          ) : (
                            filteredClients.map(c => (
                              <button
                                key={c.client_name}
                                type="button"
                                onClick={() => {
                                  setSelectedClientName(c.client_name);
                                  setShowClientDropdown(false);
                                }}
                                className={`w-full text-left px-2.5 py-2 rounded-lg flex items-center justify-between transition-colors cursor-pointer ${
                                  selectedClientName === c.client_name
                                    ? 'bg-brand-50 text-brand-700 dark:bg-brand-900/40 dark:text-brand-300 font-semibold'
                                    : 'hover:bg-surface-100 dark:hover:bg-surface-700/60 text-surface-700 dark:text-surface-300'
                                }`}
                              >
                                <div className="truncate pr-2">
                                  <div className="truncate font-medium">{c.client_name}</div>
                                  <div className="text-[10px] text-surface-400 truncate">{c.services_list || 'No services'}</div>
                                </div>
                                <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full flex-shrink-0 ${
                                  c.is_ending_soon 
                                    ? 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300' 
                                    : 'bg-surface-200 dark:bg-surface-700 text-surface-600 dark:text-surface-400'
                                }`}>
                                  {c.total_services} svc{c.days_left !== null ? ` • ${c.days_left}d` : ''}
                                </span>
                              </button>
                            ))
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Client Email */}
                <div>
                  <label className="block text-xs font-bold text-surface-700 dark:text-surface-300 mb-1.5">
                    Client Email (Recipient) *
                  </label>
                  <input
                    type="email"
                    value={clientEmail}
                    onChange={(e) => setClientEmail(e.target.value)}
                    placeholder="accounts@client.com"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-surface-50 dark:bg-surface-800 border border-surface-200 dark:border-surface-700 text-xs text-surface-900 dark:text-white focus:ring-2 focus:ring-brand-500"
                  />
                </div>

                {/* Sales Representative Email */}
                <div>
                  <label className="block text-xs font-bold text-surface-700 dark:text-surface-300 mb-1.5">
                    Sales Representative (CC)
                  </label>
                  <input
                    type="email"
                    value={salesEmail}
                    onChange={(e) => setSalesEmail(e.target.value)}
                    placeholder="sales@enterprisesolutions.io"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-surface-50 dark:bg-surface-800 border border-surface-200 dark:border-surface-700 text-xs text-surface-900 dark:text-white focus:ring-2 focus:ring-brand-500"
                  />
                </div>
              </div>

              {/* SECTION: Client's All Existing Services / Renewals (Aggregator Box) */}
              <div className="bg-surface-50/70 dark:bg-surface-800/40 border border-surface-200/80 dark:border-surface-700/80 rounded-2xl p-4">
                <div className="flex items-center justify-between pb-3 mb-3 border-b border-surface-200/60 dark:border-surface-700/60">
                  <div className="flex items-center gap-2">
                    <Layers className="w-4 h-4 text-brand-600 dark:text-brand-400" />
                    <h3 className="font-bold text-xs text-surface-900 dark:text-white">
                      All Active Services for {selectedClientName || 'Selected Client'}
                    </h3>
                    <span className="px-2 py-0.5 text-[10px] font-semibold bg-brand-50 dark:bg-brand-900/30 text-brand-600 dark:text-brand-400 rounded-full border border-brand-200 dark:border-brand-800">
                      {selectedServiceIds.size} of {availableServices.length} included in quote
                    </span>
                  </div>
                  {availableServices.length > 0 && (
                    <button
                      type="button"
                      onClick={toggleSelectAll}
                      className="text-xs text-brand-600 hover:text-brand-700 dark:text-brand-400 font-semibold cursor-pointer"
                    >
                      {selectedServiceIds.size === availableServices.length ? 'Deselect All' : 'Select All Services'}
                    </button>
                  )}
                </div>

                {loadingServices ? (
                  <div className="py-8 text-center text-xs text-surface-400">Loading client services...</div>
                ) : availableServices.length === 0 ? (
                  <div className="py-6 text-center text-xs text-surface-400">
                    No renewal records found for this client. Please select a client above.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {availableServices.map(s => {
                      const isSelected = selectedServiceIds.has(s.id);
                      const isUrgent = s.days_left !== null && s.days_left <= 30;

                      return (
                        <div
                          key={s.id}
                          onClick={() => toggleService(s.id)}
                          className={`p-3 rounded-xl border text-xs cursor-pointer transition-all ${
                            isSelected
                              ? 'bg-white dark:bg-surface-800 border-brand-500 ring-1 ring-brand-500/20 shadow-xs'
                              : 'bg-surface-100/50 dark:bg-surface-900/30 border-surface-200 dark:border-surface-700/60 opacity-60 hover:opacity-100'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2 mb-1.5">
                            <div className="flex items-center gap-1.5 font-bold text-surface-900 dark:text-white truncate">
                              <input
                                type="checkbox"
                                checked={isSelected}
                                onChange={() => {}}
                                className="w-3.5 h-3.5 rounded text-brand-600 focus:ring-brand-500 accent-brand-600 cursor-pointer"
                              />
                              <span className="truncate">{s.service}</span>
                            </div>
                            <span className={`text-[10px] px-1.5 py-0.5 rounded font-bold whitespace-nowrap ${
                              s.days_left < 0 
                                ? 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300' 
                                : isUrgent 
                                  ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300' 
                                  : 'bg-surface-200 text-surface-700 dark:bg-surface-700 dark:text-surface-300'
                            }`}>
                              {s.days_left !== null ? (s.days_left < 0 ? 'Expired' : `${s.days_left}d left`) : 'No Date'}
                            </span>
                          </div>
                          
                          <div className="flex items-center justify-between text-[11px] text-surface-500 dark:text-surface-400 mt-1">
                            <span className="truncate">{s.product || s.vendor || 'General Service'}</span>
                            <span className="font-semibold text-surface-900 dark:text-white">₹{s.value.toLocaleString('en-IN')}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* AI INTELLIGENCE LAYER: Pricing Optimizer & Executive Pitch */}
              <div className="bg-gradient-to-r from-purple-50/60 to-indigo-50/60 dark:from-purple-950/20 dark:to-indigo-950/20 border border-purple-200/80 dark:border-purple-800/50 rounded-2xl p-4">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <span className="p-1 rounded-md bg-gradient-to-br from-brand-500 to-fuchsia-500 text-white inline-flex shrink-0">
                      <Sparkles className="w-3.5 h-3.5" />
                    </span>
                    <h3 className="font-bold text-xs text-purple-950 dark:text-purple-200">
                      AI Quotation Intelligence Engine
                    </h3>
                  </div>
                  <button
                    type="button"
                    disabled={loadingAi || selectedServiceIds.size === 0}
                    onClick={handleGenerateAiPitch}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-white font-semibold text-xs shadow-md shadow-purple-600/20 transition-all cursor-pointer disabled:opacity-50"
                  >
                    {loadingAi ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                    <span>Generate AI Strategy &amp; Pitch</span>
                  </button>
                </div>

                {aiStrategy && (
                  <div className="mb-3 p-2.5 rounded-xl bg-purple-100/60 dark:bg-purple-900/30 text-[11px] text-purple-900 dark:text-purple-200 font-medium border border-purple-200 dark:border-purple-800/60">
                    <strong>Recommended Strategy:</strong> {aiStrategy}
                  </div>
                )}

                <div>
                  <label className="block text-[11px] font-bold text-purple-900 dark:text-purple-300 mb-1">
                    Executive Proposal Message for Client (Included in Email)
                  </label>
                  <textarea
                    rows={3}
                    value={aiPitch}
                    onChange={(e) => setAiPitch(e.target.value)}
                    placeholder="Click 'Generate AI Strategy & Pitch' to generate tailored executive proposal copy for this client..."
                    className="w-full p-3 rounded-xl bg-white dark:bg-surface-900 border border-purple-200 dark:border-purple-800/80 text-xs text-surface-900 dark:text-white placeholder-surface-400 focus:outline-none focus:ring-2 focus:ring-purple-500"
                  />
                </div>
              </div>

              {/* LINE ITEMS PRICING TABLE */}
              {lineItems.length > 0 && (
                <div className="border border-surface-200 dark:border-surface-700/80 rounded-2xl overflow-hidden bg-white dark:bg-surface-800/50">
                  <div className="p-3 border-b border-surface-200 dark:border-surface-700/80 font-bold text-xs text-surface-900 dark:text-white bg-surface-50 dark:bg-surface-800 flex items-center justify-between">
                    <span>Quotation Line Items &amp; Pricing</span>
                    <span className="text-[11px] font-normal text-surface-500">
                      Adjust proposed prices or billing frequency per item
                    </span>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-surface-50/50 dark:bg-surface-800/50 text-surface-500 text-[11px] border-b border-surface-200 dark:border-surface-700">
                        <tr>
                          <th className="py-2.5 px-3">Service</th>
                          <th className="py-2.5 px-3">Billing Plan</th>
                          <th className="py-2.5 px-3 text-center">Qty</th>
                          <th className="py-2.5 px-3 text-right">Unit Rate (₹)</th>
                          <th className="py-2.5 px-3 text-right">Total (₹)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-surface-100 dark:divide-surface-700/60">
                        {lineItems.map((item, idx) => (
                          <tr key={idx} className="hover:bg-surface-50 dark:hover:bg-surface-700/20">
                            <td className="py-2.5 px-3 font-semibold text-surface-900 dark:text-white">
                              <div>{item.service}</div>
                              {item.product && <span className="text-[10px] text-surface-400">{item.product}</span>}
                            </td>
                            <td className="py-2.5 px-3">
                              <GlassSelect
                                value={item.period}
                                onChange={(_, val) => updateLineItem(idx, 'period', val)}
                                options={[
                                  { value: 'monthly_plan', label: 'Monthly' },
                                  { value: 'quarterly_plan', label: 'Quarterly' },
                                  { value: 'halfly_plan', label: 'Half-Yearly' },
                                  { value: 'yearly_plan', label: '1 Year (Standard)' },
                                  { value: '2_year_plan', label: '2 Years (Multi-Year)' },
                                  { value: '3_year_plan', label: '3 Years (Enterprise)' },
                                ]}
                                size="xs"
                                searchable={false}
                                className="w-full min-w-[130px]"
                              />
                            </td>
                            <td className="py-2.5 px-3 text-center">
                              <input
                                type="number"
                                min={1}
                                value={item.quantity}
                                onChange={(e) => updateLineItem(idx, 'quantity', e.target.value)}
                                className="w-12 px-1.5 py-1 text-center rounded bg-surface-50 dark:bg-surface-700 border border-surface-200 dark:border-surface-600 text-xs"
                              />
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              <input
                                type="number"
                                value={item.unitPrice}
                                onChange={(e) => updateLineItem(idx, 'unitPrice', e.target.value)}
                                className="w-28 px-2 py-1 text-right font-medium rounded bg-surface-50 dark:bg-surface-700 border border-surface-200 dark:border-surface-600 text-xs text-surface-900 dark:text-white"
                              />
                            </td>
                            <td className="py-2.5 px-3 text-right font-bold text-surface-900 dark:text-white">
                              ₹{Number(item.totalPrice).toLocaleString('en-IN')}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Financial Summary Calculation Bar */}
                  <div className="p-4 bg-surface-50 dark:bg-surface-800/80 border-t border-surface-200 dark:border-surface-700 flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-center gap-3 text-xs text-surface-500">
                      <span>Valid For:</span>
                      <GlassSelect
                        value={validUntilDays}
                        onChange={(_, val) => setValidUntilDays(parseInt(val, 10))}
                        options={[
                          { value: 7, label: '7 Days' },
                          { value: 15, label: '15 Days' },
                          { value: 30, label: '30 Days' },
                          { value: 45, label: '45 Days' },
                        ]}
                        size="xs"
                        searchable={false}
                        className="min-w-[110px]"
                      />
                    </div>

                    <div className="flex items-center gap-6 text-xs text-right">
                      <div>
                        <span className="text-surface-400 block text-[10px]">Subtotal</span>
                        <span className="font-semibold text-surface-800 dark:text-surface-200">₹{subtotal.toLocaleString('en-IN')}</span>
                      </div>
                      <div>
                        <span className="text-surface-400 block text-[10px]">GST (18%)</span>
                        <span className="font-semibold text-surface-800 dark:text-surface-200">₹{taxAmount.toLocaleString('en-IN')}</span>
                      </div>
                      <div className="bg-brand-50 dark:bg-brand-900/30 border border-brand-200 dark:border-brand-800 px-3.5 py-1.5 rounded-xl">
                        <span className="text-brand-600 dark:text-brand-400 block text-[10px] font-bold uppercase">Grand Total</span>
                        <span className="font-extrabold text-base text-brand-700 dark:text-brand-300">₹{grandTotal.toLocaleString('en-IN')}</span>
                      </div>
                    </div>
                  </div>
                </div>
              )}

            </div>
          )}

          {/* TAB 2: EMAIL PREVIEW */}
          {activeTab === 'preview' && (
            <div className="space-y-4">
              <div className="p-3 bg-surface-100 dark:bg-surface-800 rounded-xl text-xs flex items-center justify-between text-surface-600 dark:text-surface-300">
                <span>Subject: <strong>Renewal Quotation #{parentQuote ? `QT-XXXX-R${(parentQuote.version||1)+1}` : 'QT-XXXX'} – {selectedClientName} [Action Required]</strong></span>
                <span className="text-[10px] text-surface-400">Interactive Agree/Disagree email template</span>
              </div>

              {/* Render simulated preview card */}
              <div className="border border-surface-300 dark:border-surface-700 rounded-2xl overflow-hidden shadow-lg bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100">
                <div className="bg-slate-900 p-6 text-white">
                  <div className="flex justify-between items-center">
                    <div>
                      <h4 className="font-black text-lg">SIDCORP TECHNOLOGIES</h4>
                      <p className="text-[10px] text-indigo-300 tracking-wider uppercase">Enterprise Renewal Proposal</p>
                    </div>
                    <span className="bg-white/10 px-3 py-1 rounded text-xs font-bold">#QT-PREVIEW</span>
                  </div>
                </div>

                <div className="p-6 space-y-4 text-xs">
                  <p className="text-sm font-semibold">Dear {selectedClientName || 'Valued Client'},</p>
                  
                  {aiPitch && (
                    <div className="p-3 bg-indigo-50 dark:bg-indigo-950/40 border-l-4 border-indigo-600 rounded text-slate-700 dark:text-slate-200 whitespace-pre-line leading-relaxed">
                      {aiPitch}
                    </div>
                  )}

                  <table className="w-full border-collapse border border-slate-200 dark:border-slate-700 text-xs">
                    <thead>
                      <tr className="bg-slate-100 dark:bg-slate-800 font-bold">
                        <th className="p-2 border border-slate-200 dark:border-slate-700 text-left">Service</th>
                        <th className="p-2 border border-slate-200 dark:border-slate-700 text-center">Plan</th>
                        <th className="p-2 border border-slate-200 dark:border-slate-700 text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {lineItems.map((it, idx) => (
                        <tr key={idx}>
                          <td className="p-2 border border-slate-200 dark:border-slate-700">{it.service}</td>
                          <td className="p-2 border border-slate-200 dark:border-slate-700 text-center capitalize">{it.period.replace('_', ' ')}</td>
                          <td className="p-2 border border-slate-200 dark:border-slate-700 text-right font-bold">₹{it.totalPrice.toLocaleString('en-IN')}</td>
                        </tr>
                      ))}
                      <tr className="bg-slate-50 dark:bg-slate-800/60 font-bold">
                        <td colSpan={2} className="p-2 border border-slate-200 dark:border-slate-700 text-right">Grand Total (incl. 18% GST):</td>
                        <td className="p-2 border border-slate-200 dark:border-slate-700 text-right text-indigo-600 dark:text-indigo-400 font-black">₹{grandTotal.toLocaleString('en-IN')}</td>
                      </tr>
                    </tbody>
                  </table>

                  {/* Interactive Button Preview */}
                  <div className="p-4 bg-slate-50 dark:bg-slate-800/50 rounded-xl text-center border border-slate-200 dark:border-slate-700 my-4">
                    <p className="font-bold text-xs mb-3 text-slate-700 dark:text-slate-200">Client Decision Buttons in Email:</p>
                    <div className="flex justify-center gap-3">
                      <span className="px-5 py-2.5 bg-emerald-600 text-white font-bold rounded-lg shadow-sm">
                        ✓ Agree &amp; Accept Quotation
                      </span>
                      <span className="px-4 py-2.5 bg-white dark:bg-slate-800 border border-rose-400 text-rose-500 font-bold rounded-lg shadow-sm">
                        ✕ Decline / Request Revision
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: REVISION COMPARISON */}
          {activeTab === 'compare' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-surface-200 dark:border-surface-700">
                <div>
                  <h3 className="font-bold text-sm text-surface-900 dark:text-white">Quotation Revision History &amp; Comparison</h3>
                  <p className="text-xs text-surface-500">Track changes, pricing deltas, and client feedback across quote revisions</p>
                </div>
              </div>

              {quoteHistory.length === 0 ? (
                <p className="text-xs text-surface-400 py-6 text-center">No previous quotations for this client.</p>
              ) : (
                <div className="space-y-4">
                  {/* Previous client feedback if any */}
                  {parentQuote && parentQuote.client_feedback && (
                    <div className="p-3.5 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 rounded-xl text-xs">
                      <div className="flex items-center gap-2 font-bold text-rose-700 dark:text-rose-400 mb-1">
                        <AlertCircle className="w-4 h-4" />
                        <span>Client Feedback on Previous Quote #{parentQuote.quotation_number}:</span>
                      </div>
                      <p className="text-surface-700 dark:text-surface-300 italic">"{parentQuote.client_feedback}"</p>
                    </div>
                  )}

                  {/* Comparison Cards */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* Previous Quote (v1) */}
                    {parentQuote && (
                      <div className="p-4 rounded-2xl border border-surface-200 dark:border-surface-700 bg-surface-50 dark:bg-surface-800/40">
                        <div className="flex justify-between items-center mb-3">
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-surface-200 dark:bg-surface-700 text-surface-700 dark:text-surface-300">
                            Previous Revision #{parentQuote.version || 1}
                          </span>
                          <span className="font-bold text-xs text-surface-600 dark:text-surface-300">#{parentQuote.quotation_number}</span>
                        </div>
                        <div className="text-xs space-y-2">
                          <div className="flex justify-between text-surface-500">
                            <span>Status:</span>
                            <span className="capitalize font-semibold text-surface-800 dark:text-surface-200">{parentQuote.status}</span>
                          </div>
                          <div className="flex justify-between text-surface-500">
                            <span>Grand Total:</span>
                            <span className="font-bold text-surface-900 dark:text-white">₹{Number(parentQuote.grand_total).toLocaleString('en-IN')}</span>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* New Proposed Quote (Current) */}
                    <div className="p-4 rounded-2xl border-2 border-brand-500/60 bg-brand-50/20 dark:bg-brand-950/20">
                      <div className="flex justify-between items-center mb-3">
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-brand-500 text-white">
                          New Revision #{parentQuote ? (parentQuote.version || 1) + 1 : 1} (Draft)
                        </span>
                        <span className="font-bold text-xs text-brand-600 dark:text-brand-400">Current Quote</span>
                      </div>
                      <div className="text-xs space-y-2">
                        <div className="flex justify-between text-surface-500">
                          <span>Services Count:</span>
                          <span className="font-semibold text-surface-800 dark:text-surface-200">{lineItems.length} included</span>
                        </div>
                        <div className="flex justify-between text-surface-500">
                          <span>Grand Total:</span>
                          <span className="font-extrabold text-brand-600 dark:text-brand-400 text-sm">₹{grandTotal.toLocaleString('en-IN')}</span>
                        </div>
                        {parentQuote && (
                          <div className="pt-2 border-t border-brand-200 dark:border-brand-800 flex justify-between font-bold text-xs">
                            <span>Price Difference:</span>
                            <span className={grandTotal < parentQuote.grand_total ? 'text-emerald-500' : 'text-amber-500'}>
                              {grandTotal < parentQuote.grand_total 
                                ? `-₹${(parentQuote.grand_total - grandTotal).toLocaleString('en-IN')} (Client Savings)`
                                : `+₹${(grandTotal - parentQuote.grand_total).toLocaleString('en-IN')}`
                              }
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

        </div>

        {/* Modal Bottom Footer Actions */}
        <div className="px-6 py-4 border-t border-surface-200 dark:border-surface-800 bg-surface-50/50 dark:bg-surface-800/40 flex items-center justify-between">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-semibold text-surface-600 dark:text-surface-300 hover:bg-surface-200 dark:hover:bg-surface-700 transition-colors cursor-pointer"
          >
            Cancel
          </button>

          <div className="flex items-center gap-3">
            {activeTab !== 'compose' && (
              <button
                type="button"
                onClick={() => setActiveTab('compose')}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-700 dark:text-surface-200 transition-colors cursor-pointer"
              >
                Back to Edit
              </button>
            )}

            <button
              type="button"
              disabled={sending || lineItems.length === 0 || !selectedClientName}
              onClick={handleSendQuotation}
              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-gradient-to-r from-brand-600 to-indigo-600 hover:from-brand-500 hover:to-indigo-500 text-white font-bold text-xs shadow-lg shadow-brand-500/25 transition-all cursor-pointer disabled:opacity-50"
            >
              {sending ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              <span>{sending ? 'Dispatching...' : 'Send Quotation Email'}</span>
            </button>
          </div>
        </div>

      </div>
    </div>
  );
}
