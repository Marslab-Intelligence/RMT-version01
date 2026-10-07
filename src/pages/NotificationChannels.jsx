import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import toast from 'react-hot-toast';
import FinanceIntegrationsTab from '../components/finance/FinanceIntegrationsTab';
import FinanceManualCards from '../components/finance/FinanceManualCard';
import { financeManualPrintHtml } from '../components/finance/financeManual';
import {
  MessageSquare,
  Share2,
  BookOpen,
  Sparkles,
  Send,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  ExternalLink,
  Download,
  Copy,
  Check,
  Smartphone,
  Phone,
  Radio,
  FileText,
  Layers,
  Zap,
  Info,
  Landmark
} from 'lucide-react';

export default function NotificationChannels() {
  const { token, user } = useAuth();
  const [activeTab, setActiveTab] = useState('whatsapp');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testingWa, setTestingWa] = useState(false);
  const [testingTeam, setTestingTeam] = useState(false);
  const [dispatchingId, setDispatchingId] = useState(null);

  // Configuration state
  const [config, setConfig] = useState({
    whatsapp: {
      businessNumber: '9498540135',
      phoneId: '',
      wabaId: '',
      hasToken: false,
      enabled: true,
      defaultReceiver: '9003162394',
      templates: ['renewal_reminder_30d', 'renewal_reminder_7d', 'payment_link', 'renewal_instant_alert']
    },
    teamChannel: {
      platform: 'teams', // 'teams' | 'cliq'
      teamsWebhookUrl: '',
      teamsGroupId: 'General-Renewals',
      cliqWebhookUrl: '',
      status: { whatsapp: 'active', team: 'connected' }
    }
  });

  // Edit form states
  const [whatsappForm, setWhatsappForm] = useState({
    businessNumber: '9498540135',
    phoneId: '',
    wabaId: '',
    token: '',
    enabled: true
  });

  const [teamForm, setTeamForm] = useState({
    platform: 'teams',
    teamsWebhookUrl: '',
    teamsGroupId: 'General-Renewals',
    cliqWebhookUrl: ''
  });

  // Test states
  const [waTestPhone, setWaTestPhone] = useState('9003162394');
  const [waTestTemplate, setWaTestTemplate] = useState('renewal_reminder_30d');
  const [waTestResult, setWaTestResult] = useState(null);
  const [teamTestResult, setTeamTestResult] = useState(null);

  // Demo renewals
  const [demoRenewals, setDemoRenewals] = useState([]);
  const [lastDispatchedLog, setLastDispatchedLog] = useState(null);

  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`
  };

  const fetchConfig = async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/channels/config', { headers });
      if (res.ok) {
        const data = await res.json();
        setConfig(data);
        setWhatsappForm({
          businessNumber: data.whatsapp.businessNumber || '9498540135',
          phoneId: data.whatsapp.phoneId || '',
          wabaId: data.whatsapp.wabaId || '',
          token: '',
          enabled: data.whatsapp.enabled !== false
        });
        setTeamForm({
          platform: data.teamChannel.platform || 'teams',
          teamsWebhookUrl: data.teamChannel.teamsWebhookUrl || '',
          teamsGroupId: data.teamChannel.teamsGroupId || 'General-Renewals',
          cliqWebhookUrl: data.teamChannel.cliqWebhookUrl || ''
        });
      }
    } catch {
      toast.error('Failed to load notification channel settings');
    } finally {
      setLoading(false);
    }
  };

  const fetchDemoRenewals = async () => {
    try {
      const res = await fetch('/api/channels/demo-renewals', { headers });
      if (res.ok) {
        setDemoRenewals(await res.json());
      }
    } catch {}
  };

  useEffect(() => {
    if (token) {
      fetchConfig();
      fetchDemoRenewals();
    }
  }, [token]);

  // Save WhatsApp settings
  const handleSaveWhatsapp = async (e) => {
    e?.preventDefault?.();
    setSaving(true);
    try {
      const res = await fetch('/api/channels/config', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          whatsappBusinessNumber: whatsappForm.businessNumber,
          whatsappPhoneId: whatsappForm.phoneId,
          whatsappWabaId: whatsappForm.wabaId,
          whatsappToken: whatsappForm.token,
          whatsappEnabled: whatsappForm.enabled,
          teamChannelType: teamForm.platform,
          teamsWebhookUrl: teamForm.teamsWebhookUrl,
          teamsGroupId: teamForm.teamsGroupId,
          cliqWebhookUrl: teamForm.cliqWebhookUrl
        })
      });
      const data = await res.json();
      if (res.ok) {
        toast.success(`WhatsApp Sender number (${whatsappForm.businessNumber}) saved successfully!`);
        setConfig((prev) => ({
          ...prev,
          whatsapp: { ...prev.whatsapp, ...data.whatsapp }
        }));
      } else {
        toast.error(data.error || 'Failed to save WhatsApp configuration');
      }
    } catch {
      toast.error('Network error saving configuration');
    } finally {
      setSaving(false);
    }
  };

  // Save Team platform settings
  const handleSaveTeam = async (e) => {
    e?.preventDefault?.();
    setSaving(true);
    try {
      const res = await fetch('/api/channels/config', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          whatsappBusinessNumber: whatsappForm.businessNumber,
          whatsappPhoneId: whatsappForm.phoneId,
          whatsappWabaId: whatsappForm.wabaId,
          whatsappEnabled: whatsappForm.enabled,
          teamChannelType: teamForm.platform,
          teamsWebhookUrl: teamForm.teamsWebhookUrl,
          teamsGroupId: teamForm.teamsGroupId,
          cliqWebhookUrl: teamForm.cliqWebhookUrl
        })
      });
      const data = await res.json();
      if (res.ok) {
        toast.success(`${teamForm.platform === 'teams' ? 'Microsoft Teams' : 'Zoho Cliq'} settings saved!`);
        setConfig((prev) => ({
          ...prev,
          teamChannel: { ...prev.teamChannel, ...data.teamChannel }
        }));
      } else {
        toast.error(data.error || 'Failed to save team settings');
      }
    } catch {
      toast.error('Network error saving team channel');
    } finally {
      setSaving(false);
    }
  };

  // Dispatch test WhatsApp message
  const handleTestWhatsApp = async () => {
    if (!waTestPhone) {
      toast.error('Receiver WhatsApp phone number is required');
      return;
    }
    setTestingWa(true);
    try {
      const res = await fetch('/api/channels/test-whatsapp', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          toPhone: waTestPhone,
          templateName: waTestTemplate
        })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setWaTestResult(data);
        toast.success(`Test WhatsApp dispatched to ${data.phone}!`);
      } else {
        toast.error(data.error || 'WhatsApp dispatch failed');
      }
    } catch {
      toast.error('Network error testing WhatsApp');
    } finally {
      setTestingWa(false);
    }
  };

  // Dispatch test Team notification
  const handleTestTeam = async () => {
    setTestingTeam(true);
    try {
      const res = await fetch('/api/channels/test-team', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          platform: teamForm.platform,
          webhookUrl: teamForm.platform === 'teams' ? teamForm.teamsWebhookUrl : teamForm.cliqWebhookUrl,
          groupId: teamForm.teamsGroupId
        })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setTeamTestResult(data);
        toast.success(data.message || 'Team channel notification connected!');
      } else {
        toast.error(data.error || 'Failed to connect team channel');
      }
    } catch {
      toast.error('Network error connecting team channel');
    } finally {
      setTestingTeam(false);
    }
  };

  // Trigger renewal reminder for a specific demo record
  const handleDispatchRenewal = async (renewalId) => {
    setDispatchingId(renewalId);
    try {
      const res = await fetch(`/api/channels/dispatch-renewal/${renewalId}`, {
        method: 'POST',
        headers
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setLastDispatchedLog(data);
        toast.success(`Renewal reminder sent to client WhatsApp (${data.renewal.contact_number}) & Team!`);
      } else {
        toast.error(data.error || 'Failed to dispatch renewal reminder');
      }
    } catch {
      toast.error('Network error dispatching renewal');
    } finally {
      setDispatchingId(null);
    }
  };

  // Download printable setup guide PDF
  const handleDownloadPdf = () => {
    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      toast.error('Popup blocked. Please allow popups to view the setup guide.');
      return;
    }
    const htmlContent = `
      <!DOCTYPE html>
      <html>
        <head>
          <title>MarsLab RMT — Notification Channels Integration Guide</title>
          <style>
            body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; line-height: 1.6; color: #1e293b; padding: 40px; max-width: 800px; margin: auto; }
            h1 { color: #6366f1; border-bottom: 2px solid #e2e8f0; padding-bottom: 12px; margin-bottom: 24px; font-size: 26px; }
            h2 { color: #0f172a; margin-top: 32px; font-size: 18px; border-left: 4px solid #6366f1; padding-left: 10px; }
            .badge { display: inline-block; background: #e0e7ff; color: #4338ca; padding: 4px 10px; border-radius: 9999px; font-size: 12px; font-weight: 700; margin-bottom: 12px; }
            .box { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 16px; margin: 16px 0; }
            .step { margin-bottom: 12px; }
            .step strong { color: #0f172a; }
            code { background: #f1f5f9; padding: 2px 6px; border-radius: 4px; font-family: monospace; font-size: 13px; }
            .footer { margin-top: 48px; font-size: 12px; color: #64748b; text-align: center; border-top: 1px solid #e2e8f0; padding-top: 16px; }
          </style>
        </head>
        <body>
          <h1>MarsLab RMT — Channel Integrations Setup Guide</h1>
          <p>Official administrator guide for connecting <strong>WhatsApp Business</strong>, team collaboration platforms (<strong>Microsoft Teams</strong> / <strong>Zoho Cliq</strong>) and finance applications (<strong>Zoho Books, QuickBooks, Xero, ERPNext, Tally, SAP</strong>) to MarsLab Renewal Management System.</p>

          <h2>1. WhatsApp Business Cloud API Integration</h2>
          <div class="box">
            <div class="step"><strong>Default Sender Number:</strong> <code>9498540135</code> (pre-configured)</div>
            <div class="step"><strong>Default Receiver Number:</strong> <code>9003162394</code> (sandbox client)</div>
            <div class="step"><strong>Step 1:</strong> Log in to <a href="https://developers.facebook.com" target="_blank">Meta for Developers</a>.</div>
            <div class="step"><strong>Step 2:</strong> Create an App &gt; Select "Business" type &gt; Add the <strong>WhatsApp</strong> product.</div>
            <div class="step"><strong>Step 3:</strong> Navigate to <em>WhatsApp &gt; API Setup</em>. Copy your <strong>Phone Number ID</strong> and <strong>Temporary Access Token</strong>.</div>
            <div class="step"><strong>Step 4:</strong> Enter your Business Sender number (e.g. <code>9498540135</code>) and credentials in RMT and click Save.</div>
            <div class="step"><strong>Step 5:</strong> Use the Sandbox Tester to send a live test message to <code>9003162394</code>.</div>
          </div>

          <h2>2. Microsoft Teams Incoming Webhook Integration</h2>
          <div class="box">
            <div class="step"><strong>Step 1:</strong> In Microsoft Teams, navigate to the channel where you want to receive renewal alerts.</div>
            <div class="step"><strong>Step 2:</strong> Click <strong>••• (More options)</strong> next to the channel name &gt; select <strong>Connectors</strong> (or <strong>Workflows</strong>).</div>
            <div class="step"><strong>Step 3:</strong> Search for <strong>"Incoming Webhook"</strong> &gt; Click <strong>Configure / Add</strong>.</div>
            <div class="step"><strong>Step 4:</strong> Enter a name (e.g. <em>MarsLab Renewal Bot</em>) and optional icon.</div>
            <div class="step"><strong>Step 5:</strong> Copy the unique Webhook URL provided by Teams.</div>
            <div class="step"><strong>Step 6:</strong> In RMT, select <strong>Microsoft Teams</strong>, paste the URL into <strong>Teams Webhook URL</strong>, and click <strong>Auto Connect & Test</strong>.</div>
          </div>

          <h2>3. Zoho Cliq Incoming Webhook Integration</h2>
          <div class="box">
            <div class="step"><strong>Step 1:</strong> In Zoho Cliq, click your profile avatar &gt; <strong>Bots & Tools</strong> &gt; <strong>Incoming Webhooks</strong>.</div>
            <div class="step"><strong>Step 2:</strong> Click <strong>Create Webhook</strong>.</div>
            <div class="step"><strong>Step 3:</strong> Choose the target channel (e.g. <code>#renewals-alerts</code>) and generate the Webhook URL.</div>
            <div class="step"><strong>Step 4:</strong> In RMT, select <strong>Zoho Cliq</strong>, paste the Webhook URL, and click <strong>Auto Connect & Test</strong>.</div>
          </div>

          ${financeManualPrintHtml(4)}

          <div class="footer">Generated by MarsLab Renewal Management System • ${new Date().toLocaleDateString('en-IN')}</div>
          <script>
            window.onload = function() { window.print(); }
          </script>
        </body>
      </html>
    `;
    printWindow.document.write(htmlContent);
    printWindow.document.close();
  };

  if (loading) {
    return (
      <div className="p-16 text-center text-surface-400">
        <RefreshCw className="w-8 h-8 animate-spin mx-auto mb-3 text-brand-500" />
        <span className="text-sm font-medium">Loading channel integrations...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-6xl mx-auto pb-12 animate-fade-in">
      {/* Top Banner */}
      <div className="bg-gradient-to-r from-white via-brand-50/60 to-purple-50/40 dark:from-brand-950/40 dark:via-surface-900/80 dark:to-surface-900/60 p-6 rounded-3xl border border-brand-200/90 dark:border-brand-500/30 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1.5">
            <span className="p-2 rounded-xl bg-brand-50 text-brand-600 border border-brand-200 dark:bg-brand-500/20 dark:text-brand-400 dark:border-brand-500/30 shadow-2xs">
              <Share2 className="w-5 h-5" />
            </span>
            <h1 className="text-xl font-extrabold text-slate-900 dark:text-white tracking-tight">
              Notification Channels &amp; Integrations
            </h1>
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-purple-50 text-purple-700 border border-purple-200 dark:bg-purple-500/20 dark:text-purple-300 dark:border-purple-500/30">
              Super Admin Control
            </span>
          </div>
          <p className="text-xs text-slate-600 dark:text-surface-400 max-w-2xl leading-relaxed">
            Configure official WhatsApp Business messaging for client reminders and connect your team workspace (Microsoft Teams or Zoho Cliq) for instant renewal notices.
          </p>
        </div>

        {/* Status badges */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="px-3 py-1.5 rounded-xl text-xs font-bold border flex items-center gap-1.5 bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-500/10 dark:text-emerald-400 dark:border-emerald-500/30 shadow-2xs">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            WhatsApp: {whatsappForm.businessNumber}
          </span>
          <span className="px-3 py-1.5 rounded-xl text-xs font-bold border flex items-center gap-1.5 bg-indigo-50 text-indigo-700 border-indigo-300 dark:bg-indigo-500/10 dark:text-indigo-400 dark:border-indigo-500/30 shadow-2xs">
            <Zap className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
            Team: {teamForm.platform === 'teams' ? 'Microsoft Teams' : 'Zoho Cliq'}
          </span>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex border-b border-surface-200 dark:border-surface-700 gap-2 overflow-x-auto pb-px">
        <button
          onClick={() => setActiveTab('whatsapp')}
          className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition-all flex items-center gap-2 whitespace-nowrap cursor-pointer ${
            activeTab === 'whatsapp'
              ? 'border-brand-500 text-brand-600 dark:text-brand-400'
              : 'border-transparent text-surface-500 hover:text-surface-800 dark:hover:text-surface-200'
          }`}
        >
          <Smartphone className="w-4 h-4" />
          WhatsApp Business
          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-500/30">
            {whatsappForm.businessNumber}
          </span>
        </button>

        <button
          onClick={() => setActiveTab('team')}
          className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition-all flex items-center gap-2 whitespace-nowrap cursor-pointer ${
            activeTab === 'team'
              ? 'border-brand-500 text-brand-600 dark:text-brand-400'
              : 'border-transparent text-surface-500 hover:text-surface-800 dark:hover:text-surface-200'
          }`}
        >
          <Share2 className="w-4 h-4" />
          Team Notifications (Teams / Cliq)
          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-50 text-purple-700 dark:bg-purple-500/20 dark:text-purple-300 border border-purple-300 dark:border-purple-500/30">
            {teamForm.platform === 'teams' ? 'MS Teams' : 'Zoho Cliq'}
          </span>
        </button>

        <button
          onClick={() => setActiveTab('finance')}
          className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition-all flex items-center gap-2 whitespace-nowrap cursor-pointer ${
            activeTab === 'finance'
              ? 'border-brand-500 text-brand-600 dark:text-brand-400'
              : 'border-transparent text-surface-500 hover:text-surface-800 dark:hover:text-surface-200'
          }`}
        >
          <Landmark className="w-4 h-4" />
          Finance &amp; Accounting
        </button>

        <button
          onClick={() => setActiveTab('guidelines')}
          className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition-all flex items-center gap-2 whitespace-nowrap cursor-pointer ${
            activeTab === 'guidelines'
              ? 'border-brand-500 text-brand-600 dark:text-brand-400'
              : 'border-transparent text-surface-500 hover:text-surface-800 dark:hover:text-surface-200'
          }`}
        >
          <BookOpen className="w-4 h-4" />
          API Setup Guidelines &amp; Manual
          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-50 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300 border border-sky-300 dark:border-sky-500/30">
            PDF &amp; Guides
          </span>
        </button>

        <button
          onClick={() => setActiveTab('sandbox-test')}
          className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition-all flex items-center gap-2 whitespace-nowrap cursor-pointer ${
            activeTab === 'sandbox-test'
              ? 'border-brand-500 text-brand-600 dark:text-brand-400'
              : 'border-transparent text-surface-500 hover:text-surface-800 dark:hover:text-surface-200'
          }`}
        >
          <Sparkles className="w-4 h-4" />
          Sandbox Renewal Tester
          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300 border border-amber-300 dark:border-amber-500/30">
            Client: 9003162394
          </span>
        </button>
      </div>

      {/* ========================================================= */}
      {/* TAB 1: WHATSAPP BUSINESS NOTIFICATIONS                     */}
      {/* ========================================================= */}
      {activeTab === 'whatsapp' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Form Settings */}
            <form onSubmit={handleSaveWhatsapp} className="lg:col-span-2 space-y-6">
              <div className="bg-white dark:bg-surface-900 rounded-3xl p-6 border border-surface-200 dark:border-surface-800 shadow-sm space-y-5">
                <div className="flex items-center justify-between border-b border-surface-200 dark:border-surface-800 pb-3">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-surface-100 flex items-center gap-2">
                    <Smartphone className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    Business Sender Configuration
                  </h3>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <span className="text-xs text-slate-600 dark:text-surface-400 font-medium">WhatsApp Alerts</span>
                    <input
                      type="checkbox"
                      checked={whatsappForm.enabled}
                      onChange={(e) => setWhatsappForm({ ...whatsappForm, enabled: e.target.checked })}
                      className="accent-brand-500 w-4 h-4"
                    />
                  </label>
                </div>

                <div className="p-4 rounded-2xl bg-emerald-50/80 border border-emerald-200 text-xs text-emerald-900 dark:bg-emerald-500/10 dark:border-emerald-500/30 dark:text-emerald-300 leading-relaxed">
                  <strong>Active Business WhatsApp Sender:</strong> Outbound renewal reminders are dispatched from business number{' '}
                  <span className="font-mono font-bold">{whatsappForm.businessNumber}</span>. You can change this number anytime below.
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-surface-300 mb-1.5">
                      Business Sender WhatsApp Number <span className="text-rose-500">*</span>
                    </label>
                    <div className="relative">
                      <Phone className="w-4 h-4 text-surface-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        required
                        value={whatsappForm.businessNumber}
                        onChange={(e) => setWhatsappForm({ ...whatsappForm, businessNumber: e.target.value })}
                        placeholder="9498540135"
                        className="w-full pl-9 pr-3.5 py-2.5 rounded-xl bg-surface-50/70 hover:bg-white focus:bg-white dark:bg-surface-800 border border-surface-200 dark:border-surface-700 text-surface-900 dark:text-surface-100 text-xs font-mono font-semibold focus:outline-none focus:ring-2 focus:ring-brand-500 shadow-2xs"
                      />
                    </div>
                    <span className="text-[11px] text-slate-500 dark:text-surface-400 mt-1 block">
                      The official WhatsApp number shown to clients. Default: <code>9498540135</code>.
                    </span>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-surface-300 mb-1.5">
                      Meta Phone Number ID (Optional for Cloud API)
                    </label>
                    <input
                      type="text"
                      value={whatsappForm.phoneId}
                      onChange={(e) => setWhatsappForm({ ...whatsappForm, phoneId: e.target.value })}
                      placeholder="e.g. 104829104829104"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-surface-50/70 hover:bg-white focus:bg-white dark:bg-surface-800 border border-surface-200 dark:border-surface-700 text-surface-900 dark:text-surface-100 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-brand-500 shadow-2xs"
                    />
                    <span className="text-[11px] text-slate-500 dark:text-surface-400 mt-1 block">
                      From Meta App Dashboard &gt; WhatsApp API Setup.
                    </span>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-surface-300 mb-1.5">
                      WhatsApp Business Account ID (WABA ID)
                    </label>
                    <input
                      type="text"
                      value={whatsappForm.wabaId}
                      onChange={(e) => setWhatsappForm({ ...whatsappForm, wabaId: e.target.value })}
                      placeholder="e.g. 10294820194820"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-surface-50/70 hover:bg-white focus:bg-white dark:bg-surface-800 border border-surface-200 dark:border-surface-700 text-surface-900 dark:text-surface-100 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-brand-500 shadow-2xs"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-surface-300 mb-1.5">
                      Meta Cloud Permanent Access Token
                    </label>
                    <input
                      type="password"
                      value={whatsappForm.token}
                      onChange={(e) => setWhatsappForm({ ...whatsappForm, token: e.target.value })}
                      placeholder={config.whatsapp.hasToken ? '••••••••••••••••••••••••••••' : 'EAAG...'}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-surface-50/70 hover:bg-white focus:bg-white dark:bg-surface-800 border border-surface-200 dark:border-surface-700 text-surface-900 dark:text-surface-100 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-brand-500 shadow-2xs"
                    />
                    <span className="text-[11px] text-slate-500 dark:text-surface-400 mt-1 block">
                      Encrypted with AES-256-GCM. Leave blank to keep existing token.
                    </span>
                  </div>
                </div>

                <div className="pt-2 flex justify-end">
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-6 py-2.5 rounded-xl text-xs font-bold bg-brand-500 hover:bg-brand-600 text-white transition cursor-pointer shadow-md shadow-brand-500/20 flex items-center gap-2"
                  >
                    {saving ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                    <span>{saving ? 'Saving...' : 'Save WhatsApp Configuration'}</span>
                  </button>
                </div>
              </div>
            </form>

            {/* Live Phone Mockup Preview */}
            <div className="bg-white dark:bg-surface-900 rounded-3xl p-6 border border-surface-200 dark:border-surface-800 shadow-sm flex flex-col justify-between">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-surface-400 mb-3 flex items-center gap-2">
                  <Smartphone className="w-4 h-4 text-emerald-600" />
                  Client Live WhatsApp Preview
                </h3>

                {/* Smartphone frame */}
                <div className="rounded-2xl border-4 border-slate-800 bg-[#efeae2] dark:bg-[#0b141a] p-3 shadow-inner space-y-3 min-h-[320px] flex flex-col justify-between">
                  <div className="bg-[#075e54] text-white p-2.5 rounded-xl text-xs flex items-center justify-between shadow-sm">
                    <div className="flex items-center gap-2">
                      <div className="w-6 h-6 rounded-full bg-emerald-300 text-emerald-950 font-bold flex items-center justify-center text-[10px]">
                        M
                      </div>
                      <div>
                        <div className="font-bold text-[11px] leading-tight">MarsLab Renewals</div>
                        <div className="text-[9px] opacity-80 font-mono">From: +91 {whatsappForm.businessNumber}</div>
                      </div>
                    </div>
                    <span className="text-[9px] bg-emerald-700/80 px-1.5 py-0.5 rounded">Business</span>
                  </div>

                  {/* Message Bubble */}
                  <div className="bg-white dark:bg-[#1f2c34] p-3.5 rounded-2xl rounded-tl-none shadow-sm text-xs text-slate-800 dark:text-surface-100 space-y-2 border border-black/5">
                    <p className="font-semibold text-brand-600 dark:text-brand-400">🔔 Renewal Reminder (30 Days)</p>
                    <p className="text-[11px] leading-relaxed">
                      Hello <strong>Valued Client</strong>, your <strong>Microsoft 365 Enterprise</strong> renewal is coming up on{' '}
                      <strong>2026-11-20</strong>.
                    </p>
                    <div className="p-2 rounded-xl bg-slate-50 dark:bg-black/30 border border-slate-200/60 dark:border-slate-700/40 text-[11px]">
                      <div>Amount: <strong className="text-slate-900 dark:text-white">₹45,000</strong></div>
                      <div>Recipient: <span className="font-mono text-emerald-600 font-semibold">{waTestPhone}</span></div>
                    </div>
                    <p className="text-[10px] text-slate-500">Pay securely online or reply to renew instantly.</p>
                    <div className="text-[9px] text-slate-400 text-right">10:30 AM ✓✓</div>
                  </div>

                  <div className="text-center text-[10px] text-slate-500 dark:text-surface-400 bg-white/70 dark:bg-black/40 py-1 rounded-lg">
                    Protected by End-to-End Encryption
                  </div>
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-surface-100 dark:border-surface-800 text-[11px] text-slate-500">
                Messages dispatched will use the business sender identity <code>{whatsappForm.businessNumber}</code>.
              </div>
            </div>
          </div>

          {/* Instant Sandbox Test Sender Box */}
          <div className="bg-white dark:bg-surface-900 rounded-3xl p-6 border border-brand-200/80 dark:border-brand-500/20 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-surface-100 flex items-center gap-2">
                  <Send className="w-4 h-4 text-brand-500" />
                  Instant WhatsApp Dispatch Tester (Sandbox Verification)
                </h3>
                <p className="text-xs text-slate-600 dark:text-surface-400 mt-0.5">
                  Send a test notification to client receiver number <strong>9003162394</strong> to verify end-to-end delivery.
                </p>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={waTestPhone}
                  onChange={(e) => setWaTestPhone(e.target.value)}
                  placeholder="9003162394"
                  className="px-3.5 py-2 rounded-xl bg-surface-50 dark:bg-surface-800 border border-surface-200 dark:border-surface-700 text-xs font-mono font-bold text-slate-900 dark:text-surface-100 w-36 focus:outline-none focus:ring-2 focus:ring-brand-500 shadow-2xs"
                />
                <button
                  type="button"
                  disabled={testingWa}
                  onClick={handleTestWhatsApp}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white transition cursor-pointer flex items-center gap-1.5 shadow-sm shadow-emerald-600/20"
                >
                  {testingWa ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                  <span>{testingWa ? 'Dispatching...' : 'Dispatch Test WhatsApp'}</span>
                </button>
              </div>
            </div>

            {waTestResult && (
              <div className="p-4 rounded-2xl bg-emerald-50/90 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-500/30 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    WhatsApp Dispatched Successfully!
                  </span>
                  <span className="text-[11px] font-mono text-emerald-700 dark:text-emerald-400">
                    Message ID: {waTestResult.messageId}
                  </span>
                </div>
                <p className="text-xs text-slate-700 dark:text-surface-300 bg-white/80 dark:bg-surface-900/60 p-3 rounded-xl font-mono">
                  {waTestResult.content}
                </p>
                <div className="flex flex-wrap items-center gap-3">
                  <a
                    href={waTestResult.clickToChatUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1.5 transition shadow-2xs"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Open &amp; View in WhatsApp Web ({waTestResult.phone})
                  </a>
                  <span className="text-[11px] text-slate-500 dark:text-surface-400">
                    Dispatched from Business: <strong className="font-mono">{waTestResult.senderBusinessNumber}</strong>
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* TAB 2: TEAM COLLABORATION (MICROSOFT TEAMS OR ZOHO CLIQ)  */}
      {/* ========================================================= */}
      {activeTab === 'team' && (
        <div className="space-y-6">
          <form onSubmit={handleSaveTeam} className="space-y-6">
            <div className="bg-white dark:bg-surface-900 rounded-3xl p-6 border border-surface-200 dark:border-surface-800 shadow-sm space-y-6">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-surface-100 mb-1">
                  Choose Team Collaboration Platform
                </h3>
                <p className="text-xs text-slate-600 dark:text-surface-400">
                  Select either <strong>Microsoft Teams</strong> OR <strong>Zoho Cliq</strong> for your team&apos;s real-time renewal alerts.
                </p>
              </div>

              {/* Single Platform Radio Cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <label
                  onClick={() => setTeamForm({ ...teamForm, platform: 'teams' })}
                  className={`p-5 rounded-2xl border-2 cursor-pointer transition flex items-start gap-4 ${
                    teamForm.platform === 'teams'
                      ? 'border-indigo-500 bg-indigo-50/50 dark:bg-indigo-950/20 ring-2 ring-indigo-500/20 shadow-sm'
                      : 'border-surface-200 dark:border-surface-700 hover:bg-surface-50 dark:hover:bg-surface-800/50'
                  }`}
                >
                  <input
                    type="radio"
                    name="team_platform"
                    checked={teamForm.platform === 'teams'}
                    onChange={() => setTeamForm({ ...teamForm, platform: 'teams' })}
                    className="mt-1 accent-indigo-600"
                  />
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="w-6 h-6 rounded-lg bg-indigo-600 text-white font-bold flex items-center justify-center text-xs">
                        T
                      </span>
                      <span className="text-sm font-bold text-slate-900 dark:text-surface-100">Microsoft Teams</span>
                      {teamForm.platform === 'teams' && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 text-indigo-700 dark:bg-indigo-900/50 dark:text-indigo-300">
                          Active Channel
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-600 dark:text-surface-400">
                      Dispatches rich Adaptive Cards with renewal details, amount, due dates, and action buttons directly to your Teams channel.
                    </p>
                  </div>
                </label>

                <label
                  onClick={() => setTeamForm({ ...teamForm, platform: 'cliq' })}
                  className={`p-5 rounded-2xl border-2 cursor-pointer transition flex items-start gap-4 ${
                    teamForm.platform === 'cliq'
                      ? 'border-blue-500 bg-blue-50/50 dark:bg-blue-950/20 ring-2 ring-blue-500/20 shadow-sm'
                      : 'border-surface-200 dark:border-surface-700 hover:bg-surface-50 dark:hover:bg-surface-800/50'
                  }`}
                >
                  <input
                    type="radio"
                    name="team_platform"
                    checked={teamForm.platform === 'cliq'}
                    onChange={() => setTeamForm({ ...teamForm, platform: 'cliq' })}
                    className="mt-1 accent-blue-600"
                  />
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="w-6 h-6 rounded-lg bg-blue-600 text-white font-bold flex items-center justify-center text-xs">
                        C
                      </span>
                      <span className="text-sm font-bold text-slate-900 dark:text-surface-100">Zoho Cliq</span>
                      {teamForm.platform === 'cliq' && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-700 dark:bg-blue-900/50 dark:text-blue-300">
                          Active Channel
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-600 dark:text-surface-400">
                      Sends structured message cards to your Zoho Cliq channels via Incoming Webhooks.
                    </p>
                  </div>
                </label>
              </div>

              {/* Microsoft Teams Configuration Inputs */}
              {teamForm.platform === 'teams' && (
                <div className="p-5 rounded-2xl bg-indigo-50/30 dark:bg-indigo-950/10 border border-indigo-200/80 dark:border-indigo-500/30 space-y-4">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-indigo-900 dark:text-indigo-300">
                      Microsoft Teams Webhook &amp; Group API
                    </h4>
                    <span className="text-[11px] text-slate-500">Supports Office 365 Connector &amp; Power Automate</span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="md:col-span-2">
                      <label className="block text-xs font-semibold text-slate-700 dark:text-surface-300 mb-1.5">
                        Teams Incoming Webhook Connector URL <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="url"
                        value={teamForm.teamsWebhookUrl}
                        onChange={(e) => setTeamForm({ ...teamForm, teamsWebhookUrl: e.target.value })}
                        placeholder="https://marslab.webhook.office.com/webhookb2/..."
                        className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-surface-800 border border-surface-200 dark:border-surface-700 text-surface-900 dark:text-surface-100 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500 shadow-2xs"
                      />
                      <span className="text-[11px] text-slate-500 dark:text-surface-400 mt-1 block">
                        Get this from Teams Channel &gt; Connectors &gt; Incoming Webhook. (Leave empty to use built-in simulator).
                      </span>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-surface-300 mb-1.5">
                        Teams Group / Channel ID
                      </label>
                      <input
                        type="text"
                        value={teamForm.teamsGroupId}
                        onChange={(e) => setTeamForm({ ...teamForm, teamsGroupId: e.target.value })}
                        placeholder="General-Renewals"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-surface-800 border border-surface-200 dark:border-surface-700 text-surface-900 dark:text-surface-100 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500 shadow-2xs"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Zoho Cliq Configuration Inputs */}
              {teamForm.platform === 'cliq' && (
                <div className="p-5 rounded-2xl bg-blue-50/30 dark:bg-blue-950/10 border border-blue-200/80 dark:border-blue-500/30 space-y-4">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-blue-900 dark:text-blue-300">
                      Zoho Cliq Webhook &amp; Channel API
                    </h4>
                    <span className="text-[11px] text-slate-500">Supports Zoho Cliq Bots &amp; Webhooks</span>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-surface-300 mb-1.5">
                      Zoho Cliq Incoming Webhook URL <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="url"
                      value={teamForm.cliqWebhookUrl}
                      onChange={(e) => setTeamForm({ ...teamForm, cliqWebhookUrl: e.target.value })}
                      placeholder="https://cliq.zoho.com/api/v2/channelsbyname/renewals/incoming?zapikey=..."
                      className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-surface-800 border border-surface-200 dark:border-surface-700 text-surface-900 dark:text-surface-100 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-blue-500 shadow-2xs"
                    />
                    <span className="text-[11px] text-slate-500 dark:text-surface-400 mt-1 block">
                      From Zoho Cliq &gt; Bots &amp; Tools &gt; Incoming Webhooks.
                    </span>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-surface-100 dark:border-surface-800">
                <button
                  type="button"
                  disabled={testingTeam}
                  onClick={handleTestTeam}
                  className="px-5 py-2.5 rounded-xl text-xs font-bold bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-slate-800 dark:text-surface-100 border border-surface-200 dark:border-surface-700 transition cursor-pointer flex items-center gap-2 shadow-2xs"
                >
                  {testingTeam ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Zap className="w-4 h-4 text-indigo-500" />}
                  <span>Auto Connect &amp; Test Connection</span>
                </button>

                <button
                  type="submit"
                  disabled={saving}
                  className="px-6 py-2.5 rounded-xl text-xs font-bold bg-brand-500 hover:bg-brand-600 text-white transition cursor-pointer shadow-md shadow-brand-500/20 flex items-center gap-2"
                >
                  {saving ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                  <span>Save Channel Selection</span>
                </button>
              </div>
            </div>
          </form>

          {/* Test connection report */}
          {teamTestResult && (
            <div className="p-4 rounded-2xl bg-indigo-50/90 dark:bg-indigo-950/20 border border-indigo-200 dark:border-indigo-500/30 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-indigo-900 dark:text-indigo-200 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  Connection Verified: {teamTestResult.platform === 'teams' ? 'Microsoft Teams' : 'Zoho Cliq'}
                </span>
                <span className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
                  {teamTestResult.simulated ? 'Sandbox Test Simulator' : 'Live Webhook Connected'}
                </span>
              </div>
              <p className="text-xs text-slate-700 dark:text-surface-300">{teamTestResult.message}</p>
            </div>
          )}
        </div>
      )}

      {/* ========================================================= */}
      {/* TAB 3: STEP-BY-STEP GUIDELINES & DOWNLOADABLE PDF MANUAL  */}
      {/* ========================================================= */}
      {activeTab === 'finance' && (
        <FinanceIntegrationsTab token={token} onOpenManual={() => setActiveTab('guidelines')} />
      )}

      {activeTab === 'guidelines' && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-surface-900 rounded-3xl p-6 border border-surface-200 dark:border-surface-800 shadow-sm space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-surface-200 dark:border-surface-800 pb-4">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-surface-100 flex items-center gap-2">
                  <BookOpen className="w-5 h-5 text-brand-500" />
                  Channel Setup Documentation &amp; Step-by-Step Guidelines
                </h3>
                <p className="text-xs text-slate-600 dark:text-surface-400 mt-1">
                  Follow these step-by-step instructions to connect WhatsApp, Teams, Zoho Cliq and your finance application (Zoho Books, QuickBooks, Xero, ERPNext, Tally, SAP).
                </p>
              </div>

              <button
                onClick={handleDownloadPdf}
                className="px-4 py-2.5 rounded-xl text-xs font-bold bg-brand-500 hover:bg-brand-600 text-white transition cursor-pointer shadow-md shadow-brand-500/20 flex items-center gap-2 self-start sm:self-auto"
              >
                <Download className="w-4 h-4" />
                <span>Download / Print Integration Manual (PDF)</span>
              </button>
            </div>

            {/* Guide Sections */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Microsoft Teams Guide */}
              <div className="p-5 rounded-2xl bg-surface-50/70 dark:bg-surface-800/40 border border-surface-200 dark:border-surface-700/60 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-sm text-slate-900 dark:text-surface-100 flex items-center gap-2">
                    <span className="w-6 h-6 rounded-lg bg-indigo-600 text-white font-bold flex items-center justify-center text-xs">
                      T
                    </span>
                    Microsoft Teams Setup
                  </span>
                  <a
                    href="https://learn.microsoft.com/en-us/microsoftteams/platform/webhooks-and-connectors/how-to/add-incoming-webhook"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1"
                  >
                    <span>Docs</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>

                <ol className="text-xs text-slate-700 dark:text-surface-300 space-y-2 list-decimal list-inside leading-relaxed">
                  <li>Open Microsoft Teams and navigate to your team channel (e.g. <code>#renewals</code>).</li>
                  <li>Click the <strong>••• (More options)</strong> icon next to the channel name.</li>
                  <li>Select <strong>Connectors</strong> (or <strong>Workflows</strong> &gt; Post to channel when webhook is received).</li>
                  <li>Search for <strong>Incoming Webhook</strong> and click <strong>Add / Configure</strong>.</li>
                  <li>Provide a name like <code>MarsLab Renewal Alerts</code> and copy the Webhook URL.</li>
                  <li>Paste the URL into RMT Channel Integrations and click <strong>Auto Connect &amp; Test</strong>.</li>
                </ol>
              </div>

              {/* Zoho Cliq Guide */}
              <div className="p-5 rounded-2xl bg-surface-50/70 dark:bg-surface-800/40 border border-surface-200 dark:border-surface-700/60 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-sm text-slate-900 dark:text-surface-100 flex items-center gap-2">
                    <span className="w-6 h-6 rounded-lg bg-blue-600 text-white font-bold flex items-center justify-center text-xs">
                      C
                    </span>
                    Zoho Cliq Setup
                  </span>
                  <a
                    href="https://www.zoho.com/cliq/help/platform/incoming-webhooks.html"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1"
                  >
                    <span>Docs</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>

                <ol className="text-xs text-slate-700 dark:text-surface-300 space-y-2 list-decimal list-inside leading-relaxed">
                  <li>In Zoho Cliq, click your profile icon on the top right.</li>
                  <li>Select <strong>Bots &amp; Tools</strong> &gt; <strong>Incoming Webhooks</strong>.</li>
                  <li>Click <strong>Create Webhook</strong>.</li>
                  <li>Select your destination channel (e.g. <code>#renewals-updates</code>).</li>
                  <li>Copy the generated Webhook URL and paste it into the Zoho Cliq field in RMT.</li>
                  <li>Click <strong>Auto Connect &amp; Test</strong> to verify the broadcast.</li>
                </ol>
              </div>

              {/* WhatsApp Cloud API Guide */}
              <div className="md:col-span-2 p-5 rounded-2xl bg-surface-50/70 dark:bg-surface-800/40 border border-surface-200 dark:border-surface-700/60 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-sm text-slate-900 dark:text-surface-100 flex items-center gap-2">
                    <Smartphone className="w-5 h-5 text-emerald-600" />
                    Meta WhatsApp Business Cloud API Setup
                  </span>
                  <a
                    href="https://developers.facebook.com/docs/whatsapp/cloud-api/get-started"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline flex items-center gap-1"
                  >
                    <span>Meta Portal</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs text-slate-700 dark:text-surface-300">
                  <div className="p-3 bg-white dark:bg-surface-900 rounded-xl border border-surface-200 dark:border-surface-700">
                    <strong className="block text-slate-900 dark:text-white mb-1">Step 1: Meta Developer App</strong>
                    Go to <code>developers.facebook.com</code>, click Create App, and select the Business category.
                  </div>
                  <div className="p-3 bg-white dark:bg-surface-900 rounded-xl border border-surface-200 dark:border-surface-700">
                    <strong className="block text-slate-900 dark:text-white mb-1">Step 2: WhatsApp Product</strong>
                    Add WhatsApp to the app. In <em>API Setup</em>, copy the <strong>Phone Number ID</strong> and <strong>Access Token</strong>.
                  </div>
                  <div className="p-3 bg-white dark:bg-surface-900 rounded-xl border border-surface-200 dark:border-surface-700">
                    <strong className="block text-slate-900 dark:text-white mb-1">Step 3: Connect Business Number</strong>
                    Set business number <code>9498540135</code> in RMT and dispatch sandbox test to client <code>9003162394</code>.
                  </div>
                </div>
              </div>

              <FinanceManualCards />
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* TAB 4: SANDBOX RENEWAL LIVE TESTER                        */}
      {/* ========================================================= */}
      {activeTab === 'sandbox-test' && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-surface-900 rounded-3xl p-6 border border-surface-200 dark:border-surface-800 shadow-sm space-y-5">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-surface-100 flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-amber-500" />
                Demo Renewal Records with Client WhatsApp (9003162394)
              </h3>
              <p className="text-xs text-slate-600 dark:text-surface-400 mt-1">
                These renewal records have been bound to client receiver WhatsApp <strong>9003162394</strong> for live testing in the sandbox.
              </p>
            </div>

            {/* Renewals Table */}
            <div className="overflow-x-auto rounded-2xl border border-surface-200 dark:border-surface-800">
              <table className="w-full text-left text-xs">
                <thead className="bg-surface-50 dark:bg-surface-800/60 border-b border-surface-200 dark:border-surface-800 text-slate-700 dark:text-surface-300 font-bold">
                  <tr>
                    <th className="py-3 px-4">Record ID</th>
                    <th className="py-3 px-4">Client Name</th>
                    <th className="py-3 px-4">Service</th>
                    <th className="py-3 px-4">Renewal Date</th>
                    <th className="py-3 px-4">Value</th>
                    <th className="py-3 px-4">Client WhatsApp</th>
                    <th className="py-3 px-4 text-right">Instant Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-100 dark:divide-surface-800 text-slate-800 dark:text-surface-200">
                  {demoRenewals.map((r) => (
                    <tr key={r.id} className="hover:bg-surface-50/50 dark:hover:bg-surface-800/30 transition">
                      <td className="py-3 px-4 font-mono font-bold text-brand-600 dark:text-brand-400">
                        {r.unique_id}
                      </td>
                      <td className="py-3 px-4 font-semibold">{r.client_name}</td>
                      <td className="py-3 px-4">{r.service}</td>
                      <td className="py-3 px-4 font-mono">{r.renewal_date}</td>
                      <td className="py-3 px-4 font-bold">₹{Number(r.value || 0).toLocaleString('en-IN')}</td>
                      <td className="py-3 px-4">
                        <span className="px-2.5 py-1 rounded-full text-[11px] font-mono font-bold bg-emerald-50 text-emerald-700 border border-emerald-300 dark:bg-emerald-500/10 dark:text-emerald-400 dark:border-emerald-500/30 flex items-center gap-1 w-max">
                          <Smartphone className="w-3 h-3 text-emerald-600" />
                          {r.contact_number}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          disabled={dispatchingId === r.id}
                          onClick={() => handleDispatchRenewal(r.id)}
                          className="px-3.5 py-1.5 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white transition cursor-pointer inline-flex items-center gap-1.5 shadow-2xs"
                        >
                          {dispatchingId === r.id ? (
                            <RefreshCw className="w-3 h-3 animate-spin" />
                          ) : (
                            <Send className="w-3 h-3" />
                          )}
                          <span>Trigger WhatsApp Reminder</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                  {demoRenewals.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-400">
                        No demo renewal records found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Last Dispatch Report */}
            {lastDispatchedLog && (
              <div className="p-4 rounded-2xl bg-emerald-50/90 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-500/30 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    Renewal Reminder Triggered &amp; Dispatched!
                  </span>
                  <span className="text-[11px] font-mono text-emerald-700">
                    Client: {lastDispatchedLog.renewal.client_name} ({lastDispatchedLog.renewal.contact_number})
                  </span>
                </div>
                <div className="p-3 bg-white/80 dark:bg-surface-900/60 rounded-xl text-xs font-mono space-y-1">
                  <div><strong>WhatsApp Content:</strong> {lastDispatchedLog.whatsapp.content}</div>
                  <div><strong>Business Sender:</strong> {lastDispatchedLog.whatsapp.senderBusinessNumber}</div>
                  <div><strong>Team Channel Alert:</strong> Sent to {teamForm.platform === 'teams' ? 'Microsoft Teams' : 'Zoho Cliq'}</div>
                </div>
                <div className="flex items-center gap-3">
                  <a
                    href={lastDispatchedLog.whatsapp.clickToChatUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1.5 transition shadow-2xs"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Launch Client WhatsApp Web (9003162394)
                  </a>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
