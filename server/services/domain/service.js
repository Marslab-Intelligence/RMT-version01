import db from '../../db.js';
import { getTenantId } from '../../context/tenantContext.js';
import { TEMPLATES, PRICING_MODELS, STAGE_KINDS, KIND_TO_CONFIRMATION, CONFIRMATION_TO_KIND } from './templates.js';
import { INDUSTRIES } from '../renewalIntel/config.js';
import { notify } from '../notify/engine.js';

export const RANK = { user: 1, dept_admin: 2, super_admin: 3 };
const slug = (s) => String(s).toLowerCase().trim().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60);
const INTEL_INDUSTRY = { software: 'software', equipment: 'equipment', healthcare: 'healthcare', telecom: 'telecom', facilities: 'facilities', manufacturing: 'equipment', education: 'software' };

async function tid() { const t = getTenantId(); if (!t) throw new Error('No tenant context'); return t; }

/** Applies an industry template. replace=true makes the template the whole configuration; otherwise it is merged in. */
export async function applyTemplate(key, { replace = false, userId = null, touchIntel = true } = {}) {
  const tpl = TEMPLATES[key]; if (!tpl) throw Object.assign(new Error('Unknown template'), { status: 400 });
  const t = await tid();
  await db.query(`INSERT INTO tenant_config (tenant_id, industry, terminology, seeded, updated_at) VALUES ($1, $2, $3, TRUE, NOW())
                  ON CONFLICT (tenant_id) DO UPDATE SET industry = EXCLUDED.industry, terminology = EXCLUDED.terminology, seeded = TRUE, updated_at = NOW()`, [t, key, JSON.stringify(tpl.terminology)]);
  if (replace) await db.query(`UPDATE custom_field_defs SET active = FALSE WHERE entity = 'renewal'`);
  let pos = 0;
  for (const fd of tpl.fields) {
    await db.query(`INSERT INTO custom_field_defs (tenant_id, entity, key, label, type, options, required, show_in_list, help, position, active) VALUES ($1,'renewal',$2,$3,$4,$5,$6,$7,$8,$9,TRUE)
                    ON CONFLICT (tenant_id, entity, key) DO UPDATE SET label = EXCLUDED.label, type = EXCLUDED.type, options = EXCLUDED.options, active = TRUE`,
      [t, fd.key, fd.label, fd.type, JSON.stringify(fd.options), fd.required, fd.show_in_list, fd.help || null, pos++]);
  }
  if (replace) await db.query('UPDATE renewal_types SET active = FALSE');
  pos = 0;
  for (const [k, name, category, pricing, notice] of tpl.types) {
    await db.query(`INSERT INTO renewal_types (tenant_id, key, name, category, pricing_model, notice_days, position, active) VALUES ($1,$2,$3,$4,$5,$6,$7,TRUE)
                    ON CONFLICT (tenant_id, key) DO UPDATE SET name = EXCLUDED.name, category = EXCLUDED.category, pricing_model = EXCLUDED.pricing_model, notice_days = EXCLUDED.notice_days, active = TRUE`, [t, k, name, category, pricing, notice, pos++]);
  }
  pos = 0;
  if (replace) await db.query('UPDATE workflow_stages SET active = FALSE');
  for (const s of tpl.stages) {
    await db.query(`INSERT INTO workflow_stages (tenant_id, key, label, kind, position, active) VALUES ($1,$2,$3,$4,$5,TRUE)
                    ON CONFLICT (tenant_id, key) DO UPDATE SET label = EXCLUDED.label, kind = EXCLUDED.kind, position = EXCLUDED.position, active = TRUE`, [t, s.key, s.label, s.kind, pos++]);
  }
  pos = 0;
  for (const [kind, label] of tpl.closure) {
    await db.query(`INSERT INTO closure_reasons (tenant_id, kind, label, position, active) VALUES ($1,$2,$3,$4,TRUE) ON CONFLICT (tenant_id, kind, label) DO UPDATE SET active = TRUE`, [t, kind, label, pos++]);
  }
  if (replace) { await db.query('DELETE FROM approval_rules'); await db.query('DELETE FROM escalation_rules'); }
  for (const a of tpl.approvals) {
    const { rowCount } = await db.query('SELECT 1 FROM approval_rules WHERE name = $1', [a.name]);
    if (!rowCount) await db.query('INSERT INTO approval_rules (tenant_id, name, min_value, approver_role) VALUES ($1,$2,$3,$4)', [t, a.name, a.min_value, a.approver_role]);
  }
  for (const e of tpl.escalation) {
    const { rowCount } = await db.query('SELECT 1 FROM escalation_rules WHERE name = $1', [e.name]);
    if (!rowCount) await db.query('INSERT INTO escalation_rules (tenant_id, name, days_before, stage_kinds, notify_role, message) VALUES ($1,$2,$3,$4,$5,$6)', [t, e.name, e.days_before, JSON.stringify(e.stage_kinds), e.notify_role, e.message]);
  }
  // intelligence preset follows the industry
  if (!touchIntel) return getConfig();
  const intel = INTEL_INDUSTRY[key] || 'software';
  await db.query(`INSERT INTO intel_config (tenant_id, industry, risk, anomaly, updated_by, updated_at) VALUES ($1, $2, $3, $4, $5, NOW())
                  ON CONFLICT (tenant_id) DO UPDATE SET industry = EXCLUDED.industry, risk = EXCLUDED.risk, anomaly = EXCLUDED.anomaly, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
    [t, intel, JSON.stringify({ weights: INDUSTRIES[intel].weights }), JSON.stringify({ marginBaselinePct: tpl.margin }), userId]);
  return getConfig();
}

export async function ensureSeeded() {
  const t = await tid();
  const { rows } = await db.query('SELECT seeded FROM tenant_config WHERE tenant_id = $1', [t]);
  if (rows[0]?.seeded) return;
  // existing tenants keep today's behaviour: software defaults, and any intelligence settings they already saved stay untouched
  const { rows: ic } = await db.query('SELECT 1 FROM intel_config WHERE tenant_id = $1', [t]);
  await applyTemplate('software', { replace: false, touchIntel: !ic.length });
}

export async function getConfig() {
  const t = await tid();
  const [cfg, fields, types, stages, closure, approvals, esc] = await Promise.all([
    db.query('SELECT industry, terminology, features, onboarding, seeded FROM tenant_config WHERE tenant_id = $1', [t]),
    db.query(`SELECT id, entity, key, label, type, options, required, show_in_list, help, position, active FROM custom_field_defs WHERE entity = 'renewal' ORDER BY position, id`),
    db.query('SELECT id, key, name, category, pricing_model, notice_days, position, active FROM renewal_types ORDER BY position, id'),
    db.query('SELECT id, key, label, kind, position, active FROM workflow_stages ORDER BY position, id'),
    db.query('SELECT id, kind, label, position, active FROM closure_reasons ORDER BY kind, position, id'),
    db.query('SELECT id, name, min_value, category_id, approver_role, active FROM approval_rules ORDER BY min_value'),
    db.query('SELECT id, name, days_before, stage_kinds, notify_role, message, active FROM escalation_rules ORDER BY days_before DESC'),
  ]);
  const c = cfg.rows[0] || { industry: 'software', terminology: TEMPLATES.software.terminology, features: {}, onboarding: {}, seeded: false };
  return {
    industry: c.industry, terminology: { ...TEMPLATES.software.terminology, ...(c.terminology || {}) }, features: c.features, onboarding: c.onboarding, seeded: c.seeded,
    fields: fields.rows, types: types.rows, stages: stages.rows, closureReasons: closure.rows, approvalRules: approvals.rows, escalationRules: esc.rows,
    pricingModels: PRICING_MODELS, stageKinds: STAGE_KINDS,
    templates: Object.fromEntries(Object.entries(TEMPLATES).map(([k, v]) => [k, { label: v.label, description: v.description, fields: v.fields.length, types: v.types.length, stages: v.stages.length }])),
  };
}

// ── custom values ──────────────────────────────────────────────────────────────
export function validateCustom(defs, input) {
  const clean = {}, errors = [];
  const byKey = new Map(defs.filter(d => d.active).map(d => [d.key, d]));
  for (const d of byKey.values()) {
    let v = input?.[d.key];
    const blank = v === undefined || v === null || String(v).trim() === '';
    if (blank) { if (d.required) errors.push(`${d.label} is required.`); continue; }
    v = typeof v === 'string' ? v.trim() : v;
    switch (d.type) {
      case 'number': { const n = Number(String(v).replace(/,/g, '')); if (!Number.isFinite(n)) { errors.push(`${d.label} must be a number.`); continue; } clean[d.key] = n; break; }
      case 'date': if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v)) || isNaN(Date.parse(v))) { errors.push(`${d.label} must be a valid date.`); continue; } clean[d.key] = String(v); break;
      case 'boolean': clean[d.key] = v === true || v === 'true' || v === 'Yes' || v === 'yes' || v === 1; break;
      case 'select': { const opts = (d.options || []).map(String); if (opts.length && !opts.includes(String(v))) { errors.push(`${d.label} must be one of: ${opts.join(', ')}.`); continue; } clean[d.key] = String(v); break; }
      case 'email': if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(v))) { errors.push(`${d.label} must be a valid email.`); continue; } clean[d.key] = String(v).toLowerCase(); break;
      case 'url': if (!/^https?:\/\/[^\s]+$/i.test(String(v))) { errors.push(`${d.label} must be a web address starting with http(s)://`); continue; } clean[d.key] = String(v); break;
      default: if (String(v).length > (d.type === 'textarea' ? 2000 : 255)) { errors.push(`${d.label} is too long.`); continue; } clean[d.key] = String(v);
    }
  }
  return { clean, errors };
}

export async function getExtMap(uniqueIds) {
  if (!uniqueIds.length) return new Map();
  const { rows } = await db.query('SELECT * FROM renewal_ext WHERE unique_id = ANY($1)', [uniqueIds]);
  return new Map(rows.map(r => [r.unique_id, r]));
}

export async function setDetails(uniqueId, body) {
  const t = await tid();
  const { rows: defs } = await db.query(`SELECT key, label, type, options, required, active FROM custom_field_defs WHERE entity = 'renewal'`);
  const { rows: [cur] } = await db.query('SELECT data FROM renewal_ext WHERE unique_id = $1', [uniqueId]);
  const merged = { ...(cur?.data || {}), ...(body.custom || {}) };
  const { clean, errors } = validateCustom(defs, merged);
  if (errors.length) throw Object.assign(new Error(errors.join(' ')), { status: 400, errors });
  const pm = body.pricing_model && PRICING_MODELS[body.pricing_model] ? body.pricing_model : null;
  if (body.pricing_model && !pm) throw Object.assign(new Error('Unknown pricing model.'), { status: 400 });
  let typeId = null;
  if (body.renewal_type_id) { const { rows } = await db.query('SELECT id FROM renewal_types WHERE id = $1 AND active', [parseInt(body.renewal_type_id, 10)]); if (!rows[0]) throw Object.assign(new Error('Unknown renewal type.'), { status: 400 }); typeId = rows[0].id; }
  const cur2 = (v) => (v === '' || v === undefined || v === null ? null : Number(v));
  const tax = cur2(body.tax_percent), disc = cur2(body.discount_percent);
  if ((tax !== null && (tax < 0 || tax > 100)) || (disc !== null && (disc < 0 || disc > 100))) throw Object.assign(new Error('Tax and discount must be between 0 and 100.'), { status: 400 });
  const cc = body.currency ? String(body.currency).toUpperCase().slice(0, 3) : null;
  if (cc && !/^[A-Z]{3}$/.test(cc)) throw Object.assign(new Error('Currency must be a 3-letter code.'), { status: 400 });
  await db.query(`INSERT INTO renewal_ext (tenant_id, unique_id, renewal_type_id, pricing_model, currency, tax_percent, discount_percent, data, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,NOW())
    ON CONFLICT (tenant_id, unique_id) DO UPDATE SET renewal_type_id = COALESCE($3, renewal_ext.renewal_type_id), pricing_model = COALESCE($4, renewal_ext.pricing_model), currency = COALESCE($5, renewal_ext.currency),
      tax_percent = CASE WHEN $9 THEN $6 ELSE renewal_ext.tax_percent END, discount_percent = CASE WHEN $10 THEN $7 ELSE renewal_ext.discount_percent END, data = $8, updated_at = NOW()`,
    [t, uniqueId, typeId, pm, cc, tax, disc, JSON.stringify(clean), 'tax_percent' in body, 'discount_percent' in body]);
  return clean;
}

// ── workflow ────────────────────────────────────────────────────────────────────
export async function effectiveStage(renewal, ext) {
  const { rows: stages } = await db.query('SELECT key, label, kind FROM workflow_stages WHERE active ORDER BY position, id');
  const kind = CONFIRMATION_TO_KIND[renewal.renewal_confirmation] || 'open';
  const chosen = ext?.stage_key && stages.find(s => s.key === ext.stage_key && s.kind === kind);
  return { stage: chosen || stages.find(s => s.kind === kind) || { key: kind, label: STAGE_KINDS[kind], kind }, stages };
}

async function applyStage(renewal, stage, actor, { closure_reason, note, via }) {
  const t = await tid();
  const conf = KIND_TO_CONFIRMATION[stage.kind];
  await db.query(`UPDATE renewals SET renewal_confirmation = $2, follow_up_status = CASE WHEN $3 IN ('won','lost','cancelled') THEN 'Completed' ELSE follow_up_status END, updated_at = NOW() WHERE id = $1`, [renewal.id, conf, stage.kind]);
  await db.query(`INSERT INTO renewal_ext (tenant_id, unique_id, stage_key, closure_reason, updated_at) VALUES ($1,$2,$3,$4,NOW())
                  ON CONFLICT (tenant_id, unique_id) DO UPDATE SET stage_key = $3, closure_reason = $4, updated_at = NOW()`, [t, renewal.unique_id, stage.key, closure_reason || null]);
  await db.query(`INSERT INTO renewal_history (renewal_id, action, previous_data, new_data, performed_by) VALUES ($1, 'stage_changed', $2, $3, $4)`,
    [renewal.id, JSON.stringify({ confirmation: renewal.renewal_confirmation }), JSON.stringify({ stage: stage.label, kind: stage.kind, closure_reason: closure_reason || null, note: note || null, via: via || 'direct' }), actor.id]);
}

/** Moves a renewal to a stage, enforcing closure reasons and approval rules. Returns { moved } or { pending, approvalId }. */
export async function changeStage(renewal, toKey, actor, { closure_reason, note } = {}) {
  const t = await tid();
  const { rows: [stage] } = await db.query('SELECT key, label, kind FROM workflow_stages WHERE key = $1 AND active', [toKey]);
  if (!stage) throw Object.assign(new Error('Unknown stage.'), { status: 400 });
  if (['lost', 'cancelled', 'won'].includes(stage.kind)) {
    const { rows: reasons } = await db.query('SELECT label FROM closure_reasons WHERE kind = $1 AND active', [stage.kind]);
    if (stage.kind !== 'won' && reasons.length && !closure_reason) throw Object.assign(new Error(`Pick a reason for marking this ${stage.kind}.`), { status: 400, needsReason: true });
    if (closure_reason && reasons.length && !reasons.some(r => r.label === closure_reason)) throw Object.assign(new Error('That is not an allowed closure reason.'), { status: 400 });
  }
  if (stage.kind === 'won') {
    const { rows: rules } = await db.query('SELECT * FROM approval_rules WHERE active AND min_value <= $1 AND (category_id IS NULL OR category_id = $2) ORDER BY min_value DESC', [Number(renewal.value) || 0, renewal.category_id]);
    const rule = rules[0];
    if (rule && (RANK[actor.role] || 0) < RANK[rule.approver_role]) {
      const { rows: dup } = await db.query(`SELECT id FROM stage_approvals WHERE unique_id = $1 AND status = 'pending'`, [renewal.unique_id]);
      if (dup[0]) throw Object.assign(new Error('An approval is already pending for this renewal.'), { status: 409 });
      const { rows: [ap] } = await db.query(`INSERT INTO stage_approvals (tenant_id, unique_id, renewal_id, rule_id, to_stage, requested_by, note) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`, [t, renewal.unique_id, renewal.id, rule.id, stage.key, actor.id, note || null]);
      const { rows: approvers } = await db.query(`SELECT id FROM users WHERE is_active AND (role = 'super_admin' OR (role = $1 AND department_id = $2))`, [rule.approver_role, renewal.department_id]);
      const { rows: [who] } = await db.query('SELECT full_name FROM users WHERE id = $1', [actor.id]);
      await notify('approval_requested', { userIds: approvers.map(a => a.id).filter(id => id !== actor.id).slice(0, 20), renewalId: renewal.id, link: `/renewals/${renewal.id}`, vars: { client: renewal.client_name, rule: rule.name, stage: stage.label, value: `₹${Number(renewal.value).toLocaleString('en-IN')}`, requester: who?.full_name || 'A teammate' }, dedupeKey: `appr:${ap.id}` }).catch(() => {});
      await db.query(`INSERT INTO renewal_history (renewal_id, action, new_data, performed_by) VALUES ($1,'approval_requested',$2,$3)`, [renewal.id, JSON.stringify({ rule: rule.name, to: stage.label }), actor.id]);
      return { pending: true, approvalId: ap.id, rule: rule.name, approverRole: rule.approver_role };
    }
  }
  await applyStage(renewal, stage, actor, { closure_reason, note });
  return { moved: true, stage };
}

export async function decideApproval(id, approve, actor, note) {
  const { rows: [ap] } = await db.query(`SELECT a.*, r.approver_role FROM stage_approvals a LEFT JOIN approval_rules r ON r.id = a.rule_id WHERE a.id = $1`, [id]);
  if (!ap) throw Object.assign(new Error('Approval not found.'), { status: 404 });
  if (ap.status !== 'pending') throw Object.assign(new Error('This approval was already decided.'), { status: 409 });
  if ((RANK[actor.role] || 0) < (RANK[ap.approver_role || 'dept_admin'])) throw Object.assign(new Error('You are not allowed to decide this approval.'), { status: 403 });
  if (ap.requested_by === actor.id && actor.role !== 'super_admin') throw Object.assign(new Error('You cannot approve your own request.'), { status: 403 });
  await db.query(`UPDATE stage_approvals SET status = $2, decided_by = $3, decided_at = NOW(), decision_note = $4 WHERE id = $1`, [id, approve ? 'approved' : 'rejected', actor.id, note || null]);
  const { rows: [renewal] } = await db.query('SELECT * FROM renewals WHERE unique_id = $1 AND is_deleted = false', [ap.unique_id]);
  if (renewal && approve) {
    const { rows: [stage] } = await db.query('SELECT key, label, kind FROM workflow_stages WHERE key = $1', [ap.to_stage]);
    if (stage) await applyStage(renewal, stage, actor, { note, via: 'approval' });
  } else if (renewal) await db.query(`INSERT INTO renewal_history (renewal_id, action, new_data, performed_by) VALUES ($1,'approval_rejected',$2,$3)`, [renewal.id, JSON.stringify({ note: note || null }), actor.id]);
  if (ap.requested_by) await notify('approval_decided', { userIds: [ap.requested_by], renewalId: renewal?.id || null, link: renewal ? `/renewals/${renewal.id}` : '/renewals', vars: { client: renewal?.client_name || ap.unique_id, decision: approve ? 'granted' : 'rejected', note: note || '' } }).catch(() => {});
  return { approved: !!approve };
}

/** Fires each escalation rule once per renewal. Runs inside the intelligence batch. */
export async function runEscalations() {
  const t = await tid();
  const { rows: rules } = await db.query('SELECT * FROM escalation_rules WHERE active');
  if (!rules.length) return 0;
  const { rows: rens } = await db.query(`SELECT id, unique_id, client_name, owner, department_id, renewal_confirmation, renewal_date, (renewal_date - CURRENT_DATE) AS days_left FROM renewals WHERE is_deleted = false AND renewal_date IS NOT NULL AND renewal_date >= CURRENT_DATE AND renewal_confirmation NOT IN ('renewed','lost','cancelled','service_discontinued')`);
  const { rows: users } = await db.query('SELECT id, full_name, role, department_id FROM users WHERE is_active');
  let fired = 0;
  for (const rule of rules) {
    const kinds = rule.stage_kinds || [];
    for (const r of rens) {
      if (r.days_left > rule.days_before) continue;
      if (kinds.length && !kinds.includes(CONFIRMATION_TO_KIND[r.renewal_confirmation] || 'open')) continue;
      const ins = await db.query('INSERT INTO escalation_log (tenant_id, rule_id, unique_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING 1', [t, rule.id, r.unique_id]);
      if (!ins.rowCount) continue;
      const targets = rule.notify_role === 'owner' ? users.filter(u => u.full_name === r.owner) : users.filter(u => rule.notify_role === 'super_admin' ? u.role === 'super_admin' : (u.role === 'dept_admin' && u.department_id === r.department_id) || (!users.some(x => x.role === 'dept_admin' && x.department_id === r.department_id) && u.role === 'super_admin'));
      await notify('escalation', { userIds: targets.slice(0, 5).map(u => u.id), renewalId: r.id, link: `/renewals/${r.id}`, vars: { client: r.client_name, message: rule.message || rule.name, days: r.days_left } }).catch(() => {});
      fired++;
      if (fired >= 200) return fired;
    }
  }
  return fired;
}

export const slugKey = slug;
