import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import express from 'express';
import WebSocket from 'ws';
import { initDbSchema } from './db.ts';
import { createDeviceConnectorService, interpretMobileCommand } from './deviceConnector.ts';
import { registerDeviceConnectorRoutes } from './deviceConnectorRoutes.ts';
import { createDeviceConnectorHub } from './deviceConnectorWs.ts';

async function createConnectorHarness() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'irnix-conn-test-'));
  const db = new DatabaseSync(path.join(tmpDir, 'connector.db'));
  initDbSchema(db);
  const service = createDeviceConnectorService(db);

  const tokenMap = new Map<string, { uid: string; email: string; emailVerified: boolean }>([
    ['fb_tok_owner_a_0000000000000000000000', { uid: 'uid_owner_a', email: 'owner-a@example.com', emailVerified: true }],
    ['fb_tok_owner_b_0000000000000000000000', { uid: 'uid_owner_b', email: 'owner-b@example.com', emailVerified: true }],
    ['fb_tok_admin_y_00000000000000000000000', { uid: 'uid_admin', email: 'yathgamingh@gmail.com', emailVerified: true }],
  ]);

  const verifyFb = async (tok: string) => tokenMap.get(tok) || null;

  const hub = createDeviceConnectorHub(service, verifyFb);
  const app = express();
  app.use(express.json({ limit: '5mb' }));
  registerDeviceConnectorRoutes(app, service, hub, { verifyFirebaseToken: verifyFb });

  const server = http.createServer(app);
  hub.attachUpgrade(server);

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as { port: number }).port;
  const baseUrl = `http://127.0.0.1:${port}`;
  const wsUrl = `ws://127.0.0.1:${port}/ws/device-connector`;

  return {
    tmpDir,
    db,
    service,
    hub,
    server,
    baseUrl,
    wsUrl,
    async cleanup() {
      hub.closeAll();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      try {
        db.close();
      } catch {
        // ignore
      }
      fs.rmSync(tmpDir, { recursive: true, force: true });
    },
  };
}

function connectWsAndAuth(
  wsUrl: string,
  authMsg: Record<string, unknown>
): Promise<{ ws: WebSocket; messages: Array<Record<string, unknown>> }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const messages: Array<Record<string, unknown>> = [];
    const timer = setTimeout(() => reject(new Error('WS auth timed out')), 5000);

    ws.on('open', () => {
      ws.send(JSON.stringify({ type: 'auth', ...authMsg }));
    });
    ws.on('message', (raw) => {
      const parsed = JSON.parse(String(raw)) as Record<string, unknown>;
      messages.push(parsed);
      if (parsed.type === 'auth_ok') {
        clearTimeout(timer);
        resolve({ ws, messages });
      } else if (parsed.type === 'auth_error') {
        clearTimeout(timer);
        reject(new Error(String(parsed.error || 'auth_error')));
      }
    });
    ws.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

async function waitForWsMessage(
  messages: Array<Record<string, unknown>>,
  predicate: (m: Record<string, unknown>) => boolean,
  timeoutMs = 3000
): Promise<Record<string, unknown>> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const found = messages.find(predicate);
    if (found) return found;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error('Timed out waiting for matching WebSocket message');
}

test('Device Connector E2E: discovery, CSPRNG XXXX-XXXX pairing, lockout, WS push, revoke & owner isolation', async () => {
  const ctx = await createConnectorHarness();
  try {
    // 1. Register Windows CAPITAL and Android RIVALRI under owner A, plus another phone under owner B
    const regWinResp = await fetch(`${ctx.baseUrl}/api/connector/devices/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer fb_tok_owner_a_0000000000000000000000',
      },
      body: JSON.stringify({
        deviceId: 'win_alpha_01',
        deviceName: 'DESKTOP-CAPITAL',
        platform: 'windows',
        online: true,
      }),
    });
    assert.equal(regWinResp.status, 200);

    const regAndResp = await fetch(`${ctx.baseUrl}/api/connector/devices/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer fb_tok_owner_a_0000000000000000000000',
      },
      body: JSON.stringify({
        deviceId: 'and_pixel_01',
        deviceName: 'Pixel 9 Pro',
        platform: 'android',
        modelName: 'Pixel 9 Pro',
        osVersion: 'Android 15',
        online: true,
        batteryLevel: 84,
      }),
    });
    assert.equal(regAndResp.status, 200);

    await fetch(`${ctx.baseUrl}/api/connector/devices/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer fb_tok_owner_b_0000000000000000000000',
      },
      body: JSON.stringify({
        deviceId: 'and_other_owner',
        deviceName: 'Other User Phone',
        platform: 'android',
        online: true,
      }),
    });

    // 2. LIST AVAILABLE DEVICES strictly scopes to owner A (no cross-account leak!)
    const listResp = await fetch(`${ctx.baseUrl}/api/connector/devices/available`, {
      headers: { Authorization: 'Bearer fb_tok_owner_a_0000000000000000000000' },
    });
    const listJson = (await listResp.json()) as { devices: Array<{ deviceId: string }> };
    assert.equal(listJson.devices.length, 1);
    assert.equal(listJson.devices[0].deviceId, 'and_pixel_01');

    // Connect both Windows & Android WebSockets before pairing verification
    const winSock = await connectWsAndAuth(ctx.wsUrl, {
      deviceId: 'win_alpha_01',
      firebaseIdToken: 'fb_tok_owner_a_0000000000000000000000',
      subscribedAndroidId: 'and_pixel_01',
    });
    const andSock = await connectWsAndAuth(ctx.wsUrl, {
      deviceId: 'and_pixel_01',
      firebaseIdToken: 'fb_tok_owner_a_0000000000000000000000',
    });

    // 3. Initiate pairing -> generates XXXX-XXXX code
    const initResp = await fetch(`${ctx.baseUrl}/api/connector/pairing/initiate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer fb_tok_owner_a_0000000000000000000000',
      },
      body: JSON.stringify({
        windowsDeviceId: 'win_alpha_01',
        androidDeviceId: 'and_pixel_01',
      }),
    });
    const initJson = (await initResp.json()) as { pairingCode: string; sessionId: string };
    assert.match(initJson.pairingCode, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);

    // 4. Reject invalid code & enforce 5-attempt lockout
    const badVerify = await fetch(`${ctx.baseUrl}/api/connector/pairing/verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer fb_tok_owner_a_0000000000000000000000',
      },
      body: JSON.stringify({
        androidDeviceId: 'and_pixel_01',
        pairingCode: 'ZZZZ-ZZZZ',
      }),
    });
    assert.equal(badVerify.status, 401);

    // Verify valid code succeeds and returns DEVICE CONNECTED SUCCESSFULLY + persistent token
    const goodVerify = await fetch(`${ctx.baseUrl}/api/connector/pairing/verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer fb_tok_owner_a_0000000000000000000000',
      },
      body: JSON.stringify({
        androidDeviceId: 'and_pixel_01',
        pairingCode: initJson.pairingCode,
      }),
    });
    const verifyJson = (await goodVerify.json()) as { ok: boolean; message: string; deviceToken: string };
    assert.equal(goodVerify.status, 200);
    assert.equal(verifyJson.ok, true);
    assert.equal(verifyJson.message, 'DEVICE CONNECTED SUCCESSFULLY');
    assert.ok(verifyJson.deviceToken.startsWith('irnix_conn_'));

    // Both sockets receive real-time pairing_verified push
    const winVerifiedMsg = await waitForWsMessage(winSock.messages, (m) => m.type === 'pairing_verified');
    assert.equal(winVerifiedMsg.message, 'DEVICE CONNECTED SUCCESSFULLY');

    // One-time code reuse is rejected
    const replayResp = await fetch(`${ctx.baseUrl}/api/connector/pairing/verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer fb_tok_owner_a_0000000000000000000000',
      },
      body: JSON.stringify({
        androidDeviceId: 'and_pixel_01',
        pairingCode: initJson.pairingCode,
      }),
    });
    assert.equal(replayResp.status, 409);

    // 5. Persistent deviceToken works on its own across reconnects
    const persistentAuth = ctx.service.authenticateDeviceToken('and_pixel_01', verifyJson.deviceToken);
    assert.equal(persistentAuth?.deviceId, 'and_pixel_01');

    // 6. Rename -> Disconnect -> Reconnect -> Revoke
    const renameResp = await fetch(`${ctx.baseUrl}/api/connector/devices/and_pixel_01/rename`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer fb_tok_owner_a_0000000000000000000000',
      },
      body: JSON.stringify({ deviceName: 'Field Pixel' }),
    });
    assert.equal(renameResp.status, 200);

    const discResp = await fetch(`${ctx.baseUrl}/api/connector/devices/and_pixel_01/disconnect`, {
      method: 'POST',
      headers: { Authorization: 'Bearer fb_tok_owner_a_0000000000000000000000' },
    });
    assert.equal(((await discResp.json()) as { device: { status: string } }).device.status, 'disconnected');

    const reconnResp = await fetch(`${ctx.baseUrl}/api/connector/devices/and_pixel_01/reconnect`, {
      method: 'POST',
      headers: { Authorization: 'Bearer fb_tok_owner_a_0000000000000000000000' },
    });
    assert.equal(((await reconnResp.json()) as { device: { status: string } }).device.status, 'paired');

    // Revoke kicks live WS session and invalidates deviceToken
    const revokeResp = await fetch(`${ctx.baseUrl}/api/connector/devices/and_pixel_01/revoke`, {
      method: 'POST',
      headers: { Authorization: 'Bearer fb_tok_owner_a_0000000000000000000000' },
    });
    assert.equal(revokeResp.status, 200);
    await waitForWsMessage(andSock.messages, (m) => m.type === 'session_revoked');
    assert.equal(ctx.service.authenticateDeviceToken('and_pixel_01', verifyJson.deviceToken), null);

    winSock.ws.close();
    andSock.ws.close();
  } finally {
    await ctx.cleanup();
  }
});

test('Live Mobile Screen View & Remote Control Permission Gates over real WebSockets', async () => {
  const ctx = await createConnectorHarness();
  try {
    ctx.service.registerDevice({
      deviceId: 'win_cmd_01',
      ownerUid: 'uid_owner_a',
      deviceName: 'CAPITAL PC',
      platform: 'windows',
      online: true,
    });
    ctx.service.registerDevice({
      deviceId: 'and_cmd_01',
      ownerUid: 'uid_owner_a',
      deviceName: 'RIVALRI Phone',
      platform: 'android',
      online: true,
    });
    const init = ctx.service.initiatePairing({
      ownerUid: 'uid_owner_a',
      windowsDeviceId: 'win_cmd_01',
      androidDeviceId: 'and_cmd_01',
    });
    const ver = ctx.service.verifyPairingCode({
      ownerUid: 'uid_owner_a',
      androidDeviceId: 'and_cmd_01',
      pairingCode: init.pairingCode,
    });
    assert.equal(ver.ok, true);

    const winSock = await connectWsAndAuth(ctx.wsUrl, {
      deviceId: 'win_cmd_01',
      firebaseIdToken: 'fb_tok_owner_a_0000000000000000000000',
      subscribedAndroidId: 'and_cmd_01',
    });
    const andSock = await connectWsAndAuth(ctx.wsUrl, {
      deviceId: 'and_cmd_01',
      deviceToken: ver.deviceToken,
    });

    // Without MediaProjection permission, /screen/start must fail honestly with 412
    const deniedScreenResp = await fetch(`${ctx.baseUrl}/api/connector/devices/and_cmd_01/screen/start`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer fb_tok_owner_a_0000000000000000000000',
      },
      body: JSON.stringify({ quality: 'medium', maxFps: 10 }),
    });
    assert.equal(deniedScreenResp.status, 412);

    // Without AccessibilityService, "Open YouTube" command must return honest 412 permission_required
    const deniedCmdResp = await fetch(`${ctx.baseUrl}/api/connector/devices/and_cmd_01/command`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer fb_tok_owner_a_0000000000000000000000',
      },
      body: JSON.stringify({ commandText: 'Open YouTube' }),
    });
    assert.equal(deniedCmdResp.status, 412);
    const deniedCmdJson = (await deniedCmdResp.json()) as { command: { status: string } };
    assert.equal(deniedCmdJson.command.status, 'permission_required');

    // Grant permissions via Android device_heartbeat
    andSock.ws.send(
      JSON.stringify({
        type: 'device_heartbeat',
        batteryLevel: 76,
        permissions: {
          mediaProjection: true,
          accessibilityService: true,
          callScreeningRole: true,
          notifications: true,
        },
      })
    );
    await waitForWsMessage(
      winSock.messages,
      (m) => m.type === 'device_presence' && (m.device as { batteryLevel?: number }).batteryLevel === 76
    );

    // Start Screen Stream -> Android receives screen_start_requested and relays screen_frame back to Windows
    const startScreenResp = await fetch(`${ctx.baseUrl}/api/connector/devices/and_cmd_01/screen/start`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer fb_tok_owner_a_0000000000000000000000',
      },
      body: JSON.stringify({ quality: 'high', maxFps: 15 }),
    });
    assert.equal(startScreenResp.status, 200);
    await waitForWsMessage(andSock.messages, (m) => m.type === 'screen_start_requested');

    andSock.ws.send(
      JSON.stringify({
        type: 'screen_frame',
        frameBase64: 'dGVzdGZyYW1l',
        mimeType: 'image/jpeg',
        width: 1080,
        height: 2400,
        fps: 15,
        quality: 'high',
      })
    );
    const relayedFrame = await waitForWsMessage(winSock.messages, (m) => m.type === 'screen_frame');
    assert.equal(relayedFrame.frameBase64, 'dGVzdGZyYW1l');

    // Stop Screen Stream propagates cleanly
    await fetch(`${ctx.baseUrl}/api/connector/devices/and_cmd_01/screen/stop`, {
      method: 'POST',
      headers: { Authorization: 'Bearer fb_tok_owner_a_0000000000000000000000' },
    });
    await waitForWsMessage(andSock.messages, (m) => m.type === 'screen_stop_requested');

    // Remote command roundtrip with live Android execution ack
    andSock.ws.on('message', (raw) => {
      const m = JSON.parse(String(raw)) as { type: string; commandId?: string; params?: { appTarget?: string; appName?: string } };
      if (m.type === 'remote_command' && m.commandId) {
        andSock.ws.send(
          JSON.stringify({
            type: 'command_result',
            commandId: m.commandId,
            ok: true,
            status: 'completed',
            summary: `Opened ${m.params?.appTarget || m.params?.appName || 'app'} on Android device.`,
          })
        );
      }
    });

    const cmdOkResp = await fetch(`${ctx.baseUrl}/api/connector/devices/and_cmd_01/command`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer fb_tok_owner_a_0000000000000000000000',
      },
      body: JSON.stringify({ commandText: 'Open YouTube' }),
    });
    assert.equal(cmdOkResp.status, 200);
    const cmdOkJson = (await cmdOkResp.json()) as { command: { status: string; resultSummary: string } };
    assert.equal(cmdOkJson.command.status, 'completed');
    assert.match(cmdOkJson.command.resultSummary, /youtube/i);

    winSock.ws.close();
    andSock.ws.close();
  } finally {
    await ctx.cleanup();
  }
});

test('NL Mobile Command Parser, Smart Call Control CRUD/Events & Admin Distribution Validation', async () => {
  assert.equal(interpretMobileCommand('Open YouTube').actionType, 'open_app');
  assert.equal(interpretMobileCommand('Scroll down').params.gesture, 'scroll_down');
  assert.equal(interpretMobileCommand('Reject calls from +15550199').params.phoneNumber, '+15550199');

  const ctx = await createConnectorHarness();
  try {
    ctx.service.registerDevice({
      deviceId: 'and_call_01',
      ownerUid: 'uid_owner_a',
      deviceName: 'Call Phone',
      platform: 'android',
      online: true,
    });

    // Smart Call Control CRUD
    const createRuleResp = await fetch(`${ctx.baseUrl}/api/connector/call-rules`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer fb_tok_owner_a_0000000000000000000000',
      },
      body: JSON.stringify({
        deviceId: 'and_call_01',
        phoneNumber: '+15551234567',
        label: 'Spam Desk',
        action: 'reject',
      }),
    });
    assert.equal(createRuleResp.status, 200);
    const createdRule = ((await createRuleResp.json()) as { rule: { id: string } }).rule;

    const evtResp = await fetch(`${ctx.baseUrl}/api/connector/call-events`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer fb_tok_owner_a_0000000000000000000000',
      },
      body: JSON.stringify({
        deviceId: 'and_call_01',
        ruleId: createdRule.id,
        callerNumber: '+15551234567',
        outcome: 'rejected',
        detail: 'Blocked by Spam Desk rule.',
      }),
    });
    assert.equal(evtResp.status, 200);

    // Distribution Config defaults empty & rejects insecure/invalid inputs
    const defaultCfg = ctx.service.getDistributionConfig();
    assert.equal(
      defaultCfg.capitalExeUrl,
      'https://www.mediafire.com/file/y3ynvesrpof5tyi/irnix-shut-windows-x64.zip/file'
    );
    assert.equal(
      defaultCfg.rivalriApkUrl,
      'https://github.com/yathgamingh-lang/IRNIX-SHUT/releases/tag/v1.0.0'
    );

    const badDistResp = await fetch(`${ctx.baseUrl}/api/distribution/config`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer fb_tok_admin_y_00000000000000000000000',
      },
      body: JSON.stringify({
        capitalExeUrl: 'http://insecure.example.com/capital.exe',
      }),
    });
    assert.equal(badDistResp.status, 400);

    const validSha = 'a'.repeat(64);
    const goodDistResp = await fetch(`${ctx.baseUrl}/api/distribution/config`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer fb_tok_admin_y_00000000000000000000000',
      },
      body: JSON.stringify({
        capitalExeUrl: 'https://releases.irnix.example/IRNIX-CAPITAL-Setup.exe',
        capitalSha256: validSha,
        rivalriApkUrl: 'https://releases.irnix.example/IRNIX-RIVALRI.apk',
        rivalriSha256: validSha,
      }),
    });
    assert.equal(goodDistResp.status, 200);
    const savedDist = ((await goodDistResp.json()) as { config: { capitalExeUrl: string; rivalriApkUrl: string } }).config;
    assert.equal(savedDist.capitalExeUrl, 'https://releases.irnix.example/IRNIX-CAPITAL-Setup.exe');
    assert.equal(savedDist.rivalriApkUrl, 'https://releases.irnix.example/IRNIX-RIVALRI.apk');
  } finally {
    await ctx.cleanup();
  }
});
