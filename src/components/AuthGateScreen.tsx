import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { sendPasswordReset, signInWithEmailPassword, registerWithEmailPassword, signInWithGoogle, signOutFirebase, subscribeFirebaseAuth } from '../core/firebaseClient';
import type { User } from 'firebase/auth';

export function AuthGateScreen({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  const [register, setRegister] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => subscribeFirebaseAuth((next) => {
    setUser(next);
    setReady(true);
  }), []);

  async function run(action: () => Promise<unknown>) {
    setBusy(true); setError(''); setNotice('');
    try { await action(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Authentication failed. Please try again.'); }
    finally { setBusy(false); }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    await run(() => register
      ? registerWithEmailPassword(email, password)
      : signInWithEmailPassword(email, password));
  }

  if (!ready) return <main className="min-h-screen grid place-items-center bg-[#060908] text-emerald-300">Checking secure session…</main>;
  if (user) return <>{children}<button type="button" onClick={() => void run(signOutFirebase)} disabled={busy} className="fixed right-4 top-4 z-[100] rounded-lg border border-emerald-500/40 bg-black/80 px-3 py-2 text-xs text-emerald-200 disabled:opacity-50">Sign out</button></>;

  return (
    <main className="min-h-screen flex items-center justify-center bg-[#060908] px-4 py-10 text-white">
      <section className="w-full max-w-md rounded-2xl border border-emerald-500/30 bg-[#0b120e] p-7 shadow-2xl">
        <p className="text-xs tracking-[0.35em] text-emerald-400">IRNIX SHUT</p>
        <h1 className="mt-3 text-2xl font-semibold">{register ? 'Create your account' : 'Secure sign in'}</h1>
        <p className="mt-2 text-sm text-white/60">Sign in to unlock IRNIX Studio and its connected features.</p>
        <form onSubmit={(e) => void submit(e)} className="mt-6 space-y-3">
          <label className="block text-xs text-white/70">Email
            <input type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} className="mt-1 w-full rounded-lg border border-white/15 bg-black/40 px-3 py-3 text-sm outline-none focus:border-emerald-400" />
          </label>
          <label className="block text-xs text-white/70">Password
            <input type="password" autoComplete={register ? 'new-password' : 'current-password'} minLength={8} required value={password} onChange={e => setPassword(e.target.value)} className="mt-1 w-full rounded-lg border border-white/15 bg-black/40 px-3 py-3 text-sm outline-none focus:border-emerald-400" />
          </label>
          {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
          {notice && <p role="status" className="text-sm text-emerald-300">{notice}</p>}
          <button disabled={busy} className="w-full rounded-lg bg-emerald-500 px-4 py-3 text-sm font-semibold text-black disabled:opacity-50">{busy ? 'Please wait…' : register ? 'Create account' : 'Sign in'}</button>
        </form>
        <div className="mt-4 flex flex-wrap justify-between gap-3 text-xs text-emerald-300">
          <button onClick={() => {setRegister(v => !v);setError('');setNotice('');}}>{register ? 'Already registered? Sign in' : 'Create account'}</button>
          {!register && <button onClick={() => void run(async () => { await sendPasswordReset(email); setNotice('Password reset email sent if the account exists.'); })}>Forgot password?</button>}
        </div>
        <div className="my-5 flex items-center gap-3 text-xs text-white/30"><span className="h-px flex-1 bg-white/10" />OR<span className="h-px flex-1 bg-white/10" /></div>
        <button disabled={busy} onClick={() => void run(() => signInWithGoogle())} className="w-full rounded-lg border border-white/20 px-4 py-3 text-sm disabled:opacity-50">Continue with Google</button>
        <p className="mt-5 text-[11px] leading-relaxed text-white/40">Use a password of at least 8 characters. Your session is managed by Firebase Authentication.</p>
      </section>
    </main>
  );
}
