/**
 * support.js — tenant side of Support: any signed-in organisation user can raise a ticket and follow it.
 *   POST /api/support/tickets            raise a ticket
 *   GET  /api/support/tickets            my tickets (a Super Admin sees the whole organisation's)
 *   GET  /api/support/tickets/:id        one ticket with its public thread
 *   POST /api/support/tickets/:id/reply  add a message
 *   POST /api/support/tickets/:id/close  mark my ticket as resolved
 * Tickets live in platform.support_tickets and are worked from the Master Console (platform/support.js).
 */
import express from 'express';
import db from '../db.js';
import { authenticateToken } from '../middleware/auth.js';

const router = express.Router();
router.use(authenticateToken);

export const CATEGORIES = ['sign_in', 'renewals', 'quotations', 'email_reminders', 'billing', 'integrations', 'reports', 'bug', 'other'];
const PRIORITIES = ['low', 'normal', 'high', 'urgent'];
const clean = (v, max) => String(v ?? '').replace(/\r/g, '').trim().slice(0, max);
const tid = (req) => req.user.tenantId || req.tenant?.id;
const scopeSql = (req, params) => {
  params.push(tid(req));
  let sql = `t.tenant_id = $${params.length} AND t.source <> 'system'`;   // automatic platform alerts are for the support team only
  if (req.user.role !== 'super_admin') { params.push(req.user.id); sql += ` AND t.user_id = $${params.length}`; }
  return sql;
};

router.post('/tickets', async (req, res) => {
  try {
    const subject = clean(req.body?.subject, 200);
    const description = clean(req.body?.description, 5000);
    const category = CATEGORIES.includes(req.body?.category) ? req.body.category : 'other';
    const priority = PRIORITIES.includes(req.body?.priority) ? req.body.priority : 'normal';
    if (subject.length < 4) return res.status(400).json({ error: 'Please give your request a short title (at least 4 characters).' });
    if (description.length < 10) return res.status(400).json({ error: 'Please describe the problem (at least 10 characters).' });
    // Rate limit: no more than 10 tickets per user per hour
    const { rows: [recent] } = await db.query(`SELECT COUNT(*)::int AS n FROM platform.support_tickets WHERE tenant_id = $1 AND user_id = $2 AND created_at > NOW() - INTERVAL '1 hour'`, [tid(req), req.user.id]);
    if (recent.n >= 10) return res.status(429).json({ error: 'You have raised several tickets in the last hour. Please wait a little or add to an existing ticket.' });
    const { rows: [u] } = await db.query('SELECT full_name, email FROM users WHERE id = $1', [req.user.id]);
    const { rows: [seq] } = await db.query(`SELECT nextval('platform.support_ticket_seq') AS n`);
    const ticketNo = `SUP-${seq.n}`;
    const { rows: [t] } = await db.query(
      `INSERT INTO platform.support_tickets (ticket_no, tenant_id, user_id, user_name, user_email, user_role, category, priority, subject, description, page_url)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id, ticket_no, status, created_at`,
      [ticketNo, tid(req), req.user.id, u?.full_name || null, u?.email || null, req.user.role, category, priority, subject, description, clean(req.body?.pageUrl, 500) || null]);
    await db.query(`INSERT INTO platform.support_messages (ticket_id, author_type, author_name, body) VALUES ($1,'user',$2,$3)`, [t.id, u?.full_name || 'User', description]);
    res.status(201).json(t);
  } catch (err) {
    console.error('[support] create failed:', err.message);
    res.status(500).json({ error: 'Could not raise your ticket. Please try again.' });
  }
});

router.get('/tickets', async (req, res) => {
  try {
    const params = [];
    const where = scopeSql(req, params);
    const { rows } = await db.query(
      `SELECT t.id, t.ticket_no, t.category, t.priority, t.subject, t.status, t.user_name, t.user_unread, t.created_at, t.updated_at,
              (SELECT COUNT(*)::int FROM platform.support_messages m WHERE m.ticket_id = t.id AND NOT m.is_internal) AS messages
         FROM platform.support_tickets t WHERE ${where} ORDER BY t.updated_at DESC LIMIT 200`, params);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: 'Could not load your tickets.' });
  }
});

async function loadOwn(req, id) {
  const params = [id];
  const where = scopeSql(req, params);
  const { rows: [t] } = await db.query(`SELECT t.* FROM platform.support_tickets t WHERE t.id = $1 AND ${where}`, params);
  return t;
}

router.get('/tickets/:id', async (req, res) => {
  try {
    const t = await loadOwn(req, req.params.id);
    if (!t) return res.status(404).json({ error: 'Ticket not found.' });
    const { rows: messages } = await db.query(
      `SELECT id, author_type, author_name, body, created_at FROM platform.support_messages WHERE ticket_id = $1 AND NOT is_internal ORDER BY created_at, id`, [t.id]);
    if (t.user_id === req.user.id && t.user_unread) await db.query('UPDATE platform.support_tickets SET user_unread = FALSE WHERE id = $1', [t.id]);
    res.json({ id: t.id, ticketNo: t.ticket_no, category: t.category, priority: t.priority, subject: t.subject, status: t.status, userName: t.user_name, createdAt: t.created_at, updatedAt: t.updated_at, resolvedAt: t.resolved_at, messages });
  } catch (err) {
    res.status(500).json({ error: 'Could not load this ticket.' });
  }
});

router.post('/tickets/:id/reply', async (req, res) => {
  try {
    const t = await loadOwn(req, req.params.id);
    if (!t) return res.status(404).json({ error: 'Ticket not found.' });
    const body = clean(req.body?.body, 5000);
    if (body.length < 2) return res.status(400).json({ error: 'Please write your message.' });
    const { rows: [u] } = await db.query('SELECT full_name FROM users WHERE id = $1', [req.user.id]);
    await db.query(`INSERT INTO platform.support_messages (ticket_id, author_type, author_name, body) VALUES ($1,'user',$2,$3)`, [t.id, u?.full_name || 'User', body]);
    // A reply re-opens a resolved ticket and tells support there is something new
    await db.query(`UPDATE platform.support_tickets SET support_unread = TRUE, updated_at = CURRENT_TIMESTAMP,
                      status = CASE WHEN status IN ('resolved','closed','waiting_user') THEN 'open' ELSE status END,
                      resolved_at = CASE WHEN status IN ('resolved','closed') THEN NULL ELSE resolved_at END WHERE id = $1`, [t.id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Could not send your message.' });
  }
});

router.post('/tickets/:id/close', async (req, res) => {
  try {
    const t = await loadOwn(req, req.params.id);
    if (!t) return res.status(404).json({ error: 'Ticket not found.' });
    await db.query(`UPDATE platform.support_tickets SET status = 'resolved', resolved_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP, support_unread = TRUE WHERE id = $1`, [t.id]);
    await db.query(`INSERT INTO platform.support_messages (ticket_id, author_type, author_name, body) VALUES ($1,'system','RMT','The user marked this ticket as resolved.')`, [t.id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Could not update the ticket.' });
  }
});

export default router;
