import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import express from 'express';
import jwt from 'jsonwebtoken';
import db from '../server/db.js';
import departmentRoutes, { servicesRouter } from '../server/routes/departments.js';

const JWT_SECRET = process.env.JWT_SECRET || 'rmt_jwt_secret_dev_32chars_required_minimum';

describe('Departments & Team Hub Remodel — Plan Limits, Mandatory Admin, Service Groups & Renewal Dropdown', () => {
  let server;
  let baseUrl;
  let testTenantId;
  let superAdminUser;
  let superAdminToken;

  before(async () => {
    // 0. Create isolated test tenant with Enterprise plan for unlimited departments/seats
    const tenantSlug = `dept-hub-test-${Date.now()}`;
    const tRow = await db.query(`
      INSERT INTO tenants (slug, company_name, deployment_mode, status)
      VALUES ($1, 'Dept Hub Test Corp', 'cloud', 'active')
      RETURNING id
    `, [tenantSlug]);
    testTenantId = tRow.rows[0].id;

    const { rows: [enterprisePlan] } = await db.query("SELECT id FROM platform.plans WHERE name = 'enterprise' LIMIT 1");
    if (enterprisePlan) {
      await db.query(`
        INSERT INTO platform.tenant_subscriptions (tenant_id, plan_id, status, billing_cycle, current_period_start, current_period_end)
        VALUES ($1, $2, 'active', 'yearly', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP + INTERVAL '1 year')
        ON CONFLICT (tenant_id) DO UPDATE SET plan_id = $2, status = 'active'
      `, [testTenantId, enterprisePlan.id]);
    }

    // 1. Create a test super_admin user
    const email = `test-dept-admin-${Date.now()}@example.com`;
    const userRes = await db.query(
      `INSERT INTO users (username, email, password, full_name, role, tenant_id)
       VALUES ($1, $2, 'hashed_pwd', 'Dept Test Super Admin', 'super_admin', $3)
       RETURNING id, full_name, email, role, tenant_id`,
      [`sa_${Date.now()}`, email, testTenantId]
    );
    superAdminUser = userRes.rows[0];
    superAdminToken = jwt.sign(
      {
        id: superAdminUser.id,
        role: superAdminUser.role,
        tenantId: testTenantId,
        full_name: superAdminUser.full_name
      },
      JWT_SECRET,
      { expiresIn: '1h' }
    );

    // 2. Setup mock express app
    const app = express();
    app.use(express.json());
    // Attach tenant context
    app.use((req, res, next) => {
      req.tenant = { id: testTenantId };
      next();
    });
    app.use('/api/departments', departmentRoutes);
    app.use('/api/services', servicesRouter);

    await new Promise((resolve) => {
      server = http.createServer(app).listen(0, () => {
        const port = server.address().port;
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  after(async () => {
    if (server) await new Promise((r) => server.close(r));
    // Cleanup created test records
    await db.query(`DELETE FROM activity_logs WHERE user_id = $1`, [superAdminUser.id]);
    await db.query(`DELETE FROM users WHERE id = $1`, [superAdminUser.id]);
  });

  it('1. GET /api/departments/plan-quota returns accurate plan capacities and unlimited services', async () => {
    const res = await fetch(`${baseUrl}/api/departments/plan-quota`, {
      headers: { Authorization: `Bearer ${superAdminToken}` }
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.ok(data.plan, 'Plan details returned');
    assert.ok(data.usage, 'Usage metrics returned');
    assert.ok(data.remaining, 'Remaining quotas returned');
    assert.equal(data.servicesLimit, 'unlimited', 'Services are unlimited');
  });

  it('2. POST /api/departments rejects when Department Admin is missing (Admin is MANDATORY)', async () => {
    const res = await fetch(`${baseUrl}/api/departments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${superAdminToken}`
      },
      body: JSON.stringify({
        name: `Test Fleet No Admin ${Date.now()}`
        // admin is intentionally missing
      })
    });
    assert.equal(res.status, 400);
    const err = await res.json();
    assert.match(err.error, /Department Admin is mandatory/i);
  });

  let createdDeptId;
  let createdAdminUser;

  it('3. POST /api/departments succeeds with mandatory admin and optional users inside department', async () => {
    const deptName = `DevOps & Cloud ${Date.now()}`;
    const adminEmail = `admin-devops-${Date.now()}@testcorp.com`;
    const userEmail = `user-devops-${Date.now()}@testcorp.com`;

    const res = await fetch(`${baseUrl}/api/departments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${superAdminToken}`
      },
      body: JSON.stringify({
        name: deptName,
        admin: {
          full_name: 'Aditi DevOps Lead',
          email: adminEmail
        },
        users: [
          {
            full_name: 'Rohan Cloud Engineer',
            email: userEmail
          }
        ]
      })
    });

    assert.equal(res.status, 201);
    const dept = await res.json();
    assert.ok(dept.id, 'Department created with ID');
    assert.equal(dept.name, deptName);
    assert.ok(dept.admin, 'Mandatory Admin returned');
    assert.equal(dept.admin.role, 'dept_admin');
    assert.equal(dept.admin.email, adminEmail);
    assert.ok(Array.isArray(dept.users) && dept.users.length === 1, 'Optional user created');
    assert.equal(dept.users[0].role, 'user');
    assert.equal(dept.users[0].email, userEmail);

    createdDeptId = dept.id;
    createdAdminUser = dept.admin;
  });

  let service1Id, service2Id;

  it('4. POST /api/departments/:id/services allows adding unlimited services to department', async () => {
    const s1Res = await fetch(`${baseUrl}/api/departments/${createdDeptId}/services`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${superAdminToken}`
      },
      body: JSON.stringify({
        name: `AWS Hosting ${Date.now()}`
      })
    });
    assert.equal(s1Res.status, 201);
    const s1 = await s1Res.json();
    service1Id = s1.id;

    const s2Res = await fetch(`${baseUrl}/api/departments/${createdDeptId}/services`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${superAdminToken}`
      },
      body: JSON.stringify({
        name: `Azure Cloud Infra ${Date.now()}`
      })
    });
    assert.equal(s2Res.status, 201);
    const s2 = await s2Res.json();
    service2Id = s2.id;
  });

  it('5. POST /api/departments/:id/service-groups/merge merges services into a group and assigns a single user lead', async () => {
    const groupName = 'Cloud & Hosting Infrastructure';
    const mergeRes = await fetch(`${baseUrl}/api/departments/${createdDeptId}/service-groups/merge`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${superAdminToken}`
      },
      body: JSON.stringify({
        group_name: groupName,
        service_ids: [service1Id, service2Id],
        assigned_user_id: createdAdminUser.id
      })
    });

    assert.equal(mergeRes.status, 200);
    const data = await mergeRes.json();
    assert.equal(data.group_name, groupName);
    assert.equal(data.assigned_user_id, createdAdminUser.id);
    assert.equal(data.services.length, 2);
  });

  it('6. GET /api/services returns the created services with group and assigned user info for renewal dropdown', async () => {
    const res = await fetch(`${baseUrl}/api/services`, {
      headers: { Authorization: `Bearer ${superAdminToken}` }
    });
    assert.equal(res.status, 200);
    const allServices = await res.json();
    const matchedS1 = allServices.find(s => s.id === service1Id);
    assert.ok(matchedS1, 'Service 1 found in global services list');
    assert.equal(matchedS1.group_name, 'Cloud & Hosting Infrastructure');
    assert.equal(matchedS1.assigned_user_id, createdAdminUser.id);
    assert.equal(matchedS1.assigned_user_name, createdAdminUser.full_name);
  });

  it('7. Clean up test department and users', async () => {
    if (testTenantId) {
      await db.query(`UPDATE users SET department_id = NULL, category_id = NULL WHERE tenant_id = $1`, [testTenantId]);
      await db.query(`UPDATE departments SET created_by = NULL WHERE tenant_id = $1`, [testTenantId]);
      await db.query(`DELETE FROM categories WHERE tenant_id = $1`, [testTenantId]);
      await db.query(`DELETE FROM activity_logs WHERE tenant_id = $1`, [testTenantId]);
      await db.query(`DELETE FROM departments WHERE tenant_id = $1`, [testTenantId]);
      await db.query(`DELETE FROM users WHERE tenant_id = $1`, [testTenantId]);
      await db.query(`DELETE FROM platform.tenant_subscriptions WHERE tenant_id = $1`, [testTenantId]);
      await db.query(`DELETE FROM tenants WHERE id = $1`, [testTenantId]);
    }
  });
});
