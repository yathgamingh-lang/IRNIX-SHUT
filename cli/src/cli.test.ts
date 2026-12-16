import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import {
  clearSession,
  getSavedSession,
  saveSession,
  startFirebaseBrowserLogin,
} from './auth.js';
import { renderStartupBanner } from './logo.js';
import { createPairingCode, PairingCoordinator, sendPairingRequest } from './pairing.js';
import { inspectBinaryBuffer, isDisallowedInspectionInput } from './peAnalyzer.js';
import {
  applyStagedUpdateWithRollback,
  compareSemver,
  parseSha256Sums,
  sha256Buffer,
  verifyArtifactDigest,
} from './updater.js';

test('createPairingCode generates IRN- prefixed crypto-random token', () => {
  const code = createPairingCode();
  assert.match(code, /^IRN-[A-Z0-9]{6}$/);
});

test('PairingCoordinator allows single-use pairing and blocks replay or brute-force lockout', async () => {
  const socketPath = process.platform === 'win32'
    ? `\\\\.\\pipe\\irnix-test-pipe-${process.pid}-${Date.now()}`
    : path.join(os.tmpdir(), `irnix-test-pipe-${Date.now()}.sock`);
  const coord = new PairingCoordinator(socketPath, 60_000);
  await coord.start();

  try {
    const waitingPromise = coord.waitForPairing(5000);

    // 1. Valid pair succeeds once and resolves automatic waitForPairing
    const okResp = await sendPairingRequest(socketPath, {
      action: 'pair',
      code: coord.challenge.code,
      pid: process.pid,
    });
    assert.equal(okResp.ok, true);
    const pairStatus = await waitingPromise;
    assert.equal(pairStatus.paired, true);
    assert.equal(pairStatus.peerPid, process.pid);

    // 2. Replay attack is rejected
    const replayResp = await sendPairingRequest(socketPath, {
      action: 'pair',
      code: coord.challenge.code,
    });
    assert.equal(replayResp.ok, false);

    // 3. New code locks after 5 wrong attempts
    coord.regenerateCode();
    for (let i = 0; i < 5; i++) {
      const bad = await sendPairingRequest(socketPath, { action: 'pair', code: 'IRN-WRONG0' });
      assert.equal(bad.ok, false);
    }
    const lockedResp = await sendPairingRequest(socketPath, {
      action: 'pair',
      code: coord.challenge.code,
    });
    assert.equal(lockedResp.ok, false);
    assert.match(lockedResp.reason || '', /locked/i);
  } finally {
    await coord.stop();
  }
});

test('renderStartupBanner outputs IRNIX SHUT CLI branding and authenticated account cleanly', () => {
  const out = renderStartupBanner({
    version: '1.0.0',
    accountEmail: 'alex.dev@example.com',
    model: 'IRNIX CORE',
    thinkingLevel: 'High',
    cwd: 'C:\\Windows\\System32',
  });
  assert.match(out, /IRNIX SHUT CLI 1\.0\.0/);
  assert.match(out, /alex\.dev@example\.com/);
  assert.match(out, /C:\/Windows\/System32/);
  assert.doesNotMatch(out, /Antigravity/i);
});

test('inspectBinaryBuffer parses minimal synthetic PE32+ header and blocks forbidden inputs', () => {
  const blocked = isDisallowedInspectionInput('crack_license_keygen.exe');
  assert.ok(blocked);

  const buf = Buffer.alloc(512);
  buf[0] = 0x4d; // 'M'
  buf[1] = 0x5a; // 'Z'
  buf.writeUInt32LE(0x80, 0x3c); // e_lfanew -> 0x80
  buf.write('PE\0\0', 0x80, 'ascii');
  buf.writeUInt16LE(0x8664, 0x84); // x86_64
  buf.writeUInt16LE(1, 0x86); // 1 section
  buf.writeUInt16LE(0xf0, 0x94); // optional header size
  buf.writeUInt16LE(0x20b, 0x98); // PE32+
  buf.writeUInt32LE(0x1000, 0xa8); // entry RVA

  const report = inspectBinaryBuffer('sample.exe', buf);
  assert.equal(report.format, 'PE32+');
  assert.equal(report.architecture, 'x86_64');
  assert.equal(report.entryPointHex, '0x1000');
});

test('updater verifies SHA-256 digests cleanly and rolls back safely on failed verification', () => {
  const sample = Buffer.from('irnix-release-payload', 'utf8');
  const digest = sha256Buffer(sample);
  assert.equal(verifyArtifactDigest(sample, digest), true);
  assert.equal(verifyArtifactDigest(sample, '0'.repeat(64)), false);
  assert.equal(compareSemver('1.1.0', '1.0.0'), 1);
  assert.equal(compareSemver('1.0.0', '1.0.0'), 0);
  const sums = parseSha256Sums(
    `${digest}  IRNIX-SHUT-CLI-Portable-x64.exe\n${'a'.repeat(64)} *IRNIX-SHUT-AGY-Portable-x64.exe\n`
  );
  assert.equal(sums['IRNIX-SHUT-CLI-Portable-x64.exe'], digest);
  assert.equal(sums['IRNIX-SHUT-AGY-Portable-x64.exe'], 'a'.repeat(64));

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'irnix-rollback-test-'));
  try {
    const appDir = path.join(tmpRoot, 'cli');
    const stagedDir = path.join(tmpRoot, 'staged');
    const backupDir = path.join(tmpRoot, 'backup');

    fs.mkdirSync(path.join(appDir, 'dist'), { recursive: true });
    fs.writeFileSync(path.join(appDir, 'dist', 'irnix.js'), '// v1.0.0');

    fs.mkdirSync(path.join(stagedDir, 'dist'), { recursive: true });
    fs.writeFileSync(path.join(stagedDir, 'dist', 'irnix.js'), '// broken v1.1.0');

    const res = applyStagedUpdateWithRollback({
      installAppDir: appDir,
      stagedAppDir: stagedDir,
      backupDir,
      verifyFn: () => false, // simulate post-update failure
    });

    assert.equal(res.ok, false);
    assert.equal(res.rolledBack, true);
    assert.equal(fs.readFileSync(path.join(appDir, 'dist', 'irnix.js'), 'utf8'), '// v1.0.0');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('saveSession seals credentials without plaintext exposure and startFirebaseBrowserLogin rejects GET token query', async () => {
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'irnix-cli-auth-test-'));
  const prevHome = process.env.IRNIX_HOME;
  process.env.IRNIX_HOME = tmpHome;

  try {
    saveSession({
      uid: 'uid_123',
      email: 'sealed.tester@example.com',
      displayName: 'Sealed Tester',
      idToken: 'secret_firebase_token_xyz',
      provider: 'firebase-google',
    });

    const rawSession = fs.readFileSync(path.join(tmpHome, 'session.dat'), 'utf8');
    assert.equal(rawSession.includes('sealed.tester@example.com'), false, 'Session file must not store plaintext email');
    assert.equal(rawSession.includes('secret_firebase_token_xyz'), false, 'Session file must not store plaintext ID token');
    assert.ok(rawSession.startsWith('POSIX_SEAL:') || rawSession.startsWith('DPAPI:'));

    const loaded = getSavedSession();
    assert.equal(loaded?.email, 'sealed.tester@example.com');
    assert.equal(loaded?.idToken, 'secret_firebase_token_xyz');
    clearSession();
    assert.equal(getSavedSession(), null);

    // Local mock verification server to complete POST flow cleanly after checking GET rejection
    const verifyServer = http.createServer((req, res) => {
      if (req.url === '/api/cli-auth/verify' && req.method === 'POST') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            uid: 'uid_post_ok',
            email: 'post.verified@example.com',
            displayName: 'Post Verified',
            emailVerified: true,
          })
        );
        return;
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise<void>((resolve) => verifyServer.listen(0, '127.0.0.1', resolve));
    const vAddr = verifyServer.address() as { port: number };
    try {
      const studioUrl = `http://127.0.0.1:${vAddr.port}`;
      const { authUrl, waitForCallback } = await startFirebaseBrowserLogin(studioUrl);
      const parsedAuth = new URL(authUrl);
      const callbackUrl = parsedAuth.searchParams.get('callback')!;
      const state = parsedAuth.searchParams.get('state')!;
      const callbackPromise = waitForCallback();

      const getResp = await fetch(`${callbackUrl}?state=${encodeURIComponent(state)}&idToken=leaked_in_url`);
      assert.equal(getResp.status, 405);

      const postResp = await fetch(callbackUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ state, idToken: 'valid_post_token' }),
      });
      assert.equal(postResp.status, 200);
      const sess = await callbackPromise;
      assert.equal(sess.email, 'post.verified@example.com');
    } finally {
      verifyServer.close();
    }
  } finally {
    if (prevHome === undefined) delete process.env.IRNIX_HOME;
    else process.env.IRNIX_HOME = prevHome;
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});
