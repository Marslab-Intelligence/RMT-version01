import express from 'express';
import { authenticateToken, requireRole } from '../middleware/auth.js';
import db from '../db.js';
import { publicProviders, PROVIDERS } from '../services/finance/registry.js';
import { listIntegrations, getIntegration, toPublic, createIntegration, updateIntegration, deleteIntegration } from '../services/finance/store.js';
import { testIntegration, syncIntegration, pushQuotation, linkInvoiceManually, financeSummary } from '../services/finance/sync.js';

const router = express.Router();
const S = 'marslab_schema';
router.use(authenticateToken, requireRole('super_admin'));

const tid = (req) => req.user.tenantId || req.tenant?.id;
const fail = (res, err) => res.status(err.status || 500).json({ error: err.status ? err.message : 'Finance request failed.' , ...(err.status ? {} : {}) });
const wrap = (fn) => async (req, res) => { try { await fn(req, res); } catch (e) { if (!e.status) console.error('[finance]', e); fail(res, e); } };

router.get('/providers', (req, res) => res.json(publicProviders()));

router.get('/integrations', wrap(async (req, res) => {
  res.json((await listIntegrations(tid(req))).map(toPublic));
}));

router.post('/integrations', wrap(async (req, res) => {
  try {
    const row = await createIntegration(tid(req), req.body || {});
    res.status(201).json(toPublic(row));
  } catch (e) {
    if (e.code === '23505') e = Object.assign(new Error('An integration with that name already exists.'), { status: 409 });
    throw e;
  }
}));

router.put('/integrations/:id', wrap(async (req, res) => {
  const row = await updateIntegration(tid(req), req.params.id, req.body || {});
  if (!row) return res.status(404).json({ error: 'Integration not found.' });
  res.json(toPublic(row));
}));

router.delete('/integrations/:id', wrap(async (req, res) => {
  if (!(await deleteIntegration(tid(req), req.params.id))) return res.status(404).json({ error: 'Integration not found.' });
  res.json({ success: true });
}));

router.post('/integrations/:id/test', wrap(async (req, res) => {
  const row = await getIntegration(tid(req), req.params.id);
  if (!row) return res.status(404).json({ error: 'Integration not found.' });
  res.json(await testIntegration(tid(req), row));
}));

router.post('/integrations/:id/sync', wrap(async (req, res) => {
  const row = await getIntegration(tid(req), req.params.id);
  if (!row) return res.status(404).json({ error: 'Integration not found.' });
  res.json(await syncIntegration(tid(req), row));
}));

router.post('/integrations/:id/push-quotation', wrap(async (req, res) => {
  const row = await getIntegration(tid(req), req.params.id);
  if (!row) return res.status(404).json({ error: 'Integration not found.' });
  const { rows: [q] } = await db.query(`SELECT * FROM ${S}.quotations WHERE tenant_id = $1 AND (id = $2 OR quotation_number = $3)`, [tid(req), Number(req.body?.quotationId) || 0, String(req.body?.quotationNumber || '')]);
  if (!q) return res.status(404).json({ error: 'Quotation not found.' });
  res.json(await pushQuotation(tid(req), row, q));
}));

router.get('/summary', wrap(async (req, res) => res.json(await financeSummary(tid(req)))));

router.get('/invoices', wrap(async (req, res) => {
  const filter = req.query.filter;
  const where = filter === 'unmatched' ? 'AND quotation_number IS NULL' : filter === 'outstanding' ? 'AND balance > 0' : filter === 'paid' ? "AND balance <= 0 AND total > 0" : '';
  const { rows } = await db.query(
    `SELECT i.id, i.invoice_number, i.quotation_number, i.match_method, i.client_name, i.currency, i.issue_date, i.due_date, i.total, i.paid, i.balance,
            i.status, i.last_payment_date, i.renewals_updated, f.name AS integration
       FROM ${S}.finance_invoices i JOIN ${S}.finance_integrations f ON f.id = i.integration_id
      WHERE i.tenant_id = $1 ${where} ORDER BY i.issue_date DESC NULLS LAST, i.first_seen_at DESC LIMIT 300`, [tid(req)]);
  res.json(rows);
}));

router.post('/invoices/:id/link', wrap(async (req, res) => {
  const n = await linkInvoiceManually(tid(req), req.params.id, String(req.body?.quotationNumber || '').trim());
  res.json({ success: true, renewalsUpdated: n });
}));

router.get('/logs', wrap(async (req, res) => {
  const { rows } = await db.query(
    `SELECT l.id, l.direction, l.entity, l.local_ref, l.remote_ref, l.status, l.message, l.created_at, f.name AS integration
       FROM ${S}.finance_sync_log l LEFT JOIN ${S}.finance_integrations f ON f.id = l.integration_id
      WHERE l.tenant_id = $1 ORDER BY l.created_at DESC LIMIT 100`, [tid(req)]);
  res.json(rows);
}));

void PROVIDERS;
export default router;
