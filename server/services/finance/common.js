/** common.js — small pure helpers shared by every finance adapter (unit-tested). */

export const num = (v) => {
  if (v === null || v === undefined || v === '') return 0;
  const n = typeof v === 'number' ? v : parseFloat(String(v).replace(/[^0-9.\-]/g, ''));
  return Number.isFinite(n) ? n : 0;
};
export const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

/** 'YYYY-MM-DD' from many shapes: ISO strings, Date, Xero "/Date(ms+0000)/", epoch ms. */
export function toDateOnly(v) {
  if (!v) return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString().slice(0, 10);
  const s = String(v);
  const x = /\/Date\((\d+)/.exec(s);
  if (x) return new Date(Number(x[1])).toISOString().slice(0, 10);
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}
export function toTimestamp(v) {
  if (!v) return null;
  const s = String(v);
  const x = /\/Date\((\d+)/.exec(s);
  const d = x ? new Date(Number(x[1])) : new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Reads "a.b[0].c" from an object. */
export function getPath(obj, path) {
  if (!path) return undefined;
  const parts = String(path).replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean);
  let cur = obj;
  for (const p of parts) {
    if (cur === null || cur === undefined) return undefined;
    cur = cur[p];
  }
  return cur;
}

/** Quotation numbers look like QT-2026-0007 or QT-2026-0007-R2. Finds every one inside free text. */
const QN_RE = /\bQT-\d{4}-\d{3,6}(?:-R\d+)?\b/gi;
export function extractQuotationNumbers(...texts) {
  const found = new Set();
  for (const t of texts.flat()) {
    if (t === null || t === undefined) continue;
    const s = typeof t === 'string' ? t : JSON.stringify(t);
    for (const m of s.matchAll(QN_RE)) found.add(m[0].toUpperCase());
  }
  return [...found];
}

/**
 * Payment state from the amounts (the source of truth), falling back to the tool's own status word.
 * total/paid/balance in currency units.
 */
export function derivePaymentState({ total, paid, balance, dueDate, remoteStatus }) {
  const s = String(remoteStatus || '').toLowerCase();
  if (/void|cancel|reject/.test(s)) return 'void';
  if (/draft/.test(s)) return 'draft';
  const t = round2(num(total));
  const bal = balance === null || balance === undefined ? round2(t - num(paid)) : round2(num(balance));
  const p = round2(Math.max(0, t - bal));
  if (t > 0 && bal <= 0) return 'paid';
  if (p > 0) return 'partially_paid';
  const due = toDateOnly(dueDate);
  if (due && due < new Date().toISOString().slice(0, 10)) return 'overdue';
  return 'unpaid';
}

/** Maps a quotation status word from any tool onto RMT's quotation statuses. */
export function mapQuotationStatus(word) {
  const s = String(word || '').toLowerCase();
  if (/accept|agree|approved|confirmed|invoiced|ordered/.test(s)) return 'agreed';
  if (/declin|reject|disagree|lost/.test(s)) return 'disagreed';
  if (/expire|closed|cancel/.test(s)) return 'expired';
  if (/draft/.test(s)) return 'draft';
  return 'sent';
}

/**
 * Splits an amount across weights (cents-exact: the parts always sum to the amount).
 * Used to apportion one invoice over the several renewals a quotation covered.
 */
export function apportion(amount, weights) {
  const total = round2(num(amount));
  const w = weights.map((x) => Math.max(0, num(x)));
  const sum = w.reduce((a, b) => a + b, 0);
  const shares = w.map((x) => (sum > 0 ? x / sum : 1 / w.length));
  const parts = shares.map((s) => Math.floor(total * s * 100) / 100);
  let remainder = Math.round((total - parts.reduce((a, b) => a + b, 0)) * 100);
  for (let i = 0; remainder > 0 && i < parts.length; i = (i + 1) % parts.length, remainder--) parts[i] = round2(parts[i] + 0.01);
  return parts.map(round2);
}

/** Renders a JSON template: "{{x}}" alone keeps the value's type (arrays/numbers); embedded {{x}} becomes text. */
export function renderTemplate(template, values) {
  const walk = (node) => {
    if (typeof node === 'string') {
      const whole = /^\{\{\s*([\w.]+)\s*\}\}$/.exec(node);
      if (whole) return getPath(values, whole[1]) ?? null;
      return node.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, k) => {
        const v = getPath(values, k);
        return v === undefined || v === null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
      });
    }
    if (Array.isArray(node)) return node.map(walk);
    if (node && typeof node === 'object') return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, walk(v)]));
    return node;
  };
  return walk(typeof template === 'string' ? JSON.parse(template) : template);
}

/** Canonical quotation facts every adapter receives. */
export function canonicalQuotation(q) {
  const items = (typeof q.items === 'string' ? JSON.parse(q.items) : q.items || []).map((it) => ({
    description: it.description || it.service || it.name || it.productName || 'Renewal service',
    quantity: num(it.quantity) || 1,
    unitPrice: num(it.unitPrice ?? it.rate ?? it.price),
  }));
  return {
    quotationNumber: q.quotation_number,
    clientName: q.client_name,
    clientEmail: q.client_email || '',
    contactPerson: q.contact_person || '',
    phone: q.contact_number || '',
    address: q.billing_address || '',
    gstin: q.client_gstin || '',
    items,
    subtotal: num(q.subtotal),
    taxPercent: num(q.tax_percent),
    taxAmount: num(q.tax_amount),
    grandTotal: num(q.grand_total),
    date: toDateOnly(q.created_at) || new Date().toISOString().slice(0, 10),
    validUntil: toDateOnly(q.valid_until),
    version: q.version || 1,
  };
}
