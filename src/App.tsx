import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { RefreshCw } from 'lucide-react';
import { apiFetch } from './core/apiClient';
import { DEFAULT_SETTINGS } from './core/defaultSettings';
import { signOutFirebase, subscribeFirebaseAuth } from './core/firebaseClient';
import type { AppSettings } from './core/types';
import { AuthGateScreen } from './components/AuthGateScreen';
import { CliAuthScreen } from './components/CliAuthScreen';
import { OneKeyPortal } from './components/OneKeyPortal';
import { StudioApp, type StudioTab } from './components/StudioApp';
import {
  WebsitePortal,
  type WebsiteAccountState,
  type WebsitePage,
} from './components/WebsitePortal';

const EMPTY_ACCOUNT_STATE: WebsiteAccountState = {
  account: null,
  isAdmin: false,
  entitlements: [],
  downloads: [],
  devices: [],
};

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
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('onekey') === '1') {
        return 'onekey';
      }
    }
    return 'dashboard';
  });
  const [studioTab, setStudioTab] = useState<StudioTab>('overview');
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authResolved, setAuthResolved] = useState(false);
  const [accountState, setAccountState] = useState<WebsiteAccountState>(EMPTY_ACCOUNT_STATE);
  const [profileLoading, setProfileLoading] = useState(false);

  const loadAccountProfile = useCallback(async (user: User | null) => {
    if (!user) {
      setAccountState(EMPTY_ACCOUNT_STATE);
      return;
    }
    setProfileLoading(true);
    try {
      const token = await user.getIdToken();
      const resp = await apiFetch('/api/account/profile', {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      if (resp.ok) {
        const data = (await resp.json()) as WebsiteAccountState;
        setAccountState({
          account: data.account ?? null,
          isAdmin: Boolean(data.isAdmin),
          entitlements: Array.isArray(data.entitlements) ? data.entitlements : [],
          downloads: Array.isArray(data.downloads) ? data.downloads : [],
          devices: Array.isArray(data.devices) ? data.devices : [],
        });
      }
    } catch {
      // Keep default account state when offline
    } finally {
      setProfileLoading(false);
    }
  }, []);

  useEffect(() => {
    const unsub = subscribeFirebaseAuth((user) => {
      setFirebaseUser(user);
      setAuthResolved(true);
      if (!user) {
        setAccountState(EMPTY_ACCOUNT_STATE);
      }
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!firebaseUser) return;
    void loadAccountProfile(firebaseUser);
    apiFetch('/api/bootstrap')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { settings?: AppSettings } | null) => {
        if (data?.settings) setSettings(data.settings);
      })
      .catch(() => {
        // Initial fallback handled by default settings
      });
  }, [firebaseUser, loadAccountProfile]);

  useEffect(() => {
    const root = document.documentElement;
    const isDark =
      settings.theme === 'dark' ||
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

  const handleWebsiteLogout = async () => {
    await signOutFirebase();
    setAccountState(EMPTY_ACCOUNT_STATE);
    const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
    setWebPage(params?.get('onekey') === '1' ? 'onekey' : 'dashboard');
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
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#080909] text-xs text-[#A6A39B]">
          <div className="flex items-center gap-3 rounded-xl border border-[rgba(198,160,82,0.20)] bg-[#101112] px-6 py-4">
            <RefreshCw className="h-4 w-4 animate-spin text-[#C6A052]" />
            <span>Restoring IRNIX CAPITAL session…</span>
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

  if (!authResolved) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#080909] text-xs text-[#A6A39B]">
        <div className="flex items-center gap-3 rounded-xl border border-[rgba(198,160,82,0.20)] bg-[#101112] px-6 py-4">
          <RefreshCw className="h-4 w-4 animate-spin text-[#C6A052]" />
          <span>Restoring IRNIX SHUT session…</span>
        </div>
      </div>
    );
  }

  const handleWebsiteNavigate = (page: WebsitePage) => {
    if (page === 'admin' && !accountState.isAdmin) {
      setWebPage('dashboard');
      return;
    }
    setWebPage(page);
    if (typeof window !== 'undefined' && window.location.protocol.startsWith('http')) {
      const nextUrl = new URL(window.location.href);
      if (page === 'onekey') {
        nextUrl.searchParams.set('onekey', '1');
      } else {
        nextUrl.searchParams.delete('onekey');
        nextUrl.searchParams.delete('mode');
      }
      window.history.replaceState({}, '', `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`);
    }
  };

  if (webPage === 'onekey' && !firebaseUser) {
    return (
      <div className="min-h-screen bg-[#080909] text-[#F4F0E7]">
        <OneKeyPortal onReturnWebsite={() => handleWebsiteNavigate('dashboard')} />
      </div>
    );
  }

  if (!firebaseUser) {
    return (
      <AuthGateScreen
        productName="IRNIX SHUT"
        defaultModel={settings.model}
        subtitle="Sign up or log in with your IRNIX SHUT account to access your User Dashboard, Download Center, IRNIX CAPITAL, IRNIX RIVALRI, and IRNIX ONEKEY."
      />
    );
  }

  return (
    <WebsitePortal
      firebaseUser={firebaseUser}
      accountState={accountState}
      profileLoading={profileLoading}
      onRefreshProfile={() => loadAccountProfile(firebaseUser)}
      onLogout={handleWebsiteLogout}
      activePage={webPage}
      onNavigate={handleWebsiteNavigate}
      onLaunchStudio={(tab) => {
        setStudioTab((tab as StudioTab) || 'overview');
        setMode('studio');
      }}
    />
  );
}

