@echo off
title IRNIX SHUT AI Portable
cd /d "%~dp0\.."
if not exist "node_modules" (
  echo Installing IRNIX SHUT AI desktop runtime...
  call npm install
)
if not exist "dist-electron\main.js" (
  call npm run build
  call npm run build:electron
)
call "%~dp0\..\node_modules\.bin\electron.cmd" .
