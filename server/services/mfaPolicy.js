/**
 * mfaPolicy.js — who must use the authenticator app, per tenant.
 * Stored in automation_settings (tenant-scoped key/value):
 *   mfa_required_roles   csv of roles          default: super_admin,dept_admin,ceo
 *   mfa_remember_days    0 = never remember    default: 365 (devices are remembered automatically)
 *   mfa_totp_login       'false' turns off code-only sign-in / password reset   default: on
 *   mfa_grace_until      ISO date; before it, un-enrolled users may still sign in
 * The Master Admin is always required unless MASTER_MFA_REQUIRED=false (emergency switch).
 * The isolated demo app (DEMO_INSTANCE=true) and MFA_ENFORCEMENT=off disable enforcement entirely.
 */
import db from '../db.js';

export const POLICY_ROLES = ['super_admin', 'dept_admin', 'ceo', 'user', 'infra_manager'];
export const DEFAULT_POLICY = { requiredRoles: ['super_admin', 'dept_admin', 'ceo'], rememberDays: 365, graceUntil: null, allowTotpLogin: true };

export const mfaDisabledGlobally = () => process.env.DEMO_INSTANCE === 'true' || process.env.MFA_ENFORCEMENT === 'off';
// "Sign in with the authenticator code only" (no password). Never offered to Master Admins unless MASTER_TOTP_LOGIN=true.
export const totpLoginEnabledGlobally = () => !mfaDisabledGlobally() && process.env.TOTP_LOGIN !== 'off';
export const masterMfaRequired = () => !mfaDisabledGlobally() && process.env.MASTER_MFA_REQUIRED !== 'false';

export async function getMfaPolicy(tenantId) {
  const policy = { ...DEFAULT_POLICY, requiredRoles: [...DEFAULT_POLICY.requiredRoles] };
  if (!tenantId) return policy;
  const { rows } = await db.query(
    `SELECT key, value FROM marslab_schema.automation_settings WHERE tenant_id = $1 AND key IN ('mfa_required_roles','mfa_remember_days','mfa_grace_until','mfa_totp_login')`,
    [tenantId]);
  for (const r of rows) {
    if (r.key === 'mfa_required_roles') policy.requiredRoles = String(r.value || '').split(',').map((s) => s.trim()).filter((s) => POLICY_ROLES.includes(s));
    if (r.key === 'mfa_remember_days') { const n = parseInt(r.value, 10); if (Number.isFinite(n) && n >= 0 && n <= 365) policy.rememberDays = n; }
    if (r.key === 'mfa_grace_until') policy.graceUntil = r.value || null;
    if (r.key === 'mfa_totp_login') policy.allowTotpLogin = r.value !== 'false';
  }
  return policy;
}

export async function saveMfaPolicy(tenantId, { requiredRoles, rememberDays, graceUntil, allowTotpLogin }, userId = null) {
  const roles = (requiredRoles || []).filter((r) => POLICY_ROLES.includes(r));
  // A Super Admin who turns everything off would leave the organisation unprotected: keep super_admin required.
  if (!roles.includes('super_admin')) roles.unshift('super_admin');
  const days = Math.min(365, Math.max(0, Number.isFinite(parseInt(rememberDays, 10)) ? parseInt(rememberDays, 10) : 365));
  const grace = graceUntil && !Number.isNaN(Date.parse(graceUntil)) ? new Date(graceUntil).toISOString() : '';
  for (const [key, value] of [['mfa_required_roles', roles.join(',')], ['mfa_remember_days', String(days)], ['mfa_grace_until', grace], ['mfa_totp_login', allowTotpLogin === false ? 'false' : 'true']]) {
    await db.query(
      `INSERT INTO marslab_schema.automation_settings (tenant_id, key, value, updated_by, updated_at)
       VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP)
       ON CONFLICT (tenant_id, key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = CURRENT_TIMESTAMP`,
      [tenantId, key, value, userId]);
  }
  return getMfaPolicy(tenantId);
}

export const isMfaRequiredFor = (policy, role) => policy.requiredRoles.includes(role);
export const inGrace = (policy) => Boolean(policy.graceUntil && new Date(policy.graceUntil) > new Date());
