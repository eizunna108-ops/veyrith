import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  EvidenceDetailResponseSchema,
  EvidenceItemSummarySchema,
  GitHubConnectionStatusResponseSchema,
  GitHubConnectQuerySchema,
  ListEvidenceQuerySchema,
  TriggerGitHubSyncResponseSchema,
} from '../src/index.js';

describe('shared GitHub & Evidence Zod contracts', () => {
  const validItem = {
    id: crypto.randomUUID(),
    category: 'DEVELOPMENT',
    evidenceType: 'GITHUB_REPOSITORY',
    source: {
      id: crypto.randomUUID(),
      code: 'GITHUB_OAUTH_REST_V1',
      category: 'DEVELOPMENT',
      provider: 'GITHUB',
      displayName: 'GitHub Public REST API',
    },
    externalAccountId: crypto.randomUUID(),
    externalRef: 'github:repo:12345',
    title: 'veyrith-core',
    summary: 'Public repository',
    sourceUrl: 'https://github.com/alice/veyrith-core',
    contentHash: 'a'.repeat(64),
    occurredAt: new Date().toISOString(),
    verificationStatus: 'VERIFIED',
    eligibilityStatus: 'UNASSESSED',
    isEligibleForScoring: false,
    ineligibilityReason: null,
    metadataSchemaVersion: 1,
    metadata: {
      schemaVersion: 1,
      repoId: 12345,
      repoFullName: 'alice/veyrith-core',
      isFork: false,
    },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  it('validates GitHub connect redirect paths, connection status, and sync responses', () => {
    expect(GitHubConnectQuerySchema.parse({}).redirectPath).toBe('/integrations');
    expect(GitHubConnectQuerySchema.safeParse({ redirectPath: 'https://evil.com' }).success).toBe(
      false,
    );
    expect(
      TriggerGitHubSyncResponseSchema.safeParse({
        jobId: crypto.randomUUID(),
        status: 'PENDING',
        deduplicated: false,
        queuedAt: new Date().toISOString(),
      }).success,
    ).toBe(true);
    expect(
      GitHubConnectionStatusResponseSchema.safeParse({
        connected: false,
        account: null,
        latestSyncJob: null,
      }).success,
    ).toBe(true);
  });

  it('enforces evidence provenance vs eligibility invariants and list query bounds', () => {
    expect(EvidenceItemSummarySchema.safeParse(validItem).success).toBe(true);
    expect(
      EvidenceItemSummarySchema.safeParse({
        ...validItem,
        verificationStatus: 'SELF_SUBMITTED',
        eligibilityStatus: 'ELIGIBLE',
        isEligibleForScoring: true,
      }).success,
    ).toBe(false);
    expect(
      EvidenceItemSummarySchema.safeParse({
        ...validItem,
        eligibilityStatus: 'INELIGIBLE',
        ineligibilityReason: null,
      }).success,
    ).toBe(false);
    expect(
      EvidenceDetailResponseSchema.safeParse({ ...validItem, verifications: [] }).success,
    ).toBe(true);
    expect(ListEvidenceQuerySchema.parse({ limit: '50' }).limit).toBe(50);
    expect(ListEvidenceQuerySchema.safeParse({ limit: 500 }).success).toBe(false);
  });
});
