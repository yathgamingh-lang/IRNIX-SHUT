import { ALLOWLISTED_APPS, evaluateActionGate, isForbiddenCommand } from './permissions.ts';
import type { AgentDefinition, AgentId, ExecutionStageTrace, PlannedAction } from './types.ts';

export const IRNIX_AGENTS: AgentDefinition[] = [
  {
    id: 'main',
    name: 'Main Personal Assistant',
    shortTitle: 'IRNIX Core',
    description: 'Orchestrates multi-step intent, conversation memory, and delegates tasks to specialist agents.',
    capabilities: ['Intent routing', 'Multi-agent synthesis', 'Personal memory', 'Natural dialogue'],
    systemFocus: 'Coordinate across tools cleanly, stay concise, and route specialized work transparently.',
    defaultRisk: 'LOW',
  },
  {
    id: 'windows',
    name: 'Windows Control Agent',
    shortTitle: 'Windows Control',
    description: 'Launches allowlisted Windows 10/11 apps, controls volume/power, locks workstation, and manages windows.',
    capabilities: ['App launching', 'Volume & brightness', 'Window switching', 'Power confirmation'],
    systemFocus: 'Produce safe, allowlisted Windows automation plans with explicit risk tagging.',
    defaultRisk: 'MEDIUM',
  },
  {
    id: 'research',
    name: 'Research Agent',
    shortTitle: 'Research',
    description: 'Synthesizes structured research briefs, source comparisons, and verified citations.',
    capabilities: ['Web grounding', 'Source comparison', 'Structured reports', 'Fact verification'],
    systemFocus: 'Provide balanced, well-cited research summaries with clear headings and tables.',
    defaultRisk: 'LOW',
  },
  {
    id: 'coding',
    name: 'Coding Agent',
    shortTitle: 'IRNIX Code',
    description: 'Plans architecture, writes TypeScript/Python/PowerShell modules, debugs stack traces, and reviews diffs.',
    capabilities: ['Plan / Build / Review', 'Code generation', 'Debugging', 'Refactoring'],
    systemFocus: 'Write clean, production-grade code with clear rationale and edge-case handling.',
    defaultRisk: 'LOW',
  },
  {
    id: 'files',
    name: 'File Management Agent',
    shortTitle: 'File Search',
    description: 'Searches Downloads/Documents, creates folders, organizes desktop clutter, and renames batches.',
    capabilities: ['Folder creation', 'Desktop organization', 'Local search', 'Safe file moves'],
    systemFocus: 'Plan non-destructive file operations and surface confirmation before moves or deletions.',
    defaultRisk: 'MEDIUM',
  },
  {
    id: 'voice',
    name: 'Voice Agent',
    shortTitle: 'Voice Engine',
    description: 'Handles wake-word commands ("Hey IRNIX"), push-to-talk transcripts, and concise spoken replies.',
    capabilities: ['Wake-word parsing', 'Spoken cadence', 'Interruption recovery', 'Follow-up context'],
    systemFocus: 'Respond in crisp, natural spoken sentences optimized for text-to-speech playback.',
    defaultRisk: 'LOW',
  },
  {
    id: 'document',
    name: 'Document Agent',
    shortTitle: 'Document AI',
    description: 'Reads uploaded PDFs, notes, and text extracts to produce structured summaries and Q&A.',
    capabilities: ['PDF analysis', 'Key takeaways', 'Clause extraction', 'OCR text reading'],
    systemFocus: 'Extract factual insights strictly from provided documents and highlight missing context.',
    defaultRisk: 'LOW',
  },
  {
    id: 'office',
    name: 'Office Agent',
    shortTitle: 'Office Suite',
    description: 'Drafts executive emails, analyzes CSV spreadsheets, builds presentation outlines, and translates copy.',
    capabilities: ['Email drafting', 'Spreadsheet formulas', 'Slide decks', 'Translation'],
    systemFocus: 'Deliver ready-to-send office artifacts formatted cleanly for Word, Excel, PowerPoint, and email.',
    defaultRisk: 'LOW',
  },
  {
    id: 'web',
    name: 'Web Browsing Agent',
    shortTitle: 'Phantom Web',
    description: 'Navigates URLs, summarizes webpages, searches YouTube topics, and prepares safe download plans.',
    capabilities: ['URL launch', 'Page summarization', 'YouTube search', 'Download checks'],
    systemFocus: 'Assist with web navigation and research while respecting site authentication and security.',
    defaultRisk: 'LOW',
  },
  {
    id: 'troubleshoot',
    name: 'Troubleshooting Agent',
    shortTitle: 'Diagnostics',
    description: 'Diagnoses Windows errors, app crashes, driver/network issues, and game performance bottlenecks.',
    capabilities: ['Error explanation', 'Screen OCR diagnosis', 'Network checks', 'Game tuning'],
    systemFocus: 'Give step-by-step safe diagnostic steps starting with reversible checks.',
    defaultRisk: 'LOW',
  },
  {
    id: 'system',
    name: 'System Monitoring Agent',
    shortTitle: 'System Monitor',
    description: 'Reports CPU, RAM, disk, battery, network status, running games, and startup application health.',
    capabilities: ['CPU & RAM telemetry', 'Battery & power', 'Disk space', 'Sensor checklist'],
    systemFocus: 'Present clear tabular hardware metrics and actionable resource optimization advice.',
    defaultRisk: 'LOW',
  },
];

export function stripWakeWord(rawInput: string): {
  cleaned: string;
  wakeWordDetected: boolean;
} {
  const trimmed = rawInput.trim();
  const wakeRegex = /^(?:hey\s+irnix|ok\s+irnix|irnix(?:\s+shut)?)[,\s:]+/i;
  if (wakeRegex.test(trimmed)) {
    return {
      cleaned: trimmed.replace(wakeRegex, '').trim(),
      wakeWordDetected: true,
    };
  }
  return { cleaned: trimmed, wakeWordDetected: false };
}

export interface RouteDecision {
  agentId: AgentId;
  secondaryAgents: AgentId[];
  cleanedPrompt: string;
  wakeWordDetected: boolean;
  plannedActions: PlannedAction[];
  executionTrace: ExecutionStageTrace[];
  blockedReason?: string;
}

export function buildExecutionTrace(input: {
  agentId: AgentId;
  cleanedPrompt: string;
  plannedActions: PlannedAction[];
  blockedReason?: string;
}): ExecutionStageTrace[] {
  const agentName = getAgentById(input.agentId).shortTitle;
  const understand: ExecutionStageTrace = {
    phase: 'understand',
    label: 'Understand',
    status: 'completed',
    detail: `Classified request for ${agentName}: "${input.cleanedPrompt.slice(0, 72)}"`,
  };

  if (input.blockedReason) {
    return [
      understand,
      {
        phase: 'plan',
        label: 'Plan',
        status: 'blocked',
        detail: 'Halted before tool planning by security policy.',
      },
      {
        phase: 'permission_check',
        label: 'Permission Check',
        status: 'blocked',
        detail: input.blockedReason,
      },
      {
        phase: 'execute',
        label: 'Execute',
        status: 'blocked',
        detail: 'Execution aborted — no system operations invoked.',
      },
      {
        phase: 'result',
        label: 'Result',
        status: 'blocked',
        detail: 'Blocked safely.',
      },
    ];
  }

  if (input.plannedActions.length === 0) {
    return [
      understand,
      {
        phase: 'plan',
        label: 'Plan',
        status: 'completed',
        detail: `Synthesize direct response using ${agentName}.`,
      },
      {
        phase: 'permission_check',
        label: 'Permission Check',
        status: 'completed',
        detail: 'Read-only reasoning — no host device permissions required.',
      },
      {
        phase: 'execute',
        label: 'Execute',
        status: 'completed',
        detail: 'Generated AI inference output.',
      },
      {
        phase: 'result',
        label: 'Result',
        status: 'completed',
        detail: 'Delivered response cleanly.',
      },
    ];
  }

  const needsApproval = input.plannedActions.some((a) => a.requiresConfirmation || a.status === 'pending');
  const needsDesktop = input.plannedActions.some((a) => a.desktopOnly);
  const emergencyBlocked = input.plannedActions.some((a) => a.status === 'blocked');

  return [
    understand,
    {
      phase: 'plan',
      label: 'Plan',
      status: 'completed',
      detail: input.plannedActions.map((a) => a.summary).join(' · '),
    },
    {
      phase: 'permission_check',
      label: 'Permission Check',
      status: emergencyBlocked ? 'blocked' : needsApproval ? 'awaiting_permission' : 'completed',
      detail: emergencyBlocked
        ? 'Blocked by Emergency Stop.'
        : needsApproval
          ? 'Requires explicit user approval before host execution.'
          : 'Pre-authorized low-risk capability.',
    },
    {
      phase: 'execute',
      label: 'Execute',
      status: emergencyBlocked
        ? 'blocked'
        : needsApproval
          ? 'awaiting_permission'
          : needsDesktop
            ? 'desktop_required'
            : 'completed',
      detail: emergencyBlocked
        ? 'Not executed.'
        : needsApproval
          ? 'Waiting for confirmation in Permission Gate below.'
          : needsDesktop
            ? 'Host OS execution runs in IRNIX CAPITAL Desktop/CLI bridge (not simulated on web).'
            : 'Executed server-side.',
    },
    {
      phase: 'result',
      label: 'Result',
      status: emergencyBlocked
        ? 'blocked'
        : needsApproval || needsDesktop
          ? 'awaiting_permission'
          : 'completed',
      detail: emergencyBlocked
        ? 'Action blocked.'
        : needsApproval
          ? 'Pending user approval.'
          : needsDesktop
            ? 'Plan prepared; run on Windows Desktop/CLI or connected RIVALRI device.'
            : 'Telemetry verified.',
    },
  ];
}

export function routeIntent(
  rawPrompt: string,
  options: { preferredAgent?: AgentId; emergencyStop?: boolean } = {}
): RouteDecision {
  const { cleaned, wakeWordDetected } = stripWakeWord(rawPrompt);
  const lower = cleaned.toLowerCase();
  const emergencyStop = Boolean(options.emergencyStop);

  const forbidden = isForbiddenCommand(cleaned);
  if (forbidden.forbidden) {
    const decision = {
      agentId: 'troubleshoot' as AgentId,
      secondaryAgents: [] as AgentId[],
      cleanedPrompt: cleaned,
      wakeWordDetected,
      plannedActions: [] as PlannedAction[],
      blockedReason: forbidden.reason,
    };
    return {
      ...decision,
      executionTrace: buildExecutionTrace(decision),
    };
  }

  let agentId: AgentId = options.preferredAgent && options.preferredAgent !== 'main'
    ? options.preferredAgent
    : 'main';
  const secondaryAgents: AgentId[] = [];
  const plannedActions: PlannedAction[] = [];

  // Detect Windows Control / File / System / Web commands
  const openAppMatch = lower.match(/^(?:open|launch|start)\s+([a-z0-9\s._-]+)$/i);
  const createFolderMatch = cleaned.match(/create\s+(?:a\s+)?folder\s+(?:called|named)?\s*["']?([a-z0-9 _-]+)["']?/i);

  if (/\b(shut\s*down|restart|reboot|lock\s+(?:my\s+)?(?:pc|computer)|volume|brightness|screenshot|capture\s+screen)\b/.test(lower)) {
    agentId = 'windows';

    if (/shut\s*down/.test(lower)) {
      plannedActions.push(
        evaluateActionGate(
          {
            id: 'act_shutdown',
            toolName: 'windows_shutdown',
            summary: 'Shut down Windows PC after 10-second confirmation timer',
            parameters: { mode: 'shutdown', delaySeconds: '10' },
            desktopOnly: true,
          },
          emergencyStop
        )
      );
    } else if (/restart|reboot/.test(lower)) {
      plannedActions.push(
        evaluateActionGate(
          {
            id: 'act_restart',
            toolName: 'windows_restart',
            summary: 'Restart Windows PC after confirmation',
            parameters: { mode: 'restart', delaySeconds: '10' },
            desktopOnly: true,
          },
          emergencyStop
        )
      );
    } else if (/lock/.test(lower)) {
      plannedActions.push(
        evaluateActionGate(
          {
            id: 'act_lock',
            toolName: 'windows_lock_pc',
            summary: 'Lock current Windows session',
            parameters: {},
            desktopOnly: true,
          },
          emergencyStop
        )
      );
    } else if (/volume/.test(lower)) {
      const direction = /mute/.test(lower)
        ? 'mute'
        : /down|decrease|lower/.test(lower)
        ? 'down'
        : 'up';
      plannedActions.push(
        evaluateActionGate(
          {
            id: 'act_volume',
            toolName: 'windows_set_volume',
            summary: `Adjust system master volume (${direction})`,
            parameters: { direction },
            desktopOnly: true,
          },
          emergencyStop
        )
      );
    } else if (/screenshot|capture\s+screen/.test(lower)) {
      plannedActions.push(
        evaluateActionGate(
          {
            id: 'act_screenshot',
            toolName: 'windows_screenshot',
            summary: 'Capture visible screen frame with user permission',
            parameters: { visibleIndicator: 'true' },
            desktopOnly: false,
          },
          emergencyStop
        )
      );
    }
  } else if (createFolderMatch || /\b(organize\s+(?:my\s+)?desktop|search\s+(?:my\s+)?downloads|find\s+file|last\s+document|move\s+file|rename\s+file)\b/.test(lower)) {
    agentId = 'files';
    if (createFolderMatch) {
      const folderName = createFolderMatch[1].trim();
      plannedActions.push(
        evaluateActionGate(
          {
            id: 'act_mkdir',
            toolName: 'fs_create_folder',
            summary: `Create folder "${folderName}" in user workspace`,
            parameters: { name: folderName },
            desktopOnly: true,
          },
          emergencyStop
        )
      );
    } else if (/organize\s+(?:my\s+)?desktop/.test(lower)) {
      plannedActions.push(
        evaluateActionGate(
          {
            id: 'act_organize_desktop',
            toolName: 'fs_organize_desktop',
            summary: 'Sort Desktop files into Documents, Images, and Archives folders',
            parameters: { target: 'Desktop' },
            desktopOnly: true,
          },
          emergencyStop
        )
      );
    } else if (/downloads/.test(lower)) {
      plannedActions.push(
        evaluateActionGate(
          {
            id: 'act_search_downloads',
            toolName: 'fs_search_folder',
            summary: 'Search local Downloads directory',
            parameters: { directory: 'Downloads', query: cleaned },
            desktopOnly: true,
          },
          emergencyStop
        )
      );
    }
  } else if (openAppMatch) {
    const target = openAppMatch[1].trim().toLowerCase();
    if (target.includes('youtube') || target.includes('google') || target.includes('github') || target.includes('.com') || target.includes('http')) {
      agentId = 'web';
      const url = target.includes('youtube')
        ? 'https://www.youtube.com'
        : target.includes('github')
        ? 'https://github.com'
        : target.startsWith('http')
        ? target
        : `https://${target.replace(/\s+/g, '')}.com`;
      plannedActions.push(
        evaluateActionGate(
          {
            id: 'act_open_url',
            toolName: 'web_open_url',
            summary: `Open website ${url}`,
            parameters: { url },
            desktopOnly: false,
          },
          emergencyStop
        )
      );
    } else {
      agentId = 'windows';
      const appEntry = ALLOWLISTED_APPS[target];
      plannedActions.push(
        evaluateActionGate(
          {
            id: 'act_open_app',
            toolName: 'windows_open_app',
            summary: appEntry
              ? `Launch ${appEntry.label} (${appEntry.executable})`
              : `Check allowlist and launch "${target}"`,
            parameters: { appKey: target, executable: appEntry?.executable ?? target },
            desktopOnly: true,
          },
          emergencyStop
        )
      );
    }
  } else if (/\b(cpu|ram|memory|battery|disk|temperature|gpu|fps|hardware|specs|network)\b/.test(lower)) {
    agentId = 'system';
    plannedActions.push(
      evaluateActionGate(
        {
          id: 'act_sys_telemetry',
          toolName: 'system_read_telemetry',
          summary: 'Read CPU, RAM, battery, and system telemetry',
          parameters: {},
          desktopOnly: false,
        },
        emergencyStop
      )
    );
  } else if (/\b(code|typescript|python|react|bug|stack\s*trace|function|refactor|sql|api|script)\b/.test(lower)) {
    agentId = 'coding';
  } else if (/\b(pdf|summarize\s+this|document|contract|ocr|extract\s+text)\b/.test(lower)) {
    agentId = 'document';
  } else if (/\b(email|spreadsheet|excel|csv|presentation|slides|powerpoint|translate|meeting\s+notes|memo)\b/.test(lower)) {
    agentId = 'office';
  } else if (/\b(search\s+the\s+web|youtube|website|compare|research|news|weather|latest)\b/.test(lower)) {
    agentId = lower.includes('research') || lower.includes('compare') ? 'research' : 'web';
  } else if (/\b(error|crash|fix|troubleshoot|broken|not\s+working|lag|slow)\b/.test(lower)) {
    agentId = 'troubleshoot';
  }

  if (options.preferredAgent && options.preferredAgent !== 'main' && options.preferredAgent !== agentId) {
    secondaryAgents.push(agentId);
    agentId = options.preferredAgent;
  }

  return {
    agentId,
    secondaryAgents,
    cleanedPrompt: cleaned,
    wakeWordDetected,
    plannedActions,
    executionTrace: buildExecutionTrace({
      agentId,
      cleanedPrompt: cleaned,
      plannedActions,
    }),
  };
}

export function getAgentById(id: AgentId): AgentDefinition {
  return IRNIX_AGENTS.find((a) => a.id === id) ?? IRNIX_AGENTS[0];
}
