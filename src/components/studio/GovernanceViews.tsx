import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Cpu,
  Download,
  Gamepad2,
  KeyRound,
  Laptop,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Settings2,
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
  PluginLogEntry,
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
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#C6A052]/15 pb-5">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#C6A052]">
            Context &amp; Recall
          </p>
          <h1 className="mt-1 font-display text-2xl font-semibold text-[#F4F0E7]">
            Personal AI Memory
          </h1>
          <p className="mt-1 text-sm text-[#A6A39B]">
            Control what IRNIX remembers across sessions. Passwords and secrets are excluded by default.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => onToggleMemory(!memoryEnabled)}
            className={`rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors ${
              memoryEnabled
                ? 'border-[#C6A052] bg-[#C6A052]/15 text-[#E4C783]'
                : 'border-[#C6A052]/20 bg-[#101112] text-[#A6A39B] hover:text-[#F4F0E7]'
            }`}
          >
            {memoryEnabled ? 'Memory Enabled' : 'Memory Paused'}
          </button>
          <button
            type="button"
            onClick={onExportPersonalData}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#C6A052]/25 bg-[#101112] px-3.5 py-2 text-xs font-medium text-[#F4F0E7] hover:border-[#C6A052] hover:text-[#E4C783]"
          >
            <Download className="h-3.5 w-3.5 text-[#C6A052]" />
            <span>Export JSON</span>
          </button>
        </div>
      </div>

      <form
        onSubmit={handleAdd}
        className="flex flex-wrap items-center gap-3 rounded-xl border border-[#C6A052]/20 bg-[#101112] p-4"
      >
        <select
          aria-label="Memory category"
          value={category}
          onChange={(e) => setCategory(e.target.value as MemoryItem['category'])}
          className="rounded-lg border border-[#C6A052]/20 bg-[#080909] px-3 py-2 text-xs text-[#F4F0E7] focus:border-[#C6A052] focus:outline-none"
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
          className="min-w-[220px] flex-1 rounded-lg border border-[#C6A052]/20 bg-[#080909] px-3 py-2 text-sm text-[#F4F0E7] placeholder:text-[#A6A39B]/60 focus:border-[#C6A052] focus:outline-none"
        />
        <button
          type="submit"
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#C6A052] px-4 py-2 text-xs font-semibold text-[#080909] hover:bg-[#E4C783]"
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
        className="w-full rounded-lg border border-[#C6A052]/20 bg-[#101112] px-3.5 py-2 text-sm text-[#F4F0E7] placeholder:text-[#A6A39B]/60 focus:border-[#C6A052] focus:outline-none"
      />

      <div className="divide-y divide-[#C6A052]/15 rounded-xl border border-[#C6A052]/20 bg-[#101112]">
        {filtered.length === 0 ? (
          <div className="p-6 text-center text-sm text-[#A6A39B]">No memories stored yet.</div>
        ) : (
          filtered.map((m) => (
            <div key={m.id} className="flex items-center justify-between gap-4 p-4">
              <div>
                <div className="font-mono text-xs font-medium capitalize text-[#C6A052]">
                  {m.category} · {new Date(m.createdAt).toLocaleDateString()}
                </div>
                <p className="mt-1 text-sm text-[#F4F0E7]">{m.content}</p>
              </div>
              <button
                type="button"
                aria-label={`Delete memory ${m.content}`}
                onClick={() => onDeleteMemory(m.id)}
                className="rounded-lg p-2 text-[#A6A39B] hover:bg-[#C95B5B]/15 hover:text-[#E8A3A3]"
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
      <div className="border-b border-[#C6A052]/15 pb-5">
        <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#C6A052]">
          Workflow Orchestration
        </p>
        <h1 className="mt-1 font-display text-2xl font-semibold text-[#F4F0E7]">
          System Automation Builder
        </h1>
        <p className="mt-1 text-sm text-[#A6A39B]">
          Build repeatable Windows &amp; AI routines triggered on startup, schedule, voice phrase, or on demand.
        </p>
      </div>

      <form
        onSubmit={handleCreate}
        className="grid grid-cols-1 gap-4 rounded-xl border border-[#C6A052]/20 bg-[#101112] p-5 md:grid-cols-2"
      >
        <div>
          <label htmlFor="rt-name" className="block text-xs font-medium text-[#A6A39B]">
            Routine Name
          </label>
          <input
            id="rt-name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Morning Developer Setup"
            className="mt-1 w-full rounded-lg border border-[#C6A052]/20 bg-[#080909] px-3 py-2 text-sm text-[#F4F0E7] placeholder:text-[#A6A39B]/60 focus:border-[#C6A052] focus:outline-none"
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="rt-trigger" className="block text-xs font-medium text-[#A6A39B]">
              Trigger Type
            </label>
            <select
              id="rt-trigger"
              value={triggerType}
              onChange={(e) => setTriggerType(e.target.value as AutomationRoutine['triggerType'])}
              className="mt-1 w-full rounded-lg border border-[#C6A052]/20 bg-[#080909] px-3 py-2 text-sm text-[#F4F0E7] focus:border-[#C6A052] focus:outline-none"
            >
              <option value="voice_phrase">Voice Phrase</option>
              <option value="startup">On IRNIX Startup</option>
              <option value="schedule">Scheduled Time</option>
              <option value="manual">On Demand</option>
            </select>
          </div>
          <div>
            <label htmlFor="rt-val" className="block text-xs font-medium text-[#A6A39B]">
              Trigger Phrase / Time
            </label>
            <input
              id="rt-val"
              type="text"
              value={triggerValue}
              onChange={(e) => setTriggerValue(e.target.value)}
              placeholder={triggerType === 'schedule' ? '09:00' : 'start coding'}
              className="mt-1 w-full rounded-lg border border-[#C6A052]/20 bg-[#080909] px-3 py-2 text-sm text-[#F4F0E7] placeholder:text-[#A6A39B]/60 focus:border-[#C6A052] focus:outline-none"
            />
          </div>
        </div>
        <div className="md:col-span-2">
          <label htmlFor="rt-steps" className="block text-xs font-medium text-[#A6A39B]">
            Action Steps (one per line)
          </label>
          <textarea
            id="rt-steps"
            rows={3}
            value={stepsText}
            onChange={(e) => setStepsText(e.target.value)}
            placeholder={'Open VS Code\nOpen Chrome\nEnable Focus Mode'}
            className="mt-1 w-full rounded-lg border border-[#C6A052]/20 bg-[#080909] p-3 text-sm text-[#F4F0E7] placeholder:text-[#A6A39B]/60 focus:border-[#C6A052] focus:outline-none"
          />
        </div>
        {error && <p className="text-xs text-[#E8A3A3] md:col-span-2">{error}</p>}
        <div className="flex justify-end md:col-span-2">
          <button
            type="submit"
            className="inline-flex items-center gap-2 rounded-lg bg-[#C6A052] px-5 py-2 text-xs font-semibold text-[#080909] hover:bg-[#E4C783]"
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
            className="flex flex-col justify-between rounded-xl border border-[#C6A052]/20 bg-[#101112] p-5"
          >
            <div>
              <div className="flex items-center justify-between text-xs text-[#A6A39B]">
                <span className="font-medium text-[#C6A052]">
                  {r.triggerType.replace('_', ' ')} · {r.triggerValue}
                </span>
                <span className="font-mono">{r.risk} Risk</span>
              </div>
              <h2 className="mt-2 font-display text-lg font-semibold text-[#F4F0E7]">
                {r.name}
              </h2>
              <ul className="mt-3 space-y-1 text-xs text-[#A6A39B]">
                {r.steps.map((s, idx) => (
                  <li key={idx}>• {s}</li>
                ))}
              </ul>
            </div>
            <div className="mt-4 flex items-center justify-between border-t border-[#C6A052]/15 pt-3 text-xs">
              <button
                type="button"
                onClick={() => onSaveRoutine({ ...r, enabled: !r.enabled })}
                className={`font-medium ${r.enabled ? 'text-[#34D399]' : 'text-[#A6A39B]'}`}
              >
                {r.enabled ? 'Enabled' : 'Disabled'}
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onRunRoutine(r.id)}
                  className="inline-flex items-center gap-1 rounded border border-[#C6A052]/30 bg-[#C6A052]/12 px-3 py-1 font-semibold text-[#E4C783] hover:bg-[#C6A052]/20"
                >
                  <Play className="h-3 w-3" />
                  <span>Run</span>
                </button>
                <button
                  type="button"
                  aria-label={`Delete routine ${r.name}`}
                  onClick={() => onDeleteRoutine(r.id)}
                  className="rounded p-1 text-[#A6A39B] hover:text-[#E8A3A3]"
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
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#C6A052]/15 pb-5">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#C6A052]">
            Performance Telemetry
          </p>
          <h1 className="mt-1 font-display text-2xl font-semibold text-[#F4F0E7]">
            Gaming Assistant &amp; Telemetry
          </h1>
          <p className="mt-1 text-sm text-[#A6A39B]">
            Monitor hardware headroom, toggle Focus Mode, and troubleshoot stutter without anti-cheat interference.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setFocusMode((v) => !v)}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
            focusMode
              ? 'bg-[#C6A052] text-[#080909]'
              : 'border border-[#C6A052]/30 bg-[#101112] text-[#E4C783] hover:border-[#C6A052]'
          }`}
        >
          <Gamepad2 className="h-4 w-4" />
          <span>{focusMode ? 'Focus Mode Active' : 'Enable Focus Mode'}</span>
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-[#C6A052]/20 bg-[#101112] p-4">
          <div className="text-xs text-[#A6A39B]">CPU Cores</div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#F4F0E7] tabular-nums">
            {telemetry?.cpuCores ?? navigator.hardwareConcurrency ?? '--'}
          </div>
        </div>
        <div className="rounded-xl border border-[#C6A052]/20 bg-[#101112] p-4">
          <div className="text-xs text-[#A6A39B]">Memory Load</div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#E4C783] tabular-nums">
            {telemetry?.ramPercent ?? '--'}%
          </div>
        </div>
        <div className="rounded-xl border border-[#C6A052]/20 bg-[#101112] p-4">
          <div className="text-xs text-[#A6A39B]">Total RAM</div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#F4F0E7] tabular-nums">
            {telemetry?.totalRamGb ?? '--'} GB
          </div>
        </div>
        <div className="rounded-xl border border-[#C6A052]/20 bg-[#101112] p-4">
          <div className="text-xs text-[#A6A39B]">Anti-Cheat Policy</div>
          <div className="mt-1 text-sm font-semibold text-[#34D399]">
            Zero Injection / Safe
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-[#C6A052]/20 bg-[#101112] p-5">
        <h2 className="font-display text-lg font-semibold text-[#F4F0E7]">
          Quick Game Diagnostics
        </h2>
        <p className="mt-1 text-xs text-[#A6A39B]">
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
              className="rounded-lg border border-[#C6A052]/25 bg-[#080909] px-3.5 py-2 text-xs font-medium text-[#E4C783] hover:border-[#C6A052] hover:bg-[#C6A052]/10"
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
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#C6A052]/15 pb-5">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#C6A052]">
            Governance &amp; Trust
          </p>
          <h1 className="mt-1 font-display text-2xl font-semibold text-[#F4F0E7]">
            Security &amp; Permission Center
          </h1>
          <p className="mt-1 text-sm text-[#A6A39B]">
            Inspect risk tiers, manage action approvals, control registered PCs, and halt all Windows automation with Emergency Stop.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onToggleEmergencyStop(!emergencyStop)}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-xs font-bold transition-colors ${
            emergencyStop
              ? 'bg-[#C95B5B] text-[#080909] hover:bg-[#E8A3A3]'
              : 'border border-[#C95B5B]/45 bg-[#C95B5B]/10 text-[#E8A3A3] hover:bg-[#C95B5B]/20'
          }`}
        >
          <AlertTriangle className="h-4 w-4" />
          <span>{emergencyStop ? 'EMERGENCY STOP ACTIVE (Click to Clear)' : 'Activate Emergency Stop'}</span>
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="rounded-xl border border-[#C6A052]/20 bg-[#101112] p-4">
          <div className="font-mono text-xs font-semibold text-[#34D399]">LOW RISK</div>
          <p className="mt-1.5 text-xs text-[#A6A39B]">
            Opening allowlisted apps, searching permitted folders, reading documents and system specs.
          </p>
        </div>
        <div className="rounded-xl border border-[#C6A052]/30 bg-[#101112] p-4">
          <div className="font-mono text-xs font-semibold text-[#E4C783]">MEDIUM RISK</div>
          <p className="mt-1.5 text-xs text-[#A6A39B]">
            Moving or renaming files, organizing Desktop, adjusting volume, locking PC, visible screen capture.
          </p>
        </div>
        <div className="rounded-xl border border-[#C95B5B]/35 bg-[#101112] p-4">
          <div className="font-mono text-xs font-semibold text-[#E8A3A3]">HIGH RISK</div>
          <p className="mt-1.5 text-xs text-[#A6A39B]">
            Deleting files, running scripts, installing software, or shutting down / restarting Windows. Explicit confirmation required.
          </p>
        </div>
      </div>

      {/* Permanent PC Registrations & One-Time Activation */}
      <div className="overflow-hidden rounded-xl border border-[#C6A052]/20 bg-[#101112]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#C6A052]/15 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <Laptop className="h-4 w-4 text-[#C6A052]" />
            <div>
              <h2 className="font-display text-sm font-semibold text-[#F4F0E7]">
                Permanent PC Registrations &amp; One-Time Activation
              </h2>
              <p className="text-[11px] text-[#A6A39B]">
                PCs activated via <code className="font-mono text-[#E4C783]">irnix</code> (PowerShell) +{' '}
                <code className="font-mono text-[#E4C783]">agy &lt;CODE&gt;</code> (CMD) seal tokens with Windows DPAPI and auto-verify on launch.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={loadRegisteredDevices}
            disabled={devicesLoading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#C6A052]/25 bg-[#080909] px-3 py-1.5 text-xs font-medium text-[#F4F0E7] hover:border-[#C6A052] hover:text-[#E4C783] disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-[#C6A052] ${devicesLoading ? 'animate-spin' : ''}`} />
            <span>{devicesLoading ? 'Refreshing...' : 'Refresh Devices'}</span>
          </button>
        </div>

        {actionNotice && (
          <div className="border-b border-[#34D399]/25 bg-[#34D399]/10 px-5 py-2.5 text-xs text-[#34D399]">
            {actionNotice}
          </div>
        )}
        {devicesError && (
          <div className="border-b border-[#C95B5B]/30 bg-[#C95B5B]/10 px-5 py-2.5 text-xs text-[#E8A3A3]">
            {devicesError}
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#C6A052]/15 bg-[#080909] text-[#A6A39B]">
              <tr>
                <th className="px-4 py-2.5">PC Label / Fingerprint</th>
                <th className="px-4 py-2.5">Environment</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5">Activations</th>
                <th className="px-4 py-2.5">Last Verified</th>
                <th className="px-4 py-2.5 text-right">Control</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#C6A052]/10">
              {devices.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-[#A6A39B]">
                    {devicesLoading
                      ? 'Loading registered devices...'
                      : 'No Windows PCs registered yet. Run `irnix` in PowerShell and verify once in CMD with `agy <SESSION-CODE>`.'}
                  </td>
                </tr>
              ) : (
                devices.map((dev) => (
                  <tr key={dev.deviceIdHash} className="hover:bg-[#171819]">
                    <td className="px-4 py-2.5">
                      <div className="font-semibold text-[#F4F0E7]">{dev.deviceLabel}</div>
                      <div className="font-mono text-[11px] text-[#A6A39B] tabular-nums">{dev.deviceIdMasked}</div>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[#A6A39B] tabular-nums">
                      {dev.platform}/{dev.arch} · CLI v{dev.cliVersion}
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`font-mono text-[11px] font-semibold uppercase ${
                          dev.status === 'active'
                            ? 'text-[#34D399]'
                            : 'text-[#E8A3A3]'
                        }`}
                      >
                        {dev.status}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[#F4F0E7] tabular-nums">{dev.activationCount}</td>
                    <td className="px-4 py-2.5 font-mono text-[#A6A39B] tabular-nums">
                      {new Date(dev.lastVerifiedAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {dev.status === 'active' ? (
                        <button
                          type="button"
                          disabled={revokingHash === dev.deviceIdHash}
                          onClick={() => handleRevokeDevice(dev)}
                          className="inline-flex items-center gap-1 rounded border border-[#C95B5B]/40 bg-[#C95B5B]/10 px-2.5 py-1 text-[11px] font-semibold text-[#E8A3A3] hover:bg-[#C95B5B]/20 disabled:opacity-50"
                        >
                          <Ban className="h-3 w-3" />
                          <span>{revokingHash === dev.deviceIdHash ? 'Revoking...' : 'Revoke'}</span>
                        </button>
                      ) : (
                        <span className="font-mono text-[11px] text-[#A6A39B]">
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
          <div className="border-t border-[#C6A052]/15 bg-[#080909]/70 px-5 py-3">
            <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[#C6A052]">
              Recent Activation Security Events
            </div>
            <div className="max-h-40 space-y-1.5 overflow-y-auto text-xs">
              {activationAudit.slice(0, 12).map((ev) => (
                <div key={ev.id} className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="min-w-0 flex-1 truncate text-[#F4F0E7]">
                    <span className="font-mono text-[#E4C783]">{ev.eventType}</span>
                    {ev.deviceIdMasked ? (
                      <span className="mx-1.5 font-mono text-[#A6A39B]">[{ev.deviceIdMasked}]</span>
                    ) : (
                      ' '
                    )}
                    <span className="text-[#A6A39B]">— {ev.detail}</span>
                  </div>
                  <span className="shrink-0 font-mono text-[#A6A39B] tabular-nums">
                    {new Date(ev.createdAt).toLocaleTimeString()}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="overflow-hidden rounded-xl border border-[#C6A052]/20 bg-[#101112]">
        <div className="border-b border-[#C6A052]/15 px-5 py-3 font-display text-sm font-semibold text-[#F4F0E7]">
          Action Audit History
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#C6A052]/15 bg-[#080909] text-[#A6A39B]">
              <tr>
                <th className="px-4 py-2.5">Action</th>
                <th className="px-4 py-2.5">Agent</th>
                <th className="px-4 py-2.5">Risk</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5">Detail</th>
                <th className="px-4 py-2.5">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#C6A052]/10">
              {auditLogs.map((log) => (
                <tr key={log.id} className="hover:bg-[#171819]">
                  <td className="px-4 py-2.5 font-mono text-[#F4F0E7]">{log.action}</td>
                  <td className="px-4 py-2.5 capitalize text-[#A6A39B]">{log.agentId}</td>
                  <td className="px-4 py-2.5 font-mono text-[#E4C783]">{log.risk}</td>
                  <td className="px-4 py-2.5 font-medium text-[#34D399]">{log.status}</td>
                  <td className="px-4 py-2.5 text-[#A6A39B]">{log.detail}</td>
                  <td className="px-4 py-2.5 font-mono text-[#A6A39B] tabular-nums">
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
  onRefreshPlugins?: (nextPlugins: PluginItem[]) => void;
  onTogglePlugin: (id: string, installed: boolean, enabled: boolean) => Promise<void>;
}

export const PluginsView: React.FC<PluginsViewProps> = ({
  plugins,
  onRefreshPlugins,
  onTogglePlugin,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [platformFilter, setPlatformFilter] = useState<string>('all');
  const [selectedPluginId, setSelectedPluginId] = useState<string | null>(null);
  const [configDraft, setConfigDraft] = useState<Record<string, string>>({});
  const [secretDraft, setSecretDraft] = useState<Record<string, string>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [actionOutput, setActionOutput] = useState<{ pluginId: string; data: unknown } | null>(null);
  const [logs, setLogs] = useState<PluginLogEntry[]>([]);

  const loadLogs = useCallback(async () => {
    try {
      const resp = await fetch('/api/plugins/logs');
      if (resp.ok) {
        const data = (await resp.json()) as { logs?: PluginLogEntry[] };
        setLogs(data.logs || []);
      }
    } catch {
      // Ignore transient offline log fetch errors
    }
  }, []);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  const applyServerPlugins = (data: { plugins?: PluginItem[]; logs?: PluginLogEntry[] }) => {
    if (data.plugins && onRefreshPlugins) {
      onRefreshPlugins(data.plugins);
    }
    if (data.logs) {
      setLogs(data.logs);
    } else {
      loadLogs();
    }
  };

  const openConfigure = (plugin: PluginItem) => {
    if (selectedPluginId === plugin.id) {
      setSelectedPluginId(null);
      return;
    }
    const nextDraft: Record<string, string> = {};
    for (const [k, v] of Object.entries(plugin.config || {})) {
      nextDraft[k] = typeof v === 'string' ? v : JSON.stringify(v);
    }
    setConfigDraft(nextDraft);
    setSecretDraft({});
    setSelectedPluginId(plugin.id);
  };

  const handleLifecycle = async (pluginId: string, action: 'install' | 'uninstall' | 'update') => {
    setBusyKey(`${pluginId}:${action}`);
    setStatusNotice(null);
    try {
      const resp = await fetch(`/api/plugins/${encodeURIComponent(pluginId)}/${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ actor: 'capital-studio' }),
      });
      const data = (await resp.json()) as { plugins?: PluginItem[]; logs?: PluginLogEntry[]; error?: string };
      if (!resp.ok) {
        throw new Error(data.error || `Plugin ${action} failed`);
      }
      applyServerPlugins(data);
      setStatusNotice({ kind: 'ok', text: `Plugin ${action} completed.` });
    } catch (err) {
      setStatusNotice({ kind: 'err', text: err instanceof Error ? err.message : `Failed to ${action}` });
    } finally {
      setBusyKey(null);
    }
  };

  const handleSaveConfig = async (plugin: PluginItem) => {
    setBusyKey(`${plugin.id}:config`);
    setStatusNotice(null);
    try {
      const parsedConfig: Record<string, unknown> = {};
      for (const [k, rawVal] of Object.entries(configDraft)) {
        const trimmed = rawVal.trim();
        if (trimmed === 'true') parsedConfig[k] = true;
        else if (trimmed === 'false') parsedConfig[k] = false;
        else if (trimmed !== '' && !Number.isNaN(Number(trimmed)) && !/^0\d/.test(trimmed)) {
          parsedConfig[k] = Number(trimmed);
        } else if ((trimmed.startsWith('[') && trimmed.endsWith(']')) || (trimmed.startsWith('{') && trimmed.endsWith('}'))) {
          try {
            parsedConfig[k] = JSON.parse(trimmed);
          } catch {
            parsedConfig[k] = trimmed;
          }
        } else {
          parsedConfig[k] = rawVal;
        }
      }
      const resp = await fetch(`/api/plugins/${encodeURIComponent(plugin.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          installed: plugin.installed,
          enabled: plugin.enabled,
          config: parsedConfig,
          actor: 'capital-studio',
        }),
      });
      const data = (await resp.json()) as { plugins?: PluginItem[]; logs?: PluginLogEntry[]; error?: string };
      if (!resp.ok) {
        throw new Error(data.error || 'Failed to save configuration');
      }
      applyServerPlugins(data);
      setStatusNotice({ kind: 'ok', text: `Saved configuration for ${plugin.name}.` });
    } catch (err) {
      setStatusNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Configuration save failed' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleSaveSecret = async (pluginId: string, secretKey: string) => {
    const val = secretDraft[secretKey] || '';
    setBusyKey(`${pluginId}:secret:${secretKey}`);
    setStatusNotice(null);
    try {
      const resp = await fetch(`/api/plugins/${encodeURIComponent(pluginId)}/secrets`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ secretKey, secretValue: val, actor: 'capital-studio' }),
      });
      const data = (await resp.json()) as { plugins?: PluginItem[]; logs?: PluginLogEntry[]; error?: string };
      if (!resp.ok) {
        throw new Error(data.error || 'Failed to store secret');
      }
      applyServerPlugins(data);
      setSecretDraft((prev) => ({ ...prev, [secretKey]: '' }));
      setStatusNotice({
        kind: 'ok',
        text: val.trim() ? `Encrypted & saved ${secretKey} on server.` : `Cleared ${secretKey}.`,
      });
    } catch (err) {
      setStatusNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Secret update failed' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleTestPlugin = async (pluginId: string) => {
    setBusyKey(`${pluginId}:test`);
    setStatusNotice(null);
    try {
      const resp = await fetch(`/api/plugins/${encodeURIComponent(pluginId)}/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ actor: 'capital-studio' }),
      });
      const data = (await resp.json()) as {
        plugin?: PluginItem;
        plugins?: PluginItem[];
        logs?: PluginLogEntry[];
        error?: string;
      };
      if (!resp.ok) {
        throw new Error(data.error || 'Connection test failed');
      }
      applyServerPlugins(data);
      setStatusNotice({
        kind: data.plugin?.lastStatus === 'ok' ? 'ok' : 'err',
        text: data.plugin?.lastMessage || 'Test completed.',
      });
    } catch (err) {
      setStatusNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Test request failed' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleExecuteAction = async (pluginId: string, actionId: string) => {
    setBusyKey(`${pluginId}:exec:${actionId}`);
    setStatusNotice(null);
    try {
      const resp = await fetch(`/api/plugins/${encodeURIComponent(pluginId)}/execute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ actionId, actor: 'capital-studio' }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        output?: unknown;
        plugins?: PluginItem[];
        logs?: PluginLogEntry[];
        error?: string;
      };
      if (data.plugins || data.logs) applyServerPlugins(data);
      setActionOutput({ pluginId, data: data.output ?? data });
      if (!resp.ok) {
        throw new Error(
          typeof (data.output as { error?: string })?.error === 'string'
            ? (data.output as { error: string }).error
            : data.error || `HTTP ${resp.status}`
        );
      }
      setStatusNotice({ kind: 'ok', text: `Action "${actionId}" completed cleanly.` });
    } catch (err) {
      setStatusNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Action execution failed' });
    } finally {
      setBusyKey(null);
    }
  };

  const categories = ['all', 'system', 'developer', 'research', 'google', 'productivity'];
  const platforms = ['all', 'capital', 'rivalri', 'terminal'];

  const filteredPlugins = plugins.filter((p) => {
    if (categoryFilter !== 'all' && (p.category || 'system') !== categoryFilter) return false;
    if (platformFilter !== 'all' && !(p.platforms || []).includes(platformFilter as 'capital' | 'rivalri' | 'terminal')) {
      return false;
    }
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      const hay = `${p.name} ${p.description} ${p.permissions.join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const installedCount = plugins.filter((p) => p.installed).length;
  const activeCount = plugins.filter((p) => p.installed && p.enabled).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#C6A052]/15 pb-5">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#C6A052]">
            Cross-Client Extensions
          </p>
          <h1 className="mt-1 font-display text-2xl font-semibold text-[#F4F0E7]">
            Shared Plugin Ecosystem
          </h1>
          <p className="mt-1 text-sm text-[#A6A39B]">
            Unified marketplace, AES-256-GCM server secrets, connection health tests, and execution logs shared across IRNIX CAPITAL, RIVALRI, and Terminal.
          </p>
        </div>
        <div className="flex items-center gap-3 text-xs text-[#A6A39B]">
          <span className="font-mono tabular-nums">{installedCount} installed</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums text-[#E4C783]">{activeCount} active</span>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-[#C6A052]/20 bg-[#101112] p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-[#A6A39B]" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search plugins, capabilities, or permission scopes..."
            className="w-full rounded-lg border border-[#C6A052]/20 bg-[#080909] py-2 pr-3 pl-9 text-xs text-[#F4F0E7] placeholder:text-[#A6A39B]/60 focus:border-[#C6A052] focus:outline-none"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-lg border border-[#C6A052]/20 bg-[#080909] p-1">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`rounded-md px-2.5 py-1 text-[11px] font-medium capitalize whitespace-nowrap transition-colors ${
                  categoryFilter === cat
                    ? 'bg-[#C6A052] text-[#080909]'
                    : 'text-[#A6A39B] hover:text-[#F4F0E7]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1 rounded-lg border border-[#C6A052]/20 bg-[#080909] p-1">
            {platforms.map((plat) => (
              <button
                key={plat}
                type="button"
                onClick={() => setPlatformFilter(plat)}
                className={`rounded-md px-2.5 py-1 text-[11px] font-medium capitalize whitespace-nowrap transition-colors ${
                  platformFilter === plat
                    ? 'bg-[#C6A052]/20 text-[#E4C783]'
                    : 'text-[#A6A39B] hover:text-[#F4F0E7]'
                }`}
              >
                {plat}
              </button>
            ))}
          </div>
        </div>
      </div>

      {statusNotice && (
        <div
          className={`flex items-center justify-between rounded-xl border px-4 py-3 text-xs ${
            statusNotice.kind === 'ok'
              ? 'border-[#34D399]/35 bg-[#34D399]/10 text-[#34D399]'
              : 'border-[#C95B5B]/40 bg-[#C95B5B]/10 text-[#E8A3A3]'
          }`}
        >
          <span>{statusNotice.text}</span>
          <button
            type="button"
            onClick={() => setStatusNotice(null)}
            className="ml-3 text-[11px] underline opacity-80 hover:opacity-100"
          >
            Dismiss
          </button>
        </div>
      )}

      {filteredPlugins.length === 0 ? (
        <div className="rounded-xl border border-[#C6A052]/20 bg-[#101112] p-8 text-center text-xs text-[#A6A39B]">
          No plugins matched your current filters. Clear search or switch category tabs to see all modules.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {filteredPlugins.map((p) => {
            const hasUpdate = Boolean(p.latestVersion && p.latestVersion !== p.version);
            const isExpanded = selectedPluginId === p.id;
            const configuredSecrets = p.configuredSecrets || [];
            const secretKeys = p.secretKeys || [];
            const configEntries = Object.entries(p.config || {});
            return (
              <div
                key={p.id}
                className="flex flex-col justify-between rounded-xl border border-[#C6A052]/20 bg-[#101112] p-5"
              >
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#A6A39B]">
                    <div className="flex items-center gap-2 font-mono tabular-nums">
                      <span>v{p.version}</span>
                      <span aria-hidden="true">·</span>
                      <span className="capitalize">{p.category || 'system'}</span>
                      <span aria-hidden="true">·</span>
                      <span>{(p.platforms || ['capital']).join(', ')}</span>
                    </div>
                    <span
                      className={`font-mono text-[11px] font-semibold ${
                        !p.installed
                          ? 'text-[#A6A39B]'
                          : p.enabled
                          ? 'text-[#34D399]'
                          : 'text-[#C6A052]'
                      }`}
                    >
                      {!p.installed ? 'Not Installed' : p.enabled ? 'Enabled' : 'Paused'}
                    </span>
                  </div>

                  <div className="mt-2 flex items-center justify-between gap-2">
                    <h2 className="font-display text-lg font-semibold text-[#F4F0E7]">{p.name}</h2>
                    {p.requiresOAuth && (
                      <span className="text-[11px] font-medium text-[#E4C783]">
                        OAuth Required ({p.oauthProvider || 'oauth'})
                      </span>
                    )}
                  </div>

                  <p className="mt-1.5 text-xs leading-relaxed text-[#A6A39B]">{p.description}</p>

                  <div className="mt-3 text-[11px] text-[#A6A39B]">
                    <span className="text-[#8F7545]">Scopes:</span> {p.permissions.join(' · ')}
                  </div>

                  {p.lastMessage && (
                    <div
                      className={`mt-3 rounded-lg border px-3 py-2 text-[11px] ${
                        p.lastStatus === 'ok'
                          ? 'border-[#34D399]/30 bg-[#080909] text-[#34D399]'
                          : p.lastStatus === 'error'
                          ? 'border-[#C95B5B]/35 bg-[#080909] text-[#E8A3A3]'
                          : 'border-[#C6A052]/25 bg-[#080909] text-[#E4C783]'
                      }`}
                    >
                      {p.lastMessage}
                    </div>
                  )}
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#C6A052]/15 pt-3 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={busyKey === `${p.id}:test`}
                      onClick={() => handleTestPlugin(p.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#C6A052]/25 bg-[#080909] px-2.5 py-1.5 font-medium text-[#F4F0E7] hover:border-[#C6A052] hover:text-[#E4C783] disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5 text-[#C6A052]" />
                      <span>{busyKey === `${p.id}:test` ? 'Testing...' : 'Test'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openConfigure(p)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#C6A052]/25 bg-[#080909] px-2.5 py-1.5 font-medium text-[#F4F0E7] hover:border-[#C6A052]"
                    >
                      <Settings2 className="h-3.5 w-3.5 text-[#C6A052]" />
                      <span>{isExpanded ? 'Close' : 'Configure & Run'}</span>
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {hasUpdate && p.installed && (
                      <button
                        type="button"
                        disabled={busyKey === `${p.id}:update`}
                        onClick={() => handleLifecycle(p.id, 'update')}
                        className="rounded-lg border border-[#C6A052]/35 bg-[#C6A052]/12 px-2.5 py-1.5 font-medium text-[#E4C783] hover:bg-[#C6A052]/20"
                      >
                        Update to v{p.latestVersion}
                      </button>
                    )}
                    {!p.installed ? (
                      <button
                        type="button"
                        disabled={busyKey === `${p.id}:install`}
                        onClick={() => handleLifecycle(p.id, 'install')}
                        className="rounded-lg bg-[#C6A052] px-3.5 py-1.5 font-semibold text-[#080909] hover:bg-[#E4C783] disabled:opacity-50"
                      >
                        {busyKey === `${p.id}:install` ? 'Installing...' : 'Install'}
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => onTogglePlugin(p.id, true, !p.enabled)}
                          className="rounded-lg border border-[#C6A052]/30 px-3 py-1.5 font-medium text-[#E4C783] hover:bg-[#C6A052]/10"
                        >
                          {p.enabled ? 'Disable' : 'Enable'}
                        </button>
                        <button
                          type="button"
                          disabled={busyKey === `${p.id}:uninstall`}
                          onClick={() => handleLifecycle(p.id, 'uninstall')}
                          className="rounded-lg border border-[#C6A052]/20 px-3 py-1.5 text-[#A6A39B] hover:border-[#C95B5B]/45 hover:text-[#E8A3A3]"
                        >
                          Uninstall
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {isExpanded && (
                  <div className="mt-4 space-y-4 border-t border-[#C6A052]/15 pt-4 text-xs">
                    {configEntries.length > 0 && (
                      <div className="space-y-2">
                        <div className="font-semibold text-[#F4F0E7]">Runtime Configuration</div>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          {configEntries.map(([key]) => (
                            <label key={key} className="block space-y-1">
                              <span className="font-mono text-[11px] text-[#A6A39B]">{key}</span>
                              <input
                                type="text"
                                value={configDraft[key] ?? ''}
                                onChange={(e) =>
                                  setConfigDraft((prev) => ({ ...prev, [key]: e.target.value }))
                                }
                                className="w-full rounded-lg border border-[#C6A052]/20 bg-[#080909] px-2.5 py-1.5 font-mono text-xs text-[#F4F0E7] focus:border-[#C6A052] focus:outline-none"
                              />
                            </label>
                          ))}
                        </div>
                        <button
                          type="button"
                          disabled={busyKey === `${p.id}:config`}
                          onClick={() => handleSaveConfig(p)}
                          className="rounded-lg border border-[#C6A052]/35 bg-[#C6A052]/12 px-3 py-1.5 font-medium text-[#E4C783] hover:bg-[#C6A052]/20"
                        >
                          {busyKey === `${p.id}:config` ? 'Saving...' : 'Save Configuration'}
                        </button>
                      </div>
                    )}

                    {secretKeys.length > 0 && (
                      <div className="space-y-2">
                        <div className="flex items-center gap-1.5 font-semibold text-[#F4F0E7]">
                          <KeyRound className="h-3.5 w-3.5 text-[#C6A052]" />
                          <span>Encrypted Secrets (AES-256-GCM Server Vault)</span>
                        </div>
                        {secretKeys.map((sk) => {
                          const isSaved = configuredSecrets.includes(sk);
                          return (
                            <div key={sk} className="flex flex-wrap items-center gap-2">
                              <input
                                type="password"
                                value={secretDraft[sk] ?? ''}
                                onChange={(e) =>
                                  setSecretDraft((prev) => ({ ...prev, [sk]: e.target.value }))
                                }
                                placeholder={
                                  isSaved
                                    ? `${sk} is stored (enter new value to rotate or leave blank to clear)`
                                    : `Enter ${sk}`
                                }
                                className="min-w-48 flex-1 rounded-lg border border-[#C6A052]/20 bg-[#080909] px-2.5 py-1.5 font-mono text-xs text-[#F4F0E7] placeholder:text-[#A6A39B]/60 focus:border-[#C6A052] focus:outline-none"
                              />
                              <button
                                type="button"
                                disabled={busyKey === `${p.id}:secret:${sk}`}
                                onClick={() => handleSaveSecret(p.id, sk)}
                                className="rounded-lg border border-[#C6A052]/25 px-3 py-1.5 font-medium text-[#F4F0E7] hover:border-[#C6A052] hover:text-[#E4C783]"
                              >
                                {secretDraft[sk]?.trim() ? 'Save Secret' : isSaved ? 'Clear' : 'Save'}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {p.actions && p.actions.length > 0 && (
                      <div className="space-y-2">
                        <div className="font-semibold text-[#F4F0E7]">Executable Plugin Actions</div>
                        <div className="flex flex-wrap gap-2">
                          {p.actions.map((act) => (
                            <button
                              key={act.id}
                              type="button"
                              disabled={!p.installed || !p.enabled || busyKey === `${p.id}:exec:${act.id}`}
                              onClick={() => handleExecuteAction(p.id, act.id)}
                              title={act.description}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-[#C6A052] px-3 py-1.5 font-semibold text-[#080909] hover:bg-[#E4C783] disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              <Play className="h-3 w-3" />
                              <span>{busyKey === `${p.id}:exec:${act.id}` ? 'Running...' : act.label}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {actionOutput && actionOutput.pluginId === p.id && (
                      <pre className="max-h-48 overflow-auto rounded-lg border border-[#C6A052]/20 bg-[#080909] p-3 font-mono text-[11px] text-[#E4C783]">
                        {JSON.stringify(actionOutput.data, null, 2)}
                      </pre>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Plugin Execution & Audit Feed */}
      <div className="overflow-hidden rounded-xl border border-[#C6A052]/20 bg-[#101112]">
        <div className="flex items-center justify-between border-b border-[#C6A052]/15 px-5 py-3">
          <h2 className="font-display text-sm font-semibold text-[#F4F0E7]">Plugin Execution Logs</h2>
          <button
            type="button"
            onClick={loadLogs}
            className="inline-flex items-center gap-1 text-xs text-[#A6A39B] hover:text-[#E4C783]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Refresh</span>
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#C6A052]/15 bg-[#080909] text-[#A6A39B]">
              <tr>
                <th className="px-4 py-2.5">Plugin</th>
                <th className="px-4 py-2.5">Action</th>
                <th className="px-4 py-2.5">Actor</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5">Detail</th>
                <th className="px-4 py-2.5">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#C6A052]/10">
              {logs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-[#A6A39B]">
                    No plugin events logged yet. Run a connection test or execute a plugin action.
                  </td>
                </tr>
              ) : (
                logs.slice(0, 20).map((log) => (
                  <tr key={log.id} className="hover:bg-[#171819]">
                    <td className="px-4 py-2.5 font-mono text-[#F4F0E7]">{log.pluginId}</td>
                    <td className="px-4 py-2.5 font-mono text-[#A6A39B]">{log.action}</td>
                    <td className="px-4 py-2.5 text-[#A6A39B]">{log.actor}</td>
                    <td
                      className={`px-4 py-2.5 font-mono font-semibold ${
                        log.status === 'ok'
                          ? 'text-[#34D399]'
                          : log.status === 'blocked'
                          ? 'text-[#E4C783]'
                          : 'text-[#E8A3A3]'
                      }`}
                    >
                      {log.status}
                    </td>
                    <td className="px-4 py-2.5 text-[#F4F0E7]">{log.detail}</td>
                    <td className="px-4 py-2.5 font-mono text-[#A6A39B] tabular-nums">
                      {new Date(log.createdAt).toLocaleTimeString()}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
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
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#C6A052]/15 pb-5">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#C6A052]">
            On-Device Inference
          </p>
          <h1 className="mt-1 font-display text-2xl font-semibold text-[#F4F0E7]">
            Offline &amp; Local AI Mode
          </h1>
          <p className="mt-1 text-sm text-[#A6A39B]">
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
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
            settings.offlineMode
              ? 'bg-[#C6A052] text-[#080909]'
              : 'border border-[#C6A052]/30 bg-[#101112] text-[#E4C783] hover:border-[#C6A052]'
          }`}
        >
          <WifiOff className="h-4 w-4" />
          <span>{settings.offlineMode ? 'Offline Mode Active' : 'Go Offline (Ollama)'}</span>
        </button>
      </div>

      <div className="rounded-xl border border-[#C6A052]/20 bg-[#101112] p-5">
        <div className="flex items-center gap-2 text-sm font-semibold text-[#F4F0E7]">
          <Cpu className="h-4 w-4 text-[#C6A052]" />
          <span>Hardware Readiness Check</span>
        </div>
        <div className="mt-3 grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
          <div>
            <span className="text-[#A6A39B]">Logical CPU Cores:</span>{' '}
            <span className="font-mono text-[#F4F0E7] tabular-nums">{telemetry?.cpuCores ?? navigator.hardwareConcurrency}</span>
          </div>
          <div>
            <span className="text-[#A6A39B]">System RAM:</span>{' '}
            <span className="font-mono text-[#F4F0E7] tabular-nums">{telemetry?.totalRamGb ?? '8+'} GB</span>
          </div>
          <div>
            <span className="text-[#A6A39B]">Recommended Tier:</span>{' '}
            <span className="font-mono text-[#E4C783]">Qwen 3.5 (2B) / Llama 3.2</span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {localModels.map((m) => (
          <div
            key={m.name}
            className="flex items-center justify-between rounded-xl border border-[#C6A052]/20 bg-[#101112] p-4"
          >
            <div>
              <div className="font-display text-base font-semibold text-[#F4F0E7]">
                {m.name}
              </div>
              <div className="mt-1 text-xs text-[#A6A39B]">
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
              className="rounded-lg border border-[#C6A052]/30 bg-[#080909] px-3 py-1.5 text-xs font-medium text-[#E4C783] hover:border-[#C6A052] hover:bg-[#C6A052]/10"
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
  emailVerified?: boolean;
}

interface SettingsViewProps {
  settings: AppSettings;
  geminiConfigured: boolean;
  firebaseUser: FirebaseAccountProps | null;
  onSignInGoogle: () => Promise<void>;
  onSwitchGoogle: () => Promise<void>;
  onReauthGoogle: () => Promise<void>;
  onResendVerification?: () => Promise<void>;
  onSendPasswordReset?: (email: string) => Promise<void>;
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
  onResendVerification,
  onSendPasswordReset,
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
      <div className="border-b border-[#C6A052]/15 pb-5">
        <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#C6A052]">
          Preferences &amp; Identity
        </p>
        <h1 className="mt-1 font-display text-2xl font-semibold text-[#F4F0E7]">
          Settings &amp; Provider Configuration
        </h1>
        <p className="mt-1 text-sm text-[#A6A39B]">
          Manage your Google account sync, appearance, AI providers, local Ollama endpoints, voice preferences, and privacy controls.
        </p>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-[#C6A052]/15 pb-3">
        {(
          [
            { id: 'general', label: 'General' },
            { id: 'account', label: 'Account & Sync' },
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
                ? 'bg-[#C6A052] text-[#080909]'
                : 'text-[#A6A39B] hover:bg-[#171819] hover:text-[#F4F0E7]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="rounded-xl border border-[#C6A052]/20 bg-[#101112] p-6">
        {tab === 'general' && (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <div>
              <label htmlFor="set-name" className="block text-xs font-medium text-[#A6A39B]">
                Your Name
              </label>
              <input
                id="set-name"
                type="text"
                value={settings.userName}
                onChange={(e) => onUpdateSettings({ userName: e.target.value })}
                className="mt-1.5 w-full rounded-lg border border-[#C6A052]/20 bg-[#080909] px-3 py-2 text-sm text-[#F4F0E7] focus:border-[#C6A052] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="set-lang" className="block text-xs font-medium text-[#A6A39B]">
                Preferred Language
              </label>
              <select
                id="set-lang"
                value={settings.language}
                onChange={(e) => onUpdateSettings({ language: e.target.value })}
                className="mt-1.5 w-full rounded-lg border border-[#C6A052]/20 bg-[#080909] px-3 py-2 text-sm text-[#F4F0E7] focus:border-[#C6A052] focus:outline-none"
              >
                <option>English (US)</option>
                <option>Hinglish</option>
                <option>Hindi</option>
                <option>Spanish</option>
              </select>
            </div>
            <label className="flex items-center gap-2.5 text-sm text-[#F4F0E7]">
              <input
                type="checkbox"
                checked={settings.startupOnBoot}
                onChange={(e) => onUpdateSettings({ startupOnBoot: e.target.checked })}
                className="accent-[#C6A052]"
              />
              <span>Launch on Windows Startup (Desktop App)</span>
            </label>
            <label className="flex items-center gap-2.5 text-sm text-[#F4F0E7]">
              <input
                type="checkbox"
                checked={settings.notifications}
                onChange={(e) => onUpdateSettings({ notifications: e.target.checked })}
                className="accent-[#C6A052]"
              />
              <span>Enable Task &amp; Reminder Notifications</span>
            </label>
          </div>
        )}

        {tab === 'account' && (
          <div className="space-y-4">
            <div className="rounded-lg border border-[#C6A052]/20 bg-[#080909] p-4">
              <div className="text-xs text-[#A6A39B]">Firebase Authentication &amp; Ecosystem Sync</div>
              <div className="mt-1 text-sm font-semibold text-[#F4F0E7]">
                {firebaseUser
                  ? `Signed in as ${firebaseUser.displayName || 'IRNIX User'} (${firebaseUser.email || firebaseUser.uid})`
                  : 'Not signed in — authentication required'}
              </div>
              {firebaseUser && (
                <div className="mt-1 font-mono text-[11px] text-[#A6A39B]">
                  UID: {firebaseUser.uid} · Email verification:{' '}
                  <span className={firebaseUser.emailVerified ? 'text-[#34D399]' : 'text-[#E4C783]'}>
                    {firebaseUser.emailVerified ? 'VERIFIED' : 'PENDING'}
                  </span>
                </div>
              )}
              <p className="mt-1.5 text-xs text-[#A6A39B]">
                Your Firebase session synchronizes IRNIX CAPITAL, IRNIX RIVALRI Android Device Connector, and synced custom agents cleanly.
              </p>
            </div>

            {authStatus && (
              <div className="rounded-lg border border-[#C6A052]/30 bg-[#C6A052]/10 px-4 py-2 text-xs text-[#E4C783]">
                {authStatus}
              </div>
            )}

            <div className="flex flex-wrap gap-3">
              {!firebaseUser ? (
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={() => runAuthAction(onSignInGoogle, 'Signed in with Google account.')}
                  className="rounded-lg bg-[#C6A052] px-4 py-2 text-xs font-semibold text-[#080909] hover:bg-[#E4C783] disabled:opacity-60"
                >
                  Sign in with Google
                </button>
              ) : (
                <>
                  {!firebaseUser.emailVerified && onResendVerification && (
                    <button
                      type="button"
                      disabled={authBusy}
                      onClick={() =>
                        runAuthAction(onResendVerification, 'Verification email dispatched. Check your inbox.')
                      }
                      className="rounded-lg border border-[#C6A052]/35 bg-[#C6A052]/12 px-4 py-2 text-xs font-semibold text-[#E4C783] hover:bg-[#C6A052]/20 disabled:opacity-60"
                    >
                      Send Verification Email
                    </button>
                  )}
                  {firebaseUser.email && onSendPasswordReset && (
                    <button
                      type="button"
                      disabled={authBusy}
                      onClick={() =>
                        runAuthAction(
                          () => onSendPasswordReset(firebaseUser.email!),
                          `Password reset email sent to ${firebaseUser.email}.`
                        )
                      }
                      className="rounded-lg border border-[#C6A052]/25 px-4 py-2 text-xs font-medium text-[#E4C783] hover:bg-[#C6A052]/10 disabled:opacity-60"
                    >
                      Send Password Reset
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={() => runAuthAction(onSwitchGoogle, 'Switched Google account.')}
                    className="rounded-lg bg-[#C6A052] px-4 py-2 text-xs font-semibold text-[#080909] hover:bg-[#E4C783] disabled:opacity-60"
                  >
                    Switch Google Account
                  </button>
                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={() => runAuthAction(onReauthGoogle, 'Reauthentication completed.')}
                    className="rounded-lg border border-[#C6A052]/25 px-4 py-2 text-xs font-medium text-[#E4C783] hover:bg-[#C6A052]/10 disabled:opacity-60"
                  >
                    Reauthenticate
                  </button>
                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={() => runAuthAction(onSignOutGoogle, 'Signed out.')}
                    className="rounded-lg border border-[#C6A052]/20 px-4 py-2 text-xs font-medium text-[#A6A39B] hover:border-[#C6A052] hover:text-[#F4F0E7] disabled:opacity-60"
                  >
                    Sign Out
                  </button>
                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={() =>
                      runAuthAction(onDeleteGoogleAccount, 'Deleted Firebase account & profile.')
                    }
                    className="rounded-lg border border-[#C95B5B]/40 bg-[#C95B5B]/10 px-4 py-2 text-xs font-semibold text-[#E8A3A3] hover:bg-[#C95B5B]/20 disabled:opacity-60"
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
              <span className="block text-xs font-medium text-[#A6A39B]">Theme Mode</span>
              <div className="mt-2 flex flex-wrap gap-2">
                {(['dark', 'light', 'system'] as const).map((th) => (
                  <button
                    key={th}
                    type="button"
                    onClick={() => onUpdateSettings({ theme: th })}
                    className={`rounded-lg border px-4 py-2 text-xs font-semibold capitalize ${
                      settings.theme === th
                        ? 'border-[#C6A052] bg-[#C6A052] text-[#080909]'
                        : 'border-[#C6A052]/20 bg-[#080909] text-[#A6A39B] hover:text-[#F4F0E7]'
                    }`}
                  >
                    {th}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label htmlFor="set-accent" className="block text-xs font-medium text-[#A6A39B]">
                Accent Color
              </label>
              <div className="mt-2 flex items-center gap-3">
                {['#C6A052', '#E4C783', '#8F7545', '#34D399'].map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Select accent color ${c}`}
                    onClick={() => onUpdateSettings({ accentColor: c })}
                    style={{ backgroundColor: c }}
                    className={`h-7 w-7 rounded-md border-2 ${
                      settings.accentColor === c ? 'scale-110 border-[#F4F0E7]' : 'border-transparent'
                    }`}
                  />
                ))}
              </div>
            </div>
            <label className="flex items-center gap-2.5 text-sm text-[#F4F0E7]">
              <input
                type="checkbox"
                checked={settings.reduceMotion}
                onChange={(e) => onUpdateSettings({ reduceMotion: e.target.checked })}
                className="accent-[#C6A052]"
              />
              <span>Reduce Animations &amp; Particle Motion</span>
            </label>
          </div>
        )}

        {tab === 'providers' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#C6A052]/20 bg-[#080909] p-4">
              <div className="flex items-center gap-2.5 text-xs text-[#F4F0E7]">
                {geminiConfigured ? (
                  <ShieldCheck className="h-4 w-4 text-[#34D399]" />
                ) : (
                  <ShieldAlert className="h-4 w-4 text-[#E4C783]" />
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
                className="rounded-lg bg-[#C6A052] px-3.5 py-1.5 text-xs font-semibold text-[#080909] hover:bg-[#E4C783]"
              >
                {testing ? 'Testing...' : 'Test Connection'}
              </button>
            </div>

            {testResult && (
              <div
                className={`rounded-lg border px-4 py-2.5 text-xs ${
                  testResult.ok
                    ? 'border-[#34D399]/35 bg-[#34D399]/10 text-[#34D399]'
                    : 'border-[#C95B5B]/40 bg-[#C95B5B]/10 text-[#E8A3A3]'
                }`}
              >
                {testResult.message}
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label htmlFor="set-provider" className="block text-xs font-medium text-[#A6A39B]">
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
                  className="mt-1.5 w-full rounded-lg border border-[#C6A052]/20 bg-[#080909] px-3 py-2 text-sm text-[#F4F0E7] focus:border-[#C6A052] focus:outline-none"
                >
                  <option value="gemini">Google Gemini (Server Managed)</option>
                  <option value="ollama">Ollama Local (Free / Offline)</option>
                  <option value="custom">Custom OpenAI-Compatible Endpoint</option>
                </select>
              </div>
              <div>
                <label htmlFor="set-model" className="block text-xs font-medium text-[#A6A39B]">
                  Default Model
                </label>
                <select
                  id="set-model"
                  value={settings.model}
                  onChange={(e) => onUpdateSettings({ model: e.target.value })}
                  className="mt-1.5 w-full rounded-lg border border-[#C6A052]/20 bg-[#080909] px-3 py-2 text-sm text-[#F4F0E7] focus:border-[#C6A052] focus:outline-none"
                >
                  <option value="gemini-4-hydrogen">Gemini 4 Hydrogen (Fast &amp; Capable)</option>
                  <option value="gemini-3.5-flash-lite">Gemini 3.5 Flash Lite</option>
                  <option value="llama3.2">Ollama: llama3.2</option>
                  <option value="qwen2.5-coder">Ollama: qwen2.5-coder</option>
                </select>
              </div>
              <div>
                <label htmlFor="set-ollama" className="block text-xs font-medium text-[#A6A39B]">
                  Ollama Local URL
                </label>
                <input
                  id="set-ollama"
                  type="url"
                  value={settings.ollamaUrl}
                  onChange={(e) => onUpdateSettings({ ollamaUrl: e.target.value })}
                  className="mt-1.5 w-full rounded-lg border border-[#C6A052]/20 bg-[#080909] px-3 py-2 font-mono text-xs text-[#F4F0E7] focus:border-[#C6A052] focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="set-thinking" className="block text-xs font-medium text-[#A6A39B]">
                  Reasoning Depth
                </label>
                <select
                  id="set-thinking"
                  value={settings.thinkingLevel}
                  onChange={(e) =>
                    onUpdateSettings({ thinkingLevel: e.target.value as AppSettings['thinkingLevel'] })
                  }
                  className="mt-1.5 w-full rounded-lg border border-[#C6A052]/20 bg-[#080909] px-3 py-2 text-sm text-[#F4F0E7] focus:border-[#C6A052] focus:outline-none"
                >
                  <option value="LOW">Low (Fastest)</option>
                  <option value="MEDIUM">Medium (Balanced)</option>
                  <option value="HIGH">High (Deep Analysis)</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="set-inst" className="block text-xs font-medium text-[#A6A39B]">
                Custom System Instructions
              </label>
              <textarea
                id="set-inst"
                rows={3}
                value={settings.customInstruction}
                onChange={(e) => onUpdateSettings({ customInstruction: e.target.value })}
                className="mt-1.5 w-full rounded-lg border border-[#C6A052]/20 bg-[#080909] p-3 text-sm text-[#F4F0E7] focus:border-[#C6A052] focus:outline-none"
              />
            </div>
          </div>
        )}

        {tab === 'voice' && (
          <div className="space-y-4">
            <div>
              <label htmlFor="set-speed" className="block text-xs font-medium text-[#A6A39B]">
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
                className="mt-2 w-full max-w-sm accent-[#C6A052]"
              />
            </div>
            <label className="flex items-center gap-2.5 text-sm text-[#F4F0E7]">
              <input
                type="checkbox"
                checked={settings.wakeWordEnabled}
                onChange={(e) => onUpdateSettings({ wakeWordEnabled: e.target.checked })}
                className="accent-[#C6A052]"
              />
              <span>Enable &quot;Hey IRNIX&quot; Wake-Word Detection during Listening</span>
            </label>
            <label className="flex items-center gap-2.5 text-sm text-[#F4F0E7]">
              <input
                type="checkbox"
                checked={settings.continuousVoice}
                onChange={(e) => onUpdateSettings({ continuousVoice: e.target.checked })}
                className="accent-[#C6A052]"
              />
              <span>Continuous Voice Conversation Mode</span>
            </label>
          </div>
        )}

        {tab === 'privacy' && (
          <div className="space-y-4">
            <p className="text-sm text-[#A6A39B]">
              All conversations, routines, and memories are stored in local SQLite (<code className="font-mono text-[#E4C783]">data/irnix_shut.db</code>).
            </p>
            <button
              type="button"
              onClick={onClearHistory}
              className="inline-flex items-center gap-2 rounded-lg border border-[#C95B5B]/40 bg-[#C95B5B]/10 px-4 py-2 text-xs font-semibold text-[#E8A3A3] hover:bg-[#C95B5B]/20"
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
                <span className="text-[#A6A39B]">Application Version:</span>{' '}
                <span className="font-mono text-[#F4F0E7]">IRNIX SHUT AI 2.0.0</span>
              </div>
              <div>
                <span className="text-[#A6A39B]">Database Engine:</span>{' '}
                <span className="font-mono text-[#F4F0E7]">SQLite (WAL Mode)</span>
              </div>
            </div>
            <button
              type="button"
              onClick={onResetSettings}
              className="inline-flex items-center gap-2 rounded-lg border border-[#C6A052]/25 bg-[#080909] px-4 py-2 text-xs font-medium text-[#F4F0E7] hover:border-[#C6A052] hover:text-[#E4C783]"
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
