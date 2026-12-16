import React, { useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from '../core/firebaseClient';
import { OneKeyPhoneFeatures } from './onekey/OneKeyPhoneFeatures';
import { OneKeyAdminPanel } from './onekey/OneKeyAdminPanel';
import { ArrowRight, Copy, KeyRound, LockKeyhole, ShieldCheck, Smartphone, Usb } from 'lucide-react';

const MODULES = [
  ['IRNIX Hardware Intelligence', 'CPU, GPU, RAM, temperatures, storage, fan speed and system health. Requires the Windows companion agent for PC telemetry.'],
  ['IRNIX Performance Engine', 'Benchmarking, bottleneck analysis and safe optimization recommendations.'],
  ['IRNIX Local AI Core', 'Hardware-aware local models and offline processing.'],
  ['IRNIX Device Control', 'Permission-based control for supported fans, lighting, sensors and peripherals.'],
  ['IRNIX Recovery System', 'Diagnostics, configuration backup, recovery guidance and health alerts.'],
  ['IRNIX Sentinel', 'Device authentication, session monitoring and unauthorized-access alerts.'],
  ['IRNIX Command Center', 'A unified dashboard for supported hardware tools and device status.'],
];

export const OneKeyPortal: React.FC = () => {
  const [promo, setPromo] = useState('');
  const [message, setMessage] = useState('Sign in with your verified IRNIX account, then enter a one-time promo code.');
  const [redeemed, setRedeemed] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (!user) {
        setRedeemed(false);
        setMessage('Sign in with your verified IRNIX account, then enter a one-time promo code.');
        return;
      }
      if (!user.emailVerified) {
        setMessage('Verify your account email before redeeming a promo code.');
        return;
      }
      try {
        const idToken = await user.getIdToken();
        const response = await fetch('/api/os/coupons/me', {
          headers: { Authorization: `Bearer ${idToken}` },
          cache: 'no-store',
        });
        const data = await response.json().catch(() => ({})) as {
          redemption?: { redeemedAt?: string } | null;
          error?: string;
        };
        if (response.ok && data.redemption) {
          setRedeemed(true);
          setMessage(`A promo code was already redeemed by this account${data.redemption.redeemedAt ? ` on ${new Date(data.redemption.redeemedAt).toLocaleString()}` : ''}. Hardware authentication remains pending.`);
        } else if (response.status === 503) {
          setMessage('Promo activation is temporarily unavailable because production durable storage is not configured. No code has been redeemed.');
        } else if (!response.ok && response.status !== 401) {
          setMessage(data.error || 'Could not check promo activation status.');
        }
      } catch {
        setMessage('Could not contact the activation service to check your promo status.');
      }
    });
    return unsubscribe;
  }, []);

  const submitPromo = async (event: React.FormEvent) => {
    event.preventDefault();
    const user = auth.currentUser;
    if (!user) {
      setMessage('Please sign in to IRNIX Studio first, then return here to redeem your promo code.');
      return;
    }
    if (!user.emailVerified) {
      setMessage('Your account email must be verified before a promo code can be redeemed.');
      return;
    }
    setBusy(true);
    setMessage('Verifying your account and checking the promo code…');
    try {
      const idToken = await user.getIdToken();
      const response = await fetch('/api/os/coupons/redeem', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ code: promo.trim().toUpperCase() }),
      });
      const data = await response.json().catch(() => ({})) as {
        ok?: boolean;
        reason?: string;
        error?: string;
      };
      if (!response.ok || !data.ok) {
        const reason = data.reason === 'already_used' ? 'This promo code has already been used.'
          : data.reason === 'account_already_redeemed' ? 'This IRNIX account has already redeemed a promo code.'
          : data.reason === 'expired' ? 'This promo code has expired.'
          : data.reason === 'revoked' ? 'This promo code has been revoked.'
          : data.error || 'Promo code could not be verified.';
        setMessage(reason);
        return;
      }
      setRedeemed(true);
      setMessage('Promo code redeemed for this verified account. Physical USB cryptographic verification is still pending, so hardware modules remain locked until the device protocol is validated.');
    } catch {
      setMessage('Could not contact the activation service. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mx-auto max-w-7xl px-6 py-12 sm:py-16">
      <div className="mx-auto max-w-3xl text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-[#22ff88]/30 bg-[#22ff88]/10">
          <KeyRound className="h-7 w-7 text-[#22ff88]" />
        </div>
        <p className="mt-5 font-mono text-xs uppercase tracking-[0.22em] text-[#22ff88]">USB connection & account activation</p>
        <h1 className="mt-3 font-display text-4xl font-bold text-white sm:text-5xl">IRNIX ONEKEY</h1>
        <p className="mt-4 text-base leading-relaxed text-zinc-300">
          Connect a supported USB device, sign in, and redeem a one-time IRNIX promo. Hardware authentication and feature access activate only after the device protocol is verified.
        </p>
      </div>

      <div className="mx-auto mt-10 grid max-w-5xl gap-5 lg:grid-cols-2">
        <div className="rounded-2xl border border-white/10 bg-[#0b0e12] p-6">
          <div className="flex items-center gap-3">
            <Usb className="h-5 w-5 text-[#22ff88]" />
            <h2 className="font-display text-lg font-semibold text-white">Activate with USB-C hardware</h2>
          </div>
          <ol className="mt-5 space-y-4 text-sm text-zinc-300">
            <li className="flex gap-3"><span className="font-mono text-[#22ff88]">01</span><span>Connect your BeatO Curve to an Android phone using a USB-C OTG adapter.</span></li>
            <li className="flex gap-3"><span className="font-mono text-[#22ff88]">02</span><span>Open IRNIX SHUT ONEKEY in Chrome or its installed PWA, then tap Connect / Scan USB and approve the browser's USB permission prompt.</span></li>
            <li className="flex gap-3"><span className="font-mono text-[#22ff88]">03</span><span>Use the app's USB descriptor display to record the device VID/PID. Android may ask you to confirm which app handles the USB device.</span></li>
            <li className="flex gap-3"><span className="font-mono text-[#22ff88]">04</span><span>Sign in here and redeem your one-time account promo. Physical-device authentication is a separate step and is not yet enabled.</span></li>
          </ol>
          <div className="mt-6 rounded-xl border border-amber-400/25 bg-amber-400/5 p-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-amber-200"><LockKeyhole className="h-4 w-4" /> Hardware authentication is not live yet</div>
            <p className="mt-2 text-xs leading-relaxed text-zinc-400">USB VID/PID values identify a device model but do not prove its identity. We must validate the BeatO Curve's supported protocol before issuing device-bound credentials.</p>
          </div>
        </div>

        <div className="rounded-2xl border border-white/10 bg-[#0b0e12] p-6">
          <div className="flex items-center gap-3">
            <ShieldCheck className="h-5 w-5 text-[#22ff88]" />
            <h2 className="font-display text-lg font-semibold text-white">Promo code verification</h2>
          </div>
          <form onSubmit={submitPromo} className="mt-5 space-y-3">
            <label htmlFor="onekey-promo" className="block text-xs font-medium uppercase tracking-wider text-zinc-400">One-time device promo code</label>
            <input id="onekey-promo" value={promo} disabled={redeemed} onChange={(event) => setPromo(event.target.value.toUpperCase())} placeholder="IRNIX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX" maxLength={40} className="w-full rounded-lg border border-white/15 bg-[#050607] px-4 py-3 font-mono text-sm text-white outline-none focus:border-[#22ff88]/60" />
            <button type="submit" disabled={!promo.trim() || busy || redeemed} className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#22ff88] px-4 py-3 text-sm font-semibold text-[#050607] disabled:cursor-not-allowed disabled:opacity-40">
              {busy ? 'Checking…' : redeemed ? 'Promo Redeemed' : 'Verify Promo Code'} <ArrowRight className="h-4 w-4" />
            </button>
          </form>
          <p role="status" className="mt-4 rounded-lg border border-white/10 bg-black/20 p-3 text-xs leading-relaxed text-zinc-400">{message}</p>
          <p className="mt-4 text-xs text-zinc-500">Promo redemption is account-bound and one-time. It does not by itself authenticate the USB hardware; device-bound access stays locked until a genuine hardware challenge-response protocol is verified.</p>
        </div>
      </div>

      <div className="mx-auto mt-12 max-w-5xl">
        <div className="flex items-end justify-between gap-4">
          <div><p className="font-mono text-xs uppercase tracking-wider text-[#22ff88]">Authorized workspace</p><h2 className="mt-2 font-display text-2xl font-bold text-white">IRNIX Hardware Tools</h2></div>
          <span className="rounded-full border border-amber-400/25 px-3 py-1 font-mono text-[10px] text-amber-200">7 modules · pending activation</span>
        </div>
        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {MODULES.map(([name, description], index) => (
            <article key={name} className="rounded-xl border border-white/10 bg-[#0b0e12] p-5">
              <div className="font-mono text-xs text-[#22ff88]">0{index + 1}</div>
              <h3 className="mt-2 font-semibold text-white">{name}</h3>
              <p className="mt-2 text-xs leading-relaxed text-zinc-400">{description}</p>
              <div className="mt-4 flex items-center gap-2 text-[10px] uppercase tracking-wider text-zinc-500"><LockKeyhole className="h-3 w-3" /> Locked until hardware verification</div>
            </article>
          ))}
        </div>
      </div>
      <OneKeyPhoneFeatures enabled={redeemed} />
      <OneKeyAdminPanel />

      <div className="mx-auto mt-8 max-w-5xl rounded-xl border border-white/10 bg-[#0b0e12] p-4 text-xs leading-relaxed text-zinc-500">
        <Smartphone className="mr-2 inline h-4 w-4 text-[#22ff88]" /> Browser/PWA-based ONEKEY portal. No separate ONEKEY APK or Termux installation is required. Remote Android phone-control actions still require a paired IRNIX RIVALRI companion and its Android permissions.
      </div>
    </section>
  );
};
