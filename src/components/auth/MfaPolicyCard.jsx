import React, { useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import { ShieldCheck, Loader2 } from 'lucide-react';
import AppSelect from '../AppSelect';
import GlassDatePicker from '../GlassDatePicker';

const ROLE_LABELS = { super_admin: 'Super Admin', dept_admin: 'Dept Admin', ceo: 'CEO', user: 'Team User', infra_manager: 'Infra Manager' };

/** Super Admin: choose which roles must use the authenticator app, and how long devices are remembered. */
export default function MfaPolicyCard({ token }) {
  const [policy, setPolicy] = useState(null);
  const [saving, setSaving] = useState(false);
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };

  useEffect(() => {
    (async () => {
      const r = await fetch('/api/admin/users/mfa-policy', { headers });
      if (r.ok) setPolicy(await r.json());
    })();
  }, [token]);

  if (!policy) return null;

  const toggle = (role) => {
    if (role === 'super_admin') return; // always required
    setPolicy((p) => ({ ...p, requiredRoles: p.requiredRoles.includes(role) ? p.requiredRoles.filter((r) => r !== role) : [...p.requiredRoles, role] }));
  };

  const save = async () => {
    setSaving(true);
    const r = await fetch('/api/admin/users/mfa-policy', { method: 'POST', headers, body: JSON.stringify({ requiredRoles: policy.requiredRoles, rememberDays: policy.rememberDays, graceUntil: policy.graceUntil || '', allowTotpLogin: policy.allowTotpLogin !== false }) });
    setSaving(false);
    if (r.ok) { setPolicy(await r.json()); toast.success('Verification policy saved.'); }
    else toast.error('Could not save the policy.');
  };

  const graceDate = policy.graceUntil ? new Date(policy.graceUntil).toISOString().slice(0, 10) : '';

  return (
    <div className="card p-6 border-slate-200/80 dark:border-white/10 shadow-xl">
      <div className="flex items-center gap-2 pb-4 mb-5 border-b border-slate-200/60 dark:border-white/10">
        <ShieldCheck className="w-5 h-5 text-brand-500" />
        <h2 className="text-base font-black text-slate-900 dark:text-white">Who must use the authenticator app</h2>
      </div>
      <div className="grid sm:grid-cols-2 gap-3 mb-5">
        {policy.availableRoles.map((role) => (
          <label key={role} className={`flex items-center gap-3 p-3 rounded-xl border text-xs font-semibold ${role === 'super_admin' ? 'opacity-80' : 'cursor-pointer'} border-slate-200 dark:border-white/10`}>
            <input type="checkbox" className="accent-purple-600 w-4 h-4" checked={policy.requiredRoles.includes(role)} disabled={role === 'super_admin'} onChange={() => toggle(role)} />
            <span className="text-slate-800 dark:text-slate-200">{ROLE_LABELS[role]}{role === 'super_admin' ? ' (always)' : ''}</span>
          </label>
        ))}
      </div>
      <div className="grid sm:grid-cols-2 gap-4 mb-5">
        <div>
          <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">Remember a device (automatically) for</label>
          <AppSelect className="w-full" value={String(policy.rememberDays)} onChange={(e) => setPolicy((p) => ({ ...p, rememberDays: parseInt(e.target.value, 10) }))}>
            <option value="0">Never — ask every time</option>
            <option value="30">30 days</option>
            <option value="90">90 days</option>
            <option value="180">180 days</option>
            <option value="365">1 year (recommended)</option>
          </AppSelect>
        </div>
        <div>
          <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">Grace period ends (optional)</label>
          <div className="flex gap-2">
            <GlassDatePicker className="flex-1" size="sm" outputFormat="YYYY-MM-DD" value={graceDate} onChange={(e, val) => { const v = val !== undefined ? val : e.target.value; setPolicy((p) => ({ ...p, graceUntil: v ? new Date(v + 'T23:59:59').toISOString() : null })); }} />
            {graceDate && <button type="button" onClick={() => setPolicy((p) => ({ ...p, graceUntil: null }))} className="text-xs text-slate-500 hover:underline cursor-pointer">Clear</button>}
          </div>
          <p className="text-[11px] text-slate-500 mt-1">Until this date, people who have not set it up yet can still sign in.</p>
        </div>
      </div>
      <label className="flex items-start gap-3 p-3 mb-5 rounded-xl border border-slate-200 dark:border-white/10 text-xs cursor-pointer">
        <input type="checkbox" className="accent-purple-600 w-4 h-4 mt-0.5" checked={policy.allowTotpLogin !== false} onChange={(e) => setPolicy((p) => ({ ...p, allowTotpLogin: e.target.checked }))} />
        <span className="text-slate-800 dark:text-slate-200">
          <b>Allow sign-in and password reset with the authenticator code only</b>
          <span className="block text-[11px] text-slate-500 mt-0.5">People who have set up the app can enter their email or username and a 6-digit code, without a password. Turn this off to always require the password.</span>
        </span>
      </label>
      {policy.enforcementOff && <p className="mb-3 text-[11px] text-amber-600 dark:text-amber-400">Verification is switched off for this environment, so this policy is not being applied.</p>}
      <button onClick={save} disabled={saving} className="btn-primary text-xs flex items-center gap-2">{saving && <Loader2 className="w-4 h-4 animate-spin" />} Save policy</button>
    </div>
  );
}
