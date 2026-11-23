import React, { useState, useEffect, useRef, useCallback } from 'react';
import toast from 'react-hot-toast';
import { Send, ShieldCheck, Mail, CheckCircle2, AlertTriangle, RefreshCw, KeyRound } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

const inputCls = 'w-full px-3.5 py-2.5 rounded-xl bg-surface-50/70 hover:bg-white focus:bg-white dark:bg-surface-800 border border-surface-200 dark:border-surface-700 text-surface-900 dark:text-surface-100 text-xs focus:outline-none focus:ring-2 focus:ring-brand-500 shadow-2xs transition';

export default function SenderConfigCard({ token, user }) {
  const auth = useAuth();
  const setAuthUser = auth?.setUser;
  const currentUser = auth?.user || user;

  const [loading, setLoading] = useState(true);
  const [slowLoading, setSlowLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testEmailTarget, setTestEmailTarget] = useState(currentUser?.email || '');
  const [code, setCode] = useState('');
  const [devCode, setDevCode] = useState('');

  const inFlightRef = useRef(false);

  const [form, setForm] = useState({ sender_name: '', sender_email: '', reply_to_mode: 'owner' });
  const [state, setState] = useState({ config: null, defaultSenderName: 'Renewal Management Renewals', platformSenderEmail: 'renewals@marslab.in' });

  const resolveToken = async () => {
    let t = token || auth?.token;
    if (t) return t;
    try {
      t = localStorage.getItem('rmt_token') || localStorage.getItem('token');
      if (t) return t;
    } catch {}
    if (typeof auth?.getValidToken === 'function') {
      try {
        t = await Promise.race([
          auth.getValidToken(),
          new Promise((_, reject) => setTimeout(() => reject(new Error('token timeout')), 1500))
        ]);
      } catch {
        t = auth?.token || null;
      }
    }
    return t;
  };

  const getHeaders = async () => {
    const activeToken = await resolveToken();
    return {
      'Content-Type': 'application/json',
      ...(activeToken ? { Authorization: `Bearer ${activeToken}` } : {})
    };
  };

  const applyState = (data, { keepEmail = false } = {}) => {
    if (!data) return;
    setState({
      config: data.config || null,
      defaultSenderName: data.defaultSenderName || 'Renewal Management Renewals',
      platformSenderEmail: data.platformSenderEmail || 'renewals@marslab.in'
    });
    
    const verifiedEmail = data.config?.is_verified ? data.config.sender_email : null;
    
    setForm(prev => ({
      sender_name: data.config?.sender_name || '',
      sender_email: keepEmail ? prev.sender_email : (data.config?.pending_sender_email || data.config?.sender_email || ''),
      reply_to_mode: data.config?.reply_to_mode || 'owner',
    }));

    // If verified sender email exists and test recipient is empty or contains a placeholder demo address, auto-switch to verified email!
    if (verifiedEmail) {
      setTestEmailTarget(prev => {
        if (!prev || prev.includes('demo') || prev.includes('@demo.rmt.')) {
          return verifiedEmail;
        }
        return prev;
      });
    }

    // Sync auth user in session/localStorage if server updated demo admin email to verified email
    if (data.updatedUser) {
      try {
        const stored = JSON.parse(localStorage.getItem('rmt_user') || '{}');
        const updated = { ...stored, ...data.updatedUser };
        localStorage.setItem('rmt_user', JSON.stringify(updated));
        if (setAuthUser) setAuthUser(updated);
      } catch (e) {
        console.warn('Failed to sync auth user', e);
      }
    }
  };

  const fetchConfig = useCallback(async (isRetry = false) => {
    if (inFlightRef.current && !isRetry) return;
    inFlightRef.current = true;
    setLoading(true);
    setSlowLoading(false);

    const slowTimer = setTimeout(() => setSlowLoading(true), 2000);
    const controller = new AbortController();
    const abortTimeout = setTimeout(() => controller.abort(), 6000);

    try {
      const headers = await getHeaders();
      const res = await fetch('/api/automation/email-config', {
        headers,
        signal: controller.signal
      });
      if (res.ok) {
        const data = await res.json();
        applyState(data);
      } else {
        console.warn('Email config request responded with status:', res.status);
        applyState({
          config: null,
          defaultSenderName: 'Renewal Management Renewals',
          platformSenderEmail: 'renewals@marslab.in'
        });
      }
    } catch (err) {
      console.warn('Failed to load email sender config:', err);
      applyState({
        config: null,
        defaultSenderName: 'Renewal Management Renewals',
        platformSenderEmail: 'renewals@marslab.in'
      });
      if (isRetry) {
        toast.error('Network timeout. Loaded default settings.');
      }
    } finally {
      clearTimeout(slowTimer);
      clearTimeout(abortTimeout);
      setLoading(false);
      inFlightRef.current = false;
    }
  }, [token, auth?.token]);

  useEffect(() => {
    fetchConfig();
  }, [fetchConfig]);

  const cfg = state.config;
  const pending = cfg?.pending_sender_email || null;
  const verified = Boolean(cfg?.is_verified);

  const handleSave = async (e) => {
    e.preventDefault();
    if (!form.sender_email.trim()) {
      toast.error('Outbound From Email Address is required.');
      return;
    }
    setSaving(true);
    try {
      const headers = await getHeaders();
      const res = await fetch('/api/automation/email-config', {
        method: 'POST',
        headers,
        body: JSON.stringify(form),
        signal: AbortSignal.timeout(8000)
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Failed to save sender configuration');
        return;
      }
      applyState(data);
      setCode('');
      if (data.verification) {
        setDevCode(data.verification.devCode || '');
        toast.success(`Verification code sent to ${data.verification.sentTo}`);
      } else {
        toast.success('Sender settings saved.');
      }
    } catch {
      toast.error('Network error saving configuration');
    } finally {
      setSaving(false);
    }
  };

  const handleVerify = async () => {
    setVerifying(true);
    try {
      const headers = await getHeaders();
      const res = await fetch('/api/automation/email-config/verify', {
        method: 'POST',
        headers,
        body: JSON.stringify({ code }),
        signal: AbortSignal.timeout(8000)
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Verification failed');
        return;
      }
      applyState(data);
      setCode('');
      setDevCode('');
      toast.success('Address verified. Renewal emails will now be sent from it.');
    } catch {
      toast.error('Network error verifying the code');
    } finally {
      setVerifying(false);
    }
  };

  const handleCancelPending = async () => {
    try {
      const headers = await getHeaders();
      const res = await fetch('/api/automation/email-config/cancel-verification', {
        method: 'POST',
        headers,
        signal: AbortSignal.timeout(8000)
      });
      if (res.ok) {
        applyState(await res.json());
        setCode('');
        setDevCode('');
      }
    } catch (e) {
      console.warn('Failed to cancel verification:', e);
    }
  };

  const handleTestSend = async () => {
    if (!testEmailTarget) {
      toast.error('Please enter a target recipient email address');
      return;
    }
    setTesting(true);
    try {
      const headers = await getHeaders();
      const res = await fetch('/api/automation/test-send', {
        method: 'POST',
        headers,
        body: JSON.stringify({ to: testEmailTarget }),
        signal: AbortSignal.timeout(10000)
      });
      const data = await res.json();
      if (res.ok) toast.success(`Test email sent to ${testEmailTarget}. Check your inbox.`);
      else toast.error(data.error || 'Failed to dispatch test email');
    } catch {
      toast.error('Error sending test email');
    } finally {
      setTesting(false);
    }
  };

  if (loading) {
    return (
      <div className="p-12 text-center text-surface-400 space-y-3">
        <RefreshCw className="w-6 h-6 animate-spin mx-auto text-brand-500" />
        <span className="text-xs block font-medium">Loading sender configuration...</span>
        {slowLoading && (
          <button
            type="button"
            onClick={() => fetchConfig(true)}
            className="text-xs px-3.5 py-1.5 rounded-xl bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 text-surface-700 dark:text-surface-300 font-semibold transition inline-flex items-center gap-1.5 shadow-2xs cursor-pointer mx-auto"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Retry
          </button>
        )}
      </div>
    );
  }

  const changed = form.sender_email.trim().toLowerCase() !== (pending || cfg?.sender_email || '').toLowerCase();

  return (
    <div className="max-w-4xl space-y-6">
      <div className="bg-gradient-to-r from-white via-brand-50/60 to-indigo-50/40 dark:from-brand-950/40 dark:via-surface-900/80 dark:to-surface-900/60 p-6 rounded-3xl border border-brand-200/90 dark:border-brand-500/30 shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 backdrop-blur-xl" style={{borderTop: '1px solid rgba(255,255,255,0.80)', borderLeft: '1px solid rgba(255,255,255,0.60)', boxShadow: 'inset 0 1px 2px 0 rgba(255,255,255,0.5), inset 0 0 0 0.5px rgba(255,255,255,0.15), 0 10px 30px -8px rgba(61,18,64,0.10), 0 4px 12px -4px rgba(0,0,0,0.04)'}}>
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="p-2 rounded-xl bg-brand-50 text-brand-600 border border-brand-200 dark:bg-brand-500/20 dark:text-brand-400 dark:border-brand-500/30 shadow-2xs">
              <Send className="w-5 h-5" />
            </span>
            <h2 className="text-lg font-bold text-slate-900 dark:text-surface-100 tracking-tight">
              Outbound Email Sender Identity &amp; Delivery
            </h2>
          </div>
          <p className="text-xs text-slate-600 dark:text-surface-400 max-w-2xl leading-relaxed">
            Configure the official sender address and display name shown to clients when automated renewal reminders, proposals, and confirmation emails are dispatched.
          </p>
        </div>
        {verified ? (
          <span className="px-3.5 py-1.5 rounded-full text-xs font-bold border flex items-center gap-1.5 bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-500/10 dark:text-emerald-400 dark:border-emerald-500/30 shadow-2xs">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" /> Active Sender
          </span>
        ) : (
          <span className="px-3.5 py-1.5 rounded-full text-xs font-bold border flex items-center gap-1.5 bg-amber-50 text-amber-700 border-amber-300 dark:bg-amber-500/10 dark:text-amber-400 dark:border-amber-500/30 shadow-2xs">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" /> Not verified yet
          </span>
        )}
      </div>

      <form onSubmit={handleSave} className="space-y-6">
        <div className="bg-white/70 dark:bg-surface-900/60 rounded-3xl p-6 border border-surface-200/80 dark:border-surface-800/80 shadow-sm space-y-5 backdrop-blur-xl" style={{borderTop: '1px solid rgba(255,255,255,0.75)', borderLeft: '1px solid rgba(255,255,255,0.55)', boxShadow: 'inset 0 1px 1px 0 rgba(255,255,255,0.45), inset 0 0 0 0.5px rgba(255,255,255,0.12), 0 8px 24px -4px rgba(61,18,64,0.08), 0 3px 10px -3px rgba(0,0,0,0.04)'}}>
          <h3 className="text-sm font-bold text-slate-900 dark:text-surface-200 flex items-center gap-2 border-b border-surface-200 dark:border-surface-800 pb-3">
            <Mail className="w-4 h-4 text-brand-500" /> Outbound Sender Identity
          </h3>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-surface-300 mb-1.5">Sender Display Name</label>
              <input
                type="text"
                placeholder={state.defaultSenderName}
                value={form.sender_name}
                onChange={(e) => setForm({ ...form, sender_name: e.target.value })}
                className={inputCls}
              />
              <span className="text-[11px] text-slate-500 dark:text-surface-400 mt-1 block">The name clients see in their inbox (e.g. <em>MarsLab Renewals Team</em>).</span>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-surface-300 mb-1.5">
                Outbound From Email Address <span className="text-rose-500">*</span>
              </label>
              <input
                type="email"
                required
                placeholder={state.platformSenderEmail || 'renewals@yourcompany.com'}
                value={form.sender_email}
                onChange={(e) => setForm({ ...form, sender_email: e.target.value })}
                className={`${inputCls} font-mono`}
              />
              <span className="text-[11px] text-slate-500 dark:text-surface-400 mt-1 block">
                Every renewal email is sent from this address. Changing it requires a new verification code.
              </span>
            </div>
          </div>

          {/* Verification */}
          {!pending && verified && !changed && (
            <div className="flex items-center gap-2 text-xs font-medium text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="w-4 h-4" /> Sending as <span className="font-mono font-bold">{cfg.sender_email}</span>
            </div>
          )}
          {!pending && !verified && (
            <div className="p-3.5 rounded-2xl bg-amber-500/8 dark:bg-amber-500/10 border border-amber-200/60 dark:border-amber-500/30 text-xs text-amber-900 dark:text-amber-300 leading-relaxed backdrop-blur-sm" style={{boxShadow: 'inset 0 1px 1px 0 rgba(255,255,255,0.25), 0 4px 12px -3px rgba(245,158,11,0.08)'}}>
              No verified address yet — emails are currently sent from the platform default (<span className="font-mono font-semibold">{state.platformSenderEmail || 'system default'}</span>).
              Enter your address and press <strong>Send verification code</strong>.
            </div>
          )}
          {pending && (
            <div className="p-4 rounded-2xl bg-brand-500/8 dark:bg-brand-500/5 border border-brand-200/60 dark:border-brand-500/30 space-y-3 backdrop-blur-sm" style={{boxShadow: 'inset 0 1px 1px 0 rgba(255,255,255,0.20), 0 4px 12px -3px rgba(97,28,105,0.06)'}}>
              <div className="flex items-start gap-2 text-xs text-slate-800 dark:text-surface-200">
                <KeyRound className="w-4 h-4 text-brand-600 dark:text-brand-400 mt-0.5 shrink-0" />
                <span>
                  We emailed a 6-digit code to <span className="font-mono font-bold text-brand-700 dark:text-brand-300">{pending}</span>. Enter it to start sending from this address.
                  {verified && <> Until then, mail keeps going from <span className="font-mono font-semibold">{cfg.sender_email}</span>.</>}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="000000"
                  className="w-36 px-3.5 py-2.5 rounded-xl bg-white dark:bg-surface-800 border border-surface-200 dark:border-surface-700 text-sm font-mono tracking-[0.4em] text-center focus:outline-none focus:ring-2 focus:ring-brand-500 shadow-2xs"
                />
                <button
                  type="button"
                  disabled={verifying || code.length !== 6}
                  onClick={handleVerify}
                  className="px-4 py-2.5 rounded-xl text-xs font-bold bg-brand-500 hover:bg-brand-600 text-white disabled:opacity-50 cursor-pointer flex items-center gap-1.5 shadow-sm"
                >
                  {verifying ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
                  <span>Verify</span>
                </button>
                <button type="button" onClick={handleSave} disabled={saving} className="text-xs font-semibold text-brand-600 dark:text-brand-400 hover:underline cursor-pointer">
                  Resend code
                </button>
                <button type="button" onClick={handleCancelPending} className="text-xs text-slate-500 dark:text-surface-400 hover:underline cursor-pointer">
                  Cancel
                </button>
              </div>
              {devCode && (
                <p className="text-xs text-slate-500 dark:text-surface-400">
                  Dev mode (email sending is off): your code is <span className="font-mono font-bold text-slate-700 dark:text-surface-200">{devCode}</span>.
                </p>
              )}
            </div>
          )}

          {/* Reply-To Mode */}
          <div className="pt-3 border-t border-surface-100 dark:border-surface-800">
            <label className="block text-xs font-semibold text-slate-700 dark:text-surface-300 mb-2">Client Reply-To Routing Mode</label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {[
                { value: 'owner', title: 'Route to Renewal Owner (Recommended)', desc: 'When a client clicks "Reply", the email goes directly to the team member who owns that renewal.' },
                { value: 'sender', title: 'Route to Central Outbound Email', desc: 'Client replies go directly to the verified sender address configured above.' },
              ].map(opt => (
                <label
                  key={opt.value}
                  onClick={() => setForm({ ...form, reply_to_mode: opt.value })}
                  className={`p-3.5 rounded-2xl border cursor-pointer transition flex items-start gap-3 backdrop-blur-sm ${
                    form.reply_to_mode === opt.value
                      ? 'border-brand-500/60 bg-brand-500/10 dark:bg-brand-500/10 ring-2 ring-brand-500/20 shadow-2xs'
                      : 'border-surface-200/60 dark:border-surface-700/60 bg-white/50 dark:bg-surface-800/30 hover:bg-white/70 dark:hover:bg-surface-800/50'
                  }`}
                  style={{boxShadow: form.reply_to_mode === opt.value ? 'inset 0 1px 1px 0 rgba(255,255,255,0.25), 0 4px 12px -3px rgba(97,28,105,0.08)' : 'inset 0 1px 1px 0 rgba(255,255,255,0.3), 0 2px 8px -2px rgba(0,0,0,0.04)'}}
                >
                  <input type="radio" name="reply_to_mode" checked={form.reply_to_mode === opt.value} onChange={() => setForm({ ...form, reply_to_mode: opt.value })} className="mt-1 accent-brand-500" />
                  <div>
                    <div className="text-xs font-bold text-slate-900 dark:text-surface-100">{opt.title}</div>
                    <div className="text-[11px] text-slate-600 dark:text-surface-400 mt-0.5 leading-relaxed">{opt.desc}</div>
                  </div>
                </label>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <div className="relative flex items-center">
              <input
                type="email"
                value={testEmailTarget}
                onChange={(e) => setTestEmailTarget(e.target.value)}
                placeholder="recipient@test.com"
                className="px-3.5 py-2 pr-20 rounded-xl bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-800 text-xs font-mono text-surface-900 dark:text-surface-100 w-60 sm:w-72 focus:outline-none focus:ring-2 focus:ring-brand-500 shadow-sm"
              />
              {verified && cfg?.sender_email && testEmailTarget !== cfg.sender_email && (
                <button
                  type="button"
                  onClick={() => setTestEmailTarget(cfg.sender_email)}
                  className="absolute right-1.5 px-2 py-0.5 rounded-lg text-[10px] font-bold text-brand-700 dark:text-brand-300 bg-brand-50 hover:bg-brand-100 dark:bg-brand-950/60 transition cursor-pointer"
                  title="Use verified sender address"
                >
                  Use Sender
                </button>
              )}
            </div>
            <button
              type="button"
              disabled={testing}
              onClick={handleTestSend}
              className="px-3.5 py-2 rounded-xl text-xs font-bold bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-700 dark:text-surface-200 border border-surface-200 dark:border-surface-700 transition cursor-pointer flex items-center gap-1.5 shadow-sm"
            >
              {testing ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5 text-brand-500" />}
              <span>{testing ? 'Sending...' : 'Test Send'}</span>
            </button>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full sm:w-auto px-6 py-2.5 rounded-xl text-xs font-bold bg-brand-600 hover:bg-brand-700 text-white transition cursor-pointer shadow-md shadow-brand-600/20 flex items-center justify-center gap-2"
          >
            {saving ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
            <span>{saving ? 'Saving...' : changed ? 'Send verification code' : 'Save Sender Settings'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
