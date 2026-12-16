import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_GITHUB_SLUG, DEFAULT_PRODUCTION_URL } from './productionConfig.js';

export interface CliAuthSession {
  uid?: string;
  email: string;
  displayName?: string;
  emailVerified?: boolean;
  quotaLabel?: string;
  idToken?: string;
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: string;
  provider: 'firebase-google' | 'google' | 'local';
}

export interface CliConfig {
  model: string;
  thinkingLevel: 'Low' | 'Medium' | 'High';
  ollamaUrl: string;
  studioUrl: string;
  activationUrl?: string;
  manifestUrl?: string;
  githubRepo?: string;
  installedVersion?: string;
}

export function isLoopbackHttpUrl(rawUrl: string | null | undefined): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.toLowerCase();
    return (
      parsed.protocol === 'http:' &&
      (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]')
    );
  } catch {
    return false;
  }
}

export function getIrnixHomeDir(): string {
  const custom = (process.env.IRNIX_HOME || '').trim();
  const dir = custom ? path.resolve(custom) : path.join(os.homedir(), '.irnix-shut');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  return dir;
}

export function getCliConfig(): CliConfig {
  const cfgPath = path.join(getIrnixHomeDir(), 'config.json');
  const allowDevLocalhost = process.env.IRNIX_DEV === '1';
  const configuredProd = (process.env.IRNIX_PRODUCTION_URL || DEFAULT_PRODUCTION_URL).replace(/\/+$/, '');
  const envStudio = (process.env.IRNIX_STUDIO_URL || '').trim().replace(/\/+$/, '');
  const envActivation = (process.env.IRNIX_ACTIVATION_URL || '').trim().replace(/\/+$/, '');

  const defaultStudio = envStudio || (allowDevLocalhost ? 'http://localhost:3000' : configuredProd);
  const defaultActivation = envActivation || defaultStudio;
  const defaults: CliConfig = {
    model: 'IRNIX CORE',
    thinkingLevel: 'High',
    ollamaUrl: 'http://localhost:11434',
    studioUrl: defaultStudio,
    activationUrl: defaultActivation,
    manifestUrl: `${defaultStudio}/api/releases/manifest.json`,
    githubRepo: process.env.IRNIX_GITHUB_REPO || DEFAULT_GITHUB_SLUG,
  };
  if (!fs.existsSync(cfgPath)) {
    return defaults;
  }
  try {
    const rawText = fs.readFileSync(cfgPath, 'utf8').replace(/^\uFEFF/, '');
    const parsed = JSON.parse(rawText) as Partial<CliConfig>;
    const merged: CliConfig = { ...defaults, ...parsed };
    let migrated = false;

    // Safely migrate stale http://localhost:3000 / 127.0.0.1 entries from earlier builds
    // unless intentional local development is enabled via IRNIX_DEV=1 or env overrides.
    if (!allowDevLocalhost && !envStudio && isLoopbackHttpUrl(merged.studioUrl)) {
      merged.studioUrl = configuredProd;
      migrated = true;
    }
    if (!allowDevLocalhost && !envActivation && isLoopbackHttpUrl(merged.activationUrl)) {
      merged.activationUrl = merged.studioUrl;
      migrated = true;
    }
    if (!allowDevLocalhost && !envStudio && isLoopbackHttpUrl(merged.manifestUrl)) {
      merged.manifestUrl = `${merged.studioUrl.replace(/\/+$/, '')}/api/releases/manifest.json`;
      migrated = true;
    }

    if (envStudio) {
      merged.studioUrl = envStudio;
    }
    if (envActivation) {
      merged.activationUrl = envActivation;
    }

    if (!merged.manifestUrl && merged.studioUrl) {
      merged.manifestUrl = `${merged.studioUrl.replace(/\/+$/, '')}/api/releases/manifest.json`;
    }
    if (!merged.activationUrl && merged.studioUrl) {
      merged.activationUrl = merged.studioUrl.replace(/\/+$/, '');
    }

    if (migrated) {
      try {
        fs.writeFileSync(cfgPath, JSON.stringify(merged, null, 2), { mode: 0o600 });
      } catch {
        // Non-fatal if read-only
      }
    }
    return merged;
  } catch {
    return defaults;
  }
}

export function saveCliConfig(partial: Partial<CliConfig>): CliConfig {
  const next = { ...getCliConfig(), ...partial };
  const cfgPath = path.join(getIrnixHomeDir(), 'config.json');
  fs.writeFileSync(cfgPath, JSON.stringify(next, null, 2), { mode: 0o600 });
  return next;
}

function getSessionFilePath(): string {
  return path.join(getIrnixHomeDir(), 'session.dat');
}

function deriveCliPosixSealKey(): Buffer {
  const sysId = ['/etc/machine-id', '/var/lib/dbus/machine-id']
    .map((p) => {
      try {
        return fs.existsSync(p) ? fs.readFileSync(p, 'utf8').trim() : '';
      } catch {
        return '';
      }
    })
    .find(Boolean) || '';
  const material = `${process.platform}|${os.arch()}|${os.hostname()}|${os.homedir()}|${sysId}`;
  return Buffer.from(
    crypto.hkdfSync(
      'sha256',
      Buffer.from(material, 'utf8'),
      Buffer.from(os.homedir(), 'utf8'),
      Buffer.from('irnix-cli-session-seal-v1', 'utf8'),
      32
    )
  );
}

function dpapiProtect(plainText: string): string {
  if (process.platform !== 'win32') {
    const key = deriveCliPosixSealKey();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `POSIX_SEAL:${JSON.stringify({
      iv: iv.toString('base64'),
      tag: tag.toString('base64'),
      ct: encrypted.toString('base64'),
    })}`;
  }
  const b64 = Buffer.from(plainText, 'utf8').toString('base64');
  const script = `Add-Type -AssemblyName System.Security; $bytes = [Convert]::FromBase64String('${b64}'); $enc = [System.Security.Cryptography.ProtectedData]::Protect($bytes, $null, 'CurrentUser'); [Convert]::ToBase64String($enc)`;
  const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8' });
  return `DPAPI:${out.trim()}`;
}

function dpapiUnprotect(stored: string): string {
  if (stored.startsWith('DPAPI:')) {
    if (process.platform !== 'win32') {
      throw new Error('Windows DPAPI session cannot be decrypted on non-Windows host.');
    }
    const b64 = stored.slice(6).trim();
    const script = `Add-Type -AssemblyName System.Security; $bytes = [Convert]::FromBase64String('${b64}'); $dec = [System.Security.Cryptography.ProtectedData]::Unprotect($bytes, $null, 'CurrentUser'); [Convert]::ToBase64String($dec)`;
    const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8' });
    return Buffer.from(out.trim(), 'base64').toString('utf8');
  }
  if (stored.startsWith('POSIX_SEAL:')) {
    const payload = JSON.parse(stored.slice('POSIX_SEAL:'.length)) as {
      iv: string;
      tag: string;
      ct: string;
    };
    const key = deriveCliPosixSealKey();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(payload.iv, 'base64'));
    decipher.setAuthTag(Buffer.from(payload.tag, 'base64'));
    const plain = Buffer.concat([
      decipher.update(Buffer.from(payload.ct, 'base64')),
      decipher.final(),
    ]);
    return plain.toString('utf8');
  }
  if (stored.startsWith('PLAIN_FALLBACK:')) {
    // Read-only legacy migration support on POSIX; new writes always seal cleanly
    if (process.platform === 'win32') {
      throw new Error('Legacy unsealed session rejected on Windows; re-login with DPAPI.');
    }
    return Buffer.from(stored.slice('PLAIN_FALLBACK:'.length), 'base64').toString('utf8');
  }
  throw new Error('Unrecognized CLI session format.');
}

export function getSavedSession(): CliAuthSession | null {
  const file = getSessionFilePath();
  if (!fs.existsSync(file)) return null;
  try {
    const raw = fs.readFileSync(file, 'utf8');
    const decrypted = dpapiUnprotect(raw);
    const session = JSON.parse(decrypted) as CliAuthSession;
    if (!session.email) return null;
    return session;
  } catch {
    return null;
  }
}

export function saveSession(session: CliAuthSession): void {
  const file = getSessionFilePath();
  const payload = dpapiProtect(JSON.stringify(session));
  const tmpFile = `${file}.tmp.${process.pid}`;
  fs.writeFileSync(tmpFile, payload, { mode: 0o600, encoding: 'utf8' });
  fs.renameSync(tmpFile, file);
}

export function clearSession(): void {
  const file = getSessionFilePath();
  if (fs.existsSync(file)) {
    fs.unlinkSync(file);
  }
}

/**
 * Starts a Firebase Google Signup/Login browser handoff over a localhost loopback port.
 * The web portal signs the user in via Firebase Auth (`signInWithPopup(auth, googleProvider)`),
 * creates/updates their Firestore `/users/{uid}` profile, and posts the Firebase ID token back.
 * The CLI independently verifies the ID token with the backend before saving via Windows DPAPI.
 */
export async function startFirebaseBrowserLogin(
  studioUrl: string,
  switchAccount = false
): Promise<{
  authUrl: string;
  waitForCallback: () => Promise<CliAuthSession>;
}> {
  const base = studioUrl.replace(/\/+$/, '');
  const state = crypto.randomBytes(24).toString('hex');

  const server = http.createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const callbackUrl = `http://127.0.0.1:${addr.port}/firebase-callback`;

  const params = new URLSearchParams({
    cli_auth: '1',
    callback: callbackUrl,
    state,
  });
  if (switchAccount) params.set('switch', '1');
  const authUrl = `${base}/?${params.toString()}`;

  const allowedOrigin = new URL(base).origin;

  const waitForCallback = () =>
    new Promise<CliAuthSession>((resolve, reject) => {
      const timeout = setTimeout(() => {
        server.close();
        reject(new Error('Firebase Google authentication timed out after 180 seconds.'));
      }, 180_000);

      server.on('request', async (req, res) => {
        res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
        res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
        res.setHeader('Cache-Control', 'no-store');

        if (req.method === 'OPTIONS') {
          res.writeHead(204);
          res.end();
          return;
        }

        const requestPath = (req.url || '').split('?')[0];
        if (requestPath !== '/firebase-callback') {
          res.writeHead(404);
          res.end('Not found');
          return;
        }

        if (req.method !== 'POST') {
          res.writeHead(405, { Allow: 'POST, OPTIONS', 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: 'Method Not Allowed. Submit Firebase ID token via POST JSON body.' }));
          return;
        }

        try {
          const chunks: Buffer[] = [];
          let totalBytes = 0;
          for await (const chunk of req) {
            const buf = chunk as Buffer;
            totalBytes += buf.length;
            if (totalBytes > 256 * 1024) {
              throw new Error('Callback payload exceeds 256 KB limit.');
            }
            chunks.push(buf);
          }
          const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
            state?: string;
            idToken?: string;
          };
          const returnedState = String(body.state || '');
          const idToken = String(body.idToken || '');

          const stateValid =
            returnedState.length === state.length &&
            crypto.timingSafeEqual(Buffer.from(returnedState, 'utf8'), Buffer.from(state, 'utf8'));

          if (!stateValid || !idToken) {
            throw new Error('Invalid CSRF state or missing Firebase ID token.');
          }

          const verifyResp = await fetch(`${base}/api/cli-auth/verify`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ idToken }),
          });
          const verified = (await verifyResp.json()) as {
            uid?: string;
            email?: string;
            displayName?: string;
            emailVerified?: boolean;
            error?: string;
          };
          if (!verifyResp.ok || !verified.email) {
            throw new Error(verified.error || 'Firebase ID token verification failed.');
          }

          const session: CliAuthSession = {
            uid: verified.uid,
            email: verified.email,
            displayName: verified.displayName,
            emailVerified: Boolean(verified.emailVerified),
            idToken,
            provider: 'firebase-google',
          };
          saveSession(session);
          clearTimeout(timeout);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true, email: session.email }));
          server.close();
          resolve(session);
        } catch (err) {
          clearTimeout(timeout);
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : 'Auth failed' }));
          server.close();
          reject(err);
        }
      });
    });

  return { authUrl, waitForCallback };
}
