# IRNIX ONEKEY hardware handoff

## What is implemented in this branch

- Website route: open IRNIX SHUT and select **ONEKEY**, or visit `/?onekey=1`.
- Separate Android application source: `onekey-android/`.
- Android USB Host enumeration: the app displays the connected USB device's VID/PID and basic descriptor strings.
- The app opens the website only after Android currently enumerates at least one USB device, and rechecks USB presence when returning to the app.
- Separate GitHub Actions workflow builds a debug discovery APK and SHA-256 artifact.

## What is deliberately not enabled yet

This is a discovery build, not a production access key. It does not claim that USB VID/PID, product strings, or a serial number uniquely identify genuine hardware. It does not issue promo codes, redeem them, or unlock Hardware Tools. The portal explicitly reports activation as pending instead of generating fake credentials.

The modified BeatO CURV board's exact controller, USB descriptors, interface classes, endpoints, and firmware are unknown. A genuine one-device-one-key implementation requires a device-held private key (ideally in a secure element) and server-side challenge-response verification. A copied promo code must be insufficient by itself.

The website's current Render Free deployment has no durable SQLite disk. Do not persist entitlements in ephemeral memory or SQLite on that service. Production promo issuance must remain disabled until durable storage is available without violating the owner's no-paid-plan constraint.

## Hardware information needed from the owner

1. Connect the modified device to an Android phone using USB-C OTG.
2. Install and open the ONEKEY discovery APK.
3. Record the VID:PID and manufacturer/product strings displayed in the app.
4. Send a screenshot of that screen and clear photos of both sides of the board, especially chip markings.
5. Confirm whether the USB connection is detected as HID, CDC/serial, or another interface if Android/USB inspection tools report it.

Do not send glucose readings or personal health information. Do not use the modified meter for medical decisions or glucose measurements.

## Build and test

The standalone app builds with JDK 17, Gradle 8.10.2, Android SDK platform 35:

```bash
cd onekey-android
gradle :app:assembleDebug
```

The APK from CI is a debug discovery build, not a signed production release.
