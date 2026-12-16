import React, { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { User } from 'firebase/auth';
import {
  apiFetch,
  installGlobalApiFetchBridge,
  setAuthHeadersProvider,
} from '../../src/core/apiClient';
import { DEFAULT_SETTINGS } from '../../src/core/defaultSettings';
import {
  auth,
  getFirebaseIdToken,
  subscribeFirebaseAuth,
} from '../../src/core/firebaseClient';
import type { AppSettings } from '../../src/core/types';
import { AuthGateScreen } from '../../src/components/AuthGateScreen';
import { StudioApp } from '../../src/components/StudioApp';
import { DEFAULT_PRODUCTION_URL } from './productionConfig';
import './desktop.css';

installGlobalApiFetchBridge();
setAuthHeadersProvider(async () => {
  const user = auth.currentUser;
  const headers: Record<string, string> = {};
  if (user) {
    headers['x-irnix-studio-uid'] = user.uid;
    if (user.email) headers['x-irnix-studio-email'] = user.email;
    const token = await getFirebaseIdToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }
  return headers;
});

function DesktopCapitalRoot() {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authResolved, setAuthResolved] = useState(false);

  useEffect(() => {
    const unsubscribe = subscribeFirebaseAuth((user) => {
      setFirebaseUser(user);
      setAuthResolved(true);
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (!firebaseUser) return;
    let active = true;
    apiFetch('/api/bootstrap')
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { settings?: AppSettings } | null) => {
        if (active && data?.settings) setSettings(data.settings);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [firebaseUser]);

  const handleUpdateSettings = useCallback(async (partial: Partial<AppSettings>) => {
    setSettings((previous) => ({ ...previous, ...partial }));
    try {
      const response = await apiFetch('/api/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(partial),
      });
      if (response.ok) {
        const data = (await response.json()) as { settings: AppSettings };
        setSettings(data.settings);
      }
    } catch {
      // Keep the optimistic local state when the backend is temporarily offline.
    }
  }, []);

  const handleResetSettings = useCallback(async () => {
    setSettings(DEFAULT_SETTINGS);
    try {
      const response = await apiFetch('/api/settings/reset', { method: 'POST' });
      if (response.ok) {
        const data = (await response.json()) as { settings: AppSettings };
        setSettings(data.settings);
      }
    } catch {
      // Keep defaults locally when the backend is offline.
    }
  }, []);

  const openWebsite = useCallback(() => {
    window.open(DEFAULT_PRODUCTION_URL, '_blank', 'noopener,noreferrer');
  }, []);

  if (!authResolved) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#080909] text-xs text-[#A6A39B]">
        Initializing IRNIX CAPITAL...
      </div>
    );
  }

  if (!firebaseUser) {
    return (
      <AuthGateScreen
        productName="IRNIX CAPITAL"
        defaultModel={settings.model}
        onReturnWebsite={openWebsite}
        returnLabel="Open Web Portal"
      />
    );
  }

  return (
    <StudioApp
      initialTab="overview"
      settings={settings}
      onUpdateSettings={handleUpdateSettings}
      onResetSettings={handleResetSettings}
      onReturnWebsite={openWebsite}
    />
  );
}

createRoot(document.getElementById('root')!).render(<DesktopCapitalRoot />);
