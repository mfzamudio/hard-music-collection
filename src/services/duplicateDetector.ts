import type { CollectionItem, DuplicateMatch, MediaFormat } from '../types/collection';
import {
  getEquivalentBarcodes,
  normalizeCatalogNumber,
  normalizeText,
  tokenSimilarity,
} from './normalize';

export interface DuplicateCandidate {
  artist?: string;
  title?: string;
  barcode?: string;
  catalogNumber?: string;
  format?: MediaFormat;
  excludeId?: string;
}

/**
 * Evaluates a candidate record against active collection items in 3 priority tiers:
 * 1. Exact Barcode (handling UPC-A 12-digit <-> EAN-13 leading-zero equivalence)
 * 2. Exact Catalog Number (crucial for vintage records without barcodes)
 * 3. Normalized Artist + Album Title (exact or high token similarity)
 */
export function findDuplicates(
  candidate: DuplicateCandidate,
  collection: CollectionItem[],
): DuplicateMatch[] {
  const candidateBarcodes = new Set(getEquivalentBarcodes(candidate.barcode));
  const candidateCatalog = normalizeCatalogNumber(candidate.catalogNumber);
  const candidateArtist = normalizeText(candidate.artist);
  const candidateTitle = normalizeText(candidate.title);

  const matchesById = new Map<string, DuplicateMatch>();

  for (const item of collection) {
    if (item.deletedAt) continue;
    if (candidate.excludeId && item.id === candidate.excludeId) continue;

    const sameFormat = candidate.format ? item.format === candidate.format : true;

    // Tier 1: Barcode match
    if (candidateBarcodes.size > 0 && item.barcode) {
      const itemBarcodes = getEquivalentBarcodes(item.barcode);
      if (itemBarcodes.some((code) => candidateBarcodes.has(code))) {
        matchesById.set(item.id, { item, confidence: 'exact_barcode', sameFormat });
        continue;
      }
    }

    // Tier 2: Catalog number match (minimum 3 alphanumeric chars to avoid false positives)
    if (candidateCatalog.length >= 3 && item.normalizedCatalogNumber) {
      if (item.normalizedCatalogNumber === candidateCatalog) {
        matchesById.set(item.id, { item, confidence: 'exact_catalog', sameFormat });
        continue;
      }
    }

    // Tier 3: Artist + Album Title match
    if (candidateArtist.length >= 2 && candidateTitle.length >= 2) {
      const artistExact = item.normalizedArtist === candidateArtist;
      const titleExact = item.normalizedTitle === candidateTitle;

      if (artistExact && titleExact) {
        matchesById.set(item.id, { item, confidence: 'artist_title_match', sameFormat });
        continue;
      }

      const artistSim = artistExact ? 1 : tokenSimilarity(item.normalizedArtist, candidateArtist);
      const titleSim = titleExact ? 1 : tokenSimilarity(item.normalizedTitle, candidateTitle);

      if (artistSim >= 0.75 && titleSim >= 0.75) {
        matchesById.set(item.id, { item, confidence: 'artist_title_match', sameFormat });
      }
    }
  }

  const priorityOrder: Record<DuplicateMatch['confidence'], number> = {
    exact_barcode: 0,
    exact_catalog: 1,
    artist_title_match: 2,
  };

  return Array.from(matchesById.values()).sort((a, b) => {
    const pDiff = priorityOrder[a.confidence] - priorityOrder[b.confidence];
    if (pDiff !== 0) return pDiff;
    if (a.sameFormat !== b.sameFormat) return a.sameFormat ? -1 : 1;
    return b.item.updatedAt.localeCompare(a.item.updatedAt);
  });
}
