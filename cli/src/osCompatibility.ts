import os from 'node:os';

export interface OsCompatibilityReport {
  platform: string;
  release: string;
  architecture: string;
  totalMemoryGb: number;
  compatible: boolean;
  notes: string[];
}

/**
 * Lightweight, read-only preflight. The real installer must perform full
 * CPU/GPU/storage/dependency checks before making any system changes.
 */
export function getOsCompatibilityReport(): OsCompatibilityReport {
  const platform = os.platform();
  const architecture = os.arch();
  const totalMemoryGb = Math.round((os.totalmem() / 1024 ** 3) * 10) / 10;
  const notes: string[] = [];
  const isWindows = platform === 'win32';
  const is64Bit = architecture === 'x64' || architecture === 'arm64';
  const enoughMemory = totalMemoryGb >= 4;

  if (!isWindows) notes.push('IRNIX OS currently supports Windows only.');
  if (!is64Bit) notes.push('A 64-bit Windows architecture is required.');
  if (!enoughMemory) notes.push('At least 4 GB RAM is recommended for the initial release.');
  if (isWindows && is64Bit && enoughMemory) {
    notes.push('Basic platform and memory checks passed. Full compatibility validation is still required.');
  }

  return {
    platform,
    release: os.release(),
    architecture,
    totalMemoryGb,
    compatible: isWindows && is64Bit && enoughMemory,
    notes,
  };
}
