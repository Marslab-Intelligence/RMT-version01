import useResource from '../lib/useResource';
import ResourceError from '../components/common/ResourceError';
import React, { useEffect, useState, useCallback } from 'react';
import toast from 'react-hot-toast';
import { Bell, Mail, SlidersHorizontal, FileText, ListChecks, Send, Eye } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import PageHeader from '../components/common/PageHeader';
import AppSelect from '../components/AppSelect';

const inputCls = 'text-xs rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-brand-400';
function useNApi() {
  const { authFetch } = useAuth();
  return useCallback(async (path, method = 'GET', body, signal) => {
    const r = await authFetch(`/api/notify${path}`, { method, signal, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const d = await r.json().catch(() => null); if (!r.ok) throw new Error(d?.error || 'Request failed'); return d;
  }, [authFetch]);
}

export default function NotificationSettings() {
  const { user } = useAuth();
  const [tab, setTab] = useState('mine');
  const isOwner = user?.role === 'super_admin';
  const tabs = [['mine', 'My preferences', Bell], ['log', isOwner ? 'Delivery log' : 'My history', ListChecks], ...(isOwner ? [['channels', 'Team channels', SlidersHorizontal], ['templates', 'Message templates', FileText]] : [])];
  return (
    <div className="space-y-5">
      <PageHeader title="Notification settings" subtitle="Choose how and when RMT reaches you — in the app, by email, or in your team chat" />
      <div className="flex flex-wrap gap-1 border-b border-slate-200 dark:border-white/10">{tabs.map(([k, l, I]) => <button key={k} onClick={() => setTab(k)} className={`px-3 py-2 text-xs font-semibold flex items-center gap-1.5 border-b-2 -mb-px ${tab === k ? 'border-brand-500 text-brand-600 dark:text-brand-300' : 'border-transparent text-slate-500'}`}><I className="w-3.5 h-3.5" />{l}</button>)}</div>
      {tab === 'mine' && <Prefs />}
      {tab === 'log' && <Log isOwner={isOwner} />}
      {tab === 'channels' && isOwner && <Channels />}
      {tab === 'templates' && isOwner && <Templates />}
    </div>
  );
}

function Prefs() {
  const api = useNApi();
  const getPreferences = useCallback(async (signal) => {
    const [events, preferences] = await Promise.all([api('/events', 'GET', undefined, signal), api('/prefs', 'GET', undefined, signal)]);
    return { ev: events.events, pr: preferences };
  }, [api]);
  const { data, error, reload: load } = useResource(getPreferences);
  const ev = data?.ev;
  const [savedPreferences, setPr] = useState(null);
  const pr = savedPreferences ?? data?.pr;
  if (error) return <ResourceError error={error} onRetry={load} />;
  if (!ev || !pr) return <p className="text-xs text-slate-500">Loading…</p>;
  const save = async (event, patch) => { setPr(p => ({ ...pr, ...p, [event]: { ...(p ?? pr)[event], ...patch } })); try { setPr(await api('/prefs', 'PUT', { event, ...patch })); } catch (e) { toast.error(e.message); } };
  const test = async (event) => { try { const r = await api('/test', 'POST', { event }); toast.success(`Sent a test: ${r.delivered.inapp} in-app, ${r.delivered.email} email, ${r.delivered.queued} queued`); } catch (e) { toast.error(e.message); } };
  return (
    <div className="card overflow-hidden"><table className="w-full text-xs"><thead className="bg-black/[0.04] dark:bg-white/5 text-left text-slate-500"><tr><th className="px-3 py-2">When this happens</th><th className="px-2">In the app</th><th className="px-2">Email</th><th className="px-2">Email timing</th><th /></tr></thead>
      <tbody>{Object.entries(ev).map(([k, e]) => (
        <tr key={k} className="border-t border-slate-100 dark:border-white/5"><td className="px-3 py-2"><p className="font-semibold text-slate-800 dark:text-slate-100">{e.label}</p><p className="text-slate-500">For: {e.audience}</p></td>
          <td className="px-2"><input type="checkbox" checked={pr[k].inapp} onChange={x => save(k, { inapp: x.target.checked })} /></td>
          <td className="px-2"><input type="checkbox" checked={pr[k].email} onChange={x => save(k, { email: x.target.checked })} /></td>
          <td className="px-2"><AppSelect className={inputCls} disabled={!pr[k].email} value={pr[k].digest} onChange={x => save(k, { digest: x.target.value })}><option value="instant">Straight away</option><option value="daily">Daily summary</option><option value="weekly">Weekly summary</option><option value="off">Pause this</option></AppSelect></td>
          <td className="px-2 text-right"><button onClick={() => test(k)} className="text-brand-600 dark:text-brand-300 hover:underline flex items-center gap-1 ml-auto"><Send className="w-3 h-3" />Send me a test</button></td></tr>))}</tbody></table>
      <p className="px-3 py-2 text-[11px] text-slate-400">You only ever hear about renewals you are allowed to open.</p></div>
  );
}

function Log({ isOwner }) {
  const api = useNApi(); const [f, setF] = useState({ channel: '', status: '' });
  const getLogs = useCallback((signal) => api(`/log?limit=100${f.channel ? `&channel=${f.channel}` : ''}${f.status ? `&status=${f.status}` : ''}`, 'GET', undefined, signal), [api, f]);
  const { data: d, error, reload: load } = useResource(getLogs);
  if (error) return <ResourceError error={error} onRetry={load} />;
  if (!d) return <p className="text-xs text-slate-500">Loading…</p>;
  const tone = { sent: 'text-emerald-600', failed: 'text-rose-600', queued: 'text-amber-600', skipped: 'text-slate-400' };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-3">{d.stats.map(s => <div key={s.channel} className="card px-3 py-2 text-xs"><p className="font-bold capitalize text-slate-800 dark:text-slate-100">{s.channel}</p><p className="text-slate-500">{s.sent} sent · {s.failed} failed · {s.queued} waiting</p><p className="text-slate-500">{s.sent ? Math.round(s.read / s.sent * 100) : 0}% read (30 days)</p></div>)}</div>
      <div className="flex gap-2"><AppSelect className={inputCls} value={f.channel} onChange={e => setF({ ...f, channel: e.target.value })}><option value="">All channels</option>{['inapp', 'email', 'teams', 'slack'].map(c => <option key={c} value={c}>{c}</option>)}</AppSelect><AppSelect className={inputCls} value={f.status} onChange={e => setF({ ...f, status: e.target.value })}><option value="">Any status</option>{['sent', 'queued', 'failed', 'skipped'].map(c => <option key={c} value={c}>{c}</option>)}</AppSelect></div>
      <div className="card overflow-hidden"><table className="w-full text-xs"><tbody>{d.rows.map(r => <tr key={r.id} className="border-t border-slate-100 dark:border-white/5 first:border-0"><td className="px-3 py-1.5 text-slate-400 whitespace-nowrap">{new Date(r.created_at).toLocaleString('en-IN')}</td>{isOwner && <td className="px-2">{r.user_name || 'Team channel'}</td>}<td className="px-2 capitalize">{r.channel}</td><td className="px-2 max-w-[360px] truncate">{r.subject}</td><td className={`px-2 font-semibold ${tone[r.status]}`}>{r.status}{r.digest && r.status === 'queued' ? ` (${r.digest})` : ''}</td><td className="px-2 text-slate-400">{r.read_at ? 'read' : ''}</td><td className="px-2 text-rose-500 truncate max-w-[180px]">{r.error}</td></tr>)}{d.rows.length === 0 && <tr><td className="px-3 py-6 text-center text-slate-500">Nothing yet.</td></tr>}</tbody></table></div>
    </div>
  );
}

function Channels() {
  const api = useNApi(); const [url, setUrl] = useState('');
  const getData = useCallback((signal) => api('/channels', 'GET', undefined, signal), [api]);
  const { data: c, error, reload: load } = useResource(getData);
  if (error) return <ResourceError error={error} onRetry={load} />;
  if (!c) return <p className="text-xs text-slate-500">Loading…</p>;
  const save = async (body, ok) => { try { await api('/channels', 'PUT', body); if (ok) toast.success(ok); setUrl(''); load(); } catch (e) { toast.error(e.message); } };
  return (
    <div className="grid lg:grid-cols-2 gap-4 max-w-4xl">
      <div className="card p-4 space-y-2 text-xs"><p className="text-sm font-bold text-slate-800 dark:text-slate-100">Slack</p><p className="text-slate-500">Post important alerts to a Slack channel. Create an “Incoming Webhook” in Slack and paste its address.</p>
        <p>Status: <b className={c.slack.configured ? 'text-emerald-600' : 'text-slate-500'}>{c.slack.configured ? 'Connected' : 'Not connected'}</b></p>
        <input className={`${inputCls} w-full`} placeholder="https://hooks.slack.com/services/…" value={url} onChange={e => setUrl(e.target.value)} />
        <div className="flex gap-2"><button disabled={!url} onClick={() => save({ slack_webhook_url: url, slack_enabled: true }, 'Slack connected.')} className="btn-primary text-xs py-1.5 px-3 disabled:opacity-50">Save</button>{c.slack.configured && <><button onClick={async () => { try { await api('/channels/test', 'POST', { channel: 'slack' }); toast.success('Test sent.'); } catch (e) { toast.error(e.message); } }} className="btn-secondary text-xs py-1.5 px-3">Send test</button><button onClick={() => save({ slack_webhook_url: '' }, 'Disconnected.')} className="text-slate-500 px-2">Disconnect</button></>}</div></div>
      <div className="card p-4 space-y-2 text-xs"><p className="text-sm font-bold text-slate-800 dark:text-slate-100">Microsoft Teams</p><p className="text-slate-500">Status: <b className={c.teams.configured ? 'text-emerald-600' : 'text-slate-500'}>{c.teams.configured ? 'Connected' : 'Not connected'}</b>. {c.teams.note}</p></div>
      <div className="card p-4 space-y-2 text-xs lg:col-span-2"><p className="text-sm font-bold text-slate-800 dark:text-slate-100">Which events go to the team channels?</p><div className="grid sm:grid-cols-2 gap-1.5">{Object.entries(c.events).map(([k, l]) => <label key={k} className="flex items-center gap-2"><input type="checkbox" checked={c.broadcastEvents.includes(k)} onChange={e => save({ broadcast_events: e.target.checked ? [...c.broadcastEvents, k] : c.broadcastEvents.filter(x => x !== k) })} />{l}</label>)}</div></div>
    </div>
  );
}

function Templates() {
  const api = useNApi(); const [ev, setEv] = useState('approval_requested'); const [ch, setCh] = useState('email'); const [f, setF] = useState({ subject: '', body: '' }); const [pv, setPv] = useState(null);
  const getData = useCallback((signal) => api('/templates', 'GET', undefined, signal), [api]);
  const { data: t, error, reload: load } = useResource(getData);
  useEffect(() => { if (t) { setF({ subject: t[ev][ch].subject || '', body: t[ev][ch].body }); setPv(null); } }, [t, ev, ch]);
  if (error) return <ResourceError error={error} onRetry={load} />;
  if (!t) return <p className="text-xs text-slate-500">Loading…</p>;
  const save = async () => { try { await api(`/templates/${ev}/${ch}`, 'PUT', f); toast.success('Template saved.'); load(); } catch (e) { toast.error(e.message); } };
  const reset = async () => { await api(`/templates/${ev}/${ch}`, 'DELETE'); toast.success('Back to the default.'); load(); };
  const preview = async () => { try { setPv(await api('/templates/preview', 'POST', { ...f, channel: ch })); } catch (e) { toast.error(e.message); } };
  return (
    <div className="card p-4 space-y-3 max-w-3xl text-xs">
      <div className="flex gap-2"><AppSelect className={inputCls} value={ev} onChange={e => setEv(e.target.value)}>{Object.entries(t).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</AppSelect><AppSelect className={inputCls} value={ch} onChange={e => setCh(e.target.value)}><option value="inapp">In-app</option><option value="email">Email</option><option value="chat">Team chat</option></AppSelect>{t[ev][ch].custom && <span className="text-brand-600 self-center">customised</span>}</div>
      {ch !== 'chat' && <input className={`${inputCls} w-full`} placeholder="Subject" value={f.subject} onChange={e => setF({ ...f, subject: e.target.value })} />}
      <textarea rows={ch === 'email' ? 6 : 3} className={`${inputCls} w-full font-mono`} value={f.body} onChange={e => setF({ ...f, body: e.target.value })} />
      <p className="text-slate-500">You can use: {t[ev].vars.map(v => <code key={v} className="mr-1.5">{`{{${v}}}`}</code>)}</p>
      <div className="flex gap-2"><button onClick={save} className="btn-primary text-xs py-1.5 px-4">Save</button><button onClick={preview} className="btn-secondary text-xs py-1.5 px-3 flex items-center gap-1"><Eye className="w-3 h-3" />Preview</button>{t[ev][ch].custom && <button onClick={reset} className="text-slate-500 px-2">Reset to default</button>}</div>
      {pv && <div className="rounded-lg border border-slate-200 dark:border-white/10 p-3"><p className="font-semibold">{pv.subject}</p><div className="mt-1 text-slate-600 dark:text-slate-300" dangerouslySetInnerHTML={{ __html: ch === 'email' ? pv.body : pv.body.replace(/</g, '&lt;') }} /></div>}
    </div>
  );
}
