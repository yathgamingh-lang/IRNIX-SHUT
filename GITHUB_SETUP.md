# IRNIX SHUT — Complete GitHub Distribution & Setup Guide

Follow these steps to host **IRNIX SHUT AI** cleanly on GitHub Releases + GitHub Actions + GitHub Raw content so any Windows 10 or Windows 11 user can install it globally with a single PowerShell command (`install.ps1`).

---

## 1. Create the GitHub Repository

1. Sign in to GitHub and create a new **public** repository named **`IRNIX-SHUT`** (public is required so Windows PCs can fetch `install.ps1` and GitHub Release binaries unauthenticated).
2. Download **Full Desktop + CLI + CI Source (.zip)** from your IRNIX SHUT Download page (or clone/export this project directory).

---

## 2. Upload Project Files to GitHub

From your local folder containing `install.ps1`, `desktop-app/`, `cli/`, `.github/`, and `GITHUB_SETUP.md`:

```bash
git init -b main
git add .
git commit -m "Initial IRNIX SHUT desktop, CLI, and GitHub release pipeline"
git remote add origin https://github.com/yathgamingh-lang/IRNIX-SHUT.git
git push -u origin main
```

> **Security Reminder:** Never commit `.env`, Firebase service-account Admin JSON files, or `GEMINI_API_KEY` into the repository. Client web configuration in `firebase-applet-config.json` contains public Firebase Web App identifiers only.

---

## 3. Enable GitHub Actions Write Permissions

GitHub Actions must have permission to publish binaries and checksums directly to GitHub Releases:

1. Open your repository on GitHub -> **Settings** -> **Actions** -> **General**.
2. Scroll to **Workflow permissions**.
3. Select **Read and write permissions**.
4. Click **Save**.

### Optional: Windows Authenticode Code Signing Secrets

If you have a Windows code-signing certificate (`.pfx`), configure two repository secrets under **Settings -> Secrets and variables -> Actions**:

- `WINDOWS_CSC_LINK`: Base64-encoded `.pfx` file contents
- `WINDOWS_CSC_PASSWORD`: Password protecting the `.pfx` certificate

When present, `.github/workflows/windows-build.yml` signs both Desktop `.exe` installers and CLI `.exe` binaries cleanly with timestamping (`http://timestamp.digicert.com`).

---

## 4. Configure Firebase Authentication (Google Sign-In / Sign-Up)

1. Open the **Firebase Console** for project `fleet-jigsaw-dc70r` (or your own Firebase project).
2. Navigate to **Authentication -> Sign-in method** and ensure **Google** is enabled.
3. Navigate to **Authentication -> Settings -> Authorized domains** and verify your deployed IRNIX SHUT web host domain (for example, your Cloud Run / AI Studio published host) is listed alongside `localhost` and `127.0.0.1`.
4. Ensure Firestore security rules (`firestore.rules`) are deployed so each signed-in user can read/write only their own `/users/{uid}` profile and `/users/{uid}/agents/{agentId}` records.

---

## 5. Publish a Versioned Release

Create and push a semantic version tag (`v2.0.0`, `v2.0.1`, etc.):

```bash
git tag v2.0.0
git push origin v2.0.0
```

This triggers `.github/workflows/windows-build.yml` on **`windows-latest`**, which automatically:

1. Runs `node scripts/sync-production-config.mjs` (using repository variable `IRNIX_PRODUCTION_URL` if set), installs dependencies, lints, builds, and runs the full test suite (`intentRouter.test.ts`, `distribution.test.ts`, `securityAndWorkflow.test.ts`, `activationAndE2E.test.ts`, `deviceConnector.test.ts`, `cli.test.ts`).
2. Compiles **IRNIX CAPITAL Windows Desktop installers**:
   - `IRNIX-CAPITAL-Setup-x64.exe`
   - `IRNIX-CAPITAL-Portable-x64.exe`
3. Compiles standalone Node 22 **CLI Single Executable Applications** (no Node.js installation needed on user PCs), smoke-tests them, and builds the NSIS installer:
   - `IRNIX-SHUT-CLI-Portable-x64.exe` (`irnix.exe`)
   - `IRNIX-SHUT-AGY-Portable-x64.exe` (`agy.exe`)
   - `IRNIX-SHUT-CLI-Setup-x64.exe`
   - `IRNIX-SHUT-CLI-Bundle-1.0.0.zip`
4. Stamps `install.ps1` with your GitHub repository owner & name (BOM-free UTF-8), generates `SHA256SUMS.txt`, per-file `.sha256` checksums, and `manifest.json`.
5. Publishes the versioned **GitHub Release**.

Wait until the **Build, Verify & Publish Windows Releases** workflow finishes with a green checkmark before announcing public downloads.

---

## 6. Global One-Command Installation (User Experience)

On any clean Windows 10 or Windows 11 (64-bit) PC, open PowerShell from **any folder** and run either:

### Option A: Official Raw URL (one command)
```powershell
irm https://raw.githubusercontent.com/yathgamingh-lang/IRNIX-SHUT/main/install.ps1 | iex
```

### Option B: Release Asset URL
```powershell
irm https://github.com/yathgamingh-lang/IRNIX-SHUT/releases/latest/download/install.ps1 | iex
```

### Option C: Safer Download-and-Verify Method (No Remote Pipe)
1. Download `IRNIX-SHUT-CLI-Setup-x64.exe` (or `IRNIX-CAPITAL-Setup-x64.exe`) and `SHA256SUMS.txt` from the GitHub Release page.
2. Verify hash in PowerShell:
   ```powershell
   Get-FileHash .\IRNIX-SHUT-CLI-Setup-x64.exe -Algorithm SHA256
   ```
3. Run the verified `.exe` installer.

---

## 7. Verify After Installation

Open a fresh PowerShell window anywhere (e.g., `C:\Windows\System32`):

1. Run **`irnix`** -> displays `SESSION CODE: IRN-XXXXXX`.
2. Open **CMD** and run **`agy IRN-XXXXXX`** -> prints `Session connected successfully. Return to PowerShell.`
3. Complete **Continue with Google** via Firebase Authentication in your browser.
4. Confirm `IRNIX SHUT CLI 1.0.0` shows your real Gmail and `IRNIX >`.
5. Test future verified updates with **`irnix update`**.

## Sync the latest AI Studio ZIP from Windows

The GitHub connector cannot upload a 100+ MB archive as a single source update. To transfer the complete source without re-uploading it to ChatGPT, use `scripts/sync-latest-zip-to-github.ps1` on the Windows PC that has the ZIP:

```powershell
Set-ExecutionPolicy -Scope Process Bypass
.\scripts\sync-latest-zip-to-github.ps1 -ZipPath '.\irnix-shut-ai (8)-repaired.zip'
```

The script clones `main`, pushes a backup branch first, mirrors the ZIP source while excluding `.aistudio` caches/build outputs/secrets, removes the legacy ONEKEY Android helper and its APK workflow, preserves the RIVALRI Android workflow, then performs a normal fast-forward push. It never force-pushes. GitHub Actions and Render auto-deploy run after the push.
