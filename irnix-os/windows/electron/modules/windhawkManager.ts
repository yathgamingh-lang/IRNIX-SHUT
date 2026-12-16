import fs from 'node:fs';
import path from 'node:path';
import { defaultCommandRunner, runPowerShellJson } from './commandRunner.js';
import type {
  CommandRunner,
  WindhawkActionResult,
  WindhawkCapability,
  WindhawkMod,
  WindhawkStatus,
} from './types.js';

const MOD_ID_REGEX = /^[a-zA-Z0-9_-]{2,80}$/;

export interface WindhawkDeps {
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  runner?: CommandRunner;
  executableCandidates?: string[];
  dataDirCandidates?: string[];
  launchFn?: (exePath: string) => Promise<void> | void;
  exportBackupFn?: (label: string, files: string[]) => Promise<{ backupId: string } | null>;
}

export const WINDHAWK_CAPABILITIES: WindhawkCapability[] = [
  {
    operation: 'Detect Windhawk installation & binary version',
    supported: true,
    detail: 'Reads standard Windhawk install folders and Windows PE file version metadata.',
  },
  {
    operation: 'Enumerate installed local mods & metadata',
    supported: true,
    detail: 'Scans local Windhawk ModsSource (.wh.cpp) headers and documented Engine\\Mods registry states.',
  },
  {
    operation: 'Enable / disable installed mod (with confirmation)',
    supported: true,
    detail: 'Updates the documented Windhawk Engine\\Mods Disabled flag after explicit user confirmation.',
  },
  {
    operation: 'Uninstall local mod (with confirmation)',
    supported: true,
    detail: 'Removes the validated local mod entry and pre-backs up IRNIX-managed TE settings first.',
  },
  {
    operation: 'Launch Windhawk UI & back up local TE configuration',
    supported: true,
    detail: 'Opens the local Windhawk executable directly and captures SHA-256 verified config backups.',
  },
  {
    operation: 'Download or execute unverified online mod scripts',
    supported: false,
    detail: 'Intentionally unsupported for security; manage online mod installations directly inside Windhawk.',
  },
  {
    operation: 'Modify arbitrary Windows shell DLLs / explorer.exe replacement',
    supported: false,
    detail: 'Intentionally unsupported; IRNIX OS stays a reversible customization layer.',
  },
];

export function isValidWindhawkModId(modId: string): boolean {
  return MOD_ID_REGEX.test(modId);
}

export function parseWindhawkModMetadata(
  modId: string,
  sourceContent: string,
  sourcePath: string,
  enabled: boolean,
  lastModifiedAt: string | null
): WindhawkMod {
  const matchField = (tag: string): string | null => {
    const regex = new RegExp(`^\\s*//\\s*@${tag}\\s+(.+)$`, 'mi');
    const found = sourceContent.match(regex);
    return found?.[1]?.trim() || null;
  };

  return {
    id: modId,
    name: matchField('name') || modId,
    version: matchField('version'),
    author: matchField('author'),
    description: matchField('description'),
    enabled,
    sourcePath,
    lastModifiedAt,
  };
}

function getDefaultExecutableCandidates(env: NodeJS.ProcessEnv): string[] {
  const candidates: string[] = [];
  if (env.ProgramFiles) {
    candidates.push(path.win32.join(env.ProgramFiles, 'Windhawk', 'windhawk.exe'));
  }
  if (env['ProgramFiles(x86)']) {
    candidates.push(path.win32.join(env['ProgramFiles(x86)'], 'Windhawk', 'windhawk.exe'));
  }
  if (env.LOCALAPPDATA) {
    candidates.push(path.win32.join(env.LOCALAPPDATA, 'Programs', 'Windhawk', 'windhawk.exe'));
  }
  candidates.push('C:\\Program Files\\Windhawk\\windhawk.exe');
  return Array.from(new Set(candidates));
}

function getDefaultDataDirCandidates(env: NodeJS.ProcessEnv): string[] {
  const candidates: string[] = [];
  if (env.ProgramData) {
    candidates.push(path.win32.join(env.ProgramData, 'Windhawk'));
  }
  if (env.APPDATA) {
    candidates.push(path.win32.join(env.APPDATA, 'Windhawk'));
  }
  candidates.push('C:\\ProgramData\\Windhawk');
  return Array.from(new Set(candidates));
}

async function readWindowsDisabledMap(
  runner: CommandRunner
): Promise<Map<string, boolean>> {
  const map = new Map<string, boolean>();
  const psScript = [
    '$root = "HKLM:\\SOFTWARE\\Windhawk\\Engine\\Mods"',
    'if (-not (Test-Path -LiteralPath $root)) { "[]" ; exit 0 }',
    '$items = @(Get-ChildItem -LiteralPath $root -ErrorAction SilentlyContinue | ForEach-Object { $p = Get-ItemProperty -LiteralPath $_.PSPath -ErrorAction SilentlyContinue; [PSCustomObject]@{ Id = $_.PSChildName; Disabled = [int]($p.Disabled -as [int]) } })',
    '$items | ConvertTo-Json -Compress',
  ].join('; ');

  const res = await runPowerShellJson<Array<{ Id?: string; Disabled?: number }> | { Id?: string; Disabled?: number }>(
    runner,
    psScript,
    5_000
  );
  if (res.ok && res.data) {
    const arr = Array.isArray(res.data) ? res.data : [res.data];
    for (const item of arr) {
      if (item?.Id) {
        map.set(item.Id, item.Disabled === 1);
      }
    }
  }
  return map;
}

async function readWindowsExeVersion(runner: CommandRunner, exePath: string): Promise<string | null> {
  const escaped = exePath.replace(/'/g, "''");
  const script = `(Get-Item -LiteralPath '${escaped}' -ErrorAction SilentlyContinue).VersionInfo.ProductVersion | ConvertTo-Json -Compress`;
  const res = await runPowerShellJson<string>(runner, script, 4_000);
  return res.ok && typeof res.data === 'string' && res.data.trim() ? res.data.trim() : null;
}

export async function detectWindhawk(deps: WindhawkDeps = {}): Promise<WindhawkStatus> {
  const platform = deps.platform ?? process.platform;
  const env = deps.env ?? process.env;
  const runner = deps.runner ?? defaultCommandRunner;
  const checkedAt = new Date().toISOString();

  const exeCandidates = deps.executableCandidates ?? getDefaultExecutableCandidates(env);
  const dataCandidates = deps.dataDirCandidates ?? getDefaultDataDirCandidates(env);

  const executablePath = exeCandidates.find((p) => fs.existsSync(p)) || null;
  const dataDir = dataCandidates.find((p) => fs.existsSync(p)) || null;
  const modsDir = dataDir && fs.existsSync(path.join(dataDir, 'ModsSource'))
    ? path.join(dataDir, 'ModsSource')
    : dataDir && fs.existsSync(path.join(dataDir, 'mods'))
      ? path.join(dataDir, 'mods')
      : null;

  if (platform !== 'win32' && !executablePath && !dataDir) {
    return {
      checkedAt,
      isWindows: false,
      installed: false,
      version: null,
      executablePath: null,
      dataDir: null,
      modsDir: null,
      mods: [],
      capabilities: WINDHAWK_CAPABILITIES,
      statusMessage: 'Windhawk / IRNIX TE integration requires Windows 10 or Windows 11 with Windhawk installed locally.',
    };
  }

  const installed = Boolean(executablePath || dataDir);
  if (!installed) {
    return {
      checkedAt,
      isWindows: platform === 'win32',
      installed: false,
      version: null,
      executablePath: null,
      dataDir: null,
      modsDir: null,
      mods: [],
      capabilities: WINDHAWK_CAPABILITIES,
      statusMessage: 'Windhawk was not detected in Program Files, LocalAppData, or ProgramData.',
    };
  }

  const disabledMap = platform === 'win32' ? await readWindowsDisabledMap(runner) : new Map<string, boolean>();
  const version =
    platform === 'win32' && executablePath
      ? await readWindowsExeVersion(runner, executablePath)
      : null;

  const mods: WindhawkMod[] = [];
  if (modsDir && fs.existsSync(modsDir)) {
    const entries = fs.readdirSync(modsDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.wh.cpp')) continue;
      const modId = entry.name.replace(/\.wh\.cpp$/i, '');
      if (!isValidWindhawkModId(modId)) continue;
      const fullPath = path.join(modsDir, entry.name);
      try {
        const content = fs.readFileSync(fullPath, 'utf-8');
        const stat = fs.statSync(fullPath);
        const disabledFlagFile = fs.existsSync(path.join(modsDir, `${modId}.disabled`));
        const disabled = disabledMap.has(modId) ? Boolean(disabledMap.get(modId)) : disabledFlagFile;
        mods.push(
          parseWindhawkModMetadata(
            modId,
            content,
            fullPath,
            !disabled,
            stat.mtime.toISOString()
          )
        );
      } catch {
        // Skip unreadable mod entry safely
      }
    }
  }

  return {
    checkedAt,
    isWindows: platform === 'win32',
    installed: true,
    version,
    executablePath,
    dataDir,
    modsDir,
    mods: mods.sort((a, b) => a.name.localeCompare(b.name)),
    capabilities: WINDHAWK_CAPABILITIES,
    statusMessage: `Detected Windhawk${version ? ` v${version}` : ''} with ${mods.length} local mod(s).`,
  };
}

export async function setWindhawkModEnabled(
  modId: string,
  enabled: boolean,
  confirmed: boolean,
  deps: WindhawkDeps = {}
): Promise<WindhawkActionResult> {
  if (!isValidWindhawkModId(modId)) {
    return { ok: false, action: enabled ? 'enable' : 'disable', message: 'Invalid Windhawk mod identifier.' };
  }
  if (!confirmed) {
    return {
      ok: false,
      action: enabled ? 'enable' : 'disable',
      modId,
      requiresConfirmation: true,
      message: `Confirmation required before ${enabled ? 'enabling' : 'disabling'} mod "${modId}".`,
    };
  }

  const status = await detectWindhawk(deps);
  if (!status.installed) {
    return {
      ok: false,
      action: enabled ? 'enable' : 'disable',
      modId,
      message: 'Windhawk is not installed on this device.',
    };
  }

  let backupCreatedId: string | null = null;
  if (deps.exportBackupFn) {
    const configFiles = collectWindhawkBackupPaths(status);
    if (configFiles.length > 0) {
      const b = await deps.exportBackupFn(`Pre-Windhawk ${enabled ? 'enable' : 'disable'} (${modId})`, configFiles);
      backupCreatedId = b?.backupId ?? null;
    }
  }

  const platform = deps.platform ?? process.platform;
  if (platform === 'win32') {
    const runner = deps.runner ?? defaultCommandRunner;
    const disabledVal = enabled ? '0' : '1';
    const regKey = `HKLM\\SOFTWARE\\Windhawk\\Engine\\Mods\\${modId}`;
    const res = await runner.exec(
      'reg.exe',
      ['add', regKey, '/v', 'Disabled', '/t', 'REG_DWORD', '/d', disabledVal, '/f'],
      { timeoutMs: 5_000 }
    );
    if (res.exitCode !== 0) {
      return {
        ok: false,
        action: enabled ? 'enable' : 'disable',
        modId,
        backupCreatedId,
        message: `Windows rejected Windhawk registry update (${res.stderr.trim() || res.error || 'Elevation may be required'}).`,
      };
    }
  } else if (status.modsDir) {
    const markerPath = path.join(status.modsDir, `${modId}.disabled`);
    if (enabled) {
      if (fs.existsSync(markerPath)) fs.unlinkSync(markerPath);
    } else {
      fs.writeFileSync(markerPath, 'disabled-by-irnix-os\n', 'utf-8');
    }
  }

  return {
    ok: true,
    action: enabled ? 'enable' : 'disable',
    modId,
    backupCreatedId,
    message: `Mod "${modId}" marked ${enabled ? 'enabled' : 'disabled'}.`,
  };
}

export async function uninstallWindhawkMod(
  modId: string,
  confirmed: boolean,
  deps: WindhawkDeps = {}
): Promise<WindhawkActionResult> {
  if (!isValidWindhawkModId(modId)) {
    return { ok: false, action: 'uninstall', message: 'Invalid Windhawk mod identifier.' };
  }
  if (!confirmed) {
    return {
      ok: false,
      action: 'uninstall',
      modId,
      requiresConfirmation: true,
      message: `Confirmation required to uninstall Windhawk mod "${modId}".`,
    };
  }

  const status = await detectWindhawk(deps);
  if (!status.installed || !status.modsDir) {
    return {
      ok: false,
      action: 'uninstall',
      modId,
      message: 'Windhawk mods directory was not detected.',
    };
  }

  const modFile = path.resolve(status.modsDir, `${modId}.wh.cpp`);
  const resolvedRoot = path.resolve(status.modsDir);
  if (!modFile.startsWith(resolvedRoot + path.sep) || !fs.existsSync(modFile)) {
    return {
      ok: false,
      action: 'uninstall',
      modId,
      message: `Local mod source "${modId}.wh.cpp" was not found.`,
    };
  }

  let backupCreatedId: string | null = null;
  if (deps.exportBackupFn) {
    const files = [modFile, ...collectWindhawkBackupPaths(status)];
    const b = await deps.exportBackupFn(`Pre-Windhawk uninstall (${modId})`, Array.from(new Set(files)));
    backupCreatedId = b?.backupId ?? null;
  }

  fs.unlinkSync(modFile);
  const disabledMarker = path.join(resolvedRoot, `${modId}.disabled`);
  if (fs.existsSync(disabledMarker)) fs.unlinkSync(disabledMarker);

  if ((deps.platform ?? process.platform) === 'win32') {
    const runner = deps.runner ?? defaultCommandRunner;
    await runner.exec(
      'reg.exe',
      ['delete', `HKLM\\SOFTWARE\\Windhawk\\Engine\\Mods\\${modId}`, '/f'],
      { timeoutMs: 5_000 }
    );
  }

  return {
    ok: true,
    action: 'uninstall',
    modId,
    backupCreatedId,
    message: `Uninstalled Windhawk mod "${modId}" after creating safety backup.`,
  };
}

export async function launchWindhawk(deps: WindhawkDeps = {}): Promise<WindhawkActionResult> {
  const status = await detectWindhawk(deps);
  if (!status.installed || !status.executablePath) {
    return {
      ok: false,
      action: 'launch',
      message: 'Windhawk executable not found on this machine.',
    };
  }
  if (deps.launchFn) {
    await deps.launchFn(status.executablePath);
    return { ok: true, action: 'launch', message: `Launched ${status.executablePath}` };
  }
  const runner = deps.runner ?? defaultCommandRunner;
  const res = await runner.exec(status.executablePath, [], { timeoutMs: 4_000 });
  if (res.error && res.exitCode !== 0) {
    return { ok: false, action: 'launch', message: `Failed to launch Windhawk: ${res.error}` };
  }
  return { ok: true, action: 'launch', message: 'Opened Windhawk desktop application.' };
}

export function collectWindhawkBackupPaths(status: WindhawkStatus): string[] {
  const paths: string[] = [];
  if (status.dataDir && fs.existsSync(status.dataDir)) {
    const iniCandidates = ['windhawk.ini', 'settings.ini'];
    for (const name of iniCandidates) {
      const p = path.join(status.dataDir, name);
      if (fs.existsSync(p)) paths.push(p);
    }
    const engineStorage = path.join(status.dataDir, 'Engine', 'Storage');
    if (fs.existsSync(engineStorage)) {
      for (const item of fs.readdirSync(engineStorage, { withFileTypes: true })) {
        if (item.isFile() && /\.(ini|json)$/i.test(item.name)) {
          paths.push(path.join(engineStorage, item.name));
        }
      }
    }
  }
  return paths;
}
