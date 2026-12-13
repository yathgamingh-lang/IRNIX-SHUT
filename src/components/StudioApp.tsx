import React, { useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Activity,
  Bot,
  Boxes,
  Briefcase,
  CloudSun,
  Code2,
  Cpu,
  Gamepad2,
  Home,
  LayoutDashboard,
  Menu,
  PackageCheck,
  PhoneCall,
  Plug,
  Power,
  Puzzle,
  Settings,
  Shield,
  Smartphone,
  WifiOff,
  Workflow,
  X,
} from 'lucide-react';
import {
  deleteCurrentFirebaseAccount,
  reauthenticateGoogleUser,
  signInWithGoogle,
  signOutFirebase,
  subscribeFirebaseAuth,
  switchGoogleAccount,
  syncCustomAgentToCloud,
  testFirestoreConnection,
} from '../core/firebaseClient';
import type {
  AgentId,
  AgentRunRecord,
  AppSettings,
  AttachmentItem,
  AuditLogEntry,
  AutomationRoutine,
  ChatMessage,
  Conversation,
  CustomAgent,
  MemoryItem,
  PlannedAction,
  PluginItem,
} from '../core/types';
import { BrandLogo } from './BrandLogo';
import type { NeuralCoreState } from './NeuralCore';
import { AgentsWorkspace, OfficeSuiteView } from './studio/AgentsAndOffice';
import { DeviceConnectorView } from './studio/DeviceConnectorView';
import { AgentFactoryView, CoderBuilderView } from './studio/FactoryAndBuilderViews';
import {
  AutomationView,
  GamingView,
  MemoryView,
  OfflineView,
  PluginsView,
  SecurityView,
  SettingsView,
} from './studio/GovernanceViews';
import { LiveIntelMediaView, McpManagerView } from './studio/IntelAndMcpViews';
import { OverviewStage } from './studio/OverviewStage';
import { OsCouponManagementView } from './studio/OsCouponManagementView';
import {
  DistributionSettingsView,
  SmartCallControlView,
} from './studio/SmartCallAndDistributionViews';

export type StudioTab =
  | 'overview'
  | 'connector'
  | 'calls'
  | 'agents'
  | 'factory'
  | 'builder'
  | 'intel'
  | 'mcp'
  | 'office'
  | 'memory'
  | 'automation'
  | 'gaming'
  | 'security'
  | 'plugins'
  | 'offline'
  | 'distribution'
  | 'os-coupons'
  | 'settings';

interface StudioAppProps {
  initialTab?: StudioTab;
  settings: AppSettings;
  onUpdateSettings: (partial: Partial<AppSettings>) => Promise<void>;
  onResetSettings: () => Promise<void>;
  onReturnWebsite: () => void;
  desktopStatusBar?: React.ReactNode;
  returnLabel?: string;
}

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export const StudioApp: React.FC<StudioAppProps> = ({
  initialTab = 'overview',
  settings,
  onUpdateSettings,
  onResetSettings,
  onReturnWebsite,
  desktopStatusBar,
  returnLabel = 'Official Website',
}) => {
  const [activeTab, setActiveTab] = useState<StudioTab>(initialTab);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string>('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [routines, setRoutines] = useState<AutomationRoutine[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [plugins, setPlugins] = useState<PluginItem[]>([]);
  const [customAgents, setCustomAgents] = useState<CustomAgent[]>([]);
  const [agentRuns, setAgentRuns] = useState<AgentRunRecord[]>([]);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [geminiConfigured, setGeminiConfigured] = useState(false);
  const [telemetry, setTelemetry] = useState<Record<string, string | number> | null>(null);

  const [activeAgent, setActiveAgent] = useState<AgentId>(settings.defaultAgent || 'main');
  const [webSearchEnabled, setWebSearchEnabled] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [transientCoreState, setTransientCoreState] = useState<NeuralCoreState | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);

  const pulseCoreState = (state: NeuralCoreState, durationMs = 2200) => {
    setTransientCoreState(state);
    window.setTimeout(() => {
      setTransientCoreState((prev) => (prev === state ? null : prev));
    }, durationMs);
  };

  const refreshCustomAgents = async () => {
    const resp = await fetch('/api/custom-agents');
    if (resp.ok) {
      const data = (await resp.json()) as { agents: CustomAgent[]; runs: AgentRunRecord[] };
      setCustomAgents(data.agents || []);
      setAgentRuns(data.runs || []);
    }
  };

  const loadBootstrap = async () => {
    const [bootResp, telResp] = await Promise.all([
      fetch('/api/bootstrap'),
      fetch('/api/system/telemetry'),
    ]);
    const boot = (await bootResp.json()) as {
      conversations: Conversation[];
      activeMessages: ChatMessage[];
      memories: MemoryItem[];
      routines: AutomationRoutine[];
      auditLogs: AuditLogEntry[];
      plugins: PluginItem[];
      customAgents?: CustomAgent[];
      agentRuns?: AgentRunRecord[];
      geminiConfigured: boolean;
    };
    setConversations(boot.conversations);
    setActiveConversationId(boot.conversations[0]?.id || '');
    setMessages(boot.activeMessages);
    setMemories(boot.memories);
    setRoutines(boot.routines);
    setAuditLogs(boot.auditLogs);
    setPlugins(boot.plugins);
    setCustomAgents(boot.customAgents || []);
    setAgentRuns(boot.agentRuns || []);
    setGeminiConfigured(boot.geminiConfigured);
    if (telResp.ok) {
      setTelemetry(await telResp.json());
    }
  };

  useEffect(() => {
    loadBootstrap();
    testFirestoreConnection();
    const unsub = subscribeFirebaseAuth((user) => setFirebaseUser(user));
    return () => unsub();
  }, []);

  const handleSelectConversation = async (id: string) => {
    setActiveConversationId(id);
    const resp = await fetch(`/api/conversations/${id}/messages`);
    const data = (await resp.json()) as { messages: ChatMessage[] };
    setMessages(data.messages);
  };

  const handleNewConversation = async () => {
    const resp = await fetch('/api/conversations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: `Session ${conversations.length + 1}`, agentId: activeAgent }),
    });
    const { conversation } = (await resp.json()) as { conversation: Conversation };
    setConversations((prev) => [conversation, ...prev]);
    setActiveConversationId(conversation.id);
    setMessages([]);
  };

  const handleDeleteConversation = async (id: string) => {
    await fetch(`/api/conversations/${id}`, { method: 'DELETE' });
    const remaining = conversations.filter((c) => c.id !== id);
    if (remaining.length === 0) {
      await handleNewConversation();
      return;
    }
    setConversations(remaining);
    await handleSelectConversation(remaining[0].id);
  };

  const speakText = (text: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text.replace(/[#*`]/g, ''));
    utterance.rate = settings.voiceSpeed || 1;
    utterance.onstart = () => setIsSpeaking(true);
    utterance.onend = () => setIsSpeaking(false);
    utterance.onerror = () => setIsSpeaking(false);
    window.speechSynthesis.speak(utterance);
  };

  const stopSpeaking = () => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsSpeaking(false);
  };

  const sendMessage = async (
    prompt: string,
    attachments?: AttachmentItem[],
    opts: { regenerate?: boolean; overrideAgent?: AgentId } = {}
  ) => {
    let convId = activeConversationId;
    if (!convId) {
      const resp = await fetch('/api/conversations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: prompt.slice(0, 36), agentId: opts.overrideAgent || activeAgent }),
      });
      const { conversation } = (await resp.json()) as { conversation: Conversation };
      setConversations((prev) => [conversation, ...prev]);
      convId = conversation.id;
      setActiveConversationId(convId);
    }

    if (!opts.regenerate) {
      const optimisticUser: ChatMessage = {
        id: `temp_u_${Date.now()}`,
        conversationId: convId,
        role: 'user',
        content: prompt,
        agentId: opts.overrideAgent || activeAgent,
        attachments,
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, optimisticUser]);
    } else {
      setMessages((prev) => {
        const idx = [...prev].reverse().findIndex((m) => m.role === 'assistant');
        if (idx === -1) return prev;
        const targetIndex = prev.length - 1 - idx;
        return prev.filter((_, i) => i !== targetIndex);
      });
    }

    setIsStreaming(true);
    setStreamingText('');
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const resp = await fetch('/api/ai/chat/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          conversationId: convId,
          prompt,
          preferredAgent: opts.overrideAgent || activeAgent,
          attachments,
          enableWebSearch: webSearchEnabled,
          regenerate: opts.regenerate,
        }),
        signal: controller.signal,
      });

      const reader = resp.body?.getReader();
      if (!reader) throw new Error('Stream unavailable.');
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() || '';

        for (const ev of events) {
          if (!ev.startsWith('data: ')) continue;
          const payload = JSON.parse(ev.slice(6)) as {
            type: string;
            text?: string;
            message?: ChatMessage;
            error?: string;
          };
          if (payload.type === 'chunk' && payload.text) {
            setStreamingText((prev) => prev + payload.text);
          } else if (payload.type === 'done' && payload.message) {
            setMessages((prev) => [...prev, payload.message!]);
            const hasBlocked = payload.message.content.includes('blocked') || payload.message.content.includes('Emergency Stop');
            pulseCoreState(hasBlocked ? 'error' : 'success');
            const bootAudit = await fetch('/api/bootstrap').then((r) => r.json());
            setAuditLogs(bootAudit.auditLogs || []);
          } else if (payload.type === 'error') {
            pulseCoreState('error');
            setMessages((prev) => [
              ...prev,
              {
                id: `err_${Date.now()}`,
                conversationId: convId,
                role: 'assistant',
                content: `Request Error: ${payload.error}`,
                agentId: activeAgent,
                createdAt: new Date().toISOString(),
              },
            ]);
          }
        }
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        pulseCoreState('error');
        setMessages((prev) => [
          ...prev,
          {
            id: `err_${Date.now()}`,
            conversationId: convId,
            role: 'assistant',
            content: `Connection error: ${err instanceof Error ? err.message : 'Unable to reach server.'}`,
            agentId: activeAgent,
            createdAt: new Date().toISOString(),
          },
        ]);
      }
    } finally {
      setIsStreaming(false);
      setStreamingText('');
      abortRef.current = null;
    }
  };

  const toggleListening = () => {
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      return;
    }

    const SpeechRecognitionCtor =
      (window as unknown as { SpeechRecognition?: new () => SpeechRecognitionInstance }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognitionInstance })
        .webkitSpeechRecognition;

    if (!SpeechRecognitionCtor) {
      setMessages((prev) => [
        ...prev,
        {
          id: `sys_voice_${Date.now()}`,
          conversationId: activeConversationId,
          role: 'assistant',
          content:
            'Browser Speech Recognition is unavailable in this headless or unsupported browser. Type your voice command directly in the chat box below.',
          agentId: 'voice',
          createdAt: new Date().toISOString(),
        },
      ]);
      return;
    }

    stopSpeaking();
    const rec = new SpeechRecognitionCtor();
    rec.continuous = settings.continuousVoice;
    rec.interimResults = false;
    rec.lang = settings.language === 'Hindi' ? 'hi-IN' : 'en-US';
    rec.onresult = (e) => {
      const transcript = e.results[e.results.length - 1]?.[0]?.transcript?.trim();
      if (transcript) {
        sendMessage(transcript);
      }
    };
    rec.onend = () => setIsListening(false);
    rec.onerror = () => setIsListening(false);
    recognitionRef.current = rec;
    setIsListening(true);
    rec.start();
  };

  const handleResolveAction = async (action: PlannedAction, approved: boolean) => {
    const resp = await fetch('/api/actions/resolve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        actionName: action.toolName,
        agentId: activeAgent,
        risk: action.risk,
        approved,
        detail: action.summary,
      }),
    });
    if (resp.ok) {
      const { audit } = (await resp.json()) as { audit: AuditLogEntry };
      setAuditLogs((prev) => [audit, ...prev]);
      setMessages((prev) =>
        prev.map((m) => ({
          ...m,
          actionPlan: m.actionPlan?.map((a) =>
            a.id === action.id ? { ...a, status: approved ? 'approved' : 'rejected' } : a
          ),
        }))
      );
      pulseCoreState(approved ? 'executing' : 'error');
    }
  };

  const coreState: NeuralCoreState = isListening
    ? 'listening'
    : isSpeaking
    ? 'speaking'
    : isStreaming
    ? streamingText
      ? 'executing'
      : 'thinking'
    : transientCoreState || 'idle';

  const navItems: Array<{ id: StudioTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'connector', label: 'Device Connector', icon: Smartphone },
    { id: 'calls', label: 'Smart Call Control', icon: PhoneCall },
    { id: 'agents', label: 'Core Agents', icon: Bot },
    { id: 'factory', label: 'Agent Factory', icon: Boxes },
    { id: 'builder', label: 'Coder & Binary', icon: Code2 },
    { id: 'intel', label: 'Weather & Media', icon: CloudSun },
    { id: 'mcp', label: 'MCP Servers', icon: Plug },
    { id: 'office', label: 'Office Mode', icon: Briefcase },
    { id: 'memory', label: 'Memory', icon: Cpu },
    { id: 'automation', label: 'Automation', icon: Workflow },
    { id: 'gaming', label: 'Gaming Mode', icon: Gamepad2 },
    { id: 'security', label: 'Permissions', icon: Shield },
    { id: 'plugins', label: 'Plugins', icon: Puzzle },
    { id: 'offline', label: 'Offline AI', icon: WifiOff },
    { id: 'distribution', label: 'App Distribution', icon: PackageCheck },
    { id: 'os-coupons', label: 'IRNIX OS Coupons', icon: PackageCheck },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  const getFirebaseIdToken = async () => (firebaseUser ? firebaseUser.getIdToken() : null);

  return (
    <div className="flex min-h-screen flex-col bg-[#050607] text-zinc-100">
      {desktopStatusBar}
      <div className="flex min-h-0 flex-1 bg-[#050607] text-zinc-100">
      {/* Left Navigation Sidebar */}
      <aside
        className={`${
          mobileNavOpen ? 'fixed inset-y-0 left-0 z-50 flex' : 'hidden'
        } w-60 shrink-0 flex-col justify-between border-r border-white/10 bg-[#080a0d] p-4 md:static md:flex`}
      >
        <div>
          <div className="flex items-center justify-between gap-2 pb-5">
            <div className="flex items-center gap-2.5">
              <BrandLogo size={28} />
              <div>
                <div className="font-display text-sm font-bold tracking-tight text-white">
                  IRNIX CAPITAL
                </div>
                <div className="font-mono text-[10px] text-[#22ff88]">COMMAND STUDIO</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setMobileNavOpen(false)}
              aria-label="Close workspace navigation"
              className="rounded-lg p-1 text-zinc-400 hover:text-white md:hidden"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <nav aria-label="Workspace navigation" className="space-y-0.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    setMobileNavOpen(false);
                  }}
                  className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-xs font-medium transition-colors ${
                    active
                      ? 'bg-[#22ff88]/10 text-[#22ff88]'
                      : 'text-zinc-400 hover:bg-white/5 hover:text-white'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="space-y-2 border-t border-white/10 pt-4">
          <button
            type="button"
            onClick={() => {
              setActiveTab('overview');
              setMobileNavOpen(false);
              toggleListening();
            }}
            className={`flex w-full items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
              isListening
                ? 'bg-[#e11d48] text-white'
                : 'bg-[#22ff88] text-[#050607] hover:brightness-110'
            }`}
          >
            <Power className="h-3.5 w-3.5" />
            <span>{isListening ? 'Voice Active' : 'Power On Voice'}</span>
          </button>

          <button
            type="button"
            onClick={onReturnWebsite}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/10 bg-[#0b0e12] px-3 py-2 text-xs font-medium text-zinc-300 hover:border-[#22ff88]/40 hover:text-[#22ff88]"
          >
            <Home className="h-3.5 w-3.5" />
            <span>{returnLabel}</span>
          </button>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between gap-4 border-b border-white/10 bg-[#050607] px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3 text-xs text-zinc-400">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open workspace navigation"
              className="rounded-lg border border-white/15 p-1.5 text-zinc-300 md:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <Activity className="h-4 w-4 text-[#22ff88]" />
            <span className="font-medium capitalize text-white">{activeTab}</span>
            <span aria-hidden="true">/</span>
            <span>{settings.offlineMode ? 'Offline Local AI' : `Cloud (${settings.model})`}</span>
            {settings.emergencyStop && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-[#e11d48]">Emergency Stop Active</span>
              </>
            )}
          </div>
          <div className="text-xs text-zinc-500">
            {firebaseUser?.email ? (
              <>
                Google Sync: <span className="font-semibold text-[#22ff88]">{firebaseUser.email}</span>
              </>
            ) : (
              <>
                Signed in locally as <span className="font-semibold text-white">{settings.userName}</span>
              </>
            )}
          </div>
        </header>

        <main className="flex-1 overflow-y-auto p-6">
          {activeTab === 'overview' && (
            <OverviewStage
              settings={settings}
              conversations={conversations}
              activeConversationId={activeConversationId}
              messages={messages}
              activeAgent={activeAgent}
              streamingText={streamingText}
              isStreaming={isStreaming}
              coreState={coreState}
              isListening={isListening}
              isSpeaking={isSpeaking}
              webSearchEnabled={webSearchEnabled}
              telemetry={telemetry}
              onSelectConversation={handleSelectConversation}
              onNewConversation={handleNewConversation}
              onDeleteConversation={handleDeleteConversation}
              onSelectAgent={setActiveAgent}
              onToggleWebSearch={() => setWebSearchEnabled((v) => !v)}
              onOpenConnector={() => setActiveTab('connector')}
              onSendMessage={(p, att) => sendMessage(p, att)}
              onRegenerate={() => {
                const lastUser = [...messages].reverse().find((m) => m.role === 'user');
                if (lastUser) sendMessage(lastUser.content, lastUser.attachments, { regenerate: true });
              }}
              onStopStreaming={() => abortRef.current?.abort()}
              onToggleListening={toggleListening}
              onStopSpeaking={stopSpeaking}
              onSpeakText={speakText}
              onResolveAction={handleResolveAction}
            />
          )}

          {activeTab === 'connector' && (
            <DeviceConnectorView
              firebaseUser={
                firebaseUser
                  ? {
                      uid: firebaseUser.uid,
                      email: firebaseUser.email,
                      displayName: firebaseUser.displayName,
                    }
                  : null
              }
              getFirebaseIdToken={getFirebaseIdToken}
              onOpenCallControl={() => setActiveTab('calls')}
            />
          )}

          {activeTab === 'calls' && (
            <SmartCallControlView
              firebaseUser={
                firebaseUser
                  ? {
                      uid: firebaseUser.uid,
                      email: firebaseUser.email,
                    }
                  : null
              }
              getFirebaseIdToken={getFirebaseIdToken}
            />
          )}

          {activeTab === 'distribution' && (
            <DistributionSettingsView getFirebaseIdToken={getFirebaseIdToken} />
          )}

          {activeTab === 'os-coupons' && (
            <OsCouponManagementView getFirebaseIdToken={getFirebaseIdToken} />
          )}

          {activeTab === 'agents' && (
            <AgentsWorkspace
              onOpenAgentInChat={(agentId, starter) => {
                setActiveAgent(agentId);
                setActiveTab('overview');
                if (starter) sendMessage(starter, undefined, { overrideAgent: agentId });
              }}
            />
          )}

          {activeTab === 'factory' && (
            <AgentFactoryView
              customAgents={customAgents}
              agentRuns={agentRuns}
              firebaseEmail={firebaseUser?.email}
              onRefreshAgents={refreshCustomAgents}
              onSyncAgentToCloud={async (agent) => {
                await syncCustomAgentToCloud({
                  id: agent.id,
                  name: agent.name,
                  roleSummary: agent.description || agent.role,
                  riskLevel: agent.riskLevel,
                  enabled: agent.status === 'active' && agent.trusted,
                });
              }}
            />
          )}

          {activeTab === 'builder' && <CoderBuilderView />}

          {activeTab === 'intel' && <LiveIntelMediaView />}

          {activeTab === 'mcp' && <McpManagerView />}

          {activeTab === 'office' && <OfficeSuiteView />}

          {activeTab === 'memory' && (
            <MemoryView
              memories={memories}
              memoryEnabled={settings.memoryEnabled}
              onToggleMemory={(enabled) => onUpdateSettings({ memoryEnabled: enabled })}
              onAddMemory={async (category, content, pinned) => {
                const resp = await fetch('/api/memories', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ category, content, pinned }),
                });
                const { memory } = (await resp.json()) as { memory: MemoryItem };
                setMemories((prev) => [memory, ...prev]);
              }}
              onDeleteMemory={async (id) => {
                await fetch(`/api/memories/${id}`, { method: 'DELETE' });
                setMemories((prev) => prev.filter((m) => m.id !== id));
              }}
              onExportPersonalData={() => {
                const blob = new Blob([JSON.stringify({ settings, memories, routines }, null, 2)], {
                  type: 'application/json',
                });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = 'irnix-shut-personal-data.json';
                a.click();
                URL.revokeObjectURL(url);
              }}
            />
          )}

          {activeTab === 'automation' && (
            <AutomationView
              routines={routines}
              onSaveRoutine={async (routine) => {
                const resp = await fetch('/api/routines', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify(routine),
                });
                const { routine: saved } = (await resp.json()) as { routine: AutomationRoutine };
                setRoutines((prev) => {
                  const exists = prev.some((r) => r.id === saved.id);
                  return exists ? prev.map((r) => (r.id === saved.id ? saved : r)) : [saved, ...prev];
                });
              }}
              onRunRoutine={async (id) => {
                const resp = await fetch(`/api/routines/${id}/run`, { method: 'POST' });
                if (resp.ok) {
                  const data = (await resp.json()) as {
                    routine: AutomationRoutine;
                    auditLogs: AuditLogEntry[];
                  };
                  setRoutines((prev) => prev.map((r) => (r.id === data.routine.id ? data.routine : r)));
                  setAuditLogs(data.auditLogs);
                }
              }}
              onDeleteRoutine={async (id) => {
                await fetch(`/api/routines/${id}`, { method: 'DELETE' });
                setRoutines((prev) => prev.filter((r) => r.id !== id));
              }}
            />
          )}

          {activeTab === 'gaming' && (
            <GamingView
              telemetry={telemetry}
              onTroubleshootGame={(prompt) => {
                setActiveAgent('troubleshoot');
                setActiveTab('overview');
                sendMessage(prompt, undefined, { overrideAgent: 'troubleshoot' });
              }}
            />
          )}

          {activeTab === 'security' && (
            <SecurityView
              emergencyStop={settings.emergencyStop}
              auditLogs={auditLogs}
              onToggleEmergencyStop={(active) => onUpdateSettings({ emergencyStop: active })}
              getFirebaseIdToken={async () => (firebaseUser ? firebaseUser.getIdToken() : null)}
            />
          )}

          {activeTab === 'plugins' && (
            <PluginsView
              plugins={plugins}
              onTogglePlugin={async (id, installed, enabled) => {
                const resp = await fetch(`/api/plugins/${id}`, {
                  method: 'PATCH',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ installed, enabled }),
                });
                const data = (await resp.json()) as { plugins: PluginItem[] };
                setPlugins(data.plugins);
              }}
            />
          )}

          {activeTab === 'offline' && (
            <OfflineView
              settings={settings}
              telemetry={telemetry}
              onUpdateSettings={onUpdateSettings}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsView
              settings={settings}
              geminiConfigured={geminiConfigured}
              firebaseUser={
                firebaseUser
                  ? {
                      uid: firebaseUser.uid,
                      email: firebaseUser.email,
                      displayName: firebaseUser.displayName,
                    }
                  : null
              }
              onSignInGoogle={async () => {
                await signInWithGoogle(settings.model);
              }}
              onSwitchGoogle={async () => {
                await switchGoogleAccount(settings.model);
              }}
              onReauthGoogle={async () => {
                await reauthenticateGoogleUser();
              }}
              onSignOutGoogle={async () => {
                await signOutFirebase();
              }}
              onDeleteGoogleAccount={async () => {
                await deleteCurrentFirebaseAccount();
              }}
              onUpdateSettings={onUpdateSettings}
              onResetSettings={onResetSettings}
              onClearHistory={async () => {
                const resp = await fetch('/api/conversations', { method: 'DELETE' });
                const data = (await resp.json()) as { conversation: Conversation };
                setConversations([data.conversation]);
                setActiveConversationId(data.conversation.id);
                setMessages([]);
              }}
            />
          )}
        </main>
      </div>
      </div>
    </div>
  );
};
