import type { CollectionItem, MediaCondition } from '../types/collection';
import { normalizeText } from './normalize';
import {
  convertCurrency,
  normalizeCurrencyCode,
  type CurrencyCode,
  type FxRatesSnapshot,
} from './currency';

export interface RankedBucket {
  label: string;
  count: number;
  pct: number;
}

export interface ArtistBucket extends RankedBucket {
  vinylCount: number;
  cdCount: number;
  country?: string;
}

export interface CollectionAnalyticsSummary {
  totalItems: number;
  vinylCount: number;
  cdCount: number;
  vinylRatioPct: number;
  treasureCount: number;
  pricedCount: number;
  valuedCount: number;
  gainPairCount: number;
  totalSpent: number;
  avgPurchasePrice: number | null;
  totalEstimatedValue: number;
  estimatedGain: number | null;
  displayCurrency: CurrencyCode;
  hasUnconvertedCurrencies: boolean;
  enrichedCount: number;
  enrichmentCoveragePct: number;
  localGenres: RankedBucket[];
  globalGenres: RankedBucket[];
  combinedGenres: RankedBucket[];
  topArtists: ArtistBucket[];
  decades: RankedBucket[];
  countries: RankedBucket[];
  allCountries: RankedBucket[];
  conditions: RankedBucket[];
  stores: RankedBucket[];
  monthlyAcquisitions: RankedBucket[];
}

export const CONDITION_NUMERIC_RANK: Record<MediaCondition, number> = {
  M: 8,
  NM: 7,
  'VG+': 6,
  VG: 5,
  'G+': 4,
  G: 3,
  F: 2,
  P: 1,
};

export function getDecadeLabel(year?: number): string {
  if (!year || !Number.isFinite(year) || year < 1900 || year > 2100) return 'Unknown';
  const decade = Math.floor(year / 10) * 10;
  return `${decade}s`;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function toRankedBuckets(counts: Map<string, number>, denominator: number, limit?: number): RankedBucket[] {
  const denom = Math.max(denominator, 1);
  const sorted = Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([label, count]) => ({
      label,
      count,
      pct: Math.round((count / denom) * 1000) / 10,
    }));
  return limit ? sorted.slice(0, limit) : sorted;
}

function titleCase(str: string): string {
  return str
    .trim()
    .split(/\s+/)
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1).toLowerCase() : ''))
    .join(' ');
}

function incrementCanonical(map: Map<string, { display: string; count: number }>, raw: string): void {
  const clean = raw.trim();
  if (!clean) return;
  const key = normalizeText(clean) || clean.toLowerCase();
  const existing = map.get(key);
  if (existing) {
    existing.count++;
  } else {
    map.set(key, { display: titleCase(clean), count: 1 });
  }
}

function canonicalMapToBuckets(
  map: Map<string, { display: string; count: number }>,
  denominator: number,
  limit = 10,
): RankedBucket[] {
  const flat = new Map<string, number>();
  for (const { display, count } of map.values()) {
    flat.set(display, count);
  }
  return toRankedBuckets(flat, denominator, limit);
}

/**
 * Pure analytics aggregation over active collection items.
 * Explicitly tracks sample sizes (`pricedCount`, `valuedCount`, `gainPairCount`)
 * and converts mixed currencies into `displayCurrency` when FX rates are available
 * so totals, averages, and ROI remain apples-to-apples.
 */
export function computeCollectionAnalytics(
  items: CollectionItem[],
  options?: { displayCurrency?: CurrencyCode; fxRates?: FxRatesSnapshot | null },
): CollectionAnalyticsSummary {
  const active = items.filter((item) => !item.deletedAt);
  const totalItems = active.length;
  const displayCurrency: CurrencyCode = options?.displayCurrency ?? 'USD';
  const fxRates = options?.fxRates ?? null;

  let vinylCount = 0;
  let cdCount = 0;
  let treasureCount = 0;
  let pricedCount = 0;
  let valuedCount = 0;
  let gainPairCount = 0;
  let totalSpent = 0;
  let totalEstimatedValue = 0;
  let pairedSpent = 0;
  let pairedValue = 0;
  let hasUnconvertedCurrencies = false;
  let enrichedCount = 0;

  const localGenreMap = new Map<string, { display: string; count: number }>();
  const globalGenreMap = new Map<string, { display: string; count: number }>();
  const combinedGenreMap = new Map<string, { display: string; count: number }>();
  const artistMap = new Map<
    string,
    { label: string; count: number; vinylCount: number; cdCount: number; country?: string }
  >();
  const decadeCounts = new Map<string, number>();
  const countryCounts = new Map<string, number>();
  const conditionCounts = new Map<string, number>();
  const storeMap = new Map<string, { display: string; count: number }>();
  const monthCounts = new Map<string, number>();

  for (const item of active) {
    if (item.format === 'vinyl') vinylCount++;
    if (item.format === 'cd') cdCount++;
    if (item.isTreasure) treasureCount++;
    if (item.enrichedAt || item.artistCountry || (item.globalTags && item.globalTags.length > 0)) {
      enrichedCount++;
    }

    const hasPrice = typeof item.purchasePrice === 'number' && Number.isFinite(item.purchasePrice);
    const hasEst = typeof item.estimatedValue === 'number' && Number.isFinite(item.estimatedValue);

    let normalizedPrice = item.purchasePrice ?? 0;
    let normalizedEst = item.estimatedValue ?? 0;

    if (hasPrice) {
      const fromCurr = normalizeCurrencyCode(item.currency, 'USD');
      const conv = convertCurrency(item.purchasePrice!, fromCurr, displayCurrency, fxRates);
      if (fromCurr !== displayCurrency && !conv.converted) {
        hasUnconvertedCurrencies = true;
      }
      normalizedPrice = conv.value;
      pricedCount++;
      totalSpent += normalizedPrice;
    }
    if (hasEst) {
      const fromValCurr = normalizeCurrencyCode(item.priceCurrency || item.currency, 'USD');
      const conv = convertCurrency(item.estimatedValue!, fromValCurr, displayCurrency, fxRates);
      if (fromValCurr !== displayCurrency && !conv.converted) {
        hasUnconvertedCurrencies = true;
      }
      normalizedEst = conv.value;
      valuedCount++;
      totalEstimatedValue += normalizedEst;
    }
    if (hasPrice && hasEst) {
      gainPairCount++;
      pairedSpent += normalizedPrice;
      pairedValue += normalizedEst;
    }

    // Local genres (supports comma-separated user entries like "Rock, Psych")
    const seenCombinedForRecord = new Set<string>();
    if (item.genre) {
      for (const part of item.genre.split(/[,/;]+/)) {
        const cleaned = part.trim();
        if (!cleaned) continue;
        incrementCanonical(localGenreMap, cleaned);
        const normKey = normalizeText(cleaned);
        if (!seenCombinedForRecord.has(normKey)) {
          seenCombinedForRecord.add(normKey);
          incrementCanonical(combinedGenreMap, cleaned);
        }
      }
    }

    // Global MusicBrainz community tags
    if (item.globalTags && item.globalTags.length > 0) {
      for (const tag of item.globalTags) {
        incrementCanonical(globalGenreMap, tag);
        const normKey = normalizeText(tag);
        if (!seenCombinedForRecord.has(normKey)) {
          seenCombinedForRecord.add(normKey);
          incrementCanonical(combinedGenreMap, tag);
        }
      }
    }

    // Artists
    const artistKey = item.normalizedArtist || normalizeText(item.artist);
    if (artistKey) {
      const existing = artistMap.get(artistKey);
      if (existing) {
        existing.count++;
        if (item.format === 'vinyl') existing.vinylCount++;
        if (item.format === 'cd') existing.cdCount++;
        if (!existing.country && item.artistCountry) existing.country = item.artistCountry;
      } else {
        artistMap.set(artistKey, {
          label: item.artist,
          count: 1,
          vinylCount: item.format === 'vinyl' ? 1 : 0,
          cdCount: item.format === 'cd' ? 1 : 0,
          country: item.artistCountry,
        });
      }
    }

    // Decade
    const dec = getDecadeLabel(item.releaseYear);
    decadeCounts.set(dec, (decadeCounts.get(dec) ?? 0) + 1);

    // Artist Country (Global)
    if (item.artistCountry) {
      const c = item.artistCountry.trim().toUpperCase();
      countryCounts.set(c, (countryCounts.get(c) ?? 0) + 1);
    }

    // Condition
    if (item.mediaCondition) {
      conditionCounts.set(item.mediaCondition, (conditionCounts.get(item.mediaCondition) ?? 0) + 1);
    }

    // Store
    if (item.storeName) {
      incrementCanonical(storeMap, item.storeName);
    }

    // Acquisition Month (YYYY-MM)
    if (item.createdAt && item.createdAt.length >= 7) {
      const ym = item.createdAt.slice(0, 7);
      monthCounts.set(ym, (monthCounts.get(ym) ?? 0) + 1);
    }
  }

  const denom = Math.max(totalItems, 1);

  const topArtists: ArtistBucket[] = Array.from(artistMap.values())
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .slice(0, 10)
    .map((a) => ({
      ...a,
      pct: Math.round((a.count / denom) * 1000) / 10,
    }));

  // Chronological decade order (Unknown last)
  const decades: RankedBucket[] = Array.from(decadeCounts.entries())
    .sort((a, b) => {
      if (a[0] === 'Unknown') return 1;
      if (b[0] === 'Unknown') return -1;
      return a[0].localeCompare(b[0]);
    })
    .map(([label, count]) => ({
      label,
      count,
      pct: Math.round((count / denom) * 1000) / 10,
    }));

  // Chronological last 12 months
  const monthlyAcquisitions: RankedBucket[] = Array.from(monthCounts.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .slice(-12)
    .map(([label, count]) => ({
      label,
      count,
      pct: Math.round((count / denom) * 1000) / 10,
    }));

  // Goldmine rank order (M down to P)
  const goldmineOrder: MediaCondition[] = ['M', 'NM', 'VG+', 'VG', 'G+', 'G', 'F', 'P'];
  const conditions: RankedBucket[] = goldmineOrder
    .filter((g) => conditionCounts.has(g))
    .map((g) => {
      const count = conditionCounts.get(g) ?? 0;
      return {
        label: g,
        count,
        pct: Math.round((count / denom) * 1000) / 10,
      };
    });

  return {
    totalItems,
    vinylCount,
    cdCount,
    vinylRatioPct: totalItems > 0 ? Math.round((vinylCount / totalItems) * 1000) / 10 : 0,
    treasureCount,
    pricedCount,
    valuedCount,
    gainPairCount,
    totalSpent: round2(totalSpent),
    avgPurchasePrice: pricedCount > 0 ? round2(totalSpent / pricedCount) : null,
    totalEstimatedValue: round2(totalEstimatedValue),
    estimatedGain: gainPairCount > 0 ? round2(pairedValue - pairedSpent) : null,
    displayCurrency,
    hasUnconvertedCurrencies,
    enrichedCount,
    enrichmentCoveragePct: totalItems > 0 ? Math.round((enrichedCount / totalItems) * 1000) / 10 : 0,
    localGenres: canonicalMapToBuckets(localGenreMap, totalItems, 10),
    globalGenres: canonicalMapToBuckets(globalGenreMap, totalItems, 10),
    combinedGenres: canonicalMapToBuckets(combinedGenreMap, totalItems, 10),
    topArtists,
    decades,
    countries: toRankedBuckets(countryCounts, Math.max(enrichedCount, 1), 10),
    allCountries: toRankedBuckets(countryCounts, Math.max(enrichedCount, 1)),
    conditions,
    stores: canonicalMapToBuckets(storeMap, totalItems, 8),
    monthlyAcquisitions,
  };
}

/**
 * Analytics-ready denormalized row with engineered features for BI / Data Science tools
 * (Python Pandas/Polars, DuckDB, BigQuery, Power BI, Looker Studio).
 */
export interface AnalyticsExportRow {
  id: string;
  artist: string;
  normalizedArtist: string;
  title: string;
  format: string;
  subFormat: string;
  releaseYear: number | null;
  decade: string;
  label: string;
  catalogNumber: string;
  barcode: string;
  primaryGenre: string;
  localGenre: string;
  globalTags: string;
  artistCountry: string;
  artistType: string;
  mediaCondition: string;
  conditionRank: number | null;
  sleeveCondition: string;
  purchasePrice: number | null;
  estimatedValue: number | null;
  estimatedGain: number | null;
  estimatedRoiPct: number | null;
  isTreasure: boolean;
  storeName: string;
  source: string;
  acquisitionDate: string;
  acquisitionMonth: string;
  acquisitionYear: number | null;
  isGloballyEnriched: boolean;
  currency: string;
  priceCurrency: string;
  priceSource: string;
}

export function buildAnalyticsDataset(items: CollectionItem[]): AnalyticsExportRow[] {
  return items
    .filter((i) => !i.deletedAt)
    .map((item) => {
      const hasPrice = typeof item.purchasePrice === 'number' && Number.isFinite(item.purchasePrice);
      const hasEst = typeof item.estimatedValue === 'number' && Number.isFinite(item.estimatedValue);
      const gain = hasPrice && hasEst ? round2(item.estimatedValue! - item.purchasePrice!) : null;
      const roiPct =
        gain !== null && item.purchasePrice! > 0
          ? round2((gain / item.purchasePrice!) * 100)
          : null;

      const primaryGenre =
        item.genre?.split(/[,/;]+/)[0]?.trim() || item.globalTags?.[0] || '';
      const acqDate = item.createdAt ? item.createdAt.slice(0, 10) : '';
      const acqMonth = item.createdAt ? item.createdAt.slice(0, 7) : '';
      const acqYear = item.createdAt ? Number.parseInt(item.createdAt.slice(0, 4), 10) : null;

      return {
        id: item.id,
        artist: item.artist,
        normalizedArtist: item.normalizedArtist,
        title: item.title,
        format: item.format,
        subFormat: item.subFormat ?? '',
        releaseYear: item.releaseYear ?? null,
        decade: getDecadeLabel(item.releaseYear),
        label: item.label ?? '',
        catalogNumber: item.catalogNumber ?? '',
        barcode: item.barcode ?? '',
        primaryGenre,
        localGenre: item.genre ?? '',
        globalTags: (item.globalTags ?? []).join('|'),
        artistCountry: item.artistCountry ?? '',
        artistType: item.artistType ?? '',
        mediaCondition: item.mediaCondition ?? '',
        conditionRank: item.mediaCondition ? CONDITION_NUMERIC_RANK[item.mediaCondition] : null,
        sleeveCondition: item.sleeveCondition ?? '',
        purchasePrice: hasPrice ? item.purchasePrice! : null,
        estimatedValue: hasEst ? item.estimatedValue! : null,
        estimatedGain: gain,
        estimatedRoiPct: roiPct,
        isTreasure: Boolean(item.isTreasure),
        storeName: item.storeName ?? '',
        source: item.source,
        acquisitionDate: acqDate,
        acquisitionMonth: acqMonth,
        acquisitionYear: Number.isFinite(acqYear) ? acqYear : null,
        isGloballyEnriched: Boolean(item.enrichedAt || item.artistCountry || item.globalTags?.length),
        currency: item.currency ?? 'USD',
        priceCurrency: item.priceCurrency ?? '',
        priceSource: item.priceSource ?? '',
      };
    });
}

const ANALYTICS_COLUMNS: Array<keyof AnalyticsExportRow> = [
  'id',
  'artist',
  'normalizedArtist',
  'title',
  'format',
  'subFormat',
  'releaseYear',
  'decade',
  'label',
  'catalogNumber',
  'barcode',
  'primaryGenre',
  'localGenre',
  'globalTags',
  'artistCountry',
  'artistType',
  'mediaCondition',
  'conditionRank',
  'sleeveCondition',
  'purchasePrice',
  'estimatedValue',
  'estimatedGain',
  'estimatedRoiPct',
  'isTreasure',
  'storeName',
  'source',
  'acquisitionDate',
  'acquisitionMonth',
  'acquisitionYear',
  'isGloballyEnriched',
  'currency',
  'priceCurrency',
  'priceSource',
];

function escapeCsv(val: unknown): string {
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (/[",\r\n]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
  return str;
}

export function serializeAnalyticsCsv(items: CollectionItem[]): string {
  const rows = buildAnalyticsDataset(items);
  const lines = [ANALYTICS_COLUMNS.join(',')];
  for (const row of rows) {
    lines.push(ANALYTICS_COLUMNS.map((col) => escapeCsv(row[col])).join(','));
  }
  return `\uFEFF${lines.join('\r\n')}`;
}

export function serializeAnalyticsNdjson(items: CollectionItem[]): string {
  const rows = buildAnalyticsDataset(items);
  return rows.map((row) => JSON.stringify(row)).join('\n');
}

function downloadText(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function downloadAnalyticsCsv(items: CollectionItem[]): void {
  const dateStr = new Date().toISOString().slice(0, 10);
  downloadText(
    `hard-music-analytics-${dateStr}.csv`,
    serializeAnalyticsCsv(items),
    'text/csv;charset=utf-8',
  );
}

export function downloadAnalyticsNdjson(items: CollectionItem[]): void {
  const dateStr = new Date().toISOString().slice(0, 10);
  downloadText(
    `hard-music-analytics-${dateStr}.ndjson`,
    serializeAnalyticsNdjson(items),
    'application/x-ndjson;charset=utf-8',
  );
}
