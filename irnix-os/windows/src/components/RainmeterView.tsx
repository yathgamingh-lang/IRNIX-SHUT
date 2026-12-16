import React, { useState } from 'react';
import {
  AlertCircle,
  Archive,
  ExternalLink,
  Layers,
  Play,
  RefreshCw,
  Square,
} from 'lucide-react';
import type { RainmeterStatus } from '../types';
import { ConfirmationModal } from './ConfirmationModal';

interface RainmeterViewProps {
  status: RainmeterStatus | null;
  busy: boolean;
  onRefresh: () => Promise<void>;
  onLaunch: () => Promise<void>;
  onBackupConfig: () => Promise<void>;
  onControlSkin: (
    action: 'activate' | 'deactivate' | 'refresh',
    configPath: string,
    iniFile?: string
  ) => Promise<void>;
}

export const RainmeterView: React.FC<RainmeterViewProps> = ({
  status,
  busy,
  onRefresh,
  onLaunch,
  onBackupConfig,
  onControlSkin,
}) => {
  const [confirmSkin, setConfirmSkin] = useState<{
    action: 'activate' | 'deactivate' | 'refresh';
    configPath: string;
    iniFile: string;
  } | null>(null);

  const runConfirmed = async () => {
    if (!confirmSkin) return;
    const item = confirmSkin;
    setConfirmSkin(null);
    await onControlSkin(item.action, item.configPath, item.iniFile);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#C6A052]/20 bg-[#101112] p-5">
        <div>
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-[#C6A052]" />
            <h1 className="font-display text-xl font-bold text-[#F4F0E7]">Rainmeter Widget &amp; Skin Studio</h1>
          </div>
          <p className="mt-1 text-xs text-[#A6A39B]">
            {status?.statusMessage || 'Checking Rainmeter binary, skins directory, and active layouts...'}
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
            <span>Backup Rainmeter.ini</span>
          </button>
          <button
            type="button"
            disabled={busy || !status?.installed || !status?.executablePath}
            onClick={() => void onLaunch()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#C6A052] px-3.5 py-2 text-xs font-bold text-[#080909] transition-colors hover:bg-[#E4C783] disabled:opacity-40"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>Launch Rainmeter</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
        <div className="rounded-xl border border-[#C6A052]/20 bg-[#101112] p-4">
          <div className="text-xs text-[#A6A39B]">Installation</div>
          <div className="mt-1 font-mono text-sm font-bold text-[#F4F0E7]">
            {status?.installed ? 'Detected' : 'Not Detected'}
          </div>
        </div>
        <div className="rounded-xl border border-[#C6A052]/20 bg-[#101112] p-4">
          <div className="text-xs text-[#A6A39B]">Process State</div>
          <div className="mt-1 font-mono text-sm font-bold text-[#F4F0E7]">
            {status?.running ? 'Running' : status?.installed ? 'Stopped' : 'Unavailable'}
          </div>
        </div>
        <div className="rounded-xl border border-[#C6A052]/20 bg-[#101112] p-4">
          <div className="text-xs text-[#A6A39B]">Version</div>
          <div className="mt-1 font-mono text-sm font-bold text-[#F4F0E7] tabular-nums">
            {status?.version || 'Unavailable'}
          </div>
        </div>
        <div className="rounded-xl border border-[#C6A052]/20 bg-[#101112] p-4">
          <div className="text-xs text-[#A6A39B]">Skins Found</div>
          <div className="mt-1 font-mono text-sm font-bold text-[#F4F0E7] tabular-nums">
            {status?.skins.length ?? 0}
          </div>
        </div>
      </div>

      {!status?.installed && (
        <div className="flex items-start gap-3 rounded-xl border border-[#C6A052]/20 bg-[#101112] p-4 text-xs text-[#F4F0E7]/85">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#E8A3A3]" />
          <div>
            <p className="font-semibold text-[#F4F0E7]">Rainmeter is not installed on this environment</p>
            <p className="mt-1 text-[#A6A39B]">
              Install official Rainmeter on Windows 10/11 and place skin packages inside your Rainmeter Skins directory to load, unload, or back up layouts safely here.
            </p>
          </div>
        </div>
      )}

      <section className="rounded-xl border border-[#C6A052]/20 bg-[#101112] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-base font-bold text-[#F4F0E7]">Local Rainmeter Skin Configurations</h2>
          {status?.skinsPath && (
            <span className="truncate font-mono text-[11px] text-[#A6A39B]">{status.skinsPath}</span>
          )}
        </div>

        {status && status.skins.length > 0 ? (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#C6A052]/20 text-[#A6A39B]">
                  <th className="py-2.5 pr-4 font-medium">Skin Suite / Config</th>
                  <th className="py-2.5 pr-4 font-medium">INI Variant</th>
                  <th className="py-2.5 pr-4 font-medium">Status</th>
                  <th className="py-2.5 text-right font-medium">Documented CLI Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#C6A052]/10">
                {status.skins.map((skin) => (
                  <tr key={`${skin.configPath}\\${skin.iniFile}`}>
                    <td className="py-3 pr-4">
                      <div className="font-semibold text-[#F4F0E7]">{skin.skinFolder}</div>
                      <div className="font-mono text-[11px] text-[#A6A39B]">{skin.configPath}</div>
                    </td>
                    <td className="py-3 pr-4 font-mono text-[#F4F0E7]/85">{skin.iniFile}</td>
                    <td className="py-3 pr-4">
                      <span
                        className={`font-mono text-xs font-semibold ${
                          skin.active ? 'text-[#34D399]' : 'text-[#A6A39B]'
                        }`}
                      >
                        {skin.active ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="py-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        {skin.active ? (
                          <>
                            <button
                              type="button"
                              disabled={busy || !status.executablePath}
                              onClick={() =>
                                setConfirmSkin({
                                  action: 'refresh',
                                  configPath: skin.configPath,
                                  iniFile: skin.iniFile,
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-md border border-[#C6A052]/25 bg-[#080909] px-2.5 py-1.5 text-xs font-semibold text-[#F4F0E7] hover:border-[#C6A052]/55 disabled:opacity-40"
                            >
                              <RefreshCw className="h-3 w-3 text-[#C6A052]" />
                              <span>Refresh</span>
                            </button>
                            <button
                              type="button"
                              disabled={busy || !status.executablePath}
                              onClick={() =>
                                setConfirmSkin({
                                  action: 'deactivate',
                                  configPath: skin.configPath,
                                  iniFile: skin.iniFile,
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-md border border-[#C95B5B]/35 bg-[#C95B5B]/10 px-2.5 py-1.5 text-xs font-semibold text-[#E8A3A3] hover:bg-[#C95B5B]/20 disabled:opacity-40"
                            >
                              <Square className="h-3 w-3" />
                              <span>Deactivate</span>
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            disabled={busy || !status.executablePath}
                            onClick={() =>
                              setConfirmSkin({
                                action: 'activate',
                                configPath: skin.configPath,
                                iniFile: skin.iniFile,
                              })
                            }
                            className="inline-flex items-center gap-1 rounded-md border border-[#C6A052]/35 bg-[#C6A052]/10 px-2.5 py-1.5 text-xs font-semibold text-[#E4C783] hover:bg-[#C6A052]/20 disabled:opacity-40"
                          >
                            <Play className="h-3 w-3" />
                            <span>Activate</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="mt-3 text-xs text-[#A6A39B]">
            No local Rainmeter <code className="font-mono text-[#E4C783]">.ini</code> skins found.
          </p>
        )}
      </section>

      <ConfirmationModal
        open={Boolean(confirmSkin)}
        danger={confirmSkin?.action === 'deactivate'}
        title={`Confirm Rainmeter ${confirmSkin?.action || ''} command`}
        description={`Execute official Rainmeter CLI command for "${confirmSkin?.configPath}" (${confirmSkin?.iniFile})?`}
        confirmLabel="Execute Rainmeter Command"
        busy={busy}
        onConfirm={() => void runConfirmed()}
        onCancel={() => setConfirmSkin(null)}
      />
    </div>
  );
};
