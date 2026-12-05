import { Injectable } from '@nestjs/common';
import type { AuditOutcome, Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

export interface RecordAuditEventInput {
  actorUserId?: string | null;
  actorVeyId?: string | null;
  subjectUserId?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  outcome: AuditOutcome;
  ipHash?: string | null;
  userAgent?: string | null;
  metadata?: Record<string, unknown>;
}

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async record(input: RecordAuditEventInput, tx?: Prisma.TransactionClient): Promise<void> {
    const db = tx ?? this.prisma;
    const metadataJson: Prisma.InputJsonValue = {
      schemaVersion: 1,
      ...(input.metadata ?? {}),
    } as Prisma.InputJsonValue;

    await db.auditLog.create({
      data: {
        actorUserId: input.actorUserId ?? null,
        actorVeyId: input.actorVeyId ?? input.actorUserId ?? null,
        subjectUserId: input.subjectUserId ?? null,
        action: input.action,
        resourceType: input.resourceType,
        resourceId: input.resourceId ?? null,
        outcome: input.outcome,
        ipHash: input.ipHash ?? null,
        userAgent: input.userAgent ?? null,
        metadataSchemaVersion: 1,
        metadataJson,
      },
    });
  }
}
