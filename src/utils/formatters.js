export const CURRENCIES = {
  INR: {
    code: 'INR',
    symbol: '₹',
    label: 'INR (₹)',
    name: 'Indian Rupee',
    flag: '🇮🇳',
    locale: 'en-IN',
    maxFractionDigits: 0,
    compact: (val, sign, absVal) => {
      if (absVal >= 10000000) return `${sign}₹${(absVal / 10000000).toFixed(1).replace(/\.0$/, '')}Cr`;
      if (absVal >= 100000) return `${sign}₹${(absVal / 100000).toFixed(1).replace(/\.0$/, '')}L`;
      if (absVal >= 1000) return `${sign}₹${(absVal / 1000).toFixed(1).replace(/\.0$/, '')}k`;
      return `${sign}₹${absVal}`;
    },
  },
  USD: {
    code: 'USD',
    symbol: '$',
    label: 'USD ($)',
    name: 'US Dollar',
    flag: '🇺🇸',
    locale: 'en-US',
    maxFractionDigits: 0,
    compact: (val, sign, absVal) => {
      if (absVal >= 1000000000) return `${sign}$${(absVal / 1000000000).toFixed(1).replace(/\.0$/, '')}B`;
      if (absVal >= 1000000) return `${sign}$${(absVal / 1000000).toFixed(1).replace(/\.0$/, '')}M`;
      if (absVal >= 1000) return `${sign}$${(absVal / 1000).toFixed(1).replace(/\.0$/, '')}k`;
      return `${sign}$${absVal}`;
    },
  },
  EUR: {
    code: 'EUR',
    symbol: '€',
    label: 'EUR (€)',
    name: 'Euro',
    flag: '🇪🇺',
    locale: 'de-DE',
    maxFractionDigits: 0,
    compact: (val, sign, absVal) => {
      if (absVal >= 1000000000) return `${sign}€${(absVal / 1000000000).toFixed(1).replace(/\.0$/, '')}B`;
      if (absVal >= 1000000) return `${sign}€${(absVal / 1000000).toFixed(1).replace(/\.0$/, '')}M`;
      if (absVal >= 1000) return `${sign}€${(absVal / 1000).toFixed(1).replace(/\.0$/, '')}k`;
      return `${sign}€${absVal}`;
    },
  },
  GBP: {
    code: 'GBP',
    symbol: '£',
    label: 'GBP (£)',
    name: 'British Pound',
    flag: '🇬🇧',
    locale: 'en-GB',
    maxFractionDigits: 0,
    compact: (val, sign, absVal) => {
      if (absVal >= 1000000000) return `${sign}£${(absVal / 1000000000).toFixed(1).replace(/\.0$/, '')}B`;
      if (absVal >= 1000000) return `${sign}£${(absVal / 1000000).toFixed(1).replace(/\.0$/, '')}M`;
      if (absVal >= 1000) return `${sign}£${(absVal / 1000).toFixed(1).replace(/\.0$/, '')}k`;
      return `${sign}£${absVal}`;
    },
  },
  AED: {
    code: 'AED',
    symbol: 'AED',
    label: 'AED',
    name: 'UAE Dirham',
    flag: '🇦🇪',
    locale: 'en-AE',
    maxFractionDigits: 0,
    compact: (val, sign, absVal) => {
      if (absVal >= 1000000000) return `${sign}AED ${(absVal / 1000000000).toFixed(1).replace(/\.0$/, '')}B`;
      if (absVal >= 1000000) return `${sign}AED ${(absVal / 1000000).toFixed(1).replace(/\.0$/, '')}M`;
      if (absVal >= 1000) return `${sign}AED ${(absVal / 1000).toFixed(1).replace(/\.0$/, '')}k`;
      return `${sign}AED ${absVal}`;
    },
  },
};

export const DEFAULT_CURRENCY = 'INR';

// Fast cached Intl.NumberFormat instances for zero-latency execution
const FORMATTER_CACHE = {};
for (const [code, cfg] of Object.entries(CURRENCIES)) {
  FORMATTER_CACHE[code] = new Intl.NumberFormat(cfg.locale, {
    style: 'currency',
    currency: cfg.code,
    maximumFractionDigits: cfg.maxFractionDigits,
  });
}

let activeCurrencyCode = typeof window !== 'undefined' ? (localStorage.getItem('rmt_currency') || DEFAULT_CURRENCY) : DEFAULT_CURRENCY;
if (!CURRENCIES[activeCurrencyCode]) activeCurrencyCode = DEFAULT_CURRENCY;

export const getActiveCurrencyCode = () => activeCurrencyCode;

export const setActiveCurrencyCode = (code) => {
  if (CURRENCIES[code]) {
    activeCurrencyCode = code;
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('rmt_currency', code);
      } catch (e) {
        // Ignore storage errors
      }
      window.dispatchEvent(new CustomEvent('currency-changed', { detail: code }));
    }
  }
};

if (typeof window !== 'undefined') {
  window.addEventListener('currency-changed', (e) => {
    if (e.detail && CURRENCIES[e.detail]) {
      activeCurrencyCode = e.detail;
    }
  });
}

export const formatCurrency = (value, currencyCode = null) => {
  if (value === null || value === undefined || isNaN(value)) {
    const cur = currencyCode || activeCurrencyCode;
    return `${CURRENCIES[cur]?.symbol || '₹'}0`;
  }
  const cur = (currencyCode && CURRENCIES[currencyCode]) ? currencyCode : activeCurrencyCode;
  const formatter = FORMATTER_CACHE[cur] || FORMATTER_CACHE[DEFAULT_CURRENCY];
  return formatter.format(Number(value));
};

export const formatCompactCurrency = (value, currencyCode = null) => {
  const cur = (currencyCode && CURRENCIES[currencyCode]) ? currencyCode : activeCurrencyCode;
  const cfg = CURRENCIES[cur] || CURRENCIES[DEFAULT_CURRENCY];
  if (value === null || value === undefined || isNaN(value)) return `${cfg.symbol}0`;
  const val = Number(value);
  if (val === 0) return `${cfg.symbol}0`;
  const absVal = Math.abs(val);
  const sign = val < 0 ? '-' : '';

  return cfg.compact(val, sign, absVal);
};

export const formatINR = formatCurrency;

export const formatDate = (dateString) => {
  if (!dateString) return '';
  const date = new Date(dateString);
  if (isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  }).format(date);
};

export const getStatusColor = (status) => {
  switch (status) {
    case 'Active': return 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400 border-blue-200 dark:border-blue-800';
    case 'Pending Renewal': return 'bg-orange-100 text-orange-800 dark:bg-orange-900/30 dark:text-orange-400 border-orange-200 dark:border-orange-800';
    case 'Renewed': return 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400 border-green-200 dark:border-green-800';
    case 'Expired': return 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400 border-red-200 dark:border-red-800';
    default: return 'bg-gray-100 text-gray-800 dark:bg-gray-800 dark:text-gray-300 border-gray-200 dark:border-gray-700';
  }
};

export const getDaysLeftColor = (days) => {
  if (days < 0) return 'text-red-600 dark:text-red-400 font-bold';
  if (days <= 15) return 'text-orange-600 dark:text-orange-400 font-bold';
  if (days <= 30) return 'text-yellow-600 dark:text-yellow-400 font-medium';
  return 'text-green-600 dark:text-green-400';
};

export const formatDateTime = (dateString, options = {}) => {
  if (!dateString) return '';
  let parsedString = dateString;
  if (typeof dateString === 'string') {
    // If it doesn't have a timezone specifier, default it to UTC/Z
    if (!dateString.endsWith('Z') && !dateString.includes('+') && !dateString.includes('-GMT')) {
      parsedString = dateString.includes('T') ? dateString + 'Z' : dateString.replace(' ', 'T') + 'Z';
    }
  }
  let date = new Date(parsedString);
  if (isNaN(date.getTime())) {
    // Defensive fallback: try parsing the original raw string as-is
    // (covers formats where force-appending Z produced an invalid date).
    date = new Date(dateString);
  }
  if (isNaN(date.getTime())) return '—';

  const defaultOptions = {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    ...options
  };
  
  return date.toLocaleString('en-IN', defaultOptions);
};

export const formatTimeAgo = (dateString) => {
  if (!dateString) return '';
  let parsedString = dateString;
  if (typeof dateString === 'string') {
    if (!dateString.endsWith('Z') && !dateString.includes('+') && !dateString.includes('-GMT')) {
      parsedString = dateString.includes('T') ? dateString + 'Z' : dateString.replace(' ', 'T') + 'Z';
    }
  }
  let date = new Date(parsedString);
  if (isNaN(date.getTime())) {
    // Defensive fallback: try parsing the original raw string as-is.
    date = new Date(dateString);
  }
  if (isNaN(date.getTime())) return '—';
  const now = new Date();
  const diffInSeconds = Math.max(0, Math.floor((now.getTime() - date.getTime()) / 1000));
  if (diffInSeconds < 60) return 'Just now';
  const diffInMinutes = Math.floor(diffInSeconds / 60);
  if (diffInMinutes < 60) return `${diffInMinutes}m ago`;
  const diffInHours = Math.floor(diffInMinutes / 60);
  if (diffInHours < 24) return `${diffInHours}h ago`;
  const diffInDays = Math.floor(diffInHours / 24);
  if (diffInDays < 7) return `${diffInDays}d ago`;
  return formatDate(dateString);
};

