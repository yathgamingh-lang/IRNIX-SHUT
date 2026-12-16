# IRNIX OS (Windows 10 / Windows 11) — PowerShell Setup & Repair Script
# Compatible with Windows PowerShell 5.1 and PowerShell 7+.
[CmdletBinding()]
param(
    [switch]$AllUsers,
    [switch]$PreserveSettings = $true,
    [switch]$ForceRepair,
    [string]$InstallDir = "$env:LOCALAPPDATA\Programs\IRNIX-OS-Windows"
)

$ErrorActionPreference = "Stop"

Write-Host "=========================================================" -ForegroundColor Green
Write-Host "  IRNIX OS for Windows 10/11 — Guided Setup & Repair     " -ForegroundColor Green
Write-Host "  IRNIX SHUT Productivity & Customization Layer          " -ForegroundColor DarkGreen
Write-Host "=========================================================" -ForegroundColor Green

if ($env:OS -ne "Windows_NT") {
    throw "IRNIX OS Windows setup requires Windows 10 or Windows 11."
}

$osInfo = Get-CimInstance -ClassName Win32_OperatingSystem
$buildNumber = [int]$osInfo.BuildNumber
if ($buildNumber -lt 10240) {
    throw "Windows 10 (build 10240+) or Windows 11 is required. Detected build $buildNumber."
}
$osLabel = if ($buildNumber -ge 22000) { "Windows 11 (Build $buildNumber)" } else { "Windows 10 (Build $buildNumber)" }
Write-Host "[1/6] OS Compatibility Verified: $osLabel"

if (-not [Environment]::Is64BitOperatingSystem) {
    throw "IRNIX OS requires 64-bit Windows (x64)."
}

if ($AllUsers) {
    $InstallDir = "$env:ProgramFiles\IRNIX-OS-Windows"
}

Write-Host "[2/6] Checking Node.js 20+ prerequisite..."
$nodeCmd = Get-Command node.exe -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $nodeCmd) {
    Write-Warning "Node.js 20+ LTS is required for source installation. Install Node.js 20+ or run prebuilt IRNIX-OS-Setup-x64.exe."
    exit 1
}
$majorVer = [int](& $nodeCmd.Source -p "process.versions.node.split('.')[0]")
if ($majorVer -lt 20) {
    Write-Warning "Detected Node.js v$majorVer. Node.js 20+ is required."
    exit 1
}

$UserDataDir = Join-Path $env:APPDATA "irnix-os-windows"
$LockFile = Join-Path $UserDataDir "install-lock.tmp"
New-Item -ItemType Directory -Force -Path $UserDataDir | Out-Null

# Interrupted-install recovery check
$StagingDir = "$InstallDir.staging"
$RollbackDir = "$InstallDir.rollback"
if (Test-Path -LiteralPath $LockFile) {
    Write-Warning "Detected incomplete prior installation lock. Cleaning leftover staging artifacts..."
    if (Test-Path -LiteralPath $StagingDir) { Remove-Item -LiteralPath $StagingDir -Recurse -Force }
    if ((Test-Path -LiteralPath $RollbackDir) -and (-not (Test-Path -LiteralPath $InstallDir))) {
        Move-Item -LiteralPath $RollbackDir -Destination $InstallDir -Force
        Write-Host "Restored previous working installation directory from rollback snapshot."
    }
    Remove-Item -LiteralPath $LockFile -Force -ErrorAction SilentlyContinue
}

Set-Content -LiteralPath $LockFile -Value (Get-Date -Format "o") -Encoding UTF8

try {
    Write-Host "[3/6] Preserving existing user preferences & backups..."
    if ($PreserveSettings -and (Test-Path -LiteralPath $UserDataDir)) {
        $SafetyDir = Join-Path $UserDataDir "upgrade-safety"
        New-Item -ItemType Directory -Force -Path $SafetyDir | Out-Null
        $PrefsFile = Join-Path $UserDataDir "preferences.json"
        if (Test-Path -LiteralPath $PrefsFile) {
            Copy-Item -LiteralPath $PrefsFile -Destination (Join-Path $SafetyDir "preferences.pre-setup.json") -Force
        }
    }

    Write-Host "[4/6] Preparing staged installation in: $StagingDir"
    if (Test-Path -LiteralPath $StagingDir) { Remove-Item -LiteralPath $StagingDir -Recurse -Force }
    New-Item -ItemType Directory -Force -Path $StagingDir | Out-Null

    $SourceRoot = Split-Path -Parent $PSScriptRoot
    $ItemsToCopy = Get-ChildItem -LiteralPath $SourceRoot -Force | Where-Object {
        $_.Name -notin @("node_modules", "release", "dist", "dist-electron", ".irnix-install-staging")
    }
    foreach ($item in $ItemsToCopy) {
        Copy-Item -LiteralPath $item.FullName -Destination (Join-Path $StagingDir $item.Name) -Recurse -Force
    }

    Write-Host "[5/6] Installing dependencies and building IRNIX OS..."
    Push-Location -LiteralPath $StagingDir
    try {
        & npm install --no-audit --no-fund
        if ($LASTEXITCODE -ne 0) { throw "npm install failed with exit code $LASTEXITCODE" }
        & node scripts/generate-icons.mjs
        if ($LASTEXITCODE -ne 0) { throw "Icon generation failed with exit code $LASTEXITCODE" }
        & npm run build
        if ($LASTEXITCODE -ne 0) { throw "Renderer build failed with exit code $LASTEXITCODE" }
        & npm run build:electron
        if ($LASTEXITCODE -ne 0) { throw "Electron main build failed with exit code $LASTEXITCODE" }
    } finally {
        Pop-Location
    }

    # Atomic swap with rollback safeguard
    if (Test-Path -LiteralPath $RollbackDir) { Remove-Item -LiteralPath $RollbackDir -Recurse -Force }
    if (Test-Path -LiteralPath $InstallDir) {
        if ($ForceRepair) {
            Remove-Item -LiteralPath $InstallDir -Recurse -Force
        } else {
            Move-Item -LiteralPath $InstallDir -Destination $RollbackDir -Force
        }
    }
    Move-Item -LiteralPath $StagingDir -Destination $InstallDir -Force
    if (Test-Path -LiteralPath $RollbackDir) { Remove-Item -LiteralPath $RollbackDir -Recurse -Force }

    Write-Host "[6/6] Creating Desktop and Start Menu shortcuts..."
    $WshShell = New-Object -ComObject WScript.Shell
    $PortableBat = Join-Path $InstallDir "installer\IRNIX-OS-Portable.bat"
    $IconIco = Join-Path $InstallDir "assets\icon.ico"

    $DesktopShortcut = $WshShell.CreateShortcut((Join-Path "$env:USERPROFILE\Desktop" "IRNIX OS.lnk"))
    $DesktopShortcut.TargetPath = $PortableBat
    $DesktopShortcut.WorkingDirectory = $InstallDir
    $DesktopShortcut.Description = "IRNIX OS for Windows"
    if (Test-Path -LiteralPath $IconIco) { $DesktopShortcut.IconLocation = $IconIco }
    $DesktopShortcut.Save()

    $StartMenuDir = Join-Path $env:APPDATA "Microsoft\Windows\Start Menu\Programs\IRNIX OS"
    New-Item -ItemType Directory -Force -Path $StartMenuDir | Out-Null
    $StartShortcut = $WshShell.CreateShortcut((Join-Path $StartMenuDir "IRNIX OS.lnk"))
    $StartShortcut.TargetPath = $PortableBat
    $StartShortcut.WorkingDirectory = $InstallDir
    $StartShortcut.Description = "IRNIX OS for Windows"
    if (Test-Path -LiteralPath $IconIco) { $StartShortcut.IconLocation = $IconIco }
    $StartShortcut.Save()

    Remove-Item -LiteralPath $LockFile -Force -ErrorAction SilentlyContinue
    Write-Host "IRNIX OS installation complete! Launch from Desktop or Start Menu." -ForegroundColor Green
} catch {
    Write-Warning "Setup encountered an error: $($_.Exception.Message)"
    if ((Test-Path -LiteralPath $RollbackDir) -and (-not (Test-Path -LiteralPath $InstallDir))) {
        Move-Item -LiteralPath $RollbackDir -Destination $InstallDir -Force
        Write-Host "Rolled back previous working IRNIX OS install." -ForegroundColor Yellow
    }
    if (Test-Path -LiteralPath $StagingDir) {
        Remove-Item -LiteralPath $StagingDir -Recurse -Force -ErrorAction SilentlyContinue
    }
    Remove-Item -LiteralPath $LockFile -Force -ErrorAction SilentlyContinue
    throw
}
