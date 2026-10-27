import test from 'node:test';
import assert from 'node:assert/strict';
import { mapRole } from '../server/services/sso/provision.js';
import { escapeFilter } from '../server/services/sso/ldap.js';
import { newPkce } from '../server/services/sso/oidc.js';
import { profileOf } from '../server/services/sso/saml.js';

test('mapRole: never escalates above dept_admin, and group mapping wins over the default', () => {
  const provider = { default_role: 'user', role_map: { Admins: 'dept_admin', Everyone: 'user' } };
  assert.equal(mapRole(provider, []), 'user');
  assert.equal(mapRole(provider, ['Everyone']), 'user');
  assert.equal(mapRole(provider, ['Admins']), 'dept_admin');
  assert.equal(mapRole(provider, ['Everyone', 'Admins']), 'dept_admin');
  assert.equal(mapRole({ default_role: 'dept_admin', role_map: {} }, ['anything']), 'dept_admin');
  // a group mapped to something other than user/dept_admin in config is simply ignored, never grants super_admin
  assert.equal(mapRole({ default_role: 'user', role_map: { X: 'super_admin' } }, ['X']), 'user');
});

test('LDAP filter escaping prevents injection via a crafted username', () => {
  assert.equal(escapeFilter('a*b'), 'a\\2ab');
  assert.equal(escapeFilter('admin)(uid=*'), 'admin\\29\\28uid=\\2a');
  assert.equal(escapeFilter('normal.user@x.com'), 'normal.user@x.com');
});

test('PKCE verifier/challenge pair is well-formed and unique each call', () => {
  const a = newPkce(), b = newPkce();
  assert.ok(a.verifier.length >= 43 && a.challenge.length >= 43);
  assert.notEqual(a.verifier, b.verifier);
  assert.notEqual(a.challenge, a.verifier);
});

test('SAML profile extraction reads email/name/groups from common attribute shapes', () => {
  const p1 = profileOf({ nameID: 'u@x.com', email: 'u@x.com', displayName: 'User X', groups: ['Admins'] });
  assert.deepEqual(p1, { email: 'u@x.com', name: 'User X', subject: 'u@x.com', groups: ['Admins'] });
  const p2 = profileOf({ nameID: 'abc123', attributes: { mail: 'u2@x.com', cn: 'User Two' } });
  assert.equal(p2.email, 'u2@x.com'); assert.equal(p2.name, 'User Two'); assert.equal(p2.subject, 'abc123');
  const p3 = profileOf({ nameID: 'fallback@x.com' });
  assert.equal(p3.email, 'fallback@x.com');   // falls back to an email-shaped NameID
  const p4 = profileOf({ nameID: 'u3@x.com', 'http://schemas.microsoft.com/ws/2008/06/identity/claims/groups': ['G1', 'G2'] });
  assert.deepEqual(p4.groups, ['G1', 'G2']);
});
