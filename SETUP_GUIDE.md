# Setup & Deployment Guide

This guide walks through deploying **Hard Music Collection** to GitHub Pages for free ($0/month), enabling Google Drive cloud sync, configuring optional Gemini AI cover scanning, and installing/updating the app on Android.

---

## 1. Deploy to GitHub Pages (Automated via GitHub Actions)

1. Initialize Git locally and push this repository to your GitHub account (e.g., `hard-music-collection`):
   ```bash
   git init -b main
   git add .
   git commit -m "feat: initial v1 Hard Music Collection PWA"
   git remote add origin https://github.com/<your-username>/hard-music-collection.git
   git push -u origin main
   ```
2. On GitHub, open **Settings → Pages**.
3. Under **Build and deployment → Source**, select **GitHub Actions**.
4. The workflow in `.github/workflows/deploy.yml` runs unit tests (`npm run test`), builds the PWA with the correct repository base path (`/${repo}/`), and publishes it to:
   - Default GitHub Pages URL: `https://<your-username>.github.io/hard-music-collection/`
   - Or, if your GitHub Pages user site has a custom domain (such as `https://mzamudio.com`), it deploys automatically to `https://<your-domain>/hard-music-collection/`.
   > **Why HTTPS matters:** Android Chrome requires HTTPS (provided automatically by GitHub Pages) to grant rear camera permissions and install the offline Service Worker.

---

## 2. Configure Google Drive Sync (Free, One-Time Setup)

Google Drive sync stores a single `hard-music-collection.json` file in your personal Google Drive using the restricted `drive.file` scope (the app cannot see any other files in your Drive).

> **Note:** Google Cloud Console has migrated OAuth settings under **Google Auth Platform** (previously **APIs & Services → OAuth consent screen / Credentials**). Both menu paths are listed below.

1. Go to [Google Cloud Console](https://console.cloud.google.com/) and create a new project (e.g., `hard-music-collection`) without billing attached.
2. Navigate to **APIs & Services → Library**, search for **Google Drive API**, and click **Enable**.
3. Navigate to **Google Auth Platform** *(or **APIs & Services → OAuth consent screen**)*:
   - **Branding:** Set App Name (`Hard Music Collection`) and your Gmail address for support/developer contact.
   - **Audience:** Choose **External** user type and keep publishing status in **Testing** (no Google app verification required for personal use).
   - **Test users (Required!):** Under **Audience → Test users**, click **+ Add users** and add your own Gmail address. *(Skipping this causes `Error 403: access_denied`.)*
   - **Data Access / Scopes:** Add `https://www.googleapis.com/auth/drive.file`.
4. Navigate to **Google Auth Platform → Clients → Create client** *(or **APIs & Services → Credentials → Create Credentials → OAuth client ID**)*:
   - **Application type:** **Web application** *(must be Web application, not Android or Desktop)*.
   - **Authorized JavaScript origins:** add every origin where you open the app *(origin only — no trailing slash `/` and no `/hard-music-collection` path)*:
     - `https://<your-custom-domain>` (e.g., `https://mzamudio.com` and `https://www.mzamudio.com` if applicable)
     - `https://<your-username>.github.io`
     - `http://localhost:5173` *(optional, for local dev)*
   - Leave *Authorized redirect URIs* empty.
   - Click **Create** and copy the full **Client ID** using the copy button (ends in `.apps.googleusercontent.com`).
5. **Connect in the app:**
   - Open the app → **Settings → Google Drive Cloud Sync**, paste your Web Client ID (no `https://` prefix — the app also strips accidental `https://` and spaces automatically), and tap **Connect Google Drive**.
   - On Google's *"Google hasn't verified this app"* screen (expected in *Testing* mode), tap **Continue** and approve the `drive.file` scope.
   - *(Optional)* To pre-fill the public Web Client ID across all your devices automatically, add a GitHub Repository Variable named `VITE_GOOGLE_CLIENT_ID` under **GitHub Repo → Settings → Secrets and variables → Actions → Variables**.

> **Token Lifetime Note:** In 100% static browser apps without a backend server, Google Identity Services access tokens expire after ~1 hour. Whenever prompted, tap the **Reconnect Drive** pill in the header to re-authorize in one tap; all offline changes remain safely queued in `IndexedDB`.

---

## 3. Configure Gemini AI Cover Scanner (Optional — For Vintage Vinyl Without Barcodes)

1. Open [Google AI Studio](https://aistudio.google.com/apikey) and click **Create API key** in a **Free tier** project (no billing/credit card required for $0 cost).
2. Click the explicit **Copy** button to grab the full key (newer Google keys start with `AQ.Ab...`; legacy keys start with `AIza...` — both work).
3. *(Recommended security step)* In [Google Cloud Console Credentials](https://console.cloud.google.com/apis/credentials), restrict your API key:
   - **Website (HTTP referrer) restriction:** `https://<your-domain>/*`
   - **API restriction:** **Generative Language API** only.
4. In the app, go to **Settings → Gemini AI Cover Scanner (BYOK)**:
   - Paste your API key (stored strictly in local browser storage on your device — never committed to GitHub or synced to Google Drive).
   - Verify or edit the **Gemini Model ID** (default: `gemini-3.5-flash-lite`; editable anytime if Google updates or deprecates models).
   - Tap **Test Connection** to verify and save.

---

## 4. Configure Automated Reference Pricing (Discogs BYOK — Free)

**Hard Music Collection v2.0+** calls `api.discogs.com` directly from your browser (`CORS: *`, $0/month, no proxy server required) to auto-populate market reference prices during scanning and batch valuation.

1. Log into your free Discogs account and open [Discogs Developer Settings](https://www.discogs.com/settings/developers).
2. Click **Generate new token** and copy your Personal Access Token.
3. *(Optional, for condition-graded median prices)* In your Discogs account **Seller Settings**, set your preferred currency (e.g., `USD`) so Discogs enables `/marketplace/price_suggestions` (if unset, the app automatically falls back to `/marketplace/stats` `lowest_price`).
4. In the app, go to **Settings → Discogs Reference Pricing (BYOK)**:
   - Paste your token (stored strictly in local browser storage on your device — never committed or synced).
   - Leave the API Base URL at its default (`https://api.discogs.com`), or point it to a custom Cloudflare Worker proxy if ever needed.
   - Tap **Test Connection** to verify and save.
5. **Valuing Existing Records:** Open the **Stats** tab and tap **Fetch Missing Prices** under **Automated Reference Valuation (Discogs)** to populate reference values across your collection safely within Discogs' 60 req/min rate limit.

---

## 5. Install & Update the PWA on Android

1. Open your deployed HTTPS URL (e.g., `https://mzamudio.com/hard-music-collection/`) in **Google Chrome on Android**.
2. Tap Chrome's menu (**⋮**) → **Add to Home screen** → **Install** (or accept Chrome's install banner).
3. Launch **Hard Music** from your Android home screen — it runs fullscreen in `standalone` mode like a native app and works offline in Airplane Mode.
4. **Automatic Updates (No Reinstall Needed):** Because Workbox is configured with `autoUpdate`, new deployments download silently in the background when you open the app online. Simply close the app from Android recent apps and reopen it to load the newest version — your local `IndexedDB` inventory and settings remain intact.
5. **Populating Covers & Tracklists on Existing Records:**
   - Tap **Fetch Missing Covers** in the **Collection** tab to batch-populate official `400x400` cover art, genres, and tracklists for older records.
   - Tapping any record opens its detail view and automatically fetches & caches its **Tracklist** offline if not already stored.
