// Integration Hub engine: pulls records from an ERP / CRM / contract system over REST, maps them onto RMT fields,
// links them to renewals, and writes only what the system-of-record rules allow. Also receives signed webhooks and
// pushes renewal data / next actions out. Runs inside a tenant context.
import crypto from 'crypto';
import db from '../../db.js';
import { getTenantId, runWithTenantContext } from '../../context/tenantContext.js';
import { safeFetch } from '../finance/http.js';
import { encryptSecret, decryptSecret } from '../../utils/crypto.js';
import { normName, parseDate, parseMoney } from '../smartImport/normalize.js';
import { ELEMENTS, applyExternal, touchFreshness } from '../domain/sor.js';
import { getNextRenewalId } from '../../utils/idGenerator.js';
import { computeRenewalFinancials, normalizePlanPeriod } from '../../utils/financials.js';
import { PRESETS } from './presets.js';
import { notify } from '../notify/engine.js';

const MAX_PAGES = 50, MAX_RECORDS = 20000, CIRCUIT_AFTER = 5, CIRCUIT_MINUTES = 30, ALERT_AFTER = 3;
const tid = () => getTenantId();
const running = new Set();

export const getPath = (obj, path) => {
  if (!path) return obj;
  let cur = obj;
  for (const k of String(path).split('.')) { if (cur === null || cur === undefined) return undefined; cur = Array.isArray(cur) && /^\d+$/.test(k) ? cur[+k] : cur[k]; }
  return cur;
};

export function toPublic(c) {
  const creds = credsOf(c);
  return { id: c.id, kind: c.kind, provider: c.provider, providerLabel: PRESETS[c.provider]?.label || c.provider, name: c.name, baseUrl: c.base_url, authType: c.auth_type, config: c.config, fieldMappings: c.field_mappings,
    credentialsSet: Object.fromEntries(Object.keys(creds).map(k => [k, `••••${String(creds[k]).slice(-3)}`])), isEnabled: c.is_enabled, status: c.status, lastError: c.last_error, errorCount: c.error_count, circuitOpenUntil: c.circuit_open_until, lastRunAt: c.last_run_at, createdAt: c.created_at,
    webhookPath: `/api/integrations/inbound/${c.id}`, hasInboundSecret: !!c.inbound_secret };
}
export function credsOf(c) { try { return c.credentials_enc ? JSON.parse(decryptSecret(c.credentials_enc)) : {}; } catch { return {}; } }

function authHeaders(c, creds) {
  const h = { Accept: 'application/json', ...(c.config?.extra_headers || {}) };
  if (c.auth_type === 'api_key' && creds.api_key) h[c.config?.apiKeyHeader || 'x-api-key'] = creds.api_key;
  else if (c.auth_type === 'bearer' && creds.token) h.Authorization = `Bearer ${creds.token}`;
  else if (c.auth_type === 'basic' && creds.username) h.Authorization = `Basic ${Buffer.from(`${creds.username}:${creds.password || ''}`).toString('base64')}`;
  return h;
}

const joinUrl = (base, path) => (/^https?:\/\//i.test(path) ? path : `${String(base).replace(/\/+$/, '')}/${String(path).replace(/^\/+/, '')}`);

/** Fetches every page (bounded) from the connector's renewals endpoint. */
export async function fetchRecords(c, { maxPages = MAX_PAGES, firstPageOnly = false } = {}) {
  const cfg = c.config || {}, creds = credsOf(c);
  const preset = PRESETS[c.provider] || PRESETS.generic;
  const endpoint = cfg.endpoint || preset.endpoint;
  if (!c.base_url || !endpoint) throw new Error('The connection needs an address and an endpoint.');
  const pg = cfg.pagination || preset.pagination || { type: 'none' };
  const recordsPath = cfg.recordsPath ?? preset.recordsPath ?? '';
  let url = joinUrl(c.base_url, endpoint);
  const since = c.cursor && cfg.updatedSinceParam !== false ? (cfg.updatedSinceParam || preset.updatedSinceParam) : null;
  if (since && !firstPageOnly) url += `${url.includes('?') ? '&' : '?'}${encodeURIComponent(since)}=${encodeURIComponent(c.cursor)}`;
  const out = []; let page = 0, offset = 0, pno = 1;
  for (;;) {
    let u = url;
    if (pg.type === 'offset') u += `${u.includes('?') ? '&' : '?'}${pg.param || 'offset'}=${offset}&${pg.sizeParam || 'limit'}=${pg.size || 100}`;
    if (pg.type === 'page') u += `${u.includes('?') ? '&' : '?'}${pg.param || 'page'}=${pno}&${pg.sizeParam || 'per_page'}=${pg.size || 100}`;
    const res = await safeFetch(u, { method: 'GET', headers: authHeaders(c, creds) }, { allowPrivate: !!cfg.allow_private });
    let body = res.json;
    if (body === null) throw new Error('The system did not return JSON.');
    let list = getPath(body, recordsPath);
    if (!Array.isArray(list)) { if (Array.isArray(body)) list = body; else throw new Error(`Could not find the list of records at “${recordsPath || '(top level)'}” in the response.`); }
    out.push(...list); page++;
    if (firstPageOnly || page >= maxPages || out.length >= MAX_RECORDS) break;
    if (pg.type === 'link') {
      const next = getPath(body, pg.path);
      if (!next) break;
      const base = pg.relativeTo === 'base' ? c.base_url : (pg.relativeTo === 'endpointBase' ? c.base_url : null);
      url = /^https?:\/\//i.test(next) ? next : joinUrl(base || c.base_url, next);
    } else if (pg.type === 'offset') { if (!list.length || list.length < (pg.size || 100)) break; offset += list.length; }
    else if (pg.type === 'page') { const more = pg.hasMorePath ? getPath(body, pg.hasMorePath) : list.length >= (pg.size || 100); if (!more) break; pno++; }
    else break;
  }
  return out;
}

/** One external record → { externalId, updatedAt, changes:{element:value}, create:{...} } using the mapping. */
export function mapRecord(rec, c) {
  const cfg = c.config || {}, preset = PRESETS[c.provider] || PRESETS.generic;
  const idField = cfg.idField || preset.idField || 'id', updField = cfg.updatedField || preset.updatedField;
  const changes = {};
  for (const [path, el] of Object.entries(c.field_mappings || {})) {
    let v = getPath(rec, path);
    if (v === undefined || v === null || v === '') continue;
    if (typeof v === 'object') v = v.name ?? v.value ?? v.label ?? JSON.stringify(v);
    const def = ELEMENTS[el] || {};
    if (def.type === 'date' || el === 'renewal_date') { const d = parseDate(String(v).slice(0, 10), true) || parseDate(v, true); if (!d) continue; v = d.iso; }
    else if (def.type === 'number') { const n = parseMoney(v); if (n === null) continue; v = n; }
    changes[el] = v;
  }
  const ext = getPath(rec, idField);
  return { externalId: ext === undefined || ext === null ? null : String(ext), updatedAt: updField ? getPath(rec, updField) || null : null, changes, rawService: getPath(rec, cfg.serviceField || '') };
}

async function findLinked(connectorId, externalId, changes) {
  if (externalId) { const { rows } = await db.query('SELECT unique_id FROM external_links WHERE connector_id = $1 AND external_id = $2', [connectorId, externalId]); if (rows[0]) return rows[0].unique_id; }
  for (const k of ['reference_id', 'quotation_number', 'invoice_number']) {
    if (changes[k]) { const { rows } = await db.query(`SELECT unique_id FROM renewals WHERE ${k} = $1 AND is_deleted = false LIMIT 2`, [String(changes[k])]); if (rows.length === 1) return rows[0].unique_id; }
  }
  if (changes.client_name && changes.renewal_date) {
    const { rows } = await db.query(`SELECT unique_id, client_name FROM renewals WHERE is_deleted = false AND ABS(renewal_date - $1::date) <= 3 AND lower(client_name) = lower($2) LIMIT 2`, [changes.renewal_date, changes.client_name]);
    if (rows.length === 1) return rows[0].unique_id;
  }
  return null;
}

async function createRenewal(c, m) {
  const cfg = c.config?.create || {};
  const ch = m.changes;
  if (!cfg.enabled) return { skipped: 'not linked to a renewal and creating is switched off' };
  if (!ch.client_name || !ch.renewal_date) return { skipped: 'missing client name or renewal date' };
  const deptId = parseInt(cfg.department_id, 10), catId = parseInt(cfg.category_id, 10);
  if (!deptId || !catId) return { skipped: 'no default department/service configured for new renewals' };
  const { rows: [cat] } = await db.query('SELECT name FROM categories WHERE id = $1 AND department_id = $2 AND is_active', [catId, deptId]);
  if (!cat) return { skipped: 'the default service is not valid' };
  const { rows: [t] } = await db.query('SELECT id_prefix FROM tenants WHERE id = $1', [tid()]);
  const uid = await getNextRenewalId(tid(), t?.id_prefix || 'RMT');
  const days = Math.ceil((Date.parse(ch.renewal_date) - Date.now()) / 864e5);
  const status = days < 0 ? 'Expired' : days <= 30 ? 'Pending Renewal' : 'Active';
  const fin = computeRenewalFinancials({ quantity: ch.quantity, purchase_cost: ch.purchase_cost, sales_cost: ch.sales_cost });
  const flag = (n) => (days < n ? 'Yes' : 'No');
  const { rows: [u] } = await db.query('SELECT id FROM users WHERE is_active AND role = \'super_admin\' LIMIT 1');
  await db.query(`INSERT INTO renewals (unique_id, client_name, service, renewal_date, value, owner, client_email, contact_number, reference_id, quotation_number, invoice_number, status, renewal_confirmation, locked, created_by, plan_period, plan_duration, product, vendor, quantity, purchase_cost, total_purchase_cost, sales_cost, total_sales_cost, profit,
      day_30_sent, day_20_sent, day_15_sent, day_10_sent, day_5_sent, day_3_sent, day_0_sent, sales_15_sent, sales_5_sent, sales_3_sent, department_id, category_id, tenant_id)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'pending',1,$13,$14,1,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35)`,
    [uid, ch.client_name, m.rawService ? String(m.rawService).slice(0, 255) : cat.name, ch.renewal_date, ch.value || 0, ch.owner || c.name, ch.client_email || '', ch.contact_number || '', ch.reference_id || '', ch.quotation_number || '', ch.invoice_number || '', status, u?.id || null, normalizePlanPeriod(ch.plan_period), ch.product || '', ch.vendor || '', fin.quantity, fin.purchase_cost, fin.total_purchase_cost, fin.sales_cost, fin.total_sales_cost, fin.profit,
      flag(30), flag(20), flag(15), flag(10), flag(5), flag(3), flag(0), flag(15), flag(5), flag(3), deptId, catId, tid()]);
  await db.query(`INSERT INTO sync_audit (tenant_id, source, unique_id, element, action, reason) VALUES ($1,$2,$3,'(record)','applied',$4)`, [tid(), c.kind, uid, `Created from ${c.name}`]);
  return { created: uid };
}

/** Applies a batch of mapped records. Shared by the scheduled pull and the signed webhook. */
async function processRecords(c, records, result, { dryRun = false } = {}) {
  for (const rec of records) {
    result.seen++;
    try {
      const m = mapRecord(rec, c);
      if (!m.externalId && !Object.keys(m.changes).length) { result.skipped++; continue; }
      let uid = await findLinked(c.id, m.externalId, m.changes);
      if (!uid) {
        if (dryRun) { result.skipped++; result.preview?.push({ externalId: m.externalId, changes: m.changes, outcome: c.config?.create?.enabled ? 'would create a new renewal' : 'no matching renewal (creating is off)' }); continue; }
        const r = await createRenewal(c, m);
        if (r.skipped) { result.skipped++; if (result.errors.length < 20) result.errors.push(`${m.externalId || '?'}: ${r.skipped}`); continue; }
        uid = r.created; result.created++;
        if (m.externalId) await db.query('INSERT INTO external_links (tenant_id, connector_id, external_id, unique_id) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING', [tid(), c.id, m.externalId, uid]);
        continue;
      }
      if (!dryRun && m.externalId) await db.query('INSERT INTO external_links (tenant_id, connector_id, external_id, unique_id) VALUES ($1,$2,$3,$4) ON CONFLICT (connector_id, external_id) DO UPDATE SET unique_id = EXCLUDED.unique_id', [tid(), c.id, m.externalId, uid]);
      const r = await applyExternal({ source: c.kind, uniqueId: uid, changes: m.changes, externalUpdatedAt: m.updatedAt, dryRun });
      result.updated += r.applied; result.blocked += r.blocked; result.conflicts += r.conflicts;
      if (dryRun) result.preview?.push({ externalId: m.externalId, uniqueId: uid, results: r.results });
    } catch (e) { result.skipped++; if (result.errors.length < 20) result.errors.push(e.message); }
  }
}

const maxUpdated = (records, c) => {
  const f = c.config?.updatedField || (PRESETS[c.provider] || PRESETS.generic).updatedField; if (!f) return null;
  const times = records.map(r => Date.parse(getPath(r, f))).filter(Number.isFinite);
  return times.length ? new Date(Math.max(...times)).toISOString() : null;
};

export async function getConnector(id) { const { rows } = await db.query('SELECT * FROM integration_connectors WHERE id = $1', [id]); return rows[0] || null; }

async function alertAdmins(c, message) {
  const { rows } = await db.query(`SELECT id FROM users WHERE is_active AND role = 'super_admin' LIMIT 5`);
  await notify('integration_failing', { userIds: rows.map(u => u.id), link: '/integrations', vars: { name: c.name, error: message.slice(0, 250) }, dedupeKey: `int:${c.id}` }).catch(() => {});
}

/** Runs one pull (and push, when configured). Never throws for an expected failure; the run row records what happened. */
export async function runConnector(id, trigger = 'manual') {
  const c = await getConnector(id);
  if (!c) throw Object.assign(new Error('Connection not found.'), { status: 404 });
  if (running.has(id)) return { status: 'skipped', message: 'A run is already in progress.' };
  const { rows: [run] } = await db.query(`INSERT INTO integration_runs (tenant_id, connector_id, trigger) VALUES ($1,$2,$3) RETURNING id`, [tid(), id, trigger]);
  const finish = async (status, result, message) => db.query(`UPDATE integration_runs SET status = $2, finished_at = NOW(), seen = $3, created = $4, updated = $5, blocked = $6, conflicts = $7, skipped = $8, errors = $9, message = $10 WHERE id = $1`,
    [run.id, status, result.seen, result.created, result.updated, result.blocked, result.conflicts, result.skipped, JSON.stringify(result.errors), message || null]);
  const result = { seen: 0, created: 0, updated: 0, blocked: 0, conflicts: 0, skipped: 0, errors: [] };
  if (!c.is_enabled) { await finish('skipped', result, 'The connection is switched off.'); return { status: 'skipped', message: 'The connection is switched off.', runId: run.id }; }
  if (c.circuit_open_until && new Date(c.circuit_open_until) > new Date() && trigger !== 'manual') { await finish('skipped', result, 'Paused after repeated failures; will retry automatically.'); return { status: 'skipped', message: 'Circuit open', runId: run.id }; }
  running.add(id); const t0 = Date.now();
  try {
    const records = await fetchRecords(c);
    await processRecords(c, records, result);
    const status = result.errors.length && (result.created + result.updated + result.blocked) === 0 && result.seen > 0 ? 'failed' : result.errors.length ? 'partial' : 'ok';
    await db.query(`UPDATE integration_connectors SET status = 'active', last_error = NULL, error_count = 0, circuit_open_until = NULL, cursor = COALESCE($2, cursor), last_run_at = NOW() WHERE id = $1`, [id, maxUpdated(records, c)]);
    await touchFreshness(c.name.slice(0, 30), { ok: true, recordsIn: result.seen, expectedEveryMinutes: (c.config?.schedule_minutes || 60) });
    let pushed = 0;
    if (c.config?.push?.enabled) { try { pushed = await pushRenewals(c); } catch (e) { result.errors.push(`Push: ${e.message}`); } }
    await finish(status, result, `${records.length} records read in ${Date.now() - t0} ms${pushed ? `, ${pushed} pushed` : ''}.`);
    return { status, runId: run.id, ...result, pushed };
  } catch (e) {
    const count = (c.error_count || 0) + 1;
    const open = count >= CIRCUIT_AFTER ? new Date(Date.now() + CIRCUIT_MINUTES * 60000) : null;
    await db.query(`UPDATE integration_connectors SET status = 'error', last_error = $2, error_count = $3, circuit_open_until = $4, last_run_at = NOW() WHERE id = $1`, [id, String(e.message).slice(0, 500), count, open]);
    await touchFreshness(c.name.slice(0, 30), { ok: false, error: e.message, expectedEveryMinutes: (c.config?.schedule_minutes || 60) }).catch(() => {});
    if (count === ALERT_AFTER) await alertAdmins(c, `${c.name} has failed ${count} times in a row: ${e.message}`);
    result.errors.push(e.message);
    await finish('failed', result, e.message);
    return { status: 'failed', runId: run.id, error: e.message, ...result };
  } finally { running.delete(id); }
}

/** Reads the first page only and shows what would happen — nothing is written. */
export async function testConnector(c) {
  const records = await fetchRecords(c, { firstPageOnly: true });
  const result = { seen: 0, created: 0, updated: 0, blocked: 0, conflicts: 0, skipped: 0, errors: [], preview: [] };
  await processRecords(c, records.slice(0, 10), result, { dryRun: true });
  return { ok: true, recordCount: records.length, sample: records.slice(0, 3), mapped: records.slice(0, 5).map(r => mapRecord(r, c)), preview: result.preview, errors: result.errors };
}

// ── inbound webhook ─────────────────────────────────────────────────────────────
export function signPayload(secret, timestamp, rawBody) { return `sha256=${crypto.createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex')}`; }
export function verifySignature(secret, timestamp, rawBody, provided) {
  if (!secret || !timestamp || !provided) return false;
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;
  const a = Buffer.from(signPayload(secret, timestamp, rawBody)), b = Buffer.from(String(provided));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export async function handleInbound(c, body, eventId) {
  if (eventId) {
    const ins = await db.query('INSERT INTO integration_events (tenant_id, connector_id, event_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING 1', [tid(), c.id, String(eventId).slice(0, 120)]);
    if (!ins.rowCount) return { duplicate: true, seen: 0 };
  }
  const list = Array.isArray(body?.records) ? body.records : body?.data !== undefined ? (Array.isArray(body.data) ? body.data : [body.data]) : [body];
  if (list.length > 500) throw Object.assign(new Error('Too many records in one call (max 500).'), { status: 413 });
  const result = { seen: 0, created: 0, updated: 0, blocked: 0, conflicts: 0, skipped: 0, errors: [] };
  await processRecords(c, list, result);
  await touchFreshness(c.name.slice(0, 30), { ok: !result.errors.length || result.updated + result.created > 0, error: result.errors[0] || null, recordsIn: result.seen, expectedEveryMinutes: 1440 });
  await db.query(`INSERT INTO integration_runs (tenant_id, connector_id, direction, trigger, status, finished_at, seen, created, updated, blocked, conflicts, skipped, errors, message) VALUES ($1,$2,'webhook','webhook',$3,NOW(),$4,$5,$6,$7,$8,$9,$10,'Signed webhook')`,
    [tid(), c.id, result.errors.length ? 'partial' : 'ok', result.seen, result.created, result.updated, result.blocked, result.conflicts, result.skipped, JSON.stringify(result.errors)]);
  return result;
}

// ── outbound push ───────────────────────────────────────────────────────────────
const fill = (tpl, vars) => JSON.parse(JSON.stringify(tpl).replace(/"\{\{(\w+)\}\}"/g, (_, k) => JSON.stringify(vars[k] ?? null)).replace(/\{\{(\w+)\}\}/g, (_, k) => String(vars[k] ?? '').replace(/"/g, '\\"')));
export async function pushRenewals(c) {
  const push = c.config.push || {};
  if (!push.endpoint) throw new Error('Set the push endpoint first.');
  // read the cursor as text: a JS Date would round it to milliseconds and re-send the newest row forever
  const since = (await db.query("SELECT COALESCE(to_char(push_cursor, 'YYYY-MM-DD HH24:MI:SS.US'), '1970-01-01 00:00:00.000000') AS t FROM integration_connectors WHERE id = $1", [c.id])).rows[0].t;
  const { rows } = await db.query(`SELECT r.unique_id, r.client_name, r.service, r.renewal_date, r.value, r.client_email, r.renewal_confirmation, to_char(r.updated_at, 'YYYY-MM-DD HH24:MI:SS.US') AS updated_raw, k.score AS risk_score, k.tier AS risk_tier,
      (SELECT title FROM renewal_actions a WHERE a.renewal_id = r.id AND a.status = 'pending' ORDER BY a.id DESC LIMIT 1) AS next_action_title,
      (SELECT due_date FROM renewal_actions a WHERE a.renewal_id = r.id AND a.status = 'pending' ORDER BY a.id DESC LIMIT 1) AS next_action_due,
      (SELECT owner_name FROM renewal_actions a WHERE a.renewal_id = r.id AND a.status = 'pending' ORDER BY a.id DESC LIMIT 1) AS next_action_owner,
      (SELECT external_id FROM external_links l WHERE l.connector_id = $2 AND l.unique_id = r.unique_id LIMIT 1) AS external_id
    FROM renewals r LEFT JOIN renewal_risk k ON k.renewal_id = r.id WHERE r.is_deleted = false AND r.updated_at > $1::timestamp ORDER BY r.updated_at LIMIT 200`, [since, c.id]);
  const creds = credsOf(c); let pushed = 0, newest = since;
  for (const r of rows) {
    const vars = { ...r, renewal_date: r.renewal_date ? new Date(r.renewal_date).toISOString().slice(0, 10) : null, next_action_due: r.next_action_due ? new Date(r.next_action_due).toISOString().slice(0, 10) : null };
    const body = push.template ? fill(push.template, vars) : vars;
    await safeFetch(joinUrl(c.base_url, push.endpoint), { method: push.method || 'POST', headers: { ...authHeaders(c, creds), 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, { allowPrivate: !!c.config.allow_private });
    pushed++; if (r.updated_raw > newest) newest = r.updated_raw;
  }
  if (pushed) await db.query('UPDATE integration_connectors SET push_cursor = $2::timestamp WHERE id = $1', [c.id, newest]);
  return pushed;
}

// ── scheduler ───────────────────────────────────────────────────────────────────
export async function runDueConnectors() {
  const { rows: tenants } = await db.query(`SELECT DISTINCT t.id, t.slug FROM integration_connectors c JOIN tenants t ON t.id = c.tenant_id WHERE c.is_enabled AND t.status IN ('active','trial','trialing')`);
  for (const t of tenants) {
    try {
      await runWithTenantContext({ tenantId: t.id, tenantSlug: t.slug }, async () => {
        const { rows } = await db.query(`SELECT id, config, last_run_at FROM integration_connectors WHERE is_enabled AND config->>'schedule_minutes' IS NOT NULL`);
        for (const c of rows) {
          const every = Math.max(5, parseInt(c.config.schedule_minutes, 10) || 60);
          if (!c.last_run_at || Date.now() - new Date(c.last_run_at).getTime() >= every * 60000) await runConnector(c.id, 'schedule');
        }
      });
    } catch (e) { console.error(`[integration hub] ${t.slug}: ${e.message}`); }
  }
}

export const newSecret = () => crypto.randomBytes(24).toString('hex');
export const encryptCreds = (obj) => encryptSecret(JSON.stringify(obj));
