/** store.js — finance_integrations CRUD. Secrets are AES-256-GCM encrypted JSON and are never returned. */
import db from '../../db.js';
import { encryptSecret, decryptSecret } from '../../utils/crypto.js';
import { PROVIDERS, fieldsFor } from './registry.js';

const mask = (v) => (v ? `••••${String(v).slice(-4)}` : '');

function decryptCreds(row) {
  if (!row?.credentials_enc) return {};
  try { return JSON.parse(decryptSecret(row.credentials_enc)); } catch { return {}; }
}

/** Safe shape for the browser: no secrets, only "is it set" hints. */
export function toPublic(row) {
  const creds = decryptCreds(row);
  const credFields = fieldsFor(row.provider, row.auth_type).filter((x) => x.where === 'cred');
  return {
    id: row.id, provider: row.provider, providerLabel: PROVIDERS[row.provider]?.label || row.provider, name: row.name,
    authType: row.auth_type, baseUrl: row.base_url, orgId: row.org_id, config: row.config || {},
    isEnabled: row.is_enabled, status: row.status, lastSyncAt: row.last_sync_at, lastError: row.last_error, errorCount: row.error_count,
    credentials: Object.fromEntries(credFields.map((x) => [x.key, { set: Boolean(creds[x.key]), hint: x.type === 'password' ? mask(creds[x.key]) : (creds[x.key] || '') }])),
    createdAt: row.created_at,
  };
}

export async function listIntegrations(tenantId) {
  const { rows } = await db.query('SELECT * FROM marslab_schema.finance_integrations WHERE tenant_id = $1 ORDER BY created_at', [tenantId]);
  return rows;
}

export async function getIntegration(tenantId, id) {
  const { rows } = await db.query('SELECT * FROM marslab_schema.finance_integrations WHERE tenant_id = $1 AND id = $2', [tenantId, id]);
  return rows[0] || null;
}

export function credsOf(row) { return decryptCreds(row); }

/** Splits a form payload into column / config / credential parts using the provider's field list. */
function splitPayload(provider, authType, body, existing = null) {
  const fields = fieldsFor(provider, authType);
  const out = { base_url: existing?.base_url ?? null, org_id: existing?.org_id ?? null, config: { ...(existing?.config || {}) }, creds: existing ? decryptCreds(existing) : {} };
  for (const fd of fields) {
    const v = body[fd.key];
    if (v === undefined) continue;
    if (fd.where === 'column') out[fd.key] = String(v).trim() || null;
    else if (fd.where === 'config') out.config[fd.key] = v;
    else if (String(v).trim() !== '') out.creds[fd.key] = String(v).trim();   // blank secret = keep the stored one
  }
  // Advanced Custom REST settings are plain config
  for (const k of ['endpoints', 'quotationMap', 'invoiceMap', 'pushBody', 'extra_headers']) if (body[k] !== undefined) out.config[k] = body[k];
  for (const k of ['allow_private', 'push_quotations', 'pull_quotations', 'pull_invoices']) if (body[k] !== undefined) out.config[k] = Boolean(body[k]);
  return { ...out, fields };
}

export function missingFields(provider, authType, parts) {
  return parts.fields.filter((fd) => fd.required && !(fd.where === 'column' ? parts[fd.key] : fd.where === 'config' ? parts.config[fd.key] : parts.creds[fd.key])).map((fd) => fd.label);
}

export async function createIntegration(tenantId, body) {
  const provider = body.provider;
  if (!PROVIDERS[provider]) throw Object.assign(new Error('Choose a supported application.'), { status: 400 });
  const authType = provider === 'custom_rest' ? (body.authType || 'bearer') : PROVIDERS[provider].authType;
  if (provider === 'custom_rest' && !PROVIDERS.custom_rest.authTypes.includes(authType)) throw Object.assign(new Error('Unknown authentication method.'), { status: 400 });
  const name = String(body.name || PROVIDERS[provider].label).trim().slice(0, 120);
  const parts = splitPayload(provider, authType, body);
  const missing = missingFields(provider, authType, parts);
  if (missing.length) throw Object.assign(new Error(`Please fill in: ${missing.join(', ')}.`), { status: 400 });
  const { rows } = await db.query(
    `INSERT INTO marslab_schema.finance_integrations (tenant_id, provider, name, auth_type, base_url, org_id, config, credentials_enc, is_enabled, status)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,TRUE,'idle') RETURNING *`,
    [tenantId, provider, name, authType, parts.base_url, parts.org_id, JSON.stringify({ push_quotations: true, pull_quotations: true, pull_invoices: true, ...parts.config }), encryptSecret(JSON.stringify(parts.creds))]
  );
  return rows[0];
}

export async function updateIntegration(tenantId, id, body) {
  const existing = await getIntegration(tenantId, id);
  if (!existing) return null;
  const authType = existing.provider === 'custom_rest' && body.authType ? body.authType : existing.auth_type;
  const parts = splitPayload(existing.provider, authType, body, existing);
  const missing = missingFields(existing.provider, authType, parts);
  if (missing.length) throw Object.assign(new Error(`Please fill in: ${missing.join(', ')}.`), { status: 400 });
  const { rows } = await db.query(
    `UPDATE marslab_schema.finance_integrations
        SET name = $3, auth_type = $4, base_url = $5, org_id = $6, config = $7, credentials_enc = $8,
            is_enabled = COALESCE($9, is_enabled), status = CASE WHEN $9 = FALSE THEN 'idle' ELSE status END, updated_at = CURRENT_TIMESTAMP
      WHERE tenant_id = $1 AND id = $2 RETURNING *`,
    [tenantId, id, String(body.name || existing.name).trim().slice(0, 120), authType, parts.base_url, parts.org_id, JSON.stringify(parts.config),
      encryptSecret(JSON.stringify(parts.creds)), body.isEnabled === undefined ? null : Boolean(body.isEnabled)]
  );
  return rows[0];
}

export async function saveCredsPatch(tenantId, id, patch) {
  const row = await getIntegration(tenantId, id);
  if (!row) return;
  const creds = { ...decryptCreds(row), ...patch };
  await db.query('UPDATE marslab_schema.finance_integrations SET credentials_enc = $3, updated_at = CURRENT_TIMESTAMP WHERE tenant_id = $1 AND id = $2', [tenantId, id, encryptSecret(JSON.stringify(creds))]);
}

export async function deleteIntegration(tenantId, id) {
  const { rowCount } = await db.query('DELETE FROM marslab_schema.finance_integrations WHERE tenant_id = $1 AND id = $2', [tenantId, id]);
  return rowCount > 0;
}
