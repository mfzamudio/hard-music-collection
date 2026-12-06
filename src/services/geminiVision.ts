import type { MediaFormat } from '../types/collection';

const GEMINI_KEY_STORAGE = 'hmc_gemini_api_key';
const GEMINI_MODEL_STORAGE = 'hmc_gemini_model_id';

export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';

export interface GeminiCoverResult {
  artist: string;
  title: string;
  format?: MediaFormat;
  releaseYear?: number;
  label?: string;
  catalogNumber?: string;
  confidence?: 'high' | 'medium' | 'low';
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
 * Compresses and resizes an image File client-side to max 1024px JPEG
 * to minimize mobile upload size and latency.
 */
export async function compressImageToBase64(file: File, maxDimension = 1024): Promise<{ base64: string; mimeType: string }> {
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

  const jpegDataUrl = canvas.toDataURL('image/jpeg', 0.82);
  const base64 = jpegDataUrl.split(',')[1] || '';
  return { base64, mimeType: 'image/jpeg' };
}

function extractJsonBlock(raw: string): Record<string, unknown> {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  return JSON.parse(candidate) as Record<string, unknown>;
}

export async function analyzeCoverWithGemini(file: File): Promise<GeminiCoverResult> {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    throw new Error('Gemini API key is not configured.');
  }

  const modelId = getGeminiModelId();
  const { base64, mimeType } = await compressImageToBase64(file);

  const prompt = [
    'You are identifying a physical music release (Vinyl record or CD) from a photo of its album cover, sleeve, spine, or center label.',
    'Extract the release metadata as a single strict JSON object with these keys:',
    '{',
    '  "artist": "string (primary artist or band name, empty string if unknown)",',
    '  "title": "string (album or single title, empty string if unknown)",',
    '  "format": "vinyl" | "cd" | null,',
    '  "releaseYear": number | null,',
    '  "label": "string or null (record label visible on cover/label)",',
    '  "catalogNumber": "string or null (catalog code visible on spine/label, e.g. SHVL 804)",',
    '  "confidence": "high" | "medium" | "low"',
    '}',
    'Return ONLY valid JSON without markdown explanation.',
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

  const parsed = extractJsonBlock(text);
  const rawFormat = typeof parsed.format === 'string' ? parsed.format.toLowerCase() : '';
  const format: MediaFormat | undefined =
    rawFormat === 'vinyl' || rawFormat === 'cd' ? rawFormat : undefined;

  const yearNum =
    typeof parsed.releaseYear === 'number' && parsed.releaseYear > 1900 && parsed.releaseYear <= 2100
      ? parsed.releaseYear
      : undefined;

  const conf =
    parsed.confidence === 'high' || parsed.confidence === 'medium' || parsed.confidence === 'low'
      ? parsed.confidence
      : 'medium';

  return {
    artist: typeof parsed.artist === 'string' ? parsed.artist.trim() : '',
    title: typeof parsed.title === 'string' ? parsed.title.trim() : '',
    format,
    releaseYear: yearNum,
    label: typeof parsed.label === 'string' ? parsed.label.trim() || undefined : undefined,
    catalogNumber: typeof parsed.catalogNumber === 'string' ? parsed.catalogNumber.trim() || undefined : undefined,
    confidence: conf,
  };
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
