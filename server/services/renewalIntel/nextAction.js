// Next-best-action selection: blockers first, then risk, then moving the renewal forward.
import { isClosed, daysBetween } from './riskEngine.js';
const iso = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : d ? String(d).slice(0, 10) : null);
const addDays = (day, n) => new Date(Date.parse(day) + n * 86400000).toISOString().slice(0, 10);
const maxDay = (a, b) => (a > b ? a : b);

export const OWNER_ROLES = { account_owner: 'Account owner', sales: 'Sales', finance: 'Finance', manager: 'Manager', operations: 'Operations' };

/**
 * signals: same as the risk engine + { daysSinceTouch }. risk: result of computeRisk. recentlyDone: Set of action types finished lately
 * (so the same advice is not repeated). Returns { type, title, reason, priority, owner_role, due_date, overdue, stage }.
 */
export function nextBestAction(r, signals, risk, today, recentlyDone = new Set()) {
  const rd = iso(r.renewal_date);
  const days = rd ? daysBetween(rd, today) : 365;
  const conf = r.renewal_confirmation || 'pending';
  const stage = isClosed(r) ? 'closed' : days < 0 ? 'lapsed' : conf === 'awaiting_client_approval' ? 'pending_approval' : conf === 'quote_sent' ? 'quote_sent' : conf === 'reminder_sent' ? 'in_progress' : 'not_started';
  const mk = (type, title, reason, priority, owner_role, due, extra = {}) => ({ type, title, reason, priority, owner_role, due_date: due, overdue: due < today, stage, ...extra });
  const milestone = (m) => maxDay(addDays(rd || today, -m), today);
  const ok = (type) => !recentlyDone.has(type);
  const q = signals.quote || { count: 0 };
  const pay = signals.payment || {};

  if (stage === 'closed') {
    if (conf === 'renewed' && r.invoice_status !== 'Sent' && ok('raise_invoice') && days <= 30) return mk('raise_invoice', 'Raise the invoice for this renewal', 'The renewal is confirmed but no invoice has been sent.', 'medium', 'finance', milestone(14));
    return { type: 'none', title: 'No action needed', reason: conf === 'renewed' ? 'Renewal complete.' : 'This renewal is closed.', priority: 'normal', owner_role: null, due_date: null, overdue: false, stage };
  }

  // 1 — blockers
  if (pay.outstanding && (pay.overdueDays || 0) > 15 && ok('collect_payment')) return mk('collect_payment', 'Collect the outstanding payment', `An invoice has been unpaid for ${pay.overdueDays} days; renewing on top of an unpaid invoice builds credit risk.`, 'high', 'finance', today);
  if (stage === 'pending_approval' && days < 14 && ok('follow_up_approval')) return mk('follow_up_approval', 'Follow up on the client approval', `The approval is still pending and the renewal is ${days} day(s) away.`, 'critical', 'account_owner', today);
  if (signals.criticalAnomaly && ok('review_anomaly')) return mk('review_anomaly', `Review: ${signals.criticalAnomaly}`, 'A critical anomaly is unreviewed; it should be approved or fixed before this renewal proceeds.', 'critical', 'manager', today);
  if (stage === 'lapsed' && days < -90 && ok('winback_or_close')) return mk('winback_or_close', 'Decide: win this client back or close the renewal', `The renewal lapsed ${-days} days ago; it is too old to chase as a normal renewal.`, 'medium', 'account_owner', addDays(today, 7));
  if (stage === 'lapsed' && ok('recover_lapsed')) return mk('recover_lapsed', 'Call the client to recover the lapsed renewal', `The renewal date passed ${-days} day(s) ago without a renewal.`, 'critical', 'account_owner', today);
  // 2 — risk
  if (risk.score >= 80 && ok('urgent_call')) return mk('urgent_call', 'Schedule an urgent call with the client', `Risk is ${risk.score}/100 (${risk.top[0]?.value || 'high'}); needs a conversation today.`, 'critical', 'account_owner', today);
  if (risk.score >= 60 && days < 30 && ok('escalate')) return mk('escalate', 'Escalate to a manager', `Risk is ${risk.score}/100 with ${days} day(s) left; executive engagement may be needed.`, 'high', 'manager', addDays(today, 1));
  if (q.status === 'disagreed' && ok('revise_quote')) return mk('revise_quote', 'Review the pricing and send a revised quote', 'The client rejected the last quotation.', 'high', 'sales', addDays(today, 7));
  // 3 — progress
  if ((conf === 'pending' || conf === 'reminder_sent') && !q.count && days <= 60 && ok('send_quote')) return mk('send_quote', 'Send a formal quotation', `No quotation has gone out and the renewal is ${days} day(s) away.`, days <= 30 ? 'high' : 'medium', 'sales', milestone(60));
  if (stage === 'quote_sent' && ok('follow_up_quote')) return mk('follow_up_quote', 'Follow up on the quotation', 'The quotation is out and the client has not replied.', days <= 30 ? 'high' : 'medium', 'sales', milestone(45));
  if (stage === 'pending_approval' && ok('schedule_approval')) return mk('schedule_approval', 'Schedule an approval meeting', 'The client needs time to complete internal approval.', 'medium', 'account_owner', milestone(30));
  if (stage === 'not_started' && days > 60 && (signals.lastTouchDays === null || signals.lastTouchDays === undefined || signals.lastTouchDays > 30) && ok('contact_client')) return mk('contact_client', 'Contact the client about the renewal', 'Start early so there is time for approval.', 'normal', 'account_owner', milestone(90));
  if (days <= 0 && ok('execute_renewal')) return mk('execute_renewal', 'Execute the renewal', 'The renewal date has arrived.', 'high', 'operations', today);
  if (ok('contact_client')) return mk('contact_client', 'Check in with the client', 'Keep the renewal moving and log the conversation.', days <= 30 ? 'medium' : 'normal', 'account_owner', milestone(Math.min(Math.max(days - 14, 0), 90) || 14));
  return mk('monitor', 'Monitor this renewal', 'Nothing is blocking this renewal right now.', 'normal', 'account_owner', addDays(today, 7));
}
