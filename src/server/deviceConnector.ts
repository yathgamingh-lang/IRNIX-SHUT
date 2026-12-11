import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type {
  AndroidPermissionsState,
  CallAutomationEvent,
  CallAutomationRule,
  ConnectorCommandRecord,
  ConnectorDevice,
  ConnectorDeviceStatus,
  ConnectorPairingSession,
  ConnectorPlatform,
  DistributionConfig,
} from '../core/types.ts';
import { DEFAULT_DISTRIBUTION_CONFIG } from '../core/defaultSettings.ts';
import { getDb, getOrCreateInternalActivationSecret } from './db.ts';

export { DEFAULT_DISTRIBUTION_CONFIG };

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const DEFAULT_PERMISSIONS: AndroidPermissionsState = {
  mediaProjection: false,
  accessibilityService: false,
  callScreeningRole: false,
  notifications: false,
};

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function safeEqualHex(aHex: string, bHex: string): boolean {
  if (aHex.length !== bHex.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(aHex, 'utf8'), Buffer.from(bHex, 'utf8'));
  } catch {
    return false;
  }
}

export function generatePairingCode(): string {
  const bytes = crypto.randomBytes(8);
  let out = '';
  for (let i = 0; i < 8; i++) {
    out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return `${out.slice(0, 4)}-${out.slice(4, 8)}`;
}

export function normalizePairingCode(raw: string): string {
  const clean = (raw || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (clean.length !== 8) return '';
  return `${clean.slice(0, 4)}-${clean.slice(4, 8)}`;
}

export function normalizePhoneNumber(raw: string): string {
  const trimmed = (raw || '').trim();
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 6 || digits.length > 15) return '';
  return hasPlus ? `+${digits}` : digits;
}

export interface InterpretedMobileCommand {
  actionType: ConnectorCommandRecord['actionType'];
  requiresPermission: ConnectorCommandRecord['requiresPermission'];
  params: Record<string, string>;
  summary: string;
}

export function interpretMobileCommand(commandText: string): InterpretedMobileCommand {
  const text = (commandText || '').trim();
  const lower = text.toLowerCase();

  // Call rejection automation intent
  const callRejectMatch = text.match(
    /(?:if|when)\s+([+\d\s().-]{6,22})\s+calls?(?:\s+me)?(?:,)?\s*(?:automatically\s+)?(?:reject|block|decline)/i
  ) || text.match(/(?:reject|block|decline)\s+(?:all\s+)?calls?\s+(?:from\s+)?([+\d\s().-]{6,22})/i);

  if (callRejectMatch) {
    const phone = normalizePhoneNumber(callRejectMatch[1]);
    if (phone) {
      return {
        actionType: 'add_call_rule',
        requiresPermission: 'callScreeningRole',
        params: { phoneNumber: phone, action: 'reject', label: 'Voice/Command Rule' },
        summary: `Create Smart Call Control rule to automatically reject incoming calls from ${phone}.`,
      };
    }
  }

  // Screen start/stop
  if (/(?:show|start|share|view|stream)\s+(?:the\s+|my\s+)?(?:phone\s+)?screen/i.test(lower)) {
    return {
      actionType: 'screen_start',
      requiresPermission: 'mediaProjection',
      params: { quality: 'medium' },
      summary: 'Request explicit Android MediaProjection consent to stream live mobile screen.',
    };
  }
  if (/stop\s+(?:the\s+)?(?:screen\s*(?:share|view|stream)|sharing)/i.test(lower)) {
    return {
      actionType: 'screen_stop',
      requiresPermission: null,
      params: {},
      summary: 'Stop active live mobile screen sharing session.',
    };
  }

  // Disconnect
  if (/(?:disconnect|unlink)\s+(?:the\s+|my\s+)?(?:phone|device|mobile)/i.test(lower)) {
    return {
      actionType: 'disconnect_device',
      requiresPermission: null,
      params: {},
      summary: 'Disconnect the active paired Android RIVALRI link.',
    };
  }

  // Battery / Telemetry
  if (/\b(?:battery|charging|status|connection|ping|signal|telemetry)\b/i.test(lower)) {
    return {
      actionType: 'get_status',
      requiresPermission: null,
      params: {},
      summary: 'Query live battery percentage, charging state, and permission health from phone.',
    };
  }

  // Open specific Android apps
  const openAppMatch = text.match(/(?:open|launch|start)\s+(?:my\s+|the\s+)?([a-z0-9\s._-]{2,40})/i);
  if (openAppMatch) {
    const appTarget = openAppMatch[1].trim().toLowerCase();
    return {
      actionType: 'open_app',
      requiresPermission: 'accessibilityService',
      params: { appTarget },
      summary: `Open "${appTarget}" on connected Android device (requires Accessibility / App Launcher permission).`,
    };
  }

  // Navigation gestures
  if (/\bscroll\s+(down|up|left|right)\b/i.test(lower)) {
    const dir = lower.match(/\bscroll\s+(down|up|left|right)\b/i)![1];
    return {
      actionType: 'accessibility_gesture',
      requiresPermission: 'accessibilityService',
      params: { gesture: `scroll_${dir}` },
      summary: `Perform remote scroll ${dir} gesture on Android device.`,
    };
  }
  if (/\b(go\s+)?back\b/i.test(lower)) {
    return {
      actionType: 'accessibility_gesture',
      requiresPermission: 'accessibilityService',
      params: { gesture: 'back' },
      summary: 'Trigger Android Back navigation action.',
    };
  }
  if (/\b(go\s+)?home\b/i.test(lower)) {
    return {
      actionType: 'accessibility_gesture',
      requiresPermission: 'accessibilityService',
      params: { gesture: 'home' },
      summary: 'Return Android device to Home screen.',
    };
  }
  if (/\brecents\b/i.test(lower)) {
    return {
      actionType: 'accessibility_gesture',
      requiresPermission: 'accessibilityService',
      params: { gesture: 'recents' },
      summary: 'Open Android recent apps overview.',
    };
  }

  const inputMatch = text.match(/(?:type|input|enter)\s+["']?(.+?)["']?$/i);
  if (inputMatch) {
    return {
      actionType: 'input_text',
      requiresPermission: 'accessibilityService',
      params: { text: inputMatch[1].slice(0, 500) },
      summary: `Input text into currently focused Android field.`,
    };
  }

  return {
    actionType: 'unknown',
    requiresPermission: null,
    params: { raw: text.slice(0, 300) },
    summary: `Unrecognized mobile command: "${text.slice(0, 80)}". Supported commands include Open Camera, Show Phone Screen, Check Battery, Scroll Down, Go Home, and Reject Calls.`,
  };
}

function rowToDevice(r: Record<string, unknown>): ConnectorDevice {
  let perms: AndroidPermissionsState = { ...DEFAULT_PERMISSIONS };
  try {
    perms = { ...DEFAULT_PERMISSIONS, ...JSON.parse(String(r.permissions_json || '{}')) };
  } catch {
    perms = { ...DEFAULT_PERMISSIONS };
  }
  return {
    deviceId: String(r.device_id),
    ownerUid: String(r.owner_uid),
    ownerEmail: r.owner_email ? String(r.owner_email) : null,
    deviceName: String(r.device_name),
    platform: String(r.platform) as ConnectorPlatform,
    modelName: String(r.model_name),
    osVersion: String(r.os_version),
    appVersion: String(r.app_version),
    status: String(r.status) as ConnectorDeviceStatus,
    online: Boolean(r.online),
    subnetHint: r.subnet_hint ? String(r.subnet_hint) : null,
    batteryLevel: typeof r.battery_level === 'number' ? r.battery_level : null,
    isCharging: Boolean(r.is_charging),
    connectionQuality: String(r.connection_quality || 'good') as ConnectorDevice['connectionQuality'],
    relayMode: String(r.relay_mode || 'cloud_websocket_relay') as ConnectorDevice['relayMode'],
    screenSharingActive: Boolean(r.screen_sharing_active),
    permissions: perms,
    pairedWithDeviceId: r.paired_with_device_id ? String(r.paired_with_device_id) : null,
    lastSeenAt: String(r.last_seen_at),
    createdAt: String(r.created_at),
  };
}

function rowToCallRule(r: Record<string, unknown>): CallAutomationRule {
  return {
    id: String(r.id),
    deviceId: String(r.device_id),
    ownerUid: String(r.owner_uid),
    phoneNumber: String(r.phone_number),
    label: String(r.label),
    action: String(r.action) as CallAutomationRule['action'],
    enabled: Boolean(r.enabled),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

export function createDeviceConnectorService(db: DatabaseSync = getDb()) {
  function getSecret(): string {
    return getOrCreateInternalActivationSecret(db);
  }

  function hmacToken(token: string): string {
    return crypto.createHmac('sha256', getSecret()).update(token, 'utf8').digest('hex');
  }

  function registerDevice(input: {
    deviceId?: string;
    ownerUid: string;
    ownerEmail?: string | null;
    deviceName: string;
    platform: ConnectorPlatform;
    modelName?: string;
    osVersion?: string;
    appVersion?: string;
    online?: boolean;
    subnetHint?: string | null;
    batteryLevel?: number | null;
    isCharging?: boolean;
    permissions?: Partial<AndroidPermissionsState>;
  }): { device: ConnectorDevice; deviceToken?: string } {
    const ownerUid = input.ownerUid.trim();
    if (!ownerUid) throw new Error('Authenticated ownerUid is required to register a connector device.');
    const platform: ConnectorPlatform = input.platform === 'android' ? 'android' : 'windows';
    const deviceId =
      (input.deviceId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80) ||
      `${platform}_${crypto.randomBytes(8).toString('hex')}`;
    const nowIso = new Date().toISOString();

    const existing = db
      .prepare('SELECT * FROM connector_devices WHERE device_id = ?')
      .get(deviceId) as Record<string, unknown> | undefined;

    if (existing && String(existing.owner_uid) !== ownerUid) {
      throw new Error('Device ID belongs to a different account.');
    }

    const perms: AndroidPermissionsState = {
      ...DEFAULT_PERMISSIONS,
      ...(existing ? JSON.parse(String(existing.permissions_json || '{}')) : {}),
      ...(input.permissions || {}),
    };

    const existingStatus = existing ? (String(existing.status) as ConnectorDeviceStatus) : 'available';
    const status: ConnectorDeviceStatus = existingStatus === 'revoked' ? 'available' : existingStatus;

    let rawDeviceToken: string | undefined;
    let tokenHash = existing?.token_hash ? String(existing.token_hash) : null;
    let tokenPrefix = existing?.token_prefix ? String(existing.token_prefix) : null;

    if (!tokenHash || existingStatus === 'revoked') {
      rawDeviceToken = `irnix_conn_${crypto.randomBytes(24).toString('hex')}`;
      tokenHash = hmacToken(rawDeviceToken);
      tokenPrefix = rawDeviceToken.slice(0, 16);
    }

    const deviceName =
      (input.deviceName || (platform === 'android' ? 'Android RIVALRI' : 'Windows CAPITAL'))
        .trim()
        .slice(0, 80);

    if (existing) {
      db.prepare(
        `UPDATE connector_devices
           SET owner_email = COALESCE(?, owner_email),
               device_name = ?,
               model_name = ?,
               os_version = ?,
               app_version = ?,
               token_hash = ?,
               token_prefix = ?,
               status = ?,
               online = ?,
               subnet_hint = COALESCE(?, subnet_hint),
               battery_level = COALESCE(?, battery_level),
               is_charging = ?,
               permissions_json = ?,
               last_seen_at = ?
         WHERE device_id = ?`
      ).run(
        input.ownerEmail ?? null,
        deviceName,
        (input.modelName || String(existing.model_name || 'Standard')).slice(0, 80),
        (input.osVersion || String(existing.os_version || 'Unknown')).slice(0, 48),
        (input.appVersion || String(existing.app_version || '1.0.0')).slice(0, 32),
        tokenHash,
        tokenPrefix,
        status,
        input.online === false ? 0 : 1,
        input.subnetHint ?? null,
        typeof input.batteryLevel === 'number' ? input.batteryLevel : null,
        input.isCharging ? 1 : 0,
        JSON.stringify(perms),
        nowIso,
        deviceId
      );
    } else {
      db.prepare(
        `INSERT INTO connector_devices (
          device_id, owner_uid, owner_email, device_name, platform, model_name, os_version, app_version,
          token_hash, token_prefix, status, online, subnet_hint, battery_level, is_charging,
          connection_quality, relay_mode, screen_sharing_active, permissions_json, paired_with_device_id,
          last_seen_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'good', 'cloud_websocket_relay', 0, ?, NULL, ?, ?)`
      ).run(
        deviceId,
        ownerUid,
        input.ownerEmail ?? null,
        deviceName,
        platform,
        (input.modelName || (platform === 'android' ? 'Android Device' : 'Windows Workstation')).slice(0, 80),
        (input.osVersion || (platform === 'android' ? 'Android 14' : 'Windows 11')).slice(0, 48),
        (input.appVersion || '1.0.0').slice(0, 32),
        tokenHash,
        tokenPrefix,
        status,
        input.online === false ? 0 : 1,
        input.subnetHint ?? null,
        typeof input.batteryLevel === 'number' ? input.batteryLevel : null,
        input.isCharging ? 1 : 0,
        JSON.stringify(perms),
        nowIso,
        nowIso
      );
    }

    const saved = getDevice(deviceId)!;
    return rawDeviceToken ? { device: saved, deviceToken: rawDeviceToken } : { device: saved };
  }

  function authenticateDeviceToken(deviceId: string, deviceToken: string): ConnectorDevice | null {
    const cleanId = (deviceId || '').trim();
    const cleanTok = (deviceToken || '').trim();
    if (!cleanId || !cleanTok.startsWith('irnix_conn_')) return null;

    const row = db
      .prepare('SELECT * FROM connector_devices WHERE device_id = ?')
      .get(cleanId) as Record<string, unknown> | undefined;
    if (!row || String(row.status) === 'revoked' || !row.token_hash) return null;

    const expectedHash = hmacToken(cleanTok);
    if (!safeEqualHex(expectedHash, String(row.token_hash))) return null;
    return rowToDevice(row);
  }

  function getDevice(deviceId: string): ConnectorDevice | null {
    const row = db
      .prepare('SELECT * FROM connector_devices WHERE device_id = ?')
      .get(deviceId) as Record<string, unknown> | undefined;
    return row ? rowToDevice(row) : null;
  }

  function listAvailableAndroidDevices(ownerUid: string): ConnectorDevice[] {
    const rows = db
      .prepare(
        `SELECT * FROM connector_devices
          WHERE owner_uid = ? AND platform = 'android' AND status != 'revoked'
          ORDER BY online DESC, last_seen_at DESC`
      )
      .all(ownerUid) as Array<Record<string, unknown>>;
    return rows.map(rowToDevice);
  }

  function listPairedDevices(ownerUid: string): ConnectorDevice[] {
    const rows = db
      .prepare(
        `SELECT * FROM connector_devices
          WHERE owner_uid = ? AND status IN ('paired', 'disconnected')
          ORDER BY online DESC, last_seen_at DESC`
      )
      .all(ownerUid) as Array<Record<string, unknown>>;
    return rows.map(rowToDevice);
  }

  function updateDeviceHeartbeat(
    deviceId: string,
    patch: {
      online?: boolean;
      batteryLevel?: number | null;
      isCharging?: boolean;
      subnetHint?: string | null;
      connectionQuality?: ConnectorDevice['connectionQuality'];
      relayMode?: ConnectorDevice['relayMode'];
      screenSharingActive?: boolean;
      permissions?: Partial<AndroidPermissionsState>;
    }
  ): ConnectorDevice | null {
    const existing = getDevice(deviceId);
    if (!existing) return null;
    const nowIso = new Date().toISOString();
    const perms = patch.permissions ? { ...existing.permissions, ...patch.permissions } : existing.permissions;

    db.prepare(
      `UPDATE connector_devices
         SET online = COALESCE(?, online),
             battery_level = COALESCE(?, battery_level),
             is_charging = COALESCE(?, is_charging),
             subnet_hint = COALESCE(?, subnet_hint),
             connection_quality = COALESCE(?, connection_quality),
             relay_mode = COALESCE(?, relay_mode),
             screen_sharing_active = COALESCE(?, screen_sharing_active),
             permissions_json = ?,
             last_seen_at = ?
       WHERE device_id = ?`
    ).run(
      typeof patch.online === 'boolean' ? (patch.online ? 1 : 0) : null,
      typeof patch.batteryLevel === 'number' ? patch.batteryLevel : null,
      typeof patch.isCharging === 'boolean' ? (patch.isCharging ? 1 : 0) : null,
      patch.subnetHint !== undefined ? patch.subnetHint : null,
      patch.connectionQuality ?? null,
      patch.relayMode ?? null,
      typeof patch.screenSharingActive === 'boolean' ? (patch.screenSharingActive ? 1 : 0) : null,
      JSON.stringify(perms),
      nowIso,
      deviceId
    );
    return getDevice(deviceId);
  }

  function initiatePairing(input: {
    ownerUid: string;
    windowsDeviceId: string;
    androidDeviceId: string;
    ttlSeconds?: number;
  }): {
    sessionId: string;
    pairingCode: string;
    expiresAt: string;
    androidDevice: ConnectorDevice;
  } {
    const androidDev = getDevice(input.androidDeviceId);
    if (!androidDev || androidDev.ownerUid !== input.ownerUid || androidDev.platform !== 'android') {
      throw new Error('Selected Android RIVALRI device was not found under your account.');
    }
    if (androidDev.status === 'revoked') {
      throw new Error('This Android device was revoked. Re-register from IRNIX RIVALRI first.');
    }

    const ttlSeconds = Math.max(30, Math.min(600, Math.floor(input.ttlSeconds ?? 180)));
    const nowIso = new Date().toISOString();
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString();
    const sessionId = `pair_${Date.now()}_${crypto.randomBytes(5).toString('hex')}`;
    const pairingCode = generatePairingCode();

    // Expire previous pending sessions for the same Android target
    db.prepare(
      "UPDATE connector_pairing_sessions SET status = 'expired' WHERE android_device_id = ? AND status = 'pending'"
    ).run(androidDev.deviceId);

    db.prepare(
      `INSERT INTO connector_pairing_sessions (
        id, owner_uid, code_hash, windows_device_id, android_device_id, status, attempts, max_attempts, created_at, expires_at, verified_at
      ) VALUES (?, ?, ?, ?, ?, 'pending', 0, 5, ?, ?, NULL)`
    ).run(
      sessionId,
      input.ownerUid,
      sha256Hex(pairingCode),
      input.windowsDeviceId,
      androidDev.deviceId,
      nowIso,
      expiresAt
    );

    return { sessionId, pairingCode, expiresAt, androidDevice: androidDev };
  }

  function verifyPairingCode(input: {
    ownerUid: string;
    androidDeviceId: string;
    pairingCode: string;
    nowMs?: number;
  }): {
    ok: boolean;
    httpStatus: number;
    code: 'VERIFIED' | 'INVALID_FORMAT' | 'INVALID_CODE' | 'EXPIRED' | 'LOCKED' | 'ALREADY_USED' | 'OWNER_MISMATCH';
    message: string;
    androidDevice?: ConnectorDevice;
    windowsDeviceId?: string;
    deviceToken?: string;
    sessionId?: string;
  } {
    const norm = normalizePairingCode(input.pairingCode);
    if (!norm) {
      return {
        ok: false,
        httpStatus: 400,
        code: 'INVALID_FORMAT',
        message: 'Pairing code must be 8 alphanumeric characters (e.g. XXXX-XXXX).',
      };
    }

    const nowMs = input.nowMs ?? Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const pendingRow = db
      .prepare(
        `SELECT * FROM connector_pairing_sessions
          WHERE android_device_id = ? AND status = 'pending'
          ORDER BY created_at DESC LIMIT 1`
      )
      .get(input.androidDeviceId) as Record<string, unknown> | undefined;

    if (!pendingRow) {
      // Check if an already verified/locked session matches code hash for replay transparency
      const codeMatch = db
        .prepare('SELECT status FROM connector_pairing_sessions WHERE android_device_id = ? AND code_hash = ? ORDER BY created_at DESC LIMIT 1')
        .get(input.androidDeviceId, sha256Hex(norm)) as { status?: string } | undefined;
      if (codeMatch?.status === 'verified') {
        return {
          ok: false,
          httpStatus: 409,
          code: 'ALREADY_USED',
          message: 'Pairing code has already been used.',
        };
      }
      if (codeMatch?.status === 'locked') {
        return {
          ok: false,
          httpStatus: 429,
          code: 'LOCKED',
          message: 'Pairing locked after 5 failed attempts. Initiate a fresh pairing code from Windows.',
        };
      }
      return {
        ok: false,
        httpStatus: 404,
        code: 'EXPIRED',
        message: 'No active pairing code found for this device. Click the device on Windows to generate a code.',
      };
    }

    if (String(pendingRow.owner_uid) !== input.ownerUid) {
      return {
        ok: false,
        httpStatus: 403,
        code: 'OWNER_MISMATCH',
        message: 'Both devices must be signed into the same IRNIX account.',
      };
    }

    if (nowMs > Date.parse(String(pendingRow.expires_at))) {
      db.prepare("UPDATE connector_pairing_sessions SET status = 'expired' WHERE id = ?").run(
        String(pendingRow.id)
      );
      return {
        ok: false,
        httpStatus: 410,
        code: 'EXPIRED',
        message: 'Pairing code expired. Request a new code from IRNIX CAPITAL.',
      };
    }

    const submittedHash = sha256Hex(norm);
    if (!safeEqualHex(submittedHash, String(pendingRow.code_hash))) {
      const nextAttempts = Number(pendingRow.attempts || 0) + 1;
      const maxAttempts = Number(pendingRow.max_attempts || 5);
      const isLocked = nextAttempts >= maxAttempts;
      db.prepare('UPDATE connector_pairing_sessions SET attempts = ?, status = ? WHERE id = ?').run(
        nextAttempts,
        isLocked ? 'locked' : 'pending',
        String(pendingRow.id)
      );
      if (isLocked) {
        return {
          ok: false,
          httpStatus: 429,
          code: 'LOCKED',
          message: 'Pairing locked after 5 invalid code attempts. Request a new code on Windows.',
        };
      }
      return {
        ok: false,
        httpStatus: 401,
        code: 'INVALID_CODE',
        message: `Incorrect pairing code (${nextAttempts}/${maxAttempts} attempts).`,
      };
    }

    const newConnToken = `irnix_conn_${crypto.randomBytes(24).toString('hex')}`;
    const tokenHash = hmacToken(newConnToken);
    const tokenPrefix = newConnToken.slice(0, 16);
    const winId = String(pendingRow.windows_device_id);
    const androidId = String(pendingRow.android_device_id);

    db.exec('BEGIN IMMEDIATE');
    try {
      const res = db
        .prepare(
          "UPDATE connector_pairing_sessions SET status = 'verified', verified_at = ? WHERE id = ? AND status = 'pending'"
        )
        .run(nowIso, String(pendingRow.id));
      if (res.changes !== 1) {
        db.exec('ROLLBACK');
        return {
          ok: false,
          httpStatus: 409,
          code: 'ALREADY_USED',
          message: 'Pairing code already consumed.',
        };
      }

      // Compute subnet optimization mode between Windows and Android
      const winDev = getDevice(winId);
      const andDev = getDevice(androidId);
      const sameSubnet =
        Boolean(winDev?.subnetHint) &&
        Boolean(andDev?.subnetHint) &&
        winDev?.subnetHint === andDev?.subnetHint;
      const relayMode = sameSubnet ? 'same_lan_optimized' : 'cloud_websocket_relay';

      db.prepare(
        `UPDATE connector_devices
           SET status = 'paired',
               paired_with_device_id = ?,
               token_hash = ?,
               token_prefix = ?,
               relay_mode = ?,
               online = 1,
               last_seen_at = ?
         WHERE device_id = ?`
      ).run(winId, tokenHash, tokenPrefix, relayMode, nowIso, androidId);

      if (winDev) {
        db.prepare(
          `UPDATE connector_devices
             SET status = 'paired',
                 paired_with_device_id = ?,
                 relay_mode = ?,
                 last_seen_at = ?
           WHERE device_id = ?`
        ).run(androidId, relayMode, nowIso, winId);
      }

      db.exec('COMMIT');
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore
      }
      throw err;
    }

    return {
      ok: true,
      httpStatus: 200,
      code: 'VERIFIED',
      message: 'DEVICE CONNECTED SUCCESSFULLY',
      androidDevice: getDevice(androidId)!,
      windowsDeviceId: winId,
      deviceToken: newConnToken,
      sessionId: String(pendingRow.id),
    };
  }

  function renameDevice(ownerUid: string, deviceId: string, deviceName: string): ConnectorDevice {
    const dev = getDevice(deviceId);
    if (!dev || dev.ownerUid !== ownerUid) {
      throw new Error('Device not found under your account.');
    }
    const clean = deviceName.trim().slice(0, 80);
    if (!clean) throw new Error('Device name cannot be empty.');
    db.prepare('UPDATE connector_devices SET device_name = ? WHERE device_id = ?').run(clean, deviceId);
    return getDevice(deviceId)!;
  }

  function setDeviceLinkState(
    ownerUid: string,
    deviceId: string,
    action: 'disconnect' | 'reconnect' | 'revoke'
  ): ConnectorDevice {
    const dev = getDevice(deviceId);
    if (!dev || dev.ownerUid !== ownerUid) {
      throw new Error('Device not found under your account.');
    }
    const nowIso = new Date().toISOString();
    if (action === 'disconnect') {
      db.prepare(
        `UPDATE connector_devices
           SET status = 'disconnected', screen_sharing_active = 0, last_seen_at = ?
         WHERE device_id = ?`
      ).run(nowIso, deviceId);
    } else if (action === 'reconnect') {
      if (dev.status === 'revoked') {
        throw new Error('Revoked devices cannot reconnect. Complete fresh XXXX-XXXX pairing.');
      }
      db.prepare(
        `UPDATE connector_devices
           SET status = 'paired', last_seen_at = ?
         WHERE device_id = ?`
      ).run(nowIso, deviceId);
    } else {
      db.prepare(
        `UPDATE connector_devices
           SET status = 'revoked', online = 0, screen_sharing_active = 0, token_hash = NULL, paired_with_device_id = NULL, last_seen_at = ?
         WHERE device_id = ?`
      ).run(nowIso, deviceId);
    }
    return getDevice(deviceId)!;
  }

  function createCommandRecord(input: {
    targetDeviceId: string;
    sourceDeviceId: string | null;
    commandText: string;
    actionType: ConnectorCommandRecord['actionType'];
    params: Record<string, string>;
    status: ConnectorCommandRecord['status'];
    requiresPermission: ConnectorCommandRecord['requiresPermission'];
    resultSummary: string;
  }): ConnectorCommandRecord {
    const id = `cmd_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const createdAt = new Date().toISOString();
    const completedAt =
      input.status === 'completed' || input.status === 'permission_required' || input.status === 'failed'
        ? createdAt
        : null;
    db.prepare(
      `INSERT INTO connector_commands (
        id, target_device_id, source_device_id, command_text, action_type, params_json,
        status, requires_permission, result_summary, created_at, completed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      input.targetDeviceId,
      input.sourceDeviceId,
      input.commandText,
      input.actionType,
      JSON.stringify(input.params),
      input.status,
      input.requiresPermission,
      input.resultSummary,
      createdAt,
      completedAt
    );
    return {
      id,
      targetDeviceId: input.targetDeviceId,
      sourceDeviceId: input.sourceDeviceId,
      commandText: input.commandText,
      actionType: input.actionType,
      params: input.params,
      status: input.status,
      requiresPermission: input.requiresPermission,
      resultSummary: input.resultSummary,
      createdAt,
      completedAt,
    };
  }

  function updateCommandResult(
    commandId: string,
    status: ConnectorCommandRecord['status'],
    resultSummary: string
  ): ConnectorCommandRecord | null {
    const completedAt = new Date().toISOString();
    db.prepare(
      'UPDATE connector_commands SET status = ?, result_summary = ?, completed_at = ? WHERE id = ?'
    ).run(status, resultSummary.slice(0, 500), completedAt, commandId);
    const row = db.prepare('SELECT * FROM connector_commands WHERE id = ?').get(commandId) as
      | Record<string, unknown>
      | undefined;
    if (!row) return null;
    return {
      id: String(row.id),
      targetDeviceId: String(row.target_device_id),
      sourceDeviceId: row.source_device_id ? String(row.source_device_id) : null,
      commandText: String(row.command_text),
      actionType: String(row.action_type) as ConnectorCommandRecord['actionType'],
      params: JSON.parse(String(row.params_json || '{}')),
      status: String(row.status) as ConnectorCommandRecord['status'],
      requiresPermission: (row.requires_permission as ConnectorCommandRecord['requiresPermission']) || null,
      resultSummary: String(row.result_summary),
      createdAt: String(row.created_at),
      completedAt: row.completed_at ? String(row.completed_at) : null,
    };
  }

  function listCommandsForDevice(deviceId: string, limitCount = 30): ConnectorCommandRecord[] {
    const rows = db
      .prepare('SELECT * FROM connector_commands WHERE target_device_id = ? ORDER BY created_at DESC LIMIT ?')
      .all(deviceId, limitCount) as Array<Record<string, unknown>>;
    return rows.map((row) => ({
      id: String(row.id),
      targetDeviceId: String(row.target_device_id),
      sourceDeviceId: row.source_device_id ? String(row.source_device_id) : null,
      commandText: String(row.command_text),
      actionType: String(row.action_type) as ConnectorCommandRecord['actionType'],
      params: JSON.parse(String(row.params_json || '{}')),
      status: String(row.status) as ConnectorCommandRecord['status'],
      requiresPermission: (row.requires_permission as ConnectorCommandRecord['requiresPermission']) || null,
      resultSummary: String(row.result_summary),
      createdAt: String(row.created_at),
      completedAt: row.completed_at ? String(row.completed_at) : null,
    }));
  }

  /* ---------------- SMART CALL CONTROL ---------------- */
  function listCallRules(ownerUid: string, deviceId?: string): CallAutomationRule[] {
    const rows = deviceId
      ? (db
          .prepare('SELECT * FROM call_automation_rules WHERE owner_uid = ? AND device_id = ? ORDER BY updated_at DESC')
          .all(ownerUid, deviceId) as Array<Record<string, unknown>>)
      : (db
          .prepare('SELECT * FROM call_automation_rules WHERE owner_uid = ? ORDER BY updated_at DESC')
          .all(ownerUid) as Array<Record<string, unknown>>);
    return rows.map(rowToCallRule);
  }

  function createCallRule(input: {
    ownerUid: string;
    deviceId: string;
    phoneNumber: string;
    label?: string;
    action: CallAutomationRule['action'];
    enabled?: boolean;
  }): CallAutomationRule {
    const phone = normalizePhoneNumber(input.phoneNumber);
    if (!phone) {
      throw new Error('Valid phone number (6-15 digits, optional leading +) is required.');
    }
    const action = input.action === 'allow' || input.action === 'screen' ? input.action : 'reject';
    const id = `crule_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const nowIso = new Date().toISOString();
    db.prepare(
      `INSERT INTO call_automation_rules (id, device_id, owner_uid, phone_number, label, action, enabled, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      input.deviceId,
      input.ownerUid,
      phone,
      (input.label || 'Contact Rule').trim().slice(0, 60),
      action,
      input.enabled === false ? 0 : 1,
      nowIso,
      nowIso
    );
    return rowToCallRule(
      db.prepare('SELECT * FROM call_automation_rules WHERE id = ?').get(id) as Record<string, unknown>
    );
  }

  function updateCallRule(
    ownerUid: string,
    ruleId: string,
    patch: Partial<Pick<CallAutomationRule, 'phoneNumber' | 'label' | 'action' | 'enabled'>>
  ): CallAutomationRule {
    const existing = db
      .prepare('SELECT * FROM call_automation_rules WHERE id = ? AND owner_uid = ?')
      .get(ruleId, ownerUid) as Record<string, unknown> | undefined;
    if (!existing) throw new Error('Call automation rule not found.');

    const phone = patch.phoneNumber !== undefined ? normalizePhoneNumber(patch.phoneNumber) : String(existing.phone_number);
    if (!phone) throw new Error('Invalid phone number.');
    const label = patch.label !== undefined ? patch.label.trim().slice(0, 60) : String(existing.label);
    const action =
      patch.action === 'allow' || patch.action === 'screen' || patch.action === 'reject'
        ? patch.action
        : (String(existing.action) as CallAutomationRule['action']);
    const enabled = typeof patch.enabled === 'boolean' ? (patch.enabled ? 1 : 0) : Number(existing.enabled);
    const nowIso = new Date().toISOString();

    db.prepare(
      'UPDATE call_automation_rules SET phone_number = ?, label = ?, action = ?, enabled = ?, updated_at = ? WHERE id = ?'
    ).run(phone, label, action, enabled, nowIso, ruleId);

    return rowToCallRule(
      db.prepare('SELECT * FROM call_automation_rules WHERE id = ?').get(ruleId) as Record<string, unknown>
    );
  }

  function deleteCallRule(ownerUid: string, ruleId: string): boolean {
    const res = db
      .prepare('DELETE FROM call_automation_rules WHERE id = ? AND owner_uid = ?')
      .run(ruleId, ownerUid);
    return res.changes > 0;
  }

  function recordCallEvent(input: {
    deviceId: string;
    ruleId?: string | null;
    callerNumber: string;
    outcome: CallAutomationEvent['outcome'];
    detail: string;
  }): CallAutomationEvent {
    const id = `cevt_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const createdAt = new Date().toISOString();
    db.prepare(
      'INSERT INTO call_automation_events (id, device_id, rule_id, caller_number, outcome, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(id, input.deviceId, input.ruleId ?? null, input.callerNumber, input.outcome, input.detail.slice(0, 300), createdAt);
    return {
      id,
      deviceId: input.deviceId,
      ruleId: input.ruleId ?? null,
      callerNumber: input.callerNumber,
      outcome: input.outcome,
      detail: input.detail,
      createdAt,
    };
  }

  function listCallEvents(deviceId: string, limitCount = 40): CallAutomationEvent[] {
    const rows = db
      .prepare('SELECT * FROM call_automation_events WHERE device_id = ? ORDER BY created_at DESC LIMIT ?')
      .all(deviceId, limitCount) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      deviceId: String(r.device_id),
      ruleId: r.rule_id ? String(r.rule_id) : null,
      callerNumber: String(r.caller_number),
      outcome: String(r.outcome) as CallAutomationEvent['outcome'],
      detail: String(r.detail),
      createdAt: String(r.created_at),
    }));
  }

  /* ---------------- ADMIN DISTRIBUTION CONFIG (EXE & APK URLS) ---------------- */
  function getDistributionConfig(): DistributionConfig {
    const row = db.prepare('SELECT value_json FROM settings WHERE key = ?').get('distribution_config') as
      | { value_json: string }
      | undefined;
    if (!row?.value_json) return { ...DEFAULT_DISTRIBUTION_CONFIG };
    try {
      return { ...DEFAULT_DISTRIBUTION_CONFIG, ...JSON.parse(row.value_json) };
    } catch {
      return { ...DEFAULT_DISTRIBUTION_CONFIG };
    }
  }

  function validateHttpsOrEmpty(urlRaw: unknown, label: string): string {
    const clean = typeof urlRaw === 'string' ? urlRaw.trim() : '';
    if (!clean) return '';
    let parsed: URL;
    try {
      parsed = new URL(clean);
    } catch {
      throw new Error(`${label} must be a valid URL or blank.`);
    }
    if (parsed.protocol !== 'https:') {
      throw new Error(`${label} must use https:// for verified installer distribution.`);
    }
    return parsed.toString();
  }

  function validateSha256OrEmpty(raw: unknown, label: string): string {
    const clean = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
    if (!clean) return '';
    if (!/^[a-f0-9]{64}$/.test(clean)) {
      throw new Error(`${label} must be a valid 64-character SHA-256 hex digest or blank.`);
    }
    return clean;
  }

  function saveDistributionConfig(
    patch: Partial<DistributionConfig>,
    updatedBy: string
  ): DistributionConfig {
    const cur = getDistributionConfig();
    const next: DistributionConfig = {
      capitalExeUrl:
        patch.capitalExeUrl !== undefined
          ? validateHttpsOrEmpty(patch.capitalExeUrl, 'IRNIX CAPITAL Windows EXE URL')
          : cur.capitalExeUrl,
      capitalVersion:
        typeof patch.capitalVersion === 'string'
          ? patch.capitalVersion.trim().slice(0, 32) || cur.capitalVersion
          : cur.capitalVersion,
      capitalSizeLabel:
        typeof patch.capitalSizeLabel === 'string'
          ? patch.capitalSizeLabel.trim().slice(0, 32)
          : cur.capitalSizeLabel,
      capitalSha256:
        patch.capitalSha256 !== undefined
          ? validateSha256OrEmpty(patch.capitalSha256, 'IRNIX CAPITAL SHA-256')
          : cur.capitalSha256,
      capitalReleaseNotes:
        typeof patch.capitalReleaseNotes === 'string'
          ? patch.capitalReleaseNotes.trim().slice(0, 600)
          : cur.capitalReleaseNotes,
      rivalriApkUrl:
        patch.rivalriApkUrl !== undefined
          ? validateHttpsOrEmpty(patch.rivalriApkUrl, 'IRNIX RIVALRI Android APK URL')
          : cur.rivalriApkUrl,
      rivalriVersion:
        typeof patch.rivalriVersion === 'string'
          ? patch.rivalriVersion.trim().slice(0, 32) || cur.rivalriVersion
          : cur.rivalriVersion,
      rivalriSizeLabel:
        typeof patch.rivalriSizeLabel === 'string'
          ? patch.rivalriSizeLabel.trim().slice(0, 32)
          : cur.rivalriSizeLabel,
      rivalriSha256:
        patch.rivalriSha256 !== undefined
          ? validateSha256OrEmpty(patch.rivalriSha256, 'IRNIX RIVALRI SHA-256')
          : cur.rivalriSha256,
      rivalriReleaseNotes:
        typeof patch.rivalriReleaseNotes === 'string'
          ? patch.rivalriReleaseNotes.trim().slice(0, 600)
          : cur.rivalriReleaseNotes,
      updatedAt: new Date().toISOString(),
      updatedBy: updatedBy.slice(0, 120),
    };
    db.prepare('INSERT OR REPLACE INTO settings (key, value_json) VALUES (?, ?)').run(
      'distribution_config',
      JSON.stringify(next)
    );
    return next;
  }

  return {
    registerDevice,
    authenticateDeviceToken,
    getDevice,
    listAvailableAndroidDevices,
    listPairedDevices,
    updateDeviceHeartbeat,
    initiatePairing,
    verifyPairingCode,
    renameDevice,
    setDeviceLinkState,
    createCommandRecord,
    updateCommandResult,
    listCommandsForDevice,
    listCallRules,
    createCallRule,
    updateCallRule,
    deleteCallRule,
    recordCallEvent,
    listCallEvents,
    getDistributionConfig,
    saveDistributionConfig,
  };
}

const defaultDeviceConnectorService = createDeviceConnectorService();
export default defaultDeviceConnectorService;
