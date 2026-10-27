import crypto from 'crypto';
import db from '../../db.js';
import argon2 from 'argon2';

const domainOf = (email) => String(email || '').toLowerCase().split('@')[1] || '';
export class SsoError extends Error { constructor(code, message, status = 403) { super(message); this.code = code; this.status = status; } }

/** Role from the IdP's groups, never above dept_admin: super admins are only ever made inside RMT. */
export function mapRole(provider, groups = []) {
  const map = provider.role_map || {};
  let role = provider.default_role || 'user';
  for (const g of groups) { const r = map[g]; if (r === 'dept_admin') role = 'dept_admin'; else if (r === 'user' && role !== 'dept_admin') role = 'user'; }
  return role;
}

/**
 * Finds or creates the RMT user for a verified identity. Rules:
 *  - the e-mail's domain must be one the provider is registered for (an IdP cannot vouch for foreign domains)
 *  - a subject that was linked to one user can never log in as another (no takeover by e-mail reuse)
 *  - JIT creation only when the provider allows it; deactivated users stay deactivated
 */
export async function resolveUser(provider, { email, name, subject, groups = [] }) {
  email = String(email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw new SsoError('no_email', 'Your identity provider did not send an e-mail address.');
  if (!(provider.domains || []).map(d => d.toLowerCase()).includes(domainOf(email))) throw new SsoError('domain', `The e-mail domain “${domainOf(email)}” is not allowed for this sign-in method.`);
  const sub = String(subject || email).slice(0, 255);
  const { rows: ident } = await db.query('SELECT user_id FROM sso_identities WHERE provider_id = $1 AND subject = $2', [provider.id, sub]);
  let user = null;
  if (ident[0]) {
    const { rows } = await db.query('SELECT * FROM users WHERE id = $1', [ident[0].user_id]);
    user = rows[0];
    if (user && user.email.toLowerCase() !== email) throw new SsoError('identity_mismatch', 'This sign-in is linked to a different account. Ask an administrator for help.');
  }
  if (!user) {
    const { rows } = await db.query('SELECT * FROM users WHERE lower(email) = $1', [email]);
    user = rows[0] || null;
    if (user) {
      const { rows: other } = await db.query('SELECT 1 FROM sso_identities WHERE provider_id = $1 AND user_id = $2 AND subject <> $3', [provider.id, user.id, sub]);
      if (other.length) throw new SsoError('identity_mismatch', 'This account is already linked to a different identity.');
    }
  }
  if (!user) {
    if (!provider.jit) throw new SsoError('no_account', 'You do not have an account yet. Ask an administrator to add you.');
    const role = mapRole(provider, groups);
    const deptId = provider.default_department_id || null;
    if (role !== 'user' && !deptId) throw new SsoError('config', 'Automatic sign-up needs a default department. Ask an administrator.', 500);
    const username = `${email.split('@')[0].replace(/[^a-z0-9._-]/g, '').slice(0, 30)}_${crypto.randomBytes(3).toString('hex')}`;
    const pw = await argon2.hash(crypto.randomBytes(32).toString('hex'));
    const { rows } = await db.query(`INSERT INTO users (username, email, password, full_name, role, department_id, is_active, tenant_id, must_change_password) VALUES ($1,$2,$3,$4,$5,$6,TRUE,$7,FALSE) RETURNING *`,
      [username, email, pw, String(name || email.split('@')[0]).slice(0, 120), role, deptId, provider.tenant_id]);
    user = rows[0];
    await db.query(`INSERT INTO activity_logs (tenant_id, user_id, action, entity_type, details) VALUES ($1,$2,'sso_provisioned','user',$3)`, [provider.tenant_id, user.id, `Account created automatically at first ${provider.type.toUpperCase()} sign-in (${provider.name}).`]).catch(() => {});
  } else if (!user.is_active) throw new SsoError('inactive', 'Your account has been deactivated.');
  else if (user.tenant_id !== provider.tenant_id) throw new SsoError('tenant', 'That account belongs to a different organisation.');
  await db.query(`INSERT INTO sso_identities (tenant_id, provider_id, subject, user_id, last_login_at) VALUES ($1,$2,$3,$4,NOW()) ON CONFLICT (provider_id, subject) DO UPDATE SET last_login_at = NOW()`, [provider.tenant_id, provider.id, sub, user.id]);
  // keep an existing user's role in step with their groups, but only when the admin configured a mapping, and never touch super admins
  if (user.role !== 'super_admin' && Object.keys(provider.role_map || {}).length && groups.length) {
    const r = mapRole(provider, groups);
    if (r !== user.role && ['user', 'dept_admin'].includes(user.role)) { await db.query('UPDATE users SET role = $2 WHERE id = $1', [user.id, r]); user.role = r; }
  }
  return user;
}

export async function makeTicket(user, provider, method) {
  const raw = crypto.randomBytes(32).toString('base64url');
  await db.query(`INSERT INTO sso_tickets (ticket_hash, tenant_id, user_id, provider_id, method, expires_at) VALUES ($1,$2,$3,$4,$5, NOW() + INTERVAL '90 seconds')`, [crypto.createHash('sha256').update(raw).digest('hex'), provider.tenant_id, user.id, provider.id, method]);
  return raw;
}
export async function redeemTicket(raw) {
  const h = crypto.createHash('sha256').update(String(raw)).digest('hex');
  const { rows } = await db.query(`UPDATE sso_tickets SET used = TRUE WHERE ticket_hash = $1 AND used = FALSE AND expires_at > NOW() RETURNING user_id, method, provider_id, tenant_id`, [h]);
  return rows[0] || null;
}
