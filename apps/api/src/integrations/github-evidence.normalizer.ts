import type {
  EvidenceCategoryDto,
  EvidenceEligibilityStatusDto,
  EvidenceTypeDto,
  EvidenceVerificationStatusDto,
  GitHubEvidenceMetadataV1,
} from '@veyrith/shared';
import { sha256Hex } from '../common/crypto.util.js';
import type {
  GitHubPullDetailPayload,
  GitHubRepoPayload,
  GitHubSearchIssueItem,
} from './github-sync.client.js';

export interface NormalizedGitHubEvidence {
  evidenceType: EvidenceTypeDto;
  category: EvidenceCategoryDto;
  externalRef: string;
  title: string;
  summary: string | null;
  sourceUrl: string;
  contentHash: string;
  occurredAt: Date;
  metadata: GitHubEvidenceMetadataV1;
  verificationStatus: EvidenceVerificationStatusDto;
  eligibilityStatus: EvidenceEligibilityStatusDto;
  isEligibleForScoring: false;
  ineligibilityReason: string | null;
  verificationMethod: string;
  verifierRef: string;
  verificationDetails: Record<string, unknown>;
}

function stableHashPayload(payload: Record<string, unknown>): string {
  const sort = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(sort);
    if (v !== null && typeof v === 'object') {
      const entries = Object.entries(v as Record<string, unknown>).sort(([a], [b]) =>
        a.localeCompare(b),
      );
      return Object.fromEntries(entries.map(([k, val]) => [k, sort(val)]));
    }
    return v;
  };
  return sha256Hex(JSON.stringify(sort(payload)));
}

export function extractRepoFullNameFromApiUrl(repositoryUrl: string): string | null {
  const marker = '/repos/';
  const idx = repositoryUrl.indexOf(marker);
  if (idx === -1) return null;
  const rest = repositoryUrl.slice(idx + marker.length).replace(/^\/+|\/+$/g, '');
  return rest.split('/').length === 2 ? rest : null;
}

export function normalizeGitHubRepository(
  repo: GitHubRepoPayload,
  providerUserId: string,
): NormalizedGitHubEvidence | null {
  if (repo.private === true) return null;
  const externalRef = `github:repo:${repo.id}`;
  const ownerMatches = String(repo.owner.id) === providerUserId;
  const verificationStatus: EvidenceVerificationStatusDto = ownerMatches ? 'VERIFIED' : 'REJECTED';
  let eligibilityStatus: EvidenceEligibilityStatusDto = 'UNASSESSED';
  let ineligibilityReason: string | null = null;
  if (ownerMatches === false) {
    eligibilityStatus = 'INELIGIBLE';
    ineligibilityReason = 'OWNER_MISMATCH';
  } else if (repo.fork) {
    eligibilityStatus = 'INELIGIBLE';
    ineligibilityReason = 'UNMODIFIED_FORK_EXCLUDED';
  } else if (repo.size <= 0) {
    eligibilityStatus = 'INELIGIBLE';
    ineligibilityReason = 'EMPTY_REPOSITORY';
  }
  const metadata: GitHubEvidenceMetadataV1 = {
    schemaVersion: 1,
    repoId: repo.id,
    repoFullName: repo.full_name,
    ownerLogin: repo.owner.login,
    isExternalRepo: ownerMatches === false,
    isFork: repo.fork,
    isArchived: repo.archived === true,
    repoCreatedAt: new Date(repo.created_at).toISOString(),
    repoUpdatedAt: new Date(repo.updated_at).toISOString(),
    primaryLanguage: repo.language ?? null,
    sizeKb: Math.max(0, repo.size),
    stargazersCount: Math.max(0, repo.stargazers_count ?? 0),
  };
  const occurredAt = new Date(repo.pushed_at ?? repo.updated_at ?? repo.created_at);
  const contentHash = stableHashPayload({
    externalRef,
    title: repo.full_name,
    occurredAt: occurredAt.toISOString(),
    metadata,
  });
  return {
    evidenceType: 'GITHUB_REPOSITORY',
    category: 'DEVELOPMENT',
    externalRef,
    title: repo.full_name.slice(0, 300),
    summary: repo.description ? repo.description.slice(0, 1000) : null,
    sourceUrl: repo.html_url,
    contentHash,
    occurredAt,
    metadata,
    verificationStatus,
    eligibilityStatus,
    isEligibleForScoring: false,
    ineligibilityReason,
    verificationMethod: 'GITHUB_OAUTH_API_PROVENANCE',
    verifierRef: externalRef,
    verificationDetails: {
      schemaVersion: 1,
      ownerVerified: ownerMatches,
      isFork: repo.fork,
      sizeKb: repo.size,
    },
  };
}

export function normalizeGitHubPullRequest(input: {
  item: GitHubSearchIssueItem;
  detail: GitHubPullDetailPayload | null;
  repo: GitHubRepoPayload | null;
  providerUserId: string;
  burstDetected: boolean;
}): NormalizedGitHubEvidence | null {
  const { item, detail, repo, providerUserId, burstDetected } = input;
  if (repo?.private === true || detail?.base?.repo?.private === true) return null;
  const repoFullName =
    repo?.full_name ?? extractRepoFullNameFromApiUrl(item.repository_url) ?? 'unknown/repo';
  const repoId = repo?.id ?? detail?.base?.repo?.id;
  const externalRef =
    repoId !== undefined
      ? `github:pr:${repoId}:${item.number}`
      : `github:pr:${repoFullName}:${item.number}`;
  const authorId = detail?.user?.id ?? item.user?.id;
  const authorMatches = authorId !== undefined && String(authorId) === providerUserId;
  const mergedAtRaw = detail?.merged_at ?? item.pull_request?.merged_at ?? null;
  const mergedById = detail?.merged_by?.id !== undefined ? String(detail.merged_by.id) : null;
  const isSelfMerged =
    mergedAtRaw !== null &&
    (mergedById === providerUserId || (repo !== null && String(repo.owner.id) === providerUserId));
  const isExternalRepo = repo !== null ? String(repo.owner.id) !== providerUserId : true;
  const additions = detail?.additions ?? 0;
  const deletions = detail?.deletions ?? 0;
  const changedFiles = detail?.changed_files ?? 0;
  const createdMs = Date.parse(detail?.created_at ?? item.created_at);
  const mergedMs = mergedAtRaw ? Date.parse(mergedAtRaw) : NaN;
  const trivialInstantSelfMerge =
    isSelfMerged &&
    Number.isNaN(mergedMs) === false &&
    mergedMs - createdMs < 10000 &&
    additions + deletions <= 2;
  const zeroDiff =
    detail !== null &&
    mergedAtRaw !== null &&
    changedFiles === 0 &&
    additions === 0 &&
    deletions === 0;

  const verificationStatus: EvidenceVerificationStatusDto = authorMatches ? 'VERIFIED' : 'REJECTED';
  let eligibilityStatus: EvidenceEligibilityStatusDto = 'UNASSESSED';
  let ineligibilityReason: string | null = null;
  if (authorMatches === false) {
    eligibilityStatus = 'INELIGIBLE';
    ineligibilityReason = 'AUTHOR_MISMATCH';
  } else if (mergedAtRaw === null) {
    eligibilityStatus = 'INELIGIBLE';
    ineligibilityReason = 'PR_NOT_MERGED';
  } else if (burstDetected || trivialInstantSelfMerge || zeroDiff) {
    eligibilityStatus = 'INELIGIBLE';
    ineligibilityReason = 'TRIVIAL_OR_BURST_ACTIVITY';
  }
  const metadata: GitHubEvidenceMetadataV1 = {
    schemaVersion: 1,
    ...(repoId !== undefined ? { repoId } : {}),
    repoFullName,
    ...(repo
      ? {
          ownerLogin: repo.owner.login,
          isFork: repo.fork,
          isArchived: repo.archived === true,
          repoCreatedAt: new Date(repo.created_at).toISOString(),
        }
      : {}),
    isExternalRepo,
    prNumber: item.number,
    ...(mergedAtRaw ? { mergedAt: new Date(mergedAtRaw).toISOString() } : {}),
    isSelfMerged,
    prState: detail?.state ?? item.state,
    ...(detail ? { additions, deletions, changedFiles, commitsCount: detail.commits ?? 0 } : {}),
  };
  const occurredAt = new Date(mergedAtRaw ?? item.updated_at ?? item.created_at);
  const contentHash = stableHashPayload({
    externalRef,
    title: item.title,
    occurredAt: occurredAt.toISOString(),
    metadata,
  });
  return {
    evidenceType: 'GITHUB_MERGED_PR',
    category: 'DEVELOPMENT',
    externalRef,
    title: `${repoFullName} #${item.number}: ${item.title}`.slice(0, 300),
    summary: item.body ? item.body.slice(0, 1000) : null,
    sourceUrl: item.html_url,
    contentHash,
    occurredAt,
    metadata,
    verificationStatus,
    eligibilityStatus,
    isEligibleForScoring: false,
    ineligibilityReason,
    verificationMethod: 'GITHUB_OAUTH_API_PROVENANCE',
    verifierRef: externalRef,
    verificationDetails: {
      schemaVersion: 1,
      authorVerified: authorMatches,
      isExternalRepo,
      isSelfMerged,
      burstDetected,
    },
  };
}

export function normalizeGitHubIssue(input: {
  item: GitHubSearchIssueItem;
  repo: GitHubRepoPayload | null;
  providerUserId: string;
  burstDetected: boolean;
}): NormalizedGitHubEvidence | null {
  const { item, repo, providerUserId, burstDetected } = input;
  if (repo?.private === true) return null;
  const repoFullName =
    repo?.full_name ?? extractRepoFullNameFromApiUrl(item.repository_url) ?? 'unknown/repo';
  const repoId = repo?.id;
  const externalRef =
    repoId !== undefined
      ? `github:issue:${repoId}:${item.number}`
      : `github:issue:${repoFullName}:${item.number}`;
  const authorMatches = item.user?.id !== undefined && String(item.user.id) === providerUserId;
  const isExternalRepo = repo !== null ? String(repo.owner.id) !== providerUserId : true;
  const bodyLen = item.body?.trim().length ?? 0;

  const verificationStatus: EvidenceVerificationStatusDto = authorMatches ? 'VERIFIED' : 'REJECTED';
  let eligibilityStatus: EvidenceEligibilityStatusDto = 'UNASSESSED';
  let ineligibilityReason: string | null = null;
  if (authorMatches === false) {
    eligibilityStatus = 'INELIGIBLE';
    ineligibilityReason = 'AUTHOR_MISMATCH';
  } else if (burstDetected || (bodyLen < 10 && isExternalRepo === false)) {
    eligibilityStatus = 'INELIGIBLE';
    ineligibilityReason = 'TRIVIAL_OR_BURST_ACTIVITY';
  }
  const metadata: GitHubEvidenceMetadataV1 = {
    schemaVersion: 1,
    ...(repoId !== undefined ? { repoId } : {}),
    repoFullName,
    ...(repo
      ? { ownerLogin: repo.owner.login, isFork: repo.fork, isArchived: repo.archived === true }
      : {}),
    isExternalRepo,
    issueNumber: item.number,
    issueState: item.state,
  };
  const occurredAt = new Date(item.created_at);
  const contentHash = stableHashPayload({
    externalRef,
    title: item.title,
    occurredAt: occurredAt.toISOString(),
    metadata,
  });
  return {
    evidenceType: 'GITHUB_ISSUE_CONTRIBUTION',
    category: 'COMMUNITY',
    externalRef,
    title: `${repoFullName} #${item.number}: ${item.title}`.slice(0, 300),
    summary: item.body ? item.body.slice(0, 1000) : null,
    sourceUrl: item.html_url,
    contentHash,
    occurredAt,
    metadata,
    verificationStatus,
    eligibilityStatus,
    isEligibleForScoring: false,
    ineligibilityReason,
    verificationMethod: 'GITHUB_OAUTH_API_PROVENANCE',
    verifierRef: externalRef,
    verificationDetails: {
      schemaVersion: 1,
      authorVerified: authorMatches,
      isExternalRepo,
      burstDetected,
    },
  };
}
