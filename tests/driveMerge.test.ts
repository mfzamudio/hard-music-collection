import { describe, expect, it } from 'vitest';
import { mergeCollections } from '../src/services/googleDriveSync';
import { prepareItemFields } from '../src/db/repository';
import type { CollectionItem } from '../src/types/collection';

function makeRecord(id: string, title: string, updatedAt: string, deletedAt?: string): CollectionItem {
  const base = prepareItemFields(
    { artist: 'Miles Davis', title, format: 'vinyl', source: 'manual' },
    { id, createdAt: '2026-01-01T00:00:00.000Z' },
  );
  return { ...base, updatedAt, deletedAt };
}

describe('Google Drive LWW mergeCollections', () => {
  it('merges disjoint items from local and remote and flags both sides changed', () => {
    const local = [makeRecord('a', 'Kind of Blue', '2026-02-01T10:00:00.000Z')];
    const remote = [makeRecord('b', 'Bitches Brew', '2026-02-01T11:00:00.000Z')];

    const res = mergeCollections(local, remote);
    expect(res.merged).toHaveLength(2);
    expect(res.localChanged).toBe(true);
    expect(res.remoteChanged).toBe(true);
  });

  it('keeps the newer updatedAt record on edit conflict', () => {
    const local = [makeRecord('a', 'Kind of Blue (Old)', '2026-02-01T10:00:00.000Z')];
    const remote = [makeRecord('a', 'Kind of Blue (1959 Mono)', '2026-02-02T10:00:00.000Z')];

    const res = mergeCollections(local, remote);
    expect(res.merged).toHaveLength(1);
    expect(res.merged[0].title).toBe('Kind of Blue (1959 Mono)');
    expect(res.localChanged).toBe(true);
    expect(res.remoteChanged).toBe(false);
  });

  it('propagates soft-delete tombstones when deletion is newer', () => {
    const local = [
      makeRecord(
        'a',
        'Kind of Blue',
        '2026-02-03T10:00:00.000Z',
        '2026-02-03T10:00:00.000Z',
      ),
    ];
    const remote = [makeRecord('a', 'Kind of Blue', '2026-02-01T10:00:00.000Z')];

    const res = mergeCollections(local, remote);
    expect(res.merged).toHaveLength(1);
    expect(res.merged[0].deletedAt).toBe('2026-02-03T10:00:00.000Z');
    expect(res.remoteChanged).toBe(true);
    expect(res.localChanged).toBe(false);
  });
});
