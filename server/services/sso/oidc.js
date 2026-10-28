import crypto from 'crypto';
import { createLocalJWKSet, jwtVerify } from 'jose';
import { safeFetch } from '../finance/http.js';

const b64url = (buf) => Buffer.from(buf).toString('base64url');
export const newPkce = () => { const verifier = b64url(crypto.randomBytes(32)); return { verifier, challenge: b64url(crypto.createHash('sha256').update(verifier).digest()) }; };

export async function discover(issuer, { allowPrivate = false } = {}) {
  const url = `${String(issuer).replace(/\/+$/, '')}/.well-known/openid-configuration`;
  const r = await safeFetch(url, { headers: { Accept: 'application/json' } }, { allowPrivate });
  const d = r.json; if (!d || !d.authorization_endpoint || !d.token_endpoint || !d.jwks_uri) throw new Error('That address does not look like an OpenID Connect provider.');
  if (String(d.issuer).replace(/\/+$/, '') !== String(issuer).replace(/\/+$/, '')) throw new Error('The provider reports a different issuer than the one you entered.');
  return d;
}

export function authUrl(meta, cfg, { redirectUri, state, nonce, challenge }) {
  const u = new URL(meta.authorization_endpoint);
  u.search = new URLSearchParams({ response_type: 'code', client_id: cfg.clientId, redirect_uri: redirectUri, scope: cfg.scopes || 'openid email profile', state, nonce, code_challenge: challenge, code_challenge_method: 'S256' }).toString();
  return u.toString();
}

export async function exchangeCode(meta, cfg, secret, { code, redirectUri, verifier }) {
  const body = new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirectUri, code_verifier: verifier });
  const headers = { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' };
  if (cfg.authMethod === 'basic') headers.Authorization = `Basic ${Buffer.from(`${encodeURIComponent(cfg.clientId)}:${encodeURIComponent(secret)}`).toString('base64')}`;
  else { body.set('client_id', cfg.clientId); if (secret) body.set('client_secret', secret); }
  const r = await safeFetch(meta.token_endpoint, { method: 'POST', headers, body: body.toString() }, { allowPrivate: !!cfg.allowPrivate });
  if (!r.json?.id_token) throw new Error('The provider did not return an ID token.');
  return r.json;
}

/** Verifies signature (keys fetched through the SSRF-guarded client), issuer, audience, expiry and nonce. */
export async function verifyIdToken(idToken, meta, cfg, nonce) {
  const jwks = (await safeFetch(meta.jwks_uri, { headers: { Accept: 'application/json' } }, { allowPrivate: !!cfg.allowPrivate })).json;
  const { payload } = await jwtVerify(idToken, createLocalJWKSet(jwks), { issuer: meta.issuer, audience: cfg.clientId, clockTolerance: 60 });
  if (payload.nonce !== nonce) throw new Error('The sign-in response did not match the request (nonce).');
  if (Array.isArray(payload.aud) && payload.aud.length > 1 && payload.azp !== cfg.clientId) throw new Error('The token was issued to a different application.');
  return payload;
}
