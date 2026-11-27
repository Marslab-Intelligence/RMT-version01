import crypto from 'node:crypto';

// Issuance requires the private key held by the offline issuer.
export function issueLicense({
  license_id = crypto.randomUUID(),
  customer_name,
  tenant_id,
  plan = 'enterprise',
  limits = { users: 50, renewals: 10000 },
  features = ['*'],
  valid_from = new Date().toISOString(),
  valid_until,
  grace_days = 14
}, signingKey) {
  if (!customer_name) throw new Error('customer_name is required');
  if (!valid_until) throw new Error('valid_until is required');

  const validUntilDate = new Date(valid_until);
  const graceUntilDate = new Date(validUntilDate.getTime() + grace_days * 24 * 60 * 60 * 1000);

  const payload = {
    license_id,
    customer_name,
    tenant_id: tenant_id || null,
    deployment_mode: 'private',
    plan,
    limits,
    features,
    valid_from: new Date(valid_from).toISOString(),
    valid_until: validUntilDate.toISOString(),
    grace_until: graceUntilDate.toISOString(),
    issued_at: new Date().toISOString()
  };

  const payloadStr = JSON.stringify(payload);
  const payloadB64 = Buffer.from(payloadStr, 'utf8').toString('base64url');

  const key = crypto.createPrivateKey(signingKey);
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('An Ed25519 signing key is required.');
  const signature = crypto.sign(null, Buffer.from(payloadB64), key).toString('base64url');

  return `${payloadB64}.${signature}`;
}
