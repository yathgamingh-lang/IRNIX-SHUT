import { classifyActionRisk } from './permissions.ts';
import type { AutomationRoutine, RiskLevel } from './types.ts';

export interface RoutineInput {
  name: string;
  triggerType: AutomationRoutine['triggerType'];
  triggerValue: string;
  steps: string[];
}

export function validateRoutineInput(input: RoutineInput): {
  valid: boolean;
  error?: string;
  risk: RiskLevel;
} {
  if (!input.name.trim()) {
    return { valid: false, error: 'Routine name is required.', risk: 'LOW' };
  }
  if (!input.triggerValue.trim() && input.triggerType !== 'startup' && input.triggerType !== 'manual') {
    return { valid: false, error: 'Trigger condition value is required.', risk: 'LOW' };
  }
  const cleanSteps = input.steps.map((s) => s.trim()).filter(Boolean);
  if (cleanSteps.length === 0) {
    return { valid: false, error: 'Add at least one action step.', risk: 'LOW' };
  }

  let highestRisk: RiskLevel = 'LOW';
  for (const step of cleanSteps) {
    const r = classifyActionRisk(step, step);
    if (r === 'HIGH') highestRisk = 'HIGH';
    else if (r === 'MEDIUM' && highestRisk === 'LOW') highestRisk = 'MEDIUM';
  }

  return { valid: true, risk: highestRisk };
}

export function matchVoiceRoutine(
  transcript: string,
  routines: AutomationRoutine[]
): AutomationRoutine | null {
  const normalized = transcript.trim().toLowerCase();
  return (
    routines.find(
      (r) =>
        r.enabled &&
        r.triggerType === 'voice_phrase' &&
        r.triggerValue.trim().length > 0 &&
        normalized.includes(r.triggerValue.trim().toLowerCase())
    ) ?? null
  );
}
