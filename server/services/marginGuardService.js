/**
 * marginGuardService.js — Milestone M11 Margin Guard & Cost History
 *
 * Implements:
 *   1. Margin Guard: protects contract profitability against supplier price hikes
 *   2. Suggested sales price formula: suggested = purchase_cost / (1 - target_margin)
 *   3. Minimum sales price formula: minimum = purchase_cost / (1 - min_margin)
 *   4. Purchase cost history tracking for vendor pricing audits
 */

import db from '../db.js';

/**
 * Calculate Margin Guard metrics, alerts, and suggested pricing
 *
 * @param {Object} params
 * @param {number} params.purchaseCost — unit purchase cost
 * @param {number} params.salesCost — unit sales cost
 * @param {number} [params.targetMarginPct=20] — default target margin (e.g. 20%)
 * @param {number} [params.minMarginPct=15] — floor margin threshold (e.g. 15%)
 * @returns {Object}
 */
export function calculateMarginGuard({
  purchaseCost = 0,
  salesCost = 0,
  targetMarginPct = 20,
  minMarginPct = 15,
}) {
  const pCost = Number(purchaseCost) || 0;
  const sCost = Number(salesCost) || 0;
  const target = Number(targetMarginPct) || 20;
  const min = Number(minMarginPct) || 15;

  const profit = sCost - pCost;
  const marginPct = sCost > 0 ? (profit / sCost) * 100 : 0;
  const roundedMargin = Math.round(marginPct * 10) / 10;

  // Formula: suggested = cost / (1 - target_margin)
  const targetRatio = target / 100;
  const minRatio = min / 100;

  const suggestedSalesPrice = targetRatio < 1
    ? Math.round((pCost / (1 - targetRatio)) * 100) / 100
    : pCost;

  const minimumSalesPrice = minRatio < 1
    ? Math.round((pCost / (1 - minRatio)) * 100) / 100
    : pCost;

  const isBelowMinimum = roundedMargin < min;
  const isBelowTarget = roundedMargin < target;

  let status = 'HEALTHY';
  let warningMessage = null;

  if (isBelowMinimum) {
    status = 'CRITICAL';
    warningMessage = `Margin (${roundedMargin}%) is below minimum floor of ${min}%. Suggested price: ₹${suggestedSalesPrice.toLocaleString('en-IN')}`;
  } else if (isBelowTarget) {
    status = 'WARNING';
    warningMessage = `Margin (${roundedMargin}%) is below target of ${target}%. Suggested price: ₹${suggestedSalesPrice.toLocaleString('en-IN')}`;
  }

  return {
    purchaseCost: pCost,
    salesCost: sCost,
    unitProfit: Math.round(profit * 100) / 100,
    marginPct: roundedMargin,
    targetMarginPct: target,
    minMarginPct: min,
    isBelowTarget,
    isBelowMinimum,
    suggestedSalesPrice,
    minimumSalesPrice,
    status,
    warning: warningMessage,
  };
}

/**
 * Record purchase cost change in audit history
 */
export async function recordPurchaseCostChange({
  tenantId,
  renewalId = null,
  service = '',
  product = '',
  oldCost = 0,
  newCost = 0,
  changedBy = 'system',
}) {
  const oCost = Number(oldCost) || 0;
  const nCost = Number(newCost) || 0;
  if (oCost === nCost) return null; // No change

  const delta = nCost - oCost;
  const percentChange = oCost > 0 ? Math.round(((nCost - oCost) / oCost) * 1000) / 10 : 100;

  const { rows } = await db.query(
    `INSERT INTO marslab_schema.purchase_cost_history (
       tenant_id, renewal_id, service, product, old_cost,
       new_cost, cost_delta, percent_change, changed_by
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING *`,
    [tenantId, renewalId, service, product, oCost, nCost, delta, percentChange, changedBy]
  );

  return rows[0];
}

/**
 * Get purchase cost history for a service/product
 */
export async function getPurchaseCostHistory(tenantId, options = {}) {
  const { renewalId, service, limit = 20 } = options;
  const params = [tenantId];
  let where = 'WHERE tenant_id = $1';

  if (renewalId) {
    params.push(renewalId);
    where += ` AND renewal_id = $${params.length}`;
  }
  if (service) {
    params.push(`%${service}%`);
    where += ` AND service ILIKE $${params.length}`;
  }

  params.push(limit);
  const sql = `
    SELECT * FROM marslab_schema.purchase_cost_history
    ${where}
    ORDER BY created_at DESC
    LIMIT $${params.length}
  `;

  const { rows } = await db.query(sql, params);
  return rows;
}
