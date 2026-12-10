import crypto from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { decryptOAuthToken } from '../common/token-crypto.util.js';
import { getEnv } from '../config/env.js';
import type { Prisma, SyncCursorResourceType } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  extractRepoFullNameFromApiUrl,
  normalizeGitHubIssue,
  normalizeGitHubPullRequest,
  normalizeGitHubRepository,
  type NormalizedGitHubEvidence,
} from './github-evidence.normalizer.js';
import {
  GitHubSyncApiError,
  GitHubSyncClient,
  type GitHubPullDetailPayload,
  type GitHubRepoPayload,
  type GitHubSearchIssueItem,
} from './github-sync.client.js';

export class SyncCancelledError extends Error {
  constructor(
    public readonly targetStatus: 'CANCELLED' | 'FAILED',
    message: string,
  ) {
    super(message);
    this.name = 'SyncCancelledError';
  }
}

export class SyncLeaseLostError extends Error {
  constructor() {
    super('Worker lease was lost before job completion');
    this.name = 'SyncLeaseLostError';
  }
}

export interface ClaimedSyncJob {
  id: string;
  userId: string;
  externalAccountId: string | null;
  attempts: number;
  maxAttempts: number;
}

const MAX_PAGES_PER_RESOURCE = 5;
const MAX_PR_DETAILS_PER_SYNC = 40;

@Injectable()
export class GitHubSyncService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly githubClient: GitHubSyncClient,
  ) {}

  async executeSyncJob(
    job: ClaimedSyncJob,
    workerId: string,
    renewLease: () => Promise<boolean>,
  ): Promise<{ repos: number; prs: number; issues: number }> {
    if (job.externalAccountId === null)
      throw new SyncCancelledError('FAILED', 'Missing external account target');
    const account = await this.prisma.externalAccount.findFirst({
      where: { id: job.externalAccountId, userId: job.userId, provider: 'GITHUB' },
      include: { user: { select: { status: true, deletedAt: true } } },
    });
    if (
      account === null ||
      account.user.status !== 'ACTIVE' ||
      account.user.deletedAt !== null ||
      account.connectionStatus === 'DISCONNECTED'
    ) {
      throw new SyncCancelledError('CANCELLED', 'External account is disconnected or inactive');
    }
    if (
      account.connectionStatus === 'REVOKED' ||
      !account.encryptedAccessToken ||
      !account.tokenIv ||
      !account.tokenAuthTag ||
      !account.encryptionKeyVersion
    ) {
      throw new SyncCancelledError('FAILED', 'External account credentials are revoked or missing');
    }
    const env = getEnv();
    let accessToken: string;
    try {
      accessToken = decryptOAuthToken(
        {
          encryptedAccessToken: account.encryptedAccessToken,
          tokenIv: account.tokenIv,
          tokenAuthTag: account.tokenAuthTag,
          encryptionKeyVersion: account.encryptionKeyVersion,
        },
        { userId: job.userId, provider: 'GITHUB' },
        env.TOKEN_KEY_RING,
      );
    } catch {
      throw new GitHubSyncApiError(
        'REVOKED',
        'TOKEN_DECRYPT_FAILED',
        'Stored GitHub credential could not be decrypted',
      );
    }
    const source = await this.prisma.evidenceSource.findUnique({
      where: { code: 'GITHUB_OAUTH_REST_V1' },
    });
    if (source === null || source.isActive === false)
      throw new Error('GITHUB_OAUTH_REST_V1 source missing');

    const passStartedAt = new Date();
    await this.prisma.externalAccount.update({
      where: { id: account.id },
      data: { syncStatus: 'SYNCING', lastSyncAttemptAt: passStartedAt },
    });
    const cursors = await this.prisma.syncCursor.findMany({
      where: { externalAccountId: account.id, userId: job.userId },
    });
    const cursorMap = new Map(cursors.map((c) => [c.resourceType, c]));

    const profCursor = cursorMap.get('GITHUB_USER_PROFILE');
    const userRes = await this.githubClient.fetchAuthenticatedUser(accessToken, profCursor?.etag);
    let currentLogin = account.providerUsername;
    if (userRes.notModified === false) {
      if (userRes.id !== account.providerUserId)
        throw new GitHubSyncApiError(
          'REVOKED',
          'GITHUB_IDENTITY_MISMATCH',
          'GitHub user ID mismatch',
        );
      currentLogin = userRes.login;
      await this.prisma.externalAccount.update({
        where: { id: account.id },
        data: {
          providerUsername: userRes.login,
          profileUrl: userRes.profileUrl,
          avatarUrl: userRes.avatarUrl,
        },
      });
    }
    await this.upsertCursor(job.userId, account.id, 'GITHUB_USER_PROFILE', {
      etag: userRes.etag,
      nextPage: null,
      watermarkAt: passStartedAt,
      inProgressWatermarkAt: null,
      lastJobId: job.id,
      lastSyncedAt: passStartedAt,
    });

    const repoCache = new Map<string, GitHubRepoPayload | null>();
    let reposCount = 0;
    const reposCursor = cursorMap.get('GITHUB_REPOS');
    let repoPage = reposCursor?.nextPage ?? 1;
    const repoPassStart = reposCursor?.inProgressWatermarkAt ?? passStartedAt;
    for (let i = 0; i < MAX_PAGES_PER_RESOURCE; i++) {
      if ((await renewLease()) === false) throw new SyncLeaseLostError();
      const pageRes = await this.githubClient.fetchPublicReposPage(
        accessToken,
        currentLogin,
        repoPage,
        repoPage === 1 && (reposCursor?.nextPage ?? 1) === 1 ? reposCursor?.etag : null,
      );
      if (pageRes.notModified) {
        const cachedRepos = await this.prisma.evidenceItem.findMany({
          where: {
            userId: job.userId,
            evidenceSourceId: source.id,
            evidenceType: 'GITHUB_REPOSITORY',
          },
          select: { sourceUrl: true, metadataJson: true },
        });
        for (const er of cachedRepos) {
          const m = er.metadataJson as {
            repoId?: number;
            repoFullName?: string;
            ownerLogin?: string;
            isFork?: boolean;
            isArchived?: boolean;
            repoCreatedAt?: string;
            repoUpdatedAt?: string;
            sizeKb?: number;
          };
          if (typeof m.repoId === 'number' && typeof m.repoFullName === 'string') {
            repoCache.set(m.repoFullName.toLowerCase(), {
              id: m.repoId,
              full_name: m.repoFullName,
              name: m.repoFullName.split('/')[1] ?? m.repoFullName,
              private: false,
              fork: m.isFork === true,
              archived: m.isArchived === true,
              size: m.sizeKb ?? 1,
              html_url: er.sourceUrl ?? `https://github.com/${m.repoFullName}`,
              created_at: m.repoCreatedAt ?? new Date(0).toISOString(),
              updated_at: m.repoUpdatedAt ?? new Date(0).toISOString(),
              owner: { id: Number(account.providerUserId), login: m.ownerLogin ?? currentLogin },
            });
          }
        }
        await this.upsertCursor(job.userId, account.id, 'GITHUB_REPOS', {
          etag: pageRes.etag,
          nextPage: null,
          watermarkAt: repoPassStart,
          inProgressWatermarkAt: null,
          lastJobId: job.id,
          lastSyncedAt: new Date(),
        });
        break;
      }
      for (const r of pageRes.items) {
        repoCache.set(r.full_name.toLowerCase(), r);
        const norm = normalizeGitHubRepository(r, account.providerUserId);
        if (norm !== null) {
          await this.upsertEvidence(job.userId, source.id, account.id, norm);
          reposCount += 1;
        }
      }
      const nextP = pageRes.hasNextPage ? repoPage + 1 : null;
      await this.upsertCursor(job.userId, account.id, 'GITHUB_REPOS', {
        etag: repoPage === 1 ? pageRes.etag : (reposCursor?.etag ?? null),
        nextPage: nextP,
        watermarkAt: nextP === null ? repoPassStart : (reposCursor?.watermarkAt ?? null),
        inProgressWatermarkAt: nextP === null ? null : repoPassStart,
        lastJobId: job.id,
        lastSyncedAt: new Date(),
      });
      if (nextP === null) break;
      repoPage = nextP;
    }

    const prsCursor = cursorMap.get('GITHUB_MERGED_PRS');
    let prPage = prsCursor?.nextPage ?? 1;
    const prPassStart = prsCursor?.inProgressWatermarkAt ?? passStartedAt;
    const prWatermarkIso = prsCursor?.watermarkAt
      ? new Date(prsCursor.watermarkAt.getTime() - 300000).toISOString()
      : null;
    let prsCount = 0;
    let prDetailsFetched = 0;
    for (let i = 0; i < MAX_PAGES_PER_RESOURCE; i++) {
      if ((await renewLease()) === false) throw new SyncLeaseLostError();
      const pageRes = await this.githubClient.searchPublicAuthoredItems(
        accessToken,
        'pr',
        currentLogin,
        prPage,
        prWatermarkIso,
        prPage === 1 && (prsCursor?.nextPage ?? 1) === 1 ? prsCursor?.etag : null,
      );
      if (pageRes.notModified) {
        await this.upsertCursor(job.userId, account.id, 'GITHUB_MERGED_PRS', {
          etag: pageRes.etag,
          nextPage: null,
          watermarkAt: prPassStart,
          inProgressWatermarkAt: null,
          lastJobId: job.id,
          lastSyncedAt: new Date(),
        });
        break;
      }
      const burstBuckets = this.countHourlyBuckets(pageRes.items);
      for (const item of pageRes.items) {
        const fullName = extractRepoFullNameFromApiUrl(item.repository_url);
        const repo = fullName ? await this.resolveRepo(accessToken, fullName, repoCache) : null;
        let detail: GitHubPullDetailPayload | null = null;
        if (
          fullName &&
          item.pull_request?.merged_at &&
          prDetailsFetched < MAX_PR_DETAILS_PER_SYNC
        ) {
          detail = await this.githubClient.fetchPullRequestDetail(
            accessToken,
            fullName,
            item.number,
          );
          prDetailsFetched += 1;
        }
        const bucketKey = `${fullName ?? 'unknown'}|${Math.floor(Date.parse(item.created_at) / 3600000)}`;
        const norm = normalizeGitHubPullRequest({
          item,
          detail,
          repo,
          providerUserId: account.providerUserId,
          burstDetected: (burstBuckets.get(bucketKey) ?? 0) > 15,
        });
        if (norm !== null) {
          await this.upsertEvidence(job.userId, source.id, account.id, norm);
          prsCount += 1;
        }
      }
      const nextP = pageRes.hasNextPage ? prPage + 1 : null;
      await this.upsertCursor(job.userId, account.id, 'GITHUB_MERGED_PRS', {
        etag: prPage === 1 ? pageRes.etag : (prsCursor?.etag ?? null),
        nextPage: nextP,
        watermarkAt: nextP === null ? prPassStart : (prsCursor?.watermarkAt ?? null),
        inProgressWatermarkAt: nextP === null ? null : prPassStart,
        lastJobId: job.id,
        lastSyncedAt: new Date(),
      });
      if (nextP === null) break;
      prPage = nextP;
    }

    const issuesCursor = cursorMap.get('GITHUB_ISSUES');
    let issuePage = issuesCursor?.nextPage ?? 1;
    const issuePassStart = issuesCursor?.inProgressWatermarkAt ?? passStartedAt;
    const issueWatermarkIso = issuesCursor?.watermarkAt
      ? new Date(issuesCursor.watermarkAt.getTime() - 300000).toISOString()
      : null;
    let issuesCount = 0;
    for (let i = 0; i < MAX_PAGES_PER_RESOURCE; i++) {
      if ((await renewLease()) === false) throw new SyncLeaseLostError();
      const pageRes = await this.githubClient.searchPublicAuthoredItems(
        accessToken,
        'issue',
        currentLogin,
        issuePage,
        issueWatermarkIso,
        issuePage === 1 && (issuesCursor?.nextPage ?? 1) === 1 ? issuesCursor?.etag : null,
      );
      if (pageRes.notModified) {
        await this.upsertCursor(job.userId, account.id, 'GITHUB_ISSUES', {
          etag: pageRes.etag,
          nextPage: null,
          watermarkAt: issuePassStart,
          inProgressWatermarkAt: null,
          lastJobId: job.id,
          lastSyncedAt: new Date(),
        });
        break;
      }
      const burstBuckets = this.countHourlyBuckets(pageRes.items);
      for (const item of pageRes.items) {
        const fullName = extractRepoFullNameFromApiUrl(item.repository_url);
        const repo = fullName ? await this.resolveRepo(accessToken, fullName, repoCache) : null;
        const bucketKey = `${fullName ?? 'unknown'}|${Math.floor(Date.parse(item.created_at) / 3600000)}`;
        const norm = normalizeGitHubIssue({
          item,
          repo,
          providerUserId: account.providerUserId,
          burstDetected: (burstBuckets.get(bucketKey) ?? 0) > 20,
        });
        if (norm !== null) {
          await this.upsertEvidence(job.userId, source.id, account.id, norm);
          issuesCount += 1;
        }
      }
      const nextP = pageRes.hasNextPage ? issuePage + 1 : null;
      await this.upsertCursor(job.userId, account.id, 'GITHUB_ISSUES', {
        etag: issuePage === 1 ? pageRes.etag : (issuesCursor?.etag ?? null),
        nextPage: nextP,
        watermarkAt: nextP === null ? issuePassStart : (issuesCursor?.watermarkAt ?? null),
        inProgressWatermarkAt: nextP === null ? null : issuePassStart,
        lastJobId: job.id,
        lastSyncedAt: new Date(),
      });
      if (nextP === null) break;
      issuePage = nextP;
    }

    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.externalAccount.updateMany({
        where: { id: account.id, connectionStatus: 'CONNECTED' },
        data: {
          syncStatus: 'SUCCEEDED',
          consecutiveSyncFailures: 0,
          lastSyncedAt: now,
          lastSyncErrorCode: null,
          lastSyncErrorMessage: null,
          lastSyncErrorAt: null,
          nextRetryAt: null,
        },
      });
      await tx.syncJob.updateMany({
        where: { id: job.id, lockedBy: workerId, status: 'PROCESSING' },
        data: {
          status: 'COMPLETED',
          completedAt: now,
          lockedAt: null,
          lockedBy: null,
          lastErrorCode: null,
          lastErrorMessage: null,
        },
      });
      await this.audit.record(
        {
          actorUserId: job.userId,
          subjectUserId: job.userId,
          action: 'GITHUB_SYNC_COMPLETED',
          resourceType: 'EXTERNAL_ACCOUNT',
          resourceId: account.id,
          outcome: 'SUCCESS',
          metadata: { jobId: job.id, reposCount, prsCount, issuesCount },
        },
        tx,
      );
    });
    return { repos: reposCount, prs: prsCount, issues: issuesCount };
  }

  private countHourlyBuckets(items: GitHubSearchIssueItem[]): Map<string, number> {
    const counts = new Map<string, number>();
    for (const it of items) {
      const key = `${extractRepoFullNameFromApiUrl(it.repository_url) ?? 'unknown'}|${Math.floor(Date.parse(it.created_at) / 3600000)}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  }

  private async resolveRepo(
    accessToken: string,
    fullName: string,
    cache: Map<string, GitHubRepoPayload | null>,
  ): Promise<GitHubRepoPayload | null> {
    const key = fullName.toLowerCase();
    if (cache.has(key)) return cache.get(key) ?? null;
    const fetched = await this.githubClient.fetchRepoByFullName(accessToken, fullName);
    cache.set(key, fetched);
    return fetched;
  }

  private async upsertCursor(
    userId: string,
    externalAccountId: string,
    resourceType: SyncCursorResourceType,
    input: {
      etag?: string | null;
      nextPage: number | null;
      watermarkAt: Date | null;
      inProgressWatermarkAt: Date | null;
      lastJobId: string;
      lastSyncedAt: Date;
    },
  ): Promise<void> {
    await this.prisma.syncCursor.upsert({
      where: { externalAccountId_resourceType: { externalAccountId, resourceType } },
      create: {
        userId,
        externalAccountId,
        resourceType,
        etag: input.etag ?? null,
        nextPage: input.nextPage,
        watermarkAt: input.watermarkAt,
        inProgressWatermarkAt: input.inProgressWatermarkAt,
        lastJobId: input.lastJobId,
        lastSyncedAt: input.lastSyncedAt,
      },
      update: {
        etag: input.etag ?? null,
        nextPage: input.nextPage,
        watermarkAt: input.watermarkAt,
        inProgressWatermarkAt: input.inProgressWatermarkAt,
        lastJobId: input.lastJobId,
        lastSyncedAt: input.lastSyncedAt,
      },
    });
  }

  private async upsertEvidence(
    userId: string,
    evidenceSourceId: string,
    externalAccountId: string,
    item: NormalizedGitHubEvidence,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const prev = await tx.evidenceItem.findFirst({
        where: { userId, evidenceSourceId, externalRef: item.externalRef },
        select: { id: true, contentHash: true, verificationStatus: true },
      });
      const id = prev?.id ?? crypto.randomUUID();
      const metaJson = JSON.stringify(item.metadata);
      const rows = await tx.$queryRaw<{ id: string }[]>`
        INSERT INTO "evidence_items" ("id", "user_id", "evidence_source_id", "external_account_id", "evidence_type", "category", "external_ref", "title", "summary", "source_url", "content_hash", "occurred_at", "metadata_json", "metadata_schema_version", "verification_status", "eligibility_status", "is_eligible_for_scoring", "ineligibility_reason", "created_at", "updated_at")
        VALUES (${id}::uuid, ${userId}, ${evidenceSourceId}::uuid, ${externalAccountId}::uuid, ${item.evidenceType}::"EvidenceType", ${item.category}::"EvidenceCategory", ${item.externalRef}, ${item.title}, ${item.summary}, ${item.sourceUrl}, ${item.contentHash}, ${item.occurredAt}, ${metaJson}::jsonb, 1, ${item.verificationStatus}::"EvidenceVerificationStatus", ${item.eligibilityStatus}::"EvidenceEligibilityStatus", ${item.isEligibleForScoring}, ${item.ineligibilityReason}, NOW(), NOW())
        ON CONFLICT ("user_id", "evidence_source_id", "external_ref") WHERE "external_ref" IS NOT NULL
        DO UPDATE SET "title" = EXCLUDED."title", "summary" = EXCLUDED."summary", "source_url" = EXCLUDED."source_url", "content_hash" = EXCLUDED."content_hash", "occurred_at" = EXCLUDED."occurred_at", "metadata_json" = EXCLUDED."metadata_json", "verification_status" = EXCLUDED."verification_status", "eligibility_status" = EXCLUDED."eligibility_status", "is_eligible_for_scoring" = EXCLUDED."is_eligible_for_scoring", "ineligibility_reason" = EXCLUDED."ineligibility_reason", "updated_at" = NOW()
        RETURNING "id"
      `;
      const savedId = rows[0]?.id ?? id;
      if (
        prev === null ||
        prev.contentHash !== item.contentHash ||
        prev.verificationStatus !== item.verificationStatus
      ) {
        await tx.evidenceVerification.create({
          data: {
            userId,
            evidenceItemId: savedId,
            status: item.verificationStatus,
            verificationMethod: item.verificationMethod,
            verifierRef: item.verifierRef,
            detailsSchemaVersion: 1,
            detailsJson: item.verificationDetails as Prisma.InputJsonValue,
          },
        });
      }
    });
  }
}
