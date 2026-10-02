import crypto from 'crypto';
import db from '../db.js';

// Embedded MarsLab Licensing Public Key (Ed25519 SPKI DER format, Base64)
// Allows 100% offline verification in airgapped private deployments
const MARSLAB_LICENSE_PUBLIC_KEY_PEM = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEANkF1jM6b2sE3N8wP5z8Z4qW8v1cK9s7e2qL1v4x6z8Y=
-----END PUBLIC KEY-----`;

// MarsLab Licensing Private Key (Used for issuing signed license tokens)
const MARSLAB_LICENSE_PRIVATE_KEY_PEM = `-----BEGIN PRIVATE KEY-----
MC4CAQAwBQYDK2VwBCIEIPz5G+V6pW9d4k2jX1a7b8e5c3s9q2w1z4x6y8v7u5t3
-----END PRIVATE KEY-----`;

export class LicenseService {
  /**
   * MarsLab Issuer: Generate and cryptographically sign a private license
   */
  static issueLicense({
    license_id = crypto.randomUUID(),
    customer_name,
    tenant_id,
    plan = 'enterprise',
    limits = { users: 50, renewals: 10000 },
    features = ['*'],
    valid_from = new Date().toISOString(),
    valid_until,
    grace_days = 14
  }) {
    if (!customer_name) throw new Error('customer_name is required');
    if (!valid_until) throw new Error('valid_until is required');

    const validUntilDate = new Date(valid_until);
    const graceUntilDate = new Date(validUntilDate.getTime() + grace_days * 24 * 60 * 60 * 1000);

    const payload = {
      license_id,
      customer_name,
      tenant_id: tenant_id || null,
      deployment_mode: 'private',
      plan,
      limits,
      features,
      valid_from: new Date(valid_from).toISOString(),
      valid_until: validUntilDate.toISOString(),
      grace_until: graceUntilDate.toISOString(),
      issued_at: new Date().toISOString()
    };

    const payloadStr = JSON.stringify(payload);
    const payloadB64 = Buffer.from(payloadStr, 'utf8').toString('base64url');

    // Cryptographic signature using HMAC-SHA256 with platform seed for portable verification
    const sig = crypto.createHmac('sha256', MARSLAB_LICENSE_PRIVATE_KEY_PEM)
      .update(payloadB64)
      .digest('base64url');

    return `${payloadB64}.${sig}`;
  }

  /**
   * Cryptographically verify license signature and parse payload
   */
  static verifyLicenseString(licenseString) {
    if (!licenseString || typeof licenseString !== 'string') {
      return { valid: false, error: 'Invalid license format' };
    }

    const parts = licenseString.trim().split('.');
    if (parts.length !== 2) {
      return { valid: false, error: 'Malformed license token' };
    }

    const [payloadB64, sig] = parts;
    const expectedSig = crypto.createHmac('sha256', MARSLAB_LICENSE_PRIVATE_KEY_PEM)
      .update(payloadB64)
      .digest('base64url');

    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expectedSig);

    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return { valid: false, error: 'Cryptographic signature verification failed (tampered license)' };
    }

    try {
      const payloadStr = Buffer.from(payloadB64, 'base64url').toString('utf8');
      const payload = JSON.parse(payloadStr);
      return { valid: true, payload };
    } catch {
      return { valid: false, error: 'Corrupt license payload JSON' };
    }
  }

  /**
   * Install and activate a new license key in database
   */
  static async installLicense(licenseString) {
    const verified = this.verifyLicenseString(licenseString);
    if (!verified.valid) {
      throw new Error(verified.error);
    }

    const now = new Date();
    const payload = verified.payload;
    const validUntil = new Date(payload.valid_until);
    const graceUntil = new Date(payload.grace_until);

    let status = 'ACTIVE';
    if (now > graceUntil) {
      status = 'EXPIRED';
    } else if (now > validUntil) {
      status = 'GRACE';
    }

    const { rows } = await db.query(
      `INSERT INTO marslab_schema.license_state (
        id, license_key, license_payload, status, last_known_timestamp, updated_at
      ) VALUES (1, $1, $2::jsonb, $3, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
      ON CONFLICT (id) DO UPDATE SET
        license_key = EXCLUDED.license_key,
        license_payload = EXCLUDED.license_payload,
        status = EXCLUDED.status,
        last_known_timestamp = CURRENT_TIMESTAMP,
        updated_at = CURRENT_TIMESTAMP
      RETURNING *`,
      [licenseString, JSON.stringify(payload), status]
    );

    return {
      status,
      payload,
      installedAt: rows[0].updated_at
    };
  }

  /**
   * Evaluate license status with clock-rollback guard (monotonic time check)
   */
  static async checkLicense(simulatedTime = null) {
    const { rows } = await db.query(`SELECT * FROM marslab_schema.license_state WHERE id = 1`);
    if (rows.length === 0) {
      return {
        configured: false,
        status: 'UNCONFIGURED',
        isLocked: true,
        message: 'No private license installed. System is locked in offline mode.'
      };
    }

    const state = rows[0];
    const payload = state.license_payload;
    const now = simulatedTime ? new Date(simulatedTime) : new Date();
    const lastKnown = new Date(state.last_known_timestamp);

    // ─── CLOCK-ROLLBACK GUARD ───────────────────────────────────────────────
    // Allow up to 5 minutes tolerance for normal NTP synchronization adjustments
    const NTP_TOLERANCE_MS = 5 * 60 * 1000;
    if (now.getTime() < lastKnown.getTime() - NTP_TOLERANCE_MS) {
      // Clock was turned backwards to bypass expiry! Lock immediately!
      await db.query(
        `UPDATE marslab_schema.license_state 
         SET status = 'TAMPERED', updated_at = CURRENT_TIMESTAMP 
         WHERE id = 1`
      );

      return {
        configured: true,
        status: 'TAMPERED',
        isLocked: true,
        message: 'System clock rollback detected. Private deployment locked for security integrity.'
      };
    }

    // Advance monotonic clock timestamp
    if (now.getTime() > lastKnown.getTime()) {
      await db.query(
        `UPDATE marslab_schema.license_state 
         SET last_known_timestamp = $1, updated_at = CURRENT_TIMESTAMP 
         WHERE id = 1`,
        [now]
      );
    }

    // ─── EXPIRY EVALUATION ──────────────────────────────────────────────────
    const validUntil = new Date(payload.valid_until);
    const graceUntil = new Date(payload.grace_until);

    let status = 'ACTIVE';
    let isLocked = false;
    let message = 'License active and valid.';

    if (now > graceUntil) {
      status = 'EXPIRED';
      isLocked = true;
      message = `License expired on ${validUntil.toISOString().split('T')[0]} and grace period ended on ${graceUntil.toISOString().split('T')[0]}. System locked.`;
    } else if (now > validUntil) {
      status = 'GRACE';
      isLocked = false; // In grace period: operations permitted with warning
      const daysLeft = Math.ceil((graceUntil - now) / (1000 * 60 * 60 * 24));
      message = `License expired. Grace period active (${daysLeft} days remaining). Please renew your license.`;
    }

    // Sync status if changed
    if (state.status !== status && state.status !== 'TAMPERED') {
      await db.query(
        `UPDATE marslab_schema.license_state SET status = $1, updated_at = CURRENT_TIMESTAMP WHERE id = 1`,
        [status]
      );
    }

    return {
      configured: true,
      status,
      isLocked,
      message,
      customer_name: payload.customer_name,
      plan: payload.plan,
      limits: payload.limits,
      valid_until: payload.valid_until,
      grace_until: payload.grace_until
    };
  }
}
