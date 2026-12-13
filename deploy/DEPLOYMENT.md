# IRNIX SHUT public deployment checklist

## Included configuration
- `Dockerfile`: Node 22 production container; builds Vite assets and starts `npm start`.
- `render.yaml`: Render Blueprint with HTTPS web service and persistent disk.
- `IRNIX_DATA_DIR`: SQLite path on the mounted persistent disk.
- `IRNIX_REQUIRE_PERSISTENT_DATA=true`: production startup guard; refuses to start if `/var/data` is not a separate mounted disk.
- `.github/workflows/windows-build.yml`: Windows desktop + CLI build and versioned GitHub Release.
- `.github/workflows/android-build.yml`: Android debug APK CI artifact.

## 1. Deploy backend (requires owner access to Render)
1. Push this repository to `yathgamingh-lang/IRNIX-SHUT`, branch `main`.
2. In Render, choose **New → Blueprint**, connect the GitHub repository, and apply `render.yaml`.
3. Add `GEMINI_API_KEY` in Render environment settings; keep it secret.
4. Confirm the public service URL. Installer defaults expect `https://irnix-shut.onrender.com`. If Render assigns another URL, update `APP_URL` in `render.yaml` and defaults in `install.ps1`, then redeploy.
5. Verify `https://YOUR-SERVICE-URL/api/health` returns JSON with `ok: true` and `storage.persistentDataMountDetected: true`.
6. Keep one service instance with SQLite and preserve the `/var/data` persistent disk. Do not scale horizontally with this SQLite configuration.
7. The Render service must use a paid plan that supports a persistent disk. Add billing information before applying the Blueprint; do not deploy with the production storage guard disabled.

Render generates `IRNIX_ACTIVATION_SECRET` and `IRNIX_ADMIN_TOKEN`. `IRNIX_DATA_DIR=/var/data` is configured for persistent storage. `GEMINI_API_KEY` must be entered manually. The app now fails closed if `IRNIX_REQUIRE_PERSISTENT_DATA=true` but no separate `/var/data` mount is present, preventing silent use of an ephemeral SQLite directory.

## 2. Publish Windows assets
1. GitHub repository Settings → Actions → General: allow workflow read/write access to repository contents.
2. Push the full source to `main`.
3. Push a version tag, e.g. `git tag v2.0.0 && git push origin v2.0.0`.
4. Wait for `Build, Verify & Publish Windows Releases` to finish successfully.
5. Confirm the release contains CLI EXEs, desktop EXEs, `install.ps1`, `SHA256SUMS.txt`, and `manifest.json`.

Only then can the one-command installer download verified release assets.

## 3. Android APK
The Android workflow currently produces a debug APK artifact. Public distribution requires a signed release APK; configure a signing keystore using GitHub Actions secrets. Never commit the keystore or passwords.

## 4. Required environment
- `GEMINI_API_KEY`: Gemini cloud AI.
- `APP_URL`: exact public HTTPS origin.
- `IRNIX_ACTIVATION_SECRET`: generated activation secret.
- `IRNIX_ADMIN_TOKEN`: generated admin token.
- `IRNIX_DATA_DIR`: persistent directory (`/var/data`).
- `IRNIX_REQUIRE_PERSISTENT_DATA`: set to `true` for production so the process will not start without the mounted persistent disk.

## Important status
These files do not themselves create a Render service, reserve a domain, publish GitHub releases, or sign an Android APK. Those actions require the owner's hosting/signing credentials and successful deployment/build. Do not distribute the installer until health checks and first-time activation have been tested against the live URL.
