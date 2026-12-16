import fs from 'node:fs';
import path from 'node:path';

const ROOT_DIR = process.cwd();
const CONFIG_PATH = path.resolve(ROOT_DIR, 'config', 'production.json');
const rawCfg = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));

const envOverride = (process.env.IRNIX_PRODUCTION_URL || '').trim().replace(/\/+$/, '');
const prodUrl = (envOverride && /^https:\/\//i.test(envOverride) ? envOverride : rawCfg.productionBaseUrl)
  .trim()
  .replace(/\/+$/, '');
const owner = (process.env.IRNIX_GITHUB_OWNER || rawCfg.githubOwner || 'yathgamingh-lang').trim();
const repo = (process.env.IRNIX_GITHUB_REPO || rawCfg.githubRepo || 'IRNIX-SHUT').trim();

if (!/^https:\/\//i.test(prodUrl)) {
  throw new Error(`Invalid productionBaseUrl in config/production.json (must use https://): "${prodUrl}"`);
}

// 1. Sync cli/src/productionConfig.ts
const generatedTs = `// Auto-generated from /config/production.json via scripts/sync-production-config.mjs
// Do not put http://localhost:3000 defaults here.

export const DEFAULT_PRODUCTION_URL = '${prodUrl}';
export const DEFAULT_GITHUB_OWNER = '${owner}';
export const DEFAULT_GITHUB_REPO = '${repo}';
export const DEFAULT_GITHUB_SLUG = \`\${DEFAULT_GITHUB_OWNER}/\${DEFAULT_GITHUB_REPO}\`;
`;
fs.writeFileSync(path.resolve(ROOT_DIR, 'cli', 'src', 'productionConfig.ts'), generatedTs, 'utf8');
fs.mkdirSync(path.resolve(ROOT_DIR, 'desktop-app', 'src'), { recursive: true });
fs.writeFileSync(path.resolve(ROOT_DIR, 'desktop-app', 'src', 'productionConfig.ts'), generatedTs, 'utf8');

// 2. Sync default production URL marker in installers, web client, and RIVALRI Android client
function replaceMarkedDefault(filePath, markerRegex, replacement) {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, 'utf8');
  if (!markerRegex.test(content)) return;
  const next = content.replace(markerRegex, replacement);
  if (next !== content) {
    fs.writeFileSync(filePath, next, 'utf8');
  }
}

replaceMarkedDefault(
  path.resolve(ROOT_DIR, 'install.ps1'),
  /(\$DefaultProductionUrl\s*=\s*)'[^']*'/g,
  `$1'${prodUrl}'`
);
replaceMarkedDefault(
  path.resolve(ROOT_DIR, 'cli', 'installer', 'irnix.ps1'),
  /(\$DefaultProductionUrl\s*=\s*)'[^']*'/g,
  `$1'${prodUrl}'`
);
replaceMarkedDefault(
  path.resolve(ROOT_DIR, 'src', 'core', 'apiClient.ts'),
  /(export const DEFAULT_RENDER_BACKEND_URL\s*=\s*)'[^']*'/g,
  `$1'${prodUrl}'`
);
replaceMarkedDefault(
  path.resolve(ROOT_DIR, 'android-app', 'app', 'src', 'main', 'java', 'com', 'irnix', 'rivalri', 'network', 'ConnectorWebSocketClient.kt'),
  /(const val DEFAULT_PRODUCTION_URL\s*=\s*)"[^"]*"/g,
  `$1"${prodUrl}"`
);

console.log(`Synced central production config -> ${prodUrl} (${owner}/${repo})`);
