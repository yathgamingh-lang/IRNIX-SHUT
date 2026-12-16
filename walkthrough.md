# Security Summary

This walkthrough documents the security hardening, bug fixes, and verification checks applied across the **IRNIX SHUT** ecosystem (**IRNIX CAPITAL** Windows Desktop, **IRNIX RIVALRI** Android companion, integrated **IRNIX Terminal** `irnix`/`agy`, and Express/SQLite backend).

## Security Controls Applied & Audited

1. **SSRF & DNS-Rebinding Prevention (`src/server/plugins.ts`, `src/server/mcpManager.ts`, `src/server/ai.ts`)**
   - Added async `dns.lookup(..., { all: true, verbatim: true })` verification (`assertSafePublicHttpsUrlAsync`, `assertSafeOllamaUrlAsync`) to block domains resolving to loopback (`127.0.0.0/8`, `::1`), RFC1918 private subnets, link-local / cloud metadata (`169.254.169.254`, `metadata.google.internal`), CGNAT (`100.64.0.0/10`), ULA IPv6 (`fc00::/7`), and IPv4-mapped IPv6 (`::ffff:...`).
   - Enforced across `PATCH /api/plugins/:id`, `runPluginHealthTest`, and `executePluginAction`.

2. **CLI Loopback OAuth Callback & Session Sealing (`cli/src/auth.ts`, `cli/src/deviceActivation.ts`)**
   - Removed URL query (`GET ?idToken=`) token ingestion on the localhost loopback OAuth callback (`POST /firebase-callback` JSON body only; HTTP `405 Method Not Allowed` with `Allow: POST, OPTIONS` on non-POST requests, capped at 256 KB, with `Cache-Control: no-store` and timing-safe CSRF `state` verification).
   - Replaced POSIX plaintext fallback (`PLAIN_FALLBACK:`) for CLI session storage with HKDF-SHA256 + AES-256-GCM authenticated encryption (`POSIX_SEAL:`) written atomically (`0o600` temp file + `renameSync`), while requiring Windows DPAPI (`DPAPI:`) without silent plaintext downgrade on `win32`.

3. **CORS & HTTP Security Headers (`server.ts`)**
   - Removed opaque `Origin: null` allowance from CORS origin matching while preserving explicit `file://` (packaged Electron renderer), `capacitor://`, `*.onrender.com`, `localhost`, `127.0.0.1`, and `*.run.app` origins.
   - Added `X-Content-Type-Options: nosniff` and `Referrer-Policy: strict-origin-when-cross-origin` across responses without blocking iframe embedding in AI Studio.

4. **Repository Hygiene & Firestore Rules (`firestore.rules`, `.env.example`)**
   - Removed duplicate `DRAFT_firestore.rules` draft and scrubbed personal email (`IRNIX_ADMIN_EMAIL=""`) and ephemeral preview URLs from `.env.example`.
   - Verified `firestore.rules` (owner-only verified-email guards) passes `npx eslint .` with zero issues.

5. **Dependency Audit (`bun audit`)**
   - `bun audit` checked **464 packages**: **0 vulnerabilities found**.

---

## PoC Verification

All checks below were executed on Linux x64 in `/app/applet` after the final code changes:

- **TypeScript & Linting**:
  - `npx tsc -p cli/tsconfig.json` -> Exit `0`
  - `npm run lint` (`tsc --noEmit`) -> Exit `0`
  - `NODE_PATH=./node_modules npx tsc -p desktop-app/tsconfig.json --noEmit` -> Exit `0`
  - `npx eslint .` -> Exit `0`
- **Automated Regression Suite (`npx tsx --test ...`)**: **39 / 39 tests passing** (`intentRouter.test.ts`, `distribution.test.ts`, `securityAndWorkflow.test.ts`, `activationAndE2E.test.ts`, `deviceConnector.test.ts`, `plugins.test.ts`, `cli/src/cli.test.ts`), including new PoC assertions for:
  - DNS-rebinding SSRF rejection (`rebind.attacker.example` resolving to `169.254.169.254` / `127.0.0.1` rejected).
  - HTTP `405` rejection when attempting `GET /firebase-callback?idToken=...` against `startFirebaseBrowserLogin`, and successful `POST` handoff.
  - Encrypted `POSIX_SEAL:` storage verification in `saveSession()` confirming zero plaintext email/token leakage in `~/.irnix-shut/session.dat`.
  - Release manifest targets `IRNIX-CAPITAL-Setup-x64.exe` and `IRNIX-CAPITAL-Portable-x64.exe` and source bundle inclusion of `.github/workflows/terminal-release.yml`.
- **CLI Smoke Execution**:
  - `node cli/dist/irnix.js version` -> `irnix-shut-cli v1.0.0` (Exit `0`)
- **Desktop Icon Asset Generation**:
  - `node scripts/generate-desktop-icons.mjs` -> Generated `desktop-app/assets/icon.png` (2,226 bytes) and `desktop-app/assets/icon.ico` (2,248 bytes).
- **Platform Scope Boundaries**:
  - Windows PE `.exe`/NSIS packaging (`IRNIX-CAPITAL-Setup-x64.exe`, `IRNIX-CAPITAL-Portable-x64.exe`, `irnix.exe`, `agy.exe`) and Android APK Gradle assembly (`IRNIX-RIVALRI-debug.apk` / `IRNIX-RIVALRI-release.apk`) cannot execute natively on this Linux x64 sandbox (no NSIS, `win-x64` Electron packager, JDK 17, or Android SDK installed locally) and are built by `.github/workflows/windows-build.yml`, `.github/workflows/terminal-release.yml`, and `.github/workflows/android-build.yml`.
