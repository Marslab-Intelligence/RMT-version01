import crypto from 'crypto';

// Encryption key derived from ENCRYPTION_KEY or JWT_SECRET (must be >= 32 chars)
const SECRET = process.env.ENCRYPTION_KEY || process.env.JWT_SECRET || 'rmt_saas_default_encryption_secret_key_32_chars';
const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const KEY = crypto.createHash('sha256').update(SECRET).digest();

/**
 * Encrypts a plaintext string at rest using AES-256-GCM.
 * Output format: iv:authTag:ciphertext (hex encoded)
 */
export function encryptSecret(plaintext) {
  if (!plaintext) return null;
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, KEY, iv);
  let encrypted = cipher.update(plaintext, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  const authTag = cipher.getAuthTag().toString('hex');
  return `${iv.toString('hex')}:${authTag}:${encrypted}`;
}

/**
 * Decrypts an AES-256-GCM ciphertext.
 */
export function decryptSecret(encryptedPayload) {
  if (!encryptedPayload) return null;
  const parts = encryptedPayload.split(':');
  if (parts.length !== 3) {
    throw new Error('Invalid encrypted payload format');
  }
  const [ivHex, authTagHex, encryptedHex] = parts;
  const iv = Buffer.from(ivHex, 'hex');
  const authTag = Buffer.from(authTagHex, 'hex');
  const decipher = crypto.createDecipheriv(ALGORITHM, KEY, iv);
  decipher.setAuthTag(authTag);
  let decrypted = decipher.update(encryptedHex, 'hex', 'utf8');
  decrypted += decipher.final('utf8');
  return decrypted;
}

/**
 * Computes a SHA-256 hash (hex string).
 */
export function hashSha256(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}
