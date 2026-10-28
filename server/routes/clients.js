import { Router } from 'express';
import db from '../db.js';
import { authenticateToken, requireRole } from '../middleware/auth.js';
import { buildScopeClause, isRecordVisibleToUser } from '../utils/scope.js';
import { linkClients } from '../services/renewalIntel/service.js';
import { normName } from '../services/smartImport/normalize.js';

const router = Router();
const anyRole = requireRole('super_admin', 'dept_admin', 'user');
const admins = requireRole('super_admin', 'dept_admin');
const wrap = (fn) => async (req, res) => { try { await fn(req, res); } catch (e) { if (e.status) return res.status(e.status).json({ error: e.message }); console.error('[clients]', e); res.status(500).json({ error: 'Something went wrong.' }); } };

// The customer master is only ever shown through the renewals a user may see, so a client with no visible renewal is invisible.
router.get('/', authenticateToken, anyRole, wrap(async (req, res) => {
  await linkClients();
  const sc = buildScopeClause(req.user, 1, 'r', req.tenant);
  const params = [...sc.params]; let having = '';
  let where = `r.is_deleted = false AND r.client_id IS NOT NULL${sc.clause}`;
  if (req.query.q) { params.push(`%${String(req.query.q).slice(0, 80)}%`); where += ` AND c.name ILIKE $${params.length}`; }
  const limit = Math.min(200, parseInt(req.query.limit, 10) || 50), offset = Math.max(0, parseInt(req.query.offset, 10) || 0);
  const order = { value: 'total_value DESC', renewals: 'renewals DESC', risk: 'max_risk DESC NULLS LAST', name: 'c.name' }[req.query.sort] || 'total_value DESC';
  const { rows } = await db.query(
    `SELECT c.id, c.name, c.email, c.phone, c.account_owner, c.external_ids, COUNT(r.id)::int AS renewals, COALESCE(SUM(r.value),0)::float AS total_value,
            COUNT(*) FILTER (WHERE r.renewal_confirmation NOT IN ('renewed','lost','cancelled','service_discontinued'))::int AS open_renewals,
            MAX(k.score) AS max_risk, MIN(r.renewal_date) FILTER (WHERE r.renewal_date >= CURRENT_DATE AND r.renewal_confirmation NOT IN ('renewed','lost','cancelled','service_discontinued')) AS next_renewal
       FROM clients c JOIN renewals r ON r.client_id = c.id LEFT JOIN renewal_risk k ON k.renewal_id = r.id AND k.tier <> 'closed'
      WHERE ${where} GROUP BY c.id ${having} ORDER BY ${order} LIMIT ${limit} OFFSET ${offset}`, params);
  const { rows: [t] } = await db.query(`SELECT COUNT(DISTINCT c.id)::int n FROM clients c JOIN renewals r ON r.client_id = c.id WHERE ${where}`, params);
  res.json({ total: t.n, rows });
}));

router.get('/:id', authenticateToken, anyRole, wrap(async (req, res) => {
  const id = parseInt(req.params.id, 10); if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid client id.' });
  const sc = buildScopeClause(req.user, 2, 'r', req.tenant);
  const { rows: renewals } = await db.query(`SELECT r.id, r.unique_id, r.service, r.renewal_date, r.value, r.status, r.renewal_confirmation, r.owner, k.score AS risk_score, k.tier AS risk_tier FROM renewals r LEFT JOIN renewal_risk k ON k.renewal_id = r.id WHERE r.client_id = $1 AND r.is_deleted = false${sc.clause} ORDER BY r.renewal_date DESC`, [id, ...sc.params]);
  if (!renewals.length) return res.status(404).json({ error: 'Client not found.' });
  const { rows: [c] } = await db.query('SELECT id, name, email, phone, address, industry, account_owner, external_ids, created_at FROM clients WHERE id = $1', [id]);
  const { rows: links } = await db.query(`SELECT l.external_id, k.name AS connector, k.kind FROM external_links l JOIN integration_connectors k ON k.id = l.connector_id WHERE l.unique_id = ANY($1)`, [renewals.map(r => r.unique_id)]);
  const total = renewals.reduce((a, r) => a + Number(r.value || 0), 0);
  res.json({ client: c, renewals, links, stats: { renewals: renewals.length, totalValue: total, renewed: renewals.filter(r => r.renewal_confirmation === 'renewed').length, lost: renewals.filter(r => ['lost', 'cancelled'].includes(r.renewal_confirmation)).length } });
}));

router.put('/:id', authenticateToken, admins, wrap(async (req, res) => {
  const b = req.body || {}; const id = parseInt(req.params.id, 10);
  const sets = [], vals = [];
  for (const [k, max] of [['email', 255], ['phone', 50], ['address', 1000], ['industry', 120], ['account_owner', 255]]) if (b[k] !== undefined) { vals.push(String(b[k]).trim().slice(0, max) || null); sets.push(`${k} = $${vals.length}`); }
  if (b.name !== undefined) { const n = String(b.name).trim().slice(0, 255); if (!n) return res.status(400).json({ error: 'A name is required.' }); vals.push(n); sets.push(`name = $${vals.length}`); }
  if (!sets.length) return res.status(400).json({ error: 'Nothing to update.' });
  vals.push(id);
  const r = await db.query(`UPDATE clients SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $${vals.length}`, vals);
  if (!r.rowCount) return res.status(404).json({ error: 'Client not found.' });
  res.json({ ok: true });
}));

// merge duplicates: all renewals of `from` move to `into` (super admin)
router.post('/merge', authenticateToken, requireRole('super_admin'), wrap(async (req, res) => {
  const from = parseInt(req.body?.from, 10), into = parseInt(req.body?.into, 10);
  if (!from || !into || from === into) return res.status(400).json({ error: 'Choose two different clients.' });
  const { rows } = await db.query('SELECT id, normalized_name FROM clients WHERE id = ANY($1)', [[from, into]]); if (rows.length !== 2) return res.status(404).json({ error: 'Client not found.' });
  const moved = await db.query('UPDATE renewals SET client_id = $2 WHERE client_id = $1', [from, into]);
  const fromKey = rows.find(r => r.id === from).normalized_name;
  await db.query("UPDATE clients SET external_ids = jsonb_set(COALESCE(external_ids, '{}'::jsonb), '{aliases}', COALESCE(external_ids->'aliases', '[]'::jsonb) || to_jsonb($2::text)) WHERE id = $1", [into, fromKey]);
  await db.query('DELETE FROM clients WHERE id = $1', [from]);
  await db.query(`INSERT INTO activity_logs (user_id, action, entity_type, entity_id, details, tenant_id) VALUES ($1,'client_merge','client',$2,$3,$4)`, [req.user.id, String(into), `Merged client #${from} into #${into} (${moved.rowCount} renewals).`, req.user.tenantId]).catch(() => {});
  res.json({ moved: moved.rowCount });
}));

export default router;
