import { app, BrowserWindow, desktopCapturer, globalShortcut, ipcMain, Menu, safeStorage, Tray, type IpcMainInvokeEvent } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { closeDesktopDb, getDesktopDb } from './database.js';
import * as winCtrl from './windowsControl.js';

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let emergencyStop = false;

const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
}

const ALLOWED_PROVIDERS = new Set(['gemini', 'ollama', 'custom', 'openai', 'anthropic']);
const ALLOWED_KV_KEYS = new Set(['backendUrl', 'settings', 'lastTab', 'activeWorkspace']);

function getSecretsPath() {
  return path.join(app.getPath('userData'), 'irnix-secrets.json');
}

function validateIpcSender(event: IpcMainInvokeEvent): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    throw new Error('Rejected IPC call: main window unavailable.');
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
    throw new Error('Rejected IPC call outside packaged app file.');
  }
}

function registerSafeHandle<Args extends unknown[], R>(
  channel: string,
  handler: (event: IpcMainInvokeEvent, ...args: Args) => R | Promise<R>
) {
  ipcMain.handle(channel, (event, ...args) => {
    validateIpcSender(event);
    return handler(event, ...(args as Args));
  });
}

function readEncryptedVault(): Record<string, string> {
  const file = getSecretsPath();
  if (!fs.existsSync(file)) return Object.create(null);
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf-8')) as Record<string, unknown>;
    const clean: Record<string, string> = Object.create(null);
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'string' && k !== '__proto__' && k !== 'constructor' && k !== 'prototype') {
        clean[k] = v;
      }
    }
    return clean;
  } catch {
    return Object.create(null);
  }
}

function createWindow() {
  const iconPng = path.join(__dirname, '../assets/icon.png');
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 880,
    minWidth: 1024,
    minHeight: 700,
    backgroundColor: '#080909',
    title: 'IRNIX CAPITAL',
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
    if (!devUrl && targetUrl.startsWith(pathToFileURL(path.join(__dirname, '../dist/index.html')).href)) return;
    e.preventDefault();
  });

  if (process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
});

app.whenReady().then(() => {
  getDesktopDb();
  createWindow();

  globalShortcut.register('CommandOrControl+Space', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
    mainWindow.webContents.send('irnix:hotkey-activate');
  });

  registerSafeHandle('runtime:getInfo', () => ({
    appName: 'IRNIX CAPITAL',
    version: app.getVersion(),
    platform: process.platform,
    arch: process.arch,
    isPackaged: app.isPackaged,
    userDataDir: app.getPath('userData'),
  }));

  registerSafeHandle('windows:getTelemetry', () => winCtrl.getSystemTelemetry());

  registerSafeHandle('windows:openApp', (_e, appKey: unknown) => {
    if (emergencyStop) return { ok: false, risk: 'LOW' as const, message: 'Emergency Stop is active.' };
    if (typeof appKey !== 'string' || !appKey.trim()) {
      return { ok: false, risk: 'LOW' as const, message: 'Invalid application key.' };
    }
    return winCtrl.openAllowlistedApp(appKey);
  });

  registerSafeHandle('windows:closeApp', (_e, appKey: unknown, confirmed: unknown) => {
    if (emergencyStop) return { ok: false, risk: 'MEDIUM' as const, message: 'Emergency Stop is active.' };
    if (typeof appKey !== 'string' || typeof confirmed !== 'boolean') {
      return { ok: false, risk: 'MEDIUM' as const, message: 'Invalid close application request.' };
    }
    return winCtrl.closeAllowlistedApp(appKey, confirmed);
  });

  registerSafeHandle('windows:openUrl', (_e, url: unknown) => {
    if (emergencyStop) return { ok: false, risk: 'LOW' as const, message: 'Emergency Stop is active.' };
    if (typeof url !== 'string' || !url.trim()) {
      return { ok: false, risk: 'LOW' as const, message: 'Invalid URL.' };
    }
    return winCtrl.openSafeUrl(url);
  });

  registerSafeHandle('windows:createFolder', (_e, name: unknown, baseDir: unknown) => {
    if (emergencyStop) return { ok: false, risk: 'LOW' as const, message: 'Emergency Stop is active.' };
    if (typeof name !== 'string' || (baseDir !== 'Desktop' && baseDir !== 'Documents')) {
      return { ok: false, risk: 'LOW' as const, message: 'Invalid folder parameters.' };
    }
    return winCtrl.createUserFolder(name, baseDir);
  });

  registerSafeHandle('windows:searchDir', (_e, dir: unknown, query: unknown) => {
    if ((dir !== 'Downloads' && dir !== 'Documents' && dir !== 'Desktop') || typeof query !== 'string') {
      return { ok: false, risk: 'LOW' as const, message: 'Invalid directory search parameters.' };
    }
    return winCtrl.searchLocalDirectory(dir, query);
  });

  registerSafeHandle('windows:organizeDesktop', (_e, confirmed: unknown) => {
    if (emergencyStop) return { ok: false, risk: 'MEDIUM' as const, message: 'Emergency Stop is active.' };
    return winCtrl.organizeDesktop(confirmed === true);
  });

  registerSafeHandle('windows:adjustVolume', (_e, direction: unknown, confirmed: unknown) => {
    if (emergencyStop) return { ok: false, risk: 'MEDIUM' as const, message: 'Emergency Stop is active.' };
    if ((direction !== 'up' && direction !== 'down' && direction !== 'mute') || typeof confirmed !== 'boolean') {
      return { ok: false, risk: 'MEDIUM' as const, message: 'Invalid volume command.' };
    }
    return winCtrl.adjustVolume(direction, confirmed);
  });

  registerSafeHandle('windows:lockPc', (_e, confirmed: unknown) => {
    if (emergencyStop) return { ok: false, risk: 'MEDIUM' as const, message: 'Emergency Stop is active.' };
    return winCtrl.lockWorkstation(confirmed === true);
  });

  registerSafeHandle('windows:powerAction', (_e, mode: unknown, confirmed: unknown) => {
    if (emergencyStop) return { ok: false, risk: 'HIGH' as const, message: 'Emergency Stop is active.' };
    if ((mode !== 'shutdown' && mode !== 'restart') || typeof confirmed !== 'boolean') {
      return { ok: false, risk: 'HIGH' as const, message: 'Invalid power action.' };
    }
    return winCtrl.powerAction(mode, confirmed);
  });

  registerSafeHandle('windows:captureScreen', async (_e, confirmed: unknown) => {
    if (confirmed !== true || emergencyStop) {
      return { ok: false, message: 'Visible screen capture requires explicit user approval.' };
    }
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 1280, height: 720 } });
    if (sources.length === 0) return { ok: false, message: 'No screen source available.' };
    return { ok: true, dataUrl: sources[0].thumbnail.toDataURL(), name: sources[0].name };
  });

  registerSafeHandle('windows:setStartupOnBoot', (_e, enabled: unknown) => {
    const openAtLogin = Boolean(enabled);
    if (process.platform === 'win32' || process.platform === 'darwin') {
      app.setLoginItemSettings({ openAtLogin });
    }
    return { ok: true, openAtLogin };
  });

  registerSafeHandle('security:setEmergencyStop', (_e, active: unknown) => {
    emergencyStop = Boolean(active);
    return { emergencyStop };
  });

  registerSafeHandle('secrets:saveProviderKey', (_e, provider: unknown, rawKey: unknown) => {
    if (typeof provider !== 'string' || !ALLOWED_PROVIDERS.has(provider) || typeof rawKey !== 'string' || !rawKey.trim()) {
      return { ok: false, message: 'Invalid provider or empty API key.' };
    }
    if (!safeStorage.isEncryptionAvailable()) {
      return { ok: false, message: 'Windows DPAPI encryption unavailable.' };
    }
    const encrypted = safeStorage.encryptString(rawKey.trim()).toString('base64');
    const current = readEncryptedVault();
    current[provider] = encrypted;
    fs.writeFileSync(getSecretsPath(), JSON.stringify(current, null, 2), { encoding: 'utf-8', mode: 0o600 });
    return { ok: true };
  });

  registerSafeHandle('secrets:hasProviderKey', (_e, provider: unknown) => {
    if (typeof provider !== 'string' || !ALLOWED_PROVIDERS.has(provider)) return false;
    const current = readEncryptedVault();
    return Object.prototype.hasOwnProperty.call(current, provider) && Boolean(current[provider]);
  });

  registerSafeHandle('secrets:savePluginSecret', (_e, pluginId: unknown, secretKey: unknown, rawValue: unknown) => {
    if (
      typeof pluginId !== 'string' ||
      !/^[a-zA-Z0-9_-]+$/.test(pluginId) ||
      typeof secretKey !== 'string' ||
      !/^[a-zA-Z0-9_-]+$/.test(secretKey) ||
      typeof rawValue !== 'string'
    ) {
      return { ok: false, message: 'Invalid plugin secret parameters.' };
    }
    const vaultKey = `plugin:${pluginId}:${secretKey}`;
    const current = readEncryptedVault();
    if (!rawValue.trim()) {
      delete current[vaultKey];
      fs.writeFileSync(getSecretsPath(), JSON.stringify(current, null, 2), { encoding: 'utf-8', mode: 0o600 });
      return { ok: true };
    }
    if (!safeStorage.isEncryptionAvailable()) {
      return { ok: false, message: 'Windows DPAPI encryption unavailable.' };
    }
    current[vaultKey] = safeStorage.encryptString(rawValue.trim()).toString('base64');
    fs.writeFileSync(getSecretsPath(), JSON.stringify(current, null, 2), { encoding: 'utf-8', mode: 0o600 });
    return { ok: true };
  });

  registerSafeHandle('secrets:hasPluginSecret', (_e, pluginId: unknown, secretKey: unknown) => {
    if (typeof pluginId !== 'string' || typeof secretKey !== 'string') return false;
    const vaultKey = `plugin:${pluginId}:${secretKey}`;
    const current = readEncryptedVault();
    return Object.prototype.hasOwnProperty.call(current, vaultKey) && Boolean(current[vaultKey]);
  });

  registerSafeHandle('kv:get', (_e, key: unknown) => {
    if (typeof key !== 'string' || !ALLOWED_KV_KEYS.has(key)) return null;
    const activeDb = getDesktopDb();
    const row = activeDb.prepare('SELECT value FROM kv_settings WHERE key = ?').get(key) as { value: string } | undefined;
    return row?.value ?? null;
  });

  registerSafeHandle('kv:set', (_e, key: unknown, value: unknown) => {
    if (typeof key !== 'string' || !ALLOWED_KV_KEYS.has(key)) {
      return { ok: false };
    }
    const activeDb = getDesktopDb();
    if (value === null || value === undefined) {
      activeDb.prepare('DELETE FROM kv_settings WHERE key = ?').run(key);
      return { ok: true };
    }
    activeDb.prepare('INSERT OR REPLACE INTO kv_settings (key, value) VALUES (?, ?)').run(key, String(value));
    return { ok: true };
  });

  try {
    const iconPath = path.join(__dirname, '../assets/icon.png');
    if (fs.existsSync(iconPath)) {
      tray = new Tray(iconPath);
      tray.setToolTip('IRNIX CAPITAL');
      tray.setContextMenu(
        Menu.buildFromTemplate([
          { label: 'Show IRNIX CAPITAL', click: () => mainWindow?.show() },
          { label: 'Quit', click: () => app.quit() },
        ])
      );
    }
  } catch {
    // Tray icon optional in headless build environments
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  closeDesktopDb();
});
