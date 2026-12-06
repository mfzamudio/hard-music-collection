import type { CollectionItem } from '../types/collection';
import { bulkPutItems, markPendingSync } from '../db/repository';
import { normalizeText } from './normalize';

export interface GlobalArtistEnrichment {
  musicBrainzArtistId: string;
  artistCountry?: string;
  artistType?: string;
  globalTags: string[];
}

interface MbArtistSearchResponse {
  artists?: Array<{
    id: string;
    name?: string;
    type?: string;
    country?: string;
    area?: { name?: string };
    tags?: Array<{ name?: string; count?: number }>;
  }>;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function titleCaseTag(tag: string): string {
  return tag
    .trim()
    .split(/\s+/)
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1).toLowerCase() : ''))
    .join(' ');
}

/**
 * Fetches global artist metadata (country code, artist type, top community genre tags)
 * from MusicBrainz public REST API (free, no API key required).
 */
export async function fetchGlobalArtistMetadata(artistName: string): Promise<GlobalArtistEnrichment | null> {
  const clean = artistName.trim();
  if (!clean) return null;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7000);

  try {
    const query = encodeURIComponent(`artist:"${clean.replace(/"/g, '')}"`);
    const url = `https://musicbrainz.org/ws/2/artist/?query=${query}&fmt=json&limit=3`;
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });

    if (!res.ok) return null;
    const data = (await res.json()) as MbArtistSearchResponse;
    const candidates = data.artists ?? [];
    if (candidates.length === 0) return null;

    const targetNorm = normalizeText(clean);
    const best =
      candidates.find((a) => normalizeText(a.name) === targetNorm) ?? candidates[0];

    const sortedTags = (best.tags ?? [])
      .filter((t) => t.name && (t.count ?? 0) > 0)
      .sort((a, b) => (b.count ?? 0) - (a.count ?? 0))
      .slice(0, 5)
      .map((t) => titleCaseTag(t.name!));

    return {
      musicBrainzArtistId: best.id,
      artistCountry: best.country || best.area?.name || undefined,
      artistType: best.type || undefined,
      globalTags: Array.from(new Set(sortedTags)),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export interface EnrichmentProgress {
  completedArtists: number;
  totalArtists: number;
  enrichedItemsCount: number;
  currentArtist: string;
}

/**
 * Batch-enriches collection records by deduplicating unique artist names and respecting
 * MusicBrainz's 1 req/sec public rate limit. Persists results to IndexedDB and marks sync pending.
 */
export async function enrichCollectionWithMusicBrainz(
  items: CollectionItem[],
  options?: {
    forceRefresh?: boolean;
    onProgress?: (progress: EnrichmentProgress) => void;
    delayMs?: number;
  },
): Promise<{ enrichedItems: number; queriedArtists: number }> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('OFFLINE');
  }

  const force = options?.forceRefresh ?? false;
  const delayMs = options?.delayMs ?? 1100;

  const targets = items.filter((item) => !item.deletedAt && (force || !item.enrichedAt));
  if (targets.length === 0) {
    return { enrichedItems: 0, queriedArtists: 0 };
  }

  // Group items by normalized artist so each unique artist is queried only once
  const byArtist = new Map<string, { displayName: string; records: CollectionItem[] }>();
  for (const item of targets) {
    const key = item.normalizedArtist || normalizeText(item.artist);
    if (!key) continue;
    const existing = byArtist.get(key);
    if (existing) {
      existing.records.push(item);
    } else {
      byArtist.set(key, { displayName: item.artist, records: [item] });
    }
  }

  const artistEntries = Array.from(byArtist.values());
  const updatedRecords: CollectionItem[] = [];
  let completedArtists = 0;

  for (let i = 0; i < artistEntries.length; i++) {
    const entry = artistEntries[i];
    options?.onProgress?.({
      completedArtists,
      totalArtists: artistEntries.length,
      enrichedItemsCount: updatedRecords.length,
      currentArtist: entry.displayName,
    });

    const meta = await fetchGlobalArtistMetadata(entry.displayName);
    completedArtists++;

    if (meta) {
      const now = new Date().toISOString();
      for (const rec of entry.records) {
        updatedRecords.push({
          ...rec,
          artistCountry: meta.artistCountry ?? rec.artistCountry,
          artistType: meta.artistType ?? rec.artistType,
          globalTags: meta.globalTags.length > 0 ? meta.globalTags : rec.globalTags,
          genre: rec.genre || meta.globalTags[0] || undefined,
          musicBrainzArtistId: meta.musicBrainzArtistId,
          enrichedAt: now,
          updatedAt: now,
        });
      }
    }

    if (i < artistEntries.length - 1 && delayMs > 0) {
      await sleep(delayMs);
    }
  }

  if (updatedRecords.length > 0) {
    await bulkPutItems(updatedRecords);
    markPendingSync(true);
  }

  options?.onProgress?.({
    completedArtists,
    totalArtists: artistEntries.length,
    enrichedItemsCount: updatedRecords.length,
    currentArtist: '',
  });

  return {
    enrichedItems: updatedRecords.length,
    queriedArtists: artistEntries.length,
  };
}
