import jwt from 'jsonwebtoken';

const JWT_SECRET = process.env.JWT_SECRET || 'rmt-secret-key-prod';

/**
 * Generate a cryptographically signed opt-out token for a renewal (Section 8.1, D-14).
 * Tokens expire in 90 days.
 */
export function generateOptOutToken(renewal) {
  const payload = {
    renewalId: renewal.id,
    tenantId: renewal.tenant_id,
    action: 'opt_out',
  };
  return jwt.sign(payload, JWT_SECRET, { expiresIn: '90d' });
}

/**
 * Verify a signed opt-out token.
 */
export function verifyOptOutToken(token) {
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    if (decoded.action !== 'opt_out' || !decoded.renewalId) {
      return null;
    }
    return decoded;
  } catch (err) {
    return null;
  }
}

/**
 * Build the unsubscribe URL for a given renewal
 */
export function getUnsubscribeUrl(renewal, baseUrl = null) {
  const token = generateOptOutToken(renewal);
  const host = baseUrl || process.env.APP_URL || 'http://localhost:3001';
  return `${host.replace(/\/+$/, '')}/api/renewals/${renewal.id}/unsubscribe?token=${token}`;
}
