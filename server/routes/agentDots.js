import { Router } from 'express';
import db from '../db.js';
import { authenticateToken, requireRole } from '../middleware/auth.js';
import { isRecordVisibleToUser, isAdminLike } from '../utils/scope.js';
import { TOOLS, listToolsForRole, assertToolScope, ToolInputError, ToolScopeError } from '../agent/tools/registry.js';
import { plan, GOALS } from '../agent/cognitive/planner.js';
import { createDot, setDotStatus, parseGoalText } from '../agent/dotEngine.js';

const router = Router();
const anyRole = requireRole('super_admin', 'dept_admin', 'user');
const wrap = (fn) => async (req, res) => {
  try { await fn(req, res); }
  catch (e) {
    if (e instanceof ToolInputError) return res.status(400).json({ error: e.message });
    if (e instanceof ToolScopeError) return res.status(403).json({ error: e.message });
    if (e.status) return res.status(e.status).json({ error: e.message });
    console.error('[agent-dots]', e); res.status(500).json({ error: 'Something went wrong.' });
  }
};
const ctxFor = (req) => ({ user: req.user, tenant: req.tenant, db });

// ── tool catalogue + one-shot planning (for the chat drawer's "do this" requests) ───────────────────────
router.get('/tools', authenticateToken, anyRole, (req, res) => res.json(listToolsForRole(req.user.role)));

router.post('/plan', authenticateToken, anyRole, wrap(async (req, res) => {
  const goalName = String(req.body?.goal || '');
  const goalFn = GOALS[goalName];
  if (!goalFn) return res.status(400).json({ error: `Unknown goal. Known: ${Object.keys(GOALS).join(', ')}.` });
  const renewalId = parseInt(req.body?.renewalId, 10);
  const steps = plan({ renewalLoaded: false }, goalFn, { toolArgsFor: () => (renewalId ? { id: renewalId } : {}), maxSteps: 6 });
  if (!steps) return res.json({ found: false, steps: [] });
  res.json({ found: true, steps: steps.map((s) => ({ tool: s.tool, risk: s.risk })) });
}));

// executes one tool directly — read tools run immediately; write/external tools return a pending step
// that needs /steps/:id/approve, never executed inline.
router.post('/run', authenticateToken, anyRole, wrap(async (req, res) => {
  const name = String(req.body?.tool || '');
  const tool = TOOLS[name];
  if (!tool) return res.status(400).json({ error: `Unknown tool "${name}".` });
  const args = req.body?.args || {};
  if (tool.risk === 'read') {
    const result = await tool.run(args, ctxFor(req));
    await db.query(`INSERT INTO agent_traces (tenant_id, user_id, turn_summary, tools_used) VALUES ($1,$2,$3,$4)`,
      [req.user.tenantId, req.user.id, `Ran ${name}`, JSON.stringify([{ tool: name }])]).catch(() => {});
    return res.json({ executed: true, result });
  }
  await assertToolScope(name, args, ctxFor(req));
  const { rows: [dotStep] } = await db.query(
    `INSERT INTO agent_dot_steps (tenant_id, dot_id, step_index, tool, args, risk, status, explanation) VALUES ($1, NULL, 0, $2, $3, $4, 'pending', $5) RETURNING *`,
    [req.user.tenantId, name, JSON.stringify(args), tool.risk, req.body?.explanation || `Requested via chat: ${name}`]);
  res.json({ executed: false, pendingStep: dotStep });
}));

// ── approval + undo (§0.5 / §0.8, both specs) ───────────────────────────────────────────────────────────
async function loadStepForUser(id, req) {
  const { rows: [step] } = await db.query('SELECT * FROM agent_dot_steps WHERE id = $1 AND tenant_id = $2', [id, req.user.tenantId]);
  if (!step) throw Object.assign(new Error('Step not found.'), { status: 404 });
  if (step.status !== 'pending') throw Object.assign(new Error('This step was already decided.'), { status: 409 });
  return step;
}

router.get('/steps', authenticateToken, anyRole, wrap(async (req, res) => {
  const mine = req.query.scope !== 'team' || !isAdminLike(req.user.role);
  const params = [req.user.tenantId]; let where = `tenant_id = $1 AND status = 'pending'`;
  const { rows } = await db.query(`SELECT * FROM agent_dot_steps WHERE ${where} ORDER BY requested_at DESC LIMIT 50`, params);
  res.json(rows);
}));

router.post('/steps/:id/approve', authenticateToken, anyRole, wrap(async (req, res) => {
  const step = await loadStepForUser(parseInt(req.params.id, 10), req);
  const tool = TOOLS[step.tool];
  if (!tool) return res.status(400).json({ error: 'That tool no longer exists.' });
  if (tool.risk === 'external_send' && !isAdminLike(req.user.role)) return res.status(403).json({ error: 'Only an admin can approve sending something to a client.' });
  // A draft already generated at queue time is what the approver reviewed, so keep it instead of regenerating a different one.
  const result = (step.tool === 'draft_client_email' && step.result?.preview && step.result?.draft) ? { ...step.result, preview: undefined } : await tool.run(step.args, ctxFor(req));
  await db.query(`UPDATE agent_dot_steps SET status = 'done', result = $2, decided_by = $3, decided_at = NOW() WHERE id = $1`, [step.id, JSON.stringify(result), req.user.id]);
  if (result?.entityTable && result.ok) {
    await db.query(`INSERT INTO agent_write_log (tenant_id, dot_id, step_id, user_id, tool, entity_table, entity_id, before_data, after_data) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [req.user.tenantId, step.dot_id, step.id, req.user.id, step.tool, result.entityTable, String(result.entityId), JSON.stringify(result.before), JSON.stringify(result.after)]);
  }
  res.json({ ok: true, result });
}));

router.post('/steps/:id/reject', authenticateToken, anyRole, wrap(async (req, res) => {
  const step = await loadStepForUser(parseInt(req.params.id, 10), req);
  await db.query(`UPDATE agent_dot_steps SET status = 'rejected', decided_by = $2, decided_at = NOW() WHERE id = $1`, [step.id, req.user.id]);
  res.json({ ok: true });
}));

router.post('/writes/:id/undo', authenticateToken, anyRole, wrap(async (req, res) => {
  const { rows: [w] } = await db.query('SELECT * FROM agent_write_log WHERE id = $1 AND tenant_id = $2', [parseInt(req.params.id, 10), req.user.tenantId]);
  if (!w) return res.status(404).json({ error: 'Not found.' });
  if (w.undone_at) return res.status(409).json({ error: 'Already undone.' });
  if (Date.now() - new Date(w.created_at).getTime() > 24 * 3600 * 1000) return res.status(410).json({ error: 'The 24-hour undo window has passed.' });
  if (w.entity_table === 'renewal_actions' && w.before_data?.due_date) await db.query('UPDATE renewal_actions SET due_date = $2 WHERE id = $1', [w.entity_id, w.before_data.due_date]);
  else if (w.entity_table === 'renewal_anomalies' && w.before_data?.status) await db.query('UPDATE renewal_anomalies SET status = $2 WHERE id = $1', [w.entity_id, w.before_data.status]);
  else if (w.entity_table === 'renewal_history') await db.query('DELETE FROM renewal_history WHERE id = $1', [w.entity_id]);
  else return res.status(400).json({ error: 'This kind of change cannot be auto-undone; ask an admin to fix it by hand.' });
  await db.query('UPDATE agent_write_log SET undone_at = NOW() WHERE id = $1', [w.id]);
  res.json({ ok: true });
}));

// ── dots (standing goals) ───────────────────────────────────────────────────────────────────────────────
router.get('/dots', authenticateToken, anyRole, wrap(async (req, res) => {
  const { rows } = await db.query('SELECT * FROM agent_dots WHERE tenant_id = $1 AND created_by = $2 ORDER BY created_at DESC', [req.user.tenantId, req.user.id]);
  res.json(rows);
}));
router.post('/dots', authenticateToken, anyRole, wrap(async (req, res) => {
  const title = String(req.body?.title || '').trim(), goalText = String(req.body?.goal || '').trim();
  if (!title || !goalText) return res.status(400).json({ error: 'Give the dot a title and a goal.' });
  const { dot, understood } = await createDot(req.user.tenantId, req.user.id, title, goalText);
  res.status(201).json({ dot, understood, note: understood ? null : 'I could not work out a specific threshold to watch from that text yet, so this dot will stay inspectable but will not act on its own. Try a form like "keep renewal rate above 90%" or "watch overdue payments above ₹5 lakh".' });
}));
router.patch('/dots/:id', authenticateToken, anyRole, wrap(async (req, res) => {
  const dot = await setDotStatus(req.user.tenantId, req.params.id, req.user.id, req.body?.status, req.body?.reason);
  res.json(dot);
}));
router.get('/dots/preview', authenticateToken, anyRole, (req, res) => res.json(parseGoalText(String(req.query.goal || ''))));

router.post('/feedback', authenticateToken, anyRole, wrap(async (req, res) => {
  const kind = String(req.body?.kind || '');
  if (!['thumbs_up', 'thumbs_down', 'edit', 'correction'].includes(kind)) return res.status(400).json({ error: 'Unknown feedback kind.' });
  await db.query('INSERT INTO agent_feedback (tenant_id, user_id, dot_id, step_id, kind, note) VALUES ($1,$2,$3,$4,$5,$6)',
    [req.user.tenantId, req.user.id, req.body?.dotId || null, req.body?.stepId || null, kind, String(req.body?.note || '').slice(0, 1000) || null]);
  res.json({ ok: true });
}));

export default router;
