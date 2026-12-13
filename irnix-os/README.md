# IRNIX OS — Linux Foundation

**Status:** early development / build foundation (not a finished operating system).

IRNIX OS is being developed as a branded, installable Linux distribution. The first milestone uses **Debian 13 (Trixie), amd64, systemd and XFCE** rather than attempting a new kernel. This gives the project a maintainable security/update base while leaving the desktop, installer experience, applications and branding under IRNIX control.

## First milestone

- Bootable hybrid ISO for x86-64 PCs and virtual machines.
- Debian 13 live system with XFCE desktop.
- NetworkManager for wired/Wi-Fi network management.
- Firmware packages from Debian's `non-free-firmware` component.
- Debian live installer for installation to disk.
- IRNIX identity files and a reproducible GitHub Actions build.

## Repository layout

- `build.sh` — local ISO build entry point (run on Debian/Ubuntu with live-build dependencies).
- `config/package-lists/irnix-os.list.chroot` — packages installed in the live system.
- `config/includes.chroot/` — IRNIX branding files copied into the image.
- `.github/workflows/irnix-os-iso.yml` — manually triggered ISO build and artifact upload.

## Build locally

On a Debian 13 host (recommended), install the build tools:

```bash
sudo apt update
sudo apt install -y live-build debootstrap squashfs-tools xorriso   isolinux syslinux-common grub-pc-bin grub-efi-amd64-bin mtools dosfstools
```

Then:

```bash
cd irnix-os
sudo ./build.sh
```

The generated ISO is expected at `live-image-amd64.hybrid.iso`.

## Build in GitHub Actions

Open **Actions → Build IRNIX OS ISO → Run workflow** on the development branch. The workflow uploads the ISO as a build artifact; it does not publish a public release automatically.

## Safety and scope

- Back up important data before installing any operating system.
- Test the ISO in a virtual machine first. The initial image is an engineering preview.
- Hardware compatibility, Secure Boot, graphics drivers, installer partitioning, updates, recovery and release signing still need dedicated testing.
- No Windows compatibility or independent kernel is claimed. IRNIX OS is a Debian-based Linux distribution.
