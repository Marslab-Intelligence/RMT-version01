/**
 * Custom REST adapter — connects ANY finance tool that exposes a JSON REST API (SAP Business One Service Layer,
 * a Tally REST bridge, an in-house ERP ...). The Super Admin tells RMT where the endpoints are and which JSON
 * field holds what; nothing about the target tool is hard-coded.
 *
 * Auth methods: bearer | api_key (configurable header) | basic | oauth (client_credentials or refresh_token).
 */
import { FinanceHttpError } from '../http.js';
import { num, round2, getPath, toDateOnly, toTimestamp, renderTemplate, mapQuotationStatus, derivePaymentState } from '../common.js';

const tokens = new Map();

export const DEFAULT_ENDPOINTS = {
  test: { method: 'GET', path: '/' },
  pushQuotation: { method: 'POST', path: '/quotations', idPath: 'id', numberPath: 'number' },
  listQuotations: { method: 'GET', path: '/quotations', listPath: '', sinceParam: 'modified_since' },
  listInvoices: { method: 'GET', path: '/invoices', listPath: '', sinceParam: 'modified_since' },
};
export const DEFAULT_QUOTATION_MAP = {
  id: 'id', number: 'number', clientName: 'customer.name', clientEmail: 'customer.email', items: 'items',
  itemDescription: 'description', itemQuantity: 'quantity', itemRate: 'rate',
  subtotal: 'subtotal', tax: 'tax', total: 'total', date: 'date', validUntil: 'valid_until', status: 'status', reference: 'reference', modified: 'updated_at',
};
export const DEFAULT_INVOICE_MAP = {
  id: 'id', number: 'number', clientName: 'customer.name', currency: 'currency', total: 'total', paid: 'paid', balance: 'balance',
  status: 'status', date: 'date', dueDate: 'due_date', reference: 'reference', notes: 'notes', quotationRef: 'quotation_number', modified: 'updated_at',
};
export const DEFAULT_PUSH_BODY = {
  quotation_number: '{{quotation_number}}', date: '{{date}}', valid_until: '{{valid_until}}',
  customer: { name: '{{client_name}}', email: '{{client_email}}', phone: '{{phone}}', address: '{{address}}', gstin: '{{gstin}}' },
  items: '{{items}}', subtotal: '{{subtotal}}', tax_percent: '{{tax_percent}}', tax: '{{tax_amount}}', total: '{{grand_total}}',
};

const ep = (ctx, name) => ({ ...DEFAULT_ENDPOINTS[name], ...(ctx.cfg.endpoints?.[name] || {}) });
const url = (ctx, path) => `${String(ctx.integration.base_url || '').replace(/\/+$/, '')}${path.startsWith('/') ? '' : '/'}${path}`;

async function authHeaders(ctx, force = false) {
  const t = ctx.integration.auth_type;
  const c = ctx.creds;
  if (t === 'bearer') return { Authorization: `Bearer ${c.token}` };
  if (t === 'api_key') return { [ctx.cfg.header_name || 'X-API-Key']: c.api_key };
  if (t === 'basic') return { Authorization: `Basic ${Buffer.from(`${c.username}:${c.password}`).toString('base64')}` };
  if (t === 'oauth') {
    const key = ctx.integration.id;
    const cached = tokens.get(key);
    if (!force && cached && cached.expiresAt > Date.now() + 60000) return { Authorization: `Bearer ${cached.token}` };
    const form = new URLSearchParams(c.refresh_token
      ? { grant_type: 'refresh_token', refresh_token: c.refresh_token, client_id: c.client_id || '', client_secret: c.client_secret || '' }
      : { grant_type: 'client_credentials', client_id: c.client_id || '', client_secret: c.client_secret || '', ...(ctx.cfg.scope ? { scope: ctx.cfg.scope } : {}) });
    const r = await ctx.http(ctx.cfg.token_url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form });
    if (!r.json?.access_token) throw new FinanceHttpError('The token URL did not return an access_token.');
    tokens.set(key, { token: r.json.access_token, expiresAt: Date.now() + (num(r.json.expires_in) || 3600) * 1000 });
    if (r.json.refresh_token && r.json.refresh_token !== c.refresh_token) await ctx.saveCreds({ refresh_token: r.json.refresh_token });
    return { Authorization: `Bearer ${r.json.access_token}` };
  }
  throw new FinanceHttpError(`Unknown authentication method "${t}".`);
}

async function call(ctx, e, { query = {}, body } = {}) {
  const qs = new URLSearchParams(query).toString();
  const target = url(ctx, e.path) + (qs ? `${e.path.includes('?') ? '&' : '?'}${qs}` : '');
  const run = async (force) => ctx.http(target, {
    method: e.method || 'GET',
    headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}), ...(ctx.cfg.extra_headers || {}), ...(await authHeaders(ctx, force)) },
    body: body ? JSON.stringify(body) : undefined,
  }, { okStatuses: [200, 201, 202, 204, 401] });
  let r = await run(false);
  if (r.status === 401 && ctx.integration.auth_type === 'oauth') r = await run(true);
  if (r.status === 401) throw new FinanceHttpError('The finance tool rejected the credentials (401).', { status: 401 });
  return r.json;
}

const rows = (json, listPath) => {
  const arr = listPath ? getPath(json, listPath) : json;
  return Array.isArray(arr) ? arr : [];
};

export default {
  async testConnection(ctx) {
    const e = ep(ctx, 'test');
    await call(ctx, e);
    return { ok: true, message: `Connected to ${ctx.integration.base_url}.`, details: {} };
  },

  async pushQuotation(ctx, q) {
    const e = ep(ctx, 'pushQuotation');
    const values = {
      quotation_number: q.quotationNumber, date: q.date, valid_until: q.validUntil, client_name: q.clientName, client_email: q.clientEmail,
      phone: q.phone, address: q.address, gstin: q.gstin, contact_person: q.contactPerson,
      items: q.items.map((i) => ({ description: i.description, quantity: i.quantity, rate: i.unitPrice, amount: round2(i.quantity * i.unitPrice) })),
      subtotal: q.subtotal, tax_percent: q.taxPercent, tax_amount: q.taxAmount, grand_total: q.grandTotal,
    };
    const body = renderTemplate(e.body || DEFAULT_PUSH_BODY, values);
    const json = await call(ctx, e, { body });
    const remoteId = getPath(json, e.idPath) ?? getPath(json, 'id') ?? q.quotationNumber;
    return { remoteId: String(remoteId), remoteNumber: String(getPath(json, e.numberPath) ?? q.quotationNumber) };
  },

  async fetchQuotations(ctx, cursor) {
    const e = ep(ctx, 'listQuotations');
    const m = { ...DEFAULT_QUOTATION_MAP, ...(ctx.cfg.quotationMap || {}) };
    const json = await call(ctx, e, { query: cursor && e.sinceParam ? { [e.sinceParam]: cursor.toISOString() } : {} });
    return rows(json, e.listPath).map((r) => ({
      remoteId: String(getPath(r, m.id)), remoteNumber: String(getPath(r, m.number) ?? ''), reference: String(getPath(r, m.reference) ?? ''),
      clientName: getPath(r, m.clientName) || '', clientEmail: getPath(r, m.clientEmail) || '',
      items: (getPath(r, m.items) || []).map((l) => ({ description: getPath(l, m.itemDescription), quantity: num(getPath(l, m.itemQuantity)) || 1, unitPrice: num(getPath(l, m.itemRate)) })),
      subtotal: num(getPath(r, m.subtotal)), taxAmount: num(getPath(r, m.tax)), grandTotal: num(getPath(r, m.total)),
      date: toDateOnly(getPath(r, m.date)), validUntil: toDateOnly(getPath(r, m.validUntil)), status: mapQuotationStatus(getPath(r, m.status)),
      modifiedAt: toTimestamp(getPath(r, m.modified)),
    })).filter((r) => r.remoteId && r.remoteId !== 'undefined');
  },

  async fetchInvoices(ctx, cursor) {
    const e = ep(ctx, 'listInvoices');
    const m = { ...DEFAULT_INVOICE_MAP, ...(ctx.cfg.invoiceMap || {}) };
    const json = await call(ctx, e, { query: cursor && e.sinceParam ? { [e.sinceParam]: cursor.toISOString() } : {} });
    return rows(json, e.listPath).map((r) => {
      const total = num(getPath(r, m.total));
      const hasBalance = m.balance && getPath(r, m.balance) !== undefined;
      const balance = hasBalance ? num(getPath(r, m.balance)) : round2(total - num(getPath(r, m.paid)));
      const dueDate = getPath(r, m.dueDate);
      return {
        remoteId: String(getPath(r, m.id)), number: String(getPath(r, m.number) ?? ''), clientName: getPath(r, m.clientName) || '', currency: getPath(r, m.currency),
        date: toDateOnly(getPath(r, m.date)), dueDate: toDateOnly(dueDate), total, paid: round2(total - balance), balance,
        status: derivePaymentState({ total, balance, dueDate, remoteStatus: getPath(r, m.status) }),
        reference: [getPath(r, m.reference), getPath(r, m.notes), getPath(r, m.quotationRef)].filter(Boolean).join(' '),
        linkedRemoteQuotationIds: [], payments: [], modifiedAt: toTimestamp(getPath(r, m.modified)),
      };
    }).filter((r) => r.remoteId && r.remoteId !== 'undefined');
  },
};
