import crypto from 'node:crypto';
import db from '../db.js';

// Offline deployments configure the issuer's Ed25519 public key.
export class LicenseService {
  static verifyLicenseString(licenseString, verificationKey = process.env.RMT_LICENSE_VERIFY_PUBLIC_KEY) {
    if (typeof licenseString !== 'string' || licenseString.length > 16384) {
      return { valid: false, error: 'Invalid license format' };
    }

    const match = /^([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/.exec(licenseString.trim());
    if (!match) return { valid: false, error: 'Malformed license token' };
    const [, payloadB64, signature] = match;
    const sig = Buffer.from(signature, 'base64url');
    if (sig.length !== 64 || sig.toString('base64url') !== signature) {
      return { valid: false, error: 'Cryptographic signature verification failed (tampered or legacy license)' };
    }

    let key;
    try {
      const publicPem = verificationKey?.replace(/\\n/g, '\n').trim();
      if (!publicPem?.startsWith('-----BEGIN PUBLIC KEY-----')) throw new Error('A public key is required');
      key = crypto.createPublicKey(publicPem);
      if (key.asymmetricKeyType !== 'ed25519') throw new Error('Unsupported verification key type');
    } catch {
      return { valid: false, error: 'License verification key is not configured correctly' };
    }
    if (!crypto.verify(null, Buffer.from(payloadB64), key, sig)) {
      return { valid: false, error: 'Cryptographic signature verification failed (tampered license)' };
    }

    try {
      const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
      const dateFields = ['valid_from', 'valid_until', 'grace_until'];
      const times = dateFields.map(field => typeof payload?.[field] === 'string' ? Date.parse(payload[field]) : NaN);
      if (payload?.deployment_mode !== 'private' || times.some(time => !Number.isFinite(time))
          || times[0] > times[1] || times[1] > times[2]) {
        return { valid: false, error: 'Invalid signed license payload' };
      }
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
    if (now < new Date(payload.valid_from)) {
      status = 'INACTIVE';
    } else if (now > graceUntil) {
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
    const verified = this.verifyLicenseString(state.license_key);
    if (!verified.valid) {
      return {
        configured: true, status: 'INVALID', isLocked: true,
        message: 'The installed license could not be verified. Install a license from the current issuer.',
      };
    }
    const payload = verified.payload;
    const now = simulatedTime ? new Date(simulatedTime) : new Date();
    const lastKnown = new Date(state.last_known_timestamp);

    // ─── CLOCK-ROLLBACK GUARD ───────────────────────────────────────────────
    // Allow up to 5 minutes tolerance for normal NTP synchronization adjustments
    const NTP_TOLERANCE_MS = 5 * 60 * 1000;
    if (state.status === 'TAMPERED' || now.getTime() < lastKnown.getTime() - NTP_TOLERANCE_MS) {
      if (state.status !== 'TAMPERED') {
        await db.query(
          `UPDATE marslab_schema.license_state
           SET status = 'TAMPERED', updated_at = CURRENT_TIMESTAMP
           WHERE id = 1 AND license_key = $1`,
          [state.license_key],
        );
      }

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
         SET last_known_timestamp = GREATEST(last_known_timestamp, $1), updated_at = CURRENT_TIMESTAMP
         WHERE id = 1 AND license_key = $2`,
        [now, state.license_key],
      );
    }

    // ─── EXPIRY EVALUATION ──────────────────────────────────────────────────
    const validUntil = new Date(payload.valid_until);
    const graceUntil = new Date(payload.grace_until);

    let status = 'ACTIVE';
    let isLocked = false;
    let message = 'License active and valid.';

    if (now < new Date(payload.valid_from)) {
      status = 'INACTIVE';
      isLocked = true;
      message = 'The license is not yet valid.';
    } else if (now > graceUntil) {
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
    if (state.status !== status) {
      await db.query(
        `UPDATE marslab_schema.license_state SET status = $1, updated_at = CURRENT_TIMESTAMP
         WHERE id = 1 AND license_key = $2 AND status <> 'TAMPERED'`,
        [status, state.license_key],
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
