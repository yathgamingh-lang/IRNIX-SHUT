import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { promisify } from 'node:util';
import express from 'express';
import { createActivationService, maskDeviceId, SlidingWindowRateLimiter } from './activation.ts';
import { registerActivationRoutes } from './activationRoutes.ts';
import { initDbSchema } from './db.ts';
import { generateOneCommandInstallScript } from './distribution.ts';

const execFileAsync = promisify(execFile);

const ROOT_DIR = process.cwd();
const IRNIX_BIN = path.resolve(ROOT_DIR, 'cli', 'dist', 'irnix.js');
const AGY_BIN = path.resolve(ROOT_DIR, 'cli', 'dist', 'agy.js');

async function createIsolatedTestEnv(prefix = 'irnix-act-test-') {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const dbPath = path.join(tmpDir, 'test.db');
  const irnixHome = path.join(tmpDir, 'irnix-home');
  fs.mkdirSync(irnixHome, { recursive: true });

  const db = new DatabaseSync(dbPath);
  initDbSchema(db);
  const service = createActivationService(db);

  const app = express();
  app.use(express.json());
  registerActivationRoutes(app, service);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  return {
    tmpDir,
    dbPath,
    irnixHome,
    db,
    service,
    server,
    baseUrl,
    async cleanup() {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      try {
        db.close();
      } catch {
        // ignore
      }
      fs.rmSync(tmpDir, { recursive: true, force: true });
    },
  };
}

function makeCliEnv(
  irnixHome: string,
  baseUrl: string,
  deviceSeed: string,
  extra: Record<string, string> = {}
): NodeJS.ProcessEnv {
  return {
    ...process.env,
    IRNIX_HOME: irnixHome,
    IRNIX_ACTIVATION_URL: baseUrl,
    IRNIX_STUDIO_URL: baseUrl,
    IRNIX_DEVICE_SEED: deviceSeed,
    ...extra,
  };
}

test('Scenario 1 & 13: Windows wrappers, auto-bootstrap install logic, space-safe quoting, and help commands', async () => {
  const rootInstall = fs.readFileSync(path.resolve(ROOT_DIR, 'install.ps1'), 'utf8');
  const psWrapper = fs.readFileSync(path.resolve(ROOT_DIR, 'cli', 'installer', 'irnix.ps1'), 'utf8');
  const cmdWrapper = fs.readFileSync(path.resolve(ROOT_DIR, 'cli', 'installer', 'agy.cmd'), 'utf8');
  const uninstallPs = fs.readFileSync(path.resolve(ROOT_DIR, 'uninstall.ps1'), 'utf8');
  const generatedInstall = generateOneCommandInstallScript(
    'https://irnix.example.org',
    'https://irnix.example.org/api/releases/manifest.json'
  );

  // Quotes handle spaces in %LOCALAPPDATA% / user profiles & auto-bootstrap downloads official installer
  assert.match(psWrapper, /Invoke-WebRequest/);
  assert.match(psWrapper, /Join-Path \$env:LOCALAPPDATA ['"]IRNIX-SHUT['"]/);
  assert.match(psWrapper, /& "\$TargetExe" @args/);
  assert.match(cmdWrapper, /"%BIN_DIR%agy\.exe" %\*/);
  assert.match(uninstallPs, /WM_SETTINGCHANGE|Environment/);
  assert.match(uninstallPs, /deactivate/);
  assert.match(rootInstall, /\$ActivationUrl/);
  assert.match(rootInstall, /cfg\['activationUrl'\]\s*=/);
  assert.match(generatedInstall, /(?:\["activationUrl"\]|activationUrl)\s*=\s*\$BaseUrl/);

  // Compiled CLI entrypoints present & respond cleanly to --help
  assert.equal(fs.existsSync(IRNIX_BIN), true, 'cli/dist/irnix.js must be compiled');
  assert.equal(fs.existsSync(AGY_BIN), true, 'cli/dist/agy.js must be compiled');

  const irnixHelp = await execFileAsync(process.execPath, [IRNIX_BIN, '--help'], { timeout: 10_000 });
  assert.match(irnixHelp.stdout, /IRNIX SHUT CLI/);
  assert.match(irnixHelp.stdout, /agy <SESSION-CODE>/);

  const agyHelp = await execFileAsync(process.execPath, [AGY_BIN, '--help'], { timeout: 10_000 });
  assert.match(agyHelp.stdout, /agy <SESSION-CODE>/);

  // Non-HTTPS remote URL must be blocked while loopback is permitted locally
  const { assertSecureActivationUrl } = await import('../../cli/dist/deviceActivation.js');
  assert.throws(() => assertSecureActivationUrl('http://remote-untrusted.example.com'), /requires HTTPS/i);
  assert.equal(assertSecureActivationUrl('https://irnix.example.org/'), 'https://irnix.example.org');
  assert.equal(assertSecureActivationUrl('http://127.0.0.1:3000/'), 'http://127.0.0.1:3000');
});

test('Scenarios 2, 3, 7, 8, 9: Full E2E activation -> DPAPI/AES storage -> server restart persistence -> instant irnix launch', async () => {
  const ctx = await createIsolatedTestEnv('irnix-e2e-main-');
  const seed = 'win11-workstation-pc-alpha-01';
  const prevEnv = {
    IRNIX_HOME: process.env.IRNIX_HOME,
    IRNIX_ACTIVATION_URL: process.env.IRNIX_ACTIVATION_URL,
    IRNIX_STUDIO_URL: process.env.IRNIX_STUDIO_URL,
    IRNIX_DEVICE_SEED: process.env.IRNIX_DEVICE_SEED,
  };

  try {
    process.env.IRNIX_HOME = ctx.irnixHome;
    process.env.IRNIX_ACTIVATION_URL = ctx.baseUrl;
    process.env.IRNIX_STUDIO_URL = ctx.baseUrl;
    process.env.IRNIX_DEVICE_SEED = seed;

    const { ensureDeviceRegisteredAndVerified, computeDeviceIdentity, getDeviceRegistrationPath } = await import(
      '../../cli/dist/deviceActivation.js'
    );

    const identity = computeDeviceIdentity();
    let capturedCode = '';

    // Step 2 & 3: First-time unregistered PC starts session, then spawned CMD `agy <CODE>` verifies
    const activationPromise = ensureDeviceRegisteredAndVerified({
      cliVersion: '1.0.0',
      explicitServerUrl: ctx.baseUrl,
      pollIntervalMs: 80,
      maxWaitMs: 8000,
      quiet: true,
      onSessionCodeReady: (info: { sessionCode: string }) => {
        capturedCode = info.sessionCode;
        // Spawn real CMD companion CLI `agy <SESSION-CODE>`
        execFile(
          process.execPath,
          [AGY_BIN, info.sessionCode],
          { env: makeCliEnv(ctx.irnixHome, ctx.baseUrl, seed), timeout: 8000 },
          (err, stdout) => {
            assert.ifError(err);
            assert.match(stdout, /Session verified successfully!/);
            assert.match(stdout, /Device registered successfully\./);
            assert.doesNotMatch(stdout, /irnix_dev_/);
          }
        );
      },
    });

    const outcome = await activationPromise;
    assert.equal(outcome.ok, true);
    assert.equal(outcome.alreadyRegistered, false);
    assert.match(capturedCode, /^[A-Z0-9]{4}-[A-Z0-9]{4}$/);

    // Verify encrypted local registration file exists without plaintext secrets
    const regFile = getDeviceRegistrationPath();
    assert.equal(fs.existsSync(regFile), true);
    const rawDisk = fs.readFileSync(regFile, 'utf8');
    assert.doesNotMatch(rawDisk, /irnix_dev_/);
    assert.match(rawDisk, /^(POSIX_SEAL:|DPAPI_DEV:)/);

    // Verify DB hashed session code & HMAC device token cleanly (never plaintext)
    const sessionRow = ctx.db
      .prepare('SELECT code_hash, status, handoff_token_enc FROM activation_sessions ORDER BY created_at DESC LIMIT 1')
      .get() as { code_hash: string; status: string; handoff_token_enc: string | null };
    assert.equal(sessionRow.status, 'consumed');
    assert.equal(sessionRow.handoff_token_enc, null);
    assert.notEqual(sessionRow.code_hash, capturedCode);

    const devRow = ctx.db
      .prepare('SELECT device_id_hash, token_hash, status, activation_count FROM registered_devices WHERE device_id_hash = ?')
      .get(identity.deviceIdHash) as {
      device_id_hash: string;
      token_hash: string;
      status: string;
      activation_count: number;
    };
    assert.equal(devRow.status, 'active');
    assert.equal(devRow.activation_count, 1);
    assert.doesNotMatch(devRow.token_hash, /^irnix_dev_/);

    // Scenario 7: Already registered PC verifies permanently with zero new session code
    let secondPromptCalled = false;
    const secondCheck = await ensureDeviceRegisteredAndVerified({
      cliVersion: '1.0.0',
      explicitServerUrl: ctx.baseUrl,
      quiet: true,
      onSessionCodeReady: () => {
        secondPromptCalled = true;
      },
    });
    assert.equal(secondCheck.ok, true);
    assert.equal(secondCheck.alreadyRegistered, true);
    assert.equal(secondPromptCalled, false);

    // Scenario 8: Persistence across server restart (new DB handle & service + fresh process)
    await new Promise<void>((resolve) => ctx.server.close(() => resolve()));
    ctx.db.close();

    const restartedDb = new DatabaseSync(ctx.dbPath);
    const restartedService = createActivationService(restartedDb);
    const restartedApp = express();
    restartedApp.use(express.json());
    registerActivationRoutes(restartedApp, restartedService);
    const restartedServer = http.createServer(restartedApp);
    await new Promise<void>((resolve) => restartedServer.listen(0, '127.0.0.1', resolve));
    const restartedPort = (restartedServer.address() as { port: number }).port;
    const restartedUrl = `http://127.0.0.1:${restartedPort}`;

    try {
      const deviceCheckProc = await execFileAsync(
        process.execPath,
        [IRNIX_BIN, 'device'],
        { env: makeCliEnv(ctx.irnixHome, restartedUrl, seed), timeout: 8000 }
      );
      const parsedDevice = JSON.parse(deviceCheckProc.stdout) as {
        localCredentialStatus: string;
        serverStatus: string;
      };
      assert.equal(parsedDevice.localCredentialStatus, 'valid');
      assert.equal(parsedDevice.serverStatus, 'active');

      // Scenario 9: Launch through `irnix` directly -> starts immediately without activation prompt!
      const launchOut = await new Promise<string>((resolve, reject) => {
        const child = spawn(process.execPath, [IRNIX_BIN], {
          env: makeCliEnv(ctx.irnixHome, restartedUrl, seed),
          stdio: ['pipe', 'pipe', 'pipe'],
        });
        let out = '';
        let err = '';
        const timer = setTimeout(() => {
          child.kill('SIGTERM');
          reject(new Error(`Timed out waiting for irnix interactive shell. stdout=${out} stderr=${err}`));
        }, 6000);
        child.stdout.on('data', (chunk: Buffer) => {
          out += chunk.toString('utf8');
          if (out.includes('IRNIX >')) {
            child.stdin.write('exit\n');
            child.stdin.end();
          }
        });
        child.stderr.on('data', (chunk: Buffer) => {
          err += chunk.toString('utf8');
        });
        child.on('exit', (code) => {
          clearTimeout(timer);
          if (code !== 0) {
            reject(new Error(`irnix exited with code ${code}: ${err}`));
          } else {
            resolve(out);
          }
        });
      });
      const cleanLaunch = launchOut.replace(/\x1b\[[0-9;]*m/g, '');
      assert.match(cleanLaunch, /Device verified\.\s*Starting IRNIX SHUT/);
      assert.match(cleanLaunch, /IRNIX SHUT CLI 1\.0\.0/);
      assert.doesNotMatch(cleanLaunch, /Your session code:/);
    } finally {
      await new Promise<void>((resolve) => restartedServer.close(() => resolve()));
      restartedDb.close();
    }
  } finally {
    process.env.IRNIX_HOME = prevEnv.IRNIX_HOME;
    process.env.IRNIX_ACTIVATION_URL = prevEnv.IRNIX_ACTIVATION_URL;
    process.env.IRNIX_STUDIO_URL = prevEnv.IRNIX_STUDIO_URL;
    process.env.IRNIX_DEVICE_SEED = prevEnv.IRNIX_DEVICE_SEED;
    await ctx.cleanup();
  }
});

test('Scenarios 4, 5, 6: Invalid code lockout (5 attempts), expiration, code reuse replay protection & cross-PC rejection', async () => {
  const ctx = await createIsolatedTestEnv('irnix-sec-cases-');
  const devA = crypto.createHash('sha256').update('device-A').digest('hex');
  const devB = crypto.createHash('sha256').update('device-B').digest('hex');

  try {
    // Scenario 4: Wrong code attempts increment counter & lock on 5th failed try
    const sess1 = ctx.service.createSession({
      deviceIdHash: devA,
      deviceLabel: 'PC-A',
      platform: 'win32',
      arch: 'x64',
      cliVersion: '1.0.0',
    });

    for (let attempt = 1; attempt <= 4; attempt++) {
      const bad = ctx.service.verifySessionCode({
        sessionCode: 'ZZZZ-ZZZZ',
        verifierDeviceIdHash: devA,
        sessionId: sess1.sessionId,
      });
      assert.equal(bad.ok, false);
      assert.equal(bad.httpStatus, 401);
      assert.equal(bad.code, 'INVALID_CODE');
    }

    const fifth = ctx.service.verifySessionCode({
      sessionCode: 'ZZZZ-ZZZZ',
      verifierDeviceIdHash: devA,
      sessionId: sess1.sessionId,
    });
    assert.equal(fifth.ok, false);
    assert.equal(fifth.httpStatus, 429);
    assert.equal(fifth.code, 'LOCKED');

    // Even supplying the true code afterwards stays locked
    const afterLock = ctx.service.verifySessionCode({
      sessionCode: sess1.sessionCode,
      verifierDeviceIdHash: devA,
    });
    assert.equal(afterLock.ok, false);
    assert.equal(afterLock.code, 'LOCKED');

    // Scenario 5: Expired code rejection
    const sessExp = ctx.service.createSession({
      deviceIdHash: devA,
      deviceLabel: 'PC-A',
      platform: 'win32',
      arch: 'x64',
      cliVersion: '1.0.0',
      ttlSeconds: 5,
    });
    const futureMs = Date.now() + 60_000;
    const expiredVerdict = ctx.service.verifySessionCode({
      sessionCode: sessExp.sessionCode,
      verifierDeviceIdHash: devA,
      nowMs: futureMs,
    });
    assert.equal(expiredVerdict.ok, false);
    assert.equal(expiredVerdict.httpStatus, 410);
    assert.equal(expiredVerdict.code, 'EXPIRED');

    // Scenario 6: Cross-PC rejection + one-time code reuse rejection + single-claim poll
    const pair = crypto.generateKeyPairSync('x25519');
    const sessGood = ctx.service.createSession({
      deviceIdHash: devA,
      deviceLabel: 'PC-A',
      platform: 'win32',
      arch: 'x64',
      cliVersion: '1.0.0',
      clientPublicKeyPem: pair.publicKey.export({ type: 'spki', format: 'pem' }).toString(),
    });

    // Different PC tries verifying PC-A's code -> rejected
    const mismatch = ctx.service.verifySessionCode({
      sessionCode: sessGood.sessionCode,
      verifierDeviceIdHash: devB,
    });
    assert.equal(mismatch.ok, false);
    assert.equal(mismatch.httpStatus, 403);
    assert.equal(mismatch.code, 'DEVICE_MISMATCH');

    // Same PC verifies cleanly
    const valid = ctx.service.verifySessionCode({
      sessionCode: sessGood.sessionCode,
      verifierDeviceIdHash: devA,
    });
    assert.equal(valid.ok, true);

    // Reusing the same session code -> 409 ALREADY_USED
    const reuse = ctx.service.verifySessionCode({
      sessionCode: sessGood.sessionCode,
      verifierDeviceIdHash: devA,
    });
    assert.equal(reuse.ok, false);
    assert.equal(reuse.httpStatus, 409);
    assert.equal(reuse.code, 'ALREADY_USED');

    // First poll claims handoff cleanly; second poll is rejected (409 consumed)
    const firstPoll = ctx.service.pollSession({
      sessionId: sessGood.sessionId,
      pollSecret: sessGood.pollSecret,
    });
    assert.equal(firstPoll.httpStatus, 200);
    assert.ok(firstPoll.handoffBundle?.ciphertext);
    assert.equal(firstPoll.deviceToken, undefined);

    const secondPoll = ctx.service.pollSession({
      sessionId: sessGood.sessionId,
      pollSecret: sessGood.pollSecret,
    });
    assert.equal(secondPoll.httpStatus, 409);
    assert.equal(secondPoll.status, 'consumed');
  } finally {
    await ctx.cleanup();
  }
});

test('Scenarios 10, 11, 12: Revocation & reactivation, offline network failure, and corrupted credential recovery', async () => {
  const ctx = await createIsolatedTestEnv('irnix-recovery-');
  const seed = 'win11-workstation-pc-beta-02';
  const prevEnv = {
    IRNIX_HOME: process.env.IRNIX_HOME,
    IRNIX_ACTIVATION_URL: process.env.IRNIX_ACTIVATION_URL,
    IRNIX_STUDIO_URL: process.env.IRNIX_STUDIO_URL,
    IRNIX_DEVICE_SEED: process.env.IRNIX_DEVICE_SEED,
  };

  try {
    process.env.IRNIX_HOME = ctx.irnixHome;
    process.env.IRNIX_ACTIVATION_URL = ctx.baseUrl;
    process.env.IRNIX_STUDIO_URL = ctx.baseUrl;
    process.env.IRNIX_DEVICE_SEED = seed;

    const {
      ensureDeviceRegisteredAndVerified,
      getDeviceRegistrationPath,
      loadDeviceRegistration,
      verifyStoredDeviceWithServer,
      computeDeviceIdentity,
    } = await import('../../cli/dist/deviceActivation.js');

    const identity = computeDeviceIdentity();

    const activateOnce = async () =>
      ensureDeviceRegisteredAndVerified({
        cliVersion: '1.0.0',
        explicitServerUrl: ctx.baseUrl,
        pollIntervalMs: 80,
        maxWaitMs: 8000,
        quiet: true,
        onSessionCodeReady: (info: { sessionCode: string }) => {
          void execFileAsync(process.execPath, [AGY_BIN, info.sessionCode], {
            env: makeCliEnv(ctx.irnixHome, ctx.baseUrl, seed),
            timeout: 8000,
          });
        },
      });

    const first = await activateOnce();
    assert.equal(first.ok, true);

    // Scenario 10: Admin HTTP revocation + remote non-HTTPS (426) & remote unauthenticated (401) guards
    const baseParsed = new URL(ctx.baseUrl);
    const sendWithHost = (headers: Record<string, string>) =>
      new Promise<number>((resolve, reject) => {
        const req = http.request(
          {
            hostname: baseParsed.hostname,
            port: Number(baseParsed.port),
            path: '/api/activation/devices',
            method: 'GET',
            headers,
          },
          (res) => {
            res.resume();
            resolve(res.statusCode || 0);
          }
        );
        req.on('error', reject);
        req.end();
      });

    assert.equal(await sendWithHost({ Host: 'irnix-remote.example.com', 'X-Forwarded-Proto': 'http' }), 426);
    assert.equal(await sendWithHost({ Host: 'irnix-remote.example.com', 'X-Forwarded-Proto': 'https' }), 401);

    const revokeResp = await fetch(
      `${ctx.baseUrl}/api/activation/devices/${encodeURIComponent(identity.deviceIdHash)}/revoke`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'Security test revocation' }),
      }
    );
    assert.equal(revokeResp.status, 200);

    const loadedBefore = loadDeviceRegistration(false);
    assert.equal(loadedBefore.status, 'valid');
    if (loadedBefore.status === 'valid') {
      const checkRevoked = await verifyStoredDeviceWithServer(loadedBefore.record, '1.0.0');
      assert.equal(checkRevoked.state, 'revoked');
    }

    // Revoked PC cleanly triggers fresh activation and increments activationCount to 2
    const reactivated = await activateOnce();
    assert.equal(reactivated.ok, true);
    assert.equal(reactivated.alreadyRegistered, false);
    const devicesList = ctx.service.listRegisteredDevices();
    assert.equal(devicesList[0]?.status, 'active');
    assert.equal(devicesList[0]?.activationCount, 2);
    assert.equal(devicesList[0]?.deviceIdMasked, maskDeviceId(identity.deviceIdHash));

    // Scenario 11: Network unavailable when server unreachable -> fails clearly without crashing
    const closedServer = http.createServer();
    await new Promise<void>((r) => closedServer.listen(0, '127.0.0.1', r));
    const unusedPort = (closedServer.address() as { port: number }).port;
    await new Promise<void>((r) => closedServer.close(() => r()));
    const offlineUrl = `http://127.0.0.1:${unusedPort}`;

    const offlineOutcome = await ensureDeviceRegisteredAndVerified({
      cliVersion: '1.0.0',
      explicitServerUrl: offlineUrl,
      quiet: true,
    });
    assert.equal(offlineOutcome.ok, false);
    assert.equal(offlineOutcome.errorCode, 'NETWORK_UNAVAILABLE');
    assert.match(offlineOutcome.message, /unavailable/i);

    // Scenario 12: Corrupted registration file -> quarantined cleanly & recovers with new activation
    const regPath = getDeviceRegistrationPath();
    fs.writeFileSync(regPath, 'CORRUPTED_GARBAGE_BYTES_!@#$', 'utf8');
    const corruptedCheck = loadDeviceRegistration(true);
    assert.equal(corruptedCheck.status, 'corrupted');
    assert.ok(corruptedCheck.backupPath && fs.existsSync(corruptedCheck.backupPath));

    const recovered = await activateOnce();
    assert.equal(recovered.ok, true);

    // Self-deactivation via CLI `irnix deactivate`
    const deactProc = await execFileAsync(
      process.execPath,
      [IRNIX_BIN, 'deactivate'],
      { env: makeCliEnv(ctx.irnixHome, ctx.baseUrl, seed), timeout: 8000 }
    );
    assert.match(deactProc.stdout, /revoked/i);
    assert.equal(fs.existsSync(regPath), false);
  } finally {
    process.env.IRNIX_HOME = prevEnv.IRNIX_HOME;
    process.env.IRNIX_ACTIVATION_URL = prevEnv.IRNIX_ACTIVATION_URL;
    process.env.IRNIX_STUDIO_URL = prevEnv.IRNIX_STUDIO_URL;
    process.env.IRNIX_DEVICE_SEED = prevEnv.IRNIX_DEVICE_SEED;
    await ctx.cleanup();
  }
});

test('Rate limiter blocks excessive activation polling / brute force with positive Retry-After', () => {
  const limiter = new SlidingWindowRateLimiter();
  const base = 1_700_000_000_000;
  for (let i = 0; i < 5; i++) {
    assert.equal(limiter.check('session:1.2.3.4', 5, 60_000, base + i * 100).allowed, true);
  }
  const blocked = limiter.check('session:1.2.3.4', 5, 60_000, base + 1000);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSeconds >= 1);
});

test('CLI config defaults to centralized HTTPS production URL, tolerates UTF-8 BOM, and migrates stale localhost:3000 without breaking IRNIX_DEV=1', async () => {
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'irnix-cfg-migrate-'));
  const prevEnv = {
    IRNIX_HOME: process.env.IRNIX_HOME,
    IRNIX_ACTIVATION_URL: process.env.IRNIX_ACTIVATION_URL,
    IRNIX_STUDIO_URL: process.env.IRNIX_STUDIO_URL,
    IRNIX_DEV: process.env.IRNIX_DEV,
    IRNIX_PRODUCTION_URL: process.env.IRNIX_PRODUCTION_URL,
  };

  try {
    process.env.IRNIX_HOME = tmpHome;
    delete process.env.IRNIX_ACTIVATION_URL;
    delete process.env.IRNIX_STUDIO_URL;
    delete process.env.IRNIX_DEV;
    delete process.env.IRNIX_PRODUCTION_URL;

    const { getCliConfig, getIrnixHomeDir } = await import('../../cli/dist/auth.js');
    const { DEFAULT_PRODUCTION_URL } = await import('../../cli/dist/productionConfig.js');
    const { getActivationServerUrl } = await import('../../cli/dist/deviceActivation.js');
    const configPath = path.join(getIrnixHomeDir(), 'config.json');

    // 1. Fresh install has zero localhost:3000 defaults
    const fresh = getCliConfig();
    assert.equal(fresh.studioUrl, DEFAULT_PRODUCTION_URL);
    assert.equal(fresh.activationUrl, DEFAULT_PRODUCTION_URL);
    assert.match(fresh.studioUrl, /^https:\/\//);

    // 2. Legacy BOM-prefixed config with localhost:3000 migrates cleanly while keeping model & ollamaUrl
    fs.writeFileSync(
      configPath,
      '\uFEFF' +
        JSON.stringify({
          model: 'Custom-Model-Test',
          thinkingLevel: 'Medium',
          ollamaUrl: 'http://localhost:11434',
          studioUrl: 'http://localhost:3000',
          activationUrl: 'http://127.0.0.1:3000',
        }),
      'utf8'
    );
    const migrated = getCliConfig();
    assert.equal(migrated.studioUrl, DEFAULT_PRODUCTION_URL);
    assert.equal(migrated.activationUrl, DEFAULT_PRODUCTION_URL);
    assert.equal(migrated.model, 'Custom-Model-Test');
    assert.equal(migrated.ollamaUrl, 'http://localhost:11434');
    assert.equal(getActivationServerUrl(), DEFAULT_PRODUCTION_URL);

    // 3. Explicit IRNIX_DEV=1 allows intentional local server development
    process.env.IRNIX_DEV = '1';
    fs.writeFileSync(
      configPath,
      JSON.stringify({
        studioUrl: 'http://localhost:3000',
        activationUrl: 'http://localhost:3000',
      }),
      'utf8'
    );
    const devCfg = getCliConfig();
    assert.equal(devCfg.studioUrl, 'http://localhost:3000');
    assert.equal(getActivationServerUrl(), 'http://localhost:3000');
  } finally {
    process.env.IRNIX_HOME = prevEnv.IRNIX_HOME;
    process.env.IRNIX_ACTIVATION_URL = prevEnv.IRNIX_ACTIVATION_URL;
    process.env.IRNIX_STUDIO_URL = prevEnv.IRNIX_STUDIO_URL;
    process.env.IRNIX_DEV = prevEnv.IRNIX_DEV;
    process.env.IRNIX_PRODUCTION_URL = prevEnv.IRNIX_PRODUCTION_URL;
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});
