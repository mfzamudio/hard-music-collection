import type { MediaFormat } from '../types/collection';
import { normalizeText } from './normalize';

export interface LyricsResult {
  lyrics: string;
  instrumental?: boolean;
  source: 'lrclib' | 'lyrics.ovh';
  matchedArtist?: string;
  matchedTitle?: string;
}

interface LrcLibEntry {
  trackName?: string;
  artistName?: string;
  albumName?: string;
  instrumental?: boolean;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
}

const lyricsMemoryCache = new Map<string, LyricsResult>();

/**
 * Strips common reissue/remaster suffixes like "(Remastered 2009)" or "[Live]"
 * so lyrics APIs match the canonical song title cleanly.
 */
export function cleanSongTitleForLyrics(title: string): string {
  return title
    .replace(/\s*[\(\[](?:[^)\]]*(?:remaster|version|edit|mono|stereo|mix|bonus|live|deluxe|anniversary)[^)\]]*)[\)\]]/gi, '')
    .replace(/\s*-\s*(?:\d{4}\s*)?(?:remaster(?:ed)?|single version|radio edit|mono|stereo).*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripLrcTimestamps(synced: string): string {
  return synced
    .split(/\r?\n/)
    .map((line) => line.replace(/^\[\d{1,2}:\d{2}(?:\.\d{1,3})?\]\s*/, ''))
    .join('\n')
    .trim();
}

function isCompilationArtist(artist: string): boolean {
  const norm = normalizeText(artist);
  return norm === '' || norm === 'various' || norm === 'various artists' || norm === 'va';
}

async function fetchLrcLibExact(
  artist: string,
  title: string,
  album?: string,
): Promise<LyricsResult | null> {
  const params = new URLSearchParams({
    artist_name: artist,
    track_name: title,
  });
  if (album?.trim()) params.set('album_name', album.trim());

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(`https://lrclib.net/api/get?${params.toString()}`, {
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as LrcLibEntry;
    if (data.instrumental) {
      return {
        lyrics: '',
        instrumental: true,
        source: 'lrclib',
        matchedArtist: data.artistName,
        matchedTitle: data.trackName,
      };
    }
    const text = data.plainLyrics?.trim() || (data.syncedLyrics ? stripLrcTimestamps(data.syncedLyrics) : '');
    if (!text) return null;
    return {
      lyrics: text,
      source: 'lrclib',
      matchedArtist: data.artistName,
      matchedTitle: data.trackName,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchLrcLibSearch(artist: string, title: string): Promise<LyricsResult | null> {
  const params = new URLSearchParams();
  if (isCompilationArtist(artist)) {
    params.set('q', title);
  } else {
    params.set('track_name', title);
    params.set('artist_name', artist);
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(`https://lrclib.net/api/search?${params.toString()}`, {
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const list = (await res.json()) as LrcLibEntry[];
    if (!Array.isArray(list) || list.length === 0) return null;

    const withLyrics = list.find((e) => e.plainLyrics?.trim() || e.syncedLyrics?.trim());
    const chosen = withLyrics ?? list[0];
    if (!chosen) return null;

    if (chosen.instrumental && !chosen.plainLyrics && !chosen.syncedLyrics) {
      return {
        lyrics: '',
        instrumental: true,
        source: 'lrclib',
        matchedArtist: chosen.artistName,
        matchedTitle: chosen.trackName,
      };
    }

    const text =
      chosen.plainLyrics?.trim() || (chosen.syncedLyrics ? stripLrcTimestamps(chosen.syncedLyrics) : '');
    if (!text) return null;

    return {
      lyrics: text,
      source: 'lrclib',
      matchedArtist: chosen.artistName,
      matchedTitle: chosen.trackName,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchLyricsOvh(artist: string, title: string): Promise<LyricsResult | null> {
  if (isCompilationArtist(artist)) return null;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7000);
  try {
    const url = `https://api.lyrics.ovh/v1/${encodeURIComponent(artist)}/${encodeURIComponent(title)}`;
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    const data = (await res.json()) as { lyrics?: string };
    const cleaned = data.lyrics?.replace(/\r\n/g, '\n').trim();
    if (!cleaned) return null;
    return {
      lyrics: cleaned,
      source: 'lyrics.ovh',
      matchedArtist: artist,
      matchedTitle: title,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Fetches song lyrics on-demand at $0 cost (no API key, CORS: *):
 * 1. LRCLIB exact match (/api/get)
 * 2. LRCLIB fuzzy search (/api/search) — also handles Various Artists soundtracks & remastered titles
 * 3. lyrics.ovh fallback
 */
export async function fetchSongLyrics(
  artist: string,
  trackTitle: string,
  albumTitle?: string,
): Promise<LyricsResult | null> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return null;

  const cleanArtist = artist.trim();
  const cleanTrack = cleanSongTitleForLyrics(trackTitle) || trackTitle.trim();
  if (!cleanTrack) return null;

  const cacheKey = `${normalizeText(cleanArtist)}|${normalizeText(cleanTrack)}`;
  const cached = lyricsMemoryCache.get(cacheKey);
  if (cached) return cached;

  let result: LyricsResult | null = null;

  if (!isCompilationArtist(cleanArtist)) {
    result = await fetchLrcLibExact(cleanArtist, cleanTrack, albumTitle);
    if (!result && cleanTrack !== trackTitle.trim()) {
      result = await fetchLrcLibExact(cleanArtist, trackTitle.trim(), albumTitle);
    }
  }

  if (!result) {
    result = await fetchLrcLibSearch(cleanArtist, cleanTrack);
  }

  if (!result) {
    result = await fetchLyricsOvh(cleanArtist, cleanTrack);
  }

  if (result) {
    lyricsMemoryCache.set(cacheKey, result);
  }
  return result;
}

export function buildExternalLyricsSearchUrl(artist: string, trackTitle: string): string {
  const q = isCompilationArtist(artist)
    ? `${trackTitle.trim()} lyrics`
    : `${artist.trim()} ${trackTitle.trim()} lyrics`;
  return `https://www.google.com/search?q=${encodeURIComponent(q)}`;
}

/**
 * Normalizes a raw side/disc caption into clean display formatting matching the physical release:
 * - Vinyl (single LP, <=2 sides): Side A / Side B (ES: Lado A / Lado B, FR: Face A / Face B)
 * - Vinyl (multi-disc / 2xLP / Box Set / 3+ sides): Side 1 / Side 2 / Side 3 / Side 4 (ES: Lado 1..., FR: Face 1...)
 * - Preserves explicit custom labels when defined on the release (e.g., "Side C", "Side 3").
 * - CD: Disc 1 / Disc 2 (ES: Disco 1 / Disco 2, FR: Disque 1 / Disque 2).
 */
export function formatTrackGroupLabel(
  discNumber: number,
  options: {
    format: MediaFormat;
    totalGroups: number;
    subFormat?: string;
    explicitLabel?: string;
    lang: 'en' | 'es' | 'fr';
  },
): string {
  const { format, totalGroups, subFormat, explicitLabel, lang } = options;

  if (format === 'cd') {
    if (lang === 'es') return `Disco ${discNumber}`;
    if (lang === 'fr') return `Disque ${discNumber}`;
    return `Disc ${discNumber}`;
  }

  const sideWord = lang === 'es' ? 'Lado' : lang === 'fr' ? 'Face' : 'Side';
  const isMultiDiscVinyl =
    totalGroups > 2 ||
    discNumber > 2 ||
    Boolean(subFormat && /(2xlp|3xlp|box\s*set|double)/i.test(subFormat));

  // If the release explicitly defines a label (e.g. "Side A", "Side 1", "Side one", "Face A")
  if (explicitLabel?.trim()) {
    const raw = explicitLabel.trim();

    // Explicit letter side: Side A / Side B / Lado A / Face A...
    const letterMatch = raw.match(/^(?:side|lado|cara|face)\s*([a-h])\b/i);
    if (letterMatch) {
      return `${sideWord} ${letterMatch[1].toUpperCase()}`;
    }

    // Explicit numeric side: Side 1 / Side 2 / Face 1...
    const numMatch = raw.match(/^(?:side|lado|cara|face)\s*(\d+)\b/i);
    if (numMatch) {
      const n = Number.parseInt(numMatch[1], 10);
      if (!isMultiDiscVinyl && n >= 1 && n <= 2) {
        return `${sideWord} ${n === 1 ? 'A' : 'B'}`;
      }
      return `${sideWord} ${n}`;
    }

    // Word-form Wikipedia captions: "Side one" / "Side two" / "Face un"...
    const wordMap: Record<string, number> = {
      one: 1,
      uno: 1,
      un: 1,
      two: 2,
      dos: 2,
      deux: 2,
      three: 3,
      tres: 3,
      trois: 3,
      four: 4,
      cuatro: 4,
      quatre: 4,
      five: 5,
      six: 6,
    };
    const wordMatch = raw.match(
      /^(?:side|lado|cara|face)\s+(one|two|three|four|five|six|uno|dos|tres|cuatro|un|deux|trois|quatre)\b/i,
    );
    if (wordMatch) {
      const n = wordMap[wordMatch[1].toLowerCase()];
      if (n) {
        if (!isMultiDiscVinyl && n <= 2) {
          return `${sideWord} ${n === 1 ? 'A' : 'B'}`;
        }
        return `${sideWord} ${n}`;
      }
    }

    return raw;
  }

  // Default convention when no explicit label is stored
  if (isMultiDiscVinyl) {
    return `${sideWord} ${discNumber}`;
  }
  const letters = ['A', 'B', 'C', 'D', 'E', 'F'];
  const letter = letters[discNumber - 1] ?? String(discNumber);
  return `${sideWord} ${letter}`;
}
