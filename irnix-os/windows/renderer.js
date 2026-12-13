const descriptions = {
  "Usage": ["System usage", "Live read-only information from this Windows PC.", []],
  "Friends": ["Community", "Connect with the IRNIX community and share setups.", ["Community profiles", "Shared setups"]],
  "Projects": ["Your projects", "Keep desktop profiles and customization projects organized.", ["Profiles", "Import / export"]],
  "Workspace": ["Workspace manager", "Configure IRNIX workspace preferences. These preferences do not replace Windows virtual desktops.", ["Workspace count", "Saved workspace preferences"]],
  "Analytics": ["Desktop analytics", "Review current system telemetry.", ["CPU and memory snapshot", "Storage snapshot"]],
  "IRNIX Hub": ["Themes, wallpapers & plugins", "A curated library for IRNIX desktop content.", ["Theme library", "Wallpaper gallery", "Plugin catalog"]],
  "IRNIX Shell": ["Windows desktop experience", "Configure the IRNIX desktop experience. Settings are saved locally; Windows shell changes are not applied by this prototype.", ["Dock preference", "Animations preference", "Workspace count", "Wallpaper preference"]],
  "IRNIX TE": ["IRNIX Tweaks Engine", "Detect and open an existing Windhawk installation. Mod installation, activation, and management are not implemented yet.", ["Windhawk detection and launch", "Mod catalog (planned)", "Safe mode and rollback (planned)"]],
  "IRNIX Rainmeter": ["Desktop skin manager", "Detect and open an existing Rainmeter installation. Skin import, activation, and management are not implemented yet.", ["Rainmeter detection and launch", "Skin import (planned)", "Skin management (planned)"]],
  "Developer": ["Developer tools", "Build, inspect and validate IRNIX extensions.", ["Extension SDK (planned)", "Diagnostics"]],
  "Settings": ["Control Center settings", "Save local IRNIX OS appearance and workspace preferences, with local preferences backup and restore.", []],
  "About Us": ["About IRNIX OS", "IRNIX OS Windows Edition — Genesis development prototype.", ["Version 0.1.0", "Windows 10/11 x64 only"]]
};

const title = document.getElementById("page-title");
const subtitle = document.getElementById("page-subtitle");
const home = document.getElementById("home-content");
const moduleView = document.getElementById("module-content");
const moduleTitle = document.getElementById("module-title");
const moduleDescription = document.getElementById("module-description");
const actions = document.getElementById("module-actions");

function makeCard(name, detail, state = "READY") {
  const card = document.createElement("div");
  card.className = "action-card";
  const heading = document.createElement("b");
  heading.textContent = name;
  const paragraph = document.createElement("p");
  paragraph.textContent = detail;
  const label = document.createElement("span");
  label.textContent = state;
  card.append(heading, paragraph, label);
  return card;
}

function addMetric(name, value, detail) {
  actions.append(makeCard(name, value, detail));
}

async function renderUsage() {
  actions.replaceChildren(makeCard("System telemetry", "Reading Windows hardware information…", "LOADING"));
  try {
    const info = await window.irnixOS.getSystemInfo();
    actions.replaceChildren();
    if (!info.supported && info.reason) {
      addMetric("Platform unavailable", info.reason, "UNSUPPORTED");
      return;
    }
    addMetric("Operating system", info.windowsVersion || "Windows", "BUILD " + (info.build || "UNKNOWN"));
    addMetric("Processor", info.cpu || "Unknown CPU", (info.cpuCores || 0) + " LOGICAL CORES");
    addMetric("Memory", info.usedRamGb + " / " + info.ramGb + " GB", "RAM IN USE / TOTAL");
    addMetric("System drive", info.disk ? info.disk.freeGb + " GB free of " + info.disk.totalGb + " GB" : "Unavailable", "STORAGE");
    addMetric("Graphics", (info.gpu || []).join(", ") || "Not detected", "GPU");
    addMetric("Uptime", info.uptimeHours + " hours", "CURRENT SESSION");
    const reportButton = document.createElement("button");
    reportButton.className = "quick-button";
    reportButton.textContent = "Export hardware compatibility report";
    reportButton.addEventListener("click", async () => {
      reportButton.disabled = true;
      try {
        const result = await window.irnixOS.exportHardwareReport();
        addMetric("Hardware report", result.canceled ? "Export canceled." : "Saved to " + result.filePath, result.canceled ? "CANCELED" : "EXPORTED");
      } catch (e) { addMetric("Hardware report", e.message || String(e), "ERROR"); }
      finally { reportButton.disabled = false; }
    });
    actions.append(reportButton);
    const checks = document.createElement("div");
    checks.className = "action-card";
    const heading = document.createElement("b");
    heading.textContent = "Compatibility preflight";
    checks.append(heading);
    (info.checks || []).forEach(check => {
      const row = document.createElement("p");
      row.textContent = (check.ok === true ? "✓ " : check.ok === false ? "⚠ " : "• ") + check.name + " — " + check.detail;
      checks.append(row);
    });
    actions.append(checks);
  } catch (error) {
    actions.replaceChildren(makeCard("Telemetry unavailable", error.message || String(error), "ERROR"));
  }
}

async function renderIntegrationStatus(key) {
  actions.replaceChildren(makeCard("Integration", "Checking installed components…", "LOADING"));
  try {
    actions.replaceChildren();
    if (key === "windhawk") {
      const result = await window.irnixOS.getWindhawkMods();
      addMetric("Windhawk CLI", result.installed ? "Detected: " + result.cli : (result.reason || "Not installed"), result.installed ? "READY" : "NOT FOUND");
      const installPanel = document.createElement("div");
      installPanel.className = "action-card";
      const installTitle = document.createElement("b");
      installTitle.textContent = "Install a Windhawk catalog mod";
      const idInput = document.createElement("input");
      idInput.type = "text";
      idInput.maxLength = 128;
      idInput.placeholder = "Windhawk mod ID";
      idInput.autocomplete = "off";
      const installButton = document.createElement("button");
      installButton.className = "quick-button";
      installButton.textContent = "Install mod";
      const installStatus = document.createElement("p");
      installStatus.setAttribute("role", "status");
      installButton.addEventListener("click", async () => {
        const id = idInput.value.trim();
        if (!/^[A-Za-z0-9_.@-]{1,128}$/.test(id)) { installStatus.textContent = "Enter a valid mod ID."; return; }
        if (!confirm("Install Windhawk mod '" + id + "'? Review the mod source and publisher before enabling it.")) return;
        installButton.disabled = true;
        installStatus.textContent = "Installing…";
        try { const r = await window.irnixOS.installWindhawkMod(id); installStatus.textContent = r.output || "Install completed."; await renderIntegrationStatus("windhawk"); }
        catch (e) { installStatus.textContent = e.message || String(e); }
        finally { installButton.disabled = false; }
      });
      installPanel.append(installTitle, idInput, installButton, installStatus);
      actions.append(installPanel);
      if (result.installed) {
        const mods = Array.isArray(result.mods) ? result.mods : [];
        if (!mods.length) actions.append(makeCard("Installed mods", "No installed mods were returned by Windhawk.", "EMPTY"));
        mods.forEach(mod => {
          const id = mod.id || mod.modId || mod.mod_id;
          const name = mod.name || id || "Windhawk mod";
          const enabled = mod.enabled === true || mod.isEnabled === true || mod.status === "enabled";
          const card = document.createElement("div");
          card.className = "action-card";
          const heading = document.createElement("b");
          heading.textContent = name + (id ? " • " + id : "");
          const detail = document.createElement("p");
          detail.textContent = "Status: " + (enabled ? "Enabled" : "Disabled") + (mod.version ? " • Version " + mod.version : "");
          card.append(heading, detail);
          if (id) {
            const action = document.createElement("button");
            action.className = "quick-button";
            action.textContent = enabled ? "Disable" : "Enable";
            action.addEventListener("click", async () => {
              action.disabled = true;
              try { await window.irnixOS.windhawkAction(enabled ? "disable" : "enable", id); await renderIntegrationStatus("windhawk"); }
              catch (e) { detail.textContent = e.message || String(e); action.disabled = false; }
            });
            const remove = document.createElement("button");
            remove.className = "quick-button";
            remove.textContent = "Remove";
            remove.addEventListener("click", async () => {
              if (!confirm("Remove Windhawk mod '" + id + "'? This deletes its installed mod data.")) return;
              remove.disabled = true;
              try { await window.irnixOS.windhawkAction("remove", id); await renderIntegrationStatus("windhawk"); }
              catch (e) { detail.textContent = e.message || String(e); remove.disabled = false; }
            });
            card.append(action, remove);
          }
          actions.append(card);
        });
      }
      return;
    }
    const result = await window.irnixOS.getRainmeterSkins();
    addMetric("Rainmeter", result.installed ? "Detected" : "Not installed", result.installed ? "READY" : "NOT FOUND");
    const install = document.createElement("button");
    install.className = "quick-button";
    install.textContent = "Install .rmskin package";
    const status = document.createElement("p");
    status.setAttribute("role", "status");
    install.addEventListener("click", async () => {
      install.disabled = true;
      try { const r = await window.irnixOS.installRainmeterSkin(); status.textContent = r.message || (r.canceled ? "Canceled." : "Installer opened."); }
      catch (e) { status.textContent = e.message || String(e); }
      finally { install.disabled = false; }
    });
    actions.append(install, status);
    if (!result.skins.length) actions.append(makeCard("Installed skins", "No Rainmeter .ini skins were found in the standard Documents folder.", "EMPTY"));
    result.skins.forEach(skin => {
      const card = document.createElement("div");
      card.className = "action-card";
      const heading = document.createElement("b");
      heading.textContent = skin.config + " • " + skin.file;
      const activate = document.createElement("button");
      activate.className = "quick-button";
      activate.textContent = "Activate";
      activate.addEventListener("click", async () => {
        activate.disabled = true;
        try { await window.irnixOS.rainmeterAction("activate", skin.config, skin.file); status.textContent = "Activation command sent to Rainmeter."; }
        catch (e) { status.textContent = e.message || String(e); }
        finally { activate.disabled = false; }
      });
      const deactivate = document.createElement("button");
      deactivate.className = "quick-button";
      deactivate.textContent = "Deactivate";
      deactivate.addEventListener("click", async () => {
        deactivate.disabled = true;
        try { await window.irnixOS.rainmeterAction("deactivate", skin.config, skin.file); status.textContent = "Deactivation command sent to Rainmeter."; }
        catch (e) { status.textContent = e.message || String(e); }
        finally { deactivate.disabled = false; }
      });
      card.append(heading, activate, deactivate);
      actions.append(card);
    });
  } catch (error) {
    actions.replaceChildren(makeCard("Integration unavailable", error.message || String(error), "ERROR"));
  }
}

async function renderSettings() {
  actions.replaceChildren(makeCard("Local preferences", "Loading saved preferences…", "LOADING"));
  try {
    const settings = await window.irnixOS.getSettings();
    actions.replaceChildren();
    const form = document.createElement("div");
    form.className = "action-card settings-card";
    const heading = document.createElement("b");
    heading.textContent = "IRNIX Shell preferences";
    const note = document.createElement("p");
    note.textContent = "These preferences are stored locally. They do not hide, replace, or modify the Windows taskbar or other protected system components.";
    form.append(heading, note);

    const themeLabel = document.createElement("label");
    themeLabel.textContent = "Theme ";
    const theme = document.createElement("select");
    [["dark", "Dark"], ["light", "Light"], ["system", "System"]].forEach(([value, label]) => {
      const option = document.createElement("option");
      option.value = value; option.textContent = label; theme.append(option);
    });
    theme.value = settings.theme;
    themeLabel.append(theme);

    const dockLabel = document.createElement("label");
    const dock = document.createElement("input");
    dock.type = "checkbox"; dock.checked = settings.dockEnabled;
    dockLabel.append(dock, document.createTextNode(" Enable IRNIX dock preference"));

    const animationLabel = document.createElement("label");
    const animations = document.createElement("input");
    animations.type = "checkbox"; animations.checked = settings.animationsEnabled;
    animationLabel.append(animations, document.createTextNode(" Enable IRNIX animation preference"));

    const workspaceLabel = document.createElement("label");
    workspaceLabel.textContent = "Workspace count ";
    const workspaces = document.createElement("input");
    workspaces.type = "number"; workspaces.min = "1"; workspaces.max = "8";
    workspaces.value = String(settings.workspaceCount);
    workspaceLabel.append(workspaces);

    const wallpaperLabel = document.createElement("label");
    wallpaperLabel.textContent = "Wallpaper preference ";
    const wallpaper = document.createElement("select");
    [["irnix-default", "IRNIX default"], ["windows-current", "Keep Windows current"]].forEach(([value, label]) => {
      const option = document.createElement("option");
      option.value = value; option.textContent = label; wallpaper.append(option);
    });
    wallpaper.value = settings.wallpaperMode;
    wallpaperLabel.append(wallpaper);

    const save = document.createElement("button");
    save.className = "quick-button";
    save.type = "button";
    save.textContent = "Save preferences";
    const backup = document.createElement("button");
    backup.className = "quick-button";
    backup.type = "button";
    backup.textContent = "Create preferences backup";
    const restore = document.createElement("button");
    restore.className = "quick-button";
    restore.type = "button";
    restore.textContent = "Restore preferences backup";
    const backupNote = document.createElement("p");
    backupNote.textContent = "Backup and restore cover IRNIX app preferences only; they do not modify or restore Windows registry, system files, drivers, or third-party mods.";
    const status = document.createElement("p");
    status.setAttribute("role", "status");
    save.addEventListener("click", async () => {
      save.disabled = true;
      status.textContent = "Saving…";
      try {
        await window.irnixOS.saveSettings({
          theme: theme.value,
          dockEnabled: dock.checked,
          animationsEnabled: animations.checked,
          workspaceCount: Number(workspaces.value),
          wallpaperMode: wallpaper.value
        });
        status.textContent = "Preferences saved locally.";
      } catch (error) {
        status.textContent = error.message || String(error);
      } finally {
        save.disabled = false;
      }
    });
    backup.addEventListener("click", async () => {
      backup.disabled = true;
      status.textContent = "Creating local preferences backup…";
      try {
        const result = await window.irnixOS.backupSettings();
        status.textContent = "Preferences backup saved locally at " + result.createdAt + ".";
      } catch (error) {
        status.textContent = error.message || String(error);
      } finally {
        backup.disabled = false;
      }
    });
    restore.addEventListener("click", async () => {
      restore.disabled = true;
      status.textContent = "Restoring local preferences…";
      try {
        const result = await window.irnixOS.restoreSettings();
        theme.value = result.settings.theme;
        dock.checked = result.settings.dockEnabled;
        animations.checked = result.settings.animationsEnabled;
        workspaces.value = String(result.settings.workspaceCount);
        wallpaper.value = result.settings.wallpaperMode;
        status.textContent = "Preferences restored from backup created at " + result.createdAt + ".";
      } catch (error) {
        status.textContent = error.message || String(error);
      } finally {
        restore.disabled = false;
      }
    });
    const backupTargets = document.createElement("select");
    backupTargets.setAttribute("aria-label", "External backup drive");
    const scanTargets = document.createElement("button");
    scanTargets.className = "quick-button";
    scanTargets.textContent = "Find external NTFS drives";
    const fullBackup = document.createElement("button");
    fullBackup.className = "quick-button";
    fullBackup.textContent = "Create full Windows system image";
    const recoverySettings = document.createElement("button");
    recoverySettings.className = "quick-button";
    recoverySettings.textContent = "Open Windows Recovery settings";
    scanTargets.addEventListener("click", async () => {
      scanTargets.disabled = true;
      status.textContent = "Scanning NTFS drives on separate physical disks…";
      try {
        const targets = await window.irnixOS.getBackupTargets();
        backupTargets.replaceChildren();
        targets.forEach(t => {
          const option = document.createElement("option");
          option.value = t.drive;
          option.textContent = t.drive + ": " + (t.label || "Local volume") + " • " + t.freeGb + " GB free";
          backupTargets.append(option);
        });
        status.textContent = targets.length ? "Select a separate physical NTFS drive for the system image." : "No eligible separate NTFS backup drive was found.";
      } catch (e) { status.textContent = e.message || String(e); }
      finally { scanTargets.disabled = false; }
    });
    fullBackup.addEventListener("click", async () => {
      const drive = backupTargets.value;
      if (!drive) { status.textContent = "Scan and select an external NTFS drive first."; return; }
      if (!confirm("Create a full Windows system image on " + drive + ":? This can take a long time, requires Administrator privileges, and writes a WindowsImageBackup folder to that drive.")) return;
      fullBackup.disabled = true;
      status.textContent = "Starting wbadmin system image backup… Keep the PC powered on.";
      try {
        const result = await window.irnixOS.createFullImageBackup(drive);
        status.textContent = result.output || "System image backup command completed.";
      } catch (e) { status.textContent = e.message || String(e); }
      finally { fullBackup.disabled = false; }
    });
    recoverySettings.addEventListener("click", async () => {
      try { await window.irnixOS.openRecoverySettings(); status.textContent = "Windows Recovery settings opened. Use Advanced startup / System Image Recovery to restore a system image."; }
      catch (e) { status.textContent = e.message || String(e); }
    });
    const restorePoint = document.createElement("button");
    restorePoint.className = "quick-button";
    restorePoint.textContent = "Create Windows restore point";
    restorePoint.addEventListener("click", async () => {
      if (!confirm("Create a Windows System Restore point before system changes? Windows may require IRNIX OS to be run as Administrator.")) return;
      restorePoint.disabled = true;
      status.textContent = "Requesting Windows restore point…";
      try { const result = await window.irnixOS.createRestorePoint(); status.textContent = result.output || "Restore point request completed."; }
      catch (e) { status.textContent = e.message || String(e); }
      finally { restorePoint.disabled = false; }
    });
    const openRestore = document.createElement("button");
    openRestore.className = "quick-button";
    openRestore.textContent = "Open Windows System Restore";
    openRestore.addEventListener("click", async () => { try { await window.irnixOS.openSystemRestore(); status.textContent = "Windows System Restore opened. Choose a restore point in Windows."; } catch (e) { status.textContent = e.message || String(e); } });
    const personalization = document.createElement("button");
    personalization.className = "quick-button";
    personalization.textContent = "Open Windows Personalization";
    personalization.addEventListener("click", async () => { try { await window.irnixOS.openPersonalization("personalization"); } catch (e) { status.textContent = e.message || String(e); } });
    const applyTheme = document.createElement("button");
    applyTheme.className = "quick-button";
    applyTheme.textContent = "Apply selected Windows theme";
    applyTheme.addEventListener("click", async () => {
      if (!["dark", "light"].includes(theme.value)) { status.textContent = "Choose Dark or Light before applying a Windows theme."; return; }
      if (!confirm("Apply the selected theme to Windows for your current user? IRNIX will save the previous personalization registry values first.")) return;
      applyTheme.disabled = true;
      try { const result = await window.irnixOS.applyWindowsTheme(theme.value); status.textContent = result.message; }
      catch (e) { status.textContent = e.message || String(e); }
      finally { applyTheme.disabled = false; }
    });
    const restoreTheme = document.createElement("button");
    restoreTheme.className = "quick-button";
    restoreTheme.textContent = "Restore previous Windows theme";
    restoreTheme.addEventListener("click", async () => {
      if (!confirm("Restore the Windows theme values saved before the first IRNIX theme change?")) return;
      restoreTheme.disabled = true;
      try { const result = await window.irnixOS.restoreWindowsTheme(); status.textContent = result.message; }
      catch (e) { status.textContent = e.message || String(e); }
      finally { restoreTheme.disabled = false; }
    });
    const colors = document.createElement("button");
    colors.className = "quick-button";
    colors.textContent = "Open Windows Colors";
    colors.addEventListener("click", async () => { try { await window.irnixOS.openPersonalization("colors"); } catch (e) { status.textContent = e.message || String(e); } });
    form.append(scanTargets, backupTargets, fullBackup, recoverySettings, restorePoint, openRestore, personalization, applyTheme, restoreTheme, colors);
    form.append(themeLabel, dockLabel, animationLabel, workspaceLabel, wallpaperLabel, save, backup, restore, backupNote, status);
    actions.append(form);
  } catch (error) {
    actions.replaceChildren(makeCard("Settings unavailable", error.message || String(error), "ERROR"));
  }
}

async function showPage(page) {
  document.querySelectorAll(".nav-item").forEach(item => item.classList.toggle("active", item.dataset.page === page));
  title.textContent = page;
  const isHome = page === "Home";
  home.classList.toggle("hidden", !isHome);
  moduleView.classList.toggle("hidden", isHome);
  if (isHome) {
    subtitle.textContent = "Your desktop experience, unified.";
    return;
  }
  const [heading, description, features] = descriptions[page] || [page, "IRNIX module", ["In development"]];
  moduleTitle.textContent = heading;
  moduleDescription.textContent = description;
  subtitle.textContent = "IRNIX OS • Windows Edition";
  actions.replaceChildren();
  if (page === "Usage" || page === "Analytics") return renderUsage();
  if (page === "IRNIX TE") return renderIntegrationStatus("windhawk");
  if (page === "IRNIX Rainmeter") return renderIntegrationStatus("rainmeter");
  if (page === "Settings" || page === "IRNIX Shell" || page === "Workspace") return renderSettings();
  features.forEach(feature => actions.append(makeCard(feature, "This module is not active in the current Genesis prototype.", "PLANNED")));
}

document.querySelectorAll("[data-page]").forEach(item => {
  item.addEventListener("click", () => void showPage(item.dataset.page));
});
document.getElementById("quick-settings").addEventListener("click", () => void showPage("Settings"));
