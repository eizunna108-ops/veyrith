import { z } from 'zod';
import { ExternalProviderSchema } from './github.schemas.js';

export const EvidenceCategorySchema = z.enum([
  'DEVELOPMENT',
  'TECHNICAL_ACHIEVEMENT',
  'CREDENTIAL',
  'ONCHAIN',
  'COMMUNITY',
  'ENDORSEMENT',
]);
export type EvidenceCategoryDto = z.infer<typeof EvidenceCategorySchema>;

export const EvidenceTypeSchema = z.enum([
  'GITHUB_REPOSITORY',
  'GITHUB_MERGED_PR',
  'GITHUB_ISSUE_CONTRIBUTION',
  'GITHUB_REPO_MAINTENANCE',
]);
export type EvidenceTypeDto = z.infer<typeof EvidenceTypeSchema>;

export const EvidenceVerificationStatusSchema = z.enum([
  'SELF_SUBMITTED',
  'PENDING',
  'VERIFIED',
  'REJECTED',
  'EXPIRED',
  'REVOKED',
]);
export type EvidenceVerificationStatusDto = z.infer<typeof EvidenceVerificationStatusSchema>;

export const EvidenceEligibilityStatusSchema = z.enum(['UNASSESSED', 'ELIGIBLE', 'INELIGIBLE']);
export type EvidenceEligibilityStatusDto = z.infer<typeof EvidenceEligibilityStatusSchema>;

export const EvidenceSourceSummarySchema = z.object({
  id: z.string().uuid(),
  code: z.string().min(1).max(64),
  category: EvidenceCategorySchema,
  provider: z.string().min(1).max(40),
  displayName: z.string().min(1).max(120),
});
export type EvidenceSourceSummaryDto = z.infer<typeof EvidenceSourceSummarySchema>;

export const GitHubEvidenceMetadataV1Schema = z.object({
  schemaVersion: z.literal(1),
  repoId: z.number().int().positive().optional(),
  repoFullName: z.string().min(1).max(200).optional(),
  ownerLogin: z.string().min(1).max(100).optional(),
  isExternalRepo: z.boolean().optional(),
  isFork: z.boolean().optional(),
  isArchived: z.boolean().optional(),
  prNumber: z.number().int().positive().optional(),
  issueNumber: z.number().int().positive().optional(),
  mergedAt: z.string().datetime().optional(),
  repoCreatedAt: z.string().datetime().optional(),
  repoUpdatedAt: z.string().datetime().optional(),
  primaryLanguage: z.string().max(80).nullable().optional(),
  sizeKb: z.number().int().nonnegative().optional(),
  stargazersCount: z.number().int().nonnegative().optional(),
  isSelfMerged: z.boolean().optional(),
  prState: z.string().max(30).optional(),
  issueState: z.string().max(30).optional(),
  additions: z.number().int().nonnegative().optional(),
  deletions: z.number().int().nonnegative().optional(),
  changedFiles: z.number().int().nonnegative().optional(),
  commitsCount: z.number().int().nonnegative().optional(),
});
export type GitHubEvidenceMetadataV1 = z.infer<typeof GitHubEvidenceMetadataV1Schema>;

export const EvidenceVerificationRecordSchema = z.object({
  id: z.string().uuid(),
  status: EvidenceVerificationStatusSchema,
  verificationMethod: z.string().min(1).max(80),
  verifierRef: z.string().nullable(),
  detailsSchemaVersion: z.number().int().min(1),
  details: z.record(z.unknown()),
  checkedAt: z.string().datetime(),
});
export type EvidenceVerificationRecordDto = z.infer<typeof EvidenceVerificationRecordSchema>;

const EvidenceItemBaseSchema = z.object({
  id: z.string().uuid(),
  category: EvidenceCategorySchema,
  evidenceType: EvidenceTypeSchema,
  source: EvidenceSourceSummarySchema,
  externalAccountId: z.string().uuid().nullable(),
  externalRef: z.string().max(200).nullable(),
  title: z.string().min(1).max(300),
  summary: z.string().max(1000).nullable(),
  sourceUrl: z.string().url().nullable(),
  contentHash: z.string().length(64),
  occurredAt: z.string().datetime(),
  verificationStatus: EvidenceVerificationStatusSchema,
  eligibilityStatus: EvidenceEligibilityStatusSchema,
  isEligibleForScoring: z.boolean(),
  ineligibilityReason: z.string().max(200).nullable(),
  metadataSchemaVersion: z.number().int().min(1),
  metadata: GitHubEvidenceMetadataV1Schema,
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

function validateEvidenceInvariants(
  val: z.infer<typeof EvidenceItemBaseSchema>,
  ctx: z.RefinementCtx,
): void {
  if (val.verificationStatus !== 'VERIFIED' && val.isEligibleForScoring) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['isEligibleForScoring'],
      message: 'Only VERIFIED evidence can be eligible for scoring',
    });
  }
  if ((val.eligibilityStatus === 'ELIGIBLE') !== val.isEligibleForScoring) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['eligibilityStatus'],
      message: 'eligibilityStatus ELIGIBLE must match isEligibleForScoring',
    });
  }
  if (
    val.eligibilityStatus === 'INELIGIBLE' &&
    (val.ineligibilityReason === null || val.ineligibilityReason.trim().length === 0)
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['ineligibilityReason'],
      message: 'ineligibilityReason is required when eligibilityStatus is INELIGIBLE',
    });
  }
}

export const EvidenceItemSummarySchema = EvidenceItemBaseSchema.superRefine(
  validateEvidenceInvariants,
);
export type EvidenceItemSummaryDto = z.infer<typeof EvidenceItemSummarySchema>;

export const EvidenceDetailResponseSchema = EvidenceItemBaseSchema.extend({
  verifications: z.array(EvidenceVerificationRecordSchema),
}).superRefine(validateEvidenceInvariants);
export type EvidenceDetailResponseDto = z.infer<typeof EvidenceDetailResponseSchema>;

export const ListEvidenceQuerySchema = z.object({
  category: EvidenceCategorySchema.optional(),
  evidenceType: EvidenceTypeSchema.optional(),
  verificationStatus: EvidenceVerificationStatusSchema.optional(),
  eligibilityStatus: EvidenceEligibilityStatusSchema.optional(),
  provider: ExternalProviderSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).optional().default(25),
  cursor: z.string().uuid().optional(),
});
export type ListEvidenceQueryDto = z.infer<typeof ListEvidenceQuerySchema>;

export const ListEvidenceResponseSchema = z.object({
  items: z.array(EvidenceItemSummarySchema),
  nextCursor: z.string().uuid().nullable(),
  totalCount: z.number().int().nonnegative(),
});
export type ListEvidenceResponseDto = z.infer<typeof ListEvidenceResponseSchema>;
