# Setup & Deployment Guide

This guide walks through deploying **Hard Music Collection** to GitHub Pages for free ($0/month), enabling Google Drive cloud sync, configuring optional Gemini AI cover scanning, and installing the app on Android.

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
4. The workflow in `.github/workflows/deploy.yml` runs unit tests (`npm run test`), builds the PWA with the correct repository base path, and publishes it to:
   ```text
   https://<your-username>.github.io/hard-music-collection/
   ```
   > **Why HTTPS matters:** Android Chrome requires HTTPS (provided automatically by GitHub Pages) to grant rear camera permissions and install the offline Service Worker.

---

## 2. Configure Google Drive Sync (Free, One-Time Setup)

Google Drive sync stores a single `hard-music-collection.json` file in your personal Google Drive using the restricted `drive.file` scope (the app cannot see any other files in your Drive).

> **Note:** Exact Google Cloud Console menu labels and OAuth policies can evolve over time; verify current screens in [Google Cloud Console](https://console.cloud.google.com/) if any label differs slightly.

1. Go to [Google Cloud Console](https://console.cloud.google.com/) and create a new project (e.g., `hard-music-collection`).
2. Navigate to **APIs & Services → Library**, search for **Google Drive API**, and click **Enable**.
3. Navigate to **APIs & Services → OAuth consent screen** (or **Google Auth Platform**):
   - Choose **External** user type.
   - Fill in App Name (`Hard Music Collection`) and your email.
   - Under **Scopes**, add `https://www.googleapis.com/auth/drive.file`.
   - Keep publishing status as **Testing** (no Google app verification required for personal use) and add **your own Gmail address** under **Test users**.
4. Navigate to **APIs & Services → Credentials → Create Credentials → OAuth client ID**:
   - Application type: **Web application**.
   - **Authorized JavaScript origins:** add both:
     - `https://<your-username>.github.io` *(origin only — no trailing slash or repo path)*
     - `http://localhost:5173` *(optional, for local testing)*
   - Click **Create** and copy your **Client ID** (`xxxx.apps.googleusercontent.com`).
5. **Connect in the app:**
   - Open the app → **Settings → Google Drive Cloud Sync**, paste your Web Client ID, and tap **Connect Google Drive**.
   - *(Optional)* To pre-fill the public Web Client ID across all your devices automatically, add a GitHub Repository Variable named `VITE_GOOGLE_CLIENT_ID` under **GitHub Repo → Settings → Secrets and variables → Actions → Variables**.

> **Token Lifetime Note:** In 100% static browser apps without a backend server, Google Identity Services access tokens expire after ~1 hour. Whenever prompted, tap the **Reconnect Drive** pill in the header to re-authorize in one tap; all offline changes remain safely queued in `IndexedDB`.

---

## 3. Configure Gemini AI Cover Scanner (Optional — For Vintage Vinyl Without Barcodes)

1. Open [Google AI Studio](https://aistudio.google.com/) and create an API key (verify current free-tier rate limits and terms in Google AI Studio documentation).
2. In the app, go to **Settings → Gemini AI Cover Scanner (BYOK)**.
3. Paste your API key (saved strictly in your device's local browser storage — never uploaded to GitHub).
4. Verify or edit the **Gemini Model ID** (default: `gemini-3.5-flash-lite`; editable anytime if Google updates model IDs).
5. Tap **Test Connection** to confirm it works.

---

## 4. Install as an App on Android

1. Open `https://<your-username>.github.io/hard-music-collection/` in **Google Chrome on Android**.
2. Tap Chrome's menu (**⋮**) → **Add to Home screen** → **Install** (or accept Chrome's install banner).
3. Launch **Hard Music** from your Android home screen — it runs fullscreen in `standalone` mode like a native app and works offline in Airplane Mode.
