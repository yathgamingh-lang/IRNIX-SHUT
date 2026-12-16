import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Archive,
  CheckCircle2,
  Gauge,
  KeyRound,
  Layers,
  LayoutDashboard,
  Minimize2,
  Sliders,
  Wrench,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { AuthGateScreen } from '../../../src/components/AuthGateScreen';
import { BrandLogo } from '../../../src/components/BrandLogo';
import { signOutFirebase, subscribeFirebaseAuth } from '../../../src/core/firebaseClient';
import { ActivationAndSettingsView } from './components/ActivationAndSettingsView';
import { BackupRecoveryView } from './components/BackupRecoveryView';
import { ControlCenterView } from './components/ControlCenterView';
import { DesktopWorkspaceView } from './components/DesktopWorkspaceView';
import { PerformanceView } from './components/PerformanceView';
import { RainmeterView } from './components/RainmeterView';
import { WindhawkView } from './components/WindhawkView';
import type {
  ActivationStatus,
  BackupManifest,
  BottleneckIndicator,
  CleanupResult,
  CompatibilityReport,
  LauncherAppItem,
  OsPreferences,
  OsSectionId,
  RainmeterStatus,
  RuntimeInfo,
  SettingsShortcutInfo,
  SystemTelemetry,
  TempScanPreview,
  WindhawkStatus,
} from './types';

const FALLBACK_PREFS: OsPreferences = {
  schemaVersion: 1,
  dockPosition: 'bottom',
  dockAutoHide: false,
  dockPinnedIds: [
    'explorer-this-pc',
    'explorer-documents',
    'explorer-downloads',
    'ms-windows-update',
    'irnix-control-center',
    'irnix-windhawk',
    'irnix-rainmeter',
    'irnix-backup',
  ],
  wallpaperPreset: 'obsidian-grid',
  customWallpaperPath: null,
  accentTone: 'gold',
  compactDensity: false,
  showDesktopWidgets: true,
  backendUrl: 'https://irnix-shut.onrender.com',
  launchAtLogin: false,
  lastBackupId: null,
  updatedAt: new Date().toISOString(),
};

const NAV_ITEMS: Array<{ id: OsSectionId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'desktop', label: 'Desktop & Launcher', icon: LayoutDashboard },
  { id: 'control-center', label: 'Control Center', icon: Sliders },
  { id: 'windhawk', label: 'IRNIX TE / Windhawk', icon: Wrench },
  { id: 'rainmeter', label: 'Rainmeter Studio', icon: Layers },
  { id: 'performance', label: 'Performance Engine', icon: Gauge },
  { id: 'backup', label: 'Backup & Recovery', icon: Archive },
  { id: 'activation', label: 'Activation & Account', icon: KeyRound },
];

export const App: React.FC = () => {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [section, setSection] = useState<OsSectionId>('desktop');
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [runtime, setRuntime] = useState<RuntimeInfo | null>(null);
  const [compat, setCompat] = useState<CompatibilityReport | null>(null);
  const [preferences, setPreferences] = useState<OsPreferences>(FALLBACK_PREFS);
  const [wallpaperDataUrl, setWallpaperDataUrl] = useState<string | null>(null);
  const [launcherItems, setLauncherItems] = useState<LauncherAppItem[]>([]);
  const [telemetry, setTelemetry] = useState<SystemTelemetry | null>(null);
  const [shortcuts, setShortcuts] = useState<SettingsShortcutInfo[]>([]);
  const [windhawk, setWindhawk] = useState<WindhawkStatus | null>(null);
  const [rainmeter, setRainmeter] = useState<RainmeterStatus | null>(null);
  const [bottlenecks, setBottlenecks] = useState<BottleneckIndicator[]>([]);
  const [tempPreview, setTempPreview] = useState<TempScanPreview | null>(null);
  const [lastCleanup, setLastCleanup] = useState<CleanupResult | null>(null);
  const [backups, setBackups] = useState<BackupManifest[]>([]);
  const [activation, setActivation] = useState<ActivationStatus | null>(null);

  const bridge = window.irnixOs;

  const notify = useCallback((kind: 'ok' | 'err', text: string) => {
    setToast({ kind, text });
  }, []);

  useEffect(() => {
    const unsub = subscribeFirebaseAuth((nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  const loadWorkspaceData = useCallback(async () => {
    if (!bridge) return;
    setBusy(true);
    try {
      const [
        rt,
        comp,
        prefs,
        wall,
        catalog,
        sc,
        wh,
        rm,
        perf,
        bkList,
        act,
      ] = await Promise.all([
        bridge.getRuntimeInfo(),
        bridge.getCompatibility(),
        bridge.getPreferences(),
        bridge.loadWallpaperPreview(),
        bridge.getLauncherCatalog(),
        bridge.getSettingsShortcuts(),
        bridge.getWindhawkStatus(),
        bridge.getRainmeterStatus(),
        bridge.analyzePerformance(),
        bridge.listBackups(),
        bridge.getActivationStatus(true),
      ]);
      setRuntime(rt);
      setCompat(comp);
      setPreferences(prefs);
      setWallpaperDataUrl(wall);
      setLauncherItems(catalog);
      setShortcuts(sc);
      setWindhawk(wh);
      setRainmeter(rm);
      setTelemetry(perf.telemetry);
      setTempPreview(perf.tempPreview);
      setBottlenecks(perf.bottlenecks);
      setBackups(bkList);
      setActivation(act);
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Unable to load IRNIX OS runtime state.');
    } finally {
      setBusy(false);
    }
  }, [bridge, notify]);

  useEffect(() => {
    if (user && bridge) {
      void loadWorkspaceData();
    }
  }, [user, bridge, loadWorkspaceData]);

  if (!authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#080909] font-mono text-xs text-[#A6A39B]">
        Initializing IRNIX OS session...
      </div>
    );
  }

  if (!user) {
    return (
      <AuthGateScreen
        productName="IRNIX OS · Windows"
        desktopStatusBar={
          !bridge ? (
            <div className="border-b border-[#C6A052]/20 bg-[#101112] px-4 py-2 text-center font-mono text-[11px] text-[#A6A39B]">
              Web Preview Shell · Electron native Windows APIs activate inside the desktop app.
            </div>
          ) : null
        }
      />
    );
  }

  return (
    <div className="flex min-h-screen bg-[#080909] text-[#F4F0E7]">
      {/* Sidebar */}
      <aside className="flex w-64 shrink-0 flex-col border-r border-[#C6A052]/20 bg-[#101112]">
        <div className="flex items-center gap-3 border-b border-[#C6A052]/20 px-5 py-4">
          <BrandLogo size={32} />
          <div>
            <div className="font-mono text-[10px] tracking-[0.18em] text-[#C6A052] uppercase">
              IRNIX SHUT
            </div>
            <div className="font-display text-base font-bold tracking-tight text-[#F4F0E7]">IRNIX OS</div>
          </div>
        </div>

        <nav className="flex-1 space-y-1 p-3" aria-label="IRNIX OS Workspace">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-xs font-semibold transition-colors ${
                  active
                    ? 'border border-[#C6A052]/25 bg-[#C6A052]/12 text-[#E4C783]'
                    : 'border border-transparent text-[#A6A39B] hover:bg-[#171819] hover:text-[#F4F0E7]'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-[#C6A052]/20 p-3">
          <button
            type="button"
            onClick={async () => {
              if (!bridge) {
                notify('err', 'Window tray minimize is available in the Electron desktop build.');
                return;
              }
              const res = await bridge.returnToWindowsDesktop();
              notify(res.ok ? 'ok' : 'err', res.message);
            }}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#C6A052]/25 bg-[#080909] px-3 py-2 text-xs font-semibold text-[#F4F0E7] transition-colors hover:border-[#C6A052]/55 hover:bg-[#171819]"
          >
            <Minimize2 className="h-3.5 w-3.5 text-[#C6A052]" />
            <span>Return to Windows Desktop</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#C6A052]/20 bg-[#101112]/80 px-6 py-3">
          <div className="font-mono text-xs text-[#A6A39B] tabular-nums">
            {compat
              ? `${compat.osFamily}${compat.buildNumber ? ` · Build ${compat.buildNumber}` : ''} · ${compat.arch}`
              : 'Web Preview Mode'}
          </div>
          <div className="flex items-center gap-4 text-xs">
            <span className="font-mono text-[#F4F0E7]/85">{user.email}</span>
            <span
              className={`font-mono text-[11px] font-semibold ${
                activation?.active ? 'text-[#34D399]' : 'text-[#E4C783]'
              }`}
            >
              {activation?.active ? 'LICENSE ACTIVE' : 'UNACTIVATED'}
            </span>
          </div>
        </header>

        <main className={`flex-1 overflow-y-auto ${preferences.compactDensity ? 'p-4' : 'p-6'}`}>
          {!bridge && (
            <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-[#C6A052]/30 bg-[#C6A052]/10 p-3.5 text-xs text-[#F4F0E7]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#E4C783]" />
              <span>
                Running outside Electron preload sandbox. Windows hardware telemetry, Windhawk/Rainmeter management, temp cleanup, and encrypted backups activate inside the IRNIX OS Windows desktop executable.
              </span>
            </div>
          )}

          {compat?.fallbackMode && compat.fallbackReason && (
            <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-[#C6A052]/25 bg-[#101112] p-3.5 text-xs text-[#F4F0E7]/90">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#C6A052]" />
              <span>{compat.fallbackReason}</span>
            </div>
          )}

          {toast && (
            <div
              className={`mb-5 flex items-center justify-between gap-3 rounded-xl border p-3.5 text-xs ${
                toast.kind === 'ok'
                  ? 'border-[#34D399]/35 bg-[#34D399]/10 text-[#F4F0E7]'
                  : 'border-[#C95B5B]/40 bg-[#C95B5B]/10 text-[#E8A3A3]'
              }`}
            >
              <div className="flex items-center gap-2">
                {toast.kind === 'ok' ? (
                  <CheckCircle2 className="h-4 w-4 text-[#34D399]" />
                ) : (
                  <AlertCircle className="h-4 w-4 text-[#E8A3A3]" />
                )}
                <span>{toast.text}</span>
              </div>
              <button
                type="button"
                onClick={() => setToast(null)}
                className="font-mono text-[11px] text-[#A6A39B] hover:text-[#F4F0E7]"
              >
                Dismiss
              </button>
            </div>
          )}

          {section === 'desktop' && (
            <DesktopWorkspaceView
              compat={compat}
              telemetry={telemetry}
              preferences={preferences}
              wallpaperDataUrl={wallpaperDataUrl}
              launcherItems={launcherItems}
              onNavigateSection={setSection}
              onUpdatePreferences={async (patch) => {
                if (!bridge) {
                  setPreferences((p) => ({ ...p, ...patch }));
                  return;
                }
                const next = await bridge.updatePreferences(patch);
                setPreferences(next);
                setWallpaperDataUrl(await bridge.loadWallpaperPreview());
                notify('ok', 'IRNIX OS workspace preferences saved.');
              }}
              onResetPreferences={async () => {
                if (!bridge) {
                  setPreferences(FALLBACK_PREFS);
                  return;
                }
                const next = await bridge.resetPreferences();
                setPreferences(next);
                setWallpaperDataUrl(null);
                notify('ok', 'Workspace preferences reset to defaults.');
              }}
              onPickWallpaper={async () => {
                if (!bridge) return;
                const res = await bridge.pickCustomWallpaper();
                if (res.ok && res.preferences) {
                  setPreferences(res.preferences);
                  setWallpaperDataUrl(await bridge.loadWallpaperPreview());
                  notify('ok', 'Custom wallpaper updated.');
                }
              }}
              onOpenExplorer={async (folderKey) => {
                if (!bridge) return;
                const res = await bridge.openExplorerFolder(folderKey);
                notify(res.ok ? 'ok' : 'err', res.message);
              }}
              onLaunchApp={async (appKey) => {
                if (!bridge) return;
                const res = await bridge.launchAllowlistedApp(appKey);
                notify(res.ok ? 'ok' : 'err', res.message);
              }}
              onLaunchShortcut={async (shortcutPath) => {
                if (!bridge) return;
                const res = await bridge.launchDiscoveredShortcut(shortcutPath);
                notify(res.ok ? 'ok' : 'err', res.message);
              }}
              onOpenSettings={async (key) => {
                if (!bridge) return;
                const res = await bridge.openSettingsShortcut(key);
                notify(res.ok ? 'ok' : 'err', res.message);
              }}
            />
          )}

          {section === 'control-center' && (
            <ControlCenterView
              compat={compat}
              telemetry={telemetry}
              shortcuts={shortcuts}
              busy={busy}
              onRefresh={async () => {
                if (!bridge) return;
                setBusy(true);
                try {
                  setTelemetry(await bridge.getTelemetry());
                  notify('ok', 'Control Center telemetry updated.');
                } finally {
                  setBusy(false);
                }
              }}
              onOpenShortcut={async (key) => {
                if (!bridge) return;
                const res = await bridge.openSettingsShortcut(key);
                notify(res.ok ? 'ok' : 'err', res.message);
              }}
            />
          )}

          {section === 'windhawk' && (
            <WindhawkView
              status={windhawk}
              busy={busy}
              onRefresh={async () => {
                if (!bridge) return;
                setBusy(true);
                try {
                  setWindhawk(await bridge.getWindhawkStatus());
                } finally {
                  setBusy(false);
                }
              }}
              onLaunch={async () => {
                if (!bridge) return;
                const res = await bridge.launchWindhawk();
                notify(res.ok ? 'ok' : 'err', res.message);
              }}
              onBackupConfig={async () => {
                if (!bridge) return;
                const manifest = await bridge.createBackup('IRNIX TE / Windhawk Config Backup', true);
                setBackups(await bridge.listBackups());
                notify('ok', `Created backup "${manifest.label}" (${manifest.totalFiles} files).`);
              }}
              onToggleMod={async (modId, enable) => {
                if (!bridge) return;
                setBusy(true);
                try {
                  const res = await bridge.setWindhawkModEnabled(modId, enable, true);
                  notify(res.ok ? 'ok' : 'err', res.message);
                  setWindhawk(await bridge.getWindhawkStatus());
                  setBackups(await bridge.listBackups());
                } finally {
                  setBusy(false);
                }
              }}
              onUninstallMod={async (modId) => {
                if (!bridge) return;
                setBusy(true);
                try {
                  const res = await bridge.uninstallWindhawkMod(modId, true);
                  notify(res.ok ? 'ok' : 'err', res.message);
                  setWindhawk(await bridge.getWindhawkStatus());
                  setBackups(await bridge.listBackups());
                } finally {
                  setBusy(false);
                }
              }}
            />
          )}

          {section === 'rainmeter' && (
            <RainmeterView
              status={rainmeter}
              busy={busy}
              onRefresh={async () => {
                if (!bridge) return;
                setBusy(true);
                try {
                  setRainmeter(await bridge.getRainmeterStatus());
                } finally {
                  setBusy(false);
                }
              }}
              onLaunch={async () => {
                if (!bridge) return;
                const res = await bridge.launchRainmeter();
                notify(res.ok ? 'ok' : 'err', res.message);
              }}
              onBackupConfig={async () => {
                if (!bridge) return;
                const manifest = await bridge.createBackup('Rainmeter Configuration Backup', true);
                setBackups(await bridge.listBackups());
                notify('ok', `Created backup "${manifest.label}" (${manifest.totalFiles} files).`);
              }}
              onControlSkin={async (action, configPath, iniFile) => {
                if (!bridge) return;
                setBusy(true);
                try {
                  const res = await bridge.controlRainmeterSkin(action, configPath, iniFile, true);
                  notify(res.ok ? 'ok' : 'err', res.message);
                  setRainmeter(await bridge.getRainmeterStatus());
                } finally {
                  setBusy(false);
                }
              }}
            />
          )}

          {section === 'performance' && (
            <PerformanceView
              bottlenecks={bottlenecks}
              tempPreview={tempPreview}
              lastCleanup={lastCleanup}
              busy={busy}
              onRefreshAnalysis={async () => {
                if (!bridge) return;
                setBusy(true);
                try {
                  const perf = await bridge.analyzePerformance();
                  setTelemetry(perf.telemetry);
                  setTempPreview(perf.tempPreview);
                  setBottlenecks(perf.bottlenecks);
                  notify('ok', 'Performance telemetry recalculated.');
                } finally {
                  setBusy(false);
                }
              }}
              onScanTemp={async () => {
                if (!bridge) return;
                setBusy(true);
                try {
                  const preview = await bridge.scanTempPreview();
                  setTempPreview(preview);
                  notify('ok', `Scanned ${preview.totalFiles} user Temp file(s).`);
                } finally {
                  setBusy(false);
                }
              }}
              onExecuteCleanup={async () => {
                if (!bridge) return;
                setBusy(true);
                try {
                  const res = await bridge.executeTempCleanup(
                    tempPreview ? tempPreview.files.map((f) => f.path) : null,
                    true
                  );
                  setLastCleanup(res);
                  const perf = await bridge.analyzePerformance();
                  setTempPreview(perf.tempPreview);
                  setBottlenecks(perf.bottlenecks);
                  notify(res.ok ? 'ok' : 'err', res.message);
                } finally {
                  setBusy(false);
                }
              }}
            />
          )}

          {section === 'backup' && (
            <BackupRecoveryView
              backups={backups}
              busy={busy}
              onCreateBackup={async (label, includeCustomization) => {
                if (!bridge) return;
                setBusy(true);
                try {
                  const m = await bridge.createBackup(label, includeCustomization);
                  setBackups(await bridge.listBackups());
                  notify('ok', `Created backup "${m.label}" with ${m.totalFiles} file(s).`);
                } finally {
                  setBusy(false);
                }
              }}
              onVerifyBackup={async (backupId) => {
                if (!bridge) {
                  return {
                    backupId,
                    valid: false,
                    checkedFiles: 0,
                    mismatchedFiles: [],
                    missingFiles: [],
                    message: 'Requires Electron desktop mode.',
                  };
                }
                return bridge.verifyBackup(backupId);
              }}
              onPreviewRestore={async (backupId) => {
                if (!bridge) return null;
                return bridge.previewRestore(backupId);
              }}
              onRestoreBackup={async (backupId) => {
                if (!bridge) {
                  return {
                    ok: false,
                    backupId,
                    preRestoreBackupId: null,
                    restoredCount: 0,
                    rolledBack: false,
                    rollbackDetails: null,
                    errors: ['Requires Electron runtime.'],
                    message: 'Restore requires Electron runtime.',
                  };
                }
                setBusy(true);
                try {
                  const res = await bridge.restoreBackup(backupId, true);
                  setBackups(await bridge.listBackups());
                  setPreferences(await bridge.getPreferences());
                  notify(res.ok ? 'ok' : 'err', res.message);
                  return res;
                } finally {
                  setBusy(false);
                }
              }}
            />
          )}

          {section === 'activation' && (
            <ActivationAndSettingsView
              user={user}
              runtime={runtime}
              preferences={preferences}
              activation={activation}
              busy={busy}
              onUpdateBackendUrl={async (url) => {
                if (!bridge) return;
                const next = await bridge.updatePreferences({ backendUrl: url });
                setPreferences(next);
                setActivation(await bridge.getActivationStatus(true));
                notify('ok', `Backend URL updated to ${next.backendUrl}`);
              }}
              onStartActivation={async () => {
                if (!bridge) return;
                setBusy(true);
                try {
                  const st = await bridge.startActivationSession();
                  setActivation(st);
                  notify(st.status === 'error' || st.status === 'offline' ? 'err' : 'ok', st.message);
                } finally {
                  setBusy(false);
                }
              }}
              onPollActivation={async () => {
                if (!bridge) return;
                setBusy(true);
                try {
                  const st = await bridge.pollActivationSession();
                  setActivation(st);
                  notify(st.active ? 'ok' : 'err', st.message);
                } finally {
                  setBusy(false);
                }
              }}
              onRefreshActivation={async () => {
                if (!bridge) return;
                setBusy(true);
                try {
                  const st = await bridge.getActivationStatus(true);
                  setActivation(st);
                  notify(st.active ? 'ok' : 'err', st.message);
                } finally {
                  setBusy(false);
                }
              }}
              onRevokeActivation={async () => {
                if (!bridge) return;
                setBusy(true);
                try {
                  const st = await bridge.revokeActivation(true);
                  setActivation(st);
                  notify('ok', st.message);
                } finally {
                  setBusy(false);
                }
              }}
              onSignOut={async () => {
                await signOutFirebase();
              }}
              onOpenWebsitePortal={async () => {
                if (!bridge) return;
                await bridge.openExternalSafeUrl(preferences.backendUrl);
              }}
            />
          )}
        </main>
      </div>
    </div>
  );
};

export default App;
