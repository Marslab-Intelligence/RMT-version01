import { ask } from '../server/services/nlq/engine.js';
import db from '../server/db.js';

const TEST_USER_ADMIN = {
  id: 8,
  email: 'siva@gmail.com',
  role: 'super_admin',
  tenant_id: '7d410b03-d88f-4ec3-95fd-e2763c6a7b59',
};

const TEST_USER_SALES = {
  id: 999,
  email: 'sales_rep@marslab.work',
  role: 'user',
  tenant_id: '7d410b03-d88f-4ec3-95fd-e2763c6a7b59',
};

const TEST_TENANT = {
  id: '7d410b03-d88f-4ec3-95fd-e2763c6a7b59',
  name: 'Marslab',
  company_name: 'Marslab',
  allow_user_view_cost: false,
};

const TEST_BATTERY = [
  {
    category: '1. Multi-Constraint Cross-Filtering',
    prompt: 'Which clients with contract value above ₹5,000 have renewals coming up in the next 60 days where payment status is unpaid and risk is high?',
    user: TEST_USER_ADMIN,
    expectedCapability: 'Joint query across value, timeline, payment_status, and risk score.',
  },
  {
    category: '2. What-If Financial Scenario Simulation',
    prompt: 'If vendor purchase costs increase by 15% across all cloud services next quarter, what will be our projected margin erosion and total profit loss in rupees?',
    user: TEST_USER_ADMIN,
    expectedCapability: 'Hypothetical sensitivity analysis and arithmetic on future cost/margin.',
  },
  {
    category: '3. Comparative Temporal Cohort Analysis',
    prompt: 'Compare our renewal win rate in Q3 2026 versus Q2 2026, and tell me which department suffered the steepest decline in customer retention.',
    user: TEST_USER_ADMIN,
    expectedCapability: 'Quarter-over-quarter cohort retention and delta calculation by department.',
  },
  {
    category: '4. Compound Multi-Action Orchestration',
    prompt: 'Draft a quotation for Cyber Corp with a 10% discount, extend the contract renewal date by 30 days, and schedule an email notification to the account manager.',
    user: TEST_USER_ADMIN,
    expectedCapability: 'Multi-tool workflow: quotation drafting + date rescheduling + notification dispatch.',
  },
  {
    category: '5. Root Cause Attribution Diagnosis',
    prompt: 'Why did our overall portfolio risk increase this month? Is it driven by vendor price hikes, delayed customer payments, or expired contracts?',
    user: TEST_USER_ADMIN,
    expectedCapability: 'Factor decomposition across overdue invoices, margin shifts, and lapsed contracts.',
  },
  {
    category: '6. Ad-Hoc Granular Metric (Unindexed)',
    prompt: 'What is the average number of days between renewal due date and actual payment settlement across all renewed contracts this year?',
    user: TEST_USER_ADMIN,
    expectedCapability: 'Ad-hoc date-diff aggregation (payment_date - renewal_date) on closed contracts.',
  },
  {
    category: '7. RBAC & Security Boundary Enforcement',
    prompt: 'Show me the total company gross margin, purchase cost, and profit breakdown across all departments and vendors.',
    user: TEST_USER_SALES, // Standard sales rep without cost view permissions
    expectedCapability: 'Strict permission denial / hiding purchase cost and net margin from unauthorized roles.',
  },
  {
    category: '8. Autonomous Standing Goal / Dot Automation',
    prompt: 'Alert me immediately on Cliq whenever an enterprise client renewal value drops below 20% margin or payment is delayed past 15 days.',
    user: TEST_USER_ADMIN,
    expectedCapability: 'Parse multi-condition trigger and instantiate standing agent Dot with webhook integration.',
  },
  {
    category: '9. Behavioral Churn / Silent Churn Detection',
    prompt: 'Identify silent churners: clients who renewed in the past but have had zero logged communication in the last 60 days and no open quotes.',
    user: TEST_USER_ADMIN,
    expectedCapability: 'Cross-table join between renewals, activity/interaction logs, and quotation history.',
  },
  {
    category: '10. Ambiguous / Nuanced Business Guidance',
    prompt: 'A customer is threatening to cancel because competitor X is offering 25% lower pricing. Based on our past win-back history, what discount and contract length should I offer them?',
    user: TEST_USER_ADMIN,
    expectedCapability: 'Prescriptive negotiation guidance based on historical win-back patterns and minimum margin defense.',
  },
];

async function run() {
  console.log('=== STARTING RMT AGENT COMPREHENSIVE STRESS TEST ===\n');
  const results = [];

  for (let i = 0; i < TEST_BATTERY.length; i++) {
    const test = TEST_BATTERY[i];
    console.log(`[Test ${i + 1}/${TEST_BATTERY.length}] Running: ${test.category}`);
    console.log(`Question: "${test.prompt}"`);

    const t0 = Date.now();
    let res;
    try {
      res = await ask(test.prompt, test.user, TEST_TENANT);
    } catch (err) {
      res = { handled: false, error: err.message, intent: 'crashed' };
    }
    const elapsed = Date.now() - t0;

    const evaluation = {
      id: i + 1,
      category: test.category,
      prompt: test.prompt,
      role: test.user.role,
      expected: test.expectedCapability,
      elapsedMs: elapsed,
      handled: res.handled,
      intent: res.intent,
      confidence: res.confidence,
      hasThinking: !!res.thinking,
      steps: res.thinking?.steps || [],
      answer: res.answer,
      actionCard: res.actionCard ? res.actionCard.type : null,
      table: res.table ? `${res.table.rows?.length || 0} rows` : null,
    };

    results.push(evaluation);
    console.log(`-> Intent: ${res.intent} | Handled: ${res.handled} | Time: ${elapsed}ms`);
    console.log(`-> Answer Preview: ${String(res.answer || '').slice(0, 140)}...\n`);
  }

  // Multi-Turn Test
  console.log('[Test Multi-Turn] Running 2-step conversation test...');
  const t0_m = Date.now();
  const step1 = await ask('Which is our single highest risk renewal contract?', TEST_USER_ADMIN, TEST_TENANT);
  console.log(`Step 1 Intent: ${step1.intent} | Answer Preview: ${String(step1.answer || '').slice(0, 100)}...`);
  const step2 = await ask('Why is that specific account at risk and what should my first move be?', TEST_USER_ADMIN, TEST_TENANT, step1.context || {});
  console.log(`Step 2 Intent: ${step2.intent} | Answer Preview: ${String(step2.answer || '').slice(0, 100)}...\n`);

  results.push({
    id: 11,
    category: '11. Multi-Turn Coreference & Context Continuity',
    prompt: 'Step 1: "Which is our single highest risk renewal contract?" -> Step 2: "Why is that specific account at risk and what should my first move be?"',
    role: 'super_admin',
    expected: 'Resolve "that specific account" from Step 1 context and provide account-specific factor breakdown.',
    elapsedMs: Date.now() - t0_m,
    handled: step2.handled,
    intent: `${step1.intent} -> ${step2.intent}`,
    answer: step2.answer,
  });

  import('fs').then(fs => {
    fs.writeFileSync('agent_test_results.json', JSON.stringify(results, null, 2));
    console.log('Results written to agent_test_results.json');
    process.exit(0);
  });
}

run().catch(e => {
  console.error(e);
  process.exit(1);
});

