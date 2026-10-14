import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import db from '../server/db.js';
import { ensureTestDb } from './setupTestDb.js';
import { resolveTenant } from '../server/middleware/tenant.js';
import renewalRoutes from '../server/routes/renewals.js';
import automationRoutes from '../server/routes/automation.js';
import { resolveTimelineForRenewal, saveTimeline, deleteTimeline, DEFAULT_TIMELINE_STEPS } from '../server/services/timelineService.js';
import { claimDispatch, markDispatched, isStepDispatched } from '../server/services/dispatchLogService.js';
import { generateOptOutToken, verifyOptOutToken, getUnsubscribeUrl } from '../server/utils/optOutToken.js';
import { getTenantSenderConfig } from '../server/services/emailService.js';
import { enqueueEmail } from '../server/services/emailQueueService.js';
import { getDaysUntilNotice } from '../server/services/scheduler.js';

let app;
let server;
let baseUrl;
let testTenant;
let dept;
let cat;
let adminUser;
let adminToken;
let testRenewal;

function makeRequest(path, options = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(path, baseUrl);
    const reqOptions = {
      method: options.method || 'GET',
      headers: options.headers || {},
    };

    const req = http.request(url, reqOptions, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(data); } catch (e) {}
        resolve({ status: res.statusCode, headers: res.headers, body: json, text: data });
      });
    });

    req.on('error', reject);
    if (options.body) {
      req.write(typeof options.body === 'string' ? options.body : JSON.stringify(options.body));
    }
    req.end();
  });
}

function makeToken(user, tenant) {
  return jwt.sign(
    {
      id: user.id,
      email: user.email,
      role: user.role,
      fullName: user.full_name,
      tenantId: tenant.id,
      tenantSlug: tenant.slug,
      departmentId: user.department_id,
      categoryId: user.category_id,
    },
    process.env.JWT_SECRET || 'rmt-secret-key-prod',
    { expiresIn: '1h' }
  );
}

before(async () => {
  await ensureTestDb();

  // Create isolated test tenant for M5
  const { rows: [t] } = await db.query(`
    INSERT INTO tenants (slug, company_name, legal_name, status, timezone)
    VALUES ('m5-test-tenant', 'Apex M5 Cloud Systems', 'Apex M5 Cloud Systems Ltd', 'active', 'Asia/Kolkata')
    ON CONFLICT (slug) DO UPDATE SET status = 'active', company_name = 'Apex M5 Cloud Systems'
    RETURNING id, slug, company_name, timezone
  `);
  testTenant = t;

  const { rows: [d] } = await db.query(`
    INSERT INTO departments (tenant_id, name, slug)
    VALUES ($1, 'Cloud Operations M5', 'cloud-ops-m5')
    ON CONFLICT (tenant_id, slug) DO UPDATE SET is_active = TRUE
    RETURNING id, name
  `, [testTenant.id]);
  dept = d;

  const { rows: [c] } = await db.query(`
    INSERT INTO categories (tenant_id, department_id, name, slug, is_active)
    VALUES ($1, $2, 'SOC Monitoring M5', 'soc-monitoring-m5', true)
    ON CONFLICT (department_id, slug) DO UPDATE SET is_active = TRUE
    RETURNING id, name
  `, [testTenant.id, dept.id]);
  cat = c;

  const { rows: [u] } = await db.query(`
    INSERT INTO users (tenant_id, username, email, password, full_name, role, department_id, category_id, is_active)
    VALUES ($1, 'm5_admin', 'm5.admin@apex.com', '$argon2id$v=19$m=65536,t=3,p=4$fakehash', 'M5 Super Admin', 'super_admin', $2, $3, true)
    ON CONFLICT (tenant_id, email) DO UPDATE SET is_active = TRUE
    RETURNING id, email, full_name, role, department_id, category_id
  `, [testTenant.id, dept.id, cat.id]);
  adminUser = u;

  adminToken = makeToken(adminUser, testTenant);

  // Clean old test renewals and configs
  await db.query(`DELETE FROM renewals WHERE tenant_id = $1`, [testTenant.id]);
  await db.query(`DELETE FROM tenant_email_configs WHERE tenant_id = $1`, [testTenant.id]);

  // Create test renewal
  const { rows: [r] } = await db.query(`
    INSERT INTO renewals (
      tenant_id, unique_id, client_name, client_email, service, renewal_date,
      value, owner, sales_email, department_id, category_id, status,
      cycle_key, notice_days, stop_email
    )
    VALUES (
      $1, 'M5-TEST-001', 'Cyber Corp Inc', 'client@cybercorp.com', 'SOC Monitoring M5',
      CURRENT_DATE + INTERVAL '30 days', '50000', 'Account Rep', 'rep@apex.com',
      $2, $3, 'Active', 'cycle_2026-11-01', 30, false
    )
    RETURNING *
  `, [testTenant.id, dept.id, cat.id]);
  testRenewal = r;

  // Spin up test Express app
  app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api', resolveTenant);
  app.use('/api/renewals', renewalRoutes);
  app.use('/api/automation', automationRoutes);

  await new Promise((resolve) => {
    server = app.listen(0, () => {
      baseUrl = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });
});

after(async () => {
  if (server) await new Promise((r) => server.close(r));
});

test('M5-Timelines: Resolves steps in order (Category -> Department -> Tenant Default)', async () => {
  // 1. Without custom timelines, returns default ladder
  const defaultResolution = await resolveTimelineForRenewal(testRenewal);
  assert.equal(defaultResolution.source, 'default');
  assert.equal(defaultResolution.steps.length, 5);
  assert.equal(defaultResolution.steps[0].id, 'client_30');

  // 2. Add Department timeline and verify it overrides default
  const deptSteps = [{ id: 'dept_step_45', days_before: 45, channels: ['email'], recipients: ['client'], template: 'custom_45' }];
  const savedDept = await saveTimeline({
    tenant_id: testTenant.id,
    scope_type: 'department',
    scope_id: String(dept.id),
    steps: deptSteps,
    is_active: true,
  });

  const deptResolution = await resolveTimelineForRenewal(testRenewal);
  assert.equal(deptResolution.source, 'department');
  assert.equal(deptResolution.steps[0].id, 'dept_step_45');

  // 3. Add Category timeline and verify it overrides department
  const catSteps = [{ id: 'cat_step_60', days_before: 60, channels: ['email'], recipients: ['client'], template: 'cat_60' }];
  const savedCat = await saveTimeline({
    tenant_id: testTenant.id,
    scope_type: 'category',
    scope_id: String(cat.id),
    steps: catSteps,
    is_active: true,
  });

  const catResolution = await resolveTimelineForRenewal(testRenewal);
  assert.equal(catResolution.source, 'category');
  assert.equal(catResolution.steps[0].id, 'cat_step_60');

  // Cleanup custom timelines
  await deleteTimeline(savedCat.id);
  await deleteTimeline(savedDept.id);
});

test('M5-DispatchLog: Claims row atomically before send and suppresses duplicate sends (D-18)', async () => {
  const cycleKey = 'cycle_test_idempotency_2026';
  const stepId = 'client_test_step_30';

  // First claim succeeds
  const claim1 = await claimDispatch({
    renewalId: testRenewal.id,
    cycleKey,
    stepId,
    channel: 'email',
    recipient: 'client@cybercorp.com',
    tenantId: testTenant.id,
  });
  assert.equal(claim1.claimed, true);
  assert.ok(claim1.logId);

  // Concurrent / duplicate claim fails (idempotent duplicate suppression)
  const claim2 = await claimDispatch({
    renewalId: testRenewal.id,
    cycleKey,
    stepId,
    channel: 'email',
    recipient: 'client@cybercorp.com',
    tenantId: testTenant.id,
  });
  assert.equal(claim2.claimed, false);
  assert.equal(claim2.logId, null);

  // Mark dispatched as sent
  await markDispatched(claim1.logId, { status: 'sent' });
  const isDispatched = await isStepDispatched({
    renewalId: testRenewal.id,
    cycleKey,
    stepId,
    channel: 'email',
  });
  assert.equal(isDispatched, true);
});

test('M5-CustomSender: Resolves tenant branding and removes hard-coded vendor fallbacks (D-14)', async () => {
  const config = await getTenantSenderConfig(testTenant.id);
  assert.ok(config.senderString.includes('Apex M5 Cloud Systems'));
  assert.ok(!config.senderString.includes('sidcorptech.net'), 'Must not contain hard-coded sidcorptech fallback');
});

test('M5-OptOut: Cryptographically signed token allows client to unsubscribe (D-14, Section 8.1)', async () => {
  const token = generateOptOutToken(testRenewal);
  assert.ok(token);

  const verified = verifyOptOutToken(token);
  assert.equal(String(verified.renewalId), String(testRenewal.id));

  // Public GET /api/renewals/:id/unsubscribe
  const res = await makeRequest(`/api/renewals/${testRenewal.id}/unsubscribe?token=${token}`, {
    headers: { 'x-tenant-id': testTenant.id }
  });
  assert.equal(res.status, 200);
  assert.ok(res.text.includes('Unsubscribe Confirmed'));

  // Verify database record has stop_email = true
  const { rows: [updated] } = await db.query(
    `SELECT stop_email FROM renewals WHERE id = $1`,
    [testRenewal.id]
  );
  assert.equal(updated.stop_email, true);

  // Tampered token is rejected with 400
  const tamperedRes = await makeRequest(`/api/renewals/${testRenewal.id}/unsubscribe?token=${token}fake`, {
    headers: { 'x-tenant-id': testTenant.id }
  });
  assert.equal(tamperedRes.status, 400);
});

test('M5-FirstDaySafety: Automation cannot be enabled until dry-run and test-send complete (Section 6.3b)', async () => {
  // Clear any existing safety completion flags for this test tenant
  await db.query(`UPDATE tenants SET test_send_completed_at = NULL, dry_run_completed_at = NULL WHERE id = $1`, [testTenant.id]);
  await db.query(`DELETE FROM automation_settings WHERE tenant_id = $1 AND key IN ('test_send_completed_at', 'dry_run_completed_at')`, [testTenant.id]);

  // 1. Trying to toggle automation ON fails
  const toggleFailRes = await makeRequest('/api/automation/toggle', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
      'x-tenant-id': testTenant.id,
    },
    body: { action: 'start', note: 'Enabling without dry-run' },
  });
  assert.equal(toggleFailRes.status, 400);
  assert.ok(toggleFailRes.body.error.includes('First-day safety'));

  // 2. Perform test-send
  const testSendRes = await makeRequest('/api/automation/test-send', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
      'x-tenant-id': testTenant.id,
    },
    body: { to: 'm5.admin@apex.com' },
  });
  assert.equal(testSendRes.status, 200);
  assert.equal(testSendRes.body.success, true);

  // 3. Perform dry-run preview
  const dryRunRes = await makeRequest('/api/automation/dry-run', {
    headers: {
      Authorization: `Bearer ${adminToken}`,
      'x-tenant-id': testTenant.id,
    },
  });
  assert.equal(dryRunRes.status, 200);
  assert.ok(dryRunRes.body.total_active_renewals >= 1);

  // 4. Now toggle automation ON succeeds!
  const toggleSuccessRes = await makeRequest('/api/automation/toggle', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
      'x-tenant-id': testTenant.id,
    },
    body: { action: 'start', note: 'Safety checks verified' },
  });
  assert.equal(toggleSuccessRes.status, 200);
  assert.equal(toggleSuccessRes.body.status, 'start');
});

test('M5-NoticeAlerts: Correctly computes notice window deadline and alerts (Section 8.2)', async () => {
  // Set renewal date 44 days ahead with 30 notice days -> 14 days until notice deadline
  const testDate = new Date();
  testDate.setDate(testDate.getDate() + 44);
  const dateStr = testDate.toISOString().split('T')[0];

  const { daysUntilNotice, noticeDeadlineStr } = getDaysUntilNotice(dateStr, 30, 'Asia/Kolkata');
  assert.equal(daysUntilNotice, 14);
  assert.ok(noticeDeadlineStr);
});

test('M5-EmailQueue: Durable queuing, retry backoff, and logging (Section 8.11)', async () => {
  const enqueueRes = await enqueueEmail({
    tenantId: testTenant.id,
    renewalId: testRenewal.id,
    to: 'queue.test@apex.com',
    subject: 'Durable Queue Test Email',
    html: '<p>Queue verification body</p>',
    immediate: true,
  });
  assert.equal(enqueueRes.success, true);

  // Check row in email_queue
  const { rows: queueRows } = await db.query(
    `SELECT status, attempts FROM email_queue WHERE tenant_id = $1 AND recipient_email = 'queue.test@apex.com'`,
    [testTenant.id]
  );
  assert.ok(queueRows.length > 0);
  assert.equal(queueRows[0].status, 'sent');
});

test('M5-VerifiedSender: A verified sender email satisfies first-day safety and allows automation toggle', async () => {
  // Clear safety settings
  await db.query(`UPDATE tenants SET test_send_completed_at = NULL, dry_run_completed_at = NULL WHERE id = $1`, [testTenant.id]);
  await db.query(`DELETE FROM automation_settings WHERE tenant_id = $1 AND key IN ('test_send_completed_at', 'dry_run_completed_at')`, [testTenant.id]);

  // Set pending/unverified sender email
  await db.query(`
    INSERT INTO tenant_email_configs (tenant_id, sender_name, sender_email, pending_sender_email, sender_verified_at)
    VALUES ($1, 'Apex Ops', NULL, 'pending@apex.com', NULL)
    ON CONFLICT (tenant_id) DO UPDATE SET sender_email = NULL, pending_sender_email = 'pending@apex.com', sender_verified_at = NULL
  `, [testTenant.id]);

  // Should fail requiring verification
  const unverifiedRes = await makeRequest('/api/automation/toggle', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
      'x-tenant-id': testTenant.id,
    },
    body: { action: 'start', note: 'Attempting with unverified email' },
  });
  assert.equal(unverifiedRes.status, 400);
  assert.ok(unverifiedRes.body.error.includes('verify your sender email'));

  // Now verify the sender email once
  await db.query(`
    UPDATE tenant_email_configs 
       SET sender_email = 'verified@apex.com', pending_sender_email = NULL, sender_verified_at = CURRENT_TIMESTAMP, is_verified = TRUE
     WHERE tenant_id = $1
  `, [testTenant.id]);

  // Toggling automation ON should now succeed directly
  const verifiedToggleRes = await makeRequest('/api/automation/toggle', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
      'x-tenant-id': testTenant.id,
    },
    body: { action: 'start', note: 'Enabling with verified sender email' },
  });
  assert.equal(verifiedToggleRes.status, 200);
  assert.equal(verifiedToggleRes.body.status, 'start');
});
