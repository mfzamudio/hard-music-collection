# Product Roadmap: Hard Music Collection

This roadmap tracks planned enhancements after the live **v1.8.0** release (`https://mzamudio.com/hard-music-collection/`), preserving our **$0/month** static-first, offline-first architecture wherever possible.

---

## v1.x — Near-Term Polish & Crate-Digging UX

- [x] **Cover Art Candidate Picker (Shipped in v1.4):** Visual grid of Wikipedia & iTunes cover candidates with editable search query, direct image URL input, compressed `300x300` custom physical sleeve photo fallback, and automatic tracklist sync on selection.
- [x] **Multi-Record AI Photo Detection (Shipped in v1.4):** Photograph multiple CDs/vinyls in a single frame; Gemini detects every visible release and provides a 1-by-1 import queue with live duplicate badges.
- [x] **AI Tracklist Photo Scanner (Shipped in v1.5):** Extract missing tracklists directly from photos of back covers or Side A / Side B vinyl labels with append-side support.
- [x] **Wikipedia-First Album Covers & Tracklists (Shipped in v1.6):** Query English & Spanish Wikipedia (`origin=*`) first for authentic original LP artwork and structured Side A/B tracklists, with iTunes gap-fill.
- [x] **On-Demand Song Lyrics & Vinyl Side Discrimination (Shipped in v1.7):** Tap any song in the tracklist to view lyrics via LRCLIB + lyrics.ovh ($0, `CORS: *`); discriminate Vinyl tracks by `Side A / Side B` (single LP) or `Side 1–4` (multi-LP / Box Sets) vs. `Disc 1 / Disc 2` for CDs.
- [x] **Barcode Scanner Autofocus & Hardware Zoom (Shipped in v1.8):** `1080p` rear camera capture with continuous autofocus, tap-to-refocus reticle, and hardware zoom controls (`1x` / `2x` / `3x` presets + continuous slider) for tiny CD/vinyl barcodes.
- [ ] **Offline Artwork Runtime Caching:** Add Workbox `CacheFirst` runtime caching rules for `is*-ssl.mzstatic.com` and `coverartarchive.org` so previously viewed album covers also render in Airplane Mode.
- [ ] **Batch Tracklist Backfill:** Extend the Collection/Stats backfill flow so records that already have covers can also batch-fetch missing tracklists in one tap.
- [ ] **Configurable Currency Selector:** Support `USD`, `CAD`, `EUR`, `GBP`, and `COP` in Settings instead of defaulting to `USD`.
- [ ] **Wantlist ("Grail Tracker"):** Add an `Owned` vs. `Wantlist` status so scanning a record on your Wantlist triggers a dedicated celebratory alert in-store.
- [ ] **Manual Barcode Typing Fallback:** Allow typing a damaged/scratched barcode directly on the Scan screen if the camera cannot read a torn sticker.

---

## v2.0 — Discogs API Integration & Automated Valuation

> **Architectural Prerequisite:** Verify Discogs API browser CORS and custom `User-Agent` behavior at implementation time. If direct browser `fetch` is blocked for marketplace endpoints, deploy a minimal free-tier serverless proxy (e.g., **Cloudflare Workers** free tier) to inject headers cleanly without storing user data.

- [ ] **Discogs Personal Access Token (BYOK):** Optional configuration in Settings to authenticate against Discogs API (`~60 req/min` authenticated — verify current limits in Discogs API docs).
- [ ] **Exact Pressing Identification:** Search by barcode, catalog number, and matrix/runout etching to identify exact country, year, and pressing variant.
- [ ] **In-App Marketplace Price Guide:** Fetch `lowest_price`, median sales price, and community `have` / `want` demand ratio right inside the Scan Result Card.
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
