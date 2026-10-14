/**
 * /api/ceo/compare — the CEO "Quarter Review". Every figure comes from services/ceoCompare.js.
 */
import { Router } from 'express';
import { authenticateToken, requireRole } from '../middleware/auth.js';
import db from '../db.js';
import { buildCompare, contractsFor, saveSettings, briefHtml } from '../services/ceoCompare.js';

const router = Router();
router.use(authenticateToken);
router.use(requireRole('ceo', 'super_admin'));
// Numbers must never be served from a browser cache: a stale 304 would show an old quarter as current.
router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
const tid = (req) => req.user.tenantId || req.tenant?.id;
const fail = (res, err) => { if (!err.status) console.error('[ceo compare]', err); res.status(err.status || 500).json({ error: err.status ? err.message : 'Could not build the quarter review.' }); };

router.get('/', async (req, res) => {
  try { res.json(await buildCompare(tid(req), { mode: req.query.mode, measure: req.query.measure, slice: req.query.slice, quarter: req.query.quarter, dept: req.query.dept })); }
  catch (e) { fail(res, e); }
});

router.get('/contracts', async (req, res) => {
  try { res.json({ rows: await contractsFor(tid(req), req.query) }); } catch (e) { fail(res, e); }
});

router.get('/contracts.csv', async (req, res) => {
  try {
    const rows = await contractsFor(tid(req), req.query);
    const cols = [['RMT-ID', 'rmtId'], ['Client', 'client'], ['Service', 'service'], ['Vendor', 'vendor'], ['Owner', 'owner'], ['Department', 'department'], ['Renewal date', 'renewalDate'], ['Value', 'value'], ['Outcome', 'outcome'], ['Follow-up', 'followUp'], ['Invoiced', 'invoiced'], ['Paid', 'paid'], ['Loss reason', 'lossReason']];
    const cell = (v) => { let s = String(v ?? ''); if (/^[=+\-@]/.test(s)) s = `'${s}`; return `"${s.replace(/"/g, '""')}"`; };   // no spreadsheet formula injection
    const csv = [cols.map(([h]) => h).join(','), ...rows.map((r) => cols.map(([, k]) => cell(r[k])).join(','))].join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8'); res.setHeader('Content-Disposition', `attachment; filename="rmt-contracts-${req.query.metric || 'list'}.csv"`);
    res.send('﻿' + csv);
  } catch (e) { fail(res, e); }
});

router.put('/settings', async (req, res) => {
  try { const s = await saveSettings(tid(req), req.user.id, { thresholds: req.body?.thresholds, monthlyEmail: req.body?.monthlyEmail, startMonth: req.body?.fiscalStartMonth }); res.json({ thresholds: s.thresholds, monthlyEmail: s.monthlyEmail, fiscalStartMonth: s.startMonth }); }
  catch (e) { fail(res, e); }
});

router.post('/send-test', async (req, res) => {
  try {
    const { rows: [u] } = await db.query('SELECT email FROM users WHERE id = $1', [req.user.id]);
    const { rows: [t] } = await db.query('SELECT company_name FROM marslab_schema.tenants WHERE id = $1', [tid(req)]);
    const rep = await buildCompare(tid(req), {});
    const { sendEmail } = await import('../services/emailService.js');
    await sendEmail({ to: u.email, subject: `RMT quarter review: ${rep.meta.focus.label}`, html: briefHtml(rep, t?.company_name || '') });
    res.json({ success: true, to: u.email });
  } catch (e) { fail(res, e); }
});

export default router;
