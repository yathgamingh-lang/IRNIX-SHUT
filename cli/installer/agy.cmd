@echo off
setlocal
set "BIN_DIR=%~dp0"
if exist "%BIN_DIR%agy.exe" (
  "%BIN_DIR%agy.exe" %*
  exit /b %errorlevel%
)
if exist "%BIN_DIR%agy.js" (
  where node >nul 2>nul
  if %errorlevel% equ 0 (
    node "%BIN_DIR%agy.js" %*
    exit /b %errorlevel%
  )
)
if exist "%LOCALAPPDATA%\IRNIX-SHUT\cli\dist\agy.js" (
  if exist "%LOCALAPPDATA%\IRNIX-SHUT\runtime\node.exe" (
    "%LOCALAPPDATA%\IRNIX-SHUT\runtime\node.exe" "%LOCALAPPDATA%\IRNIX-SHUT\cli\dist\agy.js" %*
    exit /b %errorlevel%
  )
  where node >nul 2>nul
  if %errorlevel% equ 0 (
    node "%LOCALAPPDATA%\IRNIX-SHUT\cli\dist\agy.js" %*
    exit /b %errorlevel%
  )
)
echo [IRNIX ERROR] 'agy' runtime not found. Run 'irnix' in PowerShell or install IRNIX SHUT first. 1>&2
exit /b 1
