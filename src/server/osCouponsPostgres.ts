import crypto from 'node:crypto';
import { Pool, type PoolClient } from 'pg';
import type { Express, Request, Response } from 'express';
import firebasePublicCfg from '../../firebase-applet-config.json' with { type: 'json' };

type CouponFailure = 'invalid' | 'expired' | 'revoked' | 'already_used' | 'account_already_redeemed';

interface FirebaseUser { uid: string; email: string; emailVerified: boolean }
interface CouponRow {
  id: string;
  expires_at: Date | string | null;
  revoked_at: Date | string | null;
  redeemed_at: Date | string | null;
}
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 5, connectionTimeoutMillis: 8000, idleTimeoutMillis: 30000 });
pool.on('error', (error) => console.error('[ONEKEY] PostgreSQL pool error:', error.message));

function hashCouponCode(code: string): string {
  return crypto.createHash('sha256').update(code.trim().toUpperCase(), 'utf8').digest('hex');
}
function makeCouponCode(): string {
  const raw = crypto.randomBytes(12).toString('hex').toUpperCase();
  return `IRNIX-${(raw.match(/.{1,4}/g) || []).join('-')}`;
}
function sendNoStore(res: Response): void {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Pragma', 'no-cache');
}
async function verifyFirebaseUser(req: Request): Promise<FirebaseUser | null> {
  const header = String(req.headers.authorization || '');
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (token.length < 40 || !firebasePublicCfg.apiKey) return null;
  try {
    const response = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebasePublicCfg.apiKey)}`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken: token }), signal: AbortSignal.timeout(8000) }
    );
    if (!response.ok) return null;
    const data = await response.json() as { users?: Array<{ localId?: string; email?: string; emailVerified?: boolean }> };
    const user = data.users?.[0];
    if (!user?.localId || !user.email || !user.emailVerified) return null;
    return { uid: user.localId, email: user.email, emailVerified: true };
  } catch { return null; }
}
async function isAdmin(req: Request): Promise<boolean> {
  const header = String(req.headers.authorization || '');
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const adminToken = (process.env.IRNIX_ADMIN_TOKEN || '').trim();
  if (adminToken && token.length === adminToken.length) {
    const a = Buffer.from(token); const b = Buffer.from(adminToken);
    if (crypto.timingSafeEqual(a, b)) return true;
  }
  const user = await verifyFirebaseUser(req);
  const allowed = (process.env.IRNIX_ADMIN_EMAIL || '').trim().toLowerCase();
  return Boolean(allowed && user?.email && user.email.toLowerCase() === allowed);
}
const redeemAttempts = new Map<string, { count: number; resetAt: number }>();
function allowRedeemAttempt(req: Request, now = Date.now()): boolean {
  const key = req.ip || req.socket.remoteAddress || 'unknown';
  const current = redeemAttempts.get(key);
  if (!current || current.resetAt <= now) {
    if (redeemAttempts.size >= 10000) {
      for (const [entryKey, entry] of redeemAttempts) if (entry.resetAt <= now) redeemAttempts.delete(entryKey);
      if (redeemAttempts.size >= 10000) {
        const oldest = redeemAttempts.keys().next().value;
        if (oldest) redeemAttempts.delete(oldest);
      }
    }
    redeemAttempts.set(key, { count: 1, resetAt: now + 15 * 60_000 });
    return true;
  }
  current.count += 1;
  return current.count <= 10;
}
function requireDatabase(_req: Request, res: Response, next: (error?: unknown) => void): void {
  if (!process.env.DATABASE_URL) {
    sendNoStore(res);
    res.status(503).json({ error: 'ONEKEY durable coupon storage is not configured.' });
    return;
  }
  next();
}
async function createCoupons(count: number, expiresAt: string | null, createdBy: string) {
  if (!Number.isInteger(count) || count < 1 || count > 100) throw new Error('Coupon count must be an integer between 1 and 100.');
  if (expiresAt && (!Number.isFinite(Date.parse(expiresAt)) || Date.parse(expiresAt) <= Date.now())) throw new Error('Coupon expiry must be a valid future date.');
  const client = await pool.connect();
  const created: Array<{ id: string; code: string; expiresAt: string | null }> = [];
  try {
    await client.query('BEGIN');
    for (let i = 0; i < count; i += 1) {
      const id = crypto.randomUUID(); const code = makeCouponCode();
      await client.query(
        'INSERT INTO public.os_coupons (id, code_hash, created_by, expires_at) VALUES ($1, $2, $3, $4)',
        [id, hashCouponCode(code), createdBy, expiresAt]
      );
      created.push({ id, code, expiresAt });
    }
    await client.query('COMMIT');
    return created;
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}
async function redeemCoupon(uid: string, email: string, code: string): Promise<{ ok: true; redemption: object } | { ok: false; reason: CouponFailure }> {
  const normalized = code.trim().toUpperCase();
  if (!/^IRNIX-(?:[A-F0-9]{4}-){5}[A-F0-9]{4}$/.test(normalized)) return { ok: false, reason: 'invalid' };
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const existing = await client.query('SELECT id FROM public.os_coupon_redemptions WHERE uid = $1', [uid]);
    if (existing.rowCount) { await client.query('ROLLBACK'); return { ok: false, reason: 'account_already_redeemed' }; }
    const found = await client.query<CouponRow>(
      'SELECT id, expires_at, revoked_at, redeemed_at FROM public.os_coupons WHERE code_hash = $1 FOR UPDATE',
      [hashCouponCode(normalized)]
    );
    const coupon = found.rows[0];
    if (!coupon) { await client.query('ROLLBACK'); return { ok: false, reason: 'invalid' }; }
    if (coupon.revoked_at) { await client.query('ROLLBACK'); return { ok: false, reason: 'revoked' }; }
    if (coupon.expires_at && new Date(coupon.expires_at).getTime() <= Date.now()) { await client.query('ROLLBACK'); return { ok: false, reason: 'expired' }; }
    if (coupon.redeemed_at) { await client.query('ROLLBACK'); return { ok: false, reason: 'already_used' }; }
    const redeemedAt = new Date().toISOString(); const id = crypto.randomUUID();
    await client.query(
      'UPDATE public.os_coupons SET redeemed_by_uid = $1, redeemed_at = $2 WHERE id = $3 AND redeemed_at IS NULL AND revoked_at IS NULL',
      [uid, redeemedAt, coupon.id]
    );
    await client.query(
      'INSERT INTO public.os_coupon_redemptions (id, coupon_id, uid, email, redeemed_at) VALUES ($1, $2, $3, $4, $5)',
      [id, coupon.id, uid, email, redeemedAt]
    );
    await client.query('COMMIT');
    return { ok: true, redemption: { id, couponId: coupon.id, uid, email, redeemedAt } };
  } catch (error) {
    await client.query('ROLLBACK');
    const codeValue = (error as { code?: string }).code;
    if (codeValue === '23505') return { ok: false, reason: 'already_used' };
    throw error;
  } finally { client.release(); }
}
async function withAdmin(req: Request, res: Response): Promise<boolean> {
  if (await isAdmin(req)) return true;
  sendNoStore(res); res.status(403).json({ error: 'Administrator authorization required.' }); return false;
}
export function registerPostgresOsCouponRoutes(app: Express): void {
  app.use('/api/os/coupons', requireDatabase);
  app.use('/api/admin/os/coupons', requireDatabase);

  app.post('/api/os/coupons/redeem', async (req, res) => {
    sendNoStore(res);
    if (!allowRedeemAttempt(req)) { res.status(429).json({ error: 'Too many coupon attempts. Try again later.' }); return; }
    const user = await verifyFirebaseUser(req);
    if (!user) { res.status(401).json({ error: 'A verified Firebase account is required.' }); return; }
    const code = typeof req.body?.code === 'string' ? req.body.code : '';
    if (code.length > 40) { res.status(400).json({ error: 'Invalid coupon code.' }); return; }
    try {
      const result = await redeemCoupon(user.uid, user.email, code);
      if (result.ok) { res.json({ ok: true, redemption: result.redemption }); return; }
      const status = result.reason === 'account_already_redeemed' || result.reason === 'already_used' ? 409
        : result.reason === 'expired' || result.reason === 'revoked' ? 410 : 400;
      res.status(status).json({ ok: false, reason: result.reason, error: 'Coupon could not be redeemed.' });
    } catch (error) { console.error('[ONEKEY] Coupon redemption failed:', error); res.status(500).json({ error: 'Coupon redemption failed.' }); }
  });

  app.get('/api/os/coupons/me', async (req, res) => {
    sendNoStore(res);
    const user = await verifyFirebaseUser(req);
    if (!user) { res.status(401).json({ error: 'A verified Firebase account is required.' }); return; }
    try {
      const result = await pool.query(
        'SELECT id, coupon_id AS "couponId", uid, email, redeemed_at AS "redeemedAt" FROM public.os_coupon_redemptions WHERE uid = $1',
        [user.uid]
      );
      res.json({ redemption: result.rows[0] || null });
    } catch (error) { console.error('[ONEKEY] Coupon lookup failed:', error); res.status(500).json({ error: 'Coupon lookup failed.' }); }
  });

  app.post('/api/admin/os/coupons', async (req, res) => {
    sendNoStore(res); if (!(await withAdmin(req, res))) return;
    try {
      const coupons = await createCoupons(Number(req.body?.count ?? 1), typeof req.body?.expiresAt === 'string' ? req.body.expiresAt : null, 'IRNIX administrator');
      res.status(201).json({ coupons, note: 'Coupon codes are shown once. Store them securely.' });
    } catch (error) { res.status(400).json({ error: error instanceof Error ? error.message : 'Unable to create coupons.' }); }
  });

  app.get('/api/admin/os/coupons', async (req, res) => {
    sendNoStore(res); if (!(await withAdmin(req, res))) return;
    try {
      const result = await pool.query(`
        SELECT c.id, c.created_at AS "createdAt", c.created_by AS "createdBy",
          c.expires_at AS "expiresAt", c.revoked_at AS "revokedAt",
          c.redeemed_at AS "redeemedAt", c.redeemed_by_uid AS "redeemedByUid",
          r.email AS "redeemedByEmail"
        FROM public.os_coupons c LEFT JOIN public.os_coupon_redemptions r ON r.coupon_id = c.id
        ORDER BY c.created_at DESC
      `);
      res.json({ coupons: result.rows });
    } catch (error) { console.error('[ONEKEY] Coupon list failed:', error); res.status(500).json({ error: 'Unable to list coupons.' }); }
  });

  app.post('/api/admin/os/coupons/:id/revoke', async (req, res) => {
    sendNoStore(res); if (!(await withAdmin(req, res))) return;
    try {
      const result = await pool.query(
        'UPDATE public.os_coupons SET revoked_at = now() WHERE id = $1 AND redeemed_at IS NULL AND revoked_at IS NULL RETURNING id',
        [String(req.params.id || '')]
      );
      const revoked = result.rowCount === 1;
      res.status(revoked ? 200 : 409).json({ ok: revoked, error: revoked ? undefined : 'Coupon is missing, already redeemed, or already revoked.' });
    } catch (error) { console.error('[ONEKEY] Coupon revoke failed:', error); res.status(500).json({ error: 'Unable to revoke coupon.' }); }
  });
}
