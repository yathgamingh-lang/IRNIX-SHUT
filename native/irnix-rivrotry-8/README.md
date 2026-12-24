# IRNIX RIVROTRY 8 (Android)

- Package ID: `app.irnix.rivrotry8`
- Backend origin: the Cloud Run origin specified in the latest `IRNIX_V8_BUILD_GUIDE.md`.
- Session code verification: `POST /api/v8/session-code/verify`
- Agent: `POST /api/v8/agent`
- Android API calls use CapacitorHttp to avoid browser CORS restrictions.
- Session snapshot and API key use Android Keystore-backed secure storage. API key is never included in agent requests.
- Run `npm install`, `npm run build`, `npx cap add android`, `npx cap sync android`, then `cd android && ./gradlew assembleDebug`.

A debug APK is always produced by CI. A signed release APK is produced only when all four Android signing secrets are configured in GitHub:
`ANDROID_KEYSTORE_BASE64`, `ANDROID_STORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`.
