import React, { createContext, useContext, useState, useEffect, useMemo, useCallback } from 'react';
import {
  CURRENCIES,
  DEFAULT_CURRENCY,
  getActiveCurrencyCode,
  setActiveCurrencyCode,
  formatCurrency as utilFormatCurrency,
  formatCompactCurrency as utilFormatCompactCurrency,
} from '../utils/formatters';

const CurrencyContext = createContext(null);

export function CurrencyProvider({ children }) {
  const [currencyCode, setCurrencyCodeState] = useState(() => getActiveCurrencyCode());

  useEffect(() => {
    const handleCurrencyChange = (e) => {
      if (e.detail && CURRENCIES[e.detail]) {
        setCurrencyCodeState(e.detail);
      }
    };
    window.addEventListener('currency-changed', handleCurrencyChange);
    return () => window.removeEventListener('currency-changed', handleCurrencyChange);
  }, []);

  const changeCurrency = useCallback((code) => {
    if (CURRENCIES[code]) {
      setActiveCurrencyCode(code);
      setCurrencyCodeState(code);
    }
  }, []);

  const currentConfig = useMemo(() => {
    return CURRENCIES[currencyCode] || CURRENCIES[DEFAULT_CURRENCY];
  }, [currencyCode]);

  const format = useCallback(
    (val, code = null) => utilFormatCurrency(val, code || currencyCode),
    [currencyCode]
  );

  const formatCompact = useCallback(
    (val, code = null) => utilFormatCompactCurrency(val, code || currencyCode),
    [currencyCode]
  );

  const value = useMemo(
    () => ({
      currency: currencyCode,
      currencyConfig: currentConfig,
      setCurrency: changeCurrency,
      availableCurrencies: Object.values(CURRENCIES),
      formatCurrency: format,
      formatCompactCurrency: formatCompact,
    }),
    [currencyCode, currentConfig, changeCurrency, format, formatCompact]
  );

  return <CurrencyContext.Provider value={value}>{children}</CurrencyContext.Provider>;
}

export function useCurrency() {
  const ctx = useContext(CurrencyContext);
  if (!ctx) {
    // Graceful fallback if invoked outside provider
    const code = getActiveCurrencyCode();
    return {
      currency: code,
      currencyConfig: CURRENCIES[code] || CURRENCIES[DEFAULT_CURRENCY],
      setCurrency: setActiveCurrencyCode,
      availableCurrencies: Object.values(CURRENCIES),
      formatCurrency: utilFormatCurrency,
      formatCompactCurrency: utilFormatCompactCurrency,
    };
  }
  return ctx;
}
