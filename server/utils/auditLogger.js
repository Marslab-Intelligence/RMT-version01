import db from '../db.js';
import { getTenantId } from '../context/tenantContext.js';

/**
 * Appends an immutable record to the tenant's audit log (Section 5.5).
 * Strips secrets, passwords, tokens, and sensitive credential fields from before/after states.
 *
 * @param {import('express').Request} req
 * @param {object} params
 * @param {string} params.action - e.g. 'user.create', 'mfa.enrolled', 'recovery.triggered', 'session.revoked'
 * @param {string} [params.targetType] - e.g. 'user', 'session', 'renewal', 'setting'
 * @param {string} [params.targetId] - ID of modified record
 * @param {object} [params.before] - State before change
 * @param {object} [params.after] - State after change
 */
export async function logAudit(req, { action, targetType = null, targetId = null, before = null, after = null }) {
  try {
    const tenantId = req?.tenant?.id || req?.user?.tenantId || req?.user?.tenant_id || getTenantId();
    if (!tenantId) return;

    const actorId = req?.user?.id || null;
    const actorRole = req?.user?.role || 'anonymous';
    const ipAddress = req?.headers?.['x-forwarded-for']?.split(',')[0]?.trim() || req?.socket?.remoteAddress || null;
    const userAgent = req?.headers?.['user-agent'] || null;

    const sanitize = (obj) => {
      if (!obj || typeof obj !== 'object') return obj;
      const clone = Array.isArray(obj) ? [...obj] : { ...obj };
      const redactKeys = ['password', 'passwordHash', 'token', 'token_hash', 'secret', 'backup_codes', 'otp_code'];
      for (const k of Object.keys(clone)) {
        if (redactKeys.some(rk => k.toLowerCase().includes(rk))) {
          clone[k] = '[REDACTED]';
        } else if (typeof clone[k] === 'object') {
          clone[k] = sanitize(clone[k]);
        }
      }
      return clone;
    };

    const cleanBefore = before ? JSON.stringify(sanitize(before)) : null;
    const cleanAfter = after ? JSON.stringify(sanitize(after)) : null;

    await db.query(`
      INSERT INTO audit_logs (tenant_id, actor_id, actor_role, action, target_type, target_id, before_state, after_state, ip_address, user_agent)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
    `, [tenantId, actorId, actorRole, action, targetType, targetId ? String(targetId) : null, cleanBefore, cleanAfter, ipAddress, userAgent]);
  } catch (err) {
    // Non-blocking: audit log failure should not crash the request, but log to console
    console.error('Audit log write error:', err.message);
  }
}
