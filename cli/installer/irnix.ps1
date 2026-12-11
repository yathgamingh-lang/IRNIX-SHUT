<#
.SYNOPSIS
  IRNIX SHUT PowerShell Launcher (`irnix`)
.DESCRIPTION
  Detects whether IRNIX SHUT is installed locally. If missing, automatically downloads
  and runs the verified HTTPS installer (`install.ps1`), configures PATH safely, and
  launches IRNIX SHUT (which handles one-time PC activation via CMD `agy` or launches
  immediately on already-registered PCs). Handles spaces in Windows paths safely.
#>
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12 -bor [Net.SecurityProtocolType]::Tls13

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$InstallRoot = Join-Path $env:LOCALAPPDATA 'IRNIX-SHUT'
$BinDir = Join-Path $InstallRoot 'bin'

$ExeCandidates = @(
  (Join-Path $ScriptDir 'irnix.exe'),
  (Join-Path $BinDir 'irnix.exe')
)
$JsCandidates = @(
  (Join-Path $ScriptDir 'irnix.js'),
  (Join-Path $InstallRoot 'cli\dist\irnix.js')
)

$TargetExe = $ExeCandidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
$TargetJs = $JsCandidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1

if (-not $TargetExe -and -not $TargetJs) {
  $InstallerUrl = if ($env:IRNIX_INSTALL_URL) {
    $env:IRNIX_INSTALL_URL
  } elseif ($env:IRNIX_ACTIVATION_URL) {
    "$($env:IRNIX_ACTIVATION_URL.TrimEnd('/'))/install.ps1"
  } elseif ($env:IRNIX_STUDIO_URL) {
    "$($env:IRNIX_STUDIO_URL.TrimEnd('/'))/install.ps1"
  } else {
    $Owner = if ($env:IRNIX_GITHUB_OWNER) { $env:IRNIX_GITHUB_OWNER } else { 'yathgamingh-lang' }
    $Repo = if ($env:IRNIX_GITHUB_REPO) { $env:IRNIX_GITHUB_REPO } else { 'IRNIX-SHUT' }
    "https://raw.githubusercontent.com/$Owner/$Repo/main/install.ps1"
  }

  $ParsedUri = $null
  if (-not [System.Uri]::TryCreate($InstallerUrl, [System.UriKind]::Absolute, [ref]$ParsedUri) -or
      ($ParsedUri.Scheme -ne 'https' -and $ParsedUri.Host -notin @('localhost', '127.0.0.1'))) {
    Write-Host "[IRNIX ERROR] Refusing non-HTTPS installer URL: $InstallerUrl" -ForegroundColor Red
    exit 1
  }

  Write-Host '[IRNIX] IRNIX SHUT is not installed yet. Downloading official installer over HTTPS...' -ForegroundColor Yellow
  $TempScript = Join-Path ([System.IO.Path]::GetTempPath()) ("irnix-bootstrap-" + [Guid]::NewGuid().ToString('N') + '.ps1')
  try {
    Invoke-WebRequest -Uri $InstallerUrl -OutFile $TempScript -TimeoutSec 30 -UseBasicParsing
    & $TempScript
  } finally {
    if (Test-Path -LiteralPath $TempScript) {
      Remove-Item -LiteralPath $TempScript -Force -ErrorAction SilentlyContinue
    }
  }

  $TargetExe = $ExeCandidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
  $TargetJs = $JsCandidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
  if (-not $TargetExe -and -not $TargetJs) {
    Write-Host '[IRNIX ERROR] Installation finished but executable was not found in PATH.' -ForegroundColor Red
    exit 1
  }
}

if ($TargetExe) {
  & "$TargetExe" @args
  exit $LASTEXITCODE
}

$NodeCmd = (Get-Command 'node.exe' -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source -First 1)
if (-not $NodeCmd) {
  $BundledNode = Join-Path $InstallRoot 'runtime\node.exe'
  if (Test-Path -LiteralPath $BundledNode) { $NodeCmd = $BundledNode }
}
if (-not $NodeCmd) {
  Write-Host "[IRNIX ERROR] Node.js runtime not found. Re-run install.ps1 to restore IRNIX SHUT." -ForegroundColor Red
  exit 1
}

& "$NodeCmd" "$TargetJs" @args
exit $LASTEXITCODE
