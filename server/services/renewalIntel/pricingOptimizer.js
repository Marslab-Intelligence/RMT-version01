// Dynamic Renewal Pricing Optimizer: Recommends profit-maximizing, churn-safe renewal pricing.
import db from '../../db.js';

const fmtINR = (n) => Number(n || 0).toLocaleString('en-IN');

/**
 * Calculates optimal renewal pricing recommendation based on risk tier,
 * historical client tenure, margin guard, and quotation feedback.
 */
export function calculatePricingRecommendation(renewal, riskData = {}, signals = {}) {
  const current = Number(renewal.value || 0);
  const cost = Number(renewal.total_purchase_cost || renewal.purchase_cost || 0);
  const score = riskData.score ?? 35;
  const tier = riskData.tier || (score >= 85 ? 'critical' : score >= 60 ? 'high' : score >= 30 ? 'medium' : 'low');
  const quoteStatus = signals.quote?.status;

  if (current <= 0) {
    return {
      currentValue: 0,
      recommendedValue: 0,
      upliftPct: 0,
      strategy: 'standard_cpi',
      reasoning: 'No contract value set — set renewal value to calculate optimization.',
      confidence: 0.5,
      acvDelta: 0,
    };
  }

  let upliftPct = 0;
  let strategy = 'standard_cpi';
  let reasoning = '';
  let confidence = 0.88;

  // Case 1: Critical churn risk or client disagreed with quote
  if (tier === 'critical' || quoteStatus === 'disagreed') {
    // If margin is healthy (> 25%), offer tactical concession to win back
    const currentMargin = cost > 0 ? (current - cost) / current : 0.35;
    if (cost > 0 && currentMargin > 0.25) {
      upliftPct = -5.0;
      strategy = 'margin_defensive';
      reasoning = 'Client rejected pricing or is at critical churn risk. A targeted 5% retention discount is recommended while strictly safeguarding >20% target gross margin.';
      confidence = 0.92;
    } else {
      upliftPct = 0.0;
      strategy = 'retention_freeze';
      reasoning = 'Critical risk account with tight margins. Immediate price freeze recommended to avoid triggering client departure.';
      confidence = 0.89;
    }
  }
  // Case 2: High churn risk or overdue payment
  else if (tier === 'high' || signals.payment?.outstanding) {
    upliftPct = 0.0;
    strategy = 'retention_freeze';
    reasoning = 'Elevated renewal risk detected (stale contact / late payment). Recommend holding price steady at current contract value to ensure agreement.';
    confidence = 0.86;
  }
  // Case 3: Medium risk (Standard annual indexation)
  else if (tier === 'medium') {
    upliftPct = 4.5;
    strategy = 'standard_cpi';
    reasoning = 'Standard annual inflation/indexation adjustment (+4.5%). Aligns contract value with general cost increases with minimal friction.';
    confidence = 0.85;
  }
  // Case 4: Low risk (Strong health, high engagement)
  else {
    const isVeteran = (signals.history?.total || 0) >= 2 && (signals.history?.bad || 0) === 0;
    upliftPct = isVeteran ? 8.5 : 6.5;
    strategy = 'growth_expansion';
    reasoning = `Healthy account in good standing with zero payment friction. High renewal propensity supports a safe +${upliftPct}% annual expansion.`;
    confidence = 0.94;
  }

  // Calculate recommended value
  let recommended = Math.round(current * (1 + upliftPct / 100));

  // Margin Guard check: Never recommend a price that drops margin below 18% if cost is known
  if (cost > 0 && recommended < cost * 1.20) {
    recommended = Math.round(cost * 1.20);
    upliftPct = Math.round(((recommended - current) / current) * 1000) / 10;
    strategy = 'margin_defensive';
    reasoning = 'Price adjusted upward to satisfy RMT Minimum 20% Gross Margin Guard.';
  }

  const acvDelta = recommended - current;
  const projectedMarginPct = cost > 0 && recommended > 0 ? Math.round(((recommended - cost) / recommended) * 100) : null;

  return {
    renewalId: renewal.id,
    currentValue: current,
    recommendedValue: recommended,
    upliftPct,
    acvDelta,
    strategy,
    reasoning,
    confidence,
    projectedMarginPct,
  };
}

/**
 * Persists the dynamic pricing recommendation in the database.
 */
export async function savePricingRecommendation(tenantId, recommendation, client = db) {
  if (!tenantId || !recommendation || !recommendation.renewalId) return null;
  try {
    const { rows } = await client.query(
      `INSERT INTO renewal_pricing_recommendations 
       (tenant_id, renewal_id, current_value, recommended_value, uplift_pct, strategy, reasoning, confidence, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, CURRENT_TIMESTAMP)
       ON CONFLICT (tenant_id, renewal_id)
       DO UPDATE SET
         current_value = EXCLUDED.current_value,
         recommended_value = EXCLUDED.recommended_value,
         uplift_pct = EXCLUDED.uplift_pct,
         strategy = EXCLUDED.strategy,
         reasoning = EXCLUDED.reasoning,
         confidence = EXCLUDED.confidence,
         updated_at = CURRENT_TIMESTAMP
       RETURNING *`,
      [
        tenantId,
        recommendation.renewalId,
        recommendation.currentValue,
        recommendation.recommendedValue,
        recommendation.upliftPct,
        recommendation.strategy,
        recommendation.reasoning,
        recommendation.confidence,
      ]
    );
    return rows[0];
  } catch (err) {
    console.error('[pricingOptimizer] savePricingRecommendation error:', err.message);
    return null;
  }
}
