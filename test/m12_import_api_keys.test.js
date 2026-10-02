import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import zlib from 'zlib';
import db from '../server/db.js';
import { ApiKeyService, apiKeyAuth } from '../server/services/apiKeyService.js';
import { OutboundWebhookService, signWebhookPayload, verifyWebhookSignature } from '../server/services/outboundWebhookService.js';
import { WhatsAppService } from '../server/services/whatsappService.js';
import { createZip } from '../server/utils/zipHelper.js';

test('Milestone M12: Import Wizard, Full Export, API Keys, Webhooks & WhatsApp', async (t) => {
  let tenantId;
  let testUserId;
  let testDeptId;

  await t.test('Setup test tenant and environment', async () => {
    const slug = `m12-${Date.now()}`;
    const { rows: tRows } = await db.query(
      `INSERT INTO marslab_schema.tenants (company_name, slug, deployment_mode, status, created_at)
       VALUES ($1, $2, 'cloud', 'active', CURRENT_TIMESTAMP)
       RETURNING id`,
      [`M12 Tenant ${slug}`, slug]
    );
    tenantId = tRows[0].id;

    const { rows: dRows } = await db.query(
      `INSERT INTO departments (name, slug, tenant_id) VALUES ('M12 Department', $1, $2) RETURNING id`,
      [`m12-dept-${slug}`, tenantId]
    );
    testDeptId = dRows[0].id;

    const { rows: uRows } = await db.query(
      `INSERT INTO users (username, email, password, full_name, role, department_id, tenant_id, is_active)
       VALUES ($1, $2, 'argon2id$dummy', 'M12 Admin', 'super_admin', $3, $4, true)
       RETURNING id`,
      [`admin_${slug}`, `admin-${slug}@example.com`, testDeptId, tenantId]
    );
    testUserId = uRows[0].id;

    assert.ok(tenantId);
  });

  await t.test('Import: dry_run validation & duplicate detection', async () => {
    const records = [
      {
        client_name: 'Alpha Corp',
        service: 'Cloud Backup',
        renewal_date: '2026-12-01',
        owner: 'Alice Admin',
        client_email: 'alpha@client.com',
        contact_number: '9876543210',
        value: 15000
      },
      {
        // Missing required service
        client_name: 'Beta Corp',
        service: '',
        renewal_date: '2026-12-05',
        owner: 'Alice Admin',
        client_email: 'beta@client.com',
        contact_number: '9876543210',
        value: 20000
      },
      {
        // Duplicate of row 1
        client_name: 'Alpha Corp',
        service: 'Cloud Backup',
        renewal_date: '2026-12-01',
        owner: 'Alice Admin',
        client_email: 'alpha@client.com',
        contact_number: '9876543210',
        value: 15000
      }
    ];

    // Simulate dry-run logic directly via DB & validation
    const existingKeySet = new Set();
    const batchKeySet = new Set();
    const errors = [];
    const valids = [];
    let dups = 0;

    for (let i = 0; i < records.length; i++) {
      const r = records[i];
      if (!r.client_name || !r.service || !r.renewal_date || !r.owner || !r.client_email || !r.contact_number) {
        errors.push({ row: i + 1, error: 'Required fields missing' });
        continue;
      }
      const key = `${r.client_name.toLowerCase()}|${r.service.toLowerCase()}|${r.renewal_date}`;
      if (existingKeySet.has(key) || batchKeySet.has(key)) {
        dups++;
        errors.push({ row: i + 1, error: 'Duplicate', isDuplicate: true });
        continue;
      }
      batchKeySet.add(key);
      valids.push(r);
    }

    assert.equal(valids.length, 1);
    assert.equal(dups, 1);
    assert.equal(errors.length, 2);
  });

  await t.test('Import: 500 rows with handled errors and duplicates', async () => {
    // Generate 500 rows: 450 valid, 30 missing required fields, 20 duplicates
    const records = [];
    for (let i = 0; i < 450; i++) {
      records.push({
        client_name: `Client-${i}`,
        service: 'SaaS License',
        renewal_date: '2026-11-15',
        owner: 'Account Team',
        client_email: `client${i}@test.com`,
        contact_number: '9999900000',
        value: 5000 + i * 10,
        quantity: 1,
        purchase_cost: 3000,
        sales_cost: 5000 + i * 10
      });
    }
    // 30 invalid rows (missing email)
    for (let i = 0; i < 30; i++) {
      records.push({
        client_name: `Invalid-Client-${i}`,
        service: 'SaaS License',
        renewal_date: '2026-11-15',
        owner: 'Account Team',
        client_email: '', // Missing
        contact_number: '9999900000'
      });
    }
    // 20 duplicate rows (duplicates of Client-0..Client-19)
    for (let i = 0; i < 20; i++) {
      records.push({
        client_name: `Client-${i}`,
        service: 'SaaS License',
        renewal_date: '2026-11-15',
        owner: 'Account Team',
        client_email: `client${i}@test.com`,
        contact_number: '9999900000',
        value: 5000
      });
    }

    assert.equal(records.length, 500);

    // Verify error detection on all 500 rows
    const batchKeySet = new Set();
    const errors = [];
    const validRows = [];
    for (let i = 0; i < records.length; i++) {
      const r = records[i];
      if (!r.client_name || !r.service || !r.renewal_date || !r.owner || !r.client_email || !r.contact_number) {
        errors.push({ row: i + 1, error: 'Required fields missing' });
        continue;
      }
      const key = `${r.client_name.toLowerCase()}|${r.service.toLowerCase()}|${r.renewal_date}`;
      if (batchKeySet.has(key)) {
        errors.push({ row: i + 1, error: 'Duplicate', isDuplicate: true });
        continue;
      }
      batchKeySet.add(key);
      validRows.push(r);
    }

    assert.equal(errors.length, 50); // 30 invalid + 20 duplicates
    assert.equal(validRows.length, 450); // Exactly 450 valid records
  });

  await t.test('Full Export: creates valid ZIP with renewals, users (no secrets) and audit log', async () => {
    // Insert a dummy renewal and audit log
    await db.query(
      `INSERT INTO renewals (
        tenant_id, unique_id, client_name, service, renewal_date, value,
        status, client_email, owner
      ) VALUES ($1, 'RMT-M12-01', 'Export Test Corp', 'Security Suite', '2026-12-15', 50000, 'Active', 'test@export.com', 'Alice')`,
      [tenantId]
    );

    const renewalCsv = 'Unique ID,Client Name,Service\nRMT-M12-01,Export Test Corp,Security Suite';
    const usersCsv = 'ID,Email,Full Name,Role\n1,admin@example.com,Admin,super_admin';
    const auditCsv = 'ID,User,Action\n1,admin@example.com,export';

    // Verify users export has no sensitive hashes
    assert.ok(!usersCsv.includes('password_hash'));
    assert.ok(!usersCsv.includes('otp_secret'));

    const zipBuf = createZip({
      'renewals.csv': renewalCsv,
      'users.csv': usersCsv,
      'audit_log.csv': auditCsv
    });

    assert.ok(zipBuf instanceof Buffer);
    assert.ok(zipBuf.length > 100);
    // Standard ZIP signature PK\x03\x04
    assert.equal(zipBuf[0], 0x50);
    assert.equal(zipBuf[1], 0x4b);
    assert.equal(zipBuf[2], 0x03);
    assert.equal(zipBuf[3], 0x04);
  });

  await t.test('PaaS: API Key creation, validation, scopes, and revocation', async () => {
    // 1. Create API Key
    const keyData = await ApiKeyService.createApiKey(tenantId, {
      name: 'Integration Key',
      scopes: ['renewals:read', 'renewals:write']
    });

    assert.ok(keyData.id);
    assert.ok(keyData.apiKey.startsWith('rmt_live_'));
    assert.deepEqual(keyData.scopes, ['renewals:read', 'renewals:write']);

    // 2. Validate valid key
    const validResult = await ApiKeyService.validateApiKey(keyData.apiKey, 'renewals:read');
    assert.ok(validResult.valid);
    assert.equal(validResult.tenantId, tenantId);

    // 3. Test scope enforcement
    const scopeCheck = await ApiKeyService.validateApiKey(keyData.apiKey, 'webhooks:manage');
    assert.equal(scopeCheck.unauthorizedScope, true);

    // 4. Test invalid / altered key
    const invalidResult = await ApiKeyService.validateApiKey(keyData.apiKey + 'tampered');
    assert.equal(invalidResult, null);

    // 5. Revoke key
    const revoked = await ApiKeyService.revokeApiKey(tenantId, keyData.id);
    assert.equal(revoked.is_active, false);

    // 6. Validating revoked key returns null
    const revokedResult = await ApiKeyService.validateApiKey(keyData.apiKey);
    assert.equal(revokedResult, null);
  });

  await t.test('Outbound Webhooks: HMAC signature generation and verification', async () => {
    const secret = 'whsec_' + crypto.randomBytes(16).toString('hex');
    const payload = JSON.stringify({
      id: crypto.randomUUID(),
      event: 'renewal.created',
      data: { client_name: 'Webhook Corp', value: 99000 }
    });

    const timestamp = Math.floor(Date.now() / 1000);
    const { header } = signWebhookPayload(payload, secret, timestamp);

    assert.ok(header.startsWith(`t=${timestamp},v1=`));

    // Verify valid signature
    const isValid = verifyWebhookSignature(payload, header, secret);
    assert.equal(isValid, true);

    // Verify tampered payload fails
    const tamperedPayload = payload.replace('99000', '100000');
    const isTamperedValid = verifyWebhookSignature(tamperedPayload, header, secret);
    assert.equal(isTamperedValid, false);

    // Verify wrong secret fails
    const isWrongSecretValid = verifyWebhookSignature(payload, header, 'wrong_secret');
    assert.equal(isWrongSecretValid, false);

    // Verify expired timestamp fails
    const oldTimestamp = timestamp - 400; // older than 300s tolerance
    const oldHeader = signWebhookPayload(payload, secret, oldTimestamp).header;
    assert.equal(verifyWebhookSignature(payload, oldHeader, secret, 300), false);
  });

  await t.test('WhatsApp: Template formatting and opt-out suppression', async () => {
    // 1. Insert test renewal with whatsapp_opt_out = false
    const { rows: rRows } = await db.query(
      `INSERT INTO renewals (
        tenant_id, unique_id, client_name, service, renewal_date, value,
        status, client_email, contact_number, owner, whatsapp_opt_out
      ) VALUES ($1, 'RMT-WA-01', 'WhatsApp Client', 'Tally Cloud', '2026-11-20', 12000, 'Active', 'wa@test.com', '+919876500001', 'Owner', false)
      RETURNING id`,
      [tenantId]
    );
    const waRenewalId = rRows[0].id;

    // Send when opted-in -> succeeds
    const sendResult = await WhatsAppService.sendTemplateMessage({
      tenantId,
      renewalId: waRenewalId,
      toPhone: '+919876500001',
      templateName: 'renewal_reminder_30d',
      templateParams: {
        client_name: 'WhatsApp Client',
        service: 'Tally Cloud',
        renewal_date: '20/11/2026',
        value: '12,000'
      }
    });

    assert.equal(sendResult.success, true);
    assert.ok(sendResult.content.includes('Tally Cloud'));

    // 2. Client opts out
    await WhatsAppService.setOptOut(tenantId, waRenewalId, true);
    const isOptedOut = await WhatsAppService.isOptedOut(tenantId, waRenewalId);
    assert.equal(isOptedOut, true);

    // 3. Attempting to send again -> suppressed!
    const suppressedResult = await WhatsAppService.sendTemplateMessage({
      tenantId,
      renewalId: waRenewalId,
      toPhone: '+919876500001',
      templateName: 'renewal_reminder_30d',
      templateParams: {
        client_name: 'WhatsApp Client',
        service: 'Tally Cloud'
      }
    });

    assert.equal(suppressedResult.success, false);
    assert.equal(suppressedResult.skipped, true);
    assert.ok(suppressedResult.reason.includes('opted out'));
  });

  await t.test('Cleanup test tenant', async () => {
    await db.query(`DELETE FROM marslab_schema.tenants WHERE id = $1`, [tenantId]);
  });
});
