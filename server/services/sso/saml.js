import { SAML } from '@node-saml/node-saml';

export const spEntityId = (base, p) => p.config?.spEntityId || `${base}/api/auth/sso/saml/${p.id}/metadata`;
export const acsUrl = (base, p) => `${base}/api/auth/sso/saml/${p.id}/acs`;

export function samlFor(p, base, secrets = {}) {
  const c = p.config || {};
  if (!c.entryPoint || !c.idpCert) throw new Error('The SAML connection needs the IdP sign-in URL and signing certificate.');
  return new SAML({
    entryPoint: c.entryPoint, issuer: spEntityId(base, p), callbackUrl: acsUrl(base, p), idpCert: c.idpCert, audience: spEntityId(base, p),
    wantAssertionsSigned: true, wantAuthnResponseSigned: c.requireSignedResponse === true, signatureAlgorithm: 'sha256', digestAlgorithm: 'sha256',
    identifierFormat: c.nameIdFormat || 'urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress', acceptedClockSkewMs: 60000, disableRequestedAuthnContext: true,
    ...(secrets.spPrivateKey ? { privateKey: secrets.spPrivateKey, decryptionPvk: secrets.spPrivateKey } : {}),
  });
}

const pick = (profile, names) => { for (const n of names) { const v = profile[n] ?? profile.attributes?.[n]; if (v) return Array.isArray(v) ? v[0] : v; } return null; };
export function profileOf(profile, cfg = {}) {
  const mailAttr = cfg.mailAttr ? [cfg.mailAttr] : [];
  const email = pick(profile, [...mailAttr, 'email', 'mail', 'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress', 'urn:oid:0.9.2342.19200300.100.1.3']) || (/@/.test(profile.nameID || '') ? profile.nameID : null);
  const name = pick(profile, [...(cfg.nameAttr ? [cfg.nameAttr] : []), 'displayName', 'name', 'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/name', 'cn']);
  const groupsRaw = profile[cfg.groupAttr || 'groups'] ?? profile.attributes?.[cfg.groupAttr || 'groups'] ?? profile['http://schemas.microsoft.com/ws/2008/06/identity/claims/groups'];
  return { email, name, subject: profile.nameID, groups: groupsRaw ? (Array.isArray(groupsRaw) ? groupsRaw.map(String) : [String(groupsRaw)]) : [] };
}
