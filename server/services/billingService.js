/**
 * billingService.js — Milestone M8 Billing & Subscription Lifecycle Engine
 *
 * Implements:
 *   1. Prorated upgrade charges
 *   2. Usage-guarded plan downgrades (blocked if usage exceeds target plan limits)
 *   3. Scheduled downgrade execution at end of current billing cycle
 *   4. Razorpay webhook event processing with signature verification & idempotency
 *   5. End-to-end test payment simulation for test-mode sandboxes
 */

import db from '../db.js';
import { defaultPaymentProvider } from '../billing/paymentProvider.js';
import { generateGstInvoice } from './invoiceService.js';
import { invalidatePlanCache, loadTenantPlan } from './planService.js';
import { transitionSubscription } from '../middleware/subscriptionGate.js';

/**
 * Calculate prorated difference when upgrading mid-cycle.
 *
 * @param {Object} currentSub
 * @param {Object} oldPlan
 * @param {Object} newPlan
 * @param {Date} [asOfDate=new Date()]
 * @returns {{ proratedAmount: number, remainingDays: number, totalDays: number, oldPlanCredit: number, newPlanCharge: number }}
 */
export function calculateProration(currentSub, oldPlan, newPlan, asOfDate = new Date()) {
  const cycle = currentSub.billing_cycle || 'monthly';
  const oldPrice = cycle === 'yearly' ? Number(oldPlan.price_yearly) : Number(oldPlan.price_monthly);
  const newPrice = cycle === 'yearly' ? Number(newPlan.price_yearly) : Number(newPlan.price_monthly);

  const start = currentSub.current_period_start ? new Date(currentSub.current_period_start) : new Date(asOfDate);
  const end = currentSub.current_period_end
    ? new Date(currentSub.current_period_end)
    : new Date(start.getTime() + (cycle === 'yearly' ? 365 : 30) * 86400000);

  const now = new Date(asOfDate);
  const totalDays = Math.max(1, Math.ceil((end.getTime() - start.getTime()) / 86400000));
  const remainingDays = Math.max(0, Math.min(totalDays, Math.ceil((end.getTime() - now.getTime()) / 86400000)));

  // If already at or past the end of the period, charge full new price
  if (remainingDays <= 0) {
    return {
      proratedAmount: Math.max(0, newPrice),
      remainingDays: 0,
      totalDays,
      oldPlanCredit: 0,
      newPlanCharge: newPrice,
    };
  }

  const oldPlanCredit = Math.round((oldPrice / totalDays) * remainingDays * 100) / 100;
  const newPlanCharge = Math.round((newPrice / totalDays) * remainingDays * 100) / 100;
  const proratedAmount = Math.max(0, Math.round((newPlanCharge - oldPlanCredit) * 100) / 100);

  return {
    proratedAmount,
    remainingDays,
    totalDays,
    oldPlanCredit,
    newPlanCharge,
  };
}

/**
 * Check if tenant's live usage exceeds a target plan's limits.
 *
 * @param {string} tenantId
 * @param {Object} targetPlan
 * @returns {Promise<{ allowed: boolean, violations: Array<{ resource: string, used: number, limit: number, message: string }> }>}
 */
export async function checkDowngradeEligibility(tenantId, targetPlan) {
  const { rows: usageRows } = await db.query(
    `SELECT active_renewals, total_users, total_departments
     FROM marslab_schema.tenant_usage
     WHERE tenant_id = $1`,
    [tenantId]
  );

  const usage = usageRows[0] || { active_renewals: 0, total_users: 0, total_departments: 0 };
  const violations = [];

  // Check renewals limit
  if (targetPlan.max_renewals !== null && usage.active_renewals > targetPlan.max_renewals) {
    violations.push({
      resource: 'renewal',
      used: usage.active_renewals,
      limit: targetPlan.max_renewals,
      message: `Active renewals (${usage.active_renewals}) exceeds ${targetPlan.display_name} limit of ${targetPlan.max_renewals}. Please archive or delete renewals before downgrading.`,
    });
  }

  // Check users limit
  if (targetPlan.max_users !== null && usage.total_users > targetPlan.max_users) {
    violations.push({
      resource: 'user',
      used: usage.total_users,
      limit: targetPlan.max_users,
      message: `Active users (${usage.total_users}) exceeds ${targetPlan.display_name} seat limit of ${targetPlan.max_users}. Please deactivate users before downgrading.`,
    });
  }

  // Check departments limit
  if (targetPlan.max_departments !== null && usage.total_departments > targetPlan.max_departments) {
    violations.push({
      resource: 'department',
      used: usage.total_departments,
      limit: targetPlan.max_departments,
      message: `Active departments (${usage.total_departments}) exceeds ${targetPlan.display_name} limit of ${targetPlan.max_departments}. Please remove departments before downgrading.`,
    });
  }

  return {
    allowed: violations.length === 0,
    violations,
  };
}

/**
 * Execute an immediate plan upgrade for a tenant.
 */
export async function executeUpgrade(tenantId, targetPlanId, { providerPaymentId = null, actorId = null } = {}) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');

    // 1. Fetch current subscription and plans
    const { rows: subRows } = await client.query(
      `SELECT ts.*, p.price_monthly, p.price_yearly, p.name AS current_plan_name
       FROM platform.tenant_subscriptions ts
       JOIN platform.plans p ON p.id = ts.plan_id
       WHERE ts.tenant_id = $1
       FOR UPDATE`,
      [tenantId]
    );

    if (subRows.length === 0) {
      throw new Error('Subscription not found for tenant');
    }
    const currentSub = subRows[0];

    const { rows: targetPlanRows } = await client.query(
      `SELECT * FROM platform.plans WHERE id = $1 AND is_active = TRUE`,
      [targetPlanId]
    );
    if (targetPlanRows.length === 0) {
      throw new Error('Target plan not found or inactive');
    }
    const targetPlan = targetPlanRows[0];

    // 2. Calculate proration
    const proration = calculateProration(currentSub, currentSub, targetPlan);

    // 3. Update subscription
    const now = new Date();
    await client.query(
      `UPDATE platform.tenant_subscriptions
       SET plan_id = $2,
           status = 'active',
           scheduled_plan_id = NULL,
           scheduled_billing_cycle = NULL,
           downgrade_effective_at = NULL,
           updated_at = $3
       WHERE tenant_id = $1`,
      [tenantId, targetPlan.id, now]
    );

    // 4. Log event
    await client.query(
      `INSERT INTO platform.subscription_events (
         tenant_id, sub_id, event_type, old_status, new_status, actor_id, actor_type, note, payload
       ) VALUES ($1, $2, 'plan_upgraded', $3, 'active', $4, 'user', $5, $6)`,
      [
        tenantId,
        currentSub.id,
        currentSub.status,
        actorId,
        `Upgraded from ${currentSub.current_plan_name} to ${targetPlan.name} with prorated charge of ₹${proration.proratedAmount}`,
        JSON.stringify({
          oldPlan: currentSub.current_plan_name,
          newPlan: targetPlan.name,
          proratedAmount: proration.proratedAmount,
          providerPaymentId,
        }),
      ]
    );

    // 5. Generate GST invoice for prorated charge if > 0
    let invoice = null;
    if (proration.proratedAmount > 0) {
      invoice = await generateGstInvoice({
        tenantId,
        planName: targetPlan.name,
        billingCycle: currentSub.billing_cycle,
        amountExclGst: proration.proratedAmount,
        providerPaymentId: providerPaymentId || `UPG-${Date.now()}`,
        status: 'paid',
        notes: `Prorated upgrade charge (${proration.remainingDays} days remaining in cycle)`,
      }, client);
    }

    await client.query('COMMIT');
    invalidatePlanCache(tenantId);

    return {
      success: true,
      newPlan: targetPlan.name,
      proration,
      invoice,
    };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Schedule a downgrade to take effect at current_period_end.
 */
export async function scheduleDowngrade(tenantId, targetPlanId, { actorId = null } = {}) {
  const { rows: subRows } = await db.query(
    `SELECT ts.*, p.name AS current_plan_name
     FROM platform.tenant_subscriptions ts
     JOIN platform.plans p ON p.id = ts.plan_id
     WHERE ts.tenant_id = $1`,
    [tenantId]
  );
  if (subRows.length === 0) throw new Error('Subscription not found');
  const currentSub = subRows[0];

  const { rows: targetPlanRows } = await db.query(
    `SELECT * FROM platform.plans WHERE id = $1 AND is_active = TRUE`,
    [targetPlanId]
  );
  if (targetPlanRows.length === 0) throw new Error('Target plan not found or inactive');
  const targetPlan = targetPlanRows[0];

  // Check usage constraints
  const eligibility = await checkDowngradeEligibility(tenantId, targetPlan);
  if (!eligibility.allowed) {
    const firstViolation = eligibility.violations[0];
    const err = new Error(firstViolation.message);
    err.code = 'USAGE_EXCEEDS_PLAN_LIMIT';
    err.violations = eligibility.violations;
    throw err;
  }

  // Schedule for current_period_end
  const effectiveAt = currentSub.current_period_end || new Date(Date.now() + 30 * 86400000);

  await db.query(
    `UPDATE platform.tenant_subscriptions
     SET scheduled_plan_id = $2,
         scheduled_billing_cycle = $3,
         downgrade_effective_at = $4,
         updated_at = CURRENT_TIMESTAMP
     WHERE tenant_id = $1`,
    [tenantId, targetPlan.id, currentSub.billing_cycle, effectiveAt]
  );

  await db.query(
    `INSERT INTO platform.subscription_events (
       tenant_id, sub_id, event_type, old_status, new_status, actor_id, actor_type, note, payload
     ) VALUES ($1, $2, 'downgrade_scheduled', $3, $3, $4, 'user', $5, $6)`,
    [
      tenantId,
      currentSub.id,
      currentSub.status,
      actorId,
      `Scheduled downgrade to ${targetPlan.name} on ${new Date(effectiveAt).toISOString().split('T')[0]}`,
      JSON.stringify({ targetPlan: targetPlan.name, effectiveAt }),
    ]
  );

  invalidatePlanCache(tenantId);

  return {
    scheduled: true,
    targetPlan: targetPlan.name,
    effectiveAt,
  };
}

/**
 * Cancel a scheduled downgrade
 */
export async function cancelScheduledDowngrade(tenantId, { actorId = null } = {}) {
  const { rows: subRows } = await db.query(
    `SELECT id, scheduled_plan_id FROM platform.tenant_subscriptions WHERE tenant_id = $1`,
    [tenantId]
  );
  if (subRows.length === 0 || !subRows[0].scheduled_plan_id) {
    return { cancelled: false, message: 'No scheduled downgrade to cancel.' };
  }

  await db.query(
    `UPDATE platform.tenant_subscriptions
     SET scheduled_plan_id = NULL,
         scheduled_billing_cycle = NULL,
         downgrade_effective_at = NULL,
         updated_at = CURRENT_TIMESTAMP
     WHERE tenant_id = $1`,
    [tenantId]
  );

  await db.query(
    `INSERT INTO platform.subscription_events (
       tenant_id, sub_id, event_type, actor_id, actor_type, note
     ) VALUES ($1, $2, 'downgrade_cancelled', $3, 'user', 'User cancelled scheduled plan downgrade')`,
    [tenantId, subRows[0].id, actorId]
  );

  invalidatePlanCache(tenantId);
  return { cancelled: true, message: 'Scheduled downgrade has been cancelled.' };
}

/**
 * Handle incoming Razorpay Webhook Event
 *
 * Verifies HMAC signature, enforces idempotency, updates subscription state,
 * and generates sequential GST invoices.
 */
export async function handleRazorpayWebhook({ rawBody, signature, headers = {} }) {
  // 1. Verify HMAC Signature
  const isValid = defaultPaymentProvider.verifyWebhookSignature(rawBody, signature);
  if (!isValid) {
    const err = new Error('Invalid Razorpay webhook signature');
    err.status = 400;
    throw err;
  }

  const payload = typeof rawBody === 'string' ? JSON.parse(rawBody) : rawBody;
  const eventId = payload.id || headers['x-razorpay-event-id'];
  const eventType = payload.event;

  if (!eventId) {
    throw new Error('Missing event id in webhook payload');
  }

  // 2. Check Idempotency via platform.payment_events
  const { rows: existing } = await db.query(
    `SELECT id FROM platform.payment_events WHERE provider = 'razorpay' AND event_id = $1`,
    [eventId]
  );
  if (existing.length > 0) {
    console.log(`[Webhook] Duplicate event ${eventId} (${eventType}) ignored.`);
    return { received: true, duplicate: true, eventId };
  }

  // Extract subscription and payment entities
  const subEntity = payload.payload?.subscription?.entity;
  const paymentEntity = payload.payload?.payment?.entity;
  const providerSubId = subEntity?.id || paymentEntity?.subscription_id;

  // Find tenant subscription by provider_sub_id or customer_id
  let tenantId = null;
  let subId = null;

  if (providerSubId) {
    const { rows: match } = await db.query(
      `SELECT id, tenant_id FROM platform.tenant_subscriptions WHERE provider_sub_id = $1`,
      [providerSubId]
    );
    if (match.length > 0) {
      subId = match[0].id;
      tenantId = match[0].tenant_id;
    }
  }

  if (!tenantId && subEntity?.notes?.tenant_id) {
    tenantId = subEntity.notes.tenant_id;
  }

  // Record payment event in idempotency table
  await db.query(
    `INSERT INTO platform.payment_events (provider, event_id, tenant_id, event_type, payload)
     VALUES ('razorpay', $1, $2, $3, $4)
     ON CONFLICT (provider, event_id) DO NOTHING`,
    [eventId, tenantId, eventType, JSON.stringify(payload)]
  );

  if (!tenantId) {
    console.warn(`[Webhook] Event ${eventId} (${eventType}) received without matching tenant_id.`);
    return { received: true, processed: false, reason: 'TENANT_NOT_FOUND' };
  }

  // Process specific events
  if (eventType === 'subscription.charged' || eventType === 'payment.captured' || eventType === 'order.paid') {
    const amount = (paymentEntity?.amount || subEntity?.amount || 0) / 100; // paise to rupees
    const card = paymentEntity?.card || {};
    const paymentNetwork = card.network || paymentEntity?.method || 'card';
    const lastFour = card.last4 || null;

    // Check if scheduled downgrade should execute
    const { rows: subRow } = await db.query(
      `SELECT ts.*, p.name AS current_plan_name
       FROM platform.tenant_subscriptions ts
       JOIN platform.plans p ON p.id = ts.plan_id
       WHERE ts.tenant_id = $1`,
      [tenantId]
    );
    const currentSub = subRow[0];

    let newPlanId = currentSub.plan_id;
    let newCycle = currentSub.billing_cycle;
    if (currentSub.scheduled_plan_id) {
      newPlanId = currentSub.scheduled_plan_id;
      newCycle = currentSub.scheduled_billing_cycle || newCycle;
    }

    // Advance period
    const start = new Date();
    const end = new Date(start.getTime() + (newCycle === 'yearly' ? 365 : 30) * 86400000);

    await db.query(
      `UPDATE platform.tenant_subscriptions
       SET status = 'active',
           plan_id = $2,
           billing_cycle = $3,
           current_period_start = $4,
           current_period_end = $5,
           scheduled_plan_id = NULL,
           scheduled_billing_cycle = NULL,
           downgrade_effective_at = NULL,
           payment_network = COALESCE($6, payment_network),
           last_four = COALESCE($7, last_four),
           updated_at = CURRENT_TIMESTAMP
       WHERE tenant_id = $1`,
      [tenantId, newPlanId, newCycle, start, end, paymentNetwork, lastFour]
    );

    // Generate sequential GST Invoice
    const invoice = await generateGstInvoice({
      tenantId,
      planName: currentSub.current_plan_name,
      billingCycle: newCycle,
      amountExclGst: amount > 0 ? Math.round((amount / 1.18) * 100) / 100 : (currentSub.price_monthly || 2999),
      providerPaymentId: paymentEntity?.id || eventId,
      paidAt: start,
      status: 'paid',
    });

    // Record audit event
    await db.query(
      `INSERT INTO platform.subscription_events (
         tenant_id, sub_id, event_type, old_status, new_status, actor_type, note, payload
       ) VALUES ($1, $2, 'subscription_charged', $3, 'active', 'webhook', $4, $5)`,
      [
        tenantId,
        currentSub.id,
        currentSub.status,
        `Subscription charged ₹${amount} via Razorpay. Generated invoice ${invoice.invoice_number}`,
        JSON.stringify({ invoiceNumber: invoice.invoice_number, paymentId: paymentEntity?.id }),
      ]
    );

    invalidatePlanCache(tenantId);
    return { received: true, processed: true, event: eventType, invoiceNumber: invoice.invoice_number };
  }

  if (eventType === 'subscription.halted' || eventType === 'subscription.paused' || eventType === 'payment.failed') {
    await transitionSubscription(tenantId, 'past_due', {
      note: `Payment failed or subscription halted via Razorpay event ${eventId}`,
      actorType: 'webhook',
    });
    invalidatePlanCache(tenantId);
    return { received: true, processed: true, event: eventType, status: 'past_due' };
  }

  if (eventType === 'subscription.cancelled') {
    await db.query(
      `UPDATE platform.tenant_subscriptions
       SET status = 'cancelled', cancelled_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
       WHERE tenant_id = $1`,
      [tenantId]
    );
    await db.query(
      `INSERT INTO platform.subscription_events (
         tenant_id, sub_id, event_type, old_status, new_status, actor_type, note
       ) VALUES ($1, $2, 'subscription_cancelled', 'active', 'cancelled', 'webhook', 'Cancelled via Razorpay webhook')`,
      [tenantId, subId]
    );
    invalidatePlanCache(tenantId);
    return { received: true, processed: true, event: eventType, status: 'cancelled' };
  }

  if (eventType === 'subscription.completed') {
    await transitionSubscription(tenantId, 'suspended', {
      note: 'Subscription cycles completed via Razorpay webhook',
      actorType: 'webhook',
    });
    invalidatePlanCache(tenantId);
    return { received: true, processed: true, event: eventType, status: 'suspended' };
  }

  return { received: true, processed: false, reason: 'EVENT_NOT_ACTIONED' };
}

/**
 * End-to-end Test Payment Simulation (M8 Deliverable)
 *
 * Runs full payment, cycle advance, invoice generation, and audit logging
 * without needing live bank cards.
 */
export async function simulateTestPayment({ tenantId, planName, billingCycle = 'monthly', simulateResult = 'success' }) {
  const { rows: tenantRows } = await db.query(
    `SELECT id, company_name, slug FROM marslab_schema.tenants WHERE id = $1`,
    [tenantId]
  );
  if (tenantRows.length === 0) throw new Error('Tenant not found');

  const { rows: planRows } = await db.query(
    `SELECT * FROM platform.plans WHERE name = $1`,
    [planName || 'starter']
  );
  if (planRows.length === 0) throw new Error('Plan not found');
  const plan = planRows[0];

  const price = billingCycle === 'yearly' ? Number(plan.price_yearly) : Number(plan.price_monthly);
  const mockPaymentId = `pay_test_${Date.now()}`;
  const mockEventId = `evt_test_${Date.now()}`;

  if (simulateResult === 'failed') {
    await transitionSubscription(tenantId, 'past_due', {
      note: `Simulated test payment failure on ${plan.name} (${billingCycle})`,
      actorType: 'test_simulation',
    });
    invalidatePlanCache(tenantId);
    return {
      success: false,
      status: 'past_due',
      message: 'Simulated payment failure: subscription moved to past_due',
    };
  }

  // Successful payment simulation
  const start = new Date();
  const end = new Date(start.getTime() + (billingCycle === 'yearly' ? 365 : 30) * 86400000);

  // Update subscription
  await db.query(
    `UPDATE platform.tenant_subscriptions
     SET status = 'active',
         plan_id = $2,
         billing_cycle = $3,
         current_period_start = $4,
         current_period_end = $5,
         payment_network = 'Visa',
         last_four = '4242',
         auto_renew = TRUE,
         scheduled_plan_id = NULL,
         downgrade_effective_at = NULL,
         updated_at = CURRENT_TIMESTAMP
     WHERE tenant_id = $1`,
    [tenantId, plan.id, billingCycle, start, end]
  );

  // Generate real sequential GST invoice
  const invoice = await generateGstInvoice({
    tenantId,
    planName: plan.name,
    billingCycle,
    amountExclGst: price,
    providerPaymentId: mockPaymentId,
    paidAt: start,
    status: 'paid',
    notes: 'Test mode payment simulated end-to-end',
  });

  // Record audit log
  await db.query(
    `INSERT INTO platform.subscription_events (
       tenant_id, event_type, old_status, new_status, actor_type, note, payload
     ) VALUES ($1, 'test_payment_success', 'trialing', 'active', 'test_simulation', $2, $3)`,
    [
      tenantId,
      `Simulated successful payment of ₹${price} for ${plan.display_name}. Generated invoice ${invoice.invoice_number}`,
      JSON.stringify({ invoiceNumber: invoice.invoice_number, paymentId: mockPaymentId }),
    ]
  );

  invalidatePlanCache(tenantId);

  return {
    success: true,
    status: 'active',
    plan: plan.name,
    billingCycle,
    amount: price,
    invoice,
    paymentId: mockPaymentId,
    currentPeriodEnd: end,
  };
}
