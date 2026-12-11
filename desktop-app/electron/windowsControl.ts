import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { shell } from 'electron';

const execFileAsync = promisify(execFile);

export type RiskLevel = 'LOW' | 'MEDIUM' | 'HIGH';

export interface WindowsActionResult {
  ok: boolean;
  risk: RiskLevel;
  message: string;
  data?: unknown;
}

const APP_EXECUTABLES: Record<string, string> = {
  chrome: 'chrome.exe',
  edge: 'msedge.exe',
  code: 'Code.exe',
  vscode: 'Code.exe',
  notepad: 'notepad.exe',
  explorer: 'explorer.exe',
  calc: 'calc.exe',
  calculator: 'calc.exe',
  terminal: 'wt.exe',
  spotify: 'Spotify.exe',
  discord: 'Discord.exe',
  steam: 'steam.exe',
  word: 'WINWORD.EXE',
  excel: 'EXCEL.EXE',
  powerpoint: 'POWERPNT.EXE',
};

function sanitizeFolderName(name: string): string {
  const cleaned = name.replace(/[<>:"/\\|?*\x00-\x1F]/g, '').trim();
  if (!cleaned || cleaned === '.' || cleaned === '..') {
    throw new Error('Invalid folder name.');
  }
  return cleaned;
}

export async function openAllowlistedApp(appKey: string): Promise<WindowsActionResult> {
  const exe = APP_EXECUTABLES[appKey.toLowerCase()];
  if (!exe) {
    return {
      ok: false,
      risk: 'LOW',
      message: `Application "${appKey}" is not in the IRNIX SHUT allowlist.`,
    };
  }
  if (process.platform !== 'win32') {
    return { ok: false, risk: 'LOW', message: 'Native Windows launch requires Windows 10/11.' };
  }
  await execFileAsync('cmd.exe', ['/c', 'start', '', exe], { windowsHide: true });
  return { ok: true, risk: 'LOW', message: `Launched ${exe}.` };
}

export async function closeAllowlistedApp(appKey: string, confirmed: boolean): Promise<WindowsActionResult> {
  if (!confirmed) {
    return { ok: false, risk: 'MEDIUM', message: 'Explicit user confirmation required to close applications.' };
  }
  const exe = APP_EXECUTABLES[appKey.toLowerCase()];
  if (!exe) {
    return { ok: false, risk: 'MEDIUM', message: `Application "${appKey}" is not allowlisted.` };
  }
  if (process.platform !== 'win32') {
    return { ok: false, risk: 'MEDIUM', message: 'Native Windows process control requires Windows 10/11.' };
  }
  await execFileAsync('taskkill.exe', ['/IM', exe], { windowsHide: true });
  return { ok: true, risk: 'MEDIUM', message: `Closed ${exe}.` };
}

export async function openSafeUrl(rawUrl: string): Promise<WindowsActionResult> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, risk: 'LOW', message: 'Only HTTP/HTTPS URLs are permitted.' };
  }
  await shell.openExternal(parsed.toString());
  return { ok: true, risk: 'LOW', message: `Opened ${parsed.toString()} in default browser.` };
}

export function createUserFolder(folderName: string, baseDir: 'Desktop' | 'Documents' = 'Desktop'): WindowsActionResult {
  const safeName = sanitizeFolderName(folderName);
  const root = path.join(os.homedir(), baseDir);
  const target = path.join(root, safeName);
  fs.mkdirSync(target, { recursive: true });
  return { ok: true, risk: 'LOW', message: `Created folder at ${target}`, data: { path: target } };
}

export function searchLocalDirectory(
  directoryName: 'Downloads' | 'Documents' | 'Desktop',
  query: string
): WindowsActionResult {
  const dir = path.join(os.homedir(), directoryName);
  if (!fs.existsSync(dir)) {
    return { ok: false, risk: 'LOW', message: `Directory ${dir} not found.` };
  }
  const lower = query.toLowerCase();
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const matches = entries
    .filter((e) => !lower || e.name.toLowerCase().includes(lower))
    .slice(0, 40)
    .map((e) => ({
      name: e.name,
      isDirectory: e.isDirectory(),
      fullPath: path.join(dir, e.name),
    }));
  return { ok: true, risk: 'LOW', message: `Found ${matches.length} item(s) in ${directoryName}.`, data: matches };
}

export function organizeDesktop(confirmed: boolean): WindowsActionResult {
  if (!confirmed) {
    return { ok: false, risk: 'MEDIUM', message: 'User confirmation required before moving Desktop files.' };
  }
  const desktop = path.join(os.homedir(), 'Desktop');
  const categories: Record<string, string[]> = {
    Documents: ['.pdf', '.docx', '.doc', '.txt', '.xlsx', '.pptx', '.csv', '.md'],
    Images: ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg'],
    Archives: ['.zip', '.rar', '.7z', '.tar', '.gz'],
  };
  let moved = 0;
  for (const entry of fs.readdirSync(desktop, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const ext = path.extname(entry.name).toLowerCase();
    for (const [folder, exts] of Object.entries(categories)) {
      if (exts.includes(ext)) {
        const destDir = path.join(desktop, folder);
        fs.mkdirSync(destDir, { recursive: true });
        fs.renameSync(path.join(desktop, entry.name), path.join(destDir, entry.name));
        moved++;
        break;
      }
    }
  }
  return { ok: true, risk: 'MEDIUM', message: `Organized ${moved} file(s) on Desktop.` };
}

export async function getSystemTelemetry(): Promise<WindowsActionResult> {
  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const cpus = os.cpus();
  let battery: string | null = null;
  if (process.platform === 'win32') {
    try {
      const { stdout } = await execFileAsync(
        'powershell.exe',
        ['-NoProfile', '-Command', '(Get-CimInstance Win32_Battery | Select-Object -First 1 EstimatedChargeRemaining | ConvertTo-Json)'],
        { windowsHide: true }
      );
      battery = stdout.trim() || null;
    } catch {
      battery = null;
    }
  }
  return {
    ok: true,
    risk: 'LOW',
    message: 'System telemetry collected.',
    data: {
      hostname: os.hostname(),
      platform: os.platform(),
      release: os.release(),
      cpuModel: cpus[0]?.model ?? 'Unknown CPU',
      cpuCores: cpus.length,
      totalRamGb: +(totalMem / 1024 ** 3).toFixed(2),
      usedRamGb: +((totalMem - freeMem) / 1024 ** 3).toFixed(2),
      uptimeMinutes: Math.round(os.uptime() / 60),
      battery,
    },
  };
}

export async function adjustVolume(direction: 'up' | 'down' | 'mute', confirmed: boolean): Promise<WindowsActionResult> {
  if (!confirmed) {
    return { ok: false, risk: 'MEDIUM', message: 'Confirmation required to adjust system audio.' };
  }
  if (process.platform !== 'win32') {
    return { ok: false, risk: 'MEDIUM', message: 'Native audio control requires Windows 10/11.' };
  }
  const keyCode = direction === 'mute' ? 173 : direction === 'up' ? 175 : 174;
  await execFileAsync(
    'powershell.exe',
    [
      '-NoProfile',
      '-Command',
      `$obj = New-Object -ComObject WScript.Shell; $obj.SendKeys([char]${keyCode})`,
    ],
    { windowsHide: true }
  );
  return { ok: true, risk: 'MEDIUM', message: `System volume ${direction} triggered.` };
}

export async function lockWorkstation(confirmed: boolean): Promise<WindowsActionResult> {
  if (!confirmed) {
    return { ok: false, risk: 'MEDIUM', message: 'Confirmation required to lock Windows.' };
  }
  if (process.platform !== 'win32') {
    return { ok: false, risk: 'MEDIUM', message: 'Workstation lock requires Windows 10/11.' };
  }
  await execFileAsync('rundll32.exe', ['user32.dll,LockWorkStation'], { windowsHide: true });
  return { ok: true, risk: 'MEDIUM', message: 'Windows workstation locked.' };
}

export async function powerAction(mode: 'shutdown' | 'restart', confirmed: boolean): Promise<WindowsActionResult> {
  if (!confirmed) {
    return { ok: false, risk: 'HIGH', message: `Explicit confirmation required to ${mode} Windows.` };
  }
  if (process.platform !== 'win32') {
    return { ok: false, risk: 'HIGH', message: 'Native Windows power control requires Windows 10/11.' };
  }
  const flag = mode === 'shutdown' ? '/s' : '/r';
  await execFileAsync('shutdown.exe', [flag, '/t', '10', '/c', 'IRNIX SHUT confirmed power action'], {
    windowsHide: true,
  });
  return {
    ok: true,
    risk: 'HIGH',
    message: `Scheduled ${mode} in 10 seconds. Run "shutdown /a" to cancel.`,
  };
}
