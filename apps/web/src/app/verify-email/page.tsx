'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState, type FormEvent } from 'react';
import { ApiError, verifyEmailToken } from '../../lib/api-client';

function VerifyEmailForm() {
  const params = useSearchParams();
  const [token, setToken] = useState(() => params.get('token') ?? '');
  const [verified, setVerified] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await verifyEmailToken({ token });
      setVerified(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Verification failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <form
      onSubmit={onSubmit}
      className="mt-6 space-y-4 rounded-xl border border-slate-800 bg-slate-900/60 p-6"
    >
      {verified ? (
        <p className="rounded border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm text-emerald-300">
          Email verified!{' '}
          <Link href="/dashboard" className="underline">
            Go to Dashboard
          </Link>
        </p>
      ) : null}
      {error ? (
        <p className="rounded border border-rose-500/40 bg-rose-500/10 p-3 text-sm text-rose-300">
          {error}
        </p>
      ) : null}
      <div>
        <label className="block text-xs font-medium text-slate-300">Verification Token</label>
        <input
          type="text"
          required
          value={token}
          onChange={(e) => setToken(e.target.value)}
          className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
        />
      </div>
      <button
        disabled={loading}
        type="submit"
        className="w-full rounded-lg bg-emerald-500 py-2.5 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
      >
        {loading ? 'Verifying...' : 'Verify Email'}
      </button>
    </form>
  );
}

export default function VerifyEmailPage() {
  return (
    <main className="mx-auto max-w-md px-6 py-16">
      <h1 className="text-2xl font-bold text-white">Verify email address</h1>
      <Suspense fallback={<p className="mt-4 text-sm text-slate-400">Loading...</p>}>
        <VerifyEmailForm />
      </Suspense>
    </main>
  );
}
