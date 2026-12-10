import { Controller, Get, Param, ParseUUIDPipe, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ListEvidenceQuerySchema, type ListEvidenceQueryDto } from '@veyrith/shared';
import {
  CurrentAuth,
  SESSION_COOKIE_NAME,
  type AuthenticatedRequestContext,
} from '../auth/auth.types.js';
import { SessionAuthGuard } from '../auth/session-auth.guard.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { EvidenceService } from './evidence.service.js';

@ApiTags('evidence')
@UseGuards(SessionAuthGuard)
@ApiBearerAuth()
@ApiCookieAuth(SESSION_COOKIE_NAME)
@Controller('evidence')
export class EvidenceController {
  constructor(private readonly evidenceService: EvidenceService) {}

  @Get()
  @ApiOperation({ summary: 'List authenticated user evidence items with pagination and filtering' })
  async list(
    @CurrentAuth() auth: AuthenticatedRequestContext,
    @Query(new ZodValidationPipe(ListEvidenceQuerySchema)) query: ListEvidenceQueryDto,
  ) {
    return this.evidenceService.listForUser(auth.userId, query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get single evidence item detail and verification history' })
  async getDetail(
    @CurrentAuth() auth: AuthenticatedRequestContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.evidenceService.getDetailForUser(auth.userId, id);
  }
}
