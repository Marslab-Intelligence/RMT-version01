import { Router } from 'express';
import db from '../db.js';
import { authenticateToken, requireRole } from '../middleware/auth.js';
import { runWithTenantContext } from '../context/tenantContext.js';
import { PRESETS, ELEMENT_OPTIONS } from '../services/integrations/presets.js';
import { getConnector, toPublic, credsOf, encryptCreds, newSecret, runConnector, testConnector, handleInbound, verifySignature } from '../services/integrations/hub.js';
import { getFreshness } from '../services/domain/sor.js';

export const hubRouter = Router();       // authenticated management API
export const inboundRouter = Router();   // public, signature-verified webhook receiver
const owner = requireRole('super_admin');
const admins = requireRole('super_admin', 'dept_admin');
const wrap = (fn) => async (req, res) => { try { await fn(req, res); } catch (e) { if (e.status) return res.status(e.status).json({ error: e.message }); if (e.code === '23505') return res.status(409).json({ error: 'A connection with that name already exists.' }); console.error('[hub]', e); res.status(500).json({ error: 'Something went wrong.' }); } };
const audit = (req, what) => db.query(`INSERT INTO activity_logs (user_id, action, entity_type, entity_id, details, tenant_id) VALUES ($1,'integration_config','settings',$2,$3,$4)`, [req.user.id, what.slice(0, 100), `${req.user.fullName || 'Admin'}: ${what}`, req.user.tenantId]).catch(() => {});

function clean(body, existing = null) {
  const errors = [];
  const kind = body.kind ?? existing?.kind; const provider = body.provider ?? existing?.provider ?? 'generic';
  if (!['erp', 'crm', 'contract', 'custom'].includes(kind)) errors.push('Choose what kind of system this is.');
  if (!PRESETS[provider]) errors.push('Unknown provider.');
  const name = String(body.name ?? existing?.name ?? '').trim().slice(0, 60);
  if (!name) errors.push('Give the connection a name.');
  const base = String(body.baseUrl ?? existing?.base_url ?? '').trim();
  if (base && !/^https?:\/\/[^\s]+$/i.test(base)) errors.push('The address must start with https://');
  const auth = body.authType ?? existing?.auth_type ?? 'none';
  if (!['none', 'api_key', 'bearer', 'basic'].includes(auth)) errors.push('Unknown sign-in method.');
  const maps = body.fieldMappings ?? existing?.field_mappings ?? {};
  for (const [k, v] of Object.entries(maps)) if (!ELEMENT_OPTIONS.includes(v)) errors.push(`“${k}” is mapped to an unknown RMT field.`);
  const cfgIn = body.config ?? {}; const cfg = { ...(existing?.config || {}) };
  for (const k of ['endpoint', 'recordsPath', 'idField', 'updatedField', 'updatedSinceParam', 'serviceField', 'apiKeyHeader']) if (cfgIn[k] !== undefined) cfg[k] = cfgIn[k] === '' ? undefined : String(cfgIn[k]).slice(0, 200);
  if (cfgIn.schedule_minutes !== undefined) { const n = parseInt(cfgIn.schedule_minutes, 10); if (cfgIn.schedule_minutes === null || cfgIn.schedule_minutes === '') delete cfg.schedule_minutes; else if (!(n >= 5 && n <= 10080)) errors.push('The schedule must be between 5 minutes and 7 days.'); else cfg.schedule_minutes = n; }
  if (cfgIn.allow_private !== undefined) cfg.allow_private = !!cfgIn.allow_private;
  if (cfgIn.pagination) { const p = cfgIn.pagination; if (!['none', 'link', 'offset', 'page'].includes(p.type)) errors.push('Unknown paging style.'); else cfg.pagination = { type: p.type, path: p.path, param: p.param, size: Math.min(1000, parseInt(p.size, 10) || 100), sizeParam: p.sizeParam, hasMorePath: p.hasMorePath, relativeTo: p.relativeTo }; }
  if (cfgIn.create) cfg.create = { enabled: !!cfgIn.create.enabled, department_id: cfgIn.create.department_id ? parseInt(cfgIn.create.department_id, 10) : null, category_id: cfgIn.create.category_id ? parseInt(cfgIn.create.category_id, 10) : null };
  if (cfgIn.push) cfg.push = { enabled: !!cfgIn.push.enabled, endpoint: String(cfgIn.push.endpoint || '').slice(0, 300), method: ['POST', 'PUT', 'PATCH'].includes(cfgIn.push.method) ? cfgIn.push.method : 'POST', template: cfgIn.push.template && typeof cfgIn.push.template === 'object' ? cfgIn.push.template : undefined };
  if (cfgIn.extra_headers && typeof cfgIn.extra_headers === 'object') cfg.extra_headers = Object.fromEntries(Object.entries(cfgIn.extra_headers).filter(([k]) => /^[A-Za-z0-9-]{1,40}$/.test(k) && !/^(host|content-length|authorization)$/i.test(k)).map(([k, v]) => [k, String(v).slice(0, 200)]).slice(0, 10));
  if (errors.length) throw Object.assign(new Error(errors.join(' ')), { status: 400 });
  return { kind, provider, name, base, auth, maps, cfg };
}

hubRouter.get('/providers', authenticateToken, admins, (req, res) => res.json({ providers: Object.fromEntries(Object.entries(PRESETS).map(([k, v]) => [k, { label: v.label, kind: v.kind, baseUrlHint: v.baseUrlHint, auth: v.auth, endpoint: v.endpoint, recordsPath: v.recordsPath, pagination: v.pagination, idField: v.idField, updatedField: v.updatedField, updatedSinceParam: v.updatedSinceParam, mappings: v.mappings, note: v.note || null }])), elements: ELEMENT_OPTIONS }));
hubRouter.get('/', authenticateToken, admins, wrap(async (req, res) => { const { rows } = await db.query('SELECT * FROM integration_connectors ORDER BY created_at'); res.json(rows.map(toPublic)); }));
hubRouter.get('/health', authenticateToken, admins, wrap(async (req, res) => {
  const [conn, runs, fresh] = await Promise.all([db.query('SELECT id, name, kind, status, last_error, error_count, circuit_open_until, last_run_at, is_enabled FROM integration_connectors ORDER BY name'), db.query(`SELECT status, COUNT(*)::int n FROM integration_runs WHERE started_at > NOW() - INTERVAL '24 hours' GROUP BY status`), getFreshness()]);
  res.json({ connectors: conn.rows, runs24h: Object.fromEntries(runs.rows.map(r => [r.status, r.n])), freshness: fresh });
}));

hubRouter.post('/', authenticateToken, owner, wrap(async (req, res) => {
  const b = clean(req.body || {});
  const preset = PRESETS[b.provider];
  const maps = Object.keys(b.maps).length ? b.maps : (req.body?.useDefaults === false ? {} : preset.mappings);
  const creds = {}; for (const k of ['api_key', 'token', 'username', 'password']) if (req.body?.credentials?.[k]) creds[k] = String(req.body.credentials[k]).slice(0, 2000);
  const { rows: [r] } = await db.query(`INSERT INTO integration_connectors (tenant_id, kind, provider, name, base_url, auth_type, credentials_enc, config, field_mappings, inbound_secret, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
    [req.user.tenantId, b.kind, b.provider, b.name, b.base || null, b.auth, Object.keys(creds).length ? encryptCreds(creds) : null, JSON.stringify(b.cfg), JSON.stringify(maps), newSecret(), req.user.id]);
  await audit(req, `added connection “${b.name}” (${b.provider})`);
  res.status(201).json({ ...toPublic(r), inboundSecret: r.inbound_secret });   // the secret is shown once, now
}));
hubRouter.put('/:id', authenticateToken, owner, wrap(async (req, res) => {
  const ex = await getConnector(req.params.id); if (!ex) return res.status(404).json({ error: 'Connection not found.' });
  const b = clean(req.body || {}, ex);
  const creds = credsOf(ex); for (const k of ['api_key', 'token', 'username', 'password']) if (req.body?.credentials?.[k]) creds[k] = String(req.body.credentials[k]).slice(0, 2000);
  await db.query(`UPDATE integration_connectors SET kind=$2, provider=$3, name=$4, base_url=$5, auth_type=$6, credentials_enc=$7, config=$8, field_mappings=$9, is_enabled=COALESCE($10,is_enabled), status = CASE WHEN $10 = false THEN 'paused' WHEN status = 'paused' THEN 'new' ELSE status END, error_count = CASE WHEN $11 THEN 0 ELSE error_count END, circuit_open_until = CASE WHEN $11 THEN NULL ELSE circuit_open_until END WHERE id=$1`,
    [ex.id, b.kind, b.provider, b.name, b.base || null, b.auth, Object.keys(creds).length ? encryptCreds(creds) : null, JSON.stringify(b.cfg), JSON.stringify(b.maps), typeof req.body?.isEnabled === 'boolean' ? req.body.isEnabled : null, req.body?.resetErrors === true]);
  await audit(req, `edited connection “${b.name}”`);
  res.json(toPublic(await getConnector(ex.id)));
}));
hubRouter.delete('/:id', authenticateToken, owner, wrap(async (req, res) => { const ex = await getConnector(req.params.id); if (!ex) return res.status(404).json({ error: 'Connection not found.' }); await db.query('DELETE FROM integration_connectors WHERE id = $1', [ex.id]); await audit(req, `removed connection “${ex.name}”`); res.json({ ok: true }); }));
hubRouter.post('/:id/rotate-secret', authenticateToken, owner, wrap(async (req, res) => { const s = newSecret(); const r = await db.query('UPDATE integration_connectors SET inbound_secret = $2 WHERE id = $1 RETURNING id', [req.params.id, s]); if (!r.rowCount) return res.status(404).json({ error: 'Connection not found.' }); await audit(req, 'rotated a webhook secret'); res.json({ inboundSecret: s }); }));
hubRouter.post('/:id/test', authenticateToken, owner, wrap(async (req, res) => {
  const c = await getConnector(req.params.id); if (!c) return res.status(404).json({ error: 'Connection not found.' });
  try { res.json(await testConnector(c)); } catch (e) { res.status(200).json({ ok: false, error: e.message }); }
}));
hubRouter.post('/:id/sync', authenticateToken, owner, wrap(async (req, res) => { const c = await getConnector(req.params.id); if (!c) return res.status(404).json({ error: 'Connection not found.' }); res.json(await runConnector(c.id, 'manual')); }));
hubRouter.get('/:id/runs', authenticateToken, admins, wrap(async (req, res) => { const { rows } = await db.query('SELECT * FROM integration_runs WHERE connector_id = $1 ORDER BY id DESC LIMIT 50', [req.params.id]); res.json(rows); }));

// ── public inbound webhook: POST /api/integrations/inbound/:connectorId ─────────────
inboundRouter.post('/:id', async (req, res) => {
  try {
    if (!/^[0-9a-f-]{36}$/i.test(req.params.id)) return res.status(404).json({ error: 'Unknown connection.' });
    // find the connector across tenants, then do the work inside that tenant's context
    const found = await runWithTenantContext({ bypassRls: true }, async () => (await db.query('SELECT id, tenant_id, inbound_secret, is_enabled FROM integration_connectors WHERE id = $1', [req.params.id])).rows[0]);
    if (!found) return res.status(404).json({ error: 'Unknown connection.' });
    const raw = req.rawBody ? req.rawBody.toString('utf8') : JSON.stringify(req.body || {});
    if (!verifySignature(found.inbound_secret, req.headers['x-rmt-timestamp'], raw, req.headers['x-rmt-signature'])) return res.status(401).json({ error: 'Invalid or expired signature.' });
    if (!found.is_enabled) return res.status(423).json({ error: 'This connection is switched off.' });
    const out = await runWithTenantContext({ tenantId: found.tenant_id }, async () => handleInbound(await getConnector(found.id), req.body, req.headers['x-rmt-event-id'] || req.body?.event_id));
    res.json(out);
  } catch (e) { if (e.status) return res.status(e.status).json({ error: e.message }); console.error('[hub inbound]', e); res.status(500).json({ error: 'Could not process the event.' }); }
});
