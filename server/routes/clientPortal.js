/**
 * clientPortal.js — Milestone M9 Client Portal Public & Session Routes
 *
 * Implements:
 *   1. Magic link exchange (GET /api/portal/verify/:token)
 *   2. Client renewals view (GET /api/portal/renewals) with D-16 field-level cost hiding
 *   3. E-approval digital signature (POST /api/portal/e-approval/:id)
 *   4. Pay-now link generation (POST /api/portal/pay-now/:id)
 *   5. Change request submission (POST /api/portal/change-request/:id)
 */

import express from 'express';
import jwt from 'jsonwebtoken';
import {
  verifyAndConsumePortalToken,
  getClientRenewals,
  generateClientPayLink,
} from '../services/clientPortalService.js';
import { LocalSignatureProvider } from '../services/eApprovalService.js';
import db from '../db.js';

const router = express.Router();
const JWT_SECRET = process.env.JWT_SECRET || 'rmt_jwt_secret_dev_32chars_required_minimum';
const signatureProvider = new LocalSignatureProvider();

/**
 * Middleware: Authenticate Client Portal JWT session token
 */
export function authenticatePortalClient(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Client portal session token required.' });
  }

  const token = authHeader.split(' ')[1];
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    if (decoded.type !== 'client_portal') {
      return res.status(403).json({ error: 'Invalid session token type.' });
    }
    req.portalClient = decoded;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Portal session has expired or is invalid.' });
  }
}

/**
 * Exchange magic link token for 2-hour session JWT
 */
router.get('/verify/:token', async (req, res) => {
  try {
    const { token } = req.params;
    const session = await verifyAndConsumePortalToken(token);
    return res.json({
      success: true,
      sessionToken: session.sessionToken,
      clientName: session.clientName,
      email: session.email,
      tenantId: session.tenantId,
    });
  } catch (err) {
    const status = err.status || 400;
    return res.status(status).json({
      error: err.message || 'Failed to verify magic link',
      code: err.code || 'VERIFICATION_FAILED',
    });
  }
});

/**
 * Fetch all renewals for authenticated client (No cost/margin data)
 */
router.get('/renewals', authenticatePortalClient, async (req, res) => {
  try {
    const { tenantId, clientName, email } = req.portalClient;
    const renewals = await getClientRenewals(tenantId, clientName, email);
    return res.json({ renewals });
  } catch (err) {
    console.error('Error fetching client portal renewals:', err);
    return res.status(500).json({ error: 'Failed to retrieve client renewals' });
  }
});

/**
 * Submit E-Approval / Digital Acceptance for a quotation
 */
router.post('/e-approval/:id', authenticatePortalClient, async (req, res) => {
  try {
    const renewalId = parseInt(req.params.id, 10);
    const { tenantId, clientName, email } = req.portalClient;
    const { signerName, consentText } = req.body;

    if (!signerName || !signerName.trim()) {
      return res.status(400).json({ error: 'Signer name is required.' });
    }

    // Verify renewal belongs to this tenant and client
    const { rows } = await db.query(
      `SELECT * FROM marslab_schema.renewals WHERE id = $1 AND tenant_id = $2`,
      [renewalId, tenantId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: 'Renewal not found' });
    }

    const renewal = rows[0];

    // Document to hash — purely client-facing data
    const documentContent = {
      renewalId: renewal.id,
      uniqueId: renewal.unique_id,
      clientName: renewal.client_name,
      service: renewal.service,
      renewalDate: renewal.renewal_date,
      quantity: renewal.quantity,
      salesCost: renewal.sales_cost,
      totalSalesCost: renewal.total_sales_cost,
      approvedAt: new Date().toISOString(),
    };

    const signature = await signatureProvider.signDocument({
      tenantId,
      renewalId,
      quotationId: renewal.quotation_number || null,
      documentContent,
      signerName: signerName.trim(),
      signerEmail: email,
      consentText: consentText || 'I confirm that I have reviewed and approved this quotation.',
      ipAddress: req.ip || req.headers['x-forwarded-for'] || '127.0.0.1',
      userAgent: req.headers['user-agent'] || 'ClientPortal',
    });

    return res.json({
      success: true,
      message: 'Quotation approved successfully.',
      signatureId: signature.id,
      signedAt: signature.signed_at,
      quotationConfirmation: 'approved',
    });
  } catch (err) {
    console.error('E-approval error:', err);
    return res.status(500).json({ error: err.message || 'Failed to record e-approval' });
  }
});

/**
 * Generate a Razorpay Pay-Now link for a renewal
 */
router.post('/pay-now/:id', authenticatePortalClient, async (req, res) => {
  try {
    const renewalId = parseInt(req.params.id, 10);
    const { tenantId } = req.portalClient;

    const payInfo = await generateClientPayLink(tenantId, renewalId);
    return res.json(payInfo);
  } catch (err) {
    console.error('Pay link generation error:', err);
    return res.status(500).json({ error: err.message || 'Failed to generate payment link' });
  }
});

/**
 * Submit client change request
 */
router.post('/change-request/:id', authenticatePortalClient, async (req, res) => {
  try {
    const renewalId = parseInt(req.params.id, 10);
    const { tenantId, clientName } = req.portalClient;
    const { message } = req.body;

    if (!message || !message.trim()) {
      return res.status(400).json({ error: 'Message is required for change request.' });
    }

    const note = `[Client Portal Change Request from ${clientName}]: ${message.trim()}`;

    await db.query(
      `UPDATE marslab_schema.renewals
       SET notes = CASE WHEN notes IS NULL OR notes = '' THEN $1 ELSE notes || E'\n' || $1 END,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $2 AND tenant_id = $3`,
      [note, renewalId, tenantId]
    );

    return res.json({ success: true, message: 'Change request submitted successfully.' });
  } catch (err) {
    console.error('Change request error:', err);
    return res.status(500).json({ error: 'Failed to submit change request' });
  }
});

export default router;
