import db, { pool } from '../db.js';
import crypto from 'crypto';

// Helper for Indian Fiscal Year Code (e.g. "26-27" for FY 2026-2027)
function getFiscalYearCode(d = new Date()) {
  const month = d.getMonth() + 1;
  const year = d.getFullYear() % 100;
  if (month >= 4) {
    const nextYear = (year + 1) % 100;
    return `${String(year).padStart(2, '0')}-${String(nextYear).padStart(2, '0')}`;
  } else {
    const prevYear = (year - 1 + 100) % 100;
    return `${String(prevYear).padStart(2, '0')}-${String(year).padStart(2, '0')}`;
  }
}

/**
 * Builds a smart quotation draft automatically from renewal and pricing intelligence.
 * @param {Object} options
 * @param {string|number} options.renewalId - ID or unique_id of the renewal (e.g. 417 or 'DEMO-0175')
 * @param {string} [options.clientName] - Fallback client name if renewalId is not provided
 * @param {Object} user - The active user triggering the build
 * @param {boolean} [options.saveToDb=true] - Whether to persist as draft quotation in DB
 */
export async function autoBuildQuotation({ renewalId, clientName, saveToDb = true }, user) {
  // 1. Locate Renewal Record
  let renewal = null;
  if (renewalId) {
    const isNum = Number.isInteger(Number(renewalId)) && !isNaN(Number(renewalId));
    const query = isNum
      ? 'SELECT * FROM renewals WHERE id = $1 AND (is_deleted IS NULL OR is_deleted = false)'
      : 'SELECT * FROM renewals WHERE upper(unique_id) = upper($1) AND (is_deleted IS NULL OR is_deleted = false)';
    const { rows } = await db.query(query, [isNum ? Number(renewalId) : String(renewalId)]);
    renewal = rows[0] || null;
  }

  if (!renewal && clientName) {
    const { rows } = await db.query(
      `SELECT * FROM renewals 
       WHERE LOWER(client_name) LIKE LOWER($1) AND (is_deleted IS NULL OR is_deleted = false)
       ORDER BY renewal_date ASC LIMIT 1`,
      [`%${clientName}%`]
    );
    renewal = rows[0] || null;
  }

  if (!renewal) {
    throw new Error(`Could not find an active renewal for "${renewalId || clientName}".`);
  }

  // 2. Fetch Client Info
  const { rows: clientRows } = await db.query(
    'SELECT * FROM clients WHERE LOWER(name) = LOWER($1) LIMIT 1',
    [renewal.client_name]
  );
  const clientObj = clientRows[0] || {};

  // 3. Match with Product Pricing Catalog
  const { rows: catalogRows } = await db.query(
    `SELECT * FROM product_pricing 
     WHERE LOWER(product_name) = LOWER($1) OR LOWER(service_category) = LOWER($2)
     ORDER BY erp_price DESC LIMIT 1`,
    [renewal.service, renewal.service]
  );
  const catalogItem = catalogRows[0] || null;

  // 4. Construct Item Details
  const unitRate = Number(renewal.value) > 0 ? Number(renewal.value) : Number(catalogItem?.erp_price || catalogItem?.list_price || 25000);
  const purchaseCost = Number(renewal.purchase_cost) || Number(catalogItem?.purchase_cost) || Math.round(unitRate * 0.8);
  const marginPct = unitRate > 0 ? Math.round(((unitRate - purchaseCost) / unitRate) * 100) : 20;

  const items = [
    {
      id: crypto.randomUUID(),
      name: `${renewal.service || 'Subscription'} - Renewal License`,
      description: `Annual renewal service for ${renewal.client_name}. Validity: 1 Year from ${renewal.renewal_date ? new Date(renewal.renewal_date).toLocaleDateString('en-IN') : 'effective date'}. Priority support SLA included.`,
      quantity: 1,
      unit: 'Year',
      rate: unitRate,
      purchase_rate: purchaseCost,
      margin_percent: marginPct,
      tax_rate: 18,
      tax_type: 'GST',
      hsn_sac: '998313',
      discount_percent: 0,
      amount: unitRate
    }
  ];

  const subtotal = unitRate;
  const taxPercent = 18;
  const taxAmount = Math.round(subtotal * 0.18);
  const grandTotal = subtotal + taxAmount;

  // 5. Generate Fiscal Quote Number (collision-free across all tenants using pool.query)
  const fy = getFiscalYearCode();
  const { rows: existingRows } = await pool.query(`
    SELECT quotation_number FROM marslab_schema.quotations 
    WHERE quotation_number LIKE 'QT/%'
    ORDER BY id DESC LIMIT 500
  `);

  let maxSeq = 0;
  for (const r of existingRows) {
    const m = String(r.quotation_number).match(/QT\/[^\/]+\/(\d+)/);
    if (m) {
      const num = parseInt(m[1], 10);
      if (num > maxSeq) maxSeq = num;
    }
  }

  const { rows: maxRows } = await pool.query('SELECT COALESCE(MAX(id), 0) as max_id, COUNT(*) as cnt FROM marslab_schema.quotations');
  const fallbackSeq = Math.max(parseInt(maxRows[0]?.max_id || 0, 10), parseInt(maxRows[0]?.cnt || 0, 10));
  let seq = Math.max(maxSeq, fallbackSeq) + 1;
  let quoteNumber = `QT/${fy}/${String(seq).padStart(4, '0')}`;

  let exists = true;
  while (exists) {
    const { rows: check } = await pool.query('SELECT id FROM marslab_schema.quotations WHERE quotation_number = $1 LIMIT 1', [quoteNumber]);
    if (check.length === 0) {
      exists = false;
    } else {
      seq += 1;
      quoteNumber = `QT/${fy}/${String(seq).padStart(4, '0')}`;
    }
  }

  const validUntil = new Date(Date.now() + 15 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
  const responseToken = crypto.randomBytes(32).toString('hex');

  // AI Pitch & Strategic Insights
  const aiPitch = `Dear ${renewal.client_name} Team,\n\nAs your current renewal cycle approaches, we have prepared your priority renewal quotation for ${renewal.service}. Renewing on time guarantees zero downtime, uninterrupted vendor patch compliance, and grandfathered enterprise pricing.`;
  const aiStrategy = `Grandfathered enterprise SLA applied with optimal ~${marginPct}% gross margin. Projected customer lifetime value protection with zero gap in service coverage.`;

  const quoteData = {
    quotation_number: quoteNumber,
    client_name: renewal.client_name,
    client_email: renewal.client_email || clientObj.email || '',
    sales_email: user.email || renewal.sales_email,
    created_by: user.id,
    department_id: renewal.department_id || 1,
    items,
    subtotal,
    tax_percent: taxPercent,
    tax_amount: taxAmount,
    grand_total: grandTotal,
    valid_until: validUntil,
    status: 'draft',
    response_token: responseToken,
    ai_pitch: aiPitch,
    ai_pricing_strategy: aiStrategy,
    version: 1,
    tenant_id: user.tenantId || renewal.tenant_id,
    contact_person: clientObj.contact_person || '',
    contact_number: renewal.contact_number || clientObj.phone || '',
    client_gstin: clientObj.gstin || '',
    billing_address: clientObj.address || 'Chennai, Tamil Nadu, India',
    branch: 'Head Office',
    reference_number: renewal.unique_id || '',
    quote_date: new Date().toISOString().split('T')[0],
    salesperson: user.fullName || user.name || 'Sales Team',
    subject: `Quotation for ${renewal.service} Annual Renewal (${renewal.unique_id})`,
    customer_notes: 'Thank you for your business. Payment due within 15 days of quote acceptance.',
    terms_conditions: 'Standard MARSLAB Enterprise Renewal Terms & Conditions apply. Prices include 18% GST.',
    renewal_id: renewal.id,
    renewal_unique_id: renewal.unique_id,
  };

  if (!saveToDb) {
    return { quote: quoteData, renewal };
  }

  // 6. Persist to DB
  const insertQuery = `
    INSERT INTO quotations (
      quotation_number, client_name, client_email, sales_email, created_by, department_id,
      items, subtotal, tax_percent, tax_amount, grand_total,
      valid_until, status, response_token, ai_pitch, ai_pricing_strategy,
      version, tenant_id, contact_person, contact_number, client_gstin, billing_address,
      branch, reference_number, quote_date, salesperson, subject,
      customer_notes, terms_conditions, created_at, updated_at
    ) VALUES (
      $1, $2, $3, $4, $5, $6,
      $7, $8, $9, $10, $11,
      $12, $13, $14, $15, $16,
      $17, $18, $19, $20, $21, $22,
      $23, $24, $25, $26, $27,
      $28, $29, NOW(), NOW()
    )
    RETURNING *
  `;

  const { rows: [created] } = await db.query(insertQuery, [
    quoteData.quotation_number,
    quoteData.client_name,
    quoteData.client_email,
    quoteData.sales_email,
    quoteData.created_by,
    quoteData.department_id,
    JSON.stringify(quoteData.items),
    quoteData.subtotal,
    quoteData.tax_percent,
    quoteData.tax_amount,
    quoteData.grand_total,
    quoteData.valid_until,
    quoteData.status,
    quoteData.response_token,
    quoteData.ai_pitch,
    quoteData.ai_pricing_strategy,
    quoteData.version,
    quoteData.tenant_id,
    quoteData.contact_person,
    quoteData.contact_number,
    quoteData.client_gstin,
    quoteData.billing_address,
    quoteData.branch,
    quoteData.reference_number,
    quoteData.quote_date,
    quoteData.salesperson,
    quoteData.subject,
    quoteData.customer_notes,
    quoteData.terms_conditions,
  ]);

  // Associate quotation_number with the renewal record
  await db.query(
    'UPDATE renewals SET quotation_number = $1, updated_at = NOW() WHERE id = $2',
    [created.quotation_number, renewal.id]
  );

  return { quote: created, renewal };
}
