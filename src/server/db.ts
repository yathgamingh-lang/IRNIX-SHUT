import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DEFAULT_SETTINGS } from '../core/defaultSettings.ts';
import type {
  AgentRunRecord,
  AppSettings,
  AuditLogEntry,
  AutomationRoutine,
  ChatMessage,
  Conversation,
  CustomAgent,
  McpServerConfig,
  MemoryItem,
  PluginActionDef,
  PluginCategory,
  PluginItem,
  PluginLogEntry,
} from '../core/types.ts';

const configuredDataDir = (process.env.IRNIX_DATA_DIR || process.env.DATA_DIR || '').trim();
const DATA_DIR = configuredDataDir
  ? path.resolve(configuredDataDir)
  : path.resolve(process.cwd(), 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const DB_PATH = path.join(DATA_DIR, 'irnix_shut.db');
const persistentDataRequired = process.env.IRNIX_REQUIRE_PERSISTENT_DATA === 'true';

function hasDedicatedDataMount(): boolean {
  if (process.platform !== 'linux' || path.resolve(DATA_DIR) !== '/var/data') return false;
  try {
    return fs.statSync(DATA_DIR).dev !== fs.statSync('/').dev;
  } catch {
    return false;
  }
}

const db = new DatabaseSync(DB_PATH);

export function initDbSchema(targetDb: DatabaseSync): void {
  targetDb.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA busy_timeout = 5000;

  CREATE TABLE IF NOT EXISTS conversations (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    project TEXT,
    agent_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    conversation_id TEXT NOT NULL,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    agent_id TEXT NOT NULL,
    attachments_json TEXT,
    sources_json TEXT,
    action_plan_json TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS memories (
    id TEXT PRIMARY KEY,
    category TEXT NOT NULL,
    content TEXT NOT NULL,
    pinned INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS routines (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    trigger_type TEXT NOT NULL,
    trigger_value TEXT NOT NULL,
    steps_json TEXT NOT NULL,
    risk TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    last_run_at TEXT
  );

  CREATE TABLE IF NOT EXISTS audit_logs (
    id TEXT PRIMARY KEY,
    action TEXT NOT NULL,
    agent_id TEXT NOT NULL,
    risk TEXT NOT NULL,
    status TEXT NOT NULL,
    detail TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS plugins (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    version TEXT NOT NULL,
    permissions_json TEXT NOT NULL,
    installed INTEGER NOT NULL DEFAULT 1,
    enabled INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS custom_agents (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    role TEXT NOT NULL,
    description TEXT NOT NULL,
    instructions TEXT NOT NULL,
    tools_json TEXT NOT NULL,
    triggers_json TEXT NOT NULL,
    permissions_json TEXT NOT NULL,
    risk_level TEXT NOT NULL,
    status TEXT NOT NULL,
    source TEXT NOT NULL,
    trusted INTEGER NOT NULL DEFAULT 1,
    workflow_steps_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS agent_runs (
    id TEXT PRIMARY KEY,
    agent_id TEXT NOT NULL,
    agent_name TEXT NOT NULL,
    prompt TEXT NOT NULL,
    status TEXT NOT NULL,
    steps_json TEXT NOT NULL,
    result_summary TEXT NOT NULL,
    started_at TEXT NOT NULL,
    finished_at TEXT
  );

  CREATE TABLE IF NOT EXISTS mcp_servers (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    transport TEXT NOT NULL,
    command_or_url TEXT NOT NULL,
    args_json TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 0,
    trusted INTEGER NOT NULL DEFAULT 0,
    tools_json TEXT NOT NULL,
    last_checked_at TEXT,
    last_status TEXT NOT NULL DEFAULT 'untested',
    last_message TEXT
  );

  CREATE TABLE IF NOT EXISTS activation_sessions (
    id TEXT PRIMARY KEY,
    code_hash TEXT NOT NULL UNIQUE,
    poll_secret_hash TEXT NOT NULL,
    device_id_hash TEXT NOT NULL,
    device_label TEXT NOT NULL,
    platform TEXT NOT NULL,
    arch TEXT NOT NULL,
    cli_version TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    attempts INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL DEFAULT 5,
    handoff_token_enc TEXT,
    client_ip TEXT,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    verified_at TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_activation_sessions_device
    ON activation_sessions(device_id_hash, status);

  CREATE TABLE IF NOT EXISTS registered_devices (
    device_id_hash TEXT PRIMARY KEY,
    token_hash TEXT NOT NULL,
    token_prefix TEXT NOT NULL,
    device_label TEXT NOT NULL,
    platform TEXT NOT NULL,
    arch TEXT NOT NULL,
    cli_version TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    activation_count INTEGER NOT NULL DEFAULT 1,
    owner_email TEXT,
    registered_at TEXT NOT NULL,
    last_verified_at TEXT NOT NULL,
    revoked_at TEXT
  );

  CREATE TABLE IF NOT EXISTS activation_audit_logs (
    id TEXT PRIMARY KEY,
    event_type TEXT NOT NULL,
    device_id_hash TEXT,
    session_id TEXT,
    status TEXT NOT NULL,
    detail TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS connector_devices (
    device_id TEXT PRIMARY KEY,
    owner_uid TEXT NOT NULL,
    owner_email TEXT,
    device_name TEXT NOT NULL,
    platform TEXT NOT NULL,
    model_name TEXT NOT NULL,
    os_version TEXT NOT NULL,
    app_version TEXT NOT NULL,
    token_hash TEXT,
    token_prefix TEXT,
    status TEXT NOT NULL DEFAULT 'available',
    online INTEGER NOT NULL DEFAULT 0,
    subnet_hint TEXT,
    battery_level INTEGER,
    is_charging INTEGER NOT NULL DEFAULT 0,
    connection_quality TEXT NOT NULL DEFAULT 'good',
    relay_mode TEXT NOT NULL DEFAULT 'cloud_websocket_relay',
    screen_sharing_active INTEGER NOT NULL DEFAULT 0,
    permissions_json TEXT NOT NULL,
    paired_with_device_id TEXT,
    last_seen_at TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_connector_devices_owner
    ON connector_devices(owner_uid, platform, status);

  CREATE TABLE IF NOT EXISTS connector_pairing_sessions (
    id TEXT PRIMARY KEY,
    owner_uid TEXT NOT NULL,
    code_hash TEXT NOT NULL,
    windows_device_id TEXT NOT NULL,
    android_device_id TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    attempts INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL DEFAULT 5,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    verified_at TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_connector_pairing_lookup
    ON connector_pairing_sessions(android_device_id, status);

  CREATE TABLE IF NOT EXISTS connector_commands (
    id TEXT PRIMARY KEY,
    target_device_id TEXT NOT NULL,
    source_device_id TEXT,
    command_text TEXT NOT NULL,
    action_type TEXT NOT NULL,
    params_json TEXT NOT NULL,
    status TEXT NOT NULL,
    requires_permission TEXT,
    result_summary TEXT NOT NULL,
    created_at TEXT NOT NULL,
    completed_at TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_connector_commands_target
    ON connector_commands(target_device_id, created_at DESC);

  CREATE TABLE IF NOT EXISTS call_automation_rules (
    id TEXT PRIMARY KEY,
    device_id TEXT NOT NULL,
    owner_uid TEXT NOT NULL,
    phone_number TEXT NOT NULL,
    label TEXT NOT NULL,
    action TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_call_rules_owner
    ON call_automation_rules(owner_uid, device_id);

  CREATE TABLE IF NOT EXISTS call_automation_events (
    id TEXT PRIMARY KEY,
    device_id TEXT NOT NULL,
    rule_id TEXT,
    caller_number TEXT NOT NULL,
    outcome TEXT NOT NULL,
    detail TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS plugin_secrets (
    plugin_id TEXT NOT NULL,
    secret_key TEXT NOT NULL,
    encrypted_value TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (plugin_id, secret_key)
  );

  CREATE TABLE IF NOT EXISTS plugin_logs (
    id TEXT PRIMARY KEY,
    plugin_id TEXT NOT NULL,
    action TEXT NOT NULL,
    status TEXT NOT NULL,
    detail TEXT NOT NULL,
    actor TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_plugin_logs_plugin
    ON plugin_logs(plugin_id, created_at DESC);

  CREATE TABLE IF NOT EXISTS onekey_devices (
    device_id TEXT PRIMARY KEY,
    hardware_fingerprint_hash TEXT NOT NULL UNIQUE,
    owner_uid TEXT,
    owner_email TEXT,
    device_label TEXT NOT NULL,
    usb_vid TEXT,
    usb_pid TEXT,
    usb_manufacturer TEXT,
    usb_product TEXT,
    usb_serial TEXT,
    usb_device_class TEXT,
    usb_interface_classes_json TEXT NOT NULL DEFAULT '[]',
    usb_bus_path TEXT,
    usb_descriptor_json TEXT NOT NULL DEFAULT '{}',
    android_info_json TEXT,
    bridge_source TEXT NOT NULL DEFAULT 'termux_usb',
    protocol_mode TEXT NOT NULL DEFAULT 'discovery_only',
    public_key_pem TEXT,
    key_fingerprint TEXT,
    device_secret_hash TEXT,
    missing_requirements_json TEXT NOT NULL DEFAULT '[]',
    hardware_verified INTEGER NOT NULL DEFAULT 0,
    present INTEGER NOT NULL DEFAULT 0,
    last_heartbeat_at TEXT,
    status TEXT NOT NULL DEFAULT 'pending_discovery',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_onekey_devices_owner
    ON onekey_devices(owner_uid, status);

  CREATE TABLE IF NOT EXISTS onekey_challenges (
    id TEXT PRIMARY KEY,
    device_id TEXT NOT NULL,
    nonce_hex TEXT NOT NULL,
    challenge_message TEXT NOT NULL,
    protocol_mode TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    attempts INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    verified_at TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_onekey_challenges_device
    ON onekey_challenges(device_id, status, created_at DESC);

  CREATE TABLE IF NOT EXISTS onekey_promo_codes (
    id TEXT PRIMARY KEY,
    code_hash TEXT NOT NULL UNIQUE,
    code_masked TEXT NOT NULL,
    device_id TEXT NOT NULL,
    owner_uid TEXT NOT NULL,
    hardware_fingerprint_hash TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    redeemed_by_uid TEXT,
    redeemed_session_id TEXT,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    redeemed_at TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_onekey_promos_device
    ON onekey_promo_codes(device_id, owner_uid, status);

  CREATE TABLE IF NOT EXISTS onekey_sessions (
    id TEXT PRIMARY KEY,
    device_id TEXT NOT NULL,
    owner_uid TEXT NOT NULL,
    promo_id TEXT NOT NULL,
    session_token_hash TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    lock_reason TEXT,
    unlocked_at TEXT NOT NULL,
    last_presence_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    revoked_at TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_onekey_sessions_owner
    ON onekey_sessions(owner_uid, device_id, status);

  CREATE TABLE IF NOT EXISTS onekey_pc_agents (
    agent_id TEXT PRIMARY KEY,
    owner_uid TEXT NOT NULL,
    device_id TEXT,
    hostname TEXT NOT NULL,
    os_version TEXT NOT NULL,
    arch TEXT NOT NULL,
    token_hash TEXT NOT NULL,
    online INTEGER NOT NULL DEFAULT 0,
    telemetry_json TEXT,
    capabilities_json TEXT NOT NULL DEFAULT '[]',
    performance_report_json TEXT,
    last_seen_at TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_onekey_pc_agents_owner
    ON onekey_pc_agents(owner_uid, online);

  CREATE TABLE IF NOT EXISTS onekey_recovery_snapshots (
    id TEXT PRIMARY KEY,
    owner_uid TEXT NOT NULL,
    device_id TEXT NOT NULL,
    agent_id TEXT,
    label TEXT NOT NULL,
    snapshot_json TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_onekey_recovery_owner
    ON onekey_recovery_snapshots(owner_uid, created_at DESC);

  CREATE TABLE IF NOT EXISTS onekey_security_events (
    id TEXT PRIMARY KEY,
    event_type TEXT NOT NULL,
    severity TEXT NOT NULL DEFAULT 'info',
    owner_uid TEXT,
    device_id TEXT,
    detail TEXT NOT NULL,
    metadata_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_onekey_security_events_created
    ON onekey_security_events(created_at DESC);
`);

  const addPluginCol = (col: string, ddl: string) => {
    // Re-read schema for every column: initDbSchema may be called repeatedly
    // or concurrently by test/bootstrap paths against an already-migrated DB.
    const existingCols = targetDb
      .prepare('PRAGMA table_info(plugins)')
      .all() as Array<{ name: string }>;
    if (existingCols.some((column) => column.name === col)) return;
    try {
      targetDb.exec(`ALTER TABLE plugins ADD COLUMN ${col} ${ddl}`);
    } catch (error) {
      // Another initializer may have added this column between PRAGMA and ALTER.
      if (!(error instanceof Error) || !/duplicate column name/i.test(error.message)) {
        throw error;
      }
    }
  };
  addPluginCol('latest_version', "TEXT NOT NULL DEFAULT '2.0.0'");
  addPluginCol('category', "TEXT NOT NULL DEFAULT 'system'");
  addPluginCol('author', "TEXT NOT NULL DEFAULT 'IRNIX Core'");
  addPluginCol('platforms_json', `TEXT NOT NULL DEFAULT '["capital","terminal"]'`);
  addPluginCol('config_json', "TEXT NOT NULL DEFAULT '{}'");
  addPluginCol('secret_keys_json', "TEXT NOT NULL DEFAULT '[]'");
  addPluginCol('requires_oauth', 'INTEGER NOT NULL DEFAULT 0');
  addPluginCol('oauth_provider', 'TEXT');
  addPluginCol('actions_json', "TEXT NOT NULL DEFAULT '[]'");
  addPluginCol('last_status', "TEXT NOT NULL DEFAULT 'untested'");
  addPluginCol('last_message', 'TEXT');
  addPluginCol('updated_at', "TEXT NOT NULL DEFAULT ''");
}

initDbSchema(db);

function seedInitialData() {
  const convCount = (db.prepare('SELECT COUNT(*) as cnt FROM conversations').get() as { cnt: number }).cnt;
  if (convCount === 0) {
    const now = new Date().toISOString();
    db.prepare(
      'INSERT INTO conversations (id, title, project, agent_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run('conv_welcome', 'IRNIX SHUT Onboarding & Quick Check', 'General', 'main', now, now);

    db.prepare(
      'INSERT INTO messages (id, conversation_id, role, content, agent_id, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(
      'msg_welcome_1',
      'conv_welcome',
      'assistant',
      'IRNIX SHUT AI is online. Ask me to orchestrate multi-step workflows, build projects, check live weather, analyze media/binaries, or run permission-checked Windows routines.',
      'main',
      now
    );
  }

  const memCount = (db.prepare('SELECT COUNT(*) as cnt FROM memories').get() as { cnt: number }).cnt;
  if (memCount === 0) {
    const now = new Date().toISOString();
    db.prepare('INSERT INTO memories (id, category, content, pinned, created_at) VALUES (?, ?, ?, ?, ?)').run(
      'mem_1',
      'preference',
      'Prefer concise structured engineering answers and TypeScript examples.',
      1,
      now
    );
    db.prepare('INSERT INTO memories (id, category, content, pinned, created_at) VALUES (?, ?, ?, ?, ?)').run(
      'mem_2',
      'project',
      'Primary workstation runs Windows 11 64-bit with VS Code, PowerShell, and Chrome.',
      0,
      now
    );
  }

  const routineCount = (db.prepare('SELECT COUNT(*) as cnt FROM routines').get() as { cnt: number }).cnt;
  if (routineCount === 0) {
    const insertRoutine = db.prepare(
      'INSERT INTO routines (id, name, trigger_type, trigger_value, steps_json, risk, enabled) VALUES (?, ?, ?, ?, ?, ?, ?)'
    );
    insertRoutine.run(
      'rt_focus',
      'Prepare Work Environment',
      'voice_phrase',
      'start work session',
      JSON.stringify(['Open VS Code', 'Open Chrome', 'Enable Focus Notifications']),
      'LOW',
      1
    );
    insertRoutine.run(
      'rt_desktop',
      'Organize Desktop Clutter',
      'manual',
      'On Demand',
      JSON.stringify(['Scan Desktop files', 'Sort into Documents, Images, and Archives']),
      'MEDIUM',
      1
    );
    insertRoutine.run(
      'rt_gaming',
      'Activate Gaming Mode',
      'voice_phrase',
      'activate gaming mode',
      JSON.stringify(['Open Steam', 'Enable Focus Mode', 'Show CPU/RAM Monitor']),
      'LOW',
      1
    );
  }

  seedPluginCatalog(db);

  const customAgentCount = (db.prepare('SELECT COUNT(*) as cnt FROM custom_agents').get() as { cnt: number }).cnt;
  if (customAgentCount === 0) {
    const now = new Date().toISOString();
    const ins = db.prepare(
      'INSERT INTO custom_agents (id, name, role, description, instructions, tools_json, triggers_json, permissions_json, risk_level, status, source, trusted, workflow_steps_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    ins.run(
      'cag_fullstack_architect',
      'Fullstack Project Architect',
      'Fullstack Engineering',
      'Plans and scaffolds isolated fullstack web projects across Planning, Frontend, API, Security, and Build checks.',
      'Break every build request into ordered engineering milestones, generate clean TypeScript files, and verify compilation.',
      JSON.stringify(['workspace:write', 'builder:typecheck', 'search:web']),
      JSON.stringify(['build app', 'create website']),
      JSON.stringify(['workspace:files', 'ai:generate']),
      'LOW',
      'active',
      'template',
      1,
      JSON.stringify(['Clarify architecture & routes', 'Generate UI & server files', 'Validate types & bundle', 'Summarize verified outputs']),
      now,
      now
    );
    ins.run(
      'cag_morning_brief',
      'Live Daily Briefing Officer',
      'Intelligence & Weather',
      'Fetches live Open-Meteo weather telemetry alongside verified Search-grounded headlines.',
      'Present accurate live weather readings with exact timestamps and concise sourced headlines without guessing.',
      JSON.stringify(['weather:open_meteo', 'search:web']),
      JSON.stringify(['morning brief', 'daily summary']),
      JSON.stringify(['network:public_weather', 'search:grounding']),
      'LOW',
      'active',
      'template',
      1,
      JSON.stringify(['Fetch live Open-Meteo forecast', 'Gather sourced news topics', 'Format executive briefing']),
      now,
      now
    );
  }

  const mcpCount = (db.prepare('SELECT COUNT(*) as cnt FROM mcp_servers').get() as { cnt: number }).cnt;
  if (mcpCount === 0) {
    const insMcp = db.prepare(
      'INSERT INTO mcp_servers (id, name, transport, command_or_url, args_json, enabled, trusted, tools_json, last_status, last_message) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    insMcp.run(
      'mcp_irnix_local',
      'IRNIX Local Workspace Bridge (Template)',
      'stdio',
      'node',
      JSON.stringify(['cli/dist/irnix.js', 'mcp', 'serve']),
      0,
      0,
      JSON.stringify([
        { name: 'workspace_list', description: 'List isolated files in IRNIX workspace' },
        { name: 'weather_lookup', description: 'Fetch live Open-Meteo weather forecast' },
      ]),
      'untested',
      'Build /cli first, then mark trusted and run Connection Check.'
    );
  } else {
    db.prepare('UPDATE mcp_servers SET args_json = ? WHERE id = ? AND args_json = ?').run(
      JSON.stringify(['cli/dist/irnix.js', 'mcp', 'serve']),
      'mcp_irnix_local',
      JSON.stringify(['cli/dist/mcp-server.js'])
    );
  }

  const auditCount = (db.prepare('SELECT COUNT(*) as cnt FROM audit_logs').get() as { cnt: number }).cnt;
  if (auditCount === 0) {
    const now = new Date().toISOString();
    db.prepare(
      'INSERT INTO audit_logs (id, action, agent_id, risk, status, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(
      'aud_init_1',
      'system_policy_init',
      'system',
      'LOW',
      'allowed',
      'Permission policy initialized with allowlisted Windows actions and confirmation gates.',
      now
    );
  }

  const existingSettings = db.prepare('SELECT value_json FROM settings WHERE key = ?').get('app') as
    | { value_json: string }
    | undefined;
  if (!existingSettings) {
    db.prepare('INSERT INTO settings (key, value_json) VALUES (?, ?)').run(
      'app',
      JSON.stringify(DEFAULT_SETTINGS)
    );
  }
}

const VALID_AGENT_IDS = new Set([
  'main',
  'windows',
  'research',
  'coding',
  'files',
  'voice',
  'document',
  'office',
  'web',
  'troubleshoot',
  'system',
]);

export function sanitizeSettingsPatch(raw: unknown): Partial<AppSettings> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Settings patch must be a JSON object.');
  }
  const input = raw as Record<string, unknown>;
  const out: Partial<AppSettings> = {};

  if (typeof input.userName === 'string') out.userName = input.userName.trim().slice(0, 80) || 'Commander';
  if (typeof input.startupOnBoot === 'boolean') out.startupOnBoot = input.startupOnBoot;
  if (typeof input.language === 'string') out.language = input.language.trim().slice(0, 48) || 'English (US)';
  if (typeof input.defaultAgent === 'string' && VALID_AGENT_IDS.has(input.defaultAgent)) {
    out.defaultAgent = input.defaultAgent as AppSettings['defaultAgent'];
  }
  if (typeof input.notifications === 'boolean') out.notifications = input.notifications;
  if (input.theme === 'dark' || input.theme === 'light' || input.theme === 'system') {
    out.theme = input.theme;
  }
  if (typeof input.accentColor === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(input.accentColor.trim())) {
    out.accentColor = input.accentColor.trim();
  }
  if (input.fontSize === 'sm' || input.fontSize === 'md' || input.fontSize === 'lg') {
    out.fontSize = input.fontSize;
  }
  if (typeof input.reduceMotion === 'boolean') out.reduceMotion = input.reduceMotion;
  if (input.avatarMode === 'orb' || input.avatarMode === 'persona') {
    out.avatarMode = input.avatarMode;
  }
  if (input.provider === 'gemini' || input.provider === 'ollama' || input.provider === 'custom') {
    out.provider = input.provider;
  }
  if (typeof input.model === 'string' && input.model.trim()) {
    out.model = input.model.trim().slice(0, 120);
  }
  if (input.thinkingLevel === 'LOW' || input.thinkingLevel === 'MEDIUM' || input.thinkingLevel === 'HIGH') {
    out.thinkingLevel = input.thinkingLevel;
  }
  if (typeof input.ollamaUrl === 'string') out.ollamaUrl = input.ollamaUrl.trim().slice(0, 300);
  if (typeof input.customEndpointUrl === 'string') out.customEndpointUrl = input.customEndpointUrl.trim().slice(0, 300);
  if (typeof input.customInstruction === 'string') out.customInstruction = input.customInstruction.slice(0, 4000);
  if (typeof input.memoryEnabled === 'boolean') out.memoryEnabled = input.memoryEnabled;
  if (typeof input.offlineMode === 'boolean') out.offlineMode = input.offlineMode;
  if (typeof input.voiceName === 'string') out.voiceName = input.voiceName.trim().slice(0, 120);
  if (typeof input.voiceSpeed === 'number' && Number.isFinite(input.voiceSpeed)) {
    out.voiceSpeed = Math.min(2.5, Math.max(0.5, input.voiceSpeed));
  }
  if (typeof input.wakeWordEnabled === 'boolean') out.wakeWordEnabled = input.wakeWordEnabled;
  if (typeof input.continuousVoice === 'boolean') out.continuousVoice = input.continuousVoice;
  if (typeof input.emergencyStop === 'boolean') out.emergencyStop = input.emergencyStop;

  return out;
}

export function getSettings(): AppSettings {
  const row = db.prepare('SELECT value_json FROM settings WHERE key = ?').get('app') as
    | { value_json: string }
    | undefined;
  if (!row) return { ...DEFAULT_SETTINGS };
  return { ...DEFAULT_SETTINGS, ...JSON.parse(row.value_json) };
}

export function saveSettings(partial: Partial<AppSettings>): AppSettings {
  const clean = sanitizeSettingsPatch(partial);
  const merged = { ...getSettings(), ...clean };
  db.prepare('INSERT OR REPLACE INTO settings (key, value_json) VALUES (?, ?)').run(
    'app',
    JSON.stringify(merged)
  );
  return merged;
}

export function resetSettings(): AppSettings {
  db.prepare('INSERT OR REPLACE INTO settings (key, value_json) VALUES (?, ?)').run(
    'app',
    JSON.stringify(DEFAULT_SETTINGS)
  );
  return { ...DEFAULT_SETTINGS };
}

export function listConversations(): Conversation[] {
  const rows = db
    .prepare('SELECT id, title, project, agent_id, created_at, updated_at FROM conversations ORDER BY updated_at DESC')
    .all() as Array<{
    id: string;
    title: string;
    project: string | null;
    agent_id: string;
    created_at: string;
    updated_at: string;
  }>;
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    project: r.project ?? 'General',
    agentId: r.agent_id as Conversation['agentId'],
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}

export function createConversation(title: string, agentId = 'main', project = 'General'): Conversation {
  const id = `conv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const now = new Date().toISOString();
  db.prepare(
    'INSERT INTO conversations (id, title, project, agent_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(id, title || 'New Conversation', project, agentId, now, now);
  return { id, title: title || 'New Conversation', project, agentId: agentId as Conversation['agentId'], createdAt: now, updatedAt: now };
}

export function deleteConversation(id: string) {
  db.prepare('DELETE FROM messages WHERE conversation_id = ?').run(id);
  db.prepare('DELETE FROM conversations WHERE id = ?').run(id);
}

export function clearAllConversations() {
  db.prepare('DELETE FROM messages').run();
  db.prepare('DELETE FROM conversations').run();
}

export function listMessages(conversationId: string): ChatMessage[] {
  const rows = db
    .prepare(
      'SELECT id, conversation_id, role, content, agent_id, attachments_json, sources_json, action_plan_json, created_at FROM messages WHERE conversation_id = ? ORDER BY created_at ASC'
    )
    .all(conversationId) as Array<{
    id: string;
    conversation_id: string;
    role: 'user' | 'assistant';
    content: string;
    agent_id: string;
    attachments_json: string | null;
    sources_json: string | null;
    action_plan_json: string | null;
    created_at: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    conversationId: r.conversation_id,
    role: r.role,
    content: r.content,
    agentId: r.agent_id as ChatMessage['agentId'],
    attachments: r.attachments_json ? JSON.parse(r.attachments_json) : undefined,
    sources: r.sources_json ? JSON.parse(r.sources_json) : undefined,
    actionPlan: r.action_plan_json ? JSON.parse(r.action_plan_json) : undefined,
    createdAt: r.created_at,
  }));
}

export function addMessage(msg: ChatMessage): ChatMessage {
  db.prepare(
    'INSERT INTO messages (id, conversation_id, role, content, agent_id, attachments_json, sources_json, action_plan_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(
    msg.id,
    msg.conversationId,
    msg.role,
    msg.content,
    msg.agentId,
    msg.attachments ? JSON.stringify(msg.attachments) : null,
    msg.sources ? JSON.stringify(msg.sources) : null,
    msg.actionPlan ? JSON.stringify(msg.actionPlan) : null,
    msg.createdAt
  );
  db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(msg.createdAt, msg.conversationId);
  return msg;
}

export function deleteLastAssistantMessage(conversationId: string) {
  const last = db
    .prepare('SELECT id FROM messages WHERE conversation_id = ? AND role = ? ORDER BY created_at DESC LIMIT 1')
    .get(conversationId, 'assistant') as { id: string } | undefined;
  if (last) {
    db.prepare('DELETE FROM messages WHERE id = ?').run(last.id);
  }
}

export function listMemories(): MemoryItem[] {
  const rows = db
    .prepare('SELECT id, category, content, pinned, created_at FROM memories ORDER BY pinned DESC, created_at DESC')
    .all() as Array<{ id: string; category: string; content: string; pinned: number; created_at: string }>;
  return rows.map((r) => ({
    id: r.id,
    category: r.category as MemoryItem['category'],
    content: r.content,
    pinned: Boolean(r.pinned),
    createdAt: r.created_at,
  }));
}

export function addMemory(category: MemoryItem['category'], content: string, pinned = false): MemoryItem {
  const id = `mem_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const now = new Date().toISOString();
  db.prepare('INSERT INTO memories (id, category, content, pinned, created_at) VALUES (?, ?, ?, ?, ?)').run(
    id,
    category,
    content,
    pinned ? 1 : 0,
    now
  );
  return { id, category, content, pinned, createdAt: now };
}

export function deleteMemory(id: string) {
  db.prepare('DELETE FROM memories WHERE id = ?').run(id);
}

export function listRoutines(): AutomationRoutine[] {
  const rows = db
    .prepare('SELECT id, name, trigger_type, trigger_value, steps_json, risk, enabled, last_run_at FROM routines')
    .all() as Array<{
    id: string;
    name: string;
    trigger_type: string;
    trigger_value: string;
    steps_json: string;
    risk: string;
    enabled: number;
    last_run_at: string | null;
  }>;
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    triggerType: r.trigger_type as AutomationRoutine['triggerType'],
    triggerValue: r.trigger_value,
    steps: JSON.parse(r.steps_json),
    risk: r.risk as AutomationRoutine['risk'],
    enabled: Boolean(r.enabled),
    lastRunAt: r.last_run_at,
  }));
}

export function saveRoutine(routine: Omit<AutomationRoutine, 'id'> & { id?: string }): AutomationRoutine {
  const id = routine.id ?? `rt_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
  db.prepare(
    'INSERT OR REPLACE INTO routines (id, name, trigger_type, trigger_value, steps_json, risk, enabled, last_run_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(
    id,
    routine.name,
    routine.triggerType,
    routine.triggerValue,
    JSON.stringify(routine.steps),
    routine.risk,
    routine.enabled ? 1 : 0,
    routine.lastRunAt ?? null
  );
  return { ...routine, id };
}

export function deleteRoutine(id: string) {
  db.prepare('DELETE FROM routines WHERE id = ?').run(id);
}

export function listAuditLogs(): AuditLogEntry[] {
  const rows = db
    .prepare('SELECT id, action, agent_id, risk, status, detail, created_at FROM audit_logs ORDER BY created_at DESC LIMIT 120')
    .all() as Array<{
    id: string;
    action: string;
    agent_id: string;
    risk: string;
    status: string;
    detail: string;
    created_at: string;
  }>;
  return rows.map((r) => ({
    id: r.id,
    action: r.action,
    agentId: r.agent_id as AuditLogEntry['agentId'],
    risk: r.risk as AuditLogEntry['risk'],
    status: r.status as AuditLogEntry['status'],
    detail: r.detail,
    createdAt: r.created_at,
  }));
}

export function addAuditLog(entry: Omit<AuditLogEntry, 'id' | 'createdAt'>): AuditLogEntry {
  const id = `aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const createdAt = new Date().toISOString();
  db.prepare(
    'INSERT INTO audit_logs (id, action, agent_id, risk, status, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(id, entry.action, entry.agentId, entry.risk, entry.status, entry.detail, createdAt);
  return { ...entry, id, createdAt };
}

interface PluginSeedDef {
  id: string;
  name: string;
  description: string;
  version: string;
  latestVersion: string;
  category: PluginCategory;
  author: string;
  platforms: Array<'capital' | 'rivalri' | 'terminal'>;
  permissions: string[];
  defaultInstalled: boolean;
  defaultEnabled: boolean;
  defaultConfig: Record<string, unknown>;
  secretKeys: string[];
  requiresOAuth: boolean;
  oauthProvider: string | null;
  actions: PluginActionDef[];
}

const SHARED_PLUGIN_CATALOG: PluginSeedDef[] = [
  {
    id: 'plg_win_ctrl',
    name: 'Windows Native Bridge',
    description: 'Allowlisted application launching, folder organization, volume control, and WMI telemetry on Windows 10/11.',
    version: '2.0.0',
    latestVersion: '2.1.0',
    category: 'system',
    author: 'IRNIX Core',
    platforms: ['capital', 'terminal'],
    permissions: ['apps:launch', 'fs:user_dirs', 'system:telemetry'],
    defaultInstalled: true,
    defaultEnabled: true,
    defaultConfig: { allowlistedAppsOnly: true, confirmDestructive: true },
    secretKeys: [],
    requiresOAuth: false,
    oauthProvider: null,
    actions: [
      { id: 'telemetry_snapshot', label: 'Collect Workstation Telemetry', description: 'Read host OS, CPU, RAM, and runtime metrics safely.', risk: 'LOW' },
    ],
  },
  {
    id: 'plg_office',
    name: 'Office Productivity Pack',
    description: 'Structured drafting for emails, spreadsheets, presentation decks, and document summaries across Studio and CLI.',
    version: '2.0.0',
    latestVersion: '2.0.0',
    category: 'productivity',
    author: 'IRNIX Core',
    platforms: ['capital', 'terminal'],
    permissions: ['documents:read', 'clipboard:copy'],
    defaultInstalled: true,
    defaultEnabled: true,
    defaultConfig: { defaultFormat: 'markdown' },
    secretKeys: [],
    requiresOAuth: false,
    oauthProvider: null,
    actions: [
      { id: 'template_summary', label: 'Verify Office Drafting Engine', description: 'Confirm local document templates are ready.', risk: 'LOW' },
    ],
  },
  {
    id: 'plg_vision',
    name: 'Screen Vision & OCR',
    description: 'User-triggered visible screen capture analysis and diagnostics across IRNIX CAPITAL and RIVALRI.',
    version: '2.0.0',
    latestVersion: '2.0.0',
    category: 'system',
    author: 'IRNIX Core',
    platforms: ['capital', 'rivalri'],
    permissions: ['screen:capture_on_request'],
    defaultInstalled: true,
    defaultEnabled: true,
    defaultConfig: { requireExplicitConsent: true },
    secretKeys: [],
    requiresOAuth: false,
    oauthProvider: null,
    actions: [
      { id: 'check_ocr_pipeline', label: 'Verify Vision Pipeline', description: 'Check Gemini multimodal vision readiness.', risk: 'LOW' },
    ],
  },
  {
    id: 'plg_ollama',
    name: 'Ollama Local Inference',
    description: 'Connects to local Ollama models on localhost for private offline reasoning without cloud calls.',
    version: '1.4.0',
    latestVersion: '1.5.0',
    category: 'system',
    author: 'IRNIX Local AI',
    platforms: ['capital', 'terminal'],
    permissions: ['network:localhost'],
    defaultInstalled: false,
    defaultEnabled: false,
    defaultConfig: { endpoint: 'http://127.0.0.1:11434', model: 'qwen3.5:2b' },
    secretKeys: [],
    requiresOAuth: false,
    oauthProvider: null,
    actions: [
      { id: 'list_local_models', label: 'Query Ollama Tags', description: 'Check locally pulled Ollama models on configured endpoint.', risk: 'LOW' },
    ],
  },
  {
    id: 'plg_github',
    name: 'GitHub Releases & Repos',
    description: 'Inspect latest GitHub Releases, commit status, and build workflows for yathgamingh-lang/IRNIX-SHUT or custom repos.',
    version: '1.2.0',
    latestVersion: '1.3.0',
    category: 'developer',
    author: 'IRNIX DevTools',
    platforms: ['capital', 'rivalri', 'terminal'],
    permissions: ['network:github_api', 'releases:read'],
    defaultInstalled: true,
    defaultEnabled: true,
    defaultConfig: { repository: 'yathgamingh-lang/IRNIX-SHUT' },
    secretKeys: ['GITHUB_TOKEN'],
    requiresOAuth: false,
    oauthProvider: null,
    actions: [
      { id: 'inspect_repo', label: 'Fetch Repository Metadata', description: 'Read live GitHub repository stars, default branch, and latest release.', risk: 'LOW' },
    ],
  },
  {
    id: 'plg_web_search',
    name: 'Live Web Research & Weather',
    description: 'Live Open-Meteo telemetry and grounded real-time web lookup shared across Desktop, Mobile, and CLI.',
    version: '2.0.0',
    latestVersion: '2.0.0',
    category: 'research',
    author: 'IRNIX Intelligence',
    platforms: ['capital', 'rivalri', 'terminal'],
    permissions: ['network:open_meteo', 'search:grounding'],
    defaultInstalled: true,
    defaultEnabled: true,
    defaultConfig: { defaultCity: 'London' },
    secretKeys: [],
    requiresOAuth: false,
    oauthProvider: null,
    actions: [
      { id: 'fetch_weather', label: 'Live Weather Check', description: 'Fetch live Open-Meteo conditions for configured defaultCity.', risk: 'LOW' },
    ],
  },
  {
    id: 'plg_mcp_bridge',
    name: 'MCP Server Connector',
    description: 'Expose and health-check Model Context Protocol (MCP) tools across IRNIX Terminal and Studio.',
    version: '1.1.0',
    latestVersion: '1.2.0',
    category: 'developer',
    author: 'IRNIX Protocol',
    platforms: ['capital', 'terminal'],
    permissions: ['mcp:read', 'mcp:probe'],
    defaultInstalled: true,
    defaultEnabled: true,
    defaultConfig: { includeStdioBridge: true },
    secretKeys: [],
    requiresOAuth: false,
    oauthProvider: null,
    actions: [
      { id: 'list_mcp_summary', label: 'Inspect MCP Registry', description: 'List configured MCP endpoints and current connection health.', risk: 'LOW' },
    ],
  },
  {
    id: 'plg_google_workspace',
    name: 'Google Workspace Sync',
    description: 'Optional Drive/Docs/Calendar context sync. Requires explicit Google OAuth consent and user account authorization.',
    version: '1.0.0',
    latestVersion: '1.0.0',
    category: 'google',
    author: 'IRNIX Cloud',
    platforms: ['capital', 'rivalri'],
    permissions: ['google:oauth_profile', 'drive:readonly_on_consent'],
    defaultInstalled: false,
    defaultEnabled: false,
    defaultConfig: { scopes: ['openid', 'email', 'profile'] },
    secretKeys: ['GOOGLE_WORKSPACE_TOKEN'],
    requiresOAuth: true,
    oauthProvider: 'google',
    actions: [
      { id: 'verify_oauth_scope', label: 'Verify Workspace Auth', description: 'Verify whether Google OAuth credentials are configured.', risk: 'MEDIUM', requiresSecret: 'GOOGLE_WORKSPACE_TOKEN' },
    ],
  },
  {
    id: 'plg_webhook_relay',
    name: 'Automation Webhook Relay',
    description: 'Dispatch signed HTTPS JSON webhooks for agent completions and routine triggers with SSRF IP-block enforcement.',
    version: '1.0.0',
    latestVersion: '1.0.0',
    category: 'developer',
    author: 'IRNIX Automation',
    platforms: ['capital', 'rivalri', 'terminal'],
    permissions: ['network:https_public_webhook'],
    defaultInstalled: false,
    defaultEnabled: false,
    defaultConfig: { webhookUrl: '' },
    secretKeys: ['WEBHOOK_SIGNING_SECRET'],
    requiresOAuth: false,
    oauthProvider: null,
    actions: [
      { id: 'dispatch_test_event', label: 'Send Signed Webhook Event', description: 'Send a live HMAC-signed test event to the configured HTTPS webhook URL.', risk: 'MEDIUM' },
    ],
  },
  {
    id: 'plg_rivalri_mobile',
    name: 'RIVALRI Mobile Bridge',
    description: 'Cross-device telemetry, remote command queue inspection, and permission auditing between CAPITAL and RIVALRI.',
    version: '2.0.0',
    latestVersion: '2.0.0',
    category: 'system',
    author: 'IRNIX Ecosystem',
    platforms: ['capital', 'rivalri'],
    permissions: ['devices:read', 'connector:relay'],
    defaultInstalled: true,
    defaultEnabled: true,
    defaultConfig: { heartbeatTimeoutSec: 45 },
    secretKeys: [],
    requiresOAuth: false,
    oauthProvider: null,
    actions: [
      { id: 'device_fleet_summary', label: 'Audit Paired Fleet', description: 'Inspect paired CAPITAL and RIVALRI devices and permission status.', risk: 'LOW' },
    ],
  },
];

export function seedPluginCatalog(targetDb: DatabaseSync = db): void {
  const now = new Date().toISOString();
  const insertStmt = targetDb.prepare(`
    INSERT OR IGNORE INTO plugins (
      id, name, description, version, permissions_json, installed, enabled,
      latest_version, category, author, platforms_json, config_json,
      secret_keys_json, requires_oauth, oauth_provider, actions_json,
      last_status, last_message, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const syncMetaStmt = targetDb.prepare(`
    UPDATE plugins SET
      name = ?,
      description = ?,
      permissions_json = ?,
      latest_version = ?,
      category = ?,
      author = ?,
      platforms_json = ?,
      secret_keys_json = ?,
      requires_oauth = ?,
      oauth_provider = ?,
      actions_json = ?
    WHERE id = ?
  `);

  for (const item of SHARED_PLUGIN_CATALOG) {
    insertStmt.run(
      item.id,
      item.name,
      item.description,
      item.version,
      JSON.stringify(item.permissions),
      item.defaultInstalled ? 1 : 0,
      item.defaultEnabled ? 1 : 0,
      item.latestVersion,
      item.category,
      item.author,
      JSON.stringify(item.platforms),
      JSON.stringify(item.defaultConfig),
      JSON.stringify(item.secretKeys),
      item.requiresOAuth ? 1 : 0,
      item.oauthProvider,
      JSON.stringify(item.actions),
      'untested',
      null,
      now
    );
    syncMetaStmt.run(
      item.name,
      item.description,
      JSON.stringify(item.permissions),
      item.latestVersion,
      item.category,
      item.author,
      JSON.stringify(item.platforms),
      JSON.stringify(item.secretKeys),
      item.requiresOAuth ? 1 : 0,
      item.oauthProvider,
      JSON.stringify(item.actions),
      item.id
    );
  }
}

seedInitialData();

function derivePluginSecretKey(targetDb: DatabaseSync = db): Buffer {
  return crypto.createHash('sha256').update(getOrCreateInternalActivationSecret(targetDb)).digest();
}

export function encryptPluginSecret(rawValue: string, targetDb: DatabaseSync = db): string {
  const key = derivePluginSecretKey(targetDb);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(rawValue, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, ciphertext]).toString('base64');
}

export function decryptPluginSecret(encoded: string, targetDb: DatabaseSync = db): string | null {
  try {
    const raw = Buffer.from(encoded, 'base64');
    if (raw.length < 29) return null;
    const iv = raw.subarray(0, 12);
    const tag = raw.subarray(12, 28);
    const ciphertext = raw.subarray(28);
    const key = derivePluginSecretKey(targetDb);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

export function savePluginSecret(
  pluginId: string,
  secretKey: string,
  rawValue: string,
  targetDb: DatabaseSync = db
): void {
  const trimmedKey = secretKey.trim();
  const trimmedVal = rawValue.trim();
  if (!trimmedKey) throw new Error('Secret key name is required.');
  if (!trimmedVal) {
    targetDb.prepare('DELETE FROM plugin_secrets WHERE plugin_id = ? AND secret_key = ?').run(pluginId, trimmedKey);
    return;
  }
  const encrypted = encryptPluginSecret(trimmedVal, targetDb);
  targetDb
    .prepare(
      'INSERT OR REPLACE INTO plugin_secrets (plugin_id, secret_key, encrypted_value, updated_at) VALUES (?, ?, ?, ?)'
    )
    .run(pluginId, trimmedKey, encrypted, new Date().toISOString());
}

export function listConfiguredPluginSecretKeys(pluginId: string, targetDb: DatabaseSync = db): string[] {
  const rows = targetDb
    .prepare('SELECT secret_key FROM plugin_secrets WHERE plugin_id = ? ORDER BY secret_key ASC')
    .all(pluginId) as Array<{ secret_key: string }>;
  return rows.map((r) => r.secret_key);
}

export function getDecryptedPluginSecret(
  pluginId: string,
  secretKey: string,
  targetDb: DatabaseSync = db
): string | null {
  const row = targetDb
    .prepare('SELECT encrypted_value FROM plugin_secrets WHERE plugin_id = ? AND secret_key = ?')
    .get(pluginId, secretKey) as { encrypted_value: string } | undefined;
  if (!row?.encrypted_value) return null;
  return decryptPluginSecret(row.encrypted_value, targetDb);
}

export function listPlugins(targetDb: DatabaseSync = db): PluginItem[] {
  const rows = targetDb
    .prepare(
      `SELECT id, name, description, version, latest_version, category, author, platforms_json,
              permissions_json, installed, enabled, config_json, secret_keys_json,
              requires_oauth, oauth_provider, actions_json, last_status, last_message, updated_at
       FROM plugins ORDER BY installed DESC, name ASC`
    )
    .all() as Array<Record<string, unknown>>;

  const secretRows = targetDb
    .prepare('SELECT plugin_id, secret_key FROM plugin_secrets')
    .all() as Array<{ plugin_id: string; secret_key: string }>;
  const secretMap = new Map<string, string[]>();
  for (const s of secretRows) {
    const arr = secretMap.get(s.plugin_id) || [];
    arr.push(s.secret_key);
    secretMap.set(s.plugin_id, arr);
  }

  return rows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    description: String(r.description),
    version: String(r.version),
    latestVersion: String(r.latest_version || r.version),
    category: (String(r.category || 'system') as PluginCategory),
    author: String(r.author || 'IRNIX Core'),
    platforms: JSON.parse(String(r.platforms_json || '["capital","terminal"]')),
    permissions: JSON.parse(String(r.permissions_json || '[]')),
    installed: Boolean(r.installed),
    enabled: Boolean(r.enabled),
    config: JSON.parse(String(r.config_json || '{}')),
    secretKeys: JSON.parse(String(r.secret_keys_json || '[]')),
    configuredSecrets: secretMap.get(String(r.id)) || [],
    requiresOAuth: Boolean(r.requires_oauth),
    oauthProvider: r.oauth_provider ? String(r.oauth_provider) : null,
    actions: JSON.parse(String(r.actions_json || '[]')),
    lastStatus: (String(r.last_status || 'untested') as PluginItem['lastStatus']),
    lastMessage: r.last_message ? String(r.last_message) : null,
    updatedAt: r.updated_at ? String(r.updated_at) : undefined,
  }));
}

export function getPluginById(id: string, targetDb: DatabaseSync = db): PluginItem | null {
  return listPlugins(targetDb).find((p) => p.id === id) || null;
}

export function updatePluginState(
  id: string,
  installed: boolean,
  enabled: boolean,
  config?: Record<string, unknown>,
  targetDb: DatabaseSync = db
): PluginItem | null {
  const existing = getPluginById(id, targetDb);
  if (!existing) return null;
  const nextConfig = config ? JSON.stringify(config) : JSON.stringify(existing.config || {});
  const nextEnabled = installed ? Boolean(enabled) : false;
  targetDb
    .prepare('UPDATE plugins SET installed = ?, enabled = ?, config_json = ?, updated_at = ? WHERE id = ?')
    .run(installed ? 1 : 0, nextEnabled ? 1 : 0, nextConfig, new Date().toISOString(), id);
  return getPluginById(id, targetDb);
}

export function upgradePluginVersion(id: string, targetDb: DatabaseSync = db): PluginItem | null {
  const existing = getPluginById(id, targetDb);
  if (!existing) return null;
  const targetVersion = existing.latestVersion || existing.version;
  targetDb
    .prepare('UPDATE plugins SET version = ?, installed = 1, updated_at = ? WHERE id = ?')
    .run(targetVersion, new Date().toISOString(), id);
  return getPluginById(id, targetDb);
}

export function updatePluginCheckResult(
  id: string,
  lastStatus: PluginItem['lastStatus'],
  lastMessage: string,
  targetDb: DatabaseSync = db
): void {
  targetDb
    .prepare('UPDATE plugins SET last_status = ?, last_message = ?, updated_at = ? WHERE id = ?')
    .run(lastStatus || 'untested', lastMessage, new Date().toISOString(), id);
}

export function addPluginLog(
  entry: Omit<PluginLogEntry, 'id' | 'createdAt'>,
  targetDb: DatabaseSync = db
): PluginLogEntry {
  const id = `plog_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const createdAt = new Date().toISOString();
  targetDb
    .prepare(
      'INSERT INTO plugin_logs (id, plugin_id, action, status, detail, actor, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    )
    .run(id, entry.pluginId, entry.action, entry.status, entry.detail, entry.actor, createdAt);
  return { ...entry, id, createdAt };
}

export function listPluginLogs(pluginId?: string, limit = 60, targetDb: DatabaseSync = db): PluginLogEntry[] {
  const rows = (
    pluginId
      ? targetDb
          .prepare(
            'SELECT id, plugin_id, action, status, detail, actor, created_at FROM plugin_logs WHERE plugin_id = ? ORDER BY created_at DESC LIMIT ?'
          )
          .all(pluginId, limit)
      : targetDb
          .prepare(
            'SELECT id, plugin_id, action, status, detail, actor, created_at FROM plugin_logs ORDER BY created_at DESC LIMIT ?'
          )
          .all(limit)
  ) as Array<Record<string, unknown>>;

  return rows.map((r) => ({
    id: String(r.id),
    pluginId: String(r.plugin_id),
    action: String(r.action),
    status: String(r.status) as PluginLogEntry['status'],
    detail: String(r.detail),
    actor: String(r.actor),
    createdAt: String(r.created_at),
  }));
}

/* ---------------- CUSTOM AGENTS (AGENT FACTORY) ---------------- */
export function listCustomAgents(): CustomAgent[] {
  const rows = db
    .prepare(
      'SELECT id, name, role, description, instructions, tools_json, triggers_json, permissions_json, risk_level, status, source, trusted, workflow_steps_json, created_at, updated_at FROM custom_agents ORDER BY updated_at DESC'
    )
    .all() as Array<Record<string, unknown>>;

  return rows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    role: String(r.role),
    description: String(r.description),
    instructions: String(r.instructions),
    tools: JSON.parse(String(r.tools_json || '[]')),
    triggers: JSON.parse(String(r.triggers_json || '[]')),
    permissions: JSON.parse(String(r.permissions_json || '[]')),
    riskLevel: String(r.risk_level || 'LOW') as CustomAgent['riskLevel'],
    status: String(r.status || 'active') as CustomAgent['status'],
    source: String(r.source || 'factory') as CustomAgent['source'],
    trusted: Boolean(r.trusted),
    workflowSteps: JSON.parse(String(r.workflow_steps_json || '[]')),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  }));
}

export function saveCustomAgent(
  agent: Omit<CustomAgent, 'id' | 'createdAt' | 'updatedAt'> & { id?: string; createdAt?: string }
): CustomAgent {
  const id = agent.id || `cag_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const now = new Date().toISOString();
  const createdAt = agent.createdAt || now;
  db.prepare(
    'INSERT OR REPLACE INTO custom_agents (id, name, role, description, instructions, tools_json, triggers_json, permissions_json, risk_level, status, source, trusted, workflow_steps_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(
    id,
    agent.name,
    agent.role,
    agent.description,
    agent.instructions,
    JSON.stringify(agent.tools),
    JSON.stringify(agent.triggers),
    JSON.stringify(agent.permissions),
    agent.riskLevel,
    agent.status,
    agent.source,
    agent.trusted ? 1 : 0,
    JSON.stringify(agent.workflowSteps),
    createdAt,
    now
  );
  return { ...agent, id, createdAt, updatedAt: now };
}

export function deleteCustomAgent(id: string) {
  db.prepare('DELETE FROM custom_agents WHERE id = ?').run(id);
}

/* ---------------- AGENT / WORKFLOW RUNS ---------------- */
export function listAgentRuns(): AgentRunRecord[] {
  const rows = db
    .prepare(
      'SELECT id, agent_id, agent_name, prompt, status, steps_json, result_summary, started_at, finished_at FROM agent_runs ORDER BY started_at DESC LIMIT 40'
    )
    .all() as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    agentId: String(r.agent_id),
    agentName: String(r.agent_name),
    prompt: String(r.prompt),
    status: String(r.status) as AgentRunRecord['status'],
    steps: JSON.parse(String(r.steps_json || '[]')),
    resultSummary: String(r.result_summary || ''),
    startedAt: String(r.started_at),
    finishedAt: r.finished_at ? String(r.finished_at) : null,
  }));
}

export function saveAgentRun(run: AgentRunRecord): AgentRunRecord {
  db.prepare(
    'INSERT OR REPLACE INTO agent_runs (id, agent_id, agent_name, prompt, status, steps_json, result_summary, started_at, finished_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(
    run.id,
    run.agentId,
    run.agentName,
    run.prompt,
    run.status,
    JSON.stringify(run.steps),
    run.resultSummary,
    run.startedAt,
    run.finishedAt ?? null
  );
  return run;
}

export function deleteAgentRun(id: string) {
  db.prepare('DELETE FROM agent_runs WHERE id = ?').run(id);
}

/* ---------------- MCP SERVERS ---------------- */
export function listMcpServers(): McpServerConfig[] {
  const rows = db
    .prepare(
      'SELECT id, name, transport, command_or_url, args_json, enabled, trusted, tools_json, last_checked_at, last_status, last_message FROM mcp_servers ORDER BY name ASC'
    )
    .all() as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    transport: String(r.transport) as McpServerConfig['transport'],
    commandOrUrl: String(r.command_or_url),
    args: JSON.parse(String(r.args_json || '[]')),
    enabled: Boolean(r.enabled),
    trusted: Boolean(r.trusted),
    tools: JSON.parse(String(r.tools_json || '[]')),
    lastCheckedAt: r.last_checked_at ? String(r.last_checked_at) : null,
    lastStatus: String(r.last_status || 'untested') as McpServerConfig['lastStatus'],
    lastMessage: r.last_message ? String(r.last_message) : null,
  }));
}

export function saveMcpServer(
  srv: Omit<McpServerConfig, 'id'> & { id?: string }
): McpServerConfig {
  const id = srv.id || `mcp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  db.prepare(
    'INSERT OR REPLACE INTO mcp_servers (id, name, transport, command_or_url, args_json, enabled, trusted, tools_json, last_checked_at, last_status, last_message) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(
    id,
    srv.name,
    srv.transport,
    srv.commandOrUrl,
    JSON.stringify(srv.args),
    srv.enabled ? 1 : 0,
    srv.trusted ? 1 : 0,
    JSON.stringify(srv.tools),
    srv.lastCheckedAt ?? null,
    srv.lastStatus,
    srv.lastMessage ?? null
  );
  return { ...srv, id };
}

export function deleteMcpServer(id: string) {
  db.prepare('DELETE FROM mcp_servers WHERE id = ?').run(id);
}

export function getDb(): DatabaseSync {
  return db;
}

export function getDbPath(): string {
  return DB_PATH;
}

export function getDatabaseStorageStatus(): {
  dataDirectoryConfigured: boolean;
  persistentDataRequired: boolean;
  persistentDataMountDetected: boolean;
} {
  return {
    dataDirectoryConfigured: Boolean(configuredDataDir) || fs.existsSync(DATA_DIR),
    persistentDataRequired,
    persistentDataMountDetected: hasDedicatedDataMount(),
  };
}

export function assertPersistentStorageReady(targetDb: DatabaseSync = db): {
  persistent: boolean;
  dbPath: string;
  error: string | null;
} {
  try {
    const dbList = targetDb.prepare('PRAGMA database_list').all() as Array<{ name?: string; file?: string }>;
    const mainDb = dbList.find((row) => row.name === 'main');
    const resolvedFile = (mainDb?.file || '').trim();
    if (!resolvedFile) {
      return {
        persistent: false,
        dbPath: ':memory:',
        error: 'Persistent disk SQLite database is required; temporary in-memory storage is disabled.',
      };
    }
    fs.accessSync(path.dirname(resolvedFile), fs.constants.W_OK);
    targetDb.prepare('SELECT 1 AS ok').get();
    return {
      persistent: true,
      dbPath: resolvedFile,
      error: null,
    };
  } catch (err) {
    return {
      persistent: false,
      dbPath: DB_PATH,
      error: err instanceof Error ? err.message : 'Persistent SQLite storage is unavailable or read-only.',
    };
  }
}

export function getOrCreateInternalActivationSecret(targetDb: DatabaseSync = db): string {
  const envSecret = (process.env.IRNIX_ACTIVATION_SECRET || '').trim();
  if (envSecret.length >= 32) {
    return envSecret;
  }
  const existing = targetDb
    .prepare('SELECT value_json FROM settings WHERE key = ?')
    .get('activation_hmac_secret') as { value_json: string } | undefined;
  if (existing?.value_json) {
    try {
      const parsed = JSON.parse(existing.value_json) as { secret?: string };
      if (typeof parsed.secret === 'string' && parsed.secret.length >= 32) {
        return parsed.secret;
      }
    } catch {
      // Regenerate below if corrupted
    }
  }
  const generated = crypto.randomBytes(32).toString('hex');
  targetDb
    .prepare('INSERT OR REPLACE INTO settings (key, value_json) VALUES (?, ?)')
    .run('activation_hmac_secret', JSON.stringify({ secret: generated }));
  return generated;
}
