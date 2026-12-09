const qualifiers = '(?: ?(?:today|this week|next week|this month|next month|(?:in the |in |within the |within )?next [1-9]\\d? days|within [1-9]\\d? days))?';
const reports = [
  ['risk_unpaid_overlap', 'At-risk renewals with unpaid invoices', /^(?:(?:which|find|show|list) )?(?:open )?(?:(?:high[ -]risk|at[ -]risk|high(?: or| and)? critical[ -]risk) renewals? (?:that (?:also )?have|with|and have) (?:an? )?unpaid invoices?|renewals? (?:(?:that )?are )?both (?:high[ -]risk|at[ -]risk) and (?:have )?unpaid invoices?)$/i],
  ['due_list', 'Renewals due', new RegExp(`^(?:(?:renewals?|contracts?) (?:due|expiring|coming up)|(?:upcoming|expiring) (?:renewals?|contracts?)|expirations?|what(?:'s| is) due)${qualifiers}$`, 'i')],
  ['risk_list', 'Renewal risk', /^(?:open )?(?:(?:high|critical|medium|low)[ -]risk renewals?|renewals? at risk|at[ -]risk renewals?|renewal risk)$/i],
  ['payments', 'Unpaid invoices', /^(?:unpaid invoices?|outstanding invoices?|outstanding payments?|receivables?)$/i],
  ['lapsed', 'Expired renewals', /^(?:expired (?:renewals?|contracts?)|lapsed (?:renewals?|contracts?)|overdue renewals?)$/i],
  ['anomalies', 'Renewal anomalies', /^(?:open )?(?:renewal )?anomalies$/i],
  ['department_performance', 'Department performance', /^(?:department performance|how (?:are|is) (?:the )?departments? (?:doing|performing))$/i],
  ['vendor_risk', 'Vendor risk', /^(?:vendor risks?|vendor concentration|supplier concentration)$/i],
  ['forecast_outlook', 'Renewal forecast', /^(?:forecast(?: for)? next quarter|next quarter forecast|what(?:'s| is) forecasted for next quarter)$/i],
];

const requestPrefix = /^(?:(?:remi,? |please |(?:can|could|would) you |(?:show|list|check|pull up|give)(?: me| us)? )+)/i;
const separator = /[;\n]+|[,.]?\s+\b(?:then|and then|and also|also)\s+|\s+and\s+(?=(?:show|list|check|pull up|give|unpaid|outstanding|expired|lapsed|upcoming|high[ -]risk|vendor|department|anomalies)\b)/i;
export const MAX_REPORTS = 4;

function identifyReport(text) {
  const query = text.trim().replace(requestPrefix, '').replace(/[?.!,]+$/, '').trim();
  const report = reports.find(([, , pattern]) => pattern.test(query));
  return report ? { intent: report[0], title: report[1], query } : null;
}

export function planRemiReports(question, { allowSingle = false } = {}) {
  const direct = identifyReport(question);
  if (direct && (allowSingle || direct.intent === 'risk_unpaid_overlap')) return { steps: [direct] };
  const clauses = question.split(separator).map(text => text.trim()).filter(Boolean);
  if (clauses.length < 2) return null;
  const steps = clauses.map(text => identifyReport(text) || { intent: null });
  if (!steps.some(step => step.intent)) return null;
  return steps.length > MAX_REPORTS ? { tooMany: true } : { steps };
}

export async function runRemiReportPlan(plan, runReport) {
  if (plan.tooMany) return { answer: `I can run up to ${MAX_REPORTS} reports together. Which reports should I start with?` };
  const rows = [];
  const details = [];
  const evidenceById = new Map();
  for (const [index, step] of plan.steps.entries()) {
    if (!step.intent) {
      const message = 'Please send this part as a separate request with any filters or actions you want me to review.';
      details.push(`**Request ${index + 1}**\n${message}`);
      rows.push([`Request ${index + 1}`, 'Status', 'Needs clarification']);
      continue;
    }
    const result = await runReport(step).catch(() => null);
    const answer = result && !result.error ? result.answer : 'I couldn’t retrieve this report. Try it again on its own.';
    details.push(plan.steps.length === 1 ? answer : `**${step.title}**\n${answer}`);
    rows.push([step.title, 'Summary', answer]);
    if (!result || result.error) continue;
    for (const row of result.table?.rows || []) {
      const keys = result.table.columns;
      const line = keys.map((key, index) => `${key}: ${row[index] ?? '—'}`).join(' · ');
      rows.push([step.title, row[0] ?? 'Detail', line]);
    }
    if (!['department_performance', 'vendor_risk', 'forecast_outlook'].includes(step.intent)) {
      for (const item of result.evidence || []) {
        if (item.id != null && !evidenceById.has(item.id)) evidenceById.set(item.id, item);
      }
    }
  }
  return {
    answer: details.join('\n\n'),
    table: { columns: ['Report', 'Item', 'Result'], rows },
    evidence: [...evidenceById.values()].slice(0, 24),
  };
}
