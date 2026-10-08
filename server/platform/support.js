/**
 * platform/support.js — Master Console side of Support.
 *   GET  /api/platform/support/summary             counters for the tab badge
 *   GET  /api/platform/support/tickets             list (status / priority / search / mine filters)
 *   GET  /api/platform/support/tickets/:id         ticket + full thread (with internal notes) + who raised it
 *   POST /api/platform/support/tickets/:id/reply   reply to the user (or leave an internal note)
 *   POST /api/platform/support/tickets/:id/status  change status
 *   POST /api/platform/support/tickets/:id/assign  assign to me / nobody
 *   POST /api/platform/support/tickets/:id/fix     one-click fixes for the user who raised it (all audited)
 *   GET/POST /api/platform/support/agents          owners only: create restricted support agents
 *
 * Support agents (role support_agent) can use everything in THIS file except the /agents routes, and nothing else
 * in the platform API (see platformMiddleware.js).
 */
import { Router } from 'express';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import db from '../db.js';
import { authenticateMasterAdmin } from './platformMiddleware.js';
import { logPlatformAudit } from './platformAuth.js';
import { resetMfa, getMfaStatus } from '../services/mfaService.js';
import { hashPassword } from '../utils/passwordPolicy.js';

const router = Router();
router.use(authenticateMasterAdmin);

const STATUSES = ['open', 'in_progress', 'waiting_user', 'resolved', 'closed'];
const clean = (v, max) => String(v ?? '').replace(/\r/g, '').trim().slice(0, max);
const ownerOnly = (req, res, next) => (req.masterAdmin?.role === 'support_agent' ? res.status(403).json({ error: 'Only a platform owner can do this.' }) : next());
const audit = (req, action, ticket, after = {}, note = null) =>
  logPlatformAudit(req.masterAdmin.id, req.masterAdmin.email, action, { targetType: 'support_ticket', targetId: ticket.id, after: { ticketNo: ticket.ticket_no, ...after }, note, ip: req.ip, userAgent: req.headers['user-agent'] });

async function notifyUser(ticket, title, message) {
  if (!ticket.user_id || !ticket.tenant_id) return;
  try {
    await db.query(`INSERT INTO marslab_schema.notifications (tenant_id, user_id, role, title, message, type, link) VALUES ($1,$2,$3,$4,$5,'info','/settings?tab=support')`,
      [ticket.tenant_id, ticket.user_id, ticket.user_role, title, message]);
  } catch (e) { console.error('[support notify]', e.message); }
}

router.get('/summary', async (req, res) => {
  const { rows: [r] } = await db.query(
    `SELECT COUNT(*) FILTER (WHERE status IN ('open','in_progress','waiting_user'))::int AS active,
            COUNT(*) FILTER (WHERE support_unread AND status NOT IN ('resolved','closed'))::int AS needs_reply,
            COUNT(*) FILTER (WHERE priority IN ('high','urgent') AND status IN ('open','in_progress'))::int AS urgent
       FROM platform.support_tickets`);
  res.json(r);
});

router.get('/tickets', async (req, res) => {
  try {
    const { status = 'active', priority, search, mine } = req.query;
    const params = []; const where = [];
    if (status === 'active') where.push(`t.status IN ('open','in_progress','waiting_user')`);
    else if (STATUSES.includes(status)) { params.push(status); where.push(`t.status = $${params.length}`); }
    if (['low', 'normal', 'high', 'urgent'].includes(priority)) { params.push(priority); where.push(`t.priority = $${params.length}`); }
    if (mine === '1') { params.push(req.masterAdmin.id); where.push(`t.assigned_to = $${params.length}`); }
    if (search) { params.push(`%${String(search).toLowerCase()}%`); where.push(`(LOWER(t.subject) LIKE $${params.length} OR LOWER(t.ticket_no) LIKE $${params.length} OR LOWER(c.company_name) LIKE $${params.length} OR LOWER(t.user_email) LIKE $${params.length} OR LOWER(t.user_name) LIKE $${params.length})`); }
    const { rows } = await db.query(
      `SELECT t.id, t.ticket_no, t.category, t.priority, t.subject, t.status, t.user_name, t.user_email, t.user_role, t.support_unread,
              t.created_at, t.updated_at, t.source, c.company_name, c.slug, a.full_name AS assigned_name, t.assigned_to
         FROM platform.support_tickets t
         LEFT JOIN marslab_schema.tenants c ON c.id = t.tenant_id
         LEFT JOIN platform.master_admins a ON a.id = t.assigned_to
        ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
        ORDER BY (t.status IN ('resolved','closed')), CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END, t.updated_at DESC
        LIMIT 300`, params);
    res.json(rows);
  } catch (err) {
    console.error('[support list]', err.message);
    res.status(500).json({ error: 'Could not load tickets.' });
  }
});

async function loadTicket(id) {
  const { rows: [t] } = await db.query(`SELECT * FROM platform.support_tickets WHERE id = $1`, [id]);
  return t;
}

router.get('/tickets/:id', async (req, res) => {
  try {
    const t = await loadTicket(req.params.id);
    if (!t) return res.status(404).json({ error: 'Ticket not found.' });
    const { rows: messages } = await db.query(`SELECT id, author_type, author_name, body, is_internal, created_at FROM platform.support_messages WHERE ticket_id = $1 ORDER BY created_at, id`, [t.id]);
    const { rows: [tenant] } = t.tenant_id ? await db.query(
      `SELECT c.company_name, c.slug, s.status AS subscription_status, p.display_name AS plan
         FROM marslab_schema.tenants c
         LEFT JOIN platform.tenant_subscriptions s ON s.tenant_id = c.id
         LEFT JOIN platform.plans p ON p.id = s.plan_id
        WHERE c.id = $1`, [t.tenant_id]) : { rows: [] };
    let user = null;
    if (t.user_id && t.tenant_id) {
      const { rows: [u] } = await db.query(
        `SELECT id, full_name, email, username, role, is_active, locked_until, failed_login_attempts, must_change_password
           FROM marslab_schema.users WHERE id = $1 AND tenant_id = $2`, [t.user_id, t.tenant_id]);
      if (u) {
        let mfa = false;
        try { mfa = Boolean((await getMfaStatus('user', u.id)).enrolled); } catch { /* status unavailable */ }
        user = { ...u, locked: Boolean(u.locked_until && new Date(u.locked_until) > new Date()), mfaEnrolled: mfa };
      }
    }
    if (t.support_unread) await db.query('UPDATE platform.support_tickets SET support_unread = FALSE WHERE id = $1', [t.id]);
    res.json({ ticket: { ...t, support_unread: false }, messages, tenant, user });
  } catch (err) {
    console.error('[support get]', err.message);
    res.status(500).json({ error: 'Could not load this ticket.' });
  }
});

router.post('/tickets/:id/reply', async (req, res) => {
  try {
    const t = await loadTicket(req.params.id);
    if (!t) return res.status(404).json({ error: 'Ticket not found.' });
    const body = clean(req.body?.body, 5000);
    const internal = Boolean(req.body?.internal);
    if (body.length < 2) return res.status(400).json({ error: 'Please write a message.' });
    await db.query(`INSERT INTO platform.support_messages (ticket_id, author_type, author_name, body, is_internal) VALUES ($1,'support',$2,$3,$4)`, [t.id, req.masterAdmin.full_name || 'Support', body, internal]);
    if (internal) {
      await db.query('UPDATE platform.support_tickets SET updated_at = CURRENT_TIMESTAMP WHERE id = $1', [t.id]);
    } else {
      await db.query(`UPDATE platform.support_tickets SET user_unread = TRUE, updated_at = CURRENT_TIMESTAMP,
                        status = CASE WHEN status = 'open' THEN 'in_progress' ELSE status END,
                        assigned_to = COALESCE(assigned_to, $2) WHERE id = $1`, [t.id, req.masterAdmin.id]);
      await notifyUser(t, `Support replied: ${t.ticket_no}`, `${req.masterAdmin.full_name || 'Support'} replied to "${t.subject}".`);
    }
    await audit(req, internal ? 'support.note_added' : 'support.replied', t);
    res.json({ success: true });
  } catch (err) {
    console.error('[support reply]', err.message);
    res.status(500).json({ error: 'Could not send the reply.' });
  }
});

router.post('/tickets/:id/status', async (req, res) => {
  try {
    const t = await loadTicket(req.params.id);
    if (!t) return res.status(404).json({ error: 'Ticket not found.' });
    const status = req.body?.status;
    if (!STATUSES.includes(status)) return res.status(400).json({ error: 'Unknown status.' });
    await db.query(`UPDATE platform.support_tickets SET status = $2::varchar, updated_at = CURRENT_TIMESTAMP,
                      resolved_at = CASE WHEN $2::varchar IN ('resolved','closed') THEN COALESCE(resolved_at, CURRENT_TIMESTAMP) ELSE NULL END,
                      user_unread = CASE WHEN $2::varchar IN ('resolved','closed') THEN TRUE ELSE user_unread END WHERE id = $1`, [t.id, status]);
    await db.query(`INSERT INTO platform.support_messages (ticket_id, author_type, author_name, body) VALUES ($1,'system','RMT Support',$2)`, [t.id, `Status changed to ${status.replace('_', ' ')} by ${req.masterAdmin.full_name || 'Support'}.`]);
    if (status === 'resolved' || status === 'closed') await notifyUser(t, `Ticket ${status}: ${t.ticket_no}`, `Your request "${t.subject}" was marked ${status}.`);
    await audit(req, 'support.status_changed', t, { from: t.status, to: status });
    res.json({ success: true });
  } catch (err) {
    console.error('[support status]', err.message);
    res.status(500).json({ error: 'Could not change the status.' });
  }
});

router.post('/tickets/:id/assign', async (req, res) => {
  try {
    const t = await loadTicket(req.params.id);
    if (!t) return res.status(404).json({ error: 'Ticket not found.' });
    const to = req.body?.to === 'me' ? req.masterAdmin.id : null;
    await db.query('UPDATE platform.support_tickets SET assigned_to = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1', [t.id, to]);
    await audit(req, 'support.assigned', t, { to: to ? req.masterAdmin.email : null });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Could not assign the ticket.' });
  }
});

// ── One-click fixes (act on the user who raised the ticket, inside their own organisation only) ─────────────
const FIXES = {
  unlock_account: 'Unlock the account (clears the sign-in lock and failed attempts)',
  reset_password: 'Set a new temporary password (the user must change it at next sign-in)',
  reset_mfa: 'Reset the authenticator app (the user scans a new QR code at next sign-in)',
  reactivate_user: 'Reactivate a deactivated account',
  recover_admin: 'Recover a locked-out account: unlock it and set a temporary password in one step',
  change_email: 'Change the sign-in email (after you have verified who is asking)',
};
router.post('/tickets/:id/fix', async (req, res) => {
  try {
    const t = await loadTicket(req.params.id);
    if (!t) return res.status(404).json({ error: 'Ticket not found.' });
    const action = req.body?.action;
    if (!FIXES[action]) return res.status(400).json({ error: 'Unknown fix.' });
    if (!t.user_id || !t.tenant_id) return res.status(400).json({ error: 'This ticket is not linked to a user account yet.' });
    const { rows: [u] } = await db.query('SELECT id, email, full_name, role FROM marslab_schema.users WHERE id = $1 AND tenant_id = $2', [t.user_id, t.tenant_id]);
    if (!u) return res.status(404).json({ error: 'The user no longer exists.' });
    let result = {}; let line = '';
    if (action === 'unlock_account') {
      await db.query('UPDATE marslab_schema.users SET locked_until = NULL, failed_login_attempts = 0, consecutive_failed_logins = 0, updated_at = CURRENT_TIMESTAMP WHERE id = $1', [u.id]);
      line = 'Support unlocked your account. You can sign in again.';
    } else if (action === 'reactivate_user') {
      await db.query('UPDATE marslab_schema.users SET is_active = TRUE, locked_until = NULL, failed_login_attempts = 0, updated_at = CURRENT_TIMESTAMP WHERE id = $1', [u.id]);
      line = 'Support reactivated your account.';
    } else if (action === 'reset_mfa') {
      await resetMfa('user', u.id);
      line = 'Support reset your authenticator app. At your next sign-in you will scan a new QR code.';
    } else if (action === 'change_email') {
      const newEmail = String(req.body?.newEmail || req.body?.email || '').trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(newEmail)) return res.status(400).json({ error: 'Enter a valid new email address.' });
      const { rows: clash } = await db.query('SELECT 1 FROM marslab_schema.users WHERE tenant_id = $1 AND LOWER(email) = $2 AND id <> $3', [t.tenant_id, newEmail, u.id]);
      if (clash.length) return res.status(409).json({ error: 'Someone in that organisation already uses this email.' });
      await db.query('UPDATE marslab_schema.users SET email = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2', [newEmail, u.id]);
      await db.query('UPDATE marslab_schema.refresh_tokens SET revoked = 1 WHERE user_id = $1', [u.id]).catch(() => {});
      await db.query('UPDATE platform.support_tickets SET user_email = $2 WHERE id = $1', [t.id, newEmail]);
      line = `Support changed your sign-in email to ${newEmail}. Use it the next time you sign in.`;
      result = { oldEmail: u.email, newEmail };
      try {
        const { sendEmail } = await import('../services/emailService.js');
        const note = (to, body) => sendEmail({ to, subject: 'RMT: your sign-in email was changed by support', html: `<p>Hello ${u.full_name},</p><p>${body}</p><p>Ticket ${t.ticket_no}. If you did not ask for this, contact RMT support immediately.</p>` }).catch(() => {});
        await note(u.email, `Support changed the sign-in email of your RMT account from ${u.email} to <b>${newEmail}</b>.`);
        await note(newEmail, `Support changed the sign-in email of your RMT account to <b>${newEmail}</b>. Sign in with this address.`);
      } catch { /* the ticket thread is the record */ }
    } else if (action === 'recover_admin') {
      const temp = `Temp@${crypto.randomInt(100000, 999999)}`;
      await db.query(`UPDATE marslab_schema.users SET password = $1, must_change_password = TRUE, is_active = TRUE, locked_until = NULL, failed_login_attempts = 0, consecutive_failed_logins = 0, updated_at = CURRENT_TIMESTAMP WHERE id = $2`, [await hashPassword(temp), u.id]);
      await db.query('UPDATE marslab_schema.user_sessions SET is_revoked = TRUE WHERE user_id = $1', [u.id]).catch(() => {});
      await db.query('UPDATE marslab_schema.refresh_tokens SET revoked = 1 WHERE user_id = $1', [u.id]).catch(() => {});
      if (req.body?.alsoResetMfa) await resetMfa('user', u.id);
      result = { tempPassword: temp, mfaReset: Boolean(req.body?.alsoResetMfa) };
      line = `Support unlocked your account and set a temporary password${req.body?.alsoResetMfa ? ', and reset your authenticator app' : ''}. You will choose your own password at your next sign-in.`;
      try {
        const { sendEmail } = await import('../services/emailService.js');
        await sendEmail({ to: u.email, subject: 'RMT: your account was recovered', html: `<p>Hello ${u.full_name},</p><p>Support unlocked your account (ticket ${t.ticket_no}). Your temporary password is:</p><p style="font-size:18px"><b>${temp}</b></p><p>You will choose your own password when you sign in.</p>` });
        result.emailed = true;
      } catch { result.emailed = false; }
    } else if (action === 'reset_password') {
      const temp = `Temp@${crypto.randomInt(100000, 999999)}`;
      await db.query(`UPDATE marslab_schema.users SET password = $1, must_change_password = TRUE, locked_until = NULL, failed_login_attempts = 0, consecutive_failed_logins = 0, updated_at = CURRENT_TIMESTAMP WHERE id = $2`, [await hashPassword(temp), u.id]);
      await db.query('UPDATE marslab_schema.user_sessions SET is_revoked = TRUE WHERE user_id = $1', [u.id]).catch(() => {});
      await db.query('UPDATE marslab_schema.refresh_tokens SET revoked = 1 WHERE user_id = $1', [u.id]).catch(() => {});
      result = { tempPassword: temp };   // shown to the agent once; never written to the ticket
      line = 'Support set a temporary password for you. You will be asked to choose your own at your next sign-in.';
      try {
        const { sendEmail } = await import('../services/emailService.js');
        await sendEmail({ to: u.email, subject: 'RMT — Your temporary password', html: `<p>Hello ${u.full_name},</p><p>Support has set a temporary password for your RMT account (ticket ${t.ticket_no}):</p><p style="font-size:18px"><b>${temp}</b></p><p>You will be asked to choose your own password when you sign in.</p>` });
        result.emailed = true;
      } catch { result.emailed = false; }
    }
    await db.query(`INSERT INTO platform.support_messages (ticket_id, author_type, author_name, body) VALUES ($1,'system','RMT Support',$2)`, [t.id, `${req.masterAdmin.full_name || 'Support'}: ${line}`]);
    await db.query(`UPDATE platform.support_tickets SET user_unread = TRUE, updated_at = CURRENT_TIMESTAMP, status = CASE WHEN status = 'open' THEN 'in_progress' ELSE status END, assigned_to = COALESCE(assigned_to, $2) WHERE id = $1`, [t.id, req.masterAdmin.id]);
    await notifyUser(t, `Support updated: ${t.ticket_no}`, line);
    await audit(req, `support.fix.${action}`, t, { userId: u.id, userEmail: u.email });
    res.json({ success: true, message: line, ...result });
  } catch (err) {
    console.error('[support fix]', err.message);
    res.status(500).json({ error: 'The fix could not be applied.' });
  }
});

// ── Support agents (restricted platform accounts) ───────────────────────────────────────────────────────────
router.get('/agents', ownerOnly, async (req, res) => {
  const { rows } = await db.query(`SELECT id, email, username, full_name, is_active, last_login_at, created_at FROM platform.master_admins WHERE role = 'support_agent' ORDER BY created_at`);
  res.json(rows);
});

router.post('/agents', ownerOnly, async (req, res) => {
  try {
    const email = clean(req.body?.email, 255).toLowerCase();
    const fullName = clean(req.body?.fullName, 255);
    const username = clean(req.body?.username || email.split('@')[0], 100).toLowerCase().replace(/[^a-z0-9._-]/g, '');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || fullName.length < 2 || username.length < 3) return res.status(400).json({ error: 'Please enter a name and a valid email address.' });
    const temp = `Sup@${crypto.randomInt(100000, 999999)}x`;
    const { rows: [a] } = await db.query(
      `INSERT INTO platform.master_admins (email, username, password_hash, full_name, role) VALUES ($1,$2,$3,$4,'support_agent') RETURNING id, email, username, full_name`,
      [email, username, await bcrypt.hash(temp, 12), fullName]);
    await logPlatformAudit(req.masterAdmin.id, req.masterAdmin.email, 'support.agent_created', { targetType: 'master_admin', targetId: a.id, after: { email }, ip: req.ip, userAgent: req.headers['user-agent'] });
    res.status(201).json({ ...a, tempPassword: temp });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'That email or username is already used.' });
    console.error('[support agent]', err.message);
    res.status(500).json({ error: 'Could not create the agent.' });
  }
});

router.post('/agents/:id/active', ownerOnly, async (req, res) => {
  const active = Boolean(req.body?.active);
  const { rowCount } = await db.query(`UPDATE platform.master_admins SET is_active = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1 AND role = 'support_agent'`, [req.params.id, active]);
  if (!rowCount) return res.status(404).json({ error: 'Agent not found.' });
  if (!active) await db.query('UPDATE platform.master_admin_sessions SET revoked = TRUE WHERE admin_id = $1', [req.params.id]);
  res.json({ success: true });
});

export default router;
