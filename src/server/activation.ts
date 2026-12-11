import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { getDb, getOrCreateInternalActivationSecret } from './db.ts';

export type DeviceStatus = 'active' | 'revoked';
export type SessionStatus = 'pending' | 'verified' | 'consumed' | 'expired' | 'locked';

export interface ActivationSessionRecord {
  id: string;
  deviceIdHash: string;
  deviceLabel: string;
  platform: string;
  arch: string;
  cliVersion: string;
  status: SessionStatus;
  attempts: number;
  maxAttempts: number;
  createdAt: string;
  expiresAt: string;
  verifiedAt: string | null;
}

export interface RegisteredDeviceSummary {
  deviceIdHash: string;
  deviceIdMasked: string;
  tokenPrefix: string;
  deviceLabel: string;
  platform: string;
  arch: string;
  cliVersion: string;
  status: DeviceStatus;
  activationCount: number;
  ownerEmail: string | null;
  registeredAt: string;
  lastVerifiedAt: string;
  revokedAt: string | null;
}

export interface ActivationAuditEntry {
  id: string;
  eventType: string;
  deviceIdMasked: string | null;
  sessionId: string | null;
  status: string;
  detail: string;
  createdAt: string;
}

export interface SealedHandoffBundle {
  alg: 'x25519-aes-256-gcm' | 'server-aes-256-gcm';
  serverPublicKeyPem?: string;
  iv: string;
  tag: string;
  ciphertext: string;
  plainDeviceTokenForFallback?: never;
}

export class SlidingWindowRateLimiter {
  private readonly buckets = new Map<string, number[]>();

  public check(key: string, maxRequests: number, windowMs: number, nowMs = Date.now()): {
    allowed: boolean;
    retryAfterSeconds: number;
  } {
    const cutoff = nowMs - windowMs;
    const hits = (this.buckets.get(key) || []).filter((ts) => ts > cutoff);
    if (hits.length >= maxRequests) {
      const oldest = hits[0];
      const retryAfterMs = Math.max(1000, oldest + windowMs - nowMs);
      this.buckets.set(key, hits);
      return { allowed: false, retryAfterSeconds: Math.ceil(retryAfterMs / 1000) };
    }
    hits.push(nowMs);
    this.buckets.set(key, hits);
    if (this.buckets.size > 5000) {
      // Bound map growth in long-lived servers
      for (const [k, arr] of this.buckets.entries()) {
        const fresh = arr.filter((t) => t > cutoff);
        if (fresh.length === 0) this.buckets.delete(k);
        else this.buckets.set(k, fresh);
      }
    }
    return { allowed: true, retryAfterSeconds: 0 };
  }
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateSessionCode(): string {
  const bytes = crypto.randomBytes(8);
  let raw = '';
  for (let i = 0; i < 8; i++) {
    raw += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
}

export function normalizeSessionCode(raw: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (cleaned.length !== 8) return '';
  return `${cleaned.slice(0, 4)}-${cleaned.slice(4, 8)}`;
}

export function maskDeviceId(deviceIdHash: string | null | undefined): string {
  if (!deviceIdHash) return '';
  if (deviceIdHash.length <= 16) return deviceIdHash;
  return `${deviceIdHash.slice(0, 10)}...${deviceIdHash.slice(-6)}`;
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function safeEqualHex(aHex: string, bHex: string): boolean {
  if (aHex.length !== bHex.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(aHex, 'utf8'), Buffer.from(bHex, 'utf8'));
  } catch {
    return false;
  }
}

function encryptWithAes256Gcm(keyBytes: Buffer, plainText: string): { iv: string; tag: string; ciphertext: string } {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyBytes, iv);
  const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ciphertext: encrypted.toString('base64'),
  };
}

function decryptWithAes256Gcm(
  keyBytes: Buffer,
  payload: { iv: string; tag: string; ciphertext: string }
): string {
  const decipher = crypto.createDecipheriv('aes-256-gcm', keyBytes, Buffer.from(payload.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(payload.tag, 'base64'));
  const plain = Buffer.concat([
    decipher.update(Buffer.from(payload.ciphertext, 'base64')),
    decipher.final(),
  ]);
  return plain.toString('utf8');
}

export function sealTokenForClient(
  deviceToken: string,
  clientPublicKeyPem: string | null | undefined,
  serverSecret: string,
  sessionId: string
): string {
  if (clientPublicKeyPem && clientPublicKeyPem.includes('BEGIN PUBLIC KEY')) {
    const clientPub = crypto.createPublicKey(clientPublicKeyPem);
    const serverPair = crypto.generateKeyPairSync('x25519');
    const shared = crypto.diffieHellman({
      privateKey: serverPair.privateKey,
      publicKey: clientPub,
    });
    const derivedKey = Buffer.from(
      crypto.hkdfSync('sha256', shared, Buffer.from(sessionId, 'utf8'), Buffer.from('irnix-activation-handoff-v1', 'utf8'), 32)
    );
    const enc = encryptWithAes256Gcm(derivedKey, deviceToken);
    const serverPubPem = serverPair.publicKey.export({ type: 'spki', format: 'pem' }).toString();
    const bundle: SealedHandoffBundle = {
      alg: 'x25519-aes-256-gcm',
      serverPublicKeyPem: serverPubPem,
      ...enc,
    };
    return JSON.stringify(bundle);
  }

  const fallbackKey = crypto.createHash('sha256').update(`handoff:${sessionId}:${serverSecret}`).digest();
  const enc = encryptWithAes256Gcm(fallbackKey, deviceToken);
  const bundle: SealedHandoffBundle = {
    alg: 'server-aes-256-gcm',
    ...enc,
  };
  return JSON.stringify(bundle);
}

export function getConfiguredTtlSeconds(): number {
  const parsed = Number(process.env.IRNIX_ACTIVATION_TTL_SECONDS || 300);
  if (!Number.isFinite(parsed)) return 300;
  return Math.max(30, Math.min(900, Math.floor(parsed)));
}

export function createActivationService(db: DatabaseSync = getDb()) {
  const rateLimiter = new SlidingWindowRateLimiter();

  function getSecret(): string {
    return getOrCreateInternalActivationSecret(db);
  }

  function hmacDeviceToken(token: string): string {
    return crypto.createHmac('sha256', getSecret()).update(token, 'utf8').digest('hex');
  }

  function writeAudit(entry: {
    eventType: string;
    deviceIdHash?: string | null;
    sessionId?: string | null;
    status: string;
    detail: string;
  }) {
    const id = `act_aud_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const createdAt = new Date().toISOString();
    db.prepare(
      'INSERT INTO activation_audit_logs (id, event_type, device_id_hash, session_id, status, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(
      id,
      entry.eventType,
      entry.deviceIdHash || null,
      entry.sessionId || null,
      entry.status,
      entry.detail.slice(0, 500),
      createdAt
    );
  }

  function checkRateLimit(bucket: string, ip: string, maxRequests: number, windowMs: number) {
    const res = rateLimiter.check(`${bucket}:${ip || 'unknown'}`, maxRequests, windowMs);
    if (!res.allowed) {
      writeAudit({
        eventType: 'rate_limited',
        status: 'blocked',
        detail: `Rate limit exceeded for ${bucket}. Retry after ${res.retryAfterSeconds}s.`,
      });
    }
    return res;
  }

  function createSession(input: {
    deviceIdHash: string;
    deviceLabel: string;
    platform: string;
    arch: string;
    cliVersion: string;
    clientPublicKeyPem?: string;
    clientIp?: string;
    ttlSeconds?: number;
  }): {
    sessionId: string;
    sessionCode: string;
    pollSecret: string;
    expiresAt: string;
    ttlSeconds: number;
  } {
    const deviceIdHash = input.deviceIdHash.trim().toLowerCase();
    if (!/^[a-f0-9]{64}$/.test(deviceIdHash)) {
      throw new Error('deviceIdHash must be a valid 64-character SHA-256 hex digest.');
    }

    const ttlSeconds =
      typeof input.ttlSeconds === 'number' && Number.isFinite(input.ttlSeconds)
        ? Math.max(5, Math.min(900, Math.floor(input.ttlSeconds)))
        : getConfiguredTtlSeconds();

    // Expire any stale prior pending sessions for this PC cleanly
    const nowIso = new Date().toISOString();
    db.prepare(
      "UPDATE activation_sessions SET status = 'expired' WHERE device_id_hash = ? AND status = 'pending'"
    ).run(deviceIdHash);

    const sessionId = `act_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
    const sessionCode = generateSessionCode();
    const pollSecret = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString();

    const cleanPubKey =
      typeof input.clientPublicKeyPem === 'string' && input.clientPublicKeyPem.includes('BEGIN PUBLIC KEY')
        ? input.clientPublicKeyPem.trim()
        : null;

    // Bind public key snapshot safely in client_ip or a metadata column? Store ephemeral public key hash/value in memory-safe session or compute during verify?
    // Store client public key in memory cache keyed by sessionId so database never even holds ephemeral handoff public keys unnecessarily, fallback to settings-keyed envelope if restarted mid-flight.
    if (cleanPubKey) {
      ephemeralClientPublicKeys.set(sessionId, { pem: cleanPubKey, expiresAtMs: Date.now() + ttlSeconds * 1000 });
    }

    db.prepare(
      `INSERT INTO activation_sessions (
        id, code_hash, poll_secret_hash, device_id_hash, device_label, platform, arch, cli_version,
        status, attempts, max_attempts, handoff_token_enc, client_ip, created_at, expires_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', 0, 5, NULL, ?, ?, ?)`
    ).run(
      sessionId,
      sha256Hex(sessionCode),
      sha256Hex(pollSecret),
      deviceIdHash,
      (input.deviceLabel || 'Windows PC').slice(0, 100),
      (input.platform || 'win32').slice(0, 32),
      (input.arch || 'x64').slice(0, 32),
      (input.cliVersion || '1.0.0').slice(0, 32),
      (input.clientIp || '').slice(0, 64),
      nowIso,
      expiresAt
    );

    writeAudit({
      eventType: 'session_created',
      deviceIdHash,
      sessionId,
      status: 'pending',
      detail: `Created activation session for ${input.deviceLabel || 'Windows PC'} (${input.platform}/${input.arch}), TTL ${ttlSeconds}s.`,
    });

    return { sessionId, sessionCode, pollSecret, expiresAt, ttlSeconds };
  }

  function verifySessionCode(input: {
    sessionCode: string;
    verifierDeviceIdHash?: string;
    sessionId?: string;
    ownerEmail?: string;
    nowMs?: number;
  }): {
    ok: boolean;
    httpStatus: number;
    code:
      | 'VERIFIED'
      | 'INVALID_FORMAT'
      | 'INVALID_CODE'
      | 'EXPIRED'
      | 'ALREADY_USED'
      | 'LOCKED'
      | 'DEVICE_MISMATCH';
    message: string;
    deviceIdHash?: string;
    reactivated?: boolean;
  } {
    const normalizedCode = normalizeSessionCode(input.sessionCode || '');
    if (!normalizedCode) {
      return {
        ok: false,
        httpStatus: 400,
        code: 'INVALID_FORMAT',
        message: 'Session code must be 8 alphanumeric characters (e.g. XXXX-XXXX).',
      };
    }

    const nowMs = input.nowMs ?? Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const codeHash = sha256Hex(normalizedCode);

    const row = db
      .prepare(
        'SELECT id, code_hash, poll_secret_hash, device_id_hash, device_label, platform, arch, cli_version, status, attempts, max_attempts, expires_at FROM activation_sessions WHERE code_hash = ?'
      )
      .get(codeHash) as
      | {
          id: string;
          code_hash: string;
          poll_secret_hash: string;
          device_id_hash: string;
          device_label: string;
          platform: string;
          arch: string;
          cli_version: string;
          status: SessionStatus;
          attempts: number;
          max_attempts: number;
          expires_at: string;
        }
      | undefined;

    if (!row) {
      // Attribute invalid attempt to matching pending session for this device or explicit sessionId to prevent brute force
      const targetRow = (
        input.sessionId
          ? db
              .prepare("SELECT id, device_id_hash, attempts, max_attempts, status, expires_at FROM activation_sessions WHERE id = ?")
              .get(input.sessionId)
          : input.verifierDeviceIdHash
            ? db
                .prepare(
                  "SELECT id, device_id_hash, attempts, max_attempts, status, expires_at FROM activation_sessions WHERE device_id_hash = ? AND status = 'pending' ORDER BY created_at DESC LIMIT 1"
                )
                .get(input.verifierDeviceIdHash.trim().toLowerCase())
            : undefined
      ) as
        | {
            id: string;
            device_id_hash: string;
            attempts: number;
            max_attempts: number;
            status: SessionStatus;
            expires_at: string;
          }
        | undefined;

      if (targetRow && targetRow.status === 'pending') {
        const nextAttempts = targetRow.attempts + 1;
        const locked = nextAttempts >= targetRow.max_attempts;
        db.prepare('UPDATE activation_sessions SET attempts = ?, status = ? WHERE id = ?').run(
          nextAttempts,
          locked ? 'locked' : 'pending',
          targetRow.id
        );
        writeAudit({
          eventType: 'session_rejected',
          deviceIdHash: targetRow.device_id_hash,
          sessionId: targetRow.id,
          status: locked ? 'locked' : 'invalid_code',
          detail: locked
            ? 'Activation session locked after 5 invalid code attempts.'
            : `Incorrect session code attempt (${nextAttempts}/${targetRow.max_attempts}).`,
        });
        if (locked) {
          return {
            ok: false,
            httpStatus: 429,
            code: 'LOCKED',
            message: 'Session locked after 5 invalid attempts. Start `irnix` again to generate a fresh code.',
          };
        }
        return {
          ok: false,
          httpStatus: 401,
          code: 'INVALID_CODE',
          message: `Invalid session code (${nextAttempts}/${targetRow.max_attempts} attempts).`,
        };
      }

      if (targetRow && targetRow.status === 'locked') {
        return {
          ok: false,
          httpStatus: 429,
          code: 'LOCKED',
          message: 'Session locked after too many invalid attempts. Request a new session code.',
        };
      }

      writeAudit({
        eventType: 'session_rejected',
        deviceIdHash: input.verifierDeviceIdHash?.trim().toLowerCase() || null,
        status: 'invalid_code',
        detail: 'Submitted unknown or non-existent activation session code.',
      });
      return {
        ok: false,
        httpStatus: 401,
        code: 'INVALID_CODE',
        message: 'Invalid or unrecognized session code.',
      };
    }

    if (row.status === 'verified' || row.status === 'consumed') {
      writeAudit({
        eventType: 'session_rejected',
        deviceIdHash: row.device_id_hash,
        sessionId: row.id,
        status: 'already_used',
        detail: 'Blocked replay attempt against already-used activation code.',
      });
      return {
        ok: false,
        httpStatus: 409,
        code: 'ALREADY_USED',
        message: 'This session code has already been used. Start `irnix` to generate a new code if needed.',
      };
    }

    if (row.status === 'locked' || row.attempts >= row.max_attempts) {
      return {
        ok: false,
        httpStatus: 429,
        code: 'LOCKED',
        message: 'Session locked after too many invalid attempts. Request a new session code.',
      };
    }

    if (row.status === 'expired' || nowMs > Date.parse(row.expires_at)) {
      db.prepare("UPDATE activation_sessions SET status = 'expired' WHERE id = ?").run(row.id);
      writeAudit({
        eventType: 'session_rejected',
        deviceIdHash: row.device_id_hash,
        sessionId: row.id,
        status: 'expired',
        detail: 'Rejected expired activation session code.',
      });
      return {
        ok: false,
        httpStatus: 410,
        code: 'EXPIRED',
        message: 'Session code has expired. Return to PowerShell and run `irnix` for a new code.',
      };
    }

    if (
      input.verifierDeviceIdHash &&
      !safeEqualHex(input.verifierDeviceIdHash.trim().toLowerCase(), row.device_id_hash.toLowerCase())
    ) {
      writeAudit({
        eventType: 'session_rejected',
        deviceIdHash: row.device_id_hash,
        sessionId: row.id,
        status: 'device_mismatch',
        detail: 'Rejected verification from a different device fingerprint.',
      });
      return {
        ok: false,
        httpStatus: 403,
        code: 'DEVICE_MISMATCH',
        message: 'Session code was issued for a different PC. Run `agy` on the same PC running `irnix`.',
      };
    }

    // Double-check timingSafeEqual explicitly on SHA-256 code digest
    if (!safeEqualHex(codeHash, row.code_hash)) {
      return { ok: false, httpStatus: 401, code: 'INVALID_CODE', message: 'Invalid session code.' };
    }

    const rawDeviceToken = `irnix_dev_${crypto.randomBytes(32).toString('hex')}`;
    const tokenHash = hmacDeviceToken(rawDeviceToken);
    const tokenPrefix = rawDeviceToken.slice(0, 16);

    const ephemeralEntry = ephemeralClientPublicKeys.get(row.id);
    ephemeralClientPublicKeys.delete(row.id);
    const sealedHandoff = sealTokenForClient(rawDeviceToken, ephemeralEntry?.pem, getSecret(), row.id);

    let reactivated = false;
    db.exec('BEGIN IMMEDIATE');
    try {
      const updateResult = db
        .prepare(
          "UPDATE activation_sessions SET status = 'verified', verified_at = ?, handoff_token_enc = ? WHERE id = ? AND status = 'pending'"
        )
        .run(nowIso, sealedHandoff, row.id);

      if (updateResult.changes !== 1) {
        db.exec('ROLLBACK');
        return {
          ok: false,
          httpStatus: 409,
          code: 'ALREADY_USED',
          message: 'Session code was already consumed concurrently.',
        };
      }

      const existingDev = db
        .prepare('SELECT device_id_hash, activation_count, status FROM registered_devices WHERE device_id_hash = ?')
        .get(row.device_id_hash) as
        | { device_id_hash: string; activation_count: number; status: DeviceStatus }
        | undefined;

      if (existingDev) {
        reactivated = true;
        db.prepare(
          `UPDATE registered_devices
             SET token_hash = ?, token_prefix = ?, device_label = ?, platform = ?, arch = ?, cli_version = ?,
                 status = 'active', activation_count = ?, owner_email = COALESCE(?, owner_email),
                 last_verified_at = ?, revoked_at = NULL
           WHERE device_id_hash = ?`
        ).run(
          tokenHash,
          tokenPrefix,
          row.device_label,
          row.platform,
          row.arch,
          row.cli_version,
          existingDev.activation_count + 1,
          input.ownerEmail || null,
          nowIso,
          row.device_id_hash
        );
      } else {
        db.prepare(
          `INSERT INTO registered_devices (
            device_id_hash, token_hash, token_prefix, device_label, platform, arch, cli_version,
            status, activation_count, owner_email, registered_at, last_verified_at, revoked_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'active', 1, ?, ?, ?, NULL)`
        ).run(
          row.device_id_hash,
          tokenHash,
          tokenPrefix,
          row.device_label,
          row.platform,
          row.arch,
          row.cli_version,
          input.ownerEmail || null,
          nowIso,
          nowIso
        );
      }

      db.exec('COMMIT');
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore
      }
      throw err;
    }

    writeAudit({
      eventType: reactivated ? 'device_reactivated' : 'session_verified',
      deviceIdHash: row.device_id_hash,
      sessionId: row.id,
      status: 'verified',
      detail: reactivated
        ? `Session verified and device reactivated (${row.device_label}).`
        : `Session verified and device registered permanently (${row.device_label}).`,
    });

    return {
      ok: true,
      httpStatus: 200,
      code: 'VERIFIED',
      message: 'Session verified successfully! Device registered successfully.',
      deviceIdHash: row.device_id_hash,
      reactivated,
    };
  }

  function pollSession(input: { sessionId: string; pollSecret: string; nowMs?: number }): {
    httpStatus: number;
    status: SessionStatus | 'unauthorized';
    message?: string;
    deviceIdHash?: string;
    handoffBundle?: SealedHandoffBundle;
    deviceToken?: string;
    registeredAt?: string;
  } {
    const nowMs = input.nowMs ?? Date.now();
    const row = db
      .prepare(
        'SELECT id, poll_secret_hash, device_id_hash, status, handoff_token_enc, expires_at, verified_at FROM activation_sessions WHERE id = ?'
      )
      .get(input.sessionId) as
      | {
          id: string;
          poll_secret_hash: string;
          device_id_hash: string;
          status: SessionStatus;
          handoff_token_enc: string | null;
          expires_at: string;
          verified_at: string | null;
        }
      | undefined;

    if (!row) {
      return { httpStatus: 404, status: 'unauthorized', message: 'Activation session not found.' };
    }

    const submittedSecretHash = sha256Hex(input.pollSecret || '');
    if (!safeEqualHex(submittedSecretHash, row.poll_secret_hash)) {
      return { httpStatus: 401, status: 'unauthorized', message: 'Invalid session poll credentials.' };
    }

    if (row.status === 'pending') {
      if (nowMs > Date.parse(row.expires_at)) {
        db.prepare("UPDATE activation_sessions SET status = 'expired' WHERE id = ?").run(row.id);
        return { httpStatus: 410, status: 'expired', message: 'Activation session expired.' };
      }
      return { httpStatus: 200, status: 'pending' };
    }

    if (row.status === 'expired' || row.status === 'locked') {
      return {
        httpStatus: row.status === 'locked' ? 429 : 410,
        status: row.status,
        message:
          row.status === 'locked'
            ? 'Activation session locked after repeated invalid attempts.'
            : 'Activation session expired.',
      };
    }

    if (row.status === 'consumed' || !row.handoff_token_enc) {
      return {
        httpStatus: 409,
        status: 'consumed',
        message: 'Device credential handoff was already claimed.',
      };
    }

    // Atomically consume the one-time sealed handoff bundle so it can never be polled twice
    const updateRes = db
      .prepare(
        "UPDATE activation_sessions SET status = 'consumed', handoff_token_enc = NULL WHERE id = ? AND status = 'verified'"
      )
      .run(row.id);
    if (updateRes.changes !== 1) {
      return { httpStatus: 409, status: 'consumed', message: 'Device credential handoff already claimed.' };
    }

    const parsedBundle = JSON.parse(row.handoff_token_enc) as SealedHandoffBundle;
    if (parsedBundle.alg === 'server-aes-256-gcm') {
      const key = crypto.createHash('sha256').update(`handoff:${row.id}:${getSecret()}`).digest();
      const plainToken = decryptWithAes256Gcm(key, parsedBundle);
      return {
        httpStatus: 200,
        status: 'verified',
        deviceIdHash: row.device_id_hash,
        deviceToken: plainToken,
        registeredAt: row.verified_at || new Date(nowMs).toISOString(),
      };
    }

    return {
      httpStatus: 200,
      status: 'verified',
      deviceIdHash: row.device_id_hash,
      handoffBundle: parsedBundle,
      registeredAt: row.verified_at || new Date(nowMs).toISOString(),
    };
  }

  function verifyDeviceCredential(input: {
    deviceIdHash: string;
    deviceToken: string;
    cliVersion?: string;
  }): {
    valid: boolean;
    httpStatus: number;
    status: DeviceStatus | 'unregistered' | 'invalid';
    message: string;
    registeredAt?: string;
    lastVerifiedAt?: string;
    activationCount?: number;
    deviceLabel?: string;
  } {
    const deviceIdHash = (input.deviceIdHash || '').trim().toLowerCase();
    const deviceToken = (input.deviceToken || '').trim();

    if (!/^[a-f0-9]{64}$/.test(deviceIdHash) || !deviceToken.startsWith('irnix_dev_')) {
      return {
        valid: false,
        httpStatus: 401,
        status: 'invalid',
        message: 'Malformed device registration credential.',
      };
    }

    const row = db
      .prepare(
        'SELECT device_id_hash, token_hash, device_label, status, activation_count, registered_at, last_verified_at, revoked_at FROM registered_devices WHERE device_id_hash = ?'
      )
      .get(deviceIdHash) as
      | {
          device_id_hash: string;
          token_hash: string;
          device_label: string;
          status: DeviceStatus;
          activation_count: number;
          registered_at: string;
          last_verified_at: string;
          revoked_at: string | null;
        }
      | undefined;

    if (!row) {
      return {
        valid: false,
        httpStatus: 401,
        status: 'unregistered',
        message: 'This PC is not registered with the activation server. Complete one-time activation via `irnix`.',
      };
    }

    if (row.status === 'revoked') {
      writeAudit({
        eventType: 'device_rejected',
        deviceIdHash,
        status: 'revoked',
        detail: `Denied startup verification for revoked device (${row.device_label}).`,
      });
      return {
        valid: false,
        httpStatus: 403,
        status: 'revoked',
        message: 'Device registration has been revoked. Complete activation again using `irnix` and `agy`.',
      };
    }

    const expectedHash = hmacDeviceToken(deviceToken);
    if (!safeEqualHex(expectedHash, row.token_hash)) {
      writeAudit({
        eventType: 'device_rejected',
        deviceIdHash,
        status: 'invalid_token',
        detail: `Rejected invalid registration token for ${row.device_label}.`,
      });
      return {
        valid: false,
        httpStatus: 401,
        status: 'invalid',
        message: 'Device registration token is invalid or corrupted. Clear or reactivate via `irnix activate`.',
      };
    }

    const nowIso = new Date().toISOString();
    if (input.cliVersion) {
      db.prepare('UPDATE registered_devices SET last_verified_at = ?, cli_version = ? WHERE device_id_hash = ?').run(
        nowIso,
        input.cliVersion.slice(0, 32),
        deviceIdHash
      );
    } else {
      db.prepare('UPDATE registered_devices SET last_verified_at = ? WHERE device_id_hash = ?').run(
        nowIso,
        deviceIdHash
      );
    }

    writeAudit({
      eventType: 'device_verified',
      deviceIdHash,
      status: 'active',
      detail: `Verified active PC registration (${row.device_label}).`,
    });

    return {
      valid: true,
      httpStatus: 200,
      status: 'active',
      message: 'Device registration verified.',
      registeredAt: row.registered_at,
      lastVerifiedAt: nowIso,
      activationCount: row.activation_count,
      deviceLabel: row.device_label,
    };
  }

  function revokeDeviceWithToken(input: {
    deviceIdHash: string;
    deviceToken: string;
    reason?: string;
  }): { ok: boolean; httpStatus: number; message: string } {
    const verified = verifyDeviceCredential({
      deviceIdHash: input.deviceIdHash,
      deviceToken: input.deviceToken,
    });
    if (!verified.valid) {
      return { ok: false, httpStatus: verified.httpStatus, message: verified.message };
    }
    return revokeDeviceByHash(input.deviceIdHash, input.reason || 'Self-revoked by user CLI');
  }

  function revokeDeviceByHash(
    deviceIdHash: string,
    reason = 'Revoked by administrator'
  ): { ok: boolean; httpStatus: number; message: string } {
    const cleanHash = deviceIdHash.trim().toLowerCase();
    const nowIso = new Date().toISOString();
    const res = db
      .prepare("UPDATE registered_devices SET status = 'revoked', revoked_at = ? WHERE device_id_hash = ?")
      .run(nowIso, cleanHash);
    if (res.changes === 0) {
      return { ok: false, httpStatus: 404, message: 'Device not found.' };
    }
    // Also expire any pending sessions belonging to the revoked device
    db.prepare(
      "UPDATE activation_sessions SET status = 'expired' WHERE device_id_hash = ? AND status = 'pending'"
    ).run(cleanHash);

    writeAudit({
      eventType: 'device_revoked',
      deviceIdHash: cleanHash,
      status: 'revoked',
      detail: `Device revoked: ${reason.slice(0, 200)}`,
    });
    return { ok: true, httpStatus: 200, message: 'Device registration revoked successfully.' };
  }

  function listRegisteredDevices(): RegisteredDeviceSummary[] {
    const rows = db
      .prepare(
        `SELECT device_id_hash, token_prefix, device_label, platform, arch, cli_version,
                status, activation_count, owner_email, registered_at, last_verified_at, revoked_at
         FROM registered_devices
         ORDER BY last_verified_at DESC
         LIMIT 100`
      )
      .all() as Array<Record<string, unknown>>;

    return rows.map((r) => {
      const fullHash = String(r.device_id_hash);
      return {
        deviceIdHash: fullHash,
        deviceIdMasked: maskDeviceId(fullHash),
        tokenPrefix: String(r.token_prefix),
        deviceLabel: String(r.device_label),
        platform: String(r.platform),
        arch: String(r.arch),
        cliVersion: String(r.cli_version),
        status: String(r.status) as DeviceStatus,
        activationCount: Number(r.activation_count || 1),
        ownerEmail: r.owner_email ? String(r.owner_email) : null,
        registeredAt: String(r.registered_at),
        lastVerifiedAt: String(r.last_verified_at),
        revokedAt: r.revoked_at ? String(r.revoked_at) : null,
      };
    });
  }

  function listActivationAuditLogs(): ActivationAuditEntry[] {
    const rows = db
      .prepare(
        'SELECT id, event_type, device_id_hash, session_id, status, detail, created_at FROM activation_audit_logs ORDER BY created_at DESC LIMIT 80'
      )
      .all() as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      id: String(r.id),
      eventType: String(r.event_type),
      deviceIdMasked: r.device_id_hash ? maskDeviceId(String(r.device_id_hash)) : null,
      sessionId: r.session_id ? String(r.session_id) : null,
      status: String(r.status),
      detail: String(r.detail),
      createdAt: String(r.created_at),
    }));
  }

  return {
    checkRateLimit,
    createSession,
    verifySessionCode,
    pollSession,
    verifyDeviceCredential,
    revokeDeviceWithToken,
    revokeDeviceByHash,
    listRegisteredDevices,
    listActivationAuditLogs,
  };
}

const ephemeralClientPublicKeys = new Map<string, { pem: string; expiresAtMs: number }>();

const defaultActivationService = createActivationService();
export default defaultActivationService;
