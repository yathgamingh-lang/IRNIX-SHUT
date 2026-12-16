import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  BottleneckIndicator,
  CleanupResult,
  SystemTelemetry,
  TempFileEntry,
  TempScanPreview,
} from './types.js';

export interface PerformanceDeps {
  allowedTempRoots?: string[];
  env?: NodeJS.ProcessEnv;
  maxPreviewFiles?: number;
}

const PROTECTED_SEGMENTS = [
  '\\windows\\',
  '/windows/',
  '\\system32\\',
  '/system32/',
  '\\winsxs\\',
  '/winsxs/',
  '\\program files\\',
  '/program files/',
  '\\program files (x86)\\',
  '/program files (x86)/',
  '\\documents\\',
  '/documents/',
  '\\downloads\\',
  '/downloads/',
  '\\desktop\\',
  '/desktop/',
];

export function resolveSafeTempRoots(deps: PerformanceDeps = {}): string[] {
  if (deps.allowedTempRoots && deps.allowedTempRoots.length > 0) {
    return Array.from(new Set(deps.allowedTempRoots.map((r) => path.resolve(r))));
  }
  const env = deps.env ?? process.env;
  const candidates: string[] = [];
  if (env.TEMP) candidates.push(env.TEMP);
  if (env.TMP) candidates.push(env.TMP);
  if (env.LOCALAPPDATA) candidates.push(path.join(env.LOCALAPPDATA, 'Temp'));
  if (candidates.length === 0) candidates.push(os.tmpdir());
  return Array.from(new Set(candidates.map((p) => path.resolve(p))));
}

export function isPathInsideSafeTempRoot(candidatePath: string, allowedRoots: string[]): boolean {
  const resolved = path.resolve(candidatePath);
  const lower = resolved.toLowerCase() + path.sep;

  if (PROTECTED_SEGMENTS.some((seg) => lower.includes(seg))) {
    return false;
  }

  for (const root of allowedRoots) {
    const resolvedRoot = path.resolve(root);
    if (resolved === resolvedRoot) continue;
    if (resolved.startsWith(resolvedRoot + path.sep)) {
      return true;
    }
  }
  return false;
}

export function analyzeBottlenecks(
  telemetry: SystemTelemetry,
  tempPreview: TempScanPreview | null,
  lastBackupIso: string | null
): BottleneckIndicator[] {
  const indicators: BottleneckIndicator[] = [];

  if (telemetry.cpuUsagePercent !== null) {
    const cpu = telemetry.cpuUsagePercent;
    indicators.push({
      id: 'cpu-load',
      category: 'cpu',
      severity: cpu >= 85 ? 'critical' : cpu >= 65 ? 'attention' : 'healthy',
      title: 'Processor Load',
      summary:
        cpu >= 85
          ? 'Sustained high CPU load detected; inspect active processes in Control Center.'
          : cpu >= 65
            ? 'Moderate CPU demand across active background tasks.'
            : 'CPU utilization is within healthy operating headroom.',
      metricValue: `${cpu}%`,
    });
  }

  indicators.push({
    id: 'memory-pressure',
    category: 'memory',
    severity:
      telemetry.ramUsedPercent >= 88
        ? 'critical'
        : telemetry.ramUsedPercent >= 75
          ? 'attention'
          : 'healthy',
    title: 'Memory Utilization',
    summary:
      telemetry.ramUsedPercent >= 88
        ? 'Memory pressure is high; closing unused heavy apps will improve responsiveness.'
        : telemetry.ramUsedPercent >= 75
          ? 'Memory usage is elevated across current workspace apps.'
          : 'RAM headroom is healthy for multitasking.',
    metricValue: `${telemetry.ramUsedPercent}%`,
  });

  const maxDisk = telemetry.disks.reduce((acc, d) => Math.max(acc, d.usedPercent), 0);
  if (telemetry.disks.length > 0) {
    indicators.push({
      id: 'disk-headroom',
      category: 'disk',
      severity: maxDisk >= 90 ? 'critical' : maxDisk >= 80 ? 'attention' : 'healthy',
      title: 'Primary Storage Headroom',
      summary:
        maxDisk >= 90
          ? 'A local volume has less than 10% free space remaining.'
          : maxDisk >= 80
            ? 'Volume utilization above 80%; consider reviewing user Temp files or large archives.'
            : 'Local fixed storage volumes have adequate free space.',
      metricValue: `${maxDisk}% max used`,
    });
  }

  indicators.push({
    id: 'startup-surface',
    category: 'startup',
    severity:
      telemetry.startupApps.length >= 15
        ? 'attention'
        : 'healthy',
    title: 'Windows Startup Surface',
    summary:
      telemetry.startupApps.length >= 15
        ? `${telemetry.startupApps.length} login startup entries found; review unnecessary entries in Windows Startup Apps.`
        : `${telemetry.startupApps.length} Windows login startup entries detected.`,
    metricValue: `${telemetry.startupApps.length} entries`,
  });

  if (tempPreview) {
    const mb = Number((tempPreview.totalBytes / (1024 * 1024)).toFixed(1));
    indicators.push({
      id: 'temp-footprint',
      category: 'temp',
      severity: mb >= 500 ? 'attention' : 'healthy',
      title: 'User Temp Cache',
      summary: `${tempPreview.totalFiles} cleanable file(s) scanned inside user-scoped Temp paths only.`,
      metricValue: `${mb} MB`,
    });
  }

  let backupSeverity: BottleneckIndicator['severity'] = 'healthy';
  let backupSummary = 'IRNIX OS configuration backup is recent.';
  let backupMetric = 'Verified';
  if (!lastBackupIso) {
    backupSeverity = 'attention';
    backupSummary = 'No IRNIX configuration backup created yet; create one before making desktop changes.';
    backupMetric = 'None';
  } else {
    const ageDays = (Date.now() - Date.parse(lastBackupIso)) / (1000 * 60 * 60 * 24);
    if (Number.isFinite(ageDays) && ageDays > 14) {
      backupSeverity = 'attention';
      backupSummary = `Last IRNIX backup is ${Math.floor(ageDays)} days old.`;
      backupMetric = `${Math.floor(ageDays)}d ago`;
    } else {
      backupMetric = Number.isFinite(ageDays) ? `${Math.max(0, Math.floor(ageDays))}d ago` : 'Ready';
    }
  }
  indicators.push({
    id: 'backup-readiness',
    category: 'backup',
    severity: backupSeverity,
    title: 'Backup Readiness',
    summary: backupSummary,
    metricValue: backupMetric,
  });

  return indicators;
}

export function scanUserTempPreview(deps: PerformanceDeps = {}): TempScanPreview {
  const allowedRoots = resolveSafeTempRoots(deps);
  const maxPreview = deps.maxPreviewFiles ?? 300;
  const files: TempFileEntry[] = [];
  let totalFiles = 0;
  let totalBytes = 0;
  let skippedLockedOrProtected = 0;

  const walk = (dir: string, depth: number) => {
    if (depth > 4) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      skippedLockedOrProtected += 1;
      return;
    }
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (!isPathInsideSafeTempRoot(fullPath, allowedRoots)) {
        skippedLockedOrProtected += 1;
        continue;
      }
      try {
        const lstat = fs.lstatSync(fullPath);
        if (lstat.isSymbolicLink()) {
          skippedLockedOrProtected += 1;
          continue;
        }
        if (lstat.isDirectory()) {
          walk(fullPath, depth + 1);
        } else if (lstat.isFile()) {
          totalFiles += 1;
          totalBytes += lstat.size;
          if (files.length < maxPreview) {
            files.push({
              path: fullPath,
              sizeBytes: lstat.size,
              modifiedAt: lstat.mtime.toISOString(),
              category: 'user-temp',
            });
          }
        }
      } catch {
        skippedLockedOrProtected += 1;
      }
    }
  };

  for (const root of allowedRoots) {
    if (fs.existsSync(root)) {
      walk(root, 0);
    }
  }

  return {
    previewId: `scan-${crypto.randomBytes(6).toString('hex')}`,
    scannedAt: new Date().toISOString(),
    allowedRoots,
    totalFiles,
    totalBytes,
    skippedLockedOrProtected,
    files,
    truncated: totalFiles > files.length,
    notice:
      'Scope strictly limited to user Temp folders (%TEMP%, %LOCALAPPDATA%\\Temp). System files, Documents, Downloads, and Desktop are never scanned or deleted.',
  };
}

export function executeTempCleanup(
  candidatePaths: string[] | null,
  confirmed: boolean,
  deps: PerformanceDeps = {}
): CleanupResult {
  const allowedRoots = resolveSafeTempRoots(deps);
  const beforeScan = scanUserTempPreview(deps);

  if (!confirmed) {
    return {
      ok: false,
      requiresConfirmation: true,
      beforeFiles: beforeScan.totalFiles,
      beforeBytes: beforeScan.totalBytes,
      deletedFiles: 0,
      freedBytes: 0,
      skippedCount: 0,
      errors: [],
      afterFiles: beforeScan.totalFiles,
      afterBytes: beforeScan.totalBytes,
      message: 'Explicit user confirmation is required before deleting user Temp files.',
    };
  }

  const targets =
    candidatePaths && candidatePaths.length > 0
      ? candidatePaths
      : beforeScan.files.map((f) => f.path);

  let deletedFiles = 0;
  let freedBytes = 0;
  let skippedCount = 0;
  const errors: Array<{ path: string; reason: string }> = [];

  for (const target of targets) {
    const resolved = path.resolve(target);
    if (!isPathInsideSafeTempRoot(resolved, allowedRoots)) {
      skippedCount += 1;
      errors.push({ path: resolved, reason: 'Blocked: path outside safe user Temp boundary.' });
      continue;
    }
    try {
      const stat = fs.lstatSync(resolved);
      if (stat.isSymbolicLink() || !stat.isFile()) {
        skippedCount += 1;
        continue;
      }
      const size = stat.size;
      fs.unlinkSync(resolved);
      deletedFiles += 1;
      freedBytes += size;
    } catch (err) {
      skippedCount += 1;
      errors.push({
        path: resolved,
        reason: err instanceof Error ? err.message : 'File locked or inaccessible.',
      });
    }
  }

  const afterScan = scanUserTempPreview(deps);

  return {
    ok: true,
    beforeFiles: beforeScan.totalFiles,
    beforeBytes: beforeScan.totalBytes,
    deletedFiles,
    freedBytes,
    skippedCount,
    errors,
    afterFiles: afterScan.totalFiles,
    afterBytes: afterScan.totalBytes,
    message: `Removed ${deletedFiles} user Temp file(s), reclaiming ${(freedBytes / (1024 * 1024)).toFixed(2)} MB.${skippedCount > 0 ? ` ${skippedCount} locked or protected item(s) safely skipped.` : ''}`,
  };
}
