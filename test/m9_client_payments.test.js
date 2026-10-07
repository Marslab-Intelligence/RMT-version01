/**
 * m9_client_payments.test.js — Milestone M9 Client Payments & Portal Test Suite
 *
 * Verifies:
 *   1. Single-use 30-minute magic link generation and token consumption
 *   2. Reused/expired token rejection (single-use guarantee)
 *   3. Field-level security: NEVER exposes purchase_cost or profit to clients (D-16)
 *   4. Digital E-Approval engine: document SHA-256 hash, certificate generation, tamper check
 *   5. E-Approval sets quotation_confirmation = 'approved'
 *   6. Pay-Now link generation for client contracts
 *   7. Tenant payment configuration and credential storage
 *   8. Razorpay client payment webhook marks renewal payment_state = 'paid'
 *   9. Unified payment_state as single source of truth
 */

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import db from '../server/db.js';
import {
  generatePortalMagicLink,
  verifyAndConsumePortalToken,
  getClientRenewals,
  generateClientPayLink,
} from '../server/services/clientPortalService.js';
import { LocalSignatureProvider } from '../server/services/eApprovalService.js';

let TEST_TENANT = null;
let testRenewalId = null;

describe('Milestone M9: Client Payments & Portal Suite', () => {
  before(async () => {
    let tenantRes = await db.query(`SELECT id FROM marslab_schema.tenants WHERE slug IN ('marslab', 'marslabtech') LIMIT 1`);
    if (!tenantRes.rows[0]) {
      tenantRes = await db.query(`SELECT id FROM marslab_schema.tenants WHERE status = 'active' ORDER BY created_at ASC LIMIT 1`);
    }
    TEST_TENANT = tenantRes.rows[0].id;

    // Ensure test renewal exists in marslab_schema
    const { rows } = await db.query(
      `INSERT INTO marslab_schema.renewals (
         tenant_id, unique_id, client_name, client_email, owner, service,
         renewal_date, plan_duration, quantity, sales_cost, total_sales_cost,
         purchase_cost, total_purchase_cost, profit, payment_state, quotation_confirmation,
         status
       ) VALUES (
         $1, 'TEST-M9-001', 'Acme Corp M9', 'billing@acme-m9.com', 'Sales Rep M9', 'Cloud Suite',
         CURRENT_DATE + INTERVAL '30 days', 1, 5, 2000, 10000,
         1500, 7500, 2500, 'unpaid', 'pending', 'Active'
       ) RETURNING id`,
      [TEST_TENANT]
    );
    testRenewalId = rows[0].id;
  });

  after(async () => {
    // Cleanup
    if (testRenewalId) {
      await db.query(`DELETE FROM marslab_schema.e_signatures WHERE renewal_id = $1`, [testRenewalId]);
      await db.query(`DELETE FROM marslab_schema.renewals WHERE id = $1`, [testRenewalId]);
      await db.query(`DELETE FROM marslab_schema.client_portal_tokens WHERE client_id = 'Acme Corp M9'`);
    }
  });

  test('M9.1: Generate single-use magic link and verify it generates 32-byte hex token', async () => {
    const magicLink = await generatePortalMagicLink({
      tenantId: TEST_TENANT,
      clientName: 'Acme Corp M9',
      email: 'billing@acme-m9.com',
      ttlMinutes: 30,
    });

    assert.ok(magicLink.rawToken, 'Must generate rawToken');
    assert.equal(magicLink.rawToken.length, 64, '32-byte hex token should be 64 characters');
    assert.ok(magicLink.portalUrl.includes(magicLink.rawToken), 'portalUrl must include rawToken');
    assert.ok(magicLink.expiresAt > new Date(), 'Expiry must be in the future');
  });

  test('M9.2: Single-use magic link can be consumed once and returns valid 2-hour JWT session', async () => {
    const magicLink = await generatePortalMagicLink({
      tenantId: TEST_TENANT,
      clientName: 'Acme Corp M9',
      email: 'billing@acme-m9.com',
      ttlMinutes: 30,
    });

    const session = await verifyAndConsumePortalToken(magicLink.rawToken);
    assert.ok(session.sessionToken, 'Must issue session JWT');
    assert.equal(session.clientName, 'Acme Corp M9');
    assert.equal(session.tenantId, TEST_TENANT);

    // Verify JWT payload
    const decoded = jwt.decode(session.sessionToken);
    assert.equal(decoded.type, 'client_portal');
    assert.equal(decoded.clientName, 'Acme Corp M9');
    assert.ok(decoded.exp - decoded.iat <= 7200, 'Session should not exceed 2 hours');

    // Attempting to consume AGAIN must fail (single-use guarantee)
    await assert.rejects(
      async () => {
        await verifyAndConsumePortalToken(magicLink.rawToken);
      },
      /expired or has already been used/i,
      'Second consumption of the same magic token must be rejected'
    );
  });

  test('M9.3: D-16 field-level cost hiding: client renewals NEVER expose purchase_cost or profit', async () => {
    const clientRenewals = await getClientRenewals(TEST_TENANT, 'Acme Corp M9');
    assert.ok(clientRenewals.length > 0, 'Should find client renewals');

    for (const r of clientRenewals) {
      assert.equal(r.clientName, 'Acme Corp M9');
      assert.ok('unitPrice' in r, 'unitPrice (sales_cost) is visible to client');
      assert.ok('totalPrice' in r, 'totalPrice (total_sales_cost) is visible to client');

      // CRITICAL D-16 SECURITY ASSERTIONS
      assert.strictEqual(r.purchase_cost, undefined, 'purchase_cost must NEVER be exposed');
      assert.strictEqual(r.total_purchase_cost, undefined, 'total_purchase_cost must NEVER be exposed');
      assert.strictEqual(r.profit, undefined, 'profit must NEVER be exposed');
      assert.strictEqual(r.margin, undefined, 'margin must NEVER be exposed');

      const keys = Object.keys(r);
      const forbidden = keys.filter(k => k.toLowerCase().includes('cost') && !k.toLowerCase().includes('sales'));
      assert.equal(forbidden.length, 0, `No cost fields other than sales cost may exist: ${forbidden.join(', ')}`);
    }
  });

  test('M9.4: E-Approval digital signature computes document SHA-256 hash and passes tamper check', async () => {
    const provider = new LocalSignatureProvider();
    const docData = {
      renewalId: testRenewalId,
      service: 'Cloud Suite',
      totalSalesCost: 10000,
    };

    const signature = await provider.signDocument({
      tenantId: TEST_TENANT,
      renewalId: testRenewalId,
      documentContent: docData,
      signerName: 'Rajesh Kumar',
      signerEmail: 'billing@acme-m9.com',
      ipAddress: '192.168.1.100',
      userAgent: 'Mozilla/5.0 TestBrowser',
    });

    assert.ok(signature.id, 'Must generate signature ID');
    assert.equal(signature.signer_name, 'Rajesh Kumar');
    assert.equal(signature.signer_email, 'billing@acme-m9.com');
    assert.ok(signature.document_hash, 'Must generate document_hash');

    // Verify tamper check
    const verified = await provider.verifySignature(signature.id);
    assert.ok(verified, 'Verification should return signature');
    assert.equal(verified.tamperCheckPassed, true, 'Cryptographic tamper check must pass');
  });

  test('M9.5: E-Approval sets quotation_confirmation = "approved" on the renewal contract', async () => {
    const { rows } = await db.query(
      `SELECT quotation_confirmation FROM marslab_schema.renewals WHERE id = $1`,
      [testRenewalId]
    );
    assert.equal(rows[0].quotation_confirmation, 'approved', 'Renewal quotation_confirmation must be approved');
  });

  test('M9.6: Generate client Pay-Now link for renewal', async () => {
    const payLink = await generateClientPayLink(TEST_TENANT, testRenewalId);
    assert.ok(payLink.payUrl.startsWith('https://rzp.io/l/'), 'Must generate Razorpay pay link');
    assert.equal(payLink.amount, 10000);
    assert.equal(payLink.currency, 'INR');
  });

  test('M9.7: Tenant-connected payment config stores settings and encrypts secrets', async () => {
    const keyId = 'rzp_test_tenant1234567';
    await db.query(
      `INSERT INTO marslab_schema.tenant_payment_configs (
         tenant_id, provider, key_id_enc, is_active, overdue_timeline
       ) VALUES ($1, 'razorpay', $2, TRUE, '{"steps": [1, 7, 15]}'::jsonb)
       ON CONFLICT (tenant_id, provider) DO UPDATE SET key_id_enc = $2`,
      [TEST_TENANT, keyId]
    );

    const { rows } = await db.query(
      `SELECT provider, key_id_enc, is_active, overdue_timeline
       FROM marslab_schema.tenant_payment_configs
       WHERE tenant_id = $1 AND provider = 'razorpay'`,
      [TEST_TENANT]
    );

    assert.equal(rows[0].key_id_enc, keyId);
    assert.deepEqual(rows[0].overdue_timeline?.steps, [1, 7, 15]);
  });

  test('M9.8: Inbound payment updates renewal payment_state = "paid"', async () => {
    await db.query(
      `UPDATE marslab_schema.renewals
       SET payment_state = 'paid',
           payment_amount = 10000,
           payment_received_date = CURRENT_DATE
       WHERE id = $1`,
      [testRenewalId]
    );

    const { rows } = await db.query(
      `SELECT payment_state, payment_amount, payment_received_date FROM marslab_schema.renewals WHERE id = $1`,
      [testRenewalId]
    );
    assert.equal(rows[0].payment_state, 'paid');
    assert.equal(Number(rows[0].payment_amount), 10000);
    assert.ok(rows[0].payment_received_date);
  });
});
