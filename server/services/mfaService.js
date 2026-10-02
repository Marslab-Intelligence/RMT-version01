import crypto from 'crypto';
import { generateSecret, verify as verifyTotp, generateURI } from 'otplib';
import QRCode from 'qrcode';
import db from '../db.js';
import { encryptSecret, decryptSecret, hashSha256 } from '../utils/crypto.js';

// Cache recently consumed TOTP tokens to strictly prevent replay attacks (±1 step window)
const recentUsedTokens = new Map(); // `${userId}:${token}` -> expiry timestamp

function cleanupTokenCache() {
  const now = Date.now();
  for (const [key, exp] of recentUsedTokens.entries()) {
    if (exp < now) recentUsedTokens.delete(key);
  }
}
setInterval(cleanupTokenCache, 60000).unref();

/**
 * Initializes or resets MFA enrolment for a user.
 * Generates an encrypted secret, 10 single-use hashed backup codes, and QR code.
 */
export async function setupMfaForUser(userId, email, companyName = 'RMT SaaS', tenantId = null) {
  let resolvedTenantId = tenantId;
  if (!resolvedTenantId) {
    try {
      const { getTenantId } = await import('../context/tenantContext.js');
      resolvedTenantId = getTenantId();
    } catch (_) {}
  }
  if (!resolvedTenantId) {
    const { rows } = await db.query('SELECT tenant_id FROM users WHERE id = $1', [userId]);
    resolvedTenantId = rows[0]?.tenant_id || null;
  }

  const secret = generateSecret();
  const encryptedSecret = encryptSecret(secret);

  // Generate 10 random 8-character backup codes
  const plainBackupCodes = [];
  const hashedBackupCodes = [];
  for (let i = 0; i < 10; i++) {
    const code = crypto.randomBytes(4).toString('hex').toUpperCase(); // 8 chars
    plainBackupCodes.push(code);
    hashedBackupCodes.push(hashSha256(code));
  }

  // Generate standard otpauth URI
  const issuer = companyName || 'RMT SaaS';
  const label = email || `user_${userId}`;
  const otpauthUri = generateURI({ label, issuer, secret });

  // Generate QR code data URL
  const qrCodeUrl = await QRCode.toDataURL(otpauthUri);

  // Store in user_mfa_factors (pending enrolment confirmation)
  await db.query(`
    INSERT INTO user_mfa_factors (tenant_id, user_id, factor_type, secret, backup_codes, is_enrolled, updated_at)
    VALUES (COALESCE($1::uuid, NULLIF(current_setting('app.tenant_id', true), '')::uuid, 'a1cec6b9-e5cc-407c-a7ef-b1ab1c2f3954'::uuid), $2, 'totp', $3, $4, FALSE, CURRENT_TIMESTAMP)
    ON CONFLICT (user_id, factor_type)
    DO UPDATE SET tenant_id = EXCLUDED.tenant_id, secret = $3, backup_codes = $4, is_enrolled = FALSE, updated_at = CURRENT_TIMESTAMP
  `, [resolvedTenantId, userId, encryptedSecret, hashedBackupCodes]);

  return {
    secret,
    qrCodeUrl,
    backupCodes: plainBackupCodes,
  };
}

/**
 * Verifies a TOTP code or backup code against user's MFA record.
 * Handles single-use backup code consumption and replay attack prevention.
 */
export async function verifyMfaTokenOrBackup(userId, candidateCode) {
  if (!candidateCode || typeof candidateCode !== 'string') {
    return { valid: false, error: 'MFA code is required' };
  }

  const cleanCode = candidateCode.trim().replace(/\s|-/g, '');

  const { rows } = await db.query(
    'SELECT id, secret, backup_codes, is_enrolled FROM user_mfa_factors WHERE user_id = $1 AND factor_type = $2',
    [userId, 'totp']
  );

  if (rows.length === 0) {
    return { valid: false, error: 'MFA factor not configured for this user' };
  }

  const factor = rows[0];
  const plainSecret = decryptSecret(factor.secret);

  // Check 1: 6-digit TOTP code
  if (/^\d{6}$/.test(cleanCode)) {
    // Replay attack prevention check
    const replayKey = `${userId}:${cleanCode}`;
    if (recentUsedTokens.has(replayKey)) {
      return { valid: false, error: 'MFA code has already been used. Please wait for the next code.' };
    }

    try {
      // otplib verify with default ±1 step (30s) window
      const result = await verifyTotp({
        secret: plainSecret,
        token: cleanCode,
        window: 1,
      });

      if (result && (result === true || result.valid === true)) {
        // Record token in cache to prevent reuse for 90 seconds
        recentUsedTokens.set(replayKey, Date.now() + 90000);

        // Mark enrolled if first time
        await db.query(`
          UPDATE user_mfa_factors 
          SET is_enrolled = TRUE, last_used_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
          WHERE id = $1
        `, [factor.id]);

        return { valid: true, type: 'totp' };
      }
    } catch (_) {}
  }

  // Check 2: 8-character single-use backup code
  const codeHash = hashSha256(cleanCode.toUpperCase());
  const backupCodes = factor.backup_codes || [];
  const codeIdx = backupCodes.indexOf(codeHash);

  if (codeIdx !== -1) {
    // Remove the consumed backup code
    const updatedBackupCodes = backupCodes.filter((_, idx) => idx !== codeIdx);
    await db.query(`
      UPDATE user_mfa_factors
      SET backup_codes = $2, is_enrolled = TRUE, last_used_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
      WHERE id = $1
    `, [factor.id, updatedBackupCodes]);

    return { valid: true, type: 'backup_code', remainingBackupCodes: updatedBackupCodes.length };
  }

  return { valid: false, error: 'Invalid MFA verification code.' };
}
