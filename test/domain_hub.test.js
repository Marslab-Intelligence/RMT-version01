import test from 'node:test';
import assert from 'node:assert/strict';
import { decide, ELEMENTS } from '../server/services/domain/sor.js';
import { validateCustom } from '../server/services/domain/service.js';
import { validateStep, MUST_REQUIRE } from '../server/services/domain/onboarding.js';
import { TEMPLATES, KIND_TO_CONFIRMATION, CONFIRMATION_TO_KIND } from '../server/services/domain/templates.js';
import { getPath, mapRecord, signPayload, verifySignature } from '../server/services/integrations/hub.js';

const rule = (o = {}) => ({ owner_system: 'crm', direction: 'inbound', conflict_rule: 'source_wins', ...o });

test('system of record: who may write, in which direction, and how conflicts settle', () => {
  assert.equal(decide(rule(), 'crm', {}).action, 'applied');
  assert.equal(decide(rule(), 'erp', {}).action, 'blocked');                                   // not the owner
  assert.equal(decide(rule({ owner_system: 'rmt', direction: 'none' }), 'crm', {}).action, 'blocked');
  assert.equal(decide(rule({ direction: 'outbound' }), 'crm', {}).action, 'blocked');          // direction forbids inbound
  assert.equal(decide(rule(), 'crm', { same: true }).action, 'unchanged');
  const both = (c) => rule({ direction: 'bidirectional', conflict_rule: c });
  assert.equal(decide(both('manual'), 'crm', {}).action, 'conflict');
  assert.equal(decide(both('rmt_wins'), 'crm', {}).action, 'blocked');
  assert.equal(decide(both('source_wins'), 'crm', {}).action, 'applied');
  assert.equal(decide(both('last_write_wins'), 'crm', { rmtUpdatedAt: '2026-01-02', externalUpdatedAt: '2026-01-03' }).action, 'applied');
  assert.equal(decide(both('last_write_wins'), 'crm', { rmtUpdatedAt: '2026-01-05', externalUpdatedAt: '2026-01-03' }).action, 'blocked');
});

test('custom attributes are validated by type, options and required flag', () => {
  const defs = [{ key: 'n', label: 'N', type: 'number', active: true }, { key: 's', label: 'S', type: 'select', options: ['a', 'b'], active: true }, { key: 'd', label: 'D', type: 'date', active: true }, { key: 'r', label: 'R', type: 'text', required: true, active: true }, { key: 'off', label: 'Off', type: 'text', required: true, active: false }, { key: 'b', label: 'B', type: 'boolean', active: true }, { key: 'u', label: 'U', type: 'url', active: true }];
  assert.equal(validateCustom(defs, { r: 'x', n: 'abc' }).errors.length, 1);
  assert.equal(validateCustom(defs, { r: 'x', s: 'c' }).errors.length, 1);
  assert.equal(validateCustom(defs, { r: 'x', d: '31/12/2026' }).errors.length, 1);
  assert.equal(validateCustom(defs, { r: 'x', u: 'javascript:alert(1)' }).errors.length, 1);
  assert.equal(validateCustom(defs, {}).errors.length, 1);                                      // only the active required one
  const ok = validateCustom(defs, { r: ' hi ', n: '1,200', s: 'a', d: '2026-12-31', b: 'yes', u: 'https://x.com', ghost: 'dropped' });
  assert.deepEqual(ok.errors, []); assert.equal(ok.clean.n, 1200); assert.equal(ok.clean.r, 'hi'); assert.equal(ok.clean.b, true); assert.equal(ok.clean.ghost, undefined);
});

test('industry templates are complete and map onto states the rest of RMT understands', () => {
  for (const [k, t] of Object.entries(TEMPLATES)) {
    assert.ok(t.terminology.client && t.terminology.renewal, k);
    assert.ok(t.stages.some(s => s.kind === 'open') && t.stages.some(s => s.kind === 'won') && t.stages.some(s => s.kind === 'lost'), `${k} has open/won/lost`);
    assert.equal(new Set(t.stages.map(s => s.key)).size, t.stages.length, `${k} stage keys unique`);
    assert.equal(new Set(t.fields.map(f => f.key)).size, t.fields.length, `${k} field keys unique`);
    for (const f of t.fields) if (f.type === 'select') assert.ok(f.options.length, `${k}.${f.key} has options`);
    for (const s of t.stages) assert.ok(KIND_TO_CONFIRMATION[s.kind], `${k}.${s.key}`);
  }
  for (const [kind, conf] of Object.entries(KIND_TO_CONFIRMATION)) assert.equal(CONFIRMATION_TO_KIND[conf], kind);
});

test('onboarding steps reject bad answers and protect the must-have fields', () => {
  assert.throws(() => validateStep(1, { industry: 'x' }, {}), /business type/);
  assert.equal(validateStep(1, { industry: 'telecom', applyMode: 'replace' }, {}).applyMode, 'replace');
  assert.throws(() => validateStep(2, { requiredFields: ['client_email'] }, { industry: 'software' }), /must stay mandatory/);
  const s2 = validateStep(2, { requiredFields: [...MUST_REQUIRE, 'owner'], keepFields: ['seats', 'bogus'] }, { industry: 'software' });
  assert.ok(MUST_REQUIRE.every(f => s2.requiredFields.includes(f))); assert.deepEqual(s2.keepFields, ['seats']);
  assert.throws(() => validateStep(3, { ownership: {} }, {}), /Choose who owns/);
  assert.throws(() => validateStep(4, { integrations: { finance: 'mars' } }, {}), /Unknown finance/);
  assert.deepEqual(validateStep(4, { integrations: { channels: ['email', 'x'] } }, {}).integrations.channels, ['email']);
  assert.throws(() => validateStep(5, { migration: { method: 'magic' } }, {}), /Choose how/);
  assert.throws(() => validateStep(6, {}, {}), /confirmation/);
});

test('integration mapping: dot paths, currency, dates, ids', () => {
  assert.equal(getPath({ a: { b: [{ c: 5 }] } }, 'a.b.0.c'), 5); assert.equal(getPath({ a: 1 }, 'x.y'), undefined);
  const c = { provider: 'generic', config: { idField: 'id', updatedField: 'u' }, field_mappings: { 'acct.name': 'client_name', close: 'renewal_date', amt: 'value', junk: 'value', 'acct.obj': 'vendor' } };
  const m = mapRecord({ id: 77, u: '2026-01-01', acct: { name: 'Acme', obj: { name: 'Dell' } }, close: '2027-03-15T00:00:00Z', amt: '₹1,20,000', junk: null }, c);
  assert.equal(m.externalId, '77'); assert.equal(m.changes.client_name, 'Acme'); assert.equal(m.changes.renewal_date, '2027-03-15'); assert.equal(m.changes.value, 120000); assert.equal(m.changes.vendor, 'Dell');
  assert.equal(mapRecord({ id: 1, close: 'garbage' }, c).changes.renewal_date, undefined);
  assert.ok(Object.keys(ELEMENTS).length >= 20);
});

test('webhook signatures: valid, tampered, wrong secret, replayed', () => {
  const secret = 's3cret', body = '{"a":1}', ts = Math.floor(Date.now() / 1000);
  const sig = signPayload(secret, ts, body);
  assert.equal(verifySignature(secret, ts, body, sig), true);
  assert.equal(verifySignature(secret, ts, '{"a":2}', sig), false);
  assert.equal(verifySignature('other', ts, body, sig), false);
  assert.equal(verifySignature(secret, ts - 3600, body, signPayload(secret, ts - 3600, body)), false);
  assert.equal(verifySignature(secret, ts, body, undefined), false);
});
