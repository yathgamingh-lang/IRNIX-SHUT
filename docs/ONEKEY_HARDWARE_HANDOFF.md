# IRNIX SHUT ONEKEY — WebUSB / PWA hardware handoff

## User experience

1. Open the IRNIX SHUT ONEKEY website in a supported HTTPS browser, or install the website as a PWA using the browser's Add to Home Screen option. No separate Android helper installation is required.
2. Select **GOD MOB AREA** or **IRNIX PORTABLE**.
3. GOD MOB AREA requires IRNIX account signup/login, then server-side promo verification and activation before its protected dashboard is unlocked.
4. IRNIX PORTABLE provides an in-app Dynamic Island-style control, voice input/output, AI chat (after sign-in), and browser-supported quick actions. It is not a system-wide Android overlay.
5. In GOD MOB AREA, use the explicit **Connect / Scan USB** action to request a browser USB permission and inspect the attached device.

## Browser and USB limitations

- WebUSB requires HTTPS, a supported browser, a compatible Android USB-host/OTG setup, and an explicit user gesture to open the browser permission picker.
- A normal website/PWA cannot force Android to open Chrome automatically when a USB device is plugged in. The user must open the site/PWA and tap the connect action. This is a platform security restriction, not a missing ONEKEY setting.
- USB connect/disconnect events are observable only while the page is running and for devices the browser has already granted to the origin.
- iOS Safari does not expose WebUSB. ONEKEY's non-USB web/PWA features may still work there.
- The browser integration reads USB descriptors and registers a device snapshot. It does not yet implement a verified BeatO Curve data protocol or cryptographic hardware attestation. A manufacturer/product string, VID/PID, or serial number is not proof of device authenticity.

## Required hardware verification before claiming BeatO Curve support

The modified BeatO Curve board's exact USB controller, VID/PID, descriptors, interface classes, endpoints, and firmware protocol must be confirmed on physical hardware. Test on the actual Android phone and OTG adapter. Do not invent a vendor ID or claim a protocol is working based only on a simulated test.

## Data and safety

ONEKEY's browser-based feature controls must request browser permissions explicitly and show unsupported capabilities honestly. Do not attempt to read glucose measurements or change medical settings. Do not use the modified meter for medical decisions.
