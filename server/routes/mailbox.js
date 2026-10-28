/**
 * mailbox.js — the client mailbox for every profile except the CEO (and the Infra Manager, who has its own
 * read-only /api/infra mailbox).
 *
 * Each person sees only what is theirs: the client directory follows the same renewal scope as the Renewals
 * table (tenant, department, or assigned-only for sales users), and "Sent" lists only the emails this person
 * sent from the mailbox. Message text is HTML-escaped before it goes into the outgoing email.
 */
import { Router } from 'express';
import db from '../db.js';
import { authenticateToken, requireRole } from '../middleware/auth.js';
import { sendEmailDirect } from '../services/emailService.js';
import { buildScopeClause } from '../utils/scope.js';

const router = Router();
// Named explicitly so a new role is refused until someone decides it should have the mailbox
router.use(authenticateToken, requireRole('super_admin', 'dept_admin', 'user', 'sales', 'admin'));

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const EMAIL_RE = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;

// GET /api/mailbox/emails — this person's sent history and the clients they can see
router.get('/emails', async (req, res) => {
  try {
    const { rows: sent } = await db.query(
      `SELECT el.id, el.recipient_email AS "to", 'You' AS "from", el.subject, el.message_body AS body,
              el.sent_at AS "date", el.status, el.client_name, 'sent' AS folder
         FROM email_logs el
        WHERE el.email_type = 'manual_mailbox' AND el.sent_by_user_id = $1 AND el.tenant_id = $2
        ORDER BY el.sent_at DESC
        LIMIT 50`,
      [req.user.id, req.user.tenantId]
    );

    const scope = buildScopeClause(req.user, 1, '', req.tenant);
    const { rows: clients } = await db.query(
      `SELECT DISTINCT client_name, contact_person, client_email, contact_number, unique_id, service
         FROM renewals
        WHERE is_deleted = FALSE AND client_email IS NOT NULL AND client_email != ''${scope.clause}
        ORDER BY client_name ASC
        LIMIT 40`,
      scope.params
    );

    res.json({ sent, clients });
  } catch (err) {
    console.error('[mailbox/emails]', err);
    res.status(500).json({ error: 'Failed to load mailbox.' });
  }
});

// POST /api/mailbox/send-email — send an email to a client through the system SMTP
router.post('/send-email', async (req, res) => {
  const to = String(req.body?.to || '').trim();
  const subject = String(req.body?.subject || '').trim();
  const message = String(req.body?.message || '').trim();
  if (!to || !subject || !message) {
    return res.status(400).json({ error: 'Recipient email, subject, and message are required.' });
  }
  if (!EMAIL_RE.test(to)) return res.status(400).json({ error: 'Enter one valid recipient email address.' });
  if (subject.length > 255) return res.status(400).json({ error: 'The subject must be 255 characters or fewer.' });
  if (message.length > 20000) return res.status(400).json({ error: 'The message is too long.' });

  try {
    const sender = req.user.fullName || req.user.email || 'RMT';
    const html = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; color: #1e293b; line-height: 1.6;">
        <h2 style="color: #0f172a; margin-top: 0; margin-bottom: 16px; font-size: 20px;">${escapeHtml(subject)}</h2>
        <div style="font-size: 14px; white-space: pre-wrap; margin-bottom: 24px; color: #334155;">${escapeHtml(message)}</div>
        <hr style="border: 0; border-top: 1px solid #e2e8f0; margin: 24px 0;" />
        <div style="font-size: 11px; color: #64748b; line-height: 1.5;">
          <p style="margin: 2px 0;">Sent by ${escapeHtml(sender)} via MarsLab RMT</p>
        </div>
      </div>
    `;

    const result = await sendEmailDirect({ to, subject, html, tenantId: req.user.tenantId });
    if (!result.success) {
      return res.status(500).json({ error: result.error || 'Failed to dispatch email.' });
    }

    const { rows: [logged] } = await db.query(
      `INSERT INTO email_logs (tenant_id, recipient_email, recipient_type, email_type, subject, status, message_body, sent_by_user_id)
       VALUES ($1, $2, 'client', 'manual_mailbox', $3, 'sent', $4, $5)
       RETURNING id, recipient_email AS "to", subject, message_body AS body, sent_at AS "date", status`,
      [req.user.tenantId, to, subject, message, req.user.id]
    );

    res.json({ success: true, email: logged, message: `Email successfully sent to ${to}` });
  } catch (err) {
    console.error('[mailbox/send-email]', err);
    res.status(500).json({ error: 'Failed to dispatch email.' });
  }
});

export default router;
