import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import db from '../server/db.js';
import { ensureTestDb } from './setupTestDb.js';
import {
  getAllTemplates,
  getTemplate,
  normalizeTemplateKey,
  generateTemplateForMilestone,
  DEFAULT_TEMPLATES,
  STAGE_30D_TEMPLATE_KEY,
  STAGE_15D_TEMPLATE_KEY,
  STAGE_7D_TEMPLATE_KEY,
  STAGE_3D_TEMPLATE_KEY,
  STAGE_0D_TEMPLATE_KEY,
} from '../server/services/templateManager.js';
import { DEFAULT_TIMELINE_STEPS } from '../server/services/timelineService.js';

let testTenantId;

before(async () => {
  await ensureTestDb();
  const res = await db.query(
    `INSERT INTO tenants (slug, company_name) VALUES ($1, $2) RETURNING id`,
    [`tpl-sync-${Date.now()}`, 'Template Timeline Sync Corp']
  );
  testTenantId = res.rows[0].id;
});

after(async () => {
  if (testTenantId) {
    await db.query(`DELETE FROM reminder_timelines WHERE tenant_id = $1`, [testTenantId]);
    await db.query(`DELETE FROM marslab_schema.tenant_email_templates WHERE tenant_id = $1`, [testTenantId]);
    await db.query(`DELETE FROM tenants WHERE id = $1`, [testTenantId]);
  }
});

test('1. DEFAULT_TEMPLATES contains 5 standard renewal templates matching default timeline milestones', () => {
  const standardTemplates = DEFAULT_TEMPLATES.filter(t => t.is_standard_renewal);
  assert.equal(standardTemplates.length, 5, 'Should have exactly 5 standard renewal templates');

  const keys = standardTemplates.map(t => t.template_key);
  assert.ok(keys.includes(STAGE_30D_TEMPLATE_KEY), 'Should include 30d template');
  assert.ok(keys.includes(STAGE_15D_TEMPLATE_KEY), 'Should include 15d template');
  assert.ok(keys.includes(STAGE_7D_TEMPLATE_KEY), 'Should include 7d template');
  assert.ok(keys.includes(STAGE_3D_TEMPLATE_KEY), 'Should include 3d template');
  assert.ok(keys.includes(STAGE_0D_TEMPLATE_KEY), 'Should include 0d template');

  const stepDays = DEFAULT_TIMELINE_STEPS.map(s => s.days_before);
  assert.deepEqual(stepDays, [30, 15, 7, 3, 0], 'Timeline steps must be 30, 15, 7, 3, 0');
});

test('2. normalizeTemplateKey resolves 3-day reminder to STAGE_3D_TEMPLATE_KEY', () => {
  assert.equal(normalizeTemplateKey('3'), STAGE_3D_TEMPLATE_KEY);
  assert.equal(normalizeTemplateKey('stage_3d'), STAGE_3D_TEMPLATE_KEY);
  assert.equal(normalizeTemplateKey('renewal_stage_3d'), STAGE_3D_TEMPLATE_KEY);
});

test('3. getTemplate returns dedicated 3-day Final Call Notice template', async () => {
  const tpl = await getTemplate(testTenantId, STAGE_3D_TEMPLATE_KEY);
  assert.ok(tpl, '3-day template should be found');
  assert.equal(tpl.template_key, STAGE_3D_TEMPLATE_KEY);
  assert.equal(tpl.days_before, 3);
  assert.ok(tpl.name.includes('3-Day') || tpl.name.includes('Final Call'));
  assert.ok(tpl.subject.includes('3 days') || tpl.subject.includes('Final Call'));
  assert.ok(tpl.letter_content.includes('3 days'));
});

test('4. getAllTemplates returns 5 milestone templates for tenant with default timeline', async () => {
  const all = await getAllTemplates(testTenantId);
  const standard = all.filter(t => t.is_standard_renewal);
  assert.equal(standard.length, 5, 'Must return exactly 5 standard timeline reminder templates');

  const standardDays = standard.map(t => t.days_before);
  assert.deepEqual(standardDays, [30, 15, 7, 3, 0], 'Standard templates must match default timeline days');
});

test('5. getAllTemplates dynamically aligns with customized renewal timeline (e.g. 45d, 30d, 14d, 0d)', async () => {
  // Configure custom 4-step timeline for this tenant
  const customSteps = [
    { id: 'c_45', days_before: 45, label: '45 Days Before (Procurement Headstart)', recipients: ['client'] },
    { id: 'c_30', days_before: 30, label: '30 Days Before (Advance Notice)', recipients: ['client'] },
    { id: 'c_14', days_before: 14, label: '14 Days Before (Midway Reminder)', recipients: ['client', 'department'] },
    { id: 'c_0',  days_before: 0,  label: 'Due Date / Expiration Day', recipients: ['client'] },
  ];

  await db.query(
    `INSERT INTO reminder_timelines (tenant_id, scope_type, steps, is_active)
     VALUES ($1, 'tenant', $2, TRUE)`,
    [testTenantId, JSON.stringify(customSteps)]
  );

  const all = await getAllTemplates(testTenantId);
  const standard = all.filter(t => t.is_standard_renewal);
  assert.equal(standard.length, 4, 'Must return 4 standard templates matching the 4 custom milestones');

  const standardDays = standard.map(t => t.days_before);
  assert.deepEqual(standardDays, [45, 30, 14, 0], 'Templates must match custom timeline milestone days [45, 30, 14, 0]');

  const tpl45 = standard.find(t => t.days_before === 45);
  assert.ok(tpl45, '45-day template must exist');
  assert.ok(tpl45.name.includes('45'));
  assert.ok(tpl45.subject.includes('45 days'));

  const tpl14 = standard.find(t => t.days_before === 14);
  assert.ok(tpl14, '14-day template must exist');
  assert.ok(tpl14.name.includes('14'));
});
