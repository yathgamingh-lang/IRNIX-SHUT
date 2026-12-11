import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';

declare global {
  interface Window {
    irnixDesktop?: {
      getTelemetry: () => Promise<{ ok: boolean; data?: Record<string, unknown> }>;
      openApp: (appKey: string) => Promise<{ ok: boolean; message: string }>;
      closeApp: (appKey: string, confirmed: boolean) => Promise<{ ok: boolean; message: string }>;
      openUrl: (url: string) => Promise<{ ok: boolean; message: string }>;
      createFolder: (name: string, baseDir: 'Desktop' | 'Documents') => Promise<{ ok: boolean; message: string }>;
      searchDir: (dir: 'Downloads' | 'Documents' | 'Desktop', query: string) => Promise<{ ok: boolean; message: string }>;
      organizeDesktop: (confirmed: boolean) => Promise<{ ok: boolean; message: string }>;
      adjustVolume: (dir: 'up' | 'down' | 'mute', confirmed: boolean) => Promise<{ ok: boolean; message: string }>;
      lockPc: (confirmed: boolean) => Promise<{ ok: boolean; message: string }>;
      powerAction: (mode: 'shutdown' | 'restart', confirmed: boolean) => Promise<{ ok: boolean; message: string }>;
      captureScreen: (confirmed: boolean) => Promise<{ ok: boolean; dataUrl?: string; message?: string }>;
      setEmergencyStop: (active: boolean) => Promise<{ emergencyStop: boolean }>;
      saveProviderKey: (provider: string, rawKey: string) => Promise<{ ok: boolean; message?: string }>;
      hasProviderKey: (provider: string) => Promise<boolean>;
      onHotkeyActivate: (cb: () => void) => () => void;
    };
  }
}

function DesktopApp() {
  const [telemetry, setTelemetry] = useState<Record<string, unknown> | null>(null);
  const [statusMessage, setStatusMessage] = useState('Ready on Windows 10/11 (x64)');
  const [emergencyStop, setEmergencyStop] = useState(false);

  useEffect(() => {
    window.irnixDesktop?.getTelemetry().then((res) => {
      if (res.ok && res.data) setTelemetry(res.data);
    });
    const unsub = window.irnixDesktop?.onHotkeyActivate?.(() => {
      setStatusMessage('Activated via Ctrl+Space global shortcut.');
    });
    return () => {
      unsub?.();
    };
  }, []);

  const runAction = async (fn: () => Promise<{ message: string }> | undefined) => {
    const promise = fn();
    if (!promise) {
      setStatusMessage('Desktop bridge unavailable.');
      return;
    }
    const res = await promise;
    setStatusMessage(res.message);
  };

  return (
    <div style={{ padding: 24, maxWidth: 960, margin: '0 auto' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <div>
          <h1 style={{ color: '#22ff88', margin: 0, fontSize: 22 }}>IRNIX CAPITAL — Windows Desktop</h1>
          <p style={{ color: '#a1a1aa', marginTop: 4, fontSize: 13 }}>{statusMessage}</p>
        </div>
        <span style={{ fontSize: 11, fontFamily: 'monospace', color: emergencyStop ? '#e11d48' : '#22ff88', border: '1px solid rgba(255,255,255,0.12)', padding: '4px 10px', borderRadius: 6 }}>
          {emergencyStop ? 'EMERGENCY STOP ACTIVE' : 'ONLINE · WINDOWS x64'}
        </span>
      </div>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 20 }}>
        <button style={{ background: '#10141a', color: '#f4f4f5', border: '1px solid rgba(255,255,255,0.14)', borderRadius: 8, padding: '8px 14px', cursor: 'pointer' }} onClick={() => runAction(() => window.irnixDesktop?.openApp('chrome'))}>Open Chrome</button>
        <button style={{ background: '#10141a', color: '#f4f4f5', border: '1px solid rgba(255,255,255,0.14)', borderRadius: 8, padding: '8px 14px', cursor: 'pointer' }} onClick={() => runAction(() => window.irnixDesktop?.openApp('vscode'))}>Open VS Code</button>
        <button style={{ background: '#10141a', color: '#f4f4f5', border: '1px solid rgba(255,255,255,0.14)', borderRadius: 8, padding: '8px 14px', cursor: 'pointer' }} onClick={() => runAction(() => window.irnixDesktop?.createFolder('Projects', 'Desktop'))}>Create Projects Folder</button>
        <button style={{ background: '#10141a', color: '#f4f4f5', border: '1px solid rgba(255,255,255,0.14)', borderRadius: 8, padding: '8px 14px', cursor: 'pointer' }} onClick={() => runAction(() => window.irnixDesktop?.adjustVolume('up', true))}>Volume Up</button>
        <button
          style={{ background: emergencyStop ? '#e11d48' : 'rgba(225,29,72,0.16)', color: '#fff', border: '1px solid rgba(225,29,72,0.5)', borderRadius: 8, padding: '8px 14px', cursor: 'pointer' }}
          onClick={async () => {
            const next = !emergencyStop;
            setEmergencyStop(next);
            await window.irnixDesktop?.setEmergencyStop(next);
            setStatusMessage(next ? 'Emergency Stop ACTIVE' : 'Emergency Stop Cleared');
          }}
        >
          {emergencyStop ? 'Disable Emergency Stop' : 'Emergency Stop'}
        </button>
      </div>
      {telemetry && (
        <pre style={{ background: '#0b0e12', padding: 16, borderRadius: 12, border: '1px solid rgba(255,255,255,0.1)', fontSize: 12 }}>
          {JSON.stringify(telemetry, null, 2)}
        </pre>
      )}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<DesktopApp />);
