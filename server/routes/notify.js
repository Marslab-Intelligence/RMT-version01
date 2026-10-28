import { Router } from 'express';
import db from '../db.js';
import { authenticateToken, requireRole } from '../middleware/auth.js';
import { runWithTenantContext } from '../context/tenantContext.js';
import { EVENTS, CHANNELS, render } from '../services/notify/events.js';
import { notify, getPrefs, tenantChannels, slackEncrypt, checkOpenToken, runDigests } from '../services/notify/engine.js';
import axios from 'axios';

export const notifyRouter = Router();
export const openRouter = Router();
const anyRole = requireRole('super_admin', 'dept_admin', 'user');
const owner = requireRole('super_admin');
const wrap = (fn) => async (req, res) => { try { await fn(req, res); } catch (e) { if (e.status) return res.status(e.status).json({ error: e.message }); console.error('[notify]', e); res.status(500).json({ error: 'Something went wrong.' }); } };
const SAMPLE = { client: 'Acme Corp', rule: 'Large renewal needs approval', stage: 'Renewed', value: '₹6,00,000', requester: 'Priya', decision: 'approved', note: 'Looks good', action: 'Send a formal quotation', reason: 'No quotation has gone out', due: '2026-11-05', priority: 'High', title: '65% discount on quotation Q-104', unique_id: 'RMT-0042', message: 'No quotation 30 days before renewal', days: 12, name: 'Sales CRM', error: 'HTTP 500', field: 'Phone', source: 'CRM', headline: '12 renewals due, ₹21 lakh at risk', html: '<p>Summary…</p>' };

notifyRouter.get('/events', authenticateToken, anyRole, (req, res) => res.json({ channels: CHANNELS, events: Object.fromEntries(Object.entries(EVENTS).map(([k, e]) => [k, { label: e.label, audience: e.audience, defaults: e.defaults, digest: e.digest || 'instant', vars: e.vars }])) }));

notifyRouter.get('/prefs', authenticateToken, anyRole, wrap(async (req, res) => res.json(await getPrefs(req.user.id))));
notifyRouter.put('/prefs', authenticateToken, anyRole, wrap(async (req, res) => {
  const { event, inapp, email, digest } = req.body || {};
  if (!EVENTS[event]) return res.status(400).json({ error: 'Unknown notification type.' });
  if (digest !== undefined && !['instant', 'daily', 'weekly', 'off'].includes(digest)) return res.status(400).json({ error: 'Digest must be instant, daily, weekly or off.' });
  const cur = (await getPrefs(req.user.id))[event];
  const next = { inapp: typeof inapp === 'boolean' ? inapp : cur.inapp, email: typeof email === 'boolean' ? email : cur.email, digest: digest || cur.digest };
  await db.query(`INSERT INTO notification_prefs (tenant_id, user_id, event_type, inapp, email, digest) VALUES ($1,$2,$3,$4,$5,$6)
    ON CONFLICT (tenant_id, user_id, event_type) DO UPDATE SET inapp = EXCLUDED.inapp, email = EXCLUDED.email, digest = EXCLUDED.digest, updated_at = NOW()`, [req.user.tenantId, req.user.id, event, next.inapp, next.email, next.digest]);
  res.json(await getPrefs(req.user.id));
}));

// ── templates ───────────────────────────────────────────────────────────────────
notifyRouter.get('/templates', authenticateToken, owner, wrap(async (req, res) => {
  const { rows } = await db.query('SELECT event_type, channel, subject, body FROM notification_templates');
  const saved = new Map(rows.map(r => [`${r.event_type}:${r.channel}`, r]));
  const out = {};
  for (const [k, e] of Object.entries(EVENTS)) { out[k] = { label: e.label, vars: e.vars }; for (const ch of ['inapp', 'email', 'chat']) { const s = saved.get(`${k}:${ch}`); out[k][ch] = { subject: s ? s.subject : e[ch].subject || null, body: s ? s.body : e[ch].body, custom: !!s }; } }
  res.json(out);
}));
notifyRouter.put('/templates/:event/:channel', authenticateToken, owner, wrap(async (req, res) => {
  const { event, channel } = req.params; const e = EVENTS[event];
  if (!e || !['inapp', 'email', 'chat'].includes(channel)) return res.status(404).json({ error: 'Unknown template.' });
  const body = String(req.body?.body || '').trim(), subject = String(req.body?.subject ?? '').trim().slice(0, 255);
  if (!body || body.length > 8000) return res.status(400).json({ error: 'The message cannot be empty (max 8000 characters).' });
  if (channel !== 'chat' && !subject) return res.status(400).json({ error: 'A subject is required.' });
  const unknown = [...(subject + body).matchAll(/\{\{(\w+)\}\}/g)].map(m => m[1]).filter(v => !e.vars.includes(v));
  if (unknown.length) return res.status(400).json({ error: `Unknown placeholder(s): ${[...new Set(unknown)].map(u => `{{${u}}}`).join(', ')}. You can use: ${e.vars.map(v => `{{${v}}}`).join(', ')}.` });
  if (channel === 'email' && /<script|on\w+\s*=|javascript:/i.test(body)) return res.status(400).json({ error: 'Scripts are not allowed in email templates.' });
  await db.query(`INSERT INTO notification_templates (tenant_id, event_type, channel, subject, body, updated_by) VALUES ($1,$2,$3,$4,$5,$6)
    ON CONFLICT (tenant_id, event_type, channel) DO UPDATE SET subject = EXCLUDED.subject, body = EXCLUDED.body, updated_by = EXCLUDED.updated_by, updated_at = NOW()`, [req.user.tenantId, event, channel, channel === 'chat' ? null : subject, body, req.user.id]);
  res.json({ ok: true });
}));
notifyRouter.delete('/templates/:event/:channel', authenticateToken, owner, wrap(async (req, res) => { await db.query('DELETE FROM notification_templates WHERE event_type = $1 AND channel = $2', [req.params.event, req.params.channel]); res.json({ ok: true }); }));
notifyRouter.post('/templates/preview', authenticateToken, owner, (req, res) => {
  const { subject, body, channel } = req.body || {};
  res.json({ subject: render(subject || '', SAMPLE), body: render(body || '', SAMPLE, { html: channel === 'email' }) });
});

// ── channels ────────────────────────────────────────────────────────────────────
notifyRouter.get('/channels', authenticateToken, owner, wrap(async (req, res) => {
  const ch = await tenantChannels();
  res.json({ teams: { configured: !!ch.teams, note: 'Set the Teams webhook in Channel Integrations.' }, slack: { configured: !!ch.slack }, broadcastEvents: ch.broadcast, events: Object.fromEntries(Object.entries(EVENTS).map(([k, e]) => [k, e.label])) });
}));
const slackOk = (u) => /^https:\/\/hooks\.slack\.com\/(services|workflows|triggers)\//.test(u) || (process.env.FINANCE_ALLOW_LOOPBACK === 'true' && /^http:\/\/127\.0\.0\.1:\d+\//.test(u));
notifyRouter.put('/channels', authenticateToken, owner, wrap(async (req, res) => {
  const b = req.body || {};
  if (b.slack_webhook_url !== undefined && b.slack_webhook_url !== '') { if (!slackOk(String(b.slack_webhook_url))) return res.status(400).json({ error: 'That does not look like a Slack incoming-webhook address (https://hooks.slack.com/services/…).' }); await db.query('UPDATE tenants SET slack_webhook_enc = $2 WHERE id = $1', [req.user.tenantId, slackEncrypt(String(b.slack_webhook_url))]); }
  if (b.slack_webhook_url === '') await db.query('UPDATE tenants SET slack_webhook_enc = NULL, slack_enabled = FALSE WHERE id = $1', [req.user.tenantId]);
  if (typeof b.slack_enabled === 'boolean') await db.query('UPDATE tenants SET slack_enabled = $2 WHERE id = $1', [req.user.tenantId, b.slack_enabled]);
  if (Array.isArray(b.broadcast_events)) await db.query('UPDATE tenants SET broadcast_events = $2 WHERE id = $1', [req.user.tenantId, JSON.stringify(b.broadcast_events.filter(e => EVENTS[e]))]);
  const ch = await tenantChannels(); res.json({ slack: { configured: !!ch.slack }, broadcastEvents: ch.broadcast });
}));
notifyRouter.post('/channels/test', authenticateToken, owner, wrap(async (req, res) => {
  const ch = await tenantChannels();
  if (req.body?.channel === 'slack') { if (!ch.slack) return res.status(400).json({ error: 'Slack is not set up yet.' }); try { await axios.post(ch.slack, { text: '✅ RMT test message — Slack is connected.' }, { timeout: 10000 }); return res.json({ ok: true }); } catch (e) { return res.status(502).json({ error: `Slack said: ${e.response?.status || e.message}` }); } }
  res.status(400).json({ error: 'Only Slack can be tested here. Teams is tested in Channel Integrations.' });
}));

// ── delivery log ────────────────────────────────────────────────────────────────
notifyRouter.get('/log', authenticateToken, anyRole, wrap(async (req, res) => {
  const admin = req.user.role === 'super_admin';
  const params = []; let where = 'TRUE';
  if (!admin) { params.push(req.user.id); where += ` AND l.user_id = $${params.length}`; }
  for (const [q, col] of [['event', 'l.event_type'], ['channel', 'l.channel'], ['status', 'l.status']]) if (req.query[q]) { params.push(String(req.query[q])); where += ` AND ${col} = $${params.length}`; }
  const limit = Math.min(200, parseInt(req.query.limit, 10) || 50);
  const { rows } = await db.query(`SELECT l.id, l.event_type, l.channel, l.status, l.subject, l.link, l.error, l.created_at, l.sent_at, l.read_at, l.digest, u.full_name AS user_name FROM notification_log l LEFT JOIN users u ON u.id = l.user_id WHERE ${where} ORDER BY l.id DESC LIMIT ${limit}`, params);
  const { rows: stats } = await db.query(`SELECT channel, COUNT(*) FILTER (WHERE status = 'sent')::int AS sent, COUNT(*) FILTER (WHERE status = 'failed')::int AS failed, COUNT(*) FILTER (WHERE status = 'queued')::int AS queued, COUNT(*) FILTER (WHERE status = 'sent' AND read_at IS NOT NULL)::int AS read FROM notification_log l WHERE ${where} AND l.status <> 'skipped' AND l.created_at > NOW() - INTERVAL '30 days' GROUP BY channel`, params);
  res.json({ rows, stats });
}));

notifyRouter.post('/test', authenticateToken, anyRole, wrap(async (req, res) => {
  const event = req.body?.event; if (!EVENTS[event]) return res.status(400).json({ error: 'Unknown notification type.' });
  res.json(await notify(event, { userIds: [req.user.id], vars: SAMPLE, link: '/notifications' }));
}));
notifyRouter.post('/digest/run', authenticateToken, owner, wrap(async (req, res) => { process.env.DIGEST_ANYTIME = '1'; try { res.json({ sent: await runDigests(new Date(req.body?.asOf || Date.now())) }); } finally { delete process.env.DIGEST_ANYTIME; } }));

// ── public open-tracking pixel ──────────────────────────────────────────────────
const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
openRouter.get('/:token.gif', async (req, res) => {
  res.set({ 'Content-Type': 'image/gif', 'Cache-Control': 'no-store' });
  try {
    const id = checkOpenToken(req.params.token);
    if (id) await runWithTenantContext({ bypassRls: true }, () => db.query(`UPDATE notification_log SET read_at = COALESCE(read_at, NOW()) WHERE id = $1 AND channel = 'email'`, [id]));
  } catch { /* tracking must never fail the page */ }
  res.send(GIF);
});
