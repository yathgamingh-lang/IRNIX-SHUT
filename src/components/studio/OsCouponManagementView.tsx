import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../../core/apiClient';

interface CouponRow {
  id: string;
  createdAt: string;
  createdBy: string;
  expiresAt: string | null;
  revokedAt: string | null;
  redeemedAt: string | null;
  redeemedByUid: string | null;
  redeemedByEmail: string | null;
}

interface Redemption {
  id: string;
  couponId: string;
  uid: string;
  email: string;
  redeemedAt: string;
}

interface OsCouponManagementViewProps {
  getFirebaseIdToken: () => Promise<string | null>;
}

export const OsCouponManagementView: React.FC<OsCouponManagementViewProps> = ({ getFirebaseIdToken }) => {
  const [authorized, setAuthorized] = useState<boolean | null>(null);
  const [coupons, setCoupons] = useState<CouponRow[]>([]);
  const [redemption, setRedemption] = useState<Redemption | null>(null);
  const [count, setCount] = useState('1');
  const [expiry, setExpiry] = useState('');
  const [newCodes, setNewCodes] = useState<Array<{ id: string; code: string; expiresAt: string | null }>>([]);
  const [couponCode, setCouponCode] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const request = useCallback(
    async (url: string, init?: RequestInit) => {
      const token = await getFirebaseIdToken();
      if (!token) throw new Error('Sign in with your IRNIX Firebase account first.');
      const response = await apiFetch(url, {
        ...init,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          ...(init?.headers || {}),
        },
        cache: 'no-store',
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        const err = new Error(data.error || `Request failed (${response.status}).`) as Error & { status?: number };
        err.status = response.status;
        throw err;
      }
      return data;
    },
    [getFirebaseIdToken]
  );

  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = (await request('/api/admin/os/coupons')) as { coupons?: CouponRow[] };
      setAuthorized(true);
      setCoupons(data.coupons || []);
    } catch (err) {
      const status = (err as { status?: number }).status;
      if (status === 403 || status === 401) {
        setAuthorized(false);
        try {
          const mine = (await request('/api/os/coupons/me')) as { redemption?: Redemption | null };
          setRedemption(mine.redemption || null);
        } catch (accountErr) {
          setError(accountErr instanceof Error ? accountErr.message : String(accountErr));
        }
      } else {
        setError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      setLoading(false);
    }
  }, [request]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const createCoupons = async () => {
    setLoading(true);
    setError('');
    setNewCodes([]);
    try {
      const expiresAt = expiry ? new Date(`${expiry}T23:59:59.999`).toISOString() : null;
      const data = (await request('/api/admin/os/coupons', {
        method: 'POST',
        body: JSON.stringify({ count: Number(count), expiresAt }),
      })) as { coupons?: Array<{ id: string; code: string; expiresAt: string | null }> };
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
      const data = (await request('/api/os/coupons/redeem', {
        method: 'POST',
        body: JSON.stringify({ code: couponCode.trim().toUpperCase() }),
      })) as { redemption?: Redemption | null };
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
      <section className="mx-auto max-w-3xl space-y-6 rounded-xl border border-[rgba(198,160,82,0.22)] bg-[#101112] p-8">
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.2em] text-[#C6A052]">IRNIX ONEKEY · Entitlements</p>
          <h1 className="font-editorial mt-3 text-3xl font-semibold text-[#F4F0E7]">Redeem your access coupon</h1>
          <p className="mt-2 text-sm text-[#A6A39B]">
            Sign in with your IRNIX Firebase account. Each account can redeem one coupon, and each coupon can be used once.
          </p>
        </div>
        {redemption ? (
          <div className="rounded-xl border border-[#34D399]/30 bg-[#34D399]/10 p-5">
            <p className="text-sm font-semibold text-[#34D399]">Coupon successfully redeemed</p>
            <p className="mt-2 text-sm text-[#F4F0E7]">Account: {redemption.email}</p>
            <p className="mt-1 text-xs text-[#A6A39B]">
              Redeemed: {new Date(redemption.redeemedAt).toLocaleString()}
            </p>
            <p className="mt-3 text-xs text-[#A6A39B]">
              Your account entitlement is recorded and ONEKEY phone features are unlocked in the ONEKEY portal.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            <label className="block text-xs text-[#A6A39B]">
              One-time coupon code
              <input
                value={couponCode}
                onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                maxLength={40}
                autoComplete="off"
                placeholder="IRNIX-XXXX-XXXX-XXXX-XXXX-XXXX"
                className="mt-2 w-full rounded-lg border border-[rgba(198,160,82,0.22)] bg-[#171819] px-3 py-3 font-mono text-sm text-[#F4F0E7]"
              />
            </label>
            <button
              type="button"
              disabled={loading || !couponCode.trim()}
              onClick={() => void redeemCoupon()}
              className="irnix-transition rounded-lg bg-[#C6A052] px-5 py-2.5 text-sm font-semibold text-[#080909] hover:bg-[#E4C783] disabled:opacity-50"
            >
              {loading ? 'Checking coupon…' : 'Redeem coupon'}
            </button>
          </div>
        )}
        {error && (
          <p role="alert" className="rounded-lg border border-[#C95B5B]/45 bg-[#C95B5B]/10 p-3 text-sm text-[#E8A3A3]">
            {error}
          </p>
        )}
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-6xl space-y-6">
      <div className="border-b border-[rgba(198,160,82,0.18)] pb-5">
        <p className="font-mono text-xs uppercase tracking-[0.2em] text-[#C6A052]">IRNIX ONEKEY · Entitlements</p>
        <h1 className="font-editorial mt-2 text-3xl font-semibold text-[#F4F0E7]">Coupon Dashboard</h1>
        <p className="mt-2 text-sm text-[#A6A39B]">
          Create one-time account-bound coupons, review redemption status, and revoke unused codes.
        </p>
      </div>
      <div className="rounded-xl border border-[rgba(198,160,82,0.20)] bg-[#101112] p-6">
        <h2 className="font-display text-lg font-semibold text-[#F4F0E7]">Generate coupons</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          <label className="text-xs text-[#A6A39B]">
            Quantity (1–100)
            <input
              value={count}
              onChange={(e) => setCount(e.target.value)}
              type="number"
              min="1"
              max="100"
              className="mt-2 w-full rounded-lg border border-[rgba(198,160,82,0.20)] bg-[#171819] px-3 py-2 text-sm text-[#F4F0E7]"
            />
          </label>
          <label className="text-xs text-[#A6A39B]">
            Expiry date (optional)
            <input
              value={expiry}
              onChange={(e) => setExpiry(e.target.value)}
              type="date"
              className="mt-2 w-full rounded-lg border border-[rgba(198,160,82,0.20)] bg-[#171819] px-3 py-2 text-sm text-[#F4F0E7]"
            />
          </label>
          <div className="flex items-end">
            <button
              type="button"
              disabled={loading}
              onClick={() => void createCoupons()}
              className="irnix-transition w-full rounded-lg bg-[#C6A052] px-4 py-2.5 text-sm font-semibold text-[#080909] hover:bg-[#E4C783] disabled:opacity-50"
            >
              Generate secure codes
            </button>
          </div>
        </div>
        {newCodes.length > 0 && (
          <div className="mt-5 rounded-lg border border-[#C6A052]/35 bg-[#C6A052]/8 p-4">
            <p className="text-sm font-semibold text-[#E4C783]">
              Save these codes now — they are displayed only once.
            </p>
            <ul className="mt-3 space-y-2 font-mono text-sm text-[#F4F0E7]">
              {newCodes.map((item) => (
                <li key={item.id} className="flex flex-wrap items-center justify-between gap-2">
                  <span>{item.code}</span>
                  <button
                    type="button"
                    onClick={() => void navigator.clipboard.writeText(item.code)}
                    className="text-xs text-[#C6A052] hover:text-[#E4C783] hover:underline"
                  >
                    Copy
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      {error && (
        <p role="alert" className="rounded-lg border border-[#C95B5B]/45 bg-[#C95B5B]/10 p-3 text-sm text-[#E8A3A3]">
          {error}
        </p>
      )}
      <div className="overflow-hidden rounded-xl border border-[rgba(198,160,82,0.20)] bg-[#101112]">
        <div className="flex items-center justify-between border-b border-[rgba(198,160,82,0.14)] p-5">
          <h2 className="font-display font-semibold text-[#F4F0E7]">Coupon records</h2>
          <button type="button" disabled={loading} onClick={() => void refresh()} className="text-xs text-[#C6A052] hover:text-[#E4C783] hover:underline">
            Refresh
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-xs">
            <thead className="bg-[#171819] text-[#A6A39B]">
              <tr>
                <th className="p-3">Coupon ID</th>
                <th className="p-3">Created</th>
                <th className="p-3">Expires</th>
                <th className="p-3">Redeemed by</th>
                <th className="p-3">Status</th>
                <th className="p-3">Action</th>
              </tr>
            </thead>
            <tbody>
              {coupons.map((item) => {
                const status = item.revokedAt
                  ? 'Revoked'
                  : item.redeemedAt
                    ? 'Redeemed'
                    : item.expiresAt && Date.parse(item.expiresAt) <= Date.now()
                      ? 'Expired'
                      : 'Available';
                return (
                  <tr key={item.id} className="border-t border-[rgba(198,160,82,0.10)] text-[#F4F0E7]/90">
                    <td className="p-3 font-mono">{item.id.slice(0, 12)}…</td>
                    <td className="p-3">{new Date(item.createdAt).toLocaleDateString()}</td>
                    <td className="p-3">{item.expiresAt ? new Date(item.expiresAt).toLocaleDateString() : 'Never'}</td>
                    <td className="p-3">{item.redeemedByEmail || '—'}</td>
                    <td className="p-3">{status}</td>
                    <td className="p-3">
                      {status === 'Available' ? (
                        <button
                          type="button"
                          disabled={loading}
                          onClick={() => void revokeCoupon(item.id)}
                          className="text-[#E8A3A3] hover:underline"
                        >
                          Revoke
                        </button>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                );
              })}
              {coupons.length === 0 && (
                <tr>
                  <td colSpan={6} className="p-6 text-center text-[#A6A39B]">
                    {loading ? 'Loading coupon records…' : 'No coupons generated yet.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
};
