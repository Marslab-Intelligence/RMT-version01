// Natural-language analytics: understands a question, answers it from RMT's own data (never from a model's memory),
// shows its evidence, respects what the asker may see, and suggests sensible follow-ups.
import db from '../../db.js';
import { buildScopeClause } from '../../utils/scope.js';
import { parseNaturalTimeRange } from '../../agent/timeParser.js';
import { marginOf, pct, round } from '../renewalIntel/financeIntel.js';

const inr = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
const lakh = (n) => (n >= 1e7 ? `₹${(n / 1e7).toFixed(2)} crore` : n >= 1e5 ? `₹${(n / 1e5).toFixed(1)} lakh` : inr(n));
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9₹ ]+/g, ' ').replace(/\s+/g, ' ').trim();
const OPEN = `r.renewal_confirmation NOT IN ('renewed','lost','cancelled','service_discontinued')`;
const d10 = (v) => (v ? String(v).slice(0, 10) : '');

// Each intent: patterns (any match scores), optional `needs` guard. Highest score wins; ties go to the first listed.
export const INTENTS = [
  { key: 'help', pats: [/\b(what can you|help me|what do you do|how do i ask|examples?)\b/], w: 3 },
  { key: 'risk_explain', pats: [/\bwhy\b.*\b(risk|risky|critical|high)\b/, /\bexplain\b.*\brisk\b/, /\brisk\b.*\b(for|of)\b/], w: 3, needsClient: true },
  { key: 'next_action', pats: [/\bwhat (should|do) (i|we)\b/, /\bnext (best )?action\b/, /\bwhat'?s next\b/, /\b(my|pending|overdue) (actions?|tasks?|to ?do)\b/, /\bwhat to do\b/], w: 3 },
  { key: 'anomalies', pats: [/\banomal/, /\bduplicate/, /\bunusual\b/, /\bsuspicious\b/, /\bdiscount/, /\bdata quality\b/, /\bmismatch/], w: 3 },
  { key: 'payments', pats: [/\binvoices?\b.*\b(unpaid|pending|overdue|outstanding|due)\b/, /\bunpaid\b/, /\b(unpaid|outstanding|overdue) (invoice|payment|amount)s?\b/, /\bpayments?\b.*\b(pending|late|due|overdue)\b/, /\breceivables?\b/, /\bcollect/, /\bwho (owes|hasn'?t paid)/], w: 3, finance: true },
  { key: 'margin', pats: [/\bmargin/, /\bprofit/, /\bprofitab/, /\bearn/], w: 3, finance: true },
  { key: 'exposure', pats: [/\b(how much|total|sum)\b.*\b(revenue|value|money|amount)\b.*\b(risk|stake|exposed)\b/, /\bat risk\b.*\b(value|revenue|amount|worth)\b/, /\bexposure\b/, /\brevenue at risk\b/], w: 4 },
  { key: 'risk_list', pats: [/\b(high|critical|medium|low)[ -]?risk\b/, /\brisk(y|iest)\b/, /\bat risk\b/, /\bmost likely to (lapse|be lost|churn)\b/, /\bwhich (renewals?|clients?|contracts?)\b.*\b(risk|lose|losing|lapse)\b/], w: 3 },
  { key: 'lapsed', pats: [/\bexpired\b/, /\blapsed\b/, /\boverdue renewals?\b/, /\bmissed\b/, /\bpast due\b/], w: 3 },
  { key: 'win_loss', pats: [/\b(won|win|renewed|retention|retained)\b/, /\b(lost|loss|churn)\b/, /\brenewal rate\b/], w: 2 },
  { key: 'due_list', pats: [/\b(due|expir\w*|renew\w*|coming up|upcoming)\b.*\b(this|next|in the next|within)\b/, /\bwhat'?s due\b/, /\bupcoming\b/, /\bdue (soon|today|this)\b/], w: 3 },
  { key: 'top_n', pats: [/\btop \d+\b/, /\btop (clients?|customers?|services?|vendors?|products?)\b/, /\b(biggest|largest|highest|most valuable)\b/, /\bbest\b.*\b(client|customer|service|vendor)\b/], w: 3 },
  { key: 'client_summary', pats: [/\btell me about\b/, /\babout\b.*\b(client|customer)\b/, /\bsummary (of|for)\b/, /\boverview (of|for)\b/, /\bhow is\b.*\bdoing\b/], w: 2, needsClient: true },
  { key: 'count_value', pats: [/\bhow many\b/, /\bnumber of\b/, /\bcount\b/, /\btotal (value|renewals|contracts|revenue)\b/], w: 1 },
];

export function scoreIntents(q) {
  const lower = ` ${norm(q)} `;
  const raw = String(q).toLowerCase();
  return INTENTS.map(i => ({ key: i.key, score: i.pats.filter(p => p.test(raw) || p.test(lower.trim())).length * i.w })).filter(x => x.score > 0).sort((a, b) => b.score - a.score);
}

async function findClient(question, ctx) {
  const q = norm(question);
  const idm = String(question).match(/\b([A-Z]{2,6}-\d{3,6})\b/i);
  if (idm) { const { rows } = await db.query('SELECT id, unique_id, client_name FROM renewals WHERE upper(unique_id) = upper($1) AND is_deleted = false LIMIT 1', [idm[1]]); if (rows[0]) return { kind: 'renewal', ...rows[0], name: rows[0].client_name }; }
  const { rows } = await db.query('SELECT id, name, normalized_name FROM clients');
  let best = null;
  for (const c of rows) {
    const n = norm(c.name); const nn = c.normalized_name;
    const hit = (n.length >= 3 && q.includes(n)) || (nn && nn.length >= 3 && q.includes(nn));
    if (hit && (!best || n.length > best.len)) best = { kind: 'client', id: c.id, name: c.name, len: n.length };
  }
  if (!best) { // first-name style: "acme" for "Acme Corp"
    for (const c of rows) { const first = norm(c.name).split(' ')[0]; if (first.length >= 4 && new RegExp(`\\b${first}\\b`).test(q) && !['renewal', 'client', 'which', 'what', 'total', 'show', 'tell'].includes(first)) { best = { kind: 'client', id: c.id, name: c.name, len: first.length }; break; } }
  }
  if (!best && ctx?.client && /\b(they|their|them|it|its|that (client|customer)|same)\b/.test(q)) return { kind: 'client', id: ctx.client.id, name: ctx.client.name, fromContext: true };
  return best;
}

const FOLLOW = {
  risk_list: ['How much revenue is at risk?', 'What anomalies are open?', 'What should I do today?'],
  exposure: ['Which renewals are at high risk?', 'What is due in the next 30 days?', 'Which renewals have lapsed?'],
  due_list: ['Which of these are at high risk?', 'What is due next month?', 'What should I do today?'],
  anomalies: ['Which renewals are at high risk?', 'Show duplicate renewals', 'What should I do today?'],
  next_action: ['Which renewals are at high risk?', 'Which actions are overdue?', 'What is due in the next 30 days?'],
  lapsed: ['What should I do today?', 'Which renewals are at high risk?', 'How many renewals did we win last quarter?'],
  win_loss: ['Which renewals have lapsed?', 'Which renewals are at high risk?'],
  top_n: ['Which renewals are at high risk?', 'What is due in the next 30 days?'],
  margin: ['Which service has the lowest margin?', 'Which renewals are at high risk?', 'What invoices are unpaid?'],
  payments: ['Which service has the lowest margin?', 'Which renewals are at high risk?'],
  count_value: ['Which renewals are at high risk?', 'What is due in the next 30 days?'],
  help: ['Which renewals are at high risk?', 'How much revenue is at risk?', 'What should I do today?', 'What is due in the next 30 days?'],
};

const HELP = ['Which renewals are at high risk?', 'How much revenue is at risk?', 'What is due in the next 30 days?', 'What should I do today?', 'Any anomalies I should look at?', 'Which renewals have lapsed?', 'Why is Acme at risk?', 'Top 5 clients by value', 'How many renewals did we win last quarter?', 'Which service has the lowest margin? (admins)', 'What invoices are unpaid? (admins)'];

function out(intent, answer, { table = null, evidence = [], follow, context = {}, confidence = 0.8, extra = {} } = {}) {
  return { handled: true, intent, answer, table, evidence, followUps: follow || FOLLOW[intent] || FOLLOW.help, context, confidence, ...extra };
}

export async function ask(question, user, tenant, ctx = {}, now = new Date()) {
  const q = String(question || '').trim().slice(0, 500);
  if (q.length < 3) return { handled: false, answer: 'Ask me something about your renewals — for example “Which renewals are at high risk?”', followUps: HELP.slice(0, 4), intent: 'none' };
  const sc = buildScopeClause(user, 1, 'r', tenant), S = sc.clause, P = sc.params;
  const canSeeCost = user.role === 'super_admin' || user.role === 'dept_admin' || (user.role === 'ceo') || (user.role === 'user' && !!tenant?.allow_user_view_cost);
  const ranked = scoreIntents(q);
  const client = await findClient(q, ctx);
  let intent = ranked[0]?.key;
  // a bare client mention ("Acme") or client + vague verb → summary
  if (!intent && client) intent = 'client_summary';
  if (intent === 'count_value' && ranked.length > 1) intent = ranked[1].key;
  if ((intent === 'next_action' || intent === 'risk_list') && client && /\b(why|explain|how come)\b/i.test(q)) intent = 'risk_explain';
  if (intent === 'risk_explain' && !client) intent = 'risk_list';
  if (intent === 'client_summary' && !client) intent = null;
  if (!intent) return { handled: false, intent: 'none', answer: 'I could not tell what you want to know. Here are some things I can answer from your renewal data:', followUps: HELP.slice(0, 5), confidence: 0, context: ctx };
  const tr = parseNaturalTimeRange(q, { now });
  const tier = (q.toLowerCase().match(/\b(critical|high|medium|low)\b/) || [])[1];
  const topN = Math.min(25, parseInt((q.match(/\btop (\d+)\b/i) || [])[1], 10) || 10);
  const days = parseInt((q.match(/\b(?:next|within|in the next|coming)\s+(\d{1,3})\s*days?\b/i) || [])[1], 10);
  const base = `FROM renewals r LEFT JOIN renewal_risk k ON k.renewal_id = r.id WHERE r.is_deleted = false${S}`;
  const clientClause = client ? ` AND r.client_id = $${P.length + 1}` : '';
  const cP = client ? [...P, client.kind === 'client' ? client.id : null] : P;
  let clientIdForQuery = client?.kind === 'client' ? client.id : null;
  if (client?.kind === 'renewal') { const { rows } = await db.query('SELECT client_id FROM renewals WHERE id = $1', [client.id]); clientIdForQuery = rows[0]?.client_id || null; }
  const cParams = client ? [...P, clientIdForQuery] : P;
  const nextCtx = { ...(client ? { client: { id: clientIdForQuery, name: client.name } } : ctx.client ? { client: ctx.client } : {}), lastIntent: intent };

  try {
    switch (intent) {
      case 'help': return out('help', 'I answer questions from your own renewal data — risk, what is due, what to do next, anomalies, lapsed contracts, wins and losses' + (canSeeCost ? ', margins and payments' : '') + '. Everything I show comes with the records behind it. Try one of these:', { follow: HELP.slice(0, 6), context: nextCtx });

      case 'risk_list': {
        const tiers = tier ? [tier] : ['critical', 'high'];
        const { rows } = await db.query(`SELECT r.id, r.unique_id, r.client_name, r.service, r.renewal_date, r.value, k.score, k.tier, k.summary ${base} AND ${OPEN} AND k.tier = ANY($${cParams.length + 1}) ${client ? `AND r.client_id = $${P.length + 1}` : ''} ORDER BY k.score DESC, r.value DESC LIMIT 15`, [...cParams, tiers]);
        const total = rows.reduce((a, r) => a + Number(r.value), 0);
        if (!rows.length) return out('risk_list', `No open renewals are at ${tiers.join(' or ')} risk${client ? ` for ${client.name}` : ''}.`, { context: nextCtx });
        return out('risk_list', `${rows.length} open renewal${rows.length === 1 ? ' is' : 's are'} at ${tiers.join(' or ')} risk${client ? ` for ${client.name}` : ''}, worth ${lakh(total)} in total. The riskiest is ${rows[0].client_name} (${rows[0].score}/100).`, { table: { columns: ['Client', 'Service', 'Due', 'Value', 'Risk'], rows: rows.map(r => [r.client_name, r.service, d10(r.renewal_date), inr(r.value), `${r.tier} · ${r.score}`]) }, evidence: rows.map(r => ({ label: `${r.client_name} (${r.unique_id})`, id: r.id })), context: nextCtx });
      }
      case 'risk_explain': {
        const { rows } = await db.query(`SELECT r.id, r.unique_id, r.client_name, r.service, r.renewal_date, r.value, k.score, k.tier, k.summary, k.factors->'top' AS top ${base} AND ${OPEN} AND r.client_id = $${P.length + 1} ORDER BY k.score DESC NULLS LAST LIMIT 3`, cParams);
        if (!rows.length) return out('risk_explain', `${client.name} has no open renewals to assess.`, { context: nextCtx });
        const r = rows[0];
        return out('risk_explain', `${r.client_name}'s ${r.service} renewal is ${r.tier} risk (${r.score}/100). ${(r.top || []).slice(0, 3).map((f, i) => `${i + 1}. ${f.value}`).join('; ')}.${r.top?.[0]?.action ? ` Suggested: ${r.top[0].action}` : ''}`, { table: { columns: ['Factor', 'Score', 'Why'], rows: (r.top || []).map(f => [f.label, f.score, f.why]) }, evidence: rows.map(x => ({ label: `${x.client_name} (${x.unique_id})`, id: x.id })), follow: [`What should I do for ${client.name}?`, 'Which renewals are at high risk?', `Tell me about ${client.name}`], context: nextCtx, confidence: 0.9 });
      }
      case 'exposure': {
        const { rows: [e] } = await db.query(`SELECT COALESCE(SUM(r.value) FILTER (WHERE ${OPEN}),0)::float AS open, COALESCE(SUM(r.value) FILTER (WHERE ${OPEN} AND k.tier IN ('high','critical')),0)::float AS at_risk, COUNT(*) FILTER (WHERE ${OPEN} AND k.tier IN ('high','critical'))::int AS n, COALESCE(SUM(r.value) FILTER (WHERE ${OPEN} AND r.renewal_date < CURRENT_DATE),0)::float AS lapsed ${base}${client ? ` AND r.client_id = $${P.length + 1}` : ''}`, cParams);
        return out('exposure', `${lakh(e.at_risk)} is at high or critical risk (${e.n} renewals) out of ${lakh(e.open)} open${e.open > 0 ? ` — ${Math.round(e.at_risk / e.open * 100)}%` : ''}. ${lakh(e.lapsed)} has already lapsed.`, { table: { columns: ['Measure', 'Value'], rows: [['Open value', inr(e.open)], ['High / critical risk', inr(e.at_risk)], ['Already lapsed', inr(e.lapsed)]] }, context: nextCtx, confidence: 0.9 });
      }
      case 'due_list': {
        const range = days ? { startDate: now.toISOString().slice(0, 10), endDate: new Date(now.getTime() + days * 864e5).toISOString().slice(0, 10), label: `the next ${days} days` } : tr || { startDate: now.toISOString().slice(0, 10), endDate: new Date(now.getTime() + 30 * 864e5).toISOString().slice(0, 10), label: 'the next 30 days' };
        const { rows } = await db.query(`SELECT r.id, r.unique_id, r.client_name, r.service, r.renewal_date, r.value, k.score, k.tier ${base} AND ${OPEN} AND r.renewal_date BETWEEN $${cParams.length + 1} AND $${cParams.length + 2} ${client ? `AND r.client_id = $${P.length + 1}` : ''} ORDER BY r.renewal_date LIMIT 25`, [...cParams, range.startDate, range.endDate]);
        const total = rows.reduce((a, r) => a + Number(r.value), 0);
        if (!rows.length) return out('due_list', `Nothing is due in ${range.label}.`, { context: nextCtx });
        return out('due_list', `${rows.length} renewal${rows.length === 1 ? ' is' : 's are'} due in ${range.label}, worth ${lakh(total)}${rows.filter(r => ['high', 'critical'].includes(r.tier)).length ? `; ${rows.filter(r => ['high', 'critical'].includes(r.tier)).length} of them at high risk` : ''}.`, { table: { columns: ['Client', 'Service', 'Due', 'Value', 'Risk'], rows: rows.map(r => [r.client_name, r.service, d10(r.renewal_date), inr(r.value), r.tier ? `${r.tier} · ${r.score}` : '—']) }, evidence: rows.map(r => ({ label: `${r.client_name} (${r.unique_id})`, id: r.id })), context: nextCtx });
      }
      case 'lapsed': {
        const { rows } = await db.query(`SELECT r.id, r.unique_id, r.client_name, r.service, r.renewal_date, r.value ${base} AND ${OPEN} AND r.renewal_date < CURRENT_DATE ${client ? `AND r.client_id = $${P.length + 1}` : ''} ORDER BY r.value DESC LIMIT 15`, cParams);
        const { rows: [c] } = await db.query(`SELECT COUNT(*)::int AS n, COALESCE(SUM(r.value),0)::float AS v ${base} AND ${OPEN} AND r.renewal_date < CURRENT_DATE ${client ? `AND r.client_id = $${P.length + 1}` : ''}`, cParams);
        if (!c.n) return out('lapsed', 'No renewals have lapsed without being renewed.', { context: nextCtx });
        return out('lapsed', `${c.n} renewal${c.n === 1 ? ' has' : 's have'} lapsed without a renewal, worth ${lakh(c.v)}. The largest is ${rows[0].client_name} (${inr(rows[0].value)}, due ${d10(rows[0].renewal_date)}).`, { table: { columns: ['Client', 'Service', 'Was due', 'Value'], rows: rows.map(r => [r.client_name, r.service, d10(r.renewal_date), inr(r.value)]) }, evidence: rows.map(r => ({ label: `${r.client_name} (${r.unique_id})`, id: r.id })), context: nextCtx });
      }
      case 'next_action': {
        const mine = /\b(my|i |me)\b/i.test(q) || !['super_admin', 'dept_admin'].includes(user.role);
        const params = [...P]; let where = `r.is_deleted = false${S} AND a.status = 'pending'`;
        if (client) { params.push(clientIdForQuery); where += ` AND r.client_id = $${params.length}`; }
        else if (mine) { params.push(user.id); where += ` AND a.owner_user_id = $${params.length}`; }
        if (/\boverdue\b/i.test(q)) where += ' AND a.due_date < CURRENT_DATE'; else if (/\btoday\b/i.test(q)) where += ' AND a.due_date <= CURRENT_DATE';
        const { rows } = await db.query(`SELECT a.id, a.title, a.priority, a.due_date, a.owner_name, a.reason, r.id AS rid, r.unique_id, r.client_name, r.value FROM renewal_actions a JOIN renewals r ON r.id = a.renewal_id WHERE ${where} ORDER BY CASE a.priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END, a.due_date LIMIT 10`, params);
        if (!rows.length) return out('next_action', client ? `There is no pending action for ${client.name}.` : 'You have no pending actions.', { context: nextCtx });
        return out('next_action', `${client ? `For ${client.name}` : mine ? 'For you' : 'Across your team'}, start with “${rows[0].title}” on ${rows[0].client_name} — ${rows[0].reason} (${rows[0].priority} priority, due ${d10(rows[0].due_date)}).`, { table: { columns: ['Action', 'Client', 'Priority', 'Due', 'Owner'], rows: rows.map(r => [r.title, r.client_name, r.priority, d10(r.due_date), r.owner_name || '—']) }, evidence: rows.map(r => ({ label: `${r.client_name} (${r.unique_id})`, id: r.rid })), context: nextCtx, confidence: 0.9 });
      }
      case 'anomalies': {
        const type = /duplicate/i.test(q) ? 'DUPLICATE' : /discount/i.test(q) ? 'HIGH_DISCOUNT' : /margin/i.test(q) ? 'LOW_MARGIN' : /payment/i.test(q) ? 'PAYMENT_OVERDUE' : /data quality|missing/i.test(q) ? 'DATA_QUALITY' : null;
        const params = [...P]; let where = `r.is_deleted = false${S} AND a.status IN ('open','needs_review')`;
        if (type) { params.push(type); where += ` AND a.type = $${params.length}`; }
        if (client) { params.push(clientIdForQuery); where += ` AND r.client_id = $${params.length}`; }
        const { rows } = await db.query(`SELECT a.id, a.type, a.severity, a.title, a.recommendation, r.id AS rid, r.unique_id, r.client_name FROM renewal_anomalies a JOIN renewals r ON r.id = a.renewal_id WHERE ${where} ORDER BY CASE a.severity WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END, a.detected_at DESC LIMIT 12`, params);
        const { rows: [c] } = await db.query(`SELECT COUNT(*)::int AS n, COUNT(*) FILTER (WHERE a.severity = 'critical')::int AS crit FROM renewal_anomalies a JOIN renewals r ON r.id = a.renewal_id WHERE ${where}`, params);
        if (!c.n) return out('anomalies', `No open anomalies${type ? ` of that kind` : ''}${client ? ` for ${client.name}` : ''}.`, { context: nextCtx });
        return out('anomalies', `${c.n} open anomal${c.n === 1 ? 'y' : 'ies'}${c.crit ? `, ${c.crit} critical` : ''}. Most severe: ${rows[0].title} on ${rows[0].client_name}.`, { table: { columns: ['Severity', 'Issue', 'Client', 'What to do'], rows: rows.map(r => [r.severity, r.title, r.client_name, r.recommendation]) }, evidence: rows.map(r => ({ label: `${r.client_name} (${r.unique_id})`, id: r.rid })), context: nextCtx });
      }
      case 'win_loss': {
        const range = tr || { startDate: new Date(now.getTime() - 90 * 864e5).toISOString().slice(0, 10), endDate: now.toISOString().slice(0, 10), label: 'the last 90 days' };
        const { rows: [w] } = await db.query(`SELECT COUNT(*) FILTER (WHERE r.renewal_confirmation = 'renewed')::int AS won, COALESCE(SUM(r.value) FILTER (WHERE r.renewal_confirmation = 'renewed'),0)::float AS won_v,
            COUNT(*) FILTER (WHERE r.renewal_confirmation IN ('lost','cancelled') OR (r.status = 'Expired' AND r.renewal_confirmation <> 'renewed'))::int AS lost, COALESCE(SUM(r.value) FILTER (WHERE r.renewal_confirmation IN ('lost','cancelled') OR (r.status = 'Expired' AND r.renewal_confirmation <> 'renewed')),0)::float AS lost_v
          ${base} AND r.renewal_date BETWEEN $${cParams.length + 1} AND $${cParams.length + 2} ${client ? `AND r.client_id = $${P.length + 1}` : ''}`, [...cParams, range.startDate, range.endDate]);
        const rate = w.won + w.lost > 0 ? Math.round(w.won / (w.won + w.lost) * 1000) / 10 : null;
        return out('win_loss', `For renewals due in ${range.label}: ${w.won} renewed (${lakh(w.won_v)}) and ${w.lost} lost or lapsed (${lakh(w.lost_v)})${rate === null ? '' : ` — a renewal rate of ${rate}%`}.`, { table: { columns: ['Outcome', 'Count', 'Value'], rows: [['Renewed', w.won, inr(w.won_v)], ['Lost / lapsed', w.lost, inr(w.lost_v)]] }, context: nextCtx });
      }
      case 'top_n': {
        const by = /\bservice/i.test(q) ? 'r.service' : /\bvendor/i.test(q) ? "COALESCE(NULLIF(r.vendor,''),'No vendor')" : 'r.client_name';
        const label = by === 'r.service' ? 'Service' : by.includes('vendor') ? 'Vendor' : 'Client';
        const { rows } = await db.query(`SELECT ${by} AS name, COUNT(*)::int AS n, COALESCE(SUM(r.value),0)::float AS v ${base} GROUP BY 1 ORDER BY v DESC LIMIT ${topN}`, P);
        if (!rows.length) return out('top_n', 'There is no data to rank yet.', { context: nextCtx });
        return out('top_n', `Top ${rows.length} ${label.toLowerCase()}s by contract value: ${rows[0].name} leads with ${lakh(rows[0].v)} across ${rows[0].n} renewal${rows[0].n === 1 ? '' : 's'}.`, { table: { columns: [label, 'Renewals', 'Total value'], rows: rows.map(r => [r.name, r.n, inr(r.v)]) }, context: nextCtx });
      }
      case 'client_summary': {
        const { rows } = await db.query(`SELECT r.id, r.unique_id, r.service, r.renewal_date, r.value, r.renewal_confirmation, k.score, k.tier ${base} AND r.client_id = $${P.length + 1} ORDER BY r.renewal_date DESC LIMIT 20`, cParams);
        if (!rows.length) return out('client_summary', `I found no renewals for ${client.name} that you can see.`, { context: nextCtx });
        const open = rows.filter(r => !['renewed', 'lost', 'cancelled', 'service_discontinued'].includes(r.renewal_confirmation));
        const worst = open.filter(r => r.score !== null).sort((a, b) => b.score - a.score)[0];
        return out('client_summary', `${client.name} has ${rows.length} renewal${rows.length === 1 ? '' : 's'} worth ${lakh(rows.reduce((a, r) => a + Number(r.value), 0))}; ${open.length} ${open.length === 1 ? 'is' : 'are'} open${worst ? ` and the highest risk is ${worst.tier} (${worst.score}/100) on ${worst.service}` : ''}.`, { table: { columns: ['ID', 'Service', 'Date', 'Value', 'Status'], rows: rows.map(r => [r.unique_id, r.service, d10(r.renewal_date), inr(r.value), r.tier && r.tier !== 'closed' ? `${r.renewal_confirmation} · ${r.tier} risk` : r.renewal_confirmation]) }, evidence: rows.slice(0, 8).map(r => ({ label: `${client.name} ${r.unique_id}`, id: r.id })), follow: [`Why is ${client.name} at risk?`, `What should I do for ${client.name}?`, 'Which renewals are at high risk?'], context: nextCtx });
      }
      case 'margin': {
        if (!canSeeCost) return out('margin', 'Costs and margins are restricted for your role, so I cannot show them. An admin can enable cost visibility for your team.', { follow: ['Which renewals are at high risk?', 'What is due in the next 30 days?'], context: nextCtx, extra: { restricted: true } });
        const by = /\bvendor/i.test(q) ? 'vendor' : /\bclient|customer/i.test(q) ? 'client' : 'service';
        const key = { vendor: "COALESCE(NULLIF(r.vendor,''),'No vendor')", client: 'r.client_name', service: 'r.service' }[by];
        const { rows } = await db.query(`SELECT ${key} AS name, COUNT(*)::int AS n, COALESCE(SUM(CASE WHEN r.total_sales_cost > 0 THEN r.total_sales_cost ELSE r.value END),0)::float AS rev, COALESCE(SUM(r.total_purchase_cost),0)::float AS cost ${base} AND r.total_purchase_cost > 0 ${client ? `AND r.client_id = $${P.length + 1}` : ''} GROUP BY 1`, cParams);
        const list = rows.map(r => ({ ...r, margin: pct(r.rev - r.cost, r.rev), profit: round(r.rev - r.cost) })).filter(r => r.margin !== null);
        if (!list.length) return out('margin', 'No renewals have cost data yet, so I cannot calculate margins.', { context: nextCtx });
        const wantLow = /\b(lowest|worst|least|poor)\b/i.test(q), asked = /\bprofit\b/i.test(q) && !/\bmargin\b/i.test(q);
        list.sort((a, b) => wantLow ? a.margin - b.margin : asked ? b.profit - a.profit : b.margin - a.margin);
        const totRev = list.reduce((a, r) => a + r.rev, 0), totCost = list.reduce((a, r) => a + r.cost, 0);
        return out('margin', `Overall margin is ${pct(totRev - totCost, totRev)}% (profit ${lakh(totRev - totCost)}). By ${by}, ${wantLow ? 'the lowest' : asked ? 'the most profitable' : 'the highest'} is ${list[0].name} at ${list[0].margin}% (${lakh(list[0].profit)}).`, { table: { columns: [by[0].toUpperCase() + by.slice(1), 'Renewals', 'Revenue', 'Profit', 'Margin'], rows: list.slice(0, 12).map(r => [r.name, r.n, inr(r.rev), inr(r.profit), `${r.margin}%`]) }, context: nextCtx });
      }
      case 'payments': {
        if (!canSeeCost) return out('payments', 'Invoice and payment figures are restricted for your role.', { context: nextCtx, extra: { restricted: true } });
        const { rows } = await db.query(`SELECT r.id, r.unique_id, r.client_name, r.invoice_number, r.invoice_value, r.payment_amount, r.invoice_sent_date, (CURRENT_DATE - r.invoice_sent_date::date) AS age ${base} AND r.invoice_status = 'Sent' AND COALESCE(r.payment_status,'No') <> 'Yes' AND COALESCE(r.payment_amount,0) < COALESCE(r.invoice_value,0) ${client ? `AND r.client_id = $${P.length + 1}` : ''} ORDER BY age DESC NULLS LAST LIMIT 15`, cParams);
        if (!rows.length) return out('payments', 'No invoices are waiting for payment.', { context: nextCtx });
        const owed = rows.reduce((a, r) => a + (Number(r.invoice_value) - Number(r.payment_amount || 0)), 0);
        return out('payments', `${rows.length} invoice${rows.length === 1 ? ' is' : 's are'} unpaid, ${lakh(owed)} outstanding. The oldest is ${rows[0].client_name} (${rows[0].age ?? '?'} days).`, { table: { columns: ['Client', 'Invoice', 'Amount', 'Paid', 'Age'], rows: rows.map(r => [r.client_name, r.invoice_number || '—', inr(r.invoice_value), inr(r.payment_amount), `${r.age ?? '?'} d`]) }, evidence: rows.map(r => ({ label: `${r.client_name} (${r.unique_id})`, id: r.id })), context: nextCtx });
      }
      case 'count_value': {
        const { rows: [c] } = await db.query(`SELECT COUNT(*)::int AS n, COALESCE(SUM(r.value),0)::float AS v, COUNT(*) FILTER (WHERE ${OPEN})::int AS open ${base}${client ? ` AND r.client_id = $${P.length + 1}` : ''}`, cParams);
        return out('count_value', `${client ? `${client.name} has` : 'You have'} ${c.n} renewal${c.n === 1 ? '' : 's'} (${c.open} open) worth ${lakh(c.v)} in total.`, { context: nextCtx });
      }
      default: return { handled: false, intent: 'none', answer: 'I am not sure how to answer that yet.', followUps: HELP.slice(0, 4) };
    }
  } catch (e) { console.error('[nlq]', e.message); return { handled: true, intent, answer: 'I understood the question but could not get the data just now. Please try again.', followUps: HELP.slice(0, 3), error: true }; }
}
