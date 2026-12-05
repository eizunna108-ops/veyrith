import { notFound } from 'next/navigation';
import { fetchPublicProfile } from '../../lib/api-client';

export const dynamic = 'force-dynamic';

export default async function PublicProfilePage({
  params,
}: {
  params: Promise<{ handle: string }>;
}) {
  const { handle } = await params;
  const decoded = decodeURIComponent(handle);
  if (decoded.startsWith('@') === false || decoded.length < 4) notFound();
  const username = decoded.slice(1);
  const profile = await fetchPublicProfile(username);
  if (profile === null) notFound();

  return (
    <main className="mx-auto max-w-3xl space-y-6 px-6 py-14">
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-emerald-400">@{profile.username}</p>
            <h1 className="mt-1 text-3xl font-bold text-white">
              {profile.displayName ?? `@${profile.username}`}
            </h1>
            {profile.headline ? (
              <p className="mt-2 text-base text-slate-300">{profile.headline}</p>
            ) : null}
            {profile.location ? (
              <p className="mt-1 text-xs text-slate-400">{profile.location}</p>
            ) : null}
          </div>
          <span className="rounded-full border border-slate-700 bg-slate-950 px-3 py-1 font-mono text-xs text-slate-400">
            {profile.veyrithId}
          </span>
        </div>
        {profile.bio ? (
          <p className="mt-5 text-sm leading-relaxed text-slate-300">{profile.bio}</p>
        ) : null}
        {profile.skills.length > 0 ? (
          <div className="mt-6 flex flex-wrap gap-2">
            {profile.skills.map((s) => (
              <span
                key={s}
                className="rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-200"
              >
                {s}
              </span>
            ))}
          </div>
        ) : null}
        {profile.links.length > 0 ? (
          <div className="mt-6 flex flex-wrap gap-3">
            {profile.links.map((l) => (
              <a
                key={l.url}
                href={l.url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs text-emerald-400 hover:underline"
              >
                {l.label} ↗
              </a>
            ))}
          </div>
        ) : null}
      </div>
      <section className="rounded-xl border border-slate-800 bg-slate-900/40 p-5 text-xs text-slate-400">
        Public Passport Identity · Profile metadata above is self-submitted. Verified GitHub,
        credential, and Stellar evidence modules will appear here as subsequent phases launch.
      </section>
    </main>
  );
}
