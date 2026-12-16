# IRNIX SHUT — Automated & Live Verification Report

**Audit Date:** 2026-12-12  
**Environment:** Linux AI Studio container (`PORT=3000`, Node.js ESM + `tsx`, Vite v8, Bun 1.4.5).

---

## 1. Executed Build, Lint & Static Verification Checks

| Check | Command | Exit Code | Result |
|---|---|---|---|
| Production Config Sync | `node scripts/sync-production-config.mjs` | `0` | Passed (`https://irnix-shut.onrender.com`, `yathgamingh-lang/IRNIX-SHUT`) |
| CLI TypeScript Build | `npx tsc -p cli/tsconfig.json` | `0` | Passed (`cli/dist/irnix.js`, `cli/dist/agy.js`, `cli/dist/deviceActivation.js`) |
| Firestore Security Rules Lint | `npx eslint firestore.rules` | `0` | Passed (0 violations via `@firebase/eslint-plugin-security-rules`) |
| Desktop CAPITAL TypeScript Check | `NODE_PATH=./node_modules npx tsc -p desktop-app/tsconfig.json --noEmit` | `0` | Passed |
| Desktop CAPITAL Vite Bundle | `npm --prefix desktop-app run build` | `0` | Passed (`dist/index.html`, `dist/assets/index-*.js`) |
| Root Web App Production Build | `compile_applet` (`npm run build`) | `0` | Passed |
| Root TypeScript Typecheck | `lint_applet` (`tsc --noEmit`) | `0` | Passed (`0` errors) |
| Dependency Security Audit | `bun audit` | `0` | Passed (`No vulnerabilities found`, 464 packages checked) |

---

## 2. Automated Unit & Integration Test Suite (`npx tsx --test`)

Command:
`npx tsx --test src/server/activationAndE2E.test.ts src/server/deviceConnector.test.ts src/server/distribution.test.ts src/server/liveIntel.test.ts src/server/plugins.test.ts src/server/securityAndWorkflow.test.ts`

Result: **29 / 29 tests passed (`0 failed`, `0 skipped`, `~3.4s`)**.

Covered test files:
1. `src/server/activationAndE2E.test.ts` (6 tests): CLI wrappers, auto-bootstrap install logic, URL HTTPS enforcement, full E2E activation -> DPAPI/AES sealed storage -> restart persistence, invalid-code lockout, revocation/reactivation, rate limiting, BOM/localhost migration.
2. `src/server/deviceConnector.test.ts` (3 tests): Discovery, CSPRNG `XXXX-XXXX` pairing, attempt lockout, WebSocket push, revoke & cross-owner isolation, live screen view & permission gates, NL command parser & smart call control CRUD.
3. `src/server/distribution.test.ts` (5 tests): One-command PS5.1-safe install scripts, SHA-256 checksums, release manifests, full source ZIP bundling exclusions.
4. `src/server/liveIntel.test.ts` (4 tests): `normalizeWeatherInput` city/coordinate bounds, `fetchLiveWeather` GPS lookup + reverse geocode + TTL caching, `verifyFirebaseIdToken` cache + disabled account rejection + remote vs loopback `resolveRequestFirebaseUser`, `deviceConnectorWs` `auth_error` response + immediate command waiter rejection on WS disconnect.
5. `src/server/plugins.test.ts` (7 tests): Plugin catalog idempotency, AES-256-GCM secret encryption, SSRF/DNS-rebinding guards, Ollama validation, lifecycle actions.
6. `src/server/securityAndWorkflow.test.ts` (4 tests): Workspace symlink containment, SSRF guards, mid-step orchestrated agent cancellation, settings patch sanitization & static binary bounds.

---

## 3. Live Running Server Smoke Tests (`http://127.0.0.1:3000`)

Verified against the restarted live Express server via `node:http`:

| Endpoint | Request | HTTP Status | Observed Response |
|---|---|---|---|
| `/api/health` | `GET` (loopback) | `200` | `{"ok":true,...}` |
| `/api/distribution/config` | `GET` (loopback) | `200` | `capitalExeUrl: https://www.mediafire.com/file/y3ynvesrpof5tyi/irnix-shut-windows-x64.zip/file` |
| `/api/intel/weather?city=London` | `GET` (loopback) | `200` | Real Open-Meteo temperature (`London`, `5.4°C`) |
| `/api/intel/weather?lat=35.68&lon=139.76` | `GET` (loopback) | `200` | Reverse-geocoded (`千代田区`, `9.3°C`) via Open-Meteo + BigDataCloud |
| `/api/bootstrap` | `GET` (`Host: remote.example.com`, no Bearer token) | `401` | `{"error":"Authentication required. Sign in to IRNIX SHUT to access this endpoint."}` |
| `/api/ai/chat/stream` | `POST` (`Host: remote.example.com`, no Bearer token) | `401` | `{"error":"Authentication required. Sign in to IRNIX SHUT to access this endpoint."}` |
| `/api/intel/weather?city=London` | `GET` (`Host: remote.example.com`, no Bearer token) | `401` | `{"error":"Authentication required. Sign in to IRNIX SHUT to access this endpoint."}` |

---

## 4. Native Platform Toolchain Availability Note (Important)

Checked inside the container:
- `command -v gradle` -> `gradle:not-installed`
- `command -v java` -> `java:not-installed`

Therefore, while all web, TypeScript backend, CLI, Firestore rules, and Desktop CAPITAL renderer/Electron TypeScript sources compiled cleanly inside this environment, **native Android APK (`./gradlew assembleRelease`) and native Windows NSIS/electron-builder EXE binaries (`electron-builder --win`) were NOT compiled inside this Linux container**. They must be compiled on GitHub Actions (`.github/workflows/android-build.yml` and `.github/workflows/windows-build.yml`) or on local machines equipped with JDK 17 + Android SDK / Windows Node 20+.
