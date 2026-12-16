import fs from 'node:fs';
import path from 'node:path';
import { defaultCommandRunner, runPowerShellJson } from './commandRunner.js';
import type {
  CommandRunner,
  RainmeterActionResult,
  RainmeterSkin,
  RainmeterStatus,
} from './types.js';

const SKIN_PATH_REGEX = /^[a-zA-Z0-9 _().\\/-]{1,180}$/;

export interface RainmeterDeps {
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  runner?: CommandRunner;
  executableCandidates?: string[];
  settingsCandidates?: string[];
  skinsDirOverride?: string;
  launchFn?: (exePath: string) => Promise<void> | void;
}

export function validateRainmeterConfigPath(configPath: string): boolean {
  if (!configPath || !SKIN_PATH_REGEX.test(configPath)) return false;
  if (configPath.includes('..')) return false;
  if (configPath.startsWith('\\') || configPath.startsWith('/') || configPath.includes(':')) return false;
  return true;
}

function getExecutableCandidates(env: NodeJS.ProcessEnv): string[] {
  const list: string[] = [];
  if (env.ProgramFiles) list.push(path.win32.join(env.ProgramFiles, 'Rainmeter', 'Rainmeter.exe'));
  if (env['ProgramFiles(x86)']) list.push(path.win32.join(env['ProgramFiles(x86)'], 'Rainmeter', 'Rainmeter.exe'));
  if (env.LOCALAPPDATA) list.push(path.win32.join(env.LOCALAPPDATA, 'Programs', 'Rainmeter', 'Rainmeter.exe'));
  list.push('C:\\Program Files\\Rainmeter\\Rainmeter.exe');
  return Array.from(new Set(list));
}

function getSettingsCandidates(env: NodeJS.ProcessEnv): string[] {
  const list: string[] = [];
  if (env.APPDATA) list.push(path.win32.join(env.APPDATA, 'Rainmeter', 'Rainmeter.ini'));
  if (env.USERPROFILE) {
    list.push(path.win32.join(env.USERPROFILE, 'AppData', 'Roaming', 'Rainmeter', 'Rainmeter.ini'));
  }
  return Array.from(new Set(list));
}

export function parseRainmeterIni(iniText: string): {
  skinPath: string | null;
  activeConfigs: Set<string>;
} {
  let currentSection = '';
  let skinPath: string | null = null;
  const activeConfigs = new Set<string>();

  for (const rawLine of iniText.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith(';')) continue;
    const secMatch = line.match(/^\[(.+)\]$/);
    if (secMatch) {
      currentSection = secMatch[1].trim();
      continue;
    }
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    const val = line.slice(eqIdx + 1).trim();

    if (currentSection.toLowerCase() === 'rainmeter' && key.toLowerCase() === 'skinpath' && val) {
      skinPath = val;
    } else if (currentSection && key.toLowerCase() === 'active' && val !== '0') {
      activeConfigs.add(currentSection.replace(/\//g, '\\').toLowerCase());
    }
  }
  return { skinPath, activeConfigs };
}

function scanSkinsDirectory(
  skinsRoot: string,
  activeConfigs: Set<string>,
  maxDepth = 5,
  maxItems = 500
): RainmeterSkin[] {
  const skins: RainmeterSkin[] = [];
  if (!fs.existsSync(skinsRoot)) return skins;

  const walk = (dir: string, depth: number) => {
    if (depth > maxDepth || skins.length >= maxItems) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (skins.length >= maxItems) return;
      if (entry.name.startsWith('@') || entry.name.startsWith('.')) continue;
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath, depth + 1);
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.ini')) {
        const relDir = path.relative(skinsRoot, dir).replace(/\//g, '\\');
        if (!relDir || relDir === '.') continue;
        const normalizedKey = relDir.toLowerCase();
        const rootFolder = relDir.split('\\')[0] || relDir;
        skins.push({
          configPath: relDir,
          iniFile: entry.name,
          skinFolder: rootFolder,
          variantName: entry.name.replace(/\.ini$/i, ''),
          active: activeConfigs.has(normalizedKey),
          fullPath,
        });
      }
    }
  };

  walk(skinsRoot, 0);
  return skins.sort((a, b) => a.configPath.localeCompare(b.configPath) || a.iniFile.localeCompare(b.iniFile));
}

async function isRainmeterProcessRunning(runner: CommandRunner): Promise<boolean> {
  const res = await runner.exec('tasklist.exe', ['/FI', 'IMAGENAME eq Rainmeter.exe', '/NH'], { timeoutMs: 4_000 });
  return res.exitCode === 0 && /Rainmeter\.exe/i.test(res.stdout);
}

async function readRainmeterVersion(runner: CommandRunner, exePath: string): Promise<string | null> {
  const escaped = exePath.replace(/'/g, "''");
  const script = `(Get-Item -LiteralPath '${escaped}' -ErrorAction SilentlyContinue).VersionInfo.ProductVersion | ConvertTo-Json -Compress`;
  const res = await runPowerShellJson<string>(runner, script, 4_000);
  return res.ok && typeof res.data === 'string' && res.data.trim() ? res.data.trim() : null;
}

export async function detectRainmeter(deps: RainmeterDeps = {}): Promise<RainmeterStatus> {
  const platform = deps.platform ?? process.platform;
  const env = deps.env ?? process.env;
  const runner = deps.runner ?? defaultCommandRunner;
  const checkedAt = new Date().toISOString();

  const exeCandidates = deps.executableCandidates ?? getExecutableCandidates(env);
  const settingsCandidates = deps.settingsCandidates ?? getSettingsCandidates(env);

  const executablePath = exeCandidates.find((p) => fs.existsSync(p)) || null;
  const settingsFile = settingsCandidates.find((p) => fs.existsSync(p)) || null;

  let activeConfigs = new Set<string>();
  let iniSkinPath: string | null = null;
  if (settingsFile) {
    try {
      const parsed = parseRainmeterIni(fs.readFileSync(settingsFile, 'utf-8'));
      activeConfigs = parsed.activeConfigs;
      iniSkinPath = parsed.skinPath;
    } catch {
      // Non-fatal INI read fallback
    }
  }

  const defaultUserSkins = env.USERPROFILE
    ? path.win32.join(env.USERPROFILE, 'Documents', 'Rainmeter', 'Skins')
    : null;
  const skinsPath = [deps.skinsDirOverride, iniSkinPath, defaultUserSkins]
    .find((p): p is string => Boolean(p && fs.existsSync(p))) || null;

  const installed = Boolean(executablePath || settingsFile || skinsPath);
  if (!installed) {
    return {
      checkedAt,
      isWindows: platform === 'win32',
      installed: false,
      running: false,
      version: null,
      executablePath: null,
      skinsPath: null,
      settingsFile: null,
      skins: [],
      statusMessage:
        platform === 'win32'
          ? 'Rainmeter installation was not detected on this Windows PC.'
          : 'Rainmeter control requires Windows 10/11 with Rainmeter installed locally.',
    };
  }

  const skins = skinsPath ? scanSkinsDirectory(skinsPath, activeConfigs) : [];
  const running = platform === 'win32' ? await isRainmeterProcessRunning(runner) : false;
  const version =
    platform === 'win32' && executablePath
      ? await readRainmeterVersion(runner, executablePath)
      : null;

  return {
    checkedAt,
    isWindows: platform === 'win32',
    installed: true,
    running,
    version,
    executablePath,
    skinsPath,
    settingsFile,
    skins,
    statusMessage: `Detected Rainmeter${version ? ` v${version}` : ''} with ${skins.length} skin config(s).`,
  };
}

export async function controlRainmeterSkin(
  action: 'activate' | 'deactivate' | 'refresh',
  configPath: string,
  iniFile: string | undefined,
  confirmed: boolean,
  deps: RainmeterDeps = {}
): Promise<RainmeterActionResult> {
  if (!validateRainmeterConfigPath(configPath)) {
    return { ok: false, action, message: 'Invalid Rainmeter skin config path.' };
  }
  if (iniFile && !validateRainmeterConfigPath(iniFile)) {
    return { ok: false, action, message: 'Invalid Rainmeter INI filename.' };
  }
  if (!confirmed) {
    return {
      ok: false,
      action,
      configPath,
      requiresConfirmation: true,
      message: `Confirmation required to ${action} Rainmeter skin "${configPath}".`,
    };
  }

  const status = await detectRainmeter(deps);
  if (!status.installed || !status.executablePath) {
    return {
      ok: false,
      action,
      configPath,
      message: 'Rainmeter executable was not detected on this PC.',
    };
  }

  const bangArgs =
    action === 'activate'
      ? ['!ActivateConfig', configPath, ...(iniFile ? [iniFile] : [])]
      : action === 'deactivate'
        ? ['!DeactivateConfig', configPath]
        : ['!Refresh', configPath];

  const runner = deps.runner ?? defaultCommandRunner;
  const res = await runner.exec(status.executablePath, bangArgs, { timeoutMs: 5_000 });
  if (res.exitCode !== 0 && res.error) {
    return {
      ok: false,
      action,
      configPath,
      message: `Rainmeter command failed: ${res.stderr.trim() || res.error}`,
    };
  }

  return {
    ok: true,
    action,
    configPath,
    message: `Executed Rainmeter ${bangArgs[0]} for "${configPath}".`,
  };
}

export async function launchRainmeter(deps: RainmeterDeps = {}): Promise<RainmeterActionResult> {
  const status = await detectRainmeter(deps);
  if (!status.installed || !status.executablePath) {
    return { ok: false, action: 'launch', message: 'Rainmeter executable was not found.' };
  }
  if (deps.launchFn) {
    await deps.launchFn(status.executablePath);
    return { ok: true, action: 'launch', message: `Launched ${status.executablePath}` };
  }
  const runner = deps.runner ?? defaultCommandRunner;
  const res = await runner.exec(status.executablePath, [], { timeoutMs: 4_000 });
  if (res.exitCode !== 0 && res.error) {
    return { ok: false, action: 'launch', message: `Failed to launch Rainmeter: ${res.error}` };
  }
  return { ok: true, action: 'launch', message: 'Launched Rainmeter desktop widget engine.' };
}
