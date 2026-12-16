import React, { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowLeft,
  CheckCircle2,
  KeyRound,
  LockKeyhole,
  LogOut,
  MailCheck,
  RefreshCw,
  ShieldCheck,
  Usb,
} from 'lucide-react';
import { apiFetch } from '../core/apiClient';
import {
  resendVerificationEmail,
  signOutFirebase,
  subscribeFirebaseAuth,
} from '../core/firebaseClient';
import { getWebUsbAvailability, type WebUsbDeviceSnapshot } from '../core/webUsbBeatO';
import { AuthGateScreen } from './AuthGateScreen';
import { IrnixPortableMode } from './onekey/IrnixPortableMode';
import { OneKeyAdminPanel } from './onekey/OneKeyAdminPanel';
import { OneKeyEntryScreen, type OneKeyEntryMode } from './onekey/OneKeyEntryScreen';
import { OneKeyPhoneFeatures } from './onekey/OneKeyPhoneFeatures';
import { OneKeyUnifiedDashboard } from './onekey/OneKeyUnifiedDashboard';
import { AdminLockGate } from './website/AdminLockGate';

interface ActiveRedemption {
  id: string;
  couponId: string;
  uid: string;
  email: string;
  redeemedAt: string;
}

interface OneKeyPortalProps {
  onReturnWebsite?: () => void;
  isAdmin?: boolean;
  initialMode?: OneKeyEntryMode;
}

function resolveInitialMode(propMode?: OneKeyEntryMode): OneKeyEntryMode {
  if (propMode) return propMode;
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    const m = params.get('mode');
    if (m === 'portable') return 'portable';
    if (m === 'god_mob') return 'god_mob';
  }
  return 'entry';
}

export const OneKeyPortal: React.FC<OneKeyPortalProps> = ({
  onReturnWebsite,
  isAdmin = false,
  initialMode,
}) => {
  const [portalMode, setPortalMode] = useState<OneKeyEntryMode>(() => resolveInitialMode(initialMode));
  const [selectedUsb, setSelectedUsb] = useState<WebUsbDeviceSnapshot | null>(null);

  const [authResolved, setAuthResolved] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [checkingActivation, setCheckingActivation] = useState(false);
  const [redemption, setRedemption] = useState<ActiveRedemption | null>(null);

  const [promo, setPromo] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [messageTone, setMessageTone] = useState<'neutral' | 'error' | 'success'>('neutral');
  const [showAdminDrawer, setShowAdminDrawer] = useState(false);
  const [adminLockToken, setAdminLockToken] = useState<string | null>(null);
  const [verificationNotice, setVerificationNotice] = useState('');

  const usbAvailability = getWebUsbAvailability();

  const checkActivationStatus = useCallback(async (user: User) => {
    setCheckingActivation(true);
    setMessage('');
    try {
      const idToken = await user.getIdToken();
      const response = await apiFetch('/api/account/profile', {
        headers: { Authorization: `Bearer ${idToken}` },
        cache: 'no-store',
      });
      const data = (await response.json().catch(() => ({}))) as {
        entitlements?: Array<{ productId: string; status: string; source: string; grantedAt: string }>;
        redemption?: ActiveRedemption | null;
        error?: string;
      };

      if (response.status === 503) {
        setRedemption(null);
        setMessageTone('error');
        setMessage(
          data.error ||
            'Promo activation is temporarily unavailable because durable database storage is not configured.'
        );
        return;
      }

      if (response.ok) {
        const hasOneKeyEntitlement = (data.entitlements || []).some(
          (e) => (e.productId === 'onekey' || e.productId === 'all') && e.status === 'active'
        );
        if (hasOneKeyEntitlement || data.redemption) {
          const activeRed: ActiveRedemption = data.redemption || {
            id: 'ent_unlocked',
            couponId: 'admin_grant_or_promo',
            uid: user.uid,
            email: user.email || 'user',
            redeemedAt: new Date().toISOString(),
          };
          setRedemption(activeRed);
          setMessageTone('success');
          setMessage(`ONEKEY activated for ${activeRed.email}. Dashboard unlocked.`);
          return;
        }
      }

      const fallbackResp = await apiFetch('/api/os/coupons/me', {
        headers: { Authorization: `Bearer ${idToken}` },
        cache: 'no-store',
      });
      const fallbackData = (await fallbackResp.json().catch(() => ({}))) as {
        redemption?: ActiveRedemption | null;
      };
      if (fallbackResp.ok && fallbackData.redemption) {
        setRedemption(fallbackData.redemption);
        setMessageTone('success');
        setMessage(`Promo code redeemed for ${fallbackData.redemption.email}.`);
      } else {
        setRedemption(null);
      }
    } catch {
      setRedemption(null);
      setMessageTone('error');
      setMessage('Could not contact the activation service to verify your promo status.');
    } finally {
      setCheckingActivation(false);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = subscribeFirebaseAuth((user) => {
      setFirebaseUser(user);
      setAuthResolved(true);
      setVerificationNotice('');
      if (!user) {
        setRedemption(null);
        setPromo('');
        setMessage('');
        setCheckingActivation(false);
        setShowAdminDrawer(false);
        setAdminLockToken(null);
        return;
      }
      void checkActivationStatus(user);
    });
    return unsubscribe;
  }, [checkActivationStatus]);

  const handleLogout = async () => {
    setBusy(true);
    try {
      await signOutFirebase();
      setRedemption(null);
      setPromo('');
      setMessage('');
      setShowAdminDrawer(false);
      setAdminLockToken(null);
    } finally {
      setBusy(false);
    }
  };

  const handleResendVerification = async () => {
    try {
      await resendVerificationEmail();
      setVerificationNotice('Verification email sent. Check your inbox and spam folder.');
    } catch (err) {
      setVerificationNotice(err instanceof Error ? err.message : 'Unable to send verification email.');
    }
  };

  const submitPromo = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!firebaseUser) {
      setMessageTone('error');
      setMessage('Please sign in first before redeeming a promo code.');
      return;
    }
    const cleanCode = promo.trim().toUpperCase();
    if (!cleanCode) {
      setMessageTone('error');
      setMessage('Enter a ONEKEY promo code.');
      return;
    }

    setBusy(true);
    setMessageTone('neutral');
    setMessage('Verifying your account and checking the promo code…');
    try {
      const idToken = await firebaseUser.getIdToken();
      let response = await apiFetch('/api/entitlements/redeem', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ code: cleanCode, targetProduct: 'onekey' }),
        cache: 'no-store',
      });
      let data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        reason?: string;
        redemption?: ActiveRedemption;
        error?: string;
      };

      if (!response.ok || !data.ok) {
        response = await apiFetch('/api/os/coupons/redeem', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({ code: cleanCode }),
          cache: 'no-store',
        });
        data = (await response.json().catch(() => ({}))) as typeof data;
      }

      if (!response.ok || !data.ok) {
        const reason =
          data.reason === 'already_used'
            ? 'This promo code has already been used.'
            : data.reason === 'account_already_redeemed'
              ? 'This IRNIX account has already redeemed a promo code.'
              : data.reason === 'expired'
                ? 'This promo code has expired.'
                : data.reason === 'revoked'
                  ? 'This promo code has been disabled or revoked.'
                  : data.error || 'Promo code could not be verified.';
        setMessageTone('error');
        setMessage(reason);
        return;
      }

      const activeRed: ActiveRedemption = data.redemption || {
        id: 'red_' + Date.now(),
        couponId: cleanCode,
        uid: firebaseUser.uid,
        email: firebaseUser.email || 'user',
        redeemedAt: new Date().toISOString(),
      };
      setRedemption(activeRed);
      setPromo('');
      setMessageTone('success');
      setMessage('Promo code verified and bound to your IRNIX account. ONEKEY dashboard unlocked.');
    } catch {
      setMessageTone('error');
      setMessage('Could not contact the activation service. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  // ONEKEY account-first gate: no menu, Portable mode, or GOD MOB mode is shown before sign-in.
  if (!authResolved) {
    return (
      <section className="mx-auto flex min-h-[60vh] max-w-md items-center justify-center px-6 py-16">
        <div className="flex items-center gap-3 rounded-xl border border-[#C6A052]/20 bg-[#101112] px-6 py-4 text-xs text-[#F4F0E7]">
          <RefreshCw className="h-4 w-4 animate-spin text-[#C6A052]" />
          <span>Restoring your IRNIX ONEKEY account…</span>
        </div>
      </section>
    );
  }

  if (!firebaseUser) {
    return (
      <AuthGateScreen
        embedded
        productName="IRNIX ONEKEY"
        subtitle="Sign up or log in first. After authentication, choose GOD MOB AREA for promo activation and protected phone controls, or IRNIX PORTABLE for the AI assistant and browser quick actions."
        onReturnWebsite={onReturnWebsite}
        returnLabel="Return to IRNIX Website"
      />
    );
  }

  // Mode 1: ONEKEY Entry Screen (GOD MOB AREA vs IRNIX PORTABLE + BeatO WebUSB Detector + PWA Install)
  if (portalMode === 'entry') {
    return (
      <OneKeyEntryScreen
        isActivated={Boolean(redemption)}
        userEmail={firebaseUser?.email || null}
        onReturnWebsite={onReturnWebsite}
        onSelectMode={(nextMode, usb) => {
          if (usb) setSelectedUsb(usb);
          setPortalMode(nextMode);
        }}
      />
    );
  }

  // Mode 2: IRNIX PORTABLE PWA Mode (Floating Dynamic Island + Voice STT/TTS + Gemini AI + Quick Actions)
  if (portalMode === 'portable') {
    return (
      <IrnixPortableMode
        firebaseUser={firebaseUser}
        onBackToEntry={() => setPortalMode('entry')}
        onSwitchToGodMob={() => setPortalMode('god_mob')}
      />
    );
  }

  // Mode 3: GOD MOB AREA (Mandatory Auth -> Promo Activation -> Unified 4-Tab ONEKEY Dashboard)
  // Stage 0: Restoring session
  if (!authResolved) {
    return (
      <section className="mx-auto flex min-h-[60vh] max-w-md items-center justify-center px-6 py-16">
        <div className="flex items-center gap-3 rounded-xl border border-[#C6A052]/20 bg-[#101112] px-6 py-4 text-xs text-[#F4F0E7]">
          <RefreshCw className="h-4 w-4 animate-spin text-[#C6A052]" />
          <span>Restoring IRNIX ONEKEY session…</span>
        </div>
      </section>
    );
  }

  // Stage 1: MANDATORY AUTH-FIRST GATE
  if (!firebaseUser) {
    return (
      <AuthGateScreen
        embedded
        productName="IRNIX ONEKEY · GOD MOB AREA"
        subtitle="Sign up or log in with your IRNIX SHUT account first. After authentication, verify your ONEKEY promo code to unlock the unified dashboard."
        onReturnWebsite={() => setPortalMode('entry')}
        returnLabel="Back to ONEKEY Gateway"
      />
    );
  }

  // Stage 2: Checking server-side promo redemption status
  if (checkingActivation) {
    return (
      <section className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center gap-4 px-6 py-16">
        <div className="flex items-center gap-3 rounded-xl border border-[#C6A052]/20 bg-[#101112] px-6 py-4 text-xs text-[#F4F0E7]">
          <RefreshCw className="h-4 w-4 animate-spin text-[#C6A052]" />
          <span>Checking ONEKEY promo activation for {firebaseUser.email || firebaseUser.uid}…</span>
        </div>
        <button
          type="button"
          onClick={() => void handleLogout()}
          className="inline-flex items-center gap-1.5 text-xs text-[#A6A39B] hover:text-[#F4F0E7]"
        >
          <LogOut className="h-3.5 w-3.5" />
          <span>Log out</span>
        </button>
      </section>
    );
  }

  const accountBar = (
    <div className="mx-auto mb-6 flex max-w-6xl flex-wrap items-center justify-between gap-4 rounded-xl border border-[#C6A052]/20 bg-[#101112] px-5 py-3.5">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#C6A052]/35 bg-[#C6A052]/12">
          <KeyRound className="h-4 w-4 text-[#C6A052]" />
        </div>
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs font-semibold text-[#F4F0E7]">
              {firebaseUser.email || firebaseUser.uid}
            </span>
            <span aria-hidden="true" className="text-[#A6A39B]">·</span>
            {redemption ? (
              <span className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-[#34D399]">
                <CheckCircle2 className="h-3 w-3" /> ONEKEY ACTIVATED
              </span>
            ) : (
              <span className="font-mono text-[11px] font-medium text-[#E4C783]">
                PROMO ACTIVATION REQUIRED
              </span>
            )}
          </div>
          <p className="mt-0.5 text-[11px] text-[#A6A39B]">
            {redemption
              ? `Activated ${new Date(redemption.redeemedAt).toLocaleString()} · Bound to UID ${firebaseUser.uid.slice(0, 10)}…`
              : 'Enter a valid IRNIX ONEKEY promo code to unlock GOD MOB AREA.'}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setPortalMode('entry')}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#C6A052]/25 bg-[#080909] px-3 py-1.5 text-xs text-[#F4F0E7] hover:border-[#C6A052]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Gateway</span>
        </button>
        <button
          type="button"
          onClick={() => setPortalMode('portable')}
          className="rounded-lg border border-[#C6A052]/30 bg-[#C6A052]/12 px-3 py-1.5 text-xs font-medium text-[#E4C783] hover:bg-[#C6A052]/20"
        >
          Portable Mode
        </button>
        {!firebaseUser.emailVerified && (
          <button
            type="button"
            onClick={() => void handleResendVerification()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#C6A052]/35 bg-[#C6A052]/12 px-3 py-1.5 text-xs text-[#E4C783] hover:bg-[#C6A052]/20"
          >
            <MailCheck className="h-3.5 w-3.5" />
            <span>Verify email</span>
          </button>
        )}
        {isAdmin && (
          <button
            type="button"
            onClick={() => setShowAdminDrawer((v) => !v)}
            className="rounded-lg border border-[#C6A052]/25 bg-[#080909] px-3 py-1.5 text-xs text-[#F4F0E7] hover:border-[#C6A052] hover:text-[#E4C783]"
          >
            {showAdminDrawer ? 'Hide Promo Admin' : 'Admin Promo Manager'}
          </button>
        )}
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleLogout()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#C6A052]/20 bg-[#080909] px-3.5 py-1.5 text-xs font-medium text-[#F4F0E7] hover:border-[#C95B5B]/50 hover:text-[#E8A3A3] disabled:opacity-50"
        >
          <LogOut className="h-3.5 w-3.5" />
          <span>Logout</span>
        </button>
      </div>
    </div>
  );

  // Stage 3: Authenticated user WITHOUT active promo -> Promo Code Verification Page
  if (!redemption) {
    return (
      <section className="mx-auto max-w-7xl px-6 py-10 sm:py-14">
        {accountBar}

        {verificationNotice && (
          <div className="mx-auto mb-6 max-w-6xl rounded-xl border border-[#C6A052]/30 bg-[#C6A052]/10 px-4 py-3 text-xs text-[#E4C783]">
            {verificationNotice}
          </div>
        )}

        <div className="mx-auto max-w-3xl text-center">
          <p className="font-mono text-xs uppercase tracking-[0.22em] text-[#C6A052]">
            GOD MOB AREA · Step 2 of 2 · Promo Code Activation
          </p>
          <h1 className="font-editorial mt-3 text-3xl font-semibold text-[#F4F0E7] sm:text-5xl">
            Activate IRNIX ONEKEY
          </h1>
          <p className="mt-4 text-sm leading-relaxed text-[#A6A39B] sm:text-base">
            Enter your IRNIX ONEKEY promo code below. Valid codes are verified atomically on the server and unlock your Device, Security, AI, and 18 Phone Features dashboard.
          </p>
        </div>

        <div className="mx-auto mt-10 grid max-w-5xl gap-6 lg:grid-cols-2">
          <div className="rounded-2xl border border-[#C6A052]/25 bg-[#101112] p-6">
            <div className="flex items-center gap-3">
              <ShieldCheck className="h-5 w-5 text-[#C6A052]" />
              <h2 className="font-display text-lg font-semibold text-[#F4F0E7]">Promo code verification</h2>
            </div>
            <form onSubmit={submitPromo} className="mt-5 space-y-4">
              <label className="block text-xs text-[#A6A39B]">
                IRNIX ONEKEY promo code
                <input
                  value={promo}
                  onChange={(event) => setPromo(event.target.value.toUpperCase())}
                  placeholder="IRNIX-XXXX-XXXX-XXXX-XXXX-XXXX"
                  maxLength={40}
                  autoComplete="off"
                  className="mt-2 w-full rounded-lg border border-[#C6A052]/25 bg-[#080909] px-3.5 py-3 font-mono text-sm text-[#F4F0E7] placeholder:text-[#A6A39B]/45 focus:border-[#C6A052] focus:outline-none"
                />
              </label>
              <button
                type="submit"
                disabled={busy || !promo.trim()}
                className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-lg bg-[#C6A052] px-4 py-3 text-sm font-bold text-[#080909] hover:bg-[#E4C783] disabled:opacity-45"
              >
                {busy ? <RefreshCw className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
                <span>{busy ? 'Verifying promo code…' : 'Activate ONEKEY Access'}</span>
              </button>
            </form>

            {message && (
              <div
                role="alert"
                className={`mt-4 rounded-xl border p-3.5 text-xs leading-relaxed ${
                  messageTone === 'error'
                    ? 'border-[#C95B5B]/45 bg-[#C95B5B]/10 text-[#E8A3A3]'
                    : 'border-[#C6A052]/20 bg-[#080909] text-[#F4F0E7]'
                }`}
              >
                {message}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-[#C6A052]/20 bg-[#101112] p-6">
            <div className="flex items-center gap-3">
              <Usb className="h-5 w-5 text-[#C6A052]" />
              <h2 className="font-display text-lg font-semibold text-[#F4F0E7]">Browser WebUSB &amp; BeatO Curve</h2>
            </div>
            <ol className="mt-5 space-y-3.5 text-sm text-[#F4F0E7]">
              <li className="flex gap-3">
                <span className="font-mono text-[#C6A052]">01</span>
                <span>Connect your BeatO Curve or USB-C accessory using an OTG adapter on Android Chrome or Desktop Chrome.</span>
              </li>
              <li className="flex gap-3">
                <span className="font-mono text-[#C6A052]">02</span>
                <span>WebUSB runs directly inside this installable PWA — no APK installation or Termux required.</span>
              </li>
              <li className="flex gap-3">
                <span className="font-mono text-[#C6A052]">03</span>
                <span>Once activated, register your device in Tab A to enable USB disconnect lock and connection history.</span>
              </li>
            </ol>
            <div className="mt-5 rounded-xl border border-[#C6A052]/25 bg-[#171819] p-4">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#E4C783]">
                <LockKeyhole className="h-4 w-4" />
                <span>{usbAvailability.supported ? 'WebUSB Ready on This Browser' : 'WebUSB Browser Notice'}</span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-[#A6A39B]">{usbAvailability.reason}</p>
            </div>
          </div>
        </div>

        {isAdmin && showAdminDrawer && firebaseUser && (
          adminLockToken ? (
            <OneKeyAdminPanel />
          ) : (
            <AdminLockGate
              firebaseUser={firebaseUser}
              title="ONEKEY Admin Section Locked"
              subtitle="Enter the IRNIX Admin lock username and password to unlock ONEKEY coupon administration."
              onUnlocked={(token) => setAdminLockToken(token)}
            />
          )
        )}
      </section>
    );
  }

  // Stage 4: Authenticated & Promo Activated -> Unified 4-Tab ONEKEY Command Dashboard
  return (
    <section className="mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-12">
      {accountBar}

      {verificationNotice && (
        <div className="mx-auto mb-6 max-w-6xl rounded-xl border border-[#C6A052]/30 bg-[#C6A052]/10 px-4 py-3 text-xs text-[#E4C783]">
          {verificationNotice}
        </div>
      )}

      <OneKeyUnifiedDashboard
        firebaseUser={firebaseUser}
        redemptionEmail={redemption.email}
        redemptionDate={redemption.redeemedAt}
        initialUsbDevice={selectedUsb}
        phoneFeaturesNode={<OneKeyPhoneFeatures enabled={true} />}
      />

      {isAdmin && showAdminDrawer && firebaseUser && (
        adminLockToken ? (
          <OneKeyAdminPanel />
        ) : (
          <AdminLockGate
            firebaseUser={firebaseUser}
            title="ONEKEY Admin Section Locked"
            subtitle="Enter the IRNIX Admin lock username and password to unlock ONEKEY coupon administration."
            onUnlocked={(token) => setAdminLockToken(token)}
          />
        )
      )}
    </section>
  );
};
