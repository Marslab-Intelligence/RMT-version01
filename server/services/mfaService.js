/**
 * mfaService.js — authenticator-app (TOTP) second factor for tenant users and Master Admins.
 *
 * One implementation, two storage adapters ("subjects"):
 *   'user'   -> marslab_schema.user_mfa_factors
 *   'master' -> platform.master_admins (totp_* columns)
 *
 * Enrolment is two-step and idempotent: start (shows QR / manual key; the same pending secret is
 * reused until confirmed) -> confirm (user types a valid code; only then is the factor enrolled and
 * backup codes are issued, once). Codes are 6-digit / 30-second TOTP with +/-1 step clock tolerance,
 * each time-step is accepted only once (replay protection stored in the database), and repeated wrong
 * codes lock the factor for a while.
 */
import crypto from 'crypto';
import { generateSecret, verify as verifyTotp, generateURI } from 'otplib';
import QRCode from 'qrcode';
import db from '../db.js';
import { encryptSecret, decryptSecret, hashSha256 } from '../utils/crypto.js';

export const MFA_STEP_SECONDS = 30;
export const MFA_MAX_ATTEMPTS = 5;
export const MFA_LOCK_MINUTES = 15;

// ── pure helpers (unit-tested in test/mfa.test.js) ───────────────────────────
import { normalizeCode, isTotpShape, isBackupShape, generateBackupCodes, formatManualKey } from '../utils/mfaHelpers.js';
export { normalizeCode, isTotpShape, isBackupShape, generateBackupCodes, formatManualKey };

async function checkTotp(secret, token) {
  try {
    const r = await verifyTotp({ secret, token, epochTolerance: MFA_STEP_SECONDS });
    if (r && r.valid) return { ok: true, step: Number(r.timeStep) };
  } catch (_) { /* fall through */ }
  return { ok: false };
}

// ── storage adapters ──────────────────────────────────────────────────────────
const adapters = {
  user: {
    async load(id) {
      const { rows } = await db.query(
        `SELECT secret, backup_codes, is_enrolled, last_used_step, failed_attempts, locked_until, login_locked_until
           FROM user_mfa_factors WHERE user_id = $1 AND factor_type = 'totp'`, [id]);
      const r = rows[0];
      if (!r) return null;
      return { secretEnc: r.secret, enrolled: Boolean(r.is_enrolled), backup: r.backup_codes || [], lastStep: r.last_used_step, lockedUntil: r.locked_until, loginLockedUntil: r.login_locked_until };
    },
    async savePending(id, enc, ctx) {
      let tenantId = ctx.tenantId;
      if (!tenantId) {
        const { rows } = await db.query('SELECT tenant_id FROM users WHERE id = $1', [id]);
        tenantId = rows[0]?.tenant_id || null;
      }
      await db.query(
        `INSERT INTO user_mfa_factors (tenant_id, user_id, factor_type, secret, backup_codes, is_enrolled, failed_attempts, last_used_step, updated_at)
         VALUES ($1, $2, 'totp', $3, '{}', FALSE, 0, NULL, CURRENT_TIMESTAMP)
         ON CONFLICT (user_id, factor_type) DO UPDATE
           SET secret = $3, backup_codes = '{}', is_enrolled = FALSE, failed_attempts = 0, locked_until = NULL,
               last_used_step = NULL, updated_at = CURRENT_TIMESTAMP`,
        [tenantId, id, enc]);
    },
    async confirm(id, hashed, step) {
      await db.query(
        `UPDATE user_mfa_factors SET is_enrolled = TRUE, enrolled_at = CURRENT_TIMESTAMP,
                backup_codes = CASE WHEN array_length(backup_codes, 1) > 0 THEN backup_codes ELSE $2 END,
                last_used_step = $3, last_used_at = CURRENT_TIMESTAMP, failed_attempts = 0, locked_until = NULL, updated_at = CURRENT_TIMESTAMP
          WHERE user_id = $1 AND factor_type = 'totp'`, [id, hashed, step]);
    },
    async success(id, step) {
      await db.query(
        `UPDATE user_mfa_factors SET last_used_step = COALESCE($2, last_used_step), last_used_at = CURRENT_TIMESTAMP,
                failed_attempts = 0, locked_until = NULL, updated_at = CURRENT_TIMESTAMP
          WHERE user_id = $1 AND factor_type = 'totp'`, [id, step ?? null]);
    },
    async failure(id) {
      await db.query(
        `UPDATE user_mfa_factors
            SET failed_attempts = CASE WHEN failed_attempts + 1 >= $2 THEN 0 ELSE failed_attempts + 1 END,
                locked_until = CASE WHEN failed_attempts + 1 >= $2 THEN CURRENT_TIMESTAMP + ($3 || ' minutes')::interval ELSE locked_until END
          WHERE user_id = $1 AND factor_type = 'totp'`, [id, MFA_MAX_ATTEMPTS, String(MFA_LOCK_MINUTES)]);
    },
    async loginFailure(id) {
      await db.query(
        `UPDATE user_mfa_factors
            SET login_failed_attempts = CASE WHEN login_failed_attempts + 1 >= $2 THEN 0 ELSE login_failed_attempts + 1 END,
                login_locked_until = CASE WHEN login_failed_attempts + 1 >= $2 THEN CURRENT_TIMESTAMP + ($3 || ' minutes')::interval ELSE login_locked_until END
          WHERE user_id = $1 AND factor_type = 'totp'`, [id, MFA_MAX_ATTEMPTS, String(MFA_LOCK_MINUTES)]);
    },
    async loginSuccess(id, step) {
      await db.query(
        `UPDATE user_mfa_factors SET last_used_step = COALESCE($2, last_used_step), last_used_at = CURRENT_TIMESTAMP,
                login_failed_attempts = 0, login_locked_until = NULL, updated_at = CURRENT_TIMESTAMP
          WHERE user_id = $1 AND factor_type = 'totp'`, [id, step ?? null]);
    },
    async setBackup(id, hashed) {
      await db.query(`UPDATE user_mfa_factors SET backup_codes = $2, updated_at = CURRENT_TIMESTAMP WHERE user_id = $1 AND factor_type = 'totp'`, [id, hashed]);
    },
    async reset(id) { await db.query('DELETE FROM user_mfa_factors WHERE user_id = $1', [id]); },
  },

  master: {
    async load(id) {
      const { rows } = await db.query(
        `SELECT totp_secret, totp_pending_secret, totp_enabled, backup_codes, totp_last_step, totp_locked_until
           FROM platform.master_admins WHERE id = $1`, [id]);
      const r = rows[0];
      if (!r) return null;
      const enrolled = Boolean(r.totp_enabled && r.totp_secret);
      const secretEnc = enrolled ? r.totp_secret : r.totp_pending_secret;
      if (!secretEnc) return null;
      return { secretEnc, enrolled, backup: r.backup_codes || [], lastStep: r.totp_last_step, lockedUntil: r.totp_locked_until };
    },
    async savePending(id, enc) {
      await db.query(
        `UPDATE platform.master_admins SET totp_pending_secret = $2, totp_failed = 0, totp_locked_until = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = $1`, [id, enc]);
    },
    async confirm(id, hashed, step) {
      await db.query(
        `UPDATE platform.master_admins SET totp_secret = totp_pending_secret, totp_pending_secret = NULL, totp_enabled = TRUE,
                totp_verified_at = CURRENT_TIMESTAMP, backup_codes = $2, totp_last_step = $3, totp_failed = 0, totp_locked_until = NULL, updated_at = CURRENT_TIMESTAMP
          WHERE id = $1`, [id, hashed, step]);
    },
    async success(id, step) {
      await db.query(
        `UPDATE platform.master_admins SET totp_last_step = COALESCE($2, totp_last_step), totp_failed = 0, totp_locked_until = NULL WHERE id = $1`, [id, step ?? null]);
    },
    async failure(id) {
      await db.query(
        `UPDATE platform.master_admins
            SET totp_failed = CASE WHEN totp_failed + 1 >= $2 THEN 0 ELSE totp_failed + 1 END,
                totp_locked_until = CASE WHEN totp_failed + 1 >= $2 THEN CURRENT_TIMESTAMP + ($3 || ' minutes')::interval ELSE totp_locked_until END
          WHERE id = $1`, [id, MFA_MAX_ATTEMPTS, String(MFA_LOCK_MINUTES)]);
    },
    async setBackup(id, hashed) { await db.query(`UPDATE platform.master_admins SET backup_codes = $2 WHERE id = $1`, [id, hashed]); },
    async reset(id) {
      await db.query(
        `UPDATE platform.master_admins SET totp_secret = NULL, totp_pending_secret = NULL, totp_enabled = FALSE, totp_verified_at = NULL,
                backup_codes = NULL, totp_last_step = NULL, totp_failed = 0, totp_locked_until = NULL WHERE id = $1`, [id]);
    },
  },
};
const A = (type) => {
  const a = adapters[type];
  if (!a) throw new Error(`Unknown MFA subject type: ${type}`);
  return a;
};

const lockedMessage = (until) => {
  const mins = Math.max(1, Math.ceil((new Date(until).getTime() - Date.now()) / 60000));
  return `Too many wrong codes. Try again in ${mins} minute${mins === 1 ? '' : 's'}.`;
};

// ── public API ────────────────────────────────────────────────────────────────
export async function getMfaStatus(type, id) {
  const f = await A(type).load(id);
  return { enrolled: Boolean(f?.enrolled), pending: Boolean(f && !f.enrolled), backupRemaining: f?.enrolled ? f.backup.length : 0 };
}

/** Start (or resume) enrolment. The same pending secret is returned until it is confirmed. */
export async function startEnrolment(type, id, { email, issuer, tenantId = null, fresh = false } = {}) {
  const a = A(type);
  let f = await a.load(id);
  if (f?.enrolled) throw Object.assign(new Error('Already enrolled'), { code: 'ALREADY_ENROLLED' });
  let secret = null;
  if (f && !fresh) {
    // A pending secret that can no longer be decrypted (for example left over from an older key) is simply replaced.
    try { secret = decryptSecret(f.secretEnc); } catch (_) { secret = null; }
  }
  if (!secret) {
    secret = generateSecret();
    await a.savePending(id, encryptSecret(secret), { tenantId });
  }
  const otpauthUri = generateURI({ label: email || `${type}_${id}`, issuer: issuer || 'RMT', secret });
  const qrCodeUrl = await QRCode.toDataURL(otpauthUri, { margin: 1, width: 240 });
  return { qrCodeUrl, manualKey: formatManualKey(secret), issuer: issuer || 'RMT' };
}

/** Confirm enrolment with the first valid code. Returns backup codes ONCE. */
export async function confirmEnrolment(type, id, rawCode) {
  const a = A(type);
  const f = await a.load(id);
  if (!f) return { ok: false, error: 'Enrolment was not started.' };
  if (f.enrolled) return { ok: false, error: 'Already enrolled.' };
  if (f.lockedUntil && new Date(f.lockedUntil) > new Date()) return { ok: false, locked: true, error: lockedMessage(f.lockedUntil) };
  const code = normalizeCode(rawCode);
  const res = isTotpShape(code) ? await checkTotp(decryptSecret(f.secretEnc), code) : { ok: false };
  if (!res.ok) {
    await a.failure(id);
    return { ok: false, error: 'That code is not correct. Check the code in your authenticator app and try again.' };
  }
  const { plain, hashed } = generateBackupCodes();
  await a.confirm(id, hashed, res.step);
  return { ok: true, backupCodes: plain };
}

/**
 * Verify a 6-digit code or a single-use backup code for an enrolled factor.
 * scope 'login' is the "authenticator code only" path (sign in / password reset without a password):
 * it accepts 6-digit codes only and uses its own failure counter, so wrong guesses there can never lock the
 * owner out of the normal password + code sign-in.
 */
export async function verifyCode(type, id, rawCode, { scope = 'mfa' } = {}) {
  const a = A(type);
  const f = await a.load(id);
  if (!f || (!f.enrolled && !f.secretEnc)) return { valid: false, error: 'Authenticator is not set up for this account.' };
  const loginScope = scope === 'login';
  if (loginScope && type !== 'user') return { valid: false, error: 'Not available for this account.' };
  const lockedUntil = loginScope ? f.loginLockedUntil : f.lockedUntil;
  if (lockedUntil && new Date(lockedUntil) > new Date()) return { valid: false, locked: true, error: lockedMessage(lockedUntil) };
  const code = normalizeCode(rawCode);
  if (!code) return { valid: false, error: 'Enter the code from your authenticator app.' };

  // If factor is pending enrollment, confirm it with valid TOTP code
  if (!f.enrolled) {
    if (isTotpShape(code)) {
      const res = await checkTotp(decryptSecret(f.secretEnc), code);
      if (res.ok) {
        await a.confirm(id, f.backup, res.step);
        return { valid: true, type: 'totp' };
      }
    }
    return { valid: false, error: 'Invalid code.' };
  }

  const fail = () => (loginScope ? a.loginFailure(id) : a.failure(id));
  const ok = (step) => (loginScope ? a.loginSuccess(id, step) : a.success(id, step));

  if (isTotpShape(code)) {
    const res = await checkTotp(decryptSecret(f.secretEnc), code);
    if (res.ok) {
      if (f.lastStep != null && res.step <= Number(f.lastStep)) {
        // Same (or older) time-step already used: a replay. Not counted as a brute-force attempt.
        return { valid: false, error: 'That code has already been used. Wait for the next code in your app.' };
      }
      await ok(res.step);
      return { valid: true, type: 'totp' };
    }
  } else if (!loginScope && isBackupShape(code)) {
    const hash = hashSha256(code.toUpperCase());
    const idx = f.backup.indexOf(hash);
    if (idx !== -1) {
      const rest = f.backup.filter((_, i) => i !== idx);
      await a.setBackup(id, rest);
      await a.success(id, null);
      return { valid: true, type: 'backup_code', remainingBackupCodes: rest.length };
    }
  }
  await fail();
  return { valid: false, error: 'Invalid code or already been used.' };
}

export async function regenerateBackupCodes(type, id) {
  const { plain, hashed } = generateBackupCodes();
  await A(type).setBackup(id, hashed);
  return plain;
}

export async function resetMfa(type, id) {
  await A(type).reset(id);
  await db.query('DELETE FROM marslab_schema.mfa_trusted_devices WHERE subject_type = $1 AND subject_id = $2', [type, String(id)]);
}

// ── remember-this-device ──────────────────────────────────────────────────────
const TRUST_COOKIE = `${process.env.REFRESH_COOKIE_NAME || 'rmt_refresh_token'}_mfa_trust`;
const MAX_TRUST_TOKENS = 5;

const readTrustTokens = (req) => String(req.cookies?.[TRUST_COOKIE] || '').split(',').map((s) => s.trim()).filter((s) => /^[0-9a-f]{64}$/.test(s));

export async function isTrustedDevice(req, type, id) {
  const tokens = readTrustTokens(req);
  if (tokens.length === 0) return false;
  const { rows } = await db.query(
    `UPDATE marslab_schema.mfa_trusted_devices SET last_used_at = CURRENT_TIMESTAMP
      WHERE subject_type = $1 AND subject_id = $2 AND expires_at > CURRENT_TIMESTAMP AND token_hash = ANY($3)
      RETURNING id`,
    [type, String(id), tokens.map((t) => hashSha256(t))]);
  return rows.length > 0;
}

export async function trustDevice(req, res, type, id, days) {
  if (!days || days < 1) return;
  const token = crypto.randomBytes(32).toString('hex');
  await db.query(
    `INSERT INTO marslab_schema.mfa_trusted_devices (subject_type, subject_id, token_hash, user_agent, ip_address, expires_at)
     VALUES ($1, $2, $3, $4, $5, CURRENT_TIMESTAMP + ($6 || ' days')::interval)`,
    [type, String(id), hashSha256(token), String(req.headers['user-agent'] || '').slice(0, 300), req.ip || null, String(days)]);
  const kept = readTrustTokens(req).slice(-(MAX_TRUST_TOKENS - 1));
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https' || process.env.NODE_ENV === 'production';
  res.cookie(TRUST_COOKIE, [...kept, token].join(','), {
    httpOnly: true, secure: Boolean(isHttps), sameSite: 'strict', maxAge: days * 24 * 60 * 60 * 1000, path: '/api/auth',
  });
}

export async function revokeTrustedDevices(type, id) {
  await db.query('DELETE FROM marslab_schema.mfa_trusted_devices WHERE subject_type = $1 AND subject_id = $2', [type, String(id)]);
}

// ── compatibility wrappers (password reset / step-up call sites) ──────────────
export async function verifyMfaTokenOrBackup(userId, candidateCode) {
  return verifyCode('user', userId, candidateCode);
}

export async function setupMfaForUser(userId, email, issuer) {
  const secret = generateSecret();
  const { plain, hashed } = generateBackupCodes();
  const { rows } = await db.query('SELECT tenant_id FROM users WHERE id = $1', [userId]);
  const tenantId = rows[0]?.tenant_id || null;
  const encSecret = encryptSecret(secret);

  await db.query(
    `INSERT INTO user_mfa_factors (tenant_id, user_id, factor_type, secret, backup_codes, is_enrolled, failed_attempts, last_used_step, updated_at)
     VALUES ($1, $2, 'totp', $3, $4, FALSE, 0, NULL, CURRENT_TIMESTAMP)
     ON CONFLICT (user_id, factor_type) DO UPDATE
       SET secret = $3, backup_codes = $4, is_enrolled = FALSE, failed_attempts = 0, locked_until = NULL,
           last_used_step = NULL, updated_at = CURRENT_TIMESTAMP`,
    [tenantId, userId, encSecret, hashed]
  );

  const otpauthUri = generateURI({ label: email || `user_${userId}`, issuer: issuer || 'RMT', secret });
  const qrCodeUrl = await QRCode.toDataURL(otpauthUri, { margin: 1, width: 240 });

  return {
    secret,
    backupCodes: plain,
    qrCodeUrl,
    manualKey: formatManualKey(secret),
    issuer: issuer || 'RMT',
  };
}

