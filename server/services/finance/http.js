/**
 * http.js — every outbound call to a finance tool goes through here.
 *  - SSRF guard: HTTPS only; loopback, link-local (cloud metadata) and unspecified addresses are always blocked;
 *    private LAN ranges (10/8, 172.16/12, 192.168/16, fc00::/7) only when the integration is marked "on-premise".
 *  - hard timeout, redirect re-validation (max 3), response size cap
 *  - retries with exponential backoff on network errors and 5xx; honours 429 + Retry-After
 * Tests/dev can set FINANCE_ALLOW_LOOPBACK=true (loopback + plain http) — never in production.
 */
import dns from 'dns/promises';
import net from 'net';

const TIMEOUT_MS = 20000;
const MAX_BYTES = 8 * 1024 * 1024;
const MAX_RETRIES = 3;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class FinanceHttpError extends Error {
  constructor(message, { status = null, body = null, retryable = false } = {}) {
    super(message);
    this.name = 'FinanceHttpError';
    this.status = status;
    this.body = body;
    this.retryable = retryable;
  }
}

function ipClass(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    if (a === 127) return 'loopback';
    if (a === 0) return 'unspecified';
    if (a === 169 && b === 254) return 'linklocal';
    if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) return 'private';
    if (a >= 224) return 'reserved';
    return 'public';
  }
  const v = ip.toLowerCase();
  if (v === '::1') return 'loopback';
  if (v === '::') return 'unspecified';
  if (v.startsWith('fe80')) return 'linklocal';
  if (v.startsWith('fc') || v.startsWith('fd')) return 'private';
  if (v.startsWith('::ffff:')) return ipClass(v.slice(7));
  return 'public';
}

/** Throws unless the URL is safe to call. */
export async function assertSafeUrl(rawUrl, { allowPrivate = false } = {}) {
  let url;
  try { url = new URL(rawUrl); } catch { throw new FinanceHttpError('The API address is not a valid URL.'); }
  const devLoopback = process.env.FINANCE_ALLOW_LOOPBACK === 'true';
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && (devLoopback || allowPrivate))) {
    throw new FinanceHttpError('The API address must use https://.');
  }
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addrs = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true }).catch(() => []);
  if (addrs.length === 0) throw new FinanceHttpError(`Could not resolve ${host}.`);
  for (const { address } of addrs) {
    const cls = ipClass(address);
    if (cls === 'public') continue;
    if (cls === 'loopback' && devLoopback) continue;
    if (cls === 'private' && allowPrivate) continue;
    throw new FinanceHttpError(
      cls === 'private'
        ? 'That address is on a private network. Enable "On-premise / private network" for this integration if your finance tool runs inside your LAN.'
        : `Blocked address (${cls}).`
    );
  }
  return url;
}

async function readLimited(res) {
  const reader = res.body?.getReader?.();
  if (!reader) return await res.text();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > MAX_BYTES) { await reader.cancel(); throw new FinanceHttpError('The response was too large.'); }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/**
 * safeFetch(url, { method, headers, body, json }, { allowPrivate, retries })
 * Returns { status, headers, text, json, attempts }. Throws FinanceHttpError for non-2xx after retries.
 */
export async function safeFetch(rawUrl, init = {}, { allowPrivate = false, retries = MAX_RETRIES, okStatuses = null } = {}) {
  let attempt = 0;
  let lastErr;
  while (attempt < retries) {
    attempt += 1;
    try {
      let url = await assertSafeUrl(rawUrl, { allowPrivate });
      let res;
      for (let hop = 0; hop <= 3; hop++) {
        res = await fetch(url, {
          method: init.method || 'GET',
          headers: init.headers,
          body: init.body,
          redirect: 'manual',
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
          url = await assertSafeUrl(new URL(res.headers.get('location'), url).toString(), { allowPrivate });
          continue;
        }
        break;
      }
      const text = await readLimited(res);
      let json = null;
      try { json = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
      const out = { status: res.status, headers: res.headers, text, json, attempts: attempt };

      if (res.status === 429 && attempt < retries) {
        const wait = Math.min(30, parseInt(res.headers.get('retry-after') || '', 10) || 2 ** attempt) * 1000;
        await sleep(wait);
        continue;
      }
      if (res.status >= 500 && attempt < retries) { await sleep(400 * 2 ** (attempt - 1)); continue; }
      const ok = okStatuses ? okStatuses.includes(res.status) : (res.status >= 200 && res.status < 300);
      if (!ok) {
        const detail = (json && (json.message || json.error_description || json.error || json.Message || json.Detail)) || text.slice(0, 200);
        throw new FinanceHttpError(`${res.status} ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`.trim(), { status: res.status, body: json ?? text });
      }
      return out;
    } catch (err) {
      lastErr = err;
      if (err instanceof FinanceHttpError && err.status !== null) throw err;      // a real HTTP answer: do not retry
      if (err instanceof FinanceHttpError && !err.retryable) throw err;           // blocked URL etc.
      if (attempt < retries) { await sleep(400 * 2 ** (attempt - 1)); continue; }
      throw err instanceof FinanceHttpError ? err : new FinanceHttpError(`Network error: ${err.message}`);
    }
  }
  throw lastErr;
}
