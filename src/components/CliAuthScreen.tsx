import { useEffect, useState } from 'react';
import { CheckCircle2, RefreshCw, ShieldAlert, ShieldCheck, Terminal, UserCheck } from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  mapFirebaseAuthError,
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
  const [createMode, setCreateMode] = useState(false);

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
      setErrorMsg(mapFirebaseAuthError(err));
      setBusy(false);
    }
  };

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) {
      setErrorMsg('Enter both email and password.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      const signedUser = createMode
        ? await signUpWithEmail({ displayName: '', email: email.trim(), password })
        : await signInWithEmail(email.trim(), password);
      await sendTokenToCli(signedUser);
    } catch (err) {
      setErrorMsg(mapFirebaseAuthError(err));
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#080909] px-4 py-12 text-[#F4F0E7]">
      <div className="w-full max-w-md rounded-xl border border-[rgba(198,160,82,0.24)] bg-[#101112] p-7 shadow-[0_24px_70px_rgba(0,0,0,0.65)]">
        <div className="flex items-center gap-3 border-b border-[rgba(198,160,82,0.16)] pb-4">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-[rgba(198,160,82,0.32)] bg-[#171819] text-[#C6A052]">
            <Terminal className="h-5 w-5" />
          </div>
          <div>
            <h1 className="font-editorial text-xl font-semibold text-[#F4F0E7]">IRNIX SHUT Terminal Auth</h1>
            <p className="text-xs text-[#A6A39B]">Firebase Account Verification</p>
          </div>
        </div>

        {!callbackUrl || !csrfState ? (
          <div className="mt-5 rounded-xl border border-[#C95B5B]/40 bg-[#C95B5B]/10 p-4 text-sm text-[#E8A3A3]">
            <div className="flex items-center gap-2 font-semibold">
              <ShieldAlert className="h-4 w-4 text-[#C95B5B]" />
              <span>Invalid CLI Loopback Request</span>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-[#E8A3A3]/85">
              For your security, IRNIX SHUT only delivers Firebase tokens to validated local loopback ports (<code className="font-mono">127.0.0.1</code>). Re-run <code className="font-mono">irnix login</code> inside PowerShell.
            </p>
            <button
              type="button"
              onClick={onReturnWebsite}
              className="mt-4 w-full rounded-lg border border-[rgba(198,160,82,0.24)] bg-[#080909] px-4 py-2 text-xs font-medium text-[#F4F0E7] hover:border-[#C6A052]"
            >
              Return to IRNIX SHUT Website
            </button>
          </div>
        ) : completedEmail ? (
          <div className="mt-6 space-y-4 text-center">
            <CheckCircle2 className="mx-auto h-12 w-12 text-[#34D399]" />
            <div>
              <h2 className="font-editorial text-2xl font-semibold text-[#F4F0E7]">Terminal Authenticated</h2>
              <p className="mt-1 font-mono text-sm text-[#E4C783]">{completedEmail}</p>
              <p className="mt-2 text-xs text-[#A6A39B]">
                Your IRNIX SHUT profile is synced and your PowerShell CLI is now unlocked. You can safely close this tab.
              </p>
            </div>
          </div>
        ) : (
          <div className="mt-5 space-y-5">
            <div className="rounded-xl border border-[rgba(198,160,82,0.20)] bg-[#171819] p-4 text-xs text-[#F4F0E7]">
              <div className="flex items-center gap-2 font-medium text-[#C6A052]">
                <ShieldCheck className="h-4 w-4" />
                <span>Verified Loopback Target</span>
              </div>
              <p className="mt-1 font-mono text-[#A6A39B]">{callbackUrl.origin}</p>
            </div>

            {user && !wantSwitch ? (
              <div className="space-y-3 rounded-xl border border-[rgba(198,160,82,0.22)] bg-[#171819] p-4">
                <div className="flex items-center gap-2 text-xs text-[#C6A052]">
                  <UserCheck className="h-4 w-4" />
                  <span>Returning Firebase Account</span>
                </div>
                <div>
                  <div className="font-medium text-[#F4F0E7]">{user.displayName || 'IRNIX User'}</div>
                  <div className="text-xs text-[#A6A39B]">
                    {user.email} · {user.emailVerified ? 'Email verified' : 'Email verification pending'}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => sendTokenToCli(user)}
                  className="irnix-transition flex w-full items-center justify-center gap-2 rounded-lg bg-[#C6A052] px-4 py-2.5 text-sm font-semibold text-[#080909] hover:bg-[#E4C783] disabled:opacity-50"
                >
                  {busy ? <RefreshCw className="h-4 w-4 animate-spin" /> : null}
                  <span>Continue as {user.email}</span>
                </button>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleGoogleAuth(true)}
                    className="flex-1 rounded-lg border border-[rgba(198,160,82,0.22)] bg-[#101112] px-3 py-2 text-xs font-medium text-[#F4F0E7] hover:border-[#C6A052]"
                  >
                    Switch Account
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => signOutFirebase()}
                    className="rounded-lg border border-[rgba(198,160,82,0.18)] bg-[#101112] px-3 py-2 text-xs font-medium text-[#A6A39B] hover:text-[#E8A3A3]"
                  >
                    Sign Out
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <form onSubmit={handleEmailAuth} className="space-y-2.5 rounded-xl border border-[rgba(198,160,82,0.20)] bg-[#171819] p-4">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#F4F0E7]">
                      {createMode ? 'Create Email Account' : 'Sign In with Email'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setCreateMode((v) => !v)}
                      className="text-[#C6A052] hover:text-[#E4C783] hover:underline"
                    >
                      {createMode ? 'Existing user? Sign In' : 'New user? Sign Up'}
                    </button>
                  </div>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@domain.com"
                    className="w-full rounded-lg border border-[rgba(198,160,82,0.22)] bg-[#080909] px-3 py-2 text-xs text-[#F4F0E7] focus:border-[#C6A052] focus:outline-none"
                  />
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Password (min 6 chars)"
                    className="w-full rounded-lg border border-[rgba(198,160,82,0.22)] bg-[#080909] px-3 py-2 text-xs text-[#F4F0E7] focus:border-[#C6A052] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="irnix-transition flex w-full items-center justify-center gap-2 rounded-lg bg-[#C6A052] px-4 py-2 text-xs font-semibold text-[#080909] hover:bg-[#E4C783] disabled:opacity-50"
                  >
                    {busy ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : null}
                    <span>{createMode ? 'Create Account & Link CLI' : 'Sign In & Link CLI'}</span>
                  </button>
                </form>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleGoogleAuth(wantSwitch)}
                  className="irnix-transition flex w-full items-center justify-center gap-2 rounded-lg border border-[rgba(198,160,82,0.28)] bg-[#171819] px-4 py-2.5 text-xs font-semibold text-[#E4C783] hover:border-[#C6A052] disabled:opacity-50"
                >
                  <span>{wantSwitch ? 'Switch Google Account' : 'Continue with Google'}</span>
                </button>
              </div>
            )}

            {errorMsg && (
              <div className="rounded-lg border border-[#C95B5B]/45 bg-[#C95B5B]/10 p-3 text-xs text-[#E8A3A3]">
                {errorMsg}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
