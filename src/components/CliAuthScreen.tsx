import { useEffect, useState } from 'react';
import { CheckCircle2, RefreshCw, ShieldAlert, ShieldCheck, Terminal, UserCheck } from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  signInWithEmail,
  signInWithGoogle,
  signOutFirebase,
  signUpWithEmail,
  subscribeFirebaseAuth,
  switchGoogleAccount,
} from '../core/firebaseClient';

interface CliAuthScreenProps {
  onReturnWebsite: () => void;
}

function validateLoopbackCallback(rawUrl: string | null): URL | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:') return null;
    if (parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost') return null;
    if (parsed.pathname !== '/firebase-callback') return null;
    const port = Number(parsed.port);
    if (!Number.isInteger(port) || port < 1024 || port > 65535) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function CliAuthScreen({ onReturnWebsite }: CliAuthScreenProps) {
  const [user, setUser] = useState<User | null>(null);
  const [busy, setBusy] = useState(false);
  const [completedEmail, setCompletedEmail] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [createAccount, setCreateAccount] = useState(false);

  const params = new URLSearchParams(window.location.search);
  const callbackUrl = validateLoopbackCallback(params.get('callback'));
  const csrfState = params.get('state') || '';
  const wantSwitch = params.get('switch') === '1';

  useEffect(() => {
    const unsub = subscribeFirebaseAuth((u) => {
      setUser(u);
    });
    return unsub;
  }, []);

  const sendTokenToCli = async (activeUser: User) => {
    if (!callbackUrl || !csrfState) {
      setErrorMsg('Invalid or missing local CLI callback parameters. Re-run "irnix login" from PowerShell.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      const idToken = await activeUser.getIdToken(true);
      const resp = await fetch(callbackUrl.toString(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken, state: csrfState }),
      });
      const data = (await resp.json()) as { ok?: boolean; email?: string; error?: string };
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'CLI loopback listener rejected token.');
      }
      setCompletedEmail(data.email || activeUser.email || 'Authenticated');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Could not reach the local irnix CLI callback listener. Ensure PowerShell is waiting.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleAuth = async (isSwitch: boolean) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const signedUser = isSwitch ? await switchGoogleAccount() : await signInWithGoogle();
      await sendTokenToCli(signedUser);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Google Sign-In cancelled or failed.');
      setBusy(false);
    }
  };

  const handleEmailAuth = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const signedUser = createAccount
        ? await signUpWithEmail({ displayName, email, password })
        : await signInWithEmail(email, password);
      await sendTokenToCli(signedUser);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Email authentication failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#060908] px-4 py-12 text-zinc-100">
      <div className="w-full max-w-md rounded-2xl border border-emerald-500/30 bg-[#0b120e] p-7 shadow-2xl">
        <div className="flex items-center gap-3 border-b border-emerald-500/15 pb-4">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-500/35 bg-emerald-500/15 text-emerald-400">
            <Terminal className="h-5 w-5" />
          </div>
          <div>
            <h1 className="font-display text-lg font-bold text-white">IRNIX SHUT Terminal Auth</h1>
            <p className="text-xs text-zinc-400">Firebase Google Account Verification</p>
          </div>
        </div>

        {!callbackUrl || !csrfState ? (
          <div className="mt-5 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">
            <div className="flex items-center gap-2 font-semibold">
              <ShieldAlert className="h-4 w-4" />
              <span>Invalid CLI Loopback Request</span>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-red-200/80">
              For your security, IRNIX SHUT only delivers Firebase tokens to validated local loopback ports (<code className="font-mono">127.0.0.1</code>). Re-run <code className="font-mono">irnix login</code> inside PowerShell.
            </p>
            <button
              type="button"
              onClick={onReturnWebsite}
              className="mt-4 w-full rounded-lg border border-zinc-700 bg-[#060908] px-4 py-2 text-xs font-medium text-zinc-200 hover:border-emerald-500/40"
            >
              Return to IRNIX SHUT Website
            </button>
          </div>
        ) : completedEmail ? (
          <div className="mt-6 space-y-4 text-center">
            <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-400" />
            <div>
              <h2 className="font-display text-xl font-bold text-white">Terminal Authenticated</h2>
              <p className="mt-1 text-sm text-emerald-300">{completedEmail}</p>
              <p className="mt-2 text-xs text-zinc-400">
                Your IRNIX SHUT profile is synced and your PowerShell CLI is now unlocked. You can safely close this tab.
              </p>
            </div>
          </div>
        ) : (
          <div className="mt-5 space-y-5">
            <div className="rounded-xl border border-emerald-500/20 bg-[#060908] p-4 text-xs text-zinc-300">
              <div className="flex items-center gap-2 font-medium text-emerald-400">
                <ShieldCheck className="h-4 w-4" />
                <span>Verified Loopback Target</span>
              </div>
              <p className="mt-1 font-mono text-zinc-400">{callbackUrl.origin}</p>
            </div>

            {user && !wantSwitch ? (
              <div className="space-y-3 rounded-xl border border-emerald-500/25 bg-[#060908] p-4">
                <div className="flex items-center gap-2 text-xs text-emerald-400">
                  <UserCheck className="h-4 w-4" />
                  <span>Returning Firebase Account</span>
                </div>
                <div>
                  <div className="font-medium text-white">{user.displayName || 'IRNIX User'}</div>
                  <div className="text-xs text-zinc-400">
                    {user.email} · {user.emailVerified ? 'Email verified' : 'Verification pending'}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => sendTokenToCli(user)}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
                >
                  {busy ? <RefreshCw className="h-4 w-4 animate-spin" /> : null}
                  <span>Continue as {user.email}</span>
                </button>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleGoogleAuth(true)}
                    className="flex-1 rounded-lg border border-zinc-800 bg-[#0b120e] px-3 py-2 text-xs font-medium text-zinc-300 hover:border-emerald-500/40"
                  >
                    Switch Account
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => signOutFirebase()}
                    className="rounded-lg border border-zinc-800 bg-[#0b120e] px-3 py-2 text-xs font-medium text-zinc-400 hover:text-red-400"
                  >
                    Sign Out
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-xs leading-relaxed text-zinc-400">
                  Sign in with your existing Firebase account, or create a new IRNIX SHUT profile.
                </p>
                {createAccount && (
                  <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Display name" autoComplete="name" className="w-full rounded-lg border border-zinc-800 bg-[#060908] px-3 py-2.5 text-sm text-white" />
                )}
                <input value={email} onChange={(e) => setEmail(e.target.value)} type="email" required placeholder="Email address" autoComplete="email" className="w-full rounded-lg border border-zinc-800 bg-[#060908] px-3 py-2.5 text-sm text-white" />
                <input value={password} onChange={(e) => setPassword(e.target.value)} type="password" required minLength={6} placeholder="Password (6+ characters)" autoComplete={createAccount ? 'new-password' : 'current-password'} className="w-full rounded-lg border border-zinc-800 bg-[#060908] px-3 py-2.5 text-sm text-white" />
                <button type="button" disabled={busy || !email.trim() || !password} onClick={() => void handleEmailAuth()} className="flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-500 px-4 py-3 text-sm font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50">
                  {busy ? <RefreshCw className="h-4 w-4 animate-spin" /> : null}
                  <span>{createAccount ? 'Create Account & Unlock Terminal' : 'Sign In & Unlock Terminal'}</span>
                </button>
                <button type="button" disabled={busy} onClick={() => setCreateAccount((v) => !v)} className="w-full text-xs text-emerald-300 hover:underline">
                  {createAccount ? 'Already have an account? Sign in' : 'New to IRNIX? Create account'}
                </button>
                <div className="my-1 flex items-center gap-3 text-[10px] text-zinc-500"><span className="h-px flex-1 bg-white/10" />OR<span className="h-px flex-1 bg-white/10" /></div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleGoogleAuth(wantSwitch)}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-500 px-4 py-3 text-sm font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
                >
                  {busy ? <RefreshCw className="h-4 w-4 animate-spin" /> : null}
                  <span>{wantSwitch ? 'Switch Google Account' : 'Continue with Google'}</span>
                </button>
              </div>
            )}

            {errorMsg && (
              <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-300">
                {errorMsg}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
