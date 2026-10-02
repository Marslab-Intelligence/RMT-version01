/**
 * platformAuth.js — M7 Master Admin Authentication
 *
 * Endpoints (mounted at /api/platform/auth):
 *   POST /login        — email+password first factor; sets pending-session cookie
 *   POST /totp/verify  — second factor; issues 4-hour bearer token
 *   POST /logout       — revokes current session
 *   GET  /me           — current master admin profile
 *
 * Security:
 *  - Argon2id password verification (falls back to bcrypt during migration)
 *  - TOTP (otplib) mandatory; no route is accessible before TOTP passes
 *  - 4-hour sessions, non-rotating (sessions can be listed and revoked)
 *  - Account lockout: 5 failures → 30 min lock (harder than tenant lock)
 *  - IP allowlist enforcement (per master admin record)
 *  - All login events written to platform.master_audit_logs
 */

import { Router } from 'express';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import db from '../db.js';

const router = Router();

const SESSION_DURATION_MS = 4 * 60 * 60 * 1000; // 4 hours per spec
const MAX_FAILED_LOGINS = 5;
const LOCKOUT_DURATION_MINUTES = 30;

// ── Helpers ───────────────────────────────────────────────────────────────────

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

async function verifyPassword(plain, hash) {
  // Support Argon2id if installed, fallback to bcrypt
  try {
    const argon2 = await import('argon2');
    if (hash.startsWith('$argon2')) {
      return argon2.verify(hash, plain);
    }
  } catch {
    // argon2 not installed; fall through to bcrypt
  }
  return bcrypt.compare(plain, hash);
}

async function logAudit(adminId, adminEmail, action, options = {}) {
  try {
    await db.query(
      `INSERT INTO platform.master_audit_logs
         (admin_id, admin_email, action, target_type, target_id, before_data, after_data, ip_address, user_agent, note)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        adminId,
        adminEmail,
        action,
        options.targetType || null,
        options.targetId || null,
        options.before ? JSON.stringify(options.before) : null,
        options.after ? JSON.stringify(options.after) : null,
        options.ip || null,
        options.userAgent || null,
        options.note || null,
      ]
    );
  } catch (err) {
    console.error('[platformAudit]', err.message);
  }
}

function checkIpAllowlist(allowlist, clientIp) {
  if (!allowlist || allowlist.length === 0) return true; // empty = any IP
  return allowlist.some(allowed => {
    // Simple exact match; CIDR support can be added later via `ip-cidr`
    return allowed === clientIp;
  });
}

// ── POST /api/platform/auth/login ─────────────────────────────────────────────
router.post('/login', async (req, res) => {
  const { email, password } = req.body;
  const ip = req.ip;
  const ua = req.headers['user-agent'];

  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required.' });
  }

  try {
    const { rows } = await db.query(
      `SELECT id, email, username, full_name, password_hash, totp_enabled,
              totp_secret, ip_allowlist, is_active, failed_logins, locked_until
       FROM platform.master_admins
       WHERE LOWER(email) = LOWER($1)`,
      [email.trim()]
    );

    const GENERIC_ERROR = 'Invalid credentials.';

    if (rows.length === 0) {
      // Timing-safe: still verify a dummy hash to prevent user enumeration
      await bcrypt.compare(password, '$2b$10$invalidhashfortimingsafety00000000000000000');
      return res.status(401).json({ error: GENERIC_ERROR });
    }

    const admin = rows[0];

    // IP allowlist check
    if (!checkIpAllowlist(admin.ip_allowlist, ip)) {
      await logAudit(admin.id, admin.email, 'master_admin.login_blocked_ip', { ip, userAgent: ua });
      return res.status(403).json({ error: 'Access from this IP address is not allowed.' });
    }

    // Account lockout check
    if (admin.locked_until && new Date(admin.locked_until) > new Date()) {
      const remaining = Math.ceil((new Date(admin.locked_until) - new Date()) / 60000);
      return res.status(429).json({
        error: `Account temporarily locked. Try again in ${remaining} minute(s).`,
        locked: true,
      });
    }

    if (!admin.is_active) {
      return res.status(403).json({ error: 'Account is deactivated.' });
    }

    const passwordOk = await verifyPassword(password, admin.password_hash);
    if (!passwordOk) {
      const newFailed = admin.failed_logins + 1;
      const lock = newFailed >= MAX_FAILED_LOGINS;
      await db.query(
        `UPDATE platform.master_admins
         SET failed_logins = $2, locked_until = $3, updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [admin.id, newFailed, lock ? new Date(Date.now() + LOCKOUT_DURATION_MINUTES * 60000) : null]
      );
      await logAudit(admin.id, admin.email, 'master_admin.login_failed', { ip, userAgent: ua });
      return res.status(401).json({ error: GENERIC_ERROR });
    }

    // Clear lockout on successful password
    await db.query(
      `UPDATE platform.master_admins SET failed_logins = 0, locked_until = NULL WHERE id = $1`,
      [admin.id]
    );

    // If TOTP is enrolled, issue a short-lived pending-session cookie and require TOTP
    if (admin.totp_enabled && admin.totp_secret) {
      const pendingToken = crypto.randomBytes(32).toString('hex');
      const pendingHash = hashToken(pendingToken);
      const pendingExpiry = new Date(Date.now() + 5 * 60 * 1000); // 5-min window for TOTP

      await db.query(
        `INSERT INTO platform.master_admin_sessions
           (admin_id, token_hash, ip_address, user_agent, expires_at)
         VALUES ($1, $2, $3, $4, $5)`,
        [admin.id, pendingHash, ip, ua, pendingExpiry]
      );

      // HttpOnly cookie carrying the pending token
      res.cookie('platform_pending', pendingToken, {
        httpOnly: true,
        secure: req.secure || req.headers['x-forwarded-proto'] === 'https',
        sameSite: 'Strict',
        maxAge: 5 * 60 * 1000,
        path: '/api/platform/auth/totp',
      });

      return res.json({
        requireTotp: true,
        adminId: admin.id,
        message: 'Password accepted. Please provide your TOTP code.',
      });
    }

    // TOTP not yet enrolled → return enrollment challenge
    return res.json({
      requireTotpEnrollment: true,
      adminId: admin.id,
      message: 'TOTP enrollment required before access is granted.',
    });
  } catch (err) {
    console.error('[platform/auth/login]', err);
    return res.status(500).json({ error: 'Login failed.' });
  }
});

// ── POST /api/platform/auth/totp/verify ──────────────────────────────────────
router.post('/totp/verify', async (req, res) => {
  const { adminId, code } = req.body;
  const pendingToken = req.cookies?.platform_pending;
  const ip = req.ip;
  const ua = req.headers['user-agent'];

  if (!adminId || !code || !pendingToken) {
    return res.status(400).json({ error: 'adminId, code, and pending session cookie are required.' });
  }

  try {
    // Validate the pending session
    const pendingHash = hashToken(pendingToken);
    const { rows: sessionRows } = await db.query(
      `SELECT id, admin_id, expires_at, revoked FROM platform.master_admin_sessions
       WHERE token_hash = $1`,
      [pendingHash]
    );

    if (
      sessionRows.length === 0 ||
      sessionRows[0].revoked ||
      new Date(sessionRows[0].expires_at) < new Date() ||
      sessionRows[0].admin_id !== adminId
    ) {
      return res.status(401).json({ error: 'Invalid or expired pending session.' });
    }

    // Fetch admin with TOTP secret
    const { rows: adminRows } = await db.query(
      `SELECT id, email, username, full_name, totp_secret, is_active
       FROM platform.master_admins WHERE id = $1`,
      [adminId]
    );

    if (adminRows.length === 0 || !adminRows[0].is_active) {
      return res.status(403).json({ error: 'Account not found or deactivated.' });
    }

    const admin = adminRows[0];

    // Verify TOTP code
    let totpOk = false;
    try {
      const { totp } = await import('otplib');
      // Decrypt secret (AES-256-GCM if it starts with 'enc:')
      let secret = admin.totp_secret;
      if (secret && secret.startsWith('enc:')) {
        const { decrypt } = await import('../utils/crypto.js');
        secret = decrypt(secret.slice(4));
      }
      totp.options = { window: 1 }; // ±1 step (30s)
      totpOk = totp.check(code, secret);
    } catch (totpErr) {
      console.error('[totp verify]', totpErr.message);
      return res.status(500).json({ error: 'TOTP verification failed.' });
    }

    if (!totpOk) {
      await logAudit(admin.id, admin.email, 'master_admin.totp_failed', { ip, userAgent: ua });
      return res.status(401).json({ error: 'Invalid TOTP code.' });
    }

    // Revoke the pending session
    await db.query(
      `UPDATE platform.master_admin_sessions SET revoked = TRUE, revoked_at = CURRENT_TIMESTAMP WHERE token_hash = $1`,
      [pendingHash]
    );

    // Issue a full 4-hour session token
    const sessionToken = crypto.randomBytes(48).toString('hex');
    const sessionHash = hashToken(sessionToken);
    const sessionExpiry = new Date(Date.now() + SESSION_DURATION_MS);

    await db.query(
      `INSERT INTO platform.master_admin_sessions
         (admin_id, token_hash, ip_address, user_agent, expires_at)
       VALUES ($1, $2, $3, $4, $5)`,
      [admin.id, sessionHash, ip, ua, sessionExpiry]
    );

    // Update last_login
    await db.query(
      `UPDATE platform.master_admins
       SET last_login_at = CURRENT_TIMESTAMP, last_login_ip = $2, updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [admin.id, ip]
    );

    // Clear pending cookie
    res.clearCookie('platform_pending', { path: '/api/platform/auth/totp' });

    await logAudit(admin.id, admin.email, 'master_admin.login_success', { ip, userAgent: ua });

    return res.json({
      token: sessionToken,
      expiresAt: sessionExpiry.toISOString(),
      admin: {
        id: admin.id,
        email: admin.email,
        username: admin.username,
        fullName: admin.full_name,
      },
    });
  } catch (err) {
    console.error('[platform/auth/totp/verify]', err);
    return res.status(500).json({ error: 'TOTP verification failed.' });
  }
});

// ── POST /api/platform/auth/logout ───────────────────────────────────────────
router.post('/logout', async (req, res) => {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) return res.status(200).json({ message: 'Logged out.' });

  try {
    const hash = hashToken(token);
    await db.query(
      `UPDATE platform.master_admin_sessions
       SET revoked = TRUE, revoked_at = CURRENT_TIMESTAMP
       WHERE token_hash = $1`,
      [hash]
    );
    return res.json({ message: 'Logged out successfully.' });
  } catch (err) {
    console.error('[platform/auth/logout]', err);
    return res.status(500).json({ error: 'Logout failed.' });
  }
});

// ── GET /api/platform/auth/me ─────────────────────────────────────────────────
router.get('/me', async (req, res) => {
  if (!req.masterAdmin) return res.status(401).json({ error: 'Unauthorized.' });
  const a = req.masterAdmin;
  return res.json({
    id: a.id,
    email: a.email,
    username: a.username,
    fullName: a.full_name,
    totpEnabled: a.totp_enabled,
    lastLoginAt: a.last_login_at,
    lastLoginIp: a.last_login_ip,
    ipAllowlistEnabled: a.ip_allowlist && a.ip_allowlist.length > 0,
  });
});

export { logAudit as logPlatformAudit };
export default router;
