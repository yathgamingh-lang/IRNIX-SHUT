<#
.SYNOPSIS
  IRNIX SHUT Windows Uninstaller (User Scope)
.DESCRIPTION
  Safely revokes the PC's device registration (unless -KeepRegistration is passed),
  removes IRNIX SHUT CLI binaries and command wrappers from %LOCALAPPDATA%\IRNIX-SHUT,
  cleans User PATH safely without modifying unrelated entries, and preserves or purges
  ~/.irnix-shut configuration.
#>
[CmdletBinding()]
param(
  [switch]$KeepRegistration,
  [switch]$PurgeData
)

$ErrorActionPreference = 'Stop'

if ($env:OS -ne 'Windows_NT') {
  Write-Host '[IRNIX ERROR] uninstall.ps1 must be executed on Windows 10 or Windows 11.' -ForegroundColor Red
  exit 1
}

$InstallRoot = Join-Path $env:LOCALAPPDATA 'IRNIX-SHUT'
$BinDir = Join-Path $InstallRoot 'bin'
$ConfigDir = Join-Path $env:USERPROFILE '.irnix-shut'

Write-Host ''
Write-Host '  IRNIX SHUT AI — Safe User-Scope Uninstaller' -ForegroundColor Cyan
Write-Host ''

if (-not $KeepRegistration) {
  $IrnixBin = if (Test-Path -LiteralPath (Join-Path $BinDir 'irnix.exe')) {
    Join-Path $BinDir 'irnix.exe'
  } elseif (Test-Path -LiteralPath (Join-Path $BinDir 'irnix.cmd')) {
    Join-Path $BinDir 'irnix.cmd'
  } else {
    $null
  }
  if ($IrnixBin) {
    Write-Host '[IRNIX] Revoking PC registration on activation server...' -ForegroundColor Gray
    try {
      & "$IrnixBin" deactivate | Out-Null
    } catch {
      Write-Host '[IRNIX WARN] Activation server unreachable; continuing local uninstall.' -ForegroundColor Yellow
    }
  }
}

$UserPath = [Environment]::GetEnvironmentVariable('Path', 'User')
if ($UserPath) {
  $BinNorm = $BinDir.TrimEnd('\')
  $Filtered = ($UserPath -split ';') | Where-Object {
    $trimmed = $_.Trim()
    $trimmed -ne '' -and ($trimmed.TrimEnd('\').ToLowerInvariant() -ne $BinNorm.ToLowerInvariant())
  }
  [Environment]::SetEnvironmentVariable('Path', ($Filtered -join ';'), 'User')
  Write-Host "[IRNIX] Removed '$BinDir' from User PATH." -ForegroundColor Green
}

try {
  Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class IrnixUninstallEnv {
  [DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Auto)]
  public static extern IntPtr SendMessageTimeout(IntPtr hWnd, uint Msg, UIntPtr wParam, string lParam, uint fuFlags, uint uTimeout, out UIntPtr lpdwResult);
}
"@ -ErrorAction SilentlyContinue
  $res = [UIntPtr]::Zero
  [void][IrnixUninstallEnv]::SendMessageTimeout([IntPtr]0xffff, 0x001A, [UIntPtr]::Zero, 'Environment', 2, 3000, [ref]$res)
} catch {}

if (Test-Path -LiteralPath $InstallRoot) {
  try {
    Remove-Item -LiteralPath $InstallRoot -Recurse -Force
    Write-Host "[IRNIX] Removed $InstallRoot." -ForegroundColor Green
  } catch {
    Write-Host "[IRNIX WARN] Some files in $InstallRoot may be locked by another terminal. Close open terminals and re-run uninstall." -ForegroundColor Yellow
  }
}

if ($PurgeData -and (Test-Path -LiteralPath $ConfigDir)) {
  Remove-Item -LiteralPath $ConfigDir -Recurse -Force
  Write-Host "[IRNIX] Removed local configuration & credentials ($ConfigDir)." -ForegroundColor Green
} elseif (Test-Path -LiteralPath $ConfigDir) {
  Write-Host "[IRNIX] Preserved user configuration at $ConfigDir (pass -PurgeData to delete)." -ForegroundColor Gray
}

Write-Host ''
Write-Host '  IRNIX SHUT uninstalled cleanly.' -ForegroundColor Green
Write-Host ''
