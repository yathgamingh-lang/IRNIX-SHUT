import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Check,
  Copy,
  KeyRound,
  Play,
  RefreshCw,
  ShieldCheck,
  TerminalSquare,
} from 'lucide-react';
import { checkBackendHealth, type BackendHealthStatus } from '../../core/apiClient';
import { DEFAULT_GITHUB_SLUG, DEFAULT_PRODUCTION_URL } from '../../core/productionConfig';
import type { PluginItem } from '../../core/types';

interface TerminalViewProps {
  plugins: PluginItem[];
  onRefreshPlugins?: (plugins: PluginItem[]) => void;
  getFirebaseIdToken: () => Promise<string | null>;
}

interface RegisteredDeviceSummary {
  deviceIdMasked: string;
  deviceLabel: string;
  platform: string;
  arch: string;
  cliVersion: string;
  status: string;
  lastVerifiedAt: string;
}

export const TerminalView: React.FC<TerminalViewProps> = ({
  plugins,
  onRefreshPlugins,
  getFirebaseIdToken,
}) => {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [health, setHealth] = useState<BackendHealthStatus | null>(null);
  const [devices, setDevices] = useState<RegisteredDeviceSummary[]>([]);
  const [devicesNote, setDevicesNote] = useState<string>('');
  const [commandInput, setCommandInput] = useState('doctor');
  const [consoleOutput, setConsoleOutput] = useState<string>(
    'IRNIX Terminal Diagnostic Console ready. Pick an allowlisted command or run `doctor`, `status`, `plugins list`, or `weather London`.'
  );
  const [runningCmd, setRunningCmd] = useState(false);

  const githubInstallCmd = `irm https://raw.githubusercontent.com/${DEFAULT_GITHUB_SLUG}/main/install.ps1 | iex`;
  const renderInstallCmd = `irm ${DEFAULT_PRODUCTION_URL}/install.ps1 | iex`;

  const copyCommand = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      setCopiedKey(null);
    }
  };

  const refreshDiagnostics = useCallback(async () => {
    const h = await checkBackendHealth();
    setHealth(h);
    try {
      const token = await getFirebaseIdToken();
      if (!token) {
        setDevicesNote('Sign in with Google in Settings to view your registered Windows PCs.');
        setDevices([]);
        return;
      }
      const resp = await fetch('/api/activation/devices', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (resp.ok) {
        const data = (await resp.json()) as { devices?: RegisteredDeviceSummary[] };
        setDevices(data.devices || []);
        setDevicesNote('');
      } else {
        setDevicesNote('Device telemetry requires an authorized Google account.');
      }
    } catch {
      setDevicesNote('Unable to query registered devices while backend is unreachable.');
    }
  }, [getFirebaseIdToken]);

  useEffect(() => {
    refreshDiagnostics();
  }, [refreshDiagnostics]);

  const runSafeTerminalCommand = async (rawCommand: string) => {
    const cmd = rawCommand.trim();
    if (!cmd) return;
    setRunningCmd(true);
    try {
      const lower = cmd.toLowerCase();
      if (lower === 'help') {
        setConsoleOutput(
          [
            'IRNIX Terminal Studio Safe Commands:',
            '  doctor                  Check backend health, Render latency, and runtime flags',
            '  status                  Show active ecosystem endpoints and installed plugins',
            '  plugins list            Fetch shared plugin catalog from backend',
            '  plugins test <id>       Run live health probe for a plugin (e.g. plugins test plg_github)',
            '  weather <city>          Fetch live Open-Meteo telemetry',
            '  win:open-terminal       Open Windows Terminal via Desktop IPC (Electron only)',
          ].join('\n')
        );
        return;
      }

      if (lower === 'doctor') {
        const h = await checkBackendHealth();
        setHealth(h);
        const relResp = await fetch('/api/releases/latest').catch(() => null);
        const relJson = relResp && relResp.ok ? await relResp.json() : null;
        setConsoleOutput(
          JSON.stringify(
            {
              backendOk: h.ok,
              backendUrl: h.url,
              latencyMs: h.latencyMs,
              version: h.version || 'unknown',
              electronBridge: Boolean(window.irnixDesktop),
              releaseArtifactsAvailable: Array.isArray(relJson?.artifacts) ? relJson.artifacts.length : 0,
              checkedAt: h.checkedAt,
            },
            null,
            2
          )
        );
        return;
      }

      if (lower === 'status') {
        setConsoleOutput(
          JSON.stringify(
            {
              productionBackend: DEFAULT_PRODUCTION_URL,
              githubRepo: DEFAULT_GITHUB_SLUG,
              oneCommandInstaller: githubInstallCmd,
              installedPlugins: plugins.filter((p) => p.installed).map((p) => `${p.id} (v${p.version})`),
              registeredPcsVisible: devices.length,
            },
            null,
            2
          )
        );
        return;
      }

      if (lower === 'plugins list') {
        const resp = await fetch('/api/plugins');
        const data = (await resp.json()) as { plugins?: PluginItem[] };
        if (data.plugins && onRefreshPlugins) onRefreshPlugins(data.plugins);
        setConsoleOutput(
          (data.plugins || [])
            .map(
              (p) =>
                `${p.id.padEnd(22)} ${p.installed ? (p.enabled ? '[ENABLED]' : '[PAUSED] ') : '[CATALOG] '} v${p.version} · ${p.name}`
            )
            .join('\n')
        );
        return;
      }

      if (lower.startsWith('plugins test ')) {
        const pluginId = cmd.slice('plugins test '.length).trim();
        const resp = await fetch(`/api/plugins/${encodeURIComponent(pluginId)}/test`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ actor: 'terminal-tab' }),
        });
        const data = await resp.json();
        setConsoleOutput(JSON.stringify(data.log || data, null, 2));
        return;
      }

      if (lower.startsWith('weather ')) {
        const city = cmd.slice('weather '.length).trim() || 'London';
        const resp = await fetch(`/api/intel/weather?city=${encodeURIComponent(city)}`);
        const data = await resp.json();
        setConsoleOutput(JSON.stringify(data.report || data, null, 2));
        return;
      }

      if (lower === 'win:open-terminal') {
        if (!window.irnixDesktop) {
          setConsoleOutput('Desktop IPC bridge not detected. Use IRNIX CAPITAL (.exe) on Windows to launch Windows Terminal.');
          return;
        }
        const res = await window.irnixDesktop.openApp('terminal');
        setConsoleOutput(res.message);
        return;
      }

      setConsoleOutput(
        `Command "${cmd}" is not in the allowlisted safe diagnostic set. Run "help" to inspect supported commands, or run OS-level shell commands directly inside Windows PowerShell.`
      );
    } catch (err) {
      setConsoleOutput(`Diagnostic error: ${err instanceof Error ? err.message : 'Request failed'}`);
    } finally {
      setRunningCmd(false);
    }
  };

  const cliCommands = [
    { cmd: 'irnix', desc: 'Launch interactive IRNIX Terminal + JARVIS core session' },
    { cmd: 'agy <SESSION-CODE>', desc: 'One-time permanent Windows PC activation from CMD' },
    { cmd: 'irnix login', desc: 'Authenticate with Google Firebase via secure loopback callback' },
    { cmd: 'irnix status', desc: 'Inspect device registration, account, model, and server URL' },
    { cmd: 'irnix doctor', desc: 'Verify Node SEA bundle, PATH, credentials, and Render connectivity' },
    { cmd: 'irnix plugins list', desc: 'Inspect shared ecosystem plugins synced with CAPITAL & RIVALRI' },
    { cmd: 'irnix mcp list', desc: 'List configured MCP stdio/http tool bridges' },
    { cmd: 'irnix update', desc: 'Verify SHA-256 checksum & update standalone CLI cleanly' },
    { cmd: 'irnix deactivate', desc: 'Revoke this workstation’s permanent registration token' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#C6A052]/15 pb-5">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#C6A052]">
            Command Line &amp; Diagnostics
          </p>
          <h1 className="mt-1 font-display text-2xl font-semibold text-[#F4F0E7]">IRNIX Terminal</h1>
          <p className="mt-1 text-sm text-[#A6A39B]">
            Install the standalone Windows CLI (`irnix` &amp; `agy`), pair workstations permanently, and inspect live backend &amp; plugin readiness.
          </p>
        </div>
        <button
          type="button"
          onClick={refreshDiagnostics}
          className="inline-flex items-center gap-2 rounded-lg border border-[#C6A052]/25 bg-[#101112] px-3.5 py-2 text-xs font-medium text-[#F4F0E7] hover:border-[#C6A052] hover:text-[#E4C783]"
        >
          <RefreshCw className="h-3.5 w-3.5 text-[#C6A052]" />
          <span>Refresh Telemetry</span>
        </button>
      </div>

      {/* Live Connection & Activation Status Grid */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="rounded-xl border border-[#C6A052]/20 bg-[#101112] p-4">
          <div className="flex items-center justify-between text-xs text-[#A6A39B]">
            <span>Production Backend</span>
            <Activity className="h-4 w-4 text-[#C6A052]" />
          </div>
          <div className="mt-2 font-display text-base font-semibold text-[#F4F0E7]">
            {health?.ok ? 'Online · Verified' : health ? 'Offline / Reconnecting' : 'Checking...'}
          </div>
          <div className="mt-1 font-mono text-[11px] text-[#A6A39B] tabular-nums">
            {health?.url || DEFAULT_PRODUCTION_URL}
            {health?.latencyMs ? ` · ${health.latencyMs}ms` : ''}
          </div>
        </div>

        <div className="rounded-xl border border-[#C6A052]/20 bg-[#101112] p-4">
          <div className="flex items-center justify-between text-xs text-[#A6A39B]">
            <span>CLI Binary Targets</span>
            <TerminalSquare className="h-4 w-4 text-[#C6A052]" />
          </div>
          <div className="mt-2 font-display text-base font-semibold text-[#F4F0E7]">irnix.exe &amp; agy.exe</div>
          <div className="mt-1 text-xs text-[#A6A39B]">
            PowerShell 5.1, PowerShell 7, and Windows CMD compatible
          </div>
        </div>

        <div className="rounded-xl border border-[#C6A052]/20 bg-[#101112] p-4">
          <div className="flex items-center justify-between text-xs text-[#A6A39B]">
            <span>Permanent PC Binding</span>
            <ShieldCheck className="h-4 w-4 text-[#C6A052]" />
          </div>
          <div className="mt-2 font-display text-base font-semibold text-[#F4F0E7] tabular-nums">
            {devices.length > 0 ? `${devices.length} Registered PC(s)` : 'Ready for agy Pairing'}
          </div>
          <div className="mt-1 text-xs text-[#A6A39B]">
            {devicesNote || 'DPAPI + HMAC-SHA256 verified workstation credentials'}
          </div>
        </div>
      </div>

      {/* One-Command PowerShell Installer */}
      <div className="space-y-4 rounded-xl border border-[#C6A052]/25 bg-[#101112] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-semibold text-[#F4F0E7]">
              One-Command PowerShell Installation
            </h2>
            <p className="text-xs text-[#A6A39B]">
              Downloads verified GitHub Releases with SHA-256 verification and registers global `irnix` and `agy` commands.
            </p>
          </div>
          <span className="font-mono text-[11px] text-[#C6A052]">Windows 10 / 11 x64</span>
        </div>

        <div className="space-y-2.5">
          <div>
            <div className="mb-1 text-[11px] text-[#A6A39B]">Primary GitHub Raw Installer</div>
            <div className="flex items-center justify-between gap-3 rounded-lg border border-[#C6A052]/20 bg-[#080909] px-3.5 py-2.5">
              <code className="overflow-x-auto whitespace-nowrap font-mono text-xs text-[#E4C783]">
                {githubInstallCmd}
              </code>
              <button
                type="button"
                onClick={() => copyCommand('github', githubInstallCmd)}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-[#C6A052]/25 px-2.5 py-1 text-[11px] font-medium text-[#F4F0E7] hover:border-[#C6A052] hover:text-[#E4C783]"
              >
                {copiedKey === 'github' ? <Check className="h-3.5 w-3.5 text-[#34D399]" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedKey === 'github' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          </div>

          <div>
            <div className="mb-1 text-[11px] text-[#A6A39B]">Direct Render Mirror Endpoint</div>
            <div className="flex items-center justify-between gap-3 rounded-lg border border-[#C6A052]/20 bg-[#080909] px-3.5 py-2.5">
              <code className="overflow-x-auto whitespace-nowrap font-mono text-xs text-[#F4F0E7]">
                {renderInstallCmd}
              </code>
              <button
                type="button"
                onClick={() => copyCommand('render', renderInstallCmd)}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-[#C6A052]/25 px-2.5 py-1 text-[11px] font-medium text-[#F4F0E7] hover:border-[#C6A052]"
              >
                {copiedKey === 'render' ? <Check className="h-3.5 w-3.5 text-[#34D399]" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedKey === 'render' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 border-t border-[#C6A052]/15 pt-3 text-xs text-[#A6A39B] md:grid-cols-3">
          <div>
            <span className="font-mono text-[#C6A052]">01.</span> Run <code className="font-mono text-[#F4F0E7]">irnix</code> in PowerShell to receive a short-lived session activation code.
          </div>
          <div>
            <span className="font-mono text-[#C6A052]">02.</span> Open CMD and run <code className="font-mono text-[#F4F0E7]">agy &lt;CODE&gt;</code> once to permanently bind this PC.
          </div>
          <div>
            <span className="font-mono text-[#C6A052]">03.</span> Run <code className="font-mono text-[#F4F0E7]">irnix login</code> to sync Firebase Google identity and shared plugins.
          </div>
        </div>
      </div>

      {/* Interactive Safe Diagnostic Console */}
      <div className="space-y-3 rounded-xl border border-[#C6A052]/20 bg-[#101112] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-semibold text-[#F4F0E7]">
              Safe Studio Terminal Diagnostics
            </h2>
            <p className="text-xs text-[#A6A39B]">
              Run allowlisted health, plugin, and desktop bridge probes safely from CAPITAL Studio.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5 text-[11px]">
            {['doctor', 'status', 'plugins list', 'weather London'].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => {
                  setCommandInput(preset);
                  runSafeTerminalCommand(preset);
                }}
                className="rounded-md border border-[#C6A052]/20 bg-[#080909] px-2.5 py-1 font-mono text-[#F4F0E7] hover:border-[#C6A052] hover:text-[#E4C783]"
              >
                {preset}
              </button>
            ))}
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            runSafeTerminalCommand(commandInput);
          }}
          className="flex gap-2"
        >
          <input
            type="text"
            value={commandInput}
            onChange={(e) => setCommandInput(e.target.value)}
            placeholder="Type allowlisted command (doctor, status, plugins list, help)..."
            className="flex-1 rounded-lg border border-[#C6A052]/20 bg-[#080909] px-3 py-2 font-mono text-xs text-[#F4F0E7] placeholder:text-[#A6A39B]/60 focus:border-[#C6A052] focus:outline-none"
          />
          <button
            type="submit"
            disabled={runningCmd}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#C6A052] px-4 py-2 text-xs font-semibold text-[#080909] hover:bg-[#E4C783] disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" />
            <span>{runningCmd ? 'Running...' : 'Run'}</span>
          </button>
        </form>

        <pre className="max-h-64 overflow-auto rounded-lg border border-[#C6A052]/20 bg-[#080909] p-3.5 font-mono text-xs leading-relaxed text-[#E4C783]">
          {consoleOutput}
        </pre>
      </div>

      {/* CLI Command Reference & Registered Devices */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-[#C6A052]/20 bg-[#101112] p-5">
          <h2 className="font-display text-base font-semibold text-[#F4F0E7]">Verified CLI Commands</h2>
          <div className="mt-3 divide-y divide-[#C6A052]/10 text-xs">
            {cliCommands.map((item) => (
              <div key={item.cmd} className="flex flex-col gap-0.5 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                <code className="font-mono text-[#E4C783]">{item.cmd}</code>
                <span className="text-[#A6A39B]">{item.desc}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-[#C6A052]/20 bg-[#101112] p-5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-[#F4F0E7]">Registered Workstations</h2>
            <KeyRound className="h-4 w-4 text-[#C6A052]" />
          </div>
          {devices.length === 0 ? (
            <p className="mt-4 text-xs leading-relaxed text-[#A6A39B]">
              {devicesNote || 'No registered Windows workstations loaded yet. Run `irnix` and confirm with `agy <CODE>` once on your PC.'}
            </p>
          ) : (
            <div className="mt-3 divide-y divide-[#C6A052]/10 text-xs">
              {devices.map((d) => (
                <div key={d.deviceIdMasked} className="flex items-center justify-between py-2.5">
                  <div>
                    <div className="font-semibold text-[#F4F0E7]">{d.deviceLabel}</div>
                    <div className="font-mono text-[11px] text-[#A6A39B] tabular-nums">
                      {d.deviceIdMasked} · {d.platform}/{d.arch} · v{d.cliVersion}
                    </div>
                  </div>
                  <span
                    className={`font-mono text-[11px] font-semibold uppercase ${
                      d.status === 'active' ? 'text-[#34D399]' : 'text-[#E8A3A3]'
                    }`}
                  >
                    {d.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
