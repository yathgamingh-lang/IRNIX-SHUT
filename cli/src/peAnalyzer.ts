import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface CliBinaryReport {
  fileName: string;
  sizeBytes: number;
  sha256: string;
  entropy: number;
  format: 'PE32' | 'PE32+' | 'ELF' | 'SCRIPT_OR_SOURCE' | 'UNKNOWN_BINARY';
  architecture: string;
  subsystem?: string;
  entryPointHex?: string;
  sections: Array<{ name: string; virtualSize: number; rawSize: number; flags: string }>;
  importedDlls: string[];
  stringsSample: string[];
}

export function isDisallowedInspectionInput(input: string): string | null {
  if (/(\bcrack\b|keygen|bypass\s*(drm|license|activation)|patch\s*license|steal\s*credential)/i.test(input)) {
    return 'Refused: DRM/license circumvention and credential theft are strictly prohibited.';
  }
  return null;
}

export function inspectBinaryBuffer(fileName: string, buffer: Buffer): CliBinaryReport {
  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');

  const counts = new Uint32Array(256);
  for (let i = 0; i < buffer.length; i++) counts[buffer[i]]++;
  let entropy = 0;
  if (buffer.length > 0) {
    for (let i = 0; i < 256; i++) {
      if (counts[i] === 0) continue;
      const p = counts[i] / buffer.length;
      entropy -= p * Math.log2(p);
    }
  }
  const roundedEntropy = Number(entropy.toFixed(3));

  const stringsSample: string[] = [];
  const dllSet = new Set<string>();
  let cur = '';
  for (let i = 0; i < Math.min(buffer.length, 512 * 1024); i++) {
    const ch = buffer[i];
    if (ch >= 32 && ch <= 126) {
      cur += String.fromCharCode(ch);
    } else {
      if (cur.length >= 5) {
        if (stringsSample.length < 25) stringsSample.push(cur.slice(0, 100));
        if (/^[a-zA-Z0-9._-]+\.(dll|so|dylib)$/i.test(cur)) dllSet.add(cur);
      }
      cur = '';
    }
  }

  if (buffer.length >= 64 && buffer[0] === 0x4d && buffer[1] === 0x5a) {
    const peOff = buffer.readUInt32LE(0x3c);
    if (peOff + 24 < buffer.length && buffer.toString('ascii', peOff, peOff + 4) === 'PE\0\0') {
      const machine = buffer.readUInt16LE(peOff + 4);
      const numSec = buffer.readUInt16LE(peOff + 6);
      const optSize = buffer.readUInt16LE(peOff + 20);
      const optOff = peOff + 24;
      const magic = optOff + 2 <= buffer.length ? buffer.readUInt16LE(optOff) : 0;
      const format = magic === 0x20b ? 'PE32+' : 'PE32';
      const entryRva = optOff + 20 <= buffer.length ? buffer.readUInt32LE(optOff + 16) : 0;
      const subOff = optOff + 68;
      const subVal = subOff + 2 <= buffer.length ? buffer.readUInt16LE(subOff) : 0;
      const sections: CliBinaryReport['sections'] = [];
      let secOff = optOff + optSize;
      for (let i = 0; i < Math.min(numSec, 16) && secOff + 40 <= buffer.length; i++) {
        const name = buffer.toString('ascii', secOff, secOff + 8).replace(/\0/g, '').trim() || '.sec';
        sections.push({
          name,
          virtualSize: buffer.readUInt32LE(secOff + 8),
          rawSize: buffer.readUInt32LE(secOff + 16),
          flags: `0x${buffer.readUInt32LE(secOff + 36).toString(16)}`,
        });
        secOff += 40;
      }
      return {
        fileName,
        sizeBytes: buffer.length,
        sha256,
        entropy: roundedEntropy,
        format,
        architecture: machine === 0x8664 ? 'x86_64' : machine === 0x014c ? 'x86' : `0x${machine.toString(16)}`,
        subsystem: subVal === 3 ? 'Windows Console (CUI)' : subVal === 2 ? 'Windows GUI' : `Subsystem ${subVal}`,
        entryPointHex: `0x${entryRva.toString(16)}`,
        sections,
        importedDlls: Array.from(dllSet),
        stringsSample,
      };
    }
  }

  return {
    fileName,
    sizeBytes: buffer.length,
    sha256,
    entropy: roundedEntropy,
    format: 'UNKNOWN_BINARY',
    architecture: 'Unknown / Script',
    sections: [],
    importedDlls: Array.from(dllSet),
    stringsSample,
  };
}

export function inspectBinaryFile(targetPath: string): CliBinaryReport {
  const abs = path.resolve(targetPath);
  const blocked = isDisallowedInspectionInput(abs);
  if (blocked) throw new Error(blocked);
  const buf = fs.readFileSync(abs);
  return inspectBinaryBuffer(path.basename(abs), buf);
}
