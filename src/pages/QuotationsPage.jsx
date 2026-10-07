import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import AppSelect from '../components/AppSelect';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { formatCurrency, formatDate } from '../utils/formatters';
import {
  FileSpreadsheet, Sparkles, Send, Plus, Search, Filter,
  CheckCircle2, XCircle, Clock, RefreshCw, Copy, ExternalLink,
  ChevronRight, ArrowRight, ArrowLeft, GitCompare, Layers,
  Maximize2, Minimize2, ShieldCheck, AlertTriangle, TrendingUp,
  Percent, DollarSign, Calendar, MessageSquare, Mail, Printer,
  Eye, Check, X, ShieldAlert, Award, Trash2, Building2,
  CreditCard, FileCheck2, BadgePercent, UserCheck, RotateCcw,
  Receipt, CheckSquare, FileText, Phone, MapPin, Server, User, Users
} from 'lucide-react';
import toast from 'react-hot-toast';
import PageHeader from '../components/common/PageHeader';
import GlassSelect from '../components/GlassSelect';
import GlassCalendarFilterDropdown from '../components/GlassCalendarFilterDropdown';
import NotificationBell from '../components/common/NotificationBell';

// Standard Indian Rupee Number to Words Formatter
function numberToIndianWords(num) {
  if (!num || isNaN(num)) return 'Zero Rupees Only';
  const a = ['', 'One ', 'Two ', 'Three ', 'Four ', 'Five ', 'Six ', 'Seven ', 'Eight ', 'Nine ', 'Ten ', 'Eleven ', 'Twelve ', 'Thirteen ', 'Fourteen ', 'Fifteen ', 'Sixteen ', 'Seventeen ', 'Eighteen ', 'Nineteen '];
  const b = ['', '', 'Twenty ', 'Thirty ', 'Forty ', 'Fifty ', 'Sixty ', 'Seventy ', 'Eighty ', 'Ninety '];
  const integerPart = Math.floor(Math.abs(num));
  if (integerPart === 0) return 'Zero Rupees Only';
  const n = ('000000000' + integerPart).slice(-9).match(/^(\d{2})(\d{2})(\d{2})(\d{1})(\d{2})$/);
  if (!n) return `Rupees ${integerPart} Only`;
  let str = '';
  str += (Number(n[1]) !== 0) ? (Number(n[1]) < 20 ? a[Number(n[1])] : b[Number(n[1][0])] + a[Number(n[1][1])]) + 'Crore ' : '';
  str += (Number(n[2]) !== 0) ? (Number(n[2]) < 20 ? a[Number(n[2])] : b[Number(n[2][0])] + a[Number(n[2][1])]) + 'Lakh ' : '';
  str += (Number(n[3]) !== 0) ? (Number(n[3]) < 20 ? a[Number(n[3])] : b[Number(n[3][0])] + a[Number(n[3][1])]) + 'Thousand ' : '';
  str += (Number(n[4]) !== 0) ? a[Number(n[4])] + 'Hundred ' : '';
  str += (Number(n[5]) !== 0) ? ((str !== '') ? 'and ' : '') + (Number(n[5]) < 20 ? a[Number(n[5])] : b[Number(n[5][0])] + a[Number(n[5][1])]) : '';
  return 'Rupees ' + str.replace(/\s+/g, ' ').trim() + ' Only';
}

function formatTimeOnly(val) {
  if (!val) return '';
  const d = new Date(val);
  return d.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  });
}

function formatDateTimeDetailed(val) {
  if (!val) return '-';
  const d = new Date(val);
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  });
}

function computeRenewalDate(startDateStr, period) {
  const start = startDateStr ? new Date(startDateStr) : new Date();
  const ren = new Date(start);
  const p = String(period || '1 Year (Annual)').toLowerCase();
  if (p.includes('month') && !p.includes('12')) {
    ren.setMonth(ren.getMonth() + 1);
  } else if (p.includes('quarter') || p.includes('3 month')) {
    ren.setMonth(ren.getMonth() + 3);
  } else if (p.includes('half') || p.includes('6 month')) {
    ren.setMonth(ren.getMonth() + 6);
  } else {
    ren.setFullYear(ren.getFullYear() + 1);
  }
  return ren.toISOString().split('T')[0];
}

export default function QuotationsPage() {
  const { user, token, getValidToken, isAdmin, isSales } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  // Active top-level Tab: 'ledger' | 'compose' | 'counter'
  const initialTab = searchParams.get('tab') || (searchParams.get('compose') ? 'compose' : 'ledger');
  const [activeTab, setActiveTab] = useState(initialTab);

  // Ledger state & Admin Scoping
  const [quotations, setQuotations] = useState([]);
  const [stats, setStats] = useState({
    totalQuotes: 0,
    totalValue: 0,
    todayQuotes: 0,
    todayValue: 0,
    agreedCount: 0,
    agreedValue: 0,
    disagreedCount: 0,
    pendingCount: 0,
    pendingValue: 0,
    supersededCount: 0,
    activeSendersCount: 0,
  });
  const [loadingLedger, setLoadingLedger] = useState(false);
  const [statusFilter, setStatusFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Admin filter states
  const [adminFilterData, setAdminFilterData] = useState({
    role: user?.role || '',
    isSuperAdmin: user?.role === 'super_admin' || user?.role === 'ceo',
    isDeptAdmin: user?.role === 'dept_admin',
    currentDepartment: null,
    departments: [],
    teamMembers: [],
    services: [],
  });
  const [selectedDepartment, setSelectedDepartment] = useState('all');
  const [selectedCreatedBy, setSelectedCreatedBy] = useState('all');
  const [selectedDateRange, setSelectedDateRange] = useState('all'); // 'all' | 'today' | 'yesterday' | '7days' | 'this_month'
  const [selectedService, setSelectedService] = useState('all');
  const [scopeLabel, setScopeLabel] = useState('');
  const [auditModalQuote, setAuditModalQuote] = useState(null);

  // Composer state
  const [clients, setClients] = useState([]);
  const [loadingClients, setLoadingClients] = useState(false);
  const [selectedClientName, setSelectedClientName] = useState(searchParams.get('client') || '');
  const [clientSearch, setClientSearch] = useState('');
  const [showClientDropdown, setShowClientDropdown] = useState(false);
  const [clientEmail, setClientEmail] = useState('');
  const [salesEmail, setSalesEmail] = useState('');
  const [availableServices, setAvailableServices] = useState([]);
  const [selectedServiceIds, setSelectedServiceIds] = useState(new Set());
  const [loadingServices, setLoadingServices] = useState(false);

  // New Client (Unonboarded prospect) state
  const [isNewClient, setIsNewClient] = useState(false);
  const [clientContactPhone, setClientContactPhone] = useState('');
  const [selectedDepartmentId, setSelectedDepartmentId] = useState('');
  const [catalogServices, setCatalogServices] = useState([]);
  const [loadingCatalog, setLoadingCatalog] = useState(false);
  const [agreeingQuoteId, setAgreeingQuoteId] = useState(null);

  // Line items & Commercial Quotation Details
  const [lineItems, setLineItems] = useState([]);
  const [taxPercent, setTaxPercent] = useState(18);
  const [validUntilDays, setValidUntilDays] = useState(15);
  const [paymentTerms, setPaymentTerms] = useState('100% Advance against Proforma Invoice / PO');
  const [deliveryTimeline, setDeliveryTimeline] = useState('Within 24 to 48 Hours upon PO Receipt');
  const [clientContactPerson, setClientContactPerson] = useState('');
  const [clientGstin, setClientGstin] = useState('');
  const [clientBillingAddress, setClientBillingAddress] = useState('');
  const [commercialDiscount, setCommercialDiscount] = useState(0);
  const [discountType, setDiscountType] = useState('flat'); // 'flat' | 'percent'
  const [quotationSubject, setQuotationSubject] = useState('');
  const [parentQuoteId, setParentQuoteId] = useState(null);
  const [parentQuote, setParentQuote] = useState(null);

  // AI Intelligence state
  const [loadingAi, setLoadingAi] = useState(false);
  const [aiPitch, setAiPitch] = useState('');
  const [aiStrategy, setAiStrategy] = useState('');

  // Counter-Negotiation state
  const [counterTargetQuote, setCounterTargetQuote] = useState(null);
  const [counterResult, setCounterResult] = useState(null);
  const [loadingCounter, setLoadingCounter] = useState(false);

  // Print/PDF Preview modal
  const [printQuote, setPrintQuote] = useState(null);

  // Comparison modal
  const [compareModalOpen, setCompareModalOpen] = useState(false);
  const [compareData, setCompareData] = useState(null);
  const [loadingCompare, setLoadingCompare] = useState(false);

  // Composer sub-tab: 'edit' | 'preview'
  const [composerSubTab, setComposerSubTab] = useState('edit');
  const [sendingQuote, setSendingQuote] = useState(false);

  // Helper for auth headers
  const getAuthToken = useCallback(async () => {
    let t = null;
    if (getValidToken) {
      try {
        t = await getValidToken();
      } catch (e) {}
    }
    return t || token || localStorage.getItem('rmt_token');
  }, [getValidToken, token]);

  // Fetch Admin Filters (Departments, Team Members in Scope, Services)
  useEffect(() => {
    const fetchAdminFilters = async () => {
      try {
        const activeToken = await getAuthToken();
        const res = await fetch('/api/quotations/admin-filters', {
          headers: activeToken ? { Authorization: `Bearer ${activeToken}` } : {},
        });
        const data = await res.json();
        if (res.ok) {
          setAdminFilterData(data);
        }
      } catch (err) {
        console.warn('Failed to load admin filters', err);
      }
    };
    fetchAdminFilters();
  }, [getAuthToken]);

  // Fetch Quotes List & Stats
  const fetchQuotations = useCallback(async () => {
    setLoadingLedger(true);
    try {
      const activeToken = await getAuthToken();
      const params = new URLSearchParams();
      if (statusFilter !== 'all') params.append('status', statusFilter);
      if (searchQuery.trim()) params.append('search', searchQuery.trim());
      if (selectedDepartment !== 'all') params.append('departmentId', selectedDepartment);
      if (selectedCreatedBy !== 'all') params.append('createdBy', selectedCreatedBy);
      if (selectedDateRange !== 'all') params.append('dateRange', selectedDateRange);
      if (selectedService !== 'all') params.append('service', selectedService);

      const res = await fetch(`/api/quotations?${params.toString()}`, {
        headers: activeToken ? { Authorization: `Bearer ${activeToken}` } : {},
      });
      const data = await res.json();
      if (res.ok) {
        setQuotations(data.quotations || []);
        if (data.stats) setStats(data.stats);
        if (data.scopeLabel) setScopeLabel(data.scopeLabel);
      }
    } catch (err) {
      toast.error('Failed to load quotations ledger');
    } finally {
      setLoadingLedger(false);
    }
  }, [getAuthToken, statusFilter, searchQuery, selectedDepartment, selectedCreatedBy, selectedDateRange, selectedService]);

  useEffect(() => {
    fetchQuotations();
  }, [fetchQuotations]);

  // Fetch Clients list for composer
  useEffect(() => {
    const fetchClients = async () => {
      setLoadingClients(true);
      try {
        const activeToken = await getAuthToken();
        const res = await fetch('/api/quotations/clients', {
          headers: activeToken ? { Authorization: `Bearer ${activeToken}` } : {},
        });
        const data = await res.json();
        if (res.ok && Array.isArray(data.clients)) {
          setClients(data.clients);
        }
      } catch (err) {
        console.error(err);
      } finally {
        setLoadingClients(false);
      }
    };

    fetchClients();
  }, [getAuthToken]);

  // Fetch services for selected client
  useEffect(() => {
    if (!selectedClientName || isNewClient) return;

    const fetchClientServices = async () => {
      setLoadingServices(true);
      try {
        const activeToken = await getAuthToken();
        const res = await fetch(`/api/quotations/client-services/${encodeURIComponent(selectedClientName)}`, {
          headers: activeToken ? { Authorization: `Bearer ${activeToken}` } : {},
        });
        const data = await res.json();
        if (res.ok) {
          const svcs = data.services || [];
          setAvailableServices(svcs);
          if (data.latestQuote) {
            setParentQuote(data.latestQuote);
          } else {
            setParentQuote(null);
          }

          if (svcs.length > 0) {
            setClientEmail(svcs[0].client_email || '');
            setSalesEmail(svcs[0].sales_email || '');
            setClientContactPerson(svcs[0].contact_person || '');
            setClientGstin(svcs[0].client_gstin || `33AABCA${Math.floor(1000 + Math.random() * 9000)}F1Z5`);
            setClientBillingAddress(svcs[0].address || (`${selectedClientName} Corporate Towers, Tech Park, Chennai - 600096`));
            setQuotationSubject(`Annual ${svcs.map(s => s.service).join(' & ')} Enterprise Renewal`);
            const allIds = new Set(svcs.map((s) => s.id));
            setSelectedServiceIds(allIds);
            buildLineItems(svcs, allIds);
          }
        }
      } catch (err) {
        toast.error('Failed to load services for ' + selectedClientName);
      } finally {
        setLoadingServices(false);
      }
    };

    fetchClientServices();
  }, [selectedClientName, isNewClient, getAuthToken]);

  // Fetch all department catalog services for prospect quoting
  useEffect(() => {
    const fetchCatalog = async () => {
      setLoadingCatalog(true);
      try {
        const activeToken = await getAuthToken();
        const res = await fetch('/api/services', {
          headers: activeToken ? { Authorization: `Bearer ${activeToken}` } : {},
        });
        const data = await res.json();
        if (res.ok && Array.isArray(data)) {
          setCatalogServices(data.filter((s) => s.is_active));
        }
      } catch (err) {
        console.warn('Failed to load services catalog', err);
      } finally {
        setLoadingCatalog(false);
      }
    };
    fetchCatalog();
  }, [getAuthToken]);

  // Build line items helper from services
  const buildLineItems = (services, selectedIds) => {
    const items = services
      .filter((s) => selectedIds.has(s.id))
      .map((s) => {
        const qty = parseInt(s.quantity, 10) > 0 ? parseInt(s.quantity, 10) : 1;
        let unitRate = 0;
        let totalVal = 0;

        if (parseFloat(s.sales_cost) > 0) {
          unitRate = Math.round(parseFloat(s.sales_cost));
          totalVal = Math.round(unitRate * qty);
        } else if (parseFloat(s.value) > 0) {
          totalVal = Math.round(parseFloat(s.value));
          unitRate = Math.max(1, Math.round(totalVal / qty));
        } else {
          unitRate = 1000;
          totalVal = unitRate * qty;
        }

        const todayStr = new Date().toISOString().split('T')[0];
        const renDateStr = s.renewal_date ? String(s.renewal_date).split('T')[0] : computeRenewalDate(todayStr, '1 Year (Annual)');

        return {
          renewalId: s.id,
          service: s.service,
          product: s.product || `${s.service} Enterprise License`,
          period: '1 Year (Annual)',
          startDate: todayStr,
          renewalDate: renDateStr,
          quantity: qty,
          unitPrice: unitRate,
          baseRate: totalVal,
          purchaseCost: parseFloat(s.purchase_cost) || (unitRate * 0.7),
          totalPrice: totalVal,
          hsnSac: '997331',
          departmentId: s.department_id,
          categoryId: s.category_id,
        };
      });

    setLineItems(items);
  };

  // Editable Line Items Handlers
  const handleUpdateItemQty = (index, newQty) => {
    const qty = Math.max(1, parseInt(newQty, 10) || 1);
    setLineItems((prev) => {
      const updated = [...prev];
      if (updated[index]) {
        const unitPrice = parseFloat(updated[index].unitPrice) || 0;
        updated[index] = {
          ...updated[index],
          quantity: qty,
          totalPrice: Math.round(qty * unitPrice),
        };
      }
      return updated;
    });
  };

  const handleUpdateItemPrice = (index, newPrice) => {
    const price = Math.max(0, parseFloat(newPrice) || 0);
    setLineItems((prev) => {
      const updated = [...prev];
      if (updated[index]) {
        const qty = parseInt(updated[index].quantity, 10) || 1;
        updated[index] = {
          ...updated[index],
          unitPrice: price,
          totalPrice: Math.round(qty * price),
        };
      }
      return updated;
    });
  };

  const handleUpdateItemProduct = (index, newProduct) => {
    setLineItems((prev) => {
      const updated = [...prev];
      if (updated[index]) {
        updated[index] = { ...updated[index], product: newProduct };
      }
      return updated;
    });
  };

  const handleUpdateItemPeriod = (index, newPeriod) => {
    setLineItems((prev) => {
      const updated = [...prev];
      if (updated[index]) {
        const renDate = computeRenewalDate(updated[index].startDate, newPeriod);
        updated[index] = { ...updated[index], period: newPeriod, renewalDate: renDate };
      }
      return updated;
    });
  };

  const handleUpdateItemDates = (index, field, value) => {
    setLineItems((prev) => {
      const updated = [...prev];
      if (updated[index]) {
        updated[index] = { ...updated[index], [field]: value };
        if (field === 'startDate') {
          updated[index].renewalDate = computeRenewalDate(value, updated[index].period);
        }
      }
      return updated;
    });
  };

  const handleRemoveLineItem = (index) => {
    setLineItems((prev) => prev.filter((_, i) => i !== index));
    toast.success('Line item removed');
  };

  const handleAddCatalogItem = (service) => {
    const todayStr = new Date().toISOString().split('T')[0];
    const renStr = computeRenewalDate(todayStr, '1 Year (Annual)');
    const newItem = {
      renewalId: null,
      service: service.name,
      product: `${service.name} Standard Enterprise Edition`,
      period: '1 Year (Annual)',
      startDate: todayStr,
      renewalDate: renStr,
      quantity: 1,
      unitPrice: 25000,
      totalPrice: 25000,
      purchaseCost: 15000,
      hsnSac: '997331',
      isCustom: true,
      departmentId: service.department_id,
      categoryId: service.id,
    };
    setLineItems((prev) => [...prev, newItem]);
    toast.success(`Added ${service.name} to quotation`);
  };

  const handleAddCustomLineItem = () => {
    const todayStr = new Date().toISOString().split('T')[0];
    const renStr = computeRenewalDate(todayStr, '1 Year (Annual)');
    const newItem = {
      renewalId: null,
      service: 'Custom Service / Support Add-on',
      product: 'Professional Implementation & Support',
      period: '1 Year (Annual)',
      startDate: todayStr,
      renewalDate: renStr,
      quantity: 1,
      unitPrice: 5000,
      totalPrice: 5000,
      purchaseCost: 3000,
      hsnSac: '997331',
      isCustom: true,
    };
    setLineItems((prev) => [...prev, newItem]);
    toast.success('Added new custom line item');
  };

  const handleMarkQuoteAgreed = async (quote) => {
    setAgreeingQuoteId(quote.id);
    try {
      const activeToken = await getAuthToken();
      const res = await fetch(`/api/quotations/${quote.id}/agree`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(activeToken ? { Authorization: `Bearer ${activeToken}` } : {}),
        },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to agree quotation');
      toast.success(data.message || 'Quotation accepted! Client renewals active on email timeline.');
      fetchQuotations();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setAgreeingQuoteId(null);
    }
  };

  const handleResetLineItems = () => {
    buildLineItems(availableServices, selectedServiceIds);
    toast('Reset line items to catalog defaults', { icon: '🔄' });
  };

  const toggleServiceSelect = (id) => {
    setSelectedServiceIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      buildLineItems(availableServices, next);
      return next;
    });
  };

  // Financial Calculations & Indian Accounting Totals
  const subtotal = useMemo(() => {
    return lineItems.reduce((acc, it) => acc + (parseFloat(it.totalPrice) || 0), 0);
  }, [lineItems]);

  const discountAmount = useMemo(() => {
    const val = parseFloat(commercialDiscount) || 0;
    if (val <= 0) return 0;
    if (discountType === 'percent') {
      return Math.round((subtotal * Math.min(100, val)) / 100);
    }
    return Math.min(subtotal, Math.round(val));
  }, [subtotal, commercialDiscount, discountType]);

  const taxableAmount = useMemo(() => {
    return Math.max(0, subtotal - discountAmount);
  }, [subtotal, discountAmount]);

  const taxAmount = useMemo(() => {
    return Math.round(taxableAmount * (taxPercent / 100));
  }, [taxableAmount, taxPercent]);

  const grandTotal = useMemo(() => {
    return taxableAmount + taxAmount;
  }, [taxableAmount, taxAmount]);

  const amountInWords = useMemo(() => {
    return numberToIndianWords(grandTotal);
  }, [grandTotal]);

  // AI Pitch Generation
  const handleGenerateAiPitch = async () => {
    if (!selectedClientName) {
      toast.error('Select a client first');
      return;
    }
    if (lineItems.length === 0) {
      toast.error('Select at least one service');
      return;
    }

    setLoadingAi(true);
    try {
      const activeToken = await getAuthToken();
      const selectedSvcs = availableServices.filter((s) => selectedServiceIds.has(s.id));
      const res = await fetch('/api/quotations/ai-assist', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(activeToken ? { Authorization: `Bearer ${activeToken}` } : {}),
        },
        body: JSON.stringify({
          clientName: selectedClientName,
          selectedServices: selectedSvcs,
          targetDiscount: 0,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to generate AI assist.');

      setAiPitch(data.pitch || '');
      setAiStrategy(data.strategy || '');
      toast.success(data.usedGemini ? '✨ Executive Proposal Pitch generated via Gemini!' : 'Proposal Pitch generated!');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoadingAi(false);
    }
  };

  // Submit and Send Quotation
  const handleSendQuotation = async () => {
    if (!selectedClientName || !clientEmail) {
      toast.error('Client name and email are required');
      return;
    }
    if (lineItems.length === 0) {
      toast.error('Please include at least one service');
      return;
    }

    setSendingQuote(true);
    try {
      const activeToken = await getAuthToken();
      const validUntilDate = new Date(Date.now() + validUntilDays * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

      const res = await fetch('/api/quotations/generate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(activeToken ? { Authorization: `Bearer ${activeToken}` } : {}),
        },
        body: JSON.stringify({
          clientName: selectedClientName,
          clientEmail,
          salesEmail,
          parentQuoteId: parentQuoteId,
          items: lineItems,
          subtotal,
          commercialDiscount: discountAmount,
          taxPercent,
          taxAmount,
          grandTotal,
          validUntil: validUntilDate,
          aiPitch,
          aiStrategy,
          paymentTerms,
          clientContactPerson,
          clientPhone: clientContactPhone,
          clientGstin,
          clientBillingAddress,
          isNewClient,
          departmentId: selectedDepartmentId,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to generate quotation.');

      toast.success(
        isNewClient
          ? `🎉 Quotation #${data.quotation.quotation_number} sent to prospect ${clientEmail}! When accepted, they will automatically be enrolled into active renewals with reminder emails.`
          : `🎉 Quotation #${data.quotation.quotation_number} sent to ${clientEmail}!`
      );
      fetchQuotations();
      setActiveTab('ledger');
      // Reset composer
      setParentQuoteId(null);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSendingQuote(false);
    }
  };

  // Re-send email
  const handleResend = async (quote) => {
    try {
      const activeToken = await getAuthToken();
      const res = await fetch(`/api/quotations/${quote.id}/resend`, {
        method: 'POST',
        headers: activeToken ? { Authorization: `Bearer ${activeToken}` } : {},
      });
      const data = await res.json();
      if (res.ok) {
        toast.success(data.message || 'Quotation re-sent successfully!');
      } else {
        toast.error(data.error || 'Failed to resend quotation');
      }
    } catch (err) {
      toast.error('Network error while resending');
    }
  };

  // Copy Direct Link
  const handleCopyLink = (token) => {
    const origin = window.location.origin;
    const url = `${origin}/quotation-response?token=${token}&action=review`;
    navigator.clipboard.writeText(url);
    toast.success('📋 Public client response link copied to clipboard!');
  };

  // Revise Quote trigger
  const handleReviseQuote = (quote) => {
    setSelectedClientName(quote.client_name);
    setClientEmail(quote.client_email);
    setSalesEmail(quote.sales_email || '');
    setParentQuoteId(quote.id);
    setParentQuote(quote);
    setActiveTab('compose');
    toast(`Drafting Revision for Quote #${quote.quotation_number}`, { icon: '📝' });
  };

  // Comparison handler
  const handleOpenComparison = async (currentQuote) => {
    if (!currentQuote.parent_quote_id) return;
    setLoadingCompare(true);
    setCompareModalOpen(true);
    try {
      const activeToken = await getAuthToken();
      const res = await fetch(`/api/quotations/compare?currentId=${currentQuote.id}&previousId=${currentQuote.parent_quote_id}`, {
        headers: activeToken ? { Authorization: `Bearer ${activeToken}` } : {},
      });
      const data = await res.json();
      setCompareData(data);
    } catch (err) {
      toast.error('Failed to load version comparison');
    } finally {
      setLoadingCompare(false);
    }
  };

  // Trigger AI Counter Negotiation on a Disagreed Quote
  const handleTriggerCounterPitch = async (quote) => {
    setCounterTargetQuote(quote);
    setLoadingCounter(true);
    try {
      const activeToken = await getAuthToken();
      const items = typeof quote.items === 'string' ? JSON.parse(quote.items) : (quote.items || []);
      const res = await fetch('/api/quotations/ai-counter-pitch', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(activeToken ? { Authorization: `Bearer ${activeToken}` } : {}),
        },
        body: JSON.stringify({
          clientName: quote.client_name,
          clientFeedback: quote.client_feedback || 'Client requested price adjustment',
          previousGrandTotal: quote.grand_total,
          services: items,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setCounterResult(data);
        setActiveTab('counter');
      } else {
        toast.error('Failed to generate counter-proposal');
      }
    } catch (err) {
      toast.error('Error generating counter-proposal');
    } finally {
      setLoadingCounter(false);
    }
  };

  // Apply Counter-Concession to Composer
  const handleApplyCounterToComposer = () => {
    if (!counterTargetQuote) return;
    setSelectedClientName(counterTargetQuote.client_name);
    setClientEmail(counterTargetQuote.client_email);
    setSalesEmail(counterTargetQuote.sales_email || '');
    setParentQuoteId(counterTargetQuote.id);
    setParentQuote(counterTargetQuote);
    if (counterResult?.recommendedDiscount) {
      setCommercialDiscount(counterResult.recommendedDiscount);
      setDiscountType('percent');
    }
    if (counterResult?.counterProposal) {
      setAiPitch(counterResult.counterProposal);
    }
    setActiveTab('compose');
    toast.success('Applied counter-concession to composer!');
  };

  // Filtered clients list
  const filteredClients = useMemo(() => {
    if (!clientSearch.trim()) return clients;
    const q = clientSearch.toLowerCase();
    return clients.filter((c) => c.client_name.toLowerCase().includes(q) || (c.services_list && c.services_list.toLowerCase().includes(q)));
  }, [clients, clientSearch]);

  return (
    <div className="space-y-5 animate-fade-in pb-24 w-full">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2.5 border-b border-surface-200/80 dark:border-surface-800/80">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-purple-600 via-indigo-600 to-brand-500 flex items-center justify-center text-white shadow-lg shadow-purple-500/20">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-xl sm:text-2xl font-black text-surface-900 dark:text-white tracking-tight">
                  Quotation Hub &amp; Command Center
                </h1>
                <span className="px-2 py-0.5 text-[10px] font-extrabold uppercase rounded-full bg-gradient-to-r from-purple-500 to-indigo-500 text-white shadow-xs">
                  AI Powered
                </span>

                {adminFilterData.isSuperAdmin && (
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 dark:bg-amber-950/70 dark:text-amber-300 border border-amber-300 dark:border-amber-800 flex items-center gap-1 shadow-2xs">
                    <ShieldCheck className="w-3 h-3 text-amber-600" />
                    <span>Super Admin Console • Global Oversight</span>
                  </span>
                )}

                {adminFilterData.isDeptAdmin && (
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 text-indigo-900 dark:bg-indigo-950/70 dark:text-indigo-300 border border-indigo-300 dark:border-indigo-800 flex items-center gap-1 shadow-2xs">
                    <Building2 className="w-3 h-3 text-indigo-600" />
                    <span>Dept Admin • {adminFilterData.currentDepartment?.name || 'Department'} Desk</span>
                  </span>
                )}
              </div>
              <p className="text-xs text-surface-500 dark:text-surface-400 mt-0.5">
                {adminFilterData.isSuperAdmin
                  ? 'Global dispatch oversight • Track server and service quotations sent across all departments and specialists to date'
                  : adminFilterData.isDeptAdmin
                  ? `Department dispatch oversight • Track which server and hardware quotations have been sent by specialists inside ${adminFilterData.currentDepartment?.name || 'your department'}`
                  : 'Automated multi-service renewals quotation sender with AI negotiation layer & client Agree/Disagree tracking'}
              </p>
            </div>
          </div>
        </div>

        {/* Global Action Toolbar - Aligned on the exact same horizontal line */}
        <div className="flex items-center gap-2 shrink-0 self-start sm:self-center flex-nowrap">
          {/* New Quote Button */}
          <button
            type="button"
            onClick={() => {
              setSelectedClientName('');
              setParentQuoteId(null);
              setLineItems([]);
              setActiveTab('compose');
            }}
            className="h-9 inline-flex items-center justify-center gap-1.5 px-3.5 text-xs font-bold rounded-xl bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 text-white shadow-md shadow-purple-600/25 transition-all cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Create New Quote</span>
          </button>
          <NotificationBell />
        </div>
      </div>

      {/* KPI Summary Row (Dispatched Today & To Date) */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3.5">
        {/* Card 1: Dispatched Today */}
        <div className="p-3.5 rounded-2xl bg-white dark:bg-surface-800/80 border border-purple-500/40 bg-purple-50/15 dark:bg-purple-950/20 shadow-xs relative overflow-hidden">
          <div className="flex items-center justify-between text-xs text-purple-700 dark:text-purple-300 mb-1 font-bold">
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse inline-block" />
              Dispatched Today
            </span>
            <Calendar className="w-4 h-4 text-purple-500" />
          </div>
          <div className="text-xl font-extrabold text-surface-900 dark:text-white flex items-baseline gap-1.5">
            <span>{stats.todayQuotes || 0}</span>
            <span className="text-xs font-medium text-surface-400">quotes</span>
          </div>
          <div className="text-[11px] text-purple-700 dark:text-purple-300 mt-0.5 font-bold truncate">
            {formatCurrency(stats.todayValue || 0)} today
          </div>
        </div>

        {/* Card 2: Dispatched To Date */}
        <div className="p-3.5 rounded-2xl bg-white dark:bg-surface-800/80 border border-surface-200 dark:border-surface-700/80 shadow-xs">
          <div className="flex items-center justify-between text-xs text-surface-500 mb-1">
            <span>Total Sent (To Date)</span>
            <FileSpreadsheet className="w-4 h-4 text-surface-400" />
          </div>
          <div className="text-xl font-bold text-surface-900 dark:text-white">
            {stats.totalQuotes}
          </div>
          <div className="text-[11px] text-surface-400 mt-0.5 font-medium truncate">
            Pipeline: {formatCurrency(stats.totalValue)}
          </div>
        </div>

        {/* Card 3: Agreed & Won */}
        <div className="p-3.5 rounded-2xl bg-white dark:bg-surface-800/80 border border-emerald-500/30 bg-emerald-50/10 dark:bg-emerald-950/10 shadow-xs">
          <div className="flex items-center justify-between text-xs text-emerald-600 dark:text-emerald-400 mb-1">
            <span>Agreed &amp; Won</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="text-xl font-bold text-emerald-600 dark:text-emerald-400">
            {stats.agreedCount}
          </div>
          <div className="text-[11px] text-emerald-700 dark:text-emerald-300 font-medium truncate">
            {formatCurrency(stats.agreedValue)} won
          </div>
        </div>

        {/* Card 4: Active Team Senders */}
        <div className="p-3.5 rounded-2xl bg-white dark:bg-surface-800/80 border border-surface-200 dark:border-surface-700/80 shadow-xs">
          <div className="flex items-center justify-between text-xs text-surface-500 mb-1">
            <span>Active Senders</span>
            <Users className="w-4 h-4 text-indigo-500" />
          </div>
          <div className="text-xl font-bold text-surface-900 dark:text-white">
            {stats.activeSendersCount || 1}
          </div>
          <div className="text-[11px] text-surface-400 mt-0.5 font-medium truncate">
            {adminFilterData.isDeptAdmin ? 'Inside Dept' : 'Across Company'}
          </div>
        </div>

        {/* Card 5: Revision Requested */}
        <div className="p-3.5 rounded-2xl bg-white dark:bg-surface-800/80 border border-rose-500/30 bg-rose-50/10 dark:bg-rose-950/10 shadow-xs">
          <div className="flex items-center justify-between text-xs text-rose-600 dark:text-rose-400 mb-1">
            <span>Revision Requested</span>
            <MessageSquare className="w-4 h-4 text-rose-500" />
          </div>
          <div className="text-xl font-bold text-rose-600 dark:text-rose-400">
            {stats.disagreedCount}
          </div>
          <div className="text-[11px] text-rose-700 dark:text-rose-300 font-medium truncate">
            Ready for AI counter
          </div>
        </div>
      </div>

      {/* Main Mode Navigation Tabs */}
      <div className="flex items-center gap-2 border-b border-surface-200 dark:border-surface-800 pb-1">
        <button
          type="button"
          onClick={() => setActiveTab('ledger')}
          className={`flex items-center gap-2 py-2 px-3 text-xs font-bold rounded-xl transition-all cursor-pointer ${
            activeTab === 'ledger'
              ? 'bg-purple-600 text-white shadow-sm'
              : 'text-surface-600 dark:text-surface-400 hover:text-surface-900 dark:hover:text-white hover:bg-surface-100 dark:hover:bg-surface-800'
          }`}
        >
          <Layers className="w-3.5 h-3.5" />
          <span>Pipeline &amp; Quotations Ledger</span>
          <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-purple-700/60 text-purple-100 font-mono">
            {quotations.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('compose')}
          className={`flex items-center gap-2 py-2 px-3 text-xs font-bold rounded-xl transition-all cursor-pointer ${
            activeTab === 'compose'
              ? 'bg-purple-600 text-white shadow-sm'
              : 'text-surface-600 dark:text-surface-400 hover:text-surface-900 dark:hover:text-white hover:bg-surface-100 dark:hover:bg-surface-800'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>Commercial Quotation Builder</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('counter')}
          className={`flex items-center gap-2 py-2 px-3 text-xs font-bold rounded-xl transition-all cursor-pointer ${
            activeTab === 'counter'
              ? 'bg-purple-600 text-white shadow-sm'
              : 'text-surface-600 dark:text-surface-400 hover:text-surface-900 dark:hover:text-white hover:bg-surface-100 dark:hover:bg-surface-800'
          }`}
        >
          <Award className="w-3.5 h-3.5 text-amber-400" />
          <span>AI Counter-Negotiation Desk</span>
          {stats.disagreedCount > 0 && (
            <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-rose-500 text-white font-bold animate-pulse">
              {stats.disagreedCount}
            </span>
          )}
        </button>
      </div>

      {/* ───────────────────────────────────────────────────────────── */}
      {/* VIEW 1: PIPELINE & QUOTATIONS LEDGER */}
      {/* ───────────────────────────────────────────────────────────── */}
      {activeTab === 'ledger' && (
        <div className="space-y-4">
          {/* Admin Command Filter Deck */}
          <div className="p-3.5 bg-white dark:bg-surface-800/80 rounded-2xl border border-surface-200 dark:border-surface-700/80 shadow-xs space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 items-center">
              {/* Search Box (3 cols) */}
              <div className="lg:col-span-3 relative">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-surface-400" />
                <input
                  type="text"
                  placeholder="Search client, quote #, sender, or server..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-9 pr-3 py-1.5 rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-xs text-surface-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-purple-500"
                />
              </div>

              {/* Date / "todata" / Calendar Filter (2 cols) */}
              <div className="lg:col-span-2">
                <GlassCalendarFilterDropdown
                  id="filter-date-dropdown"
                  value={selectedDateRange}
                  onChange={(val) => setSelectedDateRange(val)}
                  placeholder="All Dates (To Date)"
                  className="w-full"
                />
              </div>

              {/* Super Admin: Department Filter (2 cols) */}
              {adminFilterData.isSuperAdmin && (
                <div className="lg:col-span-2">
                  <GlassSelect
                    id="filter-department-dropdown"
                    value={selectedDepartment}
                    onChange={(e, val) => setSelectedDepartment(val !== undefined ? val : e?.target?.value)}
                    options={[
                      { value: 'all', label: 'All Departments' },
                      ...adminFilterData.departments.map((d) => ({
                        value: String(d.id),
                        label: d.name,
                      })),
                    ]}
                    size="sm"
                    searchable={false}
                    className="w-full"
                  />
                </div>
              )}

              {/* Sent By Person Filter (2 or 3 cols depending on role) */}
              <div className={adminFilterData.isSuperAdmin ? 'lg:col-span-2' : 'lg:col-span-3'}>
                <GlassSelect
                  id="filter-sender-dropdown"
                  value={selectedCreatedBy}
                  onChange={(e, val) => setSelectedCreatedBy(val !== undefined ? val : e?.target?.value)}
                  options={[
                    {
                      value: 'all',
                      label: adminFilterData.isDeptAdmin
                        ? `All Members in Dept (${adminFilterData.teamMembers.length})`
                        : `All Senders (${adminFilterData.teamMembers.length})`,
                    },
                    ...adminFilterData.teamMembers.map((m) => ({
                      value: String(m.id),
                      label: adminFilterData.isSuperAdmin && m.department_name
                        ? `${m.full_name || m.username} (${m.department_name})`
                        : `${m.full_name || m.username} (${m.role === 'dept_admin' ? 'Dept Admin' : m.role})`,
                    })),
                  ]}
                  size="sm"
                  searchable={true}
                  className="w-full"
                />
              </div>

              {/* Service / Server Filter (2 cols) */}
              <div className="lg:col-span-2">
                <GlassSelect
                  id="filter-service-dropdown"
                  value={selectedService}
                  onChange={(e, val) => setSelectedService(val !== undefined ? val : e?.target?.value)}
                  options={[
                    { value: 'all', label: 'All Servers & Services' },
                    ...adminFilterData.services.map((s) => ({
                      value: s,
                      label: s,
                    })),
                  ]}
                  size="sm"
                  searchable={true}
                  className="w-full"
                />
              </div>

              {/* Status Filter (1 or 2 cols) */}
              <div className={adminFilterData.isSuperAdmin ? 'lg:col-span-1' : 'lg:col-span-2'}>
                <GlassSelect
                  id="filter-status-dropdown"
                  value={statusFilter}
                  onChange={(e, val) => setStatusFilter(val !== undefined ? val : e?.target?.value || 'all')}
                  options={[
                    { value: 'all', label: 'All Statuses' },
                    { value: 'sent', label: 'Awaiting' },
                    { value: 'agreed', label: 'Agreed' },
                    { value: 'disagreed', label: 'Revision' },
                    { value: 'superseded', label: 'Superseded' },
                  ]}
                  size="sm"
                  searchable={false}
                  className="w-full"
                />
              </div>
            </div>

            {/* Active Filter Chips & Reset Bar */}
            {(selectedDateRange !== 'all' || selectedDepartment !== 'all' || selectedCreatedBy !== 'all' || selectedService !== 'all' || statusFilter !== 'all' || searchQuery.trim()) && (
              <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-surface-100 dark:border-surface-700/60 text-[11px]">
                <span className="text-surface-400 font-semibold mr-1">Active Filters:</span>
                {selectedDateRange !== 'all' && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800 font-medium">
                    <span>
                      {/^\d{4}-\d{2}-\d{2}$/.test(selectedDateRange)
                        ? `Date: ${selectedDateRange}`
                        : `Period: ${selectedDateRange}`}
                    </span>
                    <button type="button" onClick={() => setSelectedDateRange('all')} className="hover:text-rose-500 cursor-pointer">×</button>
                  </span>
                )}
                {selectedDepartment !== 'all' && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 font-medium">
                    <span>Dept ID: {selectedDepartment}</span>
                    <button type="button" onClick={() => setSelectedDepartment('all')} className="hover:text-rose-500 cursor-pointer">×</button>
                  </span>
                )}
                {selectedCreatedBy !== 'all' && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 font-medium">
                    <span>Sender: {adminFilterData.teamMembers.find(m => String(m.id) === selectedCreatedBy)?.full_name || selectedCreatedBy}</span>
                    <button type="button" onClick={() => setSelectedCreatedBy('all')} className="hover:text-rose-500 cursor-pointer">×</button>
                  </span>
                )}
                {selectedService !== 'all' && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 font-medium">
                    <span>Service: {selectedService}</span>
                    <button type="button" onClick={() => setSelectedService('all')} className="hover:text-rose-500 cursor-pointer">×</button>
                  </span>
                )}
                {statusFilter !== 'all' && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-surface-100 dark:bg-surface-700 text-surface-700 dark:text-surface-300 font-medium">
                    <span>Status: {statusFilter}</span>
                    <button type="button" onClick={() => setStatusFilter('all')} className="hover:text-rose-500 cursor-pointer">×</button>
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setSelectedDateRange('all');
                    setSelectedDepartment('all');
                    setSelectedCreatedBy('all');
                    setSelectedService('all');
                    setStatusFilter('all');
                    setSearchQuery('');
                  }}
                  className="ml-auto text-xs text-purple-600 dark:text-purple-400 font-bold hover:underline cursor-pointer flex items-center gap-1"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset All Filters</span>
                </button>
              </div>
            )}
          </div>

          {/* Quotations Table */}
          <div className="overflow-x-auto rounded-2xl border border-surface-200 dark:border-surface-700/80 bg-white dark:bg-surface-800/80 shadow-xs">
            <table className="w-full text-left text-xs">
              <thead className="bg-surface-50/70 dark:bg-surface-900/60 text-surface-500 text-[11px] font-bold border-b border-surface-200 dark:border-surface-700">
                <tr>
                  <th className="py-3 px-3.5">Quotation # &amp; Date</th>
                  <th className="py-3 px-3.5">Dispatched By (Person)</th>
                  <th className="py-3 px-3.5">Client &amp; Recipient</th>
                  <th className="py-3 px-3.5">Server &amp; Services Quoted</th>
                  <th className="py-3 px-3.5 text-right">Grand Total (₹)</th>
                  <th className="py-3 px-3.5 text-center">Status</th>
                  <th className="py-3 px-3.5">Client Feedback</th>
                  <th className="py-3 px-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-100 dark:divide-surface-700/60">
                {quotations.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-12 text-center text-surface-400">
                      <FileSpreadsheet className="w-8 h-8 mx-auto mb-2 text-surface-300 dark:text-surface-600" />
                      <p className="font-semibold">No server quotations found matching your filter criteria</p>
                      <button
                        onClick={() => setActiveTab('compose')}
                        className="mt-3 text-xs text-purple-600 dark:text-purple-400 font-bold hover:underline"
                      >
                        Create new quotation now &rarr;
                      </button>
                    </td>
                  </tr>
                ) : (
                  quotations.map((q) => {
                    const items = typeof q.items === 'string' ? JSON.parse(q.items) : (q.items || []);
                    return (
                      <tr key={q.id} className="hover:bg-purple-50/40 dark:hover:bg-purple-950/20 transition-colors">
                        {/* 1. Quotation # & Date Sent */}
                        <td className="py-3 px-3.5 font-mono font-bold text-surface-900 dark:text-white whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <span className="text-purple-600 dark:text-purple-400">{q.quotation_number}</span>
                            {q.version > 1 && (
                              <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-purple-100 text-purple-800 dark:bg-purple-900/40 dark:text-purple-300">
                                v{q.version}
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] font-sans font-normal mt-1 flex items-center gap-1">
                            {q.is_sent_today ? (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded text-[9px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                                TODAY {formatTimeOnly(q.created_at)}
                              </span>
                            ) : (
                              <span className="text-surface-400">{formatDate(q.created_at)}</span>
                            )}
                          </div>
                        </td>

                        {/* 2. Dispatched By (Person & Department) */}
                        <td className="py-3 px-3.5">
                          <div className="flex items-start gap-2 max-w-[200px]">
                            <div
                              className="w-7 h-7 rounded-lg flex items-center justify-center text-white text-[11px] font-bold shadow-2xs shrink-0"
                              style={{ backgroundColor: q.sender_avatar || '#8b5cf6' }}
                            >
                              {(q.sender_name || 'U').charAt(0).toUpperCase()}
                            </div>
                            <div className="truncate">
                              <div className="font-bold text-surface-900 dark:text-white flex items-center gap-1 truncate">
                                <span>{q.sender_name}</span>
                              </div>
                              <div className="text-[10px] text-surface-400 truncate">
                                {q.sender_email}
                              </div>
                              <div className="flex items-center gap-1 mt-0.5">
                                <span className={`px-1.5 py-0.2 rounded text-[9px] font-bold ${
                                  q.sender_role === 'super_admin'
                                    ? 'bg-purple-100 text-purple-800 dark:bg-purple-900/40 dark:text-purple-300'
                                    : q.sender_role === 'dept_admin'
                                    ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                                    : 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300'
                                }`}>
                                  {q.sender_role === 'super_admin' ? 'Super Admin' : q.sender_role === 'dept_admin' ? 'Dept Admin' : 'Sales User'}
                                </span>
                                {adminFilterData.isSuperAdmin && q.department_name && (
                                  <span className="px-1.5 py-0.2 rounded text-[9px] font-medium bg-surface-100 dark:bg-surface-700 text-surface-600 dark:text-surface-300 truncate max-w-[110px]" title={q.department_name}>
                                    {q.department_name}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </td>

                        {/* 3. Client & Recipient */}
                        <td className="py-3 px-3.5">
                          <div className="flex items-center gap-1.5 max-w-[200px]">
                            <span className="font-bold text-surface-900 dark:text-white truncate">
                              {q.client_name}
                            </span>
                            {q.is_new_client && (
                              <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30 shrink-0">
                                Prospect
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-surface-400 truncate max-w-[180px]">
                            {q.client_email}
                          </div>
                        </td>

                        {/* 4. Server & Services Quoted */}
                        <td className="py-3 px-3.5">
                          <div className="space-y-1 max-w-[260px]">
                            {items.map((it, idx) => (
                              <div key={idx} className="flex items-center gap-1.5 text-[11px]">
                                <Server className="w-3 h-3 text-purple-600 dark:text-purple-400 shrink-0" />
                                <div className="truncate">
                                  <span className="font-bold text-surface-900 dark:text-white mr-1">{it.service}</span>
                                  {it.product && (
                                    <span className="text-surface-500 dark:text-surface-400 text-[10px]">
                                      ({it.product})
                                    </span>
                                  )}
                                  <span className="ml-1 text-[9px] px-1 py-0.2 rounded bg-surface-100 dark:bg-surface-700 font-mono text-surface-600 dark:text-surface-300">
                                    {it.quantity || 1}u • {it.period || 'Annual'}
                                  </span>
                                </div>
                              </div>
                            ))}
                          </div>
                        </td>

                        {/* 5. Grand Total (₹) */}
                        <td className="py-3 px-3.5 text-right font-mono font-bold text-surface-900 dark:text-white whitespace-nowrap">
                          {formatCurrency(q.grand_total)}
                          <div className="text-[10px] text-surface-400 font-sans font-normal">
                            incl. {q.tax_percent}% GST
                          </div>
                        </td>

                        {/* 6. Status */}
                        <td className="py-3 px-3.5 text-center whitespace-nowrap">
                          {q.status === 'agreed' ? (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800">
                              ✓ Agreed
                            </span>
                          ) : q.status === 'disagreed' ? (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-300 border border-rose-300 dark:border-rose-800">
                              ✕ Revision Req.
                            </span>
                          ) : q.status === 'superseded' ? (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-surface-200 text-surface-600 dark:bg-surface-700 dark:text-surface-400">
                              Superseded
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300 border border-amber-300 dark:border-amber-800">
                              Awaiting Client
                            </span>
                          )}
                        </td>

                        {/* 7. Client Feedback */}
                        <td className="py-3 px-3.5 max-w-[180px]">
                          {q.client_feedback ? (
                            <div className="p-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/40 text-[11px] text-rose-800 dark:text-rose-300 italic truncate" title={q.client_feedback}>
                              "{q.client_feedback}"
                            </div>
                          ) : q.responded_at ? (
                            <span className="text-[11px] text-emerald-600 dark:text-emerald-400">
                              Accepted on {formatDate(q.responded_at)}
                            </span>
                          ) : (
                            <span className="text-[11px] text-surface-400 italic">No feedback yet</span>
                          )}
                        </td>

                        {/* 8. Admin Actions */}
                        <td className="py-3 px-3.5 text-right whitespace-nowrap">
                          <div className="flex items-center justify-end gap-1.5">
                            {/* Mark Agreed & Won (Quick onboarding for client approval) */}
                            {q.status === 'sent' && (
                              <button
                                type="button"
                                onClick={() => handleMarkQuoteAgreed(q)}
                                disabled={agreeingQuoteId === q.id}
                                className="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-emerald-500/15 text-emerald-600 hover:bg-emerald-500/25 border border-emerald-500/30 flex items-center gap-1 cursor-pointer transition-colors shadow-2xs"
                                title="Client agreed! Onboard client and activate renewals on timeline"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                                <span>{agreeingQuoteId === q.id ? 'Activating...' : 'Mark Agreed & Won'}</span>
                              </button>
                            )}

                            {/* View In Renewals if agreed */}
                            {q.status === 'agreed' && (
                              <button
                                type="button"
                                onClick={() => navigate(`/renewals?search=${encodeURIComponent(q.client_name)}`)}
                                className="px-2 py-1 text-[11px] font-bold rounded-lg bg-emerald-500/10 text-emerald-600 hover:bg-emerald-500/20 dark:text-emerald-400 border border-emerald-500/30 flex items-center gap-1 cursor-pointer transition-colors"
                                title="View active renewal contracts for this client"
                              >
                                <Layers className="w-3 h-3 text-emerald-500" />
                                <span>In Renewals →</span>
                              </button>
                            )}

                            {/* Inspect / Audit Details Modal */}
                            <button
                              type="button"
                              onClick={() => setAuditModalQuote(q)}
                              className="p-1.5 text-surface-400 hover:text-purple-600 dark:hover:text-purple-400 hover:bg-surface-100 dark:hover:bg-surface-700 rounded-lg cursor-pointer"
                              title="Inspect Full Quotation Dispatch & Line Items"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>

                            {/* Copy Public Link */}
                            <button
                              type="button"
                              onClick={() => handleCopyLink(q.response_token)}
                              className="p-1.5 text-surface-400 hover:text-purple-600 dark:hover:text-purple-400 hover:bg-surface-100 dark:hover:bg-surface-700 rounded-lg cursor-pointer"
                              title="Copy Public Client Response Link"
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>

                            {/* Resend Email */}
                            <button
                              type="button"
                              onClick={() => handleResend(q)}
                              className="p-1.5 text-surface-400 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-surface-100 dark:hover:bg-surface-700 rounded-lg cursor-pointer"
                              title="Resend email to client"
                            >
                              <Send className="w-3.5 h-3.5" />
                            </button>

                            {/* Revision Diff (if v2+) */}
                            {q.parent_quote_id && (
                              <button
                                type="button"
                                onClick={() => handleOpenComparison(q)}
                                className="p-1.5 text-surface-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-surface-100 dark:hover:bg-surface-700 rounded-lg cursor-pointer"
                                title="Compare with previous version"
                              >
                                <GitCompare className="w-3.5 h-3.5" />
                              </button>
                            )}

                            {/* AI Counter-Negotiate if disagreed */}
                            {q.status === 'disagreed' && (
                              <button
                                type="button"
                                onClick={() => handleTriggerCounterPitch(q)}
                                className="px-2 py-1 text-[11px] font-bold rounded-lg bg-amber-500/15 text-amber-600 hover:bg-amber-500/25 border border-amber-500/30 flex items-center gap-1 cursor-pointer"
                                title="Launch AI Counter-Negotiation"
                              >
                                <Award className="w-3 h-3" />
                                <span>Counter</span>
                              </button>
                            )}

                            {/* Revise */}
                            <button
                              type="button"
                              onClick={() => handleReviseQuote(q)}
                              className="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-purple-50 text-purple-700 hover:bg-purple-100 dark:bg-purple-900/30 dark:text-purple-300 border border-purple-200 dark:border-purple-800 transition-colors cursor-pointer"
                              title="Create revision quote"
                            >
                              Revise
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ───────────────────────────────────────────────────────────── */}
      {/* VIEW 2: SMART QUOTATION COMPOSER & WHAT-IF SANDBOX */}
      {/* ───────────────────────────────────────────────────────────── */}
      {activeTab === 'compose' && (
        <div className="space-y-6">
          {/* Sub-Tabs: Edit Proposal / Live Email Preview */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setComposerSubTab('edit')}
                className={`px-3 py-1.5 text-xs font-bold rounded-xl transition-all cursor-pointer ${
                  composerSubTab === 'edit'
                    ? 'bg-purple-600 text-white shadow-xs'
                    : 'text-surface-500 hover:text-surface-900 dark:hover:text-white bg-surface-100 dark:bg-surface-800'
                }`}
              >
                1. Commercial Quotation Builder
              </button>
              <button
                type="button"
                onClick={() => setComposerSubTab('preview')}
                className={`px-3 py-1.5 text-xs font-bold rounded-xl transition-all cursor-pointer ${
                  composerSubTab === 'preview'
                    ? 'bg-purple-600 text-white shadow-xs'
                    : 'text-surface-500 hover:text-surface-900 dark:hover:text-white bg-surface-100 dark:bg-surface-800'
                }`}
              >
                2. Live Client Document &amp; Email Preview
              </button>
            </div>

            {parentQuote && (
              <div className="flex items-center gap-2 text-xs bg-purple-50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-800 rounded-xl px-3 py-1 text-purple-800 dark:text-purple-300">
                <GitCompare className="w-3.5 h-3.5 text-purple-600" />
                <span>Revising <strong>#{parentQuote.quotation_number}</strong> (Version {(parentQuote.version || 1) + 1})</span>
              </div>
            )}
          </div>

          {composerSubTab === 'edit' ? (
            <div className="space-y-4">
              {/* 1. TOP SECTION: CLIENT PROCUREMENT & COMMERCIAL TERMS CONFIGURATION (Unified Full-Width) */}
              <div className="p-4 rounded-2xl bg-white dark:bg-surface-800/80 border border-surface-200 dark:border-surface-700/80 shadow-xs space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-surface-100 dark:border-surface-700/70">
                  <div className="flex items-center gap-2">
                    <Building2 className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                    <h3 className="text-xs font-bold uppercase tracking-wider text-surface-900 dark:text-white">
                      Client &amp; Quotation Commercial Terms
                    </h3>
                  </div>
                  <div className="flex items-center gap-2 text-xs">
                    <span className="text-surface-500 font-medium text-[11px]">Quote Validity:</span>
                    <div className="flex items-center gap-1 bg-surface-100 dark:bg-surface-900 p-0.5 rounded-lg">
                      {[7, 15, 30, 45].map((days) => (
                        <button
                          key={days}
                          type="button"
                          onClick={() => setValidUntilDays(days)}
                          className={`px-2 py-0.5 text-[11px] font-bold rounded-md transition-all cursor-pointer ${
                            validUntilDays === days
                              ? 'bg-purple-600 text-white shadow-xs'
                              : 'text-surface-600 dark:text-surface-400 hover:text-surface-900 dark:hover:text-white'
                          }`}
                        >
                          {days}d
                        </button>
                      ))}
                    </div>
                    <span className="text-[11px] text-surface-400 font-medium hidden sm:inline">
                      (Expires {new Date(Date.now() + validUntilDays * 24 * 60 * 60 * 1000).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })})
                    </span>
                  </div>
                </div>

                {/* Client Type Selector: Existing Client vs. New Unonboarded Prospect */}
                <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-surface-50 dark:bg-surface-900/60 border border-surface-200 dark:border-surface-700/60">
                  <div className="flex items-center gap-1.5 p-1 rounded-xl bg-surface-200/60 dark:bg-surface-800">
                    <button
                      type="button"
                      onClick={() => {
                        setIsNewClient(false);
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                        !isNewClient
                          ? 'bg-white dark:bg-surface-700 text-purple-700 dark:text-purple-300 shadow-xs'
                          : 'text-surface-600 dark:text-surface-400 hover:text-surface-900 dark:hover:text-white'
                      }`}
                    >
                      <Building2 className="w-3.5 h-3.5" />
                      <span>Existing Client</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsNewClient(true);
                        setSelectedClientName('');
                        setClientEmail('');
                        setClientContactPerson('');
                        setClientContactPhone('');
                        setAvailableServices([]);
                        setSelectedServiceIds(new Set());
                        setLineItems([]);
                        if (!selectedDepartmentId && adminFilterData?.departments?.length > 0) {
                          setSelectedDepartmentId(adminFilterData.departments[0].id);
                        }
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                        isNewClient
                          ? 'bg-gradient-to-r from-purple-600 to-indigo-600 text-white shadow-xs'
                          : 'text-surface-600 dark:text-surface-400 hover:text-surface-900 dark:hover:text-white'
                      }`}
                    >
                      <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                      <span>New Client (Not Yet Onboarded)</span>
                    </button>
                  </div>

                  {isNewClient ? (
                    <div className="flex items-center gap-2 text-xs text-purple-700 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/40 px-3 py-1.5 rounded-lg border border-purple-200 dark:border-purple-800">
                      <Sparkles className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                      <span className="text-[11px] font-medium">
                        <strong>Prospect Mode:</strong> Quote an unonboarded client. When agreed, they are automatically enrolled into <strong>Active Renewals</strong> with automated reminder emails scheduled on their timeline!
                      </span>
                    </div>
                  ) : (
                    <span className="text-[11px] text-surface-500">
                      Select an existing client to load their active renewals and renewal timeline.
                    </span>
                  )}
                </div>

                {/* Row 1: Client Selector or Prospect Details */}
                {!isNewClient ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    {/* Client Dropdown Box */}
                    <div className="relative">
                      <label className="block text-[11px] font-bold text-surface-700 dark:text-surface-300 mb-1">
                        Select Client *
                      </label>
                      <button
                        type="button"
                        onClick={() => setShowClientDropdown((prev) => !prev)}
                        className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-left text-xs font-medium text-surface-900 dark:text-white focus:ring-2 focus:ring-purple-500 cursor-pointer"
                      >
                        <span className="truncate">
                          {selectedClientName || (loadingClients ? 'Loading clients...' : 'Choose Client...')}
                        </span>
                        <ChevronRight className="w-3.5 h-3.5 text-surface-400 rotate-90" />
                      </button>

                      {showClientDropdown && (
                        <div className="absolute top-full left-0 right-0 mt-1 z-50 p-2 rounded-xl bg-white dark:bg-surface-800 border border-surface-200 dark:border-surface-700 shadow-2xl animate-in fade-in zoom-in-95">
                          <input
                            type="text"
                            value={clientSearch}
                            onChange={(e) => setClientSearch(e.target.value)}
                            placeholder="Search client..."
                            className="w-full px-2.5 py-1.5 rounded-lg bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-xs mb-1.5 focus:outline-none"
                            autoFocus
                          />
                          <button
                            type="button"
                            onClick={() => {
                              setIsNewClient(true);
                              setSelectedClientName('');
                              setClientEmail('');
                              setAvailableServices([]);
                              setSelectedServiceIds(new Set());
                              setLineItems([]);
                              setShowClientDropdown(false);
                            }}
                            className="w-full text-left px-2.5 py-2 rounded-lg flex items-center gap-1.5 text-xs font-bold text-purple-600 dark:text-purple-400 hover:bg-purple-50 dark:hover:bg-purple-950/40 border-b border-surface-200 dark:border-surface-700 mb-1.5 cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>+ Quote New / Unonboarded Prospect Client</span>
                          </button>
                          <div className="max-h-52 overflow-y-auto space-y-1">
                            {filteredClients.map((c) => (
                              <button
                                key={c.client_name}
                                type="button"
                                onClick={() => {
                                  setSelectedClientName(c.client_name);
                                  setShowClientDropdown(false);
                                }}
                                className={`w-full text-left px-2.5 py-2 rounded-lg flex items-center justify-between text-xs transition-colors cursor-pointer ${
                                  selectedClientName === c.client_name
                                    ? 'bg-purple-50 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300 font-bold'
                                    : 'hover:bg-surface-100 dark:hover:bg-surface-700/60 text-surface-700 dark:text-surface-300'
                                }`}
                              >
                                <div className="truncate pr-1">
                                  <span className="truncate font-medium">{c.client_name}</span>
                                  {c.is_prospect && (
                                    <span className="ml-1.5 px-1 py-0.2 text-[9px] font-bold rounded bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
                                      Prospect
                                    </span>
                                  )}
                                </div>
                                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-surface-200 dark:bg-surface-700 text-surface-600 dark:text-surface-400 shrink-0">
                                  {c.total_services} svc • {c.days_left}d
                                </span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-surface-700 dark:text-surface-300 mb-1">
                        Client Recipient Email *
                      </label>
                      <input
                        type="email"
                        value={clientEmail}
                        onChange={(e) => setClientEmail(e.target.value)}
                        placeholder="accounts@client.com"
                        className="w-full px-3 py-2 text-xs rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-surface-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-purple-500"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-surface-700 dark:text-surface-300 mb-1">
                        Sales Rep Email (CC)
                      </label>
                      <input
                        type="email"
                        value={salesEmail}
                        onChange={(e) => setSalesEmail(e.target.value)}
                        placeholder="sales@marslab.work"
                        className="w-full px-3 py-2 text-xs rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-surface-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-purple-500"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-surface-700 dark:text-surface-300 mb-1">
                        Attention / Contact Person
                      </label>
                      <input
                        type="text"
                        value={clientContactPerson}
                        onChange={(e) => setClientContactPerson(e.target.value)}
                        placeholder="e.g. Accounts & Procurement Head"
                        className="w-full px-3 py-2 text-xs rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-surface-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-purple-500"
                      />
                    </div>
                  </div>
                ) : (
                  /* Prospect / New Client Form */
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-surface-700 dark:text-surface-300 mb-1 flex items-center gap-1">
                        <span>Prospect Client Name *</span>
                        <span className="px-1.5 py-0.2 rounded text-[9px] bg-purple-100 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 font-bold">New</span>
                      </label>
                      <input
                        type="text"
                        value={selectedClientName}
                        onChange={(e) => setSelectedClientName(e.target.value)}
                        placeholder="e.g. Novus Cyber Systems Pvt Ltd"
                        className="w-full px-3 py-2 text-xs rounded-xl bg-surface-50 dark:bg-surface-900 border border-purple-300 dark:border-purple-700 text-surface-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-purple-500 font-semibold"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-surface-700 dark:text-surface-300 mb-1">
                        Client Recipient Email *
                      </label>
                      <input
                        type="email"
                        value={clientEmail}
                        onChange={(e) => setClientEmail(e.target.value)}
                        placeholder="procurement@prospect.com"
                        className="w-full px-3 py-2 text-xs rounded-xl bg-surface-50 dark:bg-surface-900 border border-purple-300 dark:border-purple-700 text-surface-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-purple-500"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-surface-700 dark:text-surface-300 mb-1">
                        Assigned Department *
                      </label>
                      <AppSelect
                        value={selectedDepartmentId || ''}
                        onChange={(e) => setSelectedDepartmentId(e.target.value ? parseInt(e.target.value, 10) : null)}
                        className="w-full px-3 py-2 text-xs rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-surface-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-purple-500 font-medium"
                      >
                        <option value="">Choose Department...</option>
                        {(adminFilterData?.departments || []).map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.name}
                          </option>
                        ))}
                      </AppSelect>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-surface-700 dark:text-surface-300 mb-1">
                        Attention / Contact Person
                      </label>
                      <input
                        type="text"
                        value={clientContactPerson}
                        onChange={(e) => setClientContactPerson(e.target.value)}
                        placeholder="e.g. Head of Technology / VP"
                        className="w-full px-3 py-2 text-xs rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-surface-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-purple-500"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-surface-700 dark:text-surface-300 mb-1">
                        Contact Phone Number
                      </label>
                      <input
                        type="text"
                        value={clientContactPhone}
                        onChange={(e) => setClientContactPhone(e.target.value)}
                        placeholder="+91 98765 43210"
                        className="w-full px-3 py-2 text-xs rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-surface-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-purple-500"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-surface-700 dark:text-surface-300 mb-1">
                        Sales Rep Email (CC)
                      </label>
                      <input
                        type="email"
                        value={salesEmail}
                        onChange={(e) => setSalesEmail(e.target.value)}
                        placeholder="sales@marslab.work"
                        className="w-full px-3 py-2 text-xs rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-surface-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-purple-500"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-bold text-surface-700 dark:text-surface-300 mb-1">
                        Billing &amp; Corporate Address (Optional)
                      </label>
                      <input
                        type="text"
                        value={clientBillingAddress}
                        onChange={(e) => setClientBillingAddress(e.target.value)}
                        placeholder="e.g. Tower B, Cyber City, Bangalore - 560103"
                        className="w-full px-3 py-2 text-xs rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-surface-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-purple-500"
                      />
                    </div>
                  </div>
                )}

                {/* Row 2: Payment Terms, Delivery SLA, GSTIN, Applicable GST */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2.5 border-t border-surface-100 dark:border-surface-700/60">
                  <div>
                    <label className="block text-[11px] font-bold text-surface-700 dark:text-surface-300 mb-1">
                      Payment Terms
                    </label>
                    <GlassSelect
                      value={paymentTerms}
                      onChange={(_, val) => setPaymentTerms(val)}
                      options={[
                        { value: '100% Advance against Proforma Invoice / PO', label: '100% Advance against PI/PO' },
                        { value: 'Net 15 Days from Invoice Date', label: 'Net 15 Days' },
                        { value: 'Net 30 Days from Invoice Date', label: 'Net 30 Days' },
                        { value: '50% Advance, 50% Post-Provisioning', label: '50% Advance / 50% Post' },
                      ]}
                      size="sm"
                      searchable={false}
                      className="w-full"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-surface-700 dark:text-surface-300 mb-1">
                      Provisioning SLA
                    </label>
                    <GlassSelect
                      value={deliveryTimeline}
                      onChange={(_, val) => setDeliveryTimeline(val)}
                      options={[
                        { value: 'Within 24 to 48 Hours upon PO Receipt', label: 'Within 24-48 Hours' },
                        { value: 'Immediate Electronic License Provisioning (Same Day)', label: 'Immediate Electronic (Same Day)' },
                        { value: '3 to 5 Business Days for Deployment & Setup', label: '3-5 Business Days' },
                      ]}
                      size="sm"
                      searchable={false}
                      className="w-full"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-surface-700 dark:text-surface-300 mb-1">
                      Client GSTIN
                    </label>
                    <input
                      type="text"
                      value={clientGstin}
                      onChange={(e) => setClientGstin(e.target.value.toUpperCase())}
                      placeholder="33AAAAA0000A1Z5"
                      className="w-full px-2.5 py-1.5 text-xs font-mono rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-surface-800 dark:text-surface-200 focus:outline-none focus:ring-1 focus:ring-purple-500 uppercase"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-surface-700 dark:text-surface-300 mb-1">
                      Applicable GST
                    </label>
                    <GlassSelect
                      value={taxPercent}
                      onChange={(_, val) => setTaxPercent(parseInt(val, 10))}
                      options={[
                        { value: 18, label: '18% (Standard Cloud/IT)' },
                        { value: 0, label: '0% (SEZ / Zero-Rated)' },
                        { value: 12, label: '12% (Telecom / Data)' },
                        { value: 5, label: '5% (Hardware Maint)' },
                      ]}
                      size="sm"
                      searchable={false}
                      className="w-full"
                    />
                  </div>
                </div>
              </div>

                {/* Multi-Service Aggregator Cards OR Catalog Picker for Prospect */}
                <div className="p-4 rounded-2xl bg-white dark:bg-surface-800/80 border border-surface-200 dark:border-surface-700/80 shadow-xs space-y-3">
                  {isNewClient ? (
                    <div className="space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-surface-100 dark:border-surface-700/80">
                        <div className="flex items-center gap-2">
                          <Layers className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                          <h3 className="text-xs font-bold text-surface-900 dark:text-white">
                            Choose Services from Catalog for {selectedClientName || 'New Prospect'}
                          </h3>
                          <span className="px-2 py-0.5 text-[10px] font-bold bg-purple-50 dark:bg-purple-950/40 text-purple-600 dark:text-purple-300 rounded-full border border-purple-200 dark:border-purple-800">
                            {lineItems.length} selected
                          </span>
                        </div>
                        <div className="text-[11px] text-surface-500">
                          Click catalog packages to add, then refine dates &amp; rates below
                        </div>
                      </div>

                      {loadingCatalog ? (
                        <div className="py-6 text-center text-xs text-surface-400">Loading catalog services...</div>
                      ) : catalogServices.length === 0 ? (
                        <div className="py-6 text-center text-xs text-surface-400">
                          No services found in catalog. You can add custom service line items directly in the table below.
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5 max-h-56 overflow-y-auto pr-1">
                          {catalogServices.map((catSvc) => {
                            const isAdded = lineItems.some((li) => li.service === catSvc.name);
                            return (
                              <div
                                key={catSvc.id}
                                className={`p-3 rounded-xl border text-xs transition-all flex flex-col justify-between ${
                                  isAdded
                                    ? 'bg-purple-50/50 dark:bg-purple-950/20 border-purple-400 dark:border-purple-800'
                                    : 'bg-surface-50 dark:bg-surface-900/40 border-surface-200 dark:border-surface-700/60 hover:border-purple-300 dark:hover:border-purple-700'
                                }`}
                              >
                                <div>
                                  <div className="flex items-center justify-between gap-1 mb-1">
                                    <span className="font-bold text-surface-900 dark:text-white truncate">
                                      {catSvc.name}
                                    </span>
                                    {catSvc.department_name && (
                                      <span className="text-[10px] px-1.5 py-0.5 rounded font-bold bg-surface-200 dark:bg-surface-700 text-surface-700 dark:text-surface-300">
                                        {catSvc.department_name}
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[11px] text-surface-400 line-clamp-1 mb-2">
                                    {catSvc.description || 'Standard Managed Enterprise Service'}
                                  </div>
                                </div>
                                <div className="flex items-center justify-between pt-1 border-t border-surface-200/60 dark:border-surface-700/60">
                                  <span className="text-[10px] text-surface-400 font-mono">1 Year Plan</span>
                                  <button
                                    type="button"
                                    onClick={() => handleAddCatalogItem(catSvc)}
                                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all flex items-center gap-1 cursor-pointer ${
                                      isAdded
                                        ? 'bg-purple-600 text-white hover:bg-purple-700'
                                        : 'bg-white dark:bg-surface-800 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-700 hover:bg-purple-50 dark:hover:bg-purple-900/40'
                                    }`}
                                  >
                                    <Plus className="w-3 h-3" />
                                    <span>{isAdded ? 'Add More' : '+ Add to Quote'}</span>
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center justify-between pb-2 border-b border-surface-100 dark:border-surface-700/80">
                        <div className="flex items-center gap-2">
                          <Layers className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                          <h3 className="text-xs font-bold text-surface-900 dark:text-white">
                            All Active Services for {selectedClientName || 'Selected Client'}
                          </h3>
                          <span className="px-2 py-0.5 text-[10px] font-bold bg-purple-50 dark:bg-purple-900/30 text-purple-600 dark:text-purple-400 rounded-full border border-purple-200 dark:border-purple-800">
                            {selectedServiceIds.size} of {availableServices.length} selected
                          </span>
                        </div>

                        {availableServices.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              if (selectedServiceIds.size === availableServices.length) {
                                setSelectedServiceIds(new Set());
                                buildLineItems(availableServices, new Set());
                              } else {
                                const all = new Set(availableServices.map((s) => s.id));
                                setSelectedServiceIds(all);
                                buildLineItems(availableServices, all);
                              }
                            }}
                            className="text-xs font-bold text-purple-600 dark:text-purple-400 hover:underline cursor-pointer"
                          >
                            {selectedServiceIds.size === availableServices.length ? 'Deselect All' : 'Select All'}
                          </button>
                        )}
                      </div>

                      {loadingServices ? (
                        <div className="py-8 text-center text-xs text-surface-400">Loading services...</div>
                      ) : availableServices.length === 0 ? (
                        <div className="py-8 text-center text-xs text-surface-400">
                          No service records found. Please choose an existing client above, or switch to "New Client (Not Yet Onboarded)".
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                          {availableServices.map((s) => {
                            const isSelected = selectedServiceIds.has(s.id);
                            return (
                              <div
                                key={s.id}
                                onClick={() => toggleServiceSelect(s.id)}
                                className={`p-3 rounded-xl border text-xs cursor-pointer transition-all ${
                                  isSelected
                                    ? 'bg-purple-50/50 dark:bg-purple-950/20 border-purple-500 ring-1 ring-purple-500/20 shadow-xs'
                                    : 'bg-surface-50 dark:bg-surface-900/40 border-surface-200 dark:border-surface-700/60 opacity-60 hover:opacity-100'
                                }`}
                              >
                                <div className="flex items-start justify-between gap-1 mb-1">
                                  <div className="flex items-center gap-1.5 font-bold text-surface-900 dark:text-white truncate">
                                    <input
                                      type="checkbox"
                                      checked={isSelected}
                                      onChange={() => {}}
                                      className="w-3.5 h-3.5 rounded text-purple-600 focus:ring-purple-500 accent-purple-600 cursor-pointer"
                                    />
                                    <span className="truncate">{s.service}</span>
                                  </div>
                                  <span className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${
                                    s.days_left <= 15 ? 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300' : 'bg-surface-200 text-surface-700 dark:bg-surface-700 dark:text-surface-300'
                                  }`}>
                                    {s.days_left}d left
                                  </span>
                                </div>
                                <div className="text-[11px] text-surface-400 truncate mb-1">
                                  {s.product || 'Standard Enterprise Edition'}
                                </div>
                                <div className="font-mono font-bold text-surface-900 dark:text-white">
                                  {formatCurrency(s.value)}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </>
                  )}
                </div>

                {/* 🌟 INTERACTIVE COMMERCIAL LINE ITEMS SCHEDULE (Editable Qty & Unit Rates) */}
                <div className="p-5 rounded-2xl bg-white dark:bg-surface-800/80 border border-surface-200 dark:border-surface-700/80 shadow-xs space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-surface-100 dark:border-surface-700/70">
                    <div>
                      <div className="flex items-center gap-2">
                        <Receipt className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                        <h3 className="text-sm font-bold text-surface-900 dark:text-white">
                          Commercial Line Items Schedule
                        </h3>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-100 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800">
                          {lineItems.length} {lineItems.length === 1 ? 'Line Item' : 'Line Items'}
                        </span>
                      </div>
                      <p className="text-[11px] text-surface-500 mt-0.5">
                        Adjust quantities, negotiate custom unit rates, or configure billing cycles. Totals recalculate in real-time.
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleAddCustomLineItem}
                        className="px-2.5 py-1.5 rounded-xl text-xs font-bold bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800 hover:bg-purple-100 dark:hover:bg-purple-900/40 transition-all flex items-center gap-1.5 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add Add-on / Line Item</span>
                      </button>
                      {availableServices.length > 0 && (
                        <button
                          type="button"
                          onClick={handleResetLineItems}
                          title="Reset rates to catalog baseline"
                          className="px-2.5 py-1.5 rounded-xl text-xs font-medium text-surface-500 hover:text-surface-800 dark:hover:text-surface-200 bg-surface-100 dark:bg-surface-700/60 transition-all flex items-center gap-1 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Reset Rates</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {lineItems.length === 0 ? (
                    <div className="py-12 text-center space-y-3">
                      <div className="w-12 h-12 mx-auto rounded-full bg-surface-100 dark:bg-surface-700/60 flex items-center justify-center text-surface-400">
                        <Receipt className="w-6 h-6" />
                      </div>
                      <p className="text-xs text-surface-500">
                        No services selected. Choose active services above or add a custom service line item.
                      </p>
                      <button
                        type="button"
                        onClick={handleAddCustomLineItem}
                        className="px-3 py-1.5 rounded-xl text-xs font-bold bg-purple-600 text-white shadow-xs inline-flex items-center gap-1.5"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add First Line Item</span>
                      </button>
                    </div>
                  ) : (
                    <div className="overflow-x-auto -mx-2 sm:mx-0">
                      <table className="w-full text-left text-xs min-w-[640px]">
                        <thead className="bg-surface-50 dark:bg-surface-900 text-surface-500 text-[11px] border-b border-surface-200 dark:border-surface-700">
                          <tr>
                            <th className="py-2.5 px-3 w-8 text-center text-surface-400">#</th>
                            <th className="py-2.5 px-3">Service &amp; Edition Description</th>
                            <th className="py-2.5 px-3 w-36">Term Plan</th>
                            <th className="py-2.5 px-3 w-32 text-center">Quantity (Seats/Lic)</th>
                            <th className="py-2.5 px-3 w-32 text-right">Unit Rate (₹)</th>
                            <th className="py-2.5 px-3 w-32 text-right">Line Total (₹)</th>
                            <th className="py-2.5 px-2 w-10 text-center"></th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-surface-100 dark:divide-surface-700/60">
                          {lineItems.map((item, idx) => (
                            <tr key={idx} className="group hover:bg-purple-50/60 dark:hover:bg-purple-950/30 transition-colors">
                              <td className="py-3 px-3 text-center text-surface-400 font-mono text-[11px]">
                                {idx + 1}
                              </td>

                              {/* Service & Product Details */}
                              <td className="py-3 px-3">
                                <div className="space-y-1">
                                  <div className="font-bold text-surface-900 dark:text-white flex items-center gap-1.5">
                                    <span>{item.service}</span>
                                    {item.isCustom && (
                                      <span className="px-1.5 py-0.2 rounded text-[9px] bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 font-bold">
                                        Custom
                                      </span>
                                    )}
                                  </div>
                                  <input
                                    type="text"
                                    value={item.product || ''}
                                    onChange={(e) => handleUpdateItemProduct(idx, e.target.value)}
                                    placeholder="e.g. Enterprise Edition / Addon Scope"
                                    className="w-full px-2.5 py-1.5 text-[11px] rounded-lg bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-surface-800 dark:text-surface-200 focus:outline-none focus:ring-1 focus:ring-purple-500 hover:border-purple-300 dark:hover:border-purple-700/60 transition-colors"
                                  />
                                  <div className="text-[10px] text-surface-400 font-mono">
                                    SAC / HSN: {item.hsnSac || '997331'}
                                  </div>
                                </div>
                              </td>

                              {/* Billing Term & Timeline */}
                              <td className="py-3 px-3">
                                <div className="space-y-1.5">
                                  <GlassSelect
                                    value={item.period || '1 Year (Annual)'}
                                    onChange={(_, val) => handleUpdateItemPeriod(idx, val)}
                                    options={[
                                      { value: '1 Year (Annual)', label: '1 Year (Annual)' },
                                      { value: '1 Month (Monthly)', label: '1 Month (Monthly)' },
                                      { value: '2 Years (Multi-Year)', label: '2 Years (Multi-Year)' },
                                      { value: '3 Years (Multi-Year)', label: '3 Years (Multi-Year)' },
                                      { value: 'Quarterly', label: 'Quarterly' },
                                      { value: 'One-Time Setup', label: 'One-Time Setup' },
                                    ]}
                                    size="sm"
                                    searchable={false}
                                    className="w-full min-w-[155px]"
                                  />
                                  <div className="flex items-center justify-between text-[10px] text-surface-500 bg-surface-50 dark:bg-surface-900 px-2 py-1 rounded-md border border-surface-200 dark:border-surface-700/60">
                                    <span>Start:</span>
                                    <input
                                      type="date"
                                      value={item.startDate || new Date().toISOString().split('T')[0]}
                                      onChange={(e) => handleUpdateItemDates(idx, 'startDate', e.target.value)}
                                      className="bg-transparent text-[10px] font-mono text-surface-800 dark:text-surface-200 focus:outline-none cursor-pointer"
                                    />
                                  </div>
                                  <div className="flex items-center gap-1 text-[10px] font-bold text-purple-600 dark:text-purple-400 bg-purple-50 dark:bg-purple-950/40 px-2 py-0.5 rounded-md border border-purple-200 dark:border-purple-800">
                                    <Calendar className="w-3 h-3 shrink-0 text-purple-500" />
                                    <span>Renews: {item.renewalDate || computeRenewalDate(item.startDate, item.period)}</span>
                                  </div>
                                </div>
                              </td>

                              {/* Quantity Stepper */}
                              <td className="py-3 px-3">
                                <div className="flex items-center justify-center border border-surface-200 dark:border-surface-700 rounded-lg overflow-hidden bg-surface-50 dark:bg-surface-900 hover:border-purple-300 dark:hover:border-purple-700/60 transition-colors shadow-2xs">
                                  <button
                                    type="button"
                                    onClick={() => handleUpdateItemQty(idx, Math.max(1, (parseInt(item.quantity, 10) || 1) - 1))}
                                    className="px-2.5 py-1.5 text-surface-500 hover:text-purple-600 dark:hover:text-purple-300 hover:bg-surface-200 dark:hover:bg-surface-800 active:scale-95 transition-all font-bold text-xs cursor-pointer select-none"
                                    title="Decrease Qty"
                                  >
                                    -
                                  </button>
                                  <input
                                    type="number"
                                    min="1"
                                    value={item.quantity}
                                    onChange={(e) => handleUpdateItemQty(idx, e.target.value)}
                                    className="w-14 py-1.5 text-center text-xs font-mono font-bold text-surface-900 dark:text-white bg-transparent focus:outline-none border-x border-surface-200 dark:border-surface-700 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => handleUpdateItemQty(idx, (parseInt(item.quantity, 10) || 1) + 1)}
                                    className="px-2.5 py-1.5 text-surface-500 hover:text-purple-600 dark:hover:text-purple-300 hover:bg-surface-200 dark:hover:bg-surface-800 active:scale-95 transition-all font-bold text-xs cursor-pointer select-none"
                                    title="Increase Qty"
                                  >
                                    +
                                  </button>
                                </div>
                              </td>

                              {/* Unit Rate (₹) */}
                              <td className="py-3 px-3 text-right">
                                <div className="relative inline-block w-full">
                                  <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-surface-400 font-medium text-xs">
                                    ₹
                                  </span>
                                  <input
                                    type="number"
                                    min="0"
                                    step="1"
                                    value={item.unitPrice}
                                    onChange={(e) => handleUpdateItemPrice(idx, e.target.value)}
                                    className="w-full pl-6 pr-2.5 py-1.5 text-right text-xs font-mono font-bold rounded-lg bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-surface-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-purple-500 hover:border-purple-300 dark:hover:border-purple-700/60 transition-colors [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                  />
                                </div>
                              </td>

                              {/* Line Total */}
                              <td className="py-3 px-3 text-right font-mono font-bold text-sm text-purple-600 dark:text-purple-400 whitespace-nowrap">
                                {formatCurrency(item.totalPrice)}
                              </td>

                              {/* Delete Action */}
                              <td className="py-3 px-2 text-center">
                                <button
                                  type="button"
                                  onClick={() => handleRemoveLineItem(idx)}
                                  className="p-1 rounded-lg text-surface-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 hover:scale-105 active:scale-95 transition-all cursor-pointer"
                                  title="Remove item"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>

                        {/* Table Summary Footer */}
                        <tfoot className="bg-surface-50 dark:bg-surface-900/70 border-t-2 border-surface-200 dark:border-surface-700 text-xs">
                          <tr>
                            <td colSpan={3} className="py-2.5 px-3 font-bold text-surface-700 dark:text-surface-300">
                              Total Active Subscriptions &amp; Services:
                            </td>
                            <td className="py-2.5 px-3 text-center font-mono font-black text-surface-900 dark:text-white">
                              {lineItems.reduce((acc, it) => acc + (parseInt(it.quantity, 10) || 0), 0)} Units
                            </td>
                            <td className="py-2.5 px-3 text-right font-semibold text-surface-500">
                              Gross Subtotal:
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-black text-sm text-surface-900 dark:text-white">
                              {formatCurrency(subtotal)}
                            </td>
                            <td></td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  )}
                </div>

                {/* 4. BALANCED 2-COLUMN SUMMARY & DISPATCH DECK */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                {/* Left Column (7 cols): AI Cover Pitch & Billing/Bank Details */}
                <div className="lg:col-span-7 space-y-3.5">
                  <div className="p-4 rounded-2xl bg-white dark:bg-surface-800/80 border border-surface-200 dark:border-surface-700/80 shadow-xs space-y-3">
                    <div className="flex items-center justify-between pb-2 border-b border-surface-100 dark:border-surface-700/70">
                      <div className="flex items-center gap-1.5">
                        <Sparkles className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                        <h3 className="text-xs font-bold text-surface-900 dark:text-white">Proposal Cover Note &amp; AI Pitch</h3>
                      </div>
                      <button
                        type="button"
                        onClick={handleGenerateAiPitch}
                        disabled={loadingAi}
                        className="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 text-white flex items-center gap-1 transition-all cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3 h-3 ${loadingAi ? 'animate-spin' : ''}`} />
                        <span>{loadingAi ? 'Synthesizing...' : 'Generate Pitch with Gemini'}</span>
                      </button>
                    </div>

                    {aiStrategy && (
                      <div className="p-2 rounded-xl bg-purple-50 dark:bg-purple-950/40 text-[11px] text-purple-900 dark:text-purple-200 border border-purple-200 dark:border-purple-800/60 leading-relaxed font-medium">
                        <strong>AI Strategy:</strong> {aiStrategy}
                      </div>
                    )}

                    <textarea
                      rows={3}
                      value={aiPitch}
                      onChange={(e) => setAiPitch(e.target.value)}
                      placeholder="Click 'Generate Pitch' to generate tailored executive proposal copy via Gemini..."
                      className="w-full p-2.5 rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-xs text-surface-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-purple-500"
                    />

                    {/* Address and Remittance in horizontal compact strip */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-surface-100 dark:border-surface-700/60">
                      <div>
                        <label className="block text-[10px] font-bold text-surface-500 uppercase tracking-wider mb-0.5">
                          Billing &amp; Delivery Address
                        </label>
                        <input
                          type="text"
                          value={clientBillingAddress}
                          onChange={(e) => setClientBillingAddress(e.target.value)}
                          placeholder="e.g. Corporate Towers, Tech Park, Chennai..."
                          className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-surface-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-purple-500"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold text-surface-500 uppercase tracking-wider mb-0.5">
                          Remittance Wire (HDFC Bank)
                        </label>
                        <div className="text-[11px] px-2.5 py-1.5 rounded-lg bg-surface-50 dark:bg-surface-900/60 border border-surface-200 dark:border-surface-700/60 font-mono text-surface-700 dark:text-surface-300 truncate">
                          A/C: <span className="font-bold text-purple-600 dark:text-purple-400">50200084920194</span> • IFSC: <span className="font-bold">HDFC0001234</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Right Column (5 cols): Financial Summary & Dispatch CTAs */}
                <div className="lg:col-span-5 space-y-3.5">
                  <div className="p-4 rounded-2xl bg-gradient-to-b from-purple-500/10 via-surface-50 to-white dark:from-purple-950/20 dark:via-surface-900 dark:to-surface-800 border border-purple-500/30 shadow-md space-y-3">
                    <div className="flex items-center justify-between pb-2 border-b border-surface-200 dark:border-surface-700/80">
                      <div className="flex items-center gap-2">
                        <Receipt className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                        <h3 className="text-xs font-black uppercase tracking-wider text-surface-900 dark:text-white">
                          Commercial Financial Summary
                        </h3>
                      </div>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-100 dark:bg-purple-900/50 text-purple-700 dark:text-purple-300 border border-purple-300 dark:border-purple-700">
                        INR Pricing
                      </span>
                    </div>

                    {/* Volume Consideration / Rebate Discount */}
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-surface-700 dark:text-surface-300">Volume Consideration:</span>
                      <div className="flex items-center gap-1.5">
                        <div className="flex items-center bg-surface-100 dark:bg-surface-800 p-0.5 rounded-lg">
                          <button
                            type="button"
                            onClick={() => setDiscountType('flat')}
                            className={`px-2 py-0.5 text-[10px] font-bold rounded-md transition-all cursor-pointer ${
                              discountType === 'flat'
                                ? 'bg-purple-600 text-white shadow-2xs'
                                : 'text-surface-500 hover:text-surface-900 dark:hover:text-white'
                            }`}
                          >
                            Flat ₹
                          </button>
                          <button
                            type="button"
                            onClick={() => setDiscountType('percent')}
                            className={`px-2 py-0.5 text-[10px] font-bold rounded-md transition-all cursor-pointer ${
                              discountType === 'percent'
                                ? 'bg-purple-600 text-white shadow-2xs'
                                : 'text-surface-500 hover:text-surface-900 dark:hover:text-white'
                            }`}
                          >
                            %
                          </button>
                        </div>
                        <div className="relative w-28">
                          <span className="absolute left-2 top-1/2 -translate-y-1/2 text-surface-400 font-medium text-xs">
                            {discountType === 'flat' ? '₹' : '%'}
                          </span>
                          <input
                            type="number"
                            min="0"
                            value={commercialDiscount}
                            onChange={(e) => setCommercialDiscount(Math.max(0, parseFloat(e.target.value) || 0))}
                            placeholder="0"
                            className="w-full pl-5 pr-2 py-1 text-xs font-mono font-bold rounded-lg bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-right text-surface-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-purple-500"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Financial Breakdown Table */}
                    <div className="space-y-1.5 pt-2 border-t border-surface-200 dark:border-surface-700/80 text-xs">
                      <div className="flex justify-between text-surface-600 dark:text-surface-400">
                        <span>Gross Line Items Subtotal:</span>
                        <span className="font-mono font-semibold text-surface-900 dark:text-white">{formatCurrency(subtotal)}</span>
                      </div>

                      {discountAmount > 0 && (
                        <div className="flex justify-between text-amber-600 dark:text-amber-400 font-medium">
                          <span>Rebate ({discountType === 'percent' ? `${commercialDiscount}%` : 'Flat'}):</span>
                          <span className="font-mono font-bold">- {formatCurrency(discountAmount)}</span>
                        </div>
                      )}

                      <div className="flex justify-between text-surface-600 dark:text-surface-400">
                        <span>Taxable Supply Value:</span>
                        <span className="font-mono font-semibold text-surface-900 dark:text-white">{formatCurrency(taxableAmount)}</span>
                      </div>

                      <div className="flex justify-between text-surface-600 dark:text-surface-400">
                        <span>Goods &amp; Services Tax ({taxPercent}%):</span>
                        <span className="font-mono font-semibold text-surface-900 dark:text-white">{formatCurrency(taxAmount)}</span>
                      </div>

                      {/* Net Payable Grand Total Box */}
                      <div className="pt-2 border-t border-purple-200 dark:border-purple-800/80">
                        <div className="p-3 rounded-xl bg-purple-50 dark:bg-purple-950/60 border border-purple-200 dark:border-purple-800 flex items-center justify-between">
                          <div>
                            <div className="text-[10px] font-black uppercase tracking-wider text-purple-700 dark:text-purple-300">
                              Net Payable Grand Total
                            </div>
                            <div className="text-[9px] text-surface-400">
                              Includes all taxes &amp; applicable levies
                            </div>
                          </div>
                          <div className="text-xl font-black font-mono text-purple-700 dark:text-purple-300">
                            {formatCurrency(grandTotal)}
                          </div>
                        </div>
                      </div>

                      {/* Amount in Words */}
                      <div className="p-2 rounded-lg bg-surface-100/70 dark:bg-surface-800/60 text-[10px] text-surface-600 dark:text-surface-300 italic font-serif">
                        {amountInWords}
                      </div>
                    </div>

                    {/* Dispatch and Preview Buttons */}
                    <div className="grid grid-cols-2 gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => setComposerSubTab('preview')}
                        className="py-2.5 px-3 rounded-xl font-bold text-xs bg-surface-100 hover:bg-surface-200 dark:bg-surface-700/70 dark:hover:bg-surface-700 text-surface-800 dark:text-surface-200 flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Preview Document</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleSendQuotation}
                        disabled={sendingQuote || lineItems.length === 0}
                        className="py-2.5 px-3 rounded-xl font-bold text-xs bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 text-white flex items-center justify-center gap-1.5 shadow-md shadow-purple-600/30 transition-all cursor-pointer disabled:opacity-50"
                      >
                        <Send className={`w-3.5 h-3.5 ${sendingQuote ? 'animate-bounce' : ''}`} />
                        <span>{sendingQuote ? 'Dispatching...' : 'Dispatch Quote'}</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            /* ───────────────────────────────────────────────────────────── */
            /* VIEW 2.2: LIVE EXECUTIVE B2B CLIENT DOCUMENT & EMAIL PREVIEW */
            /* ───────────────────────────────────────────────────────────── */
            <div className="max-w-4xl mx-auto space-y-6 animate-in fade-in zoom-in-95">
              {/* Header Action Bar */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-800 shadow-xs">
                <div>
                  <div className="flex items-center gap-2">
                    <FileText className="w-4 h-4 text-purple-600" />
                    <h3 className="font-bold text-sm text-surface-900 dark:text-white">
                      Executive Commercial Letterhead &amp; Email Dispatch Preview
                    </h3>
                  </div>
                  <p className="text-xs text-surface-500 mt-0.5">
                    Subject: Renewal Quotation #QT-2026-PREVIEW – {selectedClientName || 'Client Name'} [Action Required]
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setComposerSubTab('edit')}
                    className="px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-700 dark:text-surface-300 transition-all cursor-pointer"
                  >
                    &larr; Back to Builder
                  </button>
                  <button
                    type="button"
                    onClick={handleSendQuotation}
                    disabled={sendingQuote || lineItems.length === 0}
                    className="px-4 py-1.5 rounded-xl text-xs font-bold bg-purple-600 hover:bg-purple-700 text-white shadow-md shadow-purple-600/30 transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Send className={`w-3.5 h-3.5 ${sendingQuote ? 'animate-bounce' : ''}`} />
                    <span>{sendingQuote ? 'Transmitting...' : 'Transmit Now'}</span>
                  </button>
                </div>
              </div>

              {/* Official Corporate Letterhead Document Container */}
              <div className="rounded-2xl border border-surface-200 dark:border-surface-800 p-6 sm:p-10 bg-white dark:bg-surface-900 shadow-xl space-y-8">
                {/* 1. Corporate Header & Document Title */}
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-6 border-b-2 border-surface-200 dark:border-surface-700">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2.5">
                      <div className="w-9 h-9 rounded-xl bg-purple-600 flex items-center justify-center text-white font-black text-lg shadow-md shadow-purple-600/30">
                        M
                      </div>
                      <div>
                        <div className="font-black text-lg text-surface-900 dark:text-white tracking-wide">
                          MARSLAB TECHNOLOGIES PVT LTD
                        </div>
                        <div className="text-[11px] text-surface-400 font-medium">
                          Enterprise Cloud, SaaS &amp; Infrastructure Solutions
                        </div>
                      </div>
                    </div>
                    <div className="text-[10px] text-surface-500 leading-relaxed pt-1">
                      Olympia Tech Park, Guindy, Chennai - 600032, Tamil Nadu, India<br />
                      GSTIN: <strong>33AAECM4820F1ZV</strong> | CIN: <strong>U72900TN2022PTC148921</strong> | billing@marslab.work
                    </div>
                  </div>

                  <div className="text-left sm:text-right space-y-1">
                    <span className="inline-block px-3 py-1 rounded-full text-xs font-black uppercase tracking-wider bg-purple-100 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border border-purple-300 dark:border-purple-800">
                      Commercial Renewal Quotation
                    </span>
                    <div className="font-mono font-bold text-sm text-surface-900 dark:text-white pt-1">
                      {parentQuote ? `Quotation #${parentQuote.quotation_number} (Rev)` : 'Quotation #QT-2026-PREVIEW'}
                    </div>
                    <div className="text-xs text-surface-500">
                      Date: <strong>{new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</strong>
                    </div>
                    <div className="text-xs text-purple-600 dark:text-purple-400 font-semibold">
                      Valid Until: <strong>{new Date(Date.now() + validUntilDays * 24 * 60 * 60 * 1000).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</strong>
                    </div>
                  </div>
                </div>

                {/* 2. Client & Procurement Grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4 rounded-xl bg-surface-50 dark:bg-surface-950/60 border border-surface-200 dark:border-surface-800 text-xs">
                  <div>
                    <div className="text-[10px] font-bold text-surface-400 uppercase tracking-wider mb-1 flex items-center gap-1">
                      <Building2 className="w-3 h-3 text-purple-500" />
                      <span>Billed To / Client Entity:</span>
                    </div>
                    <div className="font-bold text-sm text-surface-900 dark:text-white">
                      {selectedClientName || 'Client Name Pvt Ltd'}
                    </div>
                    {clientContactPerson && (
                      <div className="text-surface-600 dark:text-surface-300 font-medium">
                        Attn: {clientContactPerson}
                      </div>
                    )}
                    <div className="text-surface-500 font-mono text-[11px] mt-0.5">
                      Email: {clientEmail || 'client@company.com'}
                    </div>
                    <div className="text-surface-500 font-mono text-[11px]">
                      GSTIN: {clientGstin || '33AABCA4821F1Z5'}
                    </div>
                    {clientBillingAddress && (
                      <div className="text-surface-500 text-[11px] mt-1 leading-snug">
                        {clientBillingAddress}
                      </div>
                    )}
                  </div>

                  <div className="space-y-1 text-surface-600 dark:text-surface-300">
                    <div className="text-[10px] font-bold text-surface-400 uppercase tracking-wider mb-1 flex items-center gap-1">
                      <FileCheck2 className="w-3 h-3 text-purple-500" />
                      <span>Commercial Schedule Coordinates:</span>
                    </div>
                    <div>
                      <span className="text-surface-400">Payment Terms:</span>{' '}
                      <strong className="text-surface-900 dark:text-white">{paymentTerms}</strong>
                    </div>
                    <div>
                      <span className="text-surface-400">Provisioning SLA:</span>{' '}
                      <strong className="text-surface-900 dark:text-white">{deliveryTimeline}</strong>
                    </div>
                    <div>
                      <span className="text-surface-400">Sales Representative:</span>{' '}
                      <strong className="text-surface-900 dark:text-white">{salesEmail || 'sales@marslab.work'}</strong>
                    </div>
                    <div>
                      <span className="text-surface-400">Currency / Place of Supply:</span>{' '}
                      <strong className="text-surface-900 dark:text-white">INR (₹) / Tamil Nadu (33)</strong>
                    </div>
                  </div>
                </div>

                {/* 3. Cover Letter / Executive Note */}
                <div className="text-xs text-surface-700 dark:text-surface-300 space-y-2">
                  <p className="font-semibold text-surface-900 dark:text-white">
                    Dear {clientContactPerson || selectedClientName || 'Valued Client'},
                  </p>
                  {aiPitch ? (
                    <div className="p-4 rounded-xl bg-purple-50/70 dark:bg-purple-950/30 border border-purple-200 dark:border-purple-800 text-surface-800 dark:text-surface-200 whitespace-pre-wrap leading-relaxed">
                      {aiPitch}
                    </div>
                  ) : (
                    <p className="leading-relaxed">
                      We appreciate your continued partnership with Marslab Technologies. Ahead of your upcoming contract expiration, we are pleased to furnish our official commercial quotation for seamless service renewal without interruption. Below is our line items schedule detailing the quantities, unit rates, and applicable tax schedules.
                    </p>
                  )}
                </div>

                {/* 4. Commercial Line Items Schedule */}
                <div className="overflow-x-auto rounded-xl border border-surface-200 dark:border-surface-800">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-surface-100 dark:bg-surface-800 text-surface-600 dark:text-surface-300 text-[11px] font-bold">
                      <tr>
                        <th className="py-2.5 px-3 w-8 text-center">#</th>
                        <th className="py-2.5 px-3">Service &amp; Edition Description</th>
                        <th className="py-2.5 px-3 text-center">SAC</th>
                        <th className="py-2.5 px-3">Billing Term</th>
                        <th className="py-2.5 px-3 text-center">Qty</th>
                        <th className="py-2.5 px-3 text-right">Unit Rate (₹)</th>
                        <th className="py-2.5 px-3 text-right">Total Amount (₹)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-surface-100 dark:divide-surface-800">
                      {lineItems.map((it, idx) => (
                        <tr key={idx} className="hover:bg-purple-50/60 dark:hover:bg-purple-950/30 transition-colors">
                          <td className="py-2.5 px-3 text-center font-mono text-surface-400">{idx + 1}</td>
                          <td className="py-2.5 px-3">
                            <strong className="text-surface-900 dark:text-white block">{it.service}</strong>
                            {it.product && <span className="text-[10px] text-surface-400">{it.product}</span>}
                          </td>
                          <td className="py-2.5 px-3 text-center font-mono text-[10px] text-surface-400">{it.hsnSac || '997331'}</td>
                          <td className="py-2.5 px-3 text-surface-500">{it.period || '1 Year'}</td>
                          <td className="py-2.5 px-3 text-center font-mono font-bold text-surface-900 dark:text-white">{it.quantity}</td>
                          <td className="py-2.5 px-3 text-right font-mono font-medium">{formatCurrency(it.unitPrice)}</td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold text-surface-900 dark:text-white">{formatCurrency(it.totalPrice)}</td>
                        </tr>
                      ))}
                    </tbody>

                    {/* Financial Summary */}
                    <tfoot className="divide-y divide-surface-100 dark:divide-surface-800 bg-surface-50 dark:bg-surface-950/40 text-xs">
                      <tr>
                        <td colSpan={5} className="py-2 px-3 text-right font-semibold text-surface-500">Gross Line Items Subtotal:</td>
                        <td colSpan={2} className="py-2 px-3 text-right font-mono font-bold text-surface-900 dark:text-white">{formatCurrency(subtotal)}</td>
                      </tr>
                      {discountAmount > 0 && (
                        <tr className="text-amber-600 dark:text-amber-400">
                          <td colSpan={5} className="py-1.5 px-3 text-right font-medium">Commercial Consideration / Rebate:</td>
                          <td colSpan={2} className="py-1.5 px-3 text-right font-mono font-bold">- {formatCurrency(discountAmount)}</td>
                        </tr>
                      )}
                      <tr>
                        <td colSpan={5} className="py-1.5 px-3 text-right font-semibold text-surface-500">Net Taxable Supply Value:</td>
                        <td colSpan={2} className="py-1.5 px-3 text-right font-mono font-bold text-surface-900 dark:text-white">{formatCurrency(taxableAmount)}</td>
                      </tr>
                      <tr>
                        <td colSpan={5} className="py-1.5 px-3 text-right font-semibold text-surface-500">Applicable GST ({taxPercent}%):</td>
                        <td colSpan={2} className="py-1.5 px-3 text-right font-mono font-bold text-surface-900 dark:text-white">{formatCurrency(taxAmount)}</td>
                      </tr>
                      <tr className="bg-purple-50 dark:bg-purple-950/60 font-black text-sm text-purple-900 dark:text-purple-200">
                        <td colSpan={5} className="py-3 px-3 text-right">Net Grand Total (incl. GST):</td>
                        <td colSpan={2} className="py-3 px-3 text-right font-mono text-base text-purple-600 dark:text-purple-400">
                          {formatCurrency(grandTotal)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>

                {/* 5. Amount in Words Banner */}
                <div className="p-3 rounded-xl bg-surface-50 dark:bg-surface-950/80 border border-surface-200 dark:border-surface-800 text-xs">
                  <span className="text-[10px] font-bold text-surface-400 uppercase tracking-wider block mb-0.5">
                    Total Amount Chargeable (in words):
                  </span>
                  <div className="font-serif italic font-bold text-surface-900 dark:text-white text-sm">
                    {amountInWords}
                  </div>
                </div>

                {/* 6. Bank Remittance Details & Standard Corporate Terms */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 text-xs">
                  <div className="p-3.5 rounded-xl border border-surface-200 dark:border-surface-800 bg-surface-50/50 dark:bg-surface-950/30 space-y-1.5">
                    <div className="font-bold text-surface-900 dark:text-white flex items-center gap-1.5">
                      <CreditCard className="w-3.5 h-3.5 text-purple-600" />
                      <span>Remittance Wire Coordinates (NEFT / RTGS)</span>
                    </div>
                    <div className="text-[11px] text-surface-600 dark:text-surface-300 space-y-0.5">
                      <div>A/C Name: <strong>MARSLAB TECHNOLOGIES PVT LTD</strong></div>
                      <div>Bank: <strong>HDFC Bank Ltd</strong> | Branch: Anna Salai, Chennai</div>
                      <div>Current A/C: <strong className="font-mono text-purple-600 dark:text-purple-400">50200084920194</strong></div>
                      <div>IFSC: <strong className="font-mono">HDFC0001234</strong> | UPI: <strong>marslab@hdfcbank</strong></div>
                    </div>
                  </div>

                  <div className="p-3.5 rounded-xl border border-surface-200 dark:border-surface-800 bg-surface-50/50 dark:bg-surface-950/30 space-y-1 text-[11px] text-surface-600 dark:text-surface-400">
                    <div className="font-bold text-surface-900 dark:text-white flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                      <span>Standard Corporate Terms &amp; Conditions</span>
                    </div>
                    <ul className="list-disc pl-4 space-y-0.5 text-[10px]">
                      <li>Quotation remains binding for {validUntilDays} calendar days from issuance.</li>
                      <li>Payment Terms: {paymentTerms}. Standard Tax Invoice issued on PO.</li>
                      <li>Uninterrupted continuity: Licenses provisioned without blackout.</li>
                    </ul>
                  </div>
                </div>

                {/* 7. Authorized Signature Block */}
                <div className="pt-4 flex items-end justify-between border-t border-surface-200 dark:border-surface-800">
                  <div className="text-[10px] text-surface-400">
                    Generated securely by Marslab Intelligence Quotation System.<br />
                    System Timestamp: {new Date().toISOString()}
                  </div>
                  <div className="text-right space-y-1">
                    <div className="text-xs font-bold text-surface-900 dark:text-white">
                      For MARSLAB TECHNOLOGIES PVT LTD
                    </div>
                    <div className="h-10 flex items-center justify-end">
                      <span className="font-serif italic text-purple-600 font-bold text-sm tracking-wide">
                        [Authorized Signatory]
                      </span>
                    </div>
                    <div className="text-[10px] text-surface-400 font-medium">
                      Commercial Contracts &amp; Renewals Desk
                    </div>
                  </div>
                </div>

                {/* 8. Simulated Email Decision Buttons */}
                <div className="pt-4 border-t-2 border-dashed border-surface-200 dark:border-surface-800 text-center space-y-2">
                  <div className="text-[11px] font-bold text-surface-400 uppercase tracking-wider">
                    Interactive Client Action Buttons in Dispatch Email:
                  </div>
                  <div className="flex items-center justify-center gap-3">
                    <span className="px-5 py-2.5 rounded-xl text-xs font-bold bg-emerald-600 text-white shadow-sm inline-flex items-center gap-1.5 pointer-events-none">
                      <Check className="w-3.5 h-3.5" /> Agree &amp; Accept Quotation
                    </span>
                    <span className="px-5 py-2.5 rounded-xl text-xs font-bold bg-rose-600/20 text-rose-500 border border-rose-500/40 inline-flex items-center gap-1.5 pointer-events-none">
                      <X className="w-3.5 h-3.5" /> Decline / Request Revision
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ───────────────────────────────────────────────────────────── */}
      {/* VIEW 3: AI COUNTER-NEGOTIATION DESK */}
      {/* ───────────────────────────────────────────────────────────── */}
      {activeTab === 'counter' && (
        <div className="space-y-6">
          <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <Award className="w-6 h-6 text-amber-500 flex-shrink-0" />
              <div>
                <h3 className="font-bold text-sm text-surface-900 dark:text-white">
                  Client Negotiation &amp; Objection Resolution Desk
                </h3>
                <p className="text-xs text-surface-500">
                  Clients who requested price adjustments or declined initial terms. AI helps devise data-backed compromise concessions.
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* List of quotes with feedback */}
            <div className="space-y-3">
              <h4 className="text-xs font-bold uppercase tracking-wider text-surface-500">
                Pending Client Objections ({quotations.filter((q) => q.status === 'disagreed' || q.client_feedback).length})
              </h4>
              {quotations.filter((q) => q.status === 'disagreed' || q.client_feedback).length === 0 ? (
                <div className="p-8 rounded-2xl bg-white dark:bg-surface-800 border border-surface-200 dark:border-surface-700 text-center text-xs text-surface-400">
                  No active declined quotes or client objections. All quotes are either accepted or pending.
                </div>
              ) : (
                quotations
                  .filter((q) => q.status === 'disagreed' || q.client_feedback)
                  .map((q) => (
                    <div
                      key={q.id}
                      onClick={() => handleTriggerCounterPitch(q)}
                      className={`p-4 rounded-2xl border text-xs cursor-pointer transition-all ${
                        counterTargetQuote?.id === q.id
                          ? 'bg-purple-50 dark:bg-purple-950/30 border-purple-500 ring-2 ring-purple-500/20 shadow-md'
                          : 'bg-white dark:bg-surface-800 border-surface-200 dark:border-surface-700 hover:border-purple-300'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-2">
                        <span className="font-mono font-bold text-purple-600 dark:text-purple-400">
                          {q.quotation_number}
                        </span>
                        <span className="font-mono font-bold text-surface-900 dark:text-white">
                          {formatCurrency(q.grand_total)}
                        </span>
                      </div>
                      <div className="font-bold text-surface-900 dark:text-white mb-1">
                        {q.client_name}
                      </div>
                      <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/40 text-[11px] text-rose-800 dark:text-rose-300 italic mb-2">
                        "{q.client_feedback || 'Client requested discount review.'}"
                      </div>
                      <div className="flex items-center justify-between text-[10px] text-surface-400">
                        <span>Recv: {formatDate(q.responded_at || q.updated_at)}</span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleTriggerCounterPitch(q);
                          }}
                          className="text-purple-600 dark:text-purple-400 font-bold flex items-center gap-1 hover:underline cursor-pointer text-xs"
                        >
                          Synthesize Counter &rarr;
                        </button>
                      </div>
                    </div>
                  ))
              )}
            </div>

            {/* AI Counter-Proposal Synthesis Panel */}
            <div className="p-5 rounded-2xl bg-white dark:bg-surface-800 border border-surface-200 dark:border-surface-700 shadow-sm space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-surface-100 dark:border-surface-700">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                  <h4 className="font-bold text-xs text-surface-900 dark:text-white">
                    AI Counter-Concession Strategy
                  </h4>
                </div>
                {loadingCounter && (
                  <span className="text-xs text-purple-600 flex items-center gap-1">
                    <RefreshCw className="w-3 h-3 animate-spin" /> Evaluating...
                  </span>
                )}
              </div>

              {counterResult ? (
                <div className="space-y-4">
                  <div className="p-3 rounded-xl bg-purple-50 dark:bg-purple-950/30 border border-purple-200 dark:border-purple-800 text-xs text-purple-900 dark:text-purple-200">
                    <div className="font-bold mb-1">Recommended Concession:</div>
                    <p>{counterResult.strategyNote}</p>
                    <div className="mt-2 text-sm font-black text-purple-700 dark:text-purple-300 font-mono">
                      Proposed Concession Discount: {counterResult.recommendedDiscount}%
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-surface-700 dark:text-surface-300 mb-1">
                      Drafted Counter-Pitch Message
                    </label>
                    <div className="p-3.5 rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-xs text-surface-800 dark:text-surface-200 whitespace-pre-wrap leading-relaxed">
                      {counterResult.counterProposal}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleApplyCounterToComposer}
                    className="w-full py-2.5 rounded-xl font-bold text-xs bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 text-white flex items-center justify-center gap-2 shadow-md cursor-pointer"
                  >
                    <Check className="w-4 h-4" />
                    <span>Apply Counter-Proposal to Quote Revision</span>
                  </button>
                </div>
              ) : (
                <div className="py-16 text-center text-xs text-surface-400">
                  <Award className="w-8 h-8 mx-auto mb-2 text-surface-300 dark:text-surface-600" />
                  Select any client objection on the left to generate an AI counter-negotiation concession.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Revision Comparison Modal */}
      {compareModalOpen && compareData && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in">
          <div className="bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-800 rounded-3xl max-w-2xl w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-surface-100 dark:border-surface-800">
              <div className="flex items-center gap-2 font-bold text-sm text-surface-900 dark:text-white">
                <GitCompare className="w-4 h-4 text-purple-600" />
                <span>Quotation Revision Diff</span>
              </div>
              <button
                onClick={() => setCompareModalOpen(false)}
                className="p-1 text-surface-400 hover:text-surface-600 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 p-3 rounded-2xl bg-surface-50 dark:bg-surface-800/50 text-xs">
              <div>
                <span className="text-surface-400 block text-[10px]">Previous Total (v{compareData.previous?.version || 1})</span>
                <span className="font-mono font-bold text-sm line-through text-surface-500">
                  {formatCurrency(compareData.previous?.grand_total)}
                </span>
              </div>
              <div>
                <span className="text-surface-400 block text-[10px]">Revised Total (v{compareData.current?.version || 2})</span>
                <span className="font-mono font-bold text-sm text-purple-600 dark:text-purple-400">
                  {formatCurrency(compareData.current?.grand_total)}
                </span>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-purple-50 dark:bg-purple-950/30 border border-purple-200 dark:border-purple-800 text-xs text-purple-900 dark:text-purple-200">
              <strong>Client Savings:</strong> {formatCurrency(Math.abs(compareData.grandTotalDelta))} ({compareData.grandTotalDeltaPct}%)
            </div>

            {compareData.feedbackAddressed && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/40 text-xs text-rose-800 dark:text-rose-300 italic">
                <strong>Feedback Addressed:</strong> "{compareData.feedbackAddressed}"
              </div>
            )}

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setCompareModalOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-surface-200 dark:bg-surface-700 text-surface-800 dark:text-surface-200 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Quotation Dispatch Audit & Inspector Modal */}
      {auditModalQuote && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-md p-4 animate-in fade-in overflow-y-auto">
          <div className="bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-800 rounded-3xl max-w-4xl w-full p-6 shadow-2xl space-y-5 my-8 max-h-[90vh] overflow-y-auto custom-scrollbar">
            {/* Modal Header */}
            <div className="flex items-center justify-between pb-3.5 border-b border-surface-100 dark:border-surface-800">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-purple-100 dark:bg-purple-950/60 text-purple-600 dark:text-purple-300 flex items-center justify-center font-bold">
                  <FileText className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-extrabold text-base text-surface-900 dark:text-white font-mono">
                      {auditModalQuote.quotation_number}
                    </h3>
                    {auditModalQuote.version > 1 && (
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-purple-100 text-purple-800 dark:bg-purple-900/40 dark:text-purple-300">
                        Version {auditModalQuote.version}
                      </span>
                    )}
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      auditModalQuote.status === 'agreed'
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-300'
                        : auditModalQuote.status === 'disagreed'
                        ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-300'
                        : auditModalQuote.status === 'superseded'
                        ? 'bg-surface-100 text-surface-600 dark:bg-surface-700 dark:text-surface-300'
                        : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-300'
                    }`}>
                      {auditModalQuote.status.toUpperCase()}
                    </span>
                  </div>
                  <p className="text-xs text-surface-500 mt-0.5">
                    Dispatched on {formatDateTimeDetailed(auditModalQuote.created_at)}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setAuditModalQuote(null)}
                className="p-1.5 text-surface-400 hover:text-surface-600 dark:hover:text-surface-200 rounded-xl hover:bg-surface-100 dark:hover:bg-surface-800 cursor-pointer transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Profile Overview (3 columns) */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {/* Card 1: Sender / Dispatch Profile */}
              <div className="p-3.5 rounded-2xl bg-surface-50 dark:bg-surface-800/60 border border-surface-200 dark:border-surface-700/60 space-y-1.5 text-xs">
                <div className="flex items-center gap-1.5 font-bold text-surface-700 dark:text-surface-300 pb-1 border-b border-surface-200/60 dark:border-surface-700/50">
                  <UserCheck className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
                  <span>Dispatched By (Sender)</span>
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <div
                    className="w-7 h-7 rounded-lg flex items-center justify-center text-white text-xs font-bold shrink-0"
                    style={{ backgroundColor: auditModalQuote.sender_avatar || '#8b5cf6' }}
                  >
                    {(auditModalQuote.sender_name || 'U').charAt(0).toUpperCase()}
                  </div>
                  <div className="truncate">
                    <div className="font-bold text-surface-900 dark:text-white truncate">
                      {auditModalQuote.sender_name}
                    </div>
                    <div className="text-[11px] text-surface-400 truncate">
                      {auditModalQuote.sender_email}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 pt-1">
                  <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-purple-100 text-purple-800 dark:bg-purple-900/40 dark:text-purple-300">
                    {auditModalQuote.sender_role || 'Sales Rep'}
                  </span>
                  {auditModalQuote.department_name && (
                    <span className="px-1.5 py-0.2 rounded text-[9px] font-medium bg-surface-200 dark:bg-surface-700 text-surface-700 dark:text-surface-300 truncate">
                      {auditModalQuote.department_name}
                    </span>
                  )}
                </div>
              </div>

              {/* Card 2: Client Profile */}
              <div className="p-3.5 rounded-2xl bg-surface-50 dark:bg-surface-800/60 border border-surface-200 dark:border-surface-700/60 space-y-1.5 text-xs">
                <div className="flex items-center gap-1.5 font-bold text-surface-700 dark:text-surface-300 pb-1 border-b border-surface-200/60 dark:border-surface-700/50">
                  <Building2 className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
                  <span>Client &amp; Recipient</span>
                </div>
                <div className="font-bold text-surface-900 dark:text-white pt-1 truncate">
                  {auditModalQuote.client_name}
                </div>
                <div className="text-[11px] text-surface-500 truncate">
                  To: <strong>{auditModalQuote.client_email}</strong>
                </div>
                {auditModalQuote.sales_email && (
                  <div className="text-[11px] text-surface-400 truncate">
                    CC: {auditModalQuote.sales_email}
                  </div>
                )}
              </div>

              {/* Card 3: Dispatch Coordinates & Validity */}
              <div className="p-3.5 rounded-2xl bg-surface-50 dark:bg-surface-800/60 border border-surface-200 dark:border-surface-700/60 space-y-1.5 text-xs">
                <div className="flex items-center gap-1.5 font-bold text-surface-700 dark:text-surface-300 pb-1 border-b border-surface-200/60 dark:border-surface-700/50">
                  <Clock className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
                  <span>Validity &amp; Response</span>
                </div>
                <div className="text-[11px] text-surface-500 pt-1">
                  Valid Until: <strong>{auditModalQuote.valid_until ? formatDate(auditModalQuote.valid_until) : '15 Days'}</strong>
                </div>
                <div className="text-[11px] text-surface-500">
                  Decision: <strong>{auditModalQuote.responded_at ? formatDateTimeDetailed(auditModalQuote.responded_at) : 'Awaiting Client Action'}</strong>
                </div>
                {auditModalQuote.is_sent_today && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded text-[9px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800">
                    Dispatched Today
                  </span>
                )}
              </div>
            </div>

            {/* Server & Line Items Table */}
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-xs font-bold text-surface-900 dark:text-white">
                <Server className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                <span>Quoted Server &amp; Service Line Items</span>
              </div>
              <div className="overflow-x-auto rounded-xl border border-surface-200 dark:border-surface-700 text-xs">
                <table className="w-full text-left">
                  <thead className="bg-surface-50 dark:bg-surface-800/80 text-surface-500 text-[10px] font-bold border-b border-surface-200 dark:border-surface-700">
                    <tr>
                      <th className="py-2 px-3 w-8">#</th>
                      <th className="py-2 px-3">Service / Server Description</th>
                      <th className="py-2 px-3 w-28">Term Plan</th>
                      <th className="py-2 px-3 w-20 text-center">Qty</th>
                      <th className="py-2 px-3 w-28 text-right">Unit Rate (₹)</th>
                      <th className="py-2 px-3 w-28 text-right">Line Total (₹)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-surface-100 dark:divide-surface-700/60">
                    {(typeof auditModalQuote.items === 'string'
                      ? JSON.parse(auditModalQuote.items)
                      : (auditModalQuote.items || [])
                    ).map((it, idx) => (
                      <tr key={idx} className="hover:bg-purple-50/20">
                        <td className="py-2.5 px-3 font-mono text-[10px] text-surface-400">{idx + 1}</td>
                        <td className="py-2.5 px-3">
                          <div className="font-bold text-surface-900 dark:text-white">{it.service}</div>
                          {it.product && <div className="text-[10px] text-surface-400">{it.product}</div>}
                        </td>
                        <td className="py-2.5 px-3 text-surface-600 dark:text-surface-300">{it.period || 'Annual'}</td>
                        <td className="py-2.5 px-3 text-center font-mono font-bold">{it.quantity || 1}</td>
                        <td className="py-2.5 px-3 text-right font-mono">{formatCurrency(it.unitPrice || 0)}</td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-purple-600 dark:text-purple-400">
                          {formatCurrency(it.totalPrice || ((it.unitPrice || 0) * (it.quantity || 1)))}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Financial Summary */}
            <div className="p-3.5 rounded-2xl bg-surface-50 dark:bg-surface-800/60 border border-surface-200 dark:border-surface-700/60 flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5">
                <span className="text-[10px] text-surface-400 uppercase font-bold tracking-wider">Net Commercial Value</span>
                <div className="text-xl font-black font-mono text-purple-700 dark:text-purple-300">
                  {formatCurrency(auditModalQuote.grand_total)}
                </div>
                <div className="text-[10px] text-surface-500 italic font-serif">
                  {numberToIndianWords(auditModalQuote.grand_total)}
                </div>
              </div>
              <div className="flex items-center gap-4 text-xs">
                <div>
                  <span className="text-surface-400 text-[10px] block">Gross Subtotal:</span>
                  <span className="font-mono font-bold text-surface-800 dark:text-surface-200">
                    {formatCurrency(auditModalQuote.subtotal)}
                  </span>
                </div>
                <div>
                  <span className="text-surface-400 text-[10px] block">GST ({auditModalQuote.tax_percent}%):</span>
                  <span className="font-mono font-bold text-surface-800 dark:text-surface-200">
                    {formatCurrency(auditModalQuote.tax_amount)}
                  </span>
                </div>
              </div>
            </div>

            {/* Proposal Pitch & Strategy */}
            {auditModalQuote.ai_pitch && (
              <div className="space-y-1.5 text-xs">
                <div className="flex items-center gap-1.5 font-bold text-surface-700 dark:text-surface-300">
                  <Sparkles className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
                  <span>Proposal Pitch Used by Specialist</span>
                </div>
                <div className="p-3 rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-surface-800 dark:text-surface-200 text-xs whitespace-pre-wrap leading-relaxed">
                  {auditModalQuote.ai_pitch}
                </div>
              </div>
            )}

            {/* Client Feedback Remarks */}
            {auditModalQuote.client_feedback && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/40 text-xs text-rose-800 dark:text-rose-300">
                <strong>Client Remarks &amp; Feedback:</strong> "{auditModalQuote.client_feedback}"
              </div>
            )}

            {/* Modal Action Footer */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-surface-100 dark:border-surface-800">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleCopyLink(auditModalQuote.response_token)}
                  className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-700 dark:text-surface-300 flex items-center gap-1.5 transition-all cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy Client URL</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handleResend(auditModalQuote);
                    setAuditModalQuote(null);
                  }}
                  className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300 hover:bg-blue-100 rounded-xl flex items-center gap-1.5 transition-all cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Resend Email</span>
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    // Populate composer preview
                    setSelectedClientName(auditModalQuote.client_name);
                    setLineItems(
                      typeof auditModalQuote.items === 'string'
                        ? JSON.parse(auditModalQuote.items)
                        : (auditModalQuote.items || [])
                    );
                    setComposerSubTab('preview');
                    setActiveTab('compose');
                    setAuditModalQuote(null);
                  }}
                  className="px-3.5 py-1.5 rounded-xl text-xs font-bold bg-purple-600 hover:bg-purple-700 text-white flex items-center gap-1.5 shadow-sm cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>View Official Letterhead Document</span>
                </button>
                <button
                  type="button"
                  onClick={() => setAuditModalQuote(null)}
                  className="px-3.5 py-1.5 rounded-xl text-xs font-bold bg-surface-200 hover:bg-surface-300 dark:bg-surface-700 dark:hover:bg-surface-600 text-surface-800 dark:text-surface-200 cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
