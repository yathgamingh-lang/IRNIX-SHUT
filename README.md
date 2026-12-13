# IRNIX SHUT

IRNIX SHUT is the Windows/Android AI ecosystem source project. It contains the web/AI backend, Windows desktop and CLI components, and Android RIVALRI app.

## Products
- **IRNIX CAPITAL** — Windows desktop and command-line experience.
- **IRNIX RIVALRI** — Android companion application.
- **IRNIX ONEKEY** — separate Android-only USB-C hardware discovery and activation project (not part of RIVALRI).

## Local development
Requirements: Node.js 22.16+ and npm.

```powershell
npm install
npm run dev
```

Set `GEMINI_API_KEY` in `.env` (copy `.env.example`) to enable Gemini-powered features. Never commit `.env` or secrets.

## Windows CLI
After the public backend is deployed and a GitHub Release has been successfully built:

```powershell
irm https://raw.githubusercontent.com/yathgamingh-lang/IRNIX-SHUT/main/install.ps1 | iex
```

Then open a new PowerShell window and run `irnix`. First-time registration displays a short-lived session code; enter it in CMD with `agy YOUR-SESSION-CODE`. Later launches on that registered PC use only `irnix`.

## Public deployment
A Render Blueprint is provided in `render.yaml`, with a production `Dockerfile`. See [`deploy/DEPLOYMENT.md`](deploy/DEPLOYMENT.md).

The planned service origin is `https://irnix-shut.onrender.com`. This is a configuration target, **not proof that the service is deployed**. The owner must create the service in Render, set required environment variables, and verify `/api/health` before activation will work.

The included Render Blueprint is aligned to the existing Free service and does not request paid resources. Free instances do not provide the dedicated persistent disk needed for durable SQLite storage, so local database contents may be lost when the instance is replaced or redeployed. `/api/health` reports storage readiness. OS coupon APIs return HTTP 503 until a dedicated persistent disk is configured; do not issue coupons or promise durable entitlements on the Free deployment. See `deploy/DEPLOYMENT.md`.

## IRNIX ONEKEY hardware access

The website includes the ONEKEY activation portal at `/?onekey=1`. The separate Android USB discovery app lives in `onekey-android/` and has its own GitHub Actions APK workflow. The current discovery build reads USB VID/PID and descriptors only; it does not issue promo codes or unlock tools. Secure device-bound access requires inspection of the modified hardware protocol and durable server-side storage. See [`docs/ONEKEY_HARDWARE_HANDOFF.md`](docs/ONEKEY_HARDWARE_HANDOFF.md).

## GitHub releases
The Windows workflow builds desktop installers, CLI executables, checksums, and a source archive. GitHub Actions must have repository Contents read/write permissions. Push a `v*` tag after source is committed to publish a release.

The Android workflow currently builds a debug APK artifact. A production/signed APK requires a signing keystore and securely configured GitHub Actions secrets; never commit a keystore or passwords.

## Security
Use HTTPS for remote activation and device connector traffic. Keep Gemini and activation/admin secrets server-side. SQLite must remain on the configured persistent disk; this deployment is configured for one server instance. Device pairing, screen sharing, Accessibility, and call-screening operations require explicit Android user permissions.

## Publish source to GitHub (one-time)

After extracting the prepared source ZIP, open PowerShell in that folder and run:

```powershell
.\PUBLISH-IRNIX.ps1
```

The script initializes Git if needed, stages the source, commits it, pushes `main`,
and pushes a version tag to start the Windows release workflow. GitHub may open
a browser for you to approve sign-in. This does not deploy the Render backend;
that requires connecting the repository in your Render account as described in
`deploy/DEPLOYMENT.md`.
