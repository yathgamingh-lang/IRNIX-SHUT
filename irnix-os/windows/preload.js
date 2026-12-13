const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("irnixOS", Object.freeze({
  getSystemInfo: () => ipcRenderer.invoke("irnix-os:system-info"),
  getSettings: () => ipcRenderer.invoke("irnix-os:get-settings"),
  saveSettings: settings => ipcRenderer.invoke("irnix-os:save-settings", settings),
  backupSettings: () => ipcRenderer.invoke("irnix-os:backup-settings"),
  restoreSettings: () => ipcRenderer.invoke("irnix-os:restore-settings"),
  launchIntegration: key => ipcRenderer.invoke("irnix-os:launch-integration", key)
}));
