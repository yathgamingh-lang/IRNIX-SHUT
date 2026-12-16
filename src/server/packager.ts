import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';

const ROOT_DIR = process.cwd();
const DESKTOP_DIR = path.resolve(ROOT_DIR, 'desktop-app');
const CLI_DIR = path.resolve(ROOT_DIR, 'cli');
const WORKFLOW_FILE = path.resolve(ROOT_DIR, '.github', 'workflows', 'windows-build.yml');

const IGNORED_DIRS = new Set([
  'node_modules',
  'release',
  'dist',
  'dist-electron',
  'dist-terminal',
  'dist-apk',
  '.git',
  'data',
  'workspaces',
  'shariganislive9@gmail.com',
  '.aistudio',
  '.playwright-cli',
  '.gradle',
  'build',
  'coverage',
]);

function shouldIgnoreFile(name: string): boolean {
  if (name === '.DS_Store' || name === '.env' || name.startsWith('.env.')) {
    return name !== '.env.example';
  }
  if (/service[-_]?account.*\.json$/i.test(name) || /^firebase-adminsdk.*\.json$/i.test(name)) {
    return true;
  }
  return /\.(db|db-wal|db-shm|log|mp4|jks|keystore|pfx|p12|key|pem|zip)$/i.test(name);
}

function addDirToZip(zipFolder: JSZip, fsDir: string) {
  if (!fs.existsSync(fsDir)) return;
  for (const entry of fs.readdirSync(fsDir, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      const sub = zipFolder.folder(entry.name);
      if (sub) addDirToZip(sub, path.join(fsDir, entry.name));
    } else {
      if (shouldIgnoreFile(entry.name)) continue;
      zipFolder.file(entry.name, fs.readFileSync(path.join(fsDir, entry.name)));
    }
  }
}

export async function buildDesktopArchive(variant: 'installer' | 'portable'): Promise<Buffer> {
  const zip = new JSZip();
  const rootFolder = zip.folder(variant === 'installer' ? 'IRNIX-SHUT-Setup-2.0.0' : 'IRNIX-SHUT-Portable-2.0.0');
  if (!rootFolder) throw new Error('Failed to create archive folder.');

  addDirToZip(rootFolder, DESKTOP_DIR);

  if (variant === 'portable') {
    rootFolder.file(
      'START-PORTABLE.txt',
      'IRNIX SHUT AI Portable Edition (v2.0.0)\nRun installer\\IRNIX-SHUT-Portable.bat on Windows 10 or Windows 11 (64-bit x64).\n'
    );
  } else {
    rootFolder.file(
      'INSTALL-WINDOWS.txt',
      'IRNIX SHUT AI Windows 10/11 (x64) Setup Bundle (v2.0.0)\n1. Right-click installer\\IRNIX-SHUT-Setup.ps1 -> Run with PowerShell.\n2. Or compile native .exe installers on Windows x64 with: npm install && npm run build:win\n'
    );
  }

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } });
}

export async function buildFullSourceBundle(): Promise<Buffer> {
  const zip = new JSZip();
  const rootFolder = zip.folder('IRNIX-SHUT-Source');
  if (!rootFolder) throw new Error('Failed to create source archive.');

  const desktopFolder = rootFolder.folder('desktop-app');
  if (desktopFolder) addDirToZip(desktopFolder, DESKTOP_DIR);

  const cliFolder = rootFolder.folder('cli');
  if (cliFolder && fs.existsSync(CLI_DIR)) addDirToZip(cliFolder, CLI_DIR);

  const androidFolder = rootFolder.folder('android-app');
  const androidDir = path.resolve(ROOT_DIR, 'android-app');
  if (androidFolder && fs.existsSync(androidDir)) addDirToZip(androidFolder, androidDir);

  const workflowFiles = [
    'windows-build.yml',
    'android-build.yml',
    'onekey-website-check.yml',
    'terminal-release.yml',
  ];
  for (const wf of workflowFiles) {
    const wfPath = path.resolve(ROOT_DIR, '.github', 'workflows', wf);
    if (fs.existsSync(wfPath)) {
      rootFolder.file(`.github/workflows/${wf}`, fs.readFileSync(wfPath));
    }
  }

  const configFolder = rootFolder.folder('config');
  if (configFolder) addDirToZip(configFolder, path.resolve(ROOT_DIR, 'config'));

  const scriptsFolder = rootFolder.folder('scripts');
  if (scriptsFolder) addDirToZip(scriptsFolder, path.resolve(ROOT_DIR, 'scripts'));

  for (const extraFile of [
    'install.ps1',
    'uninstall.ps1',
    'GITHUB_SETUP.md',
    'RENDER-STORAGE-NOTE.md',
    'render.yaml',
    'Dockerfile',
    '.dockerignore',
    '.env.example',
  ]) {
    const absPath = path.resolve(ROOT_DIR, extraFile);
    if (fs.existsSync(absPath)) {
      rootFolder.file(extraFile, fs.readFileSync(absPath));
    }
  }

  const deployGuide = path.resolve(ROOT_DIR, 'deploy', 'DEPLOYMENT.md');
  if (fs.existsSync(deployGuide)) {
    rootFolder.file('deploy/DEPLOYMENT.md', fs.readFileSync(deployGuide));
  }

  rootFolder.file(
    'BUILD-WINDOWS-EXE.txt',
    [
      'IRNIX SHUT AI — GitHub Release & Windows x64 .exe Build Instructions',
      'See GITHUB_SETUP.md for full instructions.',
      '1. Push this repository to GitHub (enable Actions Read & Write workflow permissions).',
      '2. Tag a release: git tag v2.0.0 && git push origin v2.0.0',
      '   .github/workflows/windows-build.yml compiles on windows-latest and publishes:',
      '   - IRNIX-CAPITAL-Setup-x64.exe',
      '   - IRNIX-CAPITAL-Portable-x64.exe',
      '   - IRNIX-SHUT-CLI-Setup-x64.exe',
      '   - IRNIX-SHUT-CLI-Portable-x64.exe',
      '   - IRNIX-SHUT-AGY-Portable-x64.exe',
      '   - install.ps1 + SHA256SUMS.txt + manifest.json',
      '3. Or compile locally on Windows 10/11 x64:',
      '   cd desktop-app && npm install && npm run build:win',
      '   cd ../cli && npm install && npm run build:exe',
    ].join('\n')
  );

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } });
}

export function getSetupPowerShellScript(): Buffer {
  const scriptPath = path.join(DESKTOP_DIR, 'installer', 'IRNIX-SHUT-Setup.ps1');
  return fs.readFileSync(scriptPath);
}

export function getCliInstallPowerShellScript(): Buffer {
  const scriptPath = path.join(CLI_DIR, 'installer', 'install-cli.ps1');
  return fs.readFileSync(scriptPath);
}
