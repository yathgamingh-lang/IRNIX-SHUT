import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import firebasePublicCfg from '../../firebase-applet-config.json' with { type: 'json' };
import defaultActivationService, { createActivationService } from './activation.ts';

function isLoopbackIp(ipRaw: string): boolean {
  const ip = ipRaw.replace(/^::ffff:/, '').trim();
  return ip === '127.0.0.1' || ip === '::1' || ip === 'localhost';
}

function getClientIp(req: Request): string {
  const ip = (req.ip || req.socket?.remoteAddress || 'unknown').replace(/^::ffff:/, '');
  return ip;
}

function isHttpsOrLocalhost(req: Request): boolean {
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (proto === 'https' || req.secure) return true;
  const hostHeader = String(req.headers.host || '').toLowerCase();
  const hostOnly = hostHeader.split(':')[0];
  return (
    isLoopbackIp(getClientIp(req)) &&
    (hostOnly === 'localhost' || hostOnly === '127.0.0.1' || hostOnly === '[::1]')
  );
}

function timingSafeEqualsText(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

async function authorizeAdminRequest(req: Request): Promise<{ ok: boolean; email?: string }> {
  const authHeader = String(req.headers.authorization || '');
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

  const adminTokenEnv = (process.env.IRNIX_ADMIN_TOKEN || '').trim();
  if (adminTokenEnv && bearer && timingSafeEqualsText(bearer, adminTokenEnv)) {
    return { ok: true, email: 'admin-token' };
  }

  if (bearer.length >= 40 && firebasePublicCfg.apiKey) {
    try {
      const lookupResp = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebasePublicCfg.apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken: bearer }),
          signal: AbortSignal.timeout(8000),
        }
      );
      if (lookupResp.ok) {
        const json = (await lookupResp.json()) as {
          users?: Array<{ email?: string; emailVerified?: boolean }>;
        };
        const user = json.users?.[0];
        const allowedAdmin = (process.env.IRNIX_ADMIN_EMAIL || 'yathgamingh@gmail.com').trim().toLowerCase();
        if (user?.email && user.emailVerified && user.email.toLowerCase() === allowedAdmin) {
          return { ok: true, email: user.email };
        }
      }
    } catch {
      // Fallback below
    }
  }

  // Local Studio running directly on localhost when no remote host is involved
  const socketAddr = (req.socket?.remoteAddress || '').replace(/^::ffff:/, '').trim();
  const forwardedHost = String(req.headers['x-forwarded-host'] || '').toLowerCase().split(',')[0].split(':')[0].trim();
  if ((socketAddr === '127.0.0.1' || socketAddr === '::1') && isLoopbackIp(getClientIp(req))) {
    if (!forwardedHost || forwardedHost === 'localhost' || forwardedHost === '127.0.0.1') {
      const hostHeader = String(req.headers.host || '').toLowerCase().split(':')[0];
      if (hostHeader === 'localhost' || hostHeader === '127.0.0.1') {
        return { ok: true, email: 'local-studio' };
      }
    }
  }

  return { ok: false };
}

function extractDeviceCredentials(req: Request): { deviceIdHash: string; deviceToken: string } {
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const authHeader = String(req.headers.authorization || '');
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const deviceIdHash = String(
    body.deviceIdHash || req.headers['x-irnix-device-id'] || req.query.deviceIdHash || ''
  ).trim();
  const deviceToken = String(body.deviceToken || bearerToken || '').trim();
  return { deviceIdHash, deviceToken };
}

export function registerActivationRoutes(
  app: Express,
  service: ReturnType<typeof createActivationService> = defaultActivationService
): void {
  const guardHttpsAndLimit = (
    req: Request,
    res: Response,
    bucket: string,
    maxRequests: number,
    windowMs: number
  ): boolean => {
    if (!isHttpsOrLocalhost(req)) {
      res.status(426).json({
        error: 'Activation server communication requires HTTPS.',
      });
      return false;
    }
    const ip = getClientIp(req);
    const limit = service.checkRateLimit(bucket, ip, maxRequests, windowMs);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSeconds));
      res.status(429).json({
        error: `Rate limit exceeded. Retry after ${limit.retryAfterSeconds} seconds.`,
      });
      return false;
    }
    return true;
  };

  app.post('/api/activation/session', (req, res) => {
    if (!guardHttpsAndLimit(req, res, 'session', 20, 60_000)) return;
    try {
      const body = (req.body || {}) as {
        deviceIdHash?: string;
        deviceLabel?: string;
        platform?: string;
        arch?: string;
        cliVersion?: string;
        clientPublicKeyPem?: string;
        ttlSeconds?: number;
      };
      const result = service.createSession({
        deviceIdHash: String(body.deviceIdHash || ''),
        deviceLabel: String(body.deviceLabel || 'Windows PC'),
        platform: String(body.platform || 'win32'),
        arch: String(body.arch || 'x64'),
        cliVersion: String(body.cliVersion || '1.0.0'),
        clientPublicKeyPem: typeof body.clientPublicKeyPem === 'string' ? body.clientPublicKeyPem : undefined,
        clientIp: getClientIp(req),
        ttlSeconds:
          typeof body.ttlSeconds === 'number' && Number.isFinite(body.ttlSeconds) ? body.ttlSeconds : undefined,
      });
      res.setHeader('Cache-Control', 'no-store');
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to start activation session.' });
    }
  });

  app.post('/api/activation/verify-session', (req, res) => {
    if (!guardHttpsAndLimit(req, res, 'verify-session', 25, 60_000)) return;
    const body = (req.body || {}) as {
      sessionCode?: string;
      verifierDeviceIdHash?: string;
      sessionId?: string;
      ownerEmail?: string;
    };
    const verdict = service.verifySessionCode({
      sessionCode: String(body.sessionCode || ''),
      verifierDeviceIdHash: typeof body.verifierDeviceIdHash === 'string' ? body.verifierDeviceIdHash : undefined,
      sessionId: typeof body.sessionId === 'string' ? body.sessionId : undefined,
      ownerEmail: typeof body.ownerEmail === 'string' ? body.ownerEmail : undefined,
    });
    res.setHeader('Cache-Control', 'no-store');
    res.status(verdict.httpStatus).json({
      ok: verdict.ok,
      code: verdict.code,
      message: verdict.message,
      error: verdict.ok ? undefined : verdict.message,
      deviceIdHash: verdict.deviceIdHash,
      reactivated: verdict.reactivated,
    });
  });

  app.post('/api/activation/poll', (req, res) => {
    if (!guardHttpsAndLimit(req, res, 'poll', 120, 60_000)) return;
    const body = (req.body || {}) as { sessionId?: string; pollSecret?: string };
    if (!body.sessionId || !body.pollSecret) {
      res.status(400).json({ error: 'sessionId and pollSecret are required.' });
      return;
    }
    const result = service.pollSession({
      sessionId: String(body.sessionId),
      pollSecret: String(body.pollSecret),
    });
    res.setHeader('Cache-Control', 'no-store');
    res.status(result.httpStatus).json(result);
  });

  app.post('/api/activation/verify-device', (req, res) => {
    if (!guardHttpsAndLimit(req, res, 'verify-device', 60, 60_000)) return;
    const { deviceIdHash, deviceToken } = extractDeviceCredentials(req);
    const body = (req.body || {}) as { cliVersion?: string };
    const verdict = service.verifyDeviceCredential({
      deviceIdHash,
      deviceToken,
      cliVersion: typeof body.cliVersion === 'string' ? body.cliVersion : undefined,
    });
    res.setHeader('Cache-Control', 'no-store');
    res.status(verdict.httpStatus).json({
      valid: verdict.valid,
      status: verdict.status,
      message: verdict.message,
      error: verdict.valid ? undefined : verdict.message,
      registeredAt: verdict.registeredAt,
      lastVerifiedAt: verdict.lastVerifiedAt,
      activationCount: verdict.activationCount,
      deviceLabel: verdict.deviceLabel,
    });
  });

  app.get('/api/activation/status', (req, res) => {
    if (!guardHttpsAndLimit(req, res, 'status', 60, 60_000)) return;
    const { deviceIdHash, deviceToken } = extractDeviceCredentials(req);
    const verdict = service.verifyDeviceCredential({ deviceIdHash, deviceToken });
    res.setHeader('Cache-Control', 'no-store');
    res.status(verdict.httpStatus).json({
      valid: verdict.valid,
      status: verdict.status,
      message: verdict.message,
      registeredAt: verdict.registeredAt,
      lastVerifiedAt: verdict.lastVerifiedAt,
      activationCount: verdict.activationCount,
      deviceLabel: verdict.deviceLabel,
    });
  });

  app.post('/api/activation/revoke', (req, res) => {
    if (!guardHttpsAndLimit(req, res, 'revoke', 20, 60_000)) return;
    const { deviceIdHash, deviceToken } = extractDeviceCredentials(req);
    const body = (req.body || {}) as { reason?: string };
    const result = service.revokeDeviceWithToken({
      deviceIdHash,
      deviceToken,
      reason: typeof body.reason === 'string' ? body.reason : undefined,
    });
    res.setHeader('Cache-Control', 'no-store');
    res.status(result.httpStatus).json({
      ok: result.ok,
      message: result.message,
      error: result.ok ? undefined : result.message,
    });
  });

  app.get('/api/activation/devices', async (req, res) => {
    if (!guardHttpsAndLimit(req, res, 'admin-devices', 60, 60_000)) return;
    const auth = await authorizeAdminRequest(req);
    if (!auth.ok) {
      res.status(401).json({ error: 'Authentication required to inspect registered devices.' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      devices: service.listRegisteredDevices(),
      auditLogs: service.listActivationAuditLogs(),
    });
  });

  app.post('/api/activation/devices/:deviceIdHash/revoke', async (req, res) => {
    if (!guardHttpsAndLimit(req, res, 'admin-revoke', 20, 60_000)) return;
    const auth = await authorizeAdminRequest(req);
    if (!auth.ok) {
      res.status(401).json({ error: 'Authentication required to revoke registered devices.' });
      return;
    }
    const body = (req.body || {}) as { reason?: string };
    const verdict = service.revokeDeviceByHash(
      req.params.deviceIdHash,
      typeof body.reason === 'string' && body.reason.trim()
        ? body.reason.trim()
        : `Revoked by ${auth.email || 'admin'}`
    );
    res.status(verdict.httpStatus).json({
      ok: verdict.ok,
      message: verdict.message,
      error: verdict.ok ? undefined : verdict.message,
      devices: service.listRegisteredDevices(),
      auditLogs: service.listActivationAuditLogs(),
    });
  });
}
