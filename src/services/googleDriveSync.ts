import type { CollectionItem, DriveSyncEnvelope } from '../types/collection';
import {
  listAllItemsWithTombstones,
  markPendingSync,
  replaceAllItems,
  setLastSyncedAt,
} from '../db/repository';

const DRIVE_CLIENT_ID_KEY = 'hmc_google_client_id';
const DRIVE_CONNECTED_FLAG = 'hmc_google_drive_connected';
const DRIVE_FILE_ID_KEY = 'hmc_google_drive_file_id';
const DRIVE_FILE_NAME = 'hard-music-collection.json';
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';

interface GisTokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

interface GisTokenClient {
  requestAccessToken: (overrideConfig?: { prompt?: '' | 'consent' | 'select_account' }) => void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            callback: (resp: GisTokenResponse) => void;
            error_callback?: (err: { type?: string; message?: string }) => void;
          }) => GisTokenClient;
          revoke?: (token: string, done?: () => void) => void;
        };
      };
    };
  }
}

let activeAccessToken: string | null = null;
let tokenExpiresAt = 0;
let gisScriptPromise: Promise<void> | null = null;

export function sanitizeGoogleClientId(raw: string): string {
  return raw
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\s+/g, '')
    .replace(/\/+$/, '');
}

export function getGoogleClientId(): string {
  try {
    const saved = localStorage.getItem(DRIVE_CLIENT_ID_KEY);
    if (saved) return sanitizeGoogleClientId(saved);
  } catch {
    // ignore
  }
  const envVal = (import.meta.env?.VITE_GOOGLE_CLIENT_ID as string | undefined) || '';
  return sanitizeGoogleClientId(envVal);
}

export function setGoogleClientId(clientId: string): void {
  try {
    const cleaned = sanitizeGoogleClientId(clientId);
    if (!cleaned) {
      localStorage.removeItem(DRIVE_CLIENT_ID_KEY);
    } else {
      localStorage.setItem(DRIVE_CLIENT_ID_KEY, cleaned);
    }
  } catch {
    // ignore
  }
}

export function isDriveLinked(): boolean {
  try {
    return localStorage.getItem(DRIVE_CONNECTED_FLAG) === '1';
  } catch {
    return false;
  }
}

export function hasActiveDriveToken(): boolean {
  return Boolean(activeAccessToken && Date.now() < tokenExpiresAt - 30_000);
}

export function disconnectGoogleDrive(): void {
  const tokenToRevoke = activeAccessToken;
  activeAccessToken = null;
  tokenExpiresAt = 0;
  try {
    localStorage.removeItem(DRIVE_CONNECTED_FLAG);
    localStorage.removeItem(DRIVE_FILE_ID_KEY);
  } catch {
    // ignore
  }
  if (tokenToRevoke && window.google?.accounts?.oauth2?.revoke) {
    try {
      window.google.accounts.oauth2.revoke(tokenToRevoke);
    } catch {
      // ignore revoke errors
    }
  }
}

/**
 * Pure deterministic Last-Write-Wins (LWW) merge engine.
 * Combines local and remote records by `id`, selecting the newer `updatedAt` ISO timestamp.
 * Soft-deleted tombstones (`deletedAt`) win whenever their `updatedAt` is newer,
 * ensuring deletions propagate across devices instead of reappearing.
 */
export interface MergeResult {
  merged: CollectionItem[];
  localChanged: boolean;
  remoteChanged: boolean;
}

export function mergeCollections(
  localItems: CollectionItem[],
  remoteItems: CollectionItem[],
): MergeResult {
  const localMap = new Map<string, CollectionItem>();
  const remoteMap = new Map<string, CollectionItem>();

  for (const item of localItems) localMap.set(item.id, item);
  for (const item of remoteItems) remoteMap.set(item.id, item);

  const allIds = new Set<string>([...localMap.keys(), ...remoteMap.keys()]);
  const merged: CollectionItem[] = [];
  let localChanged = false;
  let remoteChanged = false;

  for (const id of allIds) {
    const local = localMap.get(id);
    const remote = remoteMap.get(id);

    if (local && !remote) {
      merged.push(local);
      remoteChanged = true;
    } else if (!local && remote) {
      merged.push(remote);
      localChanged = true;
    } else if (local && remote) {
      if (local.updatedAt === remote.updatedAt) {
        // Tie-breaker: prefer tombstone if one is deleted, else keep local
        if (remote.deletedAt && !local.deletedAt) {
          merged.push(remote);
          localChanged = true;
        } else {
          merged.push(local);
          if (local.deletedAt && !remote.deletedAt) {
            remoteChanged = true;
          }
        }
      } else if (local.updatedAt > remote.updatedAt) {
        merged.push(local);
        remoteChanged = true;
      } else {
        merged.push(remote);
        localChanged = true;
      }
    }
  }

  merged.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return { merged, localChanged, remoteChanged };
}

function loadGisScript(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Window unavailable'));
  }
  if (window.google?.accounts?.oauth2?.initTokenClient) {
    return Promise.resolve();
  }
  if (gisScriptPromise) return gisScriptPromise;

  gisScriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector(`script[src="${GIS_SCRIPT_URL}"]`);
    if (existing) {
      existing.addEventListener('load', () => resolve());
      existing.addEventListener('error', () => reject(new Error('Failed to load Google Identity Services')));
      return;
    }

    const script = document.createElement('script');
    script.src = GIS_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gisScriptPromise = null;
      reject(new Error('Failed to load Google Identity Services script. Check your internet connection.'));
    };
    document.head.appendChild(script);
  });

  return gisScriptPromise;
}

export async function requestGoogleAccessToken(interactive = true): Promise<string> {
  if (hasActiveDriveToken() && activeAccessToken) {
    return activeAccessToken;
  }

  const clientId = getGoogleClientId();
  if (!clientId) {
    throw new Error('Google OAuth Web Client ID is not configured.');
  }

  await loadGisScript();

  const oauth2 = window.google?.accounts?.oauth2;
  if (!oauth2) {
    throw new Error('Google Identity Services OAuth2 module is unavailable.');
  }

  return new Promise<string>((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: clientId,
      scope: DRIVE_SCOPE,
      callback: (resp) => {
        if (resp.error || !resp.access_token) {
          reject(new Error(resp.error_description || resp.error || 'Google authorization failed.'));
          return;
        }
        activeAccessToken = resp.access_token;
        const expiresSec = resp.expires_in ?? 3500;
        tokenExpiresAt = Date.now() + expiresSec * 1000;
        try {
          localStorage.setItem(DRIVE_CONNECTED_FLAG, '1');
        } catch {
          // ignore
        }
        resolve(resp.access_token);
      },
      error_callback: (err) => {
        reject(new Error(err.message || err.type || 'Google sign-in popup was closed or blocked.'));
      },
    });

    client.requestAccessToken({ prompt: interactive ? '' : '' });
  });
}

async function findDriveFileId(token: string): Promise<string | null> {
  try {
    const cached = localStorage.getItem(DRIVE_FILE_ID_KEY);
    if (cached) {
      const check = await fetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(cached)}?fields=id,trashed`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      if (check.ok) {
        const meta = (await check.json()) as { id?: string; trashed?: boolean };
        if (meta.id && !meta.trashed) return meta.id;
      }
    }
  } catch {
    // Fall back to search
  }

  const query = encodeURIComponent(`name='${DRIVE_FILE_NAME}' and trashed=false`);
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${query}&spaces=drive&fields=files(id,name,modifiedTime)&pageSize=1`,
    { headers: { Authorization: `Bearer ${token}` } },
  );

  if (res.status === 401) {
    activeAccessToken = null;
    tokenExpiresAt = 0;
    throw new Error('TOKEN_EXPIRED');
  }

  if (!res.ok) {
    throw new Error(`Google Drive search failed (HTTP ${res.status})`);
  }

  const data = (await res.json()) as { files?: Array<{ id: string }> };
  const fileId = data.files?.[0]?.id ?? null;
  if (fileId) {
    try {
      localStorage.setItem(DRIVE_FILE_ID_KEY, fileId);
    } catch {
      // ignore
    }
  }
  return fileId;
}

async function downloadDriveEnvelope(token: string, fileId: string): Promise<DriveSyncEnvelope | null> {
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
    { headers: { Authorization: `Bearer ${token}` } },
  );

  if (res.status === 401) {
    activeAccessToken = null;
    tokenExpiresAt = 0;
    throw new Error('TOKEN_EXPIRED');
  }
  if (!res.ok) {
    throw new Error(`Google Drive download failed (HTTP ${res.status})`);
  }

  const text = await res.text();
  if (!text.trim()) return null;
  const parsed = JSON.parse(text) as Partial<DriveSyncEnvelope>;
  if (!Array.isArray(parsed.items)) return null;
  return {
    schemaVersion: parsed.schemaVersion ?? 1,
    lastSyncedAt: parsed.lastSyncedAt ?? new Date().toISOString(),
    items: parsed.items,
  };
}

async function createDriveEnvelope(token: string, envelope: DriveSyncEnvelope): Promise<string> {
  const boundary = 'hmc_drive_boundary_v1';
  const metadata = JSON.stringify({
    name: DRIVE_FILE_NAME,
    mimeType: 'application/json',
  });
  const body =
    `--${boundary}\r\n` +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    `${metadata}\r\n` +
    `--${boundary}\r\n` +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    `${JSON.stringify(envelope, null, 2)}\r\n` +
    `--${boundary}--`;

  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    },
  );

  if (!res.ok) {
    throw new Error(`Google Drive file create failed (HTTP ${res.status})`);
  }
  const data = (await res.json()) as { id: string };
  try {
    localStorage.setItem(DRIVE_FILE_ID_KEY, data.id);
  } catch {
    // ignore
  }
  return data.id;
}

async function updateDriveEnvelope(token: string, fileId: string, envelope: DriveSyncEnvelope): Promise<void> {
  const res = await fetch(
    `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(fileId)}?uploadType=media`,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json; charset=UTF-8',
      },
      body: JSON.stringify(envelope, null, 2),
    },
  );

  if (res.status === 401) {
    activeAccessToken = null;
    tokenExpiresAt = 0;
    throw new Error('TOKEN_EXPIRED');
  }
  if (!res.ok) {
    throw new Error(`Google Drive upload failed (HTTP ${res.status})`);
  }
}

export interface SyncOutcome {
  syncedAt: string;
  totalItems: number;
  pulledChanges: boolean;
  pushedChanges: boolean;
}

/**
 * Full bi-directional offline-first sync with Google Drive.
 * Requires an active token (pass interactive=true on user tap to open OAuth consent/reconnect).
 */
export async function syncWithGoogleDrive(interactive = false): Promise<SyncOutcome> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('OFFLINE');
  }

  let token = activeAccessToken;
  if (!hasActiveDriveToken()) {
    if (!interactive) {
      throw new Error('TOKEN_EXPIRED');
    }
    token = await requestGoogleAccessToken(true);
  }

  if (!token) throw new Error('TOKEN_EXPIRED');

  const localItems = await listAllItemsWithTombstones();
  const fileId = await findDriveFileId(token);
  const now = new Date().toISOString();

  if (!fileId) {
    const envelope: DriveSyncEnvelope = {
      schemaVersion: 1,
      lastSyncedAt: now,
      items: localItems,
    };
    await createDriveEnvelope(token, envelope);
    markPendingSync(false);
    setLastSyncedAt(now);
    return {
      syncedAt: now,
      totalItems: localItems.filter((i) => !i.deletedAt).length,
      pulledChanges: false,
      pushedChanges: true,
    };
  }

  const remoteEnvelope = await downloadDriveEnvelope(token, fileId);
  const remoteItems = remoteEnvelope?.items ?? [];
  const { merged, localChanged, remoteChanged } = mergeCollections(localItems, remoteItems);

  if (localChanged) {
    await replaceAllItems(merged);
  }

  if (remoteChanged || !remoteEnvelope) {
    const updatedEnvelope: DriveSyncEnvelope = {
      schemaVersion: 1,
      lastSyncedAt: now,
      items: merged,
    };
    await updateDriveEnvelope(token, fileId, updatedEnvelope);
  }

  markPendingSync(false);
  setLastSyncedAt(now);

  return {
    syncedAt: now,
    totalItems: merged.filter((i) => !i.deletedAt).length,
    pulledChanges: localChanged,
    pushedChanges: remoteChanged,
  };
}
