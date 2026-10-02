import express from 'express';
import { authenticateToken, requireRole } from '../middleware/auth.js';
import { ApiKeyService, apiKeyAuth } from '../services/apiKeyService.js';
import { OutboundWebhookService, SUPPORTED_WEBHOOK_EVENTS } from '../services/outboundWebhookService.js';
import db from '../db.js';
import { getNextRenewalId } from '../utils/idGenerator.js';

const router = express.Router();

// ─── Management Plane (UI authenticated via JWT) ─────────────────────────────

router.get('/keys', authenticateToken, requireRole('super_admin'), async (req, res) => {
  try {
    const tenantId = req.user.tenantId || req.tenant?.id;
    const keys = await ApiKeyService.listApiKeys(tenantId);
    res.json(keys);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/keys', authenticateToken, requireRole('super_admin'), async (req, res) => {
  try {
    const tenantId = req.user.tenantId || req.tenant?.id;
    const { name, scopes, rateLimitRpm, expiresAt } = req.body;
    const result = await ApiKeyService.createApiKey(tenantId, {
      name,
      scopes,
      rateLimitRpm,
      expiresAt,
      createdBy: req.user.email || req.user.id
    });
    res.status(201).json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.delete('/keys/:id', authenticateToken, requireRole('super_admin'), async (req, res) => {
  try {
    const tenantId = req.user.tenantId || req.tenant?.id;
    const result = await ApiKeyService.revokeApiKey(tenantId, req.params.id);
    if (!result) return res.status(404).json({ error: 'API key not found' });
    res.json({ message: 'API key revoked', key: result });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── Outbound Webhooks Management ────────────────────────────────────────────

router.get('/webhooks', authenticateToken, requireRole('super_admin'), async (req, res) => {
  try {
    const tenantId = req.user.tenantId || req.tenant?.id;
    const { rows } = await db.query(
      `SELECT id, url, events, is_active, created_at, updated_at 
       FROM marslab_schema.tenant_outbound_webhooks 
       WHERE tenant_id = $1 
       ORDER BY created_at DESC`,
      [tenantId]
    );
    res.json({ webhooks: rows, supportedEvents: SUPPORTED_WEBHOOK_EVENTS });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/webhooks', authenticateToken, requireRole('super_admin'), async (req, res) => {
  try {
    const tenantId = req.user.tenantId || req.tenant?.id;
    const { url, secret, events } = req.body;
    const webhook = await OutboundWebhookService.registerWebhook(tenantId, { url, secret, events });
    res.status(201).json(webhook);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.delete('/webhooks/:id', authenticateToken, requireRole('super_admin'), async (req, res) => {
  try {
    const tenantId = req.user.tenantId || req.tenant?.id;
    const { rowCount } = await db.query(
      `DELETE FROM marslab_schema.tenant_outbound_webhooks WHERE tenant_id = $1 AND id = $2`,
      [tenantId, req.params.id]
    );
    if (!rowCount) return res.status(404).json({ error: 'Webhook not found' });
    res.json({ message: 'Webhook deleted' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/webhooks/:id/deliveries', authenticateToken, requireRole('super_admin'), async (req, res) => {
  try {
    const tenantId = req.user.tenantId || req.tenant?.id;
    const { rows } = await db.query(
      `SELECT id, event, response_status, success, attempts, created_at 
       FROM marslab_schema.outbound_webhook_deliveries 
       WHERE tenant_id = $1 AND webhook_id = $2 
       ORDER BY created_at DESC 
       LIMIT 50`,
      [tenantId, req.params.id]
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/webhooks/:id/test', authenticateToken, requireRole('super_admin'), async (req, res) => {
  try {
    const tenantId = req.user.tenantId || req.tenant?.id;
    const results = await OutboundWebhookService.dispatchEvent(tenantId, 'reminder.sent', {
      test: true,
      message: 'Test ping from RMT',
      client_name: 'Acme Test Corp',
      renewal_date: '2026-11-01'
    });
    res.json({ message: 'Test webhook dispatched', results });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── OpenAPI 3.0 Documentation ───────────────────────────────────────────────

router.get('/openapi.json', (req, res) => {
  res.json({
    openapi: '3.0.3',
    info: {
      title: 'MarsLab RMT Partner & Customer Integration API',
      version: '1.0.0',
      description: 'Programmatic API to manage renewals and subscribe to outbound webhooks without manual UI interaction.'
    },
    servers: [
      { url: '/api/v1', description: 'Production API v1' }
    ],
    components: {
      securitySchemes: {
        ApiKeyAuth: {
          type: 'apiKey',
          in: 'header',
          name: 'x-api-key'
        },
        BearerAuth: {
          type: 'http',
          scheme: 'bearer'
        }
      }
    },
    paths: {
      '/renewals': {
        get: {
          summary: 'List tenant renewals',
          security: [{ ApiKeyAuth: [] }, { BearerAuth: [] }],
          responses: {
            200: { description: 'List of renewals' }
          }
        },
        post: {
          summary: 'Create a new renewal record',
          security: [{ ApiKeyAuth: [] }],
          responses: {
            201: { description: 'Renewal created' }
          }
        }
      }
    }
  });
});

export default router;
