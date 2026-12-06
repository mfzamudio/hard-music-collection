/**
 * Normalization helpers for offline duplicate detection across formats,
 * punctuation variations, diacritics, and UPC-A / EAN-13 barcode equivalences.
 */

export function normalizeText(value: string | undefined | null): string {
  if (!value) return '';
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^the\s+/, '');
}

export function normalizeCatalogNumber(value: string | undefined | null): string {
  if (!value) return '';
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

export function normalizeBarcode(value: string | undefined | null): string {
  if (!value) return '';
  return value.replace(/\D/g, '');
}

/**
 * UPC-A (12 digits) is equivalent to EAN-13 (13 digits) prefixed with '0'.
 * Returns all canonical barcode equivalents so a 12-digit scan matches a 13-digit record and vice versa.
 */
export function getEquivalentBarcodes(value: string | undefined | null): string[] {
  const digits = normalizeBarcode(value);
  if (!digits) return [];
  const variants = new Set<string>([digits]);
  if (digits.length === 12) {
    variants.add(`0${digits}`);
  } else if (digits.length === 13 && digits.startsWith('0')) {
    variants.add(digits.slice(1));
  }
  return Array.from(variants);
}

/**
 * Computes Jaccard token similarity (0..1) on normalized strings.
 */
export function tokenSimilarity(a: string, b: string): number {
  const na = normalizeText(a);
  const nb = normalizeText(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;

  const setA = new Set(na.split(' ').filter(Boolean));
  const setB = new Set(nb.split(' ').filter(Boolean));
  if (setA.size === 0 || setB.size === 0) return 0;

  let intersection = 0;
  for (const token of setA) {
    if (setB.has(token)) intersection++;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}
