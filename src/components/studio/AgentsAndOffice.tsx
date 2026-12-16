import React, { useState } from 'react';
import {
  ArrowRight,
  Check,
  Code2,
  Copy,
  FileText,
  Globe,
  Languages,
  Mail,
  Presentation,
  Send,
  Table2,
} from 'lucide-react';
import { IRNIX_AGENTS } from '../../core/intentRouter';
import type { AgentId } from '../../core/types';
import { MarkdownRenderer } from '../MarkdownRenderer';

interface AgentsWorkspaceProps {
  onOpenAgentInChat: (agentId: AgentId, starterPrompt?: string) => void;
}

export const AgentsWorkspace: React.FC<AgentsWorkspaceProps> = ({ onOpenAgentInChat }) => {
  const [subView, setSubView] = useState<'directory' | 'code' | 'web'>('directory');
  const [codeMode, setCodeMode] = useState<'Plan' | 'Build' | 'Review'>('Build');
  const [codePrompt, setCodePrompt] = useState('');
  const [webPrompt, setWebPrompt] = useState('');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[rgba(198,160,82,0.18)] pb-5">
        <div>
          <h1 className="font-editorial text-3xl font-semibold text-[#F4F0E7]">
            Specialist AI Agents
          </h1>
          <p className="mt-1 text-sm text-[#A6A39B]">
            Select any specialist agent workspace, launch IRNIX Code, or run Phantom Web research.
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-lg border border-[rgba(198,160,82,0.22)] bg-[#101112] p-1">
          {(
            [
              { id: 'directory', label: 'All 11 Agents' },
              { id: 'code', label: 'IRNIX Code' },
              { id: 'web', label: 'Phantom Web' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubView(tab.id)}
              className={`irnix-transition rounded-md px-3 py-1.5 text-xs font-medium ${
                subView === tab.id
                  ? 'bg-[#C6A052] text-[#080909]'
                  : 'text-[#A6A39B] hover:text-[#F4F0E7]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {subView === 'directory' && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {IRNIX_AGENTS.map((agent) => (
            <div
              key={agent.id}
              className="flex flex-col justify-between rounded-xl border border-[rgba(198,160,82,0.20)] bg-[#101112] p-5"
            >
              <div>
                <div className="flex items-center justify-between text-xs text-[#A6A39B]">
                  <span className="font-mono font-semibold text-[#C6A052]">{agent.shortTitle}</span>
                  <span>{agent.defaultRisk} Risk</span>
                </div>
                <h2 className="mt-2 font-display text-lg font-semibold text-[#F4F0E7]">
                  {agent.name}
                </h2>
                <p className="mt-2 text-xs leading-relaxed text-[#A6A39B]">
                  {agent.description}
                </p>
              </div>
              <div className="mt-4 flex items-center justify-between border-t border-[rgba(198,160,82,0.14)] pt-3">
                <span className="truncate text-[11px] text-[#A6A39B]">
                  {agent.capabilities.slice(0, 2).join(' · ')}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    if (agent.id === 'coding') setSubView('code');
                    else if (agent.id === 'web') setSubView('web');
                    else onOpenAgentInChat(agent.id);
                  }}
                  className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-[#E4C783] hover:text-[#F4F0E7]"
                >
                  <span>Open workspace</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {subView === 'code' && (
        <div className="rounded-xl border border-[rgba(198,160,82,0.20)] bg-[#101112] p-6">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[rgba(198,160,82,0.14)] pb-4">
            <div className="flex items-center gap-3">
              <Code2 className="h-5 w-5 text-[#C6A052]" />
              <div>
                <h2 className="font-display text-xl font-semibold text-[#F4F0E7]">
                  IRNIX Code — What are we building?
                </h2>
                <p className="text-xs text-[#A6A39B]">
                  Choose Plan, Build, or Review mode and send your engineering task directly to the Coding Agent.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1 rounded-lg border border-[rgba(198,160,82,0.22)] bg-[#080909] p-1">
              {(['Plan', 'Build', 'Review'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setCodeMode(m)}
                  className={`rounded px-3 py-1 text-xs font-medium ${
                    codeMode === m ? 'bg-[#C6A052] text-[#080909]' : 'text-[#A6A39B] hover:text-[#F4F0E7]'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-5 space-y-4">
            <textarea
              rows={4}
              value={codePrompt}
              onChange={(e) => setCodePrompt(e.target.value)}
              placeholder="Describe a feature, paste an error trace, or ask for a TypeScript/Python module..."
              className="w-full rounded-xl border border-[rgba(198,160,82,0.22)] bg-[#171819] p-4 text-sm text-[#F4F0E7] placeholder:text-[#A6A39B]/45 focus:border-[#C6A052] focus:outline-none"
            />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-2">
                {[
                  'Scaffold a REST API with Express & Zod validation',
                  'Write a PowerShell script to archive old Downloads',
                  'Review this React hook for race conditions',
                ].map((ex) => (
                  <button
                    key={ex}
                    type="button"
                    onClick={() => setCodePrompt(ex)}
                    className="rounded-lg border border-[rgba(198,160,82,0.18)] bg-[#080909] px-3 py-1 text-xs text-[#A6A39B] hover:border-[#C6A052] hover:text-[#E4C783]"
                  >
                    {ex}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!codePrompt.trim()) return;
                  onOpenAgentInChat('coding', `[${codeMode} Mode] ${codePrompt.trim()}`);
                }}
                className="irnix-transition inline-flex items-center gap-2 rounded-lg bg-[#C6A052] px-5 py-2 text-xs font-semibold text-[#080909] hover:bg-[#E4C783]"
              >
                <Send className="h-3.5 w-3.5" />
                <span>Run in Coding Agent</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {subView === 'web' && (
        <div className="rounded-xl border border-[rgba(198,160,82,0.20)] bg-[#101112] p-6">
          <div className="flex items-center gap-3 border-b border-[rgba(198,160,82,0.14)] pb-4">
            <Globe className="h-5 w-5 text-[#C6A052]" />
            <div>
              <h2 className="font-display text-xl font-semibold text-[#F4F0E7]">
                Phantom Web — Grounded Web Intelligence
              </h2>
              <p className="text-xs text-[#A6A39B]">
                Search live web sources, compare products or documentation, and generate cited research reports.
              </p>
            </div>
          </div>

          <div className="mt-5 space-y-4">
            <input
              type="text"
              value={webPrompt}
              onChange={(e) => setWebPrompt(e.target.value)}
              placeholder="Search, compare topics, or paste a question for live Search-grounded research..."
              className="w-full rounded-xl border border-[rgba(198,160,82,0.22)] bg-[#171819] px-4 py-3 text-sm text-[#F4F0E7] placeholder:text-[#A6A39B]/45 focus:border-[#C6A052] focus:outline-none"
            />
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  if (!webPrompt.trim()) return;
                  onOpenAgentInChat('web', webPrompt.trim());
                }}
                className="irnix-transition inline-flex items-center gap-2 rounded-lg bg-[#C6A052] px-5 py-2 text-xs font-semibold text-[#080909] hover:bg-[#E4C783]"
              >
                <Send className="h-3.5 w-3.5" />
                <span>Start Web Research</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export const OfficeSuiteView: React.FC = () => {
  const [taskType, setTaskType] = useState<
    'email' | 'document' | 'spreadsheet' | 'presentation' | 'summarize' | 'translate'
  >('email');
  const [input, setInput] = useState('');
  const [tone, setTone] = useState('Executive');
  const [targetLanguage, setTargetLanguage] = useState('Spanish');
  const [output, setOutput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim()) {
      setError('Enter your prompt, text, or CSV data first.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      const resp = await fetch('/api/ai/office', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ taskType, input, tone, targetLanguage }),
      });
      const data = (await resp.json()) as { output?: string; error?: string };
      if (!resp.ok) throw new Error(data.error || 'Office request failed.');
      setOutput(data.output || '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setLoading(false);
    }
  };

  const tabs = [
    { id: 'email', label: 'Email Drafter', icon: Mail },
    { id: 'document', label: 'Document Writer', icon: FileText },
    { id: 'spreadsheet', label: 'Spreadsheet Analyzer', icon: Table2 },
    { id: 'presentation', label: 'Presentation Slides', icon: Presentation },
    { id: 'summarize', label: 'Summarizer', icon: FileText },
    { id: 'translate', label: 'Translator', icon: Languages },
  ] as const;

  return (
    <div className="space-y-6">
      <div className="border-b border-[rgba(198,160,82,0.18)] pb-5">
        <h1 className="font-editorial text-3xl font-semibold text-[#F4F0E7]">
          IRNIX Office Productivity Mode
        </h1>
        <p className="mt-1 text-sm text-[#A6A39B]">
          Draft emails, structure documents, analyze spreadsheet data, build slide decks, and translate content.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {tabs.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTaskType(t.id)}
              className={`irnix-transition inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-medium ${
                taskType === t.id
                  ? 'border-[#C6A052] bg-[#C6A052] text-[#080909]'
                  : 'border-[rgba(198,160,82,0.20)] bg-[#101112] text-[#A6A39B] hover:border-[#C6A052] hover:text-[#F4F0E7]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <form
          onSubmit={handleGenerate}
          className="space-y-4 rounded-xl border border-[rgba(198,160,82,0.20)] bg-[#101112] p-5"
        >
          {taskType === 'email' && (
            <div>
              <label htmlFor="office-tone" className="block text-xs font-medium text-[#A6A39B]">
                Tone
              </label>
              <select
                id="office-tone"
                value={tone}
                onChange={(e) => setTone(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[rgba(198,160,82,0.22)] bg-[#171819] px-3 py-2 text-sm text-[#F4F0E7]"
              >
                <option>Executive</option>
                <option>Concise &amp; Direct</option>
                <option>Friendly Follow-up</option>
                <option>Technical Proposal</option>
              </select>
            </div>
          )}

          {taskType === 'translate' && (
            <div>
              <label htmlFor="office-lang" className="block text-xs font-medium text-[#A6A39B]">
                Target Language
              </label>
              <input
                id="office-lang"
                type="text"
                value={targetLanguage}
                onChange={(e) => setTargetLanguage(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[rgba(198,160,82,0.22)] bg-[#171819] px-3 py-2 text-sm text-[#F4F0E7]"
              />
            </div>
          )}

          <div>
            <label htmlFor="office-input" className="block text-xs font-medium text-[#A6A39B]">
              {taskType === 'spreadsheet'
                ? 'Paste CSV rows or describe your spreadsheet problem'
                : 'Task brief or source text'}
            </label>
            <textarea
              id="office-input"
              rows={9}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Enter instructions, meeting notes, CSV data, or text to process..."
              className="mt-1.5 w-full rounded-xl border border-[rgba(198,160,82,0.22)] bg-[#171819] p-3.5 text-sm text-[#F4F0E7] placeholder:text-[#A6A39B]/45 focus:border-[#C6A052] focus:outline-none"
            />
          </div>

          {error && <p className="text-xs text-[#E8A3A3]">{error}</p>}

          <button
            type="submit"
            disabled={loading}
            className="irnix-transition w-full rounded-lg bg-[#C6A052] px-5 py-2.5 text-sm font-semibold text-[#080909] hover:bg-[#E4C783] disabled:opacity-60"
          >
            {loading ? 'Generating...' : 'Generate Office Output'}
          </button>
        </form>

        <div className="flex flex-col rounded-xl border border-[rgba(198,160,82,0.20)] bg-[#101112] p-5">
          <div className="flex items-center justify-between border-b border-[rgba(198,160,82,0.14)] pb-3">
            <span className="font-display text-sm font-semibold text-[#F4F0E7]">
              Output Preview
            </span>
            {output && (
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(output);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#E4C783]"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
            )}
          </div>
          <div className="mt-4 flex-1 overflow-y-auto">
            {output ? (
              <MarkdownRenderer content={output} />
            ) : (
              <p className="text-sm text-[#A6A39B]">
                Your formatted Office output will appear here ready to copy or export.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
