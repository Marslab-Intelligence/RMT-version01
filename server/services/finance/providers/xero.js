/** Xero adapter (OAuth 2.0 refresh token, rotating). Quotation = Xero "Quote". Invoice = ACCREC invoice. */
import { FinanceHttpError } from '../http.js';
import { num, round2, toDateOnly, toTimestamp, mapQuotationStatus, derivePaymentState } from '../common.js';

const tokens = new Map();
const API = 'https://api.xero.com/api.xro/2.0';

async function accessToken(ctx, force = false) {
  const key = ctx.integration.id;
  const cached = tokens.get(key);
  if (!force && cached && cached.expiresAt > Date.now() + 60000) return cached.token;
  const basic = Buffer.from(`${ctx.creds.client_id}:${ctx.creds.client_secret}`).toString('base64');
  const r = await ctx.http('https://identity.xero.com/connect/token', {
    method: 'POST',
    headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: ctx.creds.refresh_token || '' }),
  });
  if (!r.json?.access_token) throw new FinanceHttpError('Xero did not issue a token. Check the client id, secret and refresh token.');
  tokens.set(key, { token: r.json.access_token, expiresAt: Date.now() + (num(r.json.expires_in) || 1800) * 1000 });
  if (r.json.refresh_token && r.json.refresh_token !== ctx.creds.refresh_token) {
    ctx.creds.refresh_token = r.json.refresh_token;
    await ctx.saveCreds({ refresh_token: r.json.refresh_token });
  }
  return r.json.access_token;
}

async function call(ctx, method, path, { query = {}, body, modifiedSince } = {}) {
  const qs = new URLSearchParams(query).toString();
  const url = `${API}${path}${qs ? `?${qs}` : ''}`;
  const run = async (force) => ctx.http(url, {
    method,
    headers: {
      Authorization: `Bearer ${await accessToken(ctx, force)}`, 'xero-tenant-id': ctx.integration.org_id || '',
      Accept: 'application/json', 'Content-Type': 'application/json',
      ...(modifiedSince ? { 'If-Modified-Since': modifiedSince.toISOString().slice(0, 19) } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  }, { okStatuses: [200, 201, 401] });
  let r = await run(false);
  if (r.status === 401) r = await run(true);
  if (r.status === 401) throw new FinanceHttpError('Xero rejected the credentials (401).', { status: 401 });
  return r.json || {};
}

export default {
  async testConnection(ctx) {
    const j = await call(ctx, 'GET', '/Organisation');
    const o = j.Organisations?.[0];
    if (!o) throw new FinanceHttpError('Connected, but no Xero organisation was returned. Check the tenant id.');
    return { ok: true, message: `Connected to Xero organisation "${o.Name}".`, details: { organisation: o.Name, currency: o.BaseCurrency } };
  },

  async pushQuotation(ctx, q) {
    const lines = q.items.map((it) => ({ Description: it.description, Quantity: it.quantity, UnitAmount: it.unitPrice, TaxType: 'NONE' }));
    if (q.taxAmount) lines.push({ Description: `Tax (${q.taxPercent}%)`, Quantity: 1, UnitAmount: q.taxAmount, TaxType: 'NONE' });
    const body = {
      Contact: { Name: q.clientName, ...(q.clientEmail ? { EmailAddress: q.clientEmail } : {}) },
      Date: q.date, ExpiryDate: q.validUntil || undefined,
      QuoteNumber: q.quotationNumber, Reference: q.quotationNumber, Title: `Renewal quotation ${q.quotationNumber}`,
      LineAmountTypes: 'Exclusive', LineItems: lines, Status: 'SENT',
    };
    const j = await call(ctx, 'POST', '/Quotes', { body });
    const created = j.Quotes?.[0];
    if (!created?.QuoteID) throw new FinanceHttpError(`Xero did not create the quote: ${JSON.stringify(j).slice(0, 200)}`);
    return { remoteId: created.QuoteID, remoteNumber: created.QuoteNumber };
  },

  async fetchQuotations(ctx, cursor) {
    const j = await call(ctx, 'GET', '/Quotes', { query: { page: '1' }, modifiedSince: cursor });
    return (j.Quotes || []).map((x) => ({
      remoteId: x.QuoteID, remoteNumber: x.QuoteNumber, reference: [x.Reference, x.Title, x.Summary].filter(Boolean).join(' '),
      clientName: x.Contact?.Name, clientEmail: x.Contact?.EmailAddress || '',
      items: (x.LineItems || []).map((l) => ({ description: l.Description, quantity: num(l.Quantity) || 1, unitPrice: num(l.UnitAmount) })),
      subtotal: num(x.SubTotal), taxAmount: num(x.TotalTax), grandTotal: num(x.Total),
      date: toDateOnly(x.Date), validUntil: toDateOnly(x.ExpiryDate), status: mapQuotationStatus(x.Status), modifiedAt: toTimestamp(x.UpdatedDateUTC),
    }));
  },

  async fetchInvoices(ctx, cursor) {
    const j = await call(ctx, 'GET', '/Invoices', { query: { where: 'Type=="ACCREC"', page: '1' }, modifiedSince: cursor });
    return (j.Invoices || []).map((i) => {
      const total = num(i.Total); const paid = num(i.AmountPaid); const balance = num(i.AmountDue);
      return {
        remoteId: i.InvoiceID, number: i.InvoiceNumber, clientName: i.Contact?.Name, currency: i.CurrencyCode,
        date: toDateOnly(i.Date), dueDate: toDateOnly(i.DueDate), total, paid, balance,
        status: derivePaymentState({ total, balance, dueDate: i.DueDate, remoteStatus: i.Status === 'VOIDED' ? 'void' : i.Status === 'DRAFT' ? 'draft' : '' }),
        reference: i.Reference || '',
        linkedRemoteQuotationIds: [],
        payments: (i.Payments || []).map((p) => ({ id: p.PaymentID, date: toDateOnly(p.Date), amount: num(p.Amount), mode: 'payment' })),
        modifiedAt: toTimestamp(i.UpdatedDateUTC),
      };
    });
  },
};
