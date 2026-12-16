import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import express from 'express';
import { DEFAULT_DISTRIBUTION_CONFIG } from '../core/defaultSettings.ts';
import type { DistributionConfig } from '../core/types.ts';
import { initDbSchema } from './db.ts';
import { createEcosystemStore, resolveReleaseDownloadStatus } from './ecosystemService.ts';
import { registerEcosystemRoutes } from './ecosystemRoutes.ts';
import { createOsCoupons, initOsCouponSchema, resetCouponRateLimiterForTests } from './osCoupons.ts';
import type { VerifiedFirebaseUser } from './firebaseAuth.ts';

function createTestHarness() {
  const db = new DatabaseSync(':memory:');
  initDbSchema(db);
  initOsCouponSchema(db);

  let distConfig: DistributionConfig = { ...DEFAULT_DISTRIBUTION_CONFIG };

  const store = createEcosystemStore({
    sqliteDb: db,
    pgPool: null,
    getDistributionConfig: () => distConfig,
    saveDistributionConfig: (patch, updatedBy) => {
      distConfig = {
        ...distConfig,
        ...patch,
        updatedBy,
        updatedAt: new Date().toISOString(),
      };
      return distConfig;
    },
    listDevicesStats: () => ({ total: 2, online: 1 }),
  });

  const usersByToken: Record<string, VerifiedFirebaseUser> = {
    'admin-token': {
      uid: 'uid-admin-1',
      email: 'yathgamingh@gmail.com',
      displayName: 'IRNIX Admin',
      emailVerified: true,
    },
    'user-token': {
      uid: 'uid-user-1',
      email: 'member@irnix.example',
      displayName: 'Standard Member',
      emailVerified: true,
    },
    'second-user-token': {
      uid: 'uid-user-2',
      email: 'second@irnix.example',
      displayName: 'Second Member',
      emailVerified: true,
    },
    'unverified-admin-token': {
      uid: 'uid-admin-unverified',
      email: 'yathgamingh@gmail.com',
      displayName: 'Unverified Email',
      emailVerified: false,
    },
  };

  const app = express();
  app.use(express.json());
  registerEcosystemRoutes(app, store, {
    verifyFirebaseToken: async (token) => usersByToken[token] || null,
    listPairedDevicesForUser: (uid) =>
      uid === 'uid-user-1'
        ? [
            {
              deviceId: 'and_test_01',
              ownerUid: 'uid-user-1',
              ownerEmail: 'member@irnix.example',
              deviceName: 'Pixel 9 Pro',
              platform: 'android',
              modelName: 'Pixel 9 Pro',
              osVersion: 'Android 15',
              appVersion: '1.0.0',
              status: 'paired',
              online: true,
              subnetHint: '192.168.1',
              batteryLevel: 88,
              isCharging: false,
              connectionQuality: 'excellent',
              relayMode: 'same_lan_optimized',
              screenSharingActive: false,
              permissions: {
                mediaProjection: false,
                accessibilityService: true,
                callScreeningRole: false,
                notifications: true,
              },
              pairedWithDeviceId: 'win_test_01',
              lastSeenAt: new Date().toISOString(),
              createdAt: new Date().toISOString(),
            },
          ]
        : [],
  });

  return { app, db, store };
}

async function withServer(
  app: express.Express,
  fn: (baseUrl: string) => Promise<void>
): Promise<void> {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  try {
    await fn(baseUrl);
  } finally {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test('ecosystem blocks unauthenticated requests even from localhost and rejects non-admin users from /api/admin/ecosystem/*', async () => {
  resetCouponRateLimiterForTests();
  const prevAdminToken = process.env.IRNIX_ADMIN_TOKEN;
  const prevAdminEmail = process.env.IRNIX_ADMIN_EMAIL;
  delete process.env.IRNIX_ADMIN_TOKEN;
  delete process.env.IRNIX_ADMIN_EMAIL;

  try {
    const { app } = createTestHarness();
    await withServer(app, async (baseUrl) => {
      // Unauthenticated user endpoints fail closed (401), never bypassed on 127.0.0.1
      const profileNoAuth = await fetch(`${baseUrl}/api/account/profile`);
      assert.equal(profileNoAuth.status, 401);

      const downloadsNoAuth = await fetch(`${baseUrl}/api/account/downloads`);
      assert.equal(downloadsNoAuth.status, 401);

      const redeemNoAuth = await fetch(`${baseUrl}/api/entitlements/redeem`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: 'IRNX-AAAA-BBBB-CCCC' }),
      });
      assert.equal(redeemNoAuth.status, 401);

      // Unauthenticated admin routes -> 401
      const adminNoAuth = await fetch(`${baseUrl}/api/admin/ecosystem/overview`);
      assert.equal(adminNoAuth.status, 401);

      // Standard user blocked from all admin routes -> 403
      const adminAsUser = await fetch(`${baseUrl}/api/admin/ecosystem/overview`, {
        headers: { Authorization: 'Bearer user-token' },
      });
      assert.equal(adminAsUser.status, 403);

      const adminUsersAsUser = await fetch(`${baseUrl}/api/admin/ecosystem/users`, {
        headers: { Authorization: 'Bearer user-token' },
      });
      assert.equal(adminUsersAsUser.status, 403);

      const adminCreatePromoAsUser = await fetch(`${baseUrl}/api/admin/ecosystem/promos`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer user-token',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ productScope: 'all', count: 1 }),
      });
      assert.equal(adminCreatePromoAsUser.status, 403);

      // Unverified email even matching admin address -> 403
      const unverifiedAdmin = await fetch(`${baseUrl}/api/admin/ecosystem/overview`, {
        headers: { Authorization: 'Bearer unverified-admin-token' },
      });
      assert.equal(unverifiedAdmin.status, 403);

      // Verified admin -> 200
      const adminOk = await fetch(`${baseUrl}/api/admin/ecosystem/overview`, {
        headers: { Authorization: 'Bearer admin-token' },
      });
      assert.equal(adminOk.status, 200);
      const body = (await adminOk.json()) as {
        overview: { storageBackend: string; connectedDevicesTotal: number };
        catalog: Array<{ productId: string }>;
      };
      assert.equal(body.overview.storageBackend, 'sqlite');
      assert.equal(body.overview.connectedDevicesTotal, 2);
      assert.equal(body.catalog.length, 3);
    });
  } finally {
    if (prevAdminToken !== undefined) process.env.IRNIX_ADMIN_TOKEN = prevAdminToken;
    if (prevAdminEmail !== undefined) process.env.IRNIX_ADMIN_EMAIL = prevAdminEmail;
  }
});

test('multi-product promo generation, redemption limits, scope enforcement, ONEKEY coupon bridge, and revocation work cleanly', async () => {
  resetCouponRateLimiterForTests();
  const { app, db } = createTestHarness();
  await withServer(app, async (baseUrl) => {
    // Sign in standard user to create account + free capital/rivalri entitlements
    const profileResp = await fetch(`${baseUrl}/api/account/profile`, {
      headers: { Authorization: 'Bearer user-token' },
    });
    assert.equal(profileResp.status, 200);
    const profileBody = (await profileResp.json()) as {
      isAdmin: boolean;
      entitlements: Array<{ productId: string; status: string }>;
      devices: Array<{ deviceId: string }>;
    };
    assert.equal(profileBody.isAdmin, false);
    assert.equal(profileBody.devices.length, 1);
    assert.equal(profileBody.entitlements.find((e) => e.productId === 'capital')?.status, 'active');
    assert.equal(profileBody.entitlements.find((e) => e.productId === 'rivalri')?.status, 'active');
    assert.equal(profileBody.entitlements.find((e) => e.productId === 'onekey'), undefined);

    // Admin issues a single-use 'all' product promo code
    const createPromoResp = await fetch(`${baseUrl}/api/admin/ecosystem/promos`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer admin-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        count: 2,
        productScope: 'all',
        label: 'Launch Access',
        maxRedemptions: 1,
      }),
    });
    assert.equal(createPromoResp.status, 201);
    const created = (await createPromoResp.json()) as {
      promos: Array<{ id: string; code: string; productScope: string }>;
    };
    assert.equal(created.promos.length, 2);

    // User 1 redeems Promo 0 -> activates onekey too
    const redeem1 = await fetch(`${baseUrl}/api/entitlements/redeem`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer user-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ code: created.promos[0].code, targetProduct: 'onekey' }),
    });
    assert.equal(redeem1.status, 200);
    const r1Body = (await redeem1.json()) as {
      ok: boolean;
      entitlements: Array<{ productId: string; status: string }>;
    };
    assert.equal(r1Body.ok, true);
    assert.equal(r1Body.entitlements.find((e) => e.productId === 'onekey')?.status, 'active');

    // User 2 cannot reuse single-use Promo 0 -> 409 limit_reached
    const reuseAttempt = await fetch(`${baseUrl}/api/entitlements/redeem`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer second-user-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ code: created.promos[0].code }),
    });
    assert.equal(reuseAttempt.status, 409);

    // Admin revokes Promo 1 -> User 2 gets 410 revoked
    const revokeResp = await fetch(`${baseUrl}/api/admin/ecosystem/promos/${created.promos[1].id}/revoke`, {
      method: 'POST',
      headers: { Authorization: 'Bearer admin-token' },
    });
    assert.equal(revokeResp.status, 200);

    const revokedRedeem = await fetch(`${baseUrl}/api/entitlements/redeem`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer second-user-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ code: created.promos[1].code }),
    });
    assert.equal(revokedRedeem.status, 410);

    // ONEKEY os_coupons code also redeems cleanly via /api/entitlements/redeem for User 2
    const [osCoupon] = createOsCoupons(db, 1, null, 'admin-test');
    const osRedeemResp = await fetch(`${baseUrl}/api/entitlements/redeem`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer second-user-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ code: osCoupon.code, targetProduct: 'onekey' }),
    });
    assert.equal(osRedeemResp.status, 200);
    const osBody = (await osRedeemResp.json()) as {
      source: string;
      entitlements: Array<{ productId: string; status: string }>;
    };
    assert.equal(osBody.source, 'onekey_coupon');
    assert.equal(osBody.entitlements.find((e) => e.productId === 'onekey')?.status, 'active');
  });
});

test('download history records accurately and release catalog validates HTTPS URLs, SHA-256, and honest downloadStatus', async () => {
  const { app } = createTestHarness();
  await withServer(app, async (baseUrl) => {
    // Catalog before admin edits marks directory/landing links honestly as release_page_linked
    const catBefore = await fetch(`${baseUrl}/api/releases/catalog`);
    assert.equal(catBefore.status, 200);
    const beforeJson = (await catBefore.json()) as {
      catalog: Array<{ productId: string; downloadStatus: string }>;
    };
    assert.equal(beforeJson.catalog.find((r) => r.productId === 'capital')?.downloadStatus, 'release_page_linked');
    assert.equal(beforeJson.catalog.find((r) => r.productId === 'rivalri')?.downloadStatus, 'release_page_linked');
    assert.equal(beforeJson.catalog.find((r) => r.productId === 'onekey')?.downloadStatus, 'not_published');

    // Reject insecure http:// URL and invalid sha256
    const badUrlResp = await fetch(`${baseUrl}/api/admin/ecosystem/releases/capital`, {
      method: 'PUT',
      headers: {
        Authorization: 'Bearer admin-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ downloadUrl: 'http://insecure.example.com/app.exe' }),
    });
    assert.equal(badUrlResp.status, 400);

    const badShaResp = await fetch(`${baseUrl}/api/admin/ecosystem/releases/capital`, {
      method: 'PUT',
      headers: {
        Authorization: 'Bearer admin-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ sha256: 'not-a-sha256' }),
    });
    assert.equal(badShaResp.status, 400);

    // Valid direct HTTPS EXE + 64-char SHA-256 transitions downloadStatus -> verified_available
    const validHash = 'a'.repeat(64);
    const updateOk = await fetch(`${baseUrl}/api/admin/ecosystem/releases/capital`, {
      method: 'PUT',
      headers: {
        Authorization: 'Bearer admin-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        version: '2.0.1',
        buildNumber: '2026.12.13',
        downloadUrl: 'https://github.com/yathgamingh-lang/IRNIX-SHUT/releases/download/v2.0.1/IRNIX-CAPITAL-Setup-x64.exe',
        sha256: validHash,
      }),
    });
    assert.equal(updateOk.status, 200);
    const updatedJson = (await updateOk.json()) as {
      release: { version: string; downloadStatus: string; sha256: string };
    };
    assert.equal(updatedJson.release.version, '2.0.1');
    assert.equal(updatedJson.release.downloadStatus, 'verified_available');
    assert.equal(updatedJson.release.sha256, validHash);

    // Log a user download & read it back
    const logDl = await fetch(`${baseUrl}/api/account/downloads`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer user-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        productId: 'capital',
        version: '2.0.1',
        artifactName: 'IRNIX-CAPITAL-Setup-x64.exe',
        downloadUrl: 'https://github.com/yathgamingh-lang/IRNIX-SHUT/releases/download/v2.0.1/IRNIX-CAPITAL-Setup-x64.exe',
        platform: 'Windows x64',
      }),
    });
    assert.equal(logDl.status, 201);

    const historyResp = await fetch(`${baseUrl}/api/account/downloads`, {
      headers: { Authorization: 'Bearer user-token' },
    });
    assert.equal(historyResp.status, 200);
    const historyBody = (await historyResp.json()) as {
      downloads: Array<{ productId: string; artifactName: string; version: string }>;
    };
    assert.equal(historyBody.downloads.length, 1);
    assert.equal(historyBody.downloads[0].productId, 'capital');
    assert.equal(historyBody.downloads[0].artifactName, 'IRNIX-CAPITAL-Setup-x64.exe');

    // Direct helper check
    assert.equal(resolveReleaseDownloadStatus('onekey', '', ''), 'not_published');
    assert.equal(resolveReleaseDownloadStatus('capital', '', ''), 'admin_config_required');
  });
});

test('website App.tsx enforces auth-first screen and WebsitePortal restricts AdminDashboard to server-verified admin', () => {
  const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
  const portalSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/WebsitePortal.tsx'), 'utf8');
  const onekeySrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/OneKeyPortal.tsx'), 'utf8');
  const adminSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/website/AdminDashboard.tsx'), 'utf8');
  const lockGateSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/website/AdminLockGate.tsx'), 'utf8');

  assert.match(appSrc, /if\s*\(!firebaseUser\)/);
  assert.match(appSrc, /<AuthGateScreen/);
  assert.match(appSrc, /\/api\/account\/profile/);
  assert.match(portalSrc, /\{isAdmin && \(/);
  assert.match(portalSrc, /activePage === 'admin'/);
  assert.match(onekeySrc, /isAdmin = false/);
  assert.match(adminSrc, /AdminLockGate/);
  assert.match(lockGateSrc, /\/api\/admin\/ecosystem\/lock\/unlock/);
  assert.doesNotMatch(adminSrc, /NowCaptain/);
  assert.doesNotMatch(lockGateSrc, /NowCaptain/);
  assert.doesNotMatch(onekeySrc, /NowCaptain/);
});

test('admin section lock verifies credentials server-side, blocks bad attempts, rejects tampered tokens, and revokes on lock', async () => {
  const { resetAdminLockForTests } = await import('./adminLock.ts');
  resetAdminLockForTests();
  const { app } = createTestHarness();

  await withServer(app, async (baseUrl) => {
    const noAuthStatus = await fetch(`${baseUrl}/api/admin/ecosystem/lock/status`);
    assert.equal(noAuthStatus.status, 401);

    const userUnlock = await fetch(`${baseUrl}/api/admin/ecosystem/lock/unlock`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer user-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ username: 'NowCaptain', password: 'NowCaptain' }),
    });
    assert.equal(userUnlock.status, 403);

    const wrongCreds = await fetch(`${baseUrl}/api/admin/ecosystem/lock/unlock`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer admin-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ username: 'NowCaptain', password: 'wrong-password' }),
    });
    assert.equal(wrongCreds.status, 401);

    const okUnlock = await fetch(`${baseUrl}/api/admin/ecosystem/lock/unlock`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer admin-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ username: 'NowCaptain', password: 'NowCaptain' }),
    });
    assert.equal(okUnlock.status, 200);
    const unlockBody = (await okUnlock.json()) as {
      locked: boolean;
      lockToken: string;
      expiresAt: string;
    };
    assert.equal(unlockBody.locked, false);
    assert.ok(unlockBody.lockToken.startsWith('irnx_lk_'));

    const statusOk = await fetch(`${baseUrl}/api/admin/ecosystem/lock/status`, {
      headers: {
        Authorization: 'Bearer admin-token',
        'x-irnix-admin-lock-token': unlockBody.lockToken,
      },
    });
    assert.equal(statusOk.status, 200);
    const statusBody = (await statusOk.json()) as { locked: boolean };
    assert.equal(statusBody.locked, false);

    const tamperedOverview = await fetch(`${baseUrl}/api/admin/ecosystem/overview`, {
      headers: {
        Authorization: 'Bearer admin-token',
        'x-irnix-admin-lock-token': 'irnx_lk_tampered.sig',
      },
    });
    assert.equal(tamperedOverview.status, 423);

    const unlockedOverview = await fetch(`${baseUrl}/api/admin/ecosystem/overview`, {
      headers: {
        Authorization: 'Bearer admin-token',
        'x-irnix-admin-lock-token': unlockBody.lockToken,
      },
    });
    assert.equal(unlockedOverview.status, 200);

    const lockResp = await fetch(`${baseUrl}/api/admin/ecosystem/lock/lock`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer admin-token',
        'x-irnix-admin-lock-token': unlockBody.lockToken,
      },
    });
    assert.equal(lockResp.status, 200);

    const afterLockOverview = await fetch(`${baseUrl}/api/admin/ecosystem/overview`, {
      headers: {
        Authorization: 'Bearer admin-token',
        'x-irnix-admin-lock-token': unlockBody.lockToken,
      },
    });
    assert.equal(afterLockOverview.status, 423);
  });
});

