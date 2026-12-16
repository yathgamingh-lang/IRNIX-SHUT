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
    let reconnectAttempt = 0;

    const scheduleReconnect = () => {
      if (closed) return;
      const delayMs = Math.min(30_000, 2000 * Math.pow(2, reconnectAttempt));
      reconnectAttempt += 1;
      reconnectTimer = window.setTimeout(connectWs, delayMs);
    };

    const connectWs = async () => {
      try {
        const headers = await authHeaders();
        const winId = `win_${ownerUid.slice(0, 12)}`;
        const regResp = await fetch('/api/connector/devices/register', {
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

        if (!regResp.ok) {
          setWsConnected(false);
          scheduleReconnect();
          return;
        }

        if (closed) return;
        const { resolveWsUrl } = await import('../../core/apiClient');
        const ws = new WebSocket(resolveWsUrl('/ws/device-connector'));
        wsRef.current = ws;

        ws.onopen = async () => {
          const idToken = await getFirebaseIdToken();
          if (ws.readyState !== WebSocket.OPEN) return;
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
              reconnectAttempt = 0;
              setWsConnected(true);
            } else if (msg.type === 'auth_error') {
              setWsConnected(false);
              setBanner({
                kind: 'error',
                text: String(msg.error || 'Device Connector WebSocket authentication failed. Try signing out and back in.'),
              });
              closed = true;
              try {
                ws.close();
              } catch {
                // ignore
              }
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
          scheduleReconnect();
        };
      } catch {
        setWsConnected(false);
        scheduleReconnect();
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
    if (!resp.ok) {
      const data = (await resp.json().catch(() => ({}))) as { error?: string };
      setBanner({ kind: 'error', text: data.error || 'Rename failed.' });
      return;
    }
    setEditingNameFor(null);
    setRenameDraft('');
    await loadPairedDevices();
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
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[rgba(198,160,82,0.18)] pb-5">
        <div>
          <p className="font-mono text-[11px] tracking-[0.2em] text-[#C6A052] uppercase">
            IRNIX DEVICE CONNECTOR · CAPITAL ↔ RIVALRI BRIDGE
          </p>
          <h1 className="font-editorial mt-1 text-3xl font-semibold text-[#F4F0E7]">
            Device Connector &amp; Mobile Command Center
          </h1>
          <p className="mt-1 text-sm text-[#A6A39B]">
            Pair IRNIX CAPITAL (Windows/Web) with IRNIX RIVALRI (Android) over real-time encrypted WebSockets with explicit system permissions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="rounded-lg border border-[rgba(198,160,82,0.20)] bg-[#101112] px-3 py-2 font-mono text-xs text-[#A6A39B]">
            Relay:{' '}
            <span className={wsConnected ? 'text-[#34D399]' : 'text-[#E8A3A3]'}>
              {wsConnected ? 'WS ONLINE' : 'RECONNECTING'}
            </span>
          </div>
          <button
            type="button"
            onClick={handleListAvailableDevices}
            disabled={loadingList}
            className="irnix-transition inline-flex items-center gap-2 rounded-lg bg-[#C6A052] px-4 py-2 text-xs font-semibold tracking-wide text-[#080909] hover:bg-[#E4C783] disabled:opacity-60"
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
              ? 'border-[#34D399]/35 bg-[#34D399]/10 text-[#34D399]'
              : banner.kind === 'error'
                ? 'border-[#C95B5B]/45 bg-[#C95B5B]/10 text-[#E8A3A3]'
                : 'border-[rgba(198,160,82,0.22)] bg-[#171819] text-[#F4F0E7]'
          }`}
        >
          <span>{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)} className="text-[#A6A39B] hover:text-[#F4F0E7]">
            Dismiss
          </button>
        </div>
      )}

      {/* Available Mobile Devices + Pairing Modal/Card */}
      {(availableDevices.length > 0 || pairingSession) && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="irnix-surface rounded-xl p-5 lg:col-span-7">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-[#F4F0E7]">
                Available Android RIVALRI Devices ({firebaseUser?.email || 'Local Studio Account'})
              </h2>
              <span className="font-mono text-[11px] text-[#A6A39B]">
                {availableDevices.length} found
              </span>
            </div>
            <div className="mt-4 space-y-2.5">
              {availableDevices.map((dev) => (
                <div
                  key={dev.deviceId}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[rgba(198,160,82,0.18)] bg-[#171819] p-3.5"
                >
                  <div className="flex items-center gap-3">
                    <Smartphone className={`h-5 w-5 ${dev.online ? 'text-[#34D399]' : 'text-[#A6A39B]'}`} />
                    <div>
                      <div className="text-sm font-semibold text-[#F4F0E7]">{dev.deviceName}</div>
                      <div className="font-mono text-[11px] text-[#A6A39B]">
                        {dev.modelName} · {dev.osVersion} · {dev.online ? 'Online' : 'Offline'} · Status:{' '}
                        <span className="uppercase">{dev.status}</span>
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={pairingBusy}
                    onClick={() => handleInitiatePairing(dev)}
                    className="rounded-lg border border-[rgba(198,160,82,0.38)] bg-[#C6A052]/12 px-3.5 py-1.5 text-xs font-semibold text-[#E4C783] hover:bg-[#C6A052]/20"
                  >
                    {dev.status === 'paired' ? 'Re-Pair Device' : 'Generate Code'}
                  </button>
                </div>
              ))}
            </div>
          </div>

          {pairingSession && (
            <div className="rounded-xl border border-[rgba(198,160,82,0.35)] bg-[#101112] p-5 lg:col-span-5">
              <p className="font-mono text-[11px] tracking-[0.16em] text-[#C6A052] uppercase">
                ONE-TIME PAIRING CODE
              </p>
              <h3 className="mt-1 font-display text-lg font-bold text-[#F4F0E7]">
                Enter on {pairingSession.androidDevice.deviceName}
              </h3>
              <div className="my-4 rounded-lg border border-[rgba(198,160,82,0.22)] bg-[#080909] py-4 text-center font-mono text-3xl font-bold tracking-[0.2em] text-[#E4C783]">
                {pairingSession.pairingCode}
              </div>
              <p className="text-xs leading-relaxed text-[#A6A39B]">
                Open <strong className="text-[#F4F0E7]">IRNIX RIVALRI</strong> on your phone &rarr; Device Connector &rarr; enter this code. Expires at{' '}
                <span className="font-mono text-[#F4F0E7]">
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
          <MonitorSmartphone className="mx-auto h-10 w-10 text-[#C6A052]/70" />
          <h2 className="mt-4 font-display text-lg font-semibold text-[#F4F0E7]">
            No Paired Android RIVALRI Device Yet
          </h2>
          <p className="mx-auto mt-2 max-w-lg text-sm text-[#A6A39B]">
            Sign into both <strong className="text-[#F4F0E7]">IRNIX CAPITAL</strong> and <strong className="text-[#F4F0E7]">IRNIX RIVALRI</strong> (Android APK) using the same Google account, then click <strong className="text-[#E4C783]">LIST AVAILABLE DEVICES</strong> above to pair securely with a short-lived <code className="font-mono">XXXX-XXXX</code> code.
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
                        className="rounded border border-[rgba(198,160,82,0.22)] bg-[#171819] px-2.5 py-1 text-sm text-[#F4F0E7]"
                      />
                      <button
                        type="button"
                        onClick={() => handleRenameDevice(activeAndroid.deviceId)}
                        className="rounded bg-[#C6A052] px-2.5 py-1 text-xs font-semibold text-[#080909]"
                      >
                        Save
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <h2 className="font-display text-lg font-bold text-[#F4F0E7]">
                        {activeAndroid.deviceName}
                      </h2>
                      <button
                        type="button"
                        aria-label="Rename device"
                        onClick={() => {
                          setEditingNameFor(activeAndroid.deviceId);
                          setRenameDraft(activeAndroid.deviceName);
                        }}
                        className="text-[#A6A39B] hover:text-[#F4F0E7]"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                  <p className="mt-0.5 font-mono text-[11px] text-[#A6A39B]">
                    {activeAndroid.modelName} · {activeAndroid.osVersion} · v{activeAndroid.appVersion}
                  </p>
                </div>

                <span
                  className={`rounded border px-2 py-0.5 font-mono text-[11px] font-semibold uppercase ${
                    activeAndroid.online && activeAndroid.status === 'paired'
                      ? 'border-[#34D399]/35 bg-[#34D399]/10 text-[#34D399]'
                      : activeAndroid.status === 'revoked'
                        ? 'border-[#C95B5B]/45 bg-[#C95B5B]/10 text-[#E8A3A3]'
                        : 'border-[rgba(198,160,82,0.20)] bg-[#171819] text-[#A6A39B]'
                  }`}
                >
                  {activeAndroid.status} · {activeAndroid.online ? 'ONLINE' : 'OFFLINE'}
                </span>
              </div>

              {/* Telemetry Grid (Tabular Numerals) */}
              <div className="mt-4 grid grid-cols-2 gap-3 border-t border-[rgba(198,160,82,0.14)] pt-4 text-xs sm:grid-cols-3">
                <div>
                  <div className="text-[#A6A39B]">Battery</div>
                  <div className="mt-1 flex items-center gap-1 font-mono font-semibold text-[#F4F0E7]">
                    {activeAndroid.isCharging && <BatteryCharging className="h-3.5 w-3.5 text-[#34D399]" />}
                    <span>
                      {activeAndroid.batteryLevel !== null ? `${activeAndroid.batteryLevel}%` : '--'}
                    </span>
                  </div>
                </div>
                <div>
                  <div className="text-[#A6A39B]">Signal / Relay</div>
                  <div className="mt-1 flex items-center gap-1 font-mono text-[#F4F0E7]">
                    <Wifi className="h-3.5 w-3.5 text-[#C6A052]" />
                    <span className="capitalize">{activeAndroid.connectionQuality}</span>
                  </div>
                </div>
                <div>
                  <div className="text-[#A6A39B]">Transport</div>
                  <div className="mt-1 font-mono text-[11px] text-[#E4C783]">
                    {activeAndroid.relayMode === 'same_lan_optimized' ? 'LAN + WS' : 'Cloud WS'}
                  </div>
                </div>
              </div>

              {/* Android Explicit Permission Status */}
              <div className="mt-4 space-y-2 border-t border-[rgba(198,160,82,0.14)] pt-4">
                <div className="text-[11px] font-semibold tracking-wider text-[#A6A39B] uppercase">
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
                      className="flex items-center justify-between rounded border border-[rgba(198,160,82,0.16)] bg-[#171819] px-3 py-2"
                    >
                      <span className="text-[#F4F0E7]">{perm.label}</span>
                      <span
                        className={`inline-flex items-center gap-1 font-mono text-[11px] font-semibold ${
                          perm.granted ? 'text-[#34D399]' : 'text-[#E8A3A3]'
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
              <div className="mt-4 flex flex-wrap gap-2 border-t border-[rgba(198,160,82,0.14)] pt-4 text-xs">
                {activeAndroid.status === 'paired' ? (
                  <button
                    type="button"
                    onClick={() => handleLinkAction(activeAndroid.deviceId, 'disconnect')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[rgba(198,160,82,0.22)] bg-[#171819] px-3 py-1.5 font-medium text-[#F4F0E7] hover:border-[#C6A052]"
                  >
                    <Unlink className="h-3.5 w-3.5" />
                    <span>Disconnect</span>
                  </button>
                ) : activeAndroid.status === 'disconnected' ? (
                  <button
                    type="button"
                    onClick={() => handleLinkAction(activeAndroid.deviceId, 'reconnect')}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#C6A052] px-3 py-1.5 font-semibold text-[#080909] hover:bg-[#E4C783]"
                  >
                    <Power className="h-3.5 w-3.5" />
                    <span>Reconnect</span>
                  </button>
                ) : null}

                <button
                  type="button"
                  onClick={onOpenCallControl}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[rgba(198,160,82,0.34)] bg-[#C6A052]/12 px-3 py-1.5 font-medium text-[#E4C783] hover:bg-[#C6A052]/20"
                >
                  <PhoneOff className="h-3.5 w-3.5" />
                  <span>Smart Call Control</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleLinkAction(activeAndroid.deviceId, 'revoke')}
                  className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-[#C95B5B]/45 bg-[#C95B5B]/10 px-3 py-1.5 font-semibold text-[#E8A3A3] hover:bg-[#C95B5B]/20"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Revoke Access</span>
                </button>
              </div>
            </div>

            {/* Multiple Paired Devices Selector */}
            {androidPairedDevices.length > 1 && (
              <div className="irnix-surface rounded-xl p-4">
                <div className="text-xs font-semibold text-[#A6A39B] uppercase">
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
                          ? 'border-[#C6A052]/50 bg-[#C6A052]/12 text-[#F4F0E7]'
                          : 'border-[rgba(198,160,82,0.16)] bg-[#171819] text-[#A6A39B]'
                      }`}
                    >
                      <span>{dev.deviceName}</span>
                      <span className="font-mono text-[11px] text-[#A6A39B]">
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
                  <Tv className="h-4 w-4 text-[#C6A052]" />
                  <div>
                    <h2 className="font-display text-base font-semibold text-[#F4F0E7]">
                      Live Mobile Screen View
                    </h2>
                    <p className="text-[11px] text-[#A6A39B]">
                      Requires user-initiated Android MediaProjection consent + persistent foreground indicator on phone.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Stream resolution and FPS quality"
                    value={streamQuality}
                    onChange={(e) => setStreamQuality(e.target.value as 'low' | 'medium' | 'high')}
                    className="rounded-lg border border-[rgba(198,160,82,0.22)] bg-[#171819] px-2.5 py-1.5 font-mono text-xs text-[#F4F0E7]"
                  >
                    <option value="low">360p · 5 FPS</option>
                    <option value="medium">540p · 10 FPS</option>
                    <option value="high">720p · 15 FPS</option>
                  </select>
                  {activeAndroid.screenSharingActive ? (
                    <button
                      type="button"
                      onClick={() => handleScreenToggle(false)}
                      className="rounded-lg border border-[#C95B5B]/45 bg-[#C95B5B]/15 px-3 py-1.5 text-xs font-semibold text-[#E8A3A3] hover:bg-[#C95B5B]/25"
                    >
                      Stop Stream
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleScreenToggle(true)}
                      className="rounded-lg bg-[#C6A052] px-3 py-1.5 text-xs font-semibold text-[#080909] hover:bg-[#E4C783]"
                    >
                      Start Screen Stream
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label="Toggle fullscreen screen preview"
                    onClick={() => setFullscreenOpen(true)}
                    className="rounded-lg border border-[rgba(198,160,82,0.22)] p-1.5 text-[#A6A39B] hover:text-[#F4F0E7]"
                  >
                    <Maximize2 className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="mt-4 flex min-h-[260px] items-center justify-center overflow-hidden rounded-lg border border-[rgba(198,160,82,0.16)] bg-[#080909] p-4">
                {screenFrame ? (
                  <div className="flex flex-col items-center gap-2">
                    <img
                      src={screenFrame.dataUrl}
                      alt={`${activeAndroid.deviceName} live screen`}
                      className="max-h-[380px] rounded border border-[rgba(198,160,82,0.20)] object-contain"
                    />
                    <div className="font-mono text-[11px] text-[#A6A39B]">
                      {screenFrame.width}×{screenFrame.height} · {screenFrame.fps} FPS · {screenFrame.quality.toUpperCase()}
                    </div>
                  </div>
                ) : (
                  <div className="max-w-md text-center">
                    <Laptop className="mx-auto h-8 w-8 text-[#8F7545]" />
                    <p className="mt-3 text-xs font-medium text-[#F4F0E7]">
                      {activeAndroid.screenSharingActive
                        ? 'Waiting for MediaProjection frame stream from IRNIX RIVALRI...'
                        : 'Live Mobile Screen View is inactive.'}
                    </p>
                    <p className="mt-1 text-[11px] text-[#A6A39B]">
                      No background or hidden capture occurs. Click &quot;Start Screen Stream&quot; after approving the Android screen cast system dialog on RIVALRI.
                    </p>
                  </div>
                )}
              </div>
            </div>

            {/* Remote Mobile Control & Natural Language Command Bar */}
            <div className="irnix-surface rounded-xl p-5">
              <div className="flex items-center gap-2">
                <Terminal className="h-4 w-4 text-[#C6A052]" />
                <h2 className="font-display text-base font-semibold text-[#F4F0E7]">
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
                  className="flex-1 rounded-lg border border-[rgba(198,160,82,0.22)] bg-[#171819] px-3.5 py-2 text-sm text-[#F4F0E7] placeholder:text-[#A6A39B]/45 focus:border-[#C6A052] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={commandBusy}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#C6A052] px-4 py-2 text-xs font-semibold text-[#080909] hover:bg-[#E4C783] disabled:opacity-60"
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
                    className="rounded-lg border border-[rgba(198,160,82,0.18)] bg-[#171819] px-3 py-1.5 font-medium text-[#F4F0E7] hover:border-[#C6A052] hover:text-[#E4C783]"
                  >
                    {q.label}
                  </button>
                ))}
              </div>

              {/* Command Execution Audit Feed */}
              <div className="mt-5 border-t border-[rgba(198,160,82,0.14)] pt-4">
                <div className="text-[11px] font-semibold tracking-wider text-[#A6A39B] uppercase">
                  Recent Mobile Command Execution Log
                </div>
                <div className="mt-2.5 max-h-56 space-y-2 overflow-y-auto">
                  {commandHistory.length === 0 ? (
                    <p className="text-xs text-[#A6A39B]">No commands dispatched to this phone yet.</p>
                  ) : (
                    commandHistory.map((cmd) => (
                      <div
                        key={cmd.id}
                        className="flex flex-col gap-1 rounded-lg border border-[rgba(198,160,82,0.14)] bg-[#080909] px-3 py-2 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-[#F4F0E7]">{cmd.commandText}</span>
                          <span
                            className={`inline-flex items-center gap-1 font-mono text-[10px] uppercase ${
                              cmd.status === 'completed'
                                ? 'text-[#34D399]'
                                : cmd.status === 'permission_required' || cmd.status === 'failed'
                                  ? 'text-[#E8A3A3]'
                                  : 'text-[#A6A39B]'
                            }`}
                          >
                            {cmd.status === 'completed' && <CheckCircle2 className="h-3 w-3" />}
                            {cmd.status.replace('_', ' ')}
                          </span>
                        </div>
                        <div className="text-[11px] text-[#A6A39B]">{cmd.resultSummary}</div>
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
          className="fixed inset-0 z-50 flex flex-col bg-[#080909]/95 p-6 backdrop-blur-md"
        >
          <div className="flex items-center justify-between border-b border-[rgba(198,160,82,0.18)] pb-3">
            <span className="font-display text-sm font-semibold text-[#F4F0E7]">
              {activeAndroid?.deviceName || 'Mobile'} — Live Screen View
            </span>
            <button
              type="button"
              onClick={() => setFullscreenOpen(false)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[rgba(198,160,82,0.24)] px-3 py-1.5 text-xs text-[#F4F0E7] hover:border-[#C6A052]"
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
                className="max-h-full max-w-full rounded-lg border border-[rgba(198,160,82,0.20)] object-contain"
              />
            ) : (
              <p className="text-sm text-[#A6A39B]">No active screen frames receiving.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
