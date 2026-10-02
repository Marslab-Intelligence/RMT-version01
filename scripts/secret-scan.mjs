#!/usr/bin/env node
/**
 * Lightweight Secret Scanner for RMT repository.
 * Scans tracked code for accidental API keys, private keys, or exposed credentials.
 */

import fs from 'fs';
import path from 'path';

const IGNORED_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  'coverage',
  '.gemini',
]);

const IGNORED_FILES = new Set([
  '.env',
  'package-lock.json',
  'QA_Report.pdf',
]);

const SECRET_PATTERNS = [
  { name: 'Private Key', regex: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
  { name: 'AWS Access Key ID', regex: /\b(AKIA[0-9A-Z]{16})\b/ },
  { name: 'Generic API Key / Secret Token', regex: /(?:api[_-]?key|secret[_-]?key|auth[_-]?token)\s*[:=]\s*['"`]([a-zA-Z0-9_\-]{32,})['"`]/i },
];

// Exceptions that are verified harmless (test constants, dummy tokens in tests, examples)
const ALLOWED_LITERALS = [
  'your_jwt_secret_at_least_32_chars_long',
  'your_refresh_secret_at_least_32_chars_long',
  'replace_with_at_least_32_random_characters',
  'replace_with_strong_database_password',
  'test-jwt-secret-for-signing-token-min32chars',
  'test-secret-at-least-32-chars-long-security',
];

function scanDirectory(dir, findings) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });

  for (const entry of entries) {
    if (IGNORED_DIRS.has(entry.name)) continue;

    const fullPath = path.join(dir, entry.name);

    if (entry.isDirectory()) {
      scanDirectory(fullPath, findings);
    } else if (entry.isFile()) {
      if (IGNORED_FILES.has(entry.name)) continue;
      // Only scan code / config files
      if (!/\.(jsx?|tsx?|json|ya?ml|sql|sh|env\.example|md)$/.test(entry.name)) continue;

      const content = fs.readFileSync(fullPath, 'utf8');
      const lines = content.split('\n');

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (line.includes('secret-scan:ignore')) continue;

        for (const pattern of SECRET_PATTERNS) {
          const match = pattern.regex.exec(line);
          if (match) {
            const matchedValue = match[1] || match[0];
            const isAllowed = ALLOWED_LITERALS.some(literal => line.includes(literal));
            if (!isAllowed) {
              findings.push({
                file: fullPath,
                line: i + 1,
                rule: pattern.name,
                snippet: line.trim().slice(0, 100),
              });
            }
          }
        }
      }
    }
  }
}

const findings = [];
const rootDir = process.cwd();
console.log(`🔍 Scanning repository for accidental credentials/secrets in ${rootDir}...`);
scanDirectory(rootDir, findings);

if (findings.length > 0) {
  console.error(`\n❌ Found ${findings.length} potential secret(s):`);
  findings.forEach(f => {
    console.error(`  - [${f.rule}] ${f.file}:${f.line}`);
    console.error(`    ${f.snippet}`);
  });
  process.exit(1);
} else {
  console.log('✅ Secret scan clean. No committed secrets or private keys detected.');
  process.exit(0);
}
