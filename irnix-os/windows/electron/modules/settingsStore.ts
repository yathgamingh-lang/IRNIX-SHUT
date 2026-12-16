import fs from 'node:fs';
import path from 'node:path';
import type { AccentTone, DockPosition, OsPreferences, WallpaperPresetId } from './types.js';

export const DEFAULT_BACKEND_URL = 'https://irnix-shut.onrender.com';

const VALID_DOCK_POSITIONS = new Set<DockPosition>(['bottom', 'left', 'right']);
const VALID_ACCENT_TONES = new Set<AccentTone>(['gold', 'crimson', 'steel']);
const VALID_WALLPAPERS = new Set<WallpaperPresetId>([
  'obsidian-grid',
  'champagne-gold',
  'crimson-sector',
  'carbon-monolith',
]);

export function getDefaultPreferences(): OsPreferences {
  return {
    schemaVersion: 1,
    dockPosition: 'bottom',
    dockAutoHide: false,
    dockPinnedIds: [
      'explorer-this-pc',
      'explorer-documents',
      'explorer-downloads',
      'ms-windows-update',
      'irnix-control-center',
      'irnix-windhawk',
      'irnix-rainmeter',
      'irnix-backup',
    ],
    wallpaperPreset: 'obsidian-grid',
    customWallpaperPath: null,
    accentTone: 'gold',
    compactDensity: false,
    showDesktopWidgets: true,
    backendUrl: DEFAULT_BACKEND_URL,
    launchAtLogin: false,
    lastBackupId: null,
    updatedAt: new Date().toISOString(),
  };
}

function sanitizePinnedIds(input: unknown, fallback: string[]): string[] {
  if (!Array.isArray(input)) return [...fallback];
  const seen = new Set<string>();
  const clean: string[] = [];
  for (const item of input) {
    if (typeof item === 'string' && /^[a-zA-Z0-9:_-]{2,80}$/.test(item) && !seen.has(item)) {
      seen.add(item);
      clean.push(item);
    }
    if (clean.length >= 24) break;
  }
  return clean;
}

export function sanitizeBackendUrl(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return fallback;
  try {
    const parsed = new URL(trimmed);
    const isLocal =
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === '[::1]';
    if (parsed.protocol === 'https:' || (parsed.protocol === 'http:' && isLocal)) {
      return parsed.origin;
    }
  } catch {
    return fallback;
  }
  return fallback;
}

function sanitizeCustomWallpaper(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 512) return null;
  const ext = path.extname(trimmed).toLowerCase();
  if (!['.png', '.jpg', '.jpeg', '.webp'].includes(ext)) return null;
  if (trimmed.includes('..')) return null;
  return trimmed;
}

export function normalizePreferences(
  candidate: Record<string, unknown> | null | undefined,
  current?: OsPreferences
): OsPreferences {
  const base = current ? { ...current } : getDefaultPreferences();
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
    return base;
  }

  const dockPosition =
    typeof candidate.dockPosition === 'string' && VALID_DOCK_POSITIONS.has(candidate.dockPosition as DockPosition)
      ? (candidate.dockPosition as DockPosition)
      : base.dockPosition;

  const rawAccent =
    typeof candidate.accentTone === 'string' && candidate.accentTone === 'emerald'
      ? 'gold'
      : candidate.accentTone;
  const accentTone =
    typeof rawAccent === 'string' && VALID_ACCENT_TONES.has(rawAccent as AccentTone)
      ? (rawAccent as AccentTone)
      : base.accentTone;

  const rawWallpaper =
    typeof candidate.wallpaperPreset === 'string' && candidate.wallpaperPreset.startsWith('emerald')
      ? 'champagne-gold'
      : candidate.wallpaperPreset;
  const wallpaperPreset =
    typeof rawWallpaper === 'string' && VALID_WALLPAPERS.has(rawWallpaper as WallpaperPresetId)
      ? (rawWallpaper as WallpaperPresetId)
      : base.wallpaperPreset;

  return {
    schemaVersion: 1,
    dockPosition,
    dockAutoHide:
      typeof candidate.dockAutoHide === 'boolean' ? candidate.dockAutoHide : base.dockAutoHide,
    dockPinnedIds:
      candidate.dockPinnedIds !== undefined
        ? sanitizePinnedIds(candidate.dockPinnedIds, base.dockPinnedIds)
        : base.dockPinnedIds,
    wallpaperPreset,
    customWallpaperPath:
      candidate.customWallpaperPath === null
        ? null
        : candidate.customWallpaperPath !== undefined
          ? sanitizeCustomWallpaper(candidate.customWallpaperPath)
          : base.customWallpaperPath,
    accentTone,
    compactDensity:
      typeof candidate.compactDensity === 'boolean' ? candidate.compactDensity : base.compactDensity,
    showDesktopWidgets:
      typeof candidate.showDesktopWidgets === 'boolean'
        ? candidate.showDesktopWidgets
        : base.showDesktopWidgets,
    backendUrl:
      candidate.backendUrl !== undefined
        ? sanitizeBackendUrl(candidate.backendUrl, base.backendUrl)
        : base.backendUrl,
    launchAtLogin:
      typeof candidate.launchAtLogin === 'boolean' ? candidate.launchAtLogin : base.launchAtLogin,
    lastBackupId:
      typeof candidate.lastBackupId === 'string' && /^[a-zA-Z0-9_-]{4,80}$/.test(candidate.lastBackupId)
        ? candidate.lastBackupId
        : candidate.lastBackupId === null
          ? null
          : base.lastBackupId,
    updatedAt: new Date().toISOString(),
  };
}

export interface SettingsStore {
  readonly filePath: string;
  load(): OsPreferences;
  update(patch: Record<string, unknown>): OsPreferences;
  reset(): OsPreferences;
}

function atomicWriteJson(filePath: string, data: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), { encoding: 'utf-8', mode: 0o600 });
  fs.renameSync(tmpPath, filePath);
}

export function createSettingsStore(filePath: string): SettingsStore {
  const load = (): OsPreferences => {
    if (!fs.existsSync(filePath)) {
      const defaults = getDefaultPreferences();
      atomicWriteJson(filePath, defaults);
      return defaults;
    }
    try {
      const rawText = fs.readFileSync(filePath, 'utf-8');
      const parsed = JSON.parse(rawText) as Record<string, unknown>;
      return normalizePreferences(parsed);
    } catch {
      // Preserve corrupt file for user forensics instead of silently throwing away evidence
      const corruptCopy = `${filePath}.corrupt-${Date.now()}.json`;
      try {
        fs.copyFileSync(filePath, corruptCopy);
      } catch {
        // Ignore if copy fails
      }
      const defaults = getDefaultPreferences();
      atomicWriteJson(filePath, defaults);
      return defaults;
    }
  };

  const update = (patch: Record<string, unknown>): OsPreferences => {
    const current = load();
    const next = normalizePreferences(patch, current);
    atomicWriteJson(filePath, next);
    return next;
  };

  const reset = (): OsPreferences => {
    const defaults = getDefaultPreferences();
    atomicWriteJson(filePath, defaults);
    return defaults;
  };

  return { filePath, load, update, reset };
}
