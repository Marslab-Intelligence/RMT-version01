import React, { useState, useCallback } from 'react';
import { Mail, Loader2, Smartphone } from 'lucide-react';
import CodeInput from './CodeInput';

/**
 * Sign in with just the account email/username and the 6-digit code from the authenticator app
 * (no password). Available to people who have already set the authenticator app up.
 */
export default function CodeSignIn({ initialIdentifier = '', onSuccess, onUsePassword }) {
  const [identifier, setIdentifier] = useState(initialIdentifier);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = useCallback(async (value) => {
    const c = (value ?? code).trim();
    if (!identifier.trim()) { setError('Enter your email or username first.'); return; }
    if (c.length < 6 || busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/auth/totp-login', {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: identifier.trim(), code: c }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) { onSuccess(data); return; }
      setError(res.status === 429 ? (data.error || 'Too many attempts. Please wait a few minutes.') : (data.error || 'Invalid username or code.'));
      setCode('');
    } catch {
      setError('Could not reach the server. Please try again.');
    } finally {
      setBusy(false);
    }
  }, [identifier, code, busy, onSuccess]);

  return (
    <form onSubmit={(e) => { e.preventDefault(); submit(); }} className="space-y-5">
      {error && (
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 text-left">{error}</div>
      )}
      <div>
        <label className="block text-xs font-medium text-zinc-300 mb-1.5 text-left">Email or Username</label>
        <div className="relative">
          <Mail className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500" />
          <input
            type="text" required autoComplete="username" value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            placeholder="you@company.com or username"
            className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-zinc-800 bg-black/60 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-purple-500/30 focus:border-purple-500/60 transition"
          />
        </div>
      </div>
      <div>
        <label className="flex items-center gap-1.5 text-xs font-medium text-zinc-300 mb-2 justify-center">
          <Smartphone className="w-3.5 h-3.5 text-purple-400" /> 6-digit code from your authenticator app
        </label>
        <CodeInput value={code} onChange={setCode} onComplete={submit} disabled={busy} autoFocus={false} />
      </div>
      <button
        type="submit" disabled={busy || code.length < 6 || !identifier.trim()}
        className="w-full flex justify-center items-center gap-2 py-2.5 px-4 rounded-xl shadow-lg bg-gradient-to-r from-purple-500 to-indigo-600 hover:from-purple-600 hover:to-indigo-700 text-sm font-semibold text-white transition disabled:opacity-50 cursor-pointer"
      >
        {busy ? <><Loader2 className="w-4 h-4 animate-spin" /> Signing in…</> : 'Sign in with code'}
      </button>
      <div className="text-center">
        <button type="button" onClick={() => onUsePassword(identifier)} className="text-[11px] text-purple-400 hover:text-purple-300 cursor-pointer">
          Use my password instead
        </button>
      </div>
    </form>
  );
}
