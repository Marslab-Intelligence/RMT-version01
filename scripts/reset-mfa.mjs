// Emergency: clear the authenticator (and remembered devices) for one account, from the server shell.
//   node scripts/reset-mfa.mjs user@company.com        (tenant user)
//   node scripts/reset-mfa.mjs master@platform.com     (Master Admin)
// The person scans a new QR code at their next sign-in. Prefer the in-app "Reset MFA" actions when possible.
import 'dotenv/config';
import db from '../server/db.js';
import { resetMfa } from '../server/services/mfaService.js';

const email = (process.argv[2] || '').trim().toLowerCase();
if (!email) { console.error('Usage: node scripts/reset-mfa.mjs <email>'); process.exit(1); }

const { rows: users } = await db.query('SELECT id, full_name, role FROM marslab_schema.users WHERE LOWER(email) = $1', [email]);
const { rows: masters } = await db.query('SELECT id, full_name FROM platform.master_admins WHERE LOWER(email) = $1', [email]);
if (users.length === 0 && masters.length === 0) { console.error(`No account found for ${email}`); process.exit(2); }
for (const u of users) { await resetMfa('user', u.id); console.log(`Reset authenticator for user ${u.full_name} (${u.role})`); }
for (const m of masters) { await resetMfa('master', m.id); console.log(`Reset authenticator for Master Admin ${m.full_name}`); }
process.exit(0);
