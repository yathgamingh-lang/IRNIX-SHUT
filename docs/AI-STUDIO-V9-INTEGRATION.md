# IRNIX SHUT — Google AI Studio V9 Integration

Status: in progress  
Target branch: `integration/google-ai-studio-v9`  
Production branch: `main` (must remain unchanged until the integration is built and verified)

## Verified production baseline

- GitHub repository: `yathgamingh-lang/IRNIX-SHUT`
- Production branch head inspected: `498d2c0357971ba853e835615b49bdd6595f12c5`
- Render service: `srv-dce1i08n74is73akshj0`
- Production URL: https://irnix-shut.onrender.com
- Render deploy associated with the inspected head is marked `live`.
- Render is configured to deploy from `main`; do not point production at the integration branch during development.
- Existing production app has its own Firebase auth gate, Website Portal, ONEKEY portal, IRNIX CAPITAL Studio, CLI auth, and server API.

## ZIP integration findings

The uploaded Google AI Studio archive is an independent application, not a drop-in update:

- It has a separate root React application and a separate Express server.
- Its API route set overlaps existing production routes.
- It uses localStorage and in-memory Maps for some account, order, OTP, and admin state; these are not durable production persistence.
- It references a different Firestore database ID from the production app, despite using the same Firebase project.
- It contains simulated deployment/share behavior. This must not be represented as a real public deployment.
- Its package manifest omits at least one imported package (`recharts`); dependency and lockfile reconciliation is required before a build can be trusted.

## Non-negotiable integration rules

1. Keep the current production `src/App.tsx`, `server.ts`, Firebase config, Firestore rules, Dockerfile, and Render configuration until each replacement or extension is reconciled and tested.
2. Integrate V9 as an isolated workspace/module behind the existing authenticated app shell; do not replace the production root app with the ZIP root app.
3. Reuse the existing authenticated identity and production persistence layer. Do not silently switch to the ZIP's alternate Firestore database.
4. Move OTPs, sessions, orders, admin state, and other business-critical records out of process memory/localStorage into durable storage before production use.
5. Every feature must report its real state. No simulated deploy, sent email/SMS, connected hardware, or payment success may be shown as real.
6. Keep secrets out of source control. Configure only user-owned secrets in Render/Firebase/Neon.
7. Do not merge or deploy until typecheck, production build, route regression tests, and health/API smoke tests pass.

## Work sequence

- [ ] Map ZIP UI modules to existing Studio routes and identify compatible reusable components.
- [ ] Reconcile React/TypeScript/dependency versions and lockfile without downgrading the production runtime.
- [ ] Port V9 workspace UI behind the existing auth and account shell.
- [ ] Port backend routes one group at a time, resolving collisions with existing APIs.
- [ ] Reconcile Firebase identity and Firestore rules/database selection.
- [ ] Move ephemeral account/order/OTP/session state to durable storage.
- [ ] Verify Gemini/API key handling and all external integrations.
- [ ] Verify ONEKEY connection flow on supported physical Android hardware.
- [ ] Build and sign Rivalri Android Release APK; verify install and signing.
- [ ] Rebuild and verify Windows Capital executable.
- [ ] Verify IRSend/Resend webhook, sender configuration, retries, and idempotency.
- [ ] Verify Neon/Postgres persistence and migration/rollback path.
- [ ] Run full UI, security, API, and production smoke tests.
- [ ] Open reviewed PR to `main`; merge only after checks pass.
- [ ] Confirm Render deploy is live and production routes remain healthy.

## Current blockers / items requiring external verification

- Physical ONEKEY hardware and Android phone are required for final USB/OTG validation.
- Windows execution is required for final Windows Capital EXE verification.
- Android signing credentials and the release build environment are required for a distributable signed APK.
- Real email delivery requires verified sender/domain configuration and valid provider secrets.
- Database credentials are intentionally not copied into this document or source control.
