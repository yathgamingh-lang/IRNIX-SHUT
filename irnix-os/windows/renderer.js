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
  actions.replaceChildren(makeCard("Runtime detection", "Checking known local installation paths…", "LOADING"));
  try {
    const info = await window.irnixOS.getSystemInfo();
    const item = info.integrations && info.integrations[key];
    actions.replaceChildren();
    if (!item) {
      addMetric("Runtime status", "Detection is unavailable on this platform.", "UNAVAILABLE");
      return;
    }
    addMetric(
      key === "windhawk" ? "Windhawk runtime" : "Rainmeter runtime",
      item.installed ? "Detected: " + item.executable : "Not detected in standard installation paths.",
      item.installed ? "FOUND" : "NOT INSTALLED"
    );
    addMetric(
      "Integration status",
      "IRNIX can detect and open an existing application. It does not install, configure, activate, or remove third-party mods or skins.",
      "NO SYSTEM CHANGES"
    );
    if (item.installed) {
      const launch = document.createElement("button");
      launch.className = "quick-button";
      launch.type = "button";
      launch.textContent = key === "windhawk" ? "Open Windhawk" : "Open Rainmeter";
      const launchStatus = document.createElement("p");
      launchStatus.setAttribute("role", "status");
      launch.addEventListener("click", async () => {
        launch.disabled = true;
        launchStatus.textContent = "Launching the detected application…";
        try {
          await window.irnixOS.launchIntegration(key);
          launchStatus.textContent = "Launch request sent to Windows.";
        } catch (error) {
          launchStatus.textContent = error.message || String(error);
        } finally {
          launch.disabled = false;
        }
      });
      actions.append(launch, launchStatus);
    }
  } catch (error) {
    actions.replaceChildren(makeCard("Runtime detection unavailable", error.message || String(error), "ERROR"));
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
