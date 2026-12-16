import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Binary,
  Bot,
  CheckCircle2,
  Code2,
  Copy,
  Download,
  FileCode2,
  FolderPlus,
  Pause,
  Play,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  AgentRunRecord,
  CustomAgent,
  StaticBinaryAnalysis,
  WorkspaceProjectSummary,
} from '../../core/types';
import { MarkdownRenderer } from '../MarkdownRenderer';

interface AgentFactoryViewProps {
  customAgents: CustomAgent[];
  agentRuns: AgentRunRecord[];
  firebaseEmail?: string | null;
  onRefreshAgents: () => Promise<void>;
  onSyncAgentToCloud?: (agent: CustomAgent) => Promise<void>;
}

export const AgentFactoryView: React.FC<AgentFactoryViewProps> = ({
  customAgents,
  agentRuns,
  firebaseEmail,
  onRefreshAgents,
  onSyncAgentToCloud,
}) => {
  const [nlPrompt, setNlPrompt] = useState('');
  const [creating, setCreating] = useState(false);
  const [orchestratePrompt, setOrchestratePrompt] = useState('');
  const [selectedAgentId, setSelectedAgentId] = useState<string>('main');
  const [runningWorkflow, setRunningWorkflow] = useState(false);
  const [importJsonText, setImportJsonText] = useState('');
  const [showImport, setShowImport] = useState(false);
  const [error, setError] = useState('');
  const [statusNote, setStatusNote] = useState('');

  const handleGenerateAgent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nlPrompt.trim()) return;
    setError('');
    setCreating(true);
    try {
      const resp = await fetch('/api/custom-agents/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: nlPrompt.trim() }),
      });
      const data = (await resp.json()) as { agent?: CustomAgent; error?: string };
      if (!resp.ok) throw new Error(data.error || 'Agent generation failed.');
      setNlPrompt('');
      setStatusNote(`Created custom agent "${data.agent?.name}".`);
      await onRefreshAgents();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Creation failed.');
    } finally {
      setCreating(false);
    }
  };

  const handleRunOrchestrator = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orchestratePrompt.trim()) return;
    setError('');
    setRunningWorkflow(true);
    try {
      const resp = await fetch('/api/agent-runs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ agentId: selectedAgentId, prompt: orchestratePrompt.trim() }),
      });
      const data = (await resp.json()) as { run?: AgentRunRecord; error?: string };
      if (!resp.ok) throw new Error(data.error || 'Workflow execution failed.');
      setOrchestratePrompt('');
      await onRefreshAgents();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Workflow failed.');
    } finally {
      setRunningWorkflow(false);
    }
  };

  const handleToggleAgent = async (agent: CustomAgent, updates: Partial<CustomAgent>) => {
    await fetch('/api/custom-agents', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...agent, ...updates }),
    });
    await onRefreshAgents();
  };

  const handleDuplicate = async (agent: CustomAgent) => {
    await fetch('/api/custom-agents', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...agent,
        id: undefined,
        name: `${agent.name} (Copy)`,
        createdAt: undefined,
      }),
    });
    await onRefreshAgents();
  };

  const handleDelete = async (id: string) => {
    await fetch(`/api/custom-agents/${id}`, { method: 'DELETE' });
    await onRefreshAgents();
  };

  const handleImportAgent = async () => {
    setError('');
    try {
      const parsed = JSON.parse(importJsonText) as Partial<CustomAgent>;
      const resp = await fetch('/api/custom-agents/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ agentJson: parsed, trustConfirmed: false }),
      });
      const data = (await resp.json()) as {
        agent?: CustomAgent;
        audit?: { warnings: string[]; elevatedPermissions: string[] };
        error?: string;
      };
      if (!resp.ok) throw new Error(data.error || 'Import failed.');
      setImportJsonText('');
      setShowImport(false);
      setStatusNote(
        data.audit?.warnings?.length
          ? `Imported "${data.agent?.name}" in Paused/Untrusted state. Review permissions before trusting.`
          : `Imported "${data.agent?.name}". Click Trust & Activate after inspection.`
      );
      await onRefreshAgents();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid JSON agent definition.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#C6A052]/15 pb-5">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#C6A052]">
            Multi-Agent Orchestration
          </p>
          <h1 className="mt-1 font-display text-2xl font-semibold text-[#F4F0E7]">
            IRNIX Agent Factory &amp; Multi-Agent Workflows
          </h1>
          <p className="mt-1 text-sm text-[#A6A39B]">
            Generate custom agents from natural language, audit imported definitions, and run multi-step workflows with instant cancellation.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowImport((v) => !v)}
          className="inline-flex items-center gap-2 rounded-lg border border-[#C6A052]/30 bg-[#101112] px-3.5 py-2 text-xs font-medium text-[#E4C783] transition-colors hover:border-[#C6A052]/60 hover:bg-[#171819]"
        >
          <Upload className="h-3.5 w-3.5" />
          <span>Import Agent JSON</span>
        </button>
      </div>

      {error && (
        <div className="rounded-lg border border-[#C95B5B]/35 bg-[#C95B5B]/10 px-4 py-2.5 text-xs text-[#E8A3A3]">
          {error}
        </div>
      )}
      {statusNote && (
        <div className="rounded-lg border border-[#C6A052]/30 bg-[#C6A052]/10 px-4 py-2.5 text-xs text-[#E4C783]">
          {statusNote}
        </div>
      )}

      {showImport && (
        <div className="space-y-3 rounded-xl border border-[#C6A052]/30 bg-[#101112] p-5">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#E4C783]">
            <ShieldAlert className="h-4 w-4 text-[#C6A052]" />
            <span>Imported agents remain paused and untrusted until you inspect their permissions.</span>
          </div>
          <textarea
            rows={4}
            value={importJsonText}
            onChange={(e) => setImportJsonText(e.target.value)}
            placeholder='{"name":"Security Auditor","role":"AppSec","instructions":"Audit endpoints","permissions":["workspace:read"]}'
            className="w-full rounded-lg border border-[#C6A052]/20 bg-[#080909] p-3 font-mono text-xs text-[#F4F0E7] placeholder:text-[#A6A39B]/50 focus:border-[#C6A052] focus:outline-none"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowImport(false)}
              className="rounded-lg border border-white/15 px-3 py-1.5 text-xs text-[#A6A39B] hover:text-[#F4F0E7]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleImportAgent}
              className="rounded-lg bg-[#C6A052] px-4 py-1.5 text-xs font-semibold text-[#080909] hover:bg-[#E4C783]"
            >
              Audit &amp; Import
            </button>
          </div>
        </div>
      )}

      {/* Natural Language Agent Creator + Multi-Agent Task Dispatcher */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <form
          onSubmit={handleGenerateAgent}
          className="space-y-3 rounded-xl border border-[#C6A052]/20 bg-[#101112] p-5"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-[#F4F0E7]">
            <Sparkles className="h-4 w-4 text-[#C6A052]" />
            <span>Create Custom Agent in Natural Language</span>
          </div>
          <textarea
            rows={3}
            value={nlPrompt}
            onChange={(e) => setNlPrompt(e.target.value)}
            placeholder="e.g., Create a Release QA Agent that reviews git diffs, checks TypeScript types, and summarizes release notes..."
            className="w-full rounded-lg border border-[#C6A052]/20 bg-[#080909] p-3 text-sm text-[#F4F0E7] placeholder:text-[#A6A39B]/50 focus:border-[#C6A052] focus:outline-none"
          />
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={creating}
              className="inline-flex items-center gap-2 rounded-lg bg-[#C6A052] px-4 py-2 text-xs font-semibold text-[#080909] hover:bg-[#E4C783] disabled:opacity-60"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{creating ? 'Designing Agent...' : 'Create Custom Agent'}</span>
            </button>
          </div>
        </form>

        <form
          onSubmit={handleRunOrchestrator}
          className="space-y-3 rounded-xl border border-[#C6A052]/20 bg-[#101112] p-5"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#F4F0E7]">
              <Bot className="h-4 w-4 text-[#C6A052]" />
              <span>Run Multi-Agent Workflow</span>
            </div>
            <select
              aria-label="Select workflow agent"
              value={selectedAgentId}
              onChange={(e) => setSelectedAgentId(e.target.value)}
              className="max-w-[190px] rounded border border-[#C6A052]/25 bg-[#080909] px-2.5 py-1 text-xs text-[#F4F0E7] focus:border-[#C6A052] focus:outline-none"
            >
              <option value="main">IRNIX Core Orchestrator</option>
              {customAgents
                .filter((a) => a.trusted && a.status === 'active')
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
            </select>
          </div>
          <textarea
            rows={3}
            value={orchestratePrompt}
            onChange={(e) => setOrchestratePrompt(e.target.value)}
            placeholder="e.g., Build me an e-commerce storefront architecture with Planning, Frontend, API, DB, and Security..."
            className="w-full rounded-lg border border-[#C6A052]/20 bg-[#080909] p-3 text-sm text-[#F4F0E7] placeholder:text-[#A6A39B]/50 focus:border-[#C6A052] focus:outline-none"
          />
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={runningWorkflow}
              className="inline-flex items-center gap-2 rounded-lg bg-[#C6A052] px-4 py-2 text-xs font-semibold text-[#080909] hover:bg-[#E4C783] disabled:opacity-60"
            >
              <Play className="h-3.5 w-3.5" />
              <span>{runningWorkflow ? 'Executing Steps...' : 'Execute Workflow'}</span>
            </button>
          </div>
        </form>
      </div>

      {/* Custom Agent Library */}
      <div>
        <h2 className="mb-3 font-display text-base font-semibold text-[#F4F0E7]">
          Agent Library ({customAgents.length})
        </h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {customAgents.map((agent) => (
            <div
              key={agent.id}
              className="flex flex-col justify-between rounded-xl border border-[#C6A052]/20 bg-[#101112] p-5"
            >
              <div>
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono text-[#C6A052]">
                    {agent.role} · {agent.source}
                  </span>
                  <span
                    className={`font-mono ${
                      !agent.trusted
                        ? 'text-[#E4C783]'
                        : agent.status === 'active'
                          ? 'text-[#34D399]'
                          : 'text-[#A6A39B]'
                    }`}
                  >
                    {!agent.trusted ? 'UNTRUSTED' : agent.status.toUpperCase()} · {agent.riskLevel}
                  </span>
                </div>
                <h3 className="mt-2 font-display text-lg font-semibold text-[#F4F0E7]">
                  {agent.name}
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-[#A6A39B]">
                  {agent.description}
                </p>
                <div className="mt-3 text-[11px] text-[#A6A39B]">
                  Steps: {agent.workflowSteps.join(' → ')}
                </div>
                <div className="mt-1 text-[11px] text-[#A6A39B]/80">
                  Permissions: {agent.permissions.join(', ') || 'none'}
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#C6A052]/15 pt-3 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  {!agent.trusted ? (
                    <button
                      type="button"
                      onClick={() => handleToggleAgent(agent, { trusted: true, status: 'active' })}
                      className="rounded bg-[#C6A052] px-2.5 py-1 font-semibold text-[#080909] hover:bg-[#E4C783]"
                    >
                      Trust &amp; Activate
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        handleToggleAgent(agent, {
                          status: agent.status === 'active' ? 'paused' : 'active',
                        })
                      }
                      className="inline-flex items-center gap-1 rounded border border-[#C6A052]/30 px-2.5 py-1 text-[#E4C783] hover:bg-[#C6A052]/10"
                    >
                      {agent.status === 'active' ? (
                        <>
                          <Pause className="h-3 w-3" />
                          <span>Pause</span>
                        </>
                      ) : (
                        <>
                          <Play className="h-3 w-3" />
                          <span>Resume</span>
                        </>
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleDuplicate(agent)}
                    className="inline-flex items-center gap-1 rounded border border-white/15 px-2 py-1 text-[#A6A39B] hover:border-[#C6A052]/40 hover:text-[#F4F0E7]"
                  >
                    <Copy className="h-3 w-3" />
                    <span>Duplicate</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const blob = new Blob([JSON.stringify(agent, null, 2)], { type: 'application/json' });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = `${agent.id}.agent.json`;
                      a.click();
                      URL.revokeObjectURL(url);
                    }}
                    className="inline-flex items-center gap-1 rounded border border-white/15 px-2 py-1 text-[#A6A39B] hover:border-[#C6A052]/40 hover:text-[#F4F0E7]"
                  >
                    <Download className="h-3 w-3" />
                    <span>Export</span>
                  </button>
                  {firebaseEmail && onSyncAgentToCloud && (
                    <button
                      type="button"
                      onClick={() => onSyncAgentToCloud(agent)}
                      className="rounded border border-[#C6A052]/30 px-2 py-1 text-[#E4C783] hover:bg-[#C6A052]/10"
                    >
                      Cloud Sync
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  aria-label={`Delete agent ${agent.name}`}
                  onClick={() => handleDelete(agent.id)}
                  className="rounded p-1 text-[#A6A39B] hover:text-[#E8A3A3]"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Execution History & Step Checkpoints */}
      {agentRuns.length > 0 && (
        <div className="space-y-3 rounded-xl border border-[#C6A052]/20 bg-[#101112] p-5">
          <h2 className="font-display text-base font-semibold text-[#F4F0E7]">
            Workflow Execution History
          </h2>
          <div className="space-y-4">
            {agentRuns.slice(0, 5).map((run) => (
              <div
                key={run.id}
                className="rounded-lg border border-[#C6A052]/15 bg-[#080909] p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <span className="font-semibold text-[#F4F0E7]">{run.agentName}</span>
                    <span className="mx-2 text-[#A6A39B]/60">·</span>
                    <span className="text-[#A6A39B]">{run.prompt}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono uppercase text-[#C6A052]">{run.status}</span>
                    {run.status === 'running' && (
                      <button
                        type="button"
                        onClick={async () => {
                          await fetch(`/api/agent-runs/${run.id}/cancel`, { method: 'POST' });
                          await onRefreshAgents();
                        }}
                        className="inline-flex items-center gap-1 rounded bg-[#C95B5B]/20 px-2 py-1 text-[#E8A3A3] hover:bg-[#C95B5B]/30"
                      >
                        <Square className="h-3 w-3" />
                        <span>Stop</span>
                      </button>
                    )}
                  </div>
                </div>
                <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                  {run.steps.map((st) => (
                    <div key={st.id} className="rounded border border-[#C6A052]/15 bg-[#101112] p-2.5 text-xs">
                      <div className="font-mono text-[#C6A052]">{st.role}</div>
                      <div className="mt-0.5 text-[#F4F0E7]">{st.title}</div>
                      <div className="mt-1 font-mono text-[11px] text-[#A6A39B]">{st.status}</div>
                    </div>
                  ))}
                </div>
                {run.resultSummary && (
                  <div className="mt-3 border-t border-[#C6A052]/15 pt-3">
                    <MarkdownRenderer content={run.resultSummary} />
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

/* ---------------- CODER & ISOLATED PROJECT BUILDER + STATIC BINARY ANALYZER ---------------- */
export const CoderBuilderView: React.FC = () => {
  const [projects, setProjects] = useState<WorkspaceProjectSummary[]>([]);
  const [activeProject, setActiveProject] = useState<{
    id: string;
    files: Array<{ path: string; content: string; size: number }>;
  } | null>(null);
  const [selectedFile, setSelectedFile] = useState<string>('');
  const [fileContent, setFileContent] = useState<string>('');
  const [projectName, setProjectName] = useState('');
  const [template, setTemplate] = useState<'react-web' | 'node-api' | 'windows-cli' | 'static-landing'>('node-api');
  const [specPrompt, setSpecPrompt] = useState('');
  const [generating, setGenerating] = useState(false);
  const [validationResult, setValidationResult] = useState<{
    ok: boolean;
    checks: Array<{ file: string; ok: boolean; output: string }>;
  } | null>(null);
  const [builderError, setBuilderError] = useState('');
  const [confirmChecks, setConfirmChecks] = useState(false);

  // Authorized Reverse Engineering / Static Binary Analyzer state
  const [reReport, setReReport] = useState<StaticBinaryAnalysis | null>(null);
  const [reError, setReError] = useState('');

  const loadProjects = async () => {
    const resp = await fetch('/api/builder/projects');
    if (resp.ok) {
      const data = (await resp.json()) as { projects: WorkspaceProjectSummary[] };
      setProjects(data.projects);
    }
  };

  useEffect(() => {
    loadProjects();
  }, []);

  const openProject = async (id: string) => {
    setBuilderError('');
    setValidationResult(null);
    const resp = await fetch(`/api/builder/projects/${id}`);
    const data = (await resp.json()) as {
      project?: { id: string; files: Array<{ path: string; content: string; size: number }> };
      error?: string;
    };
    if (!resp.ok || !data.project) {
      setBuilderError(data.error || 'Failed to open workspace.');
      return;
    }
    setActiveProject(data.project);
    const first = data.project.files[0];
    if (first) {
      setSelectedFile(first.path);
      setFileContent(first.content);
    }
  };

  const handleGenerateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!projectName.trim() || !specPrompt.trim()) {
      setBuilderError('Enter a project name and build specification.');
      return;
    }
    setBuilderError('');
    setGenerating(true);
    try {
      const resp = await fetch('/api/builder/projects/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: projectName.trim(), template, prompt: specPrompt.trim() }),
      });
      const data = (await resp.json()) as {
        project?: { id: string; files: Array<{ path: string; content: string; size: number }> };
        error?: string;
      };
      if (!resp.ok || !data.project) throw new Error(data.error || 'Generation failed.');
      setActiveProject(data.project);
      if (data.project.files[0]) {
        setSelectedFile(data.project.files[0].path);
        setFileContent(data.project.files[0].content);
      }
      setProjectName('');
      setSpecPrompt('');
      await loadProjects();
    } catch (err) {
      setBuilderError(err instanceof Error ? err.message : 'Generation error.');
    } finally {
      setGenerating(false);
    }
  };

  const handleSaveFile = async () => {
    if (!activeProject || !selectedFile) return;
    const resp = await fetch(`/api/builder/projects/${activeProject.id}/files`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: selectedFile, content: fileContent }),
    });
    const data = (await resp.json()) as {
      project?: { id: string; files: Array<{ path: string; content: string; size: number }> };
    };
    if (data.project) setActiveProject(data.project);
  };

  const handleValidate = async () => {
    if (!activeProject) return;
    if (!confirmChecks) {
      setBuilderError('Check confirmation box before executing workspace syntax and test checks.');
      return;
    }
    setBuilderError('');
    const resp = await fetch(`/api/builder/projects/${activeProject.id}/validate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userConfirmed: true }),
    });
    const data = await resp.json();
    if (!resp.ok) {
      setBuilderError(data.error || 'Validation failed.');
    } else {
      setValidationResult(data);
    }
  };

  const handleBinaryUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setReError('');
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = String(reader.result || '');
      const base64 = dataUrl.split(',')[1] || '';
      const resp = await fetch('/api/re/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fileName: file.name, dataBase64: base64 }),
      });
      const data = (await resp.json()) as { report?: StaticBinaryAnalysis; error?: string };
      if (!resp.ok) {
        setReError(data.error || 'Static analysis failed.');
      } else if (data.report) {
        setReReport(data.report);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-[#C6A052]/15 pb-5">
        <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#C6A052]">
          Engineering Workbench
        </p>
        <h1 className="mt-1 font-display text-2xl font-semibold text-[#F4F0E7]">
          IRNIX Coder, Project Builder &amp; Binary Inspector
        </h1>
        <p className="mt-1 text-sm text-[#A6A39B]">
          Scaffold multi-file apps in isolated workspaces (<code className="font-mono text-[#E4C783]">/workspaces</code>), edit code, run confirmed syntax/unit checks, and perform authorized static binary inspection.
        </p>
      </div>

      {/* Generate New Project */}
      <form
        onSubmit={handleGenerateProject}
        className="grid grid-cols-1 gap-4 rounded-xl border border-[#C6A052]/20 bg-[#101112] p-5 md:grid-cols-3"
      >
        <div>
          <label htmlFor="bld-name" className="block text-xs font-medium text-[#A6A39B]">
            Workspace Project Name
          </label>
          <input
            id="bld-name"
            type="text"
            value={projectName}
            onChange={(e) => setProjectName(e.target.value)}
            placeholder="e.g. inventory-api"
            className="mt-1 w-full rounded-lg border border-[#C6A052]/20 bg-[#080909] px-3 py-2 text-sm text-[#F4F0E7] placeholder:text-[#A6A39B]/50 focus:border-[#C6A052] focus:outline-none"
          />
        </div>
        <div>
          <label htmlFor="bld-tmpl" className="block text-xs font-medium text-[#A6A39B]">
            Target Architecture
          </label>
          <select
            id="bld-tmpl"
            value={template}
            onChange={(e) => setTemplate(e.target.value as typeof template)}
            className="mt-1 w-full rounded-lg border border-[#C6A052]/20 bg-[#080909] px-3 py-2 text-sm text-[#F4F0E7] focus:border-[#C6A052] focus:outline-none"
          >
            <option value="node-api">Node / TypeScript API</option>
            <option value="react-web">React Web Application</option>
            <option value="windows-cli">Windows CLI Tool</option>
            <option value="static-landing">Static Web Portal</option>
          </select>
        </div>
        <div className="flex items-end">
          <button
            type="submit"
            disabled={generating}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#C6A052] px-4 py-2.5 text-xs font-semibold text-[#080909] hover:bg-[#E4C783] disabled:opacity-60"
          >
            <FolderPlus className="h-4 w-4" />
            <span>{generating ? 'Scaffolding Workspace...' : 'Generate Project Workspace'}</span>
          </button>
        </div>
        <div className="md:col-span-3">
          <input
            type="text"
            value={specPrompt}
            onChange={(e) => setSpecPrompt(e.target.value)}
            placeholder="Describe endpoints, UI components, or CLI utilities to generate with unit tests..."
            className="w-full rounded-lg border border-[#C6A052]/20 bg-[#080909] px-3.5 py-2 text-sm text-[#F4F0E7] placeholder:text-[#A6A39B]/50 focus:border-[#C6A052] focus:outline-none"
          />
        </div>
        {builderError && <p className="text-xs text-[#E8A3A3] md:col-span-3">{builderError}</p>}
      </form>

      {/* Existing Workspaces & Multi-File Editor */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="space-y-3 rounded-xl border border-[#C6A052]/20 bg-[#101112] p-4 lg:col-span-4">
          <div className="font-display text-sm font-semibold text-[#F4F0E7]">
            Isolated Workspaces ({projects.length})
          </div>
          {projects.length === 0 ? (
            <p className="text-xs text-[#A6A39B]">No workspaces generated yet.</p>
          ) : (
            <div className="space-y-2">
              {projects.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => openProject(p.id)}
                  className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-xs ${
                    activeProject?.id === p.id
                      ? 'border-[#C6A052] bg-[#C6A052]/15 text-[#E4C783]'
                      : 'border-[#C6A052]/15 bg-[#080909] text-[#F4F0E7]/85 hover:border-[#C6A052]/40'
                  }`}
                >
                  <div>
                    <div className="font-semibold">{p.name}</div>
                    <div className="text-[11px] text-[#A6A39B]">
                      {p.template} · {p.fileCount} files
                    </div>
                  </div>
                  <Code2 className="h-4 w-4 text-[#C6A052]" />
                </button>
              ))}
            </div>
          )}

          {activeProject && (
            <div className="border-t border-[#C6A052]/15 pt-3">
              <div className="mb-2 text-xs font-medium text-[#A6A39B]">Files in {activeProject.id}</div>
              <div className="space-y-1">
                {activeProject.files.map((f) => (
                  <button
                    key={f.path}
                    type="button"
                    onClick={() => {
                      setSelectedFile(f.path);
                      setFileContent(f.content);
                    }}
                    className={`flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left font-mono text-xs ${
                      selectedFile === f.path
                        ? 'bg-[#C6A052]/20 text-[#E4C783]'
                        : 'text-[#A6A39B] hover:text-[#F4F0E7]'
                    }`}
                  >
                    <FileCode2 className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{f.path}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-col rounded-xl border border-[#C6A052]/20 bg-[#101112] p-4 lg:col-span-8">
          {activeProject ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#C6A052]/15 pb-3">
                <div className="font-mono text-xs text-[#E4C783]">
                  {activeProject.id}/{selectedFile}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleSaveFile}
                    className="rounded border border-[#C6A052]/35 px-3 py-1 text-xs font-medium text-[#E4C783] hover:bg-[#C6A052]/10"
                  >
                    Save File
                  </button>
                  <a
                    href={`/api/builder/projects/${activeProject.id}/export`}
                    download={`${activeProject.id}.zip`}
                    className="inline-flex items-center gap-1 rounded border border-white/15 px-3 py-1 text-xs text-[#F4F0E7] hover:border-[#C6A052]/40"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Export .zip</span>
                  </a>
                </div>
              </div>

              <textarea
                rows={12}
                value={fileContent}
                onChange={(e) => setFileContent(e.target.value)}
                className="mt-3 w-full rounded-lg border border-[#C6A052]/15 bg-[#080909] p-3 font-mono text-xs text-[#F4F0E7] focus:border-[#C6A052] focus:outline-none"
              />

              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[#C6A052]/15 pt-3">
                <label className="flex items-center gap-2 text-xs text-[#A6A39B]">
                  <input
                    type="checkbox"
                    checked={confirmChecks}
                    onChange={(e) => setConfirmChecks(e.target.checked)}
                    className="accent-[#C6A052]"
                  />
                  <span>Approve executing Node syntax &amp; unit test checks inside isolated workspace</span>
                </label>
                <button
                  type="button"
                  onClick={handleValidate}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#C6A052] px-4 py-1.5 text-xs font-semibold text-[#080909] hover:bg-[#E4C783]"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>Run Build &amp; Tests</span>
                </button>
              </div>

              {validationResult && (
                <div className="mt-3 space-y-2 rounded-lg border border-[#C6A052]/20 bg-[#080909] p-3 text-xs">
                  <div className="flex items-center gap-2 font-semibold">
                    {validationResult.ok ? (
                      <CheckCircle2 className="h-4 w-4 text-[#34D399]" />
                    ) : (
                      <AlertTriangle className="h-4 w-4 text-[#C95B5B]" />
                    )}
                    <span className={validationResult.ok ? 'text-[#34D399]' : 'text-[#E8A3A3]'}>
                      {validationResult.ok ? 'All Workspace Checks Passed' : 'Validation Reported Errors'}
                    </span>
                  </div>
                  {validationResult.checks.map((c) => (
                    <div key={c.file} className="font-mono text-[11px] text-[#F4F0E7]/85">
                      [{c.ok ? 'PASS' : 'FAIL'}] {c.file}: {c.output}
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : (
            <div className="flex h-64 items-center justify-center text-sm text-[#A6A39B]">
              Select or generate a workspace project to inspect and edit files.
            </div>
          )}
        </div>
      </div>

      {/* Authorized Reverse Engineering & Static Binary Analyzer */}
      <div className="rounded-xl border border-[#C6A052]/20 bg-[#101112] p-5">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#C6A052]/15 pb-4">
          <div className="flex items-center gap-3">
            <Binary className="h-5 w-5 text-[#C6A052]" />
            <div>
              <h2 className="font-display text-lg font-semibold text-[#F4F0E7]">
                Authorized Static Binary &amp; PE Analyzer
              </h2>
              <p className="text-xs text-[#A6A39B]">
                Inspect PE32/PE32+/ELF headers, sections, DLL references, entropy, SHA-256, and ASCII strings on software you own. Strictly blocks DRM/license bypass.
              </p>
            </div>
          </div>
          <label className="cursor-pointer rounded-lg border border-[#C6A052]/35 bg-[#C6A052]/15 px-4 py-2 text-xs font-semibold text-[#E4C783] hover:bg-[#C6A052]/25">
            <span>Inspect Executable / Source File</span>
            <input type="file" onChange={handleBinaryUpload} className="hidden" />
          </label>
        </div>

        {reError && <p className="mt-3 text-xs text-[#E8A3A3]">{reError}</p>}

        {reReport && (
          <div className="mt-4 space-y-4">
            <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-lg border border-[#C6A052]/15 bg-[#080909] p-3">
                <div className="text-[#A6A39B]">Format &amp; Arch</div>
                <div className="mt-1 font-mono font-semibold text-[#F4F0E7]">
                  {reReport.format} · {reReport.architecture}
                </div>
              </div>
              <div className="rounded-lg border border-[#C6A052]/15 bg-[#080909] p-3">
                <div className="text-[#A6A39B]">Entropy &amp; Size</div>
                <div className="mt-1 font-mono font-semibold text-[#E4C783] tabular-nums">
                  {reReport.entropy} bits · {reReport.sizeBytes} B
                </div>
              </div>
              <div className="rounded-lg border border-[#C6A052]/15 bg-[#080909] p-3">
                <div className="text-[#A6A39B]">Entry Point / Subsystem</div>
                <div className="mt-1 font-mono text-[#F4F0E7]">
                  {reReport.entryPointHex || 'N/A'} · {reReport.subsystem || 'N/A'}
                </div>
              </div>
              <div className="rounded-lg border border-[#C6A052]/15 bg-[#080909] p-3">
                <div className="text-[#A6A39B]">SHA-256</div>
                <div className="mt-1 truncate font-mono text-[#A6A39B]" title={reReport.sha256}>
                  {reReport.sha256}
                </div>
              </div>
            </div>

            {reReport.sections.length > 0 && (
              <div className="overflow-x-auto rounded-lg border border-[#C6A052]/15">
                <table className="w-full text-left font-mono text-xs tabular-nums">
                  <thead className="border-b border-[#C6A052]/15 bg-[#080909] text-[#A6A39B]">
                    <tr>
                      <th className="px-3 py-2">Section</th>
                      <th className="px-3 py-2">Virtual Size</th>
                      <th className="px-3 py-2">Raw Size</th>
                      <th className="px-3 py-2">Flags</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#C6A052]/10">
                    {reReport.sections.map((s, i) => (
                      <tr key={`${s.name}-${i}`}>
                        <td className="px-3 py-1.5 text-[#E4C783]">{s.name}</td>
                        <td className="px-3 py-1.5 text-[#F4F0E7]">{s.virtualSize}</td>
                        <td className="px-3 py-1.5 text-[#F4F0E7]">{s.rawSize}</td>
                        <td className="px-3 py-1.5 text-[#A6A39B]">{s.flags}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-lg border border-[#C6A052]/15 bg-[#080909] p-3 text-xs">
                <div className="mb-1.5 font-semibold text-[#F4F0E7]">Imported Libraries / DLL Refs</div>
                <div className="font-mono text-[#E4C783]">
                  {reReport.importedDlls.length > 0 ? reReport.importedDlls.join(', ') : 'None detected'}
                </div>
              </div>
              <div className="rounded-lg border border-[#C6A052]/15 bg-[#080909] p-3 text-xs">
                <div className="mb-1.5 font-semibold text-[#F4F0E7]">Analysis Notes</div>
                <ul className="space-y-1 text-[#A6A39B]">
                  {reReport.notes.map((n, i) => (
                    <li key={i}>• {n}</li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
