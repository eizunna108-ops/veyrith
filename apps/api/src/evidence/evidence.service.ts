import { Injectable, NotFoundException } from '@nestjs/common';
import {
  EvidenceDetailResponseSchema,
  GitHubEvidenceMetadataV1Schema,
  ListEvidenceResponseSchema,
  VeyrithErrorCode,
  type EvidenceDetailResponseDto,
  type EvidenceItemSummaryDto,
  type ListEvidenceQueryDto,
  type ListEvidenceResponseDto,
} from '@veyrith/shared';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

function parseMeta(raw: unknown) {
  const parsed = GitHubEvidenceMetadataV1Schema.safeParse(raw);
  return parsed.success ? parsed.data : { schemaVersion: 1 as const };
}

@Injectable()
export class EvidenceService {
  constructor(private readonly prisma: PrismaService) {}

  async listForUser(userId: string, query: ListEvidenceQueryDto): Promise<ListEvidenceResponseDto> {
    const where: Prisma.EvidenceItemWhereInput = { userId };
    if (query.category !== undefined) where.category = query.category;
    if (query.evidenceType !== undefined) where.evidenceType = query.evidenceType;
    if (query.verificationStatus !== undefined) where.verificationStatus = query.verificationStatus;
    if (query.eligibilityStatus !== undefined) where.eligibilityStatus = query.eligibilityStatus;
    if (query.provider !== undefined) where.evidenceSource = { provider: query.provider };

    const [totalCount, rows] = await Promise.all([
      this.prisma.evidenceItem.count({ where }),
      this.prisma.evidenceItem.findMany({
        where,
        include: {
          evidenceSource: {
            select: { id: true, code: true, category: true, provider: true, displayName: true },
          },
        },
        orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
        take: query.limit + 1,
        ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
      }),
    ]);
    const hasMore = rows.length > query.limit;
    const slice = hasMore ? rows.slice(0, query.limit) : rows;
    const items: EvidenceItemSummaryDto[] = slice.map((r) => ({
      id: r.id,
      category: r.category,
      evidenceType: r.evidenceType,
      source: r.evidenceSource,
      externalAccountId: r.externalAccountId,
      externalRef: r.externalRef,
      title: r.title,
      summary: r.summary,
      sourceUrl: r.sourceUrl,
      contentHash: r.contentHash,
      occurredAt: r.occurredAt.toISOString(),
      verificationStatus: r.verificationStatus,
      eligibilityStatus: r.eligibilityStatus,
      isEligibleForScoring: r.isEligibleForScoring,
      ineligibilityReason: r.ineligibilityReason,
      metadataSchemaVersion: r.metadataSchemaVersion,
      metadata: parseMeta(r.metadataJson),
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    }));
    return ListEvidenceResponseSchema.parse({
      items,
      nextCursor: hasMore ? (slice[slice.length - 1]?.id ?? null) : null,
      totalCount,
    });
  }

  async getDetailForUser(userId: string, evidenceId: string): Promise<EvidenceDetailResponseDto> {
    const r = await this.prisma.evidenceItem.findFirst({
      where: { id: evidenceId, userId },
      include: {
        evidenceSource: {
          select: { id: true, code: true, category: true, provider: true, displayName: true },
        },
        verifications: { orderBy: { checkedAt: 'desc' } },
      },
    });
    if (r === null)
      throw new NotFoundException({
        code: VeyrithErrorCode.NOT_FOUND,
        message: 'Evidence item not found',
      });
    return EvidenceDetailResponseSchema.parse({
      id: r.id,
      category: r.category,
      evidenceType: r.evidenceType,
      source: r.evidenceSource,
      externalAccountId: r.externalAccountId,
      externalRef: r.externalRef,
      title: r.title,
      summary: r.summary,
      sourceUrl: r.sourceUrl,
      contentHash: r.contentHash,
      occurredAt: r.occurredAt.toISOString(),
      verificationStatus: r.verificationStatus,
      eligibilityStatus: r.eligibilityStatus,
      isEligibleForScoring: r.isEligibleForScoring,
      ineligibilityReason: r.ineligibilityReason,
      metadataSchemaVersion: r.metadataSchemaVersion,
      metadata: parseMeta(r.metadataJson),
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
      verifications: r.verifications.map((v) => ({
        id: v.id,
        status: v.status,
        verificationMethod: v.verificationMethod,
        verifierRef: v.verifierRef,
        detailsSchemaVersion: v.detailsSchemaVersion,
        details: (v.detailsJson !== null &&
        typeof v.detailsJson === 'object' &&
        Array.isArray(v.detailsJson) === false
          ? v.detailsJson
          : {}) as Record<string, unknown>,
        checkedAt: v.checkedAt.toISOString(),
      })),
    });
  }
}
