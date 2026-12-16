import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const esbuild = require('esbuild');
const cliRoot = process.cwd();
const outDir = path.join(cliRoot, 'release');
fs.mkdirSync(outDir, { recursive: true });

function resolveLocalBin(pkgName, relBinCandidates) {
  const pkgJsonPath = require.resolve(`${pkgName}/package.json`);
  const pkgDir = path.dirname(pkgJsonPath);
  for (const rel of relBinCandidates) {
    const candidate = path.join(pkgDir, rel);
    if (fs.existsSync(candidate)) return candidate;
  }
  throw new Error(`Could not locate entrypoint for ${pkgName} inside ${pkgDir}`);
}

const postjectCli = resolveLocalBin('postject', ['dist/cli.js', 'bin/postject']);

function tryUnsignWindowsBinary(exePath) {
  if (process.platform !== 'win32') return;
  const kitsBase = 'C:\\Program Files (x86)\\Windows Kits\\10\\bin';
  let signtoolPath = 'signtool.exe';
  if (fs.existsSync(kitsBase)) {
    try {
      const versions = fs.readdirSync(kitsBase).sort().reverse();
      for (const ver of versions) {
        const candidate = path.join(kitsBase, ver, 'x64', 'signtool.exe');
        if (fs.existsSync(candidate)) {
          signtoolPath = candidate;
          break;
        }
      }
    } catch {
      // Fallback to PATH signtool.exe
    }
  }
  try {
    execFileSync(signtoolPath, ['remove', '/s', exePath], { stdio: 'pipe' });
  } catch {
    // Unsigned or signtool absent; postject handles unsigned node.exe cleanly
  }
}

function buildSingleExecutable(opts) {
  const { entryJs, nameSlug, windowsExeName, windowsDirectExeName, posixName, posixDirectName } = opts;
  if (!fs.existsSync(path.resolve(cliRoot, entryJs))) {
    throw new Error(`Missing compiled entrypoint '${entryJs}'. Run 'npm run build' in cli/ first.`);
  }
  const bundlePath = path.join(outDir, `${nameSlug}-bundle.cjs`);
  esbuild.buildSync({
    entryPoints: [entryJs],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    outfile: bundlePath,
  });

  const seaConfigPath = path.join(outDir, `${nameSlug}-sea-config.json`);
  const blobPath = path.join(outDir, `${nameSlug}.blob`);
  fs.writeFileSync(
    seaConfigPath,
    JSON.stringify(
      {
        main: bundlePath,
        output: blobPath,
        disableExperimentalSEAWarning: true,
        useCodeCache: false,
      },
      null,
      2
    )
  );

  execFileSync(process.execPath, ['--experimental-sea-config', seaConfigPath], { stdio: 'inherit' });

  const outName = process.platform === 'win32' ? windowsExeName : posixName;
  const targetExe = path.join(outDir, outName);
  fs.copyFileSync(process.execPath, targetExe);

  tryUnsignWindowsBinary(targetExe);

  const postjectArgs = [
    postjectCli,
    targetExe,
    'NODE_SEA_BLOB',
    blobPath,
    '--sentinel-fuse',
    'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2',
  ];
  if (process.platform === 'darwin') {
    postjectArgs.push('--macho-segment-name', 'NODE_SEA');
  }
  execFileSync(process.execPath, postjectArgs, { stdio: 'inherit' });

  const stat = fs.statSync(targetExe);
  if (stat.size < 1024 * 1024) {
    throw new Error(`SEA executable looks incomplete (${stat.size} bytes): ${targetExe}`);
  }

  const directName = process.platform === 'win32' ? windowsDirectExeName : posixDirectName;
  if (directName && directName !== outName) {
    const directPath = path.join(outDir, directName);
    fs.copyFileSync(targetExe, directPath);
    if (process.platform !== 'win32') {
      fs.chmodSync(directPath, 0o755);
      fs.chmodSync(targetExe, 0o755);
    }
  }

  console.log(`Built standalone SEA executable: ${targetExe} (${(stat.size / (1024 * 1024)).toFixed(1)} MB)`);
}

buildSingleExecutable({
  entryJs: 'dist/irnix.js',
  nameSlug: 'irnix',
  windowsExeName: 'IRNIX-SHUT-CLI-Portable-x64.exe',
  windowsDirectExeName: 'irnix.exe',
  posixName: 'irnix-cli-portable',
  posixDirectName: 'irnix',
});

buildSingleExecutable({
  entryJs: 'dist/agy.js',
  nameSlug: 'agy',
  windowsExeName: 'IRNIX-SHUT-AGY-Portable-x64.exe',
  windowsDirectExeName: 'agy.exe',
  posixName: 'agy-cli-portable',
  posixDirectName: 'agy',
});
