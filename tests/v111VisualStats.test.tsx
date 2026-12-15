import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { I18nProvider } from '../src/i18n';
import { computeCollectionAnalytics } from '../src/services/analyticsEngine';
import {
  ISO_NUMERIC_TO_ALPHA2,
  formatCountryName,
  getChoroplethLevel,
} from '../src/services/worldCountries';
import { buildDonutSlices, describeDonutArc } from '../src/components/stats/DonutChart';
import { StatsPage } from '../src/pages/StatsPage';
import type { CollectionItem } from '../src/types/collection';

function makeItem(id: string, overrides: Partial<CollectionItem> = {}): CollectionItem {
  return {
    id,
    artist: `Artist ${id}`,
    title: `Album ${id}`,
    format: 'vinyl',
    releaseYear: 1980,
    genre: 'Rock',
    mediaCondition: 'VG+',
    storeName: 'Goodwill',
    source: 'manual',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    normalizedArtist: `artist ${id}`,
    normalizedTitle: `album ${id}`,
    ...overrides,
  };
}

describe('v1.11 visual analytics (DonutChart & offline WorldChoroplethMap)', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('hmc_language', 'en');
  });

  afterEach(() => {
    cleanup();
  });

  it('builds grouped DonutChart slices with Other tail and valid SVG arc paths', () => {
    const slices = buildDonutSlices(
      [
        { label: 'Rock', count: 10, pct: 40 },
        { label: 'Jazz', count: 6, pct: 24 },
        { label: 'Reggae', count: 4, pct: 16 },
        { label: 'Funk', count: 3, pct: 12 },
        { label: 'Soul', count: 2, pct: 8 },
      ],
      { maxSlices: 4, otherLabel: 'Other' },
    );

    expect(slices).toHaveLength(4);
    expect(slices[3]).toMatchObject({ label: 'Other', count: 5, pct: 20 });

    const singleRing = describeDonutArc(90, 90, 76, 48, 0, 360);
    expect(singleRing).toContain('A 76 76 0 1 1');
    const partialSector = describeDonutArc(90, 90, 76, 48, 0, 90);
    expect(partialSector).toContain('A 76 76 0 0 0');
  });

  it('exposes uncapped allCountries for the world map while keeping top-10 countries list', () => {
    const codes = ['US', 'GB', 'CO', 'MX', 'ES', 'DE', 'JP', 'AR', 'CA', 'JM', 'FR', 'IT'];
    const items = codes.map((c, idx) =>
      makeItem(`c-${idx}`, { artistCountry: c, enrichedAt: '2026-01-02T00:00:00.000Z' }),
    );

    const summary = computeCollectionAnalytics(items);
    expect(summary.countries).toHaveLength(10);
    expect(summary.allCountries).toHaveLength(12);

    expect(ISO_NUMERIC_TO_ALPHA2['840']).toBe('US');
    expect(ISO_NUMERIC_TO_ALPHA2['826']).toBe('GB');
    expect(ISO_NUMERIC_TO_ALPHA2['170']).toBe('CO');
    expect(getChoroplethLevel(0, 10)).toBe(0);
    expect(getChoroplethLevel(2, 10)).toBe(1);
    expect(getChoroplethLevel(10, 10)).toBe(4);
    expect(formatCountryName('CO', 'es')).toBeTruthy();
  });

  it('renders interactive DonutChart tabs and WorldChoroplethMap inside StatsPage', () => {
    const items: CollectionItem[] = [
      makeItem('1', { format: 'vinyl', genre: 'Rock', artistCountry: 'GB', enrichedAt: '2026-01-02T00:00:00.000Z' }),
      makeItem('2', { format: 'vinyl', genre: 'Jazz', artistCountry: 'US', enrichedAt: '2026-01-02T00:00:00.000Z' }),
      makeItem('3', { format: 'cd', genre: 'Rock', artistCountry: 'CO', enrichedAt: '2026-01-02T00:00:00.000Z' }),
    ];

    render(
      <I18nProvider>
        <StatsPage items={items} isOnline onDataEnriched={vi.fn()} onToast={vi.fn()} />
      </I18nProvider>,
    );

    // Donut chart SVG is rendered with Format split by default
    expect(screen.getByRole('img', { name: /Collection Breakdown/i })).toBeTruthy();

    // Switch donut tab to Genres
    fireEvent.click(screen.getByRole('button', { name: 'Genres' }));
    expect(screen.getAllByText('Rock').length).toBeGreaterThan(0);

    // Offline world map SVG is rendered with populated countries
    const mapSvg = screen.getByRole('img', { name: /World map of artist origins/i });
    expect(mapSvg.querySelectorAll('path').length).toBeGreaterThan(150);

    // Clicking a country chip selects Colombia and displays its detail bar
    const coChip = screen.getByRole('button', { name: /CO\s*1/i });
    fireEvent.click(coChip);
    expect(screen.getByText('Colombia')).toBeTruthy();
  });
});
