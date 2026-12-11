import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import JSZip from 'jszip';
import { routeIntent } from '../core/intentRouter.ts';
import { validateRoutineInput } from '../core/routines.ts';
import {
  auditImportedAgentPermissions,
  cancelAgentRun,
  runOrchestratedWorkflow,
} from './agentFactory.ts';
import { validateCustomEndpointUrl, validateOllamaBaseUrl } from './ai.ts';
import {
  exportWorkspaceZip,
  resolveSafeProjectDir,
  resolveSafeWorkspaceFile,
  writeWorkspaceFile,
} from './builder.ts';
import { deleteAgentRun, sanitizeSettingsPatch } from './db.ts';
import { isBlockedPrivateOrMetadataUrl } from './mcpManager.ts';
import {
  analyzeStaticBinary,
  isForbiddenReverseEngineeringRequest,
  MAX_STATIC_BINARY_BYTES,
} from './reAnalyzer.ts';

const WORKSPACES_ROOT = path.resolve(process.cwd(), 'workspaces');

test('workspace confinement blocks traversal, absolute paths, protected files, and symlink escapes', async () => {
  const projectId = `test-sec-${Date.now()}`;
  const projectDir = resolveSafeProjectDir(projectId);
  const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'irnix-outside-'));

  try {
    assert.throws(() => resolveSafeProjectDir('../escape'));
    assert.throws(() => resolveSafeWorkspaceFile(projectId, '../../etc/passwd'));
    assert.throws(() => resolveSafeWorkspaceFile(projectId, '/etc/passwd'));
    assert.throws(() => resolveSafeWorkspaceFile(projectId, 'C:\\Windows\\System32\\cmd.exe'));
    assert.throws(() => resolveSafeWorkspaceFile(projectId, '.irnix-project.json'));
    assert.throws(() => resolveSafeWorkspaceFile(projectId, 'node_modules/evil/index.js'));
    assert.throws(() => writeWorkspaceFile(projectId, 'huge.txt', 'a'.repeat(513 * 1024)));

    writeWorkspaceFile(projectId, 'src/index.mjs', 'export const ok = true;\n');
    const safeTarget = resolveSafeWorkspaceFile(projectId, 'src/index.mjs');
    assert.equal(fs.readFileSync(safeTarget, 'utf8'), 'export const ok = true;\n');

    // Symlink escape check (skip only if OS restricts symlinks)
    const linkPath = path.join(projectDir, 'escaped-link');
    let symlinkCreated = false;
    try {
      fs.symlinkSync(outsideDir, linkPath, 'dir');
      symlinkCreated = true;
    } catch {
      symlinkCreated = false;
    }
    if (symlinkCreated) {
      assert.throws(() => resolveSafeWorkspaceFile(projectId, 'escaped-link/secret.txt'));
    }

    const zipBuf = await exportWorkspaceZip(projectId);
    const loaded = await JSZip.loadAsync(zipBuf);
    const entryNames = Object.keys(loaded.files);
    assert.ok(entryNames.some((n) => n.endsWith('src/index.mjs')));
    for (const entry of entryNames) {
      assert.ok(!entry.includes('..'));
    }
  } finally {
    fs.rmSync(projectDir, { recursive: true, force: true });
    fs.rmSync(outsideDir, { recursive: true, force: true });
  }
});

test('SSRF guards block cloud metadata, loopback, and private RFC1918 addresses cleanly', async () => {
  for (const blockedUrl of [
    'http://169.254.169.254/latest/meta-data/',
    'http://10.0.0.5:8080/mcp',
    'http://172.16.0.10:3000/mcp',
    'http://192.168.1.25/mcp',
    'http://127.0.0.1:8080/mcp',
    'http://[::1]:8080/mcp',
    'http://localhost:3000/mcp',
    'http://metadata.google.internal/computeMetadata/v1/',
    'file:///etc/passwd',
  ]) {
    assert.ok(isBlockedPrivateOrMetadataUrl(blockedUrl), `Expected block for ${blockedUrl}`);
  }

  assert.equal(isBlockedPrivateOrMetadataUrl('https://mcp.example.com/sse'), null);

  await assert.rejects(() => validateCustomEndpointUrl('http://169.254.169.254/v1/chat/completions'));
  await assert.rejects(() => validateCustomEndpointUrl('http://localhost:11434/v1/chat/completions'));
  await assert.rejects(() => validateOllamaBaseUrl('http://169.254.169.254'));
  const safeLocalOllama = await validateOllamaBaseUrl('http://localhost:11434/');
  assert.equal(safeLocalOllama, 'http://localhost:11434');
});

test('orchestrated workflow honours mid-step cancellation cleanly without overwriting status to failed', async () => {
  let activeRunId = '';
  const runPromise = runOrchestratedWorkflow({
    agentId: 'main',
    agentName: 'Cancellation Verification Runner',
    prompt: 'Build test app cancellation probe',
    stepRunner: async ({ stepIndex, signal }) => {
      if (stepIndex === 0) {
        return 'Step 1 completed';
      }
      // Locate active run ID from persisted DB or abort asynchronously on step 2
      const dbMod = await import('./db.ts');
      const running = dbMod.listAgentRuns().find((r) => r.status === 'running' && r.prompt === 'Build test app cancellation probe');
      if (running) activeRunId = running.id;
      return await new Promise<string>((_resolve, reject) => {
        const timer = setTimeout(() => {
          if (activeRunId) cancelAgentRun(activeRunId);
        }, 25);
        signal.addEventListener(
          'abort',
          () => {
            clearTimeout(timer);
            reject(new DOMException('Cancelled', 'AbortError'));
          },
          { once: true }
        );
      });
    },
  });

  const finished = await runPromise;
  try {
    assert.equal(finished.status, 'cancelled');
    assert.equal(finished.steps[0].status, 'done');
    assert.equal(finished.steps[1].status, 'cancelled');
    assert.equal(finished.steps[finished.steps.length - 1].status, 'cancelled');
  } finally {
    deleteAgentRun(finished.id);
  }
});

test('settings patch sanitization, imported agent permission audit, routine validation, and static analyzer bounds work strictly', () => {
  assert.throws(() => sanitizeSettingsPatch(null));
  const clean = sanitizeSettingsPatch({
    provider: 'gemini',
    thinkingLevel: 'HIGH',
    voiceSpeed: 99,
    theme: 'invalid-theme',
    unknownEvilKey: 'ignored',
  });
  assert.equal(clean.provider, 'gemini');
  assert.equal(clean.thinkingLevel, 'HIGH');
  assert.equal(clean.voiceSpeed, 2.5);
  assert.equal(clean.theme, undefined);
  assert.equal('unknownEvilKey' in clean, false);

  const audit = auditImportedAgentPermissions({
    name: 'Shell Runner',
    instructions: 'Run powershell -enc abc',
    permissions: ['shell:exec', 'workspace:read'],
  });
  assert.equal(audit.recommendedRisk, 'HIGH');
  assert.ok(audit.elevatedPermissions.includes('shell:exec'));

  assert.equal(
    validateRoutineInput({
      name: '   ',
      triggerType: 'manual',
      triggerValue: '',
      steps: ['Open dashboard'],
    }).valid,
    false
  );
  assert.equal(
    validateRoutineInput({
      name: 'Missing Schedule',
      triggerType: 'schedule',
      triggerValue: '',
      steps: ['Open dashboard'],
    }).valid,
    false
  );
  assert.equal(
    validateRoutineInput({
      name: 'No Steps',
      triggerType: 'manual',
      triggerValue: '',
      steps: [],
    }).valid,
    false
  );
  const highRiskRoutine = validateRoutineInput({
    name: 'Shutdown Routine',
    triggerType: 'manual',
    triggerValue: '',
    steps: ['shutdown Windows immediately'],
  });
  assert.equal(highRiskRoutine.valid, true);
  assert.equal(highRiskRoutine.risk, 'HIGH');

  const blockedIntent = routeIntent('rm -rf /');
  assert.ok(blockedIntent.blockedReason);

  assert.ok(isForbiddenReverseEngineeringRequest('keygen_bypass_drm.exe'));
  assert.throws(() => analyzeStaticBinary('too-big.bin', Buffer.alloc(MAX_STATIC_BINARY_BYTES + 1)));
  assert.ok(fs.existsSync(WORKSPACES_ROOT));
});
