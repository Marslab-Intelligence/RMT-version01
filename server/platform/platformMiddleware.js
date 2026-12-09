/**
 * platformMiddleware.js — M7 Master Admin Guard
 *
 * authenticateMasterAdmin:
 *   Validates the bearer token against platform.master_admin_sessions.
 *   Sets req.masterAdmin on success.
 *   NEVER accesses tenant tables (marslab_schema.*).
 */

import db from '../db.js';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export async function loadMasterSession(token) {
  const { rows } = await db.query(
    `SELECT s.id AS session_id, s.expires_at, s.revoked, s.ip_address AS session_ip,
            a.id, a.email, a.username, a.full_name, a.avatar_url, a.phone,
            a.totp_enabled, a.ip_allowlist, a.is_active, a.role, a.last_login_at, a.last_login_ip
       FROM platform.master_admin_sessions s
       JOIN platform.master_admins a ON a.id = s.admin_id
      WHERE s.token_hash = $1`,
    [hashToken(token)]
  );
  return rows[0];
}

export function masterSessionFailure(session, ip) {
  if (!session) return { status: 401, error: 'Invalid or expired master admin session.' };
  if (session.revoked) return { status: 401, error: 'Session has been revoked.' };
  if (new Date(session.expires_at) <= new Date()) return { status: 401, error: 'Session expired. Please log in again.' };
  if (!session.is_active) return { status: 403, error: 'Account is deactivated.' };
  if (session.ip_allowlist?.length && !session.ip_allowlist.includes(ip)) {
    return { status: 403, error: 'Access from this IP address is not allowed.' };
  }
  return null;
}

// A support agent may only work on support tickets (and manage their own account); everything else needs an owner.
function agentAllowed(req) {
  const base = req.baseUrl || '';
  return base.startsWith('/api/platform/support') || base.startsWith('/api/platform/auth');
}

export async function authenticateMasterAdmin(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = (authHeader && authHeader.split(' ')[1]) || req.cookies?.auth_token || req.cookies?.token || req.cookies?.authToken;

  if (!token) {
    return res.status(401).json({ error: 'Master admin access required. No token provided.' });
  }

  try {
    let session = await loadMasterSession(token);
    if (!session && process.env.JWT_SECRET) {
      let decoded;
      try {
        decoded = jwt.verify(token, process.env.JWT_SECRET);
      } catch (error) {
        if (!(error instanceof jwt.JsonWebTokenError)) throw error;
      }
      if (decoded?.role === 'master_admin' || decoded?.role === 'master') {
        if (decoded.sessionToken) {
          session = await loadMasterSession(decoded.sessionToken);
          if (session?.id !== decoded.id) session = null;
        } else {
          // Compatibility with legacy callers that supply a platform JWT without a session claim.
          const { rows: [admin] } = await db.query(
            `SELECT id, email, username, full_name, avatar_url, phone, totp_enabled, ip_allowlist, is_active, role, last_login_at, last_login_ip
               FROM platform.master_admins
              WHERE id = $1 OR LOWER(email) = LOWER($2)`,
            [decoded.id, decoded.email || '']
          );
          if (admin?.is_active) {
            if (admin.role === 'support_agent' && !agentAllowed(req)) return res.status(403).json({ error: 'Your account can only work on support tickets.' });
            req.masterAdmin = admin;
            return next();
          }
        }
      }
    }

    const failure = masterSessionFailure(session, req.ip);
    if (failure) return res.status(failure.status).json({ error: failure.error });

    // Touch last_used_at
    db.query(
      `UPDATE platform.master_admin_sessions SET last_used_at = CURRENT_TIMESTAMP WHERE id = $1`,
      [session.session_id]
    ).catch(e => console.error('[session touch]', e.message));

    if (session.role === 'support_agent' && !agentAllowed(req)) return res.status(403).json({ error: 'Your account can only work on support tickets.' });
    req.masterAdmin = session;
    req.platformSessionId = session.session_id;
    next();
  } catch (err) {
    console.error('[authenticateMasterAdmin]', err);
    return res.status(500).json({ error: 'Authentication check failed.' });
  }
}
