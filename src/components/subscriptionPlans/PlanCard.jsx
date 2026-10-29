import React from 'react';
import { ArrowUpRight, ArrowDownRight, Clock, CheckCircle2 } from 'lucide-react';
import { PriceDrums } from './PriceDrums';

/*
 * PlanCard — one subscription tier.
 * A flat card; the plan you are on is the featured one, in reverse colours and a little taller. Prices are always
 * per month: switching to yearly rolls the drums to the yearly rate, strikes through the monthly price, swaps
 * "Billed monthly" for the yearly total and "No lock-in" for what you save in a year.
 */
const inr = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;

export function PlanCard({ plan, index, isCurrent, isScheduled, isPending, billingCycle, onUpgrade, onDowngrade }) {
  const isCustom = plan.name === 'enterprise';
  const monthly = Number(plan.price_monthly) || 0;
  const yearlyTotal = Number(plan.price_yearly) || monthly * 12;
  const yearlyPerMonth = yearlyTotal / 12;
  const saving = Math.max(0, Math.round(monthly * 12 - yearlyTotal));
  const features = [
    [plan.max_renewals ? `${Number(plan.max_renewals).toLocaleString('en-IN')} active` : 'Unlimited', 'renewals'],
    [plan.max_users ? `${plan.max_users}` : 'Unlimited', 'users'],
    [plan.max_departments ? `${plan.max_departments}` : 'Unlimited', plan.max_departments === 1 ? 'department' : 'departments'],
    plan.features?.whatsapp && [null, 'WhatsApp client notifications'],
    plan.features?.margin_guard && [null, 'Margin Guard & cost visibility'],
    plan.features?.ip_allowlist && [null, 'IP allowlisting & SSO sign-in'],
  ].filter(Boolean);

  return (
    <article className={`sp-plan ${isCurrent ? 'sp-plan--featured' : ''}`} aria-current={isCurrent || undefined}>
      {isCurrent && <span className="sp-badge">Your plan</span>}
      {!isCurrent && isScheduled && <span className="sp-badge sp-badge--soft">Scheduled</span>}
      <h3>{plan.display_name}</h3>

      {isCustom ? (
        <p className="sp-price"><b className="sp-custom">Custom</b></p>
      ) : (
        <p className="sp-price">
          <PriceDrums monthly={monthly} yearly={yearlyPerMonth} cycle={billingCycle} index={index} />
          <small>/mo</small>
          {saving > 0 && <span className="sp-was" aria-hidden="true">{inr(monthly)}</span>}
        </p>
      )}
      <p className="sp-billing">
        {isCustom ? <span>Talk to us · + 18% GST</span> : (
          <>
            <span data-monthly>Billed monthly · + 18% GST</span>
            <span data-yearly>{inr(yearlyTotal)} billed yearly · + 18% GST</span>
          </>
        )}
      </p>
      <p className="sp-tag">
        {isCustom ? <span className="sp-free">Tailored terms</span> : (
          <>
            <span className="sp-free">No lock-in</span>
            {saving > 0 && <span className="sp-save" style={{ '--sp-save-delay': `${0.45 + index * 0.08}s` }}>Save {inr(saving)} a year</span>}
          </>
        )}
      </p>

      <ul>
        {features.map(([strong, text], i) => <li key={i}><span>{strong && <strong>{strong} </strong>}{text}</span></li>)}
      </ul>

      <div className="sp-actions">
        {isCurrent ? (
          <span className="sp-btn sp-btn--quiet">Active plan</span>
        ) : isPending ? (
          <span className="sp-btn sp-btn--quiet sp-btn--pending"><Clock /> Request pending review</span>
        ) : isScheduled ? (
          <span className="sp-btn sp-btn--quiet sp-btn--ok"><CheckCircle2 /> Starts next cycle</span>
        ) : (
          <>
            <button type="button" className="sp-btn" onClick={() => onUpgrade?.(plan)}><ArrowUpRight /> Upgrade</button>
            <button type="button" className="sp-btn sp-btn--icon" onClick={() => onDowngrade?.(plan)} title="Schedule a downgrade for the end of your billing cycle" aria-label={`Schedule a downgrade to ${plan.display_name}`}><ArrowDownRight /></button>
          </>
        )}
      </div>
    </article>
  );
}

export default PlanCard;
