# Product Requirements Document (PRD): Hard Music Collection

- **Document Version:** 2.3 (Production v2.3.0 — In-App Trilingual Help & FAQ, Multi-Currency, Playable-Grade Discogs Valuation, Interactive Filtered Inventory KPIs & EN/ES/FR)
- **Status:** Implemented & Live on GitHub Pages
- **Target Platform:** Android Mobile (Installable PWA hosted on GitHub Pages)
- **Operating Cost Target:** $0 / month (100% static hosting + local `IndexedDB` + Google Drive sync + free-tier / BYOK APIs)
- **App UI Languages:** English (`EN`), Spanish (`ES`), and French (`FR`) with runtime switcher
- **Documentation & Codebase Language:** English

---

## 1. Problem Statement & Vision

### Problem
When crate-digging at thrift stores, flea markets, and secondhand record shops for vintage Vinyl records and CDs, it is easy to lose track of what is already owned—leading to accidental duplicate purchases. In addition, some secondhand finds are rare pressings or undervalued collectibles ("treasures"), so having a fast way to verify market value on Discogs while standing in the store is essential.

### Vision
**Hard Music Collection** is a fast, mobile-first Progressive Web App (PWA) designed for one-handed use inside thrift stores and vinyl shops. Hosted for free on GitHub Pages and installable on Android like a native app, it lets the user scan a barcode (or photograph the cover/label of vintage records without barcodes), immediately warns if the item is already in the collection, provides a quick link to check Discogs market value, and makes adding or discarding an item a one-tap decision—even offline.

---

## 2. Goals & Non-Goals (v1 Scope)

### Goals (v1)
1. **Prevent duplicate purchases** via fast camera scanning and instant local duplicate detection (exact barcode/catalog # match + fuzzy Artist/Title match across formats).
2. **Handle both modern and vintage media**:
   - Barcode scanning (`UPC`/`EAN`) for CDs and post-~1980 vinyls.
   - AI-powered cover/label camera recognition (Bring-Your-Own-Key Gemini API) for vintage thrift-store vinyls without barcodes.
   - Manual quick-entry fallback when offline or when no API key is configured.
3. **Run like a native Android app** via PWA (`Add to Home Screen`, fullscreen/standalone mode, offline capability, responsive mobile-first UI).
4. **Zero-cost, zero-backend operation with automatic cloud backup:** Hosted on GitHub Pages with offline-first local storage (`IndexedDB`), synchronized to a single JSON file in the user's own **Google Drive** (plus manual JSON/CSV export and import).
5. **Quick Discogs price verification** via 1-tap external Discogs search links (no API setup required in v1).
6. **Bilingual interface** with an instant `EN / ES` language switch.

### Non-Goals (Explicitly Out of Scope for v1)
- **Direct Discogs API integration** (automated in-app marketplace pricing, `have/want` stats, Discogs account sync) — *deferred to v2*.
- **Managed cloud database / custom backend servers** (e.g., Supabase, Firebase, dedicated API server) — *single-user cloud backup is handled via Google Drive API v3 directly from the client*.
- **Multi-user accounts / shared collections**.
- **Native Play Store APK/AAB packaging** (PWA covers Android installation in v1).
- **Wishlist / Wantlist management** — *deferred to v2*.

---

## 3. Target Platform & Technical Constraints

| Constraint | Requirement |
| :--- | :--- |
| **Hosting** | GitHub Pages (static files only, automatic HTTPS required for Android camera access and Service Worker registration). |
| **Client** | Android mobile browsers (primary target: Google Chrome on Android). Desktop browsers supported gracefully for backup/management. |
| **Offline-First** | Collection browsing, searching, duplicate checking, and manual entry **must work with zero internet connectivity** (thrift store basements/poor reception). |
| **Cost** | $0 infrastructure cost. Optional AI cover scanning uses the user's own API key (free tier subject to provider limits). |
| **Privacy & Security** | No secrets or private API keys committed to the repository. User-entered Gemini API keys are stored strictly in local browser storage. Google Drive sync uses a restricted OAuth scope (`drive.file`) so the app can only read/write its own `hard-music-collection.json` file. |

---

## 4. Core User Flows

### Flow 1: Barcode Scan (CDs & Modern Vinyls)
1. User opens the app in-store and taps the primary **Scan** button.
2. Live rear camera view opens with a barcode framing guide and flashlight/torch toggle (when supported by device).
3. App detects a barcode (`EAN-13`, `UPC-A`, `EAN-8`, `UPC-E`).
4. **Immediate Local Duplicate Check** runs against `IndexedDB`:
   - **Match found:** Prominent **Amber/Red Duplicate Banner** displays existing item(s), format(s) owned (e.g., *"Already owned on CD"*), condition, and notes.
   - **No match:** Prominent **Green Status Banner** (*"Not in your collection"*).
5. If online, app optionally queries free open metadata (MusicBrainz + Cover Art Archive) to pre-fill Artist, Album Title, Year, Label, Format, and Cover thumbnail.
6. User can tap **"Check on Discogs"** to open Discogs search for that barcode/release in a new tab to inspect market value.
7. User chooses:
   - **Add to Collection** (confirm/edit fields such as Format, Condition, Price Paid, Store, Notes → Save to `IndexedDB`).
   - **Add Another Copy / Different Format** (if duplicate detected, e.g., already own CD, now buying Vinyl).
   - **Discard / Scan Next** (returns immediately to scanner).

### Flow 2: Vintage Record Scan via AI Camera (No Barcode)
1. User taps **Scan Cover / Label (AI)** from the scanner screen.
2. User captures a photo of the album front cover, back cover, or center vinyl label (or picks from camera roll).
3. If Gemini API key is configured and device is online:
   - App compresses/resizes the image client-side to minimize payload and latency.
   - Sends image to Gemini Vision API requesting structured JSON output: `artist`, `title`, `format` (`vinyl` / `cd`), `releaseYear`, `label`, `catalogNumber`, and `confidence`.
4. User reviews and (if needed) edits the extracted fields.
5. **Local Duplicate Check** runs automatically using `catalogNumber` and normalized `artist` + `title`.
6. User can tap **"Check on Discogs"** (pre-filled with `artist + title + catalogNumber`) to check if it is a valuable pressing/treasure.
7. User taps **Add to Collection** or **Discard**.
8. *Fallback:* If no API key is configured or device is offline, the app clearly indicates this and directs the user to **Manual Search / Entry** (Flow 3).

### Flow 3: Quick Manual Check & Entry (Offline Fallback)
1. User taps **Quick Add / Check**.
2. As the user types Artist, Album Title, or Catalog Number, live duplicate detection highlights any matching items already in the collection.
3. User can tap **"Check on Discogs"** (when online) or save directly to `IndexedDB` (works 100% offline).

### Flow 4: Browse, Search & Manage Collection
1. User opens the **Collection** tab.
2. Sees summary counters (Total items, Vinyl count, CD count, optional total spent).
3. Searches instantaneously by Artist, Title, Barcode, Catalog #, Label, or Notes.
4. Filters by Format (`All`, `Vinyl`, `CD`) and sorts by `Date Added (Newest)`, `Artist (A–Z)`, `Album (A–Z)`, or `Release Year`.
5. Taps any item to view details, edit metadata (e.g., condition, notes, price paid), open its Discogs search link, or delete the item (with confirmation).

### Flow 5: Google Drive Cloud Sync (Startup & Offline Reconciliation)
1. **One-time setup:** User connects their Google account in **Settings → Cloud Sync** (using their Google OAuth Web Client ID configured for the GitHub Pages origin).
2. **On app startup (when online):**
   - If the Google access token is still active, the app automatically downloads `hard-music-collection.json` from Google Drive and merges it with local `IndexedDB`.
   - Because client-side Google Identity Services (GIS) access tokens expire after ~1 hour without a backend, if the token has expired, the app displays a non-blocking 1-tap **"Sync with Google Drive"** pill/banner so the user can refresh authorization in a single tap.
3. **On local changes (Add / Edit / Delete):**
   - Every write commits immediately to local `IndexedDB` (zero lag, works 100% offline) and sets sync status to `Pending Sync`.
   - When online and authorized, the app uploads the updated JSON to Google Drive automatically (debounced) and updates status to `Synced` with timestamp.
4. **Conflict Resolution:** Per-item merge by `id` using `updatedAt` (most recent wins) and `deletedAt` soft-delete tombstones so deletions propagate cleanly across devices (e.g., phone + PC browser).

### Flow 6: Manual Backup & Restore (Portable Safety Net)
1. User opens **Settings → Backup & Data**.
2. **Export JSON:** Downloads a complete lossless backup (`hard-music-collection-YYYY-MM-DD.json`) containing all collection records.
3. **Export CSV:** Downloads a spreadsheet-compatible CSV file for viewing in Excel/Google Sheets.
4. **Import JSON / CSV:** Allows restoring a backup from file, with two modes:
   - *Merge (Skip exact duplicates / keep newest)* — default, safe.
   - *Replace All* — requires explicit confirmation.
5. App displays both **Last Google Drive Sync** and **Last Manual Export** timestamps.

---

## 5. Functional Requirements (v1)

### FR-1: PWA & Android App Experience
- Valid `manifest.webmanifest` with app name, short name, theme/background colors, icons (`192x192`, `512x512`, maskable icon), and `"display": "standalone"`.
- Service Worker caching the application shell (HTML, JS, CSS, icons, i18n bundles) for instant launch and full offline capability.
- Handles GitHub Pages base path cleanly (e.g., `https://<username>.github.io/hard-music-collection/`).

### FR-2: Camera Barcode Scanner
- Uses `1080p` rear-facing camera (`facingMode: "environment"`) for crisp capture of dense/small barcodes.
- Enables continuous autofocus (`focusMode: "continuous"`) automatically when supported, plus tap-to-refocus with reticle feedback on the viewfinder.
- Exposes native hardware zoom controls (`1x` / `2x` / `3x` quick presets + continuous slider up to `5x`) when supported by the device camera so small barcodes can be framed comfortably from optimal focus distance.
- Supports standard music retail barcodes: `EAN-13`, `UPC-A`, `EAN-8`, `UPC-E`, `CODE-128`.
- Audio/haptic feedback (vibration via `navigator.vibrate`, configurable) on successful scan.
- Flashlight/torch toggle if exposed by device camera capabilities.
- Graceful handling of camera permission denial with clear instructions.

### FR-3: AI Cover / Label Recognition (Gemini API — BYOK)
- Configurable in **Settings**: user pastes their own Google AI Studio (Gemini) API key, saved only in local browser storage (`localStorage`), with an option to test or clear the key.
- Client-side image resizing (e.g., max 1024px edge, JPEG compressed) before API submission.
- Structured extraction prompt returning Artist, Album Title, Format, Year, Record Label, and Catalog Number.
- Clear error handling for offline state, invalid key, or rate limit exhaustion.
- **Note for Implementation:** Current Gemini model identifier and free-tier quota limits must be verified against official Google AI Studio documentation at implementation time, as model versions and free-tier policies evolve.

### FR-4: Duplicate Detection Engine
Checks incoming items against the local `IndexedDB` store in priority order:
1. **Exact Barcode Match** (`barcode` normalized by stripping non-digits and handling UPC-A/EAN-13 leading-zero equivalence) → **High Confidence Duplicate**.
2. **Exact Catalog Number Match** (normalized uppercase alphanumeric) → **High Confidence Duplicate**.
3. **Normalized Artist + Album Title Match** (lowercased, accents/diacritics stripped, punctuation removed, leading `"the "` ignored, plus token similarity check) → **Possible Duplicate**.

Duplicate alerts **must display**:
- Which format(s) are already owned (e.g., *"You already own this on CD"* vs. *"You already own this on Vinyl (LP)"*).
- Condition and user notes from the existing entry (helps decide if the store copy is an upgrade!).

### FR-5: Free Metadata Lookup, Official Cover Art, Tracklists & Discogs Price Check (v1)
- **External Discogs Quick-Link (Zero-API):** Every scan result, manual check, and collection item detail view includes a **"Search on Discogs"** button opening `https://www.discogs.com/search/?q=<query>&type=release` in a new tab/window.
  - Query priority: `artist + title (+ catalogNumber)` or `barcode`.
- **Primary Album Covers, Vinyl Side Tracklists & On-Demand Lyrics (Zero-Key, `CORS: *`):**
  - **Wikipedia (`en` → `es`, `origin=*`)** serves as primary source for authentic original LP covers and structured tracklists (preserving **Side A / Side B** for single LPs and **Side 1–4** for multi-LP / Box Sets, plus `Disc 1 / Disc 2` for multi-CDs).
  - **iTunes Search & Lookup API** serves as primary source for UPC/EAN barcode lookups (`lookup?upc=...&entity=song`, filtering strictly by primary `collectionId`) and automatic cover/tracklist gap-fill.
  - Visual **Cover Picker** lets users pick from Wikipedia & iTunes candidates, paste a direct URL, or capture a compressed `300x300` physical photo; **AI Tracklist Photo Scanner** extracts tracks from back covers or Side A/B vinyl labels.
  - Tapping any song in an item's tracklist opens the **Lyrics Modal**, fetching lyrics on-demand from **LRCLIB** (exact + fuzzy search, handles instrumental tracks) with **lyrics.ovh** fallback and a 1-tap web search link.
- **Secondary Fallback & Global Artist Enrichment:** **MusicBrainz API** + **Cover Art Archive** act as secondary fallback for physical/regional pressings and power the **Stats** tab's global artist enrichment (`artistCountry`, `artistType`, `globalTags`). *(Verified during implementation: MusicBrainz frequently returns `503` under generic browser `User-Agent` headers, so iTunes serves as the primary browser-native lookup).*

### FR-6: Inventory Management
- Full CRUD (Create, Read, Update, Delete) for collection entries.
- Supported primary formats: **Vinyl** and **CD**.
- Supported sub-formats:
  - Vinyl: `LP (12")`, `2xLP`, `7" Single`, `10"`, `12" Single`, `Box Set`, `Other`.
  - CD: `Album (Jewel/Digipak)`, `2xCD`, `CD Single / EP`, `Box Set`, `Other`.
- Condition grading (optional, Goldmine standard): `M`, `NM`, `VG+`, `VG`, `G+`, `G`, `F`, `P` (for Media and Sleeve).
- Optional treasure / collectible tracking fields: `purchasePrice`, `estimatedValue`, `storeName`, `isTreasure` (boolean badge/star), `notes`.

### FR-7: Local Persistence, Google Drive Sync & Backup/Restore
- **Local Primary Database:** `IndexedDB` (offline-first storage supporting thousands of records without hitting the ~5 MB `localStorage` cap).
- **Google Drive Sync (Client-Side OAuth 2.0 + Drive API v3):**
  - Uses Google Identity Services (GIS) Token Model directly from the browser (no backend, no client secret).
  - Requests strictly the **`https://www.googleapis.com/auth/drive.file`** scope: the app can only access the `hard-music-collection.json` file it creates, and the user can also inspect/download that file directly in their Google Drive.
  - Supports storing the Google OAuth Web Client ID via Vite environment variable (for personal GitHub Pages deployment) and/or editable in **Settings**.
  - Syncs on startup (when token is valid or via 1-tap reconnect) and after local mutations (debounced), queuing offline edits safely in `IndexedDB` until connectivity returns.
  - Uses `id` + `updatedAt` + `deletedAt` (soft-delete tombstone) for deterministic merge between phone and desktop browsers.
  - Keeps synced JSON lightweight (stores external `coverImageUrl` references rather than large uncompressed base64 blobs).
- **Manual Backup & Restore:** Export/Import in `.json` (full fidelity) and `.csv` (UTF-8 with BOM for Excel compatibility).

### FR-8: Bilingual UI (`EN` / `ES`)
- Dedicated i18n translation files (`en.json`, `es.json`).
- Visible language toggle (`EN | ES`) accessible in the app header/Settings, persisted locally.
- Defaults to Spanish if `navigator.language` starts with `es`, otherwise English.

### FR-9: Analytics, Global Metadata Enrichment & Data Science Exports
- Dedicated **Stats** tab providing local collection KPIs (Total, Vinyl/CD split, Spent & sample-sized Average Paid, Est. Value & Gain, Global Enrichment Coverage %), plus visual breakdowns for **Top Genres** (Local / Global / Combined switch), **Top Artists** (Vinyl/CD split + country code), **Decades**, **Artist Countries (Global)**, **Goldmine Condition**, and **Top Thrift Stores**.
- One-tap **Global Enrichment** querying the free MusicBrainz public API (deduplicated by artist, politely throttled at 1 req/sec) to populate `artistCountry`, `artistType`, and `globalTags` (synced automatically to Google Drive).
- One-tap **Analytics CSV** (flat table) and **NDJSON (JSON Lines)** exports with engineered analytical features (`decade`, `conditionRank`, `estimatedGain`, `estimatedRoiPct`, `acquisitionMonth`, `artistCountry`, `globalTags`) ready for Python/Pandas, DuckDB, BigQuery, or Power BI.

---

## 6. Data Model (v1 Schema)

Stored in `IndexedDB` (database: `hard_music_collection_db`, object store: `items`, primary key: `id`).

```ts
export type MediaFormat = 'vinyl' | 'cd';

export type MediaCondition = 'M' | 'NM' | 'VG+' | 'VG' | 'G+' | 'G' | 'F' | 'P';

export interface TrackItem {
  trackNumber: number;
  title: string;
  durationMs?: number;
  discNumber?: number;
  sideLabel?: string;              // e.g., 'Side A', 'Side B', 'Side 1'..'Side 4'
}

export interface CollectionItem {
  id: string;                      // UUID v4
  artist: string;                  // Required
  title: string;                   // Required
  format: MediaFormat;             // 'vinyl' | 'cd'
  subFormat?: string;              // e.g., 'LP (12")', '7" Single', '2xLP', 'CD Album'
  releaseYear?: number;            // e.g., 1973
  label?: string;                  // Record label, e.g., 'Harvest', 'Columbia'
  catalogNumber?: string;          // Spine/label catalog #, e.g., 'SHVL 804'
  barcode?: string;                // Normalized digits only (EAN/UPC)
  genre?: string;                  // Optional free text or tag
  coverImageUrl?: string;          // Official 400x400 HTTPS artwork URL (iTunes / Cover Art Archive)
  tracklist?: TrackItem[];         // Cached album tracklist with durations & disc numbers
  mediaCondition?: MediaCondition; // Goldmine grade
  sleeveCondition?: MediaCondition;// Goldmine grade
  purchasePrice?: number;          // Price paid at store
  currency?: string;               // Default 'USD' (configurable)
  estimatedValue?: number;         // User-noted Discogs value (manual in v1, auto in v2)
  isTreasure?: boolean;            // Flag for notable/valuable finds
  storeName?: string;              // Where it was bought (e.g., 'Goodwill', 'Amoeba')
  notes?: string;                  // Pressing details, scratches, matrix runout, etc.
  discogsUrl?: string;             // Optional saved Discogs release link
  source: 'barcode' | 'ai_cover' | 'manual' | 'import';
  createdAt: string;               // ISO-8601 timestamp
  updatedAt: string;               // ISO-8601 timestamp
  deletedAt?: string;              // ISO-8601 soft-delete tombstone for Google Drive sync

  // Global metadata enrichment fields (MusicBrainz open data)
  artistCountry?: string;
  artistType?: string;
  globalTags?: string[];
  musicBrainzArtistId?: string;
  musicBrainzReleaseId?: string;
  enrichedAt?: string;

  // Indexed normalized fields for fast offline duplicate checking
  normalizedArtist: string;
  normalizedTitle: string;
  normalizedCatalogNumber?: string;
}

export interface DriveSyncEnvelope {
  schemaVersion: number;           // e.g., 1
  lastSyncedAt: string;            // ISO-8601 timestamp
  items: CollectionItem[];         // Includes active items + soft-deleted tombstones
}
```

**IndexedDB Indexes:**
- `barcode` (non-unique — allows owning multiple copies/pressings)
- `normalizedCatalogNumber` (non-unique)
- `normalizedArtist` (non-unique)
- `format` (non-unique)
- `createdAt` (non-unique)

---

## 7. Proposed Technical Architecture (v1)

| Layer | Proposed Choice | Rationale |
| :--- | :--- | :--- |
| **Framework & Build** | Vite + React + TypeScript | Fast static builds, strict typing, trivial GitHub Pages deployment via GitHub Actions. |
| **Styling** | Tailwind CSS | Mobile-first responsive utilities, clean dark-mode support (useful in dimly lit record stores). |
| **PWA** | `vite-plugin-pwa` (Workbox) | Generates Web App Manifest and offline Service Worker automatically. |
| **Local Database** | `IndexedDB` via `Dexie.js` (or `idb`) | Clean TypeScript API, fast indexed queries, offline persistence, schema migrations for v2. |
| **Cloud Sync & Backup** | Google Identity Services (OAuth 2.0) + Google Drive REST API v3 (`drive.file` scope) | Zero-cost personal cloud backup in the user's own Google Drive without a backend server. |
| **Barcode Scanning** | Native `BarcodeDetector` API (Chrome Android) + fallback (`@zxing/browser` or `html5-qrcode`) | Native Chrome Android API is hardware-accelerated and fast; fallback covers devices/browsers lacking native support. |
| **AI Cover Scan** | Direct `fetch` to Gemini REST API (user-supplied API key in Settings) | Zero backend required, low cost/free tier via Google AI Studio. |
| **Metadata & Tracklists (v1)** | iTunes Search & Lookup API (primary, `CORS: *`) + MusicBrainz / Cover Art Archive (fallback & global artist enrichment) + Discogs Web Deep-Links | Zero API setup, $0 cost, reliable browser CORS, official 400x400 artwork & tracklists. |
| **Deployment** | GitHub Actions → GitHub Pages | Automated deploy on push to `main`, free HTTPS hosting. |

### Assumptions & Items Requiring Verification During Implementation
- **Assumption:** The repository will be hosted at `https://<github-username>.github.io/hard-music-collection/` (Vite `base` path will be configured accordingly).
- **Verification Required:** Google Cloud Console OAuth Consent Screen configuration (`Testing` mode with personal Test User) and exact GIS access token expiry/re-prompt behavior on Android Chrome PWA standalone mode.
- **Verification Required:** Browser CORS and `User-Agent` behavior against the MusicBrainz public API directly from GitHub Pages.
- **Verification Required:** Current Gemini Vision model ID and Google AI Studio free-tier rate limits at the time of implementation.
- **Verification Required:** Barcode scanner performance on Android Chrome with `BarcodeDetector` vs. fallback library under thrift-store lighting conditions.

---

## 8. UI / UX Guidelines (In-Store Usability)

- **Mobile-First, One-Handed Ergonomics:** Bottom navigation bar with 3–4 clear tabs:
  1. **Collection** (Search & browse)
  2. **Scan** (Primary prominent action — Barcode + AI Cover switch)
  3. **Add** (Quick manual check/entry)
  4. **Settings** (Language `EN/ES`, Google Drive Sync, Gemini API Key, Backup/Restore, Stats)
- **Visible Sync Indicator:** Compact header badge showing `Synced`, `Pending Sync`, `Offline`, or 1-tap `Reconnect Drive` when the ~1-hour OAuth token expires.
- **High-Contrast Dark Theme Default (with optional Light mode):** Easier to read in dimly lit thrift/record stores and saves OLED battery on Android.
- **Instant Visual Clarity for Duplicates:** Full-width status banner at the top of the scan result card (Green = New, Amber = Possible Match / Different Format, Red = Exact Duplicate).
- **Minimal Typing:** Auto-focus search, tap-to-pick format chips (`Vinyl` / `CD`), and tap-to-pick Goldmine condition pills.

---

## 9. v1 Acceptance Criteria

- [ ] App is deployed to GitHub Pages over HTTPS and installable on Android Chrome via "Add to Home Screen" in standalone mode.
- [ ] App launches and allows searching, viewing, and manually adding items while the phone is in Airplane Mode (offline).
- [ ] Rear camera scans standard CD/Vinyl barcodes (`UPC-A` / `EAN-13`) and triggers immediate local duplicate detection.
- [ ] User can photograph a vintage record cover/label, extract metadata via Gemini API (with their configured key), check duplicates, and save or discard.
- [ ] Duplicate detection clearly warns when an item is already owned and displays which format(s) are already in the collection.
- [ ] Every scanned/entered/saved item provides a working 1-tap **"Search on Discogs"** external link.
- [ ] User can connect Google Drive (`drive.file` scope), sync `hard-music-collection.json` on startup and after edits, queue changes offline, and merge additions/edits/deletions cleanly across devices without data loss.
- [ ] User can export the entire collection to JSON and CSV, and re-import JSON without data loss.
- [ ] Switching between `EN` and `ES` updates all UI labels immediately and persists across app restarts.

---

## 10. Future Roadmap (Post-v1)

See **[ROADMAP.md](./ROADMAP.md)** for the full prioritized multi-version roadmap (v1.x polish, v2.0 Discogs API integration, v2.5 DuckDB-WASM & BI analytics, and v3.0 power collector workflows).
