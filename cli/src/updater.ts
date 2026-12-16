import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { getCliConfig, getIrnixHomeDir, saveCliConfig } from './auth.js';
import { assertSecureActivationUrl } from './deviceActivation.js';

export interface ManifestArtifact {
  id: string;
  filename: string;
  url: string;
  sha256: string;
  sizeBytes: number;
}

export interface RemoteReleaseManifest {
  cliVersion: string;
  desktopVersion: string;
  publishedAt: string;
  artifacts: ManifestArtifact[];
}

interface GitHubReleaseResponse {
  tag_name: string;
  assets: Array<{ name: string; browser_download_url: string; size: number }>;
}

export function sha256Buffer(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

export function compareSemver(a: string, b: string): number {
  const pa = a.replace(/^v/, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.replace(/^v/, '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export function verifyArtifactDigest(data: Buffer, expectedSha256: string): boolean {
  const actual = sha256Buffer(data).toLowerCase();
  const expected = expectedSha256.trim().toLowerCase();
  if (actual.length !== 64 || expected.length !== 64) return false;
  return crypto.timingSafeEqual(Buffer.from(actual, 'utf8'), Buffer.from(expected, 'utf8'));
}

export function parseSha256Sums(sumsText: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const rawLine of sumsText.split(/\r?\n/)) {
    const m = rawLine.match(/^\s*([a-fA-F0-9]{64})\s+\*?(.+?)\s*$/);
    if (m) {
      out[m[2].trim()] = m[1].toLowerCase();
    }
  }
  return out;
}

export function copyDirRecursive(srcDir: string, dstDir: string): void {
  fs.mkdirSync(dstDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const s = path.join(srcDir, entry.name);
    const d = path.join(dstDir, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(s, d);
    } else {
      fs.copyFileSync(s, d);
    }
  }
}

function replaceExecutableWithWindowsLockSafeRename(targetExe: string, stagedExe: string): void {
  const oldExe = `${targetExe}.old`;
  try {
    if (fs.existsSync(oldExe)) {
      fs.rmSync(oldExe, { force: true });
    }
  } catch {
    // Ignore stale .old still locked by another session
  }
  try {
    fs.copyFileSync(stagedExe, targetExe);
    return;
  } catch {
    if (fs.existsSync(targetExe)) {
      const fallbackOld = `${targetExe}.${Date.now()}.old`;
      fs.renameSync(targetExe, fallbackOld);
    }
    fs.copyFileSync(stagedExe, targetExe);
  }
}

export function applyStagedUpdateWithRollback(opts: {
  installAppDir: string;
  stagedAppDir: string;
  backupDir: string;
  verifyFn?: (appDir: string) => boolean;
}): { ok: boolean; rolledBack: boolean; reason?: string } {
  const { installAppDir, stagedAppDir, backupDir, verifyFn } = opts;

  if (fs.existsSync(backupDir)) {
    fs.rmSync(backupDir, { recursive: true, force: true });
  }
  if (fs.existsSync(installAppDir)) {
    copyDirRecursive(installAppDir, backupDir);
  }

  try {
    if (fs.existsSync(installAppDir)) {
      try {
        fs.rmSync(installAppDir, { recursive: true, force: true });
      } catch {
        // On Windows, a running irnix.exe inside binDir cannot be unlinked directly;
        // fallback below renames locked EXEs out of the way before copying.
      }
    }
    fs.mkdirSync(installAppDir, { recursive: true });
    for (const entry of fs.readdirSync(stagedAppDir, { withFileTypes: true })) {
      const s = path.join(stagedAppDir, entry.name);
      const d = path.join(installAppDir, entry.name);
      if (entry.isDirectory()) {
        copyDirRecursive(s, d);
      } else if (entry.name.toLowerCase().endsWith('.exe')) {
        replaceExecutableWithWindowsLockSafeRename(d, s);
      } else {
        fs.copyFileSync(s, d);
      }
    }

    if (verifyFn && !verifyFn(installAppDir)) {
      throw new Error('Post-update verification failed.');
    }
    return { ok: true, rolledBack: false };
  } catch (err) {
    if (fs.existsSync(backupDir)) {
      try {
        if (fs.existsSync(installAppDir)) {
          fs.rmSync(installAppDir, { recursive: true, force: true });
        }
        copyDirRecursive(backupDir, installAppDir);
      } catch {
        // Best-effort file restore
      }
    }
    return {
      ok: false,
      rolledBack: true,
      reason: err instanceof Error ? err.message : 'Update failed and rolled back.',
    };
  }
}

async function runGitHubExeUpdate(
  currentVersion: string,
  repoSlug: string
): Promise<{
  status: 'up_to_date' | 'updated' | 'rolled_back' | 'failed';
  message: string;
}> {
  if (!/^[a-zA-Z0-9-]+\/[a-zA-Z0-9._-]+$/.test(repoSlug)) {
    return { status: 'failed', message: `Invalid githubRepo format "${repoSlug}". Expected "owner/repo".` };
  }

  const headers = {
    'User-Agent': 'IRNIX-SHUT-CLI-Updater/1.0',
    Accept: 'application/vnd.github+json',
  };
  const apiUrl = `https://api.github.com/repos/${repoSlug}/releases/latest`;
  const resp = await fetch(apiUrl, { headers });
  if (!resp.ok) {
    return { status: 'failed', message: `GitHub Releases returned HTTP ${resp.status} for ${repoSlug}.` };
  }

  const release = (await resp.json()) as GitHubReleaseResponse;
  const remoteVer = release.tag_name.replace(/^v/, '');
  if (compareSemver(remoteVer, currentVersion) <= 0) {
    return {
      status: 'up_to_date',
      message: `IRNIX SHUT CLI is up to date (v${currentVersion} · GitHub Release ${release.tag_name}).`,
    };
  }

  const sumsAsset = release.assets.find((a) => a.name === 'SHA256SUMS.txt');
  const irnixAsset = release.assets.find(
    (a) => a.name === 'IRNIX-SHUT-CLI-Portable-x64.exe' || a.name === 'irnix.exe'
  );
  const agyAsset = release.assets.find(
    (a) => a.name === 'IRNIX-SHUT-AGY-Portable-x64.exe' || a.name === 'agy.exe'
  );

  if (!sumsAsset || !irnixAsset || !agyAsset) {
    return {
      status: 'failed',
      message: `Release ${release.tag_name} is missing standalone EXE assets or SHA256SUMS.txt.`,
    };
  }

  const sumsResp = await fetch(sumsAsset.browser_download_url, { headers });
  if (!sumsResp.ok) {
    return { status: 'failed', message: 'Failed to download SHA256SUMS.txt from GitHub Release.' };
  }
  const sumsMap = parseSha256Sums(await sumsResp.text());
  const expectedIrnix = sumsMap[irnixAsset.name];
  const expectedAgy = sumsMap[agyAsset.name];
  if (!expectedIrnix || !expectedAgy) {
    return { status: 'failed', message: 'SHA256SUMS.txt does not list required CLI binaries.' };
  }

  const [irnixBuf, agyBuf] = await Promise.all([
    fetch(irnixAsset.browser_download_url, { headers }).then(async (r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status} downloading ${irnixAsset.name}`);
      return Buffer.from(await r.arrayBuffer());
    }),
    fetch(agyAsset.browser_download_url, { headers }).then(async (r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status} downloading ${agyAsset.name}`);
      return Buffer.from(await r.arrayBuffer());
    }),
  ]);

  if (!verifyArtifactDigest(irnixBuf, expectedIrnix) || !verifyArtifactDigest(agyBuf, expectedAgy)) {
    return {
      status: 'failed',
      message: 'SHA-256 verification failed on GitHub Release binaries; update aborted with zero disk changes.',
    };
  }

  const installRoot =
    process.platform === 'win32'
      ? path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'IRNIX-SHUT')
      : path.join(getIrnixHomeDir(), 'app');
  const binDir = path.join(installRoot, 'bin');
  const backupDir = path.join(installRoot, 'backup-bin');
  const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'irnix-gh-stage-'));

  try {
    fs.writeFileSync(path.join(stageDir, 'irnix.exe'), irnixBuf);
    fs.writeFileSync(path.join(stageDir, 'agy.exe'), agyBuf);

    const res = applyStagedUpdateWithRollback({
      installAppDir: binDir,
      stagedAppDir: stageDir,
      backupDir,
      verifyFn: (dir) => fs.existsSync(path.join(dir, 'irnix.exe')) && fs.existsSync(path.join(dir, 'agy.exe')),
    });

    if (!res.ok) {
      return { status: 'rolled_back', message: `GitHub update rolled back: ${res.reason}` };
    }

    saveCliConfig({ installedVersion: release.tag_name });
    return {
      status: 'updated',
      message: `Updated IRNIX SHUT CLI to ${release.tag_name} from github.com/${repoSlug} (SHA-256 verified; settings & session preserved).`,
    };
  } finally {
    fs.rmSync(stageDir, { recursive: true, force: true });
  }
}

export async function runCliUpdate(currentVersion: string): Promise<{
  status: 'up_to_date' | 'updated' | 'rolled_back' | 'failed';
  message: string;
}> {
  const cfg = getCliConfig();

  if (cfg.githubRepo && /^[a-zA-Z0-9-]+\/[a-zA-Z0-9._-]+$/.test(cfg.githubRepo)) {
    return runGitHubExeUpdate(currentVersion, cfg.githubRepo);
  }

  const rawManifestUrl = cfg.manifestUrl || `${cfg.studioUrl.replace(/\/+$/, '')}/api/releases/manifest.json`;
  const manifestUrl = assertSecureActivationUrl(rawManifestUrl);
  const resp = await fetch(manifestUrl);
  if (!resp.ok) {
    return { status: 'failed', message: `Release server returned HTTP ${resp.status} from ${manifestUrl}.` };
  }
  const manifest = (await resp.json()) as RemoteReleaseManifest;
  const cliArtifact = manifest.artifacts?.find((a) => a.id === 'cli-bundle');
  if (!cliArtifact) {
    return { status: 'failed', message: 'Manifest missing cli-bundle artifact.' };
  }

  const cmp = compareSemver(manifest.cliVersion, currentVersion);
  if (cmp <= 0) {
    return {
      status: 'up_to_date',
      message: `IRNIX SHUT CLI is already up to date (v${currentVersion}, verified against ${manifestUrl}).`,
    };
  }

  const safeBundleUrl = assertSecureActivationUrl(cliArtifact.url);
  const dlResp = await fetch(safeBundleUrl);
  if (!dlResp.ok) {
    return { status: 'failed', message: `Failed to download update bundle: HTTP ${dlResp.status}.` };
  }
  const zipBuf = Buffer.from(await dlResp.arrayBuffer());

  if (!verifyArtifactDigest(zipBuf, cliArtifact.sha256)) {
    return {
      status: 'failed',
      message: `SHA-256 verification failed! Expected ${cliArtifact.sha256}, update aborted with zero files modified.`,
    };
  }

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'irnix-update-'));
  const zipPath = path.join(tempDir, 'cli-update.zip');
  const stageDir = path.join(tempDir, 'staged');
  fs.writeFileSync(zipPath, zipBuf);

  try {
    if (process.platform === 'win32') {
      execFileSync(
        'powershell.exe',
        ['-NoProfile', '-Command', `Expand-Archive -Path '${zipPath}' -DestinationPath '${stageDir}' -Force`],
        { stdio: 'pipe' }
      );
    } else {
      execFileSync('unzip', ['-o', zipPath, '-d', stageDir], { stdio: 'pipe' });
    }

    const installRoot =
      process.platform === 'win32'
        ? path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'IRNIX-SHUT')
        : path.join(getIrnixHomeDir(), 'app');
    const installAppDir = path.join(installRoot, 'cli');
    const backupDir = path.join(installRoot, 'backup');

    const result = applyStagedUpdateWithRollback({
      installAppDir,
      stagedAppDir: stageDir,
      backupDir,
      verifyFn: (appDir) => fs.existsSync(path.join(appDir, 'dist', 'irnix.js')),
    });

    if (!result.ok) {
      return {
        status: 'rolled_back',
        message: `Update failed and was safely rolled back: ${result.reason}`,
      };
    }

    saveCliConfig({ installedVersion: manifest.cliVersion });
    return {
      status: 'updated',
      message: `Updated IRNIX SHUT CLI from v${currentVersion} to v${manifest.cliVersion} (SHA-256 ${cliArtifact.sha256.slice(0, 12)}... verified; settings & login preserved).`,
    };
  } catch (err) {
    return {
      status: 'failed',
      message: err instanceof Error ? err.message : 'Update extraction failed; existing installation untouched.',
    };
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}
