'use client';
import Link from 'next/link';

export function Navbar() {
  return (
    <header className="border-b border-slate-800 bg-slate-950/90 backdrop-blur">
      <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
        <Link href="/" className="text-lg font-bold tracking-tight text-white">
          Veyrith{' '}
          <span className="ml-1 rounded bg-emerald-500/15 px-1.5 py-0.5 text-xs font-medium text-emerald-400">
            v1
          </span>
        </Link>
        <nav className="flex items-center gap-5 text-sm text-slate-300">
          <Link href="/dashboard" className="hover:text-white">
            Dashboard
          </Link>
          <Link href="/profile" className="hover:text-white">
            Profile
          </Link>
          <Link href="/integrations" className="hover:text-white">
            GitHub Integration
          </Link>
          <Link href="/devproof" className="hover:text-white">
            DevProof
          </Link>
          <Link href="/login" className="hover:text-white">
            Sign In
          </Link>
          <Link
            href="/register"
            className="rounded-md bg-emerald-500 px-3 py-1.5 font-medium text-slate-950 hover:bg-emerald-400"
          >
            Get Veyrith ID
          </Link>
        </nav>
      </div>
    </header>
  );
}
