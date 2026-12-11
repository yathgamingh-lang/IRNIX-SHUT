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
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-zinc-900 dark:text-white">
            IRNIX Agent Factory &amp; Multi-Agent Workflows
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Generate custom agents from natural language, audit imported definitions, and run multi-step workflows with instant cancellation.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowImport((v) => !v)}
          className="inline-flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-[#0b120e] px-3.5 py-2 text-xs font-medium text-emerald-300 hover:border-emerald-400"
        >
          <Upload className="h-3.5 w-3.5" />
          <span>Import Agent JSON</span>
        </button>
      </div>

      {error && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs text-red-300">
          {error}
        </div>
      )}
      {statusNote && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-300">
          {statusNote}
        </div>
      )}

      {showImport && (
        <div className="space-y-3 rounded-xl border border-amber-500/30 bg-white p-5 dark:bg-[#0b120e]">
          <div className="flex items-center gap-2 text-xs font-semibold text-amber-400">
            <ShieldAlert className="h-4 w-4" />
            <span>Imported agents remain paused and untrusted until you inspect their permissions.</span>
          </div>
          <textarea
            rows={4}
            value={importJsonText}
            onChange={(e) => setImportJsonText(e.target.value)}
            placeholder='{"name":"Security Auditor","role":"AppSec","instructions":"Audit endpoints","permissions":["workspace:read"]}'
            className="w-full rounded-lg border border-emerald-500/20 bg-zinc-50 p-3 font-mono text-xs dark:bg-[#060908]"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowImport(false)}
              className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-400"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleImportAgent}
              className="rounded-lg bg-emerald-500 px-4 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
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
          className="space-y-3 rounded-xl border border-emerald-500/20 bg-white p-5 dark:bg-[#0b120e]"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-white">
            <Sparkles className="h-4 w-4 text-emerald-400" />
            <span>Create Custom Agent in Natural Language</span>
          </div>
          <textarea
            rows={3}
            value={nlPrompt}
            onChange={(e) => setNlPrompt(e.target.value)}
            placeholder="e.g., Create a Release QA Agent that reviews git diffs, checks TypeScript types, and summarizes release notes..."
            className="w-full rounded-lg border border-emerald-500/20 bg-zinc-50 p-3 text-sm focus:border-emerald-500 focus:outline-none dark:bg-[#060908]"
          />
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={creating}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-60"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{creating ? 'Designing Agent...' : 'Create Custom Agent'}</span>
            </button>
          </div>
        </form>

        <form
          onSubmit={handleRunOrchestrator}
          className="space-y-3 rounded-xl border border-emerald-500/20 bg-white p-5 dark:bg-[#0b120e]"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-white">
              <Bot className="h-4 w-4 text-emerald-400" />
              <span>Run Multi-Agent Workflow</span>
            </div>
            <select
              aria-label="Select workflow agent"
              value={selectedAgentId}
              onChange={(e) => setSelectedAgentId(e.target.value)}
              className="max-w-[180px] rounded border border-emerald-500/20 bg-zinc-50 px-2 py-1 text-xs dark:bg-[#060908]"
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
            className="w-full rounded-lg border border-emerald-500/20 bg-zinc-50 p-3 text-sm focus:border-emerald-500 focus:outline-none dark:bg-[#060908]"
          />
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={runningWorkflow}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-60"
            >
              <Play className="h-3.5 w-3.5" />
              <span>{runningWorkflow ? 'Executing Steps...' : 'Execute Workflow'}</span>
            </button>
          </div>
        </form>
      </div>

      {/* Custom Agent Library */}
      <div>
        <h2 className="mb-3 font-display text-base font-semibold text-zinc-900 dark:text-white">
          Agent Library ({customAgents.length})
        </h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {customAgents.map((agent) => (
            <div
              key={agent.id}
              className="flex flex-col justify-between rounded-xl border border-emerald-500/20 bg-white p-5 dark:bg-[#0b120e]"
            >
              <div>
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-emerald-400">
                    {agent.role} · {agent.source}
                  </span>
                  <span
                    className={`font-mono ${
                      !agent.trusted
                        ? 'text-amber-400'
                        : agent.status === 'active'
                        ? 'text-emerald-400'
                        : 'text-zinc-500'
                    }`}
                  >
                    {!agent.trusted ? 'UNTRUSTED' : agent.status.toUpperCase()} · {agent.riskLevel}
                  </span>
                </div>
                <h3 className="mt-2 font-display text-lg font-semibold text-zinc-900 dark:text-white">
                  {agent.name}
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                  {agent.description}
                </p>
                <div className="mt-3 text-[11px] text-zinc-500">
                  Steps: {agent.workflowSteps.join(' → ')}
                </div>
                <div className="mt-1 text-[11px] text-zinc-400">
                  Permissions: {agent.permissions.join(', ') || 'none'}
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-emerald-500/15 pt-3 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  {!agent.trusted ? (
                    <button
                      type="button"
                      onClick={() => handleToggleAgent(agent, { trusted: true, status: 'active' })}
                      className="rounded bg-amber-500 px-2.5 py-1 font-semibold text-zinc-950 hover:bg-amber-400"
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
                      className="inline-flex items-center gap-1 rounded border border-emerald-500/25 px-2.5 py-1 text-emerald-400 hover:bg-emerald-500/10"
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
                    className="inline-flex items-center gap-1 rounded border border-zinc-700 px-2 py-1 text-zinc-300 hover:border-emerald-500/40"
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
                    className="inline-flex items-center gap-1 rounded border border-zinc-700 px-2 py-1 text-zinc-300 hover:border-emerald-500/40"
                  >
                    <Download className="h-3 w-3" />
                    <span>Export</span>
                  </button>
                  {firebaseEmail && onSyncAgentToCloud && (
                    <button
                      type="button"
                      onClick={() => onSyncAgentToCloud(agent)}
                      className="rounded border border-emerald-500/25 px-2 py-1 text-emerald-300 hover:bg-emerald-500/10"
                    >
                      Cloud Sync
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  aria-label={`Delete agent ${agent.name}`}
                  onClick={() => handleDelete(agent.id)}
                  className="rounded p-1 text-zinc-500 hover:text-red-400"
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
        <div className="space-y-3 rounded-xl border border-emerald-500/20 bg-white p-5 dark:bg-[#0b120e]">
          <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-white">
            Workflow Execution History
          </h2>
          <div className="space-y-4">
            {agentRuns.slice(0, 5).map((run) => (
              <div
                key={run.id}
                className="rounded-lg border border-emerald-500/15 bg-zinc-50 p-4 dark:bg-[#060908]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <span className="font-semibold text-white">{run.agentName}</span>
                    <span className="mx-2 text-zinc-500">·</span>
                    <span className="text-zinc-400">{run.prompt}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono uppercase text-emerald-400">{run.status}</span>
                    {run.status === 'running' && (
                      <button
                        type="button"
                        onClick={async () => {
                          await fetch(`/api/agent-runs/${run.id}/cancel`, { method: 'POST' });
                          await onRefreshAgents();
                        }}
                        className="inline-flex items-center gap-1 rounded bg-red-500/20 px-2 py-1 text-red-400 hover:bg-red-500/30"
                      >
                        <Square className="h-3 w-3" />
                        <span>Stop</span>
                      </button>
                    )}
                  </div>
                </div>
                <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                  {run.steps.map((st) => (
                    <div key={st.id} className="rounded border border-emerald-500/10 bg-[#0b120e] p-2.5 text-xs">
                      <div className="font-medium text-emerald-400">{st.role}</div>
                      <div className="mt-0.5 text-white">{st.title}</div>
                      <div className="mt-1 font-mono text-[11px] text-zinc-400">{st.status}</div>
                    </div>
                  ))}
                </div>
                {run.resultSummary && (
                  <div className="mt-3 border-t border-emerald-500/10 pt-3">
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
      <div>
        <h1 className="font-display text-2xl font-bold text-zinc-900 dark:text-white">
          IRNIX Coder, Project Builder &amp; Binary Inspector
        </h1>
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          Scaffold multi-file apps in isolated workspaces (<code className="font-mono text-emerald-300">/workspaces</code>), edit code, run confirmed syntax/unit checks, and perform authorized static binary inspection.
        </p>
      </div>

      {/* Generate New Project */}
      <form
        onSubmit={handleGenerateProject}
        className="grid grid-cols-1 gap-4 rounded-xl border border-emerald-500/20 bg-white p-5 dark:bg-[#0b120e] md:grid-cols-3"
      >
        <div>
          <label htmlFor="bld-name" className="block text-xs font-medium text-zinc-400">
            Workspace Project Name
          </label>
          <input
            id="bld-name"
            type="text"
            value={projectName}
            onChange={(e) => setProjectName(e.target.value)}
            placeholder="e.g. inventory-api"
            className="mt-1 w-full rounded-lg border border-emerald-500/20 bg-zinc-50 px-3 py-2 text-sm dark:bg-[#060908]"
          />
        </div>
        <div>
          <label htmlFor="bld-tmpl" className="block text-xs font-medium text-zinc-400">
            Target Architecture
          </label>
          <select
            id="bld-tmpl"
            value={template}
            onChange={(e) => setTemplate(e.target.value as typeof template)}
            className="mt-1 w-full rounded-lg border border-emerald-500/20 bg-zinc-50 px-3 py-2 text-sm dark:bg-[#060908]"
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
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-500 px-4 py-2.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-60"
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
            className="w-full rounded-lg border border-emerald-500/20 bg-zinc-50 px-3.5 py-2 text-sm dark:bg-[#060908]"
          />
        </div>
        {builderError && <p className="text-xs text-red-400 md:col-span-3">{builderError}</p>}
      </form>

      {/* Existing Workspaces & Multi-File Editor */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="space-y-3 rounded-xl border border-emerald-500/20 bg-white p-4 dark:bg-[#0b120e] lg:col-span-4">
          <div className="font-display text-sm font-semibold text-zinc-900 dark:text-white">
            Isolated Workspaces ({projects.length})
          </div>
          {projects.length === 0 ? (
            <p className="text-xs text-zinc-500">No workspaces generated yet.</p>
          ) : (
            <div className="space-y-2">
              {projects.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => openProject(p.id)}
                  className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-xs ${
                    activeProject?.id === p.id
                      ? 'border-emerald-500 bg-emerald-500/15 text-emerald-300'
                      : 'border-emerald-500/15 bg-[#060908] text-zinc-300'
                  }`}
                >
                  <div>
                    <div className="font-semibold">{p.name}</div>
                    <div className="text-[11px] text-zinc-500">
                      {p.template} · {p.fileCount} files
                    </div>
                  </div>
                  <Code2 className="h-4 w-4 text-emerald-400" />
                </button>
              ))}
            </div>
          )}

          {activeProject && (
            <div className="border-t border-emerald-500/15 pt-3">
              <div className="mb-2 text-xs font-medium text-zinc-400">Files in {activeProject.id}</div>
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
                      selectedFile === f.path ? 'bg-emerald-500/20 text-emerald-300' : 'text-zinc-400 hover:text-white'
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

        <div className="flex flex-col rounded-xl border border-emerald-500/20 bg-white p-4 dark:bg-[#0b120e] lg:col-span-8">
          {activeProject ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-emerald-500/15 pb-3">
                <div className="font-mono text-xs text-emerald-400">
                  {activeProject.id}/{selectedFile}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleSaveFile}
                    className="rounded border border-emerald-500/30 px-3 py-1 text-xs font-medium text-emerald-300 hover:bg-emerald-500/10"
                  >
                    Save File
                  </button>
                  <a
                    href={`/api/builder/projects/${activeProject.id}/export`}
                    download={`${activeProject.id}.zip`}
                    className="inline-flex items-center gap-1 rounded border border-zinc-700 px-3 py-1 text-xs text-zinc-300 hover:border-emerald-500/40"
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
                className="mt-3 w-full rounded-lg border border-emerald-500/15 bg-[#060908] p-3 font-mono text-xs text-emerald-100 focus:border-emerald-500 focus:outline-none"
              />

              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-emerald-500/15 pt-3">
                <label className="flex items-center gap-2 text-xs text-zinc-400">
                  <input
                    type="checkbox"
                    checked={confirmChecks}
                    onChange={(e) => setConfirmChecks(e.target.checked)}
                    className="accent-emerald-500"
                  />
                  <span>Approve executing Node syntax &amp; unit test checks inside isolated workspace</span>
                </label>
                <button
                  type="button"
                  onClick={handleValidate}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>Run Build &amp; Tests</span>
                </button>
              </div>

              {validationResult && (
                <div className="mt-3 space-y-2 rounded-lg border border-emerald-500/20 bg-[#060908] p-3 text-xs">
                  <div className="flex items-center gap-2 font-semibold">
                    {validationResult.ok ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                    ) : (
                      <AlertTriangle className="h-4 w-4 text-red-400" />
                    )}
                    <span className={validationResult.ok ? 'text-emerald-400' : 'text-red-400'}>
                      {validationResult.ok ? 'All Workspace Checks Passed' : 'Validation Reported Errors'}
                    </span>
                  </div>
                  {validationResult.checks.map((c) => (
                    <div key={c.file} className="font-mono text-[11px] text-zinc-300">
                      [{c.ok ? 'PASS' : 'FAIL'}] {c.file}: {c.output}
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : (
            <div className="flex h-64 items-center justify-center text-sm text-zinc-500">
              Select or generate a workspace project to inspect and edit files.
            </div>
          )}
        </div>
      </div>

      {/* Authorized Reverse Engineering & Static Binary Analyzer */}
      <div className="rounded-xl border border-emerald-500/20 bg-white p-5 dark:bg-[#0b120e]">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-emerald-500/15 pb-4">
          <div className="flex items-center gap-3">
            <Binary className="h-5 w-5 text-emerald-400" />
            <div>
              <h2 className="font-display text-lg font-bold text-zinc-900 dark:text-white">
                Authorized Static Binary &amp; PE Analyzer
              </h2>
              <p className="text-xs text-zinc-500">
                Inspect PE32/PE32+/ELF headers, sections, DLL references, entropy, SHA-256, and ASCII strings on software you own. Strictly blocks DRM/license bypass.
              </p>
            </div>
          </div>
          <label className="cursor-pointer rounded-lg bg-emerald-500/15 px-4 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25">
            <span>Inspect Executable / Source File</span>
            <input type="file" onChange={handleBinaryUpload} className="hidden" />
          </label>
        </div>

        {reError && <p className="mt-3 text-xs text-red-400">{reError}</p>}

        {reReport && (
          <div className="mt-4 space-y-4">
            <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-lg border border-emerald-500/15 bg-[#060908] p-3">
                <div className="text-zinc-500">Format &amp; Arch</div>
                <div className="mt-1 font-mono font-semibold text-white">
                  {reReport.format} · {reReport.architecture}
                </div>
              </div>
              <div className="rounded-lg border border-emerald-500/15 bg-[#060908] p-3">
                <div className="text-zinc-500">Entropy &amp; Size</div>
                <div className="mt-1 font-mono font-semibold text-emerald-400">
                  {reReport.entropy} bits · {reReport.sizeBytes} B
                </div>
              </div>
              <div className="rounded-lg border border-emerald-500/15 bg-[#060908] p-3">
                <div className="text-zinc-500">Entry Point / Subsystem</div>
                <div className="mt-1 font-mono text-white">
                  {reReport.entryPointHex || 'N/A'} · {reReport.subsystem || 'N/A'}
                </div>
              </div>
              <div className="rounded-lg border border-emerald-500/15 bg-[#060908] p-3">
                <div className="text-zinc-500">SHA-256</div>
                <div className="mt-1 truncate font-mono text-zinc-300" title={reReport.sha256}>
                  {reReport.sha256}
                </div>
              </div>
            </div>

            {reReport.sections.length > 0 && (
              <div className="overflow-x-auto rounded-lg border border-emerald-500/15">
                <table className="w-full text-left font-mono text-xs">
                  <thead className="border-b border-emerald-500/15 bg-[#060908] text-zinc-400">
                    <tr>
                      <th className="px-3 py-2">Section</th>
                      <th className="px-3 py-2">Virtual Size</th>
                      <th className="px-3 py-2">Raw Size</th>
                      <th className="px-3 py-2">Flags</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-emerald-500/10">
                    {reReport.sections.map((s, i) => (
                      <tr key={`${s.name}-${i}`}>
                        <td className="px-3 py-1.5 text-emerald-400">{s.name}</td>
                        <td className="px-3 py-1.5">{s.virtualSize}</td>
                        <td className="px-3 py-1.5">{s.rawSize}</td>
                        <td className="px-3 py-1.5 text-zinc-400">{s.flags}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-lg border border-emerald-500/15 bg-[#060908] p-3 text-xs">
                <div className="mb-1.5 font-semibold text-white">Imported Libraries / DLL Refs</div>
                <div className="font-mono text-emerald-300">
                  {reReport.importedDlls.length > 0 ? reReport.importedDlls.join(', ') : 'None detected'}
                </div>
              </div>
              <div className="rounded-lg border border-emerald-500/15 bg-[#060908] p-3 text-xs">
                <div className="mb-1.5 font-semibold text-white">Analysis Notes</div>
                <ul className="space-y-1 text-zinc-400">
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
