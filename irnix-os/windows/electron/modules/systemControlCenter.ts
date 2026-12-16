import os from 'node:os';
import { defaultCommandRunner, runPowerShellJson } from './commandRunner.js';
import type {
  BatteryTelemetry,
  CommandRunner,
  DiskTelemetry,
  NetworkInterfaceTelemetry,
  ProcessTelemetry,
  StartupAppEntry,
  SystemTelemetry,
} from './types.js';

export const MS_SETTINGS_SHORTCUTS: Record<string, { label: string; uri: string; description: string }> = {
  'windows-update': {
    label: 'Windows Update',
    uri: 'ms-settings:windowsupdate',
    description: 'Check Windows security updates and patch status',
  },
  'apps-startup': {
    label: 'Startup Apps',
    uri: 'ms-settings:startupapps',
    description: 'Manage Windows login startup applications',
  },
  display: {
    label: 'Display & Scaling',
    uri: 'ms-settings:display',
    description: 'Adjust monitor resolution, DPI scaling, and refresh rate',
  },
  personalization: {
    label: 'Personalization',
    uri: 'ms-settings:personalization',
    description: 'Windows themes, taskbar, and lock screen settings',
  },
  storage: {
    label: 'Storage Sense',
    uri: 'ms-settings:storagesense',
    description: 'Review Windows storage usage and cleanup policies',
  },
  'network-status': {
    label: 'Network & Internet',
    uri: 'ms-settings:network-status',
    description: 'Adapter connectivity, Wi-Fi, Ethernet, and DNS status',
  },
  'power-battery': {
    label: 'Power & Battery',
    uri: 'ms-settings:powersleep',
    description: 'Power plans, sleep timers, and battery health',
  },
  'privacy-security': {
    label: 'Windows Security',
    uri: 'ms-settings:windowsdefender',
    description: 'Open Windows Security & Microsoft Defender dashboard',
  },
  'system-about': {
    label: 'About PC',
    uri: 'ms-settings:about',
    description: 'Device specifications, Windows edition, and build info',
  },
};

export interface SystemControlDeps {
  platform?: NodeJS.Platform;
  runner?: CommandRunner;
  openExternal?: (url: string) => Promise<void> | void;
  sampleDelayMs?: number;
}

function readCpuTimes(): { idle: number; total: number } {
  const cpus = os.cpus();
  let idle = 0;
  let total = 0;
  for (const cpu of cpus) {
    idle += cpu.times.idle;
    total +=
      cpu.times.user + cpu.times.nice + cpu.times.sys + cpu.times.irq + cpu.times.idle;
  }
  return { idle, total };
}

export async function sampleCpuUsagePercent(delayMs = 150): Promise<number | null> {
  const cpus = os.cpus();
  if (!cpus || cpus.length === 0) return null;
  const start = readCpuTimes();
  await new Promise((resolve) => setTimeout(resolve, Math.min(Math.max(delayMs, 40), 500)));
  const end = readCpuTimes();
  const totalDiff = end.total - start.total;
  const idleDiff = end.idle - start.idle;
  if (totalDiff <= 0) return null;
  const busy = ((totalDiff - idleDiff) / totalDiff) * 100;
  return Number(Math.max(0, Math.min(100, busy)).toFixed(1));
}

function collectNetworkInterfaces(): NetworkInterfaceTelemetry[] {
  const raw = os.networkInterfaces();
  const list: NetworkInterfaceTelemetry[] = [];
  for (const [name, addrs] of Object.entries(raw)) {
    if (!addrs || addrs.length === 0) continue;
    const v4 = addrs.find((a) => a.family === 'IPv4');
    const v6 = addrs.find((a) => a.family === 'IPv6');
    const first = addrs[0];
    list.push({
      name,
      ipv4: v4?.address || null,
      ipv6: v6?.address || null,
      mac: first?.mac && first.mac !== '00:00:00:00:00:00' ? first.mac : null,
      internal: Boolean(first?.internal),
    });
  }
  return list;
}

interface WinControlPayload {
  os?: { Caption?: string; Version?: string; BuildNumber?: string | number };
  isAdmin?: boolean;
  gpu?: Array<{ Name?: string; DriverVersion?: string }> | { Name?: string; DriverVersion?: string };
  disks?: Array<{ DeviceID?: string; VolumeName?: string; FileSystem?: string; Size?: number; FreeSpace?: number }>;
  processes?: Array<{ Id?: number; ProcessName?: string; CPU?: number; WorkingSetMB?: number }>;
  startup?: Array<{ Name?: string; Command?: string; Location?: string; User?: string }>;
  battery?: { EstimatedChargeRemaining?: number; BatteryStatus?: number; EstimatedRunTime?: number } | null;
}

function decodeBatteryStatus(code?: number): string {
  switch (code) {
    case 1:
      return 'Discharging';
    case 2:
      return 'AC Connected';
    case 3:
      return 'Fully Charged';
    case 4:
      return 'Low';
    case 5:
      return 'Critical';
    case 6:
      return 'Charging';
    default:
      return 'Detected';
  }
}

export async function collectSystemTelemetry(
  deps: SystemControlDeps = {}
): Promise<SystemTelemetry> {
  const platform = deps.platform ?? process.platform;
  const runner = deps.runner ?? defaultCommandRunner;
  const cpus = os.cpus();
  const cpuModel = cpus[0]?.model?.trim() || 'Unknown Processor';
  const cpuCores = cpus.length;
  const ramTotalBytes = os.totalmem();
  const ramFreeBytes = os.freemem();
  const ramUsedBytes = Math.max(0, ramTotalBytes - ramFreeBytes);
  const ramUsedPercent = ramTotalBytes > 0 ? Number(((ramUsedBytes / ramTotalBytes) * 100).toFixed(1)) : 0;

  const cpuUsagePercent = await sampleCpuUsagePercent(deps.sampleDelayMs ?? 150);
  const networkInterfaces = collectNetworkInterfaces();
  const collectedAt = new Date().toISOString();

  if (platform !== 'win32') {
    const unavailableMsg = `Windows hardware/CIM telemetry is unavailable on non-Windows host (${platform}).`;
    return {
      collectedAt,
      isWindows: false,
      hostname: os.hostname(),
      platform,
      arch: process.arch,
      osCaption: `${os.type()} ${os.release()}`,
      osVersion: os.release(),
      osBuild: null,
      uptimeSeconds: Math.trunc(os.uptime()),
      isAdmin: null,
      cpuModel,
      cpuCores,
      cpuUsagePercent,
      cpuUnavailableReason: cpuUsagePercent === null ? 'Unable to sample CPU counters.' : null,
      ramTotalBytes,
      ramUsedBytes,
      ramFreeBytes,
      ramUsedPercent,
      gpuName: null,
      gpuDriverVersion: null,
      gpuUnavailableReason: unavailableMsg,
      disks: [],
      disksUnavailableReason: unavailableMsg,
      processes: [],
      processesUnavailableReason: unavailableMsg,
      startupApps: [],
      startupUnavailableReason: unavailableMsg,
      battery: {
        present: false,
        chargePercent: null,
        status: null,
        estimatedRunMinutes: null,
        unavailableReason: unavailableMsg,
      },
      networkInterfaces,
    };
  }

  const psScript = [
    '$os = Get-CimInstance -ClassName Win32_OperatingSystem -ErrorAction SilentlyContinue | Select-Object Caption,Version,BuildNumber',
    '$id = [Security.Principal.WindowsIdentity]::GetCurrent()',
    '$isAdmin = (New-Object Security.Principal.WindowsPrincipal($id)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)',
    '$gpu = @(Get-CimInstance -ClassName Win32_VideoController -ErrorAction SilentlyContinue | Select-Object Name,DriverVersion)',
    '$disks = @(Get-CimInstance -ClassName Win32_LogicalDisk -Filter "DriveType=3" -ErrorAction SilentlyContinue | Select-Object DeviceID,VolumeName,FileSystem,Size,FreeSpace)',
    '$procs = @(Get-Process -ErrorAction SilentlyContinue | Sort-Object WorkingSet64 -Descending | Select-Object -First 15 Id,ProcessName,@{N="CPU";E={[math]::Round([double]$_.CPU,1)}},@{N="WorkingSetMB";E={[math]::Round($_.WorkingSet64/1MB,1)}})',
    '$startup = @(Get-CimInstance -ClassName Win32_StartupCommand -ErrorAction SilentlyContinue | Select-Object -First 25 Name,Command,Location,User)',
    '$bat = Get-CimInstance -ClassName Win32_Battery -ErrorAction SilentlyContinue | Select-Object -First 1 EstimatedChargeRemaining,BatteryStatus,EstimatedRunTime',
    '[PSCustomObject]@{ os=$os; isAdmin=$isAdmin; gpu=$gpu; disks=$disks; processes=$procs; startup=$startup; battery=$bat } | ConvertTo-Json -Depth 4 -Compress',
  ].join('; ');

  const res = await runPowerShellJson<WinControlPayload>(runner, psScript, 9_000);
  if (!res.ok) {
    return {
      collectedAt,
      isWindows: true,
      hostname: os.hostname(),
      platform,
      arch: process.arch,
      osCaption: 'Windows',
      osVersion: os.release(),
      osBuild: null,
      uptimeSeconds: Math.trunc(os.uptime()),
      isAdmin: null,
      cpuModel,
      cpuCores,
      cpuUsagePercent,
      cpuUnavailableReason: cpuUsagePercent === null ? 'Unable to sample CPU counters.' : null,
      ramTotalBytes,
      ramUsedBytes,
      ramFreeBytes,
      ramUsedPercent,
      gpuName: null,
      gpuDriverVersion: null,
      gpuUnavailableReason: res.reason,
      disks: [],
      disksUnavailableReason: res.reason,
      processes: [],
      processesUnavailableReason: res.reason,
      startupApps: [],
      startupUnavailableReason: res.reason,
      battery: {
        present: false,
        chargePercent: null,
        status: null,
        estimatedRunMinutes: null,
        unavailableReason: res.reason,
      },
      networkInterfaces,
    };
  }

  const payload = res.data;
  const gpuList = Array.isArray(payload.gpu) ? payload.gpu : payload.gpu ? [payload.gpu] : [];
  const primaryGpu = gpuList.find((g) => g?.Name);

  const disks: DiskTelemetry[] = (Array.isArray(payload.disks) ? payload.disks : [])
    .filter((d) => d && d.DeviceID && typeof d.Size === 'number' && d.Size > 0)
    .map((d) => {
      const totalBytes = Number(d.Size) || 0;
      const freeBytes = Number(d.FreeSpace) || 0;
      const usedBytes = Math.max(0, totalBytes - freeBytes);
      return {
        drive: String(d.DeviceID),
        label: String(d.VolumeName || 'Local Disk'),
        filesystem: d.FileSystem ? String(d.FileSystem) : null,
        totalBytes,
        freeBytes,
        usedBytes,
        usedPercent: totalBytes > 0 ? Number(((usedBytes / totalBytes) * 100).toFixed(1)) : 0,
      };
    });

  const processes: ProcessTelemetry[] = (Array.isArray(payload.processes) ? payload.processes : [])
    .filter((p) => p && typeof p.Id === 'number' && p.ProcessName)
    .map((p) => ({
      pid: Number(p.Id),
      name: String(p.ProcessName),
      cpuSeconds: typeof p.CPU === 'number' && Number.isFinite(p.CPU) ? p.CPU : null,
      memoryMb: typeof p.WorkingSetMB === 'number' && Number.isFinite(p.WorkingSetMB) ? p.WorkingSetMB : 0,
    }));

  const startupApps: StartupAppEntry[] = (Array.isArray(payload.startup) ? payload.startup : [])
    .filter((s) => s && s.Name)
    .map((s) => ({
      name: String(s.Name),
      command: String(s.Command || ''),
      location: String(s.Location || 'Windows Startup'),
      user: s.User ? String(s.User) : null,
    }));

  const batRaw = payload.battery;
  const battery: BatteryTelemetry = batRaw && typeof batRaw.EstimatedChargeRemaining === 'number'
    ? {
        present: true,
        chargePercent: Math.max(0, Math.min(100, Math.trunc(batRaw.EstimatedChargeRemaining))),
        status: decodeBatteryStatus(batRaw.BatteryStatus),
        estimatedRunMinutes:
          typeof batRaw.EstimatedRunTime === 'number' && batRaw.EstimatedRunTime < 10_000
            ? batRaw.EstimatedRunTime
            : null,
        unavailableReason: null,
      }
    : {
        present: false,
        chargePercent: null,
        status: null,
        estimatedRunMinutes: null,
        unavailableReason: 'No battery controller reported (desktop AC workstation or ACPI unavailable).',
      };

  const parsedBuild = Number(payload.os?.BuildNumber);

  return {
    collectedAt,
    isWindows: true,
    hostname: os.hostname(),
    platform,
    arch: process.arch,
    osCaption: payload.os?.Caption ? String(payload.os.Caption) : 'Microsoft Windows',
    osVersion: payload.os?.Version ? String(payload.os.Version) : os.release(),
    osBuild: Number.isFinite(parsedBuild) && parsedBuild > 0 ? Math.trunc(parsedBuild) : null,
    uptimeSeconds: Math.trunc(os.uptime()),
    isAdmin: typeof payload.isAdmin === 'boolean' ? payload.isAdmin : null,
    cpuModel,
    cpuCores,
    cpuUsagePercent,
    cpuUnavailableReason: cpuUsagePercent === null ? 'Unable to sample CPU utilization.' : null,
    ramTotalBytes,
    ramUsedBytes,
    ramFreeBytes,
    ramUsedPercent,
    gpuName: primaryGpu?.Name ? String(primaryGpu.Name) : null,
    gpuDriverVersion: primaryGpu?.DriverVersion ? String(primaryGpu.DriverVersion) : null,
    gpuUnavailableReason: primaryGpu?.Name ? null : 'No display adapter reported by Win32_VideoController.',
    disks,
    disksUnavailableReason: disks.length === 0 ? 'No fixed NTFS/FAT32 volumes detected.' : null,
    processes,
    processesUnavailableReason: processes.length === 0 ? 'Process list returned no entries.' : null,
    startupApps,
    startupUnavailableReason: startupApps.length === 0 ? 'No Windows startup entries detected.' : null,
    battery,
    networkInterfaces,
  };
}

export async function openWindowsSettingsPage(
  shortcutKey: string,
  deps: SystemControlDeps = {}
): Promise<{ ok: boolean; message: string; uri?: string }> {
  const platform = deps.platform ?? process.platform;
  const entry = MS_SETTINGS_SHORTCUTS[shortcutKey];
  if (!entry) {
    return { ok: false, message: `Unsupported Windows Settings shortcut "${shortcutKey}".` };
  }
  if (platform !== 'win32') {
    return {
      ok: false,
      message: `${entry.label} (${entry.uri}) requires Windows 10/11.`,
    };
  }
  if (deps.openExternal) {
    await deps.openExternal(entry.uri);
    return { ok: true, message: `Opened Windows Settings: ${entry.label}`, uri: entry.uri };
  }
  const runner = deps.runner ?? defaultCommandRunner;
  const res = await runner.exec('explorer.exe', [entry.uri], { timeoutMs: 4000 });
  return {
    ok: res.exitCode === 0 || !res.error,
    message:
      res.exitCode === 0 || !res.error
        ? `Opened Windows Settings: ${entry.label}`
        : `Failed to launch ${entry.label}: ${res.error || res.stderr}`,
    uri: entry.uri,
  };
}
