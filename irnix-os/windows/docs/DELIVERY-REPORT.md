# IRNIX OS (Windows Edition) — Engineering Delivery Report

## 1. Scope & Non-Interference Guarantee

All implementation work was strictly isolated inside `irnix-os/windows/`.
Zero existing files belonging to **IRNIX CAPITAL** (`desktop-app/`), **IRNIX RIVALRI** (`android-app/`), **IRNIX Terminal** (`cli/`), **IRNIX ONEKEY**, `.github/` workflows, `server.ts`, or core website routes were altered, renamed, or deleted.

## 2. Files Created Under `irnix-os/windows/`

- `package.json`, `tsconfig.json`, `tsconfig.electron.json`, `vite.config.ts`, `index.html`, `src/os.css`
- `scripts/generate-icons.mjs` & generated `assets/icon.png` + `assets/icon.ico`
- `scripts/create-source-archive.mjs`
- `installer/installer.nsh`, `installer/IRNIX-OS-Setup.ps1`, `installer/IRNIX-OS-Portable.bat`
- Electron Main & Modules:
  - `electron/main.ts`
  - `electron/preload.ts`
  - `electron/modules/types.ts`
  - `electron/modules/commandRunner.ts`
  - `electron/modules/settingsStore.ts`
  - `electron/modules/windowsCompat.ts`
  - `electron/modules/systemControlCenter.ts`
  - `electron/modules/windhawkManager.ts`
  - `electron/modules/rainmeterManager.ts`
  - `electron/modules/performanceEngine.ts`
  - `electron/modules/backupManager.ts`
  - `electron/modules/desktopLauncher.ts`
  - `electron/modules/activationBridge.ts`
- React Desktop Workspace:
  - `src/main.tsx`, `src/App.tsx`, `src/types.ts`
  - `src/components/ConfirmationModal.tsx`
  - `src/components/DesktopWorkspaceView.tsx`
  - `src/components/WindhawkView.tsx`
  - `src/components/RainmeterView.tsx`
  - `src/components/ControlCenterView.tsx`
  - `src/components/PerformanceView.tsx`
  - `src/components/BackupRecoveryView.tsx`
  - `src/components/ActivationAndSettingsView.tsx`
- Automated Test Suites:
  - `tests/systemAndCompat.test.ts`
  - `tests/settingsAndActivation.test.ts`
  - `tests/backupAndRecovery.test.ts`
  - `tests/windhawkAndRainmeter.test.ts`
  - `tests/performanceAndSecurity.test.ts`
- Documentation:
  - `README.md`, `docs/DELIVERY-REPORT.md`

## 3. Verified Results in Current Build Environment (Linux Container)

- `node irnix-os/windows/scripts/generate-icons.mjs` — Passed (generated `icon.png` 1,686 B and `icon.ico` 1,708 B)
- `npm --prefix irnix-os/windows run lint` (`tsc --noEmit && tsc -p tsconfig.electron.json --noEmit`) — Passed (0 errors)
- `npm --prefix irnix-os/windows run build` (`tsc && vite build`) — Passed (`dist/` bundle built cleanly)
- `npm --prefix irnix-os/windows run build:electron` (`tsc -p tsconfig.electron.json`) — Passed (`dist-electron/` emitted cleanly)
- `npm --prefix irnix-os/windows test` (`tsx --test tests/*.test.ts`) — **17 / 17 tests passed** (using mocked Windows CIM/PowerShell/registry runners, temporary filesystem isolation, and simulated failure hooks)

## 4. Items Requiring Real Windows 10 / Windows 11 Hardware Verification

Because this engineering container runs Linux (`win32` kernel, Windows DPAPI, CIM/WMI, and NSIS Windows runtime are absent):

1. Packaging Windows binaries (`npm run build:win`) to emit and sign `IRNIX-OS-Setup-x64.exe` and `IRNIX-OS-Portable-x64.exe` on Windows x64 or a Wine-enabled Windows runner.
2. Executing `installer/IRNIX-OS-Setup.ps1` end-to-end on real Windows 10 (build 10240+) and Windows 11 under PowerShell 5.1 and PowerShell 7+.
3. Live Windows CIM/PowerShell hardware telemetry queries (`Win32_OperatingSystem`, `Win32_VideoController`, `Win32_LogicalDisk`, `Win32_StartupCommand`, `Win32_Battery`).
4. Live `ms-settings:` URI launches, Windows Start Menu `.lnk` launches, and `explorer.exe` folder openings.
5. Live local detection and control against real installed **Windhawk** (`HKLM\SOFTWARE\Windhawk\Engine\Mods`) and **Rainmeter** (`!ActivateConfig` / `!DeactivateConfig` / `!Refresh`).
6. Live Windows DPAPI (`safeStorage`) persistence across Electron relaunches and Tray minimize/restore UX.
