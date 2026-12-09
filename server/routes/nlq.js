import { Router } from 'express';
import db from '../db.js';
import { authenticateToken, requireRole } from '../middleware/auth.js';
import { ask, askForReport, INTENTS, submitAssistantFeedback, getAssistantLearningStats, getProactiveRenewalAlerts, gatherGroundingSnapshot } from '../services/nlq/engine.js';
import { autoBuildQuotation } from '../services/autoQuoteBuilder.js';
import { generateBriefing, AGENT_NAME, checkNemotronHealth } from '../services/nemotronService.js';
import { listToolsForRole } from '../agent/tools/registry.js';
import { listUserDots, setDotStatus } from '../agent/dotEngine.js';

const router = Router();

// Everyone who can see renewals may ask; the answers are scoped to what they can see.
router.post('/ask', authenticateToken, requireRole('super_admin', 'dept_admin', 'user', 'ceo'), async (req, res) => {
  try {
    const question = String(req.body?.question || '');
    if (question.length > 1000) return res.status(400).json({ error: 'Please keep the question to 1,000 characters or fewer.' });
    const ctx = req.body?.context && typeof req.body.context === 'object' ? { client: req.body.context.client && Number.isInteger(req.body.context.client.id) ? { id: req.body.context.client.id, name: String(req.body.context.client.name || '').slice(0, 120) } : undefined } : {};
    const r = req.body?.reportOnly === true
      ? (await askForReport(question, req.user, req.tenant, ctx, new Date(), true)
        || { intent: 'report_clarification', answer: 'What report should I export? Try renewals due this week, unpaid invoices or high-risk renewals.', context: ctx })
      : await ask(question, req.user, req.tenant, ctx);
    await db.query(`INSERT INTO activity_logs (user_id, action, entity_type, entity_id, details, tenant_id) VALUES ($1,'nl_query','assistant',$2,$3,$4)`, [req.user.id, r.intent || 'none', `Asked: “${question.slice(0, 160)}” → ${r.intent || 'no match'}`, req.user.tenantId]).catch(() => {});
    const { thinking: _thinking, ...reply } = r;
    res.json(reply);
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

router.get('/capabilities', authenticateToken, (req, res) => res.json({ intents: INTENTS.map(i => i.key), tools: listToolsForRole(req.user, req.tenant) }));

router.get('/tasks', authenticateToken, requireRole('super_admin', 'dept_admin', 'user', 'ceo'), async (req, res) => {
  if (!req.user.tenantId) return res.status(403).json({ error: 'Tenant access is required.' });
  try {
    res.json({ tasks: await listUserDots(req.user.tenantId, req.user.id, 50) });
  } catch (error) {
    console.error('[remi tasks] list failed', error.message);
    res.status(500).json({ error: 'Could not load your tasks.' });
  }
});

router.patch('/tasks/:id', authenticateToken, requireRole('super_admin', 'dept_admin', 'user'), async (req, res) => {
  const { id } = req.params;
  const { status } = req.body || {};
  if (!req.user.tenantId) return res.status(403).json({ error: 'Tenant access is required.' });
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id) || !['active', 'paused'].includes(status)) {
    return res.status(400).json({ error: 'Choose a valid task and status.' });
  }
  try {
    await setDotStatus(req.user.tenantId, id, req.user.id, status, null, status === 'active' ? 'paused' : 'active');
    res.sendStatus(204);
  } catch (error) {
    if (error.status === 404 || error.status === 409) return res.status(error.status).json({ error: error.message });
    console.error('[remi tasks] update failed', error.message);
    res.status(500).json({ error: 'Could not update the task.' });
  }
});

// AI model health — mirrors /api/agent/health so the UI can query either path.
router.get('/health', authenticateToken, async (req, res) => {
  try {
    const modelOk = await checkNemotronHealth();
    res.json({ model: modelOk ? 'online' : 'offline', status: modelOk ? 'healthy' : 'unreachable' });
  } catch (err) {
    console.error('[nlq health]', err.message);
    res.json({ model: 'offline', status: 'error', error: err.message });
  }
});

// ============================================================
// PROACTIVE BRIEFING: the agent's own unprompted opening read of the portfolio, not an answer to a
// question. Grounded in the same real snapshot gatherGroundingSnapshot builds for every other
// Nemotron call; falls back to null (caller shows a static greeting) if the model can't produce one.
// ============================================================
router.get('/briefing', authenticateToken, requireRole('super_admin', 'dept_admin', 'user', 'ceo'), async (req, res) => {
  try {
    const snapshot = await gatherGroundingSnapshot(req.user, req.tenant);
    const firstName = (req.user.fullName || req.user.name || '').split(' ')[0] || '';
    const text = await generateBriefing({ groundingText: snapshot, firstName, user: req.user, tenant: req.tenant });
    res.json({ agentName: AGENT_NAME, text });
  } catch (e) {
    console.error('[nlq briefing]', e);
    res.json({ agentName: AGENT_NAME, text: null });
  }
});

// ============================================================
// PROACTIVE INTELLIGENCE: Unattended upcoming renewals scanner
// ============================================================
router.get('/proactive-alerts', authenticateToken, async (req, res) => {
  try {
    const alerts = await getProactiveRenewalAlerts(req.user.tenantId, req.user);
    res.json({ alerts, count: alerts.length });
  } catch (e) {
    console.error('[proactive-alerts]', e);
    res.status(500).json({ error: 'Failed to fetch proactive alerts.' });
  }
});

// ============================================================
// ACTION & AUDIT LOGS: What Ask RMT has done
// ============================================================
router.get('/action-logs', authenticateToken, async (req, res) => {
  try {
    const { rows } = await db.query(`
      SELECT al.*, u.full_name, u.role, u.avatar_color
      FROM activity_logs al
      LEFT JOIN users u ON al.user_id = u.id
      WHERE al.tenant_id = $1
      ORDER BY al.created_at DESC
      LIMIT 60
    `, [req.user.tenantId]);
    res.json(rows);
  } catch (err) {
    console.error('[assistant action-logs]', err);
    res.status(500).json({ error: 'Failed to fetch assistant action logs.' });
  }
});


// ============================================================
// AUTONOMOUS ACTIONS: Delete, Build Quotation, Restore, Reschedule
// ============================================================
router.post('/execute-action', authenticateToken, async (req, res) => {
  const { action, renewalId, uniqueId, newDate, clientName } = req.body || {};
  const user = req.user;
  const isSuperOrDeptAdmin = user.role === 'super_admin' || user.role === 'dept_admin';

  try {
    if (action === 'delete_renewal') {
      if (!isSuperOrDeptAdmin) {
        return res.status(403).json({ error: 'Permission denied: Deleting renewals requires Department Admin or Super Admin role.' });
      }

      const { rows } = await db.query(
        `SELECT * FROM renewals WHERE (id = $1 OR upper(unique_id) = upper($2)) AND is_deleted = false LIMIT 1`,
        [Number(renewalId) || 0, String(uniqueId || renewalId)]
      );
      const renewal = rows[0];
      if (!renewal) return res.status(404).json({ error: 'Renewal not found or already deleted.' });

      // Move to trash_renewals
      await db.query(`
        INSERT INTO trash_renewals (
          original_id, unique_id, client_name, service, renewal_date, value, owner, client_email, sales_email, status,
          locked, follow_up_status, follow_up_remarks, day_30_sent, day_20_sent, day_15_sent, day_10_sent,
          day_5_sent, day_3_sent, day_0_sent, sales_15_sent, sales_5_sent, created_by, created_at, updated_at,
          edit_status, edit_reason, expiry_reason, renewal_confirmation, contact_number, reference_id, invoice_status,
          invoice_number, invoice_value, invoice_sent_date, payment_status, payment_amount, payment_received_date, quotation_number, invoice_type,
          department_id, category_id, tenant_id
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
          $11, $12, $13, $14, $15, $16, $17,
          $18, $19, $20, $21, $22, $23, $24,
          $25, $26, $27, $28, $29, $30, $31, $32, $33, $34, $35, $36, $37, $38, $39, $40,
          $41, $42, $43
        )
      `, [
        renewal.id, renewal.unique_id, renewal.client_name, renewal.service, renewal.renewal_date, renewal.value, renewal.owner, renewal.client_email, renewal.sales_email, renewal.status,
        renewal.locked, renewal.follow_up_status, renewal.follow_up_remarks, renewal.day_30_sent, renewal.day_20_sent, renewal.day_15_sent, renewal.day_10_sent,
        renewal.day_5_sent, renewal.day_3_sent, renewal.day_0_sent, renewal.sales_15_sent, renewal.sales_5_sent, renewal.created_by, renewal.created_at, renewal.updated_at,
        renewal.edit_status, renewal.edit_reason, renewal.expiry_reason, renewal.renewal_confirmation, renewal.contact_number, renewal.reference_id, renewal.invoice_status,
        renewal.invoice_number, renewal.invoice_value, renewal.invoice_sent_date, renewal.payment_status, renewal.payment_amount, renewal.payment_received_date, renewal.quotation_number || '',
        renewal.invoice_type || 'Invoice', renewal.department_id, renewal.category_id, renewal.tenant_id
      ]);

      await db.query('DELETE FROM renewals WHERE id = $1', [renewal.id]);

      await db.query(`
        INSERT INTO activity_logs (user_id, action, entity_type, entity_id, details, tenant_id)
        VALUES ($1, 'delete_soft', 'renewal', $2, $3, $4)
      `, [user.id, renewal.unique_id, `Ask RMT assistant moved renewal to trash: ${renewal.client_name} (${renewal.service})`, user.tenantId]);

      const { broadcastEvent } = await import('../services/realtime.js').catch(() => ({ broadcastEvent: () => {} }));
      broadcastEvent('renewals_updated', null);

      return res.json({
        success: true,
        message: `Renewal ${renewal.unique_id} (${renewal.client_name}) moved to Trash.`,
        restorableId: renewal.id,
        uniqueId: renewal.unique_id
      });
    }

    if (action === 'restore_renewal') {
      if (!isSuperOrDeptAdmin) {
        return res.status(403).json({ error: 'Permission denied: Restoring renewals requires Department Admin or Super Admin role.' });
      }

      const { rows } = await db.query(
        'SELECT * FROM trash_renewals WHERE original_id = $1 OR upper(unique_id) = upper($2) ORDER BY id DESC LIMIT 1',
        [Number(renewalId) || 0, String(uniqueId || renewalId)]
      );
      const t = rows[0];
      if (!t) return res.status(404).json({ error: 'Renewal not found in trash.' });

      await db.query(`
        INSERT INTO renewals (
          id, unique_id, client_name, service, renewal_date, value, owner, client_email, sales_email, status,
          locked, follow_up_status, follow_up_remarks, day_30_sent, day_20_sent, day_15_sent, day_10_sent,
          day_5_sent, day_3_sent, day_0_sent, sales_15_sent, sales_5_sent, created_by, created_at, updated_at,
          edit_status, edit_reason, expiry_reason, renewal_confirmation, contact_number, reference_id, invoice_status,
          invoice_number, invoice_value, invoice_sent_date, payment_status, payment_amount, payment_received_date, quotation_number, invoice_type,
          department_id, category_id, tenant_id, is_deleted
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
          $11, $12, $13, $14, $15, $16, $17,
          $18, $19, $20, $21, $22, $23, $24, $25,
          $26, $27, $28, $29, $30, $31, $32,
          $33, $34, $35, $36, $37, $38, $39, $40,
          $41, $42, $43, false
        )
        ON CONFLICT (id) DO UPDATE SET is_deleted = false
      `, [
        t.original_id, t.unique_id, t.client_name, t.service, t.renewal_date, t.value, t.owner, t.client_email, t.sales_email, t.status,
        t.locked, t.follow_up_status, t.follow_up_remarks, t.day_30_sent, t.day_20_sent, t.day_15_sent, t.day_10_sent,
        t.day_5_sent, t.day_3_sent, t.day_0_sent, t.sales_15_sent, t.sales_5_sent, t.created_by, t.created_at, new Date(),
        t.edit_status, t.edit_reason, t.expiry_reason, t.renewal_confirmation, t.contact_number, t.reference_id, t.invoice_status,
        t.invoice_number, t.invoice_value, t.invoice_sent_date, t.payment_status, t.payment_amount, t.payment_received_date, t.quotation_number, t.invoice_type,
        t.department_id, t.category_id, t.tenant_id
      ]);

      await db.query('DELETE FROM trash_renewals WHERE id = $1', [t.id]);

      const { broadcastEvent } = await import('../services/realtime.js').catch(() => ({ broadcastEvent: () => {} }));
      broadcastEvent('renewals_updated', null);

      return res.json({
        success: true,
        message: `Renewal ${t.unique_id} (${t.client_name}) restored successfully.`,
        uniqueId: t.unique_id
      });
    }

    if (action === 'build_quotation') {
      const { quote } = await autoBuildQuotation({ renewalId, clientName, saveToDb: true }, user);

      await db.query(`
        INSERT INTO activity_logs (user_id, action, entity_type, entity_id, details, tenant_id)
        VALUES ($1, 'create_quote', 'quotation', $2, $3, $4)
      `, [user.id, quote.quotation_number, `Ask RMT auto-built quotation ${quote.quotation_number} for ${quote.client_name}`, user.tenantId]);

      const { broadcastEvent } = await import('../services/realtime.js').catch(() => ({ broadcastEvent: () => {} }));
      broadcastEvent('renewals_updated', null);
      broadcastEvent('quotations_updated', null);

      return res.json({
        success: true,
        message: `Quotation ${quote.quotation_number} successfully created as Draft for ${quote.client_name}.`,
        quoteNumber: quote.quotation_number,
        quoteId: quote.id,
        quote
      });
    }

    if (action === 'reschedule_renewal') {
      if (!newDate) return res.status(400).json({ error: 'New renewal date is required.' });
      await db.query(
        'UPDATE renewals SET renewal_date = $1, updated_at = NOW() WHERE id = $2 OR upper(unique_id) = upper($3)',
        [newDate, Number(renewalId) || 0, String(uniqueId || renewalId)]
      );
      const { broadcastEvent } = await import('../services/realtime.js').catch(() => ({ broadcastEvent: () => {} }));
      broadcastEvent('renewals_updated', null);
      return res.json({ success: true, message: `Renewal date updated to ${newDate}.` });
    }

    return res.status(400).json({ error: `Unknown action: ${action}` });
  } catch (err) {
    console.error('[execute-action error]', err);
    res.status(500).json({ error: err.message || 'Action execution failed.' });
  }
});

// Dedicated 1-click Auto-Draft Quote endpoint
router.post('/auto-draft-quote', authenticateToken, async (req, res) => {
  try {
    const { renewalId, clientName } = req.body || {};
    const result = await autoBuildQuotation({ renewalId, clientName, saveToDb: true }, req.user);
    res.json({ success: true, quote: result.quote, renewal: result.renewal });
  } catch (err) {
    console.error('[auto-draft-quote]', err);
    res.status(500).json({ error: err.message || 'Failed to auto-draft quotation.' });
  }
});

export default router;
