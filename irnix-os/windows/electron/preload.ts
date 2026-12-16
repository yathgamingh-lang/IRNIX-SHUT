import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('irnixOs', {
  getRuntimeInfo: () => ipcRenderer.invoke('os:runtimeInfo'),
  getCompatibility: () => ipcRenderer.invoke('os:getCompatibility'),
  returnToWindowsDesktop: () => ipcRenderer.invoke('desktop:returnToWindows'),

  getPreferences: () => ipcRenderer.invoke('prefs:get'),
  updatePreferences: (patch: Record<string, unknown>) => ipcRenderer.invoke('prefs:update', patch),
  resetPreferences: () => ipcRenderer.invoke('prefs:reset'),
  pickCustomWallpaper: () => ipcRenderer.invoke('prefs:pickWallpaper'),
  loadWallpaperPreview: () => ipcRenderer.invoke('prefs:loadWallpaperPreview'),

  getLauncherCatalog: () => ipcRenderer.invoke('launcher:catalog'),
  openExplorerFolder: (folderKey: string) => ipcRenderer.invoke('launcher:openExplorer', folderKey),
  launchAllowlistedApp: (appKey: string) => ipcRenderer.invoke('launcher:launchApp', appKey),
  launchDiscoveredShortcut: (shortcutPath: string) =>
    ipcRenderer.invoke('launcher:launchShortcut', shortcutPath),

  getTelemetry: () => ipcRenderer.invoke('control:telemetry'),
  getSettingsShortcuts: () => ipcRenderer.invoke('control:listSettingsShortcuts'),
  openSettingsShortcut: (shortcutKey: string) =>
    ipcRenderer.invoke('control:openSettingsShortcut', shortcutKey),

  getWindhawkStatus: () => ipcRenderer.invoke('windhawk:status'),
  setWindhawkModEnabled: (modId: string, enabled: boolean, confirmed: boolean) =>
    ipcRenderer.invoke('windhawk:setModEnabled', modId, enabled, confirmed),
  uninstallWindhawkMod: (modId: string, confirmed: boolean) =>
    ipcRenderer.invoke('windhawk:uninstallMod', modId, confirmed),
  launchWindhawk: () => ipcRenderer.invoke('windhawk:launch'),

  getRainmeterStatus: () => ipcRenderer.invoke('rainmeter:status'),
  controlRainmeterSkin: (
    action: 'activate' | 'deactivate' | 'refresh',
    configPath: string,
    iniFile: string | undefined,
    confirmed: boolean
  ) => ipcRenderer.invoke('rainmeter:controlSkin', action, configPath, iniFile, confirmed),
  launchRainmeter: () => ipcRenderer.invoke('rainmeter:launch'),

  analyzePerformance: () => ipcRenderer.invoke('perf:analyze'),
  scanTempPreview: () => ipcRenderer.invoke('perf:scanTemp'),
  executeTempCleanup: (paths: string[] | null, confirmed: boolean) =>
    ipcRenderer.invoke('perf:cleanupTemp', paths, confirmed),

  listBackups: () => ipcRenderer.invoke('backup:list'),
  createBackup: (label: string, includeCustomization?: boolean) =>
    ipcRenderer.invoke('backup:create', label, includeCustomization),
  verifyBackup: (backupId: string) => ipcRenderer.invoke('backup:verify', backupId),
  previewRestore: (backupId: string) => ipcRenderer.invoke('backup:previewRestore', backupId),
  restoreBackup: (backupId: string, confirmed: boolean) =>
    ipcRenderer.invoke('backup:restore', backupId, confirmed),

  getActivationStatus: (verifyRemote?: boolean) =>
    ipcRenderer.invoke('activation:status', verifyRemote),
  startActivationSession: () => ipcRenderer.invoke('activation:startSession'),
  pollActivationSession: () => ipcRenderer.invoke('activation:pollSession'),
  revokeActivation: (confirmed: boolean, reason?: string) =>
    ipcRenderer.invoke('activation:revoke', confirmed, reason),

  openExternalSafeUrl: (url: string) => ipcRenderer.invoke('os:openExternalUrl', url),
});
