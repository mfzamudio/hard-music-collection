import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { I18nProvider } from '../src/i18n';
import * as geminiVision from '../src/services/geminiVision';
import { CoverAIScanner } from '../src/components/scanner/CoverAIScanner';
import { ItemForm, createEmptyFormValues } from '../src/components/collection/ItemForm';
import { AddPage } from '../src/pages/AddPage';
import { CollectionPage } from '../src/pages/CollectionPage';
import type { CollectionItem } from '../src/types/collection';

function makeSampleItem(overrides: Partial<CollectionItem> = {}): CollectionItem {
  return {
    id: 'item-1',
    artist: 'Pink Floyd',
    title: 'The Dark Side of the Moon',
    format: 'vinyl',
    releaseYear: 1973,
    mediaCondition: 'VG+',
    purchasePrice: 12.5,
    coverImageUrl: 'https://example.com/dsotm.jpg',
    source: 'ai_cover',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    normalizedArtist: 'pink floyd',
    normalizedTitle: 'dark side of the moon',
    ...overrides,
  };
}

describe('v1.9 UX enhancements', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('hmc_language', 'en');
    vi.restoreAllMocks();
    if (!URL.createObjectURL) {
      Object.defineProperty(URL, 'createObjectURL', {
        writable: true,
        value: vi.fn(() => 'blob:mock-preview'),
      });
    } else {
      vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-preview');
    }
    if (!URL.revokeObjectURL) {
      Object.defineProperty(URL, 'revokeObjectURL', {
        writable: true,
        value: vi.fn(),
      });
    } else {
      vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    }
  });

  afterEach(() => {
    cleanup();
  });

  it('identifies Gemini high-demand / capacity errors accurately', () => {
    expect(geminiVision.isGeminiCapacityError(503)).toBe(true);
    expect(geminiVision.isGeminiCapacityError(429)).toBe(true);
    expect(geminiVision.isGeminiCapacityError('The model is overloaded. Please try again later.')).toBe(true);
    expect(geminiVision.isGeminiCapacityError('RESOURCE_EXHAUSTED: high demand')).toBe(true);
    expect(geminiVision.isGeminiCapacityError('API key not valid')).toBe(false);
  });

  it('allows retrying the exact same captured cover photo in CoverAIScanner after a capacity error', async () => {
    localStorage.setItem('hmc_gemini_api_key', 'AQ.AbTestKey123');

    const compressSpy = vi
      .spyOn(geminiVision, 'compressImageToBase64')
      .mockResolvedValue({ base64: 'ZmFrZQ==', mimeType: 'image/jpeg' });

    const analyzeSpy = vi
      .spyOn(geminiVision, 'analyzeCoverWithGemini')
      .mockRejectedValueOnce(new Error('503 Service Unavailable: high demand'))
      .mockResolvedValueOnce([
        { artist: 'Miles Davis', title: 'Kind of Blue', format: 'vinyl', releaseYear: 1959 },
      ]);

    const onResults = vi.fn();

    const { container } = render(
      <I18nProvider>
        <CoverAIScanner isOnline onResults={onResults} onGoToSettings={vi.fn()} />
      </I18nProvider>,
    );

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const mockFile = new File(['image-bytes'], 'cover.jpg', { type: 'image/jpeg' });
    fireEvent.change(fileInput, { target: { files: [mockFile] } });

    // Error & Retry Same Photo button should appear with captured preview intact
    const retryButton = await screen.findByRole('button', { name: /Retry Same Photo/i });
    expect(screen.getByText(/Gemini is busy right now/i)).toBeTruthy();
    expect(screen.getByAltText('Captured album cover')).toBeTruthy();
    expect(compressSpy).toHaveBeenCalledTimes(1);
    expect(analyzeSpy).toHaveBeenCalledTimes(1);

    // Click Retry without choosing a new file
    fireEvent.click(retryButton);

    await waitFor(() => {
      expect(onResults).toHaveBeenCalledTimes(1);
    });
    // Cached EncodedImage was reused directly without re-compressing the file
    expect(compressSpy).toHaveBeenCalledTimes(1);
    expect(analyzeSpy).toHaveBeenCalledTimes(2);
    expect(analyzeSpy).toHaveBeenLastCalledWith({ base64: 'ZmFrZQ==', mimeType: 'image/jpeg' });
  });

  it('shows Purchase Price, Store Name, and Media Condition on initial ItemForm without expanding details', async () => {
    const onSubmit = vi.fn();

    render(
      <I18nProvider>
        <ItemForm
          initialValues={createEmptyFormValues({ artist: 'Soda Stereo', title: 'Signos' })}
          submitLabel="Add to Collection"
          onSubmit={onSubmit}
        />
      </I18nProvider>,
    );

    // Immediately visible without clicking "More Details"
    const priceInput = screen.getByPlaceholderText('4.99') as HTMLInputElement;
    const storeInput = screen.getByPlaceholderText(/Goodwill/i) as HTMLInputElement;
    const vgPlusBtn = screen.getByRole('button', { name: 'VG+' });

    fireEvent.change(priceInput, { target: { value: '8.50' } });
    fireEvent.change(storeInput, { target: { value: 'Value Village' } });
    fireEvent.click(vgPlusBtn);

    fireEvent.click(screen.getByRole('button', { name: 'Add to Collection' }));

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledTimes(1);
    });

    expect(onSubmit.mock.calls[0][0]).toMatchObject({
      artist: 'Soda Stereo',
      title: 'Signos',
      purchasePrice: 8.5,
      storeName: 'Value Village',
      mediaCondition: 'VG+',
    });
  });

  it('defaults CollectionPage to 2-column grid view and persists Grid/List toggle', () => {
    const items = [makeSampleItem()];

    render(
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
      </I18nProvider>,
    );

    const gridBtn = screen.getByRole('button', { name: 'Grid view' });
    const listBtn = screen.getByRole('button', { name: 'List view' });

    expect(gridBtn.getAttribute('aria-pressed')).toBe('true');
    expect(listBtn.getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByText('The Dark Side of the Moon')).toBeTruthy();
    expect(screen.getByText('$12.50')).toBeTruthy();

    fireEvent.click(listBtn);
    expect(listBtn.getAttribute('aria-pressed')).toBe('true');
    expect(localStorage.getItem('hmc_collection_view_mode')).toBe('list');
  });

  it('preserves typed inputs in AddPage and shows live duplicate alerts without resetting form state', () => {
    const items = [makeSampleItem()];

    render(
      <I18nProvider>
        <AddPage items={items} onAddItem={vi.fn()} />
      </I18nProvider>,
    );

    const artistInput = screen.getByPlaceholderText(/Pink Floyd/i) as HTMLInputElement;
    const titleInput = screen.getByPlaceholderText(/The Dark Side of the Moon/i) as HTMLInputElement;

    fireEvent.change(artistInput, { target: { value: 'Pink Floyd' } });
    fireEvent.change(titleInput, { target: { value: 'The Dark Side of the Moon' } });

    expect(artistInput.value).toBe('Pink Floyd');
    expect(titleInput.value).toBe('The Dark Side of the Moon');
    expect(screen.getByText(/Already in your collection/i)).toBeTruthy();
  });
});
