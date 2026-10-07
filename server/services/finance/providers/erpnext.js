/** ERPNext / Frappe adapter (API key + secret, "Authorization: token key:secret"). Quotation = Quotation. Invoice = Sales Invoice. */
import { FinanceHttpError } from '../http.js';
import { num, round2, toDateOnly, toTimestamp, mapQuotationStatus, derivePaymentState } from '../common.js';

const base = (ctx) => String(ctx.integration.base_url || '').replace(/\/+$/, '');

async function call(ctx, method, path, { query = {}, body } = {}) {
  const qs = new URLSearchParams(query).toString();
  const r = await ctx.http(`${base(ctx)}${path}${qs ? `?${qs}` : ''}`, {
    method,
    headers: { Authorization: `token ${ctx.creds.api_key}:${ctx.creds.api_secret}`, Accept: 'application/json', 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  return r.json || {};
}
const list = async (ctx, doctype, { fields, filters = [], limit = 100 } = {}) =>
  (await call(ctx, 'GET', `/api/resource/${encodeURIComponent(doctype)}`, {
    query: { fields: JSON.stringify(fields), filters: JSON.stringify(filters), order_by: 'modified asc', limit_page_length: String(limit) },
  })).data || [];
const doc = async (ctx, doctype, name) => (await call(ctx, 'GET', `/api/resource/${encodeURIComponent(doctype)}/${encodeURIComponent(name)}`)).data || {};

async function ensureCustomer(ctx, q) {
  const hit = (await list(ctx, 'Customer', { fields: ['name'], filters: [['customer_name', '=', q.clientName]], limit: 1 }))[0];
  if (hit) return hit.name;
  const created = (await call(ctx, 'POST', '/api/resource/Customer', { body: { customer_name: q.clientName, customer_type: 'Company' } })).data;
  return created.name;
}
async function ensureServiceItem(ctx) {
  const code = ctx.cfg.item_code || 'Services';
  const hit = (await list(ctx, 'Item', { fields: ['name'], filters: [['item_code', '=', code]], limit: 1 }))[0];
  if (hit) return hit.name;
  const created = (await call(ctx, 'POST', '/api/resource/Item', { body: { item_code: code, item_name: code, item_group: 'Services', stock_uom: 'Nos', is_stock_item: 0 } })).data;
  return created.name;
}

export default {
  async testConnection(ctx) {
    const j = await call(ctx, 'GET', '/api/method/frappe.auth.get_logged_user');
    if (!j.message) throw new FinanceHttpError('ERPNext did not confirm the login. Check the API key and secret.');
    return { ok: true, message: `Connected to ERPNext as ${j.message}.`, details: { user: j.message } };
  },

  async pushQuotation(ctx, q) {
    const itemCode = await ensureServiceItem(ctx);
    const items = q.items.map((it) => ({ item_code: itemCode, description: it.description, qty: it.quantity, rate: it.unitPrice }));
    if (q.taxAmount) items.push({ item_code: itemCode, description: `Tax (${q.taxPercent}%)`, qty: 1, rate: q.taxAmount });
    const body = {
      quotation_to: 'Customer', party_name: await ensureCustomer(ctx, q), title: q.quotationNumber,
      transaction_date: q.date, valid_till: q.validUntil || undefined, order_type: 'Sales', items,
      terms: `RMT quotation ${q.quotationNumber}`,
    };
    const created = (await call(ctx, 'POST', '/api/resource/Quotation', { body })).data;
    return { remoteId: created.name, remoteNumber: created.name };
  },

  async fetchQuotations(ctx, cursor) {
    const filters = cursor ? [['modified', '>', cursor.toISOString().slice(0, 19).replace('T', ' ')]] : [];
    const rows = await list(ctx, 'Quotation', { fields: ['name', 'modified'], filters, limit: 60 });
    const out = [];
    for (const r of rows) {
      const d = await doc(ctx, 'Quotation', r.name);
      out.push({
        remoteId: d.name, remoteNumber: d.name, reference: [d.title, d.terms].filter(Boolean).join(' '),
        clientName: d.customer_name || d.party_name, clientEmail: d.contact_email || '', contactPerson: d.contact_display || '',
        items: (d.items || []).map((l) => ({ description: l.description || l.item_name, quantity: num(l.qty) || 1, unitPrice: num(l.rate) })),
        subtotal: num(d.total), taxAmount: round2(num(d.grand_total) - num(d.total)), grandTotal: num(d.grand_total),
        date: toDateOnly(d.transaction_date), validUntil: toDateOnly(d.valid_till), status: mapQuotationStatus(d.status), modifiedAt: toTimestamp(d.modified),
      });
    }
    return out;
  },

  async fetchInvoices(ctx, cursor) {
    const filters = [['docstatus', '=', 1]];
    if (cursor) filters.push(['modified', '>', cursor.toISOString().slice(0, 19).replace('T', ' ')]);
    const rows = await list(ctx, 'Sales Invoice', { fields: ['name', 'modified'], filters, limit: 100 });
    const out = [];
    for (const r of rows) {
      const d = await doc(ctx, 'Sales Invoice', r.name);
      const total = num(d.grand_total); const balance = num(d.outstanding_amount);
      out.push({
        remoteId: d.name, number: d.name, clientName: d.customer_name || d.customer, currency: d.currency,
        date: toDateOnly(d.posting_date), dueDate: toDateOnly(d.due_date), total, paid: round2(total - balance), balance,
        status: derivePaymentState({ total, balance, dueDate: d.due_date, remoteStatus: d.status === 'Cancelled' ? 'void' : '' }),
        reference: [d.po_no, d.title, d.remarks, d.terms, ...(d.items || []).map((i) => i.prevdoc_docname || i.quotation_item)].filter(Boolean).join(' '),
        linkedRemoteQuotationIds: (d.items || []).map((i) => i.prevdoc_docname).filter(Boolean),
        payments: [],
        modifiedAt: toTimestamp(d.modified),
      });
    }
    return out;
  },
};
