# Implementation Plan: Hard Music Collection (v1.1)

- **Reference Specification:** [PRD.md](./PRD.md) (v1.1)
- **Verified Local Environment:** Node.js `v24.14.1`, npm `11.11.0`, Git `2.53.0`
- **Target Hosting:** GitHub Pages (static HTTPS deployment via GitHub Actions)
- **Target Client:** Android Chrome PWA (mobile-first, offline-first, dark mode default)

---

## 1. Technical Stack & Key Decisions

| Concern | Technology / Library | Why |
| :--- | :--- | :--- |
| **Build & UI** | Vite + React + TypeScript | Fast static production builds, strict type safety, zero runtime server dependency. |
| **Styling** | Tailwind CSS + `lucide-react` | Mobile-first responsive utilities, crisp icons, high-contrast dark theme for dimly lit record stores. |
| **Navigation** | State-driven bottom tabs (no server-side routes) | Avoids GitHub Pages `404` refresh issues completely and simplifies mobile back/tab ergonomics. |
| **PWA & Offline** | `vite-plugin-pwa` (Workbox) | Auto-generates `manifest.webmanifest` and precaching Service Worker for Airplane Mode operation. |
| **Local Storage** | `dexie` + `dexie-react-hooks` (`IndexedDB`) | Indexed queries for instant offline duplicate checks, handles thousands of records safely. |
| **Barcode Scanner** | Native `BarcodeDetector` API + `@zxing/browser` fallback | Uses hardware-accelerated detection on Android Chrome when available, with reliable JS fallback. |
| **AI Cover Scan** | Direct `fetch` to Gemini REST API (BYOK) | Zero backend; client-side image compression + configurable model ID in Settings to stay resilient to model updates. |
| **Metadata (v1)** | MusicBrainz API + Cover Art Archive + Discogs External Deep-Links | $0 cost, zero API setup for barcode metadata and instant Discogs price lookup in browser. |
| **Cloud Sync** | Google Identity Services (GIS OAuth 2.0) + Google Drive API v3 (`drive.file`) | $0 personal cloud backup in the user's own Google Drive (`hard-music-collection.json`), offline-first merge. |
| **Testing** | `vitest` + `@testing-library/react` + `fake-indexeddb` | Verifies duplicate engine, normalization, Drive LWW merge/tombstones, and JSON/CSV export/import. |

---

## 2. Project Structure

```text
hard-music-collection/
├── .github/
│   └── workflows/
│       └── deploy.yml              # Build & deploy to GitHub Pages on push to main
├── public/
│   ├── icons/                      # PWA PNG/SVG icons (192x192, 512x512, maskable)
│   └── favicon.svg
├── src/
│   ├── main.tsx
│   ├── App.tsx
│   ├── index.css
│   ├── types/
│   │   └── collection.ts           # CollectionItem, DriveSyncEnvelope, DuplicateMatch, Settings
│   ├── db/
│   │   ├── database.ts             # Dexie schema (IndexedDB v1)
│   │   └── repository.ts           # CRUD, soft-delete, active queries, collection stats
│   ├── services/
│   │   ├── normalize.ts            # Text, diacritics, barcode (UPC/EAN), catalog # normalizers
│   │   ├── duplicateDetector.ts    # 3-tier duplicate matching (barcode -> catalog # -> artist+title)
│   │   ├── musicBrainz.ts          # Free barcode lookup + Cover Art Archive thumbnail
│   │   ├── discogsLink.ts          # External Discogs search URL generator
│   │   ├── geminiVision.ts         # Canvas image resize + Gemini Vision JSON extraction
│   │   ├── googleDriveSync.ts      # GIS OAuth 2.0 + Drive API v3 + LWW merge engine
│   │   └── backupExport.ts         # JSON & CSV (UTF-8 BOM) export/import
│   ├── i18n/
│   │   ├── index.tsx               # I18nProvider, useI18n hook, localStorage persistence
│   │   ├── en.json                 # English UI strings
│   │   └── es.json                 # Spanish UI strings
│   ├── components/
│   │   ├── layout/                 # AppShell, Header (sync status + EN/ES), BottomNav
│   │   ├── duplicate/              # DuplicateAlertBanner (Green / Amber / Red)
│   │   ├── scanner/                # BarcodeScanner, CoverAIScanner, ScanResultCard
│   │   ├── collection/             # CollectionList, CollectionCard, ItemDetailModal, ItemForm
│   │   └── settings/               # DriveSyncCard, GeminiSettingsCard, BackupCard, StatsCard
│   └── pages/
│       ├── CollectionPage.tsx
│       ├── ScanPage.tsx
│       ├── AddPage.tsx
│       └── SettingsPage.tsx
├── tests/
│   ├── normalize.test.ts
│   ├── duplicateDetector.test.ts
│   ├── driveMerge.test.ts
│   └── backupExport.test.ts
├── PRD.md
├── IMPLEMENTATION_PLAN.md
└── SETUP_GUIDE.md                  # Step-by-step setup: GitHub Pages, Google OAuth, Gemini API key
```

---

## 3. Phased Implementation Plan

### Phase 1: Scaffolding, PWA Configuration & Bilingual Foundation
1. Initialize Vite + React + TypeScript project in `C:\github\hard-music-collection` (preserving existing `PRD.md` and `IMPLEMENTATION_PLAN.md`).
2. Configure Tailwind CSS (dark-first mobile color palette) and `lucide-react`.
3. Configure `vite.config.ts` with `base: './'` (or configurable `VITE_BASE_PATH` defaulting to `/hard-music-collection/` for GitHub Pages) and `vite-plugin-pwa`:
   - `display: "standalone"`, `orientation: "portrait"`, dark theme color.
   - Generate clean vinyl/CD SVG & PNG icons (`192x192`, `512x512`, maskable).
   - Workbox precaching of app shell for full offline boot.
4. Implement `src/i18n/` (`en.json`, `es.json`, `I18nProvider`) with auto-detection of browser language and persistent `EN | ES` toggle.
5. Build `AppShell` with sticky compact header (app title, Drive sync status pill, `EN/ES` toggle) and thumb-friendly 4-tab bottom navigation (**Collection**, **Scan**, **Add**, **Settings**).

### Phase 2: Local Database (`IndexedDB`) & Duplicate Detection Engine
1. Define TypeScript interfaces in `src/types/collection.ts` matching PRD v1.1 (`CollectionItem` with `deletedAt` tombstone, `DriveSyncEnvelope`, `DuplicateMatch`, `SyncStatus`).
2. Implement Dexie database (`src/db/database.ts`) with indexes on `barcode`, `normalizedCatalogNumber`, `normalizedArtist`, `format`, `createdAt`, `deletedAt`.
3. Implement `src/db/repository.ts`:
   - Create, update, soft-delete (`deletedAt = now`, `updatedAt = now`), list active items, list all items including tombstones (for Drive sync), and compute summary metrics (total, vinyls, CDs, total spent).
   - Persist local metadata flags (`hasPendingSync`, `lastSyncedAt`, `lastManualBackupAt`).
4. Implement `src/services/normalize.ts`:
   - `normalizeText`: lowercase, NFD diacritics removal, strip punctuation, collapse whitespace, strip leading `"the "`.
   - `normalizeBarcode`: digits only + helper returning equivalent UPC-A (12-digit) / EAN-13 (leading `0` + 12-digit) variants.
   - `normalizeCatalogNumber`: uppercase alphanumeric only.
5. Implement `src/services/duplicateDetector.ts`:
   - Priority 1: Exact barcode match (including UPC-A ↔ EAN-13 equivalence) → `exact_barcode`.
   - Priority 2: Exact catalog number match → `exact_catalog`.
   - Priority 3: Exact or high-similarity normalized Artist + Title match (Jaccard / substring token check) → `artist_title_match`.
   - Returns matched existing items (active only, excluding soft-deleted) so UI can clearly display owned format(s), condition, and notes.
6. Write unit tests (`tests/normalize.test.ts`, `tests/duplicateDetector.test.ts`).

### Phase 3: Collection Browser, Item Detail & Quick Manual Entry
1. Build `src/services/discogsLink.ts` to construct clean external Discogs search URLs (`https://www.discogs.com/search/?q=...&type=release`) from barcode or `artist + title + catalogNumber`.
2. Build `DuplicateAlertBanner`:
   - **Green:** Not in collection.
   - **Amber:** Possible match or owned in a different format (e.g., *"You own this on CD — VG+"*).
   - **Red:** Exact duplicate in the same format (with option to *"Add Another Copy"* intentionally).
3. Build `ItemForm` (reused by both `AddPage`, `ScanResultCard`, and Edit modal):
   - Required fields: Artist, Album Title, Format (`Vinyl` / `CD` pill toggle).
   - Expandable / clean optional section: Sub-format, Release Year, Label, Catalog #, Barcode, Media/Sleeve Goldmine Condition pills (`M`–`P`), Purchase Price, Estimated Value, Store Name, Treasure toggle, Notes.
4. Build `AddPage` with live debounced duplicate detection as the user types + 1-tap **"Search on Discogs"** button.
5. Build `CollectionPage` (stats summary, live search bar, format filter chips, sort dropdown, collection item cards, empty states) and `ItemDetailModal` (view, edit, Discogs link, soft-delete with confirmation).

### Phase 4: Camera Scanning (Barcode + AI Cover/Label) & MusicBrainz Lookup
1. Build `BarcodeScanner` component:
   - Requests rear camera (`facingMode: { ideal: "environment" }`).
   - Uses native `BarcodeDetector` when supported by browser, falling back seamlessly to `@zxing/browser` (`BrowserMultiFormatReader`).
   - Includes viewfinder frame overlay, flashlight/torch toggle (checks `track.getCapabilities().torch`), optional haptic feedback (`navigator.vibrate(80)`), and clear error/recovery UI if camera access is denied.
2. Implement `src/services/musicBrainz.ts`:
   - Queries `https://musicbrainz.org/ws/2/release/?query=barcode:<digits>&fmt=json&limit=3` with short timeout (5s).
   - Optionally resolves front cover thumbnail URL from `https://coverartarchive.org/release/<mbid>/front-250`.
   - Handles offline state, rate limits, or browser CORS failures gracefully without interrupting the scan flow.
3. Implement `src/services/geminiVision.ts`:
   - Client-side `<canvas>` image compression/resize (max 1024px longest edge, JPEG quality 0.8) to keep uploads fast on mobile data.
   - Calls Gemini `generateContent` REST endpoint using the user's locally stored API key and configurable model name (defaulting to a current Flash vision model, editable in Settings).
   - Prompts for strict JSON response (`artist`, `title`, `format`, `releaseYear`, `label`, `catalogNumber`, `confidence`) with robust JSON parsing and clear error reporting (offline, invalid key, quota exceeded).
4. Build `CoverAIScanner` component:
   - Mobile-friendly capture input (`<input type="file" accept="image/*" capture="environment">`) + live camera capture option, preview thumbnail, loading state, and clear guidance when API key is missing or device is offline.
5. Build `ScanPage` & `ScanResultCard`:
   - Segmented switch at top: **Barcode** | **Cover / Label (AI)**.
   - Displays `DuplicateAlertBanner`, pre-filled editable `ItemForm`, 1-tap **"Search on Discogs"**, and clear primary/secondary actions (**Add to Collection** / **Discard & Scan Next**).

### Phase 5: Google Drive Cloud Sync & Manual Backup/Restore
1. Implement `src/services/googleDriveSync.ts`:
   - Dynamically loads Google Identity Services script (`https://accounts.google.com/gsi/client`) when online.
   - Initializes OAuth 2.0 Token Client using configured Google OAuth Web Client ID (from `VITE_GOOGLE_CLIENT_ID` env var or overridden in Settings) with strict scope `https://www.googleapis.com/auth/drive.file`.
   - Drive API v3 operations:
     - Locate `hard-music-collection.json` (`files.list` filtered by `name='hard-music-collection.json' and trashed=false`).
     - Download existing JSON (`files.get?alt=media`).
     - Create file on first sync (multipart upload) or update existing file (`PATCH /upload/drive/v3/files/{fileId}?uploadType=media`).
   - Implement pure, unit-testable `mergeCollections(localItems, remoteItems)`:
     - Merges by `id`.
     - Keeps record with newer `updatedAt` timestamp (handles both edits and `deletedAt` tombstones cleanly).
     - Returns merged list + booleans indicating whether local DB or remote Drive file needs updating.
   - Sync orchestration:
     - Auto-sync on app boot if online and access token is valid; otherwise marks status as `Reconnect Needed` (1-tap button in header/Settings).
     - Debounced push (e.g., 2 seconds) after local add/edit/delete when online and authorized; queues silently as `Pending Sync` when offline.
2. Implement `src/services/backupExport.ts`:
   - Export active collection (and full JSON envelope) to `.json`.
   - Export active collection to `.csv` (RFC 4180 escaping + UTF-8 BOM for Excel).
   - Import `.json` and `.csv` with validation and user-selectable **Merge** (default) vs **Replace All** modes.
3. Write unit tests (`tests/driveMerge.test.ts`, `tests/backupExport.test.ts`).

### Phase 6: Settings UI, Deployment Pipeline & Setup Documentation
1. Build `SettingsPage`:
   - **Language:** `EN / ES` selector.
   - **Google Drive Sync:** Client ID config, Connect / Sync Now / Disconnect actions, sync status & last sync timestamp, clear explanation of `drive.file` privacy scope.
   - **AI Cover Scanner (Gemini):** API key input (masked), editable Model ID field, "Test Connection" button, "Clear Key" button.
   - **Backup & Restore:** Export JSON, Export CSV, Import file picker (Merge / Replace modal), last manual backup timestamp.
   - **Collection Stats & Danger Zone:** Item counts, total spent, optional "Clear Local Data" (with confirmation).
2. Add `.github/workflows/deploy.yml` using official GitHub Actions (`actions/checkout`, `actions/setup-node`, `actions/upload-pages-artifact`, `actions/deploy-pages`) so pushes to `main` deploy automatically to GitHub Pages.
3. Create `SETUP_GUIDE.md` with step-by-step instructions for:
   - Connecting the repo to GitHub and enabling GitHub Pages (`Source: GitHub Actions`).
   - Creating the free Google Cloud OAuth Web Client ID (Drive API + Testing mode + Test User + Authorized JS Origins for `https://<username>.github.io` and `http://localhost:5173`).
   - Creating a free Google AI Studio (Gemini) API key.
   - Installing the PWA on Android Chrome.

### Phase 7: Verification & Testing
1. **Automated checks (run locally):**
   - `npm run test` — all Vitest unit tests pass (normalization, duplicate engine, Drive LWW merge + tombstones, JSON/CSV import/export).
   - `npm run build` — zero TypeScript errors, clean Vite bundle, generated `manifest.webmanifest` and Workbox Service Worker.
   - Local preview smoke test (`npm run preview`) verifying rendered DOM, console errors, and PWA assets.
2. **Real-Device Android Verification Checklist (post-deploy to GitHub Pages HTTPS):**
   - Install PWA via Chrome "Add to Home Screen" and confirm standalone launch.
   - Scan a real CD & modern Vinyl barcode and verify duplicate banner + Discogs link.
   - Photograph a vintage vinyl cover via Gemini AI scan and verify field extraction + duplicate check.
   - Enable Airplane Mode: verify browsing, searching, manual add, and `Pending Sync` badge work offline.
   - Re-enable network: tap Google Drive sync and confirm `hard-music-collection.json` appears in Google Drive and merges cleanly across phone + PC browser.
   - Toggle `EN / ES` and confirm all UI strings switch cleanly and persist across reload.

---

## 4. Technical Risks & Mitigations

| Risk | Mitigation |
| :--- | :--- |
| **MusicBrainz browser CORS / `User-Agent` restriction** | Test live during Phase 4; enforce 5s timeout and graceful degradation to manual/AI entry + Discogs link so scanning is never blocked. |
| **Gemini model deprecation or free-tier quota change** | Make the Gemini model ID configurable in Settings (not locked to a hardcoded constant) and surface exact API status/errors to the user. |
| **Google OAuth ~1h access token expiry in static PWA** | Never block offline writes; show a single-tap **"Reconnect Drive"** pill in the header when a sync is pending and token has expired. |
| **GitHub Pages subpath 404s on reload** | Use tab-state navigation instead of browser history paths, and configure relative asset paths in Vite + PWA manifest. |
| **Camera barcode detection variance on Android** | Implement dual engine: native `BarcodeDetector` first, automatic fallback to `@zxing/browser`, plus torch toggle for low-light thrift stores. |
