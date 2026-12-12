'use client';
import type { PrivateUserDto } from '@veyrith/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ApiError, fetchMyProfile, logoutAccount, resendVerification } from '../../lib/api-client';

export default function DashboardPage() {
  const router = useRouter();
  const [me, setMe] = useState<PrivateUserDto | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchMyProfile()
      .then(setMe)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          router.push('/login');
          return;
        }
        setError('Unable to load dashboard');
      });
  }, [router]);

  async function onLogout() {
    await logoutAccount();
    router.push('/login');
  }

  async function onResend() {
    const res = await resendVerification();
    setNotice(
      res.status === 'ALREADY_VERIFIED'
        ? 'Email already verified.'
        : 'Verification token generated (in dev mode without SMTP, inspect the API server console log or use /verify-email).',
    );
  }

  if (error) return <main className="mx-auto max-w-4xl px-6 py-12 text-rose-300">{error}</main>;
  if (me === null)
    return (
      <main className="mx-auto max-w-4xl px-6 py-12 text-slate-400">
        Loading Veyrith dashboard...
      </main>
    );

  return (
    <main className="mx-auto max-w-4xl space-y-6 px-6 py-12">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-emerald-400">
            Veyrith Identity
          </p>
          <h1 className="mt-1 text-3xl font-bold text-white">
            {me.profile.displayName ?? me.email}
          </h1>
          <p className="mt-1 font-mono text-xs text-slate-400">{me.veyrithId}</p>
        </div>
        <div className="flex items-center gap-3">
          <Link
            href="/profile"
            className="rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-200 hover:border-slate-500"
          >
            Edit Profile & Handle
          </Link>
          <button
            onClick={onLogout}
            className="rounded-lg border border-slate-800 bg-slate-900 px-4 py-2 text-sm text-slate-300 hover:text-white"
          >
            Sign Out
          </button>
        </div>
      </div>
      {notice ? (
        <p className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm text-emerald-300">
          {notice}
        </p>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
          <h2 className="text-sm font-semibold text-slate-200">Account & Verification</h2>
          <p className="mt-2 text-sm text-slate-400">
            Email: <span className="text-slate-200">{me.email}</span>
          </p>
          <p className="mt-2 text-sm text-slate-400">
            Status:{' '}
            {me.emailVerifiedAt ? (
              <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-xs font-medium text-emerald-400">
                Verified
              </span>
            ) : (
              <span className="rounded bg-amber-500/15 px-2 py-0.5 text-xs font-medium text-amber-300">
                Unverified (Pending)
              </span>
            )}
          </p>
          {me.emailVerifiedAt === null ? (
            <div className="mt-3 flex gap-3">
              <button onClick={onResend} className="text-xs text-emerald-400 hover:underline">
                Resend token
              </button>
              <Link href="/verify-email" className="text-xs text-slate-300 hover:underline">
                Enter token
              </Link>
            </div>
          ) : null}
        </section>
        <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
          <h2 className="text-sm font-semibold text-slate-200">Public Passport Handle</h2>
          {me.username ? (
            <div className="mt-2 space-y-2">
              <p className="text-lg font-semibold text-white">@{me.username}</p>
              <p className="text-xs text-slate-400">Visibility: {me.profile.visibility}</p>
              <Link
                href={`/@${me.username}`}
                className="inline-block text-xs text-emerald-400 hover:underline"
              >
                View public passport /@{me.username} →
              </Link>
            </div>
          ) : (
            <p className="mt-2 text-sm text-slate-400">
              No username claimed yet.{' '}
              <Link href="/profile" className="text-emerald-400 hover:underline">
                Claim @username
              </Link>
            </p>
          )}
        </section>
      </div>
      <section className="rounded-xl border border-slate-800 bg-slate-900/40 p-5">
        <h2 className="text-sm font-semibold text-slate-200">
          Reputation Engine & Evidence Modules
        </h2>
        <p className="mt-2 text-sm text-slate-400">
          DevProof (GitHub), ProofPass (Credentials), ChainProof (Stellar), and the Deterministic
          Reputation Score Engine activate in Phases 2–5. Self-submitted profile data contributes 0
          verified reputation credit.
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <Link
            href="/integrations"
            className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-left hover:bg-emerald-500/20 transition-colors"
          >
            <p className="text-xs font-semibold text-emerald-400 mb-1">GitHub Integration</p>
            <p className="text-xs text-slate-400">
              Connect your GitHub account, run synchronizations, and manage your DevProof connection.
            </p>
          </Link>
          <Link
            href="/devproof"
            className="rounded-lg border border-slate-700 bg-slate-900/40 p-3 text-left hover:border-slate-500 transition-colors"
          >
            <p className="text-xs font-semibold text-slate-200 mb-1">DevProof Evidence</p>
            <p className="text-xs text-slate-400">
              View your collected GitHub evidence, verification history, and scoring eligibility.
            </p>
          </Link>
        </div>
      </section>
    </main>
  );
}
