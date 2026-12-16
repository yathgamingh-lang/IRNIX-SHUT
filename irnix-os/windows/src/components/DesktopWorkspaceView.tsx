import React, { useMemo, useState } from 'react';
import {
  AppWindow,
  FolderOpen,
  HardDrive,
  Image as ImageIcon,
  LayoutGrid,
  Monitor,
  Pin,
  PinOff,
  RotateCcw,
  Search,
  Sparkles,
  Terminal,
} from 'lucide-react';
import type {
  CompatibilityReport,
  LauncherAppItem,
  OsPreferences,
  OsSectionId,
  SystemTelemetry,
} from '../types';

interface DesktopWorkspaceViewProps {
  compat: CompatibilityReport | null;
  telemetry: SystemTelemetry | null;
  preferences: OsPreferences;
  wallpaperDataUrl: string | null;
  launcherItems: LauncherAppItem[];
  onNavigateSection: (section: OsSectionId) => void;
  onUpdatePreferences: (patch: Partial<OsPreferences>) => Promise<void>;
  onResetPreferences: () => Promise<void>;
  onPickWallpaper: () => Promise<void>;
  onOpenExplorer: (folderKey: string) => Promise<void>;
  onLaunchApp: (appKey: string) => Promise<void>;
  onLaunchShortcut: (shortcutPath: string) => Promise<void>;
  onOpenSettings: (key: string) => Promise<void>;
}

const WALLPAPER_PRESETS: Array<{
  id: OsPreferences['wallpaperPreset'];
  label: string;
  bgClass: string;
}> = [
  {
    id: 'obsidian-grid',
    label: 'Obsidian Grid',
    bgClass: 'bg-[radial-gradient(circle_at_top_right,rgba(198,160,82,0.14),transparent_48%),linear-gradient(135deg,#080909,#141517)]',
  },
  {
    id: 'champagne-gold',
    label: 'Champagne Gold',
    bgClass: 'bg-[radial-gradient(circle_at_bottom_left,rgba(228,199,131,0.18),transparent_55%),linear-gradient(160deg,#080909,#171510)]',
  },
  {
    id: 'crimson-sector',
    label: 'Crimson Sector',
    bgClass: 'bg-[radial-gradient(circle_at_top_left,rgba(201,91,91,0.16),transparent_52%),linear-gradient(150deg,#080909,#140f10)]',
  },
  {
    id: 'carbon-monolith',
    label: 'Carbon Monolith',
    bgClass: 'bg-[linear-gradient(180deg,#080909,#101112)]',
  },
];

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let val = bytes;
  let i = 0;
  while (val >= 1024 && i < units.length - 1) {
    val /= 1024;
    i += 1;
  }
  return `${val.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export const DesktopWorkspaceView: React.FC<DesktopWorkspaceViewProps> = ({
  compat,
  telemetry,
  preferences,
  wallpaperDataUrl,
  launcherItems,
  onNavigateSection,
  onUpdatePreferences,
  onResetPreferences,
  onPickWallpaper,
  onOpenExplorer,
  onLaunchApp,
  onLaunchShortcut,
  onOpenSettings,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('All');

  const activePreset =
    WALLPAPER_PRESETS.find((w) => w.id === preferences.wallpaperPreset) || WALLPAPER_PRESETS[0];

  const categories = useMemo(() => {
    const unique = Array.from(new Set(launcherItems.map((i) => i.category)));
    return ['All', ...unique];
  }, [launcherItems]);

  const filteredLauncher = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return launcherItems.filter((item) => {
      const catMatch = categoryFilter === 'All' || item.category === categoryFilter;
      const qMatch =
        !q ||
        item.name.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q);
      return catMatch && qMatch;
    });
  }, [launcherItems, searchQuery, categoryFilter]);

  const pinnedItems = useMemo(
    () => launcherItems.filter((i) => preferences.dockPinnedIds.includes(i.id)),
    [launcherItems, preferences.dockPinnedIds]
  );

  const handleTriggerItem = (item: LauncherAppItem) => {
    switch (item.targetType) {
      case 'explorer-folder':
        void onOpenExplorer(item.targetKey);
        break;
      case 'allowlisted-app':
        void onLaunchApp(item.targetKey);
        break;
      case 'ms-settings':
        void onOpenSettings(item.targetKey);
        break;
      case 'discovered-shortcut':
        void onLaunchShortcut(item.targetKey);
        break;
      case 'irnix-module':
        onNavigateSection(item.targetKey as OsSectionId);
        break;
    }
  };

  const togglePin = (id: string) => {
    const exists = preferences.dockPinnedIds.includes(id);
    const next = exists
      ? preferences.dockPinnedIds.filter((p) => p !== id)
      : [...preferences.dockPinnedIds, id];
    void onUpdatePreferences({ dockPinnedIds: next });
  };

  return (
    <div className="space-y-6">
      {/* Wallpaper Stage Header */}
      <section
        className={`relative overflow-hidden rounded-xl border border-[#C6A052]/20 p-6 ${activePreset.bgClass}`}
        style={
          wallpaperDataUrl
            ? {
                backgroundImage: `linear-gradient(180deg,rgba(8,9,9,0.72),rgba(8,9,9,0.92)),url(${wallpaperDataUrl})`,
                backgroundSize: 'cover',
                backgroundPosition: 'center',
              }
            : undefined
        }
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#C6A052]">
              IRNIX OS · WINDOWS PRODUCTIVITY LAYER
            </p>
            <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-[#F4F0E7]">
              {telemetry?.hostname || 'Windows Workstation'}
            </h1>
            <p className="mt-1 text-sm text-[#F4F0E7]/85">
              {compat?.edition || telemetry?.osCaption || 'Detecting host OS'}
              {compat?.buildNumber ? ` · Build ${compat.buildNumber}` : ''}
              {compat?.releaseId ? ` (${compat.releaseId})` : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void onOpenExplorer('this-pc')}
              className="inline-flex items-center gap-2 rounded-lg border border-[#C6A052]/25 bg-[#101112]/90 px-3.5 py-2 text-xs font-semibold text-[#F4F0E7] transition-colors hover:border-[#C6A052]/55 hover:bg-[#171819]"
            >
              <HardDrive className="h-3.5 w-3.5 text-[#C6A052]" />
              <span>This PC</span>
            </button>
            <button
              type="button"
              onClick={() => void onLaunchApp('powershell')}
              className="inline-flex items-center gap-2 rounded-lg border border-[#C6A052]/25 bg-[#101112]/90 px-3.5 py-2 text-xs font-semibold text-[#F4F0E7] transition-colors hover:border-[#C6A052]/55 hover:bg-[#171819]"
            >
              <Terminal className="h-3.5 w-3.5 text-[#C6A052]" />
              <span>PowerShell</span>
            </button>
          </div>
        </div>

        {/* Live Telemetry Summary Row */}
        {preferences.showDesktopWidgets && (
          <div className="mt-6 grid grid-cols-2 gap-3 border-t border-[#C6A052]/20 pt-5 sm:grid-cols-4">
            <div>
              <div className="text-[11px] text-[#A6A39B]">CPU Utilization</div>
              <div className="mt-0.5 font-mono text-lg font-bold text-[#F4F0E7] tabular-nums">
                {telemetry?.cpuUsagePercent !== null && telemetry?.cpuUsagePercent !== undefined
                  ? `${telemetry.cpuUsagePercent}%`
                  : 'N/A'}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[#A6A39B]">Memory Allocated</div>
              <div className="mt-0.5 font-mono text-lg font-bold text-[#F4F0E7] tabular-nums">
                {telemetry ? `${telemetry.ramUsedPercent}%` : '—'}
              </div>
              <div className="font-mono text-[11px] text-[#A6A39B] tabular-nums">
                {telemetry ? `${formatBytes(telemetry.ramUsedBytes)} / ${formatBytes(telemetry.ramTotalBytes)}` : ''}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[#A6A39B]">Primary Volume</div>
              <div className="mt-0.5 font-mono text-lg font-bold text-[#F4F0E7] tabular-nums">
                {telemetry?.disks[0] ? `${telemetry.disks[0].usedPercent}%` : 'N/A'}
              </div>
              <div className="font-mono text-[11px] text-[#A6A39B] tabular-nums">
                {telemetry?.disks[0]
                  ? `${telemetry.disks[0].drive} ${formatBytes(telemetry.disks[0].freeBytes)} free`
                  : 'Windows CIM required'}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[#A6A39B]">Privileges</div>
              <div className="mt-0.5 font-mono text-lg font-bold text-[#F4F0E7]">
                {compat?.isAdmin === true
                  ? 'Administrator'
                  : compat?.isAdmin === false
                    ? 'Standard User'
                    : 'Fallback'}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Pinned Dock Strip */}
      <section className="rounded-xl border border-[#C6A052]/20 bg-[#101112] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-sm font-bold text-[#F4F0E7]">IRNIX Dock &amp; Explorer Shortcuts</h2>
            <p className="text-xs text-[#A6A39B]">
              Dock orientation: <span className="font-mono text-[#F4F0E7]/85">{preferences.dockPosition}</span> ·{' '}
              <span className="tabular-nums">{pinnedItems.length}</span> pinned action(s)
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(['desktop', 'documents', 'downloads', 'pictures'] as const).map((folder) => (
              <button
                key={folder}
                type="button"
                onClick={() => void onOpenExplorer(folder)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#C6A052]/20 bg-[#080909] px-2.5 py-1.5 text-xs font-medium capitalize text-[#F4F0E7]/85 transition-colors hover:border-[#C6A052]/45 hover:text-[#F4F0E7]"
              >
                <FolderOpen className="h-3.5 w-3.5 text-[#C6A052]" />
                <span>{folder}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2.5 border-t border-[#C6A052]/20 pt-4">
          {pinnedItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => handleTriggerItem(item)}
              className="inline-flex items-center gap-2 rounded-lg border border-[#C6A052]/20 bg-[#171819] px-3.5 py-2 text-xs font-semibold text-[#F4F0E7] transition-colors hover:border-[#C6A052]/55 hover:text-[#E4C783]"
            >
              <AppWindow className="h-3.5 w-3.5 text-[#C6A052]" />
              <span>{item.name}</span>
            </button>
          ))}
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Start Menu-Style Application Launcher */}
        <section className="rounded-xl border border-[#C6A052]/20 bg-[#101112] p-5 xl:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <LayoutGrid className="h-4 w-4 text-[#C6A052]" />
              <h2 className="font-display text-base font-bold text-[#F4F0E7]">Start Menu Launcher</h2>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-[#A6A39B]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search apps, tools, Explorer..."
                className="w-full rounded-lg border border-[#C6A052]/25 bg-[#080909] py-1.5 pr-3 pl-8 text-xs text-[#F4F0E7] placeholder:text-[#A6A39B] focus:border-[#C6A052]/60 focus:outline-none"
              />
            </div>
          </div>

          <div className="mt-4 flex flex-wrap gap-1.5 border-b border-[#C6A052]/20 pb-3">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  categoryFilter === cat
                    ? 'bg-[#C6A052] font-semibold text-[#080909]'
                    : 'bg-[#080909] text-[#A6A39B] hover:text-[#F4F0E7]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="mt-4 divide-y divide-[#C6A052]/10">
            {filteredLauncher.map((item) => {
              const isPinned = preferences.dockPinnedIds.includes(item.id);
              return (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                >
                  <button
                    type="button"
                    onClick={() => handleTriggerItem(item)}
                    className="flex min-w-0 flex-1 items-center gap-3 text-left transition-colors hover:text-[#E4C783]"
                  >
                    <Monitor className="h-4 w-4 shrink-0 text-[#A6A39B]" />
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-[#F4F0E7]">{item.name}</div>
                      <div className="truncate text-xs text-[#A6A39B]">{item.description}</div>
                    </div>
                  </button>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="font-mono text-[10px] text-[#A6A39B]">{item.category}</span>
                    <button
                      type="button"
                      onClick={() => togglePin(item.id)}
                      title={isPinned ? 'Unpin from IRNIX Dock' : 'Pin to IRNIX Dock'}
                      className="rounded-md border border-[#C6A052]/20 bg-[#080909] p-1.5 text-[#A6A39B] transition-colors hover:border-[#C6A052]/45 hover:text-[#E4C783]"
                    >
                      {isPinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </div>
              );
            })}
            {filteredLauncher.length === 0 && (
              <p className="py-6 text-center text-xs text-[#A6A39B]">
                No launcher items match "{searchQuery}".
              </p>
            )}
          </div>
        </section>

        {/* Wallpaper & Workspace Preferences */}
        <section className="space-y-5 rounded-xl border border-[#C6A052]/20 bg-[#101112] p-5 xl:col-span-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[#C6A052]" />
              <h2 className="font-display text-base font-bold text-[#F4F0E7]">Appearance &amp; Dock</h2>
            </div>
            <button
              type="button"
              onClick={() => void onResetPreferences()}
              className="inline-flex items-center gap-1 text-xs text-[#A6A39B] hover:text-[#F4F0E7]"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Reset</span>
            </button>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#A6A39B]">Wallpaper Theme</label>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {WALLPAPER_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() =>
                    void onUpdatePreferences({
                      wallpaperPreset: preset.id,
                      customWallpaperPath: null,
                    })
                  }
                  className={`rounded-lg border p-2.5 text-left text-xs font-medium transition-colors ${
                    preferences.wallpaperPreset === preset.id && !preferences.customWallpaperPath
                      ? 'border-[#C6A052] bg-[#171819] text-[#F4F0E7]'
                      : 'border-[#C6A052]/20 bg-[#080909] text-[#A6A39B] hover:text-[#F4F0E7]'
                  }`}
                >
                  <div className={`mb-2 h-6 w-full rounded ${preset.bgClass} border border-[#C6A052]/20`} />
                  <span>{preset.label}</span>
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => void onPickWallpaper()}
              className="mt-2.5 flex w-full items-center justify-center gap-2 rounded-lg border border-[#C6A052]/25 bg-[#080909] px-3 py-2 text-xs font-semibold text-[#F4F0E7] transition-colors hover:border-[#C6A052]/55 hover:bg-[#171819]"
            >
              <ImageIcon className="h-3.5 w-3.5 text-[#C6A052]" />
              <span>
                {preferences.customWallpaperPath ? 'Change Custom Image...' : 'Choose Local Image...'}
              </span>
            </button>
          </div>

          <div className="border-t border-[#C6A052]/20 pt-4">
            <label className="block text-xs font-medium text-[#A6A39B]">Dock Position</label>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {(['bottom', 'left', 'right'] as const).map((pos) => (
                <button
                  key={pos}
                  type="button"
                  onClick={() => void onUpdatePreferences({ dockPosition: pos })}
                  className={`rounded-md border px-2.5 py-1.5 text-xs font-semibold capitalize transition-colors ${
                    preferences.dockPosition === pos
                      ? 'border-[#C6A052] bg-[#C6A052]/10 text-[#E4C783]'
                      : 'border-[#C6A052]/20 bg-[#080909] text-[#A6A39B] hover:text-[#F4F0E7]'
                  }`}
                >
                  {pos}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3 border-t border-[#C6A052]/20 pt-4 text-xs">
            <label className="flex cursor-pointer items-center justify-between gap-2">
              <span className="text-[#F4F0E7]/85">Show telemetry strip on desktop</span>
              <input
                type="checkbox"
                checked={preferences.showDesktopWidgets}
                onChange={(e) => void onUpdatePreferences({ showDesktopWidgets: e.target.checked })}
                className="h-4 w-4 accent-[#C6A052]"
              />
            </label>
            <label className="flex cursor-pointer items-center justify-between gap-2">
              <span className="text-[#F4F0E7]/85">Compact density layout</span>
              <input
                type="checkbox"
                checked={preferences.compactDensity}
                onChange={(e) => void onUpdatePreferences({ compactDensity: e.target.checked })}
                className="h-4 w-4 accent-[#C6A052]"
              />
            </label>
            <label className="flex cursor-pointer items-center justify-between gap-2">
              <span className="text-[#F4F0E7]/85">Start IRNIX OS on Windows sign-in</span>
              <input
                type="checkbox"
                checked={preferences.launchAtLogin}
                onChange={(e) => void onUpdatePreferences({ launchAtLogin: e.target.checked })}
                className="h-4 w-4 accent-[#C6A052]"
              />
            </label>
          </div>
        </section>
      </div>
    </div>
  );
};
