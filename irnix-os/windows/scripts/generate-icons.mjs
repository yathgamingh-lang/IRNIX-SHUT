import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const WIDTH = 256;
const HEIGHT = 256;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ASSETS_DIR = path.resolve(__dirname, '../assets');

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodeRgbaPng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function encodePngWrappedIco(pngBuf) {
  const header = Buffer.alloc(22);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(1, 4);
  header[6] = 0; // 256px
  header[7] = 0; // 256px
  header[8] = 0;
  header[9] = 0;
  header.writeUInt16LE(1, 10);
  header.writeUInt16LE(32, 12);
  header.writeUInt32LE(pngBuf.length, 14);
  header.writeUInt32LE(22, 18);
  return Buffer.concat([header, pngBuf]);
}

function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function pointInPolygon(px, py, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0];
    const yi = pts[i][1];
    const xj = pts[j][0];
    const yj = pts[j][1];
    const intersect = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

const pixels = Buffer.alloc(WIDTH * HEIGHT * 4);
const hexPts = [
  [128, 30],
  [214, 79],
  [214, 177],
  [128, 226],
  [42, 177],
  [42, 79],
];
const winPanes = [
  { x1: 86, y1: 86, x2: 122, y2: 122 },
  { x1: 134, y1: 86, x2: 170, y2: 122 },
  { x1: 86, y1: 134, x2: 122, y2: 170 },
  { x1: 134, y1: 134, x2: 170, y2: 170 },
];

for (let y = 0; y < HEIGHT; y++) {
  for (let x = 0; x < WIDTH; x++) {
    const idx = (y * WIDTH + x) * 4;
    const cx = Math.max(54 - x, 0, x - (WIDTH - 55));
    const cy = Math.max(54 - y, 0, y - (HEIGHT - 55));
    const cornerDist = Math.hypot(cx, cy);
    if (cornerDist > 54.5) {
      pixels[idx + 3] = 0;
      continue;
    }

    let r = 7;
    let g = 10;
    let b = 13;

    if (cornerDist > 49.5 || x < 4 || x >= WIDTH - 4 || y < 4 || y >= HEIGHT - 4) {
      r = 20;
      g = 86;
      b = 54;
    }

    if (pointInPolygon(x, y, hexPts)) {
      r = 12;
      g = 24;
      b = 20;
    }

    let minHexDist = 999;
    for (let i = 0; i < hexPts.length; i++) {
      const a = hexPts[i];
      const c = hexPts[(i + 1) % hexPts.length];
      minHexDist = Math.min(minHexDist, distToSegment(x, y, a[0], a[1], c[0], c[1]));
    }
    if (minHexDist < 4.5) {
      r = 34;
      g = 255;
      b = 136;
    }

    // 4-pane desktop grid inside hex core
    for (let p = 0; p < winPanes.length; p++) {
      const pane = winPanes[p];
      if (x >= pane.x1 && x <= pane.x2 && y >= pane.y1 && y <= pane.y2) {
        if (p === 1) {
          // Top-right pane in IRNIX crimson accent
          r = 225;
          g = 29;
          b = 72;
        } else {
          r = 34;
          g = 255;
          b = 136;
        }
      }
    }

    pixels[idx] = r;
    pixels[idx + 1] = g;
    pixels[idx + 2] = b;
    pixels[idx + 3] = 255;
  }
}

const png = encodeRgbaPng(WIDTH, HEIGHT, pixels);
const ico = encodePngWrappedIco(png);
fs.mkdirSync(ASSETS_DIR, { recursive: true });
fs.writeFileSync(path.join(ASSETS_DIR, 'icon.png'), png);
fs.writeFileSync(path.join(ASSETS_DIR, 'icon.ico'), ico);
console.log(`Generated ${path.relative(process.cwd(), ASSETS_DIR)}/icon.png (${png.length} B) and icon.ico (${ico.length} B)`);
