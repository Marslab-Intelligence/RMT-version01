import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { ensureTestDb } from './setupTestDb.js';
import { hashPassword } from '../server/utils/passwordPolicy.js';
import db from '../server/db.js';
import { applyScheduledPlanChanges } from '../server/services/scheduler.js';

test('Plan Change Request & Master Console Approval Flow', async (t) => {
  await ensureTestDb();
  // Setup: create a test tenant and subscription
  const testSlug = `test-plan-tenant-${Date.now()}`;
  let tenantId;
  let starterPlanId;
  let growthPlanId;
  let masterAdminId;

  await t.test('1. Setup test tenant, plans, and master admin', async () => {
    // Get Starter & Growth plans
    const { rows: starterRows } = await db.query(
      `SELECT id FROM platform.plans WHERE name = 'starter'`
    );
    assert.ok(starterRows.length > 0, 'Starter plan exists');
    starterPlanId = starterRows[0].id;

    const { rows: growthRows } = await db.query(
      `SELECT id FROM platform.plans WHERE name = 'growth'`
    );
    assert.ok(growthRows.length > 0, 'Growth plan exists');
    growthPlanId = growthRows[0].id;

    const adminId = randomUUID();
    const { rows: [admin] } = await db.query(
      `INSERT INTO platform.master_admins (email, username, password_hash, full_name, is_active)
       VALUES ($1, $2, $3, 'Plan QA Admin', false) RETURNING id`,
      [`${adminId}@example.invalid`, adminId, await hashPassword(randomUUID())],
    );
    masterAdminId = admin.id;

    // Create test tenant
    const { rows: tenantRows } = await db.query(`
      INSERT INTO marslab_schema.tenants (company_name, slug, deployment_mode, status)
      VALUES ('Plan Test Corp', $1, 'cloud', 'active')
      RETURNING id
    `, [testSlug]);
    tenantId = tenantRows[0].id;

    // Create active subscription on 'starter' plan with current_period_end in the future
    const futurePeriodEnd = new Date(Date.now() + 15 * 86400000); // 15 days in future
    await db.query(`
      INSERT INTO platform.tenant_subscriptions (
        tenant_id, plan_id, billing_cycle, status, current_period_start, current_period_end
      ) VALUES ($1, $2, 'monthly', 'active', CURRENT_TIMESTAMP, $3)
    `, [tenantId, starterPlanId, futurePeriodEnd]);

    // Create usage record
    await db.query(`
      INSERT INTO marslab_schema.tenant_usage (tenant_id, active_renewals, total_users, total_departments)
      VALUES ($1, 10, 2, 1)
      ON CONFLICT (tenant_id) DO NOTHING
    `, [tenantId]);
  });

  let requestId;
  await t.test('2. Tenant requests an upgrade to Growth plan', async () => {
    // Current subscription
    const { rows: subRows } = await db.query(
      `SELECT * FROM platform.tenant_subscriptions WHERE tenant_id = $1`,
      [tenantId]
    );
    const sub = subRows[0];
    assert.equal(sub.plan_id, starterPlanId, 'Initial plan is starter');

    // Create plan change request
    const effectiveDate = sub.current_period_end;
    const { rows: reqRows } = await db.query(`
      INSERT INTO platform.plan_change_requests (
        tenant_id, requested_by_user_id, requested_by_name, requested_by_email,
        request_type, current_plan_id, target_plan_id, billing_cycle,
        status, reason, effective_date
      ) VALUES ($1, 'user-123', 'Test User', 'test@plantest.com', 'upgrade', $2, $3, 'monthly', 'pending', 'Need more renewals capacity', $4)
      RETURNING *
    `, [tenantId, starterPlanId, growthPlanId, effectiveDate]);

    assert.equal(reqRows.length, 1);
    requestId = reqRows[0].id;
    assert.equal(reqRows[0].status, 'pending');
    assert.equal(reqRows[0].request_type, 'upgrade');

    // Link active request on subscription
    await db.query(
      `UPDATE platform.tenant_subscriptions SET active_request_id = $2 WHERE tenant_id = $1`,
      [tenantId, requestId]
    );
  });

  await t.test('3. Master Console queries pending requests and sees the concern', async () => {
    const { rows: requests } = await db.query(`
      SELECT r.*, t.company_name, cp.name AS current_plan_name, tp.name AS target_plan_name
      FROM platform.plan_change_requests r
      JOIN marslab_schema.tenants t ON t.id = r.tenant_id
      JOIN platform.plans cp ON cp.id = r.current_plan_id
      JOIN platform.plans tp ON tp.id = r.target_plan_id
      WHERE r.id = $1
    `, [requestId]);

    assert.equal(requests.length, 1);
    assert.equal(requests[0].company_name, 'Plan Test Corp');
    assert.equal(requests[0].current_plan_name, 'starter');
    assert.equal(requests[0].target_plan_name, 'growth');
    assert.equal(requests[0].status, 'pending');

    const { rows: countRows } = await db.query(
      `SELECT COUNT(*)::int AS pending_count FROM platform.plan_change_requests WHERE status = 'pending'`
    );
    assert.ok(countRows[0].pending_count >= 1, 'Pending count includes this request');
  });

  await t.test('4. Master Person approves the plan change request', async () => {
    // Fetch request
    const { rows: reqRows } = await db.query(
      `SELECT * FROM platform.plan_change_requests WHERE id = $1`,
      [requestId]
    );
    const req = reqRows[0];

    // Approve: set status to 'approved' and schedule plan on tenant_subscriptions
    await db.query(`
      UPDATE platform.plan_change_requests
      SET status = 'approved',
          reviewed_by = $2,
          reviewed_at = CURRENT_TIMESTAMP,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = $1
    `, [requestId, masterAdminId]);

    await db.query(`
      UPDATE platform.tenant_subscriptions
      SET scheduled_plan_id = $2,
          scheduled_billing_cycle = $3,
          downgrade_effective_at = $4,
          updated_at = CURRENT_TIMESTAMP
      WHERE tenant_id = $1
    `, [tenantId, req.target_plan_id, req.billing_cycle, req.effective_date]);

    // Verify subscription is scheduled for end of current plan period, but still on starter plan
    const { rows: updatedSub } = await db.query(
      `SELECT * FROM platform.tenant_subscriptions WHERE tenant_id = $1`,
      [tenantId]
    );
    assert.equal(updatedSub[0].plan_id, starterPlanId, 'Still on starter plan while period is ongoing');
    assert.equal(updatedSub[0].scheduled_plan_id, growthPlanId, 'Growth plan is scheduled');
  });

  await t.test('5. While current plan period is ongoing, scheduler does not prematurely switch plan', async () => {
    const applied = await applyScheduledPlanChanges();
    const { rows: subRows } = await db.query(
      `SELECT * FROM platform.tenant_subscriptions WHERE tenant_id = $1`,
      [tenantId]
    );
    assert.equal(subRows[0].plan_id, starterPlanId, 'Plan has not changed yet because current period has not ended');
  });

  await t.test('6. After the current plan completes (current_period_end passed), the new plan starts automatically', async () => {
    // Simulate current plan completion: set current_period_end and downgrade_effective_at to the past
    const pastDate = new Date(Date.now() - 60000); // 1 minute in past
    await db.query(`
      UPDATE platform.tenant_subscriptions
      SET current_period_end = $2,
          downgrade_effective_at = $2
      WHERE tenant_id = $1
    `, [tenantId, pastDate]);

    // Run scheduler completion engine
    const applied = await applyScheduledPlanChanges();
    assert.ok(applied >= 1, 'Scheduled plan transition was applied');

    // Verify tenant subscription now has Growth plan active!
    const { rows: finalSub } = await db.query(
      `SELECT ts.*, p.name AS plan_name
       FROM platform.tenant_subscriptions ts
       JOIN platform.plans p ON p.id = ts.plan_id
       WHERE ts.tenant_id = $1`,
      [tenantId]
    );
    assert.equal(finalSub[0].plan_name, 'growth', 'New plan (growth) has started!');
    assert.equal(finalSub[0].scheduled_plan_id, null, 'Scheduled plan cleared');
    assert.equal(finalSub[0].status, 'active', 'Subscription is active');
    assert.ok(new Date(finalSub[0].current_period_end) > new Date(), 'New billing period established');

    // Verify plan change request is marked 'applied'
    const { rows: finalReq } = await db.query(
      `SELECT status FROM platform.plan_change_requests WHERE id = $1`,
      [requestId]
    );
    assert.equal(finalReq[0].status, 'applied', 'Request status updated to applied');
  });

  // Cleanup test tenant
  await t.test('7. Cleanup test data', async () => {
    await db.query(`DELETE FROM platform.plan_change_requests WHERE tenant_id = $1`, [tenantId]);
    await db.query(`DELETE FROM platform.subscription_events WHERE tenant_id = $1`, [tenantId]);
    await db.query(`DELETE FROM platform.tenant_subscriptions WHERE tenant_id = $1`, [tenantId]);
    await db.query(`DELETE FROM marslab_schema.tenant_usage WHERE tenant_id = $1`, [tenantId]);
    await db.query(`DELETE FROM marslab_schema.tenants WHERE id = $1`, [tenantId]);
    await db.query('DELETE FROM platform.master_admins WHERE id = $1', [masterAdminId]);
  });
});
