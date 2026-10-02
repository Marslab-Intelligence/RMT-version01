/**
 * m8_billing_razorpay.test.js — Milestone M8 Automated Test Suite
 *
 * Covers:
 *   1. PaymentProvider Interface & RazorpayPaymentProvider Adapter
 *   2. GST Invoice Calculation, Sequential FY Numbering & Printable HTML
 *   3. Proration Calculation & Immediate Plan Upgrades
 *   4. Usage-Guarded Downgrades (blocked if usage exceeds limits, scheduled at cycle end)
 *   5. Razorpay Webhook HMAC Signature Verification, Idempotency & Lifecycle Events
 *   6. Plan-Renewal Reminders Engine (30/15/7/3/0 yearly, 7/3/0 monthly)
 *   7. End-to-End Test Payment Simulation (Test Mode Sandbox)
 */

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import db from '../server/db.js';
import { ensureTestDb } from './setupTestDb.js';
import {
  PaymentProvider,
  RazorpayPaymentProvider,
  defaultPaymentProvider,
} from '../server/billing/paymentProvider.js';
import {
  getFiscalYear,
  getNextInvoiceSequence,
  calculateGst,
  generateGstInvoice,
  renderInvoiceHtml,
  MARSLAB_GSTIN,
  MARSLAB_STATE_CODE,
  SAC_CODE,
} from '../server/services/invoiceService.js';
import {
  calculateProration,
  checkDowngradeEligibility,
  executeUpgrade,
  scheduleDowngrade,
  cancelScheduledDowngrade,
  handleRazorpayWebhook,
  simulateTestPayment,
} from '../server/services/billingService.js';
import { checkSubscriptionRenewals } from '../server/services/scheduler.js';

let testTenantId = null;
let testTenantSlug = null;
let testSuperAdminId = null;
let testSuperAdminEmail = null;

before(async () => {
  await ensureTestDb();

  // Create isolated test tenant
  testTenantSlug = `test-m8-${Date.now()}`;
  const { rows: tRows } = await db.query(
    `INSERT INTO marslab_schema.tenants (
       slug, company_name, legal_name, gstin, billing_address, state_code, country, timezone, status
     ) VALUES (
       $1, 'M8 Test Corp', 'M8 Test Corporation Private Limited', '27AABCU1234F1Z5',
       'Bandra Kurla Complex, Mumbai, Maharashtra 400051', '27', 'IN', 'Asia/Kolkata', 'active'
     ) RETURNING id`,
    [testTenantSlug]
  );
  testTenantId = tRows[0].id;

  // Create super admin for test tenant
  testSuperAdminEmail = `superadmin-${Date.now()}@m8test.corp`;
  const { rows: uRows } = await db.query(
    `INSERT INTO marslab_schema.users (
       tenant_id, username, email, password, full_name, role, is_active
     ) VALUES (
       $1, $2, $3, '$argon2id$v=19$m=65536,t=3,p=4$fakehash', 'M8 Super Admin', 'super_admin', TRUE
     ) RETURNING id`,
    [testTenantId, `admin_${Date.now()}`, testSuperAdminEmail]
  );
  testSuperAdminId = uRows[0].id;

  // Fetch starter plan id
  const { rows: pRows } = await db.query(
    `SELECT id FROM platform.plans WHERE name = 'starter'`
  );
  const starterPlanId = pRows[0].id;

  // Create subscription for test tenant
  const now = new Date();
  const periodEnd = new Date(now.getTime() + 30 * 86400000);
  await db.query(
    `INSERT INTO platform.tenant_subscriptions (
       tenant_id, plan_id, billing_cycle, status, current_period_start, current_period_end, auto_renew
     ) VALUES (
       $1, $2, 'monthly', 'active', $3, $4, TRUE
     )`,
    [testTenantId, starterPlanId, now, periodEnd]
  );

  // Initialize tenant usage row
  await db.query(
    `INSERT INTO marslab_schema.tenant_usage (tenant_id, active_renewals, total_users, total_departments)
     VALUES ($1, 10, 2, 1)
     ON CONFLICT (tenant_id) DO UPDATE SET active_renewals = 10, total_users = 2, total_departments = 1`,
    [testTenantId]
  );
});

after(async () => {
  // Cleanup test tenant and associated data
  if (testTenantId) {
    await db.query(`DELETE FROM platform.billing_invoices WHERE tenant_id = $1`, [testTenantId]);
    await db.query(`DELETE FROM platform.subscription_events WHERE tenant_id = $1`, [testTenantId]);
    await db.query(`DELETE FROM platform.payment_reminders_log WHERE tenant_id = $1`, [testTenantId]);
    await db.query(`DELETE FROM platform.tenant_subscriptions WHERE tenant_id = $1`, [testTenantId]);
    await db.query(`DELETE FROM marslab_schema.tenant_usage WHERE tenant_id = $1`, [testTenantId]);
    await db.query(`DELETE FROM marslab_schema.users WHERE tenant_id = $1`, [testTenantId]);
    await db.query(`DELETE FROM marslab_schema.tenants WHERE id = $1`, [testTenantId]);
  }
});

// ── Suite 1: PaymentProvider Interface & Razorpay Adapter ────────────────────
describe('Suite 1: PaymentProvider Interface & Razorpay Adapter', () => {
  it('PaymentProvider base class throws for unimplemented methods', async () => {
    const base = new PaymentProvider();
    await assert.rejects(() => base.createCustomer({}), /createCustomer/);
    await assert.rejects(() => base.createSubscription({}), /createSubscription/);
    await assert.rejects(() => base.getSubscription('sub_123'), /getSubscription/);
    await assert.rejects(() => base.cancelSubscription('sub_123'), /cancelSubscription/);
    await assert.rejects(() => base.updateSubscription('sub_123', {}), /updateSubscription/);
    assert.throws(() => base.verifyWebhookSignature('b', 's', 'k'), /verifyWebhookSignature/);
  });

  it('RazorpayPaymentProvider initializes in test mode and creates customer', async () => {
    const provider = new RazorpayPaymentProvider({ testMode: true });
    const customer = await provider.createCustomer({
      name: 'Test Customer',
      email: 'customer@example.com',
      gstin: '29ABCDE1234F1Z5',
    });

    assert.ok(customer.id.startsWith('cust_'));
    assert.equal(customer.name, 'Test Customer');
    assert.equal(customer.email, 'customer@example.com');
  });

  it('RazorpayPaymentProvider creates subscription with mock ID and short URL', async () => {
    const provider = new RazorpayPaymentProvider({ testMode: true });
    const sub = await provider.createSubscription({
      planId: 'plan_starter',
      customerId: 'cust_12345',
      totalCount: 12,
    });

    assert.ok(sub.id.startsWith('sub_'));
    assert.equal(sub.status, 'created');
    assert.ok(sub.short_url.includes('rzp.io'));
  });

  it('Never stores credit card numbers or CVV: provider only returns network & last 4', async () => {
    const provider = new RazorpayPaymentProvider({ testMode: true });
    const sub = await provider.getSubscription('sub_test123');
    assert.equal(sub.id, 'sub_test123');
    assert.equal(sub.card_number, undefined);
    assert.equal(sub.cvv, undefined);
  });

  it('verifyWebhookSignature works with Buffer payload and timing-safe comparison', () => {
    const provider = new RazorpayPaymentProvider({ webhookSecret: 'test_sec_buffer' });
    const buffer = Buffer.from(JSON.stringify({ event: 'payment.captured', id: 'pay_buf1' }));
    const signature = crypto.createHmac('sha256', 'test_sec_buffer').update(buffer).digest('hex');

    assert.equal(provider.verifyWebhookSignature(buffer, signature), true);
  });
});

// ── Suite 2: GST Calculation & Sequential Invoicing ─────────────────────────
describe('Suite 2: GST Calculation & Sequential Invoicing', () => {
  it('Calculates intra-state GST (CGST 9% + SGST 9%) when state codes match', () => {
    const tax = calculateGst(10000, '29', '29'); // Karnataka to Karnataka
    assert.equal(tax.gstType, 'CGST_SGST');
    assert.equal(tax.cgstRate, 9);
    assert.equal(tax.sgstRate, 9);
    assert.equal(tax.igstRate, 0);
    assert.equal(tax.cgstAmount, 900);
    assert.equal(tax.sgstAmount, 900);
    assert.equal(tax.gstAmount, 1800);
    assert.equal(tax.totalAmount, 11800);
  });

  it('Calculates inter-state GST (IGST 18%) when state codes differ', () => {
    const tax = calculateGst(10000, '27', '29'); // Maharashtra (27) to Karnataka (29)
    assert.equal(tax.gstType, 'IGST');
    assert.equal(tax.cgstRate, 0);
    assert.equal(tax.sgstRate, 0);
    assert.equal(tax.igstRate, 18);
    assert.equal(tax.cgstAmount, 0);
    assert.equal(tax.sgstAmount, 0);
    assert.equal(tax.gstAmount, 1800);
    assert.equal(tax.totalAmount, 11800);
  });

  it('getFiscalYear returns correct Indian financial year (Apr 1 – Mar 31)', () => {
    // October 2026 -> FY 2026-27, shortCode '2627'
    const oct = getFiscalYear(new Date('2026-10-15T10:00:00Z'));
    assert.equal(oct.fiscalYear, '2026-27');
    assert.equal(oct.shortCode, '2627');

    // January 2027 -> still FY 2026-27
    const jan = getFiscalYear(new Date('2027-01-10T10:00:00Z'));
    assert.equal(jan.fiscalYear, '2026-27');
    assert.equal(jan.shortCode, '2627');

    // April 2027 -> FY 2027-28
    const apr = getFiscalYear(new Date('2027-04-01T10:00:00Z'));
    assert.equal(apr.fiscalYear, '2027-28');
    assert.equal(apr.shortCode, '2728');
  });

  it('getNextInvoiceSequence increments atomically per fiscal year', async () => {
    const fy = `TEST-${Date.now()}`;
    const seq1 = await getNextInvoiceSequence(fy);
    const seq2 = await getNextInvoiceSequence(fy);
    const seq3 = await getNextInvoiceSequence(fy);

    assert.equal(seq1, 1);
    assert.equal(seq2, 2);
    assert.equal(seq3, 3);
  });

  it('generateGstInvoice creates fully compliant GST invoice in platform.billing_invoices', async () => {
    const invoice = await generateGstInvoice({
      tenantId: testTenantId,
      planName: 'growth',
      billingCycle: 'monthly',
      amountExclGst: 9999,
      providerPaymentId: 'pay_test_gst1',
      paidAt: new Date(),
    });

    assert.ok(invoice.id);
    assert.match(invoice.invoice_number, /^INV-\d{4}-\d{4}$/);
    assert.equal(invoice.plan_name, 'growth');
    assert.equal(invoice.billing_cycle, 'monthly');
    assert.equal(Number(invoice.amount_excl_gst), 9999);
    assert.equal(invoice.gst_type, 'IGST'); // test tenant state is 27, MarsLab is 29
    assert.equal(Number(invoice.gst_amount), 1799.82);
    assert.equal(Number(invoice.total_amount), 11798.82);
    assert.equal(invoice.sac_code, SAC_CODE);
    assert.equal(invoice.status, 'paid');
    assert.equal(invoice.customer_gstin, '27AABCU1234F1Z5');
  });

  it('renderInvoiceHtml produces valid HTML with GST breakdown and SAC code', async () => {
    const { rows: [invoice] } = await db.query(
      `SELECT * FROM platform.billing_invoices WHERE tenant_id = $1 LIMIT 1`,
      [testTenantId]
    );

    const html = renderInvoiceHtml(invoice);
    assert.ok(html.includes('TAX INVOICE'));
    assert.ok(html.includes(invoice.invoice_number));
    assert.ok(html.includes('998314'));
    assert.ok(html.includes('29AABCU9603R1ZM')); // MarsLab GSTIN
    assert.ok(html.includes('Total Amount:'));
  });

  it('calculateGst precisely rounds 2 decimal places for fractional amounts', () => {
    const tax = calculateGst(2999, '29', '29'); // ₹2,999 Starter plan
    assert.equal(tax.cgstAmount, 269.91);
    assert.equal(tax.sgstAmount, 269.91);
    assert.equal(tax.gstAmount, 539.82);
    assert.equal(tax.totalAmount, 3538.82);
  });
});

// ── Suite 3: Proration & Immediate Plan Upgrades ─────────────────────────────
describe('Suite 3: Proration & Immediate Plan Upgrades', () => {
  it('Calculates prorated difference for mid-cycle plan upgrade', () => {
    const currentSub = {
      billing_cycle: 'monthly',
      current_period_start: new Date(Date.now() - 15 * 86400000), // 15 days ago
      current_period_end: new Date(Date.now() + 15 * 86400000),   // 15 days left
    };
    const oldPlan = { price_monthly: 3000, price_yearly: 30000 };
    const newPlan = { price_monthly: 9000, price_yearly: 90000 };

    const proration = calculateProration(currentSub, oldPlan, newPlan);
    assert.equal(proration.totalDays, 30);
    assert.equal(proration.remainingDays, 15);
    assert.equal(proration.oldPlanCredit, 1500); // 3000 * 15/30
    assert.equal(proration.newPlanCharge, 4500); // 9000 * 15/30
    assert.equal(proration.proratedAmount, 3000); // 4500 - 1500
  });

  it('Charges full price when period has 0 days remaining', () => {
    const currentSub = {
      billing_cycle: 'monthly',
      current_period_start: new Date(Date.now() - 35 * 86400000),
      current_period_end: new Date(Date.now() - 5 * 86400000), // expired 5 days ago
    };
    const oldPlan = { price_monthly: 2999 };
    const newPlan = { price_monthly: 9999 };

    const proration = calculateProration(currentSub, oldPlan, newPlan);
    assert.equal(proration.remainingDays, 0);
    assert.equal(proration.proratedAmount, 9999);
  });

  it('executeUpgrade immediately updates plan and generates prorated invoice', async () => {
    const { rows: [growthPlan] } = await db.query(
      `SELECT id, name FROM platform.plans WHERE name = 'growth'`
    );

    const result = await executeUpgrade(testTenantId, growthPlan.id, {
      providerPaymentId: 'pay_upg_test1',
      actorId: testSuperAdminId,
    });

    assert.equal(result.success, true);
    assert.equal(result.newPlan, 'growth');

    // Verify database subscription updated
    const { rows: [sub] } = await db.query(
      `SELECT ts.plan_id, ts.status, p.name AS plan_name
       FROM platform.tenant_subscriptions ts
       JOIN platform.plans p ON p.id = ts.plan_id
       WHERE ts.tenant_id = $1`,
      [testTenantId]
    );
    assert.equal(sub.plan_name, 'growth');
    assert.equal(sub.status, 'active');

    // Verify audit event logged
    const { rows: events } = await db.query(
      `SELECT * FROM platform.subscription_events
       WHERE tenant_id = $1 AND event_type = 'plan_upgraded'`,
      [testTenantId]
    );
    assert.ok(events.length > 0);
  });

  it('calculateProration handles yearly subscription upgrades', () => {
    const currentSub = {
      billing_cycle: 'yearly',
      current_period_start: new Date('2026-01-01T00:00:00Z'),
      current_period_end: new Date('2027-01-01T00:00:00Z'), // 365 days
    };
    const oldPlan = { price_yearly: 29990 };
    const newPlan = { price_yearly: 99990 };

    // As of mid-year (182.5 days left)
    const asOf = new Date('2026-07-02T12:00:00Z');
    const proration = calculateProration(currentSub, oldPlan, newPlan, asOf);
    assert.equal(proration.totalDays, 365);
    assert.ok(proration.proratedAmount > 0);
    assert.ok(proration.remainingDays > 0 && proration.remainingDays <= 184);
  });
});

// ── Suite 4: Usage-Guarded Downgrades ────────────────────────────────────────
describe('Suite 4: Usage-Guarded Downgrades', () => {
  it('Allows downgrade when usage is well within target plan limits', async () => {
    const { rows: [starterPlan] } = await db.query(
      `SELECT * FROM platform.plans WHERE name = 'starter'`
    );

    // Current usage is 10 renewals, 2 users, 1 dept. Starter limit is 500 renewals, 4 users, 1 dept.
    const eligibility = await checkDowngradeEligibility(testTenantId, starterPlan);
    assert.equal(eligibility.allowed, true);
    assert.equal(eligibility.violations.length, 0);
  });

  it('Blocks downgrade with USAGE_EXCEEDS_PLAN_LIMIT when active renewals exceed limit', async () => {
    // Temporarily inflate renewals count to 600 (starter limit is 500)
    await db.query(
      `UPDATE marslab_schema.tenant_usage SET active_renewals = 600 WHERE tenant_id = $1`,
      [testTenantId]
    );

    const { rows: [starterPlan] } = await db.query(
      `SELECT * FROM platform.plans WHERE name = 'starter'`
    );

    const eligibility = await checkDowngradeEligibility(testTenantId, starterPlan);
    assert.equal(eligibility.allowed, false);
    assert.equal(eligibility.violations.length, 1);
    assert.equal(eligibility.violations[0].resource, 'renewal');

    await assert.rejects(
      () => scheduleDowngrade(testTenantId, starterPlan.id),
      (err) => {
        assert.equal(err.code, 'USAGE_EXCEEDS_PLAN_LIMIT');
        return true;
      }
    );

    // Restore usage to 10
    await db.query(
      `UPDATE marslab_schema.tenant_usage SET active_renewals = 10 WHERE tenant_id = $1`,
      [testTenantId]
    );
  });

  it('Blocks downgrade when team seats exceed target plan seat limit', async () => {
    // Inflate users count to 5 (starter limit is 4)
    await db.query(
      `UPDATE marslab_schema.tenant_usage SET total_users = 5 WHERE tenant_id = $1`,
      [testTenantId]
    );

    const { rows: [starterPlan] } = await db.query(
      `SELECT * FROM platform.plans WHERE name = 'starter'`
    );

    const eligibility = await checkDowngradeEligibility(testTenantId, starterPlan);
    assert.equal(eligibility.allowed, false);
    assert.equal(eligibility.violations[0].resource, 'user');

    // Restore users count to 2
    await db.query(
      `UPDATE marslab_schema.tenant_usage SET total_users = 2 WHERE tenant_id = $1`,
      [testTenantId]
    );
  });

  it('Schedules downgrade at cycle end and allows cancellation', async () => {
    const { rows: [starterPlan] } = await db.query(
      `SELECT * FROM platform.plans WHERE name = 'starter'`
    );

    const scheduled = await scheduleDowngrade(testTenantId, starterPlan.id, {
      actorId: testSuperAdminId,
    });
    assert.equal(scheduled.scheduled, true);
    assert.equal(scheduled.targetPlan, 'starter');

    // Verify scheduled_plan_id in database
    const { rows: [sub] } = await db.query(
      `SELECT scheduled_plan_id, downgrade_effective_at FROM platform.tenant_subscriptions WHERE tenant_id = $1`,
      [testTenantId]
    );
    assert.equal(sub.scheduled_plan_id, starterPlan.id);
    assert.ok(sub.downgrade_effective_at);

    // Cancel downgrade
    const cancelled = await cancelScheduledDowngrade(testTenantId, { actorId: testSuperAdminId });
    assert.equal(cancelled.cancelled, true);

    const { rows: [subAfter] } = await db.query(
      `SELECT scheduled_plan_id FROM platform.tenant_subscriptions WHERE tenant_id = $1`,
      [testTenantId]
    );
    assert.equal(subAfter.scheduled_plan_id, null);
  });

  it('cancelScheduledDowngrade returns cancelled: false when no downgrade was scheduled', async () => {
    const res = await cancelScheduledDowngrade(testTenantId);
    assert.equal(res.cancelled, false);
  });

  it('checkDowngradeEligibility flags multiple simultaneous quota violations', async () => {
    // Inflate both renewals and users
    await db.query(
      `UPDATE marslab_schema.tenant_usage SET active_renewals = 800, total_users = 8 WHERE tenant_id = $1`,
      [testTenantId]
    );

    const { rows: [starterPlan] } = await db.query(
      `SELECT * FROM platform.plans WHERE name = 'starter'`
    );

    const eligibility = await checkDowngradeEligibility(testTenantId, starterPlan);
    assert.equal(eligibility.allowed, false);
    assert.equal(eligibility.violations.length, 2);
    const resources = eligibility.violations.map(v => v.resource);
    assert.ok(resources.includes('renewal'));
    assert.ok(resources.includes('user'));

    // Reset usage
    await db.query(
      `UPDATE marslab_schema.tenant_usage SET active_renewals = 10, total_users = 2 WHERE tenant_id = $1`,
      [testTenantId]
    );
  });
});

// ── Suite 5: Razorpay Webhook Verification & Lifecycle Events ────────────────
describe('Suite 5: Razorpay Webhook Verification & Lifecycle Events', () => {
  const webhookSecret = 'test_whsec_secret_12345';
  const provider = new RazorpayPaymentProvider({ webhookSecret });

  it('Verifies authentic HMAC-SHA256 signature', () => {
    const payload = JSON.stringify({ event: 'subscription.charged', id: 'evt_123' });
    const signature = crypto.createHmac('sha256', webhookSecret).update(payload).digest('hex');

    assert.equal(provider.verifyWebhookSignature(payload, signature), true);
  });

  it('Rejects forged or altered webhook payloads', () => {
    const payload = JSON.stringify({ event: 'subscription.charged', id: 'evt_123' });
    const signature = crypto.createHmac('sha256', webhookSecret).update(payload).digest('hex');
    const tamperedPayload = JSON.stringify({ event: 'subscription.charged', id: 'evt_tampered' });

    assert.equal(provider.verifyWebhookSignature(tamperedPayload, signature), false);
    assert.equal(provider.verifyWebhookSignature(payload, 'wrong_hex_signature'), false);
  });

  it('Idempotent event handling: duplicate webhook event IDs are safely ignored', async () => {
    const eventId = `evt_dedup_${Date.now()}`;
    const payload = {
      id: eventId,
      event: 'subscription.charged',
      payload: {
        subscription: {
          entity: {
            id: 'sub_mock_dedup',
            notes: { tenant_id: testTenantId },
          },
        },
        payment: {
          entity: {
            id: 'pay_mock_dedup',
            amount: 299900,
          },
        },
      },
    };
    const rawBody = JSON.stringify(payload);
    const signature = defaultPaymentProvider.generateTestSignature(rawBody);

    // First call processes
    const res1 = await handleRazorpayWebhook({ rawBody, signature });
    assert.equal(res1.received, true);
    assert.equal(res1.processed, true);

    // Second call is flagged as duplicate
    const res2 = await handleRazorpayWebhook({ rawBody, signature });
    assert.equal(res2.received, true);
    assert.equal(res2.duplicate, true);
  });

  it('Handles subscription.halted / payment.failed: transitions to past_due', async () => {
    const eventId = `evt_halt_${Date.now()}`;
    const payload = {
      id: eventId,
      event: 'subscription.halted',
      payload: {
        subscription: {
          entity: {
            id: 'sub_mock_halt',
            notes: { tenant_id: testTenantId },
          },
        },
      },
    };
    const rawBody = JSON.stringify(payload);
    const signature = defaultPaymentProvider.generateTestSignature(rawBody);

    const res = await handleRazorpayWebhook({ rawBody, signature });
    assert.equal(res.status, 'past_due');

    const { rows: [sub] } = await db.query(
      `SELECT status FROM platform.tenant_subscriptions WHERE tenant_id = $1`,
      [testTenantId]
    );
    assert.equal(sub.status, 'past_due');
  });

  it('Handles subscription.cancelled: sets status to cancelled with timestamp', async () => {
    const eventId = `evt_cancel_${Date.now()}`;
    const payload = {
      id: eventId,
      event: 'subscription.cancelled',
      payload: {
        subscription: {
          entity: {
            id: 'sub_mock_cancel',
            notes: { tenant_id: testTenantId },
          },
        },
      },
    };
    const rawBody = JSON.stringify(payload);
    const signature = defaultPaymentProvider.generateTestSignature(rawBody);

    const res = await handleRazorpayWebhook({ rawBody, signature });
    assert.equal(res.status, 'cancelled');

    const { rows: [sub] } = await db.query(
      `SELECT status, cancelled_at FROM platform.tenant_subscriptions WHERE tenant_id = $1`,
      [testTenantId]
    );
    assert.equal(sub.status, 'cancelled');
    assert.ok(sub.cancelled_at);
  });

  it('Handles subscription.completed: sets status to suspended', async () => {
    const eventId = `evt_completed_${Date.now()}`;
    const payload = {
      id: eventId,
      event: 'subscription.completed',
      payload: {
        subscription: {
          entity: {
            id: 'sub_mock_comp',
            notes: { tenant_id: testTenantId },
          },
        },
      },
    };
    const rawBody = JSON.stringify(payload);
    const signature = defaultPaymentProvider.generateTestSignature(rawBody);

    const res = await handleRazorpayWebhook({ rawBody, signature });
    assert.equal(res.status, 'suspended');

    const { rows: [sub] } = await db.query(
      `SELECT status FROM platform.tenant_subscriptions WHERE tenant_id = $1`,
      [testTenantId]
    );
    assert.equal(sub.status, 'suspended');
  });

  it('Rejects webhook without signature with status 400', async () => {
    const rawBody = JSON.stringify({ event: 'subscription.charged', id: 'evt_no_sig' });
    await assert.rejects(
      () => handleRazorpayWebhook({ rawBody, signature: null }),
      (err) => {
        assert.equal(err.status, 400);
        return true;
      }
    );
  });

  it('Handles unassociated tenant gracefully without throwing', async () => {
    const eventId = `evt_orphan_${Date.now()}`;
    const payload = {
      id: eventId,
      event: 'subscription.charged',
      payload: {
        subscription: {
          entity: {
            id: 'sub_orphan_99999',
            notes: {},
          },
        },
      },
    };
    const rawBody = JSON.stringify(payload);
    const signature = defaultPaymentProvider.generateTestSignature(rawBody);

    const res = await handleRazorpayWebhook({ rawBody, signature });
    assert.equal(res.received, true);
    assert.equal(res.processed, false);
    assert.equal(res.reason, 'TENANT_NOT_FOUND');
  });
});

// ── Suite 6: Plan-Renewal Reminders Engine ───────────────────────────────────
describe('Suite 6: Plan-Renewal Reminders Engine', () => {
  it('Triggers renewal reminder for yearly subscription at 30 days left', async () => {
    // Set subscription to yearly, 30 days remaining
    const periodEnd = new Date(Date.now() + 30 * 86400000);
    await db.query(
      `UPDATE platform.tenant_subscriptions
       SET status = 'active', billing_cycle = 'yearly', current_period_end = $2
       WHERE tenant_id = $1`,
      [testTenantId, periodEnd]
    );

    await checkSubscriptionRenewals();

    // Verify reminder logged in platform.payment_reminders_log
    const { rows: reminders } = await db.query(
      `SELECT * FROM platform.payment_reminders_log
       WHERE tenant_id = $1 AND reminder_type = 'yearly_30'`,
      [testTenantId]
    );
    assert.equal(reminders.length, 1);
    assert.equal(reminders[0].recipient_email, testSuperAdminEmail);
  });

  it('Triggers renewal reminder for monthly subscription at 7 days left', async () => {
    const periodEnd = new Date(Date.now() + 7 * 86400000);
    await db.query(
      `UPDATE platform.tenant_subscriptions
       SET status = 'active', billing_cycle = 'monthly', current_period_end = $2
       WHERE tenant_id = $1`,
      [testTenantId, periodEnd]
    );

    await checkSubscriptionRenewals();

    const { rows: reminders } = await db.query(
      `SELECT * FROM platform.payment_reminders_log
       WHERE tenant_id = $1 AND reminder_type = 'monthly_7'`,
      [testTenantId]
    );
    assert.equal(reminders.length, 1);
  });

  it('Triggers renewal reminder on renewal day (0 days left)', async () => {
    const periodEnd = new Date();
    await db.query(
      `UPDATE platform.tenant_subscriptions
       SET status = 'active', billing_cycle = 'monthly', current_period_end = $2
       WHERE tenant_id = $1`,
      [testTenantId, periodEnd]
    );

    await checkSubscriptionRenewals();

    const { rows: reminders } = await db.query(
      `SELECT * FROM platform.payment_reminders_log
       WHERE tenant_id = $1 AND reminder_type = 'monthly_0'`,
      [testTenantId]
    );
    assert.equal(reminders.length, 1);
  });

  it('Payment reminders log prevents duplicate dispatch on subsequent runs', async () => {
    const countBefore = (await db.query(
      `SELECT COUNT(*) FROM platform.payment_reminders_log WHERE tenant_id = $1`,
      [testTenantId]
    )).rows[0].count;

    // Run scheduler check again
    await checkSubscriptionRenewals();

    const countAfter = (await db.query(
      `SELECT COUNT(*) FROM platform.payment_reminders_log WHERE tenant_id = $1`,
      [testTenantId]
    )).rows[0].count;

    assert.equal(countBefore, countAfter);
  });

  it('Does not trigger reminders on non-trigger days (e.g. 25 days left)', async () => {
    // Set to 25 days remaining
    const periodEnd = new Date(Date.now() + 25 * 86400000);
    await db.query(
      `UPDATE platform.tenant_subscriptions
       SET status = 'active', billing_cycle = 'yearly', current_period_end = $2
       WHERE tenant_id = $1`,
      [testTenantId, periodEnd]
    );

    await checkSubscriptionRenewals();

    const { rows: reminders } = await db.query(
      `SELECT * FROM platform.payment_reminders_log
       WHERE tenant_id = $1 AND reminder_type = 'yearly_25'`,
      [testTenantId]
    );
    assert.equal(reminders.length, 0);
  });
});

// ── Suite 7: End-to-End Test Payment Simulation ──────────────────────────────
describe('Suite 7: End-to-End Test Payment Simulation', () => {
  it('simulateTestPayment successfully advances subscription and generates invoice', async () => {
    const result = await simulateTestPayment({
      tenantId: testTenantId,
      planName: 'growth',
      billingCycle: 'monthly',
      simulateResult: 'success',
    });

    assert.equal(result.success, true);
    assert.equal(result.status, 'active');
    assert.equal(result.plan, 'growth');
    assert.ok(result.invoice);
    assert.match(result.invoice.invoice_number, /^INV-\d{4}-\d{4}$/);

    // Verify database state
    const { rows: [sub] } = await db.query(
      `SELECT ts.status, ts.auto_renew, ts.last_four, p.name AS plan_name
       FROM platform.tenant_subscriptions ts
       JOIN platform.plans p ON p.id = ts.plan_id
       WHERE ts.tenant_id = $1`,
      [testTenantId]
    );
    assert.equal(sub.status, 'active');
    assert.equal(sub.plan_name, 'growth');
    assert.equal(sub.auto_renew, true);
    assert.equal(sub.last_four, '4242');
  });

  it('simulateTestPayment works for yearly billing cycle with 1-year advance', async () => {
    const result = await simulateTestPayment({
      tenantId: testTenantId,
      planName: 'starter',
      billingCycle: 'yearly',
      simulateResult: 'success',
    });

    assert.equal(result.success, true);
    assert.equal(result.billingCycle, 'yearly');
    assert.equal(result.amount, 29990); // 10x monthly
    assert.ok(result.currentPeriodEnd);

    // Current period end should be ~365 days out
    const diffDays = Math.round((new Date(result.currentPeriodEnd) - Date.now()) / 86400000);
    assert.ok(diffDays >= 364 && diffDays <= 366);
  });

  it('simulateTestPayment with simulated failure transitions subscription to past_due', async () => {
    const result = await simulateTestPayment({
      tenantId: testTenantId,
      planName: 'growth',
      billingCycle: 'monthly',
      simulateResult: 'failed',
    });

    assert.equal(result.success, false);
    assert.equal(result.status, 'past_due');

    const { rows: [sub] } = await db.query(
      `SELECT status FROM platform.tenant_subscriptions WHERE tenant_id = $1`,
      [testTenantId]
    );
    assert.equal(sub.status, 'past_due');
  });

  it('Auto-renew flag can be toggled and retrieved', async () => {
    await db.query(
      `UPDATE platform.tenant_subscriptions SET auto_renew = FALSE WHERE tenant_id = $1`,
      [testTenantId]
    );

    const { rows: [subOff] } = await db.query(
      `SELECT auto_renew FROM platform.tenant_subscriptions WHERE tenant_id = $1`,
      [testTenantId]
    );
    assert.equal(subOff.auto_renew, false);

    await db.query(
      `UPDATE platform.tenant_subscriptions SET auto_renew = TRUE WHERE tenant_id = $1`,
      [testTenantId]
    );

    const { rows: [subOn] } = await db.query(
      `SELECT auto_renew FROM platform.tenant_subscriptions WHERE tenant_id = $1`,
      [testTenantId]
    );
    assert.equal(subOn.auto_renew, true);
  });

  it('Zero CVV and Zero Full Card Numbers: security scan of DB tables verifies no leaks', async () => {
    // Assert tenant_subscriptions has no card_number or cvv columns
    const { rows: cols } = await db.query(`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'platform' AND table_name = 'tenant_subscriptions'
    `);
    const colNames = cols.map(c => c.column_name.toLowerCase());
    assert.equal(colNames.includes('card_number'), false);
    assert.equal(colNames.includes('cvv'), false);
    assert.equal(colNames.includes('pan'), false);
    assert.ok(colNames.includes('last_four'));
    assert.ok(colNames.includes('payment_network'));
  });

  it('All standard plans seeded with Section 6.1 pricing ratios (yearly = 10x monthly)', async () => {
    const { rows: plans } = await db.query(`SELECT * FROM platform.plans ORDER BY sort_order ASC`);
    const planMap = Object.fromEntries(plans.map(p => [p.name, p]));

    assert.ok(planMap.starter);
    assert.ok(planMap.growth);
    assert.ok(planMap.business);

    // Starter: 2999/mo, 29990/yr
    assert.equal(Number(planMap.starter.price_monthly), 2999);
    assert.equal(Number(planMap.starter.price_yearly), 29990);
    assert.equal(Number(planMap.starter.price_yearly), Number(planMap.starter.price_monthly) * 10);

    // Growth: 9999/mo, 99990/yr
    assert.equal(Number(planMap.growth.price_monthly), 9999);
    assert.equal(Number(planMap.growth.price_yearly), 99990);
    assert.equal(Number(planMap.growth.price_yearly), Number(planMap.growth.price_monthly) * 10);

    // Business: 24999/mo, 249990/yr
    assert.equal(Number(planMap.business.price_monthly), 24999);
    assert.equal(Number(planMap.business.price_yearly), 249990);
    assert.equal(Number(planMap.business.price_yearly), Number(planMap.business.price_monthly) * 10);
  });
});

