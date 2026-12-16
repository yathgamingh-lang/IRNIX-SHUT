import React, { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { apiFetch } from '../../core/apiClient';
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

  const buildHeaders = useCallback(
    async (json = false): Promise<Record<string, string>> => {
      const user = auth.currentUser;
      const token = adminToken.trim() || (user ? await user.getIdToken() : '');
      return {
        ...(json ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      };
    },
    [adminToken]
  );

  const loadCoupons = useCallback(async () => {
    try {
      const response = await apiFetch('/api/admin/os/coupons', {
        headers: await buildHeaders(),
        cache: 'no-store',
      });
      const data = (await response.json().catch(() => ({}))) as {
        coupons?: CouponRecord[];
        error?: string;
      };
      if (response.status === 503) {
        setStorageUnavailable(true);
        setIsAdmin(false);
        setMessage('Coupon administration is locked until durable production storage is connected.');
        return;
      }
      setStorageUnavailable(false);
      if (response.status === 403 || response.status === 401) {
        setIsAdmin(false);
        if (adminToken.trim()) {
          setMessage(data.error || 'Admin token or account authorization was rejected.');
        }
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
  }, [adminToken, buildHeaders]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      if (!user || !user.emailVerified) {
        setIsAdmin(false);
        return;
      }
      void loadCoupons();
    });
    return unsubscribe;
  }, [loadCoupons]);

  const createCodes = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setMessage('Creating one-time promo codes…');
    try {
      const response = await apiFetch('/api/admin/os/coupons', {
        method: 'POST',
        headers: await buildHeaders(true),
        body: JSON.stringify({
          count: Math.max(1, Math.min(100, Number(count) || 1)),
          expiresAt: expiry ? new Date(expiry).toISOString() : null,
        }),
        cache: 'no-store',
      });
      const data = (await response.json().catch(() => ({}))) as {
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
      const response = await apiFetch(`/api/admin/os/coupons/${encodeURIComponent(id)}/revoke`, {
        method: 'POST',
        headers: await buildHeaders(),
        cache: 'no-store',
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      setMessage(response.ok ? 'Unused promo code disabled/revoked.' : data.error || 'Could not revoke promo code.');
      await loadCoupons();
    } catch {
      setMessage('Could not contact the coupon administration service.');
    } finally {
      setBusy(false);
    }
  };

  const enableCode = async (id: string) => {
    setBusy(true);
    try {
      const response = await apiFetch(`/api/admin/os/coupons/${encodeURIComponent(id)}/enable`, {
        method: 'POST',
        headers: await buildHeaders(),
        cache: 'no-store',
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      setMessage(response.ok ? 'Promo code re-enabled.' : data.error || 'Could not re-enable promo code.');
      await loadCoupons();
    } catch {
      setMessage('Could not contact the coupon administration service.');
    } finally {
      setBusy(false);
    }
  };

  if (!isAdmin && !storageUnavailable) {
    return (
      <section className="mx-auto mt-6 max-w-6xl rounded-xl border border-[#C6A052]/20 bg-[#101112] p-5">
        <p className="font-mono text-xs uppercase tracking-wider text-[#C6A052]">Administrator access</p>
        <h2 className="mt-2 font-display text-lg font-bold text-[#F4F0E7]">ONEKEY Promo Manager</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          <input
            type="password"
            value={adminToken}
            onChange={(event) => setAdminToken(event.target.value)}
            placeholder="Admin token (if configured)"
            className="min-w-[220px] flex-1 rounded-lg border border-[#C6A052]/20 bg-[#080909] px-3 py-2 text-xs text-[#F4F0E7] placeholder:text-[#A6A39B]/60 focus:border-[#C6A052] focus:outline-none"
          />
          <button
            type="button"
            onClick={() => void loadCoupons()}
            disabled={busy || !adminToken.trim()}
            className="rounded-lg border border-[#C6A052]/30 bg-[#171819] px-4 py-2 text-xs text-[#F4F0E7] hover:border-[#C6A052] hover:text-[#E4C783] disabled:opacity-40"
          >
            Verify admin access
          </button>
        </div>
        {message && <p className="mt-3 text-xs text-[#E8A3A3]">{message}</p>}
        <p className="mt-3 text-xs text-[#A6A39B]">
          Admin access is checked by the server. Only configured IRNIX administrators can generate, disable, or re-enable promo codes.
        </p>
      </section>
    );
  }

  return (
    <section className="mx-auto mt-6 max-w-6xl rounded-xl border border-[#C6A052]/20 bg-[#101112] p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-mono text-xs uppercase tracking-wider text-[#C6A052]">Administrator controls</p>
          <h2 className="mt-2 font-display text-xl font-bold text-[#F4F0E7]">ONEKEY Promo Manager</h2>
        </div>
        <button
          type="button"
          onClick={() => void loadCoupons()}
          disabled={busy}
          className="rounded-lg border border-[#C6A052]/25 bg-[#080909] px-3 py-1.5 text-xs text-[#F4F0E7] hover:border-[#C6A052] hover:text-[#E4C783]"
        >
          Refresh records
        </button>
      </div>
      {storageUnavailable ? (
        <p className="mt-4 rounded-lg border border-[#C6A052]/30 bg-[#C6A052]/10 p-3 text-xs text-[#E4C783]">
          {message}
        </p>
      ) : (
        <>
          <form onSubmit={createCodes} className="mt-5 grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
            <label className="text-xs text-[#A6A39B]">
              Number of codes
              <input
                value={count}
                onChange={(event) => setCount(event.target.value)}
                type="number"
                min="1"
                max="100"
                className="mt-2 w-full rounded-lg border border-[#C6A052]/20 bg-[#080909] px-3 py-2 text-sm text-[#F4F0E7] focus:border-[#C6A052] focus:outline-none"
              />
            </label>
            <label className="text-xs text-[#A6A39B]">
              Expiry (optional)
              <input
                value={expiry}
                onChange={(event) => setExpiry(event.target.value)}
                type="datetime-local"
                className="mt-2 w-full rounded-lg border border-[#C6A052]/20 bg-[#080909] px-3 py-2 text-sm text-[#F4F0E7] focus:border-[#C6A052] focus:outline-none"
              />
            </label>
            <button
              type="submit"
              disabled={busy}
              className="self-end rounded-lg bg-[#C6A052] px-4 py-2.5 text-sm font-semibold text-[#080909] hover:bg-[#E4C783] disabled:opacity-40"
            >
              {busy ? 'Working…' : 'Generate codes'}
            </button>
          </form>

          {generatedCodes.length > 0 && (
            <div className="mt-4 rounded-xl border border-[#C6A052]/30 bg-[#C6A052]/10 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[#E4C783]">New codes — shown once</p>
                <button
                  type="button"
                  onClick={() => void navigator.clipboard.writeText(generatedCodes.join('\n'))}
                  className="rounded-lg border border-[#C6A052]/30 bg-[#080909] px-3 py-1.5 text-xs text-[#F4F0E7] hover:border-[#C6A052]"
                >
                  Copy all
                </button>
              </div>
              <pre className="mt-3 whitespace-pre-wrap break-all font-mono text-xs text-[#F4F0E7]">
                {generatedCodes.join('\n')}
              </pre>
            </div>
          )}

          {message && <p className="mt-4 text-xs text-[#F4F0E7]">{message}</p>}

          <div className="mt-5 space-y-2">
            {coupons.map((coupon) => (
              <div
                key={coupon.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#C6A052]/15 bg-[#080909] p-3"
              >
                <div>
                  <p className="font-mono text-xs text-[#F4F0E7] tabular-nums">{coupon.id}</p>
                  <p className="mt-1 font-mono text-[10px] text-[#A6A39B] tabular-nums">
                    {coupon.redeemedAt ? 'Redeemed' : coupon.revokedAt ? 'Disabled / Revoked' : 'Active'}
                    {coupon.expiresAt ? ` · Expires ${new Date(coupon.expiresAt).toLocaleString()}` : ''}
                    {coupon.redeemedByEmail ? ` · ${coupon.redeemedByEmail}` : ''}
                  </p>
                </div>
                {!coupon.redeemedAt && !coupon.revokedAt && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void revokeCode(coupon.id)}
                    className="rounded-lg border border-[#C95B5B]/40 bg-[#C95B5B]/10 px-3 py-1.5 text-xs text-[#E8A3A3] hover:bg-[#C95B5B]/20 disabled:opacity-40"
                  >
                    Disable / Revoke
                  </button>
                )}
                {!coupon.redeemedAt && coupon.revokedAt && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void enableCode(coupon.id)}
                    className="rounded-lg border border-[#34D399]/40 bg-[#34D399]/10 px-3 py-1.5 text-xs text-[#34D399] hover:bg-[#34D399]/20 disabled:opacity-40"
                  >
                    Enable Code
                  </button>
                )}
              </div>
            ))}
            {coupons.length === 0 && (
              <p className="py-4 text-center text-xs text-[#A6A39B]">No promo codes created yet.</p>
            )}
          </div>
        </>
      )}
    </section>
  );
};
