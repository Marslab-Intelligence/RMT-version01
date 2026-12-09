import { Router } from 'express';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import db from '../db.js';
import { authenticateToken } from '../middleware/auth.js';
import { loadMasterSession, masterSessionFailure } from '../platform/platformMiddleware.js';
import { logUserSessionLocation, parseSessionLocation } from '../utils/sessionLocation.js';
import { hashPassword, verifyPassword, validatePasswordStrength } from '../utils/passwordPolicy.js';
import {
  startEnrolment, confirmEnrolment, verifyCode, verifyMfaTokenOrBackup, getMfaStatus, regenerateBackupCodes,
  isTrustedDevice, trustDevice, revokeTrustedDevices, resetMfa, setupMfaForUser,
} from '../services/mfaService.js';
import { getMfaPolicy, saveMfaPolicy, isMfaRequiredFor, inGrace, mfaDisabledGlobally, masterMfaRequired, totpLoginEnabledGlobally } from '../services/mfaPolicy.js';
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

export async function issueRefreshToken(userId, tenantId = null, req = null, database = db) {
  let resolvedTenantId = tenantId;
  if (!resolvedTenantId) {
    try {
      const { getTenantId } = await import('../context/tenantContext.js');
      resolvedTenantId = getTenantId();
    } catch (_) {}
  }
  if (!resolvedTenantId) {
    const { rows } = await database.query('SELECT tenant_id FROM users WHERE id = $1', [userId]);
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

  await database.query(
    `INSERT INTO refresh_tokens (user_id, token_hash, expires_at, tenant_id)
     VALUES ($1, $2, $3, $4)`,
    [userId, tokenHash, expiresAt, resolvedTenantId]
  );

  // Register in user_sessions table for active devices management (Section 5.3)
  const ipAddress = req?.headers?.['x-forwarded-for']?.split(',')[0]?.trim() || req?.socket?.remoteAddress || null;
  const userAgent = req?.headers?.['user-agent'] || null;

  try {
    await database.query(`
      INSERT INTO user_sessions (tenant_id, user_id, session_token_hash, user_agent, ip_address, expires_at)
      VALUES ($1, $2, $3, $4, $5, $6)
      ON CONFLICT (session_token_hash) DO NOTHING
    `, [resolvedTenantId, userId, tokenHash, userAgent, ipAddress, expiresAt]);
  } catch (error) {
    if (database !== db) throw error;
  }

  return refreshToken;
}

/**
 * Sets the refresh token as an HttpOnly, Secure, SameSite=Strict cookie (Section 5.3).
 */
// The separate demo instance uses its own cookie name so signing in there never clobbers a real session on another port.
const REFRESH_COOKIE = process.env.REFRESH_COOKIE_NAME || 'rmt_refresh_token';

export function setRefreshCookie(res, refreshToken, req = null, maxAge = 30 * 24 * 60 * 60 * 1000) {
  const isHttps = req?.secure || req?.headers?.['x-forwarded-proto'] === 'https' || process.env.NODE_ENV === 'production';
  res.cookie(REFRESH_COOKIE, refreshToken, {
    httpOnly: true,
    secure: Boolean(isHttps),
    sameSite: 'strict',
    maxAge,
    path: '/api/auth',
  });
}

async function fetchScopeNames(departmentId, categoryId) {
  // Users are no longer assigned a service, so only the department name is resolved.
  const deptRes = departmentId
    ? await db.query('SELECT name FROM departments WHERE id = $1', [departmentId])
    : { rows: [] };
  return {
    departmentName: deptRes.rows[0]?.name ?? null,
    categoryName: null,
  };
}

export const REFRESH_COOKIE_NAME = REFRESH_COOKIE;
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
      mustChangePassword: Boolean(user.must_change_password),
    },
    JWT_SECRET,
    { expiresIn: '15m' } // 15 minutes access token lifetime (D-07)
  );
}

// ==========================================
// STANDARD LOGIN (Section 5.1, 5.2, 5.3)
// ==========================================

// POST /api/auth/login { email, username, password, mfaCode }
// Public list of the live demo sandbox's logins, so the login page can offer one-click demo access.
router.get('/demo-accounts', async (_req, res) => {
  try {
    const { rows } = await db.query(
      `SELECT dw.credentials, dw.expires_at, dw.created_at, t.company_name
       FROM platform.demo_workspaces dw
       JOIN marslab_schema.tenants t ON t.id = dw.tenant_id
       WHERE dw.deleted_at IS NULL AND dw.expires_at > CURRENT_TIMESTAMP AND t.status <> 'cancelled'
       ORDER BY dw.created_at DESC LIMIT 1`
    );
    if (rows.length === 0) return res.json({ accounts: [] });
    return res.json({ workspace: rows[0].company_name, expiresAt: rows[0].expires_at, createdAt: rows[0].created_at, accounts: rows[0].credentials || [] });
  } catch (err) {
    console.error('[auth/demo-accounts]', err);
    return res.json({ accounts: [] });
  }
});


// ── Second-factor helpers ─────────────────────────────────────────────────────
const MASTER_REMEMBER_DAYS = Math.max(0, parseInt(process.env.MASTER_MFA_REMEMBER_DAYS ?? '30', 10) || 0);

function signMfaChallenge(payload, expiresIn = '5m') {
  return jwt.sign(payload, JWT_SECRET, { expiresIn });
}

function masterSessionResponse(admin, sessionToken, expiresAt) {
  const user = {
    id: admin.id,
    username: admin.username,
    fullName: admin.full_name,
    email: admin.email,
    role: 'master_admin',
    platformRole: admin.role || 'owner',
    avatarColor: '#a855f7',
  };
  const exp = Math.floor(new Date(expiresAt).getTime() / 1000);
  const token = jwt.sign({ ...user, sessionToken, exp }, JWT_SECRET);
  return { token, user };
}

/** Completes a Master Admin sign-in (after password and, when required, the second factor). */
async function finishMasterLogin(req, res, admin, extra = {}) {
  await db.query(`UPDATE platform.master_admins SET failed_logins = 0, locked_until = NULL, last_login_at = CURRENT_TIMESTAMP WHERE id = $1`, [admin.id]);

  const sessionToken = crypto.randomBytes(48).toString('hex');
  const sessionHash = crypto.createHash('sha256').update(sessionToken).digest('hex');
  const sessionExpiry = new Date(Date.now() + 4 * 60 * 60 * 1000);
  await db.query(
    `INSERT INTO platform.master_admin_sessions (admin_id, token_hash, ip_address, user_agent, expires_at)
     VALUES ($1, $2, $3, $4, $5)`,
    [admin.id, sessionHash, req.ip, req.headers['user-agent'] || '', sessionExpiry]
  );

  const exp = Math.floor(sessionExpiry.getTime() / 1000);
  const refreshToken = jwt.sign({ sessionType: 'master', sessionToken, exp }, REFRESH_SECRET);
  setRefreshCookie(res, refreshToken, req, sessionExpiry.getTime() - Date.now());
  return res.json({
    ...masterSessionResponse(admin, sessionToken, sessionExpiry),
    sessionToken,
    requiresMfa: false,
    ...extra,
  });
}

/**
 * Authenticates an MFA request either by the short-lived challenge token issued at login (`mfaToken`)
 * or, for account-settings actions, by a normal access token. Sets req.mfaSubject.
 */
function mfaAuth(stages) {
  return (req, res, next) => {
    const bearer = req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.split(' ')[1] : null;
    const t = req.body?.mfaToken || bearer;
    if (t) {
      try {
        const d = jwt.verify(t, JWT_SECRET);
        if (d.stage && stages.includes(d.stage)) {
          req.mfaSubject = { type: d.sub === 'master' ? 'master' : 'user', id: d.id, tenantId: d.tenantId || null, viaToken: true };
          return next();
        }
        if (req.body?.mfaToken && d.stage && !stages.includes(d.stage)) {
          return res.status(401).json({ error: 'Your sign-in session is not valid for this step. Please sign in again.' });
        }
      } catch (err) {
        if (req.body?.mfaToken) {
          return res.status(401).json({ error: 'Your sign-in session expired. Please sign in again.' });
        }
      }
    }
    return authenticateToken(req, res, () => {
      const isMaster = req.user.role === 'master_admin' || req.user.role === 'master';
      req.mfaSubject = { type: isMaster ? 'master' : 'user', id: req.user.id, tenantId: req.user.tenantId || null, viaToken: false };
      next();
    });
  };
}

async function mfaSubjectProfile(s) {
  if (s.type === 'master') {
    const { rows: [a] } = await db.query('SELECT id, username, email, full_name, is_active, role FROM platform.master_admins WHERE id = $1', [s.id]);
    return a ? { row: a, email: a.email, issuer: 'RMT Platform', active: a.is_active } : null;
  }
  const { rows: [u] } = await db.query('SELECT * FROM users WHERE id = $1', [s.id]);
  if (!u) return null;
  const { rows: [t] } = await db.query('SELECT company_name FROM tenants WHERE id = $1', [u.tenant_id]);
  return { row: u, email: u.email, issuer: t?.company_name || 'RMT', active: u.is_active, tenantId: u.tenant_id };
}

async function rememberDaysFor(s, profile) {
  if (s.type === 'master') return MASTER_REMEMBER_DAYS;
  return (await getMfaPolicy(profile.tenantId)).rememberDays;
}

// ==========================================
// PUBLIC REGISTRATION / SIGNUP
// ==========================================
router.post('/signup', async (req, res) => {
  const { name, email, password } = req.body || {};
  const normalizedEmail = String(email || '').trim().toLowerCase();
  const fullName = String(name || '').trim();

  if (!fullName || fullName.length < 3) {
    return res.status(400).json({ error: 'Please enter at least 3 characters for the account name.' });
  }
  if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalizedEmail)) {
    return res.status(400).json({ error: 'Please enter a valid work email address.' });
  }
  if (!password || password.length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters long.' });
  }

  try {
    // Check for duplicate email
    const { rows: existing } = await db.query(
      'SELECT id FROM users WHERE LOWER(email) = LOWER($1)',
      [normalizedEmail]
    );
    if (existing.length > 0) {
      return res.status(409).json({ error: 'An account with this email address already exists. Please sign in instead.' });
    }

    // Resolve tenant
    let tenantId = req.tenant?.id;
    if (!tenantId) {
      const { rows: tRows } = await db.query('SELECT id FROM tenants LIMIT 1');
      tenantId = tRows[0]?.id || 'a1cec6b9-e5cc-407c-a7ef-b1ab1c2f3954';
    }

    // Unique username generation
    let username = normalizedEmail.split('@')[0].toLowerCase().replace(/[^a-z0-9._-]/g, '') || 'user';
    const base = username;
    let counter = 1;
    while ((await db.query('SELECT 1 FROM users WHERE username = $1', [username])).rowCount > 0) {
      username = `${base}_${counter++}`;
    }

    const hashedPassword = await hashPassword(password);
    const colors = ['#6366f1', '#3b82f6', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899'];
    const avatarColor = colors[Math.floor(Math.random() * colors.length)];

    const { rows: [newUser] } = await db.query(
      `INSERT INTO users (username, email, password, full_name, role, avatar_color, is_active, tenant_id)
       VALUES ($1, $2, $3, $4, 'user', $5, TRUE, $6)
       RETURNING id, username, email, full_name, role`,
      [username, normalizedEmail, hashedPassword, fullName, avatarColor, tenantId]
    );

    try {
      await logAudit(req, {
        action: 'user.signup',
        targetType: 'user',
        targetId: newUser.id,
        details: { email: normalizedEmail, fullName }
      });
    } catch (_) {}

    res.status(201).json({
      success: true,
      message: 'Account created successfully.',
      user: {
        id: newUser.id,
        username: newUser.username,
        email: newUser.email,
        fullName: newUser.full_name
      }
    });
  } catch (err) {
    console.error('[Signup error]', err);
    res.status(500).json({ error: 'Failed to create account. Please try again later.' });
  }
});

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
             avatar_color, avatar_url, is_active, failed_login_attempts, consecutive_failed_logins,
             locked_until, last_failed_login_at, tenant_id, must_change_password
      FROM users
      WHERE (LOWER(email) = LOWER($1) OR LOWER(username) = LOWER($1))
    `;
    const queryParams = [identifier];
    if (tenantId) {
      userQuery += ' AND tenant_id = $2';
      queryParams.push(tenantId);
    }
    const { rows } = await db.query(userQuery, queryParams);
    let user = rows[0];

    // Master Platform Operator authentication fallback
    if (!user) {
      const { rows: mRows } = await db.query(
        `SELECT id, username, email, password_hash, full_name, is_active, failed_logins, locked_until, role
         FROM platform.master_admins
         WHERE (LOWER(email) = LOWER($1) OR LOWER(username) = LOWER($1))`,
        [identifier]
      );
      if (mRows.length > 0) {
        const admin = mRows[0];
        if (admin.locked_until && new Date(admin.locked_until) > new Date()) {
          const remainingMinutes = Math.max(1, Math.ceil((new Date(admin.locked_until).getTime() - Date.now()) / (1000 * 60)));
          return res.status(423).json({ error: `Master Admin account is temporarily locked. Please try again in ${remainingMinutes} minute(s).` });
        }
        if (!admin.is_active) {
          return res.status(403).json({ error: 'Your account has been deactivated.' });
        }
        const { valid: adminPwMatches } = await verifyPassword(admin.password_hash, password);
        if (!adminPwMatches) {
          await db.query(`UPDATE platform.master_admins SET failed_logins = failed_logins + 1 WHERE id = $1`, [admin.id]);
          return res.status(401).json({ error: 'Invalid email or password.' });
        }

        // Second factor (authenticator app) — required for Master Admins unless MASTER_MFA_REQUIRED=false
        if (masterMfaRequired()) {
          const st = await getMfaStatus('master', admin.id);
          const trusted = st.enrolled && await isTrustedDevice(req, 'master', admin.id);
          if (!trusted) {
            return res.json({
              requiresMfa: true,
              stage: st.enrolled ? 'verify' : 'enroll',
              mfaToken: signMfaChallenge({ id: admin.id, sub: 'master', stage: st.enrolled ? 'mfa_verify' : 'mfa_enroll' }),
              rememberDays: MASTER_REMEMBER_DAYS,
              user: { fullName: admin.full_name, email: admin.email, role: 'master_admin' },
            });
          }
        }
        return finishMasterLogin(req, res, admin);
      }
    }

    // Role-specific lockout enforcement
    if (user && user.locked_until && new Date(user.locked_until) > new Date()) {
      if (user.role === 'super_admin') {
        return res.status(401).json({
          error: 'Super Admin account is temporarily locked due to too many failed attempts in 1 minute. Please contact the Platform Master Console administrator to unlock your workspace.'
        });
      }
      return res.status(401).json({
        error: 'Your account is temporarily locked due to too many failed login attempts in 1 minute. Please contact your Super Administrator to unlock your account and reset your temporary password.'
      });
    }

    // Timing-safe password check
    const hashToCompare = user ? user.password : '$2a$10$C6UzMDM.H6dfI/f/IKcEeOxsHqrTQMkQhbeQiTLwj7WdU1XTNjSyi';
    const { valid: passwordMatches, needsUpgrade } = await verifyPassword(hashToCompare, password);

    if (!user || !passwordMatches) {
      if (user) {
        const now = Date.now();
        const lastFailed = user.last_failed_login_at ? new Date(user.last_failed_login_at).getTime() : 0;
        const isWithinOneMinute = (now - lastFailed) <= 60 * 1000;

        // If previous failed attempt was more than 1 minute ago, restart counter at 1
        const attempts = isWithinOneMinute ? ((user.failed_login_attempts || 0) + 1) : 1;
        const consecutive = (user.consecutive_failed_logins || 0) + 1;

        // Lockout after 5 failed attempts within 1 minute
        if (attempts >= 5) {
          const lockUntil = new Date('2099-12-31T23:59:59Z');
          await db.query(
            `UPDATE users 
             SET failed_login_attempts = $1, 
                 consecutive_failed_logins = $2, 
                 last_failed_login_at = CURRENT_TIMESTAMP,
                 locked_until = $3 
             WHERE id = $4`,
            [attempts, consecutive, lockUntil, user.id]
          );
          await logAudit(req, {
            action: 'user.account_locked',
            targetType: 'user',
            targetId: user.id,
            after: { attempts, locked_until: lockUntil, window: '1m' }
          });

          return res.status(401).json({
            error: 'Invalid email or password. (0 attempts remaining before account lockout)'
          });
        } else {
          await db.query(
            `UPDATE users SET failed_login_attempts = $1, consecutive_failed_logins = $2, last_failed_login_at = CURRENT_TIMESTAMP WHERE id = $3`,
            [attempts, consecutive, user.id]
          );
          const remaining = 5 - attempts;
          return res.status(401).json({
            error: `Invalid email or password. (${remaining} attempt${remaining === 1 ? '' : 's'} remaining before account lockout)`
          });
        }
      }
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    // Reset lockout counters on successful authentication
    await db.query(
      `UPDATE users SET failed_login_attempts = 0, consecutive_failed_logins = 0, locked_until = NULL WHERE id = $1`,
      [user.id]
    );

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
    // SECOND FACTOR — authenticator app (TOTP)
    // ==========================================
    // No access token is issued until the second factor is satisfied. Users who must enrol get an
    // enrolment challenge; enrolled users get a code challenge unless this device is remembered.
    let mfaInfo = { enrolled: false, required: false, graceUntil: null };
    const isDemoUser = Boolean(user.email?.endsWith('@demo.rmt.local'));
    if (!mfaDisabledGlobally() && !isDemoUser) {
      const policy = await getMfaPolicy(user.tenant_id);
      const status = await getMfaStatus('user', user.id);
      const required = isMfaRequiredFor(policy, user.role);
      const grace = inGrace(policy);
      mfaInfo = { enrolled: status.enrolled, required, graceUntil: grace ? policy.graceUntil : null };

      if (status.enrolled) {
        if (mfaCode) {
          const verifyResult = await verifyCode('user', user.id, mfaCode);
          if (!verifyResult.valid) return res.status(401).json({ error: verifyResult.error || 'Invalid MFA code.' });
        } else if (!(await isTrustedDevice(req, 'user', user.id))) {
          return res.json({
            requiresMfa: true,
            stage: 'verify',
            mfaToken: signMfaChallenge({ id: user.id, sub: 'user', stage: 'mfa_verify', tenantId: user.tenant_id }),
            rememberDays: policy.rememberDays,
            user: { fullName: user.full_name, email: user.email, role: user.role },
          });
        }
      } else if (required && !grace) {
        const setup = await setupMfaForUser(user.id, user.email, req.tenant?.company_name || 'RMT');
        const mfaChallengeToken = signMfaChallenge({ id: user.id, sub: 'user', stage: 'mfa_enroll', tenantId: user.tenant_id }, '15m');
        return res.json({
          requiresMfa: true,
          stage: 'enroll',
          mfaToken: mfaChallengeToken,
          token: mfaChallengeToken,
          mfaSetup: {
            qrCodeUrl: setup.qrCodeUrl,
            backupCodes: setup.backupCodes,
            manualKey: setup.manualKey,
          },
          rememberDays: policy.rememberDays,
          user: { fullName: user.full_name, email: user.email, role: user.role },
        });
      }
    }

    return finishUserLogin(req, res, user, { mfa: mfaInfo, mfaUsed: Boolean(mfaCode) });
  } catch (err) {
    console.error('[login error]', err.message);
    res.status(500).json({ error: 'Internal server error.' });
  }
});

/** Completes a user login after password (and, when required, second-factor) checks. */
async function finishUserLogin(req, res, user, { mfa = null, mfaUsed = false, mfaMethod = null, extra = {} } = {}) {
  {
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
      INSERT INTO activity_logs (tenant_id, user_id, action, entity_type, details)
      VALUES ($1, $2, 'login', 'user', $3)
    `, [user.tenant_id, user.id, `${user.full_name} logged in.`]);

    await logAudit(req, {
      action: 'user.login',
      targetType: 'user',
      targetId: user.id,
      after: { mfaUsed, mfaMethod, ip: req.ip }
    });

    const sessionLocationLogId = await logUserSessionLocation(user, 'login', req);
    setRefreshCookie(res, refreshToken, req);

    const scopeNames = await fetchScopeNames(user.department_id, user.category_id);
    res.json({
      token: accessToken,
      sessionLocationLogId,
      mfaVerified: true,
      requiresMfa: false,
      mfa,
      ...extra,
      mustChangePassword: Boolean(user.must_change_password),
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
        avatarUrl: user.avatar_url ?? null,
        mustChangePassword: Boolean(user.must_change_password),
      },
    });
  }
}


// ==========================================
// AUTHENTICATOR-APP (TOTP) ENDPOINTS
// ==========================================

// POST /api/auth/mfa/enroll/start { mfaToken } | Bearer [, code, fresh]
// Returns the QR code and manual key. The same pending secret is reused until it is confirmed.
router.post('/mfa/enroll/start', mfaAuth(['mfa_enroll']), async (req, res) => {
  const s = req.mfaSubject;
  try {
    const profile = await mfaSubjectProfile(s);
    if (!profile || !profile.active) return res.status(403).json({ error: 'Account is deactivated.' });
    const st = await getMfaStatus(s.type, s.id);
    if (st.enrolled) {
      if (s.viaToken) return res.status(409).json({ error: 'Authenticator is already set up for this account.' });
      // Re-enrolling an existing device from account settings requires a current code.
      const v = await verifyCode(s.type, s.id, req.body?.code);
      if (!v.valid) return res.status(403).json({ code: 'CURRENT_CODE_REQUIRED', error: v.error || 'Enter a current code to replace your authenticator.' });
      await resetMfa(s.type, s.id);
      await logAudit(req, { action: 'mfa.reenrol_started', targetType: s.type, targetId: String(s.id) });
    }
    const out = await startEnrolment(s.type, s.id, { email: profile.email, issuer: profile.issuer, tenantId: profile.tenantId || s.tenantId, fresh: Boolean(req.body?.fresh) });
    res.json(out);
  } catch (err) {
    console.error('MFA enroll/start error:', err.message);
    res.status(500).json({ error: 'Could not start authenticator setup.' });
  }
});

// POST /api/auth/mfa/enroll/confirm { mfaToken | Bearer, code, rememberDevice }
// First valid code completes enrolment and returns the backup codes ONCE (and, at login, the session).
router.post('/mfa/enroll/confirm', mfaAuth(['mfa_enroll']), async (req, res) => {
  const s = req.mfaSubject;
  try {
    const profile = await mfaSubjectProfile(s);
    if (!profile || !profile.active) return res.status(403).json({ error: 'Account is deactivated.' });
    const r = await confirmEnrolment(s.type, s.id, req.body?.code);
    if (!r.ok) return res.status(r.locked ? 429 : 400).json({ error: r.error });
    await logAudit(req, { action: 'mfa.enrolled', targetType: s.type, targetId: String(s.id) });

    if (!s.viaToken) return res.json({ enrolled: true, backupCodes: r.backupCodes });

    await trustDevice(req, res, s.type, s.id, await rememberDaysFor(s, profile));
    if (s.type === 'master') return finishMasterLogin(req, res, profile.row, { backupCodes: r.backupCodes });
    return finishUserLogin(req, res, profile.row, { mfa: { enrolled: true, required: true, graceUntil: null }, mfaUsed: true, mfaMethod: 'enrol', extra: { backupCodes: r.backupCodes } });
  } catch (err) {
    console.error('MFA enroll/confirm error:', err.message);
    res.status(500).json({ error: 'Could not confirm authenticator setup.' });
  }
});

// POST /api/auth/mfa/verify { mfaToken, code, rememberDevice } — second step of a normal login
router.post('/mfa/verify', mfaAuth(['mfa_verify', 'mfa_enroll']), async (req, res) => {
  const s = req.mfaSubject;
  try {
    const profile = await mfaSubjectProfile(s);
    if (!profile || !profile.active) return res.status(403).json({ error: 'Account is deactivated.' });
    let r = await verifyCode(s.type, s.id, req.body?.code);
    if (!r.valid) {
      // Check if user has an unenrolled pending factor and confirm it
      const conf = await confirmEnrolment(s.type, s.id, req.body?.code);
      if (conf.ok) {
        r = { valid: true, type: 'totp', backupCodes: conf.backupCodes };
      }
    }
    if (!r.valid) {
      await logAudit(req, { action: 'mfa.failed', targetType: s.type, targetId: String(s.id), after: { locked: Boolean(r.locked) } });
      return res.status(r.locked ? 429 : 401).json({ error: r.error || 'Invalid code.' });
    }
    await logAudit(req, { action: 'mfa.verified', targetType: s.type, targetId: String(s.id), after: { factorType: r.type } });

    if (!s.viaToken) {
      // Authenticated session caller (e.g. testing or post-setup enrollment verification)
      return res.json({ success: true, verified: true, enrolled: true });
    }

    await trustDevice(req, res, s.type, s.id, await rememberDaysFor(s, profile));
    const extra = r.type === 'backup_code' ? { backupCodesRemaining: r.remainingBackupCodes } : {};
    if (s.type === 'master') return finishMasterLogin(req, res, profile.row, extra);
    return finishUserLogin(req, res, profile.row, { mfa: { enrolled: true, required: true, graceUntil: null }, mfaUsed: true, mfaMethod: r.type, extra });
  } catch (err) {
    console.error('MFA verification error:', err.message);
    res.status(500).json({ error: 'Internal server error.' });
  }
});

// GET /api/auth/mfa/status — for the Settings screen
router.get('/mfa/status', authenticateToken, async (req, res) => {
  try {
    const isMaster = req.user.role === 'master_admin' || req.user.role === 'master';
    const type = isMaster ? 'master' : 'user';
    const st = await getMfaStatus(type, req.user.id);
    let required = isMaster ? masterMfaRequired() : false;
    let rememberDays = isMaster ? MASTER_REMEMBER_DAYS : 0;
    let graceUntil = null;
    if (!isMaster) {
      const policy = await getMfaPolicy(req.user.tenantId);
      required = !mfaDisabledGlobally() && isMfaRequiredFor(policy, req.user.role);
      rememberDays = policy.rememberDays;
      graceUntil = inGrace(policy) ? policy.graceUntil : null;
    }
    res.json({ ...st, required, rememberDays, graceUntil, enforcementOff: mfaDisabledGlobally() });
  } catch (err) {
    res.status(500).json({ error: 'Could not load authenticator status.' });
  }
});

// POST /api/auth/mfa/backup-codes { code } — regenerate (invalidates the old set)
router.post('/mfa/backup-codes', authenticateToken, async (req, res) => {
  const type = (req.user.role === 'master_admin' || req.user.role === 'master') ? 'master' : 'user';
  try {
    const v = await verifyCode(type, req.user.id, req.body?.code);
    if (!v.valid) return res.status(v.locked ? 429 : 403).json({ error: v.error || 'Enter a current code to continue.' });
    const codes = await regenerateBackupCodes(type, req.user.id);
    await logAudit(req, { action: 'mfa.backup_codes_regenerated', targetType: type, targetId: String(req.user.id) });
    res.json({ backupCodes: codes });
  } catch (err) {
    res.status(500).json({ error: 'Could not regenerate backup codes.' });
  }
});

// POST /api/auth/mfa/trusted-devices/revoke — sign this account out of every remembered device
router.post('/mfa/trusted-devices/revoke', authenticateToken, async (req, res) => {
  const type = (req.user.role === 'master_admin' || req.user.role === 'master') ? 'master' : 'user';
  await revokeTrustedDevices(type, req.user.id);
  await logAudit(req, { action: 'mfa.trusted_devices_revoked', targetType: type, targetId: String(req.user.id) });
  res.json({ success: true });
});

// ==========================================
// AUTHENTICATOR CODE ONLY: sign in / reset a password without the password
// ==========================================
// Offered to tenant users who already set up the authenticator app, while the organisation's policy allows it.
// Every failure returns the same message so the endpoints cannot be used to discover which accounts exist.
const CODE_ONLY_FAIL = 'Invalid username or code.';

/** Resolves and vets the account for the code-only paths. Returns null when it must be refused. */
async function resolveCodeOnlyUser(req, identifier) {
  const id = String(identifier || '').trim();
  if (!id || !totpLoginEnabledGlobally()) return null;
  const params = [id];
  let q = `SELECT id, username, email, full_name, role, department_id, category_id, avatar_color, avatar_url, is_active,
                  locked_until, tenant_id, must_change_password, failed_login_attempts
           FROM users WHERE (LOWER(email) = LOWER($1) OR LOWER(username) = LOWER($1))`;
  if (req.tenant?.id) { q += ' AND tenant_id = $2'; params.push(req.tenant.id); }
  const { rows } = await db.query(q, params);
  if (rows.length !== 1) return null;              // unknown, or ambiguous without a tenant
  const user = rows[0];
  if (!user.is_active) return null;
  if (user.locked_until && new Date(user.locked_until) > new Date()) return null; // password lockout still applies
  const policy = await getMfaPolicy(user.tenant_id);
  if (!policy.allowTotpLogin) return null;
  const st = await getMfaStatus('user', user.id);
  if (!st.enrolled) return null;
  return user;
}

// POST /api/auth/totp-login { identifier, code }
router.post('/totp-login', async (req, res) => {
  const { identifier, code } = req.body || {};
  try {
    const user = await resolveCodeOnlyUser(req, identifier);
    if (!user) return res.status(401).json({ error: CODE_ONLY_FAIL });
    const r = await verifyCode('user', user.id, code, { scope: 'login' });
    if (!r.valid) {
      await logAudit(req, { action: 'user.totp_login_failed', targetType: 'user', targetId: user.id });
      return res.status(401).json({ error: CODE_ONLY_FAIL });
    }
    const policy = await getMfaPolicy(user.tenant_id);
    await trustDevice(req, res, 'user', user.id, policy.rememberDays);
    return finishUserLogin(req, res, user, { mfa: { enrolled: true, required: isMfaRequiredFor(policy, user.role), graceUntil: null }, mfaUsed: true, mfaMethod: 'totp_login' });
  } catch (err) {
    console.error('[totp-login]', err.message);
    res.status(500).json({ error: 'Internal server error.' });
  }
});

// POST /api/auth/password-reset/totp { identifier, code } -> short-lived reset token
router.post('/password-reset/totp', async (req, res) => {
  const { identifier, code } = req.body || {};
  try {
    const user = await resolveCodeOnlyUser(req, identifier);
    if (!user) return res.status(401).json({ error: CODE_ONLY_FAIL });
    const r = await verifyCode('user', user.id, code, { scope: 'login' });
    if (!r.valid) {
      await logAudit(req, { action: 'user.totp_reset_failed', targetType: 'user', targetId: user.id });
      return res.status(401).json({ error: CODE_ONLY_FAIL });
    }
    res.json({ resetToken: signMfaChallenge({ id: user.id, sub: 'user', stage: 'pw_reset', tenantId: user.tenant_id }, '10m'), fullName: user.full_name });
  } catch (err) {
    console.error('[password-reset/totp]', err.message);
    res.status(500).json({ error: 'Internal server error.' });
  }
});

// POST /api/auth/password-reset/totp/complete { resetToken, password }
router.post('/password-reset/totp/complete', async (req, res) => {
  const { resetToken, password } = req.body || {};
  if (!resetToken || !password) return res.status(400).json({ error: 'Reset session and new password are required.' });
  let decoded;
  try {
    decoded = jwt.verify(resetToken, JWT_SECRET);
    if (decoded.stage !== 'pw_reset') throw new Error('wrong stage');
  } catch {
    return res.status(401).json({ error: 'Your reset session expired. Start again.' });
  }
  try {
    const { rows: [u] } = await db.query(
      `SELECT u.id, u.username, u.email, u.full_name, u.is_active, t.company_name
         FROM users u LEFT JOIN tenants t ON u.tenant_id = t.id WHERE u.id = $1`, [decoded.id]);
    if (!u || !u.is_active) return res.status(403).json({ error: 'Account is deactivated.' });

    const policyResult = validatePasswordStrength(password, { username: u.username, email: u.email, fullName: u.full_name, companyName: u.company_name });
    if (!policyResult.valid) return res.status(400).json({ error: policyResult.error });

    const newHash = await hashPassword(password);
    await db.query(
      `UPDATE users SET password = $1, failed_login_attempts = 0, consecutive_failed_logins = 0, locked_until = NULL,
              must_change_password = FALSE, updated_at = CURRENT_TIMESTAMP WHERE id = $2`, [newHash, u.id]);
    await db.query('UPDATE user_sessions SET is_revoked = TRUE WHERE user_id = $1', [u.id]);
    await db.query('UPDATE refresh_tokens SET revoked = 1 WHERE user_id = $1', [u.id]);
    await revokeTrustedDevices('user', u.id);
    await logAudit(req, { action: 'user.password_reset_via_totp', targetType: 'user', targetId: u.id });
    res.json({ message: 'Password updated. Sign in with your new password.' });
  } catch (err) {
    console.error('[password-reset/totp/complete]', err.message);
    res.status(500).json({ error: 'Failed to reset password.' });
  }
});

router.get('/sessions', authenticateToken, async (req, res) => {
  try {
    const incomingRefreshToken = req.cookies?.[REFRESH_COOKIE];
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
    const incomingRefreshToken = req.cookies?.[REFRESH_COOKIE];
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
    let query = 'SELECT id, email, full_name, tenant_id FROM users WHERE LOWER(email) = LOWER($1) AND is_active = TRUE';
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

      const origin = req.headers.origin || process.env.FRONTEND_URL || 'http://localhost:3001';
      const resetLink = `${origin}/reset-password?token=${resetToken}`;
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
    await revokeTrustedDevices('user', resetReq.user_id); // a reset means the old devices can no longer be assumed safe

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
    await resetMfa('user', targetUser.id);

    // Revoke all active sessions immediately
    await db.query('UPDATE user_sessions SET is_revoked = TRUE WHERE user_id = $1', [targetUser.id]);
    await db.query('UPDATE refresh_tokens SET revoked = 1 WHERE user_id = $1', [targetUser.id]);

    const recoveryLink = `${process.env.FRONTEND_URL || 'http://localhost:3001'}/set-password?token=${resetToken}&recovery=1`;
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
    let { rows } = await db.query(
      `SELECT id, email, full_name FROM users
       WHERE invitation_token_hash = $1
         AND invitation_expires_at > CURRENT_TIMESTAMP
         AND is_active = TRUE`,
      [tokenHash]
    );

    if (rows.length === 0) {
      const { rows: prtRows } = await db.query(
        `SELECT u.id, u.email, u.full_name
         FROM password_reset_tokens prt
         JOIN users u ON u.id = prt.user_id
         WHERE prt.token_hash = $1
           AND prt.expires_at > CURRENT_TIMESTAMP
           AND prt.used_at IS NULL
           AND u.is_active = TRUE`,
        [tokenHash]
      );
      if (prtRows.length > 0) {
        rows = prtRows;
      }
    }

    if (rows.length === 0) {
      return res.status(400).json({ error: 'Invitation or password reset link is invalid or has expired.' });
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
    let { rows } = await db.query(
      `SELECT u.id, u.email, u.full_name, u.username, u.tenant_id, t.company_name, 'invite' as token_type, NULL as token_id
       FROM users u
       LEFT JOIN tenants t ON u.tenant_id = t.id
       WHERE u.invitation_token_hash = $1
         AND u.invitation_expires_at > CURRENT_TIMESTAMP
         AND u.is_active = TRUE`,
      [tokenHash]
    );

    if (rows.length === 0) {
      const { rows: prtRows } = await db.query(
        `SELECT u.id, u.email, u.full_name, u.username, u.tenant_id, t.company_name, 'reset' as token_type, prt.id as token_id
         FROM password_reset_tokens prt
         JOIN users u ON u.id = prt.user_id
         LEFT JOIN tenants t ON u.tenant_id = t.id
         WHERE prt.token_hash = $1
           AND prt.expires_at > CURRENT_TIMESTAMP
           AND prt.used_at IS NULL
           AND u.is_active = TRUE`,
        [tokenHash]
      );
      if (prtRows.length > 0) {
        rows = prtRows;
      }
    }

    if (rows.length === 0) {
      return res.status(400).json({ error: 'Link is invalid or has expired.' });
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
           must_change_password = FALSE,
           invitation_token_hash = NULL,
           invitation_expires_at = NULL,
           failed_login_attempts = 0,
           consecutive_failed_logins = 0,
           locked_until = NULL,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $2`,
      [passwordHash, user.id]
    );

    if (user.token_type === 'reset' && user.token_id) {
      await db.query('UPDATE password_reset_tokens SET used_at = CURRENT_TIMESTAMP WHERE id = $1', [user.token_id]);
      await db.query('UPDATE user_sessions SET is_revoked = TRUE WHERE user_id = $1', [user.id]);
      await db.query('UPDATE refresh_tokens SET revoked = 1 WHERE user_id = $1', [user.id]);
    }

    await db.query(
      `INSERT INTO activity_logs (tenant_id, user_id, action, entity_type, details)
       VALUES ($1, $2, 'update', 'user', $3)`,
      [user.tenant_id, user.id, `${user.full_name} set password.`]
    );

    await logAudit(req, {
      action: user.token_type === 'reset' ? 'user.password_reset_completed' : 'user.set_password_invitation',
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
  const incomingRefreshToken = req.cookies?.[REFRESH_COOKIE];

  if (!incomingRefreshToken) {
    return res.status(401).json({ error: 'No refresh token provided.' });
  }

  let decoded;
  try {
    decoded = jwt.verify(incomingRefreshToken, REFRESH_SECRET);
  } catch (error) {
    if (!(error instanceof jwt.JsonWebTokenError)) throw error;
    res.clearCookie(REFRESH_COOKIE, { path: '/api/auth' });
    return res.status(401).json({ error: 'Refresh token is invalid or expired.' });
  }

  try {
    if (decoded.sessionType === 'master') {
      const session = await loadMasterSession(decoded.sessionToken);
      const failure = masterSessionFailure(session, req.ip);
      if (failure) {
        res.clearCookie(REFRESH_COOKIE, { path: '/api/auth' });
        return res.status(failure.status).json({ error: failure.error });
      }
      return res.json(masterSessionResponse(session, decoded.sessionToken, session.expires_at));
    }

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
      res.clearCookie(REFRESH_COOKIE, { path: '/api/auth' });
      return res.status(401).json({ error: 'Refresh token is invalid or has been revoked.' });
    }

    const { rows: userRows } = await db.query('SELECT * FROM users WHERE id = $1', [decoded.id]);
    const user = userRows[0];
    if (!user || !user.is_active) {
      res.clearCookie(REFRESH_COOKIE, { path: '/api/auth' });
      return res.status(401).json({ error: 'User not found or deactivated.' });
    }

    const scopeNames = await fetchScopeNames(user.department_id, user.category_id);
    const newAccessToken = issueSession(user);
    const client = await db.connect();
    let newRefreshToken;
    try {
      await client.query('BEGIN');
      const claim = await client.query(
        'UPDATE refresh_tokens SET revoked = 1 WHERE token_hash = $1 AND revoked = 0 AND expires_at > NOW()',
        [tokenHash]
      );
      if (claim.rowCount === 0) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'The session changed during refresh. Please try again.' });
      }
      newRefreshToken = await issueRefreshToken(user.id, user.tenant_id, req, client);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      await client.release();
    }

    setRefreshCookie(res, newRefreshToken, req);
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
        avatarUrl: user.avatar_url ?? null,
      },
    });
  } catch (err) {
    console.error('[Refresh Token Error]:', err.message);
    return res.status(503).json({ error: 'Could not refresh the session. Please try again.' });
  }
});

// ==========================================
// LOGOUT ENDPOINT
// ==========================================

router.put('/session-location/:id', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  const location = parseSessionLocation(req.body);
  if (!Number.isInteger(id) || id <= 0 || id > 2147483647 || !location || location.status === 'not_shared') {
    return res.status(400).json({ error: 'Invalid browser location reading.' });
  }

  try {
    const { rowCount } = await db.query(`
      UPDATE user_login_logs
      SET location_status = $1, latitude = $2, longitude = $3, location_accuracy_m = $4
      WHERE id = $5 AND user_id = $6 AND tenant_id = $7
        AND action = 'login' AND location_status = 'not_shared'
        AND created_at > NOW() - INTERVAL '15 minutes'
    `, [location.status, location.latitude ?? null, location.longitude ?? null,
      location.accuracy ?? null, id, req.user.id, req.user.tenantId]);

    if (!rowCount) return res.status(404).json({ error: 'A pending sign-in location was not found.' });
    return res.sendStatus(204);
  } catch (err) {
    console.error('[Session location] Could not store reading:', err.message);
    return res.status(500).json({ error: 'Could not record the browser location.' });
  }
});

router.post('/logout', async (req, res) => {
  const incomingRefreshToken = req.cookies?.[REFRESH_COOKIE];

  if (incomingRefreshToken) {
    try {
      let decoded;
      try {
        decoded = jwt.verify(incomingRefreshToken, REFRESH_SECRET);
      } catch (error) {
        if (!(error instanceof jwt.JsonWebTokenError)) throw error;
      }
      if (decoded?.sessionType === 'master') {
        const tokenHash = crypto.createHash('sha256').update(decoded.sessionToken).digest('hex');
        await db.query(`
          UPDATE platform.master_admin_sessions
          SET revoked = TRUE, revoked_at = CURRENT_TIMESTAMP
          WHERE token_hash = $1 AND revoked = FALSE
        `, [tokenHash]);
      } else {
        const tokenHash = crypto.createHash('sha256').update(incomingRefreshToken).digest('hex');
        const { rows } = await db.query(`
          UPDATE refresh_tokens SET revoked = 1
          WHERE token_hash = $1 AND revoked = 0
          RETURNING user_id AS id, tenant_id
        `, [tokenHash]);
        await db.query(`UPDATE user_sessions SET is_revoked = TRUE WHERE session_token_hash = $1`, [tokenHash]);
        if (rows[0]) {
          const location = req.body?.locationUserId === rows[0].id ? parseSessionLocation(req.body.location) || undefined : undefined;
          await logUserSessionLocation(rows[0], 'logout', req, location);
        }
      }
    } catch (err) {
      console.error('[Logout revocation error]:', err.message);
    }
  }

  res.clearCookie(REFRESH_COOKIE, { path: '/api/auth' });
  return res.json({ message: 'Logged out successfully.' });
});


// ── Profile: name and photo ─────────────────────────────────────────────────────────────────────
const AVATAR_MAX_CHARS = 180000; // the browser resizes to ~256px first; this is only a safety cap
router.put('/profile', authenticateToken, async (req, res) => {
  try {
    if (req.user.role === 'master_admin' || req.user.role === 'master') return res.status(400).json({ error: 'Use the platform console to edit this profile.' });
    const fullName = String(req.body?.fullName || '').trim().replace(/\s+/g, ' ');
    if (fullName.length < 2 || fullName.length > 80) return res.status(400).json({ error: 'Please enter your name (2 to 80 characters).' });
    await db.query('UPDATE users SET full_name = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2', [fullName, req.user.id]);
    res.json({ fullName });
  } catch (err) {
    console.error('[Profile] update failed:', err.message);
    res.status(500).json({ error: 'Could not update your profile.' });
  }
});

router.put('/profile/avatar', authenticateToken, async (req, res) => {
  try {
    if (req.user.role === 'master_admin' || req.user.role === 'master') return res.status(400).json({ error: 'Use the platform console to edit this profile.' });
    const dataUrl = String(req.body?.dataUrl || '');
    if (!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(dataUrl)) return res.status(400).json({ error: 'Please choose a PNG, JPG or WebP picture.' });
    if (dataUrl.length > AVATAR_MAX_CHARS) return res.status(413).json({ error: 'That picture is too large. Please choose a smaller one.' });
    await db.query('UPDATE users SET avatar_url = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2', [dataUrl, req.user.id]);
    res.json({ avatarUrl: dataUrl });
  } catch (err) {
    console.error('[Profile] avatar failed:', err.message);
    res.status(500).json({ error: 'Could not save your picture.' });
  }
});

router.delete('/profile/avatar', authenticateToken, async (req, res) => {
  try {
    if (req.user.role === 'master_admin' || req.user.role === 'master') return res.status(400).json({ error: 'Use the platform console to edit this profile.' });
    await db.query('UPDATE users SET avatar_url = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = $1', [req.user.id]);
    res.json({ avatarUrl: null });
  } catch (err) {
    res.status(500).json({ error: 'Could not remove your picture.' });
  }
});


// ── "I can't sign in": a request for the platform support team from someone with no session ──────────────────────
const supportRequestHits = new Map();
router.post('/support-request', async (req, res) => {
  const generic = { received: true, message: 'Thank you. The RMT support team has your request and will contact you on the email you gave.' };
  try {
    const email = String(req.body?.email || '').trim().toLowerCase().slice(0, 255);
    const name = String(req.body?.name || '').trim().slice(0, 120);
    const message = String(req.body?.message || '').trim().slice(0, 3000);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email)) return res.status(400).json({ error: 'Please enter the email address of your account.' });
    if (message.length < 10) return res.status(400).json({ error: 'Please tell us briefly what happened.' });
    const ipAddr = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.socket?.remoteAddress || 'unknown';
    const now = Date.now(); const hits = (supportRequestHits.get(ipAddr) || []).filter((t) => now - t < 3600000);
    if (hits.length >= 5) return res.status(429).json({ error: 'Too many requests from this network. Please try again in an hour.' });
    supportRequestHits.set(ipAddr, [...hits, now]);
    const { rows: matches } = await db.query(`SELECT id, tenant_id, full_name, email, role FROM users WHERE LOWER(email) = $1 OR LOWER(username) = $1 LIMIT 3`, [email]);
    const u = matches.length === 1 ? matches[0] : null;   // more than one organisation uses this email: support sorts it out by hand
    const { rows: [seq] } = await db.query(`SELECT nextval('platform.support_ticket_seq') AS n`);
    const ticketNo = `SUP-${seq.n}`;
    const subject = `Cannot sign in: ${email}`.slice(0, 200);
    const { rows: [t] } = await db.query(
      `INSERT INTO platform.support_tickets (ticket_no, tenant_id, user_id, user_name, user_email, user_role, category, priority, subject, description, source, status, user_unread, support_unread, contact_ip)
       VALUES ($1,$2,$3,$4,$5,$6,'sign_in','high',$7,$8,'public','open',FALSE,TRUE,$9) RETURNING id`,
      [ticketNo, u?.tenant_id ?? null, u?.id ?? null, u?.full_name || name || null, email, u?.role ?? null, subject,
        `${message}\n\n— Sent from the sign-in page. ${u ? 'The email matches an account.' : matches.length > 1 ? 'The email matches accounts in more than one organisation.' : 'No account matched this email.'}${name ? `\nName given: ${name}` : ''}`, ipAddr]);
    await db.query(`INSERT INTO platform.support_messages (ticket_id, author_type, author_name, body) VALUES ($1,'user',$2,$3)`, [t.id, u?.full_name || name || email, message]);
    return res.status(201).json(generic);
  } catch (err) {
    console.error('[support-request]', err.message);
    return res.status(201).json(generic);   // never reveal whether an account exists
  }
});

// Get current user
router.get('/me', authenticateToken, async (req, res) => {
  try {
    if (req.user.role === 'master_admin' || req.user.role === 'master') {
      const { rows: mRows } = await db.query(
        'SELECT id, username, email, full_name, is_active, role FROM platform.master_admins WHERE id = $1',
        [req.user.id]
      );
      const admin = mRows[0];
      if (!admin) return res.status(404).json({ error: 'User not found.' });
      return res.json({
        id: admin.id,
        username: admin.username,
        fullName: admin.full_name,
        email: admin.email,
        role: 'master_admin',
        platformRole: admin.role || 'owner',
        avatarColor: '#a855f7',
        termsAccepted: true,
      });
    }

    const { rows } = await db.query(
      'SELECT id, username, email, full_name, role, avatar_color, avatar_url, department_id, category_id, terms_accepted_at FROM users WHERE id = $1',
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
        avatarUrl: user.avatar_url ?? null,
      termsAccepted: Boolean(user.terms_accepted_at),
      mustChangePassword: Boolean(user.must_change_password),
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
    await db.query(
      'UPDATE users SET password = $1, must_change_password = FALSE, failed_login_attempts = 0, consecutive_failed_logins = 0, locked_until = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = $2',
      [hash, req.user.id]
    );

    // Revoke all other sessions (Section 5.3)
    const incomingRefreshToken = req.cookies?.[REFRESH_COOKIE];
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

// POST /api/auth/first-login-password (Sets permanent password upon first login with temporary password)
router.post('/first-login-password', authenticateToken, async (req, res) => {
  try {
    const currentPassword = req.body?.currentPassword || req.body?.current_password;
    const newPassword = req.body?.newPassword || req.body?.new_password;
    if (!newPassword) {
      return res.status(400).json({ error: 'New permanent password is required.' });
    }

    const { rows } = await db.query(
      `SELECT u.*, t.company_name FROM users u LEFT JOIN tenants t ON u.tenant_id = t.id WHERE u.id = $1`,
      [req.user.id]
    );
    const user = rows[0];
    if (!user) return res.status(404).json({ error: 'User not found.' });

    // If currentPassword is provided, verify it
    if (currentPassword) {
      const { valid: currentValid } = await verifyPassword(user.password, currentPassword);
      if (!currentValid) {
        return res.status(400).json({ error: 'Current temporary password is incorrect.' });
      }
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

    // Prevent reusing current password
    const { valid: isSamePassword } = await verifyPassword(user.password, newPassword);
    if (isSamePassword) {
      return res.status(400).json({ error: 'New password cannot be the same as your temporary password.' });
    }

    const newHash = await hashPassword(newPassword);
    await db.query(
      `UPDATE users 
       SET password = $1, 
           must_change_password = FALSE, 
           failed_login_attempts = 0, 
           consecutive_failed_logins = 0, 
           locked_until = NULL, 
           updated_at = CURRENT_TIMESTAMP 
       WHERE id = $2`,
      [newHash, user.id]
    );

    await logAudit(req, {
      action: 'user.first_login_password_set',
      targetType: 'user',
      targetId: user.id
    });

    const scopeNames = await fetchScopeNames(user.department_id, user.category_id);
    const updatedUser = {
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
        avatarUrl: user.avatar_url ?? null,
      mustChangePassword: false,
    };

    const newAccessToken = issueSession({ ...user, must_change_password: false });
    return res.json({
      message: 'Permanent password set successfully.',
      token: newAccessToken,
      user: updatedUser
    });
  } catch (err) {
    console.error('[first-login-password error]', err);
    res.status(500).json({ error: 'Failed to set permanent password.' });
  }
});

export default router;
