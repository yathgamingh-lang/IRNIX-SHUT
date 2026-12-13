# IRNIX OS — Windows Edition (Genesis development)

IRNIX OS is a Windows-only desktop customization and productivity layer. It is not a bootable Linux distribution, does not replace Windows, and does not provide an OS image.

## Current working foundation

- Electron-based Windows Control Center prototype.
- Read-only Windows hardware preflight: OS build, architecture, CPU, logical cores, RAM, system-drive free space, GPU names, and administrator status.
- Local settings storage for theme preference, dock preference, animation preference, workspace count, and wallpaper preference.
- Local settings backup/restore with replacement recovery; this covers IRNIX preferences only, not Windows system files or registry state.
- Read-only detection of common Windhawk and Rainmeter installation paths, with explicit buttons to launch an already-installed app; it does not install, enable, configure, or remove third-party mods or skins.
- IPC is restricted to the packaged local UI. Renderer has no Node.js integration; context isolation, sandboxing, a restrictive Content Security Policy, and blocked popup navigation are enabled.
- Pull request CI builds an unsigned development installer and stores it as a short-lived Actions artifact. It is not a public or production release.

## Current limitations

The saved dock, animation, workspace, and wallpaper options are preferences only; this prototype does not replace the Windows taskbar, change Windows shell files, create virtual desktops, or install system modifications. IRNIX TE/Windhawk mod management and IRNIX Rainmeter skin management are not implemented; only read-only presence detection is available. The Hub catalog, signed installer, account login inside the desktop app, production coupon activation, Windows-level backup/rollback, and release updater are not yet available.

The existing IRNIX terminal remains the entry point. `/os` runs the Windows compatibility workflow. `/os install` intentionally remains unavailable until a signed, SHA-256-verifiable installer release and production activation flow exist.

## Build locally on Windows 10/11 x64

```powershell
cd irnix-os/windows
npm install
npm run dist
```

The unsigned development installer is written to `dist/`.

## Safety and upstream licensing

No Windows Defender, UAC, Windows Update, or security service is disabled. System-level modifications must require explicit user approval and provide backup, audit logs, safe mode, and rollback before they are enabled.

Do not copy upstream projects and merely rename their branding. Before bundling or modifying Windhawk, Rainmeter, Seelen UI, or other upstream projects, preserve their notices and comply with their licenses and source-offer obligations.


## Added local integrations (development branch)

- Windhawk 2.x CLI discovery and JSON mod inventory, catalog install by explicit mod ID, enable/disable/update, and confirmed removal. This requires a Windhawk build that includes `windhawk-cli.exe`; older builds fall back to unavailable status rather than pretending to manage mods.
- Rainmeter skin discovery from the standard Documents folder, activate/deactivate using Rainmeter bangs, and launch the official `.rmskin` installer after the user chooses a package.
- Windows System Restore point request and the native System Restore UI. Restore-point creation can require an elevated app and Windows System Protection to be enabled.
- Shortcuts to the native Windows Personalization and Colors settings.
- These are local Windows-only actions; the hosted website cannot execute them on a user's PC. They still require testing on supported Windows hardware.

## Signing

The Windows CI can sign the installer only when repository secrets `WINDOWS_CERTIFICATE_PFX` (base64-encoded PFX) and `WINDOWS_CERTIFICATE_PASSWORD` are configured. Without those secrets CI intentionally produces an unsigned development artifact and labels it as such. No certificate or private key is committed to this repository.

## Backup and recovery boundary

The existing preferences backup remains an IRNIX settings backup, not a full Windows image. The added System Restore integration can create a Windows restore point and open Windows' own restore workflow, but it is not a substitute for a tested full-volume/system-image backup to a separate physical drive. A production full-image backup/restore flow must be tested on the target PC and must never silently overwrite user data.


- Full Windows image backup: lists NTFS volumes on a separate physical disk and invokes Windows `wbadmin` to back up the system volume plus all critical volumes. It requires an elevated IRNIX OS process, an eligible external disk, and sufficient free space. Restore is performed through Windows Recovery Environment / System Image Recovery; the desktop app does not attempt to overwrite the running OS.
