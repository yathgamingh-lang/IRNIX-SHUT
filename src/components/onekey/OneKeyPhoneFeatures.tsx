import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, BatteryCharging, CheckCircle2, ChevronDown, CircleAlert, LockKeyhole, MonitorSmartphone, RefreshCw, Shield, Smartphone, Wifi, Zap } from 'lucide-react';
import { auth } from '../../core/firebaseClient';

interface PhoneDevice {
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

const PHONE_FEATURES = [
  { title: 'Battery & charging', detail: 'Read latest phone battery and charging telemetry.', command: 'Check battery', kind: 'command' },
  { title: 'Connection health', detail: 'Check phone online state and relay quality.', command: 'Check connection', kind: 'command' },
  { title: 'Live screen view', detail: 'Request an Android screen-share session.', command: 'Show phone screen', kind: 'command', permission: 'mediaProjection' },
  { title: 'Stop screen sharing', detail: 'Stop an active screen-share session.', command: 'Stop screen sharing', kind: 'command' },
  { title: 'Open Camera', detail: 'Launch the Camera app on the paired phone.', command: 'Open Camera', kind: 'command', permission: 'accessibilityService' },
  { title: 'Open Settings', detail: 'Launch Android Settings.', command: 'Open Settings', kind: 'command', permission: 'accessibilityService' },
  { title: 'Open Photos', detail: 'Launch the phone photo gallery.', command: 'Open Photos', kind: 'command', permission: 'accessibilityService' },
  { title: 'Home navigation', detail: 'Return to the Android home screen.', command: 'Go Home', kind: 'command', permission: 'accessibilityService' },
  { title: 'Back navigation', detail: 'Trigger Android Back navigation.', command: 'Go Back', kind: 'command', permission: 'accessibilityService' },
  { title: 'Recent apps', detail: 'Open the Android recent-apps overview.', command: 'Open Recents', kind: 'command', permission: 'accessibilityService' },
  { title: 'Scroll up', detail: 'Perform a remote upward scroll gesture.', command: 'Scroll Up', kind: 'command', permission: 'accessibilityService' },
  { title: 'Scroll down', detail: 'Perform a remote downward scroll gesture.', command: 'Scroll Down', kind: 'command', permission: 'accessibilityService' },
  { title: 'Scroll left', detail: 'Perform a remote left scroll gesture.', command: 'Scroll Left', kind: 'command', permission: 'accessibilityService' },
  { title: 'Scroll right', detail: 'Perform a remote right scroll gesture.', command: 'Scroll Right', kind: 'command', permission: 'accessibilityService' },
  { title: 'Text input', detail: 'Type text into the currently focused Android field.', command: '', kind: 'text', permission: 'accessibilityService' },
  { title: 'Smart Call Blocking', detail: 'Create a phone-number rejection rule.', command: '', kind: 'phone', permission: 'callScreeningRole' },
  { title: 'Permission status', detail: 'Review Android capabilities granted to RIVALRI.', kind: 'permissions' },
  { title: 'Device information', detail: 'View phone model, Android version and link state.', kind: 'device' },
] as const;

type Feature = (typeof PHONE_FEATURES)[number];

export const OneKeyPhoneFeatures: React.FC<{ enabled: boolean }> = ({ enabled }) => {
  const [devices, setDevices] = useState<PhoneDevice[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [loading, setLoading] = useState(false);
  const [busyFeature, setBusyFeature] = useState('');
  const [message, setMessage] = useState('');
  const [textInput, setTextInput] = useState('');
  const [phoneInput, setPhoneInput] = useState('');

  const selectedDevice = useMemo(
    () => devices.find((device) => device.deviceId === selectedId) || devices[0] || null,
    [devices, selectedId],
  );

  const loadDevices = useCallback(async () => {
    const user = auth.currentUser;
    if (!user || !enabled) return;
    setLoading(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch('/api/onekey/phone/devices', {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      const data = await response.json().catch(() => ({})) as { devices?: PhoneDevice[]; error?: string };
      if (!response.ok) {
        setMessage(data.error || 'Phone feature access is unavailable.');
        setDevices([]);
        return;
      }
      const nextDevices = Array.isArray(data.devices) ? data.devices : [];
      setDevices(nextDevices);
      setSelectedId((current) => nextDevices.some((device) => device.deviceId === current)
        ? current
        : nextDevices[0]?.deviceId || '');
      setMessage(nextDevices.length
        ? 'Paired RIVALRI device loaded. Each action still checks the phone permission and live connection.'
        : 'No paired Android phone found. Open IRNIX RIVALRI, sign in, and pair your phone with the same IRNIX account.');
    } catch {
      setMessage('Could not contact the ONEKEY phone feature service.');
    } finally {
      setLoading(false);
    }
  }, [enabled]);

  useEffect(() => {
    if (enabled) void loadDevices();
  }, [enabled, loadDevices]);

  const runCommand = async (feature: Feature, override?: string) => {
    if (!selectedDevice) {
      setMessage('Pair an Android RIVALRI device before running phone features.');
      return;
    }
    const commandText = override ?? ('command' in feature ? feature.command : '');
    if (!commandText.trim()) return;
    setBusyFeature(feature.title);
    setMessage('Sending ' + feature.title + ' request to the paired phone…');
    try {
      const user = auth.currentUser;
      if (!user) throw new Error('Sign in to IRNIX first.');
      const token = await user.getIdToken();
      const response = await fetch('/api/onekey/phone/devices/' + encodeURIComponent(selectedDevice.deviceId) + '/command', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ commandText }),
        cache: 'no-store',
      });
      const data = await response.json().catch(() => ({})) as {
        error?: string;
        command?: { status?: string; resultSummary?: string };
        device?: PhoneDevice;
      };
      if (data.device) {
        setDevices((current) => current.map((device) => device.deviceId === data.device?.deviceId ? data.device! : device));
      }
      if (!response.ok) {
        setMessage(data.error || data.command?.resultSummary || 'Phone feature request failed.');
        return;
      }
      setMessage(data.command?.resultSummary || feature.title + ' request completed.');
      if (feature.title === 'Battery & charging' || feature.title === 'Connection health') await loadDevices();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Phone feature request failed.');
    } finally {
      setBusyFeature('');
    }
  };

  if (!enabled) {
    return (
      <section className="mx-auto mt-12 max-w-5xl">
        <div className="flex items-end justify-between gap-4">
          <div>
            <p className="font-mono text-xs uppercase tracking-wider text-[#22ff88]">18 phone capabilities</p>
            <h2 className="mt-2 font-display text-2xl font-bold text-white">ONEKEY Phone Feature Center</h2>
            <p className="mt-2 text-sm text-zinc-400">Feature preview. Redeem a valid promo code with a verified IRNIX account to unlock eligible controls.</p>
          </div>
          <span className="inline-flex items-center gap-2 rounded-full border border-amber-300/20 px-3 py-1 text-[10px] text-amber-200"><LockKeyhole className="h-3 w-3" /> Locked</span>
        </div>
        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {PHONE_FEATURES.map((feature) => (
            <article key={feature.title} className="rounded-xl border border-white/10 bg-[#0b0e12] p-4">
              <h3 className="text-sm font-semibold text-white">{feature.title}</h3>
              <p className="mt-2 text-xs leading-relaxed text-zinc-400">{feature.detail}</p>
              <div className="mt-4 inline-flex items-center gap-2 text-[10px] uppercase tracking-wider text-amber-200"><LockKeyhole className="h-3 w-3" /> Promo required</div>
            </article>
          ))}
        </div>
      </section>
    );
  }

  const renderFeatureAction = (feature: Feature) => {
    if (feature.kind === 'permissions') {
      return (
        <div className="mt-3 grid grid-cols-2 gap-2 text-[11px] text-zinc-300">
          <span>Screen share: {selectedDevice?.permissions.mediaProjection ? 'Enabled' : 'Needs permission'}</span>
          <span>Accessibility: {selectedDevice?.permissions.accessibilityService ? 'Enabled' : 'Needs permission'}</span>
          <span>Call screening: {selectedDevice?.permissions.callScreeningRole ? 'Enabled' : 'Needs permission'}</span>
          <span>Notifications: {selectedDevice?.permissions.notifications ? 'Enabled' : 'Not granted'}</span>
        </div>
      );
    }
    if (feature.kind === 'device') {
      return (
        <p className="mt-3 text-[11px] leading-relaxed text-zinc-300">
          {selectedDevice ? selectedDevice.modelName + ' · ' + selectedDevice.osVersion + ' · ' + selectedDevice.status : 'No phone paired'}
        </p>
      );
    }
    if (feature.kind === 'text') {
      return (
        <div className="mt-3 flex gap-2">
          <input value={textInput} onChange={(event) => setTextInput(event.target.value)} maxLength={200} placeholder="Text to type" className="min-w-0 flex-1 rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-xs text-white" />
          <button onClick={() => runCommand(feature, 'Type ' + textInput)} disabled={!textInput.trim() || !selectedDevice || Boolean(busyFeature)} className="rounded-lg bg-[#22ff88] px-3 py-2 text-xs font-semibold text-black disabled:opacity-40">Send</button>
        </div>
      );
    }
    if (feature.kind === 'phone') {
      return (
        <div className="mt-3 flex gap-2">
          <input value={phoneInput} onChange={(event) => setPhoneInput(event.target.value)} maxLength={20} placeholder="+1 555 0100" className="min-w-0 flex-1 rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-xs text-white" />
          <button onClick={() => runCommand(feature, 'Reject calls from ' + phoneInput)} disabled={!phoneInput.trim() || !selectedDevice || Boolean(busyFeature)} className="rounded-lg bg-[#22ff88] px-3 py-2 text-xs font-semibold text-black disabled:opacity-40">Save</button>
        </div>
      );
    }
    if (feature.kind === 'command') {
      return (
        <button onClick={() => runCommand(feature)} disabled={!selectedDevice || Boolean(busyFeature)} className="mt-3 inline-flex items-center gap-2 rounded-lg border border-[#22ff88]/30 px-3 py-2 text-xs font-semibold text-[#22ff88] hover:bg-[#22ff88]/10 disabled:opacity-40">
          {busyFeature === feature.title ? 'Sending…' : 'Run feature'}
          <Zap className="h-3.5 w-3.5" />
        </button>
      );
    }
    return null;
  };

  return (
    <section className="mx-auto mt-12 max-w-5xl">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="font-mono text-xs uppercase tracking-wider text-[#22ff88]">18 phone capabilities</p>
          <h2 className="mt-2 font-display text-2xl font-bold text-white">ONEKEY Phone Feature Center</h2>
          <p className="mt-2 text-sm text-zinc-400">Controls are routed through the existing authenticated IRNIX RIVALRI connection. Android permissions and phone availability are checked before actions run.</p>
        </div>
        <button onClick={() => void loadDevices()} disabled={loading} className="inline-flex items-center gap-2 rounded-lg border border-white/15 px-3 py-2 text-xs text-zinc-200 disabled:opacity-40">
          <RefreshCw className={'h-4 w-4 ' + (loading ? 'animate-spin' : '')} /> Refresh phone
        </button>
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-3 rounded-xl border border-white/10 bg-[#0b0e12] p-4">
        <Smartphone className="h-5 w-5 text-[#22ff88]" />
        <span className="text-sm text-zinc-300">Paired phone</span>
        <select value={selectedDevice?.deviceId || ''} onChange={(event) => setSelectedId(event.target.value)} className="min-w-[220px] flex-1 rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm text-white">
          {devices.length ? devices.map((device) => <option key={device.deviceId} value={device.deviceId}>{device.deviceName} · {device.online ? 'Online' : 'Offline'}</option>) : <option value="">No paired phone</option>}
        </select>
        <span className={'rounded-full px-2 py-1 text-[10px] ' + (selectedDevice?.liveWsConnected ? 'bg-[#22ff88]/10 text-[#22ff88]' : 'bg-amber-400/10 text-amber-200')}>
          {selectedDevice?.liveWsConnected ? 'LIVE LINK' : 'NOT LIVE'}
        </span>
      </div>

      {selectedDevice && (
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-white/10 bg-[#0b0e12] p-3"><BatteryCharging className="h-4 w-4 text-[#22ff88]" /><p className="mt-2 text-lg font-semibold text-white">{selectedDevice.batteryLevel === null ? '—' : selectedDevice.batteryLevel + '%'}</p><p className="text-[10px] text-zinc-500">Battery</p></div>
          <div className="rounded-xl border border-white/10 bg-[#0b0e12] p-3"><Zap className="h-4 w-4 text-[#22ff88]" /><p className="mt-2 text-lg font-semibold text-white">{selectedDevice.isCharging ? 'Charging' : 'Not charging'}</p><p className="text-[10px] text-zinc-500">Power state</p></div>
          <div className="rounded-xl border border-white/10 bg-[#0b0e12] p-3"><Wifi className="h-4 w-4 text-[#22ff88]" /><p className="mt-2 text-lg font-semibold text-white">{selectedDevice.connectionQuality}</p><p className="text-[10px] text-zinc-500">Connection</p></div>
          <div className="rounded-xl border border-white/10 bg-[#0b0e12] p-3"><Activity className="h-4 w-4 text-[#22ff88]" /><p className="mt-2 text-lg font-semibold text-white">{selectedDevice.liveWsConnected ? 'Live' : 'Offline'}</p><p className="text-[10px] text-zinc-500">WebSocket</p></div>
        </div>
      )}

      <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {PHONE_FEATURES.map((feature) => (
          <article key={feature.title} className="rounded-xl border border-white/10 bg-[#0b0e12] p-4">
            <div className="flex items-start justify-between gap-2">
              <h3 className="text-sm font-semibold text-white">{feature.title}</h3>
              {'permission' in feature && feature.permission && (
                <span className="rounded-full border border-amber-300/20 px-2 py-0.5 text-[9px] text-amber-200">{selectedDevice?.permissions[feature.permission] ? 'Ready' : 'Permission'}</span>
              )}
            </div>
            <p className="mt-2 text-xs leading-relaxed text-zinc-400">{feature.detail}</p>
            {renderFeatureAction(feature)}
          </article>
        ))}
      </div>
      <p role="status" className="mt-4 rounded-xl border border-white/10 bg-[#0b0e12] p-4 text-xs leading-relaxed text-zinc-300">{message || 'Phone features require an online, paired RIVALRI companion. The ONEKEY USB helper alone does not provide phone-control permissions.'}</p>
    </section>
  );
};
