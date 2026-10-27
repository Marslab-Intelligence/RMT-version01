import { Router } from 'express';
import db from '../db.js';
import { authenticateToken, requireRole } from '../middleware/auth.js';
import { startSession, saveStep, status, complete, checklist } from '../services/domain/onboarding.js';
import { scheduleRecompute } from '../services/renewalIntel/service.js';
import { getTenantId } from '../context/tenantContext.js';

const router = Router();
const owner = requireRole('super_admin');
const wrap = (fn) => async (req, res) => { try { await fn(req, res); } catch (e) { if (e.status) return res.status(e.status).json({ error: e.message, ...(e.errors ? { errors: e.errors } : {}) }); console.error('[onboarding]', e); res.status(500).json({ error: 'Something went wrong.' }); } };

router.post('/start', authenticateToken, owner, wrap(async (req, res) => { const s = await startSession(req.user.id); res.status(201).json(await status(s.id)); }));
router.get('/current', authenticateToken, requireRole('super_admin', 'dept_admin'), wrap(async (req, res) => {
  const { rows } = await db.query(`SELECT id FROM onboarding_sessions ORDER BY (status = 'active') DESC, started_at DESC LIMIT 1`);
  const items = await checklist();
  res.json({ session: rows[0] ? await status(rows[0].id) : null, checklist: items, progress: { done: items.filter(i => i.done).length, total: items.length } });
}));
router.put('/:id/step', authenticateToken, owner, wrap(async (req, res) => { await saveStep(req.params.id, req.body?.step, req.body?.data); res.json(await status(req.params.id)); }));
router.get('/:id/status', authenticateToken, requireRole('super_admin', 'dept_admin'), wrap(async (req, res) => res.json(await status(req.params.id))));
router.post('/:id/complete', authenticateToken, owner, wrap(async (req, res) => {
  // the confirmation is part of the final step's answers
  if (req.body?.confirmed === true) await saveStep(req.params.id, 6, { confirmed: true });
  const out = await complete(req.params.id, req.user.id);
  scheduleRecompute(getTenantId() || req.user.tenantId, 500);
  res.json(out);
}));
router.post('/:id/abandon', authenticateToken, owner, wrap(async (req, res) => { await db.query(`UPDATE onboarding_sessions SET status = 'abandoned', updated_at = NOW() WHERE id = $1 AND status = 'active'`, [req.params.id]); res.json({ ok: true }); }));

export default router;
