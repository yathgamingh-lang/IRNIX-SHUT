import crypto from 'node:crypto';
import type { StaticBinaryAnalysis } from '../core/types.ts';

export const MAX_STATIC_BINARY_BYTES = 10 * 1024 * 1024;

export function isForbiddenReverseEngineeringRequest(prompt: string): string | null {
  const normalized = prompt.toLowerCase().replace(/[_-]+/g, ' ');
  if (
    /\b(crack|cracked|keygen|bypass\s+drm|remove\s+license|pirat(?:e|ed|ing)|piracy|steal\s+token|ransomware|trojan|keylogger|exploit\s+payload|inject\s+malware)\b/.test(
      normalized
    )
  ) {
    return 'Blocked by IRNIX Security Policy: Reverse engineering tools are restricted to authorized static binary inspection, open-source auditing, and debugging—never DRM/license bypass or malicious tampering.';
  }
  return null;
}

function computeShannonEntropy(buf: Buffer): number {
  if (buf.length === 0) return 0;
  const counts = new Uint32Array(256);
  const sampleLen = Math.min(buf.length, 512 * 1024);
  for (let i = 0; i < sampleLen; i++) {
    counts[buf[i]]++;
  }
  let entropy = 0;
  for (let i = 0; i < 256; i++) {
    if (counts[i] === 0) continue;
    const p = counts[i] / sampleLen;
    entropy -= p * Math.log2(p);
  }
  return Math.round(entropy * 1000) / 1000;
}

function extractAsciiStrings(buf: Buffer, minLen = 5, maxCount = 60): string[] {
  const results: string[] = [];
  const seen = new Set<string>();
  const scanLimit = Math.min(buf.length, 256 * 1024);
  let current = '';

  for (let i = 0; i < scanLimit; i++) {
    const b = buf[i];
    if (b >= 32 && b <= 126) {
      current += String.fromCharCode(b);
    } else {
      if (current.length >= minLen && !seen.has(current)) {
        seen.add(current);
        results.push(current);
        if (results.length >= maxCount) break;
      }
      current = '';
    }
  }
  if (current.length >= minLen && !seen.has(current) && results.length < maxCount) {
    results.push(current);
  }
  return results;
}

function detectDllReferences(buf: Buffer): string[] {
  const text = buf.subarray(0, Math.min(buf.length, 512 * 1024)).toString('latin1');
  const matches = text.match(/[A-Za-z0-9_.-]{2,40}\.(?:dll|DLL|sys|SYS|ocx|OCX)\b/g) || [];
  const unique = Array.from(new Set(matches.map((m) => m.toUpperCase())));
  return unique.slice(0, 30);
}

export function analyzeStaticBinary(fileName: string, buffer: Buffer): StaticBinaryAnalysis {
  if (buffer.length > MAX_STATIC_BINARY_BYTES) {
    throw new Error(`Binary payload exceeds the ${MAX_STATIC_BINARY_BYTES} byte static inspection limit.`);
  }
  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  const entropy = computeShannonEntropy(buffer);
  const stringsSample = extractAsciiStrings(buffer, 5, 45);
  const importedDlls = detectDllReferences(buffer);
  const notes: string[] = [];

  if (entropy > 7.2) {
    notes.push('High Shannon entropy (>7.2) suggests compressed resources, embedded archives, or packed payload sections.');
  } else if (entropy > 5.0) {
    notes.push('Moderate entropy typical of compiled native machine code and string tables.');
  } else {
    notes.push('Low entropy typical of plain text scripts, headers, or lightly populated sections.');
  }

  // Check PE32 / PE32+ ("MZ" header + e_lfanew -> "PE\0\0")
  if (buffer.length >= 0x40 && buffer[0] === 0x4d && buffer[1] === 0x5a) {
    const peOffset = buffer.readUInt32LE(0x3c);
    if (
      peOffset + 24 < buffer.length &&
      buffer[peOffset] === 0x50 &&
      buffer[peOffset + 1] === 0x45 &&
      buffer[peOffset + 2] === 0x00 &&
      buffer[peOffset + 3] === 0x00
    ) {
      const machine = buffer.readUInt16LE(peOffset + 4);
      const numberOfSections = buffer.readUInt16LE(peOffset + 6);
      const sizeOfOptionalHeader = buffer.readUInt16LE(peOffset + 20);
      const optStart = peOffset + 24;
      const optMagic = optStart + 2 <= buffer.length ? buffer.readUInt16LE(optStart) : 0;

      const archMap: Record<number, string> = {
        0x014c: 'x86 (i386)',
        0x8664: 'x64 (AMD64)',
        0xaa64: 'ARM64',
      };
      const format: StaticBinaryAnalysis['format'] = optMagic === 0x20b ? 'PE32+' : 'PE32';
      let entryPointHex = 'N/A';
      let subsystem = 'Unknown';

      if (optStart + 70 <= buffer.length) {
        const entryRva = buffer.readUInt32LE(optStart + 16);
        entryPointHex = `0x${entryRva.toString(16).toUpperCase()}`;
        const subVal = buffer.readUInt16LE(optStart + 68);
        subsystem =
          subVal === 2
            ? 'Windows GUI'
            : subVal === 3
            ? 'Windows Console (CUI)'
            : subVal === 1
            ? 'Native Subsystem'
            : `Subsystem ${subVal}`;
      }

      const sections: StaticBinaryAnalysis['sections'] = [];
      const secTableStart = optStart + sizeOfOptionalHeader;
      for (let i = 0; i < Math.min(numberOfSections, 16); i++) {
        const off = secTableStart + i * 40;
        if (off + 40 > buffer.length) break;
        const rawName = buffer.subarray(off, off + 8).toString('utf8').replace(/\0/g, '') || `.sec${i}`;
        const virtualSize = buffer.readUInt32LE(off + 8);
        const rawSize = buffer.readUInt32LE(off + 16);
        const characteristics = buffer.readUInt32LE(off + 36);
        const flags = [
          characteristics & 0x20000000 ? 'EXEC' : '',
          characteristics & 0x40000000 ? 'READ' : '',
          characteristics & 0x80000000 ? 'WRITE' : '',
        ]
          .filter(Boolean)
          .join('|');
        sections.push({ name: rawName, virtualSize, rawSize, flags: flags || 'DATA' });
      }

      notes.push(`Verified Windows ${format} header with ${sections.length} mapped PE section(s).`);

      return {
        fileName,
        sizeBytes: buffer.length,
        sha256,
        entropy,
        format,
        architecture: archMap[machine] || `Machine 0x${machine.toString(16)}`,
        subsystem,
        entryPointHex,
        sections,
        importedDlls,
        stringsSample,
        notes,
      };
    }
  }

  // Check ELF magic (0x7f 'E' 'L' 'F')
  if (buffer.length >= 20 && buffer[0] === 0x7f && buffer[1] === 0x45 && buffer[2] === 0x4c && buffer[3] === 0x46) {
    const bits = buffer[4] === 2 ? '64-bit' : '32-bit';
    return {
      fileName,
      sizeBytes: buffer.length,
      sha256,
      entropy,
      format: 'ELF',
      architecture: `ELF ${bits}`,
      sections: [],
      importedDlls,
      stringsSample,
      notes: [...notes, 'Detected Linux/POSIX ELF executable header.'],
    };
  }

  const isLikelyText = /\.(ts|tsx|js|mjs|cjs|py|ps1|json|md|txt|c|cpp|h|rs|go)$/i.test(fileName);
  return {
    fileName,
    sizeBytes: buffer.length,
    sha256,
    entropy,
    format: isLikelyText ? 'SCRIPT_OR_SOURCE' : 'UNKNOWN_BINARY',
    architecture: isLikelyText ? 'Source / Script Text' : 'Raw Binary Blob',
    sections: [],
    importedDlls,
    stringsSample,
    notes,
  };
}
