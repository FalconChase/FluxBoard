/**
 * Money helpers (Falcon, 2026-10-24 — valued items for the Economics
 * category; "hanggang 2 decimal lang rounded na").
 *
 * An item's `value` is an INTEGER number of centavos, never a float of
 * pesos, so splitting/summing money never drifts. Only these helpers
 * convert at the edges: user input in pesos goes through
 * `pesoToCentavos` (rounded to 2 decimals), anything shown to a person
 * goes through `formatPeso`. Pure functions, no layer dependencies.
 */

/** Pesos (typed by a person) -> integer centavos, rounded to the
 * nearest centavo. Non-finite input becomes 0. The tiny epsilon makes
 * a typed 1.005 round up the way a person expects. */
export function pesoToCentavos(pesos: number): number {
  if (!Number.isFinite(pesos)) return 0;
  const sign = pesos < 0 ? -1 : 1;
  return sign * Math.round(Math.abs(pesos) * 100 + 1e-9);
}

/** Integer centavos -> pesos, for display/input fields only. */
export function centavosToPeso(centavos: number): number {
  return centavos / 100;
}

/** "$1,000" for whole units, "$1,000.50" otherwise (US dollar by default; pass another symbol to override). */
export function formatPeso(centavos: number, symbol = '$'): string {
  const negative = centavos < 0;
  const abs = Math.abs(Math.round(centavos));
  const whole = Math.floor(abs / 100);
  const cents = abs % 100;
  const wholeText = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const body = cents === 0 ? wholeText : `${wholeText}.${cents.toString().padStart(2, '0')}`;
  return `${negative ? '-' : ''}${symbol}${body}`;
}

/** The currencies a money node, Order Book or Progress Graph can be labelled
 * with. A label only changes the symbol shown: nothing is converted. */
export const CURRENCIES = [
  { value: 'dollar', label: '$ US Dollar', symbol: '$' },
  { value: 'peso', label: '₱ Philippine Peso', symbol: '₱' },
  { value: 'euro', label: '€ Euro', symbol: '€' },
  { value: 'pound', label: '£ British Pound', symbol: '£' },
  { value: 'yen', label: '¥ Japanese Yen', symbol: '¥' },
  { value: 'yuan', label: 'CN¥ Chinese Yuan', symbol: 'CN¥' },
  { value: 'franc', label: 'CHF Swiss Franc', symbol: 'CHF ' },
  { value: 'aud', label: 'A$ Australian Dollar', symbol: 'A$' },
  { value: 'nzd', label: 'NZ$ New Zealand Dollar', symbol: 'NZ$' },
  { value: 'cad', label: 'C$ Canadian Dollar', symbol: 'C$' },
  { value: 'hkd', label: 'HK$ Hong Kong Dollar', symbol: 'HK$' },
  { value: 'sgd', label: 'S$ Singapore Dollar', symbol: 'S$' },
  { value: 'baht', label: '฿ Thai Baht', symbol: '฿' },
  { value: 'won', label: '₩ Korean Won', symbol: '₩' },
  { value: 'rupee', label: '₹ Indian Rupee', symbol: '₹' },
  { value: 'rupiah', label: 'Rp Indonesian Rupiah', symbol: 'Rp' },
  { value: 'ringgit', label: 'RM Malaysian Ringgit', symbol: 'RM' },
  { value: 'dong', label: '₫ Vietnamese Dong', symbol: '₫' },
  { value: 'real', label: 'R$ Brazilian Real', symbol: 'R$' },
  { value: 'mxn', label: 'MX$ Mexican Peso', symbol: 'MX$' },
  { value: 'rand', label: 'R South African Rand', symbol: 'R' },
  { value: 'lira', label: '₺ Turkish Lira', symbol: '₺' },
  { value: 'ruble', label: '₽ Russian Ruble', symbol: '₽' },
  { value: 'shekel', label: '₪ Israeli Shekel', symbol: '₪' },
  { value: 'naira', label: '₦ Nigerian Naira', symbol: '₦' },
  { value: 'dirham', label: 'AED UAE Dirham', symbol: 'AED ' },
  { value: 'riyal', label: 'SAR Saudi Riyal', symbol: 'SAR ' },
  { value: 'zloty', label: 'zł Polish Zloty', symbol: 'zł' },
  { value: 'krona', label: 'kr Krona / Krone', symbol: 'kr' },
] as const;

export type CurrencyCode = (typeof CURRENCIES)[number]['value'];

/** Per-node currency label (Falcon, 2026-10-24: "by node pala dapat
 * iset ang label"): 'none' (numbers only) or a currency. Stored in a
 * node's config as `currencyLabel`. */
export type CurrencyLabel = 'none' | CurrencyCode;

export function isCurrency(label: unknown): label is CurrencyCode {
  return CURRENCIES.some((c) => c.value === label);
}

export function currencySymbol(label: unknown): string {
  return CURRENCIES.find((c) => c.value === label)?.symbol ?? '';
}

/** Split centavos across weights with none lost or invented: shares
 * are floored, leftover centavos go one at a time starting at index 0
 * (the natural home for a "pay yourself first" savings share). For the
 * future Allocator node, defined here so the 2-decimal rule lives in
 * one place. */
export function splitCentavos(totalCentavos: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + (b > 0 ? b : 0), 0);
  if (sum <= 0 || weights.length === 0) return weights.map(() => 0);
  const shares = weights.map((w) => Math.floor((totalCentavos * Math.max(0, w)) / sum));
  let leftover = totalCentavos - shares.reduce((a, b) => a + b, 0);
  for (let i = 0; leftover > 0; i = (i + 1) % shares.length) {
    if ((weights[i] ?? 0) > 0) {
      shares[i] = (shares[i] ?? 0) + 1;
      leftover -= 1;
    }
  }
  return shares;
}
