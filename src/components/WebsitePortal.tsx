import React, { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowRight,
  ChevronDown,
  Download,
  Laptop,
  Lock,
  LogOut,
  Menu,
  Mic,
  Monitor,
  PhoneCall,
  ShieldCheck,
  Smartphone,
  Terminal,
  X,
} from 'lucide-react';
import { DEFAULT_DISTRIBUTION_CONFIG } from '../core/defaultSettings';
import { IRNIX_AGENTS } from '../core/intentRouter';
import type {
  ConnectorDevice,
  DistributionConfig,
  DownloadHistoryItem,
  ProductEntitlement,
  UserAccountSummary,
} from '../core/types';
import { BrandLogo } from './BrandLogo';
import { NeuralCore, type NeuralCoreState } from './NeuralCore';
import { SetupWizardModal } from './SetupWizardModal';
import { OneKeyPortal } from './OneKeyPortal';
import { UserDashboard } from './website/UserDashboard';
import { DownloadCenter } from './website/DownloadCenter';
import { AdminDashboard } from './website/AdminDashboard';

export type WebsitePage =
  | 'dashboard'
  | 'home'
  | 'features'
  | 'onekey'
  | 'download'
  | 'docs'
  | 'about'
  | 'faq'
  | 'privacy'
  | 'terms'
  | 'admin';

export interface WebsiteAccountState {
  account: UserAccountSummary | null;
  isAdmin: boolean;
  entitlements: ProductEntitlement[];
  downloads: DownloadHistoryItem[];
  devices: ConnectorDevice[];
}

interface WebsitePortalProps {
  firebaseUser: User;
  accountState: WebsiteAccountState;
  profileLoading: boolean;
  onRefreshProfile: () => Promise<void>;
  onLogout: () => Promise<void>;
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
    a: 'Administrators configure signed HTTPS installer links and SHA-256 digests in Studio -> App Distribution (/api/distribution/config). When no release URL is configured, the Download center honestly displays BUILD PENDING instead of serving placeholder binaries.',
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

export const WebsitePortal: React.FC<WebsitePortalProps> = ({
  firebaseUser,
  accountState,
  profileLoading,
  onRefreshProfile,
  onLogout,
  activePage,
  onNavigate,
  onLaunchStudio,
}) => {
  const [wizardOpen, setWizardOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [previewCoreState, setPreviewCoreState] = useState<NeuralCoreState>('speaking');
  const [distConfig, setDistConfig] = useState<DistributionConfig>(DEFAULT_DISTRIBUTION_CONFIG);

  const isAdmin = accountState.isAdmin;
  const oneLineCommand = 'irm https://raw.githubusercontent.com/yathgamingh-lang/IRNIX-SHUT/main/install.ps1 | iex';

  useEffect(() => {
    if (activePage !== 'home') return;
    fetch('/api/distribution/config')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { config?: DistributionConfig } | null) => {
        if (data?.config) setDistConfig(data.config);
      })
      .catch(() => undefined);
  }, [activePage]);

  const navLinkClass = (page: WebsitePage) =>
    `irnix-transition whitespace-nowrap shrink-0 text-sm font-medium ${
      activePage === page
        ? 'text-[#E4C783]'
        : 'text-[#A6A39B] hover:text-[#F4F0E7]'
    }`;

  const handleNav = (page: WebsitePage) => {
    onNavigate(page);
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen bg-[#080909] text-[#F4F0E7]">
      {/* Top Executive Navigation */}
      <header className="sticky top-0 z-40 border-b border-[rgba(198,160,82,0.20)] bg-[#080909]/92 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-6 px-6 py-3.5">
          <button
            type="button"
            onClick={() => handleNav('dashboard')}
            className="flex shrink-0 items-center gap-2.5 whitespace-nowrap text-left focus-visible:outline-2 focus-visible:outline-[#C6A052]"
          >
            <BrandLogo size={28} />
            <span className="font-display text-lg font-semibold tracking-tight text-[#F4F0E7]">
              IRNIX SHUT
            </span>
          </button>

          <nav aria-label="Primary navigation" className="hidden items-center gap-6 md:flex">
            <button type="button" onClick={() => handleNav('dashboard')} className={navLinkClass('dashboard')}>
              Dashboard
            </button>
            <button type="button" onClick={() => handleNav('home')} className={navLinkClass('home')}>
              Overview
            </button>
            <button type="button" onClick={() => handleNav('download')} className={navLinkClass('download')}>
              Download Center
            </button>
            <button type="button" onClick={() => handleNav('onekey')} className={navLinkClass('onekey')}>
              ONEKEY
            </button>
            <button type="button" onClick={() => handleNav('features')} className={navLinkClass('features')}>
              Ecosystem
            </button>
            <button type="button" onClick={() => handleNav('docs')} className={navLinkClass('docs')}>
              Docs
            </button>
            {isAdmin && (
              <button
                type="button"
                onClick={() => handleNav('admin')}
                className={`irnix-transition whitespace-nowrap shrink-0 rounded border px-2.5 py-1 font-mono text-xs font-semibold ${
                  activePage === 'admin'
                    ? 'border-[#C6A052] bg-[#C6A052]/15 text-[#E4C783]'
                    : 'border-[rgba(198,160,82,0.24)] text-[#A6A39B] hover:border-[#C6A052] hover:text-[#E4C783]'
                }`}
              >
                Admin
              </button>
            )}
          </nav>

          <div className="flex shrink-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => onLaunchStudio('overview')}
              className="irnix-transition hidden shrink-0 whitespace-nowrap rounded-lg bg-[#C6A052] px-3.5 py-2 text-xs font-semibold text-[#080909] hover:bg-[#E4C783] sm:inline-flex sm:items-center sm:gap-1.5"
            >
              <span>Capital Studio</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void onLogout()}
              title={`Sign out (${firebaseUser.email || firebaseUser.uid})`}
              className="irnix-transition hidden shrink-0 whitespace-nowrap rounded-lg border border-[rgba(198,160,82,0.20)] bg-[#101112] px-3 py-2 text-xs font-medium text-[#A6A39B] hover:border-[#C95B5B]/50 hover:text-[#E8A3A3] sm:inline-flex sm:items-center sm:gap-1.5"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Logout</span>
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle navigation menu"
              className="rounded-lg border border-[rgba(198,160,82,0.24)] p-2 text-[#F4F0E7] md:hidden"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="border-t border-[rgba(198,160,82,0.18)] bg-[#101112] px-6 py-4 md:hidden">
            <div className="flex flex-col gap-3">
              {(['dashboard', 'home', 'download', 'onekey', 'features', 'docs', 'faq'] as WebsitePage[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => handleNav(p)}
                  className="py-1 text-left text-sm font-medium capitalize text-[#F4F0E7] hover:text-[#E4C783]"
                >
                  {p === 'docs'
                    ? 'Documentation'
                    : p === 'download'
                      ? 'Download Center'
                      : p === 'features'
                        ? 'Ecosystem'
                        : p === 'onekey'
                          ? 'ONEKEY'
                          : p === 'home'
                            ? 'Overview'
                            : p}
                </button>
              ))}
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => handleNav('admin')}
                  className="py-1 text-left font-mono text-sm font-semibold text-[#C6A052]"
                >
                  Admin Dashboard
                </button>
              )}
              <button
                type="button"
                onClick={() => onLaunchStudio('overview')}
                className="mt-2 rounded-lg bg-[#C6A052] px-4 py-2.5 text-center text-sm font-semibold text-[#080909]"
              >
                Open Capital Studio
              </button>
              <button
                type="button"
                onClick={() => void onLogout()}
                className="rounded-lg border border-[rgba(198,160,82,0.20)] px-4 py-2 text-center text-sm font-medium text-[#E8A3A3]"
              >
                Logout ({firebaseUser.email || 'Account'})
              </button>
            </div>
          </div>
        )}
      </header>

      <main>
        {activePage === 'dashboard' && (
          <UserDashboard
            firebaseUser={firebaseUser}
            account={accountState.account}
            entitlements={accountState.entitlements}
            downloads={accountState.downloads}
            devices={accountState.devices}
            loading={profileLoading}
            onRefresh={onRefreshProfile}
            onNavigate={handleNav}
            onLaunchStudio={onLaunchStudio}
            onLogout={onLogout}
          />
        )}

        {activePage === 'admin' && (
          isAdmin ? (
            <AdminDashboard firebaseUser={firebaseUser} onReleasesUpdated={onRefreshProfile} />
          ) : (
            <section className="mx-auto max-w-2xl px-6 py-20 text-center">
              <div className="rounded-xl border border-[#C95B5B]/45 bg-[#101112] p-8">
                <h1 className="font-editorial text-3xl font-semibold text-[#F4F0E7]">
                  Administrator Authorization Required
                </h1>
                <p className="mt-2 text-xs text-[#E8A3A3]">
                  Your account ({firebaseUser.email || firebaseUser.uid}) does not have administrator privileges.
                </p>
                <button
                  type="button"
                  onClick={() => handleNav('dashboard')}
                  className="mt-5 rounded-lg bg-[#C6A052] px-4 py-2 text-xs font-semibold text-[#080909]"
                >
                  Return to User Dashboard
                </button>
              </div>
            </section>
          )
        )}

        {activePage === 'home' && (
          <>
            {/* Executive Hero Section */}
            <section className="irnix-grid-bg relative overflow-hidden border-b border-[rgba(198,160,82,0.20)]">
              <div className="mx-auto grid max-w-7xl grid-cols-1 items-center gap-12 px-6 py-16 lg:grid-cols-12 lg:py-24">
                <div className="lg:col-span-6">
                  <p className="font-mono text-xs font-medium tracking-[0.22em] text-[#C6A052] uppercase">
                    IRNIX SHUT AI ECOSYSTEM · WINDOWS PC + ANDROID
                  </p>
                  <h1
                    style={{ textWrap: 'balance' }}
                    className="font-editorial mt-4 text-4xl font-semibold leading-[1.06] tracking-tight text-[#F4F0E7] sm:text-5xl lg:text-[3.5rem]"
                  >
                    Private Command Architecture. Unified Across Devices.
                  </h1>
                  <p className="mt-5 max-w-xl text-base leading-relaxed text-[#A6A39B]">
                    Command <strong className="text-[#F4F0E7]">IRNIX CAPITAL</strong> on Windows 10/11 and <strong className="text-[#F4F0E7]">IRNIX RIVALRI</strong> on Android 10+ under the <strong className="text-[#F4F0E7]">IRNIX SHUT</strong> banner — synchronized with integrated <strong className="text-[#F4F0E7]">IRNIX Terminal</strong> (<code className="font-mono text-[#E4C783]">irnix</code> / <code className="font-mono text-[#E4C783]">agy</code>), specialist agents, and encrypted WebSockets.
                  </p>

                  <div className="mt-8 flex flex-wrap items-center gap-4">
                    <button
                      type="button"
                      onClick={() => handleNav('download')}
                      className="irnix-transition inline-flex items-center gap-2.5 rounded-lg bg-[#C6A052] px-6 py-3 text-sm font-semibold text-[#080909] hover:bg-[#E4C783]"
                    >
                      <Download className="h-4 w-4" />
                      <span>Download Ecosystem</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onLaunchStudio('overview')}
                      className="irnix-transition inline-flex items-center gap-2 rounded-lg border border-[rgba(198,160,82,0.32)] bg-[#101112] px-5 py-3 text-sm font-medium text-[#F4F0E7] hover:border-[#C6A052] hover:text-[#E4C783]"
                    >
                      <span>Launch Command Studio</span>
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="mt-8 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-[rgba(198,160,82,0.14)] pt-5 font-mono text-xs text-[#A6A39B]">
                    <span>IRNIX CAPITAL (.exe)</span>
                    <span aria-hidden="true" className="text-[#8F7545]">/</span>
                    <span>IRNIX RIVALRI (.apk)</span>
                    <span aria-hidden="true" className="text-[#8F7545]">/</span>
                    <span>Integrated IRNIX Terminal</span>
                    <span aria-hidden="true" className="text-[#8F7545]">/</span>
                    <span className="text-[#E4C783]">5-Stage Execution Audit</span>
                  </div>
                </div>

                {/* Live Interactive Neural-Core Stage */}
                <div className="lg:col-span-6">
                  <div className="overflow-hidden rounded-xl border border-[rgba(198,160,82,0.26)] bg-[#101112] shadow-[0_24px_80px_rgba(0,0,0,0.65)]">
                    <div className="flex items-center justify-between border-b border-[rgba(198,160,82,0.16)] bg-[#171819] px-5 py-3">
                      <div className="font-mono text-xs text-[#A6A39B]">
                        <span className="text-[#F4F0E7]">IRNIX NEURAL-CORE</span>
                        <span className="mx-2 text-[#8F7545]">/</span>
                        <span className="text-[#C6A052]">LIVE CANVAS ENGINE</span>
                      </div>
                      <span className="font-mono text-[11px] uppercase tracking-wider text-[#E4C783]">
                        {previewCoreState}
                      </span>
                    </div>

                    <div className="flex flex-col items-center justify-center bg-[#080909] px-6 py-6">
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
                            className={`irnix-transition rounded border px-2 py-0.5 font-mono text-[10px] uppercase ${
                              previewCoreState === st
                                ? st === 'error'
                                  ? 'border-[#C95B5B]/70 bg-[#C95B5B]/15 text-[#E8A3A3]'
                                  : st === 'success'
                                    ? 'border-[#34D399]/60 bg-[#34D399]/15 text-[#34D399]'
                                    : 'border-[#C6A052] bg-[#C6A052]/15 text-[#E4C783]'
                                : 'border-[rgba(198,160,82,0.16)] bg-[#101112] text-[#A6A39B] hover:text-[#F4F0E7]'
                            }`}
                          >
                            {st}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center justify-between border-t border-[rgba(198,160,82,0.16)] bg-[#171819] px-5 py-3">
                      <div className="text-xs text-[#A6A39B]">
                        Understand · Plan · Permission Check · Execute · Result
                      </div>
                      <button
                        type="button"
                        onClick={() => onLaunchStudio('connector')}
                        className="irnix-transition whitespace-nowrap rounded border border-[rgba(198,160,82,0.35)] bg-[#C6A052]/12 px-3 py-1.5 text-xs font-semibold text-[#E4C783] hover:bg-[#C6A052]/20"
                      >
                        Pair Devices
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* Official IRNIX SHUT Two-Product Showcase */}
            <section className="mx-auto max-w-7xl px-6 py-20">
              <div className="max-w-2xl">
                <p className="font-mono text-xs font-medium uppercase tracking-[0.2em] text-[#C6A052]">
                  01 · Two Official IRNIX SHUT Products
                </p>
                <h2 className="font-editorial mt-2 text-3xl font-semibold text-[#F4F0E7] sm:text-4xl">
                  IRNIX CAPITAL &amp; IRNIX RIVALRI. United in Real Time.
                </h2>
              </div>

              <div className="mt-10 grid grid-cols-1 gap-6 lg:grid-cols-2">
                {/* Product 1: IRNIX CAPITAL */}
                <div className="flex flex-col justify-between rounded-xl border border-[rgba(198,160,82,0.22)] bg-[#101112] p-7">
                  <div>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <Laptop className="h-5 w-5 text-[#C6A052]" />
                        <span className="font-mono text-xs font-semibold uppercase text-[#C6A052]">
                          Product 1 · Windows (.exe)
                        </span>
                      </div>
                      <span className="font-mono text-xs text-[#A6A39B] tabular-nums">v{distConfig.capitalVersion}</span>
                    </div>
                    <h3 className="font-editorial mt-3 text-2xl font-semibold text-[#F4F0E7]">
                      IRNIX CAPITAL
                    </h3>
                    <p className="mt-2 text-sm leading-relaxed text-[#A6A39B]">
                      Desktop AI command center launching straight into Studio with multi-agent orchestration, local Ollama fallback, DPAPI secret vault, live mobile monitor, and integrated IRNIX Terminal.
                    </p>
                    <ul className="mt-5 space-y-2 border-t border-[rgba(198,160,82,0.14)] pt-4 text-xs text-[#F4F0E7]/85">
                      <li>· Host &amp; pair Android phones via XXXX-XXXX verification</li>
                      <li>· Explicit MediaProjection screen stream &amp; NL commands</li>
                      <li>· Code Builder, Agent Factory, Office Mode &amp; Plugins</li>
                    </ul>
                  </div>
                  <div className="mt-6 flex flex-wrap gap-3">
                    <button
                      type="button"
                      onClick={() => handleNav('download')}
                      className="irnix-transition inline-flex items-center gap-2 rounded-lg bg-[#C6A052] px-4 py-2.5 text-xs font-semibold text-[#080909] hover:bg-[#E4C783]"
                    >
                      <Download className="h-4 w-4" />
                      <span>Get CAPITAL (.exe)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setWizardOpen(true)}
                      className="irnix-transition rounded-lg border border-[rgba(198,160,82,0.22)] bg-[#171819] px-4 py-2.5 text-xs font-medium text-[#F4F0E7] hover:border-[#C6A052]"
                    >
                      Setup Guide
                    </button>
                  </div>
                </div>

                {/* Product 2: IRNIX RIVALRI */}
                <div className="flex flex-col justify-between rounded-xl border border-[rgba(198,160,82,0.22)] bg-[#101112] p-7">
                  <div>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <Smartphone className="h-5 w-5 text-[#C6A052]" />
                        <span className="font-mono text-xs font-semibold uppercase text-[#C6A052]">
                          Product 2 · Android (.apk)
                        </span>
                      </div>
                      <span className="font-mono text-xs text-[#A6A39B] tabular-nums">v{distConfig.rivalriVersion}</span>
                    </div>
                    <h3 className="font-editorial mt-3 text-2xl font-semibold text-[#F4F0E7]">
                      IRNIX RIVALRI
                    </h3>
                    <p className="mt-2 text-sm leading-relaxed text-[#A6A39B]">
                      Native Kotlin + Jetpack Compose + Material 3 Android companion with voice/text AI Core, WebSocket auto-reconnect, Foreground <code className="font-mono text-[#E4C783]">MediaProjection</code>, <code className="font-mono text-[#E4C783]">AccessibilityService</code>, and Call Screening.
                    </p>
                    <ul className="mt-5 space-y-2 border-t border-[rgba(198,160,82,0.14)] pt-4 text-xs text-[#F4F0E7]/85">
                      <li>· Persistent Stop Sharing indicator during screen share</li>
                      <li>· Android 10+ <code className="font-mono text-[#E4C783]">CallScreeningService</code> caller rules</li>
                      <li>· Shared ecosystem Plugins &amp; live Compose Neural-Core</li>
                    </ul>
                  </div>
                  <div className="mt-6 flex flex-wrap gap-3">
                    <button
                      type="button"
                      onClick={() => handleNav('download')}
                      className="irnix-transition inline-flex items-center gap-2 rounded-lg border border-[rgba(198,160,82,0.40)] bg-[#C6A052]/12 px-4 py-2.5 text-xs font-semibold text-[#E4C783] hover:bg-[#C6A052]/20"
                    >
                      <Download className="h-4 w-4" />
                      <span>Get RIVALRI (.apk)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onLaunchStudio('calls')}
                      className="irnix-transition inline-flex items-center gap-1.5 rounded-lg border border-[rgba(198,160,82,0.22)] bg-[#171819] px-4 py-2.5 text-xs font-medium text-[#F4F0E7] hover:border-[#C6A052]"
                    >
                      <PhoneCall className="h-3.5 w-3.5 text-[#C6A052]" />
                      <span>Smart Call Control</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Integrated Ecosystem Layer: IRNIX Terminal */}
              <div className="mt-6 flex flex-col justify-between gap-6 rounded-xl border border-[rgba(198,160,82,0.22)] bg-[#171819] p-6 lg:flex-row lg:items-center">
                <div className="max-w-3xl">
                  <div className="flex items-center gap-2.5">
                    <Terminal className="h-5 w-5 text-[#C6A052]" />
                    <span className="font-mono text-xs font-semibold uppercase text-[#C6A052]">
                      Integrated Ecosystem Shell · IRNIX Terminal (irnix &amp; agy)
                    </span>
                  </div>
                  <p className="mt-2 text-sm leading-relaxed text-[#A6A39B]">
                    Installed globally via one PowerShell command and embedded directly inside IRNIX CAPITAL Studio: standalone <code className="font-mono text-[#E4C783]">irnix.exe</code> &amp; <code className="font-mono text-[#E4C783]">agy.exe</code> run interactive AI chat, MCP tools, workspace scaffolding, and permanent device activation without manual Node.js setup.
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={() => handleNav('download')}
                    className="irnix-transition inline-flex items-center gap-2 rounded-lg border border-[rgba(198,160,82,0.40)] bg-[#C6A052]/12 px-4 py-2.5 text-xs font-semibold text-[#E4C783] hover:bg-[#C6A052]/20"
                  >
                    <Terminal className="h-4 w-4" />
                    <span>One-Command Install</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onLaunchStudio('terminal')}
                    className="irnix-transition rounded-lg border border-[rgba(198,160,82,0.22)] bg-[#101112] px-4 py-2.5 text-xs font-medium text-[#F4F0E7] hover:border-[#C6A052]"
                  >
                    Open Terminal Tab
                  </button>
                </div>
              </div>

              {/* Asymmetric Architecture Bento */}
              <div className="mt-8 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  {
                    icon: Terminal,
                    title: 'Device Connector (WS)',
                    desc: 'Connect over internet WebSockets when signed into the same account with CSPRNG XXXX-XXXX verification.',
                  },
                  {
                    icon: Monitor,
                    title: 'Live Screen Projection',
                    desc: 'Adaptive FPS/resolution MediaProjection stream with mandatory user consent and persistent stop indicator.',
                  },
                  {
                    icon: PhoneCall,
                    title: 'Smart Call Control',
                    desc: 'Define natural language rules synced to Android CallScreeningService with transparent OEM limitations.',
                  },
                  {
                    icon: ShieldCheck,
                    title: 'Permission-Gated Core',
                    desc: 'No fake host execution, no hardcoded passwords, and instant Emergency Stop across desktop & mobile links.',
                  },
                ].map((card) => {
                  const Icon = card.icon;
                  return (
                    <div key={card.title} className="rounded-xl border border-[rgba(198,160,82,0.18)] bg-[#101112] p-5">
                      <Icon className="h-5 w-5 text-[#C6A052]" />
                      <h3 className="mt-3 font-display text-base font-semibold text-[#F4F0E7]">
                        {card.title}
                      </h3>
                      <p className="mt-1.5 text-xs leading-relaxed text-[#A6A39B]">{card.desc}</p>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* System Requirements & Installation Workflow */}
            <section className="border-y border-[rgba(198,160,82,0.18)] bg-[#101112]">
              <div className="mx-auto grid max-w-7xl grid-cols-1 gap-12 px-6 py-20 lg:grid-cols-12">
                <div className="lg:col-span-5">
                  <p className="font-mono text-xs font-medium uppercase tracking-[0.2em] text-[#C6A052]">
                    02 · Platform Requirements
                  </p>
                  <h2 className="font-editorial mt-2 text-3xl font-semibold text-[#F4F0E7]">
                    Windows 10/11 &amp; Android 10+
                  </h2>
                  <p className="mt-3 text-sm leading-relaxed text-[#A6A39B]">
                    Engineered cleanly for native workstation and smartphone execution without bloating battery or RAM.
                  </p>
                  <dl className="mt-8 space-y-4 border-t border-[rgba(198,160,82,0.16)] pt-6 text-sm">
                    <div className="flex justify-between gap-4 border-b border-[rgba(198,160,82,0.12)] pb-3">
                      <dt className="text-[#A6A39B]">IRNIX CAPITAL</dt>
                      <dd className="font-mono text-[#F4F0E7]">Windows 10 / 11 (64-bit)</dd>
                    </div>
                    <div className="flex justify-between gap-4 border-b border-[rgba(198,160,82,0.12)] pb-3">
                      <dt className="text-[#A6A39B]">IRNIX RIVALRI</dt>
                      <dd className="font-mono text-[#F4F0E7]">Android 10+ (API 29–35)</dd>
                    </div>
                    <div className="flex justify-between gap-4 border-b border-[rgba(198,160,82,0.12)] pb-3">
                      <dt className="text-[#A6A39B]">Relay Transport</dt>
                      <dd className="font-mono text-[#F4F0E7]">TLS WebSockets + Optional LAN</dd>
                    </div>
                    <div className="flex justify-between gap-4">
                      <dt className="text-[#A6A39B]">Offline Inference</dt>
                      <dd className="font-mono text-[#F4F0E7]">Ollama (localhost:11434)</dd>
                    </div>
                  </dl>
                </div>

                <div className="lg:col-span-7">
                  <p className="font-mono text-xs font-medium uppercase tracking-[0.2em] text-[#C6A052]">
                    03 · Pairing Workflow
                  </p>
                  <h2 className="font-editorial mt-2 text-3xl font-semibold text-[#F4F0E7]">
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
                        className="rounded-xl border border-[rgba(198,160,82,0.18)] bg-[#171819] p-5"
                      >
                        <div className="font-mono text-xs text-[#C6A052]">{item.step}</div>
                        <h3 className="mt-2 font-display text-base font-semibold text-[#F4F0E7]">
                          {item.title}
                        </h3>
                        <p className="mt-2 text-xs leading-relaxed text-[#A6A39B]">{item.desc}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </section>

            {/* FAQ Preview */}
            <section className="mx-auto max-w-4xl px-6 py-20">
              <div className="text-center">
                <p className="font-mono text-xs font-medium uppercase tracking-[0.2em] text-[#C6A052]">
                  Common Questions
                </p>
                <h2 className="font-editorial mt-2 text-3xl font-semibold text-[#F4F0E7]">
                  Frequently Asked Questions
                </h2>
              </div>
              <div className="mt-10 divide-y divide-[rgba(198,160,82,0.14)] rounded-xl border border-[rgba(198,160,82,0.22)] bg-[#101112]">
                {FAQ_ITEMS.map((item, idx) => (
                  <div key={item.q} className="p-5">
                    <button
                      type="button"
                      aria-expanded={openFaq === idx}
                      onClick={() => setOpenFaq(openFaq === idx ? null : idx)}
                      className="flex w-full items-center justify-between gap-4 text-left"
                    >
                      <span className="font-display text-sm font-semibold text-[#F4F0E7] sm:text-base">
                        {item.q}
                      </span>
                      <ChevronDown
                        className={`h-4 w-4 shrink-0 text-[#C6A052] transition-transform ${
                          openFaq === idx ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                    {openFaq === idx && (
                      <p className="mt-3 text-sm leading-relaxed text-[#A6A39B]">{item.a}</p>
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
              <p className="font-mono text-xs font-medium uppercase tracking-[0.2em] text-[#C6A052]">
                Capabilities &amp; Multi-Agent Architecture
              </p>
              <h1 className="font-editorial mt-3 text-4xl font-semibold text-[#F4F0E7]">
                Eleven Specialist Agents Under One Command Core
              </h1>
              <p className="mt-4 text-base leading-relaxed text-[#A6A39B]">
                IRNIX routes voice, desktop, and mobile directives through Understand → Plan → Permission Check → Execute → Result while keeping sensitive capabilities explicitly gated.
              </p>
            </div>

            <div className="mt-12 grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
              {IRNIX_AGENTS.map((agent) => (
                <div
                  key={agent.id}
                  className="flex flex-col justify-between rounded-xl border border-[rgba(198,160,82,0.20)] bg-[#101112] p-6"
                >
                  <div>
                    <div className="flex items-center justify-between text-xs text-[#A6A39B]">
                      <span className="font-mono font-medium text-[#C6A052]">{agent.shortTitle}</span>
                      <span>Default {agent.defaultRisk} Risk</span>
                    </div>
                    <h2 className="mt-2 font-display text-lg font-semibold text-[#F4F0E7]">{agent.name}</h2>
                    <p className="mt-2 text-sm leading-relaxed text-[#A6A39B]">{agent.description}</p>
                  </div>
                  <div className="mt-5 border-t border-[rgba(198,160,82,0.14)] pt-3 text-xs text-[#F4F0E7]/85">
                    {agent.capabilities.join(' · ')}
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-12 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[rgba(198,160,82,0.24)] bg-[#171819] p-6">
              <div>
                <h3 className="font-display text-lg font-semibold text-[#F4F0E7]">
                  Test live multi-agent routing and Device Connector in Studio
                </h3>
                <p className="mt-1 text-sm text-[#A6A39B]">
                  Pair devices, build custom agents, and audit every execution step.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onLaunchStudio('agents')}
                className="irnix-transition rounded-lg bg-[#C6A052] px-5 py-2.5 text-sm font-semibold text-[#080909] hover:bg-[#E4C783]"
              >
                Open Agents Studio
              </button>
            </div>
          </section>
        )}

        {activePage === 'download' && (
          <DownloadCenter
            firebaseUser={firebaseUser}
            isAdmin={isAdmin}
            onNavigate={handleNav}
            onLaunchStudio={onLaunchStudio}
            onOpenWizard={() => setWizardOpen(true)}
            onDownloadLogged={onRefreshProfile}
          />
        )}

        {activePage === 'docs' && (
          <section className="mx-auto max-w-5xl px-6 py-16">
            <p className="font-mono text-xs font-medium uppercase tracking-[0.2em] text-[#C6A052]">
              Technical Documentation
            </p>
            <h1 className="font-editorial mt-3 text-4xl font-semibold text-[#F4F0E7]">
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
                  <div key={doc.title} className="rounded-xl border border-[rgba(198,160,82,0.20)] bg-[#101112] p-6">
                    <div className="flex items-center gap-3">
                      <Icon className="h-5 w-5 text-[#C6A052]" />
                      <h2 className="font-display text-xl font-semibold text-[#F4F0E7]">{doc.title}</h2>
                    </div>
                    <p className="mt-3 text-sm leading-relaxed text-[#A6A39B]">{doc.body}</p>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {activePage === 'about' && (
          <section className="mx-auto max-w-4xl px-6 py-16">
            <p className="font-mono text-xs font-medium uppercase tracking-[0.2em] text-[#C6A052]">
              About IRNIX AI Ecosystem
            </p>
            <h1 className="font-editorial mt-3 text-4xl font-semibold text-[#F4F0E7]">
              Transparent Cross-Device Intelligence for PC &amp; Mobile
            </h1>
            <div className="mt-8 space-y-5 text-base leading-relaxed text-[#A6A39B]">
              <p>
                IRNIX was engineered around strict transparency: a personal AI assistant across Windows (<strong className="text-[#F4F0E7]">IRNIX CAPITAL</strong>) and Android (<strong className="text-[#F4F0E7]">IRNIX RIVALRI</strong>) should operate exclusively with explicit consent, real cryptographic handshakes, and inspectable audit records.
              </p>
              <p>
                On Windows, IRNIX CAPITAL isolates desktop automation inside Electron with <code className="font-mono text-[#E4C783]">contextIsolation</code>, SQLite persistence, and DPAPI key encryption. On Android, IRNIX RIVALRI operates inside native Android 10+ <code className="font-mono text-[#E4C783]">MediaProjection</code>, <code className="font-mono text-[#E4C783]">AccessibilityService</code>, and <code className="font-mono text-[#E4C783]">CallScreeningService</code> OS sandboxes.
              </p>
            </div>
          </section>
        )}

        {activePage === 'faq' && (
          <section className="mx-auto max-w-4xl px-6 py-16">
            <p className="font-mono text-xs font-medium uppercase tracking-[0.2em] text-[#C6A052]">Support</p>
            <h1 className="font-editorial mt-3 text-4xl font-semibold text-[#F4F0E7]">
              Frequently Asked Questions
            </h1>
            <div className="mt-10 divide-y divide-[rgba(198,160,82,0.14)] rounded-xl border border-[rgba(198,160,82,0.22)] bg-[#101112]">
              {FAQ_ITEMS.map((item, idx) => (
                <div key={item.q} className="p-6">
                  <button
                    type="button"
                    aria-expanded={openFaq === idx}
                    onClick={() => setOpenFaq(openFaq === idx ? null : idx)}
                    className="flex w-full items-center justify-between gap-4 text-left"
                  >
                    <span className="font-display text-base font-semibold text-[#F4F0E7]">{item.q}</span>
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 text-[#C6A052] transition-transform ${
                        openFaq === idx ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {openFaq === idx && (
                    <p className="mt-3 text-sm leading-relaxed text-[#A6A39B]">{item.a}</p>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        {activePage === 'privacy' && (
          <section className="mx-auto max-w-4xl px-6 py-16">
            <p className="font-mono text-xs font-medium uppercase tracking-[0.2em] text-[#C6A052]">
              Legal · Updated December 2026
            </p>
            <h1 className="font-editorial mt-3 text-4xl font-semibold text-[#F4F0E7]">Privacy Policy</h1>
            <div className="mt-8 space-y-5 text-sm leading-relaxed text-[#A6A39B]">
              <p>
                <strong className="text-[#F4F0E7]">1. Local-First Data Storage:</strong> Conversations, personal memories, automation routines, and device audit logs stay in SQLite (<code className="font-mono text-[#E4C783]">irnix_shut.db</code>) under your control.
              </p>
              <p>
                <strong className="text-[#F4F0E7]">2. Zero Covert Screen or Mic Capture:</strong> Voice capture and Android <code className="font-mono text-[#E4C783]">MediaProjection</code> stream only when explicitly authorized by you with visible foreground indicators and instant stop controls.
              </p>
              <p>
                <strong className="text-[#F4F0E7]">3. Credential Protection:</strong> Paired device tokens verify using HMAC digests, and desktop secrets are sealed via Windows DPAPI.
              </p>
            </div>
          </section>
        )}

        {activePage === 'onekey' && (
          <OneKeyPortal isAdmin={isAdmin} onReturnWebsite={() => handleNav('dashboard')} />
        )}

        {activePage === 'terms' && (
          <section className="mx-auto max-w-4xl px-6 py-16">
            <p className="font-mono text-xs font-medium uppercase tracking-[0.2em] text-[#C6A052]">
              Legal · Updated December 2026
            </p>
            <h1 className="font-editorial mt-3 text-4xl font-semibold text-[#F4F0E7]">Terms of Service</h1>
            <div className="mt-8 space-y-5 text-sm leading-relaxed text-[#A6A39B]">
              <p>
                <strong className="text-[#F4F0E7]">1. Authorized Devices Only:</strong> IRNIX CAPITAL and IRNIX RIVALRI may only be paired across computers and mobile phones you own or are authorized to administer.
              </p>
              <p>
                <strong className="text-[#F4F0E7]">2. Explicit Permission Governance:</strong> Users are responsible for reviewing Medium/High-risk actions, Accessibility control, and Call Screening rules before confirming execution.
              </p>
            </div>
          </section>
        )}
      </main>

      {/* Footer */}
      <footer className="border-t border-[rgba(198,160,82,0.18)] bg-[#080909]">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-6 px-6 py-10 sm:flex-row sm:items-center">
          <div className="flex items-center gap-3">
            <BrandLogo size={24} />
            <span className="text-sm font-medium text-[#A6A39B]">
              IRNIX SHUT · IRNIX CAPITAL (Windows) &amp; IRNIX RIVALRI (Android) with Integrated IRNIX Terminal
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-6 text-xs text-[#A6A39B]">
            <button type="button" onClick={() => handleNav('onekey')} className="hover:text-[#E4C783]">
              ONEKEY
            </button>
            <button type="button" onClick={() => handleNav('download')} className="hover:text-[#E4C783]">
              Download
            </button>
            <button type="button" onClick={() => handleNav('docs')} className="hover:text-[#E4C783]">
              Documentation
            </button>
            <button type="button" onClick={() => handleNav('about')} className="hover:text-[#E4C783]">
              About
            </button>
            <button type="button" onClick={() => handleNav('privacy')} className="hover:text-[#E4C783]">
              Privacy Policy
            </button>
            <button type="button" onClick={() => handleNav('terms')} className="hover:text-[#E4C783]">
              Terms of Service
            </button>
            <span className="text-[#8F7545]">© 2026 IRNIX SHUT</span>
          </div>
        </div>
      </footer>

      <SetupWizardModal open={wizardOpen} onClose={() => setWizardOpen(false)} />
    </div>
  );
};
