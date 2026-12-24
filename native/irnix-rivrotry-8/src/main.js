import { CapacitorHttp } from '@capacitor/core';
import { Browser } from '@capacitor/browser';
import { SecureStoragePlugin } from 'capacitor-secure-storage-plugin';
import './style.css';

const API_ORIGIN = 'https://ais-pre-ruiwdlizytd5ldhsvoauog-963949437283.asia-east1.run.app';
window.irnixNative = {
  platform: 'android',
  request: async (path, data, method = 'POST') => {
    const allowed = ['/api/v8/session-code/verify', '/api/v8/agent', '/api/health'];
    if (!allowed.includes(path)) throw new Error('Blocked API request.');
    const response = await CapacitorHttp.request({
      url: API_ORIGIN + path, method,
      headers: { 'Content-Type': 'application/json' },
      data: method === 'GET' ? undefined : (data || {}),
      connectTimeout: 30000, readTimeout: 60000
    });
    return { status: response.status, ok: response.status >= 200 && response.status < 300, data: response.data || {} };
  },
  secureGet: async () => {
    // Missing one item must not discard the other: first-run users have a
    // verified session before they have entered their V9 API key.
    let session = null;
    let apiKey = '';
    try {
      const stored = await SecureStoragePlugin.get({ key: 'irnix-v8-session' });
      session = JSON.parse(stored.value);
    } catch { /* no session stored yet */ }
    try {
      const stored = await SecureStoragePlugin.get({ key: 'irnix-v9-api-key' });
      apiKey = stored.value || '';
    } catch { /* API key is entered after session verification */ }
    return { session, apiKey };
  },
  secureSet: async (value) => {
    if (!value || (!value.session && !value.apiKey)) {
      await SecureStoragePlugin.remove({ key: 'irnix-v8-session' }).catch(() => {});
      await SecureStoragePlugin.remove({ key: 'irnix-v9-api-key' }).catch(() => {});
      return true;
    }
    if (value.session) await SecureStoragePlugin.set({ key: 'irnix-v8-session', value: JSON.stringify(value.session) });
    if (value.apiKey) await SecureStoragePlugin.set({ key: 'irnix-v9-api-key', value: value.apiKey });
    return true;
  },
  openExternal: (url) => Browser.open({ url })
};
import('./app.js');