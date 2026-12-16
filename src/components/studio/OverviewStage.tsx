import React, { useRef, useState } from 'react';
import {
  Camera,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Globe,
  MapPin,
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
import { apiFetch } from '../../core/apiClient';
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
      const resp = await apiFetch(`/api/intel/weather?city=${encodeURIComponent(city)}`);
      const data = (await resp.json()) as { report?: WeatherReport; error?: string };
      if (!resp.ok || !data.report) throw new Error(data.error || 'Weather lookup failed.');
      setWeatherReport(data.report);
    } catch (err) {
      setWeatherError(err instanceof Error ? err.message : 'Unable to fetch live weather.');
    } finally {
      setWeatherLoading(false);
    }
  };

  const loadQuickGpsWeather = () => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      void loadQuickWeather(weatherCity || 'London');
      return;
    }
    setWeatherLoading(true);
    setWeatherError('');
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const resp = await apiFetch(
            `/api/intel/weather?lat=${encodeURIComponent(String(pos.coords.latitude))}&lon=${encodeURIComponent(String(pos.coords.longitude))}`
          );
          const data = (await resp.json()) as { report?: WeatherReport; error?: string };
          if (!resp.ok || !data.report) throw new Error(data.error || 'GPS weather lookup failed.');
          setWeatherReport(data.report);
          setWeatherCity(data.report.location);
        } catch (err) {
          setWeatherError(err instanceof Error ? err.message : 'Unable to fetch GPS weather.');
        } finally {
          setWeatherLoading(false);
        }
      },
      () => {
        setWeatherError('Location unavailable or denied; falling back to city lookup.');
        void loadQuickWeather(weatherCity || 'London');
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 300_000 }
    );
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
      <div className="flex flex-col justify-between rounded-xl border border-[rgba(198,160,82,0.20)] bg-[#101112] p-5 lg:col-span-5">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="font-editorial text-2xl font-semibold tracking-tight text-[#F4F0E7]">
                Hello, {settings.userName}
              </h1>
              <p className="mt-0.5 text-xs text-[#A6A39B]">
                Agent: <span className="text-[#F4F0E7]">{agentInfo.name}</span> ·{' '}
                {settings.offlineMode ? 'Offline Local' : settings.model}
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenConnector}
              className="irnix-transition inline-flex items-center gap-1.5 rounded-lg border border-[rgba(198,160,82,0.24)] bg-[#171819] px-3 py-1.5 text-xs font-medium text-[#F4F0E7] hover:border-[#C6A052] hover:text-[#E4C783]"
            >
              <Smartphone className="h-3.5 w-3.5 text-[#C6A052]" />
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
                className={`irnix-transition rounded-lg border px-3 py-1.5 text-xs font-medium ${
                  activeWidget === w.id
                    ? 'border-[#C6A052] bg-[#C6A052]/15 text-[#E4C783]'
                    : 'border-[rgba(198,160,82,0.16)] bg-[#080909] text-[#A6A39B] hover:border-[#C6A052]/40 hover:text-[#F4F0E7]'
                }`}
              >
                {w.label}
              </button>
            ))}
          </div>

          {activeWidget === 'weather' && (
            <div className="mt-3 space-y-2 rounded-lg border border-[rgba(198,160,82,0.18)] bg-[#080909] p-3 text-xs">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  aria-label="Quick weather city"
                  value={weatherCity}
                  onChange={(e) => setWeatherCity(e.target.value)}
                  className="flex-1 rounded border border-[rgba(198,160,82,0.22)] bg-[#171819] px-2.5 py-1 text-xs text-[#F4F0E7]"
                />
                <button
                  type="button"
                  onClick={loadQuickGpsWeather}
                  disabled={weatherLoading}
                  title="Use current GPS location"
                  className="inline-flex items-center gap-1 rounded border border-[rgba(198,160,82,0.22)] bg-[#171819] px-2 py-1 text-xs text-[#F4F0E7] hover:border-[#C6A052] hover:text-[#E4C783]"
                >
                  <MapPin className="h-3 w-3 text-[#C6A052]" />
                  <span>GPS</span>
                </button>
                <button
                  type="button"
                  onClick={() => loadQuickWeather(weatherCity)}
                  disabled={weatherLoading}
                  className="rounded bg-[#C6A052] px-2.5 py-1 font-semibold text-[#080909] hover:bg-[#E4C783]"
                >
                  {weatherLoading ? '...' : 'Update'}
                </button>
              </div>
              {weatherError && <div className="text-[#E8A3A3]">{weatherError}</div>}
              {weatherReport && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-[#A6A39B]">
                  <span>
                    <strong className="text-[#F4F0E7]">{weatherReport.location}</strong> · {weatherReport.condition}
                  </span>
                  <span className="font-mono text-[#E4C783]">
                    {weatherReport.temperatureC}°C · {weatherReport.windKmh} km/h
                  </span>
                </div>
              )}
            </div>
          )}

          {activeWidget === 'system' && telemetry && (
            <div className="mt-3 grid grid-cols-2 gap-2 rounded-lg border border-[rgba(198,160,82,0.18)] bg-[#080909] p-3 text-xs">
              <div>
                <span className="text-[#A6A39B]">CPU Cores:</span>{' '}
                <span className="font-mono text-[#F4F0E7]">{telemetry.cpuCores}</span>
              </div>
              <div>
                <span className="text-[#A6A39B]">RAM Usage:</span>{' '}
                <span className="font-mono text-[#F4F0E7]">{telemetry.ramPercent}%</span>
              </div>
              <div>
                <span className="text-[#A6A39B]">Load (1m):</span>{' '}
                <span className="font-mono text-[#F4F0E7]">{telemetry.loadAvg1m}</span>
              </div>
              <div>
                <span className="text-[#A6A39B]">Uptime:</span>{' '}
                <span className="font-mono text-[#F4F0E7]">{telemetry.uptimeMinutes}m</span>
              </div>
            </div>
          )}
        </div>

        {/* Center Interactive Visual: High-DPI 60fps Neural-Core */}
        <div className="my-5 flex flex-col items-center justify-center">
          <div className="flex w-full flex-col items-center justify-center rounded-xl border border-[rgba(198,160,82,0.18)] bg-[#080909] py-4">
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
                className={`irnix-transition rounded border px-2 py-0.5 font-mono text-[10px] uppercase ${
                  effectiveCoreState === st
                    ? st === 'error'
                      ? 'border-[#C95B5B]/70 bg-[#C95B5B]/20 text-[#E8A3A3]'
                      : st === 'success'
                        ? 'border-[#34D399]/60 bg-[#34D399]/15 text-[#34D399]'
                        : 'border-[#C6A052] bg-[#C6A052]/15 text-[#E4C783]'
                    : 'border-[rgba(198,160,82,0.16)] bg-[#080909] text-[#A6A39B] hover:text-[#F4F0E7]'
                }`}
              >
                {st}
              </button>
            ))}
          </div>

          <div className="mt-4 text-center">
            <div className="font-display text-lg font-semibold text-[#F4F0E7]">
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
            <p className="mt-1 text-xs text-[#A6A39B]">
              {settings.wakeWordEnabled
                ? 'Say "Hey IRNIX" or click Start conversation'
                : 'Click the Neural-Core or type inside the command panel'}
            </p>
          </div>
        </div>

        {/* Voice Controls Bar */}
        <div className="flex flex-wrap items-center justify-center gap-3 border-t border-[rgba(198,160,82,0.16)] pt-4">
          <button
            type="button"
            onClick={onToggleListening}
            className={`irnix-transition inline-flex items-center gap-2 rounded-lg px-5 py-2.5 text-sm font-semibold ${
              isListening
                ? 'bg-[#C95B5B] text-[#F4F0E7]'
                : 'bg-[#C6A052] text-[#080909] hover:bg-[#E4C783]'
            }`}
          >
            {isListening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            <span>{isListening ? 'Stop Listening' : 'Start conversation'}</span>
          </button>

          {isSpeaking && (
            <button
              type="button"
              onClick={onStopSpeaking}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#C95B5B]/50 bg-[#C95B5B]/15 px-4 py-2.5 text-xs font-semibold text-[#E8A3A3] hover:bg-[#C95B5B]/25"
            >
              <VolumeX className="h-4 w-4" />
              <span>Interrupt Voice</span>
            </button>
          )}
        </div>
      </div>

      {/* Right Stage: Conversation Workspace */}
      <div className="flex h-[calc(100vh-8.5rem)] min-h-[560px] flex-col rounded-xl border border-[rgba(198,160,82,0.20)] bg-[#101112] lg:col-span-7">
        {/* Conversation Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[rgba(198,160,82,0.16)] px-4 py-3">
          <div className="flex items-center gap-2">
            <select
              aria-label="Select conversation"
              value={activeConversationId}
              onChange={(e) => onSelectConversation(e.target.value)}
              className="max-w-[200px] truncate rounded-lg border border-[rgba(198,160,82,0.20)] bg-[#171819] px-2.5 py-1.5 text-xs font-medium text-[#F4F0E7]"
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
              className="inline-flex items-center gap-1 rounded-lg border border-[rgba(198,160,82,0.28)] bg-[#171819] px-2.5 py-1.5 text-xs font-medium text-[#E4C783] hover:border-[#C6A052]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>New</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative hidden sm:block">
              <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-[#8F7545]" />
              <input
                type="text"
                aria-label="Search conversations"
                placeholder="Search chats..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-36 rounded-lg border border-[rgba(198,160,82,0.20)] bg-[#171819] py-1 pr-2.5 pl-8 text-xs text-[#F4F0E7] focus:border-[#C6A052] focus:outline-none"
              />
            </div>
            <button
              type="button"
              onClick={handleExportChat}
              aria-label="Export conversation"
              className="rounded-lg border border-[rgba(198,160,82,0.18)] p-1.5 text-[#A6A39B] hover:text-[#E4C783]"
              title="Export Markdown"
            >
              <Download className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => onDeleteConversation(activeConversationId)}
              aria-label="Delete current conversation"
              className="rounded-lg border border-[rgba(198,160,82,0.18)] p-1.5 text-[#A6A39B] hover:text-[#E8A3A3]"
              title="Delete conversation"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Agent & Grounding Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[rgba(198,160,82,0.14)] bg-[#080909] px-4 py-2 text-xs">
          <div className="flex items-center gap-2">
            <label htmlFor="studio-agent-select" className="text-[#A6A39B]">
              Agent:
            </label>
            <select
              id="studio-agent-select"
              value={activeAgent}
              onChange={(e) => onSelectAgent(e.target.value as AgentId)}
              className="rounded border border-[rgba(198,160,82,0.20)] bg-[#171819] px-2 py-1 text-xs text-[#F4F0E7]"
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
              className="inline-flex items-center gap-1.5 rounded border border-[rgba(198,160,82,0.20)] px-2.5 py-1 text-[#A6A39B] hover:border-[#C6A052] hover:text-[#E4C783]"
            >
              <Monitor className="h-3.5 w-3.5" />
              <span>Share Screen</span>
            </button>
            <button
              type="button"
              onClick={onToggleWebSearch}
              className={`irnix-transition inline-flex items-center gap-1.5 rounded border px-2.5 py-1 ${
                webSearchEnabled
                  ? 'border-[#C6A052] bg-[#C6A052]/15 text-[#E4C783]'
                  : 'border-[rgba(198,160,82,0.20)] text-[#A6A39B] hover:text-[#F4F0E7]'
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
                  className="rounded-lg border border-[rgba(198,160,82,0.20)] bg-[#171819] px-3 py-1.5 text-xs text-[#A6A39B] transition-colors hover:border-[#C6A052] hover:text-[#E4C783]"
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
                    ? 'border border-[#C6A052]/35 bg-[#C6A052]/10 text-[#F4F0E7]'
                    : 'border border-[rgba(198,160,82,0.16)] bg-[#080909] text-[#F4F0E7]/90'
                }`}
              >
                <div className="mb-1.5 flex items-center justify-between gap-4 text-[11px] text-[#A6A39B]">
                  <span>
                    {msg.role === 'user'
                      ? settings.userName
                      : `IRNIX CAPITAL · ${getAgentById(msg.agentId).shortTitle}`}
                  </span>
                  <span>{new Date(msg.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                </div>

                {/* Structured 5-Phase Execution Pipeline Trace */}
                {msg.role === 'assistant' && msg.executionTrace && msg.executionTrace.length > 0 && (
                  <div className="mb-3 rounded-lg border border-[rgba(198,160,82,0.18)] bg-[#101112] p-2.5">
                    <div className="mb-1.5 font-mono text-[10px] uppercase tracking-wider text-[#C6A052]">
                      Execution Pipeline
                    </div>
                    <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-5">
                      {msg.executionTrace.map((stage) => (
                        <div
                          key={stage.phase}
                          className={`rounded border px-2 py-1 text-[10px] ${
                            stage.status === 'failed'
                              ? 'border-[#C95B5B]/45 bg-[#C95B5B]/10 text-[#E8A3A3]'
                              : stage.status === 'completed'
                              ? 'border-[#34D399]/30 bg-[#34D399]/10 text-[#F4F0E7]'
                              : 'border-[#C6A052]/30 bg-[#C6A052]/10 text-[#E4C783]'
                          }`}
                          title={stage.detail}
                        >
                          <div className="flex items-center justify-between gap-1 font-mono font-semibold uppercase">
                            <span>{stage.phase}</span>
                            {stage.status === 'failed' ? (
                              <XCircle className="h-3 w-3 shrink-0 text-[#C95B5B]" />
                            ) : (
                              <CheckCircle2
                                className={`h-3 w-3 shrink-0 ${
                                  stage.status === 'completed' ? 'text-[#34D399]' : 'text-[#E4C783]'
                                }`}
                              />
                            )}
                          </div>
                          <div className="mt-0.5 truncate text-[10px] text-[#A6A39B]">{stage.detail}</div>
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
                        className="rounded border border-[#C6A052]/30 bg-[#171819] px-2 py-1 text-xs text-[#E4C783]"
                      >
                        {att.name}
                      </div>
                    ))}
                  </div>
                )}

                <MarkdownRenderer content={msg.content} />

                {msg.sources && msg.sources.length > 0 && (
                  <div className="mt-3 border-t border-[rgba(198,160,82,0.14)] pt-2 text-xs">
                    <div className="mb-1 font-medium text-[#C6A052]">Sources</div>
                    <div className="flex flex-wrap gap-x-3 gap-y-1">
                      {msg.sources.map((s) => (
                        <a
                          key={s.url}
                          href={s.url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[#E4C783] underline decoration-[#C6A052]/50 hover:text-[#F4F0E7]"
                        >
                          {s.title}
                        </a>
                      ))}
                    </div>
                  </div>
                )}

                {msg.actionPlan && msg.actionPlan.length > 0 && (
                  <div className="mt-3 space-y-2 border-t border-[rgba(198,160,82,0.14)] pt-2.5">
                    {msg.actionPlan.map((act) => (
                      <div
                        key={act.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[rgba(198,160,82,0.20)] bg-[#101112] p-2.5 text-xs"
                      >
                        <div className="flex items-center gap-2">
                          <ShieldAlert
                            className={`h-4 w-4 ${
                              act.risk === 'HIGH'
                                ? 'text-[#C95B5B]'
                                : act.risk === 'MEDIUM'
                                ? 'text-[#E4C783]'
                                : 'text-[#34D399]'
                            }`}
                          />
                          <div>
                            <div className="font-medium text-[#F4F0E7]">{act.summary}</div>
                            <div className="text-[11px] text-[#A6A39B]">
                              {act.risk} RISK · {act.desktopOnly ? 'Requires Windows Desktop / Host' : 'Web & Desktop'}
                            </div>
                          </div>
                        </div>
                        {act.requiresConfirmation && act.status === 'pending' && (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => onResolveAction(act, true)}
                              className="rounded bg-[#C6A052] px-2.5 py-1 font-semibold text-[#080909] hover:bg-[#E4C783]"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={() => onResolveAction(act, false)}
                              className="rounded border border-[#C95B5B]/45 bg-[#C95B5B]/10 px-2.5 py-1 text-[#E8A3A3] hover:bg-[#C95B5B]/20"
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
                  <div className="mt-2 flex items-center gap-3 pt-1 text-xs text-[#A6A39B]">
                    <button
                      type="button"
                      onClick={() => handleCopy(msg.id, msg.content)}
                      className="inline-flex items-center gap-1 hover:text-[#E4C783]"
                    >
                      {copiedId === msg.id ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{copiedId === msg.id ? 'Copied' : 'Copy'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onSpeakText(msg.content)}
                      className="inline-flex items-center gap-1 hover:text-[#E4C783]"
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
              <div className="max-w-[90%] rounded-xl border border-[rgba(198,160,82,0.28)] bg-[#080909] px-4 py-3 text-[#F4F0E7]">
                <div className="mb-1 font-mono text-[11px] text-[#C6A052]">IRNIX · Streaming</div>
                <MarkdownRenderer content={streamingText || 'Thinking...'} />
              </div>
            </div>
          )}
        </div>

        {/* Attachments Strip */}
        {attachments.length > 0 && (
          <div className="flex flex-wrap gap-2 border-t border-[rgba(198,160,82,0.14)] px-4 py-2">
            {attachments.map((att) => (
              <div
                key={att.id}
                className="inline-flex items-center gap-2 rounded-lg border border-[#C6A052]/30 bg-[#171819] px-2.5 py-1 text-xs text-[#E4C783]"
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
        <form onSubmit={handleSubmit} className="border-t border-[rgba(198,160,82,0.16)] p-3">
          <div className="flex items-center gap-2 rounded-xl border border-[rgba(198,160,82,0.24)] bg-[#171819] px-3 py-2 focus-within:border-[#C6A052]">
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
              className="rounded-lg p-1.5 text-[#A6A39B] hover:bg-[#101112] hover:text-[#E4C783]"
            >
              <Paperclip className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handleCaptureScreen}
              aria-label="Capture visible screen"
              className="rounded-lg p-1.5 text-[#A6A39B] hover:bg-[#101112] hover:text-[#E4C783]"
            >
              <Camera className="h-4 w-4" />
            </button>
            <input
              type="text"
              aria-label="Message IRNIX"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Message IRNIX CAPITAL or issue a command..."
              className="flex-1 bg-transparent text-sm text-[#F4F0E7] placeholder:text-[#A6A39B]/55 focus:outline-none"
            />
            {isStreaming ? (
              <button
                type="button"
                onClick={onStopStreaming}
                aria-label="Stop generation"
                className="inline-flex items-center gap-1 rounded-lg bg-[#C95B5B]/20 px-3 py-1.5 text-xs font-semibold text-[#E8A3A3] hover:bg-[#C95B5B]/30"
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
                    className="rounded-lg p-1.5 text-[#A6A39B] hover:bg-[#101112] hover:text-[#E4C783]"
                  >
                    <RefreshCw className="h-4 w-4" />
                  </button>
                )}
                <button
                  type="submit"
                  aria-label="Send message"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#C6A052] px-3.5 py-1.5 text-xs font-semibold text-[#080909] hover:bg-[#E4C783]"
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
