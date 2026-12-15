# Hard Music Collection

> An offline-first Android Progressive Web App (PWA) for Vinyl and CD crate-diggers — scan barcodes or vintage album covers, stop buying duplicates in thrift stores, browse album tracklists, analyze your collection, verify market value on Discogs, and sync to Google Drive at **$0/month** infrastructure cost.

**Live PWA Demo:** [https://mzamudio.com/hard-music-collection/](https://mzamudio.com/hard-music-collection/)

![CI & Deploy](https://github.com/mfzamudio/hard-music-collection/actions/workflows/deploy.yml/badge.svg)
![React](https://img.shields.io/badge/React-19-18181b?logo=react&logoColor=61dafb)
![TypeScript](https://img.shields.io/badge/TypeScript-5-18181b?logo=typescript&logoColor=3178c6)
![Vite PWA](https://img.shields.io/badge/Vite-PWA-18181b?logo=vite&logoColor=f59e0b)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-18181b?logo=tailwindcss&logoColor=38bdf8)
![License: MIT](https://img.shields.io/badge/License-MIT-f59e0b)

---

## App Preview

| Collection, Filtered KPIs, Dual Prices & EN/ES/FR | Quick Entry, Duplicates, Multi-Currency & Settings | Visual Analytics (CAD), Donuts & World Map |
| :---: | :---: | :---: |
| ![Collection gallery with dual prices, clickable Vinyl/CD Spent & Ref. Value KPIs, tracklist detail, Daily light theme, EN/ES/FR toggle and navigation drawer](./docs/media/collection-and-theme.gif) | ![Quick-entry form with CAD currency selector, live duplicate alerts, multi-currency ECB FX settings and masked credentials with eye toggles](./docs/media/quick-entry-and-duplicates.gif) | ![CAD portfolio KPIs, interactive Donut charts and offline Natural Earth world choropleth map](./docs/media/visual-analytics.gif) |

---

## Why This Exists

Hunting through secondhand vinyl bins and thrift-store CD racks is addictive—until you get home and realize you bought your second copy of an album you already own. Worse, vintage pressings from the 1950s–1970s rarely have barcodes, and record-store basements frequently have little or no cell reception.

**Hard Music Collection** solves these real-world constraints without paying for servers or managed databases:
- **Zero-latency offline duplicate checks** backed by `IndexedDB` (Dexie.js).
- **Dual camera capture:** hybrid barcode scanning (`BarcodeDetector` + `@zxing/browser` `TRY_HARDER` center-ROI co-decoder) with `1080p` rear video, combined autofocus+zoom+torch constraints (`1x–4x` presets + slider with auto AF re-lock), multi-lens switcher, flashlight toggle, and manual barcode typing fallback — plus **Gemini AI cover/label recognition (BYOK, `gemini-3.5-flash-lite` default)** supporting single or multi-record photos with a 1-by-1 import queue and **1-tap retry of the same photo** on transient API capacity errors.
- **Crate-digging gallery, dual-price cards & interactive KPIs:** **2-column large cover gallery** on the Collection home (with persisted Grid/List toggle) showing both **Price Paid** and **Reference Value** on each card, **clickable Total / Vinyls / CDs stat cards** that filter both the list and side-by-side **Spent** & **Ref. Value** totals, 1-tap **Fetch Missing Covers** and **Fetch Missing Reference Values** banners, and promoted quick-entry fields (**Purchase Price + Currency**, **Store**, **Media Condition**) immediately visible on the initial form.
- **Official cover art, Vinyl side tracklists & on-demand lyrics:** automatically queries **Wikipedia (`en` → `es`, `origin=*`)** first for authentic original LP covers and **Side A / Side B** (or multi-LP **Side 1–4**) tracklists, gap-fills with **iTunes Search & Lookup API** (and MusicBrainz fallback), offers a visual **Cover Picker** (Wikipedia + iTunes + direct URL + compressed physical photo) and **AI back-cover/label tracklist photo scanning** (with same-photo retry), and loads **song lyrics on tap** via **LRCLIB** + **lyrics.ovh** ($0, no API key).
- **Zero-backend cloud sync:** synchronizes your collection to a single `hard-music-collection.json` file in your own **Google Drive** using the least-privilege `drive.file` OAuth scope and a deterministic Last-Write-Wins (LWW) + tombstone merge engine.
- **Built-in Visual Analytics & Global Data Enrichment:** visualizes local collection KPIs (multi-currency normalized via cached daily ECB FX rates) with **interactive SVG Pie/Donut charts** (Format, Genres, Condition, Stores), an **offline Natural Earth World Choropleth Map** of MusicBrainz artist origins (`artistCountry`), decade/artist breakdowns, and exports denormalized **Analytics CSV** & **NDJSON (JSON Lines)** datasets engineered for Python/Pandas, DuckDB, BigQuery, or Power BI.
- **Automated Discogs reference pricing & Multi-Currency (BYOK, $0 direct CORS):** supports all **12 Discogs currencies** (`CAD`, `USD`, `EUR`, `GBP`, `MXN`, `AUD`, `JPY`, `CHF`, `BRL`, `NZD`, `SEK`, `ZAR`) with cached daily ECB FX conversion (`api.frankfurter.dev`, $0, no API key) and safe 1-tap currency relabeling for existing records. Auto-populates intermediate **median** (`discogs_median`) or Goldmine condition-graded (`discogs_suggested`) values from `/marketplace/price_suggestions` with automatic `/marketplace/stats?curr_abbr=...` (`lowest_price` + `num_for_sale`) fallback, 1-tap backfill on both Collection home & Stats, and optional manual override.
- **Mobile Navigation, Theme, Help & Multilingual UI:** 5-icon bottom bar + top-left **hamburger navigation drawer (`☰`)**, always-accessible **`?` Help & FAQ** page (in-app token setup guides + FAQ), dedicated **About & Feedback** view, **Dark / Daily (Light) / System** theme switcher, **masked credential inputs with show/hide eye toggles** in Settings, and runtime **English / Spanish / French (`EN` / `ES` / `FR`)** language selector.

---

## Architecture Overview

```mermaid
flowchart TD
    UI["Mobile-First React PWA (EN / ES / FR)"] --> Scanner["Camera Scanner"]
    UI --> Collection["Collection + Dual-Price Cards + Tracklists"]
    UI --> DupEngine["3-Tier Duplicate Engine"]
    UI --> Stats["Visual Analytics & World Map"]

    Scanner -->|Modern CDs & Vinyl| Barcode["BarcodeDetector / ZXing"]
    Scanner -->|Vintage Vinyl Covers| Gemini["Gemini Vision REST API (BYOK)"]

    Barcode -->|"Primary UPC + Tracklist (CORS: *)"| iTunes["iTunes Search & Lookup API"]
    Scanner -->|"Authentic LP Cover + Side A/B"| Wiki["Wikipedia API (en → es)"]
    Collection -->|"1-Tap Cover & Price Backfills"| Wiki
    Barcode -->|Fallback Metadata| MB["MusicBrainz + Cover Art Archive"]
    Stats -->|"Artist Country & Global Tags"| MB

    DupEngine --> IDB[("Local IndexedDB (Dexie.js)")]
    Collection --> IDB
    Stats --> IDB
    UI -->|"Median / Condition Valuation (BYOK)"| Discogs["Discogs API + Frankfurter ECB FX"]

    IDB <-->|"LWW Merge + Tombstones (drive.file)"| GDrive["Google Drive JSON Sync"]
    IDB -->|"Analytics CSV / NDJSON"| BI["Python / DuckDB / Power BI"]
    IDB <-->|"Portable Backup"| Export["JSON / CSV Export & Import"]
```

### Duplicate Detection Engine (3 Priority Tiers)
1. **Exact Barcode Match:** normalizes digits and resolves **UPC-A (12-digit) ↔ EAN-13 (leading `0` + 12-digit)** equivalences.
2. **Exact Catalog Number Match:** strips punctuation/spacing (e.g., `SHVL-804` matches `SHVL 804`) for vintage records without barcodes.
3. **Normalized Artist + Title Match:** strips diacritics, punctuation, ampersands, and leading `"The"`, combined with Jaccard token similarity. Alerts clearly distinguish **exact same-format duplicates** from **owned-in-another-format** matches (e.g., owning the CD when holding the Vinyl LP).

### Offline-First Google Drive Sync
- Every local write commits immediately to `IndexedDB` so scanning, browsing, and viewing cached tracklists work in **Airplane Mode**.
- Syncing merges local and remote records by `id` using `updatedAt` timestamps and `deletedAt` soft-delete tombstones, preventing deleted records from resurrecting across devices.
- Uses strictly `https://www.googleapis.com/auth/drive.file` so the app can only read and write its own `hard-music-collection.json` file.

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Framework** | React 19, TypeScript, Vite |
| **Styling & Icons** | Tailwind CSS v4, `lucide-react` |
| **PWA / Offline** | `vite-plugin-pwa` (Workbox `autoUpdate`, Android standalone manifest) |
| **Local Persistence** | `IndexedDB` via `Dexie.js` & `dexie-react-hooks` |
| **Barcode Scanning** | Hybrid native `BarcodeDetector` API + `@zxing/browser` (`TRY_HARDER` center-ROI, `1080p`, combined AF+zoom `1x–4x`+torch constraints, lens switcher, manual fallback) |
| **AI Cover Recognition** | Gemini Vision REST API (`gemini-3.5-flash-lite` default, configurable model ID, supports `AQ.` & `AIza` keys, 1-tap same-photo retry) |
| **Album Metadata, Tracklists & Lyrics** | Wikipedia API (`en` → `es`, primary for LP covers & Side A/B / Side 1–4 tracklists) + iTunes Search & Lookup API (UPC barcode & gap-fill) + LRCLIB & lyrics.ovh (on-demand song lyrics, `CORS: *`) + MusicBrainz |
| **Visual Analytics & Maps** | Custom SVG Donut/Pie charts + offline Natural Earth World Choropleth map (`d3-geo`, `topojson-client`, `world-atlas`) |
| **Reference Valuation & Multi-Currency** | Direct Discogs API (`CORS: *`, BYOK Personal Access Token, statistical intermediate median + condition-graded `price_suggestions` + `marketplace/stats?curr_abbr=...` fallback) + 12 currencies with cached daily ECB FX (`api.frankfurter.dev`, $0) |
| **Cloud Backup & Sync** | Google Identity Services (OAuth 2.0) + Google Drive API v3 (`drive.file`) |
| **Testing & CI/CD** | Vitest (`15` suites / `65` tests), `@testing-library/react`, `fake-indexeddb`, GitHub Actions → GitHub Pages |

---

## Configuration & Free API Tokens (BYOK — $0/month)

Barcode scanning, local `IndexedDB` inventory, offline duplicate detection, Wikipedia/iTunes covers & tracklists, and song lyrics work **out of the box with zero keys**. The optional features below use your own free keys stored strictly in local device storage (masked by default in **Settings**, never synced to Drive or committed to GitHub — and also documented inside the app's **`?` Help & FAQ** view):

| Feature | Where to Get It | Key Steps |
| :--- | :--- | :--- |
| **Discogs Reference Pricing** | [Discogs Developer Settings](https://www.discogs.com/settings/developers) & [Seller Settings](https://www.discogs.com/settings/seller) | 1. Generate a free **Personal Access Token** and paste it in **Settings → Discogs Reference Pricing**.<br>2. **Important for intermediate/median prices:** Discogs API restricts `/marketplace/price_suggestions` (Goldmine `VG+` median & graded prices) until your **Seller Settings** profile is complete and verified (Hobby/Business seller, name/address, verified PayPal, listing currency, and Seller Policy — $0, no need to list anything for sale). Without Seller Settings, Discogs only returns `Discogs Lowest` (cheapest active listing excluding shipping).<br>3. Tap **Test Connection** in Settings to verify intermediate prices are active, then tap **Fetch Missing Reference Values** (Collection) or **Refresh All Prices** (Stats). |
| **Gemini AI Cover & Tracklist Scanner** | [Google AI Studio](https://aistudio.google.com/apikey) | 1. Create a free-tier API key (`AQ.Ab...` or `AIza...`).<br>2. Paste in **Settings → Gemini AI Cover Scanner** (default model `gemini-3.5-flash-lite`, editable anytime) and tap **Test Connection**. |
| **Google Drive Cloud Sync** | [Google Cloud Console](https://console.cloud.google.com/) | 1. Create a free project (no billing) and enable **Google Drive API**.<br>2. Under **Google Auth Platform**, set **External / Testing**, add your Gmail under **Audience → Test users**, and add restricted scope `https://www.googleapis.com/auth/drive.file`.<br>3. Create a **Web application** OAuth Client ID with Authorized JS Origin `https://mzamudio.com` (or your GitHub Pages origin, no trailing slash).<br>4. Paste the `.apps.googleusercontent.com` Client ID in **Settings** and tap **Connect Google Drive**. |
| **Multi-Currency (`CAD`, `USD`, `EUR` + 9 more)** | Built-in (**Settings → Currency**) | Pick any of the 12 Discogs currencies; daily ECB FX rates (`api.frankfurter.dev`, $0, cached 24h) convert mixed currencies automatically. Use **Apply Currency Tag to Existing Records** to relabel legacy USD-tagged purchase prices safely without modifying amounts. |

> See **[SETUP_GUIDE.md](./SETUP_GUIDE.md)** for complete step-by-step instructions and Android PWA installation/update tips.

---

## Quick Start (Local Development)

### Prerequisites
- Node.js `>= 20` and npm

### Commands

```bash
# 1. Install dependencies
npm install

# 2. Start local dev server
npm run dev

# 3. Run automated unit tests
npm run test

# 4. Type-check and create production PWA build
npm run build

# 5. Preview the production build locally
npm run preview
```

---

## Documentation

- **[PRD.md](./PRD.md)** — Product Requirements Document (v2.2 / Production v2.2.1 scope, user flows, data schema, and verified API decisions).
- **[IMPLEMENTATION_PLAN.md](./IMPLEMENTATION_PLAN.md)** — Phased engineering architecture, module breakdown, and risk mitigations.
- **[SETUP_GUIDE.md](./SETUP_GUIDE.md)** — Step-by-step instructions to deploy to GitHub Pages, configure your free Google Drive OAuth Web Client ID, set up a Gemini API key, and install/update the PWA on Android.
- **[ROADMAP.md](./ROADMAP.md)** — Planned post-v1 features (Discogs API pricing, Wantlist, DuckDB-WASM analytics, batch scanning, and multi-provider sync).
- **[AGENTS.md](./AGENTS.md)** — Persistent project memory, architectural invariants, and verified production gotchas for AI-assisted development sessions.

---

## License

Released under the [MIT License](./LICENSE).
