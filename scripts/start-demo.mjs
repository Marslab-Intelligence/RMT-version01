// Starts the isolated demo environment: its own port and its own database, so it can never
// touch (or be seen by) the production app on 3001. Demo logins appear on its login page only.
import 'dotenv/config';
import { spawn, spawnSync } from 'node:child_process';
import pg from 'pg';

const port = process.env.DEMO_PORT || '3002';
const demoDb = process.env.DEMO_DATABASE || 'marslab_demo_db';

// Create the demo database on first run: clone the production SCHEMA (never client data) plus the
// platform lookup tables (plans, email templates). initDb() then migrates it on boot as usual.
const pgBin = (name) => (process.env.PG_BIN ? `${process.env.PG_BIN}/${name}` : name);
const pgEnv = { ...process.env, PGPASSWORD: process.env.PGPASSWORD };
const pgArgs = ['-h', process.env.PGHOST || 'localhost', '-p', process.env.PGPORT || '5432', '-U', process.env.PGUSER];
const sh = (cmd, args, input) => {
  const r = spawnSync(cmd, args, { env: pgEnv, input, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (r.error || r.status !== 0) throw new Error(`${cmd} failed: ${r.error?.message || r.stderr}`);
  return r.stdout;
};

const admin = new pg.Client({ database: 'postgres', host: process.env.PGHOST, port: process.env.PGPORT, user: process.env.PGUSER, password: process.env.PGPASSWORD });
try {
  await admin.connect();
  const { rowCount } = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [demoDb]);
  if (!rowCount) {
    await admin.query(`CREATE DATABASE "${demoDb.replace(/"/g, '')}"`);
    try {
      const schema = sh(pgBin('pg_dump'), [...pgArgs, '-s', '--no-owner', '--no-privileges', process.env.PGDATABASE]);
      sh(pgBin('psql'), [...pgArgs, '-q', '-d', demoDb], schema);
      const lookups = sh(pgBin('pg_dump'), [...pgArgs, '-a', '--no-owner', '-t', 'platform.plans', '-t', 'platform.email_templates', process.env.PGDATABASE]);
      sh(pgBin('psql'), [...pgArgs, '-q', '-d', demoDb], lookups);
      console.log(`Created demo database ${demoDb} from the production schema.`);
    } catch (dumpErr) {
      try {
        spawnSync('docker', ['exec', 'cft-postgres-db', 'bash', '-c', `pg_dump -U ${process.env.PGUSER} -d ${process.env.PGDATABASE} -s --no-owner --no-privileges | psql -q -U ${process.env.PGUSER} -d ${demoDb}`]);
        spawnSync('docker', ['exec', 'cft-postgres-db', 'bash', '-c', `pg_dump -U ${process.env.PGUSER} -d ${process.env.PGDATABASE} -a --no-owner -t 'platform.plans' -t 'platform.email_templates' | psql -q -U ${process.env.PGUSER} -d ${demoDb}`]);
        console.log(`Created demo database ${demoDb} via docker container.`);
      } catch (dockErr) {
        console.warn('Could not dump schema via pg_dump or docker:', dumpErr.message);
      }
    }
  }
} catch (e) {
  console.error('Could not prepare the demo database:', e.message);
} finally {
  await admin.end().catch(() => {});
}

const child = spawn(process.execPath, ['server/index.js'], {
  stdio: 'inherit',
  env: {
    ...process.env,
    PORT: port,
    PGDATABASE: demoDb,
    DEMO_INSTANCE: 'true',
    EMAIL_ENABLED: 'false',
    NODE_ENV: 'development',
    ALLOW_DEV_CREDENTIALS: 'true',
    DEMO_ADMIN_KEY: process.env.DEMO_ADMIN_KEY || 'rmt_internal_demo_key_secret_2026',
    // Own secrets + cookie so sessions never mix with the production app on another port.
    JWT_SECRET: `${process.env.JWT_SECRET}-demo`,
    REFRESH_SECRET: `${process.env.REFRESH_SECRET}-demo`,
    REFRESH_COOKIE_NAME: 'rmt_demo_refresh_token',
    FRONTEND_URL: `http://localhost:${port}`,
  },
});
child.on('exit', (code) => process.exit(code ?? 0));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig));
