import React, { useState, useCallback } from 'react';
import { Mail, Eye, EyeOff, Lock, Loader2, Smartphone, CheckCircle2 } from 'lucide-react';
import CodeInput from './CodeInput';

const post = async (url, body) => {
  const res = await fetch(url, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  let data = {};
  try { data = await res.json(); } catch { /* empty */ }
  return { ok: res.ok, status: res.status, data };
};

const field = 'w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-zinc-800 bg-black/60 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-purple-500/30 focus:border-purple-500/60 transition';

/** Forgot password: prove it is you with the authenticator code, then choose a new password. */
export default function ResetWithCode({ initialIdentifier = '', onDone }) {
  const [step, setStep] = useState('verify'); // verify | password | done
  const [identifier, setIdentifier] = useState(initialIdentifier);
  const [code, setCode] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const verify = useCallback(async (value) => {
    const c = (value ?? code).trim();
    if (!identifier.trim()) { setError('Enter your email or username first.'); return; }
    if (c.length < 6 || busy) return;
    setBusy(true); setError('');
    const r = await post('/api/auth/password-reset/totp', { identifier: identifier.trim(), code: c });
    setBusy(false);
    if (r.ok) { setResetToken(r.data.resetToken); setStep('password'); return; }
    setError(r.data.error || 'Invalid username or code.');
    setCode('');
  }, [identifier, code, busy]);

  const save = async (e) => {
    e.preventDefault();
    if (pw.length < 12) { setError('Password must be at least 12 characters long.'); return; }
    if (pw !== pw2) { setError('Passwords do not match.'); return; }
    setBusy(true); setError('');
    const r = await post('/api/auth/password-reset/totp/complete', { resetToken, password: pw });
    setBusy(false);
    if (r.ok) { setStep('done'); return; }
    if (r.status === 401) { setStep('verify'); setCode(''); }
    setError(r.data.error || 'Could not update the password.');
  };

  if (step === 'done') {
    return (
      <div className="space-y-4">
        <div className="p-4 rounded-xl bg-emerald-950/40 border border-emerald-700/50 text-emerald-300 text-xs flex items-start gap-3">
          <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
          <div className="leading-relaxed">Your password was updated and your other sessions were signed out. Sign in with the new password.</div>
        </div>
        <button type="button" onClick={onDone} className="w-full py-2.5 px-4 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-sm font-semibold text-white transition cursor-pointer">Return to Sign In</button>
      </div>
    );
  }

  return (
    <div className="space-y-5 text-left">
      {error && <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">{error}</div>}

      {step === 'verify' ? (
        <>
          <div>
            <label className="block text-xs font-medium text-zinc-300 mb-1.5">Email or Username</label>
            <div className="relative">
              <Mail className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500" />
              <input type="text" value={identifier} onChange={(e) => setIdentifier(e.target.value)} placeholder="you@company.com or username" autoComplete="username" className={field} />
            </div>
          </div>
          <div>
            <label className="flex items-center gap-1.5 text-xs font-medium text-zinc-300 mb-2 justify-center">
              <Smartphone className="w-3.5 h-3.5 text-purple-400" /> 6-digit code from your authenticator app
            </label>
            <CodeInput value={code} onChange={setCode} onComplete={verify} disabled={busy} autoFocus={false} />
          </div>
          <button type="button" disabled={busy || code.length < 6 || !identifier.trim()} onClick={() => verify()} className="w-full flex justify-center items-center gap-2 py-2.5 px-4 rounded-xl bg-gradient-to-r from-purple-500 to-indigo-600 hover:from-purple-600 hover:to-indigo-700 text-sm font-semibold text-white transition disabled:opacity-50 cursor-pointer">
            {busy ? <><Loader2 className="w-4 h-4 animate-spin" /> Checking…</> : 'Verify and continue'}
          </button>
          <p className="text-[11px] text-zinc-500 text-center">Works only if you have already set up the authenticator app. Otherwise use the email link.</p>
        </>
      ) : (
        <form onSubmit={save} className="space-y-4">
          <p className="text-xs text-zinc-400 text-center">Identity confirmed. Choose a new password (at least 12 characters).</p>
          <div className="relative">
            <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500" />
            <input type={show ? 'text' : 'password'} value={pw} onChange={(e) => setPw(e.target.value)} placeholder="New password" autoComplete="new-password" className={`${field} pr-10`} />
            <button type="button" onClick={() => setShow((s) => !s)} className="absolute right-3.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-200" aria-label="Toggle password visibility">
              {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
          <div className="relative">
            <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500" />
            <input type={show ? 'text' : 'password'} value={pw2} onChange={(e) => setPw2(e.target.value)} placeholder="Confirm new password" autoComplete="new-password" className={field} />
          </div>
          <button type="submit" disabled={busy || !pw || !pw2} className="w-full flex justify-center items-center gap-2 py-2.5 px-4 rounded-xl bg-gradient-to-r from-purple-500 to-indigo-600 hover:from-purple-600 hover:to-indigo-700 text-sm font-semibold text-white transition disabled:opacity-50 cursor-pointer">
            {busy ? <><Loader2 className="w-4 h-4 animate-spin" /> Saving…</> : 'Set new password'}
          </button>
        </form>
      )}
    </div>
  );
}
