import React, { useState, useEffect, useCallback } from 'react';
import toast from 'react-hot-toast';
import { ShieldCheck, ShieldAlert, Smartphone, KeyRound, Copy, Download, RefreshCw, Loader2, MonitorSmartphone } from 'lucide-react';
import CodeInput from './CodeInput';
import { confirmDialog } from '../ConfirmHost';

/** Account → Profile & Security: set up, replace or manage the authenticator app. */
export default function MfaSettingsCard({ token }) {
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState('idle'); // idle | enrol | codes | ask-regen | ask-replace
  const [qr, setQr] = useState(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [backupCodes, setBackupCodes] = useState([]);

  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
  const call = async (url, method = 'POST', body) => {
    const res = await fetch(url, { method, headers, credentials: 'include', body: body ? JSON.stringify(body) : undefined });
    let data = {};
    try { data = await res.json(); } catch { /* empty */ }
    return { ok: res.ok, status: res.status, data };
  };

  const load = useCallback(async (signal) => {
    setLoading(true);
    try {
      const r = await call('/api/auth/mfa/status', 'GET', undefined, signal);
      if (r.ok && !signal?.aborted) setStatus(r.data);
    } catch (err) {
      if (err?.name !== 'AbortError') setError('Could not load authenticator status.');
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (!token) { setLoading(false); return; }
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [token, load]);

  const reset = () => { setMode('idle'); setQr(null); setCode(''); setError(''); };

  const startEnrol = async (currentCode) => {
    setBusy(true); setError('');
    try {
      const r = await call('/api/auth/mfa/enroll/start', 'POST', currentCode ? { code: currentCode } : {});
      if (!r.ok) { setError(r.data.error || 'Could not start setup.'); return; }
      setQr(r.data); setCode(''); setMode('enrol');
    } catch {
      setError('Could not reach the server.');
    } finally {
      setBusy(false);
    }
  };

  const confirmEnrol = async (value) => {
    const c = value ?? code;
    if (c.length < 6 || busy) return;
    setBusy(true); setError('');
    try {
      const r = await call('/api/auth/mfa/enroll/confirm', 'POST', { code: c });
      if (!r.ok) { setError(r.data.error || 'That code did not work.'); setCode(''); return; }
      setBackupCodes(r.data.backupCodes || []); setMode('codes'); setQr(null); setCode('');
      load();
      toast.success('Authenticator app is now protecting your account.');
    } catch {
      setError('Could not reach the server.');
    } finally {
      setBusy(false);
    }
  };

  const regenerate = async (value) => {
    const c = value ?? code;
    if (c.length < 6 || busy) return;
    setBusy(true); setError('');
    try {
      const r = await call('/api/auth/mfa/backup-codes', 'POST', { code: c });
      if (!r.ok) { setError(r.data.error || 'Could not create new codes.'); setCode(''); return; }
      setBackupCodes(r.data.backupCodes || []); setMode('codes'); setCode(''); load();
    } catch {
      setError('Could not reach the server.');
    } finally {
      setBusy(false);
    }
  };

  const forgetDevices = async () => {
    if (!(await confirmDialog({ title: 'Forget remembered devices?', message: 'You will be asked for a code on every device the next time you sign in.', confirmText: 'Forget devices', tone: 'danger' }))) return;
    const r = await call('/api/auth/mfa/trusted-devices/revoke');
    if (r.ok) toast.success('All remembered devices were removed.');
  };

  const text = backupCodes.join('\n');
  const copyCodes = () => { navigator.clipboard?.writeText(text); toast.success('Backup codes copied'); };
  const downloadCodes = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([`RMT backup codes\nEach code works once.\n\n${text}\n`], { type: 'text/plain' }));
    a.download = 'rmt-backup-codes.txt'; a.click(); URL.revokeObjectURL(a.href);
  };

  if (loading || !status) {
    return <div className="card p-6 flex items-center gap-2 text-xs text-slate-500"><Loader2 className="w-4 h-4 animate-spin" /> Loading authenticator status…</div>;
  }

  const enrolled = status.enrolled;
  return (
    <div className="card p-6 border-slate-200/80 dark:border-white/10 shadow-xl">
      <div className="flex items-center justify-between pb-4 mb-5 border-b border-slate-200/60 dark:border-white/10">
        <div className="flex items-center gap-2">
          {enrolled ? <ShieldCheck className="w-5 h-5 text-emerald-500" /> : <ShieldAlert className="w-5 h-5 text-amber-500" />}
          <h2 className="text-base font-black text-slate-900 dark:text-white">Two-step verification</h2>
        </div>
        <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold border ${enrolled ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30' : 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30'}`}>
          {enrolled ? 'On' : status.required ? 'Required — not set up' : 'Off'}
        </span>
      </div>

      {status.enforcementOff && <p className="mb-4 text-[11px] text-amber-600 dark:text-amber-400">Verification is switched off for this environment.</p>}

      {mode === 'idle' && (
        <>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed mb-4">
            {enrolled
              ? 'Each time you sign in you enter the 6-digit code from your authenticator app after your password.'
              : 'Add a second step: after your password you enter a 6-digit code from an authenticator app (Google Authenticator, Microsoft Authenticator, Authy). You scan a QR code once.'}
            {!enrolled && status.required && status.graceUntil && <> Set it up before <b>{new Date(status.graceUntil).toLocaleDateString()}</b>.</>}
          </p>
          {enrolled && <p className="text-xs text-slate-500 mb-4">Backup codes left: <b className="text-slate-800 dark:text-slate-200">{status.backupRemaining}</b></p>}
          <div className="flex flex-wrap gap-2">
            {!enrolled && <button onClick={() => startEnrol()} disabled={busy} className="btn-primary text-xs flex items-center gap-2"><Smartphone className="w-4 h-4" /> Set up authenticator</button>}
            {enrolled && (
              <>
                <button onClick={() => { setMode('ask-regen'); setError(''); setCode(''); }} className="btn-secondary text-xs flex items-center gap-2"><KeyRound className="w-4 h-4" /> New backup codes</button>
                <button onClick={() => { setMode('ask-replace'); setError(''); setCode(''); }} className="btn-secondary text-xs flex items-center gap-2"><RefreshCw className="w-4 h-4" /> Use a new phone</button>
                {status.rememberDays > 0 && <button onClick={forgetDevices} className="btn-secondary text-xs flex items-center gap-2"><MonitorSmartphone className="w-4 h-4" /> Forget remembered devices</button>}
              </>
            )}
          </div>
        </>
      )}

      {(mode === 'ask-regen' || mode === 'ask-replace') && (
        <div className="space-y-4">
          <p className="text-xs text-slate-600 dark:text-slate-400">
            {mode === 'ask-regen' ? 'Enter a current code to create 10 new backup codes. The old ones stop working.' : 'Enter a current code to remove this phone. You will then scan a new QR code.'}
          </p>
          {error && <p className="text-xs text-rose-500">{error}</p>}
          <CodeInput dark={false} value={code} onChange={setCode} disabled={busy} onComplete={(c) => (mode === 'ask-regen' ? regenerate(c) : startEnrol(c))} />
          <button onClick={reset} className="text-xs text-slate-500 hover:underline cursor-pointer">Cancel</button>
        </div>
      )}

      {mode === 'enrol' && qr && (
        <div className="space-y-4">
          <p className="text-xs text-slate-600 dark:text-slate-400">Scan this QR code with your authenticator app, then enter the 6-digit code it shows.</p>
          <div className="flex flex-col sm:flex-row gap-5 items-center">
            <img src={qr.qrCodeUrl} alt="Authenticator QR code" className="w-40 h-40 rounded-xl bg-white p-2 border border-slate-200" />
            <div className="text-xs text-slate-500">
              <div className="mb-1">Can’t scan? Enter this key:</div>
              <button onClick={() => { navigator.clipboard?.writeText(qr.manualKey.replace(/\s/g, '')); toast.success('Key copied'); }} className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 font-mono text-xs cursor-pointer">
                {qr.manualKey} <Copy className="w-3 h-3" />
              </button>
            </div>
          </div>
          {error && <p className="text-xs text-rose-500">{error}</p>}
          <CodeInput dark={false} value={code} onChange={setCode} disabled={busy} onComplete={confirmEnrol} autoFocus />
          <button onClick={reset} className="text-xs text-slate-500 hover:underline cursor-pointer">Cancel</button>
        </div>
      )}

      {mode === 'codes' && (
        <div className="space-y-4">
          <p className="text-xs text-slate-600 dark:text-slate-400">Save these backup codes now. Each works once if you lose your phone. They are not shown again.</p>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 p-4 rounded-xl bg-slate-100 dark:bg-slate-800/70">
            {backupCodes.map((c) => <div key={c} className="font-mono text-xs text-center tracking-wider">{c}</div>)}
          </div>
          <div className="flex gap-2">
            <button onClick={copyCodes} className="btn-secondary text-xs flex items-center gap-2"><Copy className="w-4 h-4" /> Copy</button>
            <button onClick={downloadCodes} className="btn-secondary text-xs flex items-center gap-2"><Download className="w-4 h-4" /> Download</button>
            <button onClick={() => { setBackupCodes([]); reset(); }} className="btn-primary text-xs ml-auto">Done</button>
          </div>
        </div>
      )}
    </div>
  );
}
