import type {
  ActivationStatus,
  BackupManifest,
  BackupVerifyResult,
  BottleneckIndicator,
  CleanupResult,
  CompatibilityReport,
  LauncherAppItem,
  OsPreferences,
  RainmeterActionResult,
  RainmeterStatus,
  RestorePreview,
  RestoreResult,
  SystemTelemetry,
  TempScanPreview,
  WindhawkActionResult,
  WindhawkStatus,
} from '../electron/modules/types';

export type OsSectionId =
  | 'desktop'
  | 'windhawk'
  | 'rainmeter'
  | 'control-center'
  | 'performance'
  | 'backup'
  | 'activation';

export interface RuntimeInfo {
  appName: string;
  version: string;
  platform: string;
  arch: string;
  isPackaged: boolean;
  userDataDir: string;
  trayAvailable: boolean;
}

export interface SettingsShortcutInfo {
  key: string;
  label: string;
  uri: string;
  description: string;
}

export interface IrnixOsBridge {
  getRuntimeInfo(): Promise<RuntimeInfo>;
  getCompatibility(): Promise<CompatibilityReport>;
  returnToWindowsDesktop(): Promise<{ ok: boolean; mode?: string; message: string }>;

  getPreferences(): Promise<OsPreferences>;
  updatePreferences(patch: Partial<OsPreferences>): Promise<OsPreferences>;
  resetPreferences(): Promise<OsPreferences>;
  pickCustomWallpaper(): Promise<{ ok: boolean; canceled: boolean; preferences?: OsPreferences }>;
  loadWallpaperPreview(): Promise<string | null>;

  getLauncherCatalog(): Promise<LauncherAppItem[]>;
  openExplorerFolder(folderKey: string): Promise<{ ok: boolean; message: string; path?: string }>;
  launchAllowlistedApp(appKey: string): Promise<{ ok: boolean; message: string }>;
  launchDiscoveredShortcut(shortcutPath: string): Promise<{ ok: boolean; message: string }>;

  getTelemetry(): Promise<SystemTelemetry>;
  getSettingsShortcuts(): Promise<SettingsShortcutInfo[]>;
  openSettingsShortcut(shortcutKey: string): Promise<{ ok: boolean; message: string; uri?: string }>;

  getWindhawkStatus(): Promise<WindhawkStatus>;
  setWindhawkModEnabled(modId: string, enabled: boolean, confirmed: boolean): Promise<WindhawkActionResult>;
  uninstallWindhawkMod(modId: string, confirmed: boolean): Promise<WindhawkActionResult>;
  launchWindhawk(): Promise<WindhawkActionResult>;

  getRainmeterStatus(): Promise<RainmeterStatus>;
  controlRainmeterSkin(
    action: 'activate' | 'deactivate' | 'refresh',
    configPath: string,
    iniFile: string | undefined,
    confirmed: boolean
  ): Promise<RainmeterActionResult>;
  launchRainmeter(): Promise<RainmeterActionResult>;

  analyzePerformance(): Promise<{
    telemetry: SystemTelemetry;
    tempPreview: TempScanPreview;
    bottlenecks: BottleneckIndicator[];
  }>;
  scanTempPreview(): Promise<TempScanPreview>;
  executeTempCleanup(paths: string[] | null, confirmed: boolean): Promise<CleanupResult>;

  listBackups(): Promise<BackupManifest[]>;
  createBackup(label: string, includeCustomization?: boolean): Promise<BackupManifest>;
  verifyBackup(backupId: string): Promise<BackupVerifyResult>;
  previewRestore(backupId: string): Promise<RestorePreview | null>;
  restoreBackup(backupId: string, confirmed: boolean): Promise<RestoreResult>;

  getActivationStatus(verifyRemote?: boolean): Promise<ActivationStatus>;
  startActivationSession(): Promise<ActivationStatus>;
  pollActivationSession(): Promise<ActivationStatus>;
  revokeActivation(confirmed: boolean, reason?: string): Promise<ActivationStatus>;

  openExternalSafeUrl(url: string): Promise<{ ok: boolean; message?: string }>;
}

declare global {
  interface Window {
    irnixOs?: IrnixOsBridge;
  }
}

export type {
  ActivationStatus,
  BackupManifest,
  BackupVerifyResult,
  BottleneckIndicator,
  CleanupResult,
  CompatibilityReport,
  LauncherAppItem,
  OsPreferences,
  RainmeterActionResult,
  RainmeterStatus,
  RestorePreview,
  RestoreResult,
  SystemTelemetry,
  TempScanPreview,
  WindhawkActionResult,
  WindhawkStatus,
};
