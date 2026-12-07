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

## Why This Exists

Hunting through secondhand vinyl bins and thrift-store CD racks is addictive—until you get home and realize you bought your second copy of an album you already own. Worse, vintage pressings from the 1950s–1970s rarely have barcodes, and record-store basements frequently have little or no cell reception.

**Hard Music Collection** solves these real-world constraints without paying for servers or managed databases:
- **Zero-latency offline duplicate checks** backed by `IndexedDB` (Dexie.js).
- **Dual camera capture:** hardware-accelerated barcode scanning (`BarcodeDetector` + `@zxing/browser` fallback) with `1080p` rear video, continuous autofocus, tap-to-refocus, hardware zoom controls (`1x / 2x / 3x` presets + slider for tiny barcodes), and flashlight toggle — plus **Gemini AI cover/label recognition (BYOK, `gemini-3.5-flash-lite` default)** supporting single or multi-record photos with a 1-by-1 import queue.
- **Official cover art, Vinyl side tracklists & on-demand lyrics:** automatically queries **Wikipedia (`en` → `es`, `origin=*`)** first for authentic original LP covers and **Side A / Side B** (or multi-LP **Side 1–4**) tracklists, gap-fills with **iTunes Search & Lookup API** (and MusicBrainz fallback), offers a visual **Cover Picker** (Wikipedia + iTunes + direct URL + compressed physical photo) and **AI back-cover/label tracklist photo scanning**, and loads **song lyrics on tap** via **LRCLIB** + **lyrics.ovh** ($0, no API key).
- **Zero-backend cloud sync:** synchronizes your collection to a single `hard-music-collection.json` file in your own **Google Drive** using the least-privilege `drive.file` OAuth scope and a deterministic Last-Write-Wins (LWW) + tombstone merge engine.
- **Built-in Analytics & Global Data Enrichment:** visualizes local collection KPIs (formats, genres, top artists, decades, Goldmine conditions, thrift stores, estimated gain) alongside **MusicBrainz global metadata** (artist countries & community genre tags), and exports denormalized 30-column **Analytics CSV** & **NDJSON (JSON Lines)** datasets engineered for Python/Pandas, DuckDB, BigQuery, or Power BI.
- **Instant Discogs treasure check:** 1-tap external Discogs search pre-filled with the scanned barcode, artist, album, and catalog number.
- **Bilingual UI:** runtime **English / Spanish (`EN` / `ES`)** toggle.

---

## Architecture Overview

```mermaid
flowchart TD
    UI["Mobile-First React PWA (EN / ES)"] --> Scanner["Camera Scanner"]
    UI --> Collection["Collection + Tracklist Detail"]
    UI --> DupEngine["3-Tier Duplicate Engine"]
    UI --> Stats["Analytics & Global Insights"]

    Scanner -->|Modern CDs & Vinyl| Barcode["BarcodeDetector / ZXing"]
    Scanner -->|Vintage Vinyl Covers| Gemini["Gemini Vision REST API (BYOK)"]

    Barcode -->|"Primary UPC + Tracklist (CORS: *)"| iTunes["iTunes Search & Lookup API"]
    Scanner -->|"Official 400x400 Cover + Tracklist"| iTunes
    Collection -->|"1-Tap Backfill & Tracklist Cache"| iTunes
    Barcode -->|Fallback Metadata| MB["MusicBrainz + Cover Art Archive"]
    Stats -->|"Artist Country & Global Tags"| MB

    DupEngine --> IDB[("Local IndexedDB (Dexie.js)")]
    Collection --> IDB
    Stats --> IDB
    UI -->|1-Tap Price Check| Discogs["Discogs Web Search"]

    IDB <-->|"LWW Merge + Tombstones (drive.file)"| GDrive["Google Drive JSON Sync"]
    IDB -->|"30-Column Analytics CSV / NDJSON"| BI["Python / DuckDB / Power BI"]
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
| **Barcode Scanning** | Native `BarcodeDetector` API + `@zxing/browser` fallback (`1080p`, continuous AF, tap-to-refocus, hardware zoom `1x–5x`, torch) |
| **AI Cover Recognition** | Gemini Vision REST API (`gemini-3.5-flash-lite` default, configurable model ID, supports `AQ.` & `AIza` keys) |
| **Album Metadata, Tracklists & Lyrics** | Wikipedia API (`en` → `es`, primary for LP covers & Side A/B / Side 1–4 tracklists) + iTunes Search & Lookup API (UPC barcode & gap-fill) + LRCLIB & lyrics.ovh (on-demand song lyrics, `CORS: *`) + MusicBrainz |
| **Cloud Backup & Sync** | Google Identity Services (OAuth 2.0) + Google Drive API v3 (`drive.file`) |
| **Testing & CI/CD** | Vitest (`8` suites / `31` tests), `fake-indexeddb`, GitHub Actions → GitHub Pages |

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

- **[PRD.md](./PRD.md)** — Product Requirements Document (v1.5 / Production v1.8 scope, user flows, data schema, and verified API decisions).
- **[IMPLEMENTATION_PLAN.md](./IMPLEMENTATION_PLAN.md)** — Phased engineering architecture, module breakdown, and risk mitigations.
- **[SETUP_GUIDE.md](./SETUP_GUIDE.md)** — Step-by-step instructions to deploy to GitHub Pages, configure your free Google Drive OAuth Web Client ID, set up a Gemini API key, and install/update the PWA on Android.
- **[ROADMAP.md](./ROADMAP.md)** — Planned post-v1 features (Discogs API pricing, Wantlist, DuckDB-WASM analytics, batch scanning, and multi-provider sync).
- **[AGENTS.md](./AGENTS.md)** — Persistent project memory, architectural invariants, and verified production gotchas for AI-assisted development sessions.

---

## License

Released under the [MIT License](./LICENSE).
