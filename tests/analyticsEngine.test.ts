import { describe, expect, it } from 'vitest';
import {
  buildAnalyticsDataset,
  computeCollectionAnalytics,
  getDecadeLabel,
  serializeAnalyticsCsv,
  serializeAnalyticsNdjson,
} from '../src/services/analyticsEngine';
import { prepareItemFields } from '../src/db/repository';
import type { CollectionItem } from '../src/types/collection';

function makeItem(overrides: Partial<CollectionItem>): CollectionItem {
  const base = prepareItemFields({
    artist: overrides.artist ?? 'Pink Floyd',
    title: overrides.title ?? 'Wish You Were Here',
    format: overrides.format ?? 'vinyl',
    releaseYear: overrides.releaseYear,
    genre: overrides.genre,
    mediaCondition: overrides.mediaCondition,
    purchasePrice: overrides.purchasePrice,
    estimatedValue: overrides.estimatedValue,
    isTreasure: overrides.isTreasure,
    storeName: overrides.storeName,
    artistCountry: overrides.artistCountry,
    artistType: overrides.artistType,
    globalTags: overrides.globalTags,
    enrichedAt: overrides.enrichedAt,
    source: 'manual',
  });
  return { ...base, ...overrides };
}

describe('analyticsEngine', () => {
  const sample: CollectionItem[] = [
    makeItem({
      id: '1',
      artist: 'Pink Floyd',
      title: 'The Dark Side of the Moon',
      format: 'vinyl',
      releaseYear: 1973,
      genre: 'Progressive Rock',
      mediaCondition: 'VG+',
      purchasePrice: 10,
      estimatedValue: 45,
      isTreasure: true,
      storeName: 'Goodwill',
      artistCountry: 'GB',
      artistType: 'Group',
      globalTags: ['Progressive Rock', 'Psychedelic Rock'],
      enrichedAt: '2026-03-01T12:00:00.000Z',
    }),
    makeItem({
      id: '2',
      artist: 'Pink Floyd',
      title: 'Animals',
      format: 'cd',
      releaseYear: 1977,
      genre: 'Rock',
      mediaCondition: 'NM',
      purchasePrice: 4,
      storeName: 'Goodwill',
      artistCountry: 'GB',
      globalTags: ['Progressive Rock'],
      enrichedAt: '2026-03-01T12:00:00.000Z',
    }),
    makeItem({
      id: '3',
      artist: 'Soda Stereo',
      title: 'Signos',
      format: 'vinyl',
      releaseYear: 1986,
      genre: 'Rock en Español',
      mediaCondition: 'VG',
      purchasePrice: 16,
      estimatedValue: 30,
      storeName: 'Local Vinyl Shop',
    }),
    makeItem({
      id: '4',
      artist: 'Deleted Record',
      title: 'Ignored',
      format: 'cd',
      purchasePrice: 999,
      deletedAt: '2026-03-02T00:00:00.000Z',
    }),
  ];

  it('computes accurate KPIs, sample sizes, and ignores tombstones', () => {
    const stats = computeCollectionAnalytics(sample);
    expect(stats.totalItems).toBe(3);
    expect(stats.vinylCount).toBe(2);
    expect(stats.cdCount).toBe(1);
    expect(stats.totalSpent).toBe(30);
    expect(stats.pricedCount).toBe(3);
    expect(stats.avgPurchasePrice).toBe(10);
    // Gain is computed only over records that have BOTH purchasePrice and estimatedValue (items 1 & 3)
    expect(stats.gainPairCount).toBe(2);
    expect(stats.estimatedGain).toBe(49); // (45 - 10) + (30 - 16) = 35 + 14 = 49
    expect(stats.enrichedCount).toBe(2);
    expect(stats.enrichmentCoveragePct).toBe(66.7);
  });

  it('aggregates local vs global genres, top artists, decades, and artist countries', () => {
    const stats = computeCollectionAnalytics(sample);

    expect(stats.topArtists[0]).toMatchObject({
      label: 'Pink Floyd',
      count: 2,
      vinylCount: 1,
      cdCount: 1,
      country: 'GB',
    });
    expect(stats.decades.map((d) => `${d.label}:${d.count}`)).toEqual(['1970s:2', '1980s:1']);
    expect(stats.globalGenres[0]).toMatchObject({ label: 'Progressive Rock', count: 2 });
    expect(stats.countries).toEqual([{ label: 'GB', count: 2, pct: 100 }]);
    expect(stats.stores[0]).toMatchObject({ label: 'Goodwill', count: 2 });
    expect(getDecadeLabel(undefined)).toBe('Unknown');
  });

  it('builds analytics-ready dataset with engineered features and exports CSV + NDJSON', () => {
    const rows = buildAnalyticsDataset(sample);
    expect(rows).toHaveLength(3);

    const dsotm = rows.find((r) => r.id === '1')!;
    expect(dsotm.decade).toBe('1970s');
    expect(dsotm.conditionRank).toBe(6); // VG+ -> 6
    expect(dsotm.estimatedGain).toBe(35);
    expect(dsotm.estimatedRoiPct).toBe(350);
    expect(dsotm.artistCountry).toBe('GB');
    expect(dsotm.globalTags).toBe('Progressive Rock|Psychedelic Rock');

    const csv = serializeAnalyticsCsv(sample);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('conditionRank,sleeveCondition,purchasePrice,estimatedValue,estimatedGain,estimatedRoiPct');

    const ndjsonLines = serializeAnalyticsNdjson(sample).split('\n');
    expect(ndjsonLines).toHaveLength(3);
    expect(JSON.parse(ndjsonLines[0]).decade).toBe('1970s');
  });
});
