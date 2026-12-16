import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, test } from 'node:test';
import {
  getDecryptedPluginSecret,
  initDbSchema,
  listPluginLogs,
  listPlugins,
  savePluginSecret,
  seedPluginCatalog,
  updatePluginState,
  upgradePluginVersion,
} from './db.ts';
import {
  assertSafeOllamaUrl,
  assertSafeOllamaUrlAsync,
  assertSafePublicHttpsUrl,
  assertSafePublicHttpsUrlAsync,
  executePluginAction,
  filterPlugins,
} from './plugins.ts';

let tmpDir = '';
let testDb: DatabaseSync;

before(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'irnix-plugins-test-'));
  testDb = new DatabaseSync(path.join(tmpDir, 'plugins.db'));
  initDbSchema(testDb);
  seedPluginCatalog(testDb);
});

after(() => {
  try {
    testDb.close();
  } catch {
    // Ignore close errors during cleanup
  }
  if (tmpDir) {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('seedPluginCatalog is idempotent and preserves pre-existing plugin schema migrations', () => {
  const initial = listPlugins(testDb);
  assert.ok(initial.length >= 10, 'Expected at least 10 shared ecosystem plugins');

  // Re-seeding must not duplicate plugins
  seedPluginCatalog(testDb);
  const afterReseed = listPlugins(testDb);
  assert.equal(afterReseed.length, initial.length);

  // Also verify older minimal `plugins` table migrates cleanly without dropping rows
  const legacyDb = new DatabaseSync(':memory:');
  legacyDb.exec(`
    CREATE TABLE settings (key TEXT PRIMARY KEY, value_json TEXT NOT NULL);
    CREATE TABLE plugins (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL,
      version TEXT NOT NULL,
      permissions_json TEXT NOT NULL,
      installed INTEGER NOT NULL DEFAULT 1,
      enabled INTEGER NOT NULL DEFAULT 1
    );
    INSERT INTO plugins (id, name, description, version, permissions_json, installed, enabled)
    VALUES ('plg_custom_legacy', 'Legacy Custom Plugin', 'Preserved row', '0.9.0', '["fs:read"]', 1, 0);
  `);
  initDbSchema(legacyDb);
  seedPluginCatalog(legacyDb);
  const migrated = listPlugins(legacyDb);
  const preserved = migrated.find((p) => p.id === 'plg_custom_legacy');
  assert.ok(preserved, 'Existing legacy plugin row must be preserved');
  assert.equal(preserved?.installed, true);
  assert.equal(preserved?.enabled, false);
  assert.equal(preserved?.version, '0.9.0');
  legacyDb.close();
});

test('AES-256-GCM plugin secret encryption stores ciphertext and never exposes plaintext in listPlugins', () => {
  const secretToken = 'ghp_irnix_test_secret_token_987654321';
  savePluginSecret('plg_github', 'GITHUB_TOKEN', secretToken, testDb);

  const row = testDb
    .prepare('SELECT encrypted_value FROM plugin_secrets WHERE plugin_id = ? AND secret_key = ?')
    .get('plg_github', 'GITHUB_TOKEN') as { encrypted_value: string } | undefined;
  assert.ok(row?.encrypted_value, 'Encrypted secret row must exist');
  assert.ok(!row.encrypted_value.includes(secretToken), 'Stored database value must not be plaintext');

  const decrypted = getDecryptedPluginSecret('plg_github', 'GITHUB_TOKEN', testDb);
  assert.equal(decrypted, secretToken);

  const catalog = listPlugins(testDb);
  const githubPlugin = catalog.find((p) => p.id === 'plg_github');
  assert.ok(githubPlugin);
  assert.deepEqual(githubPlugin?.configuredSecrets, ['GITHUB_TOKEN']);
  assert.ok(!JSON.stringify(catalog).includes(secretToken), 'listPlugins output must never leak secret values');

  // Clearing secret removes row
  savePluginSecret('plg_github', 'GITHUB_TOKEN', '   ', testDb);
  assert.equal(getDecryptedPluginSecret('plg_github', 'GITHUB_TOKEN', testDb), null);
});

test('SSRF guards block insecure HTTP, loopback, private IPs, metadata endpoints, and .local hosts', () => {
  const blockedUrls = [
    'http://hooks.example.com/webhook',
    'https://127.0.0.1/hook',
    'https://localhost:8443/hook',
    'https://169.254.169.254/latest/meta-data/',
    'https://10.0.0.5/internal',
    'https://192.168.1.25/router',
    'https://172.16.0.10/service',
    'https://printer.local/api',
    'https://metadata.google.internal/computeMetadata/v1/',
    'https://[::1]/loopback',
    'https://[::ffff:127.0.0.1]/v4mapped',
  ];

  for (const url of blockedUrls) {
    assert.throws(() => assertSafePublicHttpsUrl(url), `Expected SSRF guard to block ${url}`);
  }

  const allowed = assertSafePublicHttpsUrl('https://hooks.slack.com/services/T000/B000/XXX');
  assert.equal(allowed.hostname, 'hooks.slack.com');
  assert.equal(allowed.protocol, 'https:');
});

test('Ollama URL validator allows loopback HTTP and public HTTPS while rejecting remote HTTP and private hosts', () => {
  assert.equal(assertSafeOllamaUrl('http://127.0.0.1:11434').port, '11434');
  assert.equal(assertSafeOllamaUrl('http://localhost:11434').hostname, 'localhost');
  assert.equal(assertSafeOllamaUrl('https://ollama.example.com').protocol, 'https:');
  assert.throws(() => assertSafeOllamaUrl('http://ollama.example.com:11434'));
  assert.throws(() => assertSafeOllamaUrl('https://192.168.1.50:11434'));
});

test('async DNS SSRF validators block hostnames resolving to loopback or cloud metadata IPs', async () => {
  await assert.rejects(
    () =>
      assertSafePublicHttpsUrlAsync('https://rebind.attacker.example/hook', async () => [
        { address: '169.254.169.254' },
      ]),
    /blocked private\/loopback/i
  );
  await assert.rejects(
    () =>
      assertSafeOllamaUrlAsync('https://rebind.attacker.example:11434', async () => [
        { address: '127.0.0.1' },
      ]),
    /blocked private\/loopback/i
  );
  const okUrl = await assertSafePublicHttpsUrlAsync('https://hooks.slack.com/services/T1/B1/X', async () => [
    { address: '54.230.1.10' },
  ]);
  assert.equal(okUrl.hostname, 'hooks.slack.com');
});

test('filterPlugins filters accurately by search query, category, and target platform', () => {
  const all = listPlugins(testDb);
  const mobileOnly = filterPlugins(all, { platform: 'rivalri' });
  assert.ok(mobileOnly.length > 0);
  assert.ok(mobileOnly.every((p) => p.platforms?.includes('rivalri')));

  const googleOnly = filterPlugins(all, { category: 'google' });
  assert.ok(googleOnly.some((p) => p.id === 'plg_google_workspace'));

  const searched = filterPlugins(all, { q: 'ollama' });
  assert.equal(searched.length, 1);
  assert.equal(searched[0].id, 'plg_ollama');
});

test('plugin lifecycle state transitions (install/enable/disable/update/uninstall) and action enforcement', async () => {
  // Uninstall -> install -> disable -> enable -> upgrade
  const uninstalled = updatePluginState('plg_win_ctrl', false, false, undefined, testDb);
  assert.equal(uninstalled?.installed, false);
  assert.equal(uninstalled?.enabled, false);

  // Disabled plugin cannot execute action (409)
  const blockedDisabled = await executePluginAction(
    'plg_win_ctrl',
    'telemetry_snapshot',
    {},
    { actor: 'test-runner', emergencyStop: false },
    testDb
  );
  assert.equal(blockedDisabled.ok, false);
  assert.equal(blockedDisabled.statusCode, 409);

  // Re-enable
  const installed = updatePluginState('plg_win_ctrl', true, true, undefined, testDb);
  assert.equal(installed?.installed, true);
  assert.equal(installed?.enabled, true);

  // Emergency Stop blocks execution (423)
  const blockedEmergency = await executePluginAction(
    'plg_win_ctrl',
    'telemetry_snapshot',
    {},
    { actor: 'test-runner', emergencyStop: true },
    testDb
  );
  assert.equal(blockedEmergency.ok, false);
  assert.equal(blockedEmergency.statusCode, 423);

  // Enabled plugin executes cleanly (200) and logs persistence
  const executed = await executePluginAction(
    'plg_win_ctrl',
    'telemetry_snapshot',
    {},
    { actor: 'test-runner', emergencyStop: false },
    testDb
  );
  assert.equal(executed.ok, true);
  assert.equal(executed.statusCode, 200);
  const out = executed.output as { cpuCores?: number; platform?: string };
  assert.ok((out.cpuCores || 0) >= 1);
  assert.ok(Boolean(out.platform));

  // Version upgrade to latestVersion
  const upgraded = upgradePluginVersion('plg_win_ctrl', testDb);
  assert.equal(upgraded?.version, upgraded?.latestVersion);

  const logs = listPluginLogs('plg_win_ctrl', 10, testDb);
  assert.ok(logs.length >= 3, 'Expected blocked and successful plugin logs recorded');
  assert.ok(logs.some((l) => l.status === 'ok' && l.actor === 'test-runner'));
});
