import React, { useState } from 'react';
import {
  CheckCircle2,
  KeyRound,
  LogOut,
  RefreshCw,
  Server,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type { ActivationStatus, OsPreferences, RuntimeInfo } from '../types';
import { ConfirmationModal } from './ConfirmationModal';

interface ActivationAndSettingsViewProps {
  user: User;
  runtime: RuntimeInfo | null;
  preferences: OsPreferences;
  activation: ActivationStatus | null;
  busy: boolean;
  onUpdateBackendUrl: (url: string) => Promise<void>;
  onStartActivation: () => Promise<void>;
  onPollActivation: () => Promise<void>;
  onRefreshActivation: () => Promise<void>;
  onRevokeActivation: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onOpenWebsitePortal: () => Promise<void>;
}

export const ActivationAndSettingsView: React.FC<ActivationAndSettingsViewProps> = ({
  user,
  runtime,
  preferences,
  activation,
  busy,
  onUpdateBackendUrl,
  onStartActivation,
  onPollActivation,
  onRefreshActivation,
  onRevokeActivation,
  onSignOut,
  onOpenWebsitePortal,
}) => {
  const [backendDraft, setBackendDraft] = useState(preferences.backendUrl);
  const [confirmRevoke, setConfirmRevoke] = useState(false);

  const handleConfirmRevoke = async () => {
    setConfirmRevoke(false);
    await onRevokeActivation();
  };

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-[#C6A052]/20 bg-[#101112] p-5">
        <div className="flex items-center gap-2">
          <KeyRound className="h-4 w-4 text-[#C6A052]" />
          <h1 className="font-display text-xl font-bold text-[#F4F0E7]">Activation, Account &amp; Backend</h1>
        </div>
        <p className="mt-1 text-xs text-[#A6A39B]">
          Firebase identity sync, DPAPI-encrypted device license activation, and IRNIX SHUT backend configuration
        </p>
      </div>

      {/* Firebase Account Card */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#C6A052]/20 bg-[#101112] p-5">
        <div>
          <div className="font-mono text-[10px] uppercase tracking-wider text-[#C6A052]">
            Firebase Account Session
          </div>
          <div className="mt-1 text-base font-bold text-[#F4F0E7]">
            {user.displayName || user.email || 'IRNIX Operator'}
          </div>
          <div className="mt-0.5 font-mono text-xs text-[#A6A39B]">
            {user.email} · UID: {user.uid.slice(0, 12)}...
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void onOpenWebsitePortal()}
            className="rounded-lg border border-[#C6A052]/25 bg-[#080909] px-3.5 py-2 text-xs font-semibold text-[#F4F0E7] transition-colors hover:border-[#C6A052]/55 hover:bg-[#171819]"
          >
            Open IRNIX SHUT Website
          </button>
          <button
            type="button"
            onClick={() => void onSignOut()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#C95B5B]/40 bg-[#C95B5B]/10 px-3.5 py-2 text-xs font-semibold text-[#E8A3A3] hover:bg-[#C95B5B]/20"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </section>

      {/* Device License Activation */}
      <section className="rounded-xl border border-[#C6A052]/20 bg-[#101112] p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-2">
            {activation?.active ? (
              <ShieldCheck className="h-5 w-5 text-[#34D399]" />
            ) : (
              <ShieldAlert className="h-5 w-5 text-[#E4C783]" />
            )}
            <div>
              <h2 className="font-display text-base font-bold text-[#F4F0E7]">
                PC License State: <span className="font-mono uppercase">{activation?.status || 'loading'}</span>
              </h2>
              <p className="mt-0.5 text-xs text-[#A6A39B]">{activation?.message || 'Checking vault...'}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void onRefreshActivation()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#C6A052]/25 bg-[#080909] px-3 py-1.5 text-xs font-semibold text-[#F4F0E7] hover:border-[#C6A052]/55 hover:bg-[#171819]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
              <span>Verify Now</span>
            </button>

            {!activation?.active && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void onStartActivation()}
                className="rounded-lg bg-[#C6A052] px-3.5 py-1.5 text-xs font-bold text-[#080909] transition-colors hover:bg-[#E4C783] disabled:opacity-50"
              >
                {activation?.sessionCode ? 'Start New Session' : 'Activate This PC'}
              </button>
            )}

            {activation?.sessionCode && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void onPollActivation()}
                className="rounded-lg border border-[#C6A052]/40 bg-[#C6A052]/10 px-3.5 py-1.5 text-xs font-semibold text-[#E4C783] hover:bg-[#C6A052]/20"
              >
                Complete Verification
              </button>
            )}

            {activation?.configured && (
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmRevoke(true)}
                className="rounded-lg border border-[#C95B5B]/35 bg-[#C95B5B]/10 px-3 py-1.5 text-xs font-semibold text-[#E8A3A3] hover:bg-[#C95B5B]/20"
              >
                Revoke Device
              </button>
            )}
          </div>
        </div>

        {activation?.sessionCode && (
          <div className="mt-4 rounded-lg border border-[#C6A052]/30 bg-[#080909] p-4">
            <div className="text-xs text-[#A6A39B]">One-Time Activation Code (enter in IRNIX SHUT Device Activation):</div>
            <div className="mt-1 font-mono text-2xl font-bold tracking-[0.2em] text-[#E4C783] tabular-nums">
              {activation.sessionCode}
            </div>
            {activation.sessionExpiresAt && (
              <div className="mt-1 font-mono text-[11px] text-[#A6A39B]">
                Expires {new Date(activation.sessionExpiresAt).toLocaleTimeString()}
              </div>
            )}
          </div>
        )}

        <div className="mt-4 grid grid-cols-1 gap-3 border-t border-[#C6A052]/20 pt-4 font-mono text-xs md:grid-cols-3">
          <div>
            <div className="text-[#A6A39B]">Device Fingerprint Hash</div>
            <div className="mt-0.5 truncate text-[#F4F0E7]/85">{activation?.deviceIdHash || '—'}</div>
          </div>
          <div>
            <div className="text-[#A6A39B]">OS DPAPI SafeStorage</div>
            <div className="mt-0.5 flex items-center gap-1.5 text-[#F4F0E7]">
              <CheckCircle2
                className={`h-3.5 w-3.5 ${
                  activation?.secureStorageAvailable ? 'text-[#34D399]' : 'text-[#C95B5B]'
                }`}
              />
              <span>
                {activation?.secureStorageAvailable ? 'Encrypted Token Storage Active' : 'Unavailable'}
              </span>
            </div>
          </div>
          <div>
            <div className="text-[#A6A39B]">Runtime Build</div>
            <div className="mt-0.5 text-[#F4F0E7]/85 tabular-nums">
              {runtime ? `IRNIX OS v${runtime.version} (${runtime.platform}/${runtime.arch})` : 'Web Preview'}
            </div>
          </div>
        </div>
      </section>

      {/* Backend Endpoint Configuration */}
      <section className="rounded-xl border border-[#C6A052]/20 bg-[#101112] p-5">
        <div className="flex items-center gap-2">
          <Server className="h-4 w-4 text-[#C6A052]" />
          <h2 className="font-display text-base font-bold text-[#F4F0E7]">IRNIX SHUT Backend Endpoint</h2>
        </div>
        <p className="mt-1 text-xs text-[#A6A39B]">
          Must be HTTPS (or localhost for local development). Activation and account verification calls route here.
        </p>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <input
            type="url"
            value={backendDraft}
            onChange={(e) => setBackendDraft(e.target.value)}
            placeholder="https://irnix-shut.onrender.com"
            className="flex-1 rounded-lg border border-[#C6A052]/25 bg-[#080909] px-3 py-2 font-mono text-xs text-[#F4F0E7] focus:border-[#C6A052]/60 focus:outline-none"
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => void onUpdateBackendUrl(backendDraft)}
            className="rounded-lg bg-[#C6A052] px-4 py-2 text-xs font-bold text-[#080909] transition-colors hover:bg-[#E4C783] disabled:opacity-50"
          >
            Save Endpoint
          </button>
        </div>
      </section>

      <ConfirmationModal
        open={confirmRevoke}
        danger
        title="Revoke This PC's IRNIX Activation?"
        description="This clears the encrypted device token from this machine and submits a revocation notice to the IRNIX SHUT activation server."
        confirmLabel="Revoke Device License"
        busy={busy}
        onConfirm={() => void handleConfirmRevoke()}
        onCancel={() => setConfirmRevoke(false)}
      />
    </div>
  );
};
