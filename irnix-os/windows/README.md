# IRNIX OS for Windows 10 & Windows 11

IRNIX OS is the Windows customization, telemetry, and productivity layer inside the **IRNIX SHUT** ecosystem (`irnix-os/windows/`).

It provides a reversible desktop command layer on top of Windows 10 and Windows 11—never replacing `explorer.exe` or altering core Windows shell registration keys.

## Key Capabilities

1. **Electron Desktop Experience & Launcher**
   - Branded IRNIX OS desktop stage, live telemetry bar, dock pinning (`bottom` / `left` / `right`), wallpaper themes or custom local image picker, and density settings.
   - Start Menu-style searchable application launcher combining allowlisted Windows tools, File Explorer folder shortcuts (`This PC`, `Desktop`, `Documents`, `Downloads`, `Pictures`), and safe read-only Windows Start Menu `.lnk` discovery.
   - System tray integration and explicit **Return to Windows Desktop** minimize/hide workflow.

2. **IRNIX TE / Windhawk Management**
   - Local Windhawk binary detection, Windows PE version lookup, and `.wh.cpp` mod metadata parsing (`@name`, `@version`, `@author`, `@description`, registry `Disabled` state).
   - Verified mod enable/disable and mod uninstall with explicit user confirmation and automatic pre-change configuration backup.
   - Transparent capability matrix distinguishing supported local controls from intentionally unsupported actions (no unverified online mod script downloading or shell DLL injection).

3. **Rainmeter Studio**
   - Local Rainmeter detection (`Rainmeter.exe`, `Rainmeter.ini`, active skin `[Section] Active=1` state, and `SkinsPath` directory enumeration).
   - Confirmed skin activation, deactivation, and refresh strictly via documented `Rainmeter.exe` CLI verbs (`!ActivateConfig`, `!DeactivateConfig`, `!Refresh`).

4. **IRNIX OS Control Center**
   - Real Node `os` + read-only Windows CIM telemetry: Windows Edition/Build, Administrator elevation status, CPU model & live utilization, RAM breakdown, GPU & driver version, fixed NTFS/FAT32 drives, top processes, Windows startup entries, battery status, network interfaces, and allowlisted `ms-settings:` shortcuts.
   - Non-Windows or missing telemetry fields display explicit unavailable reasons instead of fabricated metrics.

5. **Safe Performance Engine**
   - Rule-based bottleneck indicators derived directly from live hardware telemetry, temp cache footprint, and backup freshness.
   - User-Temp-only scanner and cleanup engine (`%TEMP%`, `%LOCALAPPDATA%\Temp`) with pre-clean preview, explicit confirmation, locked-file resilience, and before/after file and byte counts. Protected folders (`Windows`, `System32`, `Documents`, `Downloads`, `Desktop`) are blocked.

6. **Backup & Recovery Engine**
   - Captures IRNIX OS preferences, Windhawk config files, and Rainmeter settings (not a full Windows OS recovery image).
   - Stores manifests with timestamp, version, file metadata, and SHA-256 checksums.
   - Pre-restore verification, restore preview, explicit confirmation, automatic pre-restore snapshot, and automatic rollback if a file write fails mid-restore.

7. **Firebase Account & Device Activation**
   - Shares IRNIX SHUT Firebase Authentication (`AuthGateScreen`) and `/api/activation/*` device license APIs with Electron `safeStorage` (Windows DPAPI) token protection.

## Requirements & Build Commands

- **Target OS**: Windows 10 (Build 10240+) and Windows 11 (x64)
- **Runtime (source build)**: Node.js 20+ LTS and npm

```powershell
cd irnix-os\windows
npm install
node scripts\generate-icons.mjs
npm run lint
npm test
npm run build
npm run build:electron
npm run build:win
```

### Outputs (`npm run build:win`)

- `release/IRNIX-OS-Setup-x64.exe` — NSIS per-user installer (`installer/installer.nsh` checks Win10+, preserves user AppData configs across upgrades, and cleans interrupted-install locks)
- `release/IRNIX-OS-Portable-x64.exe` — Standalone portable x64 Windows executable

### PowerShell Guided Source Installer

Compatible with Windows PowerShell 5.1 and PowerShell 7+:

```powershell
powershell -ExecutionPolicy Bypass -File irnix-os\windows\installer\IRNIX-OS-Setup.ps1
```

## Security Model

- Electron `BrowserWindow`: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`.
- Strict IPC sender verification (`event.senderFrame === mainWindow.webContents.mainFrame` + origin check).
- Strict navigation block (`will-navigate` + `setWindowOpenHandler(() => ({ action: 'deny' }))`).
- `execFile` (`shell: false`) everywhere; zero arbitrary PowerShell command strings from renderer input.
- Note: Authenticode code signing requires an external EV/OV code signing certificate provided in a real Windows CI/release pipeline; unsigned builds should be documented transparently during testing.
