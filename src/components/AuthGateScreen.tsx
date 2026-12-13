import React, { useState } from 'react';
import { AlertCircle, ArrowLeft, CheckCircle2, Lock, Mail, RefreshCw, ShieldCheck, User as UserIcon } from 'lucide-react';
import {
  isGooglePopupSupported,
  mapFirebaseAuthError,
  sendPasswordReset,
  signInWithEmail,
  signInWithGoogle,
  signUpWithEmail,
} from '../core/firebaseClient';
import { BrandLogo } from './BrandLogo';

interface AuthGateScreenProps {
  productName?: string;
  defaultModel?: string;
  desktopStatusBar?: React.ReactNode;
  onReturnWebsite?: () => void;
  returnLabel?: string;
}
type AuthMode = 'signin' | 'signup' | 'reset';

export const AuthGateScreen: React.FC<AuthGateScreenProps> = ({
  productName = 'IRNIX CAPITAL',
  defaultModel = 'gemini-4-hydrogen',
  desktopStatusBar,
  onReturnWebsite,
  returnLabel = 'Return to Website',
}) => {
  const [mode, setMode] = useState<AuthMode>('signin');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const googleSupported = isGooglePopupSupported();

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setError(null);
    setInfo(null);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setInfo(null);
    const cleanEmail = email.trim();
    if (!cleanEmail) return setError('Enter your email address.');
    if (mode === 'reset') {
      setBusy(true);
      try {
        await sendPasswordReset(cleanEmail);
        setInfo(`Password reset email sent to ${cleanEmail}. Check your inbox and spam folder.`);
      } catch (err) { setError(mapFirebaseAuthError(err)); }
      finally { setBusy(false); }
      return;
    }
    if (!password) return setError('Enter your password.');
    if (mode === 'signup' && password.length < 6) return setError('Password must be at least 6 characters long.');
    if (mode === 'signup' && password !== confirmPassword) return setError('Passwords do not match.');
    setBusy(true);
    try {
      if (mode === 'signup') {
        await signUpWithEmail({ displayName: displayName.trim(), email: cleanEmail, password, defaultModel });
      } else {
        await signInWithEmail(cleanEmail, password, defaultModel);
      }
    } catch (err) { setError(mapFirebaseAuthError(err)); }
    finally { setBusy(false); }
  };

  const googleLogin = async () => {
    setError(null);
    setInfo(null);
    setBusy(true);
    try { await signInWithGoogle(defaultModel); }
    catch (err) { setError(mapFirebaseAuthError(err)); }
    finally { setBusy(false); }
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#050607] text-zinc-100">
      {desktopStatusBar}
      <div className="flex flex-1 items-center justify-center px-4 py-10">
        <div className="w-full max-w-md rounded-xl border border-white/10 bg-[#0b0e12] p-7 shadow-2xl">
          <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-5">
            <div className="flex items-center gap-3">
              <BrandLogo size={36} />
              <div>
                <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#22ff88]">IRNIX SHUT ECOSYSTEM</div>
                <h1 className="font-display text-lg font-bold tracking-tight text-white">{productName} Access</h1>
              </div>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#22ff88]/30 bg-[#22ff88]/10 px-2.5 py-1 font-mono text-[10px] text-[#22ff88]">
              <ShieldCheck className="h-3.5 w-3.5" /> FIREBASE AUTH
            </span>
          </div>
          <div className="mt-5 grid grid-cols-2 gap-2 rounded-lg border border-white/10 bg-[#050607] p-1 text-xs font-semibold">
            <button type="button" onClick={() => switchMode('signin')} className={`rounded-md px-3 py-2 ${mode === 'signin' ? 'bg-[#22ff88] text-[#050607]' : 'text-zinc-400 hover:text-white'}`}>Sign In</button>
            <button type="button" onClick={() => switchMode('signup')} className={`rounded-md px-3 py-2 ${mode === 'signup' ? 'bg-[#22ff88] text-[#050607]' : 'text-zinc-400 hover:text-white'}`}>Create Account</button>
          </div>
          <form onSubmit={submit} className="mt-5 space-y-4">
            {mode === 'signup' && (
              <label className="block text-xs text-zinc-400">Full Name
                <span className="relative mt-1.5 block">
                  <UserIcon className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-500" />
                  <input type="text" autoComplete="name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Commander" className="w-full rounded-lg border border-white/15 bg-[#050607] py-2 pl-9 pr-3 text-sm text-white" />
                </span>
              </label>
            )}
            <label className="block text-xs text-zinc-400">Email Address
              <span className="relative mt-1.5 block">
                <Mail className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-500" />
                <input required type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@domain.com" className="w-full rounded-lg border border-white/15 bg-[#050607] py-2 pl-9 pr-3 text-sm text-white" />
              </span>
            </label>
            {mode !== 'reset' && (
              <label className="block text-xs text-zinc-400">
                <span className="flex items-center justify-between">Password
                  {mode === 'signin' && <button type="button" onClick={() => switchMode('reset')} className="text-[#22ff88] hover:underline">Forgot password?</button>}
                </span>
                <span className="relative mt-1.5 block">
                  <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-500" />
                  <input required type="password" autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} placeholder={mode === 'signup' ? 'At least 6 characters' : 'Enter password'} className="w-full rounded-lg border border-white/15 bg-[#050607] py-2 pl-9 pr-3 text-sm text-white" />
                </span>
              </label>
            )}
            {mode === 'signup' && (
              <label className="block text-xs text-zinc-400">Confirm Password
                <input required type="password" autoComplete="new-password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#050607] px-3 py-2 text-sm text-white" />
              </label>
            )}
            {error && <div role="alert" className="flex items-start gap-2 rounded-lg border border-rose-400/40 bg-rose-400/10 p-3 text-xs text-rose-200"><AlertCircle className="h-4 w-4 shrink-0" />{error}</div>}
            {info && <div role="status" className="flex items-start gap-2 rounded-lg border border-[#22ff88]/35 bg-[#22ff88]/10 p-3 text-xs text-[#22ff88]"><CheckCircle2 className="h-4 w-4 shrink-0" />{info}</div>}
            <button type="submit" disabled={busy} className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#22ff88] px-4 py-2.5 text-sm font-bold text-[#050607] disabled:opacity-50">
              {busy && <RefreshCw className="h-4 w-4 animate-spin" />}
              {mode === 'signup' ? 'Create IRNIX Account' : mode === 'reset' ? 'Send Reset Link' : `Sign In to ${productName}`}
            </button>
            {mode === 'reset' && <button type="button" onClick={() => switchMode('signin')} className="w-full rounded-lg border border-white/10 px-3 py-2 text-xs text-zinc-300">Back to Sign In</button>}
          </form>
          <div className="my-5 flex items-center gap-3 text-[11px] text-zinc-500"><div className="h-px flex-1 bg-white/10" />OR<div className="h-px flex-1 bg-white/10" /></div>
          {googleSupported ? (
            <button type="button" disabled={busy} onClick={() => void googleLogin()} className="w-full rounded-lg border border-white/15 bg-[#10141a] px-4 py-2.5 text-xs font-semibold text-white hover:border-[#22ff88]/40 disabled:opacity-50">Continue with Google</button>
          ) : (
            <p className="rounded-lg border border-white/10 bg-[#050607] p-3 text-[11px] leading-relaxed text-zinc-400">Packaged desktop mode uses Firebase Email &amp; Password because Google OAuth popups are not supported from file:// pages.</p>
          )}
          {onReturnWebsite && <button type="button" onClick={onReturnWebsite} className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg border border-white/10 bg-[#050607] px-3 py-2 text-xs text-zinc-400 hover:text-white"><ArrowLeft className="h-3.5 w-3.5" />{returnLabel}</button>}
        </div>
      </div>
    </div>
  );
};
