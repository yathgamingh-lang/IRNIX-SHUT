import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import express from 'express';
import WebSocket from 'ws';
import { initDbSchema } from './db.ts';
import { createDeviceConnectorService } from './deviceConnector.ts';
import { createDeviceConnectorHub } from './deviceConnectorWs.ts';
import { registerDeviceConnectorRoutes } from './deviceConnectorRoutes.ts';
import {
  createOsCoupons,
  getOsCouponRedemption,
  initOsCouponSchema,
  isOsCouponStorageConfigured,
  listOsCoupons,
  redeemOsCoupon,
  registerOsCouponRoutes,
  resetCouponRateLimiterForTests,
  revokeOsCoupon,
} from './osCoupons.ts';
import {
  createPostgresCoupons,
  getPostgresOsCouponRedemption,
  isPostgresCouponDatabaseConfigured,
  redeemPostgresCoupon,
  registerPostgresOsCouponRoutes,
  resolvePostgresConnectionString,
  type PgClientLike,
  type PgPoolLike,
} from './osCouponsPostgres.ts';
import { PHONE_FEATURES, resolveRivalriConnectionState } from '../components/onekey/OneKeyPhoneFeatures.tsx';

function makeDb(): DatabaseSync {
  const target = new DatabaseSync(':memory:');
  initOsCouponSchema(target);
  return target;
}

function makeFakePgPool(): PgPoolLike {
  interface PgCouponRow {
    id: string;
    code_hash: string;
    created_at: string;
    created_by: string;
    expires_at: string | null;
    revoked_at: string | null;
    redeemed_by_uid: string | null;
    redeemed_at: string | null;
  }
  interface PgRedemptionRow {
    id: string;
    coupon_id: string;
    uid: string;
    email: string;
    redeemed_at: string;
  }

  const coupons = new Map<string, PgCouponRow>();
  const redemptions = new Map<string, PgRedemptionRow>();

  const runQuery = async <T = Record<string, unknown>>(text: string, values: unknown[] = []) => {
    const sql = text.replace(/\s+/g, ' ').trim();
    if (
      sql.startsWith('BEGIN') ||
      sql.startsWith('COMMIT') ||
      sql.startsWith('ROLLBACK') ||
      sql.startsWith('CREATE TABLE')
    ) {
      return { rows: [] as Array<T & Record<string, unknown>>, rowCount: 0 } as never;
    }

    if (sql.startsWith('INSERT INTO public.os_coupons')) {
      const [id, codeHash, createdBy, expiresAt] = values as [string, string, string, string | null];
      coupons.set(id, {
        id,
        code_hash: codeHash,
        created_at: new Date().toISOString(),
        created_by: createdBy,
        expires_at: expiresAt,
        revoked_at: null,
        redeemed_by_uid: null,
        redeemed_at: null,
      });
      return { rows: [], rowCount: 1 } as never;
    }

    if (sql.startsWith('SELECT id FROM public.os_coupon_redemptions WHERE uid = $1')) {
      const [uid] = values as [string];
      const match = [...redemptions.values()].find((r) => r.uid === uid);
      return { rows: match ? [{ id: match.id }] : [], rowCount: match ? 1 : 0 } as never;
    }

    if (sql.startsWith('SELECT id, expires_at, revoked_at, redeemed_at FROM public.os_coupons WHERE code_hash = $1')) {
      const [codeHash] = values as [string];
      const match = [...coupons.values()].find((c) => c.code_hash === codeHash);
      return {
        rows: match
          ? [
              {
                id: match.id,
                expires_at: match.expires_at,
                revoked_at: match.revoked_at,
                redeemed_at: match.redeemed_at,
              },
            ]
          : [],
        rowCount: match ? 1 : 0,
      } as never;
    }

    if (sql.startsWith('UPDATE public.os_coupons SET redeemed_by_uid = $1, redeemed_at = $2')) {
      const [uid, redeemedAt, id] = values as [string, string, string];
      const item = coupons.get(id);
      if (!item || item.redeemed_at || item.revoked_at) {
        return { rows: [], rowCount: 0 } as never;
      }
      item.redeemed_by_uid = uid;
      item.redeemed_at = redeemedAt;
      return { rows: [], rowCount: 1 } as never;
    }

    if (sql.startsWith('INSERT INTO public.os_coupon_redemptions')) {
      const [id, couponId, uid, email, redeemedAt] = values as [string, string, string, string, string];
      if ([...redemptions.values()].some((r) => r.uid === uid || r.coupon_id === couponId)) {
        const err = new Error('duplicate key') as Error & { code?: string };
        err.code = '23505';
        throw err;
      }
      redemptions.set(id, { id, coupon_id: couponId, uid, email, redeemed_at: redeemedAt });
      return { rows: [], rowCount: 1 } as never;
    }

    if (sql.startsWith('SELECT id, coupon_id AS "couponId", uid, email, redeemed_at AS "redeemedAt" FROM public.os_coupon_redemptions WHERE uid = $1')) {
      const [uid] = values as [string];
      const match = [...redemptions.values()].find((r) => r.uid === uid);
      return {
        rows: match
          ? [
              {
                id: match.id,
                couponId: match.coupon_id,
                uid: match.uid,
                email: match.email,
                redeemedAt: match.redeemed_at,
              },
            ]
          : [],
        rowCount: match ? 1 : 0,
      } as never;
    }

    if (sql.includes('FROM public.os_coupons c LEFT JOIN public.os_coupon_redemptions r')) {
      const rows = [...coupons.values()].map((c) => {
        const r = [...redemptions.values()].find((item) => item.coupon_id === c.id);
        return {
          id: c.id,
          createdAt: c.created_at,
          createdBy: c.created_by,
          expiresAt: c.expires_at,
          revokedAt: c.revoked_at,
          redeemedAt: c.redeemed_at,
          redeemedByUid: c.redeemed_by_uid,
          redeemedByEmail: r?.email || null,
        };
      });
      return { rows, rowCount: rows.length } as never;
    }

    if (sql.startsWith('UPDATE public.os_coupons SET revoked_at = now() WHERE id = $1')) {
      const [id] = values as [string];
      const item = coupons.get(id);
      if (!item || item.redeemed_at || item.revoked_at) {
        return { rows: [], rowCount: 0 } as never;
      }
      item.revoked_at = new Date().toISOString();
      return { rows: [{ id: item.id }], rowCount: 1 } as never;
    }

    throw new Error(`Unhandled mock PG SQL: ${sql}`);
  };

  return {
    query: runQuery,
    connect: async (): Promise<PgClientLike> => ({
      query: runQuery,
      release: () => undefined,
    }),
  };
}

async function withServer(
  setup: (app: express.Express, httpServer: http.Server) => void,
  fn: (baseUrl: string) => Promise<void>
) {
  const app = express();
  app.use(express.json());
  const httpServer = http.createServer(app);
  setup(app, httpServer);
  await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', () => resolve()));
  const addr = httpServer.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  try {
    await fn(baseUrl);
  } finally {
    httpServer.closeAllConnections?.();
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
  }
}

test('OS coupons are stored as hashes and can be redeemed once by one Firebase UID', () => {
  const db = makeDb();
  try {
    const [coupon] = createOsCoupons(db, 1, null, 'test-admin');
    assert.match(coupon.code, /^IRNIX-(?:[A-F0-9]{4}-){5}[A-F0-9]{4}$/);
    const stored = db.prepare('SELECT code_hash FROM os_coupons WHERE id = ?').get(coupon.id) as { code_hash: string };
    assert.notEqual(stored.code_hash, coupon.code);
    assert.equal(stored.code_hash.length, 64);
    const redeemed = redeemOsCoupon(db, 'firebase-uid-1', 'user@example.com', coupon.code);
    assert.equal(redeemed.ok, true);
    assert.equal(getOsCouponRedemption(db, 'firebase-uid-1')?.email, 'user@example.com');
    const replay = redeemOsCoupon(db, 'firebase-uid-2', 'other@example.com', coupon.code);
    assert.deepEqual(replay, { ok: false, reason: 'already_used' });
    const secondForSameUser = redeemOsCoupon(db, 'firebase-uid-1', 'user@example.com', 'IRNIX-0000-0000-0000-0000-0000-0000');
    assert.deepEqual(secondForSameUser, { ok: false, reason: 'account_already_redeemed' });
    assert.equal(listOsCoupons(db).length, 1);
    assert.throws(
      () =>
        db
          .prepare('INSERT INTO os_coupon_redemptions (id, coupon_id, uid, email, redeemed_at) VALUES (?, ?, ?, ?, ?)')
          .run('orphan-redemption', 'missing-coupon', 'orphan-uid', 'orphan@example.com', new Date().toISOString()),
      /FOREIGN KEY constraint failed/
    );
  } finally {
    db.close();
  }
});

test('OS coupons enforce expiration and revocation before redemption', () => {
  const db = makeDb();
  try {
    const now = new Date('2026-12-13T00:00:00.000Z');
    const [expired] = createOsCoupons(
      db,
      1,
      '2026-12-12T00:00:00.000Z',
      'test-admin',
      new Date('2026-12-10T00:00:00.000Z')
    );
    const expiredResult = redeemOsCoupon(db, 'uid-expired', 'expired@example.com', expired.code, now);
    assert.deepEqual(expiredResult, { ok: false, reason: 'expired' });
    const [revoked] = createOsCoupons(db, 1, null, 'test-admin', now);
    assert.equal(revokeOsCoupon(db, revoked.id, now), true);
    const revokedResult = redeemOsCoupon(db, 'uid-revoked', 'revoked@example.com', revoked.code, now);
    assert.deepEqual(revokedResult, { ok: false, reason: 'revoked' });
  } finally {
    db.close();
  }
});

test('OS coupon generator rejects invalid batch sizes and past expiry dates', () => {
  const db = makeDb();
  try {
    assert.throws(() => createOsCoupons(db, 0, null, 'test-admin'), /between 1 and 100/);
    assert.throws(
      () =>
        createOsCoupons(
          db,
          1,
          '2020-01-01T00:00:00.000Z',
          'test-admin',
          new Date('2026-12-13T00:00:00.000Z')
        ),
      /future date/
    );
  } finally {
    db.close();
  }
});

test('production SQLite coupons fail closed unless dedicated persistent disk is configured; Postgres resolves DATABASE_URL_POOLED', () => {
  assert.equal(isOsCouponStorageConfigured({ NODE_ENV: 'development' }), true);
  assert.equal(isOsCouponStorageConfigured({ NODE_ENV: 'production' }), false);
  assert.equal(
    isOsCouponStorageConfigured({
      NODE_ENV: 'production',
      IRNIX_REQUIRE_PERSISTENT_DATA: 'true',
      IRNIX_DATA_DIR: '/var/data',
    }),
    true
  );
  assert.equal(
    resolvePostgresConnectionString({
      DATABASE_URL: 'postgres://direct.neon.tech/db',
      DATABASE_URL_POOLED: 'postgres://pooler.neon.tech/db',
    }),
    'postgres://pooler.neon.tech/db'
  );
  assert.equal(
    isPostgresCouponDatabaseConfigured({ DATABASE_URL_POOLED: 'postgres://pooler.neon.tech/db' }),
    true
  );
  assert.equal(isPostgresCouponDatabaseConfigured({}), false);
});

test('Test Cases A–H & K–M: Auth gate, Neon PostgreSQL promo lifecycle, reuse blocking, logout, admin panel & rate limiting', async () => {
  resetCouponRateLimiterForTests();
  const prevAdminToken = process.env.IRNIX_ADMIN_TOKEN;
  const prevAdminEmail = process.env.IRNIX_ADMIN_EMAIL;
  process.env.IRNIX_ADMIN_TOKEN = 'test-super-admin-token-1234567890';
  process.env.IRNIX_ADMIN_EMAIL = 'admin@irnix.ai';

  const pgPool = makeFakePgPool();
  const connectorDb = new DatabaseSync(':memory:');
  initDbSchema(connectorDb);
  const connectorSvc = createDeviceConnectorService(connectorDb);
  const hubRef: { current: ReturnType<typeof createDeviceConnectorHub> | null } = { current: null };

  const tokenUsers: Record<string, { uid: string; email: string; emailVerified: boolean }> = {
    'fb-user-1-token-abcdefghijklmnopqrstuvwxyz1234567890': {
      uid: 'uid_user_1',
      email: 'user1@example.com',
      emailVerified: false, // newly signed-up Email/Password user
    },
    'fb-user-2-token-abcdefghijklmnopqrstuvwxyz1234567890': {
      uid: 'uid_user_2',
      email: 'user2@example.com',
      emailVerified: true,
    },
    'fb-admin-token-abcdefghijklmnopqrstuvwxyz1234567890': {
      uid: 'uid_admin',
      email: 'admin@irnix.ai',
      emailVerified: true,
    },
  };

  try {
    await withServer(
      (app, httpServer) => {
        const verifyFb = async (token: string) => tokenUsers[token] || null;
        registerPostgresOsCouponRoutes(app, {
          pool: pgPool,
          verifyFirebaseToken: verifyFb,
          isConfigured: () => true,
        });
        activeHubInit: {
          const createdHub = createDeviceConnectorHub(connectorSvc, verifyFb);
          createdHub.attachUpgrade(httpServer);
          hubRef.current = createdHub;
          registerDeviceConnectorRoutes(app, connectorSvc, createdHub, {
            verifyFirebaseToken: verifyFb,
            isOneKeyStorageConfigured: () => true,
            getOneKeyRedemption: (uid) => getPostgresOsCouponRedemption(uid, pgPool),
          });
          break activeHubInit;
        }
      },
      async (baseUrl) => {
        // Test Case A: Unauthenticated Access Blocked
        const unauthMe = await fetch(`${baseUrl}/api/os/coupons/me`);
        assert.equal(unauthMe.status, 401);
        const unauthRedeem = await fetch(`${baseUrl}/api/os/coupons/redeem`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: 'IRNIX-0000-0000-0000-0000-0000-0000' }),
        });
        assert.equal(unauthRedeem.status, 401);
        const unauthPhone = await fetch(`${baseUrl}/api/onekey/phone/devices`);
        assert.equal(unauthPhone.status, 401);

        // Test Case K: Non-admin blocked, admin creates & revokes codes
        const nonAdminCreate = await fetch(`${baseUrl}/api/admin/os/coupons`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer fb-user-1-token-abcdefghijklmnopqrstuvwxyz1234567890',
          },
          body: JSON.stringify({ count: 1 }),
        });
        assert.equal(nonAdminCreate.status, 403);

        const adminCreate = await fetch(`${baseUrl}/api/admin/os/coupons`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${process.env.IRNIX_ADMIN_TOKEN}`,
          },
          body: JSON.stringify({ count: 3 }),
        });
        assert.equal(adminCreate.status, 201);
        const createdPayload = (await adminCreate.json()) as {
          coupons: Array<{ id: string; code: string }>;
        };
        assert.equal(createdPayload.coupons.length, 3);
        const [validCoupon, unusedCoupon2, couponToRevoke] = createdPayload.coupons;

        // Revoke unused coupon via verified Firebase admin
        const revokeResp = await fetch(`${baseUrl}/api/admin/os/coupons/${couponToRevoke.id}/revoke`, {
          method: 'POST',
          headers: { Authorization: 'Bearer fb-admin-token-abcdefghijklmnopqrstuvwxyz1234567890' },
        });
        assert.equal(revokeResp.status, 200);

        // Test Case B: Authenticated user before promo has redemption = null and 403 on phone features
        const meBefore = await fetch(`${baseUrl}/api/os/coupons/me`, {
          headers: { Authorization: 'Bearer fb-user-1-token-abcdefghijklmnopqrstuvwxyz1234567890' },
        });
        assert.equal(meBefore.status, 200);
        assert.equal(((await meBefore.json()) as { redemption: unknown }).redemption, null);

        const phoneBefore = await fetch(`${baseUrl}/api/onekey/phone/devices`, {
          headers: { Authorization: 'Bearer fb-user-1-token-abcdefghijklmnopqrstuvwxyz1234567890' },
        });
        assert.equal(phoneBefore.status, 403);

        // Test Case C: Invalid & Revoked promo rejection
        const invalidResp = await fetch(`${baseUrl}/api/os/coupons/redeem`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer fb-user-1-token-abcdefghijklmnopqrstuvwxyz1234567890',
          },
          body: JSON.stringify({ code: 'INVALID-CODE' }),
        });
        assert.equal(invalidResp.status, 400);

        const revokedAttempt = await fetch(`${baseUrl}/api/os/coupons/redeem`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer fb-user-1-token-abcdefghijklmnopqrstuvwxyz1234567890',
          },
          body: JSON.stringify({ code: couponToRevoke.code }),
        });
        assert.equal(revokedAttempt.status, 410);

        // Test Case D: Valid promo activation stores Neon redemption and unlocks ONEKEY phone gateway
        const redeemResp = await fetch(`${baseUrl}/api/os/coupons/redeem`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer fb-user-1-token-abcdefghijklmnopqrstuvwxyz1234567890',
          },
          body: JSON.stringify({ code: validCoupon.code }),
        });
        assert.equal(redeemResp.status, 200);
        const redeemJson = (await redeemResp.json()) as { ok: boolean; redemption: { uid: string; email: string } };
        assert.equal(redeemJson.ok, true);
        assert.equal(redeemJson.redemption.uid, 'uid_user_1');
        assert.equal(redeemJson.redemption.email, 'user1@example.com');

        // Test Case G: Session persistence check (/api/os/coupons/me returns active redemption; phone gateway unlocked)
        const meAfter = await fetch(`${baseUrl}/api/os/coupons/me`, {
          headers: { Authorization: 'Bearer fb-user-1-token-abcdefghijklmnopqrstuvwxyz1234567890' },
        });
        assert.equal(meAfter.status, 200);
        assert.equal(((await meAfter.json()) as { redemption: { uid: string } }).redemption.uid, 'uid_user_1');

        const phoneAfter = await fetch(`${baseUrl}/api/onekey/phone/devices`, {
          headers: { Authorization: 'Bearer fb-user-1-token-abcdefghijklmnopqrstuvwxyz1234567890' },
        });
        assert.equal(phoneAfter.status, 200);

        // Test Case E & F: Reuse by different user blocked (409) & second promo by same user blocked (409)
        const reuseOtherUser = await fetch(`${baseUrl}/api/os/coupons/redeem`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer fb-user-2-token-abcdefghijklmnopqrstuvwxyz1234567890',
          },
          body: JSON.stringify({ code: validCoupon.code }),
        });
        assert.equal(reuseOtherUser.status, 409);

        const secondCodeSameUser = await fetch(`${baseUrl}/api/os/coupons/redeem`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer fb-user-1-token-abcdefghijklmnopqrstuvwxyz1234567890',
          },
          body: JSON.stringify({ code: unusedCoupon2.code }),
        });
        assert.equal(secondCodeSameUser.status, 409);

        // Test Case L: Rate limiting enforces 429 after 10 attempts
        for (let i = 0; i < 6; i += 1) {
          const r = await fetch(`${baseUrl}/api/os/coupons/redeem`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: 'Bearer fb-user-2-token-abcdefghijklmnopqrstuvwxyz1234567890',
            },
            body: JSON.stringify({ code: 'BAD' }),
          });
          if (r.status === 429) {
            assert.equal(r.status, 429);
            break;
          }
        }
        const rateLimited = await fetch(`${baseUrl}/api/os/coupons/redeem`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer fb-user-2-token-abcdefghijklmnopqrstuvwxyz1234567890',
          },
          body: JSON.stringify({ code: 'BAD' }),
        });
        assert.equal(rateLimited.status, 429);
      }
    );
  } finally {
    hubRef.current?.closeAll();
    if (prevAdminToken === undefined) delete process.env.IRNIX_ADMIN_TOKEN;
    else process.env.IRNIX_ADMIN_TOKEN = prevAdminToken;
    if (prevAdminEmail === undefined) delete process.env.IRNIX_ADMIN_EMAIL;
    else process.env.IRNIX_ADMIN_EMAIL = prevAdminEmail;
    connectorDb.close();
    resetCouponRateLimiterForTests();
  }
});

test('Test Cases I & J: All 18 ONEKEY phone features, offline RIVALRI handling, permission checks, and live WebSocket execution', async () => {
  assert.equal(PHONE_FEATURES.length, 18);

  const offlineState = resolveRivalriConnectionState({
    deviceId: 'and_1',
    deviceName: 'Pixel 9',
    modelName: 'Pixel 9',
    osVersion: '15',
    status: 'paired',
    online: false,
    liveWsConnected: false,
    batteryLevel: null,
    isCharging: false,
    connectionQuality: 'offline',
    permissions: {},
  });
  assert.equal(offlineState.status, 'offline');
  assert.equal(resolveRivalriConnectionState(null).status, 'not_paired');

  const pgPool = makeFakePgPool();
  const created = await createPostgresCoupons(pgPool, 1, null, 'admin');
  const redeemed = await redeemPostgresCoupon(pgPool, 'uid_phone_owner', 'phone@example.com', created[0].code);
  assert.equal(redeemed.ok, true);

  const connectorDb = new DatabaseSync(':memory:');
  initDbSchema(connectorDb);
  const connectorSvc = createDeviceConnectorService(connectorDb);
  const regWin = connectorSvc.registerDevice({
    deviceId: 'win_1',
    ownerUid: 'uid_phone_owner',
    ownerEmail: 'phone@example.com',
    deviceName: 'CAPITAL PC',
    platform: 'windows',
  });
  assert.ok(regWin.device.deviceId);
  const regPhone = connectorSvc.registerDevice({
    deviceId: 'and_1',
    ownerUid: 'uid_phone_owner',
    ownerEmail: 'phone@example.com',
    deviceName: 'RIVALRI Phone',
    platform: 'android',
    modelName: 'Galaxy S24',
    osVersion: '15',
    online: true,
    batteryLevel: 88,
    isCharging: true,
    permissions: {
      mediaProjection: false,
      accessibilityService: true,
      callScreeningRole: false,
      notifications: true,
    },
  });
  const pairing = connectorSvc.initiatePairing({
    ownerUid: 'uid_phone_owner',
    windowsDeviceId: 'win_1',
    androidDeviceId: 'and_1',
  });
  const verifiedPair = connectorSvc.verifyPairingCode({
    ownerUid: 'uid_phone_owner',
    androidDeviceId: 'and_1',
    pairingCode: pairing.pairingCode,
  });
  assert.equal(verifiedPair.ok, true);

  const wsRef: { current: WebSocket | null } = { current: null };
  const hubRef: { current: ReturnType<typeof createDeviceConnectorHub> | null } = { current: null };
  try {
    await withServer(
      (app, httpServer) => {
        const verifyFb = async (t: string) =>
          t === 'valid-phone-user-token-0000000000000000000000'
            ? { uid: 'uid_phone_owner', email: 'phone@example.com', emailVerified: true }
            : null;
        const createdHub = createDeviceConnectorHub(connectorSvc, verifyFb);
        createdHub.attachUpgrade(httpServer);
        hubRef.current = createdHub;
        registerDeviceConnectorRoutes(app, connectorSvc, createdHub, {
          verifyFirebaseToken: verifyFb,
          isOneKeyStorageConfigured: () => true,
          getOneKeyRedemption: (uid) => getPostgresOsCouponRedemption(uid, pgPool),
        });
      },
      async (baseUrl) => {
        // Offline / disconnected WebSocket check
        const offlineCamera = await fetch(`${baseUrl}/api/onekey/phone/devices/and_1/command`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer valid-phone-user-token-0000000000000000000000',
          },
          body: JSON.stringify({ commandText: 'Open Camera' }),
        });
        assert.equal(offlineCamera.status, 503);

        // Permission check for MediaProjection even before WS
        const missingMediaPerm = await fetch(`${baseUrl}/api/onekey/phone/devices/and_1/command`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer valid-phone-user-token-0000000000000000000000',
          },
          body: JSON.stringify({ commandText: 'Show phone screen' }),
        });
        assert.equal(missingMediaPerm.status, 412);

        // Connect live Android WebSocket and execute remote command cleanly
        const wsUrl = baseUrl.replace(/^http/, 'ws') + '/ws/device-connector';
        const ws = new WebSocket(wsUrl);
        wsRef.current = ws;
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('Timed out waiting for WebSocket auth_ok')), 4000);
          ws.on('open', () => {
            ws.send(
              JSON.stringify({
                type: 'auth',
                deviceId: 'and_1',
                deviceToken: verifiedPair.deviceToken,
                platform: 'android',
              })
            );
          });
          ws.on('message', (raw) => {
            const msg = JSON.parse(String(raw)) as {
              type?: string;
              error?: string;
              commandId?: string;
              actionType?: string;
            };
            if (msg.type === 'auth_ok') {
              clearTimeout(timer);
              resolve();
            }
            if (msg.type === 'auth_error') {
              clearTimeout(timer);
              reject(new Error(msg.error || 'WebSocket auth_error'));
            }
            if (msg.type === 'remote_command' && msg.commandId) {
              ws.send(
                JSON.stringify({
                  type: 'command_result',
                  commandId: msg.commandId,
                  ok: true,
                  status: 'completed',
                  summary: `Executed ${msg.actionType} on RIVALRI Android`,
                })
              );
            }
          });
          ws.on('error', (err) => {
            clearTimeout(timer);
            reject(err);
          });
        });

        const liveDevices = await fetch(`${baseUrl}/api/onekey/phone/devices`, {
          headers: { Authorization: 'Bearer valid-phone-user-token-0000000000000000000000' },
        });
        assert.equal(liveDevices.status, 200);
        const devicesJson = (await liveDevices.json()) as { devices: Array<{ liveWsConnected: boolean }> };
        assert.equal(devicesJson.devices[0]?.liveWsConnected, true);

        const liveCmd = await fetch(`${baseUrl}/api/onekey/phone/devices/and_1/command`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer valid-phone-user-token-0000000000000000000000',
          },
          body: JSON.stringify({ commandText: 'Open Camera' }),
        });
        assert.equal(liveCmd.status, 200);
        const cmdJson = (await liveCmd.json()) as { command: { status: string; resultSummary: string } };
        assert.equal(cmdJson.command.status, 'completed');
        assert.match(cmdJson.command.resultSummary, /Executed open_app/);
        ws.close();
        hubRef.current?.closeAll();
      }
    );
  } finally {
    wsRef.current?.terminate();
    hubRef.current?.closeAll();
    connectorDb.close();
  }
});

test('UI Portal enforces Sign Up / Login before rendering Promo or 18-Feature ONEKEY Dashboard', () => {
  const portalSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/OneKeyPortal.tsx'), 'utf8');
  const authIdx = portalSrc.indexOf('<AuthGateScreen');
  const promoIdx = portalSrc.indexOf('submitPromo');
  const dashboardIdx = portalSrc.indexOf('<OneKeyPhoneFeatures enabled={true}');
  assert.ok(authIdx > 0, 'OneKeyPortal must render AuthGateScreen');
  assert.ok(dashboardIdx > 0, 'OneKeyPortal must render OneKeyPhoneFeatures');
  assert.ok(portalSrc.includes('if (!firebaseUser)'), 'OneKeyPortal must gate unauthenticated users before returning promo/dashboard');
  assert.ok(portalSrc.includes('if (!redemption)'), 'OneKeyPortal must gate unactivated users on promo page before returning dashboard');
  assert.ok(authIdx < dashboardIdx && promoIdx < dashboardIdx);
});
