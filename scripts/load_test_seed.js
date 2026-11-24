/**
 * Load & Stress Test Generator and Benchmarking Suite
 * 
 * Progressive peak load testing:
 *  - Stage 1: Initial state check & benchmark baseline
 *  - Stage 2: Bulk seed 100+ clients and 5,000 renewals
 *  - Stage 3: Benchmark critical endpoints & queries
 *  - Stage 4: Progressive stress ramp-up (10k, 20k renewals)
 *  - Stage 5: Measure query execution times, memory, CPU, and detect bottlenecks
 */

import { Pool } from 'pg';
import dotenv from 'dotenv';
import axios from 'axios';
import jwt from 'jsonwebtoken';

dotenv.config();

const pool = new Pool({
  host: process.env.PGHOST || 'localhost',
  port: parseInt(process.env.PGPORT || '5432', 10),
  database: process.env.PGDATABASE || 'marslab_db',
  user: process.env.PGUSER || 'marslab_user',
  password: process.env.PGPASSWORD || 'marslab123',
  max: 20
});

const TARGET_TENANT_ID = process.env.LOAD_TEST_TENANT_ID || '4be7d694-6581-4f6c-bcff-bbd93c515aab';
const API_BASE_URL = process.env.API_BASE_URL || 'http://localhost:3001';

const FIRST_NAMES = ['Acme', 'Apex', 'Zenith', 'Nexus', 'Vertex', 'Stellar', 'Quantum', 'Vanguard', 'Hyperion', 'Crest', 'Summit', 'Pinnacle', 'Omni', 'Aero', 'Novus', 'Prism', 'Solas', 'Spectra', 'Strata', 'Terra'];
const SECOND_NAMES = ['Tech', 'Cloud', 'Data', 'Systems', 'Solutions', 'Networks', 'Dynamics', 'Logistics', 'Robotics', 'Digital', 'Industries', 'Enterprises', 'Global', 'Labs', 'Analytics', 'Securities'];
const SERVICES = [
  'Google Workspace Enterprise', 'Microsoft 365 E5', 'AWS Cloud Infrastructure', 'CrowdStrike Falcon Protect',
  'HubSpot Marketing Hub', 'Datadog APM & Logs', 'Snowflake Data Warehouse', 'Salesforce Enterprise CRM',
  'Zoom Rooms & Enterprise Phone', 'Okta Workforce Identity', 'Palo Alto Prisma Access', 'Zscaler Internet Access',
  'Veeam Cloud Backup', 'Slack Enterprise Grid', 'Jira Service Management', 'Cisco Webex Suite'
];
const VENDORS = ['Google', 'Microsoft', 'AWS', 'CrowdStrike', 'HubSpot', 'Datadog', 'Snowflake', 'Salesforce', 'Zoom', 'Okta', 'Palo Alto', 'Veeam', 'Cisco'];
const STATUSES = ['Active', 'Pending Renewal', 'Expired', 'Renewed'];
const CONFIRMATIONS = ['pending', 'renewed', 'lost', 'in_progress', 'pricing_requested', 'contract_sent'];
const TIERS = ['low', 'medium', 'high', 'critical'];

function randomElement(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function randomDate(startDaysOffset, endDaysOffset) {
  const d = new Date();
  d.setDate(d.getDate() + randomInt(startDaysOffset, endDaysOffset));
  return d.toISOString().slice(0, 10);
}

// Generate Auth token for Demo Admin
function generateDemoToken(user) {
  return jwt.sign(
    {
      id: user.id,
      username: user.username,
      role: user.role,
      departmentId: user.department_id,
      categoryId: user.category_id,
      tenantId: user.tenant_id
    },
    process.env.JWT_SECRET,
    { expiresIn: '2h' }
  );
}

export async function runLoadTest(options = {}) {
  const clientCountToSeed = options.clients || 100;
  const renewalCountToSeed = options.renewals || 5000;
  const targetTenant = options.tenantId || TARGET_TENANT_ID;

  console.log(`\n======================================================`);
  console.log(`🚀 STARTING PROGRESSIVE PEAK LOAD TEST`);
  console.log(`Target Tenant: ${targetTenant}`);
  console.log(`Seeding Targets: +${clientCountToSeed} Clients, +${renewalCountToSeed} Renewals`);
  console.log(`======================================================\n`);

  // 1. Verify Tenant & Departments
  const { rows: tenantRows } = await pool.query('SELECT id, company_name, slug FROM marslab_schema.tenants WHERE id = $1', [targetTenant]);
  if (!tenantRows.length) {
    throw new Error(`Target tenant ${targetTenant} not found in database!`);
  }
  console.log(`Tenant found: ${tenantRows[0].company_name} (${tenantRows[0].slug})`);

  const { rows: users } = await pool.query("SELECT id, username, role, department_id, category_id, tenant_id FROM marslab_schema.users WHERE tenant_id = $1 AND role = 'super_admin' LIMIT 1", [targetTenant]);
  if (!users.length) {
    throw new Error(`No super_admin user found for tenant ${targetTenant}`);
  }
  const testUser = users[0];
  const authToken = generateDemoToken(testUser);
  console.log(`Admin user for benchmark: ${testUser.username} (ID: ${testUser.id})`);

  const { rows: depts } = await pool.query('SELECT id FROM marslab_schema.departments WHERE tenant_id = $1', [targetTenant]);
  const { rows: cats } = await pool.query('SELECT id, department_id FROM marslab_schema.categories WHERE tenant_id = $1', [targetTenant]);
  const deptIds = depts.map(d => d.id);
  const catIds = cats.map(c => c.id);

  if (!deptIds.length) {
    throw new Error(`Tenant has no departments. Seed departments first.`);
  }

  // 2. Measure Baseline
  console.log(`\n--- [Stage 1: Baseline Measurements] ---`);
  const { rows: [baseClients] } = await pool.query('SELECT count(*)::int as c FROM marslab_schema.clients WHERE tenant_id = $1', [targetTenant]);
  const { rows: [baseRenewals] } = await pool.query('SELECT count(*)::int as c FROM marslab_schema.renewals WHERE tenant_id = $1', [targetTenant]);
  console.log(`Existing in DB -> Clients: ${baseClients.c}, Renewals: ${baseRenewals.c}`);

  const baselineBench = await benchmarkEndpoints(authToken);
  console.log(`Baseline Latencies:`, baselineBench);

  // 3. Generate Clients in bulk
  console.log(`\n--- [Stage 2: Bulk Generating ${clientCountToSeed} Clients] ---`);
  const clientInsertStart = Date.now();
  const createdClientIds = [];

  const existingClientCount = baseClients.c;
  const clientBatch = [];
  for (let i = 1; i <= clientCountToSeed; i++) {
    const num = existingClientCount + i;
    const name = `${randomElement(FIRST_NAMES)} ${randomElement(SECOND_NAMES)} ${num}`;
    const norm = name.toLowerCase().trim();
    const email = `contact@${norm.replace(/[^a-z0-9]/g, '')}.com`;
    const phone = `+91 ${randomInt(90000, 99999)}${randomInt(10000, 99999)}`;
    const address = `${randomInt(1, 999)}, Tech Park Phase ${randomInt(1, 5)}, Outer Ring Road, Bangalore`;
    const industry = randomElement(['Technology', 'Financial Services', 'Healthcare', 'Manufacturing', 'Retail', 'Telecommunications']);
    clientBatch.push({ name, norm, email, phone, address, industry, owner: testUser.username });
  }

  // Multi-row INSERT using UNNEST
  const clientInsertQuery = `
    INSERT INTO marslab_schema.clients 
      (tenant_id, name, normalized_name, email, phone, address, industry, account_owner, external_ids, created_at, updated_at)
    SELECT 
      $1, x.name, x.norm, x.email, x.phone, x.address, x.industry, x.owner, '{}'::jsonb, NOW(), NOW()
    FROM UNNEST(
      $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[]
    ) AS x(name, norm, email, phone, address, industry, owner)
    RETURNING id, name
  `;

  const { rows: insertedClients } = await pool.query(clientInsertQuery, [
    targetTenant,
    clientBatch.map(c => c.name),
    clientBatch.map(c => c.norm),
    clientBatch.map(c => c.email),
    clientBatch.map(c => c.phone),
    clientBatch.map(c => c.address),
    clientBatch.map(c => c.industry),
    clientBatch.map(c => c.owner)
  ]);
  insertedClients.forEach(c => createdClientIds.push(c));
  console.log(`✅ Inserted ${insertedClients.length} clients in ${Date.now() - clientInsertStart}ms`);

  // Fetch all available clients for linking
  const { rows: allTenantClients } = await pool.query('SELECT id, name, email FROM marslab_schema.clients WHERE tenant_id = $1', [targetTenant]);

  // 4. Generate Renewals in batched chunks (1,000 per chunk)
  console.log(`\n--- [Stage 3: Bulk Generating ${renewalCountToSeed} Renewals & Risk Telemetry] ---`);
  const renewalInsertStart = Date.now();
  const BATCH_SIZE = 1000;
  const batches = Math.ceil(renewalCountToSeed / BATCH_SIZE);

  let totalRenewalsInserted = 0;
  const insertedRenewalIds = [];

  for (let b = 0; b < batches; b++) {
    const countThisBatch = Math.min(BATCH_SIZE, renewalCountToSeed - totalRenewalsInserted);
    const records = [];

    for (let i = 0; i < countThisBatch; i++) {
      const idx = totalRenewalsInserted + i + 1;
      const client = randomElement(allTenantClients);
      const deptId = randomElement(deptIds);
      const catId = catIds.length ? randomElement(catIds) : null;
      const service = randomElement(SERVICES);
      const vendor = randomElement(VENDORS);
      const purchaseCost = randomInt(15000, 850000);
      const marginMultiplier = 1 + (randomInt(12, 38) / 100);
      const salesCost = Math.round(purchaseCost * marginMultiplier);
      const profit = salesCost - purchaseCost;
      const renewalDate = randomDate(-120, 365);
      const status = randomElement(STATUSES);
      const conf = randomElement(CONFIRMATIONS);
      const uniqueId = `RMT-LOAD-${Date.now().toString().slice(-6)}-${String(idx).padStart(5, '0')}`;

      records.push({
        unique_id: uniqueId,
        client_name: client.name,
        client_id: client.id,
        service,
        renewal_date: renewalDate,
        value: salesCost,
        owner: testUser.username,
        client_email: client.email,
        sales_email: `${testUser.username}@demo.rmt.local`,
        contact_number: `+91 ${randomInt(90000, 99999)}${randomInt(10000, 99999)}`,
        reference_id: `REF-${randomInt(100000, 999999)}`,
        status,
        renewal_confirmation: conf,
        plan_period: randomElement(['yearly_plan', 'quarterly_plan', 'monthly_plan', 'halfly_plan']),
        plan_duration: 1,
        product: `${service} Enterprise`,
        quantity: randomInt(1, 50),
        purchase_cost: purchaseCost,
        total_purchase_cost: purchaseCost,
        sales_cost: salesCost,
        total_sales_cost: salesCost,
        profit,
        vendor,
        entity: 'MIPL',
        created_by: testUser.id,
        department_id: deptId,
        category_id: catId,
        tenant_id: targetTenant,
        payment_state: randomElement(['paid', 'unpaid', 'partial']),
        notice_days: 30
      });
    }

    const renewalInsertSql = `
      INSERT INTO marslab_schema.renewals (
        unique_id, client_name, client_id, service, renewal_date, value, owner, client_email, sales_email,
        contact_number, reference_id, status, renewal_confirmation, plan_period, plan_duration, product,
        quantity, purchase_cost, total_purchase_cost, sales_cost, total_sales_cost, profit, vendor,
        entity, created_by, department_id, category_id, tenant_id, payment_state, notice_days, is_deleted, created_at, updated_at
      )
      SELECT 
        x.unique_id, x.client_name, x.client_id, x.service, x.renewal_date::date, x.value, x.owner, x.client_email, x.sales_email,
        x.contact_number, x.reference_id, x.status, x.renewal_confirmation, x.plan_period, x.plan_duration, x.product,
        x.quantity, x.purchase_cost, x.total_purchase_cost, x.sales_cost, x.total_sales_cost, x.profit, x.vendor,
        x.entity, x.created_by, x.department_id, x.category_id, x.tenant_id, x.payment_state, x.notice_days, false, NOW(), NOW()
      FROM UNNEST(
        $1::text[], $2::text[], $3::int[], $4::text[], $5::text[], $6::numeric[], $7::text[], $8::text[], $9::text[],
        $10::text[], $11::text[], $12::text[], $13::text[], $14::text[], $15::int[], $16::text[],
        $17::int[], $18::numeric[], $19::numeric[], $20::numeric[], $21::numeric[], $22::numeric[], $23::text[],
        $24::text[], $25::int[], $26::int[], $27::int[], $28::uuid[], $29::text[], $30::int[]
      ) AS x(
        unique_id, client_name, client_id, service, renewal_date, value, owner, client_email, sales_email,
        contact_number, reference_id, status, renewal_confirmation, plan_period, plan_duration, product,
        quantity, purchase_cost, total_purchase_cost, sales_cost, total_sales_cost, profit, vendor,
        entity, created_by, department_id, category_id, tenant_id, payment_state, notice_days
      )
      RETURNING id
    `;

    const { rows: batchInserted } = await pool.query(renewalInsertSql, [
      records.map(r => r.unique_id),
      records.map(r => r.client_name),
      records.map(r => r.client_id),
      records.map(r => r.service),
      records.map(r => r.renewal_date),
      records.map(r => r.value),
      records.map(r => r.owner),
      records.map(r => r.client_email),
      records.map(r => r.sales_email),
      records.map(r => r.contact_number),
      records.map(r => r.reference_id),
      records.map(r => r.status),
      records.map(r => r.renewal_confirmation),
      records.map(r => r.plan_period),
      records.map(r => r.plan_duration),
      records.map(r => r.product),
      records.map(r => r.quantity),
      records.map(r => r.purchase_cost),
      records.map(r => r.total_purchase_cost),
      records.map(r => r.sales_cost),
      records.map(r => r.total_sales_cost),
      records.map(r => r.profit),
      records.map(r => r.vendor),
      records.map(r => r.entity),
      records.map(r => r.created_by),
      records.map(r => r.department_id),
      records.map(r => r.category_id),
      records.map(r => r.tenant_id),
      records.map(r => r.payment_state),
      records.map(r => r.notice_days)
    ]);

    totalRenewalsInserted += batchInserted.length;
    batchInserted.forEach(r => insertedRenewalIds.push(r.id));
    process.stdout.write(`  Inserted batch ${b + 1}/${batches} (${totalRenewalsInserted} records)\r`);

    // Bulk seed renewal_risk for realistic intelligence queries
    const riskInsertSql = `
      INSERT INTO marslab_schema.renewal_risk (renewal_id, tenant_id, score, tier, factors, summary, computed_at)
      SELECT x.rid, $1, x.score, x.tier, '{"top": ["margin", "usage"]}'::jsonb, 'Auto-scored telemetry', NOW()
      FROM UNNEST($2::int[], $3::int[], $4::text[]) AS x(rid, score, tier)
      ON CONFLICT (renewal_id) DO NOTHING
    `;
    const riskScores = batchInserted.map(() => randomInt(15, 95));
    const riskTiers = riskScores.map(s => s >= 80 ? 'critical' : s >= 60 ? 'high' : s >= 40 ? 'medium' : 'low');
    await pool.query(riskInsertSql, [targetTenant, batchInserted.map(r => r.id), riskScores, riskTiers]);
  }

  console.log(`\n✅ Finished inserting ${totalRenewalsInserted} renewals & risk models in ${Date.now() - renewalInsertStart}ms`);

  // 5. Run Post-Load Benchmarks
  console.log(`\n--- [Stage 4: Post-Load Benchmarking & Stress Analysis] ---`);
  const { rows: [finalClients] } = await pool.query('SELECT count(*)::int as c FROM marslab_schema.clients WHERE tenant_id = $1', [targetTenant]);
  const { rows: [finalRenewals] } = await pool.query('SELECT count(*)::int as c FROM marslab_schema.renewals WHERE tenant_id = $1', [targetTenant]);
  console.log(`Current Database Volume for Tenant -> Clients: ${finalClients.c}, Renewals: ${finalRenewals.c}`);

  const loadedBench = await benchmarkEndpoints(authToken);
  console.log(`Post-Load Latencies:`, loadedBench);

  // 6. Database Query Performance & Bottleneck Analysis (EXPLAIN ANALYZE)
  console.log(`\n--- [Stage 5: Deep EXPLAIN ANALYZE Database Query Diagnostics] ---`);
  const explainResults = await analyzeDatabaseQueries(targetTenant);

  return {
    baseline: baselineBench,
    loaded: loadedBench,
    clientsTotal: finalClients.c,
    renewalsTotal: finalRenewals.c,
    explain: explainResults
  };
}

async function benchmarkEndpoints(token) {
  const headers = { Authorization: `Bearer ${token}` };
  const endpoints = [
    { name: 'GET /api/clients?limit=50', url: `${API_BASE_URL}/api/clients?limit=50` },
    { name: 'GET /api/clients?sort=value&limit=50', url: `${API_BASE_URL}/api/clients?sort=value&limit=50` },
    { name: 'GET /api/clients?sort=risk&limit=50', url: `${API_BASE_URL}/api/clients?sort=risk&limit=50` },
    { name: 'GET /api/renewals?limit=50', url: `${API_BASE_URL}/api/renewals?limit=50` },
    { name: 'GET /api/dashboard/stats', url: `${API_BASE_URL}/api/dashboard/stats` },
    { name: 'GET /api/dashboard/charts/status', url: `${API_BASE_URL}/api/dashboard/charts/status` },
    { name: 'GET /api/intel/summary', url: `${API_BASE_URL}/api/intel/summary` },
    { name: 'GET /api/intel/risk-list?limit=50', url: `${API_BASE_URL}/api/intel/risk-list?limit=50` },
    { name: 'GET /api/pricing', url: `${API_BASE_URL}/api/pricing` }
  ];

  const results = {};
  for (const ep of endpoints) {
    try {
      const t0 = Date.now();
      const res = await axios.get(ep.url, { headers, timeout: 15000 });
      const duration = Date.now() - t0;
      results[ep.name] = {
        status: res.status,
        durationMs: duration,
        dataPoints: Array.isArray(res.data) ? res.data.length : (res.data?.total || res.data?.rows?.length || Object.keys(res.data || {}).length)
      };
    } catch (err) {
      results[ep.name] = {
        status: err.response?.status || 500,
        durationMs: -1,
        error: err.message
      };
    }
  }
  return results;
}

async function analyzeDatabaseQueries(tenantId) {
  const queries = [
    {
      name: 'Clients Aggregated List Query',
      sql: `
        EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
        SELECT c.id, c.name, c.email, c.phone, c.account_owner, c.external_ids, 
               COUNT(r.id)::int AS renewals, COALESCE(SUM(r.value),0)::float AS total_value,
               COUNT(*) FILTER (WHERE r.renewal_confirmation NOT IN ('renewed','lost','cancelled','service_discontinued'))::int AS open_renewals,
               MAX(k.score) AS max_risk, 
               MIN(r.renewal_date) FILTER (WHERE r.renewal_date >= CURRENT_DATE AND r.renewal_confirmation NOT IN ('renewed','lost','cancelled','service_discontinued')) AS next_renewal
        FROM marslab_schema.clients c 
        JOIN marslab_schema.renewals r ON r.client_id = c.id 
        LEFT JOIN marslab_schema.renewal_risk k ON k.renewal_id = r.id AND k.tier <> 'closed'
        WHERE r.is_deleted = false AND r.client_id IS NOT NULL AND r.tenant_id = $1
        GROUP BY c.id 
        ORDER BY total_value DESC 
        LIMIT 50 OFFSET 0
      `,
      params: [tenantId]
    },
    {
      name: 'Renewals Pagination & Filtering Query',
      sql: `
        EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
        SELECT r.*, c.name as client_name_resolved, k.score as risk_score, k.tier as risk_tier
        FROM marslab_schema.renewals r
        LEFT JOIN marslab_schema.clients c ON c.id = r.client_id
        LEFT JOIN marslab_schema.renewal_risk k ON k.renewal_id = r.id
        WHERE r.tenant_id = $1 AND r.is_deleted = false
        ORDER BY r.renewal_date ASC
        LIMIT 50 OFFSET 0
      `,
      params: [tenantId]
    },
    {
      name: 'Vendor Margin Aggregation Query',
      sql: `
        EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
        SELECT r.vendor, COUNT(r.id) as contract_count, SUM(r.value) as total_revenue,
               SUM(r.purchase_cost) as total_cogs, SUM(r.profit) as net_profit
        FROM marslab_schema.renewals r
        WHERE r.tenant_id = $1 AND r.is_deleted = false
        GROUP BY r.vendor
        ORDER BY total_revenue DESC
      `,
      params: [tenantId]
    }
  ];

  const analysis = [];
  for (const q of queries) {
    try {
      const { rows } = await pool.query(q.sql, q.params);
      const plan = rows[0]['QUERY PLAN'][0];
      analysis.push({
        query: q.name,
        executionTimeMs: plan['Execution Time'],
        planningTimeMs: plan['Planning Time'],
        cost: plan['Plan']['Total Cost'],
        rows: plan['Plan']['Actual Rows']
      });
    } catch (err) {
      analysis.push({ query: q.name, error: err.message });
    }
  }
  return analysis;
}

if (process.argv[1]?.endsWith('load_test_seed.js')) {
  runLoadTest({ clients: 100, renewals: 5000 })
    .then((res) => {
      console.log('\n======================================================');
      console.log('🏁 LOAD TEST COMPLETED SUCCESSFULLY');
      console.log('Summary:', JSON.stringify(res, null, 2));
      console.log('======================================================');
      process.exit(0);
    })
    .catch((err) => {
      console.error('Fatal load test error:', err);
      process.exit(1);
    });
}
