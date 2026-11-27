import React, { useId } from 'react';
import { motion } from 'framer-motion';

/*
 * SegmentedSwitch — a small pill-group of buttons with a highlight that glides
 * from one option to the next (framer-motion shared layout) instead of just
 * flipping color. Drop-in replacement for the flat `activeTab === k ? 'bg-x' : ''`
 * button rows used across the app.
 */
export default function SegmentedSwitch({
  options = [],
  value,
  onChange,
  size = 'md',
  className = '',
}) {
  const uid = useId();
  const padY = size === 'sm' ? 'py-1' : 'py-1.5';
  const padX = size === 'sm' ? 'px-3' : 'px-3.5';
  const text = size === 'sm' ? 'text-[11px]' : 'text-xs';

  return (
    <div
      role="radiogroup"
      className={`inline-flex items-center gap-0.5 p-1 rounded-full bg-black/5 dark:bg-white/5 border border-[var(--glass-border)] ${className}`}
    >
      {options.map((opt) => {
        const optValue = typeof opt === 'string' ? opt : opt.value;
        const optLabel = typeof opt === 'string' ? opt : opt.label;
        const optIcon = typeof opt === 'string' ? null : opt.icon;
        const active = optValue === value;
        return (
          <button
            key={optValue}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={typeof opt === 'object' && opt.disabled}
            onClick={() => onChange?.(optValue)}
            className={`relative ${padX} ${padY} rounded-full ${text} font-bold transition-colors duration-200 cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 ${
              active ? 'text-white' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {active && (
              <motion.span
                layoutId={`segmented-highlight-${uid}`}
                className="absolute inset-0 z-0 rounded-full bg-[var(--accent-primary)] shadow-md"
                style={{ boxShadow: '0 4px 12px -2px rgba(var(--accent-primary-rgb), 0.35)' }}
                transition={{ type: 'spring', stiffness: 500, damping: 34 }}
              />
            )}
            <span className="relative z-10 flex items-center gap-1.5 whitespace-nowrap">
              {optIcon}
              {optLabel}
            </span>
          </button>
        );
      })}
    </div>
  );
}
