import { describe, expect, it } from 'vitest';
import { findDuplicates } from '../src/services/duplicateDetector';
import { prepareItemFields } from '../src/db/repository';
import type { CollectionItem } from '../src/types/collection';

function makeItem(overrides: Partial<CollectionItem>): CollectionItem {
  const base = prepareItemFields({
    artist: overrides.artist ?? 'Pink Floyd',
    title: overrides.title ?? 'The Dark Side of the Moon',
    format: overrides.format ?? 'vinyl',
    barcode: overrides.barcode,
    catalogNumber: overrides.catalogNumber,
    source: 'manual',
  });
  return { ...base, ...overrides };
}

describe('duplicateDetector', () => {
  const collection: CollectionItem[] = [
    makeItem({
      id: '1',
      artist: 'Pink Floyd',
      title: 'The Dark Side of the Moon',
      format: 'vinyl',
      catalogNumber: 'SHVL 804',
      barcode: '077774600125',
    }),
    makeItem({
      id: '2',
      artist: 'Nirvana',
      title: 'Nevermind',
      format: 'cd',
      barcode: '720642442524',
    }),
    makeItem({
      id: '3',
      artist: 'Deleted Artist',
      title: 'Ghost Album',
      format: 'vinyl',
      barcode: '999999999999',
      deletedAt: '2026-01-01T00:00:00.000Z',
    }),
  ];

  it('detects exact barcode match across UPC-A / EAN-13 formats', () => {
    const matches = findDuplicates({ barcode: '0720642442524', format: 'cd' }, collection);
    expect(matches).toHaveLength(1);
    expect(matches[0].item.id).toBe('2');
    expect(matches[0].confidence).toBe('exact_barcode');
    expect(matches[0].sameFormat).toBe(true);
  });

  it('detects exact catalog number match for vintage vinyls without barcode', () => {
    const matches = findDuplicates({ catalogNumber: 'shvl-804', format: 'vinyl' }, collection);
    expect(matches).toHaveLength(1);
    expect(matches[0].item.id).toBe('1');
    expect(matches[0].confidence).toBe('exact_catalog');
  });

  it('flags owned title in a different format with sameFormat=false', () => {
    const matches = findDuplicates(
      { artist: 'Nirvana', title: 'Nevermind', format: 'vinyl' },
      collection,
    );
    expect(matches).toHaveLength(1);
    expect(matches[0].item.format).toBe('cd');
    expect(matches[0].sameFormat).toBe(false);
    expect(matches[0].confidence).toBe('artist_title_match');
  });

  it('ignores soft-deleted tombstones', () => {
    const matches = findDuplicates({ barcode: '999999999999' }, collection);
    expect(matches).toHaveLength(0);
  });
});
