import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { Express, Request, Response } from 'express';
import { verifyFirebaseIdToken, type VerifiedFirebaseUser } from './firebaseAuth.ts';

export type CouponFailure =
  | 'invalid'
  | 'expired'
  | 'revoked'
  | 'already_used'
  | 'account_already_redeemed';

export interface CouponRedemption {
  id: string;
  couponId: string;
  uid: string;
  email: string;
  redeemedAt: string;
}

export interface OsCouponRecord {
  id: string;
  createdAt: string;
  createdBy: string;
  expiresAt: string | null;
  revokedAt: string | null;
  redeemedAt: string | null;
  redeemedByUid: string | null;
  redeemedByEmail: string | null;
}

export interface OsCouponRouteDeps {
  verifyFirebaseToken?: (token: string) => Promise<VerifiedFirebaseUser | null>;
  isStorageConfigured?: () => boolean;
}

export function initOsCouponSchema(targetDb: DatabaseSync): void {
  targetDb.exec('PRAGMA foreign_keys = ON');
  targetDb.exec(`
    CREATE TABLE IF NOT EXISTS os_coupons (
      id TEXT PRIMARY KEY,
      code_hash TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL,
      created_by TEXT NOT NULL,
      expires_at TEXT,
      revoked_at TEXT,
      redeemed_by_uid TEXT UNIQUE,
      redeemed_at TEXT
    );
    CREATE TABLE IF NOT EXISTS os_coupon_redemptions (
      id TEXT PRIMARY KEY,
      coupon_id TEXT NOT NULL UNIQUE REFERENCES os_coupons(id),
      uid TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL,
      redeemed_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_os_coupon_redemptions_email
      ON os_coupon_redemptions(email);
  `);
}

export function hashCouponCode(code: string): string {
  return crypto.createHash('sha256').update(code.trim().toUpperCase(), 'utf8').digest('hex');
}

export function makeCouponCode(): string {
  const raw = crypto.randomBytes(12).toString('hex').toUpperCase();
  const groups = raw.match(/.{1,4}/g) || [];
  return `IRNIX-${groups.join('-')}`;
}

export function normalizeCouponCode(code: string): string {
  return code.trim().toUpperCase();
}

export function isValidCouponCodeFormat(code: string): boolean {
  return /^IRNIX-(?:[A-F0-9]{4}-){5}[A-F0-9]{4}$/.test(normalizeCouponCode(code));
}

export function createOsCoupons(
  targetDb: DatabaseSync,
  count: number,
  expiresAt: string | null,
  createdBy: string,
  now = new Date()
): Array<{ id: string; code: string; expiresAt: string | null }> {
  if (!Number.isInteger(count) || count < 1 || count > 100) {
    throw new Error('Coupon count must be an integer between 1 and 100.');
  }
  if (expiresAt) {
    const expiry = Date.parse(expiresAt);
    if (!Number.isFinite(expiry) || expiry <= now.getTime()) {
      throw new Error('Coupon expiry must be a valid future date.');
    }
  }
  initOsCouponSchema(targetDb);
  const createdAt = now.toISOString();
  const result: Array<{ id: string; code: string; expiresAt: string | null }> = [];
  targetDb.exec('BEGIN IMMEDIATE');
  try {
    for (let i = 0; i < count; i += 1) {
      const id = crypto.randomUUID();
      const code = makeCouponCode();
      targetDb
        .prepare('INSERT INTO os_coupons (id, code_hash, created_at, created_by, expires_at) VALUES (?, ?, ?, ?, ?)')
        .run(id, hashCouponCode(code), createdAt, createdBy, expiresAt);
      result.push({ id, code, expiresAt });
    }
    targetDb.exec('COMMIT');
    return result;
  } catch (error) {
    targetDb.exec('ROLLBACK');
    throw error;
  }
}

export function redeemOsCoupon(
  targetDb: DatabaseSync,
  uid: string,
  email: string,
  code: string,
  now = new Date()
): { ok: true; redemption: CouponRedemption } | { ok: false; reason: CouponFailure } {
  initOsCouponSchema(targetDb);
  const normalized = normalizeCouponCode(code);
  if (!isValidCouponCodeFormat(normalized)) {
    return { ok: false, reason: 'invalid' };
  }
  targetDb.exec('BEGIN IMMEDIATE');
  try {
    const existing = targetDb.prepare('SELECT id FROM os_coupon_redemptions WHERE uid = ?').get(uid) as
      | { id: string }
      | undefined;
    if (existing) {
      targetDb.exec('ROLLBACK');
      return { ok: false, reason: 'account_already_redeemed' };
    }
    const coupon = targetDb
      .prepare('SELECT id, expires_at, revoked_at, redeemed_at FROM os_coupons WHERE code_hash = ?')
      .get(hashCouponCode(normalized)) as
      | {
          id: string;
          expires_at: string | null;
          revoked_at: string | null;
          redeemed_at: string | null;
        }
      | undefined;
    if (!coupon) {
      targetDb.exec('ROLLBACK');
      return { ok: false, reason: 'invalid' };
    }
    if (coupon.revoked_at) {
      targetDb.exec('ROLLBACK');
      return { ok: false, reason: 'revoked' };
    }
    if (coupon.expires_at && Date.parse(coupon.expires_at) <= now.getTime()) {
      targetDb.exec('ROLLBACK');
      return { ok: false, reason: 'expired' };
    }
    if (coupon.redeemed_at) {
      targetDb.exec('ROLLBACK');
      return { ok: false, reason: 'already_used' };
    }
    const redeemedAt = now.toISOString();
    const update = targetDb
      .prepare(
        'UPDATE os_coupons SET redeemed_by_uid = ?, redeemed_at = ? WHERE id = ? AND redeemed_at IS NULL AND revoked_at IS NULL'
      )
      .run(uid, redeemedAt, coupon.id);
    if (Number(update.changes) !== 1) {
      targetDb.exec('ROLLBACK');
      return { ok: false, reason: 'already_used' };
    }
    const id = crypto.randomUUID();
    targetDb
      .prepare('INSERT INTO os_coupon_redemptions (id, coupon_id, uid, email, redeemed_at) VALUES (?, ?, ?, ?, ?)')
      .run(id, coupon.id, uid, email, redeemedAt);
    targetDb.exec('COMMIT');
    return {
      ok: true,
      redemption: { id, couponId: coupon.id, uid, email, redeemedAt },
    };
  } catch (error) {
    targetDb.exec('ROLLBACK');
    throw error;
  }
}

export function getOsCouponRedemption(targetDb: DatabaseSync, uid: string): CouponRedemption | null {
  initOsCouponSchema(targetDb);
  const row = targetDb
    .prepare('SELECT id, coupon_id, uid, email, redeemed_at FROM os_coupon_redemptions WHERE uid = ?')
    .get(uid) as
    | {
        id: string;
        coupon_id: string;
        uid: string;
        email: string;
        redeemed_at: string;
      }
    | undefined;
  return row
    ? { id: row.id, couponId: row.coupon_id, uid: row.uid, email: row.email, redeemedAt: row.redeemed_at }
    : null;
}

export function listOsCoupons(targetDb: DatabaseSync): OsCouponRecord[] {
  initOsCouponSchema(targetDb);
  return targetDb
    .prepare(
      `
    SELECT c.id, c.created_at AS createdAt, c.created_by AS createdBy,
      c.expires_at AS expiresAt, c.revoked_at AS revokedAt,
      c.redeemed_at AS redeemedAt, c.redeemed_by_uid AS redeemedByUid,
      r.email AS redeemedByEmail
    FROM os_coupons c
    LEFT JOIN os_coupon_redemptions r ON r.coupon_id = c.id
    ORDER BY c.created_at DESC
  `
    )
    .all() as unknown as OsCouponRecord[];
}

export function verifyOsCoupon(
  targetDb: DatabaseSync,
  uid: string,
  code: string,
  now = new Date()
): { ok: true; couponId: string; expiresAt: string | null } | { ok: false; reason: CouponFailure } {
  initOsCouponSchema(targetDb);
  const normalized = normalizeCouponCode(code);
  if (!isValidCouponCodeFormat(normalized)) {
    return { ok: false, reason: 'invalid' };
  }
  const existing = targetDb.prepare('SELECT id FROM os_coupon_redemptions WHERE uid = ?').get(uid) as
    | { id: string }
    | undefined;
  if (existing) {
    return { ok: false, reason: 'account_already_redeemed' };
  }
  const coupon = targetDb
    .prepare('SELECT id, expires_at, revoked_at, redeemed_at FROM os_coupons WHERE code_hash = ?')
    .get(hashCouponCode(normalized)) as
    | { id: string; expires_at: string | null; revoked_at: string | null; redeemed_at: string | null }
    | undefined;
  if (!coupon) return { ok: false, reason: 'invalid' };
  if (coupon.revoked_at) return { ok: false, reason: 'revoked' };
  if (coupon.expires_at && Date.parse(coupon.expires_at) <= now.getTime()) return { ok: false, reason: 'expired' };
  if (coupon.redeemed_at) return { ok: false, reason: 'already_used' };
  return { ok: true, couponId: coupon.id, expiresAt: coupon.expires_at };
}

export function revokeOsCoupon(targetDb: DatabaseSync, couponId: string, now = new Date()): boolean {
  initOsCouponSchema(targetDb);
  const result = targetDb
    .prepare('UPDATE os_coupons SET revoked_at = ? WHERE id = ? AND redeemed_at IS NULL AND revoked_at IS NULL')
    .run(now.toISOString(), couponId);
  return Number(result.changes) === 1;
}

export function enableOsCoupon(targetDb: DatabaseSync, couponId: string): boolean {
  initOsCouponSchema(targetDb);
  const result = targetDb
    .prepare('UPDATE os_coupons SET revoked_at = NULL WHERE id = ? AND redeemed_at IS NULL AND revoked_at IS NOT NULL')
    .run(couponId);
  return Number(result.changes) === 1;
}

const redeemAttempts = new Map<string, { count: number; resetAt: number }>();

export function allowRedeemAttempt(req: Request, now = Date.now(), maxAttempts = 10): boolean {
  const key = req.ip || req.socket?.remoteAddress || 'unknown';
  const current = redeemAttempts.get(key);
  if (!current || current.resetAt <= now) {
    if (redeemAttempts.size >= 10_000) {
      for (const [entryKey, entry] of redeemAttempts) {
        if (entry.resetAt <= now) redeemAttempts.delete(entryKey);
      }
      if (redeemAttempts.size >= 10_000) {
        const oldestKey = redeemAttempts.keys().next().value;
        if (oldestKey) redeemAttempts.delete(oldestKey);
      }
    }
    redeemAttempts.set(key, { count: 1, resetAt: now + 15 * 60_000 });
    return true;
  }
  current.count += 1;
  return current.count <= maxAttempts;
}

export function resetCouponRateLimiterForTests(): void {
  redeemAttempts.clear();
}

export function sendNoStore(res: Response): void {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Pragma', 'no-cache');
}

export function isOsCouponStorageConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  // Local development and tests may use an in-memory/local database. Production must
  // explicitly opt in to the dedicated persistent mount when SQLite is used instead of Neon.
  return (
    env.NODE_ENV !== 'production' ||
    (env.IRNIX_REQUIRE_PERSISTENT_DATA === 'true' && env.IRNIX_DATA_DIR === '/var/data')
  );
}

export function extractBearerToken(req: Request): string {
  const header = String(req.headers.authorization || '');
  return header.startsWith('Bearer ') ? header.slice(7).trim() : '';
}

export function timingSafeTokenEquals(aRaw: string, bRaw: string): boolean {
  const a = Buffer.from(aRaw, 'utf8');
  const b = Buffer.from(bRaw, 'utf8');
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function registerOsCouponRoutes(
  app: Express,
  targetDb: DatabaseSync,
  deps: OsCouponRouteDeps = {}
): void {
  initOsCouponSchema(targetDb);
  const verifyToken = deps.verifyFirebaseToken || ((t: string) => verifyFirebaseIdToken(t));
  const checkStorage = deps.isStorageConfigured || (() => isOsCouponStorageConfigured());

  async function resolveFirebaseCouponUser(req: Request): Promise<VerifiedFirebaseUser | null> {
    const token = extractBearerToken(req);
    if (!token) return null;
    const user = await verifyToken(token);
    if (!user?.uid || !user.email) return null;
    return user;
  }

  async function isAdmin(req: Request): Promise<boolean> {
    const token = extractBearerToken(req);
    const adminToken = (process.env.IRNIX_ADMIN_TOKEN || '').trim();
    if (adminToken && timingSafeTokenEquals(token, adminToken)) {
      return true;
    }
    const user = await resolveFirebaseCouponUser(req);
    const allowed = (process.env.IRNIX_ADMIN_EMAIL || '').trim().toLowerCase();
    return Boolean(allowed && user?.emailVerified && user.email?.toLowerCase() === allowed);
  }

  const requirePersistentCouponStorage = (_req: Request, res: Response, next: (error?: unknown) => void) => {
    if (!checkStorage()) {
      sendNoStore(res);
      res.status(503).json({
        error: 'OS coupon activation is temporarily unavailable until persistent production storage is configured.',
      });
      return;
    }
    next();
  };

  app.use('/api/os/coupons', requirePersistentCouponStorage);
  app.use('/api/admin/os/coupons', requirePersistentCouponStorage);

  app.post('/api/os/coupons/redeem', async (req, res) => {
    sendNoStore(res);
    if (!allowRedeemAttempt(req)) {
      res.status(429).json({ error: 'Too many coupon attempts. Try again later.' });
      return;
    }
    const user = await resolveFirebaseCouponUser(req);
    if (!user || !user.email) {
      res.status(401).json({ error: 'Sign in with an authenticated IRNIX Firebase account first.' });
      return;
    }
    const code = typeof req.body?.code === 'string' ? req.body.code : '';
    if (!code.trim() || code.length > 40) {
      res.status(400).json({ ok: false, reason: 'invalid', error: 'Enter a valid ONEKEY promo code.' });
      return;
    }
    try {
      const result = redeemOsCoupon(targetDb, user.uid, user.email, code);
      sendNoStore(res);
      if (result.ok) {
        res.json({ ok: true, redemption: result.redemption });
      } else {
        const status =
          result.reason === 'account_already_redeemed' || result.reason === 'already_used'
            ? 409
            : result.reason === 'expired' || result.reason === 'revoked'
              ? 410
              : 400;
        const message =
          result.reason === 'account_already_redeemed'
            ? 'This IRNIX account has already redeemed a promo code.'
            : result.reason === 'already_used'
              ? 'This promo code has already been used.'
              : result.reason === 'expired'
                ? 'This promo code has expired.'
                : result.reason === 'revoked'
                  ? 'This promo code has been revoked.'
                  : 'Invalid promo code. Check the characters and try again.';
        res.status(status).json({ ok: false, reason: result.reason, error: message });
      }
    } catch {
      res.status(500).json({ error: 'Coupon redemption failed.' });
    }
  });

  app.get('/api/os/coupons/me', async (req, res) => {
    sendNoStore(res);
    const user = await resolveFirebaseCouponUser(req);
    if (!user) {
      res.status(401).json({ error: 'Sign in with an authenticated IRNIX Firebase account first.' });
      return;
    }
    sendNoStore(res);
    res.json({
      redemption: getOsCouponRedemption(targetDb, user.uid),
      emailVerified: Boolean(user.emailVerified),
    });
  });

  app.post('/api/admin/os/coupons', async (req, res) => {
    sendNoStore(res);
    if (!(await isAdmin(req))) {
      res.status(403).json({ error: 'Administrator authorization required.' });
      return;
    }
    const count = Number(req.body?.count ?? 1);
    const expiresAt = typeof req.body?.expiresAt === 'string' && req.body.expiresAt.trim() ? req.body.expiresAt.trim() : null;
    try {
      const coupons = createOsCoupons(targetDb, count, expiresAt, 'IRNIX administrator');
      sendNoStore(res);
      res.status(201).json({ coupons, note: 'Coupon codes are shown once. Store them securely.' });
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Unable to create coupons.' });
    }
  });

  app.get('/api/admin/os/coupons', async (req, res) => {
    sendNoStore(res);
    if (!(await isAdmin(req))) {
      res.status(403).json({ error: 'Administrator authorization required.' });
      return;
    }
    sendNoStore(res);
    res.json({ coupons: listOsCoupons(targetDb) });
  });

  app.post('/api/os/coupons/verify', async (req, res) => {
    sendNoStore(res);
    if (!allowRedeemAttempt(req)) {
      res.status(429).json({ error: 'Too many coupon attempts. Try again later.' });
      return;
    }
    const user = await resolveFirebaseCouponUser(req);
    if (!user || !user.email) {
      res.status(401).json({ error: 'Sign in with an authenticated IRNIX Firebase account first.' });
      return;
    }
    const code = typeof req.body?.code === 'string' ? req.body.code : '';
    if (!code.trim() || code.length > 40) {
      res.status(400).json({ ok: false, reason: 'invalid', error: 'Enter a valid ONEKEY promo code.' });
      return;
    }
    const result = verifyOsCoupon(targetDb, user.uid, code);
    if (result.ok) {
      res.json({ ok: true, valid: true, expiresAt: result.expiresAt });
    } else {
      const status =
        result.reason === 'account_already_redeemed' || result.reason === 'already_used'
          ? 409
          : result.reason === 'expired' || result.reason === 'revoked'
            ? 410
            : 400;
      res.status(status).json({ ok: false, valid: false, reason: result.reason });
    }
  });

  app.post('/api/admin/os/coupons/:id/revoke', async (req, res) => {
    sendNoStore(res);
    if (!(await isAdmin(req))) {
      res.status(403).json({ error: 'Administrator authorization required.' });
      return;
    }
    const revoked = revokeOsCoupon(targetDb, String(req.params.id || ''));
    sendNoStore(res);
    res.status(revoked ? 200 : 409).json({
      ok: revoked,
      error: revoked ? undefined : 'Coupon is missing, already redeemed, or already revoked.',
    });
  });

  app.post('/api/admin/os/coupons/:id/enable', async (req, res) => {
    sendNoStore(res);
    if (!(await isAdmin(req))) {
      res.status(403).json({ error: 'Administrator authorization required.' });
      return;
    }
    const enabled = enableOsCoupon(targetDb, String(req.params.id || ''));
    sendNoStore(res);
    res.status(enabled ? 200 : 409).json({
      ok: enabled,
      error: enabled ? undefined : 'Coupon is missing, already redeemed, or already active.',
    });
  });
}
