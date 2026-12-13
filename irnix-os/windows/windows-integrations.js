const { app, dialog, shell } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const execFileAsync = promisify(execFile);

function findFile(candidates) {
  return candidates.find(candidate => candidate && fs.existsSync(candidate)) || null;
}
function windhawkCli() {
  const pf = process.env.ProgramFiles || "C:\\Program Files";
  const pf86 = process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";
  return findFile([
    path.join(pf, "Windhawk", "windhawk-cli.exe"),
    path.join(pf86, "Windhawk", "windhawk-cli.exe"),
    path.join(process.env.LOCALAPPDATA || "", "Programs", "Windhawk", "windhawk-cli.exe")
  ]);
}
function rainmeterExe() {
  const pf = process.env.ProgramFiles || "C:\\Program Files";
  const pf86 = process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";
  return findFile([
    path.join(pf, "Rainmeter", "Rainmeter.exe"),
    path.join(pf86, "Rainmeter", "Rainmeter.exe"),
    path.join(process.env.LOCALAPPDATA || "", "Rainmeter", "Rainmeter.exe")
  ]);
}
async function run(exe, args, timeout = 30000) {
  return execFileAsync(exe, args, { windowsHide: true, timeout, maxBuffer: 4 * 1024 * 1024 });
}
function assertModId(id) {
  if (typeof id !== "string" || !/^[A-Za-z0-9_.@-]{1,128}$/.test(id)) throw new Error("Invalid Windhawk mod ID.");
  return id;
}
function rainmeterSkinsRoot() {
  const docs = path.join(process.env.USERPROFILE || "", "Documents", "Rainmeter", "Skins");
  const oneDrive = path.join(process.env.OneDrive || "", "Documents", "Rainmeter", "Skins");
  return findFile([docs, oneDrive]) || docs;
}
function enumerateRainmeterSkins() {
  const root = rainmeterSkinsRoot();
  if (!fs.existsSync(root)) return { installed: Boolean(rainmeterExe()), root, skins: [] };
  const skins = [];
  const walk = (dir, depth) => {
    if (depth > 5 || skins.length >= 500) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full, depth + 1);
      else if (entry.isFile() && entry.name.toLowerCase().endsWith(".ini")) {
        const relative = path.relative(root, full);
        const config = path.dirname(relative).split(path.sep).join("\\");
        if (config && !config.startsWith("..")) skins.push({ config, file: entry.name });
      }
    }
  };
  walk(root, 0);
  return { installed: Boolean(rainmeterExe()), root, skins };
}

function registerWindowsIntegrationIpc(ipcMain, assertTrustedSender, getWindow) {
  ipcMain.handle("irnix-os:windhawk-list", async event => {
    assertTrustedSender(event);
    if (process.platform !== "win32") return { installed: false, mods: [], reason: "Windows only." };
    const cli = windhawkCli();
    if (!cli) return { installed: false, mods: [], reason: "Windhawk 2.x CLI was not found. Install/update Windhawk to a version that includes windhawk-cli.exe." };
    const { stdout } = await run(cli, ["--json", "mod", "list"]);
    let mods;
    try { mods = JSON.parse(stdout); } catch { throw new Error("Windhawk CLI returned an unrecognized mod list."); }
    return { installed: true, mods: Array.isArray(mods) ? mods : (mods.mods || []), cli };
  });
  ipcMain.handle("irnix-os:windhawk-action", async (event, action, rawId) => {
    assertTrustedSender(event);
    const allowed = new Set(["enable", "disable", "remove", "update"]);
    if (!allowed.has(action)) throw new Error("Unsupported Windhawk action.");
    const id = assertModId(rawId);
    const cli = windhawkCli();
    if (!cli) throw new Error("Windhawk CLI was not found.");
    const args = action === "remove" ? ["--yes", "mod", action, id] : ["mod", action, id];
    const { stdout, stderr } = await run(cli, args, action === "update" ? 120000 : 45000);
    return { ok: true, output: (stdout + "\n" + stderr).trim() };
  });
  ipcMain.handle("irnix-os:windhawk-install", async (event, rawId) => {
    assertTrustedSender(event);
    const id = assertModId(rawId);
    const cli = windhawkCli();
    if (!cli) throw new Error("Windhawk CLI was not found.");
    const { stdout, stderr } = await run(cli, ["mod", "install", id, "--disabled"], 180000);
    return { ok: true, output: (stdout + "\n" + stderr).trim() };
  });
  ipcMain.handle("irnix-os:rainmeter-list", event => {
    assertTrustedSender(event);
    if (process.platform !== "win32") return { installed: false, skins: [], reason: "Windows only." };
    return enumerateRainmeterSkins();
  });
  ipcMain.handle("irnix-os:rainmeter-action", async (event, action, config, file) => {
    assertTrustedSender(event);
    if (!["activate", "deactivate"].includes(action)) throw new Error("Unsupported Rainmeter action.");
    if (typeof config !== "string" || config.length > 240 || config.includes("..") || /[<>:"|?*]/.test(config)) throw new Error("Invalid Rainmeter config.");
    const found = enumerateRainmeterSkins().skins.find(s => s.config === config && (!file || s.file === file));
    if (!found) throw new Error("That skin is not present in the local Rainmeter Skins folder.");
    const exe = rainmeterExe();
    if (!exe) throw new Error("Rainmeter was not found.");
    const bang = action === "activate"
      ? '!ActivateConfig "' + found.config + '" "' + found.file + '"'
      : '!DeactivateConfig "' + found.config + '"';
    await run(exe, [bang], 15000);
    return { ok: true };
  });
  ipcMain.handle("irnix-os:rainmeter-install", async event => {
    assertTrustedSender(event);
    const result = await dialog.showOpenDialog(getWindow(), {
      title: "Choose a Rainmeter skin package",
      properties: ["openFile"],
      filters: [{ name: "Rainmeter skin packages", extensions: ["rmskin"] }]
    });
    if (result.canceled || !result.filePaths[0]) return { canceled: true };
    const error = await shell.openPath(result.filePaths[0]);
    if (error) throw new Error(error);
    return { ok: true, message: "Rainmeter Skin Installer opened. Review the package and approve installation there." };
  });
  ipcMain.handle("irnix-os:create-restore-point", async event => {
    assertTrustedSender(event);
    if (process.platform !== "win32") throw new Error("Windows restore points are available only on Windows.");
    const script = "Checkpoint-Computer -Description 'IRNIX OS pre-change checkpoint' -RestorePointType 'MODIFY_SETTINGS'; 'Restore point request completed.'";
    const { stdout } = await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], 60000);
    return { ok: true, output: stdout.trim() };
  });
  ipcMain.handle("irnix-os:open-system-restore", event => {
    assertTrustedSender(event);
    if (process.platform !== "win32") throw new Error("Windows only.");
    const child = execFile("rstrui.exe", [], { windowsHide: false, detached: true, stdio: "ignore" });
    child.unref();
    return { ok: true };
  });
  ipcMain.handle("irnix-os:apply-windows-theme", async (event, theme) => {
    assertTrustedSender(event);
    if (process.platform !== "win32") throw new Error("Windows only.");
    if (!["dark", "light"].includes(theme)) throw new Error("Choose either dark or light theme.");
    const backup = path.join(app.getPath("userData"), "windows-personalize-backup.reg");
    const key = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize";
    if (!fs.existsSync(backup)) await run("reg.exe", ["export", key, backup, "/y"], 15000);
    const value = theme === "dark" ? "0" : "1";
    const script = "$p='HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize'; New-Item -Path $p -Force | Out-Null; New-ItemProperty -Path $p -Name AppsUseLightTheme -PropertyType DWord -Force -Value " + value + "; New-ItemProperty -Path $p -Name SystemUsesLightTheme -PropertyType DWord -Force -Value " + value + ";";
    await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], 15000);
    return { ok: true, theme, backupCreated: true, message: "Windows app and system theme values updated. Some apps may need to restart." };
  });
  ipcMain.handle("irnix-os:restore-windows-theme", async event => {
    assertTrustedSender(event);
    if (process.platform !== "win32") throw new Error("Windows only.");
    const backup = path.join(app.getPath("userData"), "windows-personalize-backup.reg");
    if (!fs.existsSync(backup)) throw new Error("No IRNIX Windows theme backup is available.");
    await run("reg.exe", ["import", backup], 15000);
    return { ok: true, message: "Previous Windows personalization registry values restored." };
  });
  ipcMain.handle("irnix-os:backup-targets", async event => {
    assertTrustedSender(event);
    if (process.platform !== "win32") return [];
    const script = "$systemDrive=$env:SystemDrive.TrimEnd(':'); $systemDisk=(Get-Partition -DriveLetter $systemDrive | Select-Object -First 1).DiskNumber; $items=@(Get-Volume | Where-Object { $_.DriveLetter -and $_.FileSystem -eq 'NTFS' } | ForEach-Object { $p=Get-Partition -DriveLetter $_.DriveLetter -ErrorAction SilentlyContinue | Select-Object -First 1; if ($p) { [pscustomobject]@{drive=[string]$_.DriveLetter; label=[string]$_.FileSystemLabel; diskNumber=[int]$p.DiskNumber; freeGb=[math]::Round($_.SizeRemaining/1GB,1); totalGb=[math]::Round($_.Size/1GB,1); isSystemDisk=($p.DiskNumber -eq $systemDisk)} } }); $items | ConvertTo-Json -Compress";
    const { stdout } = await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], 20000);
    const parsed = JSON.parse(stdout.trim() || "[]");
    return (Array.isArray(parsed) ? parsed : [parsed]).filter(x => x && /^[D-Z]$/.test(x.drive) && !x.isSystemDisk);
  });
  ipcMain.handle("irnix-os:full-image-backup", async (event, drive) => {
    assertTrustedSender(event);
    if (process.platform !== "win32") throw new Error("Windows only.");
    if (typeof drive !== "string" || !/^[D-Z]$/.test(drive)) throw new Error("Choose a valid non-system drive letter.");
    const script = "$d='" + drive + "'; $systemDrive=$env:SystemDrive.TrimEnd(':'); $systemDisk=(Get-Partition -DriveLetter $systemDrive).DiskNumber; $v=Get-Volume -DriveLetter $d -ErrorAction Stop; $p=Get-Partition -DriveLetter $d -ErrorAction Stop | Select-Object -First 1; if ($p.DiskNumber -eq $systemDisk) { throw 'Backup target must be on a different physical disk from Windows.' }; if ($v.FileSystem -ne 'NTFS') { throw 'Backup target must be formatted as NTFS.' }; $principal=New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent()); if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { throw 'Run IRNIX OS as Administrator to create a full system image.' }; $include='-include:' + $env:SystemDrive; & wbadmin.exe start backup ('-backupTarget:' + $d + ':') $include '-allCritical' '-quiet'; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }";
    const { stdout, stderr } = await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], 6 * 60 * 60 * 1000);
    return { ok: true, output: (stdout + "\n" + stderr).trim(), target: drive + ":" };
  });
  ipcMain.handle("irnix-os:open-recovery-settings", event => {
    assertTrustedSender(event);
    if (process.platform !== "win32") throw new Error("Windows only.");
    const child = execFile("explorer.exe", ["ms-settings:recovery"], { windowsHide: false, detached: true, stdio: "ignore" });
    child.unref();
    return { ok: true };
  });
  ipcMain.handle("irnix-os:open-personalization", (event, page) => {
    assertTrustedSender(event);
    const targets = { personalization: "ms-settings:personalization", colors: "ms-settings:colors", background: "ms-settings:personalization-background" };
    if (!Object.hasOwn(targets, page)) throw new Error("Unsupported Windows Settings page.");
    const child = execFile("explorer.exe", [targets[page]], { windowsHide: false, detached: true, stdio: "ignore" });
    child.unref();
    return { ok: true };
  });
}
module.exports = { registerWindowsIntegrationIpc };