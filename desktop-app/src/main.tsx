import './desktop.css';
import React, { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { User } from 'firebase/auth';
import {
  Activity,
  CheckCircle2,
  Download,
  Laptop,
  LogOut,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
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
import {
  auth,
  getFirebaseIdToken,
  signOutFirebase,
  subscribeFirebaseAuth,
} from '../../src/core/firebaseClient';
import type {
  AppSettings,
  CatalogReleaseEntry,
  ProductEntitlement,
  ReleaseDownloadStatus,
  UserAccountSummary,
} from '../../src/core/types';
import { AuthGateScreen } from '../../src/components/AuthGateScreen';
import { StudioApp } from '../../src/components/StudioApp';
import { DEFAULT_PRODUCTION_URL } from './productionConfig';

// Install fetch bridge and Firebase token header injector before rendering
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

function compareSemver(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split('.').map((n) => Number.parseInt(n, 10) || 0);
  const pb = b.replace(/^v/i, '').split('.').map((n) => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const da = pa[i] || 0;
    const db = pb[i] || 0;
    if (da > db) return 1;
    if (da < db) return -1;
  }
  return 0;
}

interface DesktopRuntimeInfo {
  appName: string;
  version: string;
  platform: string;
  arch: string;
  isPackaged: boolean;
  userDataDir: string;
}

interface AccountProfileResponse {
  account: UserAccountSummary;
  isAdmin: boolean;
  entitlements: ProductEntitlement[];
}

function formatDownloadStatusLabel(status: ReleaseDownloadStatus): string {
  switch (status) {
    case 'verified_available':
      return 'Verified Direct Build';
    case 'release_page_linked':
      return 'Official Release Page Linked';
    case 'admin_config_required':
      return 'Admin Build Link Pending';
    case 'not_published':
    default:
      return 'Not Published Yet';
  }
}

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

  const [runtimeInfo, setRuntimeInfo] = useState<DesktopRuntimeInfo>({
    appName: 'IRNIX CAPITAL',
    version: '2.0.0',
    platform: 'win32',
    arch: 'x64',
    isPackaged: false,
    userDataDir: '',
  });
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [capitalRelease, setCapitalRelease] = useState<CatalogReleaseEntry | null>(null);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [accountSummary, setAccountSummary] = useState<AccountProfileResponse | null>(null);

  const probeBackend = useCallback(async () => {
    setCheckingHealth(true);
    const status = await checkBackendHealth();
    setHealth(status);
    setCheckingHealth(false);
  }, []);

  const checkCapitalUpdates = useCallback(async () => {
    setCheckingUpdates(true);
    setUpdateError(null);
    try {
      const resp = await apiFetch('/api/releases/catalog');
      if (!resp.ok) {
        throw new Error(`Release catalog unavailable (${resp.status}).`);
      }
      const data = (await resp.json()) as { catalog?: CatalogReleaseEntry[]; releases?: CatalogReleaseEntry[] };
      const list = data.catalog || data.releases || [];
      const match = list.find((r) => r.productId === 'capital') || null;
      setCapitalRelease(match);
    } catch (error) {
      setUpdateError(error instanceof Error ? error.message : 'Unable to reach release catalog.');
    } finally {
      setCheckingUpdates(false);
    }
  }, []);

  const openExternal = useCallback((url: string) => {
    if (!url) return;
    if (window.irnixDesktop) {
      window.irnixDesktop.openUrl(url).catch(() => undefined);
    } else {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  }, []);

  useEffect(() => {
    const unsub = subscribeFirebaseAuth((user) => {
      setFirebaseUser(user);
      setAuthResolved(true);
      if (!user) setAccountSummary(null);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    let active = true;

    const initDesktopState = async () => {
      try {
        const info = await window.irnixDesktop?.getRuntimeInfo();
        if (info && active) {
          setRuntimeInfo(info);
        }
      } catch {
        // Running outside Electron preload bridge
      }

      try {
        const savedUrl = await window.irnixDesktop?.kvGet('backendUrl');
        if (savedUrl && active) {
          const applied = setApiBaseUrl(savedUrl);
          if (applied) setBackendInput(applied);
        }
      } catch {
        // Ignore KV lookup errors outside Electron
      }

      try {
        const savedSettingsRaw = await window.irnixDesktop?.kvGet('settings');
        if (savedSettingsRaw && active) {
          const parsed = JSON.parse(savedSettingsRaw) as Partial<AppSettings>;
          setSettings((prev) => ({ ...prev, ...parsed }));
        }
      } catch {
        // Ignore corrupt local cache
      }

      if (active) {
        probeBackend();
        checkCapitalUpdates();
      }
    };

    initDesktopState();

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

    const healthTimer = window.setInterval(probeBackend, 45_000);

    return () => {
      active = false;
      unsubHotkey?.();
      window.clearInterval(healthTimer);
    };
  }, [probeBackend, checkCapitalUpdates]);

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
        // Offline startup fallback relies on SQLite kv_settings cache
      });

    apiFetch('/api/account/profile')
      .then((resp) => (resp.ok ? resp.json() : null))
      .then((data: AccountProfileResponse | null) => {
        if (data && active) setAccountSummary(data);
      })
      .catch(() => undefined);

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
      // Retained in desktop SQLite kv_settings until backend is reachable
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
      // Local reset remains applied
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
    await checkCapitalUpdates();
  };

  const hasNewerCapitalBuild = Boolean(
    capitalRelease && compareSemver(capitalRelease.version, runtimeInfo.version) > 0
  );
  const capitalEntitlement = accountSummary?.entitlements?.find((e) => e.productId === 'capital');

  const desktopStatusBar = (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[rgba(198,160,82,0.20)] bg-[#101112] px-4 py-2 text-[11px] text-[#F4F0E7]/90">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5 font-mono text-[#F4F0E7]">
            <Laptop className="h-3.5 w-3.5 text-[#C6A052]" />
            <span>IRNIX CAPITAL v{runtimeInfo.version}</span>
          </span>
          <span aria-hidden="true" className="text-[#8F7545]">·</span>
          <span className="font-mono text-[#A6A39B]">{hwLabel}</span>
          {firebaseUser?.email && (
            <>
              <span aria-hidden="true" className="text-[#8F7545]">·</span>
              <span className="font-mono text-[#E4C783]">{firebaseUser.email}</span>
            </>
          )}
          {hasNewerCapitalBuild && capitalRelease && (
            <>
              <span aria-hidden="true" className="text-[#8F7545]">·</span>
              <button
                type="button"
                onClick={() => setDiagnosticsOpen(true)}
                className="inline-flex items-center gap-1 rounded border border-[#C6A052]/40 bg-[#C6A052]/15 px-2 py-0.5 font-mono text-[10px] text-[#E4C783] hover:bg-[#C6A052]/25"
              >
                <Download className="h-3 w-3" />
                <span>Update v{capitalRelease.version}</span>
              </button>
            </>
          )}
          {desktopNotice && (
            <>
              <span aria-hidden="true" className="text-[#8F7545]">·</span>
              <span className="text-[#E4C783]">{desktopNotice}</span>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {editingBackend ? (
            <form onSubmit={handleSaveBackendUrl} className="flex items-center gap-1.5">
              <input
                type="url"
                value={backendInput}
                onChange={(e) => setBackendInput(e.target.value)}
                placeholder={DEFAULT_PRODUCTION_URL}
                className="w-60 rounded border border-[rgba(198,160,82,0.26)] bg-[#080909] px-2 py-1 font-mono text-[11px] text-[#F4F0E7] focus:border-[#C6A052] focus:outline-none"
              />
              <button
                type="submit"
                className="rounded bg-[#C6A052] px-2.5 py-1 font-semibold text-[#080909] hover:bg-[#E4C783]"
              >
                Apply
              </button>
              <button
                type="button"
                onClick={() => setEditingBackend(false)}
                className="rounded border border-[rgba(198,160,82,0.20)] px-2 py-1 text-[#A6A39B] hover:text-[#F4F0E7]"
              >
                Cancel
              </button>
            </form>
          ) : (
            <>
              <span
                className={`inline-flex items-center gap-1.5 font-mono ${
                  health?.ok ? 'text-[#34D399]' : 'text-[#E4C783]'
                }`}
              >
                {health?.ok ? <Activity className="h-3 w-3" /> : <ShieldAlert className="h-3 w-3" />}
                <span>
                  {health?.ok
                    ? `Connected · ${health.latencyMs ?? 0}ms`
                    : health
                    ? 'Offline · Local Fallback'
                    : 'Connecting...'}
                </span>
              </span>
              <button
                type="button"
                onClick={() => setDiagnosticsOpen(true)}
                className="rounded border border-[rgba(198,160,82,0.20)] px-2 py-0.5 font-mono text-[10px] text-[#A6A39B] hover:border-[#C6A052] hover:text-[#E4C783]"
              >
                Updates & Diagnostics
              </button>
              <button
                type="button"
                onClick={() => setEditingBackend(true)}
                className="rounded border border-[rgba(198,160,82,0.20)] px-2 py-0.5 font-mono text-[10px] text-[#A6A39B] hover:border-[#C6A052] hover:text-[#F4F0E7]"
              >
                Backend URL
              </button>
              <button
                type="button"
                disabled={checkingHealth}
                onClick={probeBackend}
                className="inline-flex items-center gap-1 rounded border border-[rgba(198,160,82,0.20)] px-2 py-0.5 text-[10px] text-[#A6A39B] hover:border-[#C6A052] hover:text-[#E4C783]"
              >
                <RefreshCw className={`h-2.5 w-2.5 ${checkingHealth ? 'animate-spin' : ''}`} />
                <span>Reconnect</span>
              </button>
              {firebaseUser && (
                <button
                  type="button"
                  onClick={() => signOutFirebase().catch(() => undefined)}
                  className="inline-flex items-center gap-1 rounded border border-[rgba(198,160,82,0.20)] px-2 py-0.5 text-[10px] text-[#A6A39B] hover:border-[#C95B5B]/50 hover:text-[#E8A3A3]"
                >
                  <LogOut className="h-2.5 w-2.5" />
                  <span>Sign Out</span>
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {diagnosticsOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-xl rounded-xl border border-[rgba(198,160,82,0.28)] bg-[#101112] p-6 text-[#F4F0E7] shadow-[0_24px_80px_rgba(0,0,0,0.75)]">
            <div className="mb-4 flex items-center justify-between border-b border-[rgba(198,160,82,0.18)] pb-3">
              <div>
                <h2 className="font-display text-base font-semibold text-[#F4F0E7]">
                  IRNIX CAPITAL · Updates & Diagnostics
                </h2>
                <p className="text-xs text-[#A6A39B]">
                  Runtime telemetry, server connectivity, and signed release verification
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDiagnosticsOpen(false)}
                className="rounded-lg border border-[rgba(198,160,82,0.20)] p-1.5 text-[#A6A39B] hover:text-[#F4F0E7]"
                aria-label="Close diagnostics"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 text-xs">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-[rgba(198,160,82,0.18)] bg-[#171819] p-3">
                  <p className="font-mono text-[10px] uppercase tracking-wider text-[#C6A052]">Installed Build</p>
                  <p className="mt-1 font-mono text-sm font-semibold text-[#F4F0E7]">
                    v{runtimeInfo.version} ({runtimeInfo.platform}/{runtimeInfo.arch})
                  </p>
                  <p className="mt-1 text-[11px] text-[#A6A39B]">
                    {runtimeInfo.isPackaged ? 'Packaged Electron Binary' : 'Workspace / Unpackaged Runtime'}
                  </p>
                </div>

                <div className="rounded-xl border border-[rgba(198,160,82,0.18)] bg-[#171819] p-3">
                  <p className="font-mono text-[10px] uppercase tracking-wider text-[#C6A052]">Backend & Offline Mode</p>
                  <p className={`mt-1 font-mono text-sm font-semibold ${health?.ok ? 'text-[#34D399]' : 'text-[#E4C783]'}`}>
                    {health?.ok ? `Online · ${health.latencyMs ?? 0}ms` : 'Offline · Local SQLite + Ollama Fallback'}
                  </p>
                  <p className="mt-1 truncate font-mono text-[11px] text-[#A6A39B]">
                    {getEffectiveBackendOrigin() || DEFAULT_PRODUCTION_URL}
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-[rgba(198,160,82,0.18)] bg-[#171819] p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="h-4 w-4 text-[#C6A052]" />
                    <span className="font-semibold text-[#F4F0E7]">Account & License Status</span>
                  </div>
                  <span
                    className={`rounded border px-2 py-0.5 font-mono text-[10px] ${
                      capitalEntitlement?.status === 'active'
                        ? 'border-[#34D399]/35 bg-[#34D399]/10 text-[#34D399]'
                        : 'border-[rgba(198,160,82,0.20)] bg-[#080909] text-[#A6A39B]'
                    }`}
                  >
                    {capitalEntitlement?.status === 'active'
                      ? `ACTIVE (${capitalEntitlement.source})`
                      : firebaseUser
                      ? 'NOT ACTIVATED'
                      : 'SIGNED OUT'}
                  </span>
                </div>
                <p className="mt-1.5 text-[#A6A39B]">
                  {firebaseUser
                    ? `Signed in as ${firebaseUser.email || firebaseUser.uid}.`
                    : 'Sign in with your IRNIX SHUT account to sync license entitlements and workspaces.'}
                </p>
              </div>

              <div className="rounded-xl border border-[rgba(198,160,82,0.18)] bg-[#171819] p-3.5">
                <div className="mb-2 flex items-center justify-between">
                  <span className="font-semibold text-[#F4F0E7]">Release Update Check</span>
                  <button
                    type="button"
                    disabled={checkingUpdates}
                    onClick={checkCapitalUpdates}
                    className="inline-flex items-center gap-1 rounded border border-[rgba(198,160,82,0.24)] px-2.5 py-1 font-mono text-[11px] text-[#F4F0E7] hover:border-[#C6A052] hover:text-[#E4C783]"
                  >
                    <RefreshCw className={`h-3 w-3 ${checkingUpdates ? 'animate-spin text-[#C6A052]' : ''}`} />
                    <span>{checkingUpdates ? 'Checking...' : 'Check for Updates'}</span>
                  </button>
                </div>

                {updateError ? (
                  <p className="text-[#E8A3A3]">{updateError}</p>
                ) : capitalRelease ? (
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="h-4 w-4 text-[#34D399]" />
                      <span className="font-mono text-[#F4F0E7]">
                        {hasNewerCapitalBuild
                          ? `Update Available: v${capitalRelease.version} (build ${capitalRelease.buildNumber})`
                          : `Up to Date: v${capitalRelease.version} (build ${capitalRelease.buildNumber})`}
                      </span>
                    </div>
                    <p className="text-[#A6A39B]">{capitalRelease.changelog}</p>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#A6A39B]">
                      <span>Status: {formatDownloadStatusLabel(capitalRelease.downloadStatus)}</span>
                      {capitalRelease.sha256 && (
                        <span className="truncate font-mono">SHA-256: {capitalRelease.sha256.slice(0, 16)}…</span>
                      )}
                    </div>
                    {capitalRelease.downloadUrl && (
                      <button
                        type="button"
                        onClick={() => openExternal(capitalRelease.downloadUrl!)}
                        className="mt-1 inline-flex items-center gap-1.5 rounded-lg bg-[#C6A052] px-3 py-1.5 font-semibold text-[#080909] hover:bg-[#E4C783]"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>Open Official Release Download</span>
                      </button>
                    )}
                  </div>
                ) : (
                  <p className="text-[#A6A39B]">Click Check for Updates to query the live release catalog.</p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );

  if (!authResolved) {
    return (
      <div className="flex min-h-screen flex-col bg-[#080909] text-[#F4F0E7]">
        {desktopStatusBar}
        <div className="flex flex-1 items-center justify-center text-xs text-[#A6A39B]">
          <div className="flex items-center gap-2.5 rounded-xl border border-[rgba(198,160,82,0.20)] bg-[#101112] px-6 py-4">
            <RefreshCw className="h-4 w-4 animate-spin text-[#C6A052]" />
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
        onReturnWebsite={() => openExternal(getEffectiveBackendOrigin() || DEFAULT_PRODUCTION_URL)}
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
      onReturnWebsite={() => openExternal(getEffectiveBackendOrigin() || DEFAULT_PRODUCTION_URL)}
    />
  );
}

createRoot(document.getElementById('root')!).render(<DesktopCapitalRoot />);

