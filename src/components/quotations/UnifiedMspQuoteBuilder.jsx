import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Building2, Sparkles, Plus, Trash2, Copy, Send, Eye,
  FileCheck2, Check, X, ShieldAlert, Award, FileSpreadsheet,
  Printer, ArrowLeft, ChevronDown, Layers, Receipt, CreditCard,
  Upload, Settings2, Palette, RefreshCw, FileText, Download,
  CheckCircle2, Clock, HelpCircle, ExternalLink, Hash, Percent,
  Image as ImageIcon, Lock, XCircle, MessageSquare, Share2
} from 'lucide-react';
import toast from 'react-hot-toast';
import AppSelect from '../AppSelect';
import GlassSelect from '../GlassSelect';
import { formatCurrency, formatDate } from '../../utils/formatters';
import ZohoQuotePaper from './ZohoQuotePaper';
import ServiceCombobox from './ServiceCombobox';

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

const INDIAN_BRANCHES = [
  { value: 'Head Office - Tamil Nadu', label: 'Head Office - Tamil Nadu (33)', stateCode: '33', state: 'Tamil Nadu' },
  { value: 'Karnataka Regional Office', label: 'Karnataka Branch - Bengaluru (29)', stateCode: '29', state: 'Karnataka' },
  { value: 'Maharashtra Regional Office', label: 'Maharashtra Branch - Mumbai (27)', stateCode: '27', state: 'Maharashtra' },
  { value: 'Delhi NCR Regional Office', label: 'Delhi NCR Branch - New Delhi (07)', stateCode: '07', state: 'Delhi' },
  { value: 'Telangana Regional Office', label: 'Telangana Branch - Hyderabad (36)', stateCode: '36', state: 'Telangana' }
];

const ITEM_CATEGORIES = [
  'Software',
  'Cloud Infrastructure',
  'Managed Service / SLA',
  'Hardware',
  'Professional Services',
  'Cybersecurity'
];

const DEFAULT_TERMS = 
`1. Payment Terms: 100% advance against Proforma Invoice / Official PO.
2. Applicable Taxes: Goods & Services Tax (GST) as mandated by the Government of India.
3. Provisioning SLA: Electronic license issuance and setup within 24-48 business hours upon payment confirmation.
4. Validity: This commercial proposal is valid for the selected validity period from the quote date.`;

const DEFAULT_CUSTOMER_NOTES = 
`Thank you for your business. We look forward to powering your IT and Cloud infrastructure.`;

export default function UnifiedMspQuoteBuilder({
  initialQuote = null,
  parentQuote = null,
  onSaveSuccess,
  onCancel,
  apiToken,
  adminFilterData = {},
  user = {}
}) {
  const isEdit = Boolean(initialQuote?.id);
  const [quoteStatus, setQuoteStatus] = useState(initialQuote?.status || 'draft');
  const [respondedAt, setRespondedAt] = useState(initialQuote?.responded_at || null);
  const [clientFeedback, setClientFeedback] = useState(initialQuote?.client_feedback || '');
  const [responseToken, setResponseToken] = useState(initialQuote?.response_token || '');

  useEffect(() => {
    if (initialQuote) {
      setQuoteStatus(initialQuote.status || 'draft');
      setRespondedAt(initialQuote.responded_at || null);
      setClientFeedback(initialQuote.client_feedback || '');
      setResponseToken(initialQuote.response_token || '');
    }
  }, [initialQuote]);

  const isQuoteSent = Boolean(
    initialQuote?.id &&
    (quoteStatus === 'sent' || quoteStatus === 'agreed' || quoteStatus === 'accepted') &&
    quoteStatus !== 'invoiced' &&
    !initialQuote.invoice_number
  );
  const isAlreadyInvoiced = Boolean(
    quoteStatus === 'invoiced' || initialQuote?.invoice_number
  );

  // Sub-tab: 'edit' | 'preview'
  const [subTab, setSubTab] = useState('edit');

  // Client Selection & Prospect Mode
  const [isNewClient, setIsNewClient] = useState(Boolean(initialQuote?.is_new_client));
  const [clientsList, setClientsList] = useState([]);
  const [loadingClients, setLoadingClients] = useState(false);
  const [showClientDropdown, setShowClientDropdown] = useState(false);
  const [clientSearch, setClientSearch] = useState('');

  // Primary Client Fields
  const [clientName, setClientName] = useState(initialQuote?.client_name || '');
  const [clientEmail, setClientEmail] = useState(initialQuote?.client_email || '');
  const [salesEmail, setSalesEmail] = useState(initialQuote?.sales_email || user?.email || '');
  const [clientContactPerson, setClientContactPerson] = useState(initialQuote?.contact_person || '');
  const [clientPhone, setClientPhone] = useState(initialQuote?.contact_number || '');
  const [clientBillingAddress, setClientBillingAddress] = useState(initialQuote?.billing_address || '');
  const [clientGstin, setClientGstin] = useState(initialQuote?.client_gstin || '');
  const [selectedDepartmentId, setSelectedDepartmentId] = useState(initialQuote?.department_id || '');

  // Zoho Books Commercial Identifiers
  const [quoteNumber, setQuoteNumber] = useState(initialQuote?.quotation_number || '');
  const [referenceNumber, setReferenceNumber] = useState(initialQuote?.reference_number || '');
  const [branch, setBranch] = useState(initialQuote?.branch || 'Head Office - Tamil Nadu');
  const [quoteDate, setQuoteDate] = useState(
    initialQuote?.quote_date || new Date().toISOString().split('T')[0]
  );
  const [validUntilDays, setValidUntilDays] = useState(() => {
    if (initialQuote?.valid_until && initialQuote?.quote_date) {
      const diff = Math.round((new Date(initialQuote.valid_until) - new Date(initialQuote.quote_date)) / (1000 * 60 * 60 * 24));
      return diff > 0 ? diff : 15;
    }
    return 15;
  });
  const [validUntil, setValidUntil] = useState(
    initialQuote?.valid_until || new Date(Date.now() + 15 * 24 * 60 * 60 * 1000).toISOString().split('T')[0]
  );
  const [salesperson, setSalesperson] = useState(
    initialQuote?.salesperson || user?.fullName || user?.username || 'Authorized Sales Rep'
  );
  const [projectName, setProjectName] = useState(initialQuote?.project_name || '');
  const [subject, setSubject] = useState(initialQuote?.subject || '');

  // Commercial Terms
  const [paymentTerms, setPaymentTerms] = useState(initialQuote?.payment_terms || '100% Advance against Proforma Invoice / PO');
  const [deliveryTimeline, setDeliveryTimeline] = useState('Within 24 to 48 Hours upon PO Receipt');
  const [taxPercent, setTaxPercent] = useState(initialQuote?.tax_percent !== undefined ? parseFloat(initialQuote.tax_percent) : 18);

  // Line items state
  const [lineItems, setLineItems] = useState(() => {
    if (initialQuote?.items) {
      const parsed = typeof initialQuote.items === 'string'
        ? (() => { try { return JSON.parse(initialQuote.items); } catch { return []; } })()
        : initialQuote.items;
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map((it, idx) => ({
          id: it.id || `item_${idx}_${Date.now()}`,
          service: it.service || it.product || it.name || '',
          description: it.description || '',
          category: it.category || 'Software',
          hsnSac: it.hsnSac || '998315',
          period: it.period || '1 Year (Annual)',
          quantity: parseFloat(it.quantity) || 1,
          unit: it.unit || 'nos',
          unitPrice: parseFloat(it.rate || it.unitPrice) || 0,
          discount: parseFloat(it.discount) || 0,
          discountType: it.discountType || '%',
          taxPercent: it.taxPercent !== undefined ? parseFloat(it.taxPercent) : 18,
          totalPrice: parseFloat(it.totalPrice || it.amount) || 0
        }));
      }
    }
    return [
      {
        id: `item_0_${Date.now()}`,
        service: 'Microsoft 365 Business Premium',
        description: 'Cloud Productivity, Advanced Security & Device Management suite',
        category: 'Software',
        hsnSac: '998315',
        period: '1 Year (Annual)',
        quantity: 10,
        unit: 'users',
        unitPrice: 1850,
        discount: 0,
        discountType: '%',
        taxPercent: 18,
        totalPrice: 18500
      }
    ];
  });

  // Active services for selected client
  const [availableServices, setAvailableServices] = useState([]);
  const [selectedServiceIds, setSelectedServiceIds] = useState(new Set());
  const [loadingServices, setLoadingServices] = useState(false);
  const [catalogServices, setCatalogServices] = useState([]);
  const [loadingCatalog, setLoadingCatalog] = useState(false);

  // Settlement & Notes
  const [commercialDiscount, setCommercialDiscount] = useState(parseFloat(initialQuote?.discount_amount) || 0);
  const [discountType, setDiscountType] = useState(initialQuote?.discount_percent > 0 ? 'percent' : 'flat');
  const [tdsTcsType, setTdsTcsType] = useState(initialQuote?.tds_tcs_type || 'none');
  const [tdsTcsRate, setTdsTcsRate] = useState(parseFloat(initialQuote?.tds_tcs_rate) || 0);
  const [adjustment, setAdjustment] = useState(parseFloat(initialQuote?.adjustment) || 0);
  const [autoRoundOff, setAutoRoundOff] = useState(true);
  const [customerNotes, setCustomerNotes] = useState(initialQuote?.customer_notes || DEFAULT_CUSTOMER_NOTES);
  const [termsConditions, setTermsConditions] = useState(initialQuote?.terms_conditions || DEFAULT_TERMS);
  const [aiPitch, setAiPitch] = useState(initialQuote?.ai_pitch || '');

  // Custom Fields System
  const [customFields, setCustomFields] = useState(() => {
    if (initialQuote?.custom_fields) {
      const parsed = typeof initialQuote.custom_fields === 'string'
        ? (() => { try { return JSON.parse(initialQuote.custom_fields); } catch { return []; } })()
        : initialQuote.custom_fields;
      if (Array.isArray(parsed)) return parsed;
    }
    return [];
  });
  const [showCustomFieldModal, setShowCustomFieldModal] = useState(false);
  const [newCustomField, setNewCustomField] = useState({ label: '', value: '', placement: 'header' });

  // Company Branding & GST Settings State
  const [branding, setBranding] = useState({
    company_name: 'Enterprise Solutions & Services',
    tagline: 'Managed Cloud, IT Infrastructure & Cybersecurity',
    address: 'Tech Park, Main Boulevard, Chennai, Tamil Nadu, India, 600001',
    gstin: '33AAAAA0000A1Z5',
    pan: 'AAAAA0000A',
    cin: '',
    email: 'billing@enterprisesolutions.io',
    phone: '+91 44 4000 0000',
    website: 'https://enterprisesolutions.io',
    logo_url: '',
    default_tax_percent: 18,
    default_tax_type: 'IGST',
    bank_name: 'HDFC Bank Ltd',
    account_number: '50200000000000',
    ifsc: 'HDFC0000001',
    branch: 'Main Branch',
    swift_code: '',
    upi_id: 'billing@hdfcbank',
    signatory_name: 'Authorized Signatory',
    signatory_title: 'Director / Authorized Signatory',
    msme_udyam: '',
    msme_type: 'Micro',
    include_msme: false,
    include_banking: true,
    registered_office: 'Tech Park, Main Boulevard, Chennai, Tamil Nadu, India, 600001'
  });
  const [showBrandingModal, setShowBrandingModal] = useState(false);
  const [savingBranding, setSavingBranding] = useState(false);

  // Template System State
  const [templates, setTemplates] = useState([]);
  const [selectedTemplateKey, setSelectedTemplateKey] = useState(initialQuote?.template_id || 'executive_msp');
  const [showTemplateModal, setShowTemplateModal] = useState(false);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [newTemplateData, setNewTemplateData] = useState({ name: '', description: '', layoutType: 'system' });
  const [uploadedTemplateFile, setUploadedTemplateFile] = useState(null);

  // UI / Action states
  const [submitting, setSubmitting] = useState(false);
  const [teamMembersList, setTeamMembersList] = useState([]);

  // Sync valid until date when days chip is clicked
  useEffect(() => {
    if (!quoteDate) return;
    const base = new Date(quoteDate);
    base.setDate(base.getDate() + validUntilDays);
    setValidUntil(base.toISOString().split('T')[0]);
  }, [quoteDate, validUntilDays]);

  // Load clients, branding, templates, and next quote number
  useEffect(() => {
    const headers = apiToken ? { Authorization: `Bearer ${apiToken}` } : {};

    // 1. Load Next Quote#
    if (!isEdit && !quoteNumber) {
      fetch('/api/quotations/next-number', { headers })
        .then(res => res.ok ? res.json() : null)
        .then(data => {
          if (data?.nextNumber) setQuoteNumber(data.nextNumber);
        })
        .catch(() => {});
    }

    // 2. Load Clients List
    setLoadingClients(true);
    fetch('/api/quotations/clients', { headers })
      .then(res => res.ok ? res.json() : { clients: [] })
      .then(data => {
        setClientsList(data.clients || []);
      })
      .catch(() => {})
      .finally(() => setLoadingClients(false));

    // 3. Load Catalog Services
    setLoadingCatalog(true);
    fetch('/api/quotations/catalog-services', { headers })
      .then(res => res.ok ? res.json() : [])
      .then(data => {
        if (Array.isArray(data)) setCatalogServices(data);
      })
      .catch((err) => console.error('Failed to load catalog services:', err))
      .finally(() => setLoadingCatalog(false));

    // 4. Load Team Members (sales users)
    fetch('/api/quotations/admin-filters', { headers })
      .then(res => res.ok ? res.json() : null)
      .then(data => {
        if (Array.isArray(data?.teamMembers)) {
          setTeamMembersList(data.teamMembers);
        }
      })
      .catch(() => {});

    // 5. Load Company Branding
    fetch('/api/quotations/branding', { headers })
      .then(res => res.ok ? res.json() : null)
      .then(data => {
        if (data?.branding) setBranding(data.branding);
      })
      .catch(() => {});

    // 6. Load Quotation Templates
    fetch('/api/quotations/templates', { headers })
      .then(res => res.ok ? res.json() : null)
      .then(data => {
        if (Array.isArray(data?.templates)) {
          setTemplates(data.templates);
        }
      })
      .catch(() => {});
  }, [apiToken, isEdit]);

  // Fetch active services when an existing client is selected
  useEffect(() => {
    if (!clientName || isNewClient) {
      setAvailableServices([]);
      return;
    }
    const headers = apiToken ? { Authorization: `Bearer ${apiToken}` } : {};
    setLoadingServices(true);
    fetch(`/api/quotations/client-services/${encodeURIComponent(clientName)}`, { headers })
      .then(res => res.ok ? res.json() : { services: [] })
      .then(data => {
        const svcs = data.services || [];
        setAvailableServices(svcs);
        if (data.client) {
          if (data.client.client_email && !clientEmail) setClientEmail(data.client.client_email);
          if (data.client.sales_email && !salesEmail) setSalesEmail(data.client.sales_email);
          if (data.client.contact_person && !clientContactPerson) setClientContactPerson(data.client.contact_person);
          if (data.client.contact_number && !clientPhone) setClientPhone(data.client.contact_number);
          if (data.client.billing_address && !clientBillingAddress) setClientBillingAddress(data.client.billing_address);
          if (data.client.client_gstin && !clientGstin) setClientGstin(data.client.client_gstin);
        }
      })
      .catch(() => {})
      .finally(() => setLoadingServices(false));
  }, [clientName, isNewClient, apiToken]);

  // Recalculate line items amounts
  const handleItemChange = (id, field, value) => {
    setLineItems(prev => prev.map(item => {
      if (item.id !== id) return item;
      const updated = { ...item, [field]: value };
      const qty = parseFloat(updated.quantity) || 1;
      const rate = parseFloat(updated.unitPrice) || 0;
      const disc = parseFloat(updated.discount) || 0;
      let lineTotal = 0;
      if (updated.discountType === '%') {
        const raw = qty * rate;
        lineTotal = raw - (raw * (disc / 100));
      } else {
        lineTotal = (qty * rate) - disc;
      }
      updated.totalPrice = Math.max(0, lineTotal);
      return updated;
    }));
  };

  // Handle auto-filling all details when a service is selected from dropdown
  const handleSelectServiceForItem = (itemId, serviceObj) => {
    setLineItems(prev => prev.map(item => {
      if (item.id !== itemId) return item;
      const qty = parseFloat(item.quantity) || 1;
      const rate = parseFloat(serviceObj.unitRate) || 0;
      const disc = parseFloat(item.discount) || 0;
      let lineTotal = 0;
      if (item.discountType === '%') {
        const raw = qty * rate;
        lineTotal = raw - (raw * (disc / 100));
      } else {
        lineTotal = (qty * rate) - disc;
      }

      return {
        ...item,
        service: serviceObj.name || '',
        description: serviceObj.description || item.description || '',
        category: serviceObj.category || item.category || 'Software',
        hsnSac: serviceObj.hsnSac || item.hsnSac || '998315',
        unitPrice: rate,
        taxPercent: serviceObj.taxPercent !== undefined ? serviceObj.taxPercent : (item.taxPercent || 18),
        totalPrice: Math.max(0, lineTotal)
      };
    }));
    toast.success(`Auto-filled details for "${serviceObj.name}"!`, { icon: '✨', duration: 2500 });
  };

  const handleAddItemRow = (customDefaults = {}) => {
    const newRow = {
      id: `item_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      service: customDefaults.service || '',
      description: customDefaults.description || '',
      category: customDefaults.category || 'Software',
      hsnSac: customDefaults.hsnSac || '998315',
      period: customDefaults.period || '1 Year (Annual)',
      quantity: customDefaults.quantity || 1,
      unit: customDefaults.unit || 'nos',
      unitPrice: customDefaults.unitPrice || 0,
      discount: 0,
      discountType: '%',
      taxPercent: 18,
      totalPrice: (customDefaults.quantity || 1) * (customDefaults.unitPrice || 0)
    };
    setLineItems(prev => [...prev, newRow]);
  };

  const handleDuplicateItem = (item) => {
    const copy = {
      ...item,
      id: `item_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`
    };
    setLineItems(prev => [...prev, copy]);
  };

  const handleRemoveItem = (id) => {
    if (lineItems.length === 1) {
      toast.error('Quotation must have at least one line item.');
      return;
    }
    setLineItems(prev => prev.filter(it => it.id !== id));
  };

  // Add all active renewal services into line items
  const handleImportAllActiveServices = () => {
    if (!availableServices || availableServices.length === 0) return;
    const newRows = availableServices.map((svc, i) => ({
      id: `svc_${svc.id}_${Date.now()}_${i}`,
      service: svc.service,
      description: `Contract renewal for ${svc.service} - Ref #${svc.unique_id || svc.id}`,
      category: 'Software',
      hsnSac: '998315',
      period: '1 Year (Annual)',
      quantity: svc.quantity || 1,
      unit: 'licenses',
      unitPrice: svc.value || 0,
      discount: 0,
      discountType: '%',
      taxPercent: 18,
      totalPrice: svc.value || 0
    }));
    setLineItems(newRows);
    setSelectedServiceIds(new Set(availableServices.map(s => s.id)));
    toast.success(`Imported ${newRows.length} active service contracts.`);
  };

  // Financial Calculations
  const grossSubtotal = useMemo(() => {
    return lineItems.reduce((acc, it) => acc + (parseFloat(it.totalPrice) || 0), 0);
  }, [lineItems]);

  const discountAmount = useMemo(() => {
    if (discountType === 'percent') {
      return (grossSubtotal * (commercialDiscount / 100));
    }
    return Math.min(grossSubtotal, commercialDiscount);
  }, [grossSubtotal, commercialDiscount, discountType]);

  const taxableAmount = useMemo(() => {
    return Math.max(0, grossSubtotal - discountAmount);
  }, [grossSubtotal, discountAmount]);

  // Tax treatment: Intra-state vs Inter-state detection
  const isInterState = useMemo(() => {
    const branchState = branch.includes('Tamil Nadu') ? '33' : (branch.includes('Karnataka') ? '29' : (branch.includes('Maharashtra') ? '27' : ''));
    const clientState = clientGstin ? clientGstin.substring(0, 2) : '';
    if (branchState && clientState && branchState !== clientState) {
      return true;
    }
    return false;
  }, [branch, clientGstin]);

  const taxAmount = useMemo(() => {
    return Math.round((taxableAmount * (taxPercent / 100)) * 100) / 100;
  }, [taxableAmount, taxPercent]);

  const halfTaxAmount = useMemo(() => {
    return Math.round((taxAmount / 2) * 100) / 100;
  }, [taxAmount]);

  const computedTdsTcs = useMemo(() => {
    if (tdsTcsType === 'none' || !tdsTcsRate) return 0;
    const factor = tdsTcsRate / 100;
    return Math.round((taxableAmount * factor) * 100) / 100;
  }, [taxableAmount, tdsTcsType, tdsTcsRate]);

  const grandTotalBeforeRound = useMemo(() => {
    let tot = taxableAmount + taxAmount + (parseFloat(adjustment) || 0);
    if (tdsTcsType === 'tds') {
      tot -= computedTdsTcs;
    } else if (tdsTcsType === 'tcs') {
      tot += computedTdsTcs;
    }
    return tot;
  }, [taxableAmount, taxAmount, adjustment, tdsTcsType, computedTdsTcs]);

  const roundOffAmount = useMemo(() => {
    if (!autoRoundOff) return 0;
    const rounded = Math.round(grandTotalBeforeRound);
    return Math.round((rounded - grandTotalBeforeRound) * 100) / 100;
  }, [autoRoundOff, grandTotalBeforeRound]);

  const grandTotal = useMemo(() => {
    return Math.max(0, Math.round(grandTotalBeforeRound + roundOffAmount));
  }, [grandTotalBeforeRound, roundOffAmount]);

  const amountInWords = useMemo(() => {
    return numberToIndianWords(grandTotal);
  }, [grandTotal]);

  // Custom Fields Handler
  const handleAddCustomField = () => {
    if (!newCustomField.label.trim()) {
      toast.error('Field label cannot be empty.');
      return;
    }
    setCustomFields(prev => [
      ...prev,
      {
        id: `cf_${Date.now()}`,
        label: newCustomField.label.trim(),
        value: newCustomField.value.trim(),
        placement: newCustomField.placement || 'header'
      }
    ]);
    setNewCustomField({ label: '', value: '', placement: 'header' });
    setShowCustomFieldModal(false);
    toast.success('Custom field added to quotation.');
  };

  const handleRemoveCustomField = (id) => {
    setCustomFields(prev => prev.filter(cf => cf.id !== id));
  };

  // Save Company Branding
  const handleSaveBranding = async () => {
    setSavingBranding(true);
    try {
      const res = await fetch('/api/quotations/branding', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(apiToken ? { Authorization: `Bearer ${apiToken}` } : {})
        },
        body: JSON.stringify(branding)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save branding');
      toast.success('Company branding and GST settings saved.');
      setShowBrandingModal(false);
    } catch (err) {
      toast.error(err.message || 'Error updating branding');
    } finally {
      setSavingBranding(false);
    }
  };

  // Upload or Save Template Handler
  const handleSaveOrUploadTemplate = async () => {
    if (!newTemplateData.name.trim()) {
      toast.error('Please enter a template name.');
      return;
    }
    setSavingTemplate(true);
    try {
      let tpHtml = '';
      if (uploadedTemplateFile) {
        tpHtml = await uploadedTemplateFile.text();
      }
      const payload = {
        name: newTemplateData.name.trim(),
        description: newTemplateData.description.trim() || 'Custom MSP Commercial Quotation Template',
        layoutType: newTemplateData.layoutType || 'system',
        branding: branding,
        customFields: customFields,
        templateHtml: tpHtml,
        cssTheme: { primaryColor: '#7c3aed', font: 'sans-serif' }
      };

      const res = await fetch('/api/quotations/templates', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(apiToken ? { Authorization: `Bearer ${apiToken}` } : {})
        },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create template');
      toast.success(`Template "${data.template.name}" added successfully.`);
      setTemplates(prev => [...prev, data.template]);
      setSelectedTemplateKey(data.template.template_key);
      setShowTemplateModal(false);
      setNewTemplateData({ name: '', description: '', layoutType: 'system' });
      setUploadedTemplateFile(null);
    } catch (err) {
      toast.error(err.message || 'Error creating template');
    } finally {
      setSavingTemplate(false);
    }
  };

  // Dispatch Quotation: Draft vs Official Send
  const handleDispatchQuotation = async (sendEmailNow = true) => {
    if (!clientName.trim()) {
      toast.error('Please select or specify a client name.');
      return;
    }
    if (!clientEmail.trim()) {
      toast.error('Client recipient email address is required.');
      return;
    }
    if (!lineItems || lineItems.length === 0) {
      toast.error('Quotation must contain at least one line item.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        clientName: clientName.trim(),
        clientEmail: clientEmail.trim(),
        salesEmail: salesEmail.trim(),
        salesName: salesperson,
        items: lineItems.map(it => ({
          service: it.service,
          description: it.description,
          category: it.category,
          hsnSac: it.hsnSac,
          period: it.period,
          quantity: it.quantity,
          unit: it.unit,
          unitPrice: it.unitPrice,
          discount: it.discount,
          discountType: it.discountType,
          taxPercent: it.taxPercent,
          totalPrice: it.totalPrice
        })),
        subtotal: grossSubtotal,
        taxPercent,
        taxAmount,
        grandTotal,
        validUntil,
        quoteDate,
        branch,
        quoteNumber: quoteNumber.trim(),
        referenceNumber: referenceNumber.trim(),
        salesperson,
        projectName: projectName.trim(),
        subject: subject.trim(),
        paymentTerms,
        deliveryTimeline,
        customerNotes,
        termsConditions,
        discountPercent: discountType === 'percent' ? commercialDiscount : 0,
        discountAmount,
        tdsTcsType,
        tdsTcsRate,
        tdsTcsAmount: computedTdsTcs,
        adjustment,
        roundOff: roundOffAmount,
        isNewClient,
        clientContactPerson,
        clientPhone,
        clientGstin,
        clientBillingAddress,
        departmentId: selectedDepartmentId || null,
        parentQuoteId: parentQuote?.id || null,
        sendEmailNow,
        status: sendEmailNow ? 'sent' : 'draft',
        customFields,
        branding,
        templateId: selectedTemplateKey
      };

      const res = await fetch('/api/quotations/generate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(apiToken ? { Authorization: `Bearer ${apiToken}` } : {})
        },
        body: JSON.stringify(payload)
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to dispatch quotation');

      toast.success(sendEmailNow ? `Quotation ${data.quotation?.quotation_number || quoteNumber} dispatched to ${clientEmail}!` : 'Quotation draft saved.');
      if (onSaveSuccess) onSaveSuccess(data.quotation);
    } catch (err) {
      toast.error(err.message || 'Error saving quotation');
    } finally {
      setSubmitting(false);
    }
  };

  const filteredClients = useMemo(() => {
    if (!clientSearch) return clientsList;
    return clientsList.filter(c => c.client_name.toLowerCase().includes(clientSearch.toLowerCase()));
  }, [clientsList, clientSearch]);

  const activeTemplate = useMemo(() => {
    return templates.find(t => t.template_key === selectedTemplateKey) || {
      name: 'Executive MSP Modern',
      layout_type: 'system'
    };
  }, [templates, selectedTemplateKey]);

  // Handle 1-Click Convert to Invoice (Only permitted after quotation is sent)
  const handleConvertToInvoiceDirect = async () => {
    if (!initialQuote?.id || !isQuoteSent) {
      toast.error('The quotation must be sent to the client first before converting to an invoice. Please click "Save & Send" first.');
      return;
    }
    if (isAlreadyInvoiced) {
      toast.error(`This quotation has already been converted to Invoice #${initialQuote.invoice_number || 'INV'}.`);
      return;
    }

    setSubmitting(true);
    try {
      const convRes = await fetch(`/api/quotations/${initialQuote.id}/convert-to-invoice`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(apiToken ? { Authorization: `Bearer ${apiToken}` } : {})
        }
      });
      const convData = await convRes.json();
      if (!convRes.ok) throw new Error(convData.error || 'Failed to convert to invoice');

      toast.success(
        `Quotation successfully converted to Invoice #${convData.invoice_number || 'INV'}!`,
        { icon: '🧾', duration: 4000 }
      );

      if (onSaveSuccess) {
        onSaveSuccess(convData.quotation || { ...initialQuote, id: initialQuote.id, status: 'invoiced', invoice_number: convData.invoice_number });
      }
    } catch (err) {
      toast.error(err.message || 'Error converting to invoice');
    } finally {
      setSubmitting(false);
    }
  };

  // Handle Verbal Won / Mark Agreed
  const handleMarkAgreed = async () => {
    if (!initialQuote?.id) {
      setQuoteStatus('agreed');
      setRespondedAt(new Date().toISOString());
      toast.success('Client marked as Agreed / Won!');
      return;
    }
    try {
      const res = await fetch(`/api/quotations/${initialQuote.id}/agree`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(apiToken ? { Authorization: `Bearer ${apiToken}` } : {})
        }
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to agree quotation');
      setQuoteStatus('agreed');
      setRespondedAt(data.quotation?.responded_at || new Date().toISOString());
      toast.success(data.message || 'Quotation marked as Agreed / Won!');
      if (onSaveSuccess) onSaveSuccess(data.quotation);
    } catch (err) {
      toast.error(err.message);
    }
  };

  // Handle Mark Disagreed / Revisions Requested
  const handleMarkDisagreed = async (reason = '') => {
    const feedbackText = reason || prompt('Enter client feedback / revision reason:', clientFeedback || 'Client requested commercial adjustment') || 'Client requested revisions.';
    if (!initialQuote?.id) {
      setQuoteStatus('disagreed');
      setRespondedAt(new Date().toISOString());
      setClientFeedback(feedbackText);
      toast.success('Marked quotation as Revisions Requested.');
      return;
    }
    try {
      const res = await fetch(`/api/quotations/${initialQuote.id}/disagree`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(apiToken ? { Authorization: `Bearer ${apiToken}` } : {})
        },
        body: JSON.stringify({ feedback: feedbackText })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update quotation');
      setQuoteStatus('disagreed');
      setRespondedAt(data.quotation?.responded_at || new Date().toISOString());
      setClientFeedback(feedbackText);
      toast.success('Quotation marked as Changes Requested.');
      if (onSaveSuccess) onSaveSuccess(data.quotation);
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleCopyClientLink = () => {
    const token = responseToken || initialQuote?.response_token;
    if (!token) {
      toast.error('Client link will be active once quotation is sent.');
      return;
    }
    const origin = window.location.origin;
    const url = `${origin}/quotations/respond?token=${encodeURIComponent(token)}`;
    navigator.clipboard.writeText(url);
    toast.success('Client approval link copied to clipboard!', { icon: '🔗' });
  };

  const handleOpenClientPortal = () => {
    const token = responseToken || initialQuote?.response_token;
    if (!token) {
      toast.error('Please dispatch quotation first to access live client portal.');
      return;
    }
    const url = `/quotations/respond?token=${encodeURIComponent(token)}`;
    window.open(url, '_blank');
  };

  const quoteForPreview = useMemo(() => {
    return {
      id: initialQuote?.id,
      quotation_number: quoteNumber || 'QT-0001',
      reference_number: referenceNumber,
      client_name: clientName || 'Client Name / Enterprise',
      client_email: clientEmail,
      contact_person: clientContactPerson,
      billing_address: clientBillingAddress,
      client_gstin: clientGstin,
      branch: branch || 'Head Office',
      salesperson: salesperson || 'Authorized Sales Rep',
      subject: subject || '',
      quote_date: quoteDate,
      valid_until: validUntil,
      payment_terms: paymentTerms,
      status: quoteStatus,
      responded_at: respondedAt,
      client_feedback: clientFeedback,
      response_token: responseToken || initialQuote?.response_token,
      security_token: initialQuote?.security_token,
      invoice_number: initialQuote?.invoice_number,
      items: lineItems.map((it, idx) => ({
        id: it.id || idx,
        service: it.service,
        description: it.description,
        hsnSac: it.hsnSac || '998315',
        quantity: it.quantity,
        unit: it.unit || 'nos',
        rate: it.unitPrice,
        unitPrice: it.unitPrice,
        discount: it.discount,
        amount: it.totalPrice,
        totalPrice: it.totalPrice
      })),
      subtotal: grossSubtotal,
      discount_amount: discountAmount,
      tax_percent: taxPercent,
      tax_amount: taxAmount,
      round_off: roundOffAmount,
      adjustment: adjustment,
      grand_total: grandTotal,
      customer_notes: customerNotes,
      terms_conditions: termsConditions,
      branding: branding,
      custom_fields: customFields,
      template_id: selectedTemplateKey
    };
  }, [
    initialQuote, quoteNumber, referenceNumber, clientName, clientEmail,
    clientContactPerson, clientBillingAddress, clientGstin, branch, salesperson,
    subject, quoteDate, validUntil, paymentTerms, lineItems, grossSubtotal,
    discountAmount, taxPercent, taxAmount, roundOffAmount, adjustment,
    grandTotal, customerNotes, termsConditions, branding, customFields,
    selectedTemplateKey, quoteStatus, respondedAt, clientFeedback, responseToken
  ]);

  return (
    <div className="space-y-6">
      {/* ─────────────────────────────────────────────────────────────
          LIVE CLIENT APPROVAL & REJECTION TRACKER BANNER
      ────────────────────────────────────────────────────────────── */}
      <div className={`p-4 rounded-2xl border transition-all ${
        (quoteStatus === 'agreed' || quoteStatus === 'accepted')
          ? 'bg-gradient-to-r from-emerald-50 via-teal-50 to-emerald-50 dark:from-emerald-950/40 dark:via-teal-950/30 dark:to-emerald-950/40 border-emerald-300 dark:border-emerald-700/60 shadow-sm'
          : (quoteStatus === 'disagreed' || quoteStatus === 'rejected')
          ? 'bg-gradient-to-r from-rose-50 via-amber-50 to-rose-50 dark:from-rose-950/40 dark:via-amber-950/30 dark:to-rose-950/40 border-rose-300 dark:border-rose-700/60 shadow-sm'
          : quoteStatus === 'sent'
          ? 'bg-gradient-to-r from-blue-50 via-indigo-50 to-sky-50 dark:from-blue-950/40 dark:via-indigo-950/30 dark:to-sky-950/40 border-blue-300 dark:border-blue-700/60 shadow-sm'
          : 'bg-white dark:bg-surface-800/80 border-surface-200 dark:border-surface-700 shadow-2xs'
      }`}>
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          {/* Status info & icon */}
          <div className="flex items-start sm:items-center gap-3">
            {(quoteStatus === 'agreed' || quoteStatus === 'accepted') ? (
              <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-md">
                <CheckCircle2 className="w-5 h-5" />
              </div>
            ) : (quoteStatus === 'disagreed' || quoteStatus === 'rejected') ? (
              <div className="w-10 h-10 rounded-xl bg-rose-600 text-white flex items-center justify-center shrink-0 shadow-md">
                <XCircle className="w-5 h-5" />
              </div>
            ) : quoteStatus === 'sent' ? (
              <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0 shadow-md relative">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-xl bg-blue-400 opacity-40"></span>
                <Clock className="w-5 h-5 relative" />
              </div>
            ) : (
              <div className="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0 border border-amber-300/40">
                <FileSpreadsheet className="w-5 h-5" />
              </div>
            )}

            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[10px] font-extrabold uppercase tracking-widest text-surface-500 dark:text-surface-400">
                  Live Client Track:
                </span>
                {(quoteStatus === 'agreed' || quoteStatus === 'accepted') ? (
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-black bg-emerald-600 text-white shadow-xs inline-flex items-center gap-1">
                    <Check className="w-3 h-3" /> CLIENT APPROVED (WON)
                  </span>
                ) : (quoteStatus === 'disagreed' || quoteStatus === 'rejected') ? (
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-black bg-rose-600 text-white shadow-xs inline-flex items-center gap-1">
                    <X className="w-3 h-3" /> REVISIONS REQUESTED
                  </span>
                ) : quoteStatus === 'sent' ? (
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-black bg-blue-600 text-white shadow-xs inline-flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-white animate-pulse"></span> AWAITING CLIENT ACTION
                  </span>
                ) : (
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200">
                    DRAFT (UNSENT)
                  </span>
                )}

                {respondedAt && (
                  <span className="text-[11px] text-surface-500">
                    • Recorded: {formatDate(respondedAt)}
                  </span>
                )}
              </div>

              {/* Remarks or sub-text */}
              {(quoteStatus === 'agreed' || quoteStatus === 'accepted') ? (
                <p className="text-xs text-emerald-900 dark:text-emerald-200 mt-1">
                  Client accepted this proposal online! Active renewals &amp; SLAs are enrolled. Ready for formal GST Invoicing.
                  {clientFeedback && <span className="block italic text-[11px] text-emerald-800 dark:text-emerald-300 font-medium mt-0.5">"{clientFeedback}"</span>}
                </p>
              ) : (quoteStatus === 'disagreed' || quoteStatus === 'rejected') ? (
                <p className="text-xs text-rose-900 dark:text-rose-200 mt-1">
                  Client requested revisions: <strong className="font-semibold italic">"{clientFeedback || 'Price adjustment or scope terms review requested.'}"</strong>
                </p>
              ) : quoteStatus === 'sent' ? (
                <p className="text-xs text-blue-900 dark:text-blue-200 mt-1">
                  Official proposal dispatched to <strong className="underline">{clientEmail || 'client'}</strong>. Client can view, accept or request changes in real-time.
                </p>
              ) : (
                <p className="text-xs text-surface-600 dark:text-surface-400 mt-0.5">
                  Compose line items and click <strong>"Send to Client"</strong> to trigger real-time approval tracking.
                </p>
              )}
            </div>
          </div>

          {/* Quick Actions & Live Simulator */}
          <div className="flex items-center gap-2 flex-wrap shrink-0">
            {/* Copy Client Link */}
            {(responseToken || initialQuote?.response_token) && (
              <button
                type="button"
                onClick={handleCopyClientLink}
                className="px-2.5 py-1.5 rounded-xl text-xs font-bold bg-white dark:bg-surface-800 text-surface-700 dark:text-surface-300 border border-surface-200 dark:border-surface-700 hover:bg-surface-50 dark:hover:bg-surface-700 transition-colors flex items-center gap-1 cursor-pointer"
                title="Copy client approval link"
              >
                <Copy className="w-3 h-3 text-brand-600" />
                <span>Copy Client Link</span>
              </button>
            )}

            {/* Open Client Response Portal */}
            {(responseToken || initialQuote?.response_token) && (
              <button
                type="button"
                onClick={handleOpenClientPortal}
                className="px-2.5 py-1.5 rounded-xl text-xs font-bold bg-white dark:bg-surface-800 text-surface-700 dark:text-surface-300 border border-surface-200 dark:border-surface-700 hover:bg-surface-50 dark:hover:bg-surface-700 transition-colors flex items-center gap-1 cursor-pointer"
                title="Test / Open Client Portal"
              >
                <ExternalLink className="w-3 h-3 text-blue-600" />
                <span>Open Portal ↗</span>
              </button>
            )}

            {/* Quick status actions */}
            {quoteStatus !== 'agreed' && quoteStatus !== 'accepted' && (
              <button
                type="button"
                onClick={handleMarkAgreed}
                className="px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition-colors flex items-center gap-1 cursor-pointer"
                title="Client agreed verbally over call or email"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Mark Agreed</span>
              </button>
            )}

            {quoteStatus !== 'disagreed' && quoteStatus !== 'rejected' && (
              <button
                type="button"
                onClick={() => handleMarkDisagreed()}
                className="px-3 py-1.5 rounded-xl text-xs font-bold bg-rose-50 hover:bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300 border border-rose-200 dark:border-rose-800 transition-colors flex items-center gap-1 cursor-pointer"
                title="Client requested revisions"
              >
                <XCircle className="w-3.5 h-3.5" />
                <span>Mark Revisions</span>
              </button>
            )}

            {/* Convert to Invoice CTA if agreed */}
            {(quoteStatus === 'agreed' || quoteStatus === 'accepted') && !isAlreadyInvoiced && (
              <button
                type="button"
                onClick={handleConvertToInvoiceDirect}
                disabled={submitting}
                className="px-3 py-1.5 rounded-xl text-xs font-extrabold bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white shadow-md flex items-center gap-1 cursor-pointer animate-pulse"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Convert to Invoice</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* ─────────────────────────────────────────────────────────────
          TOP CONTROL BAR: Mode, Sub-Tabs, Template Selector & Branding
      ────────────────────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 bg-white dark:bg-surface-800 rounded-2xl border border-surface-200 dark:border-surface-700 shadow-2xs">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab('edit')}
            className={`px-3 py-1.5 text-xs font-bold rounded-xl transition-all cursor-pointer flex items-center gap-1.5 ${
              subTab === 'edit'
                ? 'bg-brand-600 text-white shadow-xs'
                : 'text-surface-600 dark:text-surface-400 hover:text-surface-900 dark:hover:text-white bg-surface-100 dark:bg-surface-900'
            }`}
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>1. Commercial Quotation Builder</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('preview')}
            className={`px-3 py-1.5 text-xs font-bold rounded-xl transition-all cursor-pointer flex items-center gap-1.5 ${
              subTab === 'preview'
                ? 'bg-brand-600 text-white shadow-xs'
                : 'text-surface-600 dark:text-surface-400 hover:text-surface-900 dark:hover:text-white bg-surface-100 dark:bg-surface-900'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            <span>2. Live Client Document &amp; Email Preview</span>
          </button>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {/* Template Switcher */}
          <div className="flex items-center gap-1.5 bg-surface-50 dark:bg-surface-900 px-2.5 py-1 rounded-xl border border-surface-200 dark:border-surface-700 text-xs">
            <Palette className="w-3.5 h-3.5 text-brand-600 dark:text-purple-400" />
            <span className="text-[11px] font-bold text-surface-600 dark:text-surface-400">Template:</span>
            <select
              value={selectedTemplateKey}
              onChange={(e) => setSelectedTemplateKey(e.target.value)}
              className="bg-transparent text-xs font-bold text-surface-900 dark:text-white focus:outline-none cursor-pointer pr-1"
            >
              <option value="executive_msp">Executive MSP Modern (Default)</option>
              <option value="zoho_classic">Zoho Books Classic Estimate</option>
              <option value="enterprise_compact">Enterprise Compact Tender</option>
              {templates.filter(t => !['executive_msp', 'zoho_classic', 'enterprise_compact'].includes(t.template_key)).map(t => (
                <option key={t.template_key} value={t.template_key}>
                  {t.name} (Custom Uploaded)
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setShowTemplateModal(true)}
              className="px-2 py-0.5 rounded text-[10px] font-bold bg-brand-100 dark:bg-brand-900/60 text-brand-700 dark:text-purple-300 hover:bg-brand-200 transition-colors"
              title="Upload new template or manage templates"
            >
              + Template
            </button>
          </div>

          {/* Branding & GST Editor Trigger */}
          <button
            type="button"
            onClick={() => setShowBrandingModal(true)}
            className="px-3 py-1.5 rounded-xl border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 hover:bg-surface-50 dark:hover:bg-surface-700 text-xs font-bold text-surface-800 dark:text-surface-200 flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Settings2 className="w-3.5 h-3.5 text-brand-600 dark:text-purple-400" />
            <span>Logo, GST &amp; Bank</span>
          </button>

          {/* Custom Fields Trigger */}
          <button
            type="button"
            onClick={() => setShowCustomFieldModal(true)}
            className="px-3 py-1.5 rounded-xl border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 hover:bg-surface-50 dark:hover:bg-surface-700 text-xs font-bold text-surface-800 dark:text-surface-200 flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Hash className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
            <span>+ Custom Field {customFields.length > 0 && `(${customFields.length})`}</span>
          </button>
        </div>
      </div>

      {/* ─────────────────────────────────────────────────────────────
          VIEW 1: COMMERCIAL QUOTATION BUILDER
      ────────────────────────────────────────────────────────────── */}
      {subTab === 'edit' && (
        <div className="space-y-5 animate-in fade-in duration-150">
          
          {/* CARD 1: CLIENT & QUOTATION COMMERCIAL TERMS */}
          <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-surface-800/90 border border-surface-200 dark:border-surface-700/80 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-surface-100 dark:border-surface-700/70">
              <div className="flex items-center gap-2">
                <Building2 className="w-4 h-4 text-brand-600 dark:text-purple-400" />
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
                          ? 'bg-brand-600 text-white shadow-xs'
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

            {/* Client Mode Switcher: Existing Client vs. New Unonboarded Prospect */}
            <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-surface-50 dark:bg-surface-900/60 border border-surface-200 dark:border-surface-700/60">
              <div className="flex items-center gap-1.5 p-1 rounded-xl bg-surface-200/60 dark:bg-surface-800">
                <button
                  type="button"
                  onClick={() => setIsNewClient(false)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                    !isNewClient
                      ? 'bg-white dark:bg-surface-700 text-brand-700 dark:text-purple-300 shadow-xs'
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
                    setClientName('');
                    setClientEmail('');
                    setClientContactPerson('');
                    setClientPhone('');
                    setAvailableServices([]);
                    setSelectedServiceIds(new Set());
                    setLineItems([]);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                    isNewClient
                      ? 'bg-gradient-to-r from-brand-600 to-indigo-600 text-white shadow-xs'
                      : 'text-surface-600 dark:text-surface-400 hover:text-surface-900 dark:hover:text-white'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                  <span>New Client (Not Yet Onboarded)</span>
                </button>
              </div>

              {isNewClient ? (
                <div className="flex items-center gap-2 text-xs text-brand-700 dark:text-purple-300 bg-brand-50 dark:bg-brand-950/40 px-3 py-1.5 rounded-lg border border-brand-200 dark:border-brand-800">
                  <Sparkles className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                  <span className="text-[11px] font-medium">
                    <strong>Prospect Mode:</strong> Quote an unonboarded prospect. When agreed, they are automatically enrolled into <strong>Active Renewals</strong> with scheduled reminder emails!
                  </span>
                </div>
              ) : (
                <span className="text-[11px] text-surface-500">
                  Select an existing client to load their active renewals and renewal timeline.
                </span>
              )}
            </div>

            {/* Grid Row 1: Client Selector & Contact Info */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div className="relative">
                <label className="block text-[11px] font-bold text-surface-700 dark:text-surface-300 mb-1 flex items-center justify-between">
                  <span>Client / Enterprise Name *</span>
                  <button
                    type="button"
                    onClick={() => setShowClientDropdown(prev => !prev)}
                    className="text-[10px] text-brand-600 dark:text-purple-400 font-bold hover:underline flex items-center gap-0.5 cursor-pointer"
                  >
                    <Building2 className="w-2.5 h-2.5" />
                    <span>Existing ({clientsList.length})</span>
                  </button>
                </label>
                <div className="relative">
                  <input
                    type="text"
                    value={clientName}
                    onChange={(e) => setClientName(e.target.value)}
                    placeholder="e.g. Enterprise Client Name"
                    className="w-full px-3 py-2 text-xs rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-surface-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-brand-500 font-semibold"
                  />
                  {showClientDropdown && (
                    <div className="absolute top-full left-0 right-0 mt-1 z-50 p-2 rounded-xl bg-white dark:bg-surface-800 border border-surface-200 dark:border-surface-700 shadow-2xl animate-in fade-in zoom-in-95 max-h-60 overflow-y-auto">
                      <input
                        type="text"
                        value={clientSearch}
                        onChange={(e) => setClientSearch(e.target.value)}
                        placeholder="Search existing client..."
                        className="w-full px-2.5 py-1.5 rounded-lg bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-xs mb-1.5 focus:outline-none"
                        autoFocus
                      />
                      <div className="space-y-1">
                        {filteredClients.map((c) => (
                          <button
                            key={c.client_name}
                            type="button"
                            onClick={() => {
                              setClientName(c.client_name);
                              if (c.client_email) setClientEmail(c.client_email);
                              if (c.sales_email) setSalesEmail(c.sales_email);
                              setShowClientDropdown(false);
                            }}
                            className={`w-full text-left px-2.5 py-2 rounded-lg flex items-center justify-between text-xs transition-colors cursor-pointer ${
                              clientName === c.client_name
                                ? 'bg-brand-50 text-brand-700 dark:bg-brand-900/40 dark:text-purple-300 font-bold'
                                : 'hover:bg-surface-100 dark:hover:bg-surface-700/60 text-surface-700 dark:text-surface-300'
                            }`}
                          >
                            <span className="truncate font-medium">{c.client_name}</span>
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-surface-200 dark:bg-surface-700 text-surface-600 dark:text-surface-400 shrink-0">
                              {c.total_services} svc
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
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
                  className="w-full px-3 py-2 text-xs rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-surface-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-brand-500"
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
                  placeholder="sales@enterprisesolutions.io"
                  className="w-full px-3 py-2 text-xs rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-surface-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-brand-500"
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
                  className="w-full px-3 py-2 text-xs rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-surface-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-brand-500"
                />
              </div>
            </div>

            {/* Grid Row 2: Zoho Books Identifiers (Quote#, Reference#, Date, Branch, Salesperson) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 pt-2 border-t border-surface-100 dark:border-surface-700/60">
              <div>
                <label className="block text-[11px] font-bold text-surface-700 dark:text-surface-300 mb-1 flex items-center justify-between">
                  <span>Quote Number *</span>
                  <button
                    type="button"
                    onClick={() => {
                      fetch('/api/quotations/next-number', { headers: apiToken ? { Authorization: `Bearer ${apiToken}` } : {} })
                        .then(r => r.json())
                        .then(d => { if (d.nextNumber) setQuoteNumber(d.nextNumber); });
                    }}
                    className="text-[10px] text-brand-600 dark:text-purple-400 hover:underline flex items-center gap-0.5"
                    title="Generate next sequence"
                  >
                    <RefreshCw className="w-2.5 h-2.5" /> Auto#
                  </button>
                </label>
                <input
                  type="text"
                  value={quoteNumber}
                  onChange={(e) => setQuoteNumber(e.target.value)}
                  placeholder="QT/26-27/0001"
                  className="w-full px-3 py-2 text-xs font-mono font-bold rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-surface-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-brand-500"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-surface-700 dark:text-surface-300 mb-1">
                  Reference # (Client PO / RFQ)
                </label>
                <input
                  type="text"
                  value={referenceNumber}
                  onChange={(e) => setReferenceNumber(e.target.value)}
                  placeholder="PO-2026-9842"
                  className="w-full px-3 py-2 text-xs font-mono rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-surface-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-brand-500"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-surface-700 dark:text-surface-300 mb-1">
                  Quote Date *
                </label>
                <input
                  type="date"
                  value={quoteDate}
                  onChange={(e) => setQuoteDate(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-surface-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-brand-500"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-surface-700 dark:text-surface-300 mb-1">
                  Branch / Source of Supply
                </label>
                <select
                  value={branch}
                  onChange={(e) => setBranch(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-surface-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-brand-500 cursor-pointer"
                >
                  {INDIAN_BRANCHES.map(b => (
                    <option key={b.value} value={b.value}>{b.label}</option>
                  ))}
                </select>
              </div>
            </div>

            {/* Grid Row 3: Salesperson, Subject, Project Name */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 pt-2 border-t border-surface-100 dark:border-surface-700/60">
              <div>
                <label className="block text-[11px] font-bold text-surface-700 dark:text-surface-300 mb-1">
                  Assigned Salesperson
                </label>
                <select
                  value={salesperson}
                  onChange={(e) => setSalesperson(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-surface-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-brand-500 cursor-pointer"
                >
                  <option value={user?.fullName || user?.username || 'Current User'}>
                    {user?.fullName || user?.username || 'Current User'} (Me)
                  </option>
                  {teamMembersList.filter(m => m.name !== user?.fullName).map(m => (
                    <option key={m.id || m.name} value={m.name}>{m.name}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-surface-700 dark:text-surface-300 mb-1">
                  Project / Engagement Name
                </label>
                <input
                  type="text"
                  value={projectName}
                  onChange={(e) => setProjectName(e.target.value)}
                  placeholder="e.g. Cyber Security Revamp 2026-27"
                  className="w-full px-3 py-2 text-xs rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-surface-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-brand-500"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-surface-700 dark:text-surface-300 mb-1">
                  Subject / Quotation Title
                </label>
                <input
                  type="text"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="e.g. Renewal Proposal for Cloud & Security Licenses"
                  className="w-full px-3 py-2 text-xs rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-surface-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-brand-500"
                />
              </div>
            </div>

            {/* Grid Row 4: Commercial Coordinates (Payment Terms, SLA, GSTIN, Tax Rate) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 pt-2 border-t border-surface-100 dark:border-surface-700/60">
              <div>
                <label className="block text-[11px] font-bold text-surface-700 dark:text-surface-300 mb-1">
                  Payment Terms
                </label>
                <select
                  value={paymentTerms}
                  onChange={(e) => setPaymentTerms(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-surface-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-brand-500 cursor-pointer"
                >
                  <option value="100% Advance against Proforma Invoice / PO">100% Advance against PI/PO</option>
                  <option value="Net 15 Days from Invoice Date">Net 15 Days</option>
                  <option value="Net 30 Days from Invoice Date">Net 30 Days</option>
                  <option value="50% Advance, 50% Post-Provisioning">50% Advance / 50% Post</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-surface-700 dark:text-surface-300 mb-1">
                  Provisioning SLA
                </label>
                <select
                  value={deliveryTimeline}
                  onChange={(e) => setDeliveryTimeline(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-surface-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-brand-500 cursor-pointer"
                >
                  <option value="Within 24 to 48 Hours upon PO Receipt">Within 24-48 Hours</option>
                  <option value="Immediate Electronic License Provisioning (Same Day)">Immediate Electronic (Same Day)</option>
                  <option value="3 to 5 Business Days for Deployment & Setup">3-5 Business Days</option>
                </select>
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
                  className="w-full px-3 py-2 text-xs font-mono rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-surface-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-brand-500 uppercase"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-surface-700 dark:text-surface-300 mb-1">
                  Applicable GST Rate &amp; Treatment
                </label>
                <select
                  value={taxPercent}
                  onChange={(e) => setTaxPercent(parseFloat(e.target.value))}
                  className="w-full px-3 py-2 text-xs rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-surface-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-brand-500 cursor-pointer font-bold"
                >
                  <option value={18}>18% ({isInterState ? 'IGST 18%' : 'CGST 9% + SGST 9%'})</option>
                  <option value={12}>12% ({isInterState ? 'IGST 12%' : 'CGST 6% + SGST 6%'})</option>
                  <option value={5}>5% ({isInterState ? 'IGST 5%' : 'CGST 2.5% + SGST 2.5%'})</option>
                  <option value={0}>0% (SEZ / Zero-Rated Supply)</option>
                </select>
              </div>
            </div>

            {/* Custom Fields Badges on Header */}
            {customFields.filter(cf => cf.placement === 'header').length > 0 && (
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-surface-100 dark:border-surface-700/60">
                <span className="text-[10px] font-bold uppercase tracking-wider text-surface-400">Custom Fields:</span>
                {customFields.filter(cf => cf.placement === 'header').map(cf => (
                  <div key={cf.id} className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 text-xs">
                    <span className="font-bold text-indigo-700 dark:text-indigo-300">{cf.label}:</span>
                    <span className="text-surface-800 dark:text-surface-200">{cf.value}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveCustomField(cf.id)}
                      className="text-surface-400 hover:text-red-500 ml-1"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* CARD 2: ACTIVE SERVICES & LINE ITEMS SCHEDULE */}
          <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-surface-800/90 border border-surface-200 dark:border-surface-700/80 shadow-xs space-y-4">
            
            {/* Existing Client Active Services Quick-Picker */}
            {!isNewClient && availableServices.length > 0 && (
              <div className="p-3.5 rounded-xl bg-purple-50/50 dark:bg-purple-950/20 border border-purple-200/80 dark:border-purple-800/60 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Layers className="w-4 h-4 text-brand-600 dark:text-purple-400" />
                    <span className="text-xs font-bold text-surface-900 dark:text-white">
                      Active Contract Services for {clientName} ({availableServices.length})
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleImportAllActiveServices}
                    className="px-2.5 py-1 text-xs font-bold rounded-lg bg-brand-600 hover:bg-brand-700 text-white transition-all cursor-pointer flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Import All to Line Items</span>
                  </button>
                </div>
                <div className="flex flex-wrap gap-2">
                  {availableServices.map((svc) => (
                    <button
                      key={svc.id}
                      type="button"
                      onClick={() => handleAddItemRow({
                        service: svc.service,
                        description: `Renewal for ${svc.service} - Cycle ${formatDate(svc.renewal_date)}`,
                        quantity: svc.quantity || 1,
                        unitPrice: svc.value || 0
                      })}
                      className="px-2.5 py-1.5 rounded-lg text-xs bg-white dark:bg-surface-800 border border-surface-200 dark:border-surface-700 hover:border-purple-400 transition-colors flex items-center gap-2 cursor-pointer"
                    >
                      <span className="font-bold text-surface-800 dark:text-surface-200">{svc.service}</span>
                      <span className="font-mono text-brand-600 dark:text-purple-400 font-bold">{formatCurrency(svc.value)}</span>
                      <span className="text-[10px] text-surface-400">+ Add</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Catalog Quick-Add for Prospects */}
            {isNewClient && catalogServices.length > 0 && (
              <div className="p-3.5 rounded-xl bg-indigo-50/40 dark:bg-indigo-950/20 border border-indigo-200/60 dark:border-indigo-800/60 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-surface-900 dark:text-white flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-amber-500" /> Catalog Service Packages
                  </span>
                  <span className="text-[11px] text-surface-400">Click package to add to line items</span>
                </div>
                <div className="flex flex-wrap gap-2 max-h-36 overflow-y-auto">
                  {catalogServices.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => handleAddItemRow({
                        service: cat.name,
                        description: cat.description || `${cat.name} enterprise subscription with SLA.`,
                        category: cat.category || 'Software',
                        hsnSac: cat.hsnSac || '998315',
                        unitPrice: cat.unitRate || 1500,
                        taxPercent: cat.taxPercent || 18
                      })}
                      className="px-2.5 py-1 text-xs rounded-lg bg-white dark:bg-surface-800 border border-surface-200 dark:border-surface-700 hover:border-indigo-400 transition-colors flex items-center gap-1.5 cursor-pointer font-medium"
                    >
                      <Plus className="w-3 h-3 text-indigo-500" />
                      <span>{cat.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Line Items Table Header & Actions */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Receipt className="w-4 h-4 text-brand-600 dark:text-purple-400" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-surface-900 dark:text-white">
                  Commercial Line Items Schedule
                </h3>
                <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-brand-100 dark:bg-brand-900/60 text-brand-700 dark:text-purple-300">
                  {lineItems.length} {lineItems.length === 1 ? 'Item' : 'Items'}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleAddItemRow()}
                  className="px-3 py-1.5 text-xs font-bold rounded-xl bg-brand-600 hover:bg-brand-700 text-white shadow-xs transition-all cursor-pointer flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>+ Add Item Row</span>
                </button>
              </div>
            </div>

            {/* Table */}
            <div className="overflow-x-auto min-h-[360px] pb-28 rounded-xl border border-surface-200 dark:border-surface-700/80">
              <table className="w-full text-left text-xs min-w-[900px]">
                <thead className="bg-surface-50 dark:bg-surface-900/80 text-surface-600 dark:text-surface-300 text-[11px] font-bold border-b border-surface-200 dark:border-surface-700">
                  <tr>
                    <th className="py-2.5 px-3 w-10 text-center">#</th>
                    <th className="py-2.5 px-3 w-72">Item Details &amp; Scope *</th>
                    <th className="py-2.5 px-3 w-36">Category</th>
                    <th className="py-2.5 px-3 w-28">HSN/SAC</th>
                    <th className="py-2.5 px-3 w-24 text-center">Qty *</th>
                    <th className="py-2.5 px-3 w-32 text-right">Unit Rate (₹) *</th>
                    <th className="py-2.5 px-3 w-28 text-right">Discount</th>
                    <th className="py-2.5 px-3 w-24 text-center">GST %</th>
                    <th className="py-2.5 px-3 w-36 text-right">Amount (₹)</th>
                    <th className="py-2.5 px-3 w-16 text-center">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-100 dark:divide-surface-700/60 bg-white dark:bg-surface-800">
                  {lineItems.map((item, index) => (
                    <tr key={item.id} className="hover:bg-surface-50/70 dark:hover:bg-surface-700/40 transition-colors">
                      <td className="py-3 px-3 text-center font-mono text-surface-400 font-bold">
                        {index + 1}
                      </td>
                      <td className="py-3 px-3 space-y-1">
                        <ServiceCombobox
                          value={item.service}
                          onChange={(val) => handleItemChange(item.id, 'service', val)}
                          onSelectService={(serviceObj) => handleSelectServiceForItem(item.id, serviceObj)}
                          catalogServices={catalogServices}
                          clientServices={availableServices}
                          clientName={clientName}
                          placeholder="Service / Product Name (e.g. AWS Cloud Services)"
                        />
                        <textarea
                          rows={2}
                          value={item.description}
                          onChange={(e) => handleItemChange(item.id, 'description', e.target.value)}
                          placeholder="Scope of work, license duration, SLA coverage..."
                          className="w-full px-2.5 py-1 text-[11px] rounded-lg bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-surface-700 dark:text-surface-300 focus:outline-none focus:ring-1 focus:ring-brand-500 resize-none"
                        />
                      </td>
                      <td className="py-3 px-3">
                        <select
                          value={item.category}
                          onChange={(e) => handleItemChange(item.id, 'category', e.target.value)}
                          className="w-full px-2 py-1.5 text-xs rounded-lg bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-surface-800 dark:text-surface-200 focus:outline-none cursor-pointer"
                        >
                          {ITEM_CATEGORIES.map(c => (
                            <option key={c} value={c}>{c}</option>
                          ))}
                        </select>
                      </td>
                      <td className="py-3 px-3">
                        <input
                          type="text"
                          value={item.hsnSac}
                          onChange={(e) => handleItemChange(item.id, 'hsnSac', e.target.value)}
                          placeholder="998315"
                          className="w-full px-2 py-1.5 text-xs font-mono rounded-lg bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-surface-800 dark:text-surface-200 focus:outline-none"
                        />
                      </td>
                      <td className="py-3 px-3 text-center">
                        <div className="flex items-center justify-center gap-1">
                          <input
                            type="number"
                            min="1"
                            value={item.quantity}
                            onChange={(e) => handleItemChange(item.id, 'quantity', e.target.value)}
                            className="w-14 px-1.5 py-1.5 text-xs font-mono font-bold text-center rounded-lg bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-surface-900 dark:text-white focus:outline-none"
                          />
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right">
                        <input
                          type="number"
                          min="0"
                          value={item.unitPrice}
                          onChange={(e) => handleItemChange(item.id, 'unitPrice', e.target.value)}
                          className="w-28 px-2 py-1.5 text-xs font-mono font-bold text-right rounded-lg bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-surface-900 dark:text-white focus:outline-none"
                        />
                      </td>
                      <td className="py-3 px-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <input
                            type="number"
                            min="0"
                            value={item.discount}
                            onChange={(e) => handleItemChange(item.id, 'discount', e.target.value)}
                            className="w-16 px-1.5 py-1.5 text-xs font-mono text-right rounded-lg bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-surface-900 dark:text-white focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => handleItemChange(item.id, 'discountType', item.discountType === '%' ? 'flat' : '%')}
                            className="px-1.5 py-1 text-[10px] font-bold rounded bg-surface-100 dark:bg-surface-700 text-surface-700 dark:text-surface-300"
                          >
                            {item.discountType === '%' ? '%' : '₹'}
                          </button>
                        </div>
                      </td>
                      <td className="py-3 px-3 text-center">
                        <select
                          value={item.taxPercent}
                          onChange={(e) => handleItemChange(item.id, 'taxPercent', parseFloat(e.target.value))}
                          className="px-1.5 py-1 text-[11px] font-bold rounded-lg bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-surface-900 dark:text-white cursor-pointer"
                        >
                          <option value={18}>18%</option>
                          <option value={12}>12%</option>
                          <option value={5}>5%</option>
                          <option value={0}>0%</option>
                        </select>
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-bold text-surface-900 dark:text-white text-sm">
                        {formatCurrency(item.totalPrice)}
                      </td>
                      <td className="py-3 px-3 text-center">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleDuplicateItem(item)}
                            className="p-1 rounded text-surface-400 hover:text-brand-600 transition-colors"
                            title="Duplicate Row"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveItem(item.id)}
                            className="p-1 rounded text-surface-400 hover:text-red-500 transition-colors"
                            title="Delete Row"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* CARD 3: SETTLEMENT, NOTES, CUSTOM FIELDS & SUMMARY */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            
            {/* Left 7 Columns: Notes, Terms, Attachments */}
            <div className="lg:col-span-7 space-y-4">
              <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-surface-800/90 border border-surface-200 dark:border-surface-700/80 shadow-xs space-y-4">
                
                {/* Customer Notes */}
                <div>
                  <label className="block text-[11px] font-bold text-surface-700 dark:text-surface-300 mb-1">
                    Customer Notes
                  </label>
                  <textarea
                    rows={3}
                    value={customerNotes}
                    onChange={(e) => setCustomerNotes(e.target.value)}
                    placeholder="Notes printed on quotation for the client..."
                    className="w-full px-3 py-2 text-xs rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-surface-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-brand-500 resize-none leading-relaxed"
                  />
                </div>

                {/* Terms & Conditions */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[11px] font-bold text-surface-700 dark:text-surface-300">
                      Terms &amp; Conditions
                    </label>
                    <button
                      type="button"
                      onClick={() => setTermsConditions(DEFAULT_TERMS)}
                      className="text-[10px] text-brand-600 dark:text-purple-400 hover:underline"
                    >
                      Reset to Standard MSP Terms
                    </button>
                  </div>
                  <textarea
                    rows={5}
                    value={termsConditions}
                    onChange={(e) => setTermsConditions(e.target.value)}
                    placeholder="Commercial legal and provisioning terms..."
                    className="w-full px-3 py-2 text-xs rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-surface-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-brand-500 resize-none leading-relaxed font-mono"
                  />
                </div>

                {/* Bank Account Details in Summary Box */}
                <div className="p-3 rounded-xl bg-surface-50 dark:bg-surface-900/60 border border-surface-200 dark:border-surface-700/60 flex items-center justify-between text-xs">
                  <div>
                    <span className="font-bold text-surface-900 dark:text-white block">
                      Bank Settlement Details ({branding.bank_name || 'HDFC Bank'})
                    </span>
                    <span className="text-[11px] text-surface-400 font-mono">
                      A/C: {branding.account_number} • IFSC: {branding.ifsc} • UPI: {branding.upi_id}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowBrandingModal(true)}
                    className="px-2.5 py-1 rounded-lg text-xs font-bold text-brand-600 dark:text-purple-400 hover:bg-brand-50 dark:hover:bg-brand-950/40"
                  >
                    Edit Bank Info
                  </button>
                </div>
              </div>
            </div>

            {/* Right 5 Columns: Financial Summary & Actions */}
            <div className="lg:col-span-5 space-y-4">
              <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-b from-brand-500/10 via-surface-50 to-white dark:from-brand-950/20 dark:via-surface-900 dark:to-surface-800 border border-brand-500/30 shadow-md space-y-3.5">
                
                <div className="flex items-center justify-between pb-2 border-b border-surface-200 dark:border-surface-700/80">
                  <div className="flex items-center gap-2">
                    <Receipt className="w-4 h-4 text-brand-600 dark:text-purple-400" />
                    <h3 className="text-xs font-black uppercase tracking-wider text-surface-900 dark:text-white">
                      Commercial Settlement Desk
                    </h3>
                  </div>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-brand-100 dark:bg-brand-900/50 text-brand-700 dark:text-purple-300 border border-purple-300 dark:border-brand-700">
                    INR (₹)
                  </span>
                </div>

                {/* Overall Volume Discount */}
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-surface-700 dark:text-surface-300">Overall Rebate / Discount:</span>
                  <div className="flex items-center gap-1.5">
                    <div className="flex items-center bg-surface-100 dark:bg-surface-800 p-0.5 rounded-lg">
                      <button
                        type="button"
                        onClick={() => setDiscountType('flat')}
                        className={`px-2 py-0.5 text-[10px] font-bold rounded-md transition-all cursor-pointer ${
                          discountType === 'flat'
                            ? 'bg-brand-600 text-white shadow-2xs'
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
                            ? 'bg-brand-600 text-white shadow-2xs'
                            : 'text-surface-500 hover:text-surface-900 dark:hover:text-white'
                        }`}
                      >
                        %
                      </button>
                    </div>
                    <input
                      type="number"
                      min="0"
                      value={commercialDiscount}
                      onChange={(e) => setCommercialDiscount(Math.max(0, parseFloat(e.target.value) || 0))}
                      placeholder="0"
                      className="w-24 px-2 py-1 text-xs font-mono font-bold text-right rounded-lg bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-surface-900 dark:text-white focus:outline-none"
                    />
                  </div>
                </div>

                {/* TDS / TCS Option */}
                <div className="flex items-center justify-between gap-2 text-xs pt-1 border-t border-surface-100 dark:border-surface-700/60">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-surface-700 dark:text-surface-300">Withholding Tax:</span>
                    <label className="flex items-center gap-1 text-[11px] cursor-pointer">
                      <input
                        type="radio"
                        name="tds_tcs_type"
                        checked={tdsTcsType === 'none'}
                        onChange={() => { setTdsTcsType('none'); setTdsTcsRate(0); }}
                      />
                      <span>None</span>
                    </label>
                    <label className="flex items-center gap-1 text-[11px] cursor-pointer">
                      <input
                        type="radio"
                        name="tds_tcs_type"
                        checked={tdsTcsType === 'tds'}
                        onChange={() => { setTdsTcsType('tds'); setTdsTcsRate(2); }}
                      />
                      <span>TDS</span>
                    </label>
                    <label className="flex items-center gap-1 text-[11px] cursor-pointer">
                      <input
                        type="radio"
                        name="tds_tcs_type"
                        checked={tdsTcsType === 'tcs'}
                        onChange={() => { setTdsTcsType('tcs'); setTdsTcsRate(0.1); }}
                      />
                      <span>TCS</span>
                    </label>
                  </div>
                  {tdsTcsType !== 'none' && (
                    <select
                      value={tdsTcsRate}
                      onChange={(e) => setTdsTcsRate(parseFloat(e.target.value))}
                      className="px-2 py-1 text-xs rounded-lg bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700"
                    >
                      {tdsTcsType === 'tds' ? (
                        <>
                          <option value={1}>1% (194C)</option>
                          <option value={2}>2% (194C/194I)</option>
                          <option value={10}>10% (194J)</option>
                        </>
                      ) : (
                        <>
                          <option value={0.1}>0.1% (206C)</option>
                          <option value={1}>1%</option>
                        </>
                      )}
                    </select>
                  )}
                </div>

                {/* Commercial Adjustment (+/-) */}
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-surface-700 dark:text-surface-300">Adjustment:</span>
                  <input
                    type="number"
                    value={adjustment}
                    onChange={(e) => setAdjustment(parseFloat(e.target.value) || 0)}
                    placeholder="0"
                    className="w-24 px-2 py-1 text-xs font-mono text-right rounded-lg bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700"
                  />
                </div>

                {/* Financial Ledger Breakdown */}
                <div className="space-y-1.5 pt-2 border-t border-surface-200 dark:border-surface-700/80 text-xs">
                  <div className="flex justify-between text-surface-600 dark:text-surface-400">
                    <span>Sub Total:</span>
                    <span className="font-mono font-semibold text-surface-900 dark:text-white">{formatCurrency(grossSubtotal)}</span>
                  </div>

                  {discountAmount > 0 && (
                    <div className="flex justify-between text-amber-600 dark:text-amber-400 font-medium">
                      <span>Rebate Discount:</span>
                      <span className="font-mono font-bold">- {formatCurrency(discountAmount)}</span>
                    </div>
                  )}

                  <div className="flex justify-between text-surface-600 dark:text-surface-400">
                    <span>Taxable Supply Value:</span>
                    <span className="font-mono font-semibold text-surface-900 dark:text-white">{formatCurrency(taxableAmount)}</span>
                  </div>

                  {isInterState ? (
                    <div className="flex justify-between text-surface-600 dark:text-surface-400">
                      <span>IGST ({taxPercent}%):</span>
                      <span className="font-mono font-semibold text-surface-900 dark:text-white">{formatCurrency(taxAmount)}</span>
                    </div>
                  ) : (
                    <>
                      <div className="flex justify-between text-surface-600 dark:text-surface-400">
                        <span>CGST ({taxPercent / 2}%):</span>
                        <span className="font-mono font-semibold text-surface-900 dark:text-white">{formatCurrency(halfTaxAmount)}</span>
                      </div>
                      <div className="flex justify-between text-surface-600 dark:text-surface-400">
                        <span>SGST ({taxPercent / 2}%):</span>
                        <span className="font-mono font-semibold text-surface-900 dark:text-white">{formatCurrency(halfTaxAmount)}</span>
                      </div>
                    </>
                  )}

                  {tdsTcsType !== 'none' && computedTdsTcs > 0 && (
                    <div className="flex justify-between text-indigo-600 dark:text-indigo-400 font-medium">
                      <span>{tdsTcsType.toUpperCase()} ({tdsTcsRate}%):</span>
                      <span className="font-mono font-bold">{tdsTcsType === 'tds' ? '- ' : '+ '}{formatCurrency(computedTdsTcs)}</span>
                    </div>
                  )}

                  {adjustment !== 0 && (
                    <div className="flex justify-between text-surface-600 dark:text-surface-400">
                      <span>Adjustment:</span>
                      <span className="font-mono font-semibold">{adjustment > 0 ? '+ ' : ''}{formatCurrency(adjustment)}</span>
                    </div>
                  )}

                  <div className="flex justify-between text-surface-500 text-[11px] items-center">
                    <label className="flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={autoRoundOff}
                        onChange={(e) => setAutoRoundOff(e.target.checked)}
                        className="rounded text-brand-600"
                      />
                      <span>Auto Round Off</span>
                    </label>
                    <span className="font-mono">{roundOffAmount >= 0 ? `+${roundOffAmount}` : `${roundOffAmount}`}</span>
                  </div>

                  {/* Net Payable Grand Total Box */}
                  <div className="pt-2 border-t border-brand-200 dark:border-brand-800/80">
                    <div className="p-3.5 rounded-xl bg-brand-50 dark:bg-brand-950/60 border border-brand-200 dark:border-brand-800 flex items-center justify-between">
                      <div>
                        <div className="text-[10px] font-black uppercase tracking-wider text-brand-700 dark:text-purple-300">
                          Total Amount Payable
                        </div>
                        <div className="text-[9px] text-surface-400">
                          Includes GST ({taxPercent}%) &amp; all charges
                        </div>
                      </div>
                      <div className="text-xl font-black font-mono text-brand-700 dark:text-purple-300">
                        {formatCurrency(grandTotal)}
                      </div>
                    </div>
                  </div>

                  {/* Words */}
                  <div className="p-2 rounded-lg bg-surface-100/70 dark:bg-surface-800/60 text-[10px] text-surface-600 dark:text-surface-300 italic">
                    {amountInWords}
                  </div>
                </div>

                {/* Action Buttons */}
                <div className="space-y-2 pt-2">
                  {isQuoteSent && (
                    <button
                      type="button"
                      onClick={handleConvertToInvoiceDirect}
                      disabled={submitting}
                      className="w-full py-2.5 px-3 rounded-xl font-bold text-xs bg-emerald-600 hover:bg-emerald-700 text-white flex items-center justify-center gap-1.5 shadow-sm transition-all cursor-pointer disabled:opacity-50"
                      title="Convert this sent quotation into an official GST tax invoice"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Convert to Invoice</span>
                    </button>
                  )}

                  {!isQuoteSent && !isAlreadyInvoiced && (
                    <button
                      type="button"
                      disabled
                      className="w-full py-2.5 px-3 rounded-xl font-medium text-xs bg-surface-100 dark:bg-surface-800 text-surface-400 dark:text-surface-500 flex items-center justify-center gap-1.5 border border-dashed border-surface-200 dark:border-surface-700 cursor-not-allowed"
                      title="Quotation must be sent to the client before converting to an invoice"
                    >
                      <Lock className="w-3.5 h-3.5 text-surface-400" />
                      <span>Convert to Invoice (Send Quote First)</span>
                    </button>
                  )}

                  {isAlreadyInvoiced && (
                    <div className="w-full py-2.5 px-3 rounded-xl font-bold text-xs bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Converted to Invoice #{initialQuote?.invoice_number}</span>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => handleDispatchQuotation(false)}
                      disabled={submitting}
                      className="py-2.5 px-3 rounded-xl font-bold text-xs bg-surface-100 hover:bg-surface-200 dark:bg-surface-700/70 dark:hover:bg-surface-700 text-surface-800 dark:text-surface-200 flex items-center justify-center gap-1.5 transition-all cursor-pointer disabled:opacity-50"
                    >
                      <span>Save as Draft</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDispatchQuotation(true)}
                      disabled={submitting || lineItems.length === 0}
                      className="py-2.5 px-3 rounded-xl font-bold text-xs bg-gradient-to-r from-brand-600 to-indigo-600 hover:from-brand-700 hover:to-indigo-700 text-white flex items-center justify-center gap-1.5 shadow-md shadow-brand-600/30 transition-all cursor-pointer disabled:opacity-50"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>{submitting ? 'Dispatching...' : 'Save & Send'}</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ─────────────────────────────────────────────────────────────
          VIEW 2: LIVE CLIENT DOCUMENT & EMAIL PREVIEW
      ────────────────────────────────────────────────────────────── */}
      {subTab === 'preview' && (
        <div className="space-y-4 animate-in fade-in duration-150">
          
          {/* Action Header for Document */}
          <div className="flex flex-wrap items-center justify-between gap-3 p-3 bg-white dark:bg-surface-800 rounded-xl border border-surface-200 dark:border-surface-700 shadow-2xs">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSubTab('edit')}
                className="px-3 py-1.5 rounded-lg text-xs font-bold bg-surface-100 dark:bg-surface-700 text-surface-800 dark:text-surface-200 hover:bg-surface-200 flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to Editor</span>
              </button>
              <span className="text-xs font-bold text-surface-500">
                Template: <strong className="text-brand-600 dark:text-purple-400">{activeTemplate.name}</strong>
              </span>
            </div>

            <div className="flex items-center gap-2">
              {isQuoteSent && (
                <button
                  type="button"
                  onClick={handleConvertToInvoiceDirect}
                  disabled={submitting}
                  className="px-3.5 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer disabled:opacity-50"
                  title="Convert this quotation to an official GST tax invoice"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Convert to Invoice</span>
                </button>
              )}
              {!isQuoteSent && !isAlreadyInvoiced && (
                <button
                  type="button"
                  disabled
                  className="px-3 py-1.5 rounded-lg text-xs font-medium bg-surface-100 dark:bg-surface-700 text-surface-400 dark:text-surface-500 flex items-center gap-1.5 border border-dashed border-surface-300 dark:border-surface-600 cursor-not-allowed"
                  title="Quotation must be sent to the client before converting to an invoice"
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>Convert to Invoice (Send First)</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => window.print()}
                className="px-3 py-1.5 rounded-lg text-xs font-bold bg-surface-100 dark:bg-surface-700 hover:bg-surface-200 text-surface-800 dark:text-surface-200 flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print / Save PDF</span>
              </button>
              <button
                type="button"
                onClick={() => handleDispatchQuotation(true)}
                disabled={submitting || lineItems.length === 0}
                className="px-4 py-1.5 rounded-lg text-xs font-bold bg-brand-600 hover:bg-brand-700 text-white flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{submitting ? 'Dispatching...' : 'Send to Client'}</span>
              </button>
            </div>
          </div>

          {/* Render Authentic Reference Letterhead Document */}
          <div className="w-full flex justify-center py-2">
            <ZohoQuotePaper
              quote={quoteForPreview}
              onConvertToInvoice={handleConvertToInvoiceDirect}
              showConvertToInvoiceBtn={isQuoteSent}
              onUpdateBranding={(newBranding) => setBranding(prev => ({ ...prev, ...newBranding }))}
              apiToken={apiToken}
              isEditable={true}
            />
          </div>
        </div>
      )}

      {/* ─────────────────────────────────────────────────────────────
          MODAL 1: BRANDING, LOGO & GST SETTINGS
      ────────────────────────────────────────────────────────────── */}
      {showBrandingModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-surface-800 rounded-2xl border border-surface-200 dark:border-surface-700 shadow-2xl max-w-xl w-full p-5 space-y-4 animate-in fade-in zoom-in-95 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-surface-100 dark:border-surface-700">
              <div className="flex items-center gap-2">
                <Settings2 className="w-5 h-5 text-brand-600 dark:text-purple-400" />
                <h3 className="text-sm font-bold text-surface-900 dark:text-white">
                  Customize Company Logo, GSTIN &amp; Banking Details
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowBrandingModal(false)}
                className="p-1 rounded-lg text-surface-400 hover:text-surface-700 dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3.5 text-xs">
              <div>
                <label className="block font-bold text-surface-700 dark:text-surface-300 mb-1">Company Name</label>
                <input
                  type="text"
                  value={branding.company_name}
                  onChange={(e) => setBranding(prev => ({ ...prev, company_name: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-surface-900 dark:text-white font-bold"
                />
              </div>

              <div>
                <label className="block font-bold text-surface-700 dark:text-surface-300 mb-1">Company Tagline / Subtitle</label>
                <input
                  type="text"
                  value={branding.tagline}
                  onChange={(e) => setBranding(prev => ({ ...prev, tagline: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-surface-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block font-bold text-surface-700 dark:text-surface-300 mb-1">Company Logo URL / Image</label>
                <input
                  type="text"
                  value={branding.logo_url}
                  onChange={(e) => setBranding(prev => ({ ...prev, logo_url: e.target.value }))}
                  placeholder="https://example.com/logo.png"
                  className="w-full px-3 py-2 rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-surface-900 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-surface-700 dark:text-surface-300 mb-1">Company GSTIN</label>
                  <input
                    type="text"
                    value={branding.gstin}
                    onChange={(e) => setBranding(prev => ({ ...prev, gstin: e.target.value.toUpperCase() }))}
                    className="w-full px-3 py-2 rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 font-mono uppercase font-bold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-surface-700 dark:text-surface-300 mb-1">Company PAN</label>
                  <input
                    type="text"
                    value={branding.pan}
                    onChange={(e) => setBranding(prev => ({ ...prev, pan: e.target.value.toUpperCase() }))}
                    className="w-full px-3 py-2 rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 font-mono uppercase"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-surface-700 dark:text-surface-300 mb-1">Corporate Registered Address</label>
                <textarea
                  rows={2}
                  value={branding.address}
                  onChange={(e) => setBranding(prev => ({ ...prev, address: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 resize-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3 pt-2 border-t border-surface-100 dark:border-surface-700">
                <div>
                  <label className="block font-bold text-surface-700 dark:text-surface-300 mb-1">Bank Name</label>
                  <input
                    type="text"
                    value={branding.bank_name}
                    onChange={(e) => setBranding(prev => ({ ...prev, bank_name: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700"
                  />
                </div>
                <div>
                  <label className="block font-bold text-surface-700 dark:text-surface-300 mb-1">Bank Account Number</label>
                  <input
                    type="text"
                    value={branding.account_number}
                    onChange={(e) => setBranding(prev => ({ ...prev, account_number: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-surface-700 dark:text-surface-300 mb-1">IFSC Code</label>
                  <input
                    type="text"
                    value={branding.ifsc}
                    onChange={(e) => setBranding(prev => ({ ...prev, ifsc: e.target.value.toUpperCase() }))}
                    className="w-full px-3 py-2 rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 font-mono uppercase"
                  />
                </div>
                <div>
                  <label className="block font-bold text-surface-700 dark:text-surface-300 mb-1">Bank Branch</label>
                  <input
                    type="text"
                    value={branding.branch || ''}
                    onChange={(e) => setBranding(prev => ({ ...prev, branch: e.target.value }))}
                    placeholder="e.g. Main Branch, Chennai"
                    className="w-full px-3 py-2 rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700"
                  />
                </div>
                <div>
                  <label className="block font-bold text-surface-700 dark:text-surface-300 mb-1">Swift Code (International)</label>
                  <input
                    type="text"
                    value={branding.swift_code || ''}
                    onChange={(e) => setBranding(prev => ({ ...prev, swift_code: e.target.value.toUpperCase() }))}
                    placeholder="e.g. HDFCINBBCHE"
                    className="w-full px-3 py-2 rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 font-mono uppercase"
                  />
                </div>
              </div>

              {/* UPI ID & UPI QR Code Upload */}
              <div className="grid grid-cols-2 gap-3 pt-2 border-t border-surface-100 dark:border-surface-700">
                <div>
                  <label className="block font-bold text-surface-700 dark:text-surface-300 mb-1">UPI ID (VPA) for Auto-QR</label>
                  <input
                    type="text"
                    value={branding.upi_id || ''}
                    onChange={(e) => setBranding(prev => ({ ...prev, upi_id: e.target.value }))}
                    placeholder="e.g. billing@hdfcbank"
                    className="w-full px-3 py-2 rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 font-mono text-xs"
                  />
                  <p className="text-[10px] text-surface-400 mt-1">Generates dynamic scannable QR on quote</p>
                </div>
                <div>
                  <label className="block font-bold text-surface-700 dark:text-surface-300 mb-1">Custom UPI QR Code Image</label>
                  <div className="flex items-center gap-2 mt-1">
                    <input
                      type="file"
                      accept="image/*"
                      id="builder-upi-qr-upload"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          const reader = new FileReader();
                          reader.onload = (ev) => {
                            setBranding(prev => ({ ...prev, upi_qr_url: ev.target.result }));
                          };
                          reader.readAsDataURL(file);
                        }
                      }}
                    />
                    <label
                      htmlFor="builder-upi-qr-upload"
                      className="px-3 py-1.5 rounded-lg bg-surface-100 hover:bg-surface-200 text-xs font-semibold cursor-pointer border border-surface-300 flex items-center gap-1.5 text-surface-800"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      {branding.upi_qr_url ? 'Change QR' : 'Upload QR'}
                    </label>
                    {branding.upi_qr_url && (
                      <div className="flex items-center gap-1.5">
                        <img src={branding.upi_qr_url} alt="QR" className="w-7 h-7 object-contain rounded border" />
                        <button
                          type="button"
                          onClick={() => setBranding(prev => ({ ...prev, upi_qr_url: '' }))}
                          className="text-[10px] text-rose-500 hover:underline"
                        >
                          Remove
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Authorized Signatory Details */}
              <div className="space-y-3 pt-2 border-t border-surface-100 dark:border-surface-700">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-surface-700 dark:text-surface-300 mb-1">Authorized Signatory Name</label>
                    <input
                      type="text"
                      value={branding.signatory_name || ''}
                      onChange={(e) => setBranding(prev => ({ ...prev, signatory_name: e.target.value }))}
                      placeholder="e.g. Authorized Signatory"
                      className="w-full px-3 py-2 rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-surface-700 dark:text-surface-300 mb-1">Signatory Title / Designation</label>
                    <input
                      type="text"
                      value={branding.signatory_title || ''}
                      onChange={(e) => setBranding(prev => ({ ...prev, signatory_title: e.target.value }))}
                      placeholder="e.g. Director / Authorized Signatory"
                      className="w-full px-3 py-2 rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-surface-700 dark:text-surface-300 mb-1">Authentic Signature Image (PNG / JPG)</label>
                  <div className="flex items-center gap-3">
                    <input
                      type="file"
                      accept="image/*"
                      id="builder-signature-upload"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          const reader = new FileReader();
                          reader.onload = (ev) => {
                            setBranding(prev => ({ ...prev, signature_url: ev.target.result }));
                          };
                          reader.readAsDataURL(file);
                        }
                      }}
                    />
                    <label
                      htmlFor="builder-signature-upload"
                      className="px-3 py-1.5 rounded-lg bg-surface-100 hover:bg-surface-200 text-xs font-semibold cursor-pointer border border-surface-300 flex items-center gap-1.5 text-surface-800"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      {branding.signature_url ? 'Change Signature' : 'Upload Signature Image'}
                    </label>
                    {branding.signature_url ? (
                      <div className="flex items-center gap-2">
                        <img src={branding.signature_url} alt="Signature" className="h-7 max-w-[120px] object-contain border rounded p-0.5 bg-white" />
                        <button
                          type="button"
                          onClick={() => setBranding(prev => ({ ...prev, signature_url: '' }))}
                          className="text-xs text-rose-500 hover:underline"
                        >
                          Remove
                        </button>
                      </div>
                    ) : (
                      <span className="text-[11px] text-surface-400 italic">Defaults to elegant cursive signature</span>
                    )}
                  </div>
                </div>
              </div>

              {/* MSME Details Toggle & Fields */}
              <div className="space-y-2 pt-2 border-t border-surface-100 dark:border-surface-700">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="font-bold text-surface-900 dark:text-white text-xs">MSME Compliance Declaration</h4>
                    <p className="text-[10px] text-surface-500">Show MSME regulatory compliance note on quotation</p>
                  </div>
                  <label className="relative inline-flex items-center cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(branding.include_msme)}
                      onChange={(e) => setBranding(prev => ({ ...prev, include_msme: e.target.checked }))}
                      className="sr-only peer"
                    />
                    <div className="w-8 h-4 bg-surface-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-surface-300 after:border after:rounded-full after:h-3 after:w-3 after:transition-all peer-checked:bg-brand-600"></div>
                  </label>
                </div>

                {branding.include_msme && (
                  <div className="grid grid-cols-2 gap-3 pl-2 border-l-2 border-brand-500 pt-1">
                    <div>
                      <label className="block font-bold text-surface-700 dark:text-surface-300 mb-1">Udyam Registration Number</label>
                      <input
                        type="text"
                        value={branding.msme_udyam || ''}
                        onChange={(e) => setBranding(prev => ({ ...prev, msme_udyam: e.target.value.toUpperCase() }))}
                        placeholder="UDYAM-XX-00-0000000"
                        className="w-full px-3 py-2 rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 font-mono uppercase text-xs"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-surface-700 dark:text-surface-300 mb-1">Enterprise Type</label>
                      <select
                        value={branding.msme_type || 'Micro'}
                        onChange={(e) => setBranding(prev => ({ ...prev, msme_type: e.target.value }))}
                        className="w-full px-3 py-2 rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-xs"
                      >
                        <option value="Micro">Micro Enterprise</option>
                        <option value="Small">Small Enterprise</option>
                        <option value="Medium">Medium Enterprise</option>
                      </select>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-surface-100 dark:border-surface-700">
              <button
                type="button"
                onClick={() => setShowBrandingModal(false)}
                className="px-3.5 py-2 text-xs font-bold rounded-xl bg-surface-100 hover:bg-surface-200 dark:bg-surface-700 text-surface-800 dark:text-surface-200"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveBranding}
                disabled={savingBranding}
                className="px-4 py-2 text-xs font-bold rounded-xl bg-brand-600 hover:bg-brand-700 text-white"
              >
                {savingBranding ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ─────────────────────────────────────────────────────────────
          MODAL 2: CUSTOM FIELDS BUILDER
      ────────────────────────────────────────────────────────────── */}
      {showCustomFieldModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-surface-800 rounded-2xl border border-surface-200 dark:border-surface-700 shadow-2xl max-w-md w-full p-5 space-y-4 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-surface-100 dark:border-surface-700">
              <div className="flex items-center gap-2">
                <Hash className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
                <h3 className="text-sm font-bold text-surface-900 dark:text-white">
                  Add Custom Field to Quotation
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowCustomFieldModal(false)}
                className="p-1 rounded-lg text-surface-400 hover:text-surface-700 dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-surface-700 dark:text-surface-300 mb-1">
                  Field Label *
                </label>
                <input
                  type="text"
                  value={newCustomField.label}
                  onChange={(e) => setNewCustomField(prev => ({ ...prev, label: e.target.value }))}
                  placeholder="e.g. Deployment Location, Client PO Date, Cost Center"
                  className="w-full px-3 py-2 rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700"
                />
              </div>

              <div>
                <label className="block font-bold text-surface-700 dark:text-surface-300 mb-1">
                  Field Value *
                </label>
                <input
                  type="text"
                  value={newCustomField.value}
                  onChange={(e) => setNewCustomField(prev => ({ ...prev, value: e.target.value }))}
                  placeholder="e.g. Hyderabad Data Center, CC-4902"
                  className="w-full px-3 py-2 rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700"
                />
              </div>

              <div>
                <label className="block font-bold text-surface-700 dark:text-surface-300 mb-1">
                  Placement Area
                </label>
                <select
                  value={newCustomField.placement}
                  onChange={(e) => setNewCustomField(prev => ({ ...prev, placement: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700"
                >
                  <option value="header">Header &amp; Client Coordinates</option>
                  <option value="scope">Scope &amp; Line Items Section</option>
                  <option value="terms">Terms &amp; Settlement Area</option>
                </select>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-surface-100 dark:border-surface-700">
              <button
                type="button"
                onClick={() => setShowCustomFieldModal(false)}
                className="px-3.5 py-2 text-xs font-bold rounded-xl bg-surface-100 hover:bg-surface-200 dark:bg-surface-700 text-surface-800 dark:text-surface-200"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleAddCustomField}
                className="px-4 py-2 text-xs font-bold rounded-xl bg-brand-600 hover:bg-brand-700 text-white"
              >
                Add Field
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ─────────────────────────────────────────────────────────────
          MODAL 3: UPLOAD / SAVE TEMPLATE MANAGER
      ────────────────────────────────────────────────────────────── */}
      {showTemplateModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-surface-800 rounded-2xl border border-surface-200 dark:border-surface-700 shadow-2xl max-w-lg w-full p-5 space-y-4 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-surface-100 dark:border-surface-700">
              <div className="flex items-center gap-2">
                <Palette className="w-5 h-5 text-brand-600 dark:text-purple-400" />
                <h3 className="text-sm font-bold text-surface-900 dark:text-white">
                  Quotation Template Manager &amp; Upload
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowTemplateModal(false)}
                className="p-1 rounded-lg text-surface-400 hover:text-surface-700 dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3.5 text-xs">
              {/* Existing / Historical Templates List */}
              <div>
                <label className="block font-bold text-surface-700 dark:text-surface-300 mb-1.5">
                  Available Templates (Saved &amp; Historical)
                </label>
                <div className="space-y-1.5 max-h-40 overflow-y-auto">
                  {templates.map(tpl => (
                    <div
                      key={tpl.template_key}
                      onClick={() => {
                        setSelectedTemplateKey(tpl.template_key);
                        toast.success(`Switched to template: ${tpl.name}`);
                      }}
                      className={`p-2 rounded-xl border flex items-center justify-between cursor-pointer transition-colors ${
                        selectedTemplateKey === tpl.template_key
                          ? 'bg-brand-50/70 border-brand-500 text-brand-800 dark:bg-brand-950/40 dark:text-purple-300'
                          : 'bg-surface-50 dark:bg-surface-900/60 border-surface-200 dark:border-surface-700 hover:border-brand-400'
                      }`}
                    >
                      <div>
                        <div className="font-bold">{tpl.name}</div>
                        <div className="text-[10px] text-surface-400">{tpl.description || 'Custom template'}</div>
                      </div>
                      {selectedTemplateKey === tpl.template_key && (
                        <Check className="w-4 h-4 text-brand-600 dark:text-purple-400 shrink-0" />
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* Form to Save / Upload New Template */}
              <div className="pt-3 border-t border-surface-100 dark:border-surface-700 space-y-2.5">
                <div className="font-bold text-surface-900 dark:text-white">
                  Add / Upload New Template
                </div>

                <div>
                  <label className="block font-semibold text-surface-600 dark:text-surface-400 mb-1">
                    Template Name *
                  </label>
                  <input
                    type="text"
                    value={newTemplateData.name}
                    onChange={(e) => setNewTemplateData(prev => ({ ...prev, name: e.target.value }))}
                    placeholder="e.g. Tata Enterprise Format, Tech Reseller 2026"
                    className="w-full px-3 py-2 rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-surface-600 dark:text-surface-400 mb-1">
                    Description / Notes
                  </label>
                  <input
                    type="text"
                    value={newTemplateData.description}
                    onChange={(e) => setNewTemplateData(prev => ({ ...prev, description: e.target.value }))}
                    placeholder="e.g. Custom layout with enterprise terms"
                    className="w-full px-3 py-2 rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-surface-600 dark:text-surface-400 mb-1">
                    Upload HTML / JSON Template File (Optional)
                  </label>
                  <input
                    type="file"
                    accept=".html,.htm,.json,.txt"
                    onChange={(e) => setUploadedTemplateFile(e.target.files?.[0] || null)}
                    className="w-full text-xs text-surface-500 file:mr-2 file:py-1 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-bold file:bg-brand-50 file:text-brand-700 hover:file:bg-brand-100"
                  />
                  {uploadedTemplateFile && (
                    <div className="text-[11px] text-emerald-600 font-medium mt-1">
                      File selected: {uploadedTemplateFile.name} ({(uploadedTemplateFile.size / 1024).toFixed(1)} KB)
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-surface-100 dark:border-surface-700">
              <button
                type="button"
                onClick={() => setShowTemplateModal(false)}
                className="px-3.5 py-2 text-xs font-bold rounded-xl bg-surface-100 hover:bg-surface-200 dark:bg-surface-700 text-surface-800 dark:text-surface-200"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveOrUploadTemplate}
                disabled={savingTemplate}
                className="px-4 py-2 text-xs font-bold rounded-xl bg-brand-600 hover:bg-brand-700 text-white"
              >
                {savingTemplate ? 'Saving...' : 'Save & Add Template'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
