import crypto from 'node:crypto';
import type { Request } from 'express';
import firebasePublicCfg from '../../firebase-applet-config.json' with { type: 'json' };

export interface VerifiedFirebaseUser {
  uid: string;
  email: string | null;
  displayName?: string | null;
  emailVerified: boolean;
}

export interface RequestAuthUser extends VerifiedFirebaseUser {
  via: 'firebase' | 'local_studio';
}

interface CacheEntry {
  user: VerifiedFirebaseUser | null;
  expiresAt: number;
}

const TOKEN_CACHE_TTL_MS = 60_000;
const NEGATIVE_CACHE_TTL_MS = 5_000;
const MAX_CACHE_ENTRIES = 500;
const verifiedTokenCache = new Map<string, CacheEntry>();

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function clearFirebaseTokenCache(): void {
  verifiedTokenCache.clear();
}

export function isLoopbackIp(ipRaw: string): boolean {
  const ip = ipRaw.replace(/^::ffff:/, '').trim();
  return ip === '127.0.0.1' || ip === '::1' || ip === 'localhost';
}

export function isLoopbackRequest(req: Request): boolean {
  const clientIp = (req.ip || req.socket?.remoteAddress || '').replace(/^::ffff:/, '').trim();
  const socketAddr = (req.socket?.remoteAddress || '').replace(/^::ffff:/, '').trim();
  const isSocketLoopback = socketAddr === '127.0.0.1' || socketAddr === '::1';
  const hostHeader = String(req.headers.host || '').toLowerCase().split(':')[0].trim();
  const forwardedHost = String(req.headers['x-forwarded-host'] || '').toLowerCase().split(',')[0].split(':')[0].trim();
  if (forwardedHost && forwardedHost !== 'localhost' && forwardedHost !== '127.0.0.1') {
    return false;
  }
  return isSocketLoopback && isLoopbackIp(clientIp) && (hostHeader === 'localhost' || hostHeader === '127.0.0.1');
}

export async function verifyFirebaseIdToken(
  token: string,
  options: { skipCache?: boolean } = {}
): Promise<VerifiedFirebaseUser | null> {
  const apiKey = (process.env.FIREBASE_WEB_API_KEY || firebasePublicCfg.apiKey || '').trim();
  const cleanToken = (token || '').trim();
  if (!cleanToken || cleanToken.length < 40 || !apiKey) {
    return null;
  }

  const cacheKey = hashToken(cleanToken);
  const now = Date.now();
  if (!options.skipCache) {
    const cached = verifiedTokenCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return cached.user;
    }
  }

  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: cleanToken }),
        signal: AbortSignal.timeout(8000),
      }
    );

    if (!resp.ok) {
      if (verifiedTokenCache.size >= MAX_CACHE_ENTRIES) verifiedTokenCache.clear();
      verifiedTokenCache.set(cacheKey, { user: null, expiresAt: now + NEGATIVE_CACHE_TTL_MS });
      return null;
    }

    const json = (await resp.json()) as {
      users?: Array<{
        localId?: string;
        email?: string;
        displayName?: string;
        emailVerified?: boolean;
        disabled?: boolean;
      }>;
    };
    const u = json.users?.[0];
    if (!u?.localId || u.disabled) {
      return null;
    }

    const verified: VerifiedFirebaseUser = {
      uid: u.localId,
      email: u.email || null,
      displayName: u.displayName || (u.email ? u.email.split('@')[0] : 'IRNIX User'),
      emailVerified: Boolean(u.emailVerified),
    };

    if (verifiedTokenCache.size >= MAX_CACHE_ENTRIES) {
      verifiedTokenCache.clear();
    }
    verifiedTokenCache.set(cacheKey, { user: verified, expiresAt: now + TOKEN_CACHE_TTL_MS });
    return verified;
  } catch {
    return null;
  }
}

export async function resolveRequestFirebaseUser(req: Request): Promise<RequestAuthUser | null> {
  const authHeader = String(req.headers.authorization || '');
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

  if (bearer.length >= 40) {
    const fb = await verifyFirebaseIdToken(bearer);
    if (fb?.uid) {
      return {
        ...fb,
        via: 'firebase',
      };
    }
  }

  if (isLoopbackRequest(req)) {
    const studioUid = String(req.headers['x-irnix-studio-uid'] || '').trim() || 'local-studio-owner';
    const studioEmail = String(req.headers['x-irnix-studio-email'] || '').trim() || null;
    return {
      uid: studioUid.slice(0, 128),
      email: studioEmail,
      displayName: studioEmail ? studioEmail.split('@')[0] : 'Local Studio',
      emailVerified: true,
      via: 'local_studio',
    };
  }

  return null;
}
