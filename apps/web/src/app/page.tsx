import Link from 'next/link';
import { VEYRITH_API_VERSION } from '@veyrith/shared';

export default function HomePage() {
  return (
    <main className="mx-auto flex max-w-4xl flex-col px-6 py-20">
      <p className="text-xs font-semibold uppercase tracking-widest text-emerald-400">
        Universal Reputation Infrastructure · Phase 1
      </p>
      <h1 className="mt-3 text-4xl font-bold tracking-tight text-white sm:text-5xl">
        Your work speaks. Your reputation proves it.
      </h1>
      <p className="mt-5 max-w-2xl text-base leading-relaxed text-slate-300">
        Claim an immutable Veyrith ID, reserve your public @username, and build a portable,
        evidence-backed reputation passport powered by a transparent API.
      </p>
      <div className="mt-8 flex flex-wrap gap-4">
        <Link
          href="/register"
          className="rounded-lg bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-slate-950 hover:bg-emerald-400"
        >
          Create Veyrith ID
        </Link>
        <Link
          href="/login"
          className="rounded-lg border border-slate-700 px-5 py-2.5 text-sm font-semibold text-slate-200 hover:border-slate-500"
        >
          Sign In
        </Link>
        <a
          href="http://localhost:4000/api/docs"
          target="_blank"
          rel="noreferrer"
          className="rounded-lg border border-slate-800 bg-slate-900 px-5 py-2.5 text-sm font-medium text-slate-300 hover:text-white"
        >
          API Docs (/api/{VEYRITH_API_VERSION})
        </a>
      </div>
    </main>
  );
}
