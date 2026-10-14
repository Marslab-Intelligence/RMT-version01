/**
 * planService.js — M6 Plans & Limits
 *
 * Core service for:
 *   1. assertWithinPlan(tenantId, resource, count) — row-locking enforcement
 *   2. requireFeature(featureName) — Express middleware for feature gates
 *   3. Usage meter helpers
 *   4. Plan cache (60 s TTL, per tenant)
 */

import db from '../db.js';

// ── Simple in-process cache (tenant_id → {plan, sub, usage, expiresAt}) ───────
const planCache = new Map();
const CACHE_TTL_MS = 60_000; // 60 seconds

function cacheGet(tenantId) {
  const entry = planCache.get(tenantId);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    planCache.delete(tenantId);
    return null;
  }
  return entry;
}

function cacheSet(tenantId, data) {
  planCache.set(tenantId, { ...data, expiresAt: Date.now() + CACHE_TTL_MS });
}

export function invalidatePlanCache(tenantId) {
  if (tenantId) {
    planCache.delete(tenantId);
  } else {
    planCache.clear();
  }
}

// ── Load plan + subscription + usage for a tenant ────────────────────────────
export async function loadTenantPlan(tenantId) {
  const cached = cacheGet(tenantId);
  if (cached) return cached;

  const { rows } = await db.query(
    `SELECT
       ts.id            AS sub_id,
       ts.status        AS sub_status,
       ts.trial_ends_at,
       ts.current_period_end,
       ts.grace_days,
       ts.billing_cycle,
       p.id             AS plan_id,
       p.name           AS plan_name,
       p.display_name,
       p.max_users,
       p.max_departments,
       p.max_renewals,
       p.features,
       tu.active_renewals,
       tu.total_users,
       tu.total_departments
     FROM platform.tenant_subscriptions ts
     JOIN platform.plans p ON p.id = ts.plan_id
     LEFT JOIN marslab_schema.tenant_usage tu ON tu.tenant_id = ts.tenant_id
     WHERE ts.tenant_id = $1`,
    [tenantId]
  );

  if (rows.length === 0) {
    // No subscription row yet → treat as trial with starter limits
    const data = {
      sub_id: null,
      sub_status: 'trialing',
      plan_name: 'trial',
      display_name: 'Trial',
      max_users: 4,
      max_departments: 1,
      max_renewals: 500,
      features: {},
      active_renewals: 0,
      total_users: 0,
      total_departments: 0,
      trial_ends_at: null,
      current_period_end: null,
      grace_days: 0,
      billing_cycle: 'monthly',
    };
    cacheSet(tenantId, data);
    return data;
  }

  const data = rows[0];
  cacheSet(tenantId, data);
  return data;
}

// ── Resource → limit & usage field mapping ────────────────────────────────────
const RESOURCE_MAP = {
  renewal:    { limitField: 'max_renewals',    usageField: 'active_renewals' },
  user:       { limitField: 'max_users',        usageField: 'total_users' },
  department: { limitField: 'max_departments',  usageField: 'total_departments' },
};

/**
 * assertWithinPlan
 *
 * Checks that adding `count` more of `resource` would not exceed the plan limit.
 * Uses a SELECT … FOR UPDATE row lock on tenant_usage to prevent race conditions
 * (two concurrent imports both checking before either inserts).
 *
 * Must be called inside an existing DB transaction (pass the `client`).
 *
 * @param {import('pg').PoolClient} client  — active transaction client
 * @param {string}  tenantId
 * @param {'renewal'|'user'|'department'} resource
 * @param {number}  count                   — how many new records to add (default 1)
 * @throws {{ code: 'PLAN_LIMIT', resource, limit, used }} on breach
 */
export async function assertWithinPlan(client, tenantId, resource, count = 1) {
  const mapping = RESOURCE_MAP[resource];
  if (!mapping) throw new Error(`Unknown resource type: ${resource}`);

  // Lock the usage row for this tenant
  const { rows: usageRows } = await client.query(
    `SELECT active_renewals, total_users, total_departments
     FROM marslab_schema.tenant_usage
     WHERE tenant_id = $1
     FOR UPDATE`,
    [tenantId]
  );

  const usage = usageRows[0] ?? { active_renewals: 0, total_users: 0, total_departments: 0 };
  const used = parseInt(usage[mapping.usageField] ?? 0, 10);

  // Fetch plan limit (not from cache — needs to be fresh inside transaction)
  const { rows: subRows } = await client.query(
    `SELECT p.${mapping.limitField} AS max_val
     FROM platform.tenant_subscriptions ts
     JOIN platform.plans p ON p.id = ts.plan_id
     WHERE ts.tenant_id = $1`,
    [tenantId]
  );

  // No subscription → use trial defaults
  const planLimits = { max_renewals: 500, max_users: 4, max_departments: 1 };
  const maxVal = subRows.length > 0
    ? subRows[0].max_val   // NULL = unlimited (Enterprise/Business)
    : planLimits[mapping.limitField];

  if (maxVal !== null && (used + count) > maxVal) {
    const err = new Error(`Plan limit reached for ${resource}`);
    err.code = 'PLAN_LIMIT';
    err.resource = resource;
    err.limit = maxVal;
    err.used = used;
    err.requested = count;
    throw err;
  }
}

// ── Update usage counters (call after successful create/delete) ───────────────
/**
 * incrementUsage — adds `delta` (positive or negative) to a usage counter.
 * Call after committing the main transaction.
 *
 * @param {string} tenantId
 * @param {'renewal'|'user'|'department'} resource
 * @param {number} delta  — +1 on create, -1 on delete
 */
export async function incrementUsage(tenantId, resource, delta = 1) {
  const mapping = RESOURCE_MAP[resource];
  if (!mapping) return;

  const col = mapping.usageField;
  await db.query(
    `INSERT INTO marslab_schema.tenant_usage (tenant_id, ${col}, updated_at)
     VALUES ($1, $2, CURRENT_TIMESTAMP)
     ON CONFLICT (tenant_id) DO UPDATE
       SET ${col} = GREATEST(0, tenant_usage.${col} + $3),
           updated_at = CURRENT_TIMESTAMP`,
    [tenantId, Math.max(0, delta), delta]
  );

  // Invalidate cache so next request sees fresh numbers
  invalidatePlanCache(tenantId);
}

/**
 * recalculateUsage — recomputes usage counters from live data.
 * Call after bulk operations (import) or during nightly reconciliation.
 *
 * @param {string} tenantId
 */
export async function recalculateUsage(tenantId) {
  await db.query(
    `INSERT INTO marslab_schema.tenant_usage (tenant_id, active_renewals, total_users, total_departments, updated_at)
     SELECT
       $1::uuid,
       (SELECT COUNT(*) FROM marslab_schema.renewals    WHERE tenant_id = $1),
       (SELECT COUNT(*) FROM marslab_schema.users        WHERE tenant_id = $1 AND is_active = TRUE),
       (SELECT COUNT(*) FROM marslab_schema.departments  WHERE tenant_id = $1 AND is_active = TRUE),
       CURRENT_TIMESTAMP
     ON CONFLICT (tenant_id) DO UPDATE SET
       active_renewals   = EXCLUDED.active_renewals,
       total_users       = EXCLUDED.total_users,
       total_departments = EXCLUDED.total_departments,
       updated_at        = CURRENT_TIMESTAMP`,
    [tenantId]
  );
  invalidatePlanCache(tenantId);
}

// ── Feature flag check ────────────────────────────────────────────────────────
/**
 * hasFeature — checks if tenant's plan includes a feature flag.
 * Uses the plan cache (60 s TTL).
 *
 * @param {string} tenantId
 * @param {string} feature
 * @returns {Promise<boolean>}
 */
export async function hasFeature(tenantId, feature) {
  const plan = await loadTenantPlan(tenantId);
  return Boolean(plan.features?.[feature]);
}

/**
 * requireFeature — Express middleware that gates a route behind a plan feature.
 *
 * Usage:
 *   router.post('/whatsapp/send', authenticateToken, requireFeature('whatsapp'), handler)
 *
 * @param {string} feature
 */
export function requireFeature(feature) {
  return async (req, res, next) => {
    const tenantId = req.user?.tenantId || req.tenant?.id;
    if (!tenantId) return res.status(401).json({ error: 'Authentication required.' });

    try {
      const allowed = await hasFeature(tenantId, feature);
      if (!allowed) {
        return res.status(402).json({
          code: 'FEATURE_NOT_IN_PLAN',
          feature,
          message: `Your current plan does not include "${feature}". Please upgrade to access this feature.`,
          upgradeUrl: '/billing',
        });
      }
      next();
    } catch (err) {
      console.error('[requireFeature]', err);
      next(err);
    }
  };
}

// ── Usage meter (for /api/billing/usage) ─────────────────────────────────────
/**
 * getUsageMeter — returns the formatted usage meter for the billing UI.
 *
 * @param {string} tenantId
 * @returns {Promise<Object>} { plan, status, resources: [{name, used, limit, pct}], trialDaysLeft }
 */
export async function getUsageMeter(tenantId) {
  const plan = await loadTenantPlan(tenantId);

  const format = (used, max) => ({
    used,
    limit: max,
    pct: max ? Math.round((used / max) * 100) : 0,
    unlimited: max === null,
  });

  const trialDaysLeft = plan.trial_ends_at
    ? Math.max(0, Math.ceil((new Date(plan.trial_ends_at) - new Date()) / 86_400_000))
    : null;

  return {
    plan: {
      name: plan.plan_name,
      displayName: plan.display_name,
      billingCycle: plan.billing_cycle,
      currentPeriodEnd: plan.current_period_end,
    },
    status: plan.sub_status,
    trialDaysLeft,
    resources: {
      renewals: format(plan.active_renewals ?? 0, plan.max_renewals),
      users: format(plan.total_users ?? 0, plan.max_users),
      departments: format(plan.total_departments ?? 0, plan.max_departments),
    },
  };
}
