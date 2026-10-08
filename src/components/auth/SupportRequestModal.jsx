import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Loader2, LifeBuoy, CheckCircle2 } from 'lucide-react';

/** Shown on the sign-in page for people who cannot sign in (locked account, lost phone, left the company…). */
export default function SupportRequestModal({ onClose, defaultEmail = '' }) {
  const [f, setF] = useState({ email: defaultEmail, name: '', message: '' });
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { const k = (e) => e.key === 'Escape' && onClose(); document.addEventListener('keydown', k); return () => document.removeEventListener('keydown', k); }, [onClose]);
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setError('');
    try {
      const r = await fetch('/api/auth/support-request', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(f) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'Could not send your request.');
      setDone(true);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  const input = 'w-full px-3 py-2.5 rounded-xl text-sm bg-zinc-900 border border-zinc-700 text-zinc-100 placeholder-zinc-500 outline-none focus:border-purple-500';
  return createPortal(
    <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm" onMouseDown={onClose}>
      <div onMouseDown={(e) => e.stopPropagation()} className="w-full max-w-md rounded-2xl bg-zinc-950 border border-zinc-800 p-6 text-zinc-100 shadow-2xl">
        <div className="flex items-center justify-between mb-3"><h3 className="font-extrabold flex items-center gap-2"><LifeBuoy className="w-5 h-5 text-purple-400" /> Contact RMT support</h3><button onClick={onClose} className="p-1.5 rounded-lg hover:bg-zinc-800 cursor-pointer" aria-label="Close"><X className="w-4 h-4" /></button></div>
        {done ? (
          <div className="space-y-3 text-sm"><p className="flex gap-2"><CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" /> Thank you. The RMT support team has your request and will contact you on the email you gave.</p><p className="text-zinc-400 text-xs">For your safety, support will confirm who you are before changing anything on an account.</p><button onClick={onClose} className="w-full py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 font-bold cursor-pointer">Close</button></div>
        ) : (
          <form onSubmit={submit} className="space-y-3">
            <p className="text-xs text-zinc-400">Locked out, lost your phone, forgot which email you used, or the Super Admin has left? Tell us and we will help you back in.</p>
            <input type="email" required className={input} placeholder="Email of your RMT account" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} autoFocus />
            <input className={input} placeholder="Your name (optional)" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
            <textarea required minLength={10} maxLength={3000} rows={4} className={input} placeholder="What happened? Which company are you with?" value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} />
            <p className="text-[11px] text-zinc-500">Never write your password here.</p>
            {error && <p className="text-xs text-rose-400">{error}</p>}
            <button disabled={busy} className="w-full py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 font-bold cursor-pointer flex items-center justify-center gap-2 disabled:opacity-60">{busy && <Loader2 className="w-4 h-4 animate-spin" />} Send to support</button>
          </form>
        )}
      </div>
    </div>, document.body);
}
