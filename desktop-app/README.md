# IRNIX SHUT AI — Windows Desktop Application (v2.0.0)

IRNIX SHUT AI is a native Windows 10 & Windows 11 (64-bit) personal AI operating assistant built with **Electron**, **React**, **TypeScript**, **SQLite (`better-sqlite3`)**, and **Windows DPAPI (`safeStorage`)**.

## System Requirements
- Windows 10 (64-bit, 1909+) or Windows 11 (64-bit)
- Node.js 20+ LTS (for building from source or running portable mode)
- 4 GB RAM minimum (8 GB+ recommended; 16 GB+ for local Ollama / GGUF models)
- 600 MB free disk space (plus optional local model storage)

## Quick Installation (Windows 10 / 11)
1. Extract the downloaded `IRNIX-SHUT-Windows-Setup-2.0.0.zip` archive.
2. Right-click `installer\IRNIX-SHUT-Setup.ps1` and select **Run with PowerShell** (or run `powershell -ExecutionPolicy Bypass -File .\installer\IRNIX-SHUT-Setup.ps1`).
3. Or double-click `installer\IRNIX-SHUT-Portable.bat` for portable execution without system-wide installation.

## Building Standalone `.exe` Installer & Portable `.exe` on Windows
```powershell
cd desktop-app
npm install
npm run build:win
```
Generated outputs in `desktop-app/release/`:
- `IRNIX SHUT AI Setup 2.0.0.exe` (64-bit NSIS installation wizard with Desktop & Start Menu shortcuts + Uninstaller)
- `IRNIX-SHUT-AI-2.0.0-Portable-x64.exe` (64-bit portable executable)

## Security Architecture
- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`
- API keys encrypted locally via Windows DPAPI (`safeStorage.encryptString`)
- Allowlisted app launching (`chrome`, `edge`, `vscode`, `notepad`, `explorer`, `terminal`, etc.)
- `LOW` / `MEDIUM` / `HIGH` risk classification with explicit user confirmation and Emergency Stop
