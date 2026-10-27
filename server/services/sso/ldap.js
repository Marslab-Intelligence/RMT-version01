import { Client } from 'ldapts';

// RFC 4515 escaping so a username can never change the meaning of the search filter.
export const escapeFilter = (s) => String(s).replace(/[\\*()\0]/g, c => `\\${c.charCodeAt(0).toString(16).padStart(2, '0')}`);

// tlsOptions switches ldapts into secure mode even for a plain ldap:// URL, so it is only ever passed for ldaps://.
const client = (cfg) => new Client({ url: cfg.url, timeout: 10000, connectTimeout: 10000, ...(/^ldaps:/i.test(cfg.url) ? { tlsOptions: { rejectUnauthorized: cfg.tlsRejectUnauthorized !== false } } : {}) });
const attrs = (cfg) => ({ mail: cfg.mailAttr || 'mail', name: cfg.nameAttr || 'cn', id: cfg.idAttr || 'entryUUID', groups: cfg.groupAttr || 'memberOf' });
const first = (v) => (Array.isArray(v) ? v[0] : v);
const toArr = (v) => (v === undefined || v === null ? [] : Array.isArray(v) ? v.map(String) : [String(v)]);

function entryToProfile(entry, cfg) {
  const a = attrs(cfg);
  return { dn: entry.dn, email: String(first(entry[a.mail]) || '').toLowerCase(), name: String(first(entry[a.name]) || ''), subject: String(first(entry[a.id]) || entry.dn), groups: toArr(entry[a.groups]) };
}

/** Service-account search for the person, then a bind AS that person to prove the password. Empty passwords are refused (they would be an anonymous bind). */
export async function authenticate(cfg, secrets, identifier, password) {
  if (!password || !String(password).length) throw Object.assign(new Error('Enter your password.'), { code: 'bad_credentials' });
  const c = client(cfg);
  try {
    if (cfg.bindDN) await c.bind(cfg.bindDN, secrets.bindPassword || '');
    const filter = (cfg.userFilter || '(|(mail={{id}})(uid={{id}})(sAMAccountName={{id}}))').replace(/\{\{id\}\}/g, escapeFilter(identifier));
    const a = attrs(cfg);
    const { searchEntries } = await c.search(cfg.baseDN, { scope: 'sub', filter, attributes: [a.mail, a.name, a.id, a.groups], sizeLimit: 2 });
    if (searchEntries.length !== 1) throw Object.assign(new Error('Invalid username or password.'), { code: 'bad_credentials' });
    const profile = entryToProfile(searchEntries[0], cfg);
    const userClient = client(cfg);
    try { await userClient.bind(profile.dn, password); } catch { throw Object.assign(new Error('Invalid username or password.'), { code: 'bad_credentials' }); } finally { await userClient.unbind().catch(() => {}); }
    return profile;
  } finally { await c.unbind().catch(() => {}); }
}

export async function listUsers(cfg, secrets, limit = 5000) {
  const c = client(cfg);
  try {
    if (cfg.bindDN) await c.bind(cfg.bindDN, secrets.bindPassword || '');
    const a = attrs(cfg);
    const { searchEntries } = await c.search(cfg.baseDN, { scope: 'sub', filter: cfg.syncFilter || `(${a.mail}=*)`, attributes: [a.mail, a.name, a.id, a.groups], sizeLimit: limit });
    return searchEntries.map(e => entryToProfile(e, cfg)).filter(p => p.email);
  } finally { await c.unbind().catch(() => {}); }
}

export async function testConnection(cfg, secrets) {
  const c = client(cfg);
  try { if (cfg.bindDN) await c.bind(cfg.bindDN, secrets.bindPassword || ''); const { searchEntries } = await c.search(cfg.baseDN, { scope: 'sub', filter: cfg.syncFilter || '(objectClass=*)', attributes: ['dn'], sizeLimit: 1 }); return { ok: true, sample: searchEntries.length }; }
  finally { await c.unbind().catch(() => {}); }
}
