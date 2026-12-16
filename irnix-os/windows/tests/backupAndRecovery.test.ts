import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createBackupManager } from '../electron/modules/backupManager.js';

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('backupManager creates SHA-256 verified backups, detects tampering, previews, and restores safely', () => {
  const dir = makeTempDir('irnix-os-backup-');
  try {
    const sourceDir = path.join(dir, 'configs');
    const backupsDir = path.join(dir, 'backups');
    fs.mkdirSync(sourceDir, { recursive: true });

    const prefsFile = path.join(sourceDir, 'preferences.json');
    const rainmeterIni = path.join(sourceDir, 'Rainmeter.ini');
    fs.writeFileSync(prefsFile, JSON.stringify({ dockPosition: 'bottom' }), 'utf-8');
    fs.writeFileSync(rainmeterIni, '[Rainmeter]\nSkinPath=C:\\Skins\n', 'utf-8');

    const mgr = createBackupManager(backupsDir);
    const manifest = mgr.createBackup({
      label: 'Baseline Setup',
      appVersion: '1.0.0',
      sources: [
        { sourcePath: prefsFile, category: 'irnix-preferences' },
        { sourcePath: rainmeterIni, category: 'rainmeter-settings' },
      ],
    });

    assert.equal(manifest.totalFiles, 2);
    assert.match(manifest.scopeDisclaimer, /not a full Windows OS image/i);

    const listed = mgr.listBackups();
    assert.equal(listed.length, 1);

    const verifyOk = mgr.verifyBackup(manifest.backupId);
    assert.equal(verifyOk.valid, true);
    assert.equal(verifyOk.checkedFiles, 2);

    const preview = mgr.previewRestore(manifest.backupId);
    assert.ok(preview);
    assert.equal(preview.verified, true);
    assert.equal(preview.items.length, 2);

    // Mutate live files then test confirmation gate + restore
    fs.writeFileSync(prefsFile, JSON.stringify({ dockPosition: 'right' }), 'utf-8');
    const unconfirmed = mgr.restoreBackup(manifest.backupId, false);
    assert.equal(unconfirmed.ok, false);
    assert.equal(unconfirmed.requiresConfirmation, true);

    const restored = mgr.restoreBackup(manifest.backupId, true);
    assert.equal(restored.ok, true);
    assert.equal(restored.restoredCount, 2);
    assert.ok(restored.preRestoreBackupId);
    assert.equal(JSON.parse(fs.readFileSync(prefsFile, 'utf-8')).dockPosition, 'bottom');

    // Verify tamper detection aborts restore cleanly
    const payloadFile = path.join(backupsDir, manifest.backupId, 'payload', manifest.files[0].relativePath);
    fs.writeFileSync(payloadFile, 'TAMPERED DATA', 'utf-8');
    const verifyTampered = mgr.verifyBackup(manifest.backupId);
    assert.equal(verifyTampered.valid, false);
    assert.equal(verifyTampered.mismatchedFiles.length, 1);

    const abortedRestore = mgr.restoreBackup(manifest.backupId, true);
    assert.equal(abortedRestore.ok, false);
    assert.match(abortedRestore.message, /Restore aborted/i);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('backupManager automatically rolls back partial writes when a restore fails mid-way', () => {
  const dir = makeTempDir('irnix-os-rollback-');
  try {
    const sourceDir = path.join(dir, 'configs');
    const backupsDir = path.join(dir, 'backups');
    fs.mkdirSync(sourceDir, { recursive: true });

    const fileA = path.join(sourceDir, 'a.json');
    const fileB = path.join(sourceDir, 'b.ini');
    fs.writeFileSync(fileA, '{"v":"backup-a"}', 'utf-8');
    fs.writeFileSync(fileB, '[v]\nval=backup-b\n', 'utf-8');

    const mgr = createBackupManager(backupsDir);
    const manifest = mgr.createBackup({
      label: 'Rollback Test',
      appVersion: '1.0.0',
      sources: [
        { sourcePath: fileA, category: 'irnix-preferences' },
        { sourcePath: fileB, category: 'rainmeter-settings' },
      ],
    });

    // Mutate current files so we can prove rollback keeps current contents intact
    fs.writeFileSync(fileA, '{"v":"current-a"}', 'utf-8');
    fs.writeFileSync(fileB, '[v]\nval=current-b\n', 'utf-8');

    let writeCount = 0;
    const failed = mgr.restoreBackup(manifest.backupId, true, {
      writeFileFn(targetPath, data) {
        writeCount += 1;
        if (writeCount === 2) {
          throw new Error('Simulated disk permission error on second file');
        }
        fs.writeFileSync(targetPath, data);
      },
    });

    assert.equal(failed.ok, false);
    assert.equal(failed.rolledBack, true);
    assert.equal(fs.readFileSync(fileA, 'utf-8'), '{"v":"current-a"}');
    assert.equal(fs.readFileSync(fileB, 'utf-8'), '[v]\nval=current-b\n');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
