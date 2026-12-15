export type MediaFormat = 'vinyl' | 'cd';

export type MediaCondition = 'M' | 'NM' | 'VG+' | 'VG' | 'G+' | 'G' | 'F' | 'P';

export type ItemSource = 'barcode' | 'ai_cover' | 'manual' | 'import';

export type PriceSource = 'discogs_median' | 'discogs_suggested' | 'discogs_lowest' | 'manual';

export const GOLDMINE_CONDITIONS: MediaCondition[] = ['M', 'NM', 'VG+', 'VG', 'G+', 'G', 'F', 'P'];

export const VINYL_SUBFORMATS = [
  'LP (12")',
  '2xLP',
  '7" Single',
  '10"',
  '12" Single',
  'Box Set',
  'Other',
] as const;

export const CD_SUBFORMATS = [
  'Album (Jewel/Digipak)',
  '2xCD',
  'CD Single / EP',
  'Box Set',
  'Other',
] as const;

export interface TrackItem {
  trackNumber: number;
  title: string;
  durationMs?: number;
  discNumber?: number;
  sideLabel?: string;
}

export interface CollectionItem {
  id: string;
  artist: string;
  title: string;
  format: MediaFormat;
  subFormat?: string;
  releaseYear?: number;
  label?: string;
  catalogNumber?: string;
  barcode?: string;
  genre?: string;
  coverImageUrl?: string;
  tracklist?: TrackItem[];
  mediaCondition?: MediaCondition;
  sleeveCondition?: MediaCondition;
  purchasePrice?: number;
  currency?: string;
  estimatedValue?: number;
  priceSource?: PriceSource;
  priceCurrency?: string;
  priceFetchedAt?: string;
  discogsReleaseId?: number;
  discogsLowestPrice?: number;
  discogsNumForSale?: number;
  discogsHave?: number;
  discogsWant?: number;
  isTreasure?: boolean;
  storeName?: string;
  notes?: string;
  discogsUrl?: string;
  source: ItemSource;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;

  // Global metadata enrichment fields (MusicBrainz open data)
  artistCountry?: string;
  artistType?: string;
  globalTags?: string[];
  musicBrainzArtistId?: string;
  musicBrainzReleaseId?: string;
  enrichedAt?: string;

  // Indexed normalized fields for fast offline duplicate detection
  normalizedArtist: string;
  normalizedTitle: string;
  normalizedCatalogNumber?: string;
}

export type CollectionItemDraft = Omit<
  CollectionItem,
  'id' | 'createdAt' | 'updatedAt' | 'deletedAt' | 'normalizedArtist' | 'normalizedTitle' | 'normalizedCatalogNumber'
>;

export interface DriveSyncEnvelope {
  schemaVersion: number;
  lastSyncedAt: string;
  items: CollectionItem[];
}

export type DuplicateConfidence = 'exact_barcode' | 'exact_catalog' | 'artist_title_match';

export interface DuplicateMatch {
  item: CollectionItem;
  confidence: DuplicateConfidence;
  sameFormat: boolean;
}

export type SyncStatus =
  | 'not_connected'
  | 'synced'
  | 'syncing'
  | 'pending'
  | 'offline'
  | 'reconnect_needed'
  | 'error';

export type AppTab = 'collection' | 'scan' | 'add' | 'stats' | 'settings' | 'help' | 'about';
