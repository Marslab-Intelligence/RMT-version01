import React, { useState, useEffect, useCallback } from 'react';
import AppSelect from '../components/AppSelect';
import { useAuth } from '../context/AuthContext';
import toast from 'react-hot-toast';
import {
  CreditCard,
  ShieldCheck,
  Zap,
  Clock,
  CheckCircle2,
  AlertTriangle,
  FileText,
  Download,
  RefreshCw,
  ExternalLink,
  ChevronRight,
  Sparkles,
  ArrowUpRight,
  ArrowDownRight,
  Sliders,
  Calendar,
  Layers,
  Building2,
  Users,
  Check,
  X,
  HelpCircle,
  Eye,
  Printer,
  PauseCircle,
  XCircle,
  Crown
} from 'lucide-react';

export default function Billing() {
  const { user, token } = useAuth();
  const [loading, setLoading] = useState(true);
  const [subscription, setSubscription] = useState(null);
  const [usage, setUsage] = useState(null);
  const [plans, setPlans] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [invoicesTotal, setInvoicesTotal] = useState(0);
  const [billingCycle, setBillingCycle] = useState('monthly'); // 'monthly' | 'yearly'

  // Modals & Action States
  const [selectedInvoice, setSelectedInvoice] = useState(null);
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);
  const [targetUpgradePlan, setTargetUpgradePlan] = useState(null);
  const [prorationData, setProrationData] = useState(null);
  const [prorationLoading, setProrationLoading] = useState(false);
  const [upgrading, setUpgrading] = useState(false);

  const [showDowngradeModal, setShowDowngradeModal] = useState(false);
  const [targetDowngradePlan, setTargetDowngradePlan] = useState(null);
  const [downgrading, setDowngrading] = useState(false);

  // Master Console Plan Change Request States
  const [planChangeRequest, setPlanChangeRequest] = useState(null);
  const [changeReason, setChangeReason] = useState('');
  const [cancellingRequest, setCancellingRequest] = useState(false);

  const [showCardModal, setShowCardModal] = useState(false);
  const [cardForm, setCardForm] = useState({ network: 'Visa', last_four: '4242' });
  const [savingCard, setSavingCard] = useState(false);

  const [togglingAutoRenew, setTogglingAutoRenew] = useState(false);
  const [simulatingPayment, setSimulatingPayment] = useState(false);

  // Stop / Cancel Plan Modal States
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [cancelOption, setCancelOption] = useState('end_of_period'); // 'end_of_period' | 'immediate'
  const [cancelReason, setCancelReason] = useState('Unable to pay / Budget constraints');
  const [cancellingSub, setCancellingSub] = useState(false);

  // Fetch all billing data
  const fetchData = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const [subRes, usageRes, plansRes, invRes, reqRes] = await Promise.all([
        fetch('/api/billing/subscription', { headers: { Authorization: `Bearer ${token}` } }),
        fetch('/api/billing/usage', { headers: { Authorization: `Bearer ${token}` } }),
        fetch('/api/billing/plans'),
        fetch('/api/billing/invoices?limit=20', { headers: { Authorization: `Bearer ${token}` } }),
        fetch('/api/billing/plan-change-request', { headers: { Authorization: `Bearer ${token}` } }),
      ]);

      if (subRes.ok) {
        const subData = await subRes.json();
        setSubscription(subData);
        if (subData.billing_cycle) setBillingCycle(subData.billing_cycle);
      }
      if (usageRes.ok) setUsage(await usageRes.json());
      if (plansRes.ok) setPlans(await plansRes.json());
      if (invRes.ok) {
        const invData = await invRes.json();
        setInvoices(invData.invoices || []);
        setInvoicesTotal(invData.total || 0);
      }
      if (reqRes?.ok) {
        const reqData = await reqRes.json();
        setPlanChangeRequest(reqData.request || null);
      }
    } catch (err) {
      console.error('Failed to fetch billing data:', err);
      toast.error('Failed to load billing information.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Handle Auto-Renew Toggle
  const handleToggleAutoRenew = async () => {
    if (!subscription || togglingAutoRenew) return;
    setTogglingAutoRenew(true);
    const newValue = !subscription.auto_renew;
    try {
      const res = await fetch('/api/billing/subscription/toggle-auto-renew', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ auto_renew: newValue }),
      });
      if (res.ok) {
        setSubscription(prev => ({ ...prev, auto_renew: newValue }));
        toast.success(`Auto-renew ${newValue ? 'enabled' : 'disabled'}.`);
      } else {
        toast.error('Failed to toggle auto-renew.');
      }
    } catch (err) {
      toast.error('Network error toggling auto-renew.');
    } finally {
      setTogglingAutoRenew(false);
    }
  };

  // Handle Stop / Cancel Subscription
  const handleCancelSubscription = async () => {
    setCancellingSub(true);
    try {
      const res = await fetch('/api/billing/cancel-subscription', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          reason: cancelReason,
          immediate: cancelOption === 'immediate',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Failed to update subscription');
        return;
      }
      toast.success(data.message || 'Subscription updated');
      setShowCancelModal(false);
      fetchData();
    } catch (err) {
      toast.error('Network error processing cancellation.');
    } finally {
      setCancellingSub(false);
    }
  };

  // Open Upgrade Modal and fetch Proration Preview
  const handleOpenUpgrade = async (plan) => {
    setTargetUpgradePlan(plan);
    setChangeReason('');
    setShowUpgradeModal(true);
    setProrationLoading(true);
    setProrationData(null);
    try {
      const res = await fetch(`/api/billing/proration-preview?plan=${plan.name}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setProrationData(data);
      } else {
        toast.error('Failed to calculate proration preview.');
      }
    } catch (err) {
      console.error(err);
    } finally {
      setProrationLoading(false);
    }
  };

  // Submit Plan Upgrade Request (raises concern in Master Console)
  const handleConfirmUpgrade = async () => {
    if (!targetUpgradePlan || upgrading) return;
    setUpgrading(true);
    try {
      const res = await fetch('/api/billing/request-change', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          planName: targetUpgradePlan.name,
          billingCycle,
          reason: changeReason,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        toast.success(data.message || `Upgrade request submitted to Master Console!`);
        setShowUpgradeModal(false);
        setChangeReason('');
        fetchData();
      } else {
        toast.error(data.error || 'Failed to submit upgrade request.');
      }
    } catch (err) {
      toast.error('Network error during upgrade request.');
    } finally {
      setUpgrading(false);
    }
  };

  // Open Downgrade Modal
  const handleOpenDowngrade = (plan) => {
    setTargetDowngradePlan(plan);
    setChangeReason('');
    setShowDowngradeModal(true);
  };

  // Submit Plan Downgrade Request (raises concern in Master Console)
  const handleConfirmDowngrade = async () => {
    if (!targetDowngradePlan || downgrading) return;
    setDowngrading(true);
    try {
      const res = await fetch('/api/billing/request-change', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          planName: targetDowngradePlan.name,
          billingCycle,
          reason: changeReason,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        toast.success(data.message || `Downgrade request submitted to Master Console!`);
        setShowDowngradeModal(false);
        setChangeReason('');
        fetchData();
      } else {
        if (data.violations && data.violations.length > 0) {
          toast.error(data.violations[0].message, { duration: 6000 });
        } else {
          toast.error(data.error || 'Failed to submit downgrade request.');
        }
      }
    } catch (err) {
      toast.error('Network error during downgrade request.');
    } finally {
      setDowngrading(false);
    }
  };

  // Cancel Pending Plan Request
  const handleCancelPlanRequest = async () => {
    if (cancellingRequest) return;
    setCancellingRequest(true);
    try {
      const res = await fetch('/api/billing/cancel-plan-request', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (res.ok) {
        toast.success('Plan change request withdrawn.');
        fetchData();
      } else {
        toast.error(data.error || 'Failed to cancel plan request.');
      }
    } catch (err) {
      toast.error('Network error.');
    } finally {
      setCancellingRequest(false);
    }
  };

  // Cancel Scheduled Downgrade
  const handleCancelDowngrade = async () => {
    try {
      const res = await fetch('/api/billing/cancel-downgrade', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        toast.success('Scheduled downgrade cancelled.');
        fetchData();
      } else {
        toast.error('Failed to cancel downgrade.');
      }
    } catch (err) {
      toast.error('Network error.');
    }
  };

  // Update Masked Card Details
  const handleSaveCard = async (e) => {
    e.preventDefault();
    if (!cardForm.last_four || cardForm.last_four.length !== 4) {
      toast.error('Please enter the last 4 digits of your card.');
      return;
    }
    setSavingCard(true);
    try {
      const res = await fetch('/api/billing/payment-method', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          payment_network: cardForm.network,
          last_four: cardForm.last_four,
        }),
      });
      if (res.ok) {
        toast.success('Payment method updated.');
        setShowCardModal(false);
        fetchData();
      } else {
        toast.error('Failed to update payment method.');
      }
    } catch (err) {
      toast.error('Network error.');
    } finally {
      setSavingCard(false);
    }
  };

  // Simulate Test Payment
  const handleSimulatePayment = async () => {
    if (simulatingPayment) return;
    setSimulatingPayment(true);
    try {
      const res = await fetch('/api/billing/test-payment', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          planName: subscription?.plan_name || 'starter',
          billingCycle,
          simulateResult: 'success',
        }),
      });
      const data = await res.json();
      if (res.ok) {
        toast.success(`Simulated payment complete! Generated invoice ${data.invoice?.invoice_number}`);
        fetchData();
      } else {
        toast.error(data.error || 'Simulation failed.');
      }
    } catch (err) {
      toast.error('Network error during test simulation.');
    } finally {
      setSimulatingPayment(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-[70vh] flex flex-col items-center justify-center gap-3">
        <RefreshCw className="w-8 h-8 animate-spin text-brand-500" />
        <p className="text-sm font-medium text-surface-400">Loading subscription and billing data...</p>
      </div>
    );
  }

  const currentPlanName = subscription?.plan_name || 'trial';
  const isTrial = currentPlanName === 'trial' || subscription?.status === 'trialing';

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-8 animate-fade-in">
      {/* ── Page Header ─────────────────────────────────────────── */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-surface-200/60 dark:border-surface-800/60 pb-6">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold text-surface-900 dark:text-surface-50 tracking-tight">
              Subscriptions & Billing
            </h1>
            <span
              className={`px-3 py-1 rounded-full text-xs font-semibold uppercase tracking-wider ${
                subscription?.status === 'active'
                  ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20'
                  : subscription?.status === 'trialing'
                  ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20'
                  : 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20'
              }`}
            >
              {subscription?.status || 'Active'}
            </span>
          </div>
          <p className="text-sm text-surface-500 dark:text-surface-400 mt-1">
            Manage your MarsLab RMT platform subscription, quotas, payment methods, and GST tax invoices.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={handleSimulatePayment}
            disabled={simulatingPayment}
            className="flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-700 dark:text-surface-200 border border-surface-200 dark:border-surface-700 transition-all shadow-sm"
            title="Simulate Razorpay payment cycle in test sandbox mode"
          >
            <Zap className={`w-3.5 h-3.5 text-amber-500 ${simulatingPayment ? 'animate-spin' : ''}`} />
            {simulatingPayment ? 'Processing...' : 'Simulate Test Payment'}
          </button>
          <button
            onClick={fetchData}
            className="p-2 rounded-xl bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-600 dark:text-surface-300 transition-all"
            title="Refresh billing data"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* ── Pending Plan Change Request Banner ───────────────────── */}
      {planChangeRequest?.status === 'pending' && (
        <div className="bg-amber-500/10 border border-amber-500/30 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Clock className="w-5 h-5 text-amber-500 flex-shrink-0 animate-pulse" />
            <div>
              <div className="flex items-center gap-2">
                <p className="text-sm font-bold text-amber-800 dark:text-amber-200">
                  Plan {planChangeRequest.request_type === 'upgrade' ? 'Upgrade' : 'Downgrade'} Request Pending Approval
                </p>
                <span className="px-2 py-0.2 rounded-full text-[10px] font-bold uppercase tracking-wider bg-amber-500 text-white">
                  Master Review
                </span>
              </div>
              <p className="text-xs text-amber-700 dark:text-amber-300 mt-0.5">
                Concern raised in Master Console to switch to <strong>{planChangeRequest.target_plan_display_name}</strong> ({planChangeRequest.billing_cycle}). Once approved, the new plan will start automatically after your current plan completes on{' '}
                <strong>
                  {planChangeRequest.effective_date
                    ? new Date(planChangeRequest.effective_date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
                    : 'cycle completion'}
                </strong>.
              </p>
            </div>
          </div>
          <button
            onClick={handleCancelPlanRequest}
            disabled={cancellingRequest}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-surface-200 dark:bg-surface-800 hover:bg-surface-300 dark:hover:bg-surface-700 text-surface-800 dark:text-surface-200 border border-surface-300 dark:border-surface-700 transition-all shadow-sm self-start sm:self-auto"
          >
            {cancellingRequest ? 'Withdrawing...' : 'Withdraw Request'}
          </button>
        </div>
      )}

      {/* ── Scheduled Downgrade / Plan Change Notice Banner ─────────────── */}
      {subscription?.scheduled_plan_name && (
        <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-500 flex-shrink-0" />
            <div>
              <div className="flex items-center gap-2">
                <p className="text-sm font-semibold text-emerald-800 dark:text-emerald-200">
                  Scheduled Plan Change to {subscription.scheduled_plan_display_name || subscription.scheduled_plan_name.toUpperCase()}
                </p>
                <span className="px-2 py-0.2 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-500 text-white">
                  Approved
                </span>
              </div>
              <p className="text-xs text-emerald-700 dark:text-emerald-300 mt-0.5">
                Approved by Master Console. Your new plan will automatically start after your current plan completes on{' '}
                <strong>
                  {new Date(subscription.downgrade_effective_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                </strong>.
              </p>
            </div>
          </div>
          <button
            onClick={handleCancelDowngrade}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white transition-all shadow-sm self-start sm:self-auto"
          >
            Cancel Change
          </button>
        </div>
      )}

      {/* ── Top Overview Grid ───────────────────────────────────── */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* Card 1: Current Plan */}
        <div className="bg-white/70 dark:bg-surface-900/70 backdrop-blur-md rounded-2xl p-6 border border-surface-200/80 dark:border-surface-800/80 shadow-sm relative overflow-hidden">
          <div className="absolute top-0 right-0 p-4 opacity-10">
            <Zap className="w-24 h-24 text-brand-500" />
          </div>
          <div className="flex items-center justify-between mb-4">
            <span className="text-xs font-bold text-surface-400 uppercase tracking-wider">Active Tier</span>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-brand-500/10 text-brand-600 dark:text-brand-400 capitalize">
              {subscription?.billing_cycle || 'monthly'}
            </span>
          </div>
          <div className="text-2xl font-extrabold text-surface-900 dark:text-surface-50 tracking-tight capitalize">
            {subscription?.display_name || subscription?.plan_name || 'Trial'}
          </div>
          <div className="text-xs text-surface-500 dark:text-surface-400 mt-1">
            {isTrial ? (
              <span>Trial period active</span>
            ) : (
              <span>
                ₹{Number(subscription?.billing_cycle === 'yearly' ? subscription?.price_yearly : subscription?.price_monthly).toLocaleString('en-IN')}{' '}
                / {subscription?.billing_cycle === 'yearly' ? 'year' : 'month'} + 18% GST
              </span>
            )}
          </div>

          <div className="mt-6 pt-4 border-t border-surface-200/60 dark:border-surface-800/60 flex items-center justify-between text-xs">
            <span className="text-surface-500 dark:text-surface-400">Next Renewal:</span>
            <span className="font-semibold text-surface-800 dark:text-surface-200">
              {subscription?.current_period_end
                ? new Date(subscription.current_period_end).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
                : 'N/A'}
            </span>
          </div>
        </div>

        {/* Card 2: Payment Method & Auto-Renew */}
        <div className="bg-white/70 dark:bg-surface-900/70 backdrop-blur-md rounded-2xl p-6 border border-surface-200/80 dark:border-surface-800/80 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <span className="text-xs font-bold text-surface-400 uppercase tracking-wider">Payment Method</span>
            <button
              onClick={() => setShowCardModal(true)}
              className="text-xs font-semibold text-brand-600 dark:text-brand-400 hover:underline"
            >
              Update
            </button>
          </div>

          <div className="flex items-center gap-3 mt-1">
            <div className="w-12 h-8 rounded-lg bg-surface-100 dark:bg-surface-800 border border-surface-200 dark:border-surface-700 flex items-center justify-center font-bold text-xs text-surface-700 dark:text-surface-300">
              {subscription?.payment_network || 'Card'}
            </div>
            <div>
              <div className="text-sm font-semibold text-surface-800 dark:text-surface-200 font-mono">
                •••• •••• •••• {subscription?.last_four || '4242'}
              </div>
              <div className="text-[11px] text-surface-400">Razorpay Subscriptions (Zero-CVV Stored)</div>
            </div>
          </div>

          <div className="mt-6 pt-4 border-t border-surface-200/60 dark:border-surface-800/60 flex items-center justify-between">
            <div className="text-xs text-surface-500 dark:text-surface-400">
              <span className="font-medium text-surface-700 dark:text-surface-300">Auto-Renew:</span>
              <span className="ml-1 text-[11px] text-surface-400">
                {subscription?.auto_renew ? 'Automatic charge' : 'Manual invoice'}
              </span>
            </div>
            <button
              onClick={handleToggleAutoRenew}
              disabled={togglingAutoRenew}
              className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none ${
                subscription?.auto_renew ? 'bg-brand-500' : 'bg-surface-300 dark:bg-surface-700'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                  subscription?.auto_renew ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          <div className="mt-3 pt-3 border-t border-surface-200/40 dark:border-surface-800/40 flex items-center justify-between text-xs">
            <span className="text-surface-400 text-[11px]">Need to pause or cancel?</span>
            <button
              type="button"
              onClick={() => setShowCancelModal(true)}
              className="font-medium text-rose-500 hover:text-rose-600 dark:text-rose-400 hover:underline flex items-center gap-1 cursor-pointer transition text-xs"
            >
              <XCircle className="w-3.5 h-3.5" />
              Stop / Cancel Plan
            </button>
          </div>
        </div>

        {/* Card 3: GST Compliance Details */}
        <div className="bg-white/70 dark:bg-surface-900/70 backdrop-blur-md rounded-2xl p-6 border border-surface-200/80 dark:border-surface-800/80 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <span className="text-xs font-bold text-surface-400 uppercase tracking-wider">GST Compliance</span>
            <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
              SAC 998314
            </span>
          </div>

          <div className="space-y-2 text-xs">
            <div className="flex justify-between">
              <span className="text-surface-400">Supplier:</span>
              <span className="font-semibold text-surface-800 dark:text-surface-200 truncate max-w-[180px]">
                MarsLab Technologies
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-surface-400">MarsLab GSTIN:</span>
              <span className="font-mono text-surface-700 dark:text-surface-300">29AABCU9603R1ZM</span>
            </div>
            <div className="flex justify-between">
              <span className="text-surface-400">Customer GSTIN:</span>
              <span className="font-mono text-surface-700 dark:text-surface-300">
                {user?.gstin || 'Registered on Account'}
              </span>
            </div>
          </div>

          <div className="mt-6 pt-4 border-t border-surface-200/60 dark:border-surface-800/60 flex items-center justify-between text-xs">
            <span className="text-surface-500 dark:text-surface-400">Tax Breakdown:</span>
            <span className="font-medium text-surface-700 dark:text-surface-300">
              18% GST (CGST+SGST or IGST)
            </span>
          </div>
        </div>
      </div>

      {/* ── Usage Meter ─────────────────────────────────────────── */}
      {usage && (
        <div className="bg-white/70 dark:bg-surface-900/70 backdrop-blur-md rounded-2xl p-6 border border-surface-200/80 dark:border-surface-800/80 shadow-sm">
          <div className="flex items-center justify-between mb-6">
            <div>
              <h2 className="text-base font-bold text-surface-900 dark:text-surface-50">Current Plan Usage Quotas</h2>
              <p className="text-xs text-surface-500 dark:text-surface-400 mt-0.5">
                Real-time usage counters enforced with atomic database row-locks.
              </p>
            </div>
            <span className="text-xs font-medium text-surface-400">
              Plan: <strong className="text-surface-700 dark:text-surface-200 uppercase">{usage.plan?.displayName}</strong>
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {/* Renewals Meter */}
            <div className="p-4 rounded-xl bg-surface-50/80 dark:bg-surface-800/40 border border-surface-200/60 dark:border-surface-800/60">
              <div className="flex justify-between text-xs mb-2">
                <span className="font-semibold text-surface-700 dark:text-surface-300 flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-brand-500" /> Active Renewals
                </span>
                <span className="font-mono text-surface-600 dark:text-surface-400">
                  {usage.resources.renewals.used} / {usage.resources.renewals.unlimited ? '∞' : usage.resources.renewals.limit}
                </span>
              </div>
              <div className="w-full bg-surface-200 dark:bg-surface-700 h-2 rounded-full overflow-hidden">
                <div
                  className={`h-full transition-all duration-500 ${
                    usage.resources.renewals.pct >= 90
                      ? 'bg-rose-500'
                      : usage.resources.renewals.pct >= 70
                      ? 'bg-amber-500'
                      : 'bg-brand-500'
                  }`}
                  style={{ width: `${Math.min(100, usage.resources.renewals.pct || 0)}%` }}
                />
              </div>
              <div className="text-[11px] text-surface-400 mt-2 text-right">
                {usage.resources.renewals.unlimited ? 'Unlimited' : `${usage.resources.renewals.pct}% quota used`}
              </div>
            </div>

            {/* Users Meter */}
            <div className="p-4 rounded-xl bg-surface-50/80 dark:bg-surface-800/40 border border-surface-200/60 dark:border-surface-800/60">
              <div className="flex justify-between text-xs mb-2">
                <span className="font-semibold text-surface-700 dark:text-surface-300 flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-emerald-500" /> Active Users
                </span>
                <span className="font-mono text-surface-600 dark:text-surface-400">
                  {usage.resources.users.used} / {usage.resources.users.unlimited ? '∞' : usage.resources.users.limit}
                </span>
              </div>
              <div className="w-full bg-surface-200 dark:bg-surface-700 h-2 rounded-full overflow-hidden">
                <div
                  className={`h-full transition-all duration-500 ${
                    usage.resources.users.pct >= 90
                      ? 'bg-rose-500'
                      : usage.resources.users.pct >= 70
                      ? 'bg-amber-500'
                      : 'bg-emerald-500'
                  }`}
                  style={{ width: `${Math.min(100, usage.resources.users.pct || 0)}%` }}
                />
              </div>
              <div className="text-[11px] text-surface-400 mt-2 text-right">
                {usage.resources.users.unlimited ? 'Unlimited' : `${usage.resources.users.pct}% users filled`}
              </div>
            </div>

            {/* Departments Meter */}
            <div className="p-4 rounded-xl bg-surface-50/80 dark:bg-surface-800/40 border border-surface-200/60 dark:border-surface-800/60">
              <div className="flex justify-between text-xs mb-2">
                <span className="font-semibold text-surface-700 dark:text-surface-300 flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5 text-indigo-500" /> Departments
                </span>
                <span className="font-mono text-surface-600 dark:text-surface-400">
                  {usage.resources.departments.used} / {usage.resources.departments.unlimited ? '∞' : usage.resources.departments.limit}
                </span>
              </div>
              <div className="w-full bg-surface-200 dark:bg-surface-700 h-2 rounded-full overflow-hidden">
                <div
                  className={`h-full transition-all duration-500 ${
                    usage.resources.departments.pct >= 90
                      ? 'bg-rose-500'
                      : usage.resources.departments.pct >= 70
                      ? 'bg-amber-500'
                      : 'bg-indigo-500'
                  }`}
                  style={{ width: `${Math.min(100, usage.resources.departments.pct || 0)}%` }}
                />
              </div>
              <div className="text-[11px] text-surface-400 mt-2 text-right">
                {usage.resources.departments.unlimited ? 'Unlimited' : `${usage.resources.departments.pct}% departments used`}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Plans Selection Grid ────────────────────────────────── */}
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-surface-900 dark:text-surface-50">Subscription Plans</h2>
            <p className="text-xs text-surface-500 dark:text-surface-400 mt-0.5">
              Upgrade immediately with prorated credit or schedule a downgrade for your next renewal cycle.
            </p>
          </div>

          {/* Billing Cycle Toggle */}
          <div className="flex items-center gap-2 bg-surface-100 dark:bg-surface-800 p-1 rounded-xl border border-surface-200 dark:border-surface-700 self-start sm:self-auto">
            <button
              onClick={() => setBillingCycle('monthly')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                billingCycle === 'monthly'
                  ? 'bg-white dark:bg-surface-700 text-surface-900 dark:text-surface-50 shadow-sm'
                  : 'text-surface-500 hover:text-surface-800 dark:hover:text-surface-200'
              }`}
            >
              Monthly
            </button>
            <button
              onClick={() => setBillingCycle('yearly')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all ${
                billingCycle === 'yearly'
                  ? 'bg-white dark:bg-surface-700 text-surface-900 dark:text-surface-50 shadow-sm'
                  : 'text-surface-500 hover:text-surface-800 dark:hover:text-surface-200'
              }`}
            >
              Yearly
              <span className="px-1.5 py-0.2 rounded text-[10px] font-bold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                Save 17% (10× mo)
              </span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          {plans
            .filter(p => p.name !== 'trial')
            .map(plan => {
              const isCurrent = plan.name === currentPlanName;
              const isScheduled = subscription?.scheduled_plan_name === plan.name;
              const price = billingCycle === 'yearly' ? plan.price_yearly : plan.price_monthly;

              return (
                <div
                  key={plan.id}
                  className={`bg-white/70 dark:bg-surface-900/70 backdrop-blur-md rounded-2xl p-6 border flex flex-col justify-between transition-all duration-200 ${
                    isCurrent
                      ? 'border-brand-500 shadow-md ring-1 ring-brand-500/20'
                      : 'border-surface-200/80 dark:border-surface-800/80 hover:border-surface-300 dark:hover:border-surface-700'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <h3 className="text-lg font-bold text-surface-900 dark:text-surface-50">{plan.display_name}</h3>
                      {isCurrent && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-brand-500 text-white">
                          Current
                        </span>
                      )}
                      {isScheduled && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-amber-500 text-white">
                          Scheduled
                        </span>
                      )}
                    </div>

                    <div className="my-4">
                      {plan.name === 'enterprise' ? (
                        <div className="text-2xl font-extrabold text-surface-900 dark:text-surface-50">Custom</div>
                      ) : (
                        <div className="flex items-baseline gap-1">
                          <span className="text-2xl font-extrabold text-surface-900 dark:text-surface-50">
                            ₹{Number(price).toLocaleString('en-IN')}
                          </span>
                          <span className="text-xs text-surface-400">/{billingCycle === 'yearly' ? 'yr' : 'mo'}</span>
                        </div>
                      )}
                      <div className="text-[11px] text-surface-400 mt-0.5">+ 18% GST (Compliant Invoice)</div>
                    </div>

                    <ul className="space-y-2.5 text-xs text-surface-600 dark:text-surface-300 border-t border-surface-100 dark:border-surface-800 pt-4">
                      <li className="flex items-center gap-2">
                        <Check className="w-3.5 h-3.5 text-emerald-500 flex-shrink-0" />
                        <span>
                          <strong>{plan.max_renewals ? `${plan.max_renewals.toLocaleString()} active` : 'Unlimited'}</strong> renewals
                        </span>
                      </li>
                      <li className="flex items-center gap-2">
                        <Check className="w-3.5 h-3.5 text-emerald-500 flex-shrink-0" />
                        <span>
                          <strong>{plan.max_users ? `${plan.max_users}` : 'Unlimited'}</strong> users
                        </span>
                      </li>
                      <li className="flex items-center gap-2">
                        <Check className="w-3.5 h-3.5 text-emerald-500 flex-shrink-0" />
                        <span>
                          <strong>{plan.max_departments ? `${plan.max_departments}` : 'Unlimited'}</strong> department(s)
                        </span>
                      </li>
                      {plan.features?.whatsapp && (
                        <li className="flex items-center gap-2">
                          <Check className="w-3.5 h-3.5 text-emerald-500 flex-shrink-0" />
                          <span>WhatsApp client notifications</span>
                        </li>
                      )}
                      {plan.features?.margin_guard && (
                        <li className="flex items-center gap-2">
                          <Check className="w-3.5 h-3.5 text-emerald-500 flex-shrink-0" />
                          <span>Margin Guard & Cost visibility</span>
                        </li>
                      )}
                      {plan.features?.ip_allowlist && (
                        <li className="flex items-center gap-2">
                          <Check className="w-3.5 h-3.5 text-emerald-500 flex-shrink-0" />
                          <span>IP Allowlisting & SSO sign-in</span>
                        </li>
                      )}
                    </ul>
                  </div>

                  <div className="mt-6 pt-4">
                    {isCurrent ? (
                      <div className="w-full py-2.5 rounded-xl text-center text-xs font-semibold bg-surface-100 dark:bg-surface-800 text-surface-500">
                        Active Plan
                      </div>
                    ) : planChangeRequest?.target_plan_name === plan.name && planChangeRequest?.status === 'pending' ? (
                      <div className="w-full py-2.5 rounded-xl text-center text-xs font-semibold bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30 flex items-center justify-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 animate-pulse" /> Request Pending Review
                      </div>
                    ) : isScheduled ? (
                      <div className="w-full py-2.5 rounded-xl text-center text-xs font-semibold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 flex items-center justify-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Scheduled for Next Cycle
                      </div>
                    ) : (
                      <div className="flex gap-2">
                        <button
                          onClick={() => handleOpenUpgrade(plan)}
                          className="flex-1 py-2.5 rounded-xl text-xs font-semibold bg-brand-500 hover:bg-brand-600 text-white transition-all shadow-sm flex items-center justify-center gap-1"
                        >
                          <ArrowUpRight className="w-3.5 h-3.5" /> Upgrade
                        </button>
                        <button
                          onClick={() => handleOpenDowngrade(plan)}
                          className="px-3 py-2.5 rounded-xl text-xs font-semibold bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-700 dark:text-surface-300 transition-all flex items-center justify-center"
                          title="Schedule downgrade for end of billing cycle"
                        >
                          <ArrowDownRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
        </div>
      </div>

      {/* ── GST Tax Invoices History ─────────────────────────────── */}
      <div className="bg-white/70 dark:bg-surface-900/70 backdrop-blur-md rounded-2xl p-6 border border-surface-200/80 dark:border-surface-800/80 shadow-sm space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-surface-900 dark:text-surface-50">GST Tax Invoices</h2>
            <p className="text-xs text-surface-500 dark:text-surface-400 mt-0.5">
              Official Indian tax invoices with sequential fiscal-year numbering and CGST/SGST/IGST breakdown.
            </p>
          </div>
          <span className="text-xs text-surface-400 font-medium">Total: {invoicesTotal} invoices</span>
        </div>

        {invoices.length === 0 ? (
          <div className="py-12 text-center text-surface-400 text-sm">
            <FileText className="w-10 h-10 mx-auto mb-2 opacity-30" />
            No GST invoices issued yet. Click "Simulate Test Payment" above to generate a compliant invoice.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-surface-50/80 dark:bg-surface-800/50 text-surface-500 dark:text-surface-400 uppercase tracking-wider font-semibold">
                <tr>
                  <th className="py-3 px-4 rounded-l-lg">Invoice Number</th>
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Plan / Cycle</th>
                  <th className="py-3 px-4 text-right">Taxable</th>
                  <th className="py-3 px-4 text-right">GST (18%)</th>
                  <th className="py-3 px-4 text-right">Total (INR)</th>
                  <th className="py-3 px-4 text-center">Status</th>
                  <th className="py-3 px-4 rounded-r-lg text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-100 dark:divide-surface-800">
                {invoices.map(inv => (
                  <tr key={inv.id} className="hover:bg-surface-50/50 dark:hover:bg-surface-800/30 transition-colors">
                    <td className="py-3 px-4 font-mono font-bold text-surface-800 dark:text-surface-200">
                      {inv.invoice_number}
                    </td>
                    <td className="py-3 px-4 text-surface-500">
                      {new Date(inv.paid_at || inv.created_at).toLocaleDateString('en-IN', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                      })}
                    </td>
                    <td className="py-3 px-4 capitalize text-surface-700 dark:text-surface-300">
                      {inv.plan_name} ({inv.billing_cycle})
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-surface-600 dark:text-surface-400">
                      ₹{Number(inv.amount_excl_gst).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-surface-600 dark:text-surface-400">
                      ₹{Number(inv.gst_amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      <span className="block text-[10px] text-surface-400">
                        {inv.gst_type === 'CGST_SGST' ? 'CGST+SGST (9%+9%)' : 'IGST (18%)'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-bold text-surface-900 dark:text-surface-100">
                      ₹{Number(inv.total_amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                    </td>
                    <td className="py-3 px-4 text-center">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                        {inv.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          onClick={() => setSelectedInvoice(inv)}
                          className="p-1.5 rounded-lg hover:bg-surface-200 dark:hover:bg-surface-700 text-surface-600 dark:text-surface-300 transition-colors"
                          title="View Tax Invoice"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        <a
                          href={`/api/billing/invoices/${inv.id}/html`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="p-1.5 rounded-lg hover:bg-surface-200 dark:hover:bg-surface-700 text-surface-600 dark:text-surface-300 transition-colors"
                          title="Print / PDF Invoice"
                        >
                          <Printer className="w-4 h-4" />
                        </a>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ── Upgrade Modal with Master Console Request ───────────────── */}
      {showUpgradeModal && targetUpgradePlan && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-fade-in">
          <div className="bg-white dark:bg-surface-900 rounded-3xl p-6 max-w-md w-full border border-surface-200 dark:border-surface-800 shadow-2xl space-y-5">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-surface-900 dark:text-surface-50 flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-brand-500" />
                Request Upgrade to {targetUpgradePlan.display_name}
              </h3>
              <button
                onClick={() => setShowUpgradeModal(false)}
                className="p-1.5 rounded-full hover:bg-surface-100 dark:hover:bg-surface-800 text-surface-400"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="bg-brand-500/10 border border-brand-500/20 rounded-2xl p-4 text-xs text-brand-900 dark:text-brand-200 space-y-1.5">
              <div className="flex items-center gap-1.5 font-bold">
                <Crown className="w-4 h-4 text-brand-500" />
                <span>Master Console Approval Workflow</span>
              </div>
              <p className="text-[11px] leading-relaxed text-surface-600 dark:text-surface-300">
                This request will raise a concern in the <strong>Master Console</strong>. Once approved by the Master Administrator, your new <strong>{targetUpgradePlan.display_name}</strong> plan will automatically start after your current plan completes on{' '}
                <strong>
                  {subscription?.current_period_end
                    ? new Date(subscription.current_period_end).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
                    : 'the end of your current cycle'}
                </strong>.
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-surface-700 dark:text-surface-300 mb-1.5">
                Note or Reason for Master Administrator (Optional)
              </label>
              <textarea
                value={changeReason}
                onChange={e => setChangeReason(e.target.value)}
                placeholder="e.g., Scaling team and expanding client renewals portfolio..."
                className="w-full px-3 py-2 text-xs rounded-xl bg-surface-50 dark:bg-surface-800 border border-surface-200 dark:border-surface-700 text-surface-900 dark:text-surface-100 resize-none focus:outline-none focus:ring-1 focus:ring-brand-500"
                rows={3}
              />
            </div>

            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowUpgradeModal(false)}
                className="flex-1 py-2.5 rounded-xl text-xs font-semibold bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-700 dark:text-surface-300 transition-all"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmUpgrade}
                disabled={upgrading}
                className="flex-1 py-2.5 rounded-xl text-xs font-semibold bg-brand-500 hover:bg-brand-600 text-white transition-all shadow-md flex items-center justify-center gap-1.5"
              >
                {upgrading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                {upgrading ? 'Submitting...' : 'Submit Upgrade Request'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Downgrade Confirmation Modal with Master Console Request ── */}
      {showDowngradeModal && targetDowngradePlan && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-fade-in">
          <div className="bg-white dark:bg-surface-900 rounded-3xl p-6 max-w-md w-full border border-surface-200 dark:border-surface-800 shadow-2xl space-y-5">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-surface-900 dark:text-surface-50 flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 text-amber-500" />
                Request Downgrade to {targetDowngradePlan.display_name}
              </h3>
              <button
                onClick={() => setShowDowngradeModal(false)}
                className="p-1.5 rounded-full hover:bg-surface-100 dark:hover:bg-surface-800 text-surface-400"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="bg-amber-500/10 border border-amber-500/20 rounded-2xl p-4 text-xs text-amber-900 dark:text-amber-200 space-y-1.5">
              <div className="flex items-center gap-1.5 font-bold">
                <Crown className="w-4 h-4 text-amber-500" />
                <span>Master Console Approval Workflow</span>
              </div>
              <p className="text-[11px] leading-relaxed text-surface-600 dark:text-surface-300">
                This request will raise a concern in the <strong>Master Console</strong>. Once approved by the Master Administrator, your downgrade to <strong>{targetDowngradePlan.display_name}</strong> will take effect after your current plan completes on{' '}
                <strong>
                  {subscription?.current_period_end
                    ? new Date(subscription.current_period_end).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
                    : 'next renewal'}
                </strong>.
              </p>
            </div>

            <div className="bg-surface-50 dark:bg-surface-800/60 border border-surface-200 dark:border-surface-700/60 rounded-2xl p-4 text-xs space-y-1">
              <strong className="text-surface-800 dark:text-surface-200">Usage Limit Check:</strong>
              <p className="text-surface-500 dark:text-surface-400 text-[11px]">
                Your active renewals ({usage?.resources?.renewals?.used || 0}), active users ({usage?.resources?.users?.used || 0}), and departments must remain within {targetDowngradePlan.display_name}'s quotas.
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-surface-700 dark:text-surface-300 mb-1.5">
                Note or Reason for Master Administrator (Optional)
              </label>
              <textarea
                value={changeReason}
                onChange={e => setChangeReason(e.target.value)}
                placeholder="e.g., Right-sizing user licenses for upcoming fiscal period..."
                className="w-full px-3 py-2 text-xs rounded-xl bg-surface-50 dark:bg-surface-800 border border-surface-200 dark:border-surface-700 text-surface-900 dark:text-surface-100 resize-none focus:outline-none focus:ring-1 focus:ring-amber-500"
                rows={3}
              />
            </div>

            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowDowngradeModal(false)}
                className="flex-1 py-2.5 rounded-xl text-xs font-semibold bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-700 dark:text-surface-300 transition-all"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDowngrade}
                disabled={downgrading}
                className="flex-1 py-2.5 rounded-xl text-xs font-semibold bg-amber-500 hover:bg-amber-600 text-white transition-all shadow-md flex items-center justify-center gap-1.5"
              >
                {downgrading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : null}
                {downgrading ? 'Submitting...' : 'Submit Downgrade Request'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Update Payment Method Modal ─────────────────────────── */}
      {showCardModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-fade-in">
          <form
            onSubmit={handleSaveCard}
            className="bg-white dark:bg-surface-900 rounded-3xl p-6 max-w-sm w-full border border-surface-200 dark:border-surface-800 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-surface-900 dark:text-surface-50 flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-brand-500" />
                Update Payment Method
              </h3>
              <button
                type="button"
                onClick={() => setShowCardModal(false)}
                className="p-1 rounded-full hover:bg-surface-100 dark:hover:bg-surface-800 text-surface-400"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-surface-400">
              For security compliance (Section 6.4), card details are handled via Razorpay tokenization. We never store full card numbers or CVVs.
            </p>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-surface-500 dark:text-surface-400 mb-1">Card Network</label>
                <AppSelect
                  value={cardForm.network}
                  onChange={e => setCardForm(prev => ({ ...prev, network: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl bg-surface-50 dark:bg-surface-800 border border-surface-200 dark:border-surface-700 text-surface-800 dark:text-surface-200 text-xs"
                >
                  <option value="Visa">Visa</option>
                  <option value="MasterCard">MasterCard</option>
                  <option value="RuPay">RuPay</option>
                  <option value="Amex">American Express</option>
                </AppSelect>
              </div>

              <div>
                <label className="block text-surface-500 dark:text-surface-400 mb-1">Last 4 Digits</label>
                <input
                  type="text"
                  maxLength={4}
                  value={cardForm.last_four}
                  onChange={e => setCardForm(prev => ({ ...prev, last_four: e.target.value.replace(/\D/g, '') }))}
                  placeholder="e.g. 4242"
                  className="w-full px-3 py-2 rounded-xl bg-surface-50 dark:bg-surface-800 border border-surface-200 dark:border-surface-700 text-surface-800 dark:text-surface-200 text-xs font-mono"
                  required
                />
              </div>
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCardModal(false)}
                className="flex-1 py-2 rounded-xl text-xs font-semibold bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-700 dark:text-surface-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingCard}
                className="flex-1 py-2 rounded-xl text-xs font-semibold bg-brand-500 hover:bg-brand-600 text-white"
              >
                {savingCard ? 'Saving...' : 'Save Method'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ── GST Invoice Detail Modal ────────────────────────────── */}
      {selectedInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in">
          <div className="bg-white dark:bg-surface-900 rounded-3xl p-6 max-w-xl w-full border border-surface-200 dark:border-surface-800 shadow-2xl space-y-6">
            <div className="flex items-center justify-between border-b border-surface-200 dark:border-surface-800 pb-4">
              <div>
                <h3 className="text-lg font-bold text-surface-900 dark:text-surface-50">
                  Tax Invoice — {selectedInvoice.invoice_number}
                </h3>
                <p className="text-xs text-surface-400">Fiscal Year: {selectedInvoice.fiscal_year}</p>
              </div>
              <button
                onClick={() => setSelectedInvoice(null)}
                className="p-1.5 rounded-full hover:bg-surface-100 dark:hover:bg-surface-800 text-surface-400"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-4 text-xs">
              <div className="p-3 rounded-xl bg-surface-50 dark:bg-surface-800/40 border border-surface-100 dark:border-surface-800">
                <span className="font-bold text-surface-500 uppercase tracking-wider block mb-1">Supplier</span>
                <strong className="text-surface-800 dark:text-surface-200">MarsLab Intelligence Technologies</strong>
                <div className="text-surface-500 text-[11px] mt-0.5">GSTIN: {selectedInvoice.marslab_gstin}</div>
                <div className="text-surface-500 text-[11px]">State: Karnataka (29)</div>
              </div>
              <div className="p-3 rounded-xl bg-surface-50 dark:bg-surface-800/40 border border-surface-100 dark:border-surface-800">
                <span className="font-bold text-surface-500 uppercase tracking-wider block mb-1">Billed To</span>
                <strong className="text-surface-800 dark:text-surface-200">{selectedInvoice.customer_name || 'Customer'}</strong>
                <div className="text-surface-500 text-[11px] mt-0.5">GSTIN: {selectedInvoice.customer_gstin || 'Consumer'}</div>
                <div className="text-surface-500 text-[11px]">State Code: {selectedInvoice.customer_state_code || '29'}</div>
              </div>
            </div>

            <div className="bg-surface-50 dark:bg-surface-800/50 rounded-2xl p-4 text-xs space-y-2">
              <div className="flex justify-between">
                <span className="text-surface-400">Plan Description:</span>
                <span className="font-medium text-surface-800 dark:text-surface-200 capitalize">
                  {selectedInvoice.plan_name} ({selectedInvoice.billing_cycle})
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-surface-400">SAC Code:</span>
                <span className="font-mono text-surface-800 dark:text-surface-200">{selectedInvoice.sac_code || '998314'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-surface-400">Taxable Amount:</span>
                <span className="font-mono text-surface-800 dark:text-surface-200">
                  ₹{Number(selectedInvoice.amount_excl_gst).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-surface-400">
                  {selectedInvoice.gst_type === 'CGST_SGST' ? 'CGST (9%) + SGST (9%):' : 'IGST (18%):'}
                </span>
                <span className="font-mono text-surface-800 dark:text-surface-200">
                  ₹{Number(selectedInvoice.gst_amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                </span>
              </div>
              <div className="border-t border-surface-200 dark:border-surface-700 pt-2 flex justify-between text-sm font-bold">
                <span className="text-surface-900 dark:text-surface-50">Total Amount:</span>
                <span className="font-mono text-brand-600 dark:text-brand-400">
                  ₹{Number(selectedInvoice.total_amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                </span>
              </div>
            </div>

            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setSelectedInvoice(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-700 dark:text-surface-300"
              >
                Close
              </button>
              <a
                href={`/api/billing/invoices/${selectedInvoice.id}/html`}
                target="_blank"
                rel="noopener noreferrer"
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-brand-500 hover:bg-brand-600 text-white flex items-center gap-1.5 shadow-sm"
              >
                <Printer className="w-3.5 h-3.5" /> Print / Save PDF
              </a>
            </div>
          </div>
        </div>
      )}

      {/* ── Stop / Cancel Subscription Modal ──────────────────────── */}
      {showCancelModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in">
          <div className="bg-white dark:bg-surface-900 rounded-3xl p-6 max-w-lg w-full border border-surface-200 dark:border-surface-800 shadow-2xl space-y-5">
            <div className="flex items-center justify-between border-b border-surface-200 dark:border-surface-800 pb-3">
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center text-rose-500">
                  <XCircle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-surface-900 dark:text-surface-50">
                    Stop or Cancel Subscription
                  </h3>
                  <p className="text-xs text-surface-400">Manage your active plan status</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowCancelModal(false)}
                className="p-1.5 rounded-full hover:bg-surface-100 dark:hover:bg-surface-800 text-surface-400"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Mode selection radio cards */}
            <div className="space-y-3">
              <label className="block text-xs font-semibold text-surface-700 dark:text-surface-300">
                Choose Cancellation Mode:
              </label>

              {/* Option A: Stop Auto-Renew */}
              <div
                onClick={() => setCancelOption('end_of_period')}
                className={`p-3.5 rounded-2xl border cursor-pointer transition ${
                  cancelOption === 'end_of_period'
                    ? 'border-brand-500 bg-brand-50/40 dark:bg-brand-500/10 ring-1 ring-brand-500'
                    : 'border-surface-200 dark:border-surface-800 hover:border-surface-300 dark:hover:border-surface-700'
                }`}
              >
                <div className="flex items-start gap-3">
                  <input
                    type="radio"
                    checked={cancelOption === 'end_of_period'}
                    onChange={() => setCancelOption('end_of_period')}
                    className="mt-1 text-brand-600 focus:ring-brand-500"
                  />
                  <div>
                    <div className="text-xs font-bold text-surface-900 dark:text-surface-100 flex items-center gap-2">
                      <span>Stop Auto-Renew at Period End</span>
                      <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                        Recommended
                      </span>
                    </div>
                    <p className="text-[11px] text-surface-500 dark:text-surface-400 mt-0.5">
                      Keep full access to all features until your current paid billing period concludes. No unexpected renewal charges.
                    </p>
                  </div>
                </div>
              </div>

              {/* Option B: Immediate Cancellation */}
              <div
                onClick={() => setCancelOption('immediate')}
                className={`p-3.5 rounded-2xl border cursor-pointer transition ${
                  cancelOption === 'immediate'
                    ? 'border-rose-500 bg-rose-50/40 dark:bg-rose-500/10 ring-1 ring-rose-500'
                    : 'border-surface-200 dark:border-surface-800 hover:border-surface-300 dark:hover:border-surface-700'
                }`}
              >
                <div className="flex items-start gap-3">
                  <input
                    type="radio"
                    checked={cancelOption === 'immediate'}
                    onChange={() => setCancelOption('immediate')}
                    className="mt-1 text-rose-600 focus:ring-rose-500"
                  />
                  <div>
                    <div className="text-xs font-bold text-surface-900 dark:text-surface-100 flex items-center gap-2">
                      <span>Cancel & Stop Plan Immediately</span>
                      <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-rose-500/10 text-rose-600 dark:text-rose-400">
                        Immediate
                      </span>
                    </div>
                    <p className="text-[11px] text-surface-500 dark:text-surface-400 mt-0.5">
                      Immediately pause workspace operations (e.g. if unable to pay or terminating service now).
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* Reason selector */}
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-surface-700 dark:text-surface-300">
                Reason for stopping or cancelling:
              </label>
              <div className="flex flex-wrap gap-1.5">
                {[
                  'Unable to pay / Budget constraints',
                  'Temporary project pause',
                  'No longer need service',
                  'Switching to alternative tool',
                  'Other'
                ].map((reason) => (
                  <button
                    key={reason}
                    type="button"
                    onClick={() => setCancelReason(reason)}
                    className={`px-2.5 py-1 rounded-xl text-xs border transition cursor-pointer ${
                      cancelReason === reason
                        ? 'bg-brand-500 text-white border-brand-500 shadow-sm'
                        : 'bg-surface-100 dark:bg-surface-800 text-surface-600 dark:text-surface-300 border-surface-200 dark:border-surface-700 hover:bg-surface-200'
                    }`}
                  >
                    {reason}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-3 pt-3 border-t border-surface-200 dark:border-surface-800">
              <button
                type="button"
                onClick={() => setShowCancelModal(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-700 dark:text-surface-300"
              >
                Keep My Plan
              </button>
              <button
                type="button"
                disabled={cancellingSub}
                onClick={handleCancelSubscription}
                className={`px-4 py-2 rounded-xl text-xs font-bold text-white transition cursor-pointer shadow-sm ${
                  cancelOption === 'immediate'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-amber-600 hover:bg-amber-700'
                }`}
              >
                {cancellingSub
                  ? 'Processing...'
                  : cancelOption === 'immediate'
                  ? 'Confirm Immediate Cancellation'
                  : 'Stop Auto-Renew'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
