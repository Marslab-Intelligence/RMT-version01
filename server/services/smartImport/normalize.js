// Cell-level cleaning: dates, money, phones, emails, plan periods and statuses in any common format.
const MONTHS = { jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12 };

export const isBlank = (v) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '') || (typeof v === 'string' && /^(n\/?a|na|nil|null|none|-+|--|tbd|\?+)$/i.test(v.trim()));

const pad = (n) => String(n).padStart(2, '0');
const validYMD = (y, m, d) => {
  if (y < 1990 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
};
const fullYear = (y) => (y < 100 ? (y < 70 ? 2000 + y : 1900 + y) : y);

/** Returns { iso, ambiguous } or null. `dayFirst` decides 03/04/2026 (true => 3 April). */
export function parseDate(raw, dayFirst = true) {
  if (isBlank(raw)) return null;
  if (typeof raw === 'number') {
    if (raw > 20000 && raw < 80000) { // Excel serial date
      const dt = new Date(Math.round((raw - 25569) * 86400000));
      const y = dt.getUTCFullYear(), m = dt.getUTCMonth() + 1, d = dt.getUTCDate();
      return validYMD(y, m, d) ? { iso: `${y}-${pad(m)}-${pad(d)}`, ambiguous: false } : null;
    }
    return null;
  }
  const s = String(raw).trim().replace(/(\d)(st|nd|rd|th)\b/i, '$1').replace(/,/g, ' ').replace(/\s+/g, ' ');
  let m;
  if ((m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T ].*)?$/))) {
    return validYMD(+m[1], +m[2], +m[3]) ? { iso: `${m[1]}-${pad(m[2])}-${pad(m[3])}`, ambiguous: false } : null;
  }
  if ((m = s.match(/^(\d{1,2})[-/. ]+([A-Za-z]{3,9})[-/. ]+(\d{2,4})(?:\s.*)?$/)) && MONTHS[m[2].toLowerCase()]) {
    const y = fullYear(+m[3]);
    return validYMD(y, MONTHS[m[2].toLowerCase()], +m[1]) ? { iso: `${y}-${pad(MONTHS[m[2].toLowerCase()])}-${pad(m[1])}`, ambiguous: false } : null;
  }
  if ((m = s.match(/^([A-Za-z]{3,9})[-/. ]+(\d{1,2})[-/. ]+(\d{2,4})(?:\s.*)?$/)) && MONTHS[m[1].toLowerCase()]) {
    const y = fullYear(+m[3]);
    return validYMD(y, MONTHS[m[1].toLowerCase()], +m[2]) ? { iso: `${y}-${pad(MONTHS[m[1].toLowerCase()])}-${pad(m[2])}`, ambiguous: false } : null;
  }
  if ((m = s.match(/^([A-Za-z]{3,9})[-/. ]+(\d{4})$/)) && MONTHS[m[1].toLowerCase()]) { // "Mar 2026" -> month end
    const mo = MONTHS[m[1].toLowerCase()], y = +m[2];
    const last = new Date(Date.UTC(y, mo, 0)).getUTCDate();
    return { iso: `${y}-${pad(mo)}-${pad(last)}`, ambiguous: false, monthOnly: true };
  }
  if ((m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})(?:\s.*)?$/))) {
    const a = +m[1], b = +m[2], y = fullYear(+m[3]);
    let d, mo, ambiguous = false;
    if (a > 12) { d = a; mo = b; } else if (b > 12) { d = b; mo = a; } else { ambiguous = a !== b; if (dayFirst) { d = a; mo = b; } else { d = b; mo = a; } }
    return validYMD(y, mo, d) ? { iso: `${y}-${pad(mo)}-${pad(d)}`, ambiguous } : null;
  }
  if (/^\d{8}$/.test(s)) { // 20260315
    const y = +s.slice(0, 4), mo = +s.slice(4, 6), d = +s.slice(6, 8);
    if (validYMD(y, mo, d)) return { iso: `${y}-${pad(mo)}-${pad(d)}`, ambiguous: false };
  }
  return null;
}

/** Looks at every value in a column and decides if day or month comes first. */
export function detectDayFirst(values, fallback = true) {
  let dayFirstVotes = 0, monthFirstVotes = 0;
  for (const v of values) {
    const m = typeof v === 'string' && v.trim().match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
    if (!m) continue;
    if (+m[1] > 12 && +m[2] <= 12) dayFirstVotes++;
    else if (+m[2] > 12 && +m[1] <= 12) monthFirstVotes++;
  }
  if (dayFirstVotes > monthFirstVotes) return { dayFirst: true, certain: true };
  if (monthFirstVotes > dayFirstVotes) return { dayFirst: false, certain: true };
  return { dayFirst: fallback, certain: false };
}

/** "₹1,20,000", "Rs. 45k", "1.5 lakh", "2 Cr", "(500)", "$1,234.50", "1.234,50" -> number or null */
export function parseMoney(raw) {
  if (isBlank(raw)) return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  let s = String(raw).trim().toLowerCase();
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  s = s.replace(/(inr|rs\.?|usd|eur|gbp|aed|sgd|rupees?|dollars?|[₹$€£¥])/g, '').replace(/\/-|only|\/yr|\/year|per year|p\.?a\.?/g, '').trim();
  if (/^-/.test(s)) { neg = true; s = s.slice(1); }
  let mult = 1;
  const suf = s.match(/(\d)\s*(k|thousand|l|lac|lacs|lakh|lakhs|m|mn|million|cr|crore|crores|b|bn|billion)$/);
  if (suf) {
    mult = { k: 1e3, thousand: 1e3, l: 1e5, lac: 1e5, lacs: 1e5, lakh: 1e5, lakhs: 1e5, m: 1e6, mn: 1e6, million: 1e6, cr: 1e7, crore: 1e7, crores: 1e7, b: 1e9, bn: 1e9, billion: 1e9 }[suf[2]];
    s = s.slice(0, s.length - suf[2].length).trim();
  }
  s = s.replace(/\s/g, '');
  if (/^\d{1,3}(\.\d{3})+,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d+,\d{1,2}$/.test(s) && !/^\d{1,3},\d{3}$/.test(s)) s = s.replace(',', '.');
  else s = s.replace(/,/g, '');
  if (!/^\d*\.?\d+$/.test(s)) return null;
  const n = parseFloat(s) * mult;
  return Number.isFinite(n) ? Math.round((neg ? -n : n) * 100) / 100 : null;
}

export function parsePhone(raw) {
  if (isBlank(raw)) return null;
  let s = typeof raw === 'number' ? String(Math.round(raw)) : String(raw).trim();
  s = s.replace(/^tel:/i, '').replace(/\s*(ext|x)\.?\s*\d+$/i, '');
  const digits = s.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return null;
  const cleaned = s.replace(/[^\d+\-() ]/g, '').replace(/\s+/g, ' ').trim();
  return cleaned.length > 50 ? digits : cleaned;
}

const EMAIL_RE = /^[a-z0-9._%+'-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i;
const DOMAIN_FIXES = { 'gmial.com': 'gmail.com', 'gmai.com': 'gmail.com', 'gamil.com': 'gmail.com', 'gnail.com': 'gmail.com', 'gmail.co': 'gmail.com', 'gmail.con': 'gmail.com', 'gmaill.com': 'gmail.com', 'yaho.com': 'yahoo.com', 'yahooo.com': 'yahoo.com', 'yahoo.con': 'yahoo.com', 'hotmial.com': 'hotmail.com', 'hotmail.con': 'hotmail.com', 'outlok.com': 'outlook.com', 'outlook.con': 'outlook.com', 'gmail.comm': 'gmail.com', 'yahoo.co': 'yahoo.com' };
const PLACEHOLDER_EMAIL = /^(test|na|n-a|none|noemail|no-email|abc|xyz|demo|sample|dummy|admin|info@example|a)@|@(example|test|domain|email|sample)\.(com|org|net)$/i;

/** Returns { emails: [..valid..], fixed: bool, invalid: string|null, placeholder: bool } */
export function parseEmails(raw) {
  if (isBlank(raw)) return { emails: [], fixed: false, invalid: null, placeholder: false };
  const parts = String(raw).replace(/^mailto:/i, '').split(/[;,\s]+|\bor\b|\band\b/i).map(p => p.replace(/^[<("']+|[>)"'.]+$/g, '').trim()).filter(Boolean);
  const emails = []; let fixed = false, invalid = null, placeholder = false;
  for (let p of parts) {
    if (!p.includes('@')) continue;
    let e = p.toLowerCase();
    const at = e.lastIndexOf('@');
    const dom = e.slice(at + 1);
    if (DOMAIN_FIXES[dom]) { e = e.slice(0, at + 1) + DOMAIN_FIXES[dom]; fixed = true; }
    if (EMAIL_RE.test(e)) { if (PLACEHOLDER_EMAIL.test(e)) placeholder = true; emails.push(e); } else invalid = invalid || p;
  }
  if (!emails.length && !invalid) invalid = String(raw).trim();
  return { emails: [...new Set(emails)], fixed, invalid, placeholder };
}

export function parsePlan(raw) {
  if (isBlank(raw)) return null;
  const s = String(raw).toLowerCase().trim();
  let m = s.match(/(\d+)\s*(month|mon|mo|m|year|yr|y|quarter|qtr)/);
  if (m) {
    const n = +m[1], u = m[2];
    if (/^(year|yr|y)/.test(u)) return { plan_period: 'yearly_plan', plan_duration: Math.max(1, n) };
    if (/^(quarter|qtr)/.test(u)) return { plan_period: 'quarterly_plan', plan_duration: Math.max(1, n) };
    if (n % 12 === 0) return { plan_period: 'yearly_plan', plan_duration: n / 12 };
    if (n === 6) return { plan_period: 'halfly_plan', plan_duration: 1 };
    if (n === 3) return { plan_period: 'quarterly_plan', plan_duration: 1 };
    return { plan_period: 'monthly_plan', plan_duration: Math.max(1, n) };
  }
  if (/month/.test(s)) return { plan_period: 'monthly_plan', plan_duration: 1 };
  if (/quarter|qtr|3 ?m/.test(s)) return { plan_period: 'quarterly_plan', plan_duration: 1 };
  if (/half|semi|bi ?annual|6 ?m/.test(s)) return { plan_period: 'halfly_plan', plan_duration: 1 };
  if (/year|annual|yr|12 ?m|pa$/.test(s)) return { plan_period: 'yearly_plan', plan_duration: 1 };
  return null;
}

export function parseConfirmation(raw) {
  if (isBlank(raw)) return null;
  const r = String(raw).trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  if (/remindersent|reminder|withvendor/.test(r)) return 'reminder_sent';
  if (/quotesent|quotation|quote/.test(r)) return 'quote_sent';
  if (/clientapproval|awaiting|approval/.test(r)) return 'awaiting_client_approval';
  if (/^(renewed|done|completed|closed|won|paid)$/.test(r) || r === 'renewalcompleted') return 'renewed';
  if (/lost|churn/.test(r)) return 'lost';
  if (/discontinued/.test(r)) return 'service_discontinued';
  if (/cancel|terminated/.test(r)) return 'cancelled';
  if (/pending|open|due|active|new|upcoming|inprogress|expired/.test(r)) return 'pending';
  return null;
}

export function parseInteger(raw) {
  const n = parseMoney(raw);
  return n === null ? null : Math.max(0, Math.round(n));
}

export const cleanText = (v) => {
  if (isBlank(v)) return '';
  let s = String(v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F​﻿]/g, '').replace(/\s+/g, ' ').trim();
  if (/^[=+\-@]/.test(s) && !/^[+-]?\d/.test(s)) s = s.replace(/^[=+\-@]+/, '').trim(); // spreadsheet formula injection
  return s;
};

// Company-name normalisation for duplicate matching: "Acme Pvt. Ltd." == "ACME Private Limited"
const LEGAL = /\b(pvt|private|ltd|limited|llp|llc|inc|incorporated|corp|corporation|co|company|plc|gmbh|sa|bv|pte|the|and)\b/g;
export const normName = (s) => String(s ?? '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9 ]+/g, ' ').replace(LEGAL, ' ').replace(/\s+/g, ' ').trim();

export function similarity(a, b) {
  if (a === b) return 1;
  if (!a || !b) return 0;
  const la = a.length, lb = b.length;
  if (Math.abs(la - lb) > Math.max(la, lb) * 0.4) return 0;
  let prev = Array.from({ length: lb + 1 }, (_, i) => i);
  for (let i = 1; i <= la; i++) {
    const cur = [i];
    for (let j = 1; j <= lb; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return 1 - prev[lb] / Math.max(la, lb);
}
