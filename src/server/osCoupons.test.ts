import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import {
  createOsCoupons,
  getOsCouponRedemption,
  initOsCouponSchema,
  isOsCouponStorageConfigured,
  listOsCoupons,
  redeemOsCoupon,
  revokeOsCoupon,
} from './osCoupons.ts';

function makeDb(): DatabaseSync {
  const target = new DatabaseSync(':memory:');
  initOsCouponSchema(target);
  return target;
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
      () => db.prepare(
        'INSERT INTO os_coupon_redemptions (id, coupon_id, uid, email, redeemed_at) VALUES (?, ?, ?, ?, ?)'
      ).run('orphan-redemption', 'missing-coupon', 'orphan-uid', 'orphan@example.com', new Date().toISOString()),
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
    const [expired] = createOsCoupons(db, 1, '2026-12-12T00:00:00.000Z', 'test-admin', new Date('2026-12-10T00:00:00.000Z'));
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
      () => createOsCoupons(db, 1, '2020-01-01T00:00:00.000Z', 'test-admin', new Date('2026-12-13T00:00:00.000Z')),
      /future date/
    );
  } finally {
    db.close();
  }
});

test('production OS coupons fail closed unless the dedicated persistent disk is configured', () => {
  assert.equal(isOsCouponStorageConfigured({ NODE_ENV: 'development' }), true);
  assert.equal(isOsCouponStorageConfigured({ NODE_ENV: 'production' }), false);
  assert.equal(isOsCouponStorageConfigured({
    NODE_ENV: 'production',
    IRNIX_REQUIRE_PERSISTENT_DATA: 'true',
    IRNIX_DATA_DIR: '/var/data',
  }), true);
  assert.equal(isOsCouponStorageConfigured({
    NODE_ENV: 'production',
    IRNIX_REQUIRE_PERSISTENT_DATA: 'true',
    IRNIX_DATA_DIR: '/tmp/data',
  }), false);
});
