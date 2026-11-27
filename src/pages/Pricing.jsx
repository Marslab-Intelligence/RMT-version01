import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { confirmDialog } from '../components/ConfirmHost';
import { useAuth } from '../context/AuthContext';
import toast from 'react-hot-toast';
import { formatINR } from '../utils/formatters';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  PieChart,
  Pie,
  Cell,
  CartesianGrid
} from 'recharts';
import {
  Tag,
  DollarSign,
  Percent,
  Search,
  Plus,
  Edit2,
  Trash2,
  TrendingUp,
  TrendingDown,
  CheckCircle2,
  AlertTriangle,
  HelpCircle,
  RefreshCw,
  Sliders,
  Sparkles,
  ShieldCheck,
  ChevronRight,
  Layers,
  Building2,
  FileSpreadsheet,
  BarChart3,
  PieChart as PieChartIcon,
  LayoutGrid,
  Table as TableIcon,
  Award,
  ArrowUpRight,
  ArrowDownRight,
  Calculator,
  Info,
  Check,
  X,
  ArrowRight,
  UploadCloud,
  ArrowUp
} from 'lucide-react';
import GlassSelect from '../components/GlassSelect';
import NotificationBell from '../components/common/NotificationBell';
import RollingNumber from '../components/common/RollingNumber';
import VendorPricingUploadModal from '../components/VendorPricingUploadModal';
import PageLoader from '../components/common/PageLoader';
import '../components/memberSetup/memberSetup.css';
import '../components/memberSetup/userAccess.css';

const PALETTE = [
  '#a559a5', // Indigo
  '#611c69', // Blue
  '#10b981', // Emerald
  '#f59e0b', // Amber
  '#06b6d4', // Cyan
  '#ec4899', // Pink
  '#8b5cf6', // Purple
  '#14b8a6'  // Teal
];

export default function Pricing() {
  const { user, token } = useAuth();
  const [products, setProducts] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [selectedVendor, setSelectedVendor] = useState('all');
  const [selectedServicePlan, setSelectedServicePlan] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState('all'); // 'all' (Graphs + Table), 'graphs', 'table', 'cards'
  const [chartMode, setChartMode] = useState('comparison'); // 'comparison' (Bar), 'margin' (Ranked Margin %), 'share' (Donut)
  const [chartSort, setChartSort] = useState('revenue'); // 'revenue', 'profit', 'margin'
  const [activePieHover, setActivePieHover] = useState(null);

  // Role and scope detection
  // Team users see their department's catalog (users are not assigned a single service).
  const isRegularUser = false;
  const isDeptAdmin = user?.role === 'dept_admin' || user?.role === 'user' || analytics?.scope?.type === 'department';
  const isSuperAdmin = user?.role === 'super_admin' || user?.role === 'ceo' || (!isRegularUser && !isDeptAdmin);

  const scopeBadgeText = analytics?.scope?.badge || (
    isRegularUser
      ? `Service Specialist • ${user?.categoryName || 'My Service'}`
      : isDeptAdmin
      ? `Department Admin • ${user?.departmentName || 'Department'}`
      : 'Super Admin • Full Platform'
  );

  const pageTitle = isRegularUser
    ? `${user?.categoryName || analytics?.scope?.service_name || 'Service'} Pricing & Contract Margins`
    : isDeptAdmin
    ? `${user?.departmentName || analytics?.scope?.department_name || 'Department'} Pricing & ERP Margins`
    : 'Vendor Pricing & ERP Margins';

  const pageSubtitle = isRegularUser
    ? `Active partner procurement costs, standard ERP prices, sales price margins, and live renewal profitability for your assigned service: ${user?.categoryName || analytics?.scope?.service_name || 'Active Service'}.`
    : isDeptAdmin
    ? `Consolidated partner procurement costs, standard ERP prices, and department profitability diagnostics across all services in ${user?.departmentName || analytics?.scope?.department_name || 'your department'}.`
    : 'Consolidated partner procurement costs, standard ERP prices, sales price margins, and enterprise profitability diagnostics across all departments.';

  const sectionSummaryTitle = isRegularUser
    ? `${user?.categoryName || analytics?.scope?.service_name || 'Service'} Margin & Profitability Summary`
    : isDeptAdmin
    ? `${user?.departmentName || analytics?.scope?.department_name || 'Department'} Margin & Profitability Summary`
    : 'Executive Margin & Profitability Summary';

  // Modal states
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const tableScrollRef = useRef(null);
  const [showScrollTop, setShowScrollTop] = useState(false);

  // Form states
  const [formData, setFormData] = useState({
    vendor: 'Microsoft',
    product_name: '',
    service_category: 'Software & Services',
    purchase_cost: '',
    sales_cost: '',
    erp_price: ''
  });
  const [isCustomVendor, setIsCustomVendor] = useState(false);
  const [isCustomServicePlan, setIsCustomServicePlan] = useState(false);

  // Available vendors for dropdown select in Add/Edit modal
  const availableVendors = useMemo(() => {
    const defaults = ['Microsoft', 'Google Workspace', 'AWS', 'Azure', 'Adobe', 'Sophos', 'Seqrite', 'Veeam', 'Acronis', 'Tally', 'Redington', 'Ingram Micro', 'Fortinet', 'Cisco'];
    const fromProds = products.map(p => p.vendor).filter(Boolean);
    const combined = Array.from(new Set([...defaults, ...fromProds, formData.vendor].filter(Boolean)));
    return combined.sort((a, b) => a.localeCompare(b));
  }, [products, formData.vendor]);

  // Available service plans for dropdown select in Add/Edit modal
  const availableServicePlans = useMemo(() => {
    if (isRegularUser) {
      const myService = analytics?.scope?.service_name || user?.categoryName || 'Software & Services';
      return [myService];
    }
    if (isDeptAdmin && analytics?.scope?.allowed_services?.length > 0) {
      return analytics.scope.allowed_services;
    }
    const defaults = ['Software & Services', 'M365', 'MS365', 'GWS', 'AWS Cloud', 'Azure Cloud', 'SSL Security', 'Domains & DNS', 'Cloud Backup', 'Endpoint Security', 'Hardware & IT Services', 'Tally & ERP'];
    const fromProds = products.map(p => p.service_category).filter(Boolean);
    const combined = Array.from(new Set([...defaults, ...fromProds, formData.service_category].filter(Boolean)));
    return combined.sort((a, b) => a.localeCompare(b));
  }, [products, formData.service_category, isRegularUser, isDeptAdmin, analytics?.scope, user]);

  // Fetch Pricing Data
  const fetchPricingData = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const [prodRes, anaRes] = await Promise.all([
        fetch('/api/pricing', { headers: { Authorization: `Bearer ${token}` } }),
        fetch('/api/pricing/analytics', { headers: { Authorization: `Bearer ${token}` } })
      ]);

      if (prodRes.ok) {
        const data = await prodRes.json();
        setProducts(data);
      }

      if (anaRes.ok) {
        const anaData = await anaRes.json();
        setAnalytics(anaData);
      }
    } catch (err) {
      console.error(err);
      toast.error('Failed to load pricing data');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    fetchPricingData();
  }, [fetchPricingData]);

  // Vendor counts for tabs
  const vendorCounts = useMemo(() => {
    const counts = {};
    products.forEach(p => {
      const v = p.vendor || 'Other';
      counts[v] = (counts[v] || 0) + 1;
    });
    return counts;
  }, [products]);

  // Unique vendors for filtering
  const vendorsList = useMemo(() => {
    const set = new Set(products.map(p => p.vendor).filter(Boolean));
    return ['all', ...Array.from(set)];
  }, [products]);

  // Unique service plans / categories for filtering
  const servicePlansList = useMemo(() => {
    const set = new Set(products.map(p => p.service_category).filter(Boolean));
    return ['all', ...Array.from(set)];
  }, [products]);

  // Filtered Products
  const normalizeText = (str) => (str || '').toLowerCase().replace(/[^a-z0-9]/g, '');

  const filteredProducts = useMemo(() => {
    return products.filter(p => {
      const matchesVendor = selectedVendor === 'all' || p.vendor.toLowerCase() === selectedVendor.toLowerCase();
      if (!matchesVendor) return false;

      const matchesPlan = selectedServicePlan === 'all' || (p.service_category || '').toLowerCase() === selectedServicePlan.toLowerCase();
      if (!matchesPlan) return false;

      if (!searchQuery.trim()) return true;

      const queryRaw = searchQuery.toLowerCase().trim();
      const queryNorm = normalizeText(searchQuery);
      const terms = queryRaw.split(/\s+/);

      const prodName = (p.product_name || '').toLowerCase();
      const vendorName = (p.vendor || '').toLowerCase();
      const category = (p.service_category || '').toLowerCase();
      const description = (p.description || '').toLowerCase();
      const associatedClients = (p.associated_clients || '').toLowerCase();

      const prodNameNorm = normalizeText(p.product_name);
      const vendorNameNorm = normalizeText(p.vendor);
      const categoryNorm = normalizeText(p.service_category);
      const associatedClientsNorm = normalizeText(p.associated_clients);

      const directMatch = prodName.includes(queryRaw) ||
                          vendorName.includes(queryRaw) ||
                          category.includes(queryRaw) ||
                          description.includes(queryRaw) ||
                          associatedClients.includes(queryRaw) ||
                          prodNameNorm.includes(queryNorm) ||
                          vendorNameNorm.includes(queryNorm) ||
                          categoryNorm.includes(queryNorm) ||
                          associatedClientsNorm.includes(queryNorm);

      if (directMatch) return true;

      const searchableText = `${prodName} ${vendorName} ${category} ${description} ${associatedClients}`;
      return terms.every(term => searchableText.includes(term) || normalizeText(searchableText).includes(normalizeText(term)));
    });
  }, [products, selectedVendor, selectedServicePlan, searchQuery]);

  // Chart Data: Aggregated Sales Cost, Purchase Cost, and Profit by Vendor
  const chartVendorData = useMemo(() => {
    if (!filteredProducts || filteredProducts.length === 0) return [];
    
    const map = {};
    filteredProducts.forEach(p => {
      const v = p.vendor || 'Other';
      if (!map[v]) {
        map[v] = { vendor: v, sales_cost: 0, purchase_cost: 0, profit: 0, contracts: 0 };
      }
      const cost = parseFloat(p.purchase_cost || 0);
      const sellingPrice = parseFloat(p.sales_cost > 0 ? p.sales_cost : (p.erp_price > 0 ? p.erp_price : (p.discounted_price || p.list_price || 0)));
      const prof = sellingPrice - cost;
      const clientContracts = Math.max(1, parseInt(p.active_client_contracts || 0));

      map[v].sales_cost += sellingPrice * clientContracts;
      map[v].purchase_cost += cost * clientContracts;
      map[v].profit += prof * clientContracts;
      map[v].contracts += clientContracts;
    });

    const totalPortfolio = Object.values(map).reduce((acc, curr) => acc + curr.sales_cost, 0);

    const list = Object.values(map).map(item => ({
      ...item,
      sales_cost: Math.round(item.sales_cost),
      purchase_cost: Math.round(item.purchase_cost),
      profit: Math.round(item.profit),
      margin_percent: item.sales_cost > 0 ? Math.round((item.profit / item.sales_cost) * 1000) / 10 : 0,
      share_percent: totalPortfolio > 0 ? Math.round((item.sales_cost / totalPortfolio) * 1000) / 10 : 0
    }));

    if (chartSort === 'profit') {
      return list.sort((a, b) => b.profit - a.profit);
    } else if (chartSort === 'margin') {
      return list.sort((a, b) => b.margin_percent - a.margin_percent);
    }
    return list.sort((a, b) => b.sales_cost - a.sales_cost);
  }, [filteredProducts, chartSort]);

  // Strategic Vendor Highlights
  const strategicHighlights = useMemo(() => {
    if (!chartVendorData || chartVendorData.length === 0) return null;
    const topMargin = [...chartVendorData].sort((a, b) => b.margin_percent - a.margin_percent)[0];
    const topRevenue = [...chartVendorData].sort((a, b) => b.sales_cost - a.sales_cost)[0];
    const topProfit = [...chartVendorData].sort((a, b) => b.profit - a.profit)[0];
    return { topMargin, topRevenue, topProfit };
  }, [chartVendorData]);

  // Handle Edit Click
  const handleOpenEdit = (product) => {
    setEditingProduct(product);
    setIsCustomVendor(false);
    setIsCustomServicePlan(false);
    setFormData({
      vendor: product.vendor,
      product_name: product.product_name,
      service_category: product.service_category || 'Software & Services',
      purchase_cost: product.purchase_cost !== undefined ? product.purchase_cost : '',
      sales_cost: product.sales_cost || '',
      erp_price: product.erp_price || ''
    });
    setIsEditModalOpen(true);
  };

  // Save Edit ERP Price / Pricing
  const handleSaveProduct = async (e) => {
    e.preventDefault();
    if (!formData.product_name || !formData.vendor) {
      toast.error('Vendor and Product Name are required');
      return;
    }

    setSubmitting(true);
    try {
      const url = editingProduct ? `/api/pricing/${editingProduct.id}` : '/api/pricing';
      const method = editingProduct ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(formData)
      });

      if (res.ok) {
        toast.success(editingProduct ? 'ERP Price updated successfully!' : 'New Product added to catalog!');
        setIsEditModalOpen(false);
        setIsAddModalOpen(false);
        setEditingProduct(null);
        fetchPricingData();
      } else {
        const err = await res.json();
        toast.error(err.error || 'Failed to save pricing data');
      }
    } catch (err) {
      console.error(err);
      toast.error('Network error while saving pricing data');
    } finally {
      setSubmitting(false);
    }
  };

  // Delete Product Entry
  const handleDeleteProduct = async (id, name) => {
    if (!(await confirmDialog({ title: 'Delete pricing entry?', message: `Delete "${name}" from the pricing catalog?`, confirmText: 'Delete', tone: 'danger' }))) return;
    try {
      const res = await fetch(`/api/pricing/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        toast.success('Product deleted from catalog');
        fetchPricingData();
      } else {
        toast.error('Failed to delete product');
      }
    } catch (err) {
      console.error(err);
      toast.error('Error deleting product');
    }
  };

  // Modal Dynamic Calculator Preview
  const liveModalCalc = useMemo(() => {
    const cost = parseFloat(formData.purchase_cost || 0);
    const sale = parseFloat(formData.sales_cost || formData.erp_price || 0);
    const profit = sale - cost;
    const margin = sale > 0 ? Math.round((profit / sale) * 1000) / 10 : 0;
    return { cost, sale, profit, margin };
  }, [formData.purchase_cost, formData.sales_cost, formData.erp_price]);

  // Custom Tooltip for Vendor Financial Bar Chart
  const CustomBarTooltip = ({ active, payload, label }) => {
    if (active && payload && payload.length) {
      const salesCostVal = payload.find(p => p.dataKey === 'sales_cost')?.value || 0;
      const purchaseCostVal = payload.find(p => p.dataKey === 'purchase_cost')?.value || 0;
      const profitVal = payload.find(p => p.dataKey === 'profit')?.value || 0;
      const marginPct = salesCostVal > 0 ? Math.round((profitVal / salesCostVal) * 1000) / 10 : 0;

      return (
        <div className="p-3.5 glass rounded-xl border border-[var(--glass-border)] shadow-2xl text-xs space-y-2 min-w-[200px]">
          <div className="flex items-center justify-between border-b border-[var(--glass-border)] pb-1.5">
            <span className="font-extrabold text-sm text-[var(--text-primary)]">{label}</span>
            <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${marginPct >= 20 ? 'badge-success' : marginPct >= 10 ? 'badge-warning' : 'badge-danger'}`}>
              {marginPct}% Margin
            </span>
          </div>
          <div className="space-y-1">
            <div className="flex justify-between items-center text-[var(--text-secondary)]">
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-blue-500" />
                Portfolio Revenue:
              </span>
              <span className="font-extrabold text-[var(--text-primary)]">{formatINR(salesCostVal)}</span>
            </div>
            <div className="flex justify-between items-center text-[var(--text-secondary)]">
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-amber-500" />
                Procurement Cost:
              </span>
              <span className="font-extrabold text-[var(--text-primary)]">{formatINR(purchaseCostVal)}</span>
            </div>
            <div className="flex justify-between items-center text-[var(--text-secondary)]">
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                Net Gross Profit:
              </span>
              <span className="font-extrabold text-emerald-600 dark:text-emerald-400">{formatINR(profitVal)}</span>
            </div>
          </div>
        </div>
      );
    }
    return null;
  };

  // Custom Tooltip for Margin Ranking Horizontal Bar Chart
  const CustomMarginTooltip = ({ active, payload, label }) => {
    if (active && payload && payload.length) {
      const data = payload[0].payload;
      return (
        <div className="p-3.5 glass rounded-xl border border-[var(--glass-border)] shadow-2xl text-xs space-y-1.5 min-w-[190px]">
          <p className="font-bold text-sm text-[var(--text-primary)]">{data.vendor}</p>
          <div className="flex justify-between text-[var(--text-secondary)]">
            <span>Net Margin %:</span>
            <span className="font-extrabold text-emerald-600 dark:text-emerald-400">{data.margin_percent}%</span>
          </div>
          <div className="flex justify-between text-[var(--text-secondary)]">
            <span>Profit Yield:</span>
            <span className="font-bold">{formatINR(data.profit)}</span>
          </div>
          <div className="flex justify-between text-[var(--text-secondary)]">
            <span>Total Sales Cost:</span>
            <span className="font-bold">{formatINR(data.sales_cost)}</span>
          </div>
        </div>
      );
    }
    return null;
  };

  // Custom Tooltip for Donut Pie Chart
  const CustomPieTooltip = ({ active, payload }) => {
    if (active && payload && payload.length) {
      const data = payload[0];
      return (
        <div className="p-3.5 glass rounded-xl border border-[var(--glass-border)] shadow-2xl text-xs space-y-1 min-w-[190px]">
          <div className="flex items-center justify-between">
            <span className="font-bold text-sm text-[var(--text-primary)]">{data.name}</span>
            <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full badge-info">
              {data.payload.share_percent}% Share
            </span>
          </div>
          <p className="text-[var(--text-secondary)] flex justify-between">
            <span>Portfolio Value:</span>
            <span className="font-bold text-[var(--text-primary)]">{formatINR(data.value)}</span>
          </p>
          <p className="text-[var(--text-secondary)] flex justify-between">
            <span>Profit Generated:</span>
            <span className="font-bold text-emerald-600 dark:text-emerald-400">{formatINR(data.payload.profit)}</span>
          </p>
          <p className="text-[var(--text-muted)] text-[11px] pt-1 border-t border-[var(--glass-border)] flex justify-between">
            <span>Net Margin:</span>
            <span className="font-bold">{data.payload.margin_percent}%</span>
          </p>
        </div>
      );
    }
    return null;
  };

  return (
    <div className="space-y-6 w-full pb-6 animate-fadeIn">


      {/* ── 1. Top Executive Plan & Pricing Header Bar ── */}
      <section className="ua-hero pricing-hero" aria-labelledby="pricing-page-title">
        <div className="ua-top">
          <div className="flex items-start justify-between gap-4 w-full">
            <div className="pricing-hero-copy">
              <p className="ua-kicker">
                {isRegularUser ? (
                  <ShieldCheck />
                ) : isDeptAdmin ? (
                  <Building2 />
                ) : (
                  <Sparkles />
                )}
                {scopeBadgeText}
                <span><ShieldCheck />Active ERP Margin Engine</span>
                <span><Tag />Live Pricing Matrix</span>
              </p>

              <h1 id="pricing-page-title">{pageTitle}</h1>

              <p className="ua-sub">
                {pageSubtitle}
              </p>
            </div>

            <div className="pricing-notification-action shrink-0">
              <NotificationBell />
            </div>
          </div>

          <div className="ua-actions pricing-actionbar" aria-label="Pricing actions">
            {analytics && (
              <div className="ua-seats pricing-margin-summary" title="Catalog Average ERP Margin Target">
                <Percent />
                <span>Target Margin <b>+{analytics.catalog_avg_margin_percent || analytics.net_margin_percent}%</b></span>
                <span className="ua-free">
                  {analytics.active_contracts_count || 0} contracts
                </span>
              </div>
            )}

            <div className="pricing-action-group">
              <button
                type="button"
                onClick={fetchPricingData}
                disabled={loading}
                className="ua-seats pricing-secondary-action"
                title="Refresh live pricing & ERP margin calculations"
              >
                <RefreshCw className={loading ? 'animate-spin' : ''} />
                <span>{loading ? 'Refreshing…' : 'Refresh Data'}</span>
              </button>

              <button
                type="button"
                onClick={() => setIsUploadModalOpen(true)}
                className="ua-seats pricing-secondary-action"
                title="Upload vendor price sheet (Excel, CSV, PDF) with AI extraction"
              >
                <UploadCloud />
                <span>Upload Vendor Sheet</span>
              </button>

              <button
                type="button"
                className="ua-go pricing-primary-action"
                onClick={() => {
                  setEditingProduct(null);
                  setIsCustomVendor(false);
                  setIsCustomServicePlan(false);
                  const defaultCategory = isRegularUser
                    ? (analytics?.scope?.service_name || user?.categoryName || 'Software & Services')
                    : (isDeptAdmin && analytics?.scope?.allowed_services?.[0]) || 'Software & Services';
                  setFormData({
                    vendor: 'Microsoft',
                    product_name: '',
                    service_category: defaultCategory,
                    purchase_cost: '',
                    sales_cost: '',
                    erp_price: ''
                  });
                  setIsAddModalOpen(true);
                }}
              >
                <Plus />
                <span>Add Product Pricing</span>
                <ArrowRight className="ua-arrow" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* ── EXECUTIVE DATA ANALYTICAL DASHBOARD ── */}
      {analytics && (
        <div className="glass-panel p-6 sm:p-7 space-y-6 relative overflow-hidden">
          
          {/* Top Banner: Profit/Loss Status + Key Metrics */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5 pb-5 border-b border-[var(--glass-border)]">
            <div className="space-y-2">
              <div className="flex items-center gap-2.5">
                <span className={`glass-pill ${
                  analytics.is_profitable ? 'glass-pill-success' : 'glass-pill-danger'
                }`}>
                  {analytics.is_profitable ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertTriangle className="w-3.5 h-3.5" />}
                  {analytics.status_label || 'Profitable'}
                </span>
                <span className="text-xs text-[var(--text-muted)] font-semibold">
                  • {analytics.active_contracts_count || 0} active contract{analytics.active_contracts_count === 1 ? '' : 's'} tracked
                </span>
              </div>
              <h2 className="text-xl sm:text-2xl font-black text-[var(--text-primary)] flex items-center gap-2.5">
                <Sparkles className="w-5 h-5 text-[var(--accent-primary)]" />
                {sectionSummaryTitle}
              </h2>
            </div>

            {/* Prominent High-Impact KPI Badges */}
            <div className="flex items-center gap-4 p-3 rounded-2xl glass-tile shadow-xs">
              <div className="px-3">
                <p className="text-[10px] font-extrabold text-[var(--text-muted)] uppercase tracking-wider">Net Margin</p>
                <div className="flex items-center gap-1.5 mt-0.5">
                  <TrendingUp className="w-4 h-4 text-[var(--accent-success)]" />
                  <p className="text-xl sm:text-2xl font-black text-[var(--accent-success)]">
                    +{analytics.net_margin_percent}%
                  </p>
                </div>
              </div>
              <div className="h-10 w-px bg-[var(--glass-border)]" />
              <div className="px-3">
                <p className="text-[10px] font-extrabold text-[var(--text-muted)] uppercase tracking-wider">Net Profit Generated</p>
                <p className="text-xl sm:text-2xl font-black text-[var(--text-primary)] mt-0.5">
                  <RollingNumber value={formatINR(analytics.total_profit)} />
                </p>
              </div>
            </div>
          </div>

          {/* AI / Non-Technical Business Takeaway Callout */}
          <div className="flex items-start gap-3.5 p-4 rounded-2xl bg-slate-50/85 dark:bg-white/[0.03] border border-slate-200/80 dark:border-white/10 border-l-4 border-l-[var(--accent-primary)]">
            <div className="p-2 rounded-xl bg-[var(--glass-tint-primary)] text-[var(--accent-primary)] border border-[var(--glass-border-tint-primary)] flex-shrink-0 mt-0.5">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="text-xs sm:text-sm leading-relaxed space-y-0.5">
              <span className="font-extrabold text-[var(--accent-primary)] tracking-wide">
                {isRegularUser ? 'Service Takeaway:' : isDeptAdmin ? 'Department Takeaway:' : 'Executive Takeaway:'}
              </span>
              <p className="text-[var(--text-secondary)] font-medium">
                {analytics.executive_summary}
              </p>
            </div>
          </div>

          {/* 4 Core Financial Metrics Grid */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            
            {/* KPI 1: Total Portfolio Value */}
            <div className="p-5 space-y-3 rounded-2xl bg-white/80 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/10 shadow-2xs hover:shadow-md transition-all">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-[var(--text-muted)] uppercase tracking-wider">Portfolio Revenue</span>
                <span className="p-2 rounded-xl bg-[var(--glass-tint-primary)] text-[var(--accent-primary)] border border-[var(--glass-border-tint-primary)]">
                  <DollarSign className="w-4 h-4" />
                </span>
              </div>
              <div>
                <p className="text-xl sm:text-2xl font-black text-[var(--text-primary)] tracking-tight tabular-nums">
                  <RollingNumber value={formatINR(analytics.total_revenue)} />
                </p>
                <div className="flex items-center gap-1.5 mt-1.5 text-[11px] text-[var(--text-secondary)] font-semibold">
                  <span className="w-2 h-2 rounded-full bg-[var(--accent-primary)]" />
                  <span>{analytics.active_contracts_count} Active Contracts</span>
                </div>
              </div>
            </div>

            {/* KPI 2: Total Purchase Cost */}
            <div className="p-5 space-y-3 rounded-2xl bg-white/80 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/10 shadow-2xs hover:shadow-md transition-all">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-[var(--text-muted)] uppercase tracking-wider">Procurement Cost</span>
                <span className="p-2 rounded-xl bg-[var(--glass-tint-warning)] text-[var(--accent-warning)] border border-[var(--glass-border-tint-warning)]">
                  <Building2 className="w-4 h-4" />
                </span>
              </div>
              <div>
                <p className="text-xl sm:text-2xl font-black text-[var(--text-primary)] tracking-tight tabular-nums">
                  <RollingNumber value={formatINR(analytics.total_purchase_cost)} />
                </p>
                <div className="flex items-center gap-1.5 mt-1.5 text-[11px] text-[var(--text-secondary)] font-semibold">
                  <span className="text-[var(--text-muted)]">Cost of Goods (COGS):</span>
                  <span className="font-bold text-[var(--accent-warning)] tabular-nums">
                    {Math.round((analytics.total_purchase_cost / (analytics.total_revenue || 1)) * 100)}%
                  </span>
                </div>
              </div>
            </div>

            {/* KPI 3: Catalog Avg ERP Margin */}
            <div className="p-5 space-y-3 rounded-2xl bg-white/80 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/10 shadow-2xs hover:shadow-md transition-all">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-[var(--text-muted)] uppercase tracking-wider">Target Catalog Margin</span>
                <span className="p-2 rounded-xl bg-[var(--glass-tint-success)] text-[var(--accent-success)] border border-[var(--glass-border-tint-success)]">
                  <Percent className="w-4 h-4" />
                </span>
              </div>
              <div>
                <p className="text-xl sm:text-2xl font-black text-[var(--accent-success)] tracking-tight tabular-nums">
                  <RollingNumber value={`${analytics.catalog_avg_margin_percent}%`} />
                </p>
                <div className="flex items-center gap-1.5 mt-1.5 text-[11px] text-[var(--text-secondary)] font-semibold">
                  <CheckCircle2 className="w-3.5 h-3.5 text-[var(--accent-success)]" />
                  <span>ERP Baseline Target (Healthy)</span>
                </div>
              </div>
            </div>

            {/* KPI 4: Expired Contract Risk */}
            <div className="p-5 space-y-3 rounded-2xl bg-white/80 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/10 shadow-2xs hover:shadow-md transition-all">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-[var(--text-muted)] uppercase tracking-wider">Expired Churn Exposure</span>
                <span className="p-2 rounded-xl bg-[var(--glass-tint-danger)] text-[var(--accent-danger)] border border-[var(--glass-border-tint-danger)]">
                  <AlertTriangle className="w-4 h-4" />
                </span>
              </div>
              <div>
                <p className="text-xl sm:text-2xl font-black text-[var(--accent-danger)] tracking-tight tabular-nums">
                  <RollingNumber value={formatINR(analytics.total_loss_value)} />
                </p>
                <div className="flex items-center gap-1.5 mt-1.5 text-[11px] text-[var(--text-secondary)] font-semibold">
                  <span className="font-bold text-[var(--accent-danger)] tabular-nums">{analytics.expired_contracts_count} accounts</span>
                  <span>pending renewal</span>
                </div>
              </div>
            </div>

          </div>

          {/* Revenue Stream Breakdown Multi-Segment Progress Bar */}
          <div className="space-y-2.5 pt-2">
            <div className="flex flex-wrap justify-between items-center text-xs font-semibold gap-2">
              <span className="font-bold text-[var(--text-secondary)]">
                Portfolio Capital Allocation Spread:
              </span>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] tabular-nums">
                <span className="flex items-center gap-1.5 font-bold text-[var(--accent-success)]">
                  <span className="w-2.5 h-2.5 rounded-full bg-[var(--accent-success)]" />
                  Net Profit ({analytics.net_margin_percent}%) • {formatINR(analytics.total_profit)}
                </span>
                <span className="flex items-center gap-1.5 font-bold text-[var(--accent-warning)]">
                  <span className="w-2.5 h-2.5 rounded-full bg-[var(--accent-warning)]" />
                  Cost of Goods ({Math.round((analytics.total_purchase_cost / (analytics.total_revenue || 1)) * 100)}%) • {formatINR(analytics.total_purchase_cost)}
                </span>
                {analytics.total_loss_value > 0 && (
                  <span className="flex items-center gap-1.5 font-bold text-[var(--accent-danger)]">
                    <span className="w-2.5 h-2.5 rounded-full bg-[var(--accent-danger)]" />
                    Expired At-Risk ({Math.round((analytics.total_loss_value / (analytics.total_revenue || 1)) * 100)}%) • {formatINR(analytics.total_loss_value)}
                  </span>
                )}
              </div>
            </div>
            
            <div className="h-3 w-full rounded-full overflow-hidden flex gap-0.5 bg-slate-100 dark:bg-white/[0.05] p-0.5 border border-slate-200/70 dark:border-white/10">
              <div 
                style={{ 
                  width: `${Math.min(100, Math.max(8, (analytics.total_profit / (analytics.total_revenue + analytics.total_loss_value || 1)) * 100))}%`
                }} 
                className="bg-[var(--accent-success)] rounded-l-full transition-all duration-500 hover:brightness-110 cursor-pointer" 
                title={`Net Profit: ${formatINR(analytics.total_profit)} (${analytics.net_margin_percent}%)`}
              />
              <div 
                style={{ 
                  width: `${Math.min(100, Math.max(8, (analytics.total_purchase_cost / (analytics.total_revenue + analytics.total_loss_value || 1)) * 100))}%`
                }} 
                className="bg-[var(--accent-warning)] transition-all duration-500 hover:brightness-110 cursor-pointer" 
                title={`Procurement Cost: ${formatINR(analytics.total_purchase_cost)}`}
              />
              {analytics.total_loss_value > 0 && (
                <div 
                  style={{ 
                    width: `${Math.min(100, (analytics.total_loss_value / (analytics.total_revenue + analytics.total_loss_value || 1)) * 100)}%`
                  }} 
                  className="bg-[var(--accent-danger)] rounded-r-full transition-all duration-500 hover:brightness-110 cursor-pointer" 
                  title={`Expired Risk: ${formatINR(analytics.total_loss_value)}`}
                />
              )}
            </div>
          </div>

        </div>
      )}

      {/* ── STRATEGIC VENDOR PERFORMANCE SUMMARY CARDS ── */}
      {strategicHighlights && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="p-4 rounded-2xl glass-tile-success flex items-center justify-between shadow-xs">
            <div className="space-y-0.5">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-[var(--accent-success)]">
                Top Margin Producer
              </span>
              <p className="text-base font-black text-[var(--text-primary)]">
                {strategicHighlights.topMargin.vendor}
              </p>
              <p className="text-xs text-[var(--text-secondary)] font-medium">
                {formatINR(strategicHighlights.topMargin.profit)} profit generated
              </p>
            </div>
            <div className="text-right">
              <span className="glass-pill glass-pill-success font-black">
                +{strategicHighlights.topMargin.margin_percent}% Margin
              </span>
            </div>
          </div>

          <div className="p-4 rounded-2xl glass-tile-primary flex items-center justify-between shadow-xs">
            <div className="space-y-0.5">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-[var(--accent-primary)]">
                Volume Anchor Partner
              </span>
              <p className="text-base font-black text-[var(--text-primary)]">
                {strategicHighlights.topRevenue.vendor}
              </p>
              <p className="text-xs text-[var(--text-secondary)] font-medium">
                {formatINR(strategicHighlights.topRevenue.sales_cost)} sales value
              </p>
            </div>
            <div className="text-right">
              <span className="glass-pill glass-pill-primary font-black">
                {strategicHighlights.topRevenue.share_percent}% Portfolio
              </span>
            </div>
          </div>

          <div className="p-4 rounded-2xl glass-tile-primary flex items-center justify-between shadow-xs">
            <div className="space-y-0.5">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-[var(--accent-primary)]">
                Net Profit Driver
              </span>
              <p className="text-base font-black text-[var(--text-primary)]">
                {strategicHighlights.topProfit.vendor}
              </p>
              <p className="text-xs text-[var(--text-secondary)] font-medium">
                {strategicHighlights.topProfit.contracts} active accounts
              </p>
            </div>
            <div className="text-right">
              <span className="glass-pill glass-pill-primary font-black">
                {formatINR(strategicHighlights.topProfit.profit)}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* ── VISUAL ANALYTICS & INTERACTIVE GRAPHS SECTION ── */}
      {(viewMode === 'all' || viewMode === 'graphs') && chartVendorData.length > 0 && (
        <div className="space-y-4">
          
          {/* Section Header with Graph Switching Toolbar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-1">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-5 h-5 text-[var(--accent-primary)]" />
              <h2 className="text-lg font-black text-[var(--text-primary)]">
                Visual Analytics & Profitability Dynamics
              </h2>
            </div>

            {/* Interactive Graph Display Tabs & Sorter */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="glass-segmented">
                <button
                  onClick={() => setChartMode('comparison')}
                  className={`glass-segmented-item ${
                    chartMode === 'comparison' ? 'glass-segmented-active' : ''
                  }`}
                  title="Revenue vs Cost vs Profit"
                >
                  <BarChart3 className="w-3.5 h-3.5" />
                  <span>Financial Comparison</span>
                </button>

                <button
                  onClick={() => setChartMode('margin')}
                  className={`glass-segmented-item ${
                    chartMode === 'margin' ? 'glass-segmented-active' : ''
                  }`}
                  title="Ranked Margin % Performance"
                >
                  <TrendingUp className="w-3.5 h-3.5" />
                  <span>Margin % Ranking</span>
                </button>
              </div>

              {/* Sort selector */}
              <div className="glass-segmented text-xs">
                <span className="px-2 text-[var(--text-muted)] font-bold text-[11px]">Sort:</span>
                <button
                  onClick={() => setChartSort('revenue')}
                  className={`glass-segmented-item ${
                    chartSort === 'revenue' ? 'glass-segmented-active' : ''
                  }`}
                >
                  Revenue
                </button>
                <button
                  onClick={() => setChartSort('profit')}
                  className={`glass-segmented-item ${
                    chartSort === 'profit' ? 'glass-segmented-active' : ''
                  }`}
                >
                  Profit
                </button>
                <button
                  onClick={() => setChartSort('margin')}
                  className={`glass-segmented-item ${
                    chartSort === 'margin' ? 'glass-segmented-active' : ''
                  }`}
                >
                  Margin %
                </button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            
            {/* Chart 1: Main Financial Comparison or Margin % Ranking Bar Chart */}
            <div className="lg:col-span-2 glass-panel p-6 space-y-4 rounded-2xl">
              <div className="flex items-center justify-between border-b border-[var(--glass-border)] pb-3">
                <div>
                  <h3 className="text-sm font-extrabold text-[var(--text-primary)] flex items-center gap-2">
                    {chartMode === 'comparison' ? (
                      <>
                        <Building2 className="w-4 h-4 text-[var(--accent-primary)]" />
                        Vendor Financial Matrix (Revenue vs Procurement Cost vs Profit)
                      </>
                    ) : (
                      <>
                        <Award className="w-4 h-4 text-[var(--accent-success)]" />
                        Vendor Profit Margin % Performance (Highest to Lowest)
                      </>
                    )}
                  </h3>
                  <p className="text-[11px] text-[var(--text-muted)] font-semibold mt-0.5">
                    {chartMode === 'comparison'
                      ? 'Side-by-side breakdown of top vendors by commercial volume and yield'
                      : 'Relative gross profit margins generated per product/service group'}
                  </p>
                </div>
              </div>

              {chartMode === 'comparison' ? (
                <div className="h-80 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartVendorData} margin={{ top: 15, right: 10, left: -10, bottom: 25 }}>
                      <defs>
                        <linearGradient id="vendorRevGradient" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#611c69" stopOpacity={0.95} />
                          <stop offset="100%" stopColor="#872b92" stopOpacity={0.7} />
                        </linearGradient>
                        <linearGradient id="vendorCostGradient" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#f59e0b" stopOpacity={0.95} />
                          <stop offset="100%" stopColor="#d97706" stopOpacity={0.7} />
                        </linearGradient>
                        <linearGradient id="vendorProfitGradient" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#10b981" stopOpacity={0.95} />
                          <stop offset="100%" stopColor="#059669" stopOpacity={0.7} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
                      <XAxis 
                        dataKey="vendor" 
                        interval={0}
                        angle={-25}
                        textAnchor="end"
                        height={55}
                        stroke="var(--chart-grid)"
                        tick={{ fontSize: 11, fill: 'var(--text-secondary)', fontWeight: 600 }}
                        tickLine={false}
                      />
                      <YAxis 
                        stroke="var(--chart-grid)"
                        tick={{ fontSize: 10, fill: 'var(--text-muted)' }}
                        tickFormatter={(val) => val >= 100000 ? `₹${(val / 100000).toFixed(1)}L` : `₹${val}`}
                        tickLine={false}
                      />
                      <Tooltip content={<CustomBarTooltip />} cursor={{ fill: 'rgba(97, 28, 105, 0.05)' }} />
                      <Legend 
                        wrapperStyle={{ paddingTop: 10, fontSize: '11px' }}
                        formatter={(value) => {
                          if (value === 'sales_cost') return <span className="font-extrabold text-[#611c69] dark:text-[#a559a5]">Sales Cost (Revenue)</span>;
                          if (value === 'purchase_cost') return <span className="font-extrabold text-[#f59e0b]">Purchase Cost</span>;
                          if (value === 'profit') return <span className="font-extrabold text-[#10b981]">Net Profit</span>;
                          return value;
                        }}
                      />
                      <Bar dataKey="sales_cost" name="sales_cost" fill="url(#vendorRevGradient)" radius={[6, 6, 0, 0]} maxBarSize={32} />
                      <Bar dataKey="purchase_cost" name="purchase_cost" fill="url(#vendorCostGradient)" radius={[6, 6, 0, 0]} maxBarSize={32} />
                      <Bar dataKey="profit" name="profit" fill="url(#vendorProfitGradient)" radius={[6, 6, 0, 0]} maxBarSize={32} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="h-80 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      layout="vertical"
                      data={[...chartVendorData].sort((a, b) => b.margin_percent - a.margin_percent)}
                      margin={{ top: 10, right: 30, left: 10, bottom: 10 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" horizontal={false} />
                      <XAxis 
                        type="number" 
                        domain={[0, 'dataMax + 5']} 
                        unit="%"
                        tick={{ fontSize: 10, fill: 'var(--text-muted)' }}
                        tickLine={false}
                        stroke="var(--chart-grid)"
                      />
                      <YAxis 
                        dataKey="vendor" 
                        type="category" 
                        tick={{ fontSize: 11, fill: 'var(--text-secondary)', fontWeight: 700 }}
                        width={110}
                        tickLine={false}
                        stroke="var(--chart-grid)"
                      />
                      <Tooltip content={<CustomMarginTooltip />} cursor={{ fill: 'rgba(16, 185, 129, 0.05)' }} />
                      <Bar 
                        dataKey="margin_percent" 
                        name="Margin %" 
                        radius={[0, 8, 8, 0]} 
                        maxBarSize={22}
                      >
                        {[...chartVendorData].sort((a, b) => b.margin_percent - a.margin_percent).map((entry, index) => (
                          <Cell 
                            key={`margin-cell-${index}`} 
                            fill={entry.margin_percent >= 20 ? 'var(--accent-success)' : entry.margin_percent >= 10 ? 'var(--accent-primary)' : 'var(--accent-warning)'} 
                          />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            {/* Chart 2: Vendor Portfolio Share Donut Chart with Center Metric */}
            <div className="glass-panel p-6 space-y-4 flex flex-col justify-between rounded-2xl">
              <div className="border-b border-[var(--glass-border)] pb-3">
                <h3 className="text-sm font-extrabold text-[var(--text-primary)] flex items-center gap-2">
                  <PieChartIcon className="w-4 h-4 text-[var(--accent-primary)]" />
                  Portfolio Share Distribution
                </h3>
                <p className="text-[11px] text-[var(--text-muted)] font-semibold mt-0.5">
                  Proportion of total annual contract revenue by vendor
                </p>
              </div>

              {/* Donut Chart with Center Stat Overlay */}
              <div className="h-60 w-full relative flex items-center justify-center">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={chartVendorData}
                      dataKey="sales_cost"
                      nameKey="vendor"
                      cx="50%"
                      cy="50%"
                      innerRadius={60}
                      outerRadius={88}
                      paddingAngle={3}
                      onMouseEnter={(_, idx) => setActivePieHover(chartVendorData[idx])}
                      onMouseLeave={() => setActivePieHover(null)}
                    >
                      {chartVendorData.map((_, index) => (
                        <Cell 
                          key={`cell-${index}`} 
                          fill={PALETTE[index % PALETTE.length]} 
                          className="transition-all duration-200 hover:opacity-80 cursor-pointer"
                        />
                      ))}
                    </Pie>
                    <Tooltip content={<CustomPieTooltip />} />
                  </PieChart>
                </ResponsiveContainer>

                {/* Central Donut Stat */}
                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center">
                  <span className="text-[10px] font-extrabold uppercase text-[var(--text-muted)] tracking-wider">
                    {activePieHover ? activePieHover.vendor : 'Total Portfolio'}
                  </span>
                  <p className="text-base font-black text-[var(--text-primary)]">
                    {activePieHover ? `${activePieHover.share_percent}%` : formatINR(analytics?.total_revenue || 0)}
                  </p>
                  <span className="text-[9px] font-bold text-emerald-600 dark:text-emerald-400">
                    {activePieHover ? `+${activePieHover.margin_percent}% margin` : `${chartVendorData.length} Vendors`}
                  </span>
                </div>
              </div>

              {/* Clean Legend Chips */}
              <div className="space-y-1.5 pt-3 border-t border-[var(--glass-border)]">
                {chartVendorData.slice(0, 5).map((item, idx) => (
                  <div key={item.vendor} className="flex items-center justify-between text-xs py-0.5">
                    <div className="flex items-center gap-2 truncate">
                      <span 
                        className="w-2.5 h-2.5 rounded-full flex-shrink-0" 
                        style={{ backgroundColor: PALETTE[idx % PALETTE.length] }} 
                      />
                      <span className="font-bold text-[var(--text-secondary)] truncate">{item.vendor}</span>
                    </div>
                    <div className="flex items-center gap-2 font-bold text-xs">
                      <span className="text-[var(--text-muted)]">{item.share_percent}%</span>
                      <span className="text-emerald-600 dark:text-emerald-400 font-extrabold">+{item.margin_percent}%</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

          </div>
        </div>
      )}

      {/* ── TOOLBAR: VENDOR TABS, SEARCH BAR & PRESENTATION VIEW SWITCHER ── */}
      <div className="space-y-3 pt-2">
        
        {/* Vendor Filter Pill Tabs with Counts */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1.5 max-w-full no-scrollbar">
          <button
            onClick={() => setSelectedVendor('all')}
            className={`glass-pill text-xs whitespace-nowrap cursor-pointer transition-all ${
              selectedVendor === 'all'
                ? 'glass-pill-primary !font-black shadow-xs'
                : 'glass-pill-neutral font-medium hover:border-[var(--glass-border)]'
            }`}
          >
            <span>All Vendors</span>
            <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${
              selectedVendor === 'all' ? 'bg-[var(--accent-primary)] text-white' : 'bg-black/5 dark:bg-white/10 text-[var(--text-muted)]'
            }`}>
              {products.length}
            </span>
          </button>

          {vendorsList.filter(v => v !== 'all').map(v => (
            <button
              key={v}
              onClick={() => setSelectedVendor(v)}
              className={`glass-pill text-xs whitespace-nowrap cursor-pointer transition-all ${
                selectedVendor === v
                  ? 'glass-pill-primary !font-black shadow-xs'
                  : 'glass-pill-neutral font-medium hover:border-[var(--glass-border)]'
              }`}
            >
              <span>{v}</span>
              <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${
                selectedVendor === v ? 'bg-[var(--accent-primary)] text-white' : 'bg-black/5 dark:bg-white/10 text-[var(--text-muted)]'
              }`}>
                {vendorCounts[v] || 0}
              </span>
            </button>
          ))}
        </div>

        {/* View Format Toggle & Toolbar */}
        <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-3">
          
          {/* View Format Switcher */}
          <div className="glass-segmented">
            <button
              onClick={() => setViewMode('all')}
              className={`glass-segmented-item ${viewMode === 'all' ? 'glass-segmented-active' : ''}`}
              title="Show Graphs + Table View"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>All Views</span>
            </button>

            <button
              onClick={() => setViewMode('graphs')}
              className={`glass-segmented-item ${viewMode === 'graphs' ? 'glass-segmented-active' : ''}`}
              title="Focus on Visual Graphs"
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span>Graphs Only</span>
            </button>

            <button
              onClick={() => setViewMode('table')}
              className={`glass-segmented-item ${viewMode === 'table' ? 'glass-segmented-active' : ''}`}
              title="Focus on Detailed Data Table"
            >
              <TableIcon className="w-3.5 h-3.5" />
              <span>Catalog Table</span>
            </button>

            <button
              onClick={() => setViewMode('cards')}
              className={`glass-segmented-item ${viewMode === 'cards' ? 'glass-segmented-active' : ''}`}
              title="Visual Cards Format"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>Product Cards</span>
            </button>
          </div>

          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5 w-full lg:w-auto">
            {/* Service Plan Filter */}
            {isRegularUser ? (
              <div className="glass-pill glass-pill-primary font-bold">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Service: {analytics?.scope?.service_name || user?.categoryName || 'My Service'}</span>
              </div>
            ) : (
              <div className="relative min-w-[180px]">
                <GlassSelect
                  value={selectedServicePlan}
                  onChange={(e, val) => setSelectedServicePlan(val || e.target.value)}
                  options={[
                    { value: 'all', label: isDeptAdmin ? `All ${user?.departmentName || 'Dept'} Services` : 'All Service Plans' },
                    ...servicePlansList.filter(sp => sp !== 'all').map(sp => ({ value: sp, label: sp })),
                  ]}
                  className="w-full"
                />
              </div>
            )}

            {/* Search Bar */}
            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="text"
                placeholder="Search product, vendor, client..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="input-field w-full !pl-9 !pr-8 !py-2 !rounded-xl text-xs"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Reset Filters Button */}
            {(selectedVendor !== 'all' || selectedServicePlan !== 'all' || searchQuery.trim()) && (
              <button
                onClick={() => {
                  setSelectedVendor('all');
                  setSelectedServicePlan('all');
                  setSearchQuery('');
                }}
                className="glass-pill glass-pill-danger font-extrabold cursor-pointer"
                title="Reset all filters"
              >
                <X className="w-3.5 h-3.5" />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* ── VISUAL PRODUCT CARDS FORMAT ── */}
      {(viewMode === 'cards') && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {loading ? (
            <PageLoader compact className="col-span-full glass-panel rounded-2xl" label="Loading product catalog…" />
          ) : filteredProducts.length === 0 ? (
            <div className="col-span-full p-16 text-center text-[var(--text-muted)] text-sm glass-panel rounded-2xl">
              No products found matching your active filters.
            </div>
          ) : (
            filteredProducts.map((p) => {
              const purchaseCost = parseFloat(p.purchase_cost || 0);
              const salesCost = parseFloat(p.sales_cost || (p.erp_price > 0 ? p.erp_price : (p.discounted_price || p.list_price || 0)));
              const profitAmount = salesCost - purchaseCost;
              const marginPct = salesCost > 0 ? Math.round((profitAmount / salesCost) * 1000) / 10 : 0;
              const costPct = salesCost > 0 ? Math.round((purchaseCost / salesCost) * 1000) / 10 : 0;

              return (
                <div 
                  key={p.id} 
                  className="glass-card p-5 space-y-4 rounded-2xl transition-all"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3">
                      <span className="w-10 h-10 rounded-xl bg-[var(--glass-tint-primary)] text-[var(--accent-primary)] border border-[var(--glass-border-tint-primary)] flex items-center justify-center font-black text-sm flex-shrink-0">
                        {p.vendor.substring(0, 2).toUpperCase()}
                      </span>
                      <div>
                        <h3 className="font-extrabold text-sm text-[var(--text-primary)] leading-tight">{p.product_name}</h3>
                        <p className="text-[11px] text-[var(--text-muted)] font-semibold mt-0.5">
                          {p.vendor} • <span className="text-[var(--text-secondary)]">{p.service_category || 'General'}</span>
                        </p>
                      </div>
                    </div>

                    <span className={`glass-pill text-xs font-black ${
                      profitAmount > 0 ? 'glass-pill-success' : 'glass-pill-danger'
                    }`}>
                      {marginPct >= 0 ? '+' : ''}{marginPct}% margin
                    </span>
                  </div>

                  {/* Financial Breakdown Boxes */}
                  <div className="grid grid-cols-3 gap-2 text-center p-3 rounded-xl glass-tile border border-[var(--glass-border)]">
                    <div>
                      <p className="text-[10px] text-[var(--text-muted)] font-extrabold uppercase">Purchase Cost</p>
                      <p className="text-xs font-black text-[var(--text-primary)] mt-0.5">{formatINR(purchaseCost)}</p>
                      <p className="text-[9px] text-[var(--text-muted)] font-semibold">{costPct}% cost</p>
                    </div>
                    <div className="rounded-lg p-1.5 glass-tile-warning border border-[var(--glass-border-tint-warning)]">
                      <p className="text-[10px] font-black uppercase text-[var(--accent-warning)]">ERP Price</p>
                      <p className="text-xs font-black mt-0.5 text-[var(--accent-warning)]">{formatINR(p.erp_price)}</p>
                    </div>
                    <div>
                      <p className="text-[10px] text-[var(--text-muted)] font-extrabold uppercase">Sales Cost</p>
                      <p className="text-xs font-black text-[var(--text-primary)] mt-0.5">{formatINR(salesCost)}</p>
                    </div>
                  </div>

                  {/* Visual Cost vs Profit Bar */}
                  <div className="space-y-1">
                    <div className="flex justify-between text-[10px] font-extrabold">
                      <span className="text-[var(--text-muted)]">Cost vs Profit Share</span>
                      <span className="text-[var(--accent-success)]">{formatINR(profitAmount)} Net Profit</span>
                    </div>
                    <div className="h-2 w-full rounded-full overflow-hidden flex bg-black/5 dark:bg-white/5 border border-[var(--glass-border)]">
                      <div style={{ width: `${Math.min(100, Math.max(0, costPct))}%` }} className="bg-[var(--accent-warning)]" title={`Cost ${costPct}%`} />
                      <div style={{ width: `${Math.min(100, Math.max(0, marginPct))}%` }} className="bg-[var(--accent-success)]" title={`Profit ${marginPct}%`} />
                    </div>
                  </div>

                  {/* Actions & Contracts info */}
                  <div className="flex items-center justify-between pt-2 border-t border-[var(--glass-border)] text-xs">
                    <span className="text-[11px] text-[var(--text-muted)] font-semibold">
                      {parseInt(p.active_client_contracts || 0)} client contract(s)
                    </span>

                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => handleOpenEdit(p)}
                        className="glass-pill !px-2.5 !py-1 text-[var(--accent-warning)] hover:bg-[var(--glass-tint-warning)] font-bold cursor-pointer transition-all"
                      >
                        <Edit2 className="w-3 h-3" />
                        Edit ERP
                      </button>
                      {!isRegularUser && (
                        <button
                          onClick={() => handleDeleteProduct(p.id, p.product_name)}
                          className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-rose-600 hover:bg-rose-500/10 transition-all cursor-pointer"
                          title="Delete product"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                </div>
              );
            })
          )}
        </div>
      )}

      {/* ── PRODUCT PRICING CATALOG TABLE ── */}
      {(viewMode === 'all' || viewMode === 'table') && (
        <div className="glass-panel overflow-hidden rounded-2xl border border-[var(--glass-border)] shadow-md flex flex-col relative">
          {loading ? (
            <PageLoader compact label="Loading vendor pricing catalog…" />
          ) : filteredProducts.length === 0 ? (
            <div className="p-16 text-center text-[var(--text-muted)] text-sm">
              No products found matching your current search criteria.
            </div>
          ) : (
            <>
              <div
                ref={tableScrollRef}
                onScroll={(e) => setShowScrollTop(e.currentTarget.scrollTop > 200)}
                className={`overflow-y-auto overflow-x-auto custom-scrollbar overscroll-contain ${
                  viewMode === 'table'
                    ? 'max-h-[calc(100vh-270px)] min-h-[460px]'
                    : 'max-h-[calc(100vh-240px)] min-h-[440px]'
                }`}
              >
                <table className="w-full text-left border-collapse">
                  <thead className="sticky top-0 z-20 backdrop-blur-md shadow-xs">
                    <tr className="border-b border-[var(--glass-border)] text-[11px] font-extrabold uppercase tracking-wider text-[var(--text-muted)] bg-[var(--glass-surface-2,var(--glass-bg-nested))] dark:bg-[#1a1424]">
                      <th className="px-5 py-4 bg-[var(--glass-surface-2,var(--glass-bg-nested))] dark:bg-[#1a1424]">
                        Vendor & Product
                      </th>
                      <th className="px-4 py-4 bg-[var(--glass-surface-2,var(--glass-bg-nested))] dark:bg-[#1a1424]">
                        Service Plan
                      </th>
                      <th className="px-4 py-4 text-right bg-[var(--glass-surface-2,var(--glass-bg-nested))] dark:bg-[#1a1424]">
                        Purchase Cost (COGS)
                      </th>
                      <th className="px-4 py-4 text-right bg-[var(--glass-tint-warning)] text-[var(--accent-warning)] border-x border-[var(--glass-border-tint-warning)]">
                        Standard ERP Price
                      </th>
                      <th className="px-4 py-4 text-right bg-[var(--glass-surface-2,var(--glass-bg-nested))] dark:bg-[#1a1424]">
                        Contract Sales Cost
                      </th>
                      <th className="px-4 py-4 text-right bg-[var(--glass-surface-2,var(--glass-bg-nested))] dark:bg-[#1a1424]">
                        Net Margin & Profit
                      </th>
                      <th className="px-4 py-4 text-center bg-[var(--glass-surface-2,var(--glass-bg-nested))] dark:bg-[#1a1424]">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--glass-border)] text-xs">
                  {filteredProducts.map((p) => {
                    const purchaseCost = parseFloat(p.purchase_cost || 0);
                    const salesCost = parseFloat(p.sales_cost || (p.erp_price > 0 ? p.erp_price : (p.discounted_price || p.list_price || 0)));
                    const profitAmount = salesCost - purchaseCost;
                    const marginPct = salesCost > 0 ? Math.round((profitAmount / salesCost) * 1000) / 10 : 0;
                    const costPct = salesCost > 0 ? Math.round((purchaseCost / salesCost) * 1000) / 10 : 0;

                    return (
                      <tr key={p.id} className="hover:bg-[var(--glass-tint-primary)] transition-colors group">
                        
                        {/* Vendor & Product */}
                        <td className="px-5 py-4 font-medium">
                          <div className="flex items-center gap-3">
                            <span className="w-8 h-8 rounded-xl bg-[var(--glass-tint-primary)] text-[var(--accent-primary)] border border-[var(--glass-border-tint-primary)] flex items-center justify-center font-black text-xs flex-shrink-0">
                              {p.vendor.substring(0, 2).toUpperCase()}
                            </span>
                            <div>
                              <p className="font-extrabold text-[var(--text-primary)] text-sm">{p.product_name}</p>
                              <div className="flex items-center gap-2 mt-0.5">
                                <span className="text-[11px] text-[var(--text-muted)] font-semibold">{p.vendor}</span>
                                {parseInt(p.active_client_contracts || 0) > 0 && (
                                  <span className="glass-pill glass-pill-success !text-[9px] !py-0.5 !px-2 font-black">
                                    {p.active_client_contracts} contract{parseInt(p.active_client_contracts) > 1 ? 's' : ''}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </td>

                        {/* Service Plan / Category */}
                        <td className="px-4 py-4">
                          <span className="glass-pill !text-[11px] text-[var(--text-secondary)] font-bold">
                            {p.service_category || 'General'}
                          </span>
                        </td>

                        {/* Purchase Cost (COGS) */}
                        <td className="px-4 py-4 text-right font-medium">
                          <span className="font-bold text-[var(--text-primary)]">{formatINR(purchaseCost)}</span>
                          <span className="block text-[10px] text-[var(--text-muted)] font-semibold">({costPct}% of sales)</span>
                        </td>

                        {/* ERP Price (Editable) */}
                        <td className="px-4 py-4 text-right font-black bg-[var(--glass-tint-warning)]/40 border-x border-[var(--glass-border-tint-warning)]">
                          <button
                            onClick={() => handleOpenEdit(p)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[var(--accent-warning)] hover:bg-[var(--glass-tint-warning)] transition-all cursor-pointer font-black"
                            title="Click to Edit ERP Price"
                          >
                            <span>{formatINR(p.erp_price)}</span>
                            <Edit2 className="w-3 h-3 opacity-60 group-hover:opacity-100" />
                          </button>
                        </td>

                        {/* Sales Cost */}
                        <td className="px-4 py-4 text-right font-black text-[var(--text-primary)] text-sm">
                          {formatINR(salesCost)}
                        </td>

                        {/* Net Margin & Profit */}
                        <td className="px-4 py-4 text-right">
                          <div className="flex flex-col items-end gap-1">
                            <span className={`glass-pill text-xs font-black inline-flex items-center gap-1 ${
                              profitAmount > 0 
                                ? 'glass-pill-success' 
                                : profitAmount === 0
                                ? 'glass-pill-warning'
                                : 'glass-pill-danger'
                            }`}>
                              {marginPct >= 0 ? '+' : ''}{marginPct}%
                            </span>
                            <span className="text-[10px] font-extrabold" style={{ color: profitAmount > 0 ? 'var(--accent-success)' : profitAmount === 0 ? 'var(--text-muted)' : 'var(--accent-danger)' }}>
                              {profitAmount >= 0 ? `+${formatINR(profitAmount)} profit` : `-${formatINR(Math.abs(profitAmount))} loss`}
                            </span>
                          </div>
                        </td>

                        {/* Actions */}
                        <td className="px-4 py-4 text-center">
                          <div className="flex items-center justify-center gap-1.5">
                            <button
                              onClick={() => handleOpenEdit(p)}
                              className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--accent-primary)] hover:bg-[var(--glass-tint-primary)] transition-all cursor-pointer"
                              title="Edit Pricing & ERP"
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>
                            {!isRegularUser && (
                              <button
                                onClick={() => handleDeleteProduct(p.id, p.product_name)}
                                className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-rose-600 hover:bg-rose-500/10 transition-all cursor-pointer"
                                title="Delete Product"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </td>

                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Card Footer with count summary & scroll to top */}
            <div className="px-5 py-3 border-t border-[var(--glass-border)] bg-[var(--glass-bg-nested)]/70 flex items-center justify-between text-xs text-[var(--text-muted)] shrink-0">
              <span className="font-semibold">
                Showing <strong className="text-[var(--text-primary)]">{filteredProducts.length}</strong> of{' '}
                <strong className="text-[var(--text-primary)]">{products.length}</strong> catalog items
              </span>
              {showScrollTop && (
                <button
                  type="button"
                  onClick={() => tableScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' })}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold text-[var(--accent-primary)] hover:bg-[var(--glass-tint-primary)] transition-all cursor-pointer"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                  <span>Back to top</span>
                </button>
              )}
            </div>
          </>
          )}
        </div>
      )}

      {/* ── MODAL: ADD / EDIT PRODUCT PRICING WITH DYNAMIC LIVE CALCULATOR ── */}
      {(isEditModalOpen || isAddModalOpen) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-md animate-fadeIn">
          <div className="modal-glass w-full max-w-lg p-6 space-y-5 rounded-2xl border border-[var(--glass-border)] shadow-2xl">
            
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-[var(--glass-border)] pb-4">
              <div className="flex items-center gap-2.5">
                <span className="p-2 rounded-xl bg-[var(--glass-tint-primary)] text-[var(--accent-primary)] border border-[var(--glass-border-tint-primary)]">
                  <Calculator className="w-5 h-5" />
                </span>
                <div>
                  <h3 className="text-lg font-black text-[var(--text-primary)]">
                    {editingProduct ? 'Edit ERP Price & Vendor Terms' : 'Add New Vendor Pricing'}
                  </h3>
                  <p className="text-[11px] text-[var(--text-muted)] font-semibold">
                    Set procurement costs and target ERP price to calculate net margins
                  </p>
                </div>
              </div>
              <button
                onClick={() => { setIsEditModalOpen(false); setIsAddModalOpen(false); }}
                className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-black/5 dark:hover:bg-white/5 transition-all cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveProduct} className="space-y-4 text-xs">
              
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-[var(--text-secondary)] mb-1">Vendor Name *</label>
                  {!isCustomVendor ? (
                    <GlassSelect
                      value={formData.vendor}
                      placeholder="Select Vendor"
                      options={[
                        ...availableVendors.map((v) => ({ value: v, label: v })),
                        { value: '__other__', label: '➕ Other (Type Custom Vendor...)' },
                      ]}
                      onChange={(e, val) => {
                        const v = val !== undefined ? val : e.target.value;
                        if (v === '__other__') {
                          setIsCustomVendor(true);
                          setFormData({ ...formData, vendor: '' });
                        } else {
                          setFormData({ ...formData, vendor: v });
                        }
                      }}
                      className="w-full"
                    />
                  ) : (
                    <div className="space-y-1">
                      <input
                        type="text"
                        required
                        autoFocus
                        value={formData.vendor}
                        onChange={(e) => setFormData({ ...formData, vendor: e.target.value })}
                        className="input-field w-full"
                        placeholder="Type vendor name..."
                      />
                      <button
                        type="button"
                        onClick={() => setIsCustomVendor(false)}
                        className="text-[10px] text-[var(--accent-primary)] font-bold hover:underline cursor-pointer"
                      >
                        ← Select from existing list
                      </button>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block font-bold text-[var(--text-secondary)] mb-1">Service Plan / Category</label>
                  {isRegularUser ? (
                    <div className="space-y-1">
                      <input
                        type="text"
                        disabled
                        value={formData.service_category}
                        className="input-field w-full bg-slate-100 dark:bg-slate-800 text-[var(--text-muted)] cursor-not-allowed font-medium"
                      />
                      <p className="text-[10px] text-[var(--accent-success)] font-semibold flex items-center gap-1">
                        <ShieldCheck className="w-3 h-3" />
                        Scoped to your assigned service: {formData.service_category}
                      </p>
                    </div>
                  ) : !isCustomServicePlan ? (
                    <GlassSelect
                      value={formData.service_category}
                      placeholder="Select Service Plan"
                      options={[
                        ...availableServicePlans.map((sp) => ({ value: sp, label: sp })),
                        { value: '__other__', label: '➕ Other (Type Custom Plan...)' },
                      ]}
                      onChange={(e, val) => {
                        const sp = val !== undefined ? val : e.target.value;
                        if (sp === '__other__') {
                          setIsCustomServicePlan(true);
                          setFormData({ ...formData, service_category: '' });
                        } else {
                          setFormData({ ...formData, service_category: sp });
                        }
                      }}
                      className="w-full"
                    />
                  ) : (
                    <div className="space-y-1">
                      <input
                        type="text"
                        autoFocus
                        value={formData.service_category}
                        onChange={(e) => setFormData({ ...formData, service_category: e.target.value })}
                        className="input-field w-full"
                        placeholder="Type service plan..."
                      />
                      <button
                        type="button"
                        onClick={() => setIsCustomServicePlan(false)}
                        className="text-[10px] text-[var(--accent-primary)] font-bold hover:underline cursor-pointer"
                      >
                        ← Select from existing list
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div>
                <label className="block font-bold text-[var(--text-secondary)] mb-1">Product Name *</label>
                <input
                  type="text"
                  required
                  value={formData.product_name}
                  onChange={(e) => setFormData({ ...formData, product_name: e.target.value })}
                  className="input-field w-full font-medium"
                  placeholder="e.g. Microsoft 365 Business Standard"
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-[var(--text-secondary)] mb-1">Purchase Cost (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={formData.purchase_cost}
                    onChange={(e) => setFormData({ ...formData, purchase_cost: e.target.value })}
                    className="input-field w-full font-bold"
                    placeholder="e.g. 4200"
                  />
                </div>

                <div>
                  <label className="block font-bold text-[var(--text-secondary)] mb-1">Sales Cost (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={formData.sales_cost}
                    onChange={(e) => setFormData({ ...formData, sales_cost: e.target.value })}
                    className="input-field w-full font-bold"
                    placeholder="e.g. 5500"
                  />
                </div>

                <div>
                  <label className="block font-bold text-[var(--accent-warning)] mb-1">ERP Price (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={formData.erp_price}
                    onChange={(e) => setFormData({ ...formData, erp_price: e.target.value })}
                    className="input-field w-full font-black border-amber-500/50 focus:ring-amber-500"
                    placeholder="e.g. 6000"
                  />
                </div>
              </div>

              {/* Dynamic Live Margin Preview Box */}
              <div className="p-3.5 rounded-xl glass-tile border border-[var(--glass-border)] space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-extrabold uppercase text-[var(--text-muted)] tracking-wider">
                    Dynamic Margin Preview
                  </span>
                  <span className={`glass-pill text-[10px] font-black ${
                    liveModalCalc.margin >= 20 ? 'glass-pill-success' : liveModalCalc.margin >= 10 ? 'glass-pill-warning' : 'glass-pill-danger'
                  }`}>
                    {liveModalCalc.margin >= 20 ? 'Healthy Margin' : liveModalCalc.margin >= 10 ? 'Moderate Margin' : 'Low / Negative Margin'}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div>
                    <span className="text-[10px] text-[var(--text-muted)]">Projected Gross Profit:</span>
                    <p className={`text-sm font-black ${liveModalCalc.profit >= 0 ? 'text-[var(--accent-success)]' : 'text-[var(--accent-danger)]'}`}>
                      {liveModalCalc.profit >= 0 ? `+${formatINR(liveModalCalc.profit)}` : `-${formatINR(Math.abs(liveModalCalc.profit))}`}
                    </p>
                  </div>
                  <div>
                    <span className="text-[10px] text-[var(--text-muted)]">Projected Net Margin:</span>
                    <p className={`text-sm font-black ${liveModalCalc.margin >= 0 ? 'text-[var(--accent-success)]' : 'text-[var(--accent-danger)]'}`}>
                      {liveModalCalc.margin >= 0 ? '+' : ''}{liveModalCalc.margin}%
                    </p>
                  </div>
                </div>
              </div>

              {/* Modal Footer Actions */}
              <div className="flex items-center justify-end gap-3 pt-4 border-t border-[var(--glass-border)]">
                <button
                  type="button"
                  onClick={() => { setIsEditModalOpen(false); setIsAddModalOpen(false); }}
                  className="btn-secondary !px-4 !py-2 !rounded-xl cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="btn-primary !px-5 !py-2 !rounded-xl font-bold cursor-pointer"
                >
                  {submitting ? 'Saving...' : 'Save Pricing'}
                </button>
              </div>

            </form>
          </div>
        </div>
      )}

      {/* ── VENDOR PRICING SHEET AI UPLOAD MODAL ── */}
      <VendorPricingUploadModal
        isOpen={isUploadModalOpen}
        onClose={() => setIsUploadModalOpen(false)}
        onSuccess={() => fetchPricingData()}
        availableCategories={availableServicePlans}
      />

    </div>
  );
}
