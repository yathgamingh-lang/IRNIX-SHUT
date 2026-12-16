import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  analyzeBottlenecks,
  executeTempCleanup,
  isPathInsideSafeTempRoot,
  scanUserTempPreview,
} from '../electron/modules/performanceEngine.js';
import type { SystemTelemetry } from '../electron/modules/types.js';

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('isPathInsideSafeTempRoot strictly isolates user Temp and blocks protected system/user directories', () => {
  const safeRoot = path.resolve('/tmp/irnix-user-temp');
  assert.equal(isPathInsideSafeTempRoot(path.join(safeRoot, 'cache.tmp'), [safeRoot]), true);
  assert.equal(isPathInsideSafeTempRoot('C:\\Windows\\System32\\kernel32.dll', [safeRoot]), false);
  assert.equal(isPathInsideSafeTempRoot('C:\\Users\\Alice\\Documents\\report.docx', [safeRoot]), false);
  assert.equal(isPathInsideSafeTempRoot('C:\\Users\\Alice\\Downloads\\installer.exe', [safeRoot]), false);
  assert.equal(isPathInsideSafeTempRoot('C:\\Users\\Alice\\Desktop\\notes.txt', [safeRoot]), false);
  assert.equal(isPathInsideSafeTempRoot(path.join(safeRoot, '..', 'escape.txt'), [safeRoot]), false);
});

test('scanUserTempPreview and executeTempCleanup enforce confirmation, boundary checks, and accurate before/after byte totals', () => {
  const dir = makeTempDir('irnix-os-perf-');
  const outsideDir = makeTempDir('irnix-os-outside-');
  try {
    const tempFile1 = path.join(dir, 'a.tmp');
    const tempFile2 = path.join(dir, 'sub', 'b.log');
    const outsideFile = path.join(outsideDir, 'precious.txt');
    fs.mkdirSync(path.dirname(tempFile2), { recursive: true });
    fs.writeFileSync(tempFile1, Buffer.alloc(1200, 65));
    fs.writeFileSync(tempFile2, Buffer.alloc(800, 66));
    fs.writeFileSync(outsideFile, 'do not delete', 'utf-8');

    const preview = scanUserTempPreview({ allowedTempRoots: [dir] });
    assert.equal(preview.totalFiles, 2);
    assert.equal(preview.totalBytes, 2000);

    const blockedWithoutConfirm = executeTempCleanup([tempFile1], false, { allowedTempRoots: [dir] });
    assert.equal(blockedWithoutConfirm.ok, false);
    assert.equal(blockedWithoutConfirm.requiresConfirmation, true);
    assert.equal(fs.existsSync(tempFile1), true);

    // Attempt cleanup with 1 valid Temp file and 1 outside path
    const result = executeTempCleanup([tempFile1, outsideFile], true, { allowedTempRoots: [dir] });
    assert.equal(result.ok, true);
    assert.equal(result.beforeFiles, 2);
    assert.equal(result.beforeBytes, 2000);
    assert.equal(result.deletedFiles, 1);
    assert.equal(result.freedBytes, 1200);
    assert.equal(result.skippedCount, 1);
    assert.equal(result.afterFiles, 1);
    assert.equal(result.afterBytes, 800);
    assert.equal(fs.existsSync(outsideFile), true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(outsideDir, { recursive: true, force: true });
  }
});

test('analyzeBottlenecks computes honest severity indicators from real telemetry', () => {
  const telemetry: SystemTelemetry = {
    collectedAt: new Date().toISOString(),
    isWindows: true,
    hostname: 'TEST-PC',
    platform: 'win32',
    arch: 'x64',
    osCaption: 'Windows 11 Pro',
    osVersion: '10.0.22631',
    osBuild: 22631,
    uptimeSeconds: 3600,
    isAdmin: false,
    cpuModel: 'Test CPU',
    cpuCores: 8,
    cpuUsagePercent: 91.2,
    cpuUnavailableReason: null,
    ramTotalBytes: 16e9,
    ramUsedBytes: 14.5e9,
    ramFreeBytes: 1.5e9,
    ramUsedPercent: 90.6,
    gpuName: 'Test GPU',
    gpuDriverVersion: '1.0',
    gpuUnavailableReason: null,
    disks: [{ drive: 'C:', label: 'OS', filesystem: 'NTFS', totalBytes: 500e9, freeBytes: 40e9, usedBytes: 460e9, usedPercent: 92 }],
    disksUnavailableReason: null,
    processes: [],
    processesUnavailableReason: null,
    startupApps: Array.from({ length: 16 }, (_, i) => ({ name: `App ${i}`, command: 'app.exe', location: 'Run', user: null })),
    startupUnavailableReason: null,
    battery: { present: false, chargePercent: null, status: null, estimatedRunMinutes: null, unavailableReason: 'AC' },
    networkInterfaces: [],
  };

  const indicators = analyzeBottlenecks(telemetry, null, null);
  assert.equal(indicators.find((i) => i.id === 'cpu-load')?.severity, 'critical');
  assert.equal(indicators.find((i) => i.id === 'memory-pressure')?.severity, 'critical');
  assert.equal(indicators.find((i) => i.id === 'disk-headroom')?.severity, 'critical');
  assert.equal(indicators.find((i) => i.id === 'startup-surface')?.severity, 'attention');
  assert.equal(indicators.find((i) => i.id === 'backup-readiness')?.severity, 'attention');
});
