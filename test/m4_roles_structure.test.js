import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import cookieParser from 'cookie-parser';
import db from '../server/db.js';
import { ensureTestDb } from './setupTestDb.js';
import { resolveTenant } from '../server/middleware/tenant.js';
import { hashPassword } from '../server/utils/passwordPolicy.js';
import { issueSession } from '../server/routes/auth.js';
import { hasCapability, CAPABILITIES } from '../server/auth/permissions.js';

import renewalRoutes from '../server/routes/renewals.js';
import departmentRoutes, { servicesRouter } from '../server/routes/departments.js';
import adminUsersRoutes from '../server/routes/adminUsers.js';
import pricingRoutes from '../server/routes/pricing.js';
import dashboardRoutes from '../server/routes/dashboard.js';
import tenantRoutes from '../server/routes/tenants.js';
import ceoRoutes from '../server/routes/ceo.js';
import supportRoutes from '../server/routes/support.js';

let app;
let server;
let baseUrl;

let testTenant;
let superAdminUser, ceoUser, deptAdminUser1, deptAdminUser2, standardUser1, standardUser2;
let dept1, dept2;
let service1, service2;
let renewal1, renewal2;

before(async () => {
  await ensureTestDb();

  // Create isolated test tenant for M4
  const { rows: [t] } = await db.query(`
    INSERT INTO tenants (slug, company_name, legal_name, country, timezone, currency, id_prefix, status, user_visibility, allow_user_view_cost)
    VALUES ('m4-roles-tenant', 'Apex Cloud Tech', 'Apex Cloud Tech Ltd', 'India', 'Asia/Kolkata', 'INR', 'APEX', 'active', 'service', FALSE)
    ON CONFLICT (slug) DO UPDATE SET user_visibility = 'service', allow_user_view_cost = FALSE
    RETURNING id, slug, company_name, user_visibility, allow_user_view_cost
  `);
  testTenant = t;

  await db.query('DELETE FROM renewals WHERE tenant_id = $1', [testTenant.id]);

  const defaultPasswordHash = await hashPassword('TenantSecurePass123!');

  // Create 2 Departments
  const { rows: [d1] } = await db.query(`
    INSERT INTO departments (tenant_id, name, slug, is_active)
    VALUES ($1, 'Infrastructure M4', 'infrastructure-m4', TRUE)
    ON CONFLICT (tenant_id, slug) DO UPDATE SET is_active = TRUE
    RETURNING id, name
  `, [testTenant.id]);
  dept1 = d1;

  const { rows: [d2] } = await db.query(`
    INSERT INTO departments (tenant_id, name, slug, is_active)
    VALUES ($1, 'CyberSecurity M4', 'cybersecurity-m4', TRUE)
    ON CONFLICT (tenant_id, slug) DO UPDATE SET is_active = TRUE
    RETURNING id, name
  `, [testTenant.id]);
  dept2 = d2;

  // Create 2 Services (Categories)
  const { rows: [s1] } = await db.query(`
    INSERT INTO categories (tenant_id, department_id, name, slug, is_active, default_plan_period, default_notice_days, default_purchase_cost, default_sales_price, target_margin_pct)
    VALUES ($1, $2, 'Cloud Hosting M4', 'cloud-hosting-m4', TRUE, '1 year', 30, 5000.00, 7500.00, 33.33)
    ON CONFLICT (department_id, slug) DO UPDATE SET is_active = TRUE
    RETURNING id, name, default_purchase_cost, default_sales_price
  `, [testTenant.id, dept1.id]);
  service1 = s1;

  const { rows: [s2] } = await db.query(`
    INSERT INTO categories (tenant_id, department_id, name, slug, is_active, default_plan_period, default_notice_days, default_purchase_cost, default_sales_price, target_margin_pct)
    VALUES ($1, $2, 'SOC Monitoring M4', 'soc-monitoring-m4', TRUE, '1 year', 45, 12000.00, 18000.00, 33.33)
    ON CONFLICT (department_id, slug) DO UPDATE SET is_active = TRUE
    RETURNING id, name
  `, [testTenant.id, dept2.id]);
  service2 = s2;

  // Create Users for each of the 4 canonical roles
  const { rows: [sa] } = await db.query(`
    INSERT INTO users (tenant_id, username, email, password, full_name, role, is_active)
    VALUES ($1, 'apex_super_admin', 'superadmin@apex.local', $2, 'Apex Super Admin', 'super_admin', TRUE)
    ON CONFLICT (tenant_id, email) DO UPDATE SET is_active = TRUE, role = 'super_admin'
    RETURNING id, username, email, role, tenant_id, full_name
  `, [testTenant.id, defaultPasswordHash]);
  superAdminUser = sa;

  const { rows: [ceo] } = await db.query(`
    INSERT INTO users (tenant_id, username, email, password, full_name, role, is_active)
    VALUES ($1, 'apex_ceo', 'ceo@apex.local', $2, 'Apex CEO', 'ceo', TRUE)
    ON CONFLICT (tenant_id, email) DO UPDATE SET is_active = TRUE, role = 'ceo'
    RETURNING id, username, email, role, tenant_id, full_name
  `, [testTenant.id, defaultPasswordHash]);
  ceoUser = ceo;

  const { rows: [da1] } = await db.query(`
    INSERT INTO users (tenant_id, username, email, password, full_name, role, is_active, department_id)
    VALUES ($1, 'apex_da_infra', 'da_infra@apex.local', $2, 'DA Infra', 'dept_admin', TRUE, $3)
    ON CONFLICT (tenant_id, email) DO UPDATE SET is_active = TRUE, department_id = $3
    RETURNING id, username, email, role, tenant_id, full_name, department_id
  `, [testTenant.id, defaultPasswordHash, dept1.id]);
  deptAdminUser1 = { ...da1, departmentId: dept1.id };

  const { rows: [da2] } = await db.query(`
    INSERT INTO users (tenant_id, username, email, password, full_name, role, is_active, department_id)
    VALUES ($1, 'apex_da_cyber', 'da_cyber@apex.local', $2, 'DA Cyber', 'dept_admin', TRUE, $3)
    ON CONFLICT (tenant_id, email) DO UPDATE SET is_active = TRUE, department_id = $3
    RETURNING id, username, email, role, tenant_id, full_name, department_id
  `, [testTenant.id, defaultPasswordHash, dept2.id]);
  deptAdminUser2 = { ...da2, departmentId: dept2.id };

  const { rows: [u1] } = await db.query(`
    INSERT INTO users (tenant_id, username, email, password, full_name, role, is_active, department_id, category_id)
    VALUES ($1, 'apex_user_infra', 'user_infra@apex.local', $2, 'User Infra', 'user', TRUE, $3, $4)
    ON CONFLICT (tenant_id, email) DO UPDATE SET is_active = TRUE, department_id = $3, category_id = $4
    RETURNING id, username, email, role, tenant_id, full_name, department_id, category_id
  `, [testTenant.id, defaultPasswordHash, dept1.id, service1.id]);
  standardUser1 = { ...u1, departmentId: dept1.id, categoryId: service1.id };

  const { rows: [u2] } = await db.query(`
    INSERT INTO users (tenant_id, username, email, password, full_name, role, is_active, department_id, category_id)
    VALUES ($1, 'apex_user_cyber', 'user_cyber@apex.local', $2, 'User Cyber', 'user', TRUE, $3, $4)
    ON CONFLICT (tenant_id, email) DO UPDATE SET is_active = TRUE, department_id = $3, category_id = $4
    RETURNING id, username, email, role, tenant_id, full_name, department_id, category_id
  `, [testTenant.id, defaultPasswordHash, dept2.id, service2.id]);
  standardUser2 = { ...u2, departmentId: dept2.id, categoryId: service2.id };

  // Create renewals with costs and margins
  const { rows: [r1] } = await db.query(`
    INSERT INTO renewals (
      tenant_id, unique_id, client_name, service, renewal_date, value, owner, client_email, sales_email,
      department_id, category_id, purchase_cost, total_purchase_cost, sales_cost, total_sales_cost, profit, status
    ) VALUES (
      $1, 'APEX-1001', 'Acme Systems', 'Cloud Hosting M4', CURRENT_DATE + INTERVAL '45 days', 100000.00, 'User Infra', 'billing@acme.com', 'user_infra@apex.local',
      $2, $3, 60000.00, 60000.00, 100000.00, 100000.00, 40000.00, 'Active'
    ) RETURNING id, unique_id, client_name, purchase_cost, profit
  `, [testTenant.id, dept1.id, service1.id]);
  renewal1 = r1;

  const { rows: [r2] } = await db.query(`
    INSERT INTO renewals (
      tenant_id, unique_id, client_name, service, renewal_date, value, owner, client_email, sales_email,
      department_id, category_id, purchase_cost, total_purchase_cost, sales_cost, total_sales_cost, profit, status
    ) VALUES (
      $1, 'APEX-1002', 'Beta Defense', 'SOC Monitoring M4', CURRENT_DATE + INTERVAL '20 days', 250000.00, 'User Cyber', 'ciso@beta.com', 'user_cyber@apex.local',
      $2, $3, 150000.00, 150000.00, 250000.00, 250000.00, 100000.00, 'Pending Renewal'
    ) RETURNING id, unique_id, client_name, purchase_cost, profit
  `, [testTenant.id, dept2.id, service2.id]);
  renewal2 = r2;

  // Spin up test Express app
  app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api', resolveTenant);

  app.use('/api/renewals', renewalRoutes);
  app.use('/api/departments', departmentRoutes);
  app.use('/api/services', servicesRouter);
  app.use('/api/admin/users', adminUsersRoutes);
  app.use('/api/pricing', pricingRoutes);
  app.use('/api/dashboard', dashboardRoutes);
  app.use('/api/tenants', tenantRoutes);
  app.use('/api/ceo', ceoRoutes);
  app.use('/api/support', supportRoutes);

  await new Promise((resolve) => {
    server = app.listen(0, () => {
      baseUrl = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });
});

after(async () => {
  if (server) await new Promise((r) => server.close(r));
});

test('CEO renewal command returns exact calendar dates from dated PostgreSQL renewals', async () => {
  const response = await fetch(`${baseUrl}/api/ceo/renewals-command`, {
    headers: { Authorization: `Bearer ${issueSession(ceoUser)}`, 'X-Tenant-Slug': testTenant.slug },
  });
  assert.equal(response.status, 200);
  const body = await response.json();
  const { rows: [row] } = await db.query('SELECT renewal_date FROM renewals WHERE id = $1', [renewal2.id]);
  assert.match(row.renewal_date, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(body.highValueRenewals.find(item => item.id === renewal2.id)?.expiry_date, row.renewal_date);
  assert.equal(body.atRiskRenewals.find(item => item.id === renewal2.id)?.expiry_date, row.renewal_date);
});

test('tenant support creates and reads a persisted ticket with the application role', async () => {
  const headers = {
    Authorization: `Bearer ${issueSession(standardUser1)}`,
    'X-Tenant-Slug': testTenant.slug,
    'Content-Type': 'application/json',
  };
  const subject = 'Fixture support permission check';
  const response = await fetch(`${baseUrl}/api/support/tickets`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ subject, description: 'Confirm the initial thread was saved.' }),
  });
  assert.equal(response.status, 201);
  const { id } = await response.json();
  try {
    const list = await fetch(`${baseUrl}/api/support/tickets`, { headers });
    assert.equal(list.status, 200);
    assert.equal((await list.json()).find(ticket => ticket.id === id)?.subject, subject);

    const detail = await fetch(`${baseUrl}/api/support/tickets/${id}`, { headers });
    assert.equal(detail.status, 200);
    assert.equal((await detail.json()).messages[0].body, 'Confirm the initial thread was saved.');
  } finally {
    await db.query('DELETE FROM platform.support_tickets WHERE id = $1', [id]);
  }
});

// Test 1: Canonical Permission Matrix Capabilities (Section 4.1)
test('M4-Permissions: Capability matrix authorizes correctly across CEO, Super Admin, Dept Admin, User', async () => {
  // 1. CEO: Can view renewals/reports, strictly blocked from mutations
  assert.equal(hasCapability(ceoUser, CAPABILITIES.VIEW_RENEWALS_REPORTS), true);
  assert.equal(hasCapability(ceoUser, CAPABILITIES.MANAGE_DEPARTMENTS), false);
  assert.equal(hasCapability(ceoUser, CAPABILITIES.MANAGE_RENEWALS), false);
  assert.equal(hasCapability(ceoUser, CAPABILITIES.MANAGE_BILLING), false);

  // 2. Super Admin: Full control over departments, services, billing, settings
  assert.equal(hasCapability(superAdminUser, CAPABILITIES.MANAGE_DEPARTMENTS), true);
  assert.equal(hasCapability(superAdminUser, CAPABILITIES.MANAGE_BILLING), true);
  assert.equal(hasCapability(superAdminUser, CAPABILITIES.MANAGE_TENANT_SETTINGS), true);

  // 3. Dept Admin: Can manage services and users in own department only
  assert.equal(hasCapability(deptAdminUser1, CAPABILITIES.MANAGE_SERVICES, { targetDepartmentId: dept1.id }), true);
  assert.equal(hasCapability(deptAdminUser1, CAPABILITIES.MANAGE_SERVICES, { targetDepartmentId: dept2.id }), false);
  assert.equal(hasCapability(deptAdminUser1, CAPABILITIES.MANAGE_DEPARTMENTS), false);
  assert.equal(hasCapability(deptAdminUser1, CAPABILITIES.MANAGE_BILLING), false);

  // 4. Standard User: Can manage renewals, but cannot manage departments, services, users, or settings
  assert.equal(hasCapability(standardUser1, CAPABILITIES.MANAGE_RENEWALS), true);
  assert.equal(hasCapability(standardUser1, CAPABILITIES.MANAGE_SERVICES), false);
  assert.equal(hasCapability(standardUser1, CAPABILITIES.MANAGE_DEPARTMENTS), false);
  assert.equal(hasCapability(standardUser1, CAPABILITIES.MANAGE_USERS), false);
});

// Test 2: Field-Level Cost and Margin Visibility (Section 4.4, D-16)
test('M4-CostVisibility: Hides purchase_cost and profit from user role by default, reveals when allowed', async () => {
  const userToken = issueSession(standardUser1);
  const saToken = issueSession(superAdminUser);

  // 1. As user with allow_user_view_cost = false (default):
  const userRenewalRes = await fetch(`${baseUrl}/api/renewals/${renewal1.id}`, {
    headers: {
      Authorization: `Bearer ${userToken}`,
      'X-Tenant-Slug': testTenant.slug,
    },
  });
  assert.equal(userRenewalRes.status, 200);
  const userRenewalData = await userRenewalRes.json();
  assert.equal(userRenewalData.purchase_cost, undefined, 'purchase_cost must be omitted for user role');
  assert.equal(userRenewalData.profit, undefined, 'profit must be omitted for user role');
  assert.ok(userRenewalData.client_name);

  // 2. Pricing catalog as user omits purchase_cost and margin_percent
  const userPricingRes = await fetch(`${baseUrl}/api/pricing`, {
    headers: {
      Authorization: `Bearer ${userToken}`,
      'X-Tenant-Slug': testTenant.slug,
    },
  });
  assert.equal(userPricingRes.status, 200);
  const userPricingItems = await userPricingRes.json();
  for (const item of userPricingItems) {
    assert.equal(item.purchase_cost, undefined, 'purchase_cost must be omitted from pricing catalog');
    assert.equal(item.profit, undefined, 'profit must be omitted from pricing catalog');
    assert.equal(item.margin_percent, undefined, 'margin_percent must be omitted from pricing catalog');
  }

  // 3. Pricing analytics as user is 403 Forbidden
  const userAnalyticsRes = await fetch(`${baseUrl}/api/pricing/analytics`, {
    headers: {
      Authorization: `Bearer ${userToken}`,
      'X-Tenant-Slug': testTenant.slug,
    },
  });
  assert.equal(userAnalyticsRes.status, 403);

  // 4. Super admin can see purchase cost and profit
  const saRenewalRes = await fetch(`${baseUrl}/api/renewals/${renewal1.id}`, {
    headers: {
      Authorization: `Bearer ${saToken}`,
      'X-Tenant-Slug': testTenant.slug,
    },
  });
  assert.equal(saRenewalRes.status, 200);
  const saRenewalData = await saRenewalRes.json();
  assert.equal(Number(saRenewalData.purchase_cost), 60000.00);
  assert.equal(Number(saRenewalData.profit), 40000.00);

  // 5. Super admin enables allow_user_view_cost in tenant settings
  const patchSettingsRes = await fetch(`${baseUrl}/api/tenants/settings`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${saToken}`,
      'X-Tenant-Slug': testTenant.slug,
    },
    body: JSON.stringify({ allow_user_view_cost: true }),
  });
  assert.equal(patchSettingsRes.status, 200);

  // 6. User now can see purchase_cost and profit
  const userRenewalAfterRes = await fetch(`${baseUrl}/api/renewals/${renewal1.id}`, {
    headers: {
      Authorization: `Bearer ${userToken}`,
      'X-Tenant-Slug': testTenant.slug,
    },
  });
  assert.equal(userRenewalAfterRes.status, 200);
  const userRenewalAfterData = await userRenewalAfterRes.json();
  assert.equal(Number(userRenewalAfterData.purchase_cost), 60000.00);
  assert.equal(Number(userRenewalAfterData.profit), 40000.00);

  // Reset setting back to false
  await fetch(`${baseUrl}/api/tenants/settings`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${saToken}`,
      'X-Tenant-Slug': testTenant.slug,
    },
    body: JSON.stringify({ allow_user_view_cost: false }),
  });
});

// Test 3: Configurable Required Fields (Section 4.5, D-15)
test('M4-RequiredFields: Enforces sensible default minimum and supports tenant-customized required fields', async () => {
  const saToken = issueSession(superAdminUser);

  // 1. Default required fields: client_name, service, renewal_date, client_email
  // Creating a renewal without invoice_number or reference_id succeeds!
  const createDefaultRes = await fetch(`${baseUrl}/api/renewals`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${saToken}`,
      'X-Tenant-Slug': testTenant.slug,
    },
    body: JSON.stringify({
      client_name: 'Configurable Fields Inc',
      service: 'Cloud Hosting M4',
      renewal_date: '2027-01-15',
      client_email: 'contact@cfgfields.com',
      department_id: dept1.id,
      category_id: service1.id,
      value: 50000,
    }),
  });
  assert.equal(createDefaultRes.status, 201, 'Should succeed with minimal required fields');
  const created = await createDefaultRes.json();
  assert.ok(created.id);

  // 2. Tenant configures required fields to strictly require invoice_number
  const setRequiredRes = await fetch(`${baseUrl}/api/tenants/settings`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${saToken}`,
      'X-Tenant-Slug': testTenant.slug,
    },
    body: JSON.stringify({
      required_renewal_fields: ['client_name', 'service', 'renewal_date', 'client_email', 'invoice_number'],
    }),
  });
  assert.equal(setRequiredRes.status, 200);

  // 3. Creating without invoice_number now fails with 400 listing missing field
  const createWithoutInvoiceRes = await fetch(`${baseUrl}/api/renewals`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${saToken}`,
      'X-Tenant-Slug': testTenant.slug,
    },
    body: JSON.stringify({
      client_name: 'Missing Invoice Client',
      service: 'Cloud Hosting M4',
      renewal_date: '2027-02-15',
      client_email: 'billing@missinginvoice.com',
      department_id: dept1.id,
      category_id: service1.id,
    }),
  });
  assert.equal(createWithoutInvoiceRes.status, 400);
  const errorData = await createWithoutInvoiceRes.json();
  assert.match(errorData.error, /invoice_number/i);

  // 4. Supplying invoice_number succeeds
  const createWithInvoiceRes = await fetch(`${baseUrl}/api/renewals`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${saToken}`,
      'X-Tenant-Slug': testTenant.slug,
    },
    body: JSON.stringify({
      client_name: 'Valid Invoice Client',
      service: 'Cloud Hosting M4',
      renewal_date: '2027-02-15',
      client_email: 'billing@validinvoice.com',
      invoice_number: 'INV-2026-M4-01',
      department_id: dept1.id,
      category_id: service1.id,
    }),
  });
  assert.equal(createWithInvoiceRes.status, 201);

  // Reset required fields back to default
  await fetch(`${baseUrl}/api/tenants/settings`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${saToken}`,
      'X-Tenant-Slug': testTenant.slug,
    },
    body: JSON.stringify({
      required_renewal_fields: ['client_name', 'service', 'renewal_date', 'client_email'],
    }),
  });
});

// Test 4: Mandatory Profiles Checklist and Last Super Admin Protection (Section 4.3)
test('M4-MandatoryProfiles: Evaluates go-live checklist and forbids deactivating or deleting the last super_admin', async () => {
  const saToken = issueSession(superAdminUser);

  // 1. Checklist evaluates true since testTenant has CEO, super_admin, dept_admin, and user
  const checklistRes = await fetch(`${baseUrl}/api/tenants/checklist`, {
    headers: {
      Authorization: `Bearer ${saToken}`,
      'X-Tenant-Slug': testTenant.slug,
    },
  });
  assert.equal(checklistRes.status, 200);
  const checklist = await checklistRes.json();
  assert.equal(checklist.can_go_live, true);
  assert.equal(checklist.checklist.has_super_admin, true);
  assert.equal(checklist.checklist.has_ceo, true);
  assert.equal(checklist.checklist.has_dept_admin, true);
  assert.equal(checklist.checklist.has_user, true);

  // 2. Attempting to deactivate the only super_admin returns 400
  const deactivateSaRes = await fetch(`${baseUrl}/api/admin/users/${superAdminUser.id}/deactivate`, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${saToken}`,
      'X-Tenant-Slug': testTenant.slug,
    },
  });
  // Since superAdminUser is trying to deactivate own account or is last remaining super admin
  assert.equal(deactivateSaRes.status, 400);
  const deactErr = await deactivateSaRes.json();
  assert.ok(deactErr.error);

  // 3. Attempting to demote the only super_admin returns 400
  const demoteSaRes = await fetch(`${baseUrl}/api/admin/users/${superAdminUser.id}/role`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${saToken}`,
      'X-Tenant-Slug': testTenant.slug,
    },
    body: JSON.stringify({ role: 'user' }),
  });
  assert.equal(demoteSaRes.status, 400);
  const demoteErr = await demoteSaRes.json();
  assert.match(demoteErr.error, /last remaining super_admin/i);
});

// Test 5: Department Archival and User Reassignment Guard (Section 4.2)
test('M4-DepartmentArchival: Prevents deactivating department when active users remain assigned', async () => {
  const saToken = issueSession(superAdminUser);

  // Attempting to deactivate dept1 (which has active user standardUser1 and active renewals)
  const deactivateDeptRes = await fetch(`${baseUrl}/api/departments/${dept1.id}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${saToken}`,
      'X-Tenant-Slug': testTenant.slug,
    },
    body: JSON.stringify({ is_active: false }),
  });
  assert.equal(deactivateDeptRes.status, 400);
  const deptErr = await deactivateDeptRes.json();
  assert.match(deptErr.error, /Cannot deactivate|Cannot archive/i);
});

// Test 6: Category/Services Extension (Section 4.2)
test('M4-ServicesExtension: Supports target margin, plan defaults, and purchase/sales pricing defaults', async () => {
  const saToken = issueSession(superAdminUser);

  // Create new service with explicit financial defaults
  const serviceName = `Managed DevOps ${Date.now()}`;
  const createServiceRes = await fetch(`${baseUrl}/api/departments/${dept1.id}/services`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${saToken}`,
      'X-Tenant-Slug': testTenant.slug,
    },
    body: JSON.stringify({
      name: serviceName,
      default_plan_period: '3 years',
      default_notice_days: 60,
      default_purchase_cost: 25000.00,
      default_sales_price: 35000.00,
      target_margin_pct: 28.57,
    }),
  });
  assert.equal(createServiceRes.status, 201);
  const newService = await createServiceRes.json();
  assert.equal(newService.name, serviceName);
  assert.equal(newService.default_plan_period, '3 years');
  assert.equal(Number(newService.default_notice_days), 60);
  assert.equal(Number(newService.default_purchase_cost), 25000.00);
  assert.equal(Number(newService.default_sales_price), 35000.00);
  assert.equal(Number(newService.target_margin_pct), 28.57);

  // Patch service defaults
  const patchServiceRes = await fetch(`${baseUrl}/api/services/${newService.id}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${saToken}`,
      'X-Tenant-Slug': testTenant.slug,
    },
    body: JSON.stringify({
      default_notice_days: 90,
      target_margin_pct: 35.00,
    }),
  });
  assert.equal(patchServiceRes.status, 200);
  const updatedService = await patchServiceRes.json();
  assert.equal(Number(updatedService.default_notice_days), 90);
  assert.equal(Number(updatedService.target_margin_pct), 35.00);
});
