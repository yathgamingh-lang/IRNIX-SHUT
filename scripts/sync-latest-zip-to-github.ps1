param(
  [Parameter(Mandatory = $true)]
  [string]$ZipPath
)

$ErrorActionPreference = 'Stop'
$RepoUrl = 'https://github.com/yathgamingh-lang/IRNIX-SHUT.git'
$Timestamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$BackupBranch = "backup/main-before-zip-$Timestamp"
$TempRoot = Join-Path $env:TEMP "irnix-shut-sync-$Timestamp"
$ExtractRoot = Join-Path $TempRoot 'source'
$RepoRoot = Join-Path $TempRoot 'repo'

function Invoke-Git([string[]]$GitArgs) {
  & git @GitArgs
  if ($LASTEXITCODE -ne 0) { throw "git $($GitArgs -join ' ') failed with exit code $LASTEXITCODE" }
}

try {
  if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
    throw 'Git for Windows is required. Install Git, sign in to GitHub, then rerun this script.'
  }
  $ResolvedZip = (Resolve-Path -LiteralPath $ZipPath).Path
  New-Item -ItemType Directory -Force -Path $ExtractRoot | Out-Null
  Expand-Archive -LiteralPath $ResolvedZip -DestinationPath $ExtractRoot -Force

  $SourceRoot = $ExtractRoot
  if (-not (Test-Path (Join-Path $SourceRoot 'package.json'))) {
    $Candidate = Get-ChildItem -LiteralPath $ExtractRoot -Directory | Where-Object { Test-Path (Join-Path $_.FullName 'package.json') } | Select-Object -First 1
    if (-not $Candidate) { throw 'The ZIP does not contain the IRNIX project root package.json.' }
    $SourceRoot = $Candidate.FullName
  }

  Write-Host 'Cloning current GitHub main…' -ForegroundColor Cyan
  Invoke-Git @('clone', '--branch', 'main', '--single-branch', $RepoUrl, $RepoRoot)
  Invoke-Git @('-C', $RepoRoot, 'branch', $BackupBranch)
  Invoke-Git @('-C', $RepoRoot, 'push', 'origin', $BackupBranch)

  Write-Host 'Syncing latest ZIP source (excluding AI Studio cache, build outputs and secrets)…' -ForegroundColor Cyan
  $ExcludedDirs = @(
    (Join-Path $RepoRoot '.git'), '.aistudio', 'node_modules', 'dist', 'dist-electron',
    'dist-terminal', 'dist-apk', 'coverage', 'workspaces', 'data', 'desktop-app\dist',
    'desktop-app\release', 'desktop-app\dist-electron', 'irnix-os\windows\dist',
    'irnix-os\windows\dist-electron', 'irnix-os\windows\release', 'cli\dist',
    'cli\release', 'android-app\.gradle', 'android-app\build', 'android-app\app\build'
  )
  $ExcludedFiles = @(
    '.env', '.env.local', '.env.development', '.env.production', '.env.test',
    '*.db', '*.db-wal', '*.db-shm', '*.jks', '*.keystore', '*.p12', '*.pfx',
    '*.pem', '*.key', '*service-account*.json', 'firebase-adminsdk*.json', '*.zip'
  )
  $RoboArgs = @($SourceRoot, $RepoRoot, '/MIR', '/R:2', '/W:2', '/NFL', '/NDL', '/NJH', '/NJS')
  $RoboArgs += '/XD'; $RoboArgs += $ExcludedDirs
  $RoboArgs += '/XF'; $RoboArgs += $ExcludedFiles
  & robocopy @RoboArgs
  if ($LASTEXITCODE -gt 7) { throw "Source copy failed (robocopy exit code $LASTEXITCODE)." }

  # Enforce the requested no-ONEKEY-APK policy while retaining RIVALRI's Android build.
  $OldOneKeyAndroid = Join-Path $RepoRoot 'onekey-android'
  $OldOneKeyWorkflow = Join-Path $RepoRoot '.github\workflows\onekey-android.yml'
  if (Test-Path $OldOneKeyAndroid) { Remove-Item -LiteralPath $OldOneKeyAndroid -Recurse -Force }
  if (Test-Path $OldOneKeyWorkflow) { Remove-Item -LiteralPath $OldOneKeyWorkflow -Force }

  # Never stage accidental credentials that may have been present in an export.
  Get-ChildItem -LiteralPath $RepoRoot -Force -File -Recurse -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -match '^\.env($|\.(?!example$))' -or $_.Name -match 'service-account|firebase-adminsdk|\.(jks|keystore|p12|pfx|pem|key)$' } |
    ForEach-Object { Remove-Item -LiteralPath $_.FullName -Force }

  Invoke-Git @('-C', $RepoRoot, 'add', '-A')
  & git -C $RepoRoot diff --cached --quiet
  if ($LASTEXITCODE -eq 0) {
    Write-Host 'No source differences found; GitHub main already matches this ZIP.' -ForegroundColor Yellow
    exit 0
  }

  Invoke-Git @('-C', $RepoRoot, 'commit', '-m', 'Sync latest IRNIX SHUT AI Studio source and ONEKEY PWA')
  Write-Host 'Pushing the source commit to main (fast-forward only; no force push)…' -ForegroundColor Cyan
  Invoke-Git @('-C', $RepoRoot, 'push', 'origin', 'HEAD:main')
  $Head = (& git -C $RepoRoot rev-parse HEAD).Trim()
  Write-Host "SUCCESS: GitHub main updated to $Head" -ForegroundColor Green
  Write-Host "Backup branch: $BackupBranch" -ForegroundColor Green
  Write-Host 'Render auto-deploy will start from the new main commit. Check GitHub Actions and Render before announcing completion.' -ForegroundColor Cyan
}
finally {
  Write-Host "Working files retained at: $TempRoot" -ForegroundColor DarkGray
}
