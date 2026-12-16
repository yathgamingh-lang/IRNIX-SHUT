export interface IrnixDesktopBridge {
  getRuntimeInfo: () => Promise<{
    appName: string;
    version: string;
    platform: string;
    arch: string;
    isPackaged: boolean;
    userDataDir: string;
  }>;
  getTelemetry: () => Promise<{ ok: boolean; data?: Record<string, unknown> }>;
  openApp: (appKey: string) => Promise<{ ok: boolean; message: string }>;
  closeApp: (appKey: string, confirmed: boolean) => Promise<{ ok: boolean; message: string }>;
  openUrl: (url: string) => Promise<{ ok: boolean; message: string }>;
  createFolder: (name: string, baseDir: 'Desktop' | 'Documents') => Promise<{ ok: boolean; message: string }>;
  searchDir: (dir: 'Downloads' | 'Documents' | 'Desktop', query: string) => Promise<{ ok: boolean; message: string }>;
  organizeDesktop: (confirmed: boolean) => Promise<{ ok: boolean; message: string }>;
  adjustVolume: (dir: 'up' | 'down' | 'mute', confirmed: boolean) => Promise<{ ok: boolean; message: string }>;
  lockPc: (confirmed: boolean) => Promise<{ ok: boolean; message: string }>;
  powerAction: (mode: 'shutdown' | 'restart', confirmed: boolean) => Promise<{ ok: boolean; message: string }>;
  captureScreen: (confirmed: boolean) => Promise<{ ok: boolean; dataUrl?: string; message?: string }>;
  setStartupOnBoot: (enabled: boolean) => Promise<{ ok: boolean; openAtLogin: boolean }>;
  setEmergencyStop: (active: boolean) => Promise<{ emergencyStop: boolean }>;
  saveProviderKey: (provider: string, rawKey: string) => Promise<{ ok: boolean; message?: string }>;
  hasProviderKey: (provider: string) => Promise<boolean>;
  savePluginSecret: (pluginId: string, secretKey: string, rawValue: string) => Promise<{ ok: boolean; message?: string }>;
  hasPluginSecret: (pluginId: string, secretKey: string) => Promise<boolean>;
  kvGet: (key: string) => Promise<string | null>;
  kvSet: (key: string, value: string | null) => Promise<{ ok: boolean }>;
  onHotkeyActivate: (cb: () => void) => () => void;
}

declare global {
  interface Window {
    irnixDesktop?: IrnixDesktopBridge;
  }
}

export const DEFAULT_RENDER_BACKEND_URL = 'https://irnix-shut.onrender.com';

const BACKEND_URL_STORAGE_KEY = 'irnix.backendUrl';
let bridgeInstalled = false;
let originalFetch: typeof fetch | null = null;

export function normalizeSafeBackendUrl(raw: string | null | undefined): string {
  const trimmed = (raw || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    const isLocal =
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === '::1';
    if (parsed.protocol === 'https:') {
      return `${parsed.protocol}//${parsed.host}`;
    }
    if (parsed.protocol === 'http:' && isLocal) {
      return `${parsed.protocol}//${parsed.host}`;
    }
    return '';
  } catch {
    return '';
  }
}

export function isPackagedDesktopRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.location.protocol === 'file:' ||
    Boolean((window as { irnixDesktop?: unknown }).irnixDesktop)
  );
}

export function getApiBaseUrl(): string {
  if (typeof window === 'undefined') return '';
  try {
    const stored = normalizeSafeBackendUrl(window.localStorage.getItem(BACKEND_URL_STORAGE_KEY));
    if (stored) {
      return stored;
    }
  } catch {
    // Ignore storage access restriction
  }
  if (window.location.protocol === 'file:') {
    return DEFAULT_RENDER_BACKEND_URL;
  }
  return '';
}

export function getEffectiveBackendOrigin(): string {
  const base = getApiBaseUrl();
  if (base) return base;
  if (typeof window !== 'undefined' && window.location.origin.startsWith('http')) {
    return window.location.origin;
  }
  return DEFAULT_RENDER_BACKEND_URL;
}

export function setApiBaseUrl(url: string): string {
  if (typeof window === 'undefined') return '';
  const cleaned = normalizeSafeBackendUrl(url);
  try {
    if (cleaned) {
      window.localStorage.setItem(BACKEND_URL_STORAGE_KEY, cleaned);
    } else {
      window.localStorage.removeItem(BACKEND_URL_STORAGE_KEY);
    }
  } catch {
    // Ignore storage restriction
  }
  return cleaned || (window.location.protocol === 'file:' ? DEFAULT_RENDER_BACKEND_URL : '');
}

export function resolveApiUrl(pathOrUrl: string): string {
  if (/^https?:\/\//i.test(pathOrUrl)) {
    return pathOrUrl;
  }
  const normalizedPath = pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`;
  const base = getApiBaseUrl();
  return base ? `${base}${normalizedPath}` : normalizedPath;
}

export function resolveWsUrl(wsPath: string): string {
  const normalizedPath = wsPath.startsWith('/') ? wsPath : `/${wsPath}`;
  const origin = getEffectiveBackendOrigin();
  const parsed = new URL(origin);
  const wsProto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${wsProto}//${parsed.host}${normalizedPath}`;
}

export interface BackendHealthStatus {
  ok: boolean;
  url: string;
  latencyMs: number | null;
  version?: string;
  error?: string;
  checkedAt: string;
}

export async function checkBackendHealth(timeoutMs = 7000): Promise<BackendHealthStatus> {
  const targetOrigin = getEffectiveBackendOrigin();
  const healthUrl = `${targetOrigin}/api/health`;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  const started = performance.now();
  try {
    const resp = await apiFetch(healthUrl, {
      method: 'GET',
      signal: controller.signal,
      cache: 'no-store',
    });
    const latencyMs = Math.max(1, Math.round(performance.now() - started));
    if (!resp.ok) {
      return {
        ok: false,
        url: targetOrigin,
        latencyMs,
        error: `HTTP ${resp.status}`,
        checkedAt: new Date().toISOString(),
      };
    }
    const data = (await resp.json().catch(() => ({}))) as { ok?: boolean; version?: string };
    return {
      ok: data.ok !== false,
      url: targetOrigin,
      latencyMs,
      version: data.version,
      checkedAt: new Date().toISOString(),
    };
  } catch (err) {
    return {
      ok: false,
      url: targetOrigin,
      latencyMs: null,
      error: err instanceof Error ? err.message : 'Backend unreachable',
      checkedAt: new Date().toISOString(),
    };
  } finally {
    window.clearTimeout(timer);
  }
}

export type AuthHeadersProvider = () => Promise<Record<string, string>>;

let authHeadersProvider: AuthHeadersProvider | null = null;

export function setAuthHeadersProvider(provider: AuthHeadersProvider | null): void {
  authHeadersProvider = provider;
}

function isInternalApiPath(input: RequestInfo | URL): { match: boolean; targetUrl?: string } {
  if (typeof input === 'string') {
    if (input.startsWith('/api/') || input === '/install.ps1') {
      return { match: true, targetUrl: resolveApiUrl(input) };
    }
    const base = getApiBaseUrl();
    if (base && input.startsWith(`${base}/api/`)) {
      return { match: true, targetUrl: input };
    }
    return { match: false };
  }
  if (input instanceof URL) {
    if ((input.protocol === 'file:' || input.origin === window.location.origin) && input.pathname.startsWith('/api/')) {
      return { match: true, targetUrl: resolveApiUrl(`${input.pathname}${input.search}`) };
    }
  }
  return { match: false };
}

export async function apiFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  if (!originalFetch && typeof window !== 'undefined' && typeof window.fetch === 'function') {
    originalFetch = window.fetch.bind(window);
  }
  const nativeFetch = originalFetch || fetch;
  const { match, targetUrl } = isInternalApiPath(input);
  if (!match || !targetUrl) {
    return nativeFetch(input, init);
  }

  const mergedHeaders = new Headers(init?.headers || {});
  if (authHeadersProvider) {
    try {
      const extra = await authHeadersProvider();
      for (const [k, v] of Object.entries(extra)) {
        if (v && !mergedHeaders.has(k)) {
          mergedHeaders.set(k, v);
        }
      }
    } catch {
      // Proceed without blocking if auth header lookup fails transiently
    }
  }

  let timeoutId: number | undefined;
  let signal = init?.signal;
  if (!signal && typeof AbortController !== 'undefined' && !targetUrl.includes('/api/ai/chat/stream')) {
    const controller = new AbortController();
    const isOneKeyAiRequest = targetUrl.includes('/api/onekey/assistant');
    const timeoutMs = isOneKeyAiRequest ? 90_000 : 25_000;
    timeoutId = window.setTimeout(
      () => controller.abort(new Error(`Request timed out after ${Math.round(timeoutMs / 1000)}s.`)),
      timeoutMs
    );
    signal = controller.signal;
  }

  try {
    return await nativeFetch(targetUrl, {
      ...init,
      headers: mergedHeaders,
      signal,
    });
  } finally {
    if (timeoutId !== undefined) {
      window.clearTimeout(timeoutId);
    }
  }
}

export function installGlobalApiFetchBridge(): void {
  if (bridgeInstalled || typeof window === 'undefined' || typeof window.fetch !== 'function') {
    return;
  }
  bridgeInstalled = true;
  if (!originalFetch) {
    originalFetch = window.fetch.bind(window);
  }

  const ownDesc = Object.getOwnPropertyDescriptor(window, 'fetch');
  if (ownDesc && !ownDesc.configurable && !ownDesc.writable && !ownDesc.set) {
    return;
  }

  try {
    Object.defineProperty(window, 'fetch', {
      value: apiFetch,
      writable: true,
      enumerable: ownDesc ? ownDesc.enumerable : true,
      configurable: true,
    });
  } catch {
    try {
      if (ownDesc?.writable || ownDesc?.set) {
        (window as unknown as { fetch: typeof fetch }).fetch = apiFetch;
      }
    } catch {
      // Safe no-op when host sandbox locks down window.fetch completely
    }
  }
}
