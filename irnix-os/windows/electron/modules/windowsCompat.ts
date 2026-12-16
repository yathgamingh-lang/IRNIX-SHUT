import { defaultCommandRunner, runPowerShellJson } from './commandRunner.js';
import type { CommandRunner, CompatibilityReport } from './types.js';

export interface WindowsCompatDeps {
  platform?: NodeJS.Platform;
  arch?: string;
  runner?: CommandRunner;
}

interface RawWinCompatInfo {
  Caption?: string;
  Version?: string;
  BuildNumber?: string | number;
  ReleaseId?: string;
  DisplayVersion?: string;
  IsAdmin?: boolean;
}

export function classifyWindowsBuild(
  buildNumber: number | null
): 'Windows 11' | 'Windows 10' | 'Unsupported Windows' {
  if (buildNumber === null || !Number.isFinite(buildNumber)) return 'Unsupported Windows';
  if (buildNumber >= 22000) return 'Windows 11';
  if (buildNumber >= 10240) return 'Windows 10';
  return 'Unsupported Windows';
}

export async function getCompatibilityReport(
  deps: WindowsCompatDeps = {}
): Promise<CompatibilityReport> {
  const platform = deps.platform ?? process.platform;
  const arch = deps.arch ?? process.arch;
  const runner = deps.runner ?? defaultCommandRunner;
  const checkedAt = new Date().toISOString();

  if (platform !== 'win32') {
    return {
      platform,
      arch,
      isWindows: false,
      osFamily: 'Non-Windows Host',
      buildNumber: null,
      releaseId: null,
      edition: null,
      supported: false,
      isAdmin: null,
      fallbackMode: true,
      fallbackReason: `Running on ${platform} (${arch}). Windows-only controls (Windhawk, Rainmeter, ms-settings, and CIM queries) remain safely disabled with read-only fallback.`,
      checkedAt,
    };
  }

  const psScript = [
    '$os = Get-CimInstance -ClassName Win32_OperatingSystem -ErrorAction Stop',
    '$cv = Get-ItemProperty -Path "HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion" -ErrorAction SilentlyContinue',
    '$id = [Security.Principal.WindowsIdentity]::GetCurrent()',
    '$principal = New-Object Security.Principal.WindowsPrincipal($id)',
    '$isAdmin = $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)',
    '[PSCustomObject]@{ Caption = $os.Caption; Version = $os.Version; BuildNumber = [int]$os.BuildNumber; ReleaseId = $cv.ReleaseId; DisplayVersion = $cv.DisplayVersion; IsAdmin = $isAdmin } | ConvertTo-Json -Compress',
  ].join('; ');

  const res = await runPowerShellJson<RawWinCompatInfo>(runner, psScript, 6_000);
  if (!res.ok) {
    return {
      platform,
      arch,
      isWindows: true,
      osFamily: 'Unsupported Windows',
      buildNumber: null,
      releaseId: null,
      edition: null,
      supported: false,
      isAdmin: null,
      fallbackMode: true,
      fallbackReason: `Windows compatibility query could not be verified: ${res.reason}`,
      checkedAt,
    };
  }

  const buildNum = Number(res.data.BuildNumber);
  const buildNumber = Number.isFinite(buildNum) && buildNum > 0 ? Math.trunc(buildNum) : null;
  const osFamily = classifyWindowsBuild(buildNumber);
  const supported = osFamily === 'Windows 10' || osFamily === 'Windows 11';

  return {
    platform,
    arch,
    isWindows: true,
    osFamily,
    buildNumber,
    releaseId: res.data.DisplayVersion || res.data.ReleaseId || null,
    edition: res.data.Caption || null,
    supported,
    isAdmin: typeof res.data.IsAdmin === 'boolean' ? res.data.IsAdmin : null,
    fallbackMode: !supported,
    fallbackReason: supported
      ? null
      : `Detected build ${buildNumber ?? 'unknown'}. IRNIX OS targets Windows 10 (build 10240+) and Windows 11.`,
    checkedAt,
  };
}
