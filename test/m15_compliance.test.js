import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import db from '../server/db.js';
import { hashPassword } from '../server/utils/passwordPolicy.js';
import { TenantDeletionService } from '../server/services/tenantDeletionService.js';

test('Milestone M15: Compliance, Operations, 7-Day Deletion & Status Reporting', async (t) => {
  let tenantId;
  let testUserId;
  let testDeptId;
  const rawPassword = 'SuperSecretCompliancePass123!';

  await t.test('Setup test tenant and super admin user', async () => {
    const slug = `m15-${Date.now()}`;
    const { rows: tRows } = await db.query(
      `INSERT INTO marslab_schema.tenants (company_name, slug, deployment_mode, status, created_at)
       VALUES ($1, $2, 'cloud', 'active', CURRENT_TIMESTAMP)
       RETURNING id`,
      [`M15 Corp ${slug}`, slug]
    );
    tenantId = tRows[0].id;

    const { rows: dRows } = await db.query(
      `INSERT INTO departments (name, slug, tenant_id) VALUES ('M15 Dept', $1, $2) RETURNING id`,
      [`m15-dept-${slug}`, tenantId]
    );
    testDeptId = dRows[0].id;

    const hashedPassword = await hashPassword(rawPassword);
    const { rows: uRows } = await db.query(
      `INSERT INTO users (username, email, password, full_name, role, department_id, tenant_id, is_active)
       VALUES ($1, $2, $3, 'Compliance Officer', 'super_admin', $4, $5, true)
       RETURNING id`,
      [`m15_${slug}`, `admin-${slug}@example.com`, hashedPassword, testDeptId, tenantId]
    );
    testUserId = uRows[0].id;

    assert.ok(tenantId);
    assert.ok(testUserId);
  });

  await t.test('Data Deletion: Step-up authentication rejection on wrong password', async () => {
    await assert.rejects(
      async () => {
        await TenantDeletionService.requestDeletion(tenantId, testUserId, 'WrongPassword999!');
      },
      (err) => {
        assert.equal(err.code, 'STEP_UP_FAILED');
        return true;
      }
    );

    // Tenant remains active
    const { rows } = await db.query(`SELECT status FROM marslab_schema.tenants WHERE id = $1`, [tenantId]);
    assert.equal(rows[0].status, 'active');
  });

  await t.test('Data Deletion: Scheduling 7-day cooling-off window with step-up auth', async () => {
    const result = await TenantDeletionService.requestDeletion(tenantId, testUserId, rawPassword, 'Closing entity');
    assert.equal(result.success, true);
    assert.ok(result.cooling_off_until);

    // Verify 7-day cooling-off date calculation (~7 days from now)
    const coolingDate = new Date(result.cooling_off_until);
    const diffDays = Math.round((coolingDate - Date.now()) / (1000 * 60 * 60 * 24));
    assert.equal(diffDays, 7);

    // Verify tenant status changed to suspended
    const { rows: tRows } = await db.query(`SELECT status FROM marslab_schema.tenants WHERE id = $1`, [tenantId]);
    assert.equal(tRows[0].status, 'suspended');

    // Verify premature purge is rejected during cooling-off window
    await assert.rejects(
      async () => {
        await TenantDeletionService.executePurge(result.request.id);
      },
      (err) => {
        assert.ok(err.message.includes('cooling-off window has not expired'));
        return true;
      }
    );
  });

  await t.test('Data Deletion: Cancellation during cooling-off restores active status', async () => {
    const cancelResult = await TenantDeletionService.cancelDeletion(tenantId, testUserId);
    assert.equal(cancelResult.success, true);

    // Verify tenant restored to active
    const { rows: tRows } = await db.query(`SELECT status FROM marslab_schema.tenants WHERE id = $1`, [tenantId]);
    assert.equal(tRows[0].status, 'active');

    // Verify request marked cancelled
    const { rows: reqRows } = await db.query(
      `SELECT status FROM marslab_schema.tenant_deletion_requests WHERE tenant_id = $1 ORDER BY requested_at DESC LIMIT 1`,
      [tenantId]
    );
    assert.equal(reqRows[0].status, 'cancelled');
  });

  await t.test('Backup & Restore Verification Script exists and is executable', async () => {
    const scriptPath = path.resolve('scripts/backup-restore-test.sh');
    assert.ok(fs.existsSync(scriptPath), 'backup-restore-test.sh must exist');

    const stats = fs.statSync(scriptPath);
    // Verify file is executable
    assert.ok((stats.mode & 0o111) !== 0, 'Script must be executable');
  });

  await t.test('Compliance Documentation: SECURITY.md and Policies exist and align with DPDP Act', async () => {
    const secFile = fs.readFileSync(path.resolve('SECURITY.md'), 'utf8');
    assert.ok(secFile.includes('CERT-In'));
    assert.ok(secFile.includes('DPDP'));
    assert.ok(secFile.includes('Cooling-Off'));

    const privFile = fs.readFileSync(path.resolve('docs/PRIVACY_POLICY.md'), 'utf8');
    assert.ok(privFile.includes('Data Processor'));
    assert.ok(privFile.includes('Localization'));

    const dpaFile = fs.readFileSync(path.resolve('docs/DATA_PROCESSING_AGREEMENT.md'), 'utf8');
    assert.ok(dpaFile.includes('Technical and Organizational Security Measures'));
  });

  await t.test('Cleanup test tenant', async () => {
    await db.query(`DELETE FROM marslab_schema.tenants WHERE id = $1`, [tenantId]);
  });
});
