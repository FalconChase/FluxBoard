import { describe, expect, it } from 'vitest';
import { CURRENCIES, currencySymbol, formatPeso, isCurrency } from '../money';
import { MARKET_UNITS } from '../market';

describe('currencies', () => {
  it('names each one once, with a symbol', () => {
    expect(new Set(CURRENCIES.map((c) => c.value)).size).toBe(CURRENCIES.length);
    for (const c of CURRENCIES) expect(c.symbol.trim()).not.toBe('');
  });

  it('formats the ones the nodes offer', () => {
    expect(formatPeso(1500000, currencySymbol('yen'))).toBe('¥15,000');
    expect(formatPeso(2515, currencySymbol('baht'))).toBe('฿25.15');
    expect(formatPeso(100, currencySymbol('nzd'))).toBe('NZ$1');
    expect(currencySymbol('none')).toBe('');
    expect(isCurrency('custom')).toBe(false);
  });

  it('offers every one on Order Books and Progress Graphs', () => {
    expect(MARKET_UNITS.map((u) => u.value)).toEqual(['none', ...CURRENCIES.map((c) => c.value), 'custom']);
  });
});
