import { Router } from 'express';
import db from '../db.js';
import { authenticateToken, requireRole } from '../middleware/auth.js';
import { assertRecordVisible, buildScopeClause } from '../utils/scope.js';
import { getTenantId } from '../context/tenantContext.js';
import { TEMPLATES, PRICING_MODELS, STAGE_KINDS } from '../services/domain/templates.js';
import { applyTemplate, ensureSeeded, getConfig, setDetails, getExtMap, effectiveStage, changeStage, decideApproval, slugKey, RANK } from '../services/domain/service.js';
import { scheduleRecompute } from '../services/renewalIntel/service.js';

const router = Router();
const anyRole = requireRole('super_admin', 'dept_admin', 'user');
const owner = requireRole('super_admin');
const tenantOf = (req) => req.user?.tenantId || req.tenant?.id || getTenantId();
const wrap = (fn) => async (req, res) => { try { await fn(req, res); } catch (e) { if (e.status) return res.status(e.status).json({ error: e.message, ...(e.needsReason ? { needsReason: true } : {}), ...(e.errors ? { errors: e.errors } : {}) }); if (e.code === '23505') return res.status(409).json({ error: 'That already exists.' }); console.error('[domain]', e); res.status(500).json({ error: 'Something went wrong.' }); } };
const audit = (req, what) => db.query(`INSERT INTO activity_logs (user_id, action, entity_type, entity_id, details, tenant_id) VALUES ($1,'domain_config','settings',$2,$3,$4)`, [req.user.id, what, `${req.user.fullName || 'Admin'} changed ${what}`, tenantOf(req)]).catch(() => {});

async function loadRenewal(req, res) {
  const id = parseInt(req.params.id, 10);
  if (!Number.isInteger(id)) { res.status(400).json({ error: 'Invalid renewal id.' }); return null; }
  const { rows } = await db.query('SELECT * FROM renewals WHERE id = $1 AND is_deleted = false', [id]);
  if (!rows[0]) { res.status(404).json({ error: 'Renewal not found.' }); return null; }
  if (!assertRecordVisible(rows[0], req.user, res, req.tenant)) return null;
  return rows[0];
}

router.get('/config', authenticateToken, wrap(async (req, res) => { await ensureSeeded(); res.json(await getConfig()); }));
router.get('/templates', authenticateToken, anyRole, (req, res) => res.json(Object.fromEntries(Object.entries(TEMPLATES).map(([k, v]) => [k, { label: v.label, description: v.description, terminology: v.terminology, fields: v.fields.map(f => ({ key: f.key, label: f.label, type: f.type })), types: v.types.map(t => t[1]), stages: v.stages.map(s => s.label), closure: v.closure.length, approvals: v.approvals, escalation: v.escalation.map(e => e.name) }]))));

router.post('/apply-template', authenticateToken, owner, wrap(async (req, res) => {
  const { key, replace } = req.body || {};
  if (!TEMPLATES[key]) return res.status(400).json({ error: 'Unknown template.' });
  await ensureSeeded();
  const cfg = await applyTemplate(key, { replace: !!replace, userId: req.user.id });
  await audit(req, `industry template → ${TEMPLATES[key].label}${replace ? ' (replaced)' : ' (merged)'}`);
  scheduleRecompute(tenantOf(req), 500);
  res.json(cfg);
}));

router.put('/terminology', authenticateToken, owner, wrap(async (req, res) => {
  const allowed = Object.keys(TEMPLATES.software.terminology);
  const clean = {};
  for (const [k, v] of Object.entries(req.body || {})) if (allowed.includes(k) && typeof v === 'string' && v.trim() && v.length <= 40) clean[k] = v.trim();
  await ensureSeeded();
  await db.query(`UPDATE tenant_config SET terminology = terminology || $2::jsonb, updated_at = NOW() WHERE tenant_id = $1`, [tenantOf(req), JSON.stringify(clean)]);
  await audit(req, 'terminology');
  res.json(await getConfig());
}));

// ── generic CRUD for the configuration lists ─────────────────────────────────────
const lists = {
  fields: { table: 'custom_field_defs', cols: ['key', 'label', 'type', 'options', 'required', 'show_in_list', 'help', 'position', 'active'], where: "entity = 'renewal'", extra: { entity: 'renewal' } },
  types: { table: 'renewal_types', cols: ['key', 'name', 'category', 'pricing_model', 'notice_days', 'position', 'active'] },
  stages: { table: 'workflow_stages', cols: ['key', 'label', 'kind', 'position', 'active'] },
  'closure-reasons': { table: 'closure_reasons', cols: ['kind', 'label', 'position', 'active'] },
  'approval-rules': { table: 'approval_rules', cols: ['name', 'min_value', 'category_id', 'approver_role', 'active'] },
  'escalation-rules': { table: 'escalation_rules', cols: ['name', 'days_before', 'stage_kinds', 'notify_role', 'message', 'active'] },
};
const JSONCOLS = new Set(['options', 'stage_kinds']);
function sanitize(name, b) {
  const o = {};
  const str = (v, n) => String(v ?? '').trim().slice(0, n);
  switch (name) {
    case 'fields': o.label = str(b.label, 120); o.key = b.key ? slugKey(b.key) : slugKey(b.label); o.type = ['text', 'textarea', 'number', 'date', 'select', 'boolean', 'email', 'url'].includes(b.type) ? b.type : 'text'; o.options = Array.isArray(b.options) ? b.options.map(x => str(x, 80)).filter(Boolean).slice(0, 50) : []; o.required = !!b.required; o.show_in_list = !!b.show_in_list; o.help = str(b.help, 255) || null; o.position = Number(b.position) || 0; o.active = b.active !== false; if (!o.label || !o.key) throw Object.assign(new Error('A label is required.'), { status: 400 }); if (o.type === 'select' && !o.options.length) throw Object.assign(new Error('A dropdown needs at least one option.'), { status: 400 }); break;
    case 'types': o.name = str(b.name, 120); o.key = b.key ? slugKey(b.key) : slugKey(b.name); o.category = str(b.category, 40) || 'contract'; o.pricing_model = PRICING_MODELS[b.pricing_model] ? b.pricing_model : 'subscription'; o.notice_days = Math.max(0, Math.min(365, parseInt(b.notice_days, 10) || 30)); o.position = Number(b.position) || 0; o.active = b.active !== false; if (!o.name) throw Object.assign(new Error('A name is required.'), { status: 400 }); break;
    case 'stages': o.label = str(b.label, 120); o.key = b.key ? slugKey(b.key) : slugKey(b.label); if (!STAGE_KINDS[b.kind]) throw Object.assign(new Error('Choose what kind of stage this is.'), { status: 400 }); o.kind = b.kind; o.position = Number(b.position) || 0; o.active = b.active !== false; if (!o.label) throw Object.assign(new Error('A name is required.'), { status: 400 }); break;
    case 'closure-reasons': if (!['won', 'lost', 'cancelled'].includes(b.kind)) throw Object.assign(new Error('Choose won, lost or cancelled.'), { status: 400 }); o.kind = b.kind; o.label = str(b.label, 255); o.position = Number(b.position) || 0; o.active = b.active !== false; if (!o.label) throw Object.assign(new Error('A reason is required.'), { status: 400 }); break;
    case 'approval-rules': o.name = str(b.name, 160); o.min_value = Math.max(0, Number(b.min_value) || 0); o.category_id = b.category_id ? parseInt(b.category_id, 10) : null; o.approver_role = ['dept_admin', 'super_admin'].includes(b.approver_role) ? b.approver_role : 'dept_admin'; o.active = b.active !== false; if (!o.name) throw Object.assign(new Error('A name is required.'), { status: 400 }); break;
    case 'escalation-rules': o.name = str(b.name, 160); o.days_before = Math.max(1, Math.min(365, parseInt(b.days_before, 10) || 14)); o.stage_kinds = Array.isArray(b.stage_kinds) ? b.stage_kinds.filter(k => STAGE_KINDS[k]) : ['open', 'engaged', 'quote']; o.notify_role = ['dept_admin', 'super_admin', 'owner'].includes(b.notify_role) ? b.notify_role : 'dept_admin'; o.message = str(b.message, 255) || null; o.active = b.active !== false; if (!o.name) throw Object.assign(new Error('A name is required.'), { status: 400 }); break;
  }
  return o;
}
for (const [name, def] of Object.entries(lists)) {
  router.post(`/${name}`, authenticateToken, owner, wrap(async (req, res) => {
    await ensureSeeded();
    const o = { ...sanitize(name, req.body || {}), ...(def.extra || {}) };
    const cols = Object.keys(o);
    const { rows } = await db.query(`INSERT INTO ${def.table} (tenant_id, ${cols.join(', ')}) VALUES ($1, ${cols.map((c, i) => `$${i + 2}`).join(', ')}) RETURNING id`, [tenantOf(req), ...cols.map(c => JSONCOLS.has(c) ? JSON.stringify(o[c]) : o[c])]);
    await audit(req, `${name}: added ${o.label || o.name}`);
    res.status(201).json({ id: rows[0].id });
  }));
  router.put(`/${name}/:id`, authenticateToken, owner, wrap(async (req, res) => {
    const id = parseInt(req.params.id, 10);
    const o = sanitize(name, req.body || {});
    if (name === 'fields' || name === 'types' || name === 'stages') delete o.key;   // keys never change once data may reference them
    const cols = Object.keys(o);
    const r = await db.query(`UPDATE ${def.table} SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')} WHERE id = $1 ${def.where ? `AND ${def.where}` : ''}`, [id, ...cols.map(c => JSONCOLS.has(c) ? JSON.stringify(o[c]) : o[c])]);
    if (!r.rowCount) return res.status(404).json({ error: 'Not found.' });
    await audit(req, `${name}: edited #${id}`);
    res.json({ ok: true });
  }));
  router.delete(`/${name}/:id`, authenticateToken, owner, wrap(async (req, res) => {
    const id = parseInt(req.params.id, 10);
    // nothing is destroyed while records may still use it: lists that records reference are switched off instead
    if (['fields', 'types', 'stages', 'closure-reasons'].includes(name)) await db.query(`UPDATE ${def.table} SET active = FALSE WHERE id = $1`, [id]);
    else await db.query(`DELETE FROM ${def.table} WHERE id = $1`, [id]);
    await audit(req, `${name}: removed #${id}`);
    res.json({ ok: true });
  }));
}

// ── per-renewal extension data, stage, approvals ───────────────────────────────
router.get('/renewals/:id', authenticateToken, anyRole, wrap(async (req, res) => {
  const r = await loadRenewal(req, res); if (!r) return;
  await ensureSeeded();
  const ext = (await getExtMap([r.unique_id])).get(r.unique_id) || null;
  const { stage, stages } = await effectiveStage(r, ext);
  const { rows: pending } = await db.query(`SELECT a.id, a.to_stage, a.note, a.created_at, a.requested_by, ru.name AS rule, ru.approver_role FROM stage_approvals a LEFT JOIN approval_rules ru ON ru.id = a.rule_id WHERE a.unique_id = $1 AND a.status = 'pending'`, [r.unique_id]);
  const cfg = await getConfig();
  res.json({ ext: ext && { renewal_type_id: ext.renewal_type_id, pricing_model: ext.pricing_model, currency: ext.currency, tax_percent: ext.tax_percent, discount_percent: ext.discount_percent, closure_reason: ext.closure_reason, data: ext.data }, stage, stages, pendingApproval: pending[0] || null, fields: cfg.fields.filter(f => f.active), types: cfg.types.filter(t => t.active), closureReasons: cfg.closureReasons.filter(c => c.active), terminology: cfg.terminology, pricingModels: PRICING_MODELS });
}));

router.put('/renewals/:id/details', authenticateToken, anyRole, wrap(async (req, res) => {
  const r = await loadRenewal(req, res); if (!r) return;
  await ensureSeeded();
  const custom = await setDetails(r.unique_id, req.body || {});
  await db.query(`INSERT INTO renewal_history (renewal_id, action, new_data, performed_by) VALUES ($1,'details_updated',$2,$3)`, [r.id, JSON.stringify({ custom }), req.user.id]);
  res.json({ ok: true, custom });
}));

router.post('/renewals/:id/stage', authenticateToken, anyRole, wrap(async (req, res) => {
  const r = await loadRenewal(req, res); if (!r) return;
  await ensureSeeded();
  const out = await changeStage(r, String(req.body?.to || ''), req.user, { closure_reason: req.body?.closure_reason, note: String(req.body?.note || '').slice(0, 500) });
  scheduleRecompute(tenantOf(req), 1000);
  res.json(out);
}));

router.get('/approvals', authenticateToken, anyRole, wrap(async (req, res) => {
  const mine = req.query.mine === '1';
  const sc = buildScopeClause(req.user, 1, 'r', req.tenant);
  const params = [...sc.params];
  let where = `a.status = 'pending'${sc.clause}`;
  if (mine) { params.push(req.user.id); where += ` AND a.requested_by = $${params.length}`; }
  else if (req.user.role === 'user') return res.json([]);
  const { rows } = await db.query(`SELECT a.id, a.to_stage, a.note, a.created_at, a.renewal_id, r.client_name, r.service, r.value, ru.name AS rule, ru.approver_role, a.requested_by,
      (SELECT full_name FROM users WHERE id = a.requested_by) AS requested_by_name FROM stage_approvals a JOIN renewals r ON r.id = a.renewal_id LEFT JOIN approval_rules ru ON ru.id = a.rule_id WHERE ${where} ORDER BY a.created_at`, params);
  res.json(rows.filter(x => (RANK[req.user.role] || 0) >= (RANK[x.approver_role || 'dept_admin']) || mine));
}));
router.post('/approvals/:id/decide', authenticateToken, requireRole('super_admin', 'dept_admin'), wrap(async (req, res) => {
  const { rows: [ap] } = await db.query('SELECT unique_id FROM stage_approvals WHERE id = $1', [parseInt(req.params.id, 10)]);
  if (ap) { const { rows: [r] } = await db.query('SELECT * FROM renewals WHERE unique_id = $1', [ap.unique_id]); if (r && !assertRecordVisible(r, req.user, res, req.tenant)) return; }
  const out = await decideApproval(parseInt(req.params.id, 10), req.body?.approve === true, req.user, String(req.body?.note || '').slice(0, 500));
  scheduleRecompute(tenantOf(req), 1000);
  res.json(out);
}));

// custom attribute values for a page of renewals (list columns)
router.get('/ext', authenticateToken, anyRole, wrap(async (req, res) => {
  const ids = String(req.query.ids || '').split(',').map(x => parseInt(x, 10)).filter(Number.isInteger).slice(0, 500);
  if (!ids.length) return res.json({});
  const sc = buildScopeClause(req.user, 2, 'r', req.tenant);
  const { rows } = await db.query(`SELECT r.id, r.unique_id FROM renewals r WHERE r.id = ANY($1) AND r.is_deleted = false${sc.clause}`, [ids, ...sc.params]);
  const map = await getExtMap(rows.map(r => r.unique_id));
  const out = {}; for (const r of rows) { const e = map.get(r.unique_id); if (e) out[r.id] = { data: e.data, renewal_type_id: e.renewal_type_id, stage_key: e.stage_key }; }
  res.json(out);
}));

export default router;
