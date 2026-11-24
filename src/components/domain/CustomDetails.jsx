import React, { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useDomain } from '../../context/DomainContext';
import AppSelect from '../AppSelect';

const cls = 'input-field';

export function FieldInput({ def, value, onChange }) {
  const v = value ?? '';
  if (def.type === 'textarea') return <textarea rows="2" className={cls} value={v} onChange={e => onChange(e.target.value)} />;
  if (def.type === 'select') return <AppSelect className="w-full" value={v} onChange={e => onChange(e.target.value)}><option value="">Select…</option>{(def.options || []).map(o => <option key={o} value={o}>{o}</option>)}</AppSelect>;
  if (def.type === 'boolean') return <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={v === true || v === 'true'} onChange={e => onChange(e.target.checked)} /> Yes</label>;
  const type = { number: 'number', date: 'date', email: 'email', url: 'url' }[def.type] || 'text';
  return <input type={type} className={cls} value={v} onChange={e => onChange(e.target.value)} />;
}

/**
 * Renewal type, pricing model and tenant-defined attributes. Controlled: the parent owns `value`
 * ({ renewal_type_id, pricing_model, currency, tax_percent, discount_percent, custom }) and saves it
 * with saveDomainDetails() once the renewal exists.
 */
export default function CustomDetails({ value, onChange, compact = false }) {
  const { config } = useDomain();
  if (!config) return null;
  const fields = config.fields.filter(f => f.active);
  const types = config.types.filter(t => t.active);
  const set = (patch) => onChange({ ...value, ...patch });
  if (!fields.length && !types.length) return null;
  return (
    <div className="md:col-span-2 space-y-3 rounded-xl border border-brand-200/60 dark:border-white/10 p-3">
      {!compact && <p className="text-xs font-bold uppercase tracking-wide text-brand-700 dark:text-brand-300">{config.terminology.renewal} details</p>}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {types.length > 0 && (
          <div><label className="label">{config.terminology.renewal} type</label>
            <AppSelect className="w-full" value={value.renewal_type_id || ''} onChange={e => { const t = types.find(x => String(x.id) === e.target.value); set({ renewal_type_id: e.target.value, ...(t && !value.pricing_model ? { pricing_model: t.pricing_model } : {}) }); }}>
              <option value="">Select type…</option>{types.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
            </AppSelect></div>
        )}
        <div><label className="label">Pricing model</label>
          <AppSelect className="w-full" value={value.pricing_model || ''} onChange={e => set({ pricing_model: e.target.value })}><option value="">Select…</option>{Object.entries(config.pricingModels).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</AppSelect></div>
        <div><label className="label">Currency</label><input className={cls} maxLength={3} placeholder="INR" value={value.currency || ''} onChange={e => set({ currency: e.target.value.toUpperCase() })} /></div>
        <div className="grid grid-cols-2 gap-2"><div><label className="label">Tax %</label><input type="number" className={cls} value={value.tax_percent ?? ''} onChange={e => set({ tax_percent: e.target.value })} /></div><div><label className="label">Discount %</label><input type="number" className={cls} value={value.discount_percent ?? ''} onChange={e => set({ discount_percent: e.target.value })} /></div></div>
        {fields.map(f => (
          <div key={f.key} className={f.type === 'textarea' ? 'md:col-span-2' : ''}>
            <label className="label">{f.label}{f.required && <span className="text-rose-500"> *</span>}</label>
            <FieldInput def={f} value={value.custom?.[f.key]} onChange={v => set({ custom: { ...(value.custom || {}), [f.key]: v } })} />
            {f.help && <p className="text-[11px] text-slate-400 mt-0.5">{f.help}</p>}
          </div>
        ))}
      </div>
    </div>
  );
}

export async function saveDomainDetails(token, renewalId, value) {
  const body = { custom: value.custom || {}, renewal_type_id: value.renewal_type_id || null, pricing_model: value.pricing_model || null, currency: value.currency || null };
  if (value.tax_percent !== undefined && value.tax_percent !== null) body.tax_percent = value.tax_percent;
  if (value.discount_percent !== undefined && value.discount_percent !== null) body.discount_percent = value.discount_percent;
  const res = await fetch(`/api/domain/renewals/${renewalId}/details`, { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Could not save the extra details.');
  return data;
}

// Loads the saved values of one renewal in the shape CustomDetails expects.
export function useDomainDetails(renewalId) {
  const { token } = useAuth();
  const [state, setState] = useState({ loading: !!renewalId, value: { custom: {} }, stage: null, stages: [], pendingApproval: null, closureReasons: [] });
  useEffect(() => {
    if (!renewalId || !token) return;
    let live = true;
    fetch(`/api/domain/renewals/${renewalId}`, { headers: { Authorization: `Bearer ${token}` } }).then(r => r.ok ? r.json() : null).then(d => {
      if (!live || !d) return;
      setState({ loading: false, value: { renewal_type_id: d.ext?.renewal_type_id || '', pricing_model: d.ext?.pricing_model || '', currency: d.ext?.currency || '', tax_percent: d.ext?.tax_percent ?? '', discount_percent: d.ext?.discount_percent ?? '', custom: d.ext?.data || {} }, stage: d.stage, stages: d.stages, pendingApproval: d.pendingApproval, closureReasons: d.closureReasons, ext: d.ext });
    }).catch(() => setState(s => ({ ...s, loading: false })));
    return () => { live = false; };
  }, [renewalId, token]);
  return [state, setState];
}
