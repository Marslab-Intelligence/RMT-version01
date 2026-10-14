import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const target = process.argv[2]?.toLowerCase() || 'frontend';

if (target === 'frontend' || target === '1') {
  fs.copyFileSync(path.join(rootDir, '.coderabbit.frontend.yaml'), path.join(rootDir, '.coderabbit.yaml'));
  console.log('✅ CodeRabbit review scope switched to Half 1: FRONTEND (src/ — 68 files)');
  console.log('👉 Click "Start Review" in CodeRabbit left sidebar panel now.');
} else if (target === 'backend' || target === '2') {
  fs.copyFileSync(path.join(rootDir, '.coderabbit.backend.yaml'), path.join(rootDir, '.coderabbit.yaml'));
  console.log('✅ CodeRabbit review scope switched to Half 2: BACKEND (server/ — 119 files)');
  console.log('👉 Click "Start Review" in CodeRabbit left sidebar panel now.');
} else {
  console.log('Usage: node scripts/switch-review-scope.mjs [frontend|backend]');
}
