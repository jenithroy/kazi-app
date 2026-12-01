/**
 * Dual-currency support. Kazi ops span Nepal (NPR) and the UK (GBP); the
 * reference web app carries a single `GBP_RATE` constant and renders every
 * money value in the user's preferred currency with the other shown muted
 * alongside it. This module is the pure/formatting half of that — the
 * React state (which currency is "primary", persisted) lives in
 * `currency-context.tsx`.
 *
 * The rate is a parameter here, never a global read: `currency-store.ts` owns
 * the live GBP→NPR rate (fetched like the reference app does) and passes it in.
 * Billing's per-invoice *booked* rate deliberately stays the fixed `GBP_RATE` —
 * a stored invoice total must not drift with the market.
 */

export type Currency = 'NPR' | 'GBP';

/**
 * Matches the reference app's `GBP_RATE` in `src/constants.js`. 1 GBP = 200 NPR.
 * This is the *fallback*: the live rate from `currency-store.ts` replaces it for
 * display as soon as one arrives.
 */
export const GBP_RATE = 200;

export const CURRENCY_SYMBOL: Record<Currency, string> = {
  NPR: 'रु',
  GBP: '£',
};

export function toGBP(npr: number, rate: number = GBP_RATE): number {
  return npr / rate;
}

export function toNPR(value: number, from: Currency, rate: number = GBP_RATE): number {
  return from === 'GBP' ? value * rate : value;
}

/** Convert any amount between the two currencies. `convert(x, 'NPR', 'NPR')` is a no-op. */
export function convert(value: number, from: Currency, to: Currency, rate: number = GBP_RATE): number {
  if (from === to) return value;
  return to === 'GBP' ? toGBP(value, rate) : toNPR(value, from, rate);
}

/**
 * Format an amount that is *already in* `cur`. NPR is whole-rupee with Nepali
 * lakh grouping (१,२३,४५६ style digits stay Latin) and the `रु` glyph the
 * design uses; GBP shows pence only when the amount isn't round.
 */
/** The website's rounding: half away from zero, and never a minus on zero. */
function roundedAmount(value: number): number {
  const n = Number(value) || 0;
  const r = Math.sign(n) * Math.round(Math.abs(n));
  return r === 0 ? 0 : r;
}

/** Full figure, sign first as the website writes it: `-रु 43,99,860` for rupees, `-£6.50` for pounds. */
export function asCurrency(value: number, cur: Currency): string {
  if (cur === 'NPR') {
    const n = roundedAmount(value);
    return `${n < 0 ? '-' : ''}${CURRENCY_SYMBOL.NPR} ${Math.abs(n).toLocaleString('en-IN')}`;
  }
  const abs = Math.abs(value);
  const rounded = Math.abs(abs - Math.round(abs)) < 0.005;
  const digits = abs.toLocaleString('en-GB', {
    minimumFractionDigits: rounded ? 0 : 2,
    maximumFractionDigits: rounded ? 0 : 2,
  });
  return `${value < 0 ? '-' : ''}${CURRENCY_SYMBOL.GBP}${digits}`;
}

/**
 * Compact "रु 41.2L" / "£20.6k" formatting for KPI tiles and chart labels,
 * matching the website's short form, sign first (`-रु 43.9L`).
 */
export function asCompactCurrency(value: number, cur: Currency): string {
  if (cur === 'NPR') {
    const n = roundedAmount(value);
    const sign = n < 0 ? '-' : '';
    if (Math.abs(n) < 100000) return `${sign}${CURRENCY_SYMBOL.NPR} ${Math.abs(n).toLocaleString('en-IN')}`;
    return `${sign}${CURRENCY_SYMBOL.NPR} ${(Math.abs(n) / 100000).toFixed(1).replace(/\.0$/, '')}L`;
  }
  if (Math.abs(value) < 1000) return asCurrency(value, 'GBP');
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  if (abs < 1000000) return `${sign}${CURRENCY_SYMBOL.GBP}${(abs / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return `${sign}${CURRENCY_SYMBOL.GBP}${(abs / 1000000).toFixed(2).replace(/\.00$/, '')}m`;
}

export interface MoneyParts {
  /** The amount in the user's preferred currency, formatted. */
  primary: string;
  /** The same amount in the other currency, formatted — shown muted next to `primary`. */
  secondary: string;
}

/**
 * Given an NPR amount and the user's preferred currency, produce both the
 * primary and secondary display strings.
 */
export function moneyParts(
  npr: number,
  primaryCurrency: Currency,
  compact = false,
  rate: number = GBP_RATE,
): MoneyParts {
  const fmt = compact ? asCompactCurrency : asCurrency;
  const gbp = compact ? asCompactConvertedGBP(toGBP(npr, rate)) : asConvertedGBP(toGBP(npr, rate));
  if (primaryCurrency === 'GBP') {
    return { primary: gbp, secondary: fmt(npr, 'NPR') };
  }
  return { primary: fmt(npr, 'NPR'), secondary: gbp };
}

/**
 * A GBP amount that came from converting rupees, rather than one someone typed.
 * The reference rounds these to whole pounds (`roundAmount(n / rate)`), which
 * reads right for the invoice-sized numbers this ERP mostly shows — but a
 * रु 22 trim would render as "£0", so anything under £100 keeps its pence.
 */
export function asConvertedGBP(value: number): string {
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  // The minus belongs outside the symbol — "£-92.40" reads as a typo.
  if (abs >= 100 || Number.isInteger(abs)) return `${sign}${asCurrency(Math.round(abs), 'GBP')}`;
  return `${sign}${CURRENCY_SYMBOL.GBP}${abs.toLocaleString('en-GB', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/**
 * Compact pounds for a converted amount. `asCompactCurrency` only abbreviates
 * from £1k up and prints exact pence below it, which is more precision than a
 * KPI tile wants — under £1k this rounds the way {@link asConvertedGBP} does.
 */
export function asCompactConvertedGBP(value: number): string {
  return Math.abs(value) < 1000 ? asConvertedGBP(value) : asCompactCurrency(value, 'GBP');
}
