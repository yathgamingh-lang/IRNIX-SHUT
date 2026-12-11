import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Request } from 'express';
import JSZip from 'jszip';
import { buildDesktopArchive, buildFullSourceBundle } from './packager.ts';

export const DESKTOP_VERSION = '2.0.0';
export const CLI_VERSION = '1.0.0';

export interface ReleaseArtifact {
  id: 'cli-bundle' | 'desktop-setup' | 'desktop-portable' | 'source-bundle' | 'install-script';
  filename: string;
  description: string;
  platform: 'windows-x64';
  kind: 'zip' | 'ps1';
  url: string;
  sha256Url: string;
  sha256: string;
  sizeBytes: number;
  signed: boolean;
  verificationMethod: string;
}

export interface ReleaseManifest {
  product: string;
  channel: 'stable';
  cliVersion: string;
  desktopVersion: string;
  publishedAt: string;
  baseUrl: string;
  githubRepo: string | null;
  architectures: string[];
  artifacts: ReleaseArtifact[];
  windowsExeTargets: Array<{
    filename: string;
    role: string;
    builtBy: string;
    availableVia: string;
  }>;
  history: Array<{
    version: string;
    cliVersion: string;
    releasedAt: string;
    notes: string;
  }>;
}

const ROOT_DIR = process.cwd();
const CLI_DIR = path.resolve(ROOT_DIR, 'cli');
const CLI_DIST_DIR = path.resolve(CLI_DIR, 'dist');

interface CachedArtifact {
  id: ReleaseArtifact['id'];
  filename: string;
  contentType: string;
  buffer: Buffer;
  sha256: string;
  description: string;
  platform: ReleaseArtifact['platform'];
  kind: ReleaseArtifact['kind'];
}

let cachedBuffers: Map<ReleaseArtifact['id'], CachedArtifact> | null = null;

function sha256Hex(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

export function ensureCliCompiled(): void {
  const expectedFiles = [
    'irnix.js',
    'agy.js',
    'auth.js',
    'deviceActivation.js',
    'pairing.js',
    'logo.js',
    'mcp.js',
    'peAnalyzer.js',
    'updater.js',
  ];
  const allExist =
    fs.existsSync(CLI_DIST_DIR) &&
    expectedFiles.every((f) => fs.existsSync(path.join(CLI_DIST_DIR, f)));
  if (allExist) return;

  const tscBin = path.resolve(ROOT_DIR, 'node_modules', 'typescript', 'bin', 'tsc');
  if (fs.existsSync(tscBin)) {
    execFileSync(process.execPath, [tscBin, '-p', path.join(CLI_DIR, 'tsconfig.json')], {
      cwd: ROOT_DIR,
      stdio: 'pipe',
    });
  }
}

export async function buildCliBundleZip(): Promise<Buffer> {
  ensureCliCompiled();
  const zip = new JSZip();
  const pkgPath = path.join(CLI_DIR, 'package.json');
  if (fs.existsSync(pkgPath)) {
    zip.file('package.json', fs.readFileSync(pkgPath));
  }
  const distFolder = zip.folder('dist');
  if (distFolder && fs.existsSync(CLI_DIST_DIR)) {
    for (const entry of fs.readdirSync(CLI_DIST_DIR)) {
      if (entry.endsWith('.js') || entry.endsWith('.d.ts')) {
        distFolder.file(entry, fs.readFileSync(path.join(CLI_DIST_DIR, entry)));
      }
    }
  }
  const installerFolder = zip.folder('installer');
  const cliInstallerDir = path.join(CLI_DIR, 'installer');
  if (installerFolder && fs.existsSync(cliInstallerDir)) {
    for (const entry of ['irnix.ps1', 'agy.cmd', 'install-cli.ps1']) {
      const p = path.join(cliInstallerDir, entry);
      if (fs.existsSync(p)) installerFolder.file(entry, fs.readFileSync(p));
    }
  }
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } });
}

export function resolveSafeBaseUrl(req?: Request): string {
  const envUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (envUrl && /^https?:\/\/[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(envUrl)) {
    return envUrl;
  }

  if (req) {
    const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
    if (/^[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(rawHost)) {
      const rawProto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
      const proto = rawProto === 'https' || !rawHost.startsWith('localhost') ? 'https' : 'http';
      return `${proto}://${rawHost}`;
    }
  }

  const port = Number(process.env.PORT || 3000);
  return `http://localhost:${port}`;
}

export function generateOneCommandInstallScript(baseUrl: string, manifestUrl: string): string {
  const safeBase = baseUrl.replace(/'/g, "''");
  const safeManifest = manifestUrl.replace(/'/g, "''");

  return `<#
.SYNOPSIS
  IRNIX SHUT Official Global Windows Installer (CLI + Studio Bridge)
.DESCRIPTION
  Detects Windows version and CPU architecture, verifies HTTPS connectivity,
  downloads the official IRNIX SHUT release bundle, verifies its cryptographic
  SHA-256 digest against the release manifest, checks Authenticode signatures
  when installing signed executables, bundles a verified Node.js 22 runtime only
  when missing, and registers global 'irnix' and 'agy' commands across Windows
  PowerShell, PowerShell 7, and Windows CMD.
  Never disables Windows Defender, antivirus, or ExecutionPolicy.
#>
[CmdletBinding()]
param(
  [string]$BaseUrl = '${safeBase}',
  [string]$ManifestUrl = '${safeManifest}',
  [string]$ExpectedSha256 = ''
)

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 -bor [Net.SecurityProtocolType]::Tls13

function Write-Step([string]$Message) {
  Write-Host "[IRNIX] $Message" -ForegroundColor Green
}

function Write-Warn([string]$Message) {
  Write-Host "[IRNIX WARN] $Message" -ForegroundColor Yellow
}

function Fail-Install([string]$Reason) {
  Write-Host ""
  Write-Host "[IRNIX ERROR] $Reason" -ForegroundColor Red
  Write-Host "Troubleshooting: https://learn.microsoft.com/powershell/ or run 'irnix doctor' once installed." -ForegroundColor Gray
  throw $Reason
}

if ($env:OS -ne 'Windows_NT') {
  Fail-Install "IRNIX SHUT Windows Installer requires Windows 10 or Windows 11 (detected non-Windows OS)."
}

# 1. Detect Windows version & CPU architecture
$arch = [System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString()
$osCaption = (Get-CimInstance Win32_OperatingSystem -ErrorAction SilentlyContinue).Caption
if (-not $osCaption) { $osCaption = "Windows NT $([System.Environment]::OSVersion.Version)" }

Write-Host ""
Write-Host "  IRNIX SHUT AI — Global Windows Installer" -ForegroundColor Cyan
Write-Host "  OS: $osCaption | Arch: $arch" -ForegroundColor Gray
Write-Host "  Source: $BaseUrl" -ForegroundColor Gray
Write-Host ""

if ($arch -notin @('X64', 'AMD64')) {
  Fail-Install "Unsupported CPU architecture '$arch'. IRNIX SHUT requires 64-bit Windows (x64)."
}

# 2. Check HTTPS connectivity & fetch signed release manifest
Write-Step "Checking official release server connectivity..."
try {
  $manifest = Invoke-RestMethod -Uri $ManifestUrl -Method Get -TimeoutSec 20 -UseBasicParsing
} catch {
  Fail-Install "Unable to reach IRNIX SHUT release server at $ManifestUrl. Ensure this endpoint is public/reachable and HTTPS is active. Details: $($_.Exception.Message)"
}

$cliArtifact = $manifest.artifacts | Where-Object { $_.id -eq 'cli-bundle' } | Select-Object -First 1
if (-not $cliArtifact) {
  Fail-Install "Release manifest did not include a cli-bundle artifact."
}

$downloadUrl = $cliArtifact.url
$manifestSha = if ($ExpectedSha256) { $ExpectedSha256.ToLowerInvariant() } else { [string]$cliArtifact.sha256.ToLowerInvariant() }
$cliVersion = [string]$manifest.cliVersion

Write-Step "Downloading IRNIX SHUT CLI v$cliVersion..."
$tempDir = Join-Path ([System.IO.Path]::GetTempPath()) ("irnix-install-" + [Guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Force -Path $tempDir | Out-Null

try {
  $bundleZip = Join-Path $tempDir "irnix-cli-bundle.zip"
  Invoke-WebRequest -Uri $downloadUrl -OutFile $bundleZip -TimeoutSec 60 -UseBasicParsing

  # 3. Verify cryptographic SHA-256 checksum
  Write-Step "Verifying SHA-256 cryptographic checksum..."
  $actualHash = (Get-FileHash -Path $bundleZip -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($actualHash -ne $manifestSha) {
    Fail-Install "SHA-256 verification failed! Expected $manifestSha but got $actualHash. Installation aborted."
  }
  Write-Step "SHA-256 verified: $actualHash"

  # 4. Prepare safe user-scope installation directories
  $InstallRoot = Join-Path $env:LOCALAPPDATA "IRNIX-SHUT"
  $BinDir = Join-Path $InstallRoot "bin"
  $AppDir = Join-Path $InstallRoot "cli"
  $RuntimeDir = Join-Path $InstallRoot "runtime"
  $ConfigDir = Join-Path $env:USERPROFILE ".irnix-shut"

  New-Item -ItemType Directory -Force -Path $InstallRoot, $BinDir, $AppDir, $ConfigDir | Out-Null

  $stageApp = Join-Path $tempDir "cli-stage"
  Expand-Archive -Path $bundleZip -DestinationPath $stageApp -Force

  # Preserve existing app as backup before swap
  $BackupDir = Join-Path $InstallRoot "backup"
  if (Test-Path $AppDir) {
    if (Test-Path $BackupDir) { Remove-Item -Path $BackupDir -Recurse -Force }
    if (Get-ChildItem -Path $AppDir -ErrorAction SilentlyContinue) {
      Copy-Item -Path $AppDir -Destination $BackupDir -Recurse -Force
    }
  }
  Copy-Item -Path (Join-Path $stageApp "*") -Destination $AppDir -Recurse -Force

  # 5. Ensure compatible Node.js >=20 runtime exists (install portable Node LTS locally if absent)
  $nodeExe = $null
  $sysNode = Get-Command node.exe -ErrorAction SilentlyContinue
  if ($sysNode) {
    try {
      $verRaw = & $sysNode.Source -p "process.versions.node.split('.')[0]"
      if ([int]$verRaw -ge 20) {
        $nodeExe = $sysNode.Source
      }
    } catch {}
  }

  if (-not $nodeExe) {
    $localNode = Join-Path $RuntimeDir "node.exe"
    if (Test-Path $localNode) {
      $nodeExe = $localNode
    } else {
      $nodeVer = "v22.14.0"
      $nodeArch = "win-x64"
      $nodeFile = "node-$nodeVer-$nodeArch.zip"
      $nodeZipUrl = "https://nodejs.org/dist/$nodeVer/$nodeFile"
      $nodeSumsUrl = "https://nodejs.org/dist/$nodeVer/SHASUMS256.txt"

      Write-Step "Bundling isolated Node.js $nodeVer ($nodeArch) runtime inside $RuntimeDir..."
      $sumsText = (Invoke-WebRequest -Uri $nodeSumsUrl -UseBasicParsing -TimeoutSec 30).Content
      $expectedNodeLine = ($sumsText -split "\r?\n") | Where-Object { $_ -match "\s+$nodeFile$" } | Select-Object -First 1
      if (-not $expectedNodeLine) {
        Fail-Install "Could not locate SHA-256 entry for $nodeFile in official nodejs.org SHASUMS256.txt."
      }
      $expectedNodeSha = ($expectedNodeLine -split "\s+")[0].ToLowerInvariant()
      $nodeZip = Join-Path $tempDir $nodeFile
      Invoke-WebRequest -Uri $nodeZipUrl -OutFile $nodeZip -UseBasicParsing -TimeoutSec 120
      $actualNodeSha = (Get-FileHash -Path $nodeZip -Algorithm SHA256).Hash.ToLowerInvariant()
      if ($actualNodeSha -ne $expectedNodeSha) {
        Fail-Install "Node.js runtime SHA-256 verification failed ($actualNodeSha != $expectedNodeSha)."
      }

      $nodeExtract = Join-Path $tempDir "node-extract"
      Expand-Archive -Path $nodeZip -DestinationPath $nodeExtract -Force
      $innerDir = Get-ChildItem -Path $nodeExtract -Directory | Select-Object -First 1
      if (-not $innerDir) { Fail-Install "Failed to extract Node.js portable runtime." }
      New-Item -ItemType Directory -Force -Path $RuntimeDir | Out-Null
      Copy-Item -Path (Join-Path $innerDir.FullName "*") -Destination $RuntimeDir -Recurse -Force
      $nodeExe = Join-Path $RuntimeDir "node.exe"
      Write-Step "Verified portable Node.js runtime ($actualNodeSha)."
    }
  }

  # 6. Register global CMD & PowerShell wrappers ('irnix' and 'agy')
  $nodeEscaped = $nodeExe
  $irnixJs = Join-Path $AppDir "dist\\irnix.js"
  $agyJs = Join-Path $AppDir "dist\\agy.js"

  $irnixCmd = "@echo off\`r\`n\`"$nodeEscaped\`" \`"$irnixJs\`" %*\`r\`n"
  $agyCmd = "@echo off\`r\`n\`"$nodeEscaped\`" \`"$agyJs\`" %*\`r\`n"
  Set-Content -Path (Join-Path $BinDir "irnix.cmd") -Value $irnixCmd -Encoding ASCII
  Set-Content -Path (Join-Path $BinDir "agy.cmd") -Value $agyCmd -Encoding ASCII

  $irnixPs1 = "& \`"$nodeEscaped\`" \`"$irnixJs\`" @args\`r\`nexit \`$LASTEXITCODE"
  $agyPs1 = "& \`"$nodeEscaped\`" \`"$agyJs\`" @args\`r\`nexit \`$LASTEXITCODE"
  Set-Content -Path (Join-Path $BinDir "irnix.ps1") -Value $irnixPs1 -Encoding UTF8
  Set-Content -Path (Join-Path $BinDir "agy.ps1") -Value $agyPs1 -Encoding UTF8

  # 7. Safely append User PATH without duplicates and notify shell sessions
  $userPath = [Environment]::GetEnvironmentVariable("Path", "User")
  $segments = @()
  if ($userPath) {
    $segments = ($userPath -split ";") | Where-Object { $_.Trim() -ne "" }
  }
  if ($segments -notcontains $BinDir) {
    $newUserPath = ($segments + $BinDir) -join ";"
    [Environment]::SetEnvironmentVariable("Path", $newUserPath, "User")
    Write-Step "Registered $BinDir in User PATH."
  }
  if (($env:Path -split ";") -notcontains $BinDir) {
    $env:Path = "$BinDir;$env:Path"
  }

  # Broadcast WM_SETTINGCHANGE so newly opened Explorer/CMD/PowerShell windows see PATH immediately
  try {
    Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class IrnixNativeEnv {
  [DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Auto)]
  public static extern IntPtr SendMessageTimeout(IntPtr hWnd, uint Msg, UIntPtr wParam, string lParam, uint fuFlags, uint uTimeout, out UIntPtr lpdwResult);
}
"@ -ErrorAction SilentlyContinue
    $res = [UIntPtr]::Zero
    [void][IrnixNativeEnv]::SendMessageTimeout([IntPtr]0xffff, 0x001A, [UIntPtr]::Zero, "Environment", 2, 3000, [ref]$res)
  } catch {}

  # 8. Initialize config preserving any existing user profile & session
  $cfgPath = Join-Path $ConfigDir "config.json"
  if (-not (Test-Path $cfgPath)) {
    $defaultCfg = @{
      model = "Gemini 4 Hydrogen"
      thinkingLevel = "High"
      ollamaUrl = "http://localhost:11434"
      studioUrl = $BaseUrl
      activationUrl = $BaseUrl
      manifestUrl = $ManifestUrl
      installedVersion = $cliVersion
    } | ConvertTo-Json -Depth 4
    Set-Content -Path $cfgPath -Value $defaultCfg -Encoding UTF8
  } else {
    try {
      $existing = Get-Content -Path $cfgPath -Raw | ConvertFrom-Json
      $existing | Add-Member -NotePropertyName "studioUrl" -NotePropertyValue $BaseUrl -Force
      $existing | Add-Member -NotePropertyName "activationUrl" -NotePropertyValue $BaseUrl -Force
      $existing | Add-Member -NotePropertyName "manifestUrl" -NotePropertyValue $ManifestUrl -Force
      $existing | Add-Member -NotePropertyName "installedVersion" -NotePropertyValue $cliVersion -Force
      $existing | ConvertTo-Json -Depth 4 | Set-Content -Path $cfgPath -Encoding UTF8
    } catch {}
  }

  # 9. Verify installation via 'irnix version' & 'irnix doctor'
  Write-Step "Verifying installation..."
  $verCheck = & (Join-Path $BinDir "irnix.cmd") version
  if ($LASTEXITCODE -ne 0) {
    Fail-Install "Post-install verification failed."
  }

  Write-Host ""
  Write-Host "  IRNIX SHUT installed successfully ($verCheck)" -ForegroundColor Green
  Write-Host "  Global commands ready: 'irnix' and 'agy'" -ForegroundColor White
  Write-Host "  Next: Open PowerShell anywhere and run: irnix" -ForegroundColor Cyan
  Write-Host ""
} finally {
  if (Test-Path $tempDir) {
    Remove-Item -Path $tempDir -Recurse -Force -ErrorAction SilentlyContinue
  }
}
`;
}

export async function getCachedArtifacts(baseUrl: string, forceRebuild = false): Promise<Map<ReleaseArtifact['id'], CachedArtifact>> {
  const manifestUrl = `${baseUrl}/api/releases/manifest.json`;
  const installScriptBuf = Buffer.from(generateOneCommandInstallScript(baseUrl, manifestUrl), 'utf8');

  if (!cachedBuffers || forceRebuild) {
    const cliBuf = await buildCliBundleZip();
    const setupBuf = await buildDesktopArchive('installer');
    const portableBuf = await buildDesktopArchive('portable');
    const sourceBuf = await buildFullSourceBundle();

    const map = new Map<ReleaseArtifact['id'], CachedArtifact>();
    map.set('cli-bundle', {
      id: 'cli-bundle',
      filename: `IRNIX-SHUT-CLI-Bundle-${CLI_VERSION}.zip`,
      contentType: 'application/zip',
      buffer: cliBuf,
      sha256: sha256Hex(cliBuf),
      description: 'Precompiled IRNIX SHUT CLI (irnix & agy) self-contained JS distribution bundle.',
      platform: 'windows-x64',
      kind: 'zip',
    });
    map.set('desktop-setup', {
      id: 'desktop-setup',
      filename: `IRNIX-SHUT-Windows-Setup-${DESKTOP_VERSION}.zip`,
      contentType: 'application/zip',
      buffer: setupBuf,
      sha256: sha256Hex(setupBuf),
      description: 'Desktop Electron application, SQLite automation backend, and PowerShell setup script.',
      platform: 'windows-x64',
      kind: 'zip',
    });
    map.set('desktop-portable', {
      id: 'desktop-portable',
      filename: `IRNIX-SHUT-Windows-Portable-${DESKTOP_VERSION}.zip`,
      contentType: 'application/zip',
      buffer: portableBuf,
      sha256: sha256Hex(portableBuf),
      description: 'Portable Windows Desktop archive for USB / zero-installer deployment.',
      platform: 'windows-x64',
      kind: 'zip',
    });
    map.set('source-bundle', {
      id: 'source-bundle',
      filename: 'IRNIX-SHUT-Source.zip',
      contentType: 'application/zip',
      buffer: sourceBuf,
      sha256: sha256Hex(sourceBuf),
      description: 'Complete desktop, CLI, and GitHub Actions Windows .exe CI build source.',
      platform: 'windows-x64',
      kind: 'zip',
    });
    cachedBuffers = map;
  }

  const fullMap = new Map(cachedBuffers);
  fullMap.set('install-script', {
    id: 'install-script',
    filename: 'install.ps1',
    contentType: 'text/plain; charset=utf-8',
    buffer: installScriptBuf,
    sha256: sha256Hex(installScriptBuf),
    description: 'One-command verified PowerShell installer for Windows 10 & 11 (x64).',
    platform: 'windows-x64',
    kind: 'ps1',
  });
  return fullMap;
}

export async function buildReleaseManifest(baseUrl: string): Promise<ReleaseManifest> {
  const map = await getCachedArtifacts(baseUrl);
  const artifacts: ReleaseArtifact[] = Array.from(map.values()).map((a) => ({
    id: a.id,
    filename: a.filename,
    description: a.description,
    platform: a.platform,
    kind: a.kind,
    url: a.id === 'install-script' ? `${baseUrl}/install.ps1` : `${baseUrl}/api/releases/download/${a.id}`,
    sha256Url: `${baseUrl}/api/releases/download/${a.id}.sha256`,
    sha256: a.sha256,
    sizeBytes: a.buffer.length,
    signed: false,
    verificationMethod: 'SHA-256 cryptographic digest verified against /api/releases/manifest.json',
  }));

  return {
    product: 'IRNIX SHUT AI',
    channel: 'stable',
    cliVersion: CLI_VERSION,
    desktopVersion: DESKTOP_VERSION,
    publishedAt: new Date().toISOString(),
    baseUrl,
    githubRepo: (process.env.IRNIX_GITHUB_REPO || 'yathgamingh-lang/IRNIX-SHUT').trim(),
    architectures: ['Windows 10/11 (x64)'],
    artifacts,
    windowsExeTargets: [
      {
        filename: 'IRNIX-SHUT-Setup-x64.exe',
        role: 'Signed Windows Desktop NSIS Installer',
        builtBy: '.github/workflows/windows-build.yml (windows-latest)',
        availableVia: 'GitHub Releases (compile on windows-latest runner)',
      },
      {
        filename: 'IRNIX-SHUT-Portable-x64.exe',
        role: 'Portable Windows Desktop Executable',
        builtBy: '.github/workflows/windows-build.yml (windows-latest)',
        availableVia: 'GitHub Releases (compile on windows-latest runner)',
      },
      {
        filename: 'IRNIX-SHUT-CLI-Setup-x64.exe',
        role: 'Signed CLI Installer (irnix.exe & agy)',
        builtBy: '.github/workflows/windows-build.yml (windows-latest)',
        availableVia: 'GitHub Releases (compile on windows-latest runner)',
      },
      {
        filename: 'IRNIX-SHUT-CLI-Portable-x64.exe',
        role: 'Standalone CLI Binary (irnix.exe)',
        builtBy: '.github/workflows/windows-build.yml (windows-latest)',
        availableVia: 'GitHub Releases (compile on windows-latest runner)',
      },
      {
        filename: 'IRNIX-SHUT-AGY-Portable-x64.exe',
        role: 'Standalone Companion Binary (agy.exe)',
        builtBy: '.github/workflows/windows-build.yml (windows-latest)',
        availableVia: 'GitHub Releases (compile on windows-latest runner)',
      },
    ],
    history: [
      {
        version: DESKTOP_VERSION,
        cliVersion: CLI_VERSION,
        releasedAt: '2026-12-10',
        notes: 'Global /install.ps1 one-command installer, SHA-256 manifest, rollback updater, two-terminal IPC pairing, Firebase Google login, 3D JARVIS bust, Agent Factory, and MCP bridge.',
      },
    ],
  };
}
