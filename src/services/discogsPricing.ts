import type {
  CollectionItem,
  MediaCondition,
  MediaFormat,
  PriceSource,
} from '../types/collection';
import { bulkPutItems, markPendingSync } from '../db/repository';
import {
  convertCurrency,
  fetchLatestFxRates,
  getPreferredCurrency,
  normalizeCurrencyCode,
  roundForCurrency,
  type CurrencyCode,
  type FxRatesSnapshot,
} from './currency';
import {
  getEquivalentBarcodes,
  normalizeCatalogNumber,
  normalizeText,
  tokenSimilarity,
} from './normalize';

const DISCOGS_TOKEN_STORAGE = 'hmc_discogs_token';
const DISCOGS_BASE_URL_STORAGE = 'hmc_discogs_api_base';
export const DEFAULT_DISCOGS_API_BASE = 'https://api.discogs.com';

export function getDiscogsToken(): string {
  try {
    return localStorage.getItem(DISCOGS_TOKEN_STORAGE) || '';
  } catch {
    return '';
  }
}

export function setDiscogsToken(token: string): void {
  try {
    const cleaned = token.trim();
    if (!cleaned) {
      localStorage.removeItem(DISCOGS_TOKEN_STORAGE);
    } else {
      localStorage.setItem(DISCOGS_TOKEN_STORAGE, cleaned);
    }
  } catch {
    // Ignore storage errors
  }
}

export function normalizeDiscogsBaseUrl(raw: string): string {
  const cleaned = raw.trim().replace(/\/+$/, '');
  if (!cleaned) return DEFAULT_DISCOGS_API_BASE;
  if (!/^https?:\/\//i.test(cleaned)) return DEFAULT_DISCOGS_API_BASE;
  return cleaned;
}

export function getDiscogsApiBaseUrl(): string {
  try {
    return normalizeDiscogsBaseUrl(
      localStorage.getItem(DISCOGS_BASE_URL_STORAGE) || DEFAULT_DISCOGS_API_BASE,
    );
  } catch {
    return DEFAULT_DISCOGS_API_BASE;
  }
}

export function setDiscogsApiBaseUrl(url: string): void {
  try {
    const cleaned = url.trim().replace(/\/+$/, '');
    if (!cleaned || cleaned === DEFAULT_DISCOGS_API_BASE) {
      localStorage.removeItem(DISCOGS_BASE_URL_STORAGE);
    } else {
      localStorage.setItem(DISCOGS_BASE_URL_STORAGE, normalizeDiscogsBaseUrl(cleaned));
    }
  } catch {
    // Ignore storage errors
  }
}

export function isDiscogsConfigured(): boolean {
  return Boolean(getDiscogsToken());
}

export interface DiscogsSearchCandidate {
  id: number;
  title?: string;
  year?: string | number;
  catno?: string;
  barcode?: string[];
  format?: string[];
  country?: string;
  uri?: string;
  cover_image?: string;
  community?: {
    have?: number;
    want?: number;
  };
}

export interface DiscogsPriceEntry {
  currency?: string;
  value?: number;
}

export type DiscogsPriceSuggestionsMap = Record<string, DiscogsPriceEntry>;

export interface DiscogsMarketplaceStats {
  lowest_price?: DiscogsPriceEntry | null;
  num_for_sale?: number;
  blocked_from_sale?: boolean;
}

export interface DiscogsValuationQuery {
  artist?: string;
  title?: string;
  barcode?: string;
  catalogNumber?: string;
  format?: MediaFormat;
  releaseYear?: number;
  mediaCondition?: MediaCondition | '';
  targetCurrency?: CurrencyCode;
}

export interface DiscogsValuationResult {
  discogsReleaseId: number;
  discogsUrl: string;
  estimatedValue?: number;
  priceSource?: Extract<PriceSource, 'discogs_median' | 'discogs_suggested' | 'discogs_lowest'>;
  priceCurrency: string;
  matchedCondition?: MediaCondition;
  priceFetchedAt: string;
  discogsLowestPrice?: number;
  discogsMedianPrice?: number;
  discogsNumForSale?: number;
  discogsHave?: number;
  discogsWant?: number;
  suggestionsAuthRequired?: boolean;
  priceSuggestions?: Partial<Record<MediaCondition, { value: number; currency: string }>>;
}

export const GOLDMINE_TO_DISCOGS_KEY: Record<MediaCondition, string> = {
  M: 'Mint (M)',
  NM: 'Near Mint (NM or M-)',
  'VG+': 'Very Good Plus (VG+)',
  VG: 'Very Good (VG)',
  'G+': 'Good Plus (G+)',
  G: 'Good (G)',
  F: 'Fair (F)',
  P: 'Poor (P)',
};

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Normalizes Discogs `/marketplace/price_suggestions/{release_id}` response into
 * our Goldmine grade keys (`M`, `NM`, `VG+`, `VG`, `G+`, `G`, `F`, `P`).
 */
export function normalizePriceSuggestions(
  raw: DiscogsPriceSuggestionsMap | null | undefined,
): Partial<Record<MediaCondition, { value: number; currency: string }>> {
  const out: Partial<Record<MediaCondition, { value: number; currency: string }>> = {};
  if (!raw || typeof raw !== 'object') return out;

  for (const [grade, discogsKey] of Object.entries(GOLDMINE_TO_DISCOGS_KEY) as Array<
    [MediaCondition, string]
  >) {
    const entry = raw[discogsKey];
    if (entry && typeof entry.value === 'number' && Number.isFinite(entry.value) && entry.value > 0) {
      out[grade] = {
        value: round2(entry.value),
        currency: (entry.currency || 'USD').toUpperCase(),
      };
    }
  }
  return out;
}

/**
 * Converts all price suggestions into `targetCurrency` using cached/live FX rates when needed.
 */
export function convertPriceSuggestions(
  suggestions: Partial<Record<MediaCondition, { value: number; currency: string }>>,
  targetCurrency: CurrencyCode,
  fxRates: FxRatesSnapshot | null | undefined,
): Partial<Record<MediaCondition, { value: number; currency: string }>> {
  const out: Partial<Record<MediaCondition, { value: number; currency: string }>> = {};
  for (const [grade, entry] of Object.entries(suggestions) as Array<
    [MediaCondition, { value: number; currency: string }]
  >) {
    if (!entry) continue;
    const conv = convertCurrency(entry.value, entry.currency, targetCurrency, fxRates);
    out[grade] = { value: conv.value, currency: conv.currency };
  }
  return out;
}

const PLAYABLE_COLLECTOR_GRADES: MediaCondition[] = ['VG', 'VG+', 'NM'];

/**
 * Computes the intermediate (median) market price across Discogs Goldmine price suggestions.
 * When standard playable collector grades (`VG`, `VG+`, `NM`) are present, computes the median
 * over those grades (centered on `VG+`) so damaged bargain-bin grades (`P`, `F`, `G`, `G+`)
 * and sealed `M` outliers do not skew the reference valuation. Falls back to all available
 * grades if none of the playable grades exist.
 */
export function computeMedianSuggestedPrice(
  suggestions: Partial<Record<MediaCondition, { value: number; currency: string }>>,
): { value: number; currency: string; condition: MediaCondition } | null {
  const allEntries = (
    Object.entries(suggestions) as Array<[MediaCondition, { value: number; currency: string }]>
  )
    .filter(([, e]) => e && typeof e.value === 'number' && Number.isFinite(e.value) && e.value > 0)
    .sort((a, b) => a[1].value - b[1].value);

  if (allEntries.length === 0) return null;

  const playableEntries = allEntries.filter(([grade]) =>
    PLAYABLE_COLLECTOR_GRADES.includes(grade),
  );
  const pool = playableEntries.length > 0 ? playableEntries : allEntries;

  const mid = Math.floor(pool.length / 2);
  const currency = pool[mid][1].currency;

  if (pool.length % 2 === 1) {
    return {
      value: roundForCurrency(pool[mid][1].value, currency),
      currency,
      condition: pool[mid][0],
    };
  }

  const lower = pool[mid - 1];
  const upper = pool[mid];
  const medianVal = roundForCurrency((lower[1].value + upper[1].value) / 2, currency);
  return {
    value: medianVal,
    currency,
    condition: upper[0],
  };
}

/**
 * Picks the best suggested market price:
 * - If `mediaCondition` is explicitly graded on the record, returns that exact condition's suggestion.
 * - If `mediaCondition` is unset, returns the intermediate (statistical median) across all grades.
 */
export function pickSuggestedPriceForCondition(
  suggestions: Partial<Record<MediaCondition, { value: number; currency: string }>>,
  mediaCondition?: MediaCondition | '',
): { value: number; currency: string; condition: MediaCondition } | null {
  if (mediaCondition && suggestions[mediaCondition]) {
    return { ...suggestions[mediaCondition]!, condition: mediaCondition };
  }
  return computeMedianSuggestedPrice(suggestions);
}

/**
 * Scores Discogs `/database/search` results to pick the closest physical release pressing.
 */
export function pickBestDiscogsSearchResult(
  candidates: DiscogsSearchCandidate[],
  query: DiscogsValuationQuery,
): DiscogsSearchCandidate | null {
  if (!candidates || candidates.length === 0) return null;

  const queryBarcodes = query.barcode ? new Set(getEquivalentBarcodes(query.barcode)) : null;
  const queryCat = normalizeCatalogNumber(query.catalogNumber);
  const queryCombined = normalizeText(`${query.artist ?? ''} ${query.title ?? ''}`);
  const queryArtist = normalizeText(query.artist ?? '');
  const queryTitle = normalizeText(query.title ?? '');

  let best: DiscogsSearchCandidate | null = null;
  let bestScore = -Infinity;

  for (const cand of candidates) {
    if (!cand || typeof cand.id !== 'number') continue;
    let score = 0;

    // 1. Barcode exact equivalence match
    if (queryBarcodes && Array.isArray(cand.barcode)) {
      const hasBarcodeMatch = cand.barcode.some((b) =>
        getEquivalentBarcodes(b).some((eq) => queryBarcodes.has(eq)),
      );
      if (hasBarcodeMatch) score += 55;
    }

    // 2. Catalog number exact match
    if (queryCat && cand.catno) {
      const candCat = normalizeCatalogNumber(cand.catno);
      if (candCat && candCat === queryCat) score += 40;
      else if (candCat && (candCat.includes(queryCat) || queryCat.includes(candCat))) score += 18;
    }

    // 3. Format match (Vinyl vs CD) with strong cross-format mismatch penalty
    if (query.format && Array.isArray(cand.format)) {
      const joinedFmt = cand.format.join(' ').toLowerCase();
      const isVinylCand = /\b(vinyl|lp|12"|7"|10")\b/.test(joinedFmt);
      const isCdCand = /\bcd\b/.test(joinedFmt);
      if (query.format === 'vinyl') {
        if (isVinylCand) score += 25;
        else if (isCdCand) score -= 45;
      }
      if (query.format === 'cd') {
        if (isCdCand) score += 25;
        else if (isVinylCand) score -= 45;
      }
    }

    // 4. Release year proximity
    if (query.releaseYear && cand.year) {
      const candYear = Number.parseInt(String(cand.year), 10);
      if (Number.isFinite(candYear)) {
        const diff = Math.abs(candYear - query.releaseYear);
        if (diff === 0) score += 15;
        else if (diff <= 2) score += 8;
      }
    }

    // 5. Artist + title similarity (Discogs search `title` is formatted as "Artist - Album")
    if (cand.title && queryCombined) {
      const candNorm = normalizeText(cand.title);
      const sim = tokenSimilarity(candNorm, queryCombined);
      score += Math.round(sim * 35);
      if (queryArtist && candNorm.includes(queryArtist)) score += 8;
      if (queryTitle && candNorm.includes(queryTitle)) score += 10;
    }

    // 6. Community demand tie-breaker (more established main pressings tend to have price history)
    const pop = (cand.community?.have ?? 0) + (cand.community?.want ?? 0);
    if (pop > 0) {
      score += Math.min(10, Math.round(Math.log10(pop + 1) * 3));
    }

    if (score > bestScore) {
      bestScore = score;
      best = cand;
    }
  }

  return best;
}

class DiscogsHttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function discogsFetchJson<T>(
  pathWithQuery: string,
  token: string,
  baseUrl = getDiscogsApiBaseUrl(),
  timeoutMs = 10000,
): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${baseUrl}${pathWithQuery}`, {
      method: 'GET',
      headers: {
        Authorization: `Discogs token=${token.trim()}`,
        Accept: 'application/vnd.discogs.v2.discogs+json',
      },
      signal: controller.signal,
    });

    if (!res.ok) {
      let msg = `Discogs API HTTP ${res.status}`;
      try {
        const errJson = (await res.json()) as { message?: string };
        if (errJson.message) msg = errJson.message;
      } catch {
        // Keep status message
      }
      throw new DiscogsHttpError(res.status, msg);
    }

    return (await res.json()) as T;
  } finally {
    window.clearTimeout(timer);
  }
}

export interface DiscogsConnectionTestResult {
  priceSuggestionsEnabled: boolean;
  sellerCurrency?: string;
}

export async function testDiscogsConnection(
  token: string,
  baseUrl = DEFAULT_DISCOGS_API_BASE,
): Promise<DiscogsConnectionTestResult> {
  const cleanToken = token.trim();
  if (!cleanToken) throw new Error('Discogs Personal Access Token is required.');
  const cleanBase = normalizeDiscogsBaseUrl(baseUrl);
  const searchRes = await discogsFetchJson<{ results?: Array<{ id?: number }> }>(
    '/database/search?q=Pink+Floyd&type=release&per_page=1',
    cleanToken,
    cleanBase,
  );

  // Probe price_suggestions to tell the user immediately whether Seller Settings is unlocked
  const probeId = searchRes.results?.[0]?.id ?? 249504;
  try {
    const rawSuggestions = await discogsFetchJson<DiscogsPriceSuggestionsMap>(
      `/marketplace/price_suggestions/${probeId}`,
      cleanToken,
      cleanBase,
    );
    const first = Object.values(normalizePriceSuggestions(rawSuggestions))[0];
    return {
      priceSuggestionsEnabled: true,
      sellerCurrency: first?.currency,
    };
  } catch (err) {
    const status = err instanceof DiscogsHttpError ? err.status : 0;
    const msg = err instanceof Error ? err.message : '';
    if (status === 401 || status === 403 || /seller|401|403/i.test(msg)) {
      return { priceSuggestionsEnabled: false };
    }
    return { priceSuggestionsEnabled: true };
  }
}

async function searchDiscogsRelease(
  query: DiscogsValuationQuery,
  token: string,
  baseUrl: string,
): Promise<DiscogsSearchCandidate | null> {
  const attempts: URLSearchParams[] = [];

  if (query.barcode?.trim()) {
    const p = new URLSearchParams({
      type: 'release',
      barcode: query.barcode.trim(),
      per_page: '8',
    });
    attempts.push(p);
  }

  if (query.catalogNumber?.trim()) {
    const p = new URLSearchParams({
      type: 'release',
      catno: query.catalogNumber.trim(),
      per_page: '8',
    });
    if (query.artist?.trim()) p.set('artist', query.artist.trim());
    attempts.push(p);
  }

  if (query.artist?.trim() || query.title?.trim()) {
    const withFormat = new URLSearchParams({ type: 'release', per_page: '8' });
    if (query.artist?.trim()) withFormat.set('artist', query.artist.trim());
    if (query.title?.trim()) withFormat.set('release_title', query.title.trim());
    if (query.format === 'vinyl') withFormat.set('format', 'Vinyl');
    if (query.format === 'cd') withFormat.set('format', 'CD');
    attempts.push(withFormat);

    // Fallback without strict format filter if Discogs tagged it under LP / Album / Box Set
    if (query.format) {
      const noFormat = new URLSearchParams({ type: 'release', per_page: '8' });
      if (query.artist?.trim()) noFormat.set('artist', query.artist.trim());
      if (query.title?.trim()) noFormat.set('release_title', query.title.trim());
      attempts.push(noFormat);
    }
  }

  for (const params of attempts) {
    try {
      const data = await discogsFetchJson<{ results?: DiscogsSearchCandidate[] }>(
        `/database/search?${params.toString()}`,
        token,
        baseUrl,
      );
      if (Array.isArray(data.results) && data.results.length > 0) {
        const picked = pickBestDiscogsSearchResult(data.results, query);
        if (picked) return picked;
      }
    } catch (err) {
      // Surface auth/rate errors immediately instead of looping
      const msg = err instanceof Error ? err.message : '';
      if (/401|403|429|authenticate|rate limit/i.test(msg)) {
        throw err;
      }
    }
  }

  return null;
}

/**
 * Fetches an automated reference market value for a Vinyl/CD release from Discogs API:
 * 1) Finds the best matching pressing via `/database/search`
 * 2) Queries `/marketplace/price_suggestions/{id}` (intermediate median / condition-graded) and
 *    `/marketplace/stats/{id}?curr_abbr={targetCurrency}` (`lowest_price` + `num_for_sale`) in parallel.
 * 3) Automatically converts foreign currencies into the user's preferred currency via cached ECB FX rates.
 */
export async function fetchDiscogsReferencePrice(
  query: DiscogsValuationQuery,
  existingReleaseId?: number,
  prefetchedFxRates?: FxRatesSnapshot | null,
): Promise<DiscogsValuationResult | null> {
  const token = getDiscogsToken();
  if (!token) return null;

  const baseUrl = getDiscogsApiBaseUrl();
  const targetCurrency: CurrencyCode = normalizeCurrencyCode(
    query.targetCurrency,
    getPreferredCurrency(),
  );

  let releaseId = existingReleaseId;
  let releaseUri: string | undefined;
  let have: number | undefined;
  let want: number | undefined;

  if (!releaseId) {
    const match = await searchDiscogsRelease(query, token, baseUrl);
    if (!match) return null;
    releaseId = match.id;
    releaseUri = match.uri;
    have = match.community?.have;
    want = match.community?.want;
  }

  const [suggestionsSettled, statsSettled] = await Promise.allSettled([
    discogsFetchJson<DiscogsPriceSuggestionsMap>(
      `/marketplace/price_suggestions/${releaseId}`,
      token,
      baseUrl,
    ),
    discogsFetchJson<DiscogsMarketplaceStats>(
      `/marketplace/stats/${releaseId}?curr_abbr=${encodeURIComponent(targetCurrency)}`,
      token,
      baseUrl,
    ),
  ]);

  const rawSuggestions =
    suggestionsSettled.status === 'fulfilled' ? suggestionsSettled.value : undefined;
  const stats = statsSettled.status === 'fulfilled' ? statsSettled.value : undefined;

  let suggestionsAuthRequired = false;
  if (suggestionsSettled.status === 'rejected') {
    const err = suggestionsSettled.reason;
    const status = err instanceof DiscogsHttpError ? err.status : 0;
    const msg = err instanceof Error ? err.message : '';
    if (status === 401 || status === 403 || /seller|401|403/i.test(msg)) {
      suggestionsAuthRequired = true;
    }
  }

  let normalizedSuggestions = normalizePriceSuggestions(rawSuggestions);

  const rawLowestVal =
    stats?.lowest_price &&
    typeof stats.lowest_price.value === 'number' &&
    Number.isFinite(stats.lowest_price.value) &&
    stats.lowest_price.value > 0
      ? roundForCurrency(stats.lowest_price.value, stats.lowest_price.currency || targetCurrency)
      : undefined;
  const rawLowestCurr = normalizeCurrencyCode(stats?.lowest_price?.currency, targetCurrency);

  // Check whether any returned currency needs FX conversion into `targetCurrency`
  const firstSuggestionCurr = Object.values(normalizedSuggestions)[0]?.currency;
  const needsFx =
    (firstSuggestionCurr && normalizeCurrencyCode(firstSuggestionCurr, 'USD') !== targetCurrency) ||
    (rawLowestVal !== undefined && rawLowestCurr !== targetCurrency);

  let fxRates = prefetchedFxRates ?? null;
  if (needsFx && !fxRates) {
    fxRates = await fetchLatestFxRates(false);
  }

  if (Object.keys(normalizedSuggestions).length > 0 && fxRates) {
    normalizedSuggestions = convertPriceSuggestions(normalizedSuggestions, targetCurrency, fxRates);
  }

  let lowestVal = rawLowestVal;
  let lowestCurr: CurrencyCode = rawLowestCurr;
  if (rawLowestVal !== undefined && rawLowestCurr !== targetCurrency && fxRates) {
    const conv = convertCurrency(rawLowestVal, rawLowestCurr, targetCurrency, fxRates);
    lowestVal = conv.value;
    lowestCurr = conv.currency;
  }

  const medianPick = computeMedianSuggestedPrice(normalizedSuggestions);
  const hasExplicitMatch = Boolean(
    query.mediaCondition && normalizedSuggestions[query.mediaCondition],
  );
  const suggestedPick = pickSuggestedPriceForCondition(
    normalizedSuggestions,
    query.mediaCondition,
  );

  const estimatedValue = suggestedPick?.value ?? lowestVal;
  const priceSource:
    | Extract<PriceSource, 'discogs_median' | 'discogs_suggested' | 'discogs_lowest'>
    | undefined = suggestedPick
    ? hasExplicitMatch
      ? 'discogs_suggested'
      : 'discogs_median'
    : lowestVal !== undefined
      ? 'discogs_lowest'
      : undefined;
  const priceCurrency = suggestedPick?.currency ?? lowestCurr;

  const discogsUrl = releaseUri
    ? releaseUri.startsWith('http')
      ? releaseUri
      : `https://www.discogs.com${releaseUri}`
    : `https://www.discogs.com/release/${releaseId}`;

  return {
    discogsReleaseId: releaseId,
    discogsUrl,
    estimatedValue,
    priceSource,
    priceCurrency,
    matchedCondition: suggestedPick?.condition,
    priceFetchedAt: new Date().toISOString(),
    discogsLowestPrice: lowestVal,
    discogsMedianPrice: medianPick?.value,
    discogsNumForSale: typeof stats?.num_for_sale === 'number' ? stats.num_for_sale : undefined,
    discogsHave: have,
    discogsWant: want,
    suggestionsAuthRequired,
    priceSuggestions:
      Object.keys(normalizedSuggestions).length > 0 ? normalizedSuggestions : undefined,
  };
}

export interface DiscogsBackfillProgress {
  completed: number;
  total: number;
  valuedCount: number;
  currentLabel: string;
}

export interface DiscogsBackfillSummary {
  valuedCount: number;
  processed: number;
  sellerSettingsNeeded: boolean;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

/**
 * Throttled batch Discogs valuation backfill for existing collection items.
 * Pauses ~2.2s between records to stay well within Discogs' 60 req/min rate limit.
 */
export async function backfillDiscogsPrices(
  items: CollectionItem[],
  options?: {
    forceRefresh?: boolean;
    targetCurrency?: CurrencyCode;
    onProgress?: (progress: DiscogsBackfillProgress) => void;
  },
): Promise<DiscogsBackfillSummary> {
  const token = getDiscogsToken();
  if (!token) return { valuedCount: 0, processed: 0, sellerSettingsNeeded: false };

  const targetCurrency = normalizeCurrencyCode(options?.targetCurrency, getPreferredCurrency());
  const force = Boolean(options?.forceRefresh);
  const targets = items.filter((item) => {
    if (item.deletedAt) return false;
    if (force) return item.priceSource !== 'manual';
    return item.estimatedValue === undefined;
  });

  if (targets.length === 0) return { valuedCount: 0, processed: 0, sellerSettingsNeeded: false };

  // Fetch/read FX rates once before looping so conversions add zero latency per record
  const fxRates = await fetchLatestFxRates(false);

  let valuedCount = 0;
  let processed = 0;
  let sellerSettingsNeeded = false;

  for (let i = 0; i < targets.length; i++) {
    const item = targets[i];
    options?.onProgress?.({
      completed: i,
      total: targets.length,
      valuedCount,
      currentLabel: `${item.artist} — ${item.title}`,
    });

    try {
      const valuation = await fetchDiscogsReferencePrice(
        {
          artist: item.artist,
          title: item.title,
          barcode: item.barcode,
          catalogNumber: item.catalogNumber,
          format: item.format,
          releaseYear: item.releaseYear,
          mediaCondition: item.mediaCondition,
          targetCurrency,
        },
        item.discogsReleaseId,
        fxRates,
      );

      processed++;
      if (valuation?.suggestionsAuthRequired) {
        sellerSettingsNeeded = true;
      }

      if (valuation && valuation.estimatedValue !== undefined) {
        const now = new Date().toISOString();
        await bulkPutItems([
          {
            ...item,
            estimatedValue: valuation.estimatedValue,
            priceSource: valuation.priceSource,
            priceCurrency: valuation.priceCurrency,
            priceFetchedAt: valuation.priceFetchedAt,
            discogsReleaseId: valuation.discogsReleaseId,
            discogsUrl: valuation.discogsUrl || item.discogsUrl,
            discogsLowestPrice: valuation.discogsLowestPrice,
            discogsNumForSale: valuation.discogsNumForSale,
            discogsHave: valuation.discogsHave ?? item.discogsHave,
            discogsWant: valuation.discogsWant ?? item.discogsWant,
            updatedAt: now,
          },
        ]);
        valuedCount++;
      }
    } catch (err) {
      processed++;
      const msg = err instanceof Error ? err.message : '';
      if (/401|403|429|authenticate|rate limit/i.test(msg)) {
        // Stop batch immediately on auth failure or rate limit
        break;
      }
    }

    options?.onProgress?.({
      completed: i + 1,
      total: targets.length,
      valuedCount,
      currentLabel: `${item.artist} — ${item.title}`,
    });

    if (i < targets.length - 1) {
      await sleep(2200);
    }
  }

  if (valuedCount > 0) {
    markPendingSync(true);
  }

  return { valuedCount, processed, sellerSettingsNeeded };
}
