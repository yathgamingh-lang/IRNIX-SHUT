import React, { useRef, useState } from 'react';
import {
  Camera,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Globe,
  Mic,
  MicOff,
  Monitor,
  Paperclip,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Smartphone,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  X,
  XCircle,
} from 'lucide-react';
import { getAgentById, IRNIX_AGENTS } from '../../core/intentRouter';
import type {
  AgentId,
  AppSettings,
  AttachmentItem,
  ChatMessage,
  Conversation,
  PlannedAction,
  WeatherReport,
} from '../../core/types';
import { MarkdownRenderer } from '../MarkdownRenderer';
import { NeuralCore, type NeuralCoreState } from '../NeuralCore';

interface OverviewStageProps {
  settings: AppSettings;
  conversations: Conversation[];
  activeConversationId: string;
  messages: ChatMessage[];
  activeAgent: AgentId;
  streamingText: string;
  isStreaming: boolean;
  coreState: NeuralCoreState;
  isListening: boolean;
  isSpeaking: boolean;
  webSearchEnabled: boolean;
  telemetry: Record<string, string | number> | null;
  onSelectConversation: (id: string) => void;
  onNewConversation: () => void;
  onDeleteConversation: (id: string) => void;
  onSelectAgent: (id: AgentId) => void;
  onToggleWebSearch: () => void;
  onOpenConnector: () => void;
  onSendMessage: (prompt: string, attachments?: AttachmentItem[]) => void;
  onRegenerate: () => void;
  onStopStreaming: () => void;
  onToggleListening: () => void;
  onStopSpeaking: () => void;
  onSpeakText: (text: string) => void;
  onResolveAction: (action: PlannedAction, approved: boolean) => void;
}

const CORE_STATE_OPTIONS: NeuralCoreState[] = [
  'idle',
  'listening',
  'thinking',
  'speaking',
  'executing',
  'success',
  'error',
];

export const OverviewStage: React.FC<OverviewStageProps> = ({
  settings,
  conversations,
  activeConversationId,
  messages,
  activeAgent,
  streamingText,
  isStreaming,
  coreState,
  isListening,
  isSpeaking,
  webSearchEnabled,
  telemetry,
  onSelectConversation,
  onNewConversation,
  onDeleteConversation,
  onSelectAgent,
  onToggleWebSearch,
  onOpenConnector,
  onSendMessage,
  onRegenerate,
  onStopStreaming,
  onToggleListening,
  onStopSpeaking,
  onSpeakText,
  onResolveAction,
}) => {
  const [input, setInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [attachments, setAttachments] = useState<AttachmentItem[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [activeWidget, setActiveWidget] = useState<'weather' | 'markets' | 'news' | 'system' | null>(null);
  const [weatherCity, setWeatherCity] = useState('London');
  const [weatherReport, setWeatherReport] = useState<WeatherReport | null>(null);
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [weatherError, setWeatherError] = useState('');
  const [manualCorePreview, setManualCorePreview] = useState<NeuralCoreState | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const effectiveCoreState: NeuralCoreState =
    coreState !== 'idle' ? coreState : manualCorePreview || 'idle';

  const loadQuickWeather = async (city = weatherCity) => {
    setWeatherLoading(true);
    setWeatherError('');
    try {
      const resp = await fetch(`/api/intel/weather?city=${encodeURIComponent(city)}`);
      const data = (await resp.json()) as { report?: WeatherReport; error?: string };
      if (!resp.ok || !data.report) throw new Error(data.error || 'Weather lookup failed.');
      setWeatherReport(data.report);
    } catch (err) {
      setWeatherError(err instanceof Error ? err.message : 'Unable to fetch live weather.');
    } finally {
      setWeatherLoading(false);
    }
  };

  const filteredConversations = conversations.filter(
    (c) => !searchQuery.trim() || c.title.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    for (const file of files) {
      if (file.type.startsWith('image/') || file.type === 'application/pdf') {
        const reader = new FileReader();
        reader.onload = () => {
          const result = String(reader.result || '');
          const base64 = result.split(',')[1] || '';
          setAttachments((prev) => [
            ...prev,
            {
              id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
              name: file.name,
              mimeType: file.type,
              size: file.size,
              dataBase64: base64,
            },
          ]);
        };
        reader.readAsDataURL(file);
      } else {
        const text = await file.text();
        setAttachments((prev) => [
          ...prev,
          {
            id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
            name: file.name,
            mimeType: file.type || 'text/plain',
            size: file.size,
            textContent: text,
          },
        ]);
      }
    }
    e.target.value = '';
  };

  const handleCaptureScreen = async () => {
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      const video = document.createElement('video');
      video.srcObject = stream;
      await video.play();
      const canvas = document.createElement('canvas');
      canvas.width = Math.min(1280, video.videoWidth || 1280);
      canvas.height = Math.min(720, video.videoHeight || 720);
      const ctx = canvas.getContext('2d');
      ctx?.drawImage(video, 0, 0, canvas.width, canvas.height);
      stream.getTracks().forEach((t) => t.stop());
      const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
      setAttachments((prev) => [
        ...prev,
        {
          id: `scr_${Date.now()}`,
          name: `screen-capture-${new Date().toLocaleTimeString()}.jpg`,
          mimeType: 'image/jpeg',
          size: dataUrl.length,
          dataBase64: dataUrl.split(',')[1],
        },
      ]);
    } catch {
      // User cancelled screen picker
    }
  };

  const handleExportChat = () => {
    const md = messages
      .map((m) => `### ${m.role === 'user' ? settings.userName : 'IRNIX CAPITAL'} (${m.agentId})\n\n${m.content}\n`)
      .join('\n---\n\n');
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `irnix-conversation-${activeConversationId}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() && attachments.length === 0) return;
    onSendMessage(input.trim() || 'Analyze the attached file(s).', attachments);
    setInput('');
    setAttachments([]);
  };

  const handleCopy = async (id: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const agentInfo = getAgentById(activeAgent);

  return (
    <div className="grid h-full grid-cols-1 gap-5 lg:grid-cols-12">
      {/* Left/Center Stage: Command Neural-Core & Telemetry */}
      <div className="flex flex-col justify-between rounded-xl border border-white/10 bg-[#0b0e12] p-5 lg:col-span-5">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="font-display text-2xl font-bold tracking-tight text-white">
                Hello, {settings.userName}
              </h1>
              <p className="mt-0.5 text-xs text-zinc-400">
                Agent: <span className="text-zinc-200">{agentInfo.name}</span> ·{' '}
                {settings.offlineMode ? 'Offline Local' : settings.model}
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenConnector}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#10141a] px-3 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:border-[#22ff88]/40 hover:text-[#22ff88]"
            >
              <Smartphone className="h-3.5 w-3.5 text-[#22ff88]" />
              <span>Device Connector</span>
            </button>
          </div>

          {/* Quick Widgets Strip */}
          <div className="mt-4 flex flex-wrap gap-2">
            {(
              [
                { id: 'weather', label: 'Weather' },
                { id: 'markets', label: 'Markets' },
                { id: 'news', label: 'News' },
                { id: 'system', label: 'System' },
              ] as const
            ).map((w) => (
              <button
                key={w.id}
                type="button"
                onClick={() => {
                  const next = activeWidget === w.id ? null : w.id;
                  setActiveWidget(next);
                  if (w.id === 'weather' && next === 'weather') {
                    loadQuickWeather(weatherCity);
                  } else if (w.id === 'markets' || w.id === 'news') {
                    onSendMessage(
                      w.id === 'markets'
                        ? 'Summarize major global tech and equity market movers today.'
                        : 'Give me the top 4 technology and AI news headlines today.'
                    );
                  }
                }}
                className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                  activeWidget === w.id
                    ? 'border-[#22ff88]/50 bg-[#22ff88]/10 text-[#22ff88]'
                    : 'border-white/10 bg-[#050607] text-zinc-300 hover:border-white/25'
                }`}
              >
                {w.label}
              </button>
            ))}
          </div>

          {activeWidget === 'weather' && (
            <div className="mt-3 space-y-2 rounded-lg border border-white/10 bg-[#050607] p-3 text-xs">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  aria-label="Quick weather city"
                  value={weatherCity}
                  onChange={(e) => setWeatherCity(e.target.value)}
                  className="flex-1 rounded border border-white/15 bg-[#0b0e12] px-2.5 py-1 text-xs text-white"
                />
                <button
                  type="button"
                  onClick={() => loadQuickWeather(weatherCity)}
                  disabled={weatherLoading}
                  className="rounded bg-[#22ff88] px-2.5 py-1 font-semibold text-[#050607] hover:brightness-110"
                >
                  {weatherLoading ? '...' : 'Update'}
                </button>
              </div>
              {weatherError && <div className="text-[#e11d48]">{weatherError}</div>}
              {weatherReport && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-zinc-300">
                  <span>
                    <strong className="text-white">{weatherReport.location}</strong> · {weatherReport.condition}
                  </span>
                  <span className="font-mono text-[#22ff88]">
                    {weatherReport.temperatureC}°C · {weatherReport.windKmh} km/h
                  </span>
                </div>
              )}
            </div>
          )}

          {activeWidget === 'system' && telemetry && (
            <div className="mt-3 grid grid-cols-2 gap-2 rounded-lg border border-white/10 bg-[#050607] p-3 text-xs">
              <div>
                <span className="text-zinc-500">CPU Cores:</span>{' '}
                <span className="font-mono text-white">{telemetry.cpuCores}</span>
              </div>
              <div>
                <span className="text-zinc-500">RAM Usage:</span>{' '}
                <span className="font-mono text-white">{telemetry.ramPercent}%</span>
              </div>
              <div>
                <span className="text-zinc-500">Load (1m):</span>{' '}
                <span className="font-mono text-white">{telemetry.loadAvg1m}</span>
              </div>
              <div>
                <span className="text-zinc-500">Uptime:</span>{' '}
                <span className="font-mono text-white">{telemetry.uptimeMinutes}m</span>
              </div>
            </div>
          )}
        </div>

        {/* Center Interactive Visual: High-DPI 60fps Neural-Core */}
        <div className="my-5 flex flex-col items-center justify-center">
          <div className="flex w-full flex-col items-center justify-center rounded-xl border border-white/10 bg-[#050607] py-4">
            <NeuralCore
              state={effectiveCoreState}
              size={250}
              reducedMotion={settings.reduceMotion}
              onInteract={onToggleListening}
            />
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-center gap-1">
            {CORE_STATE_OPTIONS.map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setManualCorePreview(st === 'idle' ? null : st)}
                className={`rounded border px-2 py-0.5 font-mono text-[10px] uppercase transition-colors ${
                  effectiveCoreState === st
                    ? st === 'error'
                      ? 'border-[#e11d48]/70 bg-[#e11d48]/20 text-rose-300'
                      : 'border-[#22ff88]/50 bg-[#22ff88]/15 text-[#22ff88]'
                    : 'border-white/10 bg-[#050607] text-zinc-500 hover:text-zinc-200'
                }`}
              >
                {st}
              </button>
            ))}
          </div>

          <div className="mt-4 text-center">
            <div className="font-display text-lg font-semibold text-white">
              {isListening
                ? 'Listening for voice command...'
                : isSpeaking
                ? 'Speaking...'
                : effectiveCoreState === 'executing'
                ? 'Executing planned steps...'
                : effectiveCoreState === 'success'
                ? 'Execution completed'
                : effectiveCoreState === 'error'
                ? 'Action blocked or fault detected'
                : isStreaming
                ? 'Analyzing request...'
                : "What's on your mind?"}
            </div>
            <p className="mt-1 text-xs text-zinc-500">
              {settings.wakeWordEnabled
                ? 'Say "Hey IRNIX" or click Start conversation'
                : 'Click the Neural-Core or type inside the command panel'}
            </p>
          </div>
        </div>

        {/* Voice Controls Bar */}
        <div className="flex flex-wrap items-center justify-center gap-3 border-t border-white/10 pt-4">
          <button
            type="button"
            onClick={onToggleListening}
            className={`inline-flex items-center gap-2 rounded-lg px-5 py-2.5 text-sm font-semibold transition-colors ${
              isListening
                ? 'bg-[#e11d48] text-white hover:bg-rose-500'
                : 'bg-[#22ff88] text-[#050607] hover:brightness-110'
            }`}
          >
            {isListening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            <span>{isListening ? 'Stop Listening' : 'Start conversation'}</span>
          </button>

          {isSpeaking && (
            <button
              type="button"
              onClick={onStopSpeaking}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#e11d48]/50 bg-[#e11d48]/15 px-4 py-2.5 text-xs font-semibold text-rose-200 hover:bg-[#e11d48]/25"
            >
              <VolumeX className="h-4 w-4" />
              <span>Interrupt Voice</span>
            </button>
          )}
        </div>
      </div>

      {/* Right Stage: Conversation Workspace */}
      <div className="flex h-[calc(100vh-8.5rem)] min-h-[560px] flex-col rounded-xl border border-white/10 bg-[#0b0e12] lg:col-span-7">
        {/* Conversation Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
          <div className="flex items-center gap-2">
            <select
              aria-label="Select conversation"
              value={activeConversationId}
              onChange={(e) => onSelectConversation(e.target.value)}
              className="max-w-[200px] truncate rounded-lg border border-white/10 bg-[#050607] px-2.5 py-1.5 text-xs font-medium text-zinc-100"
            >
              {filteredConversations.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={onNewConversation}
              aria-label="New conversation"
              className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-[#10141a] px-2.5 py-1.5 text-xs font-medium text-[#22ff88] hover:border-[#22ff88]/40"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>New</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative hidden sm:block">
              <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-zinc-500" />
              <input
                type="text"
                aria-label="Search conversations"
                placeholder="Search chats..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-36 rounded-lg border border-white/10 bg-[#050607] py-1 pr-2.5 pl-8 text-xs text-zinc-100 focus:border-[#22ff88]/50 focus:outline-none"
              />
            </div>
            <button
              type="button"
              onClick={handleExportChat}
              aria-label="Export conversation"
              className="rounded-lg border border-white/10 p-1.5 text-zinc-400 hover:text-[#22ff88]"
              title="Export Markdown"
            >
              <Download className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => onDeleteConversation(activeConversationId)}
              aria-label="Delete current conversation"
              className="rounded-lg border border-white/10 p-1.5 text-zinc-400 hover:text-[#e11d48]"
              title="Delete conversation"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Agent & Grounding Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#080a0d] px-4 py-2 text-xs">
          <div className="flex items-center gap-2">
            <label htmlFor="studio-agent-select" className="text-zinc-500">
              Agent:
            </label>
            <select
              id="studio-agent-select"
              value={activeAgent}
              onChange={(e) => onSelectAgent(e.target.value as AgentId)}
              className="rounded border border-white/10 bg-[#050607] px-2 py-1 text-xs text-zinc-200"
            >
              {IRNIX_AGENTS.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCaptureScreen}
              className="inline-flex items-center gap-1.5 rounded border border-white/10 px-2.5 py-1 text-zinc-300 hover:border-[#22ff88]/40 hover:text-[#22ff88]"
            >
              <Monitor className="h-3.5 w-3.5" />
              <span>Share Screen</span>
            </button>
            <button
              type="button"
              onClick={onToggleWebSearch}
              className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 transition-colors ${
                webSearchEnabled
                  ? 'border-[#22ff88]/50 bg-[#22ff88]/10 text-[#22ff88]'
                  : 'border-white/10 text-zinc-300 hover:border-white/25'
              }`}
            >
              <Globe className="h-3.5 w-3.5" />
              <span>Web Search</span>
            </button>
          </div>
        </div>

        {/* Messages Feed */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4" data-testid="chat-messages">
          {messages.length <= 1 && (
            <div className="flex flex-wrap gap-2 pb-2">
              {[
                'Hey IRNIX, open Chrome',
                'Create a folder called Projects',
                'Check my computer CPU and RAM',
                'IRNIX, shut down my computer',
              ].map((quick) => (
                <button
                  key={quick}
                  type="button"
                  onClick={() => onSendMessage(quick)}
                  className="rounded-lg border border-white/10 bg-[#050607] px-3 py-1.5 text-xs text-zinc-300 transition-colors hover:border-[#22ff88]/40 hover:text-[#22ff88]"
                >
                  {quick}
                </button>
              ))}
            </div>
          )}

          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-[90%] rounded-xl px-4 py-3 ${
                  msg.role === 'user'
                    ? 'border border-[#22ff88]/30 bg-[#22ff88]/10 text-white'
                    : 'border border-white/10 bg-[#050607] text-zinc-200'
                }`}
              >
                <div className="mb-1.5 flex items-center justify-between gap-4 text-[11px] text-zinc-500">
                  <span>
                    {msg.role === 'user'
                      ? settings.userName
                      : `IRNIX CAPITAL · ${getAgentById(msg.agentId).shortTitle}`}
                  </span>
                  <span>{new Date(msg.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                </div>

                {/* Structured 5-Phase Execution Pipeline Trace */}
                {msg.role === 'assistant' && msg.executionTrace && msg.executionTrace.length > 0 && (
                  <div className="mb-3 rounded-lg border border-white/10 bg-[#0b0e12] p-2.5">
                    <div className="mb-1.5 text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                      Execution Pipeline
                    </div>
                    <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-5">
                      {msg.executionTrace.map((stage) => (
                        <div
                          key={stage.phase}
                          className={`rounded border px-2 py-1 text-[10px] ${
                            stage.status === 'failed'
                              ? 'border-[#e11d48]/40 bg-[#e11d48]/10 text-rose-200'
                              : stage.status === 'completed'
                              ? 'border-[#22ff88]/25 bg-[#22ff88]/5 text-zinc-200'
                              : 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                          }`}
                          title={stage.detail}
                        >
                          <div className="flex items-center justify-between gap-1 font-mono font-semibold uppercase">
                            <span>{stage.phase}</span>
                            {stage.status === 'failed' ? (
                              <XCircle className="h-3 w-3 shrink-0 text-[#e11d48]" />
                            ) : (
                              <CheckCircle2
                                className={`h-3 w-3 shrink-0 ${
                                  stage.status === 'completed' ? 'text-[#22ff88]' : 'text-amber-300'
                                }`}
                              />
                            )}
                          </div>
                          <div className="mt-0.5 truncate text-[10px] text-zinc-400">{stage.detail}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {msg.attachments && msg.attachments.length > 0 && (
                  <div className="mb-2 flex flex-wrap gap-2">
                    {msg.attachments.map((att) => (
                      <div
                        key={att.id}
                        className="rounded border border-[#22ff88]/25 bg-[#0b0e12] px-2 py-1 text-xs text-[#22ff88]"
                      >
                        {att.name}
                      </div>
                    ))}
                  </div>
                )}

                <MarkdownRenderer content={msg.content} />

                {msg.sources && msg.sources.length > 0 && (
                  <div className="mt-3 border-t border-white/10 pt-2 text-xs">
                    <div className="mb-1 font-medium text-[#22ff88]">Sources</div>
                    <div className="flex flex-wrap gap-x-3 gap-y-1">
                      {msg.sources.map((s) => (
                        <a
                          key={s.url}
                          href={s.url}
                          target="_blank"
                          rel="noreferrer"
                          className="underline decoration-[#22ff88]/40 hover:text-[#22ff88]"
                        >
                          {s.title}
                        </a>
                      ))}
                    </div>
                  </div>
                )}

                {msg.actionPlan && msg.actionPlan.length > 0 && (
                  <div className="mt-3 space-y-2 border-t border-white/10 pt-2.5">
                    {msg.actionPlan.map((act) => (
                      <div
                        key={act.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/15 bg-[#0b0e12] p-2.5 text-xs"
                      >
                        <div className="flex items-center gap-2">
                          <ShieldAlert
                            className={`h-4 w-4 ${
                              act.risk === 'HIGH'
                                ? 'text-[#e11d48]'
                                : act.risk === 'MEDIUM'
                                ? 'text-amber-400'
                                : 'text-[#22ff88]'
                            }`}
                          />
                          <div>
                            <div className="font-medium text-white">{act.summary}</div>
                            <div className="text-[11px] text-zinc-500">
                              {act.risk} RISK · {act.desktopOnly ? 'Requires Windows Desktop / Host' : 'Web & Desktop'}
                            </div>
                          </div>
                        </div>
                        {act.requiresConfirmation && act.status === 'pending' && (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => onResolveAction(act, true)}
                              className="rounded bg-[#22ff88] px-2.5 py-1 font-semibold text-[#050607] hover:brightness-110"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={() => onResolveAction(act, false)}
                              className="rounded border border-[#e11d48]/40 bg-[#e11d48]/10 px-2.5 py-1 text-rose-200 hover:bg-[#e11d48]/20"
                            >
                              Deny
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {msg.role === 'assistant' && (
                  <div className="mt-2 flex items-center gap-3 pt-1 text-xs text-zinc-500">
                    <button
                      type="button"
                      onClick={() => handleCopy(msg.id, msg.content)}
                      className="inline-flex items-center gap-1 hover:text-[#22ff88]"
                    >
                      {copiedId === msg.id ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{copiedId === msg.id ? 'Copied' : 'Copy'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onSpeakText(msg.content)}
                      className="inline-flex items-center gap-1 hover:text-[#22ff88]"
                    >
                      <Volume2 className="h-3.5 w-3.5" />
                      <span>Read aloud</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}

          {isStreaming && (
            <div className="flex items-start">
              <div className="max-w-[90%] rounded-xl border border-[#22ff88]/25 bg-[#050607] px-4 py-3 text-zinc-200">
                <div className="mb-1 font-mono text-[11px] text-[#22ff88]">IRNIX · Streaming</div>
                <MarkdownRenderer content={streamingText || 'Thinking...'} />
              </div>
            </div>
          )}
        </div>

        {/* Attachments Strip */}
        {attachments.length > 0 && (
          <div className="flex flex-wrap gap-2 border-t border-white/10 px-4 py-2">
            {attachments.map((att) => (
              <div
                key={att.id}
                className="inline-flex items-center gap-2 rounded-lg border border-[#22ff88]/25 bg-[#22ff88]/10 px-2.5 py-1 text-xs text-[#22ff88]"
              >
                <span className="max-w-[180px] truncate">{att.name}</span>
                <button
                  type="button"
                  aria-label={`Remove ${att.name}`}
                  onClick={() => setAttachments((prev) => prev.filter((a) => a.id !== att.id))}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Chat Composer */}
        <form onSubmit={handleSubmit} className="border-t border-white/10 p-3">
          <div className="flex items-center gap-2 rounded-xl border border-white/15 bg-[#050607] px-3 py-2 focus-within:border-[#22ff88]/40">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="image/*,.pdf,.txt,.md,.csv,.json,.ts,.tsx,.py,.ps1"
              onChange={handleFilePick}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              aria-label="Attach file or image"
              className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/5 hover:text-[#22ff88]"
            >
              <Paperclip className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handleCaptureScreen}
              aria-label="Capture visible screen"
              className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/5 hover:text-[#22ff88]"
            >
              <Camera className="h-4 w-4" />
            </button>
            <input
              type="text"
              aria-label="Message IRNIX"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Message IRNIX CAPITAL or issue a command..."
              className="flex-1 bg-transparent text-sm text-white placeholder:text-zinc-500 focus:outline-none"
            />
            {isStreaming ? (
              <button
                type="button"
                onClick={onStopStreaming}
                aria-label="Stop generation"
                className="inline-flex items-center gap-1 rounded-lg bg-[#e11d48]/20 px-3 py-1.5 text-xs font-semibold text-rose-200 hover:bg-[#e11d48]/30"
              >
                <Square className="h-3.5 w-3.5" />
                <span>Stop</span>
              </button>
            ) : (
              <>
                {messages.some((m) => m.role === 'assistant') && (
                  <button
                    type="button"
                    onClick={onRegenerate}
                    aria-label="Regenerate last response"
                    className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/5 hover:text-[#22ff88]"
                  >
                    <RefreshCw className="h-4 w-4" />
                  </button>
                )}
                <button
                  type="submit"
                  aria-label="Send message"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#22ff88] px-3.5 py-1.5 text-xs font-semibold text-[#050607] hover:brightness-110"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>Send</span>
                </button>
              </>
            )}
          </div>
        </form>
      </div>
    </div>
  );
};
