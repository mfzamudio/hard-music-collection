import type { MediaFormat, TrackItem } from '../types/collection';

const GEMINI_KEY_STORAGE = 'hmc_gemini_api_key';
const GEMINI_MODEL_STORAGE = 'hmc_gemini_model_id';

export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';

export interface EncodedImage {
  base64: string;
  mimeType: string;
}

export interface GeminiCoverResult {
  artist: string;
  title: string;
  format?: MediaFormat;
  releaseYear?: number;
  label?: string;
  catalogNumber?: string;
  confidence?: 'high' | 'medium' | 'low';
}

/**
 * Detects transient Gemini capacity / rate-limit errors where retrying the
 * exact same captured photo usually succeeds after a brief pause.
 */
export function isGeminiCapacityError(messageOrStatus: string | number): boolean {
  if (typeof messageOrStatus === 'number') {
    return messageOrStatus === 429 || messageOrStatus === 503 || messageOrStatus === 500;
  }
  return /\b(429|503)\b|overloaded|high demand|resource_exhausted|quota|rate limit|temporarily unavailable|try again/i.test(
    messageOrStatus,
  );
}

export function getGeminiApiKey(): string {
  try {
    return localStorage.getItem(GEMINI_KEY_STORAGE) || '';
  } catch {
    return '';
  }
}

export function setGeminiApiKey(key: string): void {
  try {
    const trimmed = key.trim();
    if (!trimmed) {
      localStorage.removeItem(GEMINI_KEY_STORAGE);
    } else {
      localStorage.setItem(GEMINI_KEY_STORAGE, trimmed);
    }
  } catch {
    // Ignore storage error
  }
}

export function normalizeGeminiModelId(modelId: string): string {
  const cleaned = modelId.trim().replace(/^models\//i, '');
  return cleaned || DEFAULT_GEMINI_MODEL;
}

export function getGeminiModelId(): string {
  try {
    return normalizeGeminiModelId(localStorage.getItem(GEMINI_MODEL_STORAGE) || DEFAULT_GEMINI_MODEL);
  } catch {
    return DEFAULT_GEMINI_MODEL;
  }
}

export function setGeminiModelId(modelId: string): void {
  try {
    localStorage.setItem(GEMINI_MODEL_STORAGE, normalizeGeminiModelId(modelId));
  } catch {
    // Ignore storage error
  }
}

/**
 * Compresses and resizes an image File client-side to max 1280px JPEG
 * so multi-album shelf/table photos stay legible while keeping mobile uploads fast.
 */
export async function compressImageToBase64(file: File, maxDimension = 1280): Promise<EncodedImage> {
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

  let { width, height } = img;
  if (width > maxDimension || height > maxDimension) {
    const scale = maxDimension / Math.max(width, height);
    width = Math.round(width * scale);
    height = Math.round(height * scale);
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  ctx.drawImage(img, 0, 0, width, height);

  const jpegDataUrl = canvas.toDataURL('image/jpeg', 0.85);
  const base64 = jpegDataUrl.split(',')[1] || '';
  return { base64, mimeType: 'image/jpeg' };
}

function normalizeSingleItem(raw: Record<string, unknown>): GeminiCoverResult | null {
  const artist = typeof raw.artist === 'string' ? raw.artist.trim() : '';
  const title = typeof raw.title === 'string' ? raw.title.trim() : '';
  if (!artist && !title) return null;

  const rawFormat = typeof raw.format === 'string' ? raw.format.toLowerCase() : '';
  const format: MediaFormat | undefined =
    rawFormat === 'vinyl' || rawFormat === 'cd' ? rawFormat : undefined;

  const yearNum =
    typeof raw.releaseYear === 'number' && raw.releaseYear > 1900 && raw.releaseYear <= 2100
      ? raw.releaseYear
      : typeof raw.releaseYear === 'string' && /^\d{4}$/.test(raw.releaseYear.trim())
        ? Number.parseInt(raw.releaseYear.trim(), 10)
        : undefined;

  const conf =
    raw.confidence === 'high' || raw.confidence === 'medium' || raw.confidence === 'low'
      ? raw.confidence
      : 'medium';

  return {
    artist,
    title,
    format,
    releaseYear: yearNum,
    label: typeof raw.label === 'string' ? raw.label.trim() || undefined : undefined,
    catalogNumber: typeof raw.catalogNumber === 'string' ? raw.catalogNumber.trim() || undefined : undefined,
    confidence: conf,
  };
}

/**
 * Parses Gemini JSON response supporting `{ items: [...] }`, raw arrays `[...]`,
 * or legacy single-object `{ artist, title, ... }` payloads.
 */
export function parseGeminiCoverPayload(rawText: string): GeminiCoverResult[] {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const parsed = JSON.parse(candidate) as unknown;

  let rawList: unknown[] = [];
  if (Array.isArray(parsed)) {
    rawList = parsed;
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.items)) {
      rawList = obj.items;
    } else {
      rawList = [obj];
    }
  }

  return rawList
    .map((entry) =>
      entry && typeof entry === 'object' ? normalizeSingleItem(entry as Record<string, unknown>) : null,
    )
    .filter((item): item is GeminiCoverResult => item !== null);
}

/**
 * Identifies ONE OR MULTIPLE physical Vinyl/CD releases visible in a single photo
 * (album covers, sleeves, spines, or center labels).
 * Accepts either a raw File or a pre-compressed EncodedImage for instant retries.
 */
export async function analyzeCoverWithGemini(input: File | EncodedImage): Promise<GeminiCoverResult[]> {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    throw new Error('Gemini API key is not configured.');
  }

  const modelId = getGeminiModelId();
  const { base64, mimeType } =
    'base64' in input ? input : await compressImageToBase64(input, 1280);

  const prompt = [
    'You are identifying physical music releases (Vinyl records or CDs) from a photo.',
    'The photo may contain ONE OR MULTIPLE album covers, sleeves, CD cases, spines, or vinyl center labels.',
    'Identify EVERY distinct, legible music release visible in the photo (ordered left-to-right, top-to-bottom).',
    'Return a single strict JSON object with this exact shape:',
    '{',
    '  "items": [',
    '    {',
    '      "artist": "string (primary artist or band name, use Various for compilations)",',
    '      "title": "string (exact album or single title without typos)",',
    '      "format": "vinyl" | "cd" | null,',
    '      "releaseYear": number | null,',
    '      "label": "string or null (record label visible on cover/label)",',
    '      "catalogNumber": "string or null (catalog code visible on spine/label, e.g. SHVL 804)",',
    '      "confidence": "high" | "medium" | "low"',
    '    }',
    '  ]',
    '}',
    'Return ONLY valid JSON without markdown explanation. Do not invent releases that are not visible.',
  ].join('\n');

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            { text: prompt },
            {
              inline_data: {
                mime_type: mimeType,
                data: base64,
              },
            },
          ],
        },
      ],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: 'application/json',
      },
    }),
  });

  if (!res.ok) {
    let errText = `Gemini API error (${res.status})`;
    try {
      const errJson = (await res.json()) as { error?: { message?: string } };
      if (errJson.error?.message) errText = errJson.error.message;
    } catch {
      // keep status text
    }
    throw new Error(errText);
  }

  const payload = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };

  const text = payload.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) {
    throw new Error('Gemini returned an empty response.');
  }

  const results = parseGeminiCoverPayload(text);
  if (results.length === 0) {
    throw new Error('No recognizable Vinyl or CD releases were detected in this photo.');
  }
  return results;
}

export function parseDurationToMs(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return value > 1000 ? Math.round(value) : Math.round(value * 1000);
  }
  if (typeof value !== 'string') return undefined;
  const cleaned = value.trim();
  const mmss = cleaned.match(/^(\d{1,2}):(\d{2})$/);
  if (mmss) {
    const mins = Number.parseInt(mmss[1], 10);
    const secs = Number.parseInt(mmss[2], 10);
    if (secs < 60) return (mins * 60 + secs) * 1000;
  }
  const hhmmss = cleaned.match(/^(\d{1,2}):(\d{2}):(\d{2})$/);
  if (hhmmss) {
    const hrs = Number.parseInt(hhmmss[1], 10);
    const mins = Number.parseInt(hhmmss[2], 10);
    const secs = Number.parseInt(hhmmss[3], 10);
    if (mins < 60 && secs < 60) return (hrs * 3600 + mins * 60 + secs) * 1000;
  }
  return undefined;
}

/**
 * Parses Gemini JSON response for tracklist photos (back cover, inner sleeve, or vinyl center label).
 */
export function parseGeminiTracklistPayload(rawText: string): TrackItem[] {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const parsed = JSON.parse(candidate) as unknown;

  let rawList: unknown[] = [];
  if (Array.isArray(parsed)) {
    rawList = parsed;
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.tracks)) rawList = obj.tracks;
    else if (Array.isArray(obj.tracklist)) rawList = obj.tracklist;
  }

  const tracks: TrackItem[] = [];
  for (let i = 0; i < rawList.length; i++) {
    const entry = rawList[i];
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const title = typeof obj.title === 'string' ? obj.title.trim() : '';
    if (!title) continue;

    const rawSideStr =
      typeof obj.sideLabel === 'string' && obj.sideLabel.trim()
        ? obj.sideLabel.trim()
        : typeof obj.side === 'string' && obj.side.trim()
          ? /^(?:side|lado|cara)\b/i.test(obj.side.trim())
            ? obj.side.trim()
            : `Side ${obj.side.trim()}`
          : undefined;

    const rawDisc =
      typeof obj.discNumber === 'number' && obj.discNumber >= 1
        ? Math.floor(obj.discNumber)
        : rawSideStr
          ? /\b(b|2|two|dos)\b/i.test(rawSideStr)
            ? 2
            : /\b(c|3|three|tres)\b/i.test(rawSideStr)
              ? 3
              : /\b(d|4|four|cuatro)\b/i.test(rawSideStr)
                ? 4
                : /\b(e|5)\b/i.test(rawSideStr)
                  ? 5
                  : /\b(f|6)\b/i.test(rawSideStr)
                    ? 6
                    : 1
          : 1;

    const rawTrackNum =
      typeof obj.trackNumber === 'number' && obj.trackNumber >= 1
        ? Math.floor(obj.trackNumber)
        : tracks.filter((t) => (t.discNumber ?? 1) === rawDisc).length + 1;

    tracks.push({
      discNumber: rawDisc,
      sideLabel: rawSideStr,
      trackNumber: rawTrackNum,
      title,
      durationMs: parseDurationToMs(obj.durationMs ?? obj.duration),
    });
  }

  return tracks.sort(
    (a, b) => (a.discNumber ?? 1) - (b.discNumber ?? 1) || a.trackNumber - b.trackNumber,
  );
}

/**
 * Extracts a record's tracklist from a photo of its back cover, inner sleeve, or vinyl center label
 * using Gemini Vision (BYOK).
 * Accepts either a raw File or a pre-compressed EncodedImage for instant retries.
 */
export async function analyzeTracklistWithGemini(
  input: File | EncodedImage,
  context?: { artist?: string; title?: string },
): Promise<TrackItem[]> {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    throw new Error('Gemini API key is not configured.');
  }

  const modelId = getGeminiModelId();
  const { base64, mimeType } =
    'base64' in input ? input : await compressImageToBase64(input, 1400);

  const albumHint =
    context?.artist || context?.title
      ? `Album context: ${[context.artist, context.title].filter(Boolean).join(' - ')}.`
      : '';

  const prompt = [
    'You are extracting the complete song tracklist from a photo of a Vinyl record or CD (back cover, inner sleeve, booklet, or vinyl center label).',
    albumHint,
    'Read EVERY visible track title in exact order.',
    'If tracks are grouped by Side A / Side B (Lado A / Lado B) or multi-disc Side 1 / Side 2 / Side 3 / Side 4, set discNumber accordingly (1, 2, 3, 4...) AND set sideLabel to match how it is printed (e.g. "Side A", "Side B", "Side 1", "Side 2", "Side 3", "Side 4", or null for a single CD).',
    'Return a single strict JSON object with this exact shape:',
    '{',
    '  "tracks": [',
    '    {',
    '      "discNumber": 1,',
    '      "sideLabel": "Side A" or "Side 1" or null,',
    '      "trackNumber": 1,',
    '      "title": "Exact Song Title",',
    '      "duration": "3:45" or null',
    '    }',
    '  ]',
    '}',
    'Return ONLY valid JSON without markdown explanation. Do not invent tracks that are not visible in the photo.',
  ]
    .filter(Boolean)
    .join('\n');

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            { text: prompt },
            {
              inline_data: {
                mime_type: mimeType,
                data: base64,
              },
            },
          ],
        },
      ],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: 'application/json',
      },
    }),
  });

  if (!res.ok) {
    let errText = `Gemini API error (${res.status})`;
    try {
      const errJson = (await res.json()) as { error?: { message?: string } };
      if (errJson.error?.message) errText = errJson.error.message;
    } catch {
      // keep status text
    }
    throw new Error(errText);
  }

  const payload = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };

  const text = payload.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) {
    throw new Error('Gemini returned an empty response.');
  }

  const tracks = parseGeminiTracklistPayload(text);
  if (tracks.length === 0) {
    throw new Error('No readable track titles were detected in this photo.');
  }
  return tracks;
}

export async function testGeminiConnection(apiKey: string, modelId: string): Promise<void> {
  const cleanModel = normalizeGeminiModelId(modelId);
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cleanModel)}:generateContent?key=${encodeURIComponent(apiKey.trim())}`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: 'Reply with OK' }] }],
      generationConfig: { maxOutputTokens: 8 },
    }),
  });
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try {
      const err = (await res.json()) as { error?: { message?: string } };
      if (err.error?.message) msg = err.error.message;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }
}
