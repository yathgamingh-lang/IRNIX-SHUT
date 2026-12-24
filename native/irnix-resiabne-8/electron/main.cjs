const { app, BrowserWindow, ipcMain, safeStorage, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

const API_ORIGIN = process.env.IRNIX_BACKEND_ORIGIN || 'https://ais-pre-ruiwdlizytd5ldhsvoauog-963949437283.asia-east1.run.app';
let win;
const secureFile = () => path.join(app.getPath('userData'), 'irnix-secure.bin');

function readSecure() {
  try {
    if (!safeStorage.isEncryptionAvailable()) return {};
    const raw = fs.readFileSync(secureFile());
    return JSON.parse(safeStorage.decryptString(raw));
  } catch { return {}; }
}
function writeSecure(value) {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows secure storage is unavailable on this device.');
  fs.writeFileSync(secureFile(), safeStorage.encryptString(JSON.stringify(value)));
}

function createWindow() {
  win = new BrowserWindow({
    width: 1360, height: 900, minWidth: 900, minHeight: 650,
    backgroundColor: '#000000',
    title: 'IRNIX RESIABNE 8',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  win.loadFile(path.join(__dirname, '..', 'app', 'index.html'));
}
app.whenReady().then(createWindow);
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });

ipcMain.handle('irnix:request', async (_event, input) => {
  const allowed = new Set(['/api/v8/session-code/verify', '/api/v8/agent', '/api/health']);
  if (!input || !allowed.has(input.path) || !['GET', 'POST'].includes(input.method || 'POST')) {
    throw new Error('Blocked API request.');
  }
  const response = await fetch(API_ORIGIN + input.path, {
    method: input.method || 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: input.method === 'GET' ? undefined : JSON.stringify(input.data || {}),
    signal: AbortSignal.timeout(60000)
  });
  const data = await response.json().catch(() => ({}));
  return { status: response.status, ok: response.ok, data };
});
ipcMain.handle('irnix:secure-get', () => readSecure());
ipcMain.handle('irnix:secure-set', (_event, value) => { writeSecure(value); return true; });
ipcMain.handle('irnix:open-external', (_event, url) => {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:') throw new Error('Only HTTPS links are allowed.');
  return shell.openExternal(url);
});