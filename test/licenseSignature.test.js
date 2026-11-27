import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { issueLicense } from '../server/services/licenseIssuer.js';
import { LicenseService } from '../server/services/licenseService.js';

const keyPair = () => generateKeyPairSync('ed25519', {
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});
const fixture = {
  customer_name: 'Isolated license fixture',
  valid_from: '2026-01-01T00:00:00Z',
  valid_until: '2026-12-31T00:00:00Z',
};

test('the deployed verifier needs only the issuer public key', () => {
  const { privateKey, publicKey } = keyPair();
  const token = issueLicense(fixture, privateKey);
  const result = LicenseService.verifyLicenseString(token, publicKey.replaceAll('\n', '\\n'));
  assert.equal(result.valid, true);
  assert.equal(result.payload.customer_name, fixture.customer_name);
});

test('verification fails closed for missing configuration, mismatched keys and legacy signatures', () => {
  const { privateKey, publicKey } = keyPair();
  const token = issueLicense(fixture, privateKey);
  assert.equal(LicenseService.verifyLicenseString(token, '').valid, false);
  assert.equal(LicenseService.verifyLicenseString(token, privateKey).valid, false);
  assert.equal(LicenseService.verifyLicenseString(token, keyPair().publicKey).valid, false);
  assert.equal(LicenseService.verifyLicenseString(`${token.split('.')[0]}.fixture`, publicKey).valid, false);
});
