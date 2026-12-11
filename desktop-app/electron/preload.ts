import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('irnixDesktop', {
  getTelemetry: () => ipcRenderer.invoke('windows:getTelemetry'),
  openApp: (appKey: string) => ipcRenderer.invoke('windows:openApp', appKey),
  closeApp: (appKey: string, confirmed: boolean) => ipcRenderer.invoke('windows:closeApp', appKey, confirmed),
  openUrl: (url: string) => ipcRenderer.invoke('windows:openUrl', url),
  createFolder: (name: string, baseDir: 'Desktop' | 'Documents') => ipcRenderer.invoke('windows:createFolder', name, baseDir),
  searchDir: (dir: 'Downloads' | 'Documents' | 'Desktop', query: string) => ipcRenderer.invoke('windows:searchDir', dir, query),
  organizeDesktop: (confirmed: boolean) => ipcRenderer.invoke('windows:organizeDesktop', confirmed),
  adjustVolume: (direction: 'up' | 'down' | 'mute', confirmed: boolean) => ipcRenderer.invoke('windows:adjustVolume', direction, confirmed),
  lockPc: (confirmed: boolean) => ipcRenderer.invoke('windows:lockPc', confirmed),
  powerAction: (mode: 'shutdown' | 'restart', confirmed: boolean) => ipcRenderer.invoke('windows:powerAction', mode, confirmed),
  captureScreen: (confirmed: boolean) => ipcRenderer.invoke('windows:captureScreen', confirmed),
  setEmergencyStop: (active: boolean) => ipcRenderer.invoke('security:setEmergencyStop', active),
  saveProviderKey: (provider: string, rawKey: string) => ipcRenderer.invoke('secrets:saveProviderKey', provider, rawKey),
  hasProviderKey: (provider: string) => ipcRenderer.invoke('secrets:hasProviderKey', provider),
  onHotkeyActivate: (cb: () => void) => {
    const handler = () => cb();
    ipcRenderer.on('irnix:hotkey-activate', handler);
    return () => {
      ipcRenderer.removeListener('irnix:hotkey-activate', handler);
    };
  },
});
