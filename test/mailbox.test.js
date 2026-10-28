import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import cookieParser from 'cookie-parser';
import db from '../server/db.js';
import { ensureTestDb } from './setupTestDb.js';
import { resolveTenant } from '../server/middleware/tenant.js';
import { hashPassword } from '../server/utils/passwordPolicy.js';
import { issueSession } from '../server/routes/auth.js';
import mailboxRoutes from '../server/routes/mailbox.js';

let server, baseUrl, tenant, dept1, dept2;
const users = {};

before(async () => {
  await ensureTestDb();
  const { rows: [t] } = await db.query(`
    INSERT INTO tenants (slug, company_name, legal_name, country, timezone, currency, id_prefix, status)
    VALUES ('mailbox-tenant', 'Mailbox Co', 'Mailbox Co Ltd', 'India', 'Asia/Kolkata', 'INR', 'MBX', 'active')
    ON CONFLICT (slug) DO UPDATE SET status = 'active'
    RETURNING id, slug
  `);
  tenant = t;
  await db.query('DELETE FROM renewals WHERE tenant_id = $1', [tenant.id]);
  await db.query(`DELETE FROM email_logs WHERE tenant_id = $1 AND email_type = 'manual_mailbox'`, [tenant.id]);

  const dept = async (name, slug) => (await db.query(`
    INSERT INTO departments (tenant_id, name, slug, is_active) VALUES ($1, $2, $3, TRUE)
    ON CONFLICT (tenant_id, slug) DO UPDATE SET is_active = TRUE RETURNING id
  `, [tenant.id, name, slug])).rows[0];
  dept1 = await dept('Mailbox Infra', 'mailbox-infra');
  dept2 = await dept('Mailbox Cyber', 'mailbox-cyber');

  const hash = await hashPassword('TenantSecurePass123!');
  const user = async (key, role, fullName, departmentId = null) => {
    const { rows: [u] } = await db.query(`
      INSERT INTO users (tenant_id, username, email, password, full_name, role, is_active, department_id)
      VALUES ($1, $2, $3, $4, $5, $6, TRUE, $7)
      ON CONFLICT (tenant_id, email) DO UPDATE SET is_active = TRUE, role = $6, department_id = $7
      RETURNING id, username, email, role, tenant_id, full_name, department_id
    `, [tenant.id, `mbx_${key}`, `${key}@mailbox.test`, hash, fullName, role, departmentId]);
    users[key] = u;
  };
  await user('sa', 'super_admin', 'Mailbox SA');
  await user('ceo', 'ceo', 'Mailbox CEO');
  await user('da', 'dept_admin', 'Mailbox DA', dept1.id);
  await user('sales', 'user', 'Mailbox Sales', dept1.id);
  await user('infra', 'infra_manager', 'Mailbox Infra');

  const renewal = (uid, client, email, owner, salesEmail, deptId) => db.query(`
    INSERT INTO renewals (tenant_id, unique_id, client_name, service, renewal_date, value, owner, client_email, sales_email, department_id, status)
    VALUES ($1, $2, $3, 'Cloud', CURRENT_DATE + 30, 1000, $4, $5, $6, $7, 'Active')
  `, [tenant.id, uid, client, owner, email, salesEmail, deptId]);
  await renewal('MBX-1', 'Own Client', 'own@client.test', 'Mailbox Sales', 'sales@mailbox.test', dept1.id);
  await renewal('MBX-2', 'Dept Client', 'dept@client.test', 'Someone Else', 'else@mailbox.test', dept1.id);
  await renewal('MBX-3', 'Other Dept Client', 'other@client.test', 'Someone Else', 'else@mailbox.test', dept2.id);

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api', resolveTenant);
  app.use('/api/mailbox', mailboxRoutes);
  await new Promise((resolve) => { server = app.listen(0, () => { baseUrl = `http://127.0.0.1:${server.address().port}`; resolve(); }); });
});

after(async () => {
  if (server) await new Promise((r) => server.close(r));
});

const call = (key, path, body) => fetch(`${baseUrl}/api/mailbox${path}`, {
  method: body ? 'POST' : 'GET',
  headers: { Authorization: `Bearer ${issueSession(users[key])}`, 'X-Tenant-Slug': tenant.slug, ...(body ? { 'Content-Type': 'application/json' } : {}) },
  body: body ? JSON.stringify(body) : undefined,
});
const clientNames = async (key) => (await (await call(key, '/emails')).json()).clients.map(c => c.client_name).sort();

test('Mailbox: the CEO and the Infra Manager are refused', async () => {
  assert.equal((await call('ceo', '/emails')).status, 403);
  assert.equal((await call('ceo', '/send-email', { to: 'own@client.test', subject: 'Hi', message: 'Hello' })).status, 403);
  assert.equal((await call('infra', '/emails')).status, 403);
});

test('Mailbox: the client directory follows each role\'s renewal scope', async () => {
  assert.deepEqual(await clientNames('sa'), ['Dept Client', 'Other Dept Client', 'Own Client']);
  assert.deepEqual(await clientNames('da'), ['Dept Client', 'Own Client']);
  assert.deepEqual(await clientNames('sales'), ['Own Client']);
});

test('Mailbox: sending logs the sender, and Sent shows only your own emails', async () => {
  const res = await call('sales', '/send-email', { to: 'own@client.test', subject: 'Renewal <b>soon</b>', message: 'Hello' });
  assert.equal(res.status, 200);
  const salesSent = (await (await call('sales', '/emails')).json()).sent;
  assert.equal(salesSent.length, 1);
  assert.equal(salesSent[0].subject, 'Renewal <b>soon</b>');
  assert.equal((await (await call('da', '/emails')).json()).sent.length, 0);
});

test('Mailbox: rejects bad recipients and oversized subjects', async () => {
  assert.equal((await call('sales', '/send-email', { to: 'a@x.test, b@y.test', subject: 'Hi', message: 'Hello' })).status, 400);
  assert.equal((await call('sales', '/send-email', { to: 'own@client.test', subject: 'x'.repeat(256), message: 'Hello' })).status, 400);
  assert.equal((await call('sales', '/send-email', { to: 'own@client.test', subject: '', message: 'Hello' })).status, 400);
});
