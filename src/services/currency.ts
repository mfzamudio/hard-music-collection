export type CurrencyCode =
  | 'USD'
  | 'CAD'
  | 'EUR'
  | 'GBP'
  | 'MXN'
  | 'AUD'
  | 'JPY'
  | 'CHF'
  | 'BRL'
  | 'NZD'
  | 'SEK'
  | 'ZAR';

export interface CurrencyMeta {
  code: CurrencyCode;
  prefix: string;
  decimals: number;
  label: string;
}

/**
 * All 12 currencies natively supported by Discogs `curr_abbr` and ECB/Frankfurter FX API.
 */
export const SUPPORTED_CURRENCIES: CurrencyMeta[] = [
  { code: 'CAD', prefix: 'CA$', decimals: 2, label: 'CAD — Canadian Dollar (CA$)' },
  { code: 'USD', prefix: '$', decimals: 2, label: 'USD — US Dollar ($)' },
  { code: 'EUR', prefix: '€', decimals: 2, label: 'EUR — Euro (€)' },
  { code: 'GBP', prefix: '£', decimals: 2, label: 'GBP — British Pound (£)' },
  { code: 'MXN', prefix: 'MX$', decimals: 2, label: 'MXN — Mexican Peso (MX$)' },
  { code: 'AUD', prefix: 'A$', decimals: 2, label: 'AUD — Australian Dollar (A$)' },
  { code: 'JPY', prefix: '¥', decimals: 0, label: 'JPY — Japanese Yen (¥)' },
  { code: 'CHF', prefix: 'CHF ', decimals: 2, label: 'CHF — Swiss Franc (CHF)' },
  { code: 'BRL', prefix: 'R$', decimals: 2, label: 'BRL — Brazilian Real (R$)' },
  { code: 'NZD', prefix: 'NZ$', decimals: 2, label: 'NZD — New Zealand Dollar (NZ$)' },
  { code: 'SEK', prefix: 'kr ', decimals: 2, label: 'SEK — Swedish Krona (kr)' },
  { code: 'ZAR', prefix: 'R ', decimals: 2, label: 'ZAR — South African Rand (R)' },
];

export const QUICK_CURRENCIES: CurrencyCode[] = ['CAD', 'USD', 'EUR', 'GBP', 'MXN'];

const CURRENCY_MAP: Record<CurrencyCode, CurrencyMeta> = SUPPORTED_CURRENCIES.reduce(
  (acc, meta) => {
    acc[meta.code] = meta;
    return acc;
  },
  {} as Record<CurrencyCode, CurrencyMeta>,
);

export const PREFERRED_CURRENCY_STORAGE = 'hmc_preferred_currency';
export const FX_RATES_STORAGE = 'hmc_fx_rates_cache';
const FX_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const FRANKFURTER_LATEST_URL = 'https://api.frankfurter.dev/v1/latest?base=USD';

export interface FxRatesSnapshot {
  base: 'USD';
  date: string;
  fetchedAt: string;
  rates: Record<string, number>;
}

export function isSupportedCurrency(code: string | null | undefined): code is CurrencyCode {
  if (!code) return false;
  return Object.prototype.hasOwnProperty.call(CURRENCY_MAP, code.trim().toUpperCase());
}

export function normalizeCurrencyCode(
  raw?: string | null,
  fallback: CurrencyCode = 'USD',
): CurrencyCode {
  if (!raw) return fallback;
  const upper = raw.trim().toUpperCase();
  return isSupportedCurrency(upper) ? upper : fallback;
}

export function getCurrencyMeta(code?: string | null): CurrencyMeta {
  return CURRENCY_MAP[normalizeCurrencyCode(code)];
}

export function getPreferredCurrency(): CurrencyCode {
  try {
    const raw = localStorage.getItem(PREFERRED_CURRENCY_STORAGE);
    return normalizeCurrencyCode(raw, 'USD');
  } catch {
    return 'USD';
  }
}

export function setPreferredCurrency(code: CurrencyCode): void {
  try {
    localStorage.setItem(PREFERRED_CURRENCY_STORAGE, normalizeCurrencyCode(code, 'USD'));
  } catch {
    // Ignore storage errors
  }
}

export function roundForCurrency(amount: number, currency?: string | null): number {
  const { decimals } = getCurrencyMeta(currency);
  const factor = Math.pow(10, decimals);
  return Math.round(amount * factor) / factor;
}

export function formatMoney(
  amount: number,
  currency?: string | null,
  options?: { compact?: boolean; signed?: boolean; wholeOnly?: boolean },
): string {
  const meta = getCurrencyMeta(currency);
  const abs = Math.abs(amount);
  const isNegative = amount < 0;
  const sign = isNegative ? '-' : options?.signed && amount > 0 ? '+' : '';

  let formattedNum: string;
  if (options?.wholeOnly || meta.decimals === 0) {
    formattedNum = Math.round(abs).toFixed(0);
  } else if (options?.compact && Number.isInteger(roundForCurrency(abs, meta.code))) {
    formattedNum = Math.round(abs).toFixed(0);
  } else {
    formattedNum = abs.toFixed(meta.decimals);
  }

  return `${sign}${meta.prefix}${formattedNum}`;
}

export function getCachedFxRates(): FxRatesSnapshot | null {
  try {
    const raw = localStorage.getItem(FX_RATES_STORAGE);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as FxRatesSnapshot;
    if (
      parsed &&
      parsed.base === 'USD' &&
      parsed.rates &&
      typeof parsed.rates === 'object' &&
      typeof parsed.fetchedAt === 'string'
    ) {
      return {
        ...parsed,
        rates: { ...parsed.rates, USD: 1 },
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function setCachedFxRates(snapshot: FxRatesSnapshot): void {
  try {
    localStorage.setItem(
      FX_RATES_STORAGE,
      JSON.stringify({ ...snapshot, rates: { ...snapshot.rates, USD: 1 } }),
    );
  } catch {
    // Ignore storage errors
  }
}

export function isFxCacheFresh(snapshot: FxRatesSnapshot | null): boolean {
  if (!snapshot) return false;
  const ts = Date.parse(snapshot.fetchedAt);
  if (!Number.isFinite(ts)) return false;
  return Date.now() - ts < FX_CACHE_TTL_MS;
}

let inFlightFxFetch: Promise<FxRatesSnapshot | null> | null = null;

/**
 * Fetches live ECB exchange rates from Frankfurter API (`api.frankfurter.dev`, $0, no API key, CORS `*`).
 * Caches for 24h in localStorage; falls back to stale cache when offline. Never invents hardcoded rates.
 */
export async function fetchLatestFxRates(force = false): Promise<FxRatesSnapshot | null> {
  const cached = getCachedFxRates();
  if (!force && isFxCacheFresh(cached)) {
    return cached;
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return cached;
  }

  if (inFlightFxFetch) return inFlightFxFetch;

  inFlightFxFetch = (async () => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(FRANKFURTER_LATEST_URL, {
        method: 'GET',
        signal: controller.signal,
      });
      if (!res.ok) return cached;
      const data = (await res.json()) as {
        date?: string;
        rates?: Record<string, number>;
      };
      if (!data.rates || typeof data.rates !== 'object') return cached;

      const snapshot: FxRatesSnapshot = {
        base: 'USD',
        date: data.date || new Date().toISOString().slice(0, 10),
        fetchedAt: new Date().toISOString(),
        rates: { ...data.rates, USD: 1 },
      };
      setCachedFxRates(snapshot);
      return snapshot;
    } catch {
      return cached;
    } finally {
      window.clearTimeout(timer);
      inFlightFxFetch = null;
    }
  })();

  return inFlightFxFetch;
}

/**
 * Converts an amount from `fromCurrency` to `toCurrency` using a USD-based FX rate table.
 * If currencies match, returns the rounded amount directly.
 * If FX rates are missing for either currency, returns `converted: false` and leaves the amount intact.
 */
export function convertCurrency(
  amount: number,
  fromCurrency: string | null | undefined,
  toCurrency: string | null | undefined,
  snapshot: FxRatesSnapshot | null | undefined,
): { value: number; currency: CurrencyCode; converted: boolean } {
  const from = normalizeCurrencyCode(fromCurrency, 'USD');
  const to = normalizeCurrencyCode(toCurrency, 'USD');

  if (from === to) {
    return { value: roundForCurrency(amount, to), currency: to, converted: false };
  }

  if (!snapshot?.rates) {
    return { value: roundForCurrency(amount, from), currency: from, converted: false };
  }

  const rateFrom = from === 'USD' ? 1 : snapshot.rates[from];
  const rateTo = to === 'USD' ? 1 : snapshot.rates[to];

  if (
    typeof rateFrom !== 'number' ||
    !Number.isFinite(rateFrom) ||
    rateFrom <= 0 ||
    typeof rateTo !== 'number' ||
    !Number.isFinite(rateTo) ||
    rateTo <= 0
  ) {
    return { value: roundForCurrency(amount, from), currency: from, converted: false };
  }

  const convertedVal = (amount / rateFrom) * rateTo;
  return {
    value: roundForCurrency(convertedVal, to),
    currency: to,
    converted: true,
  };
}

export function getExchangeRate(
  fromCurrency: CurrencyCode,
  toCurrency: CurrencyCode,
  snapshot: FxRatesSnapshot | null | undefined,
): number | null {
  if (fromCurrency === toCurrency) return 1;
  if (!snapshot?.rates) return null;
  const rFrom = fromCurrency === 'USD' ? 1 : snapshot.rates[fromCurrency];
  const rTo = toCurrency === 'USD' ? 1 : snapshot.rates[toCurrency];
  if (
    typeof rFrom !== 'number' ||
    !Number.isFinite(rFrom) ||
    rFrom <= 0 ||
    typeof rTo !== 'number' ||
    !Number.isFinite(rTo) ||
    rTo <= 0
  ) {
    return null;
  }
  return Math.round((rTo / rFrom) * 10000) / 10000;
}
