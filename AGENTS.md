# AGENTS.md — Project Memory & Engineering Context

This file preserves verified architectural decisions, live production details, and real-world caveats for future AI-assisted development sessions (Antigravity, Claude Code, Copilot, Codex).

---

## 1. Project Identity & Live Deployment

- **Repository:** `https://github.com/mfzamudio/hard-music-collection` (public, default branch `main`)
- **Live Production URL:** `https://mzamudio.com/hard-music-collection/` (GitHub Pages with custom domain `mzamudio.com`, HTTPS approved, deployed via `.github/workflows/deploy.yml`)
- **Purpose:** Zero-cost ($0/month), offline-first Android PWA for Vinyl & CD collectors to scan records in thrift/vinyl stores, prevent duplicate purchases, view album tracklists, check Discogs values, run collection analytics, and sync to Google Drive.
- **Owner:** Mario Zamudio (`mzamudio@gmail.com`, GitHub `mfzamudio`)
- **Language Policy:**
  - All codebase, comments, commit messages, tests, and `.md` documentation MUST be in **English**.
  - App UI MUST maintain full **English (`en.json`), Spanish (`es.json`), and French (`fr.json`)** parity with the runtime switcher (`tests/i18nParity.test.tsx` enforces 100% key parity).
  - Chat interaction with Mario is in **Spanish** (unless he switches to English).

---

## 2. Architecture & Key Modules

| Area | Primary Files | Key Invariants |
| :--- | :--- | :--- |
| **App Entry, Tabs & Theme** | `src/App.tsx`, `src/components/layout/AppShell.tsx`, `src/theme/index.tsx`, `src/pages/HelpPage.tsx`, `src/pages/AboutPage.tsx` | State-driven navigation (`collection`, `scan`, `add`, `stats`, `settings`, `help`, `about`) via 5-icon bottom bar + top-left hamburger drawer (`☰`) + sticky top-right `?` Help icon. **Do not switch to History API paths** — state-driven views prevent GitHub Pages subpath 404s on reload. Theme supports `dark`, `light` (Daily), and `system` via `ThemeProvider` + `html.light` CSS token overrides. |
| **Local Persistence** | `src/db/database.ts`, `src/db/repository.ts`, `src/types/collection.ts` | Dexie.js (`IndexedDB`, DB `hard_music_collection_db`). Every delete MUST be a **soft delete** (`deletedAt = ISO`, `updatedAt = ISO`) so deletions propagate across devices via Google Drive sync instead of resurrecting. |
| **Duplicate Engine** | `src/services/normalize.ts`, `src/services/duplicateDetector.ts` | 3 priority tiers: (1) Exact barcode with UPC-A 12-digit ↔ EAN-13 leading-`0` equivalence, (2) Exact alphanumeric catalog #, (3) Normalized artist+title (diacritics/punctuation/leading `"the"` stripped + Jaccard ≥ 0.75). Always ignores records with `deletedAt`. |
| **Camera Scanners** | `src/components/scanner/BarcodeScanner.tsx`, `CoverAIScanner.tsx`, `src/pages/ScanPage.tsx` | Barcode uses `1080p` rear camera, continuous autofocus (`focusMode: 'continuous'`), tap-to-refocus reticle, hardware zoom (`1x/2x/3x` presets + slider up to `5x`), native `BarcodeDetector` first, `@zxing/browser` fallback, optional torch & haptics. AI cover scanner supports **single or multi-record photos** (client-side 1280px JPEG → Gemini REST API returning `{ items: [...] }`) with a 1-by-1 review/import queue and live duplicate flags. |
| **Gemini Vision (BYOK)** | `src/services/geminiVision.ts` | API key stored strictly in device `localStorage` (`hmc_gemini_api_key`), never committed or synced. Default model: **`gemini-3.5-flash-lite`**. Model ID MUST remain editable in Settings and sanitized via `normalizeGeminiModelId` (strips `models/` prefix). |
| **Album Metadata, Covers, Tracklists & Lyrics** | `src/services/wikipedia.ts`, `src/services/coverArt.ts`, `src/services/musicBrainz.ts`, `src/services/lyrics.ts`, `ItemDetailModal.tsx`, `CoverPickerModal.tsx`, `LyricsModal.tsx` | Primary for AI cover scans & tracklist lookups: **Wikipedia API (`en` → `es`, `origin=*`, `CORS: *`)** parsing `.infobox-image img` + `<table class="tracklist">` / `<ol>` (authentic original LP covers + `sideLabel` Side A/B & Side 1–4 tracks). Primary for UPC barcodes & fallback/gap-fill: **iTunes Search & Lookup API**. On-demand song lyrics on track tap via **LRCLIB** (`CORS: *`) + **lyrics.ovh** fallback. |
| **Discogs Reference Valuation & Multi-Currency (BYOK)** | `src/services/discogsPricing.ts`, `src/services/currency.ts`, `src/currency/index.tsx`, `src/pages/CollectionPage.tsx`, `src/components/collection/ItemForm.tsx`, `src/components/collection/ItemDetailModal.tsx`, `src/pages/StatsPage.tsx`, `src/pages/SettingsPage.tsx` | Direct browser calls to `api.discogs.com` (`OPTIONS 204`, `ACAO: *`, `Authorization: Discogs token=...`) with optional custom proxy Base URL override. Supports 12 Discogs currencies (`CAD`, `USD`, `EUR`, `GBP`, `MXN`, etc.) via `curr_abbr` + cached daily ECB FX rates (`api.frankfurter.dev`, `CORS: *`, $0). Uses statistical intermediate **median** (`discogs_median`) across `/marketplace/price_suggestions` when ungraded, exact Goldmine grade (`discogs_suggested`) when graded, and `/marketplace/stats` (`lowest_price`) fallback with Seller Settings guidance. 1-tap missing-price backfill on both Collection home & Stats, plus safe bulk purchase-currency relabeling in Settings. |
| **Google Drive Sync** | `src/services/googleDriveSync.ts` | Client-side Google Identity Services (GIS) OAuth 2.0 + Drive API v3 using restricted scope `https://www.googleapis.com/auth/drive.file` on `hard-music-collection.json`. Deterministic Last-Write-Wins merge (`mergeCollections`) by `id` + `updatedAt` + `deletedAt`. |
| **Analytics & Global Data** | `src/services/analyticsEngine.ts`, `src/services/globalEnrichment.ts`, `src/services/worldCountries.ts`, `src/components/stats/DonutChart.tsx`, `src/components/stats/WorldChoroplethMap.tsx`, `src/pages/StatsPage.tsx` | Transparent KPIs with explicit sample sizes (`pricedCount`, `valuedCount`, `gainPairCount`), interactive SVG Donut charts (Format/Genres/Condition/Stores), offline Natural Earth SVG World Choropleth map (`world-atlas` + `d3-geo` in dedicated `geo` chunk) over uncapped `allCountries`, MusicBrainz artist enrichment (`1.1s` throttle, deduplicated by unique artist), and 30-column Analytics CSV (UTF-8 BOM) + NDJSON exports. |
| **Manual Backup** | `src/services/backupExport.ts` | Lossless JSON (`DriveSyncEnvelope`) and RFC-4180 CSV (UTF-8 BOM) export/import with `merge` and `replace` modes. Always preserve `tracklist` and global enrichment fields on import. |

---

## 3. Verified Production Gotchas (Do Not Regress!)

1. **MusicBrainz Returns `503` Under Browser User-Agents:**
   - Verified live: `musicbrainz.org/ws/2/release/` frequently returns `503` when called from browsers (which cannot customize `User-Agent`), and `403` from Node's default UA.
   - **Rule:** Keep **iTunes Lookup API** (`Access-Control-Allow-Origin: *`, HTTP 200) as the **primary** source for **UPC barcode lookups** (and fallback/gap-fill for covers & tracklists), and **Wikipedia API (`en` → `es`, `origin=*`)** as **primary** for AI cover & tracklist enrichment. Keep MusicBrainz strictly as secondary fallback and optional global artist enrichment.
2. **iTunes Multi-Edition UPC Tracklist Trap:**
   - Verified live: `itunes.apple.com/lookup?upc=720642442524&entity=song` (Nirvana *Nevermind*) returns `187` results across multiple editions.
   - **Rule:** `parseItunesLookupResponse` MUST always filter tracks strictly by `r.collectionId === primaryCollection.collectionId`.
3. **UPCitemdb Blocks Cross-Origin Browser Requests:**
   - Verified live: `api.upcitemdb.com` returns `Access-Control-Allow-Origin: https://www.upcitemdb.com`. Do not use it directly from client-side `fetch`.
4. **Google Gemini API Key Format & Model Deprecation:**
   - Newer Google AI Studio keys start with **`AQ.Ab...`** (Authorization Key format), not just legacy `AIza...`. Never add regex validation requiring `AIza`.
   - `gemini-2.5-flash` was deprecated for new accounts in favor of **`gemini-3.5-flash-lite`**. Always keep the Gemini Model ID user-editable in Settings.
5. **Android Mobile Autofill Prepends `https://` to OAuth Client IDs:**
   - Real-device Android issue: pasting `xxxx.apps.googleusercontent.com` caused mobile autofill to prepend `https://`, triggering Google `Error 401: invalid_client`.
   - **Rule:** Keep `sanitizeGoogleClientId()` stripping `^https?://`, trailing slashes, and all whitespace.
6. **Google Cloud Console OAuth Origins & Testing Mode:**
   - Production uses custom domain `https://mzamudio.com` (Google Cloud project `ailab-test-491818`). Authorized JS origins must include `https://mzamudio.com` (and `https://www.mzamudio.com`), and Mario's Gmail must remain in **Audience → Test users** while in *Testing* mode.
7. **Wikipedia Fair-Use Album Covers Require Parsing `.infobox-image` (Not Default `pageimages`):**
   - Verified live: MediaWiki `prop=pageimages` defaults to free licenses and returns empty for fair-use album covers. Always extract `.infobox-image img` from `action=parse&prop=text&origin=*` (converting `//...` to `https://` and stripping tracking query params), and include a 350ms pause on batch backfills to respect Wikipedia rate limits.
8. **Lyrics APIs (`LRCLIB` + `lyrics.ovh`) Stay On-Demand (Never Bloating Drive JSON):**
   - Verified live: `lrclib.net/api/get` & `/api/search` (`CORS: *`, HTTP 200) work on both English & vintage Spanish tracks (e.g. 1969 *Julio Iglesias*), whereas `api.lyrics.ovh` (`CORS: *`) works as secondary fallback (`404` on some older Spanish tracks).
   - **Rule:** Keep lyrics fetched on-demand with in-memory session caching only — do NOT persist full lyrics bodies into `hard-music-collection.json` so Google Drive sync stays lightweight.
9. **Vinyl Side Discrimination (`Side A/B` vs. `Side 1–4` vs. CD `Disc 1/2`):**
   - Preserve `TrackItem.sideLabel` across Wikipedia `<table class="tracklist">`, Gemini AI tracklist photo extraction, and `backupExport.ts` JSON import/export. Single Vinyl LPs render `Side A`/`Side B` (`Lado A`/`Lado B`), multi-LP/2xLP/Box Sets render `Side 1`–`Side 4`, and multi-CDs render `Disc 1`/`Disc 2`.
10. **PWA Auto-Updates Without Reinstall:**
    - `vite-plugin-pwa` uses `registerType: 'autoUpdate'` with manual vendor chunks (`react`, `dexie`, `zxing`, `geo`, `icons`) in `vite.config.ts` to keep all chunks well under Vite's 500 kB warning limit. On Android PWA, close from recent apps and reopen to activate a freshly downloaded Service Worker.
11. **Android Camera2 `applyConstraints` Replaces Active Constraints (Zoom Drops Autofocus!):**
    - Calling `track.applyConstraints({ advanced: [{ zoom }] })` alone on Android Chrome drops `focusMode: 'continuous'` (and `torch`), leaving zoomed frames permanently out of focus.
    - **Rule:** Always send combined constraints via `buildCombinedCameraConstraints` (`focusMode` + `zoom` + `torch`), trigger a debounced AF re-lock after zoom settles, check `BarcodeDetector.getSupportedFormats()`, and run hybrid decoding (center ROI crop + native `BarcodeDetector` + ZXing `TRY_HARDER` co-decoder + rear lens switcher).
12. **Discogs API Supports Browser CORS Directly (`OPTIONS 204`, `ACAO: *`), but `price_suggestions` Requires Full Verified Seller Settings:**
    - Verified live: `api.discogs.com` (`/database/search`, `/marketplace/stats/{id}`, `/marketplace/price_suggestions/{id}`) returns `OPTIONS 204` with `Access-Control-Allow-Origin: *` and allows `authorization` header. No proxy server is needed by default (keep optional Base URL override in Settings).
    - Verified live (Dec 2026): Discogs returns `401` on `/marketplace/price_suggestions/{id}` until the user's **Seller Settings** profile at `https://www.discogs.com/settings/seller` is complete and verified (Hobby/Business, name/address, verified PayPal account, listing currency, and Seller Policy — $0, no listings required).
    - **Rule:** Always query `price_suggestions` AND `marketplace/stats?curr_abbr={targetCurrency}` in parallel (`Promise.allSettled`) so accounts without verified Seller Settings seamlessly fall back to `lowest_price` (flagging `suggestionsAuthRequired: true` for UI guidance). When `price_suggestions` succeeds and the record is ungraded, compute the intermediate median over **playable collector grades (`VG`, `VG+`, `NM` → centered on `VG+`)** so damaged `P`/`F`/`G` grades do not skew valuations. Penalize cross-format matches (`-45`) in `pickBestDiscogsSearchResult` so Vinyls never match cheap CDs. Keep `testDiscogsConnection` probing `/marketplace/price_suggestions/{id}` live. Keep Discogs PAT strictly in device `localStorage` (`hmc_discogs_token`), never committed or synced.
13. **Multi-Currency Conversion & Legacy Purchase-Price Safety:**
    - Discogs `/marketplace/stats` honors `curr_abbr` across 12 currencies (`CAD`, `USD`, `EUR`, `GBP`, `MXN`, `AUD`, `JPY`, `CHF`, `BRL`, `NZD`, `SEK`, `ZAR`), whereas `/marketplace/price_suggestions` always returns values in the Discogs seller account's configured currency.
    - **Rule:** Convert foreign currencies using cached daily ECB FX rates from `https://api.frankfurter.dev/v1/latest?base=USD` (`CORS: *`, $0, 24h TTL, stale-cache fallback offline; NEVER invent hardcoded FX rates). Never silently multiply legacy `purchasePrice` values when a user changes preferred currency; offer the explicit `relabelExistingPurchaseCurrencies()` action in Settings instead.
14. **Masked Settings Credentials With Show/Hide Eye Toggles:**
    - Keep all three credential inputs in `SettingsPage` (Google OAuth Web Client ID, Gemini API Key, Discogs PAT) masked by default (`type="password"`, `autoComplete="off"`, `spellCheck={false}`) with independent show/hide eye buttons for screenshot/shoulder-surfing privacy and reduced Android autofill interference.
15. **Never Pass Unmemoized `initialValues` Object Literals to `ItemForm`:**
    - `ItemForm` synchronizes its internal `values` via `useEffect([initialValues])` so async scan enrichment (cover/tracklist/Discogs valuation) populates the form after mount. Passing an inline `createEmptyFormValues(...)` on every render causes every keystroke (`onChange`) to reset the form!
    - **Rule:** Always keep `initialValues` in stable `useState` (as in `AddPage.tsx`) or `useMemo` (as in `ItemDetailModal.tsx`), guarded by `tests/v19Ui.test.tsx`.

---

## 4. Verification Commands

Always run before committing/pushing:

```bash
npm run test    # Vitest suite (currently 15 test files / 65 tests)
npm run build   # Strict tsc -b && vite build + Workbox PWA generation
```

**Current Test Coverage:**
- `tests/normalize.test.ts` — Text, diacritics, catalog #, UPC-A↔EAN-13 equivalence, Jaccard similarity.
- `tests/duplicateDetector.test.ts` — 3-tier matching, cross-format warning, tombstone exclusion.
- `tests/coverArt.test.ts` — iTunes album scoring, karaoke/tribute penalties, `collectionId` track filtering, multi-record & tracklist AI JSON parsers, OAuth Client ID sanitization.
- `tests/wikipedia.test.ts` — Wikipedia `.infobox-image` cover extraction, `<table class="tracklist">` Side one/two parsing, Spanish `<ol>` fallback, non-album rejection.
- `tests/lyrics.test.ts` — Remaster title cleanup for lyrics lookup, Vinyl `Side A`/`Side B` vs. multi-LP `Side 1`–`Side 4` vs. CD `Disc 1`/`Disc 2` formatting (EN/ES).
- `tests/driveMerge.test.ts` — LWW conflict resolution, disjoint merge, soft-delete tombstone propagation.
- `tests/backupExport.test.ts` — Lossless JSON and UTF-8 BOM CSV round-trips.
- `tests/analyticsEngine.test.ts` — Sample-sized KPIs/ROI, local vs. global genre aggregation, country stats, 30-column Analytics CSV/NDJSON exports.
- `tests/v19Ui.test.tsx` — Gemini capacity error detection, CoverAIScanner same-photo retry without retaking/recompressing, promoted ItemForm quick-entry fields, CollectionPage 2-column grid default & Grid/List persistence, and AddPage typed-input preservation + live duplicate alert regression test.
- `tests/barcodeScanner.test.tsx` — Combined camera constraint preservation (`focusMode` + `zoom` + `torch`), center ROI crop bounds, BarcodeDetector format filtering, and manual barcode entry fallback.
- `tests/v110NavigationTheme.test.tsx` — Theme mode resolution/cycling (`dark`/`light`/`system`), top-left hamburger drawer navigation to About, 5-icon bottom bar preservation, About/Feedback links, sticky top-right `?` Help toggle, and `HelpPage` BYOK setup guides & FAQ accordions.
- `tests/v111VisualStats.test.tsx` — DonutChart slice grouping & SVG arcs, uncapped `allCountries` analytics, ISO numeric→alpha-2 world map projection, and interactive StatsPage charts/map.
- `tests/discogsPricing.test.tsx` — Discogs Goldmine price suggestion normalization/condition selection, release search scoring, `price_suggestions`→`lowest_price` fallback, `ItemForm` live grade recalculation & manual override, and JSON backup round-trip.
- `tests/i18nParity.test.tsx` — 100% recursive key parity across `en.json`/`es.json`/`fr.json`, `EN`→`ES`→`FR` switcher, and French vinyl (`Face A`/`Face B`) & CD (`Disque`) labels.
- `tests/multiCurrencyValuation.test.tsx` — Playable-grade (`VG`/`VG+`/`NM`) intermediate median across Discogs `price_suggestions`, cross-format `-45` search penalty, `testDiscogsConnection` Seller Settings probe, `curr_abbr` + ECB FX conversion (`USD`→`CAD`), Seller Settings `401` detection, multi-currency analytics, safe bulk purchase currency relabeling, CollectionPage 1-tap missing-price backfill button, interactive Vinyls/CDs-filtered `Spent` + `Ref. Value` KPIs & dual-price cards, SettingsPage currency selector, and masked credential eye toggles.

---

## 5. Current Status & Next Priorities

- **Current Release:** `v2.3.0` (`package.json`) — In-App Trilingual Help & FAQ (`?` header icon + setup guides + FAQ) + Multi-Currency (`CAD`/`USD`/`EUR`/`GBP`/`MXN` + 7 more) + Playable-Grade Intermediate/Median Discogs Valuation (`VG`/`VG+`/`NM`) + Seller Settings Live Connection Diagnostic + Collection-Home 1-Tap Price Backfill + Interactive Filtered Inventory KPIs (`Spent` & `Ref. Value` + dual-price cards) + Masked Settings Credentials with Eye Toggles + Trilingual (`EN`/`ES`/`FR`) Suite at `https://mzamudio.com/hard-music-collection/`.
  - **In-App Help & FAQ (`HelpPage.tsx` + `?` Header Icon)**: always-accessible sticky `?` help button in header, drawer & Settings opening a trilingual (`EN`/`ES`/`FR`) Help view with 5 collapsible BYOK setup guides (Quick Start, Discogs PAT + verified Seller Settings/PayPal, Gemini AI, Google Drive OAuth, Multi-Currency) and 5 interactive FAQs, mirrored in `README.md` & `SETUP_GUIDE.md`.
  - **Multi-Currency (`currency.ts` + `CurrencyProvider`)**: preferred currency selector in Settings (all 12 Discogs currencies), per-item purchase currency dropdown in `ItemForm`, live cached daily ECB FX rates via Frankfurter API (`api.frankfurter.dev`, $0, no API key), automatic FX conversion in Discogs valuations & `StatsPage` KPIs, and safe 1-tap bulk currency relabeling for existing records without altering numeric amounts.
  - **Collection-Home 1-Tap Missing Price Backfill + Intermediate Median Valuation**: prominent 1-tap *"Fetch Missing Reference Values"* button right beside *"Fetch Missing Covers"* on `CollectionPage`, statistical median (`discogs_median`) across Discogs Goldmine `price_suggestions` when ungraded (neither lowest nor highest), native `curr_abbr` support, and clear Seller Settings guidance when Discogs returns `401` on `price_suggestions`.
  - **Trilingual UI (`EN` / `ES` / `FR`)**: full French dictionary (`fr.json`), browser auto-detection, header cycle (`EN`→`ES`→`FR`), 3-way selector in Settings & drawer, French vinyl sides (`Face A`/`Face B`, `Face 1–4`, `Disque 1`), and French localized world map countries.
  - **Automated Reference Valuation (`discogsPricing.ts`)**: direct browser Discogs API (BYOK PAT in Settings + Test Connection), auto-loading condition-graded reference prices on Barcode & AI Cover scans, dynamic recalculation on Goldmine grade tap, `lowest_price`/`num_for_sale`/`have & want` marketplace guide, 1-tap refresh in Detail modal, throttled batch valuation backfill in Stats, and optional manual override.
  - **Visual Analytics (`StatsPage`)**: interactive SVG **Pie / Donut charts** (Format, Genres, Condition, Stores) and an **offline Natural Earth World Choropleth Map** showing MusicBrainz artist origins across all countries (`allCountries`) with tap inspection & quick country chips.
  - **Top-left hamburger navigation drawer (`☰`)**, **About & Feedback page** (`mzamudio.com`, GitHub, GitHub Issues, `mailto:`), and **Dark / Daily (Light) / System theme switcher** next to language toggle (and in Settings/drawer).
  - `1080p` barcode scanning with combined AF+zoom+torch constraints, debounced AF re-lock on zoom, multi-lens switcher, hybrid `BarcodeDetector` + ZXing `TRY_HARDER` center-ROI decoding, and manual barcode entry fallback (iTunes UPC + MusicBrainz fallback).
  - Single & **multi-record** Gemini AI cover scanning (`gemini-3.5-flash-lite`) with 1-by-1 import queue, live duplicate alerts, and **1-tap retry of the same captured photo** (for both cover & tracklist AI scans) on transient Gemini capacity errors.
  - **2-column large cover gallery** on Collection home (with persisted Grid/List view toggle) and **promoted quick-entry fields** (Purchase Price, Store Name, Media Condition) always visible on the initial `ItemForm`.
  - **Wikipedia-first (`en` → `es`)** authentic album cover & Vinyl **Side A / Side B** (or multi-LP **Side 1–4**) tracklist extraction (with iTunes gap-fill).
  - **CoverPickerModal** (Wikipedia + iTunes visual grid, direct image URL, compressed `300x300` physical photo).
  - **AI photo tracklist extraction** (back cover / Side A & Side B vinyl labels with append-side support).
  - **On-demand song lyrics viewer** (`LRCLIB` + `lyrics.ovh` + web fallback).
  - Offline-first `IndexedDB` + Google Drive LWW cloud sync (`drive.file`), Analytics tab + 30-column BI CSV/NDJSON exports, EN/ES bilingual UI.
- **Release History (Recent Milestones):**
  - `v2.3.0` (`7f909a1`) — Always-accessible `?` Help & FAQ icon in header, drawer & Settings, trilingual `HelpPage.tsx` with collapsible BYOK token setup guides (Quick Start, Discogs PAT + verified Seller Settings/PayPal, Gemini AI, Google Drive OAuth, Multi-Currency) and 5 interactive FAQs, plus README BYOK token setup table.
  - `v2.2.2` (`fb37a5a`) — Playable-grade Discogs median (`VG`/`VG+`/`NM` → centered on `VG+`, avoiding damaged `P`/`F`/`G` skew), cross-format search penalty (`-45`), live `price_suggestions` Seller Settings probe in Settings `Test Connection`, `AddPage`/`ItemDetailModal` `initialValues` memoization fix, and refreshed `v2.2` README demo GIFs.
  - `v2.2.1` (`05a4677`) — Dual-price inventory cards (paid + reference value in Grid & List), interactive clickable `Total` / `Vinyls` / `CDs` cards dynamically filtering side-by-side `Spent` & `Ref. Value` totals, and masked Settings credentials (Google OAuth Client ID, Gemini Key, Discogs Token) with show/hide eye toggles.
  - `v2.2.0` (`d51ab15`) — 12-currency multi-currency support (`CAD`/`USD`/`EUR`/`GBP`/`MXN` + 7 more) with cached daily ECB FX (`api.frankfurter.dev`), statistical intermediate median (`discogs_median`) across Discogs `price_suggestions`, Collection-home 1-tap **Fetch Missing Reference Values** backfill, Seller Settings `401` guidance, and safe bulk purchase-currency relabeling.
  - `v2.1.0` (`98a8f44`) — Full trilingual UI (`EN` / `ES` / `FR`) with `tests/i18nParity.test.tsx` 100% key parity enforcement.
  - `v2.0.0` (`561a4b9`) — Automated Discogs reference pricing (BYOK, direct browser CORS) + animated README demo GIFs.
  - `v1.11.0` (`4c4c276`) — Interactive SVG Donut charts + offline Natural Earth World Choropleth map (`world-atlas` + `d3-geo`).
  - `v1.10.0` (`d1ac8cc`) — Top-left hamburger navigation drawer (`☰`), About & Feedback page, and Dark / Daily (Light) / System theme switcher.
- **Next planned milestones:** Tracked in [ROADMAP.md](./ROADMAP.md) — start with remaining v1.x/v2.0 items (offline Workbox artwork caching, batch tracklist backfill, Wantlist / Grail Tracker, exact pressing/matrix picker, automated Treasure ROI scoring) or v2.5 DuckDB-WASM SQL explorer & BI starter notebooks.
