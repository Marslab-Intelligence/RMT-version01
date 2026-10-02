import db from '../db.js';
import { runWithTenantContext } from '../context/tenantContext.js';

// In-memory cache for fast tenant resolution (60-second TTL)
const tenantCache = new Map();
const CACHE_TTL_MS = 60 * 1000;

function getCachedTenant(key) {
  const entry = tenantCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    tenantCache.delete(key);
    return null;
  }
  return entry.tenant;
}

function setCachedTenant(key, tenant) {
  tenantCache.set(key, {
    tenant,
    expiresAt: Date.now() + CACHE_TTL_MS,
  });
}

export function extractTenantIdentifier(req) {
  // 1. Explicit request headers (for API clients, tests, webhooks)
  const headerId = req.headers['x-tenant-id'];
  if (headerId && typeof headerId === 'string' && headerId.trim()) {
    return { type: 'id', value: headerId.trim() };
  }

  const headerSlug = req.headers['x-tenant-slug'];
  if (headerSlug && typeof headerSlug === 'string' && headerSlug.trim()) {
    return { type: 'slug', value: headerSlug.trim().toLowerCase() };
  }

  // 2. Hostname Subdomain (e.g. acme.rmt.app, acme.localhost:3001)
  const host = req.headers['x-forwarded-host'] || req.headers.host || '';
  const hostWithoutPort = host.split(':')[0].toLowerCase();

  // If host is an IP or plain 'localhost', default to primary tenant 'marslab'
  if (/^(\d{1,3}\.){3}\d{1,3}$/.test(hostWithoutPort) || hostWithoutPort === 'localhost') {
    return { type: 'slug', value: 'marslab' };
  }

  const parts = hostWithoutPort.split('.');
  // Check for subdomain (e.g. ['acme', 'localhost'] or ['acme', 'rmt', 'example', 'com'])
  if (parts.length >= 2) {
    const subdomain = parts[0];
    if (subdomain && !['www', 'app', 'api', 'admin'].includes(subdomain)) {
      return { type: 'slug', value: subdomain };
    }
  }

  // Fallback to default tenant
  return { type: 'slug', value: 'marslab' };
}

export async function resolveTenant(req, res, next) {
  // Bypass health check endpoints
  if (req.path === '/health' || req.path === '/api/health') {
    return next();
  }

  const { type, value } = extractTenantIdentifier(req);
  const cacheKey = `${type}:${value}`;
  let tenant = getCachedTenant(cacheKey);

  if (!tenant) {
    try {
      const query = type === 'id'
        ? 'SELECT * FROM tenants WHERE id = $1'
        : 'SELECT * FROM tenants WHERE slug = $1';
      const { rows } = await db.query(query, [value]);

      if (rows.length === 0) {
        return res.status(404).json({ error: `Tenant '${value}' not found.` });
      }
      tenant = rows[0];
      setCachedTenant(cacheKey, tenant);
      // Also cache by opposite key
      setCachedTenant(`id:${tenant.id}`, tenant);
      setCachedTenant(`slug:${tenant.slug}`, tenant);
    } catch (err) {
      console.error('[Tenant Resolution Error]', err.message);
      return res.status(500).json({ error: 'Failed to resolve tenant.' });
    }
  }

  if (tenant.status !== 'active') {
    return res.status(403).json({ error: `Tenant account is ${tenant.status}.` });
  }

  req.tenant = tenant;

  // Run the rest of this request within AsyncLocalStorage tenant context
  runWithTenantContext({
    tenantId: tenant.id,
    tenantSlug: tenant.slug,
    tenant,
    bypassRls: false,
  }, () => {
    next();
  });
}
