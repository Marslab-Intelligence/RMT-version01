import React, { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Mail, Crown, MonitorSmartphone, Loader2, ShieldAlert } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { confirmDialog } from '../ConfirmHost';

const card = 'card p-6 border-slate-200/80 dark:border-white/10 shadow-xl';
const head = (Icon, t, s) => (<div className="flex items-center gap-2 pb-4 mb-5 border-b border-slate-200/60 dark:border-white/10"><Icon className="w-5 h-5 text-brand-500" /><div><h2 className="text-base font-black text-slate-900 dark:text-white">{t}</h2><p className="text-xs text-slate-500 dark:text-slate-400">{s}</p></div></div>);

function useApi(token) {
  return useCallback(async (path, method = 'GET', body) => {
    const r = await fetch(`/api/account${path}`, { method, credentials: 'include', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
    const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || 'Something went wrong.'); return d;
  }, [token]);
}

export function ChangeEmailCard() {
  const { token, user, setUser } = useAuth(); const api = useApi(token);
  const [step, setStep] = useState(0); const [f, setF] = useState({ newEmail: '', password: '', code: '' }); const [busy, setBusy] = useState(false); const [hint, setHint] = useState('');
  const run = async (fn) => { setBusy(true); try { await fn(); } catch (e) { toast.error(e.message); } finally { setBusy(false); } };
  const send = (e) => { e.preventDefault(); run(async () => { const d = await api('/email/request', 'POST', { newEmail: f.newEmail, password: f.password }); setHint(d.sandboxCode ? `Sandbox only: your code is ${d.sandboxCode}` : ''); setStep(1); toast.success(`We sent a 6-digit code to ${d.to}.`); }); };
  const confirm = (e) => { e.preventDefault(); run(async () => { const d = await api('/email/confirm', 'POST', { code: f.code }); setUser((u) => ({ ...u, email: d.email })); setStep(0); setF({ newEmail: '', password: '', code: '' }); toast.success('Your email address was changed.'); }); };
  return (
    <div className={card}>
      {head(Mail, 'Sign-in email', `Currently ${user?.email}. A code is sent to the new address to prove it is yours.`)}
      {step === 0 ? (
        <form onSubmit={send} className="space-y-3 max-w-md">
          <div><label className="label">New email address</label><input type="email" required className="input-field" value={f.newEmail} onChange={(e) => setF({ ...f, newEmail: e.target.value })} /></div>
          <div><label className="label">Your current password</label><input type="password" required className="input-field" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></div>
          <button disabled={busy} className="btn-primary">{busy ? 'Sending…' : 'Send verification code'}</button>
          {user?.role === 'super_admin' && <p className="text-[11px] text-slate-500">The platform team is informed whenever a Super Admin email changes.</p>}
        </form>
      ) : (
        <form onSubmit={confirm} className="space-y-3 max-w-md">
          <div><label className="label">6-digit code sent to {f.newEmail}</label><input inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required className="input-field tracking-[0.4em] text-lg" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.replace(/\D/g, '') })} autoFocus /></div>
          {hint && <p className="text-[11px] text-amber-600">{hint}</p>}
          <div className="flex gap-2"><button disabled={busy || f.code.length !== 6} className="btn-primary">{busy ? 'Checking…' : 'Confirm change'}</button><button type="button" className="btn-secondary" onClick={() => setStep(0)}>Back</button></div>
          <p className="text-[11px] text-slate-500">Other devices will be signed out after the change.</p>
        </form>
      )}
    </div>
  );
}

export function OwnershipCard() {
  const { token, logout } = useAuth(); const api = useApi(token);
  const [f, setF] = useState({ fullName: '', email: '', password: '' }); const [busy, setBusy] = useState(false); const [done, setDone] = useState(null); const [open, setOpen] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    if (!(await confirmDialog({ title: 'Hand over ownership?', message: `${f.fullName} becomes the Super Admin and receives a temporary password by email. Your account is deactivated and you are signed out. This cannot be undone by you.`, confirmText: 'Hand over', tone: 'danger' }))) return;
    setBusy(true); try { setDone(await api('/transfer-ownership', 'POST', f)); setTimeout(logout, done?.sandboxTempPassword ? 15000 : 4000); } catch (er) { toast.error(er.message); } finally { setBusy(false); }
  };
  return (
    <div className={`${card} border-amber-500/25`}>
      {head(Crown, 'Hand over ownership', 'Leaving the company? Make someone else the Super Admin.')}
      {done ? (
        <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-sm"><b>{done.newOwner.name}</b> is now the Super Admin and has been emailed their temporary password. You will be signed out.{done.sandboxTempPassword && <p className="text-xs mt-1 text-amber-700">Sandbox only: temporary password {done.sandboxTempPassword}</p>}</div>
      ) : !open ? (
        <button className="btn-secondary" onClick={() => setOpen(true)}>Start hand-over…</button>
      ) : (
        <form onSubmit={submit} className="space-y-3 max-w-md">
          <div className="flex gap-2 text-xs text-amber-700 dark:text-amber-300"><ShieldAlert className="w-4 h-4 shrink-0" /> Only one Super Admin can exist. Your account will be deactivated.</div>
          <div><label className="label">New owner's full name</label><input required className="input-field" value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} /></div>
          <div><label className="label">New owner's email</label><input type="email" required className="input-field" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></div>
          <div><label className="label">Your password</label><input type="password" required className="input-field" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></div>
          <div className="flex gap-2"><button disabled={busy} className="btn-primary">{busy ? 'Working…' : 'Hand over ownership'}</button><button type="button" className="btn-secondary" onClick={() => setOpen(false)}>Cancel</button></div>
        </form>
      )}
    </div>
  );
}

export function DevicesCard() {
  const { token } = useAuth(); const api = useApi(token); const [rows, setRows] = useState(null);
  const load = useCallback(() => api('/sessions').then(setRows).catch(() => setRows([])), [api]);
  useEffect(() => { load(); }, [load]);
  const out = async () => { try { const d = await api('/sessions/revoke-others', 'POST'); toast.success(`Signed out ${d.revoked} other device${d.revoked === 1 ? '' : 's'}.`); load(); } catch (e) { toast.error(e.message); } };
  const label = (ua = '') => (/Mobile|Android|iPhone/.test(ua) ? 'Phone' : 'Computer') + (/Firefox/.test(ua) ? ' · Firefox' : /Edg/.test(ua) ? ' · Edge' : /Chrome/.test(ua) ? ' · Chrome' : /Safari/.test(ua) ? ' · Safari' : '');
  return (
    <div className={card}>
      {head(MonitorSmartphone, 'Where you are signed in', 'If you see a device you do not recognise, sign it out.')}
      {rows === null ? <Loader2 className="w-4 h-4 animate-spin text-brand-500" /> : rows.length === 0 ? <p className="text-sm text-slate-500">No active sessions found.</p> : (
        <div className="divide-y divide-slate-200/60 dark:divide-white/10 mb-4">{rows.map((s) => <div key={s.id} className="py-2 flex justify-between gap-3 text-xs"><span className="font-semibold text-slate-800 dark:text-slate-100">{label(s.user_agent)}{s.current && <span className="ml-2 text-emerald-600">this device</span>}</span><span className="text-slate-500">{s.ip_address || ''} · {new Date(s.last_active_at).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</span></div>)}</div>)}
      <button className="btn-secondary" onClick={out}>Sign out all other devices</button>
    </div>
  );
}
