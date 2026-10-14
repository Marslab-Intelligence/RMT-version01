import express from 'express';
import db from '../db.js';

const router = express.Router();
const START_TIME = Date.now();

router.get('/', async (req, res) => {
  const dbStart = Date.now();
  let dbHealthy = false;
  let dbLatency = -1;

  try {
    const { rows } = await db.query('SELECT 1 as ping');
    if (rows && rows[0]?.ping === 1) {
      dbHealthy = true;
      dbLatency = Date.now() - dbStart;
    }
  } catch (err) {
    dbHealthy = false;
  }

  const mem = process.memoryUsage();
  const uptimeSeconds = Math.floor((Date.now() - START_TIME) / 1000);

  const statusResponse = {
    status: dbHealthy ? 'operational' : 'degraded',
    version: '1.1.0',
    deployment_mode: process.env.DEPLOYMENT_MODE || 'cloud',
    timestamp: new Date().toISOString(),
    uptime_seconds: uptimeSeconds,
    database: {
      connected: dbHealthy,
      latency_ms: dbLatency,
      driver: 'PostgreSQL'
    },
    system: {
      node_version: process.version,
      memory_rss_mb: Math.round(mem.rss / (1024 * 1024)),
      memory_heap_used_mb: Math.round(mem.heapUsed / (1024 * 1024))
    },
    capabilities: {
      local_agent: 'deterministic_query_planner',
      ai_external_dependency: false,
      margin_guard: true,
      fiscal_calendar: true,
      client_portal: true,
      e_signatures: true,
      seat_rightsizing: true,
      offline_license_guard: true,
      dpdp_cooling_off: true
    }
  };

  const httpStatus = dbHealthy ? 200 : 503;
  res.status(httpStatus).json(statusResponse);
});

export default router;
