@echo off
setlocal
cd /d "%~dp0\.."
where npx >nul 2>nul
if errorlevel 1 (
  echo Node.js 20+ with npx is required to run IRNIX OS from source bundle.
  pause
  exit /b 1
)
if not exist "dist-electron\main.js" (
  echo Building IRNIX OS Electron shell...
  call npm run build && call npm run build:electron
  if errorlevel 1 (
    echo Build failed. Run installer\IRNIX-OS-Setup.ps1 to repair.
    pause
    exit /b 1
  )
)
start "" npx electron .
