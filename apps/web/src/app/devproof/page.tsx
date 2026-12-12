'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ApiError,
  getEvidenceDetail,
  listEvidence,
} from '../../lib/api-client';
import type {
  EvidenceCategoryDto,
  EvidenceDetailResponseDto,
  EvidenceEligibilityStatusDto,
  EvidenceItemSummaryDto,
  EvidenceTypeDto,
  EvidenceVerificationStatusDto,
  ExternalProviderDto,
  ListEvidenceQueryDto,
} from '@veyrith/shared';

const PAGE_SIZE = 25;

export default function DevProofPage() {
  const [items, setItems] = useState<EvidenceItemSummaryDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [totalCount, setTotalCount] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [detail, setDetail] = useState<EvidenceDetailResponseDto | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [filters, setFilters] = useState<ListEvidenceQueryDto>({
    limit: PAGE_SIZE,
  });

  const loadEvidence = useCallback(
    async (append = false) => {
      setError(null);
      setLoading(!append && detail === null);
      try {
        const response = await listEvidence(filters);
        setItems((prev) => (append ? [...prev, ...response.items] : response.items));
        setNextCursor(response.nextCursor);
        setTotalCount(response.totalCount);
        setHasMore(response.nextCursor !== null);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          // Fall through; unauthenticated users see empty state
          setItems([]);
          setNextCursor(null);
          setTotalCount(0);
          setHasMore(false);
        } else {
          setError(err instanceof ApiError ? err.message : 'Failed to load evidence');
        }
      } finally {
        if (!append) setLoading(false);
      }
    },
    [filters],
  );

  useEffect(() => {
    loadEvidence();
  }, [loadEvidence]);

  async function loadMore() {
    if (loading || !hasMore || nextCursor === null) return;
    setLoading(true);
    await loadEvidence(true);
    setLoading(false);
  }

  async function viewDetail(id: string) {
    setDetailLoading(true);
    setError(null);
    try {
      const d = await getEvidenceDetail(id);
      setDetail(d);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load evidence details');
    } finally {
      setDetailLoading(false);
    }
  }

  function goBack() {
    setDetail(null);
    setError(null);
  }

  const activeFilters = Object.entries(filters).filter(
    ([, v]) => v !== undefined && v !== '' && v !== PAGE_SIZE,
  );

  const typeLabel = (t: string) => {
    switch (t) {
      case 'GITHUB_REPOSITORY': return 'Repository';
      case 'GITHUB_MERGED_PR': return 'Pull Request';
      case 'GITHUB_ISSUE_CONTRIBUTION': return 'Issue';
      case 'GITHUB_REPO_MAINTENANCE': return 'Repo Maintenance';
      default: return t;
    }
  };

  const categoryColor = (c: string) => {
    switch (c) {
      case 'DEVELOPMENT': return 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10';
      case 'TECHNICAL_ACHIEVEMENT': return 'text-blue-400 border-blue-500/30 bg-blue-500/10';
      case 'CREDENTIAL': return 'text-purple-400 border-purple-500/30 bg-purple-500/10';
      case 'ONCHAIN': return 'text-cyan-400 border-cyan-500/30 bg-cyan-500/10';
      case 'COMMUNITY': return 'text-amber-400 border-amber-500/30 bg-amber-500/10';
      case 'ENDORSEMENT': return 'text-rose-400 border-rose-500/30 bg-rose-500/10';
      default: return 'text-slate-400';
    }
  };

  const verificationBadge = (status: string) => {
    switch (status) {
      case 'VERIFIED': return 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30';
      case 'PENDING': return 'bg-amber-500/15 text-amber-400 border-amber-500/30';
      case 'REJECTED': return 'bg-rose-500/15 text-rose-400 border-rose-500/30';
      case 'SELF_SUBMITTED': return 'bg-slate-500/15 text-slate-400 border-slate-500/30';
      case 'EXPIRED': return 'bg-orange-500/15 text-orange-400 border-orange-500/30';
      case 'REVOKED': return 'bg-rose-900/20 text-rose-500 border-rose-500/30';
      default: return 'bg-slate-500/15 text-slate-400 border-slate-500/30';
    }
  };

  const eligibilityBadge = (status: string) => {
    switch (status) {
      case 'ELIGIBLE': return 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30';
      case 'INELIGIBLE': return 'bg-rose-500/15 text-rose-400 border-rose-500/30';
      case 'UNASSESSED':
      default: return 'bg-slate-500/15 text-slate-400 border-slate-500/30';
    }
  };

  if (detail !== null) {
    return (
      <main className="mx-auto max-w-4xl space-y-6 px-6 py-12">
        <div className="flex items-center justify-between">
          <button onClick={goBack} className="text-sm text-emerald-400 hover:underline flex items-center gap-1">
            ← Back to Evidence List
          </button>
          <Link
            href="/dashboard"
            className="rounded-lg border border-slate-700 px-3 py-1 text-xs text-slate-300 hover:border-slate-500"
          >
            Dashboard
          </Link>
        </div>

        {detailLoading ? (
          <p className="text-slate-400">Loading evidence details…</p>
        ) : (
          <>
            <h1 className="text-3xl font-bold text-white">{detail.title}</h1>
            <p className="text-sm text-slate-400">{detail.summary ?? 'No summary available.'}</p>

            <div className="grid gap-4 sm:grid-cols-3 mt-6">
              <div className="rounded-lg border border-slate-700 bg-slate-950 p-4">
                <p className="text-xs text-slate-400">Evidence Type</p>
                <p className="mt-1 text-sm font-mono text-slate-200 capitalize">
                  {typeLabel(detail.evidenceType)}
                </p>
              </div>
              <div className="rounded-lg border border-slate-700 bg-slate-950 p-4">
                <p className="text-xs text-slate-400">Category</p>
                <span className={`mt-1 inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-xs font-medium ${categoryColor(detail.category)}`}>
                  {detail.category.toLowerCase().replace('_', ' ')}
                </span>
              </div>
              <div className="rounded-lg border border-slate-700 bg-slate-950 p-4">
                <p className="text-xs text-slate-400">Source</p>
                <p className="mt-1 text-sm text-slate-200">{detail.source.displayName}</p>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-3 mt-6">
              <div className="rounded-lg border border-slate-700 bg-slate-950 p-4">
                <p className="text-xs text-slate-400">Provenance Verification</p>
                <span className={`mt-1 inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-xs font-medium ${verificationBadge(detail.verificationStatus)}`}>
                  {detail.verificationStatus.toLowerCase().replace('_', ' ')}
                </span>
              </div>
              <div className="rounded-lg border border-slate-700 bg-slate-950 p-4">
                <p className="text-xs text-slate-400">Scoring Eligibility</p>
                <span className={`mt-1 inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-xs font-medium ${eligibilityBadge(detail.eligibilityStatus)}`}>
                  {detail.eligibilityStatus.toLowerCase()}
                </span>
              </div>
              <div className="rounded-lg border border-slate-700 bg-slate-950 p-4">
                <p className="text-xs text-slate-400">Occurred At</p>
                <p className="mt-1 text-sm text-slate-200">
                  {new Date(detail.occurredAt).toLocaleString()}
                </p>
              </div>
            </div>

            {detail.externalRef && (
              <div className="rounded-lg border border-slate-700 bg-slate-950 p-4 mt-6">
                <p className="text-xs text-slate-400">External Reference</p>
                <p className="mt-1 text-sm font-mono text-slate-200 break-all">{detail.externalRef}</p>
              </div>
            )}

            {detail.sourceUrl && (
              <div className="rounded-lg border border-slate-700 bg-slate-950 p-4 mt-6">
                <p className="text-xs text-slate-400">Source URL</p>
                <a
                  href={detail.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-1 text-sm text-emerald-400 hover:underline"
                >
                  {detail.sourceUrl} ↗
                </a>
              </div>
            )}

            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 mt-6">
              <h2 className="text-lg font-semibold text-white mb-4">
                Verification History ({detail.verifications.length})
              </h2>
              {detail.verifications.length === 0 ? (
                <p className="text-sm text-slate-400">No verification records for this evidence item.</p>
              ) : (
                <table className="w-full text-left text-sm border-collapse">
                  <thead>
                    <tr className="border-b border-slate-700">
                      <th className="pb-2 text-xs text-slate-400 font-normal">Status</th>
                      <th className="pb-2 text-xs text-slate-400 font-normal">Method</th>
                      <th className="pb-2 text-xs text-slate-400 font-normal">Checked At</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.verifications.map((v) => (
                      <tr key={v.id} className="border-b border-slate-800 last:border-0">
                        <td className="py-3">
                          <span className={`px-2 py-0.5 rounded text-xs font-medium ${verificationBadge(v.status)}`}>
                            {v.status.toLowerCase().replace('_', ' ')}
                          </span>
                        </td>
                        <td className="py-3 font-mono text-slate-300">{v.verificationMethod}</td>
                        <td className="py-3 text-slate-400">
                          {new Date(v.checkedAt).toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            {detail.metadata && Object.keys(detail.metadata).length > 0 && (
              <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 mt-6">
                <h2 className="text-lg font-semibold text-white mb-4">Metadata</h2>
                <pre className="text-xs font-mono text-slate-400 overflow-x-auto bg-slate-950/50 p-3 rounded-lg">
                  {JSON.stringify(detail.metadata, null, 2)}
                </pre>
              </div>
            )}

            <p className="mt-6 text-xs text-slate-500">
              Scoring eligibility is determined by the deterministic reputation engine (Phase 3). At
              this stage, evidence is collected and provenance-verified but not yet scored.
            </p>
          </>
        )}
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-6 py-12">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-emerald-400">
            DevProof · GitHub Evidence
          </p>
          <h1 className="mt-1 text-3xl font-bold text-white">Collected Evidence</h1>
          <p className="mt-2 text-sm text-slate-400">
            Your ingested GitHub evidence: repositories, pull requests, and issues. Provenance
            verification is distinct from scoring eligibility.
          </p>
        </div>
        <Link
          href="/integrations"
          className="rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-200 hover:border-slate-500"
        >
          ← GitHub Integration
        </Link>
      </div>

      {error ? (
        <p className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-sm text-rose-300">
          {error}
        </p>
      ) : null}

      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6">
        <h2 className="text-lg font-semibold text-white mb-4">Filters</h2>
        <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-6">
          <div>
            <label className="block text-xs text-slate-400 mb-1">Category</label>
            <select
              value={(filters.category ?? '') as EvidenceCategoryDto}
              onChange={(e) => {
                setFilters({ ...filters, category: (e.target.value || undefined) as EvidenceCategoryDto | undefined, limit: PAGE_SIZE });
                setNextCursor(null);
              }}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-200 focus:border-emerald-500"
            >
              <option value="">All Categories</option>
              <option value="DEVELOPMENT">Development</option>
              <option value="TECHNICAL_ACHIEVEMENT">Technical Achievement</option>
              <option value="CREDENTIAL">Credential</option>
              <option value="ONCHAIN">Onchain</option>
              <option value="COMMUNITY">Community</option>
              <option value="ENDORSEMENT">Endorsement</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Evidence Type</label>
            <select
              value={(filters.evidenceType ?? '') as EvidenceTypeDto}
              onChange={(e) => {
                setFilters({ ...filters, evidenceType: (e.target.value || undefined) as EvidenceTypeDto | undefined, limit: PAGE_SIZE });
                setNextCursor(null);
              }}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-200 focus:border-emerald-500"
            >
              <option value="">All Types</option>
              <option value="GITHUB_REPOSITORY">Repository</option>
              <option value="GITHUB_MERGED_PR">Pull Request</option>
              <option value="GITHUB_ISSUE_CONTRIBUTION">Issue</option>
              <option value="GITHUB_REPO_MAINTENANCE">Repo Maintenance</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Verification Status</label>
            <select
              value={(filters.verificationStatus ?? '') as EvidenceVerificationStatusDto}
              onChange={(e) => {
                setFilters({
                  ...filters,
                  verificationStatus: (e.target.value || undefined) as EvidenceVerificationStatusDto | undefined,
                  limit: PAGE_SIZE,
                });
                setNextCursor(null);
              }}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-200 focus:border-emerald-500"
            >
              <option value="">All Statuses</option>
              <option value="VERIFIED">Verified</option>
              <option value="PENDING">Pending</option>
              <option value="REJECTED">Rejected</option>
              <option value="SELF_SUBMITTED">Self-Submitted</option>
              <option value="EXPIRED">Expired</option>
              <option value="REVOKED">Revoked</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Scoring Eligibility</label>
            <select
              value={(filters.eligibilityStatus ?? '') as EvidenceEligibilityStatusDto}
              onChange={(e) => {
                setFilters({
                  ...filters,
                  eligibilityStatus: (e.target.value || undefined) as EvidenceEligibilityStatusDto | undefined,
                  limit: PAGE_SIZE,
                });
                setNextCursor(null);
              }}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-200 focus:border-emerald-500"
            >
              <option value="">All Eligibility</option>
              <option value="ELIGIBLE">Eligible</option>
              <option value="INELIGIBLE">Ineligible</option>
              <option value="UNASSESSED">Unassessed</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Provider</label>
            <select
              value={(filters.provider ?? '') as ExternalProviderDto}
              onChange={(e) => {
                setFilters({ ...filters, provider: (e.target.value || undefined) as ExternalProviderDto | undefined, limit: PAGE_SIZE });
                setNextCursor(null);
              }}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-200 focus:border-emerald-500"
            >
              <option value="">All Providers</option>
              <option value="GITHUB">GitHub</option>
            </select>
          </div>
          <div className="flex items-end">
            <button
              onClick={() => {
                setFilters({ limit: PAGE_SIZE });
                setNextCursor(null);
                loadEvidence();
              }}
              className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
            >
              Reset
            </button>
          </div>
        </div>
        {activeFilters.length > 0 && (
          <div className="mt-4 flex flex-wrap gap-2 text-xs">
            <span className="text-slate-400">Active filters:</span>
            {activeFilters.map(([key, value]) => (
              <span
                key={key}
                className="rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-emerald-400"
              >
                {key}={value}
              </span>
            ))}
          </div>
        )}
      </section>

      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold text-white">
            Evidence Items ({totalCount})
          </h2>
          {items.length === 0 && totalCount === 0 && (
            <p className="text-sm text-slate-400">No evidence items found.</p>
          )}
        </div>

        {items.length === 0 && totalCount === 0 ? (
          <p className="text-sm text-slate-400 text-center py-8">
            No GitHub evidence has been collected yet. Connect your GitHub account and run a
            synchronization from the GitHub Integration page.
          </p>
        ) : (
          <table className="w-full text-left text-sm border-collapse">
            <thead>
              <tr className="border-b border-slate-700">
                <th className="pb-3 text-xs text-slate-400 font-normal">Title</th>
                <th className="pb-3 text-xs text-slate-400 font-normal">Type</th>
                <th className="pb-3 text-xs text-slate-400 font-normal">Category</th>
                <th className="pb-3 text-xs text-slate-400 font-normal">Source</th>
                <th className="pb-3 text-xs text-slate-400 font-normal">Verification</th>
                <th className="pb-3 text-xs text-slate-400 font-normal">Eligibility</th>
                <th className="pb-3 text-xs text-slate-400 font-normal text-right">Occurred</th>
                <th className="pb-3 text-xs text-slate-400 font-normal text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr
                  key={item.id}
                  className="border-b border-slate-800 last:border-0 hover:bg-slate-900/30 transition-colors"
                  onClick={() => viewDetail(item.id)}
                  style={{ cursor: 'pointer' }}
                >
                  <td className="py-3">
                    <div className="font-medium text-slate-200">{item.title}</div>
                    {item.externalRef && (
                      <div className="mt-0.5 text-xs text-slate-500 font-mono truncate max-w-xs">
                        {item.externalRef}
                      </div>
                    )}
                  </td>
                  <td className="py-3">
                    <span className="font-mono text-xs text-slate-300 capitalize">
                      {typeLabel(item.evidenceType)}
                    </span>
                  </td>
                  <td className="py-3">
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium border ${categoryColor(item.category)}`}>
                      {item.category.toLowerCase().replace('_', ' ')}
                    </span>
                  </td>
                  <td className="py-3 text-slate-300">
                    {item.source.displayName}
                  </td>
                  <td className="py-3">
                    <span className={`px-2 py-0.5 rounded text-xs font-medium ${verificationBadge(item.verificationStatus)}`}>
                      {item.verificationStatus.toLowerCase().replace('_', ' ')}
                    </span>
                  </td>
                  <td className="py-3">
                    <span className={`px-2 py-0.5 rounded text-xs font-medium ${eligibilityBadge(item.eligibilityStatus)}`}>
                      {item.eligibilityStatus.toLowerCase()}
                    </span>
                  </td>
                  <td className="py-3 text-right text-slate-400">
                    {new Date(item.occurredAt).toLocaleDateString()}
                  </td>
                  <td className="py-3 text-right">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        viewDetail(item.id);
                      }}
                      className="text-xs text-emerald-400 hover:underline"
                    >
                      View Details
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        <div className="mt-6 flex items-center justify-between">
          <button
            onClick={loadMore}
            disabled={loading || !hasMore}
            className="rounded-lg border border-slate-700 bg-slate-950 px-4 py-2 text-sm text-slate-200 hover:border-slate-500 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {loading ? 'Loading…' : hasMore ? 'Load More' : 'No more items'}
          </button>
          <span className="text-xs text-slate-500">
            Showing {items.length} of {totalCount}
          </span>
        </div>
      </section>

      <section className="rounded-xl border border-slate-800 bg-slate-900/40 p-5 mt-8">
        <h2 className="text-sm font-semibold text-slate-200 mb-2">Understanding Evidence</h2>
        <ul className="space-y-2 text-xs text-slate-400 list-disc pl-5">
          <li>
            <strong className="text-slate-200">Provenance Verification:</strong> indicates whether
            the evidence was cryptographically verified against the source (e.g., GitHub API proves
            ownership).{' '}
            <span className="text-emerald-400">VERIFIED</span> means the actor matches the connected
            GitHub account.
          </li>
          <li>
            <strong className="text-slate-200">Scoring Eligibility:</strong> indicates whether the
            evidence can contribute to a reputation score.{' '}
            <span className="text-slate-400">UNASSESSED</span> means the deterministic reputation
            engine (Phase 3) has not yet evaluated it. Unassessed evidence does not contribute any
            reputation credit.
          </li>
          <li>
            <strong className="text-slate-200">No reputation scores are displayed:</strong> Veyrith
            does not show invented or AI-determined scores. Scoring is deterministic and will be
            introduced in Phase 3.
          </li>
        </ul>
      </section>
    </main>
  );
}
