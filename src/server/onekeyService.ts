import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { getOsCouponRedemption } from './osCoupons.ts';
import { getPostgresOsCouponRedemption, type PgPoolLike } from './osCouponsPostgres.ts';

export type OneKeyDeviceKind = 'beato_curve' | 'webusb' | 'rivalri_phone' | 'browser';
export type OneKeyDeviceStatus = 'connected' | 'paired' | 'disconnected' | 'revoked';

export interface OneKeyWebDevice {
  id: string;
  uid: string;
  label: string;
  deviceKind: OneKeyDeviceKind;
  vendorId: number | null;
  productId: number | null;
  manufacturer: string;
  productName: string;
  serialMasked: string;
  pairingCode: string;
  status: OneKeyDeviceStatus;
  lockOnDisconnect: boolean;
  sessionLocked: boolean;
  lastConnectedAt: string;
  lastDisconnectedAt: string | null;
  createdAt: string;
}

export interface OneKeyConnectionEvent {
  id: string;
  uid: string;
  deviceId: string | null;
  eventType:
    | 'usb_connect'
    | 'usb_disconnect'
    | 'pair_verified'
    | 'reconnect'
    | 'session_locked'
    | 'session_unlocked'
    | 'device_revoked';
  detail: string;
  createdAt: string;
}

export interface OneKeySecurityEvent {
  id: string;
  uid: string;
  eventType: string;
  summary: string;
  ipHint: string;
  createdAt: string;
}

export interface OneKeyAiMessageRecord {
  id: string;
  uid: string;
  mode: 'god_mob' | 'portable';
  role: 'user' | 'assistant';
  content: string;
  actionJson: string | null;
  createdAt: string;
}

export interface OneKeyFeaturePermissionMap {
  [featureId: string]: {
    enabled: boolean;
    permissionState?: string;
    updatedAt: string;
  };
}

export interface OneKeyStatusSummary {
  activated: boolean;
  activationSource: 'promo' | 'entitlement' | 'none';
  redemption: {
    id: string;
    couponId: string;
    uid: string;
    email: string;
    redeemedAt: string;
  } | null;
  sessionLocked: boolean;
  lockedReason: string | null;
  devices: OneKeyWebDevice[];
  activeDevice: OneKeyWebDevice | null;
}

const pgInitSet = new WeakSet<object>();
const sqliteInitSet = new WeakSet<object>();

export function maskSerial(raw?: string | null): string {
  const clean = (raw || '').trim();
  if (!clean) return 'Unavailable';
  if (clean.length <= 4) return '••••';
  return `${'•'.repeat(Math.min(8, clean.length - 4))}${clean.slice(-4)}`;
}

export function makeOneKeyPairingCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  const bytes = crypto.randomBytes(8);
  for (let i = 0; i < 8; i += 1) {
    if (i === 4) out += '-';
    out += chars[bytes[i] % chars.length];
  }
  return out;
}

export function initSqliteOneKeySchema(db: DatabaseSync): void {
  if (sqliteInitSet.has(db)) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS onekey_web_devices (
      id TEXT PRIMARY KEY,
      uid TEXT NOT NULL,
      label TEXT NOT NULL,
      device_kind TEXT NOT NULL,
      vendor_id INTEGER,
      product_id INTEGER,
      manufacturer TEXT NOT NULL DEFAULT '',
      product_name TEXT NOT NULL DEFAULT '',
      serial_masked TEXT NOT NULL DEFAULT 'Unavailable',
      pairing_code TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'connected',
      lock_on_disconnect INTEGER NOT NULL DEFAULT 1,
      session_locked INTEGER NOT NULL DEFAULT 0,
      last_connected_at TEXT NOT NULL,
      last_disconnected_at TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_onekey_web_devices_uid ON onekey_web_devices(uid, last_connected_at DESC);

    CREATE TABLE IF NOT EXISTS onekey_connection_history (
      id TEXT PRIMARY KEY,
      uid TEXT NOT NULL,
      device_id TEXT,
      event_type TEXT NOT NULL,
      detail TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_onekey_conn_hist_uid ON onekey_connection_history(uid, created_at DESC);

    CREATE TABLE IF NOT EXISTS onekey_security_events (
      id TEXT PRIMARY KEY,
      uid TEXT NOT NULL,
      event_type TEXT NOT NULL,
      summary TEXT NOT NULL,
      ip_hint TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_onekey_sec_events_uid ON onekey_security_events(uid, created_at DESC);

    CREATE TABLE IF NOT EXISTS onekey_feature_permissions (
      uid TEXT PRIMARY KEY,
      permissions_json TEXT NOT NULL DEFAULT '{}',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS onekey_ai_history (
      id TEXT PRIMARY KEY,
      uid TEXT NOT NULL,
      mode TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      action_json TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_onekey_ai_hist_uid ON onekey_ai_history(uid, mode, created_at DESC);
  `);
  sqliteInitSet.add(db);
}

export async function ensurePostgresOneKeySchema(pool: PgPoolLike): Promise<void> {
  if (pgInitSet.has(pool)) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS public.onekey_web_devices (
      id TEXT PRIMARY KEY,
      uid TEXT NOT NULL,
      label TEXT NOT NULL,
      device_kind TEXT NOT NULL,
      vendor_id INTEGER,
      product_id INTEGER,
      manufacturer TEXT NOT NULL DEFAULT '',
      product_name TEXT NOT NULL DEFAULT '',
      serial_masked TEXT NOT NULL DEFAULT 'Unavailable',
      pairing_code TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'connected',
      lock_on_disconnect BOOLEAN NOT NULL DEFAULT TRUE,
      session_locked BOOLEAN NOT NULL DEFAULT FALSE,
      last_connected_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      last_disconnected_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS idx_onekey_web_devices_uid ON public.onekey_web_devices(uid, last_connected_at DESC);

    CREATE TABLE IF NOT EXISTS public.onekey_connection_history (
      id TEXT PRIMARY KEY,
      uid TEXT NOT NULL,
      device_id TEXT,
      event_type TEXT NOT NULL,
      detail TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS idx_onekey_conn_hist_uid ON public.onekey_connection_history(uid, created_at DESC);

    CREATE TABLE IF NOT EXISTS public.onekey_security_events (
      id TEXT PRIMARY KEY,
      uid TEXT NOT NULL,
      event_type TEXT NOT NULL,
      summary TEXT NOT NULL,
      ip_hint TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS idx_onekey_sec_events_uid ON public.onekey_security_events(uid, created_at DESC);

    CREATE TABLE IF NOT EXISTS public.onekey_feature_permissions (
      uid TEXT PRIMARY KEY,
      permissions_json TEXT NOT NULL DEFAULT '{}',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS public.onekey_ai_history (
      id TEXT PRIMARY KEY,
      uid TEXT NOT NULL,
      mode TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      action_json TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS idx_onekey_ai_hist_uid ON public.onekey_ai_history(uid, mode, created_at DESC);
  `);
  pgInitSet.add(pool);
}

function toIso(val: unknown): string {
  if (!val) return new Date().toISOString();
  if (val instanceof Date) return val.toISOString();
  return String(val);
}

function toIsoOrNull(val: unknown): string | null {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString();
  return String(val);
}

export function createOneKeyService(params: {
  sqliteDb: DatabaseSync;
  pgPool?: PgPoolLike | null;
  hasActiveOneKeyEntitlement?: (uid: string, email: string) => Promise<boolean>;
}) {
  const { sqliteDb, pgPool, hasActiveOneKeyEntitlement } = params;

  async function init() {
    if (pgPool) {
      await ensurePostgresOneKeySchema(pgPool);
    } else {
      initSqliteOneKeySchema(sqliteDb);
    }
  }

  function mapDevice(row: Record<string, unknown>): OneKeyWebDevice {
    return {
      id: String(row.id),
      uid: String(row.uid),
      label: String(row.label),
      deviceKind: String(row.device_kind) as OneKeyDeviceKind,
      vendorId: row.vendor_id === null || row.vendor_id === undefined ? null : Number(row.vendor_id),
      productId: row.product_id === null || row.product_id === undefined ? null : Number(row.product_id),
      manufacturer: String(row.manufacturer || ''),
      productName: String(row.product_name || ''),
      serialMasked: String(row.serial_masked || 'Unavailable'),
      pairingCode: String(row.pairing_code),
      status: String(row.status) as OneKeyDeviceStatus,
      lockOnDisconnect: Boolean(row.lock_on_disconnect),
      sessionLocked: Boolean(row.session_locked),
      lastConnectedAt: toIso(row.last_connected_at),
      lastDisconnectedAt: toIsoOrNull(row.last_disconnected_at),
      createdAt: toIso(row.created_at),
    };
  }

  async function logSecurityEvent(uid: string, eventType: string, summary: string, ipHint = ''): Promise<void> {
    await init();
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    if (pgPool) {
      await pgPool.query(
        'INSERT INTO public.onekey_security_events (id, uid, event_type, summary, ip_hint, created_at) VALUES ($1, $2, $3, $4, $5, $6)',
        [id, uid, eventType, summary.slice(0, 300), ipHint.slice(0, 80), now]
      );
    } else {
      sqliteDb
        .prepare(
          'INSERT INTO onekey_security_events (id, uid, event_type, summary, ip_hint, created_at) VALUES (?, ?, ?, ?, ?, ?)'
        )
        .run(id, uid, eventType, summary.slice(0, 300), ipHint.slice(0, 80), now);
    }
  }

  async function logConnectionEvent(
    uid: string,
    deviceId: string | null,
    eventType: OneKeyConnectionEvent['eventType'],
    detail: string
  ): Promise<void> {
    await init();
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    if (pgPool) {
      await pgPool.query(
        'INSERT INTO public.onekey_connection_history (id, uid, device_id, event_type, detail, created_at) VALUES ($1, $2, $3, $4, $5, $6)',
        [id, uid, deviceId, eventType, detail.slice(0, 300), now]
      );
    } else {
      sqliteDb
        .prepare(
          'INSERT INTO onekey_connection_history (id, uid, device_id, event_type, detail, created_at) VALUES (?, ?, ?, ?, ?, ?)'
        )
        .run(id, uid, deviceId, eventType, detail.slice(0, 300), now);
    }
  }

  async function listDevices(uid: string): Promise<OneKeyWebDevice[]> {
    await init();
    if (pgPool) {
      const res = await pgPool.query(
        'SELECT * FROM public.onekey_web_devices WHERE uid = $1 ORDER BY last_connected_at DESC',
        [uid]
      );
      return res.rows.map((r) => mapDevice(r));
    }
    const rows = sqliteDb
      .prepare('SELECT * FROM onekey_web_devices WHERE uid = ? ORDER BY last_connected_at DESC')
      .all(uid) as Array<Record<string, unknown>>;
    return rows.map((r) => mapDevice(r));
  }

  async function registerWebDevice(
    uid: string,
    input: {
      label?: string;
      deviceKind?: OneKeyDeviceKind;
      vendorId?: number | null;
      productId?: number | null;
      manufacturer?: string;
      productName?: string;
      serialNumber?: string;
      lockOnDisconnect?: boolean;
    },
    ipHint = ''
  ): Promise<OneKeyWebDevice> {
    await init();
    const now = new Date().toISOString();
    const kind: OneKeyDeviceKind =
      input.deviceKind === 'beato_curve' ||
      input.deviceKind === 'webusb' ||
      input.deviceKind === 'rivalri_phone' ||
      input.deviceKind === 'browser'
        ? input.deviceKind
        : 'webusb';
    const vendorId = typeof input.vendorId === 'number' && Number.isFinite(input.vendorId) ? input.vendorId : null;
    const productId = typeof input.productId === 'number' && Number.isFinite(input.productId) ? input.productId : null;
    const manufacturer = String(input.manufacturer || '').trim().slice(0, 120);
    const productName = String(input.productName || '').trim().slice(0, 120);
    const label =
      String(input.label || productName || (kind === 'beato_curve' ? 'BeatO Curve USB-C' : 'IRNIX WebUSB Device'))
        .trim()
        .slice(0, 120);
    const serialMasked = maskSerial(input.serialNumber);
    const lockOnDisconnect = input.lockOnDisconnect !== false;

    const existingList = await listDevices(uid);
    const matching = existingList.find(
      (d) =>
        d.status !== 'revoked' &&
        d.deviceKind === kind &&
        d.vendorId === vendorId &&
        d.productId === productId &&
        d.label === label
    );

    if (matching) {
      if (pgPool) {
        await pgPool.query(
          `UPDATE public.onekey_web_devices
           SET status = 'connected', session_locked = FALSE, last_connected_at = $1, manufacturer = $2, product_name = $3
           WHERE id = $4 AND uid = $5`,
          [now, manufacturer || matching.manufacturer, productName || matching.productName, matching.id, uid]
        );
      } else {
        sqliteDb
          .prepare(
            `UPDATE onekey_web_devices
             SET status = 'connected', session_locked = 0, last_connected_at = ?, manufacturer = ?, product_name = ?
             WHERE id = ? AND uid = ?`
          )
          .run(now, manufacturer || matching.manufacturer, productName || matching.productName, matching.id, uid);
      }
      await logConnectionEvent(uid, matching.id, 'usb_connect', `${label} connected (${kind}).`);
      await logSecurityEvent(uid, 'device_connected', `Reconnected device ${label}.`, ipHint);
      const updated = (await listDevices(uid)).find((d) => d.id === matching.id)!;
      return updated;
    }

    const id = `okd_${crypto.randomUUID().slice(0, 12)}`;
    const pairingCode = makeOneKeyPairingCode();
    if (pgPool) {
      await pgPool.query(
        `INSERT INTO public.onekey_web_devices
         (id, uid, label, device_kind, vendor_id, product_id, manufacturer, product_name, serial_masked, pairing_code, status, lock_on_disconnect, session_locked, last_connected_at, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'connected', $11, FALSE, $12, $12)`,
        [
          id,
          uid,
          label,
          kind,
          vendorId,
          productId,
          manufacturer,
          productName,
          serialMasked,
          pairingCode,
          lockOnDisconnect,
          now,
        ]
      );
    } else {
      sqliteDb
        .prepare(
          `INSERT INTO onekey_web_devices
           (id, uid, label, device_kind, vendor_id, product_id, manufacturer, product_name, serial_masked, pairing_code, status, lock_on_disconnect, session_locked, last_connected_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'connected', ?, 0, ?, ?)`
        )
        .run(
          id,
          uid,
          label,
          kind,
          vendorId,
          productId,
          manufacturer,
          productName,
          serialMasked,
          pairingCode,
          lockOnDisconnect ? 1 : 0,
          now,
          now
        );
    }

    await logConnectionEvent(uid, id, 'usb_connect', `Registered & connected ${label} (${kind}).`);
    await logSecurityEvent(uid, 'device_registered', `Authorized new ONEKEY device: ${label}.`, ipHint);
    const created = (await listDevices(uid)).find((d) => d.id === id);
    if (!created) throw new Error('Failed to load created device.');
    return created;
  }

  async function pairDeviceByCode(uid: string, pairingCode: string, ipHint = ''): Promise<OneKeyWebDevice | null> {
    await init();
    const cleanCode = pairingCode.trim().toUpperCase();
    const devices = await listDevices(uid);
    const target = devices.find((d) => d.pairingCode === cleanCode && d.status !== 'revoked');
    if (!target) return null;
    const now = new Date().toISOString();
    if (pgPool) {
      await pgPool.query(
        `UPDATE public.onekey_web_devices SET status = 'paired', session_locked = FALSE, last_connected_at = $1 WHERE id = $2 AND uid = $3`,
        [now, target.id, uid]
      );
    } else {
      sqliteDb
        .prepare(
          `UPDATE onekey_web_devices SET status = 'paired', session_locked = 0, last_connected_at = ? WHERE id = ? AND uid = ?`
        )
        .run(now, target.id, uid);
    }
    await logConnectionEvent(uid, target.id, 'pair_verified', `Pairing verified for ${target.label}.`);
    await logSecurityEvent(uid, 'device_paired', `Paired device ${target.label} with pairing code.`, ipHint);
    return (await listDevices(uid)).find((d) => d.id === target.id) || null;
  }

  async function disconnectDevice(uid: string, deviceId: string, ipHint = ''): Promise<OneKeyWebDevice | null> {
    await init();
    const devices = await listDevices(uid);
    const target = devices.find((d) => d.id === deviceId && d.status !== 'revoked');
    if (!target) return null;
    const now = new Date().toISOString();
    const shouldLock = target.lockOnDisconnect;
    if (pgPool) {
      await pgPool.query(
        `UPDATE public.onekey_web_devices
         SET status = 'disconnected', session_locked = $1, last_disconnected_at = $2
         WHERE id = $3 AND uid = $4`,
        [shouldLock, now, target.id, uid]
      );
    } else {
      sqliteDb
        .prepare(
          `UPDATE onekey_web_devices
           SET status = 'disconnected', session_locked = ?, last_disconnected_at = ?
           WHERE id = ? AND uid = ?`
        )
        .run(shouldLock ? 1 : 0, now, target.id, uid);
    }
    await logConnectionEvent(
      uid,
      target.id,
      'usb_disconnect',
      `${target.label} disconnected${shouldLock ? ' — USB disconnect session lock engaged' : ''}.`
    );
    if (shouldLock) {
      await logConnectionEvent(uid, target.id, 'session_locked', `Session locked on disconnect of ${target.label}.`);
      await logSecurityEvent(uid, 'session_locked', `ONEKEY session locked when ${target.label} disconnected.`, ipHint);
    }
    return (await listDevices(uid)).find((d) => d.id === target.id) || null;
  }

  async function reconnectDevice(uid: string, deviceId: string, ipHint = ''): Promise<OneKeyWebDevice | null> {
    await init();
    const devices = await listDevices(uid);
    const target = devices.find((d) => d.id === deviceId && d.status !== 'revoked');
    if (!target) return null;
    const now = new Date().toISOString();
    if (pgPool) {
      await pgPool.query(
        `UPDATE public.onekey_web_devices
         SET status = 'connected', session_locked = FALSE, last_connected_at = $1
         WHERE id = $2 AND uid = $3`,
        [now, target.id, uid]
      );
    } else {
      sqliteDb
        .prepare(
          `UPDATE onekey_web_devices
           SET status = 'connected', session_locked = 0, last_connected_at = ?
           WHERE id = ? AND uid = ?`
        )
        .run(now, target.id, uid);
    }
    await logConnectionEvent(uid, target.id, 'reconnect', `${target.label} reconnected.`);
    if (target.sessionLocked) {
      await logConnectionEvent(uid, target.id, 'session_unlocked', `Session unlocked by ${target.label}.`);
      await logSecurityEvent(uid, 'session_unlocked', `Session unlocked upon reconnecting ${target.label}.`, ipHint);
    }
    return (await listDevices(uid)).find((d) => d.id === target.id) || null;
  }

  async function updateDeviceLockPolicy(
    uid: string,
    deviceId: string,
    lockOnDisconnect: boolean
  ): Promise<OneKeyWebDevice | null> {
    await init();
    if (pgPool) {
      await pgPool.query(
        'UPDATE public.onekey_web_devices SET lock_on_disconnect = $1 WHERE id = $2 AND uid = $3',
        [lockOnDisconnect, deviceId, uid]
      );
    } else {
      sqliteDb
        .prepare('UPDATE onekey_web_devices SET lock_on_disconnect = ? WHERE id = ? AND uid = ?')
        .run(lockOnDisconnect ? 1 : 0, deviceId, uid);
    }
    return (await listDevices(uid)).find((d) => d.id === deviceId) || null;
  }

  async function revokeDevice(uid: string, deviceId: string, ipHint = ''): Promise<boolean> {
    await init();
    const devices = await listDevices(uid);
    const target = devices.find((d) => d.id === deviceId);
    if (!target) return false;
    if (pgPool) {
      await pgPool.query(
        `UPDATE public.onekey_web_devices SET status = 'revoked', session_locked = FALSE WHERE id = $1 AND uid = $2`,
        [deviceId, uid]
      );
    } else {
      sqliteDb
        .prepare(`UPDATE onekey_web_devices SET status = 'revoked', session_locked = 0 WHERE id = ? AND uid = ?`)
        .run(deviceId, uid);
    }
    await logConnectionEvent(uid, deviceId, 'device_revoked', `Revoked access for ${target.label}.`);
    await logSecurityEvent(uid, 'device_revoked', `Revoked authorized ONEKEY device ${target.label}.`, ipHint);
    return true;
  }

  async function listConnectionHistory(uid: string, limit = 40): Promise<OneKeyConnectionEvent[]> {
    await init();
    const safeLimit = Math.max(1, Math.min(100, limit));
    if (pgPool) {
      const res = await pgPool.query(
        'SELECT id, uid, device_id, event_type, detail, created_at FROM public.onekey_connection_history WHERE uid = $1 ORDER BY created_at DESC LIMIT $2',
        [uid, safeLimit]
      );
      return res.rows.map((r) => ({
        id: String(r.id),
        uid: String(r.uid),
        deviceId: r.device_id ? String(r.device_id) : null,
        eventType: String(r.event_type) as OneKeyConnectionEvent['eventType'],
        detail: String(r.detail),
        createdAt: toIso(r.created_at),
      }));
    }
    const rows = sqliteDb
      .prepare(
        'SELECT id, uid, device_id, event_type, detail, created_at FROM onekey_connection_history WHERE uid = ? ORDER BY created_at DESC LIMIT ?'
      )
      .all(uid, safeLimit) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      uid: String(r.uid),
      deviceId: r.device_id ? String(r.device_id) : null,
      eventType: String(r.event_type) as OneKeyConnectionEvent['eventType'],
      detail: String(r.detail),
      createdAt: toIso(r.created_at),
    }));
  }

  async function listSecurityEvents(uid: string, limit = 40): Promise<OneKeySecurityEvent[]> {
    await init();
    const safeLimit = Math.max(1, Math.min(100, limit));
    if (pgPool) {
      const res = await pgPool.query(
        'SELECT id, uid, event_type, summary, ip_hint, created_at FROM public.onekey_security_events WHERE uid = $1 ORDER BY created_at DESC LIMIT $2',
        [uid, safeLimit]
      );
      return res.rows.map((r) => ({
        id: String(r.id),
        uid: String(r.uid),
        eventType: String(r.event_type),
        summary: String(r.summary),
        ipHint: String(r.ip_hint || ''),
        createdAt: toIso(r.created_at),
      }));
    }
    const rows = sqliteDb
      .prepare(
        'SELECT id, uid, event_type, summary, ip_hint, created_at FROM onekey_security_events WHERE uid = ? ORDER BY created_at DESC LIMIT ?'
      )
      .all(uid, safeLimit) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      uid: String(r.uid),
      eventType: String(r.event_type),
      summary: String(r.summary),
      ipHint: String(r.ip_hint || ''),
      createdAt: toIso(r.created_at),
    }));
  }

  async function getFeaturePermissions(uid: string): Promise<OneKeyFeaturePermissionMap> {
    await init();
    if (pgPool) {
      const res = await pgPool.query<{ permissions_json: string }>(
        'SELECT permissions_json FROM public.onekey_feature_permissions WHERE uid = $1',
        [uid]
      );
      if (!res.rows[0]?.permissions_json) return {};
      try {
        return JSON.parse(res.rows[0].permissions_json) as OneKeyFeaturePermissionMap;
      } catch {
        return {};
      }
    }
    const row = sqliteDb
      .prepare('SELECT permissions_json FROM onekey_feature_permissions WHERE uid = ?')
      .get(uid) as { permissions_json?: string } | undefined;
    if (!row?.permissions_json) return {};
    try {
      return JSON.parse(row.permissions_json) as OneKeyFeaturePermissionMap;
    } catch {
      return {};
    }
  }

  async function saveFeaturePermissions(
    uid: string,
    patch: OneKeyFeaturePermissionMap
  ): Promise<OneKeyFeaturePermissionMap> {
    await init();
    const existing = await getFeaturePermissions(uid);
    const merged: OneKeyFeaturePermissionMap = { ...existing };
    const now = new Date().toISOString();
    for (const [k, v] of Object.entries(patch)) {
      if (!k || k.length > 64 || !v || typeof v !== 'object') continue;
      merged[k] = {
        enabled: Boolean(v.enabled),
        permissionState: typeof v.permissionState === 'string' ? v.permissionState.slice(0, 40) : undefined,
        updatedAt: now,
      };
    }
    const serialized = JSON.stringify(merged);
    if (pgPool) {
      await pgPool.query(
        `INSERT INTO public.onekey_feature_permissions (uid, permissions_json, updated_at)
         VALUES ($1, $2, $3)
         ON CONFLICT (uid) DO UPDATE SET permissions_json = EXCLUDED.permissions_json, updated_at = EXCLUDED.updated_at`,
        [uid, serialized, now]
      );
    } else {
      sqliteDb
        .prepare(
          `INSERT INTO onekey_feature_permissions (uid, permissions_json, updated_at)
           VALUES (?, ?, ?)
           ON CONFLICT(uid) DO UPDATE SET permissions_json = excluded.permissions_json, updated_at = excluded.updated_at`
        )
        .run(uid, serialized, now);
    }
    return merged;
  }

  async function listAiHistory(uid: string, mode: 'god_mob' | 'portable', limit = 40): Promise<OneKeyAiMessageRecord[]> {
    await init();
    const safeLimit = Math.max(1, Math.min(100, limit));
    if (pgPool) {
      const res = await pgPool.query(
        'SELECT id, uid, mode, role, content, action_json, created_at FROM public.onekey_ai_history WHERE uid = $1 AND mode = $2 ORDER BY created_at DESC LIMIT $3',
        [uid, mode, safeLimit]
      );
      return res.rows.reverse().map((r) => ({
        id: String(r.id),
        uid: String(r.uid),
        mode: r.mode === 'portable' ? 'portable' : 'god_mob',
        role: r.role === 'user' ? 'user' : 'assistant',
        content: String(r.content),
        actionJson: r.action_json ? String(r.action_json) : null,
        createdAt: toIso(r.created_at),
      }));
    }
    const rows = sqliteDb
      .prepare(
        'SELECT id, uid, mode, role, content, action_json, created_at FROM onekey_ai_history WHERE uid = ? AND mode = ? ORDER BY created_at DESC LIMIT ?'
      )
      .all(uid, mode, safeLimit) as Array<Record<string, unknown>>;
    return rows.reverse().map((r) => ({
      id: String(r.id),
      uid: String(r.uid),
      mode: r.mode === 'portable' ? 'portable' : 'god_mob',
      role: r.role === 'user' ? 'user' : 'assistant',
      content: String(r.content),
      actionJson: r.action_json ? String(r.action_json) : null,
      createdAt: toIso(r.created_at),
    }));
  }

  async function appendAiHistory(
    uid: string,
    mode: 'god_mob' | 'portable',
    role: 'user' | 'assistant',
    content: string,
    actionJson: string | null = null
  ): Promise<OneKeyAiMessageRecord> {
    await init();
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    if (pgPool) {
      await pgPool.query(
        'INSERT INTO public.onekey_ai_history (id, uid, mode, role, content, action_json, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7)',
        [id, uid, mode, role, content.slice(0, 16000), actionJson, now]
      );
    } else {
      sqliteDb
        .prepare(
          'INSERT INTO onekey_ai_history (id, uid, mode, role, content, action_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
        )
        .run(id, uid, mode, role, content.slice(0, 16000), actionJson, now);
    }
    return { id, uid, mode, role, content: content.slice(0, 16000), actionJson, createdAt: now };
  }

  async function clearAiHistory(uid: string, mode: 'god_mob' | 'portable'): Promise<void> {
    await init();
    if (pgPool) {
      await pgPool.query('DELETE FROM public.onekey_ai_history WHERE uid = $1 AND mode = $2', [uid, mode]);
    } else {
      sqliteDb.prepare('DELETE FROM onekey_ai_history WHERE uid = ? AND mode = ?').run(uid, mode);
    }
  }

  async function getStatus(uid: string, email: string): Promise<OneKeyStatusSummary> {
    await init();
    let redemption = null;
    if (pgPool) {
      redemption = await getPostgresOsCouponRedemption(uid, pgPool);
    } else {
      redemption = getOsCouponRedemption(sqliteDb, uid);
    }

    const entitled = hasActiveOneKeyEntitlement ? await hasActiveOneKeyEntitlement(uid, email) : false;
    const activated = Boolean(redemption) || entitled;
    const activationSource: OneKeyStatusSummary['activationSource'] = redemption
      ? 'promo'
      : entitled
        ? 'entitlement'
        : 'none';

    const devices = await listDevices(uid);
    const activeDevice = devices.find((d) => d.status === 'connected' || d.status === 'paired') || null;
    const lockedDevice = devices.find((d) => d.sessionLocked && d.status !== 'revoked');

    return {
      activated,
      activationSource,
      redemption,
      sessionLocked: Boolean(lockedDevice && !activeDevice),
      lockedReason:
        lockedDevice && !activeDevice
          ? `USB disconnect lock active for ${lockedDevice.label}. Reconnect USB or confirm unlock.`
          : null,
      devices,
      activeDevice,
    };
  }

  return {
    init,
    listDevices,
    registerWebDevice,
    pairDeviceByCode,
    disconnectDevice,
    reconnectDevice,
    updateDeviceLockPolicy,
    revokeDevice,
    listConnectionHistory,
    listSecurityEvents,
    logSecurityEvent,
    getFeaturePermissions,
    saveFeaturePermissions,
    listAiHistory,
    appendAiHistory,
    clearAiHistory,
    getStatus,
  };
}
