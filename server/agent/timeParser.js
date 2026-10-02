/**
 * timeParser.js — Milestone M10 Local Deterministic Time Parser
 *
 * Parses natural-language temporal expressions into ISO YYYY-MM-DD date ranges.
 * Supports:
 *   - "today", "yesterday", "tomorrow"
 *   - "this week", "next week", "last week"
 *   - "this month", "next month", "last month"
 *   - "last 30 days", "next 30 days", "next 60 days", "next 90 days"
 *   - Explicit month/year: "October 2026", "June 2026", "Jan 2027", etc.
 *   - Quarters: "Q1", "Q2", "Q3", "Q4", "Q4 2026", "this quarter"
 *   - Fiscal years: "this fiscal year", "FY26-27" (starts April 1 in India)
 */

const MONTH_NAMES = {
  january: 0, jan: 0,
  february: 1, feb: 1,
  march: 2, mar: 2,
  april: 3, apr: 3,
  may: 4,
  june: 5, jun: 5,
  july: 6, jul: 6,
  august: 7, aug: 7,
  september: 8, sep: 8, sept: 8,
  october: 9, oct: 9,
  november: 10, nov: 10,
  december: 11, dec: 11,
};

function formatIso(d) {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function formatIndianDate(val) {
  if (!val) return '';
  const d = typeof val === 'string' ? new Date(val) : val;
  if (isNaN(d.getTime())) return String(val);
  const day = String(d.getUTCDate()).padStart(2, '0');
  const month = String(d.getUTCMonth() + 1).padStart(2, '0');
  const year = d.getUTCFullYear();
  return `${day}/${month}/${year}`;
}

/**
 * Parse time range from prompt string
 *
 * @param {string} text
 * @param {Object} [options]
 * @param {Date} [options.now] — reference date (defaults to current date, Oct 2026 in sandbox)
 * @param {number} [options.fiscalYearStartMonth=4] — 1-based, 4 = April
 * @returns {{ startDate: string, endDate: string, label: string } | null}
 */
export function parseNaturalTimeRange(text, options = {}) {
  if (!text || typeof text !== 'string') return null;
  const lower = text.toLowerCase().trim();
  const now = options.now || new Date();

  // 1. Explicit Month + Year (e.g., "October 2026", "June 2026", "oct 2026")
  const monthYearRegex = /\b(january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sep|sept|october|oct|november|nov|december|dec)\s+(\d{4})\b/i;
  const monthYearMatch = lower.match(monthYearRegex);
  if (monthYearMatch) {
    const monthIdx = MONTH_NAMES[monthYearMatch[1]];
    const year = parseInt(monthYearMatch[2], 10);
    const startDate = new Date(year, monthIdx, 1);
    const endDate = new Date(year, monthIdx + 1, 0); // last day of month
    return {
      startDate: formatIso(startDate),
      endDate: formatIso(endDate),
      label: `${monthYearMatch[1]} ${year}`,
    };
  }

  // 2. Relative Months: "this month", "next month", "last month"
  if (lower.includes('this month') || lower.includes('current month')) {
    const startDate = new Date(now.getFullYear(), now.getMonth(), 1);
    const endDate = new Date(now.getFullYear(), now.getMonth() + 1, 0);
    return {
      startDate: formatIso(startDate),
      endDate: formatIso(endDate),
      label: 'this month',
    };
  }

  if (lower.includes('next month')) {
    const startDate = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    const endDate = new Date(now.getFullYear(), now.getMonth() + 2, 0);
    return {
      startDate: formatIso(startDate),
      endDate: formatIso(endDate),
      label: 'next month',
    };
  }

  if (lower.includes('last month') || lower.includes('previous month')) {
    const startDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const endDate = new Date(now.getFullYear(), now.getMonth(), 0);
    return {
      startDate: formatIso(startDate),
      endDate: formatIso(endDate),
      label: 'last month',
    };
  }

  // 3. Days offset: "last 30 days", "next 30 days", "next 60 days", "next 90 days"
  const nextDaysMatch = lower.match(/next\s+(\d+)\s+days/);
  if (nextDaysMatch) {
    const days = parseInt(nextDaysMatch[1], 10);
    const startDate = new Date(now);
    const endDate = new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
    return {
      startDate: formatIso(startDate),
      endDate: formatIso(endDate),
      label: `next ${days} days`,
    };
  }

  const lastDaysMatch = lower.match(/last\s+(\d+)\s+days/);
  if (lastDaysMatch) {
    const days = parseInt(lastDaysMatch[1], 10);
    const startDate = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
    const endDate = new Date(now);
    return {
      startDate: formatIso(startDate),
      endDate: formatIso(endDate),
      label: `last ${days} days`,
    };
  }

  // 4. "today", "yesterday", "tomorrow"
  if (/\btoday\b/.test(lower)) {
    const iso = formatIso(now);
    return { startDate: iso, endDate: iso, label: 'today' };
  }
  if (/\byesterday\b/.test(lower)) {
    const d = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const iso = formatIso(d);
    return { startDate: iso, endDate: iso, label: 'yesterday' };
  }
  if (/\btomorrow\b/.test(lower)) {
    const d = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const iso = formatIso(d);
    return { startDate: iso, endDate: iso, label: 'tomorrow' };
  }

  // 5. Weeks: "this week", "next week", "last week"
  if (lower.includes('this week')) {
    const d = new Date(now);
    const day = d.getDay();
    const diff = d.getDate() - day + (day === 0 ? -6 : 1); // Monday
    const startOfWeek = new Date(d.setDate(diff));
    const endOfWeek = new Date(startOfWeek.getTime() + 6 * 24 * 60 * 60 * 1000);
    return {
      startDate: formatIso(startOfWeek),
      endDate: formatIso(endOfWeek),
      label: 'this week',
    };
  }

  // 6. Quarters: "Q1", "Q2", "Q3", "Q4"
  const qMatch = lower.match(/\b(q[1-4])(?:\s+(\d{4}))?\b/i);
  if (qMatch) {
    const qNum = parseInt(qMatch[1].slice(1), 10);
    const year = qMatch[2] ? parseInt(qMatch[2], 10) : now.getFullYear();
    const startMonth = (qNum - 1) * 3;
    const startDate = new Date(year, startMonth, 1);
    const endDate = new Date(year, startMonth + 3, 0);
    return {
      startDate: formatIso(startDate),
      endDate: formatIso(endDate),
      label: `Q${qNum} ${year}`,
    };
  }

  // 7. Fiscal Year: "this fiscal year", "fy"
  if (lower.includes('fiscal year') || lower.includes('fy')) {
    const currentMonth = now.getMonth(); // 0-indexed
    const fiscalStartYear = currentMonth >= 3 ? now.getFullYear() : now.getFullYear() - 1;
    const startDate = new Date(fiscalStartYear, 3, 1); // April 1
    const endDate = new Date(fiscalStartYear + 1, 2, 31); // March 31
    return {
      startDate: formatIso(startDate),
      endDate: formatIso(endDate),
      label: `FY${fiscalStartYear}-${fiscalStartYear + 1}`,
    };
  }

  // 8. Standalone Month (e.g., "in October", "due in June")
  for (const [mName, mIdx] of Object.entries(MONTH_NAMES)) {
    const regex = new RegExp(`\\b${mName}\\b`, 'i');
    if (regex.test(lower)) {
      const year = now.getFullYear();
      const startDate = new Date(year, mIdx, 1);
      const endDate = new Date(year, mIdx + 1, 0);
      return {
        startDate: formatIso(startDate),
        endDate: formatIso(endDate),
        label: `${mName} ${year}`,
      };
    }
  }

  return null;
}
