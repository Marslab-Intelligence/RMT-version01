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
import { authenticateMasterAdmin } from './platformMiddleware.js';
import { startEnrolment, confirmEnrolment, resetMfa, regenerateBackupCodes } from '../services/mfaService.js';

const router = Router();

const SESSION_DURATION_MS = 4 * 60 * 60 * 1000; // 4 hours per spec
const MAX_FAILED_LOGINS = 5;
const LOCKOUT_DURATION_MINUTES = 30;

// ── Helpers ───────────────────────────────────────────────────────────────────

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

async function hashPassword(plain) {
  try {
    const argon2 = await import('argon2');
    return argon2.hash(plain, { type: argon2.argon2id });
  } catch {
    return bcrypt.hash(plain, 12);
  }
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

    // Verify the authenticator code (shared implementation: clock tolerance, replay protection, lockout)
    let totpOk = false;
    try {
      const { verifyCode } = await import('../services/mfaService.js');
      const result = await verifyCode('master', admin.id, code);
      if (result.locked) return res.status(429).json({ error: result.error });
      totpOk = result.valid;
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

// ── GET /api/platform/auth/me (Current Master Admin Profile) ─────────────────
router.get('/me', authenticateMasterAdmin, async (req, res) => {
  const a = req.masterAdmin;
  try {
    const { rows } = await db.query(
      `SELECT id, email, username, full_name, avatar_url, phone, totp_enabled, totp_verified_at, role,
              last_login_at, last_login_ip, ip_allowlist, created_at, updated_at
       FROM platform.master_admins WHERE id = $1`,
      [a.id]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Master admin not found.' });
    const admin = rows[0];

    return res.json({
      id: admin.id,
      email: admin.email,
      username: admin.username,
      fullName: admin.full_name,
      platformRole: admin.role || 'owner',
      avatarUrl: admin.avatar_url,
      phone: admin.phone,
      totpEnabled: admin.totp_enabled,
      totpVerifiedAt: admin.totp_verified_at,
      lastLoginAt: admin.last_login_at,
      lastLoginIp: admin.last_login_ip,
      ipAllowlistEnabled: admin.ip_allowlist && admin.ip_allowlist.length > 0,
      createdAt: admin.created_at,
    });
  } catch (err) {
    console.error('[platform/auth/me]', err);
    return res.status(500).json({ error: 'Failed to retrieve profile.' });
  }
});

// ── GET /api/platform/auth/settings (Full Master Settings & Sessions) ────────
router.get('/settings', authenticateMasterAdmin, async (req, res) => {
  const a = req.masterAdmin;
  try {
    const { rows } = await db.query(
      `SELECT id, email, username, full_name, avatar_url, phone, totp_enabled, totp_verified_at,
              last_login_at, last_login_ip, ip_allowlist, created_at, updated_at
       FROM platform.master_admins WHERE id = $1`,
      [a.id]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Master admin not found.' });
    const admin = rows[0];

    const { rows: sessions } = await db.query(
      `SELECT id, ip_address, user_agent, last_used_at, expires_at, created_at,
              (id = $2) AS is_current
       FROM platform.master_admin_sessions
       WHERE admin_id = $1 AND revoked = FALSE AND expires_at > CURRENT_TIMESTAMP
       ORDER BY last_used_at DESC LIMIT 10`,
      [admin.id, req.platformSessionId || null]
    );

    return res.json({
      admin: {
        id: admin.id,
        email: admin.email,
        username: admin.username,
        fullName: admin.full_name,
        avatarUrl: admin.avatar_url,
        phone: admin.phone,
        totpEnabled: admin.totp_enabled,
        totpVerifiedAt: admin.totp_verified_at,
        lastLoginAt: admin.last_login_at,
        lastLoginIp: admin.last_login_ip,
        ipAllowlist: admin.ip_allowlist || [],
        createdAt: admin.created_at,
      },
      sessions: sessions.map(s => ({
        id: s.id,
        ip: s.ip_address,
        userAgent: s.user_agent,
        lastUsedAt: s.last_used_at,
        expiresAt: s.expires_at,
        createdAt: s.created_at,
        isCurrent: Boolean(s.is_current),
      })),
    });
  } catch (err) {
    console.error('[platform/auth/settings]', err);
    return res.status(500).json({ error: 'Failed to retrieve settings.' });
  }
});

// ── PUT /api/platform/auth/profile (Update Name, Photo, Phone) ────────────────
router.put('/profile', authenticateMasterAdmin, async (req, res) => {
  const admin = req.masterAdmin;
  const { fullName, avatarUrl, phone } = req.body || {};

  if (!fullName || typeof fullName !== 'string' || fullName.trim().length < 2) {
    return res.status(400).json({ error: 'Full name is required and must be at least 2 characters.' });
  }

  const cleanName = fullName.trim();
  const cleanPhone = phone ? String(phone).trim() : null;
  const cleanAvatar = avatarUrl !== undefined ? (avatarUrl ? String(avatarUrl).trim() : null) : undefined;

  try {
    const { rows } = await db.query(
      `UPDATE platform.master_admins
       SET full_name = $2,
           avatar_url = COALESCE($3, avatar_url),
           phone = $4,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1
       RETURNING id, email, username, full_name, avatar_url, phone, totp_enabled`,
      [admin.id, cleanName, cleanAvatar, cleanPhone]
    );

    await logAudit(admin.id, admin.email, 'master_admin.profile_updated', {
      after: { fullName: cleanName, phone: cleanPhone, hasAvatar: Boolean(rows[0].avatar_url) },
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });

    return res.json({
      success: true,
      message: 'Master Administrator profile updated successfully.',
      admin: {
        id: rows[0].id,
        email: rows[0].email,
        username: rows[0].username,
        fullName: rows[0].full_name,
        avatarUrl: rows[0].avatar_url,
        phone: rows[0].phone,
        totpEnabled: rows[0].totp_enabled,
      },
    });
  } catch (err) {
    console.error('[platform/auth/profile]', err);
    return res.status(500).json({ error: 'Failed to update profile.' });
  }
});

// ── POST /api/platform/auth/change-password (Change Master Admin Password) ────
router.post('/change-password', authenticateMasterAdmin, async (req, res) => {
  const admin = req.masterAdmin;
  const { currentPassword, newPassword } = req.body || {};

  if (!currentPassword || !newPassword) {
    return res.status(400).json({ error: 'Current password and new password are required.' });
  }

  if (typeof newPassword !== 'string' || newPassword.length < 12) {
    return res.status(400).json({ error: 'New password must be at least 12 characters long.' });
  }

  if (newPassword.toLowerCase() === admin.email.toLowerCase() || newPassword.toLowerCase() === admin.username.toLowerCase()) {
    return res.status(400).json({ error: 'Password cannot contain or match your email or username.' });
  }

  try {
    const { rows } = await db.query(
      `SELECT password_hash FROM platform.master_admins WHERE id = $1`,
      [admin.id]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Master admin not found.' });

    const passwordOk = await verifyPassword(currentPassword, rows[0].password_hash);
    if (!passwordOk) {
      return res.status(400).json({ error: 'Current password is incorrect.' });
    }

    const samePassword = await verifyPassword(newPassword, rows[0].password_hash);
    if (samePassword) {
      return res.status(400).json({ error: 'New password must be different from current password.' });
    }

    const newHash = await hashPassword(newPassword);
    await db.query(
      `UPDATE platform.master_admins
       SET password_hash = $2, failed_logins = 0, locked_until = NULL, updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [admin.id, newHash]
    );

    // Revoke all other sessions for security
    await db.query(
      `UPDATE platform.master_admin_sessions
       SET revoked = TRUE, revoked_at = CURRENT_TIMESTAMP
       WHERE admin_id = $1 AND ($2::uuid IS NULL OR id != $2::uuid)`,
      [admin.id, req.platformSessionId || null]
    );

    await logAudit(admin.id, admin.email, 'master_admin.password_changed', {
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });

    return res.json({ success: true, message: 'Password updated successfully. Other sessions have been revoked.' });
  } catch (err) {
    console.error('[platform/auth/change-password]', err);
    return res.status(500).json({ error: 'Failed to update password.' });
  }
});

// ── POST /api/platform/auth/mfa/setup (Generate QR code & Secret) ─────────────
router.post('/mfa/setup', authenticateMasterAdmin, async (req, res) => {
  const admin = req.masterAdmin;
  try {
    const result = await startEnrolment('master', admin.id, {
      email: admin.email,
      issuer: 'MarsLab Platform',
      fresh: true,
    });
    return res.json({
      qrCodeUrl: result.qrCodeUrl,
      manualKey: result.manualKey,
      issuer: result.issuer,
    });
  } catch (err) {
    console.error('[platform/auth/mfa/setup]', err);
    return res.status(500).json({ error: err.message || 'Failed to start MFA setup.' });
  }
});

// ── POST /api/platform/auth/mfa/confirm (Confirm Code & Activate MFA) ─────────
router.post('/mfa/confirm', authenticateMasterAdmin, async (req, res) => {
  const admin = req.masterAdmin;
  const { code } = req.body || {};
  if (!code) return res.status(400).json({ error: 'Authenticator 6-digit code is required.' });

  try {
    const result = await confirmEnrolment('master', admin.id, code);
    if (!result.ok) {
      return res.status(400).json({ error: result.error || 'Invalid code.' });
    }

    await logAudit(admin.id, admin.email, 'master_admin.mfa_enrolled', {
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });

    return res.json({
      success: true,
      backupCodes: result.backupCodes || [],
      message: 'Two-Factor Authentication successfully enabled.',
    });
  } catch (err) {
    console.error('[platform/auth/mfa/confirm]', err);
    return res.status(500).json({ error: 'Failed to verify MFA code.' });
  }
});

// ── POST /api/platform/auth/mfa/disable (Disable MFA with password check) ─────
router.post('/mfa/disable', authenticateMasterAdmin, async (req, res) => {
  const admin = req.masterAdmin;
  const { password } = req.body || {};
  if (!password) return res.status(400).json({ error: 'Current password is required to disable Two-Factor Authentication.' });

  try {
    const { rows } = await db.query(
      `SELECT password_hash FROM platform.master_admins WHERE id = $1`,
      [admin.id]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Master admin not found.' });

    const passwordOk = await verifyPassword(password, rows[0].password_hash);
    if (!passwordOk) {
      return res.status(400).json({ error: 'Incorrect password.' });
    }

    await resetMfa('master', admin.id);

    await logAudit(admin.id, admin.email, 'master_admin.mfa_disabled', {
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });

    return res.json({
      success: true,
      message: 'Two-Factor Authentication has been disabled.',
    });
  } catch (err) {
    console.error('[platform/auth/mfa/disable]', err);
    return res.status(500).json({ error: 'Failed to disable MFA.' });
  }
});

// ── POST /api/platform/auth/mfa/backup-codes/regenerate ────────────────────────
router.post('/mfa/backup-codes/regenerate', authenticateMasterAdmin, async (req, res) => {
  const admin = req.masterAdmin;
  const { password } = req.body || {};
  if (!password) return res.status(400).json({ error: 'Current password is required to regenerate backup codes.' });

  try {
    const { rows } = await db.query(
      `SELECT password_hash, totp_enabled FROM platform.master_admins WHERE id = $1`,
      [admin.id]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Master admin not found.' });
    if (!rows[0].totp_enabled) return res.status(400).json({ error: 'Two-Factor Authentication is not enabled.' });

    const passwordOk = await verifyPassword(password, rows[0].password_hash);
    if (!passwordOk) {
      return res.status(400).json({ error: 'Incorrect password.' });
    }

    const backupCodes = await regenerateBackupCodes('master', admin.id);

    await logAudit(admin.id, admin.email, 'master_admin.backup_codes_regenerated', {
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });

    return res.json({
      success: true,
      backupCodes,
      message: 'New backup codes generated.',
    });
  } catch (err) {
    console.error('[platform/auth/mfa/backup-codes/regenerate]', err);
    return res.status(500).json({ error: 'Failed to regenerate backup codes.' });
  }
});

// ── POST /api/platform/auth/sessions/revoke-others ────────────────────────────
router.post('/sessions/revoke-others', authenticateMasterAdmin, async (req, res) => {
  const admin = req.masterAdmin;
  const currentSessionId = req.platformSessionId;
  try {
    await db.query(
      `UPDATE platform.master_admin_sessions
       SET revoked = TRUE, revoked_at = CURRENT_TIMESTAMP
       WHERE admin_id = $1 AND ($2::uuid IS NULL OR id != $2::uuid) AND revoked = FALSE`,
      [admin.id, currentSessionId || null]
    );

    await logAudit(admin.id, admin.email, 'master_admin.sessions_revoked', {
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });

    return res.json({ success: true, message: 'All other active sessions have been terminated.' });
  } catch (err) {
    console.error('[platform/auth/sessions/revoke-others]', err);
    return res.status(500).json({ error: 'Failed to revoke sessions.' });
  }
});

export { logAudit as logPlatformAudit };
export default router;
