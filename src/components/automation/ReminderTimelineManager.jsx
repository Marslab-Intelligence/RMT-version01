import React, { useState, useEffect } from 'react';
import AppSelect from '../AppSelect';
import TimePicker from '../TimePicker';
import {
  Clock, Plus, Trash2, ShieldAlert, Sparkles, CheckCircle2,
  AlertCircle, ArrowRight, Mail, Users, Bell, RotateCcw,
  Sliders, Save, Check, Info, Calendar
} from 'lucide-react';
import toast from 'react-hot-toast';

const MAX_MILESTONES = 5;

const PRESET_TEMPLATES = [
  {
    name: 'Standard 5-Step Balanced (Recommended)',
    desc: '30d Early Notice, 15d Reminder, 7d Urgent, 3d Final Call, 0d Expiration',
    steps: [
      { id: 'step_30', days_before: 30, label: '30 Days Before (Advance Notice)', channels: ['email'], recipients: ['client'], template: 'renewal_stage_30d' },
      { id: 'step_15', days_before: 15, label: '15 Days Before (Midway Reminder)', channels: ['email'], recipients: ['client', 'department'], template: 'renewal_stage_15d' },
      { id: 'step_7',  days_before: 7,  label: '7 Days Before (Urgent Notice)',   channels: ['email'], recipients: ['client'], template: 'renewal_stage_7d' },
      { id: 'step_3',  days_before: 3,  label: '3 Days Before (Final Call)',      channels: ['email'], recipients: ['client', 'department'], template: 'renewal_stage_3d' },
      { id: 'step_0',  days_before: 0,  label: 'Due Date / Expiration Day',       channels: ['email'], recipients: ['client'], template: 'renewal_stage_0d' },
    ]
  },
  {
    name: 'Compact 3-Step Cadence',
    desc: '30d Advance, 7d Warning, 0d Due Date',
    steps: [
      { id: 'step_30', days_before: 30, label: '30 Days Before (Early Notice)', channels: ['email'], recipients: ['client'], template: 'renewal_stage_30d' },
      { id: 'step_7',  days_before: 7,  label: '7 Days Before (Urgent Reminder)', channels: ['email'], recipients: ['client', 'department'], template: 'renewal_stage_7d' },
      { id: 'step_0',  days_before: 0,  label: 'Due Date / Expiration Day',       channels: ['email'], recipients: ['client'], template: 'renewal_stage_0d' },
    ]
  },
  {
    name: 'Extended 4-Step Standard',
    desc: '45d Procurement Headstart, 30d Commercial, 14d Reminder, 0d Expiry',
    steps: [
      { id: 'step_45', days_before: 45, label: '45 Days Before (Procurement Headstart)', channels: ['email'], recipients: ['client'], template: 'renewal_stage_45d' },
      { id: 'step_30', days_before: 30, label: '30 Days Before (Commercial Proposal)', channels: ['email'], recipients: ['client'], template: 'renewal_stage_30d' },
      { id: 'step_14', days_before: 14, label: '14 Days Before (Mid-Term Reminder)',  channels: ['email'], recipients: ['client', 'department'], template: 'renewal_stage_14d' },
      { id: 'step_0',  days_before: 0,  label: 'Due Date / Expiration Day',            channels: ['email'], recipients: ['client'], template: 'renewal_stage_0d' },
    ]
  },
];

export default function ReminderTimelineManager({ token, user }) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [timelineId, setTimelineId] = useState(null);
  const [isActive, setIsActive] = useState(true);
  const [steps, setSteps] = useState([]);
  const [updatedAt, setUpdatedAt] = useState(null);

  // Daily send time (tenant timezone)
  const [sendInfo, setSendInfo] = useState(null);
  const [sendTime, setSendTime] = useState('09:00');
  const [sendTz, setSendTz] = useState('Asia/Kolkata');
  const [savingTime, setSavingTime] = useState(false);

  const isSuperAdmin = user?.role === 'super_admin' || user?.role === 'ceo';

  // Normalize steps with stable unique IDs
  const normalizeSteps = (rawSteps) => {
    return (rawSteps || []).slice(0, MAX_MILESTONES).map((s, idx) => ({
      ...s,
      uid: s.uid || s.id || `uid_${s.days_before ?? idx}_${Date.now()}_${idx}_${Math.random().toString(36).substr(2, 6)}`,
      id: s.id || `step_${s.days_before ?? idx}_${idx}`,
      days_before: s.days_before !== undefined && s.days_before !== '' ? Number(s.days_before) : 0,
      label: s.label || (Number(s.days_before) === 0 ? 'Due Date / Expiration Day' : `${s.days_before} Days Before Expiration`),
      recipients: Array.isArray(s.recipients) && s.recipients.length > 0 ? s.recipients : ['client'],
      channels: Array.isArray(s.channels) && s.channels.length > 0 ? s.channels : ['email'],
      template: s.template && s.template !== 'client_mail' ? s.template : (Number(s.days_before) === 0 ? 'renewal_stage_0d' : `renewal_stage_${s.days_before}d`),
    }));
  };

  // Load current timeline from backend
  const fetchTimeline = async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/automation/timelines', {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (res.ok) {
        // Look for tenant-scoped timeline
        const tenantTimeline = (data.timelines || []).find((t) => t.scope_type === 'tenant') || data.timelines?.[0];
        if (tenantTimeline && Array.isArray(tenantTimeline.steps) && tenantTimeline.steps.length > 0) {
          setTimelineId(tenantTimeline.id);
          setIsActive(tenantTimeline.is_active !== false);
          setSteps(normalizeSteps(tenantTimeline.steps));
          setUpdatedAt(tenantTimeline.updated_at);
        } else if (Array.isArray(data.default_steps) && data.default_steps.length > 0) {
          setSteps(normalizeSteps(data.default_steps));
        } else {
          setSteps(normalizeSteps(PRESET_TEMPLATES[0].steps));
        }
      } else {
        toast.error(data.error || 'Failed to fetch reminder timeline');
      }
    } catch (err) {
      console.error(err);
      toast.error('Network error loading reminder timeline');
    } finally {
      setLoading(false);
    }
  };

  const fetchSendTime = async () => {
    try {
      const res = await fetch('/api/automation/send-time', { headers: { Authorization: `Bearer ${token}` } });
      if (res.ok) {
        const d = await res.json();
        setSendInfo(d);
        setSendTime(d.sendTime || '09:00');
        setSendTz(d.timezone);
      }
    } catch { /* non-fatal */ }
  };

  const handleSaveSendTime = async () => {
    setSavingTime(true);
    try {
      const res = await fetch('/api/automation/send-time', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ sendTime, timezone: sendTz }),
      });
      const d = await res.json();
      if (!res.ok) { toast.error(d.error || 'Failed to save send time'); return; }
      setSendInfo(d);
      toast.success(`Renewal emails will be sent daily from ${d.sendTime} (${d.timezone}).`);
    } catch {
      toast.error('Network error saving send time');
    } finally {
      setSavingTime(false);
    }
  };

  useEffect(() => {
    fetchTimeline();
    fetchSendTime();
  }, [token]);

  // Handle milestone edits by stable ID
  const handleUpdateStep = (stepUid, field, value) => {
    setSteps((prev) =>
      prev.map((s) => {
        if ((s.uid || s.id) !== stepUid) return s;
        const updated = { ...s };
        if (field === 'days_before') {
          const num = value === '' ? '' : Math.max(0, Math.min(365, parseInt(value, 10) || 0));
          updated.days_before = num;
          // Keep uid and id stable!
          if (!updated.label || updated.label.includes('Days Before') || updated.label.includes('Due Date')) {
            updated.label = num === 0 ? 'Due Date / Expiration Day' : `${num} Days Before Expiration`;
          }
        } else {
          updated[field] = value;
        }
        return updated;
      })
    );
  };

  // Sort descending when day input is blurred
  const handleBlurDays = () => {
    setSteps((prev) =>
      [...prev].sort((a, b) => (Number(b.days_before) || 0) - (Number(a.days_before) || 0))
    );
  };

  // Toggle recipient checkbox by stable ID
  const handleToggleRecipient = (stepUid, recipientKey) => {
    setSteps((prev) =>
      prev.map((s) => {
        if ((s.uid || s.id) !== stepUid) return s;
        const currentRecipients = s.recipients || ['client'];
        let nextRecipients;
        if (currentRecipients.includes(recipientKey)) {
          nextRecipients = currentRecipients.filter((r) => r !== recipientKey);
          if (nextRecipients.length === 0) nextRecipients = ['client'];
        } else {
          nextRecipients = [...currentRecipients, recipientKey];
        }
        return { ...s, recipients: nextRecipients };
      })
    );
  };

  // Add new milestone (strictly capped at 5)
  const handleAddMilestone = () => {
    if (steps.length >= MAX_MILESTONES) {
      toast.error(`Maximum ${MAX_MILESTONES} reminder milestones allowed.`);
      return;
    }

    // Pick an intuitive unused days_before
    const existingDays = new Set(steps.map((s) => Number(s.days_before)));
    let proposedDay = 10;
    if (existingDays.has(10)) proposedDay = 20;
    if (existingDays.has(20)) proposedDay = 5;
    if (existingDays.has(5)) proposedDay = 2;
    if (existingDays.has(2)) proposedDay = 1;

    const newStep = {
      id: `client_${proposedDay}_${Date.now()}`,
      uid: `uid_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`,
      days_before: proposedDay,
      label: `${proposedDay} Days Before Expiration`,
      channels: ['email'],
      recipients: ['client'],
      template: proposedDay === 0 ? 'renewal_stage_0d' : `renewal_stage_${proposedDay}d`,
    };

    const nextSteps = [...steps, newStep]
      .sort((a, b) => (Number(b.days_before) || 0) - (Number(a.days_before) || 0))
      .slice(0, MAX_MILESTONES);
    setSteps(nextSteps);
    toast.success(`Added ${proposedDay}-day reminder milestone (${nextSteps.length}/${MAX_MILESTONES})`);
  };

  // Delete milestone by stable ID
  const handleDeleteMilestone = (stepUid) => {
    if (steps.length <= 1) {
      toast.error('At least one reminder milestone must remain.');
      return;
    }
    const removedStep = steps.find((s) => (s.uid || s.id) === stepUid);
    setSteps((prev) => prev.filter((s) => (s.uid || s.id) !== stepUid));
    toast.success(`Removed ${removedStep?.days_before ?? ''}d reminder milestone`);
  };

  // Apply a preset
  const handleApplyPreset = (preset) => {
    setSteps(normalizeSteps(preset.steps));
    toast.success(`Applied ${preset.name} (${Math.min(preset.steps.length, MAX_MILESTONES)} milestones)`);
  };

  // Save changes to backend
  const handleSave = async () => {
    if (!isSuperAdmin) {
      toast.error('Only Super Admins can modify the reminder timeline.');
      return;
    }
    if (steps.length === 0) {
      toast.error('Please configure at least 1 reminder milestone.');
      return;
    }
    if (steps.length > MAX_MILESTONES) {
      toast.error(`Total reminders cannot exceed ${MAX_MILESTONES}.`);
      return;
    }

    setSaving(true);
    try {
      // Ensure sorted by days_before descending and strictly capped at 5
      const sortedSteps = [...steps]
        .sort((a, b) => (Number(b.days_before) || 0) - (Number(a.days_before) || 0))
        .slice(0, MAX_MILESTONES)
        .map((s, idx) => ({
          id: s.id || `reminder_${s.days_before}d_${Date.now()}_${idx}`,
          days_before: Number(s.days_before) || 0,
          label: s.label || (Number(s.days_before) === 0 ? 'Due Date (0 Days)' : `${s.days_before} Days Before Expiration`),
          channels: s.channels || ['email'],
          recipients: s.recipients || ['client'],
          template: s.template && s.template !== 'client_mail' ? s.template : (Number(s.days_before) === 0 ? 'renewal_stage_0d' : `renewal_stage_${s.days_before}d`),
        }));

      const res = await fetch('/api/automation/timelines', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          id: timelineId,
          scope_type: 'tenant',
          steps: sortedSteps,
          is_active: isActive,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to save reminder timeline');
      }

      setTimelineId(data.timeline?.id || timelineId);
      setSteps(normalizeSteps(data.timeline?.steps || sortedSteps));
      setUpdatedAt(data.timeline?.updated_at || new Date().toISOString());

      // Broadcast update event so Renewals table updates immediately
      window.dispatchEvent(new CustomEvent('timeline-updated', { detail: sortedSteps }));

      toast.success(`🎉 Renewal Reminder Timeline saved with ${sortedSteps.length} milestone(s)!`);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="py-16 text-center text-xs text-surface-400 flex flex-col items-center justify-center gap-2">
        <Clock className="w-6 h-6 animate-spin text-brand-500" />
        <span>Loading renewal reminder timeline...</span>
      </div>
    );
  }

  const ladderSteps = [...steps].sort((a, b) => (Number(b.days_before) || 0) - (Number(a.days_before) || 0));

  return (
    <div className="space-y-6 animate-fade-in pb-12">
      {/* Top Banner & Super Admin Controls */}
      <div className="p-5 rounded-2xl bg-white dark:bg-surface-800/80 border border-surface-200 dark:border-surface-700/80 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-surface-100 dark:border-surface-700/60">
          <div>
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-purple-600 to-brand-500 flex items-center justify-center text-white shadow-md shadow-purple-500/20">
                <Clock className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-bold text-surface-900 dark:text-white">
                    Renewal Reminder Timeline &amp; Sequence
                  </h2>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/20">
                    Super Admin Console
                  </span>
                </div>
                <p className="text-xs text-surface-500 dark:text-surface-400 mt-0.5">
                  Configure automated email dispatch intervals sent prior to client renewal dates.
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {/* Step Counter Badge */}
            <div className={`px-3 py-1.5 rounded-xl border flex items-center gap-2 text-xs font-bold transition-all ${
              steps.length >= MAX_MILESTONES
                ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300'
                : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
            }`}>
              <Bell className="w-3.5 h-3.5" />
              <span>
                {steps.length} of {MAX_MILESTONES} Reminders Configured
              </span>
              {steps.length >= MAX_MILESTONES && (
                <span className="px-1.5 py-0.2 rounded text-[9px] bg-amber-200 dark:bg-amber-900 text-amber-900 dark:text-amber-100 font-extrabold">
                  MAX
                </span>
              )}
            </div>

            {/* Save Button */}
            {isSuperAdmin && (
              <button
                type="button"
                onClick={handleSave}
                disabled={saving}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-brand-500 hover:bg-brand-600 active:scale-95 text-white transition-all shadow-xs flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {saving ? (
                  <>
                    <RotateCcw className="w-3.5 h-3.5 animate-spin" />
                    <span>Saving...</span>
                  </>
                ) : (
                  <>
                    <Save className="w-3.5 h-3.5" />
                    <span>Save Timeline</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>

        {/* Constraint & Engine Notice */}
        <div className="flex items-start gap-2.5 p-3 rounded-xl bg-purple-50/70 dark:bg-purple-950/30 border border-purple-200/80 dark:border-purple-800/60 text-xs text-purple-900 dark:text-purple-200">
          <Info className="w-4 h-4 text-purple-600 dark:text-purple-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold">
              Strict 5-Reminder Maximum Rule:
            </p>
            <p className="text-[11px] text-purple-700 dark:text-purple-300 leading-relaxed">
              To guarantee client inbox deliverability and prevent email exhaustion, the system allows a <strong>maximum of 5 reminder milestones</strong>. 
              The background automation scheduler evaluates every active renewal contract against this timeline every 15 minutes, automatically dispatching personalized renewal notices when each target day arrives.
            </p>
          </div>
        </div>

        {/* Daily send time */}
        <div className="p-4 rounded-2xl border border-surface-200 dark:border-surface-800 bg-surface-50/60 dark:bg-surface-900/40 flex flex-col md:flex-row md:items-end gap-4">
          <div className="flex-1">
            <div className="flex items-center gap-2 text-sm font-bold text-surface-800 dark:text-surface-100">
              <Clock className="w-4 h-4 text-brand-500" /> Send time
            </div>
            <p className="text-[11px] text-surface-500 mt-1">
              Choose the time of day renewal emails go out. Reminders due that day are held until this time, then sent once.
              {sendInfo && !sendInfo.sendTime && ' Not set yet: reminders currently go out at the next scheduler run.'}
            </p>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-surface-500 mb-1">Time</label>
              <TimePicker value={sendTime} onChange={setSendTime} disabled={!isSuperAdmin} />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-surface-500 mb-1">Timezone</label>
              <AppSelect
                value={sendTz}
                disabled={!isSuperAdmin}
                onChange={(e) => setSendTz(e.target.value)}
                className="px-3 py-2 rounded-xl bg-white dark:bg-surface-800 border border-surface-200 dark:border-surface-700 text-xs focus:outline-none focus:ring-2 focus:ring-brand-500"
              >
                {(sendInfo?.timezones || [sendTz]).map((z) => <option key={z} value={z}>{z}</option>)}
              </AppSelect>
            </div>
            {isSuperAdmin && (
              <button
                type="button"
                onClick={handleSaveSendTime}
                disabled={savingTime}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-brand-500 hover:bg-brand-600 text-white disabled:opacity-60 cursor-pointer"
              >
                {savingTime ? 'Saving…' : 'Save send time'}
              </button>
            )}
          </div>
          {sendInfo && (
            <div className="text-[11px] text-surface-500 md:text-right">
              Now: <span className="font-mono">{sendInfo.nowLocal}</span> ({sendInfo.timezone})
              {sendInfo.sendTime && <><br />Saved: <span className="font-mono font-semibold">{sendInfo.sendTime}</span></>}
            </div>
          )}
        </div>

        {/* Quick Preset Starters */}
        {isSuperAdmin && (
          <div className="pt-2">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-surface-500">
                1-Click Preset Starters (≤ 5 Milestones):
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {PRESET_TEMPLATES.map((preset, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => handleApplyPreset(preset)}
                  className="p-3 rounded-xl border border-surface-200 dark:border-surface-700/80 hover:border-brand-400 dark:hover:border-brand-600 bg-surface-50/50 dark:bg-surface-900/40 hover:bg-brand-50/20 dark:hover:bg-brand-950/20 text-left transition-all cursor-pointer group"
                >
                  <div className="flex items-center justify-between font-bold text-xs text-surface-900 dark:text-white group-hover:text-brand-600 dark:group-hover:text-brand-400">
                    <span>{preset.name}</span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-surface-200 dark:bg-surface-700 text-surface-700 dark:text-surface-300 font-mono">
                      {preset.steps.length} Reminders
                    </span>
                  </div>
                  <div className="text-[11px] text-surface-500 mt-1 line-clamp-1">
                    {preset.desc}
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Visual Timeline Ladder Flow */}
      <div className="p-5 rounded-2xl bg-white dark:bg-surface-800/80 border border-surface-200 dark:border-surface-700/80 shadow-xs space-y-3">
        <div className="flex items-center justify-between pb-2 border-b border-surface-100 dark:border-surface-700/60">
          <div className="flex items-center gap-2">
            <Sliders className="w-4 h-4 text-brand-500" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-surface-900 dark:text-white">
              Visual Execution Ladder (T-Minus Progression)
            </h3>
          </div>
          <span className="text-[11px] text-surface-400">
            Ordered from earliest notice to final due date
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-2">
          {ladderSteps.map((step, idx) => (
            <React.Fragment key={step.uid || step.id || idx}>
              <div className="flex items-center gap-2 p-2.5 rounded-xl border border-surface-200 dark:border-surface-700 bg-surface-50 dark:bg-surface-900/60 shadow-2xs">
                <div className={`w-7 h-7 rounded-lg flex items-center justify-center font-bold text-xs ${
                  Number(step.days_before) === 0
                    ? 'bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 border border-rose-300 dark:border-rose-800'
                    : 'bg-brand-50 dark:bg-brand-950 text-brand-700 dark:text-brand-300 border border-brand-200 dark:border-brand-800'
                }`}>
                  {step.days_before}d
                </div>
                <div>
                  <div className="text-xs font-bold text-surface-900 dark:text-white truncate max-w-[140px]">
                    {step.label}
                  </div>
                  <div className="text-[10px] text-surface-500 flex items-center gap-1">
                    <Mail className="w-2.5 h-2.5" />
                    <span>{(step.recipients || ['client']).join(' + ')}</span>
                  </div>
                </div>
              </div>

              {idx < ladderSteps.length - 1 && (
                <ArrowRight className="w-4 h-4 text-surface-300 dark:text-surface-600 shrink-0 hidden sm:inline" />
              )}
            </React.Fragment>
          ))}
        </div>
      </div>

      {/* Interactive Milestone Cards */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold uppercase tracking-wider text-surface-700 dark:text-surface-300">
            Milestone Configuration ({steps.length} of {MAX_MILESTONES})
          </h3>
          
          {isSuperAdmin && (
            <button
              type="button"
              onClick={handleAddMilestone}
              disabled={steps.length >= MAX_MILESTONES}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 ${
                steps.length >= MAX_MILESTONES
                  ? 'bg-surface-100 dark:bg-surface-800 text-surface-400 border border-surface-200 dark:border-surface-700 cursor-not-allowed opacity-60'
                  : 'bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800 hover:bg-purple-100 dark:hover:bg-purple-900/40 cursor-pointer'
              }`}
              title={steps.length >= MAX_MILESTONES ? 'Maximum 5 reminder milestones allowed' : 'Add another reminder milestone'}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>+ Add Reminder Milestone</span>
            </button>
          )}
        </div>

        <div className="space-y-2.5">
          {steps.map((step, idx) => {
            const stepKey = step.uid || step.id;
            return (
              <div
                key={stepKey}
                className="p-4 rounded-2xl bg-white dark:bg-surface-800/80 border border-surface-200 dark:border-surface-700/80 shadow-xs transition-all hover:border-purple-300 dark:hover:border-purple-700"
              >
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5 items-center">
                  {/* Milestone Badge & Index */}
                  <div className="sm:col-span-3 flex items-center gap-2.5">
                    <span className="w-6 h-6 rounded-full bg-surface-100 dark:bg-surface-700/80 flex items-center justify-center text-[11px] font-bold text-surface-500 shrink-0">
                      {idx + 1}
                    </span>
                    <div>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          min="0"
                          max="365"
                          disabled={!isSuperAdmin}
                          value={step.days_before}
                          onChange={(e) => handleUpdateStep(stepKey, 'days_before', e.target.value)}
                          onBlur={handleBlurDays}
                          className="w-16 px-2 py-1 text-center font-mono font-bold text-xs rounded-lg bg-surface-50 dark:bg-surface-900 border border-surface-300 dark:border-surface-600 text-surface-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-purple-500"
                        />
                        <span className="text-xs font-bold text-surface-700 dark:text-surface-300">
                          Days Before
                        </span>
                      </div>
                      <div className="text-[10px] text-surface-400 mt-0.5">
                        {Number(step.days_before) === 0 ? 'Fires on renewal due date' : `Fires at T - ${step.days_before} days`}
                      </div>
                    </div>
                  </div>

                  {/* Milestone Name */}
                  <div className="sm:col-span-4">
                    <label className="block text-[10px] font-bold text-surface-500 uppercase tracking-wider mb-1">
                      Milestone Label / Description
                    </label>
                    <input
                      type="text"
                      disabled={!isSuperAdmin}
                      value={step.label || ''}
                      onChange={(e) => handleUpdateStep(stepKey, 'label', e.target.value)}
                      placeholder="e.g. 30 Days Advance Renewal Notice"
                      className="w-full px-2.5 py-1.5 text-xs rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-surface-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-purple-500 font-medium"
                    />
                  </div>

                  {/* Recipients Toggle */}
                  <div className="sm:col-span-3">
                    <label className="block text-[10px] font-bold text-surface-500 uppercase tracking-wider mb-1">
                      Outbound Recipients
                    </label>
                    <div className="flex items-center gap-2">
                      <label className="flex items-center gap-1.5 text-xs text-surface-700 dark:text-surface-300 cursor-pointer">
                        <input
                          type="checkbox"
                          disabled={!isSuperAdmin}
                          checked={(step.recipients || []).includes('client')}
                          onChange={() => handleToggleRecipient(stepKey, 'client')}
                          className="rounded text-purple-600 focus:ring-purple-500 accent-purple-600 cursor-pointer"
                        />
                        <span>Client</span>
                      </label>

                      <label className="flex items-center gap-1.5 text-xs text-surface-700 dark:text-surface-300 cursor-pointer">
                        <input
                          type="checkbox"
                          disabled={!isSuperAdmin}
                          checked={(step.recipients || []).includes('department')}
                          onChange={() => handleToggleRecipient(stepKey, 'department')}
                          className="rounded text-purple-600 focus:ring-purple-500 accent-purple-600 cursor-pointer"
                        />
                        <span>Department (CC)</span>
                      </label>
                    </div>
                  </div>

                  {/* Actions / Delete */}
                  <div className="sm:col-span-2 flex items-center justify-end gap-2">
                    {isSuperAdmin && (
                      <button
                        type="button"
                        onClick={() => handleDeleteMilestone(stepKey)}
                        disabled={steps.length <= 1}
                        title={steps.length <= 1 ? 'At least one milestone required' : 'Delete this reminder milestone'}
                        className="p-2 rounded-xl text-surface-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  {/* Linked Email Template Badge */}
                  <div className="sm:col-span-12 mt-2 pt-2 border-t border-surface-100 dark:border-surface-700/60 flex items-center justify-between text-[11px] text-surface-500 flex-wrap gap-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <Mail className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400 shrink-0" />
                      <span>Linked Email Template: <strong className="text-surface-800 dark:text-surface-200">{Number(step.days_before) === 0 ? 'Day of Expiration / Final Notice' : `${step.days_before}-Day Renewal Notice`}</strong></span>
                      <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 border border-purple-200/60 dark:border-purple-800/60 font-semibold">
                        {step.template && step.template !== 'client_mail' ? step.template : (Number(step.days_before) === 0 ? 'renewal_stage_0d' : `renewal_stage_${step.days_before}d`)}
                      </span>
                    </div>
                    <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold flex items-center gap-1">
                      <CheckCircle2 className="w-3 h-3" />
                      Auto-dispatched at milestone
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Bottom Save Bar */}
      {isSuperAdmin && (
        <div className="p-4 rounded-2xl bg-surface-50 dark:bg-surface-900/60 border border-surface-200 dark:border-surface-700/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-surface-500">
            <CheckCircle2 className="w-4 h-4 text-emerald-500" />
            <span>
              {updatedAt ? `Last saved: ${new Date(updatedAt).toLocaleString('en-IN')}` : 'Timeline active and ready to save'}
            </span>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={fetchTimeline}
              disabled={saving}
              className="px-3 py-1.5 rounded-xl text-xs font-semibold text-surface-600 dark:text-surface-300 hover:bg-surface-200 dark:hover:bg-surface-800 transition-colors cursor-pointer"
            >
              Reset to Saved
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="px-4 py-2 rounded-xl text-xs font-bold bg-brand-500 hover:bg-brand-600 active:scale-95 text-white transition-all shadow-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save &amp; Enforce Timeline</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
