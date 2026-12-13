# IRNIX OS — Windows Edition (development)

IRNIX OS is being developed here as a Windows-only desktop customization platform. It is **not** a bootable Linux distribution and does not replace Windows. The first milestone is a normal desktop application (IRNIX Control Center) that can later coordinate optional, reversible Windows integrations.

## Product direction

- Windows 10/11 x64 compatibility check before installation.
- Existing IRNIX terminal flow: `IRNIX` → `IRNIX LOGIN` → `OS`.
- Website account sign-in (Google or email/password) issues one account-bound coupon.
- The terminal installer validates the coupon with the IRNIX service before downloading/installing.
- A desktop Control Center launches like a regular Windows app.

## Modules and intended scope

- **IRNIX Shell:** desktop layout, launcher, dock/taskbar integration, workspaces, window management, themes, wallpapers and animation settings.
- **IRNIX TE:** mod catalog/editor and Windows customization integration inspired by Windhawk.
- **IRNIX Rainmeter:** manage the Rainmeter runtime, import user-provided skins, enable/disable skins and position widgets.
- **IRNIX Hub:** themes, wallpapers, plugins, widgets and app shortcuts.
- **Dashboard:** Home, Usage, Friends, Projects, Workspace, Analytics, Developer, Settings and About.

The current prototype implements only the Control Center UI and navigation. It does not yet alter the Windows shell, install Windhawk/Rainmeter/Seelen UI, authenticate users, issue coupons, or download a production installer.

## Legal and upstream integrations

Do not copy upstream projects and merely rename their branding. Before bundling or modifying them, preserve their notices and comply with their licenses and source-offer obligations:
- Seelen UI: AGPL-3.0.
- Windhawk: GPL-3.0.
- Rainmeter: GPL-2.0.

Initial strategy: integrate supported upstream releases as separately identifiable optional components, then decide whether a source fork is necessary. Any fork must retain attribution and comply with its license. Third-party themes, plugins and skins need their own permission/license checks.

## Build the prototype

Requires Node.js LTS on Windows:

```powershell
cd irnix-os\windows
npm install
npm start
npm run dist
```

The Windows package is built by GitHub Actions on pushes to this branch. It is a development build, not a signed production installer.

## Safety rules

- Never silently replace Explorer or the Windows shell.
- Require explicit consent before installing drivers, shell extensions, mods or background services.
- Create a restore point / backup before applying system-level changes where supported.
- Provide a safe mode and one-click rollback for each system modification.
- Coupon codes must be single-use, account-bound, expiring, and validated server-side; never hard-code coupon secrets in the client.
