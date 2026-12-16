import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyWindowsBuild, getCompatibilityReport } from '../electron/modules/windowsCompat.js';
import {
  collectSystemTelemetry,
  openWindowsSettingsPage,
} from '../electron/modules/systemControlCenter.js';
import {
  launchAllowlistedApp,
  launchDiscoveredShortcut,
  openExplorerFolder,
} from '../electron/modules/desktopLauncher.js';

test('classifyWindowsBuild distinguishes Windows 10, Windows 11, and older builds', () => {
  assert.equal(classifyWindowsBuild(22631), 'Windows 11');
  assert.equal(classifyWindowsBuild(19045), 'Windows 10');
  assert.equal(classifyWindowsBuild(10240), 'Windows 10');
  assert.equal(classifyWindowsBuild(9600), 'Unsupported Windows');
  assert.equal(classifyWindowsBuild(null), 'Unsupported Windows');
});

test('getCompatibilityReport enters safe fallback on non-Windows host', async () => {
  const report = await getCompatibilityReport({ platform: 'linux', arch: 'x64' });
  assert.equal(report.isWindows, false);
  assert.equal(report.fallbackMode, true);
  assert.equal(report.supported, false);
  assert.match(report.fallbackReason || '', /linux/i);
});

test('getCompatibilityReport parses mocked Windows 11 CIM output cleanly', async () => {
  const report = await getCompatibilityReport({
    platform: 'win32',
    arch: 'x64',
    runner: {
      async exec() {
        return {
          exitCode: 0,
          stderr: '',
          stdout: JSON.stringify({
            Caption: 'Microsoft Windows 11 Pro',
            Version: '10.0.22631',
            BuildNumber: 22631,
            DisplayVersion: '23H2',
            IsAdmin: true,
          }),
        };
      },
    },
  });

  assert.equal(report.osFamily, 'Windows 11');
  assert.equal(report.buildNumber, 22631);
  assert.equal(report.releaseId, '23H2');
  assert.equal(report.isAdmin, true);
  assert.equal(report.supported, true);
  assert.equal(report.fallbackMode, false);
});

test('collectSystemTelemetry reports unavailable Windows CIM sections honestly on non-Windows', async () => {
  const telemetry = await collectSystemTelemetry({ platform: 'linux', sampleDelayMs: 45 });
  assert.equal(telemetry.isWindows, false);
  assert.ok(telemetry.ramTotalBytes > 0);
  assert.equal(telemetry.disks.length, 0);
  assert.ok(telemetry.disksUnavailableReason);
  assert.equal(telemetry.battery.present, false);
  assert.ok(telemetry.battery.unavailableReason);
});

test('collectSystemTelemetry maps mocked Windows Control Center payload', async () => {
  const telemetry = await collectSystemTelemetry({
    platform: 'win32',
    sampleDelayMs: 45,
    runner: {
      async exec() {
        return {
          exitCode: 0,
          stderr: '',
          stdout: JSON.stringify({
            os: { Caption: 'Microsoft Windows 11 Pro', Version: '10.0.22631', BuildNumber: 22631 },
            isAdmin: false,
            gpu: [{ Name: 'NVIDIA GeForce RTX 4070', DriverVersion: '32.0.15.6094' }],
            disks: [{ DeviceID: 'C:', VolumeName: 'System', FileSystem: 'NTFS', Size: 1000e9, FreeSpace: 400e9 }],
            processes: [{ Id: 4242, ProcessName: 'Code', CPU: 12.4, WorkingSetMB: 512.3 }],
            startup: [{ Name: 'OneDrive', Command: 'OneDrive.exe', Location: 'HKU\\Run', User: 'PC\\User' }],
            battery: { EstimatedChargeRemaining: 84, BatteryStatus: 2, EstimatedRunTime: 180 },
          }),
        };
      },
    },
  });

  assert.equal(telemetry.osBuild, 22631);
  assert.equal(telemetry.gpuName, 'NVIDIA GeForce RTX 4070');
  assert.equal(telemetry.disks.length, 1);
  assert.equal(telemetry.disks[0].usedPercent, 60);
  assert.equal(telemetry.processes[0].name, 'Code');
  assert.equal(telemetry.startupApps[0].name, 'OneDrive');
  assert.equal(telemetry.battery.chargePercent, 84);
  assert.equal(telemetry.battery.status, 'AC Connected');
});

test('openWindowsSettingsPage enforces strict allowlist and blocks arbitrary URIs', async () => {
  const blocked = await openWindowsSettingsPage('evil-uri', { platform: 'win32' });
  assert.equal(blocked.ok, false);

  let openedUri = '';
  const okRes = await openWindowsSettingsPage('windows-update', {
    platform: 'win32',
    openExternal: (uri) => {
      openedUri = uri;
    },
  });
  assert.equal(okRes.ok, true);
  assert.equal(openedUri, 'ms-settings:windowsupdate');
});

test('desktopLauncher blocks unknown apps, non-Windows Explorer, and external shortcuts', async () => {
  const unknownApp = await launchAllowlistedApp('arbitrary-shell', { platform: 'win32' });
  assert.equal(unknownApp.ok, false);

  const explorerLinux = await openExplorerFolder('documents', { platform: 'linux' });
  assert.equal(explorerLinux.ok, false);

  const badShortcut = await launchDiscoveredShortcut('C:\\Windows\\System32\\cmd.exe', {
    platform: 'win32',
  });
  assert.equal(badShortcut.ok, false);
});
