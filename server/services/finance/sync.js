/**
 * sync.js — the finance sync engine.
 *
 *  RMT → tool : a quotation sent from RMT is posted to the finance tool (once, idempotent via finance_links).
 *  tool → RMT : quotations created in the tool are imported as RMT quotations (never pushed back).
 *  invoices   : RMT never creates invoices. It reads them, matches each to a quotation number, keeps a ledger of
 *               total / paid / balance, and writes the result onto the renewals that quotation covered.
 */
import crypto from 'crypto';
import db from '../../db.js';
import { runWithTenantContext } from '../../context/tenantContext.js';
import { safeFetch } from './http.js';
import { adapterFor } from './registry.js';
import { listIntegrations, getIntegration, credsOf, saveCredsPatch } from './store.js';
import { mayWrite, logBlocked, touchFreshness } from '../domain/sor.js';
import { canonicalQuotation, extractQuotationNumbers, apportion, round2, num, toDateOnly } from './common.js';

const S = 'marslab_schema';
const running = new Set();

// ── helpers ──────────────────────────────────────────────────────────────────
export async function log(tenantId, integrationId, direction, entity, localRef, remoteRef, status, message, attempts = 1) {
  await db.query(
    `INSERT INTO ${S}.finance_sync_log (tenant_id, integration_id, direction, entity, local_ref, remote_ref, status, message, attempts)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [tenantId, integrationId, direction, entity, localRef ?? null, remoteRef ?? null, status, message ? String(message).slice(0, 500) : null, attempts]
  ).catch((e) => console.error('[finance log]', e.message));
}

function makeCtx(tenantId, row) {
  const cfg = row.config || {};
  return {
    integration: row, cfg, creds: credsOf(row),
    http: (url, init, opts) => safeFetch(url, init, { allowPrivate: Boolean(cfg.allow_private), ...opts }),
    saveCreds: (patch) => saveCredsPatch(tenantId, row.id, patch),
  };
}

async function markResult(tenantId, id, error = null, extra = {}) {
  if (error) {
    await db.query(
      `UPDATE ${S}.finance_integrations SET status = 'error', last_error = $3, error_count = error_count + 1, updated_at = CURRENT_TIMESTAMP WHERE tenant_id = $1 AND id = $2`,
      [tenantId, id, String(error).slice(0, 500)]);
  } else {
    await db.query(
      `UPDATE ${S}.finance_integrations SET status = 'active', last_error = NULL, error_count = 0, last_sync_at = CURRENT_TIMESTAMP,
              quotation_cursor = COALESCE($3, quotation_cursor), invoice_cursor = COALESCE($4, invoice_cursor), updated_at = CURRENT_TIMESTAMP
        WHERE tenant_id = $1 AND id = $2`,
      [tenantId, id, extra.quotationCursor || null, extra.invoiceCursor || null]);
  }
}

const newest = (items, fallback) => {
  const t = items.map((i) => i.modifiedAt?.getTime?.()).filter(Boolean);
  return t.length ? new Date(Math.max(...t)) : fallback;
};

// ── connection test ──────────────────────────────────────────────────────────
export async function testIntegration(tenantId, row) {
  try {
    const result = await adapterFor(row.provider).testConnection(makeCtx(tenantId, row));
    await log(tenantId, row.id, 'test', 'connection', null, null, 'ok', result.message);
    await markResult(tenantId, row.id);
    return result;
  } catch (err) {
    await log(tenantId, row.id, 'test', 'connection', null, null, 'error', err.message);
    await markResult(tenantId, row.id, err.message);
    return { ok: false, message: err.message };
  }
}

// ── RMT → tool: quotations ───────────────────────────────────────────────────
export async function pushQuotation(tenantId, row, quotation) {
  const cfg = row.config || {};
  if (cfg.push_quotations === false) return { status: 'skipped', message: 'Posting quotations is switched off for this integration.' };
  if (String(quotation.source || 'rmt').startsWith('finance:')) return { status: 'skipped', message: 'Quotation came from the finance tool.' };
  const { rows: existing } = await db.query(`SELECT remote_id FROM ${S}.finance_links WHERE integration_id = $1 AND quotation_id = $2`, [row.id, quotation.id]);
  if (existing.length) return { status: 'skipped', message: 'Already posted.', remoteId: existing[0].remote_id };
  try {
    const out = await adapterFor(row.provider).pushQuotation(makeCtx(tenantId, row), canonicalQuotation(quotation));
    await db.query(
      `INSERT INTO ${S}.finance_links (tenant_id, integration_id, quotation_id, quotation_number, remote_id, remote_number, origin, version_pushed)
       VALUES ($1,$2,$3,$4,$5,$6,'rmt',$7) ON CONFLICT DO NOTHING`,
      [tenantId, row.id, quotation.id, quotation.quotation_number, out.remoteId, out.remoteNumber || null, quotation.version || 1]);
    await db.query(`UPDATE ${S}.quotations SET finance_pushed_at = CURRENT_TIMESTAMP WHERE id = $1`, [quotation.id]);
    await log(tenantId, row.id, 'push', 'quotation', quotation.quotation_number, out.remoteNumber || out.remoteId, 'ok', 'Quotation posted.');
    return { status: 'ok', remoteId: out.remoteId, remoteNumber: out.remoteNumber };
  } catch (err) {
    await log(tenantId, row.id, 'push', 'quotation', quotation.quotation_number, null, 'error', err.message);
    return { status: 'error', message: err.message };
  }
}

/** Called right after a quotation is sent from RMT. Never throws. */
export async function pushQuotationEverywhere(tenantId, quotationId) {
  try {
    const { rows: [q] } = await db.query(`SELECT * FROM ${S}.quotations WHERE id = $1`, [quotationId]);
    if (!q) return [];
    const integrations = (await listIntegrations(tenantId)).filter((i) => i.is_enabled);
    const results = [];
    for (const i of integrations) results.push({ integration: i.name, ...(await pushQuotation(tenantId, i, q)) });
    return results;
  } catch (err) {
    console.error('[finance push]', err.message);
    return [];
  }
}

async function pushPending(tenantId, row) {
  if ((row.config || {}).push_quotations === false) return 0;
  const sinceClause = (row.config || {}).push_history ? '' : `AND q.created_at >= $2::timestamptz - interval '5 minutes'`;
  const { rows } = await db.query(
    `SELECT q.* FROM ${S}.quotations q
      WHERE q.tenant_id = $1 AND q.source = 'rmt' AND q.status <> 'draft' ${sinceClause}
        AND NOT EXISTS (SELECT 1 FROM ${S}.finance_links l WHERE l.integration_id = '${row.id}' AND l.quotation_id = q.id)
      ORDER BY q.id LIMIT 50`,
    sinceClause ? [tenantId, row.created_at] : [tenantId]);
  let pushed = 0;
  for (const q of rows) if ((await pushQuotation(tenantId, row, q)).status === 'ok') pushed += 1;
  return pushed;
}

// ── tool → RMT: quotations ───────────────────────────────────────────────────
const STATUS_RANK = { draft: 0, sent: 1, expired: 2, disagreed: 3, agreed: 3 };

async function importRemoteQuotation(tenantId, row, rq) {
  const cfg = row.config || {};
  const { rows: [link] } = await db.query(`SELECT * FROM ${S}.finance_links WHERE integration_id = $1 AND remote_id = $2`, [row.id, rq.remoteId]);
  if (link) {
    if (link.quotation_id) {
      const { rows: [local] } = await db.query(`SELECT id, status FROM ${S}.quotations WHERE id = $1`, [link.quotation_id]);
      if (local && (STATUS_RANK[rq.status] ?? 1) > (STATUS_RANK[local.status] ?? 1)) {
        await db.query(`UPDATE ${S}.quotations SET status = $2, responded_at = COALESCE(responded_at, CURRENT_TIMESTAMP), updated_at = CURRENT_TIMESTAMP WHERE id = $1`, [local.id, rq.status]);
        await log(tenantId, row.id, 'pull', 'quotation', link.quotation_number, rq.remoteNumber, 'ok', `Status updated to ${rq.status}.`);
        return 'updated';
      }
    }
    return 'unchanged';
  }
  // Same number already exists locally (someone keyed the RMT number into the tool): just link them.
  const { rows: [byNumber] } = await db.query(`SELECT id, quotation_number FROM ${S}.quotations WHERE tenant_id = $1 AND UPPER(quotation_number) = UPPER($2)`, [tenantId, rq.remoteNumber || '']);
  if (byNumber) {
    await db.query(`INSERT INTO ${S}.finance_links (tenant_id, integration_id, quotation_id, quotation_number, remote_id, remote_number, origin) VALUES ($1,$2,$3,$4,$5,$6,'rmt') ON CONFLICT DO NOTHING`,
      [tenantId, row.id, byNumber.id, byNumber.quotation_number, rq.remoteId, rq.remoteNumber]);
    return 'linked';
  }
  if (cfg.pull_quotations === false) return 'skipped';

  // New quotation raised in the finance tool → create it in RMT.
  const prefix = { zoho_books: 'ZB', quickbooks: 'QB', xero: 'XR', erpnext: 'EN', custom_rest: 'FN' }[row.provider] || 'FN';
  let number = /^QT-\d{4}-\d{3,6}/i.test(rq.remoteNumber || '') ? rq.remoteNumber.toUpperCase() : `${prefix}-${rq.remoteNumber || rq.remoteId}`.slice(0, 90);
  const { rows: clash } = await db.query(`SELECT 1 FROM ${S}.quotations WHERE UPPER(quotation_number) = UPPER($1)`, [number]);
  if (clash.length) number = `${number}-${prefix}`;
  const { rows: [dept] } = await db.query(`SELECT id FROM ${S}.departments WHERE tenant_id = $1 AND is_active ORDER BY id LIMIT 1`, [tenantId]);
  const subtotal = round2(rq.subtotal || rq.items.reduce((s, i) => s + i.quantity * i.unitPrice, 0));
  const taxAmount = round2(rq.taxAmount || Math.max(0, rq.grandTotal - subtotal));
  const taxPercent = subtotal > 0 ? round2((taxAmount / subtotal) * 100) : 0;
  const items = rq.items.map((i) => ({ description: i.description, quantity: i.quantity, unitPrice: i.unitPrice, amount: round2(i.quantity * i.unitPrice) }));
  const { rows: [created] } = await db.query(
    `INSERT INTO ${S}.quotations (quotation_number, client_name, client_email, items, subtotal, tax_percent, tax_amount, grand_total, valid_until,
        status, response_token, version, tenant_id, department_id, contact_person, source, created_at, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,1,$12,$13,$14,$15, COALESCE($16::date, CURRENT_DATE), CURRENT_TIMESTAMP)
     RETURNING id, quotation_number`,
    [number, rq.clientName || 'Unknown client', rq.clientEmail || '', JSON.stringify(items), subtotal, taxPercent, taxAmount, round2(rq.grandTotal || subtotal + taxAmount),
      rq.validUntil, rq.status, crypto.randomBytes(24).toString('hex'), tenantId, dept?.id || null, rq.contactPerson || '', `finance:${row.provider}`, rq.date]);
  await db.query(`INSERT INTO ${S}.finance_links (tenant_id, integration_id, quotation_id, quotation_number, remote_id, remote_number, origin) VALUES ($1,$2,$3,$4,$5,$6,'remote')`,
    [tenantId, row.id, created.id, created.quotation_number, rq.remoteId, rq.remoteNumber]);

  // If the reference names RMT ids, tie those renewals to this quotation.
  const ids = [...new Set(String(rq.reference || '').match(/\b[A-Z]{2,6}-\d{2,8}\b/g) || [])];
  if (ids.length) {
    await db.query(`UPDATE ${S}.renewals SET quotation_number = $1, renewal_confirmation = 'quote_sent', updated_at = CURRENT_TIMESTAMP
                    WHERE tenant_id = $2 AND unique_id = ANY($3) AND (is_deleted IS NULL OR is_deleted = FALSE)`, [created.quotation_number, tenantId, ids]);
  }
  await db.query(`INSERT INTO ${S}.notifications (role, title, message, type, link) VALUES ('admin', $1, $2, 'info', '/quotations')`,
    [`Quotation ${created.quotation_number} received`, `${rq.clientName || 'A client'}'s quotation was created in ${row.name} and is now in RMT.`]).catch(() => {});
  await log(tenantId, row.id, 'pull', 'quotation', created.quotation_number, rq.remoteNumber, 'ok', 'Imported from the finance tool.');
  return 'imported';
}

async function pullQuotations(tenantId, row) {
  if ((row.config || {}).pull_quotations === false) return { count: 0, cursor: null };
  const list = await adapterFor(row.provider).fetchQuotations(makeCtx(tenantId, row), row.quotation_cursor ? new Date(row.quotation_cursor) : null);
  let imported = 0;
  for (const rq of list) { try { if ((await importRemoteQuotation(tenantId, row, rq)) === 'imported') imported += 1; } catch (e) { await log(tenantId, row.id, 'pull', 'quotation', null, rq.remoteNumber, 'error', e.message); } }
  return { count: imported, cursor: newest(list, new Date(Date.now() - 60000)) };
}

// ── invoices ─────────────────────────────────────────────────────────────────
async function matchInvoice(tenantId, row, inv) {
  const candidates = [];
  for (const rid of inv.linkedRemoteQuotationIds || []) {
    const { rows: [l] } = await db.query(`SELECT quotation_number FROM ${S}.finance_links WHERE integration_id = $1 AND remote_id = $2 AND quotation_number IS NOT NULL`, [row.id, String(rid)]);
    if (l) candidates.push({ qn: l.quotation_number, method: 'linked_estimate' });
  }
  for (const qn of extractQuotationNumbers(inv.reference)) candidates.push({ qn, method: 'reference' });
  if (!candidates.length) return null;
  const { rows } = await db.query(`SELECT quotation_number FROM ${S}.quotations WHERE tenant_id = $1 AND UPPER(quotation_number) = ANY($2)`, [tenantId, candidates.map((c) => c.qn.toUpperCase())]);
  const found = new Set(rows.map((r) => r.quotation_number.toUpperCase()));
  const hit = candidates.find((c) => found.has(c.qn.toUpperCase()));
  return hit ? { quotationNumber: rows.find((r) => r.quotation_number.toUpperCase() === hit.qn.toUpperCase()).quotation_number, method: hit.method } : null;
}

/** Writes the invoice picture for one quotation onto every renewal that quotation covered. */
export async function applyQuotationInvoices(tenantId, quotationNumber) {
  const { rows: invs } = await db.query(
    `SELECT * FROM ${S}.finance_invoices WHERE tenant_id = $1 AND quotation_number = $2 AND status NOT IN ('void','draft') ORDER BY issue_date NULLS LAST`, [tenantId, quotationNumber]);
  if (!invs.length) return 0;
  const total = round2(invs.reduce((a, i) => a + num(i.total), 0));
  const paid = round2(invs.reduce((a, i) => a + num(i.paid), 0));
  const balance = round2(Math.max(0, total - paid));
  const state = total > 0 && balance <= 0 ? 'paid' : paid > 0 ? 'partially_paid' : invs.some((i) => i.status === 'overdue') ? 'overdue' : 'unpaid';
  const numbers = [...new Set(invs.map((i) => i.invoice_number).filter(Boolean))].join(', ').slice(0, 100);
  const sentDate = invs.map((i) => toDateOnly(i.issue_date)).filter(Boolean).sort()[0] || null;
  const lastPay = invs.map((i) => toDateOnly(i.last_payment_date)).filter(Boolean).sort().pop() || null;

  const { rows: renewals } = await db.query(
    `SELECT * FROM ${S}.renewals WHERE tenant_id = $1 AND quotation_number = $2 AND (is_deleted IS NULL OR is_deleted = FALSE) ORDER BY id`, [tenantId, quotationNumber]);
  if (!renewals.length) return 0;
  const weights = renewals.map((r) => num(r.total_sales_cost) || num(r.value) || 1);
  const totalParts = apportion(total, weights);
  const paidParts = apportion(paid, weights);
  let changed = 0;
  // system-of-record: finance may only write these fields if the tenant has made finance their owner
  const FIN = ['invoice_number', 'invoice_value', 'invoice_status', 'payment_status', 'payment_amount'];
  const allowed = await mayWrite('finance', FIN);
  if (!allowed) { for (const r of renewals.slice(0, 50)) await logBlocked('finance', r.unique_id, FIN.slice(0, 2), 'Invoice data is owned by RMT in the data-ownership settings'); return 0; }
  for (let i = 0; i < renewals.length; i++) {
    const r = renewals[i];
    const bal = round2(totalParts[i] - paidParts[i]);
    const next = { invoice_value: totalParts[i], payment_amount: paidParts[i] > 0 ? paidParts[i] : null, payment_state: state, invoice_number: numbers, invoice_balance: bal };
    const same = num(r.invoice_value) === next.invoice_value && num(r.payment_amount) === num(next.payment_amount) && r.payment_state === state && r.invoice_number === numbers && num(r.invoice_balance) === bal && r.invoice_status === 'Sent';
    if (same) continue;
    const { rows: [u] } = await db.query(
      `UPDATE ${S}.renewals SET invoice_status = 'Sent', invoice_number = $2, invoice_value = $3, invoice_sent_date = COALESCE($4::date, invoice_sent_date),
              payment_state = $5, payment_status = $6, payment_amount = $7, payment_received_date = $8::date, invoice_balance = $9,
              finance_synced_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
        WHERE id = $1 RETURNING *`,
      [r.id, numbers, next.invoice_value, sentDate, state, state === 'paid' ? 'Yes' : 'No', next.payment_amount, paid > 0 ? lastPay : null, bal]);
    await db.query(`INSERT INTO ${S}.renewal_history (renewal_id, action, previous_data, new_data, performed_by) VALUES ($1,'edited',$2,$3,NULL)`, [r.id,
      JSON.stringify({ invoice_number: r.invoice_number, invoice_value: r.invoice_value, payment_state: r.payment_state, payment_amount: r.payment_amount }),
      JSON.stringify({ invoice_number: numbers, invoice_value: next.invoice_value, payment_state: state, payment_amount: next.payment_amount, source: 'finance_sync' })]).catch(() => {});
    changed += 1;
    try { (await import('../realtime.js')).broadcastEvent('renewals_updated', u); } catch { /* realtime optional */ }
  }
  // An invoice proves the client said yes.
  await db.query(`UPDATE ${S}.quotations SET status = 'agreed', responded_at = COALESCE(responded_at, CURRENT_TIMESTAMP), updated_at = CURRENT_TIMESTAMP WHERE tenant_id = $1 AND quotation_number = $2 AND status = 'sent'`, [tenantId, quotationNumber]);
  return changed;
}

async function upsertInvoice(tenantId, row, inv) {
  const match = await matchInvoice(tenantId, row, inv);
  const lastPay = (inv.payments || []).map((p) => p.date).filter(Boolean).sort().pop() || (inv.paid > 0 ? toDateOnly(inv.modifiedAt) || inv.date : null);
  await db.query(
    `INSERT INTO ${S}.finance_invoices (tenant_id, integration_id, remote_id, invoice_number, quotation_number, match_method, client_name, currency,
        issue_date, due_date, total, paid, balance, status, payments, last_payment_date, last_synced_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,CURRENT_TIMESTAMP)
     ON CONFLICT (integration_id, remote_id) DO UPDATE SET
        invoice_number = EXCLUDED.invoice_number, client_name = EXCLUDED.client_name, currency = EXCLUDED.currency,
        issue_date = EXCLUDED.issue_date, due_date = EXCLUDED.due_date, total = EXCLUDED.total, paid = EXCLUDED.paid, balance = EXCLUDED.balance,
        status = EXCLUDED.status, payments = EXCLUDED.payments, last_payment_date = EXCLUDED.last_payment_date, last_synced_at = CURRENT_TIMESTAMP,
        quotation_number = COALESCE(EXCLUDED.quotation_number, ${S}.finance_invoices.quotation_number),
        match_method = CASE WHEN EXCLUDED.quotation_number IS NOT NULL THEN EXCLUDED.match_method ELSE ${S}.finance_invoices.match_method END`,
    [tenantId, row.id, inv.remoteId, inv.number || null, match?.quotationNumber || null, match?.method || null, inv.clientName || null, inv.currency || null,
      inv.date, inv.dueDate, round2(inv.total), round2(inv.paid), round2(inv.balance), inv.status, JSON.stringify(inv.payments || []), lastPay]);
  return match?.quotationNumber || (await db.query(`SELECT quotation_number FROM ${S}.finance_invoices WHERE integration_id = $1 AND remote_id = $2`, [row.id, inv.remoteId])).rows[0]?.quotation_number || null;
}

async function pullInvoices(tenantId, row) {
  if ((row.config || {}).pull_invoices === false) return { seen: 0, matched: 0, renewals: 0, cursor: null };
  const list = await adapterFor(row.provider).fetchInvoices(makeCtx(tenantId, row), row.invoice_cursor ? new Date(row.invoice_cursor) : null);
  const touched = new Set();
  let matched = 0;
  for (const inv of list) {
    try {
      const qn = await upsertInvoice(tenantId, row, inv);
      if (qn) { touched.add(qn); matched += 1; }
    } catch (e) { await log(tenantId, row.id, 'pull', 'invoice', inv.number, inv.remoteId, 'error', e.message); }
  }
  // Invoices that were unmatched earlier may match now (their quotation could have just been created/imported).
  const { rows: pending } = await db.query(`SELECT * FROM ${S}.finance_invoices WHERE integration_id = $1 AND quotation_number IS NULL`, [row.id]);
  for (const p of pending) {
    const m = await matchInvoice(tenantId, row, { reference: '', linkedRemoteQuotationIds: [] }).catch(() => null);
    void m; // reference text is not stored; matching for old rows happens when the invoice is re-fetched or linked manually
  }
  let renewals = 0;
  for (const qn of touched) renewals += await applyQuotationInvoices(tenantId, qn);
  for (const qn of touched) {
    await db.query(`UPDATE ${S}.finance_invoices SET renewals_updated = (SELECT COUNT(*) FROM ${S}.renewals WHERE tenant_id = $1 AND quotation_number = $2 AND invoice_status = 'Sent') WHERE tenant_id = $1 AND quotation_number = $2`, [tenantId, qn]);
  }
  if (list.length) await log(tenantId, row.id, 'pull', 'invoice', null, null, 'ok', `${list.length} invoice(s) read, ${matched} matched to a quotation, ${renewals} renewal(s) updated.`);
  return { seen: list.length, matched, renewals, cursor: newest(list, new Date(Date.now() - 60000)) };
}

/** Link an unmatched invoice to a quotation by hand. */
export async function linkInvoiceManually(tenantId, invoiceId, quotationNumber) {
  const { rows: [q] } = await db.query(`SELECT quotation_number FROM ${S}.quotations WHERE tenant_id = $1 AND UPPER(quotation_number) = UPPER($2)`, [tenantId, quotationNumber]);
  if (!q) throw Object.assign(new Error('No quotation with that number.'), { status: 404 });
  const { rowCount } = await db.query(`UPDATE ${S}.finance_invoices SET quotation_number = $3, match_method = 'manual' WHERE tenant_id = $1 AND id = $2`, [tenantId, invoiceId, q.quotation_number]);
  if (!rowCount) throw Object.assign(new Error('Invoice not found.'), { status: 404 });
  return applyQuotationInvoices(tenantId, q.quotation_number);
}

// ── orchestration ────────────────────────────────────────────────────────────
export async function syncIntegration(tenantId, rowIn) {
  const row = typeof rowIn === 'string' ? await getIntegration(tenantId, rowIn) : rowIn;
  if (!row) throw Object.assign(new Error('Integration not found.'), { status: 404 });
  if (running.has(row.id)) return { skipped: true, message: 'A sync is already running.' };
  running.add(row.id);
  const result = { pushed: 0, quotationsImported: 0, invoicesSeen: 0, invoicesMatched: 0, renewalsUpdated: 0, errors: [] };
  const cursors = {};
  try {
    try { result.pushed = await pushPending(tenantId, row); } catch (e) { result.errors.push(`Posting quotations: ${e.message}`); }
    try { const r = await pullQuotations(tenantId, row); result.quotationsImported = r.count; cursors.quotationCursor = r.cursor; } catch (e) { result.errors.push(`Reading quotations: ${e.message}`); await log(tenantId, row.id, 'pull', 'quotation', null, null, 'error', e.message); }
    try {
      const r = await pullInvoices(tenantId, row);
      Object.assign(result, { invoicesSeen: r.seen, invoicesMatched: r.matched, renewalsUpdated: r.renewals }); cursors.invoiceCursor = r.cursor;
    } catch (e) { result.errors.push(`Reading invoices: ${e.message}`); await log(tenantId, row.id, 'pull', 'invoice', null, null, 'error', e.message); }
    if (result.errors.length) await markResult(tenantId, row.id, result.errors.join(' | '));
    else await markResult(tenantId, row.id, null, cursors);
    await touchFreshness('finance', { ok: !result.errors.length, error: result.errors.join(' | ') || null, recordsIn: result.invoicesSeen + result.quotationsImported, recordsOut: result.pushed, expectedEveryMinutes: 30 }).catch(() => {});
    return result;
  } finally {
    running.delete(row.id);
  }
}

/** Scheduler entry: every enabled integration of every tenant (skips demo tenants). */
export async function syncAllTenants() {
  const { rows: tenants } = await db.query(
    `SELECT DISTINCT t.id, t.slug, t.company_name, t.timezone FROM ${S}.finance_integrations f JOIN ${S}.tenants t ON t.id = f.tenant_id
      WHERE f.is_enabled AND t.status IN ('active','trial','trialing')`);
  for (const t of tenants) {
    try {
      await runWithTenantContext({ tenantId: t.id, tenantSlug: t.slug, tenant: t }, async () => {
        const { rows: demo } = await db.query(`SELECT 1 FROM ${S}.automation_settings WHERE tenant_id = $1 AND key = 'is_demo' AND value = 'true'`, [t.id]);
        if (demo.length) return;
        for (const i of (await listIntegrations(t.id)).filter((x) => x.is_enabled)) {
          try { await syncIntegration(t.id, i); } catch (e) { console.error(`[finance sync] ${t.slug}/${i.name}:`, e.message); }
        }
      });
    } catch (e) { console.error(`[finance sync] tenant ${t.slug}:`, e.message); }
  }
}

// ── reporting ────────────────────────────────────────────────────────────────
export async function financeSummary(tenantId) {
  const { rows: [t] } = await db.query(
    `SELECT COUNT(*) FILTER (WHERE status NOT IN ('void','draft'))::int AS invoices,
            COALESCE(SUM(total)   FILTER (WHERE status NOT IN ('void','draft')), 0)::float AS invoiced,
            COALESCE(SUM(paid)    FILTER (WHERE status NOT IN ('void','draft')), 0)::float AS paid,
            COALESCE(SUM(balance) FILTER (WHERE status NOT IN ('void','draft')), 0)::float AS outstanding,
            COUNT(*) FILTER (WHERE quotation_number IS NULL AND status NOT IN ('void','draft'))::int AS unmatched,
            COUNT(*) FILTER (WHERE status = 'overdue')::int AS overdue
       FROM ${S}.finance_invoices WHERE tenant_id = $1`, [tenantId]);
  return t;
}
