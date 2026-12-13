import './desktop.css';
import React, { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { User } from 'firebase/auth';
import { Activity, Laptop, RefreshCw, ShieldAlert } from 'lucide-react';
import {
  apiFetch,
  checkBackendHealth,
  getEffectiveBackendOrigin,
  installGlobalApiFetchBridge,
  setApiBaseUrl,
  setAuthHeadersProvider,
  type BackendHealthStatus,
} from '../../src/core/apiClient';
import { DEFAULT_SETTINGS } from '../../src/core/defaultSettings';
import { auth, getFirebaseIdToken, subscribeFirebaseAuth } from '../../src/core/firebaseClient';
import type { AppSettings } from '../../src/core/types';
import { AuthGateScreen } from '../../src/components/AuthGateScreen';
import { StudioApp } from '../../src/components/StudioApp';
import { DEFAULT_PRODUCTION_URL } from './productionConfig';

installGlobalApiFetchBridge();
setAuthHeadersProvider(async () => {
  const user = auth.currentUser;
  const headers: Record<string, string> = {};
  if (user) {
    headers['x-irnix-studio-uid'] = user.uid;
    if (user.email) headers['x-irnix-studio-email'] = user.email;
    const tok = await getFirebaseIdToken();
    if (tok) headers.Authorization = `Bearer ${tok}`;
  }
  return headers;
});

function DesktopCapitalRoot() {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [health, setHealth] = useState<BackendHealthStatus | null>(null);
  const [checkingHealth, setCheckingHealth] = useState(false);
  const [backendInput, setBackendInput] = useState<string>(() => getEffectiveBackendOrigin() || DEFAULT_PRODUCTION_URL);
  const [editingBackend, setEditingBackend] = useState(false);
  const [hwLabel, setHwLabel] = useState<string>('Windows x64');
  const [desktopNotice, setDesktopNotice] = useState<string | null>(null);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authResolved, setAuthResolved] = useState(false);

  const probeBackend = useCallback(async () => {
    setCheckingHealth(true);
    const status = await checkBackendHealth();
    setHealth(status);
    setCheckingHealth(false);
  }, []);

  useEffect(() => {
    const unsub = subscribeFirebaseAuth((user) => {
      setFirebaseUser(user);
      setAuthResolved(true);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    let active = true;
    const initDesktopState = async () => {
      try {
        const savedUrl = await window.irnixDesktop?.kvGet('backendUrl');
        if (savedUrl && active) {
          const applied = setApiBaseUrl(savedUrl);
          if (applied) setBackendInput(applied);
        }
      } catch {
        // Ignore KV lookup errors outside Electron.
      }
      try {
        const savedSettingsRaw = await window.irnixDesktop?.kvGet('settings');
        if (savedSettingsRaw && active) {
          const parsed = JSON.parse(savedSettingsRaw) as Partial<AppSettings>;
          setSettings((prev) => ({ ...prev, ...parsed }));
        }
      } catch {
        // Ignore corrupt local cache.
      }
      if (active) probeBackend();
    };
    void initDesktopState();

    window.irnixDesktop?.getTelemetry().then((res) => {
      if (res.ok && res.data && active) {
        const host = String(res.data.hostname || 'Workstation');
        const cores = String(res.data.cpuCores || '');
        const ram = String(res.data.totalRamGb || '');
        setHwLabel(`${host} · ${cores}c · ${ram}GB RAM`);
      }
    });

    const unsubHotkey = window.irnixDesktop?.onHotkeyActivate(() => {
      setDesktopNotice('IRNIX CAPITAL focused via Ctrl+Space shortcut.');
      window.setTimeout(() => setDesktopNotice(null), 3000);
    });
    const healthTimer = window.setInterval(() => void probeBackend(), 45_000);
    return () => {
      active = false;
      unsubHotkey?.();
      window.clearInterval(healthTimer);
    };
  }, [probeBackend]);

  useEffect(() => {
    if (!firebaseUser) return;
    let active = true;
    apiFetch('/api/bootstrap')
      .then((resp) => (resp.ok ? resp.json() : null))
      .then((data: { settings?: AppSettings } | null) => {
        if (data?.settings && active) {
          setSettings(data.settings);
          window.irnixDesktop?.kvSet('settings', JSON.stringify(data.settings)).catch(() => undefined);
          window.irnixDesktop?.setEmergencyStop(Boolean(data.settings.emergencyStop)).catch(() => undefined);
        }
      })
      .catch(() => {
        // Offline startup fallback relies on SQLite kv_settings cache.
      });
    return () => {
      active = false;
    };
  }, [firebaseUser]);

  useEffect(() => {
    const root = document.documentElement;
    const isDark =
      settings.theme === 'dark' ||
      (settings.theme === 'system' && window.matchMedia?.('(prefers-color-scheme: dark)').matches);
    root.classList.toggle('dark', isDark);
  }, [settings.theme]);

  const handleUpdateSettings = async (partial: Partial<AppSettings>) => {
    const optimistic = { ...settings, ...partial };
    setSettings(optimistic);
    window.irnixDesktop?.kvSet('settings', JSON.stringify(optimistic)).catch(() => undefined);
    if (typeof partial.emergencyStop === 'boolean') {
      window.irnixDesktop?.setEmergencyStop(partial.emergencyStop).catch(() => undefined);
    }
    if (typeof partial.startupOnBoot === 'boolean') {
      window.irnixDesktop?.setStartupOnBoot(partial.startupOnBoot).catch(() => undefined);
    }
    try {
      const resp = await apiFetch('/api/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(partial),
      });
      if (resp.ok) {
        const data = (await resp.json()) as { settings: AppSettings };
        setSettings(data.settings);
        window.irnixDesktop?.kvSet('settings', JSON.stringify(data.settings)).catch(() => undefined);
      }
    } catch {
      // Retained in desktop SQLite kv_settings until backend is reachable.
    }
  };

  const handleResetSettings = async () => {
    setSettings(DEFAULT_SETTINGS);
    window.irnixDesktop?.kvSet('settings', JSON.stringify(DEFAULT_SETTINGS)).catch(() => undefined);
    try {
      const resp = await apiFetch('/api/settings/reset', { method: 'POST' });
      if (resp.ok) {
        const data = (await resp.json()) as { settings: AppSettings };
        setSettings(data.settings);
        window.irnixDesktop?.kvSet('settings', JSON.stringify(data.settings)).catch(() => undefined);
      }
    } catch {
      // Local reset remains applied.
    }
  };

  const handleSaveBackendUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const resolved = setApiBaseUrl(backendInput);
    const nextUrl = resolved || DEFAULT_PRODUCTION_URL;
    setBackendInput(nextUrl);
    await window.irnixDesktop?.kvSet('backendUrl', nextUrl);
    setEditingBackend(false);
    await probeBackend();
  };

  const desktopStatusBar = (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-[#080b0f] px-4 py-2 text-[11px] text-zinc-300">
      <div className="flex flex-wrap items-center gap-3">
        <span className="inline-flex items-center gap-1.5 font-mono text-white">
          <Laptop className="h-3.5 w-3.5 text-[#22ff88]" />
          <span>IRNIX CAPITAL DESKTOP</span>
        </span>
        <span aria-hidden="true" className="text-zinc-600">·</span>
        <span className="font-mono text-zinc-400">{hwLabel}</span>
        {desktopNotice && (
          <>
            <span aria-hidden="true" className="text-zinc-600">·</span>
            <span className="text-[#22ff88]">{desktopNotice}</span>
          </>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {editingBackend ? (
          <form onSubmit={handleSaveBackendUrl} className="flex items-center gap-1.5">
            <input type="url" value={backendInput} onChange={(e) => setBackendInput(e.target.value)} placeholder={DEFAULT_PRODUCTION_URL} className="w-60 rounded border border-white/15 bg-[#050607] px-2 py-1 font-mono text-[11px] text-white focus:border-[#22ff88]/50 focus:outline-none" />
            <button type="submit" className="rounded bg-[#22ff88] px-2.5 py-1 font-semibold text-[#050607]">Apply</button>
            <button type="button" onClick={() => setEditingBackend(false)} className="rounded border border-white/15 px-2 py-1 text-zinc-400 hover:text-white">Cancel</button>
          </form>
        ) : (
          <>
            <span className={`inline-flex items-center gap-1.5 font-mono ${health?.ok ? 'text-[#22ff88]' : 'text-amber-400'}`}>
              {health?.ok ? <Activity className="h-3 w-3" /> : <ShieldAlert className="h-3 w-3" />}
              <span>{health?.ok ? `Connected · ${health.latencyMs ?? 0}ms` : health ? 'Offline · Local Fallback' : 'Connecting...'}</span>
            </span>
            <button type="button" onClick={() => setEditingBackend(true)} className="rounded border border-white/10 px-2 py-0.5 font-mono text-[10px] text-zinc-400 hover:border-white/25 hover:text-white">Backend URL</button>
            <button type="button" disabled={checkingHealth} onClick={() => void probeBackend()} className="inline-flex items-center gap-1 rounded border border-white/10 px-2 py-0.5 text-[10px] text-zinc-300 hover:border-[#22ff88]/40 hover:text-[#22ff88]">
              <RefreshCw className={`h-2.5 w-2.5 ${checkingHealth ? 'animate-spin' : ''}`} />
              <span>Reconnect</span>
            </button>
          </>
        )}
      </div>
    </div>
  );

  if (!authResolved) {
    return (
      <div className="flex min-h-screen flex-col bg-[#050607] text-zinc-100">
        {desktopStatusBar}
        <div className="flex flex-1 items-center justify-center text-xs text-zinc-400">
          <div className="flex items-center gap-2.5">
            <RefreshCw className="h-4 w-4 animate-spin text-[#22ff88]" />
            <span>Initializing IRNIX CAPITAL session...</span>
          </div>
        </div>
      </div>
    );
  }

  if (!firebaseUser) {
    return (
      <AuthGateScreen
        productName="IRNIX CAPITAL"
        defaultModel={settings.model}
        desktopStatusBar={desktopStatusBar}
        returnLabel="Open Web Portal"
        onReturnWebsite={() => {
          const url = getEffectiveBackendOrigin() || DEFAULT_PRODUCTION_URL;
          if (window.irnixDesktop) window.irnixDesktop.openUrl(url);
        }}
      />
    );
  }

  return (
    <StudioApp
      initialTab="overview"
      settings={settings}
      onUpdateSettings={handleUpdateSettings}
      onResetSettings={handleResetSettings}
      desktopStatusBar={desktopStatusBar}
      returnLabel="Open Web Portal"
      onReturnWebsite={() => {
        const url = getEffectiveBackendOrigin() || DEFAULT_PRODUCTION_URL;
        if (window.irnixDesktop) window.irnixDesktop.openUrl(url);
      }}
    />
  );
}

createRoot(document.getElementById('root')!).render(<DesktopCapitalRoot />);
