import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import pg from 'pg';
import db from '../db.js';
import { runWithTenantContext } from '../context/tenantContext.js';
import { isRecordVisibleToUser } from '../utils/scope.js';

const { Client } = pg;
const JWT_SECRET = process.env.JWT_SECRET;

let clients = [];
let listenerClient = null;
let isListening = false;

// 60-second single-use ticket store for SSE connections
// ticket -> { user: { id, role, departmentId, categoryId, fullName, email }, expiresAt: number }
const ticketStore = new Map();

export function createRealtimeTicket(user) {
  const ticket = crypto.randomBytes(32).toString('hex');
  ticketStore.set(ticket, {
    user: {
      id: user.id,
      role: user.role,
      departmentId: user.departmentId ?? user.department_id ?? null,
      categoryId: user.categoryId ?? user.category_id ?? null,
      fullName: user.fullName ?? user.full_name ?? '',
      email: user.email,
      tenantId: user.tenantId ?? user.tenant_id ?? null,
    },
    expiresAt: Date.now() + 60 * 1000,
  });
  return ticket;
}

// Periodic cleanup of expired tickets
const ticketCleanupInterval = setInterval(() => {
  const now = Date.now();
  for (const [ticket, entry] of ticketStore.entries()) {
    if (entry.expiresAt < now) {
      ticketStore.delete(ticket);
    }
  }
}, 30 * 1000);
ticketCleanupInterval.unref();

export const registerClient = async (req, res) => {
  const ticket = req.query.ticket;
  const token = req.query.token;

  let user = null;

  if (ticket) {
    const ticketEntry = ticketStore.get(ticket);
    // Ticket is strictly one-time: delete immediately upon consumption
    ticketStore.delete(ticket);

    if (!ticketEntry || ticketEntry.expiresAt < Date.now()) {
      res.status(401).json({ error: 'Unauthorized: Invalid or expired ticket' });
      return;
    }
    user = ticketEntry.user;
  } else if (token) {
    // Backwards-compatibility fallback for direct token connection
    try {
      const decoded = jwt.verify(token, JWT_SECRET);
      user = {
        id: decoded.id,
        role: decoded.role,
        departmentId: decoded.departmentId ?? decoded.department_id ?? null,
        categoryId: decoded.categoryId ?? decoded.category_id ?? null,
        fullName: decoded.fullName ?? decoded.full_name ?? '',
        email: decoded.email,
        tenantId: decoded.tenantId ?? decoded.tenant_id ?? null,
      };
    } catch (err) {
      res.status(401).json({ error: 'Unauthorized: Invalid token' });
      return;
    }
  } else {
    res.status(401).json({ error: 'Unauthorized: Missing ticket or token' });
    return;
  }

  // Verify account is still active in the database
  try {
    const queryFn = () => db.query('SELECT is_active FROM users WHERE id = $1', [user.id]);
    const { rows } = user.tenantId
      ? await runWithTenantContext({ tenantId: user.tenantId, userId: user.id }, queryFn)
      : await queryFn();
    if (rows.length === 0 || !rows[0].is_active) {
      res.status(403).json({ error: 'Account is deactivated.' });
      return;
    }
  } catch (err) {
    res.status(500).json({ error: 'Internal server error' });
    return;
  }

  // Set headers for Server-Sent Events (SSE)
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    'Connection': 'keep-alive',
    'X-Accel-Buffering': 'no',
  });

  // Write initial connection message
  res.write('data: {"type":"connected"}\n\n');
  if (typeof res.flush === 'function') res.flush();

  const clientObj = {
    id: Date.now() + Math.random(),
    res,
    user,
  };
  clients.push(clientObj);

  // Clean up on client disconnection
  let isCleanedUp = false;
  const cleanup = () => {
    if (isCleanedUp) return;
    isCleanedUp = true;
    clearInterval(keepAliveInterval);
    clients = clients.filter(c => c.id !== clientObj.id);
    console.log(`🔌 Real-Time Client disconnected. Total active clients: ${clients.length}`);
  };

  req.on('close', cleanup);
  req.on('end', cleanup);
  req.on('error', (err) => {
    console.warn('SSE req error:', err.message);
    cleanup();
  });
  res.on('error', (err) => {
    console.warn('SSE res error:', err.message);
    cleanup();
  });
  res.on('close', cleanup);
  res.on('finish', cleanup);

  // Keep HTTP/2 & proxy connections alive with comments + ping every 15 seconds
  const keepAliveInterval = setInterval(() => {
    try {
      if (res.writableEnded || res.destroyed) {
        cleanup();
        return;
      }
      res.write(': keep-alive\n\n');
      res.write('data: {"type":"ping"}\n\n');
      if (typeof res.flush === 'function') res.flush();
    } catch (err) {
      cleanup();
    }
  }, 15000);

  console.log(`🔌 Real-Time Client connected. Total active clients: ${clients.length}`);
};

const isRenewalShaped = (data) =>
  data && typeof data === 'object' && ('department_id' in data || 'category_id' in data);

function dispatchToLocalClients(type, data, eventTenantId = null) {
  const scoped = isRenewalShaped(data);
  const fullPayload = JSON.stringify({ type, data });
  const strippedPayload = JSON.stringify({ type, data: null });

  clients = clients.filter(client => !client.res.writableEnded && !client.res.destroyed);

  clients.forEach(client => {
    try {
      if (client.res.writableEnded || client.res.destroyed) return;
      // Multi-tenancy isolation: do not send event across different tenants
      if (eventTenantId && client.user?.tenantId && client.user.tenantId !== eventTenantId) {
        return;
      }
      const visible = !scoped || isRecordVisibleToUser(data, client.user);
      client.res.write(`data: ${visible ? fullPayload : strippedPayload}\n\n`);
      if (typeof client.res.flush === 'function') client.res.flush();
    } catch (err) {
      console.warn('Error writing to client:', err.message);
    }
  });
}

export const broadcastEvent = async (type, data, tenantId = null) => {
  console.log(`📡 Real-Time Broadcasting event: ${type}`);
  let resolvedTenantId = tenantId;
  if (!resolvedTenantId && data && typeof data === 'object') {
    resolvedTenantId = data.tenant_id || data.tenantId || null;
  }
  if (!resolvedTenantId) {
    try {
      const { getTenantId } = await import('../context/tenantContext.js');
      resolvedTenantId = getTenantId();
    } catch (_) {}
  }

  const payloadStr = JSON.stringify({ type, data, tenantId: resolvedTenantId });

  // PostgreSQL NOTIFY payload size limit is 8000 bytes
  if (payloadStr.length < 7500) {
    try {
      await db.query('SELECT pg_notify($1, $2)', ['rmt_realtime_events', payloadStr]);
      return;
    } catch (err) {
      console.warn('Postgres NOTIFY failed, dispatching locally:', err.message);
    }
  }

  // Fallback if payload is large or NOTIFY unavailable
  dispatchToLocalClients(type, data, resolvedTenantId);
};

export async function startRealtimeSubscriber() {
  if (isListening) return;

  try {
    listenerClient = new Client({
      user: process.env.PGUSER || 'marslab_user',
      host: process.env.PGHOST || 'localhost',
      database: process.env.PGDATABASE || 'marslab_db',
      password: process.env.PGPASSWORD || 'marslab123',
      port: process.env.PGPORT ? parseInt(process.env.PGPORT) : 5432,
    });

    await listenerClient.connect();
    await listenerClient.query('LISTEN rmt_realtime_events');
    isListening = true;

    listenerClient.on('notification', (msg) => {
      if (msg.channel === 'rmt_realtime_events' && msg.payload) {
        try {
          const parsed = JSON.parse(msg.payload);
          dispatchToLocalClients(parsed.type, parsed.data, parsed.tenantId);
        } catch (err) {
          console.error('Failed to parse realtime notification payload:', err.message);
        }
      }
    });

    listenerClient.on('error', (err) => {
      console.error('Realtime LISTEN client error:', err.message);
      isListening = false;
      setTimeout(startRealtimeSubscriber, 5000);
    });

    listenerClient.on('end', () => {
      isListening = false;
    });

    console.log('📡 Realtime Postgres LISTEN subscriber active on rmt_realtime_events');
  } catch (err) {
    console.error('Failed to start Realtime Postgres LISTEN subscriber:', err.message);
    isListening = false;
    setTimeout(startRealtimeSubscriber, 5000);
  }
}

export async function stopRealtimeSubscriber() {
  if (listenerClient) {
    try {
      await listenerClient.end();
    } catch (_) {}
    listenerClient = null;
    isListening = false;
  }
}
