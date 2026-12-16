import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createSettingsStore, sanitizeBackendUrl } from '../electron/modules/settingsStore.js';
import { createActivationBridge } from '../electron/modules/activationBridge.js';

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('settingsStore initializes, persists patches, blocks unsafe backend URLs, and quarantines corrupt JSON', () => {
  const dir = makeTempDir('irnix-os-settings-');
  try {
    const file = path.join(dir, 'preferences.json');
    const store = createSettingsStore(file);

    const initial = store.load();
    assert.equal(initial.dockPosition, 'bottom');
    assert.equal(initial.wallpaperPreset, 'obsidian-grid');

    const updated = store.update({
      dockPosition: 'left',
      wallpaperPreset: 'crimson-sector',
      backendUrl: 'http://insecure.example.com',
      compactDensity: true,
    });
    assert.equal(updated.dockPosition, 'left');
    assert.equal(updated.wallpaperPreset, 'crimson-sector');
    // Insecure http:// remote host rejected; keeps default HTTPS URL
    assert.equal(updated.backendUrl, 'https://irnix-shut.onrender.com');
    assert.equal(updated.compactDensity, true);

    assert.equal(sanitizeBackendUrl('http://localhost:3000/', 'https://irnix-shut.onrender.com'), 'http://localhost:3000');

    // Simulate corruption
    fs.writeFileSync(file, '{corrupt json', 'utf-8');
    const recovered = store.load();
    assert.equal(recovered.dockPosition, 'bottom');
    const files = fs.readdirSync(dir);
    assert.ok(files.some((f) => f.includes('.corrupt-')));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('activationBridge completes session, seals token securely, verifies, and revokes', async () => {
  const dir = makeTempDir('irnix-os-act-');
  try {
    const vaultPath = path.join(dir, 'activation-vault.json');
    let serverPollCount = 0;

    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith('/api/activation/session')) {
        return new Response(
          JSON.stringify({
            sessionId: 'sess-123',
            pollSecret: 'poll-abc',
            sessionCode: 'IRX-9942',
            expiresAt: new Date(Date.now() + 60_000).toISOString(),
          }),
          { status: 200 }
        );
      }
      if (url.endsWith('/api/activation/poll')) {
        serverPollCount += 1;
        return new Response(
          JSON.stringify({
            status: 'verified',
            deviceToken: 'secret-device-token-xyz',
          }),
          { status: 200 }
        );
      }
      if (url.endsWith('/api/activation/verify-device')) {
        return new Response(
          JSON.stringify({
            valid: true,
            status: 'active',
            message: 'Verified active license',
            activationCount: 1,
          }),
          { status: 200 }
        );
      }
      if (url.endsWith('/api/activation/revoke')) {
        return new Response(JSON.stringify({ ok: true, message: 'Revoked' }), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    };

    const bridge = createActivationBridge({
      vaultFilePath: vaultPath,
      appVersion: '1.0.0',
      getBackendUrl: () => 'https://irnix-shut.onrender.com',
      fetchFn: mockFetch,
      sealAdapter: {
        isAvailable: () => true,
        encrypt: (p) => `sealed:${Buffer.from(p).toString('base64')}`,
        decrypt: (c) => Buffer.from(c.replace(/^sealed:/, ''), 'base64').toString('utf-8'),
      },
    });

    const initial = await bridge.getStatus(false);
    assert.equal(initial.active, false);
    assert.equal(initial.status, 'unregistered');

    const started = await bridge.startSession();
    assert.equal(started.status, 'pending');
    assert.equal(started.sessionCode, 'IRX-9942');

    const polled = await bridge.pollSession();
    assert.equal(serverPollCount, 1);
    assert.equal(polled.active, true);
    assert.equal(polled.status, 'active');

    // Verify raw vault does not store plaintext secret
    const rawVault = fs.readFileSync(vaultPath, 'utf-8');
    assert.equal(rawVault.includes('secret-device-token-xyz'), false);

    const verified = await bridge.getStatus(true);
    assert.equal(verified.active, true);

    const deniedRevoke = await bridge.revokeLocalDevice(false);
    assert.equal(deniedRevoke.active, true);

    const revoked = await bridge.revokeLocalDevice(true, 'Test revoke');
    assert.equal(revoked.active, false);
    assert.equal(revoked.status, 'revoked');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('activationBridge refuses activation when SafeStorage encryption is unavailable', async () => {
  const dir = makeTempDir('irnix-os-act-noseal-');
  try {
    const bridge = createActivationBridge({
      vaultFilePath: path.join(dir, 'vault.json'),
      appVersion: '1.0.0',
      getBackendUrl: () => 'https://irnix-shut.onrender.com',
      sealAdapter: {
        isAvailable: () => false,
        encrypt: () => '',
        decrypt: () => '',
      },
    });
    const res = await bridge.startSession();
    assert.equal(res.status, 'error');
    assert.equal(res.secureStorageAvailable, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
