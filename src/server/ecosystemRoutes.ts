import type { Express, Request, Response } from 'express';
import type { ConnectorDevice, EcosystemProductId } from '../core/types.ts';
import { verifyFirebaseIdToken, type VerifiedFirebaseUser } from './firebaseAuth.ts';
import {
  allowRedeemAttempt,
  extractBearerToken,
  listOsCoupons,
  sendNoStore,
  timingSafeTokenEquals,
} from './osCoupons.ts';
import {
  getSharedPostgresPool,
  isPostgresCouponDatabaseConfigured,
  listPostgresCoupons,
  type PgPoolLike,
} from './osCouponsPostgres.ts';
import type { createEcosystemStore } from './ecosystemService.ts';
import {
  allowAdminLockAttempt,
  extractAdminLockToken,
  issueAdminLockToken,
  revokeAdminLockToken,
  verifyAdminLockCredentials,
  verifyAdminLockToken,
} from './adminLock.ts';

export interface EcosystemRouteDeps {
  verifyFirebaseToken?: (token: string) => Promise<VerifiedFirebaseUser | null>;
  listPairedDevicesForUser?: (uid: string) => ConnectorDevice[];
  pgPool?: PgPoolLike | null;
}

export function registerEcosystemRoutes(
  app: Express,
  store: ReturnType<typeof createEcosystemStore>,
  deps: EcosystemRouteDeps = {}
): void {
  const verifyToken = deps.verifyFirebaseToken || ((t: string) => verifyFirebaseIdToken(t));

  async function resolveFirebaseUser(req: Request): Promise<VerifiedFirebaseUser | null> {
    const token = extractBearerToken(req);
    if (!token) return null;
    const user = await verifyToken(token);
    if (!user?.uid || !user.email) return null;
    return user;
  }

  async function checkIsAdminUser(user: VerifiedFirebaseUser | null): Promise<boolean> {
    if (!user?.uid || !user.email || !user.emailVerified) return false;
    const envAdmin = (process.env.IRNIX_ADMIN_EMAIL || '').trim().toLowerCase();
    if (envAdmin) {
      if (user.email.toLowerCase() === envAdmin) return true;
    } else if (user.email.toLowerCase() === 'yathgamingh@gmail.com') {
      return true;
    }
    const stored = await store.getUserAccount(user.uid);
    return stored?.role === 'admin';
  }

  async function requireAdmin(
    req: Request,
    res: Response,
    options: { skipLockHeaderCheck?: boolean } = {}
  ): Promise<{ ok: true; actor: string } | { ok: false }> {
    const token = extractBearerToken(req);
    const adminToken = (process.env.IRNIX_ADMIN_TOKEN || '').trim();
    let actor = '';
    if (adminToken && token && timingSafeTokenEquals(token, adminToken)) {
      actor = 'admin-token';
    } else {
      const user = await resolveFirebaseUser(req);
      if (!user) {
        sendNoStore(res);
        res.status(401).json({ error: 'Administrator sign-in required.' });
        return { ok: false };
      }
      if (!(await checkIsAdminUser(user))) {
        sendNoStore(res);
        res.status(403).json({ error: 'Administrator authorization required.' });
        return { ok: false };
      }
      actor = user.email || user.uid;
    }

    if (!options.skipLockHeaderCheck) {
      const suppliedLockToken = extractAdminLockToken(req);
      if (suppliedLockToken) {
        const verified = verifyAdminLockToken(suppliedLockToken, actor);
        if (!verified.valid) {
          sendNoStore(res);
          res.status(423).json({
            locked: true,
            error: 'Admin section lock session is invalid or expired. Unlock Admin again.',
          });
          return { ok: false };
        }
      }
    }

    return { ok: true, actor };
  }

  /* -------- PUBLIC / CLIENT UPDATE RELEASE CATALOG -------- */
  app.get('/api/releases/catalog', async (_req, res) => {
    try {
      const catalog = await store.getReleaseCatalog();
      sendNoStore(res);
      res.json({ catalog, releases: catalog });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Unable to load release catalog.' });
    }
  });

  /* -------- AUTHENTICATED USER PROFILE, ENTITLEMENTS & DOWNLOAD HISTORY -------- */
  app.get('/api/account/profile', async (req, res) => {
    sendNoStore(res);
    const user = await resolveFirebaseUser(req);
    if (!user || !user.email) {
      res.status(401).json({ error: 'Sign in with your IRNIX SHUT Firebase account first.' });
      return;
    }
    try {
      const isAdmin = await checkIsAdminUser(user);
      const account = await store.upsertUserAccount({
        uid: user.uid,
        email: user.email,
        displayName: user.displayName,
        emailVerified: Boolean(user.emailVerified),
        role: isAdmin ? 'admin' : 'user',
      });
      const [entitlements, downloads] = await Promise.all([
        store.getUserEntitlements(user.uid, user.email),
        store.listDownloadsForUser(user.uid, 30),
      ]);
      const devices = deps.listPairedDevicesForUser ? deps.listPairedDevicesForUser(user.uid) : [];
      res.json({
        account,
        isAdmin,
        entitlements,
        downloads,
        devices,
      });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Unable to load account profile.' });
    }
  });

  app.get('/api/account/downloads', async (req, res) => {
    sendNoStore(res);
    const user = await resolveFirebaseUser(req);
    if (!user) {
      res.status(401).json({ error: 'Sign in with your IRNIX SHUT Firebase account first.' });
      return;
    }
    try {
      const downloads = await store.listDownloadsForUser(user.uid, 50);
      res.json({ downloads });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Unable to load download history.' });
    }
  });

  app.post('/api/account/downloads', async (req, res) => {
    sendNoStore(res);
    const user = await resolveFirebaseUser(req);
    if (!user || !user.email) {
      res.status(401).json({ error: 'Sign in with your IRNIX SHUT Firebase account first.' });
      return;
    }
    const body = (req.body || {}) as {
      productId?: string;
      version?: string;
      artifactName?: string;
      downloadUrl?: string;
      platform?: string;
    };
    const pid = body.productId;
    if (pid !== 'capital' && pid !== 'rivalri' && pid !== 'onekey') {
      res.status(400).json({ error: 'productId must be capital, rivalri, or onekey.' });
      return;
    }
    if (!body.artifactName?.trim()) {
      res.status(400).json({ error: 'artifactName is required.' });
      return;
    }
    try {
      const download = await store.recordDownload({
        uid: user.uid,
        email: user.email,
        productId: pid,
        version: body.version || '1.0.0',
        artifactName: body.artifactName,
        downloadUrl: body.downloadUrl || '',
        platform: body.platform || 'unknown',
      });
      res.status(201).json({ download });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to log download.' });
    }
  });

  app.post('/api/entitlements/redeem', async (req, res) => {
    sendNoStore(res);
    if (!allowRedeemAttempt(req)) {
      res.status(429).json({ error: 'Too many promo redemption attempts. Try again later.' });
      return;
    }
    const user = await resolveFirebaseUser(req);
    if (!user || !user.email) {
      res.status(401).json({ error: 'Sign in with your IRNIX SHUT Firebase account first.' });
      return;
    }
    const body = (req.body || {}) as { code?: string; targetProduct?: string };
    const code = typeof body.code === 'string' ? body.code : '';
    if (!code.trim() || code.length > 48) {
      res.status(400).json({ ok: false, reason: 'invalid', error: 'Enter a valid promo code.' });
      return;
    }
    const targetProduct =
      body.targetProduct === 'capital' || body.targetProduct === 'rivalri' || body.targetProduct === 'onekey'
        ? body.targetProduct
        : undefined;

    try {
      await store.upsertUserAccount({
        uid: user.uid,
        email: user.email,
        displayName: user.displayName,
        emailVerified: Boolean(user.emailVerified),
      });
      const result = await store.redeemEcosystemPromo({
        uid: user.uid,
        email: user.email,
        code,
        targetProduct,
      });
      if (result.ok) {
        const entitlements = await store.getUserEntitlements(user.uid, user.email);
        res.json({ ok: true, source: result.source, granted: result.entitlements, entitlements });
        return;
      }
      const status =
        result.reason === 'account_already_redeemed' ||
        result.reason === 'already_used' ||
        result.reason === 'limit_reached'
          ? 409
          : result.reason === 'expired' || result.reason === 'revoked'
            ? 410
            : result.reason === 'scope_mismatch'
              ? 403
              : 400;
      res.status(status).json({ ok: false, reason: result.reason, error: result.message });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Promo redemption failed.' });
    }
  });

  /* -------- ADMIN SECTION LOCK GATE -------- */
  app.get('/api/admin/ecosystem/lock/status', async (req, res) => {
    const auth = await requireAdmin(req, res, { skipLockHeaderCheck: true });
    if (!auth.ok) return;
    const supplied = extractAdminLockToken(req);
    const check = verifyAdminLockToken(supplied, auth.actor);
    sendNoStore(res);
    res.json({
      locked: !check.valid,
      expiresAt: check.expiresAt,
    });
  });

  app.post('/api/admin/ecosystem/lock/unlock', async (req, res) => {
    sendNoStore(res);
    if (!allowAdminLockAttempt(req)) {
      res.status(429).json({
        locked: true,
        error: 'Too many Admin unlock attempts. Try again later.',
      });
      return;
    }
    const auth = await requireAdmin(req, res, { skipLockHeaderCheck: true });
    if (!auth.ok) return;

    const body = (req.body || {}) as { username?: string; password?: string };
    const username = typeof body.username === 'string' ? body.username : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (!verifyAdminLockCredentials(username, password)) {
      res.status(401).json({
        locked: true,
        error: 'Invalid Admin lock username or password.',
      });
      return;
    }

    const issued = issueAdminLockToken(auth.actor);
    res.json({
      locked: false,
      lockToken: issued.token,
      expiresAt: issued.expiresAt,
      expiresInSeconds: issued.expiresInSeconds,
    });
  });

  app.post('/api/admin/ecosystem/lock/lock', async (req, res) => {
    const auth = await requireAdmin(req, res, { skipLockHeaderCheck: true });
    if (!auth.ok) return;
    const supplied = extractAdminLockToken(req);
    revokeAdminLockToken(supplied);
    sendNoStore(res);
    res.json({ locked: true });
  });

  /* -------- ADMIN-ONLY ECOSYSTEM DASHBOARD ROUTES -------- */
  app.get('/api/admin/ecosystem/overview', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth.ok) return;
    try {
      const [overview, catalog] = await Promise.all([
        store.getAdminOverview(),
        store.getReleaseCatalog(),
      ]);
      sendNoStore(res);
      res.json({ overview, catalog });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to load admin overview.' });
    }
  });

  app.get('/api/admin/ecosystem/users', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth.ok) return;
    try {
      const users = await store.listUsers();
      sendNoStore(res);
      res.json({ users });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to load users.' });
    }
  });

  app.patch('/api/admin/ecosystem/users/:uid/entitlement', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth.ok) return;
    const uid = String(req.params.uid || '').trim();
    const body = (req.body || {}) as {
      email?: string;
      productId?: EcosystemProductId;
      status?: 'active' | 'revoked';
      expiresAt?: string | null;
    };
    if (!uid) {
      res.status(400).json({ error: 'Target uid is required.' });
      return;
    }
    if (body.productId !== 'capital' && body.productId !== 'rivalri' && body.productId !== 'onekey') {
      res.status(400).json({ error: 'productId must be capital, rivalri, or onekey.' });
      return;
    }
    const status = body.status === 'revoked' ? 'revoked' : 'active';
    try {
      const targetUser = await store.getUserAccount(uid);
      const email = body.email || targetUser?.email || '';
      if (!email) {
        res.status(404).json({ error: 'User account not found.' });
        return;
      }
      const entitlement = await store.setProductEntitlement({
        uid,
        email,
        productId: body.productId,
        status,
        source: 'admin_grant',
        grantedBy: auth.actor,
        expiresAt: body.expiresAt || null,
      });
      sendNoStore(res);
      res.json({ ok: true, entitlement });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to update entitlement.' });
    }
  });

  app.patch('/api/admin/ecosystem/users/:uid/role', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth.ok) return;
    const uid = String(req.params.uid || '').trim();
    const role = req.body?.role === 'admin' ? 'admin' : 'user';
    try {
      const updated = await store.setUserRole(uid, role);
      if (!updated) {
        res.status(404).json({ error: 'User account not found.' });
        return;
      }
      sendNoStore(res);
      res.json({ ok: true, account: updated });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to update user role.' });
    }
  });

  app.get('/api/admin/ecosystem/promos', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth.ok) return;
    try {
      const promos = await store.listProductPromos();
      const onekeyCoupons = deps.pgPool
        ? await listPostgresCoupons(deps.pgPool)
        : isPostgresCouponDatabaseConfigured()
          ? await listPostgresCoupons(getSharedPostgresPool())
          : listOsCoupons((await import('./db.ts')).getDb());
      sendNoStore(res);
      res.json({ promos, onekeyCoupons });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to load promos.' });
    }
  });

  app.post('/api/admin/ecosystem/promos', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth.ok) return;
    const body = (req.body || {}) as {
      count?: number;
      productScope?: 'all' | EcosystemProductId;
      label?: string;
      maxRedemptions?: number;
      expiresAt?: string | null;
    };
    try {
      const created = await store.createProductPromos({
        count: Number(body.count ?? 1),
        productScope: body.productScope || 'all',
        label: body.label || '',
        maxRedemptions: Number(body.maxRedemptions ?? 1),
        expiresAt: body.expiresAt || null,
        createdBy: auth.actor,
      });
      sendNoStore(res);
      res.status(201).json({
        promos: created,
        note: 'Promo codes are displayed once. Store or distribute them securely.',
      });
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Unable to create promo codes.' });
    }
  });

  app.post('/api/admin/ecosystem/promos/:id/revoke', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth.ok) return;
    try {
      const revoked = await store.revokeProductPromo(String(req.params.id || ''));
      sendNoStore(res);
      res.status(revoked ? 200 : 409).json({
        ok: revoked,
        error: revoked ? undefined : 'Promo code is missing or already revoked.',
      });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Unable to revoke promo code.' });
    }
  });

  app.put('/api/admin/ecosystem/releases/:productId', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth.ok) return;
    const pid = String(req.params.productId || '');
    if (pid !== 'capital' && pid !== 'rivalri' && pid !== 'onekey') {
      res.status(400).json({ error: 'productId must be capital, rivalri, or onekey.' });
      return;
    }
    try {
      const release = await store.updateProductRelease(pid, req.body || {}, auth.actor);
      const catalog = await store.getReleaseCatalog();
      sendNoStore(res);
      res.json({ ok: true, release, catalog });
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Failed to update product release.' });
    }
  });
}
