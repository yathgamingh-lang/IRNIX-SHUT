import os from 'node:os';
import { execFileSync } from 'node:child_process';

export interface WindowsSystemSnapshot {
  osCaption: string;
  buildNumber: number;
  cpuName: string;
  cpuCores: number;
  gpuNames: string[];
  systemDriveFreeGb: number;
  administrator: boolean;
}

export interface OsCompatibilityReport {
  platform: string;
  release: string;
  architecture: string;
  totalMemoryGb: number;
  compatible: boolean;
  system: WindowsSystemSnapshot | null;
  notes: string[];
}

function readWindowsSystemSnapshot(): WindowsSystemSnapshot | null {
  const script = [
    "$ErrorActionPreference = 'Stop'",
    "$os = Get-CimInstance Win32_OperatingSystem",
    "$cpu = Get-CimInstance Win32_Processor | Select-Object -First 1",
    "$gpus = @(Get-CimInstance Win32_VideoController | ForEach-Object { $_.Name })",
    "$driveId = $env:SystemDrive",
    "$drive = Get-CimInstance Win32_LogicalDisk -Filter \"DeviceID='$driveId'\"",
    "$principal = [Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent())",
    "[pscustomobject]@{ osCaption = [string]$os.Caption; buildNumber = [int]$os.BuildNumber; cpuName = [string]$cpu.Name; cpuCores = [int]$cpu.NumberOfCores; gpuNames = @($gpus); systemDriveFreeGb = [math]::Round(($drive.FreeSpace / 1GB), 1); administrator = [bool]$principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator) } | ConvertTo-Json -Compress -Depth 3",
  ].join('; ');

  try {
    const raw = execFileSync('powershell.exe', [
      '-NoLogo',
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-Command',
      script,
    ], {
      encoding: 'utf8',
      timeout: 12_000,
      windowsHide: true,
      maxBuffer: 1024 * 1024,
    }).trim();
    const value = JSON.parse(raw) as WindowsSystemSnapshot;
    if (
      !value ||
      typeof value.osCaption !== 'string' ||
      !Number.isFinite(value.buildNumber) ||
      !Number.isFinite(value.cpuCores) ||
      !Number.isFinite(value.systemDriveFreeGb) ||
      !Array.isArray(value.gpuNames)
    ) {
      return null;
    }
    return value;
  } catch {
    return null;
  }
}

/**
 * Read-only Windows preflight. It only queries OS, CPU, GPU, memory and disk
 * information; it does not install software or change system settings.
 */
export function getOsCompatibilityReport(): OsCompatibilityReport {
  const platform = os.platform();
  const architecture = os.arch();
  const totalMemoryGb = Math.round((os.totalmem() / 1024 ** 3) * 10) / 10;
  const notes: string[] = [];
  const isWindows = platform === 'win32';
  const is64Bit = architecture === 'x64';

  if (!isWindows) {
    notes.push('IRNIX OS is available only on Windows 10/11.');
    notes.push('Run this check on a Windows x64 PC to inspect hardware compatibility.');
    return {
      platform,
      release: os.release(),
      architecture,
      totalMemoryGb,
      compatible: false,
      system: null,
      notes,
    };
  }

  if (!is64Bit) notes.push('Windows x64 is required for IRNIX OS.');
  if (totalMemoryGb < 4) notes.push('At least 4 GB RAM is required; 8 GB or more is recommended.');

  const system = readWindowsSystemSnapshot();
  if (!system) {
    notes.push('Windows hardware details could not be read. No installation has been attempted.');
    return {
      platform,
      release: os.release(),
      architecture,
      totalMemoryGb,
      compatible: false,
      system: null,
      notes,
    };
  }

  const supportedWindows = /Windows 10|Windows 11/i.test(system.osCaption) && system.buildNumber >= 10240;
  const enoughCpu = system.cpuCores >= 2;
  const enoughDisk = system.systemDriveFreeGb >= 10;
  const hasGpu = system.gpuNames.length > 0;

  if (!supportedWindows) notes.push('A supported Windows 10/11 installation is required.');
  if (!enoughCpu) notes.push('At least 2 CPU cores are required.');
  if (!enoughDisk) notes.push('At least 10 GB free space is required on the Windows system drive.');
  if (!hasGpu) notes.push('No display adapter was detected; review graphics compatibility before installing.');
  if (!system.administrator) notes.push('Administrator access is not active. Some optional system integrations may request elevation.');
  if (system.gpuNames.length > 0) notes.push(`Detected graphics: ${system.gpuNames.join(', ')}.`);

  notes.push(`Detected OS: ${system.osCaption} (build ${system.buildNumber}).`);
  notes.push(`Detected CPU: ${system.cpuName} (${system.cpuCores} cores).`);
  notes.push(`System drive free space: ${system.systemDriveFreeGb} GB.`);
  notes.push(`Administrator access: ${system.administrator ? 'available' : 'not active'}.`);
  if (!hasGpu) notes.push('Graphics adapter: not detected.');

  const compatible = is64Bit && totalMemoryGb >= 4 && supportedWindows && enoughCpu && enoughDisk;
  if (compatible) notes.unshift('Base Windows, CPU, memory and storage requirements passed. Review the notes before installation.');

  return {
    platform,
    release: os.release(),
    architecture,
    totalMemoryGb,
    compatible,
    system,
    notes,
  };
}
