import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import express from 'express';
import cookieParser from 'cookie-parser';
import { generate as generateTotp } from 'otplib';
import db from '../server/db.js';
import { ensureTestDb, startTestServer } from './setupTestDb.js';
import { resolveTenant } from '../server/middleware/tenant.js';
import { hashPassword, verifyPassword, validatePasswordStrength } from '../server/utils/passwordPolicy.js';
import { decryptSecret } from '../server/utils/crypto.js';
import { setupMfaForUser } from '../server/services/mfaService.js';
import authRouter, { issueSession, REFRESH_COOKIE_NAME } from '../server/routes/auth.js';
import platformAuthRouter from '../server/platform/platformAuth.js';

let app;
let server;
let baseUrl;

let testTenant;
let testUser;
let testUserPassword = 'InitialValidPassword123!';
let testSuperAdmin;
let superAdminToken;

before(async () => {
  await ensureTestDb();

  // Create isolated test tenant
  const { rows: [t] } = await db.query(`
    INSERT INTO tenants (slug, company_name, legal_name, country, timezone, currency, id_prefix, status)
    VALUES ('m3-security-tenant', 'CyberGuard Corp', 'CyberGuard Corp Inc', 'India', 'Asia/Kolkata', 'INR', 'CYBER', 'active')
    ON CONFLICT (slug) DO UPDATE SET status = 'active'
    RETURNING id, slug, company_name
  `);
  testTenant = t;

  await db.query(`
    INSERT INTO marslab_schema.automation_settings (tenant_id, key, value)
    VALUES ($1, 'mfa_required_roles', 'super_admin,dept_admin,ceo,user')
    ON CONFLICT (tenant_id, key) DO UPDATE SET value = 'super_admin,dept_admin,ceo,user'
  `, [testTenant.id]);

  // Create test user with legacy bcrypt hash to test transparent upgrade
  const legacyBcryptHash = await bcrypt.hash(testUserPassword, 10);
  const { rows: [u] } = await db.query(`
    INSERT INTO users (tenant_id, username, email, password, full_name, role, is_active)
    VALUES ($1, 'cyber_user', 'user@cyberguard.local', $2, 'Cyber User', 'user', TRUE)
    ON CONFLICT (tenant_id, email) DO UPDATE SET password = $2, is_active = TRUE
    RETURNING id, username, email, role, tenant_id, password
  `, [testTenant.id, legacyBcryptHash]);
  testUser = u;

  // Create super admin for admin-assisted recovery tests
  const adminPassHash = await hashPassword('AdminSecurePass123!');
  const { rows: [sa] } = await db.query(`
    INSERT INTO users (tenant_id, username, email, password, full_name, role, is_active)
    VALUES ($1, 'cyber_admin', 'admin@cyberguard.local', $2, 'Cyber Admin', 'super_admin', TRUE)
    ON CONFLICT (tenant_id, email) DO UPDATE SET password = $2, is_active = TRUE
    RETURNING id, username, email, role, tenant_id
  `, [testTenant.id, adminPassHash]);
  testSuperAdmin = sa;
  superAdminToken = issueSession(testSuperAdmin);

  // Initialize express app
  app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use(resolveTenant);
  app.use('/api/auth', authRouter);
  app.use('/api/platform/auth', platformAuthRouter);

  server = await startTestServer(app);
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) server.close();
  try {
    if (testTenant?.id) {
      await db.query('DELETE FROM tenants WHERE id = $1', [testTenant.id]);
    }
  } catch (_) {}
});

test('Master sessions restore after MFA and expire or revoke without granting tenant sessions', async () => {
  const username = randomUUID();
  const email = `${username}@example.invalid`;
  const password = `Master!${randomUUID()}`;
  const { rows: [admin] } = await db.query(
    `INSERT INTO platform.master_admins (email, username, password_hash, full_name)
     VALUES ($1, $2, $3, 'Master Session Fixture') RETURNING id`,
    [email, username, await hashPassword(password)]
  );

  const post = (path, body = {}, cookie) => fetch(`${baseUrl}/api/auth${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: JSON.stringify(body),
  });
  const getWithToken = (path, token) => fetch(`${baseUrl}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });

  try {
    const login = await post('/login', { email, password });
    assert.equal(login.status, 200);
    const challenge = await login.json();
    assert.equal(challenge.stage, 'enroll');
    assert.equal(login.headers.getSetCookie().some(value => value.startsWith(`${REFRESH_COOKIE_NAME}=`)), false);

    const enroll = await post('/mfa/enroll/start', { mfaToken: challenge.mfaToken });
    assert.equal(enroll.status, 200);
    const { manualKey } = await enroll.json();
    const code = await generateTotp({ secret: manualKey.replace(/\s/g, '') });
    const confirm = await post('/mfa/enroll/confirm', { mfaToken: challenge.mfaToken, code });
    assert.equal(confirm.status, 200);
    const cookieHeader = confirm.headers.getSetCookie().find(value => value.startsWith(`${REFRESH_COOKIE_NAME}=`));
    assert.ok(cookieHeader);
    assert.match(cookieHeader, /HttpOnly/i);
    assert.match(cookieHeader, /SameSite=Strict/i);
    const cookie = cookieHeader.split(';')[0];
    const { token: initialToken } = await confirm.json();

    const restored = await post('/refresh', {}, cookie);
    assert.equal(restored.status, 200);
    const { user, token } = await restored.json();
    assert.equal(user.id, admin.id);
    assert.equal(user.role, 'master_admin');
    assert.equal(jwt.decode(token).exp, jwt.decode(initialToken).exp);
    assert.equal((await getWithToken('/api/platform/auth/me', token)).status, 200);

    await db.query("UPDATE platform.master_admins SET ip_allowlist = ARRAY['192.0.2.1'::inet] WHERE id = $1", [admin.id]);
    assert.equal((await post('/refresh', {}, cookie)).status, 403);
    assert.equal((await getWithToken('/api/platform/auth/me', token)).status, 403);
    await db.query('UPDATE platform.master_admins SET ip_allowlist = NULL WHERE id = $1', [admin.id]);

    const { rows: [session] } = await db.query(
      'SELECT id, expires_at FROM platform.master_admin_sessions WHERE admin_id = $1',
      [admin.id]
    );
    await db.query("UPDATE platform.master_admin_sessions SET expires_at = NOW() - INTERVAL '1 minute' WHERE id = $1", [session.id]);
    assert.equal((await post('/refresh', {}, cookie)).status, 401);
    assert.equal((await getWithToken('/api/platform/auth/me', token)).status, 401);
    await db.query('UPDATE platform.master_admin_sessions SET expires_at = $2 WHERE id = $1', [session.id, session.expires_at]);

    assert.equal((await post('/logout', {}, cookie)).status, 200);
    assert.equal((await post('/refresh', {}, cookie)).status, 401);
    assert.equal((await getWithToken('/api/platform/auth/me', token)).status, 401);
    assert.equal((await getWithToken('/api/auth/me', token)).status, 401);
  } finally {
    await db.query('DELETE FROM platform.master_admins WHERE id = $1', [admin.id]);
  }
});

// Test 1: Argon2id Hashing and Seamless Legacy Bcrypt Upgrade (Section 5.1)
test('M3-Argon2id: Hashes with Argon2id and transparently upgrades legacy bcrypt on login', async () => {
  // 1. Plain hash test
  const argonHash = await hashPassword('SecurePassPhrase123!');
  assert.ok(argonHash.startsWith('$argon2id$'), 'Must use Argon2id variant');
  const verifyRes = await verifyPassword(argonHash, 'SecurePassPhrase123!');
  assert.equal(verifyRes.valid, true);
  assert.equal(verifyRes.needsUpgrade, false);

  // 2. Initial user password in DB is legacy bcrypt
  assert.ok(testUser.password.startsWith('$2'), 'Initial password should be bcrypt');

  // 3. User logs in with correct password
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Tenant-Slug': testTenant.slug,
    },
    body: JSON.stringify({
      email: testUser.email,
      password: testUserPassword,
    }),
  });
  assert.equal(res.status, 200);

  // 4. Verify password in DB was upgraded to Argon2id automatically
  const { rows: [updatedUser] } = await db.query('SELECT password FROM users WHERE id = $1', [testUser.id]);
  assert.ok(updatedUser.password.startsWith('$argon2id$'), 'Password must be upgraded to Argon2id after login');
});

// Test 2: Password Policy Strength Validation (Section 5.1 & D-09)
test('M3-PasswordPolicy: Enforces 12-char minimum, dictionary blacklist, and identifier checks', () => {
  const meta = {
    username: 'johndoe',
    email: 'johndoe@example.com',
    fullName: 'John Doe',
    companyName: 'AcmeCorp',
  };

  // Too short (< 12 chars)
  const shortRes = validatePasswordStrength('Short1!', meta);
  assert.equal(shortRes.valid, false);
  assert.match(shortRes.error, /12 characters/i);

  // Common dictionary password
  const commonRes = validatePasswordStrength('password12345', meta);
  assert.equal(commonRes.valid, false);
  assert.match(commonRes.error, /common/i);

  // Contains username
  const userSubRes = validatePasswordStrength('Superjohndoe123!', meta);
  assert.equal(userSubRes.valid, false);
  assert.match(userSubRes.error, /username/i);

  // Contains company name
  const compSubRes = validatePasswordStrength('SecretAcmeCorp99!', meta);
  assert.equal(compSubRes.valid, false);
  assert.match(compSubRes.error, /company name/i);

  // Valid strong password
  const strongRes = validatePasswordStrength('StrongUnhackable2026!', meta);
  assert.equal(strongRes.valid, true);
});

// Test 3: MFA Forced Enrolment, TOTP Verification, and Replay Protection (Section 5.2)
test('M3-MFA: Handles TOTP setup, verification, replay prevention, and backup codes', async () => {
  // 1. Initial login triggers MFA setup
  const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Tenant-Slug': testTenant.slug },
    body: JSON.stringify({ email: testUser.email, password: testUserPassword }),
  });
  assert.equal(loginRes.status, 200);
  const loginData = await loginRes.json();
  assert.equal(loginData.requiresMfa, true);
  assert.ok(loginData.mfaSetup.qrCodeUrl, 'Must return QR code data URL');
  assert.equal(loginData.mfaSetup.backupCodes.length, 10, 'Must provide 10 backup codes');

  // Fetch the TOTP secret stored in DB to generate valid TOTP code
  const { rows: [mfaFactor] } = await db.query(
    'SELECT secret, backup_codes FROM user_mfa_factors WHERE user_id = $1',
    [testUser.id]
  );
  const plainSecret = decryptSecret(mfaFactor.secret);
  const validTotpCode = await generateTotp({ secret: plainSecret });

  // 2. Verify MFA with valid TOTP code via /api/auth/mfa/verify
  const verifyRes = await fetch(`${baseUrl}/api/auth/mfa/verify`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Tenant-Slug': testTenant.slug,
      Authorization: `Bearer ${loginData.token}`,
    },
    body: JSON.stringify({ code: validTotpCode }),
  });
  assert.equal(verifyRes.status, 200);
  const verifyData = await verifyRes.json();
  assert.equal(verifyData.mfaVerified, true);
  assert.ok(verifyData.token);

  // 3. Replay attack prevention: Submitting the SAME TOTP token again must fail
  const replayRes = await fetch(`${baseUrl}/api/auth/mfa/verify`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Tenant-Slug': testTenant.slug,
      Authorization: `Bearer ${loginData.token}`,
    },
    body: JSON.stringify({ code: validTotpCode }),
  });
  assert.equal(replayRes.status, 401);
  const replayData = await replayRes.json();
  assert.match(replayData.error, /already been used/i);

  // 4. Verify login using a single-use backup code
  const testBackupCode = loginData.mfaSetup.backupCodes[0];
  const backupLoginRes = await fetch(`${baseUrl}/api/auth/mfa/verify`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Tenant-Slug': testTenant.slug,
      Authorization: `Bearer ${loginData.token}`,
    },
    body: JSON.stringify({ code: testBackupCode }),
  });
  assert.equal(backupLoginRes.status, 200);

  // 5. Consuming the same backup code again must fail (single-use)
  const backupReuseRes = await fetch(`${baseUrl}/api/auth/mfa/verify`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Tenant-Slug': testTenant.slug,
      Authorization: `Bearer ${loginData.token}`,
    },
    body: JSON.stringify({ code: testBackupCode }),
  });
  assert.equal(backupReuseRes.status, 401);
});

// Test 4: Exponential Account Lockout (Section 5.3 & D-06)
test('M3-Lockout: Locks account after 5 consecutive failed login attempts', async () => {
  const lockoutEmail = 'lockout.target@cyberguard.local';
  const passHash = await hashPassword('CorrectPass123!');
  await db.query(`
    INSERT INTO users (tenant_id, username, email, password, full_name, role, is_active)
    VALUES ($1, 'lockout_user', $2, $3, 'Lockout User', 'user', TRUE)
    ON CONFLICT (tenant_id, email) DO UPDATE SET password = $3, failed_login_attempts = 0, locked_until = NULL
  `, [testTenant.id, lockoutEmail, passHash]);

  // Send 5 wrong attempts
  for (let i = 1; i <= 5; i++) {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Tenant-Slug': testTenant.slug },
      body: JSON.stringify({ email: lockoutEmail, password: 'WrongPassword!' }),
    });
    assert.equal(res.status, 401);
  }

  // 6th attempt must be rejected with locked message
  const lockedRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Tenant-Slug': testTenant.slug },
    body: JSON.stringify({ email: lockoutEmail, password: 'CorrectPass123!' }),
  });
  assert.equal(lockedRes.status, 401);
  const data = await lockedRes.json();
  assert.match(data.error, /temporarily locked/i);
});

// Test 5: Active Sessions Management & Device Revocation (Section 5.3)
test('M3-Sessions: Tracks active sessions and allows remote device revocation', async () => {
  const userToken = issueSession(testUser);

  // List sessions
  const sessionsRes = await fetch(`${baseUrl}/api/auth/sessions`, {
    headers: {
      Authorization: `Bearer ${userToken}`,
      'X-Tenant-Slug': testTenant.slug,
    },
  });
  assert.equal(sessionsRes.status, 200);
  const sessionsData = await sessionsRes.json();
  assert.ok(Array.isArray(sessionsData.sessions));

  // Revoke others endpoint
  const revokeOthersRes = await fetch(`${baseUrl}/api/auth/sessions/revoke-others`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${userToken}`,
      'X-Tenant-Slug': testTenant.slug,
    },
  });
  assert.equal(revokeOthersRes.status, 200);
  const revokeData = await revokeOthersRes.json();
  assert.match(revokeData.message, /revoked/i);
});

// Test 6: Recovery Flows - Forgot Password & Admin-Assisted Recovery (Section 5.4)
test('M3-Recovery: Super admin triggers 10-minute recovery link and resets MFA', async () => {
  // Admin-assisted recovery
  const assistRes = await fetch(`${baseUrl}/api/auth/recovery/admin-assist`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${superAdminToken}`,
      'X-Tenant-Slug': testTenant.slug,
    },
    body: JSON.stringify({ targetUserId: testUser.id }),
  });
  assert.equal(assistRes.status, 200);

  // Verify recovery token exists in password_reset_tokens
  const { rows: tokens } = await db.query(
    'SELECT id, expires_at FROM password_reset_tokens WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1',
    [testUser.id]
  );
  assert.equal(tokens.length, 1);
  assert.ok(new Date(tokens[0].expires_at) > new Date());

  // Verify MFA factor was deleted so a fresh secret will be created on recovery
  const { rows: factors } = await db.query(
    'SELECT id FROM user_mfa_factors WHERE user_id = $1',
    [testUser.id]
  );
  assert.equal(factors.length, 0);
});

// Test 7: Step-Up Authentication and Audit Logging (Section 5.5)
test('M3-StepUp: Generates 5-minute elevated token and records audit log', async () => {
  // Setup fresh MFA factor for user
  const setup = await setupMfaForUser(testUser.id, testUser.email, testTenant.company_name);
  const totpCode = await generateTotp({ secret: setup.secret });

  // Verify factor to mark enrolled
  await fetch(`${baseUrl}/api/auth/mfa/verify`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Tenant-Slug': testTenant.slug,
      Authorization: `Bearer ${issueSession(testUser)}`,
    },
    body: JSON.stringify({ code: totpCode }),
  });

  // Request step-up token using an unused backup code
  const stepUpRes = await fetch(`${baseUrl}/api/auth/step-up`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Tenant-Slug': testTenant.slug,
      Authorization: `Bearer ${issueSession(testUser)}`,
    },
    body: JSON.stringify({ code: setup.backupCodes[0] }),
  });
  assert.equal(stepUpRes.status, 200);
  const stepUpData = await stepUpRes.json();
  assert.ok(stepUpData.stepUpToken);

  // Verify audit log entry exists in audit_logs table
  const { rows: auditEntries } = await db.query(
    'SELECT action, actor_id FROM audit_logs WHERE tenant_id = $1 AND action = $2',
    [testTenant.id, 'auth.step_up_elevated']
  );
  assert.ok(auditEntries.length > 0);
  assert.equal(auditEntries[0].actor_id, testUser.id);
});
