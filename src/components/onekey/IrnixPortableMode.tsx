import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Activity,
  BatteryCharging,
  Bot,
  Calendar,
  Camera,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  ExternalLink,
  History,
  LockKeyhole,
  MapPin,
  Mic,
  MicOff,
  Radio,
  RefreshCw,
  Send,
  Settings,
  Share2,
  ShieldCheck,
  Volume2,
  VolumeX,
  Wifi,
} from 'lucide-react';
import { apiFetch } from '../../core/apiClient';
import { probeCapabilityRuntime, runCapabilityAction } from '../../core/onekeyCapabilities';
import { PWAInstallBanner } from '../PWAInstallBanner';

interface PortableShortcut {
  id: string;
  label: string;
  capabilityId: string;
  pinned: boolean;
}

const DEFAULT_SHORTCUTS: PortableShortcut[] = [
  { id: 'sc_voice', label: 'Voice Command', capabilityId: 'speech_recognition', pinned: true },
  { id: 'sc_battery', label: 'Battery Status', capabilityId: 'battery', pinned: true },
  { id: 'sc_connectivity', label: 'Ping Network', capabilityId: 'connectivity', pinned: true },
  { id: 'sc_location', label: 'GPS Location', capabilityId: 'location', pinned: true },
  { id: 'sc_camera', label: 'Camera Test', capabilityId: 'camera', pinned: true },
  { id: 'sc_mic', label: 'Microphone Test', capabilityId: 'microphone', pinned: true },
  { id: 'sc_clipboard', label: 'Clipboard Copy', capabilityId: 'clipboard', pinned: true },
  { id: 'sc_share', label: 'Web Share Sheet', capabilityId: 'file_share', pinned: true },
  { id: 'sc_calendar', label: 'Calendar .ICS', capabilityId: 'calendar', pinned: true },
  { id: 'sc_intent', label: 'App Link / Intent', capabilityId: 'links_intents', pinned: true },
];

const SHORTCUT_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  speech_recognition: Mic,
  battery: BatteryCharging,
  connectivity: Wifi,
  location: MapPin,
  camera: Camera,
  microphone: Mic,
  clipboard: ClipboardCheck,
  file_share: Share2,
  calendar: Calendar,
  links_intents: ExternalLink,
};

interface PortableTaskEntry {
  id: string;
  label: string;
  result: string;
  ok: boolean;
  timestamp: string;
}

interface PortableAiMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
}

interface IrnixPortableModeProps {
  firebaseUser: User | null;
  onSwitchToGodMob: () => void;
  onBackToEntry: () => void;
}

export const IrnixPortableMode: React.FC<IrnixPortableModeProps> = ({
  firebaseUser,
  onSwitchToGodMob,
  onBackToEntry,
}) => {
  const [islandExpanded, setIslandExpanded] = useState(false);
  const [activeSubTab, setActiveSubTab] = useState<'hub' | 'ai' | 'settings'>('hub');
  const [ttsEnabled, setTtsEnabled] = useState(true);
  const [listening, setListening] = useState(false);
  const [aiStatus, setAiStatus] = useState<'ready' | 'thinking' | 'speaking'>('ready');

  const [shortcuts, setShortcuts] = useState<PortableShortcut[]>(() => {
    try {
      const saved = localStorage.getItem('irnix_portable_shortcuts_v1');
      if (saved) return JSON.parse(saved) as PortableShortcut[];
    } catch {}
    return DEFAULT_SHORTCUTS;
  });

  const [taskHistory, setTaskHistory] = useState<PortableTaskEntry[]>([]);
  const [aiHistory, setAiHistory] = useState<PortableAiMessage[]>([]);
  const [promptInput, setPromptInput] = useState('');
  const [aiNotice, setAiNotice] = useState('');
  const [pendingAction, setPendingAction] = useState<{ label: string; url: string } | null>(null);
  const [pendingCapability, setPendingCapability] = useState<{ id: string; label: string } | null>(null);
  const [linkInput, setLinkInput] = useState('https://irnix-shut.onrender.com/?onekey=1');
  const [permSummary, setPermSummary] = useState<Array<{ id: string; summary: string; supported: boolean }>>([]);

  const recognitionRef = useRef<{ stop?: () => void } | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem('irnix_portable_shortcuts_v1', JSON.stringify(shortcuts));
    } catch {}
  }, [shortcuts]);

  const loadAiHistory = useCallback(async () => {
    if (!firebaseUser) return;
    try {
      const token = await firebaseUser.getIdToken();
      const resp = await apiFetch('/api/onekey/assistant/history?mode=portable', {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      if (resp.ok) {
        const data = (await resp.json().catch(() => ({}))) as { history?: PortableAiMessage[] };
        setAiHistory(data.history || []);
      }
    } catch {}
  }, [firebaseUser]);

  const loadPortablePermissions = useCallback(async () => {
    const ids = ['battery', 'network', 'microphone', 'camera', 'location', 'speech_recognition', 'file_share', 'notifications'];
    const list = await Promise.all(
      ids.map(async (id) => {
        const info = await probeCapabilityRuntime(id);
        return { id, summary: info.summary, supported: info.supported };
      })
    );
    setPermSummary(list);
  }, []);

  useEffect(() => {
    void loadAiHistory();
    void loadPortablePermissions();
  }, [loadAiHistory, loadPortablePermissions]);

  const speakText = useCallback(
    (text: string) => {
      if (!ttsEnabled || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.onstart = () => setAiStatus('speaking');
      utter.onend = () => setAiStatus('ready');
      utter.onerror = () => setAiStatus('ready');
      window.speechSynthesis.speak(utter);
    },
    [ttsEnabled]
  );

  const sendPortableAi = useCallback(
    async (rawPrompt: string) => {
      const prompt = rawPrompt.trim();
      if (!prompt) return;
      setAiNotice('');
      if (!firebaseUser) {
        setAiNotice('Sign in via GOD MOB AREA to unlock server-side Gemini AI sync. Local quick actions work immediately.');
        return;
      }
      setAiStatus('thinking');
      setPromptInput('');
      try {
        const token = await firebaseUser.getIdToken();
        const resp = await apiFetch('/api/onekey/assistant', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ prompt, mode: 'portable' }),
        });
        const data = (await resp.json().catch(() => ({}))) as {
          reply?: string;
          error?: string;
          intentAction?: { type: string; target: string; label: string; requiresConfirmation: boolean } | null;
        };
        if (!resp.ok) {
          setAiNotice(data.error || 'Unable to contact IRNIX AI.');
          setAiStatus('ready');
          return;
        }
        await loadAiHistory();
        const action = data.intentAction;
        if (action?.type === 'confirm_external_link') {
          setPendingAction({ label: action.label, url: linkInput });
        } else if (action?.type === 'open_feature') {
          const alias: Record<string, string> = {
            mic: 'microphone', microphone: 'microphone', camera: 'camera', location: 'location',
            battery: 'battery', clipboard: 'clipboard', notification: 'notifications',
            calendar: 'calendar', contacts: 'contacts', share: 'file_share',
          };
          const capabilityId = alias[action.target.toLowerCase()] || '';
          if (capabilityId) setPendingCapability({ id: capabilityId, label: action.label });
        } else if (action?.type === 'navigate' && ['device', 'security'].includes(action.target)) {
          setAiNotice(`Opening GOD MOB AREA: ${action.label}. Promo activation may be required.`);
          onSwitchToGodMob();
        } else if (action?.type === 'check_status') {
          const token = await firebaseUser.getIdToken();
          const statusResponse = await apiFetch('/api/onekey/status', {
            headers: { Authorization: `Bearer ${token}` }, cache: 'no-store',
          });
          const statusData = (await statusResponse.json().catch(() => ({}))) as { activated?: boolean; sessionLocked?: boolean; error?: string };
          setTaskHistory((prev) => [{
            id: `t_${Date.now()}`, label: 'ONEKEY Status',
            result: statusResponse.ok ? `Activation: ${statusData.activated ? 'active' : 'not active'} · Session lock: ${statusData.sessionLocked ? 'locked' : 'clear'}` : (statusData.error || 'Status unavailable.'),
            ok: statusResponse.ok, timestamp: new Date().toLocaleTimeString(),
          }, ...prev.slice(0, 24)]);
        }
        if (data.reply) speakText(data.reply);
        else setAiStatus('ready');
      } catch (error) {
        const detail = error instanceof Error ? error.message : 'Unknown network error.';
        setAiNotice(`IRNIX AI connection failed: ${detail}. Check the backend connection and try again.`);
        setAiStatus('ready');
      }
    },
    [firebaseUser, linkInput, loadAiHistory, speakText]
  );

  const toggleVoiceInput = () => {
    if (listening) {
      recognitionRef.current?.stop?.();
      setListening(false);
      return;
    }
    const w = window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown };
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) {
      setAiNotice('Voice SpeechRecognition is unavailable in this browser. Type your request below.');
      return;
    }
    const rec = new Ctor() as {
      lang: string;
      interimResults: boolean;
      maxAlternatives: number;
      start: () => void;
      stop: () => void;
      onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
      onerror: () => void;
      onend: () => void;
    };
    rec.lang = 'en-US';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (ev) => {
      const text = ev.results[0]?.[0]?.transcript || '';
      setListening(false);
      if (text) {
        setPromptInput(text);
        void sendPortableAi(text);
      }
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const runShortcut = async (sc: PortableShortcut) => {
    if (sc.capabilityId === 'links_intents') {
      setPendingAction({ label: 'Open Supported Link / Android Intent', url: linkInput });
      return;
    }
    if (sc.capabilityId === 'speech_recognition') {
      setIslandExpanded(true);
      toggleVoiceInput();
      return;
    }
    const res = await runCapabilityAction(sc.capabilityId, { linkTarget: linkInput });
    setTaskHistory((prev) => [
      {
        id: `t_${Date.now()}`,
        label: sc.label,
        result: res.output,
        ok: res.ok,
        timestamp: new Date().toLocaleTimeString(),
      },
      ...prev.slice(0, 24),
    ]);
    if (ttsEnabled && res.ok) speakText(res.output);
  };

  const confirmCapabilityAction = async () => {
    if (!pendingCapability) return;
    const selected = pendingCapability;
    setPendingCapability(null);
    try {
      const result = await runCapabilityAction(selected.id, { linkTarget: linkInput });
      setTaskHistory((prev) => [{
        id: `t_${Date.now()}`, label: selected.label, result: result.output,
        ok: result.ok, timestamp: new Date().toLocaleTimeString(),
      }, ...prev.slice(0, 24)]);
      if (result.ok) speakText(result.output);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Capability action failed.';
      setTaskHistory((prev) => [{
        id: `t_${Date.now()}`, label: selected.label, result: message,
        ok: false, timestamp: new Date().toLocaleTimeString(),
      }, ...prev.slice(0, 24)]);
    }
  };

  const togglePinShortcut = (id: string) => {
    setShortcuts((prev) => prev.map((s) => (s.id === id ? { ...s, pinned: !s.pinned } : s)));
  };

  return (
    <section className="mx-auto max-w-4xl px-4 pb-16 pt-4 sm:px-6">
      {/* Dynamic Island-Inspired In-App Control Capsule (Top Center, Expandable) */}
      <div className="sticky top-2 z-30 mx-auto max-w-xl">
        <div
          className={`overflow-hidden rounded-3xl border border-[#C6A052]/45 bg-[#080909]/95 shadow-[0_14px_40px_rgba(0,0,0,0.75)] backdrop-blur-md transition-all duration-300 ${
            islandExpanded ? 'p-4' : 'px-3.5 py-2'
          }`}
        >
          {/* Compact Capsule Row (<= 56px height) */}
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setIslandExpanded((v) => !v)}
              className="flex min-h-[40px] flex-1 items-center gap-2.5 text-left"
              aria-expanded={islandExpanded}
            >
              <img src="/icon.svg" alt="IRNIX" className="h-7 w-7 rounded-lg border border-[#C6A052]/40" />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 font-mono text-[11px] font-semibold tracking-wider text-[#F4F0E7]">
                  <span>IRNIX PORTABLE</span>
                  <span className="text-[#C6A052]">·</span>
                  <span className="uppercase text-[#E4C783]">
                    {listening ? 'LISTENING' : aiStatus === 'thinking' ? 'THINKING' : aiStatus === 'speaking' ? 'SPEAKING' : 'READY'}
                  </span>
                </div>
              </div>
            </button>

            <div className="flex items-center gap-1.5">
              {/* Voice Activity Indicator */}
              <button
                type="button"
                aria-label={listening ? 'Stop voice listening' : 'Start voice command'}
                onClick={toggleVoiceInput}
                className={`flex h-9 w-9 items-center justify-center rounded-full border transition-colors ${
                  listening
                    ? 'border-[#34D399] bg-[#34D399]/20 text-[#34D399]'
                    : 'border-[#C6A052]/35 bg-[#171819] text-[#E4C783] hover:border-[#C6A052]'
                }`}
              >
                {listening ? <Mic className="h-4 w-4" /> : <Radio className="h-4 w-4" />}
              </button>

              <button
                type="button"
                aria-label={islandExpanded ? 'Collapse Dynamic Island' : 'Expand Dynamic Island'}
                onClick={() => setIslandExpanded((v) => !v)}
                className="flex h-9 w-9 items-center justify-center rounded-full border border-[#C6A052]/25 bg-[#101112] text-[#A6A39B] hover:text-[#F4F0E7]"
              >
                {islandExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {/* Expanded Floating Control Drawer */}
          {islandExpanded && (
            <div className="mt-3 space-y-3 border-t border-[#C6A052]/15 pt-3">
              <div className="flex items-center justify-between text-[11px] text-[#A6A39B]">
                <span>In-App Dynamic Island AI Control</span>
                <button
                  type="button"
                  onClick={() => setTtsEnabled((v) => !v)}
                  className="inline-flex items-center gap-1 text-[#E4C783]"
                >
                  {ttsEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
                  <span>{ttsEnabled ? 'Voice Reply ON' : 'Voice Reply Muted'}</span>
                </button>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void sendPortableAi(promptInput);
                }}
                className="flex gap-2"
              >
                <input
                  value={promptInput}
                  onChange={(e) => setPromptInput(e.target.value)}
                  placeholder="Speak or type command for IRNIX…"
                  className="min-w-0 flex-1 rounded-xl border border-[#C6A052]/25 bg-[#101112] px-3 py-2 text-xs text-[#F4F0E7] placeholder:text-[#A6A39B]/50 focus:border-[#C6A052] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={aiStatus === 'thinking' || !promptInput.trim()}
                  className="inline-flex min-h-[40px] items-center justify-center rounded-xl bg-[#C6A052] px-3.5 text-xs font-semibold text-[#080909] hover:bg-[#E4C783] disabled:opacity-40"
                >
                  {aiStatus === 'thinking' ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                </button>
              </form>

              {aiNotice && <p className="text-[11px] text-[#E4C783]">{aiNotice}</p>}
            </div>
          )}
        </div>
      </div>

      {/* Mode Switcher Bar */}
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-b border-[#C6A052]/15 pb-4">
        <div>
          <h1 className="font-editorial text-2xl font-semibold text-[#F4F0E7] sm:text-3xl">
            IRNIX PORTABLE PWA
          </h1>
          <p className="text-xs text-[#A6A39B]">
            Mobile-first command assistant · {firebaseUser ? firebaseUser.email : 'Local Tools Active'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onBackToEntry}
            className="min-h-[42px] rounded-lg border border-[#C6A052]/25 bg-[#101112] px-3.5 py-2 text-xs font-medium text-[#F4F0E7] hover:border-[#C6A052]"
          >
            Entry Screen
          </button>
          <button
            type="button"
            onClick={onSwitchToGodMob}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-[#C6A052] px-3.5 py-2 text-xs font-semibold text-[#080909] hover:bg-[#E4C783]"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>GOD MOB AREA</span>
          </button>
        </div>
      </div>

      <div className="mt-4">
        <PWAInstallBanner compact />
      </div>

      {/* Confirmation Gate for Sensitive Links / Android Intents */}
      {pendingAction && (
        <div className="mt-4 rounded-xl border border-[#C6A052]/45 bg-[#171819] p-4 text-xs">
          <p className="font-semibold text-[#E4C783]">{pendingAction.label}</p>
          <p className="mt-1 font-mono text-[#F4F0E7] break-all">{pendingAction.url}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <a
              href={pendingAction.url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => {
                setTaskHistory((prev) => [
                  { id: `t_${Date.now()}`, label: pendingAction.label, result: `Launched ${pendingAction.url}`, ok: true, timestamp: new Date().toLocaleTimeString() },
                  ...prev,
                ]);
                setPendingAction(null);
              }}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#C6A052] px-4 py-2 font-semibold text-[#080909]"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>Confirm &amp; Launch</span>
            </a>
            <button
              type="button"
              onClick={() => setPendingAction(null)}
              className="min-h-[40px] rounded-lg border border-[#C6A052]/25 bg-[#080909] px-4 py-2 text-[#A6A39B]"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {pendingCapability && (
        <div className="mt-4 rounded-xl border border-[#C6A052]/45 bg-[#171819] p-4 text-xs">
          <p className="font-semibold text-[#E4C783]">Permission / action confirmation</p>
          <p className="mt-1 text-[#F4F0E7]">IRNIX AI wants to run: {pendingCapability.label}. Your browser may ask for camera, microphone, location, contacts, or another permission.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={() => void confirmCapabilityAction()} className="min-h-[40px] rounded-lg bg-[#C6A052] px-4 py-2 font-semibold text-[#080909]">Confirm &amp; Run</button>
            <button type="button" onClick={() => setPendingCapability(null)} className="min-h-[40px] rounded-lg border border-[#C6A052]/25 bg-[#080909] px-4 py-2 text-[#A6A39B]">Cancel</button>
          </div>
        </div>
      )}

      {/* Portable Sub-Navigation */}
      <div className="mt-5 grid grid-cols-3 gap-2">
        {[
          { id: 'hub' as const, label: 'Quick Actions', icon: Activity },
          { id: 'ai' as const, label: 'AI & Voice Log', icon: Bot },
          { id: 'settings' as const, label: 'Settings & Perms', icon: Settings },
        ].map((item) => {
          const Icon = item.icon;
          const active = activeSubTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveSubTab(item.id)}
              className={`flex min-h-[44px] items-center justify-center gap-2 rounded-xl border text-xs font-semibold ${
                active
                  ? 'border-[#E4C783] bg-[#C6A052] text-[#080909]'
                  : 'border-[#C6A052]/20 bg-[#101112] text-[#A6A39B] hover:text-[#F4F0E7]'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* Sub-Tab 1: Quick Actions Hub */}
      {activeSubTab === 'hub' && (
        <div className="mt-6 space-y-6">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {shortcuts
              .filter((s) => s.pinned)
              .map((sc) => {
                const Icon = SHORTCUT_ICONS[sc.capabilityId] || Activity;
                return (
                  <button
                    key={sc.id}
                    type="button"
                    onClick={() => void runShortcut(sc)}
                    className="flex min-h-[84px] flex-col items-start justify-between rounded-2xl border border-[#C6A052]/25 bg-[#101112] p-4 text-left hover:border-[#E4C783]"
                  >
                    <Icon className="h-5 w-5 text-[#C6A052]" />
                    <span className="mt-2 text-xs font-semibold text-[#F4F0E7]">{sc.label}</span>
                  </button>
                );
              })}
          </div>

          <div className="rounded-2xl border border-[#C6A052]/20 bg-[#101112] p-5">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-[#C6A052]" />
              <h2 className="font-display text-base font-semibold text-[#F4F0E7]">Recent Portable Task History</h2>
            </div>
            <div className="mt-3 space-y-2">
              {taskHistory.length === 0 ? (
                <p className="text-xs text-[#A6A39B]">Tap any Quick Action above to execute on-device telemetry or shortcuts.</p>
              ) : (
                taskHistory.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#C6A052]/12 bg-[#080909] px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="font-semibold text-[#E4C783]">{item.label}: </span>
                      <span className={item.ok ? 'text-[#F4F0E7]' : 'text-[#E8A3A3]'}>{item.result}</span>
                    </div>
                    <span className="font-mono text-[10px] text-[#A6A39B]">{item.timestamp}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Sub-Tab 2: AI & Voice Thread */}
      {activeSubTab === 'ai' && (
        <div className="mt-6 rounded-2xl border border-[#C6A052]/25 bg-[#101112] p-5">
          {!firebaseUser && (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#C6A052]/35 bg-[#C6A052]/10 p-4 text-xs">
              <div className="flex items-center gap-2 text-[#E4C783]">
                <LockKeyhole className="h-4 w-4 shrink-0" />
                <span>Sign in through GOD MOB AREA to activate cloud Gemini AI and persisted history.</span>
              </div>
              <button
                type="button"
                onClick={onSwitchToGodMob}
                className="min-h-[38px] rounded-lg bg-[#C6A052] px-3.5 py-1.5 font-semibold text-[#080909]"
              >
                Sign In Now
              </button>
            </div>
          )}

          <div className="max-h-80 space-y-3 overflow-y-auto rounded-xl border border-[#C6A052]/15 bg-[#080909] p-4">
            {aiHistory.length === 0 ? (
              <p className="py-6 text-center text-xs text-[#A6A39B]">
                No Portable AI messages yet. Tap the microphone or type below to talk to IRNIX AI.
              </p>
            ) : (
              aiHistory.map((m) => (
                <div
                  key={m.id}
                  className={`rounded-xl px-3.5 py-2.5 text-xs ${
                    m.role === 'user'
                      ? 'ml-auto max-w-[85%] border border-[#C6A052]/35 bg-[#C6A052]/12 text-[#F4F0E7]'
                      : 'mr-auto max-w-[90%] border border-[#C6A052]/15 bg-[#101112] text-[#F4F0E7]'
                  }`}
                >
                  <div className="mb-1 font-mono text-[10px] text-[#C6A052]">
                    {m.role === 'user' ? 'YOU' : 'IRNIX PORTABLE AI'}
                  </div>
                  <p className="whitespace-pre-wrap">{m.content}</p>
                </div>
              ))
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendPortableAi(promptInput);
            }}
            className="mt-4 flex gap-2"
          >
            <button
              type="button"
              onClick={toggleVoiceInput}
              className={`flex min-h-[46px] min-w-[46px] items-center justify-center rounded-xl border ${
                listening ? 'border-[#34D399] bg-[#34D399]/15 text-[#34D399]' : 'border-[#C6A052]/25 bg-[#080909] text-[#E4C783]'
              }`}
              aria-label="Toggle voice recognition"
            >
              {listening ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4" />}
            </button>
            <input
              value={promptInput}
              onChange={(e) => setPromptInput(e.target.value)}
              placeholder="Ask IRNIX Portable AI…"
              className="min-w-0 flex-1 rounded-xl border border-[#C6A052]/25 bg-[#080909] px-4 py-3 text-sm text-[#F4F0E7] focus:border-[#C6A052] focus:outline-none"
            />
            <button
              type="submit"
              disabled={aiStatus === 'thinking' || !promptInput.trim()}
              className="inline-flex min-h-[46px] items-center gap-1.5 rounded-xl bg-[#C6A052] px-4 py-2 text-xs font-semibold text-[#080909] disabled:opacity-40"
            >
              <Send className="h-4 w-4" />
              <span>Send</span>
            </button>
          </form>
        </div>
      )}

      {/* Sub-Tab 3: Customize Shortcuts + Permissions */}
      {activeSubTab === 'settings' && (
        <div className="mt-6 space-y-6">
          <div className="rounded-2xl border border-[#C6A052]/25 bg-[#101112] p-5">
            <h2 className="font-display text-base font-semibold text-[#F4F0E7]">Customize Quick Actions (10 Shortcuts)</h2>
            <p className="mt-1 text-xs text-[#A6A39B]">Choose which shortcuts appear in your Portable Quick Actions grid.</p>
            <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {shortcuts.map((sc) => (
                <label
                  key={sc.id}
                  className="flex min-h-[44px] cursor-pointer items-center justify-between rounded-lg border border-[#C6A052]/15 bg-[#080909] px-3 py-2 text-xs text-[#F4F0E7]"
                >
                  <span>{sc.label}</span>
                  <input
                    type="checkbox"
                    checked={sc.pinned}
                    onChange={() => togglePinShortcut(sc.id)}
                    className="h-4 w-4 accent-[#C6A052]"
                  />
                </label>
              ))}
            </div>

            <label className="mt-4 block text-xs text-[#A6A39B]">
              Default App Link / Android Intent Target
              <input
                type="text"
                value={linkInput}
                onChange={(e) => setLinkInput(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-[#C6A052]/20 bg-[#080909] px-3 py-2 font-mono text-xs text-[#F4F0E7]"
              />
            </label>
          </div>

          <div className="rounded-2xl border border-[#C6A052]/25 bg-[#101112] p-5">
            <h3 className="font-display text-base font-semibold text-[#F4F0E7]">Browser Permission Snapshot</h3>
            <div className="mt-3 space-y-2">
              {permSummary.map((p) => (
                <div
                  key={p.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#C6A052]/12 bg-[#080909] px-3 py-2 text-xs"
                >
                  <span className="font-mono uppercase text-[#C6A052]">{p.id}</span>
                  <span className={p.supported ? 'text-[#F4F0E7]' : 'text-[#E8A3A3]'}>{p.summary}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
