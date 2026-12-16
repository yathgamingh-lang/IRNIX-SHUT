import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Check,
  ChevronDown,
  Copy,
  Cpu,
  Download,
  FileCode2,
  FolderSearch,
  Globe,
  Laptop,
  Lock,
  Menu,
  Mic,
  Monitor,
  PhoneCall,
  Settings,
  ShieldCheck,
  Smartphone,
  Terminal,
  WifiOff,
  X,
} from 'lucide-react';
import { DEFAULT_DISTRIBUTION_CONFIG } from '../core/defaultSettings';
import { IRNIX_AGENTS } from '../core/intentRouter';
import type { DistributionConfig } from '../core/types';
import { BrandLogo } from './BrandLogo';
import { NeuralCore, type NeuralCoreState } from './NeuralCore';
import { SetupWizardModal } from './SetupWizardModal';
import { OneKeyPortal } from './OneKeyPortal';

interface PublicReleaseArtifact {
  id: string;
  filename: string;
  description: string;
  platform: string;
  kind: string;
  url: string;
  sha256Url: string;
  sha256: string;
  sizeBytes: number;
  verificationMethod: string;
}

interface PublicReleaseManifest {
  product: string;
  channel: string;
  cliVersion: string;
  desktopVersion: string;
  publishedAt: string;
  baseUrl: string;
  githubRepo: string | null;
  architectures: string[];
  artifacts: PublicReleaseArtifact[];
  history: Array<{ version: string; cliVersion: string; releasedAt: string; notes: string }>;
}

export type WebsitePage =
  | 'home'
  | 'features'
  | 'download'
  | 'docs'
  | 'about'
  | 'faq'
  | 'privacy'
  | 'terms'
  | 'onekey';

interface WebsitePortalProps {
  activePage: WebsitePage;
  onNavigate: (page: WebsitePage) => void;
  onLaunchStudio: (initialTab?: string) => void;
}

const FAQ_ITEMS = [
  {
    q: 'What is the difference between IRNIX CAPITAL and IRNIX RIVALRI?',
    a: 'IRNIX CAPITAL is the Windows 10/11 desktop assistant (.exe) and master command hub. IRNIX RIVALRI is the Android 10+ mobile companion (.apk) built in native Kotlin + Jetpack Compose for Mobile AI chat, Live Screen Share (MediaProjection), Remote Accessibility Control, and Smart Call Screening.',
  },
  {
    q: 'How does IRNIX DEVICE CONNECTOR link my PC and Android phone?',
    a: 'Both apps connect securely over WebSockets through your signed-in account. Click LIST AVAILABLE DEVICES on IRNIX CAPITAL, pick your online phone, generate a short-lived XXXX-XXXX pairing code, verify it inside IRNIX RIVALRI, and an authenticated persistent link is saved across restarts.',
  },
  {
    q: 'How do direct EXE and APK downloads work for administrators?',
    a: 'Administrators configure signed HTTPS installer links and SHA-256 digests in Studio -> App Distribution (/api/distribution/config). When no release URL is configured, the Download center honestly displays [ADMIN CONFIGURATION REQUIRED] instead of serving placeholder binaries.',
  },
  {
    q: 'How does IRNIX keep my PC and Android phone secure during automation?',
    a: 'Every action passes through the 5-phase Understand -> Plan -> Permission Check -> Execute -> Result pipeline. Windows actions respect Three-Tier Risk + Emergency Stop, while Android capabilities strictly require explicit OS opt-ins for MediaProjection, AccessibilityService, and ROLE_CALL_SCREENING.',
  },
  {
    q: 'Can IRNIX run offline without paid subscriptions or cloud lock-in?',
    a: 'Yes. Switch to Offline Mode in Studio Settings to route AI tasks to a local Ollama endpoint (such as Llama, Qwen, or Gemma) alongside local Windows speech tools and SQLite storage.',
  },
];

function detectVisitorPlatform(): 'windows' | 'android' | 'other' {
  if (typeof navigator === 'undefined') return 'other';
  const ua = navigator.userAgent.toLowerCase();
  if (ua.includes('android')) return 'android';
  if (ua.includes('win')) return 'windows';
  return 'other';
}

export const WebsitePortal: React.FC<WebsitePortalProps> = ({
  activePage,
  onNavigate,
  onLaunchStudio,
}) => {
  const [wizardOpen, setWizardOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [previewCoreState, setPreviewCoreState] = useState<NeuralCoreState>('speaking');
  const [manifest, setManifest] = useState<PublicReleaseManifest | null>(null);
  const [distConfig, setDistConfig] = useState<DistributionConfig>(DEFAULT_DISTRIBUTION_CONFIG);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [installChannel, setInstallChannel] = useState<'github' | 'server'>('github');
  const [ghOwner, setGhOwner] = useState('yathgamingh-lang');
  const [ghRepo, setGhRepo] = useState('IRNIX-SHUT');

  const visitorPlatform = detectVisitorPlatform();

  const liveOrigin =
    manifest?.baseUrl ||
    (typeof window !== 'undefined' ? window.location.origin : '');
  const cleanOwner = ghOwner.trim().replace(/[^a-zA-Z0-9-]/g, '');
  const cleanRepo = ghRepo.trim().replace(/[^a-zA-Z0-9._-]/g, '') || 'IRNIX-SHUT';
  const effectiveOwner = cleanOwner || 'yathgamingh-lang';
  const githubRawCommand = `irm https://raw.githubusercontent.com/${effectiveOwner}/${cleanRepo}/main/install.ps1 | iex`;
  const githubReleaseCommand = `irm https://github.com/${effectiveOwner}/${cleanRepo}/releases/latest/download/install.ps1 | iex`;
  const serverDirectCommand = `irm ${liveOrigin}/install.ps1 | iex`;
  const oneLineCommand = installChannel === 'github' ? githubRawCommand : serverDirectCommand;

  useEffect(() => {
    if (activePage !== 'download' && activePage !== 'docs' && activePage !== 'home') return;

    fetch('/api/distribution/config')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { config?: DistributionConfig } | null) => {
        if (data?.config) setDistConfig(data.config);
      })
      .catch(() => undefined);

    if (activePage === 'download' || activePage === 'docs') {
      fetch('/api/releases/manifest.json')
        .then((r) => (r.ok ? r.json() : null))
        .then((data: PublicReleaseManifest | null) => {
          if (data) {
            setManifest(data);
            if (data.githubRepo && data.githubRepo.includes('/')) {
              const [o, r] = data.githubRepo.split('/');
              if (o && !ghOwner) setGhOwner(o);
              if (r) setGhRepo(r);
            }
          }
        })
        .catch(() => undefined);
    }
  }, [activePage]);

  const copyOneCommand = async (cmdText = oneLineCommand) => {
    await navigator.clipboard.writeText(cmdText);
    setCopiedCmd(true);
    setTimeout(() => setCopiedCmd(false), 1800);
  };

  const navLinkClass = (page: WebsitePage) =>
    `whitespace-nowrap shrink-0 text-sm font-medium transition-colors ${
      activePage === page
        ? 'text-[#C6A052]'
        : 'text-zinc-300 hover:text-white'
    }`;

  const handleNav = (page: WebsitePage) => {
    onNavigate(page);
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen bg-[#050607] text-zinc-100">
      {/* Top Navigation */}
      <header className="sticky top-0 z-40 border-b border-white/10 bg-[#050607]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-8 px-6 py-3.5">
          <button
            type="button"
            onClick={() => handleNav('home')}
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0 text-left focus-visible:outline-2 focus-visible:outline-[#C6A052]"
          >
            <BrandLogo size={28} />
            <span className="font-display text-lg font-bold tracking-tight text-white">
              IRNIX
            </span>
          </button>

          <nav aria-label="Primary navigation" className="hidden items-center gap-7 md:flex">
            <button type="button" onClick={() => handleNav('features')} className={navLinkClass('features')}>
              Ecosystem
            </button>
            <button type="button" onClick={() => handleNav('download')} className={navLinkClass('download')}>
              Download
            </button>
            <button type="button" onClick={() => handleNav('docs')} className={navLinkClass('docs')}>
              Documentation
            </button>
            <button type="button" onClick={() => handleNav('about')} className={navLinkClass('about')}>
              About
            </button>
            <button type="button" onClick={() => handleNav('faq')} className={navLinkClass('faq')}>
              FAQ
            </button>
            <button type="button" onClick={() => handleNav('onekey')} className={navLinkClass('onekey')}>
              ONEKEY
            </button>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onLaunchStudio('connector')}
              className="hidden whitespace-nowrap shrink-0 rounded-lg border border-white/15 bg-[#0b0e12] px-3.5 py-2 text-xs font-medium text-zinc-200 transition-colors hover:border-[#C6A052]/50 hover:text-[#C6A052] lg:inline-flex lg:items-center lg:gap-1.5"
            >
              <Smartphone className="h-3.5 w-3.5 text-[#C6A052]" />
              <span>Device Connector</span>
            </button>
            <button
              type="button"
              onClick={() => onLaunchStudio('overview')}
              className="hidden whitespace-nowrap shrink-0 rounded-lg bg-[#C6A052] px-4 py-2 text-xs font-semibold text-[#050607] transition-all hover:brightness-110 sm:inline-flex sm:items-center sm:gap-2"
            >
              <span>Open Studio</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle navigation menu"
              className="rounded-lg border border-white/15 p-2 text-zinc-200 md:hidden"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="border-t border-white/10 bg-[#0b0e12] px-6 py-4 md:hidden">
            <div className="flex flex-col gap-3">
              {(['home', 'features', 'download', 'docs', 'about', 'faq', 'onekey'] as WebsitePage[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => handleNav(p)}
                  className="py-1 text-left text-sm font-medium capitalize text-zinc-200 hover:text-[#C6A052]"
                >
                  {p === 'docs' ? 'Documentation' : p === 'features' ? 'Ecosystem' : p === 'onekey' ? 'IRNIX ONEKEY' : p}
                </button>
              ))}
              <button
                type="button"
                onClick={() => onLaunchStudio('overview')}
                className="mt-2 rounded-lg bg-[#C6A052] px-4 py-2.5 text-center text-sm font-semibold text-[#050607]"
              >
                Open Studio
              </button>
            </div>
          </div>
        )}
      </header>

      <main>
        {activePage === 'home' && (
          <>
            {/* Hero Section */}
            <section className="irnix-grid-bg relative overflow-hidden border-b border-white/10">
              <div className="mx-auto grid max-w-7xl grid-cols-1 items-center gap-12 px-6 py-16 lg:grid-cols-12 lg:py-24">
                <div className="lg:col-span-6">
                  <p className="font-mono text-xs font-medium tracking-wider uppercase text-[#C6A052]">
                    IRNIX SHUT · EXECUTIVE AI ECOSYSTEM
                  </p>
                  <h1
                    style={{ textWrap: 'balance' }}
                    className="mt-4 font-display text-4xl font-bold tracking-tight text-white sm:text-5xl lg:text-6xl"
                  >
                    One Command Center. Two Precision Platforms.
                  </h1>
                  <p className="mt-5 max-w-xl text-base leading-relaxed text-zinc-300">
                    Run <strong className="text-white">IRNIX CAPITAL</strong> on Windows 10/11 and <strong className="text-white">IRNIX RIVALRI</strong> on Android 10+. A unified command experience for Windows and Android. Securely connect your devices, orchestrate AI workflows, manage permissions, and operate your digital workspace from one premium control layer.
                  </p>

                  <div className="mt-8 flex flex-wrap items-center gap-4">
                    <button
                      type="button"
                      onClick={() => handleNav('download')}
                      className="inline-flex items-center gap-2.5 rounded-lg bg-[#C6A052] px-6 py-3 text-sm font-semibold text-[#050607] transition-all hover:brightness-110"
                    >
                      <Download className="h-4 w-4" />
                      <span>Download CAPITAL &amp; RIVALRI</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onLaunchStudio('overview')}
                      className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-[#0b0e12] px-5 py-3 text-sm font-medium text-zinc-100 transition-colors hover:border-[#C6A052]/50 hover:text-[#C6A052]"
                    >
                      <span>Launch Command Studio</span>
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="mt-8 flex flex-wrap items-center gap-x-4 gap-y-2 font-mono text-xs text-zinc-400">
                    <span>IRNIX CAPITAL (.exe)</span>
                    <span aria-hidden="true">/</span>
                    <span>IRNIX RIVALRI (.apk)</span>
                    <span aria-hidden="true">/</span>
                    <span className="text-rose-400">SECURE EXECUTION · AUDIT TRAIL</span>
                  </div>
                </div>

                {/* Live Interactive Neural-Core Stage */}
                <div className="lg:col-span-6">
                  <div className="irnix-glow-border overflow-hidden rounded-xl border border-white/15 bg-[#0b0e12]">
                    <div className="flex items-center justify-between border-b border-white/10 bg-[#080a0d] px-5 py-3">
                      <div className="font-mono text-xs text-zinc-300">
                        <span className="text-white">IRNIX NEURAL-CORE</span>
                        <span className="mx-2 text-zinc-600">/</span>
                        <span className="text-[#C6A052]">LIVE CANVAS ENGINE</span>
                      </div>
                      <span className="font-mono text-[11px] uppercase text-zinc-400">
                        {previewCoreState}
                      </span>
                    </div>

                    <div className="flex flex-col items-center justify-center bg-[#050607] px-6 py-6">
                      <NeuralCore
                        state={previewCoreState}
                        size={260}
                        onInteract={() =>
                          setPreviewCoreState((prev) => (prev === 'listening' ? 'executing' : 'listening'))
                        }
                      />
                      <div className="mt-4 flex flex-wrap items-center justify-center gap-1.5">
                        {(['idle', 'listening', 'thinking', 'speaking', 'executing', 'success', 'error'] as NeuralCoreState[]).map((st) => (
                          <button
                            key={st}
                            type="button"
                            onClick={() => setPreviewCoreState(st)}
                            className={`rounded border px-2 py-0.5 font-mono text-[10px] uppercase transition-colors ${
                              previewCoreState === st
                                ? st === 'error'
                                  ? 'border-[#e11d48]/70 bg-[#e11d48]/20 text-rose-200'
                                  : 'border-[#C6A052]/50 bg-[#C6A052]/15 text-[#C6A052]'
                                : 'border-white/10 bg-[#0b0e12] text-zinc-400 hover:text-white'
                            }`}
                          >
                            {st}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center justify-between border-t border-white/10 bg-[#080a0d] px-5 py-3">
                      <div className="text-xs text-zinc-400">
                        Understand · Plan · Permission Check · Execute · Result
                      </div>
                      <button
                        type="button"
                        onClick={() => onLaunchStudio('connector')}
                        className="whitespace-nowrap rounded-md border border-[#C6A052]/35 bg-[#C6A052]/10 px-3 py-1.5 text-xs font-semibold text-[#C6A052] hover:bg-[#C6A052]/20"
                      >
                        Pair Devices
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* Two Official Products Split Showcase */}
            <section className="mx-auto max-w-7xl px-6 py-20">
              <div className="max-w-2xl">
                <p className="font-mono text-xs font-medium uppercase text-[#C6A052]">
                  01. Official IRNIX Products
                </p>
                <h2 className="mt-2 font-display text-3xl font-bold text-white">
                  Built Separately for Windows PC &amp; Android. United in Real Time.
                </h2>
              </div>

              <div className="mt-10 grid grid-cols-1 gap-6 lg:grid-cols-2">
                {/* Product 1: IRNIX CAPITAL */}
                <div className="flex flex-col justify-between rounded-xl border border-white/15 bg-[#0b0e12] p-7">
                  <div>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <Laptop className="h-5 w-5 text-[#C6A052]" />
                        <span className="font-mono text-xs font-semibold uppercase text-[#C6A052]">
                          Product 1 · Windows Desktop (.exe)
                        </span>
                      </div>
                      <span className="font-mono text-xs text-zinc-500">v{distConfig.capitalVersion}</span>
                    </div>
                    <h3 className="mt-3 font-display text-2xl font-bold text-white">
                      IRNIX CAPITAL
                    </h3>
                    <p className="mt-2 text-sm leading-relaxed text-zinc-400">
                      Main Windows PC AI command center featuring multi-agent orchestration, local Ollama offline fallback, Windows DPAPI credential storage, live Android screen monitoring, and terminal CLI (<code className="font-mono text-zinc-200">irnix</code> / <code className="font-mono text-zinc-200">agy</code>).
                    </p>
                    <ul className="mt-5 space-y-2 border-t border-white/10 pt-4 text-xs text-zinc-300">
                      <li>· Host &amp; pair Android phones via XXXX-XXXX verification</li>
                      <li>· Watch explicit live MediaProjection screen streams &amp; issue NL mobile commands</li>
                      <li>· Run Code Builder, Agent Factory, Office Mode &amp; Windows automation</li>
                    </ul>
                  </div>
                  <div className="mt-6 flex flex-wrap gap-3">
                    <button
                      type="button"
                      onClick={() => handleNav('download')}
                      className="inline-flex items-center gap-2 rounded-lg bg-[#C6A052] px-4 py-2.5 text-xs font-semibold text-[#050607] hover:brightness-110"
                    >
                      <Download className="h-4 w-4" />
                      <span>Get IRNIX CAPITAL</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setWizardOpen(true)}
                      className="rounded-lg border border-white/15 bg-[#050607] px-4 py-2.5 text-xs font-medium text-zinc-300 hover:border-white/30"
                    >
                      Setup Guide
                    </button>
                  </div>
                </div>

                {/* Product 2: IRNIX RIVALRI */}
                <div className="flex flex-col justify-between rounded-xl border border-white/15 bg-[#0b0e12] p-7">
                  <div>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <Smartphone className="h-5 w-5 text-[#C6A052]" />
                        <span className="font-mono text-xs font-semibold uppercase text-[#C6A052]">
                          Product 2 · Android Mobile (.apk)
                        </span>
                      </div>
                      <span className="font-mono text-xs text-zinc-500">v{distConfig.rivalriVersion}</span>
                    </div>
                    <h3 className="mt-3 font-display text-2xl font-bold text-white">
                      IRNIX RIVALRI
                    </h3>
                    <p className="mt-2 text-sm leading-relaxed text-zinc-400">
                      Native Kotlin + Jetpack Compose + Material 3 Android companion with voice/text AI chat, persistent WebSocket device connector, Foreground <code className="font-mono text-zinc-200">MediaProjection</code> screen stream, explicit <code className="font-mono text-zinc-200">AccessibilityService</code> actions, and Smart Call Screening.
                    </p>
                    <ul className="mt-5 space-y-2 border-t border-white/10 pt-4 text-xs text-zinc-300">
                      <li>· Always-visible Stop Sharing notification when streaming screen to PC</li>
                      <li>· Android 10+ <code className="font-mono text-zinc-200">CallScreeningService</code> for verified caller block/allow rules</li>
                      <li>· Interactive Compose Neural-Core synchronized to voice &amp; remote execution</li>
                    </ul>
                  </div>
                  <div className="mt-6 flex flex-wrap gap-3">
                    <button
                      type="button"
                      onClick={() => handleNav('download')}
                      className="inline-flex items-center gap-2 rounded-lg border border-[#C6A052]/50 bg-[#C6A052]/10 px-4 py-2.5 text-xs font-semibold text-[#C6A052] hover:bg-[#C6A052]/20"
                    >
                      <Download className="h-4 w-4" />
                      <span>Get IRNIX RIVALRI (.apk)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onLaunchStudio('calls')}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#050607] px-4 py-2.5 text-xs font-medium text-zinc-300 hover:border-white/30"
                    >
                      <PhoneCall className="h-3.5 w-3.5 text-[#e11d48]" />
                      <span>Smart Call Control</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Asymmetric Architecture Bento */}
              <div className="mt-8 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl border border-white/10 bg-[#0b0e12] p-5">
                  <Terminal className="h-5 w-5 text-[#C6A052]" />
                  <h3 className="mt-3 font-display text-base font-semibold text-white">
                    Device Connector (WS)
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
                    Connect over internet WebSockets when signed into the same account with CSPRNG XXXX-XXXX verification.
                  </p>
                </div>
                <div className="rounded-xl border border-white/10 bg-[#0b0e12] p-5">
                  <Monitor className="h-5 w-5 text-[#C6A052]" />
                  <h3 className="mt-3 font-display text-base font-semibold text-white">
                    Live Screen Projection
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
                    Adaptive FPS/resolution MediaProjection stream with mandatory user consent and persistent stop indicator.
                  </p>
                </div>
                <div className="rounded-xl border border-white/10 bg-[#0b0e12] p-5">
                  <PhoneCall className="h-5 w-5 text-[#e11d48]" />
                  <h3 className="mt-3 font-display text-base font-semibold text-white">
                    Smart Call Control
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
                    Define natural language rules synced to Android CallScreeningService with transparent OEM limitations.
                  </p>
                </div>
                <div className="rounded-xl border border-white/10 bg-[#0b0e12] p-5">
                  <ShieldCheck className="h-5 w-5 text-[#C6A052]" />
                  <h3 className="mt-3 font-display text-base font-semibold text-white">
                    Permission-Gated Core
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
                    No fake host execution, no hardcoded passwords, and instant Emergency Stop across desktop &amp; mobile links.
                  </p>
                </div>
              </div>
            </section>

            {/* System Requirements & Installation Workflow */}
            <section className="border-y border-white/10 bg-[#080a0d]">
              <div className="mx-auto grid max-w-7xl grid-cols-1 gap-12 px-6 py-20 lg:grid-cols-12">
                <div className="lg:col-span-5">
                  <p className="font-mono text-xs font-medium uppercase text-[#C6A052]">
                    02. Platform Requirements
                  </p>
                  <h2 className="mt-2 font-display text-3xl font-bold text-white">
                    Windows 10/11 &amp; Android 10+
                  </h2>
                  <p className="mt-3 text-sm leading-relaxed text-zinc-400">
                    Engineered cleanly for native workstation and smartphone execution without bloating battery or RAM.
                  </p>
                  <dl className="mt-8 space-y-4 border-t border-white/10 pt-6 text-sm">
                    <div className="flex justify-between gap-4 border-b border-white/10 pb-3">
                      <dt className="text-zinc-400">IRNIX CAPITAL</dt>
                      <dd className="font-mono text-white">Windows 10 / 11 (64-bit)</dd>
                    </div>
                    <div className="flex justify-between gap-4 border-b border-white/10 pb-3">
                      <dt className="text-zinc-400">IRNIX RIVALRI</dt>
                      <dd className="font-mono text-white">Android 10+ (API 29–35)</dd>
                    </div>
                    <div className="flex justify-between gap-4 border-b border-white/10 pb-3">
                      <dt className="text-zinc-400">Relay Transport</dt>
                      <dd className="font-mono text-white">TLS WebSockets + Optional LAN</dd>
                    </div>
                    <div className="flex justify-between gap-4">
                      <dt className="text-zinc-400">Offline Inference</dt>
                      <dd className="font-mono text-white">Ollama (localhost:11434)</dd>
                    </div>
                  </dl>
                </div>

                <div className="lg:col-span-7">
                  <p className="font-mono text-xs font-medium uppercase text-[#C6A052]">
                    03. Pairing Workflow
                  </p>
                  <h2 className="mt-2 font-display text-3xl font-bold text-white">
                    Connect PC &amp; Phone in 4 Steps
                  </h2>
                  <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2">
                    {[
                      {
                        step: 'Step 01',
                        title: 'Sign Into Same Account',
                        desc: 'Authenticate both IRNIX CAPITAL (Windows/Web) and IRNIX RIVALRI (Android) with your account.',
                      },
                      {
                        step: 'Step 02',
                        title: 'LIST AVAILABLE DEVICES',
                        desc: 'Open Device Connector in IRNIX CAPITAL and click LIST AVAILABLE DEVICES to discover online phones.',
                      },
                      {
                        step: 'Step 03',
                        title: 'Verify XXXX-XXXX Code',
                        desc: 'Enter the short-lived CSPRNG pairing code displayed on PC inside IRNIX RIVALRI to mint an HMAC token.',
                      },
                      {
                        step: 'Step 04',
                        title: 'DEVICE CONNECTED',
                        desc: 'Stream screen, control UI remotely via AccessibilityService, or manage Call Screening rules.',
                      },
                    ].map((item) => (
                      <div
                        key={item.step}
                        className="rounded-xl border border-white/10 bg-[#0b0e12] p-5"
                      >
                        <div className="font-mono text-xs text-[#C6A052]">{item.step}</div>
                        <h3 className="mt-2 font-display text-base font-semibold text-white">
                          {item.title}
                        </h3>
                        <p className="mt-2 text-xs leading-relaxed text-zinc-400">{item.desc}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </section>

            {/* FAQ Preview */}
            <section className="mx-auto max-w-4xl px-6 py-20">
              <div className="text-center">
                <p className="font-mono text-xs font-medium uppercase text-[#C6A052]">Common Questions</p>
                <h2 className="mt-2 font-display text-3xl font-bold text-white">
                  Frequently Asked Questions
                </h2>
              </div>
              <div className="mt-10 divide-y divide-white/10 rounded-xl border border-white/15 bg-[#0b0e12]">
                {FAQ_ITEMS.map((item, idx) => (
                  <div key={item.q} className="p-5">
                    <button
                      type="button"
                      aria-expanded={openFaq === idx}
                      onClick={() => setOpenFaq(openFaq === idx ? null : idx)}
                      className="flex w-full items-center justify-between gap-4 text-left"
                    >
                      <span className="font-display text-sm font-semibold text-white sm:text-base">
                        {item.q}
                      </span>
                      <ChevronDown
                        className={`h-4 w-4 shrink-0 text-[#C6A052] transition-transform ${
                          openFaq === idx ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                    {openFaq === idx && (
                      <p className="mt-3 text-sm leading-relaxed text-zinc-400">{item.a}</p>
                    )}
                  </div>
                ))}
              </div>
            </section>
          </>
        )}

        {activePage === 'features' && (
          <section className="mx-auto max-w-7xl px-6 py-16">
            <div className="max-w-3xl">
              <p className="font-mono text-xs font-medium uppercase text-[#C6A052]">
                Capabilities &amp; Multi-Agent Architecture
              </p>
              <h1 className="mt-3 font-display text-4xl font-bold text-white">
                Eleven Specialist Agents Under One Command Core
              </h1>
              <p className="mt-4 text-base leading-relaxed text-zinc-300">
                IRNIX routes voice, desktop, and mobile directives through Understand → Plan → Permission Check → Execute → Result while keeping sensitive capabilities explicitly gated.
              </p>
            </div>

            <div className="mt-12 grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
              {IRNIX_AGENTS.map((agent) => (
                <div
                  key={agent.id}
                  className="flex flex-col justify-between rounded-xl border border-white/10 bg-[#0b0e12] p-6"
                >
                  <div>
                    <div className="flex items-center justify-between text-xs text-zinc-400">
                      <span className="font-mono font-medium text-[#C6A052]">{agent.shortTitle}</span>
                      <span>Default {agent.defaultRisk} Risk</span>
                    </div>
                    <h2 className="mt-2 font-display text-lg font-semibold text-white">{agent.name}</h2>
                    <p className="mt-2 text-sm leading-relaxed text-zinc-400">{agent.description}</p>
                  </div>
                  <div className="mt-5 border-t border-white/10 pt-3 text-xs text-zinc-300">
                    {agent.capabilities.join(' · ')}
                  </div>
                </div>
              ))}
            </div>

            <section className="mt-16 rounded-2xl border border-[#C6A052]/20 bg-gradient-to-br from-[#0b1512] via-[#090d10] to-[#0b0e12] p-7 md:p-10">
              <div className="flex flex-wrap items-center gap-3">
                <span className="rounded-full border border-[#C6A052]/30 bg-[#C6A052]/10 px-3 py-1 font-mono text-[11px] uppercase tracking-wider text-[#C6A052]">
                  Windows 10/11 · x64 only
                </span>
                <span className="rounded-full border border-amber-400/30 bg-amber-400/10 px-3 py-1 font-mono text-[11px] uppercase tracking-wider text-amber-200">
                  In development
                </span>
              </div>
              <div className="mt-5 grid gap-8 lg:grid-cols-2 lg:items-start">
                <div>
                  <p className="font-mono text-xs uppercase tracking-wider text-[#C6A052]">IRNIX SHUT · New Windows product</p>
                  <h2 className="mt-3 font-display text-3xl font-bold text-white md:text-4xl">IRNIX OS</h2>
                  <p className="mt-4 text-sm leading-relaxed text-zinc-300">
                    A Windows desktop customization and productivity layer built on top of Windows 10/11. IRNIX OS does not replace Windows, install a Linux distribution, or provide a separate operating-system image.
                  </p>
                  <p className="mt-4 text-sm leading-relaxed text-zinc-400">
                    The existing IRNIX terminal remains the command interface. Use <code className="rounded bg-black/40 px-1.5 py-0.5 font-mono text-[#C6A052]">/os check</code> for a read-only hardware preflight. The Genesis Control Center prototype also supports local preference backup/restore and read-only detection and launch of existing Windhawk and Rainmeter installations; it does not apply Windows shell changes or install third-party mods.
                  </p>
                  <p className="mt-3 text-sm leading-relaxed text-zinc-400">
                    Installation will remain unavailable until a signed, integrity-verified Windows installer, persistent production storage, and the account-bound coupon activation flow are deployed and tested.
                  </p>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-white/10 bg-black/25 p-4">
                    <h3 className="font-semibold text-white">IRNIX Shell</h3>
                    <p className="mt-2 text-xs leading-relaxed text-zinc-400">Dock and taskbar, launcher, window layouts, workspaces, multi-monitor support, themes, wallpapers and widgets.</p>
                    <p className="mt-3 font-mono text-[10px] uppercase text-amber-200">Planned module</p>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-black/25 p-4">
                    <h3 className="font-semibold text-white">IRNIX TE</h3>
                    <p className="mt-2 text-xs leading-relaxed text-zinc-400">Windhawk-based mod management with compatibility checks, logs, safe mode and rollback.</p>
                    <p className="mt-3 font-mono text-[10px] uppercase text-amber-200">Integration planned</p>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-black/25 p-4">
                    <h3 className="font-semibold text-white">IRNIX Rainmeter</h3>
                    <p className="mt-2 text-xs leading-relaxed text-zinc-400">Manage Rainmeter skins, imports, activation, positioning, refresh and removal.</p>
                    <p className="mt-3 font-mono text-[10px] uppercase text-amber-200">Integration planned</p>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-black/25 p-4">
                    <h3 className="font-semibold text-white">IRNIX OS Hub</h3>
                    <p className="mt-2 text-xs leading-relaxed text-zinc-400">Compatibility, profiles, backups, updates, permissions, audit logs and recovery controls.</p>
                    <p className="mt-3 font-mono text-[10px] uppercase text-amber-200">Planned module</p>
                  </div>
                </div>
              </div>
              <div className="mt-8 border-t border-white/10 pt-6">
                <h3 className="font-display text-lg font-semibold text-white">Initial compatibility targets</h3>
                <div className="mt-3 grid gap-3 text-xs text-zinc-300 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-lg bg-black/25 p-3"><span className="block text-zinc-500">Platform</span><strong className="mt-1 block text-white">Windows 10 / 11</strong></div>
                  <div className="rounded-lg bg-black/25 p-3"><span className="block text-zinc-500">Architecture</span><strong className="mt-1 block text-white">64-bit x86</strong></div>
                  <div className="rounded-lg bg-black/25 p-3"><span className="block text-zinc-500">Memory</span><strong className="mt-1 block text-white">4 GB minimum · 8 GB recommended</strong></div>
                  <div className="rounded-lg bg-black/25 p-3"><span className="block text-zinc-500">System drive</span><strong className="mt-1 block text-white">10 GB free space target</strong></div>
                </div>
                <p className="mt-4 text-xs leading-relaxed text-zinc-500">
                  No OS installer, versioned release, coupon redemption, or download is being advertised as available yet. The release page will be enabled only after signed artifacts, SHA-256 verification, backup/rollback, and server-side activation are implemented and tested.
                </p>
              </div>
            </section>

            <div className="mt-12 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-white/15 bg-[#0b0e12] p-6">
              <div>
                <h3 className="font-display text-lg font-semibold text-white">
                  Test live multi-agent routing and Device Connector in Studio
                </h3>
                <p className="mt-1 text-sm text-zinc-400">
                  Pair devices, build custom agents, and audit every execution step.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onLaunchStudio('agents')}
                className="rounded-lg bg-[#C6A052] px-5 py-2.5 text-sm font-semibold text-[#050607] hover:brightness-110"
              >
                Open Agents Studio
              </button>
            </div>
          </section>
        )}

        {activePage === 'download' && (
          <section className="mx-auto max-w-6xl px-6 py-16">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="max-w-3xl">
                <p className="font-mono text-xs font-medium uppercase text-[#C6A052]">
                  Official IRNIX Distribution Center
                </p>
                <h1 className="mt-3 font-display text-4xl font-bold text-white">
                  Download IRNIX CAPITAL &amp; IRNIX RIVALRI
                </h1>
                <p className="mt-3 text-base leading-relaxed text-zinc-300">
                  Direct EXE and APK links are governed by Administrator Release Settings with SHA-256 verification. Never guess or fabricate installer links—unconfigured releases explicitly prompt admin configuration.
                </p>
              </div>
              <div className="rounded-lg border border-white/10 bg-[#0b0e12] px-3.5 py-2 font-mono text-xs text-zinc-400">
                Detected OS:{' '}
                <span className="text-[#C6A052] uppercase">{visitorPlatform}</span>
              </div>
            </div>

            {/* Official Two-Product Direct Distribution Cards */}
            <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-2">
              {/* IRNIX CAPITAL (.exe) */}
              <div
                className={`flex flex-col justify-between rounded-xl border bg-[#0b0e12] p-7 ${
                  visitorPlatform === 'windows' ? 'border-[#C6A052]/50' : 'border-white/15'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="inline-flex items-center gap-2 font-mono font-semibold uppercase text-[#C6A052]">
                      <Laptop className="h-4 w-4" />
                      IRNIX CAPITAL · Windows (.exe)
                    </span>
                    <span className="font-mono text-zinc-400">v{distConfig.capitalVersion}</span>
                  </div>
                  <h2 className="mt-3 font-display text-2xl font-bold text-white">
                    Windows Desktop Application
                  </h2>
                  <p className="mt-2 text-sm leading-relaxed text-zinc-400">
                    {distConfig.capitalReleaseNotes}
                  </p>
                  {distConfig.capitalSizeLabel && (
                    <div className="mt-3 font-mono text-xs text-zinc-400">
                      Package Size: {distConfig.capitalSizeLabel}
                    </div>
                  )}
                  {distConfig.capitalSha256 && (
                    <div className="mt-2 rounded border border-white/10 bg-[#050607] p-2 font-mono text-[11px] break-all text-zinc-400">
                      SHA-256: <span className="text-zinc-200">{distConfig.capitalSha256}</span>
                    </div>
                  )}
                </div>

                <div className="mt-6 space-y-3">
                  {distConfig.capitalExeUrl ? (
                    <a
                      href={distConfig.capitalExeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#C6A052] px-5 py-3 text-sm font-semibold text-[#050607] hover:brightness-110"
                    >
                      <Download className="h-4 w-4" />
                      <span>Download IRNIX CAPITAL (.exe)</span>
                    </a>
                  ) : (
                    <div className="space-y-2.5 rounded-lg border border-[#e11d48]/40 bg-[#e11d48]/10 p-3.5 text-xs">
                      <div className="font-mono font-bold text-rose-200">
                        [ADMIN CONFIGURATION REQUIRED]
                      </div>
                      <p className="text-zinc-300">
                        No signed Windows EXE download URL is configured yet. Set an HTTPS release URL inside Studio App Distribution settings.
                      </p>
                      <button
                        type="button"
                        onClick={() => onLaunchStudio('distribution')}
                        className="inline-flex items-center gap-1.5 rounded border border-white/20 bg-[#050607] px-3 py-1.5 text-xs font-medium text-white hover:border-[#C6A052]/50"
                      >
                        <Settings className="h-3.5 w-3.5 text-[#C6A052]" />
                        <span>Configure EXE URL</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* IRNIX RIVALRI (.apk) */}
              <div
                className={`flex flex-col justify-between rounded-xl border bg-[#0b0e12] p-7 ${
                  visitorPlatform === 'android' ? 'border-[#C6A052]/50' : 'border-white/15'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="inline-flex items-center gap-2 font-mono font-semibold uppercase text-[#C6A052]">
                      <Smartphone className="h-4 w-4" />
                      IRNIX RIVALRI · Android (.apk)
                    </span>
                    <span className="font-mono text-zinc-400">v{distConfig.rivalriVersion}</span>
                  </div>
                  <h2 className="mt-3 font-display text-2xl font-bold text-white">
                    Android Mobile Companion
                  </h2>
                  <p className="mt-2 text-sm leading-relaxed text-zinc-400">
                    {distConfig.rivalriReleaseNotes}
                  </p>
                  {distConfig.rivalriSizeLabel && (
                    <div className="mt-3 font-mono text-xs text-zinc-400">
                      Package Size: {distConfig.rivalriSizeLabel}
                    </div>
                  )}
                  {distConfig.rivalriSha256 && (
                    <div className="mt-2 rounded border border-white/10 bg-[#050607] p-2 font-mono text-[11px] break-all text-zinc-400">
                      SHA-256: <span className="text-zinc-200">{distConfig.rivalriSha256}</span>
                    </div>
                  )}
                </div>

                <div className="mt-6 space-y-3">
                  {distConfig.rivalriApkUrl ? (
                    <a
                      href={distConfig.rivalriApkUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#C6A052] px-5 py-3 text-sm font-semibold text-[#050607] hover:brightness-110"
                    >
                      <Download className="h-4 w-4" />
                      <span>Download IRNIX RIVALRI (.apk)</span>
                    </a>
                  ) : (
                    <div className="space-y-2.5 rounded-lg border border-[#e11d48]/40 bg-[#e11d48]/10 p-3.5 text-xs">
                      <div className="font-mono font-bold text-rose-200">
                        [ADMIN CONFIGURATION REQUIRED]
                      </div>
                      <p className="text-zinc-300">
                        No verified Android APK download URL is configured yet. Set an HTTPS APK release URL inside Studio App Distribution settings.
                      </p>
                      <button
                        type="button"
                        onClick={() => onLaunchStudio('distribution')}
                        className="inline-flex items-center gap-1.5 rounded border border-white/20 bg-[#050607] px-3 py-1.5 text-xs font-medium text-white hover:border-[#C6A052]/50"
                      >
                        <Settings className="h-3.5 w-3.5 text-[#C6A052]" />
                        <span>Configure APK URL</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* One-Command Global PowerShell Installer Panel */}
            <div className="mt-8 rounded-xl border border-white/15 bg-[#0b0e12] p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Terminal className="h-5 w-5 text-[#C6A052]" />
                  <div>
                    <h2 className="font-display text-lg font-bold text-white">
                      Global One-Command PowerShell Installer
                    </h2>
                    <p className="text-xs text-zinc-400">
                      Registers global <code className="font-mono text-[#C6A052]">irnix</code> &amp; <code className="font-mono text-[#C6A052]">agy</code> CLI commands for Windows PowerShell &amp; CMD.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex rounded-lg border border-white/15 bg-[#050607] p-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setInstallChannel('github')}
                      className={`rounded-md px-3 py-1 font-medium transition-colors ${
                        installChannel === 'github'
                          ? 'bg-[#C6A052] text-[#050607]'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      GitHub Releases
                    </button>
                    <button
                      type="button"
                      onClick={() => setInstallChannel('server')}
                      className={`rounded-md px-3 py-1 font-medium transition-colors ${
                        installChannel === 'server'
                          ? 'bg-[#C6A052] text-[#050607]'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      Direct Host
                    </button>
                  </div>
                  <a
                    href="/install.ps1"
                    download="install.ps1"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#050607] px-3 py-1.5 text-xs font-medium text-[#C6A052] hover:border-[#C6A052]/50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Inspect install.ps1</span>
                  </a>
                </div>
              </div>

              {installChannel === 'github' && (
                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="gh-owner-input" className="block text-[11px] font-medium text-zinc-400">
                      Your GitHub Username / Organization
                    </label>
                    <input
                      id="gh-owner-input"
                      type="text"
                      value={ghOwner}
                      onChange={(e) => setGhOwner(e.target.value)}
                      placeholder="e.g. alex-dev"
                      className="mt-1 w-full rounded-lg border border-white/15 bg-[#050607] px-3 py-1.5 font-mono text-xs text-white placeholder:text-zinc-600"
                    />
                  </div>
                  <div>
                    <label htmlFor="gh-repo-input" className="block text-[11px] font-medium text-zinc-400">
                      GitHub Repository Name
                    </label>
                    <input
                      id="gh-repo-input"
                      type="text"
                      value={ghRepo}
                      onChange={(e) => setGhRepo(e.target.value)}
                      placeholder="IRNIX-SHUT"
                      className="mt-1 w-full rounded-lg border border-white/15 bg-[#050607] px-3 py-1.5 font-mono text-xs text-white placeholder:text-zinc-600"
                    />
                  </div>
                </div>
              )}

              <div className="mt-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-white/15 bg-[#050607] px-4 py-3">
                  <code className="overflow-x-auto font-mono text-sm text-[#C6A052]">
                    {oneLineCommand}
                  </code>
                  <button
                    type="button"
                    onClick={() => copyOneCommand(oneLineCommand)}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-[#C6A052] px-3 py-1.5 text-xs font-semibold text-[#050607] hover:brightness-110"
                  >
                    {copiedCmd ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copiedCmd ? 'Copied' : 'Copy Command'}</span>
                  </button>
                </div>

                {installChannel === 'github' && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-white/10 bg-[#050607] px-4 py-2.5">
                    <div className="min-w-0">
                      <div className="text-[11px] text-zinc-500">Or directly from latest GitHub Release asset:</div>
                      <code className="block overflow-x-auto font-mono text-xs text-zinc-300">
                        {githubReleaseCommand}
                      </code>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyOneCommand(githubReleaseCommand)}
                      className="inline-flex shrink-0 items-center gap-1 rounded border border-white/15 px-2.5 py-1 text-[11px] font-medium text-[#C6A052] hover:border-[#C6A052]/50"
                    >
                      <Copy className="h-3 w-3" />
                      <span>Copy Release</span>
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Source Bundles & Script Archives */}
            <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-2">
              <div className="flex flex-col justify-between rounded-xl border border-white/15 bg-[#0b0e12] p-7">
                <div>
                  <div className="flex items-center justify-between text-xs text-[#C6A052]">
                    <span className="font-mono font-semibold">Desktop + Android Source Bundles</span>
                    <span className="font-mono">Windows &amp; Android</span>
                  </div>
                  <h2 className="mt-3 font-display text-2xl font-bold text-white">
                    Self-Build Setup &amp; Source Bundles
                  </h2>
                  <p className="mt-2 text-sm leading-relaxed text-zinc-400">
                    Complete Windows Electron source, Kotlin Android Studio project (<code className="font-mono text-zinc-200">android-app/</code>), PowerShell installer, and CI workflows.
                  </p>
                </div>
                <div className="mt-6 space-y-3">
                  <a
                    href="/api/download/windows-installer"
                    download="IRNIX-SHUT-Windows-Setup-2.0.0.zip"
                    className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#C6A052]/50 bg-[#C6A052]/10 px-5 py-3 text-sm font-semibold text-[#C6A052] transition-colors hover:bg-[#C6A052]/20"
                  >
                    <Download className="h-4 w-4" />
                    <span>Download Windows Setup Bundle (.zip)</span>
                  </a>
                  <a
                    href="/api/download/source-zip"
                    download="IRNIX-SHUT-Source.zip"
                    className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/15 bg-[#050607] px-4 py-2.5 text-xs font-medium text-zinc-200 hover:border-[#C6A052]/40"
                  >
                    <FileCode2 className="h-4 w-4 text-[#C6A052]" />
                    <span>Download Complete Multi-Platform Source (.zip)</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => setWizardOpen(true)}
                    className="w-full rounded-lg border border-white/10 bg-[#050607] px-4 py-2 text-xs font-medium text-zinc-300 hover:border-white/25"
                  >
                    Preview Installation Wizard
                  </button>
                </div>
              </div>

              <div className="flex flex-col justify-between rounded-xl border border-white/15 bg-[#0b0e12] p-7">
                <div>
                  <div className="flex items-center justify-between text-xs text-zinc-400">
                    <span className="font-mono font-semibold text-zinc-200">Portable &amp; Terminal CLI Scripts</span>
                    <span className="font-mono">x64 + CLI</span>
                  </div>
                  <h2 className="mt-3 font-display text-2xl font-bold text-white">
                    Portable Edition &amp; CLI Installers
                  </h2>
                  <p className="mt-2 text-sm leading-relaxed text-zinc-400">
                    Portable USB runtime and standalone PowerShell scripts registering global <code className="font-mono text-zinc-200">irnix</code> and <code className="font-mono text-zinc-200">agy</code> commands with two-terminal pairing.
                  </p>
                </div>
                <div className="mt-6 space-y-3">
                  <a
                    href="/api/download/windows-portable"
                    download="IRNIX-SHUT-Windows-Portable-2.0.0.zip"
                    className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/20 bg-[#10141a] px-5 py-3 text-sm font-semibold text-zinc-100 transition-colors hover:border-[#C6A052]/40"
                  >
                    <Laptop className="h-4 w-4 text-[#C6A052]" />
                    <span>Download Portable Edition (.zip)</span>
                  </a>
                  <a
                    href="/api/download/setup-script"
                    download="IRNIX-SHUT-Setup.ps1"
                    className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/10 bg-[#050607] px-4 py-2 text-xs font-medium text-zinc-300 hover:border-[#C6A052]/30"
                  >
                    <Terminal className="h-4 w-4 text-[#C6A052]" />
                    <span>Download Desktop PowerShell Installer (.ps1)</span>
                  </a>
                  <a
                    href="/api/download/cli-setup-script"
                    download="IRNIX-SHUT-CLI-Install.ps1"
                    className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/10 bg-[#050607] px-4 py-2 text-xs font-medium text-zinc-300 hover:border-[#C6A052]/30"
                  >
                    <Terminal className="h-4 w-4 text-[#C6A052]" />
                    <span>Download CLI PowerShell Installer (irnix &amp; agy)</span>
                  </a>
                </div>
              </div>
            </div>

            {/* Automated CI Compile Matrix */}
            <div className="mt-8 rounded-xl border border-white/15 bg-[#0b0e12] p-6">
              <h3 className="font-display text-lg font-semibold text-white">
                Automated CI Build Targets (.exe &amp; .apk via GitHub Actions)
              </h3>
              <p className="mt-2 text-sm text-zinc-400">
                Pushing to GitHub runs <code className="font-mono text-[#C6A052]">.github/workflows/windows-build.yml</code> (<code className="font-mono">windows-latest</code>) and <code className="font-mono text-[#C6A052]">.github/workflows/android-build.yml</code> (<code className="font-mono">ubuntu-latest</code> + Android SDK 35) to compile real signed-ready installers cleanly:
              </p>
              <div className="mt-4 grid grid-cols-1 gap-3 text-xs sm:grid-cols-2 lg:grid-cols-6">
                {[
                  { file: 'IRNIX-SHUT-Setup-x64.exe', role: 'IRNIX CAPITAL Installer' },
                  { file: 'IRNIX-SHUT-Portable-x64.exe', role: 'IRNIX CAPITAL Portable' },
                  { file: 'IRNIX-RIVALRI-debug.apk', role: 'IRNIX RIVALRI Android APK' },
                  { file: 'IRNIX-SHUT-CLI-Setup-x64.exe', role: 'CLI Installer (irnix & agy)' },
                  { file: 'IRNIX-SHUT-CLI-Portable-x64.exe', role: 'Standalone irnix.exe' },
                  { file: 'IRNIX-SHUT-AGY-Portable-x64.exe', role: 'Standalone agy.exe' },
                ].map((target) => (
                  <div key={target.file} className="rounded-lg border border-white/10 bg-[#050607] p-3">
                    <div className="font-mono font-semibold text-[#C6A052] break-all">{target.file}</div>
                    <div className="mt-1 text-zinc-400">{target.role}</div>
                  </div>
                ))}
              </div>
            </div>

            {/* Live Release Manifest & SHA-256 Verification Matrix */}
            <div className="mt-8 rounded-xl border border-white/15 bg-[#0b0e12] p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-lg font-semibold text-white">
                    Verified Release Manifest &amp; SHA-256 Checksums
                  </h3>
                  <p className="mt-1 text-xs text-zinc-400">
                    Live data from <code className="font-mono text-[#C6A052]">/api/releases/manifest.json</code> · Channel: {manifest?.channel || 'stable'}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2 text-xs">
                  <a
                    href="/api/releases/manifest.json"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#050607] px-3 py-1.5 font-mono text-[#C6A052] hover:border-[#C6A052]/50"
                  >
                    <Globe className="h-3.5 w-3.5" />
                    <span>manifest.json</span>
                  </a>
                  <a
                    href="/api/releases/SHA256SUMS.txt"
                    download="SHA256SUMS.txt"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#050607] px-3 py-1.5 font-mono text-[#C6A052] hover:border-[#C6A052]/50"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    <span>SHA256SUMS.txt</span>
                  </a>
                </div>
              </div>

              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-white/10 text-zinc-400">
                      <th className="py-2 pr-4 font-medium">Artifact</th>
                      <th className="py-2 pr-4 font-medium">Size</th>
                      <th className="py-2 pr-4 font-medium">SHA-256 Digest</th>
                      <th className="py-2 text-right font-medium">Verify</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10">
                    {(manifest?.artifacts || []).map((art) => (
                      <tr key={art.id} className="text-zinc-300">
                        <td className="py-2.5 pr-4">
                          <a href={art.url} className="font-mono font-semibold text-[#C6A052] hover:underline">
                            {art.filename}
                          </a>
                          <div className="text-[11px] text-zinc-500">{art.description}</div>
                        </td>
                        <td className="py-2.5 pr-4 font-mono text-zinc-400">
                          {(art.sizeBytes / 1024).toFixed(1)} KB
                        </td>
                        <td className="py-2.5 pr-4 font-mono text-[11px] text-zinc-400 break-all">
                          {art.sha256}
                        </td>
                        <td className="py-2.5 text-right">
                          <a
                            href={art.sha256Url}
                            download={`${art.filename}.sha256`}
                            className="font-mono text-[#C6A052] hover:underline"
                          >
                            .sha256
                          </a>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        )}

        {activePage === 'docs' && (
          <section className="mx-auto max-w-5xl px-6 py-16">
            <p className="font-mono text-xs font-medium uppercase text-[#C6A052]">Technical Documentation</p>
            <h1 className="mt-3 font-display text-4xl font-bold text-white">
              Setup, Device Connector &amp; Terminal Reference
            </h1>
            <div className="mt-10 space-y-6">
              {[
                {
                  icon: Terminal,
                  title: '1. Global One-Command Installation & PATH Registration',
                  body: `Run "${oneLineCommand}" from any Windows PowerShell window (or download install.ps1 first to inspect it). The installer checks Windows 10/11 (x64) compatibility, verifies SHA-256 checksums, installs standalone irnix.exe/agy.exe, and adds global "irnix" and "agy" commands.`,
                },
                {
                  icon: Smartphone,
                  title: '2. IRNIX DEVICE CONNECTOR (CAPITAL ↔ RIVALRI WebSockets)',
                  body: 'Sign in with the same account on Windows (IRNIX CAPITAL) and Android (IRNIX RIVALRI). Open Device Connector -> LIST AVAILABLE DEVICES -> select your phone -> generate a short-lived XXXX-XXXX CSPRNG pairing code -> verify on phone. Authenticated HMAC links persist across restarts.',
                },
                {
                  icon: Monitor,
                  title: '3. Live Mobile Screen View & Remote Control',
                  body: 'IRNIX RIVALRI requires explicit Android MediaProjection consent via Foreground Service with an always-visible Stop Sharing notification. Remote commands ("Open YouTube", "Scroll down", "Back", "Home") require explicit AccessibilityService permission and return an honest instruction notice if disabled.',
                },
                {
                  icon: PhoneCall,
                  title: '4. Smart Call Control (Android 10+ CallScreeningService)',
                  body: 'IRNIX RIVALRI registers RoleManager.ROLE_CALL_SCREENING to enforce user-defined block/allow caller rules synced over WebSockets. Some OEM Android skins restrict background CallScreeningService unless battery optimization is disabled.',
                },
                {
                  icon: Mic,
                  title: '5. Neural-Core States & 5-Phase Execution Pipeline',
                  body: 'The high-DPI Neural-Core animates cleanly across standby, listening, thinking, speaking, executing, success, and error states while every command logs Understand -> Plan -> Permission Check -> Execute -> Result.',
                },
                {
                  icon: Lock,
                  title: '6. Three-Tier Security & Emergency Stop',
                  body: 'LOW RISK: allowlisted apps and telemetry. MEDIUM RISK: file organization and UI navigation. HIGH RISK: deletion, shutdown, or unconfirmed call blocks — all halt immediately under Emergency Stop.',
                },
              ].map((doc) => {
                const Icon = doc.icon;
                return (
                  <div key={doc.title} className="rounded-xl border border-white/10 bg-[#0b0e12] p-6">
                    <div className="flex items-center gap-3">
                      <Icon className="h-5 w-5 text-[#C6A052]" />
                      <h2 className="font-display text-xl font-semibold text-white">{doc.title}</h2>
                    </div>
                    <p className="mt-3 text-sm leading-relaxed text-zinc-300">{doc.body}</p>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {activePage === 'onekey' && <OneKeyPortal />}

        {activePage === 'about' && (
          <section className="mx-auto max-w-4xl px-6 py-16">
            <p className="font-mono text-xs font-medium uppercase text-[#C6A052]">About IRNIX AI Ecosystem</p>
            <h1 className="mt-3 font-display text-4xl font-bold text-white">
              Transparent Cross-Device Intelligence for PC &amp; Mobile
            </h1>
            <div className="mt-8 space-y-5 text-base leading-relaxed text-zinc-300">
              <p>
                IRNIX was engineered around strict transparency: a personal AI assistant across Windows (<strong className="text-white">IRNIX CAPITAL</strong>) and Android (<strong className="text-white">IRNIX RIVALRI</strong>) should operate exclusively with explicit consent, real cryptographic handshakes, and inspectable audit records.
              </p>
              <p>
                On Windows, IRNIX CAPITAL isolates desktop automation inside Electron with <code className="font-mono text-[#C6A052]">contextIsolation</code>, SQLite persistence, and DPAPI key encryption. On Android, IRNIX RIVALRI operates inside native Android 10+ <code className="font-mono text-[#C6A052]">MediaProjection</code>, <code className="font-mono text-[#C6A052]">AccessibilityService</code>, and <code className="font-mono text-[#C6A052]">CallScreeningService</code> OS sandboxes.
              </p>
            </div>
          </section>
        )}

        {activePage === 'faq' && (
          <section className="mx-auto max-w-4xl px-6 py-16">
            <p className="font-mono text-xs font-medium uppercase text-[#C6A052]">Support</p>
            <h1 className="mt-3 font-display text-4xl font-bold text-white">
              Frequently Asked Questions
            </h1>
            <div className="mt-10 divide-y divide-white/10 rounded-xl border border-white/15 bg-[#0b0e12]">
              {FAQ_ITEMS.map((item, idx) => (
                <div key={item.q} className="p-6">
                  <button
                    type="button"
                    aria-expanded={openFaq === idx}
                    onClick={() => setOpenFaq(openFaq === idx ? null : idx)}
                    className="flex w-full items-center justify-between gap-4 text-left"
                  >
                    <span className="font-display text-base font-semibold text-white">{item.q}</span>
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 text-[#C6A052] transition-transform ${
                        openFaq === idx ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {openFaq === idx && (
                    <p className="mt-3 text-sm leading-relaxed text-zinc-400">{item.a}</p>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        {activePage === 'privacy' && (
          <section className="mx-auto max-w-4xl px-6 py-16">
            <p className="font-mono text-xs font-medium uppercase text-[#C6A052]">Legal · Updated December 2026</p>
            <h1 className="mt-3 font-display text-4xl font-bold text-white">Privacy Policy</h1>
            <div className="mt-8 space-y-5 text-sm leading-relaxed text-zinc-300">
              <p>
                <strong className="text-white">1. Local-First Data Storage:</strong> Conversations, personal memories, automation routines, and device audit logs stay in SQLite (<code className="font-mono text-[#C6A052]">irnix_shut.db</code>) under your control.
              </p>
              <p>
                <strong className="text-white">2. Zero Covert Screen or Mic Capture:</strong> Voice capture and Android <code className="font-mono text-[#C6A052]">MediaProjection</code> stream only when explicitly authorized by you with visible foreground indicators and instant stop controls.
              </p>
              <p>
                <strong className="text-white">3. Credential Protection:</strong> Paired device tokens verify using HMAC digests, and desktop secrets are sealed via Windows DPAPI.
              </p>
            </div>
          </section>
        )}

        {activePage === 'terms' && (
          <section className="mx-auto max-w-4xl px-6 py-16">
            <p className="font-mono text-xs font-medium uppercase text-[#C6A052]">Legal · Updated December 2026</p>
            <h1 className="mt-3 font-display text-4xl font-bold text-white">Terms of Service</h1>
            <div className="mt-8 space-y-5 text-sm leading-relaxed text-zinc-300">
              <p>
                <strong className="text-white">1. Authorized Devices Only:</strong> IRNIX CAPITAL and IRNIX RIVALRI may only be paired across computers and mobile phones you own or are authorized to administer.
              </p>
              <p>
                <strong className="text-white">2. Explicit Permission Governance:</strong> Users are responsible for reviewing Medium/High-risk actions, Accessibility control, and Call Screening rules before confirming execution.
              </p>
            </div>
          </section>
        )}
      </main>

      {/* Footer */}
      <footer className="border-t border-white/10 bg-[#050607]">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-6 px-6 py-10 sm:flex-row sm:items-center">
          <div className="flex items-center gap-3">
            <BrandLogo size={24} />
            <span className="text-sm font-medium text-zinc-300">
              IRNIX AI Ecosystem · IRNIX CAPITAL &amp; IRNIX RIVALRI
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-6 text-xs text-zinc-400">
            <button type="button" onClick={() => handleNav('download')} className="hover:text-[#C6A052]">
              Download
            </button>
            <button type="button" onClick={() => handleNav('docs')} className="hover:text-[#C6A052]">
              Documentation
            </button>
            <button type="button" onClick={() => handleNav('privacy')} className="hover:text-[#C6A052]">
              Privacy Policy
            </button>
            <button type="button" onClick={() => handleNav('terms')} className="hover:text-[#C6A052]">
              Terms of Service
            </button>
            <span>© 2026 IRNIX</span>
          </div>
        </div>
      </footer>

      <SetupWizardModal open={wizardOpen} onClose={() => setWizardOpen(false)} />
    </div>
  );
};
