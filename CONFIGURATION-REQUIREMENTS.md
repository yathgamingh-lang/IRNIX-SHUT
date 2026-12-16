# IRNIX SHUT — Configuration & Build Requirements

Follow these exact configuration steps after deploying or importing `IRNIX-SHUT-Repaired-Complete-Source.zip` so Email/Password Signup, Login, Password Reset, AI features, Live Weather, and Native Release Builds operate end-to-end.

---

## 1. Firebase Console Setup (Required for Both CAPITAL & RIVALRI)

Current Firebase project configured in `firebase-applet-config.json`:
- **Project ID:** `fleet-jigsaw-dc70r`
- **Auth Domain:** `fleet-jigsaw-dc70r.firebaseapp.com`

### Mandatory Actions in Firebase Console
1. **Enable Email/Password Sign-In:**
   - Open Firebase Console -> **Authentication** -> **Sign-in method** -> **Add new provider** -> **Email/Password** -> toggle **Enable** -> **Save**.
   - Without this provider enabled, Firebase returns `OPERATION_NOT_ALLOWED` when creating accounts or signing in via Email/Password in IRNIX CAPITAL and IRNIX RIVALRI.
2. **Verify Google Provider & Authorized Domains:**
   - Confirm **Google** sign-in provider is enabled (for Web Studio browser popup login).
   - Under **Authentication** -> **Settings** -> **Authorized domains**, ensure your hosted backend domain (`irnix-shut.onrender.com`, AI Studio preview domain, `localhost`, `127.0.0.1`) is listed.
   - *Note:* Desktop **IRNIX CAPITAL** packaged under `file://` and mobile **IRNIX RIVALRI** authenticate natively with **Email/Password** (since browser `signInWithPopup` is blocked on `file://` origins).
3. **Deploy Updated Firestore Rules (`firestore.rules`):**
   - Run `firebase deploy --only firestore:rules` (using `fleet-jigsaw-dc70r`) so owner-scoped user profile reads/writes work immediately after Email/Password registration without requiring prior email verification.

---

## 2. Backend Environment Variables (`.env` / Render / Cloud Host)

Never hardcode secrets in client apps or commit `.env` files. Configure on your Express server host (`irnix-shut.onrender.com`):

| Variable | Required | Purpose |
|---|---|---|
| `GEMINI_API_KEY` | Yes (for Gemini AI / Research / Media) | Powers IRNIX Core streaming chat, Agent Factory generation, live search grounding, and multimodal analysis. |
| `OPENWEATHER_API_KEY` | Optional | Enables automatic OpenWeatherMap fallback if Open-Meteo is unreachable during `/api/intel/weather` requests. (Primary Open-Meteo + BigDataCloud/Nominatim reverse-geocode work with zero API key.) |
| `FIREBASE_WEB_API_KEY` | Optional | Overrides `apiKey` in `firebase-applet-config.json` when verifying incoming Firebase ID tokens server-side (`identitytoolkit.googleapis.com/v1/accounts:lookup`). |
| `IRNIX_PRODUCTION_URL` | Recommended | Canonical HTTPS origin (default `https://irnix-shut.onrender.com`). |
| `IRNIX_GITHUB_REPO` | Recommended | Default `yathgamingh-lang/IRNIX-SHUT`. |
| `IRNIX_ALLOW_PUBLIC_STUDIO` | Optional (`false` recommended) | Remote `/api/*` endpoints require a verified Firebase `Authorization: Bearer <idToken>` header while allowing public `/api/health`, `/api/distribution/config`, `/api/releases/*`, `/api/activation/*`, and `/api/connector/*` routes. |
| `IRNIX_ADMIN_EMAIL` / `IRNIX_ADMIN_TOKEN` | Optional (for `/api/distribution/admin`) | Restricts runtime distribution link updates. |

---

## 3. Building & Publishing Installers (`.exe` & `.apk`)

### A. Automated via GitHub Actions (Recommended)
1. Push the repaired repository to `https://github.com/yathgamingh-lang/IRNIX-SHUT`.
2. Configure GitHub Repository Secrets if signing releases:
   - **Android (`.github/workflows/android-build.yml`):** `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` (unsigned/debug builds work cleanly even without keystore secrets; signed release builds require them).
   - **Windows (`.github/workflows/windows-build.yml` & `terminal-release.yml`):** Standard `GITHUB_TOKEN` permissions enabled (`contents: write`) for GitHub Releases upload.
3. Trigger the workflows or push a version tag (e.g. `v1.0.0`).

### B. Local Build Commands
- **IRNIX RIVALRI Android APK (`android-app/`):**
  ```bash
  cd android-app
  ./gradlew assembleDebug    # outputs app/build/outputs/apk/debug/app-debug.apk
  ./gradlew assembleRelease  # outputs app/build/outputs/apk/release/app-release.apk
  ```
  *Prerequisite:* JDK 17 + Android SDK Build-Tools 35 / `compileSdk = 35`. Note that `android-app/app/build.gradle.kts` automatically reads `firebaseApiKey` and `firebaseProjectId` from `../firebase-applet-config.json`.
- **IRNIX CAPITAL Windows Desktop Installer (`desktop-app/`):**
  ```bash
  npm install
  npm --prefix desktop-app install
  npm --prefix desktop-app run build
  npm --prefix desktop-app run dist:win
  ```
  *Prerequisite:* Windows 10/11 x64 + Node.js 20+.
