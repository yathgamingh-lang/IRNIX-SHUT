import { GoogleGenAI, Type } from '@google/genai';
import type { AgentRunRecord, CustomAgent, RiskLevel, WorkflowStepStatus } from '../core/types.ts';
import * as db from './db.ts';

const activeAbortControllers = new Map<string, AbortController>();

function abortError(): DOMException {
  return new DOMException('Workflow cancelled by user.', 'AbortError');
}

async function withAbortSignal<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) throw abortError();
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(abortError());
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (val) => {
        signal.removeEventListener('abort', onAbort);
        resolve(val);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });
}

export function auditImportedAgentPermissions(candidate: Partial<CustomAgent>): {
  elevatedPermissions: string[];
  recommendedRisk: RiskLevel;
  warnings: string[];
} {
  const perms = Array.isArray(candidate.permissions) ? candidate.permissions.map(String) : [];
  const elevatedPermissions = perms.filter((p) =>
    /(shell|exec|write|delete|power|network:external|admin|registry)/i.test(p)
  );
  const warnings: string[] = [];
  if (elevatedPermissions.length > 0) {
    warnings.push(
      `Elevated permission(s) detected: ${elevatedPermissions.join(', ')}. Review instructions before enabling.`
    );
  }
  if (/eval\(|child_process|powershell\s+-enc|invoke-expression/i.test(String(candidate.instructions || ''))) {
    warnings.push('Agent instructions reference dynamic shell or script evaluation patterns.');
  }

  const recommendedRisk: RiskLevel =
    elevatedPermissions.some((p) => /(shell|exec|delete|power|registry)/i.test(p)) || warnings.length > 1
      ? 'HIGH'
      : elevatedPermissions.length > 0
      ? 'MEDIUM'
      : (candidate.riskLevel as RiskLevel) || 'LOW';

  return { elevatedPermissions, recommendedRisk, warnings };
}

export async function generateAgentFromDescription(descriptionPrompt: string): Promise<CustomAgent> {
  const cleanPrompt = descriptionPrompt.trim();
  if (!cleanPrompt) {
    throw new Error('Describe the agent you want to create.');
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (apiKey) {
    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
      const res = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Design a safe, specialized IRNIX SHUT AI custom agent for this request:\n"${cleanPrompt}"`,
        config: {
          systemInstruction:
            'You are IRNIX AGENT FACTORY. Generate a concise structured agent blueprint with realistic workflow steps, safe permission scopes, and clear instructions.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              name: { type: Type.STRING },
              role: { type: Type.STRING },
              description: { type: Type.STRING },
              instructions: { type: Type.STRING },
              tools: { type: Type.ARRAY, items: { type: Type.STRING } },
              triggers: { type: Type.ARRAY, items: { type: Type.STRING } },
              permissions: { type: Type.ARRAY, items: { type: Type.STRING } },
              riskLevel: { type: Type.STRING, enum: ['LOW', 'MEDIUM', 'HIGH'] },
              workflowSteps: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: [
              'name',
              'role',
              'description',
              'instructions',
              'tools',
              'triggers',
              'permissions',
              'riskLevel',
              'workflowSteps',
            ],
          },
        },
      });
      const parsed = JSON.parse(res.text || '{}') as Partial<CustomAgent>;
      if (parsed.name && parsed.instructions) {
        return db.saveCustomAgent({
          name: parsed.name.slice(0, 80),
          role: (parsed.role || 'Custom Specialist').slice(0, 60),
          description: (parsed.description || cleanPrompt).slice(0, 300),
          instructions: parsed.instructions,
          tools: Array.isArray(parsed.tools) ? parsed.tools.slice(0, 8) : ['chat:stream'],
          triggers: Array.isArray(parsed.triggers) ? parsed.triggers.slice(0, 6) : ['manual'],
          permissions: Array.isArray(parsed.permissions) ? parsed.permissions.slice(0, 8) : ['workspace:read'],
          riskLevel: (parsed.riskLevel as RiskLevel) || 'LOW',
          status: 'active',
          source: 'factory',
          trusted: true,
          workflowSteps: Array.isArray(parsed.workflowSteps)
            ? parsed.workflowSteps.slice(0, 8)
            : ['Analyze input', 'Plan execution', 'Verify result'],
        });
      }
    } catch {
      // Fallback cleanly to deterministic creation if model request is transient
    }
  }

  const titleWords = cleanPrompt.split(/\s+/).slice(0, 4).join(' ');
  return db.saveCustomAgent({
    name: `${titleWords.charAt(0).toUpperCase()}${titleWords.slice(1)} Agent`,
    role: 'Custom Workflow',
    description: cleanPrompt.slice(0, 260),
    instructions: `Execute the user goal reliably and safely: ${cleanPrompt}. Report honest progress and never fabricate unverified results.`,
    tools: ['chat:stream', 'workspace:read'],
    triggers: ['manual'],
    permissions: ['workspace:read'],
    riskLevel: 'LOW',
    status: 'active',
    source: 'factory',
    trusted: true,
    workflowSteps: ['Clarify goal & constraints', 'Execute planned actions', 'Verify deliverables'],
  });
}

export function buildMultiAgentPlan(prompt: string, customAgent?: CustomAgent): WorkflowStepStatus[] {
  if (customAgent && customAgent.workflowSteps.length > 0) {
    return customAgent.workflowSteps.map((step, i) => ({
      id: `step_${i + 1}`,
      role: customAgent.role,
      title: step,
      status: 'pending',
      detail: 'Queued',
    }));
  }

  const lower = prompt.toLowerCase();
  if (/(build|create|website|app|ecommerce|e-commerce|dashboard|saas|backend|frontend)/i.test(lower)) {
    return [
      { id: 'step_1', role: 'Planning Agent', title: 'Architecture & scope specification', status: 'pending', detail: 'Queued' },
      { id: 'step_2', role: 'UI / Frontend Agent', title: 'Responsive layout & component hierarchy', status: 'pending', detail: 'Queued' },
      { id: 'step_3', role: 'Backend / DB Agent', title: 'API routes & persistent schema', status: 'pending', detail: 'Queued' },
      { id: 'step_4', role: 'Security & QA Agent', title: 'Input validation, tests & verification', status: 'pending', detail: 'Queued' },
    ];
  }

  return [
    { id: 'step_1', role: 'IRNIX Core', title: 'Intent & context analysis', status: 'pending', detail: 'Queued' },
    { id: 'step_2', role: 'Specialist Execution', title: 'Tool & synthesis pass', status: 'pending', detail: 'Queued' },
    { id: 'step_3', role: 'Verification Agent', title: 'Quality & safety check', status: 'pending', detail: 'Queued' },
  ];
}

export async function runOrchestratedWorkflow(params: {
  agentId: string;
  agentName: string;
  prompt: string;
  customAgent?: CustomAgent;
  stepRunner?: (ctx: {
    stepIndex: number;
    step: WorkflowStepStatus;
    totalSteps: number;
    priorOutputs: string[];
    signal: AbortSignal;
  }) => Promise<string>;
}): Promise<AgentRunRecord> {
  const settings = db.getSettings();
  if (settings.emergencyStop) {
    throw new Error('Emergency Stop is active. Clear it in Permissions before running workflows.');
  }

  const runId = `run_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const steps = buildMultiAgentPlan(params.prompt, params.customAgent);
  const controller = new AbortController();
  activeAbortControllers.set(runId, controller);

  const runRecord: AgentRunRecord = {
    id: runId,
    agentId: params.agentId,
    agentName: params.agentName,
    prompt: params.prompt,
    status: 'running',
    steps,
    resultSummary: '',
    startedAt: new Date().toISOString(),
  };
  db.saveAgentRun(runRecord);

  const apiKey = process.env.GEMINI_API_KEY;
  const ai = apiKey
    ? new GoogleGenAI({ apiKey, httpOptions: { headers: { 'User-Agent': 'aistudio-build' } } })
    : null;

  const stepOutputs: string[] = [];

  const markCancelled = (currentIdx: number, reason: string): AgentRunRecord => {
    for (let j = currentIdx; j < steps.length; j++) {
      if (steps[j].status === 'pending' || steps[j].status === 'running') {
        steps[j].status = 'cancelled';
        steps[j].detail = j === currentIdx ? reason : 'Skipped after abort.';
      }
    }
    runRecord.status = 'cancelled';
    runRecord.finishedAt = new Date().toISOString();
    runRecord.resultSummary = stepOutputs.join('\n\n') || reason;
    db.saveAgentRun(runRecord);
    return runRecord;
  };

  let currentStepIndex = 0;

  try {
    for (let i = 0; i < steps.length; i++) {
      currentStepIndex = i;
      if (controller.signal.aborted || db.getSettings().emergencyStop) {
        return markCancelled(i, 'Halted by user cancellation / Emergency Stop.');
      }

      steps[i].status = 'running';
      steps[i].detail = 'Executing...';
      db.saveAgentRun(runRecord);

      if (params.stepRunner) {
        const text = (
          await withAbortSignal(
            params.stepRunner({
              stepIndex: i,
              step: steps[i],
              totalSteps: steps.length,
              priorOutputs: stepOutputs.slice(),
              signal: controller.signal,
            }),
            controller.signal
          )
        ).trim();
        steps[i].status = 'done';
        steps[i].detail = text.slice(0, 260);
        stepOutputs.push(`### ${steps[i].role}: ${steps[i].title}\n${text}`);
      } else if (ai) {
        const resp = await withAbortSignal(
          ai.models.generateContent({
            model: 'gemini-3.5-flash-lite',
            contents: `Project/Task Goal: ${params.prompt}\nCurrent Step (${i + 1}/${steps.length}) — ${steps[i].role}: ${steps[i].title}\nPrior Context:\n${stepOutputs.slice(-2).join('\n') || 'None'}\n\nProduce concise, concrete technical deliverables for this step only (max 140 words).`,
            config: {
              systemInstruction: params.customAgent?.instructions || 'You are an IRNIX Core specialist step agent.',
              abortSignal: controller.signal,
            },
          }),
          controller.signal
        );
        const text = (resp.text || 'Step completed.').trim();
        steps[i].status = 'done';
        steps[i].detail = text.slice(0, 260);
        stepOutputs.push(`### ${steps[i].role}: ${steps[i].title}\n${text}`);
      } else {
        steps[i].status = 'done';
        steps[i].detail = `Prepared ${steps[i].title} blueprint for "${params.prompt.slice(0, 60)}".`;
        stepOutputs.push(`### ${steps[i].role}: ${steps[i].title}\n${steps[i].detail}`);
      }

      db.saveAgentRun(runRecord);
    }

    runRecord.status = 'completed';
    runRecord.finishedAt = new Date().toISOString();
    runRecord.resultSummary = stepOutputs.join('\n\n');
    db.saveAgentRun(runRecord);
    db.addAuditLog({
      action: 'workflow_orchestrated',
      agentId: 'main',
      risk: params.customAgent?.riskLevel || 'LOW',
      status: 'allowed',
      detail: `Completed multi-step run "${params.agentName}" (${steps.length} steps).`,
    });
    return runRecord;
  } catch (err) {
    if (controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
      return markCancelled(currentStepIndex, 'Halted mid-step by user cancellation.');
    }
    runRecord.status = 'failed';
    runRecord.finishedAt = new Date().toISOString();
    runRecord.resultSummary = err instanceof Error ? err.message : 'Workflow failed.';
    db.saveAgentRun(runRecord);
    return runRecord;
  } finally {
    activeAbortControllers.delete(runId);
  }
}

export function cancelAgentRun(runId: string): boolean {
  const ctrl = activeAbortControllers.get(runId);
  if (ctrl) {
    ctrl.abort();
    return true;
  }
  const existing = db.listAgentRuns().find((r) => r.id === runId);
  if (existing && existing.status === 'running') {
    existing.status = 'cancelled';
    existing.finishedAt = new Date().toISOString();
    existing.steps = existing.steps.map((s) =>
      s.status === 'running' || s.status === 'pending'
        ? { ...s, status: 'cancelled', detail: 'Cancelled by user.' }
        : s
    );
    db.saveAgentRun(existing);
    return true;
  }
  return false;
}
