import { z } from 'zod';

export const ExternalProviderSchema = z.enum(['GITHUB']);
export type ExternalProviderDto = z.infer<typeof ExternalProviderSchema>;

export const ExternalAccountConnectionStatusSchema = z.enum([
  'CONNECTED',
  'DISCONNECTED',
  'REVOKED',
]);
export type ExternalAccountConnectionStatusDto = z.infer<
  typeof ExternalAccountConnectionStatusSchema
>;

export const ExternalAccountSyncStatusSchema = z.enum([
  'IDLE',
  'QUEUED',
  'SYNCING',
  'SUCCEEDED',
  'PARTIAL',
  'FAILED_TEMPORARY',
  'FAILED_PERMANENT',
]);
export type ExternalAccountSyncStatusDto = z.infer<typeof ExternalAccountSyncStatusSchema>;

export const SyncJobStatusSchema = z.enum([
  'PENDING',
  'PROCESSING',
  'COMPLETED',
  'FAILED',
  'RETRY_SCHEDULED',
  'CANCELLED',
]);
export type SyncJobStatusDto = z.infer<typeof SyncJobStatusSchema>;

export const ApprovedOAuthRedirectPathSchema = z.enum([
  '/integrations',
  '/devproof',
  '/dashboard',
  '/profile',
]);
export type ApprovedOAuthRedirectPath = z.infer<typeof ApprovedOAuthRedirectPathSchema>;

export const GitHubConnectQuerySchema = z.object({
  mode: z.enum(['redirect', 'json']).optional().default('redirect'),
  redirectPath: ApprovedOAuthRedirectPathSchema.optional().default('/integrations'),
});
export type GitHubConnectQueryDto = z.infer<typeof GitHubConnectQuerySchema>;

export const GitHubConnectUrlResponseSchema = z.object({
  authorizationUrl: z.string().url(),
  expiresAt: z.string().datetime(),
});
export type GitHubConnectUrlResponseDto = z.infer<typeof GitHubConnectUrlResponseSchema>;

export const GitHubAccountSummarySchema = z.object({
  externalAccountId: z.string().uuid(),
  provider: z.literal('GITHUB'),
  providerUserId: z.string().min(1).max(64),
  providerUsername: z.string().min(1).max(100),
  profileUrl: z.string().url().nullable(),
  avatarUrl: z.string().url().nullable(),
  scopes: z.array(z.string()),
  connectionStatus: ExternalAccountConnectionStatusSchema,
  syncStatus: ExternalAccountSyncStatusSchema,
  consecutiveSyncFailures: z.number().int().nonnegative(),
  connectedAt: z.string().datetime(),
  disconnectedAt: z.string().datetime().nullable(),
  lastSyncedAt: z.string().datetime().nullable(),
  lastSyncAttemptAt: z.string().datetime().nullable(),
  lastSyncErrorCode: z.string().nullable(),
  lastSyncErrorMessage: z.string().nullable(),
  lastSyncErrorAt: z.string().datetime().nullable(),
  nextRetryAt: z.string().datetime().nullable(),
});
export type GitHubAccountSummaryDto = z.infer<typeof GitHubAccountSummarySchema>;

export const GitHubSyncJobSummarySchema = z.object({
  jobId: z.string().uuid(),
  status: SyncJobStatusSchema,
  attempts: z.number().int().nonnegative(),
  maxAttempts: z.number().int().positive(),
  runAfter: z.string().datetime(),
  lastErrorCode: z.string().nullable(),
  lastErrorMessage: z.string().nullable(),
  completedAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
});
export type GitHubSyncJobSummaryDto = z.infer<typeof GitHubSyncJobSummarySchema>;

export const GitHubConnectionStatusResponseSchema = z.object({
  connected: z.boolean(),
  account: GitHubAccountSummarySchema.nullable(),
  latestSyncJob: GitHubSyncJobSummarySchema.nullable(),
});
export type GitHubConnectionStatusResponseDto = z.infer<
  typeof GitHubConnectionStatusResponseSchema
>;

export const TriggerGitHubSyncRequestSchema = z.object({
  forceFullResync: z.boolean().optional().default(false),
});
export type TriggerGitHubSyncRequestDto = z.infer<typeof TriggerGitHubSyncRequestSchema>;

export const TriggerGitHubSyncResponseSchema = z.object({
  jobId: z.string().uuid(),
  status: SyncJobStatusSchema,
  deduplicated: z.boolean(),
  queuedAt: z.string().datetime(),
});
export type TriggerGitHubSyncResponseDto = z.infer<typeof TriggerGitHubSyncResponseSchema>;

export const DisconnectGitHubResponseSchema = z.object({
  disconnected: z.literal(true),
  historicalEvidencePreserved: z.literal(true),
});
export type DisconnectGitHubResponseDto = z.infer<typeof DisconnectGitHubResponseSchema>;
