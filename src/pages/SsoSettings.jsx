import useResource from '../lib/useResource';
import ResourceError from '../components/common/ResourceError';
import React, { useState, useCallback } from 'react';
import toast from 'react-hot-toast';
import { ShieldCheck, Plus, Trash2, FlaskConical, Copy, X, Loader2, CheckCircle2, AlertTriangle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import PageHeader from '../components/common/PageHeader';
import AppSelect from '../components/AppSelect';

const inputCls = 'text-xs rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 px-2.5 py-1.5 w-full focus:outline-none focus:ring-2 focus:ring-brand-400';
const TYPE_LABEL = { oidc: 'OpenID Connect', saml: 'SAML 2.0', ldap: 'LDAP / Active Directory' };

function useSsoApi() {
  const { authFetch } = useAuth();
  return useCallback(async (path, method = 'GET', body, signal) => {
    const r = await authFetch(`/api/sso${path}`, { method, signal, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const d = await r.json().catch(() => null);
    if (!r.ok) throw new Error(d?.error || 'Request failed');
    return d;
  }, [authFetch]);
}

export default function SsoSettings() {
  const api = useSsoApi();
  const [add, setAdd] = useState(null); // 'oidc' | 'saml' | 'ldap'
  const [busy, setBusy] = useState(null);
  const getList = useCallback((signal) => api('/', 'GET', undefined, signal), [api]);
  const { data: list, error, reload: load } = useResource(getList);
  if (error) return <ResourceError error={error} onRetry={load} />;
  if (!list) return <p className="text-sm text-slate-500 p-6">Loading…</p>;
  const act = async (id, fn, ok) => { setBusy(id); try { const r = await fn(); if (ok) toast.success(typeof ok === 'function' ? ok(r) : ok); await load(); } catch (e) { toast.error(e.message); } finally { setBusy(null); } };
  return (
    <div className="space-y-5">
      <PageHeader title="Enterprise sign-in (SSO)" subtitle="Let your team sign in with the identity provider your organisation already uses" actions={
        <div className="flex gap-2">{['oidc', 'saml', 'ldap'].map(t => <button key={t} onClick={() => setAdd(t)} className="btn-secondary text-xs py-1.5 px-3 flex items-center gap-1"><Plus className="w-3.5 h-3.5" />{TYPE_LABEL[t]}</button>)}</div>
      } />
      {list.length === 0 && <div className="card p-8 text-center text-sm text-slate-500 space-y-2"><ShieldCheck className="w-8 h-8 mx-auto text-slate-300" /><p>No sign-in methods configured yet.</p><p className="text-xs">Add OpenID Connect (Okta, Azure AD / Entra, Google Workspace), SAML 2.0, or LDAP / Active Directory.</p></div>}
      <div className="grid lg:grid-cols-2 gap-4">
        {list.map(p => (
          <div key={p.id} className="card p-4 space-y-2">
            <div className="flex items-start gap-2"><div className="flex-1 min-w-0"><p className="text-sm font-bold text-slate-900 dark:text-white truncate">{p.name}</p><p className="text-xs text-slate-500">{TYPE_LABEL[p.type]} · domains: {p.domains.join(', ')}</p></div>
              <span className={`text-xs font-semibold flex items-center gap-1 ${p.enabled ? 'text-emerald-600' : 'text-slate-400'}`}>{p.enabled ? <CheckCircle2 className="w-3.5 h-3.5" /> : null}{p.enabled ? 'Enabled' : 'Disabled'}</span></div>
            {p.lastError && <p className="text-[11px] text-rose-600 break-words flex items-center gap-1"><AlertTriangle className="w-3 h-3" />{p.lastError}</p>}
            <p className="text-[11px] text-slate-500">Automatic account creation: {p.jit ? 'on' : 'off'} · default role: {p.defaultRole === 'dept_admin' ? 'department admin' : 'team member'}{Object.keys(p.roleMap || {}).length ? ` · ${Object.keys(p.roleMap).length} group mapping(s)` : ''}</p>
            {p.type === 'saml' && <button onClick={() => { navigator.clipboard?.writeText(`${window.location.origin}/api/auth/sso/saml/${p.id}/metadata`); toast.success('Copied the metadata URL.'); }} className="text-[11px] text-brand-600 dark:text-brand-300 flex items-center gap-1 hover:underline"><Copy className="w-3 h-3" /> Copy SP metadata URL</button>}
            <div className="flex flex-wrap gap-2 pt-1">
              <button disabled={busy === p.id} onClick={() => act(p.id, () => api(`/${p.id}/test`, 'POST'), r => r.ok ? 'Connection looks good.' : `Test failed: ${r.error}`)} className="btn-secondary text-xs py-1 px-3 flex items-center gap-1">{busy === p.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <FlaskConical className="w-3 h-3" />} Test</button>
              <button onClick={() => act(p.id, () => api(`/${p.id}`, 'PUT', { enabled: !p.enabled }), p.enabled ? 'Disabled.' : 'Enabled — make sure the metadata / redirect URL is set on the provider side.')} className="btn-secondary text-xs py-1 px-3">{p.enabled ? 'Disable' : 'Enable'}</button>
              <button onClick={() => window.confirm(`Remove “${p.name}”? People who signed in through it keep their RMT account but must use a password or another method.`) && act(p.id, () => api(`/${p.id}`, 'DELETE'), 'Removed.')} className="ml-auto text-slate-400 hover:text-rose-500"><Trash2 className="w-4 h-4" /></button>
            </div>
          </div>
        ))}
      </div>
      {add && <AddModal type={add} api={api} onClose={() => setAdd(null)} onSaved={() => { setAdd(null); load(); }} />}
    </div>
  );
}

function AddModal({ type, api, onClose, onSaved }) {
  const [common, setCommon] = useState({ name: '', domains: '', jit: true, defaultRole: 'user', defaultDepartmentId: '' });
  const [f, setF] = useState(type === 'oidc' ? { issuer: '', clientId: '', clientSecret: '', scopes: 'openid email profile', authMethod: 'post' } : type === 'saml' ? { entryPoint: '', idpCert: '', nameIdFormat: '', mailAttr: '', nameAttr: '', groupAttr: '' } : { url: '', baseDN: '', bindDN: '', bindPassword: '', userFilter: '', mailAttr: '', nameAttr: '', idAttr: '', groupAttr: '' });
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    try {
      const body = { ...common, domains: common.domains.split(/[,\s]+/).filter(Boolean), defaultDepartmentId: common.defaultDepartmentId || null, ...f };
      await api(`/${type}`, 'POST', body);
      toast.success('Sign-in method added. Test it, then enable it.');
      onSaved();
    } catch (e) { toast.error(e.message); } finally { setSaving(false); }
  };
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 dark:bg-[#080611]/80 backdrop-blur-md">
      <div className="modal-glass w-full max-w-xl rounded-2xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="modal-header-glass px-5 py-3 flex items-center"><h3 className="text-base font-bold text-slate-900 dark:text-white">Add {TYPE_LABEL[type]}</h3><button onClick={onClose} className="ml-auto p-1.5 rounded-full hover:bg-black/5 dark:hover:bg-white/10 text-slate-400"><X className="w-4 h-4" /></button></div>
        <div className="p-5 overflow-y-auto space-y-3 text-xs">
          <label>Name<input className={inputCls} value={common.name} onChange={e => setCommon({ ...common, name: e.target.value })} placeholder="e.g. Company SSO" /></label>
          <label>E-mail domain(s) this applies to<input className={inputCls} value={common.domains} onChange={e => setCommon({ ...common, domains: e.target.value })} placeholder="company.com, company.co.in" /></label>
          <div className="grid grid-cols-2 gap-3">
            <label className="flex items-center gap-2 mt-5"><input type="checkbox" checked={common.jit} onChange={e => setCommon({ ...common, jit: e.target.checked })} /> Create accounts automatically on first sign-in</label>
            <label>Default role for new accounts<AppSelect className={inputCls} value={common.defaultRole} onChange={e => setCommon({ ...common, defaultRole: e.target.value })}><option value="user">Team member</option><option value="dept_admin">Department admin</option></AppSelect></label>
          </div>
          {common.defaultRole === 'dept_admin' && <label>Default department ID<input className={inputCls} type="number" value={common.defaultDepartmentId} onChange={e => setCommon({ ...common, defaultDepartmentId: e.target.value })} /></label>}

          {type === 'oidc' && <>
            <label>Issuer URL<input className={inputCls} value={f.issuer} onChange={e => setF({ ...f, issuer: e.target.value })} placeholder="https://login.microsoftonline.com/…/v2.0" /></label>
            <label>Client ID<input className={inputCls} value={f.clientId} onChange={e => setF({ ...f, clientId: e.target.value })} /></label>
            <label>Client secret<input className={inputCls} type="password" value={f.clientSecret} onChange={e => setF({ ...f, clientSecret: e.target.value })} /></label>
            <p className="text-[11px] text-slate-500">Redirect URL to register with the provider: <code className="break-all">{window.location.origin}/api/auth/sso/oidc/&lt;id&gt;/callback</code> (shown again after saving).</p>
          </>}
          {type === 'saml' && <>
            <label>IdP sign-in URL<input className={inputCls} value={f.entryPoint} onChange={e => setF({ ...f, entryPoint: e.target.value })} /></label>
            <label>IdP signing certificate (PEM)<textarea className={`${inputCls} font-mono`} rows={5} value={f.idpCert} onChange={e => setF({ ...f, idpCert: e.target.value })} placeholder="-----BEGIN CERTIFICATE-----" /></label>
            <label>Group attribute (optional)<input className={inputCls} value={f.groupAttr} onChange={e => setF({ ...f, groupAttr: e.target.value })} /></label>
          </>}
          {type === 'ldap' && <>
            <label>Server address<input className={inputCls} value={f.url} onChange={e => setF({ ...f, url: e.target.value })} placeholder="ldaps://dc.company.local:636" /></label>
            <label>Base DN<input className={inputCls} value={f.baseDN} onChange={e => setF({ ...f, baseDN: e.target.value })} placeholder="dc=company,dc=local" /></label>
            <div className="grid grid-cols-2 gap-3"><label>Service account DN<input className={inputCls} value={f.bindDN} onChange={e => setF({ ...f, bindDN: e.target.value })} /></label><label>Service account password<input className={inputCls} type="password" value={f.bindPassword} onChange={e => setF({ ...f, bindPassword: e.target.value })} /></label></div>
            <label>User search filter (optional)<input className={inputCls} value={f.userFilter} onChange={e => setF({ ...f, userFilter: e.target.value })} placeholder="(|(mail={{id}})(sAMAccountName={{id}}))" /></label>
          </>}
          <p className="text-[11px] text-slate-400">Costs and roles are never granted above department admin through sign-in — a super admin can only be made inside RMT.</p>
        </div>
        <div className="px-5 py-3 border-t border-black/5 dark:border-white/10 flex gap-2"><button disabled={saving || !common.name.trim() || !common.domains.trim()} onClick={save} className="btn-primary text-xs py-2 px-5 disabled:opacity-50">{saving ? 'Saving…' : 'Save'}</button><button onClick={onClose} className="btn-secondary text-xs py-2 px-4">Cancel</button></div>
      </div>
    </div>
  );
}
