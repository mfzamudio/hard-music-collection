import type { MediaFormat, TrackItem } from '../types/collection';
import { normalizeBarcode } from './normalize';
import { fetchAlbumTracklist, lookupBarcodeItunes } from './coverArt';

export interface BarcodeMetadataResult {
  artist: string;
  title: string;
  format?: MediaFormat;
  releaseYear?: number;
  label?: string;
  catalogNumber?: string;
  genre?: string;
  coverImageUrl?: string;
  tracklist?: TrackItem[];
  mbid?: string;
  provider?: 'itunes' | 'musicbrainz';
}

interface MbRelease {
  id: string;
  title?: string;
  date?: string;
  'artist-credit'?: Array<{ name?: string; joinphrase?: string }>;
  'label-info'?: Array<{ 'catalog-number'?: string; label?: { name?: string } }>;
  media?: Array<{ format?: string }>;
}

interface MbSearchResponse {
  releases?: MbRelease[];
}

function inferFormat(mediaList?: Array<{ format?: string }>): MediaFormat | undefined {
  if (!mediaList || mediaList.length === 0) return undefined;
  const joined = mediaList.map((m) => (m.format || '').toLowerCase()).join(' ');
  if (joined.includes('vinyl') || joined.includes('12"') || joined.includes('7"') || joined.includes('lp')) {
    return 'vinyl';
  }
  if (joined.includes('cd') || joined.includes('sacd')) {
    return 'cd';
  }
  return undefined;
}

/**
 * Secondary free barcode lookup via MusicBrainz + Cover Art Archive.
 * Note: MusicBrainz may occasionally return 503 for generic browser User-Agents.
 */
export async function lookupBarcodeMusicBrainz(barcode: string): Promise<BarcodeMetadataResult | null> {
  const digits = normalizeBarcode(barcode);
  if (!digits || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    return null;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);

  try {
    const url = `https://musicbrainz.org/ws/2/release/?query=barcode:${encodeURIComponent(digits)}&fmt=json&limit=3`;
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
      },
    });

    if (!res.ok) return null;
    const data = (await res.json()) as MbSearchResponse;
    const release = data.releases?.[0];
    if (!release) return null;

    const artist = (release['artist-credit'] ?? [])
      .map((ac) => `${ac.name ?? ''}${ac.joinphrase ?? ''}`)
      .join('')
      .trim();

    const title = release.title?.trim() ?? '';
    const yearMatch = release.date?.match(/^(\d{4})/);
    const releaseYear = yearMatch ? Number.parseInt(yearMatch[1], 10) : undefined;
    const labelInfo = release['label-info']?.[0];
    const label = labelInfo?.label?.name?.trim();
    const catalogNumber = labelInfo?.['catalog-number']?.trim();
    const format = inferFormat(release.media);

    let coverImageUrl: string | undefined;
    if (release.id) {
      try {
        const caaRes = await fetch(`https://coverartarchive.org/release/${release.id}`, {
          signal: controller.signal,
          headers: { Accept: 'application/json' },
        });
        if (caaRes.ok) {
          const caaData = (await caaRes.json()) as {
            images?: Array<{ front?: boolean; thumbnails?: { small?: string; '250'?: string }; image?: string }>;
          };
          const front = caaData.images?.find((img) => img.front) ?? caaData.images?.[0];
          coverImageUrl = (front?.thumbnails?.['250'] || front?.thumbnails?.small || front?.image)?.replace(
            /^http:\/\//i,
            'https://',
          );
        }
      } catch {
        // Cover art is optional
      }
    }

    if (!artist && !title) return null;

    return {
      artist,
      title,
      format,
      releaseYear,
      label,
      catalogNumber,
      coverImageUrl,
      mbid: release.id,
      provider: 'musicbrainz',
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Unified zero-cost barcode lookup:
 * 1. iTunes Lookup API by UPC/EAN (fast, CORS: *, returns cover art + genre + full tracklist)
 * 2. MusicBrainz fallback for physical/regional pressings (then enriches cover & tracklist via iTunes)
 */
export async function lookupBarcodeMetadata(barcode: string): Promise<BarcodeMetadataResult | null> {
  const itunes = await lookupBarcodeItunes(barcode);
  if (itunes) {
    return {
      artist: itunes.artist,
      title: itunes.title,
      releaseYear: itunes.releaseYear,
      label: itunes.label,
      genre: itunes.primaryGenre,
      coverImageUrl: itunes.coverImageUrl,
      tracklist: itunes.tracklist,
      provider: 'itunes',
    };
  }

  const mb = await lookupBarcodeMusicBrainz(barcode);
  if (!mb) return null;

  if (!mb.coverImageUrl || !mb.tracklist?.length) {
    const extra = await fetchAlbumTracklist(mb.artist, mb.title);
    if (extra) {
      mb.coverImageUrl = mb.coverImageUrl || extra.coverImageUrl;
      mb.genre = mb.genre || extra.primaryGenre;
      mb.tracklist = extra.tracklist.length > 0 ? extra.tracklist : mb.tracklist;
    }
  }

  return mb;
}
