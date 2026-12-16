import React, { useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertCircle,
  CheckCircle2,
  Cpu,
  Download,
  KeyRound,
  Laptop,
  Lock,
  LogOut,
  MailCheck,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Usb,
} from 'lucide-react';
import { apiFetch } from '../../core/apiClient';
import { resendVerificationEmail, sendPasswordReset } from '../../core/firebaseClient';
import type {
  ConnectorDevice,
  DownloadHistoryItem,
  EcosystemProductId,
  ProductEntitlement,
  UserAccountSummary,
} from '../../core/types';
import type { WebsitePage } from '../WebsitePortal';

interface UserDashboardProps {
  firebaseUser: User;
  account: UserAccountSummary | null;
  entitlements: ProductEntitlement[];
  downloads: DownloadHistoryItem[];
  devices: ConnectorDevice[];
  loading: boolean;
  onRefresh: () => Promise<void>;
  onNavigate: (page: WebsitePage) => void;
  onLaunchStudio: (tab?: string) => void;
  onLogout: () => Promise<void>;
}

const PRODUCT_META: Record<
  EcosystemProductId,
  { name: string; subtitle: string; icon: React.ComponentType<{ className?: string }> }
> = {
  capital: {
    name: 'IRNIX CAPITAL',
    subtitle: 'Windows 10/11 Desktop Studio & Terminal',
    icon: Laptop,
  },
  rivalri: {
    name: 'IRNIX RIVALRI',
    subtitle: 'Android Companion APK & Live Relay',
    icon: Smartphone,
  },
  onekey: {
    name: 'IRNIX ONEKEY',
    subtitle: 'Android USB-C Helper & 18 Phone Controls',
    icon: Usb,
  },
};

export const UserDashboard: React.FC<UserDashboardProps> = ({
  firebaseUser,
  account,
  entitlements,
  downloads,
  devices,
  loading,
  onRefresh,
  onNavigate,
  onLaunchStudio,
  onLogout,
}) => {
  const [promoCode, setPromoCode] = useState('');
  const [promoScope, setPromoScope] = useState<'auto' | EcosystemProductId>('auto');
  const [promoBusy, setPromoBusy] = useState(false);
  const [promoMsg, setPromoMsg] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [securityMsg, setSecurityMsg] = useState<string | null>(null);
  const [securityBusy, setSecurityBusy] = useState(false);

  const handleRedeemPromo = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = promoCode.trim().toUpperCase();
    if (!clean) {
      setPromoMsg({ tone: 'err', text: 'Enter a promo code to activate.' });
      return;
    }
    setPromoBusy(true);
    setPromoMsg(null);
    try {
      const token = await firebaseUser.getIdToken();
      const resp = await apiFetch('/api/entitlements/redeem', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          code: clean,
          ...(promoScope !== 'auto' ? { targetProduct: promoScope } : {}),
        }),
        cache: 'no-store',
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        granted?: ProductEntitlement[];
      };
      if (!resp.ok || !data.ok) {
        setPromoMsg({ tone: 'err', text: data.error || 'Promo code could not be redeemed.' });
        return;
      }
      const names = (data.granted || []).map((g) => g.productId.toUpperCase()).join(', ') || 'account';
      setPromoCode('');
      setPromoMsg({ tone: 'ok', text: `Promo activated for ${names}. Entitlements updated.` });
      await onRefresh();
    } catch {
      setPromoMsg({ tone: 'err', text: 'Unable to reach activation service.' });
    } finally {
      setPromoBusy(false);
    }
  };

  const handleResendVerification = async () => {
    setSecurityBusy(true);
    setSecurityMsg(null);
    try {
      await resendVerificationEmail();
      setSecurityMsg(`Verification link sent to ${firebaseUser.email || 'your email'}.`);
    } catch (err) {
      setSecurityMsg(err instanceof Error ? err.message : 'Could not send verification email.');
    } finally {
      setSecurityBusy(false);
    }
  };

  const handlePasswordReset = async () => {
    if (!firebaseUser.email) return;
    setSecurityBusy(true);
    setSecurityMsg(null);
    try {
      await sendPasswordReset(firebaseUser.email);
      setSecurityMsg(`Password reset email sent to ${firebaseUser.email}.`);
    } catch (err) {
      setSecurityMsg(err instanceof Error ? err.message : 'Unable to send password reset email.');
    } finally {
      setSecurityBusy(false);
    }
  };

  const entitlementMap = new Map<EcosystemProductId, ProductEntitlement>();
  for (const ent of entitlements) {
    entitlementMap.set(ent.productId, ent);
  }

  return (
    <section className="mx-auto max-w-7xl px-6 py-10">
      {/* Account Summary Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[rgba(198,160,82,0.20)] pb-6">
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.2em] text-[#C6A052]">
            IRNIX SHUT · Unified Account Workspace
          </p>
          <h1 className="font-editorial mt-2 text-3xl font-semibold tracking-tight text-[#F4F0E7] sm:text-4xl">
            Welcome, {account?.displayName || firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Executive'}
          </h1>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-xs text-[#A6A39B] tabular-nums">
            <span>{firebaseUser.email || firebaseUser.uid}</span>
            <span aria-hidden="true" className="text-[#8F7545]">·</span>
            <span>UID {firebaseUser.uid.slice(0, 10)}</span>
            <span aria-hidden="true" className="text-[#8F7545]">·</span>
            <span className={firebaseUser.emailVerified ? 'text-[#34D399]' : 'text-[#E4C783]'}>
              {firebaseUser.emailVerified ? 'Email Verified' : 'Verification Pending'}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void onRefresh()}
            disabled={loading}
            className="irnix-transition inline-flex items-center gap-1.5 rounded-lg border border-[rgba(198,160,82,0.22)] bg-[#101112] px-3.5 py-2 text-xs font-medium text-[#F4F0E7] hover:border-[#C6A052] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin text-[#C6A052]' : 'text-[#C6A052]'}`} />
            <span>Sync Status</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('download')}
            className="irnix-transition inline-flex items-center gap-1.5 rounded-lg border border-[rgba(198,160,82,0.22)] bg-[#101112] px-3.5 py-2 text-xs font-medium text-[#F4F0E7] hover:border-[#C6A052]"
          >
            <Download className="h-3.5 w-3.5 text-[#C6A052]" />
            <span>Download Center</span>
          </button>
          <button
            type="button"
            onClick={() => onLaunchStudio('overview')}
            className="irnix-transition inline-flex items-center gap-1.5 rounded-lg bg-[#C6A052] px-4 py-2 text-xs font-semibold text-[#080909] hover:bg-[#E4C783]"
          >
            <Cpu className="h-3.5 w-3.5" />
            <span>Launch Capital Studio</span>
          </button>
        </div>
      </div>

      {!firebaseUser.emailVerified && (
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#C6A052]/35 bg-[#C6A052]/10 px-5 py-3.5 text-xs text-[#E4C783]">
          <div className="flex items-center gap-2.5">
            <MailCheck className="h-4 w-4 shrink-0 text-[#C6A052]" />
            <span>Verify your email address to unlock full cross-device verification and admin privileges if assigned.</span>
          </div>
          <button
            type="button"
            disabled={securityBusy}
            onClick={() => void handleResendVerification()}
            className="rounded-lg border border-[#C6A052]/40 bg-[#080909] px-3 py-1.5 font-medium text-[#E4C783] hover:border-[#E4C783] disabled:opacity-50"
          >
            Resend Verification Email
          </button>
        </div>
      )}

      {/* Product Activation & Entitlement Status */}
      <div className="mt-8">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-semibold text-[#F4F0E7]">Product Access &amp; Entitlements</h2>
          <span className="font-mono text-xs text-[#8F7545]">3 Ecosystem Products</span>
        </div>
        <div className="mt-4 grid grid-cols-1 gap-5 md:grid-cols-3">
          {(['capital', 'rivalri', 'onekey'] as EcosystemProductId[]).map((pid) => {
            const meta = PRODUCT_META[pid];
            const Icon = meta.icon;
            const ent = entitlementMap.get(pid);
            const active = ent?.status === 'active';
            const revoked = ent?.status === 'revoked';

            return (
              <div
                key={pid}
                className="flex flex-col justify-between rounded-xl border border-[rgba(198,160,82,0.20)] bg-[#101112] p-5"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2 font-mono text-xs font-semibold text-[#F4F0E7]">
                      <Icon className="h-4 w-4 text-[#C6A052]" />
                      {meta.name}
                    </span>
                    <span
                      className={`font-mono text-[11px] font-semibold uppercase ${
                        active ? 'text-[#34D399]' : revoked ? 'text-[#E8A3A3]' : 'text-[#E4C783]'
                      }`}
                    >
                      {active ? 'Active' : revoked ? 'Revoked' : 'Promo Required'}
                    </span>
                  </div>
                  <p className="mt-2 text-xs text-[#A6A39B]">{meta.subtitle}</p>
                  <div className="mt-4 space-y-1 border-t border-[rgba(198,160,82,0.14)] pt-3 font-mono text-[11px] text-[#A6A39B] tabular-nums">
                    <div>
                      Source:{' '}
                      <span className="text-[#F4F0E7]">
                        {ent
                          ? ent.source === 'onekey_coupon'
                            ? 'ONEKEY Promo Code'
                            : ent.source === 'promo_code'
                              ? 'Promo Code'
                              : ent.source === 'admin_grant'
                                ? 'Admin Grant'
                                : 'Standard IRNIX Account'
                          : 'Unactivated'}
                      </span>
                    </div>
                    {ent?.expiresAt && (
                      <div>Expires: {new Date(ent.expiresAt).toLocaleDateString()}</div>
                    )}
                  </div>
                </div>

                <div className="mt-5 flex gap-2">
                  {pid === 'capital' && (
                    <button
                      type="button"
                      onClick={() => onLaunchStudio('overview')}
                      className="irnix-transition flex-1 rounded-lg border border-[rgba(198,160,82,0.24)] bg-[#171819] px-3 py-2 text-xs font-medium text-[#F4F0E7] hover:border-[#C6A052]"
                    >
                      Open Studio
                    </button>
                  )}
                  {pid === 'rivalri' && (
                    <button
                      type="button"
                      onClick={() => onLaunchStudio('connector')}
                      className="irnix-transition flex-1 rounded-lg border border-[rgba(198,160,82,0.24)] bg-[#171819] px-3 py-2 text-xs font-medium text-[#F4F0E7] hover:border-[#C6A052]"
                    >
                      Pair Android
                    </button>
                  )}
                  {pid === 'onekey' && (
                    <button
                      type="button"
                      onClick={() => onNavigate('onekey')}
                      className="irnix-transition flex-1 rounded-lg border border-[rgba(198,160,82,0.38)] bg-[#C6A052]/12 px-3 py-2 text-xs font-semibold text-[#E4C783] hover:bg-[#C6A052]/20"
                    >
                      {active ? 'Open ONEKEY' : 'Activate ONEKEY'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onNavigate('download')}
                    className="irnix-transition rounded-lg border border-[rgba(198,160,82,0.18)] bg-[#080909] px-3 py-2 text-xs text-[#A6A39B] hover:border-[#C6A052]/40 hover:text-[#F4F0E7]"
                  >
                    Get Build
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Promo Activation + Account Security */}
      <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-[rgba(198,160,82,0.20)] bg-[#101112] p-6 lg:col-span-7">
          <div className="flex items-center gap-2.5">
            <KeyRound className="h-4 w-4 text-[#C6A052]" />
            <h2 className="font-display text-lg font-semibold text-[#F4F0E7]">Promo Code Activation</h2>
          </div>
          <p className="mt-1.5 text-xs text-[#A6A39B]">
            Redeem an IRNIX promo code (<code className="font-mono text-[#E4C783]">IRNIX-XXXX-...</code>) to unlock ONEKEY or product entitlements directly on your account.
          </p>

          <form onSubmit={handleRedeemPromo} className="mt-4 flex flex-col gap-3 sm:flex-row">
            <select
              aria-label="Promo target product"
              value={promoScope}
              onChange={(e) => setPromoScope(e.target.value as 'auto' | EcosystemProductId)}
              className="rounded-lg border border-[rgba(198,160,82,0.22)] bg-[#171819] px-3 py-2.5 text-xs text-[#F4F0E7] focus:border-[#C6A052] focus:outline-none"
            >
              <option value="auto">Auto-detect Product</option>
              <option value="onekey">IRNIX ONEKEY</option>
              <option value="capital">IRNIX CAPITAL</option>
              <option value="rivalri">IRNIX RIVALRI</option>
            </select>
            <input
              type="text"
              value={promoCode}
              onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
              placeholder="IRNIX-XXXX-XXXX-XXXX-XXXX-XXXX"
              maxLength={44}
              className="flex-1 rounded-lg border border-[rgba(198,160,82,0.22)] bg-[#171819] px-3.5 py-2.5 font-mono text-xs text-[#F4F0E7] placeholder:text-[#A6A39B]/45 focus:border-[#C6A052] focus:outline-none"
            />
            <button
              type="submit"
              disabled={promoBusy || !promoCode.trim()}
              className="irnix-transition rounded-lg bg-[#C6A052] px-4 py-2.5 text-xs font-semibold text-[#080909] hover:bg-[#E4C783] disabled:opacity-45"
            >
              {promoBusy ? 'Redeeming…' : 'Activate Code'}
            </button>
          </form>

          {promoMsg && (
            <div
              className={`mt-3 flex items-start gap-2 rounded-lg border p-3 text-xs ${
                promoMsg.tone === 'ok'
                  ? 'border-[#34D399]/35 bg-[#34D399]/10 text-[#34D399]'
                  : 'border-[#C95B5B]/45 bg-[#C95B5B]/10 text-[#E8A3A3]'
              }`}
            >
              {promoMsg.tone === 'ok' ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              ) : (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              )}
              <span>{promoMsg.text}</span>
            </div>
          )}
        </div>

        <div className="flex flex-col justify-between rounded-xl border border-[rgba(198,160,82,0.20)] bg-[#101112] p-6 lg:col-span-5">
          <div>
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="h-4 w-4 text-[#C6A052]" />
              <h2 className="font-display text-lg font-semibold text-[#F4F0E7]">Account Security</h2>
            </div>
            <dl className="mt-4 space-y-2.5 border-t border-[rgba(198,160,82,0.14)] pt-3 text-xs">
              <div className="flex justify-between gap-3">
                <dt className="text-[#A6A39B]">Role</dt>
                <dd className="font-mono uppercase text-[#F4F0E7]">{account?.role || 'user'}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-[#A6A39B]">Session Auth</dt>
                <dd className="font-mono text-[#34D399]">Firebase ID Token</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-[#A6A39B]">Last Sign-In</dt>
                <dd className="font-mono text-[#F4F0E7] tabular-nums">
                  {account?.lastLoginAt ? new Date(account.lastLoginAt).toLocaleString() : 'Active now'}
                </dd>
              </div>
            </dl>
            {securityMsg && (
              <p className="mt-3 rounded-lg border border-[rgba(198,160,82,0.18)] bg-[#171819] p-2.5 text-xs text-[#E4C783]">
                {securityMsg}
              </p>
            )}
          </div>

          <div className="mt-5 flex flex-wrap gap-2.5">
            <button
              type="button"
              disabled={securityBusy || !firebaseUser.email}
              onClick={() => void handlePasswordReset()}
              className="irnix-transition inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[rgba(198,160,82,0.22)] bg-[#171819] px-3 py-2 text-xs font-medium text-[#F4F0E7] hover:border-[#C6A052] disabled:opacity-45"
            >
              <Lock className="h-3.5 w-3.5 text-[#C6A052]" />
              <span>Reset Password</span>
            </button>
            <button
              type="button"
              onClick={() => void onLogout()}
              className="irnix-transition inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#C95B5B]/45 bg-[#C95B5B]/10 px-4 py-2 text-xs font-semibold text-[#E8A3A3] hover:bg-[#C95B5B]/20"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Logout</span>
            </button>
          </div>
        </div>
      </div>

      {/* Download History & Connected Devices */}
      <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-[rgba(198,160,82,0.20)] bg-[#101112] p-6 lg:col-span-7">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold text-[#F4F0E7]">Download History</h2>
            <span className="font-mono text-xs text-[#8F7545] tabular-nums">{downloads.length} records</span>
          </div>
          {downloads.length === 0 ? (
            <div className="mt-4 rounded-lg border border-[rgba(198,160,82,0.14)] bg-[#080909] p-6 text-center text-xs text-[#A6A39B]">
              No downloads recorded on this account yet. Visit the Download Center to fetch IRNIX CAPITAL, IRNIX RIVALRI, or ONEKEY builds.
            </div>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[rgba(198,160,82,0.18)] text-[#A6A39B]">
                    <th className="py-2 pr-3 font-medium">Product</th>
                    <th className="py-2 pr-3 font-medium">Artifact</th>
                    <th className="py-2 pr-3 font-medium">Version</th>
                    <th className="py-2 text-right font-medium">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[rgba(198,160,82,0.10)]">
                  {downloads.map((d) => (
                    <tr key={d.id} className="text-[#F4F0E7]/90">
                      <td className="py-2.5 pr-3 font-mono font-semibold uppercase text-[#C6A052]">{d.productId}</td>
                      <td className="py-2.5 pr-3">{d.artifactName}</td>
                      <td className="py-2.5 pr-3 font-mono tabular-nums">v{d.version}</td>
                      <td className="py-2.5 text-right font-mono text-[#A6A39B] tabular-nums">
                        {new Date(d.createdAt).toLocaleDateString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-[rgba(198,160,82,0.20)] bg-[#101112] p-6 lg:col-span-5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold text-[#F4F0E7]">Connected Devices</h2>
            <button
              type="button"
              onClick={() => onLaunchStudio('connector')}
              className="font-mono text-xs text-[#C6A052] hover:text-[#E4C783] hover:underline"
            >
              Manage →
            </button>
          </div>
          {devices.length === 0 ? (
            <div className="mt-4 rounded-lg border border-[rgba(198,160,82,0.14)] bg-[#080909] p-6 text-center text-xs text-[#A6A39B]">
              No paired devices found for this account. Open Device Connector to pair IRNIX CAPITAL (Windows) with IRNIX RIVALRI (Android).
            </div>
          ) : (
            <div className="mt-4 space-y-2.5">
              {devices.map((dev) => (
                <div
                  key={dev.deviceId}
                  className="flex items-center justify-between gap-3 rounded-lg border border-[rgba(198,160,82,0.16)] bg-[#171819] p-3.5 text-xs"
                >
                  <div>
                    <div className="font-semibold text-[#F4F0E7]">{dev.deviceName}</div>
                    <div className="mt-0.5 font-mono text-[11px] text-[#A6A39B] tabular-nums">
                      {dev.platform.toUpperCase()} · {dev.modelName} · v{dev.appVersion}
                    </div>
                  </div>
                  <div className="text-right font-mono text-[11px] tabular-nums">
                    <div className={dev.online ? 'text-[#34D399]' : 'text-[#A6A39B]'}>
                      {dev.online ? 'Online' : 'Offline'}
                    </div>
                    {dev.batteryLevel !== null && (
                      <div className="text-[#E4C783]">{dev.batteryLevel}%</div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
