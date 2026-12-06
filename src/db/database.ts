import Dexie, { type EntityTable } from 'dexie';
import type { CollectionItem } from '../types/collection';

export class HardMusicDatabase extends Dexie {
  items!: EntityTable<CollectionItem, 'id'>;

  constructor(dbName = 'hard_music_collection_db') {
    super(dbName);
    this.version(1).stores({
      items: 'id, barcode, normalizedCatalogNumber, normalizedArtist, format, createdAt, updatedAt, deletedAt',
    });
  }
}

export const db = new HardMusicDatabase();
