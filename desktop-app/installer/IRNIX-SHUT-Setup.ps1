# IRNIX SHUT AI — Windows 10 & 11 Setup Wizard (PowerShell)
param(
    [switch]$AllUsers,
    [string]$InstallDir = "$env:LOCALAPPDATA\Programs\IRNIX-SHUT-AI"
)

$ErrorActionPreference = "Stop"
Write-Host "==================================================" -ForegroundColor Green
Write-Host "  IRNIX SHUT AI v2.0.0 — Windows Setup Wizard     " -ForegroundColor Green
Write-Host "==================================================" -ForegroundColor Green

if ($AllUsers) {
    $InstallDir = "$env:ProgramFiles\IRNIX-SHUT-AI"
}

Write-Host "[1/4] Checking Node.js 20+ runtime..."
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Warning "Node.js is required to compile or run the local Electron bundle. Install Node.js LTS from https://nodejs.org/"
    exit 1
}

Write-Host "[2/4] Preparing destination: $InstallDir"
New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
Copy-Item -Path "$PSScriptRoot\..\*" -Destination $InstallDir -Recurse -Force -Exclude "node_modules","release"

Write-Host "[3/4] Installing desktop dependencies and building..."
Push-Location $InstallDir
npm install
npm run build
npm run build:electron

Write-Host "[4/4] Creating Desktop & Start Menu shortcuts..."
$WshShell = New-Object -ComObject WScript.Shell
$DesktopShortcut = $WshShell.CreateShortcut("$env:USERPROFILE\Desktop\IRNIX SHUT AI.lnk")
$DesktopShortcut.TargetPath = "$InstallDir\installer\IRNIX-SHUT-Portable.bat"
$DesktopShortcut.WorkingDirectory = $InstallDir
$DesktopShortcut.Description = "IRNIX SHUT AI Personal Assistant"
$DesktopShortcut.Save()

$StartMenuDir = "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\IRNIX SHUT AI"
New-Item -ItemType Directory -Force -Path $StartMenuDir | Out-Null
$StartShortcut = $WshShell.CreateShortcut("$StartMenuDir\IRNIX SHUT AI.lnk")
$StartShortcut.TargetPath = "$InstallDir\installer\IRNIX-SHUT-Portable.bat"
$StartShortcut.WorkingDirectory = $InstallDir
$StartShortcut.Save()

Pop-Location
Write-Host "Installation complete! Launch IRNIX SHUT AI from your Desktop or Start Menu." -ForegroundColor Green
