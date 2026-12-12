'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ApiError,
  connectGitHub,
  disconnectGitHub,
  getGitHubConnectionStatus,
  triggerGitHubSync,
} from '../../lib/api-client';
import type {
  GitHubConnectionStatusResponseDto,
} from '@veyrith/shared';

export default function IntegrationsPage() {
  const router = useRouter();
  const [status, setStatus] = useState<GitHubConnectionStatusResponseDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncLoading, setSyncLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    loadStatus();
  }, []);

  async function loadStatus() {
    setLoading(true);
    setError(null);
    try {
      const data = await getGitHubConnectionStatus();
      setStatus(data);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.push('/login');
        return;
      }
      setError(err instanceof ApiError ? err.message : 'Failed to load connection status');
    } finally {
      setLoading(false);
    }
  }

  async function onConnect() {
    setError(null);
    setSuccess(null);
    try {
      const result = await connectGitHub({
        mode: 'json',
        redirectPath: '/integrations',
      });
      window.location.href = result.authorizationUrl;
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to initiate GitHub connection');
    }
  }

  async function onSync() {
    setError(null);
    setSyncLoading(true);
    try {
      const result = await triggerGitHubSync({ forceFullResync: false });
      setSuccess(
        result.deduplicated
          ? 'A sync job is already active for this account.'
          : 'GitHub synchronization job queued successfully.',
      );
      await loadStatus();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to start synchronization');
    } finally {
      setSyncLoading(false);
    }
  }

  async function onDisconnect() {
    if (
      !window.confirm(
        'Disconnect your GitHub account? Your encrypted OAuth token will be removed and queued sync jobs cancelled. Historical evidence will be preserved.',
      )
    ) {
      return;
    }
    setError(null);
    setSyncLoading(true);
    try {
      await disconnectGitHub();
      setSuccess('GitHub disconnected. Historical evidence is preserved.');
      await loadStatus();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to disconnect GitHub');
    } finally {
      setSyncLoading(false);
    }
  }

  const isConnected = status?.connected === true;
  const account = status?.account ?? null;
  const latestJob = status?.latestSyncJob ?? null;

  if (loading) {
    return (
      <main className="mx-auto max-w-4xl px-6 py-12 text-slate-400">
        Loading GitHub integration status…
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-4xl space-y-6 px-6 py-12">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-emerald-400">
            GitHub Integration
          </p>
          <h1 className="mt-1 text-3xl font-bold text-white">DevProof · GitHub</h1>
          <p className="mt-2 text-sm text-slate-400">
            Connect your GitHub account to collect verifiable evidence of your public contributions.
          </p>
        </div>
        <Link
          href="/dashboard"
          className="rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-200 hover:border-slate-500"
        >
          ← Back to Dashboard
        </Link>
      </div>

      {error ? (
        <p className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-sm text-rose-300">
          {error}
        </p>
      ) : null}
      {success ? (
        <p className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm text-emerald-300">
          {success}
        </p>
      ) : null}

      {!isConnected ? (
        <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-8 text-center">
          <h2 className="text-lg font-semibold text-white mb-4">Connect GitHub</h2>
          <p className="text-sm text-slate-400 mb-6">
            No GitHub account is currently connected. Connecting authorizes Veyrith to read your
            public profile, repositories, merged pull requests, and issues via the GitHub API
            (read:user scope only).
          </p>
          <button
            onClick={onConnect}
            disabled={loading}
            className="rounded-lg bg-emerald-500 px-6 py-3 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {loading ? 'Loading…' : 'Connect GitHub Account'}
          </button>
          <p className="mt-4 text-xs text-slate-500">
            You will be redirected to GitHub to authorize the connection.
          </p>
        </section>
      ) : (
        <>
          <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6">
            <h2 className="text-lg font-semibold text-white mb-4">Connection Status</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-lg border border-slate-700 bg-slate-950 p-4">
                <p className="text-xs text-slate-400">GitHub Account</p>
                <p className="mt-1 font-mono text-sm text-slate-200">
                  @{account?.providerUsername}
                </p>
              </div>
              <div className="rounded-lg border border-slate-700 bg-slate-950 p-4">
                <p className="text-xs text-slate-400">Connection</p>
                <span className="mt-1 inline-flex items-center gap-1.5">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      account?.connectionStatus === 'CONNECTED'
                        ? 'bg-emerald-500'
                        : 'bg-rose-500'
                    }`}
                  />
                  <span className="text-xs text-slate-200 capitalize">
                    {account?.connectionStatus}
                  </span>
                </span>
              </div>
              <div className="rounded-lg border border-slate-700 bg-slate-950 p-4">
                <p className="text-xs text-slate-400">Sync Status</p>
                <p className="mt-1 font-mono text-sm text-slate-200 capitalize">
                  {account?.syncStatus ?? 'IDLE'}
                </p>
              </div>
              <div className="rounded-lg border border-slate-700 bg-slate-950 p-4">
                <p className="text-xs text-slate-400">Last Synced</p>
                <p className="mt-1 text-sm text-slate-200">
                  {account?.lastSyncedAt ? new Date(account.lastSyncedAt).toLocaleString() : 'Never'}
                </p>
              </div>
            </div>
          </section>

          {latestJob ? (
            <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6">
              <h2 className="text-lg font-semibold text-white mb-4">Latest Sync Job</h2>
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="rounded-lg border border-slate-700 bg-slate-950 p-4">
                  <p className="text-xs text-slate-400">Status</p>
                  <p className="mt-1 font-mono text-sm text-slate-200 capitalize">
                    {latestJob.status}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-700 bg-slate-950 p-4">
                  <p className="text-xs text-slate-400">Attempts</p>
                  <p className="mt-1 text-sm text-slate-200">
                    {latestJob.attempts} / {latestJob.maxAttempts}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-700 bg-slate-950 p-4">
                  <p className="text-xs text-slate-400">Queued</p>
                  <p className="mt-1 text-sm text-slate-200">
                    {new Date(latestJob.createdAt).toLocaleString()}
                  </p>
                </div>
              </div>
              {latestJob.lastErrorCode || latestJob.lastErrorMessage ? (
                <div className="mt-4 rounded-lg border border-rose-500/40 bg-rose-500/10 p-3">
                  <p className="text-xs text-rose-300 font-semibold mb-1">Sync Error</p>
                  <p className="text-xs text-slate-300">
                    {latestJob.lastErrorCode}{' '}
                    {latestJob.lastErrorMessage ? `— ${latestJob.lastErrorMessage}` : ''}
                  </p>
                </div>
              ) : null}
              {latestJob.completedAt ? (
                <p className="mt-4 text-xs text-slate-400">
                  Completed: {new Date(latestJob.completedAt).toLocaleString()}
                </p>
              ) : null}
            </section>
          ) : null}

          <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6">
            <h2 className="text-lg font-semibold text-white mb-4">Actions</h2>
            <div className="flex flex-wrap gap-3">
              <button
                onClick={onSync}
                disabled={syncLoading || account?.syncStatus === 'SYNCING'}
                className="rounded-lg bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {syncLoading ? 'Syncing…' : 'Sync Now'}
              </button>
              <button
                onClick={onDisconnect}
                disabled={syncLoading}
                className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-5 py-2.5 text-sm font-semibold text-rose-300 hover:bg-rose-500/20 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Disconnect GitHub
              </button>
            </div>
            {account?.syncStatus === 'SYNCING' && (
              <p className="mt-3 text-xs text-amber-400">
                A synchronization is currently in progress. Refresh to see updated status.
              </p>
            )}
            {account?.nextRetryAt && account.syncStatus === 'FAILED_TEMPORARY' && (
              <p className="mt-3 text-xs text-amber-400">
                Previous sync failed temporarily. Next retry:{' '}
                {new Date(account.nextRetryAt).toLocaleString()}
              </p>
            )}
          </section>

          <section className="rounded-xl border border-slate-800 bg-slate-900/40 p-5">
            <h2 className="text-sm font-semibold text-slate-200">View Your Evidence</h2>
            <p className="mt-2 text-sm text-slate-400">
              Once synchronized, your collected GitHub evidence (repositories, pull requests, and
              issues) is available on the DevProof page.
            </p>
            <Link
              href="/devproof"
              className="inline-block mt-3 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2 text-xs font-medium text-emerald-400 hover:bg-emerald-500/20"
            >
              Go to DevProof →
            </Link>
          </section>
        </>
      )}
    </main>
  );
}
