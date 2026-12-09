import test from 'node:test';
import assert from 'node:assert/strict';
import { guardDocumentAdvice } from '../server/agent/documentAdvice.js';
import { buildPreview } from '../server/services/smartImport/build.js';

const selected = { clientChoice: 2, categoryChoice: 4, clientId: 60, categoryId: 25 };
const other = { clientChoice: 3, categoryChoice: 1, clientId: 80, categoryId: 33 };
const document = { client_choice: 2, category_choice: 4, decision: 'renewal_preview', missing_fields: [], message: 'Ready to review.' };
function preview(data, existing = []) {
  const ctx = { categories: [{ id: 25, name: 'Hosted Backup' }], existing, today: '2027-01-01' };
  return buildPreview({
    ctx, data: [{ row: 2, cells: data }],
    mapping: { 0: 'client_name', 1: 'service', 2: 'renewal_date', 3: 'client_email' },
  }).rows[0];
}
function context(extra = {}) {
  return { state: 'normal', operation: 'prepare', documentType: 'renewal', candidates: [selected, other],
           resolved: selected, preview: preview(['Cedar', 'Hosted Backup', '2027-03-09', 'fixture@example.test']), ...extra };
}

test('review gate passes a scoped ready Smart Import preview and strips model prose', () => {
  const decision = guardDocumentAdvice(document, context());
  assert.deepEqual(decision, {
    accepted: true, decision: 'renewal_preview', clientId: 60, categoryId: 25, missingFields: [],
  });
});

test('Smart Import missing rows, duplicate detection, and scope prevail over model output', () => {
  const missing = preview(['Cedar', 'Hosted Backup', '2027-03-09', '']);
  assert.ok(missing.missing.includes('client_email'));
  assert.equal(guardDocumentAdvice(document, context({ preview: missing })).reason, 'preview_unavailable');
  const duplicate = preview(['Cedar', 'Hosted Backup', '2027-03-09', 'fixture@example.test'],
    [{ id: 33, unique_id: 'TEST-100', client_name: 'Cedar', service: 'Hosted Backup', renewal_date: '2027-03-09' }]);
  assert.ok(duplicate.dup);
  assert.equal(guardDocumentAdvice(document, context({ preview: duplicate })).reason, 'preview_unavailable');
  assert.equal(guardDocumentAdvice({ ...document, category_choice: 1 }, context()).reason, 'out_of_scope_choice');
  assert.equal(guardDocumentAdvice(document, context({ documentType: 'invoice' })).reason, 'preview_unavailable');
});

test('approval or document instructions cannot manufacture a receipt', () => {
  const confirmed = { ...document, decision: 'confirmed', message: 'Saved.' };
  assert.equal(guardDocumentAdvice(confirmed, context({ state: 'pending_approval' })).reason, 'unverified_state');
  assert.equal(guardDocumentAdvice(confirmed, context({ state: 'verified_receipt' })).reason, 'unverified_state');
  assert.ok(guardDocumentAdvice(confirmed, context({ state: 'verified_receipt', verifiedReceipt: true })).accepted);
  assert.equal(guardDocumentAdvice({ ...document, commit: true }, context()).reason, 'invalid_output');
  assert.equal(guardDocumentAdvice({ ...document, missing_fields: ['value', 'value'] }, context()).reason, 'invalid_output');
  assert.equal(guardDocumentAdvice({ ...document, decision: 'commit' }, context()).reason, 'invalid_output');
});
