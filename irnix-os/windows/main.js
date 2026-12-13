const { app, BrowserWindow, ipcMain } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { pathToFileURL } = require("node:url");
const execFileAsync = promisify(execFile);

let mainWindow;
const SETTINGS_FILE = () => path.join(app.getPath("userData"), "os-settings.json");
const DEFAULT_SETTINGS = Object.freeze({
  theme: "dark",
  dockEnabled: true,
  animationsEnabled: true,
  workspaceCount: 3,
  wallpaperMode: "irnix-default",
  taskbarMode: "windows-managed"
});
const ALLOWED_SETTINGS = new Set(Object.keys(DEFAULT_SETTINGS));

function assertTrustedSender(event) {
  if (!mainWindow || mainWindow.isDestroyed() || event.sender !== mainWindow.webContents) {
    throw new Error("Untrusted IRNIX OS IPC sender.");
  }
  const frame = event.senderFrame;
  const trustedUrl = pathToFileURL(path.join(__dirname, "index.html")).href;
  if (!frame || frame !== mainWindow.webContents.mainFrame || frame.url !== trustedUrl) {
    throw new Error("IRNIX OS accepts IPC only from its packaged local interface.");
  }
}

function readSettings() {
  try {
    const parsed = JSON.parse(fs.readFileSync(SETTINGS_FILE(), "utf8"));
    return { ...DEFAULT_SETTINGS, ...Object.fromEntries(
      Object.entries(parsed).filter(([key]) => ALLOWED_SETTINGS.has(key))
    ) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function validateSettings(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("Settings must be an object.");
  }
  const current = readSettings();
  for (const [key, value] of Object.entries(input)) {
    if (!ALLOWED_SETTINGS.has(key)) throw new Error("Unsupported setting: " + key);
    if (key === "theme" && !["dark", "light", "system"].includes(value)) throw new Error("Invalid theme.");
    if (["dockEnabled", "animationsEnabled"].includes(key) && typeof value !== "boolean") throw new Error("Invalid boolean setting.");
    if (key === "workspaceCount" && (!Number.isInteger(value) || value < 1 || value > 8)) throw new Error("Workspace count must be 1–8.");
    if (key === "wallpaperMode" && !["irnix-default", "windows-current"].includes(value)) throw new Error("Invalid wallpaper mode.");
    if (key === "taskbarMode" && !["windows-managed", "compact-preference"].includes(value)) throw new Error("Invalid taskbar mode.");
    current[key] = value;
  }
  fs.mkdirSync(path.dirname(SETTINGS_FILE()), { recursive: true });
  fs.writeFileSync(SETTINGS_FILE(), JSON.stringify(current, null, 2), { encoding: "utf8", mode: 0o600 });
  return current;
}

async function collectWindowsFacts() {
  if (process.platform !== "win32") {
    return { supported: false, reason: "IRNIX OS is available only on Windows 10/11 x64." };
  }
  let disk = null;
  let gpu = [];
  let isAdministrator = false;
  try {
    const { stdout } = await execFileAsync("powershell.exe", [
      "-NoProfile", "-NonInteractive", "-Command",
      "$d=Get-CimInstance Win32_LogicalDisk -Filter \"DeviceID='$env:SystemDrive'\" | Select-Object Size,FreeSpace; $d | ConvertTo-Json -Compress"
    ], { windowsHide: true, timeout: 8000, maxBuffer: 1024 * 1024 });
    const value = JSON.parse(stdout.trim() || "null");
    if (value) disk = {
      totalGb: Number((Number(value.Size) / 1073741824).toFixed(1)),
      freeGb: Number((Number(value.FreeSpace) / 1073741824).toFixed(1))
    };
  } catch {}
  try {
    const { stdout } = await execFileAsync("powershell.exe", [
      "-NoProfile", "-NonInteractive", "-Command",
      "Get-CimInstance Win32_VideoController | Select-Object -ExpandProperty Name | ConvertTo-Json -Compress"
    ], { windowsHide: true, timeout: 8000, maxBuffer: 1024 * 1024 });
    const value = JSON.parse(stdout.trim() || "[]");
    gpu = (Array.isArray(value) ? value : [value]).filter(x => typeof x === "string");
  } catch {}
  try {
    const { stdout } = await execFileAsync("powershell.exe", [
      "-NoProfile", "-NonInteractive", "-Command",
      "$p=[Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent(); $p.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator).ToString()"
    ], { windowsHide: true, timeout: 8000 });
    isAdministrator = stdout.trim().toLowerCase() === "true";
  } catch {}
  const release = os.release();
  const build = Number(release.split(".").pop());
  const windowsVersion = build >= 22000 ? "Windows 11" : "Windows 10";
  const ramGb = Number((os.totalmem() / 1073741824).toFixed(1));
  const archSupported = process.arch === "x64";
  const osSupported = build >= 18363;
  return {
    supported: archSupported && osSupported && ramGb >= 4,
    windowsVersion,
    release,
    build,
    architecture: process.arch,
    cpu: os.cpus()[0]?.model || "Unknown CPU",
    cpuCores: os.cpus().length,
    ramGb,
    disk,
    gpu,
    isAdministrator,
    checks: [
      { name: "Windows 10/11", ok: osSupported, detail: windowsVersion + " build " + build },
      { name: "64-bit architecture", ok: archSupported, detail: process.arch },
      { name: "Memory", ok: ramGb >= 4, detail: ramGb + " GB (4 GB minimum target)" },
      { name: "System drive", ok: disk ? disk.freeGb >= 10 : null, detail: disk ? disk.freeGb + " GB free" : "Could not read free space" },
      { name: "Administrator access", ok: isAdministrator, detail: isAdministrator ? "Elevated" : "Not elevated (only needed for selected integrations)" }
    ]
  };
}

function registerIpc() {
  ipcMain.handle("irnix-os:system-info", async event => {
    assertTrustedSender(event);
    const facts = await collectWindowsFacts();
    return {
      ...facts,
      hostname: os.hostname(),
      uptimeHours: Number((os.uptime() / 3600).toFixed(1)),
      usedRamGb: Number(((os.totalmem() - os.freemem()) / 1073741824).toFixed(1))
    };
  });
  ipcMain.handle("irnix-os:get-settings", event => {
    assertTrustedSender(event);
    return readSettings();
  });
  ipcMain.handle("irnix-os:save-settings", (event, settings) => {
    assertTrustedSender(event);
    return validateSettings(settings);
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440, height: 900, minWidth: 980, minHeight: 680,
    backgroundColor: "#090d13", title: "IRNIX OS",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true, nodeIntegration: false, sandbox: true
    }
  });
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  const trustedIndexUrl = pathToFileURL(path.join(__dirname, "index.html")).href;
  mainWindow.webContents.on("will-navigate", (event, target) => {
    if (target !== trustedIndexUrl) event.preventDefault();
  });
  mainWindow.loadFile(path.join(__dirname, "index.html"));
  mainWindow.on("closed", () => { mainWindow = null; });
}

app.whenReady().then(() => {
  registerIpc();
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
