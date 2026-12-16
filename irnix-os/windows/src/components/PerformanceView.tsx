import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FolderSearch,
  Gauge,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import type { BottleneckIndicator, CleanupResult, TempScanPreview } from '../types';
import { ConfirmationModal } from './ConfirmationModal';

interface PerformanceViewProps {
  bottlenecks: BottleneckIndicator[];
  tempPreview: TempScanPreview | null;
  lastCleanup: CleanupResult | null;
  busy: boolean;
  onScanTemp: () => Promise<void>;
  onExecuteCleanup: () => Promise<void>;
  onRefreshAnalysis: () => Promise<void>;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let val = bytes;
  let i = 0;
  while (val >= 1024 && i < units.length - 1) {
    val /= 1024;
    i += 1;
  }
  return `${val.toFixed(i === 0 ? 0 : 2)} ${units[i]}`;
}

export const PerformanceView: React.FC<PerformanceViewProps> = ({
  bottlenecks,
  tempPreview,
  lastCleanup,
  busy,
  onScanTemp,
  onExecuteCleanup,
  onRefreshAnalysis,
}) => {
  const [confirmCleanup, setConfirmCleanup] = useState(false);

  const handleConfirm = async () => {
    setConfirmCleanup(false);
    await onExecuteCleanup();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#C6A052]/20 bg-[#101112] p-5">
        <div>
          <div className="flex items-center gap-2">
            <Gauge className="h-4 w-4 text-[#C6A052]" />
            <h1 className="font-display text-xl font-bold text-[#F4F0E7]">Safe Performance Engine</h1>
          </div>
          <p className="mt-1 text-xs text-[#A6A39B]">
            Evidence-based bottleneck telemetry and user-Temp-only cleanup. System files, Documents, Downloads, and Desktop are never touched.
          </p>
        </div>

        <button
          type="button"
          disabled={busy}
          onClick={() => void onRefreshAnalysis()}
          className="inline-flex items-center gap-2 rounded-lg border border-[#C6A052]/25 bg-[#080909] px-3.5 py-2 text-xs font-semibold text-[#F4F0E7] transition-colors hover:border-[#C6A052]/55 hover:bg-[#171819] disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 text-[#C6A052] ${busy ? 'animate-spin' : ''}`} />
          <span>Recalculate Signals</span>
        </button>
      </div>

      {/* Bottleneck Indicators */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {bottlenecks.map((item) => (
          <div key={item.id} className="rounded-xl border border-[#C6A052]/20 bg-[#101112] p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#F4F0E7]">{item.title}</span>
              <span
                className={`font-mono text-xs font-bold tabular-nums ${
                  item.severity === 'critical'
                    ? 'text-[#E8A3A3]'
                    : item.severity === 'attention'
                      ? 'text-[#E4C783]'
                      : 'text-[#34D399]'
                }`}
              >
                {item.metricValue}
              </span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-[#A6A39B]">{item.summary}</p>
          </div>
        ))}
      </div>

      {/* Temp Cleanup Engine */}
      <section className="rounded-xl border border-[#C6A052]/20 bg-[#101112] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold text-[#F4F0E7]">User Temp Cleanup Preview</h2>
            <p className="mt-0.5 text-xs text-[#A6A39B]">
              {tempPreview?.notice || 'Scan your user-scoped Temp folder before deciding what to clean.'}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void onScanTemp()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#C6A052]/25 bg-[#080909] px-3.5 py-2 text-xs font-semibold text-[#F4F0E7] transition-colors hover:border-[#C6A052]/55 hover:bg-[#171819] disabled:opacity-50"
            >
              <FolderSearch className="h-3.5 w-3.5 text-[#C6A052]" />
              <span>Preview Temp Files</span>
            </button>
            <button
              type="button"
              disabled={busy || !tempPreview || tempPreview.totalFiles === 0}
              onClick={() => setConfirmCleanup(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#C6A052] px-3.5 py-2 text-xs font-bold text-[#080909] transition-colors hover:bg-[#E4C783] disabled:opacity-40"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Clean User Temp</span>
            </button>
          </div>
        </div>

        {lastCleanup && (
          <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-[#34D399]/30 bg-[#34D399]/10 p-3 text-xs text-[#F4F0E7]">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#34D399]" />
            <div>
              <div className="font-semibold text-[#F4F0E7]">{lastCleanup.message}</div>
              <div className="mt-1 font-mono text-[11px] text-[#F4F0E7]/85 tabular-nums">
                Before: {lastCleanup.beforeFiles} files ({formatBytes(lastCleanup.beforeBytes)}) ·
                After: {lastCleanup.afterFiles} files ({formatBytes(lastCleanup.afterBytes)})
              </div>
            </div>
          </div>
        )}

        {tempPreview && (
          <div className="mt-4 space-y-3 border-t border-[#C6A052]/20 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs text-[#F4F0E7]/85 tabular-nums">
              <span>
                Scanned Roots: <span className="text-[#A6A39B]">{tempPreview.allowedRoots.join(', ')}</span>
              </span>
              <span>
                {tempPreview.totalFiles} file(s) · {formatBytes(tempPreview.totalBytes)}
              </span>
            </div>

            {tempPreview.files.length > 0 ? (
              <div className="max-h-64 overflow-y-auto rounded-lg border border-[#C6A052]/20 bg-[#080909]">
                <table className="w-full text-left font-mono text-[11px]">
                  <thead>
                    <tr className="border-b border-[#C6A052]/20 text-[#A6A39B]">
                      <th className="px-3 py-2 font-medium">File Path</th>
                      <th className="px-3 py-2 text-right font-medium">Size</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#C6A052]/10">
                    {tempPreview.files.slice(0, 60).map((f) => (
                      <tr key={f.path}>
                        <td className="max-w-lg truncate px-3 py-1.5 text-[#F4F0E7]/85">{f.path}</td>
                        <td className="px-3 py-1.5 text-right text-[#A6A39B] tabular-nums">
                          {formatBytes(f.sizeBytes)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="flex items-center gap-2 text-xs text-[#A6A39B]">
                <AlertTriangle className="h-3.5 w-3.5 text-[#C6A052]" />
                <span>User Temp folders contain zero removable files.</span>
              </div>
            )}
          </div>
        )}
      </section>

      <ConfirmationModal
        open={confirmCleanup}
        title="Clean User Temp Files?"
        description="IRNIX OS will remove previewed files strictly inside your Windows user Temp directory. Locked files currently held open by running programs are skipped cleanly."
        confirmLabel="Delete Previewed Temp Files"
        details={
          tempPreview
            ? [
                `Files targeted: ${tempPreview.totalFiles}`,
                `Estimated space: ${formatBytes(tempPreview.totalBytes)}`,
                `Scope: ${tempPreview.allowedRoots.join(', ')}`,
              ]
            : undefined
        }
        busy={busy}
        onConfirm={() => void handleConfirm()}
        onCancel={() => setConfirmCleanup(false)}
      />
    </div>
  );
};
