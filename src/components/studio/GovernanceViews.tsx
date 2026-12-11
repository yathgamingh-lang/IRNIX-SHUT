import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Cpu,
  Download,
  Gamepad2,
  Laptop,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  WifiOff,
} from 'lucide-react';
import type {
  AppSettings,
  AuditLogEntry,
  AutomationRoutine,
  MemoryItem,
  PluginItem,
} from '../../core/types';

/* ---------------- MEMORY VIEW ---------------- */
interface MemoryViewProps {
  memories: MemoryItem[];
  memoryEnabled: boolean;
  onToggleMemory: (enabled: boolean) => void;
  onAddMemory: (category: MemoryItem['category'], content: string, pinned: boolean) => Promise<void>;
  onDeleteMemory: (id: string) => Promise<void>;
  onExportPersonalData: () => void;
}

export const MemoryView: React.FC<MemoryViewProps> = ({
  memories,
  memoryEnabled,
  onToggleMemory,
  onAddMemory,
  onDeleteMemory,
  onExportPersonalData,
}) => {
  const [category, setCategory] = useState<MemoryItem['category']>('preference');
  const [content, setContent] = useState('');
  const [search, setSearch] = useState('');

  const filtered = memories.filter(
    (m) => !search.trim() || m.content.toLowerCase().includes(search.toLowerCase())
  );

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!content.trim()) return;
    await onAddMemory(category, content.trim(), false);
    setContent('');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-zinc-900 dark:text-white">
            Personal AI Memory
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Control what IRNIX remembers across sessions. Passwords and secrets are excluded by default.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => onToggleMemory(!memoryEnabled)}
            className={`rounded-lg border px-3.5 py-2 text-xs font-semibold ${
              memoryEnabled
                ? 'border-emerald-500 bg-emerald-500/15 text-emerald-500'
                : 'border-zinc-700 text-zinc-400'
            }`}
          >
            {memoryEnabled ? 'Memory Enabled' : 'Memory Paused'}
          </button>
          <button
            type="button"
            onClick={onExportPersonalData}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 px-3.5 py-2 text-xs font-medium text-emerald-400 hover:bg-emerald-500/10"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export JSON</span>
          </button>
        </div>
      </div>

      <form
        onSubmit={handleAdd}
        className="flex flex-wrap items-center gap-3 rounded-xl border border-emerald-500/20 bg-white p-4 dark:bg-[#0b120e]"
      >
        <select
          aria-label="Memory category"
          value={category}
          onChange={(e) => setCategory(e.target.value as MemoryItem['category'])}
          className="rounded-lg border border-emerald-500/20 bg-zinc-50 px-3 py-2 text-xs dark:bg-[#060908]"
        >
          <option value="preference">Preference</option>
          <option value="project">Project Context</option>
          <option value="instruction">Custom Instruction</option>
          <option value="fact">Fact</option>
        </select>
        <input
          type="text"
          aria-label="New memory content"
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder="Add a preference or project fact (e.g. 'Use pnpm for TypeScript workspaces')..."
          className="min-w-[220px] flex-1 rounded-lg border border-emerald-500/20 bg-zinc-50 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none dark:bg-[#060908]"
        />
        <button
          type="submit"
          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Save Memory</span>
        </button>
      </form>

      <input
        type="text"
        aria-label="Search memories"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Filter saved memories..."
        className="w-full rounded-lg border border-emerald-500/20 bg-white px-3.5 py-2 text-sm dark:bg-[#0b120e]"
      />

      <div className="divide-y divide-emerald-500/15 rounded-xl border border-emerald-500/20 bg-white dark:bg-[#0b120e]">
        {filtered.length === 0 ? (
          <div className="p-6 text-center text-sm text-zinc-500">No memories stored yet.</div>
        ) : (
          filtered.map((m) => (
            <div key={m.id} className="flex items-center justify-between gap-4 p-4">
              <div>
                <div className="text-xs font-medium capitalize text-emerald-500">
                  {m.category} · {new Date(m.createdAt).toLocaleDateString()}
                </div>
                <p className="mt-1 text-sm text-zinc-900 dark:text-zinc-100">{m.content}</p>
              </div>
              <button
                type="button"
                aria-label={`Delete memory ${m.content}`}
                onClick={() => onDeleteMemory(m.id)}
                className="rounded-lg p-2 text-zinc-500 hover:bg-red-500/10 hover:text-red-400"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

/* ---------------- AUTOMATION BUILDER ---------------- */
interface AutomationViewProps {
  routines: AutomationRoutine[];
  onSaveRoutine: (routine: Omit<AutomationRoutine, 'id' | 'risk'> & { id?: string }) => Promise<void>;
  onRunRoutine: (id: string) => Promise<void>;
  onDeleteRoutine: (id: string) => Promise<void>;
}

export const AutomationView: React.FC<AutomationViewProps> = ({
  routines,
  onSaveRoutine,
  onRunRoutine,
  onDeleteRoutine,
}) => {
  const [name, setName] = useState('');
  const [triggerType, setTriggerType] = useState<AutomationRoutine['triggerType']>('voice_phrase');
  const [triggerValue, setTriggerValue] = useState('');
  const [stepsText, setStepsText] = useState('');
  const [error, setError] = useState('');

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const steps = stepsText.split('\n').map((s) => s.trim()).filter(Boolean);
    if (!name.trim() || steps.length === 0) {
      setError('Provide a routine name and at least one step.');
      return;
    }
    setError('');
    await onSaveRoutine({
      name: name.trim(),
      triggerType,
      triggerValue: triggerValue.trim() || (triggerType === 'startup' ? 'On Startup' : 'Manual'),
      steps,
      enabled: true,
    });
    setName('');
    setTriggerValue('');
    setStepsText('');
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-zinc-900 dark:text-white">
          System Automation Builder
        </h1>
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          Build repeatable Windows &amp; AI routines triggered on startup, schedule, voice phrase, or on demand.
        </p>
      </div>

      <form
        onSubmit={handleCreate}
        className="grid grid-cols-1 gap-4 rounded-xl border border-emerald-500/20 bg-white p-5 dark:bg-[#0b120e] md:grid-cols-2"
      >
        <div>
          <label htmlFor="rt-name" className="block text-xs font-medium text-zinc-400">
            Routine Name
          </label>
          <input
            id="rt-name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Morning Developer Setup"
            className="mt-1 w-full rounded-lg border border-emerald-500/20 bg-zinc-50 px-3 py-2 text-sm dark:bg-[#060908]"
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="rt-trigger" className="block text-xs font-medium text-zinc-400">
              Trigger Type
            </label>
            <select
              id="rt-trigger"
              value={triggerType}
              onChange={(e) => setTriggerType(e.target.value as AutomationRoutine['triggerType'])}
              className="mt-1 w-full rounded-lg border border-emerald-500/20 bg-zinc-50 px-3 py-2 text-sm dark:bg-[#060908]"
            >
              <option value="voice_phrase">Voice Phrase</option>
              <option value="startup">On IRNIX Startup</option>
              <option value="schedule">Scheduled Time</option>
              <option value="manual">On Demand</option>
            </select>
          </div>
          <div>
            <label htmlFor="rt-val" className="block text-xs font-medium text-zinc-400">
              Trigger Phrase / Time
            </label>
            <input
              id="rt-val"
              type="text"
              value={triggerValue}
              onChange={(e) => setTriggerValue(e.target.value)}
              placeholder={triggerType === 'schedule' ? '09:00' : 'start coding'}
              className="mt-1 w-full rounded-lg border border-emerald-500/20 bg-zinc-50 px-3 py-2 text-sm dark:bg-[#060908]"
            />
          </div>
        </div>
        <div className="md:col-span-2">
          <label htmlFor="rt-steps" className="block text-xs font-medium text-zinc-400">
            Action Steps (one per line)
          </label>
          <textarea
            id="rt-steps"
            rows={3}
            value={stepsText}
            onChange={(e) => setStepsText(e.target.value)}
            placeholder={'Open VS Code\nOpen Chrome\nEnable Focus Mode'}
            className="mt-1 w-full rounded-lg border border-emerald-500/20 bg-zinc-50 p-3 text-sm dark:bg-[#060908]"
          />
        </div>
        {error && <p className="text-xs text-red-400 md:col-span-2">{error}</p>}
        <div className="md:col-span-2 flex justify-end">
          <button
            type="submit"
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-5 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Create Routine</span>
          </button>
        </div>
      </form>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {routines.map((r) => (
          <div
            key={r.id}
            className="flex flex-col justify-between rounded-xl border border-emerald-500/20 bg-white p-5 dark:bg-[#0b120e]"
          >
            <div>
              <div className="flex items-center justify-between text-xs text-zinc-500">
                <span className="font-medium text-emerald-500">
                  {r.triggerType.replace('_', ' ')} · {r.triggerValue}
                </span>
                <span>{r.risk} Risk</span>
              </div>
              <h2 className="mt-2 font-display text-lg font-semibold text-zinc-900 dark:text-white">
                {r.name}
              </h2>
              <ul className="mt-3 space-y-1 text-xs text-zinc-600 dark:text-zinc-400">
                {r.steps.map((s, idx) => (
                  <li key={idx}>• {s}</li>
                ))}
              </ul>
            </div>
            <div className="mt-4 flex items-center justify-between border-t border-emerald-500/15 pt-3 text-xs">
              <button
                type="button"
                onClick={() => onSaveRoutine({ ...r, enabled: !r.enabled })}
                className={`font-medium ${r.enabled ? 'text-emerald-400' : 'text-zinc-500'}`}
              >
                {r.enabled ? 'Enabled' : 'Disabled'}
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onRunRoutine(r.id)}
                  className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-3 py-1 font-semibold text-emerald-400 hover:bg-emerald-500/25"
                >
                  <Play className="h-3 w-3" />
                  <span>Run</span>
                </button>
                <button
                  type="button"
                  aria-label={`Delete routine ${r.name}`}
                  onClick={() => onDeleteRoutine(r.id)}
                  className="rounded p-1 text-zinc-500 hover:text-red-400"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

/* ---------------- GAMING MODE ---------------- */
interface GamingViewProps {
  telemetry: Record<string, string | number> | null;
  onTroubleshootGame: (prompt: string) => void;
}

export const GamingView: React.FC<GamingViewProps> = ({ telemetry, onTroubleshootGame }) => {
  const [focusMode, setFocusMode] = useState(false);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-zinc-900 dark:text-white">
            Gaming Assistant &amp; Telemetry
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Monitor hardware headroom, toggle Focus Mode, and troubleshoot stutter without anti-cheat interference.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setFocusMode((v) => !v)}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold ${
            focusMode
              ? 'bg-emerald-500 text-zinc-950'
              : 'border border-emerald-500/30 bg-[#0b120e] text-emerald-300'
          }`}
        >
          <Gamepad2 className="h-4 w-4" />
          <span>{focusMode ? 'Focus Mode Active' : 'Enable Focus Mode'}</span>
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-emerald-500/20 bg-white p-4 dark:bg-[#0b120e]">
          <div className="text-xs text-zinc-500">CPU Cores</div>
          <div className="mt-1 font-mono text-2xl font-bold text-zinc-900 dark:text-white">
            {telemetry?.cpuCores ?? navigator.hardwareConcurrency ?? '--'}
          </div>
        </div>
        <div className="rounded-xl border border-emerald-500/20 bg-white p-4 dark:bg-[#0b120e]">
          <div className="text-xs text-zinc-500">Memory Load</div>
          <div className="mt-1 font-mono text-2xl font-bold text-emerald-400">
            {telemetry?.ramPercent ?? '--'}%
          </div>
        </div>
        <div className="rounded-xl border border-emerald-500/20 bg-white p-4 dark:bg-[#0b120e]">
          <div className="text-xs text-zinc-500">Total RAM</div>
          <div className="mt-1 font-mono text-2xl font-bold text-zinc-900 dark:text-white">
            {telemetry?.totalRamGb ?? '--'} GB
          </div>
        </div>
        <div className="rounded-xl border border-emerald-500/20 bg-white p-4 dark:bg-[#0b120e]">
          <div className="text-xs text-zinc-500">Anti-Cheat Policy</div>
          <div className="mt-1 text-sm font-semibold text-emerald-400">
            Zero Injection / Safe
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-emerald-500/20 bg-white p-5 dark:bg-[#0b120e]">
        <h2 className="font-display text-lg font-semibold text-zinc-900 dark:text-white">
          Quick Game Diagnostics
        </h2>
        <p className="mt-1 text-xs text-zinc-500">
          Note: FPS overlays, GPU thermal sensors, and Steam/Epic launches execute inside the native Windows Desktop app.
        </p>
        <div className="mt-4 flex flex-wrap gap-3">
          {[
            'Diagnose frame drops and shader stutter on Windows 11',
            'Optimize background services before competitive gaming',
            'Check common DirectX 12 crash error causes',
          ].map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => onTroubleshootGame(q)}
              className="rounded-lg border border-emerald-500/25 px-3.5 py-2 text-xs font-medium text-emerald-400 hover:bg-emerald-500/10"
            >
              {q}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};

/* ---------------- SECURITY & PERMISSIONS ---------------- */
interface RegisteredDeviceSummary {
  deviceIdHash: string;
  deviceIdMasked: string;
  tokenPrefix: string;
  deviceLabel: string;
  platform: string;
  arch: string;
  cliVersion: string;
  status: 'active' | 'revoked';
  activationCount: number;
  ownerEmail: string | null;
  registeredAt: string;
  lastVerifiedAt: string;
  revokedAt: string | null;
}

interface ActivationAuditEntry {
  id: string;
  eventType: string;
  deviceIdMasked: string | null;
  sessionId: string | null;
  status: string;
  detail: string;
  createdAt: string;
}

interface SecurityViewProps {
  emergencyStop: boolean;
  auditLogs: AuditLogEntry[];
  onToggleEmergencyStop: (active: boolean) => void;
  getFirebaseIdToken?: () => Promise<string | null>;
}

export const SecurityView: React.FC<SecurityViewProps> = ({
  emergencyStop,
  auditLogs,
  onToggleEmergencyStop,
  getFirebaseIdToken,
}) => {
  const [devices, setDevices] = useState<RegisteredDeviceSummary[]>([]);
  const [activationAudit, setActivationAudit] = useState<ActivationAuditEntry[]>([]);
  const [devicesLoading, setDevicesLoading] = useState(false);
  const [devicesError, setDevicesError] = useState('');
  const [revokingHash, setRevokingHash] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState('');

  const loadRegisteredDevices = useCallback(async () => {
    setDevicesLoading(true);
    setDevicesError('');
    try {
      const headers: Record<string, string> = {};
      if (getFirebaseIdToken) {
        const token = await getFirebaseIdToken();
        if (token) headers.Authorization = `Bearer ${token}`;
      }
      const resp = await fetch('/api/activation/devices', { headers });
      const data = (await resp.json().catch(() => ({}))) as {
        devices?: RegisteredDeviceSummary[];
        auditLogs?: ActivationAuditEntry[];
        error?: string;
      };
      if (!resp.ok) {
        setDevicesError(
          data.error ||
            'Sign in with the administrator Google account in Settings -> Google Account to inspect remote device registrations.'
        );
        return;
      }
      setDevices(data.devices || []);
      setActivationAudit(data.auditLogs || []);
    } catch (err) {
      setDevicesError(err instanceof Error ? err.message : 'Unable to fetch registered devices.');
    } finally {
      setDevicesLoading(false);
    }
  }, [getFirebaseIdToken]);

  useEffect(() => {
    loadRegisteredDevices();
  }, [loadRegisteredDevices]);

  const handleRevokeDevice = async (device: RegisteredDeviceSummary) => {
    setRevokingHash(device.deviceIdHash);
    setActionNotice('');
    setDevicesError('');
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (getFirebaseIdToken) {
        const token = await getFirebaseIdToken();
        if (token) headers.Authorization = `Bearer ${token}`;
      }
      const resp = await fetch(`/api/activation/devices/${encodeURIComponent(device.deviceIdHash)}/revoke`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ reason: `Revoked from Security Center (${device.deviceLabel})` }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        message?: string;
        error?: string;
        devices?: RegisteredDeviceSummary[];
        auditLogs?: ActivationAuditEntry[];
      };
      if (!resp.ok || !data.ok) {
        setDevicesError(data.error || data.message || 'Unable to revoke device registration.');
        return;
      }
      if (data.devices) setDevices(data.devices);
      if (data.auditLogs) setActivationAudit(data.auditLogs);
      setActionNotice(`Revoked ${device.deviceLabel} (${device.deviceIdMasked}). That PC will require fresh CMD activation.`);
    } catch (err) {
      setDevicesError(err instanceof Error ? err.message : 'Revocation request failed.');
    } finally {
      setRevokingHash(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-zinc-900 dark:text-white">
            Security &amp; Permission Center
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Inspect risk tiers, manage action approvals, control registered PCs, and halt all Windows automation with Emergency Stop.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onToggleEmergencyStop(!emergencyStop)}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-xs font-bold transition-colors ${
            emergencyStop
              ? 'bg-red-600 text-white hover:bg-red-500'
              : 'border border-red-500/40 bg-red-500/10 text-red-400 hover:bg-red-500/20'
          }`}
        >
          <AlertTriangle className="h-4 w-4" />
          <span>{emergencyStop ? 'EMERGENCY STOP ACTIVE (Click to Clear)' : 'Activate Emergency Stop'}</span>
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="rounded-xl border border-emerald-500/25 bg-white p-4 dark:bg-[#0b120e]">
          <div className="font-mono text-xs font-semibold text-emerald-400">LOW RISK</div>
          <p className="mt-1.5 text-xs text-zinc-500">
            Opening allowlisted apps, searching permitted folders, reading documents and system specs.
          </p>
        </div>
        <div className="rounded-xl border border-amber-500/25 bg-white p-4 dark:bg-[#0b120e]">
          <div className="font-mono text-xs font-semibold text-amber-400">MEDIUM RISK</div>
          <p className="mt-1.5 text-xs text-zinc-500">
            Moving or renaming files, organizing Desktop, adjusting volume, locking PC, visible screen capture.
          </p>
        </div>
        <div className="rounded-xl border border-red-500/25 bg-white p-4 dark:bg-[#0b120e]">
          <div className="font-mono text-xs font-semibold text-red-400">HIGH RISK</div>
          <p className="mt-1.5 text-xs text-zinc-500">
            Deleting files, running scripts, installing software, or shutting down / restarting Windows. Explicit confirmation required.
          </p>
        </div>
      </div>

      {/* Permanent PC Registrations & One-Time Activation */}
      <div className="overflow-hidden rounded-xl border border-emerald-500/20 bg-white dark:bg-[#0b120e]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-emerald-500/15 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <Laptop className="h-4 w-4 text-emerald-400" />
            <div>
              <h2 className="font-display text-sm font-semibold text-zinc-900 dark:text-white">
                Permanent PC Registrations &amp; One-Time Activation
              </h2>
              <p className="text-[11px] text-zinc-500">
                PCs activated via <code className="font-mono text-emerald-400">irnix</code> (PowerShell) +{' '}
                <code className="font-mono text-emerald-400">agy &lt;CODE&gt;</code> (CMD) seal tokens with Windows DPAPI and auto-verify on launch.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={loadRegisteredDevices}
            disabled={devicesLoading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 px-3 py-1.5 text-xs font-medium text-emerald-400 hover:bg-emerald-500/10 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${devicesLoading ? 'animate-spin' : ''}`} />
            <span>{devicesLoading ? 'Refreshing...' : 'Refresh Devices'}</span>
          </button>
        </div>

        {actionNotice && (
          <div className="border-b border-emerald-500/15 bg-emerald-500/10 px-5 py-2.5 text-xs text-emerald-300">
            {actionNotice}
          </div>
        )}
        {devicesError && (
          <div className="border-b border-red-500/20 bg-red-500/10 px-5 py-2.5 text-xs text-red-300">
            {devicesError}
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-emerald-500/15 bg-zinc-50 text-zinc-500 dark:bg-[#060908]">
              <tr>
                <th className="px-4 py-2.5">PC Label / Fingerprint</th>
                <th className="px-4 py-2.5">Environment</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5">Activations</th>
                <th className="px-4 py-2.5">Last Verified</th>
                <th className="px-4 py-2.5 text-right">Control</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-emerald-500/10">
              {devices.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-zinc-500">
                    {devicesLoading
                      ? 'Loading registered devices...'
                      : 'No Windows PCs registered yet. Run `irnix` in PowerShell and verify once in CMD with `agy <SESSION-CODE>`.'}
                  </td>
                </tr>
              ) : (
                devices.map((dev) => (
                  <tr key={dev.deviceIdHash} className="hover:bg-emerald-500/5">
                    <td className="px-4 py-2.5">
                      <div className="font-semibold text-zinc-900 dark:text-white">{dev.deviceLabel}</div>
                      <div className="font-mono text-[11px] text-zinc-500">{dev.deviceIdMasked}</div>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-zinc-400">
                      {dev.platform}/{dev.arch} · CLI v{dev.cliVersion}
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`inline-flex rounded px-2 py-0.5 font-mono text-[11px] font-semibold uppercase ${
                          dev.status === 'active'
                            ? 'bg-emerald-500/15 text-emerald-400'
                            : 'bg-red-500/15 text-red-400'
                        }`}
                      >
                        {dev.status}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-zinc-300">{dev.activationCount}</td>
                    <td className="px-4 py-2.5 font-mono text-zinc-500">
                      {new Date(dev.lastVerifiedAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {dev.status === 'active' ? (
                        <button
                          type="button"
                          disabled={revokingHash === dev.deviceIdHash}
                          onClick={() => handleRevokeDevice(dev)}
                          className="inline-flex items-center gap-1 rounded border border-red-500/40 bg-red-500/10 px-2.5 py-1 text-[11px] font-semibold text-red-400 hover:bg-red-500/20 disabled:opacity-50"
                        >
                          <Ban className="h-3 w-3" />
                          <span>{revokingHash === dev.deviceIdHash ? 'Revoking...' : 'Revoke'}</span>
                        </button>
                      ) : (
                        <span className="font-mono text-[11px] text-zinc-500">
                          {dev.revokedAt ? `Revoked ${new Date(dev.revokedAt).toLocaleDateString()}` : 'Revoked'}
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {activationAudit.length > 0 && (
          <div className="border-t border-emerald-500/15 bg-zinc-50/50 px-5 py-3 dark:bg-[#070d0a]">
            <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
              Recent Activation Security Events
            </div>
            <div className="max-h-40 space-y-1.5 overflow-y-auto text-xs">
              {activationAudit.slice(0, 12).map((ev) => (
                <div key={ev.id} className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="min-w-0 flex-1 truncate text-zinc-300">
                    <span className="font-mono text-emerald-400">{ev.eventType}</span>
                    {ev.deviceIdMasked ? (
                      <span className="mx-1.5 font-mono text-zinc-500">[{ev.deviceIdMasked}]</span>
                    ) : (
                      ' '
                    )}
                    <span className="text-zinc-400">— {ev.detail}</span>
                  </div>
                  <span className="shrink-0 font-mono text-zinc-500">
                    {new Date(ev.createdAt).toLocaleTimeString()}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="overflow-hidden rounded-xl border border-emerald-500/20 bg-white dark:bg-[#0b120e]">
        <div className="border-b border-emerald-500/15 px-5 py-3 font-display text-sm font-semibold text-zinc-900 dark:text-white">
          Action Audit History
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-emerald-500/15 bg-zinc-50 text-zinc-500 dark:bg-[#060908]">
              <tr>
                <th className="px-4 py-2.5">Action</th>
                <th className="px-4 py-2.5">Agent</th>
                <th className="px-4 py-2.5">Risk</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5">Detail</th>
                <th className="px-4 py-2.5">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-emerald-500/10">
              {auditLogs.map((log) => (
                <tr key={log.id} className="hover:bg-emerald-500/5">
                  <td className="px-4 py-2.5 font-mono text-zinc-900 dark:text-white">{log.action}</td>
                  <td className="px-4 py-2.5 capitalize">{log.agentId}</td>
                  <td className="px-4 py-2.5 font-mono">{log.risk}</td>
                  <td className="px-4 py-2.5 font-medium text-emerald-400">{log.status}</td>
                  <td className="px-4 py-2.5 text-zinc-500">{log.detail}</td>
                  <td className="px-4 py-2.5 font-mono text-zinc-500">
                    {new Date(log.createdAt).toLocaleTimeString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

/* ---------------- PLUGINS VIEW ---------------- */
interface PluginsViewProps {
  plugins: PluginItem[];
  onTogglePlugin: (id: string, installed: boolean, enabled: boolean) => Promise<void>;
}

export const PluginsView: React.FC<PluginsViewProps> = ({ plugins, onTogglePlugin }) => {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-zinc-900 dark:text-white">
          Plugins &amp; Extensions
        </h1>
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          Inspect permission scopes, enable or disable modules, and install or uninstall optional extensions.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {plugins.map((p) => (
          <div
            key={p.id}
            className="flex flex-col justify-between rounded-xl border border-emerald-500/20 bg-white p-5 dark:bg-[#0b120e]"
          >
            <div>
              <div className="flex items-center justify-between text-xs text-zinc-500">
                <span className="font-mono">v{p.version}</span>
                <span>{p.installed ? (p.enabled ? 'Active' : 'Disabled') : 'Not Installed'}</span>
              </div>
              <h2 className="mt-2 font-display text-lg font-semibold text-zinc-900 dark:text-white">
                {p.name}
              </h2>
              <p className="mt-1.5 text-xs leading-relaxed text-zinc-500">{p.description}</p>
              <div className="mt-3 text-[11px] text-emerald-400">
                Permissions: {p.permissions.join(' · ')}
              </div>
            </div>
            <div className="mt-4 flex items-center justify-end gap-2 border-t border-emerald-500/15 pt-3 text-xs">
              {!p.installed ? (
                <button
                  type="button"
                  onClick={() => onTogglePlugin(p.id, true, true)}
                  className="rounded-lg bg-emerald-500 px-3.5 py-1.5 font-semibold text-zinc-950 hover:bg-emerald-400"
                >
                  Install
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => onTogglePlugin(p.id, true, !p.enabled)}
                    className="rounded-lg border border-emerald-500/30 px-3 py-1.5 font-medium text-emerald-400"
                  >
                    {p.enabled ? 'Disable' : 'Enable'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onTogglePlugin(p.id, false, false)}
                    className="rounded-lg border border-zinc-700 px-3 py-1.5 text-zinc-400 hover:text-red-400"
                  >
                    Uninstall
                  </button>
                </>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

/* ---------------- OFFLINE & LOCAL AI VIEW ---------------- */
interface OfflineViewProps {
  settings: AppSettings;
  telemetry: Record<string, string | number> | null;
  onUpdateSettings: (partial: Partial<AppSettings>) => Promise<void>;
}

export const OfflineView: React.FC<OfflineViewProps> = ({
  settings,
  telemetry,
  onUpdateSettings,
}) => {
  const localModels = [
    { name: 'Qwen 3.5 (2B)', size: '1.3 GB', role: 'Balanced local assistant + Hindi/English' },
    { name: 'Llama 3.2 (1B)', size: '801 MB', role: 'Fast ultra-light local chat & tool routing' },
    { name: 'Gemma 3 (1B)', size: '815 MB', role: 'Compact local reasoning & writing' },
    { name: 'DeepSeek R1 Distill (1.5B)', size: '1.1 GB', role: 'Step-by-step local reasoning' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-zinc-900 dark:text-white">
            Offline &amp; Local AI Mode
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Run private local models via Ollama (`{settings.ollamaUrl}`) and browser/Windows local speech without cloud requests.
          </p>
        </div>
        <button
          type="button"
          onClick={() =>
            onUpdateSettings({
              offlineMode: !settings.offlineMode,
              provider: !settings.offlineMode ? 'ollama' : 'gemini',
            })
          }
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold ${
            settings.offlineMode
              ? 'bg-emerald-500 text-zinc-950'
              : 'border border-emerald-500/30 bg-[#0b120e] text-emerald-300'
          }`}
        >
          <WifiOff className="h-4 w-4" />
          <span>{settings.offlineMode ? 'Offline Mode Active' : 'Go Offline (Ollama)'}</span>
        </button>
      </div>

      <div className="rounded-xl border border-emerald-500/20 bg-white p-5 dark:bg-[#0b120e]">
        <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-white">
          <Cpu className="h-4 w-4 text-emerald-400" />
          <span>Hardware Readiness Check</span>
        </div>
        <div className="mt-3 grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
          <div>
            <span className="text-zinc-500">Logical CPU Cores:</span>{' '}
            <span className="font-mono text-white">{telemetry?.cpuCores ?? navigator.hardwareConcurrency}</span>
          </div>
          <div>
            <span className="text-zinc-500">System RAM:</span>{' '}
            <span className="font-mono text-white">{telemetry?.totalRamGb ?? '8+'} GB</span>
          </div>
          <div>
            <span className="text-zinc-500">Recommended Tier:</span>{' '}
            <span className="font-mono text-emerald-400">Qwen 3.5 (2B) / Llama 3.2</span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {localModels.map((m) => (
          <div
            key={m.name}
            className="flex items-center justify-between rounded-xl border border-emerald-500/20 bg-white p-4 dark:bg-[#0b120e]"
          >
            <div>
              <div className="font-display text-base font-semibold text-zinc-900 dark:text-white">
                {m.name}
              </div>
              <div className="mt-1 text-xs text-zinc-500">
                {m.size} · {m.role}
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                onUpdateSettings({
                  provider: 'ollama',
                  model: m.name.toLowerCase().split(' ')[0],
                  offlineMode: true,
                })
              }
              className="rounded-lg border border-emerald-500/30 px-3 py-1.5 text-xs font-medium text-emerald-400 hover:bg-emerald-500/10"
            >
              Select
            </button>
          </div>
        ))}
      </div>
    </div>
  );
};

/* ---------------- SETTINGS & PROVIDER CONFIGURATION ---------------- */
interface FirebaseAccountProps {
  uid: string;
  email: string | null;
  displayName: string | null;
}

interface SettingsViewProps {
  settings: AppSettings;
  geminiConfigured: boolean;
  firebaseUser: FirebaseAccountProps | null;
  onSignInGoogle: () => Promise<void>;
  onSwitchGoogle: () => Promise<void>;
  onReauthGoogle: () => Promise<void>;
  onSignOutGoogle: () => Promise<void>;
  onDeleteGoogleAccount: () => Promise<void>;
  onUpdateSettings: (partial: Partial<AppSettings>) => Promise<void>;
  onResetSettings: () => Promise<void>;
  onClearHistory: () => Promise<void>;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  geminiConfigured,
  firebaseUser,
  onSignInGoogle,
  onSwitchGoogle,
  onReauthGoogle,
  onSignOutGoogle,
  onDeleteGoogleAccount,
  onUpdateSettings,
  onResetSettings,
  onClearHistory,
}) => {
  const [tab, setTab] = useState<'general' | 'account' | 'appearance' | 'providers' | 'voice' | 'privacy' | 'app'>(
    'general'
  );
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const [authStatus, setAuthStatus] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  const runAuthAction = async (fn: () => Promise<void>, successMessage: string) => {
    setAuthBusy(true);
    setAuthStatus('');
    try {
      await fn();
      setAuthStatus(successMessage);
    } catch (err) {
      setAuthStatus(err instanceof Error ? err.message : 'Account action failed.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const resp = await fetch('/api/ai/test-connection', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings),
      });
      const data = (await resp.json()) as { ok: boolean; message: string };
      setTestResult(data);
    } catch (err) {
      setTestResult({ ok: false, message: err instanceof Error ? err.message : 'Test failed.' });
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-zinc-900 dark:text-white">
          Settings &amp; Provider Configuration
        </h1>
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          Manage your Google account sync, appearance, AI providers, local Ollama endpoints, voice preferences, and privacy controls.
        </p>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-emerald-500/15 pb-3">
        {(
          [
            { id: 'general', label: 'General' },
            { id: 'account', label: 'Google Account' },
            { id: 'appearance', label: 'Appearance' },
            { id: 'providers', label: 'AI Providers' },
            { id: 'voice', label: 'Voice' },
            { id: 'privacy', label: 'Privacy' },
            { id: 'app', label: 'Application' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              tab === t.id
                ? 'bg-emerald-500 text-zinc-950'
                : 'text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="rounded-xl border border-emerald-500/20 bg-white p-6 dark:bg-[#0b120e]">
        {tab === 'general' && (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <div>
              <label htmlFor="set-name" className="block text-xs font-medium text-zinc-400">
                Your Name
              </label>
              <input
                id="set-name"
                type="text"
                value={settings.userName}
                onChange={(e) => onUpdateSettings({ userName: e.target.value })}
                className="mt-1.5 w-full rounded-lg border border-emerald-500/20 bg-zinc-50 px-3 py-2 text-sm dark:bg-[#060908]"
              />
            </div>
            <div>
              <label htmlFor="set-lang" className="block text-xs font-medium text-zinc-400">
                Preferred Language
              </label>
              <select
                id="set-lang"
                value={settings.language}
                onChange={(e) => onUpdateSettings({ language: e.target.value })}
                className="mt-1.5 w-full rounded-lg border border-emerald-500/20 bg-zinc-50 px-3 py-2 text-sm dark:bg-[#060908]"
              >
                <option>English (US)</option>
                <option>Hinglish</option>
                <option>Hindi</option>
                <option>Spanish</option>
              </select>
            </div>
            <label className="flex items-center gap-2.5 text-sm text-zinc-300">
              <input
                type="checkbox"
                checked={settings.startupOnBoot}
                onChange={(e) => onUpdateSettings({ startupOnBoot: e.target.checked })}
                className="accent-emerald-500"
              />
              <span>Launch on Windows Startup (Desktop App)</span>
            </label>
            <label className="flex items-center gap-2.5 text-sm text-zinc-300">
              <input
                type="checkbox"
                checked={settings.notifications}
                onChange={(e) => onUpdateSettings({ notifications: e.target.checked })}
                className="accent-emerald-500"
              />
              <span>Enable Task &amp; Reminder Notifications</span>
            </label>
          </div>
        )}

        {tab === 'account' && (
          <div className="space-y-4">
            <div className="rounded-lg border border-emerald-500/20 bg-zinc-50 p-4 dark:bg-[#060908]">
              <div className="text-xs text-zinc-500">Firebase Google Authentication</div>
              <div className="mt-1 text-sm font-semibold text-zinc-900 dark:text-white">
                {firebaseUser
                  ? `Signed in as ${firebaseUser.displayName || 'Google User'} (${firebaseUser.email || firebaseUser.uid})`
                  : 'Not signed in — local SQLite session active'}
              </div>
              <p className="mt-1 text-xs text-zinc-500">
                Sign in with your Google account to sync custom agents across devices and display your verified email inside connected IRNIX sessions.
              </p>
            </div>

            {authStatus && (
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2 text-xs text-emerald-300">
                {authStatus}
              </div>
            )}

            <div className="flex flex-wrap gap-3">
              {!firebaseUser ? (
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={() => runAuthAction(onSignInGoogle, 'Signed in with Google account.')}
                  className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-60"
                >
                  Sign in with Google
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={() => runAuthAction(onSwitchGoogle, 'Switched Google account.')}
                    className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-60"
                  >
                    Switch Account
                  </button>
                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={() => runAuthAction(onReauthGoogle, 'Reauthentication completed.')}
                    className="rounded-lg border border-emerald-500/30 px-4 py-2 text-xs font-medium text-emerald-300 hover:bg-emerald-500/10 disabled:opacity-60"
                  >
                    Reauthenticate
                  </button>
                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={() => runAuthAction(onSignOutGoogle, 'Signed out.')}
                    className="rounded-lg border border-zinc-700 px-4 py-2 text-xs font-medium text-zinc-300 hover:border-zinc-500 disabled:opacity-60"
                  >
                    Sign Out
                  </button>
                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={() =>
                      runAuthAction(onDeleteGoogleAccount, 'Deleted Firebase account & profile.')
                    }
                    className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-2 text-xs font-semibold text-red-400 hover:bg-red-500/20 disabled:opacity-60"
                  >
                    Delete Account
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        {tab === 'appearance' && (
          <div className="space-y-5">
            <div>
              <span className="block text-xs font-medium text-zinc-400">Theme Mode</span>
              <div className="mt-2 flex flex-wrap gap-2">
                {(['dark', 'light', 'system'] as const).map((th) => (
                  <button
                    key={th}
                    type="button"
                    onClick={() => onUpdateSettings({ theme: th })}
                    className={`rounded-lg border px-4 py-2 text-xs font-semibold capitalize ${
                      settings.theme === th
                        ? 'border-emerald-500 bg-emerald-500 text-zinc-950'
                        : 'border-emerald-500/20 text-zinc-400'
                    }`}
                  >
                    {th}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label htmlFor="set-accent" className="block text-xs font-medium text-zinc-400">
                Accent Color
              </label>
              <div className="mt-2 flex items-center gap-3">
                {['#22c55e', '#4ade80', '#10b981', '#06b6d4'].map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Select accent color ${c}`}
                    onClick={() => onUpdateSettings({ accentColor: c })}
                    style={{ backgroundColor: c }}
                    className={`h-7 w-7 rounded-full border-2 ${
                      settings.accentColor === c ? 'border-white scale-110' : 'border-transparent'
                    }`}
                  />
                ))}
              </div>
            </div>
            <label className="flex items-center gap-2.5 text-sm text-zinc-300">
              <input
                type="checkbox"
                checked={settings.reduceMotion}
                onChange={(e) => onUpdateSettings({ reduceMotion: e.target.checked })}
                className="accent-emerald-500"
              />
              <span>Reduce Animations &amp; Particle Motion</span>
            </label>
          </div>
        )}

        {tab === 'providers' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-500/20 bg-zinc-50 p-4 dark:bg-[#060908]">
              <div className="flex items-center gap-2.5 text-xs">
                {geminiConfigured ? (
                  <ShieldCheck className="h-4 w-4 text-emerald-400" />
                ) : (
                  <ShieldAlert className="h-4 w-4 text-amber-400" />
                )}
                <span>
                  {geminiConfigured
                    ? 'Google Gemini Server Environment is active and secured via backend proxy.'
                    : 'Server Gemini key not detected in environment secrets. Local Ollama remains available.'}
                </span>
              </div>
              <button
                type="button"
                onClick={handleTestConnection}
                disabled={testing}
                className="rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
              >
                {testing ? 'Testing...' : 'Test Connection'}
              </button>
            </div>

            {testResult && (
              <div
                className={`rounded-lg border px-4 py-2.5 text-xs ${
                  testResult.ok
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                    : 'border-red-500/30 bg-red-500/10 text-red-300'
                }`}
              >
                {testResult.message}
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label htmlFor="set-provider" className="block text-xs font-medium text-zinc-400">
                  Active AI Provider
                </label>
                <select
                  id="set-provider"
                  value={settings.provider}
                  onChange={(e) =>
                    onUpdateSettings({
                      provider: e.target.value as AppSettings['provider'],
                      offlineMode: e.target.value === 'ollama',
                    })
                  }
                  className="mt-1.5 w-full rounded-lg border border-emerald-500/20 bg-zinc-50 px-3 py-2 text-sm dark:bg-[#060908]"
                >
                  <option value="gemini">Google Gemini (Server Managed)</option>
                  <option value="ollama">Ollama Local (Free / Offline)</option>
                  <option value="custom">Custom OpenAI-Compatible Endpoint</option>
                </select>
              </div>
              <div>
                <label htmlFor="set-model" className="block text-xs font-medium text-zinc-400">
                  Default Model
                </label>
                <select
                  id="set-model"
                  value={settings.model}
                  onChange={(e) => onUpdateSettings({ model: e.target.value })}
                  className="mt-1.5 w-full rounded-lg border border-emerald-500/20 bg-zinc-50 px-3 py-2 text-sm dark:bg-[#060908]"
                >
                  <option value="gemini-4-hydrogen">Gemini 4 Hydrogen (Fast &amp; Capable)</option>
                  <option value="gemini-3.5-flash-lite">Gemini 3.5 Flash Lite</option>
                  <option value="llama3.2">Ollama: llama3.2</option>
                  <option value="qwen2.5-coder">Ollama: qwen2.5-coder</option>
                </select>
              </div>
              <div>
                <label htmlFor="set-ollama" className="block text-xs font-medium text-zinc-400">
                  Ollama Local URL
                </label>
                <input
                  id="set-ollama"
                  type="url"
                  value={settings.ollamaUrl}
                  onChange={(e) => onUpdateSettings({ ollamaUrl: e.target.value })}
                  className="mt-1.5 w-full rounded-lg border border-emerald-500/20 bg-zinc-50 px-3 py-2 font-mono text-xs dark:bg-[#060908]"
                />
              </div>
              <div>
                <label htmlFor="set-thinking" className="block text-xs font-medium text-zinc-400">
                  Reasoning Depth
                </label>
                <select
                  id="set-thinking"
                  value={settings.thinkingLevel}
                  onChange={(e) =>
                    onUpdateSettings({ thinkingLevel: e.target.value as AppSettings['thinkingLevel'] })
                  }
                  className="mt-1.5 w-full rounded-lg border border-emerald-500/20 bg-zinc-50 px-3 py-2 text-sm dark:bg-[#060908]"
                >
                  <option value="LOW">Low (Fastest)</option>
                  <option value="MEDIUM">Medium (Balanced)</option>
                  <option value="HIGH">High (Deep Analysis)</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="set-inst" className="block text-xs font-medium text-zinc-400">
                Custom System Instructions
              </label>
              <textarea
                id="set-inst"
                rows={3}
                value={settings.customInstruction}
                onChange={(e) => onUpdateSettings({ customInstruction: e.target.value })}
                className="mt-1.5 w-full rounded-lg border border-emerald-500/20 bg-zinc-50 p-3 text-sm dark:bg-[#060908]"
              />
            </div>
          </div>
        )}

        {tab === 'voice' && (
          <div className="space-y-4">
            <div>
              <label htmlFor="set-speed" className="block text-xs font-medium text-zinc-400">
                Speaking Speed ({settings.voiceSpeed.toFixed(1)}x)
              </label>
              <input
                id="set-speed"
                type="range"
                min="0.7"
                max="1.5"
                step="0.1"
                value={settings.voiceSpeed}
                onChange={(e) => onUpdateSettings({ voiceSpeed: Number(e.target.value) })}
                className="mt-2 w-full max-w-sm accent-emerald-500"
              />
            </div>
            <label className="flex items-center gap-2.5 text-sm text-zinc-300">
              <input
                type="checkbox"
                checked={settings.wakeWordEnabled}
                onChange={(e) => onUpdateSettings({ wakeWordEnabled: e.target.checked })}
                className="accent-emerald-500"
              />
              <span>Enable &quot;Hey IRNIX&quot; Wake-Word Detection during Listening</span>
            </label>
            <label className="flex items-center gap-2.5 text-sm text-zinc-300">
              <input
                type="checkbox"
                checked={settings.continuousVoice}
                onChange={(e) => onUpdateSettings({ continuousVoice: e.target.checked })}
                className="accent-emerald-500"
              />
              <span>Continuous Voice Conversation Mode</span>
            </label>
          </div>
        )}

        {tab === 'privacy' && (
          <div className="space-y-4">
            <p className="text-sm text-zinc-400">
              All conversations, routines, and memories are stored in local SQLite (<code className="font-mono text-emerald-300">data/irnix_shut.db</code>).
            </p>
            <button
              type="button"
              onClick={onClearHistory}
              className="inline-flex items-center gap-2 rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-2 text-xs font-semibold text-red-400 hover:bg-red-500/20"
            >
              <Trash2 className="h-4 w-4" />
              <span>Clear All Conversation History</span>
            </button>
          </div>
        )}

        {tab === 'app' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
              <div>
                <span className="text-zinc-500">Application Version:</span>{' '}
                <span className="font-mono text-white">IRNIX SHUT AI 2.0.0</span>
              </div>
              <div>
                <span className="text-zinc-500">Database Engine:</span>{' '}
                <span className="font-mono text-white">SQLite (WAL Mode)</span>
              </div>
            </div>
            <button
              type="button"
              onClick={onResetSettings}
              className="inline-flex items-center gap-2 rounded-lg border border-zinc-700 px-4 py-2 text-xs font-medium text-zinc-300 hover:border-emerald-500/40"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset Settings to Default</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
