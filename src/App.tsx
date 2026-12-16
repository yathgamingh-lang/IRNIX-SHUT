import { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { signInWithGoogle, subscribeFirebaseAuth } from './core/firebaseClient';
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
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authResolved, setAuthResolved] = useState(false);
  const [studioLoginError, setStudioLoginError] = useState('');

  useEffect(() => {
    const unsubscribe = subscribeFirebaseAuth((user) => {
      setFirebaseUser(user);
      setAuthResolved(true);
    });
    return () => unsubscribe();
  }, []);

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
    if (!authResolved) {
      return <div className="flex min-h-screen items-center justify-center bg-[#080909] text-sm text-[#A6A39B]">Restoring secure IRNIX Studio session...</div>;
    }
    if (!firebaseUser) {
      return (
        <main className="flex min-h-screen items-center justify-center bg-[#080909] px-5 text-[#F4F0E7]">
          <section className="w-full max-w-lg rounded-2xl border border-[#C6A052]/30 bg-[#101112] p-8 shadow-2xl">
            <div className="font-mono text-[10px] tracking-[0.25em] text-[#C6A052]">IRNIX SHUT · SECURE ACCESS</div>
            <h1 className="mt-3 text-3xl font-semibold">IRNIX STUDIO</h1>
            <p className="mt-3 text-sm leading-6 text-[#A6A39B]">Sign in with your IRNIX account to open the complete Studio on this device.</p>
            <button type="button" onClick={() => signInWithGoogle(settings.model).catch((error) => setStudioLoginError(error instanceof Error ? error.message : 'Sign-in failed.'))} className="mt-7 w-full rounded-lg bg-[#C6A052] px-5 py-3 text-sm font-semibold text-[#080909]">Continue with Google</button>
            {studioLoginError && <p className="mt-4 text-sm text-[#E8A3A3]">{studioLoginError}</p>}
          </section>
        </main>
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
