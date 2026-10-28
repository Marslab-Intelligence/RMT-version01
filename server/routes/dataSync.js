import { Router } from 'express';
import db from '../db.js';
import { authenticateToken, requireRole } from '../middleware/auth.js';
import { ELEMENTS, FIXED_ELEMENTS, OWNER_SYSTEMS, DIRECTIONS, CONFLICT_RULES, getOwnership, setOwnership, applyExternal, resolveConflict, getFreshness } from '../services/domain/sor.js';
import { ensureSeeded } from '../services/domain/service.js';

const router = Router();
const admins = requireRole('super_admin', 'dept_admin');
const owner = requireRole('super_admin');
const wrap = (fn) => async (req, res) => { try { await fn(req, res); } catch (e) { if (e.status) return res.status(e.status).json({ error: e.message }); console.error('[data-sync]', e); res.status(500).json({ error: 'Something went wrong.' }); } };
const audit = (req, what) => db.query(`INSERT INTO activity_logs (user_id, action, entity_type, entity_id, details, tenant_id) VALUES ($1,'data_ownership','settings',$2,$3,$4)`, [req.user.id, what, `${req.user.fullName || 'Admin'} changed data ownership: ${what}`, req.user.tenantId]).catch(() => {});

router.get('/', authenticateToken, admins, wrap(async (req, res) => { await ensureSeeded(); res.json({ elements: await getOwnership(), fixed: FIXED_ELEMENTS, ownerSystems: OWNER_SYSTEMS, directions: DIRECTIONS, conflictRules: CONFLICT_RULES }); }));
router.get('/status', authenticateToken, admins, wrap(async (req, res) => {
  const [fresh, pending, counts] = await Promise.all([getFreshness(), db.query(`SELECT COUNT(*)::int n FROM sync_conflicts WHERE status = 'pending'`), db.query(`SELECT action, COUNT(*)::int n FROM sync_audit WHERE at > NOW() - INTERVAL '24 hours' GROUP BY action`)]);
  res.json({ sources: fresh, pendingConflicts: pending.rows[0].n, last24h: Object.fromEntries(counts.rows.map(r => [r.action, r.n])) });
}));
router.get('/conflicts', authenticateToken, admins, wrap(async (req, res) => {
  const { rows } = await db.query(`SELECT c.*, r.client_name, r.id AS renewal_id FROM sync_conflicts c LEFT JOIN renewals r ON r.unique_id = c.unique_id WHERE c.status = 'pending' ORDER BY c.created_at DESC LIMIT 200`);
  res.json(rows.map(c => ({ ...c, label: ELEMENTS[c.element]?.label || c.element })));
}));
router.post('/conflicts/:id/resolve', authenticateToken, admins, wrap(async (req, res) => res.json(await resolveConflict(parseInt(req.params.id, 10), req.body?.use === 'external', req.user.id))));
router.get('/audit', authenticateToken, admins, wrap(async (req, res) => {
  const limit = Math.min(500, parseInt(req.query.limit, 10) || 100);
  const params = [limit]; let where = 'TRUE';
  if (req.query.action) { params.push(req.query.action); where += ` AND action = $${params.length}`; }
  if (req.query.source) { params.push(req.query.source); where += ` AND source = $${params.length}`; }
  const { rows } = await db.query(`SELECT id, source, unique_id, element, action, old_value, new_value, reason, at FROM sync_audit WHERE ${where} ORDER BY id DESC LIMIT $1`, params);
  res.json(rows);
}));
router.post('/test', authenticateToken, admins, wrap(async (req, res) => {
  const { source, unique_id, changes } = req.body || {};
  if (!OWNER_SYSTEMS.includes(source)) return res.status(400).json({ error: 'Choose a source system.' });
  if (!unique_id || typeof changes !== 'object' || !changes) return res.status(400).json({ error: 'Give a renewal ID and the changes to try.' });
  res.json(await applyExternal({ source, uniqueId: String(unique_id), changes, dryRun: true }));
}));
router.get('/export', authenticateToken, admins, wrap(async (req, res) => { res.setHeader('Content-Disposition', 'attachment; filename="rmt-data-ownership.json"'); res.json({ version: 1, exportedAt: new Date().toISOString(), elements: (await getOwnership()).map(({ element, owner_system, direction, conflict_rule }) => ({ element, owner_system, direction, conflict_rule })) }); }));
router.post('/import', authenticateToken, owner, wrap(async (req, res) => {
  const list = req.body?.elements; if (!Array.isArray(list)) return res.status(400).json({ error: 'The file has no “elements” list.' });
  let applied = 0; const errors = [];
  for (const e of list) { try { await setOwnership(e.element, { owner_system: e.owner_system, direction: e.direction, conflict_rule: e.conflict_rule }, req.user.id); applied++; } catch (err) { errors.push(`${e.element}: ${err.message}`); } }
  await audit(req, `imported ${applied} rules`);
  res.json({ applied, errors });
}));
router.put('/:field', authenticateToken, owner, wrap(async (req, res) => { await ensureSeeded(); const out = await setOwnership(req.params.field, req.body || {}, req.user.id); await audit(req, `${req.params.field} → ${out.owner_system}/${out.direction}/${out.conflict_rule}`); res.json(out); }));

export default router;
