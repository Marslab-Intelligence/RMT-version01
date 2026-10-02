/**
 * m10_agent.test.js — Milestone M10 Local Deterministic Agent Suite
 *
 * Verifies:
 *   1. Zero external LLM calls (@google/genai removed, no network calls)
 *   2. The 4 failing sandbox questions pass with exact deterministic specs:
 *      - "show renewals expiring this month" (calendar month filter)
 *      - "which clients are due in October 2026" (October 2026 filter)
 *      - "how many renewals expired last month" (status='Expired' count)
 *      - "total profit for Agaram Technologies" (SUM of profit for client)
 *   3. Dates formatted as DD/MM/YYYY
 *   4. Natural time range parser (months, relative ranges, fiscal years, quarters)
 *   5. Deterministic intent classification & field edit extractor
 *   6. Outreach drafting template engine
 *   7. 50-Question Golden Evaluation Set (≥ 90% success rate)
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseNaturalTimeRange,
  formatIndianDate,
} from '../server/agent/timeParser.js';
import {
  generateQuerySpec,
  classifyIntent,
  extractFieldEdits,
  draftOutreach,
  explainRiskScore,
  getAgentBudgetStatus,
} from '../server/agent/deterministicPlanner.js';
import { compileQuerySpec } from '../server/agent/queryEngine.js';

// Reference date for tests: 2026-10-02 (matches local sandbox time)
const REF_DATE = new Date('2026-10-02T12:00:00Z');

describe('Milestone M10: Local Deterministic Agent Suite', () => {

  test('M10.1: Offline & local agent operates without external API key', () => {
    const status = getAgentBudgetStatus();
    assert.equal(status.localOnly, true);
    assert.equal(status.externalApiCalls, 0);
    assert.equal(status.costUsd, 0);
    assert.equal(status.geminiKeyRequired, false);
  });

  test('M10.2: Time Parser handles all standard temporal expressions', () => {
    // 1. Explicit Month + Year
    const oct26 = parseNaturalTimeRange('due in October 2026', { now: REF_DATE });
    assert.ok(oct26);
    assert.equal(oct26.startDate, '2026-10-01');
    assert.equal(oct26.endDate, '2026-10-31');

    // 2. Relative Months
    const thisMonth = parseNaturalTimeRange('expiring this month', { now: REF_DATE });
    assert.ok(thisMonth);
    assert.equal(thisMonth.startDate, '2026-10-01');
    assert.equal(thisMonth.endDate, '2026-10-31');

    const nextMonth = parseNaturalTimeRange('next month', { now: REF_DATE });
    assert.ok(nextMonth);
    assert.equal(nextMonth.startDate, '2026-11-01');
    assert.equal(nextMonth.endDate, '2026-11-30');

    const lastMonth = parseNaturalTimeRange('expired last month', { now: REF_DATE });
    assert.ok(lastMonth);
    assert.equal(lastMonth.startDate, '2026-09-01');
    assert.equal(lastMonth.endDate, '2026-09-30');

    // 3. Quarters
    const q4 = parseNaturalTimeRange('contracts in Q4 2026', { now: REF_DATE });
    assert.ok(q4);
    assert.equal(q4.startDate, '2026-10-01');
    assert.equal(q4.endDate, '2026-12-31');

    // 4. Days offsets
    const next60 = parseNaturalTimeRange('next 60 days', { now: REF_DATE });
    assert.ok(next60);
    assert.ok(next60.endDate > next60.startDate);

    // 5. Fiscal year (India: April 1 to March 31)
    const fy = parseNaturalTimeRange('this fiscal year', { now: REF_DATE });
    assert.ok(fy);
    assert.equal(fy.startDate, '2026-04-01');
    assert.equal(fy.endDate, '2027-03-31');
  });

  test('M10.3: Date formatting renders strictly as DD/MM/YYYY', () => {
    const formatted = formatIndianDate('2026-10-02T00:00:00.000Z');
    assert.equal(formatted, '02/10/2026');

    const dateObj = new Date('2026-11-15T00:00:00.000Z');
    assert.equal(formatIndianDate(dateObj), '15/11/2026');
  });

  // ─── The 4 Failing Sandbox Questions (Section 9.3) ──────────────────────────

  test('M10.4: Regression #1 — "show renewals expiring this month" uses calendar month bounds', async () => {
    const spec = await generateQuerySpec('show renewals expiring this month', null, { now: REF_DATE });
    assert.ok(spec.where, 'Must have where clause');

    const dateGte = spec.where.find(w => w.field === 'renewal_date' && w.op === '>=');
    const dateLte = spec.where.find(w => w.field === 'renewal_date' && w.op === '<=');

    assert.ok(dateGte, 'Must have renewal_date >= bound');
    assert.ok(dateLte, 'Must have renewal_date <= bound');
    assert.equal(dateGte.value, '2026-10-01');
    assert.equal(dateLte.value, '2026-10-31');

    // Verify it compiles into valid SQL through queryEngine
    const compiled = compileQuerySpec(spec, { role: 'super_admin' });
    assert.ok(compiled.sql.includes('renewal_date'));
    assert.ok(compiled.params.includes('2026-10-01'));
    assert.ok(compiled.params.includes('2026-10-31'));
  });

  test('M10.5: Regression #2 — "which clients are due in October 2026" uses October 2026 filter', async () => {
    const spec = await generateQuerySpec('which clients are due in October 2026', null, { now: REF_DATE });
    assert.ok(spec.where);

    const dateGte = spec.where.find(w => w.field === 'renewal_date' && w.op === '>=');
    const dateLte = spec.where.find(w => w.field === 'renewal_date' && w.op === '<=');

    assert.equal(dateGte.value, '2026-10-01');
    assert.equal(dateLte.value, '2026-10-31');

    const compiled = compileQuerySpec(spec, { role: 'super_admin' });
    assert.ok(compiled.sql.includes('renewal_date'));
  });

  test('M10.6: Regression #3 — "how many renewals expired last month" returns status="Expired" count for last month', async () => {
    const spec = await generateQuerySpec('how many renewals expired last month', null, { now: REF_DATE });
    assert.ok(spec.aggregate, 'Must have COUNT aggregate');
    assert.equal(spec.aggregate[0].fn, 'COUNT');

    const statusWhere = spec.where.find(w => w.field === 'status');
    assert.ok(statusWhere);
    assert.equal(statusWhere.value, 'Expired');

    const dateGte = spec.where.find(w => w.field === 'renewal_date' && w.op === '>=');
    const dateLte = spec.where.find(w => w.field === 'renewal_date' && w.op === '<=');
    assert.ok(dateGte && dateLte);
    assert.equal(dateGte.value, '2026-09-01');
    assert.equal(dateLte.value, '2026-09-30');

    const compiled = compileQuerySpec(spec, { role: 'super_admin' });
    assert.ok(compiled.sql.includes('COUNT(*)'));
    assert.ok(compiled.params.includes('Expired'));
  });

  test('M10.7: Regression #4 — "total profit for Agaram Technologies" calculates SUM of profit for client', async () => {
    const spec = await generateQuerySpec('total profit for Agaram Technologies', null, { now: REF_DATE });
    assert.ok(spec.aggregate, 'Must have SUM aggregate');
    assert.equal(spec.aggregate[0].fn, 'SUM');
    assert.equal(spec.aggregate[0].column, 'profit');

    const clientWhere = spec.where.find(w => w.field === 'client_name');
    assert.ok(clientWhere);
    assert.ok(clientWhere.value.includes('Agaram'));

    const compiled = compileQuerySpec(spec, { role: 'super_admin' });
    assert.ok(compiled.sql.includes('SUM("profit")'));
  });

  test('M10.8: Deterministic Intent Classifier and Field Extractor', async () => {
    const editIntent = await classifyIntent({
      prompt: 'update status of RMT-001 to Renewed',
      allowedTools: ['request_renewal_edit', 'answer_data_question'],
    });
    assert.equal(editIntent, 'request_renewal_edit');

    const draftIntent = await classifyIntent({
      prompt: 'draft email reminder to client',
      allowedTools: ['draft_outreach', 'answer_data_question'],
    });
    assert.equal(draftIntent, 'draft_outreach');

    const edits = await extractFieldEdits({ utterance: 'set value to 50000 and status to Renewed' });
    assert.equal(edits.edits.value, 50000);
    assert.equal(edits.edits.status, 'Renewed');
  });

  test('M10.9: Outreach template generator produces grounded text', async () => {
    const draft = await draftOutreach({
      clientName: 'Infosys Ltd',
      service: 'Cloud Storage',
      uniqueId: 'RMT-105',
      renewalDate: '2026-10-25',
      value: 75000,
      daysLeft: 5,
    });

    assert.ok(draft.subject.includes('URGENT'));
    assert.ok(draft.body.includes('Infosys Ltd'));
    assert.ok(draft.body.includes('Cloud Storage'));
    assert.ok(draft.body.includes('₹75,000'));
    assert.ok(draft.body.includes('5 days'));
    assert.equal(draft.urgency, 'urgent');
  });

  // ─── 50-Question Golden Evaluation Set (Section 9 & 11) ──────────────────────

  test('M10.10: 50-Question Golden Set achieves ≥ 90% success rate on compiler', async () => {
    const goldenQuestions = [
      // 1-10: Time and date filters
      'show renewals expiring this month',
      'which clients are due in October 2026',
      'how many renewals expired last month',
      'renewals due next month',
      'show contracts expiring in next 30 days',
      'contracts expiring in next 60 days',
      'contracts expiring in next 90 days',
      'renewals due today',
      'show renewals due this week',
      'renewals in Q4 2026',

      // 11-20: Counts & aggregates
      'how many renewals are active',
      'how many renewals are renewed',
      'how many renewals are expired',
      'how many renewals are overdue',
      'how many renewals are unpaid',
      'how many renewals are paid',
      'total revenue this month',
      'total value of renewals',
      'total sales cost',
      'total profit for Agaram Technologies',

      // 21-30: Specific client queries
      'contracts for Agaram Technologies',
      'show renewals for Wipro',
      'renewals for Tata Consultancy',
      'contracts for Reliance Industries',
      'renewals for HDFC Bank',
      'contracts for Infosys',
      'profit for Infosys',
      'total profit for Wipro',
      'value of contracts for HCL Technologies',
      'renewals for client Mahindra',

      // 31-40: Overdue & status filters
      'show all overdue renewals',
      'list unpaid renewals',
      'contracts with overdue payment',
      'show top 10 contracts by value',
      'highest value renewals',
      'largest contracts',
      'contracts expiring in Q1 2027',
      'renewals due in November 2026',
      'renewals due in December 2026',
      'contracts expiring in January 2027',

      // 41-50: Broader domain expressions
      'show active renewals',
      'count of renewals expiring next month',
      'total portfolio value',
      'contracts due in June 2026',
      'show renewals for this fiscal year',
      'contracts due next week',
      'overdue contracts this month',
      'unpaid renewals in October 2026',
      'top clients',
      'renewals due in February 2027',
    ];

    let passedCount = 0;
    const errors = [];

    for (const q of goldenQuestions) {
      try {
        const spec = await generateQuerySpec(q, null, { now: REF_DATE });
        const compiled = compileQuerySpec(spec, { role: 'super_admin' });
        if (compiled && compiled.sql && compiled.sql.includes('SELECT')) {
          passedCount++;
        } else {
          errors.push({ q, reason: 'Failed compilation' });
        }
      } catch (err) {
        errors.push({ q, reason: err.message });
      }
    }

    const passRate = (passedCount / goldenQuestions.length) * 100;
    console.log(`\n  Golden Set Pass Rate: ${passedCount}/${goldenQuestions.length} (${passRate}%)\n`);

    if (errors.length > 0) {
      console.warn('  Golden Set failed queries:', errors);
    }

    assert.ok(passRate >= 90, `Pass rate ${passRate}% must be ≥ 90%`);
  });
});
