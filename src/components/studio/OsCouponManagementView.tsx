import React, { useEffect, useState } from 'react';

interface OsCoupon {
  id: string;
  createdAt: string;
  createdBy: string;
  expiresAt: string | null;
  revokedAt: string | null;
  redeemedAt: string | null;
  redeemedByUid: string | null;
  redeemedByEmail: string | null;
}

interface OsCouponRedemption {
  id: string;
  couponId: string;
  email: string;
  redeemedAt: string;
}

interface Props {
  getFirebaseIdToken: () => Promise<string | null>;
}

export const OsCouponManagementView: React.FC<Props> = ({ getFirebaseIdToken }) => {
  const [coupons, setCoupons] = useState<OsCoupon[]>([]);
  const [count, setCount] = useState('1');
  const [expiry, setExpiry] = useState('');
  const [newCodes, setNewCodes] = useState<Array<{ id: string; code: string; expiresAt: string | null }>>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [authorized, setAuthorized] = useState<boolean | null>(null);
  const [couponCode, setCouponCode] = useState('');
  const [redemption, setRedemption] = useState<OsCouponRedemption | null>(null);

  const request = async (url: string, init?: RequestInit) => {
    const token = await getFirebaseIdToken();
    if (!token) throw new Error('Sign in with your verified Firebase account first.');
    const response = await fetch(url, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        ...(init?.headers || {}),
      },
    });
    const data = await response.json() as { coupons?: OsCoupon[]; error?: string; note?: string; redemption?: OsCouponRedemption | null };
    if (!response.ok) {
      if (response.status === 403) setAuthorized(false);
      if (response.status === 503) {
        throw new Error('OS coupons are paused on the Free Render deployment because it has no durable database disk. No coupon or account entitlement can be safely saved yet.');
      }
      throw new Error(`HTTP ${response.status}: ${data.error || 'Request failed.'}`);
    }
    return data;
  };

  const refresh = async () => {
    setLoading(true);
    setError('');
    try {
      const data = await request('/api/admin/os/coupons');
      setAuthorized(true);
      setCoupons(data.coupons || []);
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('HTTP 403:')) {
        try {
          const account = await request('/api/os/coupons/me');
          setRedemption(account.redemption || null);
          setError('');
        } catch (accountErr) {
          setError(accountErr instanceof Error ? accountErr.message : String(accountErr));
        }
      } else {
        setError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refresh();
  }, []);

  const createCoupons = async () => {
    setLoading(true);
    setError('');
    setNewCodes([]);
    try {
      const expiresAt = expiry ? new Date(`${expiry}T23:59:59.999`).toISOString() : null;
      const data = await request('/api/admin/os/coupons', {
        method: 'POST',
        body: JSON.stringify({ count: Number(count), expiresAt }),
      }) as { coupons?: Array<{ id: string; code: string; expiresAt: string | null }> };
      setNewCodes(data.coupons || []);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const redeemCoupon = async () => {
    setLoading(true);
    setError('');
    try {
      const data = await request('/api/os/coupons/redeem', {
        method: 'POST',
        body: JSON.stringify({ code: couponCode.trim().toUpperCase() }),
      });
      setRedemption(data.redemption || null);
      setCouponCode('');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const revokeCoupon = async (id: string) => {
    setLoading(true);
    setError('');
    try {
      await request(`/api/admin/os/coupons/${encodeURIComponent(id)}/revoke`, { method: 'POST' });
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  if (authorized !== true) {
    return (
      <section className="mx-auto max-w-3xl space-y-6 rounded-xl border border-white/10 bg-[#0b0e12] p-8">
        <div>
          <p className="font-mono text-xs uppercase tracking-wider text-[#22ff88]">IRNIX OS · Entitlements</p>
          <h1 className="mt-3 text-2xl font-bold text-white">Redeem your access coupon</h1>
          <p className="mt-2 text-sm text-zinc-400">Sign in with a verified Firebase account. Each account can redeem one coupon, and each coupon can be used once.</p>
        </div>
        {redemption ? (
          <div className="rounded-xl border border-[#22ff88]/30 bg-[#22ff88]/5 p-5">
            <p className="text-sm font-semibold text-[#22ff88]">Coupon successfully redeemed</p>
            <p className="mt-2 text-sm text-zinc-300">Account: {redemption.email}</p>
            <p className="mt-1 text-xs text-zinc-500">Redeemed: {new Date(redemption.redeemedAt).toLocaleString()}</p>
            <p className="mt-3 text-xs text-zinc-400">Your account entitlement is recorded. The IRNIX OS installer is still in development and is not available for installation yet.</p>
          </div>
        ) : (
          <div className="space-y-3">
            <label className="block text-xs text-zinc-400">
              One-time coupon code
              <input value={couponCode} onChange={(e) => setCouponCode(e.target.value.toUpperCase())} maxLength={40} autoComplete="off" placeholder="IRNIX-XXXX-XXXX-XXXX-XXXX-XXXX" className="mt-2 w-full rounded-lg border border-white/15 bg-black/30 px-3 py-3 font-mono text-sm text-white" />
            </label>
            <button type="button" disabled={loading || !couponCode.trim()} onClick={() => void redeemCoupon()} className="rounded-lg bg-[#22ff88] px-5 py-2.5 text-sm font-semibold text-[#050607] disabled:opacity-50">
              {loading ? 'Checking coupon…' : 'Redeem coupon'}
            </button>
          </div>
        )}
        {error && <p role="alert" className="rounded-lg border border-rose-400/30 bg-rose-400/5 p-3 text-sm text-rose-200">{error}</p>}
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-6xl space-y-6">
      <div>
        <p className="font-mono text-xs uppercase tracking-wider text-[#22ff88]">IRNIX OS · Entitlements</p>
        <h1 className="mt-2 text-3xl font-bold text-white">Coupon Dashboard</h1>
        <p className="mt-2 text-sm text-zinc-400">Create one-time account-bound coupons, review redemption status, and revoke unused codes.</p>
      </div>

      <div className="rounded-xl border border-white/10 bg-[#0b0e12] p-6">
        <h2 className="text-lg font-semibold text-white">Generate coupons</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          <label className="text-xs text-zinc-400">
            Quantity (1–100)
            <input value={count} onChange={(e) => setCount(e.target.value)} type="number" min="1" max="100" className="mt-2 w-full rounded-lg border border-white/15 bg-black/30 px-3 py-2 text-sm text-white" />
          </label>
          <label className="text-xs text-zinc-400">
            Expiry date (optional)
            <input value={expiry} onChange={(e) => setExpiry(e.target.value)} type="date" className="mt-2 w-full rounded-lg border border-white/15 bg-black/30 px-3 py-2 text-sm text-white" />
          </label>
          <div className="flex items-end">
            <button type="button" disabled={loading} onClick={() => void createCoupons()} className="w-full rounded-lg bg-[#22ff88] px-4 py-2.5 text-sm font-semibold text-[#050607] disabled:opacity-50">
              Generate secure codes
            </button>
          </div>
        </div>
        {newCodes.length > 0 && (
          <div className="mt-5 rounded-lg border border-amber-400/30 bg-amber-400/5 p-4">
            <p className="text-sm font-semibold text-amber-200">Save these codes now — they are displayed only once.</p>
            <ul className="mt-3 space-y-2 font-mono text-sm text-white">
              {newCodes.map((item) => <li key={item.id} className="flex flex-wrap items-center justify-between gap-2"><span>{item.code}</span><button type="button" onClick={() => void navigator.clipboard.writeText(item.code)} className="text-xs text-[#22ff88] hover:underline">Copy</button></li>)}
            </ul>
          </div>
        )}
      </div>

      {error && <p role="alert" className="rounded-lg border border-rose-400/30 bg-rose-400/5 p-3 text-sm text-rose-200">{error}</p>}

      <div className="overflow-hidden rounded-xl border border-white/10 bg-[#0b0e12]">
        <div className="flex items-center justify-between border-b border-white/10 p-5">
          <h2 className="font-semibold text-white">Coupon records</h2>
          <button type="button" disabled={loading} onClick={() => void refresh()} className="text-xs text-[#22ff88] hover:underline">Refresh</button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-xs">
            <thead className="bg-black/20 text-zinc-500"><tr><th className="p-3">Coupon ID</th><th className="p-3">Created</th><th className="p-3">Expires</th><th className="p-3">Redeemed by</th><th className="p-3">Status</th><th className="p-3">Action</th></tr></thead>
            <tbody>
              {coupons.map((item) => {
                const status = item.revokedAt ? 'Revoked' : item.redeemedAt ? 'Redeemed' : item.expiresAt && Date.parse(item.expiresAt) <= Date.now() ? 'Expired' : 'Available';
                return <tr key={item.id} className="border-t border-white/5 text-zinc-300">
                  <td className="p-3 font-mono">{item.id.slice(0, 12)}…</td>
                  <td className="p-3">{new Date(item.createdAt).toLocaleDateString()}</td>
                  <td className="p-3">{item.expiresAt ? new Date(item.expiresAt).toLocaleDateString() : 'Never'}</td>
                  <td className="p-3">{item.redeemedByEmail || '—'}</td>
                  <td className="p-3">{status}</td>
                  <td className="p-3">{status === 'Available' ? <button type="button" disabled={loading} onClick={() => void revokeCoupon(item.id)} className="text-rose-300 hover:underline">Revoke</button> : '—'}</td>
                </tr>;
              })}
              {coupons.length === 0 && <tr><td colSpan={6} className="p-6 text-center text-zinc-500">{loading ? 'Loading coupon records…' : 'No coupons generated yet.'}</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
};
