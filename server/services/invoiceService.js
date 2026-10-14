/**
 * invoiceService.js — Milestone M8 GST Invoice Generation & Fiscal Year Numbering
 *
 * Implements:
 *   1. Sequential invoice numbering per Indian Financial Year (Apr 1 – Mar 31)
 *      Format: INV-YY(YY+1)-0001 (e.g., INV-2627-0001)
 *   2. GST calculation:
 *      - Intra-state (Customer state == MarsLab state 29): CGST 9% + SGST 9% (18% total)
 *      - Inter-state (Customer state != MarsLab state 29): IGST 18%
 *   3. SAC Code: 998314 (Information technology software services)
 *   4. MarsLab & Customer GSTIN compliance
 *   5. Atomic sequence counter using platform.invoice_sequences with FOR UPDATE
 */

import db from '../db.js';

export const MARSLAB_GSTIN = process.env.MARSLAB_GSTIN || '29AABCU9603R1ZM';
export const MARSLAB_STATE_CODE = process.env.MARSLAB_STATE_CODE || '29';
export const MARSLAB_LEGAL_NAME = process.env.MARSLAB_LEGAL_NAME || 'MarsLab Intelligence Technologies Private Limited';
export const MARSLAB_ADDRESS = process.env.MARSLAB_ADDRESS || 'Tech Park, Whitefield, Bengaluru, Karnataka 560066';
export const SAC_CODE = '998314';

/**
 * Determine the Indian Fiscal Year from a given date.
 * Fiscal year runs from April 1 through March 31.
 *
 * @param {Date} [date=new Date()]
 * @returns {{ fiscalYear: string, shortCode: string }}
 *   e.g. for Oct 2026 -> { fiscalYear: '2026-27', shortCode: '2627' }
 *   e.g. for Jan 2027 -> { fiscalYear: '2026-27', shortCode: '2627' }
 */
export function getFiscalYear(date = new Date()) {
  const d = new Date(date);
  const year = d.getFullYear();
  const month = d.getMonth(); // 0-indexed: 0 = Jan, 3 = April

  let startYear, endYear;
  if (month >= 3) {
    // April (3) to December (11)
    startYear = year;
    endYear = year + 1;
  } else {
    // January (0) to March (2)
    startYear = year - 1;
    endYear = year;
  }

  const startShort = String(startYear % 100).padStart(2, '0');
  const endShort = String(endYear % 100).padStart(2, '0');

  return {
    fiscalYear: `${startYear}-${endShort}`,
    shortCode: `${startShort}${endShort}`,
  };
}

/**
 * Atomically obtain the next sequence number for a fiscal year.
 * Thread-safe and race-condition free via ON CONFLICT DO UPDATE.
 *
 * @param {string} fiscalYear — e.g. '2026-27'
 * @param {import('pg').PoolClient} [client=db]
 * @returns {Promise<number>}
 */
export async function getNextInvoiceSequence(fiscalYear, client = db) {
  const { rows } = await client.query(
    `INSERT INTO platform.invoice_sequences (fiscal_year, last_seq)
     VALUES ($1, 1)
     ON CONFLICT (fiscal_year)
     DO UPDATE SET last_seq = platform.invoice_sequences.last_seq + 1
     RETURNING last_seq`,
    [fiscalYear]
  );
  return parseInt(rows[0].last_seq, 10);
}

/**
 * Calculate GST based on buyer and seller state codes.
 *
 * @param {number} amountExclGst
 * @param {string} [customerStateCode='29']
 * @param {string} [marslabStateCode=MARSLAB_STATE_CODE]
 * @returns {Object} GST tax breakup
 */
export function calculateGst(amountExclGst, customerStateCode = '29', marslabStateCode = MARSLAB_STATE_CODE) {
  const amount = Number(amountExclGst) || 0;
  const isIntraState = String(customerStateCode || '').trim() === String(marslabStateCode || '').trim();

  if (isIntraState) {
    const cgstRate = 9.0;
    const sgstRate = 9.0;
    const cgstAmount = Math.round(amount * (cgstRate / 100) * 100) / 100;
    const sgstAmount = Math.round(amount * (sgstRate / 100) * 100) / 100;
    const totalGst = Math.round((cgstAmount + sgstAmount) * 100) / 100;
    const totalAmount = Math.round((amount + totalGst) * 100) / 100;

    return {
      gstType: 'CGST_SGST',
      cgstRate,
      sgstRate,
      igstRate: 0.0,
      cgstAmount,
      sgstAmount,
      gstAmount: totalGst,
      totalAmount,
    };
  } else {
    const igstRate = 18.0;
    const gstAmount = Math.round(amount * (igstRate / 100) * 100) / 100;
    const totalAmount = Math.round((amount + gstAmount) * 100) / 100;

    return {
      gstType: 'IGST',
      cgstRate: 0.0,
      sgstRate: 0.0,
      igstRate,
      cgstAmount: 0.0,
      sgstAmount: 0.0,
      gstAmount,
      totalAmount,
    };
  }
}

/**
 * Generate a complete GST Invoice and persist it to platform.billing_invoices.
 *
 * @param {Object} params
 * @param {string} params.tenantId
 * @param {string} params.planName
 * @param {string} [params.billingCycle='monthly']
 * @param {number} params.amountExclGst
 * @param {string} [params.providerPaymentId]
 * @param {Date} [params.paidAt]
 * @param {string} [params.status='paid']
 * @param {Array} [params.lineItems]
 * @param {string} [params.notes]
 * @param {import('pg').PoolClient} [client=db]
 * @returns {Promise<Object>} The generated invoice record
 */
export async function generateGstInvoice({
  tenantId,
  planName,
  billingCycle = 'monthly',
  amountExclGst,
  providerPaymentId = null,
  paidAt = new Date(),
  status = 'paid',
  lineItems = null,
  notes = null,
}, client = db) {
  // Fetch tenant info for GSTIN, state_code, company_name
  const { rows: tenantRows } = await client.query(
    `SELECT id, company_name, legal_name, gstin, billing_address, state_code
     FROM marslab_schema.tenants
     WHERE id = $1`,
    [tenantId]
  );

  const tenant = tenantRows[0] || {};
  const customerGstin = tenant.gstin || '';
  // State code is either explicitly in state_code or first 2 digits of GSTIN or default to 29
  let customerStateCode = tenant.state_code;
  if (!customerStateCode && customerGstin && customerGstin.length >= 2) {
    customerStateCode = customerGstin.slice(0, 2);
  }
  if (!customerStateCode) {
    customerStateCode = MARSLAB_STATE_CODE;
  }

  const { fiscalYear, shortCode } = getFiscalYear(paidAt || new Date());
  const seqNumber = await getNextInvoiceSequence(fiscalYear, client);
  const invoiceNumber = `INV-${shortCode}-${String(seqNumber).padStart(4, '0')}`;

  const tax = calculateGst(amountExclGst, customerStateCode, MARSLAB_STATE_CODE);

  const defaultLineItems = [
    {
      description: `RMT Platform Subscription — ${planName.toUpperCase()} Plan (${billingCycle})`,
      sacCode: SAC_CODE,
      amountExclGst,
      gstRate: tax.gstType === 'IGST' ? 18 : 9,
      gstType: tax.gstType,
      totalAmount: tax.totalAmount,
    },
  ];

  const { rows: invoiceRows } = await client.query(
    `INSERT INTO platform.billing_invoices (
       tenant_id, invoice_number, fiscal_year, seq_number,
       plan_name, billing_cycle, amount_excl_gst, gst_type,
       cgst_rate, sgst_rate, igst_rate, gst_amount, total_amount,
       customer_gstin, marslab_gstin, sac_code, status, paid_at,
       provider_payment_id, customer_name, customer_address,
       customer_state_code, line_items, notes
     ) VALUES (
       $1, $2, $3, $4,
       $5, $6, $7, $8,
       $9, $10, $11, $12, $13,
       $14, $15, $16, $17, $18,
       $19, $20, $21,
       $22, $23, $24
     ) RETURNING *`,
    [
      tenantId,
      invoiceNumber,
      fiscalYear,
      seqNumber,
      planName,
      billingCycle,
      amountExclGst,
      tax.gstType,
      tax.cgstRate,
      tax.sgstRate,
      tax.igstRate,
      tax.gstAmount,
      tax.totalAmount,
      customerGstin,
      MARSLAB_GSTIN,
      SAC_CODE,
      status,
      paidAt,
      providerPaymentId,
      tenant.legal_name || tenant.company_name || 'Valued Customer',
      tenant.billing_address || '',
      customerStateCode,
      JSON.stringify(lineItems || defaultLineItems),
      notes || `Payment received via Razorpay (${providerPaymentId || 'N/A'})`,
    ]
  );

  return invoiceRows[0];
}

/**
 * Render a professional GST Tax Invoice HTML page suitable for viewing/printing.
 *
 * @param {Object} invoice
 * @returns {string} HTML document string
 */
export function renderInvoiceHtml(invoice) {
  const isCgstSgst = invoice.gst_type === 'CGST_SGST';
  const taxRows = isCgstSgst
    ? `
      <tr>
        <td style="padding: 8px; border-bottom: 1px solid #e2e8f0;">CGST (9%)</td>
        <td style="padding: 8px; border-bottom: 1px solid #e2e8f0; text-align: right;">₹${(invoice.amount_excl_gst * 0.09).toFixed(2)}</td>
      </tr>
      <tr>
        <td style="padding: 8px; border-bottom: 1px solid #e2e8f0;">SGST (9%)</td>
        <td style="padding: 8px; border-bottom: 1px solid #e2e8f0; text-align: right;">₹${(invoice.amount_excl_gst * 0.09).toFixed(2)}</td>
      </tr>
    `
    : `
      <tr>
        <td style="padding: 8px; border-bottom: 1px solid #e2e8f0;">IGST (18%)</td>
        <td style="padding: 8px; border-bottom: 1px solid #e2e8f0; text-align: right;">₹${Number(invoice.gst_amount).toFixed(2)}</td>
      </tr>
    `;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Tax Invoice — ${invoice.invoice_number}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; margin: 0; padding: 32px; color: #1e293b; background: #fff; }
    .header { display: flex; justify-content: space-between; border-bottom: 2px solid #6366f1; padding-bottom: 16px; margin-bottom: 24px; }
    .title { font-size: 24px; font-weight: bold; color: #6366f1; }
    .badge { display: inline-block; padding: 4px 10px; border-radius: 9999px; font-size: 12px; font-weight: 600; text-transform: uppercase; background: #dcfce7; color: #166534; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; margin-bottom: 24px; }
    .box { background: #f8fafc; padding: 16px; border-radius: 8px; border: 1px solid #e2e8f0; }
    .box-title { font-size: 12px; font-weight: 700; text-transform: uppercase; color: #64748b; margin-bottom: 8px; }
    table { width: 100%; border-collapse: collapse; margin-top: 16px; }
    th { background: #f1f5f9; padding: 10px; text-align: left; font-size: 12px; text-transform: uppercase; color: #475569; }
    td { padding: 12px 10px; font-size: 14px; }
    .total-table { width: 320px; margin-left: auto; margin-top: 24px; }
    .grand-total { font-size: 18px; font-weight: bold; color: #1e293b; border-top: 2px solid #6366f1; }
    .footer { margin-top: 48px; border-top: 1px solid #e2e8f0; padding-top: 16px; font-size: 12px; color: #64748b; text-align: center; }
    @media print {
      body { padding: 0; }
      .no-print { display: none; }
    }
  </style>
</head>
<body>
  <div class="no-print" style="margin-bottom: 16px; text-align: right;">
    <button onclick="window.print()" style="background: #6366f1; color: white; border: none; padding: 8px 16px; border-radius: 6px; cursor: pointer; font-weight: 600;">Print / Save PDF</button>
  </div>

  <div class="header">
    <div>
      <div class="title">TAX INVOICE</div>
      <div style="font-size: 14px; color: #64748b; margin-top: 4px;">Invoice #: <strong>${invoice.invoice_number}</strong></div>
      <div style="font-size: 14px; color: #64748b;">Date: ${new Date(invoice.paid_at || invoice.created_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</div>
      <div style="font-size: 14px; color: #64748b;">Financial Year: ${invoice.fiscal_year}</div>
    </div>
    <div style="text-align: right;">
      <span class="badge">${invoice.status || 'PAID'}</span>
      <div style="font-size: 12px; color: #64748b; margin-top: 8px;">SAC Code: <strong>${invoice.sac_code || SAC_CODE}</strong></div>
      <div style="font-size: 12px; color: #64748b;">Payment Ref: ${invoice.provider_payment_id || 'N/A'}</div>
    </div>
  </div>

  <div class="grid">
    <div class="box">
      <div class="box-title">Supplier Details</div>
      <strong>${invoice.marslab_legal_name || MARSLAB_LEGAL_NAME}</strong><br>
      ${invoice.marslab_address || MARSLAB_ADDRESS}<br>
      <strong>GSTIN:</strong> ${invoice.marslab_gstin || MARSLAB_GSTIN}<br>
      <strong>State Code:</strong> ${MARSLAB_STATE_CODE} (Karnataka)
    </div>
    <div class="box">
      <div class="box-title">Billed To (Customer)</div>
      <strong>${invoice.customer_name || 'Valued Customer'}</strong><br>
      ${invoice.customer_address || 'Address on file'}<br>
      <strong>GSTIN:</strong> ${invoice.customer_gstin || 'Unregistered / Consumer'}<br>
      <strong>State Code:</strong> ${invoice.customer_state_code || MARSLAB_STATE_CODE}
    </div>
  </div>

  <table>
    <thead>
      <tr>
        <th>Description</th>
        <th>SAC Code</th>
        <th>Billing Cycle</th>
        <th style="text-align: right;">Amount (excl. GST)</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td style="border-bottom: 1px solid #e2e8f0;">
          <strong>RMT Platform Subscription (${(invoice.plan_name || '').toUpperCase()})</strong>
          <div style="font-size: 12px; color: #64748b;">Automated Contract & Renewal Intelligence Cockpit</div>
        </td>
        <td style="border-bottom: 1px solid #e2e8f0;">${invoice.sac_code || SAC_CODE}</td>
        <td style="border-bottom: 1px solid #e2e8f0; text-transform: capitalize;">${invoice.billing_cycle || 'monthly'}</td>
        <td style="border-bottom: 1px solid #e2e8f0; text-align: right; font-weight: 600;">₹${Number(invoice.amount_excl_gst).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
      </tr>
    </tbody>
  </table>

  <div class="total-table">
    <table style="width: 100%;">
      <tr>
        <td style="padding: 8px; border-bottom: 1px solid #e2e8f0;">Taxable Amount:</td>
        <td style="padding: 8px; border-bottom: 1px solid #e2e8f0; text-align: right; font-weight: 600;">₹${Number(invoice.amount_excl_gst).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
      </tr>
      ${taxRows}
      <tr class="grand-total">
        <td style="padding: 12px 8px;">Total Amount:</td>
        <td style="padding: 12px 8px; text-align: right; color: #6366f1;">₹${Number(invoice.total_amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
      </tr>
    </table>
  </div>

  <div class="footer">
    This is a computer-generated tax invoice and requires no physical signature.<br>
    SAC: 998314 — Information Technology & SaaS Services. Thank you for choosing MarsLab RMT.
  </div>
</body>
</html>`;
}
