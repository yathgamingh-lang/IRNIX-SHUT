export type AgentId =
  | 'main'
  | 'windows'
  | 'research'
  | 'coding'
  | 'files'
  | 'voice'
  | 'document'
  | 'office'
  | 'web'
  | 'troubleshoot'
  | 'system';

export type RiskLevel = 'LOW' | 'MEDIUM' | 'HIGH';

export type ExecutionPhase =
  | 'understand'
  | 'plan'
  | 'permission_check'
  | 'execute'
  | 'result';

export interface ExecutionStageTrace {
  phase: ExecutionPhase;
  label: string;
  status: 'completed' | 'awaiting_permission' | 'blocked' | 'desktop_required' | 'failed';
  detail: string;
}

export interface AgentDefinition {
  id: AgentId;
  name: string;
  shortTitle: string;
  description: string;
  capabilities: string[];
  systemFocus: string;
  defaultRisk: RiskLevel;
}

export interface AttachmentItem {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  dataBase64?: string;
  textContent?: string;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  role: 'user' | 'assistant';
  content: string;
  agentId: AgentId;
  createdAt: string;
  attachments?: AttachmentItem[];
  sources?: Array<{ title: string; url: string }>;
  actionPlan?: PlannedAction[];
  executionTrace?: ExecutionStageTrace[];
}

export interface Conversation {
  id: string;
  title: string;
  project?: string;
  agentId: AgentId;
  updatedAt: string;
  createdAt: string;
}

export interface PlannedAction {
  id: string;
  toolName: string;
  summary: string;
  parameters: Record<string, string>;
  risk: RiskLevel;
  requiresConfirmation: boolean;
  desktopOnly: boolean;
  status: 'pending' | 'approved' | 'executed' | 'blocked' | 'rejected';
}

export interface MemoryItem {
  id: string;
  category: 'preference' | 'project' | 'instruction' | 'fact';
  content: string;
  pinned: boolean;
  createdAt: string;
}

export interface AutomationRoutine {
  id: string;
  name: string;
  triggerType: 'startup' | 'schedule' | 'voice_phrase' | 'manual';
  triggerValue: string;
  steps: string[];
  risk: RiskLevel;
  enabled: boolean;
  lastRunAt?: string | null;
}

export interface AuditLogEntry {
  id: string;
  action: string;
  agentId: AgentId;
  risk: RiskLevel;
  status: 'allowed' | 'confirmed' | 'blocked' | 'rejected' | 'emergency_stopped';
  detail: string;
  createdAt: string;
}

export type PluginCategory =
  | 'system'
  | 'developer'
  | 'research'
  | 'google'
  | 'cloud_storage'
  | 'productivity';

export interface PluginActionDef {
  id: string;
  label: string;
  description: string;
  risk: RiskLevel;
  requiresSecret?: string;
}

export interface PluginItem {
  id: string;
  name: string;
  description: string;
  version: string;
  latestVersion?: string;
  category?: PluginCategory;
  author?: string;
  platforms?: Array<'capital' | 'rivalri' | 'terminal'>;
  permissions: string[];
  installed: boolean;
  enabled: boolean;
  config?: Record<string, unknown>;
  secretKeys?: string[];
  configuredSecrets?: string[];
  requiresOAuth?: boolean;
  oauthProvider?: string | null;
  actions?: PluginActionDef[];
  lastStatus?: 'untested' | 'ok' | 'error' | 'auth_required';
  lastMessage?: string | null;
  updatedAt?: string;
}

export interface PluginLogEntry {
  id: string;
  pluginId: string;
  action: string;
  status: 'ok' | 'blocked' | 'error';
  detail: string;
  actor: string;
  createdAt: string;
}

export interface CustomAgent {
  id: string;
  name: string;
  role: string;
  description: string;
  instructions: string;
  tools: string[];
  triggers: string[];
  permissions: string[];
  riskLevel: RiskLevel;
  status: 'active' | 'paused';
  source: 'factory' | 'template' | 'imported';
  trusted: boolean;
  workflowSteps: string[];
  createdAt: string;
  updatedAt: string;
}

export interface WorkflowStepStatus {
  id: string;
  role: string;
  title: string;
  status: 'pending' | 'running' | 'done' | 'failed' | 'cancelled';
  detail: string;
}

export interface AgentRunRecord {
  id: string;
  agentId: string;
  agentName: string;
  prompt: string;
  status: 'running' | 'completed' | 'failed' | 'cancelled';
  steps: WorkflowStepStatus[];
  resultSummary: string;
  startedAt: string;
  finishedAt?: string | null;
}

export interface McpToolInfo {
  name: string;
  description: string;
}

export interface McpServerConfig {
  id: string;
  name: string;
  transport: 'stdio' | 'sse' | 'http';
  commandOrUrl: string;
  args: string[];
  enabled: boolean;
  trusted: boolean;
  tools: McpToolInfo[];
  lastCheckedAt?: string | null;
  lastStatus: 'untested' | 'connected' | 'error';
  lastMessage?: string | null;
}

export interface WorkspaceProjectSummary {
  id: string;
  name: string;
  template: string;
  fileCount: number;
  updatedAt: string;
}

export interface WeatherReport {
  location: string;
  country?: string;
  latitude: number;
  longitude: number;
  temperatureC: number;
  feelsLikeC: number;
  humidity: number;
  windKmh: number;
  precipitationProb: number;
  condition: string;
  dailyForecast: Array<{
    date: string;
    tempMaxC: number;
    tempMinC: number;
    condition: string;
    precipProbMax: number;
  }>;
  lastUpdated: string;
  source: string;
}

export interface StaticBinaryAnalysis {
  fileName: string;
  sizeBytes: number;
  sha256: string;
  entropy: number;
  format: 'PE32' | 'PE32+' | 'ELF' | 'SCRIPT_OR_SOURCE' | 'UNKNOWN_BINARY';
  architecture: string;
  subsystem?: string;
  entryPointHex?: string;
  sections: Array<{ name: string; virtualSize: number; rawSize: number; flags: string }>;
  importedDlls: string[];
  stringsSample: string[];
  notes: string[];
}

export type ConnectorPlatform = 'windows' | 'android';
export type ConnectorDeviceStatus = 'available' | 'paired' | 'disconnected' | 'revoked';

export interface AndroidPermissionsState {
  mediaProjection: boolean;
  accessibilityService: boolean;
  callScreeningRole: boolean;
  notifications?: boolean;
}

export interface ConnectorDevice {
  deviceId: string;
  ownerUid: string;
  ownerEmail: string | null;
  deviceName: string;
  platform: ConnectorPlatform;
  modelName: string;
  osVersion: string;
  appVersion: string;
  status: ConnectorDeviceStatus;
  online: boolean;
  subnetHint: string | null;
  batteryLevel: number | null;
  isCharging: boolean;
  connectionQuality: 'excellent' | 'good' | 'fair' | 'offline';
  relayMode: 'same_lan_optimized' | 'cloud_websocket_relay';
  screenSharingActive: boolean;
  permissions: AndroidPermissionsState;
  pairedWithDeviceId: string | null;
  lastSeenAt: string;
  createdAt: string;
}

export interface ConnectorPairingSession {
  id: string;
  ownerUid: string;
  windowsDeviceId: string;
  androidDeviceId: string;
  status: 'pending' | 'verified' | 'expired' | 'locked';
  attempts: number;
  maxAttempts: number;
  createdAt: string;
  expiresAt: string;
  verifiedAt: string | null;
}

export interface ConnectorCommandRecord {
  id: string;
  targetDeviceId: string;
  sourceDeviceId: string | null;
  commandText: string;
  actionType:
    | 'open_app'
    | 'screen_start'
    | 'screen_stop'
    | 'get_status'
    | 'accessibility_gesture'
    | 'input_text'
    | 'add_call_rule'
    | 'disconnect_device'
    | 'unknown';
  params: Record<string, string>;
  status: 'queued' | 'sent' | 'completed' | 'permission_required' | 'failed';
  requiresPermission: keyof AndroidPermissionsState | null;
  resultSummary: string;
  createdAt: string;
  completedAt: string | null;
}

export interface CallAutomationRule {
  id: string;
  deviceId: string;
  ownerUid: string;
  phoneNumber: string;
  label: string;
  action: 'reject' | 'allow' | 'screen';
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CallAutomationEvent {
  id: string;
  deviceId: string;
  ruleId: string | null;
  callerNumber: string;
  outcome: 'rejected' | 'allowed' | 'screened' | 'bypassed_permission_missing';
  detail: string;
  createdAt: string;
}

export interface DistributionConfig {
  capitalExeUrl: string;
  capitalVersion: string;
  capitalSizeLabel: string;
  capitalSha256: string;
  capitalReleaseNotes: string;
  rivalriApkUrl: string;
  rivalriVersion: string;
  rivalriSizeLabel: string;
  rivalriSha256: string;
  rivalriReleaseNotes: string;
  updatedAt: string | null;
  updatedBy: string | null;
}

export interface AppSettings {
  userName: string;
  startupOnBoot: boolean;
  language: string;
  defaultAgent: AgentId;
  notifications: boolean;
  theme: 'dark' | 'light' | 'system';
  accentColor: string;
  fontSize: 'sm' | 'md' | 'lg';
  reduceMotion: boolean;
  avatarMode: 'orb' | 'persona';
  provider: 'gemini' | 'ollama' | 'custom';
  model: string;
  thinkingLevel: 'LOW' | 'MEDIUM' | 'HIGH';
  ollamaUrl: string;
  customEndpointUrl: string;
  customInstruction: string;
  memoryEnabled: boolean;
  offlineMode: boolean;
  voiceName: string;
  voiceSpeed: number;
  wakeWordEnabled: boolean;
  continuousVoice: boolean;
  emergencyStop: boolean;
}

export type EcosystemProductId = 'capital' | 'rivalri' | 'onekey';

export type ReleaseDownloadStatus =
  | 'verified_available'
  | 'release_page_linked'
  | 'admin_config_required'
  | 'not_published';

export interface UserAccountSummary {
  uid: string;
  email: string;
  displayName: string;
  role: 'user' | 'admin';
  emailVerified: boolean;
  createdAt: string;
  lastLoginAt: string;
}

export interface ProductEntitlement {
  id: string;
  uid: string;
  email: string;
  productId: EcosystemProductId;
  status: 'active' | 'revoked' | 'expired';
  source: 'account_free' | 'promo_code' | 'admin_grant' | 'onekey_coupon';
  promoId: string | null;
  grantedBy: string | null;
  grantedAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
}

export interface DownloadHistoryItem {
  id: string;
  uid: string;
  email: string;
  productId: EcosystemProductId;
  version: string;
  artifactName: string;
  downloadUrl: string;
  platform: string;
  createdAt: string;
}

export interface CatalogReleaseEntry {
  productId: EcosystemProductId;
  productName: string;
  tagline: string;
  version: string;
  buildNumber: string;
  releaseDate: string;
  platform: string;
  fileSize: string;
  changelog: string;
  sha256: string;
  downloadUrl: string;
  secondaryUrl?: string;
  downloadStatus: ReleaseDownloadStatus;
  updatedAt: string | null;
  updatedBy: string | null;
}

export interface ProductPromoRecord {
  id: string;
  productScope: 'all' | EcosystemProductId;
  label: string;
  maxRedemptions: number;
  redemptionCount: number;
  createdBy: string;
  createdAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
}

export interface AdminOverviewData {
  storageBackend: 'neon_postgres' | 'sqlite';
  totalUsers: number;
  activeEntitlements: number;
  totalDownloads: number;
  onekeyCouponsTotal: number;
  onekeyCouponsRedeemed: number;
  productPromosTotal: number;
  connectedDevicesTotal: number;
  onlineDevicesTotal: number;
}

