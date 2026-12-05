'use client';
import type { PrivateUserDto, ProfileLinkItem, ProfileVisibilityDto } from '@veyrith/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { ApiError, claimMyUsername, fetchMyProfile, updateMyProfile } from '../../lib/api-client';

export default function ProfilePage() {
  const router = useRouter();
  const [me, setMe] = useState<PrivateUserDto | null>(null);
  const [usernameInput, setUsernameInput] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [headline, setHeadline] = useState('');
  const [bio, setBio] = useState('');
  const [location, setLocation] = useState('');
  const [skillsText, setSkillsText] = useState('');
  const [visibility, setVisibility] = useState<ProfileVisibilityDto>('PUBLIC');
  const [links, setLinks] = useState<ProfileLinkItem[]>([]);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  function hydrate(u: PrivateUserDto) {
    setMe(u);
    setUsernameInput(u.username ?? '');
    setDisplayName(u.profile.displayName ?? '');
    setHeadline(u.profile.headline ?? '');
    setBio(u.profile.bio ?? '');
    setLocation(u.profile.location ?? '');
    setSkillsText(u.profile.skills.join(', '));
    setVisibility(u.profile.visibility);
    setLinks(u.profile.links);
  }

  useEffect(() => {
    fetchMyProfile()
      .then(hydrate)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          router.push('/login');
          return;
        }
        setErrorMsg('Failed to load profile');
      });
  }, [router]);

  async function onClaimUsername(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const updated = await claimMyUsername({ username: usernameInput });
      hydrate(updated);
      setStatusMsg(
        `Active handle set to @${updated.username}. Previous handles remain reserved exclusively to you.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Failed to claim username');
    }
  }

  function onAddLink() {
    if (links.length >= 10) return;
    setLinks((prev) => [...prev, { label: '', url: '' }]);
  }

  function onUpdateLink(index: number, field: 'label' | 'url', value: string) {
    setLinks((prev) => prev.map((item, i) => (i === index ? { ...item, [field]: value } : item)));
  }

  function onRemoveLink(index: number) {
    setLinks((prev) => prev.filter((_, i) => i !== index));
  }

  async function onSaveProfile(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    const nonBlank = links.filter((l) => l.label.trim().length > 0 || l.url.trim().length > 0);
    if (nonBlank.some((l) => l.label.trim().length === 0 || l.url.trim().length === 0)) {
      setErrorMsg('Each external link must include both a label and an http/https URL.');
      return;
    }
    try {
      const skills = skillsText
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
      const cleanLinks = nonBlank.map((l) => ({ label: l.label.trim(), url: l.url.trim() }));
      const updated = await updateMyProfile({
        displayName: displayName.trim() || null,
        headline: headline.trim() || null,
        bio: bio.trim() || null,
        location: location.trim() || null,
        skills,
        links: cleanLinks,
        visibility,
      });
      hydrate(updated);
      setStatusMsg('Profile updated.');
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Failed to update profile');
    }
  }

  if (me === null)
    return <main className="mx-auto max-w-3xl px-6 py-12 text-slate-400">Loading profile...</main>;

  return (
    <main className="mx-auto max-w-3xl space-y-8 px-6 py-12">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-white">Identity & Profile Settings</h1>
        {me.username ? (
          <Link href={`/@${me.username}`} className="text-sm text-emerald-400 hover:underline">
            Open /@{me.username}
          </Link>
        ) : null}
      </div>
      {statusMsg ? (
        <p className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm text-emerald-300">
          {statusMsg}
        </p>
      ) : null}
      {errorMsg ? (
        <p className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-sm text-rose-300">
          {errorMsg}
        </p>
      ) : null}
      <form
        onSubmit={onClaimUsername}
        className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/60 p-6"
      >
        <h2 className="text-base font-semibold text-white">Username Handle</h2>
        <p className="text-xs text-slate-400">
          Usernames are case-insensitive and unique. Changing handles reserves your prior usernames
          indefinitely so nobody else can impersonate you.
        </p>
        <div className="flex gap-3">
          <input
            type="text"
            required
            minLength={3}
            maxLength={30}
            value={usernameInput}
            onChange={(e) => setUsernameInput(e.target.value)}
            placeholder="e.g. alice_dev"
            className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
          />
          <button
            type="submit"
            className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400"
          >
            Claim / Update
          </button>
        </div>
        {me.reservedUsernames.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
            <span>Your reserved handles (click to reclaim):</span>
            {me.reservedUsernames.map((h) => (
              <button
                key={h}
                type="button"
                onClick={() => setUsernameInput(h)}
                className="rounded border border-slate-700 px-2 py-0.5 text-slate-200 hover:border-emerald-400"
              >
                @{h}
              </button>
            ))}
          </div>
        ) : null}
      </form>
      <form
        onSubmit={onSaveProfile}
        className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/60 p-6"
      >
        <h2 className="text-base font-semibold text-white">
          Public Passport Metadata (Self-Submitted)
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs text-slate-300">Display Name</label>
            <input
              type="text"
              maxLength={80}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-300">Location</label>
            <input
              type="text"
              maxLength={120}
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            />
          </div>
        </div>
        <div>
          <label className="block text-xs text-slate-300">Professional Headline</label>
          <input
            type="text"
            maxLength={160}
            value={headline}
            onChange={(e) => setHeadline(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
          />
        </div>
        <div>
          <label className="block text-xs text-slate-300">Bio</label>
          <textarea
            rows={3}
            maxLength={1000}
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
          />
        </div>
        <div>
          <label className="block text-xs text-slate-300">Skills (comma-separated)</label>
          <input
            type="text"
            value={skillsText}
            onChange={(e) => setSkillsText(e.target.value)}
            placeholder="TypeScript, Rust, Stellar"
            className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
          />
        </div>
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <label className="block text-xs text-slate-300">External Links (max 10)</label>
            <button
              type="button"
              onClick={onAddLink}
              disabled={links.length >= 10}
              className="rounded border border-slate-700 px-2.5 py-1 text-xs text-emerald-400 hover:border-emerald-400 disabled:opacity-40"
            >
              + Add Link
            </button>
          </div>
          {links.length === 0 ? (
            <p className="text-xs text-slate-500">No external links added yet.</p>
          ) : (
            links.map((link, idx) => (
              <div key={idx} className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <input
                  type="text"
                  maxLength={40}
                  placeholder="Label (e.g. Website)"
                  value={link.label}
                  onChange={(e) => onUpdateLink(idx, 'label', e.target.value)}
                  className="sm:w-40 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                />
                <input
                  type="url"
                  maxLength={512}
                  placeholder="https://example.com"
                  value={link.url}
                  onChange={(e) => onUpdateLink(idx, 'url', e.target.value)}
                  className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                />
                <button
                  type="button"
                  onClick={() => onRemoveLink(idx)}
                  className="rounded-lg border border-slate-700 px-3 py-2 text-xs text-rose-300 hover:border-rose-400"
                >
                  Remove
                </button>
              </div>
            ))
          )}
        </div>
        <div>
          <label className="block text-xs text-slate-300">Public Visibility</label>
          <select
            value={visibility}
            onChange={(e) => setVisibility(e.target.value as ProfileVisibilityDto)}
            className="mt-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
          >
            <option value="PUBLIC">PUBLIC</option>
            <option value="PRIVATE">PRIVATE</option>
          </select>
        </div>
        <button
          type="submit"
          className="rounded-lg bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-slate-950 hover:bg-emerald-400"
        >
          Save Profile
        </button>
      </form>
    </main>
  );
}
