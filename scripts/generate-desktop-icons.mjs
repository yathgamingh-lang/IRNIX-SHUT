import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const WIDTH = 256;
const HEIGHT = 256;
const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..');
const assetsDir = path.join(repoRoot, 'desktop-app', 'assets');

function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) {
    c ^= byte;
    for (let bit = 0; bit < 8; bit++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const typeBytes = Buffer.from(type, 'ascii');
  const crcInput = Buffer.concat([typeBytes, data]);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(crcInput));
  return Buffer.concat([length, typeBytes, data, checksum]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  return Buffer.concat([signature, pngChunk('IHDR', header), pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })), pngChunk('IEND', Buffer.alloc(0))]);
}

function wrapPngAsIco(png) {
  const header = Buffer.alloc(22);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(1, 4);
  header.writeUInt16LE(1, 10);
  header.writeUInt16LE(32, 12);
  header.writeUInt32LE(png.length, 14);
  header.writeUInt32LE(22, 18);
  return Buffer.concat([header, png]);
}

function distanceToSegment(px, py, [x1, y1], [x2, y2]) {
  const dx = x2 - x1, dy = y2 - y1;
  const length = dx * dx + dy * dy;
  const t = length ? Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / length)) : 0;
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function insidePolygon(x, y, points) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i], [xj, yj] = points[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-9) + xi) inside = !inside;
  }
  return inside;
}

const rgba = Buffer.alloc(WIDTH * HEIGHT * 4);
const hex = [[128, 32], [212, 80], [212, 176], [128, 224], [44, 176], [44, 80]];
const diamond = [[128, 76], [156, 128], [128, 180], [100, 128]];
for (let y = 0; y < HEIGHT; y++) {
  for (let x = 0; x < WIDTH; x++) {
    const i = (y * WIDTH + x) * 4;
    const cx = Math.max(56 - x, 0, x - 199);
    const cy = Math.max(56 - y, 0, y - 199);
    if (Math.hypot(cx, cy) > 56.5) continue;
    let color = [6, 9, 8, 255];
    if (x < 5 || x > 250 || y < 5 || y > 250) color = [16, 56, 34, 255];
    if (insidePolygon(x, y, hex)) color = [11, 26, 18, 255];
    const hexEdge = Math.min(...hex.map((point, n) => distanceToSegment(x, y, point, hex[(n + 1) % hex.length])));
    if (hexEdge < 4.5) color = [74, 222, 128, 255];
    if (Math.abs(Math.hypot(x - 128, y - 128) - 44) < 3) color = [34, 197, 94, 255];
    if (insidePolygon(x, y, diamond)) color = [18, 72, 42, 255];
    const diamondEdge = Math.min(...diamond.map((point, n) => distanceToSegment(x, y, point, diamond[(n + 1) % diamond.length])));
    if (diamondEdge < 3 || Math.hypot(x - 128, y - 128) <= 12) color = [74, 222, 128, 255];
    rgba.set(color, i);
  }
}

const png = encodePng(WIDTH, HEIGHT, rgba);
fs.mkdirSync(assetsDir, { recursive: true });
fs.writeFileSync(path.join(assetsDir, 'icon.png'), png);
fs.writeFileSync(path.join(assetsDir, 'icon.ico'), wrapPngAsIco(png));
console.log(`Generated CAPITAL app icons in ${assetsDir}`);
