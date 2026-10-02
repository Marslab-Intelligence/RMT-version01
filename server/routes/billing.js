/**
 * billing.js — M6 Billing & Plans Routes
 *
 * GET  /api/billing/usage          — Usage meter for current tenant (super_admin + CEO)
 * GET  /api/billing/plans          — All available plans (public, for upgrade modal)
 * GET  /api/billing/subscription   — Current subscription details (super_admin)
 * GET  /api/billing/invoices       — GST invoice history (super_admin)
 * POST /api/billing/test-payment   — Razorpay Subscriptions integration (stub for M8)
 */

import express from 'express';
import db from '../db.js';
import { authenticateToken } from '../middleware/auth.js';
import { authorize, CAPABILITIES } from '../auth/permissions.js';
import { getUsageMeter, loadTenantPlan, recalculateUsage } from '../services/planService.js';

const router = express.Router();

// ── GET /api/billing/usage ─────────────────────────────────────────────────
// Returns the usage meter (renewals used/limit, users used/limit, departments used/limit)
// Accessible by super_admin and CEO.
router.get('/usage', authenticateToken, async (req, res) => {
  try {
    const tenantId = req.user?.tenantId || req.tenant?.id;
    if (!tenantId) return res.status(400).json({ error: 'Tenant not found.' });

    const meter = await getUsageMeter(tenantId);
    return res.json(meter);
  } catch (err) {
    console.error('[GET /billing/usage]', err);
    return res.status(500).json({ error: 'Failed to fetch usage data.' });
  }
});

// ── GET /api/billing/plans ────────────────────────────────────────────────
// Returns all active plans sorted by sort_order. No auth required (public pricing page).
router.get('/plans', async (req, res) => {
  try {
    const { rows } = await db.query(
      `SELECT id, name, display_name, price_monthly, price_yearly,
              max_users, max_departments, max_renewals, trial_days, features, sort_order
       FROM platform.plans
       WHERE is_active = TRUE
       ORDER BY sort_order ASC`,
      []
    );
    return res.json(rows);
  } catch (err) {
    console.error('[GET /billing/plans]', err);
    return res.status(500).json({ error: 'Failed to fetch plans.' });
  }
});

// ── GET /api/billing/subscription ─────────────────────────────────────────
// Current subscription details for the super_admin billing page.
router.get('/subscription', authenticateToken, authorize(CAPABILITIES.MANAGE_TENANT_SETTINGS), async (req, res) => {
  try {
    const tenantId = req.user?.tenantId || req.tenant?.id;

    const { rows } = await db.query(
      `SELECT
         ts.id, ts.status, ts.billing_cycle, ts.trial_ends_at,
         ts.current_period_start, ts.current_period_end,
         ts.grace_days, ts.provider, ts.provider_sub_id,
         ts.payment_network, ts.last_four, ts.auto_renew,
         ts.cancelled_at, ts.pending_deletion_at,
         p.name AS plan_name, p.display_name,
         p.price_monthly, p.price_yearly,
         p.max_users, p.max_departments, p.max_renewals, p.features
       FROM platform.tenant_subscriptions ts
       JOIN platform.plans p ON p.id = ts.plan_id
       WHERE ts.tenant_id = $1`,
      [tenantId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: 'No subscription found.' });
    }

    return res.json(rows[0]);
  } catch (err) {
    console.error('[GET /billing/subscription]', err);
    return res.status(500).json({ error: 'Failed to fetch subscription.' });
  }
});

// ── GET /api/billing/invoices ──────────────────────────────────────────────
// GST invoice history for the super_admin.
router.get('/invoices', authenticateToken, authorize(CAPABILITIES.MANAGE_TENANT_SETTINGS), async (req, res) => {
  try {
    const tenantId = req.user?.tenantId || req.tenant?.id;
    const limit = Math.min(parseInt(req.query.limit || '20', 10), 100);
    const offset = parseInt(req.query.offset || '0', 10);

    const { rows } = await db.query(
      `SELECT id, invoice_number, fiscal_year, plan_name, billing_cycle,
              amount_excl_gst, gst_type, gst_amount, total_amount,
              customer_gstin, sac_code, status, paid_at, created_at
       FROM platform.billing_invoices
       WHERE tenant_id = $1
       ORDER BY created_at DESC
       LIMIT $2 OFFSET $3`,
      [tenantId, limit, offset]
    );

    const { rows: countRow } = await db.query(
      `SELECT COUNT(*) FROM platform.billing_invoices WHERE tenant_id = $1`,
      [tenantId]
    );

    return res.json({ invoices: rows, total: parseInt(countRow[0].count, 10) });
  } catch (err) {
    console.error('[GET /billing/invoices]', err);
    return res.status(500).json({ error: 'Failed to fetch invoices.' });
  }
});

// ── POST /api/billing/recalculate-usage ─────────────────────────────────────
// Admin-only: force recalculate usage counters from live data.
router.post('/recalculate-usage', authenticateToken, authorize(CAPABILITIES.MANAGE_TENANT_SETTINGS), async (req, res) => {
  try {
    const tenantId = req.user?.tenantId || req.tenant?.id;
    await recalculateUsage(tenantId);
    const meter = await getUsageMeter(tenantId);
    return res.json({ message: 'Usage recalculated.', meter });
  } catch (err) {
    console.error('[POST /billing/recalculate-usage]', err);
    return res.status(500).json({ error: 'Failed to recalculate usage.' });
  }
});

// ── POST /api/billing/subscription/toggle-auto-renew ─────────────────────────
router.post('/subscription/toggle-auto-renew', authenticateToken, authorize(CAPABILITIES.MANAGE_TENANT_SETTINGS), async (req, res) => {
  try {
    const tenantId = req.user?.tenantId || req.tenant?.id;
    const { auto_renew } = req.body;
    if (typeof auto_renew !== 'boolean') {
      return res.status(400).json({ error: 'auto_renew must be a boolean.' });
    }

    const { rows } = await db.query(
      `UPDATE platform.tenant_subscriptions
       SET auto_renew = $2, updated_at = CURRENT_TIMESTAMP
       WHERE tenant_id = $1
       RETURNING id, auto_renew`,
      [tenantId, auto_renew]
    );

    if (rows.length === 0) return res.status(404).json({ error: 'Subscription not found.' });
    return res.json({ message: `Auto-renew ${auto_renew ? 'enabled' : 'disabled'}.`, auto_renew });
  } catch (err) {
    console.error('[POST /billing/subscription/toggle-auto-renew]', err);
    return res.status(500).json({ error: 'Failed to update auto-renew.' });
  }
});

// ── GET /api/billing/subscription/events ─────────────────────────────────────
// Audit trail of subscription state changes.
router.get('/subscription/events', authenticateToken, authorize(CAPABILITIES.MANAGE_TENANT_SETTINGS), async (req, res) => {
  try {
    const tenantId = req.user?.tenantId || req.tenant?.id;
    const { rows } = await db.query(
      `SELECT event_type, old_status, new_status, actor_type, note, created_at
       FROM platform.subscription_events
       WHERE tenant_id = $1
       ORDER BY created_at DESC
       LIMIT 50`,
      [tenantId]
    );
    return res.json(rows);
  } catch (err) {
    console.error('[GET /billing/subscription/events]', err);
    return res.status(500).json({ error: 'Failed to fetch subscription events.' });
  }
});

export default router;
