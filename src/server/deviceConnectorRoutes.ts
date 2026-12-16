import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import type { AndroidPermissionsState, CallAutomationRule, ConnectorPlatform } from '../core/types.ts';
import defaultDeviceConnectorService, {
  interpretMobileCommand,
  type createDeviceConnectorService,
} from './deviceConnector.ts';
import type { createDeviceConnectorHub } from './deviceConnectorWs.ts';
import { getDb } from './db.ts';
import { isLoopbackRequest, verifyFirebaseIdToken } from './firebaseAuth.ts';
import {
  getOsCouponRedemption,
  isOsCouponStorageConfigured,
  type CouponRedemption,
} from './osCoupons.ts';
import {
  getPostgresOsCouponRedemption,
  isPostgresCouponDatabaseConfigured,
} from './osCouponsPostgres.ts';

function timingSafeEqualsText(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export interface ConnectorAuthUser {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  via: 'firebase' | 'device_token' | 'local_studio';
  deviceId?: string;
}

export interface ConnectorRouteDeps {
  verifyFirebaseToken?: (token: string) => Promise<{ uid: string; email?: string | null; emailVerified?: boolean } | null>;
  getOneKeyRedemption?: (uid: string) => Promise<CouponRedemption | null>;
  isOneKeyStorageConfigured?: () => boolean;
}

export function registerDeviceConnectorRoutes(
  app: Express,
  service: ReturnType<typeof createDeviceConnectorService> = defaultDeviceConnectorService,
  hub: ReturnType<typeof createDeviceConnectorHub>,
  deps: ConnectorRouteDeps = {}
): void {
  const verifyFb = deps.verifyFirebaseToken || ((t: string) => verifyFirebaseIdToken(t));

  async function resolveConnectorUser(req: Request): Promise<ConnectorAuthUser | null> {
    const authHeader = String(req.headers.authorization || '');
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

    if (bearer && bearer.startsWith('irnix_conn_')) {
      const devId = String(req.headers['x-irnix-device-id'] || '').trim();
      const dev = service.authenticateDeviceToken(devId, bearer);
      if (dev) {
        return {
          uid: dev.ownerUid,
          email: dev.ownerEmail,
          emailVerified: true,
          via: 'device_token',
          deviceId: dev.deviceId,
        };
      }
    }

    if (bearer.length >= 20) {
      const fb = await verifyFb(bearer);
      if (fb?.uid) {
        return {
          uid: fb.uid,
          email: fb.email || null,
          emailVerified: Boolean(fb.emailVerified),
          via: 'firebase',
        };
      }
    }

    // Loopback Local Studio fallback when running directly in local dev
    if (isLoopbackRequest(req)) {
      const studioUid = String(req.headers['x-irnix-studio-uid'] || '').trim() || 'local-studio-owner';
      const studioEmail = String(req.headers['x-irnix-studio-email'] || '').trim() || null;
      return {
        uid: studioUid.slice(0, 128),
        email: studioEmail,
        emailVerified: true,
        via: 'local_studio',
      };
    }

    return null;
  }

  async function authorizeAdmin(req: Request): Promise<{ ok: boolean; email?: string }> {
    const authHeader = String(req.headers.authorization || '');
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const adminTokenEnv = (process.env.IRNIX_ADMIN_TOKEN || '').trim();
    if (adminTokenEnv && bearer && timingSafeEqualsText(bearer, adminTokenEnv)) {
      return { ok: true, email: 'admin-token' };
    }
    if (bearer.length >= 20) {
      const fb = await verifyFb(bearer);
      const allowedAdmin = (process.env.IRNIX_ADMIN_EMAIL || 'yathgamingh@gmail.com').trim().toLowerCase();
      if (fb?.email && fb.emailVerified && fb.email.toLowerCase() === allowedAdmin) {
        return { ok: true, email: fb.email };
      }
    }
    if (isLoopbackRequest(req)) {
      return { ok: true, email: 'local-studio-admin' };
    }
    return { ok: false };
  }

  function requireAuth(res: Response, user: ConnectorAuthUser | null): user is ConnectorAuthUser {
    if (!user) {
      res.status(401).json({
        error: 'Sign in with your IRNIX account (or present a valid device connector token) first.',
      });
      return false;
    }
    return true;
  }

  async function requireOneKeyEntitlement(req: Request, res: Response): Promise<ConnectorAuthUser | null> {
    const authHeader = String(req.headers.authorization || '');
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const fb = bearer.length >= 20 ? await verifyFb(bearer) : null;
    if (!fb?.uid || !fb.email) {
      res.status(401).json({
        error: 'Sign in with your IRNIX Firebase account before accessing ONEKEY phone features.',
      });
      return null;
    }
    const user: ConnectorAuthUser = {
      uid: fb.uid,
      email: fb.email,
      emailVerified: Boolean(fb.emailVerified),
      via: 'firebase',
    };

    const storageConfigured = deps.isOneKeyStorageConfigured
      ? deps.isOneKeyStorageConfigured()
      : isPostgresCouponDatabaseConfigured() || isOsCouponStorageConfigured();
    if (!storageConfigured) {
      res.status(503).json({
        error: 'ONEKEY feature access is unavailable until durable production coupon storage is configured.',
      });
      return null;
    }

    try {
      let hasEntitlement = false;
      const dbInstance = getDb();

      // 1. Check product_entitlements
      try {
        const entRow = dbInstance
          .prepare(
            "SELECT id FROM product_entitlements WHERE uid = ? AND product_id IN ('onekey', 'all') AND status = 'active' LIMIT 1"
          )
          .get(user.uid);
        if (entRow) {
          hasEntitlement = true;
        }
      } catch {
        // Table might be missing in older sqlite schema
      }

      // 2. Check os_coupons redemption
      if (!hasEntitlement) {
        const redemption = deps.getOneKeyRedemption
          ? await deps.getOneKeyRedemption(user.uid)
          : isPostgresCouponDatabaseConfigured()
            ? await getPostgresOsCouponRedemption(user.uid)
            : getOsCouponRedemption(dbInstance, user.uid);
        if (redemption) {
          hasEntitlement = true;
        }
      }

      if (!hasEntitlement) {
        res.status(403).json({ error: 'Redeem a valid ONEKEY promo code or entitlement before using phone features.' });
        return null;
      }
      return user;
    } catch {
      res.status(503).json({ error: 'ONEKEY entitlement storage is unavailable.' });
      return null;
    }
  }

  /* -------- ONEKEY PHONE FEATURE GATEWAY -------- */
  app.get('/api/onekey/phone/devices', async (req, res) => {
    const user = await requireOneKeyEntitlement(req, res);
    if (!user) return;
    const devices = service
      .listPairedDevices(user.uid)
      .filter((device) => device.platform === 'android')
      .map((device) => ({
        ...device,
        liveWsConnected: hub.isDeviceConnectedWs(device.deviceId),
      }));
    res.setHeader('Cache-Control', 'no-store');
    res.json({ devices });
  });

  app.post('/api/onekey/phone/devices/:id/command', async (req, res) => {
    const user = await requireOneKeyEntitlement(req, res);
    if (!user) return;
    const device = service.getDevice(req.params.id);
    if (!device || device.ownerUid !== user.uid || device.platform !== 'android') {
      res.status(404).json({ error: 'Paired Android device not found.' });
      return;
    }
    if (device.status !== 'paired') {
      res.status(409).json({ error: 'Pair the Android RIVALRI device before using ONEKEY phone features.' });
      return;
    }
    const commandText = typeof req.body?.commandText === 'string' ? req.body.commandText.slice(0, 500) : '';
    const parsed = interpretMobileCommand(commandText);
    const allowedActions = new Set([
      'get_status',
      'screen_start',
      'screen_stop',
      'open_app',
      'accessibility_gesture',
      'input_text',
      'add_call_rule',
    ]);
    if (!allowedActions.has(parsed.actionType)) {
      res.status(400).json({ error: 'This phone feature is not supported by the connected RIVALRI companion.' });
      return;
    }

    if (parsed.actionType === 'add_call_rule') {
      if (!parsed.params.phoneNumber) {
        res.status(400).json({ error: 'Enter a valid phone number to create a call rule.' });
        return;
      }
      const rule = service.createCallRule({
        ownerUid: user.uid,
        deviceId: device.deviceId,
        phoneNumber: parsed.params.phoneNumber,
        label: parsed.params.label || 'ONEKEY Smart Call Rule',
        action: 'reject',
        enabled: true,
      });
      const rules = service.listCallRules(user.uid, device.deviceId);
      const synced = hub.broadcastToDevice(device.deviceId, { type: 'call_rules_sync', rules });
      const missingRole = !device.permissions.callScreeningRole;
      const record = service.createCommandRecord({
        targetDeviceId: device.deviceId,
        sourceDeviceId: null,
        commandText,
        actionType: 'add_call_rule',
        params: parsed.params,
        status: missingRole ? 'permission_required' : 'completed',
        requiresPermission: 'callScreeningRole',
        resultSummary: missingRole
          ? 'Call rule saved, but Android Call Screening permission must be enabled in RIVALRI.'
          : `Call rule saved${synced ? ' and synced to the phone' : '; it will sync when the phone reconnects'}.`,
      });
      res.setHeader('Cache-Control', 'no-store');
      res.json({ command: record, rule, device });
      return;
    }

    if (parsed.requiresPermission && !device.permissions[parsed.requiresPermission]) {
      res.status(412).json({
        error: `Enable the ${parsed.requiresPermission} permission in IRNIX RIVALRI before using this feature.`,
        requiresPermission: parsed.requiresPermission,
      });
      return;
    }

    const live = hub.isDeviceConnectedWs(device.deviceId);
    if (parsed.actionType === 'screen_start' || parsed.actionType === 'screen_stop') {
      if (!live) {
        res.status(503).json({
          error: 'Open IRNIX RIVALRI on the paired phone and reconnect it before controlling screen sharing.',
        });
        return;
      }
      const starting = parsed.actionType === 'screen_start';
      const sent = hub.broadcastToDevice(
        device.deviceId,
        starting
          ? { type: 'screen_start_requested', quality: 'medium', maxFps: 10 }
          : { type: 'screen_stop_requested', reason: 'Stopped from IRNIX ONEKEY' }
      );
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        ok: sent,
        command: {
          status: sent ? 'sent' : 'failed',
          resultSummary: starting
            ? 'Screen-share request sent. If RIVALRI has not already received Android screen-capture consent, approve it on the phone.'
            : 'Screen-share stop request sent to RIVALRI.',
        },
        device,
      });
      return;
    }

    if (parsed.actionType === 'get_status' && !live) {
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        command: {
          status: device.online ? 'completed' : 'failed',
          resultSummary:
            device.batteryLevel !== null
              ? `Last reported telemetry: battery ${device.batteryLevel}%${device.isCharging ? ' (charging)' : ''}; connection ${device.connectionQuality}.`
              : 'Phone is currently offline and has not reported battery telemetry yet.',
        },
        device,
      });
      return;
    }

    if (!live) {
      res.status(503).json({
        error: 'Open IRNIX RIVALRI on the paired phone and reconnect it to use live phone controls.',
      });
      return;
    }

    const queued = service.createCommandRecord({
      targetDeviceId: device.deviceId,
      sourceDeviceId: null,
      commandText,
      actionType: parsed.actionType,
      params: parsed.params,
      status: 'sent',
      requiresPermission: parsed.requiresPermission,
      resultSummary: 'ONEKEY command dispatched to the paired Android companion.',
    });
    const outcome = await hub.dispatchCommandToAndroid({
      androidDeviceId: device.deviceId,
      commandId: queued.id,
      actionType: parsed.actionType,
      params: parsed.params,
    });
    const command = service.updateCommandResult(queued.id, outcome.status, outcome.summary) || queued;
    res.setHeader('Cache-Control', 'no-store');
    res.status(outcome.ok ? 200 : 502).json({ command, device: service.getDevice(device.deviceId) });
  });

  /* -------- DEVICE REGISTRATION & LISTING -------- */
  app.post('/api/connector/devices/register', async (req, res) => {
    const user = await resolveConnectorUser(req);
    if (!requireAuth(res, user)) return;
    try {
      const body = (req.body || {}) as {
        deviceId?: string;
        deviceName?: string;
        platform?: ConnectorPlatform;
        modelName?: string;
        osVersion?: string;
        appVersion?: string;
        online?: boolean;
        subnetHint?: string;
        batteryLevel?: number;
        isCharging?: boolean;
        permissions?: Partial<AndroidPermissionsState>;
      };
      const result = service.registerDevice({
        deviceId: body.deviceId,
        ownerUid: user.uid,
        ownerEmail: user.email,
        deviceName: body.deviceName || (body.platform === 'android' ? 'Android RIVALRI' : 'Windows CAPITAL'),
        platform: body.platform === 'android' ? 'android' : 'windows',
        modelName: body.modelName,
        osVersion: body.osVersion,
        appVersion: body.appVersion,
        online: body.online,
        subnetHint: body.subnetHint,
        batteryLevel: body.batteryLevel,
        isCharging: body.isCharging,
        permissions: body.permissions,
      });
      if (result.device.platform === 'android') {
        hub.broadcastToOwnerWindows(user.uid, { type: 'device_presence', device: result.device }, result.device.deviceId);
      }
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Device registration failed.' });
    }
  });

  app.get('/api/connector/devices/available', async (req, res) => {
    const user = await resolveConnectorUser(req);
    if (!requireAuth(res, user)) return;
    const devices = service.listAvailableAndroidDevices(user.uid);
    res.json({ devices });
  });

  app.get('/api/connector/devices/paired', async (req, res) => {
    const user = await resolveConnectorUser(req);
    if (!requireAuth(res, user)) return;
    const devices = service.listPairedDevices(user.uid);
    const enriched = devices.map((d) => ({
      ...d,
      liveWsConnected: hub.isDeviceConnectedWs(d.deviceId),
    }));
    res.json({ devices: enriched });
  });

  /* -------- PAIRING CODE LIFECYCLE -------- */
  app.post('/api/connector/pairing/initiate', async (req, res) => {
    const user = await resolveConnectorUser(req);
    if (!requireAuth(res, user)) return;
    try {
      const body = (req.body || {}) as {
        windowsDeviceId?: string;
        androidDeviceId?: string;
        ttlSeconds?: number;
      };
      if (!body.androidDeviceId) {
        res.status(400).json({ error: 'androidDeviceId is required.' });
        return;
      }
      const winId = body.windowsDeviceId || `win_${user.uid.slice(0, 12)}`;
      if (!service.getDevice(winId)) {
        service.registerDevice({
          deviceId: winId,
          ownerUid: user.uid,
          ownerEmail: user.email,
          deviceName: 'IRNIX CAPITAL Workstation',
          platform: 'windows',
          modelName: 'Web/Desktop Command Center',
          osVersion: 'Windows 10/11',
          appVersion: '2.0.0',
        });
      }
      const session = service.initiatePairing({
        ownerUid: user.uid,
        windowsDeviceId: winId,
        androidDeviceId: body.androidDeviceId,
        ttlSeconds: body.ttlSeconds,
      });
      // Notify connected Android client if online via WS that a pairing request is awaiting code entry
      hub.broadcastToDevice(body.androidDeviceId, {
        type: 'pairing_requested',
        sessionId: session.sessionId,
        windowsDeviceId: winId,
        expiresAt: session.expiresAt,
      });
      res.setHeader('Cache-Control', 'no-store');
      res.json(session);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to initiate pairing.' });
    }
  });

  app.post('/api/connector/pairing/verify', async (req, res) => {
    const user = await resolveConnectorUser(req);
    if (!requireAuth(res, user)) return;
    const body = (req.body || {}) as {
      androidDeviceId?: string;
      pairingCode?: string;
    };
    if (!body.androidDeviceId || !body.pairingCode) {
      res.status(400).json({ error: 'androidDeviceId and pairingCode are required.' });
      return;
    }
    const verdict = service.verifyPairingCode({
      ownerUid: user.uid,
      androidDeviceId: body.androidDeviceId,
      pairingCode: body.pairingCode,
    });
    res.setHeader('Cache-Control', 'no-store');
    if (verdict.ok && verdict.androidDevice) {
      const payload = {
        type: 'pairing_verified',
        message: 'DEVICE CONNECTED SUCCESSFULLY',
        device: verdict.androidDevice,
        sessionId: verdict.sessionId,
      };
      hub.broadcastToOwnerWindows(user.uid, payload, verdict.androidDevice.deviceId);
      hub.broadcastToDevice(verdict.androidDevice.deviceId, payload);
      const rules = service.listCallRules(user.uid, verdict.androidDevice.deviceId);
      hub.broadcastToDevice(verdict.androidDevice.deviceId, { type: 'call_rules_sync', rules });
    }
    res.status(verdict.httpStatus).json({
      ok: verdict.ok,
      code: verdict.code,
      message: verdict.message,
      error: verdict.ok ? undefined : verdict.message,
      device: verdict.androidDevice,
      deviceToken: verdict.deviceToken,
    });
  });

  /* -------- DEVICE MANAGEMENT (RENAME, DISCONNECT, RECONNECT, REVOKE) -------- */
  app.patch('/api/connector/devices/:id/rename', async (req, res) => {
    const user = await resolveConnectorUser(req);
    if (!requireAuth(res, user)) return;
    try {
      const { deviceName } = (req.body || {}) as { deviceName?: string };
      const updated = service.renameDevice(user.uid, req.params.id, String(deviceName || ''));
      hub.broadcastToOwnerWindows(user.uid, { type: 'device_presence', device: updated }, updated.deviceId);
      res.json({ device: updated });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Rename failed.' });
    }
  });

  app.post('/api/connector/devices/:id/disconnect', async (req, res) => {
    const user = await resolveConnectorUser(req);
    if (!requireAuth(res, user)) return;
    try {
      const updated = service.setDeviceLinkState(user.uid, req.params.id, 'disconnect');
      hub.broadcastToDevice(updated.deviceId, { type: 'screen_stop_requested', reason: 'Disconnected by user.' });
      hub.broadcastToOwnerWindows(user.uid, { type: 'device_presence', device: updated }, updated.deviceId);
      res.json({ device: updated });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Disconnect failed.' });
    }
  });

  app.post('/api/connector/devices/:id/reconnect', async (req, res) => {
    const user = await resolveConnectorUser(req);
    if (!requireAuth(res, user)) return;
    try {
      const updated = service.setDeviceLinkState(user.uid, req.params.id, 'reconnect');
      hub.broadcastToOwnerWindows(user.uid, { type: 'device_presence', device: updated }, updated.deviceId);
      res.json({ device: updated });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Reconnect failed.' });
    }
  });

  app.post('/api/connector/devices/:id/revoke', async (req, res) => {
    const user = await resolveConnectorUser(req);
    if (!requireAuth(res, user)) return;
    try {
      const updated = service.setDeviceLinkState(user.uid, req.params.id, 'revoke');
      hub.kickDeviceSessions(updated.deviceId, 'Device access revoked by owner.');
      hub.broadcastToOwnerWindows(user.uid, { type: 'device_revoked', deviceId: updated.deviceId }, updated.deviceId);
      res.json({ ok: true, device: updated });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Revocation failed.' });
    }
  });

  /* -------- LIVE MOBILE SCREEN VIEW CONTROL -------- */
  app.post('/api/connector/devices/:id/screen/start', async (req, res) => {
    const user = await resolveConnectorUser(req);
    if (!requireAuth(res, user)) return;
    const dev = service.getDevice(req.params.id);
    if (!dev || dev.ownerUid !== user.uid) {
      res.status(404).json({ error: 'Connected device not found.' });
      return;
    }
    if (dev.status !== 'paired') {
      res.status(409).json({ error: `Device link is ${dev.status}. Reconnect or pair the device first.` });
      return;
    }
    const { quality = 'medium', maxFps = 10 } = (req.body || {}) as {
      quality?: 'low' | 'medium' | 'high';
      maxFps?: number;
    };

    if (!dev.online && !hub.isDeviceConnectedWs(dev.deviceId)) {
      res.status(503).json({
        error: 'IRNIX RIVALRI mobile app is currently offline. Open IRNIX RIVALRI on your phone and stay online.',
      });
      return;
    }

    if (!dev.permissions.mediaProjection) {
      res.status(412).json({
        error:
          'Android MediaProjection consent is not active on the phone. Approve the system "Start recording or casting?" prompt on IRNIX RIVALRI first.',
        requiresPermission: 'mediaProjection',
      });
      return;
    }

    service.updateDeviceHeartbeat(dev.deviceId, { screenSharingActive: true });
    const sent = hub.broadcastToDevice(dev.deviceId, {
      type: 'screen_start_requested',
      quality,
      maxFps: Math.max(2, Math.min(20, Number(maxFps || 10))),
    });
    res.json({
      ok: true,
      dispatchedViaWs: sent,
      quality,
      message: sent
        ? 'Screen stream start requested over authenticated WebSocket.'
        : 'Device marked ready; awaiting live WebSocket frame stream from RIVALRI.',
    });
  });

  app.post('/api/connector/devices/:id/screen/stop', async (req, res) => {
    const user = await resolveConnectorUser(req);
    if (!requireAuth(res, user)) return;
    const dev = service.getDevice(req.params.id);
    if (!dev || dev.ownerUid !== user.uid) {
      res.status(404).json({ error: 'Device not found.' });
      return;
    }
    const updated = service.updateDeviceHeartbeat(dev.deviceId, { screenSharingActive: false });
    hub.broadcastToDevice(dev.deviceId, { type: 'screen_stop_requested', reason: 'Stopped from IRNIX CAPITAL' });
    hub.broadcastToOwnerWindows(user.uid, { type: 'screen_stopped', androidDeviceId: dev.deviceId, device: updated }, dev.deviceId);
    res.json({ ok: true, device: updated });
  });

  /* -------- REMOTE COMMAND CENTER (NL + STRUCTURED) -------- */
  app.get('/api/connector/devices/:id/commands', async (req, res) => {
    const user = await resolveConnectorUser(req);
    if (!requireAuth(res, user)) return;
    const dev = service.getDevice(req.params.id);
    if (!dev || dev.ownerUid !== user.uid) {
      res.status(404).json({ error: 'Device not found.' });
      return;
    }
    res.json({ commands: service.listCommandsForDevice(dev.deviceId) });
  });

  app.post('/api/connector/devices/:id/command', async (req, res) => {
    const user = await resolveConnectorUser(req);
    if (!requireAuth(res, user)) return;
    const dev = service.getDevice(req.params.id);
    if (!dev || dev.ownerUid !== user.uid) {
      res.status(404).json({ error: 'Connected device not found.' });
      return;
    }

    const body = (req.body || {}) as {
      commandText?: string;
      actionType?: string;
      params?: Record<string, string>;
      sourceDeviceId?: string;
    };

    const parsed = body.actionType
      ? {
          actionType: body.actionType as ReturnType<typeof interpretMobileCommand>['actionType'],
          requiresPermission:
            body.actionType === 'open_app' || body.actionType === 'accessibility_gesture' || body.actionType === 'input_text'
              ? ('accessibilityService' as const)
              : body.actionType === 'screen_start'
                ? ('mediaProjection' as const)
                : body.actionType === 'add_call_rule'
                  ? ('callScreeningRole' as const)
                  : null,
          params: body.params || {},
          summary: body.commandText || `Execute ${body.actionType}`,
        }
      : interpretMobileCommand(String(body.commandText || ''));

    // Handle local link disconnect directly even if remote phone is offline
    if (parsed.actionType === 'disconnect_device') {
      const updated = service.setDeviceLinkState(user.uid, dev.deviceId, 'disconnect');
      hub.broadcastToDevice(dev.deviceId, { type: 'screen_stop_requested', reason: 'Disconnected by command.' });
      hub.broadcastToOwnerWindows(user.uid, { type: 'device_presence', device: updated }, dev.deviceId);
      const rec = service.createCommandRecord({
        targetDeviceId: dev.deviceId,
        sourceDeviceId: body.sourceDeviceId || null,
        commandText: String(body.commandText || 'Disconnect phone'),
        actionType: parsed.actionType,
        params: parsed.params,
        status: 'completed',
        requiresPermission: null,
        resultSummary: 'Disconnected paired mobile device link cleanly.',
      });
      res.json({ command: rec, device: updated });
      return;
    }

    if (dev.status !== 'paired') {
      const rec = service.createCommandRecord({
        targetDeviceId: dev.deviceId,
        sourceDeviceId: body.sourceDeviceId || null,
        commandText: String(body.commandText || parsed.actionType),
        actionType: parsed.actionType,
        params: parsed.params,
        status: 'failed',
        requiresPermission: parsed.requiresPermission,
        resultSummary: `Cannot execute while device link status is "${dev.status}". Reconnect the device first.`,
      });
      res.status(409).json({ command: rec, error: rec.resultSummary });
      return;
    }

    // Handle call rule creation (stores server rule + syncs to RIVALRI if WS active)
    if (parsed.actionType === 'add_call_rule' && parsed.params.phoneNumber) {
      const rule = service.createCallRule({
        ownerUid: user.uid,
        deviceId: dev.deviceId,
        phoneNumber: parsed.params.phoneNumber,
        label: parsed.params.label || 'Command Rule',
        action: 'reject',
        enabled: true,
      });
      const rules = service.listCallRules(user.uid, dev.deviceId);
      const synced = hub.broadcastToDevice(dev.deviceId, { type: 'call_rules_sync', rules });
      const missingRole = !dev.permissions.callScreeningRole;
      const rec = service.createCommandRecord({
        targetDeviceId: dev.deviceId,
        sourceDeviceId: body.sourceDeviceId || null,
        commandText: String(body.commandText || parsed.summary),
        actionType: 'add_call_rule',
        params: parsed.params,
        status: missingRole ? 'permission_required' : 'completed',
        requiresPermission: 'callScreeningRole',
        resultSummary: missingRole
          ? `Saved reject rule for ${rule.phoneNumber}, but Android CallScreeningService Role (ROLE_CALL_SCREENING) is not yet granted on IRNIX RIVALRI.`
          : `Saved & synced call rejection rule for ${rule.phoneNumber} (${synced ? 'pushed live to RIVALRI' : 'queued for next phone reconnect'}).`,
      });
      res.json({ command: rec, rule, device: dev });
      return;
    }

    if (parsed.actionType === 'unknown') {
      const rec = service.createCommandRecord({
        targetDeviceId: dev.deviceId,
        sourceDeviceId: body.sourceDeviceId || null,
        commandText: String(body.commandText || ''),
        actionType: 'unknown',
        params: parsed.params,
        status: 'failed',
        requiresPermission: null,
        resultSummary: parsed.summary,
      });
      res.status(400).json({ command: rec, error: parsed.summary });
      return;
    }

    // Honest Permission Check before remote execution
    if (parsed.requiresPermission && !dev.permissions[parsed.requiresPermission]) {
      const rec = service.createCommandRecord({
        targetDeviceId: dev.deviceId,
        sourceDeviceId: body.sourceDeviceId || null,
        commandText: String(body.commandText || parsed.summary),
        actionType: parsed.actionType,
        params: parsed.params,
        status: 'permission_required',
        requiresPermission: parsed.requiresPermission,
        resultSummary: `Blocked honestly: Android "${parsed.requiresPermission}" permission is disabled on ${dev.deviceName}. Enable it in IRNIX RIVALRI Permissions & Settings first.`,
      });
      res.status(412).json({ command: rec, error: rec.resultSummary });
      return;
    }

    if (parsed.actionType === 'get_status' && !hub.isDeviceConnectedWs(dev.deviceId)) {
      const rec = service.createCommandRecord({
        targetDeviceId: dev.deviceId,
        sourceDeviceId: body.sourceDeviceId || null,
        commandText: String(body.commandText || 'Check battery'),
        actionType: 'get_status',
        params: {},
        status: dev.online ? 'completed' : 'failed',
        requiresPermission: null,
        resultSummary:
          dev.batteryLevel !== null
            ? `Last reported telemetry (${new Date(dev.lastSeenAt).toLocaleTimeString()}): Battery ${dev.batteryLevel}%${dev.isCharging ? ' (Charging)' : ''}, Connection ${dev.connectionQuality}.`
            : 'Phone is currently offline and has not reported battery telemetry yet.',
      });
      res.json({ command: rec, device: dev });
      return;
    }

    if (!hub.isDeviceConnectedWs(dev.deviceId)) {
      const rec = service.createCommandRecord({
        targetDeviceId: dev.deviceId,
        sourceDeviceId: body.sourceDeviceId || null,
        commandText: String(body.commandText || parsed.summary),
        actionType: parsed.actionType,
        params: parsed.params,
        status: 'failed',
        requiresPermission: parsed.requiresPermission,
        resultSummary: `Cannot dispatch "${parsed.actionType}": ${dev.deviceName} is not actively connected over WebSocket.`,
      });
      res.status(503).json({ command: rec, error: rec.resultSummary });
      return;
    }

    const queued = service.createCommandRecord({
      targetDeviceId: dev.deviceId,
      sourceDeviceId: body.sourceDeviceId || null,
      commandText: String(body.commandText || parsed.summary),
      actionType: parsed.actionType,
      params: parsed.params,
      status: 'sent',
      requiresPermission: parsed.requiresPermission,
      resultSummary: 'Dispatched to IRNIX RIVALRI over WebSocket; awaiting device execution...',
    });

    const outcome = await hub.dispatchCommandToAndroid({
      androidDeviceId: dev.deviceId,
      commandId: queued.id,
      actionType: parsed.actionType,
      params: parsed.params,
    });

    const finalRec = service.updateCommandResult(queued.id, outcome.status, outcome.summary);
    res.status(outcome.ok ? 200 : 502).json({ command: finalRec || queued, device: service.getDevice(dev.deviceId) });
  });

  /* -------- SMART CALL CONTROL RULES & EVENTS -------- */
  app.get('/api/connector/call-rules', async (req, res) => {
    const user = await resolveConnectorUser(req);
    if (!requireAuth(res, user)) return;
    const deviceId = typeof req.query.deviceId === 'string' ? req.query.deviceId : undefined;
    res.json({ rules: service.listCallRules(user.uid, deviceId) });
  });

  app.post('/api/connector/call-rules', async (req, res) => {
    const user = await resolveConnectorUser(req);
    if (!requireAuth(res, user)) return;
    try {
      const body = (req.body || {}) as {
        deviceId?: string;
        phoneNumber?: string;
        label?: string;
        action?: CallAutomationRule['action'];
        enabled?: boolean;
      };
      if (!body.deviceId || !body.phoneNumber) {
        res.status(400).json({ error: 'deviceId and phoneNumber are required.' });
        return;
      }
      const rule = service.createCallRule({
        ownerUid: user.uid,
        deviceId: body.deviceId,
        phoneNumber: body.phoneNumber,
        label: body.label,
        action: body.action || 'reject',
        enabled: body.enabled ?? true,
      });
      const rules = service.listCallRules(user.uid, body.deviceId);
      const synced = hub.broadcastToDevice(body.deviceId, { type: 'call_rules_sync', rules });
      res.json({ rule, synced });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to save call rule.' });
    }
  });

  app.patch('/api/connector/call-rules/:ruleId', async (req, res) => {
    const user = await resolveConnectorUser(req);
    if (!requireAuth(res, user)) return;
    try {
      const body = (req.body || {}) as Partial<Pick<CallAutomationRule, 'phoneNumber' | 'label' | 'action' | 'enabled'>>;
      const rule = service.updateCallRule(user.uid, req.params.ruleId, body);
      const rules = service.listCallRules(user.uid, rule.deviceId);
      hub.broadcastToDevice(rule.deviceId, { type: 'call_rules_sync', rules });
      res.json({ rule });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to update call rule.' });
    }
  });

  app.delete('/api/connector/call-rules/:ruleId', async (req, res) => {
    const user = await resolveConnectorUser(req);
    if (!requireAuth(res, user)) return;
    const allRules = service.listCallRules(user.uid);
    const target = allRules.find((r) => r.id === req.params.ruleId);
    const deleted = service.deleteCallRule(user.uid, req.params.ruleId);
    if (deleted && target) {
      const remaining = service.listCallRules(user.uid, target.deviceId);
      hub.broadcastToDevice(target.deviceId, { type: 'call_rules_sync', rules: remaining });
    }
    res.json({ ok: deleted });
  });

  app.post('/api/connector/call-rules/sync', async (req, res) => {
    const user = await resolveConnectorUser(req);
    if (!requireAuth(res, user)) return;
    const { deviceId } = (req.body || {}) as { deviceId?: string };
    if (!deviceId) {
      res.status(400).json({ error: 'deviceId is required.' });
      return;
    }
    const rules = service.listCallRules(user.uid, deviceId);
    const synced = hub.broadcastToDevice(deviceId, { type: 'call_rules_sync', rules });
    res.json({ ok: true, synced, rules });
  });

  app.get('/api/connector/call-events', async (req, res) => {
    const user = await resolveConnectorUser(req);
    if (!requireAuth(res, user)) return;
    const deviceId = String(req.query.deviceId || '');
    if (!deviceId) {
      res.json({ events: [] });
      return;
    }
    const dev = service.getDevice(deviceId);
    if (!dev || dev.ownerUid !== user.uid) {
      res.status(404).json({ error: 'Device not found.' });
      return;
    }
    res.json({ events: service.listCallEvents(deviceId) });
  });

  app.post('/api/connector/call-events', async (req, res) => {
    const user = await resolveConnectorUser(req);
    if (!requireAuth(res, user)) return;
    const body = (req.body || {}) as {
      deviceId?: string;
      ruleId?: string | null;
      callerNumber?: string;
      outcome?: 'rejected' | 'allowed' | 'screened' | 'bypassed_permission_missing';
      detail?: string;
    };
    if (!body.deviceId || !body.callerNumber) {
      res.status(400).json({ error: 'deviceId and callerNumber are required.' });
      return;
    }
    const dev = service.getDevice(body.deviceId);
    if (!dev || dev.ownerUid !== user.uid) {
      res.status(404).json({ error: 'Device not found.' });
      return;
    }
    const event = service.recordCallEvent({
      deviceId: body.deviceId,
      ruleId: body.ruleId ?? null,
      callerNumber: body.callerNumber,
      outcome: body.outcome || 'screened',
      detail: body.detail || 'Recorded call screening decision.',
    });
    hub.broadcastToOwnerWindows(user.uid, { type: 'call_event', androidDeviceId: body.deviceId, event }, body.deviceId);
    res.json({ event });
  });

  /* -------- ADMIN APK & EXE DISTRIBUTION SETTINGS -------- */
  app.get('/api/distribution/config', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ config: service.getDistributionConfig() });
  });

  app.put('/api/distribution/config', async (req, res) => {
    const auth = await authorizeAdmin(req);
    if (!auth.ok) {
      res.status(401).json({
        error: 'Administrator authentication required to update EXE/APK download URLs.',
      });
      return;
    }
    try {
      const updated = service.saveDistributionConfig(req.body || {}, auth.email || 'admin');
      res.json({ ok: true, config: updated });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid distribution settings.' });
    }
  });
}
