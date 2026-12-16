import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import express from 'express';
import { createOsCoupons, registerOsCouponRoutes, resetCouponRateLimiterForTests } from './osCoupons.ts';
import { createOneKeyService } from './onekeyService.ts';
import { registerOneKeyRoutes } from './onekeyRoutes.ts';
import { ONEKEY_18_CAPABILITIES } from '../core/onekeyCapabilities.ts';
import { PHONE_FEATURES } from '../components/onekey/OneKeyPhoneFeatures.tsx';
import { toWebUsbSnapshot } from '../core/webUsbBeatO.ts';

const ROOT = process.cwd();

async function withServer(
  setup: (app: express.Express) => void,
  fn: (baseUrl: string) => Promise<void>
): Promise<void> {
  const app = express();
  app.use(express.json());
  setup(app);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as { port: number };
  try {
    await fn(`http://127.0.0.1:${addr.port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test('PWA assets exist with valid PNG headers and VitePWA config is standalone', () => {
  for (const rel of [
    'public/icon.svg',
    'public/pwa-192x192.png',
    'public/pwa-512x512.png',
    'public/pwa-maskable-512x512.png',
    'public/apple-touch-icon.png',
  ]) {
    const abs = path.join(ROOT, rel);
    assert.equal(fs.existsSync(abs), true, `Missing PWA asset: ${rel}`);
    const data = fs.readFileSync(abs);
    if (rel.endsWith('.png')) {
      assert.equal(data[0], 0x89);
      assert.equal(data[1], 0x50);
      assert.equal(data[2], 0x4e);
      assert.equal(data[3], 0x47);
    }
  }
  const viteCfg = fs.readFileSync(path.join(ROOT, 'vite.config.ts'), 'utf8');
  assert.match(viteCfg, /VitePWA/);
  assert.match(viteCfg, /display:\s*'standalone'/);
  assert.match(viteCfg, /short_name:\s*'IRNIX ONEKEY'/);
});

test('ONEKEY has zero APK download buttons or Termux instructions while preserving RIVALRI and CAPITAL', () => {
  const downloadCenter = fs.readFileSync(path.join(ROOT, 'src/components/website/DownloadCenter.tsx'), 'utf8');
  const oneKeyPortal = fs.readFileSync(path.join(ROOT, 'src/components/OneKeyPortal.tsx'), 'utf8');
  const entryScreen = fs.readFileSync(path.join(ROOT, 'src/components/onekey/OneKeyEntryScreen.tsx'), 'utf8');
  const ecosystemSvc = fs.readFileSync(path.join(ROOT, 'src/server/ecosystemService.ts'), 'utf8');
  const oneKeyHardwareDoc = fs.readFileSync(path.join(ROOT, 'docs/ONEKEY_HARDWARE_HANDOFF.md'), 'utf8');

  assert.doesNotMatch(downloadCenter, /onekey-android/i);
  assert.doesNotMatch(oneKeyPortal, /onekey-android/i);
  assert.doesNotMatch(oneKeyPortal, /IRNIX ONEKEY Android app/i);
  assert.doesNotMatch(ecosystemSvc, /OTG Helper APK|APK via GitHub Actions|Termux fallback/i);
  assert.equal(fs.existsSync(path.join(ROOT, '.github/workflows/onekey-android.yml')), false);
  assert.equal(fs.existsSync(path.join(ROOT, 'onekey-android')), false);
  assert.doesNotMatch(oneKeyHardwareDoc, /Termux setup|Termux:API/i);
  const authGate = oneKeyPortal.indexOf('ONEKEY account-first gate');
  const menu = oneKeyPortal.indexOf('// Mode 1: ONEKEY Entry Screen');
  assert.ok(authGate >= 0 && menu > authGate, 'ONEKEY sign-in gate must be rendered before the two-mode menu.');

  // Entry screen defines GOD MOB AREA and IRNIX PORTABLE
  assert.match(entryScreen, /GOD MOB AREA/);
  assert.match(entryScreen, /IRNIX PORTABLE/);
  assert.match(entryScreen, /BeatO Curve/);

  // CAPITAL and RIVALRI intact
  assert.match(downloadCenter, /CAPITAL/);
  assert.match(downloadCenter, /RIVALRI/);
  assert.match(ecosystemSvc, /IRNIX CAPITAL/);
  assert.match(ecosystemSvc, /IRNIX RIVALRI/);
});


test('WebUSB does not label generic USB bridge chips as BeatO without descriptive device identity', () => {
  const genericBridge = toWebUsbSnapshot({
    vendorId: 0x0483,
    productId: 0x5740,
    manufacturerName: 'STMicroelectronics',
    productName: 'USB Serial Device',
  });
  assert.equal(genericBridge.isLikelyBeatO, false);

  const describedCurve = toWebUsbSnapshot({
    vendorId: 0x1234,
    productId: 0x5678,
    manufacturerName: 'BeatO',
    productName: 'Curve USB',
  });
  assert.equal(describedCurve.isLikelyBeatO, true);
});

test('All 18 Web/PWA capabilities and 18 PHONE_FEATURES bridge definitions exist', () => {
  assert.equal(ONEKEY_18_CAPABILITIES.length, 18);
  assert.equal(PHONE_FEATURES.length, 18);
});

test('ONEKEY backend enforces 401 unauth, 403 unactivated, promo verify/enable/disable, WebUSB disconnect lock, security, and AI history', async () => {
  resetCouponRateLimiterForTests();
  const db = new DatabaseSync(':memory:');
  process.env.IRNIX_ADMIN_TOKEN = 'test-admin-secret-token';
  let activatedUser = false;

  const verifyFirebaseToken = async (token: string) => {
    if (token === 'user-token-123') {
      return {
        uid: 'uid_onekey_1',
        email: 'user1@irnix.test',
        emailVerified: true,
      };
    }
    return null;
  };

  const service = createOneKeyService({
    sqliteDb: db,
    hasActiveOneKeyEntitlement: async () => activatedUser,
  });

  await withServer(
    (app) => {
      registerOsCouponRoutes(app, db, { verifyFirebaseToken, isStorageConfigured: () => true });
      registerOneKeyRoutes(app, service, {
        verifyFirebaseToken,
        generateAiReply: async ({ prompt, mode }) => ({
          reply: `Mocked Gemini (${mode}): ${prompt}`,
          model: 'gemini-4-hydrogen',
          intentAction: null,
        }),
      });
    },
    async (baseUrl) => {
      // 1. Unauthenticated request blocked with 401
      const unauthRes = await fetch(`${baseUrl}/api/onekey/status`);
      assert.equal(unauthRes.status, 401);

      // 2. Authenticated but not activated -> /api/onekey/security returns 403
      const unactSec = await fetch(`${baseUrl}/api/onekey/security`, {
        headers: { Authorization: 'Bearer user-token-123' },
      });
      assert.equal(unactSec.status, 403);

      // 3. Create coupon, disable/revoke it, re-enable it, verify it, then redeem it
      const created = createOsCoupons(db, 1, null, 'admin');
      const coupon = created[0];
      assert.ok(coupon.code.startsWith('IRNIX-'));

      const revokeRes = await fetch(`${baseUrl}/api/admin/os/coupons/${coupon.id}/revoke`, {
        method: 'POST',
        headers: { Authorization: 'Bearer test-admin-secret-token' },
      });
      assert.equal(revokeRes.status, 200);

      const verifyRevoked = await fetch(`${baseUrl}/api/os/coupons/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer user-token-123' },
        body: JSON.stringify({ code: coupon.code }),
      });
      assert.equal(verifyRevoked.status, 410);

      const enableRes = await fetch(`${baseUrl}/api/admin/os/coupons/${coupon.id}/enable`, {
        method: 'POST',
        headers: { Authorization: 'Bearer test-admin-secret-token' },
      });
      assert.equal(enableRes.status, 200);

      const verifyOk = await fetch(`${baseUrl}/api/os/coupons/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer user-token-123' },
        body: JSON.stringify({ code: coupon.code }),
      });
      assert.equal(verifyOk.status, 200);

      const redeemRes = await fetch(`${baseUrl}/api/os/coupons/redeem`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer user-token-123' },
        body: JSON.stringify({ code: coupon.code }),
      });
      assert.equal(redeemRes.status, 200);
      activatedUser = true;

      // 4. Register BeatO Curve WebUSB device
      const regRes = await fetch(`${baseUrl}/api/onekey/devices/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer user-token-123' },
        body: JSON.stringify({
          label: 'BeatO Curve USB-C',
          deviceKind: 'beato_curve',
          vendorId: 0x0483,
          productId: 0x5740,
          manufacturer: 'BeatO',
          productName: 'BeatO Curve Glucometer',
          serialNumber: 'BC-987654321',
          lockOnDisconnect: true,
        }),
      });
      assert.equal(regRes.status, 201);
      const regJson = (await regRes.json()) as { device: { id: string; pairingCode: string; serialMasked: string } };
      assert.match(regJson.device.serialMasked, /4321$/);

      // 5. Pair with pairing code
      const pairRes = await fetch(`${baseUrl}/api/onekey/devices/pair`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer user-token-123' },
        body: JSON.stringify({ pairingCode: regJson.device.pairingCode }),
      });
      assert.equal(pairRes.status, 200);

      // 6. Disconnect triggers USB disconnect session lock
      const discRes = await fetch(`${baseUrl}/api/onekey/devices/${regJson.device.id}/disconnect`, {
        method: 'POST',
        headers: { Authorization: 'Bearer user-token-123' },
      });
      assert.equal(discRes.status, 200);
      const discJson = (await discRes.json()) as { sessionLocked: boolean };
      assert.equal(discJson.sessionLocked, true);

      // 7. Reconnect unlocks session
      const recRes = await fetch(`${baseUrl}/api/onekey/devices/${regJson.device.id}/reconnect`, {
        method: 'POST',
        headers: { Authorization: 'Bearer user-token-123' },
      });
      assert.equal(recRes.status, 200);
      const recJson = (await recRes.json()) as { sessionLocked: boolean };
      assert.equal(recJson.sessionLocked, false);

      // 8. Save & read feature permissions
      const permPut = await fetch(`${baseUrl}/api/onekey/permissions`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer user-token-123' },
        body: JSON.stringify({ permissions: { battery: { enabled: true, permissionState: 'granted' } } }),
      });
      assert.equal(permPut.status, 200);
      const permJson = (await permPut.json()) as { permissions: { battery: { enabled: boolean } } };
      assert.equal(permJson.permissions.battery.enabled, true);

      // 9. AI assistant persists conversation
      const aiPost = await fetch(`${baseUrl}/api/onekey/assistant`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer user-token-123' },
        body: JSON.stringify({ prompt: 'Check device posture', mode: 'god_mob' }),
      });
      assert.equal(aiPost.status, 200);
      const aiHist = await fetch(`${baseUrl}/api/onekey/assistant/history?mode=god_mob`, {
        headers: { Authorization: 'Bearer user-token-123' },
      });
      assert.equal(aiHist.status, 200);
      const histJson = (await aiHist.json()) as { history: Array<{ role: string }> };
      assert.equal(histJson.history.length, 2);

      // 10. Security audit log & device revoke
      const revDev = await fetch(`${baseUrl}/api/onekey/devices/${regJson.device.id}/revoke`, {
        method: 'POST',
        headers: { Authorization: 'Bearer user-token-123' },
      });
      assert.equal(revDev.status, 200);

      const secRes = await fetch(`${baseUrl}/api/onekey/security`, {
        headers: { Authorization: 'Bearer user-token-123' },
      });
      assert.equal(secRes.status, 200);
      const secJson = (await secRes.json()) as { securityEvents: unknown[]; connectionHistory: unknown[] };
      assert.ok(secJson.securityEvents.length >= 4);
      assert.ok(secJson.connectionHistory.length >= 4);
    }
  );
});
