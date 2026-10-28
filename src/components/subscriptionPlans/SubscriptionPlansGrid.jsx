import React from 'react';
import { Sparkles } from 'lucide-react';
import { PlanTierCard } from './PlanTierCard';
import './subscriptionPlans.css';

/**
 * Matiz · Moxen
 * SubscriptionPlansGrid: Interactive multi-tier subscription showcase with
 * ambient aura mesh, tactile spring-loaded cycle toggle, and theme adaptiveness.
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

  return (
    <section className="sp-section space-y-6" aria-label="Subscription Plans">
      {/* Ambient background mesh aura & texture */}
      <div className="sp-aura" aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
      </div>
      <div className="sp-grano" aria-hidden="true" />

      {/* Header and Billing Cycle Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 relative z-10">
        <div>
          <h2 className="text-xl font-bold text-surface-900 dark:text-surface-50 tracking-tight">
            Subscription Plans
          </h2>
          <p className="text-xs text-surface-500 dark:text-surface-400 mt-0.5">
            Upgrade immediately with prorated credit or schedule a downgrade for your next renewal cycle.
          </p>
        </div>

        {/* Tactile Billing Cycle Switcher */}
        <div className="flex items-center gap-3 self-start sm:self-auto">
          <div className="sp-ciclo" role="radiogroup" aria-label="Billing cycle">
            <span
              className="sp-pulgar"
              style={{
                transform:
                  billingCycle === 'yearly'
                    ? 'translateX(calc(100% - 2px))'
                    : 'translateX(0)',
                width: 'calc(50% - 2px)',
              }}
              aria-hidden="true"
            />
            <button
              type="button"
              role="radio"
              aria-checked={billingCycle === 'monthly'}
              onClick={() => onBillingCycleChange && onBillingCycleChange('monthly')}
              className={`transition-colors duration-200 ${
                billingCycle === 'monthly'
                  ? 'text-surface-900 dark:text-surface-50 font-bold'
                  : 'text-surface-500 dark:text-surface-400 hover:text-surface-800'
              }`}
            >
              Monthly
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={billingCycle === 'yearly'}
              onClick={() => onBillingCycleChange && onBillingCycleChange('yearly')}
              className={`transition-colors duration-200 ${
                billingCycle === 'yearly'
                  ? 'text-surface-900 dark:text-surface-50 font-bold'
                  : 'text-surface-500 dark:text-surface-400 hover:text-surface-800'
              }`}
            >
              Yearly
            </button>
          </div>

          {/* Annual Savings Pill with celebration pulse */}
          <span className="sp-ahorra animate-fade-in" title="Save 2 months (17%) on annual billing">
            <Sparkles className="w-3.5 h-3.5 flex-shrink-0 animate-pulse text-emerald-600 dark:text-emerald-400" />
            <span>Save 17% (10× mo)</span>
          </span>
        </div>
      </div>

      {/* Plans Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 relative z-10">
        {visiblePlans.map((plan) => {
          const isCurrent = plan.name === currentPlanName;
          const isScheduled = subscription?.scheduled_plan_name === plan.name;
          const isPending =
            planChangeRequest?.target_plan_name === plan.name &&
            planChangeRequest?.status === 'pending';

          return (
            <PlanTierCard
              key={plan.id || plan.name}
              plan={plan}
              isCurrent={isCurrent}
              isScheduled={isScheduled}
              isPending={isPending}
              billingCycle={billingCycle}
              onUpgrade={onUpgrade}
              onDowngrade={onDowngrade}
            />
          );
        })}
      </div>
    </section>
  );
}

export default SubscriptionPlansGrid;
