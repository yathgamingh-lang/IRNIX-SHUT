import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BatteryCharging,
  CheckCircle2,
  Edit3,
  Laptop,
  Maximize2,
  Minimize2,
  MonitorSmartphone,
  PhoneOff,
  Power,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Terminal,
  Trash2,
  Tv,
  Unlink,
  Wifi,
} from 'lucide-react';
import type {
  CallAutomationRule,
  ConnectorCommandRecord,
  ConnectorDevice,
} from '../../core/types';

interface DeviceConnectorViewProps {
  firebaseUser: { uid: string; email: string | null; displayName: string | null } | null;
  getFirebaseIdToken: () => Promise<string | null>;
  onOpenCallControl: () => void;
}

interface ScreenFrameState {
  dataUrl: string;
  width: number;
  height: number;
  fps: number;
  quality: string;
  timestamp: string;
}

export const DeviceConnectorView: React.FC<DeviceConnectorViewProps> = ({
  firebaseUser,
  getFirebaseIdToken,
  onOpenCallControl,
}) => {
  const [availableDevices, setAvailableDevices] = useState<ConnectorDevice[]>([]);
  const [pairedDevices, setPairedDevices] = useState<ConnectorDevice[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [loadingList, setLoadingList] = useState(false);
  const [banner, setBanner] = useState<{ kind: 'success' | 'error' | 'info'; text: string } | null>(null);

  // Pairing flow state (Windows -> Android XXXX-XXXX)
  const [pairingSession, setPairingSession] = useState<{
    sessionId: string;
    pairingCode: string;
    expiresAt: string;
    androidDevice: ConnectorDevice;
  } | null>(null);
  const [pairingBusy, setPairingBusy] = useState(false);

  // Rename state
  const [editingNameFor, setEditingNameFor] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  // Remote command & screen stream state
  const [commandInput, setCommandInput] = useState('');
  const [commandBusy, setCommandBusy] = useState(false);
  const [commandHistory, setCommandHistory] = useState<ConnectorCommandRecord[]>([]);
  const [streamQuality, setStreamQuality] = useState<'low' | 'medium' | 'high'>('medium');
  const [screenFrame, setScreenFrame] = useState<ScreenFrameState | null>(null);
  const [fullscreenOpen, setFullscreenOpen] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const selectedIdRef = useRef(selectedDeviceId);
  selectedIdRef.current = selectedDeviceId;

  const ownerUid = firebaseUser?.uid || 'local-studio-owner';

  const authHeaders = useCallback(async (): Promise<Record<string, string>> => {
    const headers: Record<string, string> = {
      'x-irnix-studio-uid': ownerUid,
      ...(firebaseUser?.email ? { 'x-irnix-studio-email': firebaseUser.email } : {}),
    };
    const tok = await getFirebaseIdToken();
    if (tok) headers.Authorization = `Bearer ${tok}`;
    return headers;
  }, [firebaseUser?.email, getFirebaseIdToken, ownerUid]);

  const loadPairedDevices = useCallback(async () => {
    try {
      const headers = await authHeaders();
      const resp = await fetch('/api/connector/devices/paired', { headers });
      if (!resp.ok) return;
      const data = (await resp.json()) as { devices?: ConnectorDevice[] };
      const list = data.devices || [];
      setPairedDevices(list);
      const androidFirst = list.find((d) => d.platform === 'android');
      if (!selectedIdRef.current && androidFirst) {
        setSelectedDeviceId(androidFirst.deviceId);
      }
    } catch {
      // ignore transient network errors
    }
  }, [authHeaders]);

  const handleListAvailableDevices = async () => {
    setLoadingList(true);
    setBanner(null);
    try {
      const headers = await authHeaders();
      const resp = await fetch('/api/connector/devices/available', { headers });
      const data = (await resp.json().catch(() => ({}))) as {
        devices?: ConnectorDevice[];
        error?: string;
      };
      if (!resp.ok) {
        setBanner({ kind: 'error', text: data.error || 'Unable to list available devices.' });
        return;
      }
      const list = data.devices || [];
      setAvailableDevices(list);
      if (list.length === 0) {
        setBanner({
          kind: 'info',
          text: 'No Android RIVALRI devices are currently registered under this account. Sign into IRNIX RIVALRI on Android with the same Google account.',
        });
      }
    } finally {
      setLoadingList(false);
    }
  };

  const loadCommandHistory = useCallback(
    async (deviceId: string) => {
      if (!deviceId) return;
      const headers = await authHeaders();
      const resp = await fetch(`/api/connector/devices/${encodeURIComponent(deviceId)}/commands`, { headers });
      if (resp.ok) {
        const data = (await resp.json()) as { commands?: ConnectorCommandRecord[] };
        setCommandHistory(data.commands || []);
      }
    },
    [authHeaders]
  );

  // Establish persistent WebSocket relay as Windows/Web CAPITAL client
  useEffect(() => {
    let closed = false;
    let reconnectTimer: number | null = null;

    const connectWs = async () => {
      try {
        const headers = await authHeaders();
        const winId = `win_${ownerUid.slice(0, 12)}`;
        await fetch('/api/connector/devices/register', {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            deviceId: winId,
            deviceName: 'IRNIX CAPITAL Workstation',
            platform: 'windows',
            modelName: 'Web & Desktop Command Center',
            osVersion: navigator.platform || 'Windows 11',
            appVersion: '2.0.0',
          }),
        });

        if (closed) return;
        const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const ws = new WebSocket(`${proto}//${window.location.host}/ws/device-connector`);
        wsRef.current = ws;

        ws.onopen = async () => {
          const idToken = await getFirebaseIdToken();
          ws.send(
            JSON.stringify({
              type: 'auth',
              deviceId: winId,
              firebaseIdToken: idToken || undefined,
              studioOwnerUid: ownerUid,
              subscribedAndroidId: selectedIdRef.current || null,
            })
          );
        };

        ws.onmessage = (ev) => {
          try {
            const msg = JSON.parse(String(ev.data)) as Record<string, unknown>;
            if (msg.type === 'auth_ok') {
              setWsConnected(true);
            } else if (msg.type === 'pairing_verified') {
              const dev = msg.device as ConnectorDevice | undefined;
              setBanner({ kind: 'success', text: 'DEVICE CONNECTED SUCCESSFULLY' });
              setPairingSession(null);
              if (dev) setSelectedDeviceId(dev.deviceId);
              loadPairedDevices();
              handleListAvailableDevices();
            } else if (msg.type === 'device_presence') {
              const dev = msg.device as ConnectorDevice | undefined;
              if (dev?.platform === 'android') {
                setPairedDevices((prev) => {
                  const exists = prev.some((d) => d.deviceId === dev.deviceId);
                  if (dev.status === 'paired' || dev.status === 'disconnected') {
                    return exists ? prev.map((d) => (d.deviceId === dev.deviceId ? dev : d)) : [dev, ...prev];
                  }
                  return prev;
                });
                setAvailableDevices((prev) =>
                  prev.map((d) => (d.deviceId === dev.deviceId ? dev : d))
                );
              }
            } else if (msg.type === 'screen_frame') {
              if (!selectedIdRef.current || msg.androidDeviceId === selectedIdRef.current) {
                const mime = String(msg.mimeType || 'image/jpeg');
                setScreenFrame({
                  dataUrl: `data:${mime};base64,${String(msg.frameBase64 || '')}`,
                  width: Number(msg.width || 0),
                  height: Number(msg.height || 0),
                  fps: Number(msg.fps || 0),
                  quality: String(msg.quality || 'medium'),
                  timestamp: String(msg.timestamp || new Date().toISOString()),
                });
              }
            } else if (msg.type === 'screen_stopped') {
              setScreenFrame(null);
              loadPairedDevices();
            } else if (msg.type === 'command_result') {
              if (selectedIdRef.current) {
                loadCommandHistory(selectedIdRef.current);
              }
            } else if (msg.type === 'device_revoked') {
              setScreenFrame(null);
              loadPairedDevices();
            }
          } catch {
            // ignore malformed ws message
          }
        };

        ws.onclose = () => {
          setWsConnected(false);
          if (!closed) {
            reconnectTimer = window.setTimeout(connectWs, 4000);
          }
        };
      } catch {
        setWsConnected(false);
      }
    };

    loadPairedDevices();
    connectWs();

    return () => {
      closed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      try {
        wsRef.current?.close();
      } catch {
        // ignore
      }
    };
  }, [authHeaders, getFirebaseIdToken, loadCommandHistory, loadPairedDevices, ownerUid]);

  useEffect(() => {
    if (selectedDeviceId) {
      loadCommandHistory(selectedDeviceId);
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'subscribe_android', androidDeviceId: selectedDeviceId }));
      }
    }
  }, [selectedDeviceId, loadCommandHistory]);

  const androidPairedDevices = useMemo(
    () => pairedDevices.filter((d) => d.platform === 'android'),
    [pairedDevices]
  );

  const activeAndroid = useMemo(
    () => androidPairedDevices.find((d) => d.deviceId === selectedDeviceId) || androidPairedDevices[0] || null,
    [androidPairedDevices, selectedDeviceId]
  );

  const handleInitiatePairing = async (androidDev: ConnectorDevice) => {
    setPairingBusy(true);
    setBanner(null);
    try {
      const headers = await authHeaders();
      const resp = await fetch('/api/connector/pairing/initiate', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          windowsDeviceId: `win_${ownerUid.slice(0, 12)}`,
          androidDeviceId: androidDev.deviceId,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setBanner({ kind: 'error', text: data.error || 'Could not generate pairing code.' });
        return;
      }
      setPairingSession(data);
    } finally {
      setPairingBusy(false);
    }
  };

  const handleRenameDevice = async (deviceId: string) => {
    if (!renameDraft.trim()) return;
    const headers = await authHeaders();
    const resp = await fetch(`/api/connector/devices/${encodeURIComponent(deviceId)}/rename`, {
      method: 'PATCH',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceName: renameDraft.trim() }),
    });
    if (resp.ok) {
      setEditingNameFor(null);
      setRenameDraft('');
      await loadPairedDevices();
    }
  };

  const handleLinkAction = async (deviceId: string, action: 'disconnect' | 'reconnect' | 'revoke') => {
    const headers = await authHeaders();
    const resp = await fetch(`/api/connector/devices/${encodeURIComponent(deviceId)}/${action}`, {
      method: 'POST',
      headers,
    });
    const data = (await resp.json().catch(() => ({}))) as { error?: string };
    if (!resp.ok) {
      setBanner({ kind: 'error', text: data.error || `Failed to ${action} device.` });
      return;
    }
    if (action === 'disconnect' || action === 'revoke') {
      setScreenFrame(null);
    }
    setBanner({
      kind: action === 'revoke' ? 'error' : 'info',
      text:
        action === 'disconnect'
          ? 'Device link disconnected. You can reconnect anytime without re-pairing.'
          : action === 'reconnect'
            ? 'Device reconnected cleanly.'
            : 'Device access permanently revoked. Re-pairing with XXXX-XXXX code required.',
    });
    await loadPairedDevices();
  };

  const handleScreenToggle = async (start: boolean) => {
    if (!activeAndroid) return;
    setBanner(null);
    const headers = await authHeaders();
    const endpoint = start ? 'start' : 'stop';
    const resp = await fetch(
      `/api/connector/devices/${encodeURIComponent(activeAndroid.deviceId)}/screen/${endpoint}`,
      {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          quality: streamQuality,
          maxFps: streamQuality === 'high' ? 15 : streamQuality === 'medium' ? 10 : 5,
        }),
      }
    );
    const data = (await resp.json().catch(() => ({}))) as { error?: string; message?: string };
    if (!resp.ok) {
      setBanner({ kind: 'error', text: data.error || 'Unable to change screen share state.' });
      return;
    }
    if (!start) setScreenFrame(null);
    setBanner({ kind: 'info', text: data.message || (start ? 'Screen share requested.' : 'Screen share stopped.') });
    await loadPairedDevices();
  };

  const sendMobileCommand = async (
    text: string,
    structured?: { actionType: string; params?: Record<string, string> }
  ) => {
    if (!activeAndroid) return;
    setCommandBusy(true);
    setBanner(null);
    try {
      const headers = await authHeaders();
      const resp = await fetch(
        `/api/connector/devices/${encodeURIComponent(activeAndroid.deviceId)}/command`,
        {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            commandText: text,
            sourceDeviceId: `win_${ownerUid.slice(0, 12)}`,
            ...(structured || {}),
          }),
        }
      );
      const data = (await resp.json().catch(() => ({}))) as {
        command?: ConnectorCommandRecord;
        rule?: CallAutomationRule;
        error?: string;
      };
      if (data.command) {
        setCommandHistory((prev) => [data.command!, ...prev]);
      }
      if (!resp.ok) {
        setBanner({ kind: 'error', text: data.error || data.command?.resultSummary || 'Command failed.' });
      } else if (data.command) {
        setBanner({
          kind: data.command.status === 'permission_required' ? 'error' : 'success',
          text: data.command.resultSummary,
        });
      }
      await loadPairedDevices();
    } finally {
      setCommandBusy(false);
    }
  };

  const handleCommandSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commandInput.trim()) return;
    const text = commandInput.trim();
    setCommandInput('');
    await sendMobileCommand(text);
  };

  return (
    <div className="space-y-6">
      {/* Header Zone */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/10 pb-5">
        <div>
          <p className="font-mono text-[11px] tracking-[0.16em] text-[#22ff88] uppercase">
            IRNIX DEVICE CONNECTOR · CAPITAL ↔ RIVALRI BRIDGE
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold text-white">
            Device Connector &amp; Mobile Command Center
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Pair IRNIX CAPITAL (Windows/Web) with IRNIX RIVALRI (Android) over real-time encrypted WebSockets with explicit system permissions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="rounded-lg border border-white/10 bg-[#0b0e12] px-3 py-2 font-mono text-xs text-zinc-300">
            Relay:{' '}
            <span className={wsConnected ? 'text-[#22ff88]' : 'text-rose-400'}>
              {wsConnected ? 'WS ONLINE' : 'RECONNECTING'}
            </span>
          </div>
          <button
            type="button"
            onClick={handleListAvailableDevices}
            disabled={loadingList}
            className="inline-flex items-center gap-2 rounded-lg bg-[#22ff88] px-4 py-2 text-xs font-bold tracking-wide text-zinc-950 transition-colors hover:bg-[#4ade80] disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingList ? 'animate-spin' : ''}`} />
            <span>LIST AVAILABLE DEVICES</span>
          </button>
        </div>
      </div>

      {banner && (
        <div
          className={`flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-xs ${
            banner.kind === 'success'
              ? 'border-[#22ff88]/35 bg-[#22ff88]/10 text-[#22ff88]'
              : banner.kind === 'error'
                ? 'border-rose-500/35 bg-rose-500/10 text-rose-300'
                : 'border-white/15 bg-[#10141a] text-zinc-200'
          }`}
        >
          <span>{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)} className="text-zinc-400 hover:text-white">
            Dismiss
          </button>
        </div>
      )}

      {/* Available Mobile Devices + Pairing Modal/Card */}
      {(availableDevices.length > 0 || pairingSession) && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="irnix-surface rounded-xl p-5 lg:col-span-7">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-white">
                Available Android RIVALRI Devices ({firebaseUser?.email || 'Local Studio Account'})
              </h2>
              <span className="font-mono text-[11px] text-zinc-400">
                {availableDevices.length} found
              </span>
            </div>
            <div className="mt-4 space-y-2.5">
              {availableDevices.map((dev) => (
                <div
                  key={dev.deviceId}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-white/10 bg-[#10141a] p-3.5"
                >
                  <div className="flex items-center gap-3">
                    <Smartphone className={`h-5 w-5 ${dev.online ? 'text-[#22ff88]' : 'text-zinc-500'}`} />
                    <div>
                      <div className="text-sm font-semibold text-white">{dev.deviceName}</div>
                      <div className="font-mono text-[11px] text-zinc-400">
                        {dev.modelName} · {dev.osVersion} · {dev.online ? 'Online' : 'Offline'} · Status:{' '}
                        <span className="uppercase">{dev.status}</span>
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={pairingBusy}
                    onClick={() => handleInitiatePairing(dev)}
                    className="rounded-lg border border-[#22ff88]/35 bg-[#22ff88]/10 px-3.5 py-1.5 text-xs font-semibold text-[#22ff88] hover:bg-[#22ff88]/20"
                  >
                    {dev.status === 'paired' ? 'Re-Pair Device' : 'Generate Code'}
                  </button>
                </div>
              ))}
            </div>
          </div>

          {pairingSession && (
            <div className="rounded-xl border border-[#22ff88]/35 bg-[#0b0e12] p-5 lg:col-span-5">
              <p className="font-mono text-[11px] tracking-[0.14em] text-[#22ff88] uppercase">
                ONE-TIME PAIRING CODE
              </p>
              <h3 className="mt-1 font-display text-lg font-bold text-white">
                Enter on {pairingSession.androidDevice.deviceName}
              </h3>
              <div className="my-4 rounded-lg border border-white/10 bg-[#050607] py-4 text-center font-mono text-3xl font-bold tracking-[0.2em] text-[#22ff88]">
                {pairingSession.pairingCode}
              </div>
              <p className="text-xs leading-relaxed text-zinc-400">
                Open <strong className="text-white">IRNIX RIVALRI</strong> on your phone &rarr; Device Connector &rarr; enter this code. Expires at{' '}
                <span className="font-mono text-zinc-200">
                  {new Date(pairingSession.expiresAt).toLocaleTimeString()}
                </span>
                . Windows connects automatically upon confirmation.
              </p>
            </div>
          )}
        </div>
      )}

      {/* Main Two-Column Connected Mobile Dashboard */}
      {!activeAndroid ? (
        <div className="irnix-surface rounded-xl p-10 text-center">
          <MonitorSmartphone className="mx-auto h-10 w-10 text-zinc-500" />
          <h2 className="mt-4 font-display text-lg font-semibold text-white">
            No Paired Android RIVALRI Device Yet
          </h2>
          <p className="mx-auto mt-2 max-w-lg text-sm text-zinc-400">
            Sign into both <strong className="text-white">IRNIX CAPITAL</strong> and <strong className="text-white">IRNIX RIVALRI</strong> (Android APK) using the same Google account, then click <strong className="text-[#22ff88]">LIST AVAILABLE DEVICES</strong> above to pair securely with a short-lived <code className="font-mono">XXXX-XXXX</code> code.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          {/* Left Column: Device Telemetry + Permissions + Controls + Paired List */}
          <div className="space-y-5 xl:col-span-5">
            {/* Active Device Summary Card */}
            <div className="irnix-surface rounded-xl p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  {editingNameFor === activeAndroid.deviceId ? (
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={renameDraft}
                        onChange={(e) => setRenameDraft(e.target.value)}
                        aria-label="New device name"
                        className="rounded border border-white/15 bg-[#050607] px-2.5 py-1 text-sm text-white"
                      />
                      <button
                        type="button"
                        onClick={() => handleRenameDevice(activeAndroid.deviceId)}
                        className="rounded bg-[#22ff88] px-2.5 py-1 text-xs font-semibold text-zinc-950"
                      >
                        Save
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <h2 className="font-display text-lg font-bold text-white">
                        {activeAndroid.deviceName}
                      </h2>
                      <button
                        type="button"
                        aria-label="Rename device"
                        onClick={() => {
                          setEditingNameFor(activeAndroid.deviceId);
                          setRenameDraft(activeAndroid.deviceName);
                        }}
                        className="text-zinc-500 hover:text-white"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                  <p className="mt-0.5 font-mono text-[11px] text-zinc-400">
                    {activeAndroid.modelName} · {activeAndroid.osVersion} · v{activeAndroid.appVersion}
                  </p>
                </div>

                <span
                  className={`rounded border px-2 py-0.5 font-mono text-[11px] font-semibold uppercase ${
                    activeAndroid.online && activeAndroid.status === 'paired'
                      ? 'border-[#22ff88]/35 bg-[#22ff88]/10 text-[#22ff88]'
                      : activeAndroid.status === 'revoked'
                        ? 'border-rose-500/40 bg-rose-500/10 text-rose-400'
                        : 'border-white/15 bg-[#10141a] text-zinc-400'
                  }`}
                >
                  {activeAndroid.status} · {activeAndroid.online ? 'ONLINE' : 'OFFLINE'}
                </span>
              </div>

              {/* Telemetry Grid (Tabular Numerals) */}
              <div className="mt-4 grid grid-cols-2 gap-3 border-t border-white/10 pt-4 text-xs sm:grid-cols-3">
                <div>
                  <div className="text-zinc-500">Battery</div>
                  <div className="mt-1 flex items-center gap-1 font-mono font-semibold text-white">
                    {activeAndroid.isCharging && <BatteryCharging className="h-3.5 w-3.5 text-[#22ff88]" />}
                    <span>
                      {activeAndroid.batteryLevel !== null ? `${activeAndroid.batteryLevel}%` : '--'}
                    </span>
                  </div>
                </div>
                <div>
                  <div className="text-zinc-500">Signal / Relay</div>
                  <div className="mt-1 flex items-center gap-1 font-mono text-zinc-200">
                    <Wifi className="h-3.5 w-3.5 text-[#22ff88]" />
                    <span className="capitalize">{activeAndroid.connectionQuality}</span>
                  </div>
                </div>
                <div>
                  <div className="text-zinc-500">Transport</div>
                  <div className="mt-1 font-mono text-[11px] text-zinc-300">
                    {activeAndroid.relayMode === 'same_lan_optimized' ? 'LAN + WS' : 'Cloud WS'}
                  </div>
                </div>
              </div>

              {/* Android Explicit Permission Status */}
              <div className="mt-4 space-y-2 border-t border-white/10 pt-4">
                <div className="text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
                  Active Android Permissions (User-Approved Only)
                </div>
                <div className="grid grid-cols-1 gap-2 text-xs">
                  {[
                    {
                      key: 'mediaProjection' as const,
                      label: 'Screen Sharing (MediaProjection)',
                      granted: activeAndroid.permissions.mediaProjection,
                    },
                    {
                      key: 'accessibilityService' as const,
                      label: 'Remote Control (AccessibilityService)',
                      granted: activeAndroid.permissions.accessibilityService,
                    },
                    {
                      key: 'callScreeningRole' as const,
                      label: 'Smart Call Control (ROLE_CALL_SCREENING)',
                      granted: activeAndroid.permissions.callScreeningRole,
                    },
                  ].map((perm) => (
                    <div
                      key={perm.key}
                      className="flex items-center justify-between rounded border border-white/10 bg-[#10141a] px-3 py-2"
                    >
                      <span className="text-zinc-300">{perm.label}</span>
                      <span
                        className={`inline-flex items-center gap-1 font-mono text-[11px] font-semibold ${
                          perm.granted ? 'text-[#22ff88]' : 'text-rose-400'
                        }`}
                      >
                        {perm.granted ? (
                          <>
                            <ShieldCheck className="h-3.5 w-3.5" /> ACTIVE
                          </>
                        ) : (
                          <>
                            <ShieldAlert className="h-3.5 w-3.5" /> DISABLED
                          </>
                        )}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Link Controls: Disconnect / Reconnect / Revoke / Call Control */}
              <div className="mt-4 flex flex-wrap gap-2 border-t border-white/10 pt-4 text-xs">
                {activeAndroid.status === 'paired' ? (
                  <button
                    type="button"
                    onClick={() => handleLinkAction(activeAndroid.deviceId, 'disconnect')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#10141a] px-3 py-1.5 font-medium text-zinc-200 hover:border-white/30"
                  >
                    <Unlink className="h-3.5 w-3.5" />
                    <span>Disconnect</span>
                  </button>
                ) : activeAndroid.status === 'disconnected' ? (
                  <button
                    type="button"
                    onClick={() => handleLinkAction(activeAndroid.deviceId, 'reconnect')}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#22ff88] px-3 py-1.5 font-semibold text-zinc-950 hover:bg-[#4ade80]"
                  >
                    <Power className="h-3.5 w-3.5" />
                    <span>Reconnect</span>
                  </button>
                ) : null}

                <button
                  type="button"
                  onClick={onOpenCallControl}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#22ff88]/30 bg-[#22ff88]/10 px-3 py-1.5 font-medium text-[#22ff88] hover:bg-[#22ff88]/20"
                >
                  <PhoneOff className="h-3.5 w-3.5" />
                  <span>Smart Call Control</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleLinkAction(activeAndroid.deviceId, 'revoke')}
                  className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-1.5 font-semibold text-rose-400 hover:bg-rose-500/20"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Revoke Access</span>
                </button>
              </div>
            </div>

            {/* Multiple Paired Devices Selector */}
            {androidPairedDevices.length > 1 && (
              <div className="irnix-surface rounded-xl p-4">
                <div className="text-xs font-semibold text-zinc-400 uppercase">
                  Paired Android Devices ({androidPairedDevices.length})
                </div>
                <div className="mt-2.5 space-y-2">
                  {androidPairedDevices.map((dev) => (
                    <button
                      key={dev.deviceId}
                      type="button"
                      onClick={() => setSelectedDeviceId(dev.deviceId)}
                      className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-xs ${
                        dev.deviceId === activeAndroid.deviceId
                          ? 'border-[#22ff88]/40 bg-[#22ff88]/10 text-white'
                          : 'border-white/10 bg-[#10141a] text-zinc-300'
                      }`}
                    >
                      <span>{dev.deviceName}</span>
                      <span className="font-mono text-[11px] text-zinc-400">
                        {dev.online ? 'ONLINE' : 'OFFLINE'}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Right Column: Live Mobile Screen View + Natural-Language Mobile Command Center */}
          <div className="space-y-5 xl:col-span-7">
            {/* Live Mobile Screen View */}
            <div className="irnix-surface rounded-xl p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Tv className="h-4 w-4 text-[#22ff88]" />
                  <div>
                    <h2 className="font-display text-base font-semibold text-white">
                      Live Mobile Screen View
                    </h2>
                    <p className="text-[11px] text-zinc-400">
                      Requires user-initiated Android MediaProjection consent + persistent foreground indicator on phone.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Stream resolution and FPS quality"
                    value={streamQuality}
                    onChange={(e) => setStreamQuality(e.target.value as 'low' | 'medium' | 'high')}
                    className="rounded-lg border border-white/15 bg-[#050607] px-2.5 py-1.5 font-mono text-xs text-zinc-200"
                  >
                    <option value="low">360p · 5 FPS</option>
                    <option value="medium">540p · 10 FPS</option>
                    <option value="high">720p · 15 FPS</option>
                  </select>
                  {activeAndroid.screenSharingActive ? (
                    <button
                      type="button"
                      onClick={() => handleScreenToggle(false)}
                      className="rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-1.5 text-xs font-semibold text-rose-300 hover:bg-rose-500/25"
                    >
                      Stop Stream
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleScreenToggle(true)}
                      className="rounded-lg bg-[#22ff88] px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-[#4ade80]"
                    >
                      Start Screen Stream
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label="Toggle fullscreen screen preview"
                    onClick={() => setFullscreenOpen(true)}
                    className="rounded-lg border border-white/15 p-1.5 text-zinc-300 hover:text-white"
                  >
                    <Maximize2 className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="mt-4 flex min-h-[260px] items-center justify-center overflow-hidden rounded-lg border border-white/10 bg-[#050607] p-4">
                {screenFrame ? (
                  <div className="flex flex-col items-center gap-2">
                    <img
                      src={screenFrame.dataUrl}
                      alt={`${activeAndroid.deviceName} live screen`}
                      className="max-h-[380px] rounded border border-white/10 object-contain"
                    />
                    <div className="font-mono text-[11px] text-zinc-400">
                      {screenFrame.width}×{screenFrame.height} · {screenFrame.fps} FPS · {screenFrame.quality.toUpperCase()}
                    </div>
                  </div>
                ) : (
                  <div className="max-w-md text-center">
                    <Laptop className="mx-auto h-8 w-8 text-zinc-600" />
                    <p className="mt-3 text-xs font-medium text-zinc-300">
                      {activeAndroid.screenSharingActive
                        ? 'Waiting for MediaProjection frame stream from IRNIX RIVALRI...'
                        : 'Live Mobile Screen View is inactive.'}
                    </p>
                    <p className="mt-1 text-[11px] text-zinc-500">
                      No background or hidden capture occurs. Click &quot;Start Screen Stream&quot; after approving the Android screen cast system dialog on RIVALRI.
                    </p>
                  </div>
                )}
              </div>
            </div>

            {/* Remote Mobile Control & Natural Language Command Bar */}
            <div className="irnix-surface rounded-xl p-5">
              <div className="flex items-center gap-2">
                <Terminal className="h-4 w-4 text-[#22ff88]" />
                <h2 className="font-display text-base font-semibold text-white">
                  COMMAND YOUR CONNECTED DEVICE
                </h2>
              </div>

              <form onSubmit={handleCommandSubmit} className="mt-3 flex gap-2">
                <input
                  type="text"
                  aria-label="Command your connected device"
                  value={commandInput}
                  onChange={(e) => setCommandInput(e.target.value)}
                  placeholder='e.g. "Open my camera", "Show the phone screen", "Check the battery", "Reject calls from +15550199"'
                  className="flex-1 rounded-lg border border-white/15 bg-[#050607] px-3.5 py-2 text-sm text-white placeholder:text-zinc-500 focus:border-[#22ff88] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={commandBusy}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#22ff88] px-4 py-2 text-xs font-bold text-zinc-950 hover:bg-[#4ade80] disabled:opacity-60"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>{commandBusy ? 'Sending...' : 'Execute'}</span>
                </button>
              </form>

              {/* Quick Actions Partitioned Explicitly */}
              <div className="mt-4 flex flex-wrap gap-2 text-xs">
                {(
                  [
                    { label: 'Check Battery', text: 'Check the battery', structured: { actionType: 'get_status' } },
                    { label: 'Open Camera', text: 'Open my camera', structured: { actionType: 'open_app', params: { appTarget: 'camera' } } },
                    { label: 'Scroll Down', text: 'Scroll down', structured: { actionType: 'accessibility_gesture', params: { gesture: 'scroll_down' } } },
                    { label: 'Back', text: 'Go back', structured: { actionType: 'accessibility_gesture', params: { gesture: 'back' } } },
                    { label: 'Home', text: 'Go home', structured: { actionType: 'accessibility_gesture', params: { gesture: 'home' } } },
                    { label: 'Show Screen', text: 'Show the phone screen', structured: { actionType: 'screen_start' } },
                  ] as Array<{
                    label: string;
                    text: string;
                    structured: { actionType: string; params?: Record<string, string> };
                  }>
                ).map((q) => (
                  <button
                    key={q.label}
                    type="button"
                    disabled={commandBusy}
                    onClick={() => sendMobileCommand(q.text, q.structured)}
                    className="rounded-lg border border-white/10 bg-[#10141a] px-3 py-1.5 font-medium text-zinc-200 hover:border-[#22ff88]/40 hover:text-[#22ff88]"
                  >
                    {q.label}
                  </button>
                ))}
              </div>

              {/* Command Execution Audit Feed */}
              <div className="mt-5 border-t border-white/10 pt-4">
                <div className="text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
                  Recent Mobile Command Execution Log
                </div>
                <div className="mt-2.5 max-h-56 space-y-2 overflow-y-auto">
                  {commandHistory.length === 0 ? (
                    <p className="text-xs text-zinc-500">No commands dispatched to this phone yet.</p>
                  ) : (
                    commandHistory.map((cmd) => (
                      <div
                        key={cmd.id}
                        className="flex flex-col gap-1 rounded-lg border border-white/10 bg-[#050607] px-3 py-2 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-white">{cmd.commandText}</span>
                          <span
                            className={`inline-flex items-center gap-1 font-mono text-[10px] uppercase ${
                              cmd.status === 'completed'
                                ? 'text-[#22ff88]'
                                : cmd.status === 'permission_required' || cmd.status === 'failed'
                                  ? 'text-rose-400'
                                  : 'text-zinc-400'
                            }`}
                          >
                            {cmd.status === 'completed' && <CheckCircle2 className="h-3 w-3" />}
                            {cmd.status.replace('_', ' ')}
                          </span>
                        </div>
                        <div className="text-[11px] text-zinc-400">{cmd.resultSummary}</div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Fullscreen Screen Preview Modal */}
      {fullscreenOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex flex-col bg-[#050607]/95 p-6 backdrop-blur-md"
        >
          <div className="flex items-center justify-between border-b border-white/10 pb-3">
            <span className="font-display text-sm font-semibold text-white">
              {activeAndroid?.deviceName || 'Mobile'} — Live Screen View
            </span>
            <button
              type="button"
              onClick={() => setFullscreenOpen(false)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 px-3 py-1.5 text-xs text-zinc-200 hover:text-white"
            >
              <Minimize2 className="h-3.5 w-3.5" />
              <span>Exit Fullscreen</span>
            </button>
          </div>
          <div className="flex flex-1 items-center justify-center overflow-hidden p-4">
            {screenFrame ? (
              <img
                src={screenFrame.dataUrl}
                alt="Fullscreen mobile stream"
                className="max-h-full max-w-full rounded-lg border border-white/15 object-contain"
              />
            ) : (
              <p className="text-sm text-zinc-400">No active screen frames receiving.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
