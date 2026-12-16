import crypto from 'node:crypto';
import type { Request } from 'express';

const DEFAULT_USER_SALT = 'irnix-admin-user-v1';
const DEFAULT_PASS_SALT = 'irnix-admin-pass-v1';
const DEFAULT_USER_SCRYPT_HEX = '17294747a77dab96d8a2d1effb6d85bf8e5410e8789e4f2603fbd8009e96676c';
const DEFAULT_PASS_SCRYPT_HEX = 'f50fdb350c51db7b72602cc304428fb6095fd7318ee14bfcef9b1e9ab686fde5';

const LOCK_TTL_MS = 30 * 60 * 1000;
const MAX_ACTIVE_LOCK_TOKENS = 500;
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const RATE_LIMIT_MAX_ATTEMPTS = 10;

const ephemeralSigningKey = crypto.randomBytes(32);
const activeLockTokens = new Map<string, { actor: string; expiresAtMs: number }>();
const lockAttemptsByIp = new Map<string, { count: number; resetAtMs: number }>();

function getSigningKey(): Buffer {
  const configured = (process.env.IRNIX_ACTIVATION_SECRET || process.env.IRNIX_ADMIN_TOKEN || '').trim();
  if (configured.length >= 16) {
    return crypto.createHash('sha256').update(`irnix-admin-lock:${configured}`, 'utf8').digest();
  }
  return ephemeralSigningKey;
}

function timingSafeHexEqual(aHex: string, bHex: string): boolean {
  const aBuf = Buffer.from(aHex, 'hex');
  const bBuf = Buffer.from(bHex, 'hex');
  if (aBuf.length === 0 || aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}

function timingSafeStringShaEqual(candidate: string, expected: string): boolean {
  const a = crypto.createHash('sha256').update(candidate, 'utf8').digest();
  const b = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

export function verifyAdminLockCredentials(username: string, password: string): boolean {
  const userInput = typeof username === 'string' ? username.trim() : '';
  const passInput = typeof password === 'string' ? password : '';
  if (!userInput || !passInput || userInput.length > 128 || passInput.length > 256) {
    return false;
  }

  const envUser = (process.env.IRNIX_ADMIN_LOCK_USERNAME || '').trim();
  const envPass = process.env.IRNIX_ADMIN_LOCK_PASSWORD || '';
  if (envUser && envPass) {
    const userOk = timingSafeStringShaEqual(userInput, envUser);
    const passOk = timingSafeStringShaEqual(passInput, envPass);
    return userOk && passOk;
  }

  const userDerived = crypto.scryptSync(userInput, DEFAULT_USER_SALT, 32).toString('hex');
  const passDerived = crypto.scryptSync(passInput, DEFAULT_PASS_SALT, 32).toString('hex');
  const userOk = timingSafeHexEqual(userDerived, DEFAULT_USER_SCRYPT_HEX);
  const passOk = timingSafeHexEqual(passDerived, DEFAULT_PASS_SCRYPT_HEX);
  return userOk && passOk;
}

function pruneExpiredTokens(nowMs = Date.now()): void {
  for (const [id, entry] of activeLockTokens.entries()) {
    if (entry.expiresAtMs <= nowMs) {
      activeLockTokens.delete(id);
    }
  }
  if (activeLockTokens.size > MAX_ACTIVE_LOCK_TOKENS) {
    const oldestKey = activeLockTokens.keys().next().value;
    if (oldestKey) activeLockTokens.delete(oldestKey);
  }
}

export function issueAdminLockToken(actor: string, nowMs = Date.now()): {
  token: string;
  expiresAt: string;
  expiresInSeconds: number;
} {
  pruneExpiredTokens(nowMs);
  const tokenId = crypto.randomBytes(18).toString('base64url');
  const expiresAtMs = nowMs + LOCK_TTL_MS;
  const payload = Buffer.from(JSON.stringify({ id: tokenId, actor, exp: expiresAtMs }), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSigningKey()).update(payload).digest('base64url');
  activeLockTokens.set(tokenId, { actor, expiresAtMs });
  return {
    token: `irnx_lk_${payload}.${sig}`,
    expiresAt: new Date(expiresAtMs).toISOString(),
    expiresInSeconds: Math.floor(LOCK_TTL_MS / 1000),
  };
}

export function verifyAdminLockToken(
  rawToken: string | undefined | null,
  actor?: string,
  nowMs = Date.now()
): { valid: boolean; expiresAt: string | null } {
  const token = (rawToken || '').trim();
  if (!token.startsWith('irnx_lk_')) {
    return { valid: false, expiresAt: null };
  }
  const body = token.slice('irnx_lk_'.length);
  const dotIdx = body.indexOf('.');
  if (dotIdx <= 0) {
    return { valid: false, expiresAt: null };
  }
  const payload = body.slice(0, dotIdx);
  const sig = body.slice(dotIdx + 1);
  const expectedSig = crypto.createHmac('sha256', getSigningKey()).update(payload).digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length === 0 || sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return { valid: false, expiresAt: null };
  }

  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      id?: string;
      actor?: string;
      exp?: number;
    };
    if (!parsed.id || !parsed.exp || parsed.exp <= nowMs) {
      return { valid: false, expiresAt: null };
    }
    const stored = activeLockTokens.get(parsed.id);
    if (!stored || stored.expiresAtMs <= nowMs) {
      activeLockTokens.delete(parsed.id);
      return { valid: false, expiresAt: null };
    }
    if (actor && stored.actor !== actor) {
      return { valid: false, expiresAt: null };
    }
    return { valid: true, expiresAt: new Date(stored.expiresAtMs).toISOString() };
  } catch {
    return { valid: false, expiresAt: null };
  }
}

export function revokeAdminLockToken(rawToken: string | undefined | null): boolean {
  const token = (rawToken || '').trim();
  if (!token.startsWith('irnx_lk_')) return false;
  const body = token.slice('irnx_lk_'.length);
  const dotIdx = body.indexOf('.');
  if (dotIdx <= 0) return false;
  try {
    const parsed = JSON.parse(Buffer.from(body.slice(0, dotIdx), 'base64url').toString('utf8')) as { id?: string };
    if (!parsed.id) return false;
    return activeLockTokens.delete(parsed.id);
  } catch {
    return false;
  }
}

export function extractAdminLockToken(req: Request): string {
  const header = req.headers['x-irnix-admin-lock-token'];
  if (Array.isArray(header)) return String(header[0] || '').trim();
  return String(header || '').trim();
}

export function allowAdminLockAttempt(req: Request, nowMs = Date.now()): boolean {
  const ip = String(req.ip || req.socket?.remoteAddress || 'unknown');
  const current = lockAttemptsByIp.get(ip);
  if (!current || current.resetAtMs <= nowMs) {
    lockAttemptsByIp.set(ip, { count: 1, resetAtMs: nowMs + RATE_LIMIT_WINDOW_MS });
    return true;
  }
  if (current.count >= RATE_LIMIT_MAX_ATTEMPTS) {
    return false;
  }
  current.count += 1;
  return true;
}

export function resetAdminLockForTests(): void {
  activeLockTokens.clear();
  lockAttemptsByIp.clear();
}
