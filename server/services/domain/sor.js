// System-of-record engine: who owns each data element, which way it syncs, how conflicts are settled, and an audit
// of every external write. External systems (finance sync, ERP/CRM connectors, API) change renewals only through
// applyExternal(), which enforces all of it.
import db from '../../db.js';
import { getTenantId } from '../../context/tenantContext.js';
import { notify } from '../notify/engine.js';

const tid = () => { const t = getTenantId(); if (!t) throw new Error('No tenant context'); return t; };

// element → { column, group, label, kind, owner(default) }. `fixed` elements can never be written from outside.
export const ELEMENTS = {
  client_name:  { column: 'client_name', group: 'Customer & account', label: 'Client name', owner: 'rmt' },
  client_email: { column: 'client_email', group: 'Customer & account', label: 'Client email', owner: 'rmt' },
  contact_number: { column: 'contact_number', group: 'Customer & account', label: 'Phone', owner: 'rmt' },
  client_address: { column: 'client_address', group: 'Customer & account', label: 'Address', owner: 'rmt' },
  owner: { column: 'owner', group: 'Customer & account', label: 'Responsible person', owner: 'rmt' },
  renewal_date: { column: 'renewal_date', group: 'Contract', label: 'Renewal / expiry date', owner: 'rmt', type: 'date' },
  value: { column: 'value', group: 'Contract', label: 'Contract value', owner: 'rmt', type: 'number' },
  product: { column: 'product', group: 'Contract', label: 'Product', owner: 'rmt' },
  vendor: { column: 'vendor', group: 'Contract', label: 'Vendor', owner: 'rmt' },
  quantity: { column: 'quantity', group: 'Contract', label: 'Quantity', owner: 'rmt', type: 'int' },
  plan_period: { column: 'plan_period', group: 'Contract', label: 'Plan period', owner: 'rmt' },
  reference_id: { column: 'reference_id', group: 'Contract', label: 'Reference / PO number', owner: 'rmt' },
  purchase_cost: { column: 'purchase_cost', group: 'Commercial', label: 'Purchase cost', owner: 'rmt', type: 'number' },
  sales_cost: { column: 'sales_cost', group: 'Commercial', label: 'Sales cost', owner: 'rmt', type: 'number' },
  quotation_number: { column: 'quotation_number', group: 'Commercial', label: 'Quotation number', owner: 'rmt' },
  invoice_number: { column: 'invoice_number', group: 'Invoice & payment', label: 'Invoice number', owner: 'finance', direction: 'inbound' },
  invoice_value: { column: 'invoice_value', group: 'Invoice & payment', label: 'Invoice amount', owner: 'finance', direction: 'inbound', type: 'number' },
  invoice_status: { column: 'invoice_status', group: 'Invoice & payment', label: 'Invoice status', owner: 'finance', direction: 'inbound' },
  payment_status: { column: 'payment_status', group: 'Invoice & payment', label: 'Payment status', owner: 'finance', direction: 'inbound' },
  payment_amount: { column: 'payment_amount', group: 'Invoice & payment', label: 'Payment amount', owner: 'finance', direction: 'inbound', type: 'number' },
  renewal_confirmation: { column: 'renewal_confirmation', group: 'Workflow', label: 'Renewal status / stage', owner: 'rmt' },
  follow_up_status: { column: 'follow_up_status', group: 'Workflow', label: 'Follow-up status', owner: 'rmt' },
};
export const OWNER_SYSTEMS = ['rmt', 'erp', 'crm', 'finance', 'contract', 'custom'];
export const DIRECTIONS = ['none', 'inbound', 'outbound', 'bidirectional'];
export const CONFLICT_RULES = ['source_wins', 'rmt_wins', 'last_write_wins', 'manual'];
export const FIXED_ELEMENTS = [{ element: 'risk_score', label: 'Risk score & insights', group: 'Insights', owner: 'rmt', note: 'Always calculated by RMT from authorised data.' }];

export async function getOwnership() {
  const { rows } = await db.query('SELECT element, owner_system, direction, conflict_rule, updated_at FROM data_ownership');
  const saved = new Map(rows.map(r => [r.element, r]));
  return Object.entries(ELEMENTS).map(([element, d]) => {
    const s = saved.get(element);
    return { element, label: d.label, group: d.group, owner_system: s?.owner_system || d.owner, direction: s?.direction || d.direction || 'none', conflict_rule: s?.conflict_rule || 'source_wins', customised: !!s, updated_at: s?.updated_at || null };
  });
}

export async function setOwnership(element, patch, userId) {
  if (!ELEMENTS[element]) throw Object.assign(new Error('Unknown data element.'), { status: 404 });
  const cur = (await getOwnership()).find(x => x.element === element);
  const next = { owner_system: patch.owner_system ?? cur.owner_system, direction: patch.direction ?? cur.direction, conflict_rule: patch.conflict_rule ?? cur.conflict_rule };
  if (!OWNER_SYSTEMS.includes(next.owner_system)) throw Object.assign(new Error('Unknown owner system.'), { status: 400 });
  if (!DIRECTIONS.includes(next.direction)) throw Object.assign(new Error('Unknown sync direction.'), { status: 400 });
  if (!CONFLICT_RULES.includes(next.conflict_rule)) throw Object.assign(new Error('Unknown conflict rule.'), { status: 400 });
  if (next.owner_system === 'rmt' && ['inbound', 'bidirectional'].includes(next.direction) && patch.direction) throw Object.assign(new Error('RMT owns this element, so nothing can be written into it from outside. Choose another owner, or set the direction to “out” or “none”.'), { status: 400 });
  if (next.owner_system !== 'rmt' && next.direction === 'none') next.direction = 'inbound';
  await db.query(`INSERT INTO data_ownership (tenant_id, element, owner_system, direction, conflict_rule, updated_by, updated_at) VALUES ($1,$2,$3,$4,$5,$6,NOW())
    ON CONFLICT (tenant_id, element) DO UPDATE SET owner_system = EXCLUDED.owner_system, direction = EXCLUDED.direction, conflict_rule = EXCLUDED.conflict_rule, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
    [tid(), element, next.owner_system, next.direction, next.conflict_rule, userId || null]);
  return { element, ...next };
}

/** Decide what to do with an external write to one element. Pure. */
export function decide(rule, source, { rmtUpdatedAt, externalUpdatedAt, same }) {
  if (same) return { action: 'unchanged', reason: 'Value already matches' };
  if (rule.owner_system !== source) return { action: 'blocked', reason: rule.owner_system === 'rmt' ? 'RMT owns this field' : `Owned by ${rule.owner_system}, not ${source}` };
  if (!['inbound', 'bidirectional'].includes(rule.direction)) return { action: 'blocked', reason: 'Sync direction does not allow writing into RMT' };
  if (rule.direction === 'inbound' || rule.conflict_rule === 'source_wins') return { action: 'applied', reason: 'Source system owns this field' };
  if (rule.conflict_rule === 'rmt_wins') return { action: 'blocked', reason: 'Conflict rule: RMT wins' };
  if (rule.conflict_rule === 'last_write_wins') {
    const rmt = rmtUpdatedAt ? new Date(rmtUpdatedAt).getTime() : 0, ext = externalUpdatedAt ? new Date(externalUpdatedAt).getTime() : Date.now();
    return ext >= rmt ? { action: 'applied', reason: 'External change is newer' } : { action: 'blocked', reason: 'RMT value is newer' };
  }
  return { action: 'conflict', reason: 'Needs a person to choose' };   // manual
}

const norm = (v) => (v === null || v === undefined ? '' : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).trim());
const coerce = (el, v) => {
  const t = ELEMENTS[el].type;
  if (v === null || v === undefined || v === '') return null;
  if (t === 'number') { const n = Number(String(v).replace(/,/g, '')); return Number.isFinite(n) ? n : undefined; }
  if (t === 'int') { const n = parseInt(v, 10); return Number.isFinite(n) ? n : undefined; }
  if (t === 'date') return /^\d{4}-\d{2}-\d{2}/.test(String(v)) ? String(v).slice(0, 10) : undefined;
  return String(v).slice(0, 255);
};

async function audit(t, source, uniqueId, element, action, oldV, newV, reason) {
  await db.query('INSERT INTO sync_audit (tenant_id, source, unique_id, element, action, old_value, new_value, reason) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [t, source, uniqueId, element, action, norm(oldV).slice(0, 500) || null, norm(newV).slice(0, 500) || null, reason || null]);
}

/**
 * Applies a batch of external changes to one renewal. changes = { element: value }. dryRun reports without writing.
 * Returns { results: [{element, action, reason}], applied, blocked, conflicts }.
 */
export async function applyExternal({ source, uniqueId, changes, externalUpdatedAt = null, dryRun = false }) {
  const t = tid();
  const { rows: [r] } = await db.query('SELECT * FROM renewals WHERE unique_id = $1 AND is_deleted = false', [uniqueId]);
  if (!r) throw Object.assign(new Error('Renewal not found.'), { status: 404 });
  const rules = new Map((await getOwnership()).map(x => [x.element, x]));
  const results = [], sets = [], vals = [];
  for (const [el, raw] of Object.entries(changes || {})) {
    const def = ELEMENTS[el];
    if (!def) { results.push({ element: el, action: 'blocked', reason: 'Not a syncable field' }); continue; }
    const v = coerce(el, raw);
    if (v === undefined) { results.push({ element: el, action: 'blocked', reason: 'Invalid value' }); continue; }
    const cur = r[def.column];
    const d = decide(rules.get(el), source, { rmtUpdatedAt: r.updated_at, externalUpdatedAt, same: norm(cur) === norm(v) || (def.type === 'number' && Number(cur) === Number(v)) });
    results.push({ element: el, ...d, from: norm(cur), to: norm(v) });
    if (dryRun) continue;
    if (d.action === 'applied') { vals.push(v); sets.push(`${def.column} = $${vals.length}`); await audit(t, source, uniqueId, el, 'applied', cur, v, d.reason); }
    else if (d.action === 'conflict') {
      const dup = await db.query(`SELECT 1 FROM sync_conflicts WHERE unique_id = $1 AND element = $2 AND status = 'pending'`, [uniqueId, el]);
      if (!dup.rowCount) await db.query('INSERT INTO sync_conflicts (tenant_id, source, unique_id, element, rmt_value, external_value) VALUES ($1,$2,$3,$4,$5,$6)', [t, source, uniqueId, el, norm(cur), norm(v)]);
      await audit(t, source, uniqueId, el, 'conflict', cur, v, d.reason);
    } else if (d.action === 'blocked') await audit(t, source, uniqueId, el, 'blocked', cur, v, d.reason);
  }
  if (!dryRun && sets.length) { vals.push(r.id); await db.query(`UPDATE renewals SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $${vals.length}`, vals); }
  const count = (a) => results.filter(x => x.action === a).length;
  return { uniqueId, results, applied: count('applied'), blocked: count('blocked'), conflicts: count('conflict') };
}

export async function resolveConflict(id, useExternal, userId) {
  const t = tid();
  const { rows: [c] } = await db.query('SELECT * FROM sync_conflicts WHERE id = $1', [id]);
  if (!c) throw Object.assign(new Error('Conflict not found.'), { status: 404 });
  if (c.status !== 'pending') throw Object.assign(new Error('Already resolved.'), { status: 409 });
  if (useExternal) {
    const def = ELEMENTS[c.element]; const v = coerce(c.element, c.external_value);
    await db.query(`UPDATE renewals SET ${def.column} = $1, updated_at = NOW() WHERE unique_id = $2 AND is_deleted = false`, [v, c.unique_id]);
    await audit(t, c.source, c.unique_id, c.element, 'applied', c.rmt_value, c.external_value, 'Conflict resolved: external value chosen');
  } else await audit(t, c.source, c.unique_id, c.element, 'blocked', c.external_value, c.rmt_value, 'Conflict resolved: RMT value kept');
  await db.query(`UPDATE sync_conflicts SET status = $2, resolved_by = $3, resolved_at = NOW() WHERE id = $1`, [id, useExternal ? 'use_external' : 'use_rmt', userId]);
  return { ok: true };
}

// ── freshness ───────────────────────────────────────────────────────────────────
export async function touchFreshness(source, { ok = true, error = null, recordsIn = 0, recordsOut = 0, expectedEveryMinutes = null } = {}) {
  const t = tid();
  await db.query(`INSERT INTO sync_freshness (tenant_id, source, last_attempt_at, last_success_at, last_error, error_count, records_in, records_out, expected_every_minutes)
    VALUES ($1,$2,NOW(),CASE WHEN $3 THEN NOW() END,$4,CASE WHEN $3 THEN 0 ELSE 1 END,$5,$6,COALESCE($7,1440))
    ON CONFLICT (tenant_id, source) DO UPDATE SET last_attempt_at = NOW(), last_success_at = CASE WHEN $3 THEN NOW() ELSE sync_freshness.last_success_at END,
      last_error = $4, error_count = CASE WHEN $3 THEN 0 ELSE sync_freshness.error_count + 1 END, records_in = sync_freshness.records_in + $5, records_out = sync_freshness.records_out + $6,
      expected_every_minutes = COALESCE($7, sync_freshness.expected_every_minutes)`, [t, source, ok, error ? String(error).slice(0, 500) : null, recordsIn, recordsOut, expectedEveryMinutes]);
}

export async function getFreshness() {
  const { rows } = await db.query('SELECT * FROM sync_freshness ORDER BY source');
  const now = Date.now();
  return rows.map(r => {
    const age = r.last_success_at ? Math.round((now - new Date(r.last_success_at).getTime()) / 60000) : null;
    const stale = age === null ? true : age > r.expected_every_minutes * 2;
    return { source: r.source, lastSuccessAt: r.last_success_at, lastAttemptAt: r.last_attempt_at, ageMinutes: age, stale, error: r.last_error, errorCount: r.error_count, recordsIn: Number(r.records_in), recordsOut: Number(r.records_out), expectedEveryMinutes: r.expected_every_minutes, health: r.error_count >= 3 ? 'failing' : r.last_error ? 'degraded' : stale ? 'stale' : 'healthy' };
  });
}

/** Used by the finance sync before it writes invoice/payment fields onto renewals. */
export async function mayWrite(source, elements) {
  const rules = new Map((await getOwnership()).map(x => [x.element, x]));
  return elements.every(e => { const r = rules.get(e); return r && r.owner_system === source && ['inbound', 'bidirectional'].includes(r.direction); });
}
export async function logBlocked(source, uniqueId, elements, reason) {
  const t = tid(); for (const e of elements) await audit(t, source, uniqueId, e, 'blocked', null, null, reason);
}
