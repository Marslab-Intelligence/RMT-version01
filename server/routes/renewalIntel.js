import { Router } from 'express';
import db from '../db.js';
import { authenticateToken, requireRole } from '../middleware/auth.js';
import { assertRecordVisible, buildScopeClause } from '../utils/scope.js';
import { INDUSTRIES, resolveConfig } from '../services/renewalIntel/config.js';
import { ANOMALY_TYPES } from '../services/renewalIntel/anomalyDetector.js';
import { loadConfig, recomputeCurrentTenant } from '../services/renewalIntel/service.js';
import { OWNER_ROLES } from '../services/renewalIntel/nextAction.js';
import { buildExecutiveSummary, loadTargets, DEFAULT_TARGETS, summaryHtml } from '../services/renewalIntel/executive.js';
import { notify } from '../services/notify/engine.js';
import { trainAndSaveTenantModel, getActiveTenantModel } from '../services/renewalIntel/trainedModel.js';
import { calculatePricingRecommendation, savePricingRecommendation } from '../services/renewalIntel/pricingOptimizer.js';

const router = Router();
const anyRole = requireRole('super_admin', 'dept_admin', 'user');
const adminOnly = requireRole('super_admin');
const admins = requireRole('super_admin', 'dept_admin');
const tenantOf = (req) => req.user?.tenantId || req.tenant?.id;
const isAdminLike = (u) => u.role === 'super_admin' || u.role === 'dept_admin';

async function loadRenewal(req, res) {
  const id = parseInt(req.params.id, 10);
  if (!Number.isInteger(id)) { res.status(400).json({ error: 'Invalid renewal id.' }); return null; }
  const { rows } = await db.query('SELECT id, unique_id, client_name, service, owner, sales_email, department_id, tenant_id, updated_at, renewal_date FROM renewals WHERE id = $1 AND is_deleted = false', [id]);
  if (!rows[0]) { res.status(404).json({ error: 'Renewal not found.' }); return null; }
  if (!assertRecordVisible(rows[0], req.user, res, req.tenant)) return null;
  return rows[0];
}

/** Scores one renewal on demand if it has never been scored or changed since. */
async function ensureFresh(r) {
  const { rows } = await db.query('SELECT computed_at FROM renewal_risk WHERE renewal_id = $1', [r.id]);
  if (!rows[0] || new Date(rows[0].computed_at) < new Date(r.updated_at)) await recomputeCurrentTenant({ onlyIds: [r.id] });
}

const riskRow = (x) => x && ({ score: x.score, tier: x.tier, summary: x.summary, computedAt: x.computed_at, factors: x.factors?.all || [], top: x.factors?.top || [], overrides: x.factors?.overrides || [] });

async function bundle(r) {
  await ensureFresh(r);
  const [risk, hist, anoms, act] = await Promise.all([
    db.query('SELECT * FROM renewal_risk WHERE renewal_id = $1', [r.id]),
    db.query(`SELECT score, tier, recorded_on FROM renewal_risk_history WHERE renewal_id = $1 ORDER BY recorded_on DESC LIMIT 90`, [r.id]),
    db.query(`SELECT id, type, severity, title, details, recommendation, status, notes, detected_at, reviewed_at FROM renewal_anomalies WHERE renewal_id = $1 AND status <> 'auto_cleared' ORDER BY CASE severity WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END, detected_at DESC`, [r.id]),
    db.query(`SELECT id, action_type, title, reason, priority, owner_role, owner_user_id, owner_name, due_date, status, completed_at, completion_note, created_at FROM renewal_actions WHERE renewal_id = $1 ORDER BY CASE status WHEN 'pending' THEN 0 ELSE 1 END, created_at DESC LIMIT 15`, [r.id]),
  ]);
  const pending = act.rows.find(a => a.status === 'pending') || null;
  return { renewalId: r.id, risk: riskRow(risk.rows[0]), history: hist.rows.reverse(), anomalies: anoms.rows, nextAction: pending, actionHistory: act.rows.filter(a => a.status !== 'pending') };
}

router.get('/renewals/:id/intelligence', authenticateToken, anyRole, async (req, res) => {
  try { const r = await loadRenewal(req, res); if (!r) return; res.json(await bundle(r)); }
  catch (e) { console.error('[intel bundle]', e); res.status(500).json({ error: 'Could not load renewal intelligence.' }); }
});
router.get('/renewals/:id/risk', authenticateToken, anyRole, async (req, res) => {
  try { const r = await loadRenewal(req, res); if (!r) return; const b = await bundle(r); res.json(b.risk); }
  catch (e) { console.error('[intel risk]', e); res.status(500).json({ error: 'Could not load risk.' }); }
});
router.get('/renewals/:id/risk/history', authenticateToken, anyRole, async (req, res) => {
  try { const r = await loadRenewal(req, res); if (!r) return; const { rows } = await db.query('SELECT score, tier, recorded_on FROM renewal_risk_history WHERE renewal_id = $1 ORDER BY recorded_on', [r.id]); res.json(rows); }
  catch (e) { res.status(500).json({ error: 'Could not load risk history.' }); }
});
router.get('/renewals/:id/anomalies', authenticateToken, anyRole, async (req, res) => {
  try { const r = await loadRenewal(req, res); if (!r) return; const b = await bundle(r); res.json(b.anomalies); }
  catch (e) { res.status(500).json({ error: 'Could not load anomalies.' }); }
});
router.get('/renewals/:id/next-action', authenticateToken, anyRole, async (req, res) => {
  try { const r = await loadRenewal(req, res); if (!r) return; const b = await bundle(r); res.json({ nextAction: b.nextAction, history: b.actionHistory }); }
  catch (e) { res.status(500).json({ error: 'Could not load the next action.' }); }
});

// acknowledge / dismiss / reassign the pending action
router.put('/renewals/:id/next-action', authenticateToken, anyRole, async (req, res) => {
  try {
    const r = await loadRenewal(req, res); if (!r) return;
    const { rows } = await db.query(`SELECT * FROM renewal_actions WHERE renewal_id = $1 AND status = 'pending' ORDER BY id DESC LIMIT 1`, [r.id]);
    const a = rows[0]; if (!a) return res.status(404).json({ error: 'There is no pending action on this renewal.' });
    const { op, owner_user_id, due_date, note } = req.body || {};
    if (op === 'dismiss') {
      await db.query(`UPDATE renewal_actions SET status = 'dismissed', completed_at = NOW(), completed_by = $2, completion_note = $3, updated_at = NOW() WHERE id = $1`, [a.id, req.user.id, String(note || '').slice(0, 500) || null]);
      await db.query(`INSERT INTO renewal_history (renewal_id, action, new_data, performed_by) VALUES ($1, 'next_action_dismissed', $2, $3)`, [r.id, JSON.stringify({ action: a.title, note: note || null }), req.user.id]);
    } else if (op === 'reassign') {
      if (!isAdminLike(req.user)) return res.status(403).json({ error: 'Only admins can reassign actions.' });
      const { rows: u } = await db.query('SELECT id, full_name FROM users WHERE id = $1 AND is_active = true', [parseInt(owner_user_id, 10)]);
      if (!u[0]) return res.status(400).json({ error: 'Choose an active user.' });
      await db.query(`UPDATE renewal_actions SET owner_user_id = $2, owner_name = $3, assigned_manually = TRUE, due_date = COALESCE($4::date, due_date), updated_at = NOW() WHERE id = $1`, [a.id, u[0].id, u[0].full_name, due_date || null]);
    } else if (op === 'postpone') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(due_date || ''))) return res.status(400).json({ error: 'Give a new due date.' });
      await db.query(`UPDATE renewal_actions SET due_date = $2, updated_at = NOW() WHERE id = $1`, [a.id, due_date]);
    } else return res.status(400).json({ error: 'op must be dismiss, reassign or postpone.' });
    res.json(await bundle(r));
  } catch (e) { console.error('[intel next-action put]', e); res.status(500).json({ error: 'Could not update the action.' }); }
});

router.post('/renewals/:id/action-history', authenticateToken, anyRole, async (req, res) => {
  try {
    const r = await loadRenewal(req, res); if (!r) return;
    const { rows } = await db.query(`SELECT * FROM renewal_actions WHERE renewal_id = $1 AND status = 'pending' ORDER BY id DESC LIMIT 1`, [r.id]);
    const a = rows[0]; if (!a) return res.status(404).json({ error: 'There is no pending action on this renewal.' });
    const note = String(req.body?.note || '').slice(0, 500) || null;
    await db.query(`UPDATE renewal_actions SET status = 'done', completed_at = NOW(), completed_by = $2, completion_note = $3, updated_at = NOW() WHERE id = $1`, [a.id, req.user.id, note]);
    await db.query(`INSERT INTO renewal_history (renewal_id, action, new_data, performed_by) VALUES ($1, 'next_action_completed', $2, $3)`, [r.id, JSON.stringify({ action: a.title, note }), req.user.id]);
    await recomputeCurrentTenant({ onlyIds: [r.id] });   // the next recommendation appears straight away
    res.json(await bundle(r));
  } catch (e) { console.error('[intel action-history]', e); res.status(500).json({ error: 'Could not complete the action.' }); }
});

// ── lists + dashboard ──────────────────────────────────────────────────────────
router.get('/intel/risk-list', authenticateToken, anyRole, async (req, res) => {
  try {
    const sc = buildScopeClause(req.user, 1, 'r', req.tenant);
    const params = [...sc.params]; let where = `r.is_deleted = false AND k.tier <> 'closed'${sc.clause}`;
    if (req.query.tier && ['low', 'medium', 'high', 'critical'].includes(req.query.tier)) { params.push(req.query.tier); where += ` AND k.tier = $${params.length}`; }
    if (req.query.q) { params.push(`%${String(req.query.q).slice(0, 80)}%`); where += ` AND (r.client_name ILIKE $${params.length} OR r.service ILIKE $${params.length} OR r.unique_id ILIKE $${params.length})`; }
    const limit = Math.min(200, parseInt(req.query.limit, 10) || 50), offset = Math.max(0, parseInt(req.query.offset, 10) || 0);
    const { rows } = await db.query(
      `SELECT r.id, r.unique_id, r.client_name, r.service, r.renewal_date, r.value, r.owner, k.score, k.tier, k.summary, k.factors->'top' AS top, k.computed_at,
              (SELECT COUNT(*)::int FROM renewal_anomalies a WHERE a.renewal_id = r.id AND a.status IN ('open','needs_review')) AS open_anomalies,
              (SELECT title FROM renewal_actions a WHERE a.renewal_id = r.id AND a.status = 'pending' ORDER BY id DESC LIMIT 1) AS next_action
         FROM renewals r JOIN renewal_risk k ON k.renewal_id = r.id WHERE ${where} ORDER BY k.score DESC, r.renewal_date ASC LIMIT ${limit} OFFSET ${offset}`, params);
    const { rows: [c] } = await db.query(`SELECT COUNT(*)::int AS n FROM renewals r JOIN renewal_risk k ON k.renewal_id = r.id WHERE ${where}`, params);
    res.json({ total: c.n, rows });
  } catch (e) { console.error('[intel risk-list]', e); res.status(500).json({ error: 'Could not load the risk list.' }); }
});

router.get('/intel/summary', authenticateToken, anyRole, async (req, res) => {
  try {
    const sc = buildScopeClause(req.user, 1, 'r', req.tenant);
    const base = `FROM renewals r JOIN renewal_risk k ON k.renewal_id = r.id WHERE r.is_deleted = false AND k.tier <> 'closed'${sc.clause}`;
    const [tiers, anoms, acts, last] = await Promise.all([
      db.query(`SELECT k.tier, COUNT(*)::int AS n, COALESCE(SUM(r.value), 0)::float AS value ${base} GROUP BY k.tier`, sc.params),
      db.query(`SELECT a.severity, COUNT(*)::int AS n FROM renewal_anomalies a JOIN renewals r ON r.id = a.renewal_id WHERE r.is_deleted = false AND a.status IN ('open','needs_review')${sc.clause} GROUP BY a.severity`, sc.params),
      db.query(`SELECT COUNT(*) FILTER (WHERE a.due_date < CURRENT_DATE)::int AS overdue, COUNT(*) FILTER (WHERE a.due_date = CURRENT_DATE)::int AS today, COUNT(*)::int AS pending,
                       COUNT(*) FILTER (WHERE a.owner_user_id = $${sc.params.length + 1})::int AS mine FROM renewal_actions a JOIN renewals r ON r.id = a.renewal_id WHERE r.is_deleted = false AND a.status = 'pending'${sc.clause}`, [...sc.params, req.user.id]),
      db.query('SELECT MAX(computed_at) AS at FROM renewal_risk'),
    ]);
    res.json({ tiers: tiers.rows, anomalies: anoms.rows, actions: acts.rows[0], lastRun: last.rows[0]?.at || null });
  } catch (e) { console.error('[intel summary]', e); res.status(500).json({ error: 'Could not load the summary.' }); }
});

router.post('/risk/recalculate-all', authenticateToken, admins, async (req, res) => {
  try { res.json(await recomputeCurrentTenant()); }
  catch (e) { console.error('[intel recalc]', e); res.status(500).json({ error: 'Recalculation failed.' }); }
});

// ── anomalies ──────────────────────────────────────────────────────────────────
const anomalyList = async (req, res, type = null) => {
  try {
    const sc = buildScopeClause(req.user, 1, 'r', req.tenant);
    const params = [...sc.params]; let where = `r.is_deleted = false${sc.clause}`;
    const add = (sql, v) => { params.push(v); where += ` AND ${sql.replace('?', `$${params.length}`)}`; };
    if (type) add('a.type = ?', type);
    if (req.query.severity && ['critical', 'high', 'medium', 'low'].includes(req.query.severity)) add('a.severity = ?', req.query.severity);
    const st = req.query.status || 'active';
    if (st === 'active') where += ` AND a.status IN ('open','needs_review')`; else if (st !== 'all') add('a.status = ?', st);
    const limit = Math.min(200, parseInt(req.query.limit, 10) || 50), offset = Math.max(0, parseInt(req.query.offset, 10) || 0);
    const { rows } = await db.query(
      `SELECT a.id, a.renewal_id, a.type, a.severity, a.title, a.details, a.recommendation, a.status, a.notes, a.detected_at, a.reviewed_at, r.unique_id, r.client_name, r.service, r.value
         FROM renewal_anomalies a JOIN renewals r ON r.id = a.renewal_id WHERE ${where}
        ORDER BY CASE a.severity WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END, a.detected_at DESC LIMIT ${limit} OFFSET ${offset}`, params);
    const { rows: [c] } = await db.query(`SELECT COUNT(*)::int AS n FROM renewal_anomalies a JOIN renewals r ON r.id = a.renewal_id WHERE ${where}`, params);
    res.json({ total: c.n, rows, types: ANOMALY_TYPES });
  } catch (e) { console.error('[intel anomalies]', e); res.status(500).json({ error: 'Could not load anomalies.' }); }
};
router.get('/anomalies', authenticateToken, anyRole, (req, res) => anomalyList(req, res));
router.get('/anomalies/:type', authenticateToken, anyRole, (req, res) => {
  if (!ANOMALY_TYPES[req.params.type]) return res.status(404).json({ error: 'Unknown anomaly type.' });
  anomalyList(req, res, req.params.type);
});

router.put('/anomalies/:id/status', authenticateToken, anyRole, async (req, res) => {
  try {
    const { status, notes } = req.body || {};
    if (!['approved', 'action_taken', 'needs_review', 'open'].includes(status)) return res.status(400).json({ error: 'Invalid status.' });
    const { rows } = await db.query('SELECT a.*, r.owner, r.sales_email, r.department_id, r.tenant_id, r.unique_id, r.client_name FROM renewal_anomalies a JOIN renewals r ON r.id = a.renewal_id WHERE a.id = $1', [parseInt(req.params.id, 10)]);
    const a = rows[0]; if (!a) return res.status(404).json({ error: 'Anomaly not found.' });
    if (!assertRecordVisible(a, req.user, res, req.tenant)) return;
    if (a.severity === 'critical' && status === 'approved' && !isAdminLike(req.user)) return res.status(403).json({ error: 'A critical anomaly can only be approved by an admin.' });
    await db.query(`UPDATE renewal_anomalies SET status = $2, notes = COALESCE($3, notes), reviewed_by = $4, reviewed_at = NOW() WHERE id = $1`, [a.id, status, notes ? String(notes).slice(0, 1000) : null, req.user.id]);
    await db.query(`INSERT INTO activity_logs (user_id, action, entity_type, entity_id, details, tenant_id) VALUES ($1, 'anomaly_reviewed', 'renewal', $2, $3, $4)`, [req.user.id, a.unique_id, `${a.type} on ${a.client_name} marked "${status}"${notes ? `: ${String(notes).slice(0, 200)}` : ''}`, tenantOf(req)]);
    await db.query(`INSERT INTO renewal_history (renewal_id, action, new_data, performed_by) VALUES ($1, 'anomaly_reviewed', $2, $3)`, [a.renewal_id, JSON.stringify({ type: a.type, status, notes: notes || null }), req.user.id]);
    res.json({ ok: true, id: a.id, status });
  } catch (e) { console.error('[intel anomaly status]', e); res.status(500).json({ error: 'Could not update the anomaly.' }); }
});

// ── configuration ──────────────────────────────────────────────────────────────
const saveConfig = async (req, res, part) => {
  try {
    const cur = await loadConfig();
    const body = req.body || {};
    const industry = INDUSTRIES[body.industry] ? body.industry : cur.industry;
    let risk = cur.risk, anomaly = cur.anomaly;
    if (body.industry && body.industry !== cur.industry && body.applyTemplate !== false) {
      const tpl = INDUSTRIES[industry];
      risk = { ...risk, weights: { ...tpl.weights } }; anomaly = { ...anomaly, marginBaselinePct: tpl.marginBaseline };
    }
    if (part === 'risk') risk = { weights: { ...risk.weights, ...(body.weights || {}) }, thresholds: { ...risk.thresholds, ...(body.thresholds || {}) }, params: { ...risk.params, ...(body.params || {}) } };
    if (part === 'anomaly') anomaly = { ...anomaly, ...body, enabled: { ...anomaly.enabled, ...(body.enabled || {}) } };
    const clean = resolveConfig({ industry, risk, anomaly });
    await db.query(
      `INSERT INTO intel_config (tenant_id, industry, risk, anomaly, updated_by, updated_at) VALUES ($1, $2, $3, $4, $5, NOW())
       ON CONFLICT (tenant_id) DO UPDATE SET industry = EXCLUDED.industry, risk = EXCLUDED.risk, anomaly = EXCLUDED.anomaly, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
      [tenantOf(req), clean.industry, JSON.stringify(clean.risk), JSON.stringify(clean.anomaly), req.user.id]);
    await db.query(`INSERT INTO activity_logs (user_id, action, entity_type, entity_id, details, tenant_id) VALUES ($1, 'intel_config_update', 'settings', $2, $3, $4)`, [req.user.id, part, `Updated ${part} settings (industry: ${clean.industry}).`, tenantOf(req)]);
    res.json({ ...clean, industries: Object.fromEntries(Object.entries(INDUSTRIES).map(([k, v]) => [k, v.label])) });
  } catch (e) { console.error('[intel config]', e); res.status(500).json({ error: 'Could not save the settings.' }); }
};
const getConfig = async (req, res) => {
  const c = await loadConfig();
  res.json({ ...c, industries: Object.fromEntries(Object.entries(INDUSTRIES).map(([k, v]) => [k, { label: v.label, weights: v.weights, marginBaseline: v.marginBaseline }])), anomalyTypes: ANOMALY_TYPES, ownerRoles: OWNER_ROLES });
};
router.get('/risk-config', authenticateToken, anyRole, getConfig);
router.put('/risk-config', authenticateToken, adminOnly, (req, res) => saveConfig(req, res, 'risk'));
router.get('/anomaly-config', authenticateToken, anyRole, getConfig);
router.put('/anomaly-config', authenticateToken, adminOnly, (req, res) => saveConfig(req, res, 'anomaly'));

// ── actions ────────────────────────────────────────────────────────────────────
router.get('/actions', authenticateToken, anyRole, async (req, res) => {
  try {
    const sc = buildScopeClause(req.user, 1, 'r', req.tenant);
    const params = [...sc.params]; let where = `r.is_deleted = false AND a.status = 'pending'${sc.clause}`;
    if (req.query.scope !== 'team' || !isAdminLike(req.user)) { params.push(req.user.id); where += ` AND a.owner_user_id = $${params.length}`; }
    if (req.query.priority && ['critical', 'high', 'medium', 'normal'].includes(req.query.priority)) { params.push(req.query.priority); where += ` AND a.priority = $${params.length}`; }
    if (req.query.due === 'overdue') where += ' AND a.due_date < CURRENT_DATE'; else if (req.query.due === 'today') where += ' AND a.due_date <= CURRENT_DATE';
    const limit = Math.min(200, parseInt(req.query.limit, 10) || 100);
    const { rows } = await db.query(
      `SELECT a.id, a.renewal_id, a.action_type, a.title, a.reason, a.priority, a.owner_role, a.owner_user_id, a.owner_name, a.due_date, a.assigned_manually, r.unique_id, r.client_name, r.service, r.value, r.renewal_date, k.score AS risk_score, k.tier AS risk_tier
         FROM renewal_actions a JOIN renewals r ON r.id = a.renewal_id LEFT JOIN renewal_risk k ON k.renewal_id = r.id WHERE ${where}
        ORDER BY a.due_date ASC NULLS LAST, CASE a.priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END LIMIT ${limit}`, params);
    res.json({ total: rows.length, rows });
  } catch (e) { console.error('[intel actions]', e); res.status(500).json({ error: 'Could not load actions.' }); }
});

router.post('/actions/assign', authenticateToken, admins, async (req, res) => {
  try {
    const { action_id, owner_user_id, due_date } = req.body || {};
    const { rows } = await db.query('SELECT a.*, r.department_id, r.owner, r.sales_email, r.tenant_id FROM renewal_actions a JOIN renewals r ON r.id = a.renewal_id WHERE a.id = $1 AND a.status = \'pending\'', [parseInt(action_id, 10)]);
    const a = rows[0]; if (!a) return res.status(404).json({ error: 'Action not found.' });
    if (!assertRecordVisible(a, req.user, res, req.tenant)) return;
    const { rows: u } = await db.query('SELECT id, full_name, department_id FROM users WHERE id = $1 AND is_active = true', [parseInt(owner_user_id, 10)]);
    if (!u[0]) return res.status(400).json({ error: 'Choose an active user.' });
    await db.query(`UPDATE renewal_actions SET owner_user_id = $2, owner_name = $3, assigned_manually = TRUE, due_date = COALESCE($4::date, due_date), updated_at = NOW() WHERE id = $1`, [a.id, u[0].id, u[0].full_name, /^\d{4}-\d{2}-\d{2}$/.test(String(due_date || '')) ? due_date : null]);
    await db.query(`INSERT INTO notifications (user_id, title, message, type, link) VALUES ($1, $2, $3, 'info', $4)`, [u[0].id, `Action assigned: ${a.title}`, `${req.user.fullName || 'An admin'} assigned you this action.`, `/renewals/${a.renewal_id}`]);
    res.json({ ok: true });
  } catch (e) { console.error('[intel assign]', e); res.status(500).json({ error: 'Could not assign the action.' }); }
});

router.get('/intel/assignees', authenticateToken, admins, async (req, res) => {
  const params = []; let where = 'is_active = true AND role IN (\'super_admin\',\'dept_admin\',\'user\')';
  if (req.user.role === 'dept_admin') { params.push(req.user.departmentId); where += ` AND department_id = $1`; }
  const { rows } = await db.query(`SELECT id, full_name, role FROM users WHERE ${where} ORDER BY full_name`, params);
  res.json(rows);
});

// ── Trained Predictive Model & Dynamic Pricing ────────────────────────────────
router.get('/renewals/:id/pricing-recommendation', authenticateToken, anyRole, async (req, res) => {
  try {
    const r = await loadRenewal(req, res);
    if (!r) return;
    const b = await bundle(r);
    const recommendation = calculatePricingRecommendation(r, b.risk, {});
    const tenantId = tenantOf(req);
    await savePricingRecommendation(tenantId, recommendation);
    res.json(recommendation);
  } catch (e) {
    console.error('[intel pricing-recommendation]', e);
    res.status(500).json({ error: 'Could not calculate dynamic pricing recommendation.' });
  }
});

router.post('/intel/train-model', authenticateToken, admins, async (req, res) => {
  try {
    const tenantId = tenantOf(req);
    const result = await trainAndSaveTenantModel(tenantId);
    res.json({ success: true, model: result });
  } catch (e) {
    console.error('[intel train-model]', e);
    res.status(500).json({ error: 'Could not train predictive churn model.' });
  }
});

router.get('/intel/model-status', authenticateToken, anyRole, async (req, res) => {
  try {
    const tenantId = tenantOf(req);
    const model = await getActiveTenantModel(tenantId);
    res.json(model);
  } catch (e) {
    console.error('[intel model-status]', e);
    res.status(500).json({ error: 'Could not load model status.' });
  }
});

// ── executive summary ──────────────────────────────────────────────────────────
const execRole = requireRole('super_admin', 'dept_admin', 'ceo');
router.get('/intel/executive-summary', authenticateToken, execRole, async (req, res) => {
  try { const days = [7, 30, 90].includes(parseInt(req.query.days, 10)) ? parseInt(req.query.days, 10) : 30; res.json(await buildExecutiveSummary(req.user, req.tenant, { days })); }
  catch (e) { console.error('[intel exec]', e); res.status(500).json({ error: 'Could not build the summary.' }); }
});
router.put('/intel/executive-summary/targets', authenticateToken, adminOnly, async (req, res) => {
  try {
    const clean = {};
    for (const k of Object.keys(DEFAULT_TARGETS)) { const n = Number(req.body?.[k]); if (req.body?.[k] !== undefined) { if (!Number.isFinite(n) || n < 0 || n > 100) return res.status(400).json({ error: `${k} must be a percentage between 0 and 100.` }); clean[k] = n; } }
    const cur = await loadTargets();
    await db.query(`INSERT INTO tenant_config (tenant_id, features, seeded) VALUES ($1, $2, FALSE) ON CONFLICT (tenant_id) DO UPDATE SET features = COALESCE(tenant_config.features, '{}'::jsonb) || $2::jsonb, updated_at = NOW()`, [tenantOf(req), JSON.stringify({ kpiTargets: { ...cur, ...clean } })]);
    res.json(await loadTargets());
  } catch (e) { console.error('[intel targets]', e); res.status(500).json({ error: 'Could not save the targets.' }); }
});
router.post('/intel/executive-summary/send', authenticateToken, adminOnly, async (req, res) => {
  try {
    const s = await buildExecutiveSummary(req.user, req.tenant, { days: 7 });
    const { rows: admins } = await db.query(`SELECT id FROM users WHERE is_active AND role IN ('super_admin','dept_admin')`);
    res.json(await notify('weekly_summary', { userIds: admins.map(a => a.id), link: '/intelligence?tab=executive', vars: { headline: s.headline, html: summaryHtml(s) } }));
  } catch (e) { console.error('[intel exec send]', e); res.status(500).json({ error: 'Could not send the summary.' }); }
});

export default router;
