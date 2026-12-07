import type { TrackItem } from '../types/collection';
import { normalizeText, tokenSimilarity } from './normalize';
import { parseDurationToMs } from './geminiVision';

export interface WikipediaAlbumResult {
  pageTitle: string;
  lang: 'en' | 'es';
  coverImageUrl?: string;
  tracklist: TrackItem[];
  primaryGenre?: string;
  label?: string;
  releaseYear?: number;
}

interface WikiSearchHit {
  title: string;
  snippet?: string;
}

function isCompilationArtist(artist: string): boolean {
  const norm = normalizeText(artist);
  return norm === '' || norm === 'various' || norm === 'various artists' || norm === 'va';
}

function cleanWikiImageUrl(rawSrc: string | null | undefined): string | undefined {
  if (!rawSrc) return undefined;
  const trimmed = rawSrc.trim();
  if (!trimmed) return undefined;
  // Skip tiny UI icons / SVGs (e.g., padlock, speaker, stub icons)
  if (/\.svg(\.png)?(\?|$)/i.test(trimmed) || /Question_book|Ambox|Nuvola|Loudspeaker/i.test(trimmed)) {
    return undefined;
  }
  const withProto = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed;
  if (!withProto.startsWith('https://')) return undefined;
  // Strip Wikimedia parser utm tracking query params for clean stable URLs
  return withProto.split('?')[0];
}

function cleanTrackTitle(raw: string): string {
  return raw
    .replace(/\[\d+\]/g, '') // strip citation refs like [1]
    .replace(/\[note \d+\]/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^["“”'«»]+/, '')
    .replace(/["“”'«»]+$/, '')
    .trim();
}

function inferDiscNumberFromCaption(caption: string, fallbackIndex: number): number {
  const lower = caption.toLowerCase();
  if (/side\s*(one|1|a)\b|lado\s*(uno|1|a)\b|cara\s*(1|a)\b|disc\s*1\b/.test(lower)) return 1;
  if (/side\s*(two|2|b)\b|lado\s*(dos|2|b)\b|cara\s*(2|b)\b|disc\s*2\b/.test(lower)) return 2;
  if (/side\s*(three|3|c)\b|lado\s*(tres|3|c)\b|cara\s*(3|c)\b|disc\s*3\b/.test(lower)) return 3;
  if (/side\s*(four|4|d)\b|lado\s*(cuatro|4|d)\b|cara\s*(4|d)\b|disc\s*4\b/.test(lower)) return 4;
  if (/side\s*(five|5|e)\b|lado\s*(5|e)\b|disc\s*5\b/.test(lower)) return 5;
  if (/side\s*(six|6|f)\b|lado\s*(6|f)\b|disc\s*6\b/.test(lower)) return 6;
  return fallbackIndex;
}

function extractExplicitSideLabel(caption: string): string | undefined {
  const clean = caption.replace(/\[\d+\]/g, '').trim();
  if (!clean) return undefined;
  if (/^(?:side|lado|cara)\s+(?:one|two|three|four|five|six|uno|dos|tres|cuatro|[a-h]|\d+)/i.test(clean)) {
    return clean;
  }
  return undefined;
}

/**
 * Pure HTML parser for Wikipedia album articles (`action=parse&prop=text`).
 * Extracts the infobox album cover, structured `<table class="tracklist">` (or fallback `<ol>`),
 * genre, and record label. Verifies the page is actually a music release before returning data.
 */
export function parseWikipediaAlbumHtml(
  html: string,
  pageTitle: string,
  lang: 'en' | 'es',
): WikipediaAlbumResult | null {
  if (!html || typeof DOMParser === 'undefined') return null;

  const doc = new DOMParser().parseFromString(html, 'text/html');
  const infobox = doc.querySelector('table.infobox');
  const infoboxText = (infobox?.textContent || '').toLowerCase();

  const trackTables = Array.from(doc.querySelectorAll('table.tracklist'));
  const hasMusicInfobox =
    /studio album|greatest hits|compilation album|soundtrack album|live album|remix album|box set|extended play|\bep\b|álbum de estudio|álbum recopilatorio|banda sonora|álbum en vivo|discográfica|record label|released|publicación/.test(
      infoboxText,
    );

  if (!hasMusicInfobox && trackTables.length === 0) {
    return null;
  }

  // 1. Extract album cover from infobox-image
  let coverImageUrl: string | undefined;
  const imgEl =
    infobox?.querySelector('.infobox-image img') ??
    infobox?.querySelector('td.infobox-image img') ??
    infobox?.querySelector('img');
  if (imgEl) {
    const src = imgEl.getAttribute('src');
    coverImageUrl = cleanWikiImageUrl(src);
  }

  // 2. Extract genre & label from infobox rows
  let primaryGenre: string | undefined;
  let label: string | undefined;
  if (infobox) {
    for (const row of Array.from(infobox.querySelectorAll('tr'))) {
      const th = row.querySelector('th')?.textContent?.trim().toLowerCase() || '';
      const td = row.querySelector('td');
      if (!td) continue;

      if (!primaryGenre && (th === 'genre' || th === 'género' || th === 'géneros')) {
        const firstLink = td.querySelector('a')?.textContent?.trim();
        const fallbackText = td.textContent?.replace(/\[\d+\]/g, '').split(/[,;\n]/)[0]?.trim();
        primaryGenre = firstLink || fallbackText || undefined;
      }
      if (!label && (th === 'label' || th === 'discográfica' || th === 'sello')) {
        const firstLink = td.querySelector('a')?.textContent?.trim();
        const fallbackText = td.textContent?.replace(/\[\d+\]/g, '').split(/[,;\n]/)[0]?.trim();
        label = firstLink || fallbackText || undefined;
      }
    }
  }

  // 3. Extract tracklist from <table class="tracklist"> (handles Side one / Side two cleanly)
  const tracklist: TrackItem[] = [];
  if (trackTables.length > 0) {
    let tableIdx = 0;
    for (const table of trackTables) {
      const captionText = table.querySelector('caption')?.textContent?.trim() || '';
      // Skip bonus / reissue / Japan-only tables once we already captured the main album sides
      if (
        tracklist.length >= 6 &&
        /bonus|deluxe|reissue|japan|cd edition|anniversary|cassette/i.test(captionText)
      ) {
        continue;
      }
      tableIdx++;
      const discNumber = inferDiscNumberFromCaption(captionText, tableIdx);
      const sideLabel = extractExplicitSideLabel(captionText);
      let trackCounter = 0;

      for (const row of Array.from(table.querySelectorAll('tbody tr, tr'))) {
        if (row.classList.contains('tracklist-total-length')) continue;
        // Skip header rows
        if (row.querySelector('th.tracklist-number-header') || row.querySelectorAll('th').length >= 2) {
          continue;
        }

        const tds = Array.from(row.querySelectorAll('td'));
        if (tds.length === 0) continue;

        const numTh = row.querySelector('th')?.textContent?.trim() || '';
        const parsedNum = Number.parseInt(numTh.replace(/\D/g, ''), 10);

        const titleCell = tds[0];
        const rawTitle = cleanTrackTitle(titleCell.textContent || '');
        if (!rawTitle || /^total length/i.test(rawTitle)) continue;

        const lengthCell = row.querySelector('td.tracklist-length') ?? tds[tds.length - 1];
        const lengthText = lengthCell && lengthCell !== titleCell ? lengthCell.textContent?.trim() : '';
        const durationMs = parseDurationToMs(lengthText);

        trackCounter++;
        tracklist.push({
          discNumber,
          sideLabel,
          trackNumber: Number.isFinite(parsedNum) && parsedNum > 0 ? parsedNum : trackCounter,
          title: rawTitle,
          durationMs,
        });
      }
    }
  }

  // 4. Fallback: parse <ol> right under "Track listing" / "Lista de canciones" heading (common on vintage ES/EN pages)
  if (tracklist.length === 0) {
    const headings = Array.from(doc.querySelectorAll('h2, h3'));
    const tlHeading = headings.find((h) =>
      /track\s*listing|lista\s*de\s*canciones|temas/i.test(h.textContent || ''),
    );
    if (tlHeading) {
      let node: Element | null = tlHeading.parentElement?.classList.contains('mw-heading')
        ? tlHeading.parentElement.nextElementSibling
        : tlHeading.nextElementSibling;
      let sideCount = 0;
      let pendingSideLabel: string | undefined;
      let steps = 0;
      while (node && steps < 14) {
        steps++;
        if (/^H2$/i.test(node.tagName) || node.querySelector('h2')) break;
        const headingText = node.textContent?.trim() || '';
        const maybeLabel = extractExplicitSideLabel(headingText);
        if (maybeLabel && node.tagName !== 'OL') {
          pendingSideLabel = maybeLabel;
        }
        if (node.tagName === 'OL') {
          sideCount++;
          const discNum = pendingSideLabel
            ? inferDiscNumberFromCaption(pendingSideLabel, sideCount)
            : sideCount;
          let idx = 0;
          for (const li of Array.from(node.querySelectorAll(':scope > li'))) {
            const raw = (li.textContent || '').replace(/\[\d+\]/g, '').trim();
            const durMatch = raw.match(/[–—-]\s*(\d{1,2}:\d{2})\s*$|\((\d{1,2}:\d{2})\)\s*$/);
            const durStr = durMatch?.[1] || durMatch?.[2];
            const cleaned = cleanTrackTitle(
              durMatch ? raw.slice(0, durMatch.index).trim() : raw.split(/[–—]/)[0].trim(),
            );
            if (!cleaned) continue;
            idx++;
            tracklist.push({
              discNumber: discNum,
              sideLabel: pendingSideLabel,
              trackNumber: idx,
              title: cleaned,
              durationMs: parseDurationToMs(durStr),
            });
          }
          pendingSideLabel = undefined;
        }
        node = node.nextElementSibling;
      }
    }
  }

  if (!coverImageUrl && tracklist.length === 0) return null;

  return {
    pageTitle,
    lang,
    coverImageUrl,
    tracklist,
    primaryGenre,
    label,
  };
}

function pickBestWikiHit(
  artist: string,
  title: string,
  hits: WikiSearchHit[],
): WikiSearchHit | null {
  const normArtist = normalizeText(artist);
  const normTitle = normalizeText(title);
  const compilation = isCompilationArtist(artist);

  let bestScore = -1;
  let best: WikiSearchHit | null = null;

  for (const hit of hits) {
    // Strip parenthetical disambiguation like "(album)" or "(The Rolling Stones album)"
    const basePageTitle = hit.title.replace(/\s*\([^)]*\)\s*$/, '').trim();
    const paren = (hit.title.match(/\(([^)]+)\)/)?.[1] || '').toLowerCase();
    const snippetClean = (hit.snippet || '').replace(/<[^>]+>/g, '').toLowerCase();

    const normPageBase = normalizeText(basePageTitle);
    const titleSim = normTitle ? tokenSimilarity(normTitle, normPageBase) : 0;
    const titleExact = normTitle && normPageBase === normTitle ? 1 : 0;
    const titleContains =
      normTitle && normPageBase && (normPageBase.includes(normTitle) || normTitle.includes(normPageBase))
        ? 0.3
        : 0;

    let score = titleSim * 3 + titleExact * 2 + titleContains;

    // Bonus for explicit album disambiguation or music snippet
    if (/album|álbum|soundtrack|ep/.test(paren)) score += 1.6;
    if (/studio album|greatest hits|compilation album|soundtrack|álbum de estudio|álbum recopilatorio/.test(snippetClean)) {
      score += 1.0;
    }
    if (!compilation && normArtist) {
      if (paren.includes(normArtist) || snippetClean.includes(normArtist)) {
        score += 1.2;
      }
    }
    // Penalize clearly non-album pages (songs, tours, films) unless soundtrack
    if (/\b(song|canción|tour|film|movie|película)\b/.test(paren) && !/soundtrack/.test(normTitle)) {
      score -= 2.5;
    }

    const valid = titleExact === 1 || titleSim >= 0.45 || titleContains > 0;
    if (valid && score > bestScore) {
      bestScore = score;
      best = hit;
    }
  }

  return bestScore >= 1.2 ? best : null;
}

async function fetchWikipediaInLanguage(
  artist: string,
  title: string,
  lang: 'en' | 'es',
): Promise<WikipediaAlbumResult | null> {
  const compilation = isCompilationArtist(artist);
  const albumWord = lang === 'es' ? 'álbum' : 'album';
  const query = compilation
    ? `${title.trim()} ${albumWord}`
    : `${title.trim()} ${artist.trim()} ${albumWord}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7000);

  try {
    const searchUrl = `https://${lang}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&srlimit=5&format=json&origin=*`;
    const searchRes = await fetch(searchUrl, { signal: controller.signal });
    if (!searchRes.ok) return null;

    const searchData = (await searchRes.json()) as { query?: { search?: WikiSearchHit[] } };
    const hits = searchData.query?.search ?? [];
    const chosen = pickBestWikiHit(artist, title, hits);
    if (!chosen) return null;

    const parseUrl = `https://${lang}.wikipedia.org/w/api.php?action=parse&page=${encodeURIComponent(chosen.title)}&prop=text&format=json&origin=*`;
    const parseRes = await fetch(parseUrl, { signal: controller.signal });
    if (!parseRes.ok) return null;

    const parseData = (await parseRes.json()) as { parse?: { text?: { '*'?: string } } };
    const html = parseData.parse?.text?.['*'];
    if (!html) return null;

    return parseWikipediaAlbumHtml(html, chosen.title, lang);
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Looks up an album on Wikipedia (English first, then Spanish fallback for Latin/Spanish releases)
 * using the free CORS-enabled MediaWiki API (`origin=*`, $0, no API key).
 */
export async function fetchAlbumFromWikipedia(
  artist: string,
  title: string,
): Promise<WikipediaAlbumResult | null> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return null;
  if (!title.trim() && !artist.trim()) return null;

  const enResult = await fetchWikipediaInLanguage(artist, title, 'en');
  if (enResult && enResult.coverImageUrl && enResult.tracklist.length > 0) {
    return enResult;
  }

  const esResult = await fetchWikipediaInLanguage(artist, title, 'es');
  if (!enResult && !esResult) return null;
  if (!enResult) return esResult;
  if (!esResult) return enResult;

  // Combine best of both languages if one had the cover and the other had the tracklist
  return {
    pageTitle: enResult.coverImageUrl ? enResult.pageTitle : esResult.pageTitle,
    lang: enResult.coverImageUrl ? enResult.lang : esResult.lang,
    coverImageUrl: enResult.coverImageUrl || esResult.coverImageUrl,
    tracklist: enResult.tracklist.length > 0 ? enResult.tracklist : esResult.tracklist,
    primaryGenre: enResult.primaryGenre || esResult.primaryGenre,
    label: enResult.label || esResult.label,
  };
}
