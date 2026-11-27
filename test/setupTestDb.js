import { once } from 'node:events';
import { initDb } from '../server/db.js';

let initialized = false;
let initPromise = null;

export async function ensureTestDb() {
  if (initialized) return;
  if (initPromise) return initPromise;
  initPromise = (async () => {
    await initDb();
    initialized = true;
  })();
  return initPromise;
}

export async function startTestServer(app) {
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server;
}
