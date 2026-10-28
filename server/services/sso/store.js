import db from '../../db.js';
import { runWithTenantContext } from '../../context/tenantContext.js';
import { encryptSecret, decryptSecret } from '../../utils/crypto.js';

export const secretsOf = (p) => { try { return p.secret_enc ? JSON.parse(decryptSecret(p.secret_enc)) : {}; } catch { return {}; } };
export const encryptSecrets = (o) => (Object.keys(o).length ? encryptSecret(JSON.stringify(o)) : null);

export function toPublic(p) {
  const s = secretsOf(p);
  return { id: p.id, type: p.type, name: p.name, enabled: p.enabled, domains: p.domains, jit: p.jit, defaultRole: p.default_role, defaultDepartmentId: p.default_department_id, roleMap: p.role_map, config: p.config,
    secretsSet: Object.fromEntries(Object.keys(s).map(k => [k, true])), lastTestedAt: p.last_tested_at, lastError: p.last_error, createdAt: p.created_at };
}

/** Public sign-in pages have no tenant yet, so provider lookups run with RLS bypassed — and return only what is needed. */
export const bypass = (fn) => runWithTenantContext({ bypassRls: true }, fn);
export const providerById = (id) => bypass(async () => (await db.query('SELECT * FROM sso_providers WHERE id = $1', [id])).rows[0] || null);
export const providersForDomain = (domain) => bypass(async () => (await db.query(`SELECT id, tenant_id, type, name FROM sso_providers WHERE enabled AND $1 = ANY(domains) ORDER BY name`, [String(domain).toLowerCase()])).rows);
