/** QuickBooks Online adapter (OAuth 2.0; Intuit rotates the refresh token on every refresh, so we persist the new one). */
import { FinanceHttpError } from '../http.js';
import { num, round2, toDateOnly, toTimestamp, mapQuotationStatus, derivePaymentState } from '../common.js';

const tokens = new Map();
const host = (cfg) => (cfg.environment === 'sandbox' ? 'https://sandbox-quickbooks.api.intuit.com' : 'https://quickbooks.api.intuit.com');
const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'");

async function accessToken(ctx, force = false) {
  const key = ctx.integration.id;
  const cached = tokens.get(key);
  if (!force && cached && cached.expiresAt > Date.now() + 60000) return cached.token;
  const basic = Buffer.from(`${ctx.creds.client_id}:${ctx.creds.client_secret}`).toString('base64');
  const r = await ctx.http('https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer', {
    method: 'POST',
    headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: ctx.creds.refresh_token || '' }),
  });
  if (!r.json?.access_token) throw new FinanceHttpError('QuickBooks did not issue a token. Check the client id, secret and refresh token.');
  tokens.set(key, { token: r.json.access_token, expiresAt: Date.now() + (num(r.json.expires_in) || 3600) * 1000 });
  if (r.json.refresh_token && r.json.refresh_token !== ctx.creds.refresh_token) {
    ctx.creds.refresh_token = r.json.refresh_token;
    await ctx.saveCreds({ refresh_token: r.json.refresh_token });
  }
  return r.json.access_token;
}

async function call(ctx, method, path, { query = {}, body } = {}) {
  const base = `${host(ctx.cfg)}/v3/company/${ctx.integration.org_id}`;
  const url = `${base}${path}${path.includes('?') ? '&' : '?'}${new URLSearchParams({ minorversion: '70', ...query })}`;
  const run = async (force) => ctx.http(url, {
    method,
    headers: { Authorization: `Bearer ${await accessToken(ctx, force)}`, Accept: 'application/json', 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  }, { okStatuses: [200, 201, 401] });
  let r = await run(false);
  if (r.status === 401) r = await run(true);
  if (r.status === 401) throw new FinanceHttpError('QuickBooks rejected the credentials (401).', { status: 401 });
  if (r.json?.Fault) throw new FinanceHttpError(`QuickBooks: ${r.json.Fault.Error?.[0]?.Message || 'request failed'} ${r.json.Fault.Error?.[0]?.Detail || ''}`.trim(), { status: r.status, body: r.json });
  return r.json;
}

const query = async (ctx, sql) => (await call(ctx, 'GET', '/query', { query: { query: sql } })).QueryResponse || {};
const since = (cursor, field = 'MetaData.LastUpdatedTime') => (cursor ? ` where ${field} > '${cursor.toISOString()}'` : '');

async function customerId(ctx, q) {
  const hit = (await query(ctx, `select * from Customer where DisplayName = '${esc(q.clientName)}'`)).Customer?.[0];
  if (hit) return hit.Id;
  const body = { DisplayName: q.clientName, CompanyName: q.clientName };
  if (q.clientEmail) body.PrimaryEmailAddr = { Address: q.clientEmail };
  if (q.phone) body.PrimaryPhone = { FreeFormNumber: q.phone };
  return (await call(ctx, 'POST', '/customer', { body })).Customer.Id;
}

async function serviceItem(ctx) {
  const r = await query(ctx, "select * from Item where Name = 'Services'");
  const item = r.Item?.[0] || (await query(ctx, "select * from Item where Type = 'Service' MAXRESULTS 1")).Item?.[0];
  if (!item) throw new FinanceHttpError('QuickBooks has no Service item. Create an item (for example "Services") first.');
  return { value: item.Id, name: item.Name };
}

export default {
  async testConnection(ctx) {
    const j = await call(ctx, 'GET', `/companyinfo/${ctx.integration.org_id}`);
    const c = j.CompanyInfo || {};
    return { ok: true, message: `Connected to QuickBooks company "${c.CompanyName || ctx.integration.org_id}".`, details: { company: c.CompanyName, country: c.Country } };
  },

  async pushQuotation(ctx, q) {
    const itemRef = await serviceItem(ctx);
    const line = (it) => ({
      DetailType: 'SalesItemLineDetail', Amount: round2(it.quantity * it.unitPrice), Description: it.description,
      SalesItemLineDetail: { Qty: it.quantity, UnitPrice: it.unitPrice, ItemRef: itemRef },
    });
    const lines = q.items.map(line);
    if (q.taxAmount) lines.push(line({ description: `Tax (${q.taxPercent}%)`, quantity: 1, unitPrice: q.taxAmount }));
    const body = {
      CustomerRef: { value: await customerId(ctx, q) },
      DocNumber: q.quotationNumber.slice(0, 21),
      TxnDate: q.date,
      ExpirationDate: q.validUntil || undefined,
      Line: lines,
      PrivateNote: `RMT quotation ${q.quotationNumber}`,
      CustomerMemo: { value: q.quotationNumber },
    };
    if (q.clientEmail) body.BillEmail = { Address: q.clientEmail };
    const e = (await call(ctx, 'POST', '/estimate', { body })).Estimate;
    return { remoteId: String(e.Id), remoteNumber: e.DocNumber };
  },

  async fetchQuotations(ctx, cursor) {
    const r = await query(ctx, `select * from Estimate${since(cursor)} orderby MetaData.LastUpdatedTime MAXRESULTS 100`);
    return (r.Estimate || []).map((e) => {
      const lines = (e.Line || []).filter((l) => l.DetailType === 'SalesItemLineDetail');
      const tax = num(e.TxnTaxDetail?.TotalTax);
      return {
        remoteId: String(e.Id), remoteNumber: e.DocNumber,
        reference: [e.PrivateNote, e.CustomerMemo?.value].filter(Boolean).join(' '),
        clientName: e.CustomerRef?.name, clientEmail: e.BillEmail?.Address || '',
        items: lines.map((l) => ({ description: l.Description || l.SalesItemLineDetail?.ItemRef?.name, quantity: num(l.SalesItemLineDetail?.Qty) || 1, unitPrice: num(l.SalesItemLineDetail?.UnitPrice) || num(l.Amount) })),
        subtotal: round2(num(e.TotalAmt) - tax), taxAmount: tax, grandTotal: num(e.TotalAmt),
        date: toDateOnly(e.TxnDate), validUntil: toDateOnly(e.ExpirationDate),
        status: mapQuotationStatus(e.TxnStatus), modifiedAt: toTimestamp(e.MetaData?.LastUpdatedTime),
      };
    });
  },

  async fetchInvoices(ctx, cursor) {
    const r = await query(ctx, `select * from Invoice${since(cursor)} orderby MetaData.LastUpdatedTime MAXRESULTS 100`);
    return (r.Invoice || []).map((i) => {
      const total = num(i.TotalAmt); const balance = num(i.Balance);
      const paid = round2(total - balance);
      return {
        remoteId: String(i.Id), number: i.DocNumber, clientName: i.CustomerRef?.name, currency: i.CurrencyRef?.value,
        date: toDateOnly(i.TxnDate), dueDate: toDateOnly(i.DueDate), total, paid, balance,
        status: derivePaymentState({ total, balance, dueDate: i.DueDate }),
        reference: [i.PrivateNote, i.CustomerMemo?.value].filter(Boolean).join(' '),
        linkedRemoteQuotationIds: (i.LinkedTxn || []).filter((t) => t.TxnType === 'Estimate').map((t) => String(t.TxnId)),
        // QuickBooks reports the outstanding balance; individual payments need a separate query, so we derive the total received.
        payments: paid > 0 ? [{ id: `derived-${i.Id}`, date: toDateOnly(i.MetaData?.LastUpdatedTime), amount: paid, mode: 'derived from balance' }] : [],
        modifiedAt: toTimestamp(i.MetaData?.LastUpdatedTime),
      };
    });
  },
};
