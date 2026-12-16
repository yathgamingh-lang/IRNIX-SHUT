$ErrorActionPreference = "Stop"

function Write-Utf8NoBom([string]$FilePath, [string]$Text) {
    $enc = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($FilePath, $Text, $enc)
}

$InstallRoot = Join-Path $env:LOCALAPPDATA "IRNIX-SHUT"
$BinDir = Join-Path $InstallRoot "bin"
$CliDir = Join-Path $InstallRoot "cli"
$ConfigDir = Join-Path $env:USERPROFILE ".irnix-shut"
New-Item -ItemType Directory -Force -Path $InstallRoot, $BinDir, $CliDir, $ConfigDir | Out-Null

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$CliSourceRoot = Split-Path -Parent $ScriptDir

if (Test-Path -LiteralPath (Join-Path $CliSourceRoot "release\irnix.exe")) {
    Copy-Item -LiteralPath (Join-Path $CliSourceRoot "release\irnix.exe") -Destination (Join-Path $BinDir "irnix.exe") -Force
    if (Test-Path -LiteralPath (Join-Path $CliSourceRoot "release\agy.exe")) {
        Copy-Item -LiteralPath (Join-Path $CliSourceRoot "release\agy.exe") -Destination (Join-Path $BinDir "agy.exe") -Force
    } elseif (Test-Path -LiteralPath (Join-Path $CliSourceRoot "release\IRNIX-SHUT-AGY-Portable-x64.exe")) {
        Copy-Item -LiteralPath (Join-Path $CliSourceRoot "release\IRNIX-SHUT-AGY-Portable-x64.exe") -Destination (Join-Path $BinDir "agy.exe") -Force
    }
    if (Test-Path -LiteralPath (Join-Path $ScriptDir "irnix.ps1")) {
        Copy-Item -LiteralPath (Join-Path $ScriptDir "irnix.ps1") -Destination (Join-Path $BinDir "irnix.ps1") -Force
    }
    if (Test-Path -LiteralPath (Join-Path $ScriptDir "agy.cmd")) {
        Copy-Item -LiteralPath (Join-Path $ScriptDir "agy.cmd") -Destination (Join-Path $BinDir "agy.cmd") -Force
    }
} elseif (Test-Path -LiteralPath (Join-Path $CliSourceRoot "release\IRNIX-SHUT-CLI-Portable-x64.exe")) {
    Copy-Item -LiteralPath (Join-Path $CliSourceRoot "release\IRNIX-SHUT-CLI-Portable-x64.exe") -Destination (Join-Path $BinDir "irnix.exe") -Force
    if (Test-Path -LiteralPath (Join-Path $CliSourceRoot "release\IRNIX-SHUT-AGY-Portable-x64.exe")) {
        Copy-Item -LiteralPath (Join-Path $CliSourceRoot "release\IRNIX-SHUT-AGY-Portable-x64.exe") -Destination (Join-Path $BinDir "agy.exe") -Force
    }
    if (Test-Path -LiteralPath (Join-Path $ScriptDir "irnix.ps1")) {
        Copy-Item -LiteralPath (Join-Path $ScriptDir "irnix.ps1") -Destination (Join-Path $BinDir "irnix.ps1") -Force
    }
    if (Test-Path -LiteralPath (Join-Path $ScriptDir "agy.cmd")) {
        Copy-Item -LiteralPath (Join-Path $ScriptDir "agy.cmd") -Destination (Join-Path $BinDir "agy.cmd") -Force
    }
} elseif (Test-Path -LiteralPath (Join-Path $CliSourceRoot "dist\irnix.js")) {
    Copy-Item -Path (Join-Path $CliSourceRoot "dist") -Destination $CliDir -Recurse -Force
    $IrnixJs = Join-Path $CliDir "dist\irnix.js"
    $AgyJs = Join-Path $CliDir "dist\agy.js"
    Write-Utf8NoBom (Join-Path $BinDir "irnix.cmd") "@echo off`r`nnode `"$IrnixJs`" %*`r`n"
    Write-Utf8NoBom (Join-Path $BinDir "agy.cmd") "@echo off`r`nnode `"$AgyJs`" %*`r`n"
    if (Test-Path -LiteralPath (Join-Path $ScriptDir "irnix.ps1")) {
        Copy-Item -LiteralPath (Join-Path $ScriptDir "irnix.ps1") -Destination (Join-Path $BinDir "irnix.ps1") -Force
    } else {
        Write-Utf8NoBom (Join-Path $BinDir "irnix.ps1") "& node `"$IrnixJs`" @args`r`nexit `$LASTEXITCODE"
    }
    Write-Utf8NoBom (Join-Path $BinDir "agy.ps1") "& node `"$AgyJs`" @args`r`nexit `$LASTEXITCODE"
} else {
    throw "Neither compiled CLI EXEs nor dist/irnix.js found inside $CliSourceRoot."
}

$CurrentUserPath = [Environment]::GetEnvironmentVariable("Path", "User")
$Segments = @()
if ($CurrentUserPath) { $Segments = ($CurrentUserPath -split ";") | Where-Object { $_.Trim() -ne "" } }
$NormalizedBin = $BinDir.TrimEnd('\')
$ExistsInPath = $false
foreach ($s in $Segments) {
    if ($s.Trim().TrimEnd('\') -ie $NormalizedBin) { $ExistsInPath = $true; break }
}
if (-not $ExistsInPath) {
    $NextPath = ($Segments + $BinDir) -join ";"
    [Environment]::SetEnvironmentVariable("Path", $NextPath, "User")
    Write-Host "Added '$BinDir' to User PATH. Open a new terminal (PowerShell / pwsh / CMD) and run: irnix" -ForegroundColor Green
} else {
    Write-Host "IRNIX SHUT CLI is ready in '$BinDir'. Run: irnix" -ForegroundColor Green
}
