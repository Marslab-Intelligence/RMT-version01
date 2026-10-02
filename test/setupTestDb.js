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
