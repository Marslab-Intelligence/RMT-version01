import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const dns = require('dns');

// DNS lookup override to bypass musl getaddrinfo bug in Alpine Docker container
const originalLookup = dns.lookup;
dns.lookup = function (hostname, options, callback) {
  let cb = callback;
  let opt = {};

  if (typeof options === 'function') {
    cb = options;
  } else if (typeof options === 'number') {
    opt = { family: options };
  } else if (options) {
    opt = options;
  }

  if (hostname === 'localhost' || hostname === '127.0.0.1') {
    return originalLookup(hostname, options, cb);
  }

  const family = opt.family || 4;
  if (family === 6) {
    dns.resolve6(hostname, (err, addresses) => {
      if (err) return originalLookup(hostname, options, cb);
      if (opt.all) {
        cb(null, addresses.map(a => ({ address: a, family: 6 })));
      } else {
        cb(null, addresses[0], 6);
      }
    });
  } else {
    dns.resolve4(hostname, (err, addresses) => {
      if (err) return originalLookup(hostname, options, cb);
      if (opt.all) {
        cb(null, addresses.map(a => ({ address: a, family: 4 })));
      } else {
        cb(null, addresses[0], 4);
      }
    });
  }
};

import authRoutes from './routes/auth.js';
import renewalRoutes from './routes/renewals.js';
import smartImportRoutes from './routes/smartImport.js';
import renewalIntelRoutes from './routes/renewalIntel.js';
import domainRoutes from './routes/domain.js';
import onboardingRoutes from './routes/onboarding.js';
import dataSyncRoutes from './routes/dataSync.js';
import { hubRouter, inboundRouter } from './routes/integrationHub.js';
import clientRoutes from './routes/clients.js';
import { notifyRouter, openRouter } from './routes/notify.js';
import financeIntelRoutes from './routes/financeIntel.js';
import nlqRoutes from './routes/nlq.js';
import remiVoiceRoutes from './routes/remiVoice.js';
import { ssoAdminRouter, ssoPublicRouter } from './routes/sso.js';
import agentDotsRoutes from './routes/agentDots.js';
import infraRoutes from './routes/infra.js';
import mailboxRoutes from './routes/mailbox.js';
import dashboardRoutes from './routes/dashboard.js';
import webhookRoutes from './routes/webhooks.js';
import visitRoutes from './routes/visits.js';
import adminUsersRoutes from './routes/adminUsers.js';
import departmentRoutes, { servicesRouter } from './routes/departments.js';
import userActivityRoutes from './routes/userActivity.js';
import analyticsRoutes from './routes/analytics.js';
import automationRoutes from './routes/automation.js';
import pricingRoutes from './routes/pricing.js';
import ceoRoutes from './routes/ceo.js';
import ceoCompareRoutes from './routes/ceoCompare.js';
import quotationRoutes from './routes/quotations.js';
import tenantRoutes from './routes/tenants.js';
import billingRoutes from './routes/billing.js';
import { subscriptionGate } from './middleware/subscriptionGate.js';
import platformRouter from './platform/index.js';
import { startScheduler } from './services/scheduler.js';
import apiKeysRoutes from './routes/apiKeys.js';
import paasRenewalsRoutes from './routes/paasRenewals.js';
import seatRightsizingRoutes from './routes/seatRightsizing.js';
import licenseRoutes from './routes/license.js';
import statusRoutes from './routes/status.js';
import channelsRoutes from './routes/channels.js';
import financeRoutes from './routes/finance.js';
import supportRoutes from './routes/support.js';
import accountRoutes from './routes/account.js';
import { licenseGate } from './middleware/licenseGate.js';

const app = express();
app.set('trust proxy', 1);
const PORT = process.env.PORT || 3001;

// ============================================================
// SECURITY: HTTP Security Headers via helmet
// Mitigates: XSS, clickjacking, MIME sniffing, HSTS enforcement
// ============================================================
try {
  const helmetModule = await import('helmet');
  const helmet = helmetModule.default;
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'", "'unsafe-eval'"],
        styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
        fontSrc: ["'self'", 'data:', "https://fonts.gstatic.com"],
        imgSrc: ["'self'", 'data:', 'blob:', "https://api.qrserver.com", "https://*.qrserver.com"],
        connectSrc: ["'self'", 'ws:', 'wss:'],
        frameSrc: ["'none'"],
        objectSrc: ["'none'"],
        upgradeInsecureRequests: process.env.NODE_ENV === 'production' ? [] : null,
      },
    },
    crossOriginEmbedderPolicy: false,
    hsts: {
      maxAge: 31536000,
      includeSubDomains: true,
      preload: true,
    },
  }));
  console.log('🔒 Helmet security headers enabled (Strict self-hosted CSP)');
} catch {
  console.warn('⚠️  helmet not installed — skipping security headers. Run: npm install helmet');
}

// ============================================================
// SECURITY: Rate Limiting — prevents brute-force & DoS (Fixes D-08)
// Enforced in ALL environments (no 999999 bypass)
// ============================================================
try {
  const { rateLimit } = await import('express-rate-limit');

  // General API rate limit: 10000 req / 15 min
  const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10000,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many requests, please try again later.' },
  });

  // Strict auth rate limit: 60 req / 15 min (D-06)
  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => {
      const email = req.body?.email || req.body?.username ? String(req.body.email || req.body.username).toLowerCase().trim() : '';
      return `${req.ip || 'unknown'}_${email}`;
    },
    message: { error: 'Too many authentication attempts. Please wait 15 minutes.' },
  });

  // Password reset & recovery rate limit: 10 req / 15 min
  const recoveryLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many recovery attempts. Please try again later.' },
  });

  // Admin rate limiter: 120 req / minute
  const adminLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 120,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many admin requests. Please slow down.' },
  });

  // Intelligence / AI agent rate limiter: 60 req / minute
  const intelligenceLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many intelligence analysis requests. Please wait a moment.' },
  });

  app.use('/api/', apiLimiter);
  app.use('/api/auth/login', authLimiter);
  app.use(['/api/auth/totp-login', '/api/auth/password-reset'], rateLimit({ windowMs: 10 * 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many attempts. Please wait a few minutes and try again.' } }));
  app.use('/api/auth/mfa', rateLimit({ windowMs: 10 * 60 * 1000, max: 40, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many verification attempts. Please wait a few minutes and try again.' } }));
  app.use('/api/auth/forgot-password', recoveryLimiter);
  app.use('/api/auth/reset-password', recoveryLimiter);
  app.use('/api/auth/recovery', recoveryLimiter);
  app.use('/api/admin/', adminLimiter);
  app.use('/api/ceo/intelligence', intelligenceLimiter);
  app.use('/api/admin/', adminLimiter);
  app.use('/api/ceo/intelligence/', intelligenceLimiter);
  app.use('/api/agent/', intelligenceLimiter);
  console.log('🔒 Rate limiting enabled (Auth, Admin, and Intelligence protections active)');
} catch {
  console.warn('⚠️  express-rate-limit not installed — skipping rate limiting. Run: npm install express-rate-limit');
}

// ============================================================
// SECURITY: CORS — restrict to configured origins only
// ============================================================
const clientAllowedOrigins = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map(s => s.trim())
  .filter(Boolean);

const devOrigins = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:5174',
  'http://127.0.0.1:5174',
  'http://localhost:3002',
  'http://127.0.0.1:3002',
];

const allowedOrigins = [
  process.env.FRONTEND_URL,
  ...clientAllowedOrigins,
  ...(process.env.NODE_ENV !== 'production' ? devOrigins : []),
  'http://localhost:3005',
  'http://localhost:3001',
  'http://localhost:3000',
  'http://127.0.0.1:3005',
  'http://127.0.0.1:3001',
  'http://127.0.0.1:3000',
  'http://13.232.180.247:30001',
  'http://13.232.180.247',
  'https://13.232.180.247',
  'http://rmt.marslabintel.com',
  'https://rmt.marslabintel.com',
].filter(Boolean);

// SECURITY: origin.endsWith('marslabintel.com') and origin.includes('13.232.180.247')
// were both bypassable — endsWith is a raw suffix match with no preceding-dot
// boundary, so "https://evilmarslabintel.com" or a purchased domain like
// "hackmarslabintel.com" passed it; includes() matches the IP as a substring
// anywhere, so a legal DNS label like "13.232.180.247.attacker.com" also
// passed. Combined with credentials:true and cookie-based refresh tokens,
// either one let an attacker-hosted page make credentialed requests and read
// responses. Fixed by parsing the actual hostname and requiring an exact
// match or a genuine subdomain (a literal '.' boundary before the suffix).
function isAllowedOrigin(origin) {
  if (allowedOrigins.includes(origin)) return true;
  let hostname;
  try {
    hostname = new URL(origin).hostname;
  } catch {
    return false;
  }
  if (process.env.NODE_ENV !== 'production' && (hostname === 'localhost' || hostname === '127.0.0.1')) {
    return true;
  }
  if (process.env.FRONTEND_URL) {
    try {
      const frontendHost = new URL(process.env.FRONTEND_URL).hostname;
      if (hostname === frontendHost || hostname.endsWith(`.${frontendHost}`)) return true;
    } catch {}
  }
  return hostname === 'marslabintel.com' || hostname.endsWith('.marslabintel.com') || hostname === '13.232.180.247';
}

app.use(cors({
  origin: (origin, callback) => {
    // Allow server-to-server (no Origin header), whitelisted origins, or any genuine marslabintel.com subdomain
    if (!origin || isAllowedOrigin(origin)) {
      callback(null, true);
    } else {
      console.warn(`[CORS] Blocked request from origin: ${origin}`);
      callback(new Error(`CORS: origin "${origin}" not allowed`));
    }
  },
  credentials: true, // Required for HttpOnly cookies
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));

// ============================================================
// Body parsers — with payload size limits to prevent DoS
// (verify callback captures req.rawBody for webhook HMAC verification)
// ============================================================
app.use(express.json({
  limit: '2mb',
  verify: (req, res, buf) => {
    req.rawBody = buf;
  }
}));
app.use(express.urlencoded({ extended: false, limit: '2mb' }));
app.use(cookieParser()); // Parse HttpOnly refresh-token cookie

// ============================================================
// HTTP Request Logger — path only, never query strings
// (query strings can contain tokens / sensitive params)
// ============================================================
app.use((req, res, next) => {
  const logPath = req.path.replace(/^(\/api\/quotations\/verify-token\/)[^/]+/i, '$1[redacted]');
  console.log(`[HTTP] ${req.method} ${logPath}`);
  next();
});

import tilesRoutes from './routes/tiles.js';
import fieldMapRoutes from './routes/fieldMap.js';
import agentRoutes from './routes/agent.js';
import clientPortalRoutes from './routes/clientPortal.js';
import tenantPaymentsRoutes from './routes/tenantPayments.js';

import { bindQuotationLinkTenant, resolveTenant } from './middleware/tenant.js';
import { checkDatabaseReady, initDb } from './db.js';

app.get('/api/live', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ status: 'ok' });
});

app.get(['/api/ready', '/api/health'], async (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    await checkDatabaseReady();
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  } catch {
    res.status(503).json({ status: 'unavailable' });
  }
});

// ============================================================
// M7 Master Admin Control Plane & Core Authentication
// Mounted BEFORE resolveTenant & subscriptionGate — operates across tenants.
// ============================================================
app.use('/api/platform', platformRouter);
app.use('/api/auth', authRoutes);
app.use('/api/auth/sso', ssoPublicRouter);
app.use('/api/integrations/inbound', inboundRouter);
app.use('/api/notify/open', openRouter);

// ============================================================
// Multi-Tenant Context Resolution (Subdomain / Header / ALS)
// ============================================================
app.get('/api/quotations/verify-token/:token', bindQuotationLinkTenant);
app.post('/api/quotations/respond', bindQuotationLinkTenant);
app.get('/api/quotations/one-click-respond', bindQuotationLinkTenant);
app.use('/api', resolveTenant);

// ============================================================
// M6 Subscription State Machine Gate
// Runs after tenant resolution on all authenticated routes.
// Auth and billing routes are exempt so users can always log in
// and reach the billing/upgrade screen.
// ============================================================
app.use('/api', subscriptionGate);
app.use('/api', licenseGate);

// ============================================================
// Routes
// ============================================================
app.use('/api/infra', infraRoutes);
app.use('/api/mailbox', mailboxRoutes);
app.use('/api', renewalIntelRoutes);
app.use('/api/domain', domainRoutes);
app.use('/api/onboarding', onboardingRoutes);
app.use('/api/integrations/hub', hubRouter);
app.use('/api/clients', clientRoutes);
app.use('/api/notify', notifyRouter);
app.use('/api/finance-intel', financeIntelRoutes);
app.use('/api/assistant/voice', remiVoiceRoutes);
app.use('/api/assistant', nlqRoutes);
app.use('/api/nlq', nlqRoutes);
app.use('/api/sso', ssoAdminRouter);
app.use('/api/agent-dots', agentDotsRoutes);
app.use('/api/config/data-sync', dataSyncRoutes);
app.use('/api/renewals', renewalRoutes);
app.use('/api/import', smartImportRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/webhooks', webhookRoutes);
app.use('/api/visits', visitRoutes);
app.use('/api/admin/users', adminUsersRoutes);
app.use('/api/departments', departmentRoutes);
app.use('/api/users', userActivityRoutes);
app.use('/api/user-activity', userActivityRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/services', servicesRouter);
app.use('/api/automation', automationRoutes);
app.use('/api/tiles', tilesRoutes);
app.use('/api/field-map', fieldMapRoutes);
app.use('/api/pricing', pricingRoutes);
app.use('/api/agent', agentRoutes);
app.use('/api/ceo/compare', ceoCompareRoutes);
app.use('/api/ceo', ceoRoutes);
app.use('/api/quotations', quotationRoutes);
app.use('/api/tenants', tenantRoutes);
app.use('/api/billing', billingRoutes);
app.use('/api/portal', clientPortalRoutes);
app.use('/api/admin/payment-config', tenantPaymentsRoutes);
app.use('/api/paas', apiKeysRoutes);
app.use('/api/v1/renewals', paasRenewalsRoutes);
app.use('/api/seat-rightsizing', seatRightsizingRoutes);
app.use('/api/license', licenseRoutes);
app.use('/api/status', statusRoutes);
app.use('/api/channels', channelsRoutes);
app.use('/api/finance', financeRoutes);
app.use('/api/support', supportRoutes);
app.use('/api/account', accountRoutes);

// Client-side error telemetry — sanitized to prevent log injection
app.post('/api/log-error', express.json({ limit: '10kb' }), (req, res) => {
  const message = String(req.body?.message || '').slice(0, 500);
  const stack   = String(req.body?.stack   || '').slice(0, 2000);
  // Strip any newline characters to prevent log-injection attacks
  const safeMsg   = message.replace(/[\r\n]/g, ' ');
  const safeStack = stack.replace(/[\r\n]/g, ' | ');
  console.error('❌ [Client Error]:', safeMsg, safeStack ? `\n${safeStack}` : '');
  res.sendStatus(200);
});

// Live Version check endpoint — return current app version with explicit no-cache headers
app.get('/api/version', (req, res) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.json({
    version: process.env.APP_VERSION || '1.1.0',
    buildTime: process.env.BUILD_TIMESTAMP || new Date().toISOString(),
    features: ['Version Auto-Notification', 'Automatic Cache Busting', 'Enhanced Date Filters']
  });
});

// ============================================================
// Serve frontend SPA in production
// ============================================================
import path from 'path';
import { fileURLToPath } from 'url';
const __dirname = path.dirname(fileURLToPath(import.meta.url));

import fs from 'fs';

const distPath = path.join(__dirname, '../dist');
if (fs.existsSync(distPath)) {
  app.use(express.static(distPath, {
    index: false, // Don't auto-serve directory index
    setHeaders: (res, filePath) => {
      // Prevent HTML files from being cached (so deploys are always fresh)
      if (filePath.endsWith('.html')) {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      } else if (filePath.includes('/assets/')) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      }
    },
  }));
  // Catch-all 404 handler for unmatched API endpoints to prevent returning index.html HTML
  app.use('/api/*', (req, res) => {
    res.status(404).json({ error: `API route not found: ${req.originalUrl}` });
  });

  // Explicitly return 404 for missing static assets instead of serving index.html HTML
  app.use(['/assets/*', '/*.js', '/*.css', '/*.map', '/*.json', '/*.png', '/*.jpg', '/*.svg', '/*.ico', '/*.woff2'], (req, res) => {
    res.status(404).type('text/plain').send('Asset not found');
  });

  // User manual (static site in public/user-manual) answers at /user-manual
  app.get(['/user-manual', '/user-manual/'], (req, res) => {
    res.sendFile(path.join(distPath, 'user-manual', 'index.html'));
  });

  app.get('*', (req, res) => {
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.sendFile(path.join(distPath, 'index.html'));
  });
}

// ============================================================
// Global Error Handler — never expose stack traces in production
// ============================================================
app.use((err, req, res, _next) => {
  const status = err.status || 500;
  const isDev = process.env.NODE_ENV !== 'production';
  console.error('[Unhandled Error]', err.message, isDev ? err.stack : '');
  res.status(status).json({
    error: isDev ? err.message : 'An internal error occurred.',
  });
});

import { startRealtimeSubscriber } from './services/realtime.js';

try {
  await initDb();
} catch (error) {
  console.error('Database initialization failed:', error.message);
  process.exit(1);
}

const server = app.listen(PORT, async () => {
  console.log(`🚀 RMT API running on http://localhost:${PORT}`);
  await startRealtimeSubscriber();

  startScheduler();

  // Keep one live demo sandbox provisioned and refreshed
  const { ensureLiveDemoWorkspace } = await import('./platform/demo.js');
  const provision = () => ensureLiveDemoWorkspace().catch(e => console.error('[demo provision]', e?.message || e));
  await provision();
  setInterval(provision, 60 * 60 * 1000);
  console.log('🧪 DEMO SANDBOX — active and available at /login.');
});

server.on('error', (err) => {
  if (err?.code === 'EADDRINUSE') {
    console.error(`❌ Port ${PORT} is already in use by another process. Stop it (e.g. \`fuser -k ${PORT}/tcp\`) or set a different PORT.`);
    process.exit(1);
  }
  console.error('🔥 [Server Listen Error]', err?.message || err);
  process.exit(1);
});

// Prevent closed terminal/pipe EPIPE errors from crashing or spinning the event loop
process.stdout?.on?.('error', (err) => { if (err.code === 'EPIPE') return; });
process.stderr?.on?.('error', (err) => { if (err.code === 'EPIPE') return; });

process.on('uncaughtException', (err) => {
  if (err?.code === 'EPIPE') return;
  try {
    console.error('🔥 [Process UncaughtException]', err?.message || err);
  } catch (_) {}
});

process.on('unhandledRejection', (reason) => {
  try {
    console.error('🔥 [Process UnhandledRejection]', reason?.message || reason);
  } catch (_) {}
});

process.on('SIGHUP', () => {
  try {
    console.log('⚠️ [Process] Received SIGHUP — ignoring to keep server running');
  } catch (_) {}
});

