import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import toast from 'react-hot-toast';
import {
  LayoutGrid,
  Sparkles,
  TrendingUp,
  Target,
  ShieldAlert,
  DollarSign,
  Check,
  RefreshCw,
  Wand2,
  ArrowUp,
  ArrowDown,
  Eye,
  AlertCircle,
  ShieldCheck,
  Sliders,
  CheckCircle2,
  Lock,
  Plus,
  Trash2,
  HelpCircle,
  Maximize2,
  Palette,
  BarChart3,
  Calendar,
  Layers,
  Search,
} from 'lucide-react';
import { confirmDialog } from '../ConfirmHost';
import LiveDashboardMockupPreview from './LiveDashboardMockupPreview';

const THEME_ACCENTS = [
  { id: 'brand', label: 'Brand Violet', bg: 'bg-[#611c69]' },
  { id: 'indigo', label: 'Indigo Velocity', bg: 'bg-indigo-600' },
  { id: 'emerald', label: 'Emerald Growth', bg: 'bg-emerald-600' },
  { id: 'amber', label: 'Amber Warmth', bg: 'bg-amber-500' },
  { id: 'slate', label: 'Slate Modern', bg: 'bg-slate-700' },
];

const TEMPLATE_ICONS = {
  TrendingUp: TrendingUp,
  Target: Target,
  ShieldAlert: ShieldAlert,
  DollarSign: DollarSign,
  Sparkles: Sparkles,
};

const SAMPLE_PROMPTS = [
  {
    title: 'Sales Quota & Deals Due',
    prompt: 'I am a sales rep focusing on closing renewals due this week, quotes sent, and high priority follow-ups.',
    icon: '🎯',
  },
  {
    title: 'Executive High-Velocity',
    prompt: 'Give me an executive dashboard showing 12-month revenue velocity, renewal conversion rate, and product spread.',
    icon: '📈',
  },
  {
    title: 'Risk Guardian & Overdue',
    prompt: 'I want a risk monitoring dashboard highlighting overdue contracts, churn warnings, and pending client approvals.',
    icon: '🛡️',
  },
  {
    title: 'Collections & Unpaid Invoices',
    prompt: 'Show me billing recovery with unpaid invoices, payment status, and revenue collected this month.',
    icon: '💰',
  },
  {
    title: 'Minimalist Focus Deck',
    prompt: 'I want a simple distraction-free view with only my urgent tasks and urgent renewal counts.',
    icon: '⚡',
  },
];

export default function CustomDashboardStudio() {
  const { user, token, getValidToken } = useAuth();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);

  // Studio State
  const [config, setConfig] = useState(null);
  const [availableWidgets, setAvailableWidgets] = useState([]);
  const [standardTemplates, setStandardTemplates] = useState([]);
  const [activeCategory, setActiveCategory] = useState('all');
  const [widgetSearch, setWidgetSearch] = useState('');
  const [liveStats, setLiveStats] = useState(null);

  // AI Intelligence Layer State
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiResult, setAiResult] = useState(null);

  const getAuthToken = async () => {
    try {
      if (getValidToken) {
        const fresh = await getValidToken();
        if (fresh) return fresh;
      }
    } catch {
      // fallback to active token
    }
    return token;
  };

  // Fetch initial config
  const fetchConfig = async () => {
    setLoading(true);
    try {
      let activeToken = await getAuthToken();
      let res = await fetch('/api/dashboard/custom-config', {
        headers: {
          Authorization: `Bearer ${activeToken}`,
          'Content-Type': 'application/json',
        },
      });

      // If token expired / unauthorized, attempt silent refresh retry
      if ((res.status === 401 || res.status === 403) && getValidToken) {
        const freshToken = await getValidToken();
        if (freshToken && freshToken !== activeToken) {
          activeToken = freshToken;
          res = await fetch('/api/dashboard/custom-config', {
            headers: {
              Authorization: `Bearer ${activeToken}`,
              'Content-Type': 'application/json',
            },
          });
        }
      }

      if (!res.ok) throw new Error('Failed to load custom dashboard config.');
      const data = await res.json();
      setConfig(data.config || {});
      setAvailableWidgets(data.availableWidgets || []);
      setStandardTemplates(data.standardTemplates || []);

      // Preload real-time stats for ultra-realistic live mockup preview
      fetch('/api/dashboard/stats', {
        headers: { Authorization: `Bearer ${activeToken}` },
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((sData) => {
          if (sData) setLiveStats(sData);
        })
        .catch(() => {});
    } catch (err) {
      console.error(err);
      // Resilient fallback: ensure studio never stays broken with 0 widgets
      const defaultTmpl = user?.role === 'dept_admin' ? 'risk_guardian' : user?.role === 'user' ? 'sales_closer' : 'executive_velocity';
      const defaultWidgets = user?.role === 'dept_admin'
        ? ['kpi_priority_pulse', 'table_overdue_contracts', 'table_pending_approvals', 'chart_status_breakdown', 'chart_monthly_trend']
        : user?.role === 'user'
        ? ['kpi_pipeline_health', 'kpi_priority_pulse', 'table_action_queue', 'table_due_this_week', 'chart_status_breakdown']
        : ['kpi_revenue_velocity', 'kpi_priority_pulse', 'chart_monthly_trend', 'chart_service_distribution', 'table_action_queue'];

      setConfig((prev) => prev || {
        isEnabled: false,
        activeTemplate: defaultTmpl,
        templateName: defaultTmpl === 'risk_guardian' ? 'Operations & Risk Guardian' : defaultTmpl === 'sales_closer' ? 'Sales Quota & Pipeline Closer' : 'Executive Velocity',
        themeAccent: user?.role === 'dept_admin' ? 'amber' : user?.role === 'user' ? 'indigo' : 'brand',
        density: user?.role === 'dept_admin' ? 'compact' : 'comfortable',
        widgets: defaultWidgets,
        customTitle: `${user?.fullName || 'User'}'s Custom Workspace`,
        quickFilters: { dateRange: 'all', status: 'all' },
      });
      toast.error('Could not sync custom dashboard from server. Loaded safe role layout.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let isMounted = true;
    if (token) {
      fetchConfig();
    }
    return () => {
      isMounted = false;
    };
  }, [token]);

  // Handle Save
  const handleSaveConfig = async (overrideConfig) => {
    const payloadToSave = overrideConfig || config;
    if (!payloadToSave) return;
    setSaving(true);
    try {
      const activeToken = await getAuthToken();
      const res = await fetch('/api/dashboard/custom-config', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${activeToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payloadToSave),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save configuration.');
      toast.success(data.message || 'Custom dashboard updated successfully!');
      if (data.config) setConfig(data.config);
    } catch (err) {
      console.error(err);
      toast.error(err.message || 'Error saving dashboard.');
    } finally {
      setSaving(false);
    }
  };

  // Handle Reset
  const handleReset = async () => {
    const confirmed = await confirmDialog({
      title: 'Reset Custom Dashboard?',
      message: 'This will restore the standard default dashboard layout tailored for your role.',
      confirmText: 'Reset to Default',
      tone: 'danger',
    });
    if (!confirmed) return;

    setResetting(true);
    try {
      const activeToken = await getAuthToken();
      const res = await fetch('/api/dashboard/custom-config', {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${activeToken}`,
        },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to reset.');
      toast.success('Dashboard restored to default layout.');
      if (data.config) setConfig(data.config);
      setAiResult(null);
    } catch (err) {
      toast.error(err.message || 'Failed to reset.');
    } finally {
      setResetting(false);
    }
  };

  // Handle Apply Template
  const handleSelectTemplate = (template) => {
    const allowedWidgetIds = availableWidgets.map((w) => w.id);
    const safeWidgets = template.widgets.filter((wId) => allowedWidgetIds.includes(wId));

    const updated = {
      ...config,
      activeTemplate: template.id,
      templateName: template.name,
      themeAccent: template.themeAccent || 'brand',
      density: template.density || 'comfortable',
      widgets: safeWidgets,
    };
    setConfig(updated);
    toast.success(`Applied "${template.name}" template.`);
  };

  // Handle Toggle Widget
  const handleToggleWidget = (widgetId) => {
    if (!config) return;
    const currentList = Array.isArray(config.widgets) ? [...config.widgets] : [];
    const exists = currentList.includes(widgetId);

    let updatedList;
    if (exists) {
      if (currentList.length <= 1) {
        return toast.error('You must keep at least one widget active.');
      }
      updatedList = currentList.filter((id) => id !== widgetId);
    } else {
      updatedList = [...currentList, widgetId];
    }

    setConfig({ ...config, widgets: updatedList });
  };

  // Handle Reorder Widget
  const handleMoveWidget = (index, direction) => {
    if (!config || !Array.isArray(config.widgets)) return;
    const list = [...config.widgets];
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= list.length) return;

    const temp = list[index];
    list[index] = list[targetIndex];
    list[targetIndex] = temp;

    setConfig({ ...config, widgets: list });
  };

  // Handle AI Intelligence Suggestion
  const handleRunAiAssistant = async () => {
    if (!aiPrompt.trim()) {
      return toast.error('Please enter a description or click a sample prompt.');
    }
    setAiLoading(true);
    setAiResult(null);

    try {
      const activeToken = await getAuthToken();
      const res = await fetch('/api/dashboard/ai-suggest', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${activeToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ prompt: aiPrompt }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'AI generation failed.');

      setAiResult(data);
      toast.success('AI synthesized a tailored dashboard!');
    } catch (err) {
      console.error(err);
      toast.error(err.message || 'AI assistant encountered an issue.');
    } finally {
      setAiLoading(false);
    }
  };

  // Apply AI Suggestion
  const handleApplyAiSuggestion = () => {
    if (!aiResult?.suggestedConfig) return;
    const updated = {
      ...config,
      ...aiResult.suggestedConfig,
    };
    setConfig(updated);
    toast.success('Applied AI customized layout! Click "Save Changes" to keep it.');
  };

  if (loading) {
    return (
      <div className="card p-12 text-center border-slate-200/80 dark:border-white/10 shadow-xl flex flex-col items-center justify-center space-y-4">
        <div className="w-10 h-10 border-4 border-brand-500 border-t-transparent rounded-full animate-spin" />
        <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Loading your custom dashboard workspace...</p>
      </div>
    );
  }

  const activeWidgetList = config?.widgets || [];
  const filteredWidgets = availableWidgets.filter((w) => {
    if (activeCategory !== 'all' && w.category !== activeCategory) return false;
    if (widgetSearch.trim()) {
      const q = widgetSearch.toLowerCase();
      return (
        w.title.toLowerCase().includes(q) ||
        w.description.toLowerCase().includes(q) ||
        w.tags?.some((t) => t.toLowerCase().includes(q))
      );
    }
    return true;
  });

  return (
    <div className="space-y-8 animate-fade-in">
      {/* ── HEADER & PRIMARY TOGGLE CARD ───────────────────────────────────────── */}
      <div className="card p-6 border-slate-200/80 dark:border-white/10 shadow-xl relative overflow-hidden">
        <div className="absolute top-0 right-0 w-96 h-96 bg-brand-500/5 rounded-full blur-3xl -z-10 pointer-events-none" />

        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 pb-6 border-b border-slate-200/60 dark:border-white/10">
          <div className="flex items-start gap-3.5">
            <div className="p-3 bg-brand-500/10 text-brand-600 dark:text-brand-400 rounded-2xl border border-brand-500/20 shadow-sm mt-0.5">
              <LayoutGrid className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2.5">
                <h2 className="text-lg font-black text-slate-900 dark:text-white tracking-tight">
                  Custom Dashboard Studio & AI Workspace
                </h2>
                <span className="px-2 py-0.5 text-[10px] font-black uppercase tracking-wider bg-gradient-to-r from-brand-500 to-indigo-600 text-white rounded-full shadow-xs">
                  Intelligent Layer
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-medium mt-1 max-w-2xl leading-relaxed">
                Design your bespoke operational dashboard. Choose widgets, apply curated online templates, or describe what you need in plain English. Your role permissions strictly protect sensitive data.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              onClick={handleReset}
              disabled={resetting || saving}
              className="btn-secondary text-xs px-3.5 py-2.5 flex items-center gap-2 text-slate-600 dark:text-slate-300 hover:text-rose-600 dark:hover:text-rose-400 transition"
              title="Reset to default role dashboard"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${resetting ? 'animate-spin' : ''}`} />
              <span>Reset Default</span>
            </button>

            <button
              onClick={() => handleSaveConfig()}
              disabled={saving || resetting}
              className="btn-primary text-xs px-5 py-2.5 flex items-center gap-2 shadow-lg shadow-brand-500/20 font-bold"
            >
              <Check className="w-4 h-4" />
              <span>{saving ? 'Saving...' : 'Save Configuration'}</span>
            </button>
          </div>
        </div>

        {/* Primary Activation Switch */}
        <div className="mt-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-2xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200/80 dark:border-white/10">
          <div className="flex items-center gap-3">
            <div className={`p-2 rounded-xl transition ${config?.isEnabled ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' : 'bg-slate-200 dark:bg-zinc-800 text-slate-500'}`}>
              <Eye className="w-4 h-4" />
            </div>
            <div>
              <p className="text-xs font-black text-slate-900 dark:text-white">
                Set Custom Dashboard as Default View
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {config?.isEnabled
                  ? 'Your customized dashboard will be shown whenever you open the Dashboard page.'
                  : 'Currently showing your standard role layout. Toggle ON to activate your custom view.'}
              </p>
            </div>
          </div>

          <label className="relative inline-flex items-center cursor-pointer flex-shrink-0">
            <input
              type="checkbox"
              checked={Boolean(config?.isEnabled)}
              onChange={(e) => setConfig({ ...config, isEnabled: e.target.checked })}
              className="sr-only peer"
            />
            <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer dark:bg-zinc-800 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all dark:border-zinc-600 peer-checked:bg-brand-600"></div>
          </label>
        </div>

        {/* Dashboard Customization Bar: Title, Theme & Density */}
        <div className="mt-4 pt-4 border-t border-slate-200/60 dark:border-white/10 grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* Custom Title */}
          <div>
            <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1.5">
              Dashboard Title Banner
            </label>
            <input
              type="text"
              value={config?.customTitle || ''}
              onChange={(e) => setConfig({ ...config, customTitle: e.target.value })}
              placeholder={`${user?.fullName || 'User'}'s Custom Workspace`}
              className="w-full text-xs px-3 py-2 rounded-xl bg-slate-50 dark:bg-zinc-800/80 border border-slate-200 dark:border-zinc-700 text-slate-900 dark:text-white focus:ring-1 focus:ring-brand-500"
            />
          </div>

          {/* Theme Accent */}
          <div>
            <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1.5">
              Theme Accent
            </label>
            <div className="flex items-center gap-1.5 flex-wrap">
              {THEME_ACCENTS.map((t) => {
                const isSelected = (config?.themeAccent || 'brand') === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setConfig({ ...config, themeAccent: t.id })}
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition cursor-pointer ${
                      isSelected
                        ? 'border-brand-500 bg-brand-50 dark:bg-brand-950/40 text-brand-600 dark:text-brand-300 shadow-2xs'
                        : 'border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-400 hover:border-slate-300'
                    }`}
                  >
                    <span className={`w-2.5 h-2.5 rounded-full ${t.bg}`} />
                    <span>{t.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Density */}
          <div>
            <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1.5">
              Layout Density
            </label>
            <div className="flex items-center gap-2">
              {['comfortable', 'compact'].map((d) => {
                const isSelected = (config?.density || 'comfortable') === d;
                return (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setConfig({ ...config, density: d })}
                    className={`flex-1 capitalize text-center py-1.5 rounded-xl text-[11px] font-bold border transition cursor-pointer ${
                      isSelected
                        ? 'border-brand-500 bg-brand-500 text-white shadow-xs'
                        : 'border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-400 hover:border-slate-300'
                    }`}
                  >
                    {d}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* ── REAL-TIME LIVE DASHBOARD PREVIEW VIEWPORT ─────────────────────────── */}
      <div className="card p-6 border-slate-200/80 dark:border-white/10 shadow-xl space-y-4 relative overflow-hidden bg-gradient-to-b from-slate-900/5 to-transparent">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200/60 dark:border-white/10">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-black text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
                <Eye className="w-4 h-4 text-brand-500" />
                Live Dashboard Viewport Preview
              </h3>
              <span className="px-2 py-0.5 text-[9px] font-black uppercase tracking-wider bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 rounded-full border border-emerald-500/20">
                Real-Time Simulated Mockup
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              See exactly how your custom dashboard will appear on the main screen. Any widget additions, removals, or reordering update here instantaneously.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                document.getElementById('widget-catalog-section')?.scrollIntoView({ behavior: 'smooth' });
              }}
              className="text-xs font-bold px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-slate-300 hover:bg-brand-500 hover:text-white transition flex items-center gap-1.5 cursor-pointer shadow-2xs"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add / Remove Widgets</span>
            </button>
          </div>
        </div>

        {/* Live Mockup Canvas */}
        <LiveDashboardMockupPreview
          config={config}
          availableWidgets={availableWidgets}
          user={user}
          statsData={liveStats}
          onRemoveWidget={handleToggleWidget}
          onAddWidget={handleToggleWidget}
          onMoveWidget={handleMoveWidget}
          onUpdateConfig={setConfig}
          onSaveConfig={handleSaveConfig}
          saving={saving}
          onScrollToCatalog={() => {
            document.getElementById('widget-catalog-section')?.scrollIntoView({ behavior: 'smooth' });
          }}
        />
      </div>

      {/* ── SECTION 1: AI INTELLIGENCE LAYER ─────────────────────────────────── */}
      <div className="card p-6 border-slate-200/80 dark:border-white/10 shadow-xl bg-gradient-to-b from-white to-brand-50/20 dark:from-slate-900 dark:to-brand-950/20 relative overflow-hidden border-2 border-brand-500/20">
        <div className="flex items-center justify-between pb-4 mb-4 border-b border-slate-200/60 dark:border-white/10">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-gradient-to-br from-brand-500 to-indigo-600 text-white rounded-xl shadow-md shadow-brand-500/20">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-black text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
                Natural Language AI Dashboard Generator
                <span className="px-2 py-0.5 text-[9px] font-bold bg-brand-500/10 text-brand-600 dark:text-brand-400 rounded-md border border-brand-500/20">
                  Instant Prompt
                </span>
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Describe in normal English what you want to see. The intelligent engine parses your intent and configures an optimal dashboard tailored to your exact role.
              </p>
            </div>
          </div>
        </div>

        <div className="space-y-4">
          <div className="relative">
            <textarea
              rows={3}
              value={aiPrompt}
              onChange={(e) => setAiPrompt(e.target.value)}
              placeholder="e.g., I'm a sales rep. I need to focus on renewals due this week, quotes sent, and quick calls to clients..."
              className="w-full text-xs p-3.5 rounded-2xl bg-white dark:bg-zinc-900/90 border border-slate-200 dark:border-zinc-800 focus:ring-2 focus:ring-brand-500/30 focus:border-brand-500 text-slate-900 dark:text-white shadow-inner resize-none transition"
            />
            <div className="flex flex-wrap items-center justify-between gap-3 mt-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] font-bold text-slate-400 dark:text-slate-500 mr-1 flex items-center gap-1">
                  <Wand2 className="w-3 h-3 text-brand-500" /> Samples:
                </span>
                {SAMPLE_PROMPTS.map((sp, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setAiPrompt(sp.prompt)}
                    className="text-[10px] font-semibold px-2 py-1 rounded-lg bg-white/80 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 border border-slate-200/80 dark:border-zinc-700/80 hover:border-brand-500/50 hover:text-brand-600 dark:hover:text-brand-400 transition cursor-pointer shadow-2xs"
                  >
                    <span>{sp.icon}</span> {sp.title}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={handleRunAiAssistant}
                disabled={aiLoading || !aiPrompt.trim()}
                className="btn-primary text-xs px-4 py-2 flex items-center gap-2 font-bold shadow-md shadow-brand-500/20"
              >
                <Sparkles className={`w-3.5 h-3.5 ${aiLoading ? 'animate-spin' : ''}`} />
                <span>{aiLoading ? 'Analyzing & Building...' : 'Generate with AI'}</span>
              </button>
            </div>
          </div>

          {/* AI Result Card */}
          {aiResult && (
            <div className="p-4 rounded-2xl bg-white/90 dark:bg-zinc-900/90 border border-brand-500/30 shadow-lg animate-fade-in space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-zinc-800">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                  <span className="text-xs font-black text-slate-900 dark:text-white">
                    Suggested Layout: {aiResult.suggestedConfig?.templateName || 'Tailored Workspace'}
                  </span>
                  <span className="px-2 py-0.5 text-[10px] font-bold bg-brand-500/10 text-brand-600 dark:text-brand-400 rounded-full">
                    {aiResult.selectedWidgetsCount} Widgets Selected
                  </span>
                </div>

                <button
                  type="button"
                  onClick={handleApplyAiSuggestion}
                  className="px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white transition flex items-center gap-1.5 shadow-md shadow-emerald-600/20 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Apply AI Layout</span>
                </button>
              </div>

              <p className="text-xs text-slate-600 dark:text-zinc-300 leading-relaxed">
                {aiResult.promptInterpretation?.rationale}
              </p>

              {/* RBAC Advisory Notice */}
              {aiResult.promptInterpretation?.securityAdvisory && (
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-start gap-2 text-amber-800 dark:text-amber-300 text-xs">
                  <ShieldCheck className="w-4 h-4 text-amber-600 dark:text-amber-400 flex-shrink-0 mt-0.5" />
                  <div>
                    <span className="font-bold">Role Safeguard Active: </span>
                    {aiResult.promptInterpretation.securityAdvisory}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* ── SECTION 2: CURATED ONLINE TEMPLATES ─────────────────────────────── */}
      <div className="card p-6 border-slate-200/80 dark:border-white/10 shadow-xl space-y-4">
        <div className="flex items-center justify-between pb-4 border-b border-slate-200/60 dark:border-white/10">
          <div>
            <h3 className="text-sm font-black text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
              <Layers className="w-4 h-4 text-brand-500" />
              Standard Curated Templates
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Choose from industry-standard dashboard archetypes inspired by top enterprise platforms.
            </p>
          </div>
          <span className="text-[11px] font-bold text-slate-400 dark:text-slate-500">
            {standardTemplates.length} Archetypes Available
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {standardTemplates.map((template) => {
            const IconComp = TEMPLATE_ICONS[template.icon] || LayoutGrid;
            const isSelected = config?.activeTemplate === template.id;

            return (
              <div
                key={template.id}
                onClick={() => handleSelectTemplate(template)}
                className={`p-4 rounded-2xl border transition-all cursor-pointer relative flex flex-col justify-between group ${
                  isSelected
                    ? 'bg-brand-500/5 dark:bg-brand-500/10 border-brand-500 ring-2 ring-brand-500/20 shadow-md'
                    : 'bg-white/60 dark:bg-zinc-900/60 border-slate-200/80 dark:border-white/10 hover:border-brand-500/40 hover:bg-white dark:hover:bg-zinc-900'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2.5">
                    <div className="flex items-center gap-2">
                      <div className={`p-2 rounded-xl transition ${isSelected ? 'bg-brand-500 text-white' : 'bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 group-hover:text-brand-500'}`}>
                        <IconComp className="w-4 h-4" />
                      </div>
                      <span className="text-xs font-black text-slate-900 dark:text-white">
                        {template.name}
                      </span>
                    </div>
                    {isSelected && (
                      <span className="w-5 h-5 rounded-full bg-brand-500 text-white flex items-center justify-center text-[10px]">
                        <Check className="w-3 h-3" />
                      </span>
                    )}
                  </div>

                  <span className="inline-block px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider rounded-md bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 border border-slate-200 dark:border-zinc-700 mb-2">
                    {template.badge}
                  </span>

                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed line-clamp-2">
                    {template.description}
                  </p>
                </div>

                <div className="mt-4 pt-3 border-t border-slate-100 dark:border-zinc-800/80 flex items-center justify-between text-[10px] text-slate-400 font-semibold">
                  <span>{template.widgets.length} Widgets</span>
                  <span className="capitalize">{template.density} density</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* ── SECTION 3: WIDGET REORDER & ACTIVE STACK ─────────────────────────── */}
      <div className="card p-6 border-slate-200/80 dark:border-white/10 shadow-xl space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200/60 dark:border-white/10">
          <div>
            <h3 className="text-sm font-black text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
              <Sliders className="w-4 h-4 text-brand-500" />
              Active Widgets & Display Order
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              These widgets will appear on your dashboard. Use arrows to reorder or remove.
            </p>
          </div>
          <span className="text-xs font-bold px-2.5 py-1 rounded-lg bg-brand-500/10 text-brand-600 dark:text-brand-400 border border-brand-500/20">
            {activeWidgetList.length} Active on Dashboard
          </span>
        </div>

        <div className="space-y-2">
          {activeWidgetList.map((wId, idx) => {
            const widget = availableWidgets.find((w) => w.id === wId);
            if (!widget) return null;

            return (
              <div
                key={wId}
                className="p-3 rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 flex items-center justify-between gap-4 shadow-2xs hover:border-brand-500/30 transition"
              >
                <div className="flex items-center gap-3">
                  <span className="w-6 h-6 rounded-lg bg-slate-100 dark:bg-zinc-800 text-slate-500 text-xs font-bold flex items-center justify-center">
                    {idx + 1}
                  </span>
                  <div>
                    <div className="flex items-center gap-2">
                      <p className="text-xs font-black text-slate-900 dark:text-white">{widget.title}</p>
                      <span className="px-1.5 py-0.2 text-[9px] font-bold uppercase rounded bg-slate-100 dark:bg-zinc-800 text-slate-500">
                        {widget.category}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1">{widget.description}</p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 flex-shrink-0">
                  <button
                    type="button"
                    onClick={() => handleMoveWidget(idx, -1)}
                    disabled={idx === 0}
                    className="p-1 rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-100 dark:hover:text-white dark:hover:bg-zinc-800 disabled:opacity-30 disabled:pointer-events-none transition cursor-pointer"
                    title="Move Up"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => handleMoveWidget(idx, 1)}
                    disabled={idx === activeWidgetList.length - 1}
                    className="p-1 rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-100 dark:hover:text-white dark:hover:bg-zinc-800 disabled:opacity-30 disabled:pointer-events-none transition cursor-pointer"
                    title="Move Down"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => handleToggleWidget(wId)}
                    className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition cursor-pointer"
                    title="Remove Widget"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* ── SECTION 4: FULL WIDGET LIBRARY & TOGGLE CATALOG ─────────────────── */}
      <div id="widget-catalog-section" className="card p-6 border-slate-200/80 dark:border-white/10 shadow-xl space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200/60 dark:border-white/10">
          <div>
            <h3 className="text-sm font-black text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
              <LayoutGrid className="w-4 h-4 text-brand-500" />
              Available Widget Catalog
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Turn individual widgets on or off. Only widgets permitted by your account role are visible.
            </p>
          </div>

          {/* Search & Category Filter */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3 h-3 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={widgetSearch}
                onChange={(e) => setWidgetSearch(e.target.value)}
                placeholder="Search widgets..."
                className="text-xs pl-7 pr-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-zinc-800 border-none text-slate-900 dark:text-white focus:ring-1 focus:ring-brand-500"
              />
            </div>

            <div className="flex rounded-xl bg-slate-100 dark:bg-zinc-800 p-0.5 text-xs font-bold">
              {['all', 'kpi', 'chart', 'table'].map((cat) => (
                <button
                  key={cat}
                  onClick={() => setActiveCategory(cat)}
                  className={`px-2.5 py-1 rounded-lg uppercase tracking-wider text-[10px] transition cursor-pointer ${
                    activeCategory === cat
                      ? 'bg-white dark:bg-zinc-900 text-brand-600 dark:text-brand-400 shadow-2xs'
                      : 'text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {filteredWidgets.map((widget) => {
            const isActive = activeWidgetList.includes(widget.id);

            return (
              <div
                key={widget.id}
                onClick={() => handleToggleWidget(widget.id)}
                className={`p-4 rounded-2xl border transition cursor-pointer flex items-start justify-between gap-3 ${
                  isActive
                    ? 'bg-brand-500/5 dark:bg-brand-500/10 border-brand-500/50 shadow-2xs'
                    : 'bg-white/60 dark:bg-zinc-900/60 border-slate-200/80 dark:border-zinc-800 opacity-70 hover:opacity-100 hover:border-slate-300'
                }`}
              >
                <div className="space-y-1 pr-2">
                  <div className="flex items-center gap-2">
                    <p className="text-xs font-black text-slate-900 dark:text-white">{widget.title}</p>
                    <span className="px-1.5 py-0.2 text-[9px] font-bold uppercase rounded bg-slate-100 dark:bg-zinc-800 text-slate-500">
                      {widget.category}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    {widget.description}
                  </p>
                </div>

                <div className="pt-0.5 flex-shrink-0">
                  <div
                    className={`w-6 h-6 rounded-lg flex items-center justify-center transition ${
                      isActive ? 'bg-brand-500 text-white shadow-xs' : 'bg-slate-200 dark:bg-zinc-800 text-transparent'
                    }`}
                  >
                    <Check className="w-3.5 h-3.5" />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
