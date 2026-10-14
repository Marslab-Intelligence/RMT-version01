import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  X, Search, Settings, RefreshCw, HelpCircle, Plus, Trash2,
  Upload, Layers, Calculator, Info, Check, AlertCircle, FileText, Eye,
  UserPlus, Building2, ChevronDown, Calendar, Clock, Sparkles, MapPin,
  CheckCircle2, DollarSign, Percent, ArrowRight, ShieldCheck, Mail, Phone,
  FileCheck, Tag, Briefcase, FileSpreadsheet, Paperclip, ChevronRight,
  Printer, Download, Maximize2, Columns, LayoutGrid, TrendingUp, Copy
} from 'lucide-react';
import toast from 'react-hot-toast';
import ZohoQuotePaper from './ZohoQuotePaper';
import ServiceCombobox from './ServiceCombobox';
import { useAuth } from '../../context/AuthContext';

function numberToIndianWords(num) {
  if (!num || isNaN(num) || num <= 0) return 'Zero Rupees Only';
  const a = ['', 'One ', 'Two ', 'Three ', 'Four ', 'Five ', 'Six ', 'Seven ', 'Eight ', 'Nine ', 'Ten ', 'Eleven ', 'Twelve ', 'Thirteen ', 'Fourteen ', 'Fifteen ', 'Sixteen ', 'Seventeen ', 'Eighteen ', 'Nineteen '];
  const b = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  const inWords = (n) => {
    let str = '';
    if (n > 99) {
      str += a[Math.floor(n / 100)] + 'Hundred ';
      n %= 100;
    }
    if (n > 19) {
      str += b[Math.floor(n / 10)] + ' ' + a[n % 10];
    } else if (n > 0) {
      str += a[n];
    }
    return str;
  };

  const integerPart = Math.floor(num);
  let crore = Math.floor(integerPart / 10000000);
  let remainder = integerPart % 10000000;
  let lakh = Math.floor(remainder / 100000);
  remainder %= 100000;
  let thousand = Math.floor(remainder / 1000);
  remainder %= 1000;
  let hundred = remainder;

  let res = '';
  if (crore > 0) res += inWords(crore) + 'Crore ';
  if (lakh > 0) res += inWords(lakh) + 'Lakh ';
  if (thousand > 0) res += inWords(thousand) + 'Thousand ';
  if (hundred > 0) res += inWords(hundred);

  return (res.trim() || 'Zero') + ' Rupees Only';
}

export default function ZohoNewQuoteModal({
  isOpen = true,
  onClose,
  initialQuote = null,
  onSaveSuccess,
  apiToken,
  embedded = false
}) {
  if (!isOpen && !embedded) return null;

  const { user } = useAuth();
  const isEdit = Boolean(initialQuote?.id);
  const [viewLayout, setViewLayout] = useState('split'); // 'split' | 'form' | 'document'

  const handlePrintPdf = () => {
    window.print();
  };

  const handleConvertToInvoice = async () => {
    if (!initialQuote?.id || !['sent', 'agreed'].includes(initialQuote.status)) {
      toast.error('The quotation must be sent to the client before converting to an invoice.');
      return;
    }
    setIsSaving(true);
    try {
      const res = await fetch(`/api/quotations/${initialQuote.id}/convert-to-invoice`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(apiToken ? { Authorization: `Bearer ${apiToken}` } : {})
        }
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to convert to invoice');
      toast.success(data.message || 'Quotation successfully converted to Invoice!');
      if (onSaveSuccess) onSaveSuccess(data.quotation);
    } catch (err) {
      toast.error(err.message || 'Error converting to invoice');
    } finally {
      setIsSaving(false);
    }
  };

  // Customer dropdown & Create Modal State
  const [showCustomerDropdown, setShowCustomerDropdown] = useState(false);
  const [showNewCustomerModal, setShowNewCustomerModal] = useState(false);
  const [savingCustomer, setSavingCustomer] = useState(false);
  const [newCustomerData, setNewCustomerData] = useState({
    client_name: '',
    contact_person: '',
    client_email: '',
    contact_number: '',
    billing_address: '',
    client_gstin: ''
  });
  const customerDropdownRef = useRef(null);

  // Form State
  const [customerName, setCustomerName] = useState(initialQuote?.client_name || '');
  const [customerEmail, setCustomerEmail] = useState(initialQuote?.client_email || '');
  const [customerPhone, setCustomerPhone] = useState(initialQuote?.contact_number || '');
  const [customerGstin, setCustomerGstin] = useState(initialQuote?.client_gstin || '');
  const [customerAddress, setCustomerAddress] = useState(initialQuote?.billing_address || '');
  const [branch, setBranch] = useState(initialQuote?.branch || 'Head Office');
  const [quoteNumber, setQuoteNumber] = useState(initialQuote?.quotation_number || '');
  const [referenceNumber, setReferenceNumber] = useState(initialQuote?.reference_number || '');
  const [quoteDate, setQuoteDate] = useState(
    initialQuote?.quote_date || new Date().toISOString().split('T')[0]
  );
  const [expiryDate, setExpiryDate] = useState(
    initialQuote?.valid_until ||
    new Date(Date.now() + 15 * 24 * 60 * 60 * 1000).toISOString().split('T')[0]
  );
  const initialSalesperson = initialQuote?.salesperson && initialQuote.salesperson !== 'Ajin Arulappan'
    ? initialQuote.salesperson
    : (user?.role === 'user' ? (user.fullName || user.username) : '');
  const [salesperson, setSalesperson] = useState(initialSalesperson);
  const [projectName, setProjectName] = useState(initialQuote?.project_name || '');
  const [subject, setSubject] = useState(initialQuote?.subject || '');

  // Item Rows
  const [items, setItems] = useState(() => {
    if (initialQuote?.items) {
      const raw = typeof initialQuote.items === 'string'
        ? (() => { try { return JSON.parse(initialQuote.items); } catch { return []; } })()
        : initialQuote.items;
      if (Array.isArray(raw) && raw.length > 0) {
        return raw.map(it => ({
          service: it.service || it.product || it.name || '',
          description: it.description || '',
          category: it.category || 'Software',
          quantity: parseFloat(it.quantity) || 1,
          unit: it.unit || 'nos',
          hsnSac: it.hsnSac || '998315',
          rate: parseFloat(it.rate || it.unitPrice) || 0,
          discount: parseFloat(it.discount) || 0,
          discountType: '%',
          taxPercent: it.taxPercent !== undefined ? parseFloat(it.taxPercent) : 18,
          taxLabel: '18% [GST 18%]'
        }));
      }
    }
    return [
      {
        service: '',
        description: '',
        category: 'Software',
        quantity: 1,
        unit: 'nos',
        hsnSac: '998315',
        rate: 0,
        discount: 0,
        discountType: '%',
        taxPercent: 18,
        taxLabel: '18% [GST 18%]'
      }
    ];
  });

  // Bottom section states
  const [customerNotes, setCustomerNotes] = useState(
    initialQuote?.customer_notes || 'Thank you for your business. We look forward to powering your IT and Cloud infrastructure.'
  );
  const [termsConditions, setTermsConditions] = useState(
    initialQuote?.terms_conditions ||
    '1. Payment terms: 100% advance upon invoice issuance.\n2. Taxes as applicable by Govt of India.\n3. License provisioning within 24 hours of payment realization.'
  );
  const [tdsTcsType, setTdsTcsType] = useState(initialQuote?.tds_tcs_type || 'tds');
  const [tdsTaxRate, setTdsTaxRate] = useState(initialQuote?.tds_tcs_rate || 0);
  const [adjustment, setAdjustment] = useState(initialQuote?.adjustment || 0);
  const [autoRoundOff, setAutoRoundOff] = useState(true);

  // Clients & Services catalog from server
  const [clientsList, setClientsList] = useState([]);
  const [clientServices, setClientServices] = useState([]);
  const [salesUsers, setSalesUsers] = useState(() => {
    if (initialSalesperson) return [initialSalesperson];
    if (user?.role === 'user') return [user.fullName || user.username];
    return [];
  });
  const [showBulkAddModal, setShowBulkAddModal] = useState(false);
  const [bulkSelectedIds, setBulkSelectedIds] = useState([]);
  const [catalogServices, setCatalogServices] = useState([]);
  const [isSaving, setIsSaving] = useState(false);

  // Fetch clients, next quote number, catalog services, and actual application users with role === 'user'
  const loadMetadata = async () => {
    try {
      const headers = apiToken ? { Authorization: `Bearer ${apiToken}` } : {};

      // 1. Clients
      const cRes = await fetch('/api/quotations/clients', { headers });
      if (cRes.ok) {
        const cData = await cRes.json();
        setClientsList(cData.clients || []);
      }

      // 2. Next Quote# if not in edit mode
      if (!isEdit && !quoteNumber) {
        const numRes = await fetch('/api/quotations/next-number', { headers });
        if (numRes.ok) {
          const numData = await numRes.json();
          if (numData.nextNumber) setQuoteNumber(numData.nextNumber);
        }
      }

      // 3. Admin filters / team — ONLY show team members whose role is 'user' (Team User / Sales User)
      const fRes = await fetch('/api/quotations/admin-filters', { headers });
      if (fRes.ok) {
        const fData = await fRes.json();
        if (Array.isArray(fData.teamMembers) && fData.teamMembers.length > 0) {
          // Filter strictly to role === 'user'
          const onlyUsers = fData.teamMembers.filter(m => m.role === 'user');
          const targetList = onlyUsers.length > 0 ? onlyUsers : fData.teamMembers;
          const names = targetList.map(m => m.full_name || m.username).filter(Boolean);
          if (names.length > 0) {
            const uniqueNames = Array.from(new Set(names));
            setSalesUsers(uniqueNames);
            setSalesperson(prev => {
              if (prev && uniqueNames.includes(prev)) return prev;
              if (user?.role === 'user' && uniqueNames.includes(user.fullName || user.username)) {
                return user.fullName || user.username;
              }
              return uniqueNames[0];
            });
          }
        }
      }

      // 4. Catalog services for searchable line items
      const sRes = await fetch('/api/quotations/catalog-services', { headers });
      if (sRes.ok) {
        const sData = await sRes.json();
        if (Array.isArray(sData)) setCatalogServices(sData);
      }
    } catch (err) {
      console.error('Error loading quote form metadata:', err);
    }
  };

  useEffect(() => {
    loadMetadata();
  }, [isEdit, apiToken]);

  // Handle click outside customer dropdown
  useEffect(() => {
    function handleClickOutside(e) {
      if (customerDropdownRef.current && !customerDropdownRef.current.contains(e.target)) {
        setShowCustomerDropdown(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // When customer changes, load customer's existing renewals & auto-populate details
  const handleCustomerChange = async (name) => {
    setCustomerName(name);
    const selected = clientsList.find(c => c.client_name?.toLowerCase() === name?.toLowerCase());
    if (selected) {
      if (selected.client_email) setCustomerEmail(selected.client_email);
      if (selected.contact_number) setCustomerPhone(selected.contact_number);
      if (selected.billing_address || selected.client_address) {
        setCustomerAddress(selected.billing_address || selected.client_address);
      }
      if (selected.client_gstin) setCustomerGstin(selected.client_gstin);
      if (selected.sales_email && salesUsers.includes(selected.sales_email)) {
        setSalesperson(selected.sales_email);
      }
    }

    try {
      const headers = apiToken ? { Authorization: `Bearer ${apiToken}` } : {};
      const res = await fetch(`/api/quotations/client-services/${encodeURIComponent(name)}`, { headers });
      if (res.ok) {
        const data = await res.json();
        setClientServices(data.services || []);
      }
    } catch (err) {
      console.warn('Error fetching client renewals:', err);
    }
  };

  // Handle new customer creation
  const handleCreateNewCustomer = async (e) => {
    e.preventDefault();
    if (!newCustomerData.client_name?.trim()) {
      return toast.error('Customer name is required');
    }
    setSavingCustomer(true);
    try {
      const headers = {
        'Content-Type': 'application/json',
        ...(apiToken ? { Authorization: `Bearer ${apiToken}` } : {})
      };
      const res = await fetch('/api/quotations/clients', {
        method: 'POST',
        headers,
        body: JSON.stringify(newCustomerData)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create customer');

      const created = data.client;
      setClientsList(prev => [created, ...prev.filter(c => c.client_name.toLowerCase() !== created.client_name.toLowerCase())]);
      
      setCustomerName(created.client_name);
      if (created.client_email) setCustomerEmail(created.client_email);
      if (created.contact_number) setCustomerPhone(created.contact_number);
      if (created.billing_address) setCustomerAddress(created.billing_address);
      if (created.client_gstin) setCustomerGstin(created.client_gstin);

      toast.success(`Customer "${created.client_name}" created & selected!`);
      setShowNewCustomerModal(false);
      setShowCustomerDropdown(false);
      setNewCustomerData({
        client_name: '',
        contact_person: '',
        client_email: '',
        contact_number: '',
        billing_address: '',
        client_gstin: ''
      });
    } catch (err) {
      toast.error(err.message || 'Error creating customer');
    } finally {
      setSavingCustomer(false);
    }
  };

  // Filtered clients list for searchable dropdown
  const filteredClients = useMemo(() => {
    if (!customerName || !customerName.trim()) return clientsList;
    const q = customerName.toLowerCase().trim();
    return clientsList.filter(c =>
      c.client_name?.toLowerCase().includes(q) ||
      c.client_email?.toLowerCase().includes(q) ||
      c.contact_person?.toLowerCase().includes(q)
    );
  }, [clientsList, customerName]);

  // Calculations
  const calculations = useMemo(() => {
    let subtotal = 0;
    let totalTax = 0;

    items.forEach(it => {
      const qty = parseFloat(it.quantity) || 1;
      const rate = parseFloat(it.rate) || 0;
      let disc = parseFloat(it.discount) || 0;
      if (it.discountType === '%') {
        disc = (qty * rate * disc) / 100;
      }
      const itemSub = Math.max(0, qty * rate - disc);
      const taxRate = parseFloat(it.taxPercent) || 0;
      const itemTax = itemSub * (taxRate / 100);

      subtotal += itemSub;
      totalTax += itemTax;
    });

    const tdsAmount = tdsTaxRate > 0 ? (subtotal * (parseFloat(tdsTaxRate) / 100)) : 0;
    const adj = parseFloat(adjustment) || 0;

    let unroundedTotal = subtotal + totalTax - (tdsTcsType === 'tds' ? tdsAmount : -tdsAmount) + adj;
    let roundedTotal = Math.round(unroundedTotal);
    let roundOff = autoRoundOff ? Math.round((roundedTotal - unroundedTotal) * 100) / 100 : 0;
    let grandTotal = autoRoundOff ? roundedTotal : unroundedTotal;

    return {
      subtotal: Math.round(subtotal * 100) / 100,
      totalTax: Math.round(totalTax * 100) / 100,
      tdsAmount: Math.round(tdsAmount * 100) / 100,
      roundOff,
      grandTotal: Math.max(0, grandTotal)
    };
  }, [items, tdsTcsType, tdsTaxRate, adjustment, autoRoundOff]);

  // Live real-time quotation object for instant paper synchronization
  const liveQuoteData = useMemo(() => ({
    id: initialQuote?.id,
    branch,
    quotation_number: quoteNumber || 'QT/26-27/0001',
    client_name: customerName || 'Client Name',
    client_email: customerEmail,
    billing_address: customerAddress,
    client_gstin: customerGstin,
    quote_date: quoteDate,
    valid_until: expiryDate,
    salesperson: salesperson || 'Demo User',
    subject,
    customer_notes: customerNotes,
    terms_conditions: termsConditions,
    items,
    subtotal: calculations.subtotal,
    tax_amount: calculations.totalTax,
    tax_percent: 18,
    grand_total: calculations.grandTotal,
    tds_tcs_type: tdsTcsType,
    tds_tcs_rate: tdsTaxRate,
    adjustment: parseFloat(adjustment) || 0,
    round_off: calculations.roundOff,
    status: initialQuote?.status || 'draft',
    invoice_number: initialQuote?.invoice_number,
    amount_paid: initialQuote?.amount_paid || 0,
    payment_status: initialQuote?.payment_status || 'unpaid',
    payment_history: initialQuote?.payment_history || []
  }), [
    initialQuote, branch, quoteNumber, customerName, customerEmail,
    customerAddress, customerGstin, quoteDate, expiryDate, salesperson,
    subject, customerNotes, termsConditions, items, calculations,
    tdsTcsType, tdsTaxRate, adjustment
  ]);

  // Item handlers
  const updateItem = (index, field, value) => {
    setItems(prev => {
      const copy = [...prev];
      copy[index] = { ...copy[index], [field]: value };
      return copy;
    });
  };

  const handleSelectServiceForIndex = (index, serviceObj) => {
    setItems(prev => {
      const copy = [...prev];
      copy[index] = {
        ...copy[index],
        service: serviceObj.name || '',
        description: serviceObj.description || copy[index].description || '',
        category: serviceObj.category || copy[index].category || 'Software',
        hsnSac: serviceObj.hsnSac || copy[index].hsnSac || '998315',
        rate: parseFloat(serviceObj.unitRate) || copy[index].rate || 0,
        taxPercent: serviceObj.taxPercent !== undefined ? serviceObj.taxPercent : (copy[index].taxPercent || 18)
      };
      return copy;
    });
    toast.success(`Auto-filled details for "${serviceObj.name}"!`, { icon: '✨', duration: 2500 });
  };

  const addItemRow = () => {
    setItems(prev => [
      ...prev,
      {
        service: '',
        description: '',
        category: 'Software',
        quantity: 1,
        unit: 'nos',
        hsnSac: '998315',
        rate: 0,
        discount: 0,
        discountType: '%',
        taxPercent: 18,
        taxLabel: '18% [GST 18%]'
      }
    ]);
  };

  const removeItemRow = (index) => {
    if (items.length <= 1) return;
    setItems(prev => prev.filter((_, i) => i !== index));
  };

  // Bulk add selected client renewal items
  const handleApplyBulkItems = () => {
    const selected = clientServices.filter(s => bulkSelectedIds.includes(s.id));
    if (selected.length === 0) {
      setShowBulkAddModal(false);
      return;
    }

    const newRows = selected.map(s => ({
      service: s.service || s.product || 'Software Service',
      description: `${s.service} - Renewal\nSubscription Period: Annual\nAnnual Value: Rs.${Number(s.value || 0).toLocaleString('en-IN')}+GST`,
      category: 'Software',
      quantity: parseFloat(s.quantity) || 1,
      unit: 'nos',
      hsnSac: '998315',
      rate: parseFloat(s.value) || 0,
      discount: 0,
      discountType: '%',
      taxPercent: 18,
      taxLabel: '18% [GST 18%]',
      renewalId: s.id
    }));

    // If first row was blank, replace it
    if (items.length === 1 && !items[0].service && items[0].rate === 0) {
      setItems(newRows);
    } else {
      setItems(prev => [...prev, ...newRows]);
    }

    setShowBulkAddModal(false);
    setBulkSelectedIds([]);
    toast.success(`Added ${newRows.length} item(s) from renewals.`);
  };

  // Submit Quote (Save as Draft vs Save and Send)
  const handleSubmit = async (targetStatus = 'sent') => {
    if (!customerName.trim()) {
      toast.error('Customer Name is required');
      return;
    }
    if (!customerEmail.trim()) {
      toast.error('Customer Email is required');
      return;
    }
    if (items.length === 0 || !items.some(it => it.service.trim() || it.rate > 0)) {
      toast.error('At least one item is required in the Item Table');
      return;
    }

    setIsSaving(true);
    try {
      const payload = {
        clientName: customerName.trim(),
        clientEmail: customerEmail.trim(),
        salesperson,
        branch,
        quoteNumber: quoteNumber.trim(),
        referenceNumber: referenceNumber.trim(),
        quoteDate,
        validUntil: expiryDate,
        projectName,
        subject,
        items: items.map(it => ({
          service: it.service || 'Service',
          description: it.description || '',
          category: it.category || 'Software',
          quantity: parseFloat(it.quantity) || 1,
          unit: it.unit || 'nos',
          hsnSac: it.hsnSac || '998315',
          rate: parseFloat(it.rate) || 0,
          discount: parseFloat(it.discount) || 0,
          taxPercent: parseFloat(it.taxPercent) || 18,
          amount: Math.round(((parseFloat(it.quantity) || 1) * (parseFloat(it.rate) || 0) - (parseFloat(it.discount) || 0)) * 100) / 100,
          renewalId: it.renewalId || null
        })),
        subtotal: calculations.subtotal,
        taxPercent: 18,
        taxAmount: calculations.totalTax,
        grandTotal: calculations.grandTotal,
        customerNotes,
        termsConditions,
        tdsTcsType,
        tdsTcsRate: tdsTaxRate,
        tdsTcsAmount: calculations.tdsAmount,
        adjustment: parseFloat(adjustment) || 0,
        roundOff: calculations.roundOff,
        status: targetStatus,
        sendEmailNow: targetStatus === 'sent',
        clientGstin: customerGstin,
        clientBillingAddress: customerAddress,
        contactNumber: customerPhone
      };

      const url = isEdit ? `/api/quotations/${initialQuote.id}` : '/api/quotations/generate';
      const method = isEdit ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(apiToken ? { Authorization: `Bearer ${apiToken}` } : {})
        },
        body: JSON.stringify(payload)
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to save quotation');
      }

      toast.success(
        targetStatus === 'draft'
          ? `Quote #${data.quotation?.quotation_number || quoteNumber} saved as Draft!`
          : `Quote #${data.quotation?.quotation_number || quoteNumber} saved and sent to ${customerEmail}!`
      );

      if (onSaveSuccess) onSaveSuccess(data.quotation);
      onClose();
    } catch (err) {
      console.error('Error saving quotation:', err);
      toast.error(err.message || 'Error saving quotation');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className={embedded ? "w-full animate-fade-in" : "fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-2 sm:p-4 overflow-y-auto"}>
      <div className={embedded ? "bg-white dark:bg-surface-900 rounded-3xl shadow-sm border border-slate-200/90 dark:border-surface-750 w-full flex flex-col text-slate-800 dark:text-slate-200 text-sm font-sans" : "bg-white dark:bg-surface-900 rounded-3xl shadow-2xl border border-slate-200/90 dark:border-surface-750 w-full max-w-[96vw] 2xl:max-w-[1720px] max-h-[96vh] flex flex-col overflow-hidden text-slate-800 dark:text-slate-200 text-sm font-sans animate-in fade-in zoom-in-95 duration-150"}>
        
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between px-6 py-3.5 border-b border-slate-200 dark:border-surface-750 bg-gradient-to-r from-slate-50 via-white to-slate-50 dark:from-surface-900 dark:via-surface-850 dark:to-surface-900 gap-3">
          <div className="flex items-center gap-3">
            <span className="p-2.5 bg-gradient-to-br from-brand-50 to-purple-100 dark:from-brand-950/70 dark:to-surface-800 text-brand-600 dark:text-brand-400 rounded-2xl border border-brand-200/70 dark:border-brand-800 shadow-2xs">
              <FileText className="w-5 h-5" />
            </span>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-black text-slate-900 dark:text-white leading-tight tracking-tight">
                  {isEdit ? `Edit Quotation (${quoteNumber})` : 'New Quotation'}
                </h2>
                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-brand-100 dark:bg-brand-900/60 text-brand-700 dark:text-brand-300">
                  Corporate Quotation Engine
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-surface-400">
                Commercial Quotation Builder & Letterhead Generator
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {/* View Layout Controls (Live Split | Form Only | Letterhead) */}
            <div className="flex items-center bg-slate-100 dark:bg-surface-800 p-0.5 rounded-xl border border-slate-200 dark:border-surface-700 text-xs font-bold">
              <button
                type="button"
                onClick={() => setViewLayout('split')}
                className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-all cursor-pointer ${
                  viewLayout === 'split'
                    ? 'bg-white dark:bg-surface-700 text-brand-600 dark:text-white shadow-2xs'
                    : 'text-slate-600 dark:text-surface-400 hover:text-slate-900'
                }`}
                title="Form + Live Quotation Side-by-Side"
              >
                <Columns className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Live Split</span>
              </button>
              <button
                type="button"
                onClick={() => setViewLayout('form')}
                className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-all cursor-pointer ${
                  viewLayout === 'form'
                    ? 'bg-white dark:bg-surface-700 text-brand-600 dark:text-white shadow-2xs'
                    : 'text-slate-600 dark:text-surface-400 hover:text-slate-900'
                }`}
                title="Form Editor Only"
              >
                <FileText className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Form Only</span>
              </button>
              <button
                type="button"
                onClick={() => setViewLayout('document')}
                className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-all cursor-pointer ${
                  viewLayout === 'document'
                    ? 'bg-white dark:bg-surface-700 text-brand-600 dark:text-white shadow-2xs'
                    : 'text-slate-600 dark:text-surface-400 hover:text-slate-900'
                }`}
                title="Fullscreen Letterhead Document"
              >
                <Eye className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Letterhead</span>
              </button>
            </div>

            {/* Direct PDF Download / Print button */}
            <button
              type="button"
              onClick={handlePrintPdf}
              className="px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-surface-800 dark:hover:bg-surface-750 text-slate-700 dark:text-surface-200 transition-colors shadow-2xs cursor-pointer"
              title="Download / Print Quotation PDF"
            >
              <Printer className="w-3.5 h-3.5 text-slate-500" />
              <span className="hidden md:inline">Download PDF</span>
            </button>

            {/* Convert to Invoice Button (only for sent quotes) */}
            {initialQuote?.id && ['sent', 'agreed'].includes(initialQuote.status) && (
              <button
                type="button"
                onClick={handleConvertToInvoice}
                disabled={isSaving || initialQuote.status === 'invoiced'}
                className="px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white transition-colors shadow-2xs cursor-pointer disabled:opacity-50"
                title="Convert this quotation to an official tax invoice"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Convert to Invoice</span>
              </button>
            )}

            {onClose && (
              <button
                type="button"
                onClick={onClose}
                title="Close"
                className="text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-surface-800 p-2 rounded-full transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            )}
          </div>
        </div>

        {/* View Layout Body: Document Only View */}
        {viewLayout === 'document' ? (
          <div className="p-6 bg-slate-100/70 dark:bg-surface-950 flex flex-col items-center min-h-[600px] overflow-y-auto flex-1">
            <div className="max-w-4xl w-full my-2 shadow-xl bg-white rounded-sm">
              <ZohoQuotePaper quote={liveQuoteData} />
            </div>
          </div>
        ) : (
          /* Split View or Form View Container */
          <div className="flex-1 flex flex-col lg:flex-row overflow-hidden min-h-0">
            {/* Form Editor Column */}
            <div className={`overflow-y-auto p-4 sm:p-6 space-y-6 ${
              viewLayout === 'split' 
                ? 'w-full lg:w-7/12 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-surface-750' 
                : 'w-full flex-1'
            }`}>
              
              {/* Top Quick Status & Metadata Strip */}
              <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 bg-gradient-to-r from-slate-50 via-brand-50/30 to-purple-50/20 dark:from-surface-850 dark:via-surface-800 dark:to-surface-850 rounded-2xl border border-slate-200/80 dark:border-surface-700/80 text-xs">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-brand-100 dark:bg-brand-900/50 text-brand-700 dark:text-brand-300 font-bold font-mono">
                    <ShieldCheck className="w-3.5 h-3.5 text-brand-600 dark:text-brand-400" />
                    {quoteNumber || 'QT/26-27/0001'}
                  </span>
                  <span className="inline-flex items-center gap-1 text-slate-500 dark:text-surface-400">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                    Corporate Commercial Standard
                  </span>
                  <span className="text-slate-300 dark:text-surface-700">•</span>
                  <span className="text-slate-500 dark:text-surface-400 font-medium">
                    Financial Year: 2026–2027
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-slate-500 dark:text-surface-400">
                    {items.length} Line Item{items.length !== 1 ? 's' : ''}
                  </span>
                  <span className="font-mono font-bold text-slate-900 dark:text-white bg-white dark:bg-surface-800 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-surface-700 shadow-2xs">
                    ₹{calculations.grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </div>
              </div>

            {/* Section 1: Command Cards Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              
              {/* Card A: Client Dossier & Billing (7 cols) */}
              <div className="lg:col-span-7 bg-white dark:bg-surface-850 p-5 rounded-2xl border border-slate-200/90 dark:border-surface-700/80 shadow-2xs space-y-4">
                <div className="flex items-center justify-between border-b border-slate-100 dark:border-surface-800 pb-3">
                  <div className="flex items-center gap-2">
                    <span className="p-1.5 bg-brand-50 dark:bg-brand-950/50 text-brand-600 dark:text-brand-400 rounded-lg">
                      <Building2 className="w-4 h-4" />
                    </span>
                    <h3 className="font-bold text-xs uppercase tracking-wider text-slate-800 dark:text-slate-200">
                      Customer & Billing Destination
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setNewCustomerData(prev => ({ ...prev, client_name: customerName || '' }));
                      setShowNewCustomerModal(true);
                    }}
                    className="inline-flex items-center gap-1 text-xs font-bold text-brand-600 hover:text-brand-700 dark:text-brand-400 bg-brand-50 hover:bg-brand-100 dark:bg-brand-950/60 px-2.5 py-1 rounded-lg border border-brand-200/70 dark:border-brand-800/80 transition-colors cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    + New Customer
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Customer Dropdown */}
                  <div className="sm:col-span-2 relative" ref={customerDropdownRef}>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Customer Name <span className="text-brand-600 font-bold">*</span>
                    </label>
                    <div className="flex gap-1.5">
                      <div className="relative flex-1">
                        <input
                          type="text"
                          placeholder="Select or search client from database..."
                          value={customerName}
                          onFocus={() => setShowCustomerDropdown(true)}
                          onChange={(e) => {
                            setCustomerName(e.target.value);
                            setShowCustomerDropdown(true);
                          }}
                          className="w-full pl-3 pr-8 py-2 border border-slate-300 dark:border-surface-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600 text-sm bg-white dark:bg-surface-800 dark:text-white"
                        />
                        <button
                          type="button"
                          onClick={() => setShowCustomerDropdown(prev => !prev)}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1 cursor-pointer"
                          tabIndex={-1}
                        >
                          <ChevronDown className={`w-4 h-4 transition-transform duration-150 ${showCustomerDropdown ? 'rotate-180' : ''}`} />
                        </button>
                      </div>

                      <button
                        type="button"
                        title="Query & load customer services"
                        onClick={() => customerName && handleCustomerChange(customerName)}
                        className="px-3.5 py-2 bg-brand-600 hover:bg-brand-700 text-white rounded-xl flex items-center justify-center transition-all shadow-sm shadow-brand-600/25 cursor-pointer active:scale-95"
                      >
                        <Search className="w-4 h-4" />
                      </button>
                    </div>

                    {/* Dropdown Menu */}
                    {showCustomerDropdown && (
                      <div className="absolute left-0 right-0 top-full mt-1.5 z-40 bg-white dark:bg-surface-900 border border-slate-200 dark:border-surface-700 rounded-2xl shadow-2xl overflow-hidden max-h-72 flex flex-col animate-in fade-in zoom-in-95 duration-100">
                        <div className="px-3.5 py-2.5 bg-slate-50 dark:bg-surface-800 border-b border-slate-100 dark:border-surface-700 flex items-center justify-between text-xs text-slate-500 font-semibold">
                          <span>Verified Clients ({filteredClients.length})</span>
                          <button
                            type="button"
                            onClick={() => {
                              setNewCustomerData(prev => ({ ...prev, client_name: customerName || '' }));
                              setShowNewCustomerModal(true);
                              setShowCustomerDropdown(false);
                            }}
                            className="text-brand-600 hover:text-brand-700 dark:text-brand-400 flex items-center gap-1 hover:underline cursor-pointer font-bold"
                          >
                            <UserPlus className="w-3 h-3" />
                            + Create Client
                          </button>
                        </div>

                        <div className="overflow-y-auto max-h-56 divide-y divide-slate-100 dark:divide-surface-800">
                          {filteredClients.length > 0 ? (
                            filteredClients.map(c => {
                              const isSelected = c.client_name?.toLowerCase() === customerName?.toLowerCase();
                              return (
                                <button
                                  key={c.client_name}
                                  type="button"
                                  onClick={() => {
                                    handleCustomerChange(c.client_name);
                                    setShowCustomerDropdown(false);
                                  }}
                                  className={`w-full text-left px-3.5 py-2.5 transition-colors flex items-center justify-between gap-3 cursor-pointer ${
                                    isSelected
                                      ? 'bg-brand-50/90 dark:bg-brand-950/60 text-brand-900 dark:text-brand-200 font-semibold'
                                      : 'hover:bg-slate-50 dark:hover:bg-surface-800 text-slate-800 dark:text-slate-200'
                                  }`}
                                >
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    <Building2 className={`w-4 h-4 shrink-0 ${isSelected ? 'text-brand-600 dark:text-brand-400' : 'text-slate-400'}`} />
                                    <div className="truncate">
                                      <p className="text-xs font-semibold truncate leading-tight">{c.client_name}</p>
                                      {(c.client_email || c.contact_number) && (
                                        <p className="text-[11px] text-slate-400 truncate">
                                          {[c.client_email, c.contact_number].filter(Boolean).join(' • ')}
                                        </p>
                                      )}
                                    </div>
                                  </div>
                                  {c.total_services ? (
                                    <span className="shrink-0 text-[10px] px-2 py-0.5 rounded-full bg-brand-100 dark:bg-brand-900/50 text-brand-700 dark:text-brand-300 font-mono font-bold">
                                      {c.total_services} service{c.total_services > 1 ? 's' : ''}
                                    </span>
                                  ) : null}
                                </button>
                              );
                            })
                          ) : (
                            <div className="p-4 text-center">
                              <p className="text-xs text-slate-500 mb-2">
                                No clients found matching "<span className="font-semibold text-slate-700 dark:text-slate-300">{customerName}</span>"
                              </p>
                              <button
                                type="button"
                                onClick={() => {
                                  setNewCustomerData(prev => ({ ...prev, client_name: customerName }));
                                  setShowNewCustomerModal(true);
                                  setShowCustomerDropdown(false);
                                }}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-brand-600 hover:bg-brand-700 text-white rounded-lg text-xs font-bold transition-all shadow-sm shadow-brand-600/25 cursor-pointer"
                              >
                                <UserPlus className="w-3.5 h-3.5" />
                                Create "{customerName}" as New Client
                              </button>
                            </div>
                          )}
                        </div>

                        <div className="p-2 border-t border-slate-100 dark:border-surface-700 bg-slate-50 dark:bg-surface-800/60">
                          <button
                            type="button"
                            onClick={() => {
                              setNewCustomerData(prev => ({ ...prev, client_name: customerName || '' }));
                              setShowNewCustomerModal(true);
                              setShowCustomerDropdown(false);
                            }}
                            className="w-full py-1.5 px-3 rounded-xl bg-brand-50 hover:bg-brand-100 dark:bg-brand-950/60 text-brand-700 dark:text-brand-300 text-xs font-bold border border-brand-200 dark:border-brand-800/80 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                          >
                            <UserPlus className="w-3.5 h-3.5" />
                            + Add New Client
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Recipient Email */}
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Billing / Dispatch Email <span className="text-brand-600 font-bold">*</span>
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="email"
                        required
                        placeholder="client@company.com"
                        value={customerEmail}
                        onChange={(e) => setCustomerEmail(e.target.value)}
                        className="w-full pl-9 pr-3 py-2 border border-slate-300 dark:border-surface-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600 text-xs bg-white dark:bg-surface-800 dark:text-white"
                      />
                    </div>
                  </div>

                  {/* Branch & Source of Supply */}
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Dispatching Branch
                    </label>
                    <div className="relative">
                      <MapPin className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <select
                        value={branch}
                        onChange={(e) => setBranch(e.target.value)}
                        className="w-full pl-9 pr-3 py-2 border border-slate-300 dark:border-surface-700 rounded-xl bg-white dark:bg-surface-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600 text-xs"
                      >
                        <option value="Head Office">Head Office (Chennai HQ)</option>
                        <option value="Chennai Hub">Chennai Tech Hub</option>
                        <option value="Bangalore Operations">Bangalore Operations</option>
                      </select>
                    </div>
                  </div>
                </div>

                {/* Sub-card: Client Contact & GSTIN Pills */}
                {(customerPhone || customerGstin || customerAddress) && (
                  <div className="p-3 bg-slate-50/80 dark:bg-surface-800/50 rounded-xl border border-slate-200/60 dark:border-surface-750 flex flex-wrap items-center gap-3 text-[11px] text-slate-600 dark:text-surface-300">
                    {customerPhone && (
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <Phone className="w-3 h-3 text-slate-400" /> {customerPhone}
                      </span>
                    )}
                    {customerGstin && (
                      <span className="inline-flex items-center gap-1 font-mono font-semibold px-2 py-0.5 rounded bg-slate-200/60 dark:bg-surface-700 text-slate-800 dark:text-surface-200">
                        GSTIN: {customerGstin}
                      </span>
                    )}
                    {customerAddress && (
                      <span className="truncate max-w-xs text-slate-500 dark:text-surface-400">
                        📍 {customerAddress}
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* Card B: Document Sequencing & Dates (5 cols) */}
              <div className="lg:col-span-5 bg-white dark:bg-surface-850 p-5 rounded-2xl border border-slate-200/90 dark:border-surface-700/80 shadow-2xs space-y-4">
                <div className="flex items-center justify-between border-b border-slate-100 dark:border-surface-800 pb-3">
                  <div className="flex items-center gap-2">
                    <span className="p-1.5 bg-brand-50 dark:bg-brand-950/50 text-brand-600 dark:text-brand-400 rounded-lg">
                      <FileCheck className="w-4 h-4" />
                    </span>
                    <h3 className="font-bold text-xs uppercase tracking-wider text-slate-800 dark:text-slate-200">
                      Document Sequence & Timeline
                    </h3>
                  </div>
                  <span className="text-[11px] text-slate-400 font-mono">FY 2026–27</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Quote# */}
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Quote# <span className="text-brand-600 font-bold">*</span>
                    </label>
                    <div className="relative">
                      <input
                        type="text"
                        value={quoteNumber}
                        onChange={(e) => setQuoteNumber(e.target.value)}
                        placeholder="QT/26-27/0007"
                        className="w-full px-3 py-2 pr-9 border border-slate-300 dark:border-surface-700 rounded-xl font-mono text-xs focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600 bg-white dark:bg-surface-800 dark:text-white"
                      />
                      <button
                        type="button"
                        title="Auto-generate fresh sequence number"
                        onClick={async () => {
                          const res = await fetch('/api/quotations/next-number', {
                            headers: apiToken ? { Authorization: `Bearer ${apiToken}` } : {}
                          });
                          if (res.ok) {
                            const data = await res.json();
                            if (data.nextNumber) setQuoteNumber(data.nextNumber);
                            toast.success('Next sequence generated');
                          }
                        }}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-brand-600 dark:hover:text-brand-400 p-1 cursor-pointer transition-colors"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Reference# */}
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Reference# (PO / RFQ)
                    </label>
                    <input
                      type="text"
                      value={referenceNumber}
                      onChange={(e) => setReferenceNumber(e.target.value)}
                      placeholder="e.g. PO-2026-998"
                      className="w-full px-3 py-2 border border-slate-300 dark:border-surface-700 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600 bg-white dark:bg-surface-800 dark:text-white"
                    />
                  </div>

                  {/* Quote Date */}
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Quote Date <span className="text-brand-600 font-bold">*</span>
                    </label>
                    <input
                      type="date"
                      value={quoteDate}
                      onChange={(e) => setQuoteDate(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 dark:border-surface-700 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600 bg-white dark:bg-surface-800 dark:text-white font-mono"
                    />
                  </div>

                  {/* Expiry Date */}
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Expiry Date
                      </label>
                      <div className="flex gap-1 text-[10px]">
                        {[15, 30, 45].map(d => (
                          <button
                            key={d}
                            type="button"
                            onClick={() => {
                              const base = quoteDate ? new Date(quoteDate) : new Date();
                              base.setDate(base.getDate() + d);
                              setExpiryDate(base.toISOString().split('T')[0]);
                            }}
                            className="px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200 dark:bg-surface-700 text-slate-600 dark:text-surface-300 font-medium cursor-pointer"
                          >
                            +{d}d
                          </button>
                        ))}
                      </div>
                    </div>
                    <input
                      type="date"
                      value={expiryDate}
                      onChange={(e) => setExpiryDate(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 dark:border-surface-700 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600 bg-white dark:bg-surface-800 dark:text-white font-mono"
                    />
                  </div>

                  {/* Salesperson */}
                  <div className="sm:col-span-2">
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Assigned Salesperson
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          loadMetadata();
                          toast.success('Sales team synchronized');
                        }}
                        className="text-[11px] text-slate-400 hover:text-slate-700 dark:hover:text-white flex items-center gap-1 cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3" /> Sync Team
                      </button>
                    </div>
                    <div className="relative">
                      <select
                        value={salesperson}
                        onChange={(e) => setSalesperson(e.target.value)}
                        className="w-full px-3 py-2 border border-slate-300 dark:border-surface-700 rounded-xl bg-white dark:bg-surface-800 dark:text-white text-xs focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600"
                      >
                        {salesUsers.map(name => (
                          <option key={name} value={name}>{name}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Scope / Subject Line (Full Width) */}
            <div className="bg-white dark:bg-surface-850 p-4 sm:p-5 rounded-2xl border border-slate-200/90 dark:border-surface-700/80 shadow-2xs">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Project / Engagement Name
                  </label>
                  <input
                    type="text"
                    value={projectName}
                    onChange={(e) => setProjectName(e.target.value)}
                    placeholder="e.g. Enterprise Cloud Migration Phase 1"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-surface-700 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600 bg-white dark:bg-surface-800 dark:text-white"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Quotation Subject / Headline <Info className="w-3.5 h-3.5 text-slate-400" />
                  </label>
                  <input
                    type="text"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder="Brief summary to display as the title of this commercial proposal..."
                    className="w-full px-3 py-2 border border-slate-300 dark:border-surface-700 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600 bg-white dark:bg-surface-800 dark:text-white"
                  />
                </div>
              </div>
            </div>

            {/* Section 2: Executive Item Table */}
            <div className="bg-white dark:bg-surface-850 rounded-2xl border border-slate-200/90 dark:border-surface-700/80 shadow-2xs overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 bg-gradient-to-r from-slate-50 via-slate-50/80 to-brand-50/20 dark:from-surface-800 dark:to-surface-800/80 border-b border-slate-200/80 dark:border-surface-700">
                <div className="flex items-center gap-2.5">
                  <span className="p-1.5 bg-brand-50 dark:bg-brand-950/50 text-brand-600 dark:text-brand-400 rounded-lg">
                    <FileSpreadsheet className="w-4 h-4" />
                  </span>
                  <div>
                    <h3 className="font-bold text-slate-900 dark:text-white text-xs uppercase tracking-wider">
                      Commercial Line Items
                    </h3>
                    <p className="text-[11px] text-slate-400 dark:text-surface-400">
                      Product descriptions, licensing terms, GST calculations & discounts
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2.5">
                  {clientServices.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowBulkAddModal(true)}
                      className="px-3 py-1.5 bg-brand-50 hover:bg-brand-100 dark:bg-brand-950/60 text-brand-700 dark:text-brand-300 font-bold rounded-xl text-xs flex items-center gap-1.5 border border-brand-200 dark:border-brand-800 transition-colors cursor-pointer"
                    >
                      <Layers className="w-3.5 h-3.5" />
                      Import from Renewals ({clientServices.length})
                    </button>
                  )}
                  <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-surface-750 text-slate-600 dark:text-surface-300 text-xs font-mono font-bold">
                    {items.length} {items.length === 1 ? 'item' : 'items'}
                  </span>
                </div>
              </div>

              {/* Responsive Table */}
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-100/60 dark:bg-surface-800/60 text-slate-500 dark:text-surface-400 font-bold uppercase tracking-wider border-b border-slate-200 dark:border-surface-700 text-[11px]">
                      <th className="py-3 px-3 w-8">#</th>
                      <th className="py-3 px-3 min-w-[280px]">ITEM DETAILS & SCOPE</th>
                      <th className="py-3 px-3 w-36">CATEGORY</th>
                      <th className="py-3 px-3 w-20 text-right">QTY</th>
                      <th className="py-3 px-3 w-28 text-right">RATE (₹)</th>
                      <th className="py-3 px-3 w-32 text-right">DISCOUNT</th>
                      <th className="py-3 px-3 w-36">TAX (GST)</th>
                      <th className="py-3 px-3 w-32 text-right">AMOUNT (₹)</th>
                      <th className="py-3 px-3 w-10 text-center"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-surface-750">
                    {items.map((row, idx) => {
                      const qty = parseFloat(row.quantity) || 1;
                      const rate = parseFloat(row.rate) || 0;
                      let disc = parseFloat(row.discount) || 0;
                      if (row.discountType === '%') {
                        disc = (qty * rate * disc) / 100;
                      }
                      const amount = Math.max(0, qty * rate - disc);

                      return (
                        <tr key={idx} className="hover:bg-slate-50/60 dark:hover:bg-surface-800/40 transition-colors">
                          {/* Index */}
                          <td className="py-3 px-3 text-slate-400 dark:text-surface-500 font-mono text-center align-top pt-4">
                            {idx + 1}
                          </td>

                          {/* Item Details */}
                          <td className="py-3 px-3 align-top space-y-1.5">
                            <ServiceCombobox
                              value={row.service}
                              onChange={(val) => updateItem(idx, 'service', val)}
                              onSelectService={(serviceObj) => handleSelectServiceForIndex(idx, serviceObj)}
                              catalogServices={catalogServices}
                              clientServices={clientServices}
                              clientName={customerName}
                              placeholder="Product or Service Name (e.g. AWS Cloud Infrastructure Renewal)"
                            />
                            <textarea
                              rows={2}
                              placeholder="License duration, specifications, coverage details..."
                              value={row.description}
                              onChange={(e) => updateItem(idx, 'description', e.target.value)}
                              className="w-full px-3 py-1.5 border border-slate-200/70 dark:border-surface-750 rounded-lg text-slate-600 dark:text-surface-300 focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600 text-[11px] bg-slate-50/50 dark:bg-surface-855"
                            />
                          </td>

                          {/* Category */}
                          <td className="py-3 px-3 align-top pt-3">
                            <select
                              value={row.category}
                              onChange={(e) => updateItem(idx, 'category', e.target.value)}
                              className="w-full px-2.5 py-1.5 border border-slate-200 dark:border-surface-700 rounded-lg bg-white dark:bg-surface-800 dark:text-white text-xs focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600 font-medium"
                            >
                              <option value="Software">Software</option>
                              <option value="Cloud Service">Cloud Service</option>
                              <option value="Security">Security</option>
                              <option value="Hardware">Hardware</option>
                              <option value="Support">Support</option>
                            </select>
                          </td>

                          {/* Quantity */}
                          <td className="py-3 px-3 align-top pt-3 text-right">
                            <input
                              type="number"
                              step="any"
                              min="0"
                              value={row.quantity}
                              onChange={(e) => updateItem(idx, 'quantity', e.target.value)}
                              className="w-full px-2 py-1.5 border border-slate-200 dark:border-surface-700 rounded-lg text-right font-mono text-xs focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600 bg-white dark:bg-surface-800 dark:text-white"
                            />
                          </td>

                          {/* Rate */}
                          <td className="py-3 px-3 align-top pt-3 text-right">
                            <input
                              type="number"
                              step="any"
                              min="0"
                              value={row.rate}
                              onChange={(e) => updateItem(idx, 'rate', e.target.value)}
                              className="w-full px-2 py-1.5 border border-slate-200 dark:border-surface-700 rounded-lg text-right font-mono text-xs focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600 bg-white dark:bg-surface-800 dark:text-white"
                            />
                          </td>

                          {/* Discount */}
                          <td className="py-3 px-3 align-top pt-3 text-right">
                            <div className="flex rounded-lg overflow-hidden border border-slate-200 dark:border-surface-700">
                              <input
                                type="number"
                                step="any"
                                min="0"
                                value={row.discount}
                                onChange={(e) => updateItem(idx, 'discount', e.target.value)}
                                className="w-16 px-1.5 py-1.5 text-right font-mono text-xs focus:outline-none bg-white dark:bg-surface-800 dark:text-white"
                              />
                              <select
                                value={row.discountType}
                                onChange={(e) => updateItem(idx, 'discountType', e.target.value)}
                                className="px-1 py-1.5 bg-slate-100 dark:bg-surface-700 text-xs text-slate-700 dark:text-surface-300 font-bold border-l border-slate-200 dark:border-surface-600 focus:outline-none"
                              >
                                <option value="%">%</option>
                                <option value="₹">₹</option>
                              </select>
                            </div>
                          </td>

                          {/* Tax */}
                          <td className="py-3 px-3 align-top pt-3">
                            <select
                              value={row.taxPercent}
                              onChange={(e) => updateItem(idx, 'taxPercent', parseFloat(e.target.value) || 0)}
                              className="w-full px-2 py-1.5 border border-slate-200 dark:border-surface-700 rounded-lg bg-white dark:bg-surface-800 dark:text-white text-xs focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600"
                            >
                              <option value={18}>18% [GST 18%]</option>
                              <option value={12}>12% [GST 12%]</option>
                              <option value={5}>5% [GST 5%]</option>
                              <option value={0}>0% [Exempt / SEZ]</option>
                            </select>
                          </td>

                          {/* Amount */}
                          <td className="py-3 px-3 align-top pt-4 text-right font-mono font-bold text-slate-900 dark:text-white text-xs">
                            ₹{amount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </td>

                          {/* Delete */}
                          <td className="py-3 px-3 align-top pt-3 text-center">
                            {items.length > 1 && (
                              <button
                                type="button"
                                onClick={() => removeItemRow(idx)}
                                title="Remove item"
                                className="text-slate-400 hover:text-red-500 dark:hover:text-red-400 p-1 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Table Bottom Action Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 bg-slate-50/70 dark:bg-surface-800/50 border-t border-slate-200/80 dark:border-surface-700">
                <button
                  type="button"
                  onClick={addItemRow}
                  className="px-4 py-2 bg-brand-600 hover:bg-brand-700 text-white font-bold rounded-xl text-xs flex items-center gap-1.5 shadow-sm shadow-brand-600/25 transition-all cursor-pointer active:scale-95"
                >
                  <Plus className="w-3.5 h-3.5" /> Add New Row
                </button>

                <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-surface-400">
                  <span>Standard SAC Code: <span className="font-mono font-semibold text-slate-700 dark:text-surface-300">998315</span></span>
                  <span>•</span>
                  <span>Currency: <span className="font-bold text-slate-700 dark:text-surface-300">INR ( ₹ )</span></span>
                </div>
              </div>
            </div>

            {/* Section 3: Clauses, Terms & Financial Settlement Desk */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-2">
              
              {/* Left Column: Notes, Terms, Attachments (7 cols) */}
              <div className="lg:col-span-7 space-y-4">
                
                {/* Customer Notes */}
                <div className="bg-white dark:bg-surface-850 p-4 sm:p-5 rounded-2xl border border-slate-200/90 dark:border-surface-700/80 shadow-2xs space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Customer Notes
                    </label>
                    <span className="text-[11px] text-slate-400">Printed on quotation document</span>
                  </div>
                  <textarea
                    rows={2}
                    value={customerNotes}
                    onChange={(e) => setCustomerNotes(e.target.value)}
                    placeholder="Will be displayed on the quote..."
                    className="w-full px-3 py-2 border border-slate-200 dark:border-surface-700 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600 bg-white dark:bg-surface-800 dark:text-white"
                  />
                </div>

                {/* Terms & Conditions */}
                <div className="bg-white dark:bg-surface-850 p-4 sm:p-5 rounded-2xl border border-slate-200/90 dark:border-surface-700/80 shadow-2xs space-y-2">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Terms & Conditions
                    </label>
                    <div className="flex gap-1.5 text-[10px] flex-wrap">
                      <button
                        type="button"
                        onClick={() => setTermsConditions('1. Payment terms: 100% advance upon invoice issuance.\n2. Taxes as applicable by Govt of India.\n3. License provisioning within 24 hours of payment realization.')}
                        className="px-2 py-0.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-surface-700 text-slate-600 dark:text-surface-300 font-semibold cursor-pointer"
                      >
                        100% Advance
                      </button>
                      <button
                        type="button"
                        onClick={() => setTermsConditions('1. Payment terms: 50% advance upon PO signoff, 50% upon deployment & UAT completion.\n2. 18% GST extra as applicable.\n3. SLA active from milestone 1.')}
                        className="px-2 py-0.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-surface-700 text-slate-600 dark:text-surface-300 font-semibold cursor-pointer"
                      >
                        50% Advance
                      </button>
                      <button
                        type="button"
                        onClick={() => setTermsConditions('1. Payment terms: Net 15 days from official invoice date.\n2. 18% GST applicable.\n3. Technical support & warranty coverage inclusive.')}
                        className="px-2 py-0.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-surface-700 text-slate-600 dark:text-surface-300 font-semibold cursor-pointer"
                      >
                        Net 15 Days
                      </button>
                      <button
                        type="button"
                        onClick={() => setTermsConditions('1. Payment terms: Net 30 days from date of official invoice.\n2. 18% GST applicable.\n3. Support and provisioning active upon PO acceptance.')}
                        className="px-2 py-0.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-surface-700 text-slate-600 dark:text-surface-300 font-semibold cursor-pointer"
                      >
                        Net 30 Days
                      </button>
                    </div>
                  </div>
                  <textarea
                    rows={3}
                    value={termsConditions}
                    onChange={(e) => setTermsConditions(e.target.value)}
                    placeholder="Enter the terms and conditions..."
                    className="w-full px-3 py-2 border border-slate-200 dark:border-surface-700 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600 leading-relaxed font-sans bg-white dark:bg-surface-800 dark:text-white"
                  />
                </div>

                {/* Attachments */}
                <div className="bg-white dark:bg-surface-850 p-4 sm:p-5 rounded-2xl border border-slate-200/90 dark:border-surface-700/80 shadow-2xs space-y-2">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Supporting Documents & RFQ Attachments
                  </label>
                  <div className="flex items-center gap-3">
                    <label className="px-4 py-2 border border-slate-300 dark:border-surface-700 rounded-xl bg-white dark:bg-surface-800 hover:bg-slate-50 dark:hover:bg-surface-750 cursor-pointer font-semibold text-xs text-slate-700 dark:text-surface-300 flex items-center gap-2 shadow-2xs transition-colors">
                      <Upload className="w-3.5 h-3.5 text-brand-600 dark:text-brand-400" />
                      Attach Files
                      <input type="file" multiple className="hidden" />
                    </label>
                    <span className="text-[11px] text-slate-400">
                      PDF, DOCX, XLSX (Max 5 files, 10MB each)
                    </span>
                  </div>
                </div>
              </div>

              {/* Right Column: Financial Settlement Console (5 cols) */}
              <div className="lg:col-span-5 bg-gradient-to-br from-white via-white to-brand-50/20 dark:from-surface-850 dark:to-surface-800 p-5 sm:p-6 rounded-2xl border border-slate-200/90 dark:border-surface-700/80 shadow-sm space-y-4 text-xs">
                
                <div className="flex items-center justify-between border-b border-slate-100 dark:border-surface-800 pb-3">
                  <div className="flex items-center gap-2">
                    <span className="p-1.5 bg-brand-50 dark:bg-brand-950/50 text-brand-600 dark:text-brand-400 rounded-lg">
                      <Calculator className="w-4 h-4" />
                    </span>
                    <h3 className="font-bold text-xs uppercase tracking-wider text-slate-800 dark:text-slate-200">
                      Commercial Settlement Desk
                    </h3>
                  </div>
                  <span className="font-mono text-[11px] font-bold text-slate-400">INR</span>
                </div>

                {/* Sub Total */}
                <div className="flex justify-between items-center text-slate-700 dark:text-slate-300">
                  <span className="font-semibold">Sub Total (Pre-Tax)</span>
                  <span className="font-mono font-bold text-slate-900 dark:text-white text-sm">
                    ₹{calculations.subtotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </div>

                {/* Taxes Breakdown */}
                <div className="flex justify-between items-center text-slate-600 dark:text-surface-300">
                  <span>GST Taxes (Output Tax)</span>
                  <span className="font-mono font-semibold text-slate-800 dark:text-surface-200">
                    + ₹{calculations.totalTax.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </div>

                {/* TDS / TCS Segmented Controller */}
                <div className="p-3 bg-slate-50 dark:bg-surface-800 rounded-xl border border-slate-200/60 dark:border-surface-700 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-700 dark:text-slate-300">Withholding Tax (TDS/TCS)</span>
                    <div className="inline-flex rounded-lg bg-slate-200/70 dark:bg-surface-700 p-0.5">
                      <button
                        type="button"
                        onClick={() => setTdsTcsType('tds')}
                        className={`px-2 py-0.5 rounded-md text-[11px] font-bold transition-all cursor-pointer ${
                          tdsTcsType === 'tds' ? 'bg-white dark:bg-surface-900 text-brand-700 dark:text-brand-300 shadow-2xs' : 'text-slate-500'
                        }`}
                      >
                        TDS
                      </button>
                      <button
                        type="button"
                        onClick={() => setTdsTcsType('tcs')}
                        className={`px-2 py-0.5 rounded-md text-[11px] font-bold transition-all cursor-pointer ${
                          tdsTcsType === 'tcs' ? 'bg-white dark:bg-surface-900 text-brand-700 dark:text-brand-300 shadow-2xs' : 'text-slate-500'
                        }`}
                      >
                        TCS
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-3">
                    <select
                      value={tdsTaxRate}
                      onChange={(e) => setTdsTaxRate(parseFloat(e.target.value) || 0)}
                      className="flex-1 px-2.5 py-1.5 border border-slate-200 dark:border-surface-700 rounded-lg bg-white dark:bg-surface-850 dark:text-white text-xs"
                    >
                      <option value={0}>No Withholding (0%)</option>
                      <option value={2}>Sec 194C - 2% (Tech Services)</option>
                      <option value={5}>Sec 194I - 5% (Rent)</option>
                      <option value={10}>Sec 194J - 10% (Professional)</option>
                    </select>
                    <span className="font-mono font-bold text-slate-700 dark:text-surface-300 text-xs">
                      {tdsTcsType === 'tds' ? '-' : '+'} ₹{calculations.tdsAmount.toFixed(2)}
                    </span>
                  </div>
                </div>

                {/* Adjustment */}
                <div className="flex justify-between items-center gap-4">
                  <span className="flex items-center gap-1 text-slate-700 dark:text-slate-300 font-semibold">
                    Commercial Adjustment <HelpCircle className="w-3.5 h-3.5 text-slate-400" />
                  </span>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      step="any"
                      value={adjustment}
                      onChange={(e) => setAdjustment(e.target.value)}
                      placeholder="0.00"
                      className="w-24 px-2 py-1 border border-slate-200 dark:border-surface-700 rounded-lg text-right font-mono text-xs bg-white dark:bg-surface-800 dark:text-white"
                    />
                    <span className="font-mono text-slate-700 dark:text-surface-300 text-xs w-16 text-right">
                      {parseFloat(adjustment || 0).toFixed(2)}
                    </span>
                  </div>
                </div>

                {/* Round Off */}
                <div className="flex justify-between items-center text-slate-700 dark:text-slate-300">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold">Auto Round Off</span>
                    <label className="text-[11px] text-slate-400 flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={autoRoundOff}
                        onChange={(e) => setAutoRoundOff(e.target.checked)}
                        className="rounded text-brand-600 focus:ring-brand-500"
                      />
                      auto
                    </label>
                  </div>
                  <span className="font-mono text-slate-700 dark:text-surface-300">
                    {calculations.roundOff >= 0 ? `+ ${calculations.roundOff.toFixed(2)}` : calculations.roundOff.toFixed(2)}
                  </span>
                </div>

                {/* Hero Total Card */}
                <div className="p-5 rounded-2xl bg-gradient-to-r from-brand-900 via-brand-800 to-purple-950 text-white shadow-xl shadow-brand-950/25 space-y-2">
                  <div className="flex justify-between items-center text-brand-200 text-xs font-semibold tracking-wider uppercase">
                    <span>Grand Total Payable</span>
                    <span className="px-2 py-0.5 rounded-full bg-brand-700/60 text-white font-mono text-[10px]">
                      GST Compliant
                    </span>
                  </div>
                  <div className="flex justify-between items-baseline pt-1">
                    <span className="text-sm font-medium text-brand-200">INR ( ₹ )</span>
                    <span className="text-2xl sm:text-3xl font-black font-mono tracking-tight text-white">
                      ₹{calculations.grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                  <p className="text-[11px] text-brand-200/80 font-medium italic pt-1 border-t border-brand-700/50">
                    {numberToIndianWords(calculations.grandTotal)}
                  </p>
                </div>

                {/* Salesperson Margin Intelligence Desk */}
                <div className="p-3.5 bg-white dark:bg-surface-850 rounded-xl border border-slate-200 dark:border-surface-700/80 text-xs space-y-2 shadow-2xs">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                      <TrendingUp className="w-3.5 h-3.5 text-emerald-600" />
                      Sales Margin Intelligence
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                      Healthy ~35% Margin
                    </span>
                  </div>
                  <div className="flex justify-between items-center text-[11px] text-slate-500 dark:text-surface-400">
                    <span>Est. Gross Revenue:</span>
                    <span className="font-mono font-bold text-slate-800 dark:text-slate-200">
                      ₹{calculations.subtotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                    </span>
                  </div>
                  <div className="flex justify-between items-center text-[11px] text-slate-500 dark:text-surface-400">
                    <span>Est. Gross Margin:</span>
                    <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                      ₹{Math.round(calculations.subtotal * 0.35).toLocaleString('en-IN')} (35.0%)
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>

            {/* Right Column: Live Letterhead Preview (Sticky & Real-Time Sync) */}
            {viewLayout === 'split' && (
              <div className="w-full lg:w-5/12 bg-slate-100/90 dark:bg-surface-950 p-4 sm:p-6 overflow-y-auto flex flex-col items-center">
                <div className="w-full max-w-2xl mb-3 flex items-center justify-between text-xs">
                  <span className="flex items-center gap-1.5 font-bold text-slate-800 dark:text-slate-200">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
                    Live Quotation (Real-Time Preview)
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handlePrintPdf}
                      className="px-2.5 py-1 bg-white dark:bg-surface-800 hover:bg-slate-50 dark:hover:bg-surface-700 text-slate-700 dark:text-surface-200 font-bold rounded-lg border border-slate-300 dark:border-surface-700 shadow-2xs flex items-center gap-1 text-[11px] cursor-pointer"
                      title="Download PDF"
                    >
                      <Printer className="w-3.5 h-3.5 text-slate-500" /> PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewLayout('document')}
                      className="text-brand-600 dark:text-brand-400 font-bold hover:underline flex items-center gap-1 text-[11px] cursor-pointer"
                    >
                      <Maximize2 className="w-3 h-3" /> Full
                    </button>
                  </div>
                </div>
                <div className="w-full max-w-2xl shadow-xl rounded-sm overflow-hidden bg-white border border-slate-200/80">
                  <ZohoQuotePaper quote={liveQuoteData} />
                </div>
              </div>
            )}
          </div>
        )}

        {/* Modal Bottom Action Bar */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 px-6 py-4 border-t border-slate-200 dark:border-surface-700 bg-slate-50/80 dark:bg-surface-850">
          <div className="flex items-center gap-3 w-full sm:w-auto">
            <button
              type="button"
              disabled={isSaving}
              onClick={() => handleSubmit('draft')}
              className="px-5 py-2.5 bg-white hover:bg-slate-100 dark:bg-surface-800 dark:hover:bg-surface-750 text-slate-700 dark:text-surface-200 font-bold rounded-xl border border-slate-300 dark:border-surface-700 shadow-2xs transition-all text-xs cursor-pointer flex items-center gap-1.5 active:scale-95"
            >
              <FileCheck className="w-3.5 h-3.5 text-slate-500" />
              Save as Draft
            </button>
            <button
              type="button"
              onClick={() => {
                const text = `*COMMERCIAL QUOTATION*\n` +
                  `Dear ${customerName || 'Client'},\n` +
                  `Your quotation *#${quoteNumber}* has been prepared for ₹${calculations.grandTotal.toLocaleString('en-IN')}.\n` +
                  `Includes: ${items.map(it => `${it.service} (₹${it.rate})`).join(', ')}\n\n` +
                  `We look forward to partnering with you!`;
                navigator.clipboard.writeText(text);
                toast.success('WhatsApp quote pitch copied to clipboard! Ready to paste.', { icon: '💬' });
              }}
              className="px-4 py-2.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300 font-bold rounded-xl border border-emerald-200 dark:border-emerald-800 shadow-2xs transition-all text-xs cursor-pointer flex items-center gap-1.5 active:scale-95"
              title="Copy formatted WhatsApp pitch for prospect"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Copy WhatsApp Pitch</span>
            </button>
            <button
              type="button"
              disabled={isSaving}
              onClick={() => handleSubmit('sent')}
              className="px-6 py-2.5 bg-gradient-to-r from-brand-600 to-purple-700 hover:from-brand-700 hover:to-purple-800 text-white font-black rounded-xl shadow-md shadow-brand-600/30 transition-all text-xs flex items-center gap-2 cursor-pointer active:scale-95 disabled:opacity-60"
            >
              {isSaving ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>Processing...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  <span>Save and Send Quote</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 bg-transparent hover:bg-slate-200/60 dark:hover:bg-surface-800 text-slate-500 dark:text-surface-400 font-semibold rounded-xl transition-colors text-xs cursor-pointer"
            >
              Cancel
            </button>
          </div>

          <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-surface-400">
            <button
              type="button"
              onClick={handlePrintPdf}
              className="text-slate-700 dark:text-surface-300 font-bold hover:text-slate-900 flex items-center gap-1 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5 text-slate-500" />
              <span>Download PDF</span>
            </button>
            <span className="text-slate-300 dark:text-surface-700">•</span>
            <button
              type="button"
              onClick={() => setViewLayout(viewLayout === 'document' ? 'split' : 'document')}
              className="text-brand-600 dark:text-brand-400 font-bold hover:underline cursor-pointer flex items-center gap-1"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>{viewLayout === 'document' ? 'Back to Split Editor' : 'Fullscreen Letterhead'}</span>
            </button>
          </div>
        </div>

      </div>

      {/* Bulk Add from Renewals Modal */}
      {showBulkAddModal && (
        <div className="fixed inset-0 z-60 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white rounded-lg shadow-2xl max-w-xl w-full p-6 text-slate-800 space-y-4">
            <div className="flex justify-between items-center border-b pb-3">
              <h4 className="font-bold text-base text-slate-900">
                Select Renewals for {customerName}
              </h4>
              <button onClick={() => setShowBulkAddModal(false)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 text-xs">
              {clientServices.map(s => {
                const isChecked = bulkSelectedIds.includes(s.id);
                return (
                  <label key={s.id} className="flex items-center gap-3 p-2.5 hover:bg-slate-50 cursor-pointer rounded">
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setBulkSelectedIds(prev => [...prev, s.id]);
                        } else {
                          setBulkSelectedIds(prev => prev.filter(id => id !== s.id));
                        }
                      }}
                      className="rounded text-brand-600"
                    />
                    <div className="flex-1">
                      <p className="font-bold text-slate-900">{s.service || s.product}</p>
                      <p className="text-[11px] text-slate-500">Renewal Date: {s.renewal_date || 'N/A'}</p>
                    </div>
                    <span className="font-mono font-bold text-slate-800">
                      ₹{Number(s.value || 0).toLocaleString('en-IN')}
                    </span>
                  </label>
                );
              })}
            </div>

            <div className="flex justify-end gap-3 pt-3 border-t">
              <button
                type="button"
                onClick={() => setShowBulkAddModal(false)}
                className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleApplyBulkItems}
                className="px-4 py-1.5 bg-brand-600 hover:bg-brand-700 text-white font-bold rounded text-xs shadow-sm shadow-brand-600/25 cursor-pointer"
              >
                Add Selected ({bulkSelectedIds.length})
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create New Client Modal */}
      {showNewCustomerModal && (
        <div className="fixed inset-0 z-60 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in duration-150">
          <div className="bg-white dark:bg-surface-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-surface-700 max-w-lg w-full p-6 text-slate-800 dark:text-slate-200 space-y-5 animate-in zoom-in-95 duration-150">
            <div className="flex justify-between items-center border-b border-slate-100 dark:border-surface-800 pb-3">
              <div className="flex items-center gap-2.5">
                <span className="p-2 bg-brand-50 dark:bg-brand-950/50 text-brand-600 dark:text-brand-400 rounded-xl border border-brand-200 dark:border-brand-800">
                  <UserPlus className="w-5 h-5" />
                </span>
                <div>
                  <h4 className="font-bold text-base text-slate-900 dark:text-white leading-tight">
                    Create New Client
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-surface-400">
                    Saves to application database & links directly to quote
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowNewCustomerModal(false)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-white p-1 rounded-full transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateNewCustomer} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Client / Company Name <span className="text-brand-600 dark:text-brand-400 font-bold">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Acme Technologies Pvt Ltd"
                  value={newCustomerData.client_name}
                  onChange={(e) => setNewCustomerData(prev => ({ ...prev, client_name: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-surface-700 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600 bg-white dark:bg-surface-800 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Contact Person
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Rajesh Kumar"
                    value={newCustomerData.contact_person}
                    onChange={(e) => setNewCustomerData(prev => ({ ...prev, contact_person: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-surface-700 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600 bg-white dark:bg-surface-800 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Contact Number
                  </label>
                  <input
                    type="text"
                    placeholder="+91 98765 43210"
                    value={newCustomerData.contact_number}
                    onChange={(e) => setNewCustomerData(prev => ({ ...prev, contact_number: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-surface-700 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600 bg-white dark:bg-surface-800 dark:text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Email Address
                  </label>
                  <input
                    type="email"
                    placeholder="billing@company.com"
                    value={newCustomerData.client_email}
                    onChange={(e) => setNewCustomerData(prev => ({ ...prev, client_email: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-surface-700 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600 bg-white dark:bg-surface-800 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    GSTIN
                  </label>
                  <input
                    type="text"
                    placeholder="33AAACA1234A1Z5"
                    value={newCustomerData.client_gstin}
                    onChange={(e) => setNewCustomerData(prev => ({ ...prev, client_gstin: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-surface-700 rounded-lg text-sm uppercase font-mono focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600 bg-white dark:bg-surface-800 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Billing Address
                </label>
                <textarea
                  rows={2}
                  placeholder="Street, City, State, PIN"
                  value={newCustomerData.billing_address}
                  onChange={(e) => setNewCustomerData(prev => ({ ...prev, billing_address: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-surface-700 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600 bg-white dark:bg-surface-800 dark:text-white"
                />
              </div>

              <div className="flex justify-end gap-3 pt-3 border-t border-slate-100 dark:border-surface-800">
                <button
                  type="button"
                  onClick={() => setShowNewCustomerModal(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-slate-700 dark:text-surface-300 font-semibold rounded-lg text-xs cursor-pointer transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingCustomer}
                  className="px-5 py-2 bg-brand-600 hover:bg-brand-700 text-white font-bold rounded-lg text-xs transition-colors shadow-sm shadow-brand-600/25 flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {savingCustomer ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>Save & Select Client</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
