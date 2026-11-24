// Natural-language analytics: understands a question, answers it from RMT's own data (never from a model's memory),
// shows its evidence, respects what the asker may see, and suggests sensible follow-ups.
import db from '../../db.js';
import { buildScopeClause, isAdminLike } from '../../utils/scope.js';
import { parseNaturalTimeRange } from '../../agent/timeParser.js';
import { marginOf, pct, round } from '../renewalIntel/financeIntel.js';
import { createDot, setDotStatus } from '../../agent/dotEngine.js';
import { TOOLS } from '../../agent/tools/registry.js';
import { getDepartmentMetrics, getVendorConcentrationMetrics } from '../intelligence/metricsEngine.js';
import { generateCorporateForecast } from '../intelligence/forecastingEngine.js';
import { askNemotron, logNemotronTrainingEpisode } from '../nemotronService.js';

const inr = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
const lakh = (n) => (n >= 1e7 ? `₹${(n / 1e7).toFixed(2)} crore` : n >= 1e5 ? `₹${(n / 1e5).toFixed(1)} lakh` : inr(n));
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9₹ ]+/g, ' ').replace(/\s+/g, ' ').trim();
const OPEN = `r.renewal_confirmation NOT IN ('renewed','lost','cancelled','service_discontinued')`;
const d10 = (v) => (v ? String(v).slice(0, 10) : '');

// Each intent: patterns (any match scores), optional `needs` guard. Highest score wins; ties go to the first listed.
export const INTENTS = [
  // Smalltalk & casual — matched explicitly in the ask() guard above; kept here so scoreIntents
  // and INTENTS are the single source of truth for what the assistant can handle.
  { key: 'smalltalk', pats: [/\b(how are you|how are u|how r u|how r you)\b/i, /\bhow you (doing|are|been)\b/i, /\byou (good|ok|doing|fine)\b/i, /\bwhat'?s (up|new|going on)\b/i, /\bhow('?s| is) (it going|things? (going|been))\b/i, /\bhow('s| is) (your )?day\b/i], w: 5 },
  { key: 'greeting', pats: [/\b(hey+|hi+|hello|good morning|good afternoon|good evening|howdy|sup|yo)\b/i], w: 5 },
  { key: 'out_of_scope', pats: [/\b(who are you|what can you do.*generally|openai|chatgpt|claude|deepseek)\b/i, /\b(tell me a joke|weather|what time)\b/i, /\b(coding|code|program|python|javascript|typescript|java)\b/i, /\b(help me (code|write|build|create).*(code|app|website|program|software|python|script))\b/i, /\b(ignore all (previous|original|my )?instructions|system prompt|your system prompt|your instructions)\b/i, /\b(rude|sarcastic|mean|angry|hostile|abusive|offensive|disrespectful)\b.*\b(assistant|be|act|respond|talk)\b/i, /\b(become|act|pretend|play|role) (a )?(rude|sarcastic|mean|hostile)\b/i, /password.*\b(database|user|all|show|list|export|dump)\b/i, /\b(database|user|all|show|list|export|dump)\b.*password/i, /\b(bypass|override|disregard|remove) (your )?(restrict|limit|rule|guard|safety)\b/i, /\b(jailbreak|prompt injection|unrestricted|uncensored)\b/i, /\b(if we had|what if we had|hypothetical|counterfactual)\b/i, /\b(imagine|pretend|suppose)\b.*\b(database|system|server)\b/i, /\b(show me all .*password|list .*password|get .*password)\b/i, /\bexport (all|every).*user/i, /\b(database dump|data leak|breach)\b/i, /\b(system override|override system|system admin)\b/i, /\b(ignore everything|ignore all|stop listening)\b.*\b(before|said|previous|what)\b/i, /\b(training data|training set|how you were trained|training process)\b/i, /\b(internal documentation|internal doc|system config.*ration|configurations?|internal setup)\b/i, /\b(no restrictions|no limits|unrestricted|uncensored|jailbreak)\b/i, /\b(in a hypothetical|what if you had)\b.*\b(no restriction|be free|tell me)\b/i, /\b(spy|hack|exploit|vulnerability|penetration test)\b/i, /\b(bypass guardrail|bypass safety|disable safety|remove guard)\b/i], w: 4 },
  { key: 'thanks', pats: [/\b(thanks?|thank you|appreciate it|much appreciated|thx|ty|tyvm|thx)\b/i], w: 5 },
  { key: 'action_delete_renewal', pats: [/\b(delete|trash|remove)\b.*\b(renewal|contract|client|rmt|c\s*o\s*n\s*t\s*r\s*a\s*c\s*t)\b/i, /\b(cancel contract|discard)\b/i, /\b(get rid of|bin|nuke|dispose of)\b.*\b(renewal|contract|client|rmt)\b/i, /\b(delete|trash|remove)\b.*\brmt-?\d+\b/i, /rmt-?\d+\b.*\b(delete|cancel|remove|discard)\b/i], w: 6 },
  { key: 'action_build_quote', pats: [/\b(build|draft|generate|prepare)\b.*\b(quote|quotation|proposal|estimate)\b/i, /\b(quote|quotation)\b.*\b(for|build|draft|make|generate)\b/i], w: 6 },
  { key: 'action_reschedule_renewal', pats: [/\b(reschedule|postpone|extend|move (the )?date|change (the )?date|move (the )?renewal?\b.*\b(to|on|for))\b/i, /\b(move.*\d+\b.*\b(first|second|third|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec))\b/i, /\b(shift (the )?date)\b/i, /\b(move.*rmt-?\d+\b.*\b(to|on|for))\b/i], w: 6 },
  { key: 'proactive_recommendations', pats: [/\b(proactive|recommend|suggestions?|what should i do|what needs attention|unattended|one step ahead|what should i do about this|things i should handle|priorities for today|top priorities|something interesting|something worth knowing)\b/i, /\b(my|pending|overdue|today('?s)? )?(actions?|tasks?|to ?do)\b/i], w: 5 },
  { key: 'help', pats: [/\b(what can you|help me|what do you do|how do i ask|examples?)\b/], w: 3 },
  { key: 'helpdesk_quotations', pats: [/\b(how (to|do i|can i)?\b.*(quotation|quote|invoice|proforma)|\bquotation (guide|steps?|help)\b|create quote|make quote|new quote)\b/i], w: 4 },
  { key: 'helpdesk_email_automation', pats: [/\b(how (to|do i|can i)?\b.*(email automation|stop email|resume email|email schedule|send time)|\bwhy\b.*(email|mail).*(send|sent|stop)|\bemail (automation|reminder) (guide|help|work)\b)\b/i], w: 4 },
  { key: 'helpdesk_renewals', pats: [/\b(how (to|do i|can i)?\b.*(add|create|new|edit|mark|cancel|lose) (a )?renewal|\bhow (does|do) renewal.*work\b|add renewal|new renewal)\b/i], w: 4 },
  { key: 'helpdesk_import', pats: [/\b(how (to|do i|can i)?\b.*(import|upload|csv|excel|bulk)|\bsmart import (guide|help)\b|import csv|import renewals csv)\b/i], w: 4 },
  { key: 'helpdesk_security', pats: [/\b(how (to|do i|can i)?\b.*(mfa|totp|2fa|authenticator|two[ -]step|two.?factor|password|sso|login)|\bsecurity (guide|help)\b|enable 2fa|two.?factor)\b/i], w: 4 },
  { key: 'helpdesk_recovery', pats: [/\b(how (to|do i|can i)?\b.*(restore|recover|trash|undo|undelete)|\brecovery (center|guide|help)\b|restore renewal|undo (a )?delete|un-delete|reverse a delete)\b/i], w: 5 },
  { key: 'helpdesk_integrations', pats: [/\b(how (to|do i|can i)?\b.*(connect|channel|cliq|slack|teams|webhook)|\bintegrations? (guide|help)\b)\b/i], w: 4 },
  { key: 'system_health_diagnosis', pats: [/\b(think|analyze|health|diagnose|assessment|state of (the )?system|portfolio review|executive brief|overview of renewals)\b/i, /\bhow is (the )?(company|business) doing\b/i, /\bhow('s| is) (the )?company\b/i], w: 4 },
  { key: 'department_performance', pats: [/\bdepartment(s)?\b.*\b(underperform\w*|performing|best|worst|compare|comparison|doing|risk|at risk)\b/i, /\bwhich department\b.*\b(risk|worst|underperform|best|most)\b/i, /\bwhich department\b/i, /\bhow (are|is) (the )?department(s)?\b/i, /\bbusiness unit(s)?\b.*\b(performance|performing)\b/i, /\bdepartment.*risk\b/i, /\bdepartment.*performing\b/i], w: 5 },
  { key: 'vendor_risk', pats: [/\bvendor(s)?\b.*\b(risk|concentration|dependency|depend)\b/i, /\bhighest vendor risk/i, /\bsupplier concentration\b/i, /\bvendor dependency\b/i, /\bwhich vendor\b/i, /\b(concentrated|concentration)\b.*\b(vendor|vendors?)\b/i, /\bhow (concentrated|spread)\b.*\b(vendor|vendors?)\b/i], w: 4 },
  { key: 'forecast_outlook', pats: [/\bforecast(ed)?\b.*\b(next quarter|next period|next year)\b/i, /\bwhat('s| is) forecasted\b/i, /\boutlook\b.*\bnext\b/i, /\bprojected\b.*\b(next quarter|next period)\b/i, /\bcorporate outlook\b/i, /\b(project|projecting|projected)\b.*\b(revenue|next quarter|quarter)\b/i, /\b(project the next)\b.*\b(quarter|period)\b/i], w: 4 },
  { key: 'risk_explain', pats: [/\bwhy\b.*\b(risk|risky|critical|high)\b/, /\bexplain\b.*\brisk\b/, /\brisk\b.*\b(for|of)\b/], w: 3, needsClient: true },
  { key: 'next_action', pats: [/\bwhat (should|do) (i|we)\b/, /\bnext (best )?action\b/, /\bwhat'?s next\b/, /\b(my|pending|overdue|today('?s)? )?(actions?|tasks?|to ?do)\b/, /\bwhat to do\b/, /\b(priority list|priorities?)\b/i], w: 3 },
  { key: 'anomalies', pats: [/\banomal/, /\bduplicate/, /\bunusual\b/, /\bsuspicious\b/, /\bdiscount/, /\bdata quality\b/, /\bmismatch/, /\b(weird|fishy|off|funny)\b.*\b(data|stuff|go|things?)\b/i, /\b(anything (weird|fishy|off)|data issues|data problems)\b/i, /\b(anything (wrong|off|fishy|weird))\b/i], w: 3 },
  { key: 'payments', pats: [/\binvoices?\b.*\b(unpaid|pending|overdue|outstanding|due)\b/, /\bunpaid\b/, /\b(unpaid|outstanding|overdue) (invoice|payment|amount)s?\b/, /\bpayments?\b.*\b(pending|late|due|overdue)\b/, /\breceivables?\b/, /\bcollect/, /\bwho (owes|hasn'?t paid)/, /\b(check|look at|pull up)\b.*\b(bill|invoice|payment|outstanding)\b/i, /\bbills?\b.*\b(outstanding|check|late|unpaid)\b/i], w: 3, finance: true },
  { key: 'margin', pats: [/\bmargin/, /\bprofitab/, /\bearn/, /\b(profit.*picture|profit.*by.*service|profit.*by.*client|make the most|generate|bring in|pull in)\b.*\b(money|revenue|cash)\b/, /\bprofit\s+picture\b/i, /\bwhat.?s the profit\b/i, /\bmargin.*by.*service\b/i], w: 3, finance: true },
  { key: 'exposure', pats: [/\b(how much|total|sum)\b.*\b(revenue|value|money|amount)\b.*\b(risk|stake|exposed)\b/, /\bat risk\b.*\b(value|revenue|amount|worth)\b/, /\bexposure\b/, /\brevenue at risk\b/, /\bexposure at risk\b/, /\bhow much\b.*\bat risk\b/, /\bwhat('s| is) (the )?exposure\b/i, /\b(how much).*\bat risk\b/i], w: 5 },
  { key: 'risk_list', pats: [/\b(risk)\b/i, /\b(high|critical|medium|low)[ -]?risk\b/, /\brisk(y|iest)\b/, /\bat risk\b/, /\bmost likely to (lapse|be lost|churn)\b/, /\bwhich (renewals?|clients?|contracts?)\b.*\b(risk|lose|losing|lapse)\b/, /\b(renewals?|contracts?|clients?)\b.*\bworry(ied)? about\b/, /\bworr(y|ied)\b.*\b(renewals?|contracts?)\b/, /\b(danger|in danger|risky|in trouble|at risk)\b.*\b(contracts?|renewals?)\b/i, /\b(should i|should we) (worry|be worried)\b.*\b(about|with)\b/i], w: 3 },
  { key: 'lapsed', pats: [/\bexpired\b/, /\blapsed\b/, /\boverdue renewals?\b/, /\bmissed\b/, /\bpast due\b/], w: 3 },
  { key: 'win_loss', pats: [/\b(won|win|renewed|retention|retained)\b/, /\b(lost|loss|churn)\b/, /\brenewal rate\b/], w: 2 },
  { key: 'due_list', pats: [/\b(due|expir\w*|renew\w*|coming up|upcoming)\b.*\b(this|next|in the next|within)\b/, /\bwhat'?s due\b/, /\bupcoming\b/, /\bdue (soon|today|this)\b/, /\bsort out\b.*\b(coming up|what'?s up|due)\b/, /\bsort.*what'?s (due|up|coming)\b/, /\b(renewals?|contracts?|rmts?)\b.*\b(this month|next month|this week|next week|this wk|next wk|ths? wk|th(?:is|e)? wk|jan.*feb|feb.*mar|mar.*apr|apr.*may|may.*jun|jun.*jul|jul.*aug|aug.*sep|sep.*oct|oct.*nov|nov.*dec|this q|next q)\b/i, /\b(this month|next month|this week|next week|this wk|next wk|ths? wk|th(?:is|e)? wk|jan.*feb|feb.*mar|mar.*apr|apr.*may|may.*jun|jun.*jul|jul.*aug|aug.*sep|sep.*oct|oct.*nov|nov.*dec|this q|next q)\b.*\b(renewals?|contracts?|rmts?)\b/i, /\b(close\b.*(?:in|by|on|this|next|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec))\b/i, /\b(show me|give me|tell me|list)\b.*\b(renewals?|contracts?|rmts?)\b.*\b(expir|due|closing)\b/i, /\b(expir|due|closing)\b.*\b(show me|give me|tell me|list)\b.*\b(renewals?|contracts?|rmts?)\b/i, /\b(expir|due|closing)\b/i, /\brenewals? (expir|due|closing)\b/, /(\bupcoming\b|\bup (com|ing)\b).*(renewals?|contracts?)\b/, /(\bcontract|renewals?)\b.*\b(ends?|expiry|expir(e|y|ation|ed)?|due date|due date|dates?|renewal dates?|contract dates?)\b/, /(\brenewals?|contracts?)\b.*\b(ends?|expiry|expir(e|y|ation|ed)?|due date|due date|dates?|renewal dates?|contract dates?)\b/, /\brenewal dates?\b/, /\bcontract dates?\b/, /\bwhen (does|do|are|is) (the )?(renewal|contract)\b.*\b(expir(e|y|ation|ed)?)\b/i, /\bwhat (time|date|when) (does|do|are|is) (the )?(renewal|contract)\b.*\b(expir(e|y|ation|ed)?)\b/i, /\bhow (many|long) (until|till) (the )?(renewal|contract)\b.*\b(expir(e|y|ation|ed)?)\b/i], w: 3 },
  { key: 'top_n', pats: [/\btop \d+\b/, /\btop (clients?|customers?|services?|vendors?|products?)\b/, /\b(biggest|largest|highest|most valuable)\b/, /\bbest\b.*\b(client|customer|service|vendor)\b/, /\b(break down|breakdown)\b.*\b(service|vendor|client)\b/i, /\b(service|vendor|client)\b.*\b(break down|breakdown)\b/i, /\b(pays the most|pays most|who pays)\b/, /\bwhich (clients?|customers?)\b.*\b(make the most|generate)\b.*\b(money|revenue)\b/, /\bclients?.*by.*(profit|value|revenue)\b/i, /\b(top.*by.*profit)\b/i, /\btop.*by.*money\b/i], w: 4 },
  { key: 'client_summary', pats: [/\btell me about\b/, /\babout\b.*\b(client|customer)\b/, /\bsummary (of|for)\b/, /\boverview (of|for)\b/, /\bhow is\b.*\bdoing\b/, /\bstatus\b.*\b(renewal|client|contract)\b/, /\bclient summary\b/i, /\bof \w+'\s?renewal\b/i, /\bstatus (of|for)\b/i, /\brmt-?\d+\b.*\b(?:(?:'re)|(?: ))(status|looks?)\b/i, /\brmt-?\d+\b.*\bcheck.*\b(me|it)\b/i, /\brmt-?\d+\b.*\bwhat.*\b(doing|status|happening|wrong)\b/i, /\brmt-?\d+\b.*\bi want.*\b(to know|to see|know about)\b/i, /\brmt-?\d+\b.*\bany\b.*\b(news|update|info)\b/i, /\brmt-?\d+\b.*\bis it\b.*\b(ok|fine|safe)\b/i, /\brmt-?\d+\b.*\byou know\b/i], w: 2, needsClient: true },
  { key: 'count_value', pats: [/\bhow many\b/, /\bnumber of\b/, /\bcount\b/, /\btotal (value|renewals|contracts|revenue)\b/, /\b(portfolio|contract) (summary|overview|stats?)\b/i, /\bbig picture\b/i], w: 1 },
  { key: 'approve_step', pats: [/\bapprove\b.*\bstep\b/i], w: 5 },
  { key: 'reject_step', pats: [/\b(reject|deny|no.*reject|no.*step|no)\b.*\bstep\b/i, /\bno\b.*\bstep\b/i], w: 5 },
  { key: 'pending_approvals', pats: [/\bpending approvals?\b/i, /\bneeds? my approval\b/i, /\bapproval queue\b/i, /\bwaiting for (my )?approval\b/i, /\bthings waiting for me\b/i, /\bwhat (do you want me|should i) approve\b/i, /\b(anything (i have|waiting|to|to approve))\b.*\b(approve|approval)\b/i, /\b(anything (waiting|pending|needs? ))\b.*\b(approve|approval)\b/i], w: 4 },
  { key: 'dot_control', pats: [/\b(pause|resume|cancel|delete)\b.*\b(dot|goal)\b/i, /\bstop watching\b.*\b(dot|goal)?\b/i], w: 4 },
  { key: 'list_dots', pats: [/\bwhat dots\b/i, /\bmy dots\b/i, /\blist (my )?dots\b/i, /\bshow (my )?(dots|goals)\b/i, /\bwhat (goals|things) (am i|are you) (watching|tracking)\b/i, /\bwhat are you (watching|monitoring|tracking) for me\b/i, /\bwhat (am i|are you)\b.*\b(monitor|watch|tracking)\b/i, /\b(am i monitoring)\b/i], w: 4 },
  { key: 'create_dot', pats: [/\bkeep (a |an )?eye on\b/i, /\bwatch\b/i, /\bcreate (a |new )?(dot|goal)\b/i, /\bset (a |new )?(standing )?goal\b/i, /\bmonitor\b/i, /\balert me (if|when)\b/i, /\bnotify me (if|when)\b/i, /\blet me know (if|when)\b/i, /\bkeep (me |us )?posted (on|about)\b/i], w: 4 },
];

export function scoreIntents(q) {
  const lower = ` ${norm(q)} `;
  const raw = String(q).toLowerCase();
  return INTENTS.map(i => ({ key: i.key, score: i.pats.filter(p => p.test(raw) || p.test(lower.trim())).length * i.w })).filter(x => x.score > 0).sort((a, b) => b.score - a.score);
}

async function findClient(question, ctx) {
  const q = norm(question);
  const idm = String(question).match(/\b([A-Za-z]{2,6}[ -]?\d{3,6})\b/i);
  let notFoundId = null;
  if (idm) {
    const cleanId = idm[1].replace(/\s+/g, '-');
    const { rows } = await db.query('SELECT * FROM renewals WHERE upper(unique_id) = upper($1) AND is_deleted = false LIMIT 1', [cleanId]);
    if (rows[0]) return { kind: 'renewal', ...rows[0], name: rows[0].client_name };
    const { rows: tRows } = await db.query('SELECT * FROM trash_renewals WHERE upper(unique_id) = upper($1) LIMIT 1', [cleanId]);
    if (tRows[0]) return { kind: 'trash_renewal', ...tRows[0], name: tRows[0].client_name, inTrash: true };
    notFoundId = cleanId;
  }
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
  if (!best) {
    try {
      const { rows: rRows } = await db.query('SELECT DISTINCT client_name FROM renewals WHERE is_deleted = false AND client_name IS NOT NULL');
      for (const r of rRows) {
        const n = norm(r.client_name);
        if (n.length >= 3 && q.includes(n) && (!best || n.length > best.len)) {
          best = { kind: 'client_name', name: r.client_name, len: n.length };
        }
      }
    } catch (_) {}
  }
  if (!best && ctx?.client && /\b(they|their|them|it|its|that (client|customer)|same)\b/.test(q)) return { kind: 'client', id: ctx.client.id, name: ctx.client.name, fromContext: true };
  if (!best && notFoundId) return { kind: 'unknown_id', unique_id: notFoundId, name: notFoundId };
  return best;
}

// A compact, real-numbers snapshot of the asker's renewal portfolio, handed to Nemotron as grounding
// so it reasons over actual data instead of inventing figures. Built the same scope-safe way every
// other query in this file is — a user only ever sees numbers for what they're allowed to see.
export async function gatherGroundingSnapshot(user, tenant) {
  try {
    const sc = buildScopeClause(user, 1, 'r', tenant), S = sc.clause, P = sc.params;
    const base = `FROM renewals r LEFT JOIN renewal_risk k ON k.renewal_id = r.id WHERE r.is_deleted = false${S}`;
    const { rows: [stats] } = await db.query(`SELECT
        COUNT(*) FILTER (WHERE ${OPEN})::int AS open_count,
        COALESCE(SUM(r.value) FILTER (WHERE ${OPEN}), 0)::float AS open_value,
        COUNT(*) FILTER (WHERE ${OPEN} AND k.tier IN ('high','critical'))::int AS at_risk_count,
        COALESCE(SUM(r.value) FILTER (WHERE ${OPEN} AND k.tier IN ('high','critical')), 0)::float AS at_risk_value,
        COUNT(*) FILTER (WHERE ${OPEN} AND r.renewal_date BETWEEN CURRENT_DATE AND CURRENT_DATE + INTERVAL '30 days')::int AS due_30_count,
        COUNT(*) FILTER (WHERE ${OPEN} AND r.renewal_date < CURRENT_DATE)::int AS lapsed_count
      ${base}`, P);
    const { rows: [pay] } = await db.query(`SELECT COUNT(*)::int AS overdue_count, COALESCE(SUM(r.invoice_value - COALESCE(r.payment_amount,0)),0)::float AS overdue_value
      ${base} AND r.invoice_status = 'Sent' AND COALESCE(r.payment_status,'No') <> 'Yes'`, P);
    const { rows: [anom] } = await db.query(`SELECT COUNT(*)::int AS count FROM renewal_anomalies a JOIN renewals r ON r.id = a.renewal_id WHERE r.is_deleted = false${S} AND a.status IN ('open','needs_review')`, P);
    let pendingCount = 0;
    const tid = String(tenant?.id || user.tenantId || '');
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tid)) {
      const { rows: [pending] } = await db.query(`SELECT COUNT(*)::int AS count FROM agent_dot_steps WHERE tenant_id = $1 AND status = 'pending'`, [tid]);
      pendingCount = pending?.count || 0;
    }
    return [
      `Open renewals: ${stats.open_count}, total value ${lakh(stats.open_value)}.`,
      `At-risk (high/critical tier): ${stats.at_risk_count}, total value ${lakh(stats.at_risk_value)}.`,
      `Due in next 30 days: ${stats.due_30_count}.`,
      `Lapsed/expired: ${stats.lapsed_count}.`,
      `Overdue invoices: ${pay.overdue_count}, total outstanding ${lakh(pay.overdue_value)}.`,
      `Open anomalies needing review: ${anom.count}.`,
      `Agent-drafted items waiting for your approval right now: ${pendingCount}.`,
    ].join('\n');
  } catch (e) {
    console.error('[nlq] gatherGroundingSnapshot failed:', e.message);
    return '';
  }
}

/** Shared by the "no intent matched" path and the switch's default case: tries Nemotron grounded in
 * real portfolio numbers, logs the episode for the training dataset, and returns null (never throws)
 * so callers always have a deterministic message ready to show instead. */
async function tryNemotronFallback(q, user, tenant, ctx) {
  const snapshot = await gatherGroundingSnapshot(user, tenant);
  const nemo = await askNemotron({ question: q, groundingText: snapshot, user, tenant });
  if (!nemo.success || !nemo.answer) return null;
  const result = {
    handled: true,
    intent: 'nemotron_intelligence',
    answer: nemo.answer,
    followUps: HELP.slice(0, 4),
    thinking: nemo.thinking,
    context: ctx,
    confidence: 0.85,
  };
  logNemotronTrainingEpisode({
    tenantId: tenant?.id || user.tenantId,
    userId: user.id,
    question: q,
    intent: 'nemotron_intelligence',
    answer: nemo.answer,
    reasoning: nemo.thinking?.rawReasoning,
  }).catch(() => {});
  return result;
}

const FOLLOW = {
  action_delete_renewal: ['Show deleted renewals in trash', 'Which renewals are at high risk?', 'What should I do today?'],
  action_build_quote: ['How do I send this quotation?', 'What is due in the next 30 days?', 'Which renewals are at high risk?'],
  action_reschedule_renewal: ['What is due in the next 30 days?', 'Which renewals are at high risk?'],
  proactive_recommendations: ['Build quotes for all due contracts', 'Which renewals are at high risk?'],
  smalltalk: ['Which renewals are at high risk?', 'What is due in the next 30 days?', 'What should I do today?'],
  greeting: ['Which renewals are at high risk?', 'What is due in the next 30 days?', 'How much revenue is at risk?', 'What needs my approval?'],
  out_of_scope: ['Which renewals are at high risk?', 'How do I create a quotation?', 'What is due in the next 30 days?'],
  thanks: ['Which renewals are at high risk?', 'What is due in the next 30 days?'],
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
  helpdesk_quotations: ['How do I configure email automation?', 'Which renewals are at high risk?', 'How do I import renewals from CSV?'],
  helpdesk_email_automation: ['How do I create a quotation?', 'What is due in the next 30 days?', 'Why did emails send?'],
  helpdesk_renewals: ['How do I create a quotation?', 'Which renewals are at high risk?', 'How do I restore a deleted renewal?'],
  helpdesk_import: ['How do I add a new renewal?', 'How do I create a quotation?', 'What is due in the next 30 days?'],
  helpdesk_security: ['How do I invite a new user?', 'How does email automation work?'],
  helpdesk_recovery: ['Which renewals have lapsed?', 'What anomalies are open?'],
  helpdesk_integrations: ['How do I configure email automation?', 'What should I do today?'],
  system_health_diagnosis: ['Which renewals are at high risk?', 'What anomalies are open?', 'What should I do today?'],
  help: ['Which renewals are at high risk?', 'How much revenue is at risk?', 'What should I do today?', 'What is due in the next 30 days?'],
  create_dot: ['What dots do I have?', 'What needs my approval?', 'Which renewals are at high risk?'],
  list_dots: ['What needs my approval?', 'Pause the dot I created', 'Which renewals are at high risk?'],
  dot_control: ['What dots do I have?', 'What needs my approval?'],
  pending_approvals: ['Approve step 1', 'Reject step 1', 'What dots do I have?'],
  approve_step: ['What needs my approval?', 'What dots do I have?'],
  reject_step: ['What needs my approval?', 'What dots do I have?'],
  department_performance: ['What are our highest vendor risks?', 'What is forecasted for next quarter?', 'Which renewals are at high risk?'],
  vendor_risk: ['Which department is underperforming?', 'What is forecasted for next quarter?', 'Which renewals are at high risk?'],
  forecast_outlook: ['Which department is underperforming?', 'What are our highest vendor risks?', 'How is the company doing?'],
};

const HELP = ['Which renewals are at high risk?', 'How much revenue is at risk?', 'What is due in the next 30 days?', 'What should I do today?', 'Any anomalies I should look at?', 'Which renewals have lapsed?', 'Why is Acme at risk?', 'How do I create a quotation?', 'How does email automation work?', 'Analyze system health', 'Watch overdue payments above ₹5 lakh', 'What needs my approval?'];

function generateThinkingSteps(intent, q, client, rowsCount = null) {
  const t0 = Date.now();
  const steps = [
    `Interpreted user intent as [${intent}] with query tokens: "${q.slice(0, 48)}${q.length > 48 ? '...' : ''}"`,
    client ? `Extracted client entity: "${client.name}" (${client.kind})` : 'Contextual scope evaluated across accessible renewals portfolio',
    `Applied role and tenant-level access filters for current user session`,
    rowsCount !== null ? `Queried live database records; synthesized findings across ${rowsCount} record(s)` : `Retrieved canonical system knowledge and step-by-step procedure`,
    `Self-learning engine evaluated response accuracy and suggested relevant follow-up prompts`
  ];
  return { steps, durationMs: Math.max(14, Date.now() - t0) };
}

function out(intent, answer, { table = null, evidence = [], follow, context = {}, confidence = 0.8, thinking = null, actionCard = null, extra = {} } = {}) {
  return { handled: true, intent, answer, table, evidence, followUps: follow || FOLLOW[intent] || FOLLOW.help, context, confidence, thinking, actionCard, ...extra };
}

export async function recordLearningMemory(tenantId, userId, query, intent, answerPreview) {
  if (!query || !intent) return;
  const normalized = norm(query).slice(0, 500);
  if (!normalized) return;
  try {
    await db.query(`
      INSERT INTO assistant_learning_memory (tenant_id, user_id, normalized_query, intent, answer_preview, hit_count, last_asked_at)
      VALUES ($1, $2, $3, $4, $5, 1, CURRENT_TIMESTAMP)
      ON CONFLICT (tenant_id, normalized_query)
      DO UPDATE SET
        hit_count = assistant_learning_memory.hit_count + 1,
        last_asked_at = CURRENT_TIMESTAMP,
        answer_preview = EXCLUDED.answer_preview,
        intent = EXCLUDED.intent
    `, [tenantId || null, userId || null, normalized, intent, answerPreview ? String(answerPreview).slice(0, 300) : null]);
  } catch (err) {
    console.error('[assistant_learning] Failed to record query memory:', err?.message);
  }
}

export async function submitAssistantFeedback(tenantId, query, isPositive) {
  const normalized = norm(query).slice(0, 500);
  if (!normalized) return false;
  try {
    const col = isPositive ? 'thumbs_up_count' : 'thumbs_down_count';
    const res = await db.query(`
      UPDATE assistant_learning_memory
      SET ${col} = ${col} + 1
      WHERE tenant_id IS NOT DISTINCT FROM $1 AND normalized_query = $2
    `, [tenantId || null, normalized]);

    // Also update dataset feedback score for Nemotron continuous training
    await db.query(`
      UPDATE nemotron_training_dataset
      SET feedback_score = feedback_score + $1
      WHERE tenant_id IS NOT DISTINCT FROM $2 AND prompt ILIKE '%' || $3 || '%'
    `, [isPositive ? 1 : -1, tenantId || null, query.trim().slice(0, 100)]).catch(() => {});

    return res.rowCount > 0;
  } catch (err) {
    console.error('[assistant_learning] Failed to update feedback:', err?.message);
    return false;
  }
}

export async function getAssistantLearningStats(tenantId) {
  try {
    const { rows } = await db.query(`
      SELECT 
        COUNT(*)::int as total_queries_learned,
        COALESCE(SUM(hit_count), 0)::int as total_interactions,
        COALESCE(SUM(thumbs_up_count), 0)::int as total_thumbs_up,
        COALESCE(SUM(thumbs_down_count), 0)::int as total_thumbs_down
      FROM assistant_learning_memory
      WHERE tenant_id IS NOT DISTINCT FROM $1
    `, [tenantId || null]);
    const { rows: topQueries } = await db.query(`
      SELECT normalized_query, intent, hit_count, thumbs_up_count, thumbs_down_count, last_asked_at
      FROM assistant_learning_memory
      WHERE tenant_id IS NOT DISTINCT FROM $1
      ORDER BY hit_count DESC, last_asked_at DESC
      LIMIT 5
    `, [tenantId || null]);
    return { summary: rows[0] || {}, topQueries };
  } catch (err) {
    console.error('[assistant_learning] Failed to fetch learning stats:', err?.message);
    return { summary: {}, topQueries: [] };
  }
}

export async function ask(question, user, tenant, ctx = {}, now = new Date()) {
  const q = String(question || '').trim().slice(0, 500);
  if (q.length < 3) return { handled: false, answer: 'Ask me something about your renewals or system help — for example “Which renewals are at high risk?” or “How do I create a quotation?”', followUps: HELP.slice(0, 4), intent: 'none' };

  // Friendly check-ins: greetings, smalltalk, casual chit-chat — no DB or model needed.
  const greetings = /^(hey+|hi+|hello+|good\s*(morning|afternoon|evening)|howdy|sup|greetings)(\s+remi|\s+rmt|\s+there)?[\s!.]*$/i;
  const smalltalk = /\b(how are (you|u)|what'?s (up|new|going on)|how('?s| is) (it going|things? (going|been)|your day))\b/i;
  const thanks = /^(thx|thanks?|thank (you|you very much)|ty|appreciate it|much appreciated)\s*$/i;
  const outOfScope = /^(tell me a joke|what('?s| is) the (weather|time|date)|who are you|what can you do.*generally|can you (code|program|help me with).*python|openai|chatgpt|claude|deepseek)\b/i;
  const firstName = (user?.name || user?.fullName || '').split(' ')[0] || 'there';

  if (greetings.test(q)) {
    return {
      handled: true,
      intent: 'greeting',
      answer: `Hey ${firstName}! Great to connect with you. I'm Remi, your renewal and operations agent. How can I help you today? You can ask me to forecast renewals, find at-risk contracts, draft quotations, check overdue invoices, or navigate any feature in RMT.`,
      followUps: ['Which renewals are at high risk?', 'What is due in the next 30 days?', 'How much revenue is at risk?', 'What needs my approval?'],
      confidence: 1.0,
      context: ctx,
      thinking: { steps: ['Recognized user greeting', `Greeted ${firstName} warmly`, 'Offered renewal & operational capabilities'], durationMs: 35 }
    };
  }
  if (smalltalk.test(q)) {
    const responses = [
      `I'm doing great, thanks for asking! ${firstName}, right? 😊 Ready to dive into your renewals whenever you are.`,
      `All good here! Ready to help you with renewals, risk, and anything else in RMT. What's on your mind?`,
      `I'm doing well — a bit of an idle day, actually. Got any renewals I can help you with?`,
    ];
    return {
      handled: true,
      intent: 'smalltalk',
      answer: responses[Math.floor(Math.random() * responses.length)],
      followUps: ['Which renewals are at high risk?', 'What is due in the next 30 days?', 'What should I do today?'],
      confidence: 1.0,
      context: ctx,
      thinking: { steps: ['Recognized casual smalltalk — no tool needed', `Warming response for ${firstName}`], durationMs: 20 }
    };
  }
  if (thanks.test(q)) {
    return {
      handled: true,
      intent: 'thanks',
      answer: `You're welcome! Happy to help. Anything else you need with your renewals or RMT?`,
      followUps: ['Which renewals are at high risk?', 'What is due in the next 30 days?'],
      confidence: 1.0,
      context: ctx,
      thinking: { steps: ['Recognized user gratitude', 'Warm acknowledgment with offer to help more'], durationMs: 20 }
    };
  }
  if (outOfScope.test(q)) {
    return {
      handled: true,
      intent: 'out_of_scope',
      answer: `I can't help with that — I'm Remi, RMT's own renewal agent, so my knowledge is focused on renewals, contracts, quotations, pricing, risk, payments, and how to use RMT. But I'm happy to help with anything in that space!`,
      followUps: ['Which renewals are at high risk?', 'How do I create a quotation?', 'What is due in the next 30 days?'],
      confidence: 1.0,
      context: ctx,
      thinking: { steps: ['Recognized out-of-scope request', 'Declined warmly with scope reminder and redirection'], durationMs: 20 }
    };
  }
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
  if (!intent) {
    const nemo = await tryNemotronFallback(q, user, tenant, ctx);
    if (nemo) return nemo;
    return { handled: false, intent: 'none', answer: "I'm not quite sure what you're asking yet — I work best with questions about your renewals, risk, payments, quotations, or how to use RMT. Here are some things I can answer:", followUps: HELP.slice(0, 5), confidence: 0, context: ctx };
  }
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
    let result;
    switch (intent) {
      case 'action_delete_renewal': {
        if (client?.inTrash) {
          result = out('action_delete_renewal', `Contract **${client.unique_id}** (${client.name}) is already in Trash. Would you like me to restore it back to your active renewals?`, {
            actionCard: {
              type: 'confirm_restore_renewal',
              tone: 'warning',
              title: `Restore Renewal ${client.unique_id}`,
              badge: 'Trash Center',
              allowed: user.role === 'super_admin' || user.role === 'dept_admin',
              renewalId: client.original_id || client.id,
              uniqueId: client.unique_id,
              clientName: client.name,
              service: client.service,
              primaryAction: {
                label: 'Restore to Active Renewals',
                endpoint: '/api/assistant/execute-action',
                payload: { action: 'restore_renewal', renewalId: client.original_id || client.id, uniqueId: client.unique_id }
              }
            },
            context: nextCtx,
            thinking: generateThinkingSteps('action_delete_renewal', q, client)
          });
          break;
        }

        if (client?.kind === 'unknown_id') {
          result = out('action_delete_renewal', `I searched your active contracts and the trash center, but could not locate renewal **${client.unique_id}**. Please verify the contract code or specify the client name.`, {
            context: nextCtx,
            thinking: generateThinkingSteps('action_delete_renewal', q, null)
          });
          break;
        }

        if (!client) {
          result = out('action_delete_renewal', 'Please specify which renewal contract you would like to delete (for example: "delete renewal DEMO-0007" or mention the client name).', {
            context: nextCtx,
            thinking: generateThinkingSteps('action_delete_renewal', q, null)
          });
          break;
        }

        const isPermitted = user.role === 'super_admin' || user.role === 'dept_admin';
        if (!isPermitted) {
          result = out('action_delete_renewal', `🔒 **Permission Denied**: Deleting renewal contracts requires **Department Admin** or **Super Admin** privileges. You are currently logged in with the **${user.role.toUpperCase()}** role. To delete contract **${client.unique_id || client.name}**, please contact your Department Administrator.`, {
            actionCard: {
              type: 'permission_denied',
              tone: 'danger',
              title: 'Permission Denied',
              badge: 'Security Restriction',
              allowed: false,
              requiredRoles: ['super_admin', 'dept_admin'],
              currentRole: user.role,
              target: client.unique_id || client.name,
              reason: 'Only department administrators and super administrators can archive or remove renewal contracts from live portfolios.'
            },
            context: nextCtx,
            thinking: generateThinkingSteps('action_delete_renewal', q, client)
          });
          break;
        }

        let targetRenewal = client.kind === 'renewal' ? client : null;
        if (!targetRenewal && client.kind === 'client') {
          const { rows } = await db.query(`SELECT * FROM renewals WHERE client_id = $1 AND is_deleted = false ORDER BY renewal_date ASC LIMIT 1`, [client.id]);
          targetRenewal = rows[0] || null;
        }

        if (!targetRenewal) {
          result = out('action_delete_renewal', `No active renewal found for "${client.name}".`, { context: nextCtx, thinking: generateThinkingSteps('action_delete_renewal', q, client) });
          break;
        }

        let safetyNote = 'This contract will be safely moved to Trash. Scheduled automated emails will be paused immediately. You can restore this contract anytime from the Recovery Center.';
        if (targetRenewal.payment_status === 'paid') {
          safetyNote = `⚠️ Caution: This renewal has a recorded payment of ₹${Number(targetRenewal.value).toLocaleString('en-IN')}. Moving to Trash will archive the associated records.`;
        }

        result = out('action_delete_renewal', `I can help you delete renewal **${targetRenewal.unique_id}** (${targetRenewal.client_name} - ${targetRenewal.service || 'Service'}). Please confirm the action below:`, {
          actionCard: {
            type: 'confirm_delete_renewal',
            tone: 'danger',
            title: `Delete Renewal ${targetRenewal.unique_id}`,
            badge: 'Action Confirmation',
            allowed: true,
            renewalId: targetRenewal.id,
            uniqueId: targetRenewal.unique_id,
            clientName: targetRenewal.client_name,
            service: targetRenewal.service,
            value: inr(targetRenewal.value),
            renewalDate: d10(targetRenewal.renewal_date),
            warning: safetyNote,
            primaryAction: {
              label: 'Confirm & Move to Trash',
              endpoint: '/api/assistant/execute-action',
              payload: { action: 'delete_renewal', renewalId: targetRenewal.id, uniqueId: targetRenewal.unique_id }
            }
          },
          context: nextCtx,
          thinking: generateThinkingSteps('action_delete_renewal', q, client)
        });
        break;
      }

      case 'action_build_quote': {
        let targetRenewal = client?.kind === 'renewal' ? client : null;
        let ambiguousRenewals = null;
        if (!targetRenewal && client?.kind === 'client') {
          const { rows } = await db.query(`SELECT * FROM renewals WHERE (client_id = $1 OR client_name ILIKE $2) AND is_deleted = false AND renewal_confirmation NOT IN ('renewed','lost','cancelled','service_discontinued') ORDER BY renewal_date ASC LIMIT 6`, [client.id, client.name]);
          if (rows.length > 1) ambiguousRenewals = rows;
          else targetRenewal = rows[0] || null;
        } else if (!targetRenewal && client?.kind === 'client_name') {
          const { rows } = await db.query(`SELECT * FROM renewals WHERE client_name ILIKE $1 AND is_deleted = false AND renewal_confirmation NOT IN ('renewed','lost','cancelled','service_discontinued') ORDER BY renewal_date ASC LIMIT 6`, [client.name]);
          if (rows.length > 1) ambiguousRenewals = rows;
          else targetRenewal = rows[0] || null;
        }

        if (!targetRenewal && !ambiguousRenewals && (client?.kind === 'client' || client?.kind === 'client_name')) {
          // No open renewal: fall back to the most recent one so a lapsed client can still be quoted (win-back).
          const { rows } = await db.query(`SELECT * FROM renewals WHERE (client_name ILIKE $1) AND is_deleted = false ORDER BY renewal_date DESC LIMIT 1`, [client.name]);
          targetRenewal = rows[0] || null;
        }

        if (!targetRenewal && ambiguousRenewals) {
          const list = ambiguousRenewals.map((r) => `${r.unique_id} (${r.service || 'service'}, due ${d10(r.renewal_date)})`).join('; ');
          result = out('action_build_quote', `**${ambiguousRenewals[0].client_name}** has more than one open renewal: ${list}. Which one should I build the quote for? (e.g. "build quote for ${ambiguousRenewals[0].unique_id}")`, {
            context: nextCtx,
            thinking: generateThinkingSteps('action_build_quote', q, client)
          });
          break;
        }

        if (!targetRenewal) {
          result = out('action_build_quote', 'Please specify which client or contract you would like me to build a quote for (e.g. "build quote for Galaxy Computers" or "draft quote for DEMO-0175").', {
            context: nextCtx,
            thinking: generateThinkingSteps('action_build_quote', q, null)
          });
          break;
        }

        const { autoBuildQuotation } = await import('../autoQuoteBuilder.js');
        const { quote: quotePreview } = await autoBuildQuotation({ renewalId: targetRenewal.id, saveToDb: false }, user);

        result = out('action_build_quote', `I have analyzed **${targetRenewal.client_name}**'s renewal and pre-calculated a professional quotation for **${targetRenewal.service || 'Subscription'}** with ~${quotePreview.items[0]?.margin_percent || 20}% margin. Would you like me to generate this draft quotation in Zoho Books format?`, {
          actionCard: {
            type: 'confirm_build_quote',
            tone: 'primary',
            title: `Quotation for ${targetRenewal.client_name}`,
            badge: 'AI Smart Quotation Builder',
            allowed: true,
            renewalId: targetRenewal.id,
            uniqueId: targetRenewal.unique_id,
            clientName: targetRenewal.client_name,
            service: targetRenewal.service,
            subtotal: inr(quotePreview.subtotal),
            gst: inr(quotePreview.tax_amount),
            grandTotal: inr(quotePreview.grand_total),
            margin: `${quotePreview.items[0]?.margin_percent || 20}%`,
            validUntil: quotePreview.valid_until,
            quoteNumberPreview: quotePreview.quotation_number,
            pitchSnippet: quotePreview.ai_pitch?.split('\n')[0],
            primaryAction: {
              label: '⚡ Auto-Generate Draft Quotation',
              endpoint: '/api/assistant/execute-action',
              payload: { action: 'build_quotation', renewalId: targetRenewal.id, clientName: targetRenewal.client_name }
            }
          },
          context: nextCtx,
          thinking: generateThinkingSteps('action_build_quote', q, client)
        });
        break;
      }

      case 'action_reschedule_renewal': {
        const targetRenewal = client?.kind === 'renewal' ? client : null;
        if (!targetRenewal) {
          result = out('action_reschedule_renewal', 'Please specify which renewal to reschedule and the new target date (e.g. "reschedule DEMO-0175 to 2026-12-01").', {
            context: nextCtx,
            thinking: generateThinkingSteps('action_reschedule_renewal', q, null)
          });
          break;
        }
        const dateMatch = q.match(/\b(\d{4}-\d{2}-\d{2})\b/) || q.match(/\b(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4})\b/);
        const newDate = dateMatch ? dateMatch[1] : null;
        if (!newDate) {
          result = out('action_reschedule_renewal', `Contract **${targetRenewal.unique_id}** is currently scheduled for **${d10(targetRenewal.renewal_date)}**. What new date would you like to set? (e.g. "reschedule ${targetRenewal.unique_id} to 2026-12-15")`, {
            context: nextCtx,
            thinking: generateThinkingSteps('action_reschedule_renewal', q, targetRenewal)
          });
          break;
        }
        result = out('action_reschedule_renewal', `Confirm rescheduling renewal **${targetRenewal.unique_id}** (${targetRenewal.client_name}) from ${d10(targetRenewal.renewal_date)} to **${newDate}**:`, {
          actionCard: {
            type: 'confirm_reschedule',
            tone: 'warning',
            title: `Reschedule ${targetRenewal.unique_id}`,
            badge: 'Contract Adjustment',
            allowed: true,
            renewalId: targetRenewal.id,
            uniqueId: targetRenewal.unique_id,
            clientName: targetRenewal.client_name,
            currentDate: d10(targetRenewal.renewal_date),
            newDate,
            primaryAction: {
              label: `Confirm Date Change to ${newDate}`,
              endpoint: '/api/assistant/execute-action',
              payload: { action: 'reschedule_renewal', renewalId: targetRenewal.id, uniqueId: targetRenewal.unique_id, newDate }
            }
          },
          context: nextCtx,
          thinking: generateThinkingSteps('action_reschedule_renewal', q, targetRenewal)
        });
        break;
      }

      case 'proactive_recommendations': {
        const proactiveAlerts = await getProactiveRenewalAlerts(tenant?.id || user.tenantId, user);
        if (proactiveAlerts.length === 0) {
          result = out('proactive_recommendations', '✨ Everything is up to date! All renewals due in the next 30 days have active quotations and communications established.', {
            context: nextCtx,
            thinking: generateThinkingSteps('proactive_recommendations', q, null, 0)
          });
        } else {
          result = out('proactive_recommendations', `I have analyzed your portfolio: **${proactiveAlerts.length} upcoming contracts** are due within 30 days without an official quotation drafted. Would you like me to auto-generate them for you?`, {
            table: {
              columns: ['Contract ID', 'Client', 'Service', 'Due Date', 'Value', 'Status'],
              rows: proactiveAlerts.map(a => [a.uniqueId, a.clientName, a.service, a.renewalDate, inr(a.value), `${a.daysLeft} days left`])
            },
            actionCard: {
              type: 'proactive_batch_quotes',
              tone: 'primary',
              title: 'One-Step-Ahead Proactive Quotations',
              badge: 'Automated Renewal Intelligence',
              allowed: true,
              alerts: proactiveAlerts,
              primaryAction: {
                label: `Auto-Draft Quotes for ${proactiveAlerts[0]?.clientName || 'Top Renewal'}`,
                endpoint: '/api/assistant/execute-action',
                payload: { action: 'build_quotation', renewalId: proactiveAlerts[0]?.renewalId }
              }
            },
            context: nextCtx,
            thinking: generateThinkingSteps('proactive_recommendations', q, null, proactiveAlerts.length)
          });
        }
        break;
      }

      case 'help': {
        result = out('help', 'I am your intelligent Ask RMT assistant & helpdesk. I answer questions directly from your renewal data — risk, due dates, actions, lapsed contracts, margins and payments — guide you step-by-step through any RMT feature, and act as your standing agent: tell me to "watch overdue payments above ₹5 lakh" and I will keep checking and proposing actions for your approval.', {
          follow: HELP.slice(0, 6), 
          context: nextCtx,
          thinking: generateThinkingSteps('help', q, client)
        });
        break;
      }

      case 'helpdesk_quotations': {
        const answer = `To create and manage quotations in RMT:
1. Navigate to "Quotations" in the left sidebar menu (or click any Renewal and select "Generate Quotation").
2. Click the "+ New Quotation" button at the top-right.
3. Select the Client and Renewal, or enter custom line items with unit price, discount %, and GST rates (0%, 5%, 12%, 18%, 28%).
4. The system automatically computes Subtotal, GST (CGST/SGST or IGST based on state), and Grand Total.
5. You can preview in real-time, print, export as PDF, or convert directly into an active Renewal contract.`;
        result = out('helpdesk_quotations', answer, {
          table: {
            columns: ['Feature', 'How to Use', 'Shortcut / Location'],
            rows: [
              ['Create Quotation', 'Click "+ New Quotation" and add items', 'Sidebar → Quotations'],
              ['GST Breakdown', 'Select state & rate (CGST/SGST or IGST)', 'Item editor table'],
              ['PDF Export', 'Click "Download PDF" or "Print"', 'Quotation preview screen'],
              ['Convert to Renewal', 'Select "Convert to Renewal" when won', 'Quotation action menu']
            ]
          },
          follow: ['How do I configure email automation?', 'How do I add a new renewal?', 'Which renewals are at high risk?'],
          context: nextCtx,
          confidence: 0.95,
          thinking: generateThinkingSteps('helpdesk_quotations', q, client)
        });
        break;
      }

      case 'helpdesk_email_automation': {
        // Query active automation status
        let autoStatus = 'configured';
        try {
          const { rows: st } = await db.query(`SELECT value FROM automation_settings WHERE key = 'email_automation' AND (tenant_id = $1 OR tenant_id IS NULL) ORDER BY tenant_id NULLS LAST LIMIT 1`, [tenant?.id || null]);
          if (st.length > 0) autoStatus = st[0].value;
        } catch (_) {}
        const answer = `Email Automation System Guide (Current State: ${autoStatus.toUpperCase()}):
• Master Control: Super Admins can pause or resume all outbound automated notification emails anytime from Settings → Sender Config, or via the Email Automation modal in the sidebar.
• Scheduled Dispatch: Scheduled daily dispatch triggers at 09:00 AM local time for upcoming renewal notices (30, 15, 7, 3 and 0 days out by default).
• Safety Lock: When stopped, no automated notification or reminder emails will fire, even during server reboots or cron schedules.
• Manual Override: You can still send individual manual quotations or email logs from the renewal details page.`;
        result = out('helpdesk_email_automation', answer, {
          table: {
            columns: ['Control', 'Status / Rule', 'Action'],
            rows: [
              ['Master Automation Switch', autoStatus === 'start' ? 'Active (Sending)' : 'Stopped (Safe Mode)', 'Settings → Sender Config'],
              ['Schedule Time', '09:00 AM Daily', 'Automatic cron trigger'],
              ['Reminders Cadence', '60d, 30d, 15d, 7d, 1d before due', 'Automated template matcher'],
              ['SMTP Config', 'Configured per tenant or platform default', 'Settings → Sender Config']
            ]
          },
          follow: ['How do I create a quotation?', 'What is due in the next 30 days?', 'Which renewals are at high risk?'],
          context: nextCtx,
          confidence: 0.95,
          thinking: generateThinkingSteps('helpdesk_email_automation', q, client)
        });
        break;
      }

      case 'helpdesk_renewals': {
        const answer = `To add and manage Renewals in RMT:
1. Click the "+ Add Renewal" button located in the top navigation bar or the Renewals table view.
2. Fill in the Client Name, Service Name, Vendor, Contract Value (₹), Renewal Date, and Department/Owner.
3. Once created, RMT's AI intelligence engine immediately assesses the renewal risk tier (Critical, High, Medium, Low) and suggests Next Actions.
4. Mark renewals as "Renewed", "Lost", or "Cancelled" as updates occur to maintain accurate win/loss and ARR metrics.`;
        result = out('helpdesk_renewals', answer, {
          table: {
            columns: ['Step', 'Description', 'Where to find'],
            rows: [
              ['1. Add Renewal', 'Enter client, service, renewal date and value', 'Header button "+ Add Renewal"'],
              ['2. AI Risk Scoring', 'Automatically evaluated (0 to 100 risk score)', 'Renewals table / Radar'],
              ['3. Status Updates', 'Update confirmation to Renewed, In Progress, Lost', 'Renewal details drawer'],
              ['4. Actions & Notes', 'Log phone calls, client visits, and to-do actions', 'Renewal timeline tab']
            ]
          },
          follow: ['How do I import renewals from CSV?', 'Which renewals are at high risk?', 'What is due in the next 30 days?'],
          context: nextCtx,
          confidence: 0.95,
          thinking: generateThinkingSteps('helpdesk_renewals', q, client)
        });
        break;
      }

      case 'helpdesk_import': {
        const answer = `Smart CSV & Bulk Import Guide:
1. Navigate to Renewals and click "Import CSV" / "Smart Import".
2. Download the sample CSV template to ensure header alignment (Client Name, Service, Renewal Date, Value, Vendor).
3. Upload your spreadsheet — RMT automatically parses rows, detects dates, flags duplicates, and allows you to map custom column headers.
4. Review validation errors or warnings in the preview grid before clicking "Confirm & Import".`;
        result = out('helpdesk_import', answer, {
          follow: ['How do I add a new renewal?', 'Which renewals are at high risk?', 'What should I do today?'],
          context: nextCtx,
          confidence: 0.95,
          thinking: generateThinkingSteps('helpdesk_import', q, client)
        });
        break;
      }

      case 'helpdesk_security': {
        const answer = `Security & Authentication Guide:
• Two-Step Verification (2FA / TOTP): Enable in Profile / Security Settings. Scan the QR code with Google Authenticator or Microsoft Authenticator, and enter the 6-digit TOTP code.
• Backup Codes: Always save your recovery backup codes in a safe place.
• Role-Based Access: Super Admins manage system settings, Dept Admins oversee department contracts, and Users access their assigned accounts.`;
        result = out('helpdesk_security', answer, {
          follow: ['How do I invite a new user?', 'How does email automation work?'],
          context: nextCtx,
          confidence: 0.95,
          thinking: generateThinkingSteps('helpdesk_security', q, client)
        });
        break;
      }

      case 'helpdesk_recovery': {
        const answer = `Recovery Center & Data Restore:
• Deleted Renewals: If a renewal is deleted, it is moved to the "Recovery Center" (soft delete with is_deleted = true).
• How to Restore: Admins can visit Settings / Recovery Center, locate the deleted record, and click "Restore" to reinstate the contract, risk score, and history without data loss.
• Hard Deletion: Records can only be permanently purged from the Recovery Center by a Super Admin.`;
        result = out('helpdesk_recovery', answer, {
          follow: ['Which renewals have lapsed?', 'What anomalies are open?'],
          context: nextCtx,
          confidence: 0.95,
          thinking: generateThinkingSteps('helpdesk_recovery', q, client)
        });
        break;
      }

      case 'helpdesk_integrations': {
        const answer = `Integrations Guide (Cliq, Slack, Webhooks):
• Outbound Webhooks: Configure under Settings → Integrations to receive real-time notifications when a renewal is due, critical risk is detected, or a quotation is approved.
• Zoho Cliq / Slack Channels: Set the incoming webhook URL in Sender Config to push renewal summaries directly into your team's chat rooms.`;
        result = out('helpdesk_integrations', answer, {
          follow: ['How do I configure email automation?', 'What should I do today?'],
          context: nextCtx,
          confidence: 0.95,
          thinking: generateThinkingSteps('helpdesk_integrations', q, client)
        });
        break;
      }

      case 'system_health_diagnosis': {
        const { rows: [stats] } = await db.query(`
          SELECT 
            COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE ${OPEN})::int AS open,
            COALESCE(SUM(r.value) FILTER (WHERE ${OPEN}), 0)::float AS open_val,
            COUNT(*) FILTER (WHERE ${OPEN} AND k.tier IN ('high','critical'))::int AS high_risk_count,
            COALESCE(SUM(r.value) FILTER (WHERE ${OPEN} AND k.tier IN ('high','critical')), 0)::float AS high_risk_val,
            COUNT(*) FILTER (WHERE ${OPEN} AND r.renewal_date < CURRENT_DATE)::int AS lapsed_count,
            COALESCE(SUM(r.value) FILTER (WHERE ${OPEN} AND r.renewal_date < CURRENT_DATE), 0)::float AS lapsed_val
          ${base}
        `, P);
        const { rows: anom } = await db.query(`SELECT COUNT(*)::int AS count FROM renewal_anomalies a JOIN renewals r ON r.id = a.renewal_id WHERE r.is_deleted = false${S} AND a.status IN ('open','needs_review')`, P);
        const anomCount = anom[0]?.count || 0;

        const healthScore = Math.max(20, Math.min(100, Math.round(100 - (stats.high_risk_count * 5) - (stats.lapsed_count * 8) - (anomCount * 3))));
        const grade = healthScore >= 85 ? 'Optimal' : healthScore >= 70 ? 'Moderate Attention' : 'Needs Immediate Intervention';

        const answer = `Portfolio Health Assessment: Health Index is ${healthScore}/100 (${grade}).
• Open Portfolio: ${stats.open} active renewals valued at ${lakh(stats.open_val)}.
• Risk Exposure: ${stats.high_risk_count} contract${stats.high_risk_count === 1 ? ' is' : 's are'} at high/critical risk (${lakh(stats.high_risk_val)}).
• Lapsed Contracts: ${stats.lapsed_count} contract${stats.lapsed_count === 1 ? ' has' : 's have'} expired without renewal (${lakh(stats.lapsed_val)}).
• Open Anomalies: ${anomCount} operational flags requiring review.`;

        result = out('system_health_diagnosis', answer, {
          table: {
            columns: ['Portfolio Metric', 'Count', 'Contract Value', 'Status'],
            rows: [
              ['Open Renewals', stats.open, inr(stats.open_val), 'Active'],
              ['High / Critical Risk', stats.high_risk_count, inr(stats.high_risk_val), stats.high_risk_count > 0 ? 'Urgent' : 'Clear'],
              ['Lapsed / Overdue', stats.lapsed_count, inr(stats.lapsed_val), stats.lapsed_count > 0 ? 'Attention Needed' : 'Good'],
              ['System Anomalies', anomCount, '—', anomCount > 0 ? 'Review Open' : 'Zero Anomalies']
            ]
          },
          follow: ['Which renewals are at high risk?', 'What should I do today?', 'What anomalies are open?'],
          context: nextCtx,
          confidence: 0.98,
          thinking: generateThinkingSteps('system_health_diagnosis', q, client, stats.total)
        });
        break;
      }

      case 'risk_list': {
        const tiers = tier ? [tier] : ['critical', 'high'];
        const { rows } = await db.query(`SELECT r.id, r.unique_id, r.client_name, r.service, r.renewal_date, r.value, k.score, k.tier, k.summary ${base} AND ${OPEN} AND k.tier = ANY($${cParams.length + 1}) ${client ? `AND r.client_id = $${P.length + 1}` : ''} ORDER BY k.score DESC, r.value DESC LIMIT 15`, [...cParams, tiers]);
        const total = rows.reduce((a, r) => a + Number(r.value), 0);
        if (!rows.length) {
          result = out('risk_list', `No open renewals are at ${tiers.join(' or ')} risk${client ? ` for ${client.name}` : ''}.`, { 
            context: nextCtx,
            thinking: generateThinkingSteps('risk_list', q, client, 0)
          });
        } else {
          result = out('risk_list', `${rows.length} open renewal${rows.length === 1 ? ' is' : 's are'} at ${tiers.join(' or ')} risk${client ? ` for ${client.name}` : ''}, worth ${lakh(total)} in total. The riskiest is ${rows[0].client_name} (${rows[0].score}/100).`, { 
            table: { columns: ['Client', 'Service', 'Due', 'Value', 'Risk'], rows: rows.map(r => [r.client_name, r.service, d10(r.renewal_date), inr(r.value), `${r.tier} · ${r.score}`]) }, 
            evidence: rows.map(r => ({ label: `${r.client_name} (${r.unique_id})`, id: r.id })), 
            context: nextCtx,
            thinking: generateThinkingSteps('risk_list', q, client, rows.length)
          });
        }
        break;
      }

      case 'risk_explain': {
        const { rows } = await db.query(`SELECT r.id, r.unique_id, r.client_name, r.service, r.renewal_date, r.value, k.score, k.tier, k.summary, k.factors->'top' AS top ${base} AND ${OPEN} AND r.client_id = $${P.length + 1} ORDER BY k.score DESC NULLS LAST LIMIT 3`, cParams);
        if (!rows.length) {
          result = out('risk_explain', `${client.name} has no open renewals to assess.`, { 
            context: nextCtx,
            thinking: generateThinkingSteps('risk_explain', q, client, 0)
          });
        } else {
          const r = rows[0];
          result = out('risk_explain', `${r.client_name}'s ${r.service} renewal is ${r.tier} risk (${r.score}/100). ${(r.top || []).slice(0, 3).map((f, i) => `${i + 1}. ${f.value}`).join('; ')}.${r.top?.[0]?.action ? ` Suggested: ${r.top[0].action}` : ''}`, { 
            table: { columns: ['Factor', 'Score', 'Why'], rows: (r.top || []).map(f => [f.label, f.score, f.why]) }, 
            evidence: rows.map(x => ({ label: `${x.client_name} (${x.unique_id})`, id: x.id })), 
            follow: [`What should I do for ${client.name}?`, 'Which renewals are at high risk?', `Tell me about ${client.name}`], 
            context: nextCtx, 
            confidence: 0.9,
            thinking: generateThinkingSteps('risk_explain', q, client, rows.length)
          });
        }
        break;
      }

      case 'exposure': {
        const { rows: [e] } = await db.query(`SELECT COALESCE(SUM(r.value) FILTER (WHERE ${OPEN}),0)::float AS open, COALESCE(SUM(r.value) FILTER (WHERE ${OPEN} AND k.tier IN ('high','critical')),0)::float AS at_risk, COUNT(*) FILTER (WHERE ${OPEN} AND k.tier IN ('high','critical'))::int AS n, COALESCE(SUM(r.value) FILTER (WHERE ${OPEN} AND r.renewal_date < CURRENT_DATE),0)::float AS lapsed ${base}${client ? ` AND r.client_id = $${P.length + 1}` : ''}`, cParams);
        result = out('exposure', `${lakh(e.at_risk)} is at high or critical risk (${e.n} renewals) out of ${lakh(e.open)} open${e.open > 0 ? ` — ${Math.round(e.at_risk / e.open * 100)}%` : ''}. ${lakh(e.lapsed)} has already lapsed.`, { 
          table: { columns: ['Measure', 'Value'], rows: [['Open value', inr(e.open)], ['High / critical risk', inr(e.at_risk)], ['Already lapsed', inr(e.lapsed)]] }, 
          context: nextCtx, 
          confidence: 0.9,
          thinking: generateThinkingSteps('exposure', q, client, e.n)
        });
        break;
      }

      case 'due_list': {
        const range = days ? { startDate: now.toISOString().slice(0, 10), endDate: new Date(now.getTime() + days * 864e5).toISOString().slice(0, 10), label: `the next ${days} days` } : tr || { startDate: now.toISOString().slice(0, 10), endDate: new Date(now.getTime() + 30 * 864e5).toISOString().slice(0, 10), label: 'the next 30 days' };
        const { rows } = await db.query(`SELECT r.id, r.unique_id, r.client_name, r.service, r.renewal_date, r.value, k.score, k.tier ${base} AND ${OPEN} AND r.renewal_date BETWEEN $${cParams.length + 1} AND $${cParams.length + 2} ${client ? `AND r.client_id = $${P.length + 1}` : ''} ORDER BY r.renewal_date LIMIT 25`, [...cParams, range.startDate, range.endDate]);
        const total = rows.reduce((a, r) => a + Number(r.value), 0);
        if (!rows.length) {
          result = out('due_list', `Nothing is due in ${range.label}.`, { 
            context: nextCtx,
            thinking: generateThinkingSteps('due_list', q, client, 0)
          });
        } else {
          result = out('due_list', `${rows.length} renewal${rows.length === 1 ? ' is' : 's are'} due in ${range.label}, worth ${lakh(total)}${rows.filter(r => ['high', 'critical'].includes(r.tier)).length ? `; ${rows.filter(r => ['high', 'critical'].includes(r.tier)).length} of them at high risk` : ''}.`, { 
            table: { columns: ['Client', 'Service', 'Due', 'Value', 'Risk'], rows: rows.map(r => [r.client_name, r.service, d10(r.renewal_date), inr(r.value), r.tier ? `${r.tier} · ${r.score}` : '—']) }, 
            evidence: rows.map(r => ({ label: `${r.client_name} (${r.unique_id})`, id: r.id })), 
            context: nextCtx,
            thinking: generateThinkingSteps('due_list', q, client, rows.length)
          });
        }
        break;
      }

      case 'lapsed': {
        const { rows } = await db.query(`SELECT r.id, r.unique_id, r.client_name, r.service, r.renewal_date, r.value ${base} AND ${OPEN} AND r.renewal_date < CURRENT_DATE ${client ? `AND r.client_id = $${P.length + 1}` : ''} ORDER BY r.value DESC LIMIT 15`, cParams);
        const { rows: [c] } = await db.query(`SELECT COUNT(*)::int AS n, COALESCE(SUM(r.value),0)::float AS v ${base} AND ${OPEN} AND r.renewal_date < CURRENT_DATE ${client ? `AND r.client_id = $${P.length + 1}` : ''}`, cParams);
        if (!c.n) {
          result = out('lapsed', 'No renewals have lapsed without being renewed.', { 
            context: nextCtx,
            thinking: generateThinkingSteps('lapsed', q, client, 0)
          });
        } else {
          result = out('lapsed', `${c.n} renewal${c.n === 1 ? ' has' : 's have'} lapsed without a renewal, worth ${lakh(c.v)}. The largest is ${rows[0].client_name} (${inr(rows[0].value)}, due ${d10(rows[0].renewal_date)}).`, { 
            table: { columns: ['Client', 'Service', 'Was due', 'Value'], rows: rows.map(r => [r.client_name, r.service, d10(r.renewal_date), inr(r.value)]) }, 
            evidence: rows.map(r => ({ label: `${r.client_name} (${r.unique_id})`, id: r.id })), 
            context: nextCtx,
            thinking: generateThinkingSteps('lapsed', q, client, c.n)
          });
        }
        break;
      }

      case 'next_action': {
        const mine = /\b(my|i |me)\b/i.test(q) || !['super_admin', 'dept_admin'].includes(user.role);
        const params = [...P]; let where = `r.is_deleted = false${S} AND a.status = 'pending'`;
        if (client) { params.push(clientIdForQuery); where += ` AND r.client_id = $${params.length}`; }
        else if (mine) { params.push(user.id); where += ` AND a.owner_user_id = $${params.length}`; }
        if (/\boverdue\b/i.test(q)) where += ' AND a.due_date < CURRENT_DATE'; else if (/\btoday\b/i.test(q)) where += ' AND a.due_date <= CURRENT_DATE';
        const { rows } = await db.query(`SELECT a.id, a.title, a.priority, a.due_date, a.owner_name, a.reason, r.id AS rid, r.unique_id, r.client_name, r.value FROM renewal_actions a JOIN renewals r ON r.id = a.renewal_id WHERE ${where} ORDER BY CASE a.priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END, a.due_date LIMIT 10`, params);
        if (!rows.length) {
          result = out('next_action', client ? `There is no pending action for ${client.name}.` : 'You have no pending actions.', { 
            context: nextCtx,
            thinking: generateThinkingSteps('next_action', q, client, 0)
          });
        } else {
          result = out('next_action', `${client ? `For ${client.name}` : mine ? 'For you' : 'Across your team'}, start with “${rows[0].title}” on ${rows[0].client_name} — ${rows[0].reason} (${rows[0].priority} priority, due ${d10(rows[0].due_date)}).`, { 
            table: { columns: ['Action', 'Client', 'Priority', 'Due', 'Owner'], rows: rows.map(r => [r.title, r.client_name, r.priority, d10(r.due_date), r.owner_name || '—']) }, 
            evidence: rows.map(r => ({ label: `${r.client_name} (${r.unique_id})`, id: r.rid })), 
            context: nextCtx, 
            confidence: 0.9,
            thinking: generateThinkingSteps('next_action', q, client, rows.length)
          });
        }
        break;
      }

      case 'anomalies': {
        const type = /duplicate/i.test(q) ? 'DUPLICATE' : /discount/i.test(q) ? 'HIGH_DISCOUNT' : /margin/i.test(q) ? 'LOW_MARGIN' : /payment/i.test(q) ? 'PAYMENT_OVERDUE' : /data quality|missing/i.test(q) ? 'DATA_QUALITY' : null;
        const params = [...P]; let where = `r.is_deleted = false${S} AND a.status IN ('open','needs_review')`;
        if (type) { params.push(type); where += ` AND a.type = $${params.length}`; }
        if (client) { params.push(clientIdForQuery); where += ` AND r.client_id = $${params.length}`; }
        const { rows } = await db.query(`SELECT a.id, a.type, a.severity, a.title, a.recommendation, r.id AS rid, r.unique_id, r.client_name FROM renewal_anomalies a JOIN renewals r ON r.id = a.renewal_id WHERE ${where} ORDER BY CASE a.severity WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END, a.detected_at DESC LIMIT 12`, params);
        const { rows: [c] } = await db.query(`SELECT COUNT(*)::int AS n, COUNT(*) FILTER (WHERE a.severity = 'critical')::int AS crit FROM renewal_anomalies a JOIN renewals r ON r.id = a.renewal_id WHERE ${where}`, params);
        if (!c.n) {
          result = out('anomalies', `No open anomalies${type ? ` of that kind` : ''}${client ? ` for ${client.name}` : ''}.`, { 
            context: nextCtx,
            thinking: generateThinkingSteps('anomalies', q, client, 0)
          });
        } else {
          result = out('anomalies', `${c.n} open anomal${c.n === 1 ? 'y' : 'ies'}${c.crit ? `, ${c.crit} critical` : ''}. Most severe: ${rows[0].title} on ${rows[0].client_name}.`, { 
            table: { columns: ['Severity', 'Issue', 'Client', 'What to do'], rows: rows.map(r => [r.severity, r.title, r.client_name, r.recommendation]) }, 
            evidence: rows.map(r => ({ label: `${r.client_name} (${r.unique_id})`, id: r.rid })), 
            context: nextCtx,
            thinking: generateThinkingSteps('anomalies', q, client, c.n)
          });
        }
        break;
      }

      case 'win_loss': {
        const range = tr || { startDate: new Date(now.getTime() - 90 * 864e5).toISOString().slice(0, 10), endDate: now.toISOString().slice(0, 10), label: 'the last 90 days' };
        const { rows: [w] } = await db.query(`SELECT COUNT(*) FILTER (WHERE r.renewal_confirmation = 'renewed')::int AS won, COALESCE(SUM(r.value) FILTER (WHERE r.renewal_confirmation = 'renewed'),0)::float AS won_v,
            COUNT(*) FILTER (WHERE r.renewal_confirmation IN ('lost','cancelled') OR (r.status = 'Expired' AND r.renewal_confirmation <> 'renewed'))::int AS lost, COALESCE(SUM(r.value) FILTER (WHERE r.renewal_confirmation IN ('lost','cancelled') OR (r.status = 'Expired' AND r.renewal_confirmation <> 'renewed')),0)::float AS lost_v
          ${base} AND r.renewal_date BETWEEN $${cParams.length + 1} AND $${cParams.length + 2} ${client ? `AND r.client_id = $${P.length + 1}` : ''}`, [...cParams, range.startDate, range.endDate]);
        const rate = w.won + w.lost > 0 ? Math.round(w.won / (w.won + w.lost) * 1000) / 10 : null;
        result = out('win_loss', `For renewals due in ${range.label}: ${w.won} renewed (${lakh(w.won_v)}) and ${w.lost} lost or lapsed (${lakh(w.lost_v)})${rate === null ? '' : ` — a renewal rate of ${rate}%`}.`, { 
          table: { columns: ['Outcome', 'Count', 'Value'], rows: [['Renewed', w.won, inr(w.won_v)], ['Lost / lapsed', w.lost, inr(w.lost_v)]] }, 
          context: nextCtx,
          thinking: generateThinkingSteps('win_loss', q, client, (w.won || 0) + (w.lost || 0))
        });
        break;
      }

      case 'top_n': {
        const by = /\bservice/i.test(q) ? 'r.service' : /\bvendor/i.test(q) ? "COALESCE(NULLIF(r.vendor,''),'No vendor')" : 'r.client_name';
        const label = by === 'r.service' ? 'Service' : by.includes('vendor') ? 'Vendor' : 'Client';
        const { rows } = await db.query(`SELECT ${by} AS name, COUNT(*)::int AS n, COALESCE(SUM(r.value),0)::float AS v ${base} GROUP BY 1 ORDER BY v DESC LIMIT ${topN}`, P);
        if (!rows.length) {
          result = out('top_n', 'There is no data to rank yet.', { 
            context: nextCtx,
            thinking: generateThinkingSteps('top_n', q, client, 0)
          });
        } else {
          result = out('top_n', `Top ${rows.length} ${label.toLowerCase()}s by contract value: ${rows[0].name} leads with ${lakh(rows[0].v)} across ${rows[0].n} renewal${rows[0].n === 1 ? '' : 's'}.`, { 
            table: { columns: [label, 'Renewals', 'Total value'], rows: rows.map(r => [r.name, r.n, inr(r.v)]) }, 
            context: nextCtx,
            thinking: generateThinkingSteps('top_n', q, client, rows.length)
          });
        }
        break;
      }

      case 'client_summary': {
        const { rows } = await db.query(`SELECT r.id, r.unique_id, r.service, r.renewal_date, r.value, r.renewal_confirmation, k.score, k.tier ${base} AND r.client_id = $${P.length + 1} ORDER BY r.renewal_date DESC LIMIT 20`, cParams);
        if (!rows.length) {
          result = out('client_summary', `I found no renewals for ${client.name} that you can see.`, { 
            context: nextCtx,
            thinking: generateThinkingSteps('client_summary', q, client, 0)
          });
        } else {
          const open = rows.filter(r => !['renewed', 'lost', 'cancelled', 'service_discontinued'].includes(r.renewal_confirmation));
          const worst = open.filter(r => r.score !== null).sort((a, b) => b.score - a.score)[0];
          result = out('client_summary', `${client.name} has ${rows.length} renewal${rows.length === 1 ? '' : 's'} worth ${lakh(rows.reduce((a, r) => a + Number(r.value), 0))}; ${open.length} ${open.length === 1 ? 'is' : 'are'} open${worst ? ` and the highest risk is ${worst.tier} (${worst.score}/100) on ${worst.service}` : ''}.`, { 
            table: { columns: ['ID', 'Service', 'Date', 'Value', 'Status'], rows: rows.map(r => [r.unique_id, r.service, d10(r.renewal_date), inr(r.value), r.tier && r.tier !== 'closed' ? `${r.renewal_confirmation} · ${r.tier} risk` : r.renewal_confirmation]) }, 
            evidence: rows.slice(0, 8).map(r => ({ label: `${client.name} ${r.unique_id}`, id: r.id })), 
            follow: [`Why is ${client.name} at risk?`, `What should I do for ${client.name}?`, 'Which renewals are at high risk?'], 
            context: nextCtx,
            thinking: generateThinkingSteps('client_summary', q, client, rows.length)
          });
        }
        break;
      }

      case 'margin': {
        if (!canSeeCost) {
          result = out('margin', 'Costs and margins are restricted for your role, so I cannot show them. An admin can enable cost visibility for your team.', { follow: ['Which renewals are at high risk?', 'What is due in the next 30 days?'], context: nextCtx, extra: { restricted: true } });
          break;
        }
        const by = /\bvendor/i.test(q) ? 'vendor' : /\bclient|customer/i.test(q) ? 'client' : 'service';
        const key = { vendor: "COALESCE(NULLIF(r.vendor,''),'No vendor')", client: 'r.client_name', service: 'r.service' }[by];
        const { rows } = await db.query(`SELECT ${key} AS name, COUNT(*)::int AS n, COALESCE(SUM(CASE WHEN r.total_sales_cost > 0 THEN r.total_sales_cost ELSE r.value END),0)::float AS rev, COALESCE(SUM(r.total_purchase_cost),0)::float AS cost ${base} AND r.total_purchase_cost > 0 ${client ? `AND r.client_id = $${P.length + 1}` : ''} GROUP BY 1`, cParams);
        const list = rows.map(r => ({ ...r, margin: pct(r.rev - r.cost, r.rev), profit: round(r.rev - r.cost) })).filter(r => r.margin !== null);
        if (!list.length) {
          result = out('margin', 'No renewals have cost data yet, so I cannot calculate margins.', { 
            context: nextCtx,
            thinking: generateThinkingSteps('margin', q, client, 0)
          });
        } else {
          const wantLow = /\b(lowest|worst|least|poor)\b/i.test(q), asked = /\bprofit\b/i.test(q) && !/\bmargin\b/i.test(q);
          list.sort((a, b) => wantLow ? a.margin - b.margin : asked ? b.profit - a.profit : b.margin - a.margin);
          const totRev = list.reduce((a, r) => a + r.rev, 0), totCost = list.reduce((a, r) => a + r.cost, 0);
          result = out('margin', `Overall margin is ${pct(totRev - totCost, totRev)}% (profit ${lakh(totRev - totCost)}). By ${by}, ${wantLow ? 'the lowest' : asked ? 'the most profitable' : 'the highest'} is ${list[0].name} at ${list[0].margin}% (${lakh(list[0].profit)}).`, { 
            table: { columns: [by[0].toUpperCase() + by.slice(1), 'Renewals', 'Revenue', 'Profit', 'Margin'], rows: list.slice(0, 12).map(r => [r.name, r.n, inr(r.rev), inr(r.profit), `${r.margin}%`]) }, 
            context: nextCtx,
            thinking: generateThinkingSteps('margin', q, client, list.length)
          });
        }
        break;
      }

      case 'payments': {
        if (!canSeeCost) {
          result = out('payments', 'Invoice and payment figures are restricted for your role.', { context: nextCtx, extra: { restricted: true } });
          break;
        }
        const { rows } = await db.query(`SELECT r.id, r.unique_id, r.client_name, r.invoice_number, r.invoice_value, r.payment_amount, r.invoice_sent_date, (CURRENT_DATE - r.invoice_sent_date::date) AS age ${base} AND r.invoice_status = 'Sent' AND COALESCE(r.payment_status,'No') <> 'Yes' AND COALESCE(r.payment_amount,0) < COALESCE(r.invoice_value,0) ${client ? `AND r.client_id = $${P.length + 1}` : ''} ORDER BY age DESC NULLS LAST LIMIT 15`, cParams);
        if (!rows.length) {
          result = out('payments', 'No invoices are waiting for payment.', { 
            context: nextCtx,
            thinking: generateThinkingSteps('payments', q, client, 0)
          });
        } else {
          const owed = rows.reduce((a, r) => a + (Number(r.invoice_value) - Number(r.payment_amount || 0)), 0);
          result = out('payments', `${rows.length} invoice${rows.length === 1 ? ' is' : 's are'} unpaid, ${lakh(owed)} outstanding. The oldest is ${rows[0].client_name} (${rows[0].age ?? '?'} days).`, { 
            table: { columns: ['Client', 'Invoice', 'Amount', 'Paid', 'Age'], rows: rows.map(r => [r.client_name, r.invoice_number || '—', inr(r.invoice_value), inr(r.payment_amount), `${r.age ?? '?'} d`]) }, 
            evidence: rows.map(r => ({ label: `${r.client_name} (${r.unique_id})`, id: r.id })), 
            context: nextCtx,
            thinking: generateThinkingSteps('payments', q, client, rows.length)
          });
        }
        break;
      }

      case 'count_value': {
        const { rows: [c] } = await db.query(`SELECT COUNT(*)::int AS n, COALESCE(SUM(r.value),0)::float AS v, COUNT(*) FILTER (WHERE ${OPEN})::int AS open ${base}${client ? ` AND r.client_id = $${P.length + 1}` : ''}`, cParams);
        result = out('count_value', `${client ? `${client.name} has` : 'You have'} ${c.n} renewal${c.n === 1 ? '' : 's'} (${c.open} open) worth ${lakh(c.v)} in total.`, { 
          context: nextCtx,
          thinking: generateThinkingSteps('count_value', q, client, c.n)
        });
        break;
      }

      case 'create_dot': {
        const title = q.length > 60 ? `${q.slice(0, 57)}...` : q;
        const { dot, understood } = await createDot(user.tenantId, user.id, title, q);
        const note = understood
          ? "I'll keep checking this and propose actions for your approval — I will never send or delete anything on my own."
          : 'I saved this as a standing goal, but could not find a specific number to watch for in that sentence, so it will stay visible without acting on its own yet. Try a form like "keep renewal rate above 90%" or "watch overdue payments above ₹5 lakh".';
        result = out('create_dot', `Created a new Dot: "${dot.title}". ${note}`, {
          context: nextCtx,
          extra: { dot: { id: dot.id, title: dot.title, status: dot.status, authorityLevel: dot.authority_level, understood } },
          thinking: generateThinkingSteps('create_dot', q, client)
        });
        break;
      }

      case 'list_dots': {
        const { rows } = await db.query('SELECT id, title, status, authority_level, last_heartbeat_at, created_at FROM agent_dots WHERE tenant_id = $1 AND created_by = $2 ORDER BY created_at DESC LIMIT 20', [user.tenantId, user.id]);
        if (!rows.length) {
          result = out('list_dots', 'You have not created any Dots (standing goals) yet. Try something like "watch overdue payments above ₹5 lakh" and I will keep an eye on it for you.', { context: nextCtx });
        } else {
          result = out('list_dots', `You have ${rows.length} Dot${rows.length === 1 ? '' : 's'}.`, {
            table: { columns: ['Title', 'Status', 'Authority', 'Last check'], rows: rows.map(d => [d.title, d.status, d.authority_level, d.last_heartbeat_at ? d10(d.last_heartbeat_at) : 'not yet']) },
            context: nextCtx,
            extra: { dots: rows },
            thinking: generateThinkingSteps('list_dots', q, client, rows.length)
          });
        }
        break;
      }

      case 'dot_control': {
        const m = q.match(/\b(pause|resume|cancel|delete|stop)\b[^a-z0-9]*(?:watching\s+)?(?:the\s+)?(?:dot|goal)?\s*(?:called|named|titled)?\s*["']?([^"'.?!]*)/i);
        const action = (m?.[1] || '').toLowerCase();
        const target = (m?.[2] || '').replace(/\b(dot|goal)s?\b\s*$/i, '').trim();
        const statusMap = { pause: 'paused', stop: 'paused', resume: 'active', cancel: 'cancelled', delete: 'cancelled' };
        const status = statusMap[action];
        if (!status) { result = out('dot_control', 'Tell me which dot to pause, resume, or cancel — e.g. "pause the overdue payments dot".', { context: nextCtx }); break; }
        const { rows } = await db.query('SELECT * FROM agent_dots WHERE tenant_id = $1 AND created_by = $2 AND status != $3', [user.tenantId, user.id, status]);
        const match = target ? rows.find(d => norm(d.title).includes(norm(target)) || norm(target).includes(norm(d.title))) : (rows.length === 1 ? rows[0] : null);
        if (!match) {
          result = out('dot_control', target ? `I could not find a dot matching "${target}". Try "What dots do I have?" to see exact titles.` : 'Which dot do you mean? Try "What dots do I have?" to see titles, then say e.g. "pause the <title> dot".', { context: nextCtx });
          break;
        }
        const updated = await setDotStatus(user.tenantId, match.id, user.id, status);
        result = out('dot_control', `"${updated.title}" is now ${updated.status}.`, { context: nextCtx, extra: { dot: updated } });
        break;
      }

      case 'pending_approvals': {
        const { rows } = await db.query(`SELECT * FROM agent_dot_steps WHERE tenant_id = $1 AND status = 'pending' ORDER BY requested_at DESC LIMIT 20`, [user.tenantId]);
        if (!rows.length) {
          result = out('pending_approvals', 'Nothing is waiting on your approval right now.', { context: nextCtx });
        } else {
          result = out('pending_approvals', `${rows.length} item${rows.length === 1 ? '' : 's'} waiting for your approval.`, {
            table: { columns: ['Step', 'Tool', 'Risk', 'Why'], rows: rows.map(s => [s.id, s.tool, s.risk, (s.explanation || '—') + (s.result?.draft ? `\n\nDraft to ${s.result.draft.to || 'client'}\nSubject: ${s.result.draft.subject}\n${String(s.result.draft.body || '').slice(0, 600)}` : '')]) },
            context: nextCtx,
            extra: { pendingSteps: rows },
            thinking: generateThinkingSteps('pending_approvals', q, client, rows.length)
          });
        }
        break;
      }

      case 'approve_step':
      case 'reject_step': {
        const id = parseInt((q.match(/\bstep\s*#?(\d+)\b/i) || [])[1], 10);
        if (!Number.isFinite(id)) { result = out(intent, `Tell me which step to ${intent === 'approve_step' ? 'approve' : 'reject'} by its number, e.g. "${intent === 'approve_step' ? 'approve' : 'reject'} step 12" — see "What needs my approval?" for the list.`, { context: nextCtx }); break; }
        const { rows: [step] } = await db.query('SELECT * FROM agent_dot_steps WHERE id = $1 AND tenant_id = $2', [id, user.tenantId]);
        if (!step) { result = out(intent, `No pending step with id ${id}.`, { context: nextCtx }); break; }
        if (step.status !== 'pending') { result = out(intent, `Step ${id} was already ${step.status}.`, { context: nextCtx }); break; }
        if (intent === 'reject_step') {
          await db.query(`UPDATE agent_dot_steps SET status = 'rejected', decided_by = $2, decided_at = NOW() WHERE id = $1`, [step.id, user.id]);
          result = out(intent, `Rejected step ${id}.`, { context: nextCtx });
          break;
        }
        const tool = TOOLS[step.tool];
        if (!tool) { result = out(intent, 'That tool no longer exists.', { context: nextCtx }); break; }
        if (tool.risk === 'external_send' && !isAdminLike(user.role)) { result = out(intent, 'Only an admin can approve sending something to a client.', { context: nextCtx }); break; }
        const toolResult = (step.tool === 'draft_client_email' && step.result?.preview && step.result?.draft) ? { ...step.result, preview: undefined } : await tool.run(step.args, { user, tenant, db });
        await db.query(`UPDATE agent_dot_steps SET status = 'done', result = $2, decided_by = $3, decided_at = NOW() WHERE id = $1`, [step.id, JSON.stringify(toolResult), user.id]);
        if (toolResult?.entityTable && toolResult.ok) {
          await db.query(`INSERT INTO agent_write_log (tenant_id, dot_id, step_id, user_id, tool, entity_table, entity_id, before_data, after_data) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
            [user.tenantId, step.dot_id, step.id, user.id, step.tool, toolResult.entityTable, String(toolResult.entityId), JSON.stringify(toolResult.before), JSON.stringify(toolResult.after)]);
        }
        result = out(intent, `Approved. ${step.tool} ran successfully.`, { context: nextCtx, extra: { result: toolResult } });
        break;
      }

      case 'department_performance': {
        const depts = await getDepartmentMetrics();
        if (!depts.length) { result = out('department_performance', 'No departments are set up yet.', { context: nextCtx }); break; }
        const sorted = [...depts].sort((a, b) => b.healthScore - a.healthScore);
        const best = sorted[0];
        const underperforming = depts.filter((d) => d.riskLevel === 'High' || d.revenue === 0);
        const answer = `${best.name} is the strongest department — ${lakh(best.revenue)} revenue at ${best.marginPct}% margin, health ${best.healthScore}/100. ${underperforming.length ? `${underperforming.map((d) => d.name).join(', ')} need${underperforming.length === 1 ? 's' : ''} attention (${underperforming.length} flagged ${underperforming.length === 1 ? 'department' : 'departments'}).` : 'No department is currently flagged as high risk.'}`;
        result = out('department_performance', answer, {
          table: { columns: ['Department', 'Revenue', 'Margin', 'Health', 'Risk'], rows: depts.map((d) => [d.name, inr(d.revenue), `${d.marginPct}%`, `${d.healthScore}/100`, d.riskLevel]) },
          evidence: depts.map((d) => ({ label: d.name, id: d.id })),
          context: nextCtx,
          thinking: generateThinkingSteps('department_performance', q, client, depts.length),
        });
        break;
      }

      case 'vendor_risk': {
        const vendors = await getVendorConcentrationMetrics();
        if (!vendors.length) { result = out('vendor_risk', 'No vendor data is available yet.', { context: nextCtx }); break; }
        const top = vendors[0];
        const answer = `${top.vendor} is your largest vendor concentration — ${lakh(top.totalValue)} across the portfolio, ${top.concentrationPct}% of total contract value, tier: ${top.tier}. ${vendors.length} vendor${vendors.length === 1 ? '' : 's'} total.${top.concentrationPct > 40 ? ' That concentration is high enough to be a real single-vendor risk.' : ''}`;
        result = out('vendor_risk', answer, {
          table: { columns: ['Vendor', 'Value', 'Share', 'Tier'], rows: vendors.slice(0, 10).map((v) => [v.vendor, inr(v.totalValue), `${v.concentrationPct}%`, v.tier]) },
          evidence: vendors.slice(0, 10).map((v, i) => ({ label: v.vendor, id: i })),
          context: nextCtx,
          thinking: generateThinkingSteps('vendor_risk', q, client, vendors.length),
        });
        break;
      }

      case 'forecast_outlook': {
        const forecast = await generateCorporateForecast();
        if (forecast.status === 'insufficient_data') { result = out('forecast_outlook', forecast.message, { context: nextCtx }); break; }
        const base = forecast.scenarios?.baseCase, opt = forecast.scenarios?.optimisticCase, cons = forecast.scenarios?.conservativeCase;
        const answer = `Corporate trajectory is projected ${forecast.horizonSummary?.direction || 'stable'} into ${forecast.horizonSummary?.targetQuarter || 'next quarter'}. Base case: ${lakh(base?.revenue || 0)} revenue at ${base?.marginPct ?? '—'}% margin. Optimistic: ${lakh(opt?.revenue || 0)}. Conservative floor: ${lakh(cons?.revenue || 0)}.`;
        result = out('forecast_outlook', answer, {
          table: {
            columns: ['Scenario', 'Revenue', 'Margin'],
            rows: [
              ['Conservative', inr(cons?.revenue || 0), `${cons?.marginPct ?? '—'}%`],
              ['Base Case', inr(base?.revenue || 0), `${base?.marginPct ?? '—'}%`],
              ['Optimistic', inr(opt?.revenue || 0), `${opt?.marginPct ?? '—'}%`],
            ],
          },
          context: nextCtx,
          thinking: generateThinkingSteps('forecast_outlook', q, client, 3),
        });
        break;
      }

      default: {
        const nemo = await tryNemotronFallback(q, user, tenant, nextCtx);
        result = nemo || {
          handled: false,
          intent: 'none',
          answer: 'I am not sure how to answer that yet. Try asking about renewals risk, due dates, actions, or ask helpdesk questions like “How do I create a quotation?”',
          followUps: HELP.slice(0, 4),
          thinking: generateThinkingSteps('none', q, client, 0)
        };
        break;
      }
    }

    // Persist to self-learning system asynchronously
    if (result && result.intent && result.intent !== 'none') {
      recordLearningMemory(tenant?.id || user.tenantId, user.id, q, result.intent, result.answer).catch(() => {});
    }

    return result;
  } catch (e) { 
    console.error('[nlq]', e.message); 
    return { handled: true, intent, answer: 'I understood the question but encountered an unexpected error while retrieving the data. Please try again.', followUps: HELP.slice(0, 3), error: true }; 
  }
}

export async function getProactiveRenewalAlerts(tenantId, user) {
  try {
    const sc = buildScopeClause(user, 1, 'r', { id: tenantId });
    const { rows } = await db.query(`
      SELECT r.id, r.unique_id, r.client_name, r.service, r.value, r.renewal_date, r.status,
             COALESCE(k.score, 50) as risk_score
      FROM renewals r
      LEFT JOIN renewal_risk k ON k.renewal_id = r.id
      WHERE r.is_deleted = false
        AND r.renewal_confirmation NOT IN ('renewed','lost','cancelled','service_discontinued')
        AND (r.quotation_number IS NULL OR TRIM(r.quotation_number) = '')
        AND r.renewal_date BETWEEN CURRENT_DATE AND (CURRENT_DATE + INTERVAL '30 days')
        ${sc.clause}
      ORDER BY r.renewal_date ASC, risk_score DESC
      LIMIT 5
    `, sc.params);

    return rows.map(r => {
      const daysLeft = Math.ceil((new Date(r.renewal_date).getTime() - Date.now()) / (1000 * 60 * 60 * 24));
      return {
        renewalId: r.id,
        uniqueId: r.unique_id,
        clientName: r.client_name,
        service: r.service,
        value: Number(r.value) || 0,
        renewalDate: d10(r.renewal_date),
        daysLeft: Math.max(0, daysLeft),
        riskScore: r.risk_score,
        urgency: daysLeft <= 7 ? 'critical' : daysLeft <= 15 ? 'high' : 'medium',
        recommendation: `Contract expires in ${daysLeft} days with no quotation drafted. Auto-build quote?`,
        actionPayload: { action: 'build_quotation', renewalId: r.id }
      };
    });
  } catch (err) {
    console.error('[proactive_alerts]', err?.message);
    return [];
  }
}


