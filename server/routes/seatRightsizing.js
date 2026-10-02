import express from 'express';
import { authenticateToken, requireRole } from '../middleware/auth.js';
import { SeatRightsizingService } from '../services/seatRightsizingService.js';
import db from '../db.js';

const router = express.Router();

/**
 * GET /api/seat-rightsizing/integrations
 */
router.get('/integrations', authenticateToken, requireRole('super_admin', 'dept_admin'), async (req, res) => {
  try {
    const tenantId = req.user.tenantId || req.tenant?.id;
    const { rows } = await db.query(
      `SELECT id, client_name, provider, renewal_id, scopes, is_active, last_sync_at, created_at 
       FROM marslab_schema.client_integrations 
       WHERE tenant_id = $1 
       ORDER BY created_at DESC`,
      [tenantId]
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/seat-rightsizing/integrations
 */
router.post('/integrations', authenticateToken, requireRole('super_admin', 'dept_admin'), async (req, res) => {
  try {
    const tenantId = req.user.tenantId || req.tenant?.id;
    const { client_name, provider, renewal_id, credentials, scopes } = req.body;
    const integration = await SeatRightsizingService.registerIntegration(tenantId, {
      client_name,
      provider,
      renewal_id,
      credentials,
      scopes
    });
    res.status(201).json(integration);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

/**
 * DELETE /api/seat-rightsizing/integrations/:id
 */
router.delete('/integrations/:id', authenticateToken, requireRole('super_admin', 'dept_admin'), async (req, res) => {
  try {
    const tenantId = req.user.tenantId || req.tenant?.id;
    const result = await SeatRightsizingService.revokeIntegration(tenantId, req.params.id);
    if (!result) return res.status(404).json({ error: 'Integration not found' });
    res.json({ message: 'Integration revoked and credentials cleared', integration: result });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/seat-rightsizing/sync/:id
 */
router.post('/sync/:id', authenticateToken, requireRole('super_admin', 'dept_admin'), async (req, res) => {
  try {
    const tenantId = req.user.tenantId || req.tenant?.id;
    const results = await SeatRightsizingService.syncIntegration(tenantId, req.params.id, req.body.override_metrics);
    res.json({ message: 'Seat right-sizing sync completed', analytics: results });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

/**
 * GET /api/seat-rightsizing/analytics
 */
router.get('/analytics', authenticateToken, async (req, res) => {
  try {
    const tenantId = req.user.tenantId || req.tenant?.id;
    const renewalId = req.query.renewal_id ? parseInt(req.query.renewal_id, 10) : null;
    const analytics = await SeatRightsizingService.getLatestAnalytics(tenantId, renewalId);
    res.json(analytics);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
