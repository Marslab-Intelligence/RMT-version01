/**
 * subscriptionGate.js — M6 Subscription State Machine Gate
 *
 * Express middleware that checks every authenticated tenant request against
 * the subscription state machine. Runs after authenticateToken.
 *
 * State → Access table (per spec Section 6.3):
 *   trialing        → Full access within trial limits; banner from day 4
 *   trial_expired   → No access; super_admin sees only billing lock screen
 *   active          → Full access
 *   past_due        → 3-day read-only grace period; end-client reminders pause
 *   suspended       → No access except billing screen + data export
 *   pending_deletion→ Read-only + data export; warning banner
 *   deleted         → No access
 *   cancelled       → No access; super_admin sees billing screen only
 *
 * Cache: 60 s TTL per tenant (same as planService).
 * Exempt paths: /api/auth/*, /api/billing/*, /api/renewals/export (suspended export)
 */

import db from '../db.js';
import { loadTenantPlan, invalidatePlanCache } from '../services/planService.js';

// Paths that bypass the gate even when suspended/expired
const ALWAYS_ALLOWED_PREFIXES = [
  '/api/auth/',
  '/api/billing',
  '/api/portal',
  '/api/webhooks',
  '/api/renewals/events',
];

// Paths allowed when SUSPENDED (billing screen + full export)
const SUSPENDED_ALLOWED_PREFIXES = [
  '/api/auth/',
  '/api/billing',
  '/api/renewals/export',
];

// Paths allowed when PAST_DUE (read-only; no mutations)
const PAST_DUE_ALLOWED_PREFIXES = [
  '/api/auth/',
  '/api/billing',
];

/**
 * subscriptionGate
 * Attach after authenticateToken on every protected API group.
 */
export async function subscriptionGate(req, res, next) {
  try {
    // Demo instances and demo sandboxes never lock users out with 402/trial-expired
    if (
      process.env.DEMO_INSTANCE === 'true' ||
      req.tenant?.slug?.startsWith('demo-') ||
      req.tenant?.id?.startsWith('demo-') ||
      req.tenant?.is_demo === true
    ) {
      req.subscriptionStatus = 'active';
      return next();
    }

    const tenantId = req.user?.tenantId || req.tenant?.id;
    if (!tenantId) return next(); // unauthenticated path, let auth handle it

    const path = req.path || req.originalUrl?.split('?')[0] || '';
    const fullPath = req.originalUrl?.split('?')[0] || path;

    // Always-exempt paths
    const alwaysAllowed = ALWAYS_ALLOWED_PREFIXES.some(p => fullPath.startsWith(p));
    if (alwaysAllowed) return next();

    const plan = await loadTenantPlan(tenantId);
    const status = plan.sub_status || 'trialing';

    // Attach to req for downstream use (banner data etc.)
    req.subscriptionStatus = status;
    req.trialDaysLeft = plan.trial_ends_at
      ? Math.max(0, Math.ceil((new Date(plan.trial_ends_at) - new Date()) / 86_400_000))
      : null;

    switch (status) {
      case 'active':
        // Full access
        return next();

      case 'trialing': {
        // Full access; attach trial banner metadata
        req.trialBanner = req.trialDaysLeft !== null && req.trialDaysLeft <= 3;
        return next();
      }

      case 'trial_expired': {
        // Only super_admin can reach billing screen
        if (req.user?.role === 'super_admin') {
          const billingAllowed = fullPath.startsWith('/api/billing');
          if (billingAllowed) return next();
        }
        return res.status(402).json({
          code: 'TRIAL_EXPIRED',
          message: 'Your trial has expired. Please subscribe to continue using RMT.',
          upgradeUrl: '/billing',
        });
      }

      case 'past_due': {
        // 3-day read-only grace; all mutations blocked
        const allowed = PAST_DUE_ALLOWED_PREFIXES.some(p => fullPath.startsWith(p));
        if (allowed || req.method === 'GET') {
          req.pastDueBanner = true;
          return next();
        }
        return res.status(402).json({
          code: 'PAST_DUE',
          message: 'Your account is past due. Data is read-only. Please update your payment method.',
          upgradeUrl: '/billing',
        });
      }

      case 'suspended': {
        // No access except billing + full data export
        const allowed = SUSPENDED_ALLOWED_PREFIXES.some(p => fullPath.startsWith(p));
        if (allowed) return next();
        return res.status(403).json({
          code: 'SUSPENDED',
          message: 'Your account is suspended. Please contact support or visit the billing page.',
          billingUrl: '/billing',
        });
      }

      case 'pending_deletion': {
        // Read-only + export; warning banner
        req.pendingDeletionBanner = true;
        if (req.method === 'GET' || fullPath.startsWith('/api/renewals/export') || fullPath.startsWith('/api/billing')) {
          return next();
        }
        return res.status(403).json({
          code: 'PENDING_DELETION',
          message: 'This account is scheduled for deletion. Only read-only access is permitted.',
        });
      }

      case 'deleted':
      case 'cancelled': {
        return res.status(403).json({
          code: status.toUpperCase(),
          message: 'This account is no longer active.',
        });
      }

      default:
        return next();
    }
  } catch (err) {
    console.error('[subscriptionGate]', err);
    // Fail open — don't block legitimate requests due to a billing DB error
    next();
  }
}

// ── State machine transitions (called by scheduler and webhook handlers) ──────

/**
 * transitionSubscription
 * Moves a tenant subscription to a new status and writes an event log entry.
 *
 * @param {string}  tenantId
 * @param {string}  newStatus   — one of the valid status enum values
 * @param {Object}  [options]
 * @param {string}  [options.actorId]    — UUID of master admin (null = system)
 * @param {string}  [options.actorType]  — 'system' | 'master_admin'
 * @param {string}  [options.note]
 * @param {Object}  [options.payload]    — extra event data (e.g. payment event id)
 */
export async function transitionSubscription(tenantId, newStatus, options = {}) {
  const { actorId = null, actorType = 'system', note = null, payload = {} } = options;

  const { rows } = await db.query(
    `UPDATE platform.tenant_subscriptions
     SET status = $2, updated_at = CURRENT_TIMESTAMP
     WHERE tenant_id = $1
     RETURNING id, status AS new_status`,
    [tenantId, newStatus]
  );

  if (rows.length === 0) return null;

  // Audit log
  await db.query(
    `INSERT INTO platform.subscription_events
       (tenant_id, sub_id, event_type, new_status, actor_id, actor_type, note, payload)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [tenantId, rows[0].id, `status_changed_to_${newStatus}`, newStatus,
      actorId, actorType, note, JSON.stringify(payload)]
  );

  // Flush cache so next request picks up new status immediately
  invalidatePlanCache(tenantId);

  return rows[0];
}
