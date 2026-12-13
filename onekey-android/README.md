# IRNIX ONEKEY Android discovery app

This is a separate Android-only application. It does not change the existing RIVALRI app or its build.

## Current implementation
- Enumerates USB devices through Android USB Host API.
- Displays USB VID/PID and basic descriptors for hardware identification.
- Enables opening the IRNIX website only while a USB device is currently enumerated.
- Rechecks USB presence when the user returns to the app.

## Important security boundary
USB VID/PID, product strings, and Android device enumeration are **not** proof of a unique physical key. This build does not issue promo codes, redeem codes, or grant access. Those features require identification of the modified board/controller and its USB protocol, followed by a device-held private key or secure element and a durable server-side device registry. Never use a copied serial string as a hardware secret.

The modified BeatO CURV device must not be relied on for medical measurements after modification. This app does not communicate with or interpret glucose sensor data.

## Build
Open this directory in Android Studio or run gradle :app:assembleDebug with Android SDK platform 35 and JDK 17.
