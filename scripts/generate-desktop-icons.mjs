import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const WIDTH = 256;
const HEIGHT = 256;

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
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter None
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
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // ICO type
  header.writeUInt16LE(1, 4); // 1 image
  header[6] = 0; // width 256
  header[7] = 0; // height 256
  header[8] = 0; // color palette
  header[9] = 0; // reserved
  header.writeUInt16LE(1, 10); // color planes
  header.writeUInt16LE(32, 12); // bits per pixel
  header.writeUInt32LE(pngBuf.length, 14); // bytes in image
  header.writeUInt32LE(22, 18); // offset of image data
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
  [128, 32],
  [212, 80],
  [212, 176],
  [128, 224],
  [44, 176],
  [44, 80],
];
const corePts = [
  [128, 76],
  [156, 128],
  [128, 180],
  [100, 128],
];

for (let y = 0; y < HEIGHT; y++) {
  for (let x = 0; x < WIDTH; x++) {
    const idx = (y * WIDTH + x) * 4;
    // Rounded dark obsidian square card (56px corner radius)
    const cx = Math.max(56 - x, 0, x - (WIDTH - 57));
    const cy = Math.max(56 - y, 0, y - (HEIGHT - 57));
    const cornerDist = Math.hypot(cx, cy);
    if (cornerDist > 56.5) {
      pixels[idx + 3] = 0;
      continue;
    }

    let r = 8;
    let g = 9;
    let b = 9;

    // Subtle champagne-gold outer border on rounded rect
    if (cornerDist > 51 || x < 5 || x >= WIDTH - 5 || y < 5 || y >= HEIGHT - 5) {
      r = 143;
      g = 117;
      b = 69;
    }

    // Inner obsidian elevated hex fill
    if (pointInPolygon(x, y, hexPts)) {
      r = 16;
      g = 17;
      b = 18;
    }

    // Hexagon champagne gold outline (#C6A052)
    let minHexDist = 999;
    for (let i = 0; i < hexPts.length; i++) {
      const a = hexPts[i];
      const c = hexPts[(i + 1) % hexPts.length];
      minHexDist = Math.min(minHexDist, distToSegment(x, y, a[0], a[1], c[0], c[1]));
    }
    if (minHexDist < 4.5) {
      r = 198;
      g = 160;
      b = 82;
    }

    // Orbit ring (muted gold #8F7545)
    const ringDist = Math.abs(Math.hypot(x - 128, y - 128) - 44);
    if (ringDist < 3) {
      r = 143;
      g = 117;
      b = 69;
    }

    // Inner core diamond
    if (pointInPolygon(x, y, corePts)) {
      r = 38;
      g = 31;
      b = 18;
    }
    let minCoreDist = 999;
    for (let i = 0; i < corePts.length; i++) {
      const a = corePts[i];
      const c = corePts[(i + 1) % corePts.length];
      minCoreDist = Math.min(minCoreDist, distToSegment(x, y, a[0], a[1], c[0], c[1]));
    }
    if (minCoreDist < 3) {
      r = 228;
      g = 199;
      b = 131;
    }

    // Center gold highlight dot (#E4C783)
    if (Math.hypot(x - 128, y - 128) <= 12) {
      r = 228;
      g = 199;
      b = 131;
    }

    pixels[idx] = r;
    pixels[idx + 1] = g;
    pixels[idx + 2] = b;
    pixels[idx + 3] = 255;
  }
}

const png = encodeRgbaPng(WIDTH, HEIGHT, pixels);
const ico = encodePngWrappedIco(png);
const assetsDir = path.resolve(process.cwd(), 'desktop-app', 'assets');
fs.mkdirSync(assetsDir, { recursive: true });
fs.writeFileSync(path.join(assetsDir, 'icon.png'), png);
fs.writeFileSync(path.join(assetsDir, 'icon.ico'), ico);
console.log(`Generated desktop-app/assets/icon.png (${png.length} B) and icon.ico (${ico.length} B)`);
