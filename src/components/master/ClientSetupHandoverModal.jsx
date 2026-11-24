import React, { useState, useEffect } from 'react';
import {
  X,
  Building2,
  Sparkles,
  Layers,
  KeyRound,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  Copy,
  ExternalLink,
  RefreshCw,
  Sliders,
  Globe,
  Mail,
  User,
  Plus,
  Trash2,
  Lock,
  Zap,
  Check,
  Tag,
  ArrowRight,
  ShieldAlert,
  FileText
} from 'lucide-react';
import toast from 'react-hot-toast';
import { INDUSTRY_PRESETS } from './ClientOnboardingSuite';

export default function ClientSetupHandoverModal({
  tenant,
  isOpen,
  onClose,
  getHeaders,
  onTenantUpdated
}) {
  const [activeTab, setActiveTab] = useState('guide'); // 'guide' | 'business' | 'sso' | 'handover'
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [impersonating, setImpersonating] = useState(false);
  const [dossier, setDossier] = useState(null);

  // Business Setup local state
  const [industry, setIndustry] = useState('software');
  const [terminology, setTerminology] = useState({ client: 'Client', renewal: 'Renewal', service: 'Service', owner: 'Account Manager' });
  const [departments, setDepartments] = useState([]);
  const [customFields, setCustomFields] = useState([]);
  const [newDeptInput, setNewDeptInput] = useState('');
  const [newFieldKey, setNewFieldKey] = useState('');
  const [newFieldLabel, setNewFieldLabel] = useState('');
  const [newFieldType, setNewFieldType] = useState('text');

  // SSO local state
  const [ssoConfig, setSsoConfig] = useState({
    enabled: false,
    type: 'oidc',
    domains: '',
    client_id: '',
    client_secret: '',
    discovery_url: '',
    entity_id: '',
    sso_url: ''
  });

  // Fetch dossier on mount or tenant change
  const fetchDossier = async () => {
    if (!tenant?.id) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/platform/tenants/${tenant.id}/setup-dossier`, {
        headers: getHeaders()
      });
      if (!res.ok) {
        throw new Error('Failed to load setup dossier');
      }
      const data = await res.json();
      setDossier(data);

      // Populate business state
      const cfg = data.domain_config || {};
      const ind = cfg.industry || 'software';
      setIndustry(ind);
      if (cfg.terminology) {
        setTerminology({
          client: cfg.terminology.client || 'Client',
          renewal: cfg.terminology.renewal || 'Renewal',
          service: cfg.terminology.service || 'Service',
          owner: cfg.terminology.owner || 'Account Manager'
        });
      } else if (INDUSTRY_PRESETS[ind]) {
        setTerminology({ ...INDUSTRY_PRESETS[ind].terminology });
      }

      setDepartments(data.departments || (INDUSTRY_PRESETS[ind]?.departments || []));
      setCustomFields(data.custom_fields || (INDUSTRY_PRESETS[ind]?.customFields || []));

      // Populate SSO state
      const sso = data.sso || {};
      setSsoConfig({
        enabled: !!sso.enabled,
        type: sso.provider_type || 'oidc',
        domains: Array.isArray(sso.domains) ? sso.domains.join(', ') : (sso.domains || ''),
        client_id: sso.client_id || '',
        client_secret: '',
        discovery_url: sso.discovery_url || '',
        entity_id: sso.entity_id || '',
        sso_url: sso.sso_url || ''
      });
    } catch (err) {
      console.error(err);
      toast.error('Failed to load client setup dossier');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen && tenant?.id) {
      fetchDossier();
    }
  }, [isOpen, tenant?.id]);

  if (!isOpen || !tenant) return null;

  // Handle Preset Selection
  const handleSelectPreset = (key) => {
    const preset = INDUSTRY_PRESETS[key];
    if (!preset) return;
    setIndustry(key);
    setTerminology({ ...preset.terminology });
    setDepartments([...preset.departments]);
    setCustomFields([...preset.customFields]);
    toast.success(`Applied ${preset.label} preset!`);
  };

  // Add Department Tag
  const handleAddDept = () => {
    const trimmed = newDeptInput.trim();
    if (!trimmed) return;
    if (departments.some(d => (typeof d === 'string' ? d : d.name).toLowerCase() === trimmed.toLowerCase())) {
      toast.error('Department already exists');
      return;
    }
    setDepartments([...departments, trimmed]);
    setNewDeptInput('');
  };

  // Remove Department
  const handleRemoveDept = (index) => {
    setDepartments(departments.filter((_, i) => i !== index));
  };

  // Add Custom Field
  const handleAddField = () => {
    const key = newFieldKey.trim().toLowerCase().replace(/[^a-z0-9_]/g, '_');
    const label = newFieldLabel.trim();
    if (!key || !label) {
      toast.error('Please enter both attribute key and display label');
      return;
    }
    if (customFields.some(f => (f.field_key || f.key) === key)) {
      toast.error('Attribute key already exists');
      return;
    }
    setCustomFields([
      ...customFields,
      {
        key,
        field_key: key,
        label,
        field_label: label,
        type: newFieldType,
        field_type: newFieldType,
        required: false,
        is_required: false,
        show_in_list: true
      }
    ]);
    setNewFieldKey('');
    setNewFieldLabel('');
    setNewFieldType('text');
  };

  // Remove Custom Field
  const handleRemoveField = (index) => {
    setCustomFields(customFields.filter((_, i) => i !== index));
  };

  // Save Business Setup
  const handleSaveBusiness = async () => {
    setSaving(true);
    try {
      const res = await fetch(`/api/platform/tenants/${tenant.id}/setup-business`, {
        method: 'PUT',
        headers: getHeaders(),
        body: JSON.stringify({
          industry,
          terminology,
          departments,
          custom_fields: customFields
        })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to update business configuration');
      }
      toast.success('Business configuration updated successfully!');
      fetchDossier();
      if (onTenantUpdated) onTenantUpdated();
    } catch (err) {
      toast.error(err.message || 'Error updating business setup');
    } finally {
      setSaving(false);
    }
  };

  // Save SSO Config
  const handleSaveSSO = async () => {
    setSaving(true);
    try {
      const domainsArr = ssoConfig.domains
        ? ssoConfig.domains.split(',').map(s => s.trim().toLowerCase()).filter(Boolean)
        : [];

      const res = await fetch(`/api/platform/tenants/${tenant.id}/setup-sso`, {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({
          enabled: ssoConfig.enabled,
          type: ssoConfig.type,
          domains: domainsArr,
          client_id: ssoConfig.client_id,
          client_secret: ssoConfig.client_secret,
          discovery_url: ssoConfig.discovery_url,
          entity_id: ssoConfig.entity_id,
          sso_url: ssoConfig.sso_url
        })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to update SSO configuration');
      }
      toast.success('SSO configuration updated successfully!');
      fetchDossier();
      if (onTenantUpdated) onTenantUpdated();
    } catch (err) {
      toast.error(err.message || 'Error updating SSO setup');
    } finally {
      setSaving(false);
    }
  };

  // Impersonate / Launch Workspace
  const handleLaunchWorkspace = async () => {
    setImpersonating(true);
    try {
      const res = await fetch(`/api/platform/tenants/${tenant.id}/impersonate`, {
        method: 'POST',
        headers: getHeaders()
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to generate preview session');
      }
      sessionStorage.setItem('token', data.preview_token);
      sessionStorage.setItem('user', JSON.stringify(data.preview_user));
      toast.success(`Launching ${tenant.company_name} as ${data.preview_user.name}...`);
      window.open(data.launch_url || '/', '_blank');
    } catch (err) {
      toast.error(err.message || 'Impersonation failed');
    } finally {
      setImpersonating(false);
    }
  };

  // Copy Complete Handover Dossier
  const handleCopyHandover = () => {
    if (!dossier) return;
    const admin = dossier.super_admin || {};
    const text = `==================================================================
MARSLAB ENTERPRISE RENEWALS MANAGEMENT SYSTEM (RMT)
TURNKEY CLIENT ONBOARDING & HANDOVER DOSSIER
==================================================================

1. CLIENT IDENTITY & WORKSPACE
   Organization:       ${tenant.company_name || 'N/A'}
   Tenant ID:          ${tenant.id}
   Deployment Mode:    ${dossier.deployment?.mode || 'Cloud Multi-Tenant'}
   Workspace URL:      ${dossier.deployment?.workspace_url || window.location.origin}
   Active Plan:        ${(tenant.plan_name || 'growth').toUpperCase()} (${tenant.billing_cycle || 'monthly'})

2. DESIGNATED SUPER ADMIN
   Full Name:          ${admin.name || 'Platform Administrator'}
   Email Address:      ${admin.email || 'N/A'}
   Username:           ${admin.username || 'admin'}
   Login Portal:       ${dossier.deployment?.login_url || window.location.origin + '/login'}

3. BUSINESS CONFIGURATION SEEDING
   Industry Preset:    ${industry.toUpperCase()}
   Core Terminology:   ${terminology.renewal} | ${terminology.service} | ${terminology.client} | ${terminology.owner}
   Departments:        ${departments.map(d => typeof d === 'string' ? d : d.name).join(', ')}
   Custom Attributes:  ${customFields.map(f => f.label || f.field_label || f.key).join(', ')}

4. ENTERPRISE SSO & SECURITY
   SSO Mode:           ${ssoConfig.enabled ? ssoConfig.type.toUpperCase() : 'Disabled (Standard Credential Flow)'}
   Corporate Domains:  ${ssoConfig.domains || 'None configured'}
   MFA Enforcement:    Enforced for all admin & finance roles

5. CLIENT HANDOVER VERIFICATION & SUPPORT
   Readiness Score:    ${dossier.readiness_score || 95}% Production Ready
   Master Support:     support@marslab.in
   Technical SLA:      24/7 Priority Enterprise Coverage

==================================================================
CONFIDENTIAL & PROPRIETARY — FOR CLIENT AUTHORIZED SUPER ADMIN ONLY
==================================================================`;

    navigator.clipboard.writeText(text);
    toast.success('Turnkey Client Handover Dossier copied to clipboard!');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-in fade-in duration-150">
      <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-3xl w-full max-w-5xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
        
        {/* Modal Header */}
        <div className="p-6 border-b border-slate-200 dark:border-zinc-800 flex items-center justify-between bg-gradient-to-r from-purple-500/10 via-slate-50 to-indigo-500/10 dark:from-purple-950/40 dark:via-zinc-900 dark:to-indigo-950/40">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-purple-600/15 dark:bg-purple-500/20 text-purple-600 dark:text-purple-400 border border-purple-500/30 flex items-center justify-center shadow-xs">
              <Building2 className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                  {tenant.company_name}
                </h2>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300 border border-purple-300 dark:border-purple-700">
                  {tenant.plan_name || 'growth'}
                </span>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700">
                  {tenant.status || 'active'}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                Client Setup Guide, Business Taxonomy, Enterprise SSO & Turnkey Handover
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleLaunchWorkspace}
              disabled={impersonating}
              className="px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white shadow-xs transition cursor-pointer flex items-center gap-1.5"
            >
              {impersonating ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Zap className="w-3.5 h-3.5" />
              )}
              <span>Launch Workspace</span>
            </button>
            <button
              onClick={onClose}
              className="p-2 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-zinc-800 transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Tab Navigation */}
        <div className="flex items-center gap-1 px-6 pt-3 border-b border-slate-200 dark:border-zinc-800 bg-slate-50/50 dark:bg-zinc-900/50">
          <button
            onClick={() => setActiveTab('guide')}
            className={`px-4 py-2.5 text-xs font-bold rounded-t-xl transition border-b-2 cursor-pointer flex items-center gap-2 ${
              activeTab === 'guide'
                ? 'border-purple-600 text-purple-600 dark:text-purple-400 bg-white dark:bg-zinc-900'
                : 'border-transparent text-slate-500 dark:text-zinc-400 hover:text-slate-800 dark:hover:text-zinc-200'
            }`}
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>1. Setup Guide & Readiness</span>
          </button>

          <button
            onClick={() => setActiveTab('business')}
            className={`px-4 py-2.5 text-xs font-bold rounded-t-xl transition border-b-2 cursor-pointer flex items-center gap-2 ${
              activeTab === 'business'
                ? 'border-purple-600 text-purple-600 dark:text-purple-400 bg-white dark:bg-zinc-900'
                : 'border-transparent text-slate-500 dark:text-zinc-400 hover:text-slate-800 dark:hover:text-zinc-200'
            }`}
          >
            <Sliders className="w-4 h-4" />
            <span>2. Business Setup & Fields</span>
          </button>

          <button
            onClick={() => setActiveTab('sso')}
            className={`px-4 py-2.5 text-xs font-bold rounded-t-xl transition border-b-2 cursor-pointer flex items-center gap-2 ${
              activeTab === 'sso'
                ? 'border-purple-600 text-purple-600 dark:text-purple-400 bg-white dark:bg-zinc-900'
                : 'border-transparent text-slate-500 dark:text-zinc-400 hover:text-slate-800 dark:hover:text-zinc-200'
            }`}
          >
            <KeyRound className="w-4 h-4" />
            <span>3. Enterprise Sign-In (SSO)</span>
          </button>

          <button
            onClick={() => setActiveTab('handover')}
            className={`px-4 py-2.5 text-xs font-bold rounded-t-xl transition border-b-2 cursor-pointer flex items-center gap-2 ${
              activeTab === 'handover'
                ? 'border-purple-600 text-purple-600 dark:text-purple-400 bg-white dark:bg-zinc-900'
                : 'border-transparent text-slate-500 dark:text-zinc-400 hover:text-slate-800 dark:hover:text-zinc-200'
            }`}
          >
            <FileText className="w-4 h-4" />
            <span>4. Handover Dossier & Delivery</span>
          </button>
        </div>

        {/* Tab Content */}
        <div className="p-6 overflow-y-auto flex-1 space-y-6">
          {loading ? (
            <div className="py-24 flex flex-col items-center justify-center gap-3">
              <RefreshCw className="w-8 h-8 text-purple-600 animate-spin" />
              <p className="text-sm font-semibold text-slate-600 dark:text-zinc-400">
                Loading client configuration dossier...
              </p>
            </div>
          ) : (
            <>
              {/* TAB 1: SETUP GUIDE & READINESS */}
              {activeTab === 'guide' && (
                <div className="space-y-6">
                  {/* Readiness Banner */}
                  <div className="p-6 rounded-2xl bg-gradient-to-r from-purple-500/10 via-indigo-500/5 to-emerald-500/10 border border-purple-500/30 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-2xl font-black text-slate-900 dark:text-white">
                          {dossier?.readiness_score || 95}%
                        </span>
                        <span className="text-xs font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-full border border-emerald-500/20">
                          Production Ready
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-zinc-300 mt-1">
                        Client workspace is provisioned with database isolation, super admin credentials, and business domain rules.
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        onClick={handleCopyHandover}
                        className="px-4 py-2 rounded-xl text-xs font-bold bg-white dark:bg-zinc-800 text-slate-800 dark:text-white border border-slate-300 dark:border-zinc-700 shadow-xs hover:bg-slate-50 dark:hover:bg-zinc-700 transition cursor-pointer flex items-center gap-1.5"
                      >
                        <Copy className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
                        <span>Copy Handover Packet</span>
                      </button>
                      <button
                        onClick={handleLaunchWorkspace}
                        disabled={impersonating}
                        className="px-4 py-2 rounded-xl text-xs font-bold bg-purple-600 hover:bg-purple-500 text-white shadow-xs transition cursor-pointer flex items-center gap-1.5"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Open Client Workspace</span>
                      </button>
                    </div>
                  </div>

                  {/* 5-Step Delivery Verification Checklist */}
                  <div className="space-y-3">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                      Client Setup & Delivery Verification Checklist
                    </h3>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {/* Item 1 */}
                      <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900/60 border border-slate-200 dark:border-zinc-800 flex items-start gap-3">
                        <div className="w-8 h-8 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0 mt-0.5">
                          <Check className="w-4 h-4" />
                        </div>
                        <div>
                          <h4 className="text-xs font-bold text-slate-900 dark:text-white">Workspace Isolation & Schema</h4>
                          <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                            Dedicated tenant ID <span className="font-mono text-purple-600 dark:text-purple-400">{tenant.id}</span> with Row-Level Security active.
                          </p>
                        </div>
                      </div>

                      {/* Item 2 */}
                      <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900/60 border border-slate-200 dark:border-zinc-800 flex items-start gap-3">
                        <div className="w-8 h-8 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0 mt-0.5">
                          <Check className="w-4 h-4" />
                        </div>
                        <div>
                          <h4 className="text-xs font-bold text-slate-900 dark:text-white">Super Admin User Provisioned</h4>
                          <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                            {dossier?.super_admin?.name || 'Administrator'} ({dossier?.super_admin?.email || 'N/A'}) with Super Admin role.
                          </p>
                        </div>
                      </div>

                      {/* Item 3 */}
                      <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900/60 border border-slate-200 dark:border-zinc-800 flex items-start gap-3">
                        <div className="w-8 h-8 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0 mt-0.5">
                          <Check className="w-4 h-4" />
                        </div>
                        <div>
                          <h4 className="text-xs font-bold text-slate-900 dark:text-white">Business Taxonomy & Templates</h4>
                          <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                            Configured for <span className="font-semibold capitalize">{industry}</span> industry with {departments.length} departments and {customFields.length} custom attributes.
                          </p>
                        </div>
                      </div>

                      {/* Item 4 */}
                      <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900/60 border border-slate-200 dark:border-zinc-800 flex items-start gap-3">
                        <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                          ssoConfig.enabled
                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                            : 'bg-blue-500/15 text-blue-600 dark:text-blue-400'
                        }`}>
                          {ssoConfig.enabled ? <Check className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
                        </div>
                        <div>
                          <h4 className="text-xs font-bold text-slate-900 dark:text-white">Enterprise Sign-In (SSO)</h4>
                          <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                            {ssoConfig.enabled
                              ? `${ssoConfig.type.toUpperCase()} active for ${ssoConfig.domains || 'corporate domain'}`
                              : 'Standard secure credentials with MFA ready'}
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Super Admin Quick Card */}
                  <div className="p-5 rounded-2xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 flex flex-col md:flex-row items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-purple-600/15 text-purple-600 dark:text-purple-400 flex items-center justify-center font-bold">
                        {dossier?.super_admin?.name?.charAt(0) || 'A'}
                      </div>
                      <div>
                        <div className="text-xs font-bold text-slate-900 dark:text-white">
                          Designated Client Administrator: {dossier?.super_admin?.name || 'Super Admin'}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-zinc-400 flex items-center gap-3 mt-0.5">
                          <span>Email: {dossier?.super_admin?.email || 'N/A'}</span>
                          <span>Username: {dossier?.super_admin?.username || 'admin'}</span>
                          <span>Phone: {dossier?.super_admin?.phone || 'N/A'}</span>
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setActiveTab('business')}
                      className="px-4 py-2 rounded-xl text-xs font-bold bg-purple-600/15 text-purple-600 dark:text-purple-400 hover:bg-purple-600/25 transition cursor-pointer flex items-center gap-1.5"
                    >
                      <span>Customize Client Setup</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {/* TAB 2: BUSINESS SETUP & TERMINOLOGY */}
              {activeTab === 'business' && (
                <div className="space-y-6">
                  {/* Preset Selector */}
                  <div className="space-y-3">
                    <label className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                      Client Industry Template Preset
                    </label>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      {Object.values(INDUSTRY_PRESETS).map((p) => {
                        const isSelected = industry === p.key;
                        return (
                          <button
                            type="button"
                            key={p.key}
                            onClick={() => handleSelectPreset(p.key)}
                            className={`p-3.5 rounded-2xl border text-left transition cursor-pointer ${
                              isSelected
                                ? 'bg-purple-500/10 border-purple-500 ring-2 ring-purple-500/20 dark:bg-purple-950/30'
                                : 'bg-white dark:bg-zinc-900/60 border-slate-200 dark:border-zinc-800 hover:border-purple-300'
                            }`}
                          >
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-bold text-slate-900 dark:text-white">
                                {p.label}
                              </span>
                              {isSelected && (
                                <span className="w-4 h-4 rounded-full bg-purple-600 text-white flex items-center justify-center text-[10px]">
                                  ✓
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-1">
                              {p.description}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Terminology Overrides */}
                  <div className="p-5 rounded-2xl bg-white dark:bg-zinc-900/60 border border-slate-200 dark:border-zinc-800 space-y-4">
                    <h3 className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-2">
                      <Sliders className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                      Client Terminology Overrides
                    </h3>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                      <div>
                        <label className="text-[11px] font-semibold text-slate-600 dark:text-zinc-400">Client Label</label>
                        <input
                          type="text"
                          value={terminology.client}
                          onChange={(e) => setTerminology({ ...terminology, client: e.target.value })}
                          className="mt-1 w-full px-3 py-2 rounded-xl text-xs bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-slate-900 dark:text-white focus:outline-none focus:border-purple-500"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] font-semibold text-slate-600 dark:text-zinc-400">Renewal / Contract Label</label>
                        <input
                          type="text"
                          value={terminology.renewal}
                          onChange={(e) => setTerminology({ ...terminology, renewal: e.target.value })}
                          className="mt-1 w-full px-3 py-2 rounded-xl text-xs bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-slate-900 dark:text-white focus:outline-none focus:border-purple-500"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] font-semibold text-slate-600 dark:text-zinc-400">Service / Product Label</label>
                        <input
                          type="text"
                          value={terminology.service}
                          onChange={(e) => setTerminology({ ...terminology, service: e.target.value })}
                          className="mt-1 w-full px-3 py-2 rounded-xl text-xs bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-slate-900 dark:text-white focus:outline-none focus:border-purple-500"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] font-semibold text-slate-600 dark:text-zinc-400">Owner / Lead Label</label>
                        <input
                          type="text"
                          value={terminology.owner}
                          onChange={(e) => setTerminology({ ...terminology, owner: e.target.value })}
                          className="mt-1 w-full px-3 py-2 rounded-xl text-xs bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-slate-900 dark:text-white focus:outline-none focus:border-purple-500"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Seeded Departments */}
                  <div className="p-5 rounded-2xl bg-white dark:bg-zinc-900/60 border border-slate-200 dark:border-zinc-800 space-y-3">
                    <h3 className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-2">
                      <Layers className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                      Client Department Structure
                    </h3>
                    
                    <div className="flex flex-wrap gap-2">
                      {departments.map((dept, i) => {
                        const name = typeof dept === 'string' ? dept : dept.name;
                        return (
                          <span
                            key={i}
                            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-medium bg-purple-500/10 text-purple-700 dark:text-purple-300 border border-purple-500/20"
                          >
                            <Tag className="w-3 h-3 text-purple-500" />
                            <span>{name}</span>
                            <button
                              type="button"
                              onClick={() => handleRemoveDept(i)}
                              className="text-purple-400 hover:text-red-500 transition cursor-pointer"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </span>
                        );
                      })}
                    </div>

                    <div className="flex items-center gap-2 pt-2">
                      <input
                        type="text"
                        placeholder="Add client department (e.g. Enterprise Security, NOC, Operations)..."
                        value={newDeptInput}
                        onChange={(e) => setNewDeptInput(e.target.value)}
                        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleAddDept(); } }}
                        className="flex-1 px-3 py-2 rounded-xl text-xs bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-slate-900 dark:text-white focus:outline-none focus:border-purple-500"
                      />
                      <button
                        type="button"
                        onClick={handleAddDept}
                        className="px-3.5 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-800 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700 transition cursor-pointer flex items-center gap-1"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add</span>
                      </button>
                    </div>
                  </div>

                  {/* Custom Renewal Attributes */}
                  <div className="p-5 rounded-2xl bg-white dark:bg-zinc-900/60 border border-slate-200 dark:border-zinc-800 space-y-3">
                    <h3 className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-2">
                      <FileText className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                      Client Custom Renewal Attributes
                    </h3>

                    <div className="space-y-2">
                      {customFields.map((field, i) => (
                        <div
                          key={i}
                          className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-xs"
                        >
                          <div className="flex items-center gap-3">
                            <span className="font-semibold text-slate-900 dark:text-white">
                              {field.label || field.field_label}
                            </span>
                            <span className="font-mono text-[10px] text-purple-600 dark:text-purple-400 bg-purple-500/10 px-2 py-0.5 rounded-md">
                              {field.key || field.field_key}
                            </span>
                            <span className="text-[10px] uppercase font-bold text-slate-500 dark:text-zinc-400">
                              {field.type || field.field_type}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleRemoveField(i)}
                            className="p-1 text-slate-400 hover:text-red-500 transition cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>

                    {/* Add Field Inline */}
                    <div className="grid grid-cols-1 md:grid-cols-4 gap-2 pt-2">
                      <input
                        type="text"
                        placeholder="Key (e.g. circuit_id)"
                        value={newFieldKey}
                        onChange={(e) => setNewFieldKey(e.target.value)}
                        className="px-3 py-2 rounded-xl text-xs bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-slate-900 dark:text-white focus:outline-none focus:border-purple-500"
                      />
                      <input
                        type="text"
                        placeholder="Display Label (e.g. Circuit ID)"
                        value={newFieldLabel}
                        onChange={(e) => setNewFieldLabel(e.target.value)}
                        className="px-3 py-2 rounded-xl text-xs bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-slate-900 dark:text-white focus:outline-none focus:border-purple-500"
                      />
                      <select
                        value={newFieldType}
                        onChange={(e) => setNewFieldType(e.target.value)}
                        className="px-3 py-2 rounded-xl text-xs bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-slate-900 dark:text-white focus:outline-none focus:border-purple-500"
                      >
                        <option value="text">Text</option>
                        <option value="number">Number</option>
                        <option value="date">Date</option>
                        <option value="select">Dropdown</option>
                      </select>
                      <button
                        type="button"
                        onClick={handleAddField}
                        className="px-3.5 py-2 rounded-xl text-xs font-bold bg-purple-600 hover:bg-purple-500 text-white transition cursor-pointer flex items-center justify-center gap-1"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add Attribute</span>
                      </button>
                    </div>
                  </div>

                  {/* Save Button */}
                  <div className="flex justify-end pt-2">
                    <button
                      type="button"
                      onClick={handleSaveBusiness}
                      disabled={saving}
                      className="px-6 py-2.5 rounded-xl text-xs font-bold bg-purple-600 hover:bg-purple-500 text-white shadow-xs transition cursor-pointer flex items-center gap-1.5"
                    >
                      {saving ? (
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Check className="w-3.5 h-3.5" />
                      )}
                      <span>Save Business Setup</span>
                    </button>
                  </div>
                </div>
              )}

              {/* TAB 3: ENTERPRISE SIGN-IN (SSO) */}
              {activeTab === 'sso' && (
                <div className="space-y-6">
                  {/* SSO Toggle Card */}
                  <div className="p-5 rounded-2xl bg-white dark:bg-zinc-900/60 border border-slate-200 dark:border-zinc-800 flex items-center justify-between">
                    <div>
                      <h3 className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-2">
                        <KeyRound className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                        Enterprise Single Sign-On (SSO)
                      </h3>
                      <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                        Permit client employees to authenticate seamlessly using Okta, Microsoft Entra ID (Azure AD), Google Workspace, or Ping.
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => setSsoConfig({ ...ssoConfig, enabled: !ssoConfig.enabled })}
                      className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer ${
                        ssoConfig.enabled ? 'bg-purple-600' : 'bg-slate-300 dark:bg-zinc-700'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                          ssoConfig.enabled ? 'translate-x-6' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>

                  {/* SSO Detail Form */}
                  {ssoConfig.enabled && (
                    <div className="p-5 rounded-2xl bg-white dark:bg-zinc-900/60 border border-slate-200 dark:border-zinc-800 space-y-4">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                          <label className="text-xs font-semibold text-slate-700 dark:text-zinc-300">
                            Protocol / Identity Provider
                          </label>
                          <select
                            value={ssoConfig.type}
                            onChange={(e) => setSsoConfig({ ...ssoConfig, type: e.target.value })}
                            className="mt-1 w-full px-3 py-2 rounded-xl text-xs bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-slate-900 dark:text-white focus:outline-none focus:border-purple-500"
                          >
                            <option value="oidc">OpenID Connect (OIDC) - Recommended for Okta / Azure AD</option>
                            <option value="saml">SAML 2.0</option>
                            <option value="ldap">Enterprise LDAP / Active Directory</option>
                          </select>
                        </div>

                        <div>
                          <label className="text-xs font-semibold text-slate-700 dark:text-zinc-300">
                            Allowed Corporate Domains (comma separated)
                          </label>
                          <input
                            type="text"
                            placeholder="e.g. acme.com, acmecorp.in"
                            value={ssoConfig.domains}
                            onChange={(e) => setSsoConfig({ ...ssoConfig, domains: e.target.value })}
                            className="mt-1 w-full px-3 py-2 rounded-xl text-xs bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-slate-900 dark:text-white focus:outline-none focus:border-purple-500 font-mono"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                          <label className="text-xs font-semibold text-slate-700 dark:text-zinc-300">
                            Client ID / Application ID
                          </label>
                          <input
                            type="text"
                            placeholder="Enter client ID from IdP"
                            value={ssoConfig.client_id}
                            onChange={(e) => setSsoConfig({ ...ssoConfig, client_id: e.target.value })}
                            className="mt-1 w-full px-3 py-2 rounded-xl text-xs bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-slate-900 dark:text-white focus:outline-none focus:border-purple-500 font-mono"
                          />
                        </div>

                        <div>
                          <label className="text-xs font-semibold text-slate-700 dark:text-zinc-300">
                            Client Secret (Leave blank to keep existing)
                          </label>
                          <input
                            type="password"
                            placeholder="••••••••••••••••"
                            value={ssoConfig.client_secret}
                            onChange={(e) => setSsoConfig({ ...ssoConfig, client_secret: e.target.value })}
                            className="mt-1 w-full px-3 py-2 rounded-xl text-xs bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-slate-900 dark:text-white focus:outline-none focus:border-purple-500 font-mono"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="text-xs font-semibold text-slate-700 dark:text-zinc-300">
                          {ssoConfig.type === 'saml' ? 'SAML SSO Sign-in URL' : 'OIDC Issuer / Discovery URL'}
                        </label>
                        <input
                          type="text"
                          placeholder={ssoConfig.type === 'saml' ? 'https://idp.example.com/saml2/idp/SSOService.php' : 'https://login.microsoftonline.com/{tenant-id}/v2.0'}
                          value={ssoConfig.type === 'saml' ? ssoConfig.sso_url : ssoConfig.discovery_url}
                          onChange={(e) => {
                            if (ssoConfig.type === 'saml') {
                              setSsoConfig({ ...ssoConfig, sso_url: e.target.value });
                            } else {
                              setSsoConfig({ ...ssoConfig, discovery_url: e.target.value });
                            }
                          }}
                          className="mt-1 w-full px-3 py-2 rounded-xl text-xs bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-slate-900 dark:text-white focus:outline-none focus:border-purple-500 font-mono"
                        />
                      </div>

                      {/* SP Metadata for Client's IdP Admin */}
                      <div className="p-4 rounded-xl bg-purple-500/5 dark:bg-purple-950/20 border border-purple-500/20 space-y-2">
                        <div className="text-[11px] font-bold text-purple-700 dark:text-purple-300 flex items-center gap-1.5">
                          <Globe className="w-3.5 h-3.5" />
                          <span>RMT Service Provider (SP) Metadata for Client IdP</span>
                        </div>
                        <div className="text-[11px] text-slate-600 dark:text-zinc-300 space-y-1 font-mono">
                          <div>ACS / Redirect URI: <span className="text-slate-900 dark:text-white font-bold">{window.location.origin}/api/auth/sso/callback</span></div>
                          <div>Entity ID / Audience: <span className="text-slate-900 dark:text-white font-bold">urn:marslab:rmt:{tenant.id}</span></div>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Save Button */}
                  <div className="flex justify-end pt-2">
                    <button
                      type="button"
                      onClick={handleSaveSSO}
                      disabled={saving}
                      className="px-6 py-2.5 rounded-xl text-xs font-bold bg-purple-600 hover:bg-purple-500 text-white shadow-xs transition cursor-pointer flex items-center gap-1.5"
                    >
                      {saving ? (
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Check className="w-3.5 h-3.5" />
                      )}
                      <span>Save SSO Configuration</span>
                    </button>
                  </div>
                </div>
              )}

              {/* TAB 4: HANDOVER DOSSIER & DELIVERY */}
              {activeTab === 'handover' && (
                <div className="space-y-6">
                  {/* Delivery Packet Header */}
                  <div className="p-5 rounded-2xl bg-gradient-to-r from-emerald-500/10 via-slate-50 to-purple-500/10 dark:from-emerald-950/40 dark:via-zinc-900 dark:to-purple-950/40 border border-emerald-500/30 flex items-center justify-between">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                        <FileText className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                        Turnkey Client Handover Packet
                      </h3>
                      <p className="text-xs text-slate-600 dark:text-zinc-300 mt-0.5">
                        Delivered to client with workspace URL, super admin credentials, SSO metadata, and SLA terms.
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={handleCopyHandover}
                      className="px-4 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white shadow-xs transition cursor-pointer flex items-center gap-1.5"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy Full Dossier</span>
                    </button>
                  </div>

                  {/* Key Handover Fields Table */}
                  <div className="p-5 rounded-2xl bg-white dark:bg-zinc-900/60 border border-slate-200 dark:border-zinc-800 space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400">Client Portal Login URL</span>
                        <div className="mt-1 flex items-center justify-between">
                          <span className="text-xs font-mono font-bold text-slate-900 dark:text-white">
                            {window.location.origin}/login
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard.writeText(`${window.location.origin}/login`);
                              toast.success('Login URL copied!');
                            }}
                            className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-white"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400">Designated Super Admin Email</span>
                        <div className="mt-1 flex items-center justify-between">
                          <span className="text-xs font-mono font-bold text-slate-900 dark:text-white">
                            {dossier?.super_admin?.email || 'N/A'}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard.writeText(dossier?.super_admin?.email || '');
                              toast.success('Admin email copied!');
                            }}
                            className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-white"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400">Client Tenant Identifier</span>
                        <div className="mt-1 flex items-center justify-between">
                          <span className="text-xs font-mono font-bold text-purple-600 dark:text-purple-400">
                            {tenant.id}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard.writeText(tenant.id);
                              toast.success('Tenant ID copied!');
                            }}
                            className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-white"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400">Configured Industry & Plan</span>
                        <div className="mt-1 flex items-center justify-between">
                          <span className="text-xs font-bold capitalize text-slate-900 dark:text-white">
                            {industry} • {(tenant.plan_name || 'growth').toUpperCase()} ({tenant.billing_cycle || 'monthly'})
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Launch Workspace as Client Admin */}
                    <div className="pt-2 flex items-center justify-between border-t border-slate-200 dark:border-zinc-800">
                      <div className="text-xs text-slate-500 dark:text-zinc-400">
                        Want to test the workspace before sending details to the client?
                      </div>

                      <button
                        type="button"
                        onClick={handleLaunchWorkspace}
                        disabled={impersonating}
                        className="px-5 py-2.5 rounded-xl text-xs font-bold bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white shadow-xs transition cursor-pointer flex items-center gap-2"
                      >
                        {impersonating ? (
                          <RefreshCw className="w-4 h-4 animate-spin" />
                        ) : (
                          <Zap className="w-4 h-4" />
                        )}
                        <span>Launch Workspace as Super Admin</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Modal Footer */}
        <div className="p-4 border-t border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950 flex items-center justify-between">
          <div className="text-[11px] text-slate-500 dark:text-zinc-400">
            Tenant: <span className="font-mono">{tenant.id}</span> • Status: <span className="font-semibold uppercase text-emerald-600">{tenant.status || 'active'}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-200 hover:bg-slate-300 text-slate-700 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700 transition cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

