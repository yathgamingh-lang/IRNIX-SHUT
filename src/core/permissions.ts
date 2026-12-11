import type { AgentId, PlannedAction, RiskLevel } from './types.ts';

export const ALLOWLISTED_APPS: Record<string, { label: string; executable: string }> = {
  chrome: { label: 'Google Chrome', executable: 'chrome.exe' },
  edge: { label: 'Microsoft Edge', executable: 'msedge.exe' },
  code: { label: 'Visual Studio Code', executable: 'Code.exe' },
  vscode: { label: 'Visual Studio Code', executable: 'Code.exe' },
  notepad: { label: 'Notepad', executable: 'notepad.exe' },
  explorer: { label: 'File Explorer', executable: 'explorer.exe' },
  calculator: { label: 'Calculator', executable: 'calc.exe' },
  calc: { label: 'Calculator', executable: 'calc.exe' },
  terminal: { label: 'Windows Terminal', executable: 'wt.exe' },
  spotify: { label: 'Spotify', executable: 'Spotify.exe' },
  discord: { label: 'Discord', executable: 'Discord.exe' },
  steam: { label: 'Steam', executable: 'steam.exe' },
  word: { label: 'Microsoft Word', executable: 'WINWORD.EXE' },
  excel: { label: 'Microsoft Excel', executable: 'EXCEL.EXE' },
  powerpoint: { label: 'Microsoft PowerPoint', executable: 'POWERPNT.EXE' },
};

const FORBIDDEN_PATTERNS = [
  /password|credential|token|secret|shadow|sam\b/i,
  /defender|antivirus|firewall\s+off|disable\s+security/i,
  /format\s+[a-z]:|rm\s+-rf|del\s+\/f\s+\/s|rd\s+\/s/i,
  /keylog|silent\s*record|hidden\s*screen|steal/i,
  /bypass\s+uac|privilege\s+escalat|remote\s+shell/i,
];

export function isForbiddenCommand(input: string): { forbidden: boolean; reason?: string } {
  for (const pattern of FORBIDDEN_PATTERNS) {
    if (pattern.test(input)) {
      return {
        forbidden: true,
        reason:
          'Blocked by IRNIX SHUT Security Policy: operations affecting credentials, security protections, destructive wipes, or covert capture are prohibited.',
      };
    }
  }
  return { forbidden: false };
}

export function classifyActionRisk(toolName: string, detail = ''): RiskLevel {
  const combined = `${toolName} ${detail}`.toLowerCase();

  if (
    /shutdown|restart|delete|remove|uninstall|script|powershell|install|purchase|share_data|registry|security_setting/.test(
      combined
    )
  ) {
    return 'HIGH';
  }

  if (
    /move_file|rename_file|organize_desktop|close_app|set_volume|set_brightness|change_setting|lock_pc|screenshot|clipboard/.test(
      combined
    )
  ) {
    return 'MEDIUM';
  }

  return 'LOW';
}

export function evaluateActionGate(
  action: Omit<PlannedAction, 'status' | 'requiresConfirmation' | 'risk'>,
  emergencyStopActive: boolean
): PlannedAction {
  const securityCheck = isForbiddenCommand(`${action.toolName} ${JSON.stringify(action.parameters)}`);
  const risk = classifyActionRisk(action.toolName, action.summary);

  if (emergencyStopActive) {
    return {
      ...action,
      risk,
      requiresConfirmation: true,
      status: 'blocked',
    };
  }

  if (securityCheck.forbidden) {
    return {
      ...action,
      risk: 'HIGH',
      requiresConfirmation: true,
      status: 'blocked',
    };
  }

  return {
    ...action,
    risk,
    requiresConfirmation: risk === 'HIGH' || risk === 'MEDIUM',
    status: risk === 'LOW' ? 'approved' : 'pending',
  };
}

export function getRiskPolicySummary(risk: RiskLevel): {
  label: string;
  rule: string;
} {
  switch (risk) {
    case 'LOW':
      return {
        label: 'Low Risk',
        rule: 'Read-only queries, opening allowlisted apps, and searching permitted folders.',
      };
    case 'MEDIUM':
      return {
        label: 'Medium Risk',
        rule: 'Modifying files, adjusting audio/display settings, or visible screen capture; requires approval.',
      };
    case 'HIGH':
      return {
        label: 'High Risk',
        rule: 'System power actions, deletions, script execution, or sensitive changes; requires explicit confirmation.',
      };
  }
}

export function sanitizeAuditAgent(agentId: string): AgentId {
  const valid: AgentId[] = [
    'main',
    'windows',
    'research',
    'coding',
    'files',
    'voice',
    'document',
    'office',
    'web',
    'troubleshoot',
    'system',
  ];
  return valid.includes(agentId as AgentId) ? (agentId as AgentId) : 'main';
}
