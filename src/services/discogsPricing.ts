import type {
  CollectionItem,
  MediaCondition,
  MediaFormat,
  PriceSource,
} from '../types/collection';
import { bulkPutItems, markPendingSync } from '../db/repository';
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
}

export interface DiscogsValuationResult {
  discogsReleaseId: number;
  discogsUrl: string;
  estimatedValue?: number;
  priceSource?: Extract<PriceSource, 'discogs_suggested' | 'discogs_lowest'>;
  priceCurrency: string;
  matchedCondition?: MediaCondition;
  priceFetchedAt: string;
  discogsLowestPrice?: number;
  discogsNumForSale?: number;
  discogsHave?: number;
  discogsWant?: number;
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

const DEFAULT_GRADE_FALLBACK_ORDER: MediaCondition[] = [
  'VG+',
  'NM',
  'VG',
  'M',
  'G+',
  'G',
  'F',
  'P',
];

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
 * Picks the best suggested market price matching the record's Goldmine condition
 * (defaulting to VG+ when condition is unset).
 */
export function pickSuggestedPriceForCondition(
  suggestions: Partial<Record<MediaCondition, { value: number; currency: string }>>,
  mediaCondition?: MediaCondition | '',
): { value: number; currency: string; condition: MediaCondition } | null {
  if (mediaCondition && suggestions[mediaCondition]) {
    return { ...suggestions[mediaCondition]!, condition: mediaCondition };
  }
  for (const grade of DEFAULT_GRADE_FALLBACK_ORDER) {
    if (suggestions[grade]) {
      return { ...suggestions[grade]!, condition: grade };
    }
  }
  return null;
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

    // 3. Format match (Vinyl vs CD)
    if (query.format && Array.isArray(cand.format)) {
      const joinedFmt = cand.format.join(' ').toLowerCase();
      if (query.format === 'vinyl' && /\b(vinyl|lp|12"|7"|10")\b/.test(joinedFmt)) score += 20;
      if (query.format === 'cd' && /\bcd\b/.test(joinedFmt)) score += 20;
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
      throw new Error(msg);
    }

    return (await res.json()) as T;
  } finally {
    window.clearTimeout(timer);
  }
}

export async function testDiscogsConnection(
  token: string,
  baseUrl = DEFAULT_DISCOGS_API_BASE,
): Promise<void> {
  const cleanToken = token.trim();
  if (!cleanToken) throw new Error('Discogs Personal Access Token is required.');
  const cleanBase = normalizeDiscogsBaseUrl(baseUrl);
  await discogsFetchJson<{ results?: unknown[] }>(
    '/database/search?q=Pink+Floyd&type=release&per_page=1',
    cleanToken,
    cleanBase,
  );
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
 * 2) Queries `/marketplace/price_suggestions/{id}` (condition-graded median) and
 *    `/marketplace/stats/{id}` (`lowest_price` + `num_for_sale`) in parallel.
 */
export async function fetchDiscogsReferencePrice(
  query: DiscogsValuationQuery,
  existingReleaseId?: number,
): Promise<DiscogsValuationResult | null> {
  const token = getDiscogsToken();
  if (!token) return null;

  const baseUrl = getDiscogsApiBaseUrl();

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
      `/marketplace/stats/${releaseId}?curr_abbr=USD`,
      token,
      baseUrl,
    ),
  ]);

  const rawSuggestions =
    suggestionsSettled.status === 'fulfilled' ? suggestionsSettled.value : undefined;
  const stats = statsSettled.status === 'fulfilled' ? statsSettled.value : undefined;

  const normalizedSuggestions = normalizePriceSuggestions(rawSuggestions);
  const suggestedPick = pickSuggestedPriceForCondition(
    normalizedSuggestions,
    query.mediaCondition,
  );

  const lowestVal =
    stats?.lowest_price &&
    typeof stats.lowest_price.value === 'number' &&
    Number.isFinite(stats.lowest_price.value) &&
    stats.lowest_price.value > 0
      ? round2(stats.lowest_price.value)
      : undefined;
  const lowestCurr = (stats?.lowest_price?.currency || 'USD').toUpperCase();

  const estimatedValue = suggestedPick?.value ?? lowestVal;
  const priceSource: Extract<PriceSource, 'discogs_suggested' | 'discogs_lowest'> | undefined =
    suggestedPick ? 'discogs_suggested' : lowestVal !== undefined ? 'discogs_lowest' : undefined;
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
    discogsNumForSale: typeof stats?.num_for_sale === 'number' ? stats.num_for_sale : undefined,
    discogsHave: have,
    discogsWant: want,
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
    onProgress?: (progress: DiscogsBackfillProgress) => void;
  },
): Promise<{ valuedCount: number; processed: number }> {
  const token = getDiscogsToken();
  if (!token) return { valuedCount: 0, processed: 0 };

  const force = Boolean(options?.forceRefresh);
  const targets = items.filter((item) => {
    if (item.deletedAt) return false;
    if (force) return item.priceSource !== 'manual';
    return item.estimatedValue === undefined;
  });

  if (targets.length === 0) return { valuedCount: 0, processed: 0 };

  let valuedCount = 0;
  let processed = 0;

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
        },
        item.discogsReleaseId,
      );

      processed++;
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

  return { valuedCount, processed };
}
