import jwt from 'jsonwebtoken';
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
  if (req.quotationLinkTenantId) {
    return { type: 'id', value: req.quotationLinkTenantId };
  }

  // 1. Explicit request headers (for API clients, tests, webhooks)
  const headerId = req.headers['x-tenant-id'];
  if (headerId && typeof headerId === 'string' && headerId.trim()) {
    return { type: 'id', value: headerId.trim() };
  }

  const headerSlug = req.headers['x-tenant-slug'];
  if (headerSlug && typeof headerSlug === 'string' && headerSlug.trim()) {
    return { type: 'slug', value: headerSlug.trim().toLowerCase() };
  }

  // 2. Authorization Bearer token (JWT payload tenantId or master_admin role)
  const authHeader = req.headers['authorization'];
  if (authHeader && authHeader.startsWith('Bearer ')) {
    try {
      const token = authHeader.split(' ')[1];
      const decoded = jwt.decode(token);
      if (decoded?.role === 'master_admin' || decoded?.role === 'master') {
        return { type: 'master', value: null };
      }
      if (decoded?.tenantId) {
        return { type: 'id', value: decoded.tenantId };
      }
    } catch (_) {}
  }

  // 3. Hostname Subdomain (e.g. acme.rmt.app, acme.localhost:3001)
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

export async function bindQuotationLinkTenant(req, res, next) {
  const value = req.params.token ?? (req.method === 'POST' ? req.body?.token : req.query.token);
  if (typeof value !== 'string' || !value.trim()) return next();

  try {
    // The token is the credential for a public quote link. Only resolve its tenant here.
    const { rows: [quote] } = await db.query(
      'SELECT tenant_id FROM marslab_schema.quotations WHERE response_token = $1',
      [value.trim()]
    );
    if (quote?.tenant_id) req.quotationLinkTenantId = quote.tenant_id;
    return next();
  } catch (error) {
    console.error('[Quotation link tenant resolution]', error.message);
    return res.status(503).json({ error: 'Could not load the quotation. Please try again.' });
  }
}

export async function resolveTenant(req, res, next) {
  // Bypass health check endpoints, platform master control plane, and auth endpoints
  if (
    req.path === '/health' ||
    req.path === '/api/health' ||
    req.originalUrl?.startsWith('/api/platform') ||
    req.originalUrl?.startsWith('/api/auth')
  ) {
    return next();
  }

  const { type, value } = extractTenantIdentifier(req);

  // Master Admin tokens do not belong to a single tenant and bypass RLS
  if (type === 'master') {
    return next();
  }

  const cacheKey = `${type}:${value}`;
  let tenant = getCachedTenant(cacheKey);

  if (!tenant) {
    try {
      let query;
      let params;
      if (type === 'id') {
        query = 'SELECT * FROM tenants WHERE id = $1';
        params = [value];
      } else {
        query = 'SELECT * FROM tenants WHERE slug = $1';
        params = [value];
      }
      let { rows } = await db.query(query, params);

      // If requested by default fallback 'marslab' or 'marslabtech' and not found, look for primary marslabtech/marslab tenant
      if (rows.length === 0 && type === 'slug' && (value === 'marslab' || value === 'marslabtech')) {
        const altRes = await db.query("SELECT * FROM tenants WHERE slug IN ('marslabtech', 'marslab') LIMIT 1");
        if (altRes.rows.length > 0) {
          rows = altRes.rows;
        } else {
          const fallbackRes = await db.query("SELECT * FROM tenants WHERE status IN ('active', 'trial') ORDER BY created_at DESC LIMIT 1");
          if (fallbackRes.rows.length > 0) {
            rows = fallbackRes.rows;
          }
        }
      }

      if (rows.length === 0) {
        // If 0 tenants exist in database, allow request without tenant context rather than blocking 404
        const anyTenantRes = await db.query('SELECT count(*)::int as count FROM tenants');
        if (anyTenantRes.rows[0]?.count === 0) {
          req.tenant = null;
          return next();
        }
        return res.status(404).json({ error: `Tenant '${value}' not found.` });
      }

      tenant = rows[0];
      setCachedTenant(cacheKey, tenant);
      setCachedTenant(`id:${tenant.id}`, tenant);
      setCachedTenant(`slug:${tenant.slug}`, tenant);
    } catch (err) {
      console.error('[Tenant Resolution Error]', err.message);
      return res.status(500).json({ error: 'Failed to resolve tenant.' });
    }
  }

  if (process.env.DEMO_INSTANCE === 'true' || tenant.id?.startsWith('demo-') || tenant.slug?.startsWith('demo-')) {
    // In demo environments or for demo sandboxes, never lock users out
    if (tenant.status === 'suspended' || tenant.status === 'cancelled') {
      tenant.status = 'active';
    }
  } else if (tenant.status === 'suspended' || tenant.status === 'cancelled') {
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
