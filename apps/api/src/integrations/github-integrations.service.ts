import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ApprovedOAuthRedirectPathSchema,
  VeyrithErrorCode,
  type ApprovedOAuthRedirectPath,
  type DisconnectGitHubResponseDto,
  type GitHubAccountSummaryDto,
  type GitHubConnectionStatusResponseDto,
  type GitHubConnectQueryDto,
  type GitHubConnectUrlResponseDto,
  type TriggerGitHubSyncRequestDto,
  type TriggerGitHubSyncResponseDto,
} from '@veyrith/shared';
import { AuditService } from '../audit/audit.service.js';
import {
  SESSION_COOKIE_NAME,
  type HttpRequestLike,
  type HttpResponseLike,
} from '../auth/auth.types.js';
import {
  generateOpaqueToken,
  hashIpAddress,
  sha256Hex,
  timingSafeEqualHex,
} from '../common/crypto.util.js';
import { decryptOAuthToken, encryptOAuthToken } from '../common/token-crypto.util.js';
import { getEnv } from '../config/env.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { GitHubClientError, GitHubOAuthClient } from './github-oauth.client.js';

export const GITHUB_NONCE_COOKIE_NAME = 'veyrith_gh_nonce';
const GITHUB_CALLBACK_COOKIE_PATH = '/api/v1/integrations/github/callback';
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;

interface RequestMeta {
  ip?: string;
  userAgent?: string;
}

@Injectable()
export class GitHubIntegrationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly githubClient: GitHubOAuthClient,
  ) {}

  private ensureOAuthConfigured(): void {
    const env = getEnv();
    if (env.GITHUB_CLIENT_ID.trim().length === 0 || env.GITHUB_CLIENT_SECRET.trim().length === 0) {
      throw new ServiceUnavailableException({
        code: 'GITHUB_OAUTH_NOT_CONFIGURED',
        message: 'GitHub OAuth is not configured on this server',
      });
    }
  }

  async initiateConnect(
    userId: string,
    query: GitHubConnectQueryDto,
    meta: RequestMeta,
    res: HttpResponseLike,
  ): Promise<GitHubConnectUrlResponseDto> {
    this.ensureOAuthConfigured();
    const env = getEnv();
    const rawState = generateOpaqueToken(32);
    const rawNonce = generateOpaqueToken(32);
    const expiresAt = new Date(Date.now() + OAUTH_STATE_TTL_MS);
    const redirectPath = ApprovedOAuthRedirectPathSchema.parse(query.redirectPath);

    await this.prisma.$transaction(async (tx) => {
      await tx.oAuthState.create({
        data: {
          userId,
          provider: 'GITHUB',
          stateHash: sha256Hex(rawState),
          nonceHash: sha256Hex(rawNonce),
          redirectPath,
          expiresAt,
        },
      });
      await this.audit.record(
        {
          actorUserId: userId,
          subjectUserId: userId,
          action: 'GITHUB_OAUTH_INITIATED',
          resourceType: 'OAUTH_STATE',
          outcome: 'SUCCESS',
          ipHash: hashIpAddress(meta.ip, env.AUTH_SESSION_SECRET),
          userAgent: meta.userAgent?.slice(0, 512) ?? null,
          metadata: { provider: 'GITHUB', redirectPath },
        },
        tx,
      );
    });

    res.cookie(GITHUB_NONCE_COOKIE_NAME, rawNonce, {
      httpOnly: true,
      sameSite: 'lax',
      secure: env.COOKIE_SECURE,
      path: GITHUB_CALLBACK_COOKIE_PATH,
      maxAge: OAUTH_STATE_TTL_MS,
    });
    const params = new URLSearchParams({
      client_id: env.GITHUB_CLIENT_ID,
      redirect_uri: env.GITHUB_CALLBACK_URL,
      scope: 'read:user',
      state: rawState,
    });
    return {
      authorizationUrl: `${env.GITHUB_OAUTH_BASE_URL}/login/oauth/authorize?${params.toString()}`,
      expiresAt: expiresAt.toISOString(),
    };
  }

  async handleCallback(
    params: { code?: string; state?: string; error?: string },
    req: HttpRequestLike,
    meta: RequestMeta,
    res: HttpResponseLike,
  ): Promise<void> {
    this.ensureOAuthConfigured();
    const env = getEnv();
    const ipHash = hashIpAddress(meta.ip, env.AUTH_SESSION_SECRET);
    const userAgent = meta.userAgent?.slice(0, 512) ?? null;
    res.clearCookie(GITHUB_NONCE_COOKIE_NAME, {
      httpOnly: true,
      sameSite: 'lax',
      secure: env.COOKIE_SECURE,
      path: GITHUB_CALLBACK_COOKIE_PATH,
    });

    if (typeof params.state !== 'string' || params.state.trim().length < 16) {
      throw new BadRequestException({
        code: VeyrithErrorCode.VALIDATION_ERROR,
        message: 'Missing or invalid OAuth state',
      });
    }
    const rawNonce = req.cookies?.[GITHUB_NONCE_COOKIE_NAME];
    if (typeof rawNonce !== 'string' || rawNonce.length < 16) {
      throw new ForbiddenException({
        code: VeyrithErrorCode.FORBIDDEN,
        message: 'Missing OAuth nonce cookie',
      });
    }

    const stateHash = sha256Hex(params.state.trim());
    const now = new Date();
    const stateRecord = await this.prisma.oAuthState.findUnique({ where: { stateHash } });
    if (
      stateRecord === null ||
      stateRecord.provider !== 'GITHUB' ||
      stateRecord.consumedAt !== null ||
      stateRecord.expiresAt.getTime() <= now.getTime()
    ) {
      await this.audit.record({
        action: 'GITHUB_OAUTH_STATE_INVALID',
        resourceType: 'OAUTH_STATE',
        outcome: 'DENIED',
        ipHash,
        userAgent,
      });
      throw new BadRequestException({
        code: VeyrithErrorCode.VALIDATION_ERROR,
        message: 'Invalid, expired, or already used OAuth state',
      });
    }
    if (timingSafeEqualHex(sha256Hex(rawNonce), stateRecord.nonceHash) === false) {
      await this.audit.record({
        actorUserId: stateRecord.userId,
        subjectUserId: stateRecord.userId,
        action: 'GITHUB_OAUTH_NONCE_MISMATCH',
        resourceType: 'OAUTH_STATE',
        resourceId: stateRecord.id,
        outcome: 'DENIED',
        ipHash,
        userAgent,
      });
      throw new ForbiddenException({
        code: VeyrithErrorCode.FORBIDDEN,
        message: 'Invalid OAuth nonce',
      });
    }

    const sessionCookie = req.cookies?.[SESSION_COOKIE_NAME];
    if (typeof sessionCookie === 'string' && sessionCookie.length >= 16) {
      const activeSession = await this.prisma.session.findUnique({
        where: { tokenHash: sha256Hex(sessionCookie) },
        select: { userId: true, revokedAt: true, expiresAt: true },
      });
      if (
        activeSession !== null &&
        activeSession.revokedAt === null &&
        activeSession.expiresAt.getTime() > now.getTime() &&
        activeSession.userId !== stateRecord.userId
      ) {
        await this.audit.record({
          actorUserId: activeSession.userId,
          subjectUserId: stateRecord.userId,
          action: 'GITHUB_OAUTH_SESSION_MISMATCH',
          resourceType: 'OAUTH_STATE',
          resourceId: stateRecord.id,
          outcome: 'DENIED',
          ipHash,
          userAgent,
        });
        throw new ForbiddenException({
          code: VeyrithErrorCode.FORBIDDEN,
          message: 'OAuth state does not belong to the active user session',
        });
      }
    }

    const claimed = await this.prisma.oAuthState.updateMany({
      where: { id: stateRecord.id, consumedAt: null },
      data: { consumedAt: now },
    });
    if (claimed.count !== 1) {
      throw new BadRequestException({
        code: VeyrithErrorCode.VALIDATION_ERROR,
        message: 'OAuth state already consumed',
      });
    }

    const parsedRedirect = ApprovedOAuthRedirectPathSchema.safeParse(stateRecord.redirectPath);
    const safeRedirect: ApprovedOAuthRedirectPath = parsedRedirect.success
      ? parsedRedirect.data
      : '/integrations';

    if (typeof params.error === 'string' && params.error.trim().length > 0) {
      const status = params.error.trim() === 'access_denied' ? 'cancelled' : 'error';
      await this.audit.record({
        actorUserId: stateRecord.userId,
        subjectUserId: stateRecord.userId,
        action: 'GITHUB_OAUTH_DENIED',
        resourceType: 'EXTERNAL_ACCOUNT',
        outcome: 'DENIED',
        ipHash,
        userAgent,
        metadata: { status },
      });
      res.redirect(302, `${env.WEB_URL}${safeRedirect}?provider=github&status=${status}`);
      return;
    }

    if (typeof params.code !== 'string' || params.code.trim().length === 0) {
      throw new BadRequestException({
        code: VeyrithErrorCode.VALIDATION_ERROR,
        message: 'Missing GitHub authorization code',
      });
    }

    let tokenResult: { accessToken: string; scopes: string[] };
    let ghUser: { id: string; login: string; profileUrl: string | null; avatarUrl: string | null };
    try {
      tokenResult = await this.githubClient.exchangeCodeForToken(params.code.trim());
      ghUser = await this.githubClient.fetchAuthenticatedUser(tokenResult.accessToken);
    } catch (err: unknown) {
      if (err instanceof GitHubClientError && err.code === 'GITHUB_INVALID_TOKEN') {
        await this.audit.record({
          actorUserId: stateRecord.userId,
          subjectUserId: stateRecord.userId,
          action: 'GITHUB_OAUTH_INVALID_TOKEN',
          resourceType: 'EXTERNAL_ACCOUNT',
          outcome: 'FAILURE',
          ipHash,
          userAgent,
        });
        throw new UnauthorizedException({ code: err.code, message: err.message });
      }
      const code = err instanceof GitHubClientError ? err.code : 'GITHUB_API_UNAVAILABLE';
      await this.audit.record({
        actorUserId: stateRecord.userId,
        subjectUserId: stateRecord.userId,
        action: 'GITHUB_OAUTH_API_FAILED',
        resourceType: 'EXTERNAL_ACCOUNT',
        outcome: 'FAILURE',
        ipHash,
        userAgent,
        metadata: { code },
      });
      throw new BadGatewayException({ code, message: 'GitHub OAuth communication failed' });
    }

    const encrypted = encryptOAuthToken(
      tokenResult.accessToken,
      { userId: stateRecord.userId, provider: 'GITHUB' },
      env.TOKEN_KEY_RING,
    );
    try {
      await this.prisma.$transaction(async (tx) => {
        const otherOwner = await tx.externalAccount.findFirst({
          where: {
            provider: 'GITHUB',
            providerUserId: ghUser.id,
            connectionStatus: 'CONNECTED',
            userId: { not: stateRecord.userId },
          },
          select: { id: true },
        });
        if (otherOwner !== null) {
          throw new ConflictException({
            code: VeyrithErrorCode.CONFLICT,
            message: 'This GitHub account is already connected to another Veyrith user',
          });
        }
        const userActive = await tx.externalAccount.findFirst({
          where: { userId: stateRecord.userId, provider: 'GITHUB', connectionStatus: 'CONNECTED' },
        });
        if (userActive !== null && userActive.providerUserId !== ghUser.id) {
          throw new ConflictException({
            code: VeyrithErrorCode.CONFLICT,
            message: 'Disconnect your current GitHub account before connecting a different one',
          });
        }

        const existingForPair =
          userActive ??
          (await tx.externalAccount.findFirst({
            where: { userId: stateRecord.userId, provider: 'GITHUB', providerUserId: ghUser.id },
            orderBy: { createdAt: 'desc' },
          }));
        const accountData = {
          providerUsername: ghUser.login,
          profileUrl: ghUser.profileUrl,
          avatarUrl: ghUser.avatarUrl,
          scopes: tokenResult.scopes,
          connectionStatus: 'CONNECTED' as const,
          syncStatus: 'QUEUED' as const,
          encryptedAccessToken: encrypted.encryptedAccessToken,
          tokenIv: encrypted.tokenIv,
          tokenAuthTag: encrypted.tokenAuthTag,
          encryptionKeyVersion: encrypted.encryptionKeyVersion,
          connectedAt: now,
          disconnectedAt: null,
        };
        const saved =
          existingForPair !== null
            ? await tx.externalAccount.update({
                where: { id: existingForPair.id },
                data: accountData,
              })
            : await tx.externalAccount.create({
                data: {
                  userId: stateRecord.userId,
                  provider: 'GITHUB',
                  providerUserId: ghUser.id,
                  ...accountData,
                },
              });

        const idempotencyKey = `github_sync:${saved.id}`;
        const activeJob = await tx.syncJob.findFirst({
          where: { idempotencyKey, status: { in: ['PENDING', 'PROCESSING', 'RETRY_SCHEDULED'] } },
          select: { id: true },
        });
        if (activeJob === null) {
          await tx.syncJob.create({
            data: {
              userId: stateRecord.userId,
              jobType: 'GITHUB_SYNC',
              targetType: 'EXTERNAL_ACCOUNT',
              targetId: saved.id,
              externalAccountId: saved.id,
              status: 'PENDING',
              idempotencyKey,
              payloadSchemaVersion: 1,
              payloadJson: { schemaVersion: 1, trigger: 'OAUTH_CONNECT' },
            },
          });
        }
        await this.audit.record(
          {
            actorUserId: stateRecord.userId,
            subjectUserId: stateRecord.userId,
            action: 'GITHUB_CONNECTED',
            resourceType: 'EXTERNAL_ACCOUNT',
            resourceId: saved.id,
            outcome: 'SUCCESS',
            ipHash,
            userAgent,
            metadata: {
              provider: 'GITHUB',
              providerUserId: ghUser.id,
              providerUsername: ghUser.login,
            },
          },
          tx,
        );
      });
    } catch (err: unknown) {
      if (err instanceof ConflictException) {
        await this.audit.record({
          actorUserId: stateRecord.userId,
          subjectUserId: stateRecord.userId,
          action: 'GITHUB_ACCOUNT_CONFLICT',
          resourceType: 'EXTERNAL_ACCOUNT',
          outcome: 'DENIED',
          ipHash,
          userAgent,
          metadata: { providerUserId: ghUser.id },
        });
        throw err;
      }
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        await this.audit.record({
          actorUserId: stateRecord.userId,
          subjectUserId: stateRecord.userId,
          action: 'GITHUB_ACCOUNT_CONFLICT',
          resourceType: 'EXTERNAL_ACCOUNT',
          outcome: 'DENIED',
          ipHash,
          userAgent,
          metadata: { providerUserId: ghUser.id },
        });
        throw new ConflictException({
          code: VeyrithErrorCode.CONFLICT,
          message: 'This GitHub account connection conflicts with an existing connection',
        });
      }
      throw err;
    }
    res.redirect(302, `${env.WEB_URL}${safeRedirect}?provider=github&status=connected`);
  }

  async getConnectionStatus(userId: string): Promise<GitHubConnectionStatusResponseDto> {
    const selectSafe = {
      id: true,
      provider: true,
      providerUserId: true,
      providerUsername: true,
      profileUrl: true,
      avatarUrl: true,
      scopes: true,
      connectionStatus: true,
      syncStatus: true,
      consecutiveSyncFailures: true,
      connectedAt: true,
      disconnectedAt: true,
      lastSyncedAt: true,
      lastSyncAttemptAt: true,
      lastSyncErrorCode: true,
      lastSyncErrorMessage: true,
      lastSyncErrorAt: true,
      nextRetryAt: true,
    } as const;
    const active = await this.prisma.externalAccount.findFirst({
      where: { userId, provider: 'GITHUB', connectionStatus: 'CONNECTED' },
      select: selectSafe,
    });
    const accountRow =
      active ??
      (await this.prisma.externalAccount.findFirst({
        where: { userId, provider: 'GITHUB' },
        orderBy: { updatedAt: 'desc' },
        select: selectSafe,
      }));
    if (accountRow === null) return { connected: false, account: null, latestSyncJob: null };

    const latestJob = await this.prisma.syncJob.findFirst({
      where: { userId, externalAccountId: accountRow.id, jobType: 'GITHUB_SYNC' },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        status: true,
        attempts: true,
        maxAttempts: true,
        runAfter: true,
        lastErrorCode: true,
        lastErrorMessage: true,
        completedAt: true,
        createdAt: true,
      },
    });
    const account: GitHubAccountSummaryDto = {
      externalAccountId: accountRow.id,
      provider: 'GITHUB',
      providerUserId: accountRow.providerUserId,
      providerUsername: accountRow.providerUsername,
      profileUrl: accountRow.profileUrl,
      avatarUrl: accountRow.avatarUrl,
      scopes: accountRow.scopes,
      connectionStatus: accountRow.connectionStatus,
      syncStatus: accountRow.syncStatus,
      consecutiveSyncFailures: accountRow.consecutiveSyncFailures,
      connectedAt: accountRow.connectedAt.toISOString(),
      disconnectedAt: accountRow.disconnectedAt?.toISOString() ?? null,
      lastSyncedAt: accountRow.lastSyncedAt?.toISOString() ?? null,
      lastSyncAttemptAt: accountRow.lastSyncAttemptAt?.toISOString() ?? null,
      lastSyncErrorCode: accountRow.lastSyncErrorCode,
      lastSyncErrorMessage: accountRow.lastSyncErrorMessage,
      lastSyncErrorAt: accountRow.lastSyncErrorAt?.toISOString() ?? null,
      nextRetryAt: accountRow.nextRetryAt?.toISOString() ?? null,
    };
    return {
      connected: accountRow.connectionStatus === 'CONNECTED',
      account,
      latestSyncJob:
        latestJob === null
          ? null
          : {
              jobId: latestJob.id,
              status: latestJob.status,
              attempts: latestJob.attempts,
              maxAttempts: latestJob.maxAttempts,
              runAfter: latestJob.runAfter.toISOString(),
              lastErrorCode: latestJob.lastErrorCode,
              lastErrorMessage: latestJob.lastErrorMessage,
              completedAt: latestJob.completedAt?.toISOString() ?? null,
              createdAt: latestJob.createdAt.toISOString(),
            },
    };
  }

  async disconnect(userId: string, meta: RequestMeta): Promise<DisconnectGitHubResponseDto> {
    const env = getEnv();
    const active = await this.prisma.externalAccount.findFirst({
      where: { userId, provider: 'GITHUB', connectionStatus: 'CONNECTED' },
    });
    if (active === null) {
      throw new NotFoundException({
        code: VeyrithErrorCode.NOT_FOUND,
        message: 'No active GitHub connection found',
      });
    }
    if (
      active.encryptedAccessToken &&
      active.tokenIv &&
      active.tokenAuthTag &&
      active.encryptionKeyVersion
    ) {
      try {
        const rawToken = decryptOAuthToken(
          {
            encryptedAccessToken: active.encryptedAccessToken,
            tokenIv: active.tokenIv,
            tokenAuthTag: active.tokenAuthTag,
            encryptionKeyVersion: active.encryptionKeyVersion,
          },
          { userId, provider: 'GITHUB' },
          env.TOKEN_KEY_RING,
        );
        await this.githubClient.revokeGrantBestEffort(rawToken);
      } catch {
        // Proceed with local revocation even if remote revocation or legacy decryption fails
      }
    }
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.externalAccount.update({
        where: { id: active.id },
        data: {
          connectionStatus: 'DISCONNECTED',
          disconnectedAt: now,
          encryptedAccessToken: null,
          tokenIv: null,
          tokenAuthTag: null,
          encryptionKeyVersion: null,
        },
      });
      await tx.syncJob.updateMany({
        where: {
          externalAccountId: active.id,
          userId,
          status: { in: ['PENDING', 'RETRY_SCHEDULED'] },
        },
        data: { status: 'CANCELLED', idempotencyKey: null },
      });
      await this.audit.record(
        {
          actorUserId: userId,
          subjectUserId: userId,
          action: 'GITHUB_DISCONNECTED',
          resourceType: 'EXTERNAL_ACCOUNT',
          resourceId: active.id,
          outcome: 'SUCCESS',
          ipHash: hashIpAddress(meta.ip, env.AUTH_SESSION_SECRET),
          userAgent: meta.userAgent?.slice(0, 512) ?? null,
          metadata: { provider: 'GITHUB', providerUserId: active.providerUserId },
        },
        tx,
      );
    });
    return { disconnected: true, historicalEvidencePreserved: true };
  }

  async triggerSync(
    userId: string,
    dto: TriggerGitHubSyncRequestDto,
    meta: RequestMeta,
  ): Promise<TriggerGitHubSyncResponseDto> {
    const env = getEnv();
    const active = await this.prisma.externalAccount.findFirst({
      where: { userId, provider: 'GITHUB', connectionStatus: 'CONNECTED' },
    });
    if (active === null)
      throw new NotFoundException({
        code: VeyrithErrorCode.NOT_FOUND,
        message: 'No active GitHub connection found',
      });
    const idempotencyKey = `github_sync:${active.id}`;
    const existingActive = await this.prisma.syncJob.findFirst({
      where: { idempotencyKey, status: { in: ['PENDING', 'PROCESSING', 'RETRY_SCHEDULED'] } },
      select: { id: true, status: true, createdAt: true },
    });
    if (existingActive !== null)
      return {
        jobId: existingActive.id,
        status: existingActive.status,
        deduplicated: true,
        queuedAt: existingActive.createdAt.toISOString(),
      };
    try {
      const created = await this.prisma.$transaction(async (tx) => {
        if (dto.forceFullResync)
          await tx.syncCursor.updateMany({
            where: { externalAccountId: active.id, userId },
            data: { etag: null, nextPage: null, watermarkAt: null, inProgressWatermarkAt: null },
          });
        const job = await tx.syncJob.create({
          data: {
            userId,
            jobType: 'GITHUB_SYNC',
            targetType: 'EXTERNAL_ACCOUNT',
            targetId: active.id,
            externalAccountId: active.id,
            status: 'PENDING',
            idempotencyKey,
            payloadSchemaVersion: 1,
            payloadJson: {
              schemaVersion: 1,
              trigger: 'MANUAL',
              forceFullResync: dto.forceFullResync ?? false,
            },
          },
        });
        await tx.externalAccount.updateMany({
          where: { id: active.id, connectionStatus: 'CONNECTED', syncStatus: { not: 'SYNCING' } },
          data: { syncStatus: 'QUEUED' },
        });
        await this.audit.record(
          {
            actorUserId: userId,
            subjectUserId: userId,
            action: 'GITHUB_SYNC_QUEUED',
            resourceType: 'EXTERNAL_ACCOUNT',
            resourceId: active.id,
            outcome: 'SUCCESS',
            ipHash: hashIpAddress(meta.ip, env.AUTH_SESSION_SECRET),
            userAgent: meta.userAgent?.slice(0, 512) ?? null,
            metadata: { jobId: job.id, forceFullResync: dto.forceFullResync ?? false },
          },
          tx,
        );
        return job;
      });
      return {
        jobId: created.id,
        status: created.status,
        deduplicated: false,
        queuedAt: created.createdAt.toISOString(),
      };
    } catch (err: unknown) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        const raced = await this.prisma.syncJob.findFirst({
          where: { idempotencyKey, status: { in: ['PENDING', 'PROCESSING', 'RETRY_SCHEDULED'] } },
          select: { id: true, status: true, createdAt: true },
        });
        if (raced !== null)
          return {
            jobId: raced.id,
            status: raced.status,
            deduplicated: true,
            queuedAt: raced.createdAt.toISOString(),
          };
      }
      throw err;
    }
  }
}
