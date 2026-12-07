import type { CollectionItem, TrackItem } from '../types/collection';
import { bulkPutItems, markPendingSync } from '../db/repository';
import { getEquivalentBarcodes, normalizeText, tokenSimilarity } from './normalize';
import { fetchAlbumFromWikipedia } from './wikipedia';

export interface CoverArtResult {
  coverImageUrl: string;
  primaryGenre?: string;
  collectionId?: number;
  source: 'wikipedia' | 'itunes' | 'coverartarchive';
}

export interface CoverCandidate {
  id: string;
  collectionId?: number;
  artist: string;
  title: string;
  releaseYear?: number;
  primaryGenre?: string;
  coverImageUrl: string;
  tracklist?: TrackItem[];
  source: 'wikipedia' | 'itunes';
}

export interface AlbumDetailsResult {
  artist: string;
  title: string;
  releaseYear?: number;
  primaryGenre?: string;
  label?: string;
  coverImageUrl?: string;
  tracklist: TrackItem[];
  source: 'itunes' | 'musicbrainz';
}

interface ItunesEntry {
  wrapperType?: string;
  collectionId?: number;
  artistName?: string;
  collectionName?: string;
  releaseDate?: string;
  artworkUrl100?: string;
  artworkUrl60?: string;
  primaryGenreName?: string;
  copyright?: string;
  trackNumber?: number;
  discNumber?: number;
  trackName?: string;
  trackTimeMillis?: number;
}

interface ItunesSearchResponse {
  resultCount?: number;
  results?: ItunesEntry[];
}

const NOISE_KEYWORDS = [
  'karaoke',
  'tribute',
  'made famous',
  'lullaby',
  'ringtone',
  '8-bit',
  'instrumental version',
  'in the style of',
];

const COMPILATION_KEYWORDS = [
  'greatest hits',
  'best of',
  'very best',
  'anthology',
  'essential',
  'gold',
  'live at',
  'live in',
  'unplugged',
];

function isCompilationArtist(artist: string): boolean {
  const norm = normalizeText(artist);
  return norm === '' || norm === 'various' || norm === 'various artists' || norm === 'va';
}

export function upgradeItunesArtworkUrl(url: string): string {
  return url.replace(/\/\d+x\d+bb\./i, '/400x400bb.');
}

export function formatTrackDuration(ms?: number): string {
  if (!ms || !Number.isFinite(ms) || ms <= 0) return '';
  const totalSec = Math.round(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function parseItunesLookupResponse(results: ItunesEntry[]): AlbumDetailsResult | null {
  if (!results || results.length === 0) return null;

  const collection =
    results.find((r) => r.wrapperType === 'collection' && r.collectionName) ??
    results.find((r) => r.collectionName);
  if (!collection) return null;

  const targetColId = collection.collectionId;
  const rawTracks = results.filter(
    (r) =>
      r.wrapperType === 'track' &&
      r.trackName &&
      (targetColId === undefined || r.collectionId === targetColId),
  );

  const tracklist: TrackItem[] = rawTracks
    .map((t, idx) => ({
      trackNumber: typeof t.trackNumber === 'number' ? t.trackNumber : idx + 1,
      discNumber: typeof t.discNumber === 'number' ? t.discNumber : 1,
      title: t.trackName!.trim(),
      durationMs: typeof t.trackTimeMillis === 'number' ? t.trackTimeMillis : undefined,
    }))
    .sort((a, b) => (a.discNumber ?? 1) - (b.discNumber ?? 1) || a.trackNumber - b.trackNumber);

  const yearMatch = collection.releaseDate?.match(/^(\d{4})/);
  const releaseYear = yearMatch ? Number.parseInt(yearMatch[1], 10) : undefined;
  const rawArt = collection.artworkUrl100 || collection.artworkUrl60;
  const label = collection.copyright
    ? collection.copyright.replace(/^[℗©\s\d,]+/, '').trim().slice(0, 60) || undefined
    : undefined;

  return {
    artist: collection.artistName?.trim() || '',
    title: collection.collectionName?.trim() || '',
    releaseYear,
    primaryGenre: collection.primaryGenreName?.trim() || undefined,
    label,
    coverImageUrl: rawArt ? upgradeItunesArtworkUrl(rawArt) : undefined,
    tracklist,
    source: 'itunes',
  };
}

export function pickBestItunesResult(
  artist: string,
  title: string,
  results: ItunesEntry[],
  releaseYear?: number,
): CoverArtResult | null {
  const normArtist = normalizeText(artist);
  const normTitle = normalizeText(title);
  const rawTitleLower = title.toLowerCase();
  const compilation = isCompilationArtist(artist);
  const isSelfTitled = Boolean(normArtist && normTitle && normArtist === normTitle);

  let bestScore = -1;
  let bestMatch: ItunesEntry | null = null;

  for (const item of results) {
    const rawArt = item.artworkUrl100 || item.artworkUrl60;
    if (!rawArt && !item.collectionId) continue;

    const candArtistRaw = (item.artistName || '').toLowerCase();
    const candTitleRaw = (item.collectionName || '').toLowerCase();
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

    // Penalize karaoke/tribute/instrumental knockoffs unless user explicitly searched for them
    let penalty = 0;
    for (const kw of NOISE_KEYWORDS) {
      if ((candTitleRaw.includes(kw) || candArtistRaw.includes(kw)) && !rawTitleLower.includes(kw)) {
        penalty += 3.0;
      }
    }

    // Penalize Greatest Hits / Live compilations when target title does not ask for them
    for (const kw of COMPILATION_KEYWORDS) {
      if (candTitleRaw.includes(kw) && !rawTitleLower.includes(kw)) {
        penalty += 1.4;
      }
    }

    // Reward release year proximity when provided
    let yearBonus = 0;
    if (releaseYear && item.releaseDate) {
      const m = item.releaseDate.match(/^(\d{4})/);
      if (m) {
        const candYear = Number.parseInt(m[1], 10);
        const diff = Math.abs(candYear - releaseYear);
        if (diff === 0) yearBonus = 1.0;
        else if (diff <= 1) yearBonus = 0.5;
      }
    }

    const score =
      titleSim * 3.2 + titleExact * 1.8 + titleContains + artistSim * 2 + artistExact + yearBonus - penalty;

    // Require genuine title relevance so missing vintage albums don't grab a random Greatest Hits
    const validMatch = compilation
      ? titleSim >= 0.35 || titleContains > 0
      : isSelfTitled
        ? artistExact === 1 && (titleExact === 1 || titleSim >= 0.65)
        : (titleSim >= 0.35 || titleContains > 0) && (artistSim >= 0.35 || !normArtist);

    if (validMatch && score > bestScore) {
      bestScore = score;
      bestMatch = item;
    }
  }

  if (!bestMatch || bestScore < 0.8) return null;
  const art = bestMatch.artworkUrl100 || bestMatch.artworkUrl60;
  if (!art) return null;

  return {
    coverImageUrl: upgradeItunesArtworkUrl(art),
    primaryGenre: bestMatch.primaryGenreName?.trim() || undefined,
    collectionId: bestMatch.collectionId,
    source: 'itunes',
  };
}

/**
 * Searches Wikipedia (first) AND iTunes in parallel for visual cover art candidates
 * so the user can pick the exact original LP cover and tracklist.
 */
export async function searchCoverCandidates(
  query: string,
  limit = 12,
): Promise<CoverCandidate[]> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return [];
  const clean = query.trim();
  if (!clean) return [];

  const wikiPromise = fetchAlbumFromWikipedia('', clean).catch(() => null);

  const itunesPromise = (async (): Promise<CoverCandidate[]> => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 7000);
    try {
      const url = `https://itunes.apple.com/search?term=${encodeURIComponent(clean)}&entity=album&limit=${limit}`;
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) return [];
      const data = (await res.json()) as ItunesSearchResponse;
      const seen = new Set<number>();
      const list: CoverCandidate[] = [];

      for (const item of data.results ?? []) {
        const art = item.artworkUrl100 || item.artworkUrl60;
        if (!art || !item.collectionId || seen.has(item.collectionId)) continue;
        seen.add(item.collectionId);
        const yearMatch = item.releaseDate?.match(/^(\d{4})/);
        list.push({
          id: `itunes-${item.collectionId}`,
          collectionId: item.collectionId,
          artist: item.artistName?.trim() || '',
          title: item.collectionName?.trim() || '',
          releaseYear: yearMatch ? Number.parseInt(yearMatch[1], 10) : undefined,
          primaryGenre: item.primaryGenreName?.trim() || undefined,
          coverImageUrl: upgradeItunesArtworkUrl(art),
          source: 'itunes',
        });
      }
      return list;
    } catch {
      return [];
    } finally {
      clearTimeout(timeout);
    }
  })();

  const [wiki, itunesList] = await Promise.all([wikiPromise, itunesPromise]);
  const combined: CoverCandidate[] = [];

  if (wiki?.coverImageUrl) {
    combined.push({
      id: `wiki-${wiki.lang}-${wiki.pageTitle}`,
      artist: `Wikipedia (${wiki.lang.toUpperCase()})`,
      title: wiki.pageTitle,
      primaryGenre: wiki.primaryGenre,
      coverImageUrl: wiki.coverImageUrl,
      tracklist: wiki.tracklist.length > 0 ? wiki.tracklist : undefined,
      source: 'wikipedia',
    });
  }

  combined.push(...itunesList);
  return combined;
}

/**
 * Fetches exact tracklist and details for a specific iTunes collectionId.
 */
export async function fetchTracklistByCollectionId(
  collectionId: number,
): Promise<{ tracklist: TrackItem[]; coverImageUrl?: string; primaryGenre?: string } | null> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return null;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);
  try {
    const url = `https://itunes.apple.com/lookup?id=${encodeURIComponent(String(collectionId))}&entity=song`;
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    const data = (await res.json()) as ItunesSearchResponse;
    const parsed = parseItunesLookupResponse(data.results ?? []);
    if (!parsed) return null;
    return {
      tracklist: parsed.tracklist,
      coverImageUrl: parsed.coverImageUrl,
      primaryGenre: parsed.primaryGenre,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Center-crops and compresses a user-captured cover photo to a lightweight 300x300 JPEG data URL (~20-30 KB),
 * useful for rare vintage pressings absent from online catalogs.
 */
export async function compressCustomCoverFile(file: File, size = 300): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Failed to decode image'));
    el.src = dataUrl;
  });

  const minSide = Math.min(img.width, img.height);
  const sx = Math.floor((img.width - minSide) / 2);
  const sy = Math.floor((img.height - minSide) / 2);

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');

  ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
  return canvas.toDataURL('image/jpeg', 0.76);
}

/**
 * Primary zero-cost, CORS-enabled UPC/EAN barcode lookup via iTunes Lookup API.
 * Returns album metadata, 400x400 cover art, primary genre, and complete tracklist in one call.
 */
export async function lookupBarcodeItunes(barcode: string): Promise<AlbumDetailsResult | null> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return null;
  }

  const variants = getEquivalentBarcodes(barcode);
  if (variants.length === 0) return null;

  for (const code of variants) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6000);
    try {
      const url = `https://itunes.apple.com/lookup?upc=${encodeURIComponent(code)}&entity=song`;
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) continue;
      const data = (await res.json()) as ItunesSearchResponse;
      if (data.resultCount && data.resultCount > 0 && data.results) {
        const parsed = parseItunesLookupResponse(data.results);
        if (parsed && (parsed.artist || parsed.title)) {
          return parsed;
        }
      }
    } catch {
      // Try next barcode variant
    } finally {
      clearTimeout(timeout);
    }
  }

  return null;
}

/**
 * Fetches clean official album cover art (400x400 HTTPS JPEG) via iTunes Search API,
 * with MusicBrainz/Cover Art Archive fallback.
 */
export async function fetchCoverArt(
  artist: string,
  title: string,
  releaseYear?: number,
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
      const url = `https://itunes.apple.com/search?term=${encodeURIComponent(queryTerm)}&entity=album&limit=10`;
      const res = await fetch(url, { signal: controller.signal });
      if (res.ok) {
        const data = (await res.json()) as ItunesSearchResponse;
        const picked = pickBestItunesResult(cleanArtist, cleanTitle, data.results ?? [], releaseYear);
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

/**
 * Fetches official album cover art, primary genre, label, AND complete tracklist:
 * 1. Primary: Wikipedia (EN -> ES) for authentic original LP covers & Side A/B tracklists.
 * 2. Fallback / Gap-fill: iTunes Search & Lookup API (+ MusicBrainz/Cover Art Archive).
 */
export async function fetchAlbumTracklist(
  artist: string,
  title: string,
  releaseYear?: number,
): Promise<{
  tracklist: TrackItem[];
  coverImageUrl?: string;
  primaryGenre?: string;
  label?: string;
  source?: 'wikipedia' | 'itunes' | 'coverartarchive';
} | null> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return null;
  }

  // 1. Primary: Wikipedia (EN -> ES)
  const wiki = await fetchAlbumFromWikipedia(artist, title);
  if (wiki && wiki.coverImageUrl && wiki.tracklist.length > 0) {
    return {
      tracklist: wiki.tracklist,
      coverImageUrl: wiki.coverImageUrl,
      primaryGenre: wiki.primaryGenre,
      label: wiki.label,
      source: 'wikipedia',
    };
  }

  // 2. Fallback / Gap-fill: iTunes (+ MusicBrainz/CAA)
  const cover = await fetchCoverArt(artist, title, releaseYear);
  const itunesDetails = cover?.collectionId
    ? await fetchTracklistByCollectionId(cover.collectionId)
    : null;

  const finalCover = wiki?.coverImageUrl || itunesDetails?.coverImageUrl || cover?.coverImageUrl;
  const finalTracks =
    wiki && wiki.tracklist.length > 0 ? wiki.tracklist : itunesDetails?.tracklist ?? [];
  const finalGenre = wiki?.primaryGenre || itunesDetails?.primaryGenre || cover?.primaryGenre;
  const finalLabel = wiki?.label;

  if (!finalCover && finalTracks.length === 0) return null;

  return {
    tracklist: finalTracks,
    coverImageUrl: finalCover,
    primaryGenre: finalGenre,
    label: finalLabel,
    source: wiki?.coverImageUrl ? 'wikipedia' : cover?.source ?? 'itunes',
  };
}

export interface CoverBackfillProgress {
  completed: number;
  total: number;
  foundCount: number;
}

/**
 * Batch-fetches official cover art, fallback genre, and tracklist for active records missing a coverImageUrl.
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

  for (let i = 0; i < missing.length; i++) {
    const item = missing[i];
    const result = await fetchAlbumTracklist(item.artist, item.title, item.releaseYear);
    completed++;

    if (result?.coverImageUrl) {
      const now = new Date().toISOString();
      updated.push({
        ...item,
        coverImageUrl: result.coverImageUrl,
        genre: item.genre || result.primaryGenre || undefined,
        label: item.label || result.label || undefined,
        tracklist:
          item.tracklist && item.tracklist.length > 0
            ? item.tracklist
            : result.tracklist.length > 0
              ? result.tracklist
              : undefined,
        updatedAt: now,
      });
    }

    onProgress?.({
      completed,
      total: missing.length,
      foundCount: updated.length,
    });

    // Polite short delay between batch lookups to respect Wikipedia API rate limits
    if (i < missing.length - 1) {
      await new Promise((r) => setTimeout(r, 350));
    }
  }

  if (updated.length > 0) {
    await bulkPutItems(updated);
    markPendingSync(true);
  }

  return updated.length;
}
