# IRNIX SHUT — Bug Fix & Stabilization Report

**Ecosystem Identity Preserved:** Main brand **IRNIX SHUT** with products **IRNIX CAPITAL** (Windows 10/11 Desktop EXE + Studio) and **IRNIX RIVALRI** (Android 10+ APK companion), plus integrated **IRNIX Terminal** (`irnix` / `agy`).  
**Distribution Links Preserved (`src/core/defaultSettings.ts`, `config/production.json`):**
- `capitalExeUrl`: `https://www.mediafire.com/file/y3ynvesrpof5tyi/irnix-shut-windows-x64.zip/file`
- `rivalriApkUrl`: `https://github.com/yathgamingh-lang/IRNIX-SHUT/releases/tag/v1.0.0`

---

## 1. Authentication & Launch Gate Repairs (CAPITAL + RIVALRI + Backend)

| Component | Root Cause | Fix Applied |
|---|---|---|
| **Web & Desktop Studio Gate** (`src/App.tsx`, `desktop-app/src/main.tsx`, `src/components/AuthGateScreen.tsx`) | Desktop CAPITAL opened directly into `<StudioApp />` without authentication; web Studio entry lacked an explicit gate before `/api/bootstrap`; Google Popup fails cleanly on `file://` packaged Electron builds without Email/Password fallback. | Created `<AuthGateScreen />` (Sign In, Create Account, Password Reset, Google Sign-In on HTTP/HTTPS, explicit `file://` Email/Password guidance, loading states, friendly Firebase error mapping). Gated both `App.tsx` (`mode === 'studio'`) and `desktop-app/src/main.tsx` behind `subscribeFirebaseAuth` with restored-session splash screen. |
| **Firebase Client SDK & Persistence** (`src/core/firebaseClient.ts`) | Only Google Sign-In existed; no Email/Password signup, login, password reset, token getter, or verification email trigger; `syncCustomAgentToCloud` blocked newly registered Email/Password accounts (`!user.emailVerified`). | Configured `browserLocalPersistence`, added `signUpWithEmail`, `signInWithEmail`, `sendPasswordReset`, `resendVerificationEmail`, `getFirebaseIdToken`, `isGooglePopupSupported`, and `mapFirebaseAuthError`. Removed verification blocker on owner-scoped agent sync. |
| **Firestore Security Rules** (`firestore.rules`) | `isSignedIn()` required `email_verified == true`, causing newly created Email/Password accounts to fail reading/writing their own profile until clicking a verification link. | Updated `isSignedIn()` to `request.auth != null;` while retaining strict `request.auth.uid == userId` owner isolation and immutable field guards (`npx eslint firestore.rules` clean). |
| **Global API Auth Injection & Timeout** (`src/core/apiClient.ts`, `src/main.tsx`, `desktop-app/src/main.tsx`) | Multiple frontend views called `fetch('/api/...')` without `Authorization: Bearer <idToken>` headers or request timeouts, breaking remote authenticated calls and allowing hung UI requests. | Added `setAuthHeadersProvider`, `isInternalApiPath`, global `fetch` interceptor injecting fresh Firebase ID tokens + `x-irnix-studio-uid`/`email` on `/api/*`, and default 25s `AbortController` timeout (exempting streaming `/api/ai/chat/stream`). |
| **Remote Backend Auth Middleware** (`src/server/firebaseAuth.ts`, `server.ts`, `src/server/deviceConnectorRoutes.ts`) | `/api/bootstrap`, `/api/ai/*`, `/api/custom-agents*`, `/api/builder/*`, `/api/plugins*`, and `/api/intel/*` lacked remote Firebase authentication enforcement; token lookup lacked caching and hit Identity Toolkit redundantly. | Added shared `verifyFirebaseIdToken` (60s TTL cache, 5s negative cache, 8s timeout), `isLoopbackRequest` (checks client IP + Host + `X-Forwarded-Host`), `GET /api/auth/session`, and `/api` auth guard returning HTTP `401` to unauthenticated remote callers while allowing localhost dev & public release/health routes. Updated `deviceConnectorRoutes.ts` to use shared `isLoopbackRequest`. |
| **CLI Auth Page & Studio Account Settings** (`src/components/CliAuthScreen.tsx`, `src/components/studio/GovernanceViews.tsx`, `src/components/StudioApp.tsx`) | `CliAuthScreen` only offered Google Sign-In; `StudioApp` lacked Sign Out in the main sidebar and silently swallowed non-OK HTTP responses across conversation/memory/routine/plugin/stream requests. | Added Email/Password sign-in/up to `CliAuthScreen`, added Sidebar Sign Out button and verified Account & Sync management (verification email, password reset, sign out, account deletion) in `GovernanceViews.tsx`, and added `!resp.ok` error handling + SSE error surfacing in `StudioApp.tsx`. |
| **Android RIVALRI Native Auth & Encrypted Session** (`android-app/app/build.gradle.kts`, `android-app/app/src/main/java/com/irnix/rivalri/auth/FirebaseAuthClient.kt`, `MainActivity.kt`) | RIVALRI had no launch authentication gate and forced users to manually copy/paste a raw account token. | Added `FIREBASE_API_KEY` and `FIREBASE_PROJECT_ID` extraction from `firebase-applet-config.json` into `BuildConfig`; implemented `FirebaseAuthClient` using Identity Toolkit REST API + `EncryptedSharedPreferences` (`AES256_GCM`) with silent `securetoken.googleapis.com` refresh; gated `MainActivity` behind `RivalriAuthGateScreen` with session restore, Sign Out, and account header. |

---

## 2. Device Connector & WebSocket Stability Repairs

| Component | Root Cause | Fix Applied |
|---|---|---|
| **Server WS Keepalive & Command Fast-Fail** (`src/server/deviceConnectorWs.ts`) | Dead/half-open mobile WebSockets lingered until OS TCP timeout; closing mobile socket while a command was pending forced callers to wait the full 8-second timeout. | Added 25s server-side WebSocket `ping`/pong dead-socket sweep (`closeAll()` clears interval) and tracked `deviceId` in `pendingCommandWaiters` so unexpected mobile WS disconnect fails pending commands immediately. |
| **Android Auth Headers, Token Refresh & Loop Prevention** (`android-app/.../ConnectorWebSocketClient.kt`) | `togglePlugin` and `testPlugin` omitted `Authorization` headers; `openWebSocket()` did not refresh expiring Firebase tokens; `"auth_error"` server frames were unhandled, causing endless `scheduleReconnect()` tight loops on `4001` closes; HTTP client lacked `writeTimeout`/`callTimeout`. | Injected auto-refreshed Firebase Bearer tokens across all Android API endpoints (`askAssistant`, `fetchPlugins`, `togglePlugin`, `testPlugin`, `registerAndConnect`, `verifyPairingCode`, `fetchWeather`), refreshed token before `openWebSocket()`, handled `"auth_error"` with single refresh retry then clean stop (no infinite loop), added `writeTimeout(15s)` / `callTimeout(40s)`, and cleaned state on `onSignedOut()`. |
| **Web/Desktop Connector UI** (`src/components/studio/DeviceConnectorView.tsx`) | Device registration skipped `resp.ok` check before opening WS; WS reconnect used fixed delay with no `auth_error` stop; rename errors were ignored. | Added `resp.ok` guard on registration, exponential WS backoff (`2s..30s`) reset on `auth_ok`, halt + banner on `auth_error`, and error feedback on rename. |

---

## 3. Weather & Location Pipeline Repairs (Backend + CAPITAL + RIVALRI)

| Component | Root Cause | Fix Applied |
|---|---|---|
| **Backend Live Weather & GPS Coordinates** (`src/server/liveIntel.ts`, `server.ts`) | `/api/intel/weather` only accepted `?city=`, had no GPS `lat/lon` coordinate validation, lacked reverse geocoding, lacked caching, and had no fallback provider when Open-Meteo failed transiently. | Added `normalizeWeatherInput` (strict finite numeric & lat `-90..90` / lon `-180..180` checks), reverse geocoding (BigDataCloud -> Nominatim -> coordinate label fallback), optional `OPENWEATHER_API_KEY` fallback, 120s cache (`clearWeatherCache`), 10s timeouts, and `?lat=&lon=` parsing in `server.ts`. External AI calls (`runLiveInternetResearch`, `analyzeMediaAsset`) also received `AbortSignal.timeout`. |
| **Desktop / Web GPS Trigger** (`src/components/studio/IntelAndMcpViews.tsx`, `src/components/studio/OverviewStage.tsx`) | Weather UI had no GPS geolocation option. | Added `Use GPS` (`navigator.geolocation.getCurrentPosition`, 8s timeout) calling `/api/intel/weather?lat=...&lon=...` with explicit denied/timeout feedback and city fallback (`London`). |
| **Android RIVALRI GPS Permission, Location & Response Unwrap** (`android-app/.../AndroidManifest.xml`, `MainActivity.kt`, `ConnectorWebSocketClient.kt`) | Android lacked location permissions/LocationManager code and weather UI; server wraps payload inside `{ "report": { ... } }` with `dailyForecast` and `windKmh`. | Declared `ACCESS_COARSE_LOCATION` and `ACCESS_FINE_LOCATION`; implemented runtime permission launcher + API 29/30+ `LocationManager` timeout-guarded GPS fetch with manual city search fallback; updated `ConnectorWebSocketClient.fetchWeather` to unwrap `{ report }` and map `windKmh`, `latitude`/`longitude`, `country`, and `dailyForecast`. |

---

## 4. Workspace Cleanup
- Removed leftover accidental email-named database directory (`shariganislive9@gmail.com/`) from the repository root so production runtime databases stay isolated under `data/` and are excluded from release/source ZIPs.
- Synced centralized distribution config (`node scripts/sync-production-config.mjs`) and rebuilt CLI distribution entrypoints (`cli/dist/`).
