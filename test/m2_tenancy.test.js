import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import express from 'express';
import cookieParser from 'cookie-parser';
import db from '../server/db.js';
import { ensureTestDb, startTestServer } from './setupTestDb.js';
import { runWithTenantContext } from '../server/context/tenantContext.js';
import { bindQuotationLinkTenant, resolveTenant } from '../server/middleware/tenant.js';
import { getNextRenewalId, getNextRenewalIdsBatch } from '../server/utils/idGenerator.js';
import authRouter, { issueSession } from '../server/routes/auth.js';
import renewalsRouter from '../server/routes/renewals.js';
import quotationsRouter from '../server/routes/quotations.js';

let app;
let server;
let baseUrl;

let tenantAlpha;
let tenantBeta;
let userAlpha;
let userBeta;
let tokenAlpha;
let tokenBeta;

let renewalAlphaId;
let renewalBetaId;

before(async () => {
  await ensureTestDb();

  // 1. Provision two test tenants
  const { rows: [tA] } = await db.query(`
    INSERT INTO tenants (slug, company_name, legal_name, country, timezone, currency, id_prefix, status)
    VALUES ('m2-alpha', 'Tenant Alpha Inc', 'Tenant Alpha Legal Inc', 'India', 'Asia/Kolkata', 'INR', 'ALPHA', 'active')
    ON CONFLICT (slug) DO UPDATE SET status = 'active'
    RETURNING id, slug, id_prefix
  `);
  tenantAlpha = tA;

  const { rows: [tB] } = await db.query(`
    INSERT INTO tenants (slug, company_name, legal_name, country, timezone, currency, id_prefix, status)
    VALUES ('m2-beta', 'Tenant Beta Corp', 'Tenant Beta Legal Corp', 'India', 'Asia/Kolkata', 'INR', 'BETA', 'active')
    ON CONFLICT (slug) DO UPDATE SET status = 'active'
    RETURNING id, slug, id_prefix
  `);
  tenantBeta = tB;

  // Initialize tenant counters
  await db.query(`
    INSERT INTO tenant_counters (tenant_id, counter_type, last_val)
    VALUES ($1, 'renewal', 2026000), ($2, 'renewal', 2026000)
    ON CONFLICT (tenant_id, counter_type) DO NOTHING
  `, [tenantAlpha.id, tenantBeta.id]);

  // 2. Create users with IDENTICAL email across both tenants (testing per-tenant unique constraints)
  const passwordHash = await bcrypt.hash('TenantPassword123!', 10);
  const sharedEmail = 'admin@tenantshared.local';

  const { rows: [uA] } = await db.query(`
    INSERT INTO users (tenant_id, username, email, password, full_name, role, is_active)
    VALUES ($1, 'alpha_admin', $2, $3, 'Alpha Admin', 'super_admin', TRUE)
    ON CONFLICT (tenant_id, email) DO UPDATE SET password = $3, is_active = TRUE
    RETURNING id, username, email, role, tenant_id
  `, [tenantAlpha.id, sharedEmail, passwordHash]);
  userAlpha = uA;

  const { rows: [uB] } = await db.query(`
    INSERT INTO users (tenant_id, username, email, password, full_name, role, is_active)
    VALUES ($1, 'beta_admin', $2, $3, 'Beta Admin', 'super_admin', TRUE)
    ON CONFLICT (tenant_id, email) DO UPDATE SET password = $3, is_active = TRUE
    RETURNING id, username, email, role, tenant_id
  `, [tenantBeta.id, sharedEmail, passwordHash]);
  userBeta = uB;

  tokenAlpha = issueSession(userAlpha);
  tokenBeta = issueSession(userBeta);

  // 3. Create test renewals for both tenants
  const { rows: [rA] } = await db.query(`
    INSERT INTO renewals (tenant_id, unique_id, client_name, service, renewal_date, value, owner, client_email, status)
    VALUES ($1, 'ALPHA-2026001', 'Alpha Confidential Client', 'AWS Cloud', '2026-12-01', 150000, 'Alpha Owner', 'alpha@client.local', 'Active')
    ON CONFLICT (tenant_id, unique_id) DO UPDATE SET client_name = EXCLUDED.client_name
    RETURNING id, unique_id
  `, [tenantAlpha.id]);
  renewalAlphaId = rA.id;

  const { rows: [rB] } = await db.query(`
    INSERT INTO renewals (tenant_id, unique_id, client_name, service, renewal_date, value, owner, client_email, status)
    VALUES ($1, 'BETA-2026001', 'Beta Secret Client', 'Azure Platform', '2026-12-15', 300000, 'Beta Owner', 'beta@client.local', 'Active')
    ON CONFLICT (tenant_id, unique_id) DO UPDATE SET client_name = EXCLUDED.client_name
    RETURNING id, unique_id
  `, [tenantBeta.id]);
  renewalBetaId = rB.id;

  // Setup express test app with tenant resolution
  app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.get('/api/quotations/verify-token/:token', bindQuotationLinkTenant);
  app.post('/api/quotations/respond', bindQuotationLinkTenant);
  app.get('/api/quotations/one-click-respond', bindQuotationLinkTenant);
  app.use(resolveTenant);
  app.use('/api/auth', authRouter);
  app.use('/api/renewals', renewalsRouter);
  app.use('/api/quotations', quotationsRouter);

  server = await startTestServer(app);
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) server.close();
  // Cleanup test tenant data
  try {
    if (tenantAlpha?.id) {
      await db.query('DELETE FROM tenants WHERE id = $1', [tenantAlpha.id]);
    }
    if (tenantBeta?.id) {
      await db.query('DELETE FROM tenants WHERE id = $1', [tenantBeta.id]);
    }
  } catch (_) {}
});

// Test 1: PostgreSQL Row-Level Security (RLS) Database-Level Isolation
test('M2-RLS: db.query in Tenant Alpha context returns zero rows belonging to Tenant Beta', async () => {
  await runWithTenantContext({ tenantId: tenantAlpha.id, tenantSlug: tenantAlpha.slug }, async () => {
    const { rows } = await db.query('SELECT id, tenant_id, client_name FROM renewals');
    
    // All rows returned MUST belong to tenantAlpha
    for (const r of rows) {
      assert.equal(r.tenant_id, tenantAlpha.id, 'Row tenant_id must match active tenant Alpha');
      assert.notEqual(r.id, renewalBetaId, 'Tenant Beta renewal must never appear in Tenant Alpha query');
    }

    const hasAlphaRenewal = rows.some(r => r.id === renewalAlphaId);
    assert.equal(hasAlphaRenewal, true, 'Tenant Alpha renewal must be returned');
  });

  await runWithTenantContext({ tenantId: tenantBeta.id, tenantSlug: tenantBeta.slug }, async () => {
    const { rows } = await db.query('SELECT id, tenant_id, client_name FROM renewals');

    for (const r of rows) {
      assert.equal(r.tenant_id, tenantBeta.id, 'Row tenant_id must match active tenant Beta');
      assert.notEqual(r.id, renewalAlphaId, 'Tenant Alpha renewal must never appear in Tenant Beta query');
    }

    const hasBetaRenewal = rows.some(r => r.id === renewalBetaId);
    assert.equal(hasBetaRenewal, true, 'Tenant Beta renewal must be returned');
  });
});

// Test 2: Per-Tenant Unique Constraints (Users & Renewals)
test('M2-Uniqueness: Two tenants can have identical user emails and renewal IDs without collision', async () => {
  // Both userAlpha and userBeta have the identical email 'admin@tenantshared.local'
  assert.equal(userAlpha.email, userBeta.email);
  assert.notEqual(userAlpha.id, userBeta.id);
  assert.notEqual(userAlpha.tenant_id, userBeta.tenant_id);

  // Inserting duplicate email within the SAME tenant must fail
  await assert.rejects(async () => {
    await db.query(`
      INSERT INTO users (tenant_id, username, email, password, full_name, role)
      VALUES ($1, 'duplicate_alpha', $2, 'Pass123!', 'Duplicate User', 'user')
    `, [tenantAlpha.id, userAlpha.email]);
  }, /unique/i);
});

// Test 3: HTTP API Isolation (GET /api/renewals)
test('M2-API: Tenant Alpha cannot see Tenant Beta renewals via HTTP API', async () => {
  const res = await fetch(`${baseUrl}/api/renewals`, {
    headers: {
      Authorization: `Bearer ${tokenAlpha}`,
      'X-Tenant-Slug': 'm2-alpha',
    },
  });

  assert.equal(res.status, 200);
  const data = await res.json();
  const renewals = Array.isArray(data) ? data : (data.data || data.renewals || []);

  assert.ok(renewals.length > 0);
  assert.ok(renewals.some(r => r.id === renewalAlphaId));
  assert.ok(!renewals.some(r => r.id === renewalBetaId), 'Beta renewal must not be visible to Alpha');
});

// Test 4: Cross-Tenant Single-Record Access Blocked
test('M2-API: Tenant Alpha cannot view or mutate Tenant Beta renewal by ID', async () => {
  // GET Beta renewal using Alpha token & tenant header
  const getRes = await fetch(`${baseUrl}/api/renewals/${renewalBetaId}`, {
    headers: {
      Authorization: `Bearer ${tokenAlpha}`,
      'X-Tenant-Slug': 'm2-alpha',
    },
  });
  // Should return 404 or 403 (RLS or scoping prevents finding Beta renewal)
  assert.ok(getRes.status === 404 || getRes.status === 403);

  // PUT Beta renewal using Alpha token & tenant header
  const putRes = await fetch(`${baseUrl}/api/renewals/${renewalBetaId}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${tokenAlpha}`,
      'X-Tenant-Slug': 'm2-alpha',
    },
    body: JSON.stringify({ notes: 'Malicious Alpha tampering' }),
  });
  assert.ok(putRes.status === 404 || putRes.status === 403);
});

// Test 5: Section 3.3 Defense-in-Depth - Cross-Tenant Token Mismatch Rejected (401)
test('M2-Auth: Presenting Tenant Alpha token to Tenant Beta route rejects with 401', async () => {
  const res = await fetch(`${baseUrl}/api/renewals`, {
    headers: {
      Authorization: `Bearer ${tokenAlpha}`, // Token belongs to tenantAlpha
      'X-Tenant-Slug': 'm2-beta',           // Route target is tenantBeta
    },
  });

  assert.equal(res.status, 401);
  const data = await res.json();
  assert.match(data.error, /different tenant/i);
});

// Test 6: Atomic Sequential ID Generation (D-13 & M2 tenant_counters)
test('M2-Counters: getNextRenewalId generates independent sequential IDs per tenant', async () => {
  const nextAlpha1 = await getNextRenewalId(tenantAlpha.id);
  const nextAlpha2 = await getNextRenewalId(tenantAlpha.id);
  const nextBeta1 = await getNextRenewalId(tenantBeta.id);

  assert.equal(nextAlpha1, 'ALPHA-2026001');
  assert.equal(nextAlpha2, 'ALPHA-2026002');
  assert.equal(nextBeta1, 'BETA-2026001');

  // Test batch generation
  const batchAlpha = await getNextRenewalIdsBatch(tenantAlpha.id, 3);
  assert.deepEqual(batchAlpha, ['ALPHA-2026003', 'ALPHA-2026004', 'ALPHA-2026005']);

  // Beta should still be at 2026002 next
  const nextBeta2 = await getNextRenewalId(tenantBeta.id);
  assert.equal(nextBeta2, 'BETA-2026002');
});

// Test 7: MarsLab Default Fallback Backward Compatibility
test('M2-Fallback: Requests without tenant header resolve to marslab tenant transparently', async () => {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'nonexistent@test.com', password: 'WrongPassword' }),
  });

  // Should reach login logic and return 401 (not 404 or 500 missing tenant)
  assert.equal(res.status, 401);
});

test('Public quotation links resolve the issuing tenant on a shared host', async () => {
  const { rows: [department] } = await db.query(
    `INSERT INTO departments (name, slug, tenant_id) VALUES ('Beta Quotation Fixture', 'm2-quote-fixture', $1)
     ON CONFLICT (tenant_id, slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
    [tenantBeta.id]
  );
  const issue = async () => {
    const link = randomBytes(32).toString('hex');
    const { rows: [quotation] } = await db.query(
      `INSERT INTO quotations (tenant_id, quotation_number, client_name, client_email, items, status, response_token, created_by, department_id)
       VALUES ($1, $2, 'Beta Quotation Recipient', 'beta-quote@example.invalid', $3, 'sent', $4, $5, $6)
       RETURNING id, quotation_number`,
      [tenantBeta.id, `BETA-${link.slice(0, 12)}`, JSON.stringify([{ service: 'Fixture Service', quantity: 1, unitPrice: 20 }]),
        link, userBeta.id, department.id]
    );
    return { ...quotation, link };
  };

  const quotation = await issue();
  const verify = await fetch(`${baseUrl}/api/quotations/verify-token/${quotation.link}`);
  assert.equal(verify.status, 200);
  assert.equal((await verify.json()).quote.quotation_number, quotation.quotation_number);

  const missing = await fetch(`${baseUrl}/api/quotations/verify-token/${randomBytes(32).toString('hex')}`);
  assert.equal(missing.status, 404);

  const accept = await fetch(`${baseUrl}/api/quotations/respond`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Tenant-Slug': tenantAlpha.slug },
    body: JSON.stringify({ token: quotation.link, action: 'agree' }),
  });
  assert.equal(accept.status, 200);
  const { rows: [renewal] } = await db.query(
    'SELECT tenant_id FROM renewals WHERE quotation_number = $1',
    [quotation.quotation_number]
  );
  assert.equal(renewal?.tenant_id, tenantBeta.id);

  const oneClick = await issue();
  const reply = await fetch(`${baseUrl}/api/quotations/one-click-respond?token=${oneClick.link}&action=disagree`);
  assert.equal(reply.status, 200);
  const { rows: [updated] } = await db.query('SELECT status FROM quotations WHERE id = $1', [oneClick.id]);
  assert.equal(updated.status, 'disagreed');
});
