<#
.SYNOPSIS
  IRNIX SHUT Official Global Windows Installer (Windows 10 & 11 x64 - PowerShell 5.1 & 7+)
.DESCRIPTION
  Supports global one-command installation on Windows 10 & 11 (64-bit x64):
    irm https://raw.githubusercontent.com/yathgamingh-lang/IRNIX-SHUT/main/install.ps1 | iex
  or directly from your hosted IRNIX SHUT server:
    irm https://YOUR-HOSTED-DOMAIN/install.ps1 | iex

  Actions performed:
    1. Detects Windows 10/11 version and 64-bit CPU architecture (PS 5.1 & PS 7 compatible).
    2. Queries GitHub Releases API (or configured HTTPS Release Manifest) for latest binaries & SHA-256 sums.
    3. Downloads standalone Windows executables (irnix.exe & agy.exe) or verified bundle + Node.js runtime.
    4. Verifies cryptographic SHA-256 digests and Authenticode signatures before touching user directories.
    5. Preserves existing ~/.irnix-shut/config.json & device-registration.dat DPAPI credentials across upgrades,
       while safely migrating legacy http://localhost:3000 endpoints to the configured HTTPS production backend.
    6. Registers global 'irnix' and 'agy' commands in User PATH across PowerShell 5.1, PowerShell 7, and CMD.
    7. Verifies both 'irnix' and 'agy' commands and offers to launch 'irnix' cleanly.

  Security: Never disables Windows Defender, antivirus, or PowerShell ExecutionPolicy.
#>
[CmdletBinding()]
param(
  [string]$GitHubOwner   = $(if ($env:IRNIX_GITHUB_OWNER)   { $env:IRNIX_GITHUB_OWNER }   else { 'yathgamingh-lang' }),
  [string]$GitHubRepo    = $(if ($env:IRNIX_GITHUB_REPO)    { $env:IRNIX_GITHUB_REPO }    else { 'IRNIX-SHUT' }),
  [string]$StudioUrl     = $(if ($env:IRNIX_STUDIO_URL)     { $env:IRNIX_STUDIO_URL }     else { '' }),
  [string]$ActivationUrl = $(if ($env:IRNIX_ACTIVATION_URL) { $env:IRNIX_ACTIVATION_URL } else { '' }),
  [string]$BaseUrl       = $(if ($env:IRNIX_BASE_URL)       { $env:IRNIX_BASE_URL }       else { '' }),
  [string]$Version       = 'latest',
  [switch]$InstallDesktop,
  [switch]$Launch,
  [switch]$NoAutoLaunch
)

$ErrorActionPreference = 'Stop'
$DefaultProductionUrl = 'https://irnix-shut.onrender.com'

# Enable TLS 1.2 (and TLS 1.3 where .NET Framework / .NET Core supports it) cleanly on both PS 5.1 & PS 7
try {
  $secProto = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
  try {
    $secProto = $secProto -bor ([Net.SecurityProtocolType]'Tls13')
  } catch {}
  [Net.ServicePointManager]::SecurityProtocol = $secProto
} catch {}

function Write-Step([string]$Msg) { Write-Host "[IRNIX] $Msg" -ForegroundColor Green }
function Write-Info([string]$Msg) { Write-Host "        $Msg" -ForegroundColor Gray }
function Write-WarnMsg([string]$Msg) { Write-Host "[IRNIX WARN] $Msg" -ForegroundColor Yellow }
function Fail-Irnix([string]$Reason) {
  Write-Host ""
  Write-Host "[IRNIX ERROR] $Reason" -ForegroundColor Red
  throw $Reason
}

function Write-Utf8NoBom([string]$FilePath, [string]$Text) {
  $enc = New-Object System.Text.UTF8Encoding($false)
  [System.IO.File]::WriteAllText($FilePath, $Text, $enc)
}

function Test-LoopbackHttpUrl([string]$CandidateUrl) {
  if ([string]::IsNullOrWhiteSpace($CandidateUrl)) { return $false }
  return ($CandidateUrl.Trim() -match '^http://(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(/.*)?$')
}

function Resolve-SafeRemoteOrLocalUrl([string]$CandidateUrl) {
  $clean = $CandidateUrl.Trim().TrimEnd('/')
  if ($clean -match '^https://') { return $clean }
  if (Test-LoopbackHttpUrl $clean) { return $clean }
  Fail-Irnix "Activation/Studio server URL must use HTTPS for remote hosts (got: $clean)."
}

if ($env:OS -ne 'Windows_NT') {
  Fail-Irnix "IRNIX SHUT Windows Installer must be executed on Windows 10 or Windows 11."
}

if ($GitHubOwner -eq '__IRNIX_GITHUB_OWNER__' -or [string]::IsNullOrWhiteSpace($GitHubOwner) -or $GitHubOwner -eq 'USERNAME') {
  Fail-Irnix @"
GitHub repository owner is not configured yet in this copy of install.ps1.
Set your GitHub username before running, or run directly from your hosted IRNIX server:
  `$env:IRNIX_GITHUB_OWNER = 'YOUR-GITHUB-USERNAME'; irm https://raw.githubusercontent.com/YOUR-GITHUB-USERNAME/$GitHubRepo/main/install.ps1 | iex
"@
}

# PowerShell 5.1 & 7 compatible CPU architecture detection
$arch = ''
try {
  $arch = [System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString()
} catch {
  if ([Environment]::Is64BitOperatingSystem) {
    $procArch = if ($env:PROCESSOR_ARCHITEW6432) { $env:PROCESSOR_ARCHITEW6432 } else { $env:PROCESSOR_ARCHITECTURE }
    $arch = if ($procArch -eq 'AMD64') { 'X64' } else { $procArch }
  } else {
    $arch = $env:PROCESSOR_ARCHITECTURE
  }
}

$osCaption = $null
try {
  $osCaption = (Get-CimInstance Win32_OperatingSystem -ErrorAction SilentlyContinue).Caption
} catch {
  try {
    $osCaption = (Get-WmiObject Win32_OperatingSystem -ErrorAction SilentlyContinue).Caption
  } catch {}
}
if (-not $osCaption) { $osCaption = "Windows NT $([System.Environment]::OSVersion.Version)" }

$effectiveProdUrl = if ($BaseUrl) {
  Resolve-SafeRemoteOrLocalUrl $BaseUrl
} elseif ($StudioUrl) {
  Resolve-SafeRemoteOrLocalUrl $StudioUrl
} elseif ($ActivationUrl) {
  Resolve-SafeRemoteOrLocalUrl $ActivationUrl
} elseif ($env:IRNIX_PRODUCTION_URL) {
  Resolve-SafeRemoteOrLocalUrl $env:IRNIX_PRODUCTION_URL
} else {
  $DefaultProductionUrl.TrimEnd('/')
}

Write-Host ""
Write-Host "  IRNIX SHUT AI - Global Windows Installer (PS $($PSVersionTable.PSVersion.Major).$($PSVersionTable.PSVersion.Minor))" -ForegroundColor Cyan
Write-Host "  OS: $osCaption | Architecture: $arch" -ForegroundColor Gray
Write-Host "  Backend: $effectiveProdUrl" -ForegroundColor Gray
Write-Host "  GitHub: https://github.com/$GitHubOwner/$GitHubRepo" -ForegroundColor Gray
Write-Host ""

if ($arch -notin @('X64', 'AMD64')) {
  Fail-Irnix "Unsupported CPU architecture '$arch'. IRNIX SHUT requires 64-bit Windows (x64)."
}

if ($GitHubOwner -notmatch '^[a-zA-Z0-9-]+$' -or $GitHubRepo -notmatch '^[a-zA-Z0-9._-]+$') {
  Fail-Irnix "Invalid GitHub owner or repository format."
}

$ghHeaders = @{
  'User-Agent' = 'IRNIX-SHUT-Windows-Installer/1.0'
  'Accept'     = 'application/vnd.github+json'
}

$releaseApiUrl = if ($Version -eq 'latest') {
  "https://api.github.com/repos/$GitHubOwner/$GitHubRepo/releases/latest"
} else {
  "https://api.github.com/repos/$GitHubOwner/$GitHubRepo/releases/tags/$Version"
}

function Verify-ExeSignature([string]$ExePath) {
  $sig = Get-AuthenticodeSignature -FilePath $ExePath -ErrorAction SilentlyContinue
  if (-not $sig) { return }
  switch ($sig.Status) {
    'Valid' {
      Write-Step "Authenticode digital signature VALID ($($sig.SignerCertificate.Subject))"
    }
    'NotSigned' {
      Write-WarnMsg "Authenticode signature not present (unsigned CI release); integrity relies on SHA-256 verification."
    }
    default {
      Fail-Irnix ('Authenticode signature check FAILED - ' + [string]$sig.Status + ' - ' + [string]$sig.StatusMessage + '. Aborting installation.')
    }
  }
}

$tempDir = Join-Path ([System.IO.Path]::GetTempPath()) ("irnix-inst-" + [Guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Force -Path $tempDir | Out-Null

$InstallRoot = Join-Path $env:LOCALAPPDATA "IRNIX-SHUT"
$BinDir = Join-Path $InstallRoot "bin"
$BackupDir = Join-Path $InstallRoot "backup"
$ConfigDir = Join-Path $env:USERPROFILE ".irnix-shut"
$tagName = 'v1.0.0'
$usedServerManifest = $false

try {
  New-Item -ItemType Directory -Force -Path $InstallRoot, $BinDir, $ConfigDir | Out-Null

  # Backup previous bin directory cleanly before modifying anything
  if (Test-Path -LiteralPath $BinDir) {
    if (Test-Path -LiteralPath $BackupDir) { Remove-Item -LiteralPath $BackupDir -Recurse -Force -ErrorAction SilentlyContinue }
    if (Get-ChildItem -LiteralPath $BinDir -ErrorAction SilentlyContinue) {
      Copy-Item -LiteralPath $BinDir -Destination $BackupDir -Recurse -Force
    }
  }

  $release = $null
  $assets = @()
  if (-not $BaseUrl) {
    Write-Step "Checking official GitHub Releases API..."
    try {
      $release = Invoke-RestMethod -Uri $releaseApiUrl -Headers $ghHeaders -TimeoutSec 20 -UseBasicParsing
      $tagName = [string]$release.tag_name
      $assets = @($release.assets)
    } catch {
      Write-WarnMsg "GitHub Release lookup unavailable ($($_.Exception.Message)). Falling back to official release server manifest..."
    }
  }

  $irnixExeStage = Join-Path $tempDir "irnix.exe"
  $agyExeStage = Join-Path $tempDir "agy.exe"
  $installedMode = ''

  if ($assets.Count -gt 0) {
    $sumsAsset = $assets | Where-Object { $_.name -eq 'SHA256SUMS.txt' } | Select-Object -First 1
    if (-not $sumsAsset) {
      Fail-Irnix "GitHub Release '$tagName' is missing SHA256SUMS.txt. Refusing unverified installation."
    }

    $sumsFile = Join-Path $tempDir "SHA256SUMS.txt"
    Invoke-WebRequest -Uri $sumsAsset.browser_download_url -OutFile $sumsFile -Headers $ghHeaders -TimeoutSec 30 -UseBasicParsing
    $expectedHashes = @{}
    foreach ($line in (Get-Content -LiteralPath $sumsFile)) {
      if ($line -match '^\s*([a-fA-F0-9]{64})\s+\*?(.+?)\s*$') {
        $expectedHashes[$matches[2].Trim()] = $matches[1].ToLowerInvariant()
      }
    }

    $DownloadVerifiedGh = {
      param([string[]]$CandidateNames, [string]$DestPath)
      foreach ($assetName in $CandidateNames) {
        $asset = $assets | Where-Object { $_.name -eq $assetName } | Select-Object -First 1
        if (-not $asset) { continue }
        if (-not $expectedHashes.ContainsKey($assetName)) {
          Fail-Irnix "Asset '$assetName' does not have a matching SHA-256 entry in SHA256SUMS.txt."
        }
        Write-Step "Downloading $assetName ($tagName)..."
        Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $DestPath -Headers $ghHeaders -TimeoutSec 120 -UseBasicParsing
        $actual = (Get-FileHash -Path $DestPath -Algorithm SHA256).Hash.ToLowerInvariant()
        $expected = $expectedHashes[$assetName]
        if ($actual -ne $expected) {
          Fail-Irnix "SHA-256 checksum mismatch for $assetName! Expected $expected, got $actual."
        }
        Write-Step "SHA-256 verified ($actual)"
        if ($DestPath.EndsWith('.exe')) {
          Verify-ExeSignature $DestPath
        }
        return $true
      }
      return $false
    }

    $hasIrnix = & $DownloadVerifiedGh @('irnix.exe', 'IRNIX-SHUT-CLI-Portable-x64.exe') $irnixExeStage
    $hasAgy = & $DownloadVerifiedGh @('agy.exe', 'IRNIX-SHUT-AGY-Portable-x64.exe') $agyExeStage

    if ($hasIrnix -and $hasAgy) {
      Copy-Item -LiteralPath $irnixExeStage -Destination (Join-Path $BinDir "irnix.exe") -Force
      Copy-Item -LiteralPath $agyExeStage -Destination (Join-Path $BinDir "agy.exe") -Force
      Write-Utf8NoBom (Join-Path $BinDir "irnix.cmd") "@echo off`r`n`"%~dp0irnix.exe`" %*`r`n"
      Write-Utf8NoBom (Join-Path $BinDir "agy.cmd") "@echo off`r`n`"%~dp0agy.exe`" %*`r`n"
      Write-Utf8NoBom (Join-Path $BinDir 'irnix.ps1') ('& "$PSScriptRoot\irnix.exe" @args' + [Environment]::NewLine + 'exit $LASTEXITCODE')
      Write-Utf8NoBom (Join-Path $BinDir 'agy.ps1') ('& "$PSScriptRoot\agy.exe" @args' + [Environment]::NewLine + 'exit $LASTEXITCODE')
      $installedMode = 'standalone-exe'
      Write-Step 'Installed standalone Windows binaries (irnix.exe and agy.exe - no manual Node.js needed).'
    } else {
      $bundleStage = Join-Path $tempDir "IRNIX-SHUT-CLI-Bundle.zip"
      $hasBundle = & $DownloadVerifiedGh @('IRNIX-SHUT-CLI-Bundle-1.0.0.zip') $bundleStage
      if (-not $hasBundle) {
        Fail-Irnix "GitHub Release '$tagName' contained neither CLI EXEs nor CLI Bundle ZIP."
      }
      $usedServerManifest = $false
      $script:pendingBundleZip = $bundleStage
      $installedMode = 'bundle'
    }

    if ($InstallDesktop) {
      $desktopSetup = Join-Path $tempDir "IRNIX-CAPITAL-Setup-x64.exe"
      if (& $DownloadVerifiedGh @('IRNIX-CAPITAL-Setup-x64.exe', 'IRNIX-SHUT-Setup-x64.exe') $desktopSetup) {
        Write-Step "Launching verified IRNIX CAPITAL Desktop installer..."
        Start-Process -FilePath $desktopSetup -Wait
      }
    }
  } else {
    $usedServerManifest = $true
    $manifestUrl = "$effectiveProdUrl/api/releases/manifest.json"
    Write-Step "Querying official release manifest ($manifestUrl)..."
    try {
      $manifest = Invoke-RestMethod -Uri $manifestUrl -Method Get -TimeoutSec 25 -UseBasicParsing
    } catch {
      Fail-Irnix "Unable to fetch GitHub Releases or server manifest ($manifestUrl). Error: $($_.Exception.Message)"
    }
    $cliArtifact = $manifest.artifacts | Where-Object { $_.id -eq 'cli-bundle' } | Select-Object -First 1
    if (-not $cliArtifact) {
      Fail-Irnix "Release manifest did not include a cli-bundle artifact."
    }
    $tagName = "v$($manifest.cliVersion)"
    $bundleStage = Join-Path $tempDir "IRNIX-SHUT-CLI-Bundle.zip"
    Write-Step "Downloading IRNIX SHUT CLI v$($manifest.cliVersion)..."
    Invoke-WebRequest -Uri $cliArtifact.url -OutFile $bundleStage -TimeoutSec 90 -UseBasicParsing
    $actual = (Get-FileHash -Path $bundleStage -Algorithm SHA256).Hash.ToLowerInvariant()
    $expected = ([string]$cliArtifact.sha256).ToLowerInvariant()
    if ($actual -ne $expected) {
      Fail-Irnix "SHA-256 verification failed! Expected $expected, got $actual."
    }
    Write-Step "SHA-256 verified ($actual)"
    $script:pendingBundleZip = $bundleStage
    $installedMode = 'bundle'
  }

  if ($installedMode -eq 'bundle') {
    $cliAppDir = Join-Path $InstallRoot "cli"
    New-Item -ItemType Directory -Force -Path $cliAppDir | Out-Null
    Expand-Archive -Path $script:pendingBundleZip -DestinationPath $cliAppDir -Force

    # Find Node.js >=20 or download verified isolated Node.js 22 portable runtime
    $nodeExe = $null
    $sysNode = Get-Command node.exe -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($sysNode) {
      try {
        $verMajor = & $sysNode.Source -p "process.versions.node.split('.')[0]"
        if ([int]$verMajor -ge 20) { $nodeExe = $sysNode.Source }
      } catch {}
    }
    if (-not $nodeExe) {
      $RuntimeDir = Join-Path $InstallRoot "runtime"
      $localNode = Join-Path $RuntimeDir "node.exe"
      if (Test-Path -LiteralPath $localNode) {
        $nodeExe = $localNode
      } else {
        $nodeVer = "v22.14.0"
        $nodeFile = "node-$nodeVer-win-x64.zip"
        Write-Step "Bundling isolated Node.js $nodeVer (win-x64) inside $RuntimeDir..."
        $sumsText = (Invoke-WebRequest -Uri "https://nodejs.org/dist/$nodeVer/SHASUMS256.txt" -UseBasicParsing -TimeoutSec 30).Content
        $matchLine = ($sumsText -split "\r?\n") | Where-Object { $_ -match "\s+$nodeFile$" } | Select-Object -First 1
        if (-not $matchLine) { Fail-Irnix "Unable to locate Node.js SHA-256 entry for $nodeFile." }
        $expectedNodeSha = ($matchLine -split "\s+")[0].ToLowerInvariant()
        $nodeZip = Join-Path $tempDir $nodeFile
        Invoke-WebRequest -Uri "https://nodejs.org/dist/$nodeVer/$nodeFile" -OutFile $nodeZip -UseBasicParsing -TimeoutSec 120
        $actualNodeSha = (Get-FileHash -Path $nodeZip -Algorithm SHA256).Hash.ToLowerInvariant()
        if ($actualNodeSha -ne $expectedNodeSha) {
          Fail-Irnix ('Node.js SHA-256 verification failed. Expected ' + $expectedNodeSha + '; got ' + $actualNodeSha + '.')
        }
        $nodeExtract = Join-Path $tempDir "node-extract"
        Expand-Archive -Path $nodeZip -DestinationPath $nodeExtract -Force
        $inner = Get-ChildItem -LiteralPath $nodeExtract -Directory | Select-Object -First 1
        if (-not $inner) { Fail-Irnix "Failed to extract Node.js portable runtime." }
        New-Item -ItemType Directory -Force -Path $RuntimeDir | Out-Null
        Copy-Item -Path (Join-Path $inner.FullName "*") -Destination $RuntimeDir -Recurse -Force
        $nodeExe = $localNode
        Write-Step "Verified isolated Node.js runtime ($actualNodeSha)."
      }
    }

    $irnixJs = Join-Path $cliAppDir "dist\irnix.js"
    $agyJs = Join-Path $cliAppDir "dist\agy.js"
    Write-Utf8NoBom (Join-Path $BinDir "irnix.cmd") "@echo off`r`n`"$nodeExe`" `"$irnixJs`" %*`r`n"
    Write-Utf8NoBom (Join-Path $BinDir "agy.cmd") "@echo off`r`n`"$nodeExe`" `"$agyJs`" %*`r`n"
    Write-Utf8NoBom (Join-Path $BinDir 'irnix.ps1') ('& "' + $nodeExe + '" "' + $irnixJs + '" @args' + [Environment]::NewLine + 'exit $LASTEXITCODE')
    Write-Utf8NoBom (Join-Path $BinDir 'agy.ps1') ('& "' + $nodeExe + '" "' + $agyJs + '" @args' + [Environment]::NewLine + 'exit $LASTEXITCODE')
  }

  # Register global User PATH safely without duplicates & broadcast environment change
  $userPath = [Environment]::GetEnvironmentVariable("Path", "User")
  $segments = @()
  if ($userPath) { $segments = ($userPath -split ";") | Where-Object { $_.Trim() -ne "" } }
  $normalizedBin = $BinDir.TrimEnd('\')
  $alreadyInPath = $false
  foreach ($seg in $segments) {
    if ([string]::Equals($seg.Trim().TrimEnd('\'), $normalizedBin, [System.StringComparison]::OrdinalIgnoreCase)) { $alreadyInPath = $true; break }
  }
  if (-not $alreadyInPath) {
    $segments = @($segments) + @($BinDir)
    $newUserPath = $segments -join ';'
    [Environment]::SetEnvironmentVariable('Path', $newUserPath, 'User')
    Write-Step ('Added ' + $BinDir + ' to User PATH.')
  }
  $currentPathSegments = $env:Path -split ';' | ForEach-Object { $_.Trim().TrimEnd('\') }
  if ($currentPathSegments -notcontains $normalizedBin) {
    $env:Path = $BinDir + ';' + $env:Path
  }

  try {
    $interopSource = @"
using System;
using System.Runtime.InteropServices;
public class IrnixWinEnvSync {
  [DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Auto)]
  public static extern IntPtr SendMessageTimeout(IntPtr hWnd, uint Msg, UIntPtr wParam, string lParam, uint fuFlags, uint uTimeout, out UIntPtr lpdwResult);
}
"@
    Add-Type -TypeDefinition $interopSource -ErrorAction SilentlyContinue
    $resPtr = [UIntPtr]::Zero
    [void][IrnixWinEnvSync]::SendMessageTimeout([IntPtr]0xffff, 0x001A, [UIntPtr]::Zero, "Environment", 2, 3000, [ref]$resPtr)
  } catch {}

  # Preserve existing config & device registration; safely migrate legacy localhost:3000 entries
  $cfgPath = Join-Path $ConfigDir "config.json"
  $cfg = @{}
  if (Test-Path -LiteralPath $cfgPath) {
    try {
      $rawCfg = [System.IO.File]::ReadAllText($cfgPath, [System.Text.Encoding]::UTF8).TrimStart([char]0xFEFF)
      $loaded = $rawCfg | ConvertFrom-Json
      foreach ($p in $loaded.PSObject.Properties) { $cfg[$p.Name] = $p.Value }
    } catch {}
  }

  if (-not $cfg.ContainsKey('model') -or [string]::IsNullOrWhiteSpace([string]$cfg['model'])) { $cfg['model'] = 'IRNIX CORE' }
  if (-not $cfg.ContainsKey('thinkingLevel') -or [string]::IsNullOrWhiteSpace([string]$cfg['thinkingLevel'])) { $cfg['thinkingLevel'] = 'High' }
  if (-not $cfg.ContainsKey('ollamaUrl') -or [string]::IsNullOrWhiteSpace([string]$cfg['ollamaUrl'])) { $cfg['ollamaUrl'] = 'http://localhost:11434' }

  $allowDevLocal = ($env:IRNIX_DEV -eq '1')
  $explicitRemoteOverride = if ($BaseUrl) { $BaseUrl } elseif ($StudioUrl) { $StudioUrl } elseif ($ActivationUrl) { $ActivationUrl } else { '' }
  if ($explicitRemoteOverride) {
    $resolvedStudio = Resolve-SafeRemoteOrLocalUrl $explicitRemoteOverride
    $cfg['studioUrl'] = $resolvedStudio
    $cfg['activationUrl'] = $resolvedStudio
  } else {
    $existingStudio = if ($cfg.ContainsKey('studioUrl')) { [string]$cfg['studioUrl'] } else { '' }
    if ([string]::IsNullOrWhiteSpace($existingStudio) -or (-not $allowDevLocal -and (Test-LoopbackHttpUrl $existingStudio))) {
      $cfg['studioUrl'] = $effectiveProdUrl
    }
    $existingAct = if ($cfg.ContainsKey('activationUrl')) { [string]$cfg['activationUrl'] } else { '' }
    if ([string]::IsNullOrWhiteSpace($existingAct) -or (-not $allowDevLocal -and (Test-LoopbackHttpUrl $existingAct))) {
      $cfg['activationUrl'] = [string]$cfg['studioUrl']
    }
  }

  $resolvedActivation = Resolve-SafeRemoteOrLocalUrl ([string]$cfg['activationUrl'])
  $cfg['activationUrl'] = $resolvedActivation
  $cfg['manifestUrl'] = "$($cfg['studioUrl'].ToString().TrimEnd('/'))/api/releases/manifest.json"
  $cfg['githubRepo'] = "$GitHubOwner/$GitHubRepo"
  $cfg['installedVersion'] = $tagName
  Write-Utf8NoBom $cfgPath ($cfg | ConvertTo-Json -Depth 4)

  # Post-install verification for both 'irnix' and 'agy'
  $installedIrnix = if (Test-Path -LiteralPath (Join-Path $BinDir "irnix.exe")) { Join-Path $BinDir "irnix.exe" } else { Join-Path $BinDir "irnix.cmd" }
  $installedAgy   = if (Test-Path -LiteralPath (Join-Path $BinDir "agy.exe"))   { Join-Path $BinDir "agy.exe" }   else { Join-Path $BinDir "agy.cmd" }

  Write-Step "Verifying installed commands ('irnix' and 'agy')..."
  $verOut = & "$installedIrnix" version
  if ($LASTEXITCODE -ne 0) {
    Fail-Irnix "Post-install verification ('irnix version') returned exit code $LASTEXITCODE."
  }
  & "$installedAgy" --help | Out-Null
  if ($LASTEXITCODE -ne 0) {
    Fail-Irnix "Post-install verification ('agy --help') returned exit code $LASTEXITCODE."
  }

  Write-Host ""
  Write-Host "  IRNIX SHUT installed cleanly ($verOut - $tagName)" -ForegroundColor Green
  Write-Host "  Commands ready: 'irnix' (PowerShell) and 'agy' (CMD)" -ForegroundColor White
  Write-Host "  Activation Server: $resolvedActivation" -ForegroundColor Gray
  Write-Host ""

  $canPromptInteractive = (-not $NoAutoLaunch) -and (-not $env:CI) -and (-not $env:GITHUB_ACTIONS) -and [Environment]::UserInteractive -and ($Host.Name -eq 'ConsoleHost')
  if ($Launch) {
    Write-Step "Launching IRNIX SHUT..."
    & "$installedIrnix"
  } elseif ($canPromptInteractive) {
    try {
      if (-not [Console]::IsInputRedirected) {
        $reply = Read-Host "  Launch 'irnix' now? [Y/n]"
        if ([string]::IsNullOrWhiteSpace($reply) -or $reply.Trim().ToLowerInvariant().StartsWith('y')) {
          & "$installedIrnix"
        } else {
          Write-Host "  Run 'irnix' anytime from PowerShell to start." -ForegroundColor Cyan
        }
      } else {
        Write-Host "  Next: Run 'irnix' in PowerShell (open a new window if PATH was newly added)." -ForegroundColor Cyan
      }
    } catch {
      Write-Host "  Next: Run 'irnix' in PowerShell." -ForegroundColor Cyan
    }
  } else {
    Write-Host "  Next: Open PowerShell and run: irnix" -ForegroundColor Cyan
  }
} catch {
  if ((Test-Path -LiteralPath $BackupDir) -and (Get-ChildItem -LiteralPath $BackupDir -ErrorAction SilentlyContinue)) {
    Write-WarnMsg "Installation failed; restoring previous binaries from $BackupDir..."
    try {
      New-Item -ItemType Directory -Force -Path $BinDir | Out-Null
      Copy-Item -Path (Join-Path $BackupDir "*") -Destination $BinDir -Recurse -Force
    } catch {}
  }
  throw
} finally {
  if (Test-Path -LiteralPath $tempDir) {
    Remove-Item -LiteralPath $tempDir -Recurse -Force -ErrorAction SilentlyContinue
  }
}
