import argon2 from 'argon2';
import bcrypt from 'bcryptjs';

// Top common passwords blocked offline (Section 5.1 & D-09)
const COMMON_PASSWORDS = new Set([
  '123456789012', 'password1234', 'qwertyuiop12', 'administrator', 'admin1234567',
  'welcome12345', 'changeme1234', 'supersecret1', 'iloveyou1234', 'trustnoone12',
  'monkey123456', 'dragon123456', 'master123456', 'access123456', 'shadow123456',
  'football1234', 'baseball1234', 'sunshine1234', 'princess1234', 'starwars1234',
  'letmein12345', 'passw0rd1234', 'default12345', 'company12345', 'companypass1',
  'marslab12345', 'renewals1234', 'sidcorptech1', 'password12345', 'adminadmin12',
  '1234567890123', 'qwertyuiopas', 'zaq12wsxcde3', '1q2w3e4r5t6y', 'password2026',
  'welcome20261', 'winter202612', 'spring202612', 'summer202612', 'autumn202612'
]);

/**
 * Validates a candidate password according to Section 5.1 & D-09:
 * - Minimum 12 characters
 * - Not in common passwords blacklist
 * - Does not contain username, email prefix, or company name (case-insensitive)
 */
export function validatePasswordStrength(password, metadata = {}) {
  if (!password || typeof password !== 'string') {
    return { valid: false, error: 'Password is required.' };
  }

  if (password.length < 12) {
    return { valid: false, error: 'Password must be at least 12 characters long.' };
  }

  const normalized = password.toLowerCase();

  // Check offline dictionary
  if (COMMON_PASSWORDS.has(normalized)) {
    return { valid: false, error: 'Password is too common or easily guessable. Choose a stronger password.' };
  }

  const { username, email, companyName, fullName } = metadata;

  // Disallow username as substring (if >= 4 chars)
  if (username && username.length >= 4 && normalized.includes(username.toLowerCase())) {
    return { valid: false, error: 'Password cannot contain your username.' };
  }

  // Disallow email username part (if >= 4 chars)
  if (email) {
    const emailPrefix = email.split('@')[0]?.toLowerCase();
    if (emailPrefix && emailPrefix.length >= 4 && normalized.includes(emailPrefix)) {
      return { valid: false, error: 'Password cannot contain your email name.' };
    }
  }

  // Disallow company name as substring (if >= 4 chars)
  if (companyName && companyName.length >= 4 && normalized.includes(companyName.toLowerCase())) {
    return { valid: false, error: 'Password cannot contain your company name.' };
  }

  return { valid: true };
}

/**
 * Hashes a password using Argon2id (>= 19 MB memory, >= 2 iterations).
 */
export async function hashPassword(plainPassword) {
  return await argon2.hash(plainPassword, {
    type: argon2.argon2id,
    memoryCost: 19456, // 19 MB (Section 5.1)
    timeCost: 2,       // 2 iterations
    parallelism: 1,
  });
}

/**
 * Verifies a password against a stored hash.
 * Supports legacy bcrypt hashes ($2a$, $2b$) and identifies if an upgrade to Argon2id is required.
 *
 * @returns {Promise<{ valid: boolean, needsUpgrade: boolean }>}
 */
export async function verifyPassword(storedHash, candidatePassword) {
  if (!storedHash || !candidatePassword) {
    return { valid: false, needsUpgrade: false };
  }

  // Check if legacy bcrypt hash
  if (storedHash.startsWith('$2a$') || storedHash.startsWith('$2b$') || storedHash.startsWith('$2y$')) {
    const valid = await bcrypt.compare(candidatePassword, storedHash);
    return { valid, needsUpgrade: valid }; // Needs upgrade to Argon2id if valid
  }

  // Otherwise verify with Argon2id
  try {
    const valid = await argon2.verify(storedHash, candidatePassword);
    return { valid, needsUpgrade: false };
  } catch (err) {
    return { valid: false, needsUpgrade: false };
  }
}
