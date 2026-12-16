import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ActivationStatus } from './types.js';

export interface TokenSealAdapter {
  isAvailable(): boolean;
  encrypt(plainText: string): string;
  decrypt(cipherText: string): string;
}

export interface ActivationVaultRecord {
  deviceIdHash: string;
  encryptedToken: string | null;
  registeredAt: string | null;
  lastVerifiedAt: string | null;
  activationCount: number;
  deviceLabel: string;
}

interface PendingSession {
  sessionId: string;
  pollSecret: string;
  sessionCode: string;
  expiresAt: string;
}

export interface ActivationBridgeDeps {
  vaultFilePath: string;
  sealAdapter: TokenSealAdapter;
  getBackendUrl: () => string;
  appVersion: string;
  fetchFn?: typeof fetch;
  platform?: NodeJS.Platform;
  arch?: string;
  hostname?: string;
}

export function createActivationBridge(deps: ActivationBridgeDeps) {
  const fetchImpl = deps.fetchFn ?? fetch;
  const platform = deps.platform ?? process.platform;
  const arch = deps.arch ?? process.arch;
  const hostname = deps.hostname ?? os.hostname();
  let pending: PendingSession | null = null;

  const ensureVault = (): ActivationVaultRecord => {
    if (fs.existsSync(deps.vaultFilePath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(deps.vaultFilePath, 'utf-8')) as Partial<ActivationVaultRecord>;
        if (typeof parsed.deviceIdHash === 'string' && /^[a-f0-9]{64}$/.test(parsed.deviceIdHash)) {
          return {
            deviceIdHash: parsed.deviceIdHash,
            encryptedToken: typeof parsed.encryptedToken === 'string' ? parsed.encryptedToken : null,
            registeredAt: typeof parsed.registeredAt === 'string' ? parsed.registeredAt : null,
            lastVerifiedAt: typeof parsed.lastVerifiedAt === 'string' ? parsed.lastVerifiedAt : null,
            activationCount: typeof parsed.activationCount === 'number' ? parsed.activationCount : 0,
            deviceLabel: typeof parsed.deviceLabel === 'string' ? parsed.deviceLabel : `${hostname} (${platform})`,
          };
        }
      } catch {
        // Recreate below if corrupt
      }
    }

    const deviceIdHash = crypto
      .createHash('sha256')
      .update(`${hostname}|${platform}|${arch}|${crypto.randomBytes(16).toString('hex')}`)
      .digest('hex');

    const fresh: ActivationVaultRecord = {
      deviceIdHash,
      encryptedToken: null,
      registeredAt: null,
      lastVerifiedAt: null,
      activationCount: 0,
      deviceLabel: `${hostname} · IRNIX OS (${platform})`,
    };
    saveVault(fresh);
    return fresh;
  };

  const saveVault = (record: ActivationVaultRecord): void => {
    fs.mkdirSync(path.dirname(deps.vaultFilePath), { recursive: true });
    const tmpPath = `${deps.vaultFilePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(record, null, 2), { encoding: 'utf-8', mode: 0o600 });
    fs.renameSync(tmpPath, deps.vaultFilePath);
  };

  const readDecryptedToken = (vault: ActivationVaultRecord): string | null => {
    if (!vault.encryptedToken) return null;
    if (!deps.sealAdapter.isAvailable()) return null;
    try {
      return deps.sealAdapter.decrypt(vault.encryptedToken);
    } catch {
      return null;
    }
  };

  const storeToken = (vault: ActivationVaultRecord, rawToken: string): boolean => {
    if (!deps.sealAdapter.isAvailable()) return false;
    vault.encryptedToken = deps.sealAdapter.encrypt(rawToken);
    saveVault(vault);
    return true;
  };

  const buildStatus = (
    vault: ActivationVaultRecord,
    overrides: Partial<ActivationStatus>
  ): ActivationStatus => ({
    configured: Boolean(vault.encryptedToken),
    active: false,
    status: pending ? 'pending' : vault.encryptedToken ? 'active' : 'unregistered',
    deviceIdHash: vault.deviceIdHash,
    deviceLabel: vault.deviceLabel,
    backendUrl: deps.getBackendUrl(),
    registeredAt: vault.registeredAt,
    lastVerifiedAt: vault.lastVerifiedAt,
    activationCount: vault.activationCount,
    sessionId: pending?.sessionId ?? null,
    sessionCode: pending?.sessionCode ?? null,
    sessionExpiresAt: pending?.expiresAt ?? null,
    message: 'Device not registered yet.',
    secureStorageAvailable: deps.sealAdapter.isAvailable(),
    ...overrides,
  });

  const getStatus = async (verifyRemote = true): Promise<ActivationStatus> => {
    const vault = ensureVault();
    const token = readDecryptedToken(vault);

    if (!token) {
      if (vault.encryptedToken && !deps.sealAdapter.isAvailable()) {
        return buildStatus(vault, {
          status: 'error',
          active: false,
          message: 'OS credential encryption unavailable; encrypted device token cannot be unlocked.',
        });
      }
      return buildStatus(vault, {
        status: pending ? 'pending' : 'unregistered',
        active: false,
        message: pending
          ? `Enter code ${pending.sessionCode} on IRNIX SHUT to complete activation.`
          : 'This PC is not activated yet. Start an activation session below.',
      });
    }

    if (!verifyRemote) {
      return buildStatus(vault, {
        status: 'active',
        active: true,
        message: 'Encrypted device credential loaded locally.',
      });
    }

    const baseUrl = deps.getBackendUrl();
    try {
      const resp = await fetchImpl(`${baseUrl}/api/activation/verify-device`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          deviceIdHash: vault.deviceIdHash,
          deviceToken: token,
          cliVersion: deps.appVersion,
        }),
        signal: AbortSignal.timeout(8_000),
      });
      const json = (await resp.json().catch(() => ({}))) as {
        valid?: boolean;
        status?: string;
        message?: string;
        registeredAt?: string;
        lastVerifiedAt?: string;
        activationCount?: number;
      };
      if (resp.ok && json.valid) {
        vault.registeredAt = json.registeredAt || vault.registeredAt;
        vault.lastVerifiedAt = json.lastVerifiedAt || new Date().toISOString();
        if (typeof json.activationCount === 'number') {
          vault.activationCount = json.activationCount;
        }
        saveVault(vault);
        return buildStatus(vault, {
          active: true,
          status: 'active',
          message: json.message || 'Device license verified with IRNIX SHUT.',
        });
      }
      if (json.status === 'revoked') {
        vault.encryptedToken = null;
        saveVault(vault);
        return buildStatus(vault, {
          active: false,
          status: 'revoked',
          message: json.message || 'Device activation was revoked.',
        });
      }
      return buildStatus(vault, {
        active: false,
        status: 'error',
        message: json.message || `Verification returned HTTP ${resp.status}.`,
      });
    } catch {
      return buildStatus(vault, {
        active: true,
        status: 'offline',
        message: 'Offline mode: encrypted device credential verified locally; backend unreachable.',
      });
    }
  };

  const startSession = async (): Promise<ActivationStatus> => {
    const vault = ensureVault();
    if (!deps.sealAdapter.isAvailable()) {
      return buildStatus(vault, {
        status: 'error',
        message: 'Safe credential encryption is unavailable on this OS session; cannot seal device token.',
      });
    }

    const baseUrl = deps.getBackendUrl();
    try {
      const resp = await fetchImpl(`${baseUrl}/api/activation/session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          deviceIdHash: vault.deviceIdHash,
          deviceLabel: vault.deviceLabel,
          platform,
          arch,
          cliVersion: deps.appVersion,
        }),
        signal: AbortSignal.timeout(8_000),
      });
      const json = (await resp.json().catch(() => ({}))) as {
        sessionId?: string;
        pollSecret?: string;
        sessionCode?: string;
        expiresAt?: string;
        error?: string;
      };
      if (!resp.ok || !json.sessionId || !json.pollSecret || !json.sessionCode) {
        return buildStatus(vault, {
          status: 'error',
          message: json.error || `Activation server returned HTTP ${resp.status}.`,
        });
      }
      pending = {
        sessionId: json.sessionId,
        pollSecret: json.pollSecret,
        sessionCode: json.sessionCode,
        expiresAt: json.expiresAt || new Date(Date.now() + 10 * 60_000).toISOString(),
      };
      return buildStatus(vault, {
        status: 'pending',
        message: `Verify session code ${pending.sessionCode} inside IRNIX SHUT Device Activation portal.`,
      });
    } catch (err) {
      return buildStatus(vault, {
        status: 'offline',
        message: `Cannot reach activation server (${err instanceof Error ? err.message : 'network error'}).`,
      });
    }
  };

  const pollSession = async (): Promise<ActivationStatus> => {
    const vault = ensureVault();
    if (!pending) {
      return getStatus(true);
    }
    const baseUrl = deps.getBackendUrl();
    try {
      const resp = await fetchImpl(`${baseUrl}/api/activation/poll`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: pending.sessionId,
          pollSecret: pending.pollSecret,
        }),
        signal: AbortSignal.timeout(8_000),
      });
      const json = (await resp.json().catch(() => ({}))) as {
        status?: string;
        deviceToken?: string;
        message?: string;
        error?: string;
      };
      if (json.status === 'verified' && json.deviceToken) {
        const sealed = storeToken(vault, json.deviceToken);
        if (!sealed) {
          return buildStatus(vault, {
            status: 'error',
            message: 'Activation verified remotely, but OS encrypted token storage failed.',
          });
        }
        vault.registeredAt = vault.registeredAt || new Date().toISOString();
        vault.lastVerifiedAt = new Date().toISOString();
        vault.activationCount += 1;
        saveVault(vault);
        pending = null;
        return buildStatus(vault, {
          active: true,
          status: 'active',
          message: 'Device permanently activated and token encrypted in OS credential storage.',
        });
      }
      if (json.status === 'expired' || resp.status === 410) {
        pending = null;
        return buildStatus(vault, {
          status: 'unregistered',
          message: 'Activation code expired. Start a new session when ready.',
        });
      }
      return buildStatus(vault, {
        status: 'pending',
        message: json.message || `Waiting for confirmation of code ${pending.sessionCode}.`,
      });
    } catch {
      return buildStatus(vault, {
        status: 'offline',
        message: 'Unable to reach activation server while polling session.',
      });
    }
  };

  const revokeLocalDevice = async (confirmed: boolean, reason?: string): Promise<ActivationStatus> => {
    const vault = ensureVault();
    if (!confirmed) {
      return buildStatus(vault, {
        status: vault.encryptedToken ? 'active' : 'unregistered',
        active: Boolean(vault.encryptedToken),
        message: 'Confirmation required before revoking local device license.',
      });
    }
    const token = readDecryptedToken(vault);
    if (token) {
      const baseUrl = deps.getBackendUrl();
      await fetchImpl(`${baseUrl}/api/activation/revoke`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          deviceIdHash: vault.deviceIdHash,
          deviceToken: token,
          reason: reason || 'User revoked from IRNIX OS Windows',
        }),
        signal: AbortSignal.timeout(6_000),
      }).catch(() => undefined);
    }
    vault.encryptedToken = null;
    pending = null;
    saveVault(vault);
    return buildStatus(vault, {
      active: false,
      status: 'revoked',
      message: 'Local activation token cleared and revocation submitted.',
    });
  };

  return {
    getStatus,
    startSession,
    pollSession,
    revokeLocalDevice,
  };
}
