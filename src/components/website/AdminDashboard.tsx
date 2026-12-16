import React, { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  CheckCircle2,
  KeyRound,
  LockKeyhole,
  Package,
  RefreshCw,
  Save,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { apiFetch } from '../../core/apiClient';
import type {
  AdminOverviewData,
  CatalogReleaseEntry,
  EcosystemProductId,
  ProductEntitlement,
  ProductPromoRecord,
  UserAccountSummary,
} from '../../core/types';
import { OneKeyAdminPanel } from '../onekey/OneKeyAdminPanel';
import { AdminLockGate } from './AdminLockGate';

interface AdminUserRow extends UserAccountSummary {
  entitlements: ProductEntitlement[];
}

interface AdminDashboardProps {
  firebaseUser: User;
  onReleasesUpdated?: () => Promise<void>;
}

type AdminTab = 'overview' | 'users' | 'promos' | 'releases';

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  firebaseUser,
  onReleasesUpdated,
}) => {
  const [tab, setTab] = useState<AdminTab>('overview');
  const [lockToken, setLockToken] = useState<string | null>(null);
  const [lockExpiresAt, setLockExpiresAt] = useState<string | null>(null);
  const [overview, setOverview] = useState<AdminOverviewData | null>(null);
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [promos, setPromos] = useState<ProductPromoRecord[]>([]);
  const [catalog, setCatalog] = useState<CatalogReleaseEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Promo generator form state
  const [promoScope, setPromoScope] = useState<'all' | EcosystemProductId>('all');
  const [promoCount, setPromoCount] = useState('3');
  const [promoMaxUses, setPromoMaxUses] = useState('1');
  const [promoLabel, setPromoLabel] = useState('');
  const [promoExpiry, setPromoExpiry] = useState('');
  const [createdCodes, setCreatedCodes] = useState<Array<{ code: string; productScope: string }>>([]);

  // Release editor drafts keyed by productId
  const [releaseDrafts, setReleaseDrafts] = useState<Record<string, CatalogReleaseEntry>>({});
  const [savingProduct, setSavingProduct] = useState<string | null>(null);

  useEffect(() => {
    setLockToken(null);
    setLockExpiresAt(null);
  }, [firebaseUser.uid]);

  const authHeaders = useCallback(async (json = false) => {
    const token = await firebaseUser.getIdToken();
    return {
      ...(json ? { 'Content-Type': 'application/json' } : {}),
      Authorization: `Bearer ${token}`,
      ...(lockToken ? { 'x-irnix-admin-lock-token': lockToken } : {}),
    };
  }, [firebaseUser, lockToken]);

  const handleLockAdmin = useCallback(async () => {
    const activeLock = lockToken;
    setLockToken(null);
    setLockExpiresAt(null);
    setOverview(null);
    setUsers([]);
    setPromos([]);
    setCreatedCodes([]);
    if (activeLock) {
      try {
        const idToken = await firebaseUser.getIdToken();
        await apiFetch('/api/admin/ecosystem/lock/lock', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${idToken}`,
            'x-irnix-admin-lock-token': activeLock,
          },
          cache: 'no-store',
        });
      } catch {
        // Already cleared in memory
      }
    }
  }, [firebaseUser, lockToken]);

  const loadAll = useCallback(async () => {
    if (!lockToken) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const headers = await authHeaders(false);
      const [ovRes, uRes, pRes] = await Promise.all([
        apiFetch('/api/admin/ecosystem/overview', { headers, cache: 'no-store' }),
        apiFetch('/api/admin/ecosystem/users', { headers, cache: 'no-store' }),
        apiFetch('/api/admin/ecosystem/promos', { headers, cache: 'no-store' }),
      ]);
      if (ovRes.status === 423 || uRes.status === 423 || pRes.status === 423) {
        setLockToken(null);
        setLockExpiresAt(null);
        return;
      }
      if (!ovRes.ok) {
        const err = (await ovRes.json().catch(() => ({}))) as { error?: string };
        setErrorMsg(err.error || 'Administrator authorization rejected.');
        return;
      }
      const ovJson = (await ovRes.json()) as { overview: AdminOverviewData; catalog: CatalogReleaseEntry[] };
      const uJson = uRes.ok ? ((await uRes.json()) as { users: AdminUserRow[] }) : { users: [] };
      const pJson = pRes.ok ? ((await pRes.json()) as { promos: ProductPromoRecord[] }) : { promos: [] };

      setOverview(ovJson.overview);
      setCatalog(ovJson.catalog);
      const draftMap: Record<string, CatalogReleaseEntry> = {};
      for (const c of ovJson.catalog) {
        draftMap[c.productId] = { ...c };
      }
      setReleaseDrafts(draftMap);
      setUsers(uJson.users || []);
      setPromos(pJson.promos || []);
    } catch {
      setErrorMsg('Failed to contact ecosystem administration API.');
    } finally {
      setLoading(false);
    }
  }, [authHeaders, lockToken]);

  useEffect(() => {
    if (!lockToken) return;
    void loadAll();
  }, [loadAll, lockToken]);

  const handleToggleEntitlement = async (
    userRow: AdminUserRow,
    productId: EcosystemProductId,
    nextStatus: 'active' | 'revoked'
  ) => {
    setStatusMsg(null);
    const resp = await apiFetch(`/api/admin/ecosystem/users/${encodeURIComponent(userRow.uid)}/entitlement`, {
      method: 'PATCH',
      headers: await authHeaders(true),
      body: JSON.stringify({ email: userRow.email, productId, status: nextStatus }),
    });
    if (resp.ok) {
      setStatusMsg(`Updated ${userRow.email} (${productId}) -> ${nextStatus}.`);
      await loadAll();
    } else {
      const err = (await resp.json().catch(() => ({}))) as { error?: string };
      setErrorMsg(err.error || 'Unable to update entitlement.');
    }
  };

  const handleCreatePromos = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg(null);
    setErrorMsg(null);
    const resp = await apiFetch('/api/admin/ecosystem/promos', {
      method: 'POST',
      headers: await authHeaders(true),
      body: JSON.stringify({
        productScope: promoScope,
        count: Number(promoCount || 1),
        maxRedemptions: Number(promoMaxUses || 1),
        label: promoLabel,
        expiresAt: promoExpiry ? new Date(promoExpiry).toISOString() : null,
      }),
    });
    const data = (await resp.json().catch(() => ({}))) as {
      promos?: Array<{ code: string; productScope: string }>;
      error?: string;
    };
    if (!resp.ok || !data.promos) {
      setErrorMsg(data.error || 'Failed to generate promo codes.');
      return;
    }
    setCreatedCodes(data.promos);
    setStatusMsg(`Generated ${data.promos.length} promo code(s). Save them now — shown once.`);
    await loadAll();
  };

  const handleRevokePromo = async (promoId: string) => {
    const resp = await apiFetch(`/api/admin/ecosystem/promos/${encodeURIComponent(promoId)}/revoke`, {
      method: 'POST',
      headers: await authHeaders(false),
    });
    if (resp.ok) {
      setStatusMsg('Promo code revoked.');
      await loadAll();
    }
  };

  const handleSaveRelease = async (productId: EcosystemProductId) => {
    const draft = releaseDrafts[productId];
    if (!draft) return;
    setSavingProduct(productId);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const resp = await apiFetch(`/api/admin/ecosystem/releases/${encodeURIComponent(productId)}`, {
        method: 'PUT',
        headers: await authHeaders(true),
        body: JSON.stringify({
          version: draft.version,
          buildNumber: draft.buildNumber,
          releaseDate: draft.releaseDate,
          platform: draft.platform,
          fileSize: draft.fileSize,
          changelog: draft.changelog,
          sha256: draft.sha256,
          downloadUrl: draft.downloadUrl,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as { error?: string };
      if (!resp.ok) {
        setErrorMsg(data.error || `Failed to save ${productId} release.`);
        return;
      }
      setStatusMsg(`Saved ${draft.productName} v${draft.version} release metadata.`);
      await loadAll();
      await onReleasesUpdated?.();
    } finally {
      setSavingProduct(null);
    }
  };

  const filteredUsers = users.filter((u) => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return true;
    return u.email.toLowerCase().includes(q) || u.displayName.toLowerCase().includes(q) || u.uid.toLowerCase().includes(q);
  });

  if (!lockToken) {
    return (
      <AdminLockGate
        firebaseUser={firebaseUser}
        title="Administrator Dashboard Locked"
        subtitle="Enter the IRNIX Admin lock username and password to unlock user entitlements, promo codes, and release management."
        onUnlocked={(token, expiresAt) => {
          setLockToken(token);
          setLockExpiresAt(expiresAt);
        }}
      />
    );
  }

  return (
    <section className="mx-auto max-w-7xl px-6 py-10">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[rgba(198,160,82,0.20)] pb-6">
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.2em] text-[#C6A052]">
            IRNIX SHUT · Restricted Operations Console
          </p>
          <h1 className="font-editorial mt-2 text-3xl font-semibold text-[#F4F0E7] sm:text-4xl">
            Administrator Dashboard
          </h1>
          <p className="mt-1 text-xs text-[#A6A39B]">
            Verified admin session: {firebaseUser.email} · Database:{' '}
            <span className="font-mono text-[#E4C783]">
              {overview?.storageBackend === 'neon_postgres' ? 'Neon PostgreSQL' : 'SQLite'}
            </span>
            {lockExpiresAt ? ' · Lock session active' : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void loadAll()}
            disabled={loading}
            className="irnix-transition inline-flex items-center gap-1.5 rounded-lg border border-[rgba(198,160,82,0.24)] bg-[#101112] px-3.5 py-2 text-xs font-medium text-[#F4F0E7] hover:border-[#C6A052]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin text-[#C6A052]' : 'text-[#C6A052]'}`} />
            <span>Refresh Admin Data</span>
          </button>
          <button
            type="button"
            onClick={() => void handleLockAdmin()}
            className="irnix-transition inline-flex items-center gap-1.5 rounded-lg border border-[#C95B5B]/45 bg-[#C95B5B]/10 px-3.5 py-2 text-xs font-medium text-[#E8A3A3] hover:bg-[#C95B5B]/20"
          >
            <LockKeyhole className="h-3.5 w-3.5" />
            <span>Lock Admin Section</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="mt-5 rounded-xl border border-[#C95B5B]/45 bg-[#C95B5B]/10 px-4 py-3 text-xs text-[#E8A3A3]">
          {errorMsg}
        </div>
      )}
      {statusMsg && (
        <div className="mt-5 flex items-center gap-2 rounded-xl border border-[#34D399]/35 bg-[#34D399]/10 px-4 py-3 text-xs text-[#34D399]">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      {/* Sub-navigation Tabs */}
      <div className="mt-6 flex flex-wrap gap-2 border-b border-[rgba(198,160,82,0.16)] pb-4 text-xs">
        {(
          [
            { id: 'overview', label: 'Overview', icon: ShieldCheck },
            { id: 'users', label: `Users (${users.length})`, icon: Users },
            { id: 'promos', label: 'Promo Codes', icon: KeyRound },
            { id: 'releases', label: 'Product Releases', icon: Package },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`irnix-transition inline-flex items-center gap-2 rounded-lg border px-4 py-2 font-medium ${
                tab === item.id
                  ? 'border-[#C6A052] bg-[#C6A052]/15 text-[#E4C783]'
                  : 'border-[rgba(198,160,82,0.16)] bg-[#101112] text-[#A6A39B] hover:text-[#F4F0E7]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab 1: Overview */}
      {tab === 'overview' && overview && (
        <div className="mt-6 space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { label: 'Registered Accounts', value: overview.totalUsers },
              { label: 'Active Entitlements', value: overview.activeEntitlements },
              { label: 'Recorded Downloads', value: overview.totalDownloads },
              { label: 'Paired Devices / Online', value: `${overview.connectedDevicesTotal} / ${overview.onlineDevicesTotal}` },
            ].map((kpi) => (
              <div key={kpi.label} className="rounded-xl border border-[rgba(198,160,82,0.20)] bg-[#101112] p-5">
                <div className="text-xs text-[#A6A39B]">{kpi.label}</div>
                <div className="mt-2 font-mono text-2xl font-bold text-[#F4F0E7] tabular-nums">{kpi.value}</div>
              </div>
            ))}
          </div>

          <div className="rounded-xl border border-[rgba(198,160,82,0.20)] bg-[#101112] p-6">
            <h2 className="font-display text-lg font-semibold text-[#F4F0E7]">Published Release Matrix</h2>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[rgba(198,160,82,0.16)] text-[#A6A39B]">
                    <th className="py-2 pr-4 font-medium">Product</th>
                    <th className="py-2 pr-4 font-medium">Version</th>
                    <th className="py-2 pr-4 font-medium">Status</th>
                    <th className="py-2 font-medium">Configured URL</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[rgba(198,160,82,0.10)]">
                  {catalog.map((c) => (
                    <tr key={c.productId} className="text-[#F4F0E7]/90">
                      <td className="py-2.5 pr-4 font-semibold text-[#F4F0E7]">{c.productName}</td>
                      <td className="py-2.5 pr-4 font-mono tabular-nums">v{c.version}</td>
                      <td className="py-2.5 pr-4 font-mono text-[#E4C783]">{c.downloadStatus}</td>
                      <td className="py-2.5 font-mono text-[11px] break-all text-[#A6A39B]">
                        {c.downloadUrl || 'Not configured'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: User Management */}
      {tab === 'users' && (
        <div className="mt-6 rounded-xl border border-[rgba(198,160,82,0.20)] bg-[#101112] p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-lg font-semibold text-[#F4F0E7]">User Accounts &amp; Product Access</h2>
            <input
              type="search"
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              placeholder="Search email or UID..."
              className="w-full max-w-xs rounded-lg border border-[rgba(198,160,82,0.22)] bg-[#171819] px-3 py-2 text-xs text-[#F4F0E7] placeholder:text-[#A6A39B]/45 focus:border-[#C6A052] focus:outline-none"
            />
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[rgba(198,160,82,0.16)] text-[#A6A39B]">
                  <th className="py-2.5 pr-4 font-medium">Account</th>
                  <th className="py-2.5 pr-4 font-medium">Role</th>
                  <th className="py-2.5 pr-4 font-medium">Product Entitlement Controls</th>
                  <th className="py-2.5 text-right font-medium">Last Login</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[rgba(198,160,82,0.10)]">
                {filteredUsers.map((u) => {
                  const entMap = new Map(u.entitlements.map((e) => [e.productId, e.status]));
                  return (
                    <tr key={u.uid} className="text-[#F4F0E7]/90">
                      <td className="py-3 pr-4">
                        <div className="font-medium text-[#F4F0E7]">{u.email}</div>
                        <div className="font-mono text-[11px] text-[#A6A39B]">
                          {u.displayName} · {u.uid.slice(0, 12)}
                        </div>
                      </td>
                      <td className="py-3 pr-4 font-mono uppercase text-[#C6A052]">{u.role}</td>
                      <td className="py-3 pr-4">
                        <div className="flex flex-wrap gap-2">
                          {(['capital', 'rivalri', 'onekey'] as EcosystemProductId[]).map((pid) => {
                            const st = entMap.get(pid);
                            const isRevoked = st === 'revoked';
                            const isActive = st === 'active';
                            return (
                              <button
                                key={pid}
                                type="button"
                                onClick={() =>
                                  void handleToggleEntitlement(u, pid, isActive ? 'revoked' : 'active')
                                }
                                className={`rounded border px-2 py-1 font-mono text-[11px] ${
                                  isActive
                                    ? 'border-[#34D399]/40 bg-[#34D399]/10 text-[#34D399]'
                                    : isRevoked
                                      ? 'border-[#C95B5B]/45 bg-[#C95B5B]/10 text-[#E8A3A3]'
                                      : 'border-[rgba(198,160,82,0.18)] bg-[#080909] text-[#A6A39B]'
                                }`}
                              >
                                {pid.toUpperCase()}: {isActive ? 'ACTIVE' : isRevoked ? 'REVOKED' : 'DEFAULT'}
                              </button>
                            );
                          })}
                        </div>
                      </td>
                      <td className="py-3 text-right font-mono text-[#A6A39B] tabular-nums">
                        {new Date(u.lastLoginAt).toLocaleString()}
                      </td>
                    </tr>
                  );
                })}
                {filteredUsers.length === 0 && (
                  <tr>
                    <td colSpan={4} className="py-6 text-center text-[#A6A39B]">
                      No matching accounts found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 3: Promo Code Manager */}
      {tab === 'promos' && (
        <div className="mt-6 space-y-6">
          <div className="rounded-xl border border-[rgba(198,160,82,0.20)] bg-[#101112] p-6">
            <h2 className="font-display text-lg font-semibold text-[#F4F0E7]">Multi-Product Promo Generator</h2>
            <p className="mt-1 text-xs text-[#A6A39B]">
              Generate scoped promo codes for CAPITAL, RIVALRI, ONEKEY, or All Products with configurable max redemptions and expiry.
            </p>

            <form onSubmit={handleCreatePromos} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <label className="text-xs text-[#A6A39B]">
                Product Scope
                <select
                  value={promoScope}
                  onChange={(e) => setPromoScope(e.target.value as 'all' | EcosystemProductId)}
                  className="mt-1.5 w-full rounded-lg border border-[rgba(198,160,82,0.20)] bg-[#171819] px-3 py-2 text-xs text-[#F4F0E7] focus:border-[#C6A052] focus:outline-none"
                >
                  <option value="all">All Ecosystem Products</option>
                  <option value="capital">IRNIX CAPITAL</option>
                  <option value="rivalri">IRNIX RIVALRI</option>
                  <option value="onekey">IRNIX ONEKEY</option>
                </select>
              </label>
              <label className="text-xs text-[#A6A39B]">
                Codes to Create
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={promoCount}
                  onChange={(e) => setPromoCount(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-[rgba(198,160,82,0.20)] bg-[#171819] px-3 py-2 text-xs text-[#F4F0E7]"
                />
              </label>
              <label className="text-xs text-[#A6A39B]">
                Max Uses per Code
                <input
                  type="number"
                  min={1}
                  max={10000}
                  value={promoMaxUses}
                  onChange={(e) => setPromoMaxUses(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-[rgba(198,160,82,0.20)] bg-[#171819] px-3 py-2 text-xs text-[#F4F0E7]"
                />
              </label>
              <label className="text-xs text-[#A6A39B]">
                Expiry (Optional)
                <input
                  type="datetime-local"
                  value={promoExpiry}
                  onChange={(e) => setPromoExpiry(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-[rgba(198,160,82,0.20)] bg-[#171819] px-3 py-2 text-xs text-[#F4F0E7]"
                />
              </label>
              <label className="text-xs text-[#A6A39B]">
                Label
                <input
                  type="text"
                  value={promoLabel}
                  onChange={(e) => setPromoLabel(e.target.value)}
                  placeholder="Launch Campaign"
                  className="mt-1.5 w-full rounded-lg border border-[rgba(198,160,82,0.20)] bg-[#171819] px-3 py-2 text-xs text-[#F4F0E7]"
                />
              </label>
              <div className="sm:col-span-2 lg:col-span-5">
                <button
                  type="submit"
                  className="irnix-transition rounded-lg bg-[#C6A052] px-5 py-2.5 text-xs font-semibold text-[#080909] hover:bg-[#E4C783]"
                >
                  Generate Product Promo Codes
                </button>
              </div>
            </form>

            {createdCodes.length > 0 && (
              <div className="mt-4 rounded-xl border border-[#C6A052]/35 bg-[#C6A052]/8 p-4">
                <div className="flex items-center justify-between text-xs font-semibold text-[#E4C783]">
                  <span>New Codes — Displayed Once</span>
                  <button
                    type="button"
                    onClick={() =>
                      void navigator.clipboard.writeText(createdCodes.map((c) => `${c.code} (${c.productScope})`).join('\n'))
                    }
                    className="rounded border border-[rgba(198,160,82,0.28)] px-2.5 py-1 text-[#F4F0E7]"
                  >
                    Copy All
                  </button>
                </div>
                <pre className="mt-2 whitespace-pre-wrap font-mono text-xs text-[#F4F0E7]">
                  {createdCodes.map((c) => `${c.code}  [${c.productScope}]`).join('\n')}
                </pre>
              </div>
            )}

            <div className="mt-5 space-y-2">
              {promos.map((p) => (
                <div
                  key={p.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[rgba(198,160,82,0.16)] bg-[#080909] p-3 text-xs"
                >
                  <div>
                    <div className="font-mono text-[#F4F0E7]">
                      {p.id} · <span className="text-[#C6A052] uppercase">{p.productScope}</span>
                      {p.label ? ` · ${p.label}` : ''}
                    </div>
                    <div className="mt-1 font-mono text-[11px] text-[#A6A39B] tabular-nums">
                      Uses: {p.redemptionCount}/{p.maxRedemptions}
                      {p.expiresAt ? ` · Expires ${new Date(p.expiresAt).toLocaleString()}` : ''}
                      {p.revokedAt ? ' · REVOKED' : ''}
                    </div>
                  </div>
                  {!p.revokedAt && (
                    <button
                      type="button"
                      onClick={() => void handleRevokePromo(p.id)}
                      className="rounded-lg border border-[#C95B5B]/45 px-3 py-1.5 text-xs text-[#E8A3A3] hover:bg-[#C95B5B]/15"
                    >
                      Revoke
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          <OneKeyAdminPanel />
        </div>
      )}

      {/* Tab 4: Product Releases & Download URL Editor */}
      {tab === 'releases' && (
        <div className="mt-6 space-y-6">
          {(['capital', 'rivalri', 'onekey'] as EcosystemProductId[]).map((pid) => {
            const draft = releaseDrafts[pid];
            if (!draft) return null;
            return (
              <div key={pid} className="rounded-xl border border-[rgba(198,160,82,0.20)] bg-[#101112] p-6">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[rgba(198,160,82,0.14)] pb-4">
                  <div>
                    <h2 className="font-display text-lg font-semibold text-[#F4F0E7]">{draft.productName}</h2>
                    <p className="text-xs text-[#A6A39B]">
                      Current status: <span className="font-mono text-[#E4C783]">{draft.downloadStatus}</span>
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={savingProduct === pid}
                    onClick={() => void handleSaveRelease(pid)}
                    className="irnix-transition inline-flex items-center gap-1.5 rounded-lg bg-[#C6A052] px-4 py-2 text-xs font-semibold text-[#080909] hover:bg-[#E4C783] disabled:opacity-50"
                  >
                    <Save className="h-3.5 w-3.5" />
                    <span>{savingProduct === pid ? 'Saving…' : 'Save Release'}</span>
                  </button>
                </div>

                <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <label className="text-xs text-[#A6A39B]">
                    Version
                    <input
                      type="text"
                      value={draft.version}
                      onChange={(e) =>
                        setReleaseDrafts((prev) => ({ ...prev, [pid]: { ...draft, version: e.target.value } }))
                      }
                      className="mt-1.5 w-full rounded-lg border border-[rgba(198,160,82,0.20)] bg-[#171819] px-3 py-2 font-mono text-xs text-[#F4F0E7]"
                    />
                  </label>
                  <label className="text-xs text-[#A6A39B]">
                    Build Number
                    <input
                      type="text"
                      value={draft.buildNumber}
                      onChange={(e) =>
                        setReleaseDrafts((prev) => ({ ...prev, [pid]: { ...draft, buildNumber: e.target.value } }))
                      }
                      className="mt-1.5 w-full rounded-lg border border-[rgba(198,160,82,0.20)] bg-[#171819] px-3 py-2 font-mono text-xs text-[#F4F0E7]"
                    />
                  </label>
                  <label className="text-xs text-[#A6A39B]">
                    Release Date
                    <input
                      type="text"
                      value={draft.releaseDate}
                      onChange={(e) =>
                        setReleaseDrafts((prev) => ({ ...prev, [pid]: { ...draft, releaseDate: e.target.value } }))
                      }
                      className="mt-1.5 w-full rounded-lg border border-[rgba(198,160,82,0.20)] bg-[#171819] px-3 py-2 font-mono text-xs text-[#F4F0E7]"
                    />
                  </label>
                  <label className="text-xs text-[#A6A39B]">
                    File Size Label
                    <input
                      type="text"
                      value={draft.fileSize}
                      onChange={(e) =>
                        setReleaseDrafts((prev) => ({ ...prev, [pid]: { ...draft, fileSize: e.target.value } }))
                      }
                      className="mt-1.5 w-full rounded-lg border border-[rgba(198,160,82,0.20)] bg-[#171819] px-3 py-2 font-mono text-xs text-[#F4F0E7]"
                    />
                  </label>
                  <label className="text-xs text-[#A6A39B] sm:col-span-2">
                    Verified HTTPS Download URL (leave blank to require config)
                    <input
                      type="url"
                      value={draft.downloadUrl}
                      onChange={(e) =>
                        setReleaseDrafts((prev) => ({ ...prev, [pid]: { ...draft, downloadUrl: e.target.value } }))
                      }
                      placeholder="https://github.com/yathgamingh-lang/IRNIX-SHUT/releases/download/..."
                      className="mt-1.5 w-full rounded-lg border border-[rgba(198,160,82,0.20)] bg-[#171819] px-3 py-2 font-mono text-xs text-[#F4F0E7]"
                    />
                  </label>
                  <label className="text-xs text-[#A6A39B] sm:col-span-2">
                    SHA-256 Digest (64 hex chars, optional)
                    <input
                      type="text"
                      value={draft.sha256}
                      onChange={(e) =>
                        setReleaseDrafts((prev) => ({ ...prev, [pid]: { ...draft, sha256: e.target.value } }))
                      }
                      placeholder="64-character lowercase SHA-256 hex digest"
                      className="mt-1.5 w-full rounded-lg border border-[rgba(198,160,82,0.20)] bg-[#171819] px-3 py-2 font-mono text-xs text-[#F4F0E7]"
                    />
                  </label>
                  <label className="text-xs text-[#A6A39B] sm:col-span-2 lg:col-span-4">
                    Changelog / Release Notes
                    <textarea
                      rows={2}
                      value={draft.changelog}
                      onChange={(e) =>
                        setReleaseDrafts((prev) => ({ ...prev, [pid]: { ...draft, changelog: e.target.value } }))
                      }
                      className="mt-1.5 w-full rounded-lg border border-[rgba(198,160,82,0.20)] bg-[#171819] px-3 py-2 text-xs text-[#F4F0E7]"
                    />
                  </label>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
