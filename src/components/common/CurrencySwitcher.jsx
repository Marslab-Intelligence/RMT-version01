import React, { useState, useRef, useEffect } from 'react';
import { useCurrency } from '../../context/CurrencyContext';
import { Check, ChevronDown, Coins, Globe2 } from 'lucide-react';

export default function CurrencySwitcher({ variant = 'compact', className = '' }) {
  const { currency, currencyConfig, setCurrency, availableCurrencies } = useCurrency();
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef(null);

  // Close when clicking outside
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }
  }, [isOpen]);

  const handleSelect = (code) => {
    setCurrency(code);
    setIsOpen(false);
  };

  return (
    <div ref={containerRef} className={`relative inline-block text-left ${className}`}>
      {/* Trigger Button */}
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/70 dark:bg-zinc-800/70 hover:bg-white dark:hover:bg-zinc-800 border border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-200 text-xs font-semibold shadow-xs transition-all active:scale-95 focus:outline-none focus:ring-2 focus:ring-brand-400"
        title="Change application currency"
        aria-label="Change currency"
      >
        <span className="text-sm leading-none">{currencyConfig.flag}</span>
        <span className="font-bold font-mono text-[11px] text-brand-600 dark:text-brand-300">
          {currencyConfig.code}
        </span>
        <span className="text-[11px] text-slate-400 font-normal">
          ({currencyConfig.symbol})
        </span>
        <ChevronDown className={`w-3 h-3 text-slate-400 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`} />
      </button>

      {/* Dropdown Menu */}
      {isOpen && (
        <div className="absolute right-0 mt-1.5 w-48 rounded-2xl bg-white/95 dark:bg-zinc-900/95 border border-slate-200 dark:border-white/10 shadow-2xl backdrop-blur-xl z-50 p-1.5 space-y-0.5 animate-in fade-in zoom-in-95 duration-150">
          <div className="px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center justify-between border-b border-slate-100 dark:border-white/5 mb-1">
            <span className="flex items-center gap-1">
              <Globe2 className="w-3 h-3 text-brand-500" />
              Select Currency
            </span>
            <span className="text-[9px] text-brand-500 font-mono">5 Supported</span>
          </div>

          {availableCurrencies.map((c) => {
            const isSelected = c.code === currency;
            return (
              <button
                key={c.code}
                type="button"
                onClick={() => handleSelect(c.code)}
                className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl text-xs font-medium transition-all ${
                  isSelected
                    ? 'bg-brand-50 dark:bg-brand-900/30 text-brand-700 dark:text-brand-300 font-bold'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5'
                }`}
              >
                <div className="flex items-center gap-2">
                  <span className="text-base leading-none">{c.flag}</span>
                  <div className="text-left">
                    <span className="block text-xs font-semibold leading-tight">{c.code}</span>
                    <span className="block text-[10px] text-slate-400 font-normal leading-tight">{c.name}</span>
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-xs font-bold text-slate-400">
                    {c.symbol}
                  </span>
                  {isSelected && <Check className="w-3.5 h-3.5 text-brand-600 dark:text-brand-400" />}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
