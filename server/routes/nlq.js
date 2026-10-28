import { Router } from 'express';
import db from '../db.js';
import { authenticateToken, requireRole } from '../middleware/auth.js';
import { ask, INTENTS, submitAssistantFeedback, getAssistantLearningStats } from '../services/nlq/engine.js';

const router = Router();
// Everyone who can see renewals may ask; the answers are scoped to what they can see.
router.post('/ask', authenticateToken, requireRole('super_admin', 'dept_admin', 'user', 'ceo'), async (req, res) => {
  try {
    const question = String(req.body?.question || '');
    if (question.length > 500) return res.status(400).json({ error: 'Please keep the question under 500 characters.' });
    const ctx = req.body?.context && typeof req.body.context === 'object' ? { client: req.body.context.client && Number.isInteger(req.body.context.client.id) ? { id: req.body.context.client.id, name: String(req.body.context.client.name || '').slice(0, 120) } : undefined } : {};
    const r = await ask(question, req.user, req.tenant, ctx);
    await db.query(`INSERT INTO activity_logs (user_id, action, entity_type, entity_id, details, tenant_id) VALUES ($1,'nl_query','assistant',$2,$3,$4)`, [req.user.id, r.intent || 'none', `Asked: “${question.slice(0, 160)}” → ${r.intent || 'no match'}`, req.user.tenantId]).catch(() => {});
    res.json(r);
  } catch (e) { console.error('[nlq ask]', e); res.status(500).json({ error: 'Could not answer that.' }); }
});

router.post('/feedback', authenticateToken, async (req, res) => {
  try {
    const { question, isPositive } = req.body || {};
    if (!question) return res.status(400).json({ error: 'Question is required for feedback.' });
    const updated = await submitAssistantFeedback(req.user.tenantId, question, Boolean(isPositive));
    res.json({ success: true, updated });
  } catch (e) {
    console.error('[nlq feedback]', e);
    res.status(500).json({ error: 'Failed to record feedback.' });
  }
});

router.get('/learning', authenticateToken, async (req, res) => {
  try {
    const stats = await getAssistantLearningStats(req.user.tenantId);
    res.json(stats);
  } catch (e) {
    console.error('[nlq learning stats]', e);
    res.status(500).json({ error: 'Failed to fetch learning stats.' });
  }
});

router.get('/capabilities', authenticateToken, (req, res) => res.json({ intents: INTENTS.map(i => i.key) }));
export default router;

