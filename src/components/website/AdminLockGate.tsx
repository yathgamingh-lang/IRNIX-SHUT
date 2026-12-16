import React, { useState } from 'react';
import type { User } from 'firebase/auth';
import { LockKeyhole, ShieldAlert, Unlock } from 'lucide-react';
import { apiFetch } from '../../core/apiClient';

interface AdminLockGateProps {
  firebaseUser: User;
  title?: string;
  subtitle?: string;
  onUnlocked: (lockToken: string, expiresAt: string | null) => void;
}

export const AdminLockGate: React.FC<AdminLockGateProps> = ({
  firebaseUser,
  title = 'Admin Section Locked',
  subtitle = 'Enter your IRNIX Admin lock credentials to unlock administrative operations for this session.',
  onUnlocked,
}) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleUnlock = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!username.trim() || !password) {
      setErrorMsg('Enter both the admin lock username and password.');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    try {
      const idToken = await firebaseUser.getIdToken();
      const resp = await apiFetch('/api/admin/ecosystem/lock/unlock', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          username: username.trim(),
          password,
        }),
        cache: 'no-store',
      });

      const data = (await resp.json().catch(() => ({}))) as {
        locked?: boolean;
        lockToken?: string;
        expiresAt?: string | null;
        error?: string;
      };

      if (!resp.ok || data.locked || !data.lockToken) {
        setErrorMsg(data.error || 'Admin lock verification failed.');
        setPassword('');
        return;
      }

      setPassword('');
      onUnlocked(data.lockToken, data.expiresAt || null);
    } catch {
      setErrorMsg('Unable to contact the server to verify admin lock credentials.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="mx-auto max-w-md px-6 py-14">
      <div className="rounded-xl border border-[rgba(198,160,82,0.26)] bg-[#101112] p-7 shadow-[0_20px_60px_rgba(0,0,0,0.65)]">
        <div className="flex items-center gap-3.5">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-[rgba(198,160,82,0.32)] bg-[#171819] text-[#C6A052]">
            <LockKeyhole className="h-5 w-5" />
          </div>
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#C6A052]">
              IRNIX SHUT · Admin Lock
            </p>
            <h2 className="font-editorial text-2xl font-semibold text-[#F4F0E7]">{title}</h2>
          </div>
        </div>

        <p className="mt-3 text-xs leading-relaxed text-[#A6A39B]">{subtitle}</p>

        <form onSubmit={handleUnlock} className="mt-5 space-y-4">
          <label className="block text-xs text-[#A6A39B]">
            Admin Username
            <input
              type="text"
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Enter admin username"
              disabled={submitting}
              className="mt-1.5 w-full rounded-lg border border-[rgba(198,160,82,0.22)] bg-[#171819] px-3.5 py-2.5 text-sm text-[#F4F0E7] placeholder:text-[#A6A39B]/45 focus:border-[#C6A052] focus:outline-none"
            />
          </label>

          <label className="block text-xs text-[#A6A39B]">
            Admin Password
            <input
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter admin password"
              disabled={submitting}
              className="mt-1.5 w-full rounded-lg border border-[rgba(198,160,82,0.22)] bg-[#171819] px-3.5 py-2.5 text-sm text-[#F4F0E7] placeholder:text-[#A6A39B]/45 focus:border-[#C6A052] focus:outline-none"
            />
          </label>

          {errorMsg && (
            <div className="flex items-start gap-2 rounded-lg border border-[#C95B5B]/45 bg-[#C95B5B]/10 px-3.5 py-2.5 text-xs text-[#E8A3A3]">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#C95B5B]" />
              <span>{errorMsg}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="irnix-transition flex w-full items-center justify-center gap-2 rounded-lg bg-[#C6A052] px-4 py-2.5 text-xs font-semibold text-[#080909] hover:bg-[#E4C783] disabled:opacity-50"
          >
            <Unlock className="h-4 w-4" />
            <span>{submitting ? 'Verifying…' : 'Unlock Admin Section'}</span>
          </button>
        </form>

        <p className="mt-4 text-[11px] text-[#A6A39B]/75">
          Verified against server-side credentials for {firebaseUser.email || firebaseUser.uid}. Session unlocks in memory only.
        </p>
      </div>
    </section>
  );
};
