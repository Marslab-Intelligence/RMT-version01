// Explainable renewal risk score. Pure functions: everything the score needs arrives in `signals`.
export const CLOSED = new Set(['renewed', 'lost', 'cancelled', 'service_discontinued']);
export const isClosed = (r) => CLOSED.has(r.renewal_confirmation) || r.status === 'Renewed' || r.status === '-';
const DAY = 86400000;
export const daysBetween = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / DAY);
const isoDay = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));

const money = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const clamp = (n) => Math.max(0, Math.min(100, Math.round(n)));

export function tierOf(score, t) {
  return score >= t.critical ? 'critical' : score >= t.high ? 'high' : score >= t.medium ? 'medium' : 'low';
}

/** signals: { lastTouchDays, remindersSent, history:{total,bad,lastBad}, serviceChurn, quote:{count,status,sentLeadDays,discountPct}, prevValue, payment:{state,overdueDays,outstanding} } */
export function computeRisk(renewal, signals = {}, cfg, today = isoDay(new Date())) {
  if (isClosed(renewal)) {
    return { score: 0, tier: 'closed', factors: [], top: [], summary: renewal.renewal_confirmation === 'renewed' || renewal.status === 'Renewed' ? 'Renewed — no renewal risk.' : 'Closed — no renewal risk to track.', overrides: [] };
  }
  const p = cfg.risk.params, W = cfg.risk.weights;
  const days = renewal.renewal_date ? daysBetween(isoDay(renewal.renewal_date), today) : 365;
  const f = {};

  // 1 — customer engagement
  {
    const d = signals.lastTouchDays;
    let s, value, why, action;
    if (d === null || d === undefined) { s = days <= 90 ? 70 : 30; value = 'No recorded contact'; why = 'There is no logged visit, quotation, follow-up or reply for this client.'; action = 'Call the client and log the conversation.'; }
    else { s = d <= 14 ? 0 : d <= 30 ? 15 : d <= 60 ? 35 : d < p.noContactDays ? 60 : 85; value = `${d} day${d === 1 ? '' : 's'} since last contact`; why = d >= p.noContactDays ? `No contact for ${d} days (limit ${p.noContactDays}).` : d > 30 ? 'Contact is getting stale.' : 'Recent contact — healthy.'; action = 'Schedule a call or visit this week.'; }
    if ((signals.remindersSent || 0) >= 4 && renewal.renewal_confirmation === 'pending') { s = clamp(s + 15); why += ` ${signals.remindersSent} automated reminders went unanswered.`; }
    f.engagement = { label: 'Customer engagement', score: clamp(s), value, why, action };
  }
  // 2 — renewal history
  {
    const h = signals.history || { total: 0, bad: 0 };
    let s, value, why;
    if (!h.total) { s = 25; value = 'No earlier renewals'; why = 'No history with this client, so the risk is unknown.'; }
    else { const churn = h.bad / h.total; s = churn * 100 + (h.lastBad ? 20 : 0); value = `${h.bad} of ${h.total} earlier renewals lapsed or were lost`; why = h.bad ? `This client has lapsed ${Math.round(churn * 100)}% of the time${h.lastBad ? ', including the most recent one' : ''}.` : 'Every earlier renewal went through.'; }
    f.history = { label: 'Renewal history', score: clamp(s), value, why, action: 'Review why earlier renewals lapsed and address it in the pitch.' };
  }
  // 3 — quotation status
  {
    const q = signals.quote || { count: 0 };
    let s = 20, value, why, action = 'Send or follow up the quotation.';
    if (!q.count) { s = days <= 60 ? 65 : 20; value = 'No quotation sent'; why = days <= 60 ? `Renewal is ${Math.max(days, 0)} day(s) away and no quote has gone out.` : 'Too early for a quote.'; }
    else if (q.status === 'disagreed') { s = 90; value = 'Client rejected the quote'; why = 'The client disagreed with the last quotation.'; action = 'Review pricing and send a revised quote.'; }
    else if (q.status === 'agreed') { s = 5; value = 'Quote accepted'; why = 'The client accepted the quotation.'; }
    else if (q.status === 'expired') { s = 70; value = 'Quote expired'; why = 'The last quotation expired without a response.'; action = 'Send a fresh quotation.'; }
    else if (q.status === 'draft') { s = 50; value = 'Quote still a draft'; why = 'A quotation was started but never sent.'; }
    else { s = 40; value = `Quote sent, awaiting reply`; why = 'The client has not answered the quotation yet.'; action = 'Follow up with the client on the quotation.'; if (q.sentLeadDays !== null && q.sentLeadDays !== undefined && q.sentLeadDays < p.quoteLeadDays) { s += 25; why += ` It was sent only ${Math.max(q.sentLeadDays, 0)} day(s) before renewal (aim for ${p.quoteLeadDays}+).`; } }
    if (signals.prevValue > 0 && renewal.value > signals.prevValue * 1.15) { s += 15; why += ` Price is up ${Math.round((renewal.value / signals.prevValue - 1) * 100)}% on the last renewal.`; }
    f.quotation = { label: 'Quotation status', score: clamp(s), value, why, action };
  }
  // 4 — payment
  {
    const pay = signals.payment || {};
    let s = 0, value = 'No payment issues', why = 'Nothing outstanding.', action = 'Chase the outstanding invoice.';
    if (pay.state === 'overdue' || pay.state === 'disputed') { s = 90; value = `Payment ${pay.state}`; why = `The last invoice is ${pay.state}.`; }
    else if (pay.state === 'partially_paid') { s = 40; value = 'Partly paid'; why = 'Only part of the last invoice has been paid.'; }
    else if (pay.outstanding) {
      const od = pay.overdueDays || 0;
      s = od > p.lateInvoiceDays ? 70 + Math.min(30, od - p.lateInvoiceDays) : od > p.lateInvoiceDays / 2 ? 50 : 30;
      value = `Invoice unpaid for ${od} day${od === 1 ? '' : 's'}`; why = `An invoice of ${money(pay.amount)} is still unpaid (${od} days since it was sent).`;
    } else if (renewal.invoice_status !== 'Sent') { s = 10; value = 'Not invoiced yet'; why = 'No invoice has been raised.'; action = 'Raise the invoice.'; }
    f.payment = { label: 'Payment health', score: clamp(s), value, why, action };
  }
  // 5 — market / service criticality
  {
    const churn = signals.serviceChurn;
    let s = churn === null || churn === undefined ? 20 : churn * 100;
    if (renewal.value >= p.highValue) s += 10;
    const value = churn === null || churn === undefined ? 'Not enough data for this service' : `${Math.round(churn * 100)}% of "${renewal.service}" renewals lapse`;
    f.market = { label: 'Service & market', score: clamp(s), value, why: renewal.value >= p.highValue ? `High-value contract (${money(renewal.value)}) — more is at stake.` : 'Based on how often this service renews across your clients.', action: 'Pair the renewal with an account review.' };
  }
  // 6 — time sensitivity
  {
    const s = days < 0 ? 100 : days <= 5 ? 90 : days <= 15 ? 70 : days <= 30 ? 50 : days <= 60 ? 25 : days <= 90 ? 10 : 0;
    f.time = { label: 'Time to renewal', score: s, value: days < 0 ? `Expired ${-days} day(s) ago` : `${days} day(s) left`, why: days < 0 ? 'The renewal date has passed without a renewal.' : days <= 30 ? 'The renewal window is closing.' : 'Plenty of time.', action: 'Move the renewal forward now.' };
  }

  const keys = Object.keys(f);
  const wsum = keys.reduce((a, k) => a + (W[k] || 0), 0) || 1;
  let raw = 0;
  for (const k of keys) { f[k].weight = W[k] || 0; f[k].contribution = Math.round(((W[k] || 0) * f[k].score / wsum) * 10) / 10; raw += (W[k] || 0) * f[k].score / wsum; }
  let score = clamp(raw);
  const overrides = [];
  if (days < 0 && score < 70) { score = 70; overrides.push('Expired without a renewal — score raised to at least 70.'); }
  else if (days <= 7 && days >= 0 && renewal.renewal_confirmation === 'pending' && score < 50) { score = 50; overrides.push('Due within a week and still unconfirmed — score raised to at least 50.'); }
  const factors = keys.map(k => ({ key: k, ...f[k] })).sort((a, b) => b.contribution - a.contribution);
  const top = factors.filter(x => x.score >= 30).slice(0, 5);
  while (top.length < 3 && top.length < factors.length) top.push(factors.find(x => !top.includes(x)));
  const tier = tierOf(score, cfg.risk.thresholds);
  const label = tier[0].toUpperCase() + tier.slice(1);
  const summary = `${label} risk (${score}/100). ${top.slice(0, 3).map((x, i) => `${i + 1}. ${x.value}`).join('; ')}.${top[0]?.action ? ` → ${top[0].action}` : ''}`;
  return { score, tier, factors, top, summary, overrides };
}
