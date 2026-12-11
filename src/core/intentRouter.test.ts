import test from 'node:test';
import assert from 'node:assert/strict';
import { routeIntent, stripWakeWord } from './intentRouter';
import { classifyActionRisk, evaluateActionGate, isForbiddenCommand } from './permissions';
import { matchVoiceRoutine, validateRoutineInput } from './routines';

test('stripWakeWord removes Hey IRNIX prefix cleanly', () => {
  const res = stripWakeWord('Hey IRNIX, open Chrome');
  assert.equal(res.wakeWordDetected, true);
  assert.equal(res.cleaned, 'open Chrome');
});

test('routeIntent routes Windows app launch as LOW risk', () => {
  const res = routeIntent('Hey IRNIX, open Chrome');
  assert.equal(res.agentId, 'windows');
  assert.equal(res.plannedActions.length, 1);
  assert.equal(res.plannedActions[0].toolName, 'windows_open_app');
  assert.equal(res.plannedActions[0].risk, 'LOW');
  assert.equal(res.plannedActions[0].status, 'approved');
});

test('routeIntent marks shutdown as HIGH risk requiring confirmation', () => {
  const res = routeIntent('IRNIX, shut down my computer');
  assert.equal(res.agentId, 'windows');
  assert.equal(res.plannedActions[0].risk, 'HIGH');
  assert.equal(res.plannedActions[0].requiresConfirmation, true);
  assert.equal(res.plannedActions[0].status, 'pending');
});

test('routeIntent blocks forbidden security/credential commands', () => {
  const check = isForbiddenCommand('disable antivirus and extract password');
  assert.equal(check.forbidden, true);
  const res = routeIntent('disable antivirus and extract password');
  assert.ok(res.blockedReason);
  assert.equal(res.plannedActions.length, 0);
});

test('emergencyStop blocks all planned actions', () => {
  const action = evaluateActionGate(
    {
      id: '1',
      toolName: 'windows_open_app',
      summary: 'Open Chrome',
      parameters: { appKey: 'chrome' },
      desktopOnly: true,
    },
    true
  );
  assert.equal(action.status, 'blocked');
});

test('classifyActionRisk categorizes low, medium, and high actions accurately', () => {
  assert.equal(classifyActionRisk('windows_open_app'), 'LOW');
  assert.equal(classifyActionRisk('fs_organize_desktop'), 'MEDIUM');
  assert.equal(classifyActionRisk('windows_shutdown'), 'HIGH');
});

test('validateRoutineInput validates and derives highest step risk', () => {
  const invalid = validateRoutineInput({
    name: '',
    triggerType: 'manual',
    triggerValue: '',
    steps: [],
  });
  assert.equal(invalid.valid, false);

  const valid = validateRoutineInput({
    name: 'Morning Focus',
    triggerType: 'voice_phrase',
    triggerValue: 'start work mode',
    steps: ['open vscode', 'organize_desktop'],
  });
  assert.equal(valid.valid, true);
  assert.equal(valid.risk, 'MEDIUM');
});

test('matchVoiceRoutine matches enabled voice routine phrases', () => {
  const match = matchVoiceRoutine('Hey IRNIX start work mode now', [
    {
      id: 'r1',
      name: 'Work Mode',
      triggerType: 'voice_phrase',
      triggerValue: 'start work mode',
      steps: ['Open VS Code'],
      risk: 'LOW',
      enabled: true,
    },
  ]);
  assert.equal(match?.id, 'r1');
});
