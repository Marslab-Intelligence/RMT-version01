import React, { useState } from 'react';
import {
  Building2,
  Sparkles,
  Layers,
  Workflow,
  ShieldCheck,
  KeyRound,
  CheckCircle2,
  ChevronRight,
  ArrowLeft,
  ArrowRight,
  Plus,
  Trash2,
  Copy,
  ExternalLink,
  RefreshCw,
  Sliders,
  Globe,
  Mail,
  User,
  Info,
  FileText,
  Check,
  Zap,
  Lock,
  Tag,
  ShieldAlert
} from 'lucide-react';
import toast from 'react-hot-toast';

export const INDUSTRY_PRESETS = {
  software: {
    key: 'software',
    label: 'Software & IT Services (MSP)',
    badge: 'Popular for MSPs',
    description: 'Cloud subscriptions, software licenses, cybersecurity contracts, and managed IT services.',
    terminology: { client: 'Client', renewal: 'Renewal', service: 'Service', owner: 'Account Manager' },
    departments: ['Cloud & Infrastructure', 'Cybersecurity', 'Managed Services', 'SaaS Licensing'],
    customFields: [
      { key: 'license_key', label: 'License / Contract ID', type: 'text', required: true, show_in_list: true },
      { key: 'seats', label: 'Seats / User Count', type: 'number', required: false, show_in_list: true },
      { key: 'sla_tier', label: 'SLA Response Tier', type: 'select', options: ['Gold (1hr)', 'Silver (4hr)', 'Bronze (Next Day)'], required: false, show_in_list: false },
    ],
  },
  equipment: {
    key: 'equipment',
    label: 'Equipment Maintenance (AMC)',
    badge: 'Hardware & Plant',
    description: 'Annual maintenance contracts, machine inspection schedules, and field service hardware agreements.',
    terminology: { client: 'Customer', renewal: 'Contract', service: 'Equipment', owner: 'Service Engineer' },
    departments: ['Hardware Maintenance', 'Preventive Inspection', 'Critical AMC Operations', 'Spare Parts & Replacements'],
    customFields: [
      { key: 'asset_tag', label: 'Asset / Machine Tag', type: 'text', required: true, show_in_list: true },
      { key: 'serial_number', label: 'Equipment Serial No.', type: 'text', required: false, show_in_list: true },
      { key: 'site_location', label: 'Deployment Site / Branch', type: 'text', required: false, show_in_list: true },
    ],
  },
  telecom: {
    key: 'telecom',
    label: 'Telecom & Connectivity',
    badge: 'ISP & Networks',
    description: 'Leased lines, broadband circuits, cloud telephony, and enterprise bandwidth SLAs.',
    terminology: { client: 'Subscriber', renewal: 'Circuit Contract', service: 'Bandwidth Line', owner: 'NOC Lead' },
    departments: ['Network Operations (NOC)', 'Fiber & Leased Lines', 'Cloud Telephony / SIP', 'Enterprise Data'],
    customFields: [
      { key: 'circuit_id', label: 'Circuit Identifier', type: 'text', required: true, show_in_list: true },
      { key: 'bandwidth_mbps', label: 'Bandwidth (Mbps)', type: 'number', required: true, show_in_list: true },
      { key: 'carrier_partner', label: 'Upstream Carrier', type: 'text', required: false, show_in_list: false },
    ],
  },
  healthcare: {
    key: 'healthcare',
    label: 'Healthcare & Medical Devices',
    badge: 'Clinical Compliance',
    description: 'Medical device maintenance, calibration agreements, hospital ward compliance schedules.',
    terminology: { client: 'Hospital / Facility', renewal: 'Service Agreement', service: 'Medical Device', owner: 'Biomedical Contact' },
    departments: ['Biomedical Engineering', 'Critical Care Support', 'Diagnostic Imaging', 'Regulatory Compliance'],
    customFields: [
      { key: 'device_model', label: 'Device Model', type: 'text', required: true, show_in_list: true },
      { key: 'calibration_due', label: 'Next Calibration Due', type: 'date', required: true, show_in_list: true },
      { key: 'regulatory_id', label: 'Regulatory / License Ref', type: 'text', required: false, show_in_list: false },
    ],
  },
  facilities: {
    key: 'facilities',
    label: 'Facilities & Building Services',
    badge: 'FM & AMC',
    description: 'HVAC maintenance, security operations, janitorial contracts, and corporate property maintenance.',
    terminology: { client: 'Client Property', renewal: 'Facility Agreement', service: 'Service Scope', owner: 'Site Supervisor' },
    departments: ['HVAC Maintenance', 'Security & Surveillance', 'Property Operations', 'Electrical & Plumbing'],
    customFields: [
      { key: 'property_site', label: 'Property Site / Tower', type: 'text', required: true, show_in_list: true },
      { key: 'service_frequency', label: 'Visit Frequency', type: 'select', options: ['Daily', 'Weekly', 'Monthly', 'Quarterly'], required: false, show_in_list: true },
    ],
  },
};

export default function ClientOnboardingSuite({
  onboardForm,
  setOnboardForm,
  onboardingResult,
  setOnboardingResult,
  onboardingSubmitting,
  onSubmit,
  onReset,
  onViewOverview,
  onViewTenants,
  getHeaders,
}) {
  const [currentStep, setCurrentStep] = useState(1);
  const [newDeptInput, setNewDeptInput] = useState('');
  const [newFieldKey, setNewFieldKey] = useState('');
  const [newFieldLabel, setNewFieldLabel] = useState('');
  const [newFieldType, setNewFieldType] = useState('text');
  const [impersonating, setImpersonating] = useState(false);

  // Apply Industry Preset
  const handleSelectIndustry = (presetKey) => {
    const preset = INDUSTRY_PRESETS[presetKey];
    if (!preset) return;
    setOnboardForm((prev) => ({
      ...prev,
      industry: presetKey,
      terminology: { ...preset.terminology },
      departments: [...preset.departments],
      custom_fields: [...preset.customFields],
    }));
    toast.success(`Applied ${preset.label} defaults!`);
  };

  // Add Department Chip
  const handleAddDept = (e) => {
    e?.preventDefault();
    const clean = newDeptInput.trim();
    if (!clean) return;
    if (onboardForm.departments?.includes(clean)) {
      toast.error('Department already exists');
      return;
    }
    setOnboardForm((prev) => ({
      ...prev,
      departments: [...(prev.departments || []), clean],
    }));
    setNewDeptInput('');
  };

  // Remove Department Chip
  const handleRemoveDept = (indexToRemove) => {
    setOnboardForm((prev) => ({
      ...prev,
      departments: (prev.departments || []).filter((_, idx) => idx !== indexToRemove),
    }));
  };

  // Add Custom Field
  const handleAddCustomField = (e) => {
    e?.preventDefault();
    if (!newFieldKey.trim() || !newFieldLabel.trim()) {
      toast.error('Field key and label are required');
      return;
    }
    const cleanKey = newFieldKey.toLowerCase().replace(/[^a-z0-9_]/g, '');
    const newField = {
      key: cleanKey,
      label: newFieldLabel.trim(),
      type: newFieldType,
      required: false,
      show_in_list: true,
    };
    setOnboardForm((prev) => ({
      ...prev,
      custom_fields: [...(prev.custom_fields || []), newField],
    }));
    setNewFieldKey('');
    setNewFieldLabel('');
    setNewFieldType('text');
    toast.success(`Added attribute ${cleanKey}`);
  };

  // Remove Custom Field
  const handleRemoveCustomField = (indexToRemove) => {
    setOnboardForm((prev) => ({
      ...prev,
      custom_fields: (prev.custom_fields || []).filter((_, idx) => idx !== indexToRemove),
    }));
  };

  // 1-Click Impersonate & Launch Workspace as Super Admin
  const handleLaunchAsAdmin = async (tenantId) => {
    if (!tenantId) return;
    setImpersonating(true);
    try {
      const res = await fetch(`/api/platform/tenants/${tenantId}/impersonate`, {
        method: 'POST',
        headers: getHeaders(),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Failed to generate admin session');
        return;
      }
      // Open new tab with session token query or directly
      sessionStorage.setItem('token', data.token);
      sessionStorage.setItem('user', JSON.stringify(data.user));
      window.open(data.redirectUrl || '/', '_blank');
      toast.success(`Opening client workspace as ${data.user?.full_name || 'Super Admin'}!`);
    } catch {
      toast.error('Network error creating admin preview session');
    } finally {
      setImpersonating(false);
    }
  };

  // Copy Complete Turnkey Client Handover Dossier
  const handleCopyHandoverPacket = () => {
    if (!onboardingResult) return;
    const r = onboardingResult;
    const admin = r.super_admin || r.superAdmin || {};
    const tenant = r.tenant || {};
    const dossier = r.dossier || {};
    const setPasswordUrl = admin.setPasswordUrl || `${window.location.origin}/set-password?token=${admin.inviteToken || ''}`;

    const text = `=====================================================
MARSLAB RMT — TURNKEY ENTERPRISE CLIENT HANDOVER DOSSIER
=====================================================

Dear ${admin.fullName || admin.username || 'Client Administrator'},

Your MarsLab RMT (Enterprise Renewal Management & Operations) workspace has been fully provisioned and configured according to your operational specifications.

1. WORKSPACE ACCESS:
- Organization Name: ${tenant.company_name}
- Application Portal URL: ${dossier.workspaceUrl || window.location.origin}
- Workspace Subdomain: https://${tenant.slug}.rmt.app
- Designated Super Admin Username: ${admin.username}
- Designated Super Admin Email: ${admin.email}

2. INITIAL ACTIVATION & PASSWORD SETUP:
Please click your unique, single-use activation link below to set your permanent password and access the console:
${setPasswordUrl}
(Note: This activation link is valid for 72 hours).

3. PRE-CONFIGURED BUSINESS & DOMAIN STRUCTURE:
- Industry Profile: ${dossier.industry || 'Software & IT Services (MSP)'}
- Configured Departments: ${(dossier.departments || []).join(', ') || 'Standard Core'}
- Terminology: ${onboardForm.terminology?.renewal || 'Renewal'} / ${onboardForm.terminology?.client || 'Client'} / ${onboardForm.terminology?.service || 'Service'}

${
  dossier.sso
    ? `4. ENTERPRISE SINGLE SIGN-ON (SSO) INSTRUCTIONS FOR IT:
- Protocol: ${String(dossier.sso.type).toUpperCase()}
- SAML SP Entity ID: ${dossier.sso.spEntityId}
- SAML ACS Callback URL: ${dossier.sso.spAcsUrl}
- SP Metadata URL: ${dossier.sso.spMetadataUrl}
- Matched Corporate Domains: ${(dossier.sso.domains || []).join(', ')}`
    : `4. ENTERPRISE SIGN-IN:
- Direct Email & Authenticator Code authentication active. (SSO can be connected anytime via Enterprise Sign-in).`
}

5. SUPPORT & SLA ASSISTANCE:
- MarsLab Dedicated Platform Desk: sameerulrahman.f@marslab.work
- User Manual & API Documentation: ${window.location.origin}/user-manual/

Your application is 100% turnkey, calibrated, and ready for operations.
=====================================================`;

    navigator.clipboard.writeText(text);
    toast.success('Complete Handover Packet copied to clipboard!');
  };

  // ─────────────────────────────────────────────────────────────────────────────
  // RENDER: Turnkey Delivery Dossier Screen (After Successful Onboarding)
  // ─────────────────────────────────────────────────────────────────────────────
  if (onboardingResult) {
    const admin = onboardingResult.super_admin || onboardingResult.superAdmin || {};
    const tenant = onboardingResult.tenant || {};
    const dossier = onboardingResult.dossier || {};
    const setPasswordUrl = admin.setPasswordUrl || `${window.location.origin}/set-password?token=${admin.inviteToken || ''}`;

    return (
      <div className="space-y-6 animate-fade-in">
        {/* Success Banner */}
        <div className="p-6 rounded-3xl bg-gradient-to-r from-emerald-500/15 via-purple-500/10 to-indigo-500/10 border border-emerald-500/40 shadow-lg space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="w-7 h-7" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-xl font-black text-slate-900 dark:text-white">
                    Client Application Configured & Ready for Delivery!
                  </h3>
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                    100% Turnkey
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-zinc-400 mt-0.5">
                  The client workspace has been provisioned with its isolated schema context, custom business rules, terminology, departments, and credentials.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleCopyHandoverPacket}
                className="px-4 py-2.5 rounded-xl text-xs font-bold bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white shadow-md shadow-purple-600/25 transition cursor-pointer flex items-center gap-1.5"
              >
                <Copy className="w-4 h-4" />
                <span>Copy Client Handover Packet</span>
              </button>

              <button
                type="button"
                disabled={impersonating}
                onClick={() => handleLaunchAsAdmin(tenant.id)}
                className="px-4 py-2.5 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white shadow-md shadow-emerald-600/25 transition cursor-pointer flex items-center gap-1.5"
                title="Log in directly as this Super Admin to verify the configured application"
              >
                {impersonating ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <ExternalLink className="w-4 h-4" />
                )}
                <span>Launch Workspace as Admin</span>
              </button>
            </div>
          </div>
        </div>

        {/* 4-Card Turnkey Delivery Summary Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Card 1: Tenant Workspace */}
          <div className="p-5 rounded-2xl bg-white dark:bg-zinc-900/80 border border-slate-200 dark:border-zinc-800 space-y-2 shadow-xs">
            <div className="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-zinc-400 uppercase tracking-wider">
              <span className="flex items-center gap-1.5">
                <Building2 className="w-4 h-4 text-purple-600 dark:text-purple-400" /> Organization
              </span>
              <span className="text-purple-600 dark:text-purple-400 font-mono text-[10px] font-bold">
                {tenant.slug}
              </span>
            </div>
            <p className="text-base font-bold text-slate-900 dark:text-white truncate">
              {tenant.company_name}
            </p>
            <div className="text-xs text-slate-600 dark:text-zinc-400 font-mono bg-slate-50 dark:bg-zinc-950 p-2 rounded-lg border border-slate-200 dark:border-zinc-800/80 truncate">
              https://{tenant.slug}.rmt.app
            </div>
            <div className="text-[11px] text-slate-500 dark:text-zinc-400">
              Plan: <strong className="text-slate-800 dark:text-zinc-200 uppercase">{onboardForm.plan_name}</strong> ({onboardForm.billing_cycle})
            </div>
          </div>

          {/* Card 2: Super Admin Account */}
          <div className="p-5 rounded-2xl bg-white dark:bg-zinc-900/80 border border-slate-200 dark:border-zinc-800 space-y-2 shadow-xs">
            <div className="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-zinc-400 uppercase tracking-wider">
              <span className="flex items-center gap-1.5">
                <User className="w-4 h-4 text-brand-600 dark:text-brand-400" /> Super Admin
              </span>
              <span className="text-emerald-600 dark:text-emerald-400 text-[10px]">Active</span>
            </div>
            <p className="text-base font-bold text-slate-900 dark:text-white truncate">
              {admin.fullName || admin.username}
            </p>
            <div className="text-xs text-slate-600 dark:text-zinc-400 font-mono truncate">
              {admin.email}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-zinc-400">
              Username: <strong className="font-mono text-purple-600 dark:text-purple-400">{admin.username}</strong>
            </div>
          </div>

          {/* Card 3: Business Setup & Departments */}
          <div className="p-5 rounded-2xl bg-white dark:bg-zinc-900/80 border border-slate-200 dark:border-zinc-800 space-y-2 shadow-xs">
            <div className="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-zinc-400 uppercase tracking-wider">
              <span className="flex items-center gap-1.5">
                <Layers className="w-4 h-4 text-indigo-600 dark:text-indigo-400" /> Business Setup
              </span>
              <span className="text-[10px] text-indigo-600 dark:text-indigo-400 font-bold uppercase">
                {onboardForm.industry || 'MSP'}
              </span>
            </div>
            <div className="flex flex-wrap gap-1 pt-1">
              {(onboardForm.departments || ['Cloud Services', 'Cybersecurity']).slice(0, 3).map((d) => (
                <span key={d} className="px-2 py-0.5 rounded text-[10px] font-semibold bg-indigo-500/10 text-indigo-600 dark:text-indigo-300 border border-indigo-500/20">
                  {d}
                </span>
              ))}
              {(onboardForm.departments?.length || 0) > 3 && (
                <span className="text-[10px] text-slate-400 self-center">
                  +{onboardForm.departments.length - 3} more
                </span>
              )}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-zinc-400">
              Terminology: <strong>{onboardForm.terminology?.renewal || 'Renewal'}</strong> / <strong>{onboardForm.terminology?.service || 'Service'}</strong>
            </div>
          </div>

          {/* Card 4: Enterprise Sign-In / SSO */}
          <div className="p-5 rounded-2xl bg-white dark:bg-zinc-900/80 border border-slate-200 dark:border-zinc-800 space-y-2 shadow-xs">
            <div className="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-zinc-400 uppercase tracking-wider">
              <span className="flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" /> Sign-in (SSO)
              </span>
              <span className={`text-[10px] font-bold uppercase ${dossier.sso ? 'text-emerald-600' : 'text-slate-400'}`}>
                {dossier.sso ? dossier.sso.type : 'Direct Auth'}
              </span>
            </div>
            {dossier.sso ? (
              <>
                <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                  {dossier.sso.name}
                </p>
                <div className="text-[10px] text-slate-500 truncate">
                  Domain: {dossier.sso.domains?.join(', ')}
                </div>
                <div className="text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold">
                  SAML Metadata URL generated
                </div>
              </>
            ) : (
              <>
                <p className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                  Standard Password & Authenticator Code
                </p>
                <div className="text-[11px] text-slate-500">
                  MFA policy and SSO can be added anytime.
                </div>
              </>
            )}
          </div>
        </div>

        {/* Detailed Handover Packet Box */}
        <div className="p-6 rounded-3xl bg-white dark:bg-zinc-900/80 border border-slate-200 dark:border-zinc-800 space-y-4 shadow-xs">
          <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-zinc-800">
            <div className="flex items-center gap-2">
              <FileText className="w-5 h-5 text-purple-600 dark:text-purple-400" />
              <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                Client Handover & Activation Credentials
              </h4>
            </div>
            <button
              type="button"
              onClick={handleCopyHandoverPacket}
              className="text-xs font-bold text-purple-600 dark:text-purple-400 hover:underline flex items-center gap-1 cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Copy Full Dossier</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800/80 space-y-2">
              <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                Single-Use Password Setup Link (Send to Client)
              </span>
              <p className="text-xs font-mono text-purple-600 dark:text-purple-300 break-all select-all bg-white dark:bg-zinc-900 p-2.5 rounded-lg border border-purple-300 dark:border-purple-500/30">
                {setPasswordUrl}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                * The client opens this secure link to set their permanent password and enter the workspace.
              </p>
            </div>

            <div className="p-4 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800/80 space-y-2">
              <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                Enterprise SSO SP Endpoints (For Client IT Team)
              </span>
              {dossier.sso ? (
                <div className="space-y-1.5 text-xs font-mono">
                  <div className="truncate text-slate-700 dark:text-zinc-300">
                    <span className="text-slate-400">SP Entity ID:</span> {dossier.sso.spEntityId}
                  </div>
                  <div className="truncate text-slate-700 dark:text-zinc-300">
                    <span className="text-slate-400">ACS Callback:</span> {dossier.sso.spAcsUrl}
                  </div>
                  <div className="truncate text-purple-600 dark:text-purple-400">
                    <span className="text-slate-400">Metadata URL:</span> {dossier.sso.spMetadataUrl}
                  </div>
                </div>
              ) : (
                <p className="text-xs text-slate-500 py-2">
                  SSO not enabled during provisioning. Can be connected via Master Console anytime.
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-3 border-t border-slate-200 dark:border-zinc-800">
            <button
              type="button"
              onClick={onReset}
              className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 dark:bg-zinc-800 dark:hover:bg-zinc-700 dark:text-zinc-300 dark:border-zinc-700 transition cursor-pointer"
            >
              + Onboard Another Client
            </button>
            <button
              type="button"
              onClick={onViewTenants}
              className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 dark:bg-zinc-800 dark:hover:bg-zinc-700 dark:text-zinc-300 dark:border-zinc-700 transition cursor-pointer"
            >
              View in Tenants List
            </button>
            <button
              type="button"
              onClick={onViewOverview}
              className="px-4 py-2 rounded-xl text-xs font-bold bg-purple-600 hover:bg-purple-500 text-white transition cursor-pointer flex items-center gap-1.5 shadow-md shadow-purple-600/20"
            >
              Return to Platform Cockpit
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // RENDER: Turnkey Client Setup & Requirement Wizard (Steps 1–4)
  // ─────────────────────────────────────────────────────────────────────────────
  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="bg-gradient-to-r from-purple-500/10 via-slate-50 to-purple-500/5 dark:from-purple-950/40 dark:via-zinc-900/60 dark:to-zinc-900/60 p-6 rounded-3xl border border-purple-500/30 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-black text-slate-900 dark:text-white flex items-center gap-2.5">
              <Sliders className="w-5 h-5 text-purple-600 dark:text-purple-400" />
              Client Requirement Setup & Turnkey Delivery Engine
            </h2>
            <p className="text-xs text-slate-600 dark:text-zinc-400 mt-1 max-w-3xl">
              Configure RMT according to client requirements — industry rules, terminology, departments, custom renewal fields, and enterprise SSO — then provision and deliver a turnkey application with 1-click handover.
            </p>
          </div>

          {/* Quick Preset Selector */}
          <div className="flex items-center gap-2 bg-white dark:bg-zinc-950 p-1.5 rounded-2xl border border-slate-200 dark:border-zinc-800 shadow-2xs">
            <span className="text-[10px] font-bold text-slate-500 uppercase px-2">Preset:</span>
            {['software', 'equipment', 'telecom'].map((pKey) => (
              <button
                key={pKey}
                type="button"
                onClick={() => handleSelectIndustry(pKey)}
                className={`px-2.5 py-1 rounded-xl text-xs font-bold transition cursor-pointer ${
                  onboardForm.industry === pKey
                    ? 'bg-purple-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-zinc-400 hover:text-purple-600'
                }`}
              >
                {INDUSTRY_PRESETS[pKey]?.label.split(' ')[0]}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Step Navigation Pill Tabs */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
        {[
          { num: 1, title: '1. Organization & Plan', desc: 'Identity & Licensing', icon: Building2 },
          { num: 2, title: '2. Business Setup', desc: 'Industry & Attributes', icon: Layers },
          { num: 3, title: '3. Enterprise SSO', desc: 'Identity Provider & JIT', icon: ShieldCheck },
          { num: 4, title: '4. Turnkey Delivery', desc: 'Handover & Provision', icon: Zap },
        ].map((s) => {
          const Icon = s.icon;
          const isCurrent = currentStep === s.num;
          const isDone = currentStep > s.num;
          return (
            <button
              key={s.num}
              type="button"
              onClick={() => setCurrentStep(s.num)}
              className={`p-3.5 rounded-2xl border text-left transition cursor-pointer ${
                isCurrent
                  ? 'bg-purple-600 text-white border-purple-600 shadow-md shadow-purple-600/20'
                  : isDone
                  ? 'bg-purple-50 dark:bg-purple-950/20 border-purple-200 dark:border-purple-800/40 text-purple-900 dark:text-purple-300'
                  : 'bg-white dark:bg-zinc-900/60 border-slate-200 dark:border-zinc-800 text-slate-700 dark:text-zinc-400 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between mb-1">
                <span className="text-xs font-bold flex items-center gap-1.5">
                  <Icon className="w-3.5 h-3.5" />
                  {s.title}
                </span>
                {isDone && <Check className="w-3.5 h-3.5 text-purple-600 dark:text-purple-300" />}
              </div>
              <span className={`text-[11px] block truncate ${isCurrent ? 'text-purple-100' : 'text-slate-500 dark:text-zinc-400'}`}>
                {s.desc}
              </span>
            </button>
          );
        })}
      </div>

      {/* FORM BODY */}
      <form onSubmit={onSubmit}>
        {/* ── STEP 1: Organization & Subscription Plan ────────────────────────── */}
        {currentStep === 1 && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 animate-fade-in">
            {/* Column 1: Organization Identity */}
            <div className="p-6 rounded-3xl bg-white dark:bg-zinc-900/70 border border-slate-200 dark:border-zinc-800 space-y-4 shadow-xs">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-2 border-b border-slate-200 dark:border-zinc-800 pb-3">
                <Building2 className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                Client Company Profile
              </h3>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                  Client Company Display Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Apex Cloud Solutions"
                  value={onboardForm.company_name}
                  onChange={(e) => {
                    const val = e.target.value;
                    const autoSlug = val
                      .toLowerCase()
                      .replace(/[^a-z0-9]+/g, '-')
                      .replace(/^-+|-+$/g, '')
                      .slice(0, 30);
                    setOnboardForm((prev) => ({
                      ...prev,
                      company_name: val,
                      legal_name: prev.legal_name || val,
                      slug: prev.slug ? prev.slug : autoSlug,
                    }));
                  }}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-zinc-950 border border-slate-300 dark:border-zinc-800 text-slate-900 dark:text-white text-xs focus:outline-none focus:border-purple-500 shadow-2xs"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                  Subdomain Slug (URL Identifier) *
                </label>
                <div className="flex items-center">
                  <input
                    type="text"
                    required
                    pattern="^[a-z0-9]([a-z0-9-]{1,28}[a-z0-9])?$"
                    placeholder="apex-cloud"
                    value={onboardForm.slug}
                    onChange={(e) =>
                      setOnboardForm({
                        ...onboardForm,
                        slug: e.target.value.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, ''),
                      })
                    }
                    className="w-full px-3.5 py-2.5 rounded-l-xl bg-white dark:bg-zinc-950 border border-slate-300 dark:border-zinc-800 text-purple-700 dark:text-purple-300 font-mono text-xs focus:outline-none focus:border-purple-500 shadow-2xs"
                  />
                  <span className="px-3 py-2.5 rounded-r-xl bg-slate-100 dark:bg-zinc-800/80 border border-l-0 border-slate-300 dark:border-zinc-800 text-slate-600 dark:text-zinc-400 text-xs font-mono">
                    .rmt.app
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                    Renewal ID Prefix
                  </label>
                  <input
                    type="text"
                    placeholder="RMT"
                    value={onboardForm.id_prefix}
                    onChange={(e) => setOnboardForm({ ...onboardForm, id_prefix: e.target.value.toUpperCase() })}
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-zinc-950 border border-slate-300 dark:border-zinc-800 text-slate-900 dark:text-white text-xs font-mono shadow-2xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                    State Code (GST)
                  </label>
                  <input
                    type="text"
                    placeholder="33 (TN)"
                    value={onboardForm.state_code}
                    onChange={(e) => setOnboardForm({ ...onboardForm, state_code: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-zinc-950 border border-slate-300 dark:border-zinc-800 text-slate-900 dark:text-white text-xs font-mono shadow-2xs"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                  GSTIN / Tax ID (Optional)
                </label>
                <input
                  type="text"
                  placeholder="33AAAAA0000A1Z5"
                  value={onboardForm.gstin}
                  onChange={(e) => setOnboardForm({ ...onboardForm, gstin: e.target.value.toUpperCase() })}
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-zinc-950 border border-slate-300 dark:border-zinc-800 text-slate-900 dark:text-white text-xs font-mono shadow-2xs"
                />
              </div>
            </div>

            {/* Column 2: Plan & Designated Super Admin */}
            <div className="p-6 rounded-3xl bg-white dark:bg-zinc-900/70 border border-slate-200 dark:border-zinc-800 space-y-4 shadow-xs">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-2 border-b border-slate-200 dark:border-zinc-800 pb-3">
                <Sparkles className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                Subscription Plan & Admin Credentials
              </h3>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1.5">
                  Select License Tier *
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { id: 'trial', name: '7-Day Free Trial', price: '₹0' },
                    { id: 'starter', name: 'Starter (4 seats)', price: '₹2,999/mo' },
                    { id: 'growth', name: 'Growth (10 seats)', price: '₹9,999/mo' },
                    { id: 'business', name: 'Business (25 seats)', price: '₹24,999/mo' },
                  ].map((p) => (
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

              <div className="pt-2 border-t border-slate-200 dark:border-zinc-800 space-y-3">
                <span className="text-[11px] font-bold text-slate-500 dark:text-zinc-400 uppercase tracking-wider block">
                  Designated Super Admin (Client Lead)
                </span>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                    Super Admin Full Name *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Ramesh Kumar"
                    value={onboardForm.super_admin_name}
                    onChange={(e) => setOnboardForm({ ...onboardForm, super_admin_name: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-zinc-950 border border-slate-300 dark:border-zinc-800 text-slate-900 dark:text-white text-xs shadow-2xs"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                      Super Admin Email *
                    </label>
                    <input
                      type="email"
                      required
                      placeholder="admin@client.com"
                      value={onboardForm.super_admin_email}
                      onChange={(e) => {
                        const em = e.target.value;
                        setOnboardForm((prev) => ({
                          ...prev,
                          super_admin_email: em,
                          super_admin_username: prev.super_admin_username || em.split('@')[0],
                        }));
                      }}
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-zinc-950 border border-slate-300 dark:border-zinc-800 text-slate-900 dark:text-white text-xs shadow-2xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                      Admin Username *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="ramesh_admin"
                      value={onboardForm.super_admin_username}
                      onChange={(e) => setOnboardForm({ ...onboardForm, super_admin_username: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-zinc-950 border border-slate-300 dark:border-zinc-800 text-slate-900 dark:text-white text-xs font-mono shadow-2xs"
                    />
                  </div>
                </div>
              </div>

              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  onClick={() => setCurrentStep(2)}
                  className="px-5 py-2.5 rounded-xl text-xs font-bold bg-purple-600 hover:bg-purple-500 text-white flex items-center gap-1.5 transition cursor-pointer shadow-md shadow-purple-600/20"
                >
                  <span>Next: Business Setup</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ── STEP 2: Business & Domain Setup (Migrated from Business Setup) ───── */}
        {currentStep === 2 && (
          <div className="space-y-6 animate-fade-in">
            {/* Industry Preset Cards */}
            <div className="p-6 rounded-3xl bg-white dark:bg-zinc-900/70 border border-slate-200 dark:border-zinc-800 space-y-4 shadow-xs">
              <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-zinc-800">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-2">
                    <Layers className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                    Select Industry Template according to Client Requirements
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                    Applies the client's domain defaults for terminology, contract types, pricing models, and workflow stages.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-3">
                {Object.values(INDUSTRY_PRESETS).map((p) => {
                  const isSelected = (onboardForm.industry || 'software') === p.key;
                  return (
                    <div
                      key={p.key}
                      onClick={() => handleSelectIndustry(p.key)}
                      className={`p-4 rounded-2xl border text-left cursor-pointer transition-all ${
                        isSelected
                          ? 'bg-purple-500/15 border-purple-500 shadow-md shadow-purple-500/10'
                          : 'bg-slate-50 dark:bg-zinc-950 border-slate-200 dark:border-zinc-800 hover:border-purple-300'
                      }`}
                    >
                      <span className="text-[10px] font-bold text-purple-600 dark:text-purple-400 uppercase tracking-wider block mb-1">
                        {p.badge}
                      </span>
                      <h4 className="text-xs font-bold text-slate-900 dark:text-white mb-1">{p.label}</h4>
                      <p className="text-[10px] text-slate-500 dark:text-zinc-400 leading-relaxed line-clamp-3">
                        {p.description}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Terminology & Department Customization Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Terminology Customization */}
              <div className="p-6 rounded-3xl bg-white dark:bg-zinc-900/70 border border-slate-200 dark:border-zinc-800 space-y-4 shadow-xs">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-2 border-b border-slate-200 dark:border-zinc-800 pb-3">
                  <Tag className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  Client Terminology Mapping
                </h3>
                <p className="text-xs text-slate-500 dark:text-zinc-400">
                  Adapt the platform terms to match what the client calls their business concepts.
                </p>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                      What client calls "Renewals"
                    </label>
                    <input
                      type="text"
                      value={onboardForm.terminology?.renewal || 'Renewal'}
                      onChange={(e) =>
                        setOnboardForm((prev) => ({
                          ...prev,
                          terminology: { ...prev.terminology, renewal: e.target.value },
                        }))
                      }
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-zinc-950 border border-slate-300 dark:border-zinc-800 text-slate-900 dark:text-white text-xs shadow-2xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                      What client calls "Services"
                    </label>
                    <input
                      type="text"
                      value={onboardForm.terminology?.service || 'Service'}
                      onChange={(e) =>
                        setOnboardForm((prev) => ({
                          ...prev,
                          terminology: { ...prev.terminology, service: e.target.value },
                        }))
                      }
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-zinc-950 border border-slate-300 dark:border-zinc-800 text-slate-900 dark:text-white text-xs shadow-2xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                      What client calls "Clients"
                    </label>
                    <input
                      type="text"
                      value={onboardForm.terminology?.client || 'Client'}
                      onChange={(e) =>
                        setOnboardForm((prev) => ({
                          ...prev,
                          terminology: { ...prev.terminology, client: e.target.value },
                        }))
                      }
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-zinc-950 border border-slate-300 dark:border-zinc-800 text-slate-900 dark:text-white text-xs shadow-2xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                      Contact Person Label
                    </label>
                    <input
                      type="text"
                      value={onboardForm.terminology?.owner || 'Account Manager'}
                      onChange={(e) =>
                        setOnboardForm((prev) => ({
                          ...prev,
                          terminology: { ...prev.terminology, owner: e.target.value },
                        }))
                      }
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-zinc-950 border border-slate-300 dark:border-zinc-800 text-slate-900 dark:text-white text-xs shadow-2xs"
                    />
                  </div>
                </div>
              </div>

              {/* Department Setup */}
              <div className="p-6 rounded-3xl bg-white dark:bg-zinc-900/70 border border-slate-200 dark:border-zinc-800 space-y-4 shadow-xs">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-2 border-b border-slate-200 dark:border-zinc-800 pb-3">
                  <Workflow className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                  Pre-Configured Departments
                </h3>
                <p className="text-xs text-slate-500 dark:text-zinc-400">
                  Provision initial operational departments for the client team.
                </p>

                {/* Add Dept Row */}
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="e.g. Managed Workspace Services"
                    value={newDeptInput}
                    onChange={(e) => setNewDeptInput(e.target.value)}
                    className="flex-1 px-3 py-2 rounded-xl bg-white dark:bg-zinc-950 border border-slate-300 dark:border-zinc-800 text-slate-900 dark:text-white text-xs shadow-2xs"
                  />
                  <button
                    type="button"
                    onClick={handleAddDept}
                    className="px-3.5 py-2 rounded-xl text-xs font-bold bg-purple-600 hover:bg-purple-500 text-white flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add
                  </button>
                </div>

                {/* Dept Chips List */}
                <div className="flex flex-wrap gap-2 pt-2">
                  {(onboardForm.departments || []).map((dept, idx) => (
                    <span
                      key={idx}
                      className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-purple-500/10 text-purple-700 dark:text-purple-300 border border-purple-500/25 flex items-center gap-2"
                    >
                      <span>{dept}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveDept(idx)}
                        className="hover:text-rose-600 cursor-pointer text-slate-400"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              </div>
            </div>

            {/* Custom Renewal Attributes / Fields */}
            <div className="p-6 rounded-3xl bg-white dark:bg-zinc-900/70 border border-slate-200 dark:border-zinc-800 space-y-4 shadow-xs">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-2 border-b border-slate-200 dark:border-zinc-800 pb-3">
                <Sliders className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                Custom Renewal Attributes & Contract Fields
              </h3>
              <p className="text-xs text-slate-500 dark:text-zinc-400">
                Fields required by the client to track contracts (e.g. PO Number, SLA Tier, Serial No, License Key).
              </p>

              {/* Add Field Inputs */}
              <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
                <input
                  type="text"
                  placeholder="Field Key (e.g. po_number)"
                  value={newFieldKey}
                  onChange={(e) => setNewFieldKey(e.target.value)}
                  className="px-3 py-2 rounded-xl bg-white dark:bg-zinc-950 border border-slate-300 dark:border-zinc-800 text-slate-900 dark:text-white text-xs shadow-2xs font-mono"
                />
                <input
                  type="text"
                  placeholder="Display Label (e.g. Purchase Order No.)"
                  value={newFieldLabel}
                  onChange={(e) => setNewFieldLabel(e.target.value)}
                  className="px-3 py-2 rounded-xl bg-white dark:bg-zinc-950 border border-slate-300 dark:border-zinc-800 text-slate-900 dark:text-white text-xs shadow-2xs"
                />
                <select
                  value={newFieldType}
                  onChange={(e) => setNewFieldType(e.target.value)}
                  className="px-3 py-2 rounded-xl bg-white dark:bg-zinc-950 border border-slate-300 dark:border-zinc-800 text-slate-900 dark:text-white text-xs shadow-2xs"
                >
                  <option value="text">Text Field</option>
                  <option value="number">Numeric</option>
                  <option value="date">Date Field</option>
                  <option value="select">Dropdown Options</option>
                </select>
                <button
                  type="button"
                  onClick={handleAddCustomField}
                  className="px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white flex items-center justify-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Attribute
                </button>
              </div>

              {/* Field Tags */}
              <div className="flex flex-wrap gap-2 pt-2">
                {(onboardForm.custom_fields || []).map((f, idx) => (
                  <span
                    key={idx}
                    className="px-3 py-1.5 rounded-xl text-xs bg-slate-100 dark:bg-zinc-800 text-slate-800 dark:text-zinc-200 border border-slate-200 dark:border-zinc-700 flex items-center gap-2"
                  >
                    <strong className="text-purple-600 dark:text-purple-400 font-mono text-[11px]">{f.key}</strong>: {f.label} ({f.type})
                    <button
                      type="button"
                      onClick={() => handleRemoveCustomField(idx)}
                      className="hover:text-rose-600 cursor-pointer text-slate-400"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>

              <div className="flex justify-between pt-4 border-t border-slate-200 dark:border-zinc-800">
                <button
                  type="button"
                  onClick={() => setCurrentStep(1)}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700 flex items-center gap-1.5 transition cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back: Profile & Plan</span>
                </button>

                <button
                  type="button"
                  onClick={() => setCurrentStep(3)}
                  className="px-5 py-2.5 rounded-xl text-xs font-bold bg-purple-600 hover:bg-purple-500 text-white flex items-center gap-1.5 transition cursor-pointer shadow-md shadow-purple-600/20"
                >
                  <span>Next: Enterprise SSO</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ── STEP 3: Enterprise Sign-In / SSO (Migrated from Enterprise Sign-In) ── */}
        {currentStep === 3 && (
          <div className="space-y-6 animate-fade-in">
            <div className="p-6 rounded-3xl bg-white dark:bg-zinc-900/70 border border-slate-200 dark:border-zinc-800 space-y-5 shadow-xs">
              <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-zinc-800">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                    Enterprise Single Sign-On (SSO) Provisioning
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                    Connect the client's corporate identity provider so their team logs in with Microsoft Entra / Azure AD, Okta, or Google Workspace.
                  </p>
                </div>

                {/* Enable SSO Toggle */}
                <label className="flex items-center gap-2 text-xs font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(onboardForm.sso_config?.enabled)}
                    onChange={(e) =>
                      setOnboardForm((prev) => ({
                        ...prev,
                        sso_config: {
                          ...prev.sso_config,
                          enabled: e.target.checked,
                          type: prev.sso_config?.type || 'oidc',
                          name: prev.sso_config?.name || `${prev.company_name || 'Client'} Enterprise SSO`,
                          domains: prev.sso_config?.domains || [prev.slug ? `${prev.slug}.com` : 'client.com'],
                          defaultRole: prev.sso_config?.defaultRole || 'user',
                          jit: prev.sso_config?.jit !== false,
                        },
                      }))
                    }
                    className="w-4 h-4 accent-purple-600 cursor-pointer rounded"
                  />
                  <span className="text-slate-900 dark:text-white">Enable Enterprise SSO for Client</span>
                </label>
              </div>

              {onboardForm.sso_config?.enabled ? (
                <div className="space-y-4 pt-2">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    {[
                      { id: 'oidc', title: 'OpenID Connect (OIDC)', desc: 'Azure AD / Entra ID, Okta, Google Workspace' },
                      { id: 'saml', title: 'SAML 2.0', desc: 'Standard SAML 2.0 Identity Providers' },
                      { id: 'ldap', title: 'LDAP / Active Directory', desc: 'On-premise directory synchronization' },
                    ].map((proto) => (
                      <div
                        key={proto.id}
                        onClick={() =>
                          setOnboardForm((prev) => ({
                            ...prev,
                            sso_config: { ...prev.sso_config, type: proto.id },
                          }))
                        }
                        className={`p-3.5 rounded-2xl border text-left cursor-pointer transition ${
                          onboardForm.sso_config?.type === proto.id
                            ? 'bg-purple-500/15 border-purple-500 shadow-2xs'
                            : 'bg-slate-50 dark:bg-zinc-950 border-slate-200 dark:border-zinc-800'
                        }`}
                      >
                        <h4 className="text-xs font-bold text-slate-900 dark:text-white">{proto.title}</h4>
                        <p className="text-[10px] text-slate-500 mt-0.5">{proto.desc}</p>
                      </div>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                        SSO Provider Name
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. Azure AD - Corporate Login"
                        value={onboardForm.sso_config?.name || ''}
                        onChange={(e) =>
                          setOnboardForm((prev) => ({
                            ...prev,
                            sso_config: { ...prev.sso_config, name: e.target.value },
                          }))
                        }
                        className="w-full px-3 py-2 rounded-xl bg-white dark:bg-zinc-950 border border-slate-300 dark:border-zinc-800 text-slate-900 dark:text-white text-xs shadow-2xs"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                        Corporate Email Domains (Comma-separated) *
                      </label>
                      <input
                        type="text"
                        placeholder="clientcorp.com, clientgroup.in"
                        value={(onboardForm.sso_config?.domains || []).join(', ')}
                        onChange={(e) =>
                          setOnboardForm((prev) => ({
                            ...prev,
                            sso_config: {
                              ...prev.sso_config,
                              domains: e.target.value.split(',').map((d) => d.trim()).filter(Boolean),
                            },
                          }))
                        }
                        className="w-full px-3 py-2 rounded-xl bg-white dark:bg-zinc-950 border border-slate-300 dark:border-zinc-800 text-slate-900 dark:text-white text-xs shadow-2xs font-mono"
                      />
                    </div>
                  </div>

                  {onboardForm.sso_config?.type === 'oidc' && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                          OIDC Issuer URL
                        </label>
                        <input
                          type="text"
                          placeholder="https://login.microsoftonline.com/{tenant-id}/v2.0"
                          value={onboardForm.sso_config?.issuer || ''}
                          onChange={(e) =>
                            setOnboardForm((prev) => ({
                              ...prev,
                              sso_config: { ...prev.sso_config, issuer: e.target.value },
                            }))
                          }
                          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-zinc-950 border border-slate-300 dark:border-zinc-800 text-slate-900 dark:text-white text-xs shadow-2xs font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                          Client ID (App Registration)
                        </label>
                        <input
                          type="text"
                          placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                          value={onboardForm.sso_config?.clientId || ''}
                          onChange={(e) =>
                            setOnboardForm((prev) => ({
                              ...prev,
                              sso_config: { ...prev.sso_config, clientId: e.target.value },
                            }))
                          }
                          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-zinc-950 border border-slate-300 dark:border-zinc-800 text-slate-900 dark:text-white text-xs shadow-2xs font-mono"
                        />
                      </div>
                    </div>
                  )}

                  {onboardForm.sso_config?.type === 'saml' && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                          IdP SAML Single Sign-On URL
                        </label>
                        <input
                          type="text"
                          placeholder="https://login.microsoftonline.com/saml2"
                          value={onboardForm.sso_config?.entryPoint || ''}
                          onChange={(e) =>
                            setOnboardForm((prev) => ({
                              ...prev,
                              sso_config: { ...prev.sso_config, entryPoint: e.target.value },
                            }))
                          }
                          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-zinc-950 border border-slate-300 dark:border-zinc-800 text-slate-900 dark:text-white text-xs shadow-2xs font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                          IdP X.509 Certificate (PEM)
                        </label>
                        <textarea
                          rows="2"
                          placeholder="MIIC8DCCAdigAwIBAgIQ..."
                          value={onboardForm.sso_config?.idpCert || ''}
                          onChange={(e) =>
                            setOnboardForm((prev) => ({
                              ...prev,
                              sso_config: { ...prev.sso_config, idpCert: e.target.value },
                            }))
                          }
                          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-zinc-950 border border-slate-300 dark:border-zinc-800 text-slate-900 dark:text-white text-xs shadow-2xs font-mono"
                        />
                      </div>
                    </div>
                  )}

                  <div className="flex items-center gap-6 pt-2">
                    <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                      <input
                        type="checkbox"
                        checked={onboardForm.sso_config?.jit !== false}
                        onChange={(e) =>
                          setOnboardForm((prev) => ({
                            ...prev,
                            sso_config: { ...prev.sso_config, jit: e.target.checked },
                          }))
                        }
                        className="accent-purple-600 rounded"
                      />
                      <span>Enable Just-in-Time (JIT) Automatic Account Provisioning</span>
                    </label>

                    <div className="flex items-center gap-2 text-xs">
                      <span className="text-slate-500">Default Assigned Role:</span>
                      <select
                        value={onboardForm.sso_config?.defaultRole || 'user'}
                        onChange={(e) =>
                          setOnboardForm((prev) => ({
                            ...prev,
                            sso_config: { ...prev.sso_config, defaultRole: e.target.value },
                          }))
                        }
                        className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs font-bold"
                      >
                        <option value="user">Team Member (User)</option>
                        <option value="dept_admin">Department Admin</option>
                      </select>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="p-8 rounded-2xl bg-slate-50 dark:bg-zinc-950/60 border border-dashed border-slate-300 dark:border-zinc-800 text-center space-y-2">
                  <KeyRound className="w-8 h-8 text-slate-400 mx-auto" />
                  <h4 className="text-xs font-bold text-slate-700 dark:text-zinc-300">
                    Standard Authentication Active
                  </h4>
                  <p className="text-xs text-slate-500 max-w-md mx-auto">
                    Users will sign in using email, permanent password, and authenticator codes. Check the box above if the client requested Azure AD / Okta / Google Workspace SSO.
                  </p>
                </div>
              )}

              <div className="flex justify-between pt-4 border-t border-slate-200 dark:border-zinc-800">
                <button
                  type="button"
                  onClick={() => setCurrentStep(2)}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700 flex items-center gap-1.5 transition cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back: Business Setup</span>
                </button>

                <button
                  type="button"
                  onClick={() => setCurrentStep(4)}
                  className="px-5 py-2.5 rounded-xl text-xs font-bold bg-purple-600 hover:bg-purple-500 text-white flex items-center gap-1.5 transition cursor-pointer shadow-md shadow-purple-600/20"
                >
                  <span>Next: Turnkey Delivery Review</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ── STEP 4: Review, Provision & Handover ────────────────────────────── */}
        {currentStep === 4 && (
          <div className="space-y-6 animate-fade-in">
            <div className="p-6 rounded-3xl bg-white dark:bg-zinc-900/70 border border-slate-200 dark:border-zinc-800 space-y-5 shadow-xs">
              <div className="border-b border-slate-200 dark:border-zinc-800 pb-3">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  4. Turnkey Delivery Review Checklist
                </h3>
                <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                  Confirm the client setup specifications before provisioning the application and generating their handover packet.
                </p>
              </div>

              {/* Checklist Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Section A: Organization & Licensing */}
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-slate-800 dark:text-white">
                    <span className="flex items-center gap-1.5">
                      <Check className="w-4 h-4 text-emerald-500" /> Organization & Subdomain
                    </span>
                    <span className="text-purple-600 dark:text-purple-400 font-mono text-[11px] font-bold">
                      {onboardForm.slug || 'slug'}.rmt.app
                    </span>
                  </div>
                  <div className="text-xs text-slate-600 dark:text-zinc-300">
                    Company: <strong>{onboardForm.company_name || 'Acme Corp'}</strong>
                  </div>
                  <div className="text-xs text-slate-600 dark:text-zinc-300">
                    Tier: <strong className="uppercase">{onboardForm.plan_name}</strong> ({onboardForm.billing_cycle})
                  </div>
                  <div className="text-xs text-slate-600 dark:text-zinc-300">
                    Designated Super Admin: <strong>{onboardForm.super_admin_name}</strong> ({onboardForm.super_admin_email})
                  </div>
                </div>

                {/* Section B: Business Setup & Industry */}
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-slate-800 dark:text-white">
                    <span className="flex items-center gap-1.5">
                      <Check className="w-4 h-4 text-emerald-500" /> Business Setup & Terminology
                    </span>
                    <span className="text-indigo-600 dark:text-indigo-400 text-[11px] uppercase font-bold">
                      {onboardForm.industry || 'Software'}
                    </span>
                  </div>
                  <div className="text-xs text-slate-600 dark:text-zinc-300">
                    Terminology: <strong>{onboardForm.terminology?.renewal}</strong> / <strong>{onboardForm.terminology?.service}</strong> / <strong>{onboardForm.terminology?.client}</strong>
                  </div>
                  <div className="text-xs text-slate-600 dark:text-zinc-300">
                    Departments: <strong>{(onboardForm.departments || []).length} seeded</strong> ({(onboardForm.departments || []).slice(0, 2).join(', ')}...)
                  </div>
                  <div className="text-xs text-slate-600 dark:text-zinc-300">
                    Custom Attributes: <strong>{(onboardForm.custom_fields || []).length} active</strong>
                  </div>
                </div>

                {/* Section C: Enterprise SSO */}
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-slate-800 dark:text-white">
                    <span className="flex items-center gap-1.5">
                      <Check className="w-4 h-4 text-emerald-500" /> Enterprise Sign-in (SSO)
                    </span>
                    <span className="text-[11px] font-bold text-slate-700 dark:text-zinc-300">
                      {onboardForm.sso_config?.enabled ? String(onboardForm.sso_config.type).toUpperCase() : 'Standard Auth'}
                    </span>
                  </div>
                  <div className="text-xs text-slate-600 dark:text-zinc-300">
                    Status: {onboardForm.sso_config?.enabled ? 'Enabled with corporate domain matching' : 'Standard email & authenticator login'}
                  </div>
                  {onboardForm.sso_config?.enabled && (
                    <div className="text-xs text-slate-600 dark:text-zinc-300 font-mono">
                      Domains: {(onboardForm.sso_config.domains || []).join(', ')}
                    </div>
                  )}
                </div>

                {/* Section D: Turnkey Delivery Protocol */}
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-slate-800 dark:text-white">
                    <span className="flex items-center gap-1.5">
                      <Check className="w-4 h-4 text-emerald-500" /> Handover Protocol
                    </span>
                    <span className="text-emerald-600 dark:text-emerald-400 text-[11px] font-bold">
                      Ready to Deliver
                    </span>
                  </div>
                  <div className="text-xs text-slate-600 dark:text-zinc-300">
                    Welcome activation email will be automatically dispatched to <strong>{onboardForm.super_admin_email || 'client'}</strong>.
                  </div>
                  <div className="text-xs text-slate-600 dark:text-zinc-300">
                    Complete handover dossier will be generated for immediate copying.
                  </div>
                </div>
              </div>

              {/* Big Action Button */}
              <div className="pt-4 flex items-center justify-between border-t border-slate-200 dark:border-zinc-800">
                <button
                  type="button"
                  onClick={() => setCurrentStep(3)}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700 flex items-center gap-1.5 transition cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back: Enterprise SSO</span>
                </button>

                <button
                  type="submit"
                  disabled={onboardingSubmitting}
                  className="px-6 py-3 rounded-2xl text-xs font-bold bg-gradient-to-r from-purple-600 via-indigo-600 to-emerald-600 hover:from-purple-500 hover:to-emerald-500 text-white shadow-lg shadow-purple-600/30 transition cursor-pointer flex items-center gap-2"
                >
                  {onboardingSubmitting ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>Provisioning Turnkey Client Workspace...</span>
                    </>
                  ) : (
                    <>
                      <Zap className="w-4 h-4" />
                      <span>Provision Turnkey Workspace & Deliver Application</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        )}
      </form>
    </div>
  );
}

