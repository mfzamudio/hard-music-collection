import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { I18nProvider } from '../src/i18n';
import {
  fetchDiscogsReferencePrice,
  normalizePriceSuggestions,
  pickBestDiscogsSearchResult,
  pickSuggestedPriceForCondition,
  setDiscogsToken,
} from '../src/services/discogsPricing';
import { parseImportContent, serializeToJson } from '../src/services/backupExport';
import { ItemForm, createEmptyFormValues } from '../src/components/collection/ItemForm';
import type { CollectionItem } from '../src/types/collection';

describe('v2.0 Discogs automated reference pricing', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('hmc_language', 'en');
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('normalizes Discogs Goldmine price suggestions and picks condition-matched or VG+ default price', () => {
    const normalized = normalizePriceSuggestions({
      'Near Mint (NM or M-)': { currency: 'USD', value: 42.5 },
      'Very Good Plus (VG+)': { currency: 'USD', value: 28.999 },
      'Very Good (VG)': { currency: 'USD', value: 15 },
    });

    expect(normalized).toEqual({
      NM: { currency: 'USD', value: 42.5 },
      'VG+': { currency: 'USD', value: 29 },
      VG: { currency: 'USD', value: 15 },
    });

    expect(pickSuggestedPriceForCondition(normalized, 'NM')).toEqual({
      currency: 'USD',
      value: 42.5,
      condition: 'NM',
    });

    // Unset condition defaults to VG+
    expect(pickSuggestedPriceForCondition(normalized, '')).toEqual({
      currency: 'USD',
      value: 29,
      condition: 'VG+',
    });
  });

  it('scores Discogs search candidates prioritizing exact barcode, catalog #, and format', () => {
    const picked = pickBestDiscogsSearchResult(
      [
        {
          id: 1001,
          title: 'Pink Floyd - The Dark Side of the Moon',
          year: '2011',
          format: ['CD', 'Album', 'Reissue'],
          catno: '50999 029431 2 1',
          community: { have: 5000, want: 500 },
        },
        {
          id: 2002,
          title: 'Pink Floyd - The Dark Side of the Moon',
          year: '1973',
          format: ['Vinyl', 'LP', 'Album'],
          catno: 'SHVL 804',
          community: { have: 12000, want: 8000 },
        },
      ],
      {
        artist: 'Pink Floyd',
        title: 'The Dark Side of the Moon',
        catalogNumber: 'SHVL-804',
        format: 'vinyl',
        releaseYear: 1973,
      },
    );

    expect(picked?.id).toBe(2002);
  });

  it('fetches Discogs release, prefers price_suggestions, and falls back to lowest_price when suggestions fail', async () => {
    setDiscogsToken('test-discogs-token-123');

    const fetchMock = vi.spyOn(globalThis, 'fetch');

    // Scenario A: price_suggestions succeeds
    fetchMock
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            results: [
              {
                id: 249504,
                title: 'Nirvana - Nevermind',
                year: '1991',
                barcode: ['720642442524'],
                format: ['CD', 'Album'],
                uri: '/release/249504-Nirvana-Nevermind',
                community: { have: 3000, want: 600 },
              },
            ],
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            'Very Good Plus (VG+)': { currency: 'USD', value: 14.25 },
            'Near Mint (NM or M-)': { currency: 'USD', value: 22.0 },
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            lowest_price: { currency: 'USD', value: 7.5 },
            num_for_sale: 45,
          }),
          { status: 200 },
        ),
      );

    const resA = await fetchDiscogsReferencePrice({ barcode: '720642442524', mediaCondition: 'NM' });
    expect(resA).toMatchObject({
      discogsReleaseId: 249504,
      estimatedValue: 22,
      priceSource: 'discogs_suggested',
      discogsLowestPrice: 7.5,
      discogsNumForSale: 45,
      discogsHave: 3000,
      discogsWant: 600,
    });
    expect(resA?.discogsUrl).toBe('https://www.discogs.com/release/249504-Nirvana-Nevermind');

    // Scenario B: price_suggestions returns 401 (seller settings not configured) -> fallback to lowest_price
    fetchMock
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ message: 'Seller settings required' }), { status: 401 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            lowest_price: { currency: 'USD', value: 19.95 },
            num_for_sale: 8,
          }),
          { status: 200 },
        ),
      );

    const resB = await fetchDiscogsReferencePrice({ artist: 'UB40', title: 'Labour of Love' }, 99999);
    expect(resB).toMatchObject({
      discogsReleaseId: 99999,
      estimatedValue: 19.95,
      priceSource: 'discogs_lowest',
      discogsLowestPrice: 19.95,
      discogsNumForSale: 8,
    });
  });

  it('auto-updates reference price when Goldmine condition changes and allows manual override in ItemForm', async () => {
    const onSubmit = vi.fn();

    render(
      <I18nProvider>
        <ItemForm
          initialValues={createEmptyFormValues({
            artist: 'Miles Davis',
            title: 'Kind of Blue',
            mediaCondition: 'VG+',
            estimatedValue: '30',
            priceSource: 'discogs_suggested',
            priceCurrency: 'USD',
            discogsReleaseId: 12345,
            discogsLowestPrice: 18,
            discogsNumForSale: 14,
            priceSuggestions: {
              'VG+': { value: 30, currency: 'USD' },
              NM: { value: 55, currency: 'USD' },
            },
          })}
          submitLabel="Add to Collection"
          onSubmit={onSubmit}
        />
      </I18nProvider>,
    );

    expect(screen.getByText('$30.00')).toBeTruthy();

    // Tapping NM condition dynamically recalculates suggested reference price to $55.00
    fireEvent.click(screen.getByRole('button', { name: 'NM' }));
    expect(screen.getByText('$55.00')).toBeTruthy();

    // Tapping Edit reveals manual override input and switches priceSource to 'manual'
    fireEvent.click(screen.getByRole('button', { name: /Edit/i }));
    const manualInput = screen.getByPlaceholderText('35.00') as HTMLInputElement;
    fireEvent.change(manualInput, { target: { value: '75' } });

    fireEvent.click(screen.getByRole('button', { name: 'Add to Collection' }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0][0]).toMatchObject({
      mediaCondition: 'NM',
      estimatedValue: 75,
      priceSource: 'manual',
      discogsReleaseId: 12345,
    });
  });

  it('preserves Discogs valuation fields cleanly in JSON backup export/import round-trips', () => {
    const sample: CollectionItem = {
      id: 'val-1',
      artist: 'The Doors',
      title: 'The Doors',
      format: 'vinyl',
      estimatedValue: 48.5,
      priceSource: 'discogs_suggested',
      priceCurrency: 'USD',
      priceFetchedAt: '2026-12-15T18:00:00.000Z',
      discogsReleaseId: 54321,
      discogsLowestPrice: 25,
      discogsNumForSale: 12,
      discogsHave: 900,
      discogsWant: 450,
      source: 'ai_cover',
      createdAt: '2026-12-15T18:00:00.000Z',
      updatedAt: '2026-12-15T18:00:00.000Z',
      normalizedArtist: 'doors',
      normalizedTitle: 'doors',
    };

    const json = serializeToJson([sample]);
    const restored = parseImportContent('backup.json', json);
    expect(restored).toHaveLength(1);
    expect(restored[0]).toMatchObject({
      estimatedValue: 48.5,
      priceSource: 'discogs_suggested',
      discogsReleaseId: 54321,
      discogsLowestPrice: 25,
      discogsNumForSale: 12,
      discogsHave: 900,
      discogsWant: 450,
    });
  });
});
