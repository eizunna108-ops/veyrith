import crypto from 'node:crypto';
import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { getEnv } from '../config/env.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { GitHubSyncApiError } from './github-sync.client.js';
import {
  GitHubSyncService,
  SyncCancelledError,
  SyncLeaseLostError,
  type ClaimedSyncJob,
} from './github-sync.service.js';

const DEFAULT_LEASE_MS = 5 * 60 * 1000;

@Injectable()
export class SyncJobWorkerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SyncJobWorkerService.name);
  private readonly defaultWorkerId = `api-${process.pid}-${crypto.randomUUID().slice(0, 8)}`;
  private timer: NodeJS.Timeout | null = null;
  private shuttingDown = false;
  private inFlight: Promise<void> | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly githubSync: GitHubSyncService,
  ) {}

  onModuleInit(): void {
    const env = getEnv();
    if (env.SYNC_WORKER_ENABLED) this.scheduleNextPoll(env.SYNC_WORKER_POLL_MS);
  }

  async onModuleDestroy(): Promise<void> {
    this.shuttingDown = true;
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.inFlight !== null) await this.inFlight;
  }

  private scheduleNextPoll(delayMs: number): void {
    if (this.shuttingDown) return;
    this.timer = setTimeout(() => {
      void this.runPollCycle();
    }, delayMs);
  }

  private async runPollCycle(): Promise<void> {
    if (this.shuttingDown) return;
    const work = this.processNextJob()
      .then(() => undefined)
      .catch((err: unknown) => {
        this.logger.error(
          `Sync worker cycle failed: ${err instanceof Error ? err.message : 'unknown'}`,
        );
      });
    this.inFlight = work;
    await work;
    this.inFlight = null;
    this.scheduleNextPoll(getEnv().SYNC_WORKER_POLL_MS);
  }

  async recoverStaleJobs(leaseMs = DEFAULT_LEASE_MS): Promise<number> {
    const cutoff = new Date(Date.now() - leaseMs);
    const rows = await this.prisma.$queryRaw<{ id: string }[]>`
      UPDATE "sync_jobs"
      SET "status" = CASE WHEN "attempts" < "max_attempts" THEN 'RETRY_SCHEDULED'::"SyncJobStatus" ELSE 'FAILED'::"SyncJobStatus" END,
          "locked_at" = NULL, "locked_by" = NULL,
          "run_after" = CASE WHEN "attempts" < "max_attempts" THEN NOW() + INTERVAL '10 seconds' ELSE "run_after" END,
          "last_error_code" = 'WORKER_LEASE_EXPIRED', "last_error_message" = 'Sync worker lease expired before completion', "updated_at" = NOW()
      WHERE "status" = 'PROCESSING'::"SyncJobStatus" AND "locked_at" IS NOT NULL AND "locked_at" < ${cutoff}
      RETURNING "id"
    `;
    return rows.length;
  }

  async claimNextJob(workerId = this.defaultWorkerId): Promise<ClaimedSyncJob | null> {
    const rows = await this.prisma.$queryRaw<ClaimedSyncJob[]>`
      WITH next_job AS (
        SELECT "id" FROM "sync_jobs"
        WHERE "status" IN ('PENDING'::"SyncJobStatus", 'RETRY_SCHEDULED'::"SyncJobStatus") AND "run_after" <= NOW() AND "attempts" < "max_attempts"
        ORDER BY "run_after" ASC, "created_at" ASC FOR UPDATE SKIP LOCKED LIMIT 1
      )
      UPDATE "sync_jobs" j SET "status" = 'PROCESSING'::"SyncJobStatus", "locked_at" = NOW(), "locked_by" = ${workerId}, "attempts" = j."attempts" + 1, "updated_at" = NOW()
      FROM next_job WHERE j."id" = next_job."id"
      RETURNING j."id", j."user_id" AS "userId", j."external_account_id" AS "externalAccountId", j."attempts", j."max_attempts" AS "maxAttempts"
    `;
    return rows[0] ?? null;
  }

  async renewJobLease(jobId: string, workerId: string): Promise<boolean> {
    const updated = await this.prisma.syncJob.updateMany({
      where: { id: jobId, lockedBy: workerId, status: 'PROCESSING' },
      data: { lockedAt: new Date() },
    });
    return updated.count === 1;
  }

  async processNextJob(
    workerId = this.defaultWorkerId,
    opts: { leaseMs?: number; jitterMs?: () => number } = {},
  ): Promise<{ claimed: boolean; jobId?: string; outcome?: string }> {
    await this.recoverStaleJobs(opts.leaseMs ?? DEFAULT_LEASE_MS);
    const job = await this.claimNextJob(workerId);
    if (job === null) return { claimed: false };
    try {
      await this.githubSync.executeSyncJob(job, workerId, () =>
        this.renewJobLease(job.id, workerId),
      );
      return { claimed: true, jobId: job.id, outcome: 'COMPLETED' };
    } catch (err: unknown) {
      if (err instanceof SyncLeaseLostError)
        return { claimed: true, jobId: job.id, outcome: 'LEASE_LOST' };
      if (err instanceof SyncCancelledError) {
        await this.prisma.syncJob.updateMany({
          where: { id: job.id, lockedBy: workerId, status: 'PROCESSING' },
          data: {
            status: err.targetStatus,
            lockedAt: null,
            lockedBy: null,
            lastErrorCode: err.targetStatus,
            lastErrorMessage: err.message.slice(0, 500),
          },
        });
        return { claimed: true, jobId: job.id, outcome: err.targetStatus };
      }
      await this.handleFailure(
        job,
        workerId,
        err,
        opts.jitterMs ?? (() => Math.floor(Math.random() * 5000)),
      );
      return { claimed: true, jobId: job.id, outcome: 'FAILED_OR_RETRY' };
    }
  }

  private async handleFailure(
    job: ClaimedSyncJob,
    workerId: string,
    err: unknown,
    jitterMs: () => number,
  ): Promise<void> {
    const now = new Date();
    if (err instanceof GitHubSyncApiError && err.kind === 'REVOKED') {
      await this.prisma.$transaction(async (tx) => {
        if (job.externalAccountId !== null) {
          await tx.externalAccount.updateMany({
            where: { id: job.externalAccountId, userId: job.userId },
            data: {
              connectionStatus: 'REVOKED',
              syncStatus: 'FAILED_PERMANENT',
              encryptedAccessToken: null,
              tokenIv: null,
              tokenAuthTag: null,
              encryptionKeyVersion: null,
              lastSyncErrorCode: err.code,
              lastSyncErrorMessage: err.message.slice(0, 500),
              lastSyncErrorAt: now,
              nextRetryAt: null,
            },
          });
        }
        await tx.syncJob.updateMany({
          where: { id: job.id, lockedBy: workerId },
          data: {
            status: 'FAILED',
            lockedAt: null,
            lockedBy: null,
            lastErrorCode: err.code,
            lastErrorMessage: err.message.slice(0, 500),
          },
        });
        await this.audit.record(
          {
            actorUserId: job.userId,
            subjectUserId: job.userId,
            action: 'GITHUB_TOKEN_REVOKED',
            resourceType: 'EXTERNAL_ACCOUNT',
            resourceId: job.externalAccountId,
            outcome: 'FAILURE',
            metadata: { code: err.code, jobId: job.id },
          },
          tx,
        );
      });
      return;
    }
    const errorCode = err instanceof GitHubSyncApiError ? err.code : 'GITHUB_SYNC_ERROR';
    const errorMsg = (
      err instanceof GitHubSyncApiError ? err.message : 'Temporary error during GitHub sync'
    ).slice(0, 500);
    const canRetry = job.attempts < job.maxAttempts;
    const baseDelayMs =
      err instanceof GitHubSyncApiError && err.kind === 'RATE_LIMITED'
        ? Math.max(
            1000,
            err.retryAfterMs ?? (err.resetAt ? err.resetAt.getTime() - now.getTime() : 60000),
          )
        : Math.min(60000 * Math.pow(2, Math.max(0, job.attempts - 1)), 15 * 60 * 1000);
    const nextRetryAt = canRetry
      ? new Date(now.getTime() + baseDelayMs + Math.max(0, jitterMs()))
      : null;

    await this.prisma.$transaction(async (tx) => {
      if (job.externalAccountId !== null) {
        await tx.externalAccount.updateMany({
          where: { id: job.externalAccountId, userId: job.userId, connectionStatus: 'CONNECTED' },
          data: {
            syncStatus: canRetry ? 'FAILED_TEMPORARY' : 'FAILED_PERMANENT',
            consecutiveSyncFailures: { increment: 1 },
            lastSyncErrorCode: errorCode,
            lastSyncErrorMessage: errorMsg,
            lastSyncErrorAt: now,
            nextRetryAt,
          },
        });
      }
      await tx.syncJob.updateMany({
        where: { id: job.id, lockedBy: workerId },
        data: {
          status: canRetry ? 'RETRY_SCHEDULED' : 'FAILED',
          runAfter: nextRetryAt ?? now,
          lockedAt: null,
          lockedBy: null,
          lastErrorCode: errorCode,
          lastErrorMessage: errorMsg,
        },
      });
      await this.audit.record(
        {
          actorUserId: job.userId,
          subjectUserId: job.userId,
          action: 'GITHUB_SYNC_FAILED',
          resourceType: 'EXTERNAL_ACCOUNT',
          resourceId: job.externalAccountId,
          outcome: 'FAILURE',
          metadata: { code: errorCode, jobId: job.id, willRetry: canRetry },
        },
        tx,
      );
    });
  }
}
