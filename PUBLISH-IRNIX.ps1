[CmdletBinding()]
param(
  [string]$Repository = 'https://github.com/yathgamingh-lang/IRNIX-SHUT.git',
  [string]$CommitName = 'IRNIX Publisher',
  [string]$CommitEmail = 'yathgamingh-lang@users.noreply.github.com'
)
$ErrorActionPreference = 'Stop'
function Say([string]$m) { Write-Host "[IRNIX PUBLISH] $m" -ForegroundColor Cyan }
function StopNow([string]$m) { Write-Host "[IRNIX PUBLISH ERROR] $m" -ForegroundColor Red; exit 1 }

if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
  Say 'Git is not installed. Trying the official Windows Package Manager installation...'
  if (Get-Command winget -ErrorAction SilentlyContinue) {
    winget install --id Git.Git --exact --source winget --accept-package-agreements --accept-source-agreements
    StopNow 'Git installation was requested. Close this window, open a new PowerShell window, then run .\PUBLISH-IRNIX.ps1 again.'
  }
  StopNow 'Git is required. Install it from https://git-scm.com/download/win, reopen PowerShell, and run this script again.'
}

$root = $PSScriptRoot
Set-Location $root
if (-not (Test-Path (Join-Path $root 'package.json'))) { StopNow 'Run this script from the extracted IRNIX project folder.' }

# Configure Git Credential Manager so GitHub can authenticate through its normal browser/device flow.
try { git config --global credential.helper manager } catch {}
if (-not (Test-Path (Join-Path $root '.git'))) {
  git init | Out-Host
  git branch -M main
}
try { git config user.name $CommitName; git config user.email $CommitEmail } catch {}
$remotes = @(git remote 2>$null)
if ($remotes -contains 'origin') {
  git remote set-url origin $Repository
} else {
  git remote add origin $Repository
}

Say 'Preparing the complete project for GitHub...'
git add -A
$staged = git diff --cached --name-only
if ($staged) {
  git commit -m 'Publish IRNIX SHUT source and deployment configuration' | Out-Host
} else {
  Say 'No new source changes to commit.'
}

Say 'Uploading source to GitHub. Git may open a browser so you can sign in and approve access.'
git push -u origin main
if ($LASTEXITCODE -ne 0) { StopNow 'GitHub push failed. Complete the browser sign-in if shown, then rerun this script.' }

# Select a new patch tag if v2.0.0 already exists remotely.
$tag = 'v2.0.0'
$remoteTags = @(git ls-remote --tags origin 'refs/tags/v2.0.*' 2>$null | ForEach-Object { ($_ -split 'refs/tags/')[1] -replace '\^\{\}$','' } | Sort-Object -Unique)
while ($remoteTags -contains $tag) {
  $parts = $tag.TrimStart('v').Split('.')
  $patch = [int]$parts[2] + 1
  $tag = "v$($parts[0]).$($parts[1]).$patch"
}
Say "Creating release tag $tag to start the Windows build/release workflow..."
git tag $tag
if ($LASTEXITCODE -ne 0) { StopNow "Could not create tag $tag." }
git push origin $tag
if ($LASTEXITCODE -ne 0) { StopNow 'Source is on GitHub, but the release tag push failed. Check GitHub authentication and rerun the tag step manually.' }

Write-Host ''
Write-Host 'SOURCE PUSHED TO GITHUB.' -ForegroundColor Green
Write-Host "Release workflow started for $tag. Check: https://github.com/yathgamingh-lang/IRNIX-SHUT/actions" -ForegroundColor Green
Write-Host 'The hosted activation backend is a separate Render account deployment; follow deploy/DEPLOYMENT.md.' -ForegroundColor Yellow
