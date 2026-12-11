import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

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
  // Public Windows builds must use the hosted HTTPS service by default.
  // Local development can still explicitly set IRNIX_STUDIO_URL / IRNIX_ACTIVATION_URL.
  const productionDefault = 'https://irnix-shut.onrender.com';
  const defaultStudio = (process.env.IRNIX_STUDIO_URL || productionDefault).replace(/\/+$/, '');
  const defaultActivation = (process.env.IRNIX_ACTIVATION_URL || defaultStudio).replace(/\/+$/, '');
  const defaults: CliConfig = {
    model: 'IRNIX CORE',
    thinkingLevel: 'High',
    ollamaUrl: 'http://localhost:11434',
    studioUrl: defaultStudio,
    activationUrl: defaultActivation,
    manifestUrl: `${defaultStudio}/api/releases/manifest.json`,
    githubRepo: process.env.IRNIX_GITHUB_REPO || 'yathgamingh-lang/IRNIX-SHUT',
  };
  if (!fs.existsSync(cfgPath)) {
    return defaults;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as Partial<CliConfig>;
    const isLoopback = (value?: string) => {
      if (!value) return false;
      try {
        const host = new URL(value).hostname.toLowerCase();
        return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
      } catch {
        return false;
      }
    };
    const migrateStudio = !process.env.IRNIX_STUDIO_URL && isLoopback(parsed.studioUrl);
    const migrateActivation = !process.env.IRNIX_ACTIVATION_URL && isLoopback(parsed.activationUrl);
    const merged = { ...defaults, ...parsed };
    if (migrateStudio) merged.studioUrl = defaultStudio;
    if (migrateActivation) merged.activationUrl = defaultActivation;
    if ((!parsed.manifestUrl || migrateStudio) && merged.studioUrl) {
      merged.manifestUrl = `${merged.studioUrl.replace(/\/+$/, '')}/api/releases/manifest.json`;
    }
    if (!parsed.activationUrl || migrateActivation) {
      merged.activationUrl = defaultActivation;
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

function dpapiProtect(plainText: string): string {
  if (process.platform !== 'win32') {
    return `PLAIN_FALLBACK:${Buffer.from(plainText, 'utf8').toString('base64')}`;
  }
  try {
    const b64 = Buffer.from(plainText, 'utf8').toString('base64');
    const script = `Add-Type -AssemblyName System.Security; $bytes = [Convert]::FromBase64String('${b64}'); $enc = [System.Security.Cryptography.ProtectedData]::Protect($bytes, $null, 'CurrentUser'); [Convert]::ToBase64String($enc)`;
    const out = execFileSync('powershell.exe', ['-NoProfile', '-Command', script], { encoding: 'utf8' });
    return `DPAPI:${out.trim()}`;
  } catch {
    return `PLAIN_FALLBACK:${Buffer.from(plainText, 'utf8').toString('base64')}`;
  }
}

function dpapiUnprotect(stored: string): string {
  if (stored.startsWith('DPAPI:') && process.platform === 'win32') {
    const b64 = stored.slice(6).trim();
    const script = `Add-Type -AssemblyName System.Security; $bytes = [Convert]::FromBase64String('${b64}'); $dec = [System.Security.Cryptography.ProtectedData]::Unprotect($bytes, $null, 'CurrentUser'); [Convert]::ToBase64String($dec)`;
    const out = execFileSync('powershell.exe', ['-NoProfile', '-Command', script], { encoding: 'utf8' });
    return Buffer.from(out.trim(), 'base64').toString('utf8');
  }
  if (stored.startsWith('PLAIN_FALLBACK:')) {
    return Buffer.from(stored.slice('PLAIN_FALLBACK:'.length), 'base64').toString('utf8');
  }
  return stored;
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
  fs.writeFileSync(file, payload, { mode: 0o600 });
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
        res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

        if (req.method === 'OPTIONS') {
          res.writeHead(204);
          res.end();
          return;
        }

        if (!req.url?.startsWith('/firebase-callback')) {
          res.writeHead(404);
          res.end('Not found');
          return;
        }

        try {
          let returnedState = '';
          let idToken = '';

          if (req.method === 'POST') {
            const chunks: Buffer[] = [];
            for await (const chunk of req) chunks.push(chunk as Buffer);
            const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
              state?: string;
              idToken?: string;
            };
            returnedState = String(body.state || '');
            idToken = String(body.idToken || '');
          } else {
            const url = new URL(req.url, callbackUrl);
            returnedState = url.searchParams.get('state') || '';
            idToken = url.searchParams.get('idToken') || '';
          }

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
