import { db, type HardMusicDatabase } from './database';
import type { CollectionItem, CollectionItemDraft } from '../types/collection';
import { normalizeBarcode, normalizeCatalogNumber, normalizeText } from '../services/normalize';

const PENDING_SYNC_KEY = 'hmc_pending_sync';
const LAST_SYNCED_KEY = 'hmc_last_synced_at';
const LAST_MANUAL_BACKUP_KEY = 'hmc_last_manual_backup_at';

function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `hmc-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function prepareItemFields(
  draft: CollectionItemDraft,
  existing?: Pick<CollectionItem, 'id' | 'createdAt'>,
): CollectionItem {
  const now = new Date().toISOString();
  const cleanBarcode = normalizeBarcode(draft.barcode);
  const cleanCat = normalizeCatalogNumber(draft.catalogNumber);

  return {
    ...draft,
    id: existing?.id ?? generateId(),
    artist: draft.artist.trim(),
    title: draft.title.trim(),
    barcode: cleanBarcode || undefined,
    catalogNumber: draft.catalogNumber?.trim() || undefined,
    label: draft.label?.trim() || undefined,
    genre: draft.genre?.trim() || undefined,
    storeName: draft.storeName?.trim() || undefined,
    notes: draft.notes?.trim() || undefined,
    subFormat: draft.subFormat?.trim() || undefined,
    currency: draft.currency || 'USD',
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    deletedAt: undefined,
    normalizedArtist: normalizeText(draft.artist),
    normalizedTitle: normalizeText(draft.title),
    normalizedCatalogNumber: cleanCat || undefined,
  };
}

export function markPendingSync(pending: boolean): void {
  try {
    localStorage.setItem(PENDING_SYNC_KEY, pending ? '1' : '0');
  } catch {
    // Ignore storage issues
  }
}

export function hasPendingSync(): boolean {
  try {
    return localStorage.getItem(PENDING_SYNC_KEY) === '1';
  } catch {
    return false;
  }
}

export function setLastSyncedAt(iso: string): void {
  try {
    localStorage.setItem(LAST_SYNCED_KEY, iso);
  } catch {
    // Ignore storage issues
  }
}

export function getLastSyncedAt(): string | null {
  try {
    return localStorage.getItem(LAST_SYNCED_KEY);
  } catch {
    return null;
  }
}

export function setLastManualBackupAt(iso: string): void {
  try {
    localStorage.setItem(LAST_MANUAL_BACKUP_KEY, iso);
  } catch {
    // Ignore storage issues
  }
}

export function getLastManualBackupAt(): string | null {
  try {
    return localStorage.getItem(LAST_MANUAL_BACKUP_KEY);
  } catch {
    return null;
  }
}

export async function listActiveItems(database: HardMusicDatabase = db): Promise<CollectionItem[]> {
  const all = await database.items.toArray();
  return all.filter((item) => !item.deletedAt);
}

export async function listAllItemsWithTombstones(database: HardMusicDatabase = db): Promise<CollectionItem[]> {
  return database.items.toArray();
}

export async function addItem(
  draft: CollectionItemDraft,
  database: HardMusicDatabase = db,
): Promise<CollectionItem> {
  const item = prepareItemFields(draft);
  await database.items.put(item);
  markPendingSync(true);
  return item;
}

export async function updateItem(
  id: string,
  draft: CollectionItemDraft,
  database: HardMusicDatabase = db,
): Promise<CollectionItem> {
  const existing = await database.items.get(id);
  const updated = prepareItemFields(draft, existing ?? { id, createdAt: new Date().toISOString() });
  await database.items.put(updated);
  markPendingSync(true);
  return updated;
}

export async function softDeleteItem(id: string, database: HardMusicDatabase = db): Promise<void> {
  const existing = await database.items.get(id);
  if (!existing) return;
  const now = new Date().toISOString();
  await database.items.put({
    ...existing,
    deletedAt: now,
    updatedAt: now,
  });
  markPendingSync(true);
}

export async function replaceAllItems(
  items: CollectionItem[],
  database: HardMusicDatabase = db,
): Promise<void> {
  await database.transaction('rw', database.items, async () => {
    await database.items.clear();
    if (items.length > 0) {
      await database.items.bulkPut(items);
    }
  });
}

export async function bulkPutItems(
  items: CollectionItem[],
  database: HardMusicDatabase = db,
): Promise<void> {
  if (items.length === 0) return;
  await database.items.bulkPut(items);
}

export async function clearAllLocalItems(database: HardMusicDatabase = db): Promise<void> {
  await database.items.clear();
  markPendingSync(false);
}

export interface CollectionStats {
  total: number;
  vinyls: number;
  cds: number;
  treasures: number;
  totalSpent: number;
}

export function computeStats(items: CollectionItem[]): CollectionStats {
  let vinyls = 0;
  let cds = 0;
  let treasures = 0;
  let totalSpent = 0;

  for (const item of items) {
    if (item.deletedAt) continue;
    if (item.format === 'vinyl') vinyls++;
    if (item.format === 'cd') cds++;
    if (item.isTreasure) treasures++;
    if (typeof item.purchasePrice === 'number' && !Number.isNaN(item.purchasePrice)) {
      totalSpent += item.purchasePrice;
    }
  }

  return {
    total: vinyls + cds,
    vinyls,
    cds,
    treasures,
    totalSpent: Math.round(totalSpent * 100) / 100,
  };
}
