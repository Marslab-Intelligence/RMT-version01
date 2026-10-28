import React from 'react';
import './subscriptionPlans.css';

/**
 * Matiz · Moxen
 * RollingPrice: Smooth kinetic odometer price display with digit rolling transitions.
 */
export function RollingPrice({
  amount,
  billingCycle = 'monthly',
  currency = '₹',
  isCustom = false,
  className = '',
}) {
  if (isCustom || amount === 'Custom') {
    return (
      <div className={`sp-precio ${className}`}>
        <span className="text-2xl font-extrabold text-surface-900 dark:text-surface-50">Custom</span>
      </div>
    );
  }

  const num = typeof amount === 'number' ? amount : Number(amount) || 0;
  const formatted = num.toLocaleString('en-IN');
  const chars = formatted.split('');

  return (
    <div className={`sp-precio text-2xl font-extrabold ${className}`} aria-label={`${currency}${formatted} per ${billingCycle === 'yearly' ? 'year' : 'month'}`}>
      <span className="sp-mon" aria-hidden="true">{currency}</span>
      {chars.map((char, idx) => {
        if (char === ',') {
          return (
            <span key={`sep-${idx}`} className="sp-sep" aria-hidden="true">
              ,
            </span>
          );
        }
        const digit = Number(char);
        if (isNaN(digit)) {
          return <span key={`char-${idx}`}>{char}</span>;
        }

        return (
          <span key={`col-${idx}`} className="sp-col" aria-hidden="true">
            <span
              className="sp-tira"
              style={{
                transform: `translate3d(0, ${-digit * 1.12}em, 0)`,
                transitionDelay: `${idx * 0.035}s`,
              }}
            >
              {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => (
                <i key={d}>{d}</i>
              ))}
            </span>
          </span>
        );
      })}
      <span className="sp-por" aria-hidden="true">
        /{billingCycle === 'yearly' ? 'yr' : 'mo'}
      </span>
    </div>
  );
}

export default RollingPrice;
