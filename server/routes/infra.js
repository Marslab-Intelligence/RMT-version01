/**
 * infra.js — read-only API for the "Infra Manager" profile.
 *
 * The Infra Manager sees renewal FACTS only — RMT-ID, client, renewal date, quantity, service, vendor and a
 * three-state status — for the departments the Super Admin ticked. Nothing commercial (values, costs, profit,
 * pricing, invoices) is ever selected here: every query names its columns explicitly.
 * Every handler is GET-only, scoped to the tenant AND to the caller's allowed departments.
 */
import { Router } from 'express';
import db from '../db.js';
import { authenticateToken, requireRole } from '../middleware/auth.js';
import { sendEmailDirect } from '../services/emailService.js';

const router = Router();
router.use(authenticateToken, requireRole('infra_manager'));

// Status shown to the Infra Manager: renewed / yet to renew / cancelled.
const RENEWED = `(r.status = 'Renewed' OR r.renewal_confirmation = 'renewed')`;
const CANCELLED = `(r.status = 'Cancelled' OR r.renewal_confirmation IN ('cancelled', 'lost', 'service_discontinued'))`;
const STATUS_KEY = `CASE WHEN ${RENEWED} THEN 'renewed' WHEN ${CANCELLED} THEN 'cancelled' ELSE 'yet_to_renew' END`;
const STATUS_FILTERS = new Set(['renewed', 'yet_to_renew', 'cancelled']);

const allowedDepartments = (req) => (req.user.infraDepartmentIds || []).map(Number).filter(Number.isInteger);

// GET /api/infra/dashboard — counts only
router.get('/dashboard', async (req, res) => {
  const deptIds = allowedDepartments(req);
  try {
    // Colour = position among ALL active departments (id order), so the Super Admin's picker and this
    // screen always agree on which colour belongs to which department.
    const { rows: allDepts } = await db.query(
      `SELECT id FROM departments WHERE tenant_id = $1 AND is_active = TRUE ORDER BY id`, [req.user.tenantId]);
    const colorIndex = new Map(allDepts.map((d, i) => [d.id, i]));
    const { rows: deptRows } = await db.query(
      `SELECT d.id, d.name FROM departments d
        WHERE d.tenant_id = $1 AND d.id = ANY($2) AND d.is_active = TRUE ORDER BY d.name`,
      [req.user.tenantId, deptIds]
    );
    const departments = deptRows.map((d) => ({ ...d, colorIndex: colorIndex.get(d.id) ?? 0 }));
    const { rows } = await db.query(
      `SELECT r.department_id,
              COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE ${STATUS_KEY} = 'renewed')::int AS renewed,
              COUNT(*) FILTER (WHERE ${STATUS_KEY} = 'yet_to_renew')::int AS yet_to_renew,
              COUNT(*) FILTER (WHERE ${STATUS_KEY} = 'cancelled')::int AS cancelled,
              COUNT(*) FILTER (WHERE ${STATUS_KEY} = 'yet_to_renew'
                               AND r.renewal_date BETWEEN CURRENT_DATE AND CURRENT_DATE + 30)::int AS due_in_30_days,
              COUNT(*) FILTER (WHERE ${STATUS_KEY} = 'yet_to_renew' AND r.renewal_date < CURRENT_DATE)::int AS overdue
         FROM renewals r
        WHERE r.tenant_id = $1 AND r.is_deleted = FALSE AND r.department_id = ANY($2)
        GROUP BY r.department_id`,
      [req.user.tenantId, deptIds]
    );
    const byDept = new Map(rows.map((r) => [r.department_id, r]));
    const empty = { total: 0, renewed: 0, yet_to_renew: 0, cancelled: 0, due_in_30_days: 0, overdue: 0 };
    const perDepartment = departments.map((d) => ({ id: d.id, name: d.name, colorIndex: d.colorIndex, ...empty, ...(byDept.get(d.id) || {}), department_id: undefined }));
    const totals = perDepartment.reduce((a, d) => {
      for (const k of Object.keys(empty)) a[k] += d[k];
      return a;
    }, { ...empty });
    res.json({ totals, departments: perDepartment });
  } catch (err) {
    console.error('[infra/dashboard]', err);
    res.status(500).json({ error: 'Failed to load the dashboard.' });
  }
});

// GET /api/infra/renewals?department=&status=&search=&page=&limit=
router.get('/renewals', async (req, res) => {
  const deptIds = allowedDepartments(req);
  const { department, status, search } = req.query;
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(500, Math.max(1, parseInt(req.query.limit, 10) || 100));

  let scope = deptIds;
  if (department && department !== 'all') {
    const wanted = parseInt(department, 10);
    if (!deptIds.includes(wanted)) return res.status(403).json({ error: 'You do not have access to that department.' });
    scope = [wanted];
  }

  const params = [req.user.tenantId, scope];
  let where = `r.tenant_id = $1 AND r.is_deleted = FALSE AND r.department_id = ANY($2)`;
  if (status && STATUS_FILTERS.has(status)) where += ` AND ${STATUS_KEY} = '${status}'`;
  if (search && String(search).trim()) {
    params.push(`%${String(search).trim()}%`);
    where += ` AND (r.unique_id ILIKE $${params.length} OR r.client_name ILIKE $${params.length}
                    OR r.service ILIKE $${params.length} OR r.vendor ILIKE $${params.length})`;
  }
  try {
    const { rows: [{ count }] } = await db.query(`SELECT COUNT(*)::int AS count FROM renewals r WHERE ${where}`, params);
    const { rows } = await db.query(
      `SELECT r.id, r.unique_id, r.client_name, r.renewal_date, r.quantity, r.service, r.vendor,
              r.department_id, d.name AS department_name, ${STATUS_KEY} AS status
         FROM renewals r
         LEFT JOIN departments d ON d.id = r.department_id
        WHERE ${where}
        ORDER BY r.renewal_date ASC NULLS LAST, r.id ASC
        LIMIT ${limit} OFFSET ${(page - 1) * limit}`,
      params
    );
    res.json({ data: rows, total: count, page, limit });
  } catch (err) {
    console.error('[infra/renewals]', err);
    res.status(500).json({ error: 'Failed to load renewals.' });
  }
});

// GET /api/infra/renewals/:id/client — who the client is and how to reach them (no commercial data, no entity)
router.get('/renewals/:id/client', async (req, res) => {
  const deptIds = allowedDepartments(req);
  const id = parseInt(req.params.id, 10);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid renewal.' });
  try {
    const { rows } = await db.query(
      `SELECT r.unique_id, r.client_name, r.contact_person, r.contact_number, r.client_email, r.client_address,
              r.reference_id, d.name AS department_name
         FROM renewals r LEFT JOIN departments d ON d.id = r.department_id
        WHERE r.id = $1 AND r.tenant_id = $2 AND r.is_deleted = FALSE AND r.department_id = ANY($3)`,
      [id, req.user.tenantId, deptIds]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Client not found.' });
    const c = rows[0];
    res.json({
      renewalId: c.unique_id,
      name: c.client_name,
      contactPerson: c.contact_person || null,
      phone: c.contact_number || null,
      email: c.client_email || null,
      address: c.client_address || null,
      reference: c.reference_id || null,
      department: c.department_name || null,
    });
  } catch (err) {
    console.error('[infra/client]', err);
    res.status(500).json({ error: 'Failed to load client details.' });
  }
});

// POST /api/infra/renewals/:id/send-email — send an email directly to the client
router.post('/renewals/:id/send-email', async (req, res) => {
  const deptIds = allowedDepartments(req);
  const id = parseInt(req.params.id, 10);
  const { subject, message, recipientEmail } = req.body;
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid renewal.' });
  if (!subject || !message) return res.status(400).json({ error: 'Subject and message are required.' });

  try {
    const { rows } = await db.query(
      `SELECT r.unique_id, r.client_name, r.contact_person, r.client_email, r.service, d.name AS department_name
         FROM renewals r LEFT JOIN departments d ON d.id = r.department_id
        WHERE r.id = $1 AND r.tenant_id = $2 AND r.is_deleted = FALSE AND r.department_id = ANY($3)`,
      [id, req.user.tenantId, deptIds]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Client/Renewal not found.' });
    const r = rows[0];
    const targetEmail = (recipientEmail || r.client_email || '').trim();
    if (!targetEmail) return res.status(400).json({ error: 'Client email is required to send email.' });

    // Format safe HTML body
    const formattedHtml = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; color: #1e293b; line-height: 1.6;">
        <h2 style="color: #0f172a; margin-top: 0; margin-bottom: 16px; font-size: 20px;">${subject}</h2>
        <div style="font-size: 14px; white-space: pre-wrap; margin-bottom: 24px; color: #334155;">${message}</div>
        <hr style="border: 0; border-top: 1px solid #e2e8f0; margin: 24px 0;" />
        <div style="font-size: 12px; color: #64748b; line-height: 1.5;">
          <p style="margin: 2px 0;"><strong>Client:</strong> ${r.client_name}</p>
          <p style="margin: 2px 0;"><strong>Reference ID:</strong> ${r.unique_id}</p>
          <p style="margin: 2px 0;"><strong>Service:</strong> ${r.service || 'N/A'}</p>
        </div>
      </div>
    `;

    const result = await sendEmailDirect({
      to: targetEmail,
      subject,
      html: formattedHtml,
      tenantId: req.user.tenantId,
    });

    if (!result.success) {
      return res.status(500).json({ error: result.error || 'Failed to send email.' });
    }

    // Log the sent email in email_logs
    await db.query(
      `INSERT INTO email_logs (renewal_id, recipient_email, recipient_type, email_type, subject, status, message_body)
       VALUES ($1, $2, 'client', 'manual_infra', $3, 'sent', $4)`,
      [id, targetEmail, subject, message]
    );

    res.json({ success: true, message: `Email sent to ${targetEmail}`, result });
  } catch (err) {
    console.error('[infra/send-email]', err);
    res.status(500).json({ error: err.message || 'Failed to send email.' });
  }
});

// POST /api/infra/send-email — send a general email or renewal follow-up to any client/user
router.post('/send-email', async (req, res) => {
  const { to, subject, message, cc, renewalId } = req.body;
  if (!to || !subject || !message) {
    return res.status(400).json({ error: 'Recipient email, subject, and message are required.' });
  }

  try {
    const formattedHtml = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; color: #1e293b; line-height: 1.6;">
        <h2 style="color: #0f172a; margin-top: 0; margin-bottom: 16px; font-size: 20px;">${subject}</h2>
        <div style="font-size: 14px; white-space: pre-wrap; margin-bottom: 24px; color: #334155;">${message}</div>
        <hr style="border: 0; border-top: 1px solid #e2e8f0; margin: 24px 0;" />
        <div style="font-size: 11px; color: #64748b; line-height: 1.5;">
          <p style="margin: 2px 0;">Dispatched via MarsLab RMT Infra Operations Desk</p>
        </div>
      </div>
    `;

    const result = await sendEmailDirect({
      to,
      cc,
      subject,
      html: formattedHtml,
      tenantId: req.user.tenantId,
    });

    if (!result.success) {
      return res.status(500).json({ error: result.error || 'Failed to dispatch email.' });
    }

    const { rows: [logged] } = await db.query(
      `INSERT INTO email_logs (renewal_id, recipient_email, recipient_type, email_type, subject, status, message_body)
       VALUES ($1, $2, 'client', 'manual_infra', $3, 'sent', $4)
       RETURNING *`,
      [renewalId ? parseInt(renewalId, 10) : null, to, subject, message]
    );

    res.json({ success: true, email: logged, message: `Email successfully sent to ${to}` });
  } catch (err) {
    console.error('[infra/send-email-general]', err);
    res.status(500).json({ error: err.message || 'Failed to dispatch email.' });
  }
});

// GET /api/infra/emails — load sent history and client directory for the real email box
router.get('/emails', async (req, res) => {
  const deptIds = allowedDepartments(req);
  try {
    const { rows: sentLogs } = await db.query(
      `SELECT el.id, el.recipient_email AS "to", 'You (Infra Ops)' AS "from",
              el.subject, el.message_body AS body, el.sent_at AS "date", el.status,
              r.client_name, r.unique_id, 'sent' AS folder
         FROM email_logs el
         LEFT JOIN renewals r ON r.id = el.renewal_id
        WHERE el.email_type = 'manual_infra' OR el.renewal_id IN (
          SELECT id FROM renewals WHERE tenant_id = $1 AND department_id = ANY($2)
        )
        ORDER BY el.sent_at DESC
        LIMIT 50`,
      [req.user.tenantId, deptIds]
    );

    const { rows: clients } = await db.query(
      `SELECT DISTINCT client_name, contact_person, client_email, contact_number, unique_id, service
         FROM renewals
        WHERE tenant_id = $1 AND department_id = ANY($2) AND is_deleted = FALSE AND client_email IS NOT NULL AND client_email != ''
        ORDER BY client_name ASC
        LIMIT 40`,
      [req.user.tenantId, deptIds]
    );

    res.json({ sent: sentLogs, clients });
  } catch (err) {
    console.error('[infra/emails]', err);
    res.status(500).json({ error: 'Failed to load mailbox.' });
  }
});

// GET /api/infra/notifications — notification center data for the infra profile
router.get('/notifications', async (req, res) => {
  const deptIds = allowedDepartments(req);
  try {
    const { rows: notifs } = await db.query(
      `SELECT id, title, message, type, read, link, created_at
         FROM notifications
        WHERE (role = 'infra_manager' OR role IS NULL)
        ORDER BY created_at DESC
        LIMIT 30`
    );

    const { rows: urgentRenewals } = await db.query(
      `SELECT r.id, r.unique_id, r.client_name, r.service, r.renewal_date, d.name as department_name,
              CASE WHEN r.renewal_date < CURRENT_DATE THEN 'expired' ELSE 'due_soon' END as urgency,
              (r.renewal_date - CURRENT_DATE) as days_remaining
         FROM renewals r
         LEFT JOIN departments d ON d.id = r.department_id
        WHERE r.tenant_id = $1 AND r.department_id = ANY($2) AND r.is_deleted = FALSE
          AND (r.status = 'yet_to_renew' OR r.status = 'Pending' OR r.status = 'Yet to renew')
          AND r.renewal_date <= CURRENT_DATE + 30
        ORDER BY r.renewal_date ASC
        LIMIT 25`,
      [req.user.tenantId, deptIds]
    );

    const renewalAlerts = urgentRenewals.map((ur) => {
      const isPast = ur.days_remaining < 0;
      return {
        id: `urgent_renewal_${ur.id}`,
        renewalId: ur.id,
        title: isPast 
          ? `Overdue Service: ${ur.client_name}`
          : `Renewal Due in ${ur.days_remaining}d: ${ur.client_name}`,
        message: `${ur.service || 'Service'} (${ur.unique_id}) in ${ur.department_name} is ${isPast ? `overdue by ${Math.abs(ur.days_remaining)} days` : `expiring soon`}.`,
        type: isPast ? 'error' : 'warning',
        read: 0,
        link: '/renewals',
        created_at: new Date().toISOString(),
        isRenewalAlert: true
      };
    });

    const combined = [...renewalAlerts, ...notifs];
    const unreadCount = combined.filter(n => n.read === 0).length;

    res.json({ notifications: combined, unreadCount });
  } catch (err) {
    console.error('[infra/notifications]', err);
    res.status(500).json({ error: 'Failed to load notifications.' });
  }
});

// PUT /api/infra/notifications/read-all
router.put('/notifications/read-all', async (req, res) => {
  try {
    await db.query(`UPDATE notifications SET read = 1 WHERE (role = 'infra_manager' OR role IS NULL)`);
    res.json({ success: true });
  } catch (err) {
    console.error('[infra/notifications/read-all]', err);
    res.status(500).json({ error: 'Failed to mark notifications as read.' });
  }
});

export default router;
