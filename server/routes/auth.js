import { Router } from 'express';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import db from '../db.js';
import { authenticateToken } from '../middleware/auth.js';
import { logUserSessionLocation } from '../utils/geoIp.js';
import { hashPassword, verifyPassword, validatePasswordStrength } from '../utils/passwordPolicy.js';
import { setupMfaForUser, verifyMfaTokenOrBackup } from '../services/mfaService.js';
import { logAudit } from '../utils/auditLogger.js';
import { sendEmail } from '../services/emailService.js';
import dotenv from 'dotenv';
dotenv.config();

const router = Router();

// ============================================================
// SECURITY: Enforce strong secrets — refuse to start with defaults
// ============================================================
if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  throw new Error('JWT_SECRET environment variable is missing or too short (must be at least 32 characters). Refusing to start.');
}
if (!process.env.REFRESH_SECRET || process.env.REFRESH_SECRET.length < 32) {
  throw new Error('REFRESH_SECRET environment variable is missing or too short (must be at least 32 characters). Refusing to start.');
}

const JWT_SECRET = process.env.JWT_SECRET;
const REFRESH_SECRET = process.env.REFRESH_SECRET;

// ==========================================
// REFRESH TOKEN & SESSION HELPERS
// ==========================================

export async function issueRefreshToken(userId, tenantId = null, req = null) {
  let resolvedTenantId = tenantId;
  if (!resolvedTenantId) {
    try {
      const { getTenantId } = await import('../context/tenantContext.js');
      resolvedTenantId = getTenantId();
    } catch (_) {}
  }
  if (!resolvedTenantId) {
    const { rows } = await db.query('SELECT tenant_id FROM users WHERE id = $1', [userId]);
    resolvedTenantId = rows[0]?.tenant_id || 'a1cec6b9-e5cc-407c-a7ef-b1ab1c2f3954';
  }

  // Generate a unique refresh token (signed JWT containing userId + random jti)
  const jti = crypto.randomBytes(32).toString('hex');
  const refreshToken = jwt.sign(
    { id: userId, tenantId: resolvedTenantId, jti },
    REFRESH_SECRET,
    { expiresIn: '30d' }
  );

  // Store SHA-256 hash
  const tokenHash = crypto.createHash('sha256').update(refreshToken).digest('hex');

  // Set expires_at to 30 days from now (D-07 & Section 5.3)
  const expiresAt = new Date();
  expiresAt.setDate(expiresAt.getDate() + 30);

  await db.query(
    `INSERT INTO refresh_tokens (user_id, token_hash, expires_at, tenant_id)
     VALUES ($1, $2, $3, $4)`,
    [userId, tokenHash, expiresAt, resolvedTenantId]
  );

  // Register in user_sessions table for active devices management (Section 5.3)
  const ipAddress = req?.headers?.['x-forwarded-for']?.split(',')[0]?.trim() || req?.socket?.remoteAddress || null;
  const userAgent = req?.headers?.['user-agent'] || null;

  try {
    await db.query(`
      INSERT INTO user_sessions (tenant_id, user_id, session_token_hash, user_agent, ip_address, expires_at)
      VALUES ($1, $2, $3, $4, $5, $6)
      ON CONFLICT (session_token_hash) DO NOTHING
    `, [resolvedTenantId, userId, tokenHash, userAgent, ipAddress, expiresAt]);
  } catch (_) {}

  return refreshToken;
}

/**
 * Sets the refresh token as an HttpOnly, Secure, SameSite=Strict cookie (Section 5.3).
 */
function setRefreshCookie(res, refreshToken, req = null) {
  const isHttps = req?.secure || req?.headers?.['x-forwarded-proto'] === 'https' || process.env.NODE_ENV === 'production';
  res.cookie('rmt_refresh_token', refreshToken, {
    httpOnly: true,
    secure: Boolean(isHttps),
    sameSite: 'strict',
    maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days
    path: '/api/auth',
  });
}

async function fetchScopeNames(departmentId, categoryId) {
  const [deptRes, catRes] = await Promise.all([
    departmentId ? db.query('SELECT name FROM departments WHERE id = $1', [departmentId]) : Promise.resolve({ rows: [] }),
    categoryId ? db.query('SELECT name FROM categories WHERE id = $1', [categoryId]) : Promise.resolve({ rows: [] }),
  ]);
  return {
    departmentName: deptRes.rows[0]?.name ?? null,
    categoryName: catRes.rows[0]?.name ?? null,
  };
}

export function issueSession(user) {
  return jwt.sign(
    {
      id: user.id,
      username: user.username,
      role: user.role,
      fullName: user.full_name,
      email: user.email,
      departmentId: user.department_id ?? null,
      categoryId: user.category_id ?? null,
      tenantId: user.tenant_id ?? null,
    },
    JWT_SECRET,
    { expiresIn: '15m' } // 15 minutes access token lifetime (D-07)
  );
}

// ==========================================
// STANDARD LOGIN (Section 5.1, 5.2, 5.3)
// ==========================================

// POST /api/auth/login { email, username, password, mfaCode }
router.post('/login', async (req, res) => {
  const { email, username, password, mfaCode } = req.body || {};
  const identifier = (email || username || '').trim();

  if (!identifier || !password) {
    return res.status(400).json({ error: 'Email/username and password are required.' });
  }

  try {
    const tenantId = req.tenant?.id;
    let userQuery = `
      SELECT id, username, email, password, full_name, role, department_id, category_id,
             avatar_color, is_active, failed_login_attempts, consecutive_failed_logins,
             locked_until, tenant_id
      FROM users
      WHERE (LOWER(email) = LOWER($1) OR LOWER(username) = LOWER($1))
    `;
    const queryParams = [identifier];
    if (tenantId) {
      userQuery += ' AND tenant_id = $2';
      queryParams.push(tenantId);
    }
    const { rows } = await db.query(userQuery, queryParams);
    const user = rows[0];

    // D-06 & Section 5.3: Account lockout check with exponential backoff
    if (user && user.locked_until && new Date(user.locked_until) > new Date()) {
      const remainingMinutes = Math.max(1, Math.ceil((new Date(user.locked_until).getTime() - Date.now()) / (1000 * 60)));
      return res.status(401).json({
        error: `Account is temporarily locked due to too many failed attempts. Please try again in ${remainingMinutes} minute(s).`
      });
    }

    // Timing-safe password check
    const hashToCompare = user ? user.password : '$2a$10$C6UzMDM.H6dfI/f/IKcEeOxsHqrTQMkQhbeQiTLwj7WdU1XTNjSyi';
    const { valid: passwordMatches, needsUpgrade } = await verifyPassword(hashToCompare, password);

    if (!user || !passwordMatches) {
      if (user) {
        const attempts = (user.failed_login_attempts || 0) + 1;
        const consecutive = (user.consecutive_failed_logins || 0) + 1;

        // Exponential lockout: 5 attempts -> 15m, 6 -> 30m, 7 -> 60m, 8+ -> 120m (up to 24h)
        let lockInterval = null;
        if (attempts >= 8) {
          lockInterval = '120 minutes';
        } else if (attempts === 7) {
          lockInterval = '60 minutes';
        } else if (attempts === 6) {
          lockInterval = '30 minutes';
        } else if (attempts >= 5) {
          lockInterval = '15 minutes';
        }

        if (lockInterval) {
          await db.query(
            `UPDATE users 
             SET failed_login_attempts = $1, 
                 consecutive_failed_logins = $2, 
                 locked_until = CURRENT_TIMESTAMP + INTERVAL '${lockInterval}' 
             WHERE id = $3`,
            [attempts, consecutive, user.id]
          );
          await logAudit(req, {
            action: 'user.account_locked',
            targetType: 'user',
            targetId: user.id,
            after: { attempts, lockInterval }
          });
        } else {
          await db.query(
            `UPDATE users SET failed_login_attempts = $1, consecutive_failed_logins = $2 WHERE id = $3`,
            [attempts, consecutive, user.id]
          );
        }
      }
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    if (!user.is_active) {
      return res.status(403).json({ error: 'Your account has been deactivated. Please contact administrator.' });
    }

    // Section 5.1: Transparent upgrade of legacy bcrypt hashes to Argon2id
    if (needsUpgrade) {
      try {
        const newArgonHash = await hashPassword(password);
        await db.query('UPDATE users SET password = $1 WHERE id = $2', [newArgonHash, user.id]);
        console.log(`🔒 Upgraded password hash to Argon2id for user ${user.email}`);
      } catch (upgradeErr) {
        console.warn('Failed to upgrade hash to Argon2id:', upgradeErr.message);
      }
    }

    // ==========================================
    // MFA ENROLMENT & VERIFICATION (Section 5.2)
    // ==========================================
    const { rows: mfaRows } = await db.query(
      'SELECT id, is_enrolled FROM user_mfa_factors WHERE user_id = $1 AND factor_type = $2',
      [user.id, 'totp']
    );
    const mfaFactor = mfaRows[0];
    const isMfaEnrolled = Boolean(mfaFactor?.is_enrolled);

    // If user provided MFA code in login request, verify immediately
    if (mfaCode) {
      const verifyResult = await verifyMfaTokenOrBackup(user.id, mfaCode);
      if (!verifyResult.valid) {
        return res.status(401).json({ error: verifyResult.error || 'Invalid MFA code.' });
      }
    } else if (isMfaEnrolled) {
      // MFA enrolled but no code supplied: return short-lived challenge
      const mfaToken = jwt.sign(
        { id: user.id, stage: 'mfa_verify', tenantId: user.tenant_id },
        JWT_SECRET,
        { expiresIn: '5m' }
      );
      return res.json({
        requiresMfa: true,
        isEnrolled: true,
        mfaToken,
      });
    }

    // First login / unenrolled MFA setup: generate enrolment details
    let mfaSetup = null;
    if (!isMfaEnrolled) {
      try {
        const setup = await setupMfaForUser(user.id, user.email, req.tenant?.company_name);
        mfaSetup = {
          qrCodeUrl: setup.qrCodeUrl,
          backupCodes: setup.backupCodes,
        };
      } catch (mfaSetupErr) {
        console.warn('MFA setup generation error:', mfaSetupErr.message);
      }
    }

    // Successful login: reset lockout counters
    if ((user.failed_login_attempts || 0) > 0 || user.locked_until) {
      await db.query(
        'UPDATE users SET failed_login_attempts = 0, consecutive_failed_logins = 0, locked_until = NULL WHERE id = $1',
        [user.id]
      );
    }

    const accessToken = issueSession(user);
    const refreshToken = await issueRefreshToken(user.id, user.tenant_id, req);

    await db.query(`
      INSERT INTO activity_logs (user_id, action, entity_type, details)
      VALUES ($1, 'login', 'user', $2)
    `, [user.id, `${user.full_name} logged in.`]);

    await logAudit(req, {
      action: 'user.login',
      targetType: 'user',
      targetId: user.id,
      after: { mfaUsed: Boolean(mfaCode), ip: req.ip }
    });

    logUserSessionLocation(user.id, 'login', req);
    setRefreshCookie(res, refreshToken, req);

    const scopeNames = await fetchScopeNames(user.department_id, user.category_id);
    res.json({
      token: accessToken,
      requiresMfa: !isMfaEnrolled,
      mfaSetup,
      user: {
        id: user.id,
        username: user.username,
        fullName: user.full_name,
        email: user.email,
        role: user.role,
        departmentId: user.department_id ?? null,
        categoryId: user.category_id ?? null,
        departmentName: scopeNames.departmentName,
        categoryName: scopeNames.categoryName,
        avatarColor: user.avatar_color,
      },
    });
  } catch (err) {
    console.error('[login error]', err.message);
    res.status(500).json({ error: 'Internal server error.' });
  }
});

// ==========================================
// MFA VERIFICATION ENDPOINT (Section 5.2)
// ==========================================

// POST /api/auth/mfa/verify { mfaToken, code }
router.post('/mfa/verify', async (req, res) => {
  const { mfaToken, code } = req.body || {};
  if (!code) {
    return res.status(400).json({ error: 'MFA verification code is required.' });
  }

  let userId = null;
  let tenantId = null;

  // Verify challenge token or authenticated user session
  if (mfaToken) {
    try {
      const decoded = jwt.verify(mfaToken, JWT_SECRET);
      userId = decoded.id;
      tenantId = decoded.tenantId;
    } catch (_) {
      return res.status(401).json({ error: 'MFA session expired or invalid. Please log in again.' });
    }
  } else {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];
    if (token) {
      try {
        const decoded = jwt.verify(token, JWT_SECRET);
        userId = decoded.id;
        tenantId = decoded.tenantId;
      } catch (_) {}
    }
  }

  if (!userId) {
    return res.status(401).json({ error: 'Unauthorized: missing authentication.' });
  }

  try {
    const verifyResult = await verifyMfaTokenOrBackup(userId, code);
    if (!verifyResult.valid) {
      return res.status(401).json({ error: verifyResult.error || 'Invalid verification code.' });
    }

    const { rows: [user] } = await db.query('SELECT * FROM users WHERE id = $1', [userId]);
    if (!user || !user.is_active) {
      return res.status(403).json({ error: 'Account is deactivated.' });
    }

    await db.query('UPDATE users SET failed_login_attempts = 0, locked_until = NULL WHERE id = $1', [userId]);

    const accessToken = issueSession(user);
    const refreshToken = await issueRefreshToken(user.id, user.tenant_id, req);
    setRefreshCookie(res, refreshToken, req);

    await logAudit(req, {
      action: 'mfa.verified',
      targetType: 'user',
      targetId: user.id,
      after: { factorType: verifyResult.type }
    });

    const scopeNames = await fetchScopeNames(user.department_id, user.category_id);
    res.json({
      token: accessToken,
      mfaVerified: true,
      user: {
        id: user.id,
        username: user.username,
        fullName: user.full_name,
        email: user.email,
        role: user.role,
        departmentId: user.department_id ?? null,
        categoryId: user.category_id ?? null,
        departmentName: scopeNames.departmentName,
        categoryName: scopeNames.categoryName,
        avatarColor: user.avatar_color,
      },
    });
  } catch (err) {
    console.error('MFA verification error:', err.message);
    res.status(500).json({ error: 'Internal server error.' });
  }
});

// POST /api/auth/mfa/setup (Authenticated user regenerates enrolment)
router.post('/mfa/setup', authenticateToken, async (req, res) => {
  try {
    const { rows: [user] } = await db.query('SELECT id, email FROM users WHERE id = $1', [req.user.id]);
    const setup = await setupMfaForUser(user.id, user.email, req.tenant?.company_name);
    res.json({
      qrCodeUrl: setup.qrCodeUrl,
      backupCodes: setup.backupCodes,
      secret: setup.secret,
    });
  } catch (err) {
    console.error('MFA setup error:', err.message);
    res.status(500).json({ error: 'Failed to initiate MFA setup.' });
  }
});

// ==========================================
// ACTIVE SESSIONS MANAGEMENT (Section 5.3)
// ==========================================

// GET /api/auth/sessions
router.get('/sessions', authenticateToken, async (req, res) => {
  try {
    const incomingRefreshToken = req.cookies?.rmt_refresh_token;
    let currentHash = null;
    if (incomingRefreshToken) {
      currentHash = crypto.createHash('sha256').update(incomingRefreshToken).digest('hex');
    }

    const { rows } = await db.query(`
      SELECT id, user_agent, ip_address, created_at, last_active_at, expires_at,
             (session_token_hash = $2) AS is_current
      FROM user_sessions
      WHERE user_id = $1 AND is_revoked = FALSE AND expires_at > CURRENT_TIMESTAMP
      ORDER BY last_active_at DESC
    `, [req.user.id, currentHash]);

    res.json({ sessions: rows });
  } catch (err) {
    console.error('Fetch sessions error:', err.message);
    res.status(500).json({ error: 'Failed to fetch sessions.' });
  }
});

// DELETE /api/auth/sessions/:id
router.delete('/sessions/:id', authenticateToken, async (req, res) => {
  try {
    const { id } = req.params;
    const { rows } = await db.query(
      `UPDATE user_sessions SET is_revoked = TRUE WHERE id = $1 AND user_id = $2 RETURNING session_token_hash`,
      [id, req.user.id]
    );

    if (rows.length > 0) {
      await db.query(`UPDATE refresh_tokens SET revoked = 1 WHERE token_hash = $1`, [rows[0].session_token_hash]);
    }

    await logAudit(req, {
      action: 'session.revoked',
      targetType: 'session',
      targetId: id
    });

    res.json({ message: 'Session revoked successfully.' });
  } catch (err) {
    console.error('Revoke session error:', err.message);
    res.status(500).json({ error: 'Failed to revoke session.' });
  }
});

// POST /api/auth/sessions/revoke-others
router.post('/sessions/revoke-others', authenticateToken, async (req, res) => {
  try {
    const incomingRefreshToken = req.cookies?.rmt_refresh_token;
    let currentHash = null;
    if (incomingRefreshToken) {
      currentHash = crypto.createHash('sha256').update(incomingRefreshToken).digest('hex');
    }

    await db.query(`
      UPDATE user_sessions
      SET is_revoked = TRUE
      WHERE user_id = $1 AND is_revoked = FALSE AND session_token_hash != COALESCE($2, '')
    `, [req.user.id, currentHash]);

    await db.query(`
      UPDATE refresh_tokens
      SET revoked = 1
      WHERE user_id = $1 AND token_hash != COALESCE($2, '')
    `, [req.user.id, currentHash]);

    await logAudit(req, {
      action: 'session.revoke_others',
      targetType: 'user',
      targetId: req.user.id
    });

    res.json({ message: 'All other sessions have been revoked.' });
  } catch (err) {
    console.error('Revoke other sessions error:', err.message);
    res.status(500).json({ error: 'Failed to revoke other sessions.' });
  }
});

// ==========================================
// RECOVERY FLOWS (Section 5.4)
// ==========================================

// POST /api/auth/forgot-password { email }
router.post('/forgot-password', async (req, res) => {
  const { email } = req.body || {};
  if (!email) {
    return res.status(400).json({ error: 'Email address is required.' });
  }

  try {
    const normalizedEmail = String(email).toLowerCase().trim();
    const tenantId = req.tenant?.id;
    let query = 'SELECT id, email, full_name FROM users WHERE LOWER(email) = LOWER($1) AND is_active = TRUE';
    const params = [normalizedEmail];
    if (tenantId) {
      query += ' AND tenant_id = $2';
      params.push(tenantId);
    }
    const { rows: [user] } = await db.query(query, params);

    if (user) {
      const resetToken = crypto.randomBytes(32).toString('hex');
      const tokenHash = crypto.createHash('sha256').update(resetToken).digest('hex');

      await db.query(`
        INSERT INTO password_reset_tokens (tenant_id, user_id, token_hash, expires_at)
        VALUES ($1, $2, $3, CURRENT_TIMESTAMP + INTERVAL '15 minutes')
      `, [tenantId || user.tenant_id, user.id, tokenHash]);

      const resetLink = `${process.env.FRONTEND_URL || 'http://localhost:5173'}/reset-password?token=${resetToken}`;
      await sendEmail({
        to: user.email,
        subject: 'Password Reset Request – RMT',
        html: `
          <div style="font-family: Arial, sans-serif; padding: 20px;">
            <h2>Password Reset Request</h2>
            <p>Hello ${user.full_name},</p>
            <p>We received a request to reset your password. Click the link below to set a new password. This link is valid for 15 minutes.</p>
            <p><a href="${resetLink}" style="background-color: #0284c7; color: white; padding: 10px 20px; text-decoration: none; border-radius: 5px;">Reset Password</a></p>
            <p>If you did not make this request, you can safely ignore this email.</p>
          </div>
        `
      }).catch(err => console.error('Failed to send reset email:', err.message));

      await logAudit(req, {
        action: 'user.forgot_password_requested',
        targetType: 'user',
        targetId: user.id
      });
    }

    // Always generic response to prevent user enumeration
    res.json({ message: 'If an account with that email exists, password reset instructions have been sent.' });
  } catch (err) {
    console.error('Forgot password error:', err.message);
    res.status(500).json({ error: 'Internal server error.' });
  }
});

// POST /api/auth/reset-password { token, password, mfaCode }
router.post('/reset-password', async (req, res) => {
  const { token, password, mfaCode } = req.body || {};
  if (!token || !password) {
    return res.status(400).json({ error: 'Token and new password are required.' });
  }

  try {
    const tokenHash = crypto.createHash('sha256').update(token.trim()).digest('hex');
    const { rows } = await db.query(`
      SELECT prt.id as token_id, prt.user_id, u.username, u.email, u.full_name, t.company_name
      FROM password_reset_tokens prt
      JOIN users u ON prt.user_id = u.id
      LEFT JOIN tenants t ON u.tenant_id = t.id
      WHERE prt.token_hash = $1 
        AND prt.used_at IS NULL 
        AND prt.expires_at > CURRENT_TIMESTAMP
    `, [tokenHash]);

    if (rows.length === 0) {
      return res.status(400).json({ error: 'Password reset link is invalid or has expired.' });
    }

    const resetReq = rows[0];

    // Password strength check (Section 5.1 & D-09)
    const policyResult = validatePasswordStrength(password, {
      username: resetReq.username,
      email: resetReq.email,
      fullName: resetReq.full_name,
      companyName: resetReq.company_name,
    });
    if (!policyResult.valid) {
      return res.status(400).json({ error: policyResult.error });
    }

    // MFA Verification check if enrolled
    const { rows: mfaRows } = await db.query(
      'SELECT is_enrolled FROM user_mfa_factors WHERE user_id = $1 AND factor_type = $2',
      [resetReq.user_id, 'totp']
    );
    if (mfaRows[0]?.is_enrolled) {
      if (!mfaCode) {
        return res.status(400).json({ error: 'MFA verification code is required to complete password reset.' });
      }
      const mfaVerify = await verifyMfaTokenOrBackup(resetReq.user_id, mfaCode);
      if (!mfaVerify.valid) {
        return res.status(401).json({ error: mfaVerify.error || 'Invalid MFA code.' });
      }
    }

    // Hash password with Argon2id
    const newHash = await hashPassword(password);

    await db.query(`
      UPDATE users 
      SET password = $1, failed_login_attempts = 0, consecutive_failed_logins = 0, locked_until = NULL, updated_at = CURRENT_TIMESTAMP
      WHERE id = $2
    `, [newHash, resetReq.user_id]);

    await db.query('UPDATE password_reset_tokens SET used_at = CURRENT_TIMESTAMP WHERE id = $1', [resetReq.token_id]);

    // Revoke all sessions (Section 5.4)
    await db.query('UPDATE user_sessions SET is_revoked = TRUE WHERE user_id = $1', [resetReq.user_id]);
    await db.query('UPDATE refresh_tokens SET revoked = 1 WHERE user_id = $1', [resetReq.user_id]);

    await logAudit(req, {
      action: 'user.password_reset_completed',
      targetType: 'user',
      targetId: resetReq.user_id
    });

    res.json({ message: 'Password reset successfully. You can now log in with your new password.' });
  } catch (err) {
    console.error('Reset password error:', err.message);
    res.status(500).json({ error: 'Failed to reset password.' });
  }
});

// POST /api/auth/recovery/admin-assist (Super admin triggers 10-minute recovery link)
router.post('/recovery/admin-assist', authenticateToken, async (req, res) => {
  if (req.user.role !== 'super_admin') {
    return res.status(403).json({ error: 'Only super_admin can trigger assisted recovery.' });
  }

  const { targetUserId } = req.body || {};
  if (!targetUserId) {
    return res.status(400).json({ error: 'targetUserId is required.' });
  }

  try {
    const { rows: [targetUser] } = await db.query(
      'SELECT id, email, full_name, role FROM users WHERE id = $1',
      [targetUserId]
    );

    if (!targetUser) {
      return res.status(404).json({ error: 'Target user not found.' });
    }

    const resetToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(resetToken).digest('hex');

    // 10 minute recovery token (Section 5.4)
    await db.query(`
      INSERT INTO password_reset_tokens (tenant_id, user_id, token_hash, expires_at)
      VALUES ($1, $2, $3, CURRENT_TIMESTAMP + INTERVAL '10 minutes')
    `, [req.user.tenantId, targetUser.id, tokenHash]);

    // Reset MFA factor so new TOTP QR is required upon recovery
    await db.query('DELETE FROM user_mfa_factors WHERE user_id = $1', [targetUser.id]);

    // Revoke all active sessions immediately
    await db.query('UPDATE user_sessions SET is_revoked = TRUE WHERE user_id = $1', [targetUser.id]);
    await db.query('UPDATE refresh_tokens SET revoked = 1 WHERE user_id = $1', [targetUser.id]);

    const recoveryLink = `${process.env.FRONTEND_URL || 'http://localhost:5173'}/set-password?token=${resetToken}&recovery=1`;
    await sendEmail({
      to: targetUser.email,
      subject: 'Security Alert: Administrator-Initiated Account Recovery – RMT',
      html: `
        <div style="font-family: Arial, sans-serif; padding: 20px;">
          <h2>Account Recovery Link</h2>
          <p>Hello ${targetUser.full_name},</p>
          <p>An administrator has initiated an account recovery for your profile. Click the link below to set your new password and configure your authenticator. This link is valid for <strong>10 minutes</strong>.</p>
          <p><a href="${recoveryLink}" style="background-color: #dc2626; color: white; padding: 10px 20px; text-decoration: none; border-radius: 5px;">Recover Account</a></p>
          <p>If you did not authorize this action, please contact your security officer immediately.</p>
        </div>
      `
    }).catch(err => console.error('Failed to send admin recovery email:', err.message));

    await logAudit(req, {
      action: 'user.admin_assisted_recovery',
      targetType: 'user',
      targetId: targetUser.id,
      after: { initiatedBy: req.user.id }
    });

    res.json({ message: 'A one-time recovery link valid for 10 minutes has been emailed to the user.' });
  } catch (err) {
    console.error('Admin assist recovery error:', err.message);
    res.status(500).json({ error: 'Failed to process admin-assisted recovery.' });
  }
});

// ==========================================
// STEP-UP AUTHENTICATION (Section 5.5)
// ==========================================

// POST /api/auth/step-up { code }
router.post('/step-up', authenticateToken, async (req, res) => {
  const { code } = req.body || {};
  if (!code) {
    return res.status(400).json({ error: 'MFA verification code is required for step-up elevation.' });
  }

  try {
    const result = await verifyMfaTokenOrBackup(req.user.id, code);
    if (!result.valid) {
      return res.status(401).json({ error: result.error || 'Invalid MFA code.' });
    }

    // 5-minute elevated token for sensitive operations
    const stepUpToken = jwt.sign(
      { id: req.user.id, stepUp: true, tenantId: req.user.tenantId },
      JWT_SECRET,
      { expiresIn: '5m' }
    );

    await logAudit(req, {
      action: 'auth.step_up_elevated',
      targetType: 'user',
      targetId: req.user.id
    });

    res.json({ success: true, stepUpToken });
  } catch (err) {
    console.error('Step-up error:', err.message);
    res.status(500).json({ error: 'Failed to complete step-up elevation.' });
  }
});

// ==========================================
// INVITATION & SET PASSWORD (D-03 & Section 5.1)
// ==========================================

// GET /api/auth/verify-invite?token=...
router.get('/verify-invite', async (req, res) => {
  const { token } = req.query;
  if (!token || typeof token !== 'string') {
    return res.status(400).json({ error: 'Invitation token is required.' });
  }

  try {
    const tokenHash = crypto.createHash('sha256').update(token.trim()).digest('hex');
    const { rows } = await db.query(
      `SELECT id, email, full_name FROM users
       WHERE invitation_token_hash = $1
         AND invitation_expires_at > CURRENT_TIMESTAMP
         AND is_active = TRUE`,
      [tokenHash]
    );

    if (rows.length === 0) {
      return res.status(400).json({ error: 'Invitation link is invalid or has expired.' });
    }

    res.json({
      email: rows[0].email,
      fullName: rows[0].full_name,
    });
  } catch (err) {
    console.error('[verify-invite error]', err);
    res.status(500).json({ error: 'Failed to verify invitation.' });
  }
});

// POST /api/auth/set-password { token, password }
router.post('/set-password', async (req, res) => {
  const { token, password } = req.body || {};
  if (!token || !password) {
    return res.status(400).json({ error: 'Token and new password are required.' });
  }

  try {
    const tokenHash = crypto.createHash('sha256').update(token.trim()).digest('hex');
    const { rows } = await db.query(
      `SELECT u.id, u.email, u.full_name, u.username, t.company_name
       FROM users u
       LEFT JOIN tenants t ON u.tenant_id = t.id
       WHERE u.invitation_token_hash = $1
         AND u.invitation_expires_at > CURRENT_TIMESTAMP
         AND u.is_active = TRUE`,
      [tokenHash]
    );

    if (rows.length === 0) {
      return res.status(400).json({ error: 'Invitation link is invalid or has expired.' });
    }

    const user = rows[0];

    // Password strength check (Section 5.1 & D-09)
    const policyResult = validatePasswordStrength(password, {
      username: user.username,
      email: user.email,
      fullName: user.full_name,
      companyName: user.company_name,
    });
    if (!policyResult.valid) {
      return res.status(400).json({ error: policyResult.error });
    }

    // Hash with Argon2id
    const passwordHash = await hashPassword(password);

    await db.query(
      `UPDATE users
       SET password = $1,
           invitation_token_hash = NULL,
           invitation_expires_at = NULL,
           failed_login_attempts = 0,
           consecutive_failed_logins = 0,
           locked_until = NULL,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $2`,
      [passwordHash, user.id]
    );

    await db.query(
      `INSERT INTO activity_logs (user_id, action, entity_type, details)
       VALUES ($1, 'update', 'user', $2)`,
      [user.id, `${user.full_name} set password via invitation link.`]
    );

    await logAudit(req, {
      action: 'user.set_password_invitation',
      targetType: 'user',
      targetId: user.id
    });

    res.json({ message: 'Password has been set successfully. You can now log in.' });
  } catch (err) {
    console.error('[set-password error]', err);
    res.status(500).json({ error: 'Failed to set password.' });
  }
});

// ==========================================
// REFRESH TOKEN ENDPOINT (Section 5.3)
// ==========================================

router.post('/refresh', async (req, res) => {
  const incomingRefreshToken = req.cookies?.rmt_refresh_token;

  if (!incomingRefreshToken) {
    return res.status(401).json({ error: 'No refresh token provided.' });
  }

  try {
    const decoded = jwt.verify(incomingRefreshToken, REFRESH_SECRET);
    const tokenHash = crypto.createHash('sha256').update(incomingRefreshToken).digest('hex');

    const { rows } = await db.query(
      `SELECT * FROM refresh_tokens WHERE token_hash = $1 AND revoked = 0 AND expires_at > NOW()`,
      [tokenHash]
    );

    if (rows.length === 0) {
      // Refresh token reuse detected — revoke all tokens for this user family
      try {
        await db.query(
          `UPDATE refresh_tokens SET revoked = 1 WHERE user_id = $1 AND revoked = 0`,
          [decoded.id]
        );
        await db.query(
          `UPDATE user_sessions SET is_revoked = TRUE WHERE user_id = $1`,
          [decoded.id]
        );
      } catch (revokeErr) {
        console.error('[Refresh reuse — revoke-all error]:', revokeErr.message);
      }
      res.clearCookie('rmt_refresh_token', { path: '/api/auth' });
      return res.status(401).json({ error: 'Refresh token is invalid or has been revoked.' });
    }

    const { rows: userRows } = await db.query('SELECT * FROM users WHERE id = $1', [decoded.id]);
    const user = userRows[0];
    if (!user || !user.is_active) {
      res.clearCookie('rmt_refresh_token', { path: '/api/auth' });
      return res.status(401).json({ error: 'User not found or deactivated.' });
    }

    // Revoke old refresh token
    await db.query(`UPDATE refresh_tokens SET revoked = 1 WHERE token_hash = $1`, [tokenHash]);

    // Issue new access and refresh tokens
    const newAccessToken = issueSession(user);
    const newRefreshToken = await issueRefreshToken(user.id, user.tenant_id, req);
    setRefreshCookie(res, newRefreshToken, req);

    const scopeNames = await fetchScopeNames(user.department_id, user.category_id);
    return res.json({
      token: newAccessToken,
      user: {
        id: user.id,
        username: user.username,
        fullName: user.full_name,
        email: user.email,
        role: user.role,
        departmentId: user.department_id ?? null,
        categoryId: user.category_id ?? null,
        departmentName: scopeNames.departmentName,
        categoryName: scopeNames.categoryName,
        avatarColor: user.avatar_color,
      },
    });
  } catch (err) {
    console.error('[Refresh Token Error]:', err.message);
    res.clearCookie('rmt_refresh_token', { path: '/api/auth' });
    return res.status(401).json({ error: 'Refresh token is invalid or expired.' });
  }
});

// ==========================================
// LOGOUT ENDPOINT
// ==========================================

router.post('/logout', async (req, res) => {
  const incomingRefreshToken = req.cookies?.rmt_refresh_token;

  if (incomingRefreshToken) {
    try {
      const tokenHash = crypto.createHash('sha256').update(incomingRefreshToken).digest('hex');
      const { rows } = await db.query(`SELECT user_id FROM refresh_tokens WHERE token_hash = $1`, [tokenHash]);
      if (rows.length > 0) {
        logUserSessionLocation(rows[0].user_id, 'logout', req);
      }
      await db.query(`UPDATE refresh_tokens SET revoked = 1 WHERE token_hash = $1`, [tokenHash]);
      await db.query(`UPDATE user_sessions SET is_revoked = TRUE WHERE session_token_hash = $1`, [tokenHash]);
    } catch (err) {
      console.error('[Logout revocation error]:', err.message);
    }
  }

  res.clearCookie('rmt_refresh_token', { path: '/api/auth' });
  return res.json({ message: 'Logged out successfully.' });
});

// Get current user
router.get('/me', authenticateToken, async (req, res) => {
  try {
    const { rows } = await db.query(
      'SELECT id, username, email, full_name, role, avatar_color, department_id, category_id, terms_accepted_at FROM users WHERE id = $1',
      [req.user.id]
    );
    const user = rows[0];
    if (!user) return res.status(404).json({ error: 'User not found.' });
    const scopeNames = await fetchScopeNames(user.department_id, user.category_id);
    res.json({
      id: user.id,
      username: user.username,
      fullName: user.full_name,
      email: user.email,
      role: user.role,
      departmentId: user.department_id ?? null,
      categoryId: user.category_id ?? null,
      departmentName: scopeNames.departmentName,
      categoryName: scopeNames.categoryName,
      avatarColor: user.avatar_color,
      termsAccepted: Boolean(user.terms_accepted_at),
    });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// Change password
router.post('/change-password', authenticateToken, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body || {};

    const { rows } = await db.query(
      `SELECT u.*, t.company_name FROM users u LEFT JOIN tenants t ON u.tenant_id = t.id WHERE u.id = $1`,
      [req.user.id]
    );
    const user = rows[0];
    if (!user) return res.status(404).json({ error: 'User not found.' });

    // Validate current password
    const { valid: currentValid } = await verifyPassword(user.password, currentPassword);
    if (!currentValid) {
      return res.status(400).json({ error: 'Current password is incorrect.' });
    }

    // Validate new password strength
    const policyResult = validatePasswordStrength(newPassword, {
      username: user.username,
      email: user.email,
      fullName: user.full_name,
      companyName: user.company_name,
    });
    if (!policyResult.valid) {
      return res.status(400).json({ error: policyResult.error });
    }

    // Prevent reuse of current password
    const { valid: isSamePassword } = await verifyPassword(user.password, newPassword);
    if (isSamePassword) {
      return res.status(400).json({ error: 'New password must be different from your current password.' });
    }

    // Hash with Argon2id
    const hash = await hashPassword(newPassword);
    await db.query('UPDATE users SET password = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2', [hash, req.user.id]);

    // Revoke all other sessions (Section 5.3)
    const incomingRefreshToken = req.cookies?.rmt_refresh_token;
    let currentHash = null;
    if (incomingRefreshToken) {
      currentHash = crypto.createHash('sha256').update(incomingRefreshToken).digest('hex');
    }
    await db.query('UPDATE user_sessions SET is_revoked = TRUE WHERE user_id = $1 AND session_token_hash != COALESCE($2, \'\')', [req.user.id, currentHash]);
    await db.query('UPDATE refresh_tokens SET revoked = 1 WHERE user_id = $1 AND token_hash != COALESCE($2, \'\')', [req.user.id, currentHash]);

    await logAudit(req, {
      action: 'user.password_changed',
      targetType: 'user',
      targetId: req.user.id
    });

    res.json({ message: 'Password changed successfully.' });
  } catch (err) {
    console.error('[change-password error]', err.message);
    res.status(500).json({ error: 'Internal server error.' });
  }
});

export default router;
