import type {
  CollectionItem,
  DriveSyncEnvelope,
  MediaCondition,
  MediaFormat,
  PriceSource,
} from '../types/collection';
import {
  listAllItemsWithTombstones,
  markPendingSync,
  prepareItemFields,
  replaceAllItems,
  setLastManualBackupAt,
} from '../db/repository';
import { mergeCollections } from './googleDriveSync';
import { normalizeBarcode, normalizeCatalogNumber, normalizeText } from './normalize';

const CSV_HEADERS = [
  'id',
  'artist',
  'title',
  'format',
  'subFormat',
  'releaseYear',
  'label',
  'catalogNumber',
  'barcode',
  'genre',
  'mediaCondition',
  'sleeveCondition',
  'purchasePrice',
  'currency',
  'estimatedValue',
  'priceCurrency',
  'priceSource',
  'isTreasure',
  'storeName',
  'notes',
  'discogsUrl',
  'createdAt',
  'updatedAt',
] as const;

export function serializeToJson(items: CollectionItem[]): string {
  const envelope: DriveSyncEnvelope = {
    schemaVersion: 1,
    lastSyncedAt: new Date().toISOString(),
    items,
  };
  return JSON.stringify(envelope, null, 2);
}

function escapeCsvCell(value: unknown): string {
  if (value === undefined || value === null) return '';
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function serializeToCsv(items: CollectionItem[]): string {
  const active = items.filter((item) => !item.deletedAt);
  const rows = [CSV_HEADERS.join(',')];

  for (const item of active) {
    const cells = CSV_HEADERS.map((key) => escapeCsvCell(item[key]));
    rows.push(cells.join(','));
  }

  // UTF-8 BOM for seamless Excel compatibility with accented characters
  return `\uFEFF${rows.join('\r\n')}`;
}

export function parseCsvRows(csvText: string): string[][] {
  const clean = csvText.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  return rows.filter((r) => r.some((c) => c.trim().length > 0));
}

function hydrateImportedItem(raw: Record<string, unknown>): CollectionItem | null {
  const artist = String(raw.artist ?? '').trim();
  const title = String(raw.title ?? '').trim();
  if (!artist || !title) return null;

  const formatRaw = String(raw.format ?? 'vinyl').toLowerCase();
  const format: MediaFormat = formatRaw === 'cd' ? 'cd' : 'vinyl';

  const yearVal = raw.releaseYear !== undefined && raw.releaseYear !== '' ? Number(raw.releaseYear) : undefined;
  const priceVal = raw.purchasePrice !== undefined && raw.purchasePrice !== '' ? Number(raw.purchasePrice) : undefined;
  const estVal = raw.estimatedValue !== undefined && raw.estimatedValue !== '' ? Number(raw.estimatedValue) : undefined;

  const base = prepareItemFields(
    {
      artist,
      title,
      format,
      subFormat: raw.subFormat ? String(raw.subFormat) : undefined,
      releaseYear: Number.isFinite(yearVal) ? yearVal : undefined,
      label: raw.label ? String(raw.label) : undefined,
      catalogNumber: raw.catalogNumber ? String(raw.catalogNumber) : undefined,
      barcode: raw.barcode ? normalizeBarcode(String(raw.barcode)) : undefined,
      genre: raw.genre ? String(raw.genre) : undefined,
      coverImageUrl: raw.coverImageUrl ? String(raw.coverImageUrl) : undefined,
      tracklist: Array.isArray(raw.tracklist)
        ? (raw.tracklist as Array<Record<string, unknown>>)
            .filter((tr) => tr && typeof tr.title === 'string')
            .map((tr, idx) => ({
              trackNumber: typeof tr.trackNumber === 'number' ? tr.trackNumber : idx + 1,
              discNumber: typeof tr.discNumber === 'number' ? tr.discNumber : 1,
              sideLabel: typeof tr.sideLabel === 'string' && tr.sideLabel.trim() ? tr.sideLabel.trim() : undefined,
              title: String(tr.title),
              durationMs: typeof tr.durationMs === 'number' ? tr.durationMs : undefined,
            }))
        : undefined,
      mediaCondition: raw.mediaCondition ? (String(raw.mediaCondition) as MediaCondition) : undefined,
      sleeveCondition: raw.sleeveCondition ? (String(raw.sleeveCondition) as MediaCondition) : undefined,
      purchasePrice: Number.isFinite(priceVal) ? priceVal : undefined,
      currency: raw.currency ? String(raw.currency) : 'USD',
      estimatedValue: Number.isFinite(estVal) ? estVal : undefined,
      priceSource:
        raw.priceSource === 'discogs_median' ||
        raw.priceSource === 'discogs_suggested' ||
        raw.priceSource === 'discogs_lowest' ||
        raw.priceSource === 'manual'
          ? (raw.priceSource as PriceSource)
          : undefined,
      priceCurrency: raw.priceCurrency ? String(raw.priceCurrency) : undefined,
      priceFetchedAt: raw.priceFetchedAt ? String(raw.priceFetchedAt) : undefined,
      discogsReleaseId:
        typeof raw.discogsReleaseId === 'number' && Number.isFinite(raw.discogsReleaseId)
          ? raw.discogsReleaseId
          : undefined,
      discogsLowestPrice:
        typeof raw.discogsLowestPrice === 'number' && Number.isFinite(raw.discogsLowestPrice)
          ? raw.discogsLowestPrice
          : undefined,
      discogsNumForSale:
        typeof raw.discogsNumForSale === 'number' && Number.isFinite(raw.discogsNumForSale)
          ? raw.discogsNumForSale
          : undefined,
      discogsHave:
        typeof raw.discogsHave === 'number' && Number.isFinite(raw.discogsHave)
          ? raw.discogsHave
          : undefined,
      discogsWant:
        typeof raw.discogsWant === 'number' && Number.isFinite(raw.discogsWant)
          ? raw.discogsWant
          : undefined,
      isTreasure: raw.isTreasure === true || String(raw.isTreasure).toLowerCase() === 'true',
      storeName: raw.storeName ? String(raw.storeName) : undefined,
      notes: raw.notes ? String(raw.notes) : undefined,
      discogsUrl: raw.discogsUrl ? String(raw.discogsUrl) : undefined,
      artistCountry: raw.artistCountry ? String(raw.artistCountry) : undefined,
      artistType: raw.artistType ? String(raw.artistType) : undefined,
      globalTags: Array.isArray(raw.globalTags)
        ? raw.globalTags.map((t) => String(t).trim()).filter(Boolean)
        : undefined,
      musicBrainzArtistId: raw.musicBrainzArtistId ? String(raw.musicBrainzArtistId) : undefined,
      musicBrainzReleaseId: raw.musicBrainzReleaseId ? String(raw.musicBrainzReleaseId) : undefined,
      enrichedAt: raw.enrichedAt ? String(raw.enrichedAt) : undefined,
      source: 'import',
    },
    raw.id
      ? {
          id: String(raw.id),
          createdAt: raw.createdAt ? String(raw.createdAt) : new Date().toISOString(),
        }
      : undefined,
  );

  return {
    ...base,
    updatedAt: raw.updatedAt ? String(raw.updatedAt) : base.updatedAt,
    deletedAt: raw.deletedAt ? String(raw.deletedAt) : undefined,
    normalizedArtist: normalizeText(base.artist),
    normalizedTitle: normalizeText(base.title),
    normalizedCatalogNumber: normalizeCatalogNumber(base.catalogNumber) || undefined,
  };
}

export function parseImportContent(filename: string, content: string): CollectionItem[] {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.json') || content.trim().startsWith('{') || content.trim().startsWith('[')) {
    const parsed = JSON.parse(content) as unknown;
    const rawList: unknown[] = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { items?: unknown[] }).items)
        ? (parsed as { items: unknown[] }).items
        : [];
    return rawList
      .map((entry) => (entry && typeof entry === 'object' ? hydrateImportedItem(entry as Record<string, unknown>) : null))
      .filter((item): item is CollectionItem => item !== null);
  }

  const rows = parseCsvRows(content);
  if (rows.length < 2) return [];
  const headers = rows[0].map((h) => h.trim());
  const items: CollectionItem[] = [];

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    const obj: Record<string, unknown> = {};
    for (let c = 0; c < headers.length; c++) {
      obj[headers[c]] = row[c] ?? '';
    }
    const hydrated = hydrateImportedItem(obj);
    if (hydrated) items.push(hydrated);
  }
  return items;
}

function triggerBrowserDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function exportCollectionJson(): Promise<void> {
  const items = await listAllItemsWithTombstones();
  const dateStr = new Date().toISOString().slice(0, 10);
  const content = serializeToJson(items);
  triggerBrowserDownload(`hard-music-collection-${dateStr}.json`, content, 'application/json;charset=utf-8');
  setLastManualBackupAt(new Date().toISOString());
}

export async function exportCollectionCsv(): Promise<void> {
  const items = await listAllItemsWithTombstones();
  const dateStr = new Date().toISOString().slice(0, 10);
  const content = serializeToCsv(items);
  triggerBrowserDownload(`hard-music-collection-${dateStr}.csv`, content, 'text/csv;charset=utf-8');
  setLastManualBackupAt(new Date().toISOString());
}

export async function importCollectionFromText(
  filename: string,
  content: string,
  mode: 'merge' | 'replace',
): Promise<number> {
  const imported = parseImportContent(filename, content);
  if (mode === 'replace') {
    await replaceAllItems(imported);
  } else {
    const existing = await listAllItemsWithTombstones();
    const { merged } = mergeCollections(existing, imported);
    await replaceAllItems(merged);
  }
  markPendingSync(true);
  return imported.filter((i) => !i.deletedAt).length;
}
