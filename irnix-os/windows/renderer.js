const descriptions = {
  "Usage": ["System usage", "A unified view of CPU, memory, storage and running apps.", ["Live system metrics", "Resource history"]],
  "Friends": ["Community", "Connect with the IRNIX community and share setups.", ["Profiles", "Shared setups"]],
  "Projects": ["Your projects", "Keep desktop profiles and customization projects organized.", ["Profiles", "Import / export"]],
  "Workspace": ["Workspace manager", "Organize app shortcuts, layouts and productivity spaces.", ["App groups", "Workspace layouts"]],
  "Analytics": ["Desktop analytics", "Review system and customization activity.", ["Usage overview", "Activity history"]],
  "IRNIX Hub": ["Themes, wallpapers & plugins", "A curated library for IRNIX desktop content.", ["Theme library", "Wallpaper gallery", "Plugin catalog"]],
  "IRNIX Shell": ["Windows desktop experience", "Plan and configure dock, launcher, taskbar, workspaces, window layouts and animations.", ["Dock & taskbar", "App launcher", "Workspaces & window layouts", "Themes, wallpapers & animations"]],
  "IRNIX TE": ["IRNIX Tweaks Engine", "A Windows mod catalog and editor inspired by Windhawk. System-level mods will require review, consent and rollback.", ["Browse mods", "Mod settings", "C++ mod editor", "Compatibility & rollback"]],
  "IRNIX Rainmeter": ["Desktop skin manager", "Manage the Rainmeter runtime and import skins you own or are licensed to use.", ["Enable / disable Rainmeter", "Import .rmskin packages", "Manage and position skins", "Skin safety review"]],
  "Developer": ["Developer tools", "Build, inspect and validate IRNIX extensions.", ["Extension SDK", "Diagnostics"]],
  "Settings": ["Control Center settings", "Configure appearance, startup and integrations.", ["Appearance", "Startup", "Integrations", "Recovery & restore"]],
  "About Us": ["About IRNIX OS", "IRNIX OS Windows Edition — Genesis development prototype.", ["Version 0.1.0", "Open-source notices"]]
};

const title = document.getElementById("page-title");
const subtitle = document.getElementById("page-subtitle");
const home = document.getElementById("home-content");
const moduleView = document.getElementById("module-content");
const moduleTitle = document.getElementById("module-title");
const moduleDescription = document.getElementById("module-description");
const actions = document.getElementById("module-actions");

function showPage(page) {
  document.querySelectorAll(".nav-item").forEach(item => item.classList.toggle("active", item.dataset.page === page));
  title.textContent = page;
  const isHome = page === "Home";
  home.classList.toggle("hidden", !isHome);
  moduleView.classList.toggle("hidden", isHome);
  if (isHome) {
    subtitle.textContent = "Your desktop experience, unified.";
    return;
  }
  const [heading, description, features] = descriptions[page] || [page, "IRNIX module", ["Coming soon"]];
  moduleTitle.textContent = heading;
  moduleDescription.textContent = description;
  subtitle.textContent = "IRNIX OS • Windows Edition";
  actions.replaceChildren();
  features.forEach(feature => {
    const card = document.createElement("div");
    card.className = "action-card";
    const name = document.createElement("b");
    name.textContent = feature;
    const detail = document.createElement("p");
    detail.textContent = "Planned module capability. Not active in this prototype yet.";
    const state = document.createElement("span");
    state.textContent = "IN DEVELOPMENT";
    card.append(name, detail, state);
    actions.append(card);
  });
}

document.querySelectorAll("[data-page]").forEach(item => {
  item.addEventListener("click", () => showPage(item.dataset.page));
});
document.getElementById("quick-settings").addEventListener("click", () => showPage("Settings"));
