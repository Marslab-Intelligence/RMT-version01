import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Search, X, Building2, Link2, Merge, ArrowUp } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useDomain } from '../context/DomainContext';
import PageHeader from '../components/common/PageHeader';
import { TierChip } from '../components/intel/intelUi';
import AppSelect from '../components/AppSelect';

const inputCls = 'text-xs rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-brand-400';
const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const tierOf = (s) => (s === null || s === undefined ? 'closed' : s >= 85 ? 'critical' : s >= 60 ? 'high' : s >= 30 ? 'medium' : 'low');

export default function Clients() {
  const { token, authFetch, user } = useAuth();
  const { terms } = useDomain();
  const nav = useNavigate();
  const [q, setQ] = useState(''); const [sort, setSort] = useState('value');
  const [data, setData] = useState(null); const [sel, setSel] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const detailRequest = useRef(null);
  const scrollRef = useRef(null);
  const [showTop, setShowTop] = useState(false);
  const scrollToTop = () => scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  const api = useCallback(async (path, method = 'GET', body, signal) => {
    const r = await authFetch(`/api/clients${path}`, {
      method,
      signal,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const d = await r.json().catch(() => null);
    if (!r.ok || d === null) throw new Error(d?.error || 'Request failed');
    return d;
  }, [authFetch]);
  const hasToken = Boolean(token);
  useEffect(() => {
    if (!hasToken) { setLoading(false); return; }
    const controller = new AbortController();
    let active = true;
    const t = setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await api(`/?limit=100&sort=${sort}${q ? `&q=${encodeURIComponent(q)}` : ''}`, 'GET', undefined, controller.signal);
        if (active && !controller.signal.aborted) setData(res);
      } catch (e) {
        if (e?.name === 'AbortError' || controller.signal.aborted) return;
        if (active) {
          setError(e.message || 'Failed to load clients');
          toast.error(e.message);
        }
      } finally {
        if (active && !controller.signal.aborted) setLoading(false);
      }
    }, 250);
    return () => { active = false; clearTimeout(t); controller.abort(); };
  }, [api, hasToken, q, sort, reloadNonce]);
  useEffect(() => () => detailRequest.current?.abort(), []);
  const closeDetail = () => {
    detailRequest.current?.abort();
    setSel(null);
  };
  const open = async (id) => {
    detailRequest.current?.abort();
    const controller = new AbortController();
    detailRequest.current = controller;
    try {
      const client = await api(`/${id}`, 'GET', undefined, controller.signal);
      if (!controller.signal.aborted) setSel(client);
    } catch (error) {
      if (!controller.signal.aborted) toast.error(error.message);
    }
  };
  return (
    <div className="space-y-5">
      <PageHeader title={terms.clients} subtitle={`One record per ${terms.client.toLowerCase()}, across all their ${terms.renewals.toLowerCase()} and connected systems`} />
      <div className="flex flex-wrap gap-2 items-center">
        <div className="relative"><Search className="w-3.5 h-3.5 absolute left-2.5 top-2 text-slate-400" /><input className={`${inputCls} pl-8 w-64`} placeholder={`Search ${terms.clients.toLowerCase()}`} value={q} onChange={e => setQ(e.target.value)} /></div>
        <AppSelect value={sort} onChange={e => setSort(e.target.value)} size="sm">
          <option value="value">Highest value</option>
          <option value="risk">Highest risk</option>
          <option value="renewals">Most {terms.renewals.toLowerCase()}</option>
          <option value="name">Name</option>
        </AppSelect>
      </div>
      {loading && !data ? <p className="text-xs text-slate-500">Loading…</p> : error && !data ? (
        <div className="card p-6 text-center space-y-2">
          <p className="text-xs text-red-500">{error}</p>
          <button type="button" onClick={() => setReloadNonce((n) => n + 1)} className="btn-secondary text-xs px-3 py-1.5">Retry</button>
        </div>
      ) : !data ? <p className="text-xs text-slate-500">No data available.</p> : (
        <div className="card overflow-hidden relative">
          <div
            ref={scrollRef}
            onScroll={(e) => setShowTop(e.currentTarget.scrollTop > 240)}
            className="overflow-y-auto overflow-x-auto custom-scrollbar max-h-[calc(100vh-290px)]"
          >
            <table className="w-full text-xs"><thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-900 shadow-xs text-left text-slate-500"><tr><th className="px-3 py-2">{terms.client}</th><th>{terms.renewals}</th><th>Open</th><th className="text-right">Total value</th><th>Risk</th><th>Next due</th></tr></thead>
              <tbody>{data.rows.map(c => <tr key={c.id} onClick={() => open(c.id)} className="border-t border-slate-100 dark:border-white/5 hover:bg-brand-50/50 dark:hover:bg-white/5 cursor-pointer"><td className="px-3 py-2"><p className="font-semibold text-slate-800 dark:text-slate-100">{c.name}</p><p className="text-slate-500">{c.email || c.phone || ''}</p></td><td>{c.renewals}</td><td>{c.open_renewals}</td><td className="text-right tabular-nums">{inr(c.total_value)}</td><td>{c.open_renewals ? <TierChip tier={tierOf(c.max_risk)} score={c.max_risk} /> : '—'}</td><td>{c.next_renewal ? String(c.next_renewal).slice(0, 10) : '—'}</td></tr>)}
                {data.rows.length === 0 && <tr><td colSpan="6" className="px-3 py-8 text-center text-slate-500">No {terms.clients.toLowerCase()} yet.</td></tr>}</tbody></table>
          </div>
          <p className="px-3 py-2 text-[11px] text-slate-400 border-t border-slate-100 dark:border-white/5">{data.total} {terms.clients.toLowerCase()}</p>
          {showTop && (
            <button
              type="button"
              onClick={scrollToTop}
              aria-label="Scroll to top"
              className="absolute bottom-4 right-4 w-9 h-9 rounded-full bg-brand-600 hover:bg-brand-500 text-white shadow-lg flex items-center justify-center transition-all"
            >
              <ArrowUp className="w-4 h-4" />
            </button>
          )}
        </div>
      )}
      {sel && <Profile sel={sel} api={api} terms={terms} user={user} nav={nav} onClose={closeDetail} onChanged={() => { open(sel.client.id); }} />}
    </div>
  );
}

function Profile({ sel, api, terms, user, nav, onClose, onChanged }) {
  const { client: c, renewals, links, stats } = sel;
  const [edit, setEdit] = useState(false); const [f, setF] = useState(c); const [merge, setMerge] = useState('');
  const save = async () => { try { await api(`/${c.id}`, 'PUT', f); toast.success('Saved.'); setEdit(false); onChanged(); } catch (e) { toast.error(e.message); } };
  const doMerge = async () => { if (!merge) return; if (!window.confirm('Merge this client into the other one? All its renewals move across.')) return; try { await api('/merge', 'POST', { from: c.id, into: parseInt(merge, 10) }); toast.success('Merged.'); onClose(); } catch (e) { toast.error(e.message); } };
  return (
    <div className="fixed inset-0 z-[100] flex justify-end bg-black/50 backdrop-blur-sm" onClick={onClose}>
      <div className="w-full max-w-xl h-full bg-white dark:bg-slate-900 shadow-2xl overflow-y-auto p-5 space-y-4" onClick={e => e.stopPropagation()}>
        <div className="flex items-start gap-2"><Building2 className="w-5 h-5 text-brand-500 mt-0.5" /><div className="flex-1"><h2 className="text-lg font-bold text-slate-900 dark:text-white">{c.name}</h2><p className="text-xs text-slate-500">{stats.renewals} {terms.renewals.toLowerCase()} · {inr(stats.totalValue)} · {stats.renewed} renewed · {stats.lost} lost</p></div><button onClick={onClose}><X className="w-5 h-5 text-slate-400" /></button></div>
        {edit ? (
          <div className="space-y-2 text-xs">{['name', 'email', 'phone', 'address', 'industry', 'account_owner'].map(k => <label key={k} className="block"><span className="block font-semibold mb-0.5 capitalize">{k.replace('_', ' ')}</span><input className={`${inputCls} w-full`} value={f[k] || ''} onChange={e => setF({ ...f, [k]: e.target.value })} /></label>)}<div className="flex gap-2"><button onClick={save} className="btn-primary text-xs py-1.5 px-4">Save</button><button onClick={() => setEdit(false)} className="btn-secondary text-xs py-1.5 px-3">Cancel</button></div></div>
        ) : (
          <dl className="grid grid-cols-2 gap-3 text-xs">{[['Email', c.email], ['Phone', c.phone], ['Address', c.address], ['Industry', c.industry], ['Account owner', c.account_owner]].map(([l, v]) => <div key={l}><dt className="text-slate-500">{l}</dt><dd className="font-semibold text-slate-800 dark:text-slate-100">{v || '—'}</dd></div>)}</dl>
        )}
        {!edit && (user.role === 'super_admin' || user.role === 'dept_admin') && <button onClick={() => { setF(c); setEdit(true); }} className="text-xs text-brand-600 dark:text-brand-300 hover:underline">Edit details</button>}
        {links.length > 0 && <div className="text-xs"><p className="font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1 mb-1"><Link2 className="w-3.5 h-3.5" /> Linked in other systems</p>{links.map((l, i) => <p key={i} className="text-slate-500">{l.connector} ({l.kind.toUpperCase()}): <span className="font-mono">{l.external_id}</span></p>)}</div>}
        <div><p className="text-sm font-bold text-slate-800 dark:text-slate-100 mb-1">{terms.renewals}</p><div className="rounded-lg border border-slate-200 dark:border-white/10 overflow-hidden"><table className="w-full text-xs"><tbody>{renewals.map(r => <tr key={r.id} onClick={() => nav(`/renewals/${r.id}`)} className="border-t border-slate-100 dark:border-white/5 first:border-0 hover:bg-brand-50/50 dark:hover:bg-white/5 cursor-pointer"><td className="px-3 py-2"><p className="font-semibold">{r.service}</p><p className="text-slate-500">{r.unique_id} · {String(r.renewal_date).slice(0, 10)}</p></td><td className="text-right pr-3">{inr(r.value)}</td><td className="pr-3">{r.risk_tier && r.risk_tier !== 'closed' ? <TierChip tier={r.risk_tier} score={r.risk_score} /> : <span className="text-slate-400">{r.renewal_confirmation}</span>}</td></tr>)}</tbody></table></div></div>
        {user.role === 'super_admin' && <div className="text-xs flex items-center gap-2 border-t border-slate-100 dark:border-white/10 pt-3"><Merge className="w-3.5 h-3.5 text-slate-400" /><input className={`${inputCls} w-40`} placeholder="Merge into client ID…" value={merge} onChange={e => setMerge(e.target.value)} /><button disabled={!merge} onClick={doMerge} className="btn-secondary text-xs py-1 px-3 disabled:opacity-50">Merge</button><span className="text-slate-400">this client ID: {c.id}</span></div>}
      </div>
    </div>
  );
}
