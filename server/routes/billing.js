/**
 * billing.js — Milestone M8 Razorpay Subscriptions, Billing & GST Invoices Routes
 *
 * GET  /api/billing/usage                  — Usage meter for current tenant (super_admin + CEO)
 * GET  /api/billing/plans                  — All available plans (public, for pricing & upgrade modal)
 * GET  /api/billing/subscription           — Current subscription details with scheduled downgrades
 * GET  /api/billing/invoices               — GST invoice history (super_admin)
 * GET  /api/billing/invoices/:id           — Single invoice details
 * GET  /api/billing/invoices/:id/html      — Printable GST tax invoice view
 * GET  /api/billing/proration-preview      — Calculate proration preview before upgrading
 * POST /api/billing/subscribe              — Create subscription checkout
 * POST /api/billing/upgrade                — Execute immediate prorated upgrade
 * POST /api/billing/downgrade              — Validate usage & schedule downgrade for cycle end
 * POST /api/billing/cancel-downgrade       — Cancel scheduled downgrade
 * POST /api/billing/subscription/toggle-auto-renew — Toggle auto-renew flag
 * POST /api/billing/payment-method         — Update masked payment method
 * POST /api/billing/webhook                — Razorpay webhook receiver (HMAC-verified, idempotent)
 * POST /api/billing/test-payment           — End-to-end test-mode payment simulation
 * POST /api/billing/recalculate-usage      — Recalculate usage counters
 * GET  /api/billing/subscription/events    — Audit trail of subscription state changes
 */

import express from 'express';
import db from '../db.js';
import { authenticateToken } from '../middleware/auth.js';
import { authorize, CAPABILITIES } from '../auth/permissions.js';
import { getUsageMeter, invalidatePlanCache, recalculateUsage } from '../services/planService.js';
import {
  calculateProration,
  executeUpgrade,
  scheduleDowngrade,
  cancelScheduledDowngrade,
  handleRazorpayWebhook,
  simulateTestPayment,
  checkDowngradeEligibility
} from '../services/billingService.js';
import { renderInvoiceHtml } from '../services/invoiceService.js';
import { defaultPaymentProvider } from '../billing/paymentProvider.js';

const router = express.Router();

// ── GET /api/billing/usage ─────────────────────────────────────────────────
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
router.get('/subscription', authenticateToken, authorize(CAPABILITIES.MANAGE_TENANT_SETTINGS), async (req, res) => {
  try {
    const tenantId = req.user?.tenantId || req.tenant?.id;

    const { rows } = await db.query(
      `SELECT
         ts.id, ts.status, ts.billing_cycle, ts.trial_ends_at,
         ts.current_period_start, ts.current_period_end,
         ts.grace_days, ts.provider, ts.provider_sub_id,
         ts.payment_network, ts.last_four, ts.auto_renew,
         ts.payment_method_type,
         ts.scheduled_plan_id, ts.scheduled_billing_cycle, ts.downgrade_effective_at,
         ts.cancelled_at, ts.pending_deletion_at,
         p.id AS plan_id, p.name AS plan_name, p.display_name,
         p.price_monthly, p.price_yearly,
         p.max_users, p.max_departments, p.max_renewals, p.features,
         sp.name AS scheduled_plan_name, sp.display_name AS scheduled_plan_display_name
       FROM platform.tenant_subscriptions ts
       JOIN platform.plans p ON p.id = ts.plan_id
       LEFT JOIN platform.plans sp ON sp.id = ts.scheduled_plan_id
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
router.get('/invoices', authenticateToken, authorize(CAPABILITIES.MANAGE_TENANT_SETTINGS), async (req, res) => {
  try {
    const tenantId = req.user?.tenantId || req.tenant?.id;
    const limit = Math.min(parseInt(req.query.limit || '20', 10), 100);
    const offset = parseInt(req.query.offset || '0', 10);

    const { rows } = await db.query(
      `SELECT id, invoice_number, fiscal_year, seq_number, plan_name, billing_cycle,
              amount_excl_gst, gst_type, cgst_rate, sgst_rate, igst_rate,
              gst_amount, total_amount, customer_gstin, marslab_gstin,
              sac_code, status, paid_at, provider_payment_id, customer_name,
              created_at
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

// ── GET /api/billing/invoices/:id ──────────────────────────────────────────
router.get('/invoices/:id', authenticateToken, authorize(CAPABILITIES.MANAGE_TENANT_SETTINGS), async (req, res) => {
  try {
    const tenantId = req.user?.tenantId || req.tenant?.id;
    const { id } = req.params;

    const { rows } = await db.query(
      `SELECT * FROM platform.billing_invoices WHERE id = $1 AND tenant_id = $2`,
      [id, tenantId]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Invoice not found.' });

    return res.json(rows[0]);
  } catch (err) {
    console.error('[GET /billing/invoices/:id]', err);
    return res.status(500).json({ error: 'Failed to fetch invoice.' });
  }
});

// ── GET /api/billing/invoices/:id/html ─────────────────────────────────────
router.get('/invoices/:id/html', authenticateToken, authorize(CAPABILITIES.MANAGE_TENANT_SETTINGS), async (req, res) => {
  try {
    const tenantId = req.user?.tenantId || req.tenant?.id;
    const { id } = req.params;

    const { rows } = await db.query(
      `SELECT * FROM platform.billing_invoices WHERE id = $1 AND tenant_id = $2`,
      [id, tenantId]
    );
    if (rows.length === 0) return res.status(404).send('<h3>Invoice not found</h3>');

    const html = renderInvoiceHtml(rows[0]);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.send(html);
  } catch (err) {
    console.error('[GET /billing/invoices/:id/html]', err);
    return res.status(500).send('<h3>Failed to render invoice</h3>');
  }
});

// ── GET /api/billing/proration-preview ─────────────────────────────────────
router.get('/proration-preview', authenticateToken, authorize(CAPABILITIES.MANAGE_TENANT_SETTINGS), async (req, res) => {
  try {
    const tenantId = req.user?.tenantId || req.tenant?.id;
    const targetPlanName = req.query.plan;

    if (!targetPlanName) {
      return res.status(400).json({ error: 'Target plan query param is required.' });
    }

    const { rows: subRows } = await db.query(
      `SELECT ts.*, p.price_monthly, p.price_yearly, p.name AS current_plan_name
       FROM platform.tenant_subscriptions ts
       JOIN platform.plans p ON p.id = ts.plan_id
       WHERE ts.tenant_id = $1`,
      [tenantId]
    );
    if (subRows.length === 0) return res.status(404).json({ error: 'Subscription not found.' });
    const currentSub = subRows[0];

    const { rows: targetRows } = await db.query(
      `SELECT * FROM platform.plans WHERE name = $1 AND is_active = TRUE`,
      [targetPlanName]
    );
    if (targetRows.length === 0) return res.status(404).json({ error: 'Target plan not found.' });
    const targetPlan = targetRows[0];

    const proration = calculateProration(currentSub, currentSub, targetPlan);
    return res.json({
      currentPlan: currentSub.current_plan_name,
      targetPlan: targetPlan.name,
      ...proration,
    });
  } catch (err) {
    console.error('[GET /billing/proration-preview]', err);
    return res.status(500).json({ error: 'Failed to calculate proration.' });
  }
});

// ── POST /api/billing/subscribe ───────────────────────────────────────────
router.post('/subscribe', authenticateToken, authorize(CAPABILITIES.MANAGE_TENANT_SETTINGS), async (req, res) => {
  try {
    const tenantId = req.user?.tenantId || req.tenant?.id;
    const { planName, billingCycle = 'monthly' } = req.body;

    const { rows: planRows } = await db.query(
      `SELECT * FROM platform.plans WHERE name = $1 AND is_active = TRUE`,
      [planName]
    );
    if (planRows.length === 0) return res.status(400).json({ error: 'Invalid plan selected.' });
    const plan = planRows[0];

    const { rows: tenantRows } = await db.query(
      `SELECT * FROM marslab_schema.tenants WHERE id = $1`,
      [tenantId]
    );
    const tenant = tenantRows[0] || {};

    // Create or retrieve customer in payment provider
    const customer = await defaultPaymentProvider.createCustomer({
      name: tenant.legal_name || tenant.company_name || req.user.full_name,
      email: req.user.email,
      gstin: tenant.gstin,
      notes: { tenant_id: tenantId },
    });

    // Create subscription in payment provider
    const subscription = await defaultPaymentProvider.createSubscription({
      planId: plan.id,
      customerId: customer.id,
      totalCount: billingCycle === 'yearly' ? 1 : 12,
      notes: { tenant_id: tenantId, plan_name: plan.name, billing_cycle: billingCycle },
    });

    // Save provider identifiers
    await db.query(
      `UPDATE platform.tenant_subscriptions
       SET provider = 'razorpay',
           provider_customer_id = $2,
           provider_sub_id = $3,
           updated_at = CURRENT_TIMESTAMP
       WHERE tenant_id = $1`,
      [tenantId, customer.id, subscription.id]
    );

    return res.json({
      subscriptionId: subscription.id,
      customerId: customer.id,
      shortUrl: subscription.short_url,
      plan: plan.name,
      billingCycle,
    });
  } catch (err) {
    console.error('[POST /billing/subscribe]', err);
    return res.status(500).json({ error: err.message || 'Failed to create subscription.' });
  }
});

// ── POST /api/billing/upgrade ─────────────────────────────────────────────
router.post('/upgrade', authenticateToken, authorize(CAPABILITIES.MANAGE_TENANT_SETTINGS), async (req, res) => {
  try {
    const tenantId = req.user?.tenantId || req.tenant?.id;
    const { planName, providerPaymentId } = req.body;

    const { rows: planRows } = await db.query(
      `SELECT id, name FROM platform.plans WHERE name = $1 AND is_active = TRUE`,
      [planName]
    );
    if (planRows.length === 0) return res.status(400).json({ error: 'Plan not found.' });

    const result = await executeUpgrade(tenantId, planRows[0].id, {
      providerPaymentId,
      actorId: req.user.id,
    });

    return res.json({
      message: `Successfully upgraded to ${result.newPlan}.`,
      ...result,
    });
  } catch (err) {
    console.error('[POST /billing/upgrade]', err);
    return res.status(500).json({ error: err.message || 'Failed to upgrade plan.' });
  }
});

// ── POST /api/billing/downgrade ───────────────────────────────────────────
router.post('/downgrade', authenticateToken, authorize(CAPABILITIES.MANAGE_TENANT_SETTINGS), async (req, res) => {
  try {
    const tenantId = req.user?.tenantId || req.tenant?.id;
    const { planName } = req.body;

    const { rows: planRows } = await db.query(
      `SELECT * FROM platform.plans WHERE name = $1 AND is_active = TRUE`,
      [planName]
    );
    if (planRows.length === 0) return res.status(400).json({ error: 'Plan not found.' });

    const result = await scheduleDowngrade(tenantId, planRows[0].id, {
      actorId: req.user.id,
    });

    return res.json({
      message: `Downgrade to ${result.targetPlan} scheduled for end of current billing cycle.`,
      ...result,
    });
  } catch (err) {
    if (err.code === 'USAGE_EXCEEDS_PLAN_LIMIT') {
      return res.status(400).json({
        code: 'USAGE_EXCEEDS_PLAN_LIMIT',
        error: err.message,
        violations: err.violations,
      });
    }
    console.error('[POST /billing/downgrade]', err);
    return res.status(500).json({ error: err.message || 'Failed to schedule downgrade.' });
  }
});

// ── POST /api/billing/cancel-downgrade ────────────────────────────────────
router.post('/cancel-downgrade', authenticateToken, authorize(CAPABILITIES.MANAGE_TENANT_SETTINGS), async (req, res) => {
  try {
    const tenantId = req.user?.tenantId || req.tenant?.id;
    const result = await cancelScheduledDowngrade(tenantId, { actorId: req.user.id });
    return res.json(result);
  } catch (err) {
    console.error('[POST /billing/cancel-downgrade]', err);
    return res.status(500).json({ error: err.message || 'Failed to cancel downgrade.' });
  }
});

// ── POST /api/billing/subscription/toggle-auto-renew ─────────────────────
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

// ── POST /api/billing/payment-method ──────────────────────────────────────
router.post('/payment-method', authenticateToken, authorize(CAPABILITIES.MANAGE_TENANT_SETTINGS), async (req, res) => {
  try {
    const tenantId = req.user?.tenantId || req.tenant?.id;
    const { payment_network, last_four, payment_method_type = 'card' } = req.body;

    if (!last_four || last_four.length !== 4) {
      return res.status(400).json({ error: 'last_four must be a 4-digit string.' });
    }

    const { rows } = await db.query(
      `UPDATE platform.tenant_subscriptions
       SET payment_network = $2,
           last_four = $3,
           payment_method_type = $4,
           updated_at = CURRENT_TIMESTAMP
       WHERE tenant_id = $1
       RETURNING id, payment_network, last_four, payment_method_type`,
      [tenantId, payment_network || 'Visa', last_four, payment_method_type]
    );

    if (rows.length === 0) return res.status(404).json({ error: 'Subscription not found.' });

    return res.json({
      message: 'Payment method updated successfully.',
      paymentMethod: rows[0],
    });
  } catch (err) {
    console.error('[POST /billing/payment-method]', err);
    return res.status(500).json({ error: 'Failed to update payment method.' });
  }
});

// ── POST /api/billing/webhook ─────────────────────────────────────────────
// Razorpay webhook handler — HMAC signature verification & idempotent event handling
router.post('/webhook', async (req, res) => {
  try {
    const signature = req.headers['x-razorpay-signature'];
    const rawBody = req.rawBody || req.body;

    const result = await handleRazorpayWebhook({
      rawBody,
      signature,
      headers: req.headers,
    });

    return res.status(200).json(result);
  } catch (err) {
    if (err.status === 400 || err.message.includes('signature')) {
      return res.status(400).json({ error: err.message });
    }
    console.error('[POST /billing/webhook]', err);
    return res.status(500).json({ error: 'Webhook processing failed.' });
  }
});

// ── POST /api/billing/test-payment ────────────────────────────────────────
// End-to-end simulated test payment (M8 requirement for test-mode sandbox)
router.post('/test-payment', authenticateToken, authorize(CAPABILITIES.MANAGE_TENANT_SETTINGS), async (req, res) => {
  try {
    const tenantId = req.user?.tenantId || req.tenant?.id;
    const { planName, billingCycle = 'monthly', simulateResult = 'success' } = req.body;

    const result = await simulateTestPayment({
      tenantId,
      planName,
      billingCycle,
      simulateResult,
    });

    return res.json(result);
  } catch (err) {
    console.error('[POST /billing/test-payment]', err);
    return res.status(500).json({ error: err.message || 'Failed to simulate test payment.' });
  }
});

// ── POST /api/billing/recalculate-usage ─────────────────────────────────────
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

// ── GET /api/billing/subscription/events ──────────────────────────────────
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
