import { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { RefreshCw } from 'lucide-react';
import { apiFetch } from './core/apiClient';
import { DEFAULT_SETTINGS } from './core/defaultSettings';
import { subscribeFirebaseAuth } from './core/firebaseClient';
import type { AppSettings } from './core/types';
import { AuthGateScreen } from './components/AuthGateScreen';
import { CliAuthScreen } from './components/CliAuthScreen';
import { StudioApp, type StudioTab } from './components/StudioApp';
import { WebsitePortal, type WebsitePage } from './components/WebsitePortal';

export default function App() {
  const [mode, setMode] = useState<'website' | 'studio' | 'cli-auth'>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('cli_auth') === '1') return 'cli-auth';
      if (params.get('autostart') === '1' || params.get('studio') === '1') return 'studio';
    }
    return 'website';
  });
  const [webPage, setWebPage] = useState<WebsitePage>('home');
  const [studioTab, setStudioTab] = useState<StudioTab>('overview');
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authResolved, setAuthResolved] = useState(false);

  useEffect(() => {
    const unsub = subscribeFirebaseAuth((user) => {
      setFirebaseUser(user);
      setAuthResolved(true);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!firebaseUser) return;
    apiFetch('/api/bootstrap')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { settings?: AppSettings } | null) => {
        if (data?.settings) setSettings(data.settings);
      })
      .catch(() => {
        // Initial fallback handled by default settings.
      });
  }, [firebaseUser]);

  useEffect(() => {
    const root = document.documentElement;
    const isDark = settings.theme === 'dark' ||
      (settings.theme === 'system' && window.matchMedia?.('(prefers-color-scheme: dark)').matches);
    root.classList.toggle('dark', isDark);
  }, [settings.theme]);

  const handleUpdateSettings = async (partial: Partial<AppSettings>) => {
    setSettings((prev) => ({ ...prev, ...partial }));
    const resp = await apiFetch('/api/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(partial),
    });
    if (resp.ok) {
      const data = (await resp.json()) as { settings: AppSettings };
      setSettings(data.settings);
    }
  };

  const handleResetSettings = async () => {
    const resp = await apiFetch('/api/settings/reset', { method: 'POST' });
    if (resp.ok) {
      const data = (await resp.json()) as { settings: AppSettings };
      setSettings(data.settings);
    }
  };

  if (mode === 'cli-auth') {
    return <CliAuthScreen onReturnWebsite={() => { window.history.replaceState({}, '', '/'); setMode('website'); }} />;
  }

  if (mode === 'studio') {
    if (!authResolved) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#050607] text-xs text-zinc-400">
          <div className="flex items-center gap-2.5">
            <RefreshCw className="h-4 w-4 animate-spin text-[#22ff88]" />
            <span>Restoring IRNIX CAPITAL session...</span>
          </div>
        </div>
      );
    }
    if (!firebaseUser) {
      return (
        <AuthGateScreen
          productName="IRNIX CAPITAL"
          defaultModel={settings.model}
          onReturnWebsite={() => setMode('website')}
          returnLabel="Back to Official Website"
        />
      );
    }
    return (
      <StudioApp
        initialTab={studioTab}
        settings={settings}
        onUpdateSettings={handleUpdateSettings}
        onResetSettings={handleResetSettings}
        onReturnWebsite={() => setMode('website')}
      />
    );
  }

  return (
    <WebsitePortal
      activePage={webPage}
      onNavigate={setWebPage}
      onLaunchStudio={(tab) => {
        setStudioTab((tab as StudioTab) || 'overview');
        setMode('studio');
      }}
    />
  );
}
