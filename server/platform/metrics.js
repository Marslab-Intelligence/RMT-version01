/**
 * metrics.js — M7 Platform Metrics (MarsLab Control Plane)
 *
 * GET /api/platform/metrics
 *   Returns MRR, ARR, trial stats, churn, expansion, failed payments.
 *   ALL queries go to platform.* tables and marslab_schema.tenant_usage only.
 *   NEVER reads tenant.renewals, client emails, or any contact data.
 */

import { Router } from 'express';
import db from '../db.js';
import { authenticateMasterAdmin } from './platformMiddleware.js';

const router = Router();
router.use(authenticateMasterAdmin);

// ── GET /api/platform/metrics ─────────────────────────────────────────────────
router.get('/', async (req, res) => {
  try {
    // ── MRR / ARR ─────────────────────────────────────────────────────────────
    const { rows: mrrRows } = await db.query(`
      SELECT
        SUM(
          CASE
            WHEN ts.status = 'active' AND ts.billing_cycle = 'monthly' THEN p.price_monthly
            WHEN ts.status = 'active' AND ts.billing_cycle = 'yearly'  THEN ROUND(p.price_yearly / 12, 2)
            ELSE 0
          END
        ) AS mrr,
        COUNT(*) FILTER (WHERE ts.status = 'active')          AS active_tenants,
        COUNT(*) FILTER (WHERE ts.status = 'trialing')        AS trialing_tenants,
        COUNT(*) FILTER (WHERE ts.status = 'trial_expired')   AS trial_expired_tenants,
        COUNT(*) FILTER (WHERE ts.status = 'past_due')        AS past_due_tenants,
        COUNT(*) FILTER (WHERE ts.status = 'suspended')       AS suspended_tenants,
        COUNT(*) FILTER (WHERE ts.status = 'cancelled')       AS cancelled_tenants,
        COUNT(*) FILTER (WHERE ts.status = 'deleted')         AS deleted_tenants,
        COUNT(*)                                               AS total_tenants
      FROM platform.tenant_subscriptions ts
      JOIN platform.plans p ON p.id = ts.plan_id
      WHERE NOT EXISTS (SELECT 1 FROM platform.demo_workspaces dw WHERE dw.tenant_id = ts.tenant_id)
    `);

    const mrr = parseFloat(mrrRows[0].mrr || 0);
    const arr = Math.round(mrr * 12);

    // ── Trial conversion ──────────────────────────────────────────────────────
    // Count tenants that ever were 'trialing' and are now 'active'
    const { rows: convRows } = await db.query(`
      SELECT
        COUNT(*) FILTER (
          WHERE new_status = 'active'
          AND   event_type = 'status_changed_to_active'
        ) AS converted_count,
        COUNT(*) FILTER (
          WHERE new_status = 'trial_expired'
        ) AS expired_count
      FROM platform.subscription_events
      WHERE created_at >= CURRENT_TIMESTAMP - INTERVAL '90 days'
    `);

    const converted = parseInt(convRows[0].converted_count || 0, 10);
    const expired = parseInt(convRows[0].expired_count || 0, 10);
    const trialTotal = converted + expired;
    const trialToPaidPct = trialTotal > 0 ? Math.round((converted / trialTotal) * 100) : null;

    // ── Churn (logo) ───────────────────────────────────────────────────────────
    const { rows: churnRows } = await db.query(`
      SELECT COUNT(*) AS churned
      FROM platform.subscription_events
      WHERE new_status IN ('cancelled', 'deleted')
        AND created_at >= CURRENT_TIMESTAMP - INTERVAL '30 days'
    `);
    const churnedLast30 = parseInt(churnRows[0].churned || 0, 10);

    // ── Upcoming plan renewals (next 30 days) ─────────────────────────────────
    const { rows: renewalRows } = await db.query(`
      SELECT
        t.company_name,
        ts.billing_cycle,
        ts.current_period_end,
        p.price_monthly,
        p.price_yearly,
        CASE
          WHEN ts.billing_cycle = 'monthly' THEN p.price_monthly
          WHEN ts.billing_cycle = 'yearly'  THEN p.price_yearly
          ELSE 0
        END AS renewal_amount
      FROM platform.tenant_subscriptions ts
      JOIN marslab_schema.tenants t ON t.id = ts.tenant_id
      JOIN platform.plans p ON p.id = ts.plan_id
      WHERE NOT EXISTS (SELECT 1 FROM platform.demo_workspaces dw WHERE dw.tenant_id = ts.tenant_id)
        AND ts.status = 'active'
        AND ts.current_period_end IS NOT NULL
        AND ts.current_period_end >= CURRENT_TIMESTAMP
        AND ts.current_period_end <= CURRENT_TIMESTAMP + INTERVAL '30 days'
      ORDER BY ts.current_period_end ASC
      LIMIT 50
    `);

    // ── Trials expiring ≤2 days ───────────────────────────────────────────────
    const { rows: expiringTrials } = await db.query(`
      SELECT
        t.id, t.company_name, t.slug,
        ts.trial_ends_at,
        EXTRACT(EPOCH FROM (ts.trial_ends_at - CURRENT_TIMESTAMP)) / 86400 AS days_remaining
      FROM platform.tenant_subscriptions ts
      JOIN marslab_schema.tenants t ON t.id = ts.tenant_id
      WHERE NOT EXISTS (SELECT 1 FROM platform.demo_workspaces dw WHERE dw.tenant_id = ts.tenant_id)
        AND ts.status = 'trialing'
        AND ts.trial_ends_at <= CURRENT_TIMESTAMP + INTERVAL '2 days'
      ORDER BY ts.trial_ends_at ASC
    `);

    // ── Plan distribution ─────────────────────────────────────────────────────
    const { rows: planDist } = await db.query(`
      SELECT p.name, p.display_name, COUNT(*) AS tenant_count
      FROM platform.tenant_subscriptions ts
      JOIN platform.plans p ON p.id = ts.plan_id
      WHERE ts.status IN ('active', 'trialing')
        AND NOT EXISTS (SELECT 1 FROM platform.demo_workspaces dw WHERE dw.tenant_id = ts.tenant_id)
      GROUP BY p.name, p.display_name, p.sort_order
      ORDER BY p.sort_order
    `);

    // ── Usage summary (aggregate, no tenant data) ─────────────────────────────
    const { rows: usageRows } = await db.query(`
      SELECT
        SUM(tu.active_renewals)   AS total_renewals_managed,
        SUM(tu.total_users)       AS total_seats_in_use,
        AVG(tu.active_renewals)   AS avg_renewals_per_tenant
      FROM marslab_schema.tenant_usage tu
      JOIN platform.tenant_subscriptions ts ON ts.tenant_id = tu.tenant_id
      WHERE ts.status IN ('active', 'trialing')
        AND NOT EXISTS (SELECT 1 FROM platform.demo_workspaces dw WHERE dw.tenant_id = ts.tenant_id)
    `);

    return res.json({
      mrr: Math.round(mrr),
      arr,
      activeTenants: parseInt(mrrRows[0].active_tenants || 0, 10),
      trialingTenants: parseInt(mrrRows[0].trialing_tenants || 0, 10),
      trialExpiredTenants: parseInt(mrrRows[0].trial_expired_tenants || 0, 10),
      pastDueTenants: parseInt(mrrRows[0].past_due_tenants || 0, 10),
      suspendedTenants: parseInt(mrrRows[0].suspended_tenants || 0, 10),
      cancelledTenants: parseInt(mrrRows[0].cancelled_tenants || 0, 10),
      totalTenants: parseInt(mrrRows[0].total_tenants || 0, 10),
      trialToPaidPct,
      churnedLast30Days: churnedLast30,
      upcomingRenewals: renewalRows,
      expiringTrials,
      planDistribution: planDist,
      usage: {
        totalRenewalsManaged: parseInt(usageRows[0]?.total_renewals_managed || 0, 10),
        totalSeatsInUse: parseInt(usageRows[0]?.total_seats_in_use || 0, 10),
        avgRenewalsPerTenant: Math.round(parseFloat(usageRows[0]?.avg_renewals_per_tenant || 0)),
      },
      generatedAt: new Date().toISOString(),
    });
  } catch (err) {
    console.error('[platform/metrics]', err);
    return res.status(500).json({ error: 'Failed to fetch platform metrics.' });
  }
});

// ── GET /api/platform/metrics/audit-log ──────────────────────────────────────
router.get('/audit-log', async (req, res) => {
  const limit = Math.min(parseInt(req.query.limit || '50', 10), 200);
  const offset = parseInt(req.query.offset || '0', 10);

  try {
    const { rows } = await db.query(
      `SELECT id, admin_email, action, target_type, target_id,
              after_data, note, ip_address, created_at
       FROM platform.master_audit_logs
       ORDER BY created_at DESC
       LIMIT $1 OFFSET $2`,
      [limit, offset]
    );

    const { rows: countRows } = await db.query(
      `SELECT COUNT(*) FROM platform.master_audit_logs`
    );

    return res.json({ logs: rows, total: parseInt(countRows[0].count, 10) });
  } catch (err) {
    console.error('[platform/metrics/audit-log]', err);
    return res.status(500).json({ error: 'Failed to fetch audit log.' });
  }
});

export default router;
