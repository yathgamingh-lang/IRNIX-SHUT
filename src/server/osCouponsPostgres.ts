import crypto from 'node:crypto';
import { Pool, type QueryResult } from 'pg';
import type { Express, Request, Response } from 'express';
import { verifyFirebaseIdToken, type VerifiedFirebaseUser } from './firebaseAuth.ts';
import {
  allowRedeemAttempt,
  extractBearerToken,
  hashCouponCode,
  isValidCouponCodeFormat,
  makeCouponCode,
  normalizeCouponCode,
  sendNoStore,
  timingSafeTokenEquals,
  type CouponFailure,
  type CouponRedemption,
  type OsCouponRecord,
} from './osCoupons.ts';

export interface PgClientLike {
  query: <T = Record<string, unknown>>(text: string, values?: unknown[]) => Promise<QueryResult<T & Record<string, unknown>>>;
  release: () => void;
}

export interface PgPoolLike {
  query: <T = Record<string, unknown>>(text: string, values?: unknown[]) => Promise<QueryResult<T & Record<string, unknown>>>;
  connect: () => Promise<PgClientLike>;
}

export interface PostgresOsCouponRouteDeps {
  pool?: PgPoolLike;
  verifyFirebaseToken?: (token: string) => Promise<VerifiedFirebaseUser | null>;
  isConfigured?: () => boolean;
}

interface CouponRow {
  id: string;
  expires_at: Date | string | null;
  revoked_at: Date | string | null;
  redeemed_at: Date | string | null;
}

export function resolvePostgresConnectionString(env: NodeJS.ProcessEnv = process.env): string {
  return (env.DATABASE_URL_POOLED || env.DATABASE_URL || '').trim();
}

export function isPostgresCouponDatabaseConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(resolvePostgresConnectionString(env));
}

let sharedPool: Pool | null = null;
let schemaInitializedPools = new WeakSet<object>();

export function getSharedPostgresPool(): Pool {
  if (!sharedPool) {
    const connectionString = resolvePostgresConnectionString();
    const needsSsl =
      Boolean(connectionString) &&
      !connectionString.includes('localhost') &&
      !connectionString.includes('127.0.0.1') &&
      !connectionString.includes('sslmode=disable');

    sharedPool = new Pool({
      connectionString: connectionString || undefined,
      max: 5,
      connectionTimeoutMillis: 8000,
      idleTimeoutMillis: 30000,
      ...(needsSsl ? { ssl: { rejectUnauthorized: false } } : {}),
    });
    sharedPool.on('error', (error) => {
      console.error('[ONEKEY] PostgreSQL pool error:', error.message);
    });
  }
  return sharedPool;
}

export async function ensurePostgresOsCouponSchema(targetPool: PgPoolLike): Promise<void> {
  if (schemaInitializedPools.has(targetPool)) return;
  await targetPool.query(`
    CREATE TABLE IF NOT EXISTS public.os_coupons (
      id TEXT PRIMARY KEY,
      code_hash TEXT NOT NULL UNIQUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      created_by TEXT NOT NULL,
      expires_at TIMESTAMPTZ,
      revoked_at TIMESTAMPTZ,
      redeemed_by_uid TEXT UNIQUE,
      redeemed_at TIMESTAMPTZ
    );
    CREATE TABLE IF NOT EXISTS public.os_coupon_redemptions (
      id TEXT PRIMARY KEY,
      coupon_id TEXT NOT NULL UNIQUE REFERENCES public.os_coupons(id),
      uid TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL,
      redeemed_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS idx_os_coupon_redemptions_email
      ON public.os_coupon_redemptions(email);
  `);
  schemaInitializedPools.add(targetPool);
}

export async function getPostgresOsCouponRedemption(
  uid: string,
  targetPool: PgPoolLike = getSharedPostgresPool()
): Promise<CouponRedemption | null> {
  await ensurePostgresOsCouponSchema(targetPool);
  const result = await targetPool.query<{
    id: string;
    couponId: string;
    uid: string;
    email: string;
    redeemedAt: Date | string;
  }>(
    'SELECT id, coupon_id AS "couponId", uid, email, redeemed_at AS "redeemedAt" FROM public.os_coupon_redemptions WHERE uid = $1',
    [uid]
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    id: row.id,
    couponId: row.couponId,
    uid: row.uid,
    email: row.email,
    redeemedAt: row.redeemedAt instanceof Date ? row.redeemedAt.toISOString() : String(row.redeemedAt),
  };
}

export async function createPostgresCoupons(
  targetPool: PgPoolLike,
  count: number,
  expiresAt: string | null,
  createdBy: string,
  now = new Date()
): Promise<Array<{ id: string; code: string; expiresAt: string | null }>> {
  if (!Number.isInteger(count) || count < 1 || count > 100) {
    throw new Error('Coupon count must be an integer between 1 and 100.');
  }
  if (expiresAt && (!Number.isFinite(Date.parse(expiresAt)) || Date.parse(expiresAt) <= now.getTime())) {
    throw new Error('Coupon expiry must be a valid future date.');
  }
  await ensurePostgresOsCouponSchema(targetPool);
  const client = await targetPool.connect();
  const created: Array<{ id: string; code: string; expiresAt: string | null }> = [];
  try {
    await client.query('BEGIN');
    for (let i = 0; i < count; i += 1) {
      const id = crypto.randomUUID();
      const code = makeCouponCode();
      await client.query(
        'INSERT INTO public.os_coupons (id, code_hash, created_by, expires_at) VALUES ($1, $2, $3, $4)',
        [id, hashCouponCode(code), createdBy, expiresAt]
      );
      created.push({ id, code, expiresAt });
    }
    await client.query('COMMIT');
    return created;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function redeemPostgresCoupon(
  targetPool: PgPoolLike,
  uid: string,
  email: string,
  code: string,
  now = new Date()
): Promise<{ ok: true; redemption: CouponRedemption } | { ok: false; reason: CouponFailure }> {
  const normalized = normalizeCouponCode(code);
  if (!isValidCouponCodeFormat(normalized)) {
    return { ok: false, reason: 'invalid' };
  }
  await ensurePostgresOsCouponSchema(targetPool);
  const client = await targetPool.connect();
  try {
    await client.query('BEGIN');
    const existing = await client.query('SELECT id FROM public.os_coupon_redemptions WHERE uid = $1', [uid]);
    if (existing.rowCount || existing.rows.length > 0) {
      await client.query('ROLLBACK');
      return { ok: false, reason: 'account_already_redeemed' };
    }
    const found = await client.query<CouponRow>(
      'SELECT id, expires_at, revoked_at, redeemed_at FROM public.os_coupons WHERE code_hash = $1 FOR UPDATE',
      [hashCouponCode(normalized)]
    );
    const coupon = found.rows[0];
    if (!coupon) {
      await client.query('ROLLBACK');
      return { ok: false, reason: 'invalid' };
    }
    if (coupon.revoked_at) {
      await client.query('ROLLBACK');
      return { ok: false, reason: 'revoked' };
    }
    if (coupon.expires_at && new Date(coupon.expires_at).getTime() <= now.getTime()) {
      await client.query('ROLLBACK');
      return { ok: false, reason: 'expired' };
    }
    if (coupon.redeemed_at) {
      await client.query('ROLLBACK');
      return { ok: false, reason: 'already_used' };
    }
    const redeemedAt = now.toISOString();
    const id = crypto.randomUUID();
    const updated = await client.query(
      'UPDATE public.os_coupons SET redeemed_by_uid = $1, redeemed_at = $2 WHERE id = $3 AND redeemed_at IS NULL AND revoked_at IS NULL',
      [uid, redeemedAt, coupon.id]
    );
    if (updated.rowCount === 0) {
      await client.query('ROLLBACK');
      return { ok: false, reason: 'already_used' };
    }
    await client.query(
      'INSERT INTO public.os_coupon_redemptions (id, coupon_id, uid, email, redeemed_at) VALUES ($1, $2, $3, $4, $5)',
      [id, coupon.id, uid, email, redeemedAt]
    );
    await client.query('COMMIT');
    return {
      ok: true,
      redemption: { id, couponId: coupon.id, uid, email, redeemedAt },
    };
  } catch (error) {
    await client.query('ROLLBACK');
    const codeValue = (error as { code?: string }).code;
    if (codeValue === '23505') return { ok: false, reason: 'already_used' };
    throw error;
  } finally {
    client.release();
  }
}

export async function listPostgresCoupons(targetPool: PgPoolLike): Promise<OsCouponRecord[]> {
  await ensurePostgresOsCouponSchema(targetPool);
  const result = await targetPool.query<{
    id: string;
    createdAt: Date | string;
    createdBy: string;
    expiresAt: Date | string | null;
    revokedAt: Date | string | null;
    redeemedAt: Date | string | null;
    redeemedByUid: string | null;
    redeemedByEmail: string | null;
  }>(`
    SELECT c.id, c.created_at AS "createdAt", c.created_by AS "createdBy",
      c.expires_at AS "expiresAt", c.revoked_at AS "revokedAt",
      c.redeemed_at AS "redeemedAt", c.redeemed_by_uid AS "redeemedByUid",
      r.email AS "redeemedByEmail"
    FROM public.os_coupons c
    LEFT JOIN public.os_coupon_redemptions r ON r.coupon_id = c.id
    ORDER BY c.created_at DESC
  `);
  return result.rows.map((r) => ({
    id: r.id,
    createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt),
    createdBy: r.createdBy,
    expiresAt: r.expiresAt ? (r.expiresAt instanceof Date ? r.expiresAt.toISOString() : String(r.expiresAt)) : null,
    revokedAt: r.revokedAt ? (r.revokedAt instanceof Date ? r.revokedAt.toISOString() : String(r.revokedAt)) : null,
    redeemedAt: r.redeemedAt ? (r.redeemedAt instanceof Date ? r.redeemedAt.toISOString() : String(r.redeemedAt)) : null,
    redeemedByUid: r.redeemedByUid || null,
    redeemedByEmail: r.redeemedByEmail || null,
  }));
}

export async function verifyPostgresCoupon(
  targetPool: PgPoolLike,
  uid: string,
  code: string,
  now = new Date()
): Promise<{ ok: true; couponId: string; expiresAt: string | null } | { ok: false; reason: CouponFailure }> {
  const normalized = normalizeCouponCode(code);
  if (!isValidCouponCodeFormat(normalized)) {
    return { ok: false, reason: 'invalid' };
  }
  await ensurePostgresOsCouponSchema(targetPool);
  const existing = await targetPool.query('SELECT id FROM public.os_coupon_redemptions WHERE uid = $1', [uid]);
  if (existing.rowCount || existing.rows.length > 0) {
    return { ok: false, reason: 'account_already_redeemed' };
  }
  const found = await targetPool.query<CouponRow>(
    'SELECT id, expires_at, revoked_at, redeemed_at FROM public.os_coupons WHERE code_hash = $1',
    [hashCouponCode(normalized)]
  );
  const coupon = found.rows[0];
  if (!coupon) return { ok: false, reason: 'invalid' };
  if (coupon.revoked_at) return { ok: false, reason: 'revoked' };
  if (coupon.expires_at && new Date(coupon.expires_at).getTime() <= now.getTime()) return { ok: false, reason: 'expired' };
  if (coupon.redeemed_at) return { ok: false, reason: 'already_used' };
  return {
    ok: true,
    couponId: coupon.id,
    expiresAt: coupon.expires_at ? new Date(coupon.expires_at).toISOString() : null,
  };
}

export async function revokePostgresCoupon(targetPool: PgPoolLike, couponId: string): Promise<boolean> {
  await ensurePostgresOsCouponSchema(targetPool);
  const result = await targetPool.query(
    'UPDATE public.os_coupons SET revoked_at = now() WHERE id = $1 AND redeemed_at IS NULL AND revoked_at IS NULL RETURNING id',
    [couponId]
  );
  return (result.rowCount ?? result.rows.length) === 1;
}

export async function enablePostgresCoupon(targetPool: PgPoolLike, couponId: string): Promise<boolean> {
  await ensurePostgresOsCouponSchema(targetPool);
  const result = await targetPool.query(
    'UPDATE public.os_coupons SET revoked_at = NULL WHERE id = $1 AND redeemed_at IS NULL AND revoked_at IS NOT NULL RETURNING id',
    [couponId]
  );
  return (result.rowCount ?? result.rows.length) === 1;
}

export function registerPostgresOsCouponRoutes(app: Express, deps: PostgresOsCouponRouteDeps = {}): void {
  const verifyToken = deps.verifyFirebaseToken || ((t: string) => verifyFirebaseIdToken(t));
  const checkConfigured = deps.isConfigured || (() => isPostgresCouponDatabaseConfigured());
  const resolvePool = () => deps.pool || getSharedPostgresPool();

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

  async function withAdmin(req: Request, res: Response): Promise<boolean> {
    if (await isAdmin(req)) return true;
    sendNoStore(res);
    res.status(403).json({ error: 'Administrator authorization required.' });
    return false;
  }

  function requireDatabase(_req: Request, res: Response, next: (error?: unknown) => void): void {
    if (!checkConfigured()) {
      sendNoStore(res);
      res.status(503).json({ error: 'ONEKEY durable coupon storage is not configured.' });
      return;
    }
    next();
  }

  app.use('/api/os/coupons', requireDatabase);
  app.use('/api/admin/os/coupons', requireDatabase);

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
      const result = await redeemPostgresCoupon(resolvePool(), user.uid, user.email, code);
      if (result.ok) {
        res.json({ ok: true, redemption: result.redemption });
        return;
      }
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
    } catch (error) {
      console.error('[ONEKEY] Coupon redemption failed:', error);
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
    try {
      const redemption = await getPostgresOsCouponRedemption(user.uid, resolvePool());
      res.json({ redemption, emailVerified: Boolean(user.emailVerified) });
    } catch (error) {
      console.error('[ONEKEY] Coupon lookup failed:', error);
      res.status(500).json({ error: 'Coupon lookup failed.' });
    }
  });

  app.post('/api/admin/os/coupons', async (req, res) => {
    sendNoStore(res);
    if (!(await withAdmin(req, res))) return;
    try {
      const expiresAt =
        typeof req.body?.expiresAt === 'string' && req.body.expiresAt.trim() ? req.body.expiresAt.trim() : null;
      const coupons = await createPostgresCoupons(
        resolvePool(),
        Number(req.body?.count ?? 1),
        expiresAt,
        'IRNIX administrator'
      );
      res.status(201).json({ coupons, note: 'Coupon codes are shown once. Store them securely.' });
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Unable to create coupons.' });
    }
  });

  app.get('/api/admin/os/coupons', async (req, res) => {
    sendNoStore(res);
    if (!(await withAdmin(req, res))) return;
    try {
      const coupons = await listPostgresCoupons(resolvePool());
      res.json({ coupons });
    } catch (error) {
      console.error('[ONEKEY] Coupon list failed:', error);
      res.status(500).json({ error: 'Unable to list coupons.' });
    }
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
    try {
      const result = await verifyPostgresCoupon(resolvePool(), user.uid, code);
      if (result.ok) {
        res.json({ ok: true, valid: true, expiresAt: result.expiresAt });
        return;
      }
      const status =
        result.reason === 'account_already_redeemed' || result.reason === 'already_used'
          ? 409
          : result.reason === 'expired' || result.reason === 'revoked'
            ? 410
            : 400;
      res.status(status).json({ ok: false, valid: false, reason: result.reason });
    } catch (error) {
      console.error('[ONEKEY] Coupon verify failed:', error);
      res.status(500).json({ error: 'Coupon verification failed.' });
    }
  });

  app.post('/api/admin/os/coupons/:id/revoke', async (req, res) => {
    sendNoStore(res);
    if (!(await withAdmin(req, res))) return;
    try {
      const revoked = await revokePostgresCoupon(resolvePool(), String(req.params.id || ''));
      res.status(revoked ? 200 : 409).json({
        ok: revoked,
        error: revoked ? undefined : 'Coupon is missing, already redeemed, or already revoked.',
      });
    } catch (error) {
      console.error('[ONEKEY] Coupon revoke failed:', error);
      res.status(500).json({ error: 'Unable to revoke coupon.' });
    }
  });

  app.post('/api/admin/os/coupons/:id/enable', async (req, res) => {
    sendNoStore(res);
    if (!(await withAdmin(req, res))) return;
    try {
      const enabled = await enablePostgresCoupon(resolvePool(), String(req.params.id || ''));
      res.status(enabled ? 200 : 409).json({
        ok: enabled,
        error: enabled ? undefined : 'Coupon is missing, already redeemed, or already active.',
      });
    } catch (error) {
      console.error('[ONEKEY] Coupon enable failed:', error);
      res.status(500).json({ error: 'Unable to re-enable coupon.' });
    }
  });
}
