import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { ensureTestDb } from './setupTestDb.js';
import { issueLicense } from '../server/services/licenseIssuer.js';
import db from '../server/db.js';
import { LicenseService } from '../server/services/licenseService.js';

test('Milestone M14: Private Deployment, Offline License & Clock-Rollback Guard', async (t) => {
  await ensureTestDb();
  const { publicKey, privateKey } = generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const verify = LicenseService.verifyLicenseString.bind(LicenseService);
  t.mock.method(LicenseService, 'verifyLicenseString', (token) => verify(token, publicKey));
  let validLicenseKey;

  await t.test('Clean test license state in DB', async () => {
    await db.query(`DELETE FROM marslab_schema.license_state`);
  });

  await t.test('Issue and cryptographically verify signed license key', async () => {
    const validUntil = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(); // +30 days
    validLicenseKey = issueLicense({
      customer_name: 'Defense Airgap Lab',
      plan: 'enterprise_airgap',
      limits: { users: 100, renewals: 50000 },
      valid_until: validUntil,
      grace_days: 14
    }, privateKey);

    assert.ok(validLicenseKey);
    assert.ok(validLicenseKey.includes('.'));

    // Verify valid signature
    const verified = LicenseService.verifyLicenseString(validLicenseKey);
    assert.equal(verified.valid, true);
    assert.equal(verified.payload.customer_name, 'Defense Airgap Lab');
    assert.equal(verified.payload.deployment_mode, 'private');
    assert.equal(verified.payload.limits.users, 100);
  });

  await t.test('Tamper resistance: modified payload or signature fails verification', async () => {
    const [payloadB64, sig] = validLicenseKey.split('.');
    
    // Tamper with payload (modify base64 string)
    const tamperedPayloadB64 = payloadB64.slice(0, -4) + 'AAAA';
    const tamperedKey = `${tamperedPayloadB64}.${sig}`;
    const result1 = LicenseService.verifyLicenseString(tamperedKey);
    assert.equal(result1.valid, false);
    assert.ok(result1.error.includes('tampered'));

    // Tamper with signature
    const badSigKey = `${payloadB64}.${sig.slice(0, -4)}XXXX`;
    const result2 = LicenseService.verifyLicenseString(badSigKey);
    assert.equal(result2.valid, false);
    assert.ok(result2.error.includes('tampered'));
  });

  await t.test('Install license into DB and evaluate ACTIVE status', async () => {
    const installResult = await LicenseService.installLicense(validLicenseKey);
    assert.equal(installResult.status, 'ACTIVE');

    const check = await LicenseService.checkLicense();
    assert.equal(check.configured, true);
    assert.equal(check.status, 'ACTIVE');
    assert.equal(check.isLocked, false);
    assert.equal(check.customer_name, 'Defense Airgap Lab');
  });

  await t.test('Offline Expiry Lifecycle: GRACE period warning and EXPIRED lock', async () => {
    const verified = LicenseService.verifyLicenseString(validLicenseKey);
    const validUntil = new Date(verified.payload.valid_until);
    const graceUntil = new Date(verified.payload.grace_until);

    // 1. Simulate clock 1 day past valid_until (inside grace period)
    const insideGraceTime = new Date(validUntil.getTime() + 1 * 24 * 60 * 60 * 1000);
    const graceCheck = await LicenseService.checkLicense(insideGraceTime);
    assert.equal(graceCheck.status, 'GRACE');
    assert.equal(graceCheck.isLocked, false); // Active with warning
    assert.ok(graceCheck.message.includes('Grace period active'));

    // 2. Simulate clock past grace_until (fully expired)
    const pastGraceTime = new Date(graceUntil.getTime() + 2 * 24 * 60 * 60 * 1000);
    const expiredCheck = await LicenseService.checkLicense(pastGraceTime);
    assert.equal(expiredCheck.status, 'EXPIRED');
    assert.equal(expiredCheck.isLocked, true); // System locked!
    assert.ok(expiredCheck.message.includes('System locked'));
  });

  await t.test('Clock-Rollback Guard: monotonic time enforcement and tampering lockout', async () => {
    // 1. Re-install fresh license
    const futureDate = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000).toISOString();
    const freshKey = issueLicense({
      customer_name: 'Clock Guard Lab',
      valid_until: futureDate,
      grace_days: 14
    }, privateKey);
    await LicenseService.installLicense(freshKey);

    // Advance clock to Day 10
    const day10 = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000);
    const day10Check = await LicenseService.checkLicense(day10);
    assert.equal(day10Check.status, 'ACTIVE');

    // 2. An attacker turns the system clock backward to Day 1 to bypass time progression!
    const day1 = new Date(Date.now() + 1 * 24 * 60 * 60 * 1000);
    const rolledBackCheck = await LicenseService.checkLicense(day1);

    // Guard detects rollback and permanently marks TAMPERED!
    assert.equal(rolledBackCheck.status, 'TAMPERED');
    assert.equal(rolledBackCheck.isLocked, true);
    assert.ok(rolledBackCheck.message.includes('clock rollback detected'));

    // Subsequent checks remain TAMPERED and locked
    const subsequentCheck = await LicenseService.checkLicense();
    assert.equal(subsequentCheck.status, 'TAMPERED');
    assert.equal(subsequentCheck.isLocked, true);
  });

  await t.test('Clean test state', async () => {
    await db.query(`DELETE FROM marslab_schema.license_state`);
  });
});
