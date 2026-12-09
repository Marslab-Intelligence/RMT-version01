import jwt from 'jsonwebtoken';
import dotenv from 'dotenv';
import db from '../db.js';
import { updateTenantContext } from '../context/tenantContext.js';
import { loadMasterSession, masterSessionFailure } from '../platform/platformMiddleware.js';
dotenv.config();

// No hardcoded fallback: a leaked default here would let anyone forge a
// valid session token. Production supplies this via a Kubernetes Secret;
// local dev supplies it via .env — either way, a missing value is a
// configuration error that must stop the server, not a silent downgrade.
const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET || JWT_SECRET.length < 32) {
  throw new Error('JWT_SECRET environment variable is missing or too short (must be at least 32 characters). Refusing to start.');
}

// Keep the function signature synchronous to avoid breaking imports but use async internally if needed, or make it async.
// Since Express allows async middleware, making it async is completely standard.
export async function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ error: 'Access denied. No token provided.' });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);

    // Short-lived second-factor challenge tokens (carry a `stage` claim) prove only that the password
    // was correct. They must never authorise API calls.
    if (decoded.stage) {
      return res.status(401).json({ error: 'Unauthorized: finish signing in first.' });
    }

    // Section 3.3: Cross-tenant token defense in depth
    if (req.tenant && decoded.tenantId && decoded.tenantId !== req.tenant.id) {
      console.warn(`[Security Alert] Cross-tenant token mismatch: token tenant=${decoded.tenantId}, request tenant=${req.tenant.id}`);
      return res.status(401).json({ error: 'Unauthorized: Token belongs to a different tenant.' });
    }
    
    // Check if user is active in DB within this tenant or platform
    if (decoded.role === 'master_admin' || decoded.role === 'master') {
      if (decoded.sessionToken) {
        const session = await loadMasterSession(decoded.sessionToken);
        const failure = masterSessionFailure(session?.id === decoded.id ? session : null, req.ip);
        if (failure) return res.status(failure.status).json({ error: failure.error });
      } else {
        const { rows: [admin] } = await db.query('SELECT is_active FROM platform.master_admins WHERE id = $1', [decoded.id]);
        if (!admin?.is_active) return res.status(403).json({ error: 'Account is deactivated.' });
      }
    } else {
      const { rows } = await db.query('SELECT is_active, tenant_id, role, department_id, category_id, full_name, email FROM users WHERE id = $1', [decoded.id]);
      if (rows.length === 0 || !rows[0].is_active) {
        return res.status(403).json({ error: 'Account is deactivated.' });
      }
      const account = rows[0];
      if (decoded.role !== account.role || (decoded.tenantId ?? null) !== (account.tenant_id ?? null)) {
        return res.status(403).json({ error: 'Your profile changed. Please sign in again.' });
      }
      // Scope decisions use current assignments, including changes made during an access-token lifetime.
      Object.assign(decoded, {
        departmentId: account.department_id, categoryId: account.category_id,
        fullName: account.full_name, email: account.email,
      });
    }

    req.user = decoded;

    // Infra Manager: read-only profile that may reach ONLY the renewal-facts API (and its own sign-in
    // / account routes). Everything else is refused here, before any handler runs.
    if (decoded.role === 'infra_manager') {
      const url = req.originalUrl || '';
      // Own-account routes (sign-in / profile) and Support stay open to this profile
      const isAuthRoute = url.startsWith('/api/auth/') || url.startsWith('/api/support/') || url.startsWith('/api/account/');
      if (!isAuthRoute && !url.startsWith('/api/infra/')) {
        return res.status(403).json({ error: 'Forbidden: this profile can only view renewal details.' });
      }
      if (!isAuthRoute && req.method !== 'GET') {
        return res.status(403).json({ error: 'Forbidden: this profile is read-only.' });
      }
      const { rows: deptRows } = await db.query(
        'SELECT department_id FROM infra_manager_departments WHERE user_id = $1', [decoded.id]);
      req.user = { ...decoded, infraDepartmentIds: deptRows.map((r) => r.department_id) };
    }
    updateTenantContext({
      userId: decoded.id,
      userRole: decoded.role,
      userEmail: decoded.email,
    });

    // CEO Security Barrier: strictly read-only for operational mutations
    if (req.user.role === 'ceo' && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
      const url = req.originalUrl || '';
      const isAuthSelfAction = (url.startsWith('/api/auth/') && !url.startsWith('/api/auth/recovery/admin-assist')) || url.startsWith('/api/support/') || url.startsWith('/api/account/');
      const isIntelligenceQuery = url.startsWith('/api/ceo/intelligence/query') || url.startsWith('/api/assistant/ask');
      const voicePath = url.split('?')[0];
      const isDocumentReview = req.method === 'POST' && /^\/api\/import\/remi\/analyze\/?$/i.test(voicePath);
      const isVoiceRequest = (req.method === 'POST' && (
        voicePath === '/api/assistant/voice/sessions'
        || /^\/api\/assistant\/voice\/sessions\/[a-f0-9-]{36}\/briefing$/.test(voicePath)
      )) || (req.method === 'DELETE' && /^\/api\/assistant\/voice\/sessions\/[a-f0-9-]{36}$/.test(voicePath));
      // The CEO's own review preferences (alert lines, monthly email) are not operational data
      const isOwnReviewSetting = url.startsWith('/api/ceo/compare/settings') || url.startsWith('/api/ceo/compare/send-test');
      if (!isAuthSelfAction && !isIntelligenceQuery && !isOwnReviewSetting && !isVoiceRequest && !isDocumentReview) {
        return res.status(403).json({ error: 'Forbidden: CEO role has strictly read-only access. Operational mutations are not permitted.' });
      }
    }

    next();
  } catch (err) {
    return res.status(403).json({ error: 'Invalid or expired token.' });
  }
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Insufficient permissions for this action.' });
    }
    next();
  };
}

export {
  authorize,
  hasCapability,
  canViewCostAndMargin,
  sanitizeRenewalForUser,
  sanitizeRenewalsList,
  ROLES,
  CAPABILITIES,
  PERMISSION_MATRIX
} from '../auth/permissions.js';

