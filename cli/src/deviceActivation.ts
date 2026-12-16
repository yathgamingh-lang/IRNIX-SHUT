import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getCliConfig, getIrnixHomeDir, isLoopbackHttpUrl } from './auth.js';

export interface DeviceRegistrationRecord {
  version: 1;
  deviceIdHash: string;
  deviceToken: string;
  serverUrl: string;
  registeredAt: string;
  deviceLabel: string;
}

export type LoadedRegistrationResult =
  | { status: 'missing' }
  | { status: 'valid'; record: DeviceRegistrationRecord }
  | { status: 'corrupted'; error: string; backupPath?: string };

export interface ActivationOutcome {
  ok: boolean;
  alreadyRegistered?: boolean;
  reactivated?: boolean;
  errorCode?: 'NETWORK_UNAVAILABLE' | 'REVOKED' | 'EXPIRED' | 'LOCKED' | 'FAILED';
  message: string;
  registration?: DeviceRegistrationRecord;
}

export function getActivationServerUrl(explicitUrl?: string): string {
  const cfg = getCliConfig();
  const raw = (explicitUrl || process.env.IRNIX_ACTIVATION_URL || cfg.activationUrl || cfg.studioUrl).trim();
  return assertSecureActivationUrl(raw);
}

export function assertSecureActivationUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`Invalid activation server URL: "${rawUrl}"`);
  }

  const host = parsed.hostname.toLowerCase();
  const isLoopback = host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
  const strictHttps = process.env.IRNIX_STRICT_HTTPS === '1';

  if (parsed.protocol === 'https:') {
    return parsed.toString().replace(/\/+$/, '');
  }
  if (parsed.protocol === 'http:' && isLoopback && !strictHttps) {
    return parsed.toString().replace(/\/+$/, '');
  }

  throw new Error(
    `Insecure activation server URL "${rawUrl}" blocked. IRNIX SHUT requires HTTPS for remote activation servers.`
  );
}

function readWindowsMachineGuid(): string {
  if (process.platform !== 'win32') return '';
  try {
    const out = execFileSync(
      'reg.exe',
      ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid'],
      { encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'] }
    );
    const match = out.match(/MachineGuid\s+REG_SZ\s+([^\r\n]+)/i);
    if (match?.[1]) return match[1].trim();
  } catch {
    // Fallback below if registry query restricted
  }
  return '';
}

function readPosixMachineId(): string {
  for (const p of ['/etc/machine-id', '/var/lib/dbus/machine-id']) {
    try {
      if (fs.existsSync(p)) {
        const val = fs.readFileSync(p, 'utf8').trim();
        if (val) return val;
      }
    } catch {
      // ignore
    }
  }
  return '';
}

export function computeDeviceIdentity(): {
  deviceIdHash: string;
  deviceLabel: string;
  platform: string;
  arch: string;
} {
  const customSeed = (process.env.IRNIX_DEVICE_SEED || '').trim();
  if (customSeed) {
    return {
      deviceIdHash: crypto.createHash('sha256').update(`irnix-seed-v1:${customSeed}`, 'utf8').digest('hex'),
      deviceLabel: os.hostname() || 'IRNIX-Test-PC',
      platform: process.platform,
      arch: process.arch,
    };
  }

  const host = os.hostname() || 'unknown-host';
  let user = 'user';
  try {
    user = os.userInfo().username || 'user';
  } catch {
    user = process.env.USERNAME || process.env.USER || 'user';
  }
  const arch = os.arch();
  const cpuModel = os.cpus()[0]?.model || 'cpu';
  const sysGuid = process.platform === 'win32' ? readWindowsMachineGuid() : readPosixMachineId();

  // Privacy-conscious multi-factor host identity (never MAC address alone; raw MachineGuid never transmitted)
  const rawMaterial = `irnix-device-id-v1|${process.platform}|${arch}|${host}|${user}|${sysGuid}|${cpuModel}`;
  const deviceIdHash = crypto.createHash('sha256').update(rawMaterial, 'utf8').digest('hex');

  return {
    deviceIdHash,
    deviceLabel: host.slice(0, 80),
    platform: process.platform,
    arch,
  };
}

export function getDeviceRegistrationPath(): string {
  return path.join(getIrnixHomeDir(), 'device-registration.dat');
}

function derivePosixSealKey(): Buffer {
  const dev = computeDeviceIdentity();
  return Buffer.from(
    crypto.hkdfSync(
      'sha256',
      Buffer.from(dev.deviceIdHash, 'utf8'),
      Buffer.from(os.homedir(), 'utf8'),
      Buffer.from('irnix-local-dpapi-fallback-v1', 'utf8'),
      32
    )
  );
}

function sealLocalCredential(plainJson: string): string {
  if (process.platform === 'win32') {
    const b64 = Buffer.from(plainJson, 'utf8').toString('base64');
    const script = [
      'Add-Type -AssemblyName System.Security',
      `$bytes = [Convert]::FromBase64String('${b64}')`,
      "$enc = [System.Security.Cryptography.ProtectedData]::Protect($bytes, $null, 'CurrentUser')",
      '[Convert]::ToBase64String($enc)',
    ].join('; ');
    const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      encoding: 'utf8',
    });
    return `DPAPI_DEV:${out.trim()}`;
  }

  const key = derivePosixSealKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plainJson, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `POSIX_SEAL:${JSON.stringify({
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ct: encrypted.toString('base64'),
  })}`;
}

function unsealLocalCredential(stored: string): string {
  if (stored.startsWith('DPAPI_DEV:')) {
    if (process.platform !== 'win32') {
      throw new Error('Windows DPAPI credential cannot be decrypted on non-Windows host.');
    }
    const b64 = stored.slice('DPAPI_DEV:'.length).trim();
    const script = [
      'Add-Type -AssemblyName System.Security',
      `$bytes = [Convert]::FromBase64String('${b64}')`,
      "$dec = [System.Security.Cryptography.ProtectedData]::Unprotect($bytes, $null, 'CurrentUser')",
      '[Convert]::ToBase64String($dec)',
    ].join('; ');
    const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      encoding: 'utf8',
    });
    return Buffer.from(out.trim(), 'base64').toString('utf8');
  }

  if (stored.startsWith('POSIX_SEAL:')) {
    const payload = JSON.parse(stored.slice('POSIX_SEAL:'.length)) as {
      iv: string;
      tag: string;
      ct: string;
    };
    const key = derivePosixSealKey();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(payload.iv, 'base64'));
    decipher.setAuthTag(Buffer.from(payload.tag, 'base64'));
    const plain = Buffer.concat([
      decipher.update(Buffer.from(payload.ct, 'base64')),
      decipher.final(),
    ]);
    return plain.toString('utf8');
  }

  throw new Error('Unrecognized or corrupted local device credential format.');
}

export function saveDeviceRegistration(record: DeviceRegistrationRecord): void {
  const filePath = getDeviceRegistrationPath();
  const sealed = sealLocalCredential(JSON.stringify(record));
  const tmpPath = `${filePath}.tmp.${process.pid}`;
  fs.writeFileSync(tmpPath, sealed, { mode: 0o600, encoding: 'utf8' });
  fs.renameSync(tmpPath, filePath);
}

export function clearDeviceRegistration(): void {
  const filePath = getDeviceRegistrationPath();
  if (fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
  }
}

export function loadDeviceRegistration(quarantineCorrupt = true): LoadedRegistrationResult {
  const filePath = getDeviceRegistrationPath();
  if (!fs.existsSync(filePath)) {
    return { status: 'missing' };
  }

  try {
    const raw = fs.readFileSync(filePath, 'utf8').trim();
    if (!raw) throw new Error('Empty registration credential file.');
    const decrypted = unsealLocalCredential(raw);
    const parsed = JSON.parse(decrypted) as Partial<DeviceRegistrationRecord>;

    if (
      parsed.version !== 1 ||
      typeof parsed.deviceIdHash !== 'string' ||
      !/^[a-f0-9]{64}$/.test(parsed.deviceIdHash) ||
      typeof parsed.deviceToken !== 'string' ||
      !parsed.deviceToken.startsWith('irnix_dev_') ||
      typeof parsed.serverUrl !== 'string' ||
      !parsed.registeredAt
    ) {
      throw new Error('Incomplete or invalid device registration payload.');
    }

    const currentIdentity = computeDeviceIdentity();
    if (parsed.deviceIdHash !== currentIdentity.deviceIdHash) {
      throw new Error('Device credential does not match this PC hardware identity.');
    }

    return {
      status: 'valid',
      record: parsed as DeviceRegistrationRecord,
    };
  } catch (err) {
    let backupPath: string | undefined;
    if (quarantineCorrupt) {
      try {
        backupPath = `${filePath}.corrupt.${Date.now()}.bak`;
        fs.renameSync(filePath, backupPath);
      } catch {
        try {
          fs.unlinkSync(filePath);
        } catch {
          // ignore
        }
      }
    }
    return {
      status: 'corrupted',
      error: err instanceof Error ? err.message : 'Corrupted local device registration.',
      backupPath,
    };
  }
}

export async function verifyStoredDeviceWithServer(
  record: DeviceRegistrationRecord,
  cliVersion: string,
  overrideUrl?: string
): Promise<
  | { state: 'active'; registeredAt?: string; activationCount?: number; message: string }
  | { state: 'revoked'; message: string }
  | { state: 'invalid'; message: string }
  | { state: 'network_error'; message: string }
> {
  const envOverride = (process.env.IRNIX_ACTIVATION_URL || '').trim();
  const allowDevLocalhost = process.env.IRNIX_DEV === '1';
  const rawCandidate =
    overrideUrl ||
    envOverride ||
    (!allowDevLocalhost && isLoopbackHttpUrl(record.serverUrl) ? getActivationServerUrl() : record.serverUrl) ||
    getActivationServerUrl();
  const serverUrl = assertSecureActivationUrl(rawCandidate);
  try {
    const resp = await fetch(`${serverUrl}/api/activation/verify-device`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${record.deviceToken}`,
        'X-IRNIX-Device-Id': record.deviceIdHash,
      },
      body: JSON.stringify({
        deviceIdHash: record.deviceIdHash,
        cliVersion,
      }),
      signal: AbortSignal.timeout(12_000),
    });

    const json = (await resp.json().catch(() => ({}))) as {
      valid?: boolean;
      status?: string;
      message?: string;
      error?: string;
      registeredAt?: string;
      activationCount?: number;
    };

    if (resp.ok && json.valid) {
      return {
        state: 'active',
        registeredAt: json.registeredAt,
        activationCount: json.activationCount,
        message: json.message || 'Device verified.',
      };
    }

    if (resp.status === 403 || json.status === 'revoked') {
      return {
        state: 'revoked',
        message: json.message || json.error || 'Device registration was revoked by the server.',
      };
    }

    return {
      state: 'invalid',
      message: json.message || json.error || `Server rejected device credential (HTTP ${resp.status}).`,
    };
  } catch (err) {
    return {
      state: 'network_error',
      message: err instanceof Error ? err.message : 'Unable to reach activation server.',
    };
  }
}

function unsealClientHandoff(
  pollJson: {
    deviceToken?: string;
    handoffBundle?: {
      alg: string;
      serverPublicKeyPem?: string;
      iv: string;
      tag: string;
      ciphertext: string;
    };
  },
  privateKey: crypto.KeyObject,
  sessionId: string
): string {
  if (pollJson.deviceToken && pollJson.deviceToken.startsWith('irnix_dev_')) {
    return pollJson.deviceToken;
  }
  const bundle = pollJson.handoffBundle;
  if (!bundle || bundle.alg !== 'x25519-aes-256-gcm' || !bundle.serverPublicKeyPem) {
    throw new Error('Activation handoff bundle missing or unsupported.');
  }
  const serverPub = crypto.createPublicKey(bundle.serverPublicKeyPem);
  const shared = crypto.diffieHellman({ privateKey, publicKey: serverPub });
  const key = Buffer.from(
    crypto.hkdfSync('sha256', shared, Buffer.from(sessionId, 'utf8'), Buffer.from('irnix-activation-handoff-v1', 'utf8'), 32)
  );
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(bundle.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(bundle.tag, 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(bundle.ciphertext, 'base64')),
    decipher.final(),
  ]).toString('utf8');
}

export async function ensureDeviceRegisteredAndVerified(opts: {
  cliVersion: string;
  explicitServerUrl?: string;
  pollIntervalMs?: number;
  maxWaitMs?: number;
  forceReactivate?: boolean;
  onSessionCodeReady?: (info: { sessionCode: string; sessionId: string; expiresAt: string; ttlSeconds: number }) => void;
  quiet?: boolean;
}): Promise<ActivationOutcome> {
  const identity = computeDeviceIdentity();
  let serverUrl: string;
  try {
    serverUrl = getActivationServerUrl(opts.explicitServerUrl);
  } catch (err) {
    return {
      ok: false,
      errorCode: 'FAILED',
      message: err instanceof Error ? err.message : 'Invalid activation server URL.',
    };
  }

  if (!opts.forceReactivate) {
    const loaded = loadDeviceRegistration(true);
    if (loaded.status === 'corrupted') {
      if (!opts.quiet) {
        console.log(
          `\x1b[33mRecovery:\x1b[0m Local device registration was corrupted (${loaded.error}). Resetting credential and starting fresh activation...`
        );
      }
    } else if (loaded.status === 'valid') {
      const envOverride = (process.env.IRNIX_ACTIVATION_URL || '').trim();
      const allowDevLocalhost = process.env.IRNIX_DEV === '1';
      let targetUrl: string;
      let migratedFromLocalhost = false;
      if (opts.explicitServerUrl) {
        targetUrl = serverUrl;
      } else if (envOverride) {
        targetUrl = assertSecureActivationUrl(envOverride);
      } else if (!allowDevLocalhost && isLoopbackHttpUrl(loaded.record.serverUrl)) {
        targetUrl = serverUrl;
        migratedFromLocalhost = true;
      } else {
        targetUrl = loaded.record.serverUrl || serverUrl;
      }

      const check = await verifyStoredDeviceWithServer(
        { ...loaded.record, serverUrl: targetUrl },
        opts.cliVersion,
        targetUrl
      );
      if (check.state === 'active') {
        const effectiveRecord = migratedFromLocalhost
          ? { ...loaded.record, serverUrl: targetUrl }
          : loaded.record;
        if (migratedFromLocalhost) {
          try {
            saveDeviceRegistration(effectiveRecord);
          } catch {
            // Non-fatal if credential write skipped
          }
        }
        return {
          ok: true,
          alreadyRegistered: true,
          message: 'Device permanently registered and verified.',
          registration: effectiveRecord,
        };
      }
      if (check.state === 'network_error') {
        return {
          ok: false,
          errorCode: 'NETWORK_UNAVAILABLE',
          message: `Activation server unavailable (${targetUrl}): ${check.message}. Connect to the internet and try 'irnix' again.`,
        };
      }
      // Revoked, invalid, or old localhost token unrecognized by production -> clear stale credential and require fresh activation
      clearDeviceRegistration();
      if (!opts.quiet) {
        if (migratedFromLocalhost) {
          console.log(
            `\x1b[33mNotice:\x1b[0m Migrated from legacy localhost endpoint to ${targetUrl}. Please complete one-time activation on this PC.`
          );
        } else {
          console.log(`\x1b[33mNotice:\x1b[0m ${check.message}`);
        }
        console.log('Initiating fresh PC activation...\n');
      }
    }
  }

  // Generate ephemeral X25519 keypair in memory for encrypted one-time handoff
  const keyPair = crypto.generateKeyPairSync('x25519');
  const clientPublicKeyPem = keyPair.publicKey.export({ type: 'spki', format: 'pem' }).toString();

  let sessionRespData: {
    sessionId: string;
    sessionCode: string;
    pollSecret: string;
    expiresAt: string;
    ttlSeconds: number;
    error?: string;
  };
  try {
    const resp = await fetch(`${serverUrl}/api/activation/session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        deviceIdHash: identity.deviceIdHash,
        deviceLabel: identity.deviceLabel,
        platform: identity.platform,
        arch: identity.arch,
        cliVersion: opts.cliVersion,
        clientPublicKeyPem,
      }),
      signal: AbortSignal.timeout(15_000),
    });
    sessionRespData = (await resp.json()) as typeof sessionRespData;
    if (!resp.ok || !sessionRespData.sessionId || !sessionRespData.sessionCode) {
      return {
        ok: false,
        errorCode: 'FAILED',
        message: sessionRespData.error || `Activation session creation failed (HTTP ${resp.status}).`,
      };
    }
  } catch (err) {
    return {
      ok: false,
      errorCode: 'NETWORK_UNAVAILABLE',
      message: `Unable to reach IRNIX SHUT activation server at ${serverUrl}: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  opts.onSessionCodeReady?.({
    sessionCode: sessionRespData.sessionCode,
    sessionId: sessionRespData.sessionId,
    expiresAt: sessionRespData.expiresAt,
    ttlSeconds: sessionRespData.ttlSeconds,
  });

  if (!opts.quiet) {
    console.log('');
    console.log('\x1b[1m\x1b[38;2;198;160;82mIRNIX SHUT ACTIVATION\x1b[0m');
    console.log('');
    console.log(`Your session code: \x1b[1m${sessionRespData.sessionCode}\x1b[0m`);
    console.log('');
    console.log('Open CMD and enter:');
    console.log('');
    console.log(`  \x1b[38;2;228;199;131magy ${sessionRespData.sessionCode}\x1b[0m`);
    console.log('');
    console.log(`Waiting for verification... (expires in ${sessionRespData.ttlSeconds}s)`);
  }

  const pollIntervalMs = opts.pollIntervalMs ?? 1200;
  const maxWaitMs = opts.maxWaitMs ?? sessionRespData.ttlSeconds * 1000 + 5000;
  const deadline = Date.now() + maxWaitMs;

  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, pollIntervalMs));
    try {
      const pollResp = await fetch(`${serverUrl}/api/activation/poll`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: sessionRespData.sessionId,
          pollSecret: sessionRespData.pollSecret,
        }),
        signal: AbortSignal.timeout(12_000),
      });
      const pollData = (await pollResp.json()) as {
        status?: string;
        message?: string;
        deviceIdHash?: string;
        deviceToken?: string;
        handoffBundle?: {
          alg: string;
          serverPublicKeyPem?: string;
          iv: string;
          tag: string;
          ciphertext: string;
        };
        registeredAt?: string;
      };

      if (pollData.status === 'pending') {
        continue;
      }

      if (pollData.status === 'verified') {
        const deviceToken = unsealClientHandoff(pollData, keyPair.privateKey, sessionRespData.sessionId);
        const registration: DeviceRegistrationRecord = {
          version: 1,
          deviceIdHash: pollData.deviceIdHash || identity.deviceIdHash,
          deviceToken,
          serverUrl,
          registeredAt: pollData.registeredAt || new Date().toISOString(),
          deviceLabel: identity.deviceLabel,
        };
        saveDeviceRegistration(registration);
        if (!opts.quiet) {
          console.log('');
          console.log('\x1b[32mActivation successful!\x1b[0m');
          console.log('Device registered permanently.');
          console.log('Starting IRNIX SHUT...');
          console.log('');
        }
        return {
          ok: true,
          alreadyRegistered: false,
          message: 'Activation successful!',
          registration,
        };
      }

      const errCode =
        pollData.status === 'expired'
          ? 'EXPIRED'
          : pollData.status === 'locked'
            ? 'LOCKED'
            : 'FAILED';
      return {
        ok: false,
        errorCode: errCode,
        message: pollData.message || `Activation stopped (${pollData.status || pollResp.status}).`,
      };
    } catch (err) {
      return {
        ok: false,
        errorCode: 'NETWORK_UNAVAILABLE',
        message: `Lost connection to activation server while waiting: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }

  return {
    ok: false,
    errorCode: 'EXPIRED',
    message: 'Activation session timed out waiting for CMD verification.',
  };
}

export async function verifyActivationCodeFromCmd(
  submittedCode: string,
  explicitServerUrl?: string
): Promise<{ ok: boolean; code?: string; message: string; reactivated?: boolean }> {
  let serverUrl: string;
  try {
    serverUrl = getActivationServerUrl(explicitServerUrl);
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Invalid activation server URL.',
    };
  }

  const identity = computeDeviceIdentity();
  try {
    const resp = await fetch(`${serverUrl}/api/activation/verify-session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionCode: submittedCode.trim(),
        verifierDeviceIdHash: identity.deviceIdHash,
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const json = (await resp.json().catch(() => ({}))) as {
      ok?: boolean;
      code?: string;
      message?: string;
      error?: string;
      reactivated?: boolean;
    };
    if (!resp.ok || !json.ok) {
      return {
        ok: false,
        code: json.code,
        message: json.message || json.error || `Verification rejected (HTTP ${resp.status}).`,
      };
    }
    return {
      ok: true,
      code: json.code,
      message: json.message || 'Session verified successfully! Device registered successfully.',
      reactivated: Boolean(json.reactivated),
    };
  } catch (err) {
    return {
      ok: false,
      message: `Unable to connect to IRNIX SHUT server at ${serverUrl}: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

export async function revokeCurrentDevice(explicitServerUrl?: string): Promise<{ ok: boolean; message: string }> {
  const loaded = loadDeviceRegistration(false);
  if (loaded.status === 'missing') {
    return { ok: false, message: 'No registered device credential found on this PC.' };
  }
  if (loaded.status === 'corrupted') {
    clearDeviceRegistration();
    return { ok: true, message: 'Corrupted local registration credential cleared.' };
  }

  const allowDevLocalhost = process.env.IRNIX_DEV === '1';
  const rawServer =
    explicitServerUrl ||
    process.env.IRNIX_ACTIVATION_URL ||
    (!allowDevLocalhost && isLoopbackHttpUrl(loaded.record.serverUrl) ? getActivationServerUrl() : loaded.record.serverUrl);
  const serverUrl = assertSecureActivationUrl(rawServer);
  try {
    const resp = await fetch(`${serverUrl}/api/activation/revoke`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${loaded.record.deviceToken}`,
        'X-IRNIX-Device-Id': loaded.record.deviceIdHash,
      },
      body: JSON.stringify({
        deviceIdHash: loaded.record.deviceIdHash,
        reason: 'User deactivated device via CLI',
      }),
      signal: AbortSignal.timeout(12_000),
    });
    const json = (await resp.json().catch(() => ({}))) as { ok?: boolean; message?: string; error?: string };
    clearDeviceRegistration();
    if (!resp.ok || !json.ok) {
      return {
        ok: false,
        message: json.message || json.error || `Server revocation returned HTTP ${resp.status} (local credential erased).`,
      };
    }
    return { ok: true, message: json.message || 'Device revoked and local credential erased.' };
  } catch (err) {
    return {
      ok: false,
      message: `Could not contact activation server (${err instanceof Error ? err.message : String(err)}). Local registration kept untouched.`,
    };
  }
}
