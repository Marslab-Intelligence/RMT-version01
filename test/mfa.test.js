import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generate, generateSecret, verify } from 'otplib';
import { normalizeCode, isTotpShape, isBackupShape, generateBackupCodes, formatManualKey } from '../server/utils/mfaHelpers.js';
import { hashSha256 } from '../server/utils/crypto.js';

test('normalizeCode strips spaces and dashes', () => {
  assert.equal(normalizeCode(' 123 456 '), '123456');
  assert.equal(normalizeCode('ab12-cd34'), 'ab12cd34');
  assert.equal(normalizeCode(null), '');
});

test('code shape detection', () => {
  assert.ok(isTotpShape('123456'));
  assert.ok(!isTotpShape('12345'));
  assert.ok(!isTotpShape('12345a'));
  assert.ok(isBackupShape('A1B2C3D4'));
  assert.ok(isBackupShape('a1b2c3d4'));
  assert.ok(!isBackupShape('A1B2C3D'));
  assert.ok(!isBackupShape('ZZZZZZZZ'));
});

test('backup codes: 10 unique 8-char hex codes, stored only as hashes', () => {
  const { plain, hashed } = generateBackupCodes();
  assert.equal(plain.length, 10);
  assert.equal(new Set(plain).size, 10);
  plain.forEach((c, i) => {
    assert.match(c, /^[0-9A-F]{8}$/);
    assert.equal(hashed[i], hashSha256(c));
    assert.notEqual(hashed[i], c);
  });
});

test('manual key is grouped in fours', () => {
  assert.equal(formatManualKey('ABCDEFGHIJKL'), 'ABCD EFGH IJKL');
});

test('TOTP: current and adjacent-step codes verify, others do not; step is reported for replay protection', async () => {
  const secret = generateSecret();
  const now = Math.floor(Date.now() / 1000);
  const cur = await generate({ secret });
  const prev = await generate({ secret, epoch: now - 30 });
  const old = await generate({ secret, epoch: now - 120 });
  const r = await verify({ secret, token: cur, epochTolerance: 30 });
  assert.equal(r.valid, true);
  assert.equal(typeof r.timeStep, 'number');
  assert.equal((await verify({ secret, token: prev, epochTolerance: 30 })).valid, true);
  assert.equal((await verify({ secret, token: old, epochTolerance: 30 })).valid, false);
  // the tolerance option is `epochTolerance` (the old `window` option is ignored by otplib v13)
  assert.equal((await verify({ secret, token: prev })).valid, false);
});
