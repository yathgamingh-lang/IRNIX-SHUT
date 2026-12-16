@echo off
setlocal
set "BIN_DIR=%~dp0"
if exist "%BIN_DIR%irnix.exe" (
  "%BIN_DIR%irnix.exe" %*
  exit /b %errorlevel%
)
if exist "%BIN_DIR%irnix.js" (
  where node >nul 2>nul
  if %errorlevel% equ 0 (
    node "%BIN_DIR%irnix.js" %*
    exit /b %errorlevel%
  )
)
if exist "%LOCALAPPDATA%\IRNIX-SHUT\cli\dist\irnix.js" (
  if exist "%LOCALAPPDATA%\IRNIX-SHUT\runtime\node.exe" (
    "%LOCALAPPDATA%\IRNIX-SHUT\runtime\node.exe" "%LOCALAPPDATA%\IRNIX-SHUT\cli\dist\irnix.js" %*
    exit /b %errorlevel%
  )
  where node >nul 2>nul
  if %errorlevel% equ 0 (
    node "%LOCALAPPDATA%\IRNIX-SHUT\cli\dist\irnix.js" %*
    exit /b %errorlevel%
  )
)
echo [IRNIX ERROR] 'irnix' runtime not found. Run: irm https://raw.githubusercontent.com/yathgamingh-lang/IRNIX-SHUT/main/install.ps1 ^| iex 1>&2
exit /b 1
