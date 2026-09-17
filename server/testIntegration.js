import dotenv from 'dotenv';
dotenv.config();

const BASE_URL = process.env.API_BASE_URL || 'http://localhost:3001';

async function postJson(endpoint, body, token = null) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(`${BASE_URL}${endpoint}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, ok: res.ok, data };
}

async function getJson(endpoint, token = null) {
  const headers = {};
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(`${BASE_URL}${endpoint}`, {
    method: 'GET',
    headers,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, ok: res.ok, data };
}

async function runIntegrationTests() {
  console.log('================================================================');
  console.log('🧪 RUNNING COMPREHENSIVE ROLE & ANALYTICS INTEGRATION TESTS');
  console.log(`📡 Target Server: ${BASE_URL}`);
  console.log('================================================================\n');

  let passed = 0;
  let failed = 0;

  function assert(condition, message) {
    if (condition) {
      console.log(`  ✅ [PASS] ${message}`);
      passed++;
    } else {
      console.error(`  ❌ [FAIL] ${message}`);
      failed++;
    }
  }

  // Step 1: Check Demo Users List
  console.log('📌 1. Fetching Demo Users List (/api/auth/demo/users)...');
  const demoUsersRes = await getJson('/api/auth/demo/users');
  assert(demoUsersRes.ok && Array.isArray(demoUsersRes.data), 'Demo users list returned successfully');
  const users = demoUsersRes.data;

  // Step 2: Test Each Sales User (Role: 'user')
  const salesUsersToTest = [
    { id: 2, name: 'Rohan Mehta', email: 'sales.demo1@marslab.work', catId: 27, service: 'MS365' },
    { id: 3, name: 'Priya Nair', email: 'sales.demo2@marslab.work', catId: 28, service: 'GWS' },
    { id: 7, name: 'Ranjith Kumar', email: 'ranjithkumar.v@marslab.work', catId: 29, service: 'Storage' },
    { id: 8, name: 'Sakthivel K', email: 'sakthivel.k@marslab.work', catId: 30, service: 'Firewall' },
    { id: 12, name: 'ranjitjh', email: 'ranjith@gmail.com', catId: 50, service: 'testing' },
  ];

  console.log('\n📌 2. Testing Individual Sales User Data Isolation (50 Records Per User)...');
  for (const sUser of salesUsersToTest) {
    console.log(`\n  --- Testing User: ${sUser.name} (${sUser.email}, Category: ${sUser.service}) ---`);
    const loginRes = await postJson('/api/auth/demo/login', { userId: sUser.id });
    assert(loginRes.ok && loginRes.data.token, `Logged in successfully as ${sUser.name}`);

    const token = loginRes.data.token;
    const renRes = await getJson('/api/renewals?limit=100', token);
    assert(renRes.ok, `Retrieved renewals for ${sUser.name}`);

    const renewals = renRes.data.renewals || renRes.data.data || renRes.data;
    const count = Array.isArray(renewals) ? renewals.length : (renRes.data.total || 0);

    assert(count === 50, `${sUser.name} sees EXACTLY 50 records (Received: ${count})`);

    // Verify all records belong strictly to this user's category
    const mismatchedCat = Array.isArray(renewals) ? renewals.filter(r => r.category_id !== sUser.catId) : [];
    assert(mismatchedCat.length === 0, `All 50 records match category_id: ${sUser.catId} (${sUser.service})`);

    // Check visits for this user
    const visitsRes = await getJson('/api/visits/active', token);
    assert(visitsRes.ok, `${sUser.name} active visit endpoint returned 200 OK`);
    if (visitsRes.data && visitsRes.data.id) {
      console.log(`    Active Visit found for ${sUser.name}: Client "${visitsRes.data.client_name}" (${visitsRes.data.status})`);
    }
  }

  // Step 3: Test Department Admins
  console.log('\n📌 3. Testing Department Admin Scoping...');

  // Dept Admin 1: Aditi Sharma (Dept ID: 1 - Software Renewals)
  console.log('\n  --- Dept Admin: Aditi Sharma (Software Renewals - Dept 1) ---');
  const aditiLogin = await postJson('/api/auth/demo/login', { userId: 1 });
  assert(aditiLogin.ok && aditiLogin.data.token, 'Logged in successfully as Aditi Sharma (Dept Admin)');
  const aditiRenRes = await getJson('/api/renewals?limit=300', aditiLogin.data.token);
  const aditiRenewals = aditiRenRes.data.renewals || aditiRenRes.data.data || aditiRenRes.data;
  const aditiCount = Array.isArray(aditiRenewals) ? aditiRenewals.length : (aditiRenRes.data.total || 0);
  assert(aditiCount === 200, `Aditi Sharma sees EXACTLY 200 records (Rohan 50 + Priya 50 + Ranjith 50 + Sakthivel 50). Received: ${aditiCount}`);

  // Dept Admin 2: sanjiv (Dept ID: 14 - testing)
  console.log('\n  --- Dept Admin: sanjiv (testing - Dept 14) ---');
  const sanjivLogin = await postJson('/api/auth/demo/login', { userId: 10 });
  assert(sanjivLogin.ok && sanjivLogin.data.token, 'Logged in successfully as sanjiv (Dept Admin)');
  const sanjivRenRes = await getJson('/api/renewals?limit=300', sanjivLogin.data.token);
  const sanjivRenewals = sanjivRenRes.data.renewals || sanjivRenRes.data.data || sanjivRenRes.data;
  const sanjivCount = Array.isArray(sanjivRenewals) ? sanjivRenewals.length : (sanjivRenRes.data.total || 0);
  assert(sanjivCount === 50, `sanjiv sees EXACTLY 50 records (ranjitjh 50). Received: ${sanjivCount}`);

  // Step 4: Test Super Admin
  console.log('\n📌 4. Testing Super Admin Global Scoping...');
  const superAdminLogin = await postJson('/api/auth/demo/login', { userId: 9 });
  assert(superAdminLogin.ok && superAdminLogin.data.token, 'Logged in successfully as Sameerul Rahman (Super Admin)');
  const superRenRes = await getJson('/api/renewals?limit=300', superAdminLogin.data.token);
  const superRenewals = superRenRes.data.renewals || superRenRes.data.data || superRenRes.data;
  const superCount = Array.isArray(superRenewals) ? superRenewals.length : (superRenRes.data.total || 0);
  assert(superCount === 250, `Super Admin sees ALL 250 records across company. Received: ${superCount}`);

  // Test Visits Tracking History as Admin
  const adminVisitsRes = await getJson('/api/visits/admin/history', superAdminLogin.data.token);
  assert(adminVisitsRes.ok && Array.isArray(adminVisitsRes.data), 'Super Admin successfully retrieved visits history');
  assert(adminVisitsRes.data.length >= 20, `Super Admin sees all logged visits across field teams (Count: ${adminVisitsRes.data.length})`);

  // Step 5: Test CEO Executive Dashboard & High-Risk Analytics
  console.log('\n📌 5. Testing CEO Profile & Analytical Intelligence Integration...');
  const ceoLogin = await postJson('/api/auth/demo/login', { userId: 13 });
  assert(ceoLogin.ok && ceoLogin.data.token, 'Logged in successfully as Executive Leadership (CEO)');
  const ceoToken = ceoLogin.data.token;

  // A. Executive Overview
  console.log('\n  --- Testing CEO Overview (/api/ceo/overview) ---');
  const overviewRes = await getJson('/api/ceo/overview?period=Q3-2026', ceoToken);
  assert(overviewRes.ok, 'CEO Overview endpoint returned 200 OK');
  if (overviewRes.ok) {
    const kpis = overviewRes.data.kpis;
    console.log(`    Company Health Score: ${kpis.companyHealth.value}/100 (${kpis.companyHealth.status})`);
    console.log(`    Revenue in Q3 2026: ₹${Math.round(kpis.revenue.value).toLocaleString('en-IN')}`);
    console.log(`    Profit in Q3 2026:  ₹${Math.round(kpis.profit.value).toLocaleString('en-IN')} (${kpis.profit.marginPct}% margin)`);
    console.log(`    Active Vendors:     ${kpis.activeVendors.value}`);
    console.log(`    Active Products:    ${kpis.activeProducts.value}`);
    console.log(`    At Risk Contracts:  ${kpis.atRiskItems.value}`);
    assert(kpis.revenue.value > 0, 'Overview calculates valid non-zero portfolio revenue');
    assert(kpis.atRiskItems.value > 0, 'Overview identifies high risk items');
  }

  // B. Renewal Command Center (High Risk / Critical Risk & Horizons)
  console.log('\n  --- Testing Renewal Command Center (/api/ceo/renewals-command) ---');
  const commandRes = await getJson('/api/ceo/renewals-command', ceoToken);
  assert(commandRes.ok, 'CEO Command Center endpoint returned 200 OK');
  if (commandRes.ok) {
    const timeline = commandRes.data.timeline;
    console.log(`    Expired Contracts:    ${timeline.expired.count} contracts (₹${Math.round(timeline.expired.value).toLocaleString('en-IN')})`);
    console.log(`    Due within 30 Days:   ${timeline.within30Days.count} contracts (₹${Math.round(timeline.within30Days.value).toLocaleString('en-IN')})`);
    console.log(`    Due within 60 Days:   ${timeline.within60Days.count} contracts (₹${Math.round(timeline.within60Days.value).toLocaleString('en-IN')})`);
    console.log(`    Due within 90 Days:   ${timeline.within90Days.count} contracts (₹${Math.round(timeline.within90Days.value).toLocaleString('en-IN')})`);
    console.log(`    Due within 180 Days:  ${timeline.within180Days.count} contracts (₹${Math.round(timeline.within180Days.value).toLocaleString('en-IN')})`);

    const atRisk = commandRes.data.atRisk || commandRes.data.atRiskRenewals || [];
    console.log(`    At-Risk List Items Count: ${atRisk.length}`);
    const criticalCount = atRisk.filter(r => r.riskLevel === 'Critical').length;
    const highCount = atRisk.filter(r => r.riskLevel === 'High').length;
    console.log(`    -> Critical Risk: ${criticalCount}, High Risk: ${highCount}`);
    assert(atRisk.length > 0, 'Command Center lists at-risk renewals');
    assert(criticalCount > 0, 'Critical risk renewals identified');
    assert(highCount > 0, 'High risk renewals identified');

    const highValue = commandRes.data.highValue || commandRes.data.highValueRenewals || [];
    console.log(`    High-Value Contracts Count: ${highValue.length}`);
    assert(highValue.length > 0, 'High value enterprise accounts listed');
  }

  // C. Vendor Concentration & Risk Matrix
  console.log('\n  --- Testing Vendor Dependency Matrix (/api/ceo/vendors) ---');
  const vendorRes = await getJson('/api/ceo/vendors?period=Q3-2026', ceoToken);
  assert(vendorRes.ok, 'CEO Vendors endpoint returned 200 OK');
  if (vendorRes.ok) {
    console.log(`    Total Active Vendors: ${vendorRes.data.totalVendors}`);
    console.log(`    Matrix Quadrants:`);
    console.log(`      - Critical:  ${vendorRes.data.matrix.critical.length} (${vendorRes.data.matrix.critical.map(v => v.name).join(', ') || 'None'})`);
    console.log(`      - Attention: ${vendorRes.data.matrix.attention.length} (${vendorRes.data.matrix.attention.map(v => v.name).join(', ') || 'None'})`);
    console.log(`      - Monitor:   ${vendorRes.data.matrix.monitor.length} (${vendorRes.data.matrix.monitor.map(v => v.name).join(', ') || 'None'})`);
    console.log(`      - Healthy:   ${vendorRes.data.matrix.healthy.length} (${vendorRes.data.matrix.healthy.map(v => v.name).join(', ') || 'None'})`);
    assert(vendorRes.data.vendors.length > 0, 'Vendors matrix populated');
  }

  // D. Department Performance & Risk Levels
  console.log('\n  --- Testing Department Performance & Risk (/api/ceo/departments) ---');
  const deptRes = await getJson('/api/ceo/departments?period=Q3-2026', ceoToken);
  assert(deptRes.ok, 'CEO Departments endpoint returned 200 OK');
  if (deptRes.ok) {
    deptRes.data.departments.forEach(d => {
      console.log(`    Department: ${d.name} | Renewals: ${d.totalRenewals} | Risk Level: ${d.riskLevel} | Revenue: ₹${Math.round(d.revenue).toLocaleString('en-IN')}`);
    });
    assert(deptRes.data.departments.length > 0, 'Departments list returned');
  }

  // E. Quarterly Historical Trends
  console.log('\n  --- Testing Quarterly Trends (/api/ceo/trends) ---');
  const trendsRes = await getJson('/api/ceo/trends?year=2026', ceoToken);
  assert(trendsRes.ok, 'CEO Trends endpoint returned 200 OK');
  if (trendsRes.ok) {
    trendsRes.data.quarters.forEach(q => {
      console.log(`    ${q.label}: Contracts: ${q.contracts} | Revenue: ₹${Math.round(q.revenue).toLocaleString('en-IN')} | Profit: ₹${Math.round(q.profit).toLocaleString('en-IN')}`);
    });
    assert(trendsRes.data.quarters.some(q => q.contracts > 0), 'Historical quarters contain contract data');
  }

  // F. Dynamic Executive Insights
  console.log('\n  --- Testing Executive Insights (/api/ceo/insights) ---');
  const insightsRes = await getJson('/api/ceo/insights?period=Q3-2026', ceoToken);
  assert(insightsRes.ok, 'CEO Insights endpoint returned 200 OK');
  if (insightsRes.ok) {
    console.log(`    Positive Milestones:   ${insightsRes.data.positiveMilestones.length}`);
    insightsRes.data.positiveMilestones.forEach(m => console.log(`      - [${m.badge}] ${m.title}`));
    console.log(`    Leadership Attention:  ${insightsRes.data.leadershipAttention.length}`);
    insightsRes.data.leadershipAttention.forEach(a => console.log(`      - [${a.badge}] ${a.title} (${a.metric})`));
    assert(insightsRes.data.positiveMilestones.length > 0, 'Positive milestones generated');
    assert(insightsRes.data.leadershipAttention.length > 0, 'Leadership attention risk items generated');
  }

  // Summary
  console.log('\n================================================================');
  console.log(`🏁 INTEGRATION TEST COMPLETE: ${passed} PASSED, ${failed} FAILED`);
  console.log('================================================================\n');

  if (failed > 0) {
    process.exit(1);
  } else {
    process.exit(0);
  }
}

runIntegrationTests().catch(err => {
  console.error('Fatal error during integration test:', err);
  process.exit(1);
});
