// Notification engine: one call, many channels. Respects each user's preferences, only reaches people who may see the
// record, batches into digests, tracks delivery and reads, and never lets a delivery failure break the caller.
import crypto from 'crypto';
import axios from 'axios';
import db from '../../db.js';
import { getTenantId, runWithTenantContext } from '../../context/tenantContext.js';
import { isRecordVisibleToUser } from '../../utils/scope.js';
import { sendEmail } from '../emailService.js';
import { sendTeamsNotification } from '../teamsService.js';
import { decryptSecret, encryptSecret } from '../../utils/crypto.js';
import { EVENTS, render } from './events.js';

const SECRET = process.env.ENCRYPTION_KEY || process.env.JWT_SECRET || 'rmt_saas_default_encryption_secret_key_32_chars';
const tid = () => getTenantId();
export const baseUrl = () => (process.env.APP_URL || process.env.FRONTEND_URL || 'http://localhost:3001').replace(/\/+$/, '');
export const openToken = (id) => `${id}.${crypto.createHmac('sha256', SECRET).update(`open:${id}`).digest('hex').slice(0, 24)}`;
export const checkOpenToken = (tok) => { const [id, sig] = String(tok).split('.'); return id && sig && openToken(id) === `${id}.${sig}` ? Number(id) : null; };

async function templates(event) {
  const { rows } = await db.query('SELECT channel, subject, body FROM notification_templates WHERE event_type = $1', [event]);
  const t = Object.fromEntries(rows.map(r => [r.channel, r]));
  const d = EVENTS[event];
  return { inapp: t.inapp || d.inapp, email: t.email || d.email, chat: t.chat || d.chat };
}

export async function getPrefs(userId) {
  const { rows } = await db.query('SELECT event_type, inapp, email, digest FROM notification_prefs WHERE user_id = $1', [userId]);
  const saved = Object.fromEntries(rows.map(r => [r.event_type, r]));
  return Object.fromEntries(Object.entries(EVENTS).map(([k, d]) => [k, { inapp: saved[k] ? saved[k].inapp : d.defaults.inapp, email: saved[k] ? saved[k].email : d.defaults.email, digest: saved[k]?.digest || d.digest || 'instant' }]));
}

async function logRow(o) {
  const { rows } = await db.query(`INSERT INTO notification_log (tenant_id, user_id, event_type, channel, status, subject, body, link, renewal_id, notification_id, dedupe_key, digest, error, sent_at)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) ON CONFLICT DO NOTHING RETURNING id`,
    [tid(), o.userId ?? null, o.event, o.channel, o.status, o.subject?.slice(0, 255) || null, o.body || null, o.link || null, o.renewalId || null, o.notificationId || null, o.dedupeKey || null, o.digest || null, o.error || null, o.status === 'sent' ? new Date() : null]);
  return rows[0]?.id || null;
}

export async function tenantChannels() {
  const { rows: [t] } = await db.query('SELECT teams_webhook_url, team_channel_type, slack_webhook_enc, slack_enabled, broadcast_events FROM tenants WHERE id = $1', [tid()]);
  let slack = null; try { slack = t?.slack_enabled && t.slack_webhook_enc ? decryptSecret(t.slack_webhook_enc) : null; } catch { slack = null; }
  return { teams: t?.team_channel_type !== 'cliq' && t?.teams_webhook_url ? t.teams_webhook_url : null, slack, broadcast: t?.broadcast_events || [] };
}

async function sendSlack(url, text) {
  await axios.post(url, { text }, { timeout: 10000, validateStatus: s => s >= 200 && s < 300 });
}

/**
 * notify('critical_anomaly', { userIds, vars, link, renewalId, dedupeKey })
 * Returns { delivered: {inapp, email, queued, teams, slack}, skipped: [{userId, reason}] }
 */
export async function notify(event, { userIds = [], vars = {}, link = null, renewalId = null, dedupeKey = null } = {}) {
  const def = EVENTS[event]; if (!def) throw new Error(`Unknown notification event: ${event}`);
  const out = { delivered: { inapp: 0, email: 0, queued: 0, teams: 0, slack: 0 }, skipped: [] };
  const tpl = await templates(event);
  const ids = [...new Set(userIds.filter(Boolean))];
  const { rows: users } = ids.length ? await db.query('SELECT id, full_name, email, role, department_id, is_active FROM users WHERE id = ANY($1) AND is_active = true', [ids]) : { rows: [] };
  let record = null;
  if (renewalId) { const { rows } = await db.query('SELECT id, owner, sales_email, department_id, tenant_id FROM renewals WHERE id = $1', [renewalId]); record = rows[0] || null; }
  const { rows: tn } = await db.query('SELECT user_visibility FROM tenants WHERE id = $1', [tid()]);
  const tenant = tn[0] || null;
  const prefsRows = ids.length ? (await db.query('SELECT user_id, inapp, email, digest FROM notification_prefs WHERE event_type = $1 AND user_id = ANY($2)', [event, ids])).rows : [];
  const prefOf = Object.fromEntries(prefsRows.map(p => [p.user_id, p]));
  const dueDate = (v) => (v ? String(v).slice(0, 10) : '');
  const V = Object.fromEntries(Object.entries(vars).map(([k, v]) => [k, k.includes('due') ? dueDate(v) : v]));

  for (const u of users) {
    // permission-aware: never tell someone about a record they cannot open
    if (record && !isRecordVisibleToUser({ ...record, tenant_id: record.tenant_id }, { id: u.id, role: u.role, departmentId: u.department_id, fullName: u.full_name, email: u.email, tenantId: tid() }, tenant)) {
      out.skipped.push({ userId: u.id, reason: 'no access to this record' }); await logRow({ userId: u.id, event, channel: 'inapp', status: 'skipped', subject: 'skipped', renewalId, error: 'No access to this record', dedupeKey: dedupeKey ? `${dedupeKey}:skip` : null }); continue;
    }
    const p = prefOf[u.id] ? { inapp: prefOf[u.id].inapp, email: prefOf[u.id].email, digest: prefOf[u.id].digest } : { inapp: def.defaults.inapp, email: def.defaults.email, digest: def.digest || 'instant' };
    const subject = render(tpl.inapp.subject, V), body = render(tpl.inapp.body, V);
    if (p.inapp && p.digest !== 'off') {
      const key = dedupeKey ? `${dedupeKey}:${new Date().toISOString().slice(0, 10)}` : null;
      const exists = key ? (await db.query(`SELECT 1 FROM notification_log WHERE user_id = $1 AND event_type = $2 AND channel = 'inapp' AND dedupe_key = $3`, [u.id, event, key])).rowCount : 0;
      if (!exists) {
        const { rows: [n] } = await db.query(`INSERT INTO notifications (user_id, title, message, type, link) VALUES ($1,$2,$3,$4,$5) RETURNING id`, [u.id, subject.slice(0, 255), body, def.type, link]);
        await logRow({ userId: u.id, event, channel: 'inapp', status: 'sent', subject, body, link, renewalId, notificationId: n.id, dedupeKey: key });
        out.delivered.inapp++;
      }
    }
    if (p.email && u.email && p.digest !== 'off') {
      const key = dedupeKey ? `${dedupeKey}:${new Date().toISOString().slice(0, 10)}` : null;
      const exists = key ? (await db.query(`SELECT 1 FROM notification_log WHERE user_id = $1 AND event_type = $2 AND channel = 'email' AND dedupe_key = $3`, [u.id, event, key])).rowCount : 0;
      if (!exists) {
        const es = render(tpl.email.subject, V), eb = render(tpl.email.body, V, { html: true });
        if (p.digest === 'instant') {
          const id = await logRow({ userId: u.id, event, channel: 'email', status: 'queued', subject: es, body: eb, link, renewalId, dedupeKey: key });
          if (id) { const r = await deliverEmail(u.email, es, eb, link, id); await db.query(`UPDATE notification_log SET status = $2::text, error = $3, sent_at = CASE WHEN $2::text = 'sent' THEN NOW() END WHERE id = $1`, [id, r.success ? 'sent' : 'failed', r.error || null]); if (r.success) out.delivered.email++; }
        } else { await logRow({ userId: u.id, event, channel: 'email', status: 'queued', subject: es, body: eb, link, renewalId, dedupeKey: key, digest: p.digest }); out.delivered.queued++; }
      }
    }
  }

  // team channels: one post per event, only for events the admin chose to broadcast
  try {
    const ch = await tenantChannels();
    if (ch.broadcast.includes(event) && (!record || true)) {
      const text = render(tpl.chat.body, V);
      const bkey = dedupeKey ? `${dedupeKey}:${new Date().toISOString().slice(0, 10)}` : null;
      for (const [name, url] of [['teams', ch.teams], ['slack', ch.slack]]) {
        if (!url) continue;
        if (bkey && (await db.query(`SELECT 1 FROM notification_log WHERE user_id IS NULL AND event_type = $1 AND channel = $2 AND dedupe_key = $3`, [event, name, bkey])).rowCount) continue;
        try { if (name === 'teams') await sendTeamsNotification(url, text, { title: render(tpl.inapp.subject, V) }); else await sendSlack(url, text); await logRow({ event, channel: name, status: 'sent', subject: render(tpl.inapp.subject, V), body: text, link, renewalId, dedupeKey: null }); out.delivered[name]++; }
        catch (e) { await logRow({ event, channel: name, status: 'failed', subject: render(tpl.inapp.subject, V), body: text, link, renewalId, error: e.message }); }
      }
    }
  } catch (e) { /* channel problems never break the caller */ }
  return out;
}

async function deliverEmail(to, subject, html, link, logId) {
  const pixel = `<img src="${baseUrl()}/api/notify/open/${openToken(logId)}.gif" width="1" height="1" alt="" style="display:none">`;
  const open = link ? `<p><a href="${baseUrl()}${link}">Open in RMT</a></p>` : '';
  if (/@demo\.rmt\.local$/i.test(to)) return { success: true, simulated: true };   // sandbox accounts never leave the building
  try { return await sendEmail({ to, subject, html: `${html}${open}${pixel}` }); } catch (e) { return { success: false, error: e.message }; }
}

/** Daily / weekly digests: one email per person with everything queued for them. */
export async function runDigests(now = new Date()) {
  const { rows } = await db.query(`SELECT l.user_id, u.email, u.full_name, l.digest, array_agg(l.id ORDER BY l.id) AS ids, array_agg(l.subject ORDER BY l.id) AS subjects, array_agg(l.link ORDER BY l.id) AS links
      FROM notification_log l JOIN users u ON u.id = l.user_id WHERE l.status = 'queued' AND l.channel = 'email' AND l.digest IN ('daily','weekly') AND u.is_active GROUP BY l.user_id, u.email, u.full_name, l.digest`);
  let sent = 0;
  for (const r of rows) {
    if (r.digest === 'weekly' && now.getDay() !== 1) continue;
    if (now.getHours() < 8 && !process.env.DIGEST_ANYTIME) continue;
    const items = r.subjects.map((s, i) => `<li>${render('{{s}}', { s }, { html: true })}${r.links[i] ? ` — <a href="${baseUrl()}${r.links[i]}">open</a>` : ''}</li>`).join('');
    const html = `<p>Hi ${render('{{n}}', { n: r.full_name }, { html: true })}, here is your ${r.digest} summary (${r.ids.length} item${r.ids.length === 1 ? '' : 's'}):</p><ul>${items}</ul>`;
    const res = await deliverEmail(r.email, `Your ${r.digest} RMT summary (${r.ids.length})`, html, null, r.ids[0]);
    await db.query(`UPDATE notification_log SET status = $2::text, error = $3, sent_at = CASE WHEN $2::text = 'sent' THEN NOW() END WHERE id = ANY($1)`, [r.ids, res.success ? 'sent' : 'failed', res.error || null]);
    if (res.success) sent++;
  }
  return sent;
}

export const slackEncrypt = (url) => encryptSecret(url);

export async function runDigestsAllTenants() {
  const { rows } = await db.query("SELECT id, slug FROM tenants WHERE status = 'active'");
  for (const t of rows) { try { await runWithTenantContext({ tenantId: t.id, tenantSlug: t.slug }, () => runDigests()); } catch (e) { console.error(`[digests] ${t.slug}: ${e.message}`); } }
}
