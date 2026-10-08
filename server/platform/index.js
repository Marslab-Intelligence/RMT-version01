/**
 * platform/index.js — Master Admin Control Plane Router
 *
 * Mounted at /api/platform in the main Express app.
 * All sub-routes after /auth require authenticateMasterAdmin.
 *
 * Route map:
 *   POST  /api/platform/auth/login          — password first factor
 *   POST  /api/platform/auth/totp/verify    — TOTP second factor + session issue
 *   POST  /api/platform/auth/logout         — revoke session
 *   GET   /api/platform/auth/me             — current master admin profile
 *
 *   GET   /api/platform/customers           — tenant list with filters
 *   GET   /api/platform/customers/:id       — tenant detail
 *   POST  /api/platform/customers/:id/actions/:action — all mutations (audited)
 *
 *   POST  /api/platform/tenants/onboard     — onboarding wizard
 *   POST  /api/platform/tenants/:id/resend-welcome
 *
 *   GET   /api/platform/metrics             — MRR/ARR/churn/trials
 *   GET   /api/platform/metrics/audit-log   — platform audit trail
 *
 *   POST  /api/platform/demo/create         — demo workspace
 *   GET   /api/platform/demo               — list active demos
 *   DELETE /api/platform/demo/:id          — delete demo
 */

import { Router } from 'express';
import authRoutes     from './platformAuth.js';
import tenantRoutes   from './onboarding.js';
import customerRoutes from './customers.js';
import metricsRoutes  from './metrics.js';
import demoRoutes     from './demo.js';
import planRequestRoutes from './planRequests.js';
import supportRoutes from './support.js';
import { authenticateMasterAdmin } from './platformMiddleware.js';

const router = Router();

// Auth routes — public (TOTP verification is internally protected by pending cookie)
router.use('/auth', authRoutes);

// All platform routes after this point require a valid master admin session
// (each sub-router also calls authenticateMasterAdmin internally for defence-in-depth)
router.use('/tenants', tenantRoutes);
router.use('/customers', customerRoutes);
router.use('/metrics', metricsRoutes);
router.use('/demo', demoRoutes);
router.use('/plan-requests', planRequestRoutes);
router.use('/support', supportRoutes);

// 404 for unknown platform routes
router.use((req, res) => {
  res.status(404).json({ error: `Platform route not found: ${req.method} ${req.path}` });
});

export default router;
