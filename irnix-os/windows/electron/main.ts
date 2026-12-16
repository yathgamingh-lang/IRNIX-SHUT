import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  safeStorage,
  shell,
  Tray,
  type IpcMainInvokeEvent,
} from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createActivationBridge } from './modules/activationBridge.js';
import { createBackupManager, type BackupSourceItem } from './modules/backupManager.js';
import {
  getLauncherCatalog,
  launchAllowlistedApp,
  launchDiscoveredShortcut,
  openExplorerFolder,
  type ExplorerFolderKey,
} from './modules/desktopLauncher.js';
import {
  analyzeBottlenecks,
  executeTempCleanup,
  scanUserTempPreview,
} from './modules/performanceEngine.js';
import {
  controlRainmeterSkin,
  detectRainmeter,
  launchRainmeter,
} from './modules/rainmeterManager.js';
import { createSettingsStore } from './modules/settingsStore.js';
import {
  collectSystemTelemetry,
  MS_SETTINGS_SHORTCUTS,
  openWindowsSettingsPage,
} from './modules/systemControlCenter.js';
import {
  collectWindhawkBackupPaths,
  detectWindhawk,
  launchWindhawk,
  setWindhawkModEnabled,
  uninstallWindhawkMod,
} from './modules/windhawkManager.js';
import { getCompatibilityReport } from './modules/windowsCompat.js';

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let trayAvailable = false;

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

const EXPLORER_KEYS = new Set<ExplorerFolderKey>([
  'desktop',
  'documents',
  'downloads',
  'pictures',
  'this-pc',
]);

function validateIpcSender(event: IpcMainInvokeEvent): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    throw new Error('Rejected IPC call: IRNIX OS main window is unavailable.');
  }
  const frame = event.senderFrame;
  if (!frame || frame !== mainWindow.webContents.mainFrame) {
    throw new Error('Rejected IPC call from unauthorized frame.');
  }
  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    const allowedOrigin = new URL(devUrl).origin;
    if (new URL(frame.url).origin !== allowedOrigin) {
      throw new Error('Rejected IPC call from unauthorized origin.');
    }
    return;
  }
  const expectedFileUrl = pathToFileURL(path.join(__dirname, '../dist/index.html')).href;
  if (!frame.url.startsWith(expectedFileUrl)) {
    throw new Error('Rejected IPC call outside packaged IRNIX OS bundle.');
  }
}

function registerSafeHandle<Args extends unknown[], R>(
  channel: string,
  handler: (event: IpcMainInvokeEvent, ...args: Args) => R | Promise<R>
): void {
  ipcMain.handle(channel, (event, ...args) => {
    validateIpcSender(event);
    return handler(event, ...(args as Args));
  });
}

function createMainWindow(): void {
  const iconPng = path.join(__dirname, '../assets/icon.png');
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1080,
    minHeight: 720,
    backgroundColor: '#080909',
    title: 'IRNIX OS — Windows Desktop',
    icon: fs.existsSync(iconPng) ? iconPng : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (e, targetUrl) => {
    const devUrl = process.env.VITE_DEV_SERVER_URL;
    if (devUrl && targetUrl.startsWith(new URL(devUrl).origin)) return;
    if (!devUrl && targetUrl.startsWith(pathToFileURL(path.join(__dirname, '../dist/index.html')).href)) {
      return;
    }
    e.preventDefault();
  });

  if (process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }
}

app.on('second-instance', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
});

app.whenReady().then(() => {
  const userDataDir = app.getPath('userData');
  const settingsStore = createSettingsStore(path.join(userDataDir, 'preferences.json'));
  const backupManager = createBackupManager(path.join(userDataDir, 'backups'));

  const activationBridge = createActivationBridge({
    vaultFilePath: path.join(userDataDir, 'activation-vault.json'),
    getBackendUrl: () => settingsStore.load().backendUrl,
    appVersion: app.getVersion(),
    sealAdapter: {
      isAvailable: () => safeStorage.isEncryptionAvailable(),
      encrypt: (plain) => safeStorage.encryptString(plain).toString('base64'),
      decrypt: (cipher) => safeStorage.decryptString(Buffer.from(cipher, 'base64')),
    },
  });

  const collectBackupSources = async (includeCustomization = true): Promise<BackupSourceItem[]> => {
    const sources: BackupSourceItem[] = [
      { sourcePath: settingsStore.filePath, category: 'irnix-preferences' },
    ];
    if (!includeCustomization) return sources;

    const wh = await detectWindhawk().catch(() => null);
    if (wh?.installed) {
      for (const p of collectWindhawkBackupPaths(wh)) {
        sources.push({ sourcePath: p, category: 'windhawk-settings' });
      }
    }
    const rm = await detectRainmeter().catch(() => null);
    if (rm?.settingsFile && fs.existsSync(rm.settingsFile)) {
      sources.push({ sourcePath: rm.settingsFile, category: 'rainmeter-settings' });
    }
    return sources;
  };

  createMainWindow();

  try {
    const iconPath = path.join(__dirname, '../assets/icon.png');
    if (fs.existsSync(iconPath)) {
      tray = new Tray(iconPath);
      trayAvailable = true;
      tray.setToolTip('IRNIX OS (Windows Layer)');
      tray.setContextMenu(
        Menu.buildFromTemplate([
          {
            label: 'Open IRNIX OS Desktop',
            click: () => {
              if (!mainWindow || mainWindow.isDestroyed()) return;
              if (mainWindow.isMinimized()) mainWindow.restore();
              mainWindow.show();
              mainWindow.focus();
            },
          },
          {
            label: 'Return to Normal Windows Desktop',
            click: () => {
              if (mainWindow && !mainWindow.isDestroyed()) {
                mainWindow.minimize();
              }
            },
          },
          { type: 'separator' },
          { label: 'Quit IRNIX OS', click: () => app.quit() },
        ])
      );
      tray.on('double-click', () => {
        if (!mainWindow || mainWindow.isDestroyed()) return;
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
      });
    }
  } catch {
    trayAvailable = false;
  }

  registerSafeHandle('os:runtimeInfo', () => ({
    appName: 'IRNIX OS',
    version: app.getVersion(),
    platform: process.platform,
    arch: process.arch,
    isPackaged: app.isPackaged,
    userDataDir,
    trayAvailable,
  }));

  registerSafeHandle('os:getCompatibility', () => getCompatibilityReport());

  registerSafeHandle('desktop:returnToWindows', () => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      return { ok: false, message: 'Main window unavailable.' };
    }
    if (trayAvailable) {
      mainWindow.hide();
      return {
        ok: true,
        mode: 'tray',
        message: 'IRNIX OS minimized to system tray. Use the tray icon to reopen anytime.',
      };
    }
    mainWindow.minimize();
    return {
      ok: true,
      mode: 'minimize',
      message: 'IRNIX OS minimized cleanly to your Windows taskbar.',
    };
  });

  registerSafeHandle('prefs:get', () => settingsStore.load());

  registerSafeHandle('prefs:update', (_e, patch: unknown) => {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
      throw new Error('Invalid preferences patch payload.');
    }
    const updated = settingsStore.update(patch as Record<string, unknown>);
    if (Object.prototype.hasOwnProperty.call(patch, 'launchAtLogin')) {
      if (process.platform === 'win32' || process.platform === 'darwin') {
        app.setLoginItemSettings({ openAtLogin: updated.launchAtLogin });
      }
    }
    return updated;
  });

  registerSafeHandle('prefs:reset', () => settingsStore.reset());

  registerSafeHandle('prefs:pickWallpaper', async () => {
    if (!mainWindow || mainWindow.isDestroyed()) return { ok: false, canceled: true };
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Select Local Wallpaper Image',
      properties: ['openFile'],
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
    });
    if (result.canceled || result.filePaths.length === 0) {
      return { ok: false, canceled: true };
    }
    const selected = path.resolve(result.filePaths[0]);
    const updated = settingsStore.update({ customWallpaperPath: selected });
    return { ok: true, canceled: false, preferences: updated };
  });

  registerSafeHandle('prefs:loadWallpaperPreview', () => {
    const prefs = settingsStore.load();
    if (!prefs.customWallpaperPath || !fs.existsSync(prefs.customWallpaperPath)) {
      return null;
    }
    try {
      const stat = fs.statSync(prefs.customWallpaperPath);
      if (!stat.isFile() || stat.size > 10 * 1024 * 1024) return null;
      const ext = path.extname(prefs.customWallpaperPath).toLowerCase().replace('.', '');
      const mime = ext === 'jpg' ? 'jpeg' : ext;
      const buf = fs.readFileSync(prefs.customWallpaperPath);
      return `data:image/${mime};base64,${buf.toString('base64')}`;
    } catch {
      return null;
    }
  });

  registerSafeHandle('launcher:catalog', () => getLauncherCatalog());

  registerSafeHandle('launcher:openExplorer', (_e, folderKey: unknown) => {
    if (typeof folderKey !== 'string' || !EXPLORER_KEYS.has(folderKey as ExplorerFolderKey)) {
      return { ok: false, message: 'Invalid File Explorer folder key.' };
    }
    return openExplorerFolder(folderKey as ExplorerFolderKey, {
      openPathFn: (target) => shell.openPath(target),
    });
  });

  registerSafeHandle('launcher:launchApp', (_e, appKey: unknown) => {
    if (typeof appKey !== 'string' || !/^[a-zA-Z0-9_-]{2,40}$/.test(appKey)) {
      return { ok: false, message: 'Invalid application identifier.' };
    }
    return launchAllowlistedApp(appKey);
  });

  registerSafeHandle('launcher:launchShortcut', (_e, shortcutPath: unknown) => {
    if (typeof shortcutPath !== 'string' || !shortcutPath.trim()) {
      return { ok: false, message: 'Invalid shortcut path.' };
    }
    return launchDiscoveredShortcut(shortcutPath, {
      openPathFn: (target) => shell.openPath(target),
    });
  });

  registerSafeHandle('control:telemetry', () => collectSystemTelemetry());

  registerSafeHandle('control:listSettingsShortcuts', () =>
    Object.entries(MS_SETTINGS_SHORTCUTS).map(([key, val]) => ({
      key,
      label: val.label,
      uri: val.uri,
      description: val.description,
    }))
  );

  registerSafeHandle('control:openSettingsShortcut', (_e, shortcutKey: unknown) => {
    if (typeof shortcutKey !== 'string' || !MS_SETTINGS_SHORTCUTS[shortcutKey]) {
      return { ok: false, message: 'Unknown Windows Settings shortcut.' };
    }
    return openWindowsSettingsPage(shortcutKey, {
      openExternal: (uri) => shell.openExternal(uri),
    });
  });

  registerSafeHandle('windhawk:status', () => detectWindhawk());

  registerSafeHandle(
    'windhawk:setModEnabled',
    (_e, modId: unknown, enabled: unknown, confirmed: unknown) => {
      if (typeof modId !== 'string' || typeof enabled !== 'boolean' || typeof confirmed !== 'boolean') {
        return { ok: false, action: 'enable', message: 'Invalid Windhawk toggle parameters.' };
      }
      return setWindhawkModEnabled(modId, enabled, confirmed, {
        exportBackupFn: async (label, files) => {
          const manifest = backupManager.createBackup({
            label,
            kind: 'pre-te-change',
            appVersion: app.getVersion(),
            sources: files.map((sourcePath) => ({ sourcePath, category: 'windhawk-settings' })),
          });
          settingsStore.update({ lastBackupId: manifest.backupId });
          return { backupId: manifest.backupId };
        },
      });
    }
  );

  registerSafeHandle('windhawk:uninstallMod', (_e, modId: unknown, confirmed: unknown) => {
    if (typeof modId !== 'string' || typeof confirmed !== 'boolean') {
      return { ok: false, action: 'uninstall', message: 'Invalid Windhawk uninstall parameters.' };
    }
    return uninstallWindhawkMod(modId, confirmed, {
      exportBackupFn: async (label, files) => {
        const manifest = backupManager.createBackup({
          label,
          kind: 'pre-te-change',
          appVersion: app.getVersion(),
          sources: files.map((sourcePath) => ({ sourcePath, category: 'windhawk-settings' })),
        });
        settingsStore.update({ lastBackupId: manifest.backupId });
        return { backupId: manifest.backupId };
      },
    });
  });

  registerSafeHandle('windhawk:launch', () =>
    launchWindhawk({
      launchFn: async (exePath) => {
        const err = await shell.openPath(exePath);
        if (err) throw new Error(err);
      },
    })
  );

  registerSafeHandle('rainmeter:status', () => detectRainmeter());

  registerSafeHandle(
    'rainmeter:controlSkin',
    (_e, action: unknown, configPath: unknown, iniFile: unknown, confirmed: unknown) => {
      if (
        (action !== 'activate' && action !== 'deactivate' && action !== 'refresh') ||
        typeof configPath !== 'string' ||
        (iniFile !== undefined && iniFile !== null && typeof iniFile !== 'string') ||
        typeof confirmed !== 'boolean'
      ) {
        return { ok: false, action: 'refresh', message: 'Invalid Rainmeter control parameters.' };
      }
      return controlRainmeterSkin(
        action,
        configPath,
        typeof iniFile === 'string' ? iniFile : undefined,
        confirmed
      );
    }
  );

  registerSafeHandle('rainmeter:launch', () =>
    launchRainmeter({
      launchFn: async (exePath) => {
        const err = await shell.openPath(exePath);
        if (err) throw new Error(err);
      },
    })
  );

  registerSafeHandle('perf:analyze', async () => {
    const telemetry = await collectSystemTelemetry();
    const tempPreview = scanUserTempPreview();
    const prefs = settingsStore.load();
    const lastBackupManifest = prefs.lastBackupId
      ? backupManager.getManifest(prefs.lastBackupId)
      : backupManager.listBackups()[0] || null;
    const bottlenecks = analyzeBottlenecks(
      telemetry,
      tempPreview,
      lastBackupManifest?.createdAt ?? null
    );
    return { telemetry, tempPreview, bottlenecks };
  });

  registerSafeHandle('perf:scanTemp', () => scanUserTempPreview());

  registerSafeHandle('perf:cleanupTemp', (_e, paths: unknown, confirmed: unknown) => {
    if (confirmed !== true && confirmed !== false) {
      return { ok: false, requiresConfirmation: true, message: 'Confirmation flag is required.' };
    }
    const cleanPaths =
      Array.isArray(paths) && paths.every((p) => typeof p === 'string') ? (paths as string[]) : null;
    return executeTempCleanup(cleanPaths, confirmed);
  });

  registerSafeHandle('backup:list', () => backupManager.listBackups());

  registerSafeHandle('backup:create', async (_e, label: unknown, includeCustomization: unknown) => {
    const safeLabel =
      typeof label === 'string' && label.trim()
        ? label.trim()
        : 'Manual IRNIX OS Configuration Snapshot';
    const sources = await collectBackupSources(includeCustomization !== false);
    const manifest = backupManager.createBackup({
      label: safeLabel,
      kind: 'manual',
      appVersion: app.getVersion(),
      sources,
    });
    settingsStore.update({ lastBackupId: manifest.backupId });
    return manifest;
  });

  registerSafeHandle('backup:verify', (_e, backupId: unknown) => {
    if (typeof backupId !== 'string') {
      throw new Error('Invalid backupId.');
    }
    return backupManager.verifyBackup(backupId);
  });

  registerSafeHandle('backup:previewRestore', (_e, backupId: unknown) => {
    if (typeof backupId !== 'string') return null;
    return backupManager.previewRestore(backupId);
  });

  registerSafeHandle('backup:restore', (_e, backupId: unknown, confirmed: unknown) => {
    if (typeof backupId !== 'string' || typeof confirmed !== 'boolean') {
      throw new Error('Invalid restore parameters.');
    }
    return backupManager.restoreBackup(backupId, confirmed);
  });

  registerSafeHandle('activation:status', (_e, verifyRemote: unknown) =>
    activationBridge.getStatus(verifyRemote !== false)
  );
  registerSafeHandle('activation:startSession', () => activationBridge.startSession());
  registerSafeHandle('activation:pollSession', () => activationBridge.pollSession());
  registerSafeHandle('activation:revoke', (_e, confirmed: unknown, reason: unknown) =>
    activationBridge.revokeLocalDevice(
      confirmed === true,
      typeof reason === 'string' ? reason : undefined
    )
  );

  registerSafeHandle('os:openExternalUrl', async (_e, rawUrl: unknown) => {
    if (typeof rawUrl !== 'string') return { ok: false, message: 'Invalid URL.' };
    try {
      const parsed = new URL(rawUrl.trim());
      if (parsed.protocol !== 'https:') {
        return { ok: false, message: 'Only HTTPS external URLs may be opened.' };
      }
      await shell.openExternal(parsed.toString());
      return { ok: true };
    } catch {
      return { ok: false, message: 'Malformed external URL.' };
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
