export interface DiscogsQueryInput {
  barcode?: string;
  artist?: string;
  title?: string;
  catalogNumber?: string;
}

/**
 * Builds a zero-cost external Discogs release search URL.
 * Prefers artist + title (+ catalog #) when available for broader pressing visibility,
 * falling back to barcode when only a barcode has been scanned.
 */
export function buildDiscogsSearchUrl(input: DiscogsQueryInput): string {
  const parts: string[] = [];

  if (input.artist?.trim()) parts.push(input.artist.trim());
  if (input.title?.trim()) parts.push(input.title.trim());
  if (input.catalogNumber?.trim()) parts.push(input.catalogNumber.trim());

  const query = parts.length > 0 ? parts.join(' ') : (input.barcode?.trim() ?? '');
  const encoded = encodeURIComponent(query);
  return `https://www.discogs.com/search/?q=${encoded}&type=release`;
}
