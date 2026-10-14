import test from 'node:test';
import assert from 'node:assert/strict';
import db from '../server/db.js';
import { SeatRightsizingService } from '../server/services/seatRightsizingService.js';
import { decryptCredential } from '../server/utils/encryption.js';

test('Milestone M13: Seat Right-Sizing Engine and Cloud Connectors', async (t) => {
  let tenantId;
  let testRenewalId;
  let msIntegrationId;
  let googleIntegrationId;

  await t.test('Setup test tenant and renewal record', async () => {
    const slug = `m13-${Date.now()}`;
    const { rows: tRows } = await db.query(
      `INSERT INTO marslab_schema.tenants (company_name, slug, deployment_mode, status, created_at)
       VALUES ($1, $2, 'cloud', 'active', CURRENT_TIMESTAMP)
       RETURNING id`,
      [`M13 Corp ${slug}`, slug]
    );
    tenantId = tRows[0].id;

    const { rows: rRows } = await db.query(
      `INSERT INTO renewals (
        tenant_id, unique_id, client_name, service, renewal_date, value,
        status, client_email, owner
      ) VALUES ($1, 'RMT-M13-01', 'Enterprise Client Ltd', 'Microsoft 365 E3', '2026-11-30', 2160000, 'Active', 'it@enterprise.com', 'Account Exec')
      RETURNING id`,
      [tenantId]
    );
    testRenewalId = rRows[0].id;

    assert.ok(tenantId);
    assert.ok(testRenewalId);
  });

  await t.test('Seat optimization math and plain-language recommendations', async () => {
    // 100 licensed, 80 assigned, 15 inactive for >30 days
    // Active used = 65. Buffer (5%) = 4. Suggested = 69.
    // Reduction = 31 seats.
    const result = SeatRightsizingService.computeOptimization({
      sku_name: 'Microsoft 365 E3',
      licensed: 100,
      assigned: 80,
      inactive_30d: 15,
      unit_cost: 21600
    });

    assert.equal(result.licensed_seats, 100);
    assert.equal(result.assigned_seats, 80);
    assert.equal(result.unassigned_seats, 20);
    assert.equal(result.inactive_30d_seats, 15);
    assert.equal(result.suggested_seats, 69); // 65 active + 4 buffer
    assert.equal(result.seats_to_reduce, 31);
    assert.equal(result.potential_savings, 31 * 21600);
    assert.ok(result.recommendation_note.includes('20 unassigned seats'));
    assert.ok(result.recommendation_note.includes('15 seats inactive'));
    assert.ok(result.recommendation_note.includes('Microsoft 365 E3'));
  });

  await t.test('Register Microsoft Graph connector with encrypted credentials at rest', async () => {
    const rawCreds = {
      client_id: 'ms-app-id-12345',
      client_secret: 'ms-secret-super-confidential',
      tenant_directory_id: 'ms-tenant-uuid'
    };

    const integration = await SeatRightsizingService.registerIntegration(tenantId, {
      client_name: 'Enterprise Client Ltd',
      provider: 'microsoft_graph',
      renewal_id: testRenewalId,
      credentials: rawCreds
    });

    assert.ok(integration.id);
    assert.equal(integration.provider, 'microsoft_graph');
    assert.equal(integration.is_active, true);
    msIntegrationId = integration.id;

    // Verify credentials are encrypted at rest in DB
    const { rows } = await db.query(
      `SELECT credentials_enc FROM marslab_schema.client_integrations WHERE id = $1`,
      [msIntegrationId]
    );
    assert.ok(rows[0].credentials_enc);
    assert.ok(!rows[0].credentials_enc.includes('ms-secret-super-confidential')); // Ciphertext only!

    const decrypted = JSON.parse(decryptCredential(rows[0].credentials_enc));
    assert.equal(decrypted.client_secret, 'ms-secret-super-confidential');
  });

  await t.test('Register Google Workspace connector', async () => {
    const rawCreds = {
      client_email: 'service-acct@enterprise.iam.gserviceaccount.com',
      private_key: '-----BEGIN PRIVATE KEY-----\nMIIEvgIBADANBgk...',
      admin_subject: 'admin@enterprise.com'
    };

    const integration = await SeatRightsizingService.registerIntegration(tenantId, {
      client_name: 'Enterprise Client Ltd',
      provider: 'google_workspace',
      renewal_id: testRenewalId,
      credentials: rawCreds
    });

    assert.ok(integration.id);
    assert.equal(integration.provider, 'google_workspace');
    googleIntegrationId = integration.id;
  });

  await t.test('Run Sync and verify persistence of seat analytics recommendations', async () => {
    // Run sync on Microsoft Graph integration
    const analytics = await SeatRightsizingService.syncIntegration(tenantId, msIntegrationId, [
      {
        sku_name: 'Microsoft 365 Business Premium',
        licensed: 150,
        assigned: 130,
        inactive_30d: 20,
        unit_cost: 18000
      }
    ]);

    assert.equal(analytics.length, 1);
    const item = analytics[0];
    assert.equal(item.sku_name, 'Microsoft 365 Business Premium');
    assert.equal(item.licensed_seats, 150);
    assert.equal(item.assigned_seats, 130);
    assert.equal(item.unassigned_seats, 20);
    assert.equal(item.inactive_30d_seats, 20);
    assert.ok(item.potential_savings > 0);

    // Verify retrieval by renewal ID
    const saved = await SeatRightsizingService.getLatestAnalytics(tenantId, testRenewalId);
    assert.ok(saved.length >= 1);
    assert.equal(saved[0].renewal_id, testRenewalId);
    assert.equal(saved[0].client_name, 'Enterprise Client Ltd');
  });

  await t.test('Revocation of connector integration clears credentials and deactivates', async () => {
    const revoked = await SeatRightsizingService.revokeIntegration(tenantId, msIntegrationId);
    assert.equal(revoked.is_active, false);

    const { rows } = await db.query(
      `SELECT credentials_enc, is_active FROM marslab_schema.client_integrations WHERE id = $1`,
      [msIntegrationId]
    );
    assert.equal(rows[0].is_active, false);
    assert.equal(rows[0].credentials_enc, ''); // Scrubbed from storage
  });

  await t.test('Cleanup test tenant', async () => {
    await db.query(`DELETE FROM marslab_schema.tenants WHERE id = $1`, [tenantId]);
  });
});
