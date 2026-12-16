import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { defaultCommandRunner } from './commandRunner.js';
import type { CommandRunner, LauncherAppItem } from './types.js';

export type ExplorerFolderKey = 'desktop' | 'documents' | 'downloads' | 'pictures' | 'this-pc';

export interface DesktopLauncherDeps {
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  homeDir?: string;
  runner?: CommandRunner;
  openPathFn?: (targetPath: string) => Promise<string>;
}

const STATIC_LAUNCHER_CATALOG: LauncherAppItem[] = [
  {
    id: 'explorer-this-pc',
    name: 'File Explorer (This PC)',
    category: 'Explorer',
    description: 'Open Windows File Explorer drives and devices overview',
    targetType: 'explorer-folder',
    targetKey: 'this-pc',
    pinnedDefault: true,
  },
  {
    id: 'explorer-desktop',
    name: 'Desktop Folder',
    category: 'Explorer',
    description: 'Browse user Desktop files in File Explorer',
    targetType: 'explorer-folder',
    targetKey: 'desktop',
  },
  {
    id: 'explorer-documents',
    name: 'Documents Folder',
    category: 'Explorer',
    description: 'Browse user Documents directory in File Explorer',
    targetType: 'explorer-folder',
    targetKey: 'documents',
    pinnedDefault: true,
  },
  {
    id: 'explorer-downloads',
    name: 'Downloads Folder',
    category: 'Explorer',
    description: 'Browse recent Downloads in File Explorer',
    targetType: 'explorer-folder',
    targetKey: 'downloads',
    pinnedDefault: true,
  },
  {
    id: 'explorer-pictures',
    name: 'Pictures & Wallpapers',
    category: 'Explorer',
    description: 'Browse Pictures directory for custom local wallpapers',
    targetType: 'explorer-folder',
    targetKey: 'pictures',
  },
  {
    id: 'app-terminal',
    name: 'Windows PowerShell',
    category: 'Utilities',
    description: 'Launch interactive Windows PowerShell console',
    targetType: 'allowlisted-app',
    targetKey: 'powershell',
  },
  {
    id: 'app-cmd',
    name: 'Command Prompt',
    category: 'Utilities',
    description: 'Open standard Windows Command Prompt',
    targetType: 'allowlisted-app',
    targetKey: 'cmd',
  },
  {
    id: 'app-taskmgr',
    name: 'Task Manager',
    category: 'System',
    description: 'Open Windows Task Manager process monitor',
    targetType: 'allowlisted-app',
    targetKey: 'taskmgr',
  },
  {
    id: 'app-notepad',
    name: 'Notepad',
    category: 'Utilities',
    description: 'Launch Windows Notepad editor',
    targetType: 'allowlisted-app',
    targetKey: 'notepad',
  },
  {
    id: 'app-calc',
    name: 'Calculator',
    category: 'Utilities',
    description: 'Open Windows Calculator',
    targetType: 'allowlisted-app',
    targetKey: 'calc',
  },
  {
    id: 'app-control',
    name: 'Control Panel',
    category: 'System',
    description: 'Open classic Windows Control Panel',
    targetType: 'allowlisted-app',
    targetKey: 'control',
  },
  {
    id: 'ms-windows-update',
    name: 'Windows Update',
    category: 'System',
    description: 'Inspect Windows Update status and patches',
    targetType: 'ms-settings',
    targetKey: 'windows-update',
    pinnedDefault: true,
  },
  {
    id: 'ms-startup-apps',
    name: 'Startup Apps',
    category: 'System',
    description: 'Manage Windows login startup applications',
    targetType: 'ms-settings',
    targetKey: 'apps-startup',
  },
  {
    id: 'irnix-control-center',
    name: 'OS Control Center',
    category: 'Workspace',
    description: 'Hardware telemetry, processes, storage, and network status',
    targetType: 'irnix-module',
    targetKey: 'control-center',
    pinnedDefault: true,
  },
  {
    id: 'irnix-windhawk',
    name: 'IRNIX TE / Windhawk',
    category: 'Customization',
    description: 'Detect Windhawk installation, inspect mods, and manage settings',
    targetType: 'irnix-module',
    targetKey: 'windhawk',
    pinnedDefault: true,
  },
  {
    id: 'irnix-rainmeter',
    name: 'Rainmeter Studio',
    category: 'Customization',
    description: 'Detect Rainmeter, inspect local skins, and manage overlays',
    targetType: 'irnix-module',
    targetKey: 'rainmeter',
    pinnedDefault: true,
  },
  {
    id: 'irnix-performance',
    name: 'Performance & Temp',
    category: 'System',
    description: 'Inspect telemetry bottlenecks and run safe user Temp cleanup',
    targetType: 'irnix-module',
    targetKey: 'performance',
  },
  {
    id: 'irnix-backup',
    name: 'Backup & Recovery',
    category: 'Workspace',
    description: 'SHA-256 verified IRNIX config snapshots and safe restore',
    targetType: 'irnix-module',
    targetKey: 'backup',
    pinnedDefault: true,
  },
];

const ALLOWLISTED_WIN_EXES: Record<string, { exe: string; args: string[]; label: string }> = {
  powershell: { exe: 'powershell.exe', args: ['-NoExit'], label: 'Windows PowerShell' },
  cmd: { exe: 'cmd.exe', args: [], label: 'Command Prompt' },
  taskmgr: { exe: 'taskmgr.exe', args: [], label: 'Task Manager' },
  notepad: { exe: 'notepad.exe', args: [], label: 'Notepad' },
  calc: { exe: 'calc.exe', args: [], label: 'Calculator' },
  control: { exe: 'control.exe', args: [], label: 'Control Panel' },
};

export function resolveExplorerFolderPath(
  folderKey: ExplorerFolderKey,
  deps: DesktopLauncherDeps = {}
): string | null {
  const env = deps.env ?? process.env;
  const home = deps.homeDir ?? env.USERPROFILE ?? os.homedir();
  switch (folderKey) {
    case 'this-pc':
      return '::{20D04FE0-3AEA-1069-A2D8-08002B30309D}';
    case 'desktop':
      return path.join(home, 'Desktop');
    case 'documents':
      return path.join(home, 'Documents');
    case 'downloads':
      return path.join(home, 'Downloads');
    case 'pictures':
      return path.join(home, 'Pictures');
    default:
      return null;
  }
}

export async function openExplorerFolder(
  folderKey: ExplorerFolderKey,
  deps: DesktopLauncherDeps = {}
): Promise<{ ok: boolean; message: string; path?: string }> {
  const platform = deps.platform ?? process.platform;
  const target = resolveExplorerFolderPath(folderKey, deps);
  if (!target) {
    return { ok: false, message: 'Unsupported File Explorer folder key.' };
  }
  if (platform !== 'win32') {
    return {
      ok: false,
      message: `File Explorer shortcut (${folderKey}) is only available on Windows 10/11.`,
      path: target,
    };
  }
  if (folderKey !== 'this-pc' && deps.openPathFn) {
    const errStr = await deps.openPathFn(target);
    return {
      ok: !errStr,
      message: errStr ? `Explorer error: ${errStr}` : `Opened ${folderKey} in File Explorer.`,
      path: target,
    };
  }
  const runner = deps.runner ?? defaultCommandRunner;
  const res = await runner.exec('explorer.exe', [target], { timeoutMs: 4_000 });
  return {
    ok: res.exitCode === 0 || !res.error,
    message:
      res.exitCode === 0 || !res.error
        ? `Opened ${folderKey} in Windows File Explorer.`
        : `Failed to open File Explorer: ${res.error || res.stderr}`,
    path: target,
  };
}

export function discoverStartMenuShortcuts(
  deps: DesktopLauncherDeps = {},
  maxItems = 40
): LauncherAppItem[] {
  const platform = deps.platform ?? process.platform;
  if (platform !== 'win32') return [];
  const env = deps.env ?? process.env;
  const roots = [
    env.APPDATA ? path.win32.join(env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs') : null,
    env.ProgramData
      ? path.win32.join(env.ProgramData, 'Microsoft', 'Windows', 'Start Menu', 'Programs')
      : null,
  ].filter((p): p is string => Boolean(p && fs.existsSync(p)));

  const items: LauncherAppItem[] = [];
  const seenNames = new Set<string>();

  const walk = (dir: string, depth: number) => {
    if (depth > 2 || items.length >= maxItems) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (items.length >= maxItems) return;
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath, depth + 1);
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.lnk')) {
        const displayName = entry.name.replace(/\.lnk$/i, '');
        if (/uninstall|readme|help|manual/i.test(displayName)) continue;
        if (seenNames.has(displayName.toLowerCase())) continue;
        seenNames.add(displayName.toLowerCase());
        items.push({
          id: `shortcut-${items.length + 1}`,
          name: displayName,
          category: 'Utilities',
          description: 'Windows Start Menu application shortcut',
          targetType: 'discovered-shortcut',
          targetKey: fullPath,
        });
      }
    }
  };

  for (const r of roots) walk(r, 0);
  return items.sort((a, b) => a.name.localeCompare(b.name));
}

export function getLauncherCatalog(deps: DesktopLauncherDeps = {}): LauncherAppItem[] {
  return [...STATIC_LAUNCHER_CATALOG, ...discoverStartMenuShortcuts(deps)];
}

export async function launchAllowlistedApp(
  appKey: string,
  deps: DesktopLauncherDeps = {}
): Promise<{ ok: boolean; message: string }> {
  const spec = ALLOWLISTED_WIN_EXES[appKey];
  if (!spec) {
    return { ok: false, message: `Application "${appKey}" is not on the IRNIX OS safe allowlist.` };
  }
  const platform = deps.platform ?? process.platform;
  if (platform !== 'win32') {
    return { ok: false, message: `${spec.label} requires Windows 10/11.` };
  }
  const runner = deps.runner ?? defaultCommandRunner;
  const res = await runner.exec(spec.exe, spec.args, { timeoutMs: 4_000 });
  if (res.error && res.exitCode !== 0) {
    return { ok: false, message: `Failed to launch ${spec.label}: ${res.error}` };
  }
  return { ok: true, message: `Launched ${spec.label}.` };
}

export async function launchDiscoveredShortcut(
  shortcutPath: string,
  deps: DesktopLauncherDeps = {}
): Promise<{ ok: boolean; message: string }> {
  const platform = deps.platform ?? process.platform;
  if (platform !== 'win32') {
    return { ok: false, message: 'Windows Start Menu shortcuts require Windows 10/11.' };
  }
  const env = deps.env ?? process.env;
  const resolved = path.resolve(shortcutPath);
  if (!resolved.toLowerCase().endsWith('.lnk') || !fs.existsSync(resolved)) {
    return { ok: false, message: 'Start Menu shortcut not found.' };
  }
  const validRoots = [
    env.APPDATA ? path.resolve(env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs') : null,
    env.ProgramData
      ? path.resolve(env.ProgramData, 'Microsoft', 'Windows', 'Start Menu', 'Programs')
      : null,
  ].filter((p): p is string => Boolean(p));

  const insideRoot = validRoots.some((root) => resolved.startsWith(root + path.sep));
  if (!insideRoot) {
    return { ok: false, message: 'Blocked shortcut outside Windows Start Menu directories.' };
  }
  if (deps.openPathFn) {
    const errStr = await deps.openPathFn(resolved);
    return {
      ok: !errStr,
      message: errStr ? `Failed to open shortcut: ${errStr}` : `Launched ${path.basename(resolved, '.lnk')}.`,
    };
  }
  const runner = deps.runner ?? defaultCommandRunner;
  const res = await runner.exec('explorer.exe', [resolved], { timeoutMs: 4_000 });
  return {
    ok: res.exitCode === 0 || !res.error,
    message:
      res.exitCode === 0 || !res.error
        ? `Launched ${path.basename(resolved, '.lnk')}.`
        : `Failed to launch shortcut: ${res.error || res.stderr}`,
  };
}
