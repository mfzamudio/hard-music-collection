import type { MediaFormat } from '../types/collection';
import { normalizeBarcode } from './normalize';

export interface BarcodeMetadataResult {
  artist: string;
  title: string;
  format?: MediaFormat;
  releaseYear?: number;
  label?: string;
  catalogNumber?: string;
  coverImageUrl?: string;
  mbid?: string;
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
 * Free, zero-API-key barcode lookup using MusicBrainz + Cover Art Archive.
 * Fails gracefully on offline state, timeout, rate limit, or browser CORS restrictions.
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
      // Check Cover Art Archive front thumbnail opportunistically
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
          coverImageUrl = front?.thumbnails?.['250'] || front?.thumbnails?.small || front?.image;
        }
      } catch {
        // Cover art is optional; ignore missing artwork errors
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
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}
