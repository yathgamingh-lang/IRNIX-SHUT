# IRNIX RIVALRI Android build

RIVALRI is the Android companion app for IRNIX SHUT. It is built as a native Kotlin/Jetpack Compose APK.

## CI artifacts

The `Build IRNIX RIVALRI Android APK` workflow builds the debug APK on pull requests and pushes that touch this directory. The debug APK is for installation/testing only and must not be presented as a production release.

To produce a signed release APK, configure these GitHub Actions repository secrets:

- `ANDROID_KEYSTORE_BASE64`: base64-encoded Android release keystore
- `ANDROID_KEYSTORE_PASSWORD`: keystore password
- `ANDROID_KEY_ALIAS`: signing key alias
- `ANDROID_KEY_PASSWORD`: signing key password

When the signing secrets are present, CI also builds `app-release.apk`. The workflow uploads the APK and SHA-256 checksums as a short-lived Actions artifact. Do not publish the debug APK as the public website download.

## Local build

Requires JDK 17, Android SDK Platform 35, and Gradle 8.10.2:

```bash
gradle :app:assembleDebug
```

The debug APK is written to `app/build/outputs/apk/debug/app-debug.apk`.

## Public distribution

Only publish a signed release APK after verifying its signature, SHA-256 checksum, Firebase authentication configuration, and installation on a supported Android 10+ device. Configure the final HTTPS download URL and checksum in Studio → App Distribution.
