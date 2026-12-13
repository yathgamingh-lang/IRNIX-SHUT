# IRNIX SHUT ONEKEY Android companion

This companion detects Android USB-host attach events and opens the IRNIX ONEKEY web activation page. It does not modify BeatO firmware, read glucose measurements, or claim cryptographic authentication of the physical meter.

## Build
Requires JDK 17 and Gradle 8.9+:
```sh
gradle assembleDebug
```
APK: `app/build/outputs/apk/debug/app-debug.apk`

## Install
Install the APK on an Android phone with USB host/OTG support. Connect the USB device and choose IRNIX SHUT ONEKEY when Android displays the USB-handler chooser. Android may require the user to confirm the handler; apps cannot silently force Chrome to open.

## Security and compatibility
- USB VID/PID and product strings are descriptors, not proof of device authenticity.
- The app intentionally does not request USB permission or read device endpoints.
- Generic USB attach matching is used because the exact BeatO Curve VID/PID and protocol have not been verified.
- Coupon redemption and feature authorization remain server-side. Production coupon activation stays disabled until durable storage is configured on the backend.
- This is an initial companion scaffold; validate on the exact phone, OTG adapter, and BeatO Curve hardware before release.
