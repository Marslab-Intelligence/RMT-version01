import express from 'express';
import { apiKeyAuth } from '../services/apiKeyService.js';
import { OutboundWebhookService } from '../services/outboundWebhookService.js';
import db from '../db.js';
import { getNextRenewalId } from '../utils/renewalId.js';
import { computeRenewalFinancials } from '../utils/marginCalculator.js';

const router = express.Router();

/**
 * GET /api/v1/renewals
 * Requires scope 'renewals:read'
 */
router.get('/', apiKeyAuth('renewals:read'), async (req, res) => {
  try {
    const tenantId = req.apiKey.tenantId;
    const { rows } = await db.query(
      `SELECT id, unique_id, client_name, service, renewal_date, value, 
              status, renewal_confirmation, plan_period, plan_duration,
              client_email, contact_number, product, vendor, created_at
       FROM renewals 
       WHERE tenant_id = $1 AND is_deleted = false 
       ORDER BY renewal_date ASC 
       LIMIT 100`,
      [tenantId]
    );
    res.json({ data: rows, count: rows.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/v1/renewals
 * Requires scope 'renewals:write'
 */
router.post('/', apiKeyAuth('renewals:write'), async (req, res) => {
  try {
    const tenantId = req.apiKey.tenantId;
    const {
      client_name, service, renewal_date, value,
      client_email, contact_number, owner,
      product, vendor, quantity, purchase_cost, sales_cost
    } = req.body;

    if (!client_name || !service || !renewal_date || !client_email) {
      return res.status(400).json({ error: 'client_name, service, renewal_date, and client_email are required' });
    }

    const uniqueId = await getNextRenewalId(tenantId);
    const fin = computeRenewalFinancials({ quantity, purchase_cost, sales_cost });

    const { rows } = await db.query(
      `INSERT INTO renewals (
        tenant_id, unique_id, client_name, service, renewal_date, value,
        client_email, contact_number, owner, product, vendor,
        quantity, purchase_cost, total_purchase_cost,
        sales_cost, total_sales_cost, profit, status, renewal_confirmation,
        created_by
      ) VALUES (
        $1, $2, $3, $4, $5, $6,
        $7, $8, $9, $10, $11,
        $12, $13, $14,
        $15, $16, $17, 'Active', 'pending',
        'api_key'
      ) RETURNING id, unique_id, client_name, service, renewal_date, value, status, created_at`,
      [
        tenantId, uniqueId, client_name, service, renewal_date, parseFloat(value) || 0,
        client_email, contact_number || '', owner || 'Account Team', product || '', vendor || '',
        fin.quantity, fin.purchase_cost, fin.total_purchase_cost,
        fin.sales_cost, fin.total_sales_cost, fin.profit
      ]
    );

    const created = rows[0];

    // Trigger outbound webhook in background
    OutboundWebhookService.dispatchEvent(tenantId, 'renewal.created', created).catch(err => {
      console.warn('[PaaS Webhook] dispatch error:', err.message);
    });

    res.status(201).json({ message: 'Renewal created', data: created });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * GET /api/v1/renewals/:id
 */
router.get('/:id', apiKeyAuth('renewals:read'), async (req, res) => {
  try {
    const tenantId = req.apiKey.tenantId;
    const { rows } = await db.query(
      `SELECT id, unique_id, client_name, service, renewal_date, value, 
              status, renewal_confirmation, plan_period, plan_duration,
              client_email, contact_number, product, vendor, created_at
       FROM renewals 
       WHERE tenant_id = $1 AND (id = $2::uuid OR unique_id = $2) AND is_deleted = false`,
      [tenantId, req.params.id]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: 'Renewal not found' });
    }

    res.json({ data: rows[0] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
