/**
 * Robust date formatting utility for RMT (Defect D-20).
 * Prevents timezone offset shifts (e.g. UTC midnight rolling back to previous day).
 */

export function formatDate(val, options = {}, timeZone = 'Asia/Kolkata') {
  if (!val) return 'N/A';

  // If val is YYYY-MM-DD (standard Postgres DATE output with type parser 1082)
  if (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val)) {
    const [y, m, d] = val.split('-').map(Number);
    // Pin at midday UTC so any +/- 12 hour timezone offset stays on the exact same date
    const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
    return new Intl.DateTimeFormat('en-IN', {
      timeZone,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      ...options
    }).format(dt);
  }

  const dt = new Date(val);
  if (isNaN(dt.getTime())) return 'N/A';

  return new Intl.DateTimeFormat('en-IN', {
    timeZone,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    ...options
  }).format(dt);
}

export function toDateString(val) {
  if (!val) return null;
  if (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val)) {
    return val;
  }
  const dt = new Date(val);
  if (isNaN(dt.getTime())) return null;
  return dt.toISOString().split('T')[0];
}
