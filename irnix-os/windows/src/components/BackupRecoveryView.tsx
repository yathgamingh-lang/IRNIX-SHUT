import React, { useState } from 'react';
import {
  Archive,
  CheckCircle2,
  Eye,
  Info,
  RotateCcw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type {
  BackupManifest,
  BackupVerifyResult,
  RestorePreview,
  RestoreResult,
} from '../types';
import { ConfirmationModal } from './ConfirmationModal';

interface BackupRecoveryViewProps {
  backups: BackupManifest[];
  busy: boolean;
  onCreateBackup: (label: string, includeCustomization: boolean) => Promise<void>;
  onVerifyBackup: (backupId: string) => Promise<BackupVerifyResult>;
  onPreviewRestore: (backupId: string) => Promise<RestorePreview | null>;
  onRestoreBackup: (backupId: string) => Promise<RestoreResult>;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const BackupRecoveryView: React.FC<BackupRecoveryViewProps> = ({
  backups,
  busy,
  onCreateBackup,
  onVerifyBackup,
  onPreviewRestore,
  onRestoreBackup,
}) => {
  const [label, setLabel] = useState('Pre-change Configuration Snapshot');
  const [includeCustomization, setIncludeCustomization] = useState(true);
  const [verifyMap, setVerifyMap] = useState<Record<string, BackupVerifyResult>>({});
  const [preview, setPreview] = useState<RestorePreview | null>(null);
  const [lastRestore, setLastRestore] = useState<RestoreResult | null>(null);
  const [confirmBackupId, setConfirmBackupId] = useState<string | null>(null);

  const handleVerify = async (backupId: string) => {
    const res = await onVerifyBackup(backupId);
    setVerifyMap((prev) => ({ ...prev, [backupId]: res }));
  };

  const handlePreview = async (backupId: string) => {
    const res = await onPreviewRestore(backupId);
    setPreview(res);
  };

  const handleConfirmRestore = async () => {
    if (!confirmBackupId) return;
    const id = confirmBackupId;
    setConfirmBackupId(null);
    const res = await onRestoreBackup(id);
    setLastRestore(res);
  };

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-[#C6A052]/20 bg-[#101112] p-5">
        <div className="flex items-center gap-2">
          <Archive className="h-4 w-4 text-[#C6A052]" />
          <h1 className="font-display text-xl font-bold text-[#F4F0E7]">Backup &amp; Recovery Engine</h1>
        </div>
        <div className="mt-3 flex items-start gap-2.5 rounded-lg border border-[#C6A052]/20 bg-[#080909] p-3 text-xs text-[#F4F0E7]/85">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#C6A052]" />
          <p>
            Scope Notice: Backups store SHA-256 verified copies of IRNIX OS preferences, Windhawk configuration files, and Rainmeter settings only. This is not a full Windows OS image or Windows System Restore point.
          </p>
        </div>
      </div>

      {/* Create Backup */}
      <section className="rounded-xl border border-[#C6A052]/20 bg-[#101112] p-5">
        <h2 className="font-display text-base font-bold text-[#F4F0E7]">Create SHA-256 Verified Snapshot</h2>
        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
          <input
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Snapshot label..."
            className="flex-1 rounded-lg border border-[#C6A052]/25 bg-[#080909] px-3 py-2 text-xs text-[#F4F0E7] placeholder:text-[#A6A39B] focus:border-[#C6A052]/60 focus:outline-none"
          />
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[#F4F0E7]/85">
            <input
              type="checkbox"
              checked={includeCustomization}
              onChange={(e) => setIncludeCustomization(e.target.checked)}
              className="h-4 w-4 accent-[#C6A052]"
            />
            <span>Include Windhawk &amp; Rainmeter configs</span>
          </label>
          <button
            type="button"
            disabled={busy}
            onClick={() => void onCreateBackup(label, includeCustomization)}
            className="rounded-lg bg-[#C6A052] px-4 py-2 text-xs font-bold text-[#080909] transition-colors hover:bg-[#E4C783] disabled:opacity-50"
          >
            Create Backup
          </button>
        </div>
      </section>

      {lastRestore && (
        <div
          className={`flex items-start gap-2.5 rounded-xl border p-4 text-xs ${
            lastRestore.ok
              ? 'border-[#34D399]/35 bg-[#34D399]/10 text-[#F4F0E7]'
              : 'border-[#C95B5B]/40 bg-[#C95B5B]/10 text-[#E8A3A3]'
          }`}
        >
          {lastRestore.ok ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#34D399]" />
          ) : (
            <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#E8A3A3]" />
          )}
          <div>
            <div className="font-semibold">{lastRestore.message}</div>
            {lastRestore.rollbackDetails && (
              <div className="mt-1 text-[#F4F0E7]/85">{lastRestore.rollbackDetails}</div>
            )}
          </div>
        </div>
      )}

      {/* Restore Preview Panel */}
      {preview && (
        <section className="rounded-xl border border-[#C6A052]/30 bg-[#101112] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-bold text-[#F4F0E7]">
                Restore Preview: {preview.label}
              </h2>
              <p className="mt-0.5 font-mono text-xs text-[#A6A39B]">
                {preview.verifyMessage}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPreview(null)}
                className="rounded-lg border border-[#C6A052]/25 bg-[#080909] px-3 py-1.5 text-xs font-medium text-[#F4F0E7]/85 hover:border-[#C6A052]/50 hover:text-[#F4F0E7]"
              >
                Close Preview
              </button>
              <button
                type="button"
                disabled={!preview.verified || busy}
                onClick={() => setConfirmBackupId(preview.backupId)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#C6A052] px-3.5 py-1.5 text-xs font-bold text-[#080909] transition-colors hover:bg-[#E4C783] disabled:opacity-40"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Proceed to Restore</span>
              </button>
            </div>
          </div>

          <div className="mt-4 overflow-x-auto rounded-lg border border-[#C6A052]/20 bg-[#080909]">
            <table className="w-full text-left font-mono text-[11px]">
              <thead>
                <tr className="border-b border-[#C6A052]/20 text-[#A6A39B]">
                  <th className="px-3 py-2 font-medium">Archive Entry</th>
                  <th className="px-3 py-2 font-medium">Target Path</th>
                  <th className="px-3 py-2 text-right font-medium">SHA-256 Prefix</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#C6A052]/10">
                {preview.items.map((item) => (
                  <tr key={item.relativePath}>
                    <td className="px-3 py-2 text-[#F4F0E7]">{item.relativePath}</td>
                    <td className="max-w-md truncate px-3 py-2 text-[#A6A39B]">{item.targetPath}</td>
                    <td className="px-3 py-2 text-right text-[#E4C783] tabular-nums">
                      {item.sha256.slice(0, 12)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Existing Snapshots List */}
      <section className="rounded-xl border border-[#C6A052]/20 bg-[#101112] p-5">
        <h2 className="font-display text-base font-bold text-[#F4F0E7]">Stored IRNIX Configuration Backups</h2>
        {backups.length > 0 ? (
          <div className="mt-4 divide-y divide-[#C6A052]/10">
            {backups.map((b) => {
              const verification = verifyMap[b.backupId];
              return (
                <div key={b.backupId} className="flex flex-wrap items-center justify-between gap-4 py-3.5 first:pt-0 last:pb-0">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-[#F4F0E7]">{b.label}</span>
                      <span className="font-mono text-[10px] uppercase text-[#A6A39B]">[{b.kind}]</span>
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] text-[#A6A39B] tabular-nums">
                      {new Date(b.createdAt).toLocaleString()} · v{b.appVersion} · {b.totalFiles} file(s) ·{' '}
                      {formatBytes(b.totalBytes)}
                    </div>
                    {verification && (
                      <div
                        className={`mt-1 text-xs ${
                          verification.valid ? 'text-[#34D399]' : 'text-[#E8A3A3]'
                        }`}
                      >
                        {verification.message}
                      </div>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleVerify(b.backupId)}
                      className="inline-flex items-center gap-1 rounded-md border border-[#C6A052]/25 bg-[#080909] px-2.5 py-1.5 text-xs font-semibold text-[#F4F0E7] hover:border-[#C6A052]/55"
                    >
                      <ShieldCheck className="h-3.5 w-3.5 text-[#C6A052]" />
                      <span>Verify SHA-256</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handlePreview(b.backupId)}
                      className="inline-flex items-center gap-1 rounded-md border border-[#C6A052]/25 bg-[#080909] px-2.5 py-1.5 text-xs font-semibold text-[#F4F0E7] hover:border-[#C6A052]/55"
                    >
                      <Eye className="h-3.5 w-3.5 text-[#A6A39B]" />
                      <span>Preview</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setConfirmBackupId(b.backupId)}
                      className="inline-flex items-center gap-1 rounded-md border border-[#C6A052]/40 bg-[#C6A052]/10 px-2.5 py-1.5 text-xs font-semibold text-[#E4C783] hover:bg-[#C6A052]/20"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Restore</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="mt-3 text-xs text-[#A6A39B]">No configuration backups created yet.</p>
        )}
      </section>

      <ConfirmationModal
        open={Boolean(confirmBackupId)}
        title="Restore IRNIX OS Configuration Backup?"
        description="IRNIX OS will verify SHA-256 checksums, capture an automatic pre-restore safety snapshot first, and roll back automatically if any write fails."
        confirmLabel="Verify & Restore Backup"
        busy={busy}
        onConfirm={() => void handleConfirmRestore()}
        onCancel={() => setConfirmBackupId(null)}
      />
    </div>
  );
};
