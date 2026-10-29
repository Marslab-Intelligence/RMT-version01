import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import AppSelect from '../../components/AppSelect';
import { confirmDialog } from '../../components/ConfirmHost';
import { useAuth } from '../../context/AuthContext';
import MasterLayout from '../../components/master/MasterLayout';
import SupportDesk from '../../components/master/SupportDesk';
import MasterSettings from '../../components/master/MasterSettings';
import { MasterThemeProvider, useMasterTheme } from '../../context/MasterThemeContext';
import { formatCurrency } from '../../utils/formatters';
import toast from 'react-hot-toast';
import {
  Crown,
  LifeBuoy,
  LayoutDashboard,
  UserPlus,
  Building2,
  ShieldCheck,
  ShieldAlert,
  FlaskConical,
  ScrollText,
  Settings,
  DollarSign,
  TrendingUp,
  Users,
  CheckCircle2,
  AlertCircle,
  Clock,
  Search,
  Filter,
  RefreshCw,
  ExternalLink,
  Copy,
  ChevronRight,
  MoreVertical,
  PlusCircle,
  KeyRound,
  Lock,
  Unlock,
  AlertTriangle,
  Zap,
  Sparkles,
  Calendar,
  Layers,
  ArrowRight,
  ArrowUpRight,
  ArrowDownRight,
  PauseCircle,
  PlayCircle,
  XCircle,
  Ban,
  Check,
  X,
  Trash2
} from 'lucide-react';
import RollingNumber from '../../components/common/RollingNumber';

const PLAN_COLORS = {
  trial: 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700',
  starter: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
  growth: 'bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/30',
  business: 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-300 border-cyan-500/30',
  enterprise: 'bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/30',
};

const STATUS_COLORS = {
  active: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
  trialing: 'bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/30',
  past_due: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30',
  suspended: 'bg-red-500/15 text-red-600 dark:text-red-400 border-red-500/30',
  cancelled: 'bg-slate-100 text-slate-600 border-slate-300 dark:bg-zinc-800 dark:text-zinc-400 dark:border-zinc-700',
};

function MasterDashboardInner({ initialTab }) {
  const [searchParams] = useSearchParams();
  const { token: authToken, user: authUser } = useAuth();
  const user = authUser || (() => {
    try {
      const s = sessionStorage.getItem('master_user');
      return s ? JSON.parse(s) : null;
    } catch (_) { return null; }
  })();
  const token = authToken || sessionStorage.getItem('master_token') || '';
  const platformRole = user?.platformRole || 'owner';
  const isSupportAgent = platformRole === 'support_agent';
  const [supportSummary, setSupportSummary] = useState(null);
  const { theme, isDarkMode } = useMasterTheme();
  const defaultTab = (user?.platformRole === 'support_agent') ? 'support' : (initialTab || searchParams.get('tab') || 'overview');
  const [activeTab, setActiveTab] = useState(defaultTab);
  const [loading, setLoading] = useState(true);

  // Platform Data
  const [metrics, setMetrics] = useState(null);
  const [customers, setCustomers] = useState([]);
  const [selectedTenant, setSelectedTenant] = useState(null);
  const [tenantDetail, setTenantDetail] = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [auditLogs, setAuditLogs] = useState([]);
  const [demos, setDemos] = useState([]);

  // Plan Change Requests State (Raised Concerns)
  const [planRequests, setPlanRequests] = useState([]);
  const [pendingPlanRequestsCount, setPendingPlanRequestsCount] = useState(0);
  const [planRequestFilter, setPlanRequestFilter] = useState('pending'); // 'all' | 'pending' | 'approved' | 'rejected'
  const [planRequestSearch, setPlanRequestSearch] = useState('');
  const [planRequestActionModal, setPlanRequestActionModal] = useState({ open: false, type: '', request: null });
  const [planRequestRejectReason, setPlanRequestRejectReason] = useState('');
  const [processingPlanRequest, setProcessingPlanRequest] = useState(false);

  // Filters
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [planFilter, setPlanFilter] = useState('');

  // Modals & Action State
  const [actionModal, setActionModal] = useState({ open: false, type: '', tenant: null });
  const [actionForm, setActionForm] = useState({ plan_name: 'growth', billing_cycle: 'monthly', days: 7, reason: '', note: '' });
  const [submittingAction, setSubmittingAction] = useState(false);

  // Onboarding Wizard Form State
  const [onboardForm, setOnboardForm] = useState({
    company_name: '',
    legal_name: '',
    slug: '',
    plan_name: 'growth',
    billing_cycle: 'monthly',
    super_admin_name: '',
    super_admin_email: '',
    super_admin_username: '',
    super_admin_phone: '',
    id_prefix: 'RMT',
    deployment_mode: 'cloud',
    state_code: '33',
    gstin: ''
  });
  const [onboardingResult, setOnboardingResult] = useState(null);
  const [onboardingSubmitting, setOnboardingSubmitting] = useState(false);

  const getHeaders = () => ({
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token || sessionStorage.getItem('master_token') || ''}`,
  });

  const fetchPlatformData = async () => {
    if (isSupportAgent) { setLoading(false); return; }
    setLoading(true);
    try {
      const headers = getHeaders();
      const [metricsRes, customersRes, demosRes, auditRes, planReqRes] = await Promise.all([
        fetch('/api/platform/metrics', { headers }).catch(() => null),
        fetch('/api/platform/customers', { headers }).catch(() => null),
        fetch('/api/platform/demo', { headers }).catch(() => null),
        fetch('/api/platform/metrics/audit-log?limit=25', { headers }).catch(() => null),
        fetch('/api/platform/plan-requests', { headers }).catch(() => null),
      ]);

      if (metricsRes?.ok) setMetrics(await metricsRes.json());
      if (customersRes?.ok) {
        const cData = await customersRes.json();
        const list = cData.customers || [];
        setCustomers(list);
        setSelectedTenant(prev => prev || list[0] || null);
      }
      if (demosRes?.ok) {
        const dData = await demosRes.json();
        setDemos(Array.isArray(dData) ? dData : (dData.demos || []));
      }
      if (auditRes?.ok) {
        const aData = await auditRes.json();
        setAuditLogs(aData.logs || []);
      }
      if (planReqRes?.ok) {
        const prData = await planReqRes.json();
        setPlanRequests(prData.requests || []);
        setPendingPlanRequestsCount(prData.pendingCount || 0);
      }
    } catch (err) {
      console.error('Failed to load master platform data:', err);
    } finally {
      setLoading(false);
    }
  };

  // Plan Request Actions (Approve, Reject, Apply Now)
  const handleApprovePlanRequest = async (request) => {
    setProcessingPlanRequest(true);
    try {
      const res = await fetch(`/api/platform/plan-requests/${request.id}/approve`, {
        method: 'POST',
        headers: getHeaders(),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Failed to approve plan request');
        return;
      }
      toast.success(data.message || 'Plan change approved successfully');
      setPlanRequestActionModal({ open: false, type: '', request: null });
      fetchPlatformData();
    } catch (err) {
      toast.error('Network error approving plan request');
    } finally {
      setProcessingPlanRequest(false);
    }
  };

  const handleRejectPlanRequest = async () => {
    if (!planRequestActionModal.request) return;
    setProcessingPlanRequest(true);
    try {
      const res = await fetch(`/api/platform/plan-requests/${planRequestActionModal.request.id}/reject`, {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({ reason: planRequestRejectReason || 'Declined by platform administrator' }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Failed to reject plan request');
        return;
      }
      toast.success(data.message || 'Plan change request rejected');
      setPlanRequestActionModal({ open: false, type: '', request: null });
      setPlanRequestRejectReason('');
      fetchPlatformData();
    } catch (err) {
      toast.error('Network error rejecting plan request');
    } finally {
      setProcessingPlanRequest(false);
    }
  };

  const handleApplyNowPlanRequest = async (request) => {
    setProcessingPlanRequest(true);
    try {
      const res = await fetch(`/api/platform/plan-requests/${request.id}/apply-now`, {
        method: 'POST',
        headers: getHeaders(),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Failed to activate plan');
        return;
      }
      toast.success(data.message || 'Plan activated immediately');
      setPlanRequestActionModal({ open: false, type: '', request: null });
      fetchPlatformData();
    } catch (err) {
      toast.error('Network error activating plan');
    } finally {
      setProcessingPlanRequest(false);
    }
  };

  useEffect(() => {
    fetchPlatformData();
  }, [token]);

  // Fetch detailed tenant info (with MFA & users) when selected
  const fetchTenantDetail = async (tenantId) => {
    setLoadingDetail(true);
    try {
      const res = await fetch(`/api/platform/customers/${tenantId}`, { headers: getHeaders() });
      if (res.ok) {
        const data = await res.json();
        setTenantDetail(data);
      }
    } catch (err) {
      toast.error('Failed to load tenant security details');
    } finally {
      setLoadingDetail(false);
    }
  };

  useEffect(() => {
    if (selectedTenant) {
      fetchTenantDetail(selectedTenant.id);
    }
  }, [selectedTenant]);

  // Handle Client Onboarding
  const handleOnboardSubmit = async (e) => {
    e.preventDefault();
    setOnboardingSubmitting(true);
    setOnboardingResult(null);

    try {
      const res = await fetch('/api/platform/tenants/onboard', {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify(onboardForm)
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Failed to onboard client workspace');
        return;
      }
      toast.success(`Client ${data.tenant?.company_name} onboarded successfully!`);
      setOnboardingResult(data);
      fetchPlatformData();
    } catch (err) {
      toast.error('Network error during onboarding');
    } finally {
      setOnboardingSubmitting(false);
    }
  };

  // Handle Tenant Actions (change plan, extend trial, suspend, add note)
  const handleExecuteAction = async () => {
    if (!actionModal.tenant) return;
    setSubmittingAction(true);
    try {
      const { type, tenant } = actionModal;
      let body = {};
      if (type === 'change_plan') body = { plan_name: actionForm.plan_name, billing_cycle: actionForm.billing_cycle };
      if (type === 'extend_trial') body = { days: parseInt(actionForm.days, 10) };
      if (type === 'suspend') body = { reason: actionForm.reason || 'Client unable to pay / Non-payment hold', note: actionForm.reason };
      if (type === 'cancel') body = { reason: actionForm.reason || 'Client requested cancellation', note: actionForm.reason };
      if (type === 'reactivate') body = { note: actionForm.note || 'Reactivated by master admin' };
      if (type === 'add_note') body = { note: actionForm.note };

      const res = await fetch(`/api/platform/customers/${tenant.id}/actions/${type}`, {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify(body)
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Action execution failed');
        return;
      }
      toast.success(data.message || 'Action completed successfully');
      setActionModal({ open: false, type: '', tenant: null });
      fetchPlatformData();
      if (selectedTenant?.id === tenant.id) fetchTenantDetail(tenant.id);
    } catch (err) {
      toast.error('Failed to execute action');
    } finally {
      setSubmittingAction(false);
    }
  };

  // Delete (permanently remove) a client from the platform
  const handleDeleteClient = async (tenant) => {
    const confirmed = await confirmDialog({
      title: `Permanently remove "${tenant.company_name}"?`,
      message: `This will irreversibly delete the client workspace, all users, subscriptions, and every associated record. This action cannot be undone.`,
      confirmText: 'Delete Client',
      tone: 'danger',
    });
    if (!confirmed) return;

    try {
      const res = await fetch(`/api/platform/customers/${tenant.id}`, {
        method: 'DELETE',
        headers: getHeaders(),
        body: JSON.stringify({ reason: 'Removed via master platform console' }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Failed to remove client');
        return;
      }
      toast.success(data.message || 'Client removed successfully');
      // Clear selected tenant if it was the deleted one
      if (selectedTenant?.id === tenant.id) setSelectedTenant(null);
      fetchPlatformData();
    } catch (err) {
      toast.error('Network error while removing client');
    }
  };

  // Quick unlock Super Admin handler
  const handleUnlockSuperAdmin = async (tenant) => {
    try {
      const res = await fetch(`/api/platform/customers/${tenant.id}/actions/unlock_super_admin`, {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({ note: 'Unlocked from master platform console' })
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Failed to unlock Super Admin');
        return;
      }
      toast.success(data.message || 'Super Admin unlocked successfully');
      fetchPlatformData();
      if (selectedTenant?.id === tenant.id) fetchTenantDetail(tenant.id);
    } catch {
      toast.error('Network error unlocking Super Admin');
    }
  };

  // Filtered customer list
  const filteredCustomers = customers.filter(c => {
    const matchesSearch = !searchTerm || 
      (c.company_name?.toLowerCase().includes(searchTerm.toLowerCase())) ||
      (c.slug?.toLowerCase().includes(searchTerm.toLowerCase()));
    const matchesStatus = !statusFilter || c.sub_status === statusFilter;
    const matchesPlan = !planFilter || c.plan_name === planFilter;
    return matchesSearch && matchesStatus && matchesPlan;
  });

  const totalMRR = customers.reduce((sum, c) => sum + parseFloat(c.mrr_inr || 0), 0);
  const totalRenewalsTracked = customers.reduce((sum, c) => sum + parseInt(c.active_renewals || 0, 10), 0);
  const totalSeatsUsed = customers.reduce((sum, c) => sum + parseInt(c.total_users || 0, 10), 0);
  const totalMfaEnrolled = customers.reduce((sum, c) => sum + parseInt(c.mfa_enrolled_count || 0, 10), 0);

  return (
    <MasterLayout activeTab={activeTab} setActiveTab={setActiveTab}>
      <div className="space-y-6">
        {/* Navigation Tabs Header */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-slate-200 dark:border-zinc-800 pb-4">
          <div className="flex flex-wrap items-center gap-1.5 max-w-full">
            {[
              { id: 'overview', label: 'Platform Cockpit', icon: LayoutDashboard },
              {
                id: 'plan-requests',
                label: 'Plan Requests',
                icon: ArrowUpRight,
                badge: pendingPlanRequestsCount,
                badgeClass: pendingPlanRequestsCount > 0 ? 'bg-amber-500 text-black font-extrabold animate-pulse' : undefined,
              },
              { id: 'support', label: 'Support Tickets', icon: LifeBuoy, badge: supportSummary?.active, badgeClass: supportSummary?.needs_reply > 0 ? 'bg-red-600 text-white font-extrabold animate-pulse' : undefined },
              { id: 'onboarding', label: 'Client Onboarding', icon: UserPlus },
              { id: 'tenants', label: 'Tenants & Plans', icon: Building2, badge: customers.length },
              { id: 'mfa', label: 'MFA & Security Posture', icon: ShieldCheck },
              { id: 'demos', label: 'Demo Sandboxes', icon: FlaskConical, badge: demos.length },
              { id: 'audit', label: 'Platform Audit', icon: ScrollText },
              { id: 'settings', label: 'Master Settings', icon: Settings },
            ].filter((tab) => !isSupportAgent || tab.id === 'support' || tab.id === 'settings').map(tab => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-all duration-200 cursor-pointer ${
                    isActive
                      ? theme.activeTab
                      : 'bg-white hover:bg-slate-100 text-slate-700 border border-slate-200/90 shadow-2xs dark:bg-zinc-900/60 dark:hover:bg-zinc-800 dark:text-zinc-400 dark:border-zinc-800'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0 text-current" />
                  <span className="font-semibold text-current">{tab.label}</span>
                  {tab.badge !== undefined && (
                    <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-mono transition-colors ${
                      tab.badgeClass ? tab.badgeClass : (isActive ? theme.activeBadge : 'bg-slate-100 text-slate-700 border border-slate-200 dark:bg-zinc-800 dark:text-zinc-400 dark:border-zinc-700')
                    }`}>
                      {tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <button
            onClick={fetchPlatformData}
            disabled={loading}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-white hover:bg-slate-100 text-slate-800 border border-slate-200 shadow-2xs dark:bg-zinc-900 dark:hover:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-800 transition cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-slate-600 dark:text-zinc-400 ${loading ? 'animate-spin' : ''}`} />
            <span className="font-semibold text-slate-800 dark:text-zinc-300">Sync</span>
          </button>
        </div>

        {/* ─── TAB 1: OVERVIEW & METRICS ────────────────────────────────────────────── */}
        {activeTab === 'overview' && (
          <div className="space-y-6">
            {/* Plan Requests Alert Banner */}
            {pendingPlanRequestsCount > 0 && (
              <div className="bg-gradient-to-r from-amber-500/15 via-purple-500/10 to-slate-100 dark:from-amber-500/20 dark:via-purple-500/15 dark:to-zinc-900/60 border border-amber-500/40 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm">
                <div className="flex items-center gap-3.5">
                  <div className="w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center flex-shrink-0 animate-pulse">
                    <AlertTriangle className="w-5 h-5 text-amber-500 dark:text-amber-400" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                        {pendingPlanRequestsCount} Plan Upgrade/Downgrade Concern{pendingPlanRequestsCount > 1 ? 's' : ''} Raised
                      </h3>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-amber-500 text-black">
                        Action Required
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-zinc-300 mt-0.5">
                      Tenants have requested plan changes. Once approved by you, each new plan will automatically start when their current plan period completes.
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => setActiveTab('plan-requests')}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-amber-500 hover:bg-amber-400 text-slate-950 transition-all shadow-md flex items-center justify-center gap-1.5 self-start sm:self-auto cursor-pointer"
                >
                  <span>Review Requests ({pendingPlanRequestsCount})</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            )}
            {/* KPI Metrics Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="p-5 rounded-2xl bg-white dark:bg-zinc-900/60 border border-slate-200 dark:border-zinc-800/80 relative overflow-hidden shadow-xs">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-500 dark:text-zinc-400 uppercase tracking-wider">Monthly Recurring Revenue</span>
                  <div className={`p-2 rounded-xl ${theme.badge}`}>
                    <DollarSign className="w-4 h-4" />
                  </div>
                </div>
                <div className="mt-3">
                  <div className="text-2xl font-black text-slate-900 dark:text-white font-mono tracking-tight">
                    <RollingNumber value={formatCurrency(totalMRR)} />
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-zinc-400 mt-1 flex items-center gap-1">
                    <span className={`${theme.text} font-semibold`}>ARR: {formatCurrency(totalMRR * 12)}</span>
                  </div>
                </div>
              </div>

              <div className="p-5 rounded-2xl bg-white dark:bg-zinc-900/60 border border-slate-200 dark:border-zinc-800/80 relative overflow-hidden shadow-xs">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-500 dark:text-zinc-400 uppercase tracking-wider">Active Client Workspaces</span>
                  <div className="p-2 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-600 dark:text-blue-400">
                    <Building2 className="w-4 h-4" />
                  </div>
                </div>
                <div className="mt-3">
                  <div className="text-2xl font-black text-slate-900 dark:text-white font-mono tracking-tight">
                    <RollingNumber value={customers.length} />
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-zinc-400 mt-1">
                    {customers.filter(c => c.sub_status === 'active').length} paid active | {customers.filter(c => c.sub_status === 'trialing').length} trialing
                  </div>
                </div>
              </div>

              <div className="p-5 rounded-2xl bg-white dark:bg-zinc-900/60 border border-slate-200 dark:border-zinc-800/80 relative overflow-hidden shadow-xs">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-500 dark:text-zinc-400 uppercase tracking-wider">Platform Monitored Renewals</span>
                  <div className="p-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400">
                    <Layers className="w-4 h-4" />
                  </div>
                </div>
                <div className="mt-3">
                  <div className="text-2xl font-black text-slate-900 dark:text-white font-mono tracking-tight">
                    <RollingNumber value={totalRenewalsTracked.toLocaleString()} />
                  </div>
                  <div className="text-[11px] text-emerald-600 dark:text-emerald-400 mt-1 flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3" />
                    <span>Contracts governed across tenants</span>
                  </div>
                </div>
              </div>

              <div className="p-5 rounded-2xl bg-white dark:bg-zinc-900/60 border border-slate-200 dark:border-zinc-800/80 relative overflow-hidden shadow-xs">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-500 dark:text-zinc-400 uppercase tracking-wider">MFA Security Coverage</span>
                  <div className="p-2 rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-indigo-600 dark:text-indigo-400">
                    <ShieldCheck className="w-4 h-4" />
                  </div>
                </div>
                <div className="mt-3">
                  <div className="text-2xl font-black text-slate-900 dark:text-white font-mono tracking-tight">
                    {totalSeatsUsed > 0 ? `${Math.round((totalMfaEnrolled / totalSeatsUsed) * 100)}%` : '0%'}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-zinc-400 mt-1">
                    {totalMfaEnrolled} of {totalSeatsUsed} admin/team seats enrolled
                  </div>
                </div>
              </div>
            </div>

            {/* Quick Actions Row */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div 
                onClick={() => setActiveTab('onboarding')}
                className="p-6 rounded-2xl bg-white dark:bg-zinc-900/60 border border-slate-200 dark:border-zinc-800 hover:border-slate-300 dark:hover:border-zinc-700 transition cursor-pointer group shadow-xs"
              >
                <div className="flex items-center justify-between">
                  <div className={`w-12 h-12 rounded-xl ${theme.badge} flex items-center justify-center font-bold`}>
                    <UserPlus className="w-6 h-6" />
                  </div>
                  <ArrowRight className={`w-5 h-5 ${theme.icon} group-hover:translate-x-1 transition-transform`} />
                </div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white mt-4">Onboard New Client Workspace</h3>
                <p className="text-xs text-slate-600 dark:text-zinc-400 mt-1">
                  Provision a new organization tenant in 1 transaction: assign subscription plan, create Super Admin, seed counters and dispatch welcome credentials.
                </p>
              </div>

              <div 
                onClick={() => setActiveTab('tenants')}
                className="p-6 rounded-2xl bg-white dark:bg-zinc-900/60 border border-slate-200 dark:border-zinc-800 hover:border-slate-300 dark:hover:border-zinc-700 transition cursor-pointer group shadow-xs"
              >
                <div className="flex items-center justify-between">
                  <div className="w-12 h-12 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center font-bold border border-blue-500/20">
                    <Building2 className="w-6 h-6" />
                  </div>
                  <ArrowRight className="w-5 h-5 text-blue-600 dark:text-blue-400 group-hover:translate-x-1 transition-transform" />
                </div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white mt-4">Manage Client Plans & Subscriptions</h3>
                <p className="text-xs text-slate-600 dark:text-zinc-400 mt-1">
                  Inspect purchased plans, upgrade/downgrade tiers, extend trials, view usage limits (seats & renewals), and handle administrative overrides.
                </p>
              </div>
            </div>

            {/* Recent Onboarded Clients Preview */}
            <div className="p-6 rounded-2xl bg-white dark:bg-zinc-900/50 border border-slate-200 dark:border-zinc-800/80 shadow-xs">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-2">
                  <Building2 className={`w-4 h-4 ${theme.icon}`} />
                  Client Organizations & Subscriptions
                </h3>
                <button
                  onClick={() => setActiveTab('tenants')}
                  className={`text-xs ${theme.text} ${theme.textHover} font-semibold cursor-pointer`}
                >
                  View All &rarr;
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-zinc-950/60 text-slate-600 dark:text-zinc-400 border-b border-slate-200 dark:border-zinc-800">
                    <tr>
                      <th className="py-3 px-4 font-semibold">Client Company</th>
                      <th className="py-3 px-4 font-semibold">Slug / Subdomain</th>
                      <th className="py-3 px-4 font-semibold">Purchased Plan</th>
                      <th className="py-3 px-4 font-semibold">Status</th>
                      <th className="py-3 px-4 font-semibold">MRR</th>
                      <th className="py-3 px-4 font-semibold">Seats</th>
                      <th className="py-3 px-4 font-semibold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-zinc-800/50">
                    {customers.slice(0, 5).map((c) => (
                      <tr key={c.id} className="hover:bg-slate-50/80 dark:hover:bg-zinc-800/30 transition">
                        <td className="py-3 px-4 font-bold text-slate-900 dark:text-white">
                          {c.company_name}
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-500 dark:text-zinc-400">
                          {c.slug}.rmt.app
                        </td>
                        <td className="py-3 px-4">
                          <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase border ${PLAN_COLORS[c.plan_name] || 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-zinc-800 dark:text-zinc-400'}`}>
                            {c.plan_display_name || c.plan_name || 'No Plan'}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold capitalize border ${STATUS_COLORS[c.sub_status] || 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-zinc-800 dark:text-zinc-400'}`}>
                            {c.sub_status || 'Trial'}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-mono font-bold text-slate-900 dark:text-zinc-200">
                          {formatCurrency(c.mrr_inr || 0)}/mo
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-700 dark:text-zinc-300 font-semibold">
                          {c.total_users || 0} / {c.max_users || '∞'}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="flex items-center justify-end gap-1.5 flex-wrap">
                            {c.sub_status === 'suspended' ? (
                              <button
                                onClick={() => {
                                  setActionModal({ open: true, type: 'reactivate', tenant: c });
                                  setActionForm(prev => ({ ...prev, note: 'Reactivated by master console' }));
                                }}
                                className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 dark:bg-emerald-950/60 dark:hover:bg-emerald-900/80 dark:text-emerald-300 dark:border-emerald-700/50 transition cursor-pointer flex items-center gap-1 shadow-2xs"
                                title="Reactivate Client Plan"
                              >
                                <PlayCircle className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                                <span>Reactivate</span>
                              </button>
                            ) : c.sub_status === 'cancelled' ? (
                              <button
                                onClick={() => {
                                  setActionModal({ open: true, type: 'change_plan', tenant: c });
                                  setActionForm(prev => ({ ...prev, plan_name: 'starter', billing_cycle: 'monthly' }));
                                }}
                                className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-purple-50 hover:bg-purple-100 text-purple-800 border border-purple-300 dark:bg-purple-950/60 dark:hover:bg-purple-900/80 dark:text-purple-300 dark:border-purple-700/50 transition cursor-pointer flex items-center gap-1 shadow-2xs"
                                title="Assign New Plan"
                              >
                                <Sparkles className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
                                <span>Assign Plan</span>
                              </button>
                            ) : (
                              <>
                                <button
                                  onClick={() => {
                                    setActionModal({ open: true, type: 'suspend', tenant: c });
                                    setActionForm(prev => ({ ...prev, reason: 'Client unable to pay / Non-payment hold' }));
                                  }}
                                  className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 dark:bg-amber-950/40 dark:hover:bg-amber-900/60 dark:text-amber-300 dark:border-amber-700/40 transition cursor-pointer flex items-center gap-1 shadow-2xs"
                                  title="Stop / Suspend Plan (Non-Payment / Temporary Hold)"
                                >
                                  <PauseCircle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                                  <span>Stop Plan</span>
                                </button>

                                <button
                                  onClick={() => {
                                    setActionModal({ open: true, type: 'cancel', tenant: c });
                                    setActionForm(prev => ({ ...prev, reason: 'Client requested cancellation' }));
                                  }}
                                  className="px-2 py-1 rounded-lg text-xs font-semibold bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-300 dark:bg-rose-950/40 dark:hover:bg-rose-900/60 dark:text-rose-300 dark:border-rose-700/40 transition cursor-pointer flex items-center gap-1 shadow-2xs"
                                  title="Cancel Subscription Plan"
                                >
                                  <XCircle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                                  <span>Cancel</span>
                                </button>
                              </>
                            )}

                            <button
                              onClick={() => {
                                setSelectedTenant(c);
                                setActiveTab('mfa');
                              }}
                              className="px-2 py-1 rounded-lg text-xs bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 dark:bg-zinc-800 dark:hover:bg-zinc-700 dark:text-zinc-300 dark:border-zinc-700 transition cursor-pointer flex items-center gap-1"
                              title="Inspect MFA & Security"
                            >
                              <ShieldCheck className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
                              <span>MFA</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                    {customers.length === 0 && (
                      <tr>
                        <td colSpan="7" className="py-8 text-center text-slate-500 dark:text-zinc-500">
                          No client workspaces provisioned yet. Click "Onboard New Client Workspace" above to provision your first client.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ─── TAB: PLAN CHANGE REQUESTS (CONCERNS RAISED IN MASTER CONSOLE) ────────── */}
        {activeTab === 'support' && (
          <SupportDesk token={token} platformRole={platformRole} onSummary={setSupportSummary} />
        )}

        {activeTab === 'plan-requests' && (
          <div className="space-y-6">
            {/* Header Banner */}
            <div className="bg-gradient-to-r from-amber-500/10 via-purple-500/10 to-slate-50 dark:from-amber-950/30 dark:via-purple-950/30 dark:to-zinc-900/60 p-6 rounded-2xl border border-amber-500/30 shadow-xs">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2.5">
                    <div className="w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-600 dark:text-amber-400">
                      <Zap className="w-5 h-5" />
                    </div>
                    <div>
                      <h2 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
                        <span>Plan Change Requests & Concerns</span>
                        {pendingPlanRequestsCount > 0 && (
                          <span className="px-2.5 py-0.5 rounded-full text-xs font-black bg-amber-500 text-black animate-pulse">
                            {pendingPlanRequestsCount} Action Required
                          </span>
                        )}
                      </h2>
                      <p className="text-xs text-slate-600 dark:text-zinc-400 mt-0.5">
                        Client tenants requesting plan upgrades or downgrades. Once approved, the new plan automatically starts when their current plan completes.
                      </p>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 self-start sm:self-auto">
                  <div className="px-3 py-2 rounded-xl bg-white dark:bg-zinc-900/80 border border-slate-200 dark:border-zinc-800 text-center shadow-2xs">
                    <span className="block text-[10px] text-slate-500 dark:text-zinc-400 uppercase font-bold">Total</span>
                    <span className="text-base font-black text-slate-900 dark:text-white font-mono">{planRequests.length}</span>
                  </div>
                  <div className="px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-center shadow-2xs">
                    <span className="block text-[10px] text-amber-600 dark:text-amber-400 uppercase font-bold">Pending</span>
                    <span className="text-base font-black text-amber-700 dark:text-amber-300 font-mono">{pendingPlanRequestsCount}</span>
                  </div>
                  <div className="px-3 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-center shadow-2xs">
                    <span className="block text-[10px] text-emerald-600 dark:text-emerald-400 uppercase font-bold">Approved</span>
                    <span className="text-base font-black text-emerald-700 dark:text-emerald-300 font-mono">
                      {planRequests.filter(r => r.status === 'approved').length}
                    </span>
                  </div>
                </div>
              </div>

              {/* Filter pills & search */}
              <div className="mt-6 pt-4 border-t border-slate-200 dark:border-zinc-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
                  {[
                    { id: 'all', label: 'All Requests', count: planRequests.length },
                    { id: 'pending', label: 'Pending Review', count: pendingPlanRequestsCount, highlight: true },
                    { id: 'approved', label: 'Approved (Scheduled)', count: planRequests.filter(r => r.status === 'approved').length },
                    { id: 'rejected', label: 'Rejected', count: planRequests.filter(r => r.status === 'rejected').length },
                    { id: 'applied', label: 'Applied & Active', count: planRequests.filter(r => r.status === 'applied').length },
                  ].map(tab => (
                    <button
                      key={tab.id}
                      onClick={() => setPlanRequestFilter(tab.id)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition cursor-pointer flex items-center gap-1.5 ${
                        planRequestFilter === tab.id
                          ? tab.highlight && tab.count > 0
                            ? 'bg-amber-500 text-slate-950 font-bold shadow-md shadow-amber-500/20'
                            : 'bg-purple-600 text-white shadow-md shadow-purple-600/20'
                          : 'bg-white dark:bg-zinc-900/80 text-slate-700 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-zinc-800 border border-slate-200 dark:border-zinc-800 shadow-2xs'
                      }`}
                    >
                      <span>{tab.label}</span>
                      <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
                        planRequestFilter === tab.id ? 'bg-black/20 text-current' : 'bg-slate-100 text-slate-600 dark:bg-zinc-800 dark:text-zinc-400'
                      }`}>
                        {tab.count}
                      </span>
                    </button>
                  ))}
                </div>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 dark:text-zinc-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    placeholder="Search tenant or slug..."
                    value={planRequestSearch}
                    onChange={e => setPlanRequestSearch(e.target.value)}
                    className="pl-8 pr-3 py-1.5 rounded-xl bg-white dark:bg-zinc-900 border border-slate-300 dark:border-zinc-800 text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-zinc-500 focus:outline-none focus:border-purple-500 w-full sm:w-56 shadow-2xs"
                  />
                </div>
              </div>
            </div>

            {/* Requests List */}
            {(() => {
              const filtered = planRequests.filter(r => {
                const matchesFilter = planRequestFilter === 'all' || r.status === planRequestFilter;
                const matchesSearch = !planRequestSearch ||
                  r.company_name?.toLowerCase().includes(planRequestSearch.toLowerCase()) ||
                  r.slug?.toLowerCase().includes(planRequestSearch.toLowerCase());
                return matchesFilter && matchesSearch;
              });

              if (filtered.length === 0) {
                return (
                  <div className="p-12 text-center rounded-2xl bg-white dark:bg-zinc-900/30 border border-slate-200 dark:border-zinc-800/80 shadow-xs">
                    <CheckCircle2 className="w-10 h-10 text-slate-400 dark:text-zinc-600 mx-auto mb-3" />
                    <h3 className="text-sm font-bold text-slate-800 dark:text-zinc-300">No requests in this view</h3>
                    <p className="text-xs text-slate-500 dark:text-zinc-500 mt-1">
                      {planRequestFilter === 'pending'
                        ? 'All plan upgrade/downgrade concerns have been reviewed! New requests from tenants will appear here.'
                        : 'No plan change requests match your selected criteria.'}
                    </p>
                  </div>
                );
              }

              return (
                <div className="space-y-4">
                  {filtered.map(req => {
                    const isPending = req.status === 'pending';
                    const isApproved = req.status === 'approved';
                    const isRejected = req.status === 'rejected';
                    const isApplied = req.status === 'applied';
                    const isUpgrade = req.request_type === 'upgrade';

                    // Check quota safety for downgrades
                    const renewalsExceeded = req.target_max_renewals !== null && req.active_renewals > req.target_max_renewals;
                    const usersExceeded = req.target_max_users !== null && req.total_users > req.target_max_users;
                    const deptsExceeded = req.target_max_departments !== null && req.total_departments > req.target_max_departments;
                    const hasViolation = !isUpgrade && (renewalsExceeded || usersExceeded || deptsExceeded);

                    return (
                      <div
                        key={req.id}
                        className={`p-5 sm:p-6 rounded-2xl border transition-all duration-200 ${
                          isPending
                            ? 'bg-white dark:bg-zinc-900/90 border-amber-500/40 shadow-md shadow-amber-500/5'
                            : isApproved
                            ? 'bg-white dark:bg-zinc-900/60 border-emerald-500/30 shadow-xs'
                            : 'bg-white dark:bg-zinc-900/40 border-slate-200 dark:border-zinc-800/80 shadow-xs'
                        }`}
                      >
                        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-5">
                          {/* Left: Tenant & Plan Transition Details */}
                          <div className="space-y-3.5 flex-1">
                            <div className="flex flex-wrap items-center gap-2.5">
                              <h3 className="text-base font-bold text-slate-900 dark:text-white tracking-tight">
                                {req.company_name}
                              </h3>
                              <span className="text-xs font-mono px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 dark:bg-zinc-800 dark:text-zinc-400">
                                /{req.slug}
                              </span>

                              {/* Request Type Badge */}
                              <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold flex items-center gap-1 ${
                                isUpgrade
                                  ? 'bg-purple-500/15 text-purple-700 dark:text-purple-300 border border-purple-500/30'
                                  : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30'
                              }`}>
                                {isUpgrade ? <ArrowUpRight className="w-3.5 h-3.5" /> : <ArrowDownRight className="w-3.5 h-3.5" />}
                                {isUpgrade ? 'Plan Upgrade' : 'Plan Downgrade'}
                              </span>

                              {/* Status Badge */}
                              <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider ${
                                isPending
                                  ? 'bg-amber-500 text-slate-950 font-extrabold animate-pulse'
                                  : isApproved
                                  ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 border border-emerald-500/40'
                                  : isApplied
                                  ? 'bg-blue-500/20 text-blue-700 dark:text-blue-300 border border-blue-500/40'
                                  : 'bg-rose-500/20 text-rose-700 dark:text-rose-400 border border-rose-500/40'
                              }`}>
                                {isPending ? 'Pending Approval' : isApproved ? 'Approved — Scheduled' : isApplied ? 'Plan Active' : 'Rejected'}
                              </span>
                            </div>

                            {/* Plan Transition Route */}
                            <div className="flex flex-wrap items-center gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-zinc-950/60 border border-slate-200 dark:border-zinc-800 text-xs">
                              <div className="flex items-center gap-1.5">
                                <span className="text-slate-600 dark:text-zinc-400">Current Plan:</span>
                                <span className="font-bold text-slate-800 dark:text-zinc-200 uppercase px-2 py-0.5 rounded bg-slate-200 dark:bg-zinc-800">
                                  {req.current_plan_display_name}
                                </span>
                              </div>

                              <ArrowRight className="w-4 h-4 text-purple-600 dark:text-purple-400" />

                              <div className="flex items-center gap-1.5">
                                <span className="text-slate-600 dark:text-zinc-400">Requested Plan:</span>
                                <span className={`font-bold uppercase px-2.5 py-0.5 rounded ${
                                  isUpgrade
                                    ? 'bg-purple-500/20 text-purple-700 dark:text-purple-300 border border-purple-500/40'
                                    : 'bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/40'
                                }`}>
                                  {req.target_plan_display_name} ({req.billing_cycle})
                                </span>
                              </div>

                              <span className="text-slate-400 dark:text-zinc-500">|</span>

                              <div className="text-slate-800 dark:text-zinc-300 font-mono">
                                ₹{Number(req.billing_cycle === 'yearly' ? req.target_price_yearly : req.target_price_monthly).toLocaleString('en-IN')}
                                <span className="text-[10px] text-slate-500 dark:text-zinc-500">/{req.billing_cycle === 'yearly' ? 'yr' : 'mo'}</span>
                              </div>
                            </div>

                            {/* Timing & Plan Completion Info */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                              <div className="p-3 rounded-xl bg-slate-50/70 dark:bg-zinc-950/40 border border-slate-200 dark:border-zinc-800/80 space-y-1">
                                <div className="text-slate-600 dark:text-zinc-400 flex items-center gap-1.5">
                                  <Calendar className="w-3.5 h-3.5 text-slate-500 dark:text-zinc-400" />
                                  <span>Current Plan Completion Date:</span>
                                </div>
                                <div className="font-bold text-slate-900 dark:text-white font-mono text-sm">
                                  {req.current_period_end
                                    ? new Date(req.current_period_end).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
                                    : 'N/A (Trial / Expired)'}
                                </div>
                                <span className="text-[11px] text-slate-500 dark:text-zinc-500 block">
                                  {isPending
                                    ? 'Once approved, the new plan will start after this date.'
                                    : isApproved
                                    ? `Scheduled to activate on ${new Date(req.effective_date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}`
                                    : 'Cycle date recorded at request time.'}
                                </span>
                              </div>

                              <div className="p-3 rounded-xl bg-slate-50/70 dark:bg-zinc-950/40 border border-slate-200 dark:border-zinc-800/80 space-y-1">
                                <div className="text-slate-600 dark:text-zinc-400 flex items-center gap-1.5">
                                  <Users className="w-3.5 h-3.5 text-slate-500 dark:text-zinc-400" />
                                  <span>Requested By:</span>
                                </div>
                                <div className="font-semibold text-slate-800 dark:text-zinc-200">
                                  {req.requested_by_name || 'Admin'} <span className="text-slate-500 dark:text-zinc-400 font-mono text-xs">({req.requested_by_email})</span>
                                </div>
                                <span className="text-[11px] text-slate-500 dark:text-zinc-500 block">
                                  Submitted on {new Date(req.created_at).toLocaleString('en-IN')}
                                </span>
                              </div>
                            </div>

                            {/* User Reason / Concern Note */}
                            {req.reason && (
                              <div className="p-3 rounded-xl bg-purple-500/10 border border-purple-500/20 text-xs text-purple-800 dark:text-purple-200">
                                <span className="font-bold text-purple-700 dark:text-purple-300">Client Note: </span>
                                <span className="italic">"{req.reason}"</span>
                              </div>
                            )}

                            {/* Downgrade Limit Checks */}
                            {!isUpgrade && (
                              <div className="p-3 rounded-xl bg-slate-50/80 dark:bg-zinc-950/50 border border-slate-200 dark:border-zinc-800 text-xs space-y-2">
                                <div className="flex items-center justify-between">
                                  <span className="font-bold text-slate-800 dark:text-zinc-300 flex items-center gap-1.5">
                                    <ShieldCheck className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400" />
                                    Quota Limit Verification (Live vs Target)
                                  </span>
                                  {hasViolation ? (
                                    <span className="text-rose-600 dark:text-rose-400 font-bold flex items-center gap-1 text-[11px]">
                                      <AlertTriangle className="w-3 h-3" /> Exceeds Target Quota
                                    </span>
                                  ) : (
                                    <span className="text-emerald-600 dark:text-emerald-400 font-bold flex items-center gap-1 text-[11px]">
                                      <CheckCircle2 className="w-3 h-3" /> Safe to Downgrade
                                    </span>
                                  )}
                                </div>
                                <div className="grid grid-cols-3 gap-2 text-[11px] font-mono">
                                  <div className={`p-2 rounded-lg bg-white dark:bg-zinc-900 border ${renewalsExceeded ? 'border-rose-400 text-rose-600 dark:border-rose-500/50 dark:text-rose-300' : 'border-slate-200 dark:border-zinc-800 text-slate-800 dark:text-zinc-300'}`}>
                                    <span className="text-[10px] text-slate-500 dark:text-zinc-400 block font-sans">Active Renewals</span>
                                    {req.active_renewals} / {req.target_max_renewals !== null ? req.target_max_renewals : '∞'}
                                  </div>
                                  <div className={`p-2 rounded-lg bg-white dark:bg-zinc-900 border ${usersExceeded ? 'border-rose-400 text-rose-600 dark:border-rose-500/50 dark:text-rose-300' : 'border-slate-200 dark:border-zinc-800 text-slate-800 dark:text-zinc-300'}`}>
                                    <span className="text-[10px] text-slate-500 dark:text-zinc-400 block font-sans">Team Seats</span>
                                    {req.total_users} / {req.target_max_users !== null ? req.target_max_users : '∞'}
                                  </div>
                                  <div className={`p-2 rounded-lg bg-white dark:bg-zinc-900 border ${deptsExceeded ? 'border-rose-400 text-rose-600 dark:border-rose-500/50 dark:text-rose-300' : 'border-slate-200 dark:border-zinc-800 text-slate-800 dark:text-zinc-300'}`}>
                                    <span className="text-[10px] text-slate-500 dark:text-zinc-400 block font-sans">Departments</span>
                                    {req.total_departments} / {req.target_max_departments !== null ? req.target_max_departments : '∞'}
                                  </div>
                                </div>
                              </div>
                            )}

                            {/* Review Notes (if reviewed) */}
                            {req.review_notes && (
                              <div className="text-xs text-slate-600 dark:text-zinc-400 bg-slate-50 dark:bg-zinc-950/40 p-2.5 rounded-lg border border-slate-200 dark:border-zinc-800">
                                <strong>Admin Review Note: </strong> {req.review_notes}
                              </div>
                            )}
                          </div>

                          {/* Right: Actions Column */}
                          <div className="flex flex-col gap-2.5 min-w-[190px] pt-1 border-t lg:border-t-0 lg:border-l border-slate-200 dark:border-zinc-800/80 lg:pl-5">
                            {isPending && (
                              <>
                                <button
                                  onClick={() => handleApprovePlanRequest(req)}
                                  disabled={processingPlanRequest}
                                  className="w-full py-2.5 px-4 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white transition-all shadow-md shadow-emerald-600/20 flex items-center justify-center gap-2 cursor-pointer"
                                >
                                  <Check className="w-4 h-4" />
                                  <span>Approve Request</span>
                                </button>
                                <span className="text-[10px] text-slate-500 dark:text-zinc-400 text-center block">
                                  Starts after current plan completes on {req.current_period_end ? new Date(req.current_period_end).toLocaleDateString('en-IN') : 'cycle end'}
                                </span>

                                <button
                                  onClick={() => setPlanRequestActionModal({ open: true, type: 'reject', request: req })}
                                  disabled={processingPlanRequest}
                                  className="w-full py-2 px-3 rounded-xl text-xs font-semibold bg-slate-100 hover:bg-rose-50 text-slate-700 hover:text-rose-700 border border-slate-300 hover:border-rose-300 dark:bg-zinc-800 dark:hover:bg-rose-500/20 dark:text-zinc-300 dark:hover:text-rose-300 dark:border-zinc-700 transition flex items-center justify-center gap-1.5 cursor-pointer mt-1"
                                >
                                  <X className="w-3.5 h-3.5" />
                                  <span>Reject Request</span>
                                </button>

                                <button
                                  onClick={() => handleApplyNowPlanRequest(req)}
                                  disabled={processingPlanRequest}
                                  className="w-full py-1.5 px-3 rounded-xl text-[11px] font-medium bg-slate-100 hover:bg-slate-200 text-purple-700 dark:bg-zinc-900 dark:hover:bg-zinc-800 dark:text-purple-400 border border-purple-300 dark:border-purple-500/30 transition flex items-center justify-center gap-1 cursor-pointer"
                                  title="Skip waiting for period end and activate the new plan immediately"
                                >
                                  <Zap className="w-3 h-3 text-purple-600 dark:text-purple-400" />
                                  <span>Activate Right Now</span>
                                </button>
                              </>
                            )}

                            {isApproved && (
                              <div className="space-y-2">
                                <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-xs text-center space-y-1">
                                  <div className="font-bold flex items-center justify-center gap-1">
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    <span>Approved</span>
                                  </div>
                                  <p className="text-[11px] text-emerald-600 dark:text-emerald-400/80">
                                    Starts automatically on {new Date(req.effective_date).toLocaleDateString('en-IN')}
                                  </p>
                                </div>

                                <button
                                  onClick={() => handleApplyNowPlanRequest(req)}
                                  disabled={processingPlanRequest}
                                  className="w-full py-2 px-3 rounded-xl text-xs font-semibold bg-purple-100 hover:bg-purple-200 text-purple-800 border border-purple-300 dark:bg-purple-600/30 dark:hover:bg-purple-600/50 dark:text-purple-200 dark:border-purple-500/40 transition flex items-center justify-center gap-1.5 cursor-pointer"
                                  title="Force immediate plan activation today"
                                >
                                  <Zap className="w-3.5 h-3.5" />
                                  <span>Start Plan Today</span>
                                </button>
                              </div>
                            )}

                            {isApplied && (
                              <div className="p-3 rounded-xl bg-blue-500/10 border border-blue-500/30 text-blue-700 dark:text-blue-300 text-xs text-center font-semibold flex items-center justify-center gap-1.5">
                                <CheckCircle2 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                                <span>Active & Running</span>
                              </div>
                            )}

                            {isRejected && (
                              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs text-center font-semibold flex items-center justify-center gap-1.5">
                                <X className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                                <span>Declined</span>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </div>
        )}

        {/* ─── TAB 2: CLIENT ONBOARDING WIZARD ─────────────────────────────────────── */}
        {activeTab === 'onboarding' && (
          <div className="space-y-6">
            <div className="bg-gradient-to-r from-purple-500/10 via-slate-50 to-purple-500/5 dark:from-purple-950/40 dark:via-zinc-900/60 dark:to-zinc-900/60 p-6 rounded-2xl border border-purple-500/30 shadow-xs">
              <h2 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2.5">
                <UserPlus className="w-5 h-5 text-purple-600 dark:text-purple-400" />
                Client Workspace Provisioning Wizard
              </h2>
              <p className="text-xs text-slate-600 dark:text-zinc-400 mt-1 max-w-2xl">
                Onboard a new client company into RMT SaaS. This provisions an isolated PostgreSQL schema context, configures their initial subscription plan, and creates their designated Super Admin with temporary credentials.
              </p>
            </div>

            {onboardingResult ? (
              <div className="p-6 rounded-2xl bg-white dark:bg-zinc-900/80 border border-emerald-500/40 space-y-4 shadow-sm">
                <div className="flex items-center gap-3 text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="w-6 h-6" />
                  <h3 className="text-lg font-bold text-slate-900 dark:text-white">Client Provisioned Successfully!</h3>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                  <div className="p-4 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 space-y-2">
                    <span className="text-[11px] font-bold text-slate-500 dark:text-zinc-400 uppercase tracking-wider">Tenant Workspace</span>
                    <p className="text-base font-bold text-slate-900 dark:text-white">{onboardingResult.tenant?.company_name}</p>
                    <p className="text-xs font-mono text-purple-600 dark:text-purple-400">https://{onboardingResult.tenant?.slug}.rmt.app</p>
                    <p className="text-xs text-slate-600 dark:text-zinc-400">Plan: <span className="text-slate-800 dark:text-zinc-200 font-bold uppercase">{onboardForm.plan_name}</span> ({onboardForm.billing_cycle})</p>
                  </div>

                  <div className="p-4 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 space-y-2">
                    {(() => {
                      const admin = onboardingResult.super_admin || onboardingResult.superAdmin || {};
                      const setPasswordUrl = admin.setPasswordUrl || `${window.location.origin}/set-password?token=${admin.inviteToken || ''}`;
                      const uName = admin.username || '';
                      const uEmail = admin.email || '';
                      return (
                        <>
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-bold text-slate-500 dark:text-zinc-400 uppercase tracking-wider">Designated Super Admin</span>
                            <div className="flex items-center gap-2">
                              <button
                                onClick={() => {
                                  navigator.clipboard.writeText(setPasswordUrl);
                                  toast.success('Password setup link copied!');
                                }}
                                className="text-xs text-purple-700 dark:text-purple-400 hover:text-purple-800 dark:hover:text-purple-300 flex items-center gap-1 cursor-pointer bg-purple-50 dark:bg-purple-500/10 hover:bg-purple-100 dark:hover:bg-purple-500/20 px-2 py-0.5 rounded border border-purple-200 dark:border-purple-500/20"
                              >
                                <Copy className="w-3.5 h-3.5" />
                                <span>Copy Link</span>
                              </button>
                              <button
                                onClick={() => {
                                  const text = `Organization: ${onboardingResult.tenant?.company_name}\nUsername: ${uName}\nEmail: ${uEmail}\nSet Password: ${setPasswordUrl}`;
                                  navigator.clipboard.writeText(text);
                                  toast.success('All client details copied!');
                                }}
                                className="text-xs text-slate-700 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200 flex items-center gap-1 cursor-pointer bg-slate-100 dark:bg-zinc-800/80 px-2 py-0.5 rounded border border-slate-300 dark:border-zinc-700"
                              >
                                <Copy className="w-3.5 h-3.5" />
                                <span>All Details</span>
                              </button>
                            </div>
                          </div>
                          <p className="text-sm font-semibold text-slate-900 dark:text-white">{uEmail}</p>
                          <p className="text-xs font-mono text-slate-600 dark:text-zinc-300">Username: <span className="text-slate-900 dark:text-white font-bold">{uName}</span></p>
                          <div className="p-2.5 rounded-lg bg-white dark:bg-zinc-900 border border-purple-300 dark:border-purple-500/30 space-y-1">
                            <span className="text-[10px] font-semibold text-purple-700 dark:text-purple-400 uppercase tracking-wider block">Password Setup Link:</span>
                            <p className="text-xs font-mono text-slate-700 dark:text-zinc-300 break-all select-all">{setPasswordUrl}</p>
                          </div>
                          <div className="p-2 rounded bg-emerald-500/10 border border-emerald-500/20 text-[11px] text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            <span>Real activation email dispatched from <strong>sameerulrahman.f@marslab.work</strong></span>
                          </div>
                          <p className="text-[10px] text-slate-500 dark:text-zinc-400">* The client can open the email link to set their permanent password and sign in.</p>
                        </>
                      );
                    })()}
                  </div>
                </div>

                <div className="flex gap-3 pt-2">
                  <button
                    onClick={() => {
                      setOnboardingResult(null);
                      setOnboardForm({
                        company_name: '',
                        legal_name: '',
                        slug: '',
                        plan_name: 'growth',
                        billing_cycle: 'monthly',
                        super_admin_name: '',
                        super_admin_email: '',
                        super_admin_username: '',
                        super_admin_phone: '',
                        id_prefix: 'RMT',
                        deployment_mode: 'cloud',
                        state_code: '33',
                        gstin: ''
                      });
                    }}
                    className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 dark:bg-zinc-800 dark:hover:bg-zinc-700 dark:text-zinc-300 dark:border-zinc-700 transition cursor-pointer"
                  >
                    Onboard Another Client
                  </button>
                  <button
                    onClick={() => {
                      setOnboardingResult(null);
                      setActiveTab('overview');
                    }}
                    className="px-4 py-2 rounded-xl text-xs font-bold bg-purple-600 hover:bg-purple-500 text-white transition cursor-pointer flex items-center gap-1.5 shadow-md shadow-purple-600/20"
                  >
                    <LayoutDashboard className="w-3.5 h-3.5" />
                    <span>View in Platform Cockpit</span>
                  </button>
                  <button
                    onClick={() => setActiveTab('tenants')}
                    className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 dark:bg-zinc-800 dark:hover:bg-zinc-700 dark:text-zinc-200 dark:border-zinc-700 transition cursor-pointer"
                  >
                    View in Tenants List
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleOnboardSubmit} className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Column 1: Company Profile */}
                <div className="p-6 rounded-2xl bg-white dark:bg-zinc-900/60 border border-slate-200 dark:border-zinc-800 space-y-4 shadow-xs">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-2 border-b border-slate-200 dark:border-zinc-800 pb-3">
                    <Building2 className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                    1. Client Organization Details
                  </h3>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">Company Display Name *</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Acme Corporation"
                      value={onboardForm.company_name}
                      onChange={(e) => {
                        const val = e.target.value;
                        const autoSlug = val.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30);
                        setOnboardForm(prev => ({
                          ...prev,
                          company_name: val,
                          legal_name: prev.legal_name || val,
                          slug: prev.slug ? prev.slug : autoSlug
                        }));
                      }}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-zinc-950 border border-slate-300 dark:border-zinc-800 text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-zinc-600 text-xs focus:outline-none focus:border-purple-500 shadow-2xs"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">Subdomain Slug (URL Prefix) *</label>
                    <div className="flex items-center">
                      <input
                        type="text"
                        required
                        pattern="^[a-z0-9]([a-z0-9-]{1,28}[a-z0-9])?$"
                        placeholder="acme-corp"
                        value={onboardForm.slug}
                        onChange={(e) => setOnboardForm({ ...onboardForm, slug: e.target.value.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '') })}
                        className="w-full px-3.5 py-2.5 rounded-l-xl bg-white dark:bg-zinc-950 border border-slate-300 dark:border-zinc-800 text-purple-700 dark:text-purple-300 font-mono text-xs focus:outline-none focus:border-purple-500 shadow-2xs"
                      />
                      <span className="px-3 py-2.5 rounded-r-xl bg-slate-100 dark:bg-zinc-800/80 border border-l-0 border-slate-300 dark:border-zinc-800 text-slate-600 dark:text-zinc-400 text-xs font-mono">
                        .rmt.app
                      </span>
                    </div>
                    <span className="text-[10px] text-slate-500 dark:text-zinc-400 mt-1 block">3–30 lowercase alphanumeric characters with hyphens.</span>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">Renewal ID Prefix</label>
                      <input
                        type="text"
                        placeholder="RMT"
                        value={onboardForm.id_prefix}
                        onChange={(e) => setOnboardForm({ ...onboardForm, id_prefix: e.target.value.toUpperCase() })}
                        className="w-full px-3 py-2 rounded-xl bg-white dark:bg-zinc-950 border border-slate-300 dark:border-zinc-800 text-slate-900 dark:text-white text-xs font-mono shadow-2xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">State Code (GST)</label>
                      <input
                        type="text"
                        placeholder="33 (Tamil Nadu)"
                        value={onboardForm.state_code}
                        onChange={(e) => setOnboardForm({ ...onboardForm, state_code: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl bg-white dark:bg-zinc-950 border border-slate-300 dark:border-zinc-800 text-slate-900 dark:text-white text-xs font-mono shadow-2xs"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">GSTIN (Optional)</label>
                    <input
                      type="text"
                      placeholder="e.g. 33AAAAA0000A1Z5"
                      value={onboardForm.gstin}
                      onChange={(e) => setOnboardForm({ ...onboardForm, gstin: e.target.value.toUpperCase() })}
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-zinc-950 border border-slate-300 dark:border-zinc-800 text-slate-900 dark:text-white text-xs font-mono shadow-2xs"
                    />
                  </div>
                </div>

                {/* Column 2: Subscription Plan & Super Admin Credentials */}
                <div className="p-6 rounded-2xl bg-white dark:bg-zinc-900/60 border border-slate-200 dark:border-zinc-800 space-y-4 shadow-xs">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-2 border-b border-slate-200 dark:border-zinc-800 pb-3">
                    <Sparkles className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                    2. Plan Selection & Super Admin
                  </h3>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1.5">Choose Subscription Plan *</label>
                    <div className="grid grid-cols-2 gap-2">
                      {[
                        { id: 'trial', name: '7-Day Free Trial', price: '₹0' },
                        { id: 'starter', name: 'Starter (4 seats)', price: '₹2,999/mo' },
                        { id: 'growth', name: 'Growth (10 seats)', price: '₹9,999/mo' },
                        { id: 'business', name: 'Business (25 seats)', price: '₹24,999/mo' },
                      ].map(p => (
                        <div
                          key={p.id}
                          onClick={() => setOnboardForm({ ...onboardForm, plan_name: p.id })}
                          className={`p-3 rounded-xl border text-left cursor-pointer transition ${
                            onboardForm.plan_name === p.id
                              ? 'bg-purple-500/15 border-purple-500 text-purple-900 dark:text-white shadow-2xs'
                              : 'bg-slate-50 dark:bg-zinc-950 border-slate-200 dark:border-zinc-800 text-slate-700 dark:text-zinc-400 hover:border-purple-300 dark:hover:border-zinc-700'
                          }`}
                        >
                          <div className="text-xs font-bold">{p.name}</div>
                          <div className="text-[11px] text-purple-600 dark:text-purple-300 font-mono mt-0.5">{p.price}</div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">Billing Cycle</label>
                    <div className="flex gap-3">
                      {['monthly', 'yearly'].map(c => (
                        <label key={c} className="flex items-center gap-2 text-xs text-slate-700 dark:text-zinc-300 cursor-pointer">
                          <input
                            type="radio"
                            name="billing_cycle"
                            value={c}
                            checked={onboardForm.billing_cycle === c}
                            onChange={() => setOnboardForm({ ...onboardForm, billing_cycle: c })}
                            className="accent-purple-600"
                          />
                          <span className="capitalize">{c} {c === 'yearly' && '(10x price ratio)'}</span>
                        </label>
                      ))}
                    </div>
                  </div>

                  <div className="pt-2 border-t border-slate-200 dark:border-zinc-800 space-y-3">
                    <span className="text-[11px] font-bold text-slate-500 dark:text-zinc-400 uppercase tracking-wider block">Super Admin Account</span>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">Admin Full Name *</label>
                      <input
                        type="text"
                        required
                        placeholder="John Doe"
                        value={onboardForm.super_admin_name}
                        onChange={(e) => setOnboardForm({ ...onboardForm, super_admin_name: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl bg-white dark:bg-zinc-950 border border-slate-300 dark:border-zinc-800 text-slate-900 dark:text-white text-xs shadow-2xs"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">Admin Email *</label>
                        <input
                          type="email"
                          required
                          placeholder="admin@acme.com"
                          value={onboardForm.super_admin_email}
                          onChange={(e) => {
                            const em = e.target.value;
                            setOnboardForm(prev => ({
                              ...prev,
                              super_admin_email: em,
                              super_admin_username: prev.super_admin_username || em.split('@')[0]
                            }));
                          }}
                          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-zinc-950 border border-slate-300 dark:border-zinc-800 text-slate-900 dark:text-white text-xs shadow-2xs"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">Admin Username *</label>
                        <input
                          type="text"
                          required
                          placeholder="john_admin"
                          value={onboardForm.super_admin_username}
                          onChange={(e) => setOnboardForm({ ...onboardForm, super_admin_username: e.target.value })}
                          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-zinc-950 border border-slate-300 dark:border-zinc-800 text-slate-900 dark:text-white text-xs font-mono shadow-2xs"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="pt-3">
                    <button
                      type="submit"
                      disabled={onboardingSubmitting}
                      className="w-full py-3 rounded-xl text-xs font-bold bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white shadow-md shadow-purple-600/30 transition cursor-pointer flex items-center justify-center gap-2"
                    >
                      {onboardingSubmitting ? (
                        <>
                          <RefreshCw className="w-4 h-4 animate-spin" />
                          <span>Provisioning Client Tenant...</span>
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="w-4 h-4" />
                          <span>Provision Client Workspace</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </form>
            )}
          </div>
        )}

        {/* ─── TAB 3: TENANTS & PLANS MANAGEMENT ────────────────────────────────────── */}
        {activeTab === 'tenants' && (
          <div className="space-y-4">
            {/* Filter Bar */}
            <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900/60 border border-slate-200 dark:border-zinc-800 flex flex-col md:flex-row items-center justify-between gap-3 shadow-xs">
              <div className="flex items-center gap-2 w-full md:w-auto flex-1">
                <div className="relative w-full max-w-sm">
                  <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400 dark:text-zinc-400" />
                  <input
                    type="text"
                    placeholder="Search by company or slug..."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="w-full pl-9 pr-4 py-2 rounded-xl bg-white dark:bg-zinc-950 border border-slate-300 dark:border-zinc-800 text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-zinc-500 text-xs focus:outline-none focus:border-purple-500 shadow-2xs"
                  />
                </div>

                <AppSelect
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="px-3 py-2 rounded-xl bg-white dark:bg-zinc-950 border border-slate-300 dark:border-zinc-800 text-slate-800 dark:text-zinc-300 text-xs focus:outline-none shadow-2xs"
                >
                  <option value="">All Statuses</option>
                  <option value="active">Active</option>
                  <option value="trialing">Trialing</option>
                  <option value="past_due">Past Due</option>
                  <option value="suspended">Suspended</option>
                </AppSelect>

                <AppSelect
                  value={planFilter}
                  onChange={(e) => setPlanFilter(e.target.value)}
                  className="px-3 py-2 rounded-xl bg-white dark:bg-zinc-950 border border-slate-300 dark:border-zinc-800 text-slate-800 dark:text-zinc-300 text-xs focus:outline-none shadow-2xs"
                >
                  <option value="">All Plans</option>
                  <option value="trial">Trial</option>
                  <option value="starter">Starter</option>
                  <option value="growth">Growth</option>
                  <option value="business">Business</option>
                  <option value="enterprise">Enterprise</option>
                </AppSelect>
              </div>

              <button
                onClick={() => setActiveTab('onboarding')}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-purple-600 hover:bg-purple-500 text-white transition cursor-pointer shadow-sm shadow-purple-600/30 whitespace-nowrap"
              >
                <PlusCircle className="w-4 h-4" />
                <span>Onboard Tenant</span>
              </button>
            </div>

            {/* Customers Table */}
            <div className="rounded-2xl bg-white dark:bg-zinc-900/60 border border-slate-200 dark:border-zinc-800 overflow-hidden shadow-xs">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-zinc-950/80 text-slate-600 dark:text-zinc-400 border-b border-slate-200 dark:border-zinc-800">
                    <tr>
                      <th className="py-3 px-4 font-semibold">Tenant Organization</th>
                      <th className="py-3 px-4 font-semibold">Subdomain</th>
                      <th className="py-3 px-4 font-semibold">Purchased Plan</th>
                      <th className="py-3 px-4 font-semibold">Cycle & Pricing</th>
                      <th className="py-3 px-4 font-semibold">Status</th>
                      <th className="py-3 px-4 font-semibold">Usage Quotas</th>
                      <th className="py-3 px-4 font-semibold">MFA Posture</th>
                      <th className="py-3 px-4 font-semibold text-right whitespace-nowrap min-w-[280px]">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-zinc-800/60">
                    {filteredCustomers.map(c => (
                      <tr key={c.id} className="hover:bg-slate-50/80 dark:hover:bg-zinc-800/20 transition">
                        <td className="py-3 px-4">
                          <div className="font-bold text-slate-900 dark:text-white">{c.company_name}</div>
                          <div className="text-[10px] text-slate-500 dark:text-zinc-500 font-mono">{c.id.slice(0, 8)}...</div>
                          {c.super_admin_info?.is_locked && (
                            <span className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold bg-rose-500/15 text-rose-700 dark:text-red-300 border border-rose-500/30 animate-pulse">
                              <Lock className="w-2.5 h-2.5 text-rose-600 dark:text-red-400" /> Super Admin Locked
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 font-mono text-purple-700 dark:text-purple-300">
                          {c.slug}
                        </td>
                        <td className="py-3 px-4">
                          <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase border ${PLAN_COLORS[c.plan_name] || 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-zinc-800 dark:text-zinc-400'}`}>
                            {c.plan_display_name || c.plan_name || 'No Plan'}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-mono">
                          <div className="text-slate-900 dark:text-zinc-200 font-bold">{formatCurrency(c.mrr_inr || 0)}/mo</div>
                          <div className="text-[10px] text-slate-500 dark:text-zinc-400 capitalize">{c.billing_cycle || 'monthly'}</div>
                        </td>
                        <td className="py-3 px-4">
                          <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold capitalize border ${STATUS_COLORS[c.sub_status] || 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-zinc-800 dark:text-zinc-400'}`}>
                            {c.sub_status || 'Trial'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-[11px] font-mono text-slate-700 dark:text-zinc-300">
                          <div>Renewals: <span className="text-slate-900 dark:text-white font-bold">{c.active_renewals || 0}</span> / {c.max_renewals || '∞'}</div>
                          <div className="text-slate-500 dark:text-zinc-400">Seats: <span className="text-slate-900 dark:text-white font-bold">{c.total_users || 0}</span> / {c.max_users || '∞'}</div>
                        </td>
                        <td className="py-3 px-4">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-mono bg-slate-100 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-slate-700 dark:text-zinc-300">
                            <ShieldCheck className="w-3 h-3 text-purple-600 dark:text-purple-400" />
                            {c.mfa_enrolled_count || 0}/{c.total_users || 0} Enrolled
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="flex items-center justify-end gap-1.5 flex-nowrap">
                            {c.super_admin_info?.is_locked && (
                              <button
                                onClick={() => handleUnlockSuperAdmin(c)}
                                className="px-2.5 py-1 rounded-lg text-xs font-bold bg-red-600 hover:bg-red-500 text-white transition flex items-center gap-1 shadow-md shadow-red-600/30 cursor-pointer"
                                title={`Unlock Super Admin (${c.super_admin_info?.email})`}
                              >
                                <Unlock className="w-3.5 h-3.5" />
                                <span>Unlock Super Admin</span>
                              </button>
                            )}

                            <button
                              onClick={() => {
                                setActionModal({ open: true, type: 'change_plan', tenant: c });
                                setActionForm(prev => ({ ...prev, plan_name: c.plan_name || 'growth', billing_cycle: c.billing_cycle || 'monthly' }));
                              }}
                              className="px-2.5 py-1 rounded-lg text-xs bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 dark:bg-zinc-800 dark:hover:bg-zinc-700 dark:text-zinc-200 dark:border-zinc-700 transition cursor-pointer"
                              title="Change Subscription Plan"
                            >
                              Change Plan
                            </button>

                            {c.sub_status === 'suspended' ? (
                              <button
                                onClick={() => {
                                  setActionModal({ open: true, type: 'reactivate', tenant: c });
                                  setActionForm(prev => ({ ...prev, note: 'Reactivated by master console' }));
                                }}
                                className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 dark:bg-emerald-950/60 dark:hover:bg-emerald-900/80 dark:text-emerald-300 dark:border-emerald-700/50 transition cursor-pointer flex items-center gap-1 shadow-2xs"
                                title="Reactivate Client Plan"
                              >
                                <PlayCircle className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                                <span>Reactivate</span>
                              </button>
                            ) : c.sub_status !== 'cancelled' ? (
                              <>
                                <button
                                  onClick={() => {
                                    setActionModal({ open: true, type: 'suspend', tenant: c });
                                    setActionForm(prev => ({ ...prev, reason: 'Client unable to pay / Non-payment hold' }));
                                  }}
                                  className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 dark:bg-amber-950/40 dark:hover:bg-amber-900/60 dark:text-amber-300 dark:border-amber-700/40 transition cursor-pointer flex items-center gap-1 shadow-2xs"
                                  title="Stop / Suspend Plan (Non-Payment / Temporary Hold)"
                                >
                                  <PauseCircle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                                  <span>Stop Plan</span>
                                </button>

                                <button
                                  onClick={() => {
                                    setActionModal({ open: true, type: 'cancel', tenant: c });
                                    setActionForm(prev => ({ ...prev, reason: 'Client requested cancellation' }));
                                  }}
                                  className="px-2 py-1 rounded-lg text-xs font-semibold bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-300 dark:bg-rose-950/40 dark:hover:bg-rose-900/60 dark:text-rose-300 dark:border-rose-700/40 transition cursor-pointer flex items-center gap-1 shadow-2xs"
                                  title="Cancel Subscription Plan"
                                >
                                  <XCircle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                                  <span>Cancel</span>
                                </button>
                              </>
                            ) : null}

                            <button
                              onClick={() => {
                                setActionModal({ open: true, type: 'extend_trial', tenant: c });
                                setActionForm(prev => ({ ...prev, days: 7 }));
                              }}
                              className="px-2 py-1 rounded-lg text-xs bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 dark:bg-zinc-800 dark:hover:bg-zinc-700 dark:text-zinc-300 dark:border-zinc-700 transition cursor-pointer"
                              title="Extend Trial Days"
                            >
                              Extend
                            </button>

                            <button
                              onClick={() => {
                                setSelectedTenant(c);
                                setActiveTab('mfa');
                              }}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 dark:text-zinc-400 dark:hover:text-white dark:hover:bg-zinc-800 transition cursor-pointer"
                              title="Inspect MFA & Users"
                            >
                              <ShieldCheck className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                            </button>

                            {c.slug !== 'marslabtech' && (
                              <button
                                onClick={() => handleDeleteClient(c)}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:text-zinc-500 dark:hover:text-red-400 dark:hover:bg-red-950/40 transition cursor-pointer"
                                title="Permanently Remove Client"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ─── TAB 4: MFA & CLIENT SECURITY POSTURE ─────────────────────────────────── */}
        {activeTab === 'mfa' && (
          <div className="space-y-6">
            <div className="p-6 rounded-2xl bg-white dark:bg-zinc-900/60 border border-slate-200 dark:border-zinc-800 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-xs">
              <div>
                <h2 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <ShieldCheck className="w-5 h-5 text-purple-600 dark:text-purple-400" />
                  Client MFA & Security Posture
                </h2>
                <p className="text-xs text-slate-600 dark:text-zinc-400 mt-1">
                  Inspect Multi-Factor Authentication (MFA/TOTP) status, account lockouts, failed logins, and active sessions for any client organization.
                </p>
              </div>

              {/* Tenant Selector Dropdown */}
              <div className="flex items-center gap-2 w-full sm:w-auto">
                <span className="text-xs text-slate-600 dark:text-zinc-400 font-semibold">Client Tenant:</span>
                <AppSelect
                  value={selectedTenant?.id || (customers[0]?.id || '')}
                  onChange={(e) => {
                    const found = customers.find(c => c.id === e.target.value);
                    if (found) setSelectedTenant(found);
                  }}
                  className="px-3 py-2 rounded-xl bg-white dark:bg-zinc-950 border border-slate-300 dark:border-zinc-800 text-slate-900 dark:text-white text-xs font-semibold focus:outline-none focus:border-purple-500 shadow-2xs"
                >
                  {customers.map(c => (
                    <option key={c.id} value={c.id}>
                      {c.company_name} ({c.slug})
                    </option>
                  ))}
                </AppSelect>
              </div>
            </div>

            {/* Tenant Security Detail Card */}
            {selectedTenant && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="p-4 rounded-xl bg-white dark:bg-zinc-900/60 border border-slate-200 dark:border-zinc-800 shadow-xs">
                    <span className="text-[11px] font-bold text-slate-500 dark:text-zinc-400 uppercase tracking-wider">Tenant Subscription</span>
                    <div className="text-lg font-bold text-slate-900 dark:text-white mt-1 capitalize">
                      {selectedTenant.company_name}
                    </div>
                    <div className="text-xs text-purple-700 dark:text-purple-300 font-mono mt-0.5">
                      Plan: <span className="font-bold uppercase">{selectedTenant.plan_name || 'Active'}</span> ({selectedTenant.sub_status})
                    </div>
                  </div>

                  <div className="p-4 rounded-xl bg-white dark:bg-zinc-900/60 border border-slate-200 dark:border-zinc-800 shadow-xs">
                    <span className="text-[11px] font-bold text-slate-500 dark:text-zinc-400 uppercase tracking-wider">MFA Adoption Status</span>
                    <div className="text-lg font-bold text-emerald-600 dark:text-emerald-400 mt-1 flex items-center gap-1.5">
                      <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                      {tenantDetail?.users?.filter(u => u.mfa_enrolled).length || 0} of {tenantDetail?.users?.length || 0} Enrolled
                    </div>
                    <div className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                      Hardware TOTP / Authenticator App
                    </div>
                  </div>

                  <div className="p-4 rounded-xl bg-white dark:bg-zinc-900/60 border border-slate-200 dark:border-zinc-800 shadow-xs">
                    <span className="text-[11px] font-bold text-slate-500 dark:text-zinc-400 uppercase tracking-wider">Security State</span>
                    <div className="text-lg font-bold text-slate-800 dark:text-zinc-200 mt-1 flex items-center gap-1.5">
                      <Lock className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                      {tenantDetail?.users?.filter(u => u.locked_until && new Date(u.locked_until) > new Date()).length || 0} Locked Accounts
                    </div>
                    <div className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5 font-mono">
                      Strict Argon2id + Exponential Lockout
                    </div>
                  </div>
                </div>

                {/* Users MFA Table */}
                <div className="rounded-2xl bg-white dark:bg-zinc-900/60 border border-slate-200 dark:border-zinc-800 overflow-hidden shadow-xs">
                  <div className="px-5 py-3 border-b border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950/60 flex items-center justify-between">
                    <h3 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-2">
                      <Users className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                      Tenant User Accounts & MFA Status
                    </h3>
                    <div className="flex items-center gap-3">
                      <span className="text-[11px] text-slate-500 dark:text-zinc-400 font-mono">
                        {tenantDetail?.users?.length || 0} total accounts
                      </span>
                      <button
                        type="button"
                        onClick={async () => {
                          if (!(await confirmDialog({ title: 'Reset Super Admin authenticator?', message: `The Super Admin of ${selectedTenant.company_name} will scan a new QR code at their next sign-in. Remembered devices are forgotten.`, confirmText: 'Reset', tone: 'danger' }))) return;
                          try {
                            const r = await fetch(`/api/platform/customers/${selectedTenant.id}/reset-super-admin-mfa`, { method: 'POST', headers: getHeaders() });
                            const d = await r.json();
                            if (!r.ok) throw new Error(d.error || 'Failed');
                            toast.success(d.message || 'Authenticator reset.');
                            fetchPlatformData();
                          } catch (err) {
                            toast.error(err.message);
                          }
                        }}
                        className="px-2.5 py-1 rounded text-[11px] font-bold bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 border border-amber-500/40 transition cursor-pointer"
                      >
                        Reset Super Admin MFA
                      </button>
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-100 dark:bg-zinc-950 text-slate-600 dark:text-zinc-400 border-b border-slate-200 dark:border-zinc-800">
                        <tr>
                          <th className="py-3 px-4 font-semibold">User</th>
                          <th className="py-3 px-4 font-semibold">Email</th>
                          <th className="py-3 px-4 font-semibold">Role</th>
                          <th className="py-3 px-4 font-semibold">MFA (TOTP) Status</th>
                          <th className="py-3 px-4 font-semibold">Failed Logins</th>
                          <th className="py-3 px-4 font-semibold">Active Sessions</th>
                          <th className="py-3 px-4 font-semibold">Account State</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-zinc-800/60">
                        {loadingDetail ? (
                          <tr>
                            <td colSpan="7" className="py-8 text-center text-slate-500 dark:text-zinc-400">
                              <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 text-purple-600 dark:text-purple-400" />
                              Loading user security posture...
                            </td>
                          </tr>
                        ) : tenantDetail?.users && tenantDetail.users.length > 0 ? (
                          tenantDetail.users.map(u => (
                            <tr key={u.id} className="hover:bg-slate-50/80 dark:hover:bg-zinc-800/20 transition">
                              <td className="py-3 px-4 font-bold text-slate-900 dark:text-white">
                                {u.full_name || u.username}
                              </td>
                              <td className="py-3 px-4 font-mono text-slate-600 dark:text-zinc-300">
                                {u.email}
                              </td>
                              <td className="py-3 px-4">
                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${
                                  u.role === 'super_admin' ? 'bg-purple-500/15 text-purple-700 dark:text-purple-300 border-purple-500/30' :
                                  u.role === 'dept_admin' ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30' :
                                  'bg-slate-100 text-slate-700 border-slate-300 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700'
                                }`}>
                                  {u.role}
                                </span>
                              </td>
                              <td className="py-3 px-4">
                                {u.mfa_enrolled ? (
                                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30">
                                    <ShieldCheck className="w-3.5 h-3.5" />
                                    <span>Enrolled (Active)</span>
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-400 border border-amber-500/30">
                                    <ShieldAlert className="w-3.5 h-3.5" />
                                    <span>Unenrolled</span>
                                  </span>
                                )}
                              </td>
                              <td className="py-3 px-4 font-mono text-slate-700 dark:text-zinc-300">
                                {u.failed_login_attempts || 0}
                              </td>
                              <td className="py-3 px-4 font-mono text-slate-700 dark:text-zinc-300">
                                {u.active_sessions_count || 1}
                              </td>
                              <td className="py-3 px-4">
                                {u.locked_until && new Date(u.locked_until) > new Date() ? (
                                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-rose-500/15 text-rose-700 dark:text-red-400 border border-rose-500/30">
                                    Locked ({Math.ceil((new Date(u.locked_until) - new Date()) / 60000)}m)
                                  </span>
                                ) : (
                                  <span className="text-[11px] text-emerald-700 dark:text-emerald-400 font-semibold">
                                    Active / Normal
                                  </span>
                                )}
                              </td>
                            </tr>
                          ))
                        ) : (
                          <tr>
                            <td colSpan="7" className="py-8 text-center text-slate-500 dark:text-zinc-400">
                              No users found for this tenant.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ─── TAB 5: DEMO SANDBOXES ──────────────────────────────────────────────── */}
        {activeTab === 'demos' && (
          <div className="space-y-6">
            <div className="p-6 rounded-2xl bg-white dark:bg-zinc-900/60 border border-slate-200 dark:border-zinc-800 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-xs">
              <div>
                <h2 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <FlaskConical className={`w-5 h-5 ${theme.icon}`} />
                  Disposable Demo Workspaces (24h Sandboxes)
                </h2>
                <p className="text-xs text-slate-600 dark:text-zinc-400 mt-1">
                  The demo runs as a separate app with its own port and database, so it never touches live clients. Refresh to reseed it with fresh dummy data and new logins. It also re-seeds itself automatically every 24 hours.
                </p>
              </div>

              <button
                onClick={async () => {
                  try {
                    toast.loading('Refreshing demo environment...', { id: 'demo' });
                    const res = await fetch('/api/platform/demo/create', {
                      method: 'POST',
                      headers: getHeaders(),
                    });
                    const data = await res.json();
                    if (!res.ok) throw new Error(data.error || 'Failed to create demo');
                    toast.success(`Demo environment ready: ${data.demo?.companyName || ''}`, { id: 'demo' });
                    fetchPlatformData();
                  } catch (err) {
                    toast.error(err.message, { id: 'demo' });
                  }
                }}
                className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold ${theme.button} transition cursor-pointer`}
              >
                <PlusCircle className="w-4 h-4" />
                <span>Refresh Demo Data</span>
              </button>
            </div>

            {/* Demos Table */}
            <div className="rounded-2xl bg-white dark:bg-zinc-900/60 border border-slate-200 dark:border-zinc-800 overflow-hidden shadow-xs">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-100 dark:bg-zinc-950 text-slate-600 dark:text-zinc-400 border-b border-slate-200 dark:border-zinc-800">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Demo Workspace</th>
                    <th className="py-3 px-4 font-semibold">Slug</th>
                    <th className="py-3 px-4 font-semibold">Created</th>
                    <th className="py-3 px-4 font-semibold">Expires In</th>
                    <th className="py-3 px-4 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-zinc-800/60">
                  {demos.length > 0 ? (
                    demos.map(d => (
                      <React.Fragment key={d.id}>
                      <tr className="hover:bg-slate-50 dark:hover:bg-zinc-800/20 transition">
                        <td className="py-3 px-4 font-bold text-slate-900 dark:text-white">
                          {d.company_name}
                        </td>
                        <td className={`py-3 px-4 font-mono ${theme.text}`}>
                          {d.url ? <a href={d.url} target="_blank" rel="noreferrer" className="underline hover:opacity-80">{d.slug} ↗</a> : d.slug}
                        </td>
                        <td className="py-3 px-4 text-slate-500 dark:text-zinc-400">
                          {new Date(d.created_at).toLocaleTimeString()}
                        </td>
                        <td className="py-3 px-4 font-mono text-amber-500 dark:text-amber-400 font-semibold">
                          {Math.max(0, Math.ceil((new Date(d.expires_at) - new Date()) / 3600000))} hours remaining
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            onClick={async () => {
                              try {
                                const dr = await fetch(`/api/platform/demo/${d.id}`, { method: 'DELETE', headers: getHeaders() });
                                if (!dr.ok) throw new Error('failed');
                                toast.success('Demo environment reset with fresh data');
                                fetchPlatformData();
                              } catch (_) {
                                toast.error('Failed to purge demo');
                              }
                            }}
                            className="px-2.5 py-1 rounded text-xs bg-red-500/10 hover:bg-red-500/20 text-red-600 dark:text-red-300 border border-red-500/30 transition cursor-pointer"
                          >
                            Reset
                          </button>
                        </td>
                      </tr>
                      {Array.isArray(d.credentials) && d.credentials.length > 0 && (
                        <tr>
                          <td colSpan="5" className="px-4 pb-3 pt-0">
                            <div className="grid sm:grid-cols-2 gap-2">
                              {d.credentials.map(c => (
                                <div key={c.email} className="rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-100/90 dark:bg-black/40 px-3 py-2 font-mono text-[11px] text-slate-700 dark:text-zinc-300">
                                  <span className={`${theme.text} font-semibold`}>{c.role}</span><br />
                                  {c.email}<br />
                                  <span className="text-amber-600 dark:text-amber-400 font-medium">{c.password}</span>
                                </div>
                              ))}
                            </div>
                          </td>
                        </tr>
                      )}
                      </React.Fragment>
                    ))
                  ) : (
                    <tr>
                      <td colSpan="5" className="py-8 text-center text-slate-500 dark:text-zinc-400">
                        The demo environment is not running. Start it with `npm run start:demo`, then press Sync.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ─── TAB 6: PLATFORM AUDIT LOG ───────────────────────────────────────────── */}
        {activeTab === 'audit' && (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900/60 border border-slate-200 dark:border-zinc-800 shadow-xs">
              <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <ScrollText className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                Platform Master Audit Log
              </h2>
              <p className="text-xs text-slate-600 dark:text-zinc-400 mt-0.5">
                Immutable, append-only record of all platform-level operations, onboarding events, and administrative mutations.
              </p>
            </div>

            <div className="rounded-2xl bg-white dark:bg-zinc-900/60 border border-slate-200 dark:border-zinc-800 overflow-hidden shadow-xs">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-100 dark:bg-zinc-950 text-slate-600 dark:text-zinc-400 border-b border-slate-200 dark:border-zinc-800">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Timestamp</th>
                    <th className="py-3 px-4 font-semibold">Operator</th>
                    <th className="py-3 px-4 font-semibold">Action</th>
                    <th className="py-3 px-4 font-semibold">Target</th>
                    <th className="py-3 px-4 font-semibold">IP Address</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-zinc-800/60 font-mono">
                  {auditLogs.length > 0 ? (
                    auditLogs.map((l, idx) => (
                      <tr key={idx} className="hover:bg-slate-50/80 dark:hover:bg-zinc-800/20 transition">
                        <td className="py-2.5 px-4 text-slate-600 dark:text-zinc-400">
                          {new Date(l.created_at).toLocaleString()}
                        </td>
                        <td className="py-2.5 px-4 text-purple-700 dark:text-purple-300">
                          {l.admin_email}
                        </td>
                        <td className="py-2.5 px-4">
                          <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-zinc-800 text-slate-800 dark:text-zinc-200 text-[11px] font-bold border border-slate-200 dark:border-zinc-700">
                            {l.action}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 text-slate-700 dark:text-zinc-300">
                          {l.target_type}: {l.target_id?.slice(0, 8)}...
                        </td>
                        <td className="py-2.5 px-4 text-slate-500 dark:text-zinc-400 text-[11px]">
                          {l.ip_address || '127.0.0.1'}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan="5" className="py-8 text-center text-slate-500 dark:text-zinc-400">
                        No audit events recorded yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ─── TAB: MASTER CONSOLE SETTINGS & SECURITY ─── */}
        {activeTab === 'settings' && (
          <MasterSettings />
        )}

        {/* ─── ACTION MODAL (Change Plan / Extend Trial / Suspend / Cancel / Reactivate) ─ */}
        {actionModal.open && (
          <div className="fixed inset-0 z-50 bg-slate-950/60 dark:bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 p-6 space-y-4 shadow-2xl">
              <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-zinc-800">
                <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  {actionModal.type === 'change_plan' && <Sparkles className="w-5 h-5 text-purple-600 dark:text-purple-400" />}
                  {actionModal.type === 'extend_trial' && <Clock className="w-5 h-5 text-blue-600 dark:text-blue-400" />}
                  {actionModal.type === 'suspend' && <PauseCircle className="w-5 h-5 text-amber-600 dark:text-amber-400" />}
                  {actionModal.type === 'cancel' && <XCircle className="w-5 h-5 text-rose-600 dark:text-rose-400" />}
                  {actionModal.type === 'reactivate' && <PlayCircle className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />}
                  {actionModal.type === 'add_note' && <ScrollText className="w-5 h-5 text-purple-600 dark:text-purple-400" />}

                  {actionModal.type === 'change_plan' && 'Change Subscription Plan'}
                  {actionModal.type === 'extend_trial' && 'Extend Trial Duration'}
                  {actionModal.type === 'suspend' && 'Stop / Suspend Client Plan'}
                  {actionModal.type === 'cancel' && 'Cancel Client Subscription'}
                  {actionModal.type === 'reactivate' && 'Reactivate Client Plan'}
                  {actionModal.type === 'add_note' && 'Add Operator Note'}
                </h3>
                <button
                  onClick={() => setActionModal({ open: false, type: '', tenant: null })}
                  className="p-1 rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-100 dark:text-zinc-400 dark:hover:text-white dark:hover:bg-zinc-800 transition cursor-pointer"
                >
                  ✕
                </button>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-zinc-900/60 border border-slate-200 dark:border-zinc-800/80 flex items-center justify-between text-xs">
                <div>
                  <span className="text-slate-500 dark:text-zinc-400">Target Organization: </span>
                  <span className="font-bold text-slate-900 dark:text-white">{actionModal.tenant?.company_name}</span>
                </div>
                <span className="font-mono text-slate-500 dark:text-zinc-400 text-[11px]">{actionModal.tenant?.slug}.rmt.app</span>
              </div>

              {actionModal.type === 'change_plan' && (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">Target Plan</label>
                    <AppSelect
                      value={actionForm.plan_name}
                      onChange={(e) => setActionForm({ ...actionForm, plan_name: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-zinc-900 border border-slate-300 dark:border-zinc-800 text-slate-900 dark:text-white text-xs shadow-2xs"
                    >
                      <option value="trial">Trial (Free)</option>
                      <option value="starter">Starter (₹2,999/mo)</option>
                      <option value="growth">Growth (₹9,999/mo)</option>
                      <option value="business">Business (₹24,999/mo)</option>
                      <option value="enterprise">Enterprise (Custom)</option>
                    </AppSelect>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">Billing Cycle</label>
                    <AppSelect
                      value={actionForm.billing_cycle}
                      onChange={(e) => setActionForm({ ...actionForm, billing_cycle: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-zinc-900 border border-slate-300 dark:border-zinc-800 text-slate-900 dark:text-white text-xs shadow-2xs"
                    >
                      <option value="monthly">Monthly</option>
                      <option value="yearly">Yearly (10x ratio)</option>
                    </AppSelect>
                  </div>
                </div>
              )}

              {actionModal.type === 'extend_trial' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">Extension Days</label>
                  <input
                    type="number"
                    min="1"
                    max="90"
                    value={actionForm.days}
                    onChange={(e) => setActionForm({ ...actionForm, days: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-zinc-900 border border-slate-300 dark:border-zinc-800 text-slate-900 dark:text-white text-xs font-mono shadow-2xs"
                  />
                  <span className="text-[10px] text-slate-500 dark:text-zinc-400 mt-1 block">Trial will be extended by this number of calendar days.</span>
                </div>
              )}

              {actionModal.type === 'suspend' && (
                <div className="space-y-3">
                  <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-300 text-xs leading-relaxed">
                    ⚠️ <strong>Stop / Suspend Plan:</strong> Use this option when the client is unable to pay or payment has failed. The client's operations will be paused and team members will only be able to view the billing/upgrade page to settle their invoices.
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1.5">Common Reason Presets</label>
                    <div className="flex flex-wrap gap-1.5 mb-2">
                      {[
                        'Client unable to pay / Non-payment hold',
                        'Invoice overdue past grace period',
                        'Client requested temporary pause',
                        'Administrative hold'
                      ].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setActionForm({ ...actionForm, reason: preset })}
                          className={`px-2 py-1 rounded-lg text-[11px] border transition cursor-pointer ${
                            actionForm.reason === preset
                              ? 'bg-amber-500/20 text-amber-800 dark:text-amber-300 border-amber-500/50'
                              : 'bg-slate-100 dark:bg-zinc-900 text-slate-700 dark:text-zinc-400 border-slate-200 dark:border-zinc-800 hover:text-slate-900 dark:hover:text-zinc-200'
                          }`}
                        >
                          {preset}
                        </button>
                      ))}
                    </div>

                    <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">Detailed Reason or Note</label>
                    <textarea
                      rows="3"
                      placeholder="e.g. Non-payment of invoice #INV-2026-004. Client notified."
                      value={actionForm.reason}
                      onChange={(e) => setActionForm({ ...actionForm, reason: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-zinc-900 border border-slate-300 dark:border-zinc-800 text-slate-900 dark:text-white text-xs shadow-2xs"
                    />
                  </div>
                </div>
              )}

              {actionModal.type === 'cancel' && (
                <div className="space-y-3">
                  <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-800 dark:text-rose-300 text-xs leading-relaxed">
                    🛑 <strong>Cancel Subscription Plan:</strong> This terminates the client's current plan and sets their subscription status to <strong>Cancelled</strong>. Their team will no longer have access to active workspace capabilities.
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1.5">Cancellation Reason Presets</label>
                    <div className="flex flex-wrap gap-1.5 mb-2">
                      {[
                        'Client unable to pay / Budget constraints',
                        'Client requested cancellation',
                        'Switching to alternative system',
                        'Contract terminated'
                      ].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setActionForm({ ...actionForm, reason: preset })}
                          className={`px-2 py-1 rounded-lg text-[11px] border transition cursor-pointer ${
                            actionForm.reason === preset
                              ? 'bg-rose-500/20 text-rose-800 dark:text-rose-300 border-rose-500/50'
                              : 'bg-slate-100 dark:bg-zinc-900 text-slate-700 dark:text-zinc-400 border-slate-200 dark:border-zinc-800 hover:text-slate-900 dark:hover:text-zinc-200'
                          }`}
                        >
                          {preset}
                        </button>
                      ))}
                    </div>

                    <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">Cancellation Reason / Notes</label>
                    <textarea
                      rows="3"
                      placeholder="e.g. Client confirmed cancellation due to company restructuring."
                      value={actionForm.reason}
                      onChange={(e) => setActionForm({ ...actionForm, reason: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-zinc-900 border border-slate-300 dark:border-zinc-800 text-slate-900 dark:text-white text-xs shadow-2xs"
                    />
                  </div>
                </div>
              )}

              {actionModal.type === 'reactivate' && (
                <div className="space-y-3">
                  <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-800 dark:text-emerald-300 text-xs leading-relaxed">
                    ✅ <strong>Reactivate Plan:</strong> Restores full active workspace capabilities for this organization. Team members can immediately resume normal operations.
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">Reactivation Note (Optional)</label>
                    <textarea
                      rows="3"
                      placeholder="e.g. Payment cleared via offline transfer. Account unblocked."
                      value={actionForm.note}
                      onChange={(e) => setActionForm({ ...actionForm, note: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-zinc-900 border border-slate-300 dark:border-zinc-800 text-slate-900 dark:text-white text-xs shadow-2xs"
                    />
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-3 pt-3 border-t border-slate-200 dark:border-zinc-800">
                <button
                  type="button"
                  onClick={() => setActionModal({ open: false, type: '', tenant: null })}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 dark:bg-zinc-900 dark:hover:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700 transition cursor-pointer"
                >
                  Dismiss
                </button>
                <button
                  type="button"
                  disabled={submittingAction}
                  onClick={handleExecuteAction}
                  className={`px-4 py-2 rounded-xl text-xs font-bold text-white transition cursor-pointer shadow-md ${
                    actionModal.type === 'suspend'
                      ? 'bg-amber-600 hover:bg-amber-500 shadow-amber-600/30'
                      : actionModal.type === 'cancel'
                      ? 'bg-rose-600 hover:bg-rose-500 shadow-rose-600/30'
                      : actionModal.type === 'reactivate'
                      ? 'bg-emerald-600 hover:bg-emerald-500 shadow-emerald-600/30'
                      : 'bg-purple-600 hover:bg-purple-500 shadow-purple-600/30'
                  }`}
                >
                  {submittingAction
                    ? 'Processing...'
                    : actionModal.type === 'suspend'
                    ? 'Stop & Suspend Plan'
                    : actionModal.type === 'cancel'
                    ? 'Cancel Client Plan'
                    : actionModal.type === 'reactivate'
                    ? 'Reactivate Plan'
                    : 'Confirm Action'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Plan Request Action Modal (Reject Reason) */}
        {planRequestActionModal.open && planRequestActionModal.request && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 dark:bg-black/60 backdrop-blur-xs animate-fade-in">
            <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-3xl p-6 max-w-md w-full shadow-2xl space-y-5">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <X className="w-5 h-5 text-rose-600 dark:text-rose-400" />
                  Reject Plan Change Request
                </h3>
                <button
                  onClick={() => setPlanRequestActionModal({ open: false, type: '', request: null })}
                  className="p-1 rounded-full hover:bg-slate-100 dark:hover:bg-zinc-800 text-slate-400 dark:text-zinc-400"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="text-xs text-slate-700 dark:text-zinc-300">
                You are rejecting the <strong>{planRequestActionModal.request.request_type}</strong> request to <strong>{planRequestActionModal.request.target_plan_display_name}</strong> for <strong>{planRequestActionModal.request.company_name}</strong>.
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1.5">
                  Reason for Rejection
                </label>
                <textarea
                  rows="3"
                  placeholder="e.g., Target plan limits do not accommodate current active renewals; please contact enterprise sales."
                  value={planRequestRejectReason}
                  onChange={(e) => setPlanRequestRejectReason(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-zinc-950 border border-slate-300 dark:border-zinc-800 text-slate-900 dark:text-white text-xs resize-none focus:outline-none focus:border-rose-500 shadow-2xs"
                />
              </div>

              <div className="flex justify-end gap-3 pt-3 border-t border-slate-200 dark:border-zinc-800">
                <button
                  type="button"
                  onClick={() => setPlanRequestActionModal({ open: false, type: '', request: null })}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 dark:bg-zinc-800 dark:hover:bg-zinc-700 dark:text-zinc-300 dark:border-zinc-700 transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={processingPlanRequest}
                  onClick={handleRejectPlanRequest}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-500 text-white transition cursor-pointer shadow-md shadow-rose-600/30"
                >
                  {processingPlanRequest ? 'Rejecting...' : 'Confirm Rejection'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </MasterLayout>
  );
}

export default function MasterDashboard({ initialTab }) {
  return (
    <MasterThemeProvider>
      <MasterDashboardInner initialTab={initialTab} />
    </MasterThemeProvider>
  );
}

