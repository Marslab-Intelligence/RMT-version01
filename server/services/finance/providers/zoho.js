/**
 * Zoho Books adapter (OAuth 2.0 refresh token). Regions use different domains (.in, .com, .eu ...).
 * Quotation  = Zoho "Estimate".   Invoice = Zoho "Invoice" (created in Zoho; RMT only reads it).
 */
import { FinanceHttpError } from '../http.js';
import { num, round2, toDateOnly, toTimestamp, mapQuotationStatus, derivePaymentState } from '../common.js';

const REGIONS = {
  in: { accounts: 'https://accounts.zoho.in', api: 'https://www.zohoapis.in' },
  com: { accounts: 'https://accounts.zoho.com', api: 'https://www.zohoapis.com' },
  eu: { accounts: 'https://accounts.zoho.eu', api: 'https://www.zohoapis.eu' },
  'com.au': { accounts: 'https://accounts.zoho.com.au', api: 'https://www.zohoapis.com.au' },
  jp: { accounts: 'https://accounts.zoho.jp', api: 'https://www.zohoapis.jp' },
  ca: { accounts: 'https://accounts.zohocloud.ca', api: 'https://www.zohoapis.ca' },
  sa: { accounts: 'https://accounts.zoho.sa', api: 'https://www.zohoapis.sa' },
};

const tokens = new Map(); // integration id -> { token, expiresAt }

function domains(cfg) {
  const r = REGIONS[cfg.region || 'in'];
  if (!r) throw new FinanceHttpError(`Unknown Zoho region "${cfg.region}".`);
  return { accounts: cfg.accounts_domain || r.accounts, api: cfg.api_domain || r.api };
}

async function accessToken(ctx, force = false) {
  const key = ctx.integration.id;
  const cached = tokens.get(key);
  if (!force && cached && cached.expiresAt > Date.now() + 60000) return cached.token;
  const { accounts } = domains(ctx.cfg);
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    client_id: ctx.creds.client_id || '',
    client_secret: ctx.creds.client_secret || '',
    refresh_token: ctx.creds.refresh_token || '',
  });
  const r = await ctx.http(`${accounts}/oauth/v2/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
  if (!r.json?.access_token) throw new FinanceHttpError(`Zoho did not issue a token: ${r.json?.error || r.text.slice(0, 120)}`);
  tokens.set(key, { token: r.json.access_token, expiresAt: Date.now() + (num(r.json.expires_in) || 3600) * 1000 });
  return r.json.access_token;
}

/** Authenticated call; refreshes the token once on 401. */
async function call(ctx, method, path, { query = {}, body } = {}) {
  const { api } = domains(ctx.cfg);
  const q = new URLSearchParams({ organization_id: ctx.integration.org_id || '', ...query });
  const url = `${api}/books/v3${path}?${q}`;
  const run = async (force) => ctx.http(url, {
    method,
    headers: { Authorization: `Zoho-oauthtoken ${await accessToken(ctx, force)}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  }, { okStatuses: [200, 201, 401] });
  let r = await run(false);
  if (r.status === 401) r = await run(true);
  if (r.status === 401) throw new FinanceHttpError('Zoho rejected the credentials (401). Re-check the client id, secret and refresh token.', { status: 401 });
  if (r.json && r.json.code && r.json.code !== 0) throw new FinanceHttpError(`Zoho error ${r.json.code}: ${r.json.message}`, { status: r.status, body: r.json });
  return r.json;
}

async function pages(ctx, path, key, { query = {}, since = null, maxPages = 10 } = {}) {
  const out = [];
  for (let page = 1; page <= maxPages; page++) {
    const j = await call(ctx, 'GET', path, { query: { sort_column: 'last_modified_time', sort_order: 'D', per_page: 200, page, ...query } });
    const rows = j?.[key] || [];
    let reachedOld = false;
    for (const row of rows) {
      const modified = toTimestamp(row.last_modified_time);
      if (since && modified && modified <= since) { reachedOld = true; break; }
      out.push(row);
    }
    if (reachedOld || !j?.page_context?.has_more_page) break;
  }
  return out;
}

async function findOrCreateCustomer(ctx, q) {
  const found = await call(ctx, 'GET', '/contacts', { query: { contact_name_contains: q.clientName, per_page: 50 } });
  const hit = (found.contacts || []).find((c) => String(c.contact_name).toLowerCase() === q.clientName.toLowerCase());
  if (hit) return hit.contact_id;
  const body = { contact_name: q.clientName, contact_type: 'customer' };
  if (q.clientEmail) body.contact_persons = [{ first_name: q.contactPerson || q.clientName, email: q.clientEmail, phone: q.phone || undefined, is_primary_contact: true }];
  if (q.gstin) body.gst_no = q.gstin;
  const created = await call(ctx, 'POST', '/contacts', { body });
  return created.contact.contact_id;
}

export default {
  async testConnection(ctx) {
    const j = await call(ctx, 'GET', '/organizations', {});
    const orgs = j.organizations || [];
    const org = orgs.find((o) => String(o.organization_id) === String(ctx.integration.org_id));
    if (!org) {
      throw new FinanceHttpError(`Connected, but organization ${ctx.integration.org_id} was not found. Available: ${orgs.map((o) => `${o.name} (${o.organization_id})`).join(', ') || 'none'}.`);
    }
    return { ok: true, message: `Connected to Zoho Books organization "${org.name}".`, details: { organization: org.name, currency: org.currency_code } };
  },

  async pushQuotation(ctx, q) {
    const customerId = await findOrCreateCustomer(ctx, q);
    const body = {
      customer_id: customerId,
      estimate_number: q.quotationNumber,
      reference_number: q.quotationNumber,
      date: q.date,
      expiry_date: q.validUntil || undefined,
      line_items: q.items.map((it) => ({ name: it.description.slice(0, 100), description: it.description, rate: it.unitPrice, quantity: it.quantity })),
      notes: `RMT quotation ${q.quotationNumber}`,
    };
    // Tax is not configured in the book, so carry it as an adjustment to keep the grand total identical.
    if (q.taxAmount) { body.adjustment = round2(q.taxAmount); body.adjustment_description = `Tax (${q.taxPercent}%)`; }
    const j = await call(ctx, 'POST', '/estimates', { query: { ignore_auto_number_generation: 'true' }, body });
    return { remoteId: String(j.estimate.estimate_id), remoteNumber: j.estimate.estimate_number };
  },

  async fetchQuotations(ctx, since) {
    const list = await pages(ctx, '/estimates', 'estimates', { since });
    const out = [];
    for (const e of list.slice(0, 60)) {
      const d = (await call(ctx, 'GET', `/estimates/${e.estimate_id}`)).estimate || e;
      out.push({
        remoteId: String(d.estimate_id),
        remoteNumber: d.estimate_number,
        reference: [d.reference_number, d.notes].filter(Boolean).join(' '),
        clientName: d.customer_name,
        clientEmail: d.email || d.contact_persons_details?.[0]?.email || '',
        contactPerson: d.contact_persons_details?.[0]?.first_name || '',
        items: (d.line_items || []).map((l) => ({ description: l.description || l.name, quantity: num(l.quantity) || 1, unitPrice: num(l.rate) })),
        subtotal: num(d.sub_total),
        taxAmount: round2(num(d.tax_total) + num(d.adjustment)),
        grandTotal: num(d.total),
        date: toDateOnly(d.date),
        validUntil: toDateOnly(d.expiry_date),
        status: mapQuotationStatus(d.status),
        modifiedAt: toTimestamp(d.last_modified_time),
      });
    }
    return out;
  },

  async fetchInvoices(ctx, since) {
    const list = await pages(ctx, '/invoices', 'invoices', { since });
    const out = [];
    for (const i of list.slice(0, 100)) {
      const d = (await call(ctx, 'GET', `/invoices/${i.invoice_id}`)).invoice || i;
      const total = num(d.total);
      const balance = num(d.balance);
      out.push({
        remoteId: String(d.invoice_id),
        number: d.invoice_number,
        clientName: d.customer_name,
        currency: d.currency_code,
        date: toDateOnly(d.date),
        dueDate: toDateOnly(d.due_date),
        total,
        paid: round2(total - balance),
        balance,
        status: derivePaymentState({ total, balance, dueDate: d.due_date, remoteStatus: d.status }),
        reference: [d.reference_number, d.notes, d.terms].filter(Boolean).join(' '),
        linkedRemoteQuotationIds: d.estimate_id ? [String(d.estimate_id)] : [],
        payments: (d.payments || []).map((p) => ({ id: String(p.payment_id), date: toDateOnly(p.date), amount: num(p.amount), mode: p.payment_mode })),
        modifiedAt: toTimestamp(d.last_modified_time),
      });
    }
    return out;
  },
};
