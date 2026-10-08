/**
 * Centralized server-side financial calculations for renewals (D-10).
 * Prevents client-supplied discrepancies in totals and profit.
 */
export function computeRenewalFinancials({
  quantity,
  purchase_cost,
  sales_cost,
} = {}) {
  const qty = parseInt(quantity, 10) > 0 ? parseInt(quantity, 10) : 1;
  const pCost = parseFloat(purchase_cost) || 0;
  const sCost = parseFloat(sales_cost) || 0;

  const totalP = Math.round(qty * pCost * 100) / 100;
  const totalS = Math.round(qty * sCost * 100) / 100;
  const profitVal = Math.round((totalS - totalP) * 100) / 100;

  return {
    quantity: qty,
    purchase_cost: pCost,
    total_purchase_cost: totalP,
    sales_cost: sCost,
    total_sales_cost: totalS,
    profit: profitVal,
  };
}

export function normalizePlanPeriod(val) {
  if (!val) return 'yearly_plan';
  const s = String(val).trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (s.includes('month')) return 'monthly_plan';
  if (s.includes('quarter')) return 'quarterly_plan';
  if (s.includes('half')) return 'halfly_plan';
  if (s.includes('year')) return 'yearly_plan';
  return 'yearly_plan';
}
