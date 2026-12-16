import { execFile } from 'node:child_process';
import type { CommandResult, CommandRunner } from './types.js';

const DEFAULT_TIMEOUT_MS = 10_000;
const MAX_BUFFER_BYTES = 4 * 1024 * 1024;

export function createExecFileRunner(): CommandRunner {
  return {
    exec(file, args, options = {}) {
      const timeout = Math.min(Math.max(options.timeoutMs ?? DEFAULT_TIMEOUT_MS, 500), 30_000);
      return new Promise<CommandResult>((resolve) => {
        execFile(
          file,
          args,
          {
            windowsHide: true,
            shell: false,
            timeout,
            maxBuffer: MAX_BUFFER_BYTES,
            cwd: options.cwd,
          },
          (error, stdout, stderr) => {
            if (!error) {
              resolve({
                exitCode: 0,
                stdout: String(stdout || ''),
                stderr: String(stderr || ''),
              });
              return;
            }
            const errObj = error as NodeJS.ErrnoException & { killed?: boolean; signal?: string; code?: number | string };
            const exitCode = typeof errObj.code === 'number' ? errObj.code : 1;
            resolve({
              exitCode,
              stdout: String(stdout || ''),
              stderr: String(stderr || ''),
              timedOut: Boolean(errObj.killed || errObj.signal === 'SIGTERM'),
              error: errObj.message || 'Command failed',
            });
          }
        );
      });
    },
  };
}

export const defaultCommandRunner = createExecFileRunner();

export async function runPowerShellJson<T>(
  runner: CommandRunner,
  script: string,
  timeoutMs = 8_000
): Promise<{ ok: true; data: T } | { ok: false; reason: string }> {
  const res = await runner.exec(
    'powershell.exe',
    ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
    { timeoutMs }
  );
  if (res.exitCode !== 0 && !res.stdout.trim()) {
    return { ok: false, reason: res.stderr.trim() || res.error || `PowerShell exited with code ${res.exitCode}` };
  }
  const raw = res.stdout.trim();
  if (!raw) {
    return { ok: false, reason: 'PowerShell returned empty output.' };
  }
  try {
    return { ok: true, data: JSON.parse(raw) as T };
  } catch (err) {
    return {
      ok: false,
      reason: `Unable to parse PowerShell JSON output: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}
