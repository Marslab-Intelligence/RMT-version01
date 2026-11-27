import { Router } from 'express';
import express from 'express';
import crypto from 'crypto';
import db from '../db.js';
import { authenticateToken, requireRole } from '../middleware/auth.js';
import { runWithTenantContext } from '../context/tenantContext.js';
import { issueSession, issueRefreshToken, setRefreshCookie } from './auth.js';
import { logUserSessionLocation } from '../utils/sessionLocation.js';
import { toPublic, secretsOf, encryptSecrets, providerById, providersForDomain, bypass } from '../services/sso/store.js';
import { resolveUser, makeTicket, redeemTicket, SsoError } from '../services/sso/provision.js';
import { discover, newPkce, authUrl, exchangeCode, verifyIdToken } from '../services/sso/oidc.js';
import { samlFor, profileOf as samlProfileOf } from '../services/sso/saml.js';
import { authenticate as ldapAuth, testConnection as ldapTest, listUsers as ldapList } from '../services/sso/ldap.js';
import { FinanceHttpError } from '../services/finance/http.js';

export const ssoAdminRouter = Router();   // /api/sso  — authenticated, super admin only
export const ssoPublicRouter = Router();  // /api/auth/sso — unauthenticated sign-in flow
const owner = requireRole('super_admin');
const samlBodyParser = express.urlencoded({ extended: false });
const wrap = (fn) => async (req, res) => { try { await fn(req, res); } catch (e) { if (e.status) return res.status(e.status).json({ error: e.message }); if (e.code === '23505') return res.status(409).json({ error: 'A connection with that name already exists.' }); console.error('[sso]', e); res.status(500).json({ error: e instanceof FinanceHttpError ? e.message : 'Something went wrong.' }); } };
const base = () => (process.env.APP_URL || process.env.FRONTEND_URL || 'http://localhost:3001').replace(/\/+$/, '');
const audit = (req, what) => db.query(`INSERT INTO activity_logs (user_id, action, entity_type, entity_id, details, tenant_id) VALUES ($1,'sso_config','settings',$2,$3,$4)`, [req.user.id, what.slice(0, 100), `${req.user.fullName || 'Admin'}: ${what}`, req.user.tenantId]).catch(() => {});

function cleanDomains(list) { return [...new Set((Array.isArray(list) ? list : String(list || '').split(/[,\s]+/)).map(d => String(d).trim().toLowerCase()).filter(d => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d)))]; }
function cleanCommon(body, type) {
  const errors = [];
  const name = String(body.name || '').trim().slice(0, 60); if (!name) errors.push('Give the connection a name.');
  const domains = cleanDomains(body.domains); if (!domains.length) errors.push('Add at least one e-mail domain this applies to (e.g. company.com).');
  const defaultRole = ['user', 'dept_admin'].includes(body.defaultRole) ? body.defaultRole : 'user';
  const roleMap = body.roleMap && typeof body.roleMap === 'object' ? Object.fromEntries(Object.entries(body.roleMap).filter(([, v]) => ['user', 'dept_admin'].includes(v)).slice(0, 50)) : {};
  if (errors.length) throw Object.assign(new Error(errors.join(' ')), { status: 400 });
  return { name, domains, jit: body.jit !== false, defaultRole, defaultDepartmentId: body.defaultDepartmentId ? parseInt(body.defaultDepartmentId, 10) : null, roleMap };
}

// ── admin: list / create / update / delete ───────────────────────────────────
ssoAdminRouter.get('/', authenticateToken, owner, wrap(async (req, res) => { const { rows } = await db.query('SELECT * FROM sso_providers ORDER BY created_at'); res.json(rows.map(toPublic)); }));
ssoAdminRouter.get('/:id', authenticateToken, owner, wrap(async (req, res) => { const p = await providerById(req.params.id); if (!p || p.tenant_id !== req.user.tenantId) return res.status(404).json({ error: 'Not found.' }); res.json(toPublic(p)); }));

ssoAdminRouter.post('/oidc', authenticateToken, owner, wrap(async (req, res) => {
  const common = cleanCommon(req.body, 'oidc');
  const { issuer, clientId, clientSecret, scopes, authMethod, allowPrivate } = req.body || {};
  if (!issuer || !clientId) return res.status(400).json({ error: 'Give the issuer URL and client ID.' });
  const meta = await discover(issuer, { allowPrivate: !!allowPrivate }).catch(e => { throw Object.assign(new Error(`Could not read the provider's configuration: ${e.message}`), { status: 400 }); });
  const { rows: [p] } = await db.query(`INSERT INTO sso_providers (tenant_id, type, name, domains, jit, default_role, default_department_id, role_map, config, secret_enc, created_by) VALUES ($1,'oidc',$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
    [req.user.tenantId, common.name, common.domains, common.jit, common.defaultRole, common.defaultDepartmentId, JSON.stringify(common.roleMap), JSON.stringify({ issuer, clientId, scopes: String(scopes || 'openid email profile'), authMethod: authMethod === 'basic' ? 'basic' : 'post', allowPrivate: !!allowPrivate }), clientSecret ? encryptSecrets({ clientSecret }) : null, req.user.id]);
  await audit(req, `added OIDC connection “${common.name}”`); res.status(201).json(toPublic(p));
}));

ssoAdminRouter.post('/saml', authenticateToken, owner, wrap(async (req, res) => {
  const common = cleanCommon(req.body, 'saml');
  const { entryPoint, idpCert, nameIdFormat, mailAttr, nameAttr, groupAttr, requireSignedResponse } = req.body || {};
  if (!entryPoint || !idpCert) return res.status(400).json({ error: 'Give the IdP sign-in URL and its signing certificate.' });
  if (!/^-----BEGIN CERTIFICATE-----/.test(String(idpCert).trim())) return res.status(400).json({ error: 'The certificate must be PEM text starting with -----BEGIN CERTIFICATE-----.' });
  const { rows: [p] } = await db.query(`INSERT INTO sso_providers (tenant_id, type, name, domains, jit, default_role, default_department_id, role_map, config, created_by) VALUES ($1,'saml',$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
    [req.user.tenantId, common.name, common.domains, common.jit, common.defaultRole, common.defaultDepartmentId, JSON.stringify(common.roleMap), JSON.stringify({ entryPoint, idpCert, nameIdFormat, mailAttr, nameAttr, groupAttr, requireSignedResponse: !!requireSignedResponse }), req.user.id]);
  await audit(req, `added SAML connection “${common.name}”`); res.status(201).json(toPublic(p));
}));

ssoAdminRouter.post('/ldap', authenticateToken, owner, wrap(async (req, res) => {
  const common = cleanCommon(req.body, 'ldap');
  const { url, baseDN, bindDN, bindPassword, userFilter, syncFilter, mailAttr, nameAttr, idAttr, groupAttr, tlsRejectUnauthorized } = req.body || {};
  if (!url || !baseDN) return res.status(400).json({ error: 'Give the server address (ldaps://…) and the base DN.' });
  if (!/^ldaps?:\/\//i.test(url)) return res.status(400).json({ error: 'The address must start with ldap:// or ldaps://.' });
  const { rows: [p] } = await db.query(`INSERT INTO sso_providers (tenant_id, type, name, domains, jit, default_role, default_department_id, role_map, config, secret_enc, created_by) VALUES ($1,'ldap',$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
    [req.user.tenantId, common.name, common.domains, common.jit, common.defaultRole, common.defaultDepartmentId, JSON.stringify(common.roleMap), JSON.stringify({ url, baseDN, bindDN, userFilter, syncFilter, mailAttr, nameAttr, idAttr, groupAttr, tlsRejectUnauthorized: tlsRejectUnauthorized !== false }), bindPassword ? encryptSecrets({ bindPassword }) : null, req.user.id]);
  await audit(req, `added LDAP connection “${common.name}”`); res.status(201).json(toPublic(p));
}));

ssoAdminRouter.put('/:id', authenticateToken, owner, wrap(async (req, res) => {
  const p = await providerById(req.params.id); if (!p || p.tenant_id !== req.user.tenantId) return res.status(404).json({ error: 'Not found.' });
  const common = cleanCommon({ name: req.body.name ?? p.name, domains: req.body.domains ?? p.domains, jit: req.body.jit ?? p.jit, defaultRole: req.body.defaultRole ?? p.default_role, defaultDepartmentId: req.body.defaultDepartmentId ?? p.default_department_id, roleMap: req.body.roleMap ?? p.role_map });
  const cfgIn = req.body.config && typeof req.body.config === 'object' ? req.body.config : {};
  const cfg = { ...p.config, ...cfgIn };
  const secrets = secretsOf(p);
  if (p.type === 'oidc' && req.body.clientSecret) secrets.clientSecret = req.body.clientSecret;
  if (p.type === 'ldap' && req.body.bindPassword) secrets.bindPassword = req.body.bindPassword;
  if (p.type === 'saml' && req.body.idpCert) cfg.idpCert = req.body.idpCert;
  if (p.type === 'oidc' && cfgIn.issuer && cfgIn.issuer !== p.config.issuer) { const meta = await discover(cfgIn.issuer, { allowPrivate: !!cfg.allowPrivate }).catch(e => { throw Object.assign(new Error(`Could not read the provider's configuration: ${e.message}`), { status: 400 }); }); }
  await db.query(`UPDATE sso_providers SET name=$2, domains=$3, jit=$4, default_role=$5, default_department_id=$6, role_map=$7, config=$8, secret_enc=$9, enabled = COALESCE($10, enabled) WHERE id=$1`,
    [p.id, common.name, common.domains, common.jit, common.defaultRole, common.defaultDepartmentId, JSON.stringify(common.roleMap), JSON.stringify(cfg), Object.keys(secrets).length ? encryptSecrets(secrets) : null, typeof req.body.enabled === 'boolean' ? req.body.enabled : null]);
  await audit(req, `edited connection “${common.name}”`);
  res.json(toPublic(await providerById(p.id)));
}));
ssoAdminRouter.delete('/:id', authenticateToken, owner, wrap(async (req, res) => { const p = await providerById(req.params.id); if (!p || p.tenant_id !== req.user.tenantId) return res.status(404).json({ error: 'Not found.' }); await db.query('DELETE FROM sso_providers WHERE id = $1', [p.id]); await audit(req, `removed connection “${p.name}”`); res.json({ ok: true }); }));

ssoAdminRouter.post('/:id/test', authenticateToken, owner, wrap(async (req, res) => {
  const p = await providerById(req.params.id); if (!p || p.tenant_id !== req.user.tenantId) return res.status(404).json({ error: 'Not found.' });
  try {
    if (p.type === 'oidc') { const meta = await discover(p.config.issuer, { allowPrivate: !!p.config.allowPrivate }); await db.query('UPDATE sso_providers SET last_tested_at = NOW(), last_error = NULL WHERE id = $1', [p.id]); return res.json({ ok: true, endpoints: { authorization: meta.authorization_endpoint, token: meta.token_endpoint } }); }
    if (p.type === 'ldap') { const r = await ldapTest(p.config, secretsOf(p)); await db.query('UPDATE sso_providers SET last_tested_at = NOW(), last_error = NULL WHERE id = $1', [p.id]); return res.json({ ok: true, ...r }); }
    if (p.type === 'saml') { samlFor(p, base(), secretsOf(p)); await db.query('UPDATE sso_providers SET last_tested_at = NOW(), last_error = NULL WHERE id = $1', [p.id]); return res.json({ ok: true, acsUrl: `${base()}/api/auth/sso/saml/${p.id}/acs`, entityId: `${base()}/api/auth/sso/saml/${p.id}/metadata` }); }
  } catch (e) { await db.query('UPDATE sso_providers SET last_error = $2 WHERE id = $1', [p.id, String(e.message).slice(0, 500)]); return res.json({ ok: false, error: e.message }); }
}));
ssoAdminRouter.get('/:id/metadata', authenticateToken, owner, wrap(async (req, res) => {
  const p = await providerById(req.params.id); if (!p || p.tenant_id !== req.user.tenantId || p.type !== 'saml') return res.status(404).json({ error: 'Not found.' });
  res.set('Content-Type', 'application/xml'); res.send(samlFor(p, base(), secretsOf(p)).generateServiceProviderMetadata(null));
}));
ssoAdminRouter.post('/:id/ldap-preview', authenticateToken, owner, wrap(async (req, res) => { const p = await providerById(req.params.id); if (!p || p.tenant_id !== req.user.tenantId || p.type !== 'ldap') return res.status(404).json({ error: 'Not found.' }); const users = await ldapList(p.config, secretsOf(p), 20); res.json({ count: users.length, sample: users.slice(0, 10).map(u => ({ email: u.email, name: u.name, groups: u.groups.slice(0, 5) })) }); }));

// ── public: which methods apply to an e-mail, and the sign-in flows ─────────────
ssoPublicRouter.get('/options', wrap(async (req, res) => {
  const email = String(req.query.email || '').trim();
  const domain = email.split('@')[1]; if (!domain) return res.json({ providers: [] });
  res.json({ providers: (await providersForDomain(domain)).map(p => ({ id: p.id, type: p.type, name: p.name })) });
}));

ssoPublicRouter.get('/oidc/:id/start', wrap(async (req, res) => {
  const p = await providerById(req.params.id); if (!p || p.type !== 'oidc' || !p.enabled) return res.status(404).json({ error: 'Sign-in method not found.' });
  const meta = await discover(p.config.issuer, { allowPrivate: !!p.config.allowPrivate });
  const state = crypto.randomBytes(24).toString('base64url'), nonce = crypto.randomBytes(16).toString('base64url'), { verifier, challenge } = newPkce();
  await db.query('INSERT INTO sso_states (state, tenant_id, provider_id, nonce, verifier) VALUES ($1,$2,$3,$4,$5)', [state, p.tenant_id, p.id, nonce, verifier]);
  res.redirect(authUrl(meta, p.config, { redirectUri: `${base()}/api/auth/sso/oidc/${p.id}/callback`, state, nonce, challenge }));
}));
ssoPublicRouter.get('/oidc/:id/callback', wrap(async (req, res) => {
  const { code, state, error, error_description } = req.query;
  const fail = (msg) => res.redirect(`/login?sso_error=${encodeURIComponent(msg)}`);
  if (error) return fail(error_description || error);
  const { rows: [st] } = await db.query('DELETE FROM sso_states WHERE state = $1 AND provider_id = $2 RETURNING *', [state, req.params.id]);
  if (!st || Date.now() - new Date(st.created_at).getTime() > 10 * 60000) return fail('Your sign-in session expired. Please try again.');
  const p = await providerById(req.params.id); if (!p) return fail('Sign-in method not found.');
  try {
    const meta = await discover(p.config.issuer, { allowPrivate: !!p.config.allowPrivate });
    const tok = await exchangeCode(meta, p.config, secretsOf(p).clientSecret, { code, redirectUri: `${base()}/api/auth/sso/oidc/${p.id}/callback`, verifier: st.verifier });
    const claims = await verifyIdToken(tok.id_token, meta, p.config, st.nonce);
    const user = await runWithTenantContext({ tenantId: p.tenant_id }, () => resolveUser(p, { email: claims.email, name: claims.name, subject: claims.sub, groups: claims.groups || claims.roles || [] }));
    const ticket = await runWithTenantContext({ tenantId: p.tenant_id }, () => makeTicket(user, p, 'oidc'));
    res.redirect(`/login?sso_ticket=${ticket}`);
  } catch (e) { console.error('[sso oidc]', e.message); fail(e.message); }
}));

ssoPublicRouter.get('/saml/:id/metadata', wrap(async (req, res) => { const p = await providerById(req.params.id); if (!p || p.type !== 'saml') return res.status(404).send('Not found'); res.set('Content-Type', 'application/xml'); res.send(samlFor(p, base(), secretsOf(p)).generateServiceProviderMetadata(null)); }));
ssoPublicRouter.get('/saml/:id/login', wrap(async (req, res) => {
  const p = await providerById(req.params.id); if (!p || p.type !== 'saml' || !p.enabled) return res.status(404).json({ error: 'Sign-in method not found.' });
  const saml = samlFor(p, base(), secretsOf(p));
  res.redirect(await saml.getAuthorizeUrlAsync('', undefined, {}));
}));
ssoPublicRouter.post('/saml/:id/acs', samlBodyParser, wrap(async (req, res) => {
  const fail = (msg) => res.redirect(`/login?sso_error=${encodeURIComponent(msg)}`);
  const p = await providerById(req.params.id); if (!p) return fail('Sign-in method not found.');
  try {
    const saml = samlFor(p, base(), secretsOf(p));
    const { profile } = await saml.validatePostResponseAsync(req.body);
    const prof = samlProfileOf(profile, p.config);
    if (!prof.email) return fail('The identity provider did not send an e-mail address.');
    const user = await runWithTenantContext({ tenantId: p.tenant_id }, () => resolveUser(p, prof));
    const ticket = await runWithTenantContext({ tenantId: p.tenant_id }, () => makeTicket(user, p, 'saml'));
    res.redirect(`/login?sso_ticket=${ticket}`);
  } catch (e) { console.error('[sso saml]', e.message); fail(e.message.includes('signature') || e.message.includes('certificate') ? 'The identity provider\'s response could not be verified.' : e.message); }
}));

ssoPublicRouter.post('/ldap/login', wrap(async (req, res) => {
  const { providerId, username, password } = req.body || {};
  const p = await providerById(providerId); if (!p || p.type !== 'ldap' || !p.enabled) return res.status(404).json({ error: 'Sign-in method not found.' });
  let profile;
  try { profile = await ldapAuth(p.config, secretsOf(p), username, password); } catch (e) { return res.status(401).json({ error: e.message }); }
  const user = await runWithTenantContext({ tenantId: p.tenant_id }, () => resolveUser(p, profile));
  res.json(await finishLogin(req, res, user));
}));

async function finishLogin(req, res, user) {
  const token = issueSession(user);
  const refreshToken = await issueRefreshToken(user.id, user.tenant_id, req);
  setRefreshCookie(res, refreshToken, req);
  await db.query(`INSERT INTO activity_logs (tenant_id, user_id, action, entity_type, details) VALUES ($1,$2,'login','user',$3)`, [user.tenant_id, user.id, `${user.full_name} signed in via SSO.`]).catch(() => {});
  const sessionLocationLogId = await logUserSessionLocation(user, 'login', req);
  return { token, sessionLocationLogId, mfaVerified: true, requiresMfa: false, mustChangePassword: false, user: { id: user.id, username: user.username, fullName: user.full_name, email: user.email, role: user.role, departmentId: user.department_id, categoryId: user.category_id, avatarColor: user.avatar_color, avatarUrl: user.avatar_url ?? null, mustChangePassword: false } };
}

// Exchanges a short-lived OIDC/SAML ticket for a real session — keeps the identity token out of the browser URL / history.
ssoPublicRouter.post('/ticket', wrap(async (req, res) => {
  const r = await redeemTicket(req.body?.ticket);
  if (!r) return res.status(400).json({ error: 'This sign-in link has expired or was already used. Please sign in again.' });
  const { rows: [user] } = await runWithTenantContext({ tenantId: r.tenant_id }, () => db.query('SELECT * FROM users WHERE id = $1', [r.user_id]));
  if (!user || !user.is_active) return res.status(403).json({ error: 'Your account is not active.' });
  res.json(await runWithTenantContext({ tenantId: r.tenant_id }, () => finishLogin(req, res, user)));
}));

export { finishLogin };
