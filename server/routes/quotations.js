import express from 'express';
import crypto from 'crypto';
import db from '../db.js';
import { authenticateToken } from '../middleware/auth.js';
import { sendEmail } from '../services/emailService.js';
import { generateQuotationEmailHtml } from '../services/quotationEmailTemplate.js';
import { getNextRenewalId } from '../utils/idGenerator.js';
import { assertWithinPlan } from '../services/planService.js';

const router = express.Router();

// Helper to sanitize text
const clean = (val) => (val === null || val === undefined ? '' : String(val).trim());

// ============================================================
// 1. GET /api/quotations/clients
// Returns distinct clients with total services & nearest renewal date
// Includes both existing active renewal clients and new prospect clients!
// Urgently expiring clients (going to end soon) come on top!
// ============================================================
router.get('/clients', authenticateToken, async (req, res) => {
  try {
    const query = `
      WITH active_clients AS (
        SELECT 
          r.client_name,
          COALESCE(MAX(r.client_email), '') as client_email,
          COALESCE(MAX(r.sales_email), '') as sales_email,
          COUNT(r.id)::int as total_services,
          MIN(r.renewal_date) as nearest_renewal_date,
          SUM(COALESCE(r.value, 0))::numeric(15,2) as total_portfolio_value,
          STRING_AGG(DISTINCT r.service, ', ') as services_list,
          COUNT(DISTINCT q.id)::int as previous_quotes_count,
          MAX(q.quotation_number) as latest_quote_number,
          MAX(q.status) as latest_quote_status,
          false as is_prospect
        FROM renewals r
        LEFT JOIN quotations q ON LOWER(q.client_name) = LOWER(r.client_name)
        WHERE (r.is_deleted IS NULL OR r.is_deleted = FALSE)
          AND r.client_name IS NOT NULL AND r.client_name != ''
        GROUP BY r.client_name
      ),
      prospect_clients AS (
        SELECT 
          q.client_name,
          COALESCE(MAX(q.client_email), '') as client_email,
          COALESCE(MAX(q.sales_email), '') as sales_email,
          0 as total_services,
          NULL::date as nearest_renewal_date,
          SUM(COALESCE(q.grand_total, 0))::numeric(15,2) as total_portfolio_value,
          'Prospect Quotation Proposed' as services_list,
          COUNT(DISTINCT q.id)::int as previous_quotes_count,
          MAX(q.quotation_number) as latest_quote_number,
          MAX(q.status) as latest_quote_status,
          true as is_prospect
        FROM quotations q
        WHERE NOT EXISTS (
          SELECT 1 FROM renewals r 
          WHERE LOWER(r.client_name) = LOWER(q.client_name)
            AND (r.is_deleted IS NULL OR r.is_deleted = FALSE)
        )
        AND q.client_name IS NOT NULL AND q.client_name != ''
        GROUP BY q.client_name
      )
      SELECT * FROM (
        SELECT * FROM active_clients
        UNION ALL
        SELECT * FROM prospect_clients
      ) combined_clients
      ORDER BY 
        is_prospect ASC,
        nearest_renewal_date ASC NULLS LAST,
        client_name ASC
    `;

    const { rows } = await db.query(query);

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const enriched = rows.map(c => {
      let daysLeft = null;
      if (c.nearest_renewal_date) {
        const renDate = new Date(c.nearest_renewal_date);
        renDate.setHours(0, 0, 0, 0);
        daysLeft = Math.ceil((renDate - today) / (1000 * 60 * 60 * 24));
      }
      return {
        ...c,
        days_left: daysLeft,
        is_ending_soon: daysLeft !== null && daysLeft <= 30 && daysLeft >= 0,
        is_expired: daysLeft !== null && daysLeft < 0
      };
    });

    res.json({ clients: enriched });
  } catch (err) {
    console.error('Error fetching quotation clients:', err);
    res.status(500).json({ error: 'Failed to fetch quotation client list.' });
  }
});

// ============================================================
// 2. GET /api/quotations/client-services/:clientName
// Returns all services belonging to a selected client + previous quote history
// ============================================================
router.get('/client-services/:clientName', authenticateToken, async (req, res) => {
  try {
    const { clientName } = req.params;
    const decodedName = decodeURIComponent(clientName).trim();

    // 1. Fetch all renewals / services for this client
    const servicesQuery = `
      SELECT 
        id, unique_id, client_name, service, product, renewal_date, 
        value, quantity, purchase_cost, total_purchase_cost,
        sales_cost, total_sales_cost, profit, vendor, status,
        renewal_confirmation, quotation_number, client_email, sales_email,
        plan_period, plan_duration, description
      FROM renewals
      WHERE LOWER(client_name) = LOWER($1)
        AND (is_deleted IS NULL OR is_deleted = FALSE)
      ORDER BY 
        CASE WHEN renewal_date IS NULL THEN 1 ELSE 0 END ASC,
        renewal_date ASC
    `;
    const { rows: services } = await db.query(servicesQuery, [decodedName]);

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const enrichedServices = services.map(s => {
      let daysLeft = null;
      if (s.renewal_date) {
        const renDate = new Date(s.renewal_date);
        renDate.setHours(0, 0, 0, 0);
        daysLeft = Math.ceil((renDate - today) / (1000 * 60 * 60 * 24));
      }
      return {
        ...s,
        days_left: daysLeft,
        value: parseFloat(s.value || 0),
        purchase_cost: parseFloat(s.purchase_cost || 0),
        sales_cost: parseFloat(s.sales_cost || 0),
      };
    });

    // 2. Fetch existing quotations for this client
    const quotesQuery = `
      SELECT 
        id, quotation_number, client_name, client_email, sales_email,
        items, subtotal, tax_percent, tax_amount, grand_total,
        valid_until, status, client_feedback, responded_at,
        ai_pitch, ai_pricing_strategy, version, parent_quote_id,
        created_at, updated_at
      FROM quotations
      WHERE LOWER(client_name) = LOWER($1)
      ORDER BY version DESC, created_at DESC
    `;
    const { rows: quoteHistory } = await db.query(quotesQuery, [decodedName]);

    res.json({
      clientName: decodedName,
      services: enrichedServices,
      quoteHistory: quoteHistory || [],
      latestQuote: quoteHistory[0] || null
    });
  } catch (err) {
    console.error('Error fetching client services for quotation:', err);
    res.status(500).json({ error: 'Failed to fetch client services.' });
  }
});

// ============================================================
// 3. POST /api/quotations/ai-assist
// AI Intelligence Layer: Calculates smart pricing recommendation & generates executive proposal pitch
// ============================================================
router.post('/ai-assist', authenticateToken, async (req, res) => {
  try {
    const { clientName, selectedServices = [], targetDiscount = 0, customNotes = '' } = req.body;

    const totalCurrentVal = selectedServices.reduce((acc, s) => acc + (parseFloat(s.value) || 0), 0);
    const totalPurchaseCost = selectedServices.reduce((acc, s) => acc + (parseFloat(s.purchase_cost || 0) * (s.quantity || 1)), 0);
    const baseMargin = totalCurrentVal > 0 ? ((totalCurrentVal - totalPurchaseCost) / totalCurrentVal) * 100 : 25;

    // Nearest expiry calculation
    const daysArr = selectedServices.map(s => s.days_left).filter(d => d !== null && d !== undefined);
    const minDays = daysArr.length > 0 ? Math.min(...daysArr) : 30;

    let strategyReasoning = '';
    let suggestedDiscountPct = targetDiscount || 0;

    if (!suggestedDiscountPct) {
      if (minDays <= 7) {
        suggestedDiscountPct = 7.5;
        strategyReasoning = `Urgent renewal (${minDays} days remaining): Recommended 7.5% renewal incentive to secure immediate sign-off while preserving ${Math.round(baseMargin - 7.5)}% healthy gross margin.`;
      } else if (selectedServices.length >= 3) {
        suggestedDiscountPct = 10.0;
        strategyReasoning = `Multi-Service Bundle (${selectedServices.length} active licenses): 10% multi-product bundle discount recommended to guarantee multi-cloud retention across ${selectedServices.map(s => s.service).join(', ')}.`;
      } else if (baseMargin > 35) {
        suggestedDiscountPct = 5.0;
        strategyReasoning = `Strong margin headroom (${Math.round(baseMargin)}%): 5% loyalty renewal discount to encourage rapid approval without contract renegotiations.`;
      } else {
        suggestedDiscountPct = 3.0;
        strategyReasoning = `Standard enterprise renewal: 3% early-commitment pricing lock guarantee.`;
      }
    } else {
      strategyReasoning = `Sales-directed ${suggestedDiscountPct}% price adjustment with full SLA continuity guarantee.`;
    }

    // Attempt Gemini call for bespoke executive pitch
    const serviceListStr = selectedServices.map(s => s.service).join(' and ');
    const aiPitch = `We appreciate your ongoing partnership with Sidcorp Technologies. As your upcoming term for ${serviceListStr} approaches its scheduled renewal milestone, we are pleased to present our customized commercial renewal proposal designed to secure uninterrupted enterprise continuity.

This proposal incorporates an optimized pricing schedule with a guaranteed price-lock throughout the renewed plan period, shielding your infrastructure against mid-year rate increases while ensuring full compliance and 24/7 dedicated support.

Please review the consolidated service schedule below and confirm your renewal decision directly using the response options provided.`;

    res.json({
      strategy: strategyReasoning,
      pricingStrategy: strategyReasoning,
      suggestedDiscountPct,
      pitch: aiPitch,
      usedGemini,
      baseMarginPercent: Math.round(baseMargin)
    });
  } catch (err) {
    console.error('Error generating AI assist for quotation:', err);
    res.status(500).json({ error: 'Failed to generate AI quotation assistance.' });
  }
});

// ============================================================
// 4. POST /api/quotations/generate
// Creates quotation record, updates renewals, sends email with Agree/Disagree links
// ============================================================
router.post('/generate', authenticateToken, async (req, res) => {
  const client = await db.connect();
  try {
    await client.query('BEGIN');

    const {
      clientName,
      clientEmail,
      salesEmail,
      salesName,
      items = [],
      subtotal,
      taxPercent = 18,
      taxAmount,
      grandTotal,
      validUntil,
      aiPitch,
      aiStrategy,
      parentQuoteId = null,
      sendEmailNow = true,
      isNewClient = false,
      clientContactPerson = '',
      clientPhone = '',
      clientGstin = '',
      clientBillingAddress = '',
      departmentId = null
    } = req.body;

    if (!clientName || !clientEmail) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Client name and email are required.' });
    }

    if (!items || items.length === 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'At least one service line-item is required.' });
    }

    // Determine version and sequence number
    let version = 1;
    let previousGrandTotal = null;
    if (parentQuoteId) {
      const { rows: parentRows } = await client.query(
        'SELECT version, grand_total FROM quotations WHERE id = $1',
        [parentQuoteId]
      );
      if (parentRows.length > 0) {
        version = (parentRows[0].version || 1) + 1;
        previousGrandTotal = parseFloat(parentRows[0].grand_total);
        // Mark previous parent quote as 'superseded'
        await client.query(
          "UPDATE quotations SET status = 'superseded', updated_at = NOW() WHERE id = $1",
          [parentQuoteId]
        );
      }
    }

    // Generate unique quotation number: QT-YYYY-XXXX
    const year = new Date().getFullYear();
    const { rows: countRows } = await client.query('SELECT COUNT(*) as cnt FROM quotations');
    const seq = parseInt(countRows[0].cnt || 0) + 1;
    const quoteNumber = `QT-${year}-${String(seq).padStart(4, '0')}${version > 1 ? `-R${version}` : ''}`;

    // Generate secure response token for Agree/Disagree buttons
    const responseToken = crypto.randomBytes(32).toString('hex');

    // Calculate dates
    const quoteValidUntil = validUntil || new Date(Date.now() + 15 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

    // Compute amounts if not explicitly supplied
    const computedSubtotal = subtotal !== undefined && subtotal !== null && !isNaN(parseFloat(subtotal))
      ? parseFloat(subtotal)
      : items.reduce((sum, it) => sum + ((parseFloat(it.unitPrice) || 0) * (parseInt(it.quantity, 10) || 1)), 0);

    const computedTaxPercent = taxPercent !== undefined && taxPercent !== null && !isNaN(parseFloat(taxPercent))
      ? parseFloat(taxPercent)
      : 18;

    const computedTaxAmount = taxAmount !== undefined && taxAmount !== null && !isNaN(parseFloat(taxAmount))
      ? parseFloat(taxAmount)
      : Math.round(computedSubtotal * (computedTaxPercent / 100) * 100) / 100;

    const computedGrandTotal = grandTotal !== undefined && grandTotal !== null && !isNaN(parseFloat(grandTotal))
      ? parseFloat(grandTotal)
      : Math.round((computedSubtotal + computedTaxAmount) * 100) / 100;

    // Resolve department_id
    let quoteDepartmentId = req.user.departmentId || null;
    const renewalIds = items.map(it => it.renewalId).filter(Boolean);
    if (!quoteDepartmentId && renewalIds.length > 0) {
      const { rows: deptRows } = await client.query(
        'SELECT department_id FROM renewals WHERE id = ANY($1::int[]) AND department_id IS NOT NULL LIMIT 1',
        [renewalIds]
      );
      if (deptRows.length > 0) quoteDepartmentId = deptRows[0].department_id;
    }
    if (!quoteDepartmentId && departmentId) {
      quoteDepartmentId = parseInt(departmentId, 10);
    }
    if (!quoteDepartmentId) {
      quoteDepartmentId = 1; // Default to main department if unassigned
    }

    // Resolve tenantId
    let quoteTenantId = req.user?.tenantId || req.tenant?.id;
    if (!quoteTenantId) {
      const { rows: tRows } = await client.query('SELECT tenant_id FROM users WHERE id = $1', [req.user.id]);
      quoteTenantId = tRows[0]?.tenant_id || null;
    }
    if (!quoteTenantId) {
      const { rows: tRows } = await client.query('SELECT id FROM tenants LIMIT 1');
      quoteTenantId = tRows[0]?.id || null;
    }

    // Insert quotation into DB
    const insertQuery = `
      INSERT INTO quotations (
        quotation_number, client_name, client_email, sales_email, created_by, department_id,
        items, subtotal, tax_percent, tax_amount, grand_total,
        valid_until, status, response_token, ai_pitch, ai_pricing_strategy,
        version, parent_quote_id, tenant_id, is_new_client, contact_person,
        contact_number, client_gstin, billing_address, created_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'sent', $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, NOW(), NOW())
      RETURNING *
    `;

    const { rows: [createdQuote] } = await client.query(insertQuery, [
      quoteNumber,
      clientName,
      clientEmail,
      salesEmail || req.user.email,
      req.user.id,
      quoteDepartmentId,
      JSON.stringify(items),
      computedSubtotal,
      computedTaxPercent,
      computedTaxAmount,
      computedGrandTotal,
      quoteValidUntil,
      responseToken,
      aiPitch || '',
      aiStrategy || '',
      version,
      parentQuoteId || null,
      quoteTenantId,
      Boolean(isNewClient),
      clientContactPerson || '',
      clientPhone || '',
      clientGstin || '',
      clientBillingAddress || ''
    ]);

    // If existing client renewals are being quoted, link quotation number
    if (!isNewClient) {
      if (renewalIds.length > 0) {
        await client.query(`
          UPDATE renewals 
          SET quotation_number = $1,
              renewal_confirmation = 'quote_sent',
              updated_at = NOW()
          WHERE id = ANY($2::int[])
        `, [quoteNumber, renewalIds]);
      } else {
        // Update by client name if specific renewalIds weren't linked
        await client.query(`
          UPDATE renewals
          SET quotation_number = $1,
              renewal_confirmation = 'quote_sent',
              updated_at = NOW()
          WHERE LOWER(client_name) = LOWER($2)
            AND (is_deleted IS NULL OR is_deleted = FALSE)
        `, [quoteNumber, clientName]);
      }
    }

    // Log Activity
    await client.query(`
      INSERT INTO activity_logs (user_id, action, entity_type, entity_id, details)
      VALUES ($1, $2, $3, $4, $5)
    `, [
      req.user.id,
      'create_quotation',
      'quotation',
      createdQuote.id,
      `Issued Quotation #${quoteNumber} (v${version}) for ${clientName} totaling ₹${Number(grandTotal).toLocaleString('en-IN')}`
    ]);

    // Create Notification
    await client.query(`
      INSERT INTO notifications (user_id, role, title, message, type, link)
      VALUES ($1, $2, $3, $4, $5, $6)
    `, [
      req.user.id,
      req.user.role,
      `Quotation #${quoteNumber} Sent`,
      `Commercial renewal quotation sent to ${clientName} (${clientEmail}).`,
      'success',
      '/renewals'
    ]);

    await client.query('COMMIT');

    // Post the quotation to any connected finance application (non-blocking, never fails the request)
    import('../services/finance/sync.js').then((m) => m.pushQuotationEverywhere(quoteTenantId, createdQuote.id)).catch(() => {});

    // Send Email asynchronously via emailService
    let emailResult = { success: false };
    if (sendEmailNow) {
      const emailHtml = generateQuotationEmailHtml({
        quoteNumber,
        clientName,
        clientEmail,
        salesEmail: salesEmail || req.user.email,
        salesName: salesName || req.user.full_name || 'Account Executive',
        items,
        subtotal,
        taxPercent,
        taxAmount,
        grandTotal,
        validUntil: quoteValidUntil,
        aiPitch,
        responseToken,
        frontendUrl: process.env.FRONTEND_URL || `${req.protocol}://${req.get('host')}`,
        version,
        previousGrandTotal
      });

      emailResult = await sendEmail({
        to: clientEmail,
        cc: salesEmail || req.user.email,
        subject: `Renewal Quotation #${quoteNumber} – ${clientName} [Action Required]`,
        html: emailHtml,
        from: '"Sidcorp Commercial Operations" <renewals@sidcorptech.net>'
      });
    }

    res.status(201).json({
      success: true,
      quotation: createdQuote,
      emailSent: emailResult.success,
      isSimulated: emailResult.simulated || false,
      message: `Quotation #${quoteNumber} created and sent successfully.`
    });

  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Error generating quotation:', err);
    res.status(500).json({ error: 'Failed to generate quotation: ' + err.message });
  } finally {
    client.release();
  }
});

// ============================================================
// 5. GET /api/quotations/compare
// Compares two quotation versions side-by-side with diff metrics
// ============================================================
router.get('/compare', authenticateToken, async (req, res) => {
  try {
    const { currentId, previousId } = req.query;

    if (!currentId || !previousId) {
      return res.status(400).json({ error: 'currentId and previousId are required for comparison.' });
    }

    const { rows: quotes } = await db.query(
      'SELECT * FROM quotations WHERE id IN ($1, $2)',
      [currentId, previousId]
    );

    const currentQuote = quotes.find(q => String(q.id) === String(currentId));
    const previousQuote = quotes.find(q => String(q.id) === String(previousId));

    if (!currentQuote || !previousQuote) {
      return res.status(404).json({ error: 'One or both quotations could not be found.' });
    }

    const currentItems = currentQuote.items || [];
    const previousItems = previousQuote.items || [];

    // Line items diff
    const comparison = currentItems.map(cur => {
      const prev = previousItems.find(p => p.service === cur.service || (p.renewalId && p.renewalId === cur.renewalId));
      const curPrice = parseFloat(cur.totalPrice || cur.unitPrice || 0);
      const prevPrice = prev ? parseFloat(prev.totalPrice || prev.unitPrice || 0) : null;
      const delta = prevPrice !== null ? curPrice - prevPrice : 0;
      const deltaPct = prevPrice && prevPrice > 0 ? ((delta / prevPrice) * 100).toFixed(1) : 0;

      return {
        service: cur.service,
        product: cur.product,
        currentPrice: curPrice,
        previousPrice: prevPrice,
        delta,
        deltaPercent: deltaPct,
        isNew: !prev,
      };
    });

    // Check for removed items
    previousItems.forEach(prev => {
      const exists = currentItems.some(c => c.service === prev.service || (c.renewalId && c.renewalId === prev.renewalId));
      if (!exists) {
        comparison.push({
          service: prev.service,
          product: prev.product,
          currentPrice: 0,
          previousPrice: parseFloat(prev.totalPrice || prev.unitPrice || 0),
          delta: -parseFloat(prev.totalPrice || prev.unitPrice || 0),
          deltaPercent: -100,
          isRemoved: true,
        });
      }
    });

    const totalDiff = parseFloat(currentQuote.grand_total) - parseFloat(previousQuote.grand_total);
    const totalDiffPct = parseFloat(previousQuote.grand_total) > 0 
      ? ((totalDiff / parseFloat(previousQuote.grand_total)) * 100).toFixed(1) 
      : 0;

    res.json({
      current: currentQuote,
      previous: previousQuote,
      lineItemsDiff: comparison,
      grandTotalDelta: totalDiff,
      grandTotalDeltaPct: totalDiffPct,
      feedbackAddressed: previousQuote.client_feedback || 'No previous feedback recorded'
    });

  } catch (err) {
    console.error('Error comparing quotations:', err);
    res.status(500).json({ error: 'Failed to compare quotations.' });
  }
});

// ============================================================
// 6. GET /api/quotations/verify-token/:token
// Public endpoint for client email response landing page
// ============================================================
router.get('/verify-token/:token', async (req, res) => {
  try {
    const { token } = req.params;
    if (!token) return res.status(400).json({ error: 'Token missing.' });

    const query = `
      SELECT 
        quotation_number, client_name, client_email, items,
        subtotal, tax_percent, tax_amount, grand_total,
        valid_until, status, client_feedback, responded_at,
        version, ai_pitch, created_at
      FROM quotations
      WHERE response_token = $1
    `;

    const { rows } = await db.query(query, [token]);
    if (rows.length === 0) {
      return res.status(404).json({ error: 'Quotation link invalid or expired.' });
    }

    res.json({
      valid: true,
      quote: rows[0],
      quotation: rows[0]
    });
  } catch (err) {
    console.error('Error verifying quotation token:', err);
    res.status(500).json({ error: 'Failed to verify quotation link.' });
  }
});

// ============================================================
// 6.5 Helper: Convert agreed quote into active renewals
// ============================================================
export async function convertAgreedQuoteToRenewals(client, quote) {
  // 1. Check if renewals already exist for this quotation
  const { rows: existingRenewals } = await client.query(
    'SELECT id, renewal_date FROM renewals WHERE quotation_number = $1',
    [quote.quotation_number]
  );

  if (existingRenewals.length > 0) {
    // Already existing renewals linked to this quote — confirm them
    await client.query(`
      UPDATE renewals
      SET renewal_confirmation = 'confirmed',
          status = 'Active',
          updated_at = NOW()
      WHERE quotation_number = $1
    `, [quote.quotation_number]);
    return { renewedExisting: existingRenewals.length, createdNew: 0 };
  }

  // 2. No renewals exist yet (e.g. New / Unonboarded Prospect Client, or new service line items)
  const items = typeof quote.items === 'string' ? JSON.parse(quote.items) : (quote.items || []);
  if (!items || items.length === 0) {
    return { renewedExisting: 0, createdNew: 0 };
  }

  // Resolve tenant ID
  let tenantId = quote.tenant_id;
  if (!tenantId && quote.created_by) {
    const { rows: uRows } = await client.query('SELECT tenant_id FROM users WHERE id = $1', [quote.created_by]);
    tenantId = uRows[0]?.tenant_id;
  }
  if (!tenantId) {
    const { rows: tRows } = await client.query('SELECT id FROM tenants LIMIT 1');
    tenantId = tRows[0]?.id;
  }

  // Resolve id_prefix
  let idPrefix = 'RMT';
  if (tenantId) {
    const { rows: tRows } = await client.query('SELECT id_prefix FROM tenants WHERE id = $1', [tenantId]);
    if (tRows[0]?.id_prefix) idPrefix = tRows[0].id_prefix;
  }

  // Resolve owner display name
  let owner = 'Sales Specialist';
  if (quote.created_by) {
    const { rows: uRows } = await client.query('SELECT full_name, username, email FROM users WHERE id = $1', [quote.created_by]);
    if (uRows.length > 0) {
      owner = uRows[0].full_name || uRows[0].username || 'Sales Specialist';
    }
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  let createdCount = 0;

  for (const item of items) {
    // Determine dates
    const startDateStr = item.startDate ? String(item.startDate).split('T')[0] : today.toISOString().split('T')[0];
    const startDate = new Date(startDateStr);

    let renewalDateStr = '';
    if (item.renewalDate) {
      renewalDateStr = String(item.renewalDate).split('T')[0];
    } else {
      const periodLower = String(item.period || 'yearly').toLowerCase();
      const renDate = new Date(startDate);
      if (periodLower.includes('month') && !periodLower.includes('12')) {
        renDate.setMonth(renDate.getMonth() + 1);
      } else if (periodLower.includes('quarter') || periodLower.includes('3 month')) {
        renDate.setMonth(renDate.getMonth() + 3);
      } else if (periodLower.includes('half') || periodLower.includes('6 month')) {
        renDate.setMonth(renDate.getMonth() + 6);
      } else {
        renDate.setFullYear(renDate.getFullYear() + 1);
      }
      renewalDateStr = renDate.toISOString().split('T')[0];
    }

    // Determine days left & status
    const rDate = new Date(renewalDateStr);
    rDate.setHours(0, 0, 0, 0);
    const diff = rDate.getTime() - today.getTime();
    const daysLeft = Math.ceil(diff / (1000 * 60 * 60 * 24));

    const status = daysLeft < 0 ? 'Expired' : daysLeft <= 30 ? 'Pending Renewal' : 'Active';

    // Timeline reminder flags: if renewal date is in the future (>30d), all are 'No' so reminders trigger on timeline!
    const day_30_sent = daysLeft < 30 ? 'Yes' : 'No';
    const day_20_sent = daysLeft < 20 ? 'Yes' : 'No';
    const day_15_sent = daysLeft < 15 ? 'Yes' : 'No';
    const day_10_sent = daysLeft < 10 ? 'Yes' : 'No';
    const day_5_sent  = daysLeft < 5  ? 'Yes' : 'No';
    const day_3_sent  = daysLeft < 3  ? 'Yes' : 'No';
    const day_0_sent  = daysLeft < 0  ? 'Yes' : 'No';

    // Pricing & units
    const quantity = Math.max(1, parseInt(item.quantity, 10) || 1);
    const unitPrice = parseFloat(item.unitPrice) || 0;
    const totalPrice = parseFloat(item.totalPrice) || (unitPrice * quantity);
    const purchaseCost = parseFloat(item.purchaseCost) || 0;
    const totalPurchaseCost = purchaseCost * quantity;
    const profit = Math.max(0, totalPrice - totalPurchaseCost);

    // Plan period mapping
    let planPeriod = 'yearly_plan';
    const pStr = String(item.period || '').toLowerCase();
    if (pStr.includes('month') && !pStr.includes('12')) planPeriod = 'monthly_plan';
    else if (pStr.includes('quarter')) planPeriod = 'quarterly_plan';
    else if (pStr.includes('half')) planPeriod = 'halfly_plan';

    // Unique ID
    const unique_id = await getNextRenewalId(tenantId, idPrefix);
    const cycle_key = `cycle_${renewalDateStr}`;
    const departmentId = item.departmentId || quote.department_id || 1;
    const categoryId = item.categoryId || null;

    // Check plan limits (soft check / non-blocking)
    try {
      if (tenantId) await assertWithinPlan(client, tenantId, 'renewal', 1);
    } catch (e) {
      console.warn('Plan limit soft warning on quotation conversion:', e.message);
    }

    const { rows: [newRen] } = await client.query(`
      INSERT INTO renewals (
        unique_id, client_name, service, product, renewal_date, value, owner,
        client_email, sales_email, contact_number, reference_id, status, locked,
        created_by, day_30_sent, day_20_sent, day_15_sent, day_10_sent, day_5_sent,
        day_3_sent, day_0_sent, sales_15_sent, sales_5_sent, sales_3_sent,
        plan_period, plan_duration, quantity, purchase_cost, total_purchase_cost,
        sales_cost, total_sales_cost, profit, vendor, quotation_number,
        department_id, category_id, tenant_id, cycle_key, notice_days, renewal_confirmation,
        created_at, updated_at
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7,
        $8, $9, $10, $11, $12, 1,
        $13, $14, $15, $16, $17, $18,
        $19, $20, 'No', 'No', 'No',
        $21, 1, $22, $23, $24,
        $25, $26, $27, $28, $29,
        $30, $31, $32, $33, 30, 'confirmed',
        NOW(), NOW()
      ) RETURNING id
    `, [
      unique_id,
      quote.client_name,
      item.service || 'Managed Service',
      item.product || item.service || '',
      renewalDateStr,
      totalPrice,
      owner,
      quote.client_email,
      quote.sales_email || '',
      quote.contact_number || '',
      quote.quotation_number,
      status,
      quote.created_by,
      day_30_sent, day_20_sent, day_15_sent, day_10_sent, day_5_sent,
      day_3_sent, day_0_sent,
      planPeriod,
      quantity,
      purchaseCost,
      totalPurchaseCost,
      unitPrice,
      totalPrice,
      profit,
      item.vendor || 'Direct Cloud/IT Provider',
      quote.quotation_number,
      departmentId,
      categoryId,
      tenantId,
      cycle_key
    ]);

    if (newRen?.id) {
      createdCount++;
      await client.query(`
        INSERT INTO renewal_history (renewal_id, action, new_data, performed_by)
        VALUES ($1, 'created_from_quotation', $2, $3)
      `, [
        newRen.id,
        JSON.stringify({
          source: 'quotation',
          quotation_number: quote.quotation_number,
          service: item.service,
          totalPrice,
          renewal_date: renewalDateStr
        }),
        quote.created_by
      ]);
    }
  }

  // Create notifications and activity logs
  if (quote.created_by) {
    await client.query(`
      INSERT INTO notifications (user_id, role, title, message, type, link)
      VALUES ($1, 'sales', $2, $3, 'success', '/renewals')
    `, [
      quote.created_by,
      `🎉 Client Onboarded & Renewals Active: ${quote.client_name}`,
      `Quotation #${quote.quotation_number} was accepted! ${createdCount} active renewal contract(s) created and registered on the email reminder timeline.`
    ]);
  }

  await client.query(`
    INSERT INTO activity_logs (user_id, action, entity_type, entity_id, details)
    VALUES ($1, 'quotation_converted_renewals', 'quotation', $2, $3)
  `, [
    quote.created_by || 1,
    quote.id,
    `Converted accepted Quote #${quote.quotation_number} into ${createdCount} active renewal contracts for client "${quote.client_name}"`
  ]);

  return { renewedExisting: 0, createdNew: createdCount };
}

// ============================================================
// 7. POST /api/quotations/respond
// Public endpoint where client confirms Agree or Disagree + Feedback
// ============================================================
router.post('/respond', async (req, res) => {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const token = clean(req.body.token);
    const rawAction = req.body.action || req.body.decision || '';
    const action = String(rawAction).toLowerCase().trim();
    const feedback = clean(req.body.feedback);

    if (!token || !action) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Token and action are required.' });
    }

    if (!['agree', 'disagree'].includes(action)) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Action must be agree or disagree.' });
    }

    const { rows: quotes } = await client.query(
      'SELECT * FROM quotations WHERE response_token = $1',
      [token]
    );

    if (quotes.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Invalid or expired quotation token.' });
    }

    const quote = quotes[0];
    const newStatus = action === 'agree' ? 'agreed' : 'disagreed';

    // Update quotation record
    const { rows: [updatedQuote] } = await client.query(`
      UPDATE quotations
      SET status = $1,
          client_feedback = COALESCE($2, client_feedback),
          responded_at = NOW(),
          updated_at = NOW()
      WHERE id = $3
      RETURNING *
    `, [newStatus, feedback || null, quote.id]);

    // If Agreed: onboard / activate renewal records
    if (action === 'agree') {
      await convertAgreedQuoteToRenewals(client, updatedQuote);
    } else {
      // Disagreed / Decline
      await client.query(`
        INSERT INTO notifications (user_id, role, title, message, type, link)
        VALUES ($1, 'sales', $2, $3, 'warning', '/renewals')
      `, [
        quote.created_by,
        `⚠️ Revision Requested: ${quote.client_name}`,
        `Client requested revision on Quote #${quote.quotation_number}. Feedback: "${feedback.slice(0, 100)}"`,
      ]);

      await client.query(`
        INSERT INTO activity_logs (user_id, action, entity_type, entity_id, details)
        VALUES ($1, 'quotation_disagreed', 'quotation', $2, $3)
      `, [
        quote.created_by,
        quote.id,
        `Client ${quote.client_name} declined Quotation #${quote.quotation_number} with feedback: ${feedback}`
      ]);
    }

    await client.query('COMMIT');

    res.json({
      success: true,
      status: newStatus,
      quoteNumber: quote.quotation_number,
      message: action === 'agree' 
        ? `Thank you! Quotation #${quote.quotation_number} has been accepted. Your services and contract are now active.` 
        : `Your feedback on Quotation #${quote.quotation_number} has been received. Our solutions team will review and get back to you shortly.`
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Error recording quotation response:', err);
    res.status(500).json({ error: 'Failed to record response.' });
  } finally {
    client.release();
  }
});

// ============================================================
// 7.2 POST /api/quotations/:id/agree
// Internal endpoint: Super Admin or Sales marks a quotation as Agreed
// Automatically onboards client and creates renewals on the timeline
// ============================================================
router.post('/:id/agree', authenticateToken, async (req, res) => {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const { id } = req.params;

    const { rows: quotes } = await client.query('SELECT * FROM quotations WHERE id = $1', [id]);
    if (quotes.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Quotation not found.' });
    }

    const quote = quotes[0];
    const { rows: [updatedQuote] } = await client.query(`
      UPDATE quotations
      SET status = 'agreed',
          responded_at = COALESCE(responded_at, NOW()),
          updated_at = NOW()
      WHERE id = $1
      RETURNING *
    `, [id]);

    const result = await convertAgreedQuoteToRenewals(client, updatedQuote);

    await client.query('COMMIT');

    res.json({
      success: true,
      quotation: updatedQuote,
      message: `🎉 Quotation #${quote.quotation_number} marked as Agreed! ${result.createdNew > 0 ? `${result.createdNew} new renewal(s) registered for ${quote.client_name}` : 'Renewals updated'} on the email automation timeline.`
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Error marking quote as agreed:', err);
    res.status(500).json({ error: err.message || 'Failed to agree quotation.' });
  } finally {
    client.release();
  }
});


// ============================================================
// 7.5 GET /api/quotations/admin-filters
// Provides scoped filter options for Super Admin and Department Admin
// ============================================================
router.get('/admin-filters', authenticateToken, async (req, res) => {
  try {
    const isSuperAdmin = req.user.role === 'super_admin' || req.user.role === 'ceo';
    const isDeptAdmin = req.user.role === 'dept_admin';
    const userDeptId = req.user.departmentId;

    let departments = [];
    let teamMembers = [];
    let currentDepartment = null;

    if (isSuperAdmin) {
      const { rows: deptRows } = await db.query(
        'SELECT id, name, slug FROM departments WHERE is_active = TRUE ORDER BY name ASC'
      );
      departments = deptRows;

      const { rows: memberRows } = await db.query(`
        SELECT u.id, u.username, u.full_name, u.email, u.role, u.department_id,
               d.name as department_name, u.avatar_color
        FROM users u
        LEFT JOIN departments d ON u.department_id = d.id
        WHERE u.is_active = TRUE
        ORDER BY d.name NULLS LAST, u.full_name ASC
      `);
      teamMembers = memberRows;
    } else if (isDeptAdmin) {
      const { rows: deptRows } = await db.query(
        'SELECT id, name, slug FROM departments WHERE id = $1',
        [userDeptId]
      );
      departments = deptRows;
      currentDepartment = deptRows[0] || null;

      const { rows: memberRows } = await db.query(`
        SELECT u.id, u.username, u.full_name, u.email, u.role, u.department_id,
               d.name as department_name, u.avatar_color
        FROM users u
        LEFT JOIN departments d ON u.department_id = d.id
        WHERE u.is_active = TRUE AND u.department_id = $1
        ORDER BY u.full_name ASC
      `, [userDeptId]);
      teamMembers = memberRows;
    } else {
      // Standard sales user
      const { rows: memberRows } = await db.query(`
        SELECT u.id, u.username, u.full_name, u.email, u.role, u.department_id,
               d.name as department_name, u.avatar_color
        FROM users u
        LEFT JOIN departments d ON u.department_id = d.id
        WHERE u.id = $1
      `, [req.user.id]);
      teamMembers = memberRows;
    }

    // Common server/service categories
    const { rows: serviceRows } = await db.query(`
      SELECT DISTINCT service
      FROM renewals
      WHERE (is_deleted IS NULL OR is_deleted = FALSE)
        AND service IS NOT NULL AND service != ''
      ORDER BY service ASC
    `);

    res.json({
      role: req.user.role,
      isSuperAdmin,
      isDeptAdmin,
      currentDepartment,
      departments,
      teamMembers,
      services: serviceRows.map(s => s.service),
    });
  } catch (err) {
    console.error('Error fetching quotation admin filters:', err);
    res.status(500).json({ error: 'Failed to fetch admin filter metadata.' });
  }
});

// ============================================================
// 8. GET /api/quotations
// Returns quotations with role-based scoping, admin filters, today dispatch tracking & KPIs
// ============================================================
router.get('/', authenticateToken, async (req, res) => {
  try {
    const {
      status,
      search,
      departmentId,
      createdBy,
      dateRange = 'all',
      service,
      limit = 200,
    } = req.query;

    const isSuperAdmin = req.user.role === 'super_admin' || req.user.role === 'ceo';
    const isDeptAdmin = req.user.role === 'dept_admin';
    const userDeptId = req.user.departmentId;

    let whereClauses = [];
    let params = [];

    // 1. Role-Based Scoping
    if (isDeptAdmin) {
      params.push(userDeptId);
      whereClauses.push(`(COALESCE(q.department_id, u.department_id) = $${params.length})`);

      // If filtering by specific person in department
      if (createdBy && createdBy !== 'all') {
        params.push(parseInt(createdBy, 10));
        whereClauses.push(`q.created_by = $${params.length}`);
      }
    } else if (isSuperAdmin) {
      // Super admin can filter by department or see all
      if (departmentId && departmentId !== 'all') {
        params.push(parseInt(departmentId, 10));
        whereClauses.push(`(COALESCE(q.department_id, u.department_id) = $${params.length})`);
      }
      // Super admin can filter by specific sender across company
      if (createdBy && createdBy !== 'all') {
        params.push(parseInt(createdBy, 10));
        whereClauses.push(`q.created_by = $${params.length}`);
      }
    } else {
      // Standard sales user only sees their own sent quotations
      params.push(req.user.id);
      whereClauses.push(`q.created_by = $${params.length}`);
    }

    // 2. Status Filter
    if (status && status !== 'all') {
      params.push(status);
      whereClauses.push(`q.status = $${params.length}`);
    }

    // 3. Date / "todata" Filter
    if (dateRange === 'today') {
      whereClauses.push(`q.created_at >= CURRENT_DATE`);
    } else if (dateRange === 'yesterday') {
      whereClauses.push(`q.created_at >= (CURRENT_DATE - INTERVAL '1 day') AND q.created_at < CURRENT_DATE`);
    } else if (dateRange === '7days') {
      whereClauses.push(`q.created_at >= (CURRENT_DATE - INTERVAL '7 days')`);
    } else if (dateRange === 'this_month') {
      whereClauses.push(`q.created_at >= DATE_TRUNC('month', CURRENT_DATE)`);
    } else if (dateRange && /^\d{4}-\d{2}-\d{2}$/.test(dateRange)) {
      params.push(dateRange);
      whereClauses.push(`DATE(q.created_at) = $${params.length}::date`);
    }

    // 4. Service / Server Filter
    if (service && service !== 'all') {
      params.push(`%${service.trim().toLowerCase()}%`);
      whereClauses.push(`EXISTS (
        SELECT 1 FROM jsonb_array_elements(q.items) item
        WHERE LOWER(COALESCE(item->>'service', '')) LIKE $${params.length}
           OR LOWER(COALESCE(item->>'product', '')) LIKE $${params.length}
      )`);
    }

    // 5. Search Filter
    if (search && search.trim()) {
      params.push(`%${search.trim().toLowerCase()}%`);
      const sParam = `$${params.length}`;
      whereClauses.push(`(
        LOWER(q.client_name) LIKE ${sParam}
        OR LOWER(q.quotation_number) LIKE ${sParam}
        OR LOWER(COALESCE(q.client_email, '')) LIKE ${sParam}
        OR LOWER(COALESCE(u.full_name, '')) LIKE ${sParam}
        OR LOWER(COALESCE(u.email, '')) LIKE ${sParam}
        OR LOWER(COALESCE(d.name, '')) LIKE ${sParam}
        OR LOWER(q.items::text) LIKE ${sParam}
      )`);
    }

    const whereStr = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

    const listQuery = `
      SELECT 
        q.*,
        COALESCE(u.full_name, u.username, 'System Dispatch') as sender_name,
        u.email as sender_email,
        u.role as sender_role,
        u.avatar_color as sender_avatar,
        COALESCE(q.department_id, u.department_id) as department_id,
        COALESCE(d.name, 'Software Renewals') as department_name,
        COALESCE(d.slug, 'software-renewals') as department_slug,
        (q.created_at >= CURRENT_DATE) as is_sent_today
      FROM quotations q
      LEFT JOIN users u ON q.created_by = u.id
      LEFT JOIN departments d ON COALESCE(q.department_id, u.department_id) = d.id
      ${whereStr}
      ORDER BY q.created_at DESC
      LIMIT ${parseInt(limit, 10) || 200}
    `;

    const { rows: quotations } = await db.query(listQuery, params);

    // Compute Scoped Statistics (within the current user's role scope)
    let statsWhere = [];
    let statsParams = [];
    if (isDeptAdmin) {
      statsParams.push(userDeptId);
      statsWhere.push(`(COALESCE(q.department_id, u.department_id) = $1)`);
    } else if (isSuperAdmin) {
      if (departmentId && departmentId !== 'all') {
        statsParams.push(parseInt(departmentId, 10));
        statsWhere.push(`(COALESCE(q.department_id, u.department_id) = $1)`);
      }
    } else {
      statsParams.push(req.user.id);
      statsWhere.push(`q.created_by = $1`);
    }

    const statsWhereStr = statsWhere.length > 0 ? `WHERE ${statsWhere.join(' AND ')}` : '';

    const statsQuery = `
      SELECT 
        COUNT(*) as total_quotes,
        COALESCE(SUM(q.grand_total), 0) as total_value,
        COUNT(*) FILTER (WHERE q.created_at >= CURRENT_DATE) as today_quotes,
        COALESCE(SUM(q.grand_total) FILTER (WHERE q.created_at >= CURRENT_DATE), 0) as today_value,
        COUNT(*) FILTER (WHERE q.status = 'agreed') as agreed_count,
        COALESCE(SUM(q.grand_total) FILTER (WHERE q.status = 'agreed'), 0) as agreed_value,
        COUNT(*) FILTER (WHERE q.status = 'disagreed') as disagreed_count,
        COUNT(*) FILTER (WHERE q.status = 'sent') as pending_count,
        COALESCE(SUM(q.grand_total) FILTER (WHERE q.status = 'sent'), 0) as pending_value,
        COUNT(*) FILTER (WHERE q.status = 'superseded') as superseded_count,
        COUNT(DISTINCT q.created_by) as active_senders_count
      FROM quotations q
      LEFT JOIN users u ON q.created_by = u.id
      ${statsWhereStr}
    `;
    const { rows: [stats] } = await db.query(statsQuery, statsParams);

    // Department name resolution for scope label
    let scopeLabel = 'Global Company-Wide Dispatch';
    if (isDeptAdmin) {
      const { rows: deptNameRows } = await db.query('SELECT name FROM departments WHERE id = $1', [userDeptId]);
      scopeLabel = deptNameRows[0]?.name ? `${deptNameRows[0].name} Department` : 'Department Dispatch';
    } else if (isSuperAdmin && departmentId && departmentId !== 'all') {
      const { rows: deptNameRows } = await db.query('SELECT name FROM departments WHERE id = $1', [departmentId]);
      if (deptNameRows[0]?.name) scopeLabel = `${deptNameRows[0].name} Department`;
    }

    res.json({
      quotations,
      scopeLabel,
      userRole: req.user.role,
      userDepartmentId: req.user.departmentId,
      stats: {
        totalQuotes: parseInt(stats?.total_quotes || 0, 10),
        totalValue: parseFloat(stats?.total_value || 0),
        todayQuotes: parseInt(stats?.today_quotes || 0, 10),
        todayValue: parseFloat(stats?.today_value || 0),
        agreedCount: parseInt(stats?.agreed_count || 0, 10),
        agreedValue: parseFloat(stats?.agreed_value || 0),
        disagreedCount: parseInt(stats?.disagreed_count || 0, 10),
        pendingCount: parseInt(stats?.pending_count || 0, 10),
        pendingValue: parseFloat(stats?.pending_value || 0),
        supersededCount: parseInt(stats?.superseded_count || 0, 10),
        activeSendersCount: parseInt(stats?.active_senders_count || 0, 10),
      }
    });
  } catch (err) {
    console.error('Error fetching quotations list:', err);
    res.status(500).json({ error: 'Failed to fetch quotations.' });
  }
});

// ============================================================
// 9. POST /api/quotations/:id/resend
// Re-sends quotation email to client
// ============================================================
router.post('/:id/resend', authenticateToken, async (req, res) => {
  try {
    const { id } = req.params;
    const { rows } = await db.query('SELECT * FROM quotations WHERE id = $1', [id]);
    if (rows.length === 0) return res.status(404).json({ error: 'Quotation not found' });
    const quote = rows[0];

    const host = req.get('host') || 'localhost:3001';
    const protocol = req.protocol || 'http';
    const baseUrl = `${protocol}://${host}`;

    const items = typeof quote.items === 'string' ? JSON.parse(quote.items) : (quote.items || []);

    const emailHtml = generateQuotationEmailHtml({
      quotationNumber: quote.quotation_number,
      clientName: quote.client_name,
      items,
      subtotal: parseFloat(quote.subtotal),
      taxPercent: parseFloat(quote.tax_percent),
      taxAmount: parseFloat(quote.tax_amount),
      grandTotal: parseFloat(quote.grand_total),
      validUntil: quote.valid_until,
      aiPitch: quote.ai_pitch,
      salesName: 'Marslab Commercial Operations',
      salesEmail: quote.sales_email,
      responseToken: quote.response_token,
      baseUrl,
    });

    await sendEmail({
      to: quote.client_email,
      cc: quote.sales_email,
      subject: `Renewal Quotation #${quote.quotation_number} – ${quote.client_name} [Action Required]`,
      html: emailHtml,
      from: '"Sidcorp Commercial Operations" <renewals@sidcorptech.net>',
    });

    res.json({ success: true, message: `Quotation #${quote.quotation_number} re-sent to ${quote.client_email}` });
  } catch (err) {
    console.error('Error resending quotation:', err);
    res.status(500).json({ error: 'Failed to resend quotation.' });
  }
});

// ============================================================
// 10. POST /api/quotations/ai-counter-pitch
// AI Counter-Negotiation: Analyzes client objection and devises smart concession pitch
// ============================================================
router.post('/ai-counter-pitch', authenticateToken, async (req, res) => {
  try {
    const { clientName, clientFeedback, previousGrandTotal, services = [] } = req.body;

    let aiCounterProposal = '';
    let counterDiscount = 5;

    // Analyze requested discount in feedback if any
    const discountMatch = (clientFeedback || '').match(/(\d+)%/);
    const requestedDiscount = discountMatch ? parseInt(discountMatch[1], 10) : 10;
    
    // Balanced counter-concession (e.g. client asked 10%, counter at 6% or 7.5% with multi-term lock)
    counterDiscount = Math.max(3, Math.min(requestedDiscount - 2.5, 8.5));

    aiCounterProposal = `Thank you for sharing your thoughtful feedback regarding the proposed terms. We value our ongoing commercial partnership with ${clientName} and have carefully evaluated your pricing review request with executive management.

To accommodate your budget parameters while safeguarding full enterprise SLA performance, we are pleased to present an amended counter-proposal reflecting an optimized ${counterDiscount}% commercial concession. This proposal guarantees locked-in rates and prioritized SLA continuity for the upcoming service cycle.`;

    res.json({
      counterProposal: aiCounterProposal,
      recommendedDiscount: counterDiscount,
      strategyNote: `AI recommends countering client's ${requestedDiscount}% request with ${counterDiscount}% to preserve gross margin while securing immediate agreement.`
    });
  } catch (err) {
    console.error('Error generating AI counter pitch:', err);
    res.status(500).json({ error: 'Failed to generate counter-proposal.' });
  }
});

export default router;
