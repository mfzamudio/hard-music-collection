import type { CollectionItem } from '../types/collection';
import { bulkPutItems, markPendingSync } from '../db/repository';
import { normalizeText, tokenSimilarity } from './normalize';

export interface CoverArtResult {
  coverImageUrl: string;
  primaryGenre?: string;
  source: 'itunes' | 'coverartarchive';
}

interface ItunesAlbumResult {
  artistName?: string;
  collectionName?: string;
  artworkUrl100?: string;
  artworkUrl60?: string;
  primaryGenreName?: string;
}

interface ItunesSearchResponse {
  results?: ItunesAlbumResult[];
}

function isCompilationArtist(artist: string): boolean {
  const norm = normalizeText(artist);
  return norm === '' || norm === 'various' || norm === 'various artists' || norm === 'va';
}

export function upgradeItunesArtworkUrl(url: string): string {
  return url.replace(/\/\d+x\d+bb\./i, '/400x400bb.');
}

export function pickBestItunesResult(
  artist: string,
  title: string,
  results: ItunesAlbumResult[],
): CoverArtResult | null {
  const normArtist = normalizeText(artist);
  const normTitle = normalizeText(title);
  const compilation = isCompilationArtist(artist);

  let bestScore = -1;
  let bestMatch: ItunesAlbumResult | null = null;

  for (const item of results) {
    const rawArt = item.artworkUrl100 || item.artworkUrl60;
    if (!rawArt) continue;

    const candArtist = normalizeText(item.artistName);
    const candTitle = normalizeText(item.collectionName);

    const titleSim = normTitle ? tokenSimilarity(normTitle, candTitle) : 0;
    const titleExact = normTitle && candTitle === normTitle ? 1 : 0;
    const titleContains =
      normTitle && candTitle && (candTitle.includes(normTitle) || normTitle.includes(candTitle))
        ? 0.25
        : 0;

    const artistSim = compilation ? 0.8 : normArtist ? tokenSimilarity(normArtist, candArtist) : 0;
    const artistExact = !compilation && normArtist && candArtist === normArtist ? 1 : 0;

    const score = titleSim * 3 + titleExact * 1.5 + titleContains + artistSim * 2 + artistExact;

    // Require at least a reasonable match on title or artist so we don't attach unrelated covers
    const validMatch = compilation
      ? titleSim >= 0.35 || titleContains > 0
      : titleSim >= 0.3 || artistSim >= 0.5 || titleContains > 0;

    if (validMatch && score > bestScore) {
      bestScore = score;
      bestMatch = item;
    }
  }

  if (!bestMatch) return null;
  const art = bestMatch.artworkUrl100 || bestMatch.artworkUrl60;
  if (!art) return null;

  return {
    coverImageUrl: upgradeItunesArtworkUrl(art),
    primaryGenre: bestMatch.primaryGenreName?.trim() || undefined,
    source: 'itunes',
  };
}

/**
 * Fetches clean official album cover art (400x400 HTTPS JPEG) via the free,
 * zero-key, CORS-enabled iTunes Search API, with MusicBrainz/Cover Art Archive fallback.
 */
export async function fetchCoverArt(
  artist: string,
  title: string,
): Promise<CoverArtResult | null> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return null;
  }

  const cleanArtist = artist.trim();
  const cleanTitle = title.trim();
  if (!cleanArtist && !cleanTitle) return null;

  const queryTerm = isCompilationArtist(cleanArtist)
    ? cleanTitle
    : [cleanArtist, cleanTitle].filter(Boolean).join(' ');

  // 1. Primary: iTunes Search API (fast, CORS: *, high coverage)
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6000);
    try {
      const url = `https://itunes.apple.com/search?term=${encodeURIComponent(queryTerm)}&entity=album&limit=8`;
      const res = await fetch(url, { signal: controller.signal });
      if (res.ok) {
        const data = (await res.json()) as ItunesSearchResponse;
        const picked = pickBestItunesResult(cleanArtist, cleanTitle, data.results ?? []);
        if (picked) return picked;
      }
    } finally {
      clearTimeout(timeout);
    }
  } catch {
    // Fall through to secondary provider
  }

  // 2. Fallback: MusicBrainz + Cover Art Archive
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6000);
    try {
      const mbQuery = isCompilationArtist(cleanArtist)
        ? `release:"${cleanTitle.replace(/"/g, '')}"`
        : `release:"${cleanTitle.replace(/"/g, '')}" AND artist:"${cleanArtist.replace(/"/g, '')}"`;
      const mbUrl = `https://musicbrainz.org/ws/2/release/?query=${encodeURIComponent(mbQuery)}&fmt=json&limit=3`;
      const res = await fetch(mbUrl, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { releases?: Array<{ id: string }> };
      const mbid = data.releases?.[0]?.id;
      if (!mbid) return null;

      const caaRes = await fetch(`https://coverartarchive.org/release/${mbid}`, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      if (!caaRes.ok) return null;
      const caa = (await caaRes.json()) as {
        images?: Array<{ front?: boolean; thumbnails?: { '250'?: string; small?: string }; image?: string }>;
      };
      const front = caa.images?.find((i) => i.front) ?? caa.images?.[0];
      const imgUrl = front?.thumbnails?.['250'] || front?.thumbnails?.small || front?.image;
      if (!imgUrl) return null;

      return {
        coverImageUrl: imgUrl.replace(/^http:\/\//i, 'https://'),
        source: 'coverartarchive',
      };
    } finally {
      clearTimeout(timeout);
    }
  } catch {
    return null;
  }
}

export interface CoverBackfillProgress {
  completed: number;
  total: number;
  foundCount: number;
}

/**
 * Batch-fetches official cover art (and fallback genre) for all active records missing a coverImageUrl.
 */
export async function backfillMissingCovers(
  items: CollectionItem[],
  onProgress?: (progress: CoverBackfillProgress) => void,
): Promise<number> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('OFFLINE');
  }

  const missing = items.filter((item) => !item.deletedAt && !item.coverImageUrl);
  if (missing.length === 0) return 0;

  const updated: CollectionItem[] = [];
  let completed = 0;

  for (const item of missing) {
    const result = await fetchCoverArt(item.artist, item.title);
    completed++;

    if (result) {
      const now = new Date().toISOString();
      updated.push({
        ...item,
        coverImageUrl: result.coverImageUrl,
        genre: item.genre || result.primaryGenre || undefined,
        updatedAt: now,
      });
    }

    onProgress?.({
      completed,
      total: missing.length,
      foundCount: updated.length,
    });
  }

  if (updated.length > 0) {
    await bulkPutItems(updated);
    markPendingSync(true);
  }

  return updated.length;
}
