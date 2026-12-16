import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import JSZip from 'jszip';
import {
  buildReleaseManifest,
  generateOneCommandInstallScript,
  getCachedArtifacts,
} from './distribution.ts';
import { buildFullSourceBundle } from './packager.ts';

test('generateOneCommandInstallScript stamps real host and avoids disabling Defender, ExecutionPolicy, or claiming unbuilt ARM64', () => {
  const script = generateOneCommandInstallScript(
    'https://irnix.example.org',
    'https://irnix.example.org/api/releases/manifest.json'
  );
  assert.match(script, /https:\/\/irnix\.example\.org/);
  assert.match(script, /Get-FileHash -(?:Path|LiteralPath) \$bundleZip -Algorithm SHA256/);
  assert.doesNotMatch(script, /YOUR-DOMAIN\.com/i);
  assert.doesNotMatch(script, /Set-MpPreference|DisableRealtimeMonitoring|Set-ExecutionPolicy/i);
  assert.doesNotMatch(script, /win-arm64/i);
  assert.doesNotMatch(script, /http:\/\/localhost:3000/);
  assert.match(script, /UTF8Encoding\(\$false\)/);
  assert.match(script, /Is64BitOperatingSystem/);
  assert.match(script, /\(\[Net\.SecurityProtocolType\]'Tls13'\)/);
});

test('root GitHub install.ps1 defaults to yathgamingh-lang/IRNIX-SHUT, verifies SHA256SUMS & signatures, uses PS 5.1-safe helpers, and avoids localhost defaults', () => {
  const rootScriptPath = path.resolve(process.cwd(), 'install.ps1');
  const content = fs.readFileSync(rootScriptPath, 'utf8');
  assert.match(content, /yathgamingh-lang/);
  assert.match(content, /IRNIX-SHUT/);
  assert.match(content, /api\.github\.com\/repos\/\$GitHubOwner\/\$GitHubRepo\/releases/);
  assert.match(content, /SHA256SUMS\.txt/);
  assert.match(content, /Get-AuthenticodeSignature/);
  assert.match(content, /IRNIX-SHUT-CLI-Portable-x64\.exe/);
  assert.match(content, /IRNIX-SHUT-AGY-Portable-x64\.exe/);
  assert.match(content, /UTF8Encoding\(\$false\)/);
  assert.match(content, /Is64BitOperatingSystem/);
  assert.match(content, /\(\[Net\.SecurityProtocolType\]'Tls13'\)/);
  assert.match(content, /\$DefaultProductionUrl = 'https:\/\//);
  assert.doesNotMatch(content, /Set-MpPreference|DisableRealtimeMonitoring|Set-ExecutionPolicy/i);
  assert.doesNotMatch(content, /win-arm64|Arm64/i);
  assert.equal(fs.existsSync(path.resolve(process.cwd(), 'GITHUB_SETUP.md')), true);
});

test('central production.json uses HTTPS without placeholder or localhost defaults', () => {
  const prodCfg = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'config', 'production.json'), 'utf8')) as {
    productionBaseUrl: string;
    githubOwner: string;
    githubRepo: string;
  };
  assert.match(prodCfg.productionBaseUrl, /^https:\/\/.+/);
  assert.doesNotMatch(prodCfg.productionBaseUrl, /localhost|127\.0\.0\.1|YOUR-DOMAIN|ais-dev-/i);
  assert.equal(prodCfg.githubOwner, 'yathgamingh-lang');
  assert.equal(prodCfg.githubRepo, 'IRNIX-SHUT');
});

test('buildReleaseManifest and cli-bundle artifact expose matching SHA-256 digests and x64 targets', async () => {
  const baseUrl = 'https://irnix.example.org';
  const manifest = await buildReleaseManifest(baseUrl);
  const map = await getCachedArtifacts(baseUrl);

  assert.equal(manifest.cliVersion, '1.0.0');
  assert.equal(manifest.desktopVersion, '2.0.0');
  assert.equal(manifest.githubRepo, 'yathgamingh-lang/IRNIX-SHUT');
  assert.deepEqual(manifest.architectures, ['Windows 10/11 (x64)']);

  const cliEntry = manifest.artifacts.find((a) => a.id === 'cli-bundle');
  assert.ok(cliEntry);

  const cliBuffer = map.get('cli-bundle')?.buffer;
  assert.ok(cliBuffer && cliBuffer.length > 0);

  const computedHash = crypto.createHash('sha256').update(cliBuffer).digest('hex');
  assert.equal(cliEntry.sha256, computedHash);
  assert.ok(manifest.windowsExeTargets.some((t) => t.filename === 'IRNIX-CAPITAL-Setup-x64.exe'));
  assert.ok(manifest.windowsExeTargets.some((t) => t.filename === 'IRNIX-CAPITAL-Portable-x64.exe'));
});

test('buildFullSourceBundle excludes node_modules, build outputs, .env secrets, and SQLite DBs', async () => {
  const bundle = await buildFullSourceBundle();
  const zip = await JSZip.loadAsync(bundle);
  const names = Object.keys(zip.files);
  assert.ok(names.some((n) => n.endsWith('install.ps1')));
  assert.ok(names.some((n) => n.endsWith('config/production.json')));
  assert.ok(names.some((n) => n.endsWith('scripts/sync-production-config.mjs')));
  assert.ok(names.some((n) => n.endsWith('.github/workflows/windows-build.yml')));
  assert.ok(names.some((n) => n.endsWith('.github/workflows/terminal-release.yml')));
  for (const name of names) {
    assert.equal(name.includes('node_modules/'), false, `Unexpected node_modules in archive: ${name}`);
    assert.equal(name.includes('/release/'), false, `Unexpected release artifact in archive: ${name}`);
    assert.equal(
      name.endsWith('/.env') || name.endsWith('/.env.local') || name.endsWith('/.env.production'),
      false,
      `Unexpected secret env file in archive: ${name}`
    );
    assert.equal(/\.(db|db-wal|db-shm)$/i.test(name), false, `Unexpected db file in archive: ${name}`);
  }
});
