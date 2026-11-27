import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import db from '../server/db.js';
import { ensureTestDb, startTestServer } from './setupTestDb.js';
import { computeRenewalFinancials } from '../server/utils/financials.js';
import authRouter, { issueSession, issueRefreshToken } from '../server/routes/auth.js';
import adminUsersRouter from '../server/routes/adminUsers.js';
import renewalsRouter from '../server/routes/renewals.js';
import { resolveTenant } from '../server/middleware/tenant.js';

let testApp;
let server;
let baseUrl;

let superAdminToken;
let deptAdminToken;
let superAdminUser;
let deptAdminUser;
let testSoftwareDeptId;
let testHardwareDeptId;
let testAwsCatId;
let testTenantId;

before(async () => {
  await ensureTestDb();

  let { rows: [t] } = await db.query("SELECT id FROM tenants WHERE slug IN ('marslab', 'marslabtech') LIMIT 1");
  if (!t) {
    const { rows: [fallback] } = await db.query("SELECT id FROM tenants WHERE status = 'active' ORDER BY created_at ASC LIMIT 1");
    t = fallback;
  }
  testTenantId = t.id;

  const { rows: [enterprisePlan] } = await db.query("SELECT id FROM platform.plans WHERE name = 'enterprise' LIMIT 1");
  if (enterprisePlan) {
    await db.query(`
      INSERT INTO platform.tenant_subscriptions (tenant_id, plan_id, status, billing_cycle, current_period_start, current_period_end)
      VALUES ($1, $2, 'active', 'yearly', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP + INTERVAL '1 year')
      ON CONFLICT (tenant_id) DO UPDATE SET plan_id = $2, status = 'active'
    `, [testTenantId, enterprisePlan.id]);
  }

  // Fetch or create test departments and categories
  let { rows: [swDept] } = await db.query("SELECT id FROM departments WHERE slug = 'software-renewals' AND tenant_id = $1", [testTenantId]);
  if (!swDept) {
    const res = await db.query("INSERT INTO departments (name, slug, tenant_id) VALUES ('Software Renewals', 'software-renewals', $1) RETURNING id", [testTenantId]);
    swDept = res.rows[0];
  }
  let { rows: [hwDept] } = await db.query("SELECT id FROM departments WHERE slug = 'hardware-renewals' AND tenant_id = $1", [testTenantId]);
  if (!hwDept) {
    const res = await db.query("INSERT INTO departments (name, slug, tenant_id) VALUES ('Hardware Renewals', 'hardware-renewals', $1) RETURNING id", [testTenantId]);
    hwDept = res.rows[0];
  }
  testSoftwareDeptId = swDept.id;
  testHardwareDeptId = hwDept.id;

  let { rows: [awsCat] } = await db.query("SELECT id FROM categories WHERE slug = 'aws' AND department_id = $1", [testSoftwareDeptId]);
  if (!awsCat) {
    const res = await db.query("INSERT INTO categories (name, slug, department_id, tenant_id) VALUES ('AWS', 'aws', $1, $2) RETURNING id", [testSoftwareDeptId, testTenantId]);
    awsCat = res.rows[0];
  }
  testAwsCatId = awsCat.id;

  // Ensure test super_admin user
  const superPasswordHash = await bcrypt.hash('SuperAdminPass123!', 10);
  await db.query(`
    INSERT INTO users (username, email, password, full_name, role, is_active, tenant_id)
    VALUES ('m0_super_admin', 'm0_super@test.local', $1, 'M0 Super Admin', 'super_admin', TRUE, $2)
    ON CONFLICT (tenant_id, email) DO UPDATE SET role = 'super_admin', password = $1, is_active = TRUE
  `, [superPasswordHash, testTenantId]);
  const { rows: [sa] } = await db.query("SELECT * FROM users WHERE email = 'm0_super@test.local' AND tenant_id = $1", [testTenantId]);
  superAdminUser = sa;

  // Ensure test dept_admin user
  const deptAdminPasswordHash = await bcrypt.hash('DeptAdminPass123!', 10);
  await db.query(`
    INSERT INTO users (username, email, password, full_name, role, is_active, department_id, tenant_id)
    VALUES ('m0_dept_admin', 'm0_dept_admin@test.local', $1, 'M0 Dept Admin', 'dept_admin', TRUE, $2, $3)
    ON CONFLICT (tenant_id, email) DO UPDATE SET role = 'dept_admin', password = $1, is_active = TRUE, department_id = $2
  `, [deptAdminPasswordHash, testSoftwareDeptId, testTenantId]);
  const { rows: [da] } = await db.query("SELECT * FROM users WHERE email = 'm0_dept_admin@test.local' AND tenant_id = $1", [testTenantId]);
  deptAdminUser = da;

  // Generate tokens for testing admin routes
  superAdminToken = jwt.sign(
    { id: superAdminUser.id, username: superAdminUser.username, role: 'super_admin', tenantId: superAdminUser.tenant_id },
    process.env.JWT_SECRET || 'test_jwt_secret_must_be_at_least_32_characters_long_for_security',
    { expiresIn: '15m' }
  );
  deptAdminToken = jwt.sign(
    { id: deptAdminUser.id, username: deptAdminUser.username, role: 'dept_admin', departmentId: testSoftwareDeptId, tenantId: deptAdminUser.tenant_id },
    process.env.JWT_SECRET || 'test_jwt_secret_must_be_at_least_32_characters_long_for_security',
    { expiresIn: '15m' }
  );

  testApp = express();
  testApp.use(express.json());
  testApp.use(cookieParser());
  testApp.use(resolveTenant);
  testApp.use('/api/auth', authRouter);
  testApp.use('/api/admin/users', adminUsersRouter);
  testApp.use('/api/renewals', renewalsRouter);

  server = await startTestServer(testApp);
  const port = server.address().port;
  baseUrl = `http://127.0.0.1:${port}`;
});

async function cleanupTestUser(email) {
  const { rows } = await db.query("SELECT id FROM users WHERE email = $1", [email]);
  for (const r of rows) {
    await db.query("UPDATE activity_logs SET user_id = NULL WHERE user_id = $1", [r.id]);
    await db.query("UPDATE renewals SET created_by = NULL WHERE created_by = $1", [r.id]);
    await db.query("UPDATE renewal_history SET performed_by = NULL WHERE performed_by = $1", [r.id]);
    await db.query("DELETE FROM refresh_tokens WHERE user_id = $1", [r.id]);
    await db.query("DELETE FROM users WHERE id = $1", [r.id]);
  }
}

after(async () => {
  if (server) server.close();
  await db.query("DELETE FROM renewal_history WHERE renewal_id IN (SELECT id FROM renewals WHERE unique_id LIKE 'M0-TEST-%')");
  await db.query("DELETE FROM renewals WHERE unique_id LIKE 'M0-TEST-%'");
  const { rows } = await db.query("SELECT id FROM users WHERE email LIKE '%@test.local'");
  for (const r of rows) {
    await db.query("UPDATE activity_logs SET user_id = NULL WHERE user_id = $1", [r.id]);
    await db.query("UPDATE renewals SET created_by = NULL WHERE created_by = $1", [r.id]);
    await db.query("UPDATE renewal_history SET performed_by = NULL WHERE performed_by = $1", [r.id]);
    await db.query("DELETE FROM refresh_tokens WHERE user_id = $1", [r.id]);
    await db.query("DELETE FROM users WHERE id = $1", [r.id]);
  }
});

test('D-01: Demo mode endpoints are deleted and return 404', async () => {
  const resUsers = await fetch(`${baseUrl}/api/auth/demo/users`);
  assert.equal(resUsers.status, 404, 'GET /api/auth/demo/users must return 404');

  const resLogin = await fetch(`${baseUrl}/api/auth/demo/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: superAdminUser.id })
  });
  assert.equal(resLogin.status, 404, 'POST /api/auth/demo/login must return 404');
});

test('D-02: POST /api/admin/users with existing email returns 409 and never overwrites user', async () => {
  // Dept admin attempts to create user with super admin's email to hijack it
  const res = await fetch(`${baseUrl}/api/admin/users`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${deptAdminToken}`
    },
    body: JSON.stringify({
      email: superAdminUser.email,
      full_name: 'Hijacked Super Admin',
      role: 'user',
      category_id: testAwsCatId
    })
  });

  assert.equal(res.status, 409, 'Creating a user with an existing email must return 409 Conflict');

  // Verify super admin role and name were not touched
  const { rows: [saCheck] } = await db.query("SELECT role, full_name FROM users WHERE id = $1", [superAdminUser.id]);
  assert.equal(saCheck.role, 'super_admin', 'Super admin role must remain super_admin');
  assert.equal(saCheck.full_name, 'M0 Super Admin', 'Super admin name must remain unchanged');
});

test('D-03: Admin-created users get an invite token, cannot login with placeholder, and can set password', async () => {
  const newUserEmail = 'invited.user@test.local';
  await cleanupTestUser(newUserEmail);

  // Super admin creates user
  const resCreate = await fetch(`${baseUrl}/api/admin/users`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${superAdminToken}`
    },
    body: JSON.stringify({
      email: newUserEmail,
      full_name: 'Invited User',
      role: 'user',
      department_id: testSoftwareDeptId,
      category_id: testAwsCatId
    })
  });
  assert.equal(resCreate.status, 201, 'User creation must return 201');

  // Check that invitation_token_hash and invitation_expires_at exist in DB
  const { rows: [createdUser] } = await db.query(
    "SELECT id, invitation_token_hash, invitation_expires_at, password FROM users WHERE email = $1",
    [newUserEmail]
  );
  assert.ok(createdUser.invitation_token_hash, 'invitation_token_hash must be generated');
  assert.ok(createdUser.invitation_expires_at, 'invitation_expires_at must be set');

  // Attempt login before setting password (must fail 401)
  const resLoginFail = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: newUserEmail, password: 'AnyPassword123!' })
  });
  assert.equal(resLoginFail.status, 401, 'Login before setting password must fail');

  // Find the raw token from the response or test token verification
  // Test verify-invite and set-password routes
  // We can simulate an invite token: generate raw token, store sha256 hash in DB, then call /set-password
  const rawInviteToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(rawInviteToken).digest('hex');
  await db.query(
    "UPDATE users SET invitation_token_hash = $1, invitation_expires_at = NOW() + INTERVAL '72 hours' WHERE id = $2",
    [tokenHash, createdUser.id]
  );

  // Verify invite
  const resVerify = await fetch(`${baseUrl}/api/auth/verify-invite?token=${rawInviteToken}`);
  assert.equal(resVerify.status, 200, 'verify-invite must return 200 for valid token');
  const verifyData = await resVerify.json();
  assert.equal(verifyData.email, newUserEmail);

  // Set password
  const resSetPass = await fetch(`${baseUrl}/api/auth/set-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      token: rawInviteToken,
      password: 'BrandNewSecurePassword123!'
    })
  });
  assert.equal(resSetPass.status, 200, 'set-password must return 200');

  // Verify token cleared
  const { rows: [userAfterSet] } = await db.query(
    "SELECT invitation_token_hash, invitation_expires_at FROM users WHERE id = $1",
    [createdUser.id]
  );
  assert.equal(userAfterSet.invitation_token_hash, null, 'Token hash must be cleared after password set');

  // Now login with new password must succeed
  const resLoginSuccess = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: newUserEmail, password: 'BrandNewSecurePassword123!' })
  });
  assert.equal(resLoginSuccess.status, 200, 'Login with new password must succeed');
});

test('D-04: Scheduler does NOT overwrite renewal_confirmation', async () => {
  const uniqueId = 'M0-TEST-SCHED-01';
  await db.query("DELETE FROM renewals WHERE unique_id = $1", [uniqueId]);

  // Insert a renewal with renewal_confirmation = 'quote_sent' 45 days in the future
  const futureDate = new Date();
  futureDate.setDate(futureDate.getDate() + 45);
  const futureDateStr = futureDate.toISOString().split('T')[0];

  const { rows: [r] } = await db.query(`
    INSERT INTO renewals (
      unique_id, client_name, service, renewal_date, value, owner, client_email,
      contact_number, invoice_number, status, renewal_confirmation, department_id, category_id, tenant_id
    ) VALUES ($1, 'Sched Test Client', 'AWS', $2, 5000, 'Owner', 'sched.test@example.com', '1234567890', 'INV-001', 'Active', 'quote_sent', $3, $4, $5)
    RETURNING id
  `, [uniqueId, futureDateStr, testSoftwareDeptId, testAwsCatId, testTenantId]);

  // Import scheduler processRenewals function
  const { processRenewals } = await import('../server/services/scheduler.js');
  await processRenewals();

  // Check that renewal_confirmation remains 'quote_sent' (not changed to 'renewed')
  const { rows: [checked] } = await db.query("SELECT renewal_confirmation FROM renewals WHERE id = $1", [r.id]);
  assert.equal(checked.renewal_confirmation, 'quote_sent', 'Scheduler must never overwrite human renewal_confirmation');
});

test('D-05: Client email reminders do NOT CC internal staff', async () => {
  // Inspect scheduler or email sending logic to verify no salesEmails in client reminder CC
  const fs = await import('fs');
  const schedulerCode = fs.readFileSync(new URL('../server/services/scheduler.js', import.meta.url), 'utf8');

  // There should NOT be `cc: salesEmails` in the client reminder send block
  const clientSendBlockRegex = /SECTION 3: AUTOMATED CLIENT EMAIL REMINDERS[\s\S]*?clientReminderEmail[\s\S]*?sendEmail\(\{([\s\S]*?)\}\)/;
  const match = schedulerCode.match(clientSendBlockRegex);
  assert.ok(match, 'Client reminder send block must exist in scheduler');
  const sendEmailArgs = match[1];
  assert.ok(!sendEmailArgs.includes('cc: salesEmails'), 'Client reminder sendEmail must not CC salesEmails');
});

test('D-06: Account lockout triggers after 5 failed login attempts', async () => {
  const lockoutUserEmail = 'lockout.target@test.local';
  const realPassword = 'TargetPassword123!';
  const passHash = await bcrypt.hash(realPassword, 10);
  await db.query(`
    INSERT INTO users (username, email, password, full_name, role, is_active, tenant_id)
    VALUES ('lockout_target', $1, $2, 'Lockout Target', 'user', TRUE, $3)
    ON CONFLICT (tenant_id, email) DO UPDATE SET password = $2, failed_login_attempts = 0, locked_until = NULL, is_active = TRUE
  `, [lockoutUserEmail, passHash, testTenantId]);

  // Send 5 wrong password attempts
  for (let i = 1; i <= 5; i++) {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: lockoutUserEmail, password: 'WrongPassword!' })
    });
    assert.equal(res.status, 401);
  }

  // 6th attempt with CORRECT password must fail due to lockout
  const resLocked = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: lockoutUserEmail, password: realPassword })
  });
  assert.equal(resLocked.status, 401, 'Locked account must be rejected with 401');
  const lockedData = await resLocked.json();
  assert.ok(
    lockedData.error.toLowerCase().includes('locked') || lockedData.error.toLowerCase().includes('too many'),
    `Expected lockout message, got: ${lockedData.error}`
  );

  // Check in DB that locked_until is set
  const { rows: [userRow] } = await db.query("SELECT failed_login_attempts, locked_until FROM users WHERE email = $1", [lockoutUserEmail]);
  assert.ok(userRow.failed_login_attempts >= 5, 'failed_login_attempts must be >= 5');
  assert.ok(userRow.locked_until && new Date(userRow.locked_until) > new Date(), 'locked_until must be in the future');
});

test('D-07: Access token lifetime is 15 minutes, refresh token is <= 30 days', async () => {
  const token = issueSession(superAdminUser);
  const decoded = jwt.decode(token);
  const durationSec = decoded.exp - decoded.iat;
  assert.equal(durationSec, 900, `Access token must expire in 900s (15 min), got ${durationSec}s`);

  const refreshToken = await issueRefreshToken(superAdminUser.id);
  const decodedRefresh = jwt.decode(refreshToken);
  const refreshDurationSec = decodedRefresh.exp - decodedRefresh.iat;
  const maxThirtyDaysSec = 30 * 24 * 60 * 60;
  assert.ok(refreshDurationSec <= maxThirtyDaysSec, `Refresh token must expire in <= 30 days, got ${refreshDurationSec}s`);
});

test('D-10: Server computes total_purchase_cost, total_sales_cost, profit on single renewal creation', async () => {
  const uniqueId = 'M0-TEST-FINANCIALS-01';
  await db.query("DELETE FROM renewals WHERE unique_id = $1", [uniqueId]);

  const res = await fetch(`${baseUrl}/api/renewals`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${superAdminToken}`
    },
    body: JSON.stringify({
      client_name: 'Financials Test Client',
      service: 'AWS',
      renewal_date: '2026-11-01',
      owner: 'Test Owner',
      client_email: 'fin.test@example.com',
      contact_number: '9876543210',
      invoice_number: 'INV-FIN-001',
      reference_id: 'REF-FIN-001',
      quantity: 5,
      purchase_cost: 1000,
      sales_cost: 1300,
      department_id: testSoftwareDeptId,
      category_id: testAwsCatId
    })
  });

  assert.equal(res.status, 201, `Creation should succeed, got ${res.status}`);
  const created = await res.json();

  const { rows: [saved] } = await db.query(
    "SELECT quantity, purchase_cost, total_purchase_cost, sales_cost, total_sales_cost, profit FROM renewals WHERE id = $1",
    [created.id]
  );

  assert.equal(Number(saved.quantity), 5);
  assert.equal(Number(saved.purchase_cost), 1000);
  assert.equal(Number(saved.total_purchase_cost), 5000, 'total_purchase_cost must be 5000 (5 * 1000)');
  assert.equal(Number(saved.sales_cost), 1300);
  assert.equal(Number(saved.total_sales_cost), 6500, 'total_sales_cost must be 6500 (5 * 1300)');
  assert.equal(Number(saved.profit), 1500, 'profit must be 1500 (6500 - 5000)');
});
