import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { I18nProvider } from '../src/i18n';
import {
  BarcodeScanner,
  buildCombinedCameraConstraints,
  cleanScannedBarcode,
  computeCenterCropRect,
  selectSupportedDetectorFormats,
  type ExtendedTrackCapabilities,
} from '../src/components/scanner/BarcodeScanner';

describe('BarcodeScanner focus, zoom, crop, and manual entry helpers', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('hmc_language', 'en');
  });

  afterEach(() => {
    cleanup();
  });

  it('preserves continuous autofocus and torch when applying zoom constraints', () => {
    const caps: ExtendedTrackCapabilities = {
      focusMode: ['continuous', 'single-shot'],
      zoom: { min: 1, max: 5, step: 0.1 },
      torch: true,
    };

    const zoomed = buildCombinedCameraConstraints(caps, { zoom: 2.34, torch: true });
    expect(zoomed).toEqual({
      focusMode: 'continuous',
      zoom: 2.3,
      torch: true,
    });

    const refocused = buildCombinedCameraConstraints(caps, {
      zoom: 2.3,
      torch: true,
      focusMode: 'single-shot',
      pointOfInterest: { x: 0.5, y: 0.5 },
    });
    expect(refocused).toEqual({
      focusMode: 'single-shot',
      zoom: 2.3,
      torch: true,
      pointsOfInterest: [{ x: 0.5, y: 0.5 }],
    });
  });

  it('computes a centered ROI crop capped at maxOutputWidth for fast 1D decoding', () => {
    const rect = computeCenterCropRect(1920, 1080, 960);
    expect(rect.sw).toBe(1651);
    expect(rect.sh).toBe(583);
    expect(rect.sx).toBe(135);
    expect(rect.sy).toBe(249);
    expect(rect.dw).toBe(960);
    expect(rect.dh).toBeGreaterThan(300);
  });

  it('filters supported BarcodeDetector formats and cleans scanned barcode strings', () => {
    expect(selectSupportedDetectorFormats(['qr_code', 'EAN_13', 'upc_a', 'aztec'])).toEqual([
      'ean_13',
      'upc_a',
    ]);
    expect(cleanScannedBarcode(' 0 72064-24425 2 4 ')).toBe('0720642442524');
    expect(cleanScannedBarcode('12345')).toBeNull();
  });

  it('allows manual barcode submission directly from BarcodeScanner', () => {
    const onDetected = vi.fn();
    render(
      <I18nProvider>
        <BarcodeScanner onDetected={onDetected} />
      </I18nProvider>,
    );

    const input = screen.getByPlaceholderText(/type barcode digits/i);
    const submitBtn = screen.getByRole('button', { name: /Look Up/i });
    expect((submitBtn as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(input, { target: { value: '72064-24425-24' } });
    expect((submitBtn as HTMLButtonElement).disabled).toBe(false);

    fireEvent.click(submitBtn);
    expect(onDetected).toHaveBeenCalledWith('720642442524');
  });
});
