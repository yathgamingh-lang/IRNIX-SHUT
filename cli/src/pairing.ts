import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

export interface PairingChallenge {
  code: string;
  expiresAt: number;
  used: boolean;
  failedAttempts: number;
  locked: boolean;
}

export interface PairingStatus {
  paired: boolean;
  pairedAt?: string;
  peerPid?: number;
  terminalLabel?: string;
}

export function getDefaultPipePath(): string {
  if (process.platform === 'win32') {
    return '\\\\.\\pipe\\irnix-shut-pairing';
  }
  return path.join(os.tmpdir(), 'irnix-shut-pairing.sock');
}

export function createPairingCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(6);
  let suffix = '';
  for (let i = 0; i < 6; i++) {
    suffix += alphabet[bytes[i] % alphabet.length];
  }
  return `IRN-${suffix}`;
}

export class PairingCoordinator {
  public challenge: PairingChallenge;
  public status: PairingStatus = { paired: false };
  private server: net.Server | null = null;
  private onEvent?: (msg: { type: string; text?: string; peerPid?: number }) => void;
  private pairResolvers: Array<(status: PairingStatus) => void> = [];

  constructor(
    public readonly pipePath: string = getDefaultPipePath(),
    public readonly ttlMs: number = 120_000,
    onEvent?: (msg: { type: string; text?: string; peerPid?: number }) => void
  ) {
    this.onEvent = onEvent;
    this.challenge = {
      code: createPairingCode(),
      expiresAt: Date.now() + ttlMs,
      used: false,
      failedAttempts: 0,
      locked: false,
    };
  }

  public waitForPairing(timeoutMs = 120_000): Promise<PairingStatus> {
    if (this.status.paired) {
      return Promise.resolve(this.status);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error('Two-terminal pairing timed out.'));
      }, timeoutMs);
      this.pairResolvers.push((st) => {
        clearTimeout(timer);
        resolve(st);
      });
    });
  }

  public regenerateCode(): string {
    this.challenge = {
      code: createPairingCode(),
      expiresAt: Date.now() + this.ttlMs,
      used: false,
      failedAttempts: 0,
      locked: false,
    };
    return this.challenge.code;
  }

  public verifyCode(
    submitted: string,
    peerPid?: number,
    terminalLabel?: string
  ): { ok: boolean; reason?: string } {
    if (this.challenge.locked) {
      return { ok: false, reason: 'Pairing locked after 5 invalid attempts. Restart or regenerate code.' };
    }
    if (this.challenge.used) {
      return { ok: false, reason: 'Pairing code was already used. Generate a new code in Terminal 1.' };
    }
    if (Date.now() > this.challenge.expiresAt) {
      return { ok: false, reason: 'Pairing code expired (120s TTL). Regenerate a new code.' };
    }

    const expectedBuf = Buffer.from(this.challenge.code.trim().toUpperCase(), 'utf8');
    const actualBuf = Buffer.from(submitted.trim().toUpperCase(), 'utf8');
    const match =
      expectedBuf.length === actualBuf.length && crypto.timingSafeEqual(expectedBuf, actualBuf);

    if (!match) {
      this.challenge.failedAttempts += 1;
      if (this.challenge.failedAttempts >= 5) {
        this.challenge.locked = true;
      }
      return {
        ok: false,
        reason: `Invalid pairing code (${this.challenge.failedAttempts}/5 attempts).`,
      };
    }

    this.challenge.used = true;
    this.status = {
      paired: true,
      pairedAt: new Date().toISOString(),
      peerPid,
      terminalLabel: terminalLabel || 'Terminal 2 (agy)',
    };
    this.onEvent?.({ type: 'paired', peerPid });
    while (this.pairResolvers.length > 0) {
      const resolve = this.pairResolvers.shift();
      resolve?.(this.status);
    }
    return { ok: true };
  }

  public start(): Promise<void> {
    return new Promise((resolve, reject) => {
      if (process.platform !== 'win32' && fs.existsSync(this.pipePath)) {
        try {
          fs.unlinkSync(this.pipePath);
        } catch {
          // Ignore stale socket unlink error
        }
      }

      const server = net.createServer((socket) => {
        let buffer = '';
        socket.on('data', (chunk) => {
          buffer += chunk.toString('utf8');
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';
          for (const line of lines) {
            if (!line.trim()) continue;
            try {
              const payload = JSON.parse(line) as {
                action: string;
                code?: string;
                pid?: number;
                label?: string;
                command?: string;
              };
              if (payload.action === 'pair') {
                const verdict = this.verifyCode(payload.code || '', payload.pid, payload.label);
                socket.write(`${JSON.stringify(verdict)}\n`);
              } else if (payload.action === 'relay' && this.status.paired) {
                this.onEvent?.({ type: 'relay', text: payload.command || '' });
                socket.write(`${JSON.stringify({ ok: true })}\n`);
              } else if (payload.action === 'status') {
                socket.write(`${JSON.stringify({ ok: true, status: this.status })}\n`);
              } else {
                socket.write(`${JSON.stringify({ ok: false, reason: 'Unauthorized or unknown action.' })}\n`);
              }
            } catch {
              socket.write(`${JSON.stringify({ ok: false, reason: 'Malformed JSON packet.' })}\n`);
            }
          }
        });
      });

      server.on('error', reject);
      server.listen(this.pipePath, () => {
        this.server = server;
        resolve();
      });
    });
  }

  public stop(): Promise<void> {
    return new Promise((resolve) => {
      if (!this.server) {
        resolve();
        return;
      }
      this.server.close(() => {
        if (process.platform !== 'win32' && fs.existsSync(this.pipePath)) {
          try {
            fs.unlinkSync(this.pipePath);
          } catch {
            // ignore
          }
        }
        this.server = null;
        resolve();
      });
    });
  }
}

export function sendPairingRequest(
  pipePath: string,
  payload: Record<string, unknown>
): Promise<{ ok: boolean; reason?: string; status?: PairingStatus }> {
  return new Promise((resolve, reject) => {
    const client = net.createConnection(pipePath, () => {
      client.write(`${JSON.stringify(payload)}\n`);
    });
    let buffer = '';
    client.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      if (buffer.includes('\n')) {
        const firstLine = buffer.split('\n')[0];
        client.end();
        try {
          resolve(JSON.parse(firstLine) as { ok: boolean; reason?: string; status?: PairingStatus });
        } catch (err) {
          reject(err);
        }
      }
    });
    client.on('error', (err) => {
      reject(err);
    });
  });
}
