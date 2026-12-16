import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { DEFAULT_DISTRIBUTION_CONFIG } from '../core/defaultSettings.ts';
import type {
  AdminOverviewData,
  CatalogReleaseEntry,
  DistributionConfig,
  DownloadHistoryItem,
  EcosystemProductId,
  ProductEntitlement,
  ProductPromoRecord,
  ReleaseDownloadStatus,
  UserAccountSummary,
} from '../core/types.ts';
import {
  getOsCouponRedemption,
  hashCouponCode,
  initOsCouponSchema,
  isValidCouponCodeFormat,
  listOsCoupons,
  makeCouponCode,
  normalizeCouponCode,
  redeemOsCoupon,
  type CouponFailure,
} from './osCoupons.ts';
import {
  getPostgresOsCouponRedemption,
  listPostgresCoupons,
  redeemPostgresCoupon,
  type PgPoolLike,
} from './osCouponsPostgres.ts';

export const ECOSYSTEM_PRODUCTS: EcosystemProductId[] = ['capital', 'rivalri', 'onekey'];

export interface EcosystemPromoRedeemResult {
  ok: true;
  source: 'onekey_coupon' | 'product_promo';
  entitlements: ProductEntitlement[];
}

export interface EcosystemPromoFailure {
  ok: false;
  reason: CouponFailure | 'limit_reached' | 'scope_mismatch';
  message: string;
}

const pgSchemaInitializedPools = new WeakSet<object>();
const sqliteSchemaInitializedDbs = new WeakSet<object>();

function isoOrNull(val: unknown): string | null {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString();
  const str = String(val).trim();
  return str || null;
}

function isoRequired(val: unknown): string {
  return isoOrNull(val) || new Date().toISOString();
}

export function resolveReleaseDownloadStatus(
  productId: EcosystemProductId,
  downloadUrl: string,
  sha256 = ''
): ReleaseDownloadStatus {
  const url = (downloadUrl || '').trim();
  if (!url) {
    return productId === 'onekey' ? 'not_published' : 'admin_config_required';
  }
  const lower = url.toLowerCase();
  const isDirectAsset =
    /\.(exe|apk|zip|msi)(\?.*)?$/i.test(lower) ||
    lower.includes('/releases/download/') ||
    lower.includes('/api/releases/download/');
  if (isDirectAsset || /^[a-f0-9]{64}$/i.test((sha256 || '').trim())) {
    return 'verified_available';
  }
  return 'release_page_linked';
}

export function validateHttpsReleaseUrlOrEmpty(raw: unknown, label: string): string {
  const clean = typeof raw === 'string' ? raw.trim() : '';
  if (!clean) return '';
  let parsed: URL;
  try {
    parsed = new URL(clean);
  } catch {
    throw new Error(`${label} must be a valid URL or blank.`);
  }
  if (parsed.protocol !== 'https:') {
    throw new Error(`${label} must use https://.`);
  }
  return parsed.toString();
}

export function validateSha256HexOrEmpty(raw: unknown, label: string): string {
  const clean = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (!clean) return '';
  if (!/^[a-f0-9]{64}$/.test(clean)) {
    throw new Error(`${label} must be a 64-character lowercase SHA-256 hex digest or blank.`);
  }
  return clean;
}

export function initSqliteEcosystemSchema(targetDb: DatabaseSync): void {
  if (sqliteSchemaInitializedDbs.has(targetDb)) return;
  initOsCouponSchema(targetDb);
  targetDb.exec(`
    CREATE TABLE IF NOT EXISTS user_accounts (
      uid TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      display_name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user',
      email_verified INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      last_login_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS product_promo_codes (
      id TEXT PRIMARY KEY,
      code_hash TEXT NOT NULL UNIQUE,
      product_scope TEXT NOT NULL DEFAULT 'all',
      label TEXT NOT NULL DEFAULT '',
      max_redemptions INTEGER NOT NULL DEFAULT 1,
      redemption_count INTEGER NOT NULL DEFAULT 0,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT,
      revoked_at TEXT
    );

    CREATE TABLE IF NOT EXISTS product_promo_redemptions (
      id TEXT PRIMARY KEY,
      promo_id TEXT NOT NULL REFERENCES product_promo_codes(id),
      uid TEXT NOT NULL,
      email TEXT NOT NULL,
      product_scope TEXT NOT NULL,
      redeemed_at TEXT NOT NULL,
      UNIQUE (promo_id, uid)
    );

    CREATE TABLE IF NOT EXISTS product_entitlements (
      id TEXT PRIMARY KEY,
      uid TEXT NOT NULL,
      email TEXT NOT NULL,
      product_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      source TEXT NOT NULL,
      promo_id TEXT,
      granted_by TEXT,
      granted_at TEXT NOT NULL,
      expires_at TEXT,
      revoked_at TEXT,
      UNIQUE (uid, product_id)
    );

    CREATE INDEX IF NOT EXISTS idx_product_entitlements_uid
      ON product_entitlements(uid, product_id);

    CREATE TABLE IF NOT EXISTS download_history (
      id TEXT PRIMARY KEY,
      uid TEXT NOT NULL,
      email TEXT NOT NULL,
      product_id TEXT NOT NULL,
      version TEXT NOT NULL,
      artifact_name TEXT NOT NULL,
      download_url TEXT NOT NULL,
      platform TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_download_history_uid
      ON download_history(uid, created_at DESC);

    CREATE TABLE IF NOT EXISTS product_releases (
      product_id TEXT PRIMARY KEY,
      version TEXT NOT NULL,
      build_number TEXT NOT NULL,
      release_date TEXT NOT NULL,
      platform TEXT NOT NULL,
      file_size TEXT NOT NULL,
      changelog TEXT NOT NULL,
      sha256 TEXT NOT NULL DEFAULT '',
      download_url TEXT NOT NULL DEFAULT '',
      updated_at TEXT,
      updated_by TEXT
    );
  `);
  sqliteSchemaInitializedDbs.add(targetDb);
}

export async function ensurePostgresEcosystemSchema(pool: PgPoolLike): Promise<void> {
  if (pgSchemaInitializedPools.has(pool)) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS public.user_accounts (
      uid TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      display_name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user',
      email_verified BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      last_login_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS public.product_promo_codes (
      id TEXT PRIMARY KEY,
      code_hash TEXT NOT NULL UNIQUE,
      product_scope TEXT NOT NULL DEFAULT 'all',
      label TEXT NOT NULL DEFAULT '',
      max_redemptions INTEGER NOT NULL DEFAULT 1,
      redemption_count INTEGER NOT NULL DEFAULT 0,
      created_by TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      expires_at TIMESTAMPTZ,
      revoked_at TIMESTAMPTZ
    );

    CREATE TABLE IF NOT EXISTS public.product_promo_redemptions (
      id TEXT PRIMARY KEY,
      promo_id TEXT NOT NULL REFERENCES public.product_promo_codes(id),
      uid TEXT NOT NULL,
      email TEXT NOT NULL,
      product_scope TEXT NOT NULL,
      redeemed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE (promo_id, uid)
    );

    CREATE TABLE IF NOT EXISTS public.product_entitlements (
      id TEXT PRIMARY KEY,
      uid TEXT NOT NULL,
      email TEXT NOT NULL,
      product_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      source TEXT NOT NULL,
      promo_id TEXT,
      granted_by TEXT,
      granted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      expires_at TIMESTAMPTZ,
      revoked_at TIMESTAMPTZ,
      UNIQUE (uid, product_id)
    );

    CREATE INDEX IF NOT EXISTS idx_product_entitlements_uid
      ON public.product_entitlements(uid, product_id);

    CREATE TABLE IF NOT EXISTS public.download_history (
      id TEXT PRIMARY KEY,
      uid TEXT NOT NULL,
      email TEXT NOT NULL,
      product_id TEXT NOT NULL,
      version TEXT NOT NULL,
      artifact_name TEXT NOT NULL,
      download_url TEXT NOT NULL,
      platform TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    CREATE INDEX IF NOT EXISTS idx_download_history_uid
      ON public.download_history(uid, created_at DESC);

    CREATE TABLE IF NOT EXISTS public.product_releases (
      product_id TEXT PRIMARY KEY,
      version TEXT NOT NULL,
      build_number TEXT NOT NULL,
      release_date TEXT NOT NULL,
      platform TEXT NOT NULL,
      file_size TEXT NOT NULL,
      changelog TEXT NOT NULL,
      sha256 TEXT NOT NULL DEFAULT '',
      download_url TEXT NOT NULL DEFAULT '',
      updated_at TIMESTAMPTZ,
      updated_by TEXT
    );
  `);
  pgSchemaInitializedPools.add(pool);
}

export interface EcosystemStoreOptions {
  sqliteDb: DatabaseSync;
  pgPool?: PgPoolLike | null;
  getDistributionConfig: () => DistributionConfig;
  saveDistributionConfig: (patch: Partial<DistributionConfig>, updatedBy: string) => DistributionConfig;
  listDevicesStats: () => { total: number; online: number };
}

export function createEcosystemStore(opts: EcosystemStoreOptions) {
  const { sqliteDb, pgPool } = opts;

  function usePg(): PgPoolLike | null {
    return pgPool || null;
  }

  async function init(): Promise<void> {
    const pg = usePg();
    if (pg) {
      await ensurePostgresEcosystemSchema(pg);
    } else {
      initSqliteEcosystemSchema(sqliteDb);
    }
  }

  function defaultReleaseEntries(dist: DistributionConfig): Record<EcosystemProductId, CatalogReleaseEntry> {
    const capitalUrl = dist.capitalExeUrl || DEFAULT_DISTRIBUTION_CONFIG.capitalExeUrl;
    const rivalriUrl = dist.rivalriApkUrl || DEFAULT_DISTRIBUTION_CONFIG.rivalriApkUrl;
    return {
      capital: {
        productId: 'capital',
        productName: 'IRNIX CAPITAL',
        tagline: 'Windows 10/11 Desktop Command Studio & IRNIX Terminal',
        version: dist.capitalVersion || DEFAULT_DISTRIBUTION_CONFIG.capitalVersion,
        buildNumber: '2026.12.1',
        releaseDate: dist.updatedAt ? dist.updatedAt.slice(0, 10) : '2026-12-10',
        platform: 'Windows 10 / 11 (x64)',
        fileSize: dist.capitalSizeLabel || 'CI EXE / Archive',
        changelog: dist.capitalReleaseNotes || DEFAULT_DISTRIBUTION_CONFIG.capitalReleaseNotes,
        sha256: dist.capitalSha256 || '',
        downloadUrl: capitalUrl,
        downloadStatus: resolveReleaseDownloadStatus('capital', capitalUrl, dist.capitalSha256),
        updatedAt: dist.updatedAt || null,
        updatedBy: dist.updatedBy || null,
      },
      rivalri: {
        productId: 'rivalri',
        productName: 'IRNIX RIVALRI',
        tagline: 'Native Android AI Companion, Screen Projection & Call Control',
        version: dist.rivalriVersion || DEFAULT_DISTRIBUTION_CONFIG.rivalriVersion,
        buildNumber: '1.0.0-1',
        releaseDate: dist.updatedAt ? dist.updatedAt.slice(0, 10) : '2026-12-10',
        platform: 'Android 10+ (API 29–35 APK)',
        fileSize: dist.rivalriSizeLabel || 'APK Release Page',
        changelog: dist.rivalriReleaseNotes || DEFAULT_DISTRIBUTION_CONFIG.rivalriReleaseNotes,
        sha256: dist.rivalriSha256 || '',
        downloadUrl: rivalriUrl,
        downloadStatus: resolveReleaseDownloadStatus('rivalri', rivalriUrl, dist.rivalriSha256),
        updatedAt: dist.updatedAt || null,
        updatedBy: dist.updatedBy || null,
      },
      onekey: {
        productId: 'onekey',
        productName: 'IRNIX ONEKEY',
        tagline: 'Installable Mobile Web App, WebUSB Companion & IRNIX Portable Mode',
        version: '2.0.0',
        buildNumber: 'PWA-WEBUSB',
        releaseDate: '2026-12-16',
        platform: 'Android / iOS / Desktop Web & Installable PWA',
        fileSize: 'Zero APK Required',
        changelog:
          'Installable PWA experience with GOD MOB AREA (Auth, Promo Activation, Unified 4-Tab Dashboard, WebUSB BeatO Curve detection, 18 Web/PWA Phone Features) and IRNIX PORTABLE Floating Dynamic Island AI mode.',
        sha256: '',
        downloadUrl: '',
        secondaryUrl: '/?onekey=1',
        downloadStatus: 'not_published',
        updatedAt: null,
        updatedBy: null,
      },
    };
  }

  async function upsertUserAccount(input: {
    uid: string;
    email: string;
    displayName?: string | null;
    emailVerified: boolean;
    role?: 'user' | 'admin';
  }): Promise<UserAccountSummary> {
    await init();
    const now = new Date().toISOString();
    const displayName = (input.displayName || input.email.split('@')[0] || 'IRNIX User').slice(0, 120);
    const pg = usePg();

    if (pg) {
      await pg.query(
        `INSERT INTO public.user_accounts (uid, email, display_name, role, email_verified, created_at, last_login_at)
         VALUES ($1, $2, $3, $4, $5, $6, $6)
         ON CONFLICT (uid) DO UPDATE SET
           email = EXCLUDED.email,
           display_name = CASE WHEN EXCLUDED.display_name <> '' THEN EXCLUDED.display_name ELSE public.user_accounts.display_name END,
           email_verified = EXCLUDED.email_verified,
           last_login_at = EXCLUDED.last_login_at,
           role = CASE WHEN $4 = 'admin' THEN 'admin' ELSE public.user_accounts.role END`,
        [input.uid, input.email, displayName, input.role || 'user', input.emailVerified, now]
      );
      const res = await pg.query<{
        uid: string;
        email: string;
        display_name: string;
        role: 'user' | 'admin';
        email_verified: boolean;
        created_at: Date | string;
        last_login_at: Date | string;
      }>('SELECT uid, email, display_name, role, email_verified, created_at, last_login_at FROM public.user_accounts WHERE uid = $1', [
        input.uid,
      ]);
      const row = res.rows[0];
      return {
        uid: row.uid,
        email: row.email,
        displayName: row.display_name,
        role: row.role === 'admin' ? 'admin' : 'user',
        emailVerified: Boolean(row.email_verified),
        createdAt: isoRequired(row.created_at),
        lastLoginAt: isoRequired(row.last_login_at),
      };
    }

    const existing = sqliteDb
      .prepare('SELECT uid, role, created_at FROM user_accounts WHERE uid = ?')
      .get(input.uid) as { uid: string; role: string; created_at: string } | undefined;
    const resolvedRole = input.role === 'admin' || existing?.role === 'admin' ? 'admin' : 'user';
    sqliteDb
      .prepare(
        `INSERT INTO user_accounts (uid, email, display_name, role, email_verified, created_at, last_login_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(uid) DO UPDATE SET
           email = excluded.email,
           display_name = excluded.display_name,
           email_verified = excluded.email_verified,
           last_login_at = excluded.last_login_at,
           role = ?`
      )
      .run(
        input.uid,
        input.email,
        displayName,
        resolvedRole,
        input.emailVerified ? 1 : 0,
        existing?.created_at || now,
        now,
        resolvedRole
      );
    const row = sqliteDb
      .prepare('SELECT uid, email, display_name, role, email_verified, created_at, last_login_at FROM user_accounts WHERE uid = ?')
      .get(input.uid) as Record<string, unknown>;
    return {
      uid: String(row.uid),
      email: String(row.email),
      displayName: String(row.display_name),
      role: row.role === 'admin' ? 'admin' : 'user',
      emailVerified: Boolean(row.email_verified),
      createdAt: String(row.created_at),
      lastLoginAt: String(row.last_login_at),
    };
  }

  async function getUserAccount(uid: string): Promise<UserAccountSummary | null> {
    await init();
    const pg = usePg();
    if (pg) {
      const res = await pg.query<Record<string, unknown>>(
        'SELECT uid, email, display_name, role, email_verified, created_at, last_login_at FROM public.user_accounts WHERE uid = $1',
        [uid]
      );
      const r = res.rows[0];
      if (!r) return null;
      return {
        uid: String(r.uid),
        email: String(r.email),
        displayName: String(r.display_name),
        role: r.role === 'admin' ? 'admin' : 'user',
        emailVerified: Boolean(r.email_verified),
        createdAt: isoRequired(r.created_at),
        lastLoginAt: isoRequired(r.last_login_at),
      };
    }
    const r = sqliteDb
      .prepare('SELECT uid, email, display_name, role, email_verified, created_at, last_login_at FROM user_accounts WHERE uid = ?')
      .get(uid) as Record<string, unknown> | undefined;
    if (!r) return null;
    return {
      uid: String(r.uid),
      email: String(r.email),
      displayName: String(r.display_name),
      role: r.role === 'admin' ? 'admin' : 'user',
      emailVerified: Boolean(r.email_verified),
      createdAt: String(r.created_at),
      lastLoginAt: String(r.last_login_at),
    };
  }

  async function listUsers(): Promise<
    Array<UserAccountSummary & { entitlements: ProductEntitlement[] }>
  > {
    await init();
    const pg = usePg();
    let users: UserAccountSummary[] = [];
    let ents: ProductEntitlement[] = [];

    if (pg) {
      const uRes = await pg.query<Record<string, unknown>>(
        'SELECT uid, email, display_name, role, email_verified, created_at, last_login_at FROM public.user_accounts ORDER BY last_login_at DESC LIMIT 200'
      );
      users = uRes.rows.map((r) => ({
        uid: String(r.uid),
        email: String(r.email),
        displayName: String(r.display_name),
        role: r.role === 'admin' ? ('admin' as const) : ('user' as const),
        emailVerified: Boolean(r.email_verified),
        createdAt: isoRequired(r.created_at),
        lastLoginAt: isoRequired(r.last_login_at),
      }));
      const eRes = await pg.query<Record<string, unknown>>(
        'SELECT id, uid, email, product_id, status, source, promo_id, granted_by, granted_at, expires_at, revoked_at FROM public.product_entitlements'
      );
      ents = eRes.rows.map((r) => ({
        id: String(r.id),
        uid: String(r.uid),
        email: String(r.email),
        productId: String(r.product_id) as EcosystemProductId,
        status: String(r.status) as ProductEntitlement['status'],
        source: String(r.source) as ProductEntitlement['source'],
        promoId: r.promo_id ? String(r.promo_id) : null,
        grantedBy: r.granted_by ? String(r.granted_by) : null,
        grantedAt: isoRequired(r.granted_at),
        expiresAt: isoOrNull(r.expires_at),
        revokedAt: isoOrNull(r.revoked_at),
      }));
    } else {
      const uRows = sqliteDb
        .prepare(
          'SELECT uid, email, display_name, role, email_verified, created_at, last_login_at FROM user_accounts ORDER BY last_login_at DESC LIMIT 200'
        )
        .all() as Array<Record<string, unknown>>;
      users = uRows.map((r) => ({
        uid: String(r.uid),
        email: String(r.email),
        displayName: String(r.display_name),
        role: r.role === 'admin' ? ('admin' as const) : ('user' as const),
        emailVerified: Boolean(r.email_verified),
        createdAt: String(r.created_at),
        lastLoginAt: String(r.last_login_at),
      }));
      const eRows = sqliteDb
        .prepare(
          'SELECT id, uid, email, product_id, status, source, promo_id, granted_by, granted_at, expires_at, revoked_at FROM product_entitlements'
        )
        .all() as Array<Record<string, unknown>>;
      ents = eRows.map((r) => ({
        id: String(r.id),
        uid: String(r.uid),
        email: String(r.email),
        productId: String(r.product_id) as EcosystemProductId,
        status: String(r.status) as ProductEntitlement['status'],
        source: String(r.source) as ProductEntitlement['source'],
        promoId: r.promo_id ? String(r.promo_id) : null,
        grantedBy: r.granted_by ? String(r.granted_by) : null,
        grantedAt: String(r.granted_at),
        expiresAt: r.expires_at ? String(r.expires_at) : null,
        revokedAt: r.revoked_at ? String(r.revoked_at) : null,
      }));
    }

    const byUid = new Map<string, ProductEntitlement[]>();
    for (const ent of ents) {
      const list = byUid.get(ent.uid) || [];
      list.push(ent);
      byUid.set(ent.uid, list);
    }
    return users.map((u) => ({
      ...u,
      entitlements: byUid.get(u.uid) || [],
    }));
  }

  async function setUserRole(uid: string, role: 'user' | 'admin'): Promise<UserAccountSummary | null> {
    await init();
    const pg = usePg();
    if (pg) {
      await pg.query('UPDATE public.user_accounts SET role = $1 WHERE uid = $2', [role, uid]);
    } else {
      sqliteDb.prepare('UPDATE user_accounts SET role = ? WHERE uid = ?').run(role, uid);
    }
    return getUserAccount(uid);
  }

  async function getUserEntitlements(uid: string, email: string): Promise<ProductEntitlement[]> {
    await init();
    const pg = usePg();
    const nowMs = Date.now();
    let stored: ProductEntitlement[] = [];

    if (pg) {
      const res = await pg.query<Record<string, unknown>>(
        'SELECT id, uid, email, product_id, status, source, promo_id, granted_by, granted_at, expires_at, revoked_at FROM public.product_entitlements WHERE uid = $1',
        [uid]
      );
      stored = res.rows.map((r) => {
        const exp = isoOrNull(r.expires_at);
        const rev = isoOrNull(r.revoked_at);
        const rawStatus = String(r.status);
        const computedStatus: ProductEntitlement['status'] = rev
          ? 'revoked'
          : exp && Date.parse(exp) <= nowMs
            ? 'expired'
            : rawStatus === 'revoked'
              ? 'revoked'
              : 'active';
        return {
          id: String(r.id),
          uid: String(r.uid),
          email: String(r.email),
          productId: String(r.product_id) as EcosystemProductId,
          status: computedStatus,
          source: String(r.source) as ProductEntitlement['source'],
          promoId: r.promo_id ? String(r.promo_id) : null,
          grantedBy: r.granted_by ? String(r.granted_by) : null,
          grantedAt: isoRequired(r.granted_at),
          expiresAt: exp,
          revokedAt: rev,
        };
      });
    } else {
      const rows = sqliteDb
        .prepare(
          'SELECT id, uid, email, product_id, status, source, promo_id, granted_by, granted_at, expires_at, revoked_at FROM product_entitlements WHERE uid = ?'
        )
        .all(uid) as Array<Record<string, unknown>>;
      stored = rows.map((r) => {
        const exp = r.expires_at ? String(r.expires_at) : null;
        const rev = r.revoked_at ? String(r.revoked_at) : null;
        const rawStatus = String(r.status);
        const computedStatus: ProductEntitlement['status'] = rev
          ? 'revoked'
          : exp && Date.parse(exp) <= nowMs
            ? 'expired'
            : rawStatus === 'revoked'
              ? 'revoked'
              : 'active';
        return {
          id: String(r.id),
          uid: String(r.uid),
          email: String(r.email),
          productId: String(r.product_id) as EcosystemProductId,
          status: computedStatus,
          source: String(r.source) as ProductEntitlement['source'],
          promoId: r.promo_id ? String(r.promo_id) : null,
          grantedBy: r.granted_by ? String(r.granted_by) : null,
          grantedAt: String(r.granted_at),
          expiresAt: exp,
          revokedAt: rev,
        };
      });
    }

    const byProduct = new Map<EcosystemProductId, ProductEntitlement>();
    for (const ent of stored) {
      byProduct.set(ent.productId, ent);
    }

    // Check active ONEKEY single-use coupon redemption for onekey entitlement
    let onekeyCoupon = null;
    try {
      onekeyCoupon = pg
        ? await getPostgresOsCouponRedemption(uid, pg)
        : getOsCouponRedemption(sqliteDb, uid);
    } catch {
      onekeyCoupon = null;
    }

    if (onekeyCoupon && byProduct.get('onekey')?.status !== 'revoked') {
      byProduct.set('onekey', {
        id: onekeyCoupon.id,
        uid,
        email: onekeyCoupon.email || email,
        productId: 'onekey',
        status: 'active',
        source: 'onekey_coupon',
        promoId: onekeyCoupon.couponId,
        grantedBy: 'ONEKEY Promo Code',
        grantedAt: onekeyCoupon.redeemedAt,
        expiresAt: null,
        revokedAt: null,
      });
    }

    // CAPITAL and RIVALRI default to standard account_free unless explicitly granted or revoked by admin
    for (const prod of ['capital', 'rivalri'] as const) {
      if (!byProduct.has(prod)) {
        byProduct.set(prod, {
          id: `default_${prod}_${uid}`,
          uid,
          email,
          productId: prod,
          status: 'active',
          source: 'account_free',
          promoId: null,
          grantedBy: 'IRNIX Account',
          grantedAt: new Date().toISOString(),
          expiresAt: null,
          revokedAt: null,
        });
      }
    }

    return ECOSYSTEM_PRODUCTS.map((p) => byProduct.get(p)).filter(
      (x): x is ProductEntitlement => Boolean(x)
    );
  }

  async function setProductEntitlement(input: {
    uid: string;
    email: string;
    productId: EcosystemProductId;
    status: 'active' | 'revoked';
    source: ProductEntitlement['source'];
    promoId?: string | null;
    grantedBy: string;
    expiresAt?: string | null;
  }): Promise<ProductEntitlement> {
    await init();
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    const revokedAt = input.status === 'revoked' ? now : null;
    const expiresAt = input.expiresAt || null;
    const pg = usePg();

    if (pg) {
      await pg.query(
        `INSERT INTO public.product_entitlements (id, uid, email, product_id, status, source, promo_id, granted_by, granted_at, expires_at, revoked_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         ON CONFLICT (uid, product_id) DO UPDATE SET
           email = EXCLUDED.email,
           status = EXCLUDED.status,
           source = EXCLUDED.source,
           promo_id = EXCLUDED.promo_id,
           granted_by = EXCLUDED.granted_by,
           granted_at = EXCLUDED.granted_at,
           expires_at = EXCLUDED.expires_at,
           revoked_at = EXCLUDED.revoked_at`,
        [
          id,
          input.uid,
          input.email,
          input.productId,
          input.status,
          input.source,
          input.promoId || null,
          input.grantedBy,
          now,
          expiresAt,
          revokedAt,
        ]
      );
      const res = await pg.query<Record<string, unknown>>(
        'SELECT id, uid, email, product_id, status, source, promo_id, granted_by, granted_at, expires_at, revoked_at FROM public.product_entitlements WHERE uid = $1 AND product_id = $2',
        [input.uid, input.productId]
      );
      const r = res.rows[0];
      return {
        id: String(r.id),
        uid: String(r.uid),
        email: String(r.email),
        productId: String(r.product_id) as EcosystemProductId,
        status: String(r.status) as ProductEntitlement['status'],
        source: String(r.source) as ProductEntitlement['source'],
        promoId: r.promo_id ? String(r.promo_id) : null,
        grantedBy: r.granted_by ? String(r.granted_by) : null,
        grantedAt: isoRequired(r.granted_at),
        expiresAt: isoOrNull(r.expires_at),
        revokedAt: isoOrNull(r.revoked_at),
      };
    }

    sqliteDb
      .prepare(
        `INSERT INTO product_entitlements (id, uid, email, product_id, status, source, promo_id, granted_by, granted_at, expires_at, revoked_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(uid, product_id) DO UPDATE SET
           email = excluded.email,
           status = excluded.status,
           source = excluded.source,
           promo_id = excluded.promo_id,
           granted_by = excluded.granted_by,
           granted_at = excluded.granted_at,
           expires_at = excluded.expires_at,
           revoked_at = excluded.revoked_at`
      )
      .run(
        id,
        input.uid,
        input.email,
        input.productId,
        input.status,
        input.source,
        input.promoId || null,
        input.grantedBy,
        now,
        expiresAt,
        revokedAt
      );
    const r = sqliteDb
      .prepare(
        'SELECT id, uid, email, product_id, status, source, promo_id, granted_by, granted_at, expires_at, revoked_at FROM product_entitlements WHERE uid = ? AND product_id = ?'
      )
      .get(input.uid, input.productId) as Record<string, unknown>;
    return {
      id: String(r.id),
      uid: String(r.uid),
      email: String(r.email),
      productId: String(r.product_id) as EcosystemProductId,
      status: String(r.status) as ProductEntitlement['status'],
      source: String(r.source) as ProductEntitlement['source'],
      promoId: r.promo_id ? String(r.promo_id) : null,
      grantedBy: r.granted_by ? String(r.granted_by) : null,
      grantedAt: String(r.granted_at),
      expiresAt: r.expires_at ? String(r.expires_at) : null,
      revokedAt: r.revoked_at ? String(r.revoked_at) : null,
    };
  }

  async function createProductPromos(input: {
    count: number;
    productScope: 'all' | EcosystemProductId;
    label?: string;
    maxRedemptions?: number;
    expiresAt?: string | null;
    createdBy: string;
    now?: Date;
  }): Promise<Array<{ id: string; code: string; productScope: 'all' | EcosystemProductId; maxRedemptions: number; expiresAt: string | null }>> {
    await init();
    const now = input.now || new Date();
    const count = Number(input.count || 1);
    const maxRedemptions = Number(input.maxRedemptions || 1);
    if (!Number.isInteger(count) || count < 1 || count > 50) {
      throw new Error('Promo count must be an integer between 1 and 50.');
    }
    if (!Number.isInteger(maxRedemptions) || maxRedemptions < 1 || maxRedemptions > 10000) {
      throw new Error('Max redemptions must be between 1 and 10,000.');
    }
    const expiresAt = input.expiresAt?.trim() ? input.expiresAt.trim() : null;
    if (expiresAt) {
      const parsed = Date.parse(expiresAt);
      if (!Number.isFinite(parsed) || parsed <= now.getTime()) {
        throw new Error('Promo expiry must be a valid future date.');
      }
    }
    const scope =
      input.productScope === 'capital' ||
      input.productScope === 'rivalri' ||
      input.productScope === 'onekey' ||
      input.productScope === 'all'
        ? input.productScope
        : 'all';
    const label = (input.label || '').trim().slice(0, 120);
    const created: Array<{
      id: string;
      code: string;
      productScope: 'all' | EcosystemProductId;
      maxRedemptions: number;
      expiresAt: string | null;
    }> = [];
    const pg = usePg();
    const nowIso = now.toISOString();

    if (pg) {
      const client = await pg.connect();
      try {
        await client.query('BEGIN');
        for (let i = 0; i < count; i += 1) {
          const id = crypto.randomUUID();
          const code = makeCouponCode();
          await client.query(
            `INSERT INTO public.product_promo_codes (id, code_hash, product_scope, label, max_redemptions, redemption_count, created_by, created_at, expires_at)
             VALUES ($1, $2, $3, $4, $5, 0, $6, $7, $8)`,
            [id, hashCouponCode(code), scope, label, maxRedemptions, input.createdBy, nowIso, expiresAt]
          );
          created.push({ id, code, productScope: scope, maxRedemptions, expiresAt });
        }
        await client.query('COMMIT');
        return created;
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    }

    sqliteDb.exec('BEGIN IMMEDIATE');
    try {
      const stmt = sqliteDb.prepare(
        `INSERT INTO product_promo_codes (id, code_hash, product_scope, label, max_redemptions, redemption_count, created_by, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)`
      );
      for (let i = 0; i < count; i += 1) {
        const id = crypto.randomUUID();
        const code = makeCouponCode();
        stmt.run(id, hashCouponCode(code), scope, label, maxRedemptions, input.createdBy, nowIso, expiresAt);
        created.push({ id, code, productScope: scope, maxRedemptions, expiresAt });
      }
      sqliteDb.exec('COMMIT');
      return created;
    } catch (err) {
      sqliteDb.exec('ROLLBACK');
      throw err;
    }
  }

  async function listProductPromos(): Promise<ProductPromoRecord[]> {
    await init();
    const pg = usePg();
    if (pg) {
      const res = await pg.query<Record<string, unknown>>(
        `SELECT id, product_scope, label, max_redemptions, redemption_count, created_by, created_at, expires_at, revoked_at
         FROM public.product_promo_codes ORDER BY created_at DESC LIMIT 200`
      );
      return res.rows.map((r) => ({
        id: String(r.id),
        productScope: String(r.product_scope) as ProductPromoRecord['productScope'],
        label: String(r.label || ''),
        maxRedemptions: Number(r.max_redemptions || 1),
        redemptionCount: Number(r.redemption_count || 0),
        createdBy: String(r.created_by),
        createdAt: isoRequired(r.created_at),
        expiresAt: isoOrNull(r.expires_at),
        revokedAt: isoOrNull(r.revoked_at),
      }));
    }
    const rows = sqliteDb
      .prepare(
        `SELECT id, product_scope, label, max_redemptions, redemption_count, created_by, created_at, expires_at, revoked_at
         FROM product_promo_codes ORDER BY created_at DESC LIMIT 200`
      )
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      productScope: String(r.product_scope) as ProductPromoRecord['productScope'],
      label: String(r.label || ''),
      maxRedemptions: Number(r.max_redemptions || 1),
      redemptionCount: Number(r.redemption_count || 0),
      createdBy: String(r.created_by),
      createdAt: String(r.created_at),
      expiresAt: r.expires_at ? String(r.expires_at) : null,
      revokedAt: r.revoked_at ? String(r.revoked_at) : null,
    }));
  }

  async function revokeProductPromo(promoId: string): Promise<boolean> {
    await init();
    const now = new Date().toISOString();
    const pg = usePg();
    if (pg) {
      const res = await pg.query(
        'UPDATE public.product_promo_codes SET revoked_at = $1 WHERE id = $2 AND revoked_at IS NULL RETURNING id',
        [now, promoId]
      );
      return (res.rowCount ?? res.rows.length) === 1;
    }
    const res = sqliteDb
      .prepare('UPDATE product_promo_codes SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL')
      .run(now, promoId);
    return Number(res.changes) === 1;
  }

  async function redeemEcosystemPromo(input: {
    uid: string;
    email: string;
    code: string;
    targetProduct?: EcosystemProductId;
    now?: Date;
  }): Promise<EcosystemPromoRedeemResult | EcosystemPromoFailure> {
    await init();
    const now = input.now || new Date();
    const normalized = normalizeCouponCode(input.code);
    if (!isValidCouponCodeFormat(normalized)) {
      return { ok: false, reason: 'invalid', message: 'Invalid promo code format.' };
    }
    const codeHash = hashCouponCode(normalized);
    const pg = usePg();

    // 1. Check product_promo_codes first
    if (pg) {
      const client = await pg.connect();
      try {
        await client.query('BEGIN');
        const promoRes = await client.query<{
          id: string;
          product_scope: 'all' | EcosystemProductId;
          max_redemptions: number;
          redemption_count: number;
          expires_at: Date | string | null;
          revoked_at: Date | string | null;
        }>(
          'SELECT id, product_scope, max_redemptions, redemption_count, expires_at, revoked_at FROM public.product_promo_codes WHERE code_hash = $1 FOR UPDATE',
          [codeHash]
        );
        const promo = promoRes.rows[0];
        if (promo) {
          if (promo.revoked_at) {
            await client.query('ROLLBACK');
            return { ok: false, reason: 'revoked', message: 'This promo code has been revoked.' };
          }
          if (promo.expires_at && new Date(promo.expires_at).getTime() <= now.getTime()) {
            await client.query('ROLLBACK');
            return { ok: false, reason: 'expired', message: 'This promo code has expired.' };
          }
          if (input.targetProduct && promo.product_scope !== 'all' && promo.product_scope !== input.targetProduct) {
            await client.query('ROLLBACK');
            return {
              ok: false,
              reason: 'scope_mismatch',
              message: `This promo code applies only to ${promo.product_scope.toUpperCase()}.`,
            };
          }
          const dup = await client.query(
            'SELECT id FROM public.product_promo_redemptions WHERE promo_id = $1 AND uid = $2',
            [promo.id, input.uid]
          );
          if ((dup.rowCount ?? dup.rows.length) > 0) {
            await client.query('ROLLBACK');
            return {
              ok: false,
              reason: 'account_already_redeemed',
              message: 'Your IRNIX account has already redeemed this promo code.',
            };
          }
          if (Number(promo.redemption_count) >= Number(promo.max_redemptions)) {
            await client.query('ROLLBACK');
            return {
              ok: false,
              reason: 'limit_reached',
              message: 'This promo code has reached its redemption limit.',
            };
          }
          const nowIso = now.toISOString();
          await client.query(
            'UPDATE public.product_promo_codes SET redemption_count = redemption_count + 1 WHERE id = $1',
            [promo.id]
          );
          await client.query(
            'INSERT INTO public.product_promo_redemptions (id, promo_id, uid, email, product_scope, redeemed_at) VALUES ($1, $2, $3, $4, $5, $6)',
            [crypto.randomUUID(), promo.id, input.uid, input.email, promo.product_scope, nowIso]
          );
          await client.query('COMMIT');
          const targets: EcosystemProductId[] =
            promo.product_scope === 'all' ? ECOSYSTEM_PRODUCTS : [promo.product_scope];
          const granted: ProductEntitlement[] = [];
          for (const prod of targets) {
            granted.push(
              await setProductEntitlement({
                uid: input.uid,
                email: input.email,
                productId: prod,
                status: 'active',
                source: 'promo_code',
                promoId: promo.id,
                grantedBy: 'IRNIX Promo',
                expiresAt: isoOrNull(promo.expires_at),
              })
            );
          }
          return { ok: true, source: 'product_promo', entitlements: granted };
        }
        await client.query('ROLLBACK');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    } else {
      const promo = sqliteDb
        .prepare(
          'SELECT id, product_scope, max_redemptions, redemption_count, expires_at, revoked_at FROM product_promo_codes WHERE code_hash = ?'
        )
        .get(codeHash) as
        | {
            id: string;
            product_scope: 'all' | EcosystemProductId;
            max_redemptions: number;
            redemption_count: number;
            expires_at: string | null;
            revoked_at: string | null;
          }
        | undefined;
      if (promo) {
        if (promo.revoked_at) {
          return { ok: false, reason: 'revoked', message: 'This promo code has been revoked.' };
        }
        if (promo.expires_at && Date.parse(promo.expires_at) <= now.getTime()) {
          return { ok: false, reason: 'expired', message: 'This promo code has expired.' };
        }
        if (input.targetProduct && promo.product_scope !== 'all' && promo.product_scope !== input.targetProduct) {
          return {
            ok: false,
            reason: 'scope_mismatch',
            message: `This promo code applies only to ${promo.product_scope.toUpperCase()}.`,
          };
        }
        sqliteDb.exec('BEGIN IMMEDIATE');
        try {
          const dup = sqliteDb
            .prepare('SELECT id FROM product_promo_redemptions WHERE promo_id = ? AND uid = ?')
            .get(promo.id, input.uid) as { id: string } | undefined;
          if (dup) {
            sqliteDb.exec('ROLLBACK');
            return {
              ok: false,
              reason: 'account_already_redeemed',
              message: 'Your IRNIX account has already redeemed this promo code.',
            };
          }
          const latest = sqliteDb
            .prepare('SELECT max_redemptions, redemption_count FROM product_promo_codes WHERE id = ?')
            .get(promo.id) as { max_redemptions: number; redemption_count: number };
          if (latest.redemption_count >= latest.max_redemptions) {
            sqliteDb.exec('ROLLBACK');
            return {
              ok: false,
              reason: 'limit_reached',
              message: 'This promo code has reached its redemption limit.',
            };
          }
          const nowIso = now.toISOString();
          sqliteDb
            .prepare('UPDATE product_promo_codes SET redemption_count = redemption_count + 1 WHERE id = ?')
            .run(promo.id);
          sqliteDb
            .prepare(
              'INSERT INTO product_promo_redemptions (id, promo_id, uid, email, product_scope, redeemed_at) VALUES (?, ?, ?, ?, ?, ?)'
            )
            .run(crypto.randomUUID(), promo.id, input.uid, input.email, promo.product_scope, nowIso);
          sqliteDb.exec('COMMIT');
        } catch (err) {
          sqliteDb.exec('ROLLBACK');
          throw err;
        }
        const targets: EcosystemProductId[] =
          promo.product_scope === 'all' ? ECOSYSTEM_PRODUCTS : [promo.product_scope];
        const granted: ProductEntitlement[] = [];
        for (const prod of targets) {
          granted.push(
            await setProductEntitlement({
              uid: input.uid,
              email: input.email,
              productId: prod,
              status: 'active',
              source: 'promo_code',
              promoId: promo.id,
              grantedBy: 'IRNIX Promo',
              expiresAt: promo.expires_at,
            })
          );
        }
        return { ok: true, source: 'product_promo', entitlements: granted };
      }
    }

    // 2. Fallback to ONEKEY os_coupons single-use code table if scope allows ONEKEY
    if (input.targetProduct && input.targetProduct !== 'onekey') {
      return {
        ok: false,
        reason: 'invalid',
        message: 'Invalid promo code for this product.',
      };
    }

    const osRes = pg
      ? await redeemPostgresCoupon(pg, input.uid, input.email, normalized, now)
      : redeemOsCoupon(sqliteDb, input.uid, input.email, normalized, now);

    if (osRes.ok) {
      const ent = await setProductEntitlement({
        uid: input.uid,
        email: input.email,
        productId: 'onekey',
        status: 'active',
        source: 'onekey_coupon',
        promoId: osRes.redemption.couponId,
        grantedBy: 'ONEKEY Promo Code',
      });
      return { ok: true, source: 'onekey_coupon', entitlements: [ent] };
    }

    const messageMap: Record<CouponFailure, string> = {
      account_already_redeemed: 'This IRNIX account has already redeemed a ONEKEY promo code.',
      already_used: 'This promo code has already been used.',
      expired: 'This promo code has expired.',
      revoked: 'This promo code has been revoked.',
      invalid: 'Invalid promo code. Check the characters and try again.',
    };
    return {
      ok: false,
      reason: osRes.reason,
      message: messageMap[osRes.reason],
    };
  }

  async function recordDownload(input: {
    uid: string;
    email: string;
    productId: EcosystemProductId;
    version: string;
    artifactName: string;
    downloadUrl: string;
    platform: string;
  }): Promise<DownloadHistoryItem> {
    await init();
    const item: DownloadHistoryItem = {
      id: crypto.randomUUID(),
      uid: input.uid,
      email: input.email,
      productId: input.productId,
      version: input.version.trim().slice(0, 32) || '1.0.0',
      artifactName: input.artifactName.trim().slice(0, 120) || input.productId,
      downloadUrl: input.downloadUrl.trim().slice(0, 500),
      platform: input.platform.trim().slice(0, 64) || 'unknown',
      createdAt: new Date().toISOString(),
    };
    const pg = usePg();
    if (pg) {
      await pg.query(
        `INSERT INTO public.download_history (id, uid, email, product_id, version, artifact_name, download_url, platform, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          item.id,
          item.uid,
          item.email,
          item.productId,
          item.version,
          item.artifactName,
          item.downloadUrl,
          item.platform,
          item.createdAt,
        ]
      );
      return item;
    }
    sqliteDb
      .prepare(
        `INSERT INTO download_history (id, uid, email, product_id, version, artifact_name, download_url, platform, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        item.id,
        item.uid,
        item.email,
        item.productId,
        item.version,
        item.artifactName,
        item.downloadUrl,
        item.platform,
        item.createdAt
      );
    return item;
  }

  async function listDownloadsForUser(uid: string, limit = 50): Promise<DownloadHistoryItem[]> {
    await init();
    const pg = usePg();
    if (pg) {
      const res = await pg.query<Record<string, unknown>>(
        `SELECT id, uid, email, product_id, version, artifact_name, download_url, platform, created_at
         FROM public.download_history WHERE uid = $1 ORDER BY created_at DESC LIMIT $2`,
        [uid, limit]
      );
      return res.rows.map((r) => ({
        id: String(r.id),
        uid: String(r.uid),
        email: String(r.email),
        productId: String(r.product_id) as EcosystemProductId,
        version: String(r.version),
        artifactName: String(r.artifact_name),
        downloadUrl: String(r.download_url),
        platform: String(r.platform),
        createdAt: isoRequired(r.created_at),
      }));
    }
    const rows = sqliteDb
      .prepare(
        `SELECT id, uid, email, product_id, version, artifact_name, download_url, platform, created_at
         FROM download_history WHERE uid = ? ORDER BY created_at DESC LIMIT ?`
      )
      .all(uid, limit) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      uid: String(r.uid),
      email: String(r.email),
      productId: String(r.product_id) as EcosystemProductId,
      version: String(r.version),
      artifactName: String(r.artifact_name),
      downloadUrl: String(r.download_url),
      platform: String(r.platform),
      createdAt: String(r.created_at),
    }));
  }

  async function getReleaseCatalog(): Promise<CatalogReleaseEntry[]> {
    await init();
    const dist = opts.getDistributionConfig();
    const defaults = defaultReleaseEntries(dist);
    const pg = usePg();
    let storedRows: Array<Record<string, unknown>> = [];

    if (pg) {
      const res = await pg.query<Record<string, unknown>>(
        'SELECT product_id, version, build_number, release_date, platform, file_size, changelog, sha256, download_url, updated_at, updated_by FROM public.product_releases'
      );
      storedRows = res.rows;
    } else {
      storedRows = sqliteDb
        .prepare(
          'SELECT product_id, version, build_number, release_date, platform, file_size, changelog, sha256, download_url, updated_at, updated_by FROM product_releases'
        )
        .all() as Array<Record<string, unknown>>;
    }

    for (const r of storedRows) {
      const pid = String(r.product_id) as EcosystemProductId;
      if (!defaults[pid]) continue;
      const base = defaults[pid];
      const downloadUrl = String(r.download_url ?? base.downloadUrl);
      const sha256 = String(r.sha256 ?? base.sha256);
      defaults[pid] = {
        ...base,
        version: String(r.version || base.version),
        buildNumber: String(r.build_number || base.buildNumber),
        releaseDate: String(r.release_date || base.releaseDate),
        platform: String(r.platform || base.platform),
        fileSize: String(r.file_size || base.fileSize),
        changelog: String(r.changelog || base.changelog),
        sha256,
        downloadUrl,
        downloadStatus: resolveReleaseDownloadStatus(pid, downloadUrl, sha256),
        updatedAt: isoOrNull(r.updated_at),
        updatedBy: r.updated_by ? String(r.updated_by) : null,
      };
    }

    return ECOSYSTEM_PRODUCTS.map((id) => defaults[id]);
  }

  async function updateProductRelease(
    productId: EcosystemProductId,
    patch: Partial<{
      version: string;
      buildNumber: string;
      releaseDate: string;
      platform: string;
      fileSize: string;
      changelog: string;
      sha256: string;
      downloadUrl: string;
    }>,
    updatedBy: string
  ): Promise<CatalogReleaseEntry> {
    await init();
    const currentCatalog = await getReleaseCatalog();
    const cur = currentCatalog.find((c) => c.productId === productId);
    if (!cur) throw new Error('Unknown ecosystem product.');

    const downloadUrl =
      patch.downloadUrl !== undefined
        ? validateHttpsReleaseUrlOrEmpty(patch.downloadUrl, `${cur.productName} Download URL`)
        : cur.downloadUrl;
    const sha256 =
      patch.sha256 !== undefined
        ? validateSha256HexOrEmpty(patch.sha256, `${cur.productName} SHA-256`)
        : cur.sha256;
    const version = (patch.version ?? cur.version).trim().slice(0, 32) || cur.version;
    const buildNumber = (patch.buildNumber ?? cur.buildNumber).trim().slice(0, 48) || cur.buildNumber;
    const releaseDate = (patch.releaseDate ?? cur.releaseDate).trim().slice(0, 32) || cur.releaseDate;
    const platform = (patch.platform ?? cur.platform).trim().slice(0, 80) || cur.platform;
    const fileSize = (patch.fileSize ?? cur.fileSize).trim().slice(0, 48);
    const changelog = (patch.changelog ?? cur.changelog).trim().slice(0, 800);
    const now = new Date().toISOString();
    const pg = usePg();

    if (pg) {
      await pg.query(
        `INSERT INTO public.product_releases (product_id, version, build_number, release_date, platform, file_size, changelog, sha256, download_url, updated_at, updated_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         ON CONFLICT (product_id) DO UPDATE SET
           version = EXCLUDED.version,
           build_number = EXCLUDED.build_number,
           release_date = EXCLUDED.release_date,
           platform = EXCLUDED.platform,
           file_size = EXCLUDED.file_size,
           changelog = EXCLUDED.changelog,
           sha256 = EXCLUDED.sha256,
           download_url = EXCLUDED.download_url,
           updated_at = EXCLUDED.updated_at,
           updated_by = EXCLUDED.updated_by`,
        [productId, version, buildNumber, releaseDate, platform, fileSize, changelog, sha256, downloadUrl, now, updatedBy]
      );
    } else {
      sqliteDb
        .prepare(
          `INSERT INTO product_releases (product_id, version, build_number, release_date, platform, file_size, changelog, sha256, download_url, updated_at, updated_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(product_id) DO UPDATE SET
             version = excluded.version,
             build_number = excluded.build_number,
             release_date = excluded.release_date,
             platform = excluded.platform,
             file_size = excluded.file_size,
             changelog = excluded.changelog,
             sha256 = excluded.sha256,
             download_url = excluded.download_url,
             updated_at = excluded.updated_at,
             updated_by = excluded.updated_by`
        )
        .run(productId, version, buildNumber, releaseDate, platform, fileSize, changelog, sha256, downloadUrl, now, updatedBy);
    }

    // Keep legacy /api/distribution/config in sync for CAPITAL & RIVALRI clients
    if (productId === 'capital') {
      opts.saveDistributionConfig(
        {
          capitalExeUrl: downloadUrl,
          capitalVersion: version,
          capitalSizeLabel: fileSize,
          capitalSha256: sha256,
          capitalReleaseNotes: changelog,
        },
        updatedBy
      );
    } else if (productId === 'rivalri') {
      opts.saveDistributionConfig(
        {
          rivalriApkUrl: downloadUrl,
          rivalriVersion: version,
          rivalriSizeLabel: fileSize,
          rivalriSha256: sha256,
          rivalriReleaseNotes: changelog,
        },
        updatedBy
      );
    }

    const updatedCatalog = await getReleaseCatalog();
    return updatedCatalog.find((c) => c.productId === productId)!;
  }

  async function getAdminOverview(): Promise<AdminOverviewData> {
    await init();
    const pg = usePg();
    const devStats = opts.listDevicesStats();

    if (pg) {
      const [uRes, eRes, dRes, pRes, osCoupons] = await Promise.all([
        pg.query<{ cnt: string | number }>('SELECT COUNT(*) AS cnt FROM public.user_accounts'),
        pg.query<{ cnt: string | number }>("SELECT COUNT(*) AS cnt FROM public.product_entitlements WHERE status = 'active'"),
        pg.query<{ cnt: string | number }>('SELECT COUNT(*) AS cnt FROM public.download_history'),
        pg.query<{ cnt: string | number }>('SELECT COUNT(*) AS cnt FROM public.product_promo_codes'),
        listPostgresCoupons(pg),
      ]);
      return {
        storageBackend: 'neon_postgres',
        totalUsers: Number(uRes.rows[0]?.cnt || 0),
        activeEntitlements: Number(eRes.rows[0]?.cnt || 0),
        totalDownloads: Number(dRes.rows[0]?.cnt || 0),
        onekeyCouponsTotal: osCoupons.length,
        onekeyCouponsRedeemed: osCoupons.filter((c) => Boolean(c.redeemedAt)).length,
        productPromosTotal: Number(pRes.rows[0]?.cnt || 0),
        connectedDevicesTotal: devStats.total,
        onlineDevicesTotal: devStats.online,
      };
    }

    const totalUsers = (sqliteDb.prepare('SELECT COUNT(*) AS cnt FROM user_accounts').get() as { cnt: number }).cnt;
    const activeEntitlements = (
      sqliteDb.prepare("SELECT COUNT(*) AS cnt FROM product_entitlements WHERE status = 'active'").get() as {
        cnt: number;
      }
    ).cnt;
    const totalDownloads = (sqliteDb.prepare('SELECT COUNT(*) AS cnt FROM download_history').get() as { cnt: number }).cnt;
    const productPromosTotal = (
      sqliteDb.prepare('SELECT COUNT(*) AS cnt FROM product_promo_codes').get() as { cnt: number }
    ).cnt;
    const osCoupons = listOsCoupons(sqliteDb);
    return {
      storageBackend: 'sqlite',
      totalUsers,
      activeEntitlements,
      totalDownloads,
      onekeyCouponsTotal: osCoupons.length,
      onekeyCouponsRedeemed: osCoupons.filter((c) => Boolean(c.redeemedAt)).length,
      productPromosTotal,
      connectedDevicesTotal: devStats.total,
      onlineDevicesTotal: devStats.online,
    };
  }

  return {
    init,
    upsertUserAccount,
    getUserAccount,
    listUsers,
    setUserRole,
    getUserEntitlements,
    setProductEntitlement,
    createProductPromos,
    listProductPromos,
    revokeProductPromo,
    redeemEcosystemPromo,
    recordDownload,
    listDownloadsForUser,
    getReleaseCatalog,
    updateProductRelease,
    getAdminOverview,
  };
}
