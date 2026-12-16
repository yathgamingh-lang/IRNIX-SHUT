import React from 'react';
import {
  Activity,
  BatteryCharging,
  Cpu,
  ExternalLink,
  HardDrive,
  Network,
  RefreshCw,
  ShieldCheck,
  Sliders,
} from 'lucide-react';
import type { CompatibilityReport, SettingsShortcutInfo, SystemTelemetry } from '../types';

interface ControlCenterViewProps {
  compat: CompatibilityReport | null;
  telemetry: SystemTelemetry | null;
  shortcuts: SettingsShortcutInfo[];
  busy: boolean;
  onRefresh: () => Promise<void>;
  onOpenShortcut: (key: string) => Promise<void>;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let val = bytes;
  let i = 0;
  while (val >= 1024 && i < units.length - 1) {
    val /= 1024;
    i += 1;
  }
  return `${val.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

function formatUptime(sec: number): string {
  const days = Math.floor(sec / 86400);
  const hours = Math.floor((sec % 86400) / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  return `${days}d ${hours}h ${mins}m`;
}

export const ControlCenterView: React.FC<ControlCenterViewProps> = ({
  compat,
  telemetry,
  shortcuts,
  busy,
  onRefresh,
  onOpenShortcut,
}) => {
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#C6A052]/20 bg-[#101112] p-5">
        <div>
          <div className="flex items-center gap-2">
            <Sliders className="h-4 w-4 text-[#C6A052]" />
            <h1 className="font-display text-xl font-bold text-[#F4F0E7]">IRNIX OS Control Center</h1>
          </div>
          <p className="mt-1 text-xs text-[#A6A39B]">
            Real OS hardware telemetry, running processes, startup surface, and Windows Settings shortcuts
          </p>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() => void onRefresh()}
          className="inline-flex items-center gap-2 rounded-lg bg-[#C6A052] px-4 py-2 text-xs font-bold text-[#080909] transition-colors hover:bg-[#E4C783] disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
          <span>Refresh Telemetry</span>
        </button>
      </div>

      {/* Primary System Specs */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-[#C6A052]/20 bg-[#101112] p-4">
          <div className="flex items-center justify-between text-xs text-[#A6A39B]">
            <span>Processor &amp; Load</span>
            <Cpu className="h-4 w-4 text-[#C6A052]" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-[#F4F0E7] tabular-nums">
            {telemetry?.cpuUsagePercent !== null && telemetry?.cpuUsagePercent !== undefined
              ? `${telemetry.cpuUsagePercent}%`
              : 'Unavailable'}
          </div>
          <p className="mt-1 truncate text-xs text-[#F4F0E7]/85">{telemetry?.cpuModel || 'Detecting...'}</p>
          <p className="font-mono text-[11px] text-[#A6A39B] tabular-nums">
            {telemetry ? `${telemetry.cpuCores} logical cores` : ''}
          </p>
        </div>

        <div className="rounded-xl border border-[#C6A052]/20 bg-[#101112] p-4">
          <div className="flex items-center justify-between text-xs text-[#A6A39B]">
            <span>Physical Memory</span>
            <Activity className="h-4 w-4 text-[#C6A052]" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-[#F4F0E7] tabular-nums">
            {telemetry ? `${telemetry.ramUsedPercent}%` : '—'}
          </div>
          <p className="mt-1 font-mono text-xs text-[#F4F0E7]/85 tabular-nums">
            {telemetry ? `${formatBytes(telemetry.ramUsedBytes)} used of ${formatBytes(telemetry.ramTotalBytes)}` : ''}
          </p>
          <p className="font-mono text-[11px] text-[#A6A39B] tabular-nums">
            {telemetry ? `${formatBytes(telemetry.ramFreeBytes)} available` : ''}
          </p>
        </div>

        <div className="rounded-xl border border-[#C6A052]/20 bg-[#101112] p-4">
          <div className="flex items-center justify-between text-xs text-[#A6A39B]">
            <span>Graphics &amp; Battery</span>
            <BatteryCharging className="h-4 w-4 text-[#C6A052]" />
          </div>
          <div className="mt-2 truncate font-display text-sm font-bold text-[#F4F0E7]">
            {telemetry?.gpuName || 'GPU info unavailable'}
          </div>
          <p className="mt-1 text-xs text-[#A6A39B]">
            {telemetry?.gpuDriverVersion
              ? `Driver ${telemetry.gpuDriverVersion}`
              : telemetry?.gpuUnavailableReason || 'Pending Windows query'}
          </p>
          <p className="mt-2 font-mono text-xs text-[#F4F0E7]/85 tabular-nums">
            {telemetry?.battery.present
              ? `Battery: ${telemetry.battery.chargePercent}% (${telemetry.battery.status})`
              : telemetry?.battery.unavailableReason || 'Battery N/A'}
          </p>
        </div>

        <div className="rounded-xl border border-[#C6A052]/20 bg-[#101112] p-4">
          <div className="flex items-center justify-between text-xs text-[#A6A39B]">
            <span>Windows Identity</span>
            <ShieldCheck className="h-4 w-4 text-[#C6A052]" />
          </div>
          <div className="mt-2 font-display text-sm font-bold text-[#F4F0E7]">
            {compat?.osFamily || 'Inspecting OS'}
          </div>
          <p className="mt-1 font-mono text-xs text-[#F4F0E7]/85 tabular-nums">
            {compat?.buildNumber ? `Build ${compat.buildNumber}` : telemetry?.osVersion || '—'} ·{' '}
            {telemetry?.arch}
          </p>
          <p className="mt-1 font-mono text-[11px] text-[#A6A39B]">
            Elevation:{' '}
            {compat?.isAdmin === true
              ? 'Administrator'
              : compat?.isAdmin === false
                ? 'Standard User'
                : 'Not on Windows'}
            {telemetry ? ` · Uptime ${formatUptime(telemetry.uptimeSeconds)}` : ''}
          </p>
        </div>
      </div>

      {/* Windows Settings Shortcuts */}
      <section className="rounded-xl border border-[#C6A052]/20 bg-[#101112] p-5">
        <h2 className="font-display text-base font-bold text-[#F4F0E7]">Windows Settings Shortcuts</h2>
        <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {shortcuts.map((sc) => (
            <button
              key={sc.key}
              type="button"
              onClick={() => void onOpenShortcut(sc.key)}
              className="flex items-start justify-between gap-3 rounded-lg border border-[#C6A052]/20 bg-[#080909] p-3 text-left transition-colors hover:border-[#C6A052]/50 hover:bg-[#171819]"
            >
              <div>
                <div className="text-xs font-semibold text-[#F4F0E7]">{sc.label}</div>
                <div className="mt-0.5 text-[11px] text-[#A6A39B]">{sc.description}</div>
              </div>
              <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#C6A052]" />
            </button>
          ))}
        </div>
      </section>

      {/* Disks & Network */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-[#C6A052]/20 bg-[#101112] p-5">
          <div className="flex items-center gap-2">
            <HardDrive className="h-4 w-4 text-[#C6A052]" />
            <h2 className="font-display text-base font-bold text-[#F4F0E7]">Storage Volumes</h2>
          </div>
          {telemetry && telemetry.disks.length > 0 ? (
            <div className="mt-4 space-y-3">
              {telemetry.disks.map((d) => (
                <div key={d.drive} className="border-b border-[#C6A052]/10 pb-3 last:border-none last:pb-0">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono font-bold text-[#F4F0E7]">
                      {d.drive} ({d.label}) {d.filesystem ? `· ${d.filesystem}` : ''}
                    </span>
                    <span className="font-mono text-[#F4F0E7]/85 tabular-nums">
                      {formatBytes(d.usedBytes)} / {formatBytes(d.totalBytes)} ({d.usedPercent}%)
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-sm bg-[#171819]">
                    <div
                      className={`h-full ${d.usedPercent >= 90 ? 'bg-[#C95B5B]' : 'bg-[#C6A052]'}`}
                      style={{ width: `${Math.min(100, d.usedPercent)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-3 text-xs text-[#A6A39B]">
              {telemetry?.disksUnavailableReason || 'No storage telemetry available.'}
            </p>
          )}
        </section>

        <section className="rounded-xl border border-[#C6A052]/20 bg-[#101112] p-5">
          <div className="flex items-center gap-2">
            <Network className="h-4 w-4 text-[#C6A052]" />
            <h2 className="font-display text-base font-bold text-[#F4F0E7]">Network Interfaces</h2>
          </div>
          {telemetry && telemetry.networkInterfaces.length > 0 ? (
            <div className="mt-4 divide-y divide-[#C6A052]/10 text-xs">
              {telemetry.networkInterfaces.map((nic) => (
                <div key={nic.name} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                  <div>
                    <div className="font-semibold text-[#F4F0E7]">{nic.name}</div>
                    <div className="font-mono text-[11px] text-[#A6A39B]">
                      {nic.mac || (nic.internal ? 'Loopback' : 'Virtual')}
                    </div>
                  </div>
                  <div className="text-right font-mono text-[#F4F0E7]/85 tabular-nums">
                    <div>{nic.ipv4 || 'No IPv4'}</div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-3 text-xs text-[#A6A39B]">No network interfaces reported.</p>
          )}
        </section>
      </div>

      {/* Processes & Startup */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-[#C6A052]/20 bg-[#101112] p-5">
          <h2 className="font-display text-base font-bold text-[#F4F0E7]">Top Running Processes (RAM)</h2>
          {telemetry && telemetry.processes.length > 0 ? (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#C6A052]/20 text-[#A6A39B]">
                    <th className="py-2 pr-3 font-medium">PID</th>
                    <th className="py-2 pr-3 font-medium">Process</th>
                    <th className="py-2 text-right font-medium">Memory (MB)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#C6A052]/10 font-mono">
                  {telemetry.processes.map((proc) => (
                    <tr key={proc.pid}>
                      <td className="py-2 pr-3 text-[#A6A39B] tabular-nums">{proc.pid}</td>
                      <td className="py-2 pr-3 font-sans text-[#F4F0E7]">{proc.name}</td>
                      <td className="py-2 text-right text-[#E4C783] tabular-nums">{proc.memoryMb.toFixed(1)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="mt-3 text-xs text-[#A6A39B]">
              {telemetry?.processesUnavailableReason || 'No process metrics available.'}
            </p>
          )}
        </section>

        <section className="rounded-xl border border-[#C6A052]/20 bg-[#101112] p-5">
          <h2 className="font-display text-base font-bold text-[#F4F0E7]">Windows Startup Entries</h2>
          {telemetry && telemetry.startupApps.length > 0 ? (
            <div className="mt-3 divide-y divide-[#C6A052]/10 text-xs">
              {telemetry.startupApps.map((app, i) => (
                <div key={`${app.name}-${i}`} className="py-2.5 first:pt-0 last:pb-0">
                  <div className="font-semibold text-[#F4F0E7]">{app.name}</div>
                  <div className="mt-0.5 truncate font-mono text-[11px] text-[#F4F0E7]/80">{app.command}</div>
                  <div className="mt-0.5 font-mono text-[10px] text-[#A6A39B]">{app.location}</div>
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-3 text-xs text-[#A6A39B]">
              {telemetry?.startupUnavailableReason || 'No Windows startup entries detected.'}
            </p>
          )}
        </section>
      </div>
    </div>
  );
};
