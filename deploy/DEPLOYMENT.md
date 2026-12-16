# IRNIX SHUT AI — Deployment & Activation Server Guide

## 1. Architecture Summary

IRNIX SHUT runs as a single Node.js 22 (`server.ts`) HTTPS backend serving:
- The **IRNIX SHUT Web Studio & Official Portal** (`/` & `/studio`)
- The **AI Core APIs** (`/api/ai/*`, `/api/custom-agents/*`, `/api/builder/*`, `/api/mcp/*`)
- The **One-Command Installer & Checksum Manifest** (`/install.ps1`, `/api/releases/manifest.json`, `/api/releases/SHA256SUMS.txt`)
- The **PC Activation & Permanent Device Registration Service**:
  - `POST /api/activation/session` — generates a short-lived cryptographic `XXXX-XXXX` session code and ephemeral `pollSecret`
  - `POST /api/activation/verify-session` — verifies the code submitted from CMD (`agy XXXX-XXXX`), checks expiry / replay / brute-force lockout, and permanently registers the PC
  - `POST /api/activation/poll` — delivers the one-time X25519 + AES-256-GCM sealed permanent device token to PowerShell (`irnix`)
  - `POST /api/activation/verify-device` / `GET /api/activation/status` — validates permanent device credentials on every subsequent `irnix` launch
  - `POST /api/activation/revoke` — self-revocation (`irnix deactivate`)
  - `GET /api/activation/devices` & `POST /api/activation/devices/:deviceIdHash/revoke` — admin device inspection and revocation (protected by `IRNIX_ADMIN_TOKEN`, verified admin Firebase token, or local Studio origin)

---

## 2. Environment Variables (Server Only — Never Bundle Into Client/Installers)

| Variable | Required | Default | Purpose |
| :--- | :--- | :--- | :--- |
| `PORT` | No | `3000` | HTTP listen port (`server.ts` sits behind HTTPS TLS terminator in production) |
| `NODE_ENV` | Yes (prod) | `development` | Set to `production` to serve built `dist/` static assets |
| `APP_URL` / `IRNIX_PRODUCTION_URL` | Recommended | `config/production.json` | Public `https://` origin of your server |
| `IRNIX_DATA_DIR` | No | `./data` | Persistent writable directory for SQLite (`irnix_shut.db`) |
| `GEMINI_API_KEY` | For Gemini AI | — | Server-side Google Gemini API key |
| `IRNIX_ACTIVATION_SECRET` | Recommended | Persisted SQLite secret | 32+ char secret for HMAC-SHA256 hashing of registered device tokens |
| `IRNIX_ACTIVATION_TTL_SECONDS` | No | `300` | Session code validity window in seconds (`30`–`900`) |
| `IRNIX_ADMIN_TOKEN` | Recommended | — | Bearer secret for remote admin device calls to `/api/activation/devices*` |
| `IRNIX_ADMIN_EMAIL` | No | `yathgamingh@gmail.com` | Verified Firebase Google email permitted admin device access |
| `IRNIX_GITHUB_REPO` | No | `yathgamingh-lang/IRNIX-SHUT` | GitHub repository serving release `.exe` assets |

### Updating the Production Server URL in One Place
Edit **`config/production.json`** (default: `https://irnix-shut.onrender.com`) and run **`node scripts/sync-production-config.mjs`**. That single command propagates the HTTPS production endpoint to:
- Backend & Web Studio (`src/core/productionConfig.ts`, `src/core/apiClient.ts`, `src/server/distribution.ts`)
- Desktop Electron (`desktop-app/src/productionConfig.ts`)
- CLI (`cli/src/productionConfig.ts`, `cli/installer/irnix.ps1`)
- Root one-command installer (`install.ps1`)
- Android companion (`android-app/.../ConnectorWebSocketClient.kt`)

Client CLI Environment Overrides (`%USERPROFILE%\.irnix-shut\config.json` or env vars):
- `IRNIX_ACTIVATION_URL`: Must be `https://...` for non-localhost hosts (e.g., `https://irnix-shut.onrender.com`). Set `IRNIX_DEV=1` only when intentionally testing against `http://localhost:3000`.
- `IRNIX_STUDIO_URL`: Your IRNIX SHUT server base URL.
- `IRNIX_GITHUB_OWNER` / `IRNIX_GITHUB_REPO`: Override GitHub release repository during `install.ps1`.

---

## 3. Production Hosting Steps (TLS / HTTPS Required)

> Note: Remote Windows CLI clients (`irnix` and `agy`) reject unencrypted `http://` URLs for non-localhost servers. Also note that AI Studio shared preview URLs (`ais-pre-...run.app`) may require Google sign-in depending on AI Studio sharing settings; for unauthenticated external Windows PCs and Android devices anywhere on the internet, deploy this service publicly on Render (`https://irnix-shut.onrender.com`), with `--allow-unauthenticated` on Cloud Run, or behind your own HTTPS domain.

### Option A: Google Cloud Run (Recommended)
1. Provision a persistent disk / Cloud Run volume at `/app/data` (`--execution-environment=gen2`, `IRNIX_DATA_DIR=/app/data`).
2. Set Secrets in Cloud Run: `GEMINI_API_KEY`, `IRNIX_ACTIVATION_SECRET` (`openssl rand -hex 32`), `IRNIX_ADMIN_TOKEN`, `APP_URL`, `IRNIX_PRODUCTION_URL`.
3. Build & deploy using the root `Dockerfile`:
   ```bash
   gcloud run deploy irnix-shut --source . --port 3000 --allow-unauthenticated
   ```
4. Update `config/production.json` with your deployed HTTPS URL and run `node scripts/sync-production-config.mjs` (or configure `IRNIX_PRODUCTION_URL` in GitHub Repository Variables before tagging a release).

### Option B: Ubuntu / Debian VPS + Caddy Reverse Proxy
1. Build and start the container or Node 22 service on `127.0.0.1:3000` with `NODE_ENV=production` and `IRNIX_ACTIVATION_SECRET` exported.
2. Put Caddy in front for automatic HTTPS TLS certificates:
   ```caddy
   irnix.example.com {
     reverse_proxy 127.0.0.1:3000
   }
   ```

---

## 4. Publishing Windows & Android Releases via GitHub Actions
1. Push repository to GitHub (`yathgamingh-lang/IRNIX-SHUT`) with Actions Read/Write permissions enabled.
2. Optional signing secrets in **GitHub Settings -> Secrets and variables -> Actions**:
   - Windows Authenticode: `WINDOWS_CSC_LINK`, `WINDOWS_CSC_PASSWORD`
   - Android Release Keystore: `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`
3. Tag a release (`git tag v2.0.0 && git push origin v2.0.0`) or trigger `workflow_dispatch`.
4. `.github/workflows/windows-build.yml` compiles IRNIX CAPITAL Desktop (`IRNIX-CAPITAL-Setup-x64.exe`, `IRNIX-CAPITAL-Portable-x64.exe`) and standalone CLI (`irnix.exe`, `agy.exe`, `IRNIX-SHUT-CLI-Setup-x64.exe`) plus `SHA256SUMS.txt`. `.github/workflows/terminal-release.yml` handles CLI/Terminal-only releases (`cli-v*`), and `.github/workflows/android-build.yml` compiles `IRNIX-RIVALRI-debug.apk` (and `IRNIX-RIVALRI-release.apk` when signing secrets are present).
