import { encryptSecret, decryptSecret, hashSha256 } from './crypto.js';

export const encryptCredential = encryptSecret;
export const decryptCredential = decryptSecret;
export { encryptSecret, decryptSecret, hashSha256 };
