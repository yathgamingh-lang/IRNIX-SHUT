import React, { useState } from 'react';
import {
  AlertCircle,
  Archive,
  CheckCircle2,
  ExternalLink,
  Power,
  RefreshCw,
  ShieldOff,
  Trash2,
  Wrench,
} from 'lucide-react';
import type { WindhawkStatus } from '../types';
import { ConfirmationModal } from './ConfirmationModal';

interface WindhawkViewProps {
  status: WindhawkStatus | null;
  busy: boolean;
  onRefresh: () => Promise<void>;
  onLaunch: () => Promise<void>;
  onBackupConfig: () => Promise<void>;
  onToggleMod: (modId: string, enable: boolean) => Promise<void>;
  onUninstallMod: (modId: string) => Promise<void>;
}

export const WindhawkView: React.FC<WindhawkViewProps> = ({
  status,
  busy,
  onRefresh,
  onLaunch,
  onBackupConfig,
  onToggleMod,
  onUninstallMod,
}) => {
  const [confirmState, setConfirmState] = useState<{
    kind: 'toggle' | 'uninstall';
    modId: string;
    modName: string;
    enable?: boolean;
  } | null>(null);

  const runConfirmed = async () => {
    if (!confirmState) return;
    const current = confirmState;
    setConfirmState(null);
    if (current.kind === 'toggle') {
      await onToggleMod(current.modId, Boolean(current.enable));
    } else {
      await onUninstallMod(current.modId);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#C6A052]/20 bg-[#101112] p-5">
        <div>
          <div className="flex items-center gap-2">
            <Wrench className="h-4 w-4 text-[#C6A052]" />
            <h1 className="font-display text-xl font-bold text-[#F4F0E7]">IRNIX TE / Windhawk Management</h1>
          </div>
          <p className="mt-1 text-xs text-[#A6A39B]">
            {status?.statusMessage || 'Checking Windhawk installation and local mods directory...'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void onRefresh()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#C6A052]/25 bg-[#080909] px-3 py-2 text-xs font-semibold text-[#F4F0E7] transition-colors hover:border-[#C6A052]/55 hover:bg-[#171819] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-[#C6A052] ${busy ? 'animate-spin' : ''}`} />
            <span>Rescan</span>
          </button>
          <button
            type="button"
            disabled={busy || !status?.installed}
            onClick={() => void onBackupConfig()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#C6A052]/25 bg-[#080909] px-3 py-2 text-xs font-semibold text-[#F4F0E7] transition-colors hover:border-[#C6A052]/55 hover:bg-[#171819] disabled:opacity-40"
          >
            <Archive className="h-3.5 w-3.5 text-[#C6A052]" />
            <span>Backup TE Config</span>
          </button>
          <button
            type="button"
            disabled={busy || !status?.installed || !status?.executablePath}
            onClick={() => void onLaunch()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#C6A052] px-3.5 py-2 text-xs font-bold text-[#080909] transition-colors hover:bg-[#E4C783] disabled:opacity-40"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>Launch Windhawk</span>
          </button>
        </div>
      </div>

      {/* Detection Metadata */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
        <div className="rounded-xl border border-[#C6A052]/20 bg-[#101112] p-4">
          <div className="text-xs text-[#A6A39B]">Detection Status</div>
          <div className="mt-1 font-mono text-sm font-bold text-[#F4F0E7]">
            {status?.installed ? 'Installed Locally' : 'Not Detected'}
          </div>
        </div>
        <div className="rounded-xl border border-[#C6A052]/20 bg-[#101112] p-4">
          <div className="text-xs text-[#A6A39B]">Product Version</div>
          <div className="mt-1 font-mono text-sm font-bold text-[#F4F0E7] tabular-nums">
            {status?.version || 'Unavailable'}
          </div>
        </div>
        <div className="rounded-xl border border-[#C6A052]/20 bg-[#101112] p-4 md:col-span-2">
          <div className="text-xs text-[#A6A39B]">Mods Source Path</div>
          <div className="mt-1 truncate font-mono text-xs text-[#F4F0E7]/85">
            {status?.modsDir || status?.dataDir || 'No local Windhawk directory detected'}
          </div>
        </div>
      </div>

      {!status?.installed && (
        <div className="flex items-start gap-3 rounded-xl border border-[#C6A052]/20 bg-[#101112] p-4 text-xs text-[#F4F0E7]/85">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#E8A3A3]" />
          <div>
            <p className="font-semibold text-[#F4F0E7]">Windhawk not present on this environment</p>
            <p className="mt-1 text-[#A6A39B]">
              IRNIX OS never downloads or injects unverified mod binaries automatically. Install official Windhawk on Windows 10/11 and click Rescan to inspect and manage local mods safely.
            </p>
          </div>
        </div>
      )}

      {/* Installed Mods Table */}
      <section className="rounded-xl border border-[#C6A052]/20 bg-[#101112] p-5">
        <h2 className="font-display text-base font-bold text-[#F4F0E7]">Installed Local Mods</h2>
        {status && status.mods.length > 0 ? (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#C6A052]/20 text-[#A6A39B]">
                  <th className="py-2.5 pr-4 font-medium">Mod Name</th>
                  <th className="py-2.5 pr-4 font-medium">Version</th>
                  <th className="py-2.5 pr-4 font-medium">Author</th>
                  <th className="py-2.5 pr-4 font-medium">State</th>
                  <th className="py-2.5 text-right font-medium">Controls</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#C6A052]/10">
                {status.mods.map((mod) => (
                  <tr key={mod.id}>
                    <td className="py-3 pr-4">
                      <div className="font-semibold text-[#F4F0E7]">{mod.name}</div>
                      <div className="font-mono text-[11px] text-[#A6A39B]">{mod.id}</div>
                      {mod.description && (
                        <div className="mt-0.5 max-w-md truncate text-[#A6A39B]">{mod.description}</div>
                      )}
                    </td>
                    <td className="py-3 pr-4 font-mono text-[#F4F0E7]/85 tabular-nums">{mod.version || '—'}</td>
                    <td className="py-3 pr-4 text-[#F4F0E7]/85">{mod.author || 'Unknown'}</td>
                    <td className="py-3 pr-4">
                      <span
                        className={`font-mono text-xs font-semibold ${
                          mod.enabled ? 'text-[#34D399]' : 'text-[#A6A39B]'
                        }`}
                      >
                        {mod.enabled ? 'Enabled' : 'Disabled'}
                      </span>
                    </td>
                    <td className="py-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            setConfirmState({
                              kind: 'toggle',
                              modId: mod.id,
                              modName: mod.name,
                              enable: !mod.enabled,
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-md border border-[#C6A052]/25 bg-[#080909] px-2.5 py-1.5 text-xs font-semibold text-[#F4F0E7] hover:border-[#C6A052]/55 disabled:opacity-50"
                        >
                          <Power className="h-3 w-3 text-[#C6A052]" />
                          <span>{mod.enabled ? 'Disable' : 'Enable'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            setConfirmState({
                              kind: 'uninstall',
                              modId: mod.id,
                              modName: mod.name,
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-md border border-[#C95B5B]/35 bg-[#C95B5B]/10 px-2.5 py-1.5 text-xs font-semibold text-[#E8A3A3] hover:bg-[#C95B5B]/20 disabled:opacity-50"
                        >
                          <Trash2 className="h-3 w-3" />
                          <span>Uninstall</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="mt-3 text-xs text-[#A6A39B]">
            No local <code className="font-mono text-[#E4C783]">.wh.cpp</code> Windhawk mods found.
          </p>
        )}
      </section>

      {/* Supported vs Unsupported Matrix */}
      <section className="rounded-xl border border-[#C6A052]/20 bg-[#101112] p-5">
        <h2 className="font-display text-base font-bold text-[#F4F0E7]">Verified Capability Matrix</h2>
        <div className="mt-3 divide-y divide-[#C6A052]/10">
          {(status?.capabilities || []).map((cap) => (
            <div key={cap.operation} className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
              {cap.supported ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#34D399]" />
              ) : (
                <ShieldOff className="mt-0.5 h-4 w-4 shrink-0 text-[#E8A3A3]" />
              )}
              <div>
                <div className="text-xs font-semibold text-[#F4F0E7]">
                  {cap.operation}{' '}
                  <span className="ml-2 font-mono text-[10px] text-[#A6A39B]">
                    {cap.supported ? '[SUPPORTED]' : '[UNSUPPORTED BY POLICY]'}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-[#A6A39B]">{cap.detail}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      <ConfirmationModal
        open={Boolean(confirmState)}
        danger={confirmState?.kind === 'uninstall'}
        title={
          confirmState?.kind === 'uninstall'
            ? `Uninstall Windhawk Mod "${confirmState.modName}"?`
            : `${confirmState?.enable ? 'Enable' : 'Disable'} Windhawk Mod "${confirmState?.modName}"?`
        }
        description={
          confirmState?.kind === 'uninstall'
            ? 'IRNIX OS will create a pre-change backup of your local TE settings, then remove this local mod source file and registry state.'
            : 'IRNIX OS will snapshot your local Windhawk configuration before toggling the documented Engine Disabled flag.'
        }
        confirmLabel={confirmState?.kind === 'uninstall' ? 'Backup & Uninstall Mod' : 'Apply Change'}
        busy={busy}
        onConfirm={() => void runConfirmed()}
        onCancel={() => setConfirmState(null)}
      />
    </div>
  );
};
