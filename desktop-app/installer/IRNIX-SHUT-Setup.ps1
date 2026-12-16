# IRNIX SHUT AI / IRNIX CAPITAL — Windows 10 & 11 Setup Wizard (PowerShell 5.1 & 7+)
[CmdletBinding()]
param(
    [switch]$AllUsers,
    [string]$InstallDir = "$env:LOCALAPPDATA\Programs\IRNIX-SHUT-AI"
)

$ErrorActionPreference = "Stop"
Write-Host "==================================================" -ForegroundColor Green
Write-Host "  IRNIX CAPITAL Desktop v2.0.0 — Windows Setup    " -ForegroundColor Green
Write-Host "==================================================" -ForegroundColor Green

if ($env:OS -ne "Windows_NT") {
    throw "IRNIX CAPITAL Desktop setup requires Windows 10 or Windows 11."
}

if ($AllUsers) {
    $InstallDir = "$env:ProgramFiles\IRNIX-SHUT-AI"
}

Write-Host "[1/4] Checking Node.js 20+ runtime..."
$nodeCmd = Get-Command node.exe -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $nodeCmd) {
    Write-Warning "Node.js 20+ LTS is required to build from source bundle. Install from https://nodejs.org/ or use precompiled IRNIX-CAPITAL-Setup-x64.exe."
    exit 1
}
$majorVer = & $nodeCmd.Source -p "process.versions.node.split('.')[0]"
if ([int]$majorVer -lt 20) {
    Write-Warning "Detected Node.js v$majorVer. Node.js 20+ is required."
    exit 1
}

Write-Host "[2/4] Preparing destination: $InstallDir"
New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
$SourceRoot = Split-Path -Parent $PSScriptRoot
Copy-Item -Path (Join-Path $SourceRoot "*") -Destination $InstallDir -Recurse -Force -Exclude "node_modules","release"

Write-Host "[3/4] Installing desktop dependencies and building..."
Push-Location -LiteralPath $InstallDir
try {
    & npm install --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) { throw "npm install failed with exit code $LASTEXITCODE" }
    & npm run build
    if ($LASTEXITCODE -ne 0) { throw "npm run build failed with exit code $LASTEXITCODE" }
    & npm run build:electron
    if ($LASTEXITCODE -ne 0) { throw "npm run build:electron failed with exit code $LASTEXITCODE" }
} finally {
    Pop-Location
}

Write-Host "[4/4] Creating Desktop & Start Menu shortcuts..."
$WshShell = New-Object -ComObject WScript.Shell
$DesktopShortcut = $WshShell.CreateShortcut((Join-Path "$env:USERPROFILE\Desktop" "IRNIX CAPITAL.lnk"))
$DesktopShortcut.TargetPath = (Join-Path $InstallDir "installer\IRNIX-SHUT-Portable.bat")
$DesktopShortcut.WorkingDirectory = $InstallDir
$DesktopShortcut.Description = "IRNIX CAPITAL Desktop AI Assistant"
$DesktopShortcut.Save()

$StartMenuDir = Join-Path $env:APPDATA "Microsoft\Windows\Start Menu\Programs\IRNIX CAPITAL"
New-Item -ItemType Directory -Force -Path $StartMenuDir | Out-Null
$StartShortcut = $WshShell.CreateShortcut((Join-Path $StartMenuDir "IRNIX CAPITAL.lnk"))
$StartShortcut.TargetPath = (Join-Path $InstallDir "installer\IRNIX-SHUT-Portable.bat")
$StartShortcut.WorkingDirectory = $InstallDir
$StartShortcut.Save()

Write-Host "Installation complete! Launch IRNIX CAPITAL from your Desktop or Start Menu." -ForegroundColor Green
