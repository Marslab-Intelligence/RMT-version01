import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import express from 'express';
import db from '../server/db.js';
import { ensureTestDb, startTestServer } from './setupTestDb.js';
import { formatDate } from '../server/utils/dateFormat.js';
import adminUsersRouter from '../server/routes/adminUsers.js';
import renewalsRouter from '../server/routes/renewals.js';
import { seed } from '../server/seed.js';
import { createRealtimeTicket, broadcastEvent, startRealtimeSubscriber, stopRealtimeSubscriber } from '../server/services/realtime.js';
import { sendDailyCliqSummary } from '../server/services/scheduler.js';
import { resolveTenant } from '../server/middleware/tenant.js';

let app;
let server;
let baseUrl;
let superAdminToken;
let superAdminUser;
let testDeptId;
let testCatId;
let testTenantId;

before(async () => {
  await ensureTestDb();

  // Fetch or create test department & category under primary tenant
  let { rows: [t] } = await db.query("SELECT id FROM tenants WHERE slug IN ('marslab', 'marslabtech') LIMIT 1");
  if (!t) {
    const { rows: [fallback] } = await db.query("SELECT id FROM tenants WHERE status IN ('active', 'trial') ORDER BY created_at ASC LIMIT 1");
    t = fallback;
  }
  const primaryTenantId = t ? t.id : null;

  let { rows: [dept] } = await db.query("SELECT id, tenant_id FROM departments WHERE name = 'Software Renewals' AND tenant_id = $1 LIMIT 1", [primaryTenantId]);
  if (!dept) {
    const dRes = await db.query("INSERT INTO departments (name, slug, tenant_id) VALUES ('Software Renewals', 'software-renewals', $1) RETURNING id, tenant_id", [primaryTenantId]);
    dept = dRes.rows[0];
  }
  testDeptId = dept.id;
  testTenantId = dept.tenant_id;
  let { rows: [cat] } = await db.query("SELECT id FROM categories WHERE department_id = $1 AND name = 'AWS' LIMIT 1", [testDeptId]);
  if (!cat) {
    const cRes = await db.query("INSERT INTO categories (name, slug, department_id, tenant_id) VALUES ('AWS', 'aws', $1, $2) RETURNING id", [testDeptId, testTenantId]);
    cat = cRes.rows[0];
  }
  testCatId = cat.id;

  // Create super admin for M1 testing
  const passHash = await bcrypt.hash('M1SuperAdminPass123!', 10);
  await db.query(`
    INSERT INTO users (username, email, password, full_name, role, is_active, department_id, category_id, tenant_id)
    VALUES ('m1_super_admin', 'm1_super@test.local', $1, 'M1 Super Admin', 'super_admin', TRUE, $2, $3, $4)
    ON CONFLICT (tenant_id, email) DO UPDATE SET password = $1, is_active = TRUE, department_id = $2, category_id = $3
  `, [passHash, testDeptId, testCatId, testTenantId]);

  const { rows: [sa] } = await db.query("SELECT * FROM users WHERE email = 'm1_super@test.local'");
  superAdminUser = sa;

  superAdminToken = jwt.sign(
    {
      id: sa.id,
      email: sa.email,
      role: 'super_admin',
      departmentId: sa.department_id,
      categoryId: sa.category_id,
      fullName: sa.full_name,
      tenantId: sa.tenant_id,
    },
    process.env.JWT_SECRET,
    { expiresIn: '15m' }
  );

  app = express();
  app.use(express.json());
  app.use(resolveTenant);
  app.use('/api/admin/users', adminUsersRouter);
  app.use('/api/renewals', renewalsRouter);

  server = await startTestServer(app);
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  await startRealtimeSubscriber();
});

after(async () => {
  await stopRealtimeSubscriber();
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  // Cleanup test user
  if (superAdminUser?.id) {
    await db.query('DELETE FROM users WHERE id = $1', [superAdminUser.id]).catch(() => {});
  }
});

// Test 1: D-20 Dates as exact strings 'YYYY-MM-DD' without timezone skew
test('D-20: PostgreSQL DATE (OID 1082) returns exact YYYY-MM-DD string and formatDate does not skew across midnight', async () => {
  const { rows } = await db.query("SELECT '2026-10-15'::DATE as sample_date");
  assert.equal(typeof rows[0].sample_date, 'string', 'DATE column must be parsed as a string, not a Date object');
  assert.equal(rows[0].sample_date, '2026-10-15', 'DATE column string must be exact YYYY-MM-DD');

  // Verify formatDate utility does not shift 2026-10-15 to 2026-10-14
  const formatted = formatDate(rows[0].sample_date);
  assert.equal(formatted, '15/10/2026', 'Formatted date must match 15/10/2026 in Indian locale (en-IN)');
});

// Test 2: D-24 Super Admin Dashboard Unassigned Labels (department_name and category_name joins)
test('D-24: GET /api/admin/users returns department_name and category_name for assigned users', async () => {
  const res = await fetch(`${baseUrl}/api/admin/users`, {
    headers: { Authorization: `Bearer ${superAdminToken}` },
  });
  assert.equal(res.status, 200);
  const users = await res.json();
  assert.ok(Array.isArray(users));

  const target = users.find(u => u.email === 'm1_super@test.local');
  assert.ok(target, 'Test user should be present in admin users list');
  assert.equal(target.department_name, 'Software Renewals', 'department_name must be joined from departments table');
  assert.equal(target.category_name, 'AWS', 'category_name must be joined from categories table');
});

// Test 3: D-21 Idempotent Seeding
test('D-21: server/seed.js runs idempotently without crashing or creating duplicates', async () => {
  // Run once
  await assert.doesNotReject(async () => {
    await seed();
  }, 'First seed call must succeed');

  // Run again immediately
  await assert.doesNotReject(async () => {
    await seed();
  }, 'Second seed call must also succeed idempotently');

  // Verify baseline users count has not duplicated
  const { rows } = await db.query("SELECT COUNT(*) as count FROM users WHERE email IN ('ranjithkumar.v@marslab.work', 'sakthivel.k@marslab.work', 'sameerulrahman.f@marslab.work')");
  assert.equal(parseInt(rows[0].count, 10), 3, 'Must have exactly 3 baseline users');
});

// Test 4: D-18 Multi-instance Concurrency Advisory Locks
test('D-18: PostgreSQL advisory lock blocks concurrent scheduler instances', async () => {
  const client1 = await db.connect();
  const client2 = await db.connect();

  try {
    // Client 1 acquires advisory lock
    const { rows: [res1] } = await client1.query(
      "SELECT pg_try_advisory_lock(hashtext('rmt_test_scheduler_lock')) AS acquired"
    );
    assert.equal(res1.acquired, true, 'First connection must successfully acquire the lock');

    // Client 2 attempts to acquire the same lock concurrently: must fail
    const { rows: [res2] } = await client2.query(
      "SELECT pg_try_advisory_lock(hashtext('rmt_test_scheduler_lock')) AS acquired"
    );
    assert.equal(res2.acquired, false, 'Second connection must fail to acquire the lock concurrently');

    // Client 1 releases the lock
    await client1.query("SELECT pg_advisory_unlock(hashtext('rmt_test_scheduler_lock'))");

    // Client 2 can now acquire the lock
    const { rows: [res3] } = await client2.query(
      "SELECT pg_try_advisory_lock(hashtext('rmt_test_scheduler_lock')) AS acquired"
    );
    assert.equal(res3.acquired, true, 'Second connection acquires the lock once released');

    await client2.query("SELECT pg_advisory_unlock(hashtext('rmt_test_scheduler_lock'))");
  } finally {
    client1.release();
    client2.release();
  }
});

// Test 4b: D-18 processRenewals skips gracefully when another worker holds advisory lock
test('D-18: processRenewals() gracefully skips when advisory lock is held by another worker', async () => {
  const holder = await db.connect();
  try {
    await holder.query("SELECT pg_advisory_lock(hashtext('rmt_renewal_scheduler'))");
    const { processRenewals } = await import('../server/services/scheduler.js');
    await assert.doesNotReject(async () => {
      await processRenewals();
    }, 'processRenewals must not throw or crash when lock is unavailable');
  } finally {
    await holder.query("SELECT pg_advisory_unlock(hashtext('rmt_renewal_scheduler'))").catch(() => {});
    holder.release();
  }
});

// Test 5: D-18 Claim-before-send Duplicate Suppression
test('D-18: reminder_dispatch_log suppresses duplicate reminder claims for same cycle and tier', async () => {
  // Insert a test renewal
  const { rows: [testRenewal] } = await db.query(`
    INSERT INTO renewals (unique_id, client_name, service, renewal_date, value, owner, client_email, status, department_id, category_id, tenant_id)
    VALUES ('TEST-M1-RENEWAL', 'M1 Test Client', 'M1 Test Service', '2026-10-30', 50000, 'Test Owner', 'testclient@example.com', 'Active', $1, $2, $3)
    ON CONFLICT (tenant_id, unique_id) DO UPDATE SET status = 'Active'
    RETURNING id
  `, [testDeptId, testCatId, testTenantId]);

  const cycleKey = '2026-10-30';
  const stepId = 'client_30';

  // First claim attempt: should succeed and return id
  const { rows: claim1 } = await db.query(`
    INSERT INTO reminder_dispatch_log (renewal_id, cycle_key, step_id, channel, tenant_id)
    VALUES ($1, $2, $3, 'email', $4)
    ON CONFLICT (renewal_id, cycle_key, step_id, channel) DO NOTHING
    RETURNING id
  `, [testRenewal.id, cycleKey, stepId, testTenantId]);
  assert.equal(claim1.length, 1, 'First dispatch claim must succeed');

  // Second claim attempt (e.g. concurrent scheduler tick or second node): must do nothing
  const { rows: claim2 } = await db.query(`
    INSERT INTO reminder_dispatch_log (renewal_id, cycle_key, step_id, channel, tenant_id)
    VALUES ($1, $2, $3, 'email', $4)
    ON CONFLICT (renewal_id, cycle_key, step_id, channel) DO NOTHING
    RETURNING id
  `, [testRenewal.id, cycleKey, stepId, testTenantId]);
  assert.equal(claim2.length, 0, 'Second claim attempt must be suppressed by UNIQUE constraint');

  // Clean up test renewal
  await db.query('DELETE FROM renewals WHERE id = $1', [testRenewal.id]);
});

// Test 6: Persistent Daily Summary Status in automation_settings
test('Persistent last_cliq_summary_date in automation_settings prevents duplicate daily summaries', async () => {
  const todayStr = new Date().toISOString().split('T')[0];

  // Force one run of sendDailyCliqSummary
  await sendDailyCliqSummary(true);

  // Check automation_settings contains todayStr
  const { rows } = await db.query("SELECT value FROM automation_settings WHERE key = 'last_cliq_summary_date'");
  assert.ok(rows.length > 0);
  assert.equal(rows[0].value, todayStr, 'Current date must be stored in automation_settings');
});

// Test 7: Realtime SSE One-Time Ticket
test('POST /api/renewals/events/ticket issues a single-use 60s ticket consumed on use', async () => {
  // Request ticket
  const ticketRes = await fetch(`${baseUrl}/api/renewals/events/ticket`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${superAdminToken}` },
  });
  assert.equal(ticketRes.status, 200);
  const { ticket } = await ticketRes.json();
  assert.ok(ticket && ticket.length >= 32, 'Ticket must be a strong random string');

  // First connection with ticket: succeeds
  const sseRes1 = await fetch(`${baseUrl}/api/renewals/events?ticket=${ticket}`);
  assert.equal(sseRes1.status, 200, 'First use of valid ticket must succeed');
  assert.equal(sseRes1.headers.get('content-type'), 'text/event-stream; charset=utf-8');

  // Close response body
  if (sseRes1.body?.cancel) await sseRes1.body.cancel();

  // Second connection with the same ticket: must fail with 401 (single-use)
  const sseRes2 = await fetch(`${baseUrl}/api/renewals/events?ticket=${ticket}`);
  assert.equal(sseRes2.status, 401, 'Reusing the same ticket must be rejected with 401');

  // Bogus ticket: must fail with 401
  const sseRes3 = await fetch(`${baseUrl}/api/renewals/events?ticket=invalid-ticket-value-xyz`);
  assert.equal(sseRes3.status, 401, 'Invalid ticket must be rejected with 401');
});

// Test 8: Realtime broadcastEvent triggers Postgres NOTIFY without error
test('Realtime broadcastEvent executes pg_notify cleanly', async () => {
  await assert.doesNotReject(async () => {
    await broadcastEvent('renewals_updated', {
      id: 99999,
      client_name: 'Test Client',
      service: 'Cloud Hosting',
      department_id: testDeptId,
      category_id: testCatId,
    });
  }, 'broadcastEvent must execute without error');
});
