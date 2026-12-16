import type http from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import type { AndroidPermissionsState, ConnectorPlatform } from '../core/types.ts';
import defaultDeviceConnectorService, { type createDeviceConnectorService } from './deviceConnector.ts';
import { verifyFirebaseIdToken } from './firebaseAuth.ts';

interface LiveSocketSession {
  ws: WebSocket;
  deviceId: string;
  ownerUid: string;
  platform: ConnectorPlatform;
  subscribedAndroidId: string | null;
  isAlive: boolean;
}

export interface VerifyTokenFn {
  (token: string): Promise<{ uid: string; email?: string | null; emailVerified?: boolean } | null>;
}

export function createDeviceConnectorHub(
  service: ReturnType<typeof createDeviceConnectorService> = defaultDeviceConnectorService,
  verifyFirebaseToken: VerifyTokenFn = (token: string) => verifyFirebaseIdToken(token)
) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4 * 1024 * 1024 });
  const sessionsByDevice = new Map<string, Set<LiveSocketSession>>();
  const pendingCommandWaiters = new Map<
    string,
    {
      deviceId: string;
      resolve: (res: { ok: boolean; status: string; summary: string; payload?: Record<string, unknown> }) => void;
      timer: NodeJS.Timeout;
    }
  >();

  const heartbeatInterval = setInterval(() => {
    for (const set of sessionsByDevice.values()) {
      for (const s of set) {
        if (!s.isAlive) {
          try {
            s.ws.terminate();
          } catch {
            // ignore
          }
          continue;
        }
        s.isAlive = false;
        try {
          if (s.ws.readyState === s.ws.OPEN) {
            s.ws.ping();
          }
        } catch {
          // ignore
        }
      }
    }
  }, 25_000);
  heartbeatInterval.unref?.();

  function sendJson(ws: WebSocket, data: unknown) {
    if (ws.readyState === ws.OPEN) {
      ws.send(JSON.stringify(data));
    }
  }

  function broadcastToOwnerWindows(ownerUid: string, payload: unknown, filterAndroidId?: string) {
    for (const set of sessionsByDevice.values()) {
      for (const s of set) {
        if (s.ownerUid === ownerUid && s.platform === 'windows') {
          if (!filterAndroidId || !s.subscribedAndroidId || s.subscribedAndroidId === filterAndroidId) {
            sendJson(s.ws, payload);
          }
        }
      }
    }
  }

  function broadcastToDevice(deviceId: string, payload: unknown): boolean {
    const set = sessionsByDevice.get(deviceId);
    if (!set || set.size === 0) return false;
    let sent = false;
    for (const s of set) {
      if (s.ws.readyState === s.ws.OPEN) {
        sendJson(s.ws, payload);
        sent = true;
      }
    }
    return sent;
  }

  function isDeviceConnectedWs(deviceId: string): boolean {
    const set = sessionsByDevice.get(deviceId);
    if (!set || set.size === 0) return false;
    for (const s of set) {
      if (s.ws.readyState === s.ws.OPEN) return true;
    }
    return false;
  }

  function kickDeviceSessions(deviceId: string, reason: string) {
    const set = sessionsByDevice.get(deviceId);
    if (!set) return;
    for (const s of set) {
      sendJson(s.ws, { type: 'session_revoked', reason });
      try {
        s.ws.close(4003, reason);
      } catch {
        // ignore
      }
    }
    sessionsByDevice.delete(deviceId);
  }

  async function dispatchCommandToAndroid(input: {
    androidDeviceId: string;
    commandId: string;
    actionType: string;
    params: Record<string, string>;
    timeoutMs?: number;
  }): Promise<{ ok: boolean; status: 'completed' | 'permission_required' | 'failed'; summary: string }> {
    const sent = broadcastToDevice(input.androidDeviceId, {
      type: 'remote_command',
      commandId: input.commandId,
      actionType: input.actionType,
      params: input.params,
    });
    if (!sent) {
      return {
        ok: false,
        status: 'failed',
        summary: 'Android RIVALRI device has no active real-time WebSocket connection.',
      };
    }

    return new Promise((resolve) => {
      const timeoutMs = input.timeoutMs ?? 8000;
      const timer = setTimeout(() => {
        pendingCommandWaiters.delete(input.commandId);
        resolve({
          ok: false,
          status: 'failed',
          summary: 'Timed out waiting for Android RIVALRI execution acknowledgment.',
        });
      }, timeoutMs);

      pendingCommandWaiters.set(input.commandId, {
        deviceId: input.androidDeviceId,
        resolve: (res) => {
          resolve({
            ok: res.ok,
            status:
              res.status === 'permission_required'
                ? 'permission_required'
                : res.ok
                  ? 'completed'
                  : 'failed',
            summary: res.summary,
          });
        },
        timer,
      });
    });
  }

  function attachUpgrade(server: http.Server) {
    server.on('upgrade', (req, socket, head) => {
      const urlPath = (req.url || '').split('?')[0];
      if (urlPath !== '/ws/device-connector') {
        return;
      }
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    });
  }

  wss.on('connection', (ws: WebSocket, req: http.IncomingMessage) => {
    let session: LiveSocketSession | null = null;
    const remoteIp = String(req.socket?.remoteAddress || '').replace(/^::ffff:/, '');

    const authTimeout = setTimeout(() => {
      if (!session) {
        sendJson(ws, { type: 'auth_error', error: 'Authentication timeout.' });
        ws.close(4001, 'Auth timeout');
      }
    }, 10_000);

    ws.on('pong', () => {
      if (session) {
        session.isAlive = true;
      }
    });

    ws.on('message', async (raw) => {
      if (session) {
        session.isAlive = true;
      }
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        sendJson(ws, { type: 'error', error: 'Invalid JSON frame.' });
        return;
      }

      const type = String(msg.type || '');

      if (type === 'auth') {
        clearTimeout(authTimeout);
        const deviceId = String(msg.deviceId || '').trim();
        const deviceToken = typeof msg.deviceToken === 'string' ? msg.deviceToken : '';
        const firebaseIdToken = typeof msg.firebaseIdToken === 'string' ? msg.firebaseIdToken : '';
        const studioOwnerUid = typeof msg.studioOwnerUid === 'string' ? msg.studioOwnerUid.trim() : '';

        let authenticatedDevice = deviceToken ? service.authenticateDeviceToken(deviceId, deviceToken) : null;
        let verifiedOwnerUid: string | null = authenticatedDevice?.ownerUid ?? null;

        if (!authenticatedDevice && firebaseIdToken) {
          const fbUser = await verifyFirebaseToken(firebaseIdToken);
          if (fbUser?.uid) {
            verifiedOwnerUid = fbUser.uid;
            const existing = service.getDevice(deviceId);
            if (existing && existing.ownerUid === fbUser.uid && existing.status !== 'revoked') {
              authenticatedDevice = existing;
            }
          }
        }

        // Loopback local studio convenience when server and browser run on localhost
        const hostOnly = String(req.headers.host || '').toLowerCase().split(':')[0];
        const isLoopback =
          (remoteIp === '127.0.0.1' || remoteIp === '::1' || remoteIp === 'localhost') &&
          (hostOnly === 'localhost' || hostOnly === '127.0.0.1');
        if (!authenticatedDevice && isLoopback && studioOwnerUid) {
          const existing = service.getDevice(deviceId);
          if (existing && existing.ownerUid === studioOwnerUid && existing.status !== 'revoked') {
            authenticatedDevice = existing;
            verifiedOwnerUid = studioOwnerUid;
          }
        }

        if (!authenticatedDevice || !verifiedOwnerUid) {
          sendJson(ws, { type: 'auth_error', error: 'Device authentication failed.' });
          ws.close(4001, 'Unauthorized');
          return;
        }

        session = {
          ws,
          deviceId: authenticatedDevice.deviceId,
          ownerUid: verifiedOwnerUid,
          platform: authenticatedDevice.platform,
          subscribedAndroidId:
            typeof msg.subscribedAndroidId === 'string' ? msg.subscribedAndroidId : null,
          isAlive: true,
        };

        let set = sessionsByDevice.get(session.deviceId);
        if (!set) {
          set = new Set();
          sessionsByDevice.set(session.deviceId, set);
        }
        set.add(session);

        const updated = service.updateDeviceHeartbeat(session.deviceId, { online: true });
        sendJson(ws, { type: 'auth_ok', device: updated });

        if (session.platform === 'android') {
          broadcastToOwnerWindows(session.ownerUid, {
            type: 'device_presence',
            device: updated,
          });
          const rules = service.listCallRules(session.ownerUid, session.deviceId);
          sendJson(ws, { type: 'call_rules_sync', rules });
        }
        return;
      }

      if (!session) {
        sendJson(ws, { type: 'auth_error', error: 'Authenticate first.' });
        return;
      }

      if (type === 'subscribe_android' && session.platform === 'windows') {
        session.subscribedAndroidId = typeof msg.androidDeviceId === 'string' ? msg.androidDeviceId : null;
        return;
      }

      if (type === 'device_heartbeat') {
        const updated = service.updateDeviceHeartbeat(session.deviceId, {
          online: true,
          batteryLevel: typeof msg.batteryLevel === 'number' ? msg.batteryLevel : undefined,
          isCharging: typeof msg.isCharging === 'boolean' ? msg.isCharging : undefined,
          subnetHint: typeof msg.subnetHint === 'string' ? msg.subnetHint.slice(0, 64) : undefined,
          connectionQuality:
            msg.connectionQuality === 'excellent' ||
            msg.connectionQuality === 'good' ||
            msg.connectionQuality === 'fair'
              ? msg.connectionQuality
              : undefined,
          screenSharingActive:
            typeof msg.screenSharingActive === 'boolean' ? msg.screenSharingActive : undefined,
          permissions:
            msg.permissions && typeof msg.permissions === 'object'
              ? (msg.permissions as Partial<AndroidPermissionsState>)
              : undefined,
        });
        if (updated) {
          broadcastToOwnerWindows(session.ownerUid, { type: 'device_presence', device: updated }, updated.deviceId);
        }
        return;
      }

      if (type === 'screen_frame' && session.platform === 'android') {
        const dev = service.getDevice(session.deviceId);
        if (!dev || dev.status !== 'paired' || !dev.screenSharingActive) {
          return;
        }
        const frameBase64 = typeof msg.frameBase64 === 'string' ? msg.frameBase64 : '';
        if (!frameBase64 || frameBase64.length > 2_500_000) return;

        broadcastToOwnerWindows(
          session.ownerUid,
          {
            type: 'screen_frame',
            androidDeviceId: session.deviceId,
            frameBase64,
            mimeType: typeof msg.mimeType === 'string' ? msg.mimeType : 'image/jpeg',
            width: Number(msg.width || 0),
            height: Number(msg.height || 0),
            fps: Number(msg.fps || 0),
            quality: String(msg.quality || 'medium'),
            timestamp: new Date().toISOString(),
          },
          session.deviceId
        );
        return;
      }

      if (type === 'screen_stopped' && session.platform === 'android') {
        const updated = service.updateDeviceHeartbeat(session.deviceId, { screenSharingActive: false });
        broadcastToOwnerWindows(
          session.ownerUid,
          {
            type: 'screen_stopped',
            androidDeviceId: session.deviceId,
            reason: typeof msg.reason === 'string' ? msg.reason : 'User stopped mobile screen sharing.',
            device: updated,
          },
          session.deviceId
        );
        return;
      }

      if (type === 'command_result' && session.platform === 'android') {
        const commandId = String(msg.commandId || '');
        const ok = Boolean(msg.ok);
        const status = String(msg.status || (ok ? 'completed' : 'failed'));
        const summary = String(msg.summary || (ok ? 'Executed on Android device.' : 'Execution failed.'));
        const waiter = pendingCommandWaiters.get(commandId);
        if (waiter) {
          clearTimeout(waiter.timer);
          pendingCommandWaiters.delete(commandId);
          waiter.resolve({ ok, status, summary });
        }
        service.updateCommandResult(
          commandId,
          status === 'permission_required' ? 'permission_required' : ok ? 'completed' : 'failed',
          summary
        );
        broadcastToOwnerWindows(
          session.ownerUid,
          { type: 'command_result', androidDeviceId: session.deviceId, commandId, ok, status, summary },
          session.deviceId
        );
        return;
      }

      if (type === 'call_event' && session.platform === 'android') {
        const evt = service.recordCallEvent({
          deviceId: session.deviceId,
          ruleId: typeof msg.ruleId === 'string' ? msg.ruleId : null,
          callerNumber: String(msg.callerNumber || 'Unknown'),
          outcome: (String(msg.outcome || 'screened') as 'rejected' | 'allowed' | 'screened' | 'bypassed_permission_missing'),
          detail: String(msg.detail || 'Call processed by IRNIX RIVALRI CallScreeningService.'),
        });
        broadcastToOwnerWindows(
          session.ownerUid,
          { type: 'call_event', androidDeviceId: session.deviceId, event: evt },
          session.deviceId
        );
      }
    });

    ws.on('close', () => {
      clearTimeout(authTimeout);
      if (!session) return;
      const disconnectedDeviceId = session.deviceId;
      const set = sessionsByDevice.get(disconnectedDeviceId);
      if (set) {
        set.delete(session);
        if (set.size === 0) {
          sessionsByDevice.delete(disconnectedDeviceId);
          for (const [cmdId, waiter] of pendingCommandWaiters.entries()) {
            if (waiter.deviceId === disconnectedDeviceId) {
              clearTimeout(waiter.timer);
              pendingCommandWaiters.delete(cmdId);
              waiter.resolve({
                ok: false,
                status: 'failed',
                summary: 'Android RIVALRI disconnected from WebSocket before completing command.',
              });
            }
          }
          const updated = service.updateDeviceHeartbeat(disconnectedDeviceId, {
            online: false,
            screenSharingActive: false,
            connectionQuality: 'offline',
          });
          if (updated && session.platform === 'android') {
            broadcastToOwnerWindows(session.ownerUid, { type: 'device_presence', device: updated }, disconnectedDeviceId);
          }
        }
      }
    });
  });

  function closeAll() {
    clearInterval(heartbeatInterval);
    for (const [cmdId, waiter] of pendingCommandWaiters.entries()) {
      clearTimeout(waiter.timer);
      pendingCommandWaiters.delete(cmdId);
      waiter.resolve({ ok: false, status: 'failed', summary: 'Connector server shut down.' });
    }
    for (const set of sessionsByDevice.values()) {
      for (const s of set) {
        try {
          s.ws.close();
        } catch {
          // ignore
        }
      }
    }
    sessionsByDevice.clear();
    wss.close();
  }

  return {
    attachUpgrade,
    broadcastToOwnerWindows,
    broadcastToDevice,
    isDeviceConnectedWs,
    kickDeviceSessions,
    dispatchCommandToAndroid,
    closeAll,
  };
}
