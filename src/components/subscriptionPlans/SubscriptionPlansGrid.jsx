import React from 'react';
import { CycleSwitch } from './CycleSwitch';
import { PlanCard } from './PlanCard';
import './plans.css';

/*
 * SubscriptionPlansGrid — the plans section of Billing.
 * A Monthly / Yearly switch whose thumb stretches as it travels, and one card per tier whose price digits roll on
 * drums when the cycle changes. The saving shown on the switch is computed from the plans, not hard-coded.
 */
export function SubscriptionPlansGrid({
  plans = [],
  currentPlanName,
  subscription,
  billingCycle = 'monthly',
  onBillingCycleChange,
  planChangeRequest,
  onUpgrade,
  onDowngrade,
}) {
  const visiblePlans = plans.filter((p) => p.name !== 'trial');
  // the best yearly saving across paid plans, as a whole percentage
  const savePct = visiblePlans.reduce((best, p) => {
    const m = Number(p.price_monthly) || 0, y = Number(p.price_yearly) || 0;
    return m > 0 && y > 0 ? Math.max(best, Math.round((1 - y / (12 * m)) * 100)) : best;
  }, 0);

  return (
    <section className={`sp-section ${billingCycle === 'yearly' ? 'is-yearly' : ''}`} aria-labelledby="sp-title">
      <header className="sp-head">
        <div>
          <h2 id="sp-title">Subscription plans</h2>
          <p>Upgrade now with prorated credit, or schedule a downgrade for your next renewal cycle.</p>
        </div>
        <CycleSwitch value={billingCycle} onChange={onBillingCycleChange} savePct={savePct} />
      </header>

      <div className="sp-grid">
        {visiblePlans.map((plan, i) => (
          <PlanCard
            key={plan.id || plan.name}
            plan={plan}
            index={i}
            isCurrent={plan.name === currentPlanName}
            isScheduled={subscription?.scheduled_plan_name === plan.name}
            isPending={planChangeRequest?.target_plan_name === plan.name && planChangeRequest?.status === 'pending'}
            billingCycle={billingCycle}
            onUpgrade={onUpgrade}
            onDowngrade={onDowngrade}
          />
        ))}
      </div>
    </section>
  );
}

export default SubscriptionPlansGrid;
