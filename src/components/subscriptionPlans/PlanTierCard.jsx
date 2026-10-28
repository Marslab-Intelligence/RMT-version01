import React, { useRef, useState } from 'react';
import { Check, ArrowUpRight, ArrowDownRight, Clock, CheckCircle2 } from 'lucide-react';
import { RollingPrice } from './RollingPrice';
import './subscriptionPlans.css';

/**
 * Matiz · Moxen
 * PlanTierCard: Interactive 3D tier pricing card with ambient light tracking,
 * floating rotating orb, kinetic rolling prices, and theme adaptiveness.
 */
export function PlanTierCard({
  plan,
  isCurrent,
  isScheduled,
  isPending,
  billingCycle,
  onUpgrade,
  onDowngrade,
}) {
  const cardRef = useRef(null);
  const [coords, setCoords] = useState({ x: 0, y: 0, hasFocus: false });

  const getFamClass = (name) => {
    switch (name) {
      case 'starter':
        return 'fam-cielo';
      case 'growth':
        return 'fam-lavanda';
      case 'business':
        return 'fam-durazno';
      case 'enterprise':
        return 'fam-miel';
      default:
        return 'fam-lavanda';
    }
  };

  const famClass = getFamClass(plan.name);
  const price = billingCycle === 'yearly' ? plan.price_yearly : plan.price_monthly;
  const isEnterprise = plan.name === 'enterprise';

  const handlePointerMove = (e) => {
    if (e.pointerType === 'touch' || !cardRef.current) return;
    const rect = cardRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    setCoords({ x, y, hasFocus: true });
  };

  const handlePointerLeave = () => {
    setCoords((prev) => ({ ...prev, hasFocus: false }));
  };

  // Parallax offsets for orb
  const orbOffsetX = coords.hasFocus ? (coords.x / 300) * 8 - 4 : 0;
  const orbOffsetY = coords.hasFocus ? (coords.y / 400) * 8 - 4 : 0;

  return (
    <article
      ref={cardRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className={`sp-plan ${famClass} ${isCurrent ? 'is-current' : ''} flex flex-col`}
    >
      <div className="sp-marco">
        {/* Ambient Color Mesh Blobs */}
        <div
          className="sp-fondo"
          style={{
            transform: coords.hasFocus
              ? `translate3d(${-orbOffsetX * 1.5}px, ${-orbOffsetY * 1.5}px, 0)`
              : 'translate3d(0,0,0)',
          }}
          aria-hidden="true"
        >
          <i className="sp-mancha a" />
          <i className="sp-mancha b" />
          <i className="sp-mancha c" />
          <i className="sp-mancha d" />
        </div>

        {/* Cursor spotlight */}
        <div
          className="sp-luz"
          style={{
            left: `${coords.x}px`,
            top: `${coords.y}px`,
            opacity: coords.hasFocus ? 1 : 0,
          }}
          aria-hidden="true"
        />

        {/* Floating 3D Orb */}
        <div
          className="sp-orbe"
          style={{
            transform: `translate3d(${orbOffsetX}px, ${orbOffsetY}px, 0)`,
          }}
          aria-hidden="true"
        >
          <span className="sp-aro" />
          <span className="sp-esfera" />
        </div>

        {/* Top Header & Badges */}
        <div className="relative z-10">
          <div className="flex items-center justify-between mb-2 pr-12">
            <h3 className="text-xl font-bold text-surface-900 dark:text-surface-50 tracking-tight">
              {plan.display_name}
            </h3>
            {isCurrent && (
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-brand-500 text-white shadow-sm ring-1 ring-brand-400/40">
                Current
              </span>
            )}
            {isScheduled && (
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-amber-500 text-white shadow-sm ring-1 ring-amber-400/40">
                Scheduled
              </span>
            )}
          </div>

          {/* Pricing with Rolling Digits */}
          <div className="my-4">
            <RollingPrice
              amount={isEnterprise ? 'Custom' : price}
              billingCycle={billingCycle}
              isCustom={isEnterprise}
            />
            <div className="text-[11px] text-surface-500 dark:text-surface-400 mt-1 font-medium">
              + 18% GST (Compliant Invoice)
            </div>
          </div>

          {/* Feature List */}
          <ul className="space-y-2.5 text-xs text-surface-600 dark:text-surface-300 border-t border-surface-200/60 dark:border-surface-700/60 pt-4 sp-lista">
            <li className="flex items-center gap-2.5">
              <span className="sp-ck">
                <Check />
              </span>
              <span>
                <strong>
                  {plan.max_renewals
                    ? `${plan.max_renewals.toLocaleString()} active`
                    : 'Unlimited'}
                </strong>{' '}
                renewals
              </span>
            </li>
            <li className="flex items-center gap-2.5">
              <span className="sp-ck">
                <Check />
              </span>
              <span>
                <strong>{plan.max_users ? `${plan.max_users}` : 'Unlimited'}</strong>{' '}
                users
              </span>
            </li>
            <li className="flex items-center gap-2.5">
              <span className="sp-ck">
                <Check />
              </span>
              <span>
                <strong>
                  {plan.max_departments
                    ? `${plan.max_departments}`
                    : 'Unlimited'}
                </strong>{' '}
                department(s)
              </span>
            </li>
            {plan.features?.whatsapp && (
              <li className="flex items-center gap-2.5">
                <span className="sp-ck">
                  <Check />
                </span>
                <span>WhatsApp client notifications</span>
              </li>
            )}
            {plan.features?.margin_guard && (
              <li className="flex items-center gap-2.5">
                <span className="sp-ck">
                  <Check />
                </span>
                <span>Margin Guard & Cost visibility</span>
              </li>
            )}
            {plan.features?.ip_allowlist && (
              <li className="flex items-center gap-2.5">
                <span className="sp-ck">
                  <Check />
                </span>
                <span>IP Allowlisting & SSO sign-in</span>
              </li>
            )}
          </ul>
        </div>

        {/* Action Button Section */}
        <div className="mt-6 pt-4 relative z-10 border-t border-surface-100 dark:border-surface-800/80">
          {isCurrent ? (
            <div className="w-full py-2.5 rounded-xl text-center text-xs font-semibold bg-surface-100 dark:bg-surface-800 text-surface-500 dark:text-surface-400">
              Active Plan
            </div>
          ) : isPending ? (
            <div className="w-full py-2.5 rounded-xl text-center text-xs font-semibold bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30 flex items-center justify-center gap-1.5">
              <Clock className="w-3.5 h-3.5 animate-pulse" /> Request Pending Review
            </div>
          ) : isScheduled ? (
            <div className="w-full py-2.5 rounded-xl text-center text-xs font-semibold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 flex items-center justify-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5" /> Scheduled for Next Cycle
            </div>
          ) : (
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => onUpgrade(plan)}
                className="sp-cta flex-1 shadow-sm"
              >
                <ArrowUpRight className="w-4 h-4" />
                <span>Upgrade</span>
              </button>
              <button
                type="button"
                onClick={() => onDowngrade(plan)}
                className="px-3.5 py-2.5 rounded-xl text-xs font-semibold bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-700 dark:text-surface-300 transition-all flex items-center justify-center border border-surface-200/50 dark:border-surface-700/50"
                title="Schedule downgrade for end of billing cycle"
                aria-label="Schedule downgrade"
              >
                <ArrowDownRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>
    </article>
  );
}

export default PlanTierCard;
