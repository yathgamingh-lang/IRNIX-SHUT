import { useEffect, useState } from 'react';
import { DEFAULT_SETTINGS } from './core/defaultSettings';
import type { AppSettings } from './core/types';
import { CliAuthScreen } from './components/CliAuthScreen';
import { StudioApp, type StudioTab } from './components/StudioApp';
import { WebsitePortal, type WebsitePage } from './components/WebsitePortal';

export default function App() {
  const [mode, setMode] = useState<'website' | 'studio' | 'cli-auth'>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('cli_auth') === '1') {
        return 'cli-auth';
      }
      if (params.get('autostart') === '1' || params.get('studio') === '1') {
        return 'studio';
      }
    }
    return 'website';
  });
  const [webPage, setWebPage] = useState<WebsitePage>(() => {
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('onekey') === '1') return 'onekey';
    return 'home';
  });
  const [studioTab, setStudioTab] = useState<StudioTab>('overview');
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);

  useEffect(() => {
    fetch('/api/bootstrap')
      .then((r) => r.json())
      .then((data: { settings?: AppSettings }) => {
        if (data.settings) setSettings(data.settings);
      })
      .catch(() => {
        // Initial fallback handled by default settings
      });
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    const isDark =
      settings.theme === 'dark' ||
      (settings.theme === 'system' && window.matchMedia?.('(prefers-color-scheme: dark)').matches);
    root.classList.toggle('dark', isDark);
  }, [settings.theme]);

  const handleUpdateSettings = async (partial: Partial<AppSettings>) => {
    setSettings((prev) => ({ ...prev, ...partial }));
    const resp = await fetch('/api/settings', {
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
    const resp = await fetch('/api/settings/reset', { method: 'POST' });
    if (resp.ok) {
      const data = (await resp.json()) as { settings: AppSettings };
      setSettings(data.settings);
    }
  };

  if (mode === 'cli-auth') {
    return (
      <CliAuthScreen
        onReturnWebsite={() => {
          window.history.replaceState({}, '', '/');
          setMode('website');
        }}
      />
    );
  }

  if (mode === 'studio') {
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
