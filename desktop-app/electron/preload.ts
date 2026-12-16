import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('irnixDesktop', {
  getRuntimeInfo: () => ipcRenderer.invoke('runtime:getInfo'),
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
  setStartupOnBoot: (enabled: boolean) => ipcRenderer.invoke('windows:setStartupOnBoot', enabled),
  setEmergencyStop: (active: boolean) => ipcRenderer.invoke('security:setEmergencyStop', active),
  saveProviderKey: (provider: string, rawKey: string) => ipcRenderer.invoke('secrets:saveProviderKey', provider, rawKey),
  hasProviderKey: (provider: string) => ipcRenderer.invoke('secrets:hasProviderKey', provider),
  savePluginSecret: (pluginId: string, secretKey: string, rawValue: string) =>
    ipcRenderer.invoke('secrets:savePluginSecret', pluginId, secretKey, rawValue),
  hasPluginSecret: (pluginId: string, secretKey: string) =>
    ipcRenderer.invoke('secrets:hasPluginSecret', pluginId, secretKey),
  kvGet: (key: string) => ipcRenderer.invoke('kv:get', key),
  kvSet: (key: string, value: string | null) => ipcRenderer.invoke('kv:set', key, value),
  onHotkeyActivate: (cb: () => void) => {
    const handler = () => cb();
    ipcRenderer.on('irnix:hotkey-activate', handler);
    return () => {
      ipcRenderer.removeListener('irnix:hotkey-activate', handler);
    };
  },
});
