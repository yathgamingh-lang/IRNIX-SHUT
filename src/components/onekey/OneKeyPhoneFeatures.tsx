import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BatteryCharging,
  CheckCircle2,
  ExternalLink,
  LockKeyhole,
  RefreshCw,
  ShieldAlert,
  Smartphone,
  ToggleLeft,
  ToggleRight,
  Wifi,
  WifiOff,
  Zap,
} from 'lucide-react';
import { apiFetch } from '../../core/apiClient';
import { auth } from '../../core/firebaseClient';
import {
  ONEKEY_18_CAPABILITIES,
  probeCapabilityRuntime,
  runCapabilityAction,
  type CapabilityRuntimeInfo,
  type PhoneCapabilityDefinition,
} from '../../core/onekeyCapabilities';

export interface OneKeyPhoneDevice {
  deviceId: string;
  deviceName: string;
  modelName: string;
  osVersion: string;
  status: string;
  online: boolean;
  liveWsConnected: boolean;
  batteryLevel: number | null;
  isCharging: boolean;
  connectionQuality: string;
  permissions: {
    mediaProjection?: boolean;
    accessibilityService?: boolean;
    callScreeningRole?: boolean;
    notifications?: boolean;
  };
}

export const PHONE_FEATURES = [
  { title: 'Battery & charging', detail: 'Read battery level and charging state.', command: 'Check battery', kind: 'command', requiresLiveWs: false },
  { title: 'Connection health', detail: 'Check network link and connection quality.', command: 'Check connection', kind: 'command', requiresLiveWs: false },
  { title: 'Live screen view', detail: 'Request an Android screen-share session.', command: 'Show phone screen', kind: 'command', permission: 'mediaProjection', requiresLiveWs: true },
  { title: 'Stop screen sharing', detail: 'Stop an active screen-share session.', command: 'Stop screen sharing', kind: 'command', requiresLiveWs: true },
  { title: 'Open Camera', detail: 'Launch or test Camera access.', command: 'Open Camera', kind: 'command', permission: 'accessibilityService', requiresLiveWs: true },
  { title: 'Open Settings', detail: 'Launch Android Settings.', command: 'Open Settings', kind: 'command', permission: 'accessibilityService', requiresLiveWs: true },
  { title: 'Open Photos', detail: 'Launch the phone photo gallery.', command: 'Open Photos', kind: 'command', permission: 'accessibilityService', requiresLiveWs: true },
  { title: 'Home navigation', detail: 'Return to the Android home screen.', command: 'Go Home', kind: 'command', permission: 'accessibilityService', requiresLiveWs: true },
  { title: 'Back navigation', detail: 'Trigger Android Back navigation.', command: 'Go Back', kind: 'command', permission: 'accessibilityService', requiresLiveWs: true },
  { title: 'Recent apps', detail: 'Open the Android recent-apps overview.', command: 'Open Recents', kind: 'command', permission: 'accessibilityService', requiresLiveWs: true },
  { title: 'Scroll up', detail: 'Perform a remote upward scroll gesture.', command: 'Scroll Up', kind: 'command', permission: 'accessibilityService', requiresLiveWs: true },
  { title: 'Scroll down', detail: 'Perform a remote downward scroll gesture.', command: 'Scroll Down', kind: 'command', permission: 'accessibilityService', requiresLiveWs: true },
  { title: 'Scroll left', detail: 'Perform a remote left scroll gesture.', command: 'Scroll Left', kind: 'command', permission: 'accessibilityService', requiresLiveWs: true },
  { title: 'Scroll right', detail: 'Perform a remote right scroll gesture.', command: 'Scroll Right', kind: 'command', permission: 'accessibilityService', requiresLiveWs: true },
  { title: 'Text input', detail: 'Type text into the currently focused Android field.', command: '', kind: 'text', permission: 'accessibilityService', requiresLiveWs: true },
  { title: 'Smart Call Blocking', detail: 'Create a phone-number rejection rule.', command: '', kind: 'phone', permission: 'callScreeningRole', requiresLiveWs: false },
  { title: 'Permission status', detail: 'Review Android & Web capabilities granted.', kind: 'permissions', requiresLiveWs: false },
  { title: 'Device information', detail: 'View device model, OS version and link state.', kind: 'device', requiresLiveWs: false },
] as const;

type Feature = (typeof PHONE_FEATURES)[number];

export function resolveRivalriConnectionState(device: OneKeyPhoneDevice | null): {
  status: 'not_paired' | 'offline' | 'permission_required' | 'connected';
  label: string;
  detail: string;
} {
  if (!device || device.status !== 'paired') {
    return {
      status: 'not_paired',
      label: 'Not Paired',
      detail: 'Browser & Web/PWA capabilities below work natively with zero APK. Optionally pair IRNIX RIVALRI for remote phone bridge actions.',
    };
  }
  if (!device.liveWsConnected && !device.online) {
    return {
      status: 'offline',
      label: 'Offline',
      detail: `${device.deviceName} is paired but currently offline.`,
    };
  }
  if (!device.liveWsConnected) {
    return {
      status: 'offline',
      label: 'Offline (No Live WebSocket)',
      detail: `${device.deviceName} has not established a live WebSocket link.`,
    };
  }
  const missingAnyPermission =
    !device.permissions.mediaProjection ||
    !device.permissions.accessibilityService ||
    !device.permissions.callScreeningRole;
  if (missingAnyPermission) {
    return {
      status: 'permission_required',
      label: 'Connected · Permission Required',
      detail: `${device.deviceName} is connected live via WebSocket, with some Android permissions disabled.`,
    };
  }
  return {
    status: 'connected',
    label: 'Connected',
    detail: `${device.deviceName} is paired, online via WebSocket, and ready.`,
  };
}

interface PersistedPermMap {
  [id: string]: { enabled: boolean; permissionState?: string };
}

export const OneKeyPhoneFeatures: React.FC<{ enabled: boolean }> = ({ enabled }) => {
  const [devices, setDevices] = useState<OneKeyPhoneDevice[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [loading, setLoading] = useState(false);
  const [busyFeature, setBusyFeature] = useState('');
  const [message, setMessage] = useState('');
  const [messageTone, setMessageTone] = useState<'neutral' | 'success' | 'error'>('neutral');
  const [textInput, setTextInput] = useState('');
  const [phoneInput, setPhoneInput] = useState('');

  // 18 Browser/PWA Capability States
  const [capRuntime, setCapRuntime] = useState<Record<string, CapabilityRuntimeInfo>>({});
  const [capOutputs, setCapOutputs] = useState<Record<string, { ok: boolean; text: string }>>({});
  const [savedPerms, setSavedPerms] = useState<PersistedPermMap>({});
  const [catFilter, setCatFilter] = useState<'All' | PhoneCapabilityDefinition['category']>('All');
  const [linkTarget, setLinkTarget] = useState('https://irnix-shut.onrender.com/?onekey=1');
  const [pendingConfirmLink, setPendingConfirmLink] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const selectedDevice = useMemo(
    () => devices.find((device) => device.deviceId === selectedId) || devices[0] || null,
    [devices, selectedId]
  );

  const connectionSummary = useMemo(() => resolveRivalriConnectionState(selectedDevice), [selectedDevice]);

  const probeAllCapabilities = useCallback(async () => {
    const entries = await Promise.all(
      ONEKEY_18_CAPABILITIES.map(async (cap) => [cap.id, await probeCapabilityRuntime(cap.id)] as const)
    );
    setCapRuntime(Object.fromEntries(entries));
  }, []);

  const loadPermissions = useCallback(async () => {
    const user = auth.currentUser;
    if (!user || !enabled) return;
    try {
      const token = await user.getIdToken();
      const resp = await apiFetch('/api/onekey/permissions', {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      if (resp.ok) {
        const data = (await resp.json().catch(() => ({}))) as { permissions?: PersistedPermMap };
        if (data.permissions) setSavedPerms(data.permissions);
      }
    } catch {
      // Non-fatal
    }
  }, [enabled]);

  const loadDevices = useCallback(async () => {
    const user = auth.currentUser;
    if (!user || !enabled) return;
    setLoading(true);
    try {
      const token = await user.getIdToken();
      const response = await apiFetch('/api/onekey/phone/devices', {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      const data = (await response.json().catch(() => ({}))) as {
        devices?: OneKeyPhoneDevice[];
        error?: string;
      };
      if (response.ok) {
        const nextDevices = Array.isArray(data.devices) ? data.devices : [];
        setDevices(nextDevices);
        setSelectedId((current) =>
          nextDevices.some((device) => device.deviceId === current) ? current : nextDevices[0]?.deviceId || ''
        );
      }
    } catch {
      // RIVALRI bridge optional
    } finally {
      setLoading(false);
    }
  }, [enabled]);

  useEffect(() => {
    if (enabled) {
      void probeAllCapabilities();
      void loadPermissions();
      void loadDevices();
    }
  }, [enabled, probeAllCapabilities, loadPermissions, loadDevices]);

  const toggleCapabilityEnabled = async (cap: PhoneCapabilityDefinition) => {
    const current = savedPerms[cap.id]?.enabled ?? true;
    const nextEnabled = !current;
    const runtime = capRuntime[cap.id];
    const nextMap: PersistedPermMap = {
      ...savedPerms,
      [cap.id]: { enabled: nextEnabled, permissionState: runtime?.permissionState },
    };
    setSavedPerms(nextMap);
    try {
      const user = auth.currentUser;
      if (!user) return;
      const token = await user.getIdToken();
      await apiFetch('/api/onekey/permissions', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          permissions: {
            [cap.id]: { enabled: nextEnabled, permissionState: runtime?.permissionState },
          },
        }),
      });
    } catch {
      // Keep local toggle updated
    }
  };

  const executeWebCapability = async (cap: PhoneCapabilityDefinition) => {
    if (cap.id === 'links_intents') {
      const valid = await runCapabilityAction('links_intents', { linkTarget });
      if (!valid.ok) {
        setCapOutputs((prev) => ({ ...prev, [cap.id]: { ok: false, text: valid.output } }));
        return;
      }
      setPendingConfirmLink(linkTarget);
      return;
    }

    setBusyFeature(cap.id);
    try {
      const result = await runCapabilityAction(cap.id, {
        fileInputEl: fileInputRef.current,
        onPickedFile: (name, size) => {
          setCapOutputs((prev) => ({
            ...prev,
            file_select: { ok: true, text: `Selected "${name}" (${(size / 1024).toFixed(1)} KB)` },
          }));
        },
      });
      setCapOutputs((prev) => ({ ...prev, [cap.id]: { ok: result.ok, text: result.output } }));
      const refreshed = await probeCapabilityRuntime(cap.id);
      setCapRuntime((prev) => ({ ...prev, [cap.id]: refreshed }));
    } catch (err) {
      setCapOutputs((prev) => ({
        ...prev,
        [cap.id]: { ok: false, text: err instanceof Error ? err.message : 'Capability execution failed.' },
      }));
    } finally {
      setBusyFeature('');
    }
  };

  const runCommand = async (feature: Feature, override?: string) => {
    if (!selectedDevice) {
      setMessageTone('error');
      setMessage('Pair an optional RIVALRI phone to run remote bridge commands.');
      return;
    }
    const commandText = override ?? ('command' in feature ? feature.command : '');
    if (!commandText.trim()) return;
    setBusyFeature(feature.title);
    setMessageTone('neutral');
    setMessage(`Sending ${feature.title} request to ${selectedDevice.deviceName}…`);
    try {
      const user = auth.currentUser;
      if (!user) throw new Error('Sign in to IRNIX first.');
      const token = await user.getIdToken();
      const response = await apiFetch(
        `/api/onekey/phone/devices/${encodeURIComponent(selectedDevice.deviceId)}/command`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ commandText }),
          cache: 'no-store',
        }
      );
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        command?: { status?: string; resultSummary?: string };
        device?: OneKeyPhoneDevice;
      };
      if (data.device) {
        setDevices((current) =>
          current.map((device) => (device.deviceId === data.device?.deviceId ? data.device! : device))
        );
      }
      if (!response.ok) {
        setMessageTone('error');
        setMessage(data.error || data.command?.resultSummary || 'Phone feature request failed.');
        return;
      }
      setMessageTone('success');
      setMessage(data.command?.resultSummary || `${feature.title} request completed.`);
      if (feature.kind === 'text') setTextInput('');
      if (feature.kind === 'phone') setPhoneInput('');
    } catch (error) {
      setMessageTone('error');
      setMessage(error instanceof Error ? error.message : 'Phone feature request failed.');
    } finally {
      setBusyFeature('');
    }
  };

  if (!enabled) {
    return (
      <section className="mx-auto mt-10 max-w-6xl">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="font-mono text-xs uppercase tracking-wider text-[#C6A052]">18 phone capabilities</p>
            <h2 className="mt-2 font-display text-2xl font-bold text-[#F4F0E7]">ONEKEY Phone Feature Center</h2>
            <p className="mt-2 text-sm text-[#A6A39B]">
              Redeem a valid ONEKEY promo code to unlock all 18 Web/PWA capabilities and authorized device controls.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 font-mono text-xs text-[#E4C783]">
            <LockKeyhole className="h-3.5 w-3.5" /> Locked
          </span>
        </div>
      </section>
    );
  }

  const visibleCaps =
    catFilter === 'All' ? ONEKEY_18_CAPABILITIES : ONEKEY_18_CAPABILITIES.filter((c) => c.category === catFilter);

  const getFeatureAvailability = (feature: Feature) => {
    if (!selectedDevice || selectedDevice.status !== 'paired') {
      return { badge: 'Not Paired', badgeClass: 'text-[#A6A39B]', actionDisabled: true };
    }
    const permKey = 'permission' in feature ? feature.permission : undefined;
    const missingPerm = Boolean(permKey && !selectedDevice.permissions[permKey]);
    if (feature.kind === 'phone') {
      return {
        badge: missingPerm ? 'Permission Required' : 'Ready',
        badgeClass: missingPerm ? 'text-[#E4C783]' : 'text-[#34D399]',
        actionDisabled: Boolean(busyFeature),
      };
    }
    if (missingPerm) {
      return { badge: 'Permission Required', badgeClass: 'text-[#E4C783]', actionDisabled: Boolean(busyFeature) };
    }
    if (feature.requiresLiveWs && !selectedDevice.liveWsConnected) {
      return { badge: 'Offline', badgeClass: 'text-[#E8A3A3]', actionDisabled: Boolean(busyFeature) };
    }
    return { badge: 'Ready', badgeClass: 'text-[#34D399]', actionDisabled: Boolean(busyFeature) };
  };

  return (
    <section className="mx-auto mt-6 max-w-6xl space-y-10">
      <input
        ref={fileInputRef}
        type="file"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) {
            setCapOutputs((prev) => ({
              ...prev,
              file_select: { ok: true, text: `Selected "${f.name}" (${(f.size / 1024).toFixed(1)} KB)` },
            }));
          }
        }}
      />

      {/* Part 1: 18 Web/PWA Phone Capabilities */}
      <div>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="font-mono text-xs uppercase tracking-wider text-[#C6A052]">
              18 Web &amp; PWA Phone Capabilities · Live Runtime Detection
            </p>
            <h2 className="mt-1 font-display text-2xl font-bold text-[#F4F0E7]">
              Mobile &amp; Browser Feature Suite
            </h2>
            <p className="mt-1 text-xs text-[#A6A39B]">
              Every card inspects actual browser APIs and permission states with zero APK required. Unsupported features display honest platform limitations.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void probeAllCapabilities()}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#C6A052]/30 bg-[#101112] px-4 py-2 text-xs font-medium text-[#F4F0E7] hover:border-[#C6A052] hover:text-[#E4C783]"
          >
            <RefreshCw className="h-3.5 w-3.5 text-[#C6A052]" />
            <span>Re-scan All 18 APIs</span>
          </button>
        </div>

        {/* Category Filter Tabs */}
        <div className="mt-4 flex flex-wrap gap-2">
          {(['All', 'Telemetry', 'Sensors & Media', 'Productivity', 'System & Links'] as const).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCatFilter(cat)}
              className={`min-h-[38px] rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                catFilter === cat
                  ? 'border-[#C6A052] bg-[#C6A052] text-[#080909]'
                  : 'border-[#C6A052]/20 bg-[#101112] text-[#A6A39B] hover:border-[#C6A052]/50 hover:text-[#F4F0E7]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {pendingConfirmLink && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#C6A052]/45 bg-[#171819] p-4 text-xs">
            <div>
              <p className="font-semibold text-[#E4C783]">Confirm External Link / Android Intent</p>
              <p className="mt-0.5 font-mono text-[#F4F0E7] break-all">{pendingConfirmLink}</p>
            </div>
            <div className="flex gap-2">
              <a
                href={pendingConfirmLink}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => {
                  setCapOutputs((prev) => ({
                    ...prev,
                    links_intents: { ok: true, text: `Opened ${pendingConfirmLink}` },
                  }));
                  setPendingConfirmLink(null);
                }}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#C6A052] px-3.5 py-2 font-semibold text-[#080909] hover:bg-[#E4C783]"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>Confirm &amp; Open</span>
              </a>
              <button
                type="button"
                onClick={() => setPendingConfirmLink(null)}
                className="min-h-[40px] rounded-lg border border-[#C6A052]/25 bg-[#080909] px-3 py-2 text-[#A6A39B] hover:text-[#F4F0E7]"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {visibleCaps.map((cap) => {
            const info = capRuntime[cap.id];
            const output = capOutputs[cap.id];
            const isFeatureEnabled = savedPerms[cap.id]?.enabled ?? true;
            const statusText = !info
              ? 'Checking…'
              : info.status === 'supported'
                ? 'Supported'
                : info.status === 'permission_required'
                  ? 'Permission Needed'
                  : 'Unsupported Here';
            const statusColor = !info
              ? 'text-[#A6A39B]'
              : info.status === 'supported'
                ? 'text-[#34D399]'
                : info.status === 'permission_required'
                  ? 'text-[#E4C783]'
                  : 'text-[#E8A3A3]';

            return (
              <article
                key={cap.id}
                className={`flex flex-col justify-between rounded-xl border p-4 ${
                  isFeatureEnabled ? 'border-[#C6A052]/25 bg-[#101112]' : 'border-[#C6A052]/10 bg-[#0B0C0D] opacity-75'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] font-semibold text-[#C6A052] tabular-nums">
                        {String(cap.number).padStart(2, '0')}
                      </span>
                      <h3 className="text-sm font-semibold text-[#F4F0E7]">{cap.title}</h3>
                    </div>
                    <button
                      type="button"
                      aria-label={`Toggle ${cap.title}`}
                      onClick={() => void toggleCapabilityEnabled(cap)}
                      className="text-[#C6A052] hover:text-[#E4C783]"
                      title={isFeatureEnabled ? 'Enabled (saved)' : 'Disabled (saved)'}
                    >
                      {isFeatureEnabled ? <ToggleRight className="h-5 w-5" /> : <ToggleLeft className="h-5 w-5 text-[#A6A39B]" />}
                    </button>
                  </div>

                  <div className="mt-1 flex items-center justify-between text-[10px]">
                    <span className="font-mono uppercase tracking-wider text-[#8F7545]">{cap.category}</span>
                    <span className={`font-mono font-semibold ${statusColor}`}>{statusText}</span>
                  </div>

                  <p className="mt-2 text-xs leading-relaxed text-[#A6A39B]">{cap.description}</p>

                  {info && (
                    <div className="mt-2.5 rounded-lg border border-[#C6A052]/12 bg-[#080909] px-2.5 py-2 text-[11px] text-[#F4F0E7]/90">
                      {info.summary}
                    </div>
                  )}

                  {cap.id === 'links_intents' && (
                    <input
                      type="text"
                      value={linkTarget}
                      onChange={(e) => setLinkTarget(e.target.value)}
                      placeholder="https://... or intent://..."
                      className="mt-2.5 w-full rounded-lg border border-[#C6A052]/20 bg-[#080909] px-2.5 py-1.5 font-mono text-[11px] text-[#F4F0E7] focus:border-[#C6A052] focus:outline-none"
                    />
                  )}

                  {output && (
                    <div
                      className={`mt-2 rounded-lg border px-2.5 py-1.5 font-mono text-[11px] ${
                        output.ok
                          ? 'border-[#34D399]/30 bg-[#34D399]/10 text-[#34D399]'
                          : 'border-[#C95B5B]/35 bg-[#C95B5B]/10 text-[#E8A3A3]'
                      }`}
                    >
                      {output.text}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  disabled={!isFeatureEnabled || busyFeature === cap.id || (info && !info.supported)}
                  onClick={() => void executeWebCapability(cap)}
                  className="mt-3 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-[#C6A052]/30 bg-[#080909] px-3 py-2 text-xs font-semibold text-[#E4C783] hover:border-[#C6A052] hover:bg-[#C6A052]/12 disabled:opacity-40"
                >
                  <Zap className="h-3.5 w-3.5" />
                  <span>{busyFeature === cap.id ? 'Running…' : cap.actionLabel}</span>
                </button>
              </article>
            );
          })}
        </div>
      </div>

      {/* Part 2: Optional Paired RIVALRI Android Live Bridge */}
      <div className="border-t border-[#C6A052]/15 pt-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="font-mono text-xs uppercase tracking-wider text-[#C6A052]">
              Optional RIVALRI Phone Bridge · Remote Android Relay
            </p>
            <h3 className="mt-1 font-display text-xl font-bold text-[#F4F0E7]">Paired RIVALRI Remote Actions</h3>
          </div>
          <button
            type="button"
            onClick={() => void loadDevices()}
            disabled={loading}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[#C6A052]/25 bg-[#101112] px-3.5 py-1.5 text-xs font-medium text-[#F4F0E7] hover:border-[#C6A052] hover:text-[#E4C783] disabled:opacity-40"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-[#C6A052] ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh RIVALRI Bridge</span>
          </button>
        </div>

        <div className="mt-4 rounded-xl border border-[#C6A052]/20 bg-[#101112] p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <Smartphone className="h-5 w-5 text-[#C6A052]" />
              <select
                aria-label="Paired RIVALRI Android device"
                value={selectedDevice?.deviceId || ''}
                onChange={(event) => setSelectedId(event.target.value)}
                className="min-w-[220px] rounded-lg border border-[#C6A052]/20 bg-[#080909] px-3 py-2 text-xs text-[#F4F0E7] focus:border-[#C6A052] focus:outline-none"
              >
                {devices.length ? (
                  devices.map((device) => (
                    <option key={device.deviceId} value={device.deviceId}>
                      {device.deviceName} · {device.liveWsConnected ? 'Live WS' : device.online ? 'Online' : 'Offline'}
                    </option>
                  ))
                ) : (
                  <option value="">No RIVALRI phone paired (Web/PWA mode active)</option>
                )}
              </select>
            </div>
            <span
              className={`inline-flex items-center gap-1.5 font-mono text-xs font-semibold ${
                connectionSummary.status === 'connected'
                  ? 'text-[#34D399]'
                  : connectionSummary.status === 'permission_required'
                    ? 'text-[#E4C783]'
                    : 'text-[#A6A39B]'
              }`}
            >
              {connectionSummary.status === 'connected' ? (
                <CheckCircle2 className="h-3.5 w-3.5" />
              ) : connectionSummary.status === 'permission_required' ? (
                <ShieldAlert className="h-3.5 w-3.5" />
              ) : (
                <WifiOff className="h-3.5 w-3.5" />
              )}
              <span>{connectionSummary.label}</span>
            </span>
          </div>
          <p className="mt-2 text-xs text-[#A6A39B]">{connectionSummary.detail}</p>
        </div>

        {selectedDevice && (
          <>
            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl border border-[#C6A052]/20 bg-[#101112] p-3">
                <BatteryCharging className="h-4 w-4 text-[#C6A052]" />
                <p className="mt-2 font-mono text-lg font-semibold text-[#F4F0E7] tabular-nums">
                  {selectedDevice.batteryLevel === null ? '—' : `${selectedDevice.batteryLevel}%`}
                </p>
                <p className="text-[10px] text-[#A6A39B]">Phone Battery</p>
              </div>
              <div className="rounded-xl border border-[#C6A052]/20 bg-[#101112] p-3">
                <Zap className="h-4 w-4 text-[#C6A052]" />
                <p className="mt-2 text-sm font-semibold text-[#F4F0E7]">
                  {selectedDevice.isCharging ? 'Charging' : 'On Battery'}
                </p>
                <p className="text-[10px] text-[#A6A39B]">Power state</p>
              </div>
              <div className="rounded-xl border border-[#C6A052]/20 bg-[#101112] p-3">
                <Wifi className="h-4 w-4 text-[#C6A052]" />
                <p className="mt-2 text-sm font-semibold text-[#F4F0E7]">{selectedDevice.connectionQuality}</p>
                <p className="text-[10px] text-[#A6A39B]">Relay Quality</p>
              </div>
              <div className="rounded-xl border border-[#C6A052]/20 bg-[#101112] p-3">
                <Activity className="h-4 w-4 text-[#C6A052]" />
                <p className="mt-2 text-sm font-semibold text-[#F4F0E7]">
                  {selectedDevice.liveWsConnected ? 'Live' : 'Offline'}
                </p>
                <p className="text-[10px] text-[#A6A39B]">WebSocket</p>
              </div>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {PHONE_FEATURES.map((feature) => {
                const availability = getFeatureAvailability(feature);
                return (
                  <article
                    key={feature.title}
                    className="flex flex-col justify-between rounded-xl border border-[#C6A052]/20 bg-[#101112] p-3.5"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <h4 className="text-xs font-semibold text-[#F4F0E7]">{feature.title}</h4>
                        <span className={`font-mono text-[10px] ${availability.badgeClass}`}>{availability.badge}</span>
                      </div>
                      <p className="mt-1 text-[11px] text-[#A6A39B]">{feature.detail}</p>
                    </div>
                    {feature.kind === 'text' ? (
                      <div className="mt-2.5 flex gap-1.5">
                        <input
                          value={textInput}
                          onChange={(e) => setTextInput(e.target.value)}
                          placeholder="Text to send"
                          className="min-w-0 flex-1 rounded border border-[#C6A052]/20 bg-[#080909] px-2.5 py-1.5 text-xs text-[#F4F0E7]"
                        />
                        <button
                          type="button"
                          disabled={!textInput.trim() || availability.actionDisabled}
                          onClick={() => void runCommand(feature, `Type ${textInput}`)}
                          className="rounded bg-[#C6A052] px-2.5 py-1.5 text-xs font-semibold text-[#080909] disabled:opacity-40"
                        >
                          Send
                        </button>
                      </div>
                    ) : feature.kind === 'phone' ? (
                      <div className="mt-2.5 flex gap-1.5">
                        <input
                          value={phoneInput}
                          onChange={(e) => setPhoneInput(e.target.value)}
                          placeholder="+1 555 0100"
                          className="min-w-0 flex-1 rounded border border-[#C6A052]/20 bg-[#080909] px-2.5 py-1.5 text-xs text-[#F4F0E7]"
                        />
                        <button
                          type="button"
                          disabled={!phoneInput.trim() || availability.actionDisabled}
                          onClick={() => void runCommand(feature, `Reject calls from ${phoneInput}`)}
                          className="rounded bg-[#C6A052] px-2.5 py-1.5 text-xs font-semibold text-[#080909] disabled:opacity-40"
                        >
                          Save
                        </button>
                      </div>
                    ) : feature.kind === 'command' ? (
                      <button
                        type="button"
                        disabled={availability.actionDisabled}
                        onClick={() => void runCommand(feature)}
                        className="mt-2.5 inline-flex items-center gap-1.5 rounded border border-[#C6A052]/25 bg-[#080909] px-3 py-1.5 text-xs font-medium text-[#E4C783] hover:border-[#C6A052] disabled:opacity-40"
                      >
                        <Zap className="h-3 w-3" />
                        <span>{busyFeature === feature.title ? 'Sending…' : 'Run Remote'}</span>
                      </button>
                    ) : null}
                  </article>
                );
              })}
            </div>
          </>
        )}

        {message && (
          <div
            role="status"
            className={`mt-4 flex items-start gap-2 rounded-xl border p-3.5 text-xs ${
              messageTone === 'error'
                ? 'border-[#C95B5B]/40 bg-[#C95B5B]/10 text-[#E8A3A3]'
                : messageTone === 'success'
                  ? 'border-[#34D399]/30 bg-[#34D399]/10 text-[#34D399]'
                  : 'border-[#C6A052]/20 bg-[#101112] text-[#A6A39B]'
            }`}
          >
            {messageTone === 'error' && <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />}
            <span>{message}</span>
          </div>
        )}
      </div>
    </section>
  );
};
