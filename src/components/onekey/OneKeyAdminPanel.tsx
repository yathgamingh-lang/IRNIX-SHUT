import React, { useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from '../../core/firebaseClient';

interface CouponRecord {
  id: string;
  createdAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
  redeemedAt: string | null;
  redeemedByEmail?: string | null;
}

export const OneKeyAdminPanel: React.FC = () => {
  const [adminToken, setAdminToken] = useState('');
  const [isAdmin, setIsAdmin] = useState(false);
  const [storageUnavailable, setStorageUnavailable] = useState(false);
  const [coupons, setCoupons] = useState<CouponRecord[]>([]);
  const [count, setCount] = useState('5');
  const [expiry, setExpiry] = useState('');
  const [generatedCodes, setGeneratedCodes] = useState<string[]>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const headers = async (json = false): Promise<Record<string, string>> => {
    const user = auth.currentUser;
    const token = adminToken.trim() || (user ? await user.getIdToken() : '');
    return {
      ...(json ? { 'Content-Type': 'application/json' } : {}),
      Authorization: 'Bearer ' + token,
    };
  };

  const loadCoupons = async () => {
    try {
      const response = await fetch('/api/admin/os/coupons', {
        headers: await headers(),
        cache: 'no-store',
      });
      const data = await response.json().catch(() => ({})) as { coupons?: CouponRecord[]; error?: string };
      if (response.status === 503) {
        setStorageUnavailable(true);
        setIsAdmin(false);
        setMessage('Coupon administration is locked until durable production storage is connected.');
        return;
      }
      setStorageUnavailable(false);
      if (response.status === 403 || response.status === 401) {
        setIsAdmin(false);
        return;
      }
      if (!response.ok) {
        setMessage(data.error || 'Could not load promo codes.');
        return;
      }
      setIsAdmin(true);
      setCoupons(Array.isArray(data.coupons) ? data.coupons : []);
      setMessage('');
    } catch {
      setMessage('Could not contact the coupon administration service.');
    }
  };

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      if (!user || !user.emailVerified) {
        setIsAdmin(false);
        return;
      }
      void loadCoupons();
    });
    return unsubscribe;
  }, []);

  const createCodes = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setMessage('Creating one-time promo codes…');
    try {
      const response = await fetch('/api/admin/os/coupons', {
        method: 'POST',
        headers: await headers(true),
        body: JSON.stringify({
          count: Math.max(1, Math.min(100, Number(count) || 1)),
          expiresAt: expiry ? new Date(expiry).toISOString() : null,
        }),
        cache: 'no-store',
      });
      const data = await response.json().catch(() => ({})) as {
        coupons?: Array<{ code: string }>;
        error?: string;
      };
      if (!response.ok) {
        setMessage(data.error || 'Promo code generation failed.');
        return;
      }
      const codes = (data.coupons || []).map((coupon) => coupon.code);
      setGeneratedCodes(codes);
      setMessage('Codes generated. Copy and store them now; plaintext codes are only shown once.');
      await loadCoupons();
    } catch {
      setMessage('Could not create promo codes.');
    } finally {
      setBusy(false);
    }
  };

  const revokeCode = async (id: string) => {
    setBusy(true);
    try {
      const response = await fetch('/api/admin/os/coupons/' + encodeURIComponent(id) + '/revoke', {
        method: 'POST',
        headers: await headers(),
        cache: 'no-store',
      });
      const data = await response.json().catch(() => ({})) as { error?: string };
      setMessage(response.ok ? 'Unused promo code revoked.' : data.error || 'Could not revoke promo code.');
      await loadCoupons();
    } catch {
      setMessage('Could not contact the coupon administration service.');
    } finally {
      setBusy(false);
    }
  };

  if (!isAdmin && !storageUnavailable) {
    return (
      <section className="mx-auto mt-10 max-w-5xl rounded-2xl border border-white/10 bg-[#0b0e12] p-5">
        <p className="font-mono text-xs uppercase tracking-wider text-[#22ff88]">Administrator access</p>
        <h2 className="mt-2 font-display text-lg font-bold text-white">ONEKEY Promo Manager</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          <input type="password" value={adminToken} onChange={(event) => setAdminToken(event.target.value)} placeholder="Admin token (if configured)" className="min-w-[220px] flex-1 rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-xs text-white" />
          <button onClick={() => void loadCoupons()} disabled={busy || !adminToken.trim()} className="rounded-lg border border-white/15 px-4 py-2 text-xs text-white disabled:opacity-40">Verify admin access</button>
        </div>
        <p className="mt-3 text-xs text-zinc-500">Admin access is checked by the server. Only configured IRNIX administrators can generate or revoke promo codes.</p>
      </section>
    );
  }

  return (
    <section className="mx-auto mt-10 max-w-5xl rounded-2xl border border-white/10 bg-[#0b0e12] p-6">
      <div>
        <p className="font-mono text-xs uppercase tracking-wider text-[#22ff88]">Administrator controls</p>
        <h2 className="mt-2 font-display text-xl font-bold text-white">ONEKEY Promo Manager</h2>
      </div>
      {storageUnavailable ? (
        <p className="mt-4 rounded-lg border border-amber-300/20 bg-amber-300/5 p-3 text-xs text-amber-100">{message}</p>
      ) : (
        <>
          <form onSubmit={createCodes} className="mt-5 grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
            <label className="text-xs text-zinc-400">Number of codes
              <input value={count} onChange={(event) => setCount(event.target.value)} type="number" min="1" max="100" className="mt-2 w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm text-white" />
            </label>
            <label className="text-xs text-zinc-400">Expiry (optional)
              <input value={expiry} onChange={(event) => setExpiry(event.target.value)} type="datetime-local" className="mt-2 w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm text-white" />
            </label>
            <button type="submit" disabled={busy} className="self-end rounded-lg bg-[#22ff88] px-4 py-2.5 text-sm font-semibold text-black disabled:opacity-40">{busy ? 'Working…' : 'Generate codes'}</button>
          </form>

          {generatedCodes.length > 0 && (
            <div className="mt-4 rounded-xl border border-[#22ff88]/20 bg-[#22ff88]/5 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[#22ff88]">New codes — shown once</p>
                <button onClick={() => void navigator.clipboard.writeText(generatedCodes.join('\n'))} className="rounded-lg border border-white/15 px-3 py-1.5 text-xs text-white">Copy all</button>
              </div>
              <pre className="mt-3 whitespace-pre-wrap break-all font-mono text-xs text-white">{generatedCodes.join('\n')}</pre>
            </div>
          )}

          <div className="mt-5 space-y-2">
            {coupons.map((coupon) => (
              <div key={coupon.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-white/10 bg-black/20 p-3">
                <div>
                  <p className="font-mono text-xs text-white">{coupon.id}</p>
                  <p className="mt-1 text-[10px] text-zinc-500">
                    {coupon.redeemedAt ? 'Redeemed' : coupon.revokedAt ? 'Revoked' : 'Unused'}
                    {coupon.expiresAt ? ' · Expires ' + new Date(coupon.expiresAt).toLocaleString() : ''}
                    {coupon.redeemedByEmail ? ' · ' + coupon.redeemedByEmail : ''}
                  </p>
                </div>
                <button onClick={() => void revokeCode(coupon.id)} disabled={busy || Boolean(coupon.redeemedAt || coupon.revokedAt)} className="rounded-lg border border-rose-300/20 px-3 py-1.5 text-xs text-rose-200 disabled:opacity-30">Revoke</button>
              </div>
            ))}
          </div>
        </>
      )}
      {message && !storageUnavailable && <p role="status" className="mt-4 text-xs text-zinc-400">{message}</p>}
    </section>
  );
};
