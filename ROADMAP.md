# Product Roadmap: Hard Music Collection

This roadmap tracks planned enhancements after the live **v2.3.0** release (`https://mzamudio.com/hard-music-collection/`), preserving our **$0/month** static-first, offline-first architecture wherever possible.

---

## v1.9 — Resilient AI Scanning, Faster Entry & Gallery Grid (Shipped in v1.9.0)

- [x] **Retry Failed AI Image Scans Without Retaking Photo:** Preserve the captured image (and compressed payload) in memory on Gemini API errors (e.g., `429`/`503` high-demand capacity errors) for both Cover AI Scanning (`CoverAIScanner`) and Tracklist AI Scanning (`ItemDetailModal`), showing the photo thumbnail with **Retry** and **Retake Photo** actions.
- [x] **Promoted Quick-Entry Fields on Initial Form:** Move high-frequency crate-digging fields — **Purchase Price**, **Store Name**, and **Media Condition** — out of the collapsible "More Details" drawer in `ItemForm` so they are immediately accessible when scanning or adding a record.
- [x] **2-Column Large Cover Grid (Collection Home):** Switch the default Collection home layout to a **2-column** (`sm:grid-cols-3`) visual gallery with large square album covers (`aspect-square`) and key metadata below each sleeve, plus a persisted **Grid / List** view toggle.

---

## v1.10 — Navigation Drawer, Theme Switcher & About Page (Shipped in v1.10.0)

- [x] **Top-Left Hamburger Navigation Drawer:** Add a standard `☰` menu button on the **top-left** of the header opening a slide-over navigation drawer (including all main views + **About**), while preserving the existing 5-icon bottom tab bar.
- [x] **About & Feedback Page:** Add a state-driven `about` view (accessible from the hamburger drawer) displaying publisher details (Mario Zamudio), app version, website (`https://mzamudio.com`), GitHub repository (`https://github.com/mfzamudio/hard-music-collection`), and direct feedback channels (GitHub Issues + `mailto:mzamudio+hardmusiccollection@gmail.com`).
- [x] **Dark / Light / System Theme Selector:** Add a theme switcher button next to the language (`EN`/`ES`) toggle in the header cycling/selecting **Dark**, **Light (Daily)**, and **System (Device)** modes with full Tailwind v4 light/dark contrast support across all pages and modals.

---

## v1.11 — Visual Analytics (Pie/Donut Charts & World Map) (Shipped in v1.11.0)

- [x] **Interactive SVG Pie / Donut Charts:** Add zero-bloat, theme-aware interactive donut charts in `StatsPage` for **Format Split (Vinyl vs. CD)**, **Top Genres**, and **Condition / Store** breakdowns.
- [x] **Offline World Choropleth Map (Artist Origin):** Expose the full (uncapped) `artistCountry` distribution from `analyticsEngine.ts` and render an offline SVG world map highlighting artist origins enriched via MusicBrainz, with tap tooltips and a 1-tap enrichment CTA when data is missing.

---

## v1.x — Additional Crate-Digging Polish (Backlog)

- [x] **Cover Art Candidate Picker (Shipped in v1.4):** Visual grid of Wikipedia & iTunes cover candidates with editable search query, direct image URL input, compressed `300x300` custom physical sleeve photo fallback, and automatic tracklist sync on selection.
- [x] **Multi-Record AI Photo Detection (Shipped in v1.4):** Photograph multiple CDs/vinyls in a single frame; Gemini detects every visible release and provides a 1-by-1 import queue with live duplicate badges.
- [x] **AI Tracklist Photo Scanner (Shipped in v1.5):** Extract missing tracklists directly from photos of back covers or Side A / Side B vinyl labels with append-side support.
- [x] **Wikipedia-First Album Covers & Tracklists (Shipped in v1.6):** Query English & Spanish Wikipedia (`origin=*`) first for authentic original LP artwork and structured Side A/B tracklists, with iTunes gap-fill.
- [x] **On-Demand Song Lyrics & Vinyl Side Discrimination (Shipped in v1.7):** Tap any song in the tracklist to view lyrics via LRCLIB + lyrics.ovh ($0, `CORS: *`); discriminate Vinyl tracks by `Side A / Side B` (single LP) or `Side 1–4` (multi-LP / Box Sets) vs. `Disc 1 / Disc 2` for CDs.
- [x] **Barcode Scanner Autofocus & Hardware Zoom (Shipped in v1.8):** `1080p` rear camera capture with continuous autofocus, tap-to-refocus reticle, and hardware zoom controls (`1x` / `2x` / `3x` presets + continuous slider) for tiny CD/vinyl barcodes.
- [ ] **Offline Artwork Runtime Caching:** Add Workbox `CacheFirst` runtime caching rules for `is*-ssl.mzstatic.com` and `coverartarchive.org` so previously viewed album covers also render in Airplane Mode.
- [ ] **Batch Tracklist Backfill:** Extend the Collection/Stats backfill flow so records that already have covers can also batch-fetch missing tracklists in one tap.
- [x] **Configurable Multi-Currency Selector (Shipped in v2.2.0):** Supports all 12 Discogs currencies (`CAD`, `USD`, `EUR`, `GBP`, `MXN`, `AUD`, `JPY`, `CHF`, `BRL`, `NZD`, `SEK`, `ZAR`) with cached daily ECB FX rates (`api.frankfurter.dev`), per-item purchase currency, and safe 1-tap bulk currency relabeling for existing records.
- [ ] **Wantlist ("Grail Tracker"):** Add an `Owned` vs. `Wantlist` status so scanning a record on your Wantlist triggers a dedicated celebratory alert in-store.
- [x] **Manual Barcode Typing Fallback (Shipped in v1.9.1):** Allow typing a damaged/scratched barcode directly on the Scan screen if the camera cannot read a torn sticker.

---

## v2.0 — Discogs API Integration & Automated Reference Valuation (Core Shipped in v2.0.0)

> **Verified Live (v2.0.0):** `api.discogs.com` returns `OPTIONS 204` with `Access-Control-Allow-Origin: *` and allows `Authorization: Discogs token=...` directly from browser clients on `https://mzamudio.com` — zero proxy server required by default, with an optional Base URL override in Settings if a Cloudflare Worker proxy is ever needed.

- [x] **Discogs Personal Access Token (BYOK) (Shipped in v2.0.0):** Optional configuration in Settings with live **Test Connection** (`~60 req/min` authenticated), stored strictly in local device storage.
- [x] **Automated Reference Price Lookup (with Optional Manual Override) (Shipped in v2.0.0):** Auto-populates `estimatedValue` from Discogs `/marketplace/price_suggestions` (Goldmine condition-graded median, dynamically updating when condition changes) with automatic `/marketplace/stats` (`lowest_price` + `num_for_sale`) fallback during barcode/AI scanning, 1-tap refresh in Detail modal, and throttled batch backfill in Stats — while keeping an optional manual override for rare or unlisted pressings.
- [x] **In-App Marketplace Price Guide (Shipped in v2.0.0):** Displays `lowest_price`, `num_for_sale`, and community `have` / `want` demand ratio inside `ItemForm` and `ItemDetailModal`.
- [x] **Trilingual UI Parity `EN / ES / FR` (Shipped in v2.1.0):** Full French dictionary (`fr.json`), browser auto-detection, header cycle (`EN`→`ES`→`FR`), localized vinyl side headers (`Face A`/`Face B`, `Disque`), and French world map country names enforced by `tests/i18nParity.test.tsx`.
- [x] **Multi-Currency, Intermediate Median Valuation & Collection Backfill (Shipped in v2.2.0):** Statistical median (`discogs_median`) across Discogs Goldmine `price_suggestions` when ungraded, `curr_abbr` currency queries + cached daily ECB FX conversion (`api.frankfurter.dev`), prominent 1-tap **Fetch Missing Reference Values** button on Collection home, Seller Settings `401` guidance, and safe bulk purchase-currency relabeling in Settings.
- [x] **Interactive Filtered Inventory KPIs, Dual-Price Cards & Masked Settings Credentials (Shipped in v2.2.1–v2.2.2):** Side-by-side **Spent** & **Ref. Value** cards on Collection home that dynamically filter when tapping **Total / Vinyls / CDs**, paid + reference prices displayed on every grid & list card, playable-grade Discogs median (`VG`/`VG+`/`NM`), live Seller Settings test diagnostic, and masked credential inputs (`type="password"`) with independent show/hide eye toggles in Settings.
- [x] **In-App Help & FAQ Page + Always-Accessible `?` Icon (Shipped in v2.3.0):** Sticky top-right `?` help icon, hamburger drawer & Settings shortcut opening a trilingual (`EN`/`ES`/`FR`) Help & FAQ view with step-by-step BYOK token setup guides (Discogs PAT + Seller Settings/PayPal, Gemini AI, Google Drive OAuth, Multi-Currency) and interactive FAQs, mirrored in `README.md` & `SETUP_GUIDE.md`.
- [ ] **Exact Pressing Identification (Matrix/Runout):** Deepen pressing selection using matrix/runout etching and country/pressing picker UI.
- [ ] **Automated "Treasure" Scoring:** Flag high-value finds automatically when Discogs market value significantly exceeds the thrift-store sticker price (`estimatedRoiPct >= userThreshold`).
- [ ] **Two-Way Discogs Collection Import/Sync (Optional):** Import an existing Discogs collection into `IndexedDB` and optionally push new scans back to Discogs.

---

## v2.5 — Advanced Data Analytics & BI Portfolio Showcase

- [ ] **In-Browser SQL Explorer (DuckDB-WASM):** Query your local vinyl/CD collection directly inside the PWA with SQL (e.g., ROI by thrift store, decade diversity index, label concentration) — zero backend, 100% client-side.
- [ ] **Starter Analytics Notebooks & BI Templates (`analytics/`):** Add reproducible starter templates demonstrating ingestion of the exported 30-column `.ndjson` / `.csv` files in:
  - Python (`Polars` / `Pandas` + `Plotly` Jupyter notebook)
  - DuckDB SQL scripts (`read_ndjson_auto`)
  - Power BI / Looker Studio schema guide
- [ ] **Interactive Time-Series Charts:** Monthly spending vs. estimated portfolio value growth, acquisition velocity, and artist/genre heatmaps.
- [ ] **Smart Deduplication & Data Quality Audit:** Surface records missing year, catalog #, condition, or purchase price with quick inline cleanup.

---

## v3.0 — Power Collector Mode & Multi-Provider Sync

- [ ] **Batch Shelf-Scanning Mode:** Continuous rapid-fire scanning mode (auto-save after brief confirmation) for cataloging hundreds of existing home records quickly.
- [ ] **Alternative Cloud Sync Provider (Private GitHub Repo):** Optional sync adapter writing `collection.json` to a user-owned private GitHub repository via Fine-Grained PAT (provides free Git commit version history and eliminates ~1h OAuth token expiry).
- [ ] **Vinyl Listening Log ("Spin Tracker"):** Track play counts and last-played dates to discover neglected gems in your shelves.
- [ ] **Listening Room / Shelf Location Tagging:** Tag physical storage locations (e.g., `Kallax A2`, `CD Binder 3`) for quick physical retrieval.
