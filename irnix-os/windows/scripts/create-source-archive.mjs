import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from '../../../node_modules/jszip/lib/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WIN_ROOT = path.resolve(__dirname, '..');
const OUT_ZIP = path.join(WIN_ROOT, 'IRNIX-OS-Windows-Source.zip');

const SKIP_DIRS = new Set(['node_modules', 'dist', 'dist-electron', 'release', '.git']);

async function main() {
  const zip = new JSZip();
  let fileCount = 0;

  const walk = (dir) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue;
        walk(fullPath);
      } else if (entry.isFile()) {
        if (entry.name.endsWith('.zip')) continue;
        const rel = path.relative(WIN_ROOT, fullPath).replace(/\\/g, '/');
        zip.file(`irnix-os/windows/${rel}`, fs.readFileSync(fullPath));
        fileCount += 1;
      }
    }
  };

  walk(WIN_ROOT);

  const buf = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 9 },
  });
  fs.writeFileSync(OUT_ZIP, buf);
  console.log(`Created ${path.relative(process.cwd(), OUT_ZIP)} with ${fileCount} files (${buf.length} bytes).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
