import crypto from 'crypto';
import db from '../db.js';

export const SUPPORTED_SCOPES = [
  'renewals:read',
  'renewals:write',
  'webhooks:manage',
  'clients:read'
];

export class ApiKeyService {
  /**
   * Generate a new API key for a tenant
   */
  static async createApiKey(tenantId, { name, scopes = ['renewals:read'], rateLimitRpm = 120, expiresAt = null, createdBy = null }) {
    if (!name || name.trim().length === 0) {
      throw new Error('API key name is required');
    }

    const validScopes = scopes.filter(s => SUPPORTED_SCOPES.includes(s));
    if (validScopes.length === 0) {
      throw new Error(`Valid scope required. Supported: ${SUPPORTED_SCOPES.join(', ')}`);
    }

    // Key format: rmt_live_<16 hex chars prefix>_<32 hex chars secret>
    const prefixRandom = crypto.randomBytes(6).toString('hex');
    const secretRandom = crypto.randomBytes(24).toString('hex');
    const keyPrefix = `rmt_live_${prefixRandom}`;
    const fullKey = `${keyPrefix}_${secretRandom}`;

    const keyHash = crypto.createHash('sha256').update(fullKey).digest('hex');

    const { rows } = await db.query(
      `INSERT INTO marslab_schema.tenant_api_keys (
        tenant_id, name, key_prefix, key_hash, scopes, rate_limit_rpm, expires_at, created_by, is_active
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, true)
      RETURNING id, tenant_id, name, key_prefix, scopes, rate_limit_rpm, is_active, expires_at, created_at`,
      [tenantId, name.trim(), keyPrefix, keyHash, validScopes, rateLimitRpm, expiresAt, createdBy]
    );

    return {
      ...rows[0],
      apiKey: fullKey // Plaintext key returned only once upon creation
    };
  }

  /**
   * Validate an incoming raw API key string
   */
  static async validateApiKey(rawKey, requiredScope = null) {
    if (!rawKey || typeof rawKey !== 'string') return null;
    const cleanKey = rawKey.trim();
    if (!cleanKey.startsWith('rmt_live_')) return null;

    const keyHash = crypto.createHash('sha256').update(cleanKey).digest('hex');

    const { rows } = await db.query(
      `SELECT k.*, t.company_name as tenant_name, t.slug as subdomain, t.status 
       FROM marslab_schema.tenant_api_keys k
       JOIN marslab_schema.tenants t ON t.id = k.tenant_id
       WHERE k.key_hash = $1 AND k.is_active = true`,
      [keyHash]
    );

    if (rows.length === 0) return null;
    const keyRecord = rows[0];

    // Check expiration
    if (keyRecord.expires_at && new Date(keyRecord.expires_at) < new Date()) {
      return null;
    }

    // Check tenant suspension
    if (keyRecord.status === 'suspended') {
      return null;
    }

    // Check scope if required
    if (requiredScope && !keyRecord.scopes.includes(requiredScope)) {
      return { unauthorizedScope: true, keyRecord };
    }

    // Update last_used_at asynchronously
    db.query(
      `UPDATE marslab_schema.tenant_api_keys SET last_used_at = CURRENT_TIMESTAMP WHERE id = $1`,
      [keyRecord.id]
    ).catch(() => {});

    return {
      valid: true,
      apiKeyId: keyRecord.id,
      tenantId: keyRecord.tenant_id,
      tenantName: keyRecord.tenant_name,
      subdomain: keyRecord.subdomain,
      plan: keyRecord.plan,
      scopes: keyRecord.scopes,
      rateLimitRpm: keyRecord.rate_limit_rpm
    };
  }

  /**
   * Revoke an API key
   */
  static async revokeApiKey(tenantId, keyId) {
    const { rows } = await db.query(
      `UPDATE marslab_schema.tenant_api_keys 
       SET is_active = false 
       WHERE tenant_id = $1 AND id = $2 
       RETURNING id, name, is_active`,
      [tenantId, keyId]
    );
    return rows[0] || null;
  }

  /**
   * List API keys for tenant (hashes never returned)
   */
  static async listApiKeys(tenantId) {
    const { rows } = await db.query(
      `SELECT id, name, key_prefix, scopes, rate_limit_rpm, is_active, last_used_at, expires_at, created_at, created_by
       FROM marslab_schema.tenant_api_keys 
       WHERE tenant_id = $1 
       ORDER BY created_at DESC`,
      [tenantId]
    );
    return rows;
  }
}

/**
 * Express middleware to support API Key authentication
 */
export function apiKeyAuth(requiredScope = null) {
  return async (req, res, next) => {
    const authHeader = req.headers.authorization;
    const apiKeyHeader = req.headers['x-api-key'];

    let rawKey = apiKeyHeader;
    if (!rawKey && authHeader && authHeader.startsWith('Bearer rmt_live_')) {
      rawKey = authHeader.substring(7).trim();
    }

    if (!rawKey) {
      return res.status(401).json({ error: 'API key required' });
    }

    const result = await ApiKeyService.validateApiKey(rawKey, requiredScope);
    if (!result) {
      return res.status(401).json({ error: 'Invalid or expired API key' });
    }

    if (result.unauthorizedScope) {
      return res.status(403).json({ error: `Insufficient scope. Key lacks "${requiredScope}"` });
    }

    // Attach to request
    req.apiKey = result;
    req.tenant = {
      id: result.tenantId,
      name: result.tenantName,
      subdomain: result.subdomain,
      plan: result.plan
    };
    req.user = {
      id: 'api-key-caller',
      role: 'super_admin', // PaaS integration caller acts within tenant scope
      tenantId: result.tenantId
    };

    next();
  };
}
