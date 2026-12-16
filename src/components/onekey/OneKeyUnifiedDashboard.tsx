import React, { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Bot,
  CheckCircle2,
  Cpu,
  History,
  KeyRound,
  Lock,
  LockOpen,
  RefreshCw,
  Send,
  ShieldCheck,
  Smartphone,
  Trash2,
  Unplug,
  Usb,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../../core/apiClient';
import {
  formatHexId,
  getWebUsbAvailability,
  listGrantedUsbDevices,
  requestBeatOOrUsbDevice,
  subscribeWebUsbEvents,
  type WebUsbDeviceSnapshot,
} from '../../core/webUsbBeatO';

export type UnifiedOneKeyTab = 'device' | 'security' | 'ai' | 'phone_features';

interface OneKeyWebDevice {
  id: string;
  label: string;
  deviceKind: 'beato_curve' | 'webusb' | 'rivalri_phone' | 'browser';
  vendorId: number | null;
  productId: number | null;
  manufacturer: string;
  productName: string;
  serialMasked: string;
  pairingCode: string;
  status: 'connected' | 'paired' | 'disconnected' | 'revoked';
  lockOnDisconnect: boolean;
  sessionLocked: boolean;
  lastConnectedAt: string;
  lastDisconnectedAt: string | null;
}

interface ConnectionEvent {
  id: string;
  deviceId: string | null;
  eventType: string;
  detail: string;
  createdAt: string;
}

interface SecurityEvent {
  id: string;
  eventType: string;
  summary: string;
  ipHint: string;
  createdAt: string;
}

interface AiMessageRecord {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  actionJson?: string | null;
  createdAt: string;
}

interface OneKeyUnifiedDashboardProps {
  firebaseUser: User;
  redemptionEmail: string;
  redemptionDate: string;
  initialTab?: UnifiedOneKeyTab;
  initialUsbDevice?: WebUsbDeviceSnapshot | null;
  phoneFeaturesNode: React.ReactNode;
}

export const OneKeyUnifiedDashboard: React.FC<OneKeyUnifiedDashboardProps> = ({
  firebaseUser,
  redemptionEmail,
  redemptionDate,
  initialTab = 'device',
  initialUsbDevice = null,
  phoneFeaturesNode,
}) => {
  const [activeTab, setActiveTab] = useState<UnifiedOneKeyTab>(initialTab);
  const [devices, setDevices] = useState<OneKeyWebDevice[]>([]);
  const [connHistory, setConnHistory] = useState<ConnectionEvent[]>([]);
  const [securityEvents, setSecurityEvents] = useState<SecurityEvent[]>([]);
  const [sessionLocked, setSessionLocked] = useState(false);
  const [pairCodeInput, setPairCodeInput] = useState('');
  const [deviceNotice, setDeviceNotice] = useState('');
  const [loadingDevices, setLoadingDevices] = useState(false);

  // WebUSB live local state
  const usbAvailability = getWebUsbAvailability();
  const [localUsbList, setLocalUsbList] = useState<WebUsbDeviceSnapshot[]>(initialUsbDevice ? [initialUsbDevice] : []);

  // AI tab state
  const [aiMessages, setAiMessages] = useState<AiMessageRecord[]>([]);
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiSending, setAiSending] = useState(false);
  const [aiError, setAiError] = useState('');

  const authHeaders = useCallback(
    async (json = false) => {
      const token = await firebaseUser.getIdToken();
      return {
        ...(json ? { 'Content-Type': 'application/json' } : {}),
        Authorization: `Bearer ${token}`,
      };
    },
    [firebaseUser]
  );

  const loadDevicesAndHistory = useCallback(async () => {
    setLoadingDevices(true);
    try {
      const resp = await apiFetch('/api/onekey/devices', {
        headers: await authHeaders(),
        cache: 'no-store',
      });
      if (resp.ok) {
        const data = (await resp.json().catch(() => ({}))) as {
          devices?: OneKeyWebDevice[];
          history?: ConnectionEvent[];
          sessionLocked?: boolean;
        };
        setDevices(data.devices || []);
        setConnHistory(data.history || []);
        setSessionLocked(Boolean(data.sessionLocked));
      }
    } finally {
      setLoadingDevices(false);
    }
  }, [authHeaders]);

  const loadSecurity = useCallback(async () => {
    const resp = await apiFetch('/api/onekey/security', {
      headers: await authHeaders(),
      cache: 'no-store',
    });
    if (resp.ok) {
      const data = (await resp.json().catch(() => ({}))) as {
        devices?: OneKeyWebDevice[];
        connectionHistory?: ConnectionEvent[];
        securityEvents?: SecurityEvent[];
        account?: { sessionLocked?: boolean };
      };
      if (data.devices) setDevices(data.devices);
      if (data.connectionHistory) setConnHistory(data.connectionHistory);
      if (data.securityEvents) setSecurityEvents(data.securityEvents);
      if (data.account) setSessionLocked(Boolean(data.account.sessionLocked));
    }
  }, [authHeaders]);

  const loadAiHistory = useCallback(async () => {
    const resp = await apiFetch('/api/onekey/assistant/history?mode=god_mob', {
      headers: await authHeaders(),
      cache: 'no-store',
    });
    if (resp.ok) {
      const data = (await resp.json().catch(() => ({}))) as { history?: AiMessageRecord[] };
      setAiMessages(data.history || []);
    }
  }, [authHeaders]);

  const registerUsbSnapshotToBackend = useCallback(
    async (snap: WebUsbDeviceSnapshot) => {
      const resp = await apiFetch('/api/onekey/devices/register', {
        method: 'POST',
        headers: await authHeaders(true),
        body: JSON.stringify({
          label: snap.productName,
          deviceKind: snap.isLikelyBeatO ? 'beato_curve' : 'webusb',
          vendorId: snap.vendorId,
          productId: snap.productId,
          manufacturer: snap.manufacturerName,
          productName: snap.productName,
          serialNumber: snap.serialNumber,
          lockOnDisconnect: true,
        }),
      });
      if (resp.ok) {
        setDeviceNotice(`Registered ${snap.productName} with ONEKEY backend.`);
        await loadDevicesAndHistory();
      }
    },
    [authHeaders, loadDevicesAndHistory]
  );

  useEffect(() => {
    void loadDevicesAndHistory();
    void loadSecurity();
    void loadAiHistory();
    void listGrantedUsbDevices().then((list) => {
      if (list.length > 0) setLocalUsbList(list);
    });
    if (initialUsbDevice) {
      void registerUsbSnapshotToBackend(initialUsbDevice);
    }
  }, [loadDevicesAndHistory, loadSecurity, loadAiHistory, initialUsbDevice, registerUsbSnapshotToBackend]);

  // Real physical USB disconnect triggers backend disconnect + lock if configured
  useEffect(() => {
    return subscribeWebUsbEvents((event, snap) => {
      if (event === 'connect') {
        setLocalUsbList((prev) => [snap, ...prev.filter((d) => d.vendorId !== snap.vendorId || d.productId !== snap.productId)]);
        void registerUsbSnapshotToBackend(snap);
      } else {
        setLocalUsbList((prev) => prev.filter((d) => !(d.vendorId === snap.vendorId && d.productId === snap.productId)));
        const match = devices.find((d) => d.vendorId === snap.vendorId && d.productId === snap.productId && d.status !== 'revoked');
        if (match) {
          void (async () => {
            const headers = await authHeaders(true);
            const response = await apiFetch(`/api/onekey/devices/${encodeURIComponent(match.id)}/disconnect`, {
              method: 'POST',
              headers,
            });
            if (response.ok) await loadDevicesAndHistory();
          })();
        }
      }
    });
  }, [devices, authHeaders, loadDevicesAndHistory, registerUsbSnapshotToBackend]);

  const handleScanAndRegisterUsb = async () => {
    setDeviceNotice('');
    try {
      const snap = await requestBeatOOrUsbDevice();
      setLocalUsbList((prev) => [snap, ...prev.filter((d) => d.vendorId !== snap.vendorId || d.productId !== snap.productId)]);
      await registerUsbSnapshotToBackend(snap);
    } catch (err) {
      setDeviceNotice(err instanceof Error ? err.message : 'Unable to open WebUSB picker.');
    }
  };

  const handleRegisterBrowserSession = async () => {
    setDeviceNotice('');
    const resp = await apiFetch('/api/onekey/devices/register', {
      method: 'POST',
      headers: await authHeaders(true),
      body: JSON.stringify({
        label: `Browser Session (${navigator.platform || 'Web'})`,
        deviceKind: 'browser',
        manufacturer: 'Web Browser',
        productName: navigator.userAgent.includes('Android') ? 'Android Chrome PWA' : 'Desktop Web Console',
        lockOnDisconnect: false,
      }),
    });
    if (resp.ok) {
      setDeviceNotice('Authorized current browser session and generated a pairing code.');
      await loadDevicesAndHistory();
    }
  };

  const handlePairCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pairCodeInput.trim()) return;
    const resp = await apiFetch('/api/onekey/devices/pair', {
      method: 'POST',
      headers: await authHeaders(true),
      body: JSON.stringify({ pairingCode: pairCodeInput.trim().toUpperCase() }),
    });
    const data = (await resp.json().catch(() => ({}))) as { error?: string };
    if (!resp.ok) {
      setDeviceNotice(data.error || 'Pairing code rejected.');
      return;
    }
    setPairCodeInput('');
    setDeviceNotice('Device paired & session verified.');
    await loadDevicesAndHistory();
  };

  const handleDisconnect = async (id: string) => {
    const resp = await apiFetch(`/api/onekey/devices/${encodeURIComponent(id)}/disconnect`, {
      method: 'POST',
      headers: await authHeaders(),
    });
    if (resp.ok) {
      setDeviceNotice('Device disconnected. USB lock policy applied.');
      await loadDevicesAndHistory();
      await loadSecurity();
    }
  };

  const handleReconnect = async (id: string) => {
    const resp = await apiFetch(`/api/onekey/devices/${encodeURIComponent(id)}/reconnect`, {
      method: 'POST',
      headers: await authHeaders(),
    });
    if (resp.ok) {
      setDeviceNotice('Device reconnected & session unlocked.');
      await loadDevicesAndHistory();
      await loadSecurity();
    }
  };

  const handleToggleLockPolicy = async (dev: OneKeyWebDevice) => {
    const resp = await apiFetch(`/api/onekey/devices/${encodeURIComponent(dev.id)}/policy`, {
      method: 'PATCH',
      headers: await authHeaders(true),
      body: JSON.stringify({ lockOnDisconnect: !dev.lockOnDisconnect }),
    });
    if (resp.ok) {
      await loadDevicesAndHistory();
    }
  };

  const handleRevokeDevice = async (id: string) => {
    const resp = await apiFetch(`/api/onekey/devices/${encodeURIComponent(id)}/revoke`, {
      method: 'POST',
      headers: await authHeaders(),
    });
    if (resp.ok) {
      setDeviceNotice('Device access revoked permanently.');
      await loadDevicesAndHistory();
      await loadSecurity();
    }
  };

  const handleSendAi = async (e?: React.FormEvent, preset?: string) => {
    e?.preventDefault();
    const prompt = (preset || aiPrompt).trim();
    if (!prompt || aiSending) return;
    setAiError('');
    setAiSending(true);
    if (!preset) setAiPrompt('');
    try {
      const resp = await apiFetch('/api/onekey/assistant', {
        method: 'POST',
        headers: await authHeaders(true),
        body: JSON.stringify({ prompt, mode: 'god_mob' }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        error?: string;
        intentAction?: { target: string } | null;
      };
      if (!resp.ok) {
        setAiError(data.error || 'AI service unavailable.');
      } else {
        await loadAiHistory();
        if (data.intentAction?.target === 'device') setActiveTab('device');
        if (data.intentAction?.target === 'security') setActiveTab('security');
      }
    } finally {
      setAiSending(false);
    }
  };

  const handleClearAi = async () => {
    await apiFetch('/api/onekey/assistant/history?mode=god_mob', {
      method: 'DELETE',
      headers: await authHeaders(),
    });
    setAiMessages([]);
  };

  const tabs: Array<{ id: UnifiedOneKeyTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'device', label: 'A. DEVICE', icon: Usb },
    { id: 'security', label: 'B. SECURITY', icon: ShieldCheck },
    { id: 'ai', label: 'C. AI', icon: Bot },
    { id: 'phone_features', label: 'D. PHONE FEATURES', icon: Smartphone },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* Header + 4-Tab Switcher */}
      <div className="rounded-2xl border border-[#C6A052]/25 bg-[#101112] p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#C6A052]/15 pb-5">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.22em] text-[#C6A052]">
              GOD MOB AREA · Unified ONEKEY Command Center
            </p>
            <h1 className="font-editorial mt-1.5 text-2xl font-semibold text-[#F4F0E7] sm:text-4xl">
              IRNIX ONEKEY Dashboard
            </h1>
            <p className="mt-1 text-xs text-[#A6A39B]">
              Activated for <span className="text-[#E4C783]">{redemptionEmail}</span> · Verified{' '}
              {new Date(redemptionDate).toLocaleDateString()}
            </p>
          </div>
          <div className="flex items-center gap-2 rounded-xl border border-[#34D399]/35 bg-[#34D399]/10 px-3.5 py-2 font-mono text-xs text-[#34D399]">
            <CheckCircle2 className="h-4 w-4" />
            <span>SERVER ENTITLEMENT VERIFIED</span>
          </div>
        </div>

        {/* Session Lock Warning if triggered by USB disconnect */}
        {sessionLocked && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#C95B5B]/50 bg-[#C95B5B]/12 p-4 text-xs text-[#E8A3A3]">
            <div className="flex items-center gap-2.5">
              <Lock className="h-5 w-5 shrink-0" />
              <div>
                <p className="font-semibold text-[#F4F0E7]">ONEKEY USB Disconnect Lock Engaged</p>
                <p>A hardware device with disconnect-lock enabled was unplugged. Reconnect USB or click Reconnect below.</p>
              </div>
            </div>
            {devices.find((d) => d.sessionLocked) && (
              <button
                type="button"
                onClick={() => void handleReconnect(devices.find((d) => d.sessionLocked)!.id)}
                className="min-h-[40px] rounded-lg bg-[#C6A052] px-4 py-2 font-semibold text-[#080909] hover:bg-[#E4C783]"
              >
                Reconnect &amp; Unlock
              </button>
            )}
          </div>
        )}

        {/* 4 Unified Navigation Tabs */}
        <nav aria-label="ONEKEY Unified Dashboard Sections" className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex min-h-[46px] items-center justify-center gap-2 rounded-xl border px-3 py-2.5 font-mono text-xs font-semibold transition-all ${
                  active
                    ? 'border-[#E4C783] bg-[#C6A052] text-[#080909]'
                    : 'border-[#C6A052]/20 bg-[#080909] text-[#A6A39B] hover:border-[#C6A052]/50 hover:text-[#F4F0E7]'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* TAB A: DEVICE */}
      {activeTab === 'device' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* WebUSB BeatO Curve & Hardware Connect */}
            <div className="rounded-2xl border border-[#C6A052]/25 bg-[#101112] p-6">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-mono text-[11px] uppercase tracking-wider text-[#C6A052]">WebUSB &amp; Hardware Link</p>
                  <h2 className="mt-1 font-display text-lg font-semibold text-[#F4F0E7]">
                    BeatO Curve / USB-C Registration
                  </h2>
                </div>
                <Usb className="h-5 w-5 text-[#C6A052]" />
              </div>

              <p className="mt-2 text-xs leading-relaxed text-[#A6A39B]">{usbAvailability.reason}</p>

              <div className="mt-4 flex flex-wrap gap-2.5">
                {usbAvailability.supported && (
                  <button
                    type="button"
                    onClick={() => void handleScanAndRegisterUsb()}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#C6A052] px-4 py-2 text-xs font-semibold text-[#080909] hover:bg-[#E4C783]"
                  >
                    <Usb className="h-4 w-4" />
                    <span>Connect WebUSB / BeatO Curve</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleRegisterBrowserSession()}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#C6A052]/30 bg-[#080909] px-4 py-2 text-xs font-medium text-[#F4F0E7] hover:border-[#C6A052] hover:text-[#E4C783]"
                >
                  <Cpu className="h-4 w-4 text-[#C6A052]" />
                  <span>Register This Browser Device</span>
                </button>
              </div>

              {localUsbList.length > 0 && (
                <div className="mt-4 space-y-2">
                  {localUsbList.map((u) => (
                    <div
                      key={`${u.vendorId}-${u.productId}-${u.serialNumber}`}
                      className="rounded-lg border border-[#34D399]/35 bg-[#34D399]/10 px-3 py-2 text-xs"
                    >
                      <div className="font-semibold text-[#F4F0E7]">{u.productName}</div>
                      <div className="font-mono text-[11px] text-[#A6A39B]">
                        {u.manufacturerName} · VID {formatHexId(u.vendorId)} / PID {formatHexId(u.productId)}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Pairing Form */}
              <form onSubmit={handlePairCode} className="mt-5 flex gap-2 border-t border-[#C6A052]/15 pt-4">
                <input
                  value={pairCodeInput}
                  onChange={(e) => setPairCodeInput(e.target.value.toUpperCase())}
                  placeholder="Enter Pairing Code (XXXX-XXXX)"
                  className="min-w-0 flex-1 rounded-lg border border-[#C6A052]/25 bg-[#080909] px-3 py-2 font-mono text-xs text-[#F4F0E7] placeholder:text-[#A6A39B]/50 focus:border-[#C6A052] focus:outline-none"
                />
                <button
                  type="submit"
                  className="min-h-[42px] rounded-lg border border-[#C6A052]/40 bg-[#C6A052]/15 px-4 py-2 text-xs font-semibold text-[#E4C783] hover:bg-[#C6A052] hover:text-[#080909]"
                >
                  Verify Pair
                </button>
              </form>

              {deviceNotice && (
                <p className="mt-3 rounded-lg border border-[#C6A052]/25 bg-[#080909] px-3 py-2 text-xs text-[#E4C783]">
                  {deviceNotice}
                </p>
              )}
            </div>

            {/* Registered Devices & Connection History */}
            <div className="rounded-2xl border border-[#C6A052]/25 bg-[#101112] p-6">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-lg font-semibold text-[#F4F0E7]">Authorized ONEKEY Devices</h2>
                <button
                  type="button"
                  onClick={() => void loadDevicesAndHistory()}
                  className="rounded-lg border border-[#C6A052]/25 bg-[#080909] p-2 text-[#C6A052] hover:border-[#C6A052]"
                  aria-label="Refresh devices"
                >
                  <RefreshCw className={`h-4 w-4 ${loadingDevices ? 'animate-spin' : ''}`} />
                </button>
              </div>

              <div className="mt-4 space-y-3">
                {devices.length === 0 ? (
                  <p className="rounded-xl border border-[#C6A052]/15 bg-[#080909] p-4 text-xs text-[#A6A39B]">
                    No devices registered yet. Connect via WebUSB or register your current browser session.
                  </p>
                ) : (
                  devices.map((dev) => (
                    <div key={dev.id} className="rounded-xl border border-[#C6A052]/20 bg-[#080909] p-4 text-xs">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="font-semibold text-[#F4F0E7]">{dev.label}</div>
                          <div className="mt-0.5 font-mono text-[11px] text-[#A6A39B]">
                            Kind: {dev.deviceKind} · Code: <span className="text-[#E4C783]">{dev.pairingCode}</span>
                            {dev.vendorId !== null ? ` · VID ${formatHexId(dev.vendorId)}` : ''}
                          </div>
                        </div>
                        <span
                          className={`font-mono text-[11px] font-semibold uppercase ${
                            dev.status === 'revoked'
                              ? 'text-[#E8A3A3]'
                              : dev.status === 'disconnected'
                                ? 'text-[#E4C783]'
                                : 'text-[#34D399]'
                          }`}
                        >
                          {dev.status}
                        </span>
                      </div>

                      {dev.status !== 'revoked' && (
                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void handleToggleLockPolicy(dev)}
                            className="inline-flex items-center gap-1 rounded border border-[#C6A052]/25 bg-[#101112] px-2.5 py-1.5 text-[11px] text-[#F4F0E7] hover:border-[#C6A052]"
                          >
                            {dev.lockOnDisconnect ? (
                              <Lock className="h-3 w-3 text-[#C6A052]" />
                            ) : (
                              <LockOpen className="h-3 w-3 text-[#A6A39B]" />
                            )}
                            <span>{dev.lockOnDisconnect ? 'Lock on Disconnect: ON' : 'Lock on Disconnect: OFF'}</span>
                          </button>

                          {dev.status === 'disconnected' ? (
                            <button
                              type="button"
                              onClick={() => void handleReconnect(dev.id)}
                              className="inline-flex items-center gap-1 rounded bg-[#C6A052] px-2.5 py-1.5 text-[11px] font-semibold text-[#080909]"
                            >
                              Reconnect
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => void handleDisconnect(dev.id)}
                              className="inline-flex items-center gap-1 rounded border border-[#C6A052]/25 bg-[#101112] px-2.5 py-1.5 text-[11px] text-[#E4C783]"
                            >
                              <Unplug className="h-3 w-3" />
                              <span>Disconnect</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => void handleRevokeDevice(dev.id)}
                            className="inline-flex items-center gap-1 rounded border border-[#C95B5B]/35 bg-[#C95B5B]/10 px-2.5 py-1.5 text-[11px] text-[#E8A3A3]"
                          >
                            <XCircle className="h-3 w-3" />
                            <span>Revoke</span>
                          </button>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Connection History Timeline */}
          <div className="rounded-2xl border border-[#C6A052]/20 bg-[#101112] p-6">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-[#C6A052]" />
              <h3 className="font-display text-base font-semibold text-[#F4F0E7]">Connection History</h3>
            </div>
            <div className="mt-4 max-h-60 space-y-2 overflow-y-auto">
              {connHistory.length === 0 ? (
                <p className="text-xs text-[#A6A39B]">No connection events recorded yet.</p>
              ) : (
                connHistory.map((ev) => (
                  <div
                    key={ev.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#C6A052]/12 bg-[#080909] px-3 py-2 text-xs"
                  >
                    <span className="text-[#F4F0E7]">{ev.detail}</span>
                    <span className="font-mono text-[10px] text-[#A6A39B] tabular-nums">
                      {new Date(ev.createdAt).toLocaleString()}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB B: SECURITY */}
      {activeTab === 'security' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="rounded-2xl border border-[#C6A052]/25 bg-[#101112] p-6">
            <h2 className="font-display text-lg font-semibold text-[#F4F0E7]">Account &amp; Session Security</h2>
            <dl className="mt-4 space-y-3 rounded-xl border border-[#C6A052]/15 bg-[#080909] p-4 text-xs">
              <div className="flex justify-between gap-2">
                <dt className="text-[#A6A39B]">Firebase Account</dt>
                <dd className="font-mono text-[#F4F0E7]">{firebaseUser.email || firebaseUser.uid}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[#A6A39B]">Email Verification</dt>
                <dd className={firebaseUser.emailVerified ? 'text-[#34D399]' : 'text-[#E4C783]'}>
                  {firebaseUser.emailVerified ? 'Verified' : 'Unverified'}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[#A6A39B]">USB Disconnect Lock</dt>
                <dd className={sessionLocked ? 'text-[#E8A3A3]' : 'text-[#34D399]'}>
                  {sessionLocked ? 'LOCKED' : 'Unlocked'}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[#A6A39B]">Authorized Devices</dt>
                <dd className="font-mono text-[#F4F0E7] tabular-nums">
                  {devices.filter((d) => d.status !== 'revoked').length}
                </dd>
              </div>
            </dl>

            <div className="mt-5">
              <h3 className="font-mono text-[11px] uppercase tracking-wider text-[#C6A052]">
                Revoke Active Device Access
              </h3>
              <div className="mt-3 space-y-2">
                {devices.filter((d) => d.status !== 'revoked').length === 0 ? (
                  <p className="text-xs text-[#A6A39B]">No active authorized devices to revoke.</p>
                ) : (
                  devices
                    .filter((d) => d.status !== 'revoked')
                    .map((dev) => (
                      <div
                        key={dev.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-[#C6A052]/15 bg-[#080909] px-3 py-2.5 text-xs"
                      >
                        <div>
                          <div className="font-medium text-[#F4F0E7]">{dev.label}</div>
                          <div className="font-mono text-[10px] text-[#A6A39B]">
                            Last seen {new Date(dev.lastConnectedAt).toLocaleString()}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleRevokeDevice(dev.id)}
                          className="rounded-lg border border-[#C95B5B]/40 bg-[#C95B5B]/10 px-3 py-1.5 text-xs font-medium text-[#E8A3A3] hover:bg-[#C95B5B]/20"
                        >
                          Revoke Access
                        </button>
                      </div>
                    ))
                )}
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-[#C6A052]/25 bg-[#101112] p-6">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold text-[#F4F0E7]">Security &amp; Access Audit Log</h2>
              <button
                type="button"
                onClick={() => void loadSecurity()}
                className="rounded-lg border border-[#C6A052]/25 bg-[#080909] px-3 py-1.5 text-xs text-[#E4C783]"
              >
                Refresh
              </button>
            </div>
            <div className="mt-4 max-h-96 space-y-2 overflow-y-auto">
              {securityEvents.length === 0 ? (
                <p className="text-xs text-[#A6A39B]">No security events recorded yet.</p>
              ) : (
                securityEvents.map((ev) => (
                  <div key={ev.id} className="rounded-lg border border-[#C6A052]/15 bg-[#080909] p-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[10px] uppercase tracking-wider text-[#C6A052]">
                        {ev.eventType}
                      </span>
                      <span className="font-mono text-[10px] text-[#A6A39B] tabular-nums">
                        {new Date(ev.createdAt).toLocaleString()}
                      </span>
                    </div>
                    <p className="mt-1 text-[#F4F0E7]">{ev.summary}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB C: AI */}
      {activeTab === 'ai' && (
        <div className="rounded-2xl border border-[#C6A052]/25 bg-[#101112] p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#C6A052]/15 pb-4">
            <div>
              <p className="font-mono text-[11px] uppercase tracking-wider text-[#C6A052]">
                Server-Side Gemini Gateway · Persistent History
              </p>
              <h2 className="mt-1 font-display text-lg font-semibold text-[#F4F0E7]">IRNIX ONEKEY Command AI</h2>
            </div>
            <button
              type="button"
              onClick={() => void handleClearAi()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#C6A052]/25 bg-[#080909] px-3 py-1.5 text-xs text-[#A6A39B] hover:text-[#E8A3A3]"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Clear History</span>
            </button>
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            {[
              'Audit my ONEKEY device and security posture',
              'How do I connect BeatO Curve on Android Chrome WebUSB?',
              'Summarize available Web/PWA phone capabilities',
            ].map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => void handleSendAi(undefined, q)}
                className="rounded-lg border border-[#C6A052]/25 bg-[#080909] px-3 py-1.5 text-xs text-[#E4C783] hover:border-[#C6A052]"
              >
                {q}
              </button>
            ))}
          </div>

          <div className="mt-4 max-h-96 space-y-3 overflow-y-auto rounded-xl border border-[#C6A052]/15 bg-[#080909] p-4">
            {aiMessages.length === 0 ? (
              <p className="py-8 text-center text-xs text-[#A6A39B]">
                Ask IRNIX AI about hardware diagnostics, security events, WebUSB pairing, or mobile workflows.
              </p>
            ) : (
              aiMessages.map((msg) => (
                <div
                  key={msg.id}
                  className={`rounded-xl px-4 py-3 text-xs leading-relaxed ${
                    msg.role === 'user'
                      ? 'ml-auto max-w-[85%] border border-[#C6A052]/35 bg-[#C6A052]/12 text-[#F4F0E7]'
                      : 'mr-auto max-w-[90%] border border-[#C6A052]/15 bg-[#101112] text-[#F4F0E7]'
                  }`}
                >
                  <div className="mb-1 flex items-center justify-between font-mono text-[10px] text-[#C6A052]">
                    <span>{msg.role === 'user' ? 'YOU' : 'IRNIX AI'}</span>
                    <span className="text-[#A6A39B]">{new Date(msg.createdAt).toLocaleTimeString()}</span>
                  </div>
                  <p className="whitespace-pre-wrap">{msg.content}</p>
                </div>
              ))
            )}
          </div>

          {aiError && (
            <div className="mt-3 rounded-lg border border-[#C95B5B]/40 bg-[#C95B5B]/10 px-3 py-2 text-xs text-[#E8A3A3]">
              {aiError}
            </div>
          )}

          <form onSubmit={(e) => void handleSendAi(e)} className="mt-4 flex gap-2">
            <input
              value={aiPrompt}
              onChange={(e) => setAiPrompt(e.target.value)}
              placeholder="Send a command or question to IRNIX AI…"
              className="min-w-0 flex-1 rounded-xl border border-[#C6A052]/25 bg-[#080909] px-4 py-3 text-sm text-[#F4F0E7] placeholder:text-[#A6A39B]/50 focus:border-[#C6A052] focus:outline-none"
            />
            <button
              type="submit"
              disabled={aiSending || !aiPrompt.trim()}
              className="inline-flex min-h-[46px] items-center gap-2 rounded-xl bg-[#C6A052] px-5 py-2.5 text-xs font-semibold text-[#080909] hover:bg-[#E4C783] disabled:opacity-40"
            >
              {aiSending ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              <span>Send</span>
            </button>
          </form>
        </div>
      )}

      {/* TAB D: PHONE FEATURES */}
      {activeTab === 'phone_features' && <div>{phoneFeaturesNode}</div>}

      <div className="rounded-xl border border-[#C6A052]/15 bg-[#101112] px-4 py-3 font-mono text-[11px] text-[#A6A39B]">
        <KeyRound className="mr-2 inline h-3.5 w-3.5 text-[#C6A052]" />
        IRNIX SHUT ONEKEY runs natively in browser/PWA with WebUSB &amp; 18 Phone Capabilities — zero ONEKEY APK required.
      </div>
    </div>
  );
};
