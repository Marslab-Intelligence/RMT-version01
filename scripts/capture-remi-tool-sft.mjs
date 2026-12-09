// Capture verified, read-only tool trajectories from synthetic PostgreSQL fixtures.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import db from '../server/db.js';
import { TOOLS, listToolsForRole } from '../server/agent/tools/registry.js';

const [source, replay, output, mode] = process.argv.slice(2);
if (!source || !replay || !output || (mode && mode !== '--diverse')) {
  throw new Error('Usage: node scripts/capture-remi-tool-sft.mjs SOURCE REPLAY OUTPUT [--diverse]');
}
const diverse = mode === '--diverse';

const splits = ['train', 'validation', 'test'];
const fixtureTenant = '84be810f-80db-4313-86ce-97428f0f3a77';
const user = { tenantId: fixtureTenant, role: 'super_admin' };
const scope = { user, tenant: { id: fixtureTenant, currency: 'INR' } };
const system = { role: 'system', content: 'You are Remi, a friendly and reliable assistant. Use authorized tools for live data. Report only what verified results support.' };
if (diverse) system.content += ` The workspace currency is ${scope.tenant.currency}. When a result contains several metrics, answer the specific question using the corresponding field. Keep related but different counts separate.`;
const resultDescriptions = {
  summarize_renewals: 'Returns open (all open), at_risk (high or critical and still open), and due_soon (open and due within 30 days).',
  summarize_unpaid_invoices: 'Returns unpaid (invoice count) and outstanding (unpaid balance in workspace currency).',
  search_renewals: 'Returns matching renewal rows. An empty result means there were no matches.',
  list_anomalies: 'Returns the latest open or pending-review anomaly rows.',
};
const tools = listToolsForRole(user, scope.tenant)
  .filter(({ name }) => ['summarize_renewals', 'summarize_unpaid_invoices', 'search_renewals', 'list_anomalies'].includes(name))
  .map(({ name, description, inputSchema }) => ({ type: 'function', function: {
    name, description: diverse ? `${description} ${resultDescriptions[name]}` : description, parameters: inputSchema,
  } }));
const hash = (content) => createHash('sha256').update(content).digest('hex');
const readRows = (content) => content.trim().split('\n').map((line) => JSON.parse(line));
const renewal = 'summarize_renewals';
const finance = 'summarize_unpaid_invoices';
const search = 'search_renewals';
const anomaly = 'list_anomalies';
const call = (name, args = {}) => ({ name, args });
const number = (value) => Number(value).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const names = ({ rows }) => rows.map(({ client_name }) => client_name).join(', ') || 'No matching renewals';
const topic = {
  open: [call(renewal), ({ open }) => `There are ${open} open renewals.`],
  risk: [call(renewal), ({ at_risk }) => `${at_risk} open renewals are high or critical risk.`],
  due: [call(renewal), ({ due_soon }) => `${due_soon} open renewals are due within 30 days.`],
  finance: [call(finance), ({ unpaid, outstanding }) => `${unpaid} unpaid invoices have a total outstanding balance of ₹${number(outstanding)}.`],
  anomalies: [call(anomaly), ({ rows }) => `I found ${rows.length} open or pending-review anomalies in the latest results.`],
};

const imported = new Map([
  ['How many open renewals do we have right now?', 'open'],
  ['How many at-risk renewals do we have right now?', 'risk'],
  ['How many unpaid invoices do we have right now?', 'finance'],
]);

const scenarios = {
  train: [
    ['How many contracts on the renewal list are still open?', 'open'],
    ['Give me the current number of high or critical renewals.', 'risk'],
    ['How many open contracts renew over the next 30 days?', 'due'],
    ['What’s the outstanding invoice count and balance?', 'finance'],
    ['Check the open renewal anomalies.', 'anomalies'],
    ['Open renewal count for the handover, please.', 'open'],
    ['How many active renewals are flagged high or critical?', 'risk'],
    ['What does the upcoming 30-day renewal queue look like by count?', 'due'],
    ['Check how many invoices remain unpaid and what is left to collect.', 'finance'],
    ['Any anomalies that still need review?', 'anomalies'],
    ['How many renewals haven’t closed?', 'open'],
    ['Count renewals that need attention because of their high risk.', 'risk'],
    ['Tell me how many renewal dates are coming up in 30 days.', 'due'],
    ['What is our total outstanding on sent unpaid invoices?', 'finance'],
    ['How many unresolved anomalies show up in the latest list?', 'anomalies'],
    ['Give me the high-risk renewal watchlist.', call(search, { tier: 'high', limit: 5 }), names],
    ['Who is on the critical renewal list?', call(search, { tier: 'critical', limit: 5 }), names],
    ['Find renewals for Lumen Test.', call(search, { q: 'Lumen Test', limit: 5 }), names],
    ['Are there renewals for Paper Comet?', call(search, { q: 'Paper Comet', limit: 5 }), names],
  ],
  validation: [
    ['For the weekly check-in, report how many renewals are open.', 'open'],
    ['Count the urgent and elevated renewals together.', 'risk'],
    ['How big is the renewal deadline queue for the next month, using a 30-day window?', 'due'],
    ['Give accounts receivable the unpaid invoice count and remaining amount.', 'finance'],
    ['Show the number of unresolved entries in the renewal exception list.', 'anomalies'],
    ['Look up Meridian Test in renewals.', call(search, { q: 'Meridian Test', limit: 5 }), names],
  ],
  test: [
    ['I’m handing off tomorrow. How many renewal records are still in progress overall?', 'open'],
    ['We need a headcount for renewals classified in the top two risk bands. What is it?', 'risk'],
    ['I need to schedule reviews for the coming 30 days. How many open renewal dates fall in that window?', 'due'],
    ['Before I reconcile the ledger, how many sent invoices are still unpaid and what balance remains?', 'finance'],
    ['Has the exception queue cleared? Count the anomalies that still need attention.', 'anomalies'],
    ['I can only call critical clients this afternoon. Which ones appear on the renewal list?', call(search, { tier: 'critical', limit: 5 }), names],
    ['Can you find any renewal under Orchid Test?', call(search, { q: 'Orchid Test', limit: 5 }), names],
    ['I’m checking a spelling from a handover. Is Ghost Lantern on our renewal list?', call(search, { q: 'Ghost Lantern', limit: 5 }), names],
  ],
};

if (diverse) {
  scenarios.train.push(
    ['How many of the open renewals are actually due within 30 days? Give just that count.', 'due'],
    ['Tell me the number of high or critical risks among the open renewals.', 'risk'],
    ['For the onboarding handover, list just the open renewal count across all risk tiers.', 'open'],
    ['Give the figure for due-soon renewals for planning, even if the open count is larger.', 'due'],
    ['For the invoice summary, give the number still unpaid and the balance using the workspace currency.', 'finance'],
    ['What are the open and due-within-30-days counts? Keep the two figures separate.', call(renewal),
      ({ open, due_soon }) => `There are ${open} open renewals. Of those, ${due_soon} are due within 30 days.`],
    ['What are the open renewal count and the high-or-critical subset?', call(renewal),
      ({ open, at_risk }) => `There are ${open} open renewals, including ${at_risk} at high or critical risk.`],
    ['Check renewals for the client called Static Pebble.', call(search, { q: 'Static Pebble', limit: 5 }), names],
  );
  scenarios.test = [
    ['I need the portfolio size for an all-hands slide. What’s the total count of unsettled renewals?', 'open'],
    ['I’m sizing the escalation meeting. Give the number of in-progress renewals tagged high or critical.', 'risk'],
    ['For staffing, how many renewal dates are on the calendar in the next 30 days among items that are still open?', 'due'],
    ['I’m forecasting collections. How many invoices still carry an unpaid balance, and what is the balance in our currency?', 'finance'],
    ['Give the number of renewal exceptions sitting in open or review status.', 'anomalies'],
    ['Which companies are marked critical in the renewals tracker?', call(search, { tier: 'critical', limit: 5 }), names],
    ['Could you pull up renewals under Juniper Test?', call(search, { q: 'Juniper Test', limit: 5 }), names],
    ['Do the renewal records have an account named Indigo Flare?', call(search, { q: 'Indigo Flare', limit: 5 }), names],
  ];
}

function asJsonl(rows) {
  return rows.map((row) => JSON.stringify(row)).join('\n') + '\n';
}

async function fixture(client, index, variant = 0) {
  await client.query('TRUNCATE pg_temp.renewals, pg_temp.renewal_risk, pg_temp.renewal_anomalies');
  const count = 5 + index + variant;
  const labels = ['Lumen Test', 'Meridian Test', diverse ? 'Juniper Test' : 'Orchid Test'];
  for (let i = 1; i <= count; i++) {
    await client.query(`INSERT INTO pg_temp.renewals VALUES
      ($1, $2, $3, $4, 'Support', CURRENT_DATE + $5::int, 10000, $6, false, $7, 'No', $8, $9, CURRENT_DATE - 7)`,
    [i, fixtureTenant, `SYNTH-${i}`, i === 1 ? labels[index] : `Example Account ${i}`,
      variant ? (i % (2 + variant % 2) === 0 ? 3 + i : 35 + i) : i * (4 + index),
      i >= count - (variant === 3 ? 1 : 0) ? 'renewed' : 'pending',
      (i + (variant === 3 ? 1 : 0)) % 2 === 0 ? 'Sent' : 'Not', 500 * i, 50 * (1 + index + variant)]);
    if (i === 1 || (variant ? (i + variant) % 2 === 0 && i < count - 1 : i <= index + 2)) {
      await client.query('INSERT INTO pg_temp.renewal_risk VALUES ($1, $2, $3, $4)',
        [i, fixtureTenant, i === 1 ? 'critical' : 'high', i === 1 ? 95 : 80]);
      await client.query(`INSERT INTO pg_temp.renewal_anomalies VALUES ($1, $2, $1, 'DATA_QUALITY', 'medium',
        'Missing synthetic contact', 'Check the test record', 'open', now())`, [i, fixtureTenant]);
    }
  }
}

const sourceBytes = Object.fromEntries(await Promise.all(splits.map(async (split) => [
  split, await readFile(join(source, `${split}.jsonl`), 'utf8'),
])));
const sourceRows = Object.fromEntries(splits.map((split) => [split, readRows(sourceBytes[split])]));
for (const row of sourceRows.train) {
  const prompt = row.messages.find(({ role }) => role === 'user')?.content;
  if (imported.has(prompt)) scenarios.train.unshift([prompt, imported.get(prompt)]);
}

const datasets = {};
const expected = [];
const client = await db.connect();
try {
  await client.query('BEGIN');
  await client.query(`
    CREATE TEMP TABLE renewals (id int, tenant_id uuid, unique_id text, client_name text,
      service text, renewal_date date, value numeric, renewal_confirmation text, is_deleted bool,
      invoice_status text, payment_status text, invoice_value numeric, payment_amount numeric, invoice_sent_date date)
      ON COMMIT DROP;
    CREATE TEMP TABLE renewal_risk (renewal_id int, tenant_id uuid, tier text, score int) ON COMMIT DROP;
    CREATE TEMP TABLE renewal_anomalies (id int, tenant_id uuid, renewal_id int, type text,
      severity text, title text, recommendation text, status text, detected_at timestamptz) ON COMMIT DROP;
  `);
  for (const [index, split] of splits.entries()) {
    await fixture(client, index, diverse && index > 0 ? index + 3 : 0);
    datasets[split] = [];
    for (const [offset, [prompt, specification, format]] of scenarios[split].entries()) {
      if (diverse && split === 'train') await fixture(client, index, offset % 4);
      const [tool, render] = typeof specification === 'string' ? topic[specification] : [specification, format];
      if (TOOLS[tool.name]?.risk !== 'read' || !tools.some(({ function: fn }) => fn.name === tool.name)) {
        throw new Error(`Capture requires an approved read tool: ${tool.name}`);
      }
      const result = await TOOLS[tool.name].run(tool.args, { ...scope, db: client });
      const id = `capture_${split}_${offset + 1}`;
      const answer = render(result);
      datasets[split].push({
        tools,
        messages: [system, { role: 'user', content: prompt },
          { role: 'assistant', content: '', tool_calls: [{ id, type: 'function', function: { name: tool.name, arguments: tool.args } }] },
          { role: 'tool', tool_call_id: id, content: JSON.stringify(result) },
          { role: 'assistant', content: answer }],
        masked_assistant_indices: [],
      });
      if (split === 'test') expected.push({ id, prompt, tool, result, answer });
    }
  }
} finally {
  try { await client.query('ROLLBACK'); }
  finally {
    await client.release();
    await db.end();
  }
}

const captured = Object.fromEntries(splits.map((split) => [split, datasets[split].length]));
const replayHashes = {};
for (const [split, limit] of [['train', 24], ['validation', 6]]) {
  const corpus = await readFile(join(replay, `${split}.jsonl`), 'utf8');
  const rows = readRows(corpus);
  replayHashes[split] = hash(corpus);
  if (rows.length < limit) throw new Error('Not enough previously audited replay rows');
  for (let index = 0; index < limit; index++) {
    const row = rows[Math.floor(index * rows.length / limit)];
    datasets[split].push({ messages: row.messages, masked_assistant_indices: row.masked_assistant_indices });
  }
}
const seen = new Set();
for (const row of splits.flatMap((split) => datasets[split])) {
  const prompt = row.messages.find(({ role }) => role === 'user').content.toLowerCase().trim();
  if (seen.has(prompt)) throw new Error('Duplicate prompt in the captured and replay splits');
  seen.add(prompt);
}
await mkdir(output, { mode: 0o700 });
const files = Object.fromEntries(splits.map((split) => [split, asJsonl(datasets[split])]));
for (const split of splits) await writeFile(join(output, `${split}.jsonl`), files[split], { mode: 0o600 });
await writeFile(join(output, 'tool-evaluation.jsonl'), asJsonl(expected), { mode: 0o600 });
await writeFile(join(output, 'audit.json'), JSON.stringify({
  captured, replay: { train: 24, validation: 6 }, diverse_fixtures: diverse,
  supplied: Object.fromEntries(splits.map((split) => [
    split, { rows: sourceRows[split].length, sha256: hash(sourceBytes[split]),
      prompts_reused: split === 'train' ? imported.size : 0 },
  ])),
  replay_sha256: replayHashes,
  prepared_sha256: Object.fromEntries(splits.map((split) => [split, hash(files[split])])),
  fixture: 'Synthetic PostgreSQL temporary tables. Existing Remi registry executed in a rolled-back transaction.',
  caveats: ['Supplied fictional tool results were excluded.', 'Validation and held-out fixtures cover four read-only tools.',
    'These examples do not teach downloadable artifact generation or establish broad generalization.'],
}, null, 2) + '\n', { mode: 0o600 });
