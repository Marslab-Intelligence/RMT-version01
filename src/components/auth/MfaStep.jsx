import React, { useState, useEffect, useCallback } from 'react';
import toast from 'react-hot-toast';
import { ShieldCheck, Smartphone, KeyRound, Copy, Download, ArrowLeft, Loader2, CheckCircle2, AlertTriangle } from 'lucide-react';
import CodeInput from './CodeInput';

const post = async (url, body) => {
  const res = await fetch(url, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  let data = {};
  try { data = await res.json(); } catch { /* non-JSON error */ }
  return { ok: res.ok, status: res.status, data };
};

const Shell = ({ icon: Icon = ShieldCheck, title, subtitle, children, onBack }) => (
  <div className="w-full py-8 px-6 sm:px-8 rounded-2xl shadow-2xl bg-zinc-900/90 border border-purple-500/30 text-left">
    {onBack && (
      <button type="button" onClick={onBack} className="mb-4 flex items-center gap-1.5 text-xs text-zinc-400 hover:text-white transition cursor-pointer">
        <ArrowLeft className="w-3.5 h-3.5" /> Back to sign in
      </button>
    )}
    <div className="text-center mb-6">
      <div className="w-12 h-12 mx-auto rounded-full bg-purple-500/10 border border-purple-500/30 flex items-center justify-center mb-3">
        <Icon className="w-6 h-6 text-purple-400" />
      </div>
      <h2 className="text-xl font-bold text-white tracking-tight">{title}</h2>
      {subtitle && <p className="mt-1 text-xs text-zinc-400 leading-relaxed">{subtitle}</p>}
    </div>
    {children}
  </div>
);

const ErrorBox = ({ message }) => !message ? null : (
  <div className="mb-4 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 flex items-start gap-2">
    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" /> <span>{message}</span>
  </div>
);

/** Code challenge shown on every sign-in after the authenticator has been set up. */
function VerifyStep({ challenge, onSuccess, onCancel }) {
  const [code, setCode] = useState('');
  const [backup, setBackup] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = useCallback(async (value) => {
    const c = (value ?? code).trim();
    if (!c || busy) return;
    setBusy(true);
    setError('');
    const r = await post('/api/auth/mfa/verify', { mfaToken: challenge.mfaToken, code: c });
    setBusy(false);
    if (r.ok) {
      if (r.data.backupCodesRemaining !== undefined) toast(`Backup code used. ${r.data.backupCodesRemaining} left — generate new ones in Settings.`, { icon: '🔑' });
      onSuccess(r.data);
      return;
    }
    if (r.status === 401 && /expired|sign in again/i.test(r.data.error || '')) { onCancel(r.data.error); return; }
    setError(r.data.error || 'Could not verify the code.');
    setCode('');
  }, [code, busy, challenge.mfaToken, onSuccess, onCancel]);

  return (
    <Shell
      title="Two-step verification"
      subtitle={backup ? 'Enter one of your 8-character backup codes.' : 'Open your authenticator app and enter the 6-digit code for RMT.'}
      onBack={() => onCancel()}
    >
      <ErrorBox message={error} />
      <form onSubmit={(e) => { e.preventDefault(); submit(); }} className="space-y-5">
        {backup ? (
          <input
            type="text" autoFocus value={code} maxLength={9} placeholder="XXXXXXXX" autoComplete="off"
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^0-9A-F-]/g, ''))}
            className="w-full text-center tracking-[0.3em] font-mono text-lg px-3.5 py-3 rounded-xl border border-zinc-700 bg-black/60 text-white focus:outline-none focus:ring-2 focus:ring-purple-500/40"
          />
        ) : (
          <CodeInput value={code} onChange={setCode} onComplete={(c) => submit(c)} disabled={busy} />
        )}

        {challenge.rememberDays > 0 && <p className="text-[11px] text-zinc-500 text-center">This device will be remembered, so you won’t be asked again here.</p>}

        <button
          type="submit" disabled={busy || (backup ? code.length < 8 : code.length < 6)}
          className="w-full flex justify-center items-center gap-2 py-2.5 px-4 rounded-xl shadow-lg bg-gradient-to-r from-purple-500 to-indigo-600 hover:from-purple-600 hover:to-indigo-700 text-sm font-semibold text-white transition disabled:opacity-50 cursor-pointer"
        >
          {busy ? <><Loader2 className="w-4 h-4 animate-spin" /> Verifying…</> : 'Verify and sign in'}
        </button>
      </form>
      <div className="mt-5 text-center">
        <button type="button" onClick={() => { setBackup((b) => !b); setCode(''); setError(''); }} className="text-[11px] text-purple-400 hover:text-purple-300 cursor-pointer">
          {backup ? 'Use my authenticator app instead' : 'Lost your phone? Use a backup code'}
        </button>
      </div>
    </Shell>
  );
}

/** First-time setup: install app → scan QR → confirm code → save backup codes. */
function EnrolStep({ challenge, onSuccess, onCancel }) {
  const [step, setStep] = useState(1);
  const [qr, setQr] = useState(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(null); // { loginData, backupCodes }
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (step !== 2 || qr) return;
    (async () => {
      const r = await post('/api/auth/mfa/enroll/start', { mfaToken: challenge.mfaToken });
      if (r.ok) setQr(r.data);
      else if (r.status === 401) onCancel(r.data.error);
      else setError(r.data.error || 'Could not load the QR code.');
    })();
  }, [step, qr, challenge.mfaToken, onCancel]);

  const confirm = useCallback(async (value) => {
    const c = (value ?? code).trim();
    if (c.length < 6 || busy) return;
    setBusy(true);
    setError('');
    const r = await post('/api/auth/mfa/enroll/confirm', { mfaToken: challenge.mfaToken, code: c });
    setBusy(false);
    if (r.ok) {
      setDone({ loginData: r.data, backupCodes: r.data.backupCodes || [] });
      setStep(3);
      return;
    }
    if (r.status === 401) { onCancel(r.data.error); return; }
    setError(r.data.error || 'That code did not work.');
    setCode('');
  }, [code, busy, challenge.mfaToken, onCancel]);

  const copyKey = () => { navigator.clipboard?.writeText(qr?.manualKey?.replace(/\s/g, '') || ''); toast.success('Key copied'); };
  const codesText = (done?.backupCodes || []).join('\n');
  const copyCodes = () => { navigator.clipboard?.writeText(codesText); toast.success('Backup codes copied'); };
  const downloadCodes = () => {
    const blob = new Blob([`RMT backup codes for ${challenge.user?.email || ''}\nEach code works once.\n\n${codesText}\n`], { type: 'text/plain' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'rmt-backup-codes.txt';
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const dots = (
    <div className="flex justify-center gap-1.5 mb-5">
      {[1, 2, 3].map((n) => <span key={n} className={`h-1.5 w-8 rounded-full ${n <= step ? 'bg-purple-500' : 'bg-zinc-700'}`} />)}
    </div>
  );

  if (step === 1) {
    return (
      <Shell icon={Smartphone} title="Set up your authenticator" subtitle="Your organisation requires a second step at sign-in. This takes about a minute and you only do it once." onBack={() => onCancel()}>
        {dots}
        <ol className="space-y-3 text-sm text-zinc-300 mb-6">
          <li className="flex gap-3"><span className="w-6 h-6 shrink-0 rounded-full bg-purple-500/20 text-purple-300 text-xs font-bold flex items-center justify-center">1</span>
            <span>Install an authenticator app on your phone — <b>Google Authenticator</b>, <b>Microsoft Authenticator</b> or <b>Authy</b>.</span></li>
          <li className="flex gap-3"><span className="w-6 h-6 shrink-0 rounded-full bg-purple-500/20 text-purple-300 text-xs font-bold flex items-center justify-center">2</span>
            <span>Scan the QR code on the next screen. It is shown only during setup.</span></li>
          <li className="flex gap-3"><span className="w-6 h-6 shrink-0 rounded-full bg-purple-500/20 text-purple-300 text-xs font-bold flex items-center justify-center">3</span>
            <span>Type the 6-digit code the app shows, then save your backup codes.</span></li>
        </ol>
        <button type="button" onClick={() => setStep(2)} className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-purple-500 to-indigo-600 hover:from-purple-600 hover:to-indigo-700 text-sm font-semibold text-white transition cursor-pointer">
          I have the app — continue
        </button>
      </Shell>
    );
  }

  if (step === 2) {
    return (
      <Shell icon={ShieldCheck} title="Scan the QR code" subtitle="In your authenticator app choose “Add account” → “Scan QR code”." onBack={() => setStep(1)}>
        {dots}
        <ErrorBox message={error} />
        <div className="flex flex-col items-center gap-3 mb-5">
          {qr ? (
            <img src={qr.qrCodeUrl} alt="Authenticator QR code" className="w-44 h-44 rounded-xl bg-white p-2" />
          ) : (
            <div className="w-44 h-44 rounded-xl bg-zinc-800 flex items-center justify-center"><Loader2 className="w-6 h-6 animate-spin text-purple-400" /></div>
          )}
          {qr && (
            <div className="text-center">
              <div className="text-[11px] text-zinc-400 mb-1">Can’t scan? Enter this key manually:</div>
              <button type="button" onClick={copyKey} title="Copy key" className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-black/50 border border-zinc-700 font-mono text-xs text-purple-200 hover:border-purple-500/60 cursor-pointer">
                {qr.manualKey} <Copy className="w-3 h-3 text-zinc-400" />
              </button>
            </div>
          )}
        </div>
        <div className="text-xs text-zinc-300 text-center mb-3">Then enter the 6-digit code from the app</div>
        <CodeInput value={code} onChange={setCode} onComplete={(c) => confirm(c)} disabled={busy || !qr} autoFocus={false} />
        {challenge.rememberDays > 0 && <p className="mt-4 text-[11px] text-zinc-500 text-center">This device will be remembered after setup.</p>}
        <button type="button" disabled={busy || code.length < 6 || !qr} onClick={() => confirm()} className="mt-5 w-full flex justify-center items-center gap-2 py-2.5 px-4 rounded-xl bg-gradient-to-r from-purple-500 to-indigo-600 hover:from-purple-600 hover:to-indigo-700 text-sm font-semibold text-white transition disabled:opacity-50 cursor-pointer">
          {busy ? <><Loader2 className="w-4 h-4 animate-spin" /> Checking…</> : 'Verify code'}
        </button>
      </Shell>
    );
  }

  return (
    <Shell icon={KeyRound} title="Save your backup codes" subtitle="If you lose your phone, each of these codes lets you sign in once. They are shown only now.">
      {dots}
      <div className="grid grid-cols-2 gap-2 mb-4 p-4 rounded-xl bg-black/50 border border-zinc-700">
        {done.backupCodes.map((c) => <div key={c} className="font-mono text-sm text-purple-200 text-center tracking-wider">{c}</div>)}
      </div>
      <div className="flex gap-2 mb-4">
        <button type="button" onClick={copyCodes} className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl border border-zinc-700 text-xs text-zinc-200 hover:bg-white/5 cursor-pointer"><Copy className="w-3.5 h-3.5" /> Copy</button>
        <button type="button" onClick={downloadCodes} className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl border border-zinc-700 text-xs text-zinc-200 hover:bg-white/5 cursor-pointer"><Download className="w-3.5 h-3.5" /> Download</button>
      </div>
      <label className="flex items-start gap-2 text-xs text-zinc-300 mb-5 cursor-pointer select-none">
        <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} className="accent-purple-500 w-3.5 h-3.5 mt-0.5" />
        I have saved these codes somewhere safe.
      </label>
      <button type="button" disabled={!saved} onClick={() => onSuccess(done.loginData)} className="w-full flex justify-center items-center gap-2 py-2.5 px-4 rounded-xl bg-gradient-to-r from-purple-500 to-indigo-600 hover:from-purple-600 hover:to-indigo-700 text-sm font-semibold text-white transition disabled:opacity-50 cursor-pointer">
        <CheckCircle2 className="w-4 h-4" /> Finish and sign in
      </button>
    </Shell>
  );
}

export default function MfaStep({ challenge, onSuccess, onCancel }) {
  return challenge.stage === 'enroll'
    ? <EnrolStep challenge={challenge} onSuccess={onSuccess} onCancel={onCancel} />
    : <VerifyStep challenge={challenge} onSuccess={onSuccess} onCancel={onCancel} />;
}
