# IRNIX ONEKEY hardware handoff

## Intended flow

1. Connect the modified IRNIX hardware to an Android phone over USB-C OTG.
2. Use Termux + Termux:API to enumerate and request access to the USB device.
3. Read its USB descriptors and identify the interface/protocol.
4. Keep the website's ONEKEY portal as the user-facing activation and Hardware Tools interface.
5. Validate a device-held cryptographic identity before issuing a one-device-one-key promo code.

There is **no separate ONEKEY APK** in this implementation. Termux is the Android-side USB bridge.

## Termux setup

Install Termux and Termux:API from the same trusted distribution source, then run:

```bash
pkg update -y && pkg upgrade -y
pkg install termux-api libusb clang -y
termux-usb -l
```

Connect the hardware and note the exact `/dev/bus/usb/BBB/DDD` path returned by `termux-usb -l`. Request permission with:

```bash
termux-usb -r /dev/bus/usb/BBB/DDD
```

Use `termux-usb -e ./usbprobe /dev/bus/usb/BBB/DDD` to pass the granted USB file descriptor to a libusb probe. Replace the path with the real path from the device list. Do not assume that a VID/PID, product string, or USB serial number is a secure hardware identity.

## What is not implemented yet

- The modified BeatO CURV board's exact controller, USB descriptors, interface classes, endpoints, and firmware are unknown.
- The website portal does not issue promo codes or unlock Hardware Tools yet.
- A genuine one-device-one-key implementation requires a device-held private key (ideally in a secure element), challenge-response verification, and a durable server-side registry.
- The existing Render Free service has no persistent disk. Do not store device entitlements in ephemeral SQLite or memory, and do not enable promo issuance until durable storage is solved without violating the no-paid-plan requirement.

## Hardware information needed

After running the Termux probe, send:
- The complete output showing VID:PID, manufacturer, product and serial (if exposed).
- Clear photos of both sides of the modified board, especially chip markings.
- Any interface/endpoint information from a follow-up USB inspection.

Do not send glucose readings or personal health information. Do not use the modified meter for medical decisions or glucose measurements.
