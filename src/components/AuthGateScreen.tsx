import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  KeyRound,
  Lock,
  Mail,
  RefreshCw,
  ShieldCheck,
  User as UserIcon,
} from 'lucide-react';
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
  embedded?: boolean;
  subtitle?: string;
}

type AuthMode = 'signin' | 'signup' | 'reset';

export const AuthGateScreen: React.FC<AuthGateScreenProps> = ({
  productName = 'IRNIX CAPITAL',
  defaultModel = 'gemini-4-hydrogen',
  desktopStatusBar,
  onReturnWebsite,
  returnLabel = 'Return to Website',
  embedded = false,
  subtitle,
}) => {
  const [mode, setMode] = useState<AuthMode>('signin');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const googleSupported = isGooglePopupSupported();

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setErrorMsg(null);
    setInfoMsg(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setErrorMsg('Enter your email address.');
      return;
    }

    if (mode === 'reset') {
      setBusy(true);
      try {
        await sendPasswordReset(cleanEmail);
        setInfoMsg(`Password reset email sent to ${cleanEmail}. Check your inbox and spam folder.`);
      } catch (err) {
        setErrorMsg(mapFirebaseAuthError(err));
      } finally {
        setBusy(false);
      }
      return;
    }

    if (!password) {
      setErrorMsg('Enter your password.');
      return;
    }

    if (mode === 'signup') {
      if (password.length < 6) {
        setErrorMsg('Password must be at least 6 characters long.');
        return;
      }
      if (password !== confirmPassword) {
        setErrorMsg('Passwords do not match.');
        return;
      }
    }

    setBusy(true);
    try {
      if (mode === 'signup') {
        await signUpWithEmail({
          displayName: displayName.trim(),
          email: cleanEmail,
          password,
          defaultModel,
        });
      } else {
        await signInWithEmail(cleanEmail, password, defaultModel);
      }
    } catch (err) {
      setErrorMsg(mapFirebaseAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleLogin = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    setBusy(true);
    try {
      await signInWithGoogle(defaultModel);
    } catch (err) {
      setErrorMsg(mapFirebaseAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const authCard = (
    <div className="w-full max-w-md rounded-xl border border-[rgba(198,160,82,0.24)] bg-[#101112] p-7 shadow-[0_24px_80px_rgba(0,0,0,0.65)]">
      <div className="flex items-center justify-between gap-3 border-b border-[rgba(198,160,82,0.16)] pb-5">
        <div className="flex items-center gap-3">
          <BrandLogo size={38} />
          <div>
            <div className="font-mono text-[10px] tracking-[0.22em] text-[#C6A052] uppercase">
              IRNIX SHUT ECOSYSTEM
            </div>
            <h1 className="font-editorial text-2xl font-semibold tracking-tight text-[#F4F0E7]">
              {productName} Access
            </h1>
          </div>
        </div>
        <div className="inline-flex items-center gap-1.5 rounded border border-[rgba(198,160,82,0.28)] bg-[#171819] px-2.5 py-1 font-mono text-[10px] tracking-wider text-[#E4C783]">
          <ShieldCheck className="h-3.5 w-3.5 text-[#C6A052]" />
          <span>VERIFIED</span>
        </div>
      </div>

      {subtitle && (
        <p className="mt-4 text-xs leading-relaxed text-[#A6A39B]">
          {subtitle}
        </p>
      )}

      <div className="mt-5 grid grid-cols-2 gap-1.5 rounded-lg border border-[rgba(198,160,82,0.18)] bg-[#080909] p-1 text-xs font-semibold">
        <button
          type="button"
          onClick={() => switchMode('signin')}
          className={`irnix-transition rounded-md px-3 py-2 ${
            mode === 'signin'
              ? 'bg-[#C6A052] text-[#080909]'
              : 'text-[#A6A39B] hover:text-[#F4F0E7]'
          }`}
        >
          Sign In
        </button>
        <button
          type="button"
          onClick={() => switchMode('signup')}
          className={`irnix-transition rounded-md px-3 py-2 ${
            mode === 'signup'
              ? 'bg-[#C6A052] text-[#080909]'
              : 'text-[#A6A39B] hover:text-[#F4F0E7]'
          }`}
        >
          Create Account
        </button>
      </div>

      <form onSubmit={handleSubmit} className="mt-5 space-y-4">
        {mode === 'signup' && (
          <div>
            <label htmlFor="auth-name" className="block text-xs font-medium text-[#A6A39B]">
              Full Name
            </label>
            <div className="relative mt-1.5">
              <UserIcon className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-[#8F7545]" />
              <input
                id="auth-name"
                type="text"
                autoComplete="name"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Executive Name"
                className="w-full rounded-lg border border-[rgba(198,160,82,0.22)] bg-[#171819] py-2.5 pr-3 pl-9 text-sm text-[#F4F0E7] placeholder:text-[#A6A39B]/45 focus:border-[#C6A052] focus:outline-none"
              />
            </div>
          </div>
        )}

        <div>
          <label htmlFor="auth-email" className="block text-xs font-medium text-[#A6A39B]">
            Email Address
          </label>
          <div className="relative mt-1.5">
            <Mail className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-[#8F7545]" />
            <input
              id="auth-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="executive@domain.com"
              className="w-full rounded-lg border border-[rgba(198,160,82,0.22)] bg-[#171819] py-2.5 pr-3 pl-9 text-sm text-[#F4F0E7] placeholder:text-[#A6A39B]/45 focus:border-[#C6A052] focus:outline-none"
            />
          </div>
        </div>

        {mode !== 'reset' && (
          <div>
            <div className="flex items-center justify-between">
              <label htmlFor="auth-password" className="block text-xs font-medium text-[#A6A39B]">
                Password
              </label>
              {mode === 'signin' && (
                <button
                  type="button"
                  onClick={() => switchMode('reset')}
                  className="text-xs text-[#C6A052] hover:text-[#E4C783] hover:underline"
                >
                  Forgot password?
                </button>
              )}
            </div>
            <div className="relative mt-1.5">
              <Lock className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-[#8F7545]" />
              <input
                id="auth-password"
                type="password"
                required
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === 'signup' ? 'At least 6 characters' : 'Enter password'}
                className="w-full rounded-lg border border-[rgba(198,160,82,0.22)] bg-[#171819] py-2.5 pr-3 pl-9 text-sm text-[#F4F0E7] placeholder:text-[#A6A39B]/45 focus:border-[#C6A052] focus:outline-none"
              />
            </div>
          </div>
        )}

        {mode === 'signup' && (
          <div>
            <label htmlFor="auth-confirm" className="block text-xs font-medium text-[#A6A39B]">
              Confirm Password
            </label>
            <div className="relative mt-1.5">
              <KeyRound className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-[#8F7545]" />
              <input
                id="auth-confirm"
                type="password"
                required
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter password"
                className="w-full rounded-lg border border-[rgba(198,160,82,0.22)] bg-[#171819] py-2.5 pr-3 pl-9 text-sm text-[#F4F0E7] placeholder:text-[#A6A39B]/45 focus:border-[#C6A052] focus:outline-none"
              />
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="flex items-start gap-2 rounded-lg border border-[#C95B5B]/45 bg-[#C95B5B]/10 p-3 text-xs text-[#E8A3A3]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#C95B5B]" />
            <span>{errorMsg}</span>
          </div>
        )}

        {infoMsg && (
          <div className="flex items-start gap-2 rounded-lg border border-[#34D399]/35 bg-[#34D399]/10 p-3 text-xs text-[#34D399]">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{infoMsg}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={busy}
          className="irnix-transition flex w-full items-center justify-center gap-2 rounded-lg bg-[#C6A052] px-4 py-2.5 text-sm font-semibold text-[#080909] hover:bg-[#E4C783] disabled:opacity-50"
        >
          {busy ? <RefreshCw className="h-4 w-4 animate-spin" /> : null}
          <span>
            {mode === 'signup'
              ? 'Create IRNIX Account'
              : mode === 'reset'
                ? 'Send Reset Link'
                : `Sign In to ${productName}`}
          </span>
        </button>

        {mode === 'reset' && (
          <button
            type="button"
            onClick={() => switchMode('signin')}
            className="w-full rounded-lg border border-[rgba(198,160,82,0.22)] bg-[#080909] px-3 py-2 text-xs font-medium text-[#A6A39B] hover:text-[#F4F0E7]"
          >
            Back to Sign In
          </button>
        )}
      </form>

      <div className="my-5 flex items-center gap-3 text-[10px] tracking-[0.18em] text-[#8F7545] uppercase">
        <div className="h-px flex-1 bg-[rgba(198,160,82,0.18)]" />
        <span>OR</span>
        <div className="h-px flex-1 bg-[rgba(198,160,82,0.18)]" />
      </div>

      {googleSupported ? (
        <button
          type="button"
          disabled={busy}
          onClick={handleGoogleLogin}
          className="irnix-transition flex w-full items-center justify-center gap-2 rounded-lg border border-[rgba(198,160,82,0.28)] bg-[#171819] px-4 py-2.5 text-xs font-semibold text-[#F4F0E7] hover:border-[#C6A052] hover:text-[#E4C783] disabled:opacity-50"
        >
          <span>Continue with Google</span>
        </button>
      ) : (
        <div className="rounded-lg border border-[rgba(198,160,82,0.18)] bg-[#080909] p-3 text-[11px] leading-relaxed text-[#A6A39B]">
          Desktop packaged mode (<code className="font-mono text-[#E4C783]">file://</code>) uses Firebase Email &amp; Password above so sessions stay synced directly with IRNIX RIVALRI Android.
        </div>
      )}

      {onReturnWebsite && (
        <button
          type="button"
          onClick={onReturnWebsite}
          className="irnix-transition mt-4 flex w-full items-center justify-center gap-2 rounded-lg border border-[rgba(198,160,82,0.18)] bg-[#080909] px-3 py-2 text-xs font-medium text-[#A6A39B] hover:border-[#C6A052]/40 hover:text-[#F4F0E7]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>{returnLabel}</span>
        </button>
      )}
    </div>
  );

  if (embedded) {
    return (
      <div className="flex flex-col bg-[#080909] py-10 text-[#F4F0E7]">
        {desktopStatusBar}
        <div className="flex flex-1 items-center justify-center px-4 py-6">{authCard}</div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#080909] text-[#F4F0E7]">
      {desktopStatusBar}

      <div className="mx-auto grid w-full max-w-6xl flex-1 grid-cols-1 items-center gap-10 px-6 py-10 lg:grid-cols-12">
        <div className="hidden lg:col-span-6 lg:flex lg:flex-col lg:justify-between lg:rounded-xl lg:border lg:border-[rgba(198,160,82,0.20)] lg:bg-[#101112] lg:p-10">
          <div>
            <div className="flex items-center gap-3">
              <BrandLogo size={42} />
              <div>
                <p className="font-mono text-[11px] tracking-[0.24em] text-[#C6A052] uppercase">
                  IRNIX SHUT
                </p>
                <p className="text-xs text-[#A6A39B]">Executive Intelligence Ecosystem</p>
              </div>
            </div>

            <h2 className="font-editorial mt-8 text-4xl leading-[1.08] font-semibold text-[#F4F0E7]">
              Private Command Architecture Across Desktop &amp; Mobile.
            </h2>
            <p className="mt-4 text-sm leading-relaxed text-[#A6A39B]">
              One verified Firebase identity synchronizes <strong className="text-[#F4F0E7]">IRNIX CAPITAL</strong> for Windows, <strong className="text-[#F4F0E7]">IRNIX RIVALRI</strong> for Android, <strong className="text-[#F4F0E7]">IRNIX ONEKEY</strong>, and integrated <strong className="text-[#F4F0E7]">IRNIX Terminal</strong>.
            </p>
          </div>

          <div className="mt-10 space-y-3 border-t border-[rgba(198,160,82,0.18)] pt-6 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[#E4C783]">IRNIX CAPITAL</span>
              <span className="text-[#A6A39B]">Windows 10/11 Command Studio</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="font-mono text-[#E4C783]">IRNIX RIVALRI</span>
              <span className="text-[#A6A39B]">Android Companion &amp; WebSocket Relay</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="font-mono text-[#E4C783]">IRNIX ONEKEY</span>
              <span className="text-[#A6A39B]">Promo-Gated Hardware &amp; Device Bridge</span>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-center lg:col-span-6">{authCard}</div>
      </div>
    </div>
  );
};
