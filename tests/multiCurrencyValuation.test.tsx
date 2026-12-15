import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { I18nProvider } from '../src/i18n';
import { ThemeProvider } from '../src/theme';
import { CurrencyProvider } from '../src/currency';
import { HardMusicDatabase } from '../src/db/database';
import {
  addItem,
  relabelExistingPurchaseCurrencies,
  softDeleteItem,
} from '../src/db/repository';
import {
  convertCurrency,
  formatMoney,
  getPreferredCurrency,
  setCachedFxRates,
  setPreferredCurrency,
  type FxRatesSnapshot,
} from '../src/services/currency';
import * as discogsPricing from '../src/services/discogsPricing';
import { computeCollectionAnalytics } from '../src/services/analyticsEngine';
import { CollectionPage } from '../src/pages/CollectionPage';
import { SettingsPage } from '../src/pages/SettingsPage';
import type { CollectionItem } from '../src/types/collection';

const SAMPLE_FX: FxRatesSnapshot = {
  base: 'USD',
  date: '2026-12-15',
  fetchedAt: new Date().toISOString(),
  rates: {
    USD: 1,
    CAD: 1.4,
    EUR: 0.92,
    GBP: 0.78,
    MXN: 20,
    JPY: 150,
  },
};

function makeItem(overrides: Partial<CollectionItem> = {}): CollectionItem {
  return {
    id: overrides.id ?? 'item-1',
    artist: overrides.artist ?? 'Rush',
    title: overrides.title ?? 'Moving Pictures',
    format: overrides.format ?? 'vinyl',
    releaseYear: overrides.releaseYear ?? 1981,
    purchasePrice: overrides.purchasePrice,
    currency: overrides.currency ?? 'USD',
    estimatedValue: overrides.estimatedValue,
    priceCurrency: overrides.priceCurrency,
    source: 'manual',
    createdAt: '2026-12-15T12:00:00.000Z',
    updatedAt: '2026-12-15T12:00:00.000Z',
    normalizedArtist: 'rush',
    normalizedTitle: 'moving pictures',
    ...overrides,
  };
}

describe('v2.2 Multi-currency & Discogs intermediate (median) valuation', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('hmc_language', 'en');
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('computes the playable-grade intermediate median (VG/VG+/NM -> VG+) across Discogs grades', () => {
    const eightGrades = discogsPricing.normalizePriceSuggestions({
      'Mint (M)': { currency: 'USD', value: 60 },
      'Near Mint (NM or M-)': { currency: 'USD', value: 45 },
      'Very Good Plus (VG+)': { currency: 'USD', value: 30 },
      'Very Good (VG)': { currency: 'USD', value: 22 },
      'Good Plus (G+)': { currency: 'USD', value: 16 },
      'Good (G)': { currency: 'USD', value: 12 },
      'Fair (F)': { currency: 'USD', value: 8 },
      'Poor (P)': { currency: 'USD', value: 5 },
    });

    // Playable collector grades [VG: 22, VG+: 30, NM: 45] -> median = 30 (VG+), ignoring damaged P/F/G/G+
    const medianPlayable = discogsPricing.computeMedianSuggestedPrice(eightGrades);
    expect(medianPlayable).toEqual({
      value: 30,
      currency: 'USD',
      condition: 'VG+',
    });

    // Odd count with VG+ present -> exact middle = 25
    const oddGrades = discogsPricing.normalizePriceSuggestions({
      'Poor (P)': { currency: 'CAD', value: 10 },
      'Very Good Plus (VG+)': { currency: 'CAD', value: 25 },
      'Mint (M)': { currency: 'CAD', value: 80 },
    });
    expect(discogsPricing.computeMedianSuggestedPrice(oddGrades)).toEqual({
      value: 25,
      currency: 'CAD',
      condition: 'VG+',
    });

    // When only non-standard grades exist, falls back to median across all returned grades
    const sparseGrades = discogsPricing.normalizePriceSuggestions({
      'Poor (P)': { currency: 'CAD', value: 4 },
      'Good (G)': { currency: 'CAD', value: 10 },
      'Mint (M)': { currency: 'CAD', value: 50 },
    });
    expect(discogsPricing.computeMedianSuggestedPrice(sparseGrades)?.value).toBe(10);
  });

  it('penalizes cross-format mismatches and detects Seller Settings status in testDiscogsConnection', async () => {
    const picked = discogsPricing.pickBestDiscogsSearchResult(
      [
        {
          id: 111,
          title: 'Aerosmith - Big Ones',
          year: '1994',
          format: ['CD', 'Compilation'],
          community: { have: 50000, want: 5000 },
        },
        {
          id: 222,
          title: 'Aerosmith - Big Ones',
          year: '1994',
          format: ['Vinyl', '2xLP', 'Compilation'],
          community: { have: 400, want: 1200 },
        },
      ],
      { artist: 'Aerosmith', title: 'Big Ones', format: 'vinyl', releaseYear: 1994 },
    );
    expect(picked?.id).toBe(222);

    const fetchMock = vi.spyOn(globalThis, 'fetch');
    fetchMock
      .mockResolvedValueOnce(new Response(JSON.stringify({ results: [{ id: 249504 }] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ message: 'Seller settings required' }), { status: 401 }));

    const testRes = await discogsPricing.testDiscogsConnection('valid-token');
    expect(testRes).toEqual({ priceSuggestionsEnabled: false });
  });

  it('fetches Discogs stats in targetCurrency (CAD) and converts USD price_suggestions into CAD median', async () => {
    discogsPricing.setDiscogsToken('token-cad-test');
    setPreferredCurrency('CAD');
    setCachedFxRates(SAMPLE_FX);

    const fetchMock = vi.spyOn(globalThis, 'fetch');
    fetchMock
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            'Poor (P)': { currency: 'USD', value: 10 },
            'Very Good (VG)': { currency: 'USD', value: 20 },
            'Mint (M)': { currency: 'USD', value: 40 },
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            lowest_price: { currency: 'CAD', value: 15.5 },
            num_for_sale: 9,
          }),
          { status: 200 },
        ),
      );

    // Ungraded item -> should pick intermediate median (20 USD * 1.4 = 28 CAD) with priceSource 'discogs_median'
    const res = await discogsPricing.fetchDiscogsReferencePrice(
      { artist: 'Rush', title: 'Moving Pictures', targetCurrency: 'CAD' },
      77777,
    );

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/marketplace/stats/77777?curr_abbr=CAD'),
      expect.any(Object),
    );
    expect(res).toMatchObject({
      discogsReleaseId: 77777,
      estimatedValue: 28,
      priceSource: 'discogs_median',
      priceCurrency: 'CAD',
      discogsLowestPrice: 15.5,
      discogsMedianPrice: 28,
      suggestionsAuthRequired: false,
    });
  });

  it('flags suggestionsAuthRequired when Discogs price_suggestions returns 401 and falls back to CAD lowest', async () => {
    discogsPricing.setDiscogsToken('token-no-seller');
    setCachedFxRates(SAMPLE_FX);

    const fetchMock = vi.spyOn(globalThis, 'fetch');
    fetchMock
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ message: 'Seller settings required' }), { status: 401 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            lowest_price: { currency: 'CAD', value: 21.75 },
            num_for_sale: 4,
          }),
          { status: 200 },
        ),
      );

    const res = await discogsPricing.fetchDiscogsReferencePrice(
      { artist: 'Tragically Hip', title: 'Fully Completely', targetCurrency: 'CAD' },
      88888,
    );

    expect(res).toMatchObject({
      estimatedValue: 21.75,
      priceSource: 'discogs_lowest',
      priceCurrency: 'CAD',
      suggestionsAuthRequired: true,
    });
  });

  it('converts mixed-currency records into preferred currency in analytics and formats CAD cleanly', () => {
    expect(formatMoney(12.5, 'CAD')).toBe('CA$12.50');
    expect(formatMoney(12, 'CAD', { compact: true })).toBe('CA$12');
    expect(formatMoney(1500, 'JPY')).toBe('¥1500');
    expect(convertCurrency(10, 'USD', 'CAD', SAMPLE_FX)).toEqual({
      value: 14,
      currency: 'CAD',
      converted: true,
    });

    const items: CollectionItem[] = [
      makeItem({
        id: 'cad-1',
        purchasePrice: 10,
        currency: 'CAD',
        estimatedValue: 30,
        priceCurrency: 'CAD',
      }),
      makeItem({
        id: 'usd-1',
        purchasePrice: 10, // 14 CAD
        currency: 'USD',
        estimatedValue: 20, // 28 CAD
        priceCurrency: 'USD',
      }),
    ];

    const stats = computeCollectionAnalytics(items, {
      displayCurrency: 'CAD',
      fxRates: SAMPLE_FX,
    });

    expect(stats.displayCurrency).toBe('CAD');
    expect(stats.hasUnconvertedCurrencies).toBe(false);
    expect(stats.totalSpent).toBe(24); // 10 + 14
    expect(stats.totalEstimatedValue).toBe(58); // 30 + 28
    expect(stats.estimatedGain).toBe(34); // 58 - 24
  });

  it('safely relabels existing purchase currency tags without changing numeric prices', async () => {
    const db = new HardMusicDatabase(`hmc_test_relabel_${Date.now()}`);
    const a = await addItem(
      {
        artist: 'Neil Young',
        title: 'Harvest',
        format: 'vinyl',
        purchasePrice: 15,
        currency: 'USD',
        source: 'manual',
      },
      db,
    );
    const b = await addItem(
      {
        artist: 'Deleted LP',
        title: 'Gone',
        format: 'vinyl',
        purchasePrice: 20,
        currency: 'USD',
        source: 'manual',
      },
      db,
    );
    await softDeleteItem(b.id, db);

    const updatedCount = await relabelExistingPurchaseCurrencies('CAD', db);
    expect(updatedCount).toBe(1);

    const updatedA = await db.items.get(a.id);
    const deletedB = await db.items.get(b.id);
    expect(updatedA?.currency).toBe('CAD');
    expect(updatedA?.purchasePrice).toBe(15); // Exact numeric amount preserved!
    expect(deletedB?.currency).toBe('USD'); // Tombstone untouched
    await db.delete();
  });

  it('shows 1-tap Fetch Missing Reference Values button in CollectionPage and invokes Discogs backfill in CAD', async () => {
    discogsPricing.setDiscogsToken('test-token');
    setPreferredCurrency('CAD');
    setCachedFxRates(SAMPLE_FX);

    const backfillSpy = vi.spyOn(discogsPricing, 'backfillDiscogsPrices').mockResolvedValue({
      valuedCount: 1,
      processed: 1,
      sellerSettingsNeeded: true,
    });
    const onCoversUpdated = vi.fn();
    const onToast = vi.fn();

    const items = [
      makeItem({
        id: 'missing-val',
        purchasePrice: 14,
        currency: 'CAD',
        coverImageUrl: 'https://example.com/rush.jpg',
        estimatedValue: undefined,
      }),
    ];

    render(
      <CurrencyProvider>
        <I18nProvider>
          <CollectionPage
            items={items}
            isOnline
            onNavigate={vi.fn()}
            onUpdateItem={vi.fn()}
            onDeleteItem={vi.fn()}
            onCoversUpdated={onCoversUpdated}
            onToast={onToast}
          />
        </I18nProvider>
      </CurrencyProvider>,
    );

    const fetchPricesBtn = screen.getByRole('button', {
      name: /Fetch Missing Reference Values \(1\) · CAD/i,
    });
    fireEvent.click(fetchPricesBtn);

    await waitFor(() => expect(backfillSpy).toHaveBeenCalledTimes(1));
    expect(backfillSpy).toHaveBeenCalledWith(
      items,
      expect.objectContaining({ forceRefresh: false, targetCurrency: 'CAD' }),
    );
    expect(onCoversUpdated).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/Seller Settings isn't verified/i)).toBeTruthy();
  });

  it('lets users switch preferred currency to CAD in SettingsPage and offers safe relabeling', async () => {
    setCachedFxRates(SAMPLE_FX);
    const items = [makeItem({ id: 'legacy-usd', purchasePrice: 12, currency: 'USD' })];

    render(
      <ThemeProvider>
        <CurrencyProvider>
          <I18nProvider>
            <SettingsPage
              items={items}
              syncStatus="not_connected"
              syncError={null}
              onDriveSync={vi.fn()}
              onDriveDisconnect={vi.fn()}
              onDataMutated={vi.fn()}
              onToast={vi.fn()}
            />
          </I18nProvider>
        </CurrencyProvider>
      </ThemeProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'CAD' }));
    expect(getPreferredCurrency()).toBe('CAD');
    expect(screen.getByText(/1 USD = 1\.4 CAD/i)).toBeTruthy();
    expect(
      screen.getByRole('button', { name: /Apply Currency Tag to Existing Records \(1 → CAD\)/i }),
    ).toBeTruthy();

    // All three credential fields default to masked password inputs and toggle cleanly
    const driveInput = screen.getByPlaceholderText('xxxx.apps.googleusercontent.com') as HTMLInputElement;
    const geminiInput = screen.getByPlaceholderText('AQ.Ab... or AIza...') as HTMLInputElement;
    const discogsInput = screen.getByPlaceholderText(/Paste your Discogs/i) as HTMLInputElement;

    expect(driveInput.type).toBe('password');
    expect(geminiInput.type).toBe('password');
    expect(discogsInput.type).toBe('password');

    fireEvent.click(screen.getByRole('button', { name: /Show: Google OAuth Web Client ID/i }));
    expect(driveInput.type).toBe('text');
    fireEvent.click(screen.getByRole('button', { name: /Hide: Google OAuth Web Client ID/i }));
    expect(driveInput.type).toBe('password');
  });

  it('displays paid & reference prices on inventory cards and filters Spent + Ref. Value when tapping Vinyls / CDs stat cards', () => {
    setPreferredCurrency('CAD');
    setCachedFxRates(SAMPLE_FX);

    const items = [
      makeItem({
        id: 'vinyl-1',
        artist: 'Rush',
        title: 'Moving Pictures',
        format: 'vinyl',
        purchasePrice: 15,
        currency: 'CAD',
        estimatedValue: 42,
        priceCurrency: 'CAD',
      }),
      makeItem({
        id: 'cd-1',
        artist: 'Nirvana',
        title: 'Nevermind',
        format: 'cd',
        purchasePrice: 6,
        currency: 'CAD',
        estimatedValue: 18,
        priceCurrency: 'CAD',
      }),
    ];

    render(
      <CurrencyProvider>
        <I18nProvider>
          <CollectionPage
            items={items}
            isOnline
            onNavigate={vi.fn()}
            onUpdateItem={vi.fn()}
            onDeleteItem={vi.fn()}
            onCoversUpdated={vi.fn()}
            onToast={vi.fn()}
          />
        </I18nProvider>
      </CurrencyProvider>,
    );

    const spentCard = screen.getByTestId('collection-kpi-spent');
    const refCard = screen.getByTestId('collection-kpi-ref-value');

    // Combined totals initially: Spent = 15 + 6 = CA$21, Ref. Value = 42 + 18 = CA$60
    expect(spentCard.textContent).toContain('CA$21');
    expect(refCard.textContent).toContain('CA$60');

    // Individual cards show both paid & reference prices
    expect(screen.getByText('CA$15')).toBeTruthy();
    expect(screen.getByLabelText('Ref. Value: CA$42')).toBeTruthy();
    expect(screen.getByText('CA$6')).toBeTruthy();
    expect(screen.getByLabelText('Ref. Value: CA$18')).toBeTruthy();

    // Tapping Vinyls stat card filters both list AND Spent / Ref. Value to Vinyls only
    const vinylStatBtn = screen.getByRole('button', { name: /1\s*Vinyls/i });
    fireEvent.click(vinylStatBtn);
    expect(spentCard.textContent).toContain('CA$15');
    expect(refCard.textContent).toContain('CA$42');
    expect(screen.queryByText('Nevermind')).toBeNull();

    // Tapping CDs stat card filters both list AND Spent / Ref. Value to CDs only
    const cdStatBtn = screen.getByRole('button', { name: /1\s*CDs/i });
    fireEvent.click(cdStatBtn);
    expect(spentCard.textContent).toContain('CA$6');
    expect(refCard.textContent).toContain('CA$18');
    expect(screen.queryByText('Moving Pictures')).toBeNull();
    expect(screen.getByText('Nevermind')).toBeTruthy();

    // Tapping Total restores combined totals
    const totalStatBtn = screen.getByRole('button', { name: /2\s*Total/i });
    fireEvent.click(totalStatBtn);
    expect(spentCard.textContent).toContain('CA$21');
    expect(refCard.textContent).toContain('CA$60');
  });
});
