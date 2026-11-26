/**
 * account.js — own-account security (any signed-in user), plus Super Admin ownership hand-over.
 *   POST /api/account/email/request     { newEmail, password }  → 6-digit code sent to the NEW address
 *   POST /api/account/email/confirm     { code }                → email changed, other sessions signed out
 *   POST /api/account/transfer-ownership { fullName, email, password } (Super Admin) → new Super Admin created, this one deactivated
 *   GET  /api/account/sessions          devices signed in
 *   POST /api/account/sessions/revoke-others
 * Any change to a Super Admin's e-mail / ownership raises a ticket in the Master Console so the platform team knows.
 */
import express from 'express';
import crypto from 'crypto';
import db from '../db.js';
import { authenticateToken, requireRole } from '../middleware/auth.js';
import { hashPassword, verifyPassword } from '../utils/passwordPolicy.js';
import { sendEmail } from '../services/emailService.js';
import { logAudit } from '../utils/auditLogger.js';
import { getRemiProfile, saveRemiProfile, validateRemiProfile } from '../services/remiProfile.js';

const router = express.Router();
router.use(authenticateToken);
const REFRESH_COOKIE = process.env.REFRESH_COOKIE_NAME || 'rmt_refresh_token';
const tid = (req) => req.user.tenantId || req.tenant?.id;
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const AVATARS = ['#6366f1', '#8b5cf6', '#ec4899', '#f59e0b', '#10b981', '#3b82f6'];
const bad = (res, s, m) => res.status(s).json({ error: m });

async function notifyMaster(req, user, subject, body) {
  // One shared helper: raises an automatic alert ticket (shown to support only) and emails the platform owners.
  const { raisePlatformAlert } = await import('../services/adminAlerts.js');
  await raisePlatformAlert({ tenantId: tid(req), user, subject, description: body, priority: 'high', category: 'security', ip: req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.socket?.remoteAddress || null });
}
const mail = (to, subject, html) => sendEmail({ to, subject, html }).catch((e) => console.error('[account mail]', e.message));

const remiRole = requireRole('super_admin', 'dept_admin', 'user', 'ceo');

router.get('/remi-profile', remiRole, async (req, res) => {
  if (!req.user.tenantId) return bad(res, 403, 'Tenant access is required.');
  try {
    res.json(await getRemiProfile(req.user));
  } catch (error) {
    console.error('[remi profile] read failed', error.message);
    bad(res, 500, 'Could not load your Remi settings.');
  }
});

router.put('/remi-profile', remiRole, async (req, res) => {
  if (!req.user.tenantId) return bad(res, 403, 'Tenant access is required.');
  let profile;
  try {
    profile = validateRemiProfile(req.body);
  } catch (error) {
    return bad(res, 400, error.message);
  }
  try {
    res.json(await saveRemiProfile(req.user, profile));
  } catch (error) {
    console.error('[remi profile] save failed', error.message);
    bad(res, 500, 'Could not save your Remi settings.');
  }
});

router.post('/email/request', async (req, res) => {
  try {
    const newEmail = String(req.body?.newEmail || '').trim().toLowerCase();
    if (!EMAIL_RE.test(newEmail)) return bad(res, 400, 'Please enter a valid email address.');
    const { rows: [u] } = await db.query('SELECT id, email, password, full_name, role FROM users WHERE id = $1', [req.user.id]);
    if (!u) return bad(res, 404, 'User not found.');
    if (!(await verifyPassword(u.password, String(req.body?.password || ''))).valid) return bad(res, 400, 'Your password is incorrect.');
    if (newEmail === String(u.email).toLowerCase()) return bad(res, 400, 'That is already your email address.');
    const { rows: dup } = await db.query('SELECT 1 FROM users WHERE LOWER(email) = $1 AND id <> $2', [newEmail, u.id]);
    if (dup.length) return bad(res, 409, 'That email address is already used by another account.');
    const { rows: [recent] } = await db.query(`SELECT COUNT(*)::int n FROM email_change_requests WHERE user_id = $1 AND created_at > NOW() - INTERVAL '1 hour'`, [u.id]);
    if (recent.n >= 5) return bad(res, 429, 'Too many attempts. Please try again in an hour.');
    const code = String(crypto.randomInt(100000, 999999));
    await db.query('DELETE FROM email_change_requests WHERE user_id = $1', [u.id]);
    await db.query(`INSERT INTO email_change_requests (tenant_id, user_id, new_email, code_hash, expires_at) VALUES ($1,$2,$3,$4, NOW() + INTERVAL '15 minutes')`, [tid(req), u.id, newEmail, sha(`${u.id}:${code}`)]);
    await mail(newEmail, 'RMT — confirm your new email address', `<p>Hello ${u.full_name},</p><p>Use this code to confirm your new RMT email address:</p><p style="font-size:24px;letter-spacing:4px"><b>${code}</b></p><p>It expires in 15 minutes. If you did not ask for this, ignore this email.</p>`);
    res.json({ sent: true, to: newEmail, ...(process.env.DEMO_INSTANCE === 'true' ? { sandboxCode: code } : {}) });
  } catch (e) { console.error('[email request]', e.message); bad(res, 500, 'Could not start the email change.'); }
});

router.post('/email/confirm', async (req, res) => {
  try {
    const code = String(req.body?.code || '').trim();
    const { rows: [r] } = await db.query('SELECT * FROM email_change_requests WHERE user_id = $1 ORDER BY id DESC LIMIT 1', [req.user.id]);
    if (!r || new Date(r.expires_at) < new Date()) return bad(res, 400, 'That code has expired. Please start again.');
    if (r.attempts >= 5) return bad(res, 429, 'Too many wrong codes. Please start again.');
    if (sha(`${req.user.id}:${code}`) !== r.code_hash) { await db.query('UPDATE email_change_requests SET attempts = attempts + 1 WHERE id = $1', [r.id]); return bad(res, 400, 'That code is not right.'); }
    const { rows: [u] } = await db.query('SELECT id, email, full_name, role FROM users WHERE id = $1', [req.user.id]);
    const { rows: dup } = await db.query('SELECT 1 FROM users WHERE LOWER(email) = $1 AND id <> $2', [r.new_email, u.id]);
    if (dup.length) return bad(res, 409, 'That email address was taken in the meantime.');
    await db.query('UPDATE users SET email = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2', [r.new_email, u.id]);
    await db.query('DELETE FROM email_change_requests WHERE user_id = $1', [u.id]);
    const cur = req.cookies?.[REFRESH_COOKIE]; const h = cur ? sha(cur) : '';
    await db.query(`UPDATE user_sessions SET is_revoked = TRUE WHERE user_id = $1 AND session_token_hash <> $2`, [u.id, h]);
    await db.query(`UPDATE refresh_tokens SET revoked = 1 WHERE user_id = $1 AND token_hash <> $2`, [u.id, h]);
    await logAudit(req, { action: 'user.email_changed', targetType: 'user', targetId: u.id, before: { email: u.email }, after: { email: r.new_email } });
    await mail(u.email, 'RMT — your email address was changed', `<p>Hello ${u.full_name},</p><p>The email on your RMT account was changed to <b>${r.new_email}</b>. If this was not you, contact support immediately.</p>`);
    if (u.role === 'super_admin') await notifyMaster(req, { ...u, email: r.new_email }, 'FYI: Super Admin email changed', `The Super Admin changed their sign-in email from ${u.email} to ${r.new_email} (verified with a code sent to the new address; other devices were signed out).`);
    res.json({ email: r.new_email });
  } catch (e) { console.error('[email confirm]', e.message); bad(res, 500, 'Could not change the email.'); }
});

router.post('/transfer-ownership', async (req, res) => {
  try {
    if (req.user.role !== 'super_admin') return bad(res, 403, 'Only the Super Admin can hand over ownership.');
    const email = String(req.body?.email || '').trim().toLowerCase(); const fullName = String(req.body?.fullName || '').trim().replace(/\s+/g, ' ');
    if (!EMAIL_RE.test(email) || fullName.length < 2) return bad(res, 400, 'Please enter the new owner\'s name and a valid email.');
    const { rows: [me] } = await db.query('SELECT id, email, password, full_name, role FROM users WHERE id = $1', [req.user.id]);
    if (!(await verifyPassword(me.password, String(req.body?.password || ''))).valid) return bad(res, 400, 'Your password is incorrect.');
    if (email === String(me.email).toLowerCase()) return bad(res, 400, 'Choose a different person.');
    const { rows: dup } = await db.query('SELECT 1 FROM users WHERE LOWER(email) = $1', [email]);
    if (dup.length) return bad(res, 409, 'That email already belongs to a user. Use a new email address.');
    let username = email.split('@')[0].toLowerCase().replace(/[^a-z0-9._-]/g, '') || 'owner'; let n = 1; const base = username;
    while ((await db.query('SELECT 1 FROM users WHERE username = $1', [username])).rowCount) username = `${base}_${n++}`;
    const temp = `Temp@${crypto.randomInt(100000, 999999)}`;
    // One active Super Admin per organisation: retire this one first, then create the successor.
    await db.query('UPDATE users SET is_active = FALSE, updated_at = CURRENT_TIMESTAMP WHERE id = $1', [me.id]);
    const { rows: [nu] } = await db.query(
      `INSERT INTO users (username, email, password, full_name, role, avatar_color, is_active, must_change_password, failed_login_attempts, consecutive_failed_logins)
       VALUES ($1,$2,$3,$4,'super_admin',$5,TRUE,TRUE,0,0) RETURNING id, username, email, full_name`,
      [username, email, await hashPassword(temp), fullName, AVATARS[Math.floor(Math.random() * AVATARS.length)]]);
    await db.query('UPDATE user_sessions SET is_revoked = TRUE WHERE user_id = $1', [me.id]);
    await db.query('UPDATE refresh_tokens SET revoked = 1 WHERE user_id = $1', [me.id]);
    await logAudit(req, { action: 'org.ownership_transferred', targetType: 'user', targetId: nu.id, before: { superAdmin: me.email }, after: { superAdmin: email } });
    await mail(email, 'RMT — you are now the Super Admin', `<p>Hello ${fullName},</p><p>${me.full_name} has made you the Super Admin of your organisation's RMT.</p><p>Sign in with <b>${email}</b> and temporary password <b>${temp}</b>. You will be asked to choose your own password.</p>`);
    await notifyMaster(req, me, 'FYI: Super Admin ownership transferred', `${me.full_name} (${me.email}) handed ownership to ${fullName} (${email}). The previous Super Admin account was deactivated.`);
    res.json({ success: true, newOwner: { name: fullName, email }, ...(process.env.DEMO_INSTANCE === 'true' ? { sandboxTempPassword: temp } : {}) });
  } catch (e) { console.error('[transfer]', e.message); bad(res, 500, 'Could not hand over ownership.'); }
});

router.get('/sessions', async (req, res) => {
  const cur = req.cookies?.[REFRESH_COOKIE]; const h = cur ? sha(cur) : '';
  const { rows } = await db.query(`SELECT id, user_agent, ip_address, created_at, last_active_at, (session_token_hash = $2) AS current FROM user_sessions WHERE user_id = $1 AND NOT is_revoked AND expires_at > NOW() ORDER BY last_active_at DESC LIMIT 20`, [req.user.id, h]);
  res.json(rows);
});
router.post('/sessions/revoke-others', async (req, res) => {
  const cur = req.cookies?.[REFRESH_COOKIE]; const h = cur ? sha(cur) : '';
  const r = await db.query(`UPDATE user_sessions SET is_revoked = TRUE WHERE user_id = $1 AND session_token_hash <> $2 AND NOT is_revoked`, [req.user.id, h]);
  await db.query(`UPDATE refresh_tokens SET revoked = 1 WHERE user_id = $1 AND token_hash <> $2`, [req.user.id, h]);
  res.json({ revoked: r.rowCount });
});

export default router;
