// Pure helpers for the authenticator-app flow (no database access, so they are unit-testable).
import crypto from 'crypto';
import { hashSha256 } from './crypto.js';

export const BACKUP_CODE_COUNT = 10;

export const normalizeCode = (c) => String(c || '').trim().replace(/[\s-]/g, '');
export const isTotpShape = (c) => /^\d{6}$/.test(c);
export const isBackupShape = (c) => /^[0-9A-Fa-f]{8}$/.test(c);

/** 10 single-use backup codes: plain (shown once) and SHA-256 hashed (stored). */
export function generateBackupCodes(count = BACKUP_CODE_COUNT) {
  const plain = [];
  for (let i = 0; i < count; i++) plain.push(crypto.randomBytes(4).toString('hex').toUpperCase());
  return { plain, hashed: plain.map((c) => hashSha256(c)) };
}

/** "ABCDEFGH…" -> "ABCD EFGH …" for manual entry in an authenticator app. */
export const formatManualKey = (secret) => String(secret).replace(/(.{4})/g, '$1 ').trim();
