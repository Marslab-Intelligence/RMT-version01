import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CURRENCIES,
  formatCurrency,
  formatCompactCurrency,
  setActiveCurrencyCode,
  getActiveCurrencyCode,
} from '../src/utils/formatters.js';

test('currencies: all 5 major currencies exist with symbols, locales and flags', () => {
  const codes = Object.keys(CURRENCIES);
  assert.deepEqual(codes, ['INR', 'USD', 'EUR', 'GBP', 'AED']);
  assert.equal(CURRENCIES.INR.symbol, '₹');
  assert.equal(CURRENCIES.USD.symbol, '$');
  assert.equal(CURRENCIES.EUR.symbol, '€');
  assert.equal(CURRENCIES.GBP.symbol, '£');
  assert.equal(CURRENCIES.AED.symbol, 'AED');
});

test('currency formatting: INR formats with Indian commas and Rupee symbol', () => {
  const formatted = formatCurrency(145000, 'INR');
  assert.match(formatted, /₹\s?1,45,000/);
});

test('currency formatting: USD formats with Dollar sign and standard commas', () => {
  const formatted = formatCurrency(145000, 'USD');
  assert.match(formatted, /\$\s?145,000/);
});

test('currency formatting: EUR formats with Euro symbol', () => {
  const formatted = formatCurrency(145000, 'EUR');
  assert.ok(formatted.includes('€'));
});

test('currency formatting: GBP formats with Pound symbol', () => {
  const formatted = formatCurrency(145000, 'GBP');
  assert.match(formatted, /£\s?145,000/);
});

test('currency formatting: AED formats with AED prefix', () => {
  const formatted = formatCurrency(145000, 'AED');
  assert.ok(formatted.includes('AED') || formatted.includes('د.إ'));
});

test('compact formatting: handles regional scales (L/Cr for INR, M/B for USD/EUR/GBP/AED)', () => {
  // INR
  assert.equal(formatCompactCurrency(150000, 'INR'), '₹1.5L');
  assert.equal(formatCompactCurrency(20000000, 'INR'), '₹2Cr');
  assert.equal(formatCompactCurrency(45000, 'INR'), '₹45k');

  // USD
  assert.equal(formatCompactCurrency(1500000, 'USD'), '$1.5M');
  assert.equal(formatCompactCurrency(2000000000, 'USD'), '$2B');
  assert.equal(formatCompactCurrency(45000, 'USD'), '$45k');

  // EUR
  assert.equal(formatCompactCurrency(1500000, 'EUR'), '€1.5M');

  // GBP
  assert.equal(formatCompactCurrency(1500000, 'GBP'), '£1.5M');

  // AED
  assert.equal(formatCompactCurrency(1500000, 'AED'), 'AED 1.5M');
});

test('switching active currency updates global formatter without error', () => {
  setActiveCurrencyCode('USD');
  assert.equal(getActiveCurrencyCode(), 'USD');
  const usdVal = formatCurrency(50000);
  assert.ok(usdVal.includes('$'));

  setActiveCurrencyCode('INR');
  assert.equal(getActiveCurrencyCode(), 'INR');
  const inrVal = formatCurrency(50000);
  assert.ok(inrVal.includes('₹'));
});
