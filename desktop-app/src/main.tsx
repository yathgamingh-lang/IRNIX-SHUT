import React, { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { User } from 'firebase/auth';
import { auth, signInWithGoogle, signOutFirebase, subscribeFirebaseAuth } from '../../src/core/firebaseClient';
import { DEFAULT_SETTINGS } from '../../src/core/defaultSettings';
import type { AppSettings } from '../../src/core/types';
import { StudioApp } from '../../src/components/StudioApp';
import './desktop.css';

const PRODUCTION_ORIGIN = 'https://irnix-shut.onrender.com';

// Route the Studio's relative API calls to the production backend and attach
// the signed-in Firebase identity to every request made by the desktop shell.
const nativeFetch = window.fetch.bind(window);
window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
  const targetUrl = rawUrl.startsWith('/') ? new URL(rawUrl, PRODUCTION_ORIGIN).toString() : rawUrl;
  const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
  const user = auth.currentUser;
  if (user) {
    headers.set('Authorization', `Bearer ${await user.getIdToken()}`);
    headers.set('x-irnix-studio-uid', user.uid);
    if (user.email) headers.set('x-irnix-studio-email', user.email);
  }
  return nativeFetch(targetUrl, { ...init, headers });
};

function DesktopCapitalRoot() {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authResolved, setAuthResolved] = useState(false);
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginError, setLoginError] = useState('');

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
    fetch('/api/bootstrap')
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
      const response = await fetch('/api/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(partial),
      });
      if (response.ok) {
        const data = (await response.json()) as { settings: AppSettings };
        setSettings(data.settings);
      }
    } catch {
      // Keep local state while the backend is unavailable.
    }
  }, []);

  const handleResetSettings = useCallback(async () => {
    setSettings(DEFAULT_SETTINGS);
    try {
      const response = await fetch('/api/settings/reset', { method: 'POST' });
      if (response.ok) {
        const data = (await response.json()) as { settings: AppSettings };
        setSettings(data.settings);
      }
    } catch {
      // Keep local defaults while the backend is unavailable.
    }
  }, []);

  const handleLogin = async () => {
    setLoginBusy(true);
    setLoginError('');
    try {
      await signInWithGoogle(settings.model);
    } catch (error) {
      setLoginError(error instanceof Error ? error.message : 'Google sign-in could not be completed.');
    } finally {
      setLoginBusy(false);
    }
  };

  if (!authResolved) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#080909] text-sm text-[#A6A39B]">
        Loading IRNIX CAPITAL Studio...
      </div>
    );
  }

  if (!firebaseUser) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#080909] px-5 text-[#F4F0E7]">
        <section className="w-full max-w-lg rounded-2xl border border-[#C6A052]/30 bg-[#101112] p-8 shadow-2xl">
          <div className="font-mono text-[10px] tracking-[0.25em] text-[#C6A052]">IRNIX SHUT · EXECUTIVE DESKTOP</div>
          <h1 className="mt-3 text-3xl font-semibold">IRNIX CAPITAL</h1>
          <p className="mt-3 text-sm leading-6 text-[#A6A39B]">Sign in to open the complete IRNIX Studio with its AI workspace, agents, device connector, automation, security, plugins, office tools and settings.</p>
          <button disabled={loginBusy} onClick={handleLogin} className="mt-7 w-full rounded-lg bg-[#C6A052] px-5 py-3 text-sm font-semibold text-[#080909] disabled:opacity-60">
            {loginBusy ? 'Connecting securely...' : 'Continue with Google'}
          </button>
          {loginError && <p className="mt-4 text-sm text-[#E8A3A3]">{loginError}</p>}
          <p className="mt-5 text-center text-[11px] text-[#77736B]">Your account is shared with the IRNIX SHUT ecosystem.</p>
        </section>
      </main>
    );
  }

  return (
    <div className="min-h-screen bg-[#080909]">
      <div className="flex items-center justify-between border-b border-[#C6A052]/20 bg-[#101112] px-4 py-2 text-xs text-[#A6A39B]">
        <span className="font-mono text-[#E4C783]">IRNIX CAPITAL · FULL STUDIO</span>
        <div className="flex items-center gap-3">
          <span>{firebaseUser.email || 'Signed in'}</span>
          <button onClick={() => signOutFirebase().catch(() => undefined)} className="rounded border border-[#C6A052]/25 px-2 py-1 hover:text-[#F4F0E7]">Sign out</button>
        </div>
      </div>
      <StudioApp
        initialTab="overview"
        settings={settings}
        onUpdateSettings={handleUpdateSettings}
        onResetSettings={handleResetSettings}
        onReturnWebsite={() => window.open(PRODUCTION_ORIGIN, '_blank', 'noopener,noreferrer')}
      />
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<DesktopCapitalRoot />);
