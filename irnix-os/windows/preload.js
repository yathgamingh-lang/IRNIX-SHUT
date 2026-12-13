const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("irnixOS", Object.freeze({
  getSystemInfo: () => ipcRenderer.invoke("irnix-os:system-info"),
  exportHardwareReport: () => ipcRenderer.invoke("irnix-os:export-hardware-report"),
  getSettings: () => ipcRenderer.invoke("irnix-os:get-settings"),
  saveSettings: settings => ipcRenderer.invoke("irnix-os:save-settings", settings),
  backupSettings: () => ipcRenderer.invoke("irnix-os:backup-settings"),
  restoreSettings: () => ipcRenderer.invoke("irnix-os:restore-settings"),
  launchIntegration: key => ipcRenderer.invoke("irnix-os:launch-integration", key),
  getWindhawkMods: () => ipcRenderer.invoke("irnix-os:windhawk-list"),
  windhawkAction: (action, id) => ipcRenderer.invoke("irnix-os:windhawk-action", action, id),
  installWindhawkMod: id => ipcRenderer.invoke("irnix-os:windhawk-install", id),
  getRainmeterSkins: () => ipcRenderer.invoke("irnix-os:rainmeter-list"),
  rainmeterAction: (action, config, file) => ipcRenderer.invoke("irnix-os:rainmeter-action", action, config, file),
  installRainmeterSkin: () => ipcRenderer.invoke("irnix-os:rainmeter-install"),
  createRestorePoint: () => ipcRenderer.invoke("irnix-os:create-restore-point"),
  openSystemRestore: () => ipcRenderer.invoke("irnix-os:open-system-restore"),
  openPersonalization: page => ipcRenderer.invoke("irnix-os:open-personalization", page),
  applyWindowsTheme: theme => ipcRenderer.invoke("irnix-os:apply-windows-theme", theme),
  restoreWindowsTheme: () => ipcRenderer.invoke("irnix-os:restore-windows-theme"),
  getBackupTargets: () => ipcRenderer.invoke("irnix-os:backup-targets"),
  createFullImageBackup: drive => ipcRenderer.invoke("irnix-os:full-image-backup", drive),
  openRecoverySettings: () => ipcRenderer.invoke("irnix-os:open-recovery-settings")
}));
