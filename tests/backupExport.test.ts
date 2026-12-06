import { describe, expect, it } from 'vitest';
import {
  parseImportContent,
  serializeToCsv,
  serializeToJson,
} from '../src/services/backupExport';
import { prepareItemFields } from '../src/db/repository';

describe('backupExport JSON and CSV round-trip', () => {
  const sample = [
    prepareItemFields({
      artist: 'Soda Stereo',
      title: 'Canción Animal',
      format: 'vinyl',
      subFormat: 'LP (12")',
      releaseYear: 1990,
      catalogNumber: 'CBS 120.172',
      purchasePrice: 12.5,
      isTreasure: true,
      notes: 'Original pressing, "mint" sleeve',
      source: 'manual',
    }),
  ];

  it('round-trips JSON export and import losslessly', () => {
    const json = serializeToJson(sample);
    const parsed = parseImportContent('backup.json', json);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].artist).toBe('Soda Stereo');
    expect(parsed[0].title).toBe('Canción Animal');
    expect(parsed[0].isTreasure).toBe(true);
    expect(parsed[0].purchasePrice).toBe(12.5);
  });

  it('round-trips CSV export with UTF-8 BOM, quotes, and commas', () => {
    const csv = serializeToCsv(sample);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    const parsed = parseImportContent('backup.csv', csv);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].artist).toBe('Soda Stereo');
    expect(parsed[0].notes).toBe('Original pressing, "mint" sleeve');
    expect(parsed[0].isTreasure).toBe(true);
  });
});
