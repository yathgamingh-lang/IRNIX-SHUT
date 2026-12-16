export type RiskLevel = 'LOW' | 'MEDIUM' | 'HIGH';

export type DockPosition = 'bottom' | 'left' | 'right';
export type AccentTone = 'gold' | 'crimson' | 'steel';
export type WallpaperPresetId =
  | 'obsidian-grid'
  | 'champagne-gold'
  | 'crimson-sector'
  | 'carbon-monolith';

export interface OsPreferences {
  schemaVersion: number;
  dockPosition: DockPosition;
  dockAutoHide: boolean;
  dockPinnedIds: string[];
  wallpaperPreset: WallpaperPresetId;
  customWallpaperPath: string | null;
  accentTone: AccentTone;
  compactDensity: boolean;
  showDesktopWidgets: boolean;
  backendUrl: string;
  launchAtLogin: boolean;
  lastBackupId: string | null;
  updatedAt: string;
}

export interface CommandResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  timedOut?: boolean;
  error?: string;
}

export interface CommandRunner {
  exec(
    file: string,
    args: string[],
    options?: { timeoutMs?: number; cwd?: string }
  ): Promise<CommandResult>;
}

export interface CompatibilityReport {
  platform: NodeJS.Platform;
  arch: string;
  isWindows: boolean;
  osFamily: 'Windows 11' | 'Windows 10' | 'Unsupported Windows' | 'Non-Windows Host';
  buildNumber: number | null;
  releaseId: string | null;
  edition: string | null;
  supported: boolean;
  isAdmin: boolean | null;
  fallbackMode: boolean;
  fallbackReason: string | null;
  checkedAt: string;
}

export interface DiskTelemetry {
  drive: string;
  label: string;
  filesystem: string | null;
  totalBytes: number;
  freeBytes: number;
  usedBytes: number;
  usedPercent: number;
}

export interface ProcessTelemetry {
  pid: number;
  name: string;
  cpuSeconds: number | null;
  memoryMb: number;
}

export interface StartupAppEntry {
  name: string;
  command: string;
  location: string;
  user: string | null;
}

export interface NetworkInterfaceTelemetry {
  name: string;
  ipv4: string | null;
  ipv6: string | null;
  mac: string | null;
  internal: boolean;
}

export interface BatteryTelemetry {
  present: boolean;
  chargePercent: number | null;
  status: string | null;
  estimatedRunMinutes: number | null;
  unavailableReason: string | null;
}

export interface SystemTelemetry {
  collectedAt: string;
  isWindows: boolean;
  hostname: string;
  platform: NodeJS.Platform;
  arch: string;
  osCaption: string | null;
  osVersion: string | null;
  osBuild: number | null;
  uptimeSeconds: number;
  isAdmin: boolean | null;
  cpuModel: string;
  cpuCores: number;
  cpuUsagePercent: number | null;
  cpuUnavailableReason: string | null;
  ramTotalBytes: number;
  ramUsedBytes: number;
  ramFreeBytes: number;
  ramUsedPercent: number;
  gpuName: string | null;
  gpuDriverVersion: string | null;
  gpuUnavailableReason: string | null;
  disks: DiskTelemetry[];
  disksUnavailableReason: string | null;
  processes: ProcessTelemetry[];
  processesUnavailableReason: string | null;
  startupApps: StartupAppEntry[];
  startupUnavailableReason: string | null;
  battery: BatteryTelemetry;
  networkInterfaces: NetworkInterfaceTelemetry[];
}

export interface WindhawkCapability {
  operation: string;
  supported: boolean;
  detail: string;
}

export interface WindhawkMod {
  id: string;
  name: string;
  version: string | null;
  author: string | null;
  description: string | null;
  enabled: boolean;
  sourcePath: string;
  lastModifiedAt: string | null;
}

export interface WindhawkStatus {
  checkedAt: string;
  isWindows: boolean;
  installed: boolean;
  version: string | null;
  executablePath: string | null;
  dataDir: string | null;
  modsDir: string | null;
  mods: WindhawkMod[];
  capabilities: WindhawkCapability[];
  statusMessage: string;
}

export interface WindhawkActionResult {
  ok: boolean;
  action: 'enable' | 'disable' | 'uninstall' | 'launch' | 'backup';
  modId?: string;
  requiresConfirmation?: boolean;
  backupCreatedId?: string | null;
  message: string;
}

export interface RainmeterSkin {
  configPath: string;
  iniFile: string;
  skinFolder: string;
  variantName: string;
  active: boolean;
  fullPath: string;
}

export interface RainmeterStatus {
  checkedAt: string;
  isWindows: boolean;
  installed: boolean;
  running: boolean;
  version: string | null;
  executablePath: string | null;
  skinsPath: string | null;
  settingsFile: string | null;
  skins: RainmeterSkin[];
  statusMessage: string;
}

export interface RainmeterActionResult {
  ok: boolean;
  action: 'activate' | 'deactivate' | 'refresh' | 'launch' | 'backup';
  configPath?: string;
  requiresConfirmation?: boolean;
  message: string;
}

export interface BottleneckIndicator {
  id: string;
  category: 'cpu' | 'memory' | 'disk' | 'startup' | 'temp' | 'backup';
  severity: 'healthy' | 'attention' | 'critical';
  title: string;
  summary: string;
  metricValue: string;
}

export interface TempFileEntry {
  path: string;
  sizeBytes: number;
  modifiedAt: string;
  category: 'user-temp' | 'windows-user-cache';
}

export interface TempScanPreview {
  previewId: string;
  scannedAt: string;
  allowedRoots: string[];
  totalFiles: number;
  totalBytes: number;
  skippedLockedOrProtected: number;
  files: TempFileEntry[];
  truncated: boolean;
  notice: string;
}

export interface CleanupResult {
  ok: boolean;
  requiresConfirmation?: boolean;
  beforeFiles: number;
  beforeBytes: number;
  deletedFiles: number;
  freedBytes: number;
  skippedCount: number;
  errors: Array<{ path: string; reason: string }>;
  afterFiles: number;
  afterBytes: number;
  message: string;
}

export interface BackupFileEntry {
  relativePath: string;
  sourcePath: string;
  category: 'irnix-preferences' | 'windhawk-settings' | 'rainmeter-settings' | 'custom';
  sizeBytes: number;
  sha256: string;
}

export interface BackupManifest {
  backupId: string;
  label: string;
  createdAt: string;
  appVersion: string;
  platform: string;
  kind: 'manual' | 'pre-restore' | 'pre-te-change' | 'pre-rainmeter-change';
  scopeDisclaimer: string;
  totalFiles: number;
  totalBytes: number;
  files: BackupFileEntry[];
}

export interface BackupVerifyResult {
  backupId: string;
  valid: boolean;
  checkedFiles: number;
  mismatchedFiles: string[];
  missingFiles: string[];
  message: string;
}

export interface RestorePreviewItem {
  relativePath: string;
  targetPath: string;
  category: BackupFileEntry['category'];
  existsCurrently: boolean;
  sizeBytes: number;
  sha256: string;
}

export interface RestorePreview {
  backupId: string;
  label: string;
  createdAt: string;
  verified: boolean;
  verifyMessage: string;
  items: RestorePreviewItem[];
  scopeDisclaimer: string;
}

export interface RestoreResult {
  ok: boolean;
  requiresConfirmation?: boolean;
  backupId: string;
  preRestoreBackupId: string | null;
  restoredCount: number;
  rolledBack: boolean;
  rollbackDetails: string | null;
  errors: string[];
  message: string;
}

export interface LauncherAppItem {
  id: string;
  name: string;
  category: 'System' | 'Utilities' | 'Customization' | 'Workspace' | 'Explorer';
  description: string;
  targetType: 'allowlisted-app' | 'explorer-folder' | 'ms-settings' | 'irnix-module' | 'discovered-shortcut';
  targetKey: string;
  pinnedDefault?: boolean;
}

export interface ActivationStatus {
  configured: boolean;
  active: boolean;
  status: 'unregistered' | 'pending' | 'active' | 'revoked' | 'offline' | 'error';
  deviceIdHash: string;
  deviceLabel: string;
  backendUrl: string;
  registeredAt: string | null;
  lastVerifiedAt: string | null;
  activationCount: number;
  sessionId: string | null;
  sessionCode: string | null;
  sessionExpiresAt: string | null;
  message: string;
  secureStorageAvailable: boolean;
}
