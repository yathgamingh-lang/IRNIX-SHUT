import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  BackupFileEntry,
  BackupManifest,
  BackupVerifyResult,
  RestorePreview,
  RestoreResult,
} from './types.js';

export const BACKUP_SCOPE_DISCLAIMER =
  'IRNIX OS backups capture IRNIX-managed preferences, Windhawk configuration files, and Rainmeter settings only. This is not a full Windows OS image or Windows System Restore point.';

export interface BackupSourceItem {
  sourcePath: string;
  category: BackupFileEntry['category'];
}

export interface CreateBackupOptions {
  label: string;
  kind?: BackupManifest['kind'];
  appVersion: string;
  sources: BackupSourceItem[];
}

export interface RestoreExecutionOptions {
  writeFileFn?: (targetPath: string, data: Buffer) => void;
}

const BACKUP_ID_REGEX = /^[a-zA-Z0-9_-]{6,80}$/;

export function computeSha256(data: Buffer | string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function makeRelativeArchivePath(category: BackupFileEntry['category'], sourcePath: string, index: number): string {
  const baseName = path.basename(sourcePath).replace(/[^a-zA-Z0-9._-]/g, '_') || `file_${index}`;
  return `${category}/${String(index + 1).padStart(2, '0')}-${baseName}`;
}

export interface BackupManager {
  readonly backupsDir: string;
  createBackup(options: CreateBackupOptions): BackupManifest;
  listBackups(): BackupManifest[];
  getManifest(backupId: string): BackupManifest | null;
  verifyBackup(backupId: string): BackupVerifyResult;
  previewRestore(backupId: string): RestorePreview | null;
  restoreBackup(
    backupId: string,
    confirmed: boolean,
    execOptions?: RestoreExecutionOptions
  ): RestoreResult;
}

function defaultWriteTargetFile(targetPath: string, data: Buffer): void {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, data);
  fs.renameSync(tmpPath, targetPath);
}

export function createBackupManager(backupsDir: string): BackupManager {
  fs.mkdirSync(backupsDir, { recursive: true });

  const resolveBackupDir = (backupId: string): string => {
    if (!BACKUP_ID_REGEX.test(backupId)) {
      throw new Error('Invalid backup identifier.');
    }
    const resolvedRoot = path.resolve(backupsDir);
    const dir = path.resolve(resolvedRoot, backupId);
    if (!dir.startsWith(resolvedRoot + path.sep)) {
      throw new Error('Backup path traversal blocked.');
    }
    return dir;
  };

  const getManifest = (backupId: string): BackupManifest | null => {
    try {
      const dir = resolveBackupDir(backupId);
      const manifestPath = path.join(dir, 'manifest.json');
      if (!fs.existsSync(manifestPath)) return null;
      return JSON.parse(fs.readFileSync(manifestPath, 'utf-8')) as BackupManifest;
    } catch {
      return null;
    }
  };

  const createBackup = (options: CreateBackupOptions): BackupManifest => {
    const kind = options.kind ?? 'manual';
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupId = `${kind}-${stamp}-${crypto.randomBytes(3).toString('hex')}`;
    const backupDir = resolveBackupDir(backupId);
    const payloadDir = path.join(backupDir, 'payload');
    fs.mkdirSync(payloadDir, { recursive: true });

    const seenSourcePaths = new Set<string>();
    const files: BackupFileEntry[] = [];
    let totalBytes = 0;

    options.sources.forEach((src) => {
      const resolvedSrc = path.resolve(src.sourcePath);
      if (seenSourcePaths.has(resolvedSrc)) return;
      seenSourcePaths.add(resolvedSrc);
      if (!fs.existsSync(resolvedSrc)) return;
      const stat = fs.statSync(resolvedSrc);
      if (!stat.isFile()) return;

      const data = fs.readFileSync(resolvedSrc);
      const sha256 = computeSha256(data);
      const relativePath = makeRelativeArchivePath(src.category, resolvedSrc, files.length);
      const destPayloadPath = path.join(payloadDir, relativePath);
      fs.mkdirSync(path.dirname(destPayloadPath), { recursive: true });
      fs.writeFileSync(destPayloadPath, data);

      totalBytes += data.length;
      files.push({
        relativePath,
        sourcePath: resolvedSrc,
        category: src.category,
        sizeBytes: data.length,
        sha256,
      });
    });

    const manifest: BackupManifest = {
      backupId,
      label: options.label.trim().slice(0, 120) || 'IRNIX OS Configuration Snapshot',
      createdAt: new Date().toISOString(),
      appVersion: options.appVersion,
      platform: process.platform,
      kind,
      scopeDisclaimer: BACKUP_SCOPE_DISCLAIMER,
      totalFiles: files.length,
      totalBytes,
      files,
    };

    const manifestPath = path.join(backupDir, 'manifest.json');
    const tmpManifest = `${manifestPath}.tmp`;
    fs.writeFileSync(tmpManifest, JSON.stringify(manifest, null, 2), 'utf-8');
    fs.renameSync(tmpManifest, manifestPath);
    return manifest;
  };

  const listBackups = (): BackupManifest[] => {
    if (!fs.existsSync(backupsDir)) return [];
    const dirs = fs.readdirSync(backupsDir, { withFileTypes: true });
    const manifests: BackupManifest[] = [];
    for (const d of dirs) {
      if (!d.isDirectory() || !BACKUP_ID_REGEX.test(d.name)) continue;
      const m = getManifest(d.name);
      if (m) manifests.push(m);
    }
    return manifests.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  };

  const verifyBackup = (backupId: string): BackupVerifyResult => {
    const manifest = getManifest(backupId);
    if (!manifest) {
      return {
        backupId,
        valid: false,
        checkedFiles: 0,
        mismatchedFiles: [],
        missingFiles: ['manifest.json'],
        message: 'Backup manifest not found or unreadable.',
      };
    }

    const backupDir = resolveBackupDir(backupId);
    const payloadDir = path.join(backupDir, 'payload');
    const mismatchedFiles: string[] = [];
    const missingFiles: string[] = [];

    for (const file of manifest.files) {
      const payloadFile = path.resolve(payloadDir, file.relativePath);
      if (!payloadFile.startsWith(path.resolve(payloadDir) + path.sep) || !fs.existsSync(payloadFile)) {
        missingFiles.push(file.relativePath);
        continue;
      }
      const actualHash = computeSha256(fs.readFileSync(payloadFile));
      if (actualHash !== file.sha256) {
        mismatchedFiles.push(file.relativePath);
      }
    }

    const valid = missingFiles.length === 0 && mismatchedFiles.length === 0;
    return {
      backupId,
      valid,
      checkedFiles: manifest.files.length,
      mismatchedFiles,
      missingFiles,
      message: valid
        ? `SHA-256 verification passed for ${manifest.files.length} backed-up file(s).`
        : `Integrity failure: ${missingFiles.length} missing, ${mismatchedFiles.length} checksum mismatch(es).`,
    };
  };

  const previewRestore = (backupId: string): RestorePreview | null => {
    const manifest = getManifest(backupId);
    if (!manifest) return null;
    const verification = verifyBackup(backupId);
    return {
      backupId: manifest.backupId,
      label: manifest.label,
      createdAt: manifest.createdAt,
      verified: verification.valid,
      verifyMessage: verification.message,
      scopeDisclaimer: manifest.scopeDisclaimer,
      items: manifest.files.map((f) => ({
        relativePath: f.relativePath,
        targetPath: f.sourcePath,
        category: f.category,
        existsCurrently: fs.existsSync(f.sourcePath),
        sizeBytes: f.sizeBytes,
        sha256: f.sha256,
      })),
    };
  };

  const restoreBackup = (
    backupId: string,
    confirmed: boolean,
    execOptions: RestoreExecutionOptions = {}
  ): RestoreResult => {
    const manifest = getManifest(backupId);
    if (!manifest) {
      return {
        ok: false,
        backupId,
        preRestoreBackupId: null,
        restoredCount: 0,
        rolledBack: false,
        rollbackDetails: null,
        errors: ['Backup manifest not found.'],
        message: 'Cannot restore: backup was not found.',
      };
    }

    if (!confirmed) {
      return {
        ok: false,
        requiresConfirmation: true,
        backupId,
        preRestoreBackupId: null,
        restoredCount: 0,
        rolledBack: false,
        rollbackDetails: null,
        errors: [],
        message: `Confirmation required before restoring backup "${manifest.label}".`,
      };
    }

    const verification = verifyBackup(backupId);
    if (!verification.valid) {
      return {
        ok: false,
        backupId,
        preRestoreBackupId: null,
        restoredCount: 0,
        rolledBack: false,
        rollbackDetails: null,
        errors: [verification.message],
        message: `Restore aborted: ${verification.message}`,
      };
    }

    // Create automatic pre-restore snapshot for rollback safety
    const preRestoreSnapshot = createBackup({
      label: `Auto pre-restore before "${manifest.label}"`,
      kind: 'pre-restore',
      appVersion: manifest.appVersion,
      sources: manifest.files.map((f) => ({ sourcePath: f.sourcePath, category: f.category })),
    });

    const backupDir = resolveBackupDir(backupId);
    const payloadDir = path.join(backupDir, 'payload');
    const writeFn = execOptions.writeFileFn ?? defaultWriteTargetFile;

    const priorTargetSnapshots = new Map<string, { existed: boolean; data: Buffer | null }>();
    for (const file of manifest.files) {
      if (fs.existsSync(file.sourcePath)) {
        priorTargetSnapshots.set(file.sourcePath, {
          existed: true,
          data: fs.readFileSync(file.sourcePath),
        });
      } else {
        priorTargetSnapshots.set(file.sourcePath, { existed: false, data: null });
      }
    }

    const writtenTargets: string[] = [];
    const errors: string[] = [];

    try {
      for (const file of manifest.files) {
        const payloadPath = path.join(payloadDir, file.relativePath);
        const bytes = fs.readFileSync(payloadPath);
        writeFn(file.sourcePath, bytes);
        writtenTargets.push(file.sourcePath);
      }

      return {
        ok: true,
        backupId,
        preRestoreBackupId: preRestoreSnapshot.backupId,
        restoredCount: writtenTargets.length,
        rolledBack: false,
        rollbackDetails: null,
        errors: [],
        message: `Restored ${writtenTargets.length} configuration file(s). Pre-restore rollback point: ${preRestoreSnapshot.backupId}.`,
      };
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      errors.push(errMsg);

      // Automatic rollback of any files touched during this failed restore attempt
      let rollbackOk = true;
      for (const touched of writtenTargets.reverse()) {
        const snap = priorTargetSnapshots.get(touched);
        if (!snap) continue;
        try {
          if (snap.existed && snap.data) {
            defaultWriteTargetFile(touched, snap.data);
          } else if (!snap.existed && fs.existsSync(touched)) {
            fs.unlinkSync(touched);
          }
        } catch (rbErr) {
          rollbackOk = false;
          errors.push(`Rollback warning for ${touched}: ${rbErr instanceof Error ? rbErr.message : String(rbErr)}`);
        }
      }

      return {
        ok: false,
        backupId,
        preRestoreBackupId: preRestoreSnapshot.backupId,
        restoredCount: 0,
        rolledBack: rollbackOk,
        rollbackDetails: rollbackOk
          ? `Automatically rolled back ${writtenTargets.length} partially written file(s) using pre-restore snapshot ${preRestoreSnapshot.backupId}.`
          : 'Partial rollback encountered write errors; inspect pre-restore snapshot manually.',
        errors,
        message: `Restore failed (${errMsg}). ${rollbackOk ? 'Changes were automatically rolled back.' : 'Manual rollback check recommended.'}`,
      };
    }
  };

  return {
    backupsDir,
    createBackup,
    listBackups,
    getManifest,
    verifyBackup,
    previewRestore,
    restoreBackup,
  };
}
