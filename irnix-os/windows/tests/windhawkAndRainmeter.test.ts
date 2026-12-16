import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  detectWindhawk,
  isValidWindhawkModId,
  setWindhawkModEnabled,
  uninstallWindhawkMod,
} from '../electron/modules/windhawkManager.js';
import {
  controlRainmeterSkin,
  detectRainmeter,
  parseRainmeterIni,
  validateRainmeterConfigPath,
} from '../electron/modules/rainmeterManager.js';

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('windhawkManager detects mods, validates IDs, toggles with backup + confirmation, and uninstalls safely', async () => {
  const dir = makeTempDir('irnix-os-wh-');
  try {
    const exePath = path.join(dir, 'windhawk.exe');
    const dataDir = path.join(dir, 'data');
    const modsDir = path.join(dataDir, 'ModsSource');
    fs.mkdirSync(modsDir, { recursive: true });
    fs.writeFileSync(exePath, 'stub', 'utf-8');
    fs.writeFileSync(path.join(dataDir, 'windhawk.ini'), '[Storage]\nMode=1\n', 'utf-8');
    fs.writeFileSync(
      path.join(modsDir, 'taskbar-height.wh.cpp'),
      `// @id taskbar-height
// @name Taskbar Height Tweaker
// @version 1.2.0
// @author m417z
// @description Adjusts Windows 11 taskbar height
`,
      'utf-8'
    );

    const status = await detectWindhawk({
      platform: 'linux',
      executableCandidates: [exePath],
      dataDirCandidates: [dataDir],
    });
    assert.equal(status.installed, true);
    assert.equal(status.mods.length, 1);
    assert.equal(status.mods[0].name, 'Taskbar Height Tweaker');
    assert.equal(status.mods[0].version, '1.2.0');
    assert.equal(status.mods[0].enabled, true);
    assert.ok(status.capabilities.some((c) => !c.supported));

    assert.equal(isValidWindhawkModId('../evil'), false);
    assert.equal(isValidWindhawkModId('taskbar-height'), true);

    // Requires confirmation
    const unconfirmed = await setWindhawkModEnabled('taskbar-height', false, false, {
      platform: 'linux',
      executableCandidates: [exePath],
      dataDirCandidates: [dataDir],
    });
    assert.equal(unconfirmed.requiresConfirmation, true);

    let backedUpFiles = 0;
    const disabledRes = await setWindhawkModEnabled('taskbar-height', false, true, {
      platform: 'linux',
      executableCandidates: [exePath],
      dataDirCandidates: [dataDir],
      exportBackupFn: async (_label, files) => {
        backedUpFiles = files.length;
        return { backupId: 'pre-te-001' };
      },
    });
    assert.equal(disabledRes.ok, true);
    assert.equal(disabledRes.backupCreatedId, 'pre-te-001');
    assert.ok(backedUpFiles >= 1);

    const afterDisable = await detectWindhawk({
      platform: 'linux',
      executableCandidates: [exePath],
      dataDirCandidates: [dataDir],
    });
    assert.equal(afterDisable.mods[0].enabled, false);

    const uninstallRes = await uninstallWindhawkMod('taskbar-height', true, {
      platform: 'linux',
      executableCandidates: [exePath],
      dataDirCandidates: [dataDir],
    });
    assert.equal(uninstallRes.ok, true);
    assert.equal(fs.existsSync(path.join(modsDir, 'taskbar-height.wh.cpp')), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('rainmeterManager parses INI, enumerates skins, blocks traversal, and executes CLI bangs on confirmation', async () => {
  const dir = makeTempDir('irnix-os-rm-');
  try {
    const exePath = path.join(dir, 'Rainmeter.exe');
    const settingsFile = path.join(dir, 'Rainmeter.ini');
    const skinsRoot = path.join(dir, 'Skins');
    const clockDir = path.join(skinsRoot, 'Mond', 'Clock');
    fs.mkdirSync(clockDir, { recursive: true });
    fs.writeFileSync(exePath, 'stub', 'utf-8');
    fs.writeFileSync(path.join(clockDir, 'Clock.ini'), '[Rainmeter]\nUpdate=1000\n', 'utf-8');
    fs.writeFileSync(
      settingsFile,
      `[Rainmeter]\nSkinPath=${skinsRoot}\n\n[Mond\\Clock]\nActive=1\n`,
      'utf-8'
    );

    const parsed = parseRainmeterIni(fs.readFileSync(settingsFile, 'utf-8'));
    assert.equal(parsed.activeConfigs.has('mond\\clock'), true);

    const status = await detectRainmeter({
      platform: 'linux',
      executableCandidates: [exePath],
      settingsCandidates: [settingsFile],
      skinsDirOverride: skinsRoot,
    });
    assert.equal(status.installed, true);
    assert.equal(status.skins.length, 1);
    assert.equal(status.skins[0].active, true);
    assert.equal(status.skins[0].iniFile, 'Clock.ini');

    assert.equal(validateRainmeterConfigPath('..\\..\\Windows'), false);
    assert.equal(validateRainmeterConfigPath('Mond\\Clock; calc.exe'), false);
    assert.equal(validateRainmeterConfigPath('Mond\\Clock'), true);

    const unconfirmed = await controlRainmeterSkin('deactivate', 'Mond\\Clock', undefined, false, {
      executableCandidates: [exePath],
      settingsCandidates: [settingsFile],
      skinsDirOverride: skinsRoot,
    });
    assert.equal(unconfirmed.requiresConfirmation, true);

    let executedArgs: string[] = [];
    const activated = await controlRainmeterSkin('activate', 'Mond\\Clock', 'Clock.ini', true, {
      platform: 'linux',
      executableCandidates: [exePath],
      settingsCandidates: [settingsFile],
      skinsDirOverride: skinsRoot,
      runner: {
        async exec(_file, args) {
          executedArgs = args;
          return { exitCode: 0, stdout: '', stderr: '' };
        },
      },
    });
    assert.equal(activated.ok, true);
    assert.deepEqual(executedArgs, ['!ActivateConfig', 'Mond\\Clock', 'Clock.ini']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
