#!/usr/bin/env bash
set -Eeuo pipefail

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"

if [[ "$(id -u)" -ne 0 ]]; then
  echo "Run this build as root: sudo ./build.sh" >&2
  exit 1
fi

if ! command -v lb >/dev/null 2>&1; then
  echo "live-build is missing. Install it with: sudo apt install live-build" >&2
  exit 1
fi

lb clean --purge || true

lb config \
  --distribution trixie \
  --architectures amd64 \
  --binary-images iso-hybrid \
  --archive-areas "main contrib non-free non-free-firmware" \
  --debian-installer live \
  --debian-installer-gui true \
  --bootappend-live "boot=live components username=irnix hostname=irnix-os locales=en_US.UTF-8 keyboard-layouts=us" \
  --iso-application "IRNIX OS" \
  --iso-volume "IRNIX_OS_0_1" \
  --iso-publisher "IRNIX SHUT" \
  --iso-preparer "IRNIX OS build system"

lb build

ISO="$ROOT/live-image-amd64.hybrid.iso"
if [[ ! -s "$ISO" ]]; then
  echo "Build finished but expected ISO was not found: $ISO" >&2
  exit 1
fi

sha256sum "$ISO" | tee "$ISO.sha256"
echo "IRNIX OS ISO built: $ISO"
