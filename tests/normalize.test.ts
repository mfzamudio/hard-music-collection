import { describe, expect, it } from 'vitest';
import {
  getEquivalentBarcodes,
  normalizeBarcode,
  normalizeCatalogNumber,
  normalizeText,
  tokenSimilarity,
} from '../src/services/normalize';

describe('normalize helpers', () => {
  it('normalizes diacritics, punctuation, ampersands, and leading "the"', () => {
    expect(normalizeText('The Beatles')).toBe('beatles');
    expect(normalizeText('Café Tacvba — Ré!')).toBe('cafe tacvba re');
    expect(normalizeText('Simon & Garfunkel')).toBe('simon and garfunkel');
  });

  it('normalizes catalog numbers to uppercase alphanumeric', () => {
    expect(normalizeCatalogNumber('SHVL-804 (UK)')).toBe('SHVL804UK');
    expect(normalizeCatalogNumber('  sd 19129 ')).toBe('SD19129');
  });

  it('handles UPC-A (12-digit) and EAN-13 (leading zero) barcode equivalence', () => {
    expect(normalizeBarcode('0-7567-82495-2-5')).toBe('075678249525');
    expect(getEquivalentBarcodes('756782495250')).toEqual(['756782495250', '0756782495250']);
    expect(getEquivalentBarcodes('0756782495250')).toEqual(['0756782495250', '756782495250']);
  });

  it('computes Jaccard token similarity', () => {
    expect(tokenSimilarity('Dark Side of the Moon', 'The Dark Side of the Moon')).toBeGreaterThan(0.75);
    expect(tokenSimilarity('Abbey Road', 'Nevermind')).toBe(0);
  });
});
