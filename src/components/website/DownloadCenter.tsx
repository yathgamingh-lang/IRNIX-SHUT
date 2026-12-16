import React, { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  Globe,
  Laptop,
  Settings,
  ShieldCheck,
  Smartphone,
  Terminal,
  Usb,
} from 'lucide-react';
import { apiFetch } from '../../core/apiClient';
import type { CatalogReleaseEntry, EcosystemProductId } from '../../core/types';
import type { WebsitePage } from '../WebsitePortal';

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
  artifacts: PublicReleaseArtifact[];
  history?: Array<{
    version: string;
    cliVersion: string;
    releasedAt: string;
    notes: string;
  }>;
}

interface DownloadCenterProps {
  firebaseUser: User;
  isAdmin: boolean;
  onNavigate: (page: WebsitePage) => void;
  onLaunchStudio: (tab?: string) => void;
  onOpenWizard: () => void;
  onDownloadLogged?: () => Promise<void>;
}

function detectVisitorPlatform(): 'windows' | 'android' | 'other' {
  if (typeof navigator === 'undefined') return 'other';
  const ua = navigator.userAgent.toLowerCase();
  if (ua.includes('android')) return 'android';
  if (ua.includes('win')) return 'windows';
  return 'other';
}

const PRODUCT_ICON: Record<EcosystemProductId, React.ComponentType<{ className?: string }>> = {
  capital: Laptop,
  rivalri: Smartphone,
  onekey: Usb,
};

export const DownloadCenter: React.FC<DownloadCenterProps> = ({
  firebaseUser,
  isAdmin,
  onNavigate,
  onLaunchStudio,
  onOpenWizard,
  onDownloadLogged,
}) => {
  const [catalog, setCatalog] = useState<CatalogReleaseEntry[]>([]);
  const [manifest, setManifest] = useState<PublicReleaseManifest | null>(null);
  const [loading, setLoading] = useState(true);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [installChannel, setInstallChannel] = useState<'github' | 'server'>('github');
  const [ghOwner, setGhOwner] = useState('yathgamingh-lang');
  const [ghRepo, setGhRepo] = useState('IRNIX-SHUT');

  const visitorPlatform = detectVisitorPlatform();

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([
      apiFetch('/api/releases/catalog', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)),
      apiFetch('/api/releases/manifest.json', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)),
    ])
      .then(([catData, manData]: [{ catalog?: CatalogReleaseEntry[] } | null, PublicReleaseManifest | null]) => {
        if (!active) return;
        if (catData?.catalog) setCatalog(catData.catalog);
        if (manData) {
          setManifest(manData);
          if (manData.githubRepo && manData.githubRepo.includes('/')) {
            const [o, r] = manData.githubRepo.split('/');
            if (o) setGhOwner(o);
            if (r) setGhRepo(r);
          }
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const copyText = async (key: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const logProductDownload = async (entry: CatalogReleaseEntry) => {
    try {
      const token = await firebaseUser.getIdToken();
      await apiFetch('/api/account/downloads', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          productId: entry.productId,
          version: entry.version,
          artifactName: `${entry.productName} (${entry.buildNumber})`,
          downloadUrl: entry.downloadUrl,
          platform: entry.platform,
        }),
      });
      await onDownloadLogged?.();
    } catch {
      // Non-blocking audit log
    }
  };

  const liveOrigin = manifest?.baseUrl || (typeof window !== 'undefined' ? window.location.origin : '');
  const cleanOwner = ghOwner.trim().replace(/[^a-zA-Z0-9-]/g, '') || 'yathgamingh-lang';
  const cleanRepo = ghRepo.trim().replace(/[^a-zA-Z0-9._-]/g, '') || 'IRNIX-SHUT';
  const githubRawCommand = `irm https://raw.githubusercontent.com/${cleanOwner}/${cleanRepo}/main/install.ps1 | iex`;
  const githubReleaseCommand = `irm https://github.com/${cleanOwner}/${cleanRepo}/releases/latest/download/install.ps1 | iex`;
  const serverDirectCommand = `irm ${liveOrigin}/install.ps1 | iex`;
  const oneLineCommand = installChannel === 'github' ? githubRawCommand : serverDirectCommand;

  return (
    <section className="mx-auto max-w-7xl px-6 py-12">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[rgba(198,160,82,0.20)] pb-6">
        <div className="max-w-3xl">
          <p className="font-mono text-xs font-medium uppercase tracking-[0.2em] text-[#C6A052]">
            Official IRNIX SHUT Distribution Center
          </p>
          <h1 className="font-editorial mt-2 text-3xl font-semibold text-[#F4F0E7] sm:text-4xl">
            Downloads for CAPITAL, RIVALRI &amp; ONEKEY
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[#A6A39B]">
            Every release card reflects the live server catalog. Links are never fabricated — unbuilt CI artifacts explicitly show their real build status.
          </p>
        </div>
        <div className="rounded-lg border border-[rgba(198,160,82,0.22)] bg-[#101112] px-3.5 py-2 font-mono text-xs text-[#A6A39B]">
          Detected OS: <span className="text-[#E4C783] uppercase">{visitorPlatform}</span>
        </div>
      </div>

      {/* Three Product Release Cards */}
      <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-3">
        {loading && catalog.length === 0 ? (
          <div className="col-span-full rounded-xl border border-[rgba(198,160,82,0.20)] bg-[#101112] p-8 text-center text-xs text-[#A6A39B]">
            Loading live release catalog…
          </div>
        ) : (
          catalog.map((item) => {
            const Icon = PRODUCT_ICON[item.productId];
            const highlighted =
              (visitorPlatform === 'windows' && item.productId === 'capital') ||
              (visitorPlatform === 'android' && item.productId !== 'capital');
            const statusLabel =
              item.productId === 'onekey'
                ? 'Live Web App & Installable PWA'
                : item.downloadStatus === 'verified_available'
                  ? 'Verified Direct Binary'
                  : item.downloadStatus === 'release_page_linked'
                    ? 'External Release / Archive Link'
                    : 'BUILD PENDING';

            return (
              <article
                key={item.productId}
                className={`flex flex-col justify-between rounded-xl border bg-[#101112] p-6 ${
                  highlighted ? 'border-[#C6A052]/65' : 'border-[rgba(198,160,82,0.20)]'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-2 font-mono font-semibold uppercase text-[#C6A052]">
                      <Icon className="h-4 w-4" />
                      {item.productName}
                    </span>
                    <span className="font-mono text-[#A6A39B] tabular-nums">v{item.version}</span>
                  </div>

                  <p className="mt-2 text-xs font-medium text-[#F4F0E7]">{item.tagline}</p>

                  <dl className="mt-4 space-y-1.5 border-y border-[rgba(198,160,82,0.14)] py-3 font-mono text-[11px] text-[#A6A39B] tabular-nums">
                    <div className="flex justify-between gap-2">
                      <dt>Build</dt>
                      <dd className="text-[#F4F0E7]">{item.buildNumber}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt>Release Date</dt>
                      <dd className="text-[#F4F0E7]">{item.releaseDate}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt>Platform</dt>
                      <dd className="text-right text-[#F4F0E7]">{item.platform}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt>Package Size</dt>
                      <dd className="text-[#F4F0E7]">{item.fileSize || 'BUILD PENDING'}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt>Status</dt>
                      <dd
                        className={
                          item.downloadStatus === 'verified_available'
                            ? 'text-[#34D399]'
                            : item.downloadStatus === 'release_page_linked'
                              ? 'text-[#E4C783]'
                              : 'text-[#C6A052]'
                        }
                      >
                        {statusLabel}
                      </dd>
                    </div>
                  </dl>

                  <p className="mt-3 text-xs leading-relaxed text-[#A6A39B]">{item.changelog}</p>

                  {item.sha256 ? (
                    <div className="mt-3 rounded-lg border border-[rgba(198,160,82,0.16)] bg-[#080909] p-2.5">
                      <div className="flex items-center justify-between font-mono text-[10px] text-[#8F7545]">
                        <span>SHA-256 CHECKSUM</span>
                        <button
                          type="button"
                          onClick={() => void copyText(item.productId, item.sha256)}
                          className="text-[#C6A052] hover:text-[#E4C783] hover:underline"
                        >
                          {copiedKey === item.productId ? 'Copied' : 'Copy'}
                        </button>
                      </div>
                      <div className="mt-1 font-mono text-[10px] break-all text-[#F4F0E7]/85">{item.sha256}</div>
                    </div>
                  ) : null}
                </div>

                <div className="mt-6 space-y-2.5">
                  {item.productId === 'onekey' ? (
                    <div className="rounded-lg border border-[#C6A052]/30 bg-[#171819] p-3 text-[11px] leading-relaxed text-[#A6A39B]">
                      <div className="font-mono font-semibold text-[#34D399]">
                        NO APK REQUIRED · INSTALLABLE PWA
                      </div>
                      <p className="mt-1 text-[#A6A39B]">
                        IRNIX ONEKEY runs directly in Chrome/Safari with real WebUSB detection and Add to Home Screen installation — no APK download needed.
                      </p>
                    </div>
                  ) : item.downloadUrl ? (
                    <a
                      href={item.downloadUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => void logProductDownload(item)}
                      className="irnix-transition flex w-full items-center justify-center gap-2 rounded-lg bg-[#C6A052] px-4 py-2.5 text-xs font-semibold text-[#080909] hover:bg-[#E4C783]"
                    >
                      <Download className="h-4 w-4" />
                      <span>
                        {item.downloadStatus === 'verified_available'
                          ? `Download ${item.productName}`
                          : `Open ${item.productName} Release Link`}
                      </span>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  ) : (
                    <div className="rounded-lg border border-[#C6A052]/30 bg-[#171819] p-3 text-[11px] leading-relaxed text-[#A6A39B]">
                      <div className="font-mono font-semibold text-[#E4C783]">
                        BUILD PENDING
                      </div>
                      <p className="mt-1 text-[#A6A39B]">
                        Artifact not yet published. Set a verified HTTPS installer URL and SHA-256 checksum inside Admin Dashboard -&gt; Product Releases.
                      </p>
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => onNavigate('admin')}
                          className="mt-2 inline-flex items-center gap-1 rounded border border-[rgba(198,160,82,0.28)] bg-[#080909] px-2.5 py-1 text-[11px] font-medium text-[#E4C783] hover:border-[#C6A052]"
                        >
                          <Settings className="h-3 w-3 text-[#C6A052]" />
                          <span>Configure in Admin</span>
                        </button>
                      )}
                    </div>
                  )}

                  {item.productId === 'onekey' && (
                    <button
                      type="button"
                      onClick={() => onNavigate('onekey')}
                      className="irnix-transition flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#C6A052] px-4 py-2.5 text-xs font-semibold text-[#080909] hover:bg-[#E4C783]"
                    >
                      <span>Launch ONEKEY Web &amp; PWA</span>
                    </button>
                  )}

                  {item.productId === 'capital' && (
                    <button
                      type="button"
                      onClick={() => onLaunchStudio('overview')}
                      className="irnix-transition flex w-full items-center justify-center gap-1.5 rounded-lg border border-[rgba(198,160,82,0.22)] bg-[#171819] px-4 py-2 text-xs font-medium text-[#F4F0E7] hover:border-[#C6A052] hover:text-[#E4C783]"
                    >
                      <span>Open Capital Web Studio</span>
                    </button>
                  )}
                </div>
              </article>
            );
          })
        )}
      </div>

      {/* One-Command Global PowerShell CLI Installer */}
      <div className="mt-8 rounded-xl border border-[rgba(198,160,82,0.20)] bg-[#101112] p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Terminal className="h-5 w-5 text-[#C6A052]" />
            <div>
              <h2 className="font-display text-lg font-semibold text-[#F4F0E7]">
                IRNIX SHUT Terminal — Windows
              </h2>
              <p className="text-xs text-[#A6A39B]">
                Installs <code className="font-mono text-[#E4C783]">irnix</code> &amp;{' '}
                <code className="font-mono text-[#E4C783]">agy</code> commands on Windows 10/11 with SHA-256 verification.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-[rgba(198,160,82,0.22)] bg-[#080909] p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setInstallChannel('github')}
                className={`rounded-md px-3 py-1 font-medium ${
                  installChannel === 'github' ? 'bg-[#C6A052] text-[#080909]' : 'text-[#A6A39B] hover:text-[#F4F0E7]'
                }`}
              >
                GitHub Releases
              </button>
              <button
                type="button"
                onClick={() => setInstallChannel('server')}
                className={`rounded-md px-3 py-1 font-medium ${
                  installChannel === 'server' ? 'bg-[#C6A052] text-[#080909]' : 'text-[#A6A39B] hover:text-[#F4F0E7]'
                }`}
              >
                Direct Host
              </button>
            </div>
            <a
              href="/install.ps1"
              download="install.ps1"
              className="irnix-transition inline-flex items-center gap-1.5 rounded-lg border border-[rgba(198,160,82,0.24)] bg-[#171819] px-3 py-1.5 text-xs font-medium text-[#E4C783] hover:border-[#C6A052]"
            >
              <Download className="h-3.5 w-3.5" />
              <span>install.ps1</span>
            </a>
            <a
              href="/api/releases/download/cli-bundle"
              download={`IRNIX-SHUT-CLI-Bundle-${manifest?.cliVersion || '1.0.0'}.zip`}
              className="irnix-transition inline-flex items-center gap-1.5 rounded-lg border border-[rgba(198,160,82,0.36)] bg-[#C6A052]/12 px-3 py-1.5 text-xs font-medium text-[#E4C783] hover:bg-[#C6A052]/20"
            >
              <Download className="h-3.5 w-3.5" />
              <span>CLI Bundle (.zip)</span>
            </a>
          </div>
        </div>

        <dl className="mt-4 grid grid-cols-2 gap-3 rounded-lg border border-[rgba(198,160,82,0.16)] bg-[#080909] px-4 py-3 font-mono text-[11px] text-[#A6A39B] sm:grid-cols-4">
          <div>
            <dt className="text-[#8F7545]">Version</dt>
            <dd className="mt-0.5 text-[#F4F0E7] tabular-nums">v{manifest?.cliVersion || '1.0.0'}</dd>
          </div>
          <div>
            <dt className="text-[#8F7545]">Platform</dt>
            <dd className="mt-0.5 text-[#F4F0E7]">Windows 10 / 11 (x64)</dd>
          </div>
          <div>
            <dt className="text-[#8F7545]">CLI Bundle Size</dt>
            <dd className="mt-0.5 text-[#F4F0E7] tabular-nums">
              {(() => {
                const cliArt = manifest?.artifacts.find((a) => a.id === 'cli-bundle');
                return cliArt ? `${(cliArt.sizeBytes / 1024).toFixed(1)} KB` : 'Loading…';
              })()}
            </dd>
          </div>
          <div>
            <dt className="text-[#8F7545]">Standalone CLI EXEs</dt>
            <dd className="mt-0.5 text-[#C6A052]">
              BUILD PENDING ({manifest?.history?.[0]?.releasedAt || 'CI Release'})
            </dd>
          </div>
        </dl>

        {installChannel === 'github' && (
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block text-[11px] text-[#A6A39B]">
              GitHub Owner
              <input
                type="text"
                value={ghOwner}
                onChange={(e) => setGhOwner(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[rgba(198,160,82,0.20)] bg-[#171819] px-3 py-1.5 font-mono text-xs text-[#F4F0E7] focus:border-[#C6A052] focus:outline-none"
              />
            </label>
            <label className="block text-[11px] text-[#A6A39B]">
              GitHub Repository
              <input
                type="text"
                value={ghRepo}
                onChange={(e) => setGhRepo(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[rgba(198,160,82,0.20)] bg-[#171819] px-3 py-1.5 font-mono text-xs text-[#F4F0E7] focus:border-[#C6A052] focus:outline-none"
              />
            </label>
          </div>
        )}

        <div className="mt-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[rgba(198,160,82,0.22)] bg-[#080909] px-4 py-3">
            <code className="overflow-x-auto font-mono text-xs text-[#E4C783] sm:text-sm">{oneLineCommand}</code>
            <button
              type="button"
              onClick={() => void copyText('cli-main', oneLineCommand)}
              className="irnix-transition inline-flex shrink-0 items-center gap-1.5 rounded-md bg-[#C6A052] px-3 py-1.5 text-xs font-semibold text-[#080909] hover:bg-[#E4C783]"
            >
              {copiedKey === 'cli-main' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copiedKey === 'cli-main' ? 'Copied' : 'Copy Command'}</span>
            </button>
          </div>

          {installChannel === 'github' && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[rgba(198,160,82,0.14)] bg-[#080909] px-4 py-2.5">
              <code className="overflow-x-auto font-mono text-xs text-[#A6A39B]">{githubReleaseCommand}</code>
              <button
                type="button"
                onClick={() => void copyText('cli-rel', githubReleaseCommand)}
                className="irnix-transition inline-flex shrink-0 items-center gap-1 rounded border border-[rgba(198,160,82,0.22)] px-2.5 py-1 text-[11px] font-medium text-[#E4C783] hover:border-[#C6A052]"
              >
                <Copy className="h-3 w-3" />
                <span>{copiedKey === 'cli-rel' ? 'Copied' : 'Copy Release'}</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Self-Build Source Bundles & SHA-256 Manifest */}
      <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-2">
        <div className="flex flex-col justify-between rounded-xl border border-[rgba(198,160,82,0.20)] bg-[#101112] p-6">
          <div>
            <h3 className="font-display text-lg font-semibold text-[#F4F0E7]">Self-Build Source &amp; Setup Bundles</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-[#A6A39B]">
              Includes Windows Electron desktop source, Kotlin RIVALRI Android project, PowerShell setup scripts, and CI workflows.
            </p>
          </div>
          <div className="mt-5 flex flex-wrap gap-2.5">
            <a
              href="/api/download/windows-installer"
              download="IRNIX-SHUT-Windows-Setup-2.0.0.zip"
              className="irnix-transition inline-flex items-center gap-1.5 rounded-lg border border-[rgba(198,160,82,0.36)] bg-[#C6A052]/12 px-4 py-2 text-xs font-semibold text-[#E4C783] hover:bg-[#C6A052]/20"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Windows Setup Bundle (.zip)</span>
            </a>
            <a
              href="/api/download/source-zip"
              download="IRNIX-SHUT-Source.zip"
              className="irnix-transition inline-flex items-center gap-1.5 rounded-lg border border-[rgba(198,160,82,0.20)] bg-[#171819] px-4 py-2 text-xs font-medium text-[#F4F0E7] hover:border-[#C6A052]"
            >
              <FileCode2 className="h-3.5 w-3.5 text-[#C6A052]" />
              <span>Full Source (.zip)</span>
            </a>
            <button
              type="button"
              onClick={onOpenWizard}
              className="irnix-transition rounded-lg border border-[rgba(198,160,82,0.18)] bg-[#080909] px-4 py-2 text-xs font-medium text-[#A6A39B] hover:border-[#C6A052] hover:text-[#F4F0E7]"
            >
              Setup Guide
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-[rgba(198,160,82,0.20)] bg-[#101112] p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-lg font-semibold text-[#F4F0E7]">Server Artifact SHA-256 Manifest</h3>
              <p className="mt-1 text-xs text-[#A6A39B]">
                Channel: {manifest?.channel || 'stable'} · Live digests from /api/releases/manifest.json
              </p>
            </div>
            <div className="flex gap-2 text-xs">
              <a
                href="/api/releases/manifest.json"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-lg border border-[rgba(198,160,82,0.22)] bg-[#171819] px-2.5 py-1.5 font-mono text-[#E4C783] hover:border-[#C6A052]"
              >
                <Globe className="h-3 w-3" />
                <span>JSON</span>
              </a>
              <a
                href="/api/releases/SHA256SUMS.txt"
                download="SHA256SUMS.txt"
                className="inline-flex items-center gap-1 rounded-lg border border-[rgba(198,160,82,0.22)] bg-[#171819] px-2.5 py-1.5 font-mono text-[#E4C783] hover:border-[#C6A052]"
              >
                <ShieldCheck className="h-3 w-3" />
                <span>SHA256SUMS</span>
              </a>
            </div>
          </div>

          <div className="mt-4 max-h-40 space-y-2 overflow-y-auto text-xs">
            {(manifest?.artifacts || []).map((art) => (
              <div
                key={art.id}
                className="flex items-center justify-between gap-3 rounded-lg border border-[rgba(198,160,82,0.14)] bg-[#080909] px-3 py-2"
              >
                <a href={art.url} className="truncate font-mono text-[#E4C783] hover:underline">
                  {art.filename}
                </a>
                <span className="shrink-0 font-mono text-[11px] text-[#A6A39B] tabular-nums">
                  {(art.sizeBytes / 1024).toFixed(1)} KB
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
};
